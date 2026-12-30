// 面板與 worker 之間的契約，兩邊都從這裡取型別。

export type AgentKind = 'claude' | 'codex' | 'agy'

/** manual: 使用者手動指定；auto: agent 呼叫 Skill 工具；inferred: 從讀取 SKILL.md 推測。 */
export type Trigger = 'manual' | 'auto' | 'inferred'

export type SkillUse = { skill: string; trigger: Trigger; count: number; lastAt: number }

export type SessionUsage = {
  agent: AgentKind
  sessionId: string
  /** 紀錄檔沒有標題時為 null。 */
  title: string | null
  project: string | null
  lastAt: number
  uses: SkillUse[]
}

export type CurrentSession = {
  key: string
  agent: string
  title: string | null
  /** Orca 還沒取得 session id 時為 null，此時無法對應紀錄檔。 */
  sessionId: string | null
  uses: SkillUse[]
}

/** 一個 skill 在一種 agent 的統計。session 與次數都不跨 agent 重疊，面板可直接相加。 */
export type SkillStat = {
  skill: string
  agent: AgentKind
  /** 有明確紀錄的次數 (manual + auto)。 */
  confirmed: number
  inferred: number
  sessions: number
  lastAt: number
}

export type UsageSnapshot = {
  current: CurrentSession[]
  sessions: SessionUsage[]
  /** 有用過 skill 的 session 總數；`sessions` 只帶最近的一部分。 */
  sessionTotal: number
  stats: SkillStat[]
  /** 讀取失敗的檔案數，0 表示全部讀取成功。 */
  failedFiles: number
}

declare module 'orca' {
  interface PluginRequests {
    /** 立即回答目前已知的結果，不掃描。 */
    'usage.get': { output: UsageSnapshot }
    /** 掃描有變動的紀錄檔，完成後回答最新結果。 */
    'usage.scan': { output: UsageSnapshot }
  }
  interface PluginPanelEvents {
    'scan.progress': { done: number; total: number }
  }
}
