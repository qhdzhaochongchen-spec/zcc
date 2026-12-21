import type { LivePage, State, Tab } from './shared'
import { parseShortcut } from './live-shortcuts'

// A page's live route, not its saved URL, determines its job. Never transfer query strings
// between accounts. Explicit short labels may disambiguate a site's shared root page.
function route(tab: Tab, page?: Pick<LivePage, 'shortName'>) {
  if (tab.mode !== 'internal' || tab.error || tab.login || tab.sleeping || tab.loading ||
      !/^https?:/.test(tab.url) || !URL.canParse(tab.url)) return ''
  const url = new URL(tab.url)
  const path = url.pathname.replace(/\/+$/, '')
  const fragment = /^#!?\//.test(url.hash) ? url.hash.split('?')[0].replace(/\/+$/, '') : ''
  if (!path && !fragment && !page?.shortName) return ''
  if (/\/(?:login|passport|sign-in|oauth|authorize)(?:\/|$)/i.test(path + fragment)) return ''
  // Preserve view selectors, e.g. a product tab and an audience tab on the same dashboard.
  const view = ['tab','route','pageType'].map(k => url.searchParams.get(k))
  return JSON.stringify([url.origin, path, fragment, view, !path && !fragment ? page?.shortName : ''])
}

type SwitchState = Pick<State, 'active' | 'tabs' | 'liveGroups' | 'profiles'>
export type SwitchTarget = { id:string; title:string; owner:string; note?:string }

export function samePageTargets(state: SwitchState) {
  const { tabs, active, liveGroups, profiles } = state
  const current = tabs.find(t => t.id === active)
  const targets: SwitchTarget[] = []
  if (!current) return { targets, reason:'请先打开网页' }
  const pages = liveGroups.find(g => g.id === current.groupId)?.pages || []
  const slots = new Map(pages.map((p,i) => [p.id, { p, i }]))
  const env = new Map(profiles.filter(p => !p.archived).map(p => [p.id,p.name]))
  const ordered = tabs.filter(t => (t.groupId || '') === (current.groupId || '') && env.has(t.profile))
    .map(t => {
      const slot = t.slot && slots.get(t.slot)
      const page = slot && slot.p.profile === t.profile ? slot.p : t.label
      const account = page?.account || t.tempAccount
      return { t, page, account, key:JSON.stringify([t.profile,account?.id || '']), rank:slot ? slot.i : pages.length }
    }).sort((a,b) => a.rank - b.rank)
  const source = ordered.find(r => r.t === current)
  const job = source && route(current,source.page)
  if (!source || !job) return { targets, reason:'当前页面暂不能匹配，请先打开已加载的业务页' }
  const groups = new Map<string, typeof ordered>()
  for (const row of ordered) {
    if (!groups.has(row.key)) groups.set(row.key,[])
    if (route(row.t,row.page) === job) groups.get(row.key)!.push(row)
  }
  const keys = [...groups.keys()]
  const start = keys.indexOf(source.key)
  for (let n = 1; n < keys.length; n++) {
    const rows = groups.get(keys[(start+n)%keys.length])!
    for (const row of rows) {
      // A loose tab in the same profile is not evidence of another account.
      if (row.t.profile === current.profile && (!row.account || !source.account)) continue
      targets.push({
        id: row.t.id,
        title: row.page?.name || row.t.title,
        owner: [...new Set([env.get(row.t.profile), row.account?.name])].filter(Boolean).join(' · '),
        note: row.page?.note,
      })
    }
    if (targets.length) break
  }
  return { targets, reason: targets.length ? '' : '其他账号还没有打开可切换的同类页面' }
}

export function resolveSamePage(state: SwitchState, selected?: string) {
  const { targets, reason } = samePageTargets(state)
  if (!targets.length) throw Error(reason)
  if (selected) {
    if (!targets.some(t => t.id === selected)) throw Error('目标页已变化，请重新选择')
    return selected
  }
  if (targets.length > 1) throw Error('「'+targets[0].owner+'」有多个同类页，请到快捷键面板点选')
  return targets[0].id
}

// WebView2 sends accelerator keys to WPF. Printable text stays in the page.
export function switchShortcutIssue(shortcut: string) {
  if (!shortcut) return ''
  const key = parseShortcut(shortcut)
  if (!key || key.modifiers & 8 || (!(key.modifiers & 3) &&
      !/^(?:F(?:[1-9]|1\d|2[0-4])|Insert|Pause|PageUp|PageDown|Home|End)$/.test(key.shortcut.replace(/^Shift\+/,''))))
    return '请使用功能键或包含 Ctrl、Alt 的组合键'
  if (/^(?:Ctrl\+(?:Shift\+)?(?:T|W|Tab)|Alt\+(?:F4|Tab)|Ctrl\+Alt\+Delete)$/.test(key.shortcut))
    return '这是窗口或标签常用快捷键，请换一个键'
  return ''
}
