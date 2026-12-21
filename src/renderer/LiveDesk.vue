<script setup lang="ts">
import { computed, ref, nextTick, onMounted } from 'vue'
import { badgeStyle } from './badge'
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  ArrowUpRight,
  X,
  MonitorPlay,
  FolderOpen,
  Check,
  Layers,
  Link,
  Palette,
  Copy,
  Files,
  Save,
  MoreHorizontal,
  Pin,
} from 'lucide-vue-next'
import {
  colors,
  icons,
  type Action,
  type LiveGroup,
  type LivePage,
  type Profile,
  type State,
  type Tab,
  webUrl,
} from '../shared'
import { blankProfile, duplicateProfile, groupPages, samePage, pageName } from './live'
import { workspacePages } from './account-layout'
import { starterKey, starterSites } from '../starter-sites'
import GroupTransfer from './GroupTransfer.vue'

const props = defineProps<{
  state: State
  sourceGroup: string
  includeTabs: boolean
  profile: string
  create: boolean
  call: (action: Action, data?: Record<string, unknown>) => Promise<boolean>
}>()
const emit = defineEmits(['created', 'account', 'entered', 'notice'])
const transfer=ref<{source?:LiveGroup}>()
const embedded=!!window.workbench.embedded
function closeTransfer(message?:string){
  transfer.value=undefined
  if(message){
    search.value=filter.value=''
    emit('notice',message)
  }
}
const draft = ref<LiveGroup>()
const filter = ref('')
const search = ref('')
const busy = ref(false)
const destination = ref('')
const allowAuto = ref(false)
const fromGroup = ref('')
const inline = ref(false)
const inlineName = ref('')
const inlineInput = ref<HTMLInputElement>()
const inlineError = computed(() => duplicateProfile(props.state.profiles, inlineName.value))
const paletteOpen = ref(false)
const profiles = computed(() => props.state.profiles.filter((p) => !p.archived))
const account = (id: string) => profiles.value.find((p) => p.id === id)
const starterIds: string[] = JSON.parse(localStorage.getItem(starterKey) || '[]')
const extraLinks = computed(() => starterSites.flatMap((site, i) => {
  const profile = account(starterIds[i])
  if (!profile || (filter.value && profile.group !== filter.value)) return []
  const links = site.more.filter(link => (link.name + profile.name).includes(search.value.trim()))
  return links.length ? [{ profile, links }] : []
}))
async function openLink(profile: string, url: string) {
  const tab = props.state.tabs.find(t => t.profile === profile && t.url === url && !t.error)
  const ok = tab ? await props.call('select', { id: tab.id }) :
    await props.call('open', { mode: 'internal', profile, url })
  if (ok) emit('entered')
}
const candidates = computed(() =>
  props.state.tabs.filter(
    (t) =>
      t.mode === 'internal' &&
      ((!t.slot && (!t.groupId || t.groupId === draft.value?.id)) ||
        (!draft.value?.id && t.groupId && t.groupId === fromGroup.value)) &&
      t.url !== 'bole://home' &&
      !t.login,
  ),
)
const groupTabs = (g: LiveGroup) => props.state.tabs.filter(t => t.groupId === g.id)
const matches = computed(() =>
  props.state.liveGroups.filter(
    (g) =>
      [g.name, ...g.pages.flatMap((p) => [p.name, p.shortName, p.account?.name, p.note, account(p.profile)?.name]),
        ...groupTabs(g).filter(t=>!t.slot).flatMap(t=>[t.title,t.label?.name,t.label?.note,t.tempAccount?.name,account(t.profile)?.name])]
        .join(' ')
        .toLowerCase()
        .includes(search.value.trim().toLowerCase()) &&
      (!filter.value || g.pages.some((p) => account(p.profile)?.group === filter.value)),
  ),
)
const categories = computed(() => [...new Set(profiles.value.map((p) => p.group).filter(Boolean))])
// A row of short links per account keeps repeated destinations together on narrow screens.
// Show the environment separately if its name differs from the account label.
const rowsByGroup = computed(() => matches.value.map(g => {
  const pages = groupPages(props.state, g)
  const compact = pages.length > 3 && pages.every(r => r.page.account && r.profile &&
    r.page.shortName && r.page.shortName.length <= 2)
  const lines: (typeof pages)[] = []
  if (compact) for (const r of pages) {
    const last = lines.at(-1)
    if (last && last[0].page.account?.id === r.page.account?.id) last.push(r)
    else lines.push([r])
  }
  const tabs=groupTabs(g)
  const closable=tabs.filter(t=>!t.slot && !t.pinned).map(t=>t.id)
  const temporary=embedded ? workspacePages(g,tabs).filter(p=>p.temporary).map(page=>{
    const tab=tabs.find(t=>t.id===page.id)!
    const reason=tab.login || tab.loadLogin ? '登录页不能加入' : g.pages.some(p=>samePage(p,page)) ? '已有相同启动页' : ''
    const owner=[account(page.profile)?.name, page.account?.name].filter(Boolean).join(' · ')
    return {page,tab,reason,owner}
  }) : []
  return { g, pages, lines, temporary, closable, open:tabs.length>0 }
}))
type Temporary = typeof rowsByGroup.value[number]['temporary']
type PageRef = Pick<LivePage,'id'|'profile'|'url'>
const refOf = ({id,profile,url}:LivePage):PageRef => ({id,profile,url})
const editing=ref<{group:string;page:LivePage;temporary:boolean;locked:string}>()
const saving=ref<{group:string;selected:PageRef[]}>()
// A tab may close, redirect or switch to a login screen while the checklist is open.
const selectedPages=computed(()=>{
  const group=rowsByGroup.value.find(r=>r.g.id===saving.value?.group)
  return saving.value?.selected.filter(p=>group?.temporary.some(t=>!t.reason && t.page.id===p.id && samePage(p,t.page))) ?? []
})
const selectedPage=(page:LivePage)=>selectedPages.value.some(p=>p.id===page.id)
const pageInput=ref<HTMLInputElement>()
function cancelPage(){
  editing.value=undefined
  saving.value=undefined
}
function editPage(group:LiveGroup,page:LivePage,tab?:Tab,temporary=false){
  cancelPage()
  const locked=tab?.pinned ? '先取消固定再移出' : group.pages.length===1 ? '至少保留一个启动页' : ''
  editing.value={group:group.id,page:{...page},temporary,locked}
  nextTick(()=>pageInput.value?.select())
}
async function changePages(id:string,data:Record<string,unknown>,message:string){
  if(busy.value)return
  busy.value=true
  try{
    if(await props.call('changeGroupPages',{id,...data})){
      cancelPage()
      emit('notice',message)
    }
  }finally{busy.value=false}
}
function saveLabel(){
  const value=editing.value
  if(!value || !value.page.name.trim())return
  const {page}=value
  void changePages(value.group,{edits:[{...refOf(page),name:page.name.trim(),shortName:page.shortName?.trim(),note:page.note?.trim()}]},
    value.temporary?'已更新临时页标签':'已更新启动页标签')
}
function demote(){
  const value=editing.value
  if(!value || value.temporary || value.locked)return
  if(window.confirm('从启动页移出「'+value.page.name+'」？已打开的网页将保留为临时页。'))
    void changePages(value.group,{demote:[value.page.id]},'已从启动页移出')
}
function saveCurrent(g:LiveGroup,temporary:Temporary){
  cancelPage()
  const selected:PageRef[]=[]
  for(const {page,reason} of temporary){
    if(!reason && !selected.some(s=>samePage(s,page)))selected.push(refOf(page))
  }
  if(!temporary.length)return changePages(g.id,{promote:[]},'已保存「'+g.name+'」的启动页顺序')
  saving.value={group:g.id,selected}
}
function choosePage(page:LivePage,checked:boolean){
  if(!saving.value)return
  // A duplicate can replace only the same URL in the same environment.
  const selected=selectedPages.value.filter(p=>p.id!==page.id && !samePage(p,page))
  if(checked)selected.push(refOf(page))
  saving.value.selected=selected
}
function saveSelection(){
  if(!saving.value)return
  const selected=selectedPages.value
  void changePages(saving.value.group,{promote:selected.map(p=>({...p}))},
    selected.length?'已保存工作组，新增 '+selected.length+' 个启动页':'已保存启动页顺序，临时页保持不变')
}
async function closePage(g:LiveGroup,t:Tab){
  if(t.pinned || busy.value)return
  if(await props.call('close',{id:t.id,groupId:g.id,temporary:true,url:t.url}))cancelPage()
}
async function visitOrChoose(page:LivePage,id:string){
  if(saving.value?.group===id)return choosePage(page,!selectedPage(page))
  if(await props.call('select',{id:page.id}))emit('entered')
}
const nameInput = ref<HTMLInputElement>()
function edit(g?: LiveGroup, chosen?: Profile, fromTabs = false) {
  cancelPage()
  const profile = chosen || account(g?.pages[0]?.profile || props.profile) || profiles.value[0]
  if (!profile) return
  fromGroup.value = fromTabs ? props.sourceGroup : ''
  allowAuto.value = !!g && starterIds.length >= 2 && starterIds.slice(0,2).every(id => id && g.pages.some(p => p.profile === id))
  destination.value = allowAuto.value ? '' : profile.id
  paletteOpen.value = inline.value = false
  inlineName.value = ''
  const name = chosen && !props.state.liveGroups.some(v => v.name === chosen.name) ? chosen.name : ''
  draft.value = g
    ? { ...g, pages: g.pages.map((p) => ({ ...p })) }
    : { id: '', name, color: profile.color, icon: profile.icon, pages: [] }
  if (fromTabs) includeOpen()
  if (chosen?.start) add(chosen.start)
  nextTick(() => {
    nameInput.value?.closest('.home')?.scrollTo(0,0)
    nameInput.value?.select()
  })
}
function useProfile(p: Profile) {
  if (!draft.value) return edit(undefined, p)
  if (!draft.value.id && !draft.value.name.trim() && !draft.value.pages.length) {
    if (!props.state.liveGroups.some(g=>g.name===p.name)) draft.value.name = p.name
    draft.value.color = p.color
    draft.value.icon = p.icon
  }
  destination.value = p.id
  inline.value = false
  nextTick(() => nameInput.value?.closest('.home')?.scrollTo(0,0))
}
defineExpose({ useProfile, editGroup: (group:LiveGroup)=>edit(group), hasDraft: computed(() => !!draft.value),
  hasChanges: computed(() => !!draft.value && !!(draft.value.name || draft.value.pages.length || inline.value)) })
