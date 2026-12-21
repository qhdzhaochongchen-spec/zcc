<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, reactive, ref, watch} from 'vue'
import {ArrowLeft, Check, Download, Folder, Image as ImageIcon, RefreshCw, Video, X} from 'lucide-vue-next'
import type {Tab} from '../shared'
import type {ResourceItem,ResourceRequest,ResourceResult} from '../resources'
import {currentOrigin} from '../page-tool-library'

const props=defineProps<{current?:Tab;profileName?:string}>()
const emit=defineEmits<{back:[]}>()
const request=window.workbench.resources
const pageSize=12, limit=50
type Session=Pick<ResourceRequest,'id'|'profile'|'url'|'token'>
const rows=ref<ResourceItem[]>([])
const filter=ref<'all'|'image'|'video'>('all')
const filters={all:'全部',image:'图片',video:'视频'}
const shown=ref(pageSize)
const limited=ref(false)
const list=ref<HTMLElement>()
const picked=ref(new Set<string>())
const previews=reactive(new Map<string,string>())
const saved=reactive(new Map<string,NonNullable<ResourceResult['files']>[number]>())
const viewing=ref<ResourceItem>()
const closeButton=ref<HTMLButtonElement>()
const scanning=ref(false),saving=ref(false),stopping=ref(false)
const message=ref(''),folder=ref(''),failed=ref<string[]>([]),problem=ref(false)
const site=computed(()=>currentOrigin(props.current))
const unavailable=computed(()=>{
  const tab=props.current
  if(!tab || !site.value)return '请在内置浏览器打开要下载素材的网页'
  if(tab.error || tab.loadState==='failed')return '网页加载失败，请先重新加载网页'
  if(tab.sleeping || tab.loading || tab.loadState==='loading')return '等待网页加载…'
  if(tab.login || tab.loadLogin)return '请先登录当前网站'
  return request?'':'当前工作台不支持资源下载'
})
const filtered=computed(()=>rows.value.filter(r=>filter.value==='all'||filter.value===r.kind))
const visible=computed(()=>filtered.value.slice(0,shown.value))
const batch=computed(()=>filtered.value.slice(0,limit))
const allPicked=computed(()=>batch.value.length>0 && batch.value.every(r=>picked.value.has(r.key)))
let session:Session|undefined
let generation=0
let opener:HTMLButtonElement|undefined

function errorMessage(e:unknown){
  return e instanceof Error && !/https?:|[?&=]/i.test(e.message) ? e.message : '操作未完成，请刷新后重试'
}
function size(item:ResourceItem){
  return item.width && item.height ? item.width+' × '+item.height : filters[item.kind]
}
function toggleAll(){
  const add=!allPicked.value
  picked.value.clear()
  if(add)for(const row of batch.value)picked.value.add(row.key)
}
function select(kind:typeof filter.value){
  if(filter.value===kind)return
  filter.value=kind
  picked.value.clear()
  failed.value=[]
  message.value=folder.value=''
  problem.value=false
  shown.value=pageSize
  list.value?.scrollTo(0,0)
}
function inspect(row:ResourceItem,event:MouseEvent){
  if(!previews.get(row.key))return
  opener=event.currentTarget as HTMLButtonElement
  viewing.value=row
  nextTick(()=>closeButton.value?.focus())
}
function dismiss(){
  viewing.value=undefined
  nextTick(()=>opener?.focus())
}

