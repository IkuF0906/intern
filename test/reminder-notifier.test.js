import test from "node:test"
import assert from "node:assert/strict"
import {
  createReminderNotifier,
  getNextReminderTime,
  getReminderSlotKey,
} from "../socket_event/reminderNotifier.js"

const createFakeIo = () => {
  const emitted = []
  return {
    emitted,
    sockets: {
      adapter: {
        rooms: new Map([["role:staff", new Set(["staff-socket"])]])
      }
    },
    to(room) {
      assert.equal(room, "role:staff")
      return {
        emit(event, notification) {
          emitted.push({ event, notification })
        }
      }
    }
  }
}

const localTime = (hour, minute = 0) => new Date(2026, 7, 27, hour, minute, 0, 0)

test("リマインド通知は9時と17時の定時だけ送信する", () => {
  const io = createFakeIo()
  const currentTime = { value: localTime(8, 59) }
  const snapshot = {
    candidates: [{ id: 1, name: "Cさん", color: "#2f67df" }],
    tasksByCandidate: {
      1: [
        { id: 10, title: "資料確認", description: "資料を確認する", due: "2026-08-30", priority: "高", tag: "質問", done: false },
        { id: 11, title: "面接調整", description: "候補日を確認する", due: "2026-08-28", priority: "中", tag: "スケジュール", done: false },
        { id: 12, title: "案内送付", description: "案内を送付する", due: "2026-08-28", priority: "低", tag: "案内", done: false },
      ]
    }
  }
  const notifier = createReminderNotifier({
    io,
    getSnapshot: () => snapshot,
    now: () => currentTime.value,
  })

  assert.deepEqual(notifier.check(), [])
  currentTime.value = localTime(9)
  const morning = notifier.check()
  assert.equal(morning.length, 1)
  assert.equal(io.emitted.length, 1)
  assert.equal(morning[0].type, "task_reminder_summary")
  assert.equal(morning[0].taskCount, 3)
  assert.deepEqual(morning[0].priorityCounts, { 高: 1, 中: 1, 低: 1 })
  assert.equal(getReminderSlotKey(currentTime.value), "2026-08-27-09:00")
  assert.deepEqual(notifier.check(), [])

  currentTime.value = localTime(17)
  const evening = notifier.check()
  assert.equal(evening.length, 1)
  assert.equal(io.emitted.length, 2)
  assert.notEqual(morning[0].id, evening[0].id)
})

test("次回の通知時刻は9時と17時を順番に返す", () => {
  assert.equal(getNextReminderTime(localTime(8, 30)).getHours(), 9)
  assert.equal(getNextReminderTime(localTime(9, 30)).getHours(), 17)
  const nextMorning = getNextReminderTime(localTime(18)).getDate()
  assert.equal(nextMorning, 28)
})

test("デバッグ通知は現在のリマインド対象を全件送信する", () => {
  const io = createFakeIo()
  const currentTime = { value: localTime(13) }
  const snapshot = {
    candidates: [
      { id: 1, name: "Cさん", color: "#2f67df" },
      { id: 2, name: "Bさん", color: "#2ea94f" },
    ],
    tasksByCandidate: {
      1: [
        { id: 10, title: "資料確認", description: "確認する", due: "2026-08-28", priority: "高", done: false },
        { id: 11, title: "完了済み", description: "対応済み", due: "2026-08-28", priority: "高", done: true },
      ],
      2: [
        { id: 20, title: "期限外", description: "まだ先", due: "2026-09-10", priority: "低", done: false },
      ],
    },
  }
  const notifier = createReminderNotifier({
    io,
    getSnapshot: () => snapshot,
    now: () => currentTime.value,
  })

  const notifications = notifier.sendDebugNotifications()
  assert.equal(notifications.type, "task_reminder_summary")
  assert.equal(notifications.taskCount, 1)
  assert.deepEqual(notifications.priorityCounts, { 高: 1, 中: 0, 低: 0 })
  assert.equal(io.emitted.length, 1)
  assert.equal(io.emitted[0].notification.id, notifications.id)
})
