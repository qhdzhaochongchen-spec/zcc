<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Archive, ArrowRight, Check, X } from 'lucide-vue-next'
import { colors, icons, webUrl, type Profile } from '../shared'
import { duplicateProfile } from './live'
import { badgeStyle } from './badge'
const props = defineProps<{item: Profile; profiles: Profile[]; modal: boolean; hasDraft?: boolean; openAfter?:boolean}>()
const emit = defineEmits<{saved: [profile: Profile, thenGroup: boolean]; cancel: []}>()
const dialog = ref<HTMLDialogElement>()
const nameInput = ref<HTMLInputElement>()
const draft = ref({ ...props.item })
const creating = !props.item.id
const busy = ref(false)
const error = ref('')
const categories = computed(() => [...new Set(props.profiles.map(p => p.group).filter(Boolean))])
const invalid = computed(() => {
  const { name, id, start } = draft.value
  const duplicate = duplicateProfile(props.profiles, name, id)
  if (duplicate) return duplicate
  if (start.trim()) {
    try { webUrl(start.trim()) } catch { return '请填写有效的起始网址，或留空' }
  }
  return ''
})
const canSave = computed(() => !!draft.value.name.trim() && !invalid.value && !busy.value)
onMounted(() => {
  if (props.modal) dialog.value?.showModal()
  nameInput.value?.select()
})
async function save(thenGroup: boolean) {
  if (!canSave.value) return
  busy.value = true
  try {
    const item = { ...draft.value, name: draft.value.name.trim() }
    await window.workbench.call(creating ? 'profile' : 'editProfile', {item})
    const saved = props.profiles.find(p => p.name === item.name)
    if (!saved) throw Error('请核对环境列表')
    emit('saved', saved, thenGroup)
  } catch (e) { error.value = e instanceof Error ? e.message : '环境保存失败' }
  finally { busy.value = false }
}
async function archive() {
  if (busy.value || creating) return
  busy.value = true
  try {
    await window.workbench.call('archive', {id: props.item.id})
    emit('cancel')
  } catch (e) { error.value = e instanceof Error ? e.message : '归档失败' }
  finally { busy.value = false }
}
</script>

<template>
  <component :is="modal ? 'dialog' : 'div'" ref="dialog" class="env-editor" aria-labelledby="environment-title"
    @cancel.prevent="!busy && emit('cancel')" @input="error = ''">
    <div class="env-heading">
      <i class="badge" :style="badgeStyle(draft.color)">{{ draft.icon }}</i>
      <h2 id="environment-title">{{ creating ? '新建环境' : '编辑环境' }}</h2>
      <button class="env-cancel" title="取消" :disabled="busy" @click="emit('cancel')"><X :size="17"/></button>
    </div>
    <label>环境名称
      <input ref="nameInput" class="field" v-model="draft.name" maxlength="24" placeholder="例如 旗舰店 · 运营"
        aria-label="环境名称" @keydown.enter.prevent="!$event.isComposing && save(false)" />
    </label>
    <label>起始网址 <span>选填</span>
      <input class="field" v-model="draft.start" aria-label="起始网址" placeholder="输入或粘贴网址" />
    </label>
    <details :open="!creating">
      <summary>分类、颜色与图标</summary>
      <label>环境分类
        <input class="field" v-model="draft.group" maxlength="16" list="groups" aria-label="分组" placeholder="例如 华东区"/>
      </label>
      <datalist id="groups"><option v-for="g in categories" :key="g">{{ g }}</option></datalist>
      <div class="swatches">
        <button v-for="c in colors" :key="c" :aria-label="c" :aria-pressed="draft.color===c"
          :style="{background:c}" @click="draft.color=c"><Check v-if="draft.color===c" :size="15"/></button>
      </div>
      <div class="swatches">
        <button v-for="i in icons" :key="i" :aria-pressed="draft.icon===i" @click="draft.icon=i">{{ i }}</button>
      </div>
    </details>
    <div v-if="invalid || error" class="env-error" role="alert">{{invalid || error}}</div>
    <div class="env-buttons">
      <button v-if="!creating" :disabled="busy" @click="archive"><Archive :size="15"/>归档</button>
      <button :class="creating && modal ? 'env-only' : 'primary'" :disabled="!canSave" @click="save(false)">
        {{ openAfter ? '创建并打开' : creating ? (modal ? '仅创建环境' : '创建环境') : '保存环境' }}
      </button>
      <button v-if="creating && modal" class="primary env-then-group" :disabled="!canSave" @click="save(true)">
        {{ hasDraft ? '创建并选用' : '创建并建组' }}<ArrowRight :size="15"/>
      </button>
    </div>
  </component>
</template>

<style scoped>
.env-editor { color:var(--bz-ink); text-align:left }
dialog.env-editor {width:min(420px,94vw);max-height:94vh;padding:22px 24px;border:1px solid var(--bz-line);border-radius:14px;box-shadow:0 16px 66px #112c5129}
dialog.env-editor::backdrop {background:#10284938}
.env-heading,.env-buttons,.swatches {display:flex;align-items:center;gap:8px}
.env-heading h2 {margin:0;flex:1;font-size:17px}
.env-editor label {display:block;margin:17px 0 0;font-size:13px;color:var(--bz-ink)}
.env-editor label span {margin-left:5px;color:var(--bz-muted);font-size:12px}
.env-editor input.field {height:38px;margin-top:7px;padding-inline:11px;font-size:14px;color:var(--bz-ink)}
.env-editor details {margin:18px 0 0;font-size:13px}
.env-editor summary {cursor:pointer;color:var(--bz-muted)}
.swatches {margin-top:12px;gap:6px;flex-wrap:wrap}
.swatches button[aria-pressed=true] {outline:2px solid var(--bz-primary);outline-offset:1px}
.env-error {color:var(--bz-danger);margin-top:12px;font-size:13px}
.env-buttons {margin-top:21px;justify-content:flex-end;flex-wrap:wrap}
.env-buttons button {height:36px;padding-inline:13px;font-size:13px;margin:0}
.env-buttons button:not(.primary) {border:1px solid var(--bz-line)}
</style>
