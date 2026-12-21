import { colors, icons, type LiveGroup, type Profile } from '../../src/shared'
import { arkBrands, arkPages, starterKey, starterSites } from '../../src/starter-sites'
import type { store } from './tabs'

const combinedKey = 'bole:starter-live-with-shop:v1'
const arkKey = 'bole:starter-ark-accounts:v1'

// 0.7.1 recorded the two profile IDs, not the group IDs. Only the exact original
// pair is safe to combine. Never replace an edited group or reopen a deleted one.
function includeShopPages(groups: LiveGroup[], accounts: Profile[], assigned: string[]) {
  if (!assigned[0] || !assigned[1] || assigned[0] === assigned[1]) return false
  const [live, shop] = starterSites.map((preset, index) => {
    const id = assigned[index]
    if (!accounts.some(p => p.id === id && !p.archived)) return
    return groups.find(g => g.name === preset.name && g.icon === preset.icon && g.color === preset.color &&
      g.pages.length === preset.pages.length && g.pages.every((p, i) =>
        p.profile === id && p.name === preset.pages[i].name && p.url === preset.pages[i].url))
  })
  if (!live || !shop) return false
  // Each group owns its slots and tabs. Only the shop login partition is shared.
  live.pages.push(...shop.pages.map(p => ({ ...p, id: crypto.randomUUID() })))
  return true
}

// Runs once per local workspace. WebView2 partitions sign-ins by profile ID, not by display name.
export function installStarters(db: typeof store) {
  installLiveAndShop(db)
  if (db.get(arkKey, false)) return
  const accounts = db.get<Profile[]>('accounts', [])
  const groups = db.get<LiveGroup[]>('liveGroups', [])
  // Do not bind to a pre-existing login just because its label matches a brand.
  function available(base: string, rows: { name: string }[], suffix: string) {
    let name = base
    for (let n = 1; rows.some(r => r.name === name); n++)
      name = base + '（' + suffix + (n === 1 ? '' : n) + '）'
    return name
  }
  const group: LiveGroup = {
    id: crypto.randomUUID(), name: available('方舟', groups, '预设'), icon: '舟', color: '#2460ef', pages: [],
  }
  const added: Profile[] = []
  for (const { name, color } of arkBrands) {
    const profile = crypto.randomUUID()
    added.push({
      id: profile, name: available(name, accounts, '方舟'), group: group.name,
      icon: name.slice(0, 2), color, start: arkPages[0].url, archived: false,
    })
    const account = { id: crypto.randomUUID(), name, color }
    for (const page of arkPages)
      group.pages.push({ ...page, id: crypto.randomUUID(), profile, account: { ...account } })
  }
  try {
    db.set('accounts', [...accounts, ...added])
    db.set('liveGroups', [...groups, group])
    db.set(arkKey, true)
  } catch (error) {
    // Revert an incomplete first run (e.g. storage quota) without locking out existing workspaces.
    db.set('accounts', accounts)
    db.set('liveGroups', groups)
    console.warn('方舟分组未写入', error)
  }
}

function installLiveAndShop(db: typeof store) {
  if (db.get(combinedKey, false)) return
  const installed = db.get<string[] | null>(starterKey, null)
  const accounts = db.get<Profile[]>('accounts', [])
  const groups = db.get<LiveGroup[]>('liveGroups', [])
  if (installed) {
    if (includeShopPages(groups, accounts, installed)) db.set('liveGroups', groups)
    db.set(combinedKey, true)
    return
  }
  const extra: LiveGroup[] = []
  const assigned: string[] = []
  function create(name: string) {
    const index = accounts.length
    const id = 'edge-' + (index + 1)
    const profile: Profile = {
      id: accounts.some(p => p.id === id) ? crypto.randomUUID() : id,
      name, group: '', start: '', archived: false,
      color: colors[index % colors.length], icon: icons[index % icons.length],
    }
    accounts.push(profile)
    return profile
  }
  for (const [index, preset] of starterSites.entries()) {
    const existing = groups.find(g => g.name === preset.name)
    if (existing) {
      // Do not guess the environment of an existing multi-account group.
      const ids = new Set(existing.pages.map(p => p.profile))
      assigned.push(ids.size === 1 ? existing.pages[0].profile : '')
      continue
    }
    const named = accounts.find(p => p.name === preset.name)
    if (named && (named.archived || assigned.includes(named.id))) {
      assigned.push('')
      continue
    }
    let profile = named
    if (!profile) {
      // 0.7.0 may have created a profile whose internal ID is literally “环境 2”.
      const unused = accounts.find(p => p.name === '环境 ' + (index + 1) && !p.archived &&
        !p.start && !p.group && !assigned.includes(p.id) &&
        !groups.some(g => g.pages.some(page => page.profile === p.id)))
      profile = unused || create(preset.name)
      Object.assign(profile, { name: preset.name, icon: preset.icon, color: preset.color, start: preset.pages[0].url })
    }
    const id = profile.id
    assigned.push(id)
    extra.push({
      id: crypto.randomUUID(), name: preset.name, icon: preset.icon, color: preset.color,
      pages: preset.pages.map(page => ({ ...page, profile: id, id: crypto.randomUUID() })),
    })
  }
  while (accounts.length < 3) {
    let n = accounts.length + 1
    while (accounts.some(p => p.name === '环境 ' + n)) n++
    create('环境 ' + n)
  }
  db.set('accounts', accounts)
  includeShopPages(extra, accounts, assigned)
  if (extra.length) db.set('liveGroups', [...groups, ...extra])
  // The marker also binds additional homepage links to stable IDs after renaming.
  db.set(starterKey, assigned)
  db.set(combinedKey, true)
}
