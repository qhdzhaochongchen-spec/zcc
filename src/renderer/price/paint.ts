import type {Box,Region} from './prices'
export interface Patch extends Box {pixels:Uint8ClampedArray; mask:Uint8Array}
const channels=[0,1,2]
const hex=(rgb:number[])=>'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('')
export function inspect(pixels:ImageData){
  const {data,width:w,height:h}=pixels
  if(w<6||h<7||w*h>1200000)throw Error('请只框选一处价格数字')
  const edges:number[]=[]
  for(let x=0;x<w;x++)edges.push(4*x,4*((h-1)*w+x))
  for(let y=1;y<h-1;y++)edges.push(4*y*w,4*(y*w+w-1))
  const bg=channels.map(c=>edges.map(i=>data[i+c]).sort((a,b)=>a-b)[Math.floor(edges.length/2)])
  const distance=(i:number)=>Math.max(...channels.map(c=>Math.abs(data[i+c]-bg[c])))
  if(edges.some(i=>distance(i)>25))throw Error('选区边缘不干净，数字四周请留一点纯色空白')
  let max=0
  for(let i=0;i<data.length;i+=4){
    if(data[i+3]!==255)throw Error('价格区域有透明像素，请改选不透明的纯色区域')
    const diff=distance(i)
    max=Math.max(diff,max)
  }
  if(max<42)throw Error('没找到清晰数字，请重新框选')
  // JPEG chroma subsampling creates a halo along high contrast edges. Use solid
  // stroke interiors for ink color, not a single most saturated outlier.
  const dense:number[]=[]
  for(let i=0;i<data.length;i+=4)if(distance(i)>=max*.82)dense.push(i)
  const fg=channels.map(c=>dense.map(i=>data[i+c]).sort((a,b)=>a-b)[Math.floor(dense.length/2)])
  const vector=fg.map((v,c)=>v-bg[c])
  const norm=vector.reduce((s,v)=>s+v*v,0)
  let minX=w,minY=h,maxX=-1,maxY=-1,bad=0,weight=0,ink=0
  const clear=new Uint8Array(w*h)
  for(let p=0;p<clear.length;p++){
    const i=p*4,diff=distance(i)
    if(diff<3)continue
    const t=channels.reduce((s,c)=>s+(data[i+c]-bg[c])*vector[c],0)/norm
    if(channels.some(c=>Math.abs(data[i+c]-bg[c]-Math.max(0,t)*vector[c])>28)){
      const x=p%w,y=Math.floor(p/w)
      let lo=diff,hi=diff
      for(let a=Math.max(0,y-2);a<=Math.min(h-1,y+2);a++)for(let b=Math.max(0,x-2);b<=Math.min(w-1,x+2);b++){
        const value=distance((a*w+b)*4)
        lo=Math.min(lo,value);hi=Math.max(hi,value)
      }
      if(hi-lo<max*.45 || t<-.1)bad++
    }
    if(t>0.01)clear[p]=1
    if(t<0.12)continue
    ink++;weight+=t
    const x=p%w,y=Math.floor(p/w)
    minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y)
  }
  if(bad>Math.max(2,ink*.06))throw Error('检测到多色文字或复杂背景，请缩小选区')
  const width=maxX-minX+1,height=maxY-minY+1
  if(ink<8||height<5||width<2)throw Error('请框住完整的价格数字')
  return {bg,color:hex(fg),clear,minX,minY,width,height,bold:weight/(width*height)>.38}
}
export interface Sample {source:ImageData;info:ReturnType<typeof inspect>}
export function paint(sample:Sample,r:Region,next:string):Patch{
  const {source,info}=sample
  const {x,y,w,h}=r
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  const setFont=(px:number)=>ctx.font=(r.bold?'700 ':'400 ')+px+'px "'+r.font+'", sans-serif'
  setFont(100)
  const ref=ctx.measureText(next)
  const size=Number(r.size)||Math.max(1,info.height*100/(ref.actualBoundingBoxAscent+ref.actualBoundingBoxDescent))
  if(!Number.isFinite(size)||size<1||size>4096)throw Error('请调整字号')
  setFont(size)
  const m=ctx.measureText(next)
  const width=m.actualBoundingBoxRight+m.actualBoundingBoxLeft,height=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent
  if(width>w||height>h)throw Error('新价放不下，请扩大选区或调小字号')
  const left=info.minX+(info.width-width)*(r.align==='center'?.5:r.align==='right'?1:0)
  const top=info.minY+info.height-height
  if(left<-.6||left+width>w+.6||top<-.6||top+height>h+.6)throw Error('新价超出选区，请调整对齐、字号或重新框选')
  ctx.fillStyle=r.color
  ctx.fillText(next,Math.round(left+m.actualBoundingBoxLeft),Math.round(top+m.actualBoundingBoxAscent))
  const layer=ctx.getImageData(0,0,w,h).data
  const pixels=new Uint8ClampedArray(source.data),mask=new Uint8Array(w*h)
  let changed=0,drawn=0
  for(let p=0;p<w*h;p++){
    const i=p*4,alpha=layer[i+3]/255
    if(!info.clear[p]&&!alpha)continue
    if(alpha)drawn++
    for(const c of channels){
      const base=info.clear[p]?info.bg[c]:source.data[i+c]
      pixels[i+c]=Math.round(base*(1-alpha)+alpha*layer[i+c])
      if(pixels[i+c]!==source.data[i+c])mask[p]=1
    }
    changed+=mask[p]
  }
  if(!changed||!drawn||channels.every(c=>Math.abs(parseInt(r.color.slice(1+2*c,3+2*c),16)-info.bg[c])<25))throw Error('新数字不清晰，请调整颜色或字号')
  return {x,y,w,h,pixels,mask}
}