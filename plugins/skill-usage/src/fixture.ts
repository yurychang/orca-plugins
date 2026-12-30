// 測試與 `orca plugin check` 情境共用的假資料。
import type { UsageSnapshot } from './protocol'

const HOUR = 3_600_000
const now = Date.now()

export const EMPTY: UsageSnapshot = {
  current: [],
  sessions: [],
  sessionTotal: 0,
  stats: [],
  failedFiles: 0
}

export const FILLED: UsageSnapshot = {
  current: [
    {
      key: 's1',
      agent: 'claude',
      title: '修正登入流程',
      sessionId: 's1',
      uses: [
        { skill: 'grilling', trigger: 'auto', count: 1, lastAt: now - HOUR },
        { skill: 'grill-with-docs', trigger: 'manual', count: 1, lastAt: now - 2 * HOUR }
      ]
    },
    { key: 'x', agent: 'antigravity', title: '新對話', sessionId: null, uses: [] }
  ],
  sessions: [
    {
      agent: 'claude',
      sessionId: 's1',
      title: '修正登入流程',
      project: 'demo',
      lastAt: now - HOUR,
      uses: [{ skill: 'grilling', trigger: 'auto', count: 1, lastAt: now - HOUR }]
    },
    {
      agent: 'codex',
      sessionId: 's2',
      title: '棋譜匯入',
      project: 'igo',
      lastAt: now - 50 * HOUR,
      uses: [{ skill: 'tdd', trigger: 'inferred', count: 3, lastAt: now - 50 * HOUR }]
    }
  ],
  sessionTotal: 2,
  stats: [
    { skill: 'tdd', agent: 'agy', confirmed: 1, inferred: 1, sessions: 1, lastAt: now - 90 * HOUR },
    { skill: 'ui', agent: 'codex', confirmed: 0, inferred: 9, sessions: 4, lastAt: now - 70 * HOUR },
    { skill: 'tdd', agent: 'codex', confirmed: 0, inferred: 3, sessions: 1, lastAt: now - 50 * HOUR },
    { skill: 'x:grilling', agent: 'claude', confirmed: 3, inferred: 0, sessions: 1, lastAt: now - HOUR }
  ],
  failedFiles: 0
}
