<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Activity, ArrowDownToLine, Moon, Pin, Plus, X } from 'lucide-vue-next'
import { newTabUrl, type LiveGroup, type LivePage, type Profile, type Tab } from '../shared'
import { shortCaption } from './account-caption'
import { insertSide, useTabMerge, type InsertSide } from './use-tab-merge'

const props = defineProps<{ group: LiveGroup; tabs: Tab[]; profiles: Profile[]; active: string }>()
type Kind = 'account' | 'page'
const emit = defineEmits<{
  select: [id: string]
  close: [id: string]
  pin: [id: string]
  manage: [id: string]
  edit: [id: string]
  merge: [source: string, target: string]
  move: [source: string, target: string, kind: Kind, side?: InsertSide]
  detach: [id: string]
  'new-page': [id: string]
}>()

type Entry = { tab: Tab; page?: LivePage; title: string; hint: string }
type Cluster = {
  key: string
  account?: LivePage['account']
  environment: string
  color: string
  entries: Entry[]
  selected?: Entry
}

// Saved slots determine placement even if the browser restores pinned tabs first.
const clusters = computed(() => {
  const profiles = new Map(props.profiles.map(p => [p.id, p]))
  const open = props.tabs.filter(t => (t.groupId || '') === props.group.id)
  const slots = new Map(open.map(t => [t.slot || t.id, t]))
  const used = new Set<string>()
  const result = new Map<string, Cluster>()
  function include(tab: Tab, page?: LivePage) {
    const profile = profiles.get(tab.profile)
    const environment = profile?.name || '环境'
    const account = page?.account || tab.tempAccount
    const key = account ? JSON.stringify([tab.profile, account.id]) : tab.id
    let cluster = result.get(key)
    if (!cluster) {
      const color = account?.color || profile?.color || 'var(--bz-primary)'
      cluster = { key, account, environment, color, entries: [] }
      result.set(key, cluster)
    }
    const title = page?.name || (tab.url === 'bole://home' ? '首页' : tab.url === newTabUrl ? '百度' : tab.title || tab.url)
    const hint = [environment, account?.name !== environment && account?.name, title, page?.note, tab.groupId && !tab.slot && '临时页'].filter(Boolean).join(' · ')
    const entry = { tab, page, title, hint }
    cluster.entries.push(entry)
    if (tab.id === props.active) cluster.selected = entry
    used.add(tab.id)
  }
  for (const page of props.group.pages) {
    const tab = slots.get(page.id)
    if (tab?.profile === page.profile) include(tab, page)
  }
  for (const tab of open) if (!used.has(tab.id)) include(tab)
  return [...result.values()]
})

const strip = ref<HTMLElement>()
const width = ref(0)
const observer = new ResizeObserver(([entry]) => { width.value = entry.contentRect.width })
onMounted(() => observer.observe(strip.value!))
onBeforeUnmount(() => observer.disconnect())

// Keep the active tab visible in both overflow levels, without changing saved order.
function take<T>(items: T[], limit: number, selected?: T) {
  const shown = items.slice(0, limit)
  if (selected && !shown.includes(selected)) shown[shown.length - 1] = selected
  return shown
}
const layout = computed(() => {
  const all = clusters.value
  const overflow = all.length * 123 - 5 > width.value
  const count = overflow ? Math.max(1, Math.floor((width.value - 46) / 123)) : all.length
  const extra = Math.max(0, all.length - count)
  const cell = (width.value + 5 - (extra ? 51 : 0)) / Math.max(1, count) - 5
  const capacity = Math.max(2, Math.floor((cell - 4) / 38))
  const shown = take(all, count, all.find(c => c.selected)).map(c => {
    const n = c.entries.length
    const items = take(c.entries, n > capacity ? capacity - 1 : n, c.selected)
    const pageWidth = (cell - 4) / Math.min(capacity, n) - 2
    return { ...c, items, pageWidth, focus: c.selected || items[0], more: n - items.length }
  })
  return { shown, extra }
})

