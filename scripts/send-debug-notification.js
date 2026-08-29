import { io } from "socket.io-client"

const baseUrl = process.env.CHATAPP_URL ?? "http://127.0.0.1:3000"
const args = process.argv.slice(2)
const getOption = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

const candidateId = getOption("--candidate-id")
const taskId = getOption("--task-id")
const socket = io(baseUrl, { transports: ["websocket"], timeout: 5000 })

const emitWithAck = (event, payload) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`${event}の応答がタイムアウトしました`)), 5000)
  const callback = (result) => {
    clearTimeout(timer)
    if (result?.error) reject(new Error(result.error))
    else resolve(result)
  }
  if (payload === undefined) socket.emit(event, callback)
  else socket.emit(event, payload, callback)
})

const close = (code = 0) => {
  socket.close()
  process.exitCode = code
}

socket.once("connect", async () => {
  try {
    const users = await emitWithAck("userListEvent")
    const staff = users.find((user) => user.role === "staff")
    if (!staff) throw new Error("採用担当者ユーザーが見つかりません")
    await emitWithAck("enterEvent", { userId: staff.id })

    const payload = taskId === undefined
      ? { all: true }
      : {}
    if (candidateId !== undefined) payload.candidateId = Number(candidateId)
    if (taskId !== undefined) payload.taskId = Number(taskId)
    const result = await emitWithAck("debugNotificationEvent", payload)
    const notifications = Array.isArray(result) ? result : [result]
    console.log(`デバッグ通知を${notifications.length}件送信しました`)
    console.log(JSON.stringify(notifications, null, 2))
    close()
  } catch (error) {
    console.error(`デバッグ通知の送信に失敗しました：${error.message}`)
    close(1)
  }
})

socket.once("connect_error", (error) => {
  console.error(`サーバーへ接続できませんでした：${error.message}`)
  close(1)
})
