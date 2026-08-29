<script setup>
import { computed, inject, onMounted, ref } from "vue"
import { useRouter } from "vue-router"
import chatStore from "../store/chatStore.js"
import { formatBubbleTime, formatTaskDue } from "../utils/dateFormat.js"
import { chatStatusMeta, getChatStatus } from "../utils/chatStatus.js"
import { getReplyEstimate, getTaskDueEstimate } from "../utils/replyEstimate.js"
import { formatFileSize, MAX_ATTACHMENT_SIZE, readFileAsAttachment, splitMessageLinks } from "../utils/messageAttachments.js"
import { isCandidateTask } from "../utils/taskOwnership.js"

const userName = inject("userName")
const router = useRouter()
const messageText = ref("")
const showLogoutDialog = ref(false)
const fileInput = ref(null)
const pendingAttachments = ref([])
const attachmentError = ref("")
const taskError = ref("")
const completingTaskId = ref(null)
const candidateId = computed(() => chatStore.state.currentUser?.candidateId)
const candidate = computed(() => chatStore.state.candidates.find((item) => item.id === candidateId.value))
const messages = computed(() => chatStore.state.messagesByCandidate[candidateId.value] ?? [])
const tasks = computed(() => chatStore.state.tasksByCandidate[candidateId.value] ?? [])
const candidateTasks = computed(() => tasks.value.filter((task) => isCandidateTask(task) && !task.done))
const staffResponseTasks = computed(() => tasks.value.filter((task) => {
  const tag = task.tag === "スケジュール" ? "schedule" : task.tag === "質問" ? "question" : task.tag
  return !isCandidateTask(task) && !task.done && ["schedule", "question"].includes(tag)
}))
const latestMessage = computed(() => messages.value[messages.value.length - 1])
const chatStatus = computed(() => chatStatusMeta[getChatStatus(tasks.value, "candidate")].candidate)
const candidateTaskDue = computed(() => getTaskDueEstimate(candidateTasks.value))
const replyEstimate = computed(() => getReplyEstimate(staffResponseTasks.value))
const showReplyEstimate = computed(() => !candidateTasks.value.length && (staffResponseTasks.value.length || latestMessage.value?.senderRole === "candidate"))
const staffNames = computed(() => [...new Set(messages.value
  .filter((message) => message.senderRole === "staff" && message.userName)
  .map((message) => message.userName))])
const contactName = computed(() => staffNames.value.length ? staffNames.value.join("，") : "佐藤美咲")
const messageFrom = (message) => message.senderId === chatStore.state.currentUser?.id ? "me" : "staff"

onMounted(() => {
  if (!chatStore.state.candidates.length && chatStore.state.currentUser?.id) chatStore.enter(chatStore.state.currentUser.id)
})

const sendMessage = async () => {
  const text = messageText.value.trim()
  if (!text && !pendingAttachments.value.length) return
  const attachments = pendingAttachments.value
  messageText.value = ""
  pendingAttachments.value = []
  attachmentError.value = ""
  await chatStore.sendMessage(candidateId.value, text, attachments)
}
const openFilePicker = () => fileInput.value?.click()
const handleFiles = async (event) => {
  const files = [...(event.target.files ?? [])]
  event.target.value = ""
  if (!files.length) return
  const acceptedFiles = files.filter((file) => file.size <= MAX_ATTACHMENT_SIZE)
  attachmentError.value = acceptedFiles.length < files.length ? "5MBを超えるファイルは添付できません．" : ""
  try {
    const attachments = await Promise.all(acceptedFiles.map(readFileAsAttachment))
    pendingAttachments.value.push(...attachments)
  } catch (error) {
    attachmentError.value = error.message
  }
}
const removeAttachment = (index) => pendingAttachments.value.splice(index, 1)
const completeTask = async (task) => {
  if (completingTaskId.value) return
  taskError.value = ""
  completingTaskId.value = task.id
  try {
    await chatStore.completeTask(candidateId.value, task.id)
  } catch (error) {
    taskError.value = error.message || "タスクを完了できませんでした．"
  } finally {
    completingTaskId.value = null
  }
}

const requestLogout = () => { showLogoutDialog.value = true }
const onExit = () => {
  chatStore.exit()
  userName.value = ""
  router.push({ name: "login" })
}
</script>