function reset(){
  generation++
  if(saving.value && session && !stopping.value)void request?.({...session,op:'cancel'}).catch(()=>{})
  session=undefined
  scanning.value=saving.value=stopping.value=limited.value=problem.value=false
  viewing.value=opener=undefined
  message.value=folder.value=''
  failed.value=[]
  rows.value=[]
  previews.clear()
  saved.clear()
  picked.value.clear()
  filter.value='all'
  shown.value=pageSize
}
async function scan(reason:'page'|'refresh'='page'){
  const previous=filter.value
  reset()
  if(reason!=='page')filter.value=previous
  if(!request || !props.current || unavailable.value)return
  const at=generation
  const {id,profile,url}=props.current
  scanning.value=true
  try{
    const data=await request({op:'scan',id,profile,url})
    if(generation!==at)return
    if(!data.token || !data.items)throw Error('未收到资源列表，请刷新重试')
    session={id,profile,url,token:data.token}
    rows.value=data.items
    limited.value=!!data.limited
  }catch(e){
    if(generation===at){problem.value=true;message.value=errorMessage(e)}
  }finally{if(generation===at)scanning.value=false}
}
watch(()=>JSON.stringify([props.current?.id,props.current?.profile,props.current?.groupId,props.current?.url,unavailable.value]),()=>scan(),{immediate:true})
onBeforeUnmount(reset)

// Limit preview work to the currently displayed rows. Failed thumbnails don't block file downloads.
watch([visible,saving],async([items,busy],_,cleanup)=>{
  const source=session
  if(!source || !request || busy)return
  let stale=false
  cleanup(()=>{stale=true})
  for(const item of items){
    if(stale || session!==source)return
    if(previews.has(item.key))continue
    let image=''
    try{
      const {preview}=await request({...source,op:'preview',keys:[item.key]})
      if(preview && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(preview))image=preview
    }catch{/* Optional thumbnail. */}
    if(session===source && !stale)previews.set(item.key,image)
  }
})

async function save(keys:string[]){
  const source=session
  if(!request || !source || saving.value || !keys.length || keys.length>limit)return
  saving.value=true
  stopping.value=problem.value=false
  folder.value=''
  failed.value=[]
  message.value='正在选择保存位置…'
  try{
    const data=await request({...source,op:'save',keys},step=>{
      if(source===session && !stopping.value)message.value=step
    })
    if(source!==session)return
    const files=data.files || []
    for(const file of files){
      saved.set(file.key,file)
      if(!file.error)picked.value.delete(file.key)
    }
    const count=files.filter(f=>!f.error).length
    folder.value=count ? data.folder||'' : ''
    const outcomes=new Map(files.map(file=>[file.key,file]))
    failed.value=keys.filter(key=>outcomes.has(key)?!!outcomes.get(key)?.error:!data.cancelled)
    problem.value=!!failed.value.length
    message.value=[data.cancelled?'已取消':'',count?'已保存 '+count+' 项':'',problem.value?failed.value.length+' 项失败':''].filter(Boolean).join(' · ')
  }catch(e){
    if(source===session){problem.value=true;message.value=errorMessage(e)}
  }finally{
    if(source===session)saving.value=stopping.value=false
  }
}
async function cancel(){
  const source=session
  if(!source || !saving.value || stopping.value)return
  stopping.value=true
  message.value='正在取消…'
  try{await request?.({...source,op:'cancel'})}
  catch(e){
    if(session===source && saving.value){stopping.value=false;message.value=errorMessage(e)}
  }
}
</script>

