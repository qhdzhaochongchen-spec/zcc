<script setup lang="ts">
import {ref,computed,reactive,watch,onMounted,onUnmounted,nextTick,shallowRef} from 'vue'
import {ArrowLeft, Check, Download, FileImage, FolderOpen, ImagePlus, Maximize, Minus, Plus, Scan, Trash2, X, RotateCcw, ArrowRight, ShieldCheck, TriangleAlert, Crop} from 'lucide-vue-next'
import {labels,prices,intersects,selection,type Region,type Box} from './prices'
import {inspect,paint,type Sample} from './paint'
const props=defineProps<{active:boolean}>()
const emit=defineEmits<{back:[];clear:[]}>()
const fileInput=ref<HTMLInputElement>(),stage=ref<HTMLElement>(),board=ref<HTMLCanvasElement>(),detail=ref<HTMLCanvasElement>()
const source=shallowRef<ImageData>(),name=ref(''),busy=ref(''),error=ref(''),saved=ref('')
const mode=ref<'原图'|'效果'|'差异'>('效果'),zoom=ref(0),fit=ref(1),scale=computed(()=>zoom.value||fit.value)
const rule=reactive({old:'',price:'',rate:''})
const rows=ref<Region[]>([]),samples=new Map<number,Sample>()
const selected=ref(0),sel=computed(()=>rows.value.find(r=>r.id===selected.value))
const redrawing=ref(false),drag=ref<Box>(),writeAudit=ref(true)
let sequence=0,anchor:{x:number;y:number}|undefined
let worker:Worker|undefined
let observer:ResizeObserver
function request<T>(payload:unknown):Promise<T>{
  return new Promise((resolve,reject)=>{
    const w=worker??=new Worker(new URL('./codec.worker.ts',import.meta.url),{type:'module'})
    w.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
    w.onerror=()=>{worker?.terminate();worker=undefined;reject(Error('图片处理模块加载失败，请重新打开工具'))}
    w.postMessage(payload)
  })
}
function resize(){
  if(!source.value||!stage.value||!props.active)return
  const {clientWidth:w,clientHeight:h}=stage.value
  fit.value=Math.min((w-68)/source.value.width,(h-68)/source.value.height,2)
}
function zoomBy(factor:number){
  const el=stage.value!
  const k=scale.value,ox=el.scrollLeft+el.clientWidth/2,oy=el.scrollTop+el.clientHeight/2
  zoom.value=factor===0?0:Math.max(Math.min(fit.value,.1),Math.min(8,k*factor))
  nextTick(()=>{el.scrollLeft=ox*scale.value/k-el.clientWidth/2;el.scrollTop=oy*scale.value/k-el.clientHeight/2})
}
function paste(e:ClipboardEvent){
  const f=e.clipboardData?.files[0]
  if(props.active&&f){e.preventDefault();void load(f)}
}
onMounted(()=>{
  observer=new ResizeObserver(resize);observer.observe(stage.value!)
  window.addEventListener('paste',paste)
})
onUnmounted(()=>{observer?.disconnect();worker?.terminate();window.removeEventListener('paste',paste)})
watch(()=>props.active,on=>{if(on)nextTick(resize)})
function mayClear(){return !rows.value.length||!!saved.value||window.confirm('当前改价尚未保存，确定放弃吗？')}
function discard(){if(!busy.value&&mayClear())emit('clear')}
function explain(e:unknown){return e instanceof Error?e.message:String(e)}
async function load(file?:File){
  if(!file||busy.value||!mayClear())return
  error.value='';busy.value='正在读取图片'
  try{
    const data=await request<{width:number;height:number;rgba:Uint8ClampedArray<ArrayBuffer>}>({file})
    const image=new ImageData(data.rgba,data.width,data.height)
    rows.value=[];samples.clear();selected.value=0;redrawing.value=false;drag.value=undefined
    if(source.value)Object.assign(rule,{old:'',price:'',rate:''})
    name.value=file.name;source.value=image;zoom.value=0;mode.value='效果';saved.value=''
    const canvas=board.value!
    canvas.width=data.width;canvas.height=data.height
    canvas.getContext('2d',{willReadFrequently:true})!.putImageData(image,0,0)
    await nextTick();resize()
  }catch(e){error.value=explain(e)}finally{busy.value=''}
}
function choose(e:Event){
  const input=e.target as HTMLInputElement
  void load(input.files?.[0]);input.value=''
}
function pos(e:PointerEvent){
  const rect=board.value!.getBoundingClientRect(),s=source.value!
  return {x:Math.min(s.width,Math.max(0,(e.clientX-rect.left)*s.width/rect.width)),y:Math.min(s.height,Math.max(0,(e.clientY-rect.top)*s.height/rect.height))}
}
function start(e:PointerEvent){
  if(e.button!==0||busy.value||!source.value||!e.isPrimary)return
  if(mode.value==='差异')mode.value='效果'
  error.value='';anchor=pos(e);drag.value=undefined
  const el=e.currentTarget as HTMLElement
  if(e.isTrusted)el.setPointerCapture(e.pointerId)
}
function move(e:PointerEvent){if(anchor&&e.isPrimary)drag.value=selection(anchor,pos(e))}
function cancel(){drag.value=undefined;anchor=undefined}
function select(id:number){selected.value=id;redrawing.value=false;error.value=''}
function finish(e:PointerEvent){
  if(!anchor||!e.isPrimary)return
  const point=pos(e),box=selection(anchor,point)
  cancel()
  const edit=redrawing.value?sel.value:undefined
  if(box.w<5||box.h<5){
    const hit=rows.value.find(b=>point.x>=b.x&&point.x<b.x+b.w&&point.y>=b.y&&point.y<b.y+b.h)
    if(hit)select(hit.id)
    return
  }
  try{
    if(!edit&&rows.value.length>=40)throw Error('一张图片最多框选 40 处价格')
    if(rows.value.some(r=>r.id!==edit?.id&&intersects(r,box)))throw Error('选区不能重叠，请选择原区域重新框选')
    const {x,y,w,h}=box
    if(w*h>1200000)throw Error('选区过大，请只框选价格数字')
    const image=new ImageData(w,h),s=source.value!
    for(let j=0;j<h;j++){
      const i=((y+j)*s.width+x)*4
      image.data.set(s.data.subarray(i,i+w*4),j*w*4)
    }
    const info=inspect(image),id=edit?.id??++sequence
    const region:Region={id,...box,role:edit?.role??'main',from:edit?.from??'',to:edit?.to??'',font:'Arial',size:0,bold:info.bold,color:info.color,align:'center'}
    if(edit)restore(edit)
    samples.set(id,{source:image,info})
    if(edit)Object.assign(edit,region)
    else rows.value.push(region)
    select(id);mode.value='效果'
    nextTick(()=>document.querySelector<HTMLElement>('.price-form input:placeholder-shown')?.focus({preventScroll:true}))
  }catch(e){error.value=explain(e)}
}
function restore(r:Region){board.value?.getContext('2d')?.putImageData(samples.get(r.id)!.source,r.x,r.y)}
function remove(id:number){
  const r=rows.value.find(r=>r.id===id)!
  restore(r);samples.delete(id);rows.value=rows.value.filter(r=>r.id!==id)
  if(selected.value===id)select(rows.value.at(-1)?.id??0)
}
function resetStyle(){
  const r=sel.value!,info=samples.get(r.id)!.info
  Object.assign(r,{size:0,bold:info.bold,color:info.color,font:'Arial',align:'center'})
}
function formatBox(b:Box){
  const s=scale.value
  return {left:b.x*s+'px',top:b.y*s+'px',width:b.w*s+'px',height:b.h*s+'px'}
}
function preview(r:Region){
  try{
    const pair=prices(rule,r)
    const patch=paint(samples.get(r.id)!,r,pair.next)
    return {pair,patch,error:''}
  }catch(e){return {error:explain(e)}}
}
const edits=computed(()=>rows.value.map(preview))
const current=computed(()=>edits.value[rows.value.findIndex(r=>r.id===selected.value)])
const valid=computed(()=>edits.value.filter(x=>!x.error).length)
const ready=computed(()=>valid.value>0&&valid.value===rows.value.length)
const showMain=computed(()=>rows.value.length===0||rows.value.some(r=>r.role!=='direct'))
const showRate=computed(()=>rows.value.some(r=>['after','discount'].includes(r.role)))
watch([rows,rule],()=>{error.value='';saved.value=''},{deep:true,flush:'sync'})
function draw(){
  if(!source.value||!board.value)return
  const ctx=board.value.getContext('2d')!
  rows.value.forEach((r,i)=>{
    const p=edits.value[i].patch
    if(!p||mode.value==='原图'){restore(r);return}
    const data=new ImageData(new Uint8ClampedArray(p.pixels),p.w,p.h)
    if(mode.value==='差异')for(let k=0;k<p.mask.length;k++)if(p.mask[k])data.data.set([234,34,109,255],k*4)
    ctx.putImageData(data,r.x,r.y)
  })
  const r=sel.value,canvas=detail.value
  if(!r||!canvas)return
  const preview=canvas.getContext('2d')!
  const patch=current.value?.patch
  canvas.width=r.w*2+10;canvas.height=r.h
  preview.putImageData(samples.get(r.id)!.source,0,0)
  if(patch)preview.putImageData(new ImageData(new Uint8ClampedArray(patch.pixels),r.w,r.h),r.w+10,0)
}
watch([edits,mode,selected,()=>props.active],draw,{flush:'post'})
async function save(){
  if(!ready.value||busy.value)return
  busy.value='正在校验像素';error.value='';saved.value=''
  try{
    const regions=rows.value.map((r,i)=>({role:labels[r.role],...edits.value[i].pair!,box:[r.x,r.y,r.w,r.h]}))
    const patches=edits.value.map(x=>x.patch!)
    const data=await request<{png:string;counts:number[];changedOutsideMasks:number}>({patches})
    const audit={width:source.value!.width,height:source.value!.height,changedOutsideMasks:data.changedOutsideMasks,
      regions:regions.map((r,i)=>({...r,changedPixels:data.counts[i]}))}
    busy.value='请选择保存位置'
    const file=await window.workbench.savePriceImage!({name:name.value,png:data.png,audit:writeAudit.value?JSON.stringify(audit,null,2):''})
    if(file)saved.value=file
  }catch(e){error.value=explain(e)}finally{busy.value=''}
}
</script>
<template>
  <div class="price-studio" @dragover.prevent @drop.prevent="load($event.dataTransfer?.files[0])" @keydown.stop>
    <div class="ps-bar">
      <button class="ps-back" :disabled="!!busy" @click="emit('back')"><ArrowLeft/>返回工作台</button>
      <span class="ps-rule"></span><b>图片改价</b>
      <span class="ps-filename" :title="name">{{name}}</span>
      <span class="ps-spacer"></span>
      <input ref="fileInput" hidden type="file" accept="image/png,image/jpeg" @change="choose"/>
      <button class="ps-open" :disabled="!!busy" @click="fileInput?.click()"><FolderOpen/>{{source?'换图':'打开图片'}}</button>
      <button v-if="source" title="清空当前图片" :disabled="!!busy" @click="discard"><X/></button>
      <button class="ps-save" :disabled="!ready||!!busy" @click="save"><Download/>另存 PNG</button>
    </div>
    <div class="ps-grid" :inert="!!busy">
      <div class="ps-left">
        <div class="ps-tools">
          <div class="ps-switch">
            <button v-for="m in (['原图','效果','差异'] as const)" :key="m" :disabled="!source" :class="{on:mode===m}" :aria-pressed="mode===m" @click="mode=m">{{m}}</button>
          </div>
          <span class="ps-spacer"></span>
          <button title="缩小" :disabled="!source" @click="zoomBy(.8)"><Minus/></button>
          <button :disabled="!source" title="原始大小" @click="zoom=1">{{Math.round(scale*100)}}%</button>
          <button title="放大" :disabled="!source" @click="zoomBy(1.25)"><Plus/></button>
          <button title="适应窗口" :disabled="!source" @click="zoomBy(0)"><Maximize/></button>
        </div>
        <div ref="stage" class="ps-stage" @wheel.ctrl.prevent="zoomBy($event.deltaY>0?.8:1.25)">
          <div v-if="!source" class="ps-empty">
            <FileImage class="ps-art" aria-hidden="true"/>
            <h2>拖入一张商品图</h2>
            <p>支持 PNG、JPG，也可以按 Ctrl + V 粘贴截图</p>
            <button class="ps-save" @click="fileInput?.click()"><ImagePlus/>选择图片</button>
          </div>
          <div v-show="source" class="ps-viewport">
            <div class="ps-sheet" :style="{width:(source?.width??0)*scale+'px',height:(source?.height??0)*scale+'px'}"
              @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel">
              <canvas ref="board" class="ps-board"/>
              <template v-if="mode==='效果'">
                <div v-for="(r,i) in rows" :key="r.id" class="ps-box" :class="{chosen:selected===r.id}" :style="formatBox(r)"><span>{{i+1}}</span></div>
              </template>
              <div v-if="drag" class="ps-box drawing" :style="formatBox(drag)"></div>
            </div>
          </div>
        </div>
        <div class="ps-foot"><span v-if="source">{{source.width}} × {{source.height}} px</span>
          <span v-if="redrawing" class="ps-link">请重新框选第 {{rows.findIndex(r=>r.id===selected)+1}} 处</span>
          <span v-else-if="mode==='差异'">粉色标记实际变化的像素</span>
          <span v-else-if="source"><Scan/>拖框只选数字，四周留一点空白</span>
          <span class="ps-spacer"></span><span><ShieldCheck/>本地处理</span>
        </div>
      </div>
      <div class="ps-panel">
        <div class="ps-scroll">
          <div class="ps-head"><h2>价格设置</h2><span class="ps-count" :data-ready="ready">{{valid}} / {{rows.length}} 处就绪</span></div>
          <div v-if="showMain" class="ps-fields price-form">
            <label>原普通价<input v-model="rule.old" data-amount="old" placeholder="原图金额" inputmode="decimal" maxlength="11"/></label>
            <ArrowRight/>
            <label>新普通价<input v-model="rule.price" data-amount="new" placeholder="目标金额" inputmode="decimal" maxlength="11"/></label>
          </div>
          <label v-if="showRate">补贴比例（%）<input v-model="rule.rate" data-amount="rate" inputmode="decimal" maxlength="6" placeholder="输入图中标注的比例"/></label>
          <div class="ps-line"></div>
          <div class="ps-head"><h3>改价区域</h3><span v-if="rows.length">共 {{rows.length}} 处</span></div>
          <div v-if="!rows.length" class="ps-steps">
            <div v-for="(tip,i) in ['选择商品图或粘贴截图','拖框选择价格数字，避开 ¥ 符号','核对每处效果，另存新图']" :key="tip" :class="{done:(!i&&source)}"><i><Check v-if="!i&&source"/><template v-else>{{i+1}}</template></i>{{tip}}</div>
          </div>
          <div v-else class="ps-list">
            <button v-for="(r,i) in rows" :key="r.id" :class="{on:r.id===selected}" :aria-pressed="r.id===selected" @click="select(r.id)">
              <i>{{i+1}}</i>{{labels[r.role]}}<span class="ps-spacer"></span>
              <span v-if="edits[i].pair" class="ps-val">{{edits[i].pair?.old}} → {{edits[i].pair?.next}}</span><span v-else class="ps-missing">待核对</span>
            </button>
          </div>
          <template v-if="sel">
            <div class="ps-row"><select aria-label="价格类型" v-model="sel.role" @change="sel.to=''">
              <option v-for="(text,key) in labels" :key="key" :value="key">{{text}}</option>
            </select>
            <button class="ps-link" :class="{on:redrawing}" :aria-pressed="redrawing" @click="redrawing=!redrawing"><Crop/>{{redrawing?'取消':'重框'}}</button>
            <button title="删除此区域" class="ps-delete" @click="remove(sel.id)"><Trash2/></button></div>
            <div v-if="sel.role!=='main'" class="ps-fields">
              <label>该处原价<input v-model="sel.from" data-amount="from" placeholder="图中金额" inputmode="decimal" maxlength="11"/></label>
              <ArrowRight/>
              <label>{{sel.role==='vip'?'新价 · 可指定':'该处新价'}}
                <input v-if="['vip','direct'].includes(sel.role)" v-model="sel.to" data-amount="to" inputmode="decimal" :placeholder="current?.pair?.next||(sel.role==='vip'?'保持价差':'目标金额')" maxlength="11"/>
                <output v-else>{{current?.pair?.next??'—'}}</output>
              </label>
            </div>
            <div class="ps-preview"><canvas ref="detail"/></div>
            <div v-if="current?.error" class="ps-problem"><TriangleAlert/>{{current.error}}</div>
            <div class="ps-head"><h3>数字样式</h3><button class="ps-link" @click="resetStyle"><RotateCcw/>还原</button></div>
            <div class="ps-row">
              <select v-model="sel.font" aria-label="字体"><option v-for="font in ['Arial','Segoe UI','Microsoft YaHei UI','Tahoma','Verdana','Times New Roman']" :key="font">{{font}}</option></select>
              <button title="加粗" class="ps-bold" :class="{on:sel.bold}" :aria-pressed="sel.bold" @click="sel.bold=!sel.bold">B</button>
              <input type="color" v-model="sel.color" aria-label="数字颜色"/>
            </div>
            <div class="ps-row">
              <label class="ps-size">字号<input type="number" placeholder="自动" min="0" max="4096" :value="sel.size||''" @input="sel.size=Number(($event.target as HTMLInputElement).value)"/></label>
              <select aria-label="对齐" v-model="sel.align"><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select>
            </div>
          </template>
        </div>
        <div class="ps-options">
          <label><input type="checkbox" v-model="writeAudit"/>同时保存像素校验记录</label>
          <div v-if="saved" class="ps-success"><Check/>已保存 {{saved}} · 区外差异 0</div>
        </div>
      </div>
    </div>
    <div class="ps-alert" v-if="error" role="alert"><TriangleAlert/>{{error}}<button title="关闭提示" @click="error=''"><X/></button></div>
    <div class="ps-wait" v-if="busy">{{busy}}</div>
  </div>
</template>
<style scoped src="./studio.css"></style>
