import test from "node:test"
import assert from "node:assert/strict"
import { calculateIncompleteTaskScore, calculateUserPriorityScore, sortUsersByPriority } from "../src/utils/userPriority.js"

const now = Date.parse("2026-08-26T00:00:00.000Z")
const daysAgo = (days) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString()

test("未完了タスクスコアは優先度と登録からの経過時間を考慮する", () => {
  const user = { id: 1, createdAt: daysAgo(2) }
  const tasks = [
    { priority: "高", done: false },
    { priority: "中", done: false },
    { priority: "低", done: true },
  ]

  assert.equal(calculateIncompleteTaskScore(user, tasks, now), 5 * 2 * 24 * 60 * 60 * 1000)
})

test("優先スコアは未読件数と未完了タスクを合算する", () => {
  const user = { id: 1, createdAt: daysAgo(2), unread: 2 }
  const tasks = [{ priority: "高", done: false }]
  const elapsed = 2 * 24 * 60 * 60 * 1000

  assert.equal(calculateUserPriorityScore(user, tasks, now), 3.5 * elapsed * 2 + 3 * elapsed)
})

test("ユーザを優先スコアの降順に並べ替える", () => {
  const users = [
    { id: 1, createdAt: daysAgo(1), unread: 0 },
    { id: 2, createdAt: daysAgo(1), unread: 1 },
    { id: 3, createdAt: daysAgo(3), unread: 0 },
  ]
  const tasksByUser = { 1: [{ priority: "高", done: false }] }

  assert.deepEqual(sortUsersByPriority(users, tasksByUser, now).map((user) => user.id), [2, 1, 3])
})
