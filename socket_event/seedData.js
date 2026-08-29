const DAY_MS = 24 * 60 * 60 * 1000

const candidateProfiles = [
  { id: 1, name: "山田陽菜", color: "#2f67df", selectionStatus: "一次選考通過", topic: "法人営業", nextStep: "一次面接", dueDays: 1, candidateMessage: "一次面接の日程ですが，来週水曜の午後で調整可能です．", staffReply: "ありがとうございます．来週水曜14時で仮押さえし，詳細を本日中にお送りします．" },
  { id: 2, name: "佐藤蓮", color: "#2ea94f", selectionStatus: "説明会済み", topic: "カスタマーサクセス", nextStep: "カジュアル面談", dueDays: 2, candidateMessage: "先日の説明会で伺った配属後の研修について，もう少し教えていただけますか．", staffReply: "ご質問ありがとうございます．研修内容を整理して，本日17時までにご案内します．" },
  { id: 3, name: "鈴木彩花", color: "#ec811b", selectionStatus: "未対応", topic: "Webエンジニア", nextStep: "書類確認", dueDays: 1, candidateMessage: "応募書類を送付しましたので，ご確認をお願いいたします．", staffReply: "受領しました．担当者が確認のうえ，明日までに次のご案内をお送りします．" },
  { id: 4, name: "高橋悠真", color: "#7044df", selectionStatus: "二次選考通過", topic: "プロダクト企画", nextStep: "最終面接", dueDays: 3, candidateMessage: "最終面接ではどのような点を準備しておくとよいでしょうか．", staffReply: "これまでの経験と入社後に挑戦したいことを整理いただければ大丈夫です．" },
  { id: 5, name: "田中美咲", color: "#df3f6d", selectionStatus: "一次選考通過", topic: "人事", nextStep: "一次面接", dueDays: 2, candidateMessage: "面接候補日を3つお送りします．ご都合のよい日時をご確認ください．", staffReply: "候補日ありがとうございます．社内確認後，明日の午前中までに確定連絡します．" },
  { id: 6, name: "伊藤拓海", color: "#168aad", selectionStatus: "未対応", topic: "データ分析", nextStep: "書類確認", dueDays: 1, candidateMessage: "職務経歴書の追加資料が必要でしたらお知らせください．", staffReply: "ありがとうございます．まずはいただいた内容で確認を進めます．" },
  { id: 7, name: "渡辺結衣", color: "#7b61ff", selectionStatus: "説明会済み", topic: "広報", nextStep: "カジュアル面談", dueDays: 4, candidateMessage: "社員の方とお話しできる機会はありますか．", staffReply: "もちろんです．来週の面談で現場社員との時間を設定します．" },
  { id: 8, name: "山本直樹", color: "#c47f00", selectionStatus: "一次選考通過", topic: "バックエンドエンジニア", nextStep: "一次面接", dueDays: 1, candidateMessage: "オンライン面接のURLは前回と同じものでしょうか．", staffReply: "今回は新しいURLを使用します．開始30分前までにお送りします．" },
  { id: 9, name: "中村七海", color: "#00897b", selectionStatus: "二次選考通過", topic: "営業企画", nextStep: "最終面接", dueDays: 3, candidateMessage: "最終面接の日程について，9時開始でも問題ありません．", staffReply: "ありがとうございます．社内調整のうえ，確定次第すぐにご連絡します．" },
  { id: 10, name: "小林翔太", color: "#5168c7", selectionStatus: "未対応", topic: "インフラエンジニア", nextStep: "書類確認", dueDays: 2, candidateMessage: "勤務地とリモート勤務の頻度について確認したいです．", staffReply: "勤務条件を確認して，今日の夕方までに回答します．" },
  { id: 11, name: "加藤葵", color: "#ba4a9b", selectionStatus: "一次選考通過", topic: "マーケティング", nextStep: "一次面接", dueDays: 2, candidateMessage: "面接当日の持ち物はありますか．", staffReply: "本人確認書類のみで結構です．受付方法も案内に記載します．" },
  { id: 12, name: "吉田健太", color: "#4d8b31", selectionStatus: "説明会済み", topic: "法人営業", nextStep: "カジュアル面談", dueDays: 4, candidateMessage: "説明会資料を後から見返したいのですが，共有いただけますか．", staffReply: "本日のうちに資料リンクをお送りします．少々お待ちください．" },
  { id: 13, name: "山口莉子", color: "#db6b2f", selectionStatus: "未対応", topic: "UIデザイナー", nextStep: "書類確認", dueDays: 1, candidateMessage: "ポートフォリオのURLを更新しました．こちらをご確認ください．", staffReply: "URLを確認しました．採用チーム内で共有して選考を進めます．" },
  { id: 14, name: "松本大樹", color: "#386fa4", selectionStatus: "一次選考通過", topic: "ソリューション営業", nextStep: "一次面接", dueDays: 2, candidateMessage: "面接は対面とオンラインのどちらを予定されていますか．", staffReply: "オンラインを予定しています．接続テストが必要ならお知らせください．" },
  { id: 15, name: "井上愛美", color: "#8e5ab7", selectionStatus: "二次選考通過", topic: "事業開発", nextStep: "最終面接", dueDays: 5, candidateMessage: "選考結果のご連絡ありがとうございます．次回もよろしくお願いします．", staffReply: "こちらこそありがとうございます．最終面接の詳細を明日ご案内します．" },
  { id: 16, name: "木村颯太", color: "#278c8c", selectionStatus: "未対応", topic: "モバイルエンジニア", nextStep: "書類確認", dueDays: 1, candidateMessage: "転職時期について，現職との調整が必要になりそうです．", staffReply: "承知しました．ご希望時期を優先して選考スケジュールを調整します．" },
  { id: 17, name: "林優奈", color: "#d14d72", selectionStatus: "内定", topic: "カスタマーサポート", nextStep: "入社手続き", dueDays: 4, candidateMessage: "内定承諾後の手続きについて確認させてください．", staffReply: "おめでとうございます．必要書類と提出期限を本日中にご案内します．" },
  { id: 18, name: "清水和也", color: "#5c7cfa", selectionStatus: "見送り", topic: "経理", nextStep: "選考結果連絡", dueDays: 1, candidateMessage: "選考結果のご連絡を確認しました．ご対応ありがとうございました．", staffReply: "こちらこそご参加ありがとうございました．今後のご活躍をお祈りしております．" },
  { id: 19, name: "森下真央", color: "#b66d18", selectionStatus: "一次選考通過", topic: "採用アシスタント", nextStep: "一次面接", dueDays: 2, candidateMessage: "日程調整ありがとうございます．当日はよろしくお願いいたします．", staffReply: "ご確認ありがとうございます．当日の入館方法をあわせてお送りします．" },
  { id: 20, name: "池田陸", color: "#33658a", selectionStatus: "説明会済み", topic: "データサイエンティスト", nextStep: "カジュアル面談", dueDays: 3, candidateMessage: "説明会で伺った開発環境について，追加で質問があります．", staffReply: "担当エンジニアに確認し，明日の夕方までに回答をお送りします．" },
]

