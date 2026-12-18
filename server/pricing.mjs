// The existing ledger stores 10,000 units per point (1,000,000 per yuan).
export const UNIT=10000
export const plans=[
  {id:'trial',name:'体验版',days:7,points:1000,cents:990},
  {id:'standard',name:'标准版',days:30,points:5000,cents:4990},
  {id:'pro',name:'专业版',days:30,points:11000,cents:9900},
  {id:'max',name:'旗舰版',days:30,points:24000,cents:19900}
]
export const custom={min:100,max:1000000,rateCents:1,days:30}
export const customPlan=points=>({id:'custom',name:'自定义',days:custom.days,points,cents:points*custom.rateCents})
export const defaultRates={fx:7.2,points:1500,daily:0}
export const fields=['input','output','read','short','long']

// Responses input_tokens normally includes cached tokens. Some gateways put
// cache counters outside input_tokens. Choose the convention per route.
export function usage(u,mode='included'){
  if(!u)return null
  const d=u.input_tokens_details??{}
  const creation=u.cache_creation??d.cache_creation??{}
  const count=x=>Number.isSafeInteger(x)&&x>=0&&x<1e9
  const one=(...values)=>{
    const present=values.filter(x=>x!==undefined)
    return present.every(x=>x===present[0])?present[0]:NaN
  }
  const input=u.input_tokens,output=u.output_tokens
  const read=one(d.cached_tokens,u.cache_read_input_tokens,d.cache_read_input_tokens)??0
  let short=one(creation.ephemeral_5m_input_tokens,d.cache_creation_5m_tokens,u.cache_creation_5m_input_tokens)
  const long=one(creation.ephemeral_1h_input_tokens,d.cache_creation_1h_tokens,u.cache_creation_1h_input_tokens)??0
  const total=one(u.cache_creation_input_tokens,d.cache_creation_tokens,d.cache_creation_input_tokens)
  if(total!==undefined){
    if(!count(total)||!count(long))return null
    if(short===undefined){
      if(total!==long)return null // cannot infer the TTL of an undivided write
      short=0
    }
    if(!count(short)||total!==short+long)return null
  }
  short??=0
  if(![input,output,read,short,long].every(count))return null
  const plain=mode==='separate'?input:input-read-short-long
  return plain<0?null:{input:plain,output,read,short,long}
}

// Prices in millionths of a dollar per million tokens. Round once per
// request, never each individual category or token.
export function price(c,rates,counts){
  if(c.legacy){
    const inputs=counts.input+counts.read+counts.short+counts.long
    return {charge:Math.ceil(inputs*c.input+counts.output*c.output),usd:null}
  }
  const scaled=n=>BigInt(Math.round(n*1e6))
  const pico=fields.reduce((s,k)=>s+scaled(c[k])*BigInt(counts[k]),0n)
  const numerator=pico*BigInt(rates.points)*scaled(c.factor)*BigInt(UNIT)
  const charge=Number((numerator+10n**18n-1n)/(10n**18n))
  return {charge,usd:Number(pico)/1e12}
}

export function reserve(c,rates,bytes,maxTokens,balance){
  // Use the highest input category when the cache breakdown is unknown.
  const input=c.legacy?c.input:Math.max(c.input,c.read,c.short,c.long)
  const quote=n=>price({...c,input},rates,{input:bytes+256,output:n,read:0,short:0,long:0}).charge
  let lo=0,hi=Math.min(maxTokens,16384)
  while(lo<hi){
    const mid=Math.ceil((lo+hi)/2)
    if(quote(mid)<=balance)lo=mid
    else hi=mid-1
  }
  return lo>=16?{limit:lo,hold:quote(lo)}:null
}
