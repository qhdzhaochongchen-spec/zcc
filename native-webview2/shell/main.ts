import { createApp } from 'vue'
import App from '../../src/renderer/App.vue'
import '../../src/renderer/style.css'
import '../../src/renderer/design.css'
import { initPalette } from '../../src/renderer/palette'
import { Workspace } from '../../src/main/workspace'
import { LiveGroups } from '../../src/main/live-groups'
import { parsePageTool } from '../../src/page-tool'
import { authorized, type PageRequest } from '../../src/page-tool-library'
import { parseTemplate } from '../../src/workspace-template'
import {
  colors,
  icons,
  type Action,
  type Profile,
  type SavedTab,
  type State,
} from '../../src/shared'
import { EdgeTabs, home, store, type Send } from './tabs'
import { PreviousSession } from './session'
import { TabGroups } from './tab-groups'
import { Tools } from './tools'

const host = (window as any).chrome.webview
const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>()
let serial = 0
const send: Send = (op, data = {}) => new Promise((resolve, reject) => {
  pending.set(++serial, { resolve, reject })
  host.postMessage({ op, serial, ...data })
})

let onEvent = (_message: any) => {}
host.addEventListener('message', ({ data }: MessageEvent) => {
  if (!data.serial) return onEvent(data)
  const request = pending.get(data.serial)
  pending.delete(data.serial)
  if (data.error) request?.reject(Error(data.error))
  else request?.resolve(data.result)
})

