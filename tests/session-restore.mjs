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
const { EdgeTabs, home } = await moduleOf('native-webview2/shell/tabs.ts')
const { PreviousSession } = await moduleOf('native-webview2/shell/session.ts')
const { TabGroups } = await moduleOf('native-webview2/shell/tab-groups.ts')
const { profileDeleteBlocker } = await moduleOf('src/profile-removal.ts')
function memoryStore() {
  const data = new Map()
  return {
    get(key, fallback) { return data.has(key) ? JSON.parse(data.get(key)) : fallback },
    set(key, value) { data.set(key, JSON.stringify(value)) },
  }
}
const db = memoryStore(), events = []
const desk = new Workspace(db)
const [a, b] = desk.profiles.map(p => p.id)
const browser = () => new EdgeTabs(desk, async (op, args) => events.push({ op, ...args }), () => {})
const tabs = browser()
const live = new LiveGroups(db, desk, tabs)
const url = 'https://example.org/?account=1'
const row = (profile, name = '投放', suffix = '') => ({ profile, name, url:url + suffix, id:'' })
live.save({ id:'', color:'#185ec5', icon:'组', name:'方舟', pages:[row(a), row(a,'大屏','&board=1')] }, false)
live.save({ id:'', color:'#185ec5', icon:'组', name:'直播', pages:[row(b)] }, false)
const [g,h] = live.list
const saved = [
  { id:'home', profile:a, url:home },
  { id:'a1', profile:a, url, groupId:g.id, slot:g.pages[0].id, active:true },
  { id:'a2', profile:a, url:url + '&board=1', groupId:g.id, slot:g.pages[1].id, pinned:true },
  { id:'b1', profile:b, url, groupId:h.id, slot:h.pages[0].id, realtime:true },
  { id:'a3', profile:a, url }, { id:'a4', profile:a, url },
  { id:'lab', profile:a, url:'ccc://lab' },
]
const previous = new PreviousSession(db, desk, live, tabs, saved)
assert.equal(previous.view().count, 5)
const board = previous.view().pages[1]
assert.ok(board.key)
assert.deepEqual(board, { name:'大屏', profile:desk.get(a).name, group:g.name, profileId:a, groupId:g.id,
  key:board.key, accountId:'', account:'' })
assert.equal(previous.view().title, '上次浏览')
for (const p of saved) tabs.add(p, p.id)
tabs.select('a1')
const newTab = tabs.add({ profile:a, url:'https://new.example.org/' })
tabs.close('b1')
assert.throws(()=>tabs.close('a2'), /已固定/)
assert.ok(tabs.targets.get('a2').tab.pinned)
tabs.targets.get('a2').tab.pinned=false
tabs.close('a2')
tabs.move('a4','a1')
saved[2].url = 'https://changed.example.org/'
previous.resume()
const restored = () => tabs.tabs.filter(t => t.id !== newTab.id && /^https:/.test(t.url))
assert.deepEqual(restored().map(t => t.slot), [g.pages[0].id,g.pages[1].id,h.pages[0].id,undefined,undefined])
assert.ok(restored()[1].pinned && restored()[2].realtime)
assert.equal(restored()[1].url, url + '&board=1')
assert.ok(restored().every(t => !t.sleeping))
assert.equal(tabs.active, 'a1')
assert.equal(newTab.url, 'https://new.example.org/')
const before = tabs.tabs.map(t => t.id)
restored().at(-1).url = 'https://example.org/login'
previous.resume()
assert.deepEqual(tabs.tabs.map(t => t.id), before)
assert.equal(events.filter(e => e.op === 'open').length, 5)
assert.ok(events.every(e => ['open','focus'].includes(e.op)))
console.log('PASS mixed sessions preserve original URLs, intentional duplicates, order, activity, flags and new tabs; repeated resume only focuses')

