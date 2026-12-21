import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build } from 'vite'

const root=resolve(import.meta.dirname,'..')
const bundle=await build({root,configFile:false,logLevel:'silent',build:{write:false,
  lib:{entry:resolve(root,'src/workspace-template.ts'),formats:['es']}}})
const {templateFrom,instantiateTemplate,parseTemplate,templateEntry}=await import('data:text/javascript;base64,'+
  Buffer.from((Array.isArray(bundle)?bundle[0]:bundle).output[0].code).toString('base64'))
const account={name:'原店',id:'old-label-key',color:'#185ec5'}
const original={id:'old-group',name:'投放岗位',icon:'组',color:'#185ec5',pages:[
  {id:'slot1',name:'投放',profile:'old-1',url:'https://qianchuan.jinritemai.com/uni-prom?aavid=987654&token=secret#s',account,note:'私密备注'},
  {id:'slot2',name:'直播大屏',shortName:'大屏',profile:'old-1',url:'https://qianchuan.jinritemai.com/board-next?live_room_id=12345',account},
  {id:'slot3',name:'小店',profile:'old-2',url:'https://example.invalid/shop/secret/abc?key=private',cookie:'forbidden'}
]}
const before=JSON.stringify(original)
const {template,sources}=templateFrom(original)
const json=JSON.stringify(template)
assert.doesNotMatch(json,/old-|原店|token|aavid|secret|live_room_id|slot|私密|forbidden|private|12345/)
assert.deepEqual(sources,['old-1','old-2'])
assert.deepEqual(template.pages.map(p=>p.url),['https://qianchuan.jinritemai.com/uni-prom','https://qianchuan.jinritemai.com/board-next','https://example.invalid/'])
assert.deepEqual(parseTemplate(json),template)
console.log('PASS role file keeps page order, short names, layout and colors without account IDs, deep links, notes or storage')
const profiles=['old-1','a','b','closed'].map(id=>({id,archived:id==='closed'}))
const create=(a,b)=>instantiateTemplate(template,{1:a,2:b},profiles,{1:'新号'},sources)
for (const args of [['a','a'],['old-1','b'],['x','a'],['a','closed']])assert.throws(()=>create(...args))
const result=create('a','b')
assert.deepEqual(result.pages.map(t=>t.profile),['a','a','b'])
assert.equal(result.pages[0].account.id,result.pages[1].account.id)
assert.notEqual(result.pages[0].account.id,create('a','b').pages[0].account.id)
assert.equal(result.pages[1].shortName,'大屏')
assert.equal(result.pages[0].account.color,account.color)
assert.equal(JSON.stringify(original),before)
console.log('PASS copy remaps every environment and creates distinct account groups without touching the source')
for (const url of ['javascript:void(0)','file:///path','ccc://lab','https://user:pwd@example.invalid/','data:,x'])assert.equal(templateEntry(url),'')
for (const delta of [{url:'file:///example'},{url:'https://example.invalid/session/secret'},{url:'https://example.invalid/?token=1'},
  {profile:'original'}, {note:'x'},{space:2},{name:''},{name:3},{color:'#zzzzzz'},{cluster:0}]) {
  const bad=JSON.parse(json)
  Object.assign(bad.pages[0],delta)
  assert.throws(()=>parseTemplate(JSON.stringify(bad)))
}
for (const obj of [{...template,version:2},{...template,pages:[]},{...template,cookies:[]},{...template,name:'x'.repeat(270000)}])assert.throws(()=>parseTemplate(JSON.stringify(obj)))
assert.throws(()=>parseTemplate('{'))
console.log('PASS malformed, credentialed, cross-profile, unsupported, oversized and unexpected fields rejected')
for(const icon of ['二播','A2','店']) {
  const custom={...template,color:'#B0e831',icon}
  assert.deepEqual(parseTemplate(JSON.stringify(custom)),custom)
}
for(const invalid of [{color:'#aaa'},{color:'red'},{icon:'一二三'},{icon:11},{icon:'  '},{icon:['播']}])
  assert.throws(()=>parseTemplate(JSON.stringify({...template,...invalid})))
const starters=await build({root,configFile:false,logLevel:'silent',build:{write:false,
  lib:{entry:resolve(root,'src/starter-sites.ts'),formats:['es']}}})
const {starterSites}=await import('data:text/javascript;base64,'+Buffer.from(
  (Array.isArray(starters)?starters[0]:starters).output[0].code).toString('base64'))
for(const site of starterSites) for(const {url} of [...site.pages,...site.more]){
  assert.equal(templateEntry(url+'?account=local#active'),url)
  assert.equal(templateEntry(url.endsWith('/') ? url.slice(0,-1) : url+'/'),url)
}
assert.equal(templateEntry('https://mms.pinduoduo.com/home/order/789'),'https://mms.pinduoduo.com/')
console.log('PASS built-in entry paths including trailing slashes survive sanitizing, without preserving account parameters')