function beginInline() {
  inlineName.value = ''
  inline.value = true
  nextTick(() => inlineInput.value?.focus())
}
async function createInline() {
  const name = inlineName.value.trim()
  if (!name || inlineError.value || busy.value) return
  busy.value = true
  try {
    if (!await props.call('profile', {item:blankProfile(props.state.profiles.length, name)})) return
    const added = profiles.value.find(p => p.name === name)
    if (added) useProfile(added)
  } finally { busy.value = false }
}
function includeOpen() {
  for (const t of candidates.value) {
    if ((fromGroup.value && t.groupId !== fromGroup.value) || draft.value?.pages.some(p => samePage(t,p))) continue
    toggle(t)
  }
}
onMounted(() => {
  if (props.create) {
    edit(undefined, undefined, props.includeTabs)
    emit('created')
  }
})
function included(t: Tab) {
  return draft.value?.pages.some(
    (p) => samePage(t, p) && (p.id === t.id || !candidates.value.some((x) => x.id === p.id)),
  )
}
function toggle(t: Tab) {
  const pages = draft.value!.pages
  const i = pages.findIndex((p) => samePage(t, p))
  if (i >= 0 && !included(t)) pages[i].id = t.id
  else if (i >= 0) pages.splice(i, 1)
  else pages.push({ id: t.id, name: pageName(t.url, t.title), profile: t.profile, url: t.url })
}
const sites = starterSites.flatMap((group, i) => [...group.pages, ...group.more].map(p => ({...p, index:i})))
const quickSites = sites.filter(s => starterSites[s.index].pages.some(p => p.url === s.url))
function normalized(url: string) {
  if (!url.trim() || url === 'ccc://lab') return url.trim()
  try { return webUrl(url.trim()) } catch { return '' }
}
function target(index = 0) {
  return destination.value || starterIds[index] || profiles.value[0].id
}
function hasSite(site: typeof sites[number]) {
  return draft.value?.pages.some(p => p.profile === target(site.index) && normalized(p.url) === site.url)
}
function add(url = '', name = pageName(url), profile = target()) {
  const pages = draft.value!.pages
  const blank = pages.find(p => !p.url.trim() && !p.name.trim() && p.profile === profile)
  if (blank) Object.assign(blank, {name,url})
  else pages.push({id:'',name,profile,url})
  if (!url) nextTick(() => {
    const fields = nameInput.value?.closest('.live-editor')?.querySelectorAll<HTMLInputElement>('.live-row .url')
    const field = fields?.[blank ? pages.indexOf(blank) : pages.length - 1]
    field?.focus()
    field?.scrollIntoView({block:'center'})
  })
}
function pasteSites(event: ClipboardEvent, index: number) {
  const pages = draft.value?.pages
  const row = pages?.[index]
  const urls = event.clipboardData?.getData('text/plain').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  if (!pages || !row || !urls || urls.length < 2) return
  event.preventDefault()
  // Pasting several addresses must not replace a previously configured shortcut.
  const blank = !row.url.trim()
  const additions = urls.map((url,i) => ({
    id:'', profile:row.profile, url, name:(blank && !i && row.name) || pageName(normalized(url)),
  }))
  if (blank) pages.splice(index,1,...additions)
  else pages.splice(index+1,0,...additions)
}
function addSite(event: Event) {
  const menu = event.target as HTMLSelectElement
  const site = sites.find(p => p.url === menu.value)
  if (site && !hasSite(site)) add(site.url, site.name, target(site.index))
  menu.value = ''
}
const usedPages = computed(() => draft.value?.pages.filter(p => p.url.trim() || p.name.trim()) || [])
const problem = computed(() => {
  const g = draft.value
  if (!g) return ''
  if (props.state.liveGroups.some(v => v.id !== g.id && v.name === g.name.trim())) return '工作组名称已使用'
  const seen = new Set<string>()
  for (const [i,p] of g.pages.entries()) {
    if (!p.url.trim() && !p.name.trim()) continue
    if (!account(p.profile)) return '第 ' + (i+1) + ' 行需要选择可用环境'
    const address = normalized(p.url)
    if (!address) return '请检查第 ' + (i+1) + ' 行的网址'
    const key = JSON.stringify([p.profile, address])
    if (seen.has(key)) return '第 ' + (i+1) + ' 行与同一环境下的网页重复了'
    seen.add(key)
  }
  return ''
})
const ready = computed(() => !busy.value && !inline.value && !problem.value && !!draft.value?.name.trim() && usedPages.value.length > 0)
async function save(enter: boolean) {
  if (!ready.value || !draft.value) return
  busy.value = true
  try {
    const item = JSON.parse(JSON.stringify(draft.value)) as LiveGroup
    item.pages = item.pages.filter((p) => p.url.trim() || p.name.trim())
    for (const p of item.pages) {
      p.url = p.url.trim()
      if (!p.name.trim()) p.name = pageName(normalized(p.url))
    }
    if (await props.call('saveGroup', { item, enter })) {
      draft.value = undefined
      search.value = filter.value = ''
      if (enter) emit('entered')
    }
  } finally {
    busy.value = false
  }
}
async function closeTemporary(g:LiveGroup,ids:string[]){
  if(window.confirm('关闭「'+g.name+'」中的 '+ids.length+' 个临时页？请先保存网页中的内容。启动页和固定页会保留。'))
    if(await props.call('closeTemporary',{id:g.id,ids,confirmed:true}))cancelPage()
}
function finish(g: LiveGroup, remove: boolean) {
  const pinned = props.state.tabs.filter(t=>t.groupId===g.id && t.pinned).length
  const question = remove
    ? '删除工作组「' + g.name + '」？已打开的标签会回到普通浏览，账号环境不受影响。'
    : pinned ? '关闭「' + g.name + '」未固定的标签？将保留 ' + pinned + ' 个固定页。请先保存网页中的内容。'
    : '关闭「' + g.name + '」的全部标签？请先保存网页中的内容。工作组配置会保留。'
  if (window.confirm(question)) props.call(remove ? 'deleteGroup' : 'closeGroup', { id: g.id })
}
async function enter(g: LiveGroup, slot?: string) {
  if (await props.call('enterGroup', { id: g.id, slot })) emit('entered')
}
</script>