await new Promise(resolve => setImmediate(resolve))
tabs.currentTarget.jobs++
assert.throws(() => previous.closing(() => live.finish(g.id, false), g.id))
assert.equal(previous.view().count, 5)
tabs.currentTarget.jobs--
previous.closing(() => live.finish(g.id, false), g.id)
assert.deepEqual(tabs.tabs.filter(t=>t.groupId===g.id).map(t=>t.id),[restored().find(t=>t.pinned).id])
assert.equal(previous.view().title, '方舟')
assert.equal(previous.view().count, 2)
const fresh = browser()
const groups = new LiveGroups(db, desk, fresh)
const backup = new PreviousSession(db, desk, groups, fresh, [saved[0]])
backup.resume()
backup.resume()
assert.equal(fresh.tabs.length, 2)
assert.equal(fresh.groupId, g.id)
assert.equal(fresh.current.slot, g.pages[0].id)
assert.ok(fresh.tabs[1].pinned)
console.log('PASS failed close leaves snapshot intact; closing a workgroup retains just that group across a home-only restart')

const edited = structuredClone(g)
edited.pages[0].url = 'https://example.org/replaced'
groups.save(edited, false)
assert.equal(backup.view().count, 1)
groups.finish(g.id, true)
assert.equal(backup.view(), undefined)
assert.throws(() => backup.resume())
const invalid = new PreviousSession(db, desk, groups, fresh, [
  { ...saved[1], groupId:'unknown' },
  { ...saved[3], profile:a },
  { ...saved[3], groupId:'' },
  { ...saved[4], url:'https://user:pass@example.org/' },
  { ...saved[4], profile:'missing' },
])
assert.equal(invalid.view(), undefined)
console.log('PASS deleted groups, replaced slots, mismatched or missing profiles, unsafe URLs and local pages are excluded')

const ordinary = browser()
ordinary.add(saved[0])
const only = ordinary.add(saved[4])
const single = new PreviousSession(db, desk, groups, ordinary, [])
single.closing(() => ordinary.close(only.id))
const restart = new PreviousSession(db, desk, groups, ordinary, [saved[0]])
assert.equal(restart.view().title, '普通浏览')
assert.equal(restart.view().count, 1)
desk.get(a).archived = true
assert.equal(restart.view(), undefined)
assert.throws(() => restart.resume())
desk.get(a).archived = false
restart.resume()
assert.equal(ordinary.current.url, url)
console.log('PASS a final ordinary page survives closing and a home-only restart; archived environments cannot be reopened')

const chosen = browser()
const setups = new LiveGroups(db,desk,chosen)
const first = { id:'first', name:'旗舰', color:'#185ec5' }
const second = { ...first, id:'second' }
setups.save({ id:'', name:'推广', color:'#185ec5', icon:'组', pages:[
  { ...row(a), account:first }, { ...row(a,'素材','&material=1'), account:first },
  { ...row(b), account:second }, { ...row(b,'素材','&material=1'), account:second }
] },false)
const campaign = setups.list.at(-1)
const history = campaign.pages.map((p,i) => ({id:'saved'+i,profile:p.profile,url:p.url,
  slot:p.id,groupId:campaign.id,active:i===1}))
history.push({id:'ad-hoc', url, profile:a, groupId:campaign.id, tempAccount:first},
  {id:'ordinary-1',url,profile:a,label:{name:'商城',account:first}},
  {id:'ordinary-2',url,profile:a,label:{name:'商城',account:second}})
const picker = new PreviousSession(db,desk,setups,chosen,history)
const original = picker.view().pages
const keys = original.map(p=>p.key)
assert.equal(new Set(keys).size,7)
assert.deepEqual(original.map(p=>p.account),Array(7).fill('旗舰'))
assert.deepEqual(original.map(p=>p.accountId),['first','first','second','second','first','first','second'])
assert.deepEqual(original.map(p=>p.profileId),[a,a,b,b,a,a,a])
assert.ok(!JSON.stringify(picker.view()).includes('account=1'))
for(const invalid of [[],null,'bad',[keys[0],'gone'],[keys[0],keys[0]]])
  assert.throws(()=>picker.resume(invalid),/勾选/)
