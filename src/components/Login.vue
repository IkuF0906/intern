<script setup>
import { computed, inject, onMounted, ref, watch } from "vue"
import { useRouter } from "vue-router"
import chatStore from "../store/chatStore.js"

const userName = inject("userName")
const router = useRouter()
const errorMessage = ref("")
const entering = ref(false)
const role = ref("staff")
const selectedUserId = ref(null)
const showAddUser = ref(false)
const newUserName = ref("")
const newUserRole = ref("staff")
const users = computed(() => chatStore.state.users)
const availableUsers = computed(() => users.value.filter((user) => user.role === role.value))

onMounted(async () => {
  await chatStore.loadUsers()
  selectedUserId.value = availableUsers.value[0]?.id ?? null
})
watch(role, () => { selectedUserId.value = availableUsers.value[0]?.id ?? null })

const onEnter = async () => {
  if (!selectedUserId.value) {
    errorMessage.value = "ログインするユーザーを選択してください"
    return
  }
  errorMessage.value = ""
  entering.value = true
  try {
    const result = await chatStore.enter(selectedUserId.value)
    userName.value = result.user.name
    router.push({ name: result.user.role === "candidate" ? "candidate-chat" : "chat" })
  } catch (error) {
    errorMessage.value = error.message
    userName.value = ""
  } finally {
    entering.value = false
  }
}

const addUser = async () => {
  try {
    const user = await chatStore.createUser(newUserName.value, newUserRole.value)
    newUserName.value = ""
    showAddUser.value = false
    role.value = user.role
    selectedUserId.value = user.id
    errorMessage.value = ""
  } catch (error) {
    errorMessage.value = error.message
  }
}
</script>

<template>
  <v-main class="login-page">
    <v-card class="login-card" max-width="420" rounded="xl" elevation="8">
      <v-card-text class="pa-8">
        <v-avatar color="primary" size="44" rounded="lg">✓</v-avatar>
        <p class="eyebrow">RECRUITING COMMUNICATION</p>
        <h1 class="text-h4 font-weight-bold">楽楽採用管理</h1>
        <p class="login-description">登録済みのユーザーを選択して<br />チャットへ入室します</p>
        <v-form @submit.prevent="onEnter">
          <v-btn-toggle v-model="role" class="mb-4" color="primary" divided mandatory>
            <v-btn value="staff">採用担当者</v-btn>
            <v-btn value="candidate">候補者</v-btn>
          </v-btn-toggle>
          <v-select
            v-model="selectedUserId"
            :items="availableUsers"
            item-title="name"
            item-value="id"
            :label="role === 'candidate' ? '候補者を選択' : '採用担当者を選択'"
            :placeholder="availableUsers.length ? '' : 'ユーザーが登録されていません'"
            variant="solo-filled"
            rounded="lg"
            :error-messages="errorMessage"
          />
          <v-btn type="submit" color="primary" size="large" block :loading="entering">入室する <v-icon end icon="mdi-arrow-right" /></v-btn>
        </v-form>
        <v-btn class="mt-3" variant="text" block @click="showAddUser = !showAddUser">ユーザーを追加</v-btn>
        <v-expand-transition>
          <div v-if="showAddUser" class="add-user-form">
            <v-text-field v-model="newUserName" label="新しいユーザー名" variant="solo-filled" rounded="lg" density="comfortable" />
            <v-btn-toggle v-model="newUserRole" color="primary" divided mandatory>
              <v-btn value="staff">採用担当者</v-btn>
              <v-btn value="candidate">候補者</v-btn>
            </v-btn-toggle>
            <v-btn class="mt-3" color="primary" block @click="addUser">DBに追加</v-btn>
          </div>
        </v-expand-transition>
      </v-card-text>
    </v-card>
  </v-main>
</template>

<style scoped>
.login-page { min-height: 100vh; display: grid; place-items: center; background: #f5f7fb; }
.login-card { width: min(420px, calc(100vw - 40px)); }
.eyebrow { margin: 28px 0 8px; color: #6c7c9b; font-size: 11px; letter-spacing: .12em; }
.login-description { margin: 16px 0 32px; color: #738099; line-height: 1.8; }
.add-user-form { margin-top: 16px; padding-top: 16px; border-top: 1px solid #edf0f5; }
</style>
