<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRight, Download, FileUp, Plus, X } from 'lucide-vue-next'
import type { Action, LiveGroup, State } from '../shared'
import { instantiateTemplate, parseTemplate, templateFrom, templateLimit, type WorkspaceTemplate } from '../workspace-template'
import { blankProfile, duplicateProfile } from './live'

const props=defineProps<{
  state:State; source?:LiveGroup
  call:(action:Action,data?:Record<string,unknown>)=>Promise<boolean>
}>()
const emit=defineEmits<{close:[message?:string]}>()
const dialog=ref<HTMLDialogElement>()
const input=ref<HTMLInputElement>()
const mode=ref<'copy'|'import'|'export'>(props.source?'copy':'import')
const model=ref<WorkspaceTemplate>()
const sources=ref<string[]>([])
const exportId=ref('')
const targets=ref<Record<number,string>>({})
const aliases=ref<Record<number,string>>({})
const editedAliases=new Set<number>()
const selected=ref<number[]>([])
const creating=ref(0), envName=ref('')
const busy=ref(false), error=ref('')
const name=ref('')
const exporting=computed(()=>mode.value==='export')
const profiles=computed(()=>props.state.profiles.filter(p=>!p.archived && !sources.value.includes(p.id)))
const profileName=(id:string)=>props.state.profiles.find(p=>p.id===id)?.name
const included=computed(()=>model.value?.pages.filter((_,i)=>selected.value.includes(i)) || [])
const spaces=computed(()=>[...new Set(included.value.map(p=>p.space))].sort((a,b)=>a-b))
const clusters=computed(()=>[...new Set(included.value.flatMap(p=>p.cluster?[p.cluster]:[]))])
const envIssue=computed(()=>duplicateProfile(props.state.profiles,envName.value))
function uniqueName(initial:string,copy:boolean){
  if(!copy&&!props.state.liveGroups.some(g=>g.name===initial)) return initial
  for(let i=1;;i++){
    const suffix=' · 副本'+(i===1?'':i)
    const value=initial.slice(0,24-suffix.length)+suffix
    if(!props.state.liveGroups.some(g=>g.name===value)) return value
  }
}
function reset(){
  model.value=undefined
  sources.value=[]
  selected.value=[]
  targets.value={}
  aliases.value={}
  editedAliases.clear()
  error.value=envName.value=''
  creating.value=0
}
function prepare(template:WorkspaceTemplate, ids:string[]=[]){
  reset()
  model.value=template
  sources.value=ids
  name.value=exporting.value ? template.name : uniqueName(template.name,mode.value==='copy')
  const used=new Set<string>()
  template.pages.forEach((p,i)=>{
    const key=p.space+' '+p.url
    if(p.url && !used.has(key)) selected.value.push(i)
    used.add(key)
    if(p.cluster) aliases.value[p.cluster]='组'+p.cluster
  })
}
function chooseSource(group?:LiveGroup){
  if(!group) return reset()
  exportId.value=group.id
  const {template,sources}=templateFrom(group)
  prepare(template,sources)
}
function switchMode(next:'import'|'export'){
  if(mode.value===next)return
  mode.value=next
  if(next==='export') chooseSource(props.state.liveGroups[0])
  else reset()
}
onMounted(()=>{
  if(props.source) chooseSource(props.source)
  dialog.value?.showModal()
})
async function readFile(file?:File) {
  if(!file||busy.value)return
  // prepare() replaces the draft only after validating the new file.
  busy.value=true
  try{
    if(!/\.bolegroup$/i.test(file.name)||file.size>templateLimit) throw Error('请选择不超过 256 KB 的 .bolegroup 文件')
    prepare(parseTemplate(await file.text()))
  } catch(e){ error.value=(e as Error).message+(model.value?'，已保留原模板':'') }
  finally{ busy.value=false; if(input.value) input.value.value='' }
}
function assign(space:number,id:string) {
  targets.value[space]=id
  if(!id)return
  const groups=[...new Set(model.value?.pages.flatMap(p=>p.space===space&&p.cluster?[p.cluster]:[]))]
  if(groups.length!==1||editedAliases.has(groups[0]))return
  // maxlength and the saved label count UTF-16 units. Keep each character intact.
  let prefix=''
  for(const char of profileName(id)||''){
    if(prefix.length+char.length>4)break
    prefix+=char
  }
  aliases.value[groups[0]]=prefix.trim()||'组'+groups[0]
}
function confirmEnvironment(event:KeyboardEvent,space:number){
  if(event.isComposing||event.keyCode===229)return
  event.preventDefault()
  void addEnvironment(space)
}
async function addEnvironment(space:number){
  if(!envName.value.trim()||envIssue.value||busy.value)return
  busy.value=true
  try{
    const item=blankProfile(props.state.profiles.length,envName.value.trim())
    if(!await props.call('profile',{item})) throw Error('环境未创建，请检查名称')
    const env=profiles.value.find(p=>p.name===item.name)
    if(env) assign(space,env.id)
    creating.value=0
    envName.value=''
  } catch(e){error.value=(e as Error).message}
  finally{busy.value=false}
}
const problem=computed(()=>{
  if(!model.value) return ''
  if(!name.value.trim()) return '请填写名称'
  if(!included.value.length)return '请至少选择一个可用入口'
  if(new Set(included.value.map(p=>p.space+' '+p.url)).size!==included.value.length) return '同一环境内有重复入口，请只保留一个'
  if(exporting.value) return ''
  if(props.state.liveGroups.some(g=>g.name===name.value.trim()))return '工作组名称已使用'
  if(spaces.value.some(s=>!profiles.value.some(p=>p.id===targets.value[s])))return '请选择对应的本机环境'
  if(new Set(spaces.value.map(s=>targets.value[s])).size!==spaces.value.length) return '请为每行选择不同环境'
  if(clusters.value.some(i=>!aliases.value[i]?.trim())) return '请填写账号简称'
  return ''
})
async function submit(){
  if(!model.value || busy.value || problem.value)return
  error.value=''
  busy.value=true
  try{
    const template=parseTemplate(JSON.stringify({...model.value,name:name.value.trim(),pages:included.value}))
    if(exporting.value) {
      if(!window.workbench.exportWorkspace)throw Error('请在内置工作台导出')
      const filename=await window.workbench.exportWorkspace(JSON.stringify(template))
      if(filename) emit('close','已导出 '+filename)
    }else{
      const item=instantiateTemplate(template,targets.value,profiles.value,aliases.value,sources.value)
      if(await props.call('saveGroup',{item,enter:false})) emit('close','已新增「'+item.name+'」')
      else error.value='保存失败，请检查工作组名称和环境'
    }
  }catch(e){error.value=(e as Error).message}
  finally{busy.value=false}
}
</script>
<template>
  <dialog ref="dialog" class="group-transfer" aria-labelledby="transfer-heading" @cancel.prevent="!busy&&emit('close')">
    <div class="transfer-head">
      <h2 id="transfer-heading">{{source?'复制工作组':'岗位模板'}}</h2>
      <button title="关闭" :disabled="busy" @click="emit('close')"><X :size="18"/></button>
    </div>
    <div v-if="!source" class="mode-tabs">
      <button :disabled="busy" :aria-pressed="!exporting" @click="switchMode('import')">导入模板</button>
      <button :disabled="busy||!state.liveGroups.length" :aria-pressed="exporting" @click="switchMode('export')">导出模板</button>
    </div>
    <div class="transfer-body">
      <label v-if="exporting" class="pair">来源工作组
        <select class="field" :value="exportId" @change="chooseSource(state.liveGroups.find(g=>g.id===($event.target as HTMLSelectElement).value))">
          <option v-for="g in state.liveGroups" :key="g.id" :value="g.id">{{g.name}}</option>
        </select>
      </label>
      <template v-if="mode==='import'">
        <input hidden type="file" accept=".bolegroup" ref="input" @change="readFile(($event.target as HTMLInputElement).files?.[0])"/>
        <button class="pick-template" :class="{empty:!model}" :disabled="busy" @click="input?.click()"
          @dragover.prevent @drop.stop.prevent="readFile($event.dataTransfer?.files[0])">
          <FileUp :size="model?15:22"/>{{model?'重新选择模板':'选择或拖入 .bolegroup 岗位模板'}}
        </button>
      </template>
      <template v-if="model">
        <label class="pair">{{exporting?'模板名称':'新工作组名'}}
          <input class="field transfer-name" maxlength="24" v-model="name"/>
        </label>
        <template v-if="!exporting">
          <div class="subhead">匹配本机环境</div>
          <div v-for="s in spaces" :key="s" class="mapping">
            <span :title="profileName(sources[s-1])">{{profileName(sources[s-1]) || '环境 '+s}}</span>
            <ArrowRight :size="15"/>
            <select class="field map-target" :aria-label="'环境 '+s+' 对应的本机环境'" :value="targets[s]||''"
              @change="assign(s,($event.target as HTMLSelectElement).value)">
              <option value="">选择本机环境</option>
              <option v-for="p in profiles" :key="p.id" :value="p.id" :disabled="spaces.some(n=>n!==s && targets[n]===p.id)">{{p.name}}</option>
            </select>
            <button class="new-target" @click="creating=creating===s?0:s;envName='';error=''"><Plus :size="14"/>新建</button>
            <div v-if="creating===s" class="new-line">
              <input v-model="envName" class="field" aria-label="新环境名称" placeholder="新环境名称" maxlength="24" @keydown.enter="confirmEnvironment($event,s)"/>
              <button :disabled="busy||!envName.trim()||!!envIssue" @click="addEnvironment(s)">创建环境</button>
              <span v-if="envIssue" class="bad">{{envIssue}}</span>
            </div>
          </div>
          <div class="labels" v-if="clusters.length">
            <label v-for="c in clusters" :key="c">标签组 {{c}}<input v-model="aliases[c]" class="field" maxlength="4" placeholder="简称" @input="editedAliases.add(c)"/></label>
          </div>
        </template>
        <div class="subhead">网页入口 <span>已选 {{included.length}} / {{model.pages.length}}</span></div>
        <div class="transfer-entries">
          <label v-for="(p,i) in model.pages" :key="i">
            <input type="checkbox" :disabled="!p.url" v-model="selected" :value="i"/>
            <span class="space-label" :title="profileName(targets[p.space])">{{profileName(targets[p.space])||'环境 '+p.space}}</span>
            <span><b v-if="p.cluster" :style="{borderColor:p.color}">组{{p.cluster}}</b>{{p.name}}</span>
            <span class="address" :title="p.url">{{p.url.replace(/^https:\/\//,'')||'此页不能分享'}}</span>
          </label>
        </div>
        <p class="privacy">{{exporting?'只分享名称、颜色和布局，不含登录资料与备注。':'仅新增工作组，不打开网页。'}} 未识别的链接改用网站首页，重复入口默认选第一条。</p>
      </template>
    </div>
    <div class="transfer-foot">
      <span role="status" :class="{bad:error}">{{error||problem}}</span>
      <button :disabled="busy" @click="emit('close')">取消</button>
      <button v-if="model" class="primary save-transfer" :disabled="busy||!!problem" @click="submit">
        <Download v-if="exporting" :size="15"/>{{exporting?'导出模板':'创建工作组'}}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.group-transfer {width:min(566px,calc(100vw - 44px));max-height:88vh;padding:0;overflow:hidden;border:1px solid var(--bz-line);border-radius:14px;background:var(--bz-panel);color:var(--bz-ink);box-shadow:0 16px 54px #18295122;font-size:13px}
.group-transfer[open]{display:flex;flex-direction:column}
.group-transfer label {margin:0}
.group-transfer::backdrop{background:#19294240}
.transfer-head,.transfer-foot,.subhead,.mode-tabs,.new-line,.labels,.labels label {display:flex;align-items:center;gap:8px}
.transfer-head,.transfer-foot {padding:14px 20px;justify-content:space-between}
.transfer-head h2 {margin:0;font-size:17px}
.transfer-body {padding:0 20px 16px;overflow:auto;min-height:0;scrollbar-width:thin}
.mode-tabs {margin:0 20px 15px;background:var(--bz-bg);border-radius:9px;padding:3px}
.mode-tabs button {flex:1;height:31px}
.mode-tabs button[aria-pressed=true] {color:var(--bz-primary);background:white;box-shadow:0 1px 5px #10285712;font-weight:600}
.pair {display:grid;align-items:center;grid-template-columns:95px 1fr;margin-bottom:10px}
.group-transfer .field {width:100%;min-width:0;height:34px;font-size:13px}
.subhead {font-weight:600;margin:17px 0 8px;justify-content:space-between}
.subhead span,.address,.space-label,.privacy,.transfer-foot span {color:var(--bz-muted);font-size:12px;font-weight:400}
.mapping {display:grid;grid-template-columns:105px 20px minmax(0,1fr) auto;gap:6px;align-items:center;margin-bottom:6px}
.mapping>span {text-overflow:ellipsis;white-space:nowrap;overflow:hidden}
.new-line {grid-column:1/-1;flex-wrap:wrap}
.new-line input {flex:1}
.new-line button,.new-target,.pick-template {color:var(--bz-primary)}
.labels {flex-wrap:wrap;margin-top:10px}
.labels .field {width:82px}
.pick-template {padding:5px 0;margin-bottom:10px}
.pick-template.empty {flex-direction:column;border:1px dashed var(--bz-line);width:100%;height:124px;border-radius:9px;background:var(--bz-bg);margin-bottom:0}
.transfer-entries {border:1px solid var(--bz-line);border-radius:9px}
.transfer-entries label {display:grid;align-items:center;grid-template-columns:18px 78px minmax(88px,0.7fr) minmax(0,1.7fr);gap:8px;padding:7px 10px;cursor:pointer;overflow-wrap:anywhere}
.space-label {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.transfer-entries label+label {border-top:1px solid var(--bz-line)}
.transfer-entries label:hover {background:var(--bz-bg)}
.transfer-entries b {border-left:3px solid;padding:0 5px;margin-right:3px}
.address {font-size:12px;line-height:1.4}
.privacy {margin:10px 0 0;line-height:1.6}
.transfer-foot {border-top:1px solid var(--bz-line)}
.transfer-foot span {flex:1;overflow-wrap:anywhere}
.transfer-foot .bad {color:var(--bz-danger)}
.transfer-foot .primary {margin:0;padding:8px 14px}
</style>