function caption(item: Entry, width: number) {
  if (!item.page || !item.page.account && !item.page.shortName) return item.title
  if (item.page.account && item.page.shortName) return item.page.shortName
  const short = shortCaption(item.page)
  if (item.title.includes(short) && Array.from(item.title).length * 12 + 8 <= width) return item.title
  return short
}

const drag = ref<{ tab: string; source?: string; account?: string; kind: Kind }>()
const insert = ref<{target:string; kind:Kind; side?:InsertSide}>()
const releasing = ref(false)
let destination: Element | undefined
const hover = useTabMerge((source, target) => {
  end()
  emit('merge', source, target)
})
function clearDestination() {
  destination = undefined
  insert.value = undefined
  releasing.value = false
}
function end() {
  drag.value = undefined
  clearDestination()
  hover.end()
  window.removeEventListener('blur', end)
}
onBeforeUnmount(end)
watch(() => props.group.id, end)
function blockId(item:Entry) {
  if (item.page) return item.page.id
  const account = item.tab.tempAccount
  if (account) return props.group.pages.find(p => p.profile === item.tab.profile && p.account?.id === account.id)?.id
}
function start(event: DragEvent, item: Entry, kind: Kind) {
  end()
  if (kind === 'page') hover.start(event, item.tab)
  drag.value = { tab:item.tab.id, source:kind === 'page' ? item.page?.id : blockId(item),
    account:(item.page?.account || item.tab.tempAccount)?.id, kind }
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  window.addEventListener('blur', end)
}
function over(event: DragEvent, item: Entry, kind: Kind) {
  const d = drag.value
  if (!d || d.kind !== kind) return
  clearDestination()
  const side = insertSide(event)
  const same = !!d.account && d.account === (item.page?.account || item.tab.tempAccount)?.id
  if (kind === 'page' && !same) {
    hover.over(event, item.tab, side)
    // Never silently move an entire account or ungroup its member on a cross-group edge.
    if (!side || d.account) return
    kind = 'account'
  }
  const target = kind === 'page' ? item.page?.id : blockId(item)
  if (!d.source || !target || d.source === target || (kind === 'account' && same)) return
  event.preventDefault()
  destination = event.currentTarget as Element
  insert.value = { target, kind, side }
}
function leave(event:DragEvent, item:Entry) {
  if (event.relatedTarget instanceof Node && (event.currentTarget as Element).contains(event.relatedTarget)) return
  if (destination === event.currentTarget) clearDestination()
  hover.leave(event, item.tab)
}
function drop(event:DragEvent) {
  const d = drag.value, i = insert.value
  if (d?.source && i && destination?.contains(event.target as Node)) emit('move', d.source, i.target, i.kind, i.side)
  end()
}
function releasePage() {
  const d = drag.value
  if (d?.account && d.kind === 'page') emit('detach', d.tab)
  end()
}
</script>

