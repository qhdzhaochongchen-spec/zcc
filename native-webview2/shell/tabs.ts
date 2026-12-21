import { webUrl, type Tab, type TabLabel, type SavedTab, type LivePage, type LiveGroup } from '../../src/shared'
import { pageName } from '../../src/renderer/live'
import { workspacePages } from '../../src/renderer/account-layout'
import { Workspace } from '../../src/main/workspace'

export const home = 'bole://home'
export const lab = 'ccc://lab'
export const store = {
  get<T>(key: string, fallback: T): T {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : JSON.parse(raw)
  },
  set(key: string, value: unknown) {
    localStorage.setItem(key, JSON.stringify(value))
  },
}

export type Send = (op: string, data?: object, progress?: (step:string)=>void) => Promise<any>
type Target = { tab: Tab; used: number; jobs: number; screenReads?: number; revision: number }
function ordinary(t: Tab) {
  return !t.groupId && !t.slot && t.mode === 'internal' && /^https?:\/\//i.test(t.url)
}
export function labelOf(input: TabLabel): TabLabel {
  function text(value: string | undefined, max: number, required = false) {
    const s = value === undefined ? '' : typeof value === 'string' ? value.trim() : null
    if (s === null || (required && !s) || s.length > max || /[\x00-\x1f]/.test(s))
      throw Error('请检查标签名称、短名和备注')
    return s
  }
  const result: TabLabel = { name: text(input.name, 24, true) }
  if (input.autoTitle===true) result.autoTitle=true
  const short = text(input.shortName, 4), note = text(input.note, 60)
  if (short) result.shortName = short
  if (note) result.note = note
  if (input.account) {
    const { id, name, color } = input.account
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw Error('请选择有效的标签颜色')
    result.account = { id: text(id, 80, true), name: text(name, 4, true), color }
  }
  return result
}

