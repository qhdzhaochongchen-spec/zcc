<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import {ArrowDown, ArrowUp, Check, Copy, Link, Pencil, Plus, X} from 'lucide-vue-next'
import {webUrl, type LiveGroup, type LivePage, type Profile, type Tab, type Action} from '../shared'
import {pageName, samePage} from './live'
import {shortCaption} from './account-caption'
import {accountLayout, detachPage, labelColors as colors, type LayoutPage, type MoveKind} from './account-layout'

const props = defineProps<{
  group:LiveGroup; profiles:Profile[]; tabs:Tab[]; active:string; focus:{id:string;direct:boolean}; busy:boolean
  call:(action:Action, data?:Record<string,unknown>)=>Promise<boolean>
  save:(pages:LivePage[], promote?:string[])=>Promise<boolean>
}>()
const emit = defineEmits<{done:[]; move:[source:string, target:string, kind:MoveKind]}>()
const panel = ref<HTMLElement>()
const layout = computed(()=>accountLayout(props.group.pages))
const env = (id:string)=>props.profiles.find(p=>p.id===id)?.name
const tabFor = (p:LivePage)=>props.tabs.find(t=>t.profile===p.profile && (t.slot || t.id)===p.id)
function canPromote(page:LayoutPage) {
  const tab=tabFor(page)
  return tab && !tab.login && !tab.loadLogin && !props.group.pages.some((p:LayoutPage)=>!p.temporary && samePage(p,page))
}
function visit(p:LivePage) {
  const tab = tabFor(p)
  return tab ? props.call('select',{id:tab.id}) : props.call('enterGroup',{id:props.group.id,slot:p.id})
}
type Choice = {page:LayoutPage; checked:boolean; custom?:boolean; promote?:boolean}
type Draft = {
  id:string; name:string; color:string; profile:string; choices:Choice[]; edit?:Choice; single?:boolean
}
const draft = ref<Draft>()
const checked = computed(()=>draft.value?.choices.filter(c=>c.checked) || [])
defineExpose({editing:computed(()=>!!draft.value)})
const error = ref('')
const address = ref('')
const adding = ref(false)
const source = ref<{id:string; title:string; initial?:string}>()
const copying = ref(false)
const chosenTab=computed(()=>props.tabs.find(t=>t.id===source.value?.id))
const chosenPage=computed(()=>props.group.pages.find(p=>p.id===(chosenTab.value?.slot || chosenTab.value?.id)))
async function pageAction(op:'close'|'detach'|'demote'){
  const tab=chosenTab.value, page=chosenPage.value
  if(!tab || !source.value || props.busy || copying.value)return
  if(address.value || JSON.stringify(draft.value)!==source.value.initial){
    error.value='请先保存或取消当前标签设置'
    return
  }
  copying.value=true
  try{
    let done=false
    if(op==='close')done=await props.call('close',{id:tab.id})
    else if(op==='demote' && tab.slot && props.group.id)
      done=await props.call('changeGroupPages',{id:props.group.id,demote:[tab.slot]})
    else if(op==='detach' && page?.account){
      if(tab.tempAccount && !tab.slot)done=await props.call('detachTemporary',{id:tab.id})
      else {
        const pages=detachPage(props.group.pages,page.id)
        if(pages)done=await props.save(pages)
      }
    }
    if(done)emit('done')
  }finally{copying.value=false}
}
async function duplicate() {
  if (!source.value || props.busy || copying.value) return
  if (address.value || JSON.stringify(draft.value)!==source.value.initial) {
    error.value='请先保存或取消当前标签设置'
    return
  }
  copying.value=true
  try {
    if (await props.call('duplicate',{id:source.value.id})) emit('done')
  } finally {
    copying.value=false
  }
}
function reset() {
  source.value = undefined
  draft.value = undefined
  error.value = address.value = ''
  adding.value = false
}
function reveal(tabId?:string) {
  nextTick(()=>{
    const root = panel.value
    if(!root) return
    const row = Array.from(root.querySelectorAll<HTMLElement>('[data-open]')).find(el=>el.dataset.open===tabId)
    if(tabId && row) row.scrollIntoView({block:'nearest'})
    else root.parentElement?.scrollTo(0,0)
  })
}
watch(()=>props.focus,focus=>{
  if (draft.value) return
  const tab=props.tabs.find(t=>t.id===focus.id)
  const page=tab && props.group.pages.find(p=>p.id===(tab.slot || tab.id) && p.profile===tab.profile)
  source.value=undefined
  if (!focus.direct || !tab) return reveal(focus.id)
  const title=[env(tab.profile),tab.title || tab.url].join(' · ')
  if (!page) {
    source.value={id:tab.id,title}
    return
  }
  if (page.account) edit(page)
  else {
    const choice={page:{...page},checked:true}
    draft.value={id:'',name:'',color:'',profile:page.profile,choices:[choice],edit:choice,single:true}
  }
  source.value={id:tab.id,title,initial:JSON.stringify(draft.value)}
  nextTick(()=>{
    const input=panel.value?.querySelector<HTMLInputElement>(page.account?'[aria-label="账号简称"]':'[aria-label="页面名称"]')
    input?.focus()
    input?.select()
  })
},{immediate:true})
function edit(p?:LivePage, profile?:string) {
  const previous = profile ? draft.value : undefined
  reset()
  const a = p?.account
  const active = props.tabs.find(t=>t.id===props.active)
  const envId = profile || p?.profile || props.group.pages.find(row=>row.profile===active?.profile)?.profile || props.group.pages[0]?.profile || active?.profile || ''
  const anchor = p?.id || (!profile && active && (active.slot || active.id))
  const rows = props.group.pages.filter(row=>row.profile===envId && (!row.account || row.account.id===a?.id))
  const choices = rows.map(page=>({page:{...page}, checked:a ? page.account?.id===a.id : page.id===anchor}))
  const color = colors.find(c=>!layout.value.sets.some(rows=>rows[0].account?.color===c)) || colors[0]
  draft.value = {id:a?.id || '',name:a?.name || previous?.name || '',color:a?.color || previous?.color || color,profile:envId,choices,
    edit:choices.find(c=>c.checked && c.page.id===anchor)}
  reveal()
}
function identify(p:LivePage) {
  if (tabFor(p)?.id===props.active || p.id===props.active) return '当前页'
  if (!URL.canParse(p.url)) return ''
  const params = new URL(p.url).searchParams
  const id = params.get('aavid') || params.get('advertiser_id')
  return id && /^\d{5,}$/.test(id) ? '尾号 '+id.slice(-4) : ''
}
function toggle(c:Choice) {
  const d=draft.value!
  if(c.checked) d.edit=c
  else {
    c.promote=false
    if(d.edit===c) d.edit=undefined
  }
  error.value=''
}
function addLink(){
  const d=draft.value!
  if(!address.value.trim()) return
  try {
    const url=webUrl(address.value.trim())
    if(d.choices.some(c=>c.page.url===url) || props.group.pages.some(p=>p.profile===d.profile && p.url===url)) {
      error.value='该环境已有这个网址，请在网页列表中选择'
      return
    }
    const c:Choice={page:{url,name:pageName(url),profile:d.profile,id:''},checked:true,custom:true}
    d.choices.push(c)
    d.edit=c
    adding.value=false
    address.value=error.value=''
  } catch { error.value='请填写有效的网页地址' }
}
async function commit(dissolve=false) {
  const d=draft.value
  if(!d || props.busy) return
  const promote=dissolve ? [] : checked.value.filter(c=>c.promote && c.page.temporary).map(c=>c.page.id)
  if (d.single && d.edit) {
    const changed=d.edit.page
    if(!changed.name.trim()) {error.value='请填写页面名称';return}
    const pages=props.group.pages.map(p=>p.id===changed.id ? changed : p)
    if(!pages.includes(changed)) {error.value='标签已关闭，请重新选择网页';return}
    if(await props.save(pages,promote)) {reset(); emit('done')}
    return
  }
  const name=d.name.trim()
  if(dissolve) {
    if(!d.id || !window.confirm('解除「'+d.name+'」的标签分组？网页和备注会保留。')) return
  } else {
    if(!name) { error.value='请填写账号简称';return }
    if(!checked.value.length) { error.value='请至少选择一个网页';return }
    if(checked.value.some(c=>!c.page.name.trim())) { error.value='请补全所选网页的名称';return }
    if(address.value.trim()) { error.value='请先添加或清空下方网址';return }
  }
  const account = {id:d.id || crypto.randomUUID(),name,color:d.color}
  const members = dissolve ? [] : checked.value.map(c=>({...c.page,account}))
  const sets = [...layout.value.sets]
  const at = sets.findIndex(rows=>rows[0].account?.id===d.id)
  const released = at<0 ? [] : sets[at].filter(p=>!members.some(m=>m.id===p.id)).map(p=>({...p,account:undefined}))
  if(at<0) sets.push(members)
  else sets.splice(at,1,members)
  const loose=layout.value.loose.filter(p=>!members.some(m=>m.id===p.id))
  if(await props.save([...sets.flat(),...released,...loose],promote)) {
    reset()
    reveal(props.active)
  }
}
</script>

