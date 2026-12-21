<script setup lang="ts">
import {nextTick,ref} from 'vue'
import type {Command} from '../shared'
import {shortcutFromEvent} from '../live-shortcuts'

const props=defineProps<{command:Command;editing:string;save:(key:string)=>Promise<boolean>}>()
const emit=defineEmits<{edit:[id:string]}>()
const draft=ref(''),record=ref<HTMLButtonElement>(),trigger=ref<HTMLButtonElement>(),busy=ref(false),hint=ref('')
async function start(){
  draft.value=props.command.shortcut
  hint.value=''
  emit('edit',props.command.id)
  await nextTick()
  record.value?.focus()
}
async function close(){
  if(props.editing!==props.command.id)return
  emit('edit','')
  await nextTick()
  trigger.value?.focus()
}
function choose(key:string){
  draft.value=key
  hint.value=/^[A-Z0-9]$/.test(key) && props.command.global?'全局单键在其他窗口输入时也会触发':''
}
function keydown(e:KeyboardEvent){
  if(e.key==='Tab' && !e.ctrlKey && !e.altKey && !e.metaKey)return
  e.preventDefault()
  if(e.repeat || busy.value)return
  if(e.key==='Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey){void close();return}
  if(['Control','Shift','Alt','Meta','AltGraph'].includes(e.key))return
  const key=shortcutFromEvent(e)
  if(key)choose(key)
  else hint.value='请再按一次包含主键的组合'
}
async function save(){
  if(busy.value)return
  busy.value=true
  try{if(await props.save(draft.value))await close()}finally{busy.value=false}
}
</script>
<template>
  <div class="shortcut-row" :data-command="command.id">
    <span>{{command.title}}</span>
    <button ref="trigger" class="binding" :data-bound="!!command.shortcut" :aria-label="'修改'+command.title+'快捷键'" :aria-expanded="editing===command.id" @click="start">{{command.shortcut||'未绑定'}}</button>
    <small v-if="command.conflict" class="bad">{{command.conflict}}</small>
    <div v-if="editing===command.id" class="shortcut-editor" data-shortcut-editor @record-shortcut="choose(($event as CustomEvent<string>).detail)">
      <button ref="record" class="recorder" type="button" aria-label="按下要绑定的快捷键" @keydown.stop="keydown">按下快捷键 <kbd>{{draft||'未绑定'}}</kbd></button>
      <small v-if="hint" role="status">{{hint}}</small>
      <div><button type="button" :disabled="busy || !draft" @click="choose('')">清除</button>
        <button type="button" :disabled="busy" @click="close">取消</button>
        <button type="button" class="save-key" :disabled="busy" @click="save">保存</button></div>
    </div>
  </div>
</template>
<style scoped>
.shortcut-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;align-items:center;padding:5px 0}
.binding{min-width:92px;max-width:155px;overflow-wrap:anywhere}
.shortcut-editor,.shortcut-row>small{grid-column:1/-1}
.shortcut-editor{display:grid;gap:6px;padding:8px;border:1px solid #cdd9f1;background:#fff;border-radius:7px}
.shortcut-editor .recorder{display:flex;justify-content:space-between;align-items:center;min-height:32px;width:100%;border:1px solid #5476d8}
.shortcut-editor>div{display:flex;justify-content:flex-end;gap:4px}.shortcut-editor>div button:first-child{margin-right:auto}.shortcut-editor .save-key{background:#345bd0;color:white}
</style>
