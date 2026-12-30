import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { Readable } from 'node:stream'
import * as zlib from 'node:zlib'
import type { AgentKind } from './protocol'
import { agy } from './sources/agy'
import { claude } from './sources/claude'
import { codex } from './sources/codex'
import type { FileRecord, FileRef, Json, Source } from './sources/source'

export const SOURCES: readonly Source[] = [claude, codex, agy]

/** `offset` 是已解析到的位置，永遠落在行首。 */
export type CachedFile = {
  agent: AgentKind
  size: number
  mtimeMs: number
  offset: number
  record: FileRecord
}
/** 以檔案路徑為鍵。 */
export type ScanCache = Map<string, CachedFile>
export type ScanResult = { changed: boolean; failedFiles: number }

/** 找出含有任一 needle 的整行，依檔案順序解析。 */
function readLines(block: Buffer, needles: readonly Buffer[], onLine: (line: Json) => void): void {
  const starts = new Set<number>()
  for (const needle of needles) {
    let found = block.indexOf(needle)
    while (found !== -1) {
      starts.add(block.lastIndexOf(10, found) + 1)
      const end = block.indexOf(10, found)
      found = end === -1 ? -1 : block.indexOf(needle, end)
    }
  }
  for (const start of [...starts].sort((a, b) => a - b)) {
    const end = block.indexOf(10, start)
    let line: Json
    try {
      line = JSON.parse(block.toString('utf8', start, end === -1 ? block.length : end))
    } catch {
      continue
    }
    if (line && typeof line === 'object') onLine(line)
  }
}

function open(path: string, start: number): Readable {
  const file = createReadStream(path, { start, highWaterMark: 1 << 20 })
  if (!path.endsWith('.zst')) return file
  // Node 22.15 起才有 zstd；較舊時丟錯，由呼叫端計入讀取失敗。
  if (!zlib.createZstdDecompress) throw new Error('此版本的 Node 不支援 zstd')
  const unpacked = zlib.createZstdDecompress()
  file.on('error', (error) => unpacked.destroy(error))
  return file.pipe(unpacked)
}

export async function scanFile(
  source: Source,
  ref: FileRef,
  known: CachedFile | undefined
): Promise<CachedFile> {
  const { size, mtimeMs } = await stat(ref.path)
  if (known && known.size === size && known.mtimeMs === mtimeMs) return known

  // 紀錄檔只會往後加；變短或壓縮檔就整個重讀。
  const resume = known && size >= known.offset && !ref.path.endsWith('.zst') ? known : undefined
  const record: FileRecord = resume
    ? structuredClone(resume.record)
    : { sessionId: ref.sessionId, events: [] }
  const needles = source.needles.map((needle) => Buffer.from(needle))
  let offset = resume?.offset ?? 0
  let pending: Buffer[] = []

  for await (const chunk of open(ref.path, offset) as AsyncIterable<Buffer>) {
    const end = chunk.lastIndexOf(10) + 1
    if (end === 0) {
      pending.push(chunk)
      continue
    }
    const block = Buffer.concat([...pending, chunk.subarray(0, end)])
    readLines(block, needles, (line) => source.read(line, record))
    offset += block.length
    pending = [chunk.subarray(end)]
  }
  return { agent: source.agent, size, mtimeMs, offset, record }
}

/** 更新 `cache`。單一檔案失敗不影響其他檔案，保留它上次的結果。 */
export async function scanAll(
  cache: ScanCache,
  onProgress: (done: number, total: number) => void = () => {},
  sources: readonly Source[] = SOURCES
): Promise<ScanResult> {
  const files = (
    await Promise.all(
      sources.map(async (source) => (await source.list()).map((ref) => ({ source, ref })))
    )
  ).flat()
  let changed = false
  let failedFiles = 0

  const present = new Set(files.map(({ ref }) => ref.path))
  for (const path of cache.keys()) {
    if (!present.has(path)) changed = cache.delete(path)
  }

  let done = 0
  for (const { source, ref } of files) {
    const known = cache.get(ref.path)
    try {
      const next = await scanFile(source, ref, known)
      if (next !== known) {
        cache.set(ref.path, next)
        changed = true
      }
    } catch (error) {
      // agy 的資料夾不一定有紀錄檔；檔案也可能在列出後被移走。
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failedFiles++
    }
    if (++done % 25 === 0 || done === files.length) onProgress(done, files.length)
  }
  return { changed, failedFiles }
}
