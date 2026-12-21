<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { Check, Plus, X } from 'lucide-vue-next'
import type { Profile } from '../shared'
import { blankProfile } from './live'
import { badgeStyle } from './badge'
import EnvironmentEditor from './EnvironmentEditor.vue'

const props=defineProps<{profiles:Profile[]; current?:string}>()
const emit=defineEmits<{dismiss:[];open:[profile:string]}>()
const panel=ref<HTMLElement>()
const creating=ref<Profile>()
const filter=ref('')
const available=computed(()=>props.profiles.filter(p=>!p.archived))
const matches=computed(()=>available.value.filter(p=>
  (p.name+' '+p.group).toLowerCase().includes(filter.value.trim().toLowerCase())))
function outside(e:Event){
  const target=e.target as Element
  if (!creating.value && !panel.value?.contains(target) && !target.closest?.('.shell>header .add')) emit('dismiss')
}
function dismissList(){ if(!creating.value) emit('dismiss') }
onMounted(()=>{
  panel.value?.querySelector<HTMLElement>('input,button.create')?.focus()
  document.addEventListener('pointerdown',outside,true)
  window.addEventListener('blur',dismissList)
})
onBeforeUnmount(()=>{
  document.removeEventListener('pointerdown',outside,true)
  window.removeEventListener('blur',dismissList)
})
</script>
<template>
  <section class="env-chooser" ref="panel" role="dialog" aria-label="选择或新建环境" @keydown.esc.stop.prevent="emit('dismiss')">
    <EnvironmentEditor v-if="creating" :item="creating" :profiles="profiles" :modal="false" open-after
      @cancel="emit('dismiss')" @saved="p=>emit('open',p.id)" />
    <template v-else>
      <div class="heading"><b>选择环境打开新标签</b><button title="关闭" @click="emit('dismiss')"><X :size="16"/></button></div>
      <button class="create" @click="creating=blankProfile(profiles.length)"><Plus :size="16"/>新建环境</button>
      <input v-if="available.length>6" class="field" aria-label="查找环境" placeholder="查找环境" v-model="filter"
        @keydown.enter.prevent="!$event.isComposing && matches.length===1 && emit('open',matches[0].id)"/>
      <button class="pick-env" v-for="p in matches" :key="p.id" :title="p.name" @click="emit('open',p.id)">
        <i class="badge" :style="badgeStyle(p.color)">{{p.icon}}</i>
        <span>{{p.name}}</span><small>{{p.group}}</small><Check v-if="current===p.id" :size="16"/>
      </button>
      <p v-if="!matches.length">未找到环境</p>
    </template>
  </section>
</template>
<style scoped>
/* Keep the menu within shell pixels even when the native webpage has focus. */
.env-chooser{position:absolute;inset:0 0 auto;z-index:6;max-height:100%;overflow:auto;background:var(--bz-panel);color:var(--bz-ink);
  padding:12px 14px;border-bottom:1px solid var(--bz-line);border-radius:0 0 9px 9px;box-shadow:0 8px 22px #102c571f}
.heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:7px}
.create,.pick-env{width:100%;justify-content:flex-start;gap:10px;padding:8px;font-size:13px;text-align:left}
.create{background:var(--bz-soft);color:var(--bz-primary);margin-bottom:5px}
.pick-env span,.pick-env small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pick-env small{color:var(--bz-muted);margin-left:auto;max-width:38%}
.pick-env svg{color:var(--bz-primary);flex:none}
</style>