const taskDefinitions = [
  { tag: "スケジュール", title: (profile) => `${profile.nextStep}の日程調整`, description: (profile) => `${profile.name}と${profile.nextStep}の候補日を調整する` },
  { tag: "質問", title: (profile) => `${profile.topic}に関する質問への回答`, description: (profile) => `${profile.name}からの問い合わせ内容を確認して回答する` },
  { tag: "案内", title: (profile) => `${profile.nextStep}の案内送付`, description: (profile) => `${profile.name}へ会場，接続方法，持ち物を案内する` },
  { tag: "その他", title: (profile) => `${profile.nextStep}後のフォロー`, description: (profile) => `${profile.name}へお礼と次のステップを連絡し，対応履歴を残す` },
]
const priorityOptions = ["高", "中", "低"]
const noDueTaskIndexes = new Map([
  [3, new Set([1])],
  [13, new Set([2])],
  [20, new Set([3])],
])
const overdueTaskKeys = new Set(["6-0", "16-1"])
const todayTaskKeys = new Set(["10-0", "19-0"])
const unreadCountByCandidate = new Map([
  [1, 2], [2, 0], [3, 1], [4, 3], [5, 0],
  [6, 2], [7, 1], [8, 0], [9, 2], [10, 4],
  [11, 0], [12, 1], [13, 3], [14, 0], [15, 2],
  [16, 1], [17, 0], [18, 0], [19, 2], [20, 1],
])
const taskCountByCandidate = new Map([
  [1, 4], [2, 3], [3, 2], [4, 4], [5, 2],
  [6, 1], [7, 3], [8, 4], [9, 2], [10, 4],
  [11, 3], [12, 0], [13, 3], [14, 1], [15, 4],
  [16, 2], [17, 4], [18, 0], [19, 3], [20, 4],
])
const candidateRequestByCandidate = new Map([
  [1, { taskIndex: 0, title: "一次面接の候補日時を返信", message: "一次面接の候補日時を2つほど返信してください．", dueDays: 1 }],
  [4, { taskIndex: 2, title: "最終面接前アンケートに回答", message: "最終面接前アンケートへの回答をお願いします．", dueDays: 0 }],
  [6, { taskIndex: 0, title: "連絡可能な時間帯を返信", message: "今週の連絡可能な時間帯を教えてください．", dueDays: 2 }],
  [8, { taskIndex: 1, title: "オンライン面接URLを確認", message: "オンライン面接URLを開けるか事前に確認してください．", dueDays: 1 }],
  [10, { taskIndex: 0, title: "勤務希望条件を返信", message: "勤務地とリモート勤務について，希望条件を返信してください．", dueDays: 0 }],
  [13, { taskIndex: 2, title: "ポートフォリオの最新版を再送", message: "ポートフォリオの最新版をこちらのチャットへ再送してください．", dueDays: 4, done: true }],
  [17, { taskIndex: 3, title: "内定承諾フォームを提出", message: "内定承諾フォームの入力と提出をお願いします．", dueDays: 3 }],
  [20, { taskIndex: 0, title: "面談前アンケートに回答", message: "面談前アンケートへの回答をお願いします．", dueDays: 2 }],
])

