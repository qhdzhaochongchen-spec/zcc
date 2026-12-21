<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import PluginCenter from './PluginCenter.vue'
import ResourcePanel from './ResourcePanel.vue'
import {
  ArrowLeft,
  Download,
  Image as ImageIcon,
  PanelsTopLeft,
  Blocks,
  ChevronDown,
  ArrowRight,
  RotateCw,
  Plus,
  X,
  Globe,
  Pin,
  Activity,
  Undo2,
  Moon,
  Pencil,
  Save,
  Trash2,
  ArrowUpRight,
  Link,
  FolderOpen,
  Search,
  Archive,
  Home,
  Puzzle,
  Keyboard,
  History,
  ExternalLink,
  Play,
  Check,
  ChevronRight,
  Layers,
  ScanLine,
  MousePointerClick,
  CircleAlert,
  PanelRight,
  RefreshCw,
  SquareArrowOutUpRight,
} from 'lucide-vue-next'
import { type Profile, type Action, type State, type Mode, type LivePage, type LiveGroup, type Tab } from '../shared'
import AccountStrip from './AccountStrip.vue'
import AccountPanel from './AccountPanel.vue'
import { detachPage, moveInLayout, ordinaryPage, splitLayout, workspacePages, type MoveKind } from './account-layout'
import SamePageShortcut from './SamePageShortcut.vue'
import OpenTabSearch from './OpenTabSearch.vue'
import QuickEnvironment from './QuickEnvironment.vue'
import BatchProfiles from './BatchProfiles.vue'
import { badgeStyle } from './badge'
import PageLoadStatus from './PageLoadStatus.vue'
import { pageLoadIssue } from './page-load-status'
import ResumePicker from './ResumePicker.vue'
import { insertSide, useTabMerge, type InsertSide } from './use-tab-merge'
import EnvironmentEditor from './EnvironmentEditor.vue'
import ProfileRemoval from './ProfileRemoval.vue'
import { profileDeleteBlocker } from '../profile-removal'
import { blankProfile } from './live'
import ShortcutInput from './ShortcutInput.vue'
import TaskHistory, { taskNeedsReview } from './TaskHistory.vue'
import LiveWorkspace from './LiveWorkspace.vue'
import { newTabUrl } from '../shared'
import LiveDesk from './LiveDesk.vue'
import { groupPages } from './live'
import PalettePicker from './PalettePicker.vue'
import logo from './zz.svg'
import {defineAsyncComponent} from 'vue'
const PriceStudio=defineAsyncComponent(()=>import('./price/PriceStudio.vue'))
const pricing=ref(false),priceDraft=ref(false)
function openPrice(){priceDraft.value=true;pricing.value=true}
function closePrice(){pricing.value=false;priceDraft.value=false}


const state = ref<State>({
  tabs: [],
  liveGroups: [],
  active: '',
  profiles: [],
  tools: [],
  logs: [],
  running: 0,
  problems: [],
  spaces: [],
  closed: 0,
  bound: '',
})
const current = computed(() => state.value.tabs.find((t) => t.id === state.value.active))
function loadWarning(tab:Tab) {
  const issue=pageLoadIssue(tab)
  return issue==='失败' ? '加载失败' : issue==='需登录' ? issue : ''
}
const currentWarning = computed(() => current.value && loadWarning(current.value))
const envMenu = ref(false)
watch(()=>state.value.active,()=>{envMenu.value=false})
const section = ref(localStorage.getItem('desk-section') || '直播工作组')
watch(section, (value) => localStorage.setItem('desk-section', value))
const liveId = computed(() => current.value?.groupId || '')
watch(liveId, (id) => {
  endTabDrag()
  if (id || pane.value === 4) pane.value = 0
  editing.value = undefined
})
const liveGroup = computed(() => state.value.liveGroups.find((g) => g.id === liveId.value))
const visible = computed(() => state.value.tabs.filter((t) => (t.groupId || '') === liveId.value))
const create = ref(false)
const includeOpenTabs = ref(false)
const deskKey = ref(0)
const groupDesk = ref<InstanceType<typeof LiveDesk>>()
const sourceProfile = ref('')
const sourceGroup = ref('')
async function manage(newGroup = false, includeTabs = false) {
  if (home.value && groupDesk.value?.hasChanges) {
    section.value = '直播工作组'
    return
  }
  sourceGroup.value = includeTabs ? liveId.value : ''
  sourceProfile.value = newGroup ? current.value?.profile || '' : ''
  includeOpenTabs.value = includeTabs
  section.value = '直播工作组'
  create.value = newGroup
  deskKey.value++
  await call('deskHome')
}
async function switchTo(event: Event) {
  const select = event.target as HTMLSelectElement
  const id = select.value
  select.value = liveId.value
  if (id === 'create') return manage(true)
  if (id === 'manage') return manage()
  if ((await call('enterGroup', { id })) && id) pane.value = 0
}
const enabled = computed(() => state.value.tools.filter((t) => t.enabled).length)
const native = !!window.workbench.nativeEdge
const embedded = !!window.workbench.embedded
const frame=window.workbench.windowFrame
const mergedFrame=ref(!!frame), maximized=ref(!!frame?.maximized)
const businessPage = computed(() => native && /^https?:/.test(current.value?.url || '') && !current.value?.error)
const edgePage = computed(() => businessPage.value && !embedded)
const modes: Record<Mode, string> = { internal: native ? 'Microsoft Edge' : '内置浏览器', chrome: 'Chrome', msedge: 'Edge' }
const panels = [
  { name: '工具', icon: Puzzle },
  { name: '环境', icon: Layers },
  { name: '快捷键', icon: Keyboard },
  { name: '记录', icon: History },
]
const pane = ref(native ? 0 : 1)
// Ordinary browsing reuses the label UI, but never creates a workgroup or changes a WebView's binding.
const labelGroup = computed<LiveGroup>(()=>liveGroup.value ? {
  ...liveGroup.value, pages:workspacePages(liveGroup.value,visible.value),
} : {
  id:'', name:'普通浏览', color:'', icon:'',
  pages:visible.value.flatMap(t=>ordinaryPage(t) || []),
})
const labelTabs = computed(()=>liveGroup.value ? visible.value : visible.value.map(t=>
  /^https?:/.test(t.url) && t.mode==='internal' ? {...t,slot:t.id} : t))
