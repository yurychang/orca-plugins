import { assert, hostError, mockHost, mount, test, type TestPanel } from 'orca/testing'
import { EMPTY, FILLED } from './fixture'
import * as panel from './panel'
import type { UsageSnapshot } from './protocol'

const hostWith = (scan: UsageSnapshot | (() => UsageSnapshot)) =>
  mockHost({ requests: { 'usage.get': EMPTY, 'usage.scan': scan } })

const titles = (view: TestPanel) => view.findAll({ type: 'Collapsible' }).map((item) => item.label)
const STATS = { label: 'Skill 統計' }

test('Session: 搜尋、agent、觸發方式可組合，篩選時收起目前工作區', async () => {
  const view = await mount(panel, { host: hostWith(FILLED) })
  assert.ok(view.find({ text: /Orca 尚未提供 session id/ }))
  assert.deepEqual(titles(view), ['修正登入流程', '棋譜匯入'])

  await view.type({ label: '搜尋 session' }, 'TDD igo')
  assert.deepEqual(titles(view), ['棋譜匯入'])
  assert.equal(view.find({ text: '目前工作區' }), null)
  await view.select({ label: '觸發方式' }, 'manual')
  assert.ok(view.find({ label: '沒有符合的 session' }))

  await view.press({ text: '清除篩選' })
  assert.equal(titles(view).length, 2)
  assert.ok(view.find({ text: '目前工作區' }))
  await view.select({ label: 'Agent' }, 'codex')
  assert.deepEqual(titles(view), ['棋譜匯入'])
  assert.deepEqual([view.errors, view.warnings, view.refusals], [[], [], []])
  await view.unmount()
})

test('Session: 可依標題排序', async () => {
  const view = await mount(panel, { host: hostWith(FILLED) })
  await view.select({ label: '排序' }, 'title')
  assert.deepEqual(titles(view), ['修正登入流程', '棋譜匯入'].sort((a, b) => a.localeCompare(b)))
  await view.unmount()
})

test('統計: 合併 agent，可搜尋、篩選、排序', async () => {
  const view = await mount(panel, { host: hostWith(FILLED) })
  await view.select({ label: '檢視' }, 'stats')
  assert.deepEqual(view.rowsOf(STATS), ['x:grilling', 'tdd', 'ui'])
  await view.select({ label: '排序' }, 'inferred')
  assert.deepEqual(view.rowsOf(STATS), ['ui', 'tdd', 'x:grilling'])
  await view.select({ label: '排序' }, 'skill')
  assert.deepEqual(view.rowsOf(STATS), ['x:grilling', 'tdd', 'ui'])
  await view.toggle({ label: '隱藏只有推測紀錄的 skill' })
  assert.deepEqual(view.rowsOf(STATS), ['x:grilling', 'tdd'])
  await view.select({ label: 'Agent' }, 'codex')
  assert.deepEqual(view.rowsOf(STATS), [])
  await view.toggle({ label: '隱藏只有推測紀錄的 skill' })
  await view.type({ label: '搜尋 skill' }, 'td')
  assert.deepEqual(view.rowsOf(STATS), ['tdd'])
  assert.deepEqual([view.errors, view.warnings, view.refusals], [[], [], []])
  await view.unmount()
})

test('統計: 窄面板一定看得到排序依據的欄位', async () => {
  const view = await mount(panel, { host: hostWith(FILLED) })
  await view.select({ label: '檢視' }, 'stats')
  assert.deepEqual(view.columnsOf(STATS, { width: 280 }), ['skill', 'confirmed', 'inferred'])
  await view.select({ label: '排序' }, 'lastAt')
  assert.deepEqual(view.columnsOf(STATS, { width: 280 }), ['skill', 'confirmed', 'lastAt'])
  await view.unmount()
})

test('統計: 按兩下 skill 會列出用過它的 session', async () => {
  const view = await mount(panel, { host: hostWith(FILLED) })
  await view.select({ label: '檢視' }, 'stats')
  await view.activateRow(STATS, 'tdd')
  assert.equal(view.valueOf({ label: '搜尋 session' }), 'tdd')
  assert.deepEqual(titles(view), ['棋譜匯入'])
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
