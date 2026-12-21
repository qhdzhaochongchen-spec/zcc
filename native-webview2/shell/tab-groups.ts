import type { LiveGroups } from '../../src/main/live-groups'
import { newTabUrl, type LiveGroup, type LivePage, type Tab } from '../../src/shared'
import { mergeLabels, ordinaryPage, splitLayout, workspacePages } from '../../src/renderer/account-layout'
import { pageName } from '../../src/renderer/live'
import { type EdgeTabs, labelOf } from './tabs'

type PageReference = Pick<LivePage,'id'|'profile'|'url'>
type PageChanges = {
  id:string
  promote?:PageReference[]
  demote?:string[]
  edits?:LivePage[]
}

export class TabGroups {
  private last?: { until: number; restore: () => void }
  constructor(private tabs: EdgeTabs, private live: LiveGroups) {}

  private account(t: Tab) {
    if (!t.groupId) return t.label?.account
    if (!t.slot) return t.tempAccount
    return this.live.get(t.groupId).pages.find(p=>p.profile===t.profile && p.id===t.slot)?.account
  }

  // The home page can manage an inactive group. Derive all identities and account
  // labels from the current model, never from the active tab or a submitted layout.
  changePages({id,promote,demote=[],edits=[]}:PageChanges) {
    const group=this.live.get(id)
    const rows=this.tabs.tabs.filter(t=>t.groupId===id)
    const layout=workspacePages(group,rows)
    const stale=()=>Error('网页已变化，请重新选择')
    const lookup=(ref:PageReference)=>{
      const p=layout.find(p=>p.id===ref.id)
      if(!p || p.profile!==ref.profile || p.url!==ref.url)throw stale()
      return p
    }
    const removing=new Set(demote), adding=new Set<string>()
    const ready=(t:Tab)=>{
      const target=this.tabs.targets.get(t.id)
      if(!target || target.jobs || target.screenReads)throw Error('请等待当前页面的任务结束')
    }
    for(const slot of removing){
      if(!group.pages.some(p=>p.id===slot))throw stale()
      const t=rows.find(t=>t.slot===slot)
      if(t?.pinned)throw Error('请先取消固定，再移出启动页')
      if(t)ready(t)
    }
    for(const ref of promote ?? []){
      const p=lookup(ref), t=rows.find(t=>t.id===p.id)
      if(!t || !p.temporary || adding.has(p.id))throw stale()
      if(t.login || t.loadLogin)throw Error('登录页不能作为启动页，请先登录')
      ready(t)
      adding.add(p.id)
    }
    const labels=new Map<string,ReturnType<typeof labelOf>>()
    for(const edit of edits){
      const p=lookup(edit)
      if(removing.has(p.id) || labels.has(p.id))throw stale()
      const {name,shortName,note}=edit
      labels.set(p.id,labelOf({name,shortName,note}))
    }
    let pages=layout.filter(p=>p.temporary ? adding.has(p.id) : !removing.has(p.id)).map(p=>{
      const label=labels.get(p.id)
      return label ? {...p,name:label.name,note:label.note,shortName:label.shortName} : p
    })
    if(!pages.length)throw Error('请至少保留一个启动页')
    // Loose tabs can be dragged without editing a layout. Save the visible order
    // while leaving closed startup slots in place. Account order is already saved.
    if(promote && !pages.some(p=>p.account)){
      const byId=new Map(pages.map(p=>[p.id,p]))
      const open=rows.flatMap(t=>byId.get(t.slot || t.id) ?? [])
      const opened=new Set(open)
      let i=0
      pages=pages.map(p=>opened.has(p) ? open[i++] : p)
    }
    // Commit first. On validation or disk failure none of the tabs have changed.
    if(promote || removing.size || group.pages.some(p=>labels.has(p.id)))
      this.live.save({...group,pages},false,{removed:removing})
    const saved=new Map(pages.map(p=>[p.account?.id,p.account]))
    const old=new Map(group.pages.map(p=>[p.id,p]))
    for(const t of [...rows,...this.tabs.closed.filter(t=>t.groupId===id)]){
      if(t.slot && removing.has(t.slot)){
        const {name,shortName,note,account}=old.get(t.slot)!
        t.label={name,shortName,note}
        t.tempAccount=account
        delete t.slot
      }
      // The last saved member may have become temporary. Keep its siblings together.
      const account=t.tempAccount
      if(account && !t.slot && !account.id.startsWith('temp-')){
        if(!saved.has(account.id))saved.set(account.id,{...account,id:'temp-'+crypto.randomUUID()})
        t.tempAccount=saved.get(account.id)
      }
    }
    for(const t of rows){
      if(adding.has(t.id)){delete t.tempAccount;delete t.label}
      else if(!t.slot && labels.has(t.id))t.label=labels.get(t.id)
    }
  }

