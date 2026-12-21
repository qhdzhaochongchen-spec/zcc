<script setup lang="ts">
import { computed, ref } from 'vue'
import { History, X } from 'lucide-vue-next'
import type { State } from '../shared'

type Page = NonNullable<State['previousSession']>['pages'][number]
const props = defineProps<{ session:State['previousSession']; busy:boolean }>()
const emit = defineEmits<{ done:[]; resume:[keys?:string[]] }>()
const modes = ['账号','环境','工作组'] as const
const mode = ref<typeof modes[number]>('账号')
const selected = ref(new Set<string>())
const pages = computed(() => props.session?.pages || [])
const stale = computed(() => pages.value.filter(p => selected.value.has(p.key)).length !== selected.value.size)
const sections = computed(() => {
  const groups = new Map<string, Page[]>()
  for (const p of pages.value) {
    const key = mode.value === '工作组' ? p.groupId : mode.value === '环境' ? p.profileId :
      JSON.stringify([p.groupId,p.profileId,p.accountId])
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key)!.push(p)
  }
  return Array.from(groups, ([id, rows]) => {
    const p = rows[0]
    const title = mode.value === '工作组' ? p.group : mode.value === '环境' ? p.profile : p.account || '未分组'
    const count = rows.filter(row => selected.value.has(row.key)).length
    return { id, rows, title, count, context:mode.value === '账号' ? p.profile+' · '+p.group : '' }
  })
})
function toggle(rows: Page[], allChecked: boolean) {
  for (const p of rows) {
    if (allChecked) selected.value.delete(p.key)
    else selected.value.add(p.key)
  }
}
function restore() {
  if (!stale.value && !props.busy) emit('resume',selected.value.size ? [...selected.value] : undefined)
}
</script>

<template>
  <section class="resume-panel">
    <div class="row"><h2>上次网页</h2><button title="返回" @click="emit('done')"><X :size="16"/></button></div>
    <template v-if="session">
      <div class="resume-actions">
        <button class="primary" :disabled="busy || stale" @click="restore">
          <History :size="15"/>{{ selected.size ? '复用所选 '+selected.size+' 页' : '一键复用 '+session.count+' 个网页' }}
        </button>
        <button v-if="selected.size" class="reset" :disabled="busy" @click="selected.clear()">清空选择</button>
      </div>
      <p v-if="stale" role="alert">网页已变化，请清空选择后重新勾选</p>
      <div class="modes" role="group" aria-label="分组查看">
        <button v-for="m in modes" :key="m" :aria-pressed="mode===m" @click="mode=m">按{{ m }}</button>
      </div>
      <section v-for="s in sections" :key="s.id" class="resume-set">
        <label class="resume-category">
          <input type="checkbox" :disabled="busy" :checked="s.count===s.rows.length"
            :indeterminate="s.count>0 && s.count<s.rows.length" @change="toggle(s.rows,s.count===s.rows.length)"/>
          <div><b>{{ s.title }}</b><small v-if="s.context">{{ s.context }}</small></div>
          <small>{{ s.rows.length }} 页</small>
        </label>
        <label v-for="p in s.rows" :key="p.key" class="resume-page">
          <input type="checkbox" :disabled="busy" v-model="selected" :value="p.key"/>
          <div>
            <span>{{ mode==='账号' && p.account ? p.name.slice(p.account.length+3) : p.name }}</span>
            <small v-if="mode!=='账号'">{{ mode==='工作组' ? p.profile : p.group }}</small>
          </div>
        </label>
      </section>
    </template>
    <p v-else>没有可恢复的网页</p>
  </section>
</template>

<style scoped>
section {padding:0;border:0}
.row {justify-content:space-between}
h2 {margin:0}
.resume-actions,.modes,label {display:flex;align-items:center;gap:8px}
.resume-actions {position:sticky;top:0;z-index:1;background:var(--bz-panel);padding-block:8px}
.primary {height:35px;flex:1;margin:0}
.reset {color:var(--bz-primary)}
.modes {gap:3px;margin-bottom:11px}
.modes button {flex:1;color:var(--bz-muted)}
.modes button[aria-pressed=true] {background:var(--bz-soft);color:var(--bz-primary);font-weight:600}
.resume-set {margin-bottom:12px}
label {margin:0;padding:8px;cursor:pointer;overflow-wrap:anywhere}
label:hover {color:var(--bz-primary)}
label>div {flex:1;min-width:0}
input {accent-color:var(--bz-primary);margin:0;flex:none;cursor:pointer}
.resume-category {background:var(--bz-bg);border-radius:6px}
.resume-category b {font-size:13px;color:var(--bz-ink)}
.resume-page {margin-left:17px;border-bottom:1px solid var(--bz-line)}
.resume-page:last-child {border:0}
small {display:block;color:var(--bz-muted);font-size:12px}
[role=alert] {color:var(--bz-danger)}
</style>
