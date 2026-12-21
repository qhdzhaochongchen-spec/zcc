import assert from 'node:assert/strict'
import { parsePageTool } from '../src/page-tool.ts'

const title = {label:'标题',type:'title',value:''}
const sample = {
  apiVersion:1, id:'shop.overview-v1_2', name:'店铺概况', version:'1.2.12', origin:'https://shop.example.org',
  permissions:['page.read','page.capture'],
  fields:[title,{label:'成交',type:'after',value:'今日成交'}, {label:'价格',type:'selector',value:'.card .price'}],
}
const parse = changes => parsePageTool(JSON.stringify({...sample,...changes}))
const reject = changes => assert.throws(()=>parse(changes), /[\u4e00-\u9fff]/)
assert.deepEqual(parse({}),sample)
assert.deepEqual(parsePageTool('\uFEFF'+JSON.stringify(sample)),sample)
assert.equal(parse({origin:'HTTPS://SHOP.example.ORG:443/'}).origin, sample.origin)
assert.equal(parse({origin:'http://127.0.0.1:8903/'}).origin,'http://127.0.0.1:8903')
assert.equal(parse({permissions:['page.capture'],fields:[]}).fields.length,0)
assert.equal(parse({permissions:['page.read'],fields:Array(12).fill(title)}).fields.length,12)
console.log('PASS page-tool JSON supports title, label, selector, capture and exact normalized origins')

for (const origin of [null, {}, '*','file:///x','javascript:1','https://*.example.org','https://%2a.example.org',
  'https://example.org/path','https://example.org/p/..','https://example.org?x=1','https://example.org#',
  'https://name:pass@example.org','https://@example.org','https://example.org\\folder',
  'https://example.org:','https://example.org:66666','https://example.org https://other.example.org']) reject({origin})
for (const permissions of [[], null, 'page.read', ['page.write'], ['page.read','page.read'],
  ['page.read','network'],['page.capture'],['page.read','page.capture','page.click']]) reject({permissions})
for (const extra of ['entry','code','script','target','profile','groupId','url','enabled','constructor']) reject({[extra]:'x'})
reject({fields:[]})
reject({fields:Array(13).fill(title)})
reject({fields:[{...title,code:'x'}]})
reject({fields:[{...title,type:'click'}]})
console.log('PASS imported tools cannot set execution code, account bindings, extra permissions or ambiguous sites')

for (const value of ['div', '.item', '#sales', '.card .price', 'main .a1 #n-1 .s ul li']) {
  assert.equal(parse({fields:[{...title,type:'selector',value}]}).fields[0].value,value)
}
for (const value of ['*', '#', 'a,b', '.a > .b','[value]',':not(input)','script()','a  b','a b c d e f g','a'.repeat(101)]) {
  reject({fields:[{...title,type:'selector',value}]})
}
for (const field of [null,{}, {...title,label:' '}, {...title,label:'a'.repeat(21)}, {...title,value:'x'},
  {...title,type:'after',value:' '}, {...title,type:'after',value:'a'.repeat(101)}, {...title,value:undefined}]) {
  reject({fields:[field]})
}
console.log('PASS simple selectors and field limits enforced, extra actions and empty reads rejected')

for (const id of ['', '1start', '../path','A','a b','a'.repeat(65)]) reject({id})
for (const version of [1,'1.2','.1.2','1.x.3','1.0.0-beta']) reject({version})
for (const name of [' ', 'a'.repeat(25),'a\nb','a\u202eb']) reject({name})
for (const item of [{apiVersion:2}, {apiVersion:'1'}, {apiVersion:undefined}, {fields:{}}, {fields:undefined}]) reject(item)
for (const text of ['null','[]','{}','{','not json']) assert.throws(()=>parsePageTool(text),/[\u4e00-\u9fff]/)
const full=JSON.stringify(sample)+' '.repeat(65536-Buffer.byteLength(JSON.stringify(sample)))
assert.deepEqual(parsePageTool(full),sample)
assert.throws(()=>parsePageTool(full+' '), /64 KB/)
console.log('PASS strict IDs, versions, UTF-8 byte limit, malformed and incomplete packages')
