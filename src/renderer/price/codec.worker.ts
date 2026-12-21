// Use the same RGBA PNG codec as the price skill. Keep compression off the UI thread.
// @ts-expect-error pngjs distributes a self-contained browser bundle without declarations.
import {PNG} from 'pngjs/browser.js'
import type {Patch} from './paint'
const BufferType=new PNG({width:1,height:1}).data.constructor
let original:Uint8Array,width=0,height=0
function dimensions(w:number,h:number){
  if(!w||!h||w>15000||h>15000||w*h>16000000)throw Error('图片尺寸过大，请选用 1600 万像素以内、单边不超过 15000 的图片')
}
async function read(file:File){
  if(file.size>24*1024*1024)throw Error('文件超过 24 MB')
  const bytes=await file.arrayBuffer(),b=new DataView(bytes)
  if(bytes.byteLength<32)throw Error('图片文件不完整')
  let w=0,h=0,pixels:Uint8Array
  if(b.getUint32(0)===0x89504e47){
    w=b.getUint32(16);h=b.getUint32(20);dimensions(w,h)
    if(b.getUint8(24)>8)throw Error('请先将 16 位 PNG 转为 8 位')
    for(let i=8;i+12<=bytes.byteLength;i+=12+b.getUint32(i)){
      if(b.getUint32(i+4)===0x6163544c)throw Error('请使用静态图片')
    }
    pixels=PNG.sync.read(BufferType.from(bytes)).data
  }else if(b.getUint16(0)===0xffd8){
    const bitmap=await createImageBitmap(file)
    try{
      w=bitmap.width;h=bitmap.height;dimensions(w,h)
      const ctx=new OffscreenCanvas(w,h).getContext('2d')!
      ctx.drawImage(bitmap,0,0)
      pixels=new Uint8Array(ctx.getImageData(0,0,w,h).data.buffer)
    }finally{bitmap.close()}
  }else throw Error('仅支持 PNG 或 JPEG 图片')
  if(pixels.length!==w*h*4)throw Error('图像数据不完整')
  width=w;height=h;original=pixels
  return {width,height,rgba:new Uint8ClampedArray(original)}
}
function encode(patches:Patch[]){
  if(!original||!patches.length)throw Error('缺少原图或改价区域')
  const image=new PNG({width,height}),mask=new Uint8Array(width*height)
  image.data.set(original)
  const counts:number[]=[]
  for(const p of patches){
    const {x,y,w,h}=p
    if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<1||h<1||x+w>width||y+h>height||p.mask.length!==w*h||p.pixels.length!==w*h*4)throw Error('选区超出原图')
    let changed=0
    for(let i=0;i<w*h;i++){
      if(!p.mask[i])continue
      const n=(y+Math.floor(i/w))*width+x+i%w
      if(mask[n])throw Error('改价区域重叠')
      for(let c=0;c<3;c++){
        image.data[n*4+c]=p.pixels[i*4+c]
        if(image.data[n*4+c]!==original[n*4+c])mask[n]=1
      }
      changed+=mask[n]
    }
    if(!changed)throw Error('有一处价格未变化')
    counts.push(changed)
  }
  const data=PNG.sync.write(image,{deflateLevel:5})
  if(data.length>24*1024*1024)throw Error('导出 PNG 超过 24 MB，请使用更小的原图')
  const check=PNG.sync.read(data)
  if(check.width!==width||check.height!==height)throw Error('原图尺寸校验失败')
  for(let i=0;i<original.length;i++){
    if(check.data[i]!==image.data[i]||((!mask[i>>>2]||i%4===3)&&check.data[i]!==original[i]))throw Error('像素校验失败，请重新框选')
  }
  return {png:data.toString('base64'),counts,changedOutsideMasks:0}
}
self.onmessage=async({data})=>{
  try{self.postMessage(data.file?await read(data.file):encode(data.patches))}
  catch(e){self.postMessage({error:e instanceof Error?e.message:'图片处理失败'})}
}