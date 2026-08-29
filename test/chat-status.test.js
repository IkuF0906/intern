import test from "node:test"
import assert from "node:assert/strict"
import { getChatStatus, chatStatusMeta } from "../src/utils/chatStatus.js"
import { getReplyEstimate, getTaskDueEstimate } from "../src/utils/replyEstimate.js"

test("対応状況は閲覧者の役割ごとに次の行動を示す", () => {
  const tasks = [
    { tag: "question", done: false, sent: false },
    { tag: "candidate_request", done: false, sent: true },
  ]

  assert.equal(getChatStatus(tasks, "staff"), "responding")
  assert.equal(chatStatusMeta.responding.staff.label, "対応が必要")
  assert.equal(getChatStatus(tasks, "candidate"), "candidateWaiting")
  assert.equal(chatStatusMeta.candidateWaiting.candidate.label, "あなたの対応が必要")
})

test("候補者向けタスクの期限を採用担当者の返信目安として扱わない", () => {
  const now = new Date(2026, 7, 27)
  const candidateTasks = [{ sent: true, done: false, due: "2026-08-28" }]
  const staffTasks = [{ sent: false, done: false, due: "2026-08-29" }]

  assert.equal(getTaskDueEstimate(candidateTasks, now), "明日頃")
  assert.equal(getReplyEstimate(staffTasks, now), "8月29日頃")
})
