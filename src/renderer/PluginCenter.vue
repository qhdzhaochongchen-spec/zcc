<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, watch} from 'vue'
import {ArrowLeft, Blocks, Camera, Check, ChevronDown, Copy, Download, FileText, MoreHorizontal,
  Pencil, Plus, ShieldCheck, Trash2, Upload, X} from 'lucide-vue-next'
import {parsePageTool, type PageField, type PageTool} from '../page-tool'
import {bindingId, currentOrigin, installedTools, saveTools, unavailable, type Installation} from '../page-tool-library'
import type {State,Tab} from '../shared'

const props=defineProps<{state:State;current?:Tab}>()
const emit=defineEmits<{back:[]}>()
const box=ref<HTMLElement>()
const picker=ref<HTMLInputElement>()
const entries=ref<Installation[]>([])
const screen=ref<'list'|'edit'|'approve'>('list')
const busy=ref(false)
const problem=ref(''), message=ref('')
const menu=ref(''), removing=ref('')
const fileOver=ref(false)
const form=ref<PageTool>()
const approved=ref<PageTool>()
const capture=ref(false)
const scope=ref(''), profile=ref('')
const editing=ref('')
const result=ref<{id:string;text?:string;image?:string}>()
const context=computed(()=>JSON.stringify([props.current?.id,props.current?.profile,props.current?.groupId,props.current?.url]))
const profileLabel=(id:string)=>props.state.profiles.find(p=>p.id===id)?.name || '环境已移除'
const groupLabel=(id:string)=>id ? props.state.liveGroups.find(g=>g.id===id)?.name || '工作组已移除' : '普通浏览'
const profiles=computed(()=>{
  const group=props.state.liveGroups.find(g=>g.id===scope.value)
  return props.state.profiles.filter(p=>!p.archived && (!group || group.pages.some(page=>page.profile===p.id)
    || props.state.tabs.some(t=>t.groupId===scope.value && t.profile===p.id)))
})
const here=(r:Installation)=>r.profile===props.current?.profile && r.groupId===(props.current?.groupId||'')
const ordered=computed(()=>[...entries.value].sort((a,b)=>Number(here(b))-Number(here(a))))
const replacing=computed(()=>entries.value.find(row=>row.profile===profile.value && row.groupId===scope.value && row.tool.id===approved.value?.id))
const allowed=computed(()=>profiles.value.some(p=>p.id===profile.value) && (!scope.value || props.state.liveGroups.some(g=>g.id===scope.value)))
const types={title:'网页标题',after:'关键词后文字',selector:'元素选择器'}
let generation=0
function clear() {
  generation++
  result.value=undefined
  problem.value=message.value=menu.value=removing.value=''
}
watch(context,clear)
onBeforeUnmount(clear)
function resetScope() {
  scope.value=props.current?.groupId || ''
  chooseProfile()
}
function chooseProfile(){
  profile.value=profiles.value.find(p=>p.id===props.current?.profile)?.id || profiles.value[0]?.id || ''
}
function go(where:'list'|'edit'|'approve') {
  clear()
  screen.value=where
  nextTick(()=>box.value?.parentElement?.scrollTo(0,0))
}
function report(e:unknown){problem.value=e instanceof Error?e.message:'操作未完成，请重试'}
try { entries.value=installedTools() } catch {problem.value='本机插件清单无法读取，原配置已保留'}
function write(rows:Installation[]){
  entries.value=saveTools(rows)
}
function create(row?:Installation) {
  editing.value=row?bindingId(row):''
  if(row){
    form.value=parsePageTool(JSON.stringify(row.tool))
    scope.value=row.groupId
    profile.value=row.profile
  }else{
    form.value={apiVersion:1,id:'local.'+crypto.randomUUID(),version:'1.0.0',name:'',
      origin:currentOrigin(props.current),permissions:['page.read'],fields:[{label:'标题',type:'title',value:''}]}
    resetScope()
  }
  capture.value=!!row?.tool.permissions.includes('page.capture')
  go('edit')
}
function addField(){
  form.value?.fields.push({label:'',type:'after',value:''})
}
function review(){
  const tool=form.value
  if(!tool)return
  try{
    if(!tool.fields.length && !capture.value)throw Error('请添加读取字段，或勾选网页截图')
    const address=tool.origin.trim()
    const url=new URL(address.includes('://')?address:'https://'+address)
    if(url.username || url.password)throw Error('请使用不带登录信息的网址')
    const permissions:PageTool['permissions']=tool.fields.length?['page.read']:[]
    if(capture.value)permissions.push('page.capture')
    approved.value=parsePageTool(JSON.stringify({...tool,origin:url.origin,permissions}))
    go('approve')
  }catch(e){report(e instanceof TypeError?Error('请填写有效的网站地址'):e)}
}
async function importFile(file?:File) {
  fileOver.value=false
  if(!file || busy.value || screen.value!=='list')return
  clear()
  busy.value=true
  try{
    if(!/\.boleplugin$/i.test(file.name))throw Error('请选择 .boleplugin 插件文件')
    if(file.size>65536)throw Error('插件文件不能超过 64 KB')
    approved.value=parsePageTool(await file.text())
    form.value=undefined
    editing.value=''
    resetScope()
    go('approve')
  }catch(e){report(e)}
  finally{busy.value=false;if(picker.value)picker.value.value=''}
}
function install() {
  if(!approved.value || !allowed.value)return
  try{
    const row={profile:profile.value,groupId:scope.value,tool:approved.value,enabled:true}
    const key=bindingId(row)
    if(editing.value && editing.value!==key)throw Error('绑定已变化，请重新编辑')
    write([row,...entries.value.filter(r=>bindingId(r)!==key)])
    go('list')
    message.value='已启用「'+row.tool.name+'」'
  }catch(e){report(e)}
}
function change(row:Installation,remove=false){
  clear()
  try{
    const key=bindingId(row)
    write(remove ? entries.value.filter(r=>bindingId(r)!==key)
      : entries.value.map(r=>bindingId(r)===key?{...r,enabled:!r.enabled}:r))
    if(remove)message.value='已卸载「'+row.tool.name+'」'
  }catch(e){report(e)}
}
async function share(row:Installation){
  clear()
  busy.value=true
  try{
    const name=await window.workbench.exportPageTool!(JSON.stringify(row.tool))
    if(name)message.value='已导出 '+name
  }catch(e){report(e)}finally{busy.value=false}
}
async function run(row:Installation,kind:'read'|'screenshot'){
  const tab=props.current
  if(!tab || busy.value || unavailable(row,tab))return
  clear()
  const at=generation
  busy.value=true
  try{
    const data=await window.workbench.pageTool!({id:tab.id,profile:tab.profile,url:tab.url,
      origin:row.tool.origin,toolId:row.tool.id,kind})
    if(generation!==at)return
    const id=bindingId(row)
    if(Array.isArray(data)){
      const text=row.tool.fields.map((field,i)=>field.label+'  '+(data[i]?.trim() || '未匹配')).join('\n')
      result.value={id,text}
    }else result.value={id,image:data}
  }catch(e){if(generation===at)report(e)}
  finally{busy.value=false}
}
async function copy(){
  const value=result.value
  if(!value)return
  problem.value=message.value=''
  try{
    if(value.text)await navigator.clipboard.writeText(value.text)
    else if(value.image){
      const bytes=Uint8Array.from(atob(value.image.split(',')[1]), c=>c.charCodeAt(0))
      const blob=new Blob([bytes],{type:'image/png'})
      await navigator.clipboard.write([new ClipboardItem({'image/png':blob})])
    }
    if(result.value===value)message.value=value.image?'截图已复制':'结果已复制'
  }catch{problem.value='复制失败，请确认工作台在前台后重试'}
}
function back(){
  if(screen.value==='list')return emit('back')
  go(screen.value==='approve' && form.value?'edit':'list')
}
</script>

