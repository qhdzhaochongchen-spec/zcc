// Read-only status projection. Never opens a WebView or connects to an account.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'vite'

const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,
  lib:{entry:resolve(import.meta.dirname,'../src/renderer/page-load-status.ts'),formats:['es']}}})
const code=(Array.isArray(bundle)?bundle[0]:bundle).output[0].code
const {pageLoadStatus:status}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
const tab=(id,extra={})=>({id,mode:'internal',url:'https://demo.invalid/'+id,groupId:'ops',profile:'first',title:id,...extra})
const state={
  active:'ok',profiles:[{id:'first',name:'一店'},{id:'other',name:'二店'}],
  liveGroups:[{id:'ops',name:'投放',pages:[{id:'slot',profile:'first',name:'投放管理',account:{name:'旗舰店'}}]}],
  tabs:[tab('ok',{url:'https://demo.invalid/start?next=/login.html'}),
    tab('other',{groupId:'else',error:'网络错误'}),
    tab('local',{url:'bole://home'}),tab('external',{mode:'chrome'})]
}
assert.equal(status(state),undefined)
state.tabs.push(tab('init',{loading:true}),tab('loading',{loadState:'loading',login:true}),tab('lazy',{sleeping:true}),
  tab('http',{loadLogin:true,loadState:'failed'}),tab('login',{login:true}),tab('login.html'),
  tab('create',{error:'无法打开',sleeping:true}),tab('fail',{loadState:'failed',slot:'slot'}))
const before=structuredClone(state)
const result=status(state)
assert.equal(result.summary,'已开 1/9 · 2页失败 · 3页需登录 · 1页未加载 · 2页加载中')
assert.deepEqual(result.pending.filter(r=>r.canRetry).map(r=>r.id),['create','fail'])
assert.deepEqual(result.pending.filter(r=>!r.canSelect).map(r=>r.id),['create'])
assert.equal(result.pending.at(-1).name,'投放管理')
assert.equal(result.pending.at(-1).owner,'一店 · 旗舰店')
assert.deepEqual(state,before)
console.log('PASS group isolates local and external pages, pending loads, 401, login pages, sleeping and retryable failures')

state.tabs.push(tab('ordinary',{groupId:'',profile:'other',label:{name:'预览'},sleeping:true}))
state.active='ordinary'
assert.equal(status(state),undefined)
state.loadBatch=['ok','ordinary','missing']
assert.equal(status(state).total,2)
assert.equal(status(state).pending[0].owner,'普通浏览 · 二店')
assert.equal(status(state).pending[0].name,'预览')
state.tabs.at(-1).sleeping=false
assert.equal(status(state).pending.length,0)
state.loadBatch=['ok']
state.active='ok'
assert.equal(status(state),undefined)
state.active='init'
assert.equal(status(state).total,9)
console.log('PASS restore counts only selected open tabs across groups, hides normal results and clears after success')

state.active='ok'
state.loadBatch=undefined
state.tabs=[tab('ok'),tab('same',{slot:'slot',profile:'other',login:true,title:'重定向'})]
assert.equal(status(state).pending[0].owner,'二店')
assert.equal(status(state).pending[0].name,'重定向')
state.tabs.pop()
assert.equal(status(state),undefined)
console.log('PASS stale slot has no foreign profile labels and closing a failed page removes the warning')

state.tabs=[tab('ok'),tab('login',{login:true,loadState:'failed'}),tab('auth',{login:true,loadState:'failed',loadLogin:true}),
  tab('login.html',{loadState:'ready'}),tab('pending',{loadState:'loading',login:true})]
const mixed=status(state)
assert.equal(mixed.summary,'已开 1/5 · 1页失败 · 2页需登录 · 1页加载中')
assert.deepEqual(mixed.pending.filter(x=>x.canRetry).map(x=>x.id),['login'])
console.log('PASS failed login navigation is retryable, unlike a 401 challenge or an open login form')
