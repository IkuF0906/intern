import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "url"
import { dirname, join } from "path"
import { createSeedData } from "./seedData.js"

const __dirname = dirname(fileURLToPath(import.meta.url))
const databasePath = process.env.CHATAPP_DB_PATH ?? join(__dirname, "..", "chatapp.sqlite")
const DEFAULT_SELECTION_STATUS = "未対応"
const db = new DatabaseSync(databasePath)
db.exec("PRAGMA foreign_keys = ON")

db.exec(`
  CREATE TABLE IF NOT EXISTS candidates (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT,
    selection_status TEXT NOT NULL DEFAULT '未対応',
    unread_count INTEGER NOT NULL DEFAULT 0,
    assigned_staff_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('staff', 'candidate')),
    candidate_id INTEGER REFERENCES candidates(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (name, role)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    candidate_id INTEGER NOT NULL REFERENCES candidates(id),
    sender_id INTEGER REFERENCES users(id),
    text TEXT NOT NULL,
    time TEXT NOT NULL,
    attachments TEXT,
    read_at TEXT
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    candidate_id INTEGER NOT NULL REFERENCES candidates(id),
    title TEXT NOT NULL,
    description TEXT,
    due TEXT,
    priority TEXT,
    tag TEXT,
    done INTEGER DEFAULT 0,
    sent INTEGER DEFAULT 0
  );
`)

const hasColumn = (table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column)
const hasLegacyUserName = hasColumn("messages", "user_name")
if (!hasColumn("messages", "sender_id")) db.exec("ALTER TABLE messages ADD COLUMN sender_id INTEGER REFERENCES users(id)")
if (!hasColumn("messages", "attachments")) db.exec("ALTER TABLE messages ADD COLUMN attachments TEXT")
if (!hasColumn("messages", "type")) db.exec("ALTER TABLE messages ADD COLUMN type TEXT")
if (!hasColumn("messages", "task_payload")) db.exec("ALTER TABLE messages ADD COLUMN task_payload TEXT")
if (!hasColumn("messages", "read_at")) db.exec("ALTER TABLE messages ADD COLUMN read_at TEXT")
if (!hasColumn("tasks", "sent")) db.exec("ALTER TABLE tasks ADD COLUMN sent INTEGER DEFAULT 0")
if (!hasColumn("candidates", "created_at")) db.exec("ALTER TABLE candidates ADD COLUMN created_at TEXT")
if (!hasColumn("candidates", "unread_count")) db.exec("ALTER TABLE candidates ADD COLUMN unread_count INTEGER NOT NULL DEFAULT 0")
if (!hasColumn("candidates", "assigned_staff_id")) db.exec("ALTER TABLE candidates ADD COLUMN assigned_staff_id INTEGER REFERENCES users(id)")
if (!hasColumn("users", "created_at")) db.exec("ALTER TABLE users ADD COLUMN created_at TEXT")
db.exec("UPDATE candidates SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL OR created_at = ''")
db.exec("UPDATE users SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL OR created_at = ''")
db.prepare("UPDATE candidates SET selection_status = ? WHERE selection_status IS NULL OR TRIM(selection_status) = '' OR selection_status = '未設定'").run(DEFAULT_SELECTION_STATUS)
db.prepare("UPDATE tasks SET sent = 1 WHERE tag IN ('candidate_request', '候補者への依頼')").run()
db.exec("CREATE INDEX IF NOT EXISTS idx_candidates_assigned_staff_id ON candidates (assigned_staff_id)")

const colors = ["#2f67df", "#2ea94f", "#ec811b", "#7044df"]
const seedData = createSeedData()
const seedCandidates = seedData.candidates
const seedMessages = seedData.messages
const seedTasks = seedData.tasks