<template>
  <template v-if="!draft">
    <GroupTransfer v-if="transfer" :source="transfer.source" :state="state" :call="call" @close="closeTransfer"/>
    <div v-if="state.liveGroups.length" class="row filters live-filters">
      <div class="search">
        <Search :size="16" /><input v-model="search" placeholder="搜索工作组、环境或网页" />
      </div>
      <select v-if="categories.length" v-model="filter" aria-label="按环境分组筛选">
        <option value="">全部分组</option>
        <option v-for="c in categories" :key="c">{{ c }}</option>
      </select>
      <div class="spacer"></div>
      <button v-if="embedded" class="role-templates" @click="transfer={}"><Files :size="15"/>岗位模板</button>
      <button class="new-env" @click="emit('account')"><Layers :size="15" />新建环境</button>
      <button class="primary new-group" @click="edit()"><Plus :size="16" />新建工作组</button>
    </div>
    <div v-if="!state.liveGroups.length" class="live-empty">
      <MonitorPlay :size="38" />
      <h2>还没有工作组</h2>
      <button class="primary new-group" @click="edit()">
        <FolderOpen :size="16" />新建工作组
      </button>
      <button class="new-env" @click="emit('account')">新建环境</button>
      <button v-if="embedded" class="role-templates" @click="transfer={}"><Files :size="15"/>岗位模板</button>
    </div>
    <p v-else-if="!matches.length && !extraLinks.length">没有找到匹配的工作组</p>
    <div v-if="matches.length" class="group-columns" aria-hidden="true">
      <span>工作组名称</span>
      <span>启动页 <small v-if="embedded">悬停后点 ··· 编辑</small></span>
      <span>操作</span>
    </div>
    <div class="live-grid">
      <section class="live-card" v-for="{g,pages,lines,temporary,closable,open} in rowsByGroup" :key="g.id" :style="{ '--accent': g.color }"
        @keydown.esc="cancelPage"
        @contextmenu="embedded && ($event.preventDefault(), transfer={source:g})">
        <div class="group-name">
          <i class="badge" :style="badgeStyle(g.color,true)">{{ g.icon }}</i>
          <strong :title="g.name">{{ g.name }}</strong>
          <small>{{ new Set(g.pages.map((p) => p.profile)).size }} 个环境 · {{ g.pages.length }} 个网页</small>
          <button v-if="embedded && closable.length" class="close-temporary"
            title="重启时不会自动打开未固定的临时页" @click="closeTemporary(g,closable)">关闭临时页 ({{closable.length}})</button>
        </div>
        <div v-if="lines.length" class="brand-pages">
          <div v-for="line in lines" :key="line[0].page.id" class="brand-line">
            <b :style="{ '--mark':line[0].page.account?.color }" :title="line[0].profile">
              <span>{{ line[0].page.account?.name }}<small v-if="line[0].profile !== line[0].page.account?.name">{{ line[0].profile }}</small></span>
            </b>
            <div>
              <div v-for="r in line" :key="r.page.id" class="startup-cell">
                <button class="live-link"
                  @click="enter(g, r.page.id)"
                  :aria-label="[r.profile !== r.page.account?.name && r.profile,r.page.account?.name,r.page.name,r.status].filter(Boolean).join(' · ')"
                  :title="[r.profile !== r.page.account?.name && r.profile,r.page.account?.name,r.page.name,r.status,r.page.note,r.page.url].filter(Boolean).join(' · ')">
                  <small :data-status="r.status" aria-hidden="true"></small><span>{{ r.page.shortName }}</span>
                </button>
                <button v-if="embedded" class="page-options" :aria-label="'编辑启动页 '+r.page.name" title="更改名称、备注或移出启动页"
                  @click="editPage(g,r.page,r.tab)"><MoreHorizontal :size="15"/></button>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="live-pages">
          <div v-for="r in pages" :key="r.page.id" class="startup-cell">
            <button
              class="live-link"
              @click="enter(g, r.page.id)"
              :title="[r.profile,r.page.account?.name,r.page.name,r.page.note,r.page.url].filter(Boolean).join(' · ')"
            >
              <span><template v-if="r.page.account">{{r.page.account.name}} · </template>{{ r.page.name }}</span>
              <small :data-status="r.status">{{ r.status }}<template v-if="r.profile !== r.page.account?.name && new Set(g.pages.map((p) => p.profile)).size > 1"> · {{ r.profile }}</template></small>
            </button>
            <button v-if="embedded" class="page-options" :aria-label="'编辑启动页 '+r.page.name" title="更改名称、备注或移出启动页"
              @click="editPage(g,r.page,r.tab)"><MoreHorizontal :size="15"/></button>
          </div>
        </div>
        <div class="group-tools">
          <div class="row group-actions">
            <button title="编辑工作组" @click="edit(g)"><Pencil :size="15" /></button>
            <button v-if="embedded" title="复制工作组" aria-label="复制工作组" @click="transfer={source:g}"><Copy :size="15"/></button>
            <button title="删除工作组" @click="finish(g, true)"><Trash2 :size="15" /></button>
            <button
              v-if="open"
              class="quiet"
              @click="finish(g, false)"
            >
              关闭整组
            </button>
            <button class="launch-group" @click="enter(g)">
              {{ open ? '进入工作组' : '打开工作组'
              }}<ArrowUpRight :size="15" />
            </button>
          </div>
          <button v-if="embedded && open && saving?.group!==g.id" class="save-current"
            :disabled="busy" title="保存启动页顺序，选择要保留的临时页" @click="saveCurrent(g,temporary)">
            <Save :size="14"/>保存当前工作组
          </button>
        </div>
        <div v-if="temporary.length || saving?.group===g.id" class="temp-list"
          :class="{choosing:saving?.group===g.id}" @contextmenu.stop>
          <div class="temp-heading">
            <b>临时页 · {{ temporary.length }}</b>
            <span v-if="saving?.group===g.id">勾选要加入的网页，原启动页保留。同一环境的相同网址只能选一个。</span>
            <span v-else>加入启动页后，打开工作组时会一起打开。</span>
          </div>
          <div class="temp-items">
            <div v-for="{page,tab,reason,owner} in temporary" :key="tab.id" class="temp-item">
              <input v-if="saving?.group===g.id" type="checkbox" :aria-label="'加入 '+owner+' '+page.name"
                :checked="selectedPage(page)"
                :disabled="!!reason || busy" @change="choosePage(page,($event.target as HTMLInputElement).checked)"/>
              <button class="temp-info" :title="[owner,page.name,page.note,page.url].filter(Boolean).join(' · ')"
                :disabled="saving?.group===g.id && (!!reason || busy)" @click="visitOrChoose(page,g.id)">
                <span>{{page.name}}</span>
                <small>{{owner}}<template v-if="reason"> · {{reason}}</template></small>
              </button>
              <Pin v-if="tab.pinned" :size="13" aria-label="已固定"/>
              <template v-if="saving?.group!==g.id">
                <button v-if="!reason" class="promote-page" :disabled="busy"
                  @click="changePages(g.id,{promote:[refOf(page)]},'已加入启动页')"><Plus :size="13"/>加入启动页</button>
                <button class="temp-edit" :aria-label="'编辑临时页 '+page.name" title="编辑名称和备注"
                  @click="editPage(g,page,tab,true)"><Pencil :size="14"/></button>
                <button class="temp-close" :aria-label="'关闭临时页 '+page.name" :disabled="tab.pinned || busy"
                  :title="tab.pinned?'双击网页标签取消固定后可关闭':'关闭此临时页'" @click="closePage(g,tab)"><X :size="15"/></button>
              </template>
            </div>
          </div>
          <div v-if="saving?.group===g.id" class="save-options">
            <button :disabled="busy" @click="cancelPage">取消</button>
            <button class="primary confirm-current" :disabled="busy" @click="saveSelection">
              {{selectedPages.length?'保存并加入 '+selectedPages.length+' 页':'仅保存启动页顺序'}}
            </button>
          </div>
        </div>
        <form v-if="editing?.group===g.id" class="quick-page-edit" @submit.prevent="saveLabel" @contextmenu.stop>
          <label>{{editing.temporary?'临时页名称':'启动页名称'}}
            <input :ref="el=>pageInput=el as HTMLInputElement" v-model="editing.page.name" maxlength="24" required/>
          </label>
          <label>短名<input v-model="editing.page.shortName" maxlength="4" placeholder="选填"/></label>
          <label class="page-note">备注<input v-model="editing.page.note" maxlength="60" placeholder="选填"/></label>
          <div class="save-options">
            <button v-if="!editing.temporary" type="button" class="demote-page" :disabled="busy || !!editing.locked"
              @click="demote">{{editing.locked || '移出启动页'}}</button>
            <button type="button" :disabled="busy" @click="cancelPage">取消</button>
            <button type="submit" class="primary" :disabled="busy || !editing.page.name.trim()">保存修改</button>
          </div>
        </form>
      </section>
    </div>
    <section v-if="extraLinks.length" class="site-links" aria-label="常用网址">
      <h2>常用网址</h2>
      <div v-for="{ profile, links } in extraLinks" :key="profile.id" class="site-row">
        <span :title="profile.name">{{ profile.name }}</span>
        <button v-for="site in links" :key="site.url" :title="profile.name + ' · ' + site.url"
                @click="openLink(profile.id, site.url)">
          {{ site.name }}<ArrowUpRight :size="13"/>
        </button>
      </div>
    </section>
  </template>
  <template v-else>
    <div class="row headline group-heading">
      <h1>{{ draft.id ? '编辑' : '新建' }}工作组</h1>
      <button :disabled="busy" @click="draft = undefined"><X :size="16" />取消</button>
    </div>
    <div class="live-editor setup-editor">
      <div class="group-field">
        <label for="group-name">工作组名称</label>
        <input id="group-name" class="field" ref="nameInput" v-model="draft.name"
          aria-label="工作组名称" placeholder="例如 旗舰店运营" maxlength="24"/>
        <button class="style-picker" :aria-expanded="paletteOpen" @click="paletteOpen=!paletteOpen">
          <i class="badge" :style="badgeStyle(draft.color)">{{draft.icon}}</i>外观<Palette :size="14"/>
        </button>
      </div>
      <div v-if="paletteOpen" class="row live-style">
        <button
          v-for="i in icons"
          :key="i"
          :aria-pressed="draft.icon === i"
          @click="draft.icon = i"
        >
          {{ i }}
        </button>
        <div class="spacer"></div>
        <button
          v-for="(c, i) in colors"
          :key="c"
          :aria-label="'配色 ' + (i + 1)"
          :style="{ background: c }"
          @click="draft.color = c"
        >
          <Check v-if="draft.color === c" :size="14" />
        </button>
      </div>
      <div v-if="!inline" class="group-field">
        <label for="group-destination">添加到环境</label>
        <select id="group-destination" v-model="destination" aria-label="添加到环境">
          <option v-if="allowAuto" value="">常用网站按原环境分配</option>
          <option v-for="a in profiles" :key="a.id" :value="a.id">{{ a.name }}</option>
        </select>
        <button class="inline-new-env" @click="beginInline"><Plus :size="15"/>新建环境</button>
      </div>
      <div v-else class="inline-section">
        <div class="group-field">
          <label for="group-new-profile">新环境名称</label>
          <input id="group-new-profile" ref="inlineInput" class="field" v-model="inlineName" placeholder="例如 二店"
            maxlength="24" aria-label="新环境名称" @keydown.enter.prevent="!$event.isComposing && createInline()"
            @keydown.esc="inline=false"/>
          <div class="row">
            <button class="inline-create" :disabled="busy || !inlineName.trim() || !!inlineError" @click="createInline">创建并选用</button>
            <button title="取消新建环境" :disabled="busy" @click="inline=false"><X :size="15"/></button>
          </div>
        </div>
        <div class="setup-error" v-if="inlineError" role="alert">{{inlineError}}</div>
      </div>
      <fieldset :disabled="inline || busy" class="site-picker">
        <div class="site-heading">
          <b>常用网站</b>
          <select aria-label="添加常用网址" @change="addSite">
            <option value="" disabled selected>更多网站</option>
            <optgroup v-for="(group, i) in starterSites" :key="group.name" :label="group.name">
              <option v-for="p in sites.filter(s => s.index === i)" :key="p.url" :value="p.url"
                :disabled="hasSite(p)">{{ p.name }}</option>
            </optgroup>
          </select>
        </div>
        <div class="quick-sites">
          <button v-for="p in quickSites" :key="p.url" :data-site="p.name" :disabled="hasSite(p)"
            :title="account(target(p.index))?.name + ' · ' + p.url"
            @click="add(p.url, p.name, target(p.index))">
            <Check v-if="hasSite(p)" :size="14"/><Plus v-else :size="14"/>{{ p.name }}
          </button>
        </div>
      </fieldset>
      <details v-if="candidates.length" class="candidates">
        <summary>已打开的网页 · {{ candidates.length }}</summary>
        <p v-if="!draft.id && fromGroup">其他组的网页仅复制地址，原标签留在原组。</p>
        <button @click="includeOpen">添加{{fromGroup ? '来源组' : '当前'}}全部网页</button>
        <label v-for="t in candidates" :key="t.id" :title="t.url">
          <input type="checkbox" :checked="included(t)" @change="toggle(t)" />
          {{ account(t.profile)?.name }} · {{ pageName(t.url, t.title) }}
          <small v-if="t.groupId">{{
            state.liveGroups.find((g) => g.id === t.groupId)?.name
          }}</small>
        </label>
      </details>
      <div class="row live-actions">
        <b>工作组启动页 · {{ usedPages.length }}</b>
        <div class="spacer"></div>
        <button class="custom-site" :disabled="inline || busy" @click="add()"><Link :size="14" />添加网址</button>
      </div>
      <div v-for="(p, i) in draft.pages" :key="i" class="live-row">
        <select v-model="p.profile" aria-label="网页所属环境">
          <option v-for="a in profiles" :key="a.id" :value="a.id">{{ a.name }}</option>
        </select>
        <input class="field" v-model="p.name" maxlength="24" placeholder="名称（自动识别）" aria-label="网页名称" />
        <input
          class="field url"
          v-model="p.url"
          @paste="pasteSites($event, i)"
          @blur="p.name ||= pageName(normalized(p.url))"
          placeholder="可粘贴多个网址，每行一个" aria-label="网页地址"
        />
        <button title="移除网页" aria-label="移除网页" @click="draft.pages.splice(i, 1)"><X :size="16" /></button>
      </div>
      <div class="row live-actions footer">
        <span v-if="problem" role="alert" class="setup-error">{{ problem }}</span>
        <span v-else-if="usedPages.length">{{new Set(usedPages.map(p=>p.profile)).size}} 个环境 · {{usedPages.length}} 个网页</span>
        <span v-else>请选择网站或添加网址</span>
        <div class="spacer"></div>
        <button class="group-save" :disabled="!ready" @click="save(false)">仅保存</button>
        <button class="primary" :disabled="!ready" @click="save(true)">保存并进入<ArrowUpRight :size="15"/></button>
      </div>
    </div>
  </template>
