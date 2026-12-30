import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { loadCache, saveCache } from './cache'
import type { ScanCache } from './scan'
import * as main from './worker'

test('掃描後回答目前與歷史 session，重啟後直接用快取', async () => {
  const saved = { ...process.env }
  const home = mkdtempSync(join(tmpdir(), 'skill-usage-'))
  process.env.USERPROFILE = process.env.HOME = home
  process.env.APPDATA = join(home, 'AppData')
  try {
    const folder = join(home, '.claude/projects/demo')
    mkdirSync(folder, { recursive: true })
    const call = { type: 'tool_use', name: 'Skill', id: 't1', input: { skill: 'tdd' } }
    writeFileSync(
      join(folder, 's1.jsonl'),
      `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-25T08:00:00Z', message: { content: [call] } })}\n`
    )
    const agent = { terminalId: 't', title: '終端機', agent: 'claude', state: 'working', stateStartedAt: 1 }
    const host = mockHost({
      results: {
        'agents.list': {
          agents: [
            { ...agent, sessionId: 's1' },
            { ...agent, terminalId: 'u', sessionId: null }
          ]
        }
      }
    })
    const worker = await mountWorker(main, { host })
    assert.equal((await worker.request('usage.get')).sessionTotal, 0)
    const scanned = await worker.request('usage.scan')
    assert.equal(scanned.sessionTotal, 1)
    assert.equal(scanned.stats[0]!.confirmed, 1)
    assert.deepEqual(scanned.current.map((session) => session.uses.length), [1, 0])
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()

    const restarted = await mountWorker(main, { host })
    assert.equal((await restarted.request('usage.get')).sessionTotal, 1)
    await restarted.deactivate()
  } finally {
    for (const key of ['USERPROFILE', 'HOME', 'APPDATA']) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
    rmSync(home, { recursive: true, force: true })
  }
})

test('快取分片不超過 storage 單值上限，縮小後會清掉多餘分片', async () => {
  const data = new Map<string, unknown>()
  const storage = {
    get: async (key: string) => (data.get(key) ?? null) as never,
    set: async (key: string, value: unknown) => {
      assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 262_144)
      data.set(key, value)
    },
    delete: async (key: string) => void data.delete(key),
    keys: async () => [...data.keys()],
    onDidChange: () => ({ dispose() {} })
  }
  const cache: ScanCache = new Map()
  for (let index = 0; index < 3000; index++) {
    cache.set(`C:\\Users\\測試\\${index}.jsonl`, {
      agent: 'claude',
      size: 1,
      mtimeMs: 1,
      offset: 1,
      record: { sessionId: `s${index}`, events: [{ id: 'e', skill: '技能', trigger: 'auto', at: 1 }] }
    })
  }
  await saveCache(storage, cache)
  assert.ok(data.size > 2)
  assert.deepEqual([...(await loadCache(storage))], [...cache])

  await saveCache(storage, new Map([...cache].slice(0, 1)))
  assert.deepEqual([...data.keys()].sort(), ['cache', 'cache:0'])
})