export class EdgeTabs {
  readonly lab = lab
  targets = new Map<string, Target>()
  active = ''
  closed: SavedTab[] = []
  private bindings = new Map<string, string>()
  private tick = 0
  constructor(
    private desk: Workspace,
    private send: Send,
    private changed: () => void,
    private trackNavigation = false,
  ) {}
  get tabs() {
    return [...this.targets.values()].map((x) => x.tab)
  }
  get current() {
    return this.targets.get(this.active)?.tab
  }
  get currentTarget() { return this.targets.get(this.active) }
  profileName(id: string) { return this.desk.get(id).name }
  get groupId() {
    return this.current?.groupId || ''
  }
  get visible() {
    return this.tabs.filter((t) => (t.groupId || '') === this.groupId)
  }
  get bound() {
    return this.bindings.get(this.groupId) || ''
  }
  set bound(id: string) {
    this.bindings.set(this.groupId, id)
  }
  unbind(id: string) {
    for (const [group, target] of this.bindings) if (target === id) this.bindings.delete(group)
  }
  forgetGroup(id: string) {
    this.bindings.delete(id)
    this.closed = this.closed.filter((t) => t.groupId !== id)
  }
  add(saved: SavedTab, id: string = crypto.randomUUID()) {
    if (this.desk.get(saved.profile).archived) throw Error('请先恢复环境')
    const url = [lab, home].includes(saved.url) ? saved.url : webUrl(saved.url)
    const title =
      url === home
        ? '首页'
        : url === lab
          ? '插件测试页'
          : saved.title || new URL(url).hostname
    const tab: Tab = {
      id,
      url,
      title,
      profile: saved.profile,
      mode: 'internal',
      groupId: saved.groupId,
      slot: saved.slot,
      pinned: !!saved.pinned,
      realtime: !!saved.realtime,
      sleeping: /^https?:/.test(url),
      loading: false,
      login: false,
      error: '',
    }
    if (saved.label && !tab.slot && /^https?:\/\//i.test(tab.url)) {
      try {
        const label = labelOf(saved.label)
        if (tab.groupId) delete label.account
        if (label.account) {
          // Undo can bring back a page after its account has been renamed.
          const peer = this.tabs.find(t => ordinary(t) && t.label?.account?.id === label.account!.id)
          if (peer && peer.profile !== tab.profile) delete label.account
          else if (peer) label.account = peer.label!.account
        }
        tab.label = label
      } catch { /* A malformed label must not prevent a valid page from opening. */ }
    }
    if (saved.tempAccount && tab.groupId && !tab.slot) tab.tempAccount = saved.tempAccount
    this.targets.set(id, { tab, used: ++this.tick, jobs: 0, revision: 0 })
    return tab
  }
  open(
    profile: string,
    mode: 'internal',
    url: string,
    pinned = false,
    realtime = false,
    groupId = this.groupId,
  ) {
    this.select(this.add({ profile, url, pinned, realtime, groupId }).id)
  }
  restorePage(page: LivePage, groupId: string) {
    return this.add({ ...page, title: page.name, groupId, slot: page.id })
  }
  select(id: string) {
    const target = this.targets.get(id)
    if (!target) return
    target.used = ++this.tick
    this.active = id
    this.wake(target.tab)
    void this.send('focus', { id })
  }
  wake(tab: Tab) {
    if (!tab.sleeping || tab.loading) return
    tab.loading = true
    if(this.trackNavigation) tab.loadState='loading'
    tab.sleeping = false
    tab.error = ''
    this.send('open', { id: tab.id, profile: tab.profile, url: tab.url })
      .catch((e) => {
        tab.error = e.message
        if(this.trackNavigation) tab.loadState='failed'
        tab.sleeping = true
      })
      .finally(() => {
        tab.loading = false
        this.changed()
      })
  }
  snapshot(t: Tab): SavedTab {
    const { profile, url, title, pinned, realtime, groupId, slot } = t
    return { profile, url, title, pinned, realtime, groupId, slot, active: this.active === t.id,
      ...(t.groupId && !t.slot && t.tempAccount ? {tempAccount:t.tempAccount} : {}),
      ...(!t.slot && t.label ? { label:t.label } : {}) }
  }
  saveTabLabels(pages: LivePage[]) {
    // Ordinary tabs have no workgroup slots. Identify duplicates by the live tab id.
    const open = new Map(this.tabs.filter(ordinary).map(t => [t.id, t]))
    const stale = '普通浏览的标签已变化，请重新选择网页'
    if (this.groupId || !Array.isArray(pages) || !open.size || pages.length !== open.size) throw Error(stale)
    const accounts = new Map<string, { profile: string; name: string; color: string }>()
    const edits = pages.map(p => {
      const tab = open.get(p?.id)
      if (!tab || tab.profile !== p.profile || tab.url !== p.url || this.desk.get(p.profile).archived)
        throw Error(stale)
      open.delete(tab.id)
      // Unedited page titles continue following the website.
      const unchanged = !tab.label && !p.account && !p.note && !p.shortName && p.name === pageName(tab.url, tab.title)
      const label = unchanged ? undefined : labelOf(p)
      if (label?.autoTitle && tab.label?.name !== label.name) delete label.autoTitle
      if (label?.account) {
        const { id, name, color } = label.account
        const first = accounts.get(id)
        if (first && (first.profile !== tab.profile || first.name !== name || first.color !== color))
          throw Error('同一账号标签组需要使用相同的环境、简称和颜色')
        accounts.set(id, {profile:tab.profile, name, color})
      }
      return { tab, label, before:tab.label }
    })
    const original = this.targets
    this.restoreOrder(edits.map(e => e.tab))
    for (const e of edits) e.tab.label = e.label
    try { this.changed() }
    catch (error) {
      this.targets = original
      for (const e of edits) e.tab.label = e.before
      throw error
    }
  }
  close(id: string, external = false) {
    const target = this.targets.get(id)
    if (!target) return
    if (target.tab.pinned && !external) throw Error('已固定此页，双击标签取消固定后再关闭')
    if ((target.jobs || target.screenReads) && !external) throw Error('请等待当前任务结束')
    const t = target.tab
    if (!external && /^https?:/.test(t.url) && !t.sleeping) void this.send('close', { id })
    this.closed.push(this.snapshot(t))
    if (this.closed.length > 40) this.closed.shift()
    const list = this.visible
    this.targets.delete(id)
    if (id === this.active) {
      const next = list[list.indexOf(t) + 1] || list[list.indexOf(t) - 1]
      if (next) this.select(next.id)
      else this.open(t.profile, 'internal', home, false, false, '')
    }
  }
  undo() {
    const i = this.closed.findLastIndex((t) => (t.groupId || '') === this.groupId)
    if (i < 0) return
    const [tab] = this.closed.splice(i, 1)
    if (tab.slot && this.visible.some((t) => t.slot === tab.slot)) return
    this.select(this.add(tab).id)
  }
  alignAccountTabs(groups: LiveGroup[]) {
    // Temporary group tabs follow a renamed group, but never acquire a startup slot.
    for (const {tab} of this.targets.values()) {
      if (!tab.tempAccount) continue
      const group = groups.find(g => g.id === tab.groupId)
      const match = !tab.slot && group?.pages.find(p=>p.profile===tab.profile && p.account?.id===tab.tempAccount?.id)
      if (match && match.account) tab.tempAccount = match.account
      else if (tab.slot || !group || !tab.tempAccount.id.startsWith('temp-')) delete tab.tempAccount
    }
    // An ordinary tab can be adopted by a workgroup without reopening the WebView.
    for (const { tab } of this.targets.values()) if (tab.slot && tab.label) delete tab.label
    // The tab strip, Ctrl+Tab, close-neighbour and next session share this order.
    for (const group of groups) {
      const current = this.tabs.filter(t=>t.groupId===group.id)
      if (current.length < 2 || (!group.pages.some(p=>p.account) && !current.some(t=>t.tempAccount))) continue
      const rank = new Map(workspacePages(group,current).map((p,i)=>[p.id,i]))
      const position = (t:Tab)=>rank.get(t.slot || t.id) ?? rank.size
      if (current.some((t,i)=>i>0 && position(t)<position(current[i-1])))
        this.restoreOrder(current.sort((a,b)=>position(a)-position(b)))
    }
  }
  restoreOrder(tabs: Tab[]) {
    // Only replace positions occupied by the restored tabs. Keep unrelated tabs in place.
    const restored = new Set(tabs.map(t => t.id))
    let i = 0
    const ordered = [...this.targets.keys()].map(id => restored.has(id) ? tabs[i++].id : id)
    this.targets = new Map(ordered.map(id => [id, this.targets.get(id)!]))
  }
  move(id: string, before: string) {
    const item = this.targets.get(id)
    if (!item || id === before) return
    const entries = [...this.targets].filter(([key]) => key !== id)
    const index = entries.findIndex(([key]) => key === before)
    entries.splice(index < 0 ? entries.length : index, 0, [id, item])
    this.targets = new Map(entries)
  }
}