<template>
  <div ref="box" class="plugin-center" :class="{dragging:fileOver}" :aria-busy="busy"
    @dragover.prevent="fileOver=screen==='list'" @dragleave.self="fileOver=false"
    @drop.prevent.stop="importFile($event.dataTransfer?.files[0])">
    <div class="pc-head">
      <button class="back" :aria-label="screen==='list'?'返回工作板块':'返回'" @click="back"><ArrowLeft :size="16"/></button>
      <h2>{{screen==='list'?'我的插件':screen==='approve'?'确认安装':editing?'编辑插件':'新建插件'}}</h2>
      <span v-if="screen==='list'">{{entries.length}} 个</span>
      <button v-else title="取消" @click="go('list')"><X :size="15"/></button>
    </div>
    <div v-if="problem" class="problem" role="alert">{{problem}}</div>
    <div v-else-if="message" class="success" role="status"><Check :size="14"/>{{message}}</div>
    <template v-if="screen==='list'">
      <div class="pc-actions">
        <button class="major plugin-new" :disabled="busy" @click="create()"><Plus/>新建插件</button>
        <button class="light plugin-import" :disabled="busy" @click="picker?.click()"><Upload/>导入插件</button>
        <input ref="picker" type="file" accept=".boleplugin" hidden @change="importFile(($event.target as HTMLInputElement).files?.[0])"/>
      </div>
      <button v-if="!entries.length" class="empty" :disabled="busy" @click="picker?.click()">
        <Blocks :size="27"/><strong>从网页读取文字或截图</strong><span>可将 .boleplugin 文件拖到这里</span>
      </button>
      <div v-for="row in ordered" :key="bindingId(row)" class="plugin-card">
        <div class="pc-head">
          <strong>{{row.tool.name}}</strong>
          <button class="plugin-switch" role="switch" :aria-label="row.tool.name" :aria-checked="row.enabled"
            :disabled="busy" @click="change(row)"><i/></button>
          <button class="plugin-more" title="管理插件" @click="removing='';menu=menu===bindingId(row)?'':bindingId(row)"><MoreHorizontal :size="17"/></button>
        </div>
        <div class="pc-where">{{groupLabel(row.groupId)}} · {{profileLabel(row.profile)}}</div>
        <div class="site">{{row.tool.origin}}</div>
        <div v-if="menu===bindingId(row)" class="pc-manage">
          <div>v{{row.tool.version}} · {{row.tool.permissions.map(p=>p==='page.read'?'读取文字':'网页截图').join('、')}}</div>
          <div class="pc-actions">
            <button class="plugin-edit" :disabled="busy" @click="create(row)"><Pencil/>编辑</button>
            <button class="plugin-export" :disabled="busy" @click="share(row)"><Download/>导出</button>
            <button class="plugin-remove" :disabled="busy" @click="removing=bindingId(row)"><Trash2/>卸载</button>
          </div>
          <div v-if="removing===bindingId(row)" class="pc-actions">
            <button @click="removing=''">取消</button>
            <button class="plugin-confirm-remove" :disabled="busy" @click="change(row,true)">确认卸载</button>
          </div>
        </div>
        <div v-if="unavailable(row,current)" class="hint">{{unavailable(row,current)}}</div>
        <div v-else class="pc-actions">
          <button v-if="row.tool.permissions.includes('page.read')" class="light plugin-read" :disabled="busy" @click="run(row,'read')"><FileText/>读取文字</button>
          <button v-if="row.tool.permissions.includes('page.capture')" class="light plugin-shot" :disabled="busy" @click="run(row,'screenshot')"><Camera/>网页截图</button>
        </div>
        <div v-if="result && result.id===bindingId(row)" class="result">
          <img v-if="result.image" :src="result.image" alt="当前网页截图"/>
          <div v-else>{{result.text}}</div>
          <button class="plugin-copy" @click="copy"><Copy :size="14"/>{{result.image?'复制截图':'复制结果'}}</button>
        </div>
      </div>
    </template>
    <template v-else-if="screen==='edit' && form">
      <label>插件名称<input v-model="form.name" aria-label="插件名称" maxlength="24" placeholder="例如  投放日报"/></label>
      <label>允许访问的网站<input v-model="form.origin" aria-label="网站地址" placeholder="粘贴网址或输入域名"/></label>
      <div class="pc-head fields-head">
        <strong>读取字段</strong>
        <button class="plugin-add" :disabled="form.fields.length>=12" @click="addField"><Plus :size="14"/>添加字段</button>
      </div>
      <div v-for="(field,i) in form.fields" :key="i" class="pc-field">
        <div class="pc-head">
          <input v-model="field.label" aria-label="字段名称" maxlength="20" placeholder="字段名称"/>
          <select v-model="field.type" aria-label="读取方式" @change="field.value=''">
            <option v-for="(name,k) in types" :key="k" :value="k">{{name}}</option>
          </select>
          <button title="删除字段" @click="form.fields.splice(i,1)"><X :size="15"/></button>
        </div>
        <input v-if="field.type!=='title'" v-model="field.value" maxlength="100" aria-label="读取条件"
          :placeholder="field.type==='after'?'填网页上的文字，例如 整体消耗':'例如 .card .price 或 #sales'"/>
      </div>
      <label class="check"><input v-model="capture" type="checkbox" aria-label="允许网页截图"/>允许截取当前网页可见区域</label>
      <button class="wide major plugin-review" @click="review">下一步，确认权限</button>
    </template>
    <template v-else-if="screen==='approve' && approved">
      <div class="pc-summary">
        <div class="pc-head"><ShieldCheck :size="17"/><strong>{{approved.name}}</strong><span>v{{approved.version}}</span></div>
        <div class="site">{{approved.origin}}</div>
        <div v-if="approved.fields.length" class="scope-title">读取网页文字</div>
        <div v-for="(field,i) in approved.fields" :key="i" class="field-info">
          <span>{{field.label}}</span><span>{{types[field.type]}}{{field.value?' · '+field.value:''}}</span>
        </div>
        <div v-if="approved.permissions.includes('page.capture')" class="scope-title">截取当前网页可见区域</div>
      </div>
      <label>工作组<select v-model="scope" aria-label="工作组" :disabled="!!editing" @change="chooseProfile()">
        <option value="">普通浏览</option>
        <option v-for="g in state.liveGroups" :key="g.id" :value="g.id">{{g.name}}</option>
      </select></label>
      <label>账号环境<select v-model="profile" aria-label="账号环境" :disabled="!!editing">
        <option v-for="p in profiles" :key="p.id" :value="p.id">{{p.name}}</option>
      </select></label>
      <p v-if="!allowed" class="problem">请先选择可用的环境</p>
      <p v-else-if="replacing && !editing" class="problem">将替换这个环境中的「{{replacing.tool.name}}」 v{{replacing.tool.version}}</p>
      <button class="wide major plugin-approve" :disabled="!allowed" @click="install">{{editing?'保存并启用':replacing?'替换并启用':'安装并启用'}}</button>
    </template>
  </div>
