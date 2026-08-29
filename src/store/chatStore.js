import { reactive } from "vue"
import socketManager from "../socketManager.js"

const socket = socketManager.getInstance()
const state = reactive({
  currentUser: null,
  userName: "",
  users: [],
  candidates: [],
  messagesByCandidate: {},
  tasksByCandidate: {},
  notifications: [],
  notificationQueue: [],
  latestNotification: null,
  selectedCandidateId: null,
})

const ensureCandidateBuckets = (candidateId) => {
  if (!state.messagesByCandidate[candidateId]) state.messagesByCandidate[candidateId] = []
  if (!state.tasksByCandidate[candidateId]) state.tasksByCandidate[candidateId] = []
}
const applyMessage = (message) => {
  if (!message?.candidateId) return
  ensureCandidateBuckets(message.candidateId)
  state.messagesByCandidate[message.candidateId].push(message)
}
const taskMessageMatches = (message, task) => {
  const payload = message?.taskPayload
  if (message?.type !== "task" || !payload) return false
  if (payload.id != null && task?.id != null) return String(payload.id) === String(task.id)
  return payload.title === task?.title && payload.description === task?.description && (payload.due ?? null) === (task?.due ?? null)
}
const syncTaskMessage = (candidateId, task) => {
  for (const message of state.messagesByCandidate[candidateId] ?? []) {
    if (taskMessageMatches(message, task)) message.taskPayload = { ...message.taskPayload, ...task }
  }
}
const applyTaskEvent = ({ action, candidateId, task, error }) => {
  if (error || !task) return
  ensureCandidateBuckets(candidateId)
  const list = state.tasksByCandidate[candidateId]
  const index = list.findIndex((item) => item.id === task.id)
  if (action === "create" && index === -1) list.unshift(task)
  else if (action === "update" && index !== -1) list[index] = task
  else if (action === "delete" && index !== -1) list.splice(index, 1)
  if (action !== "delete") syncTaskMessage(candidateId, task)
}
const applyCandidate = (candidate) => {
  if (!candidate?.id) return
  const existing = state.candidates.find((item) => item.id === candidate.id)
  if (existing) Object.assign(existing, candidate)
  else state.candidates.push({ ...candidate, unread: candidate.unread ?? 0 })
}
const applyCandidateAdded = ({ candidate, user } = {}) => {
  applyCandidate(candidate)
  applyUser(user)
}
const applyUser = (user) => {
  if (!user?.id) return
  const existing = state.users.find((item) => item.id === user.id)
  if (existing) Object.assign(existing, user)
  else state.users.push(user)
}
const applyNotification = (notification) => {
  if (!notification?.id || state.notifications.some((item) => item.id === notification.id)) return
  const receivedNotification = { ...notification, read: false }
  state.notifications.unshift(receivedNotification)
  state.notificationQueue.push(receivedNotification)
  state.latestNotification = notification
}
const applyMessagesRead = ({ candidateId, messageIds = [], readAt } = {}) => {
  if (!candidateId || !messageIds.length) return
  const readMessageIds = new Set(messageIds.map((id) => String(id)))
  for (const message of state.messagesByCandidate[candidateId] ?? []) {
    if (readMessageIds.has(String(message.id))) message.readAt = readAt ?? message.readAt ?? new Date().toISOString()
  }
}
const markMessagesRead = (candidateId) => new Promise((resolve) => {
  if (!state.currentUser || !candidateId) {
    resolve(null)
    return
  }
  socket.emit("readMessagesEvent", { candidateId }, (result) => {
    if (!result?.error) applyMessagesRead(result)
    resolve(result)
  })
})

socket.on("publishEvent", (message) => {
  applyMessage(message)
  if (message.candidateId !== state.selectedCandidateId) {
    const candidate = state.candidates.find((item) => item.id === message.candidateId)
    if (candidate) candidate.unread = (candidate.unread ?? 0) + 1
  } else markMessagesRead(message.candidateId)
})
socket.on("taskEvent", applyTaskEvent)
socket.on("candidateEvent", applyCandidate)
socket.on("candidateAddedEvent", applyCandidateAdded)
socket.on("userEvent", applyUser)
socket.on("notificationEvent", applyNotification)
socket.on("messagesReadEvent", applyMessagesRead)

const loadUsers = () => new Promise((resolve) => {
  socket.emit("userListEvent", (users) => {
    state.users = users ?? []
    resolve(state.users)
  })
})

const createUser = (name, role) => new Promise((resolve, reject) => {
  socket.emit("createUserEvent", { name, role }, (user) => {
    if (user?.error) {
      reject(new Error(user.error))
      return
    }
    applyUser(user)
    resolve(user)
  })
})

