import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import * as zlib from 'node:zlib'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { SkillUse } from './protocol'
import { scanAll, type ScanCache } from './scan'
import { skillsReadIn } from './sources/source'
import { summarizeSessions, summarizeSkills } from './summarize'

const CODEX_ID = '01a2ac5c-f588-7270-a5ac-582536f5d9e7'
const AT = '2026-12-25T08:00:00.000Z'
const saved = { ...process.env }
let home = ''

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'skill-usage-'))
  process.env.USERPROFILE = process.env.HOME = home
  process.env.APPDATA = join(home, 'AppData')
})
afterEach(() => {
  for (const key of ['USERPROFILE', 'HOME', 'APPDATA']) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  rmSync(home, { recursive: true, force: true })
})

const lines = (...entries: unknown[]) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')
function write(path: string, content: string | Uint8Array): string {
  const full = join(home, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
  return full
}
async function sessions(cache: ScanCache = new Map()) {
  const result = await scanAll(cache)
  assert.equal(result.failedFiles, 0)
  return summarizeSessions(cache, new Map()).filter((session) => session.uses.length > 0)
}
const brief = (uses: SkillUse[]) => uses.map((use) => `${use.trigger} ${use.skill} ${use.count}`).sort()

const claudeCall = (id: string, skill: string) => ({
  type: 'assistant',
  timestamp: AT,
  cwd: 'D:\\projects\\demo',
  message: { content: [{ type: 'tool_use', name: 'Skill', id, input: { skill } }] }
})
const claudeUser = (promptId: string, content: string) => ({
  type: 'user',
  promptId,
  timestamp: AT,
  message: { role: 'user', content }
})

test('Claude: 分辨手動與 agent 呼叫，忽略內建指令與相似文字', async () => {
  write(
    '.claude/projects/demo/s1.jsonl',
    lines(
      claudeUser('p1', '<command-message>grill</command-message>\n<command-name>/grill</command-name>'),
      claudeUser('p2', '<command-name>/compact</command-name>\n<command-message>compact</command-message>'),
      claudeUser('p3', '請解釋 <command-message>x</command-message><command-name>/x</command-name>'),
      claudeCall('t1', 'tdd'),
      claudeCall('t1', 'tdd'),
      claudeCall('t2', 'tdd'),
      { type: 'api-request-shape', shape: { tools: [{ name: 'Skill' }] } },
      { type: 'ai-title', aiTitle: '示範標題' }
    )
  )
  const [session] = await sessions()
  assert.equal(session!.title, '示範標題')
  assert.equal(session!.project, 'demo')
  assert.deepEqual(brief(session!.uses), ['auto tdd 2', 'manual grill 1'])
})

test('Claude: subagent 的使用歸到父 session', async () => {
  write('.claude/projects/demo/s1.jsonl', lines(claudeCall('t1', 'tdd')))
  write('.claude/projects/demo/s1/subagents/agent-a.jsonl', lines(claudeCall('t2', 'review')))
  const all = await sessions()
  assert.equal(all.length, 1)
  assert.deepEqual(brief(all[0]!.uses), ['auto review 1', 'auto tdd 1'])
})

const codexLine = (type: string, payload: unknown) => ({ timestamp: AT, type, payload })
const codexRead = (skill: string, turn?: string) =>
  codexLine('response_item', {
    type: 'custom_tool_call',
    name: 'exec',
    input: `Get-Content C:\\\\Users\\\\me\\\\.agents\\\\skills\\\\${skill}\\\\SKILL.md`,
    ...(turn && { internal_chat_message_metadata_passthrough: { turn_id: turn } })
  })
const codexLog = (source: unknown = 'vscode') =>
  lines(
    codexLine('session_meta', { id: CODEX_ID, session_id: CODEX_ID, cwd: 'D:\\projects\\igo', source }),
    codexLine('turn_context', { turn_id: 'a' }),
    codexLine('response_item', {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: '<skill>\n<name>grill</name>\n內容 SKILL.md' }]
    }),
    codexRead('grill'),
    codexRead('tdd'),
    codexRead('tdd'),
    codexRead('tdd', 'b'),
    codexLine('response_item', { type: 'custom_tool_call', name: 'exec', input: '*** Begin Patch\n.agents/skills/mine/SKILL.md' }),
    codexLine('response_item', { type: 'custom_tool_call_output', output: '.agents/skills/other/SKILL.md' })
  )

test('Codex: 同一回合只算一次，手動優先，忽略修改與輸出', async () => {
  write(`.codex/sessions/2026/12/25/rollout-x-${CODEX_ID}.jsonl`, codexLog())
  const [session] = await sessions()
  assert.equal(session!.project, 'igo')
  assert.deepEqual(brief(session!.uses), ['inferred tdd 2', 'manual grill 1'])
})

