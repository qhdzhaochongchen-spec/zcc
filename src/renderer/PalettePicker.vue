<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Check, Palette } from 'lucide-vue-next'
import { palettes, palette, choosePalette } from './palette'

const open = ref(false)
const trigger = ref<HTMLButtonElement>()
const picker = ref<HTMLElement>()
function dismiss() { open.value = false }
function close() {
  dismiss()
  trigger.value?.focus({preventScroll:true})
}
function outside(event: Event) {
  if (!picker.value?.contains(event.target as Node)) dismiss()
}
onMounted(() => {
  document.addEventListener('pointerdown',outside,true)
  window.addEventListener('blur',dismiss)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown',outside,true)
  window.removeEventListener('blur',dismiss)
})
</script>

<template>
  <div class="palette-picker" ref="picker" @keydown.esc="open && close()"
    @focusout="!picker?.contains($event.relatedTarget as Node | null) && dismiss()">
    <button class="palette-trigger" ref="trigger" title="界面配色" aria-label="界面配色"
      :aria-expanded="open" aria-controls="palette-choices" @click="open = !open">
      <Palette/>
    </button>
    <div v-show="open" id="palette-choices" class="palettes" role="group" aria-label="界面配色">
      <button v-for="(name,id) in palettes" :key="id" :data-palette-choice="id"
        :aria-pressed="palette === id" @click="choosePalette(id); close()">
        {{ name }}<Check v-if="palette === id" :size="15"/>
      </button>
    </div>
  </div>
</template>

<style scoped>
.palette-picker {position:relative;flex:none;margin-left:3px;padding-left:5px;border-left:1px solid var(--bz-line)}
.palette-picker button {height:32px;border:0;border-radius:6px}
.palette-trigger {width:30px}
.palette-trigger[aria-expanded=true],.palettes button[aria-pressed=true] {background:var(--bz-soft);color:var(--bz-primary)}
.palettes {
  position:absolute;z-index:10;right:0;top:calc(100% + 6px);padding:5px;width:187px;
  background:var(--bz-panel);border:1px solid var(--bz-line);border-radius:10px;box-shadow:0 5px 18px #102c571c;
}
.palettes button {width:100%;height:36px;justify-content:flex-start;gap:9px;padding:0 10px;color:var(--bz-ink)}
.palettes button svg {margin-left:auto}
.palettes button::before {
  content:"";width:16px;height:16px;border-radius:50%;box-shadow:0 0 0 1px #c1cce4;
  background:linear-gradient(130deg,var(--cream) 49%,var(--sea) 51%);
}
.palettes button[data-palette-choice=pink]::before {background:linear-gradient(130deg,var(--pink) 49%,var(--charcoal) 51%)}
.palettes button[data-palette-choice=white]::before {background:linear-gradient(130deg,#fff 58%,#bbceff 59%,#9485f0)}
</style>