<template>
  <div class="resource-panel" @keydown.esc.stop="viewing && dismiss()">
    <div class="resource-browser" :inert="!!viewing">
    <div class="resource-head">
      <button class="resource-back" title="返回工作板块" aria-label="返回工作板块" @click="emit('back')"><ArrowLeft :size="16"/></button>
      <h2>资源下载</h2>
      <button class="resource-refresh" :disabled="!!unavailable || scanning || saving" @click="scan('refresh')"><RefreshCw :size="14"/>刷新</button>
    </div>
    <div v-if="site" class="resource-site"><b>{{profileName}}</b><span :title="site">{{site.split('://')[1]}}</span></div>
    <div v-if="!rows.length" class="resource-empty resource-status" role="status" :class="{problem}">
      <ImageIcon :size="30" :stroke-width="1.4"/>
      {{unavailable || message || (scanning ? '正在识别…' : '当前网页未发现可下载的图片或视频')}}
    </div>
    <template v-else>
      <div class="resource-filters" aria-label="资源类型">
        <button v-for="(label,kind) in filters" :key="kind" class="resource-filter" :data-kind="kind"
          :aria-pressed="filter===kind" :disabled="saving" @click="select(kind)">
          {{label}} {{kind==='all'?rows.length:rows.filter(r=>r.kind===kind).length}}
        </button>
      </div>
      <div class="resource-actions">
        <label>
          <input type="checkbox" class="resource-select-all" :checked="allPicked" :indeterminate="!!picked.size && !allPicked"
            :disabled="!filtered.length || saving" @change="toggleAll"/>
          {{filtered.length>limit?'选前 '+limit+' 项':'全选'}}
        </label>
        <button v-if="saving" class="resource-cancel" :disabled="stopping" @click="cancel"><X :size="14"/>取消下载</button>
        <button v-else class="resource-save primary" :disabled="!picked.size" @click="save([...picked])"><Download :size="14"/>下载所选{{picked.size?' ('+picked.size+')':''}}</button>
      </div>
      <div v-if="message" class="resource-status" :class="{problem}" role="status">
        <span>{{message}}</span>
        <button v-if="failed.length" class="resource-retry" @click="save(failed)">重试失败</button>
        <span v-if="folder" class="resource-folder" :title="folder"><Folder :size="13"/><bdi>{{folder}}</bdi></span>
      </div>
      <div v-if="limited" class="resource-limit">仅显示前 {{rows.length}} 项</div>
      <div v-if="!filtered.length" class="resource-empty">当前网页没有可下载的{{filters[filter]}}</div>
      <div v-else ref="list" class="resource-list">
        <div v-for="item in visible" :key="item.key" class="resource-item" :data-key="item.key" :class="{picked:picked.has(item.key)}">
          <button class="resource-preview" :aria-label="'预览 '+item.name" :disabled="!previews.get(item.key) || saving" @click="inspect(item,$event)">
            <img v-if="previews.get(item.key)" :src="previews.get(item.key)" alt=""/>
            <component v-else :is="item.kind==='image'?ImageIcon:Video" :size="24" :stroke-width="1.4"/>
            <span><Video v-if="item.kind==='video'" :size="12"/>{{size(item)}}</span>
          </button>
          <label class="resource-check">
            <input type="checkbox" v-model="picked" :value="item.key" :aria-label="'选择 '+item.name"
              :disabled="saving || (picked.size>=limit && !picked.has(item.key))"/>
          </label>
          <div class="resource-meta">
            <span :title="item.name+' · '+item.host">{{item.name}}</span>
            <button class="resource-save-one" :disabled="saving" :aria-label="'下载 '+item.name" :title="'下载 '+item.name" @click="save([item.key])">
              <template v-if="saved.get(item.key)?.error">重试</template>
              <Download v-else :size="15"/>
            </button>
          </div>
          <div v-if="saved.has(item.key)" class="resource-result" :class="{problem:saved.get(item.key)?.error}">
            <Check v-if="!saved.get(item.key)?.error" :size="13"/>{{saved.get(item.key)?.error || '已保存'}}
          </div>
        </div>
        <button v-if="shown<filtered.length" class="resource-more" @click="shown+=pageSize">加载更多 · 还有 {{filtered.length-shown}} 项</button>
      </div>
    </template>
    </div>
    <div v-if="viewing" class="resource-focus" role="dialog" aria-label="资源预览">
      <button ref="closeButton" class="resource-close" @click="dismiss"><ArrowLeft :size="16"/>返回列表</button>
      <img :src="previews.get(viewing.key)" :alt="viewing.name"/>
      <strong>{{viewing.name}}</strong>
      <span>{{viewing.host}} · {{size(viewing)}}</span>
      <button class="primary" @click="save([viewing.key]);dismiss()"><Download :size="15"/>下载{{filters[viewing.kind]}}</button>
    </div>
  </div>
</template>