  saveLayout(item:LiveGroup, temporary:(LivePage & {index:number})[]) {
    const group=this.live.get(item.id)
    const changed='标签已变化，请重新选择网页'
    if(group.id!==this.tabs.groupId) throw Error(changed)
    const rows=this.tabs.visible
    const layout=item.pages.slice()
    const edits=temporary.map(p=>{
      const tab=rows.find(t=>t.id===p.id)
      if(!tab || tab.slot || tab.profile!==p.profile || tab.url!==p.url || tab.mode!=='internal') throw Error(changed)
      const {account,...label}=labelOf(p)
      // Temporary-only accounts have no workgroup shortcut to supply their name and color.
      if(account && !account.id.startsWith('temp-') && !item.pages.some(s=>s.account?.id===account.id))
        account.id='temp-'+account.id
      const custom=tab.label || label.shortName || label.note || label.name!==pageName(tab.url,tab.title)
      layout.splice(p.index,0,p)
      return {tab,account,label:custom ? label : undefined}
    })
    // Validate before mutating live tabs. Only explicit startup pages reach LiveGroups.save.
    if(JSON.stringify(group.pages)!==JSON.stringify(item.pages)) this.live.save(item,false,true)
    for(const {tab,account,label} of edits) {
      tab.tempAccount=account
      tab.label=label
    }
    const rank=new Map(layout.map((p,i)=>[p.id,i]))
    const position=(t:Tab)=>rank.get(t.id) ?? rank.get(t.slot || '') ?? rank.size
    this.tabs.restoreOrder(rows.sort((a,b)=>position(a)-position(b)))
  }

  duplicate(id: string) {
    const visible = this.tabs.visible
    const index = visible.findIndex(t => t.id === id)
    const source = visible[index]
    if (!source || source.mode !== 'internal' || !/^https?:\/\//i.test(source.url))
      throw Error('请重新选择要复制的网页')
    // Keep the clicked page's environment and account, without claiming its startup slot or live bindings.
    const {profile, groupId, url, title} = source
    const copy = this.tabs.add({profile, groupId, url, title,
      ...(groupId ? {tempAccount:this.account(source)} : {label:source.label})})
    if (visible[index+1]) this.tabs.move(copy.id,visible[index+1].id)
    this.tabs.select(copy.id)
  }

  open(id: string) {
    const from = this.tabs.visible.find(t=>t.id===id)
    const account = from && this.account(from)
    if (!from || !account) throw Error('请重新选择账号标签组')
    const groupId = from.groupId
    const tab = this.tabs.add({profile:from.profile, groupId, url:newTabUrl, title:'百度',
      ...(groupId ? {tempAccount:account} : {label:{name:'百度',account,autoTitle:true}})})
    if (!groupId) {
      const siblings = this.tabs.visible.filter(t=>t!==tab)
      const i = siblings.findLastIndex(t=>this.account(t)?.id===account.id && t.profile===from.profile)
      if (siblings[i+1]) this.tabs.move(tab.id,siblings[i+1].id)
    }
    this.tabs.select(tab.id)
  }

  merge(source: string, target: string) {
    const {tabs,live} = this
    const rows = tabs.visible, groupId = tabs.groupId
    const from = rows.find(t=>t.id===source), to = rows.find(t=>t.id===target)
    if (!from || !to || from===to || from.profile!==to.profile) throw Error('请选择同一环境的两个标签')
    const group = groupId ? live.get(groupId) : undefined
    const previous = rows.map(tab=>({tab, slot:tab.slot, label:tab.label, temp:tab.tempAccount}))
    const input=group ? workspacePages(group,rows) : rows.flatMap(t=>ordinaryPage(t) || [])
    const pages=mergeLabels(input,from,to)
    if(!pages) throw Error('请重新选择可合并的标签')
    if(group) {
      const {saved,temporary}=splitLayout(pages)
      this.saveLayout({...group,pages:saved},temporary)
    } else tabs.saveTabLabels(pages)
    tabs.alignAccountTabs(live.list)
    const expected = group && live.get(groupId)
    const after = tabs.visible.map(t=>({t,slot:t.slot,label:t.label,temp:t.tempAccount}))
    this.last = {until:Date.now()+6000, restore:()=>{
      // Never overwrite later edits, reopened pages or a different working set.
      const now=tabs.visible
      if (tabs.groupId!==groupId || now.length!==after.length ||
          after.some(({t,slot,label,temp},i)=>now[i]!==t || t.slot!==slot || t.label!==label || t.tempAccount!==temp))
        throw Error('标签布局已变化，无法撤销这次合并')
      if (group && expected && group!==expected) live.undoLayout(group, expected)
      for (const {tab,slot,label,temp} of previous) {
        tab.slot=slot
        tab.label=label
        tab.tempAccount=temp
      }
      tabs.restoreOrder(rows)
    }}
  }

  undo() {
    const action=this.last
    this.last=undefined
    if (!action || Date.now()>action.until) throw Error('撤销已过期')
    action.restore()
  }
}