<template>
  <div ref="strip" class="account-strip" role="group" aria-label="工作组标签"
    :style="{ width: clusters.length * Math.max(185, ...clusters.map(c => c.entries.length * 64)) + 'px' }"
    @dragend="end" @drop.prevent="drop">
    <div v-for="c in layout.shown" :key="c.key" class="account-cluster"
      :class="{ current: c.selected, receiving: insert?.kind === 'account' && !insert.side && insert.target === blockId(c.items[0]) }"
      :data-drop-edge="insert?.kind === 'account' && c.entries.some(e => blockId(e) === insert?.target) ? insert.side : undefined"
      :style="{ '--mark': c.color }" :data-account="c.account?.id || ''"
      @dragover="over($event, c.items[0], 'account')" @dragleave="leave($event, c.items[0])" @contextmenu.prevent="emit('edit', c.focus.tab.id)">
      <div class="cluster-top">
        <button class="account-label" draggable="true"
          :title="[c.environment, c.account?.name !== c.environment && c.account?.name, '管理标签'].filter(Boolean).join(' · ')"
          @dragstart="start($event, c.items[0], c.account ? 'account' : 'page')"
          @dragover="over($event, c.focus, 'page')" @dragleave="leave($event, c.focus)"
          @click="emit('manage', c.focus.tab.id)">
          <small v-if="c.account?.name !== c.environment">{{ c.environment }}</small>
          <template v-if="c.account"><i></i><strong>{{ c.account.name }}</strong></template>
        </button>
        <button v-if="c.account" class="new-page" :title="'在「'+c.account.name+'」内新建标签'"
          @click="emit('new-page', c.focus.tab.id)"><Plus :size="13"/></button>
        <button v-if="(c.selected || !c.account) && !c.focus.tab.pinned" class="close-page"
          :title="'关闭标签 · ' + c.focus.title" @click="emit('close', c.focus.tab.id)">
          <X :size="13" />
        </button>
      </div>
      <div class="cluster-pages">
        <div v-for="item in c.items" :key="item.tab.id" class="page-slot">
        <button class="account-page"
          :data-tab="item.tab.id" :data-page="item.page?.id" :aria-label="item.hint" :title="item.hint"
          :aria-current="item.tab.id === active ? 'page' : undefined"
          :class="{ receiving: insert?.kind === 'page' && !insert.side && insert.target === item.page?.id, merging: hover.pending.value === item.tab.id }"
          :data-drop-edge="insert?.kind === 'page' && insert.target === item.page?.id ? insert.side : undefined"
          draggable="true" @dragstart="start($event, item, 'page')" @dragover="over($event, item, 'page')"
          @dragleave="leave($event, item)"
          @click="emit('select', item.tab.id)" @dblclick="emit('pin', item.tab.id)"
          @mousedown.middle.prevent="emit('close', item.tab.id)" @keydown.delete="emit('close', item.tab.id)"
          @contextmenu.stop.prevent="emit('edit', item.tab.id)">
          <component v-if="item.tab.sleeping || item.tab.realtime || item.tab.pinned"
            :is="item.tab.sleeping ? Moon : item.tab.realtime ? Activity : Pin" :size="11"/>
          <span>{{ caption(item, c.pageWidth) }}</span>
        </button>
        <button v-if="!drag && !item.tab.pinned" class="close-member" :aria-label="'关闭此页 · '+item.title"
          :title="item.tab.slot && item.tab.groupId ? '关闭此页，保留工作组启动页' : '关闭此页'"
          @mousedown.stop @dblclick.stop @click.stop="emit('close',item.tab.id)"
          @contextmenu.stop.prevent="emit('edit',item.tab.id)"><X :size="12"/></button>
        </div>
        <button v-if="c.more" class="more-pages" :title="'查看' + c.account?.name + '的全部网页'"
          @click="emit('manage', c.focus.tab.id)">+{{ c.more }}</button>
      </div>
    </div>
    <button v-if="layout.extra" class="more-accounts" title="查看全部账号与标签" @click="emit('manage', '')">
      <strong>+{{ layout.extra }}</strong>更多
    </button>
    <div v-if="drag?.kind === 'page' && drag.account" class="detach-drop" :class="{releasing}"
      @dragover.prevent="releasing = true" @dragleave="releasing = false" @drop.stop.prevent="releasePage">
      <ArrowDownToLine :size="15"/>松开移出标签组
    </div>
  </div>
</template>

