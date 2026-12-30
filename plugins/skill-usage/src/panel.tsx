import {
  atom,
  type Atom,
  Badge,
  Callout,
  Collapsible,
  EmptyState,
  Grid,
  Heading,
  IconButton,
  Input,
  on,
  plugin,
  Progress,
  read,
  RelativeTime,
  Row,
  Select,
  set,
  Skeleton,
  Stack,
  Switch,
  Tab,
  Table,
  Tabs,
  Text,
  Button,
  update,
  type PanelContext,
  type TableSort
} from 'orca'
import type { AgentKind, SessionUsage, SkillUse, Trigger, UsageSnapshot } from './protocol'
import { filterSessions, filterStats, skillLabel, titleOf, type SessionSort } from './query'

const PAGE = 30
/** agent 狀態常連續變化，合併成一次更新。 */
const REFRESH_DELAY_MS = 1000

const TRIGGER_LABEL: Record<Trigger, string> = { manual: '手動', auto: 'agent', inferred: '推測' }
const AGENT_LABEL: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex', agy: 'agy' }
// Orca 稱 agy 為 antigravity。
const agentLabel = (agent: string) =>
  agent === 'antigravity' ? AGENT_LABEL.agy : (AGENT_LABEL[agent as AgentKind] ?? agent)

const AGENT_OPTIONS = [
  { value: 'all', label: '所有 agent' },
  ...Object.entries(AGENT_LABEL).map(([value, label]) => ({ value, label }))
]
const TRIGGER_OPTIONS = [
  { value: 'all', label: '所有觸發' },
  ...Object.entries(TRIGGER_LABEL).map(([value, label]) => ({ value, label }))
]
const SESSION_SORT_OPTIONS: { value: SessionSort; label: string }[] = [
  { value: 'lastAt', label: '最近使用' },
  { value: 'skills', label: 'skill 最多' },
  { value: 'title', label: '標題' }
]
const STAT_SORT_OPTIONS = [
  { value: 'confirmed', label: '次數' },
  { value: 'inferred', label: '推測次數' },
  { value: 'sessions', label: '對話數' },
  { value: 'lastAt', label: '最近使用' },
  { value: 'skill', label: '名稱' }
]

const snapshot = atom<UsageSnapshot | null>(null)
const progress = atom<{ done: number; total: number } | null>(null)
const scanning = atom(false)
const failure = atom<string | null>(null)
const shown = atom(PAGE)
const sessionQuery = atom('')
const sessionAgent = atom('all')
const sessionTrigger = atom('all')
const sessionSort = atom<SessionSort>('sessionSort', 'lastAt', { persist: 'plugin' })
const statQuery = atom('')
const statAgent = atom('all')
const hideInferred = atom('hideInferred', false, { persist: 'plugin' })
const tab = atom('tab', 'sessions', { persist: 'plugin' })
const statSort = atom<TableSort>(
  'statSort',
  { column: 'confirmed', direction: 'desc' },
  { persist: 'plugin' }
)

/** 改變條件後從第一頁看起。 */
function setFilter<T>(filter: Atom<T>, value: T): void {
  set(filter, value)
  set(shown, PAGE)
}

function filterSessionsBy(skill: string, agent: string): void {
  setFilter(sessionQuery, skill)
  set(sessionAgent, agent)
  set(sessionTrigger, 'all')
}

async function refresh(): Promise<void> {
  if (read(scanning)) return
  set(scanning, true)
  try {
    set(snapshot, await plugin.request('usage.scan', undefined, { timeoutMs: 120_000 }))
    set(failure, null)
  } catch (error) {
    set(failure, error instanceof Error ? error.message : String(error))
  } finally {
    set(scanning, false)
    set(progress, null)
  }
}

export function setup(ctx: PanelContext): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const refreshSoon = () => {
    clearTimeout(timer)
    // 掃描途中的變動可能沒被讀到，等這次結束再掃一次。
    timer = setTimeout(() => (read(scanning) ? refreshSoon() : void refresh()), REFRESH_DELAY_MS)
  }
  ctx.subscriptions.push(
    plugin.on('scan.progress', (value) => set(progress, value)),
    on('workspace.changed', refreshSoon),
    on('agent.status.changed', refreshSoon)
  )
  // 先顯示快取的結果，再掃描新內容。
  void plugin.request('usage.get').then(
    (known) => {
      if (read(snapshot) === null && known.sessionTotal > 0) set(snapshot, known)
    },
    () => {}
  )
  void refresh()
  return () => clearTimeout(timer)
}