<template>
  <v-main class="candidate-page">
    <v-card class="candidate-chat" rounded="xl" border elevation="2">
      <header class="candidate-header">
        <div class="header-title"><v-avatar color="primary" size="42">✓</v-avatar><div><strong>楽楽採用管理</strong><small>採用担当者とのチャット</small></div></div>
        <v-btn variant="text" @click="requestLogout">退出</v-btn>
      </header>
      <div class="contact-bar"><div class="contact-person"><v-avatar :color="candidate?.color || 'primary'" size="38">採</v-avatar><div><strong>{{ contactName }}</strong><small>メッセージを送信できます</small><v-chip :color="chatStatus.color" size="small" variant="tonal" :prepend-icon="chatStatus.icon">{{ chatStatus.label }}</v-chip><small v-if="candidateTasks.length" class="reply-estimate"><v-icon size="13" icon="mdi-checkbox-marked-outline" /> あなたの対応期限：{{ candidateTaskDue }}</small><small v-else-if="showReplyEstimate" class="reply-estimate"><v-icon size="13" icon="mdi-clock-outline" /> 担当者の返信目安：{{ replyEstimate }}</small></div></div></div>
      <section class="messages">
        <div v-if="!messages.length" class="empty-message">メッセージはまだありません．</div>
        <article v-for="message in messages" :key="message.id" class="message-row" :class="messageFrom(message)">
          <v-avatar v-if="messageFrom(message) === 'staff'" :color="candidate?.color || 'primary'" size="32">採</v-avatar>
          <div class="message-content">
            <div class="message-bubble-wrap">
              <small v-if="messageFrom(message) === 'staff'" class="message-sender">{{ message.userName || "佐藤美咲" }}</small>
              <v-card class="message-bubble" :color="messageFrom(message) === 'me' ? 'green-lighten-5' : undefined" variant="flat">
                <v-card-text v-if="message.type === 'task'" class="message-text task-message-card">
                  <div v-if="message.taskPayload?.due" class="text-caption task-due">{{ formatTaskDue(message.taskPayload.due) }}</div>
                  <div class="font-weight-bold">{{ message.taskPayload?.title }}</div>
                  <div class="text-caption">
                    <template v-for="(part, index) in splitMessageLinks(message.taskPayload?.description || message.text)" :key="`${message.id}-task-part-${index}`">
                      <a v-if="part.type === 'link'" :href="part.value" target="_blank" rel="noopener noreferrer" class="message-link">{{ part.value }}</a>
                      <span v-else>{{ part.value }}</span>
                    </template>
                  </div>
                  <div v-if="message.attachments?.length" class="message-attachments">
                    <template v-for="(attachment, attachmentIndex) in message.attachments" :key="`${message.id}-task-${attachment.name}-${attachmentIndex}`">
                      <a v-if="attachment.type?.startsWith('image/')" :href="attachment.data" target="_blank" rel="noopener noreferrer" class="image-attachment">
                        <img :src="attachment.data" :alt="attachment.name" />
                      </a>
                      <a v-else :href="attachment.data" :download="attachment.name" class="file-attachment">
                        <v-icon icon="mdi-file-outline" size="20" />
                        <span>{{ attachment.name }}</span>
                        <small>{{ formatFileSize(attachment.size) }}</small>
                      </a>
                    </template>
                  </div>
                </v-card-text>
                <v-card-text v-else class="message-text">
                  <template v-for="(part, index) in splitMessageLinks(message.text)" :key="`${message.id}-part-${index}`">
                    <a v-if="part.type === 'link'" :href="part.value" target="_blank" rel="noopener noreferrer" class="message-link">{{ part.value }}</a>
                    <span v-else>{{ part.value }}</span>
                  </template>
                  <div v-if="message.attachments?.length" class="message-attachments">
                    <template v-for="(attachment, attachmentIndex) in message.attachments" :key="`${message.id}-${attachment.name}-${attachmentIndex}`">
                      <a v-if="attachment.type?.startsWith('image/')" :href="attachment.data" target="_blank" rel="noopener noreferrer" class="image-attachment">
                        <img :src="attachment.data" :alt="attachment.name" />
                      </a>
                      <a v-else :href="attachment.data" :download="attachment.name" class="file-attachment">
                        <v-icon icon="mdi-file-outline" size="20" />
                        <span>{{ attachment.name }}</span>
                        <small>{{ formatFileSize(attachment.size) }}</small>
                      </a>
                    </template>
                  </div>
                </v-card-text>
              </v-card>
            </div>
            <div class="message-meta">
              <small v-if="messageFrom(message) === 'me' && message.readAt" class="message-read-status">既読</small>
              <small class="message-time">{{ formatBubbleTime(message.time) }}</small>
            </div>
          </div>
        </article>
      </section>
      <section v-if="candidateTasks.length" class="candidate-task-strip">
        <v-alert v-if="taskError" type="error" variant="tonal" density="compact" class="candidate-task-error">{{ taskError }}</v-alert>
        <v-card v-for="task in candidateTasks" :key="'open-task-' + task.id" class="candidate-task-card" variant="flat">
          <v-card-text class="candidate-task-card-row">
            <v-checkbox
              :model-value="task.done"
              hide-details
              density="compact"
              aria-label="タスクを完了する"
              :disabled="completingTaskId === task.id"
              @update:model-value="() => completeTask(task)"
            />
            <div class="candidate-task-card-main">
              <div v-if="task.due" class="text-caption task-due">{{ formatTaskDue(task.due) }}</div>
              <div class="font-weight-bold">{{ task.title }}</div>
              <div class="text-caption">{{ task.description }}</div>
            </div>
          </v-card-text>
        </v-card>
      </section>
      <div class="composer-area">
        <div v-if="pendingAttachments.length || attachmentError" class="composer-attachments">
          <v-alert v-if="attachmentError" type="error" variant="tonal" density="compact">{{ attachmentError }}</v-alert>
          <div v-for="(attachment, index) in pendingAttachments" :key="`${attachment.name}-${index}`" class="pending-attachment">
            <img v-if="attachment.type.startsWith('image/')" :src="attachment.data" :alt="attachment.name" />
            <v-icon v-else icon="mdi-file-outline" size="20" />
            <span>{{ attachment.name }}</span>
            <small>{{ formatFileSize(attachment.size) }}</small>
            <v-btn icon="mdi-close" variant="text" size="x-small" aria-label="添付を取り消す" @click="removeAttachment(index)" />
          </div>
        </div>
        <v-form class="composer" @submit.prevent="sendMessage"><input ref="fileInput" class="file-input" type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip" tabindex="-1" hidden @change="handleFiles" /><v-btn icon="mdi-paperclip" class="composer-action" variant="text" size="small" type="button" aria-label="ファイルを添付" title="ファイルや写真を添付" @click="openFilePicker" /><v-text-field v-model="messageText" class="message-input" placeholder="メッセージを入力..." variant="solo-filled" rounded="lg" density="comfortable" hide-details /><v-btn icon="mdi-send" class="send-button" type="submit" aria-label="メッセージを送信" /></v-form>
      </div>
    </v-card>
    <v-dialog v-model="showLogoutDialog" max-width="380">
      <v-card rounded="lg">
        <v-card-title>ログアウトしますか？</v-card-title>
        <v-card-text>現在のチャットから退出します．</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="showLogoutDialog = false">キャンセル</v-btn>
          <v-btn color="primary" variant="flat" @click="onExit">ログアウト</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-main>
