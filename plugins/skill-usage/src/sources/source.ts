import type { AgentKind, Trigger } from '../protocol'

/** `id` 在同一個 agent 內唯一；resume 或 fork 複製的歷史帶有相同 id，統計時藉此去重。 */
export type SkillEvent = { id: string; skill: string; trigger: Trigger; at: number }

/** 一個紀錄檔的解析結果，會存進快取。只留 skill 事件與標題，不留對話內容。 */
export type FileRecord = {
  sessionId: string
  cwd?: string
  title?: string
  /** 目前所在的回合，讓增量掃描能接續。 */
  turn?: string
  /** 已讀到這個檔案自己的 session 資訊 (Codex)。 */
  identified?: boolean
  /** 不屬於使用者的 session，例如 Codex 的自動審查。 */
  ignored?: boolean
  events: SkillEvent[]
}

export type FileRef = { path: string; sessionId: string }

// 解析器面對的是沒有公開規格的 JSON，一律防禦性讀取。
export type Json = any

export type Source = {
  agent: AgentKind
  list(): Promise<FileRef[]>
  /** 一行至少要含其中一個字串才會解析，其餘直接跳過。 */
  needles: readonly string[]
  read(line: Json, record: FileRecord): void
  /** 存在紀錄檔之外的標題，以 session id 為鍵。 */
  titles?(): Promise<Map<string, string>>
}

export function addEvent(record: FileRecord, event: SkillEvent): void {
  if (!event.skill || record.events.some((known) => known.id === event.id)) return
  record.events.push(event)
}

export function timeOf(value: unknown): number {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(time) ? time : 0
}

// 只認 agent 設定目錄底下的 skill，避免把開發中的 skill 專案當成使用。
const SKILL_FILE =
  /(?:^|[/\s'"`=(,])(?:\.(?:agents|codex|claude|gemini|cursor)|orca)\/(?:[^/'"`;|,\n]+\/)*?skills\/(?:[^/'"`;|,\n]+\/)*?([\w.-]+)\/SKILL\.md/gi

/** 從指令或路徑找出讀了哪些 skill。反斜線可能被跳脫多次，先統一成 `/`。 */
export function skillsReadIn(text: string): string[] {
  const normalized = text.replace(/\\+/g, '/')
  return [...new Set([...normalized.matchAll(SKILL_FILE)].map((match) => match[1]!))]
}