function Uses({ label, uses }: { label: string; uses: readonly SkillUse[] }) {
  return (
    <Table
      label={label}
      maxHeight="none"
      columns={[
        { key: 'skill', label: 'Skill', minWidth: 'sm' },
        { key: 'trigger', label: '觸發', width: 'xs' },
        { key: 'count', label: '次數', width: 'xs', align: 'end' },
        { key: 'lastAt', label: '最後使用', width: 'sm', align: 'end', hideBelow: 'sm' }
      ]}
      rows={uses.map((use) => ({
        key: `${use.trigger}:${use.skill}`,
        cells: {
          skill: skillLabel(use.skill),
          trigger: TRIGGER_LABEL[use.trigger],
          count: use.count,
          lastAt: { type: 'relative', at: use.lastAt, format: 'short' }
        }
      }))}
    />
  )
}

function Current({ data }: { data: UsageSnapshot }) {
  return (
    <Stack gap="sm">
      <Heading level={3}>目前工作區</Heading>
      {data.current.length === 0 ? (
        <Text muted size="sm">
          這個工作區沒有執行中的 agent
        </Text>
      ) : (
        data.current.map((session) => (
          <Stack key={session.key} gap="xs">
            <Row gap="xs">
              <Badge>{agentLabel(session.agent)}</Badge>
              <Text size="sm" weight="medium" truncate>
                {titleOf(session)}
              </Text>
            </Row>
            {session.uses.length > 0 ? (
              <Uses label={`${titleOf(session)} 使用的 skill`} uses={session.uses} />
            ) : (
              <Text muted size="sm">
                {session.sessionId ? '還沒有用過 skill' : 'Orca 尚未提供 session id，無法對應紀錄'}
              </Text>
            )}
          </Stack>
        ))
      )}
    </Stack>
  )
}