assert.equal(chosen.tabs.length,0)
const subset = original.filter(p=>p.groupId===campaign.id && p.accountId===second.id).map(p=>p.key)
const ids = picker.resume([...subset].reverse())
assert.equal(ids.length,2)
assert.deepEqual(chosen.tabs.map(t=>t.id),ids)
assert.deepEqual(chosen.tabs.map(t=>t.slot),campaign.pages.slice(2).map(t=>t.id))
assert.ok(chosen.tabs.every(t=>t.profile===b))
chosen.current.url='https://example.org/redirected'
assert.deepEqual(picker.resume(subset),ids)
assert.equal(chosen.current.url,'https://example.org/redirected')
assert.deepEqual(picker.view().pages,original)
const ordinaryId = picker.resume([keys[6]])[0]
assert.equal(chosen.current.label.account.id,second.id)
const otherId = picker.resume([keys[5]])[0]
assert.notEqual(otherId,ordinaryId)
assert.equal(chosen.current.label.account.id,first.id)
assert.equal(chosen.tabs.length,4)
const rest = picker.resume([keys[4],keys[0],keys[1]])
assert.equal(chosen.current.slot,campaign.pages[1].id)
assert.equal(chosen.tabs.at(-1).tempAccount.id,first.id)
assert.deepEqual(picker.resume(),[rest[0],rest[1],...ids,rest[2],otherId,ordinaryId])
assert.equal(chosen.tabs.length,7)
console.log('PASS select one account, page or temporary tab; identical names in distinct profiles remain separate, full restore reuses partial selections')

const partial = browser()
const initialTab=partial.add(history[5],history[5].id)
const secondPicker=new PreviousSession(db,desk,setups,partial,history)
const freshKeys=secondPicker.view().pages.map(p=>p.key)
secondPicker.resume([freshKeys[6]])
assert.notEqual(partial.active,initialTab.id)
assert.ok(initialTab.sleeping)
assert.equal(partial.current.label.account.id,second.id)
secondPicker.closing(()=>{for(const t of partial.tabs)partial.close(t.id)})
assert.throws(()=>secondPicker.resume([freshKeys[6]]),/重新勾选/)
assert.deepEqual(partial.tabs.map(t=>t.url),[home])
const reassigned = structuredClone(campaign)
reassigned.pages[0].account = { ...first, id:'third' }
setups.save(reassigned,false)
assert.throws(()=>picker.resume([keys[0],keys[2]]),/重新勾选/)
const newKeys=picker.view().pages.map(p=>p.key)
assert.notEqual(newKeys[0],keys[0])
assert.equal(newKeys[2],keys[2])
console.log('PASS unselected pages remain asleep and stale mixed selections are rejected on snapshot or account changes')

const moved = browser()
const layouts = new LiveGroups(db,desk,moved)
const drag = new TabGroups(moved,layouts)
const snapshot = () => new PreviousSession(db,desk,layouts,moved,
  moved.tabs.map(t=>({...moved.snapshot(t),id:t.id})))
const eastern = {...first,name:'东店'}, western = {...second,name:'西店'}
const originalTab = moved.add({...history[5],label:{name:'商城',account:eastern}})
const destination = moved.add({...history[6],label:{name:'投放',account:western}})
moved.select(destination.id)
const plain = snapshot()
const beforeMove = plain.view().pages[0].key
drag.merge(originalTab.id,destination.id)
assert.throws(()=>plain.resume([beforeMove]),/重新勾选/)
assert.equal(moved.current,destination)
const afterMove = plain.view().pages[0]
assert.equal(afterMove.accountId,western.id)
assert.equal(afterMove.name,'西店 · 商城')
assert.deepEqual(plain.resume([afterMove.key]),[originalTab.id])
assert.equal(moved.tabs.length,2)
console.log('PASS ordinary account moves invalidate old selections and reuse the moved page under its current account')

layouts.save({id:'',name:'双店',color:'#185ec5',icon:'组',pages:[
  {...row(a,'首页','&shop=1'),account:eastern}, {...row(a,'投放','&shop=2'),account:western},
]},false)
const shops = layouts.list.at(-1)
layouts.enter(shops.id)
const [east,west] = moved.visible
drag.open(east.id)
const temporary = moved.current
const recent = snapshot()
const oldTempKey = recent.view().pages.at(-1).key
drag.merge(temporary.id,west.id)
assert.throws(()=>recent.resume([oldTempKey]),/重新勾选/)
const newTemp = recent.view().pages.at(-1)
assert.equal(newTemp.accountId,western.id)
assert.deepEqual(recent.resume([newTemp.key]),[temporary.id])
delete temporary.tempAccount
assert.throws(()=>recent.resume([newTemp.key]),/重新勾选/)
assert.equal(recent.view().pages.at(-1).accountId,'')
console.log('PASS temporary pages follow account move and detach without reopening under a stale account')

