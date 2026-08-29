<script setup>
import { computed, inject, onMounted, onUnmounted, ref, watch } from "vue"
import { useRouter } from "vue-router"
import chatStore from "../store/chatStore.js"
import { formatBubbleTime, formatLastContact, formatTaskDue } from "../utils/dateFormat.js"
import { sortUsersByPriority } from "../utils/userPriority.js"
import { chatStatusMeta, getChatStatus } from "../utils/chatStatus.js"
import { formatFileSize, MAX_ATTACHMENT_SIZE, readFileAsAttachment, splitMessageLinks } from "../utils/messageAttachments.js"
import { getReminderTasks, parseReminderDueDate } from "../utils/reminder.js"
import { isCandidateTask, isStaffTask } from "../utils/taskOwnership.js"

const userName = inject("userName")
const router = useRouter()
const messageText = ref("")
const candidateTaskMode = ref(false)
const candidateTaskTitle = ref("")
const candidateTaskDue = ref("")
const candidateTaskError = ref("")
const taskFilter = ref("all")
const completedTasksExpanded = ref(false)
const taskListCandidateFilter = ref("all")
const taskListTagFilter = ref("all")
const taskListCompletionFilter = ref("all")
const taskListSort = ref("due-asc")
const isCandidatePanelOpen = ref(true)
const isTaskPanelOpen = ref(true)
const isNarrowScreen = ref(false)
const showMobileCandidateList = ref(false)
const isReminderView = ref(false)
const isTaskListView = ref(false)
const fileInput = ref(null)
const pendingAttachments = ref([])
const attachmentError = ref("")
const showLogoutDialog = ref(false)
const showAccountDialog = ref(false)
const showAddCandidateDialog = ref(false)
const newCandidateName = ref("")
const candidateError = ref("")

const statusOptions = ["未対応", "説明会済み", "一次選考通過", "二次選考通過", "内定", "見送り"]
const tagMeta = {
  schedule: { label: "スケジュール", color: "blue" },
  question: { label: "質問", color: "orange" },
  guidance: { label: "案内", color: "green" },
  other: { label: "その他", color: "purple" },
  candidate_request: { label: "候補者への依頼", color: "indigo" },
}
const legacyTagKeys = {
  スケジュール: "schedule",
  質問: "question",
  案内: "guidance",
  その他: "other",
}
const normalizeTag = (tag) => legacyTagKeys[tag] ?? tag
const manualTagOptions = [
  { value: "schedule", title: "スケジュール" },
  { value: "question", title: "質問" },
  { value: "guidance", title: "案内" },
  { value: "other", title: "その他" },
]
const taskListTagOptions = [{ value: "all", title: "すべてのタグ" }, ...manualTagOptions]
const taskListCompletionOptions = [
  { value: "all", title: "すべての状態" },
  { value: "incomplete", title: "未完了のみ" },
  { value: "completed", title: "完了済みのみ" },
]
const taskListSortOptions = [
  { value: "due-asc", title: "期限が近い順" },
  { value: "priority", title: "優先度が高い順" },
  { value: "candidate", title: "候補者名順" },
  { value: "recent", title: "登録が新しい順" },
]
const priorityColor = (priority) => (priority === "高" ? "red" : priority === "低" ? "grey" : "orange")
const resolveTag = (tag) => tagMeta[normalizeTag(tag)] ?? { label: "未分類", color: "grey" }

const filterUnreadOnly = ref(false)
const filterIncompleteOnly = ref(false)
const filterTaskTag = ref("all")
const filterSelectionStatus = ref("all")
const selectionFilterOptions = [
  { title: "すべて", value: "all" },
  { title: "未対応", value: "未対応" },
  { title: "説明会済み", value: "説明会済み" },
  { title: "一次選考通過", value: "一次選考通過" },
  { title: "二次選考通過", value: "二次選考通過" },
  { title: "内定", value: "内定" },
  { title: "見送り", value: "見送り" },
]
const activeTaskFilterCount = computed(
  () => Number(filterTaskTag.value !== "all")
)
const activeSelectionFilterCount = computed(() => Number(filterSelectionStatus.value !== "all"))
const resetTaskFilters = () => {
  filterTaskTag.value = "all"
}
const resetSelectionFilter = () => {
  filterSelectionStatus.value = "all"
}

