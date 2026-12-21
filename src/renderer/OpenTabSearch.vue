<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowUpRight, Search, X } from 'lucide-vue-next'
import type { State } from '../shared'
import { pageName } from './live'

const props = defineProps<{ state: State }>()
const emit = defineEmits<{ select: [id: string] }>()
const open = ref(false)
const query = ref('')
const cursor = ref('')
const trigger = ref<HTMLButtonElement>()
const input = ref<HTMLInputElement>()
const panel = ref<HTMLElement>()
const normalize = (s: string) => s.normalize('NFKC').toLowerCase()

// Index actual tabs, never saved URLs. Two stores may be on exactly the same URL.
const entries = computed(() => {
  const { profiles, liveGroups, tabs, active } = props.state
  const environments = new Map(profiles.map(p => [p.id, p]))
  const groups = new Map(liveGroups.map(g => [g.id, { name: g.name, slots: new Map(g.pages.map(p => [p.id, p])) }]))
  const current = tabs.find(t => t.id === active)?.groupId || ''
  return tabs.map(t => {
    const group = groups.get(t.groupId || '')
    const slot = group?.slots.get(t.slot || '')
    const label = t.groupId ? (slot?.profile === t.profile ? slot : undefined) : t.label
    const account = label?.account || t.tempAccount
    const env = environments.get(t.profile)
    const title = t.url === 'bole://home' ? '首页' : t.url === 'ccc://lab' ? '插件测试页' : t.title
    const name = label?.name || title || pageName(t.url) || '未命名网页'
    const context = [group?.name || '普通浏览', env?.name || '未知环境'].join(' · ')
    const heading = [account?.name, name].filter(Boolean).join(' · ')
    const detail = [label?.note, title !== name && title].filter(Boolean).join(' · ')
    return {
      id: t.id, local: (t.groupId || '') === current, heading, context, detail,
      color: account?.color || env?.color || 'var(--bz-primary)',
      text: normalize([heading, context, detail, label?.shortName].join(' ')),
    }
  }).sort((a, b) => Number(b.local) - Number(a.local))
})
const matches = computed(() => {
  const words = normalize(query.value.trim()).split(/\s+/)
  return entries.value.filter(row => words.every(word => row.text.includes(word)))
})
// A live update can remove the highlighted tab. Never retarget Enter to a different store.
const index = computed(() => cursor.value ? matches.value.findIndex(row => row.id === cursor.value) : 0)

function close(focus = false) {
  open.value = false
  if (focus) trigger.value?.focus()
}
function choose(id: string) {
  if (!open.value || !matches.value.some(row => row.id === id)) return
  close()
  emit('select', id)
}
function navigate(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
  if (e.key === 'Escape') {
    e.preventDefault()
    close(true)
  }
  if (e.target !== input.value || !matches.value.length) return
  if (e.key === 'Enter') {
    e.preventDefault()
    if (!e.repeat && index.value >= 0) choose(matches.value[index.value].id)
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    const length = matches.value.length
    const step = e.key === 'ArrowDown' ? 1 : -1
    const start = index.value < 0 && step < 0 ? 0 : index.value
    cursor.value = matches.value[(start + step + length) % length].id
    nextTick(() => panel.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }))
  }
}
watch(query, () => {
  cursor.value = ''
  panel.value?.querySelector('[role=listbox]')?.scrollTo(0, 0)
})
watch(() => props.state.active, () => close())
watch(open, (visible, _, cleanup) => {
  if (!visible) return
  query.value = cursor.value = ''
  nextTick(() => input.value?.focus())
  const leave = (e: Event) => {
    if (!trigger.value?.contains(e.target as Node) && !panel.value?.contains(e.target as Node)) close()
  }
  const blur = () => close()
  document.addEventListener('pointerdown', leave, true)
  document.addEventListener('focusin', leave, true)
  window.addEventListener('blur', blur)
  cleanup(() => {
    document.removeEventListener('pointerdown', leave, true)
    document.removeEventListener('focusin', leave, true)
    window.removeEventListener('blur', blur)
  })
})
</script>

