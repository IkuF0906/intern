import db from "./db.js"
import { createReminderNotifier } from "./reminderNotifier.js"

let reminderNotifier
let reminderNotifierIo

const getReminderNotifier = (io) => {
  if (reminderNotifierIo !== io) {
    reminderNotifier?.stop()
    reminderNotifierIo = io
    reminderNotifier = createReminderNotifier({
      io,
      getStaffUsers: db.getStaffUsers,
      getSnapshotForUser: db.getSnapshot,
    })
    reminderNotifier.start()
  }
  return reminderNotifier
}

const replyError = (callback, error) => {
  if (typeof callback === "function") callback({ error: error.message })
}

export default (io, socket) => {
  const notifier = getReminderNotifier(io)

  socket.on("userListEvent", (callback) => {
    if (typeof callback === "function") callback(db.getUsers())
  })

  socket.on("createUserEvent", (data, callback) => {
    try {
      const user = db.createUser(data)
      io.emit("userEvent", user)
      if (typeof callback === "function") callback(user)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("createCandidateEvent", (data, callback) => {
    try {
      if (socket.data.user?.role !== "staff") throw new Error("only staff can add candidates")
      const result = db.createCandidateForStaff({ name: data?.name, staffId: socket.data.user.id })
      socket.join(`candidate:${result.candidate.id}`)
      socket.emit("userEvent", result.user)
      socket.broadcast.to(`staff:${socket.data.user.id}`).emit("candidateAddedEvent", result)
      if (typeof callback === "function") callback(result)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("enterEvent", (data, callback) => {
    try {
      const result = db.enterUser({ userId: data?.userId })
      socket.data.user = result.user
      if (result.user.role === "staff") {
        socket.join(`staff:${result.user.id}`)
        for (const candidateId of db.getCandidateIdsForStaff(result.user.id)) socket.join(`candidate:${candidateId}`)
      } else {
        socket.join(`candidate:${result.user.candidateId}`)
      }
      notifier.check()
      socket.broadcast.emit("enterEvent", result.user)
      if (typeof callback === "function") callback(result)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("exitEvent", () => {
    if (socket.data.user) {
      socket.broadcast.emit("exitEvent", socket.data.user)
      if (socket.data.user.role === "staff") {
        socket.leave(`staff:${socket.data.user.id}`)
        for (const candidateId of db.getCandidateIdsForStaff(socket.data.user.id)) socket.leave(`candidate:${candidateId}`)
      } else {
        socket.leave(`candidate:${socket.data.user.candidateId}`)
      }
    }
    delete socket.data.user
  })

  socket.on("publishEvent", (data, callback) => {
    try {
      if (!socket.data.user) throw new Error("user is not entered")
      if (!db.canAccessCandidate(socket.data.user, data?.candidateId)) throw new Error("candidate access denied")
      const message = db.insertMessage({ ...data, senderId: socket.data.user.id })
      socket.broadcast.to(`candidate:${data.candidateId}`).emit("publishEvent", message)
      if (typeof callback === "function") callback(message)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("readMessagesEvent", (data, callback) => {
    try {
      if (!socket.data.user) throw new Error("user is not entered")
      if (!db.canAccessCandidate(socket.data.user, data?.candidateId)) throw new Error("candidate access denied")
      const result = {
        ...db.markMessagesRead({ candidateId: data.candidateId, readerId: socket.data.user.id }),
        readerId: socket.data.user.id,
      }
      socket.broadcast.to(`candidate:${data.candidateId}`).emit("messagesReadEvent", result)
      if (typeof callback === "function") callback(result)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("taskEvent", (data, callback) => {
    try {
      if (socket.data.user?.role !== "staff") throw new Error("only staff can manage tasks")
      if (!db.canAccessCandidate(socket.data.user, data?.candidateId)) throw new Error("candidate access denied")
      const result = { ...data, task: db.applyTask(data) }
      socket.broadcast.to(`candidate:${data.candidateId}`).emit("taskEvent", result)
      notifier.check()
      if (typeof callback === "function") callback(result)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("debugNotificationEvent", (data, callback) => {
    try {
      if (process.env.NODE_ENV === "production") throw new Error("debug notification is disabled in production")
      if (socket.data.user?.role !== "staff") throw new Error("only staff can send debug notifications")
      const result = data?.all
        ? notifier.sendDebugNotifications({ ...data, staffId: socket.data.user.id })
        : notifier.sendDebugNotification({ ...data, staffId: socket.data.user.id })
      if (typeof callback === "function") callback(result)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("sendTaskEvent", (data, callback) => {
    try {
      if (!socket.data.user) throw new Error("user is not entered")
      if (socket.data.user.role !== "staff") throw new Error("only staff can manage tasks")
      if (!db.canAccessCandidate(socket.data.user, data?.candidateId)) throw new Error("candidate access denied")
      const title = data?.task?.title?.trim()
      const text = data?.text?.trim() || data?.task?.description?.trim()
      if (!title) throw new Error("task title is required")
      if (!data?.task?.due) throw new Error("task due is required")
      if (!text) throw new Error("task message is required")
      const task = db.applyTask({
        action: "create",
        candidateId: data.candidateId,
        task: {
          title,
          description: text,
          due: data.task.due,
          priority: "中",
          tag: "candidate_request",
          done: false,
          sent: true,
        },
      })
      const message = db.insertMessage({
        candidateId: data.candidateId,
        senderId: socket.data.user.id,
        text,
        time: data.time,
        type: "task",
        taskPayload: task,
        attachments: data.attachments,
      })
      socket.broadcast.to(`candidate:${data.candidateId}`).emit("taskEvent", { action: "create", candidateId: data.candidateId, task })
      socket.broadcast.to(`candidate:${data.candidateId}`).emit("publishEvent", message)
      notifier.check()
      if (typeof callback === "function") callback({ task, message })
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("completeTaskEvent", (data, callback) => {
    try {
      if (!socket.data.user) throw new Error("user is not entered")
      const isOwnCandidate = socket.data.user.role === "candidate" && socket.data.user.candidateId === data.candidateId
      if (!isOwnCandidate && socket.data.user.role !== "staff") throw new Error("cannot manage other candidate's tasks")
      if (!db.canAccessCandidate(socket.data.user, data?.candidateId)) throw new Error("candidate access denied")
      if (isOwnCandidate) {
        const existingTask = db.getTask(data.candidateId, data.taskId)
        if (!existingTask?.sent) throw new Error("cannot complete an unsent task")
      }
      const task = db.applyTask({ action: "update", candidateId: data.candidateId, task: { id: data.taskId, done: true } })
      if (!task) throw new Error("task not found")
      const result = { action: "update", candidateId: data.candidateId, task }
      socket.broadcast.to(`candidate:${data.candidateId}`).emit("taskEvent", result)
      notifier.check()
      if (typeof callback === "function") callback(result)
    } catch (error) {
      replyError(callback, error)
    }
  })

  socket.on("candidateEvent", (data, callback) => {
    try {
      if (socket.data.user?.role !== "staff") throw new Error("only staff can manage candidate status")
      if (!db.canAccessCandidate(socket.data.user, data?.candidateId)) throw new Error("candidate access denied")
      const candidate = db.setSelectionStatus(data.candidateId, data.status)
      socket.broadcast.to(`candidate:${data.candidateId}`).emit("candidateEvent", candidate)
      if (typeof callback === "function") callback(candidate)
    } catch (error) {
      replyError(callback, error)
    }
  })
}
