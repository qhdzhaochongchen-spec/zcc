import type { State, Tab } from '../shared'

type LoadView = Pick<State, 'tabs' | 'active' | 'liveGroups' | 'profiles' | 'loadBatch'>
type Issue = '失败' | '需登录' | '未加载' | '加载中'

export function pageLoadIssue(tab: Tab): Issue | undefined {
  if (tab.loading || tab.loadState === 'loading') return '加载中'
  if (tab.loadLogin) return '需登录'
  if (tab.error || tab.loadState === 'failed') return '失败'
  if (tab.sleeping) return '未加载'
  // Some assistants use login.html. Never treat a login URL in a query string as the active route.
  if (tab.login || /\/(?:login|sign-in)\.html?$/i.test(tab.url.split(/[?#]/,1)[0])) return '需登录'
}

export function pageLoadStatus(state: LoadView) {
  const active = state.tabs.find(t => t.id === state.active)
  const batch = state.loadBatch
  const selected = batch?.includes(state.active) ? new Set(batch) : undefined
  if (!selected && !active?.groupId) return
  // Only inspect actual web tabs. Do not count intentionally closed pages, or wake any background WebViews.
  const tabs = state.tabs.filter(t => (selected ? selected.has(t.id) : t.groupId === active?.groupId)
    && t.mode === 'internal' && /^https?:\/\//i.test(t.url))
  if (tabs.length < 2) return
  const counts: Record<Issue, number> = { '失败':0, '需登录':0, '未加载':0, '加载中':0 }
  const pending = tabs.flatMap(tab => {
    const status = pageLoadIssue(tab)
    if (!status) return []
    counts[status]++
    const group = tab.groupId ? state.liveGroups.find(g => g.id === tab.groupId) : undefined
    const page = group?.pages.find(p => p.id === tab.slot && p.profile === tab.profile) || tab.label
    const account = page?.account || tab.tempAccount
    const environment = state.profiles.find(p => p.id === tab.profile)?.name
    const owner = [selected && (group?.name || '普通浏览'), environment, account?.name !== environment && account?.name].filter(Boolean).join(' · ')
    const name = page?.name || tab.title || (URL.canParse(tab.url) ? new URL(tab.url).hostname : '网页')
    // Selecting a sleeping failed WebView would already retry it. Require an explicit retry instead.
    return [{ id:tab.id, owner, name, status, canSelect:!tab.sleeping || status !== '失败',
      canRetry:status === '失败' }]
  })
  const ready = tabs.length - pending.length
  const summary = [`已开 ${ready}/${tabs.length}`]
  for (const [name,count] of Object.entries(counts)) if (count) summary.push(count+'页'+name)
  return { pending, ready, total:tabs.length, warning:!!(counts['失败'] || counts['需登录']),
    summary:summary.join(' · '), title:selected ? '恢复网页' : '工作组网页' }
}