<style scoped>
.resource-panel {position:relative;height:100%;color:var(--bz-ink)}
.resource-browser {display:flex;flex-direction:column;height:100%;min-height:0}
.resource-panel button {color:var(--bz-primary);font-size:12px;gap:5px;border-radius:6px;padding:6px}
.resource-panel button:enabled:hover {background:var(--bz-soft)}
.resource-panel label {margin:0}
.resource-panel button.primary {min-height:32px;margin:0;padding:6px 13px}
.resource-head,.resource-site,.resource-actions,.resource-meta,.resource-status,.resource-folder,.resource-result,.resource-actions label {
  display:flex;align-items:center;gap:6px;min-width:0;
}
.resource-head {margin:-3px -5px 0}
.resource-head h2 {flex:1}
.resource-site {font-size:12px;color:var(--bz-muted);margin:7px 0 12px}
.resource-site b,.resource-site span,.resource-meta span,.resource-folder bdi {white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.resource-site b {color:var(--bz-primary);max-width:50%;font-weight:500}
.resource-site span {border-left:1px solid var(--bz-line);padding-left:7px}
.resource-filters {display:grid;grid-template-columns:repeat(3,1fr);background:var(--bz-bg);border-radius:7px;padding:3px}
.resource-filters button {padding:5px 0;color:var(--bz-muted);font-variant-numeric:tabular-nums}
.resource-filter[aria-pressed=true] {color:var(--bz-primary);background:white;font-weight:600;box-shadow:0 1px 4px #192b4114}
.resource-actions {justify-content:space-between;margin:10px 0;min-height:32px}
.resource-actions label {cursor:pointer;font-size:12px}
.resource-panel input {margin:0;width:15px;height:15px;cursor:pointer}
.resource-panel input:disabled {cursor:default}
.resource-panel .resource-cancel {color:var(--bz-danger);background:var(--bz-bg);padding:7px 12px}
.resource-status {font-size:12px;flex-wrap:wrap;justify-content:space-between;gap:3px 5px;margin-bottom:9px;color:var(--bz-success);overflow-wrap:anywhere}
.resource-status span {min-width:0}
.resource-folder,.resource-limit {color:var(--bz-muted);font-size:12px;width:100%}
.resource-limit {margin-bottom:8px}
.resource-empty {min-height:145px;justify-content:center;display:flex;flex-direction:column;align-items:center;gap:10px;padding:12px 14px;text-align:center;color:var(--bz-muted);font-size:13px}
.resource-empty svg {color:var(--bz-primary)}
.resource-list {min-height:0;overflow:auto;scrollbar-width:thin;display:grid;align-content:start;align-items:start;gap:10px 8px;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:max-content;padding:1px 3px 6px 1px}
.resource-item {position:relative;min-width:0;overflow:hidden;border:1px solid var(--bz-line);border-radius:8px}
.resource-item.picked {border-color:var(--bz-primary);background:var(--bz-soft)}
.resource-item .resource-preview {width:100%;aspect-ratio:1.55;position:relative;padding:0;opacity:1;border-radius:0;background:var(--bz-bg);color:var(--bz-muted);overflow:hidden}
.resource-preview:enabled {cursor:zoom-in}
.resource-preview img {position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.resource-preview span {display:flex;align-items:center;gap:4px;position:absolute;bottom:4px;right:4px;background:#132137c9;color:white;padding:1px 5px;font-size:11px;border-radius:4px}
.resource-check {position:absolute;top:4px;left:4px;background:#fffffff2;display:flex;padding:3px;border-radius:5px;cursor:pointer;box-shadow:0 1px 3px #192b411a}
.resource-meta {padding:0 2px 0 7px;font-size:12px;justify-content:space-between;gap:1px}
.resource-save-one {flex:none;min-height:29px}
.resource-result {font-size:12px;color:var(--bz-success);padding:0 7px 6px;overflow-wrap:anywhere}
.resource-panel .problem {color:var(--bz-danger)}
.resource-list .resource-more {grid-column:1/-1;background:var(--bz-bg);min-height:33px}
.resource-focus {display:flex;flex-direction:column;align-items:stretch;position:absolute;inset:0;background:white;gap:9px;overflow:auto;overflow-wrap:anywhere}
.resource-focus img {width:100%;max-height:58%;object-fit:contain;background:var(--bz-bg);border-radius:8px}
.resource-focus span {font-size:12px;color:var(--bz-muted)}
.resource-close {align-self:flex-start}
</style>
