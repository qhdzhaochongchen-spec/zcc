import {parsePageTool, type PageTool} from './page-tool'
import type {Tab} from './shared'

const key = 'bole:page-tools:v1'

export type Installation = {tool:PageTool; profile:string; groupId:string; enabled:boolean}
export type PageRequest = {
  id:string; profile:string; url:string; origin:string; kind:'read'|'screenshot'; toolId:string
}

export function bindingId(row:Installation) {
  return JSON.stringify([row.groupId,row.profile,row.tool.id])
}

function validate(rows:Installation[]) {
  if(!Array.isArray(rows)) throw Error('本机插件清单无效')
  const ids = new Set<string>()
  return rows.map(row=>{
    if(!row || typeof row.profile!=='string' || !row.profile ||
        typeof row.groupId!=='string' || typeof row.enabled!=='boolean')
      throw Error('插件绑定信息无效')
    const clean={profile:row.profile,groupId:row.groupId,enabled:row.enabled,tool:parsePageTool(JSON.stringify(row.tool))}
    const id=bindingId(clean)
    if(ids.has(id)) throw Error('插件绑定重复')
    ids.add(id)
    return clean
  })
}

export function installedTools():Installation[] {
  return validate(JSON.parse(localStorage.getItem(key) ?? '[]'))
}

export function saveTools(rows:Installation[]) {
  const clean=validate(rows)
  try { localStorage.setItem(key, JSON.stringify(clean)) }
  catch { throw Error('无法保存插件，请检查本机可用空间') }
  return clean
}

export function currentOrigin(tab?:Tab) {
  if(!tab || tab.mode!=='internal' || !/^https?:\/\//i.test(tab.url)) return ''
  try {
    const u=new URL(tab.url)
    return (u.username || u.password) ? '' : u.origin
  } catch { return '' }
}

export function unavailable(row:Installation,tab?:Tab) {
  if(!row.enabled) return '已停用'
  if(!tab || row.profile!==tab.profile || row.groupId!==(tab.groupId||'')) return '请切换到绑定的工作组与环境'
  if(row.tool.origin!==currentOrigin(tab)) return '请打开指定网站'
  if(tab.login) return '请先登录网站'
  if(tab.error || tab.sleeping || tab.loading) return '等待网页就绪'
  return ''
}

export function authorized(request:PageRequest, tab?:Tab) {
  if(!tab || tab.id!==request.id || tab.url!==request.url || tab.profile!==request.profile ||
    request.origin!==currentOrigin(tab)) throw Error('当前网页已变化，请重新选择')
  const row = installedTools().find(r=>r.tool.id===request.toolId && r.profile===tab.profile && r.groupId===(tab.groupId||''))
  if(!row) throw Error('当前环境未安装此插件')
  const reason=unavailable(row,tab)
  if(reason) throw Error(reason)
  if(request.kind==='read' ? !row.tool.permissions.includes('page.read') :
    request.kind!=='screenshot' || !row.tool.permissions.includes('page.capture')) throw Error('插件未获得此项权限')
  return row.tool
}
