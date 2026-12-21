import { colors, validBadge, validSwatch, webUrl, type LiveGroup, type LivePage, type Tab } from '../shared'
import type { Browsers, Target } from './browser'
import type { Workspace } from './workspace'
import type { Store } from './store'

function nameOf(input: string) {
  const name = input.trim()
  if (!name || name.length > 24 || /[\x00-\x1f]/.test(name))
    throw Error('请输入 1～24 字的有效名称')
  return name
}

function label(input: string | undefined, limit: number) {
  const value = input?.trim() || ''
  if (value.length > limit || /[\x00-\x1f]/.test(value))
    throw Error('请输入不超过 ' + limit + ' 字的有效标签或备注')
  return value
}

type GroupBrowser = Pick<Browsers, 'tabs' | 'select' | 'groupId' | 'lab' | 'wake' | 'restorePage' | 'close' | 'forgetGroup' | 'unbind'> & {
  targets: ReadonlyMap<string, Pick<Target, 'tab' | 'used' | 'jobs'> & {screenReads?:number}>
  open(profile: string, mode: 'internal', url: string, pinned: boolean, realtime: boolean, group: string): void
}
export class LiveGroups {
  list: LiveGroup[]
  constructor(
    private db: Pick<Store, 'get' | 'set'>,
    private desk: Workspace,
    private browser: GroupBrowser,
  ) {
    this.list = db.get('liveGroups', [])
  }

  private inUse(id: string) {
    const target = this.browser.targets.get(id)
    return !!(target?.jobs || target?.screenReads)
  }

  get(id: string) {
    const group = this.list.find((g) => g.id === id)
    if (!group) throw Error('工作组不存在')
    return group
  }

