<script setup lang="ts">
import { computed, ref } from 'vue'
import { ListPlus, X } from 'lucide-vue-next'
import { previewProfiles } from '../batch-profiles'
import { badgeStyle } from './badge'
import type { Profile } from '../shared'

const props = defineProps<{ profiles: Profile[] }>()
const emit = defineEmits<{ created: [count: number] }>()
const dialog = ref<HTMLDialogElement>()
const text = ref('')
const busy = ref(false)
const error = ref('')
const rows = computed(() => previewProfiles(text.value, props.profiles))
const invalid = computed(() => rows.value.filter(row => row.error).length)

function open() {
  text.value = error.value = ''
  dialog.value?.showModal()
}
async function save() {
  const count = rows.value.length
  if (busy.value || !count || invalid.value) return
  busy.value = true
  try {
    await window.workbench.call('batchProfiles', {text: text.value})
    dialog.value?.close()
    emit('created', count)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '批量创建失败'
  } finally { busy.value = false }
}
</script>

<template>
  <button class="batch-open" @click="open"><ListPlus :size="16"/>批量新建</button>
  <dialog ref="dialog" class="batch-profiles" aria-labelledby="batch-title"
    @cancel="busy && $event.preventDefault()" @close="text = ''">
    <div class="batch-top">
      <h2 id="batch-title">批量新建环境</h2>
      <button aria-label="关闭" :disabled="busy" @click="dialog?.close()"><X :size="17"/></button>
    </div>
    <label for="batch-input">环境名称、简称、颜色<span>后两列选填</span></label>
    <textarea id="batch-input" v-model="text" aria-label="环境清单" autofocus :disabled="busy"
      rows="4" spellcheck="false" @input="error = ''"
      placeholder="从表格粘贴，或每行填写一个环境&#10;一店，甲，蓝&#10;二店，乙，紫"/>
    <p>支持表格或逗号分隔。颜色可填蓝、粉、紫、绿、橙、灰或 #RRGGBB。</p>
    <template v-if="rows.length">
      <div class="batch-top">
        <strong>预览 · {{ rows.length }} 个环境</strong>
        <span v-if="invalid" class="batch-error" role="alert">{{ invalid }} 行需修改</span>
      </div>
      <ol class="batch-preview" aria-label="环境预览">
        <li v-for="row in rows" :key="row.line">
          <span>{{ row.line }}</span>
          <i v-if="!row.error" class="badge" :style="badgeStyle(row.color)">{{ row.icon }}</i>
          <strong :title="row.name">{{ row.name || '缺少名称' }}</strong>
          <span v-if="row.error" class="batch-error">{{ row.error }}</span>
        </li>
      </ol>
    </template>
    <p v-if="error" class="batch-error" role="alert">{{ error }}</p>
    <div class="batch-buttons">
      <button :disabled="busy" @click="dialog?.close()">取消</button>
      <button class="primary batch-save" :disabled="busy || !rows.length || !!invalid" @click="save">
        {{ rows.length ? '创建 ' + rows.length + ' 个环境' : '确认创建' }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.batch-open,.batch-buttons button {height:34px;padding-inline:11px;border:1px solid var(--bz-line);font-size:13px}
.batch-open {color:var(--bz-primary);background:var(--bz-panel)}
.batch-open:hover {background:var(--bz-soft)}
.batch-profiles {
  width:min(510px,94vw);max-height:94vh;padding:20px 24px;text-align:left;
  color:var(--bz-ink);font-size:13px;background:var(--bz-panel);
  border:1px solid var(--bz-line);border-radius:14px;box-shadow:0 16px 66px #112c5129;
}
.batch-profiles::backdrop {background:#10284938}
.batch-top,.batch-buttons,.batch-preview li {display:flex;align-items:center;gap:8px}
.batch-top {justify-content:space-between}
.batch-top h2 {margin:0;font-size:17px}
.batch-profiles label {display:block;margin:16px 0 7px}
.batch-profiles p,.batch-profiles label span,.batch-preview li>span:first-child {font-size:12px;color:var(--bz-muted)}
.batch-profiles label span {margin-left:8px}
.batch-profiles textarea {
  width:100%;display:block;resize:vertical;min-height:80px;font:inherit;line-height:1.65;
  padding:8px 10px;border:1px solid var(--bz-line);border-radius:7px;tab-size:10;
}
.batch-profiles p {margin:7px 0 16px}
.batch-preview {margin:8px 0 0;padding:0;max-height:30vh;overflow:auto;border:1px solid var(--bz-line);border-radius:7px}
.batch-preview li {min-height:36px;padding:4px 12px}
.batch-preview li + li {border-top:1px solid var(--bz-line)}
.batch-preview li>span:first-child {min-width:22px}
.batch-preview .badge {width:28px;height:26px;font-size:11px}
.batch-preview strong {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.batch-profiles .batch-error {color:var(--bz-danger)}
.batch-buttons {margin-top:20px;justify-content:flex-end}
</style>
