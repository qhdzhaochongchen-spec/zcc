import type { Tool, Log, Command } from '../../src/shared'
import {parseShortcut} from '../../src/live-shortcuts'
import {switchShortcutIssue} from '../../src/same-page'
import { EdgeTabs, store, lab, type Send } from './tabs'

type Manifest = Tool & {
  permissions: string[]
  origins: string[]
  apiVersion: number
  entry: string
}
type Plugin = { run(context: object): Promise<string> }
const manifests = import.meta.glob<Manifest>('../../plugins/*/manifest.json', {
  eager: true,
  import: 'default',
})
const modules = import.meta.glob<Plugin>('../../plugins/*/main.mjs')

export class Tools {
  list: Manifest[] = []
  logs = store.get<Log[]>('records', [])
  liveKeys: Command[] = []
  samePageKey?: Command
  running = 0
  problems: string[] = []
  private loaders = new Map<string, () => Promise<Plugin>>()
  private queue = Promise.resolve()
  private keyChanges = Promise.resolve()
  constructor(
    private tabs: EdgeTabs,
    private send: Send,
    private changed: () => void,
  ) {}
  get commands() {
    return [...this.liveKeys,...(this.samePageKey?[this.samePageKey]:[]),...this.list.flatMap((t) => t.commands)]
  }
  async scan() {
    this.problems = []
    this.list = []
    this.loaders.clear()
    for (const [path, manifest] of Object.entries(manifests)) {
      const tool = structuredClone(manifest)
      const loader = modules[path.replace('manifest.json', 'main.mjs')]
      if (
        tool.apiVersion !== 1 ||
        tool.entry !== 'main.mjs' ||
        !loader ||
        !tool.commands?.length ||
        this.loaders.has(tool.id) ||
        tool.commands.some((c) => this.commands.some((other) => other.id === c.id))
      ) {
        this.problems.push('插件配置无效或重复 · ' + tool.name)
        continue
      }
      this.loaders.set(tool.id, loader)
      tool.enabled = store.get('enabled:' + tool.id, false)
      for (const c of tool.commands) Object.assign(c, store.get('key:' + c.id, { global: false }))
      this.list.push(tool)
    }
    await this.register()
  }
  private queueKeys(work:()=>Promise<void>) {
    const task=this.keyChanges.then(work)
    this.keyChanges=task.catch(()=>{})
    return task
  }
  register() {return this.queueKeys(()=>this.applyKeys())}
  private async applyKeys(change?:Pick<Command,'id'|'shortcut'|'global'>) {
    const enabled=[...this.liveKeys,...this.list.filter(t=>t.enabled).flatMap(t=>t.commands)]
    const requests=new Map<string,{id:string;vk:number;modifiers:number}>()
    const ids=new Map<string,string>()
    for(const command of enabled){
      const settings=change?.id===command.id?change:command
      if(!settings.global || !settings.shortcut)continue
      const key=parseShortcut(settings.shortcut)
      if(!key)continue
      const id=this.liveKeys.includes(command)?'live-key:'+key.shortcut:command.id
      ids.set(command.id,id)
      requests.set(id,{id,vk:key.vk,modifiers:key.modifiers})
    }
    const required=change && ids.get(change.id)
    const local=this.samePageKey
    const shortcut=local && (change?.id===local.id ? change.shortcut : local.shortcut)
    const duplicate=local && shortcut && this.commands.find(c=>c!==local &&
      parseShortcut(c.id===change?.id ? change.shortcut : c.shortcut)?.shortcut===shortcut)
    const issue=duplicate ? '已分配给「'+duplicate.title+'」' : switchShortcutIssue(shortcut||'')
    const samePage=shortcut && !issue ? parseShortcut(shortcut) : undefined
    const failed:string[]=await this.send('keys',{keys:[...requests.values()],required,samePage})
    if(required && failed.includes(required))throw Error('系统未能注册 '+change!.shortcut+'，原绑定已保留')
    // A legacy shared binding must never dispatch a start before a stop.
    const stop=ids.get('live.stop')
    for(const cmd of this.commands){
      const key=ids.get(cmd.id)
      cmd.conflict=key && failed.includes(key)?'系统快捷键已被占用':
        stop && key===stop && cmd.id!=='live.stop'?'与停止键冲突，当前只执行停止':''
    }
    if(local)local.conflict=issue
  }
  shortcut(id: string, value: string, global: boolean) {
    return this.queueKeys(async()=>{
      const cmd=this.commands.find(c=>c.id===id)
      if(!cmd)throw Error('命令不存在')
      const shortcut=value?parseShortcut(value)?.shortcut:''
      if(shortcut===undefined)throw Error('无法识别这个快捷键')
      const live=this.liveKeys.includes(cmd)
      if(shortcut && this.liveKeys.some(c=>c.id!==id && (id==='live.stop'||c.id==='live.stop') &&
        parseShortcut(c.shortcut)?.shortcut===shortcut))throw Error('停止讲解需要独立快捷键，请换一个键')
      const duplicate=shortcut && this.commands.find(c=>c.id!==id && parseShortcut(c.shortcut)?.shortcut===shortcut && !(live && this.liveKeys.includes(c)))
      if(duplicate)throw Error('快捷键已分配给「'+duplicate.title+'」')
      const local=cmd===this.samePageKey
      if(local && switchShortcutIssue(shortcut))throw Error(switchShortcutIssue(shortcut))
      const settings={id,shortcut,global:!local && (live || global)}
      await this.applyKeys(settings)
      Object.assign(cmd,settings)
      store.set('key:'+id,{shortcut,global:settings.global})
    })
  }
  run(id: string) {
    const tool = this.list.find((t) => t.commands.some((c) => c.id === id))
    const cmd = tool?.commands.find((c) => c.id === id)
    if (!tool?.enabled || !cmd) throw Error('请先启用工具')
    const target = this.tabs.targets.get(this.tabs.bound || this.tabs.active)
    if (!target) throw Error('目标已关闭，请解除绑定')
    const { tab } = target
    const log = {
      id: (this.logs[0]?.id || 0) + 1,
      title: cmd.title,
      target: tab.profile + ' · ' + tab.title,
      time: new Date().toLocaleTimeString('zh-CN'),
      state: '排队中',
      result: '',
    }
    this.logs.unshift(log)
    this.logs.splice(100)
    target.jobs++
    this.running++
    this.changed()
    this.queue = this.queue.then(async () => {
      const start = performance.now()
      try {
        if (!tool.enabled || !this.list.includes(tool)) throw Error('工具已停用或重新加载')
        if (tab.url !== lab || !tool.origins.includes(lab))
          throw Error('请先打开试管图标对应的插件测试页')
        log.state = '执行中'
        this.changed()
        const plugin = await this.loaders.get(tool.id)!()
        function element(selector: string, permission: string) {
          if (!tool?.enabled || !tool.permissions.includes(permission)) throw Error('操作未授权')
          const frame = document.getElementById('lab-' + tab.id) as HTMLIFrameElement
          const el = frame?.contentDocument?.querySelector<HTMLElement>(selector)
          if (!el) throw Error('测试页尚未就绪')
          return el
        }
        const page = {
          wait: (s: string) => {
            element(s, 'page.read')
          },
          read: (s: string) => element(s, 'page.read').textContent,
          click: (s: string) => element(s, 'page.write').click(),
        }
        log.result = await plugin.run({ page, command: id })
        log.state = '成功'
      } catch (e) {
        log.state = '失败'
        log.result = (e as Error).message
      } finally {
        log.result += ' · ' + Math.round(performance.now() - start) + ' ms'
        target.jobs--
        this.running--
        store.set('records', this.logs)
        this.changed()
      }
    })
    return this.queue
  }
}