  save(input: LiveGroup, focus: boolean, layout: boolean | {removed: ReadonlySet<string>} = false) {
    const old = input.id ? this.get(input.id) : undefined
    // A home-page edit targets a group by id even while another group is active.
    // Only the tab strip requires the edited group to be the currently visible one.
    if (layout && (!old || (layout===true && this.browser.groupId !== old.id))) throw Error('工作组已切换，请重新编辑')
    const name = nameOf(input.name)
    if (this.list.some((g) => g !== old && g.name === name)) throw Error('工作组名称已使用')
    if (!input.pages.length) throw Error('请至少添加一个网页')
    const keys = new Set<string>()
    const accounts = new Map<string, LivePage>()
    const bindings = new Map<Tab, string>()
    const pages = input.pages.map((p) => {
      if (this.desk.get(p.profile).archived) throw Error('请先恢复已归档环境')
      if (!p.url.trim()) throw Error('请填写网页地址')
      const url = p.url === 'ccc://lab' ? p.url : webUrl(p.url.trim())
      const key = JSON.stringify([p.profile, url])
      if (keys.has(key)) throw Error('同一环境下的网页不能重复添加')
      keys.add(key)
      const same = old?.pages.find((x) => x.profile === p.profile && x.url === url)
      const page: LivePage = { id: same?.id || crypto.randomUUID(), profile: p.profile, url, name: nameOf(p.name) }
      const shortName = label(p.shortName, 4)
      const note = label(p.note, 60)
      if (shortName) page.shortName = shortName
      if (note) page.note = note
      // A shortcut explicitly moved to another login in the workgroup editor leaves its old account.
      const moved = !layout && old?.pages.some(x => x.id === p.id && x.profile !== p.profile)
      if (p.account && !moved) {
        const id = label(p.account.id, 80)
        const name = label(p.account.name, 4)
        const color = p.account.color
        if (!id || !name || !/^#[0-9a-f]{6}$/i.test(color)) throw Error('请填写账号简称并选择有效颜色')
        const first = accounts.get(id)
        if (first && (first.profile !== p.profile || first.account?.name !== name || first.account.color !== color))
          throw Error('同一账号标签组需要使用相同的环境、简称和颜色')
        page.account = { id, name, color }
        accounts.set(id, page)
      }
      if (layout && p.id && p.id !== same?.id) {
        // A transient page may have navigated or closed while the layout editor was open.
        const tab = this.browser.targets.get(p.id)?.tab
        if (same || !tab || tab.slot || tab.groupId !== input.id || tab.mode !== 'internal' ||
            tab.profile !== p.profile || tab.url !== url)
          throw Error('所选标签已变化，请重新选择网页')
        bindings.set(tab, page.id)
      }
      return page
    })
    const id = old?.id || crypto.randomUUID()
    const group = {
      id,
      name,
      pages,
      color: validSwatch(input.color) ? input.color : colors[0],
      icon: validBadge(input.icon) ? input.icon : '播',
    }
    if (layout && old?.pages.some(p => !pages.some(x => x.id === p.id) &&
        (layout===true || !layout.removed.has(p.id))))
      throw Error('工作组网页已变化，请重新编辑标签')
    if (!layout && this.browser.tabs.some((t) => t.groupId === id && this.inUse(t.id)))
      throw Error('请等待工作组内的任务结束')
    const updated = old ? this.list.map((g) => (g === old ? group : g)) : [...this.list, group]
    this.db.set('liveGroups', updated)
    this.list = updated
    if (layout) {
      for (const [tab, slot] of bindings) tab.slot = slot
      return
    }
    for (const t of this.browser.tabs) {
      if (t.groupId === id && t.slot && !pages.some((p) => p.id === t.slot)) {
        // Keep the actual page and any unsaved input when removing its shortcut.
        this.browser.unbind(t.id)
        t.groupId = t.slot = undefined
      }
    }
    if (focus) this.enter(id, undefined, input.pages)
  }

  undoLayout(before: LiveGroup, expected: LiveGroup) {
    if (this.get(before.id) !== expected || this.browser.groupId !== before.id)
      throw Error('工作组已变化，无法撤销这次合并')
    const next = this.list.map(g=>g===expected ? before : g)
    this.db.set('liveGroups', next)
    this.list = next
  }

  home() {
    const b = this.browser
    const home = b.tabs.find((t) => !t.groupId && t.url === 'bole://home')
    if (home) b.select(home.id)
    else
      void b.open(
        this.desk.profiles.find((p) => !p.archived)!.id,
        'internal',
        'bole://home',
        false,
        false,
        '',
      )
  }

  enter(id: string, slot?: string, sources?: LivePage[]) {
    const b = this.browser
    if (!id) {
      const recent = this.recent('')
      if (recent) b.select(recent.id)
      else this.home()
      return
    }
    const group = this.get(id)
    const pages = group.pages.filter((p) => !slot || p.id === slot)
    if (!pages.length) throw Error('网页已从工作组移除')
    for (const p of pages) {
      if (this.desk.get(p.profile).archived) throw Error('请先恢复账号环境')
    }
    const recent = this.recent(id)
    const tabs = pages.map((p, i) => this.ensure(id, p, sources?.[i]?.id))
    const selected = !slot && recent && (!sources || tabs.includes(recent)) ? recent : tabs[0]
    b.select(selected.id)
    for (const tab of tabs) b.wake(tab)
  }

  private recent(id: string) {
    return [...this.browser.targets.values()]
      .filter((t) => (t.tab.groupId || '') === id)
      .sort((a, b) => b.used - a.used)[0]?.tab
  }

  private ensure(id: string, p: LivePage, sourceId?: string): Tab {
    const b = this.browser
    const assigned = b.tabs.find((t) => t.groupId === id && t.slot === p.id)
    if (assigned) return assigned
    const matches = b.tabs.filter(
      (t) =>
        !t.slot &&
        t.mode === 'internal' &&
        t.profile === p.profile &&
        t.url === (p.url === 'ccc://lab' ? b.lab : p.url),
    )
    const tab =
      matches.find((t) => t.id === sourceId && (!t.groupId || t.groupId === id)) ||
      matches.find((t) => t.groupId === id) ||
      matches.find((t) => !t.groupId)
    if (tab) {
      if (!tab.groupId && this.inUse(tab.id)) return b.restorePage(p, id)
      if (!tab.groupId) b.unbind(tab.id)
      tab.groupId = id
      tab.slot = p.id
      return tab
    }
    return b.restorePage(p, id)
  }

  reopen(id: string, slot: string) {
    const page = this.get(id).pages.find((p) => p.id === slot)
    if (!page) throw Error('网页已从工作组移除')
    const b = this.browser
    const old = b.tabs.find((t) => t.groupId === id && t.slot === slot)
    if (old) {
      if (old.error && old.pinned) throw Error('请先取消固定再重新打开此页')
      if (this.inUse(old.id)) throw Error('请等待当前页面的任务结束')
      b.unbind(old.id)
      old.slot = undefined
      if (old.error) {
        b.close(old.id)
      } else {
        old.groupId = undefined
      }
    }
    this.enter(id, slot)
  }

  finish(id: string, remove: boolean) {
    this.get(id)
    const b = this.browser
    const all = b.tabs.filter((t) => t.groupId === id)
    const tabs = remove ? all : all.filter(t=>!t.pinned)
    if (!remove && all.length && !tabs.length) throw Error('该工作组的标签均已固定')
    if (tabs.some((t) => this.inUse(t.id))) throw Error('请等待工作组内的任务结束')
    if (remove) {
      const next = this.list.filter((g) => g.id !== id)
      this.db.set('liveGroups', next)
      this.list = next
      for (const t of tabs) t.groupId = t.slot = undefined
    } else {
      if (b.groupId === id && all.length === tabs.length) this.home()
      for (const t of tabs) b.close(t.id)
    }
    if (remove || all.length === tabs.length) b.forgetGroup(id)
  }
}
