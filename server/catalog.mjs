import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {writeFileSync,renameSync,readFileSync} from 'node:fs'
import {fields,price,UNIT} from './pricing.mjs'

function aliases(route) {
  const bare=route.replace(/^openai\//,'')
  const canonical=bare.replace(/-(discount|default)$/,'')
  if(!/^(gpt-|codex(?:$|-)|o[1-9])/.test(canonical))return [route]
  return [...new Set([route,bare,canonical])]
}
export function catalog({setting,save,check,dir,test,tx=fn=>fn()}){
  if(!setting('routes')){
    const old=JSON.parse(setting('config')||'null')
    save('routes',JSON.stringify(old?[{...old,id:randomUUID(),legacy:true,enabled:true,keyRef:'upstream.txt',factor:1}]:[]))
  }
  const list=()=>JSON.parse(setting('routes'))
  const links=()=>JSON.parse(setting('links')||'[]')
  if(!setting('links')){
    const routes=list(), groups=[]
    for(const c of routes){
      let link=groups.find(x=>x.base===c.base&&x.keyRef===c.keyRef)
      if(!link){link={id:randomUUID(),name:new URL(c.base).host,base:c.base,keyRef:c.keyRef,active:true,availableModels:[]};groups.push(link)}
      c.linkId=link.id
      if(!link.availableModels.includes(c.model))link.availableModels.push(c.model)
    }
    tx(()=>{
      for(const link of groups)link.active=routes.some(c=>c.linkId===link.id&&c.enabled)
      save('routes',JSON.stringify(routes))
      save('links',JSON.stringify(groups))
    })
  }
  const listLinks=()=>links().map(({keyRef,...l})=>l)
  const exposed=c=>{
    const bare=aliases(c.model).at(-1),model=c.requestId||bare
    return {model,displayName:c.displayName||model,capabilityModel:/^(gpt-|codex(?:$|-)|o[1-9])/.test(bare)?bare:model,
      level:c.level||'标准',recommended:!!c.recommended}
  }
  function allowed({plan,scope}){
    const active=new Map(links().filter(l=>l.active).map(l=>[l.id,l]))
    const selected=scope&&new Set(scope.models.map(m=>m.model))
    const result=[]
    for(const c of list()){
      const link=active.get(c.linkId)
      if(!link||!c.enabled||!link.availableModels.includes(c.model)||(c.premium&&plan==='体验版'))continue
      if(selected&&!selected.has(exposed(c).model))continue
      result.push({...c,base:link.base,keyRef:link.keyRef})
    }
    return result.sort((a,b)=>Number(!!b.recommended)-Number(!!a.recommended))
  }
  function codeScope(plan,{linkId,modelIds}){
    const link=links().find(l=>l.id===linkId&&l.active)
    check(link,'请选择运行中的链路，或刷新后重试')
    check(Array.isArray(modelIds)&&modelIds.length>0&&new Set(modelIds).size===modelIds.length,'请至少选择一个模型，不能重复选择')
    const choices=new Map(allowed({plan}).filter(c=>c.linkId===linkId).map(c=>{
      const {model,displayName}=exposed(c)
      return [model,{model,displayName}]
    }))
    check(modelIds.every(id=>choices.has(id)),'所选模型已停用、已变更或不适用于此套餐，请刷新后重选')
    return {linkId,linkName:link.name,models:modelIds.map(id=>choices.get(id))}
  }
  function models(info,rates){return allowed(info).map(c=>({...exposed(c),legacy:!!c.legacy,
    official:c.legacy?null:Object.fromEntries(fields.map(k=>[k,Number(c[k])||0])),
    charges:Object.fromEntries(fields.map(k=>[
      k,price(c,rates,Object.fromEntries(fields.map(f=>[f,f===k?1000000:0]))).charge/UNIT
    ]))}))}
  function resolve(info,id){
    const candidates=allowed(info)
    const exact=candidates.find(c=>exposed(c).model===id)
    if(exact||info.scope)return exact
    const fallback=candidates.filter(c=>aliases(c.model).includes(id)||exposed(c).model===id)
    if(fallback.length===1)return fallback[0]
  }
  function saveSecret(ref,key){
    const file=join(dir,ref),tmp=file+'.tmp'
    writeFileSync(tmp,key,{mode:0o600})
    renameSync(tmp,file)
  }
  function validBase(raw){
    check(typeof raw==='string'&&URL.canParse(raw),'请填写正确的上游地址')
    const url=new URL(raw)
    check((url.protocol==='https:'||(test&&url.origin==='http://127.0.0.1:13017'))&&!url.search&&!url.hash&&!url.username&&!url.password,'上游地址需要使用 HTTPS，不能含凭证或查询参数')
    return url.href.replace(/\/+$/,'')
  }
  const readKey=c=>readFileSync(join(dir,c.keyRef),'utf8').trim()
  async function discover(base,key){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000)
    try{
      const models=new Set(),cursors=new Set()
      let url=base+'/models',total=0
      while(url){
        const response=await fetch(url,{redirect:'error',headers:{
          Authorization:'Bearer '+key,Accept:'application/json'
        },signal:controller.signal})
        if(!response.ok){
          await response.body?.cancel()
          check(false,'上游模型列表请求失败（HTTP '+response.status+'），请检查地址和 Token',502)
        }
        const chunks=[]
        for await(const chunk of response.body){
          total+=chunk.length
          check(total<=4*1024*1024,'上游模型目录超过 4 MB',502)
          chunks.push(chunk)
        }
        let body
        try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{check(false,'上游模型目录不是有效 JSON',502)}
        const raw=Array.isArray(body)?body:body?.data??body?.models
        check(Array.isArray(raw),'上游没有返回有效的模型列表',502)
        for(const row of raw){
          const id=typeof row==='string'?row:row?.id
          if(typeof id==='string'&&/^[a-zA-Z0-9._:/@+-]{1,140}$/.test(id))models.add(id)
        }
        url=null
        if(body.has_more){
          const cursor=body.last_id||raw.at(-1)?.id
          check(typeof cursor==='string'&&!cursors.has(cursor)&&cursors.size<99,'上游分页异常，请检查模型目录',502)
          cursors.add(cursor)
          url=base+'/models?after='+encodeURIComponent(cursor)
        }
      }
      check(models.size,'上游未返回可用模型，请检查地址及 Token 权限',502)
      return [...models]
    }catch(e){
      if(e.status)throw e
      check(false,controller.signal.aborted?'连接上游超时':'无法连接上游模型列表，请检查 Base URL 和网络',502)
    }finally{clearTimeout(timer)}
  }
  async function updateLink(b){
    const previous=links().find(l=>l.id===b.id)
    check(!b.id||previous,'该链路不存在，请刷新')
    const base=validBase(b.base)
    const name=typeof b.name==='string'?b.name.trim():''
    check(name.length>=1&&name.length<=64&&!/[\x00-\x1f\x7f]/.test(name),'链路名称须为 1–64 个字符')
    if(b.key)check(typeof b.key==='string'&&/^[!-~]{4,4096}$/.test(b.key),'Token 格式不正确')
    else check(previous?.base===base,'首次设置或更换地址需要填写上游 Token')
    // Validate before replacing a live configuration. Never save a stale snapshot after I/O.
    const availableModels=await discover(base,b.key||readKey(previous))
    const all=links(),current=all.find(l=>l.id===b.id)
    check(JSON.stringify(current)===JSON.stringify(previous),'链路已更新，请刷新重试',409)
    check(current||all.length<60,'最多配置 60 条链路')
    const link={id:current?.id||randomUUID(),name,base,availableModels,syncedAt:Date.now(),
      keyRef:b.key?'key-link-'+randomUUID()+'.txt':current.keyRef,
      active:!!(current?.active&&!b.key&&list().some(c=>c.linkId===current.id&&c.enabled&&availableModels.includes(c.model)))}
    if(b.key)saveSecret(link.keyRef,b.key)
    if(current)all[all.indexOf(current)]=link
    else all.push(link)
    save('links',JSON.stringify(all))
    return {ok:true,id:link.id,count:availableModels.length,active:link.active}
  }
  function fetchModels(id){
    const link=links().find(l=>l.id===id)
    check(link,'该链路不存在，请刷新')
    return updateLink({id,name:link.name,base:link.base})
  }
  function toggleLink(b){
    const all=links(),link=all.find(l=>l.id===b.id)
    check(link,'该链路不存在，请刷新')
    check(typeof b.active==='boolean','链路状态无效')
    if(b.active)check(list().some(c=>c.linkId===link.id&&c.enabled&&link.availableModels?.includes(c.model)),'请先同步模型目录，并配置至少一个可用模型')
    if(b.active)for(const other of all)other.active=false
    link.active=b.active;save('links',JSON.stringify(all))
    return {ok:true,active:link.active}
  }
  function update(b){
    const routes=list(),previous=routes.find(c=>c.id===b.id)
    check(!b.id||previous,'该模型不存在，请刷新')
    check(previous||routes.length<300,'模型数量已达上限')
    const link=links().find(l=>l.id===b.linkId)
    check(link&&(!previous||previous.linkId===link.id),'请刷新后选择正确的上游链路')
    const model=b.model
    check(!previous||previous.model===model,'模型已更改，请刷新')
    check(previous||!routes.some(x=>x.linkId===link.id&&x.model===model),'此模型已配置，请刷新')
    check(typeof model==='string'&&link.availableModels.includes(model),'请先从上游同步模型，再选择模型')
    const {requestId='',displayName='',level='标准',mode='included'}=b
    check(typeof requestId==='string'&&(!requestId||/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(requestId)),'请求 ID 格式不正确')
    check(typeof displayName==='string'&&displayName.length<=48&&!/[\x00-\x1f\x7f]/.test(displayName),'显示名最长 48 字符')
    check(['轻量','标准','专业','旗舰'].includes(level)&&['included','separate'].includes(mode))
    const c={...previous,id:previous?.id||randomUUID(),linkId:link.id,model,requestId,displayName:displayName.trim(),level,mode,
      premium:!!b.premium,recommended:!!b.recommended,enabled:b.enabled!==false,legacy:false}
    check(!c.recommended||c.enabled,'默认模型须启用')
    check(!routes.some(x=>x.linkId===link.id&&x.id!==c.id&&exposed(x).model===exposed(c).model),'Codex 请求 ID 重复，请指定不同的请求 ID')
    for(const k of [...fields,'factor']){
      const n=b[k]
      check(Number.isFinite(n)&&n>=(k==='factor'?0.000001:0)&&n<=(k==='factor'?100:10000)&&Math.abs(n*1e6-Math.round(n*1e6))<0.00001,'请检查成本和计费系数，最多 6 位小数')
      c[k]=n
    }
    if(c.recommended)for(const route of routes)if(route.linkId===link.id)route.recommended=false
    if(previous)routes[routes.indexOf(previous)]=c
    else routes.push(c)
    tx(()=>{
      save('routes',JSON.stringify(routes))
      if(link.active&&!routes.some(r=>r.linkId===link.id&&r.enabled&&link.availableModels.includes(r.model))){
        toggleLink({id:link.id,active:false})
      }
    })
    return {ok:true,id:c.id}
  }
  return {models,resolve,exposed,codeScope,canUse:info=>allowed(info).length>0,
    update,updateLink,fetchModels,toggleLink,listLinks,
    list:()=>list().map(({keyRef,base,...route})=>({...route,publicId:exposed(route).model})),key:readKey}
}