const createCandidate = (name) => new Promise((resolve, reject) => {
  socket.emit("createCandidateEvent", { name }, (result) => {
    if (result?.error) {
      reject(new Error(result.error))
      return
    }
    applyCandidateAdded(result)
    resolve(result)
  })
})

const enter = (userId) => new Promise((resolve, reject) => {
  state.notifications = []
  state.notificationQueue = []
  state.latestNotification = null
  socket.emit("enterEvent", { userId }, (result) => {
    if (result?.error) {
      reject(new Error(result.error))
      return
    }
    state.currentUser = result.user
    state.userName = result.user.name
    state.candidates = result.candidates.map((candidate) => ({ ...candidate, unread: candidate.unread ?? 0 }))
    state.messagesByCandidate = result.messagesByCandidate
    state.tasksByCandidate = result.tasksByCandidate
    state.selectedCandidateId = result.user.role === "candidate" ? result.user.candidateId : null
    if (state.selectedCandidateId) markMessagesRead(state.selectedCandidateId)
    resolve(result)
  })
})

const exit = () => {
  socket.emit("exitEvent", state.currentUser)
  state.currentUser = null
  state.userName = ""
  state.selectedCandidateId = null
  state.notifications = []
  state.notificationQueue = []
  state.latestNotification = null
}
const markNotificationRead = (notificationId) => {
  const notification = state.notifications.find((item) => item.id === notificationId)
  if (notification) notification.read = true
}
const markNotificationsReadForCandidate = (candidateId) => {
  state.notifications
    .filter((notification) => notification.candidateId === candidateId)
    .forEach((notification) => { notification.read = true })
}
const selectCandidate = (candidateId) => {
  state.selectedCandidateId = candidateId
  markNotificationsReadForCandidate(candidateId)
  const candidate = state.candidates.find((item) => item.id === candidateId)
  if (candidate) candidate.unread = 0
  markMessagesRead(candidateId)
}

const sendMessage = (candidateId, text, attachments = []) => {
  const time = new Date().toISOString()
  return new Promise((resolve, reject) => {
    socket.emit("publishEvent", { candidateId, text, time, attachments }, (message) => {
      if (message?.error) {
        reject(new Error(message.error))
        return
      }
      applyMessage(message)
      resolve(message)
    })
  })
}

const createTask = (candidateId, task) => new Promise((resolve, reject) => {
  socket.emit("taskEvent", { action: "create", candidateId, task }, (result) => {
    if (result?.error) { reject(new Error(result.error)); return }
    applyTaskEvent(result)
    resolve(result.task)
  })
})
const updateTask = (candidateId, taskId, patch) => new Promise((resolve, reject) => {
  socket.emit("taskEvent", { action: "update", candidateId, task: { id: taskId, ...patch } }, (result) => {
    if (result?.error) { reject(new Error(result.error)); return }
    applyTaskEvent(result)
    resolve(result.task)
  })
})
const deleteTask = (candidateId, taskId) => new Promise((resolve, reject) => {
  socket.emit("taskEvent", { action: "delete", candidateId, task: { id: taskId } }, (result) => {
    if (result?.error) { reject(new Error(result.error)); return }
    applyTaskEvent(result)
    resolve()
  })
})
const sendTask = (candidateId, task, text = "", attachments = []) => {
  const time = new Date().toISOString()
  return new Promise((resolve, reject) => {
    socket.emit("sendTaskEvent", { candidateId, task, text, attachments, time }, (result) => {
      if (result?.error) { reject(new Error(result.error)); return }
      applyTaskEvent({ action: "create", candidateId, task: result.task })
      applyMessage(result.message)
      resolve(result)
    })
  })
}
const completeTask = (candidateId, taskId) => new Promise((resolve, reject) => {
  socket.emit("completeTaskEvent", { candidateId, taskId }, (result) => {
    if (result?.error) { reject(new Error(result.error)); return }
    applyTaskEvent(result)
    resolve(result.task)
  })
})
const setSelectionStatus = (candidateId, status) => new Promise((resolve, reject) => {
  socket.emit("candidateEvent", { candidateId, status }, (candidate) => {
    if (candidate?.error) { reject(new Error(candidate.error)); return }
    applyCandidate(candidate)
    resolve(candidate)
  })
})

export default {
  state,
  loadUsers,
  createUser,
  createCandidate,
  enter,
  exit,
  selectCandidate,
  markMessagesRead,
  markNotificationRead,
  markNotificationsReadForCandidate,
  sendMessage,
  createTask,
  updateTask,
  deleteTask,
  sendTask,
  completeTask,
  setSelectionStatus,
}