const grouped = computed(() => embedded && labelGroup.value.pages.some(p => p.account))
const tabFocus = ref({ id: '', direct:false })
const previousPane = ref(0)
const panel = ref<InstanceType<typeof AccountPanel>>()
function showExtra(index: number, id = '', direct=false) {
  if (panel.value?.editing) return notice('请先保存或取消当前标签设置')
  if (pane.value < 4) previousPane.value = pane.value
  if (index === 4) tabFocus.value = {id,direct}
  pane.value = index
  nextTick(() => document.querySelector('aside>.body')?.scrollTo(0,0))
}
function doneExtra() { pane.value = previousPane.value }
const savingLayout = ref(false)
async function saveLayout(pages: LivePage[], promote?:string[]) {
  if (savingLayout.value || !embedded) return false
  savingLayout.value = true
  try {
    if (!liveGroup.value) return await call('saveTabLabels',{pages:JSON.parse(JSON.stringify(pages))})
    const {saved,temporary}=splitLayout(pages,promote)
    return await call('saveGroup', JSON.parse(JSON.stringify({
      item:{...liveGroup.value,pages:saved}, temporary, layout:true,
    })))
  } finally { savingLayout.value = false }
}
function moveLabels(source:string, target:string, kind:MoveKind, side?:InsertSide) {
  if (panel.value?.editing) return notice('请先保存或取消当前标签设置')
  const pages = moveInLayout(labelGroup.value.pages,source,target,kind,side)
  if (pages) void saveLayout(pages)
}
async function detachTab(id:string) {
  if (panel.value?.editing) return notice('请先保存或取消当前标签设置')
  const tab = labelTabs.value.find(t => t.id === id)
  if (!tab || savingLayout.value) return
  if (tab.tempAccount && !tab.slot) return await call('detachTemporary',{id})
  const pages = tab.slot && detachPage(labelGroup.value.pages,tab.slot)
  if (pages) void saveLayout(pages)
}
function labelFor(tab:Tab) {
  return tab.groupId && tab.slot ? liveGroup.value?.pages.find(p=>p.id===tab.slot) : tab.label
}
function tabHint(tab:Tab) {
  const label=labelFor(tab)
  return [profileById(tab.profile)?.name, label?.name, tab.title!==label?.name && tab.title, label?.note].filter(Boolean).join(' · ')
}
function editTab(id:string) {
  const tab = labelTabs.value.find(t=>t.id===id)
  if (!embedded || !tab || !/^https?:/.test(tab.url)) return
  if ((home.value && groupDesk.value?.hasChanges) || editing.value)
    return notice('请先保存或取消当前编辑')
  showExtra(4,id,true)
}
async function mergeTabs(source:string, target:string) {
  drag.value = ''
  if (!embedded || savingLayout.value) return
  if (panel.value?.editing) return notice('请先保存或取消当前标签设置')
  savingLayout.value=true
  try {
    if (await call('mergeAccountTabs',{source,target})) notice('已合并，右键可改名',true)
  } finally { savingLayout.value=false }
}
async function undoMerge(){
  if (panel.value?.editing || savingLayout.value) return notice('请先保存或取消当前标签设置')
  if(await call('undoTabMerge')) message.value=''
}
function pickOpenTab(id:string) {
  const tab=state.value.tabs.find(t=>t.id===id)
  if(!tab || id===state.value.active) return
  if((home.value && groupDesk.value?.hasChanges) || editing.value || panel.value?.editing)
    return notice('请先保存或取消当前编辑')
  void call('select',{id})
}
function openPlus(profile=current.value?.profile || newProfile.value){
  envMenu.value=false
  if(!embedded) return open()
  return call('open',{mode:'internal',profile,url:newTabUrl})
}
const resuming = ref(false)
async function resumeSession(keys?:string[]) {
  if (resuming.value || !state.value.previousSession) return
  resuming.value = true
  try {
    if (await call('resumeSession', keys ? {keys} : {}) && pane.value === 5) doneExtra()
  } finally { resuming.value = false }
}
const home = computed(() => current.value?.url === 'bole://home')
const editingShortcut=ref('')
watch(pane,()=>{editingShortcut.value=''})
watch(editingShortcut,(id,_,cleanup)=>{
  if(!id)return
  const cancel=()=>{editingShortcut.value=''}
  window.addEventListener('blur',cancel)
  cleanup(()=>window.removeEventListener('blur',cancel))
})
const workMode=ref<'扩展工作台'|'资源下载'|'我的插件'|'通用工具'|''>('')
const available = computed(() => state.value.profiles.filter((p) => !p.archived))
const profileById = (id?: string) => state.value.profiles.find((p) => p.id === id)
const currentProfile = computed(() => profileById(current.value?.profile))
const selected = computed(() => profileById(newProfile.value))
const editing = ref<Profile>()
const group = ref('')
const filter = ref('')
const groups = computed(() => [...new Set(available.value.map((p) => p.group).filter(Boolean))])
const matching = computed(() =>
  available.value.filter(
    (p) =>
      (!group.value || group.value === p.group) &&
      (p.name + p.group).toLowerCase().includes(filter.value.trim().toLowerCase()),
  ),
)
const spaceName = ref('')
function forget(name: string) {
  if (window.confirm('删除工作区「' + name + '」？')) call('forget', { name })
}
const bound = computed(() => state.value.tabs.find((t) => t.id === state.value.bound))
const commandTarget = computed(() => (state.value.bound ? bound.value : current.value))
const showArchived = ref(false)
const deletingProfile = ref('')
const removalId = ref('')
const removal = computed(()=>profileById(removalId.value))
function deleteProfile(p: Profile) {
  if (!embedded || deletingProfile.value || removal.value || !profileById(p.id)) return
  envMenu.value=false
  removalId.value=p.id
}
async function editProfileGroup(id:string) {
  if (groupDesk.value?.hasDraft || editing.value) {
    if (groupDesk.value?.hasDraft) section.value='直播工作组'
    return notice('请先保存或取消当前编辑')
  }
  if (!home.value) await manage()
  section.value='直播工作组'
  await nextTick()
  const target=state.value.liveGroups.find(g=>g.id===id)
  if (target && groupDesk.value) groupDesk.value.editGroup(target)
}
async function confirmProfileRemoval() {
  const p=removal.value
  if (!embedded || !p || deletingProfile.value || profileDeleteBlocker(state.value,p.id)) return
  deletingProfile.value = p.id
  try {
    if (await call('deleteProfile', { id: p.id, confirmed: true })) {
      removalId.value=''
      if (group.value && !groups.value.includes(group.value)) group.value = ''
      notice('已删除环境「' + p.name + '」')
    }
  } finally {
    deletingProfile.value = ''
  }
}
const drag = ref('')
const tabMerge = useTabMerge(mergeTabs)
const tabInsert = ref<{id:string; side:InsertSide}>()
function beginTabDrag(event:DragEvent, tab:Tab) {
  drag.value = tab.id
  tabInsert.value = undefined
  if (embedded) tabMerge.start(event,tab)
}
function overTab(event:DragEvent, tab:Tab) {
  const side = insertSide(event)
  tabInsert.value = side && drag.value && drag.value !== tab.id ? {id:tab.id, side} : undefined
  tabMerge.over(event,tab,side)
}
function leaveTab(event:DragEvent, tab:Tab) {
  if (event.relatedTarget instanceof Node && (event.currentTarget as Element).contains(event.relatedTarget)) return
  if (tabInsert.value?.id === tab.id) tabInsert.value = undefined
  tabMerge.leave(event,tab)
}
function endTabDrag() {
  drag.value=''
  tabInsert.value = undefined
  tabMerge.end()
}
async function choose(id: string) {
  const matches = visible.value.filter(t => t.profile === id)
  const t = matches.find(t => t.url !== 'bole://home')
  newProfile.value = id
  if (t) return call('select', { id: t.id })
  const start = profileById(id)?.start
  if (start) {
    if (id === current.value?.profile && home.value) return call('navigate', { url: start })
    return open('internal', id)
  }
  if (matches.length) await call('select', { id: matches[0].id })
  else await call('open', { mode: 'internal', profile: id, url: 'bole://home' })
  await nextTick()
  if (current.value?.profile === id && home.value) document.querySelector<HTMLInputElement>('.toolbar input')?.focus()
}
function edit(p: Profile) {
  editing.value = { ...p }
  if (!home.value) pane.value = 1
}
function addProfile() {
  edit(blankProfile(state.value.profiles.length))
}
async function useForGroup(p: Profile) {
  section.value = '直播工作组'
  await nextTick()
  groupDesk.value?.useProfile(p)
}
async function savedProfile(p: Profile, thenGroup: boolean) {
  editing.value = undefined
  newProfile.value = p.id
  group.value = filter.value = ''
  if (thenGroup) return useForGroup(p)
  if (home.value) section.value = '账号环境'
}
function reorder(id: string, event?:DragEvent) {
  if (drag.value && drag.value !== id && !tabMerge.consumed.value) {
    const list = visible.value
    const before = event && insertSide(event) === 'after'
      ? list[list.findIndex(t => t.id === id) + 1]?.id || '' : id
    if (before !== drag.value) call('move', { id: drag.value, before })
  }
  endTabDrag()
}
const address = ref('')
const newProfile = ref('默认环境')
const newMode = ref<Mode>('internal')
const host = ref<HTMLElement>()
const message = ref('')
const merged = ref(false)
let timeout: ReturnType<typeof setTimeout>
function notice(text:string, mergeFeedback=false){
  merged.value=mergeFeedback
  message.value=text
  clearTimeout(timeout)
  timeout=setTimeout(() => (message.value = ''), mergeFeedback ? 5000 : 4500)
}
async function call(action: Action, data?: Record<string, unknown>) {
  try {
    await window.workbench.call(action, data)
    return true
  } catch (e) {
    notice(String(e).split('Error: ').at(-1) || '操作失败')
    return false
  }
}
function open(
  mode: Mode = current.value?.mode || 'internal',
  profile = current.value?.profile || newProfile.value,
) {
  const start = profileById(profile)?.start
  call('open', { mode, profile, url: start || (mode === 'internal' ? 'bole://home' : 'ccc://lab') })
}
function layout() {
  const rect = host.value?.getBoundingClientRect()
  if (!rect) return
  const show = !pricing.value && !home.value && !current.value?.error && current.value?.mode === 'internal'
  call('bounds', {
    ...(native ? { id: businessPage.value ? current.value?.id : '' } : {}),
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: show ? Math.round(rect.width) : 0,
    height: show ? Math.round(rect.height) : 0,
  })
}
watch(pricing,()=>nextTick(layout))
watch(()=>[liveId.value,current.value?.profile].join(':'),closePrice)
const letters = '1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
watch(
  () => [state.value.active, current.value?.url] as const,
  ([id, url], old) => {
    if (old && id === old[0] && url === old[1]) return
    address.value = url === 'bole://home' ? '' : url || ''
    if (current.value) newProfile.value = current.value.profile
    nextTick(() =>
      document
        .querySelector('.tab.active')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    )
  },
)
watch(
  () => [state.value.active, current.value?.error, home.value, edgePage.value],
  () => nextTick(layout),
)
onMounted(() => {
  if(frame){
    window.addEventListener('frame-state',event=>{maximized.value=(event as CustomEvent).detail===true})
    frame.run('ready').catch(()=>{mergedFrame.value=false})
  }
  window.workbench.watchNotice?.(notice)
  window.workbench.watch((data) => {
    state.value = data
    if (!available.value.some((p) => p.id === newProfile.value))
      newProfile.value = available.value[0]?.id || ''
  })
  new ResizeObserver(layout).observe(host.value!)
  call('get')
})
</script>
<template>
  <div class="shell" :class="{'merged-frame':mergedFrame}" :inert="pricing">
    <header>
      <button class="brand" aria-label="Zz · 管理工作组" title="管理工作组" @click="manage()">
        <img :src="logo" alt="" /><span>Zz</span>
      </button>
      <label v-if="state.liveGroups.length" class="switch-entry" :style="{ '--accent': liveGroup?.color }">
        <Layers :size="15" />
        <span>{{ liveGroup ? '工作组 · ' + liveGroup.name : '切换工作组' }}</span>
        <select
          class="live-switch"
          aria-label="切换工作组"
          :title="liveGroup ? '切换工作组 · ' + liveGroup.name : '切换工作组'"
          :value="liveId"
          @change="switchTo"
        >
          <option value="">普通浏览</option>
          <option v-for="g in state.liveGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
          <option value="create">新建工作组…</option>
          <option value="manage">管理工作组…</option>
        </select>
      </label>
      <button v-else class="switch-entry empty" @click="manage()">
        <Layers :size="15" />工作组
      </button>
      <AccountStrip v-if="grouped" :group="labelGroup" :tabs="labelTabs" :profiles="state.profiles"
        :active="state.active" @select="call('select',{id:$event})" @close="call('close',{id:$event})" @edit="editTab" @merge="mergeTabs"
        @pin="call('pin',{id:$event})" @manage="showExtra(4,$event)" @move="moveLabels"
        @detach="detachTab" @new-page="call('newAccountTab',{id:$event})"/>
      <div v-else
        class="tabs" :class="{'fit-tabs': embedded && liveGroup}"
        @wheel.prevent="
          ($event.currentTarget as HTMLElement).scrollLeft += $event.deltaY || $event.deltaX
        "
      >
        <div
          v-for="tab in visible"
          :key="tab.id"
          :data-tab="tab.id"
          :data-drop-edge="tabInsert?.id === tab.id ? tabInsert.side : undefined"
          :class="['tab', { active: tab.id === state.active, merging:tabMerge.pending.value===tab.id }]"
          :style="{ '--accent': profileById(tab.profile)?.color }"
          :title="tabHint(tab)"
          draggable="true"
          @dragstart="beginTabDrag($event,tab)"
          @dragend="endTabDrag"
          @dragover.prevent="overTab($event,tab)"
          @dragleave="leaveTab($event,tab)"
          @drop.prevent="reorder(tab.id,$event)"
          @contextmenu="embedded && ($event.preventDefault(), editTab(tab.id))"
          @mousedown.middle.prevent="call('close', { id: tab.id })"
          @dblclick="call('pin', { id: tab.id })"
          @click="call('select', { id: tab.id })"
        >
          <component
            :is="
              tab.sleeping
                ? Moon
                : tab.realtime
                  ? Activity
                  : tab.pinned
                    ? Pin
                    : tab.mode !== 'internal'
                      ? ExternalLink
                      : tab.url === 'bole://home'
                        ? Home
                        : Globe
            "
            :size="15"
          />
          <span
            ><small>{{ profileById(tab.profile)?.name }}</small
            >{{ tab.url === 'bole://home' ? '首页' : labelFor(tab)?.shortName || labelFor(tab)?.name || tab.title || tab.url }}</span
          >
          <button v-if="!embedded || !tab.pinned" title="关闭标签" @click.stop="call('close', { id: tab.id })">
            <X :size="14" />
          </button>
        </div>
      </div>
      <button
        class="add"
        aria-label="新建标签" :aria-expanded="envMenu"
        :title="embedded?'新建标签 · 右键选择或新建环境':'新建标签'"
        @dragover.prevent
        @drop.prevent="reorder('')"
        @click="openPlus()"
        @contextmenu.prevent="embedded && (envMenu=!envMenu)"
      >
        <Plus :size="19" />
      </button>
      <button title="恢复关闭的标签" :disabled="!state.closed" @click="call('undo')">
        <Undo2 :size="17" />
      </button>
      <OpenTabSearch v-if="embedded" :state="state" @select="pickOpenTab"/>
      <button v-if="embedded" class="manage-labels" title="账号标签组 · 拖到同环境的另一页停留 1 秒即可合并" :aria-pressed="pane===4"
        @click="showExtra(4,state.active)"><PanelsTopLeft :size="16"/>标签组</button>
      <div v-if="embedded && state.previousSession" class="last-session">
        <button :disabled="resuming" :title="'一键复用上次的 '+state.previousSession.count+' 个网页'" class="reuse-now"
          @click="resumeSession()"><History :size="15"/><span>复用上次</span></button>
        <button class="session-history" :aria-pressed="pane===5"
          title="查看上次打开的网页" @click="showExtra(5)"><ChevronDown :size="14"/></button>
      </div>
      <div class="spacer"></div>
      <template v-if="edgePage && current">
        <button title="固定标签" :class="{ accent: current.pinned }" @click="call('pin', { id: current.id })"><Pin :size="16" /></button>
        <button title="保持工作台标签运行，Edge 节能策略仍由浏览器控制" :class="{ accent: current.realtime }" @click="call('realtime', { id: current.id, enabled: !current.realtime })"><Activity :size="16" />实时</button>
        <button title="显示或收起工具栏" @click="pane = pane === -1 ? 0 : -1"><PanelRight :size="16" /></button>
      </template>
      <button v-if="edgePage" class="account" @click="pane = 1">
        <i class="badge" :style="badgeStyle(profileById(current?.profile)?.color)">{{
          profileById(current?.profile)?.icon
        }}</i
        >{{ profileById(current?.profile)?.name || '选择环境' }}<ChevronRight :size="14" />
      </button>
    </header>
    <div class="workspace">
      <main>
        <div v-if="!edgePage" class="toolbar">
          <button title="后退" :disabled="(native && !businessPage) || home || !current" @click="call('back')">
            <ArrowLeft />
          </button>
          <button title="前进" :disabled="(native && !businessPage) || home || !current" @click="call('forward')">
            <ArrowRight />
          </button>
          <button title="刷新" :disabled="home || !current" @click="call('reload')">
            <RotateCw :class="{ spin: current?.loading || current?.loadState === 'loading' }" />
          </button>
          <form @submit.prevent="address.trim() && call('navigate', { url: address.trim() })">
            <Globe :size="15" />
            <input
              aria-label="网址"
              v-model="address"
              :disabled="!current"
              placeholder="输入网址"
              @focus="($event.target as HTMLInputElement).select()"
            />
          </form>
          <b v-if="currentWarning" class="bad">{{ currentWarning }}</b>
          <button
            title="固定标签"
            :disabled="!current || current.mode !== 'internal' || home"
            :class="{ accent: current?.pinned }"
            @click="call('pin', { id: current?.id })"
          >
            <Pin />
          </button>
          <button
            v-if="current?.mode === 'internal' && !home"
            title="后台实时运行"
            class="realtime"
            :aria-pressed="current.realtime"
            @click="call('realtime', { id: current.id, enabled: !current.realtime })"
          >
            <Activity />实时
          </button>
          <button class="account" title="显示或收起工具栏"
            :aria-label="(currentProfile?.name || '当前环境') + (pane === -1 ? '，显示工具栏' : '，收起工具栏')"
            :aria-expanded="pane !== -1" aria-controls="workbench-tools"
            @click="pane = pane === -1 ? 0 : -1" @contextmenu.prevent="pane = 1">
            <i v-if="currentProfile" class="badge" :style="badgeStyle(currentProfile.color)">{{ currentProfile.icon }}</i>
            <span :title="currentProfile?.name">{{ currentProfile?.name || '工具栏' }}</span>
            <ChevronRight :size="14"/>
          </button>
        </div>
        <div ref="host" class="host">
          <div v-if="!current || home" class="home">
            <div class="desk">
              <div class="desk-tabs">
                <button
                  v-for="s in ['直播工作组', '账号环境', '工作区']"
                  :key="s"
                  :class="{ chosen: section === s }"
                  :aria-pressed="section === s"
                  @click="section = s"
                >
                  {{ s === '直播工作组' ? '工作组' : s }}
                </button>
                <div v-if="embedded && state.previousSession" class="session-home">
                  <button :disabled="resuming" @click="resumeSession()"><History :size="15"/>恢复上次 · {{ state.previousSession.count }} 页</button>
                  <button title="查看上次网页列表" @click="showExtra(5)"><ChevronDown :size="15"/></button>
                </div>
              </div>
              <div v-show="section === '直播工作组'">
                <LiveDesk
                  ref="groupDesk"
                  :key="deskKey"
                  :state="state"
                  :source-group="sourceGroup"
                  :include-tabs="includeOpenTabs"
                  :profile="sourceProfile || newProfile || current?.profile || ''"
                  :create="create"
                  :call="call"
                  @created="create = includeOpenTabs = false; sourceProfile = sourceGroup = ''"
                  @account="addProfile"
                  @notice="notice($event)"
                  @entered="pane = 0"
                />
              </div>
              <template v-if="section === '账号环境'">
                <div class="row headline">
                  <h1>账号环境</h1>
                  <div class="spacer"></div>
                  <BatchProfiles v-if="embedded" :profiles="state.profiles" @created="filter = ''; group = ''; notice('已创建 ' + $event + ' 个环境')"/>
                  <button class="primary add-environment" @click="addProfile"><Plus :size="16" />新建环境</button>
                </div>
                <div class="row filters">
                  <div class="search">
                    <Search :size="16" /><input v-model="filter" placeholder="搜索环境" />
                  </div>
                  <select v-model="group" aria-label="筛选分组">
                    <option value="">全部分组</option>
                    <option v-for="g in groups">{{ g }}</option>
                  </select>
                </div>
                <div class="cards">
                  <div
                    v-for="p in matching"
                    :key="p.id"
                    class="card"
                    :style="{ '--accent': p.color }"
                    :class="{ here: current?.profile === p.id }"
                  >
                    <div class="row">
                      <i class="badge" :style="badgeStyle(p.color,true)">{{ p.icon }}</i>
                      <div class="spacer"></div>
                      <button title="编辑环境" @click="edit(p)">
                        <Pencil :size="15" />
                      </button>
                      <button v-if="embedded" class="delete-profile" :title="'删除环境「'+p.name+'」'"
                        :disabled="!!removal || !!deletingProfile" @click="deleteProfile(p)">
                        <Trash2 :size="14"/>删除环境
                      </button>
                    </div>
                    <button class="launch" @click="choose(p.id)">
                      <strong>{{ p.name }}</strong
                      ><ArrowUpRight :size="17" />
                    </button>
                    <small>{{ p.group ? p.group + ' · ' : '' }}{{ state.tabs.filter(t => t.profile === p.id && t.url !== 'bole://home').length }} 个网页</small>
                    <button class="env-to-group" @click="useForGroup(p)">
                      <Plus :size="14" />{{ groupDesk?.hasDraft ? '用于当前工作组' : '用此环境建组' }}
                    </button>
                  </div>
                </div>
                <p v-if="!matching.length">无匹配环境</p>
              </template>
              <template v-if="section === '工作区'">
                <div class="row headline">
                  <h1>工作区</h1>
                  <div class="spacer"></div>
                </div>
                <div class="spacebar">
                  <input
                    v-model="spaceName"
                    maxlength="24"
                    placeholder="工作区名称"
                    @keyup.enter="
                      spaceName.trim() &&
                      call('space', { name: spaceName }).then((ok) => {
                        if (ok) spaceName = ''
                      })
                    "
                  /><button
                    :disabled="!spaceName.trim()"
                    @click="
                      call('space', { name: spaceName }).then((ok) => {
                        if (ok) spaceName = ''
                      })
                    "
                  >
                    <Save :size="15" />{{ native ? '保存网页标签' : '保存内置标签' }}
                  </button>
                </div>
                <div v-for="s in state.spaces" class="row saved">
                  <button @click="call('restore', { name: s.name })">
                    <FolderOpen :size="17" />{{ s.name }}
                    <small>{{ s.count }} 个标签</small></button
                  ><button title="删除工作区" @click="forget(s.name)"><Trash2 :size="15" /></button>
                </div>
              </template>
            </div>
          </div>
          <div v-else-if="native && current.url === 'ccc://lab'" />
          <div v-else-if="current.error">
            <CircleAlert />
            <h2>无法打开页面</h2>
            <p>{{ current.error }}</p>
            <button
              class="primary"
              @click="call('open', { mode: 'internal', profile: newProfile, url: 'bole://home' })"
            >
              首页
            </button>
          </div>
          <div v-else-if="edgePage">
            <p v-if="current.loading">正在打开 Microsoft Edge…</p>
            <button v-else class="primary" @click="call('focus')">定位 Edge 窗口</button>
          </div>
          <div v-else-if="current.mode !== 'internal'">
            <SquareArrowOutUpRight class="large" />
            <h2>{{ modes[current.mode] }} · {{ profileById(current.profile)?.name }}</h2>
            <p v-if="current.loading">正在启动…</p>
            <button class="primary" @click="call('focus')">定位到外部页面</button>
          </div>
          <template v-if="native">
            <iframe v-for="lab in state.tabs.filter(t => t.url === 'ccc://lab')" :key="lab.id"
              v-show="current?.id === lab.id" :id="'lab-'+lab.id" title="插件测试页"
              :src="'/lab.html#'+encodeURIComponent(lab.profile)" style="border:0;width:100%;height:100%;grid-area:1/1" />
          </template>
        </div>
        <div class="desk-footer">
        <button class="status" @click="pane = 3">
          <History :size="15" /> 最近任务
          <template v-if="state.logs[0]">
            <b :class="{ bad: taskNeedsReview(state.logs[0]) }">{{ state.logs[0].state }}</b>
            <span>{{ state.logs[0].title }}　{{ state.logs[0].result }}</span>
          </template>
          <span v-else>暂无运行记录</span>
          <div class="spacer"></div>
          <ChevronRight :size="16" />
        </button>
        <PageLoadStatus v-if="embedded" :state="state" @open="showExtra(6)"/>
        </div>
      </main>
      <aside id="workbench-tools" v-if="pane !== -1 || envMenu || removal" :class="{'env-menu-open':envMenu || removal}">
        <ProfileRemoval v-if="removal" :profile="removal" :state="state" :call="call" :busy="!!deletingProfile"
          @dismiss="removalId=''" @edit="editProfileGroup" @confirm="confirmProfileRemoval"/>
        <QuickEnvironment v-else-if="envMenu" :profiles="state.profiles" :current="current?.profile"
          @dismiss="envMenu=false" @open="openPlus"/>
        <nav :inert="!!removal">
          <button
            v-for="(p, i) in panels"
            :key="p.name"
            :class="{ selected: pane === i }"
            :aria-pressed="pane === i"
            @click="pane = i"
          >
            <component :is="p.icon" />{{ p.name }}
          </button>
          <PalettePicker v-if="embedded && !envMenu"/>
        </nav>
        <div class="body" :inert="!!removal" :data-panel="pane" :class="{'work-body':pane===0 && embedded && workMode==='扩展工作台'}">
          <template v-if="pane === 0">
            <div v-if="embedded && !workMode" class="work-picker">
              <h2>工作板块</h2>
              <button class="enter-live" @click="workMode='扩展工作台'"><Blocks/><b>扩展工作台</b><ChevronRight/></button>
              <button class="enter-price" @click="openPrice"><ImageIcon/><b>素材 · 图片改价</b><ChevronRight/></button>
              <button class="enter-resources" @click="workMode='资源下载'"><Download/><b>资源下载</b><ChevronRight/></button>
              <button class="enter-plugins" @click="workMode='我的插件'"><Blocks/><b>我的插件</b><ChevronRight/></button>
              <button @click="workMode='通用工具'"><Puzzle/><b>通用工具</b><ChevronRight/></button>
            </div>
            <LiveWorkspace v-else-if="embedded && workMode==='扩展工作台' && current" :state="state" :tab="current" :call="call" @back="workMode=''"/>
            <ResourcePanel v-else-if="embedded && workMode==='资源下载'" :current="current" :profile-name="currentProfile?.name" @back="workMode=''"/>
            <PluginCenter v-else-if="embedded && workMode==='我的插件'" :state="state" :current="current" @back="workMode=''"/>
            <template v-else>
            <button v-if="embedded" class="work-back" @click="workMode=''">‹ 工作板块</button>
            <details v-if="liveGroup" class="live-summary" open>
              <summary>{{ liveGroup.name }} · {{ liveGroup.pages.length }} 个网页</summary>
              <div v-for="r in groupPages(state, liveGroup)" :key="r.page.id" class="live-visit">
                <button
                  class="live-link"
                  :class="{ here: r.tab?.id === state.active }"
                  :title="r.profile + ' · ' + r.page.url"
                  @click="call('enterGroup', { id: liveId, slot: r.page.id })"
                >
                  <span
                    >{{ r.page.account ? r.page.account.name+' · '+r.page.name : r.page.name
                    }}<small v-if="new Set(liveGroup.pages.map((p) => p.profile)).size > 1">
                      · {{ r.profile }}</small
                    ></span
                  ><small :data-status="r.status">{{ r.status }}</small>
                </button>
                <button
                  v-if="['已跳转', '异常'].includes(r.status)"
                  title="重新打开保存的网址"
                  @click="call('reopenPage', { id: liveId, slot: r.page.id })"
                >
                  <RotateCw :size="14" />
                </button>
              </div>
            </details>
            <div class="row">
              <h2>
                工具箱 <small>{{ enabled }} / {{ state.tools.length }} 已启用</small>
              </h2>
              <button :title="native ? '重新加载随程序发布的工具' : '重新扫描插件目录'" @click="call('scan')">
                <RefreshCw :size="16" />
              </button>
            </div>
            <button
              class="bind"
              :disabled="!state.bound && (!current || home)"
              @click="call('bindTab', { id: state.bound ? '' : current?.id })"
            >
              <Link :size="14" />{{
                bound
                  ? '解除绑定 · ' + profileById(bound.profile)?.name + ' / ' + bound.title
                  : state.bound
                    ? '目标已关闭 · 解除绑定'
                    : '绑定当前标签'
              }}
            </button>
            <p v-for="problem in state.problems" class="bad">{{ problem }}</p>
            <article v-for="tool in state.tools" :key="tool.id" :data-tool="tool.id">
              <div class="row">
                <div class="icon" :class="{ green: tool.commands[0].effect === 'write' }">
                  <component
                    :is="tool.commands[0].effect === 'read' ? ScanLine : MousePointerClick"
                  />
                </div>
                <h3>{{ tool.name }}</h3>
                <div class="spacer"></div>
                <button
                  class="toggle"
                  role="switch"
                  :aria-label="tool.name"
                  :aria-checked="tool.enabled"
                  @click="call('enable', { id: tool.id, enabled: !tool.enabled })"
                ></button>
              </div>
              <template v-for="cmd in tool.commands" :key="cmd.id">
                <button
                  class="run"
                  :disabled="
                    !tool.enabled ||
                    !commandTarget ||
                    commandTarget.loading ||
                    commandTarget.url === 'bole://home'
                  "
                  @click="call('run', { id: cmd.id })"
                >
                  <Play :size="14" />{{ cmd.title }}
                  <div class="spacer"></div>
                  <kbd v-if="cmd.shortcut">{{ cmd.shortcut }}</kbd>
                </button>
                <p class="bad" v-if="cmd.conflict">{{ cmd.conflict }}</p>
              </template>
            </article>
            <p v-if="!state.tools.length">未发现可加载的工具</p>
            </template>
          </template>
          <template v-if="pane === 1">
            <template v-if="editing && !home">
              <EnvironmentEditor :item="editing" :profiles="state.profiles" :modal="false"
                @cancel="editing = undefined" @saved="savedProfile"/>
            </template>
            <template v-else>
              <div class="row">
                <h2>打开标签</h2>
                <button title="添加环境" @click="addProfile"><Plus :size="18" /></button>
              </div>
              <label>账号环境</label>
              <div class="row">
                <select v-model="newProfile" aria-label="账号环境">
                  <option v-for="p in available" :value="p.id">{{ p.name }}</option>
                </select>
                <button v-if="selected" title="修改环境" @click="edit(selected)">
                  <Pencil :size="16" />
                </button>
                <button v-if="embedded && selected" class="delete-profile" :title="'删除环境「'+selected.name+'」'"
                  :disabled="!!deletingProfile" @click="deleteProfile(selected)">
                  <Trash2 :size="14"/>删除环境
                </button>
              </div>
              <label>浏览器</label>
              <p v-if="native">{{ embedded ? '内置 Edge · WebView2' : 'Microsoft Edge' }}</p>
              <select v-else v-model="newMode" aria-label="浏览器">
                <option v-for="(name, key) in modes" :value="key">{{ name }}</option>
              </select>
              <button class="primary" @click="open(newMode, newProfile)">
                <Plus :size="16" />打开新标签
              </button>
              <div class="row">
                <h2>
                  标签页 <small>{{ visible.length }}</small>
                </h2>
                <div class="spacer"></div>
                <button v-if="!native" title="休眠空闲页" @click="call('sleep')"><Moon :size="15" /></button>
                <button
                  title="首页"
                  @click="
                    call('open', { mode: 'internal', profile: newProfile, url: 'bole://home' })
                  "
                >
                  <Home :size="16" />
                </button>
              </div>
              <button class="save-live" @click="manage(true,true)">
                <FolderOpen :size="15" />保存为工作组
              </button>
              <button class="entry" v-for="t in visible" @click="call('select', { id: t.id })">
                <i class="badge" :style="badgeStyle(profileById(t.profile)?.color)">{{
                  profileById(t.profile)?.icon
                }}</i>
                <span
                  >{{ profileById(t.profile)?.name }} · {{ modes[t.mode] }}<br />{{
                    t.url === 'bole://home' ? '首页' : t.title
                  }}</span
                >
                <div class="spacer"></div>
                <Moon v-if="t.sleeping" :size="15" /><Activity
                  v-if="t.realtime"
                  color="#1764cd"
                  :size="16"
                /><Pin v-if="t.pinned" :size="15" /><b v-if="loadWarning(t)" class="bad">{{ loadWarning(t) }}</b
                ><Check v-if="t.id === state.active" :size="16" />
              </button>
              <button
                class="archive"
                v-if="state.profiles.some((p) => p.archived)"
                @click="showArchived = !showArchived"
              >
                <Archive :size="15" />已归档
              </button>
              <template v-if="showArchived">
                <div class="row archived-profile" v-for="p in state.profiles.filter(p => p.archived)" :key="p.id">
                  <button class="entry" :disabled="!!deletingProfile" @click="call('archive', { id: p.id })">
                    <span :title="p.name">{{ p.name }}</span>恢复
                  </button>
                  <button v-if="embedded" class="delete-profile" :title="'删除环境「'+p.name+'」'"
                    :disabled="!!deletingProfile" @click="deleteProfile(p)">
                    <Trash2 :size="14"/>删除环境
                  </button>
                </div>
              </template>
            </template>
          </template>
          <template v-if="pane === 2">
            <h2>快捷键设置</h2>
            <SamePageShortcut v-if="embedded && state.samePageKey" :state="state" :editing="editingShortcut"
              :call="call" @edit="editingShortcut=$event"/>
            <template v-for="tool in state.tools">
              <article v-for="cmd in tool.commands" :key="cmd.id">
                <ShortcutInput v-if="embedded" :command="cmd" :editing="editingShortcut"
                  :save="shortcut=>call('shortcut',{id:cmd.id,shortcut,global:cmd.global})" @edit="editingShortcut=$event"/>
                <h3 v-if="!embedded">{{ cmd.title }}</h3>
                <select v-if="!embedded"
                  :aria-label="cmd.title"
                  :value="cmd.shortcut"
                  @change="
                    call('shortcut', {
                      id: cmd.id,
                      shortcut: ($event.target as HTMLSelectElement).value,
                      global: cmd.global,
                    })
                    ;($event.target as HTMLSelectElement).value = cmd.shortcut
                  "
                >
                  <option value="">未绑定</option>
                  <option v-for="n in 12" :key="n">{{ 'F' + n }}</option>
                  <option v-for="l in letters">{{ 'Ctrl+Shift+' + l }}</option>
                </select>
                <label class="row"
                  ><input
                    type="checkbox"
                    :checked="cmd.global"
                    @change="
                      call('shortcut', { id: cmd.id, shortcut: cmd.shortcut, global: !cmd.global })
                    "
                  />全局快捷键</label
                >
                <p v-if="!embedded && cmd.conflict" class="bad">{{ cmd.conflict }}</p>
              </article>
            </template>
          </template>
          <template v-if="pane === 3">
            <TaskHistory :logs="state.logs" :running="state.running" />
          </template>
          <AccountPanel v-if="pane===4" ref="panel" :key="labelGroup.id"
            :group="labelGroup" :profiles="available" :tabs="labelTabs" :active="state.active" :focus="tabFocus"
            :busy="savingLayout" :save="saveLayout" :call="call" @move="moveLabels" @done="doneExtra" />
          <ResumePicker v-if="pane===5" :session="state.previousSession" :busy="resuming" @resume="resumeSession" @done="doneExtra"/>
          <PageLoadStatus v-if="pane===6" :state="state" detail @done="doneExtra" @select="pickOpenTab" @retry="id=>call('retryLoad',{id})"/>
        </div>
      </aside>
    </div>
    <EnvironmentEditor v-if="editing && home" :item="editing" :profiles="state.profiles" :modal="true"
      :has-draft="groupDesk?.hasDraft" @cancel="editing = undefined" @saved="savedProfile" />
    <div v-if="message" class="toast" :class="{'merge-feedback':merged}" role="status">
      {{ message }}<button v-if="merged" @click="undoMerge">撤销</button>
    </div>
  </div>
  <PriceStudio v-if="embedded && priceDraft" v-show="pricing" :active="pricing" @back="pricing=false" @clear="closePrice"/>
  <div v-if="frame && mergedFrame" class="window-controls" role="group" aria-label="窗口控制">
    <div class="window-drag" aria-hidden="true"></div>
    <button title="最小化" aria-label="最小化" @click="frame.run('minimize')">
      <svg width="12" height="12" aria-hidden="true"><path d="M1 6.5h10"/></svg>
    </button>
    <button :title="maximized?'还原':'最大化'" :aria-label="maximized?'还原':'最大化'" @click="frame.run('toggle')">
      <svg width="12" height="12" aria-hidden="true">
        <path v-if="maximized" d="M3.5 3.5v-2h7v7h-2 M1.5 3.5h7v7h-7z"/>
        <rect v-else x="1.5" y="1.5" width="9" height="9"/>
      </svg>
    </button>
    <button title="关闭窗口" aria-label="关闭窗口" @click="frame.run('close')">
      <svg width="12" height="12" aria-hidden="true"><path d="m1 1 10 10M11 1 1 11"/></svg>
    </button>
  </div>