<template>
  <section ref="panel" class="labels-panel">
    <div class="line heading">
      <h2>{{ draft?.single ? '编辑网页标签' : draft ? draft.id ? '编辑标签组' : '新建标签组' : source ? '临时标签' : '账号标签组' }}</h2>
      <button v-if="source" class="soft duplicate-tab" :title="'在同一环境复制 '+source.title" :disabled="busy || copying" @click="duplicate"><Copy :size="14"/>复制标签页</button>
      <button v-else-if="!draft && group.pages.length" class="soft create-account" @click="edit()"><Plus :size="14"/>新建</button>
      <button :title="draft?'取消编辑':'返回'" @click="draft ? reset() : emit('done')"><X :size="16"/></button>
    </div>
    <div v-if="source && chosenTab" class="page-actions">
      <strong :title="source.title">{{chosenPage?.name || source.title}}</strong>
      <div class="line">
        <button class="soft direct-close" :disabled="busy || copying || chosenTab.pinned" @click="pageAction('close')"
          :title="chosenTab.pinned?'双击标签取消固定后再关闭':'关闭当前网页，不修改启动页设置'"><X :size="13"/>关闭此页</button>
        <button v-if="chosenPage?.account" class="soft direct-detach" :disabled="busy || copying" @click="pageAction('detach')">移出标签组</button>
        <button v-if="group.id && chosenTab.slot" class="soft direct-demote" :disabled="busy || copying || chosenTab.pinned"
          title="保留当前网页，下次不自动打开" @click="pageAction('demote')">移出启动页</button>
      </div>
    </div>
    <p v-if="source && !draft" class="merge-help">{{ source.title }}<br/>该页重复或处于登录状态，暂时不能保存标签。</p>
    <template v-else-if="!draft">
      <p v-if="!layout.sets.length" class="merge-help">{{group.pages.length ? '拖到同一环境的另一个标签上，停留 1 秒合并。右键标签可改名。' : '先打开两个网页，再把一个标签拖到另一个上停留 1 秒。'}}</p>
      <div v-for="(rows,i) in layout.sets" :key="rows[0].account!.id" class="account-set" :style="{'--color':rows[0].account!.color}">
        <div class="line group-title">
          <button class="title-btn" title="编辑标签组" @click="edit(rows[0])">
            <i/><strong>{{ rows[0].account!.name }}</strong><span>{{ env(rows[0].profile) }}</span>
          </button>
          <button title="整组左移" :disabled="!i || busy" @click="emit('move',rows[0].id,layout.sets[i-1][0].id,'account')"><ArrowUp :size="14"/></button>
          <button title="整组右移" :disabled="i===layout.sets.length-1 || busy" @click="emit('move',rows[0].id,layout.sets[i+1][0].id,'account')"><ArrowDown :size="14"/></button>
          <button title="添加网页" @click="edit(rows[0])"><Plus :size="15"/></button>
        </div>
        <div v-for="(p,j) in rows" :key="p.id" class="line item" :data-open="tabFor(p)?.id" :class="{here:tabFor(p)?.id===active}">
          <button class="link" :title="p.url" @click="visit(p)">
            <span>{{ p.name }}<small v-if="p.temporary"> · 临时</small><small v-else-if="!tabFor(p)"> · 未打开</small></span>
            <small v-if="p.note">{{ p.note }}</small>
          </button>
          <button title="网页左移" :disabled="!j || busy" @click="emit('move',p.id,rows[j-1].id,'page')"><ArrowUp :size="13"/></button>
          <button title="网页右移" :disabled="j===rows.length-1 || busy" @click="emit('move',p.id,rows[j+1].id,'page')"><ArrowDown :size="13"/></button>
          <button title="编辑标签" @click="edit(p)"><Pencil :size="13"/></button>
        </div>
      </div>
      <h3 v-if="layout.loose.length">未分组</h3>
      <div v-for="p in layout.loose" :key="p.id" class="line item" :data-open="tabFor(p)?.id" :class="{here:tabFor(p)?.id===active}">
        <button class="link" :title="p.url" @click="visit(p)"><span>{{p.name}}</span><small>{{env(p.profile)}}{{p.temporary?' · 临时':tabFor(p)?'':' · 未打开'}}{{p.note?' · '+p.note:''}}</small></button>
        <button title="用此网页新建标签组" @click="edit(p)"><Plus :size="15"/></button>
      </div>
    </template>
    <template v-else>
      <div v-if="!draft.single" class="names">
        <label>所属环境<select aria-label="所属环境" :disabled="!!draft.id" :value="draft.profile" @change="edit(undefined,($event.target as HTMLSelectElement).value)">
          <option v-for="p in profiles" :key="p.id" :value="p.id">{{p.name}}</option>
        </select></label>
        <label>账号简称<input aria-label="账号简称" v-model="draft.name" maxlength="4" placeholder="最多 4 字"/></label>
      </div>
      <div v-if="!draft.single" class="swatches" aria-label="标签颜色">
        <button v-for="c in colors" :key="c" :style="{background:c}" :aria-pressed="draft.color===c" :title="c" @click="draft.color=c">
          <Check v-if="draft.color===c" :size="14"/>
        </button>
        <input type="color" v-model="draft.color" title="自定义颜色" aria-label="自定义颜色"/>
      </div>
      <div v-if="!draft.single" class="line choices-head"><b>组内网页 · {{checked.length}}</b>
        <button v-if="group.id" class="soft" @click="adding=!adding;address='';error=''"><Link :size="13"/>添加网址</button>
      </div>
      <div v-if="adding" class="line url-entry"><input v-model="address" placeholder="粘贴网页地址" @keydown.enter="addLink"/><button class="soft" @click="addLink">添加</button></div>
      <p v-if="!draft.choices.length">{{group.id?'此环境没有可选网页，可直接添加网址。':'请先在此环境打开网页。'}}</p>
      <div v-for="c in draft.choices" :key="c.page.id || c.page.url" class="choice">
        <div v-if="!draft.single" class="line">
          <label :title="c.page.url">
            <input type="checkbox" v-model="c.checked" @change="toggle(c)"/>
            <span>{{c.page.name || '待命名'}}</span>
          </label>
          <small v-if="c.custom">新网址</small>
          <small v-else-if="c.page.temporary">临时</small>
          <small v-else-if="identify(c.page)">{{ identify(c.page) }}</small>
          <button v-if="c.checked" class="caption" title="设置名称和备注" @click="draft.edit = draft.edit===c ? undefined : c">
            {{shortCaption(c.page)}}<Pencil :size="12"/>
          </button>
        </div>
        <div v-if="draft.edit===c && c.checked" class="fields">
          <label v-if="c.page.temporary && canPromote(c.page)" class="line promote">
            <input type="checkbox" v-model="c.promote"/>加入工作组启动页
          </label>
          <small v-else-if="c.page.temporary">临时页 · 登录页或已有相同启动网址，仅保存标签</small>
          <div class="names">
            <label>页面名称<input v-model="c.page.name" aria-label="页面名称" maxlength="24"/></label>
            <label>短名<input v-model="c.page.shortName" aria-label="短名" maxlength="4" placeholder="自动"/></label>
          </div>
          <input v-model="c.page.note" aria-label="本页备注" maxlength="60" placeholder="本页备注（选填）"/>
        </div>
      </div>
      <div class="save-row">
        <p v-if="error" role="alert">{{error}}</p>
        <div class="line">
          <button v-if="draft.id" class="release" :disabled="busy" @click="commit(true)">解除分组</button>
          <button class="soft" :disabled="busy" @click="reset">取消</button>
          <button class="primary apply-account" :disabled="busy" @click="commit()">{{draft.single?'保存标签':'保存标签组'}}</button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.labels-panel{color:var(--bz-ink);padding:0 0 3px;border:0}