temporary.url=east.url
temporary.tempAccount=eastern
const duplicate = snapshot()
const duplicateKey = duplicate.view().pages.at(-1).key
moved.close(east.id)
layouts.enter(shops.id,east.slot)
moved.alignAccountTabs(layouts.list)
assert.equal(temporary.slot,east.slot)
const [looseId] = duplicate.resume([duplicateKey])
assert.notEqual(looseId,temporary.id)
assert.equal(moved.current.slot,undefined)
assert.equal(moved.current.tempAccount.id,eastern.id)
const fullSet=duplicate.resume()
assert.deepEqual(duplicate.resume(),fullSet)
assert.equal(moved.visible.length,3)
assert.equal(moved.visible.filter(t=>t.slot===east.slot).length,1)
console.log('PASS a reused startup slot and same-URL temporary page remain distinct across partial and repeated full restore')

const promoted = moved.add({profile:a,groupId:shops.id,url:url+'&new=1',tempAccount:eastern})
const promotedHistory = snapshot()
const promotedKey = promotedHistory.view().pages.at(-1).key
layouts.save({...shops,pages:[...shops.pages,{
  id:promoted.id,name:'新页面',profile:a,url:promoted.url,account:eastern,
}]},false,true)
moved.alignAccountTabs(layouts.list)
assert.deepEqual(promotedHistory.resume([promotedKey]),[promoted.id])
moved.close(promoted.id)
layouts.enter(shops.id,promoted.slot)
const replacement = moved.current
assert.deepEqual(promotedHistory.resume([promotedKey]),[replacement.id])
assert.equal(moved.visible.length,4)
console.log('PASS a newly saved temporary page retains its own slot after close and reopen')

