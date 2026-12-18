// Stripe Checkout for credit top-ups. Uses the REST API directly so the
// server stays dependency-free. Set STRIPE_SECRET_KEY to enable.
import {plans,UNIT,custom} from './pricing.mjs'

const apiBase=()=>process.env.STRIPE_API_BASE?.replace(/\/$/,'')||'https://api.stripe.com'
const key=()=>process.env.STRIPE_SECRET_KEY?.trim()||''
export const stripeReady=()=>!!key()
export const rechargePlans=()=>stripeReady()?plans.map(({id,name,days,points,cents})=>({id,name,days,points,cents})):[]
export const rechargeCustom=()=>stripeReady()?{...custom}:null

async function call(path,form){
  const headers={Authorization:'Bearer '+key()}
  if(form)headers['Content-Type']='application/x-www-form-urlencoded'
  const res=await fetch(apiBase()+path,{method:form?'POST':'GET',headers,body:form?new URLSearchParams(form):undefined,
    redirect:'error',signal:AbortSignal.timeout(20000)})
  const data=await res.json().catch(()=>null)
  if(!res.ok){
    // Surface a short reason; never leak the secret key.
    const detail=typeof data?.error?.message==='string'?data.error.message:'Stripe 请求失败，请稍后重试'
    throw Object.assign(new Error(key()&&detail.includes(key())?detail.replaceAll(key(),'[secret]'):detail),{status:400})
  }
  return data
}

export async function createCheckout(user,plan,returnBase){
  const ok=typeof plan==='string'?plans.find(p=>p.id===plan):plan
  if(!ok||!ok.id||!Number.isSafeInteger(ok.cents)||ok.cents<=0)throw Object.assign(new Error('套餐不存在'),{status:400})
  const form={
    mode:'payment',
    success_url:`${returnBase}/billing/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url:`${returnBase}/billing/return?canceled=1`,
    client_reference_id:String(user),
    'metadata[user]':String(user),
    'metadata[plan]':ok.id,
    'metadata[points]':String(ok.points),
    'metadata[days]':String(ok.days),
    'metadata[cents]':String(ok.cents),
    locale:'zh',
    'line_items[0][quantity]':'1',
    'line_items[0][price_data][currency]':'cny',
    'line_items[0][price_data][unit_amount]':String(ok.cents),
    'line_items[0][price_data][product_data][name]':`ChentoAI ${ok.name} · ${ok.points} 积分`,
    'line_items[0][price_data][product_data][description]':`${ok.days} 天有效期 · ${ok.id==='custom'?'自定义积分充值':'让 Codex 用上任意大模型'}`,
  }
  const session=await call('/v1/checkout/sessions',form)
  return {id:session.id,url:session.url}
}

export function retrieveCheckout(id){
  return call('/v1/checkout/sessions/'+encodeURIComponent(id))
}

export {plans,UNIT}
