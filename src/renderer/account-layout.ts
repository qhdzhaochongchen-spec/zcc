import type { LiveGroup, LivePage, Tab } from '../shared'
import { pageName } from './live'
import type { InsertSide } from './use-tab-merge'

export const labelColors = ['#285eea','#f18522','#008779','#8656db','#d53773','#39738f','#c23e36']

// Ordinary labels belong to the open tab. Only a workgroup can turn a temporary tab into a saved slot.
export function ordinaryPage(t: Tab): LivePage | undefined {
  if (t.groupId || t.mode !== 'internal' || !/^https?:/.test(t.url)) return
  return {id:t.id, profile:t.profile, url:t.url, name:pageName(t.url,t.title), ...t.label}
}

// The editor needs the live tab id for temporary pages, even for two copies of one URL.
export type LayoutPage = LivePage & { temporary?: boolean }
export function workspacePages(group:LiveGroup, tabs:Tab[]): LayoutPage[] {
  const pages:LayoutPage[]=[...group.pages]
  const open=tabs.filter(t=>t.groupId===group.id)
  const accounts=new Map(group.pages.map(p=>[p.id,p.account?.id]))
  open.forEach((t,i)=>{
    if(t.slot || t.mode!=='internal' || !/^https?:\/\//i.test(t.url)) return
    const page:LayoutPage={id:t.id,profile:t.profile,url:t.url,name:pageName(t.url,t.title).replace(/[\x00-\x1f]/g,' '),
      ...t.label,account:t.tempAccount,temporary:true}
    // Respect manual placement among siblings. Newly opened account pages follow the last member.
    const member=(p:LivePage)=>p.profile===t.profile && p.account?.id===page.account?.id
    const tail=page.account ? pages.findLastIndex(member) : -1
    const next=open.find((s,j)=>j>i && s.slot && (tail<0 || accounts.get(s.slot)===page.account?.id))
    const at=next ? pages.findIndex(p=>p.id===next.slot) : -1
    pages.splice(at>=0 ? at : tail>=0 ? tail+1 : pages.length,0,page)
  })
  return pages
}

export function splitLayout(pages:LayoutPage[], promote:string[] = []) {
  const saved:LivePage[]=[]
  const temporary:(LivePage & {index:number})[]=[]
  pages.forEach(({temporary:temp,...page},index)=>{
    if (temp && !promote.includes(page.id)) temporary.push({...page,index})
    else saved.push(page)
  })
  return {saved,temporary}
}

export function mergeLabels(pages: LivePage[], source: Tab, target: Tab) {
  if (source.id === target.id || source.profile !== target.profile ||
      (source.groupId || '') !== (target.groupId || '') ||
      ![source,target].every(t => t.mode === 'internal' && /^https?:/.test(t.url))) return
  const resolve = (t: Tab) => pages.find(p => p.id === (t.slot || t.id) && p.profile === t.profile)
  const from = resolve(source), to = resolve(target)
  if (!from || !to || from.id === to.id) throw Error('标签已变化，请重新选择网页')
  if (from.account && from.account.id === to.account?.id) return
  const {sets,loose} = accountLayout(pages)
  const account = to.account || from.account
  if (!account) {
    const names = new Set(sets.map(rows=>rows[0].account!.name))
    let n = 1
    while (names.has('组'+n)) n++
    const color = labelColors.find(c=>!sets.some(rows=>rows[0].account?.color===c)) || labelColors[sets.length % labelColors.length]
    const created = {id:crypto.randomUUID(), name:'组'+n, color}
    sets.push([{...to,account:created}, {...from,account:created}])
  } else {
    // Drop a page, never the rest of its source account. Keep the receiving order and custom name.
    if (to.account && from.account) {
      const index = sets.findIndex(rows=>rows[0].account?.id===from.account!.id)
      sets[index] = sets[index].filter(p=>p.id!==from.id)
    }
    const members = sets.find(rows=>rows[0]?.account?.id===account.id)!
    members.push({...(to.account ? from : to),account})
  }
  return [...sets.flat(),...loose.filter(p=>p.id!==from.id && p.id!==to.id)]
}

// Page ids are stable workspace slots. Open tab ids only live until the tab closes.
export function accountLayout(pages: LayoutPage[]) {
  const groups = new Map<string, LayoutPage[]>()
  const loose: LayoutPage[] = []
  for (const page of pages) {
    if (!page.account) {
      loose.push(page)
      continue
    }
    const id = page.account.id
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(page)
  }
  return { sets: [...groups.values()], loose }
}

export type MoveKind = 'account' | 'page'

// A center drop and the existing arrow buttons keep their original swap direction.
function moveRow<T>(rows: T[], from: number, to: number, side?: InsertSide) {
  const index = side ? to + Number(side === 'after') - Number(from < to) : to
  if (index === from) return false
  rows.splice(index, 0, ...rows.splice(from, 1))
  return true
}

export function moveInLayout(pages: LivePage[], source: string, target: string, kind: MoveKind, side?: InsertSide) {
  const from = pages.findIndex(p => p.id === source)
  const to = pages.findIndex(p => p.id === target)
  if (from < 0 || to < 0 || from === to) return
  if (kind === 'page') {
    if (!pages[from].account || pages[from].account?.id !== pages[to].account?.id) return
    const result = [...pages]
    if (moveRow(result, from, to, side)) return result
    return
  }
  // Move whole clusters, treating each independent page as a one-page block.
  const blocks = new Map<string, LivePage[]>()
  const key = (p:LivePage) => p.account ? 'group:' + p.account.id : 'page:' + p.id
  for (const p of pages) {
    if (!blocks.has(key(p))) blocks.set(key(p), [])
    blocks.get(key(p))!.push(p)
  }
  const keys = [...blocks.keys()]
  const start = keys.indexOf(key(pages[from])), end = keys.indexOf(key(pages[to]))
  if (start !== end && moveRow(keys, start, end, side)) return keys.flatMap(k => blocks.get(k)!)
}

export function detachPage(pages: LivePage[], id: string) {
  const page = pages.find(p => p.id === id)
  if (!page?.account) return
  const result = pages.filter(p => p !== page)
  const last = pages.findLastIndex(p => p.account?.id === page.account?.id)
  // The released tab sits immediately after the remaining group.
  result.splice(last, 0, {...page, account:undefined})
  return result
}