{
  const store = memoryStore()
  const workspace = new Workspace(store)
  const [one,two] = workspace.profiles.map(p=>p.id)
  const requests = []
  const edge = new EdgeTabs(workspace,async(op,args)=>requests.push({op,...args}),()=>{})
  const groups = new LiveGroups(store,workspace,edge)
  const setup = {id:'',name:'投放组',color:'#185ec5',icon:'组',pages:[{...row(one),account:first}]}
  groups.save(setup,false)
  groups.save({...setup,name:'独立组',pages:[row(two)]},false)
  const [main,other] = groups.list
  const base = {profile:one,url,groupId:main.id}
  const saved = [
    {id:'home',profile:one,url:home},
    {id:'loose',profile:two,url},
    {...base,id:'pinned',pinned:true,url:url+'&pin=1'},
    {...base,id:'start',slot:main.pages[0].id},
    {...base,id:'temp',active:true,realtime:true,tempAccount:first,label:{name:'临时素材',note:'仅本次'}},
    {...base,id:'existing',url:url+'&existing=1'},
    {...base,id:'stale-slot',slot:'removed',pinned:true},
    {...base,id:'gone-group',groupId:'removed',pinned:true},
    {...base,id:'gone-profile',profile:'removed',pinned:true},
    {id:'outside',profile:two,url,groupId:other.id,slot:other.pages[0].id},
  ]
  const original = structuredClone(saved)
  const prior = new PreviousSession(store,workspace,groups,edge,saved)
  const automatic = prior.startup(saved,['existing'])
  assert.deepEqual(automatic.map(t=>t.id),['home','loose','pinned','start','existing','outside'])
  assert.deepEqual(automatic.filter(t=>t.active).map(t=>t.id),['start'])
  assert.equal(prior.startup(saved,[]).some(t=>t.id==='existing'),false)
  assert.equal(prior.startup(saved.filter(t=>['temp','home'].includes(t.id)),[]).find(t=>t.active).id,'home')
  assert.deepEqual(saved,original)
  for (const t of automatic) edge.add(t,t.id)
  edge.select('start')
  const key = prior.view().pages.find(p=>p.name.includes('临时素材')).key
  const [tempId] = prior.resume([key])
  assert.notEqual(tempId,'start')
  assert.equal(edge.current.profile,one)
  assert.equal(edge.current.groupId,main.id)
  assert.equal(edge.current.slot,undefined)
  assert.equal(edge.current.tempAccount.id,first.id)
  assert.equal(edge.current.label.note,'仅本次')
  assert.ok(edge.current.realtime)
  assert.deepEqual(prior.resume([key]),[tempId])
  assert.equal(requests.filter(r=>r.op==='open' && r.id===tempId).length,1)
  assert.equal(groups.list[0].pages.length,1)
  console.log('PASS restart skips temporary pages but preserves pins, linked native tabs and ordinary browsing; manual resume restores a labeled same-URL temporary page once')

  const before = edge.tabs.map(t=>t.id)
  const history = prior.view()
  const ids = ['existing',tempId]
  for(const invalid of [[],[tempId],[tempId,tempId],['start',tempId],['pinned',tempId],['outside',tempId]])
    assert.throws(()=>prior.closeTemporary(main.id,invalid))
  assert.throws(()=>prior.closeTemporary('',ids))
  assert.throws(()=>prior.closeTemporary(other.id,ids))
  for (const field of ['jobs','screenReads']) {
    edge.targets.get(tempId)[field]=1
    assert.throws(()=>prior.closeTemporary(main.id,ids),/任务/)
    edge.targets.get(tempId)[field]=0
  }
  assert.deepEqual(edge.tabs.map(t=>t.id),before)
  assert.deepEqual(prior.view(),history)
  assert.deepEqual(requests.filter(r=>r.op==='close'),[])
  assert.deepEqual(new Set(prior.closeTemporary(main.id,ids)),new Set(ids))
  assert.deepEqual(edge.tabs.map(t=>t.id),before.filter(id=>!ids.includes(id)))
  assert.ok(edge.targets.get('pinned').tab.pinned)
  assert.equal(edge.targets.get('start').tab.slot,main.pages[0].id)
  assert.throws(()=>prior.resume([key]),/重新勾选/)
  const reopened = prior.resume()
  assert.equal(reopened.length,4)
  assert.deepEqual(prior.resume(),reopened)
  assert.equal(edge.current.label.note,'仅本次')
  assert.equal(edge.visible.filter(t=>!t.slot && !t.pinned).length,2)
  assert.equal(groups.list[0].pages.length,1)
  console.log('PASS bulk temporary close rejects mismatched or busy sets atomically, preserves other tabs and allows explicit reuse without adding startup pages')
}

{
  const store=memoryStore()
  const workspace=new Workspace(store)
  const [one,two]=workspace.profiles.map(p=>p.id)
  const a={id:'a',profile:one,url}, b={id:'b',profile:two,url}
  const homeOnly={id:'home',profile:one,url:home}
  const state={profiles:workspace.profiles,tabs:[homeOnly,b],liveGroups:[]}
  assert.equal(profileDeleteBlocker(state,one),'')
  assert.match(profileDeleteBlocker(state,'missing'),/不存在/)
  const used={...state,liveGroups:[{id:'g',name:'直播',pages:[a]},{id:'h',name:'方舟',pages:[a]}],
    tabs:[homeOnly,{...a,groupId:'h',title:'账号大屏',pinned:true}]}
  const why=profileDeleteBlocker(used,one)
  for (const word of ['直播','方舟','账号大屏','固定']) assert.ok(why.includes(word))
  assert.match(profileDeleteBlocker({...state,tabs:[a]},one),/关闭/)
  workspace.save('混合',[a,b])
  workspace.save('单独',[a])
  workspace.save('保留',[b])
  const edge=new EdgeTabs(workspace,async()=>{},()=>{})
  const groups=new LiveGroups(store,workspace,edge)
  for (const row of [a,b]) edge.add(row,row.id)
  const prior=new PreviousSession(store,workspace,groups,edge,[a,b])
  prior.closing(()=>{edge.close(a.id);edge.close(b.id)})
  const keys=prior.view().pages.map(p=>p.key)
  prior.forgetProfile(one)
  assert.deepEqual(prior.view().pages.map(p=>p.profileId),[two])
  for (const key of keys) assert.throws(()=>prior.resume([key]),/重新勾选/)
  const restarted=new PreviousSession(store,workspace,groups,edge,[homeOnly])
  assert.deepEqual(restarted.view().pages.map(p=>p.profileId),[two])
  assert.equal(restarted.resume().length,1)
  assert.equal(edge.current.profile,two)
  workspace.archive(one,false)
  assert.equal(profileDeleteBlocker(state,one),'')
  assert.match(profileDeleteBlocker(state,two),/保留/)
  assert.throws(()=>workspace.removeProfile(two),/保留/)
  assert.throws(()=>workspace.removeProfile('missing'),/不存在/)
  workspace.removeProfile(one)
  const reloaded=new Workspace(store)
  for (const current of [workspace,reloaded]) {
    assert.deepEqual(current.profiles.map(p=>p.id),[two])
    assert.deepEqual(current.spaces,[{name:'混合',tabs:[b]},{name:'保留',tabs:[b]}])
    assert.throws(()=>current.removeProfile(two),/保留/)
  }
  console.log('PASS blockers identify groups and pinned pages; removal purges session keys and workspace references, preserving other environments and the final usable one')
}