const candidates = computed(() => chatStore.state.candidates)
const currentUser = computed(() => chatStore.state.currentUser)
const currentTime = ref(Date.now())
let priorityTimer
const staffTasksForCandidate = (candidateId) => (chatStore.state.tasksByCandidate[candidateId] ?? []).filter(isStaffTask)
const sortedCandidates = computed(() =>
  sortUsersByPriority(
    candidates.value,
    Object.fromEntries(candidates.value.map((candidate) => [candidate.id, staffTasksForCandidate(candidate.id)])),
    currentTime.value,
  )
)
// 既読化直後に候補者パネルの表示位置が変わらないよう，パネル専用の表示順を一時的に保持する．
const candidatePanelOrder = ref(null)
const candidatePanelCandidates = computed(() => {
  if (!candidatePanelOrder.value) return sortedCandidates.value

  const candidatesById = new Map(sortedCandidates.value.map((candidate) => [candidate.id, candidate]))
  const frozenIds = new Set(candidatePanelOrder.value)
  const frozenCandidates = candidatePanelOrder.value
    .map((id) => candidatesById.get(id))
    .filter(Boolean)
  const newlyAddedCandidates = sortedCandidates.value.filter((candidate) => !frozenIds.has(candidate.id))
  return [...frozenCandidates, ...newlyAddedCandidates]
})
const freezeCandidatePanelOrder = () => {
  candidatePanelOrder.value = sortedCandidates.value.map((candidate) => candidate.id)
}
const releaseCandidatePanelOrder = () => {
  candidatePanelOrder.value = null
}
const taskListCandidateOptions = computed(() => [
  { value: "all", title: "すべての候補者" },
  ...sortedCandidates.value.map((candidate) => ({ value: candidate.id, title: candidate.name })),
])
const openTaskCount = (candidate) => staffTasksForCandidate(candidate.id).filter((task) => !task.done).length
const candidateHasTag = (candidate, tag) => staffTasksForCandidate(candidate.id).some((task) => normalizeTag(task.tag) === tag)
const tagOptions = computed(() => manualTagOptions.map((option) => option.value))
const filteredCandidates = computed(() =>
  candidatePanelCandidates.value.filter(
    (candidate) =>
      (!filterUnreadOnly.value || candidate.unread) &&
      (!filterIncompleteOnly.value || openTaskCount(candidate) > 0) &&
      (filterSelectionStatus.value === "all" || candidate.selectionStatus === filterSelectionStatus.value) &&
      (filterTaskTag.value === "all" || candidateHasTag(candidate, filterTaskTag.value))
  )
)
const selectedId = computed(() => chatStore.state.selectedCandidateId)
const selectedCandidate = computed(() => candidates.value.find((item) => item.id === selectedId.value))
const messages = computed(() => chatStore.state.messagesByCandidate[selectedId.value] ?? [])
const tasks = computed(() => chatStore.state.tasksByCandidate[selectedId.value] ?? [])
const taskForMessage = (message) => {
  const payload = message?.taskPayload
  if (message?.type !== "task" || !payload) return null
  if (payload.id != null) {
    const taskById = tasks.value.find((task) => String(task.id) === String(payload.id))
    if (taskById) return taskById
  }
  return tasks.value.find((task) => (
    isCandidateTask(task) &&
    task.title === payload.title &&
    task.description === payload.description &&
    (task.due ?? null) === (payload.due ?? null)
  )) ?? null
}
const isTaskMessageCompleted = (message) => taskForMessage(message)?.done ?? Boolean(message?.taskPayload?.done)
const staffTasks = computed(() => tasks.value.filter(isStaffTask))
const chatStatus = computed(() => chatStatusMeta[getChatStatus(tasks.value, "staff")].staff)
const filteredTasks = computed(() => staffTasks.value.filter((task) => taskFilter.value === "all" || normalizeTag(task.tag) === taskFilter.value))
const taskGroups = computed(() => [
  { key: "incomplete", label: "未完了", tasks: filteredTasks.value.filter((task) => !task.done) },
  { key: "completed", label: "完了済み", tasks: filteredTasks.value.filter((task) => task.done) },
].filter((group) => group.tasks.length))
const counts = computed(() => ({
  all: staffTasks.value.length,
  schedule: staffTasks.value.filter((task) => normalizeTag(task.tag) === "schedule").length,
  question: staffTasks.value.filter((task) => normalizeTag(task.tag) === "question").length,
  guidance: staffTasks.value.filter((task) => normalizeTag(task.tag) === "guidance").length,
  other: staffTasks.value.filter((task) => normalizeTag(task.tag) === "other").length,
}))
const allStaffTaskItems = computed(() => candidates.value.flatMap((candidate) =>
  staffTasksForCandidate(candidate.id).map((task) => ({ ...task, candidate })),
))
const incompleteTasks = computed(() =>
  allStaffTaskItems.value.filter((task) => !task.done),
)
const staffTasksByCandidate = computed(() => Object.fromEntries(
  candidates.value.map((candidate) => [candidate.id, staffTasksForCandidate(candidate.id)]),
))
const reminderTasks = computed(() =>
  getReminderTasks(staffTasksByCandidate.value, candidates.value, currentTime.value),
)
const totalIncompleteTasks = computed(() => incompleteTasks.value.length)
const reminderCount = computed(() => reminderTasks.value.length)
const notifications = computed(() => chatStore.state.notifications)
const unreadNotificationCount = computed(() =>
  notifications.value.filter((notification) => !notification.read).length,
)
const snackbarNotification = ref(null)
const showNotificationSnackbar = ref(false)
const showNextNotification = () => {
  if (showNotificationSnackbar.value || !chatStore.state.notificationQueue.length) return
  snackbarNotification.value = chatStore.state.notificationQueue.shift()
  showNotificationSnackbar.value = true
}
const allTaskListItems = computed(() => allStaffTaskItems.value)
const filteredTaskList = computed(() => allTaskListItems.value.filter((task) =>
  (taskListCandidateFilter.value === "all" || task.candidate.id === taskListCandidateFilter.value) &&
  (taskListTagFilter.value === "all" || normalizeTag(task.tag) === taskListTagFilter.value) &&
  (taskListCompletionFilter.value === "all" || (taskListCompletionFilter.value === "completed" ? task.done : !task.done)),
))
const taskPriorityOrder = { 高: 0, 中: 1, 低: 2 }
const taskDueTime = (task) => parseReminderDueDate(task.due, currentTime.value)?.getTime() ?? Number.POSITIVE_INFINITY
const sortedTaskList = computed(() => {
  const list = [...filteredTaskList.value]
  if (taskListSort.value === "priority") {
    return list.sort((left, right) => (taskPriorityOrder[left.priority] ?? 1) - (taskPriorityOrder[right.priority] ?? 1) || taskDueTime(left) - taskDueTime(right))
  }
  if (taskListSort.value === "candidate") {
    return list.sort((left, right) => left.candidate.name.localeCompare(right.candidate.name, "ja") || left.id - right.id)
  }
  if (taskListSort.value === "recent") return list.sort((left, right) => right.id - left.id)
  return list.sort((left, right) => taskDueTime(left) - taskDueTime(right) || (taskPriorityOrder[left.priority] ?? 1) - (taskPriorityOrder[right.priority] ?? 1) || left.id - right.id)
})
const totalTasksCount = computed(() => sortedTaskList.value.length)
const reminderTodayCount = computed(() => {
  const now = new Date(currentTime.value)
  return reminderTasks.value.filter((task) => {
    const due = parseReminderDueDate(task.due, now)
    return due && due.getFullYear() === now.getFullYear() && due.getMonth() === now.getMonth() && due.getDate() === now.getDate()
  }).length
})
const reminderHighCount = computed(() => reminderTasks.value.filter((task) => task.priority === "高").length)
const reminderDueLabel = (task) => {
  const now = new Date(currentTime.value)
  const due = parseReminderDueDate(task.due, now)
  if (!due) return formatTaskDue(task.due)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate())
  const diffDays = Math.ceil((dueDay.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
  if (diffDays < 0) return "期限超過"
  if (diffDays === 0) return "今日まで"
  if (diffDays === 1) return "明日まで"
  return `${diffDays}日後まで`
}

const showTaskForm = ref(false)
const editingTaskId = ref(null)
const emptyTask = () => ({ tag: "schedule", title: "", description: "", due: "", priority: "中" })
const newTask = ref(emptyTask())
const isTaskFormValid = computed(() =>
  Boolean(newTask.value.tag && newTask.value.title.trim() && newTask.value.description.trim() && newTask.value.due)
)
const isCandidateTaskValid = computed(() =>
  Boolean(selectedId.value && messageText.value.trim() && candidateTaskTitle.value.trim() && candidateTaskDue.value),
)
const openCreateForm = () => {
  editingTaskId.value = null
  newTask.value = emptyTask()
  showTaskForm.value = true
}
const closeTaskForm = () => {
  showTaskForm.value = false
  editingTaskId.value = null
}
const toggleTaskForm = () => {
  if (showTaskForm.value) closeTaskForm()
  else openCreateForm()
}
const startEditTask = (task) => {
  editingTaskId.value = task.id
  newTask.value = {
    tag: normalizeTag(task.tag),
    title: task.title,
    description: task.description ?? "",
    due: task.due ?? "",
    priority: task.priority ?? "中",
  }
  showTaskForm.value = true
}

const updateScreenMode = () => {
  const narrow = window.innerWidth <= 900
  if (narrow !== isNarrowScreen.value) {
    isNarrowScreen.value = narrow
    showMobileCandidateList.value = narrow
  }
}

onMounted(() => {
  if (!selectedId.value && sortedCandidates.value.length) chatStore.selectCandidate(sortedCandidates.value[0].id)
  updateScreenMode()
  window.addEventListener("resize", updateScreenMode)
  priorityTimer = window.setInterval(() => {
    currentTime.value = Date.now()
  }, 60 * 1000)
  showNextNotification()
})
watch(filteredCandidates, (nextCandidates) => {
  // 未読フィルタ中は候補者選択で未読数が0になり，次の候補者を連鎖選択するため自動切り替えしない．
  if (filterUnreadOnly.value) return
  if (nextCandidates.length && !nextCandidates.some((candidate) => candidate.id === selectedId.value)) {
    chatStore.selectCandidate(nextCandidates[0].id)
  }
})
watch(selectedId, () => {
  completedTasksExpanded.value = false
})
watch(() => chatStore.state.notificationQueue.length, () => {
  showNextNotification()
})
watch(showNotificationSnackbar, (isVisible) => {
  if (!isVisible) showNextNotification()
})

onUnmounted(() => {
  window.removeEventListener("resize", updateScreenMode)
  window.clearInterval(priorityTimer)
})

const candidatePreview = (candidate) => {
  const list = chatStore.state.messagesByCandidate[candidate.id] ?? []
  const last = list[list.length - 1]
  const text = last?.text || (last?.attachments?.length ? `添付：${last.attachments[0].name}` : "まだメッセージがありません")
  return { text, time: last?.time ?? "" }
}
const candidateTaskCount = (candidate) => (chatStore.state.tasksByCandidate[candidate.id] ?? []).length
const messageFrom = (message) => {
  if (message.senderId === chatStore.state.currentUser?.id) return "me"
  return message.senderRole === "staff" ? "staff" : "candidate"
}
const toggleCandidatePanel = () => {
  if (isNarrowScreen.value) {
    showMobileCandidateList.value = !showMobileCandidateList.value
    return
  }
  isCandidatePanelOpen.value = !isCandidatePanelOpen.value
}
const toggleTaskPanel = () => { isTaskPanelOpen.value = !isTaskPanelOpen.value }
const showCandidatePanel = computed(() => isCandidatePanelOpen.value && !isReminderView.value && !isTaskListView.value)
const showTaskPanel = computed(() => isTaskPanelOpen.value && !isReminderView.value && !isTaskListView.value)
const openReminderView = () => {
  releaseCandidatePanelOrder()
  isReminderView.value = true
  isTaskListView.value = false
  if (isNarrowScreen.value) showMobileCandidateList.value = false
}
const closeReminderView = () => { isReminderView.value = false }
const openTaskListView = () => {
  releaseCandidatePanelOrder()
  isTaskListView.value = true
  isReminderView.value = false
  taskListCandidateFilter.value = "all"
  taskListTagFilter.value = "all"
  taskListCompletionFilter.value = "all"
  if (isNarrowScreen.value) showMobileCandidateList.value = false
}
const closeTaskListView = () => { isTaskListView.value = false }
const openCandidateView = () => {
  closeReminderView()
  closeTaskListView()
  if (isNarrowScreen.value) showMobileCandidateList.value = true
}
const openNotification = (notification) => {
  if (!notification) return
  chatStore.markNotificationRead(notification.id)
  openReminderView()
  showNotificationSnackbar.value = false
}

const selectCandidate = (id) => {
  const candidate = candidates.value.find((item) => item.id === id)
  if (selectedId.value !== id || Number(candidate?.unread) > 0) {
    // 前回の既読化を今回の候補者クリック直前に反映し，今回の候補者は新しい位置で固定する．
    freezeCandidatePanelOrder()
  }
  closeReminderView()
  closeTaskListView()
  chatStore.selectCandidate(id)
  closeCandidateTaskComposer()
  messageText.value = ""
  pendingAttachments.value = []
  attachmentError.value = ""
  if (isNarrowScreen.value) showMobileCandidateList.value = false
}
const setReminderTaskDone = (task, done) => {
  chatStore.updateTask(task.candidate.id, task.id, { done })
}
const onStatusChange = (status) => chatStore.setSelectionStatus(selectedId.value, status)

const sendMessage = async () => {
  if (candidateTaskMode.value) {
    await sendCandidateTask()
    return
  }
  const text = messageText.value.trim()
  if ((!text && !pendingAttachments.value.length) || !selectedId.value) return
  const attachments = pendingAttachments.value
  messageText.value = ""
  pendingAttachments.value = []
  attachmentError.value = ""
  await chatStore.sendMessage(selectedId.value, text, attachments)
}
const openCandidateTaskComposer = () => {
  candidateTaskMode.value = true
  candidateTaskError.value = ""
  if (!candidateTaskTitle.value.trim() && messageText.value.trim()) {
    candidateTaskTitle.value = messageText.value.trim().split("\n")[0].slice(0, 60)
  }
}
const closeCandidateTaskComposer = () => {
  candidateTaskMode.value = false
  candidateTaskTitle.value = ""
  candidateTaskDue.value = ""
  candidateTaskError.value = ""
}
const sendCandidateTask = async () => {
  if (!isCandidateTaskValid.value) {
    candidateTaskError.value = "メッセージ，タスク名，対応期限を入力してください．"
    return
  }
  const text = messageText.value.trim()
  const attachments = pendingAttachments.value
  const task = {
    title: candidateTaskTitle.value.trim(),
    description: text,
    due: candidateTaskDue.value,
    priority: "中",
    tag: "candidate_request",
    done: false,
  }
  try {
    await chatStore.sendTask(selectedId.value, task, text, attachments)
    messageText.value = ""
    pendingAttachments.value = []
    attachmentError.value = ""
    closeCandidateTaskComposer()
  } catch (error) {
    candidateTaskError.value = error.message
  }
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
const addTask = (message) => {
  editingTaskId.value = null
  newTask.value = {
    tag: "question",
    title: message.text.split("\n")[0],
    description: message.text,
    due: "",
    priority: "中",
  }
  showTaskForm.value = true
  isTaskPanelOpen.value = true
}
const setTaskDone = (task, done) => chatStore.updateTask(selectedId.value, task.id, { done })
const submitTask = async () => {
  if (!isTaskFormValid.value || !selectedId.value) return
  const payload = { ...newTask.value, title: newTask.value.title.trim(), description: newTask.value.description.trim() }
  if (editingTaskId.value) {
    await chatStore.updateTask(selectedId.value, editingTaskId.value, payload)
  } else {
    await chatStore.createTask(selectedId.value, { ...payload, done: false })
  }
  closeTaskForm()
}
const removeTask = (task) => {
  if (editingTaskId.value === task.id) closeTaskForm()
  chatStore.deleteTask(selectedId.value, task.id)
}

const requestLogout = () => { showLogoutDialog.value = true }
const openAddCandidate = () => {
  newCandidateName.value = ""
  candidateError.value = ""
  showAddCandidateDialog.value = true
}
const addCandidate = async () => {
  try {
    const result = await chatStore.createCandidate(newCandidateName.value)
    showAddCandidateDialog.value = false
    candidateError.value = ""
    selectCandidate(result.candidate.id)
  } catch (error) {
    candidateError.value = error.message
  }
}
const onExit = () => {
  chatStore.exit()
  userName.value = ""
  router.push({ name: "login" })
}
</script>

<template>
  <v-layout class="chat-layout">
    <v-navigation-drawer
      permanent
      :width="64"
      :mobile-breakpoint="0"
      location="left"
      :elevation="0"
      class="icon-drawer"
    >
      <v-btn
        :color="isReminderView ? undefined : 'primary'"
        :variant="isReminderView ? 'text' : 'tonal'"
        icon="mdi-home-outline"
        size="large"
        aria-label="チャットに戻る"
        title="チャット"
        @click="openCandidateView"
      />
      <v-badge :content="reminderCount" :model-value="reminderCount > 0" color="error">
          <v-btn
            :color="isReminderView ? 'primary' : undefined"
            :variant="isReminderView ? 'flat' : 'text'"
            icon="mdi-bell-outline"
            size="large"
            aria-label="リマインド一覧を表示"
            title="リマインド"
            @click="openReminderView"
          />
      </v-badge>
      <v-btn
        :color="isTaskListView ? 'primary' : undefined"
        :variant="isTaskListView ? 'flat' : 'text'"
        icon="mdi-format-list-checks"
        size="large"
        aria-label="タスク一覧を表示"
        title="タスク"
        @click="openTaskListView"
      />
      <div class="icon-drawer-spacer" />
      <v-btn
        v-if="currentUser?.role === 'staff'"
        icon="mdi-account-plus-outline"
        size="large"
        variant="text"
        aria-label="候補者を追加"
        title="候補者を追加"
        @click="openAddCandidate"
      />
      <v-btn
        v-if="currentUser?.role === 'staff'"
        class="account-button"
        variant="text"
        size="large"
        aria-label="アカウント情報を表示"
        title="アカウント情報"
        @click="showAccountDialog = true"
      >
        <v-avatar color="primary" size="34">{{ currentUser.name?.[0] ?? "?" }}</v-avatar>
      </v-btn>
    </v-navigation-drawer>

    <v-main class="chat-shell-wrapper">
      <div class="chat-shell" :class="{ 'left-closed': !showCandidatePanel, 'right-closed': !showTaskPanel, 'both-closed': !showCandidatePanel && !showTaskPanel, 'mobile-candidate-list': isNarrowScreen && showMobileCandidateList }">

      <v-sheet v-if="!isReminderView && !isTaskListView && ((!isNarrowScreen && showCandidatePanel) || (isNarrowScreen && showMobileCandidateList))" class="panel candidate-panel" rounded="lg" border>
        <div class="brand-row">
          <v-avatar color="primary" size="32" rounded="lg">✓</v-avatar>
          <span class="text-h6 font-weight-bold">楽楽採用管理</span>
          <v-btn v-if="!isNarrowScreen" class="panel-toggle-button panel-close-button" icon="mdi-close" size="small" variant="text" aria-label="候補者一覧を閉じる" title="候補者一覧を閉じる" @click="toggleCandidatePanel" />
        </div>
        <div class="filter-row">
          <v-menu :close-on-content-click="false" location="bottom start">
            <template #activator="{ props }">
              <v-btn v-bind="props" variant="tonal" color="primary" rounded="lg" class="filter-trigger" block>
                <span class="filter-label">タスクタグ</span>
                <v-chip v-if="activeTaskFilterCount" size="x-small" color="primary" variant="tonal" class="filter-count">{{ activeTaskFilterCount }}</v-chip>
                <v-spacer /><v-icon icon="mdi-chevron-down" size="18" />
              </v-btn>
            </template>
            <v-card min-width="240" class="filter-menu-card" rounded="lg" elevation="4">
              <v-card-text>
                <v-radio-group v-model="filterTaskTag" hide-details>
                  <v-radio label="すべて" value="all" />
                  <v-divider class="my-2" />
                  <v-radio v-for="tag in tagOptions" :key="tag" :label="resolveTag(tag).label" :value="tag" />
                </v-radio-group>
                <v-btn v-if="activeTaskFilterCount" variant="text" size="small" block class="mt-2" @click="resetTaskFilters">タグフィルタを解除</v-btn>
              </v-card-text>
            </v-card>
          </v-menu>
          <v-menu :close-on-content-click="false" location="bottom end">
            <template #activator="{ props }">
              <v-btn v-bind="props" variant="tonal" color="primary" rounded="lg" class="selection-filter-trigger" block>
                <span class="filter-label">選考状況</span>
                <v-chip v-if="activeSelectionFilterCount" size="x-small" color="primary" variant="tonal" class="filter-count">{{ activeSelectionFilterCount }}</v-chip>
                <v-spacer /><v-icon icon="mdi-chevron-down" size="18" />
              </v-btn>
            </template>
            <v-card min-width="220" class="filter-menu-card" rounded="lg" elevation="4">
              <v-card-text>
                <v-radio-group v-model="filterSelectionStatus" hide-details>
                  <v-radio label="すべて" value="all" />
                  <v-divider class="my-2" />
                  <v-radio v-for="option in selectionFilterOptions.slice(1)" :key="option.value" :label="option.title" :value="option.value" />
                </v-radio-group>
                <v-btn v-if="activeSelectionFilterCount" variant="text" size="small" block @click="resetSelectionFilter">選考状況フィルタを解除</v-btn>
              </v-card-text>
            </v-card>
          </v-menu>
        </div>
        <div class="checkbox-filter-row" aria-label="追加条件">
          <div class="checkbox-filter-heading">
            <v-icon icon="mdi-tune-variant" size="15" />
            <span>追加条件</span>
          </div>
          <div class="checkbox-filter-controls">
            <v-checkbox v-model="filterUnreadOnly" label="未読" density="compact" hide-details />
            <v-checkbox v-model="filterIncompleteOnly" label="未完了タスク" density="compact" hide-details />
          </div>
        </div>
        <v-list class="candidate-list" nav>
          <v-list-item
            v-for="candidate in filteredCandidates"
            :key="candidate.id"
            :active="candidate.id === selectedId"
            rounded="lg"
            @click="selectCandidate(candidate.id)"
          >
            <template #prepend>
              <v-avatar :color="candidate.color" size="38">{{ candidate.name[0] }}</v-avatar>
            </template>
            <v-list-item-title class="font-weight-bold">{{ candidate.name }}</v-list-item-title>
            <v-list-item-subtitle>{{ candidatePreview(candidate).text }}</v-list-item-subtitle>
            <template #append>
              <div class="candidate-meta">
                <span class="text-caption text-medium-emphasis">{{ formatLastContact(candidatePreview(candidate).time) }}</span>
                <div class="candidate-counts">
                  <span class="count-pill unread"><v-icon size="14" icon="mdi-message-text" /> {{ candidate.unread ?? 0 }}</span>
                  <span class="count-pill tasks"><v-icon size="14" icon="mdi-checkbox-marked-outline" /> {{ openTaskCount(candidate) }}</span>
                </div>
              </div>
            </template>
          </v-list-item>
          <v-list-item v-if="!filteredCandidates.length">
            <v-list-item-title class="text-caption text-medium-emphasis">該当する候補者がいません</v-list-item-title>
          </v-list-item>
        </v-list>
        <div class="candidate-legend text-caption text-medium-emphasis">
          <span><v-icon size="14" icon="mdi-message-text" /> 未読メッセージ</span>
          <span><v-icon size="14" icon="mdi-checkbox-marked-outline" /> 残りタスク</span>
        </div>
      </v-sheet>

      <v-sheet v-if="isTaskListView" class="panel conversation task-list-view" rounded="lg" border>
        <div class="conversation-header reminder-header">
          <v-btn icon="mdi-home-outline" size="small" variant="tonal" color="primary" aria-label="チャットに戻る" title="チャットに戻る" @click="openCandidateView" />
          <div class="conversation-header-main">
            <div class="text-subtitle-1 font-weight-bold">タスク一覧</div>
            <div class="text-caption text-medium-emphasis">候補者ごとの対応事項を一覧で管理</div>
          </div>
          <v-chip color="primary" size="small" variant="tonal">{{ totalTasksCount }}件</v-chip>
        </div>
        <div class="task-list-toolbar">
          <div class="task-list-filter-group">
            <div class="task-list-control-heading">
              <v-icon icon="mdi-filter-variant" size="16" />
              <span>絞り込み</span>
            </div>
            <div class="task-list-filter-controls">
              <v-select
                v-model="taskListCandidateFilter"
                :items="taskListCandidateOptions"
                item-title="title"
                item-value="value"
                label="候補者"
                variant="solo-filled"
                rounded="lg"
                density="compact"
                hide-details
              />
              <v-select
                v-model="taskListTagFilter"
                :items="taskListTagOptions"
                item-title="title"
                item-value="value"
                label="タグ"
                variant="solo-filled"
                rounded="lg"
                density="compact"
                hide-details
              />
              <v-select
                v-model="taskListCompletionFilter"
                :items="taskListCompletionOptions"
                item-title="title"
                item-value="value"
                label="状態"
                variant="solo-filled"
                rounded="lg"
                density="compact"
                hide-details
              />
            </div>
          </div>
          <div class="task-list-sort-group">
            <div class="task-list-control-heading">
              <v-icon icon="mdi-sort" size="16" />
              <span>並び替え</span>
            </div>
            <v-select
              v-model="taskListSort"
              :items="taskListSortOptions"
              item-title="title"
              item-value="value"
              label="並び順"
              variant="solo-filled"
              rounded="lg"
              density="compact"
              hide-details
            />
          </div>
        </div>
        <div class="task-list-summary text-caption text-medium-emphasis">
          条件に一致するタスク <strong>{{ totalTasksCount }}件</strong>
        </div>
        <div class="task-list reminder-list">
          <v-card v-for="task in sortedTaskList" :key="'task-list-' + task.candidate.id + '-' + task.id" class="task-card reminder-card" :class="{ 'task-done': task.done }" variant="flat" @click="selectCandidate(task.candidate.id)">
            <v-card-text>
              <div class="reminder-card-header">
                <div class="reminder-candidate">
                  <v-avatar :color="task.candidate.color" size="28">{{ task.candidate.name[0] }}</v-avatar>
                  <span class="font-weight-bold">{{ task.candidate.name }}</span>
                </div>
                <v-chip size="x-small" :color="resolveTag(task.tag).color" variant="flat">{{ resolveTag(task.tag).label }}</v-chip>
              </div>
              <div class="task-card-row reminder-task-row">
                <v-checkbox
                  :model-value="task.done"
                  hide-details
                  density="compact"
                  @click.stop
                  @update:model-value="(done) => setReminderTaskDone(task, done)"
                />
                <div class="task-card-main">
                  <div class="font-weight-bold">{{ task.title }}</div>
                  <div class="text-caption">{{ task.description }}</div>
                  <div class="task-footer">
                    <v-chip size="small" :color="priorityColor(task.priority)" variant="tonal">{{ task.priority }}</v-chip>
                    <v-chip v-if="task.due" size="small" variant="tonal" color="surface-variant" class="due-chip"><v-icon start size="14" icon="mdi-calendar" />{{ task.due }}</v-chip>
                  </div>
                </div>
              </div>
            </v-card-text>
          </v-card>
          <div v-if="!sortedTaskList.length" class="empty-reminder">
            <v-icon icon="mdi-check-circle-outline" size="42" color="success" />
            <div class="font-weight-bold">条件に一致するタスクはありません</div>
            <div class="text-caption text-medium-emphasis">候補者，タグ，状態の条件を変更してください．</div>
          </div>
        </div>
      </v-sheet>

      <v-sheet v-else-if="isReminderView" class="panel conversation reminder-panel" rounded="lg" border>
        <div class="conversation-header reminder-header">
          <v-btn icon="mdi-home-outline" size="small" variant="tonal" color="primary" aria-label="チャットに戻る" title="チャットに戻る" @click="openCandidateView" />
          <div class="conversation-header-main">
            <div class="text-subtitle-1 font-weight-bold">リマインド</div>
            <div class="text-caption text-medium-emphasis">期限が近い未完了タスク</div>
          </div>
          <v-chip color="primary" size="small" variant="tonal">{{ reminderCount }}件</v-chip>
        </div>
        <div class="reminder-summary text-caption text-medium-emphasis">
          未完了タスク {{ totalIncompleteTasks }}件のうち，対応が必要なタスクを表示しています．
        </div>
        <div class="reminder-focus">
          <div class="reminder-focus-icon"><v-icon icon="mdi-clock-alert-outline" size="22" /></div>
          <div class="reminder-focus-copy">
            <strong>優先して確認するタスク</strong>
            <span>期限の近いものをまとめ，候補者への返信漏れを防ぎます．</span>
          </div>
          <div class="reminder-focus-stats">
            <div><strong>{{ reminderTodayCount }}</strong><span>今日</span></div>
            <div><strong>{{ reminderHighCount }}</strong><span>高優先度</span></div>
          </div>
        </div>
        <div class="task-list reminder-list">
          <v-card v-for="task in reminderTasks" :key="'reminder-' + task.candidate.id + '-' + task.id" class="task-card reminder-card" variant="flat" @click="selectCandidate(task.candidate.id)">
            <v-card-text>
              <div class="reminder-card-header">
                <div class="reminder-candidate">
                  <v-avatar :color="task.candidate.color" size="28">{{ task.candidate.name[0] }}</v-avatar>
                  <span class="font-weight-bold">{{ task.candidate.name }}</span>
                </div>
                <v-chip size="x-small" :color="resolveTag(task.tag).color" variant="flat">{{ resolveTag(task.tag).label }}</v-chip>
              </div>
              <div class="task-card-row reminder-task-row">
                <v-checkbox
                  :model-value="task.done"
                  hide-details
                  density="compact"
                  @click.stop
                  @update:model-value="(done) => setReminderTaskDone(task, done)"
                />
                <div class="task-card-main">
                  <div class="font-weight-bold">{{ task.title }}</div>
                  <div class="text-caption">{{ task.description }}</div>
                  <div class="reminder-card-footer">
                    <v-chip size="small" :color="priorityColor(task.priority)" variant="tonal"><v-icon start size="14" icon="mdi-alert-circle-outline" />{{ task.priority }}優先</v-chip>
                    <span class="reminder-due-label"><v-icon size="16" icon="mdi-calendar-clock-outline" />{{ reminderDueLabel(task) }}<small>{{ formatTaskDue(task.due) }}</small></span>
                  </div>
                </div>
              </div>
            </v-card-text>
          </v-card>
          <div v-if="!reminderTasks.length" class="empty-reminder">
            <v-icon icon="mdi-check-circle-outline" size="42" color="success" />
            <div class="font-weight-bold">対応が必要なタスクはありません</div>
            <div class="text-caption text-medium-emphasis">期限が近い未完了タスクはありません．</div>
          </div>
        </div>
      </v-sheet>

      <v-sheet v-else-if="selectedCandidate && (!isNarrowScreen || !showMobileCandidateList)" class="panel conversation" rounded="lg" border>
        <div class="conversation-header">
          <v-btn v-if="(isNarrowScreen && !showMobileCandidateList) || !isCandidatePanelOpen" class="panel-toggle-button panel-open-button" :icon="isNarrowScreen ? 'mdi-arrow-left' : 'mdi-account-group-outline'" size="small" variant="tonal" color="primary" :aria-label="isNarrowScreen ? '候補者一覧に戻る' : '候補者一覧を開く'" :title="isNarrowScreen ? '候補者一覧に戻る' : '候補者一覧を開く'" @click="toggleCandidatePanel" />
          <v-avatar :color="selectedCandidate.color" size="42">{{ selectedCandidate.name[0] }}</v-avatar>
          <div class="conversation-header-main">
            <div class="text-subtitle-1 font-weight-bold">{{ selectedCandidate.name }}</div>
            <v-chip :color="chatStatus.color" size="small" variant="tonal" :prepend-icon="chatStatus.icon">{{ chatStatus.label }}</v-chip>
          </div>
          <div class="selection-status">
            <div class="text-right">選考状況</div>
            <v-select
              :model-value="selectedCandidate.selectionStatus"
              :items="statusOptions"
              width="180"
              density="compact"
              variant="solo-filled"
              rounded="lg"
              class="selection-status-select"
              :menu-props="{ contentClass: 'selection-status-menu' }"
              hide-details
              @update:model-value="onStatusChange"
            >
              <template #selection="{ item }">
                <span class="selection-status-value">{{ item.title }}</span>
              </template>
            </v-select>
          </div>
          <v-btn v-if="!isTaskPanelOpen" class="panel-toggle-button panel-open-button" icon="mdi-clipboard-list-outline" size="small" variant="tonal" color="primary" aria-label="タスクパネルを開く" title="タスクパネルを開く" @click="toggleTaskPanel" />
        </div>
        <div class="messages">
          <div v-for="message in messages" :key="message.id" class="message-row" :class="messageFrom(message)">
            <v-avatar v-if="messageFrom(message) !== 'me'" :color="messageFrom(message) === 'candidate' ? selectedCandidate.color : 'primary'" size="32">{{ messageFrom(message) === 'candidate' ? selectedCandidate.name[0] : '採' }}</v-avatar>
            <div class="message-content">
              <v-card class="message-bubble" :class="{ 'task-message-completed': isTaskMessageCompleted(message) }" :color="messageFrom(message) === 'me' ? 'green-lighten-5' : undefined" variant="flat">
                <v-card-text v-if="message.type === 'task'" class="message-text task-message-card">
                  <div class="task-card-top">
                    <v-chip size="x-small" :color="resolveTag(normalizeTag(message.taskPayload?.tag)).color" variant="flat">{{ resolveTag(normalizeTag(message.taskPayload?.tag)).label }}</v-chip>
                  </div>
                  <div class="font-weight-bold">{{ message.taskPayload?.title }}</div>
                  <div class="text-caption">
                    <template v-for="(part, index) in splitMessageLinks(message.taskPayload?.description || message.text)" :key="`${message.id}-task-part-${index}`">
                      <a v-if="part.type === 'link'" :href="part.value" target="_blank" rel="noopener noreferrer" class="message-link">{{ part.value }}</a>
                      <span v-else>{{ part.value }}</span>
                    </template>
                  </div>
                  <div class="task-footer">
                    <v-chip size="small" :color="priorityColor(message.taskPayload?.priority)" variant="tonal">{{ message.taskPayload?.priority }}</v-chip>
                    <v-chip v-if="message.taskPayload?.due" size="small" variant="tonal" color="surface-variant" class="due-chip"><v-icon start size="14" icon="mdi-calendar" />{{ message.taskPayload?.due }}</v-chip>
                  </div>
                  <v-chip v-if="isTaskMessageCompleted(message)" class="task-message-status" size="small" color="success" variant="tonal" prepend-icon="mdi-check-circle-outline">候補者が対応済み</v-chip>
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
                <v-card-actions v-if="messageFrom(message) === 'candidate'" class="message-footer">
                  <v-btn size="small" variant="tonal" color="primary" @click="addTask(message)">タスクに追加</v-btn>
                </v-card-actions>
              </v-card>
              <div class="message-meta">
                <span v-if="messageFrom(message) === 'me' && message.readAt" class="message-read-status text-caption text-medium-emphasis">既読</span>
                <span class="message-time text-caption text-medium-emphasis">{{ formatBubbleTime(message.time) }}</span>
              </div>
            </div>
          </div>
        </div>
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
          <v-form class="composer" :class="{ 'composer-task-mode': candidateTaskMode }" @submit.prevent="sendMessage">
            <input ref="fileInput" class="file-input" type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip" tabindex="-1" hidden @change="handleFiles" />
            <template v-if="candidateTaskMode">
              <div class="candidate-task-fields">
                <v-text-field v-model="candidateTaskTitle" class="message-input candidate-task-field" placeholder="タスク名" aria-label="タスク名（必須）" variant="solo-filled" rounded="lg" density="comfortable" hide-details="auto" />
                <v-text-field v-model="candidateTaskDue" class="message-input candidate-task-field" placeholder="対応期限" aria-label="対応期限（必須）" type="date" variant="solo-filled" rounded="lg" density="comfortable" hide-details="auto" />
              </div>
              <v-alert v-if="candidateTaskError" type="error" variant="tonal" density="compact">{{ candidateTaskError }}</v-alert>
              <v-textarea v-model="messageText" class="message-input task-message-input" placeholder="メッセージを入力..." variant="solo-filled" rounded="lg" density="comfortable" rows="3" auto-grow :max-rows="6" hide-details />
              <div class="candidate-task-actions">
                <v-btn icon="mdi-paperclip" class="composer-action" variant="text" size="small" type="button" aria-label="ファイルを添付" title="ファイルや写真を添付" @click="openFilePicker" />
                <v-btn icon="mdi-clipboard-check" class="composer-action" color="primary" variant="text" size="small" type="button" aria-label="候補者への依頼タスクを解除" title="候補者への依頼タスクを解除" @click="closeCandidateTaskComposer" />
                <v-spacer />
                <v-btn icon="mdi-clipboard-check" class="send-button" color="primary" type="submit" aria-label="候補者への依頼タスクを送信" />
              </div>
            </template>
            <template v-else>
              <v-btn icon="mdi-paperclip" class="composer-action" variant="text" size="small" type="button" aria-label="ファイルを添付" title="ファイルや写真を添付" @click="openFilePicker" />
              <v-btn icon="mdi-clipboard-plus-outline" class="composer-action" variant="text" size="small" type="button" aria-label="候補者への依頼タスクを追加" title="候補者への依頼タスクを追加" @click="openCandidateTaskComposer" />
              <v-text-field v-model="messageText" class="message-input" placeholder="メッセージを入力..." variant="solo-filled" rounded="lg" density="comfortable" hide-details />
              <v-btn icon="mdi-send" class="send-button" type="submit" aria-label="メッセージを送信" />
            </template>
          </v-form>
        </div>
      </v-sheet>

      <v-sheet v-if="showTaskPanel && (!isNarrowScreen || !showMobileCandidateList)" class="panel task-panel" rounded="lg" border>
        <div class="task-header-row">
          <div class="task-header text-subtitle-1 font-weight-bold">{{ selectedCandidate?.name }}のタスク</div>
          <div class="task-header-actions">
            <v-btn icon="mdi-plus" size="small" variant="tonal" color="primary" aria-label="タスクを追加" @click="toggleTaskForm" />
            <v-btn class="panel-toggle-button" icon="mdi-close" size="small" variant="text" aria-label="タスクパネルを閉じる" title="タスクパネルを閉じる" @click="toggleTaskPanel" />
          </div>
        </div>
        <v-chip-group v-model="taskFilter" mandatory selected-class="tag-chip-selected" class="tag-filter" show-arrows="never">
          <v-chip value="all" size="small" variant="tonal">すべて {{ counts.all }}</v-chip>
          <v-chip value="schedule" size="small" variant="tonal" color="blue">スケジュール {{ counts.schedule }}</v-chip>
          <v-chip value="question" size="small" variant="tonal" color="orange">質問 {{ counts.question }}</v-chip>
          <v-chip value="guidance" size="small" variant="tonal" color="green">案内 {{ counts.guidance }}</v-chip>
          <v-chip value="other" size="small" variant="tonal" color="purple">その他 {{ counts.other }}</v-chip>
        </v-chip-group>

        <v-form v-if="showTaskForm" class="task-form" @submit.prevent="submitTask">
          <v-select v-model="newTask.tag" :items="manualTagOptions" item-title="title" item-value="value" label="タグ *" density="compact" variant="solo-filled" rounded="lg" hide-details />
          <v-text-field v-model="newTask.title" label="タイトル *" density="compact" variant="solo-filled" rounded="lg" hide-details />
          <v-textarea v-model="newTask.description" label="内容 *" rows="2" density="compact" variant="solo-filled" rounded="lg" hide-details />
          <v-text-field v-model="newTask.due" label="期限 *" type="date" density="compact" variant="solo-filled" rounded="lg" hide-details />
          <v-select v-model="newTask.priority" :items="['高', '中', '低']" label="優先度" density="compact" variant="solo-filled" rounded="lg" hide-details />
          <v-btn type="submit" color="primary" block :disabled="!isTaskFormValid">{{ editingTaskId ? "更新する" : "追加する" }}</v-btn>
          <v-btn variant="text" block @click="closeTaskForm">キャンセル</v-btn>
        </v-form>

        <div class="task-list">
          <section v-for="group in taskGroups" :key="group.key" class="task-section">
            <div v-if="group.key === 'incomplete'" class="task-section-heading">
              <span>未完了</span>
              <v-chip size="x-small" color="primary" variant="tonal">{{ group.tasks.length }}</v-chip>
            </div>
            <v-btn
              v-else
              class="completed-task-toggle"
              variant="text"
              block
              :aria-expanded="completedTasksExpanded"
              @click="completedTasksExpanded = !completedTasksExpanded"
            >
              <span class="completed-task-label">完了済み <v-chip size="x-small" color="success" variant="tonal">{{ group.tasks.length }}</v-chip></span>
              <v-icon :icon="completedTasksExpanded ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="20" />
            </v-btn>
            <div v-show="group.key === 'incomplete' || completedTasksExpanded" class="task-section-list">
              <v-card v-for="task in group.tasks" :key="task.id" class="task-card" :class="{ 'task-done': task.done }" variant="flat">
                <v-card-text>
                  <div class="task-card-row">
                    <v-checkbox
                      :model-value="task.done"
                      hide-details
                      density="compact"
                      @update:model-value="(done) => setTaskDone(task, done)"
                    />
                    <div class="task-card-main">
                      <div class="task-card-top">
                        <v-chip size="x-small" :color="resolveTag(task.tag).color" variant="flat">{{ resolveTag(task.tag).label }}</v-chip>
                        <div>
                          <v-btn v-if="!task.sent" icon="mdi-pencil" size="x-small" variant="text" aria-label="タスクを編集" @click="startEditTask(task)" />
                          <v-btn icon="mdi-close" size="x-small" variant="text" aria-label="タスクを削除" @click="removeTask(task)" />
                        </div>
                      </div>
                      <div class="font-weight-bold">{{ task.title }}</div>
                      <div class="text-caption">{{ task.description }}</div>
                    </div>
                  </div>
                  <div class="task-footer">
                    <v-chip size="small" :color="priorityColor(task.priority)" variant="tonal">{{ task.priority }}</v-chip>
                    <v-chip v-if="task.due" size="small" variant="tonal" color="surface-variant" class="due-chip"><v-icon start size="14" icon="mdi-calendar" />{{ task.due }}</v-chip>
                  </div>
                </v-card-text>
              </v-card>
            </div>
          </section>
          <div v-if="!taskGroups.length" class="empty-task-state">
            <v-icon icon="mdi-check-circle-outline" size="32" color="success" />
            <span class="text-caption text-medium-emphasis">このタグのタスクはありません</span>
          </div>
        </div>
      </v-sheet>
    </div>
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
    <v-dialog v-model="showAddCandidateDialog" max-width="420">
      <v-card rounded="lg">
        <v-card-title>対応する候補者を追加</v-card-title>
        <v-card-text>
          <p class="dialog-description">追加した候補者は，ログイン中の採用担当者だけが管理できます．</p>
          <v-form @submit.prevent="addCandidate">
            <v-text-field
              v-model="newCandidateName"
              label="候補者名 *"
              placeholder="例：斎藤美優"
              variant="solo-filled"
              rounded="lg"
              autofocus
              :error-messages="candidateError"
            />
            <v-card-actions class="dialog-actions">
              <v-btn variant="text" @click="showAddCandidateDialog = false">キャンセル</v-btn>
              <v-btn color="primary" type="submit" :disabled="!newCandidateName.trim()">追加する</v-btn>
            </v-card-actions>
          </v-form>
        </v-card-text>
      </v-card>
    </v-dialog>
    <v-dialog v-model="showAccountDialog" max-width="380">
      <v-card rounded="lg">
        <v-card-title>アカウント情報</v-card-title>
        <v-card-text>
          <div class="account-profile">
            <v-avatar color="primary" size="52">{{ currentUser?.name?.[0] ?? "?" }}</v-avatar>
            <div>
              <div class="text-subtitle-1 font-weight-bold">{{ currentUser?.name }}</div>
              <div class="text-body-2 text-medium-emphasis">採用担当者</div>
            </div>
          </div>
          <v-alert class="login-state" type="success" variant="tonal" density="compact" icon="mdi-check-circle-outline">ログイン中</v-alert>
          <div class="account-detail"><span>ユーザーID</span><strong>{{ currentUser?.id }}</strong></div>
          <div class="account-detail"><span>担当候補者</span><strong>{{ candidates.length }}名</strong></div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="showAccountDialog = false">閉じる</v-btn>
          <v-btn color="red" variant="tonal" @click="showAccountDialog = false; requestLogout()">ログアウト</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <v-snackbar v-model="showNotificationSnackbar" class="notification-snackbar" location="bottom end" :timeout="7000" color="surface" variant="flat">
      <button class="notification-snackbar-content" type="button" @click="openNotification(snackbarNotification)">
        <v-icon icon="mdi-bell-ring-outline" color="primary" />
        <span>
          <strong>{{ snackbarNotification?.title }}</strong>
          <small>{{ snackbarNotification?.body }}</small>
        </span>
      </button>
      <template #actions>
        <v-btn icon="mdi-close" size="small" variant="text" aria-label="通知を閉じる" @click="showNotificationSnackbar = false" />
      </template>
    </v-snackbar>
    </v-main>
  </v-layout>
</template>

<style scoped>
.chat-layout { min-height: 100vh; background: #f5f7fb; }
.chat-shell-wrapper { background: #f5f7fb; }
.chat-shell {
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr) 330px;
  gap: 16px;
  height: calc(100vh - 24px);
  min-height: 650px;
  margin: 12px 12px 12px 16px;
}
.chat-shell.left-closed { grid-template-columns: minmax(0, 1fr) 330px; }
.chat-shell.right-closed { grid-template-columns: 290px minmax(0, 1fr); }
.chat-shell.both-closed { grid-template-columns: minmax(0, 1fr); }
.panel { min-height: 0; background: #fff; overflow: hidden; display: flex; flex-direction: column; border-color: #e6ebf2 !important; box-shadow: 0 8px 24px rgba(44, 62, 91, .06); }
.candidate-panel, .task-panel { padding: 16px; }
.icon-drawer { overflow: visible; }
.icon-drawer :deep(.v-navigation-drawer__content) {
  display: flex;
  flex-direction: column;
  overflow: visible;
  align-items: center;
  gap: 8px;
  padding: 16px 0;
}
.icon-drawer-spacer { flex: 1 1 auto; }
.account-button :deep(.v-btn__content) { min-width: 34px; }
.brand-row { display: flex; align-items: center; gap: 12px; padding: 4px 8px 20px; }
.panel-toggle-button { flex: 0 0 auto; }
.panel-close-button { margin-left: auto; }
.filter-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }
.filter-trigger, .selection-filter-trigger { position: relative; min-width: 0; min-height: 42px; justify-content: flex-start; padding-inline: 10px; font-size: 12px; font-weight: 600; box-shadow: 0 2px 8px rgba(47, 103, 223, .08); }
.filter-trigger :deep(.v-btn__content), .selection-filter-trigger :deep(.v-btn__content) { display: flex; min-width: 0; width: 100%; overflow: hidden; white-space: nowrap; }
.filter-trigger :deep(.v-icon), .selection-filter-trigger :deep(.v-icon) { flex: 0 0 auto; }
.filter-trigger :deep(.v-chip), .selection-filter-trigger :deep(.v-chip) { flex: 0 0 auto; }
.filter-trigger :deep(.filter-count), .selection-filter-trigger :deep(.filter-count) { position: absolute; top: 3px; right: 28px; min-width: 16px; height: 16px; padding: 0 4px; font-size: 10px; line-height: 16px; }
.filter-trigger :deep(.v-spacer), .selection-filter-trigger :deep(.v-spacer) { min-width: 2px; }
.filter-label { flex: 0 0 auto; min-width: 0; overflow: visible; white-space: nowrap; }
.filter-menu-card { overflow: hidden; border: 1px solid #e6ebf2 !important; box-shadow: 0 10px 28px rgba(44, 62, 91, .14) !important; }
.filter-menu-card :deep(.v-card-text) { padding: 10px 12px 12px; }
.filter-menu-card :deep(.v-radio) { min-height: 38px; border-radius: 10px; }
.filter-menu-card :deep(.v-radio:hover) { background: #f5f8ff; }
.checkbox-filter-row { display: grid; gap: 6px; margin-bottom: 8px; padding: 9px 10px 10px; border: 1px solid #e6ebf2; border-radius: 14px; background: #fff; box-shadow: 0 3px 10px rgba(44, 62, 91, .04); }
.checkbox-filter-heading { display: flex; align-items: center; gap: 5px; color: #738099; font-size: 11px; font-weight: 700; }
.checkbox-filter-controls { display: grid; grid-template-columns: minmax(0, max-content) minmax(0, max-content); align-items: center; justify-content: start; column-gap: 8px; }
.checkbox-filter-row :deep(.v-input) { min-width: 0; margin: 0; }
.checkbox-filter-row :deep(.v-selection-control) { min-height: 36px; align-items: center; padding: 0 8px; border: 1px solid #e6ebf2; border-radius: 12px; background: #f7f9fc; transition: border-color .2s ease, background-color .2s ease, box-shadow .2s ease; }
.checkbox-filter-row :deep(.v-selection-control--dirty) { border-color: #cbdcff; background: #edf3ff; box-shadow: 0 2px 8px rgba(47, 103, 223, .08); }
.checkbox-filter-row :deep(.v-selection-control__wrapper) { align-self: center; }
.checkbox-filter-row :deep(.v-label) { align-self: center; padding-inline-start: 3px; line-height: 1.2; white-space: nowrap; }
.candidate-list { flex: 1; min-height: 0; overflow-y: auto; }
.candidate-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.candidate-counts { display: flex; gap: 8px; }
.count-pill { display: flex; align-items: center; gap: 2px; font-size: 12px; color: #6c7c9b; }
.count-pill.unread { color: #2f67df; }
.count-pill.tasks { color: #d9822b; }
.candidate-legend { display: flex; justify-content: space-between; padding: 8px 8px 12px; border-top: 1px solid #edf0f5; margin-top: 4px; }
.candidate-legend span { display: flex; align-items: center; gap: 4px; }
.conversation { min-width: 0; background: #f5f6f7; }
.reminder-summary { flex: 0 0 auto; padding: 14px 20px 0; }
.reminder-focus { display: flex; align-items: center; gap: 12px; margin: 14px 20px 0; padding: 14px; border: 1px solid #dce8ff; border-radius: 16px; background: linear-gradient(135deg, #f2f6ff, #fbfdff); }
.reminder-focus-icon { display: grid; flex: 0 0 40px; width: 40px; height: 40px; place-items: center; border-radius: 12px; color: #2f67df; background: #e3edff; }
.reminder-focus-copy { display: grid; flex: 1 1 auto; min-width: 0; gap: 3px; }
.reminder-focus-copy strong { color: #24324a; font-size: 14px; }
.reminder-focus-copy span { color: #738099; font-size: 12px; line-height: 1.5; }
.reminder-focus-stats { display: flex; flex: 0 0 auto; gap: 14px; }
.reminder-focus-stats div { display: grid; justify-items: center; gap: 1px; min-width: 42px; }
.reminder-focus-stats strong { color: #2f67df; font-size: 18px; line-height: 1; }
.reminder-focus-stats span { color: #738099; font-size: 10px; white-space: nowrap; }
.reminder-list { min-height: 0; padding: 0 20px 20px; }
.reminder-card { cursor: pointer; }
.reminder-card-header, .reminder-candidate { display: flex; align-items: center; gap: 8px; }
.reminder-card-header { justify-content: space-between; margin-bottom: 8px; }
.reminder-task-row { align-items: flex-start; }
.reminder-card-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; }
.reminder-due-label { display: flex; align-items: center; gap: 5px; color: #4b6385; font-size: 12px; font-weight: 700; white-space: nowrap; }
.reminder-due-label small { color: #8a98ac; font-size: 10px; font-weight: 400; }
.empty-reminder { display: grid; justify-items: center; gap: 8px; padding: 64px 16px; text-align: center; }
.notification-snackbar :deep(.v-snackbar__wrapper) { min-width: min(520px, calc(100vw - 32px)); max-width: 560px; }
.notification-snackbar-content { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 84px; padding: 10px 0; color: #24324a; text-align: left; }
.notification-snackbar-content span { display: grid; gap: 5px; }
.notification-snackbar-content strong { font-size: 16px; line-height: 1.45; }
.notification-snackbar-content small { color: #738099; font-size: 13px; line-height: 1.45; }
.task-list-toolbar { display: grid; grid-template-columns: minmax(0, 3fr) minmax(220px, 1fr); gap: 12px; padding: 14px 20px 0; }
.task-list-filter-group, .task-list-sort-group { min-width: 0; padding: 12px; border: 1px solid #e6ebf2; border-radius: 16px; background: #fff; box-shadow: 0 3px 10px rgba(44, 62, 91, .04); }
.task-list-control-heading { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; color: #61718a; font-size: 12px; font-weight: 700; }
.task-list-filter-controls { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.task-list-sort-group { display: flex; flex-direction: column; }
.task-list-sort-group > .v-select { flex: 1; }
.task-list-toolbar :deep(.v-field) { border: 1px solid #e6edf6; border-radius: 12px; background: #f7f9fc; box-shadow: none; }
.task-list-toolbar :deep(.v-field__outline) { --v-field-border-opacity: 0; }
.task-list-summary { padding: 10px 20px 0; }
.task-list-summary strong { color: #34445f; }
.conversation-header { display: flex; align-items: center; gap: 12px; padding: 16px 20px; border-bottom: 1px solid #e7e9ec; background: #fff; }
.conversation-header-main { flex: 1; min-width: 0; }
.selection-status { min-width: 180px; }
.selection-status > .text-right { margin-bottom: 4px; color: #738099; font-size: 11px; }
.selection-status-select :deep(.v-field) { min-height: 40px; border: 1px solid #e6edf6; border-radius: 12px; background: #f6f8fc; box-shadow: none; }
.selection-status-select :deep(.v-field__outline) { --v-field-border-opacity: 0; }
.selection-status-select :deep(.v-field__input) { min-height: 40px; justify-content: center; padding-top: 0; padding-bottom: 0; }
.selection-status-value { display: block; flex: 1 1 auto; color: #34445f; text-align: center; white-space: nowrap; }
:global(.selection-status-menu .v-list-item__content) { justify-content: center; text-align: center; }
:global(.selection-status-menu .v-list-item-title) { width: 100%; text-align: center; }
.messages { flex: 1; min-height: 0; overflow-y: auto; padding: clamp(20px, 3vw, 32px) clamp(24px, 4vw, 48px); background: #f5f6f7; }
.message-row { display: flex; gap: 10px; align-items: flex-end; margin: 12px 0; }
.message-row.me { justify-content: flex-end; }
.message-content { display: flex; align-items: flex-end; gap: 6px; max-width: min(86%, 760px); }
.message-row.me .message-content { flex-direction: row-reverse; }
.message-bubble { max-width: 100%; border: 0 !important; border-radius: 18px !important; background: #fff !important; box-shadow: 0 1px 2px rgba(0, 0, 0, .08) !important; }
.message-row.me .message-bubble { background: #d7f8c7 !important; }
.message-meta { display: flex; align-items: flex-end; gap: 4px; flex: 0 0 auto; margin-bottom: 2px; }
.message-time, .message-read-status { white-space: nowrap; }
.message-text { white-space: pre-line; line-height: 1.6; }
.message-footer { padding-top: 0; }
.composer-area { border-top: 1px solid #e1e4e8; background: #f5f6f7; }
.composer-task-mode { align-items: stretch; flex-direction: column; gap: 10px; margin: 10px 14px 12px; padding: 14px; border: 1px solid #cbdcff; border-radius: 18px; background: #fff; box-shadow: 0 4px 14px rgba(47, 103, 223, .08); }
.candidate-task-fields { display: grid; grid-template-columns: 1fr; gap: 8px; }
.candidate-task-fields :deep(.v-input) { width: 100%; }
.candidate-task-fields :deep(.v-field) { border: 1px solid #e6edf6; border-radius: 16px; background: #fff; box-shadow: none; }
.composer-task-mode :deep(.v-alert) { border-radius: 12px; }
.candidate-task-fields :deep(.v-field__outline) { --v-field-border-opacity: 0; }
.composer { display: flex; align-items: center; gap: 6px; padding: 10px 14px; background: #f5f6f7; }
.composer.composer-task-mode { align-items: stretch; }
.candidate-task-actions { display: flex; align-items: center; gap: 6px; width: 100%; }
.composer-action { flex: 0 0 auto; color: #6d747c; }
.message-input { flex: 1 1 auto; width: 100%; min-width: 0; }
.composer :deep(.v-input) { flex: 1 1 auto; min-width: 0; }
.message-input :deep(.v-field) { border: 1px solid #e6edf6; border-radius: 22px; background: #fff; box-shadow: none; }
.message-input :deep(.v-field__outline) { --v-field-border-opacity: 0; }
.task-message-input :deep(.v-field) { border-radius: 16px; }
.task-message-input :deep(.v-field__input) { align-items: flex-start; min-height: 84px; padding-top: 12px; padding-bottom: 12px; }
.send-button { flex: 0 0 auto; color: #fff !important; background: #06c755 !important; }
.composer-attachments { display: flex; flex-wrap: wrap; gap: 8px; max-height: 180px; overflow-y: auto; padding: 10px 14px 0; }
.composer-attachments .v-alert { flex: 1 0 100%; margin-bottom: 0; }
.pending-attachment { min-width: 0; }
.pending-attachment img { width: 32px; height: 32px; object-fit: cover; border-radius: 8px; }
.task-header-row { display: flex; align-items: center; gap: 8px; padding: 4px 8px 12px; }
.task-header { flex: 1; min-width: 0; }
.task-header-actions { display: flex; align-items: center; gap: 2px; }
.tag-filter { flex-wrap: wrap; padding: 0 4px 2px; }
.tag-filter :deep(.v-chip) { border: 1px solid transparent; transition: background-color .2s ease, box-shadow .2s ease, transform .2s ease; }
.tag-chip-selected { border: 1px solid rgba(47, 103, 223, .25) !important; color: #2f67df !important; background: #edf3ff !important; font-weight: 700; box-shadow: 0 2px 8px rgba(47, 103, 223, .12); }
.task-form { display: flex; flex-direction: column; gap: 10px; padding: 10px 4px; margin-bottom: 8px; }
.task-form :deep(.v-field) { border: 1px solid #e6edf6; border-radius: 12px; background: #f7f9fc; box-shadow: none; }
.task-form :deep(.v-field__outline) { --v-field-border-opacity: 0; }
.task-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.task-section { display: flex; flex-direction: column; gap: 8px; }
.task-section + .task-section { padding-top: 8px; border-top: 1px solid #edf0f5; }
.task-section-heading { display: flex; align-items: center; gap: 8px; padding: 0 4px 2px; color: #61718a; font-size: 12px; font-weight: 700; }
.completed-task-toggle { min-height: 36px; justify-content: space-between; padding-inline: 4px; border-radius: 10px; color: #61718a; font-size: 12px; font-weight: 700; }
.completed-task-toggle :deep(.v-btn__content) { justify-content: space-between; width: 100%; }
.completed-task-toggle:hover { background: #f5f8fc; }
.completed-task-label { display: inline-flex; align-items: center; gap: 8px; }
.completed-task-label :deep(.v-chip) { font-weight: 700; }
.task-section-list { display: flex; flex-direction: column; gap: 8px; }
.task-card { flex: 0 0 auto; border: 1px solid #e6ebf2 !important; border-radius: 16px !important; background: #fff; box-shadow: 0 4px 14px rgba(44, 62, 91, .06); }
.task-card:hover { border-color: #cbdcff !important; box-shadow: 0 7px 18px rgba(47, 103, 223, .1); }
.due-chip { color: #5d6f89 !important; background: #f1f4f8 !important; }
.empty-task-state { display: grid; justify-items: center; gap: 8px; padding: 48px 16px; text-align: center; }
.task-card-row { display: flex; gap: 10px; }
.task-card-main { flex: 1; min-width: 0; }
.task-card-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.task-card.task-done { opacity: .55; background: #f7f8fa; }
.task-footer { display: flex; gap: 8px; margin-top: 12px; }
.dialog-description { margin: 0 0 16px; color: #738099; line-height: 1.6; }
.dialog-actions { padding: 8px 0 0; }
.account-profile { display: flex; align-items: center; gap: 14px; padding: 4px 0 16px; }
.login-state { margin: 0 0 16px; }
.account-detail { display: flex; justify-content: space-between; padding: 8px 0; border-top: 1px solid #edf0f5; color: #738099; }
.account-detail strong { color: #24324a; }
.task-message-card { display: flex; flex-direction: column; gap: 6px; }
.task-message-completed { border: 1px solid #b9e4c2 !important; }
.task-message-status { align-self: flex-start; font-weight: 700; }

@media (max-width: 1050px) {
  .chat-shell { grid-template-columns: 230px minmax(0, 1fr) 300px; }
  .chat-shell.left-closed { grid-template-columns: minmax(0, 1fr) 300px; }
  .chat-shell.right-closed { grid-template-columns: 230px minmax(0, 1fr); }
  .chat-shell.both-closed { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 900px) {
  .chat-shell { display: flex; flex-direction: column; height: auto; min-height: 100vh; margin: 0 12px 0 16px; padding-top: 12px; }
  .candidate-panel { display: flex; min-height: 360px; max-height: 50vh; border-radius: 0; }
  .conversation { min-height: 70vh; border-radius: 0; }
  .task-panel { display: flex; min-height: 480px; border-radius: 0; }
  .task-list-toolbar { grid-template-columns: 1fr; }
  .chat-shell.mobile-candidate-list { height: 100vh; min-height: 100vh; }
  .chat-shell.mobile-candidate-list .candidate-panel { height: 100%; max-height: none; }
}
@media (max-width: 600px) {
  .composer-task-mode { margin-inline: 8px; padding: 10px; }
  .task-list-toolbar { padding-inline: 12px; }
  .task-list-filter-controls { grid-template-columns: 1fr; }
  .task-list-summary { padding-inline: 12px; }
  .reminder-focus { align-items: flex-start; flex-wrap: wrap; margin-inline: 12px; }
  .reminder-focus-copy { flex-basis: calc(100% - 52px); }
  .reminder-focus-stats { width: 100%; justify-content: flex-end; }
}
@media (min-width: 601px) and (max-width: 720px) {
  .task-list-filter-controls { grid-template-columns: 1fr; }
}
</style>