<style scoped>
.account-strip {
  position: relative;
  display: flex;
  min-width: 0;
  gap: 5px;
  height: 46px;
  font-size: 12px;
  color: var(--bz-ink);
  user-select: none;
}
.account-strip button { min-width: 0; padding: 0 2px; gap: 3px; line-height: 1.2; white-space: nowrap }
.account-strip button:focus-visible { outline-offset: -2px }
.account-strip :is(span,small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.account-cluster {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  border-radius: 7px;
  border-top: 3px solid var(--mark);
  background: color-mix(in srgb, var(--mark) 7%, white);
  padding: 0 3px 3px;
}
.account-cluster.current { background: white; box-shadow: 0 1px 4px #16377921 }
.cluster-top, .cluster-pages { display: flex; gap: 2px }
.cluster-top { height: 19px }
.cluster-pages { height: 21px }
.account-label { flex: 1 }
.account-label strong { overflow:hidden; text-overflow:ellipsis }
.account-label, .account-page { cursor: grab }
.account-label > *, .account-page > * { pointer-events: none }
.account-label small { font-size: 11px; color: var(--bz-muted) }
.account-label i {
  flex: none;
  width: 7px;
  height: 7px;
  background: var(--mark);
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px #0001;
}
.close-page { flex: none; color: var(--bz-muted) }
.new-page { flex:none; color:var(--bz-primary); opacity:0; pointer-events:none }
.account-cluster:is(:hover, :focus-within) .new-page { opacity:1; pointer-events:auto }
.detach-drop {
  position:absolute; top:calc(100% + 8px); left:0; right:0; height:36px; z-index:5;
  display:flex; align-items:center; justify-content:center; gap:5px;
  border:1px dashed var(--bz-primary); border-radius:7px; background:var(--bz-soft); color:var(--bz-primary);
}
.detach-drop svg { pointer-events:none }
.detach-drop.releasing { background:var(--bz-primary); color:white; border-style:solid }
.cluster-pages button { flex: 1; background: #ffffffbb; overflow: hidden }
.page-slot { display:flex; flex:1 1 0; position:relative; min-width:0 }
.account-strip .page-slot .close-member {
  position:absolute; top:2px; right:1px; width:16px; height:17px; padding:0;
  border-radius:4px; opacity:0; pointer-events:none; color:var(--bz-muted); background:white;
}
.page-slot:is(:hover,:focus-within) .account-page:has(+.close-member) { padding-right:18px }
.account-strip .page-slot:is(:hover,:focus-within) .close-member { opacity:1; pointer-events:auto }
.account-strip .page-slot .close-member:enabled:hover { color:#a61c35; background:#ffe6ec }
.account-strip .account-page[aria-current=page]+.close-member { color:white; background:#ffffff30 }
.account-strip button:enabled:hover { background: var(--bz-soft); color: var(--bz-primary) }
.account-strip .cluster-pages button.account-page[aria-current=page]:enabled {
  color: white;
  font-weight: 600;
  background: var(--live-action, var(--bz-primary));
}
.cluster-pages .more-pages, .more-accounts { background: white; box-shadow: inset 0 0 0 1px var(--bz-line); color: var(--bz-primary) }
.more-accounts { flex: 0 0 46px; flex-direction: column; border-radius: 7px }
.account-strip .receiving { box-shadow: inset 0 0 0 2px var(--bz-primary) }
.account-page.merging {
  position: relative;
  box-shadow: inset 0 0 0 1px var(--mark);
}
.account-page.merging::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 3px;
  background: linear-gradient(90deg, #4198ff, #7552e9);
  transform-origin: left;
  animation: join-tab 1s linear both;
}
.account-page.merging[aria-current=page]::after { background: white }
@keyframes join-tab { from {transform: scaleX(0)} to {transform: scaleX(1)} }
</style>

<style>
.shell>header [data-drop-edge] { position:relative }
.shell>header [data-drop-edge]::before {
  content:''; position:absolute; z-index:1; top:0; bottom:0; width:3px;
  background:var(--bz-primary); box-shadow:0 0 0 1px #ffffffd9; pointer-events:none;
}
.shell>header [data-drop-edge=before]::before { left:0 }
.shell>header [data-drop-edge=after]::before { right:0 }
</style>
