import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { addEvent, skillsReadIn, timeOf, type FileRef, type Source } from './source'

const SELECTED_SKILL = /^<skill>\s*<name>([^<]+)<\/name>/
const CALLS = new Set(['function_call', 'custom_tool_call', 'local_shell_call'])

const home = () => join(homedir(), '.codex')

export const codex: Source = {
  agent: 'codex',

  async list() {
    const files: FileRef[] = []
    for (const folder of ['sessions', 'archived_sessions']) {
      const root = join(home(), folder)
      for (const name of await readdir(root, { recursive: true }).catch(() => [])) {
        // 較舊的紀錄會被 Codex 壓成 .jsonl.zst。
        const id = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl(?:\.zst)?$/.exec(name)?.[1]
        if (id) files.push({ path: join(root, name), sessionId: id })
      }
    }
    return files
  },

  needles: ['"type":"session_meta"', '"type":"turn_context"', '<skill>', 'SKILL.md'],

  read(line, record) {
    const payload = line.payload
    if (!payload) return
    if (line.type === 'session_meta') {
      // fork 與 subagent 的檔案會接著複製父 session 的 session_meta，只有第一個是自己的。
      if (record.identified) return
      record.identified = true
      // subagent 的 session_id 指向父 session。
      record.sessionId = payload.session_id ?? payload.id ?? record.sessionId
      record.cwd = payload.cwd
      record.ignored = payload.source?.subagent?.other === 'guardian'
      return
    }
    if (line.type === 'turn_context') {
      record.turn = payload.turn_id ?? record.turn
      return
    }
    if (line.type !== 'response_item' || record.ignored) return

    const at = timeOf(line.timestamp)
    const turn = payload.internal_chat_message_metadata_passthrough?.turn_id ?? record.turn
    // 同一回合的同一 skill 共用 id: 重複讀取只算一次，已手動指定的也不再算推測。
    const id = (skill: string) => `${turn ?? record.sessionId}:${skill}`

    if (payload.type === 'message' && payload.role === 'user' && Array.isArray(payload.content)) {
      for (const part of payload.content) {
        const skill = SELECTED_SKILL.exec(part?.text ?? '')?.[1]
        if (skill) addEvent(record, { id: id(skill), skill, trigger: 'manual', at })
      }
    } else if (CALLS.has(payload.type) && payload.name !== 'apply_patch') {
      const command = payload.arguments ?? payload.input ?? JSON.stringify(payload.action ?? '')
      if (typeof command !== 'string' || command.includes('*** Begin Patch')) return
      for (const skill of skillsReadIn(command)) {
        addEvent(record, { id: id(skill), skill, trigger: 'inferred', at })
      }
    }
  },

  async titles() {
    const titles = new Map<string, string>()
    const index = await readFile(join(home(), 'session_index.jsonl'), 'utf8').catch(() => '')
    for (const line of index.split('\n')) {
      try {
        const entry = JSON.parse(line)
        if (entry.id && entry.thread_name) titles.set(entry.id, entry.thread_name)
      } catch {
        // 空行或寫到一半的最後一行。
      }
    }
    return titles
  }
}