{
  const db=memoryStore(), workspace=new Workspace(db)
  const [a,b]=workspace.profiles.map(p=>p.id)
  const requests=[]
  const tabs=new EdgeTabs(workspace,async(op,args)=>requests.push([op,args]),()=>{})
  const live=new LiveGroups(db,workspace,tabs), actions=new TabGroups(tabs,live)
  const template={id:'',name:'直播',icon:'播',color:'#185ec5'}
  live.save({...template,pages:[{...row(a),account:first},row(b,'报表')]},false)
  live.save({...template,name:'其他',pages:[row(a)]},false)
  const [g,h]=live.list, id=g.id
  const homeTab=tabs.add({profile:b,url:home})
  tabs.active=homeTab.id
  const liveTab=tabs.restorePage(g.pages[0],id)
  liveTab.url=url+'&navigated'
  const add=(suffix,extra={})=>tabs.add({groupId:id,profile:a,url:url+suffix,tempAccount:first,...extra})
  const picked=add('&picked'), remaining=add('&loose'), pinned=add('&fixed',{pinned:true})
  const other=add('&picked',{groupId:h.id}), dup=add(''), login=add('&login')
  login.login=true
  const ref=({id,profile,url})=>({id,profile,url})
  const edit={...ref(remaining),name:'临时页',note:'暂存',shortName:'临时'}
  actions.changePages({id,edits:[edit]})
  assert.deepEqual(remaining.label,{name:'临时页',note:'暂存',shortName:'临时'})
  assert.equal(live.get(id),g)
  assert.equal(remaining.slot,undefined)
  for (const invalid of [ref(other),ref(dup),ref(login),ref(picked),{...ref(remaining),profile:b},{...ref(remaining),url}]){
    assert.throws(()=>actions.changePages({id,promote:[ref(picked),invalid],edits:[{...edit,name:'不应修改'}]}))
  }
  assert.throws(()=>actions.changePages({id,demote:[h.pages[0].id]}))
  assert.throws(()=>actions.changePages({id,demote:g.pages.map(p=>p.id)}),/至少/)
  assert.throws(()=>actions.changePages({id,edits:[{...edit,note:'x'.repeat(61)}]}))
  for(const key of ['jobs','screenReads']){
    tabs.targets.get(picked.id)[key]=1
    assert.throws(()=>actions.changePages({id,promote:[ref(picked)]}),/任务/)
    tabs.targets.get(picked.id)[key]=0
  }
  assert.equal(remaining.label.name,'临时页')
  assert.equal(live.get(id),g)
  assert.equal(picked.slot,undefined)
  assert.throws(()=>live.save(g,false,true),/切换/)
  const save=db.set
  db.set=()=>{throw Error('disk full')}
  assert.throws(()=>actions.changePages({id,promote:[ref(picked)],demote:[liveTab.slot],edits:[{...edit,name:'不应修改'}]}),/disk full/)
  db.set=save
  assert.equal(live.get(id),g)
  assert.equal(liveTab.slot,g.pages[0].id)
  assert.equal(remaining.label.name,'临时页')
  assert.equal(picked.slot,undefined)
  console.log('PASS home page edits reject stale, cross-group, duplicate, login and busy pages; failed saves do not mutate tabs')
  actions.changePages({id,promote:[ref(picked),ref(pinned)],edits:[
    {...ref(picked),name:'选中',shortName:'投',note:'保存备注'},
    {...ref(g.pages[0]),name:'账号主页',shortName:'首页',note:'保留原地址'}
  ]})
  tabs.alignAccountTabs(live.list)
  const stored=live.get(id)
  assert.deepEqual(stored.pages.map(p=>p.id),[liveTab.slot,picked.slot,pinned.slot,g.pages[1].id])
  assert.equal(stored.pages[0].url,url)
  assert.equal(stored.pages[1].note,'保存备注')
  assert.deepEqual(stored.pages[1].account,first)
  assert.equal(picked.label,undefined)
  assert.equal(remaining.slot,undefined)
  assert.equal(live.get(h.id),h)
  assert.equal(tabs.current,homeTab)
  assert.equal(requests.length,0)
  const reloaded=new LiveGroups(db,workspace,tabs)
  const snapshot=tabs.tabs.map(t=>({...tabs.snapshot(t),id:t.id}))
  const session=new PreviousSession(db,workspace,reloaded,tabs,snapshot)
  assert.deepEqual(session.startup(snapshot,[]).map(p=>p.id),[homeTab.id,liveTab.id,picked.id,pinned.id])
  assert.deepEqual(reloaded.get(id),stored)
  assert.throws(()=>actions.changePages({id,demote:[pinned.slot]}),/固定/)
  tabs.targets.get(liveTab.id).jobs=1
  assert.throws(()=>actions.changePages({id,demote:[liveTab.slot]}),/任务/)
  tabs.targets.get(liveTab.id).jobs=0
  actions.changePages({id,demote:[liveTab.slot]})
  assert.equal(liveTab.slot,undefined)
  assert.equal(liveTab.groupId,id)
  assert.equal(liveTab.url,url+'&navigated')
  assert.deepEqual(liveTab.label,{name:'账号主页',shortName:'首页',note:'保留原地址'})
  assert.deepEqual(liveTab.tempAccount,first)
  assert.equal(tabs.current,homeTab)
  assert.equal(requests.length,0)
  console.log('PASS only selected home-page additions persist, preserving accounts, original startup URLs, labels and active tabs')
  pinned.pinned=false
  tabs.close(picked.id)
  actions.changePages({id,demote:[picked.slot,pinned.slot]})
  tabs.alignAccountTabs(live.list)
  assert.equal(live.get(id).pages.length,1)
  assert.equal(tabs.closed.at(-1).slot,undefined)
  assert.match(remaining.tempAccount.id,/^temp-/)
  assert.deepEqual(remaining.tempAccount,pinned.tempAccount)
  assert.deepEqual(liveTab.tempAccount,pinned.tempAccount)
  assert.deepEqual(tabs.closed.at(-1).tempAccount,pinned.tempAccount)
  console.log('PASS removing the last saved member keeps temporary account siblings together and prevents undo from resurrecting a removed slot')
}

{
  const db=memoryStore(), workspace=new Workspace(db)
  const profile=workspace.profiles[0].id
  const tabs=new EdgeTabs(workspace,async()=>{},()=>{})
  const live=new LiveGroups(db,workspace,tabs), actions=new TabGroups(tabs,live)
  live.save({id:'',name:'顺序',color:'#185ec5',icon:'组',pages:['A','B','C'].map(name=>row(profile,name,'&'+name))},false)
  const {id,pages}=live.list[0]
  tabs.restorePage(pages[2],id)
  tabs.add({groupId:id,profile,url:url+'&temp'})
  tabs.restorePage(pages[0],id)
  actions.changePages({id,promote:[]})
  assert.deepEqual(live.get(id).pages.map(p=>p.name),['C','B','A'])
  console.log('PASS save current group preserves manually reordered loose tabs and closed shortcuts without adding unselected temporary tabs')
}
