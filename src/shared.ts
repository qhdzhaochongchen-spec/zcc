export function webUrl(value: string) {
  const url = new URL(value.includes('://') ? value : 'https://' + value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error('仅支持 HTTP 和 HTTPS 网页')
  return url.href
}

export type Mode = 'internal' | 'chrome' | 'msedge'
export const newTabUrl = 'https://www.baidu.com/'

export interface Profile {
  id: string
  name: string
  group: string
  color: string
  icon: string
  start: string
  archived: boolean
}

export const colors = ['#185ec5', '#da176c', '#7549bf', '#008173', '#bb5b12', '#416090']
export const icons = ['店', '播', '组', '云', '星', '客', '财', '销']

export function validBadge(value: unknown): value is string {
  return typeof value === 'string' && /^[\p{Script=Han}A-Za-z0-9]{1,2}$/u.test(value)
}

export function validSwatch(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

export interface LivePage {
  id: string
  profile: string
  url: string
  name: string
  account?: { id: string; name: string; color: string }
  shortName?: string
  note?: string
}

export interface LiveGroup {
  id: string
  name: string
  color: string
  icon: string
  pages: LivePage[]
}

export type TabLabel = Pick<LivePage, 'name' | 'shortName' | 'note' | 'account'> & { autoTitle?: boolean }

export interface SavedTab {
  tempAccount?: LivePage['account']
  label?: TabLabel
  groupId?: string
  slot?: string
  profile: string
  url: string
  title?: string
  pinned?: boolean
  realtime?: boolean
  active?: boolean
}

export interface Tab {
  tempAccount?: LivePage['account']
  label?: TabLabel
  groupId?: string
  slot?: string
  id: string
  profile: string
  mode: Mode
  url: string
  title: string
  loading: boolean
  loadState?: 'loading' | 'ready' | 'failed'
  loadLogin?: boolean
  error: string
  pinned: boolean
  realtime: boolean
  sleeping: boolean
  login: boolean
}

export interface Command {
  id: string
  title: string
  effect: 'read' | 'write'
  shortcut: string
  global: boolean
  conflict?: string
}

export interface Tool {
  id: string
  name: string
  description: string
  version: string
  enabled: boolean
  commands: Command[]
  error?: string
}

export interface Log {
  steps?: { label: string; status: string; reason?: string }[]
  scene?: string
  id: number
  title: string
  target: string
  state: string
  result: string
  time: string
}

export interface State {
  liveGroups: LiveGroup[]
  tabs: Tab[]
  active: string
  profiles: Profile[]
  spaces: { name: string; count: number }[]
  loadBatch?: string[]
  previousSession?: {
    count: number
    title: string
    pages: { name: string; profile: string; group: string; key: string; groupId: string; profileId: string; accountId: string; account: string }[]
  }
  closed: number
  bound: string
  tools: Tool[]
  logs: Log[]
  running: number
  problems: string[]
  samePageKey?: Command
}

export type Action =
  | 'batchProfiles'
  | 'retryLoad'
  | 'samePage'
  | 'saveGroup'
  | 'changeGroupPages'
  | 'saveTabLabels'
  | 'mergeAccountTabs'
  | 'undoTabMerge'
  | 'newAccountTab'
  | 'detachTemporary'
  | 'reopenPage'
  | 'enterGroup'
  | 'deleteGroup'
  | 'closeGroup'
  | 'closeTemporary'
  | 'deskHome'
  | 'get'
  | 'bounds'
  | 'open'
  | 'select'
  | 'close'
  | 'navigate'
  | 'back'
  | 'forward'
  | 'reload'
  | 'run'
  | 'enable'
  | 'shortcut'
  | 'scan'
  | 'profile'
  | 'editProfile'
  | 'archive'
  | 'deleteProfile'
  | 'pin'
  | 'realtime'
  | 'duplicate'
  | 'undo'
  | 'move'
  | 'sleep'
  | 'space'
  | 'resumeSession'
  | 'restore'
  | 'forget'
  | 'bindTab'
  | 'focus'

export interface Bridge {
  resources?: (request: import('./resources').ResourceRequest, progress?: (step: string) => void) => Promise<import('./resources').ResourceResult>
  pageTool?: (request: import('./page-tool-library').PageRequest) => Promise<string[] | string>
  exportPageTool?: (text: string) => Promise<string | null>
  exportWorkspace?: (text: string) => Promise<string | null>
  exportReport?: (kind: string, format: string, text: string) => Promise<string | null>
  savePriceImage?: (data: { name: string; png: string; audit: string }) => Promise<string | null>
  watchNotice?: (fn: (message: string) => void) => void
  embedded?: boolean
  windowFrame?: {
    maximized: boolean
    run: (action: 'ready' | 'minimize' | 'toggle' | 'close') => Promise<unknown>
  }
  nativeEdge?: boolean
  call: (action: Action, data?: Record<string, unknown>) => Promise<void>
  watch: (fn: (state: State) => void) => void
}

declare global {
  interface Window {
    workbench: Bridge
  }
}
