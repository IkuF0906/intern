const PRIORITY_SCORE = { 高: 3, 中: 2, 低: 1 }

const elapsedSinceRegistration = (createdAt, now) => {
  const registeredAt = Date.parse(createdAt ?? "")
  if (!Number.isFinite(registeredAt)) return 0
  return Math.max(0, now - registeredAt)
}

export const calculateIncompleteTaskScore = (user, tasks = [], now = Date.now()) => {
  const elapsed = elapsedSinceRegistration(user.createdAt, now)
  return tasks.reduce(
    (score, task) => score + (task.done ? 0 : (PRIORITY_SCORE[task.priority] ?? 0) * elapsed),
    0,
  )
}

export const calculateUserPriorityScore = (user, tasks = [], now = Date.now()) => {
  const elapsed = elapsedSinceRegistration(user.createdAt, now)
  const unreadCount = Math.max(0, Number(user.unread) || 0)
  return 3.5 * elapsed * unreadCount + calculateIncompleteTaskScore(user, tasks, now)
}

export const sortUsersByPriority = (users, tasksByUser = {}, now = Date.now()) =>
  users
    .map((user, index) => ({
      user,
      index,
      score: calculateUserPriorityScore(user, tasksByUser[user.id] ?? [], now),
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ user }) => user)