function SessionItem({ session }: { session: SessionUsage }) {
  return (
    <Collapsible
      title={titleOf(session)}
      description={[
        agentLabel(session.agent),
        session.project,
        `${new Set(session.uses.map((use) => use.skill)).size} 個 skill`
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      <Stack gap="xs">
        <Text muted size="xs">
          最後使用 skill: <RelativeTime at={session.lastAt} />
        </Text>
        <Uses label={`${titleOf(session)} 使用的 skill`} uses={session.uses} />
      </Stack>
    </Collapsible>
  )
}

function Sessions({ data }: { data: UsageSnapshot }) {
  const query = read(sessionQuery)
  const agent = read(sessionAgent)
  const trigger = read(sessionTrigger)
  const sort = read(sessionSort)
  const filtering = query.trim() !== '' || agent !== 'all' || trigger !== 'all'
  const matches = filterSessions(data.sessions, { query, agent, trigger, sort })
  const visible = matches.slice(0, read(shown))
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Input
          label="搜尋 session"
          labelHidden
          type="search"
          placeholder="搜尋 skill、標題或專案"
          value={query}
          onChange={(value) => setFilter(sessionQuery, value)}
        />
        <Grid columns={2} gap="xs">
          <Select
            label="Agent"
            labelHidden
            value={agent}
            options={AGENT_OPTIONS}
            onChange={(value) => setFilter(sessionAgent, value)}
          />
          <Select
            label="觸發方式"
            labelHidden
            value={trigger}
            options={TRIGGER_OPTIONS}
            onChange={(value) => setFilter(sessionTrigger, value)}
          />
        </Grid>
      </Stack>
      {/* 篩選時只留結果，不必捲過目前工作區。 */}
      {!filtering && <Current data={data} />}
      <Stack gap="sm">
        <Row justify="between">
          <Heading level={3}>{filtering ? `符合的 session (${matches.length})` : '歷史 session'}</Heading>
          {filtering && (
            <Button variant="ghost" size="xs" onPress={() => filterSessionsBy('', 'all')}>
              清除篩選
            </Button>
          )}
        </Row>
        <Select
          label="排序"
          value={sort}
          options={SESSION_SORT_OPTIONS}
          onChange={(value) => setFilter(sessionSort, value as SessionSort)}
        />
        {visible.length === 0 && (
          <EmptyState icon="search" title="沒有符合的 session" description="換個關鍵字或篩選條件試試" />
        )}
        {visible.map((session) => (
          <SessionItem key={`${session.agent}:${session.sessionId}`} session={session} />
        ))}
        {matches.length > visible.length && (
          <Button variant="outline" onPress={() => update(shown, (count) => count + PAGE)}>
            顯示更多 (還有 {matches.length - visible.length} 個)
          </Button>
        )}
        {data.sessionTotal > data.sessions.length && (
          <Text muted size="xs">
            共 {data.sessionTotal} 個 session，這裡只列最近 {data.sessions.length} 個。統計包含全部。
          </Text>
        )}
      </Stack>
    </Stack>
  )
}

function Stats({ data }: { data: UsageSnapshot }) {
  const query = read(statQuery)
  const agent = read(statAgent)
  const sort = read(statSort)
  const rows = filterStats(data.stats, { query, agent, confirmedOnly: read(hideInferred), sort })
  // 面板窄時只留一欄次要資訊，但排序依據一定要看得到。
  const secondary = sort.column === 'skill' || sort.column === 'confirmed' ? 'inferred' : sort.column
  const hideBelow = (key: string) => (key === secondary ? {} : { hideBelow: 'sm' as const })
  return (
    <Stack gap="sm">
      <Stack gap="xs">
        <Input
          label="搜尋 skill"
          labelHidden
          type="search"
          placeholder="搜尋 skill"
          value={query}
          onChange={(value) => set(statQuery, value)}
        />
        <Grid columns={2} gap="xs">
          <Select
            label="Agent"
            value={agent}
            options={AGENT_OPTIONS}
            onChange={(value) => set(statAgent, value)}
          />
          <Select
            label="排序"
            value={sort.column}
            options={STAT_SORT_OPTIONS}
            onChange={(column) =>
              set(statSort, { column, direction: column === 'skill' ? 'asc' : 'desc' })
            }
          />
        </Grid>
        <Switch
          label="隱藏只有推測紀錄的 skill"
          checked={read(hideInferred)}
          onChange={(value) => set(hideInferred, value)}
        />
      </Stack>
      <Text muted size="xs">
        {rows.length} 個 skill，按兩下可列出用過它的 session
      </Text>
      <Table
        label="Skill 統計"
        maxHeight="none"
        emptyText="沒有符合的 skill"
        sort={sort}
        onSortChange={(next) => set(statSort, next)}
        onRowAction={({ key }) => {
          filterSessionsBy(key, agent)
          set(tab, 'sessions')
        }}
        columns={[
          { key: 'skill', label: 'Skill', minWidth: 'sm', sortable: true },
          { key: 'confirmed', label: '次數', width: 'xs', align: 'end', sortable: true },
          { key: 'inferred', label: '推測', width: 'xs', align: 'end', sortable: true, ...hideBelow('inferred') },
          { key: 'sessions', label: '對話', width: 'xs', align: 'end', sortable: true, ...hideBelow('sessions') },
          { key: 'agents', label: 'Agent', width: 'sm', hideBelow: 'md' },
          { key: 'lastAt', label: '最後使用', width: 'sm', align: 'end', sortable: true, ...hideBelow('lastAt') }
        ]}
        rows={rows.map((row) => ({
          key: row.skill,
          cells: {
            skill: skillLabel(row.skill),
            confirmed: row.confirmed,
            inferred: row.inferred,
            sessions: row.sessions,
            agents: row.agents.map(agentLabel).join(', '),
            lastAt: { type: 'relative', at: row.lastAt, format: 'short' }
          }
        }))}
      />
      <Text muted size="xs">
        「次數」有明確紀錄。「推測」是 Codex 或 agy 讀取了 SKILL.md，可能漏算或多算。
      </Text>
    </Stack>
  )
}

function Content({ data }: { data: UsageSnapshot }) {
  return (
    <Tabs label="檢視" value={read(tab)} onChange={(value) => set(tab, value)}>
      <Tab value="sessions" label="Session">
        {data.sessionTotal > 0 ? (
          <Sessions data={data} />
        ) : (
          <Stack gap="lg">
            <Current data={data} />
            <EmptyState
              icon="bar-chart-3"
              title="還沒有 skill 紀錄"
              description="在 Claude Code、Codex 或 agy 用過 skill 後會出現在這裡"
            />
          </Stack>
        )}
      </Tab>
      <Tab value="stats" label="統計">
        <Stats data={data} />
      </Tab>
    </Tabs>
  )
}

export default function Panel() {
  const data = read(snapshot)
  const busy = read(scanning)
  const step = read(progress)
  const error = read(failure)
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading level={2}>Skill 使用紀錄</Heading>
        <IconButton
          icon="refresh"
          label="重新整理"
          variant="ghost"
          size="sm"
          disabled={busy}
          onPress={refresh}
        />
      </Row>
      {error !== null && (
        <Callout tone="danger" title="無法更新紀錄">
          {error}
        </Callout>
      )}
      {data !== null && data.failedFiles > 0 && (
        <Callout tone="warning">有 {data.failedFiles} 個紀錄檔讀取失敗，結果可能不完整</Callout>
      )}
      {data !== null ? (
        <Content data={data} />
      ) : (
        error === null && (
          <Stack gap="sm">
            <Text muted size="sm">
              正在讀取紀錄檔
            </Text>
            {step ? (
              <Progress label="掃描進度" labelHidden value={(step.done / step.total) * 100} />
            ) : (
              <Skeleton lines={4} label="載入中" />
            )}
          </Stack>
        )
      )}
    </Stack>
  )
}
