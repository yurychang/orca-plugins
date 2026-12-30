import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { addEvent, timeOf, type FileRef, type Source } from './source'

const COMMAND_NAME = /<command-name>\s*\/?([^<]+?)\s*<\/command-name>/

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((part) => (part?.type === 'text' ? String(part.text) : '')).join('\n')
}

export const claude: Source = {
  agent: 'claude',

  async list() {
    const root = join(homedir(), '.claude', 'projects')
    const names = await readdir(root, { recursive: true }).catch(() => [])
    return names.flatMap((name): FileRef[] => {
      if (!name.endsWith('.jsonl')) return []
      // <專案>/<session>.jsonl，subagent 在 <專案>/<session>/subagents/ 底下，歸到父 session。
      const sessionId = name.split(sep)[1]?.replace(/\.jsonl$/, '')
      return sessionId ? [{ path: join(root, name), sessionId }] : []
    })
  },

  needles: ['"name":"Skill"', '<command-message>', '"type":"ai-title"', '"type":"custom-title"'],

  read(line, record) {
    if (line.type === 'ai-title' || line.type === 'custom-title') {
      record.title = line.customTitle ?? line.aiTitle ?? record.title
      return
    }
    const at = timeOf(line.timestamp)
    const content = line.message?.content
    if (line.type === 'assistant' && Array.isArray(content)) {
      for (const part of content) {
        if (part?.type !== 'tool_use' || part.name !== 'Skill') continue
        addEvent(record, { id: part.id, skill: String(part.input?.skill ?? ''), trigger: 'auto', at })
        record.cwd ??= line.cwd
      }
    } else if (line.type === 'user' && !line.isMeta) {
      // skill 指令以 <command-message> 開頭；/model、/compact 等內建指令以 <command-name> 開頭。
      const text = textOf(content)
      const skill = text.startsWith('<command-message>') ? COMMAND_NAME.exec(text)?.[1] : undefined
      if (!skill) return
      addEvent(record, { id: `${line.promptId ?? line.uuid}:${skill}`, skill, trigger: 'manual', at })
      record.cwd ??= line.cwd
    }
  }
}
