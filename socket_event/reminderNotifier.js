import { getReminderTasks } from "../src/utils/reminder.js"

const DAY_MS = 24 * 60 * 60 * 1000
const REMINDER_HOURS = [9, 17]

const formatDate = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, "0"),
  String(date.getDate()).padStart(2, "0"),
].join("-")

export const getReminderSlotKey = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime()) || date.getMinutes() !== 0 || !REMINDER_HOURS.includes(date.getHours())) return null
  return `${formatDate(date)}-${String(date.getHours()).padStart(2, "0")}:00`
}

export const getNextReminderTime = (value) => {
  const date = new Date(value)
  date.setSeconds(0, 0)
  for (const hour of REMINDER_HOURS) {
    const candidate = new Date(date)
    candidate.setHours(hour, 0, 0, 0)
    if (candidate.getTime() > new Date(value).getTime()) return candidate
  }
  date.setDate(date.getDate() + 1)
  date.setHours(REMINDER_HOURS[0], 0, 0, 0)
  return date
}

export const getReminderNotificationKey = (task, slotKey = "reminder") =>
  `${slotKey}:task-reminder:${task.candidate.id}:${task.id}:${task.due}:${task.priority ?? "中"}`

export const getReminderSummaryNotificationKey = (slotKey = "reminder") =>
  `${slotKey}:task-reminder-summary`

export const createReminderNotification = (task, now = Date.now(), slotKey = getReminderSlotKey(now)) => ({
  id: getReminderNotificationKey(task, slotKey ?? "reminder"),
  type: "task_reminder",
  candidateId: task.candidate.id,
  taskId: task.id,
  candidate: {
    id: task.candidate.id,
    name: task.candidate.name,
    color: task.candidate.color,
  },
  task: {
    id: task.id,
    candidateId: task.candidate.id,
    title: task.title,
    description: task.description,
    due: task.due,
    priority: task.priority ?? "中",
    tag: task.tag ?? null,
    done: task.done,
  },
  title: "期限が近いタスクがあります",
  body: `${task.candidate.name}：${task.title}`,
  due: task.due,
  priority: task.priority ?? "中",
  tag: task.tag ?? null,
  createdAt: new Date(now).toISOString(),
})

export const createReminderSummaryNotification = (tasks, now = Date.now(), slotKey = getReminderSlotKey(now)) => {
  const priorityCounts = { 高: 0, 中: 0, 低: 0 }
  for (const task of tasks) {
    const priority = priorityCounts[task.priority] === undefined ? "中" : task.priority
    priorityCounts[priority] += 1
  }
  return {
    id: getReminderSummaryNotificationKey(slotKey ?? "reminder"),
    type: "task_reminder_summary",
    taskCount: tasks.length,
    priorityCounts,
    tasks: tasks.map((task) => ({
      id: task.id,
      candidateId: task.candidate.id,
      candidateName: task.candidate.name,
      title: task.title,
      due: task.due,
      priority: task.priority ?? "中",
      tag: task.tag ?? null,
    })),
    title: `期限が近い未完了タスクが${tasks.length}件あります`,
    body: `優先度 高：${priorityCounts.高}件，中：${priorityCounts.中}件，低：${priorityCounts.低}件`,
    createdAt: new Date(now).toISOString(),
  }
}

export const createReminderNotifier = ({ io, getSnapshot, getStaffUsers, getSnapshotForUser, now = () => Date.now() }) => {
  const notifiedKeys = new Map()
  let timer = null
  const snapshotForUser = getSnapshotForUser ?? getSnapshot
  const staffTargets = () => {
    if (getStaffUsers) return getStaffUsers().map((user) => ({ user, room: `staff:${user.id}`, key: user.id }))
    return [{ user: null, room: "role:staff", key: "all" }]
  }

  const check = (referenceTime = now()) => {
    const slotKey = getReminderSlotKey(referenceTime)
    if (!slotKey) return []
    const currentTime = now()
    for (const [key, sentAt] of notifiedKeys) {
      if (currentTime - sentAt > 2 * DAY_MS) notifiedKeys.delete(key)
    }
    const notifications = []
    for (const target of staffTargets()) {
      const staffRoom = io.sockets.adapter.rooms.get(target.room)
      if (!staffRoom?.size) continue
      const snapshot = snapshotForUser(target.user)
      const reminderTasks = getReminderTasks(snapshot.tasksByCandidate, snapshot.candidates, referenceTime)
      if (!reminderTasks.length) continue
      const key = `${target.key}:${getReminderSummaryNotificationKey(slotKey)}`
      if (notifiedKeys.has(key)) continue
      const notification = createReminderSummaryNotification(reminderTasks, currentTime, slotKey)
      io.to(target.room).emit("notificationEvent", notification)
      notifiedKeys.set(key, currentTime)
      notifications.push(notification)
    }
    return notifications
  }

  const scheduleNextCheck = () => {
    const next = getNextReminderTime(now())
    const delay = Math.max(0, next.getTime() - now())
    timer = setTimeout(() => {
      timer = null
      check(next)
      scheduleNextCheck()
    }, delay)
    timer.unref?.()
  }

  const start = () => {
    if (timer) return
    check()
    scheduleNextCheck()
  }

  const stop = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = null
  }

  const sendDebugNotification = ({ candidateId, taskId, staffId } = {}) => {
    const snapshot = snapshotForUser(staffId === undefined ? null : { id: Number(staffId), role: "staff" })
    const requestedCandidateId = candidateId === undefined ? null : Number(candidateId)
    const requestedTaskId = taskId === undefined ? null : Number(taskId)
    const candidates = requestedCandidateId
      ? snapshot.candidates.filter((candidate) => candidate.id === requestedCandidateId)
      : snapshot.candidates
    const taskEntry = candidates
      .flatMap((candidate) => (snapshot.tasksByCandidate[candidate.id] ?? [])
        .filter((task) => !task.done)
        .map((task) => ({ ...task, candidate })))
      .find((task) => requestedTaskId === null || task.id === requestedTaskId)
    if (!taskEntry) throw new Error("debug notification target task not found")

    const notification = createReminderNotification(taskEntry, now(), `debug-${Date.now()}`)
    io.to(staffId === undefined ? "role:staff" : `staff:${Number(staffId)}`).emit("notificationEvent", notification)
    return notification
  }

  const sendDebugNotifications = ({ candidateId, staffId } = {}) => {
    const snapshot = snapshotForUser(staffId === undefined ? null : { id: Number(staffId), role: "staff" })
    const requestedCandidateId = candidateId === undefined ? null : Number(candidateId)
    const candidates = requestedCandidateId === null
      ? snapshot.candidates
      : snapshot.candidates.filter((candidate) => candidate.id === requestedCandidateId)
    const reminderTasks = getReminderTasks(snapshot.tasksByCandidate, candidates, now())
    if (!reminderTasks.length) return []
    const notification = createReminderSummaryNotification(reminderTasks, now(), `debug-${Date.now()}`)
    io.to(staffId === undefined ? "role:staff" : `staff:${Number(staffId)}`).emit("notificationEvent", notification)
    return notification
  }

  return { check, start, stop, sendDebugNotification, sendDebugNotifications }
}
