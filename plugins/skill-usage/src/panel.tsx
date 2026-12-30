import {
  atom,
  Badge,
  Callout,
  Collapsible,
  EmptyState,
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
  Tab,
  Table,
  Tabs,
  Text,
  Button,
  update,
  type PanelContext,
  type TableSort
} from 'orca'
import type { AgentKind, SkillStat, SkillUse, Trigger, UsageSnapshot } from './protocol'

const PAGE = 30
/** agent 狀態常連續變化，合併成一次更新。 */
const REFRESH_DELAY_MS = 1000

const TRIGGER_LABEL: Record<Trigger, string> = { manual: '手動', auto: 'agent', inferred: '推測' }
const AGENT_LABEL: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex', agy: 'agy' }
// Orca 稱 agy 為 antigravity。
const agentLabel = (agent: string) =>
  agent === 'antigravity' ? AGENT_LABEL.agy : (AGENT_LABEL[agent as AgentKind] ?? agent)

/** `plugin:skill` 改寫成 `skill (plugin)`，窄欄位截斷時仍看得到 skill 名稱。 */
const skillLabel = (skill: string) => skill.replace(/^([^:]+):(.+)$/, '$2 ($1)')
const titleOf = (session: { title: string | null; sessionId: string | null }) =>
  session.title ?? (session.sessionId ? `未命名 (${session.sessionId.slice(0, 8)})` : '未命名')

const snapshot = atom<UsageSnapshot | null>(null)
const progress = atom<{ done: number; total: number } | null>(null)
const scanning = atom(false)
const failure = atom<string | null>(null)
const query = atom('')
const agentFilter = atom('all')
const shown = atom(PAGE)
const tab = atom('tab', 'sessions', { persist: 'plugin' })
const sort = atom<TableSort>({ column: 'confirmed', direction: 'desc' })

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

function History({ data }: { data: UsageSnapshot }) {
  const text = read(query).trim().toLowerCase()
  const agent = read(agentFilter)
  const matches = data.sessions.filter(
    (session) =>
      (agent === 'all' || session.agent === agent) &&
      (text === '' ||
        [titleOf(session), session.project ?? '', ...session.uses.map((use) => use.skill)].some(
          (value) => value.toLowerCase().includes(text)
        ))
  )
  const visible = matches.slice(0, read(shown))
  return (
    <Stack gap="sm">
      <Heading level={3}>歷史 session</Heading>
      <Input
        label="搜尋"
        labelHidden
        type="search"
        placeholder="搜尋 skill、標題或專案"
        onChange={(value) => {
          set(query, value)
          set(shown, PAGE)
        }}
      />
      <Select
        label="Agent"
        labelHidden
        value={agent}
        options={[
          { value: 'all', label: '所有 agent' },
          ...Object.entries(AGENT_LABEL).map(([value, label]) => ({ value, label }))
        ]}
        onChange={(value) => {
          set(agentFilter, value)
          set(shown, PAGE)
        }}
      />
      {visible.length === 0 && (
        <EmptyState icon="search" title="沒有符合的 session" description="換個關鍵字或 agent 試試" />
      )}
      {visible.map((session) => (
        <Collapsible
          key={`${session.agent}:${session.sessionId}`}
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
  )
}

function compareStats(a: SkillStat, b: SkillStat, column: string): number {
  if (column === 'skill') return skillLabel(a.skill).localeCompare(skillLabel(b.skill))
  const key = column as 'confirmed' | 'inferred' | 'sessions' | 'lastAt'
  return a[key] - b[key] || a.lastAt - b.lastAt
}

function Stats({ data }: { data: UsageSnapshot }) {
  const { column, direction } = read(sort)
  const sign = direction === 'asc' ? 1 : -1
  const rows = [...data.stats].sort((a, b) => sign * compareStats(a, b, column))
  return (
    <Stack gap="sm">
      <Table
        label="Skill 統計"
        maxHeight="none"
        sort={read(sort)}
        onSortChange={(next) => set(sort, next)}
        columns={[
          { key: 'skill', label: 'Skill', minWidth: 'sm', sortable: true },
          { key: 'confirmed', label: '次數', width: 'xs', align: 'end', sortable: true },
          { key: 'inferred', label: '推測', width: 'xs', align: 'end', sortable: true },
          { key: 'sessions', label: '對話', width: 'xs', align: 'end', sortable: true, hideBelow: 'sm' },
          { key: 'agents', label: 'Agent', width: 'sm', hideBelow: 'md' },
          { key: 'lastAt', label: '最後使用', width: 'sm', align: 'end', sortable: true, hideBelow: 'sm' }
        ]}
        rows={rows.map((stat) => ({
          key: stat.skill,
          cells: {
            skill: skillLabel(stat.skill),
            confirmed: stat.confirmed,
            inferred: stat.inferred,
            sessions: stat.sessions,
            agents: stat.agents.map(agentLabel).join(', '),
            lastAt: { type: 'relative', at: stat.lastAt, format: 'short' }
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
        <Stack gap="lg">
          <Current data={data} />
          {data.sessionTotal > 0 ? (
            <History data={data} />
          ) : (
            <EmptyState
              icon="bar-chart-3"
              title="還沒有 skill 紀錄"
              description="在 Claude Code、Codex 或 agy 用過 skill 後會出現在這裡"
            />
          )}
        </Stack>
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
