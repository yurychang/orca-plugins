// 對 plugins/ 底下每個 plugin 執行 `orca plugin <指令>`，任何一個失敗就以非 0 結束。
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const command = process.argv[2]
if (!['validate', 'test', 'check'].includes(command)) {
  console.error('用法: node scripts/each-plugin.mjs <validate|test|check>')
  process.exit(2)
}

const root = join(import.meta.dirname, '..', 'plugins')
const plugins = readdirSync(root).filter((name) => existsSync(join(root, name, 'orca-plugin.json')))
const failed = plugins.filter((name) => {
  console.log(`\n== ${name}: ${command}`)
  const { status, error } = spawnSync('orca', ['plugin', command, join(root, name)], {
    stdio: 'inherit',
    timeout: 300_000
  })
  if (error) console.error(error.message)
  return status !== 0
})
if (failed.length > 0) {
  console.error(`\n失敗: ${failed.join(', ')}`)
  process.exit(1)
}
