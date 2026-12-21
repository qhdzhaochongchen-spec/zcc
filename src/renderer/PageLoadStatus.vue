<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight, CircleAlert, Globe, RotateCw, X } from 'lucide-vue-next'
import type { State } from '../shared'
import { pageLoadStatus } from './page-load-status'

const props = defineProps<{ state:State; detail?:boolean }>()
const emit = defineEmits<{ open:[]; done:[]; select:[id:string]; retry:[id:string] }>()
const progress = computed(() => pageLoadStatus(props.state))
</script>

<template>
  <button v-if="!detail && progress?.pending.length" class="load-summary"
    :class="{warning:progress.warning}" :title="progress.summary" @click="emit('open')">
    <component :is="progress.warning ? CircleAlert : Globe" :size="14"/>
    <span>{{ progress.summary }}</span><ChevronRight :size="14"/>
  </button>
  <div v-else-if="detail" class="load-detail">
    <div class="load-head">
      <h2>{{ progress?.title || '网页加载' }}</h2>
      <button title="返回" @click="emit('done')"><X :size="16"/></button>
    </div>
    <template v-if="progress">
      <div class="load-count" role="status">{{ progress.summary }}</div>
      <div class="load-meter"><div :style="{ width:(progress.ready/progress.total*100)+'%' }"></div></div>
      <div v-for="item in progress.pending" :key="item.id" class="load-item">
        <div>
          <strong :title="item.name">{{ item.name }}</strong>
          <small :title="item.owner">{{ item.owner }}</small>
          <span :data-load-status="item.status">{{ item.status }}</span>
        </div>
        <button v-if="item.canSelect" :disabled="state.active===item.id"
          @click="emit('select',item.id)">{{ state.active===item.id ? '当前页' : '定位' }}</button>
        <button v-if="item.canRetry" class="retry-page" @click="emit('retry',item.id)">
          <RotateCw :size="13"/>重试
        </button>
      </div>
      <p v-if="!progress.pending.length">网页已全部打开</p>
    </template>
    <p v-else>当前没有批量打开的网页</p>
  </div>
</template>

<style scoped>
.load-summary {
  flex:0 1 auto;max-width:53%;min-width:0;gap:5px;padding:0 12px;
  color:var(--bz-primary);background:var(--bz-bg);border-radius:0;
  border-top:1px solid var(--bz-line);font-size:12px;white-space:nowrap;
}
.load-summary:hover {background:var(--bz-band)}
.load-summary.warning {color:var(--bz-warn)}
.load-summary span,.load-item :is(strong,small) {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.load-head,.load-item {display:flex;align-items:center;gap:6px}
.load-head {justify-content:space-between;margin-bottom:12px}
.load-head h2 {margin:0}
.load-count {font-size:13px}
.load-meter {height:4px;border-radius:4px;overflow:hidden;background:var(--bz-line);margin:8px 0 3px}
.load-meter>div {height:100%;background:var(--bz-primary)}
.load-item {padding:10px 0;border-bottom:1px solid var(--bz-line)}
.load-item>div {flex:1;min-width:0}
.load-item :is(strong,small) {display:block}
.load-item small,.load-item span,.load-detail p {font-size:12px;color:var(--bz-muted)}
.load-item span[data-load-status="需登录"] {color:var(--bz-warn)}
.load-item span[data-load-status="失败"] {color:var(--bz-danger)}
.load-item button {flex:none;font-size:12px;color:var(--bz-primary);gap:4px;padding:6px 8px}
.load-item button:disabled {color:var(--bz-muted);opacity:1}
.load-item .retry-page {background:var(--bz-soft)}
</style>
