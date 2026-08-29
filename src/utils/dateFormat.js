const isSameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const parseDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

// バブル内の時刻表示（HH:mm）
export const formatBubbleTime = (iso) => {
  if (!iso) return ""
  const date = parseDate(iso)
  if (!date) return /^\d{1,2}:\d{2}$/.test(iso) ? iso : ""
  return date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
}

// タスクの期限表示（M月D日まで）
export const formatTaskDue = (due) => {
  if (!due) return ""
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due)
  if (match) return `${Number(match[2])}月${Number(match[3])}日まで`
  return `${due}まで`
}

// 一覧での最終会話日時（本日はHH:mm，前日は「昨日」，それ以前はM/D）
export const formatLastContact = (iso, now = new Date()) => {
  if (!iso) return ""
  const date = parseDate(iso)
  if (!date) return /^\d{1,2}:\d{2}$/.test(iso) ? iso : ""
  if (isSameDay(date, now)) return formatBubbleTime(iso)
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000)
  if (diffDays === 1) return "昨日"
  return date.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" })
}
