<script lang="ts">
import type { Log } from '../shared'

const reviewStates = new Set(['失败', '待核实', '待核对', '部分成功', '已拦截', '已跳过'])
export function taskNeedsReview(log: Log) {
  return reviewStates.has(log.state) || !!log.scene || !!log.steps?.some(step => reviewStates.has(step.status))
}
</script>

<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{ logs: Log[]; running: number }>()
const exceptionsOnly = ref(false)
const visible = computed(() => exceptionsOnly.value ? props.logs.filter(taskNeedsReview) : props.logs)
const feedback = ref<{ id: number; text: string }>()

async function copyTask(log: Log) {
  const lines = [
    [log.time, log.title, log.state].join(' · '),
    log.target,
    log.result,
    log.scene,
    ...(log.steps ?? []).map((step, i) =>
      [String(i + 1) + '. ' + step.label, step.status, step.reason].filter(Boolean).join(' · ')),
  ]
  try {
    await navigator.clipboard.writeText(lines.filter(Boolean).join('\n'))
    feedback.value = { id: log.id, text: '已复制' }
  } catch {
    feedback.value = { id: log.id, text: '复制失败' }
  }
}
</script>

<template>
  <div class="row task-heading">
    <h2>任务记录 <small>{{ running }} 个进行中</small></h2>
    <label><input v-model="exceptionsOnly" type="checkbox" />仅看异常</label>
  </div>
  <p v-if="!visible.length">{{ logs.length ? '暂无异常记录' : '暂无运行记录' }}</p>
  <section v-for="log in visible" :key="log.id" class="task-entry">
    <div class="row">
      <h3>{{ log.title }}</h3>
      <b :class="{ bad: taskNeedsReview(log) }">{{ log.state }}</b>
    </div>
    <p v-if="log.result">{{ log.result }}</p>
    <small>{{ log.time }}　{{ log.target }}</small>
    <details>
      <summary>详情</summary>
      <p v-if="log.scene" class="scene">{{ log.scene }}</p>
      <ol v-if="log.steps?.length">
        <li v-for="(step, index) in log.steps" :key="index">
          <div class="row">
            <span>{{ step.label }}</span>
            <b :class="{ bad: step.status !== '已执行' }">{{ step.status }}</b>
          </div>
          <small v-if="step.reason">{{ step.reason }}</small>
        </li>
      </ol>
      <div class="row task-copy">
        <small>任务 #{{ log.id }}</small>
        <small role="status">{{ feedback?.id === log.id ? feedback.text : '' }}</small>
        <button type="button" @click="copyTask(log)">复制诊断</button>
      </div>
    </details>
  </section>
</template>

<style scoped>
.task-heading, .task-copy {flex-wrap:wrap}
.task-heading label {display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;margin:0}
.task-entry {overflow-wrap:anywhere}
.task-entry b {flex:none}
.task-entry details {margin-top:6px}
.task-entry summary {width:fit-content;cursor:pointer;color:var(--bz-primary);padding:4px 0}
.task-entry .scene {background:var(--bz-bg);padding:6px 8px;border-radius:5px;white-space:pre-wrap}
.task-entry ol {margin:4px 0;padding-left:19px}
.task-entry li {padding:4px 0;line-height:1.6}
.task-copy {margin-top:6px}
.task-copy button {font-size:12px;background:var(--bz-soft);color:var(--bz-primary);padding:5px 9px}
</style>