</template>

<style scoped>
.group-columns small { color:var(--bz-muted); font-size:11px; margin-left:6px; font-weight:400 }
.group-tools {
  display:grid;
  justify-items:end;
  gap:6px;
  min-width:0;
}
.live-card .group-tools .save-current {
  padding:5px 9px;
  font-size:12px;
  color:var(--bz-primary);
  background:white;
  border:1px solid var(--bz-line);
}
.live-card .group-tools .save-current:hover { background:var(--bz-soft); border-color:currentColor }
.startup-cell { position:relative; min-width:0 }
.live-card .startup-cell .page-options {
  position:absolute;
  top:50%;
  right:0;
  translate:0 -50%;
  padding:4px;
  color:var(--bz-muted);
  background:white;
  opacity:0;
  pointer-events:none;
}
.live-card .startup-cell:is(:hover,:focus-within) .page-options {
  opacity:1;
  pointer-events:auto;
}
.live-card .startup-cell .page-options:hover { background:var(--bz-band); color:var(--bz-primary) }
.temp-list,.quick-page-edit {
  min-width:0;
  grid-column:2/-1;
  margin:10px 0 0 5px;
  padding:10px 0 0;
  border-top:1px dashed var(--bz-line);
  color:var(--bz-muted);
  font-size:12px;
}
.temp-heading,.save-options { display:flex; flex-wrap:wrap; gap:6px 12px; align-items:center }
.temp-heading b { font-weight:600; color:var(--bz-ink) }
.temp-items {
  margin-top:7px;
  display:grid;
  gap:6px;
  grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));
}
.temp-item {
  display:flex;
  align-items:center;
  min-width:0;
  gap:2px;
  padding:3px 4px;
  background:white;
  border:1px solid var(--bz-line);
  border-radius:6px;
}
.temp-item:has(input:checked) { border-color:var(--bz-primary) }
.temp-item input { accent-color:var(--bz-primary) }
.temp-item button { padding:5px; gap:3px; font-size:12px; white-space:nowrap }
.temp-item .temp-info { flex:1; min-width:0; display:grid; grid-template-columns:minmax(0,1fr); text-align:left }
.temp-info span,.temp-info small { text-overflow:ellipsis; overflow:hidden; white-space:nowrap }
.temp-info span { color:var(--bz-ink); font-size:13px }
.temp-info small { font-size:11px; color:var(--bz-muted) }
.temp-item .promote-page,.temp-item button:hover { color:var(--bz-primary) }
.temp-item .temp-close:enabled:hover,.quick-page-edit .demote-page:enabled { color:var(--bz-danger) }
.save-options { justify-content:flex-end; gap:5px; margin-top:7px }
.save-options button { font-size:12px; padding:6px 10px; white-space:nowrap }
.save-options .demote-page { margin-right:auto; padding-left:0 }
.quick-page-edit {
  display:grid;
  grid-template-columns:1fr 80px 1.8fr;
  gap:7px;
  height:auto;
  background:transparent;
  border-radius:0;
  box-shadow:none;
}
.quick-page-edit label { display:grid; min-width:0; gap:4px; margin:0 }
.quick-page-edit input {
  width:100%;
  min-width:0;
  padding:6px 8px;
  border:1px solid var(--bz-line);
  border-radius:5px;
  color:var(--bz-ink);
  font-size:13px;
}
.quick-page-edit .save-options { grid-column:1/-1; margin-top:0 }
@container desk (max-width:740px) {
  .temp-list,.quick-page-edit { grid-column:1/-1; margin-inline:0 }
  .group-tools { max-width:158px }
  .quick-page-edit { grid-template-columns:1fr 76px }
  .page-note { grid-column:1/-1 }
}
</style>