const formatDate = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, "0"),
  String(date.getDate()).padStart(2, "0"),
].join("-")

const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS)

export const createSeedData = (now = new Date(), staffName = "佐藤美咲") => {
  const candidateRequests = new Map(candidateRequestByCandidate)
  const taskCount = (candidateId) => taskCountByCandidate.get(candidateId) ?? taskDefinitions.length

  const tasks = candidateProfiles.flatMap((profile, profileIndex) => Array.from({ length: taskCount(profile.id) }, (_, taskIndex) => {
    const candidateRequest = candidateRequests.get(profile.id)
    if (candidateRequest?.taskIndex === taskIndex) {
      return {
        candidateId: profile.id,
        title: candidateRequest.title,
        description: candidateRequest.message,
        due: formatDate(addDays(now, candidateRequest.dueDays)),
        priority: "中",
        tag: "candidate_request",
        done: candidateRequest.done ?? false,
        sent: true,
      }
    }

    const definition = taskDefinitions[taskIndex]
    const taskKey = `${profile.id}-${taskIndex}`
    const noDue = noDueTaskIndexes.get(profile.id)?.has(taskIndex)
    const dueOffset = overdueTaskKeys.has(taskKey) ? -1 : todayTaskKeys.has(taskKey) ? 0 : profile.dueDays + taskIndex
    return {
      candidateId: profile.id,
      title: definition.title(profile),
      description: definition.description(profile),
      due: noDue ? null : formatDate(addDays(now, dueOffset)),
      priority: priorityOptions[(profileIndex + taskIndex) % priorityOptions.length],
      tag: definition.tag,
      done: profile.selectionStatus === "見送り" || (profile.selectionStatus === "内定" && taskIndex < 3) || (profileIndex % 5 === 0 && taskIndex === 2),
      sent: false,
    }
  }))

  const messages = candidateProfiles.flatMap((profile, index) => {
    const candidateTime = addDays(now, -((index % 3) + 1))
    candidateTime.setHours(8 + (index % 4), 15 + (index % 5), 0, 0)
    const staffTime = new Date(candidateTime.getTime() + (20 + (index % 4) * 10) * 60 * 1000)
    const candidateRequest = candidateRequests.get(profile.id)
    const requestTask = candidateRequest ? tasks.find((task) => task.candidateId === profile.id && task.sent && task.title === candidateRequest.title) : null
    return [
      { candidateId: profile.id, userName: profile.name, text: profile.candidateMessage, time: candidateTime.toISOString() },
      requestTask
        ? { candidateId: profile.id, userName: staffName, text: candidateRequest.message, time: staffTime.toISOString(), type: "task", taskPayload: requestTask }
        : { candidateId: profile.id, userName: staffName, text: profile.staffReply, time: staffTime.toISOString() },
    ]
  })

  const candidates = candidateProfiles.map((profile) => ({
    ...profile,
    unread: unreadCountByCandidate.get(profile.id) ?? 0,
  }))

  return { candidates, messages, tasks }
}
