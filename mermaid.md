# 画面遷移図

```mermaid
flowchart TD
    Start([アプリ起動]) --> Login[ログイン画面\nDBユーザーを選択]
    Login -->|未選択で入室| LoginError[選択エラーを表示]
    LoginError --> Login
    Login -->|入室する| Chat[チャット画面\n担当候補者一覧・チャット・タスク]
    Login -->|候補者として入室| CandidateChat[候補者向けチャット画面\n担当者とのチャットのみ]
    Login -->|ユーザーを追加| AddUser[候補者・採用担当者をDBへ登録]
    AddUser --> Login

    Chat -->|アカウントアイコン| Account[アカウント情報・ログイン状態]
    Account -->|ログアウト| ExitSync
    Chat -->|候補者追加アイコン| AddCandidate[候補者をDBへ追加\nログイン中の担当者へ割り当て]
    AddCandidate --> Chat

    Chat -->|候補者を選択| StaffConversation[選択した候補者のチャット]
    StaffConversation -->|メッセージを送信| MessageSync[Socket.IOでリアルタイム同期]
    MessageSync --> StaffConversation
    StaffConversation -->|メッセージをTodoに追加| TaskCreate[Todo作成・タグ付け]
    TaskCreate --> TaskPanel[右ペイン：採用担当者の内部Todo]
    StaffConversation -->|メッセージ入力中に候補者への依頼タスクを追加| CandidateTaskSend[タスク名・対応期限を入力して送信]
    CandidateTaskSend --> CandidateTask[候補者画面に依頼タスクを表示]
    CandidateTask -->|候補者が完了| CompleteTaskSync[完了状態をSocket.IOで同期]
    CompleteTaskSync --> CandidateTask

    Chat -->|タスク数／Todoタグを選択| TaskFilter[タスクをフィルタリング]
    TaskFilter --> TaskPanel
    TaskPanel -->|Todoを完了| TaskDone[完了状態を更新]
    TaskDone --> TaskPanel
    TaskPanel -->|期限・優先度を変更| TaskPanel

    Chat -->|選考状況タグを変更| SelectionStatus[右下：選考状況を更新]
    SelectionStatus --> Chat

    Chat -->|ログアウト／退室する| ExitSync[Socket.IOで退室通知]
    ExitSync --> Login

    CandidateChat -->|メッセージを送信| CandidateMessageSync[Socket.IOで担当者と同期]
    CandidateMessageSync --> CandidateChat
    CandidateChat -->|退出する| Login

    CandidateChat -->|候補者向け依頼タスクあり| CandidateActionStatus[あなたの対応が必要・対応期限]
    CandidateChat -->|担当者の返信タスクあり| StaffReplyStatus[担当者の返信待ち・返信目安]
    TaskPanel -. 期限が近い内部Todo .-> Reminder[リマインド通知]
```

## 画面と主な操作

| 画面・領域 | 主な操作 | 遷移・更新先 |
| --- | --- | --- |
| ログイン画面 | DBユーザー選択，入室，ユーザー追加 | チャット画面／候補者向けチャット |
| 最左アイコンメニュー | アカウント情報・ログイン状態の確認，候補者追加，主要画面への移動 | アカウント情報，候補者追加，チャット／リマインド／タスク一覧 |
| 候補者向けチャット | 担当者へのメッセージ送信，依頼タスクの確認・完了，退出 | ログイン画面／依頼タスクの完了状態を採用担当者へ同期 |
| 候補者一覧 | 候補者を選択，採用担当者のタスク数・未読数を確認 | 中央チャット，右ペイン |
| 中央チャット | メッセージ送信，メッセージを内部Todoに追加，候補者への依頼タスクを付けて送信 | Socket.IO同期，Todo一覧，候補者画面 |
| 右ペイン | 採用担当者向けTodoのタグ・期限・優先度・完了状態を操作，フィルタリング | Todo一覧 |
| 右下の選考状況 | 選考状況タグを更新 | 候補者の進捗表示 |
| ログアウト | 退室通知を送信 | ログイン画面 |

## 状態管理の考え方

- ログイン状態：現在のユーザー名を保持する．
- 担当範囲：採用担当者ごとに`assigned_staff_id`で候補者を分離し，担当候補者だけを表示・通知する．
- チャット状態：候補者ごとのメッセージ，未読数，オンライン状態を保持する．
- Todo状態：候補者ID，タグ，期限，優先度，完了状態，実行者を保持する．`sent`が`true`の依頼タスクは候補者側に表示し，採用担当者側では依頼メッセージの完了状況だけを確認する．`false`の内部Todoは採用担当者側の一覧，件数，リマインドで扱う．
- 選考状態：候補者ごとの選考ステータスを保持する．
- 将来のリマインド：Todoの期限と未完了状態を監視し，通知条件を判定する．