async function start() {
  const init = await send('init', { importLegacy: !localStorage.getItem('accounts') })
  if (!localStorage.getItem('accounts')) {
    const accounts: Profile[] = Array.from({ length: init.count }, (_, i) => ({
      id: 'edge-' + (i + 1), name: '环境 ' + (i + 1), group: '', start: '', archived: false,
      color: colors[i % colors.length], icon: icons[i % icons.length],
    }))
    const old = init.legacy || {}
    for (const profile of old.accounts || []) {
      if (accounts.some((item) => item.name === profile.name)) profile.name += ' · 旧版'
      accounts.push(profile)
    }
    store.set('liveGroups', old.liveGroups || [])
    store.set('spaces', old.spaces || [])
    store.set('accounts', accounts)
  }

  let watch = (_state: State) => {}
  const desk = new Workspace(store)
  const tabs = new EdgeTabs(desk, send, changed, init.embedded)
  const live = new LiveGroups(store, desk, tabs)
  const tabGroups = new TabGroups(tabs, live)
  const saved = store.get<(SavedTab & { id: string })[]>('pages', [])
  const session = new PreviousSession(store, desk, live, tabs, saved)
  const tools = new Tools(tabs, send, changed)

  function publish() {
    watch({
      tabs: tabs.tabs,
      liveGroups: live.list,
      active: tabs.active,
      profiles: desk.profiles,
      spaces: desk.spaces.map((space) => ({ name: space.name, count: space.tabs.length })),
      previousSession: session.view(),
      closed: tabs.closed.length,
      bound: tabs.bound,
      tools: tools.list,
      logs: tools.logs,
      running: tools.running,
      problems: tools.problems,
      samePageKey: tools.samePageKey,
    })
  }
  function changed() { publish() }

  function requireTab(id: string) {
    const tab = tabs.targets.get(id)?.tab
    if (!tab) throw Error('网页已关闭，请重新选择')
    return tab
  }

  async function dispatch(action: Action, data: any = {}) {
    const current = tabs.current
    switch (action) {
      case 'deskHome': live.home(); break
      case 'changeGroupPages': tabGroups.changePages(data); break
      case 'saveGroup':
        if (data.layout === true && Array.isArray(data.temporary)) tabGroups.saveLayout(data.item, data.temporary)
        else live.save(data.item, data.enter, data.layout === true)
        break
      case 'saveTabLabels': tabs.saveTabLabels(data.pages); break
      case 'mergeAccountTabs': tabGroups.merge(data.source, data.target); break
      case 'undoTabMerge': tabGroups.undo(); break
      case 'newAccountTab': tabGroups.open(data.id); break
      case 'detachTemporary': { const tab = requireTab(data.id); if (tab.groupId && !tab.slot) delete tab.tempAccount; break }
      case 'enterGroup': live.enter(data.id, data.slot); break
      case 'closeGroup': session.closing(() => live.finish(data.id, false), data.id); break
      case 'closeTemporary': session.closeTemporary(data.groupId, data.ids); break
      case 'deleteGroup': live.finish(data.id, true); break
      case 'resumeSession': session.resume(data.keys); break
      case 'batchProfiles': desk.addBatch(data.text); break
      case 'retryLoad': throw Error('公开版请直接重新打开网页')
      case 'reopenPage': live.reopen(data.id, data.slot); break
      case 'profile': desk.add(data.item); break
      case 'editProfile': desk.edit(data.item); break
      case 'deleteProfile': {
        if (data.confirmed !== true) throw Error('请先确认删除环境')
        const id = data.id as string
        const fallback = desk.profiles.find((profile) => !profile.archived && profile.id !== id)
        if (!fallback) throw Error('请至少保留一个可用环境')
        await send('deleteProfile', { profile: id, confirmed: true })
        for (const tab of tabs.tabs) if (tab.profile === id) tab.profile = fallback.id
        desk.removeProfile(id)
        session.forgetProfile(id)
        break
      }
      case 'archive': desk.archive(data.id, tabs.tabs.some((tab) => tab.profile === data.id)); break
      case 'open': tabs.open(data.profile, 'internal', data.url || home); break
      case 'navigate':
        if (!current) throw Error('没有当前网页')
        await send('navigate', { id: current.id, url: data.url })
        break
      case 'focus': if (current) tabs.select(current.id); break
      case 'select': tabs.select(data.id); break
      case 'close': session.closing(() => tabs.close(data.id), data.groupId); break
      case 'undo': tabs.undo(); break
      case 'duplicate': tabGroups.duplicate(data.id); break
      case 'move': tabs.move(data.id, data.before); break
      case 'pin': { const tab = requireTab(data.id); if (tab.url !== home) tab.pinned = !tab.pinned; break }
      case 'realtime': { const tab = requireTab(data.id); tab.realtime = data.enabled === true; if (tab.realtime) tabs.wake(tab); break }
      case 'space': desk.save(data.name, tabs.visible.filter((tab) => tab.url !== home).map((tab) => tabs.snapshot(tab))); break
      case 'forget': desk.forget(data.name); break
      case 'restore': {
        const rows = desk.spaces.find((space) => space.name === data.name)?.tabs || []
        const added = rows.map((tab) => tabs.add(tab))
        if (added.length) tabs.select(added[0].id)
        for (const tab of added) if (tab.pinned || tab.realtime) tabs.wake(tab)
        break
      }
      case 'bindTab': tabs.bound = data.id || ''; break
      case 'scan': await tools.scan(); break
      case 'enable': {
        const tool = tools.list.find((candidate) => candidate.id === data.id)
        if (!tool) throw Error('工具不存在')
        tool.enabled = data.enabled === true
        store.set('enabled:' + tool.id, tool.enabled)
        await tools.register()
        break
      }
      case 'shortcut': await tools.shortcut(data.id, data.shortcut, data.global === true); break
      case 'run': return tools.run(data.id)
      case 'back': case 'forward': case 'reload': if (current) await send(action, { id: current.id }); break
      case 'get': break
      default: throw Error('公开版暂不包含该业务工具')
    }
    changed()
  }

  async function runPageTool(request: PageRequest): Promise<string[] | string> {
    const tool = authorized(request, tabs.current)
    const target = tabs.currentTarget
    if (!target) throw Error('请先选择当前网页')
    const revision = target.revision
    const result = await send('pageTool', {
      id: target.tab.id, profile: target.tab.profile, url: target.tab.url,
      origin: request.origin, kind: request.kind,
      fields: request.kind === 'read' ? tool.fields.map(({ type, value }) => ({ type, value })) : [],
    })
    if (tabs.currentTarget !== target || target.revision !== revision) throw Error('网页已变化，请重新操作')
    return result
  }

  async function exportText(text: string, kind: string, format: string) {
    return send('exportReport', { kind, format, text })
  }

  window.workbench = {
    windowFrame: init.mergedFrame ? { maximized: init.maximized, run: (frameAction) => send('windowFrame', { action: frameAction }) } : undefined,
    pageTool: init.embedded ? runPageTool : undefined,
    exportPageTool: init.embedded ? (text) => exportText(JSON.stringify(parsePageTool(text), null, 2), 'page-tool', 'boleplugin') : undefined,
    exportWorkspace: init.embedded ? (text) => exportText(JSON.stringify(parseTemplate(text), null, 2), 'workspace-template', 'bolegroup') : undefined,
    resources: init.embedded ? (request) => send('resources', request) : undefined,
    savePriceImage: init.embedded ? (data) => send('savePricePng', data) : undefined,
    nativeEdge: true,
    embedded: init.embedded,
    exportReport: init.embedded ? exportText : undefined,
    call: async (action: Action, data?: Record<string, unknown>) => { await dispatch(action, data) },
    watch: (fn) => { watch = fn; publish() },
    watchNotice: () => {},
  }

  const initial = session.startup(saved, init.links || [])
  for (const tab of initial) {
    const added = tabs.add(tab)
    if (tab.active) tabs.select(added.id)
  }
  if (!tabs.current) live.home()
  await tools.scan()
  publish()
  createApp(App).mount('#app')
}

initPalette()
start().catch((error) => {
  document.body.textContent = '工作台启动失败 · ' + (error instanceof Error ? error.message : String(error))
})