</template>

<style scoped>
.plugin-center{min-height:100%;font-size:13px;color:var(--bz-ink);overflow-wrap:anywhere;padding-bottom:16px}
.plugin-center.dragging{outline:2px dashed var(--bz-primary);outline-offset:2px}
.pc-head,.pc-actions,.success{display:flex;gap:7px;align-items:center}
.pc-head>strong,.pc-head>h2{flex:1;margin:0;min-width:0}
.pc-head>span,.site,.pc-where,.hint,.empty span,.pc-manage{color:var(--bz-muted);font-size:12px}
.plugin-center button{padding:5px;gap:5px;border-radius:6px;font-size:12px;color:var(--bz-primary)}
.plugin-center button:enabled:hover{background:var(--bz-soft)}
.pc-head .back{margin-left:-4px}
.pc-actions{margin-top:10px}
.pc-actions button,.wide{flex:1;min-height:33px}
.pc-actions svg{width:15px;height:15px}
.plugin-center .light{background:var(--bz-soft)}
.plugin-center .major:enabled{background:var(--live-action,var(--bz-primary));color:white;font-weight:600}
.plugin-center .major:enabled:hover{filter:brightness(.94)}
.plugin-center .wide{width:100%;margin:16px 0;font-size:13px}
.plugin-center .empty{margin-top:15px;min-height:160px;flex-direction:column;gap:9px;width:100%;background:var(--bz-wash);border:1px dashed var(--bz-line);font-size:13px}
.empty strong{color:var(--bz-ink);font-weight:500}
.plugin-card{border-bottom:1px solid var(--bz-line);padding:14px 0}
.plugin-card strong,.pc-summary strong{font-size:14px}
.plugin-center button.plugin-switch{width:30px;flex:none;border-radius:12px;padding:3px;background:#9ca8be}
.plugin-switch i{width:12px;height:12px;border-radius:50%;margin-right:auto;background:white;transition:transform .13s}
.plugin-center .plugin-switch[aria-checked=true]{background:var(--bz-success)}
.plugin-switch[aria-checked=true] i{transform:translateX(12px)}
.pc-where{margin:4px 0 1px}
.site{user-select:text}
.pc-manage,.pc-summary,.pc-field,.result{background:var(--bz-band);border-radius:8px;padding:10px;margin-top:8px}
.pc-manage .pc-actions{margin:3px 0 0}
.plugin-center :is(.plugin-remove,.plugin-confirm-remove),.problem{color:var(--bz-danger)}
.pc-manage .plugin-confirm-remove,.problem{background:#fff2f3}
.hint{margin-top:7px}
.result>div{white-space:pre-wrap;user-select:text;max-height:235px;overflow:auto}
.result img{width:100%;display:block;border-radius:5px}
.result button{margin:6px 0 0 auto}
.plugin-center label{display:block;margin:13px 0 0;color:var(--bz-muted);font-size:12px}
.plugin-center :is(select,input:not([type])){min-width:0;width:100%;display:block;margin-top:5px;height:33px;padding:5px 7px;background:white;color:var(--bz-ink);border:1px solid var(--bz-line);border-radius:6px;font-size:13px}
.plugin-center .check{display:flex;gap:6px;align-items:center;color:var(--bz-ink)}
.check input{margin:0;width:15px;height:15px}
.fields-head{margin-top:16px}
.pc-field{padding:8px}
.pc-field .pc-head :is(select,input){margin:0;font-size:12px}
.pc-field .pc-head select{flex:0 0 112px}
.pc-summary .pc-head svg,.pc-where{color:var(--bz-primary)}
.pc-summary .site{margin-top:4px}
.scope-title{margin-top:12px;font-weight:600}
.field-info{display:grid;grid-template-columns:1fr 1.7fr;gap:8px;margin-top:5px;font-size:12px;color:var(--bz-muted)}
.field-info span:last-child{text-align:right}
.success,.problem{font-size:12px;padding:7px 9px;border-radius:6px;margin:8px 0}
.success{color:var(--bz-success);background:#edf9f5}
</style>