test('Codex: 讀取 zst 壓縮紀錄，忽略自動審查', async () => {
  const packed = zlib.zstdCompressSync(Buffer.from(codexLog()))
  write(`.codex/archived_sessions/rollout-x-${CODEX_ID}.jsonl.zst`, packed)
  write(
    `.codex/sessions/rollout-x-${CODEX_ID.replace('01a2', '01a3')}.jsonl`,
    codexLog({ subagent: { other: 'guardian' } })
  )
  const all = await sessions()
  assert.equal(all.length, 1)
  assert.equal(all[0]!.uses.length, 2)
})

test('Codex: fork 檔案以第一個 session_meta 為準', async () => {
  const forkId = CODEX_ID.replace('01a2', '01a4')
  const own = lines(codexLine('session_meta', { id: forkId, session_id: forkId, source: 'vscode' }))
  write(`.codex/sessions/rollout-x-${CODEX_ID}.jsonl`, codexLog())
  write(
    `.codex/sessions/rollout-x-${forkId}.jsonl`,
    own + codexLog().replaceAll(AT, '2026-12-28T08:00:00.000Z')
  )
  const cache: ScanCache = new Map()
  assert.deepEqual((await sessions(cache)).map((s) => s.sessionId).sort(), [CODEX_ID, forkId])
  const grill = summarizeSkills(cache).find((stat) => stat.skill === 'grill')!
  assert.deepEqual([grill.confirmed, grill.sessions, grill.lastAt], [1, 2, Date.parse(AT)])
})

test('agy: 兩種資料夾都讀，分辨手動與推測', async () => {
  const log = lines(
    {
      type: 'USER_INPUT',
      step_index: 0,
      created_at: AT,
      content: '/grill\n<SKILL>The user has explicitly invoked the (grill) skill. You must'
    },
    {
      type: 'PLANNER_RESPONSE',
      created_at: AT,
      tool_calls: [
        { name: 'read_file', args: { Path: 'C:\\Users\\me\\.agents\\skills\\tdd\\SKILL.md' } },
        { name: 'invoke_subagent', args: { Prompt: '讀 .agents/skills/nope/SKILL.md' } }
      ]
    }
  )
  const tail = '.system_generated/logs/transcript_full.jsonl'
  write(`.gemini/antigravity-cli/brain/one/${tail}`, log)
  write(`AppData/orca/agy-sessions/x/brain/two/${tail}`, log)
  mkdirSync(join(home, '.gemini/antigravity-cli/brain/empty'))
  const all = await sessions()
  assert.deepEqual(all.map((session) => session.sessionId).sort(), ['one', 'two'])
  assert.deepEqual(brief(all[0]!.uses), ['inferred tdd 1', 'manual grill 1'])
})

test('增量: 只接續新增內容，寫到一半的行留到下次', async () => {
  const path = write('.claude/projects/demo/s1.jsonl', lines(claudeCall('t1', 'tdd')))
  const cache: ScanCache = new Map()
  await sessions(cache)
  assert.equal((await scanAll(cache)).changed, false)

  const next = lines(claudeCall('t2', 'review'))
  appendFileSync(path, next.slice(0, 40))
  assert.deepEqual(brief((await sessions(cache))[0]!.uses), ['auto tdd 1'])
  appendFileSync(path, next.slice(40))
  assert.deepEqual(brief((await sessions(cache))[0]!.uses), ['auto review 1', 'auto tdd 1'])

  rmSync(path)
  assert.deepEqual(await sessions(cache), [])
})

test('超過讀取區塊大小的長行仍能解析', async () => {
  const long = { ...claudeCall('t1', 'tdd'), padding: 'x'.repeat(3 << 20) }
  write('.claude/projects/demo/s1.jsonl', lines(long, claudeCall('t2', 'review')))
  assert.equal((await sessions())[0]!.uses.length, 2)
})

test('統計: fork 複製的同一次使用只算一次，但兩個 session 都算有用過', async () => {
  write('.claude/projects/demo/s1.jsonl', lines(claudeCall('t1', 'tdd')))
  write('.claude/projects/demo/s2.jsonl', lines(claudeCall('t1', 'tdd'), claudeCall('t2', 'tdd')))
  const cache: ScanCache = new Map()
  await scanAll(cache)
  const [stat] = summarizeSkills(cache)
  assert.equal(stat!.confirmed, 2)
  assert.equal(stat!.sessions, 2)
})

test('skillsReadIn: 只認 agent 設定目錄，支援多檔與各種斜線', () => {
  assert.deepEqual(
    skillsReadIn('cat C:/Users/me/.agents/skills/a/SKILL.md,C:/Users/me/.agents/skills/b/SKILL.md'),
    ['a', 'b']
  )
  assert.deepEqual(skillsReadIn('.codex\\\\plugins\\\\cache\\\\x\\\\1.0\\\\skills\\\\c\\\\SKILL.md'), ['c'])
  assert.deepEqual(skillsReadIn("'C:\\Users\\me\\.codex\\skills\\.system\\d\\SKILL.md'"), ['d'])
  assert.deepEqual(skillsReadIn('D:/projects/skills/dev/SKILL.md README.md'), [])
})
