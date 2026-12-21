import { colors, icons, type Profile, type SavedTab } from '../shared'
import type { Store } from './store'
import { webUrl } from '../shared'
import { previewProfiles } from '../batch-profiles'

interface Space {
  name: string
  tabs: SavedTab[]
}
function label(input: string, max = 24) {
  const s = input.trim()
  if (!s || s.length > max || /[\u0000-\u001f]/.test(s))
    throw Error('请输入有效名称，最多 ' + max + ' 字')
  return s
}

export class Workspace {
  profiles: Profile[]
  spaces: Space[]
  constructor(private db: Pick<Store, 'get' | 'set'>) {
    const ids = db.get('profiles', ['默认环境', '环境 2'])
    this.profiles = db.get(
      'accounts',
      ids.map((id: string, i: number) => this.defaults(id, i)),
    )
    this.spaces = db.get('spaces', [])
  }
  private defaults(id: string, index: number): Profile {
    return {
      id,
      name: id,
      color: colors[index % colors.length],
      icon: icons[index % icons.length],
      group: '',
      start: '',
      archived: false,
    }
  }
  get(id: string) {
    const profile = this.profiles.find((p) => p.id === id)
    if (!profile) throw Error('环境不存在')
    return profile
  }
  add(data?: Profile) {
    let n = this.profiles.length + 1
    while (this.profiles.some((p) => p.name === '环境 ' + n || p.id === '环境 ' + n)) n++
    // Names can be reused after deletion, but a browser profile and its local records must never be reused.
    const profile = {...this.defaults(crypto.randomUUID(), this.profiles.length),name:'环境 ' + n}
    if (data !== undefined) Object.assign(profile, this.settings(data))
    this.db.set('accounts', [...this.profiles, profile])
    this.profiles.push(profile)
  }
  addBatch(text: string) {
    const rows = previewProfiles(text, this.profiles)
    if (!rows.length) throw Error('请粘贴环境清单')
    const invalid = rows.find(row => row.error)
    if (invalid) throw Error('第 ' + invalid.line + ' 行：' + invalid.error)
    const added = rows.map(({name, color, icon}, i) => ({
      ...this.defaults(crypto.randomUUID(), this.profiles.length + i), name, color, icon,
    }))
    this.db.set('accounts', [...this.profiles, ...added])
    for (const profile of added) this.profiles.push(profile)
  }
  private settings(data: Profile, profile?: Profile) {
    const name = label(data.name)
    if (this.profiles.some((p) => p !== profile && p.name === name)) throw Error('环境名称已使用')
    // An edit can keep the custom swatch or short label saved in a batch.
    if ((!colors.includes(data.color) && !(profile && profile.color === data.color)) ||
        (!icons.includes(data.icon) && !(profile && profile.icon === data.icon))) throw Error('无效的颜色或图标')
    const group = data.group.trim() ? label(data.group, 16) : ''
    const start = data.start.trim() ? webUrl(data.start.trim()) : ''
    return { name, group, start, color: data.color, icon: data.icon }
  }
  edit(data: Profile) {
    const profile = this.get(data.id)
    const updated = { ...profile, ...this.settings(data, profile) }
    this.db.set('accounts', this.profiles.map((p) => p === profile ? updated : p))
    Object.assign(profile, updated)
  }
  archive(id: string, open: boolean) {
    const p = this.get(id)
    if (!p.archived && open) throw Error('请先关闭此环境的标签')
    if (!p.archived && this.profiles.filter((p) => !p.archived).length === 1)
      throw Error('请保留一个可用环境')
    p.archived = !p.archived
    this.db.set('accounts', this.profiles)
  }
  removeProfile(id:string) {
    this.get(id)
    const accounts=this.profiles.filter(p=>p.id!==id)
    if(!accounts.some(p=>!p.archived)) throw Error('请至少保留一个可用环境')
    const spaces=this.spaces.map(s=>({...s,tabs:s.tabs.filter(t=>t.profile!==id)})).filter(s=>s.tabs.length)
    this.db.set('accounts',accounts)
    this.profiles=accounts
    this.db.set('spaces',spaces)
    this.spaces=spaces
  }
  save(input: string, tabs: SavedTab[]) {
    const name = label(input)
    if (!tabs.length) throw Error('请先打开网页标签')
    if (this.spaces.some((s) => s.name === name)) throw Error('工作区名称已使用')
    this.spaces.push({ name, tabs })
    this.db.set('spaces', this.spaces)
  }
  forget(name: string) {
    this.spaces = this.spaces.filter((s) => s.name !== name)
    this.db.set('spaces', this.spaces)
  }
  valid(tabs: SavedTab[]) {
    return tabs.filter((t) => {
      if (!this.profiles.some((p) => p.id === t.profile && !p.archived)) return false
      if (t.url === 'ccc://lab' || t.url === 'bole://home') return true
      if (!URL.canParse(t.url)) return false
      const url = new URL(t.url)
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
    })
  }
}
