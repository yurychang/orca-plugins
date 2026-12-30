// 面板的搜尋、篩選與排序，不含畫面。
import type { AgentKind, SessionUsage, SkillStat } from './protocol'

/** `plugin:skill` 改寫成 `skill (plugin)`，窄欄位截斷時仍看得到 skill 名稱。 */
export const skillLabel = (skill: string) => skill.replace(/^([^:]+):(.+)$/, '$2 ($1)')
export const titleOf = (session: { title: string | null; sessionId: string | null }) =>
  session.title ?? (session.sessionId ? `未命名 (${session.sessionId.slice(0, 8)})` : '未命名')

/** 每個以空白分隔的字都要出現在其中一段文字。 */
function matches(query: string, texts: readonly string[]): boolean {
  const haystack = texts.join('\n').toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => haystack.includes(word))
}

export type SessionSort = 'lastAt' | 'skills' | 'title'

export function filterSessions(
  sessions: readonly SessionUsage[],
  { query, agent, trigger, sort }: { query: string; agent: string; trigger: string; sort: SessionSort }
): SessionUsage[] {
  const skillCount = (session: SessionUsage) => new Set(session.uses.map((use) => use.skill)).size
  return sessions
    .filter((session) => {
      if (agent !== 'all' && session.agent !== agent) return false
      // 搜尋 skill 時只看符合觸發方式的使用，例如「手動 + tdd」不會列出推測的 tdd。
      const uses = session.uses.filter((use) => trigger === 'all' || use.trigger === trigger)
      const texts = [titleOf(session), session.project ?? '', ...uses.map((use) => use.skill)]
      return uses.length > 0 && matches(query, texts)
    })
    .sort((a, b) => {
      if (sort === 'title') return titleOf(a).localeCompare(titleOf(b))
      return (sort === 'skills' ? skillCount(b) - skillCount(a) : 0) || b.lastAt - a.lastAt
    })
}

export type SkillRow = Omit<SkillStat, 'agent'> & { agents: AgentKind[] }

export function filterStats(
  stats: readonly SkillStat[],
  {
    query,
    agent,
    confirmedOnly,
    sort
  }: {
    query: string
    agent: string
    confirmedOnly: boolean
    sort: { column: string; direction: 'asc' | 'desc' }
  }
): SkillRow[] {
  const rows = new Map<string, SkillRow>()
  for (const { agent: kind, ...stat } of stats) {
    if ((agent !== 'all' && kind !== agent) || !matches(query, [stat.skill])) continue
    const row = rows.get(stat.skill)
    if (!row) {
      rows.set(stat.skill, { ...stat, agents: [kind] })
      continue
    }
    row.confirmed += stat.confirmed
    row.inferred += stat.inferred
    row.sessions += stat.sessions
    row.lastAt = Math.max(row.lastAt, stat.lastAt)
    row.agents.push(kind)
  }
  const sign = sort.direction === 'asc' ? 1 : -1
  const compare = (a: SkillRow, b: SkillRow) => {
    if (sort.column === 'skill') return skillLabel(a.skill).localeCompare(skillLabel(b.skill))
    const column = sort.column as 'confirmed' | 'inferred' | 'sessions' | 'lastAt'
    return a[column] - b[column] || a.lastAt - b.lastAt
  }
  return [...rows.values()]
    .filter((row) => !confirmedOnly || row.confirmed > 0)
    .sort((a, b) => sign * compare(a, b))
}