const candidateCount = db.prepare("SELECT COUNT(*) AS count FROM candidates").get().count
if (candidateCount === 0) {
  const insertCandidate = db.prepare("INSERT INTO candidates (id, name, color, selection_status, unread_count) VALUES (?, ?, ?, ?, ?)")
  for (const candidate of seedCandidates) {
    insertCandidate.run(candidate.id, candidate.name, candidate.color, candidate.selectionStatus || DEFAULT_SELECTION_STATUS, candidate.unread ?? 0)
  }
}

const rowToUser = (row) => row && ({ id: row.id, name: row.name, role: row.role, candidateId: row.candidate_id ?? null, createdAt: row.created_at })
const rowToUserListItem = (row) => ({ ...rowToUser(row), candidateName: row.candidate_name ?? null })
const rowToCandidate = (row) => row && ({ id: row.id, name: row.name, color: row.color, selectionStatus: row.selection_status || DEFAULT_SELECTION_STATUS, unread: row.unread_count ?? 0, assignedStaffId: row.assigned_staff_id ?? null, createdAt: row.created_at })
const parseAttachments = (attachments) => {
  if (!attachments) return []
  try {
    const parsed = JSON.parse(attachments)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}
const parseTaskPayload = (payload) => {
  if (!payload) return null
  try {
    return JSON.parse(payload)
  } catch {
    return null
  }
}
const rowToMessage = (row) => ({
  id: row.id,
  candidateId: row.candidate_id,
  senderId: row.sender_id,
  userName: row.sender_name ?? row.user_name ?? "",
  senderRole: row.sender_role ?? null,
  text: row.text,
  time: row.time,
  readAt: row.read_at ?? null,
  attachments: parseAttachments(row.attachments),
  type: row.type ?? "text",
  taskPayload: parseTaskPayload(row.task_payload),
})
const rowToTask = (row) => ({ id: row.id, candidateId: row.candidate_id, title: row.title, description: row.description, due: row.due, priority: row.priority, tag: row.tag, done: !!row.done, sent: !!row.sent })

const findOrCreateCandidate = (name) => {
  let candidate = db.prepare("SELECT * FROM candidates WHERE name = ?").get(name)
  if (!candidate) {
    const nextId = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM candidates").get().id
    candidate = db.prepare("INSERT INTO candidates (id, name, color, selection_status, unread_count, assigned_staff_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING *").get(nextId, name, colors[(nextId - 1) % colors.length], DEFAULT_SELECTION_STATUS, 0, null)
  }
  return candidate
}

const findOrCreateUser = ({ name, role }) => {
  const normalizedRole = role === "candidate" ? "candidate" : "staff"
  const existing = db.prepare("SELECT * FROM users WHERE name = ? AND role = ?").get(name, normalizedRole)
  if (existing) return rowToUser(existing)
  const candidate = normalizedRole === "candidate" ? findOrCreateCandidate(name) : null
  const result = db.prepare("INSERT INTO users (name, role, candidate_id) VALUES (?, ?, ?) RETURNING *").get(name, normalizedRole, candidate?.id ?? null)
  return rowToUser(result)
}

// 旧スキーマのuser_nameをsender_idへ移行する．既存データを削除せず，既知の候補者名は候補者ユーザーとして扱う．
if (hasLegacyUserName) {
  const oldMessages = db.prepare("SELECT id, user_name FROM messages WHERE sender_id IS NULL").all()
  for (const message of oldMessages) {
    const candidate = db.prepare("SELECT name FROM candidates WHERE name = ?").get(message.user_name)
    const user = findOrCreateUser({ name: message.user_name, role: candidate ? "candidate" : "staff" })
    db.prepare("UPDATE messages SET sender_id = ? WHERE id = ?").run(user.id, message.id)
  }
}

// 初期候補者と採用担当者をDB上のユーザーとして登録する．
for (const candidate of db.prepare("SELECT name FROM candidates ORDER BY id").all()) findOrCreateUser({ name: candidate.name, role: "candidate" })
const defaultStaff = findOrCreateUser({ name: "佐藤美咲", role: "staff" })
const legacyDefaultStaff = db.prepare("SELECT id FROM users WHERE name = '採用担当者' AND role = 'staff'").get()
if (legacyDefaultStaff && legacyDefaultStaff.id !== defaultStaff.id) {
  db.prepare("UPDATE messages SET sender_id = ? WHERE sender_id = ?").run(defaultStaff.id, legacyDefaultStaff.id)
  db.prepare("UPDATE candidates SET assigned_staff_id = ? WHERE assigned_staff_id = ?").run(defaultStaff.id, legacyDefaultStaff.id)
  db.prepare("DELETE FROM users WHERE id = ?").run(legacyDefaultStaff.id)
}
db.prepare("UPDATE candidates SET assigned_staff_id = ? WHERE assigned_staff_id IS NULL").run(defaultStaff.id)

// 初回起動時だけサンプルデータを投入する．新スキーマでは送信者をsender_idで保存する．
if (candidateCount === 0 && db.prepare("SELECT COUNT(*) AS count FROM messages").get().count === 0) {
  for (const message of seedMessages) {
    const candidate = db.prepare("SELECT id FROM candidates WHERE name = ?").get(message.userName)
    const role = candidate ? "candidate" : "staff"
    const user = findOrCreateUser({ name: message.userName, role })
    const type = message.type ?? "text"
    const taskPayload = message.taskPayload ? JSON.stringify(message.taskPayload) : null
    if (hasLegacyUserName) {
      db.prepare("INSERT INTO messages (candidate_id, sender_id, user_name, text, time, type, task_payload) VALUES (?, ?, ?, ?, ?, ?, ?)").run(message.candidateId, user.id, user.name, message.text, message.time, type, taskPayload)
    } else {
      db.prepare("INSERT INTO messages (candidate_id, sender_id, text, time, type, task_payload) VALUES (?, ?, ?, ?, ?, ?)").run(message.candidateId, user.id, message.text, message.time, type, taskPayload)
    }
  }
  const insertTask = db.prepare("INSERT INTO tasks (candidate_id, title, description, due, priority, tag, done, sent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
  for (const task of seedTasks) insertTask.run(task.candidateId, task.title, task.description, task.due, task.priority, task.tag, task.done ? 1 : 0, task.sent ? 1 : 0)
}

const groupByCandidate = (rows, mapper) => {
  const grouped = {}
  for (const row of rows) {
    const item = mapper(row)
    if (!grouped[item.candidateId]) grouped[item.candidateId] = []
    grouped[item.candidateId].push(item)
  }
  return grouped
}

export const getUsers = () => db.prepare(`
  SELECT u.*, c.name AS candidate_name
  FROM users u
  LEFT JOIN candidates c ON c.id = u.candidate_id
  ORDER BY CASE u.role WHEN 'staff' THEN 0 ELSE 1 END, u.id
`).all().map(rowToUserListItem)

export const createUser = ({ name, role }) => {
  const normalizedName = name?.trim()
  if (!normalizedName) throw new Error("name is required")
  if (role !== "staff" && role !== "candidate") throw new Error("invalid role")
  const user = findOrCreateUser({ name: normalizedName, role })
  if (user.role === "candidate" && user.candidateId) {
    const defaultStaff = db.prepare("SELECT id FROM users WHERE role = 'staff' ORDER BY id LIMIT 1").get()
    if (defaultStaff) db.prepare("UPDATE candidates SET assigned_staff_id = COALESCE(assigned_staff_id, ?) WHERE id = ?").run(defaultStaff.id, user.candidateId)
  }
  return user
}

export const enterUser = ({ userId }) => {
  const user = rowToUser(db.prepare("SELECT * FROM users WHERE id = ?").get(userId))
  if (!user) throw new Error("user not found")
  return { user, ...getSnapshot(user) }
}

export const getStaffUsers = () => db.prepare("SELECT * FROM users WHERE role = 'staff' ORDER BY id").all().map(rowToUser)

export const getCandidateIdsForStaff = (staffId) => db.prepare("SELECT id FROM candidates WHERE assigned_staff_id = ? ORDER BY id").all(staffId).map((candidate) => candidate.id)

export const canAccessCandidate = (user, candidateId) => {
  if (!user) return false
  const candidate = db.prepare("SELECT candidates.id, users.candidate_id, candidates.assigned_staff_id FROM candidates LEFT JOIN users ON users.candidate_id = candidates.id AND users.role = 'candidate' WHERE candidates.id = ?").get(candidateId)
  if (!candidate) return false
  if (user.role === "candidate") return candidate.candidate_id === user.id || user.candidateId === candidate.id
  return user.role === "staff" && candidate.assigned_staff_id === user.id
}

export const getSnapshot = (user = null) => {
  let candidateRows
  if (user?.role === "candidate") {
    candidateRows = db.prepare("SELECT * FROM candidates WHERE id = ? ORDER BY id").all(user.candidateId)
  } else if (user?.role === "staff") {
    candidateRows = db.prepare("SELECT * FROM candidates WHERE assigned_staff_id = ? ORDER BY id").all(user.id)
  } else {
    candidateRows = db.prepare("SELECT * FROM candidates ORDER BY id").all()
  }
  const candidates = candidateRows.map(rowToCandidate)
  const candidateIds = candidates.map((candidate) => candidate.id)
  const placeholders = candidateIds.map(() => "?").join(", ")
  const messages = candidateIds.length
    ? db.prepare(`SELECT m.*, u.name AS sender_name, u.role AS sender_role FROM messages m LEFT JOIN users u ON u.id = m.sender_id WHERE m.candidate_id IN (${placeholders}) ORDER BY m.id`).all(...candidateIds)
    : []
  const messagesByCandidate = groupByCandidate(messages, rowToMessage)
  const tasksByCandidate = groupByCandidate(candidateIds.length
    ? db.prepare(`SELECT * FROM tasks WHERE candidate_id IN (${placeholders}) ORDER BY id`).all(...candidateIds)
    : [], rowToTask)
  return { candidates, messagesByCandidate, tasksByCandidate }
}

export const createCandidateForStaff = ({ name, staffId }) => {
  const normalizedName = name?.trim()
  if (!normalizedName) throw new Error("name is required")
  const staff = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'staff'").get(staffId)
  if (!staff) throw new Error("staff user not found")
  if (db.prepare("SELECT id FROM candidates WHERE name = ?").get(normalizedName)) throw new Error("candidate already exists")
  const nextId = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM candidates").get().id
  const candidateRow = db.prepare("INSERT INTO candidates (id, name, color, selection_status, unread_count, assigned_staff_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING *").get(nextId, normalizedName, colors[(nextId - 1) % colors.length], DEFAULT_SELECTION_STATUS, 0, staffId)
  const userRow = db.prepare("INSERT INTO users (name, role, candidate_id) VALUES (?, 'candidate', ?) RETURNING *").get(normalizedName, nextId)
  return { candidate: rowToCandidate(candidateRow), user: rowToUser(userRow) }
}

export const insertMessage = ({ candidateId, senderId, text, time, attachments = [], type = "text", taskPayload = null }) => {
  if (!db.prepare("SELECT id FROM candidates WHERE id = ?").get(candidateId)) throw new Error("candidate not found")
  const sender = db.prepare("SELECT id, name FROM users WHERE id = ?").get(senderId)
  if (!sender) throw new Error("sender not found")
  const serializedAttachments = JSON.stringify(Array.isArray(attachments) ? attachments : [])
  const serializedTaskPayload = taskPayload ? JSON.stringify(taskPayload) : null
  const { lastInsertRowid } = hasLegacyUserName
    ? db.prepare("INSERT INTO messages (candidate_id, sender_id, user_name, text, time, attachments, type, task_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(candidateId, senderId, sender.name, text, time, serializedAttachments, type, serializedTaskPayload)
    : db.prepare("INSERT INTO messages (candidate_id, sender_id, text, time, attachments, type, task_payload) VALUES (?, ?, ?, ?, ?, ?, ?)").run(candidateId, senderId, text, time, serializedAttachments, type, serializedTaskPayload)
  return rowToMessage(db.prepare("SELECT m.*, u.name AS sender_name, u.role AS sender_role FROM messages m LEFT JOIN users u ON u.id = m.sender_id WHERE m.id = ?").get(lastInsertRowid))
}

export const markMessagesRead = ({ candidateId, readerId, readAt = new Date().toISOString() }) => {
  const unreadMessages = db.prepare(`
    SELECT id
    FROM messages
    WHERE candidate_id = ?
      AND (sender_id IS NULL OR sender_id != ?)
      AND read_at IS NULL
  `).all(candidateId, readerId)
  if (!unreadMessages.length) return { candidateId, messageIds: [], readAt }

  db.prepare(`
    UPDATE messages
    SET read_at = ?
    WHERE candidate_id = ?
      AND (sender_id IS NULL OR sender_id != ?)
      AND read_at IS NULL
  `).run(readAt, candidateId, readerId)
  return { candidateId, messageIds: unreadMessages.map((message) => message.id), readAt }
}

export const getTask = (candidateId, taskId) => rowToTask(db.prepare("SELECT * FROM tasks WHERE id = ? AND candidate_id = ?").get(taskId, candidateId))

export const applyTask = ({ action, candidateId, task }) => {
  if (!db.prepare("SELECT id FROM candidates WHERE id = ?").get(candidateId)) throw new Error("candidate not found")
  if (action === "create") {
    const { lastInsertRowid } = db.prepare("INSERT INTO tasks (candidate_id, title, description, due, priority, tag, done, sent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(candidateId, task.title, task.description ?? null, task.due ?? null, task.priority ?? null, task.tag ?? null, task.done ? 1 : 0, task.sent ? 1 : 0)
    return rowToTask(db.prepare("SELECT * FROM tasks WHERE id = ?").get(lastInsertRowid))
  }
  if (action === "update") {
    const current = db.prepare("SELECT * FROM tasks WHERE id = ? AND candidate_id = ?").get(task.id, candidateId)
    if (!current) return null
    const merged = { ...rowToTask(current), ...task }
    db.prepare("UPDATE tasks SET title = ?, description = ?, due = ?, priority = ?, tag = ?, done = ? WHERE id = ? AND candidate_id = ?").run(merged.title, merged.description ?? null, merged.due ?? null, merged.priority ?? null, merged.tag ?? null, merged.done ? 1 : 0, task.id, candidateId)
    return rowToTask(db.prepare("SELECT * FROM tasks WHERE id = ?").get(task.id))
  }
  if (action === "delete") {
    db.prepare("DELETE FROM tasks WHERE id = ? AND candidate_id = ?").run(task.id, candidateId)
    return { id: task.id, candidateId, deleted: true }
  }
  throw new Error(`unknown task action: ${action}`)
}

export const setSelectionStatus = (candidateId, status) => {
  const normalizedStatus = status && status !== "未設定" ? status : DEFAULT_SELECTION_STATUS
  db.prepare("UPDATE candidates SET selection_status = ? WHERE id = ?").run(normalizedStatus, candidateId)
  return rowToCandidate(db.prepare("SELECT * FROM candidates WHERE id = ?").get(candidateId))
}

export default { getUsers, createUser, enterUser, getSnapshot, getStaffUsers, getCandidateIdsForStaff, canAccessCandidate, createCandidateForStaff, insertMessage, markMessagesRead, applyTask, getTask, setSelectionStatus }
