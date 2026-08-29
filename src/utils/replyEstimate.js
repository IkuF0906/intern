const parseDueDate = (due) => {
  if (!due || due === "未設定") return null

  const text = String(due).trim()
  const monthDay = text.match(/^(?:\d{4}[/-])?(\d{1,2})[/-](\d{1,2})/)
    ?? text.match(/^(\d{1,2})月(\d{1,2})日/)
  if (monthDay) {
    const year = text.match(/^\d{4}/)?.[0] ?? new Date().getFullYear()
    const date = new Date(Number(year), Number(monthDay[1]) - 1, Number(monthDay[2]))
    return Number.isNaN(date.getTime()) ? null : date
  }

  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())

const formatDueEstimate = (tasks = [], now = new Date()) => {
  const dueDates = tasks.map((task) => parseDueDate(task.due)).filter(Boolean)
  if (!dueDates.length) return null

  const today = startOfDay(now)
  const nearestDue = dueDates.sort((left, right) => left - right)[0]
  const daysUntilDue = Math.round((startOfDay(nearestDue) - today) / (24 * 60 * 60 * 1000))
  if (daysUntilDue <= 0) return "本日中"
  if (daysUntilDue === 1) return "明日頃"
  return `${nearestDue.getMonth() + 1}月${nearestDue.getDate()}日頃`
}

export const getTaskDueEstimate = (tasks = [], now = new Date()) => {
  const openTasks = tasks.filter((task) => !task.done)
  return formatDueEstimate(openTasks, now) ?? "期限未設定"
}

export const getReplyEstimate = (tasks = [], now = new Date()) => {
  const openTasks = tasks.filter((task) => !task.done)
  if (!openTasks.length) return "担当者が確認次第"
  return formatDueEstimate(openTasks, now) ?? "担当者が確認次第"
}
