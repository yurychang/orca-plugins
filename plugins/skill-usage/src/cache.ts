import type { StorageApi } from 'orca/host'
import type { CachedFile, ScanCache } from './scan'

// 解析規則改變時要加一，舊快取才會作廢重掃。
const VERSION = 2
// Orca 每個 storage 值上限 256 KiB (UTF-8)，因此分片存放。
const SHARD_BYTES = 200 * 1024
const shardKey = (index: number) => `cache:${index}`

export async function loadCache(storage: StorageApi): Promise<ScanCache> {
  const cache: ScanCache = new Map()
  const meta = (await storage.get('cache')) as { version: number; shards: number } | null
  if (meta?.version !== VERSION) return cache
  for (let index = 0; index < meta.shards; index++) {
    const shard = (await storage.get(shardKey(index))) as string | null
    // 分片不齊就當作沒有快取，重掃即可。
    if (shard === null) return new Map()
    for (const [path, file] of JSON.parse(shard) as [string, CachedFile][]) cache.set(path, file)
  }
  return cache
}

export async function saveCache(storage: StorageApi, cache: ScanCache): Promise<void> {
  const shards: string[] = []
  let entries: string[] = []
  let bytes = 0
  const flush = () => {
    if (entries.length > 0) shards.push(`[${entries.join(',')}]`)
    entries = []
    bytes = 0
  }
  for (const entry of cache) {
    const text = JSON.stringify(entry)
    // 分片本身會再被編碼成 JSON 字串，引號與反斜線會變長，用編碼後的長度計算。
    const size = Buffer.byteLength(JSON.stringify(text))
    if (bytes + size > SHARD_BYTES) flush()
    entries.push(text)
    bytes += size
  }
  flush()

  // 先讓舊快取失效，寫到一半中斷時不會讀到新舊混雜的內容。
  await storage.delete('cache')
  for (const [index, shard] of shards.entries()) await storage.set(shardKey(index), shard)
  for (const key of await storage.keys()) {
    if (key.startsWith('cache:') && Number(key.slice(6)) >= shards.length) await storage.delete(key)
  }
  await storage.set('cache', { version: VERSION, shards: shards.length })
}
