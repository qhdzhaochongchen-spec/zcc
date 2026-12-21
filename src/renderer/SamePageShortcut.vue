<script setup lang="ts">
import { computed } from 'vue'
import { samePageTargets } from '../same-page'
import type { State, Action } from '../shared'
import ShortcutInput from './ShortcutInput.vue'

const props = defineProps<{
  state:State
  editing:string
  call:(action:Action, data?:Record<string,unknown>) => Promise<boolean>
}>()
defineEmits<{edit:[id:string]}>()
const plan = computed(() => samePageTargets(props.state))
</script>

<template>
  <section v-if="state.samePageKey" class="ops-key-settings same-page">
    <h3>账号切换 · 工作台内</h3>
    <ShortcutInput :command="state.samePageKey" :editing="editing" @edit="$emit('edit',$event)"
      :save="shortcut=>call('shortcut',{id:state.samePageKey!.id,shortcut,global:false})"/>
    <button v-for="(t,i) in plan.targets" :key="t.id" class="switch-to" :disabled="!!editing"
      :title="[t.owner,t.title,t.note].filter(Boolean).join(' · ')"
      @click="call('samePage',{from:state.active,id:t.id})">
      <span v-if="plan.targets.length>1">{{ i+1 }} · </span>切到 {{ t.owner }} · {{ t.title }}{{ t.note ? ' · '+t.note : '' }}
    </button>
    <small v-if="plan.reason">{{plan.reason}}</small>
  </section>
</template>

<style scoped>
.same-page small{color:var(--bz-muted);font-size:12px}
.switch-to{width:100%;display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:left;min-height:30px;margin-top:4px;background:var(--bz-soft);color:var(--bz-primary);border-radius:6px}
</style>
