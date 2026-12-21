import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '..')
async function moduleOf(path) {
  const result = await build({ root, configFile: false, logLevel: 'silent',
    build: { write: false, lib: { entry: resolve(root, path), formats: ['es'] } } })
  const { code } = (Array.isArray(result) ? result[0] : result).output[0]
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
}
const { LiveGroups } = await moduleOf('src/main/live-groups.ts')
const { Workspace } = await moduleOf('src/main/workspace.ts')
const { EdgeTabs } = await moduleOf('native-webview2/shell/tabs.ts')
const saved = new Map()
let full = false
const db = {
  get(key, fallback) { return saved.has(key) ? JSON.parse(saved.get(key)) : fallback },
  set(key, value) {
    if (full) throw Error('Storage full')
    saved.set(key, JSON.stringify(value))
  },
}
const desk = new Workspace(db)
const [a, b] = desk.profiles.map(p => p.id)
const events = []
const browser = () => new EdgeTabs(desk, async op => events.push(op), () => {})
const tabs = browser()
const live = new LiveGroups(db, desk, tabs)
const row = (name, suffix, profile = a) => ({ name, url: 'https://example.org/' + suffix, profile, id:'' })
live.save({ id:'', color:'#185ec5', icon:'组', name:'组一', pages:[
  row('投放', '?id=1'), row('大屏', 'screen'), row('计划', 'plan'), row('投放', '?id=1', b),
] }, true)
const original = structuredClone(live.list[0])
const [ad, screen, plan, other] = original.pages
const id = original.id
const account = { id:'alpha', name:'店一', color:'#4466cc' }
const decorated = { ...ad, account, shortName:'投放', note:'周末场', name:'投放管理' }
const extra = tabs.add({ ...row('素材', '?id=2'), groupId:id })
const draft = { ...original, pages:[
  { ...other, account:{ id:'beta', name:'店二', color:'#007777' } },
  { ...screen, account }, decorated, { ...plan, account }, { ...row('素材', '?id=2'), account, id:extra.id },
] }
const active = tabs.current
active.url = 'https://example.org/redirect'
tabs.close(tabs.tabs.find(t => t.slot === plan.id).id)
const total = tabs.tabs.length
events.length = 0
full = true
assert.throws(() => live.save(draft, false, true), /Storage full/)
full = false
assert.deepEqual(live.list[0], original)
assert.equal(extra.slot, undefined)
tabs.currentTarget.jobs++
live.save(draft, false, true)
tabs.currentTarget.jobs--
const group = structuredClone(live.get(id))
assert.deepEqual(group.pages[2], decorated)
assert.equal(extra.slot, group.pages[4].id)
assert.notEqual(extra.slot, extra.id)
assert.equal(tabs.snapshot(extra).slot, extra.slot)
assert.equal(tabs.current, active)
assert.equal(active.url, 'https://example.org/redirect')
assert.equal(tabs.tabs.length, total)
assert.deepEqual(events, [])
console.log('PASS layout save is atomic, preserves active page and original start URL, binds only selected tabs and never opens closed pages')

for (const edit of [
  p => p.splice(1, 1),
  p => p[0].account = account,
  p => p[1].account.name = '变更',
  p => p[1].account.color = 'invalid',
  p => p[2].shortName = '超过四个字',
  p => p[2].note = 'a'.repeat(61),
  p => p.push({ ...row('失效', 'gone'), id:'stale' }),
  p => p.push({ ...row('重复', '?id=1') }),
]) {
  const copy = db.get('liveGroups')[0]
  edit(copy.pages)
  assert.throws(() => live.save(copy, false, true))
  assert.deepEqual(db.get('liveGroups')[0], group)
}
for (const mismatch of [{ profile:b }, { groupId:'different' }, { url:'https://example.org/different' }]) {
  const page = row('新网页', 'test')
  const tab = tabs.add({ ...page, groupId:id, ...mismatch })
  assert.throws(() => live.save({ ...group, pages:[...group.pages, { ...page, id:tab.id }] }, false, true))
  assert.equal(tab.slot, undefined)
  tabs.close(tab.id)
}
console.log('PASS mismatched account metadata, stale tabs, cross-environment or cross-workgroup bindings leave saved data unchanged')

live.save(structuredClone(group), false)
live.finish(id, false)
live.enter(id)
assert.deepEqual(tabs.visible.map(t => t.slot), group.pages.map(p => p.id))
const restarted = browser()
const reloaded = new LiveGroups(db, desk, restarted)
assert.deepEqual(reloaded.get(id), group)
reloaded.enter(id)
assert.deepEqual(restarted.visible.map(t => t.slot), group.pages.map(p => p.id))
assert.equal(restarted.visible[0].profile, b)
assert.equal(restarted.visible[2].profile, a)
console.log('PASS normal workgroup save, close/reopen and fresh storage read retain account order, page order, colors, names, notes and environment IDs')

const copy = structuredClone(group)
copy.pages[1].profile = b
reloaded.save(copy, false)
assert.equal(reloaded.get(id).pages[1].account, undefined)
assert.deepEqual(reloaded.get(id).pages[2], decorated)
console.log('PASS a shortcut moved to another environment leaves its previous account group')