.page-actions{padding:8px 0 12px;margin-bottom:10px;border-bottom:1px solid var(--bz-line)}
.page-actions strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;margin-bottom:7px}
.page-actions .line{flex-wrap:wrap;gap:6px}
.page-actions .line button{flex:1 0 auto}
.merge-help{margin:0 0 10px;padding:8px 10px;background:var(--bz-band);border-radius:7px;line-height:1.6;overflow-wrap:anywhere}
.line,.swatches{display:flex;align-items:center;gap:3px;min-width:0}
.line button{padding:6px;flex:none;min-height:28px;color:var(--bz-muted);border-radius:6px}
.line button:enabled:hover{background:var(--bz-soft);color:var(--bz-primary)}
.heading{position:sticky;top:-16px;z-index:1;background:white;padding:10px 0;margin-bottom:4px;gap:6px}
.heading h2,.choices-head b{flex:1;margin:0}
h3{font-weight:500;color:var(--bz-muted);font-size:12px;margin:14px 0 3px}
.line .soft,.caption{color:var(--bz-primary);background:var(--bz-soft);padding:5px 9px;font-size:12px;gap:4px}
.account-set{border:1px solid var(--bz-line);border-top:3px solid var(--color);border-radius:8px;overflow:hidden;margin-bottom:12px}
.group-title{background:color-mix(in srgb,var(--color) 7%,white);padding:3px}
.line .title-btn,.line .link,.choice .line label{flex:1;min-width:0;text-align:left;justify-content:flex-start;color:var(--bz-ink)}
.title-btn i{display:block;width:7px;height:7px;background:var(--color);border-radius:100%;flex:none}
.title-btn strong{white-space:nowrap}
.title-btn span,small,.labels-panel p{font-size:12px;color:var(--bz-muted)}
.line span,.line small{min-width:0;max-width:100%;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.choice .line small{flex:none;margin-right:4px}
.item,.choice{padding:3px;border-bottom:1px solid var(--bz-line)}
.item {scroll-margin-top:60px}
.item:last-child{border-bottom:0}
.item.here{background:var(--bz-soft)}
.item.here .link{font-weight:600;color:var(--bz-primary)}
.line .link{align-items:flex-start;flex-direction:column;gap:0}
.names{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.labels-panel label{font-size:12px;color:var(--bz-muted);margin:0;min-width:0}
.labels-panel .promote{margin-bottom:6px;cursor:pointer;color:var(--bz-primary)}
.labels-panel :is(input:not([type]),select){display:block;width:100%;min-width:0;margin:4px 0 0;padding:6px 8px;height:33px;border:1px solid var(--bz-line);border-radius:6px;color:var(--bz-ink);font-size:13px;background:white}
.labels-panel select:disabled{background:var(--bz-bg);opacity:1}
.swatches{justify-content:space-between;margin:14px 5px 18px}
.swatches button,.swatches input{width:22px;height:22px;padding:0;color:white;border-radius:50%;border:none}
.swatches button[aria-pressed=true]{box-shadow:0 0 0 2px white,0 0 0 3px var(--bz-muted)}
.swatches input{background:none;cursor:pointer}
.swatches input::-webkit-color-swatch-wrapper{padding:0}
.swatches input::-webkit-color-swatch{border:1px solid var(--bz-line);border-radius:5px}
.choices-head{margin-bottom:5px}
.choice>.line label{display:flex;gap:7px;align-items:center;min-height:30px;cursor:pointer}
.choice input[type=checkbox]{width:15px;height:15px;flex:none;margin:0}
.fields{background:var(--bz-band);padding:7px 9px 10px;border-radius:6px;margin-bottom:5px}
.fields .names{grid-template-columns:minmax(0,1fr) 80px;margin-bottom:6px}
.save-row{position:sticky;bottom:-16px;padding:11px 0 13px;background:white;border-top:1px solid var(--bz-line)}
.save-row .line{gap:8px}
.save-row .line button{height:34px;margin:0}
.save-row .line .release,.save-row p[role=alert]{color:var(--bz-danger)}
.save-row .line .primary{flex:1;color:white;background:var(--live-action,var(--bz-primary))}
</style>
