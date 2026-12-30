import type { OrcaWorkerApi } from 'orca/worker'
import { loadCache, saveCache } from './cache'
import type { CurrentSession, SessionUsage, UsageSnapshot } from './protocol'
import { scanAll, SOURCES, type ScanCache } from './scan'
import { summarizeSessions, summarizeSkills, type Titles } from './summarize'

/** 一次最多送給面板的歷史 session 數，避免訊息過大。 */
const MAX_SESSIONS = 300

export default function activate(orca: OrcaWorkerApi): void {
  let loading: Promise<ScanCache> | undefined
  let scanning: Promise<void> | undefined
  let titles: Titles = new Map()
  let failedFiles = 0

  const cached = () =>
    (loading ??= loadCache(orca.storage).catch((error) => {
      orca.log(`讀取快取失敗，將重新掃描: ${error}`)
      return new Map()
    }))

  async function scan(): Promise<void> {
    const cache = await cached()
    const started = Date.now()
    const result = await scanAll(cache, (done, total) =>
      orca.panels.post('scan.progress', { done, total })
    )
    failedFiles = result.failedFiles
    titles = new Map(
      await Promise.all(
        SOURCES.map(async (source) => [source.agent, (await source.titles?.()) ?? new Map()] as const)
      )
    )
    if (!result.changed) return
    // agent 工作時每幾秒就會增量掃描一次，只記錄值得看的。
    const elapsed = Date.now() - started
    if (elapsed > 500 || failedFiles > 0) {
      orca.log(`掃描完成: ${cache.size} 個檔案，${elapsed} ms，失敗 ${failedFiles}`)
    }
    // 快取只影響下次速度，存不進去不該讓這次的結果消失。
    await saveCache(orca.storage, cache).catch((error) => orca.log(`儲存快取失敗: ${error}`))
  }

  async function currentSessions(sessions: readonly SessionUsage[]): Promise<CurrentSession[]> {
    const { agents } = await orca.host.call('agents.list')
    return agents.map((agent, index) => {
      const sessionId = agent.sessionId ?? null
      const usage = sessions.find((session) => session.sessionId === sessionId)
      return {
        key: sessionId ?? agent.terminalId ?? String(index),
        agent: agent.agent ?? usage?.agent ?? 'agent',
        title: usage?.title ?? agent.title,
        sessionId,
        uses: usage?.uses ?? []
      }
    })
  }

  async function snapshot(): Promise<UsageSnapshot> {
    const cache = await cached()
    const all = summarizeSessions(cache, titles)
    const sessions = all.filter((session) => session.uses.length > 0)
    return {
      current: await currentSessions(all).catch((error) => {
        orca.log(`無法取得目前工作區的 agent: ${error}`)
        return []
      }),
      sessions: sessions.slice(0, MAX_SESSIONS),
      sessionTotal: sessions.length,
      stats: summarizeSkills(cache),
      failedFiles
    }
  }

  orca.panels.handle('usage.get', snapshot)
  orca.panels.handle('usage.scan', async () => {
    // 多個面板同時要求時共用同一次掃描。
    await (scanning ??= scan().finally(() => (scanning = undefined)))
    return snapshot()
  })
}
