export const labels={main:'普通价',vip:'专享价',after:'补贴价',discount:'减免金额',direct:'单独改价'} as const
export type Role=keyof typeof labels
export interface Box {x:number;y:number;w:number;h:number}
export interface PriceRule {old:string;price:string;rate:string}
export interface Region extends Box {
  id:number;role:Role;from:string;to:string
  font:string;bold:boolean;size:number;color:string;align:'left'|'center'|'right'
}
export function cents(v:string,what='价格'){
  if(!/^\d{1,8}(\.\d{1,2})?$/.test(v.trim()))throw Error('请填写'+what+'，最多两位小数')
  const [a,b='']=v.trim().split('.')
  return Number(a)*100+Number(b.padEnd(2,'0'))
}
function amount(value:number,decimals:number){
  if(!Number.isSafeInteger(value)||value<0)throw Error('联动结果无效，请核对原价与优惠')
  const d=String(value%100).padStart(2,'0')
  return String(Math.floor(value/100))+(value%100||decimals?'.'+(decimals===1&&d.endsWith('0')?d[0]:d):'')
}
const decimals=(s:string)=>s.trim().split('.')[1]?.length??0
export function prices(rule:PriceRule,r:Pick<Region,'role'|'from'|'to'>){
  const old=(r.role==='main'?rule.old:r.from).trim()
  const before=cents(old,'原价')
  let value:number,places=decimals(old)
  if(r.role==='direct'||(r.role==='vip'&&r.to.trim())){
    value=cents(r.to,'新价')
    places=Math.max(places,decimals(r.to))
  }else{
    const a=cents(rule.old,'原普通价'),b=cents(rule.price,'新普通价')
    if(r.role==='main'){
      value=b
      places=Math.max(places,decimals(rule.price))
    }else if(r.role==='vip'){
      if(before>a)throw Error('专享价不能高于原普通价')
      value=b-(a-before)
    }else{
      const rate=cents(rule.rate,'补贴比例')
      if(rate<1||rate>10000)throw Error('请输入 0 到 100 之间的补贴比例')
      const subsidy=(v:number)=>Math.floor((v*rate+5000)/10000)
      const linked=(v:number)=>r.role==='after'?v-subsidy(v):subsidy(v)
      if(before!==linked(a))throw Error('原金额与补贴比例不符，请核对或选单独改价')
      value=linked(b)
      places=2
    }
  }
  const next=amount(value,places)
  if(old===next)throw Error('新旧价格相同')
  return {old,next}
}
export const intersects=(a:Box,b:Box)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h
export function selection(a:{x:number;y:number},b:{x:number;y:number}):Box{
  const x=Math.floor(Math.min(a.x,b.x)),y=Math.floor(Math.min(a.y,b.y))
  return {x,y,w:Math.ceil(Math.max(a.x,b.x))-x,h:Math.ceil(Math.max(a.y,b.y))-y}
}