</template>
<style scoped>
.shell.merged-frame>header {padding-right:185px}
.shell.merged-frame>header>.spacer,.window-drag {-webkit-app-region:drag;app-region:drag}
.window-controls {
  position:fixed;right:0;top:3px;z-index:2000;display:flex;align-items:stretch;height:50px;
  color:var(--bz-frame-text);user-select:none;
}
.window-drag {width:46px}
.window-controls button {
  width:44px;border-radius:0;padding:0;-webkit-app-region:no-drag;app-region:no-drag;
}
.window-controls button:hover {background:color-mix(in srgb,currentColor 10%,transparent)}
.window-controls button:last-child:hover {background:#c42b1c;color:#fff}
.window-controls svg {fill:none;stroke:currentColor;stroke-width:1}
@media(max-width:1150px) {
  .shell.merged-frame>header {padding-right:155px;gap:4px}
  .window-drag {width:36px}
  .window-controls button {width:37px}
}
.shell .row .delete-profile {
  flex:none; gap:4px; padding:5px 6px; font-size:12px;
  white-space:nowrap; color:var(--bz-danger);
}
.shell .row .delete-profile:hover:not(:disabled) {background:color-mix(in srgb,var(--bz-danger) 9%,transparent)}
.archived-profile .entry {flex:1; min-width:0; margin:0; color:var(--bz-primary)}
.archived-profile .entry span {flex:1; text-align:left; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; color:var(--bz-ink)}
.shell>header :is(.manage-labels,.last-session) {
  height:32px; flex:none; white-space:nowrap; font-size:12px; gap:5px;
}
.shell>header .last-session{display:flex;align-items:center;gap:0}
.last-session button{height:30px;gap:4px;padding:0 4px}
.last-session .session-history{padding:0 2px}
.shell>header .manage-labels { border:1px solid color-mix(in srgb,currentColor 17%,transparent) }
.shell>header :is(.manage-labels,.session-history)[aria-pressed=true] {color:var(--bz-primary);background:var(--bz-soft)}
.fit-tabs .tab {flex:0 1 190px; min-width:100px; padding-inline:7px; gap:4px}
.fit-tabs .tab small {overflow:hidden; text-overflow:ellipsis}
.env-menu-open {position:relative}
.shell .toast.merge-feedback {
  top:55px; padding:4px 12px; display:flex; align-items:center; gap:10px; font-size:12px;
  color:var(--bz-primary); background:var(--bz-soft); border:1px solid var(--bz-line);
}
.shell .toast {pointer-events:none}
.toast.merge-feedback button {pointer-events:auto;color:var(--bz-primary);padding:3px 6px;text-decoration:underline;font-weight:600}
.shell>header .tab.merging {
  position:relative;
  background:var(--bz-soft);
  outline:1px solid var(--bz-primary);
  outline-offset:-1px;
}
.tab.merging::after {
  content:""; position:absolute; inset:auto 0 0; height:3px; pointer-events:none;
  background:linear-gradient(90deg,#4198ff,#7552e9); transform-origin:left;
  animation:tab-hold 1s linear both;
}
@keyframes tab-hold { from{transform:scaleX(0)} to{transform:scaleX(1)} }
.session-home {margin-left:auto;display:flex;align-self:center;background:var(--bz-soft);border-radius:7px;flex:none}
.desk-tabs .session-home button {font-size:12px;padding:6px 9px;border:none;color:var(--bz-primary);border-radius:7px}
.desk-tabs .session-home button+button {border-left:1px solid var(--bz-line);padding-inline:5px}
.ark-title {display:flex;align-items:center;gap:8px;padding:14px 5px;color:var(--bz-primary)}
.desk-footer {display:flex;align-items:stretch;flex:none}
.desk-footer>.status {flex:1;min-width:0;overflow:hidden}
@media(max-width:1250px){.reuse-now span{display:none}}
@media(max-width:1060px){.fit-tabs .tab>svg{display:none}.fit-tabs .tab{min-width:80px}}
</style>
