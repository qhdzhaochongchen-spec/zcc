import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '..')
async function bundle(entry) {
  const result = await build({root, configFile:false, logLevel:'silent',
    build:{write:false, lib:{entry:resolve(root, entry), formats:['es']}}})
  const {code} = (Array.isArray(result) ? result[0] : result).output[0]
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
}
const {Workspace} = await bundle('src/main/workspace.ts')
const {previewProfiles} = await bundle('src/batch-profiles.ts')
let saved, fail = false, writes = 0
const store = {
  get(key, fallback) { return key === 'accounts' && saved ? structuredClone(saved) : fallback },
  set(key, value) {
    assert.equal(key, 'accounts')
    if (fail) throw Error('Storage full')
    saved = structuredClone(value)
    writes++
  },
}
const desk = new Workspace(store)
const old = desk.profiles
old[0].start = 'https://example.org/?existing'
old[1].archived = true
const before = structuredClone(old)
const text = '环境名称\t简称\t颜色\r\n一店 \t一号\t蓝色\r\n二店，B，#7823DA\n三店,,绿\n四店\n'
const preview = previewProfiles(text, old)
assert.equal(preview.length, 4)
assert.ok(preview.every(row => !row.error))
assert.equal(preview[0].color, '#185ec5')
assert.equal(preview[1].color, '#7823da')
assert.equal(preview[2].color, '#008173')
assert.equal(preview[2].icon, '三')
assert.equal(writes, 0)
console.log('PASS table header, Excel rows, Chinese and ASCII commas, optional labels and colors, preview only')

for (const invalid of ['', '  \n', [], {}, '一店\n 一店 ', '一店\n默认环境', '一店\n环境 2', '一店\n\t二\t蓝',
  '一店\n二店,三个字', '一店\n二店,乙,未知色', '一店\n二店,乙,#ff0000,https://invalid/', '超'.repeat(25)]) {
  assert.throws(() => desk.addBatch(invalid))
}
assert.equal(writes, 0)
assert.deepEqual(old, before)
console.log('PASS duplicate, archived, invalid and extra fields leave every environment untouched')

fail = true
assert.throws(() => desk.addBatch(text), /Storage full/)
assert.deepEqual(old, before)
fail = false
desk.addBatch(text)
assert.equal(writes, 1)
assert.equal(desk.profiles, old)
assert.deepEqual(old.slice(0,2), before)
assert.equal(new Set(old.map(p => p.id)).size, 6)
assert.deepEqual(old.slice(2).map(({id, ...rest}) => rest), preview.map(({name, icon, color}) =>
  ({name, icon, color, archived:false, group:'', start:''})))
assert.deepEqual(new Workspace(store).profiles, old)
assert.throws(() => desk.addBatch(text), /同名/)
assert.equal(writes, 1)
console.log('PASS one atomic write, storage rollback, fresh IDs, no inherited URLs and no repeated import')

const copy = new Workspace(store)
copy.edit({...copy.profiles[3], name:'新二店'})
assert.equal(saved[3].name,'新二店')
assert.equal(saved[3].color,'#7823da')
assert.equal(saved[3].icon,'B')
copy.add()
assert.equal(new Set(saved.map(p => p.id)).size, 7)
console.log('PASS imported badges survive editing and subsequent ordinary creation remains available')

const {LiveGroups} = await bundle('src/main/live-groups.ts')
const {templateFrom,parseTemplate,instantiateTemplate} = await bundle('src/workspace-template.ts')
const p = copy.profiles[3]
const groups = new LiveGroups({get:(_,fallback)=>fallback,set(){}},copy,{tabs:[]})
groups.save({id:'',name:p.name,color:p.color,icon:p.icon,pages:[
  {profile:p.id,name:'店铺',url:'https://mms.pinduoduo.com/home/?source=local'}
]},false)
const exported = parseTemplate(JSON.stringify(templateFrom(groups.list[0]).template))
const clone = instantiateTemplate({...exported,name:'其他店铺'},{1:copy.profiles[2].id},copy.profiles,{},[p.id])
groups.save(clone,false)
for(const group of groups.list) {
  assert.equal(group.icon,p.icon)
  assert.equal(group.color,p.color)
}
assert.equal(groups.list[1].pages[0].url,'https://mms.pinduoduo.com/home/')
console.log('PASS batch environment badge and custom color survive creating, exporting and copying a group')
