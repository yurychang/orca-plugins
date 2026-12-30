import type { AgentKind, SessionUsage, SkillStat, SkillUse } from './protocol'
import type { ScanCache } from './scan'
import type { SkillEvent } from './sources/source'

export type Titles = ReadonlyMap<AgentKind, ReadonlyMap<string, string>>

type Session = {
  agent: AgentKind
  sessionId: string
  title?: string
  cwd?: string
  events: Map<string, SkillEvent>
}

export const sessionKey = (agent: string, sessionId: string) => `${agent}:${sessionId}`

function usesOf(events: Iterable<SkillEvent>): SkillUse[] {
  const uses = new Map<string, SkillUse>()
  for (const { skill, trigger, at } of events) {
    const key = `${trigger}:${skill}`
    const use = uses.get(key)
    if (use) {
      use.count++
      use.lastAt = Math.max(use.lastAt, at)
    } else {
      uses.set(key, { skill, trigger, count: 1, lastAt: at })
    }
  }
  return [...uses.values()].sort((a, b) => b.lastAt - a.lastAt)
}

/** 所有 session，最近用過 skill 的在前。同一 session 的多個檔案 (subagent) 會合併。 */
export function summarizeSessions(cache: ScanCache, titles: Titles): SessionUsage[] {
  const sessions = new Map<string, Session>()
  for (const { agent, record } of cache.values()) {
    if (record.ignored) continue
    const key = sessionKey(agent, record.sessionId)
    let session = sessions.get(key)
    if (!session) {
      session = { agent, sessionId: record.sessionId, events: new Map() }
      sessions.set(key, session)
    }
    session.title ??= record.title
    session.cwd ??= record.cwd
    for (const event of record.events) session.events.set(event.id, event)
  }
  return [...sessions.values()]
    .map(({ agent, sessionId, title, cwd, events }) => {
      const uses = usesOf(events.values())
      return {
        agent,
        sessionId,
        title: titles.get(agent)?.get(sessionId) ?? title ?? null,
        project: cwd?.split(/[\\/]/).filter(Boolean).at(-1) ?? null,
        lastAt: uses[0]?.lastAt ?? 0,
        uses
      }
    })
    .sort((a, b) => b.lastAt - a.lastAt)
}

/** 跨 session 統計。複製到多個 session 的同一次使用只算一次。 */
export function summarizeSkills(cache: ScanCache): SkillStat[] {
  // fork 複製的紀錄帶的是複製當下的時間，最早的那筆才是實際使用時間。
  const firstAt = new Map<string, number>()
  for (const { agent, record } of cache.values()) {
    if (record.ignored) continue
    for (const { id, at } of record.events) {
      const key = `${agent}:${id}`
      firstAt.set(key, Math.min(firstAt.get(key) ?? Infinity, at))
    }
  }
  const seen = new Set<string>()
  const stats = new Map<string, SkillStat & { sessionKeys: Set<string> }>()
  for (const { agent, record } of cache.values()) {
    if (record.ignored) continue
    for (const { id, skill, trigger } of record.events) {
      let stat = stats.get(skill)
      if (!stat) {
        stat = {
          skill,
          confirmed: 0,
          inferred: 0,
          sessions: 0,
          agents: [],
          lastAt: 0,
          sessionKeys: new Set()
        }
        stats.set(skill, stat)
      }
      stat.sessionKeys.add(sessionKey(agent, record.sessionId))
      if (!stat.agents.includes(agent)) stat.agents.push(agent)
      const eventKey = `${agent}:${id}`
      stat.lastAt = Math.max(stat.lastAt, firstAt.get(eventKey)!)
      if (seen.has(eventKey)) continue
      seen.add(eventKey)
      if (trigger === 'inferred') stat.inferred++
      else stat.confirmed++
    }
  }
  return [...stats.values()].map(({ sessionKeys, ...stat }) => ({
    ...stat,
    sessions: sessionKeys.size
  }))
}
