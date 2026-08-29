export const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024

export const readFileAsAttachment = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve({
    name: file.name,
    type: file.type || "application/octet-stream",
    size: file.size,
    data: reader.result,
  })
  reader.onerror = () => reject(new Error("ファイルを読み込めませんでした"))
  reader.readAsDataURL(file)
})

export const formatFileSize = (size) => {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export const splitMessageLinks = (text = "") => {
  const parts = []
  const pattern = /https?:\/\/[^\s<>"']+/g
  let lastIndex = 0
  let match
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push({ type: "text", value: text.slice(lastIndex, match.index) })
    parts.push({ type: "link", value: match[0] })
    lastIndex = pattern.lastIndex
  }
  if (lastIndex < text.length) parts.push({ type: "text", value: text.slice(lastIndex) })
  return parts.length ? parts : [{ type: "text", value: text }]
}
