import { isCandidateTask } from "./taskOwnership.js"

const tagAliases = {
  スケジュール: "schedule",
  質問: "question",
  案内: "guidance",
  その他: "other",
}

export const chatStatusMeta = {
  responding: {
    staff: { label: "対応が必要", color: "blue", icon: "mdi-message-processing-outline" },
    candidate: { label: "担当者の返信待ち", color: "blue", icon: "mdi-message-processing-outline" },
  },
  preparing: {
    staff: { label: "準備中", color: "orange", icon: "mdi-clipboard-text-outline" },
    candidate: { label: "担当者が準備中", color: "orange", icon: "mdi-clipboard-text-outline" },
  },
  candidateWaiting: {
    staff: { label: "候補者の対応待ち", color: "purple", icon: "mdi-account-clock-outline" },
    candidate: { label: "あなたの対応が必要", color: "purple", icon: "mdi-account-clock-outline" },
  },
  none: {
    staff: { label: "対応なし", color: "grey", icon: "mdi-check-circle-outline" },
    candidate: { label: "対応なし", color: "grey", icon: "mdi-check-circle-outline" },
  },
}

const normalizeTag = (tag) => tagAliases[tag] ?? tag

/**
 * チャットの未完了タスクから，閲覧者が次に取るべき対応状況を算出する．
 * 候補者向け依頼タスクは候補者側の対応事項，それ以外は採用担当者側の内部Todoとして扱う．
 */
export const getChatStatus = (tasks = [], viewerRole = "staff") => {
  const openTasks = tasks.filter((task) => !task.done)
  const candidateTasks = openTasks.filter(isCandidateTask)
  const staffTasks = openTasks.filter((task) => !isCandidateTask(task))
  const staffTags = new Set(staffTasks.map((task) => normalizeTag(task.tag)))
  const hasResponseTask = staffTags.has("schedule") || staffTags.has("question")
  const hasPreparationTask = staffTags.has("guidance") || staffTags.has("other")

  if (viewerRole === "candidate") {
    if (candidateTasks.length) return "candidateWaiting"
    if (hasResponseTask) return "responding"
    if (hasPreparationTask) return "preparing"
    return "none"
  }

  if (hasResponseTask) return "responding"
  if (hasPreparationTask) return "preparing"
  if (candidateTasks.length) return "candidateWaiting"
  return "none"
}
