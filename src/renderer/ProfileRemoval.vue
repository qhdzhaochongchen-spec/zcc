<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowLeft, Pencil, Pin, Trash2 } from 'lucide-vue-next'
import { profileDeleteBlocker, profileUsage } from '../profile-removal'
import type { Action, Profile, State, Tab } from '../shared'
import { badgeStyle } from './badge'

const props = defineProps<{
  profile: Profile
  state: State
  busy: boolean
  call: (action: Action, data?: Record<string, unknown>) => Promise<boolean>
}>()
const emit=defineEmits<{dismiss:[], edit:[id:string], confirm:[]}>()
const usage=computed(()=>profileUsage(props.state,props.profile.id))
const reason=computed(()=>profileDeleteBlocker(props.state,props.profile.id))
const groups=computed(()=>usage.value.groups.map(g=>({
  id:g.id, name:g.name, pages:g.pages.filter(p=>p.profile===props.profile.id).map(p=>p.name),
  only:g.pages.every(p=>p.profile===props.profile.id),
})))
const last=computed(()=>!props.state.profiles.some(p=>!p.archived && p.id!==props.profile.id))
const handling=ref(false)
const locked=computed(()=>props.busy || handling.value)
const back=ref<HTMLButtonElement>()
onMounted(()=>back.value?.focus({preventScroll:true}))
function owner(tab:Tab) {
  return props.state.liveGroups.find(g=>g.id===tab.groupId)?.name || '普通浏览'
}
async function handlePage(tab:Tab, event:MouseEvent) {
  if (locked.value || event.detail>1 || !usage.value.open.includes(tab)) return
  handling.value=true
  try {
    if (tab.pinned) await props.call('pin',{id:tab.id})
    else await props.call('close',{id:tab.id,groupId:tab.groupId,url:tab.url})
  } finally { handling.value=false }
}
</script>

<template>
  <!-- The business WebView owns the area to our left, including its own native dialog layer. -->
  <section class="profile-removal" role="dialog" aria-labelledby="remove-heading"
    @keydown.esc.stop.prevent="!locked && emit('dismiss')">
    <div class="top">
      <button ref="back" class="cancel-remove" aria-label="取消删除" :disabled="locked" @click="emit('dismiss')"><ArrowLeft :size="17"/></button>
      <strong id="remove-heading">删除环境</strong>
    </div>
    <div class="details">
      <div class="identity"><i class="badge" :style="badgeStyle(profile.color)">{{ profile.icon }}</i>
        <div><b>{{ profile.name }}</b>
          <span v-if="!last && reason" role="status">{{ groups.length }} 个工作组引用 · {{ usage.open.length }} 个网页待关闭</span>
        </div>
      </div>
      <p v-if="last" role="status">{{ reason }}。请先新建或恢复另一个环境。</p>
      <template v-else-if="reason">
        <template v-if="groups.length">
          <h3>工作组启动页</h3>
          <p>移除以下启动页或更换环境，点「仅保存」。</p>
          <div v-for="g in groups" :key="g.id" class="line">
            <div><b>{{ g.name }}</b><span>{{ g.pages.join('、') }}</span>
              <small v-if="g.only">请换用其他环境，至少保留一页</small></div>
            <button class="edit-use" :disabled="locked" @click="emit('edit',g.id)"><Pencil :size="13"/>编辑</button>
          </div>
        </template>
        <template v-if="usage.open.length">
          <h3>已打开的网页</h3>
          <p>关闭前请保存网页内容。关闭不会移除启动页。</p>
          <div v-for="tab in usage.open" :key="tab.id" class="line">
            <div><b>{{ tab.title || '未命名网页' }}</b>
              <span>{{ owner(tab) }}{{ tab.id===state.active?' · 当前页':'' }}{{ tab.pinned?' · 已固定':'' }}</span></div>
            <button :key="String(tab.pinned)" :disabled="locked" :class="tab.pinned?'unpin-page':'close-page'"
              @click="handlePage(tab,$event)"><Pin v-if="tab.pinned" :size="13"/>{{ tab.pinned?'取消固定':'关闭网页' }}</button>
          </div>
        </template>
      </template>
      <template v-else>
        <h3 role="status">确认永久删除这个环境？</h3>
        <p>将清除「{{ profile.name }}」在本机的网站登录和浏览数据，同时移除已存工作区中属于它的网页。此操作无法撤销。</p>
        <p>其他环境、已保存的波报和留证文件会保留。</p>
      </template>
    </div>
    <div class="actions">
      <button :disabled="locked" @click="emit('dismiss')">{{ reason?'返回':'取消' }}</button>
      <button v-if="!reason" class="confirm-remove" :disabled="locked" @click="$event.detail<2 && emit('confirm')">
        <Trash2 :size="14"/>{{ busy?'正在删除…':'永久删除' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.profile-removal {position:absolute;inset:0;z-index:7;display:flex;flex-direction:column;min-height:0;
  background:var(--bz-panel);color:var(--bz-ink);font-size:13px;line-height:1.55;overflow-wrap:anywhere}
.top,.identity,.line,.actions {display:flex;gap:10px;align-items:center}
.top {padding:10px;border-bottom:1px solid var(--bz-line);font-size:15px}
.top,.actions,.line button {flex:none}
.details {flex:1;min-height:0;overflow:auto;scrollbar-width:thin;padding:16px}
.identity {font-size:15px;background:var(--bz-bg);border-radius:8px;padding:12px}
.identity i {flex:none}
.details h3 {margin:20px 0 4px;font-size:14px}
.details p,.line span {color:var(--bz-muted);margin:6px 0 10px}
.line {justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--bz-line)}
.line span,.line small,.identity span {display:block;font-size:12px;margin:2px 0 0;color:var(--bz-muted)}
.line small {color:var(--bz-warn)}
.line button {font-size:12px;color:var(--bz-primary);background:var(--bz-soft);padding:5px 9px}
.line button:enabled:hover {filter:brightness(.94)}
.actions {border-top:1px solid var(--bz-line);padding:12px 16px}
.actions button {border:1px solid var(--bz-line);flex:1;height:34px}
.actions .confirm-remove {flex:2;background:var(--bz-danger);border:0;color:white}
</style>