<template>
  <button ref="trigger" class="open-tab-search" title="搜索已开标签" aria-label="搜索已开标签"
    :aria-expanded="open" @click="open = !open"><Search :size="16" /></button>
  <!-- Native web pages sit above the shell. Use the side rail without unmounting its tools. -->
  <Teleport v-if="open" to=".shell > .workspace">
    <section ref="panel" class="tab-finder" aria-label="已开标签" @keydown="navigate">
      <div class="finder-head">
        <strong>已开标签</strong><small aria-live="polite">{{ matches.length }} / {{ entries.length }}</small>
        <button aria-label="关闭标签搜索" title="关闭 (Esc)" @click="close(true)"><X :size="16" /></button>
      </div>
      <label>
        <Search :size="15" />
        <input ref="input" v-model="query" type="search" autocomplete="off" spellcheck="false"
          role="combobox" aria-label="搜索所有工作组的已开标签" placeholder="搜索账号、环境、网页或备注"
          aria-autocomplete="list" aria-controls="open-tab-list" aria-expanded="true"
          :aria-activedescendant="matches.length && index >= 0 ? 'open-tab-' + index : undefined" />
      </label>
      <div id="open-tab-list" role="listbox" aria-label="搜索结果">
        <button v-for="(row, i) in matches" :id="'open-tab-' + i" :key="row.id" type="button" role="option"
          :aria-selected="i === index" :title="[row.heading, row.context, row.detail].filter(Boolean).join('\n')"
          tabindex="-1" @click="choose(row.id)">
          <i :style="{backgroundColor: row.color}"></i>
          <span><strong>{{ row.heading }}</strong><small>{{ row.context }}</small>
            <small v-if="row.detail">{{ row.detail }}</small></span>
          <small v-if="row.id === state.active">当前</small>
          <ArrowUpRight v-else-if="i === index" :size="16" />
        </button>
      </div>
      <p v-if="!matches.length">没有找到已打开的标签</p>
    </section>
  </Teleport>
</template>

<style scoped>
.open-tab-search { flex:none; height:30px; width:30px; padding:0 }
.open-tab-search[aria-expanded=true] { background:var(--bz-soft); color:var(--bz-primary) }
:global(.workspace:has(> .tab-finder) > aside) { display:none }
.tab-finder {
  display:flex; flex-direction:column; min-height:0; width:clamp(312px,25vw,365px);
  background:var(--bz-panel); color:var(--bz-ink); border-left:1px solid var(--bz-line); padding:0; border-bottom:none;
}
.finder-head { display:flex; align-items:center; gap:9px; padding:11px 12px 8px 16px }
.finder-head strong { font-size:15px; font-weight:600 }
.finder-head button { margin-left:auto }
.tab-finder :is(label,small,p) { color:var(--bz-muted); font-size:12px }
.tab-finder label { display:flex; align-items:center; gap:8px; margin:0 12px 10px; background:var(--bz-bg);
  padding:0 10px; border-radius:7px; border:1px solid var(--bz-line) }
.tab-finder label:focus-within { border-color:var(--bz-primary) }
.tab-finder label input { flex:1; min-width:0; background:none; border:none; height:35px;
  color:var(--bz-ink); font-size:13px }
.tab-finder label input:focus-visible { outline:none }
.tab-finder p { text-align:center; margin:20px 0 }
#open-tab-list { overflow:auto; scrollbar-width:thin; padding:0 8px 10px }
#open-tab-list button { display:flex; align-items:baseline; text-align:left; padding:10px; gap:8px;
  width:100%; line-height:1.5; border-radius:6px }
#open-tab-list button:hover { background:var(--bz-bg) }
#open-tab-list button[aria-selected=true] { background:var(--bz-soft); color:var(--bz-primary) }
#open-tab-list i { width:8px; height:8px; border-radius:50%; flex:none }
#open-tab-list span { flex:1; min-width:0 }
#open-tab-list strong { font-size:13px; font-weight:600 }
#open-tab-list :is(small,strong) { display:block; text-overflow:ellipsis; white-space:nowrap; overflow:hidden }
#open-tab-list button>small { color:var(--bz-primary); flex:none }
</style>
