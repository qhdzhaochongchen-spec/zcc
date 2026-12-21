import { validBadge, validSwatch, type LiveGroup, type Profile, webUrl } from './shared'
import { arkPages, starterSites } from './starter-sites'

// The portable schema has no local object IDs, current URLs, notes or authentication fields.
export interface TemplatePage {
  space: number
  name: string
  url: string
  shortName?: string
  cluster?: number
  color?: string
}
export interface WorkspaceTemplate {
  kind: 'bole.workspace'
  version: 1
  name: string
  color: string
  icon: string
  pages: TemplatePage[]
}
export const templateLimit=256*1024
const routeKey=(url:string)=>url.replace(/\/+$/,'')
const routes=new Map([
  ...starterSites.flatMap(s=>[...s.pages,...s.more].map(p=>p.url)),
  ...arkPages.map(p=>p.url),
  'https://compass.jinritemai.com/screen/live/talent',
  'https://channels.weixin.qq.com/platform/statistic/dashboardV4',
  'https://channels.weixin.qq.com/platform/live/commodity/onsale/index',
].map(url=>[routeKey(url),url] as const))
// Only known stable paths travel between accounts. Unknown deep links fall back to the site.
export function templateEntry(url:string) {
  if (!/^https?:\/\//i.test(url)) return ''
  try {
    const u=new URL(webUrl(url))
    return routes.get(routeKey(u.origin+u.pathname)) ?? u.origin+'/'
  } catch { return '' }
}
function label(value:unknown,limit:number){
  if(typeof value!=='string'||!value.trim()||value.length>limit||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(value))
    throw Error('模板中的名称或短名无效')
  return value.trim()
}
function ordinal(value:unknown){
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1||value>500) throw Error('环境或标签编号无效')
  return value
}
function validFields(item:unknown,allowed:string[]) {
  if(!item || typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(key=>!allowed.includes(key)))
    throw Error('模板包含不支持的字段')
}
export function parseTemplate(text:string):WorkspaceTemplate {
  if(new TextEncoder().encode(text).length>templateLimit) throw Error('模板超过 256 KB')
  let value
  try { value=JSON.parse(text) } catch { throw Error('无法读取岗位模板，请检查文件') }
  validFields(value,['kind','version','name','icon','color','pages'])
  if(value.kind!=='bole.workspace'||value.version!==1||!validSwatch(value.color)||!validBadge(value.icon)||
    !Array.isArray(value.pages)||!value.pages.length||value.pages.length>500) throw Error('无效的岗位模板或版本不支持')
  const clusters=new Map<number,string>()
  const pages=value.pages.map((row:TemplatePage)=>{
    validFields(row,['space','name','url','shortName','cluster','color'])
    if(typeof row.url!=='string'||!row.url||templateEntry(row.url)!==row.url) throw Error('模板中含有非通用网址，请重新导出')
    const p:TemplatePage={space:ordinal(row.space),name:label(row.name,24),url:row.url}
    if(row.shortName!==undefined) p.shortName=label(row.shortName,4)
    if(row.cluster!==undefined||row.color!==undefined) {
      p.cluster=ordinal(row.cluster)
      if(typeof row.color!=='string'||!/^#[a-f0-9]{6}$/i.test(row.color)) throw Error('标签颜色无效')
      p.color=row.color
      const key=p.space+' '+p.color
      if(clusters.has(p.cluster)&&clusters.get(p.cluster)!==key) throw Error('同一标签组不能跨环境')
      clusters.set(p.cluster,key)
    }
    return p
  })
  return {kind:'bole.workspace',version:1,name:label(value.name,24),icon:value.icon,color:value.color,pages}
}
function numberFor(ids:Map<string,number>,id:string){
  if(!ids.has(id)) ids.set(id,ids.size+1)
  return ids.get(id)!
}
export function templateFrom(group:LiveGroup){
  const spaces=new Map<string,number>(),clusters=new Map<string,number>()
  const pages:TemplatePage[]=group.pages.map(p=>({
    space:numberFor(spaces,p.profile),name:p.name,url:templateEntry(p.url),
    ...(p.shortName ? {shortName:p.shortName}:{}),
    ...(p.account ? {cluster:numberFor(clusters,p.account.id),color:p.account.color}:{}),
  }))
  const template:WorkspaceTemplate={kind:'bole.workspace',version:1,name:group.name,color:group.color,icon:group.icon,pages}
  return {template,sources:[...spaces.keys()]}
}
export function instantiateTemplate(template:WorkspaceTemplate,targets:Record<number,string>,profiles:Profile[],
                                    aliases:Record<number,string>,sourceIds:string[]=[]):LiveGroup {
  const occupied=new Set<string>(),seen=new Set<string>()
  for(const space of new Set(template.pages.map(p=>p.space))){
    const id=targets[space]
    if(!profiles.some(p=>!p.archived && p.id===id)) throw Error('请选择每个环境对应的本机环境')
    if(sourceIds.includes(id)) throw Error('请为新账号选择其他环境')
    if(occupied.has(id)) throw Error('不同环境请分别选择，避免共用登录')
    occupied.add(id)
  }
  const ids=new Map<number,string>()
  const pages=template.pages.map(p=>{
    const profile=targets[p.space]
    const key=JSON.stringify([profile,p.url])
    if(seen.has(key)) throw Error('同一环境有重复的通用入口，请取消勾选重复页')
    seen.add(key)
    if(p.cluster && !ids.has(p.cluster)) ids.set(p.cluster,crypto.randomUUID())
    return {profile,id:'',name:p.name,url:p.url,...(p.shortName?{shortName:p.shortName}:{}),
      ...(p.cluster ? {account:{id:ids.get(p.cluster)!,name:label(aliases[p.cluster],4),color:p.color!}}:{})}
  })
  return {id:'',name:template.name,icon:template.icon,color:template.color,pages}
}
