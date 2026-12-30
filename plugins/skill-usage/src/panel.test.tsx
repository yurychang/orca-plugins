import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import { EMPTY, FILLED } from './fixture'
import * as panel from './panel'
import type { UsageSnapshot } from './protocol'

const hostWith = (scan: UsageSnapshot | (() => UsageSnapshot)) =>
  mockHost({ requests: { 'usage.get': EMPTY, 'usage.scan': scan } })

test('顯示目前與歷史 session，可搜尋與篩選', async () => {
  const view = await mount(panel, { host: hostWith(FILLED) })
  assert.ok(view.find({ text: /Orca 尚未提供 session id/ }))
  assert.equal(view.findAll({ type: 'Collapsible' }).length, 2)

  await view.type({ label: '搜尋' }, 'TDD')
  assert.deepEqual(view.findAll({ type: 'Collapsible' }).map((item) => item.label), ['棋譜匯入'])
  await view.select({ label: 'Agent' }, 'claude')
  assert.ok(view.find({ label: '沒有符合的 session' }))
  assert.deepEqual([view.errors, view.warnings, view.refusals], [[], [], []])
  await view.unmount()
})

test('統計預設依次數排序，可改依推測排序', async () => {
  const view = await mount(panel, { host: hostWith(FILLED) })
  await view.select({ label: '檢視' }, 'stats')
  assert.deepEqual(view.rowsOf({ label: 'Skill 統計' }), ['grilling', 'tdd'])
  await view.sort({ label: 'Skill 統計' }, 'inferred')
  await view.sort({ label: 'Skill 統計' }, 'inferred')
  assert.deepEqual(view.rowsOf({ label: 'Skill 統計' }), ['tdd', 'grilling'])
  await view.unmount()
})

test('掃描失敗時顯示原因，重新整理後恢復', async () => {
  let broken = true
  const view = await mount(panel, {
    host: hostWith(() => {
      if (broken) throw hostError('unavailable', '壞了')
      return FILLED
    })
  })
  assert.ok(view.find({ text: /壞了/ }))
  broken = false
  await view.press({ label: '重新整理' })
  assert.equal(view.find({ text: /壞了/ }), null)
  assert.equal(view.findAll({ type: 'Collapsible' }).length, 2)
  await view.unmount()
})
