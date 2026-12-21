<script setup lang="ts">
import { ChevronLeft, Blocks, ExternalLink } from 'lucide-vue-next'
import type { Action, State, Tab } from '../shared'

defineProps<{
  state: State
  tab: Tab
  call: (action: Action, data?: Record<string, unknown>) => Promise<boolean>
}>()
const emit = defineEmits<{ back: [] }>()
</script>

<template>
  <section class="live-workspace public-workspace">
    <div class="work-top">
      <button @click="emit('back')"><ChevronLeft :size="15" />工作区</button>
    </div>
    <div class="work-content public-workspace-content">
      <Blocks :size="28" aria-hidden="true" />
      <h2>扩展工作台</h2>
      <p>直播业务工具未随公开框架发布。</p>
      <p>请通过「我的插件」为当前网页添加新的浏览器工具。</p>
      <button class="primary" @click="emit('back')"><ExternalLink :size="15" />返回浏览器</button>
    </div>
  </section>
</template>

<style scoped>
.public-workspace-content{display:grid;place-items:center;align-content:center;gap:10px;min-height:340px;text-align:center;color:var(--bz-muted,#60718a)}
.public-workspace-content h2{margin:2px 0;color:var(--bz-ink,#192b41)}
.public-workspace-content p{margin:0;max-width:460px;line-height:1.6}
.public-workspace-content button{display:inline-flex;align-items:center;gap:6px;margin-top:10px}
</style>
