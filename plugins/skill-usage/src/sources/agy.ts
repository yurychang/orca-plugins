import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { addEvent, skillsReadIn, timeOf, type FileRef, type Source } from './source'

const INVOKED = /<SKILL>The user has explicitly invoked the \(([^)]+)\) skill/g
const READERS = new Set(['read_file', 'view_file', 'run_command'])

/** agy 自己的資料夾，加上 Orca 替每個 agy session 建立的資料夾。 */
async function roots(): Promise<string[]> {
  const list = [join(homedir(), '.gemini', 'antigravity-cli')]
  if (process.env.APPDATA) {
    const sessions = join(process.env.APPDATA, 'orca', 'agy-sessions')
    for (const name of await readdir(sessions).catch(() => [])) list.push(join(sessions, name))
  }
  return list
}

export const agy: Source = {
  agent: 'agy',

  async list() {
    const files: FileRef[] = []
    for (const root of await roots()) {
      for (const sessionId of await readdir(join(root, 'brain')).catch(() => [])) {
        const logs = join(root, 'brain', sessionId, '.system_generated', 'logs')
        files.push({ path: join(logs, 'transcript_full.jsonl'), sessionId })
      }
    }
    return files
  },

  needles: ['"type":"USER_INPUT"', 'SKILL.md'],

  read(line, record) {
    const at = timeOf(line.created_at)
    const id = (skill: string) => `${record.sessionId}:${record.turn ?? 0}:${skill}`
    if (line.type === 'USER_INPUT') {
      record.turn = String(line.step_index)
      for (const [, skill] of String(line.content ?? '').matchAll(INVOKED)) {
        addEvent(record, { id: id(skill!), skill: skill!, trigger: 'manual', at })
      }
      return
    }
    for (const call of Array.isArray(line.tool_calls) ? line.tool_calls : []) {
      if (!READERS.has(call?.name)) continue
      const values = Object.values(call.args ?? {}).filter((value) => typeof value === 'string')
      for (const skill of skillsReadIn(values.join('\n'))) {
        addEvent(record, { id: id(skill), skill, trigger: 'inferred', at })
      }
    }
  },

  async titles() {
    const titles = new Map<string, string>()
    for (const root of await roots()) {
      const folder = join(root, 'annotations')
      for (const name of await readdir(folder).catch(() => [])) {
        const text = await readFile(join(folder, name), 'utf8').catch(() => '')
        const title = /\btitle:\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1]
        if (title) titles.set(name.replace(/\.pbtxt$/, ''), title.replace(/\\(["'\\])/g, '$1'))
      }
    }
    return titles
  }
}
