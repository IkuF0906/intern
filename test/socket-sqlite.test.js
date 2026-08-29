import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawn } from "node:child_process"
import { DatabaseSync } from "node:sqlite"
import { io } from "socket.io-client"

const port = 4173
const baseUrl = `http://127.0.0.1:${port}`

const waitFor = (socket, event) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), 5000)
  socket.once(event, (data) => {
    clearTimeout(timer)
    resolve(data)
  })
})

const waitForServer = async (child) => {
  let output = ""
  child.stdout.on("data", (chunk) => { output += chunk.toString() })
  child.stderr.on("data", (chunk) => { output += chunk.toString() })
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Vite exited early: ${output}`)
    try {
      const response = await fetch(`${baseUrl}/`)
      if (response.ok) return
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Vite did not start: ${output}`)
}

test("Socket.IOのメッセージ・Todo・選考状況をSQLiteへ保存できる", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "chatapp-test-"))
  const databasePath = join(directory, "test.sqlite")
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm"
  const server = spawn(npmCommand, ["start", "--", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: join(import.meta.dirname, ".."),
    env: { ...process.env, CHATAPP_DB_PATH: databasePath },
    stdio: ["ignore", "pipe", "pipe"],
  })
  const sockets = []

  t.after(() => {
    for (const socket of sockets) socket.close()
    server.kill("SIGTERM")
    rmSync(directory, { recursive: true, force: true })
  })

  await waitForServer(server)
  const staff = io(baseUrl, { transports: ["websocket"] })
  const candidate = io(baseUrl, { transports: ["websocket"] })
  sockets.push(staff, candidate)
  await Promise.all([waitFor(staff, "connect"), waitFor(candidate, "connect")])

  const users = await new Promise((resolve) => staff.emit("userListEvent", resolve))
  const staffUser = users.find((user) => user.role === "staff")
  const candidateUser = users.find((user) => user.role === "candidate" && user.candidateId === 1)
  assert.ok(staffUser)
  assert.notEqual(staffUser.name, "採用担当者")
  assert.ok(candidateUser)
  const createdUser = await new Promise((resolve) => staff.emit("createUserEvent", { name: "追加候補者", role: "candidate" }, resolve))
  assert.equal(createdUser.role, "candidate")
  assert.ok(createdUser.candidateId)
  const secondStaffUser = await new Promise((resolve) => staff.emit("createUserEvent", { name: "鈴木健", role: "staff" }, resolve))
  assert.equal(secondStaffUser.role, "staff")
  const secondStaff = io(baseUrl, { transports: ["websocket"] })
  sockets.push(secondStaff)
  await waitFor(secondStaff, "connect")
  const secondStaffSnapshot = await new Promise((resolve) => secondStaff.emit("enterEvent", { userId: secondStaffUser.id }, resolve))
  assert.equal(secondStaffSnapshot.candidates.length, 0)

  const snapshot = await new Promise((resolve) => staff.emit("enterEvent", { userId: staffUser.id }, resolve))
  assert.ok(snapshot.candidates.length >= 20)
  assert.ok(Object.values(snapshot.messagesByCandidate).flat().length >= 40)
  assert.ok(Object.values(snapshot.tasksByCandidate).flat().length >= 53)
  assert.equal(snapshot.candidates.find((candidate) => candidate.id === 1).unread, 2)
  assert.equal(snapshot.candidates.find((candidate) => candidate.id === 10).unread, 4)
  assert.equal(snapshot.candidates.find((candidate) => candidate.id === 1).selectionStatus, "一次選考通過")
  assert.deepEqual(new Set(snapshot.candidates.slice(0, 20).map((candidate) => candidate.selectionStatus)), new Set(["未対応", "説明会済み", "一次選考通過", "二次選考通過", "内定", "見送り"]))
  assert.equal(snapshot.user.role, "staff")
  const addedCandidate = await new Promise((resolve) => {
    staff.emit("createCandidateEvent", { name: "斎藤美優" }, resolve)
  })
  assert.equal(addedCandidate.candidate.assignedStaffId, staffUser.id)
  const secondStaffAfterAdd = await new Promise((resolve) => secondStaff.emit("enterEvent", { userId: secondStaffUser.id }, resolve))
  assert.equal(secondStaffAfterAdd.candidates.length, 0)
  const deniedTask = await new Promise((resolve) => {
    secondStaff.emit("taskEvent", {
      action: "create",
      candidateId: 1,
      task: { title: "不正なタスク", description: "担当外候補者", due: "2099-01-01", priority: "低", done: false },
    }, resolve)
  })
  assert.equal(deniedTask.error, "candidate access denied")
  const debugNotificationReceived = waitFor(staff, "notificationEvent")
  const debugNotification = await new Promise((resolve) => {
    staff.emit("debugNotificationEvent", { candidateId: 1, taskId: 1 }, resolve)
  })
  const receivedDebugNotification = await debugNotificationReceived
  assert.equal(debugNotification.type, "task_reminder")
  assert.equal(debugNotification.taskId, 1)
  assert.equal(receivedDebugNotification.id, debugNotification.id)

  const candidateSnapshot = await new Promise((resolve) => candidate.emit("enterEvent", { userId: candidateUser.id }, resolve))
  assert.equal(candidateSnapshot.user.role, "candidate")
  assert.equal(candidateSnapshot.user.candidateId, 1)
  const seededCandidateTask = candidateSnapshot.tasksByCandidate[candidateUser.candidateId].find((task) => task.sent && task.tag === "candidate_request" && !task.done)
  assert.ok(seededCandidateTask)
  const seededTaskEventReceived = waitFor(staff, "taskEvent")
  const completedSeededTask = await new Promise((resolve) => {
    candidate.emit("completeTaskEvent", { candidateId: candidateUser.candidateId, taskId: seededCandidateTask.id }, resolve)
  })
  const seededTaskEvent = await seededTaskEventReceived
  assert.equal(completedSeededTask.task.done, true)
  assert.equal(seededTaskEvent.task.id, seededCandidateTask.id)
  assert.equal(seededTaskEvent.task.done, true)
  const received = waitFor(staff, "publishEvent")
  const savedMessage = await new Promise((resolve) => {
    candidate.emit("publishEvent", {
      candidateId: candidateUser.candidateId,
      text: "面接日程を確認しました",
      time: "12:00",
      attachments: [{ name: "面接案内.pdf", type: "application/pdf", size: 18, data: "data:application/pdf;base64,dGVzdA==" }],
    }, resolve)
  })
  const broadcastMessage = await received
  assert.equal(savedMessage.text, "面接日程を確認しました")
  assert.equal(savedMessage.senderId, candidateSnapshot.user.id)
  assert.equal(savedMessage.senderRole, "candidate")
  assert.equal(savedMessage.attachments[0].name, "面接案内.pdf")
  assert.equal(broadcastMessage.id, savedMessage.id)

  const dueDate = new Date()
  dueDate.setDate(dueDate.getDate() + 1)
  const due = [
    dueDate.getFullYear(),
    String(dueDate.getMonth() + 1).padStart(2, "0"),
    String(dueDate.getDate()).padStart(2, "0"),
  ].join("-")
  const savedTask = await new Promise((resolve) => {
    staff.emit("taskEvent", {
      action: "create",
      candidateId: candidateUser.candidateId,
      task: { title: "面接日程の確認", description: "候補者へ返信する", due, priority: "中", done: false },
    }, resolve)
  })
  assert.equal(savedTask.task.title, "面接日程の確認")

  const invalidCandidateTask = await new Promise((resolve) => {
    staff.emit("sendTaskEvent", {
      candidateId: candidateUser.candidateId,
      text: "期限を入力せずに送信するテスト",
      task: { title: "期限なしの依頼" },
      time: "12:55",
    }, resolve)
  })
  assert.equal(invalidCandidateTask.error, "task due is required")

  const taskEventReceived = waitFor(candidate, "taskEvent")
  const taskCardReceived = waitFor(candidate, "publishEvent")
  const sendTaskResult = await new Promise((resolve) => {
    staff.emit("sendTaskEvent", {
      candidateId: candidateUser.candidateId,
      text: "履歴書を提出してください．不明点があれば返信してください．",
      attachments: [{ name: "履歴書テンプレート.pdf", type: "application/pdf", size: 18, data: "data:application/pdf;base64,dGVzdA==" }],
      task: { title: "書類提出", due: "9/10", priority: "高", tag: "guidance" },
      time: "13:00",
    }, resolve)
  })
  const taskEvent = await taskEventReceived
  const taskCardMessage = await taskCardReceived
  assert.equal(sendTaskResult.task.title, "書類提出")
  assert.equal(sendTaskResult.task.tag, "candidate_request")
  assert.equal(sendTaskResult.task.sent, true)
  assert.equal(sendTaskResult.message.type, "task")
  assert.equal(sendTaskResult.message.text, "履歴書を提出してください．不明点があれば返信してください．")
  assert.equal(sendTaskResult.message.attachments[0].name, "履歴書テンプレート.pdf")
  assert.equal(sendTaskResult.message.taskPayload.title, "書類提出")
  assert.equal(taskEvent.task.sent, true)
  assert.equal(taskCardMessage.type, "task")
  assert.equal(taskCardMessage.taskPayload.title, "書類提出")

  const messagesReadEventReceived = waitFor(staff, "messagesReadEvent")
  const readMessagesResult = await new Promise((resolve) => {
    candidate.emit("readMessagesEvent", { candidateId: candidateUser.candidateId }, resolve)
  })
  const messagesReadEvent = await messagesReadEventReceived
  assert.ok(readMessagesResult.messageIds.includes(sendTaskResult.message.id))
  assert.ok(messagesReadEvent.messageIds.includes(sendTaskResult.message.id))
  assert.equal(messagesReadEvent.candidateId, candidateUser.candidateId)

  const staffTaskUpdateReceived = waitFor(staff, "taskEvent")
  const completedTask = await new Promise((resolve) => {
    candidate.emit("completeTaskEvent", { candidateId: candidateUser.candidateId, taskId: sendTaskResult.task.id }, resolve)
  })
  const staffTaskUpdate = await staffTaskUpdateReceived
  assert.equal(completedTask.task.done, true)
  assert.equal(staffTaskUpdate.task.id, sendTaskResult.task.id)
  assert.equal(staffTaskUpdate.task.done, true)

  const rejectedSendTask = await new Promise((resolve) => {
    candidate.emit("sendTaskEvent", { candidateId: candidateUser.candidateId, task: { title: "不正なタスク" }, time: "13:05" }, resolve)
  })
  assert.equal(rejectedSendTask.error, "only staff can manage tasks")

  const savedCandidate = await new Promise((resolve) => {
    staff.emit("candidateEvent", { candidateId: candidateUser.candidateId, status: "一次選考通過" }, resolve)
  })
  assert.equal(savedCandidate.selectionStatus, "一次選考通過")

  server.kill("SIGTERM")
  await new Promise((resolve) => setTimeout(resolve, 250))
  const database = new DatabaseSync(databasePath)
  assert.equal(database.prepare("SELECT role, candidate_id FROM users WHERE id = ?").get(candidateSnapshot.user.id).role, "candidate")
  assert.equal(database.prepare("SELECT sender_id FROM messages WHERE text = ?").get("面接日程を確認しました").sender_id, candidateSnapshot.user.id)
  assert.equal(JSON.parse(database.prepare("SELECT attachments FROM messages WHERE text = ?").get("面接日程を確認しました").attachments)[0].name, "面接案内.pdf")
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM messages WHERE text = ?").get("面接日程を確認しました").count, 1)
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM tasks WHERE title = ?").get("面接日程の確認").count, 1)
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM tasks WHERE title = ?").get("書類提出").count, 1)
  assert.equal(database.prepare("SELECT sent, done FROM tasks WHERE title = ?").get("書類提出").sent, 1)
  assert.equal(database.prepare("SELECT sent, done FROM tasks WHERE title = ?").get("書類提出").done, 1)
  const taskCardRow = database.prepare("SELECT type, task_payload FROM messages WHERE type = 'task' AND task_payload LIKE '%書類提出%'").get()
  assert.equal(taskCardRow.type, "task")
  assert.equal(JSON.parse(taskCardRow.task_payload).title, "書類提出")
  assert.ok(database.prepare("SELECT read_at FROM messages WHERE id = ?").get(sendTaskResult.message.id).read_at)
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM messages WHERE text = ?").get("不正なタスク").count, 0)
  assert.equal(database.prepare("SELECT selection_status FROM candidates WHERE id = 1").get().selection_status, "一次選考通過")
  database.close()
})
