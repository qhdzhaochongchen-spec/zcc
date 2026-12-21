import type {State} from './shared'

type ProfileState=Pick<State,'profiles'|'liveGroups'|'tabs'>

// The tab strip only shows the current group. Deletion concerns the whole profile.
export function profileUsage(state:ProfileState,id:string) {
  const groups=state.liveGroups.filter(g=>g.pages.some(p=>p.profile===id))
  const open=state.tabs.filter(t=>t.profile===id&&t.url!=='bole://home')
  return {groups,open}
}

export function profileDeleteBlocker(state:ProfileState,id:string):string {
  const profile=state.profiles.find(p=>p.id===id)
  if(!profile)return '环境已不存在'
  if(!state.profiles.some(p=>!p.archived&&p.id!==id))return '请至少保留一个可用环境'
  const {groups,open}=profileUsage(state,id)
  const next:string[]=[]
  if(groups.length)next.push('请先编辑工作组「'+groups.map(g=>g.name).join('」「')+'」，移除或更换该环境的启动页')
  if(open.length){
    const first=open[0]
    const group=state.liveGroups.find(g=>g.id===first.groupId)
    const name=(group?group.name+' · ':'')+(first.title||'未命名网页').slice(0,32)
    next.push('请先关闭「'+name+'」'+(open.length>1?'等 '+open.length+' 个网页':'')+(open.some(t=>t.pinned)?'，固定页需先取消固定':''))
  }
  return next.join('。')
}
