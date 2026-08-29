import test from "node:test"
import assert from "node:assert/strict"
import { getReminderTasks, isTaskDueForReminder } from "../src/utils/reminder.js"

const now = new Date("2026-08-27T10:00:00+09:00")

test("期限と優先度に応じてリマインド対象を判定する", () => {
  assert.equal(isTaskDueForReminder({ priority: "高", due: "2026-08-30", done: false }, now), true)
  assert.equal(isTaskDueForReminder({ priority: "低", due: "2026-08-28", done: false }, now), true)
  assert.equal(isTaskDueForReminder({ priority: "低", due: "2026-08-30", done: false }, now), false)
  assert.equal(isTaskDueForReminder({ priority: "高", due: "2026-08-20", done: false }, now), true)
  assert.equal(isTaskDueForReminder({ priority: "高", due: "未設定", done: false }, now), false)
  assert.equal(isTaskDueForReminder({ priority: "高", due: "2026-08-28", done: true }, now), false)
})

test("リマインド一覧は期限順，優先度順に並び，候補者情報を保持する", () => {
  const candidates = [{ id: 1, name: "Aさん" }, { id: 2, name: "Bさん" }]
  const tasks = {
    1: [
      { id: 2, title: "中優先度", priority: "中", due: "2026-08-29", done: false },
      { id: 1, title: "高優先度", priority: "高", due: "2026-08-29", done: false },
      { id: 3, title: "完了済み", priority: "高", due: "2026-08-27", done: true },
    ],
    2: [{ id: 4, title: "期限後", priority: "中", due: "2026-09-10", done: false }],
  }
  const reminders = getReminderTasks(tasks, candidates, now)
  assert.deepEqual(reminders.map((task) => task.id), [1, 2])
  assert.equal(reminders[0].candidate.name, "Aさん")
})