</template>

<style scoped>
.candidate-page { min-height: 100vh; min-height: 100dvh; padding: 24px; background: #f5f7fb; }
.candidate-chat { display: flex; flex-direction: column; max-width: 820px; height: calc(100vh - 48px); height: calc(100dvh - 48px); min-height: 560px; margin: 0 auto; overflow: hidden; }
.candidate-header, .contact-bar { display: flex; align-items: center; justify-content: space-between; padding: 16px 22px; border-bottom: 1px solid #e7e9ec; background: #fff; }
.header-title, .contact-bar, .contact-person { gap: 12px; }.header-title, .contact-person { display: flex; align-items: center; }.contact-person > div { display: grid; gap: 2px; min-width: 0; }.header-title > div { display: grid; gap: 2px; min-width: 0; }.header-title strong, .contact-person strong { overflow-wrap: anywhere; }.header-title small, .contact-bar small { color: #738099; font-size: 12px; }.contact-bar { background: #fbfcff; }.contact-person .v-chip { width: fit-content; max-width: 100%; margin-top: 3px; }.reply-estimate { display: flex; align-items: center; gap: 3px; color: #4b6385 !important; overflow-wrap: anywhere; }
.messages { flex: 1; overflow-y: auto; padding: clamp(22px, 4vw, 36px) clamp(24px, 5vw, 52px); background: #f5f6f7; }.empty-message { padding-top: 30%; color: #738099; text-align: center; }.message-row { display: flex; align-items: flex-end; gap: 10px; margin: 12px 0; }.message-row.me { justify-content: flex-end; }.message-content { display: flex; align-items: flex-end; gap: 6px; max-width: min(86%, 760px); }.message-row.me .message-content { flex-direction: row-reverse; }.message-bubble-wrap { max-width: 100%; }.message-sender { display: block; margin: 0 0 4px 6px; color: #738099; font-size: 11px; }.message-bubble { max-width: 100%; border: 0 !important; border-radius: 18px !important; background: #fff !important; box-shadow: 0 1px 2px rgba(0, 0, 0, .08) !important; }.message-row.me .message-bubble { background: #d7f8c7 !important; }.message-meta { display: flex; align-items: flex-end; gap: 4px; flex: 0 0 auto; margin-bottom: 2px; }.message-time, .message-read-status { color: #738099; font-size: 11px; white-space: nowrap; }.message-text { white-space: pre-line; line-height: 1.6; }.message-link { color: #1264c4; text-decoration: underline; overflow-wrap: anywhere; }.message-attachments { display: grid; gap: 8px; margin-top: 8px; }.image-attachment { display: block; max-width: min(280px, 100%); overflow: hidden; border-radius: 12px; }.image-attachment img { display: block; max-width: 100%; max-height: 240px; object-fit: cover; }.file-attachment, .pending-attachment { display: flex; align-items: center; gap: 8px; max-width: 100%; padding: 8px 10px; border: 1px solid #e1e8f0; border-radius: 12px; color: #31547c; background: #fff; text-decoration: none; box-shadow: 0 2px 8px rgba(42, 73, 116, .06); }.file-attachment span, .pending-attachment span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.file-attachment small, .pending-attachment small { flex: 0 0 auto; color: #738099; }.composer-area { border-top: 1px solid #e1e4e8; background: #f5f6f7; }.composer { display: flex; align-items: center; gap: 6px; padding: 10px 14px; background: #f5f6f7; }.file-input { display: none; }.composer-action { flex: 0 0 auto; color: #6d747c; }.message-input { flex: 1 1 auto; width: 100%; min-width: 0; }.composer :deep(.v-input) { flex: 1 1 auto; min-width: 0; }.message-input :deep(.v-field) { border-radius: 22px; background: #fff; }.message-input :deep(.v-field__outline) { --v-field-border-opacity: 0; }.send-button { flex: 0 0 auto; color: #fff !important; background: #06c755 !important; }.composer-attachments { display: flex; flex-wrap: wrap; gap: 8px; max-height: 180px; overflow-y: auto; padding: 10px 14px 0; }.composer-attachments .v-alert { flex: 1 0 100%; margin-bottom: 0; }.pending-attachment { min-width: 0; }.pending-attachment img { width: 32px; height: 32px; object-fit: cover; border-radius: 8px; }.task-message-card { display: flex; flex-direction: column; gap: 6px; }.task-due { color: #4b6385; }.candidate-task-strip { display: flex; flex-wrap: wrap; gap: 10px; padding: 12px clamp(24px, 5vw, 52px); overflow-x: auto; background: #fff; border-top: 1px solid #e7e9ec; }.candidate-task-error { flex: 1 0 100%; margin: 0; }.candidate-task-card { flex: 0 0 240px; }.candidate-task-card-row { display: flex; align-items: flex-start; gap: 4px; }.candidate-task-card-row :deep(.v-checkbox) { flex: 0 0 auto; }.candidate-task-card-main { flex: 1; min-width: 0; }
.candidate-task-card { border: 1px solid #e6ebf2 !important; border-radius: 16px !important; box-shadow: 0 4px 14px rgba(44, 62, 91, .06); }
.candidate-chat .message-input :deep(.v-field) { border: 1px solid #e6edf6; box-shadow: none; }
.candidate-chat .message-input :deep(.v-field__outline) { --v-field-border-opacity: 0; }

@media (max-width: 600px) {
  .candidate-page { min-height: 100dvh; padding: 0; }
  .candidate-chat { height: 100dvh; min-height: 0; border-radius: 0 !important; }
  .candidate-header, .contact-bar { padding: 12px 16px; }
  .candidate-header { gap: 8px; }
  .header-title, .contact-person { gap: 8px; }
  .header-title .v-avatar { width: 36px !important; height: 36px !important; }
  .messages { min-height: 0; padding: 16px 12px; }
  .message-content { max-width: calc(100vw - 58px); }
  .candidate-task-strip { flex: 0 1 auto; flex-direction: column; max-height: 32dvh; min-height: 0; padding: 8px 12px; overflow-x: hidden; overflow-y: auto; }
  .candidate-task-card { flex: 0 0 auto; width: 100%; }
  .composer { padding: 8px 10px calc(8px + env(safe-area-inset-bottom)); }
  .composer-attachments { padding-inline: 10px; }
}
</style>
