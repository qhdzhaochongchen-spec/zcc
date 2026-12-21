import type { LiveGroups } from '../../src/main/live-groups'
import type { Workspace } from '../../src/main/workspace'
import type { SavedTab, State } from '../../src/shared'
import type { EdgeTabs, store } from './tabs'

type Page = SavedTab & { id: string }
const lastClosed = 'bole:last-closed-session:v1'
const web = (p: SavedTab) => /^https?:\/\//i.test(p.url)
const looseAccount = (p: SavedTab) => p.groupId ? p.tempAccount : p.label?.account
const slotKey = (p: SavedTab) => JSON.stringify([p.groupId,p.profile,p.slot])

export class PreviousSession {
  private pages: Page[]
  private revision = crypto.randomUUID()
  constructor(
    private db: typeof store,
    private desk: Workspace,
    private live: LiveGroups,
    private tabs: EdgeTabs,
    saved: Page[],
  ) {
    // Keep a separate copy before automatic startup reconciles the current tabs.
    this.pages = saved.some(web) ? saved.filter(web).map(p => ({ ...p })) : db.get<Page[]>(lastClosed, [])
  }

  startup(saved:Page[],links:string[]) {
    const valid=new Set(this.desk.valid(saved))
    const keep=saved.filter(p=>{
      if(!valid.has(p))return false
      if(!p.groupId)return true
      const group=this.live.list.find(g=>g.id===p.groupId)
      if(!group)return false
      if(p.slot)return group.pages.some(s=>s.id===p.slot && s.profile===p.profile)
      // Keep explicitly pinned pages and still-connected native targets.
      // Other ad-hoc pages are available only through manual session restore.
      return p.pinned || links.includes(p.id)
    }).map(p=>({...p}))
    if(!keep.some(p=>p.active)){
      const prior=saved.find(p=>p.active)?.groupId
      const fallback=(prior && (keep.find(p=>p.groupId===prior && p.slot) || keep.find(p=>p.groupId===prior)))
        || keep.find(p=>p.url==='bole://home')
      if(fallback)fallback.active=true
    }
    return keep
  }

  forgetProfile(id:string){
    this.pages=this.pages.filter(p=>p.profile!==id)
    this.revision=crypto.randomUUID()
    this.db.set(lastClosed,this.db.get<Page[]>(lastClosed,[]).filter(p=>p.profile!==id))
  }

  closeTemporary(groupId:string,ids:string[]){
    if(!groupId || !this.live.list.some(g=>g.id===groupId) || !Array.isArray(ids) || !ids.length)
      throw Error('请重新选择工作组')
    const temporary=this.tabs.tabs.filter(t=>t.groupId===groupId && !t.slot && !t.pinned)
    if(temporary.length!==ids.length || temporary.some(t=>!ids.includes(t.id)))
      throw Error('临时页已变化，请重新确认')
    for(const t of temporary){
      const target=this.tabs.targets.get(t.id)
      if(!target || target.jobs || target.screenReads)throw Error('请等待当前任务结束')
    }
    this.closing(()=>{ for(const t of temporary)this.tabs.close(t.id) },groupId)
    return temporary.map(t=>t.id)
  }

  closing(close: () => void, groupId?: string) {
    const rows = this.tabs.tabs.filter(t => web(t) && (!groupId || t.groupId === groupId))
      .map(t => ({ ...this.tabs.snapshot(t), id: t.id }))
    close()
    if (!rows.length || (!groupId && this.tabs.tabs.some(web))) return
    this.pages = rows
    this.revision = crypto.randomUUID()
    this.db.set(lastClosed, rows)
  }

  private available() {
    const valid = new Set(this.desk.valid(this.pages))
    const occupied = new Set(this.pages.filter(p => p.slot).map(slotKey))
    return this.pages.flatMap((row, index) => {
      if (!valid.has(row) || !web(row)) return []
      const group = this.live.list.find(g => g.id === row.groupId)
      if (row.groupId && !group) return []
      const tab = this.tabs.targets.get(row.id)?.tab
      const current = tab && tab.profile === row.profile && (tab.groupId || '') === (row.groupId || '') ? tab : undefined
      // A temporary tab can become a startup page. If another saved row already
      // owns that slot, the two original pages must still restore independently.
      const slot = row.slot || (current?.slot && !occupied.has(slotKey(current)) ? current.slot : undefined)
      const shortcut = group?.pages.find(p => p.id === slot && p.profile === row.profile)
      if (row.slot && !shortcut) return []
      // Follow a moved or detached label, including an explicit removal.
      const loose = current && !current.slot ? current : row
      const temp = loose.tempAccount
      const account = !group ? loose.label?.account : shortcut ? shortcut.account :
        temp && (group.pages.find(p => p.profile === row.profile && p.account?.id === temp.id)?.account
          || (temp.id.startsWith('temp-') ? temp : undefined))
      // The index is in the original snapshot, never in a filtered list. WebView ids may
      // change on restore. A new snapshot or changed account invalidates an old selection.
      const key = JSON.stringify([this.revision,index,account?.id])
      return [{row,group,shortcut,account,key,label:loose.label}]
    })
  }

  view(): State['previousSession'] {
    const pages = this.available().map(({row:p,group,shortcut,account,key,label}) => {
      const title = shortcut?.name || label?.name || p.title || new URL(p.url).hostname
      return {
        key, name: account ? account.name + ' · ' + title : title,
        profileId:p.profile, groupId:group?.id || '',
        accountId:account?.id || '', account:account?.name || '',
        profile: this.desk.get(p.profile).name,
        group: group?.name || '普通浏览',
      }
    })
    if (!pages.length) return
    const title = pages.every(p => p.groupId === pages[0].groupId) ? pages[0].group : '上次浏览'
    return { count: pages.length, title, pages }
  }

  resume(keys?: string[]) {
    const available = this.available()
    if (!available.length) throw Error('上次浏览的网页已不可用')
    if (keys !== undefined && (!Array.isArray(keys) || !keys.length)) throw Error('请勾选要恢复的网页')
    const wanted = keys && new Set(keys)
    const rows = available.filter(p => !wanted || wanted.has(p.key))
    if (keys && rows.length !== keys.length) throw Error('上次网页已变化，请重新勾选')
    const open = this.tabs.tabs
    const reserved = new Set(available.map(p => p.row.id))
    const restored = rows.map(({row,shortcut}) => {
      // Consume each match once. A second intentional copy of a URL is a second tab.
      const matches = open.filter(t => t.profile === row.profile && (t.groupId || '') === (row.groupId || ''))
      const same = shortcut ? matches.find(t => t.slot === shortcut.id) :
        matches.find(t => !t.slot && t.id === row.id) || matches.find(t => !t.slot && !reserved.has(t.id) &&
          t.url === row.url && looseAccount(t)?.id === looseAccount(row)?.id)
      if (same) open.splice(open.indexOf(same), 1)
      const tab = same || this.tabs.add(row)
      // Keep following a reused WebView after login redirects, without navigating it again.
      row.id = tab.id
      if (shortcut) row.slot = shortcut.id
      return tab
    })
    this.tabs.restoreOrder(restored)
    this.tabs.select(restored[Math.max(0, rows.findIndex(p => p.row.active))].id)
    for (const tab of restored) this.tabs.wake(tab)
    return restored.map(t => t.id)
  }
}
