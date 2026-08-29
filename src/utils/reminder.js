const DAY_MS = 24 * 60 * 60 * 1000
const REMINDER_LEAD_DAYS = { 高: 3, 中: 2, 低: 1 }
const PRIORITY_ORDER = { 高: 0, 中: 1, 低: 2 }

const toDate = (value) => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())

export const parseReminderDueDate = (due, referenceTime = new Date()) => {
  if (!due || due === "未設定") return null
  const text = String(due).trim()
  const monthDay = text.match(/^(?:\d{4}[/-])?(\d{1,2})[/-](\d{1,2})/)
    ?? text.match(/^(\d{1,2})月(\d{1,2})日/)
  if (monthDay) {
    const referenceDate = toDate(referenceTime)
    if (!referenceDate) return null
    const year = text.match(/^\d{4}/)?.[0] ?? referenceDate.getFullYear()
    const date = new Date(Number(year), Number(monthDay[1]) - 1, Number(monthDay[2]))
    if (date.getMonth() !== Number(monthDay[1]) - 1 || date.getDate() !== Number(monthDay[2])) return null
    return date
  }
  return toDate(text)
}

export const isTaskDueForReminder = (task, referenceTime = new Date()) => {
  const now = toDate(referenceTime)
  const dueDate = parseReminderDueDate(task?.due, now)
  if (!now || !dueDate || task?.done) return false
  const leadDays = REMINDER_LEAD_DAYS[task.priority] ?? REMINDER_LEAD_DAYS.中
  const reminderLimit = new Date(startOfDay(now).getTime() + (leadDays + 1) * DAY_MS - 1)
  return dueDate.getTime() <= reminderLimit.getTime()
}

export const getReminderTasks = (tasksByCandidate = {}, candidates = [], referenceTime = new Date()) => {
  const reminders = []
  for (const candidate of candidates) {
    for (const task of tasksByCandidate[candidate.id] ?? []) {
      if (isTaskDueForReminder(task, referenceTime)) reminders.push({ ...task, candidate })
    }
  }
  return reminders.sort((left, right) => {
    const leftDue = parseReminderDueDate(left.due, referenceTime)?.getTime() ?? Number.POSITIVE_INFINITY
    const rightDue = parseReminderDueDate(right.due, referenceTime)?.getTime() ?? Number.POSITIVE_INFINITY
    return leftDue - rightDue
      || (PRIORITY_ORDER[left.priority] ?? PRIORITY_ORDER.中) - (PRIORITY_ORDER[right.priority] ?? PRIORITY_ORDER.中)
      || left.id - right.id
  })
}
