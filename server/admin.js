'use strict'
const $=id=>document.getElementById(id)
let token='',setup=false,data={},selected=''
let selectedLink='',selectedModel=''
const pages={
 overview:['经营概览','查看额度消耗、上游成本和模型毛利。'],
 codes:['积分管理','生成套餐积分兑换码，查看销售渠道和兑换记录。'],
 users:['用户与套餐','查看用户额度、套餐有效期和账号状态。'],
 ledger:['使用流水','查看最近 100 笔兑换、消费与结算记录。'],
 pending:['待核对请求','核对上游账单，处理暂未结算的额度。'],
 models:['模型与线路','配置可用模型、上游线路与模型成本。'],
 billing:['计费设置','设置积分扣费、成本汇率和每日使用上限。']
}
function showPage(){
 if($('priceDialog').open)$('priceDialog').close()
 if($('warehouseDialog').open)$('warehouseDialog').close()
 if($('adminPwDialog').open)$('adminPwDialog').close()
 const key=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'overview'
 for(const id of Object.keys(pages))$('page-'+id).hidden=id!==key
 for(const link of document.querySelectorAll('[data-page]')){
  if(link.dataset.page===key)link.setAttribute('aria-current','page')
  else link.removeAttribute('aria-current')
 }
 $('pageTitle').textContent=pages[key][0]
 $('pageDescription').textContent=pages[key][1]
 document.title=pages[key][0]+' · ChentoAI'
}
window.addEventListener('hashchange',()=>{if(token){showPage();msg('');window.scrollTo(0,0)}})
const points=n=>(n/10000).toLocaleString('zh-CN',{maximumFractionDigits:4})
const yuan=n=>'¥'+Number(n||0).toFixed(4)
const money=n=>'¥'+(n/1e6).toFixed(6).replace(/0{1,4}$/,'')
const date=n=>new Date(n*1000).toLocaleString('zh-CN',{hour12:false})
const msg=v=>{$('msg').textContent=v}
function ask(text,danger=false){
 return new Promise(resolve=>{
  const d=$('confirmDialog'),ok=$('confirmOk')
  $('confirmText').textContent=text
  ok.className=danger?'stop':''
  const done=v=>{d.close();resolve(v)}
  ok.onclick=()=>done(true)
  $('confirmCancel').onclick=()=>done(false)
  d.oncancel=e=>{e.preventDefault();done(false)}
  d.showModal()
 })
}
async function call(path,body={}){
 const r=await fetch('/admin/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)})
 const d=await r.json()
 if(!r.ok)throw Error(d.error.message)
 return d
}
function action(el,event,fn){
 el.addEventListener(event,async e=>{
  e.preventDefault()
  const b=e.submitter||el
  b.disabled=true;msg('')
  try {await fn()}catch(err){if($('priceDialog').open)$('priceError').textContent=err.message;else msg(err.message)}finally{
   b.disabled=false
   if(el===$('codes'))updateCodeSelection()
  }
 })
}
function btn(label,fn,className=''){
 const b=document.createElement('button');b.textContent=label;if(className)b.className=className;action(b,'click',fn);return b
}
function table(id,headers,rows){
 const t=$(id)
 t.replaceChildren()
 for(const [i,row] of [headers,...rows].entries()){
   const tr=t.insertRow()
   for(const v of row){
    const c=document.createElement(i?'td':'th')
    if(v instanceof Node)c.append(v)
    else c.textContent=v??'—'
    tr.append(c)
   }
 }
 if(!rows.length){
  const cell=t.insertRow().insertCell()
  cell.colSpan=headers.length;cell.className='empty';cell.textContent='暂无记录'
 }
}
function options(id,items,value){
 $(id).replaceChildren(...items.map(([v,text])=>Object.assign(document.createElement('option'),{value:v,textContent:text})))
 if(value!==undefined)$(id).value=value
}
function edit(model){
 const c=data.routes.find(r=>r.linkId===selectedLink&&r.model===model)
 selected=c?.id||'';selectedModel=model
 $('model').value=model
 for(const k of ['requestId','displayName','level','factor','mode',...['input','output','read','short','long']]){
  $(k).value=c&&(!c.legacy||!['input','output'].includes(k))?c[k]??({factor:1,level:'标准',mode:'included'}[k]??''):({factor:1,level:'标准',mode:'included'}[k]??'')
 }
 for(const k of ['enabled','recommended','premium'])$(k).checked=c?!!c[k]:k==='enabled'
 $('legacy').hidden=!c?.legacy
 $('priceError').textContent=''
 estimate()
 $('priceDialog').showModal()
 $('priceDialog').scrollTop=0
}
function usable(link){
 return data.routes.filter(r=>r.linkId===link.id&&r.enabled&&link.availableModels.includes(r.model))
}
function node(tag,cls,text){
 const el=document.createElement(tag);el.className=cls;el.textContent=text;return el
}
async function toggle(link){
 const warning=link.active?'停止后，用户将暂时无法发起新请求。':'所有用户的新请求将切换到「'+link.name+'」，其他链路将停止。'
 if(!await ask(warning+'确认继续？',link.active))return
 await call('link-state',{id:link.id,active:!link.active})
 await load()
 msg(link.active?'链路已停止。':'已切换到「'+link.name+'」。')
}
function renderLinks(){
 const grid=$('linkCards');grid.replaceChildren()
 if(!data.links){
  $('addLink').disabled=true
  grid.append(node('p','hint','请重启 ChentoAI 本机服务以启用链路管理。'))
  return
 }
 for(const link of data.links){
  const count=usable(link).length
  const card=node('article','link-card'+(link.active?' live':''),'')
  const head=node('div','link-card-head','')
  head.append(node('h3','',link.name),node('span','link-status'+(link.active?' on':''),link.active?'运行中':'已停止'))
  const stats=node('div','card-data','')
  stats.append(node('span','',link.availableModels.length+' 个'+(link.syncedAt?'上游模型':'本地模型')),node('span','',count+' 个已启用'))
  const actions=node('div','link-actions','')
  const change=btn(link.active?'停止链路':'启动链路',()=>toggle(link),link.active?'stop':'')
  change.disabled=!link.active&&!count
  if(change.disabled)change.title='请先在详情中设置模型成本并启用模型'
  actions.append(btn('链路详情',()=>detail(link.id),'secondary'),change)
  card.append(head,node('p','link-meta',link.base),stats,actions);grid.append(card)
 }
 if(!grid.children.length)grid.append(node('p','empty','还没有上游链路。点击「添加链路」开始配置。'))
}
function detail(id){
 selectedLink=id
 const link=data.links.find(l=>l.id===id)
 $('linksHome').hidden=true;$('linkDetail').hidden=false
 $('linkTitle').textContent=link?link.name+' · 链路详情':'添加上游链路'
 $('linkName').value=link?.name||''
 $('linkBase').value=link?.base||''
 $('linkSecret').value='';$('linkSecret').required=!link
 $('linkSecret').placeholder=link?'留空保留现有 Token，更换地址时请重新填写':'填写上游 Token，无需 Bearer'
 $('modelSearch').value=''
 renderModels()
 window.scrollTo(0,0)
}
function renderModels(){
 const link=data.links.find(l=>l.id===selectedLink)
 $('directory').hidden=$('linkToggle').hidden=$('syncModels').hidden=!link
 $('linkHint').textContent='保存时自动获取模型目录。设置成本并启动链路后，用户才能使用。'
 if(!link)return
 const models=link.availableModels
 const count=usable(link).length
 $('linkToggle').textContent=link.active?'停止链路':'启动链路'
 $('linkToggle').className=link.active?'stop':'secondary'
 $('linkToggle').disabled=!link.active&&!count
 $('linkHint').textContent=(link.active?'运行中。':'已停止。')+(link.syncedAt?'上次同步：'+new Date(link.syncedAt).toLocaleString('zh-CN'):'当前为旧版已配置模型，点击「重新同步」获取完整目录。')
 const configured=new Map(data.routes.filter(r=>r.linkId===selectedLink).map(r=>[r.model,r]))
 const query=$('modelSearch').value.trim().toLowerCase()
 const cards=$('upstreamModelCards');cards.replaceChildren()
 $('modelCount').textContent=models.length+' 个模型 · '+count+' 个已启用。仅启用支持流式 Responses 的模型。'
 for(const model of models){
  const route=configured.get(model)
  if(query&&!(model+' '+(route?.displayName||'')).toLowerCase().includes(query))continue
  const card=node('article','upstream-model-card','')
  const label=route?(route.enabled?'已启用':'已停用')+(route.recommended?' · 默认':'')+(route.displayName?' · '+route.displayName:''):'未设置成本'
  card.append(node('strong','',model),node('small','',label))
  if(route)card.append(node('small','',route.legacy?'旧版计费 · 待核对成本':'输入 $'+route.input+' · 输出 $'+route.output+' / 百万 Token'))
  card.append(btn(route?'编辑成本':'设置成本',()=>edit(model),route?'secondary':''))
  cards.append(card)
 }
 if(!cards.children.length)cards.append(node('p','empty','没有匹配的模型'))
}
function estimate(){
 const p=Number($('points').value),factor=Number($('factor').value),fx=Number($('fx').value)
 $('estimate').textContent=p&&factor?'标价毛利率约 '+((1-fx/(p*factor/100))*100).toFixed(1)+'%，不含赠送积分和渠道折扣。':''
}
function packageInfo(){
 if($('plan').value==='custom'){
  const yuan=Number($('customYuan').value)
  const valid=Number.isFinite(yuan)&&yuan>0
  $('packageInfo').textContent=(valid?'¥'+yuan+' → '+Math.round(yuan*100).toLocaleString()+' 积分（1 元 = 100 积分）':'自定义')+' / 30 天。本期仍有积分时提前兑换会直接累加并顺延有效期。'
  return
 }
 const p=data.plans.find(p=>p.id===$('plan').value)
 if(p)$('packageInfo').textContent=p.points.toLocaleString()+' 积分 / '+p.days+' 天。本期仍有积分时提前兑换会直接累加并顺延有效期。'
}
function checkedModels(){
 return Array.from($('codeModels').querySelectorAll('input:checked'),el=>el.value)
}
function updateCodeSelection(){
 const boxes=Array.from($('codeModels').querySelectorAll('input'))
 const visible=boxes.filter(box=>!box.closest('label').hidden)
 const count=boxes.filter(box=>box.checked).length,total=boxes.length,shown=visible.length
 $('codeSelection').textContent='已选 '+count+' / '+total+' 个模型'+(shown<total?'（匹配 '+shown+' 个）':'')
 $('selectAllModels').disabled=!shown
 $('selectAllModels').textContent=shown&&visible.every(box=>box.checked)?'取消全选':'全选'
 $('issueCodes').disabled=!count
}
function applyCodeFilter(){
 const query=$('codeModelSearch').value.trim().toLowerCase()
 const labels=Array.from($('codeModels').children)
 for(const label of labels)label.hidden=!!query&&!label.textContent.toLowerCase().includes(query)
 $('codeEmpty').hidden=!labels.length||labels.some(label=>!label.hidden)
 updateCodeSelection()
}
function renderCodeModels(reset=false){
 const previous=reset?[]:checkedModels()
 const link=data.links?.find(l=>l.active&&l.id===$('codeLink').value)
 const trial=$('plan').value==='trial'
 const routes=link?usable(link).filter(r=>r.publicId&&!(trial&&r.premium)):[]
 const list=$('codeModels')
 list.replaceChildren()
 for(const r of routes){
  const label=document.createElement('label')
  const box=document.createElement('input')
  box.type='checkbox';box.value=r.publicId;box.checked=previous.includes(r.publicId)
  const name=node('span','',r.displayName||r.publicId)
  if(r.displayName&&r.displayName!==r.publicId)name.append(node('small','',r.publicId))
  label.append(box,name)
  list.append(label)
 }
 $('codeModelSearch').hidden=$('codeModelSearch').disabled=!routes.length
 if(reset)$('codeModelSearch').value=''
 $('codeHelp').textContent=!link?'请先在「模型与线路」中启动链路。':!routes.length?
  '该链路暂无适用此套餐的模型，请更换套餐或启用模型。':
  (trial?'已排除体验版不可用的模型。':'')+'只授权本次勾选的模型。切换链路后，按相同的 Codex 请求 ID 匹配。'
 applyCodeFilter()
}
function renderCodeLinks(){
 const links=(data.links||[]).filter(l=>l.active)
 const old=$('codeLink').value
 const id=links.find(l=>l.id===old)?.id||links[0]?.id||''
 options('codeLink',links.length?links.map(l=>[l.id,l.name]):[['','暂无运行中的链路']],id)
 $('codeLink').disabled=links.length<=1
 renderCodeModels(old!==id)
}
$('codeLink').onchange=()=>renderCodeModels(true)
$('codeModelSearch').oninput=applyCodeFilter
$('codeModels').onchange=updateCodeSelection
$('selectAllModels').onclick=()=>{
 const visible=Array.from($('codeModels').querySelectorAll('input')).filter(box=>!box.closest('label').hidden)
 const select=!visible.every(box=>box.checked)
 for(const box of visible)box.checked=select
 updateCodeSelection()
}
function renderWarehouse(){
 const all=data.warehouse||[]
 const statuses={unused:['未兑换','idle'],active:['已兑换','on'],expired:['已到期','expired'],empty:['无积分','empty']}
 const counts={unused:0,active:0,expired:0,empty:0}
 for(const c of all)counts[c.status]=(counts[c.status]||0)+1
 $('warehouseSummary').textContent='共 '+all.length+' 张 · 未兑换 '+counts.unused+' · 已兑换 '+counts.active+' · 已到期 '+counts.expired+' · 无积分 '+counts.empty
 const scopes=new Map((data.batches||[]).map(b=>[b.batch,b.scope]))
 const query=$('warehouseSearch').value.trim().toLowerCase()
 const hit=c=>[c.tail,c.name,c.batch,c.channel,c.plan,(scopes.get(c.batch)?.models||[]).map(m=>m.displayName+' '+m.model).join(' ')].some(v=>String(v??'').toLowerCase().includes(query))
 const rows=all.filter(c=>!query||hit(c))
 table('warehouse',['积分兑换码','套餐','绑定模型','状态','剩余积分','创建时间','兑换时间','到期时间','账号 / 邮箱','批次','渠道'],rows.map(c=>{
  const [label,cls]=statuses[c.status]||[c.status,'']
  const expires=c.status==='unused'?'—':c.ends?date(c.ends):c.status==='active'&&c.days?'待生效':'—'
  return [
   codeCell(c),c.plan,scopeDetails(scopes.get(c.batch)),node('span','code-status '+cls,label),
   c.status==='unused'?'—':points(c.remaining??c.value)+' / '+points(c.total??c.value),
   date(c.created),c.used?date(c.used):'—',expires,c.name??'—',c.batch??'—',c.channel??'—'
  ]
 }))
}
function codeCell(c){
 const label='RK-••••-••••-••••-'+c.tail
 if(!c.code)return node('span','code-unavailable',label)
 const btn=node('button','copy-code',label+' 复制')
 btn.type='button'
 btn.title='点击复制完整积分兑换码'
 btn.onclick=async()=>{
  try{
   await navigator.clipboard.writeText(c.code)
   btn.textContent='已复制完整积分兑换码'
   msg('已复制完整积分兑换码')
   setTimeout(()=>{btn.textContent=label+' 复制'},1500)
  }catch{msg('复制失败，请检查浏览器剪贴板权限')}
 }
 return btn
}
function scopeDetails(scope){
 if(!scope)return '原套餐规则'
 const details=node('details','scope-details','')
 details.append(node('summary','',scope.models.length+' 个模型'))
 details.append(node('p','','发码链路：'+scope.linkName))
 for(const m of scope.models)details.append(node('p','',m.displayName===m.model?m.model:m.displayName+' · '+m.model))
 return details
}
async function load(initial=false){
 data=await call('data')
 const d=data
 if(initial){
  for(const k of ['fx','points','daily'])$(k).value=d.rates[k]
  options('plan',[...d.plans.map(p=>[p.id,p.name+' · ¥'+p.cents/100+' / '+p.days+' 天']),['custom','自定义金额 · 30 天']],'standard')
  $('cents').value=d.plans.find(p=>p.id==='standard').cents/100
  packageInfo()
 }
 renderLinks()
 renderCodeLinks()
 renderWarehouse()
 if(selectedLink&&d.links.some(l=>l.id===selectedLink))renderModels()
 const m=d.metrics
 $('pendingCount').textContent=d.pending.length
 $('pendingCount').hidden=!d.pending.length
 $('metrics').replaceChildren(...[
  ['已用额度',points(m.spent)+' 积分'],['已知上游成本',yuan(m.cost)],['已分摊收入',yuan(m.earned)],['已知模型毛利',yuan(m.profit)]
 ].map(([name,v])=>{const el=document.createElement('div'),s=document.createElement('strong'),span=document.createElement('span');s.textContent=v;span.textContent=name;el.append(span,s);return el}))
 $('overview').textContent='共 '+d.users.length+' 个账号 · '+d.pending.length+' 笔待核对 · '+m.unknown+' 笔历史或成本不全的记录未计入毛利。'
 const byUser=new Map(d.byUser.map(r=>[r.user,r]))
 table('users',['ID','账号','密码','套餐','套餐模型','剩余积分','到期','待生效','实际成本 / 已知毛利','状态','管理'],d.users.map(u=>[
  u.id,u.name,u.pwplain??'—（历史不可查看）',u.plan||'未开通',u.plan?scopeDetails(u.scope):'—',points(u.credit),u.ends?date(u.ends):u.total?'长期':'—',u.queued,
  yuan(byUser.get(u.id)?.cost)+' / '+yuan(byUser.get(u.id)?.profit),u.blocked?'停用':'正常',
  (()=>{
   const set=btn('改密码',async()=>{
    const value=prompt('为 '+u.name+' 设置新密码（8–128 位）',u.pwplain||'')
    if(value===null)return
    if(value.length<8||value.length>128)throw Error('密码须为 8–128 位')
    if(!await ask('修改 '+u.name+' 的密码？该账号现有登录会话将失效。'))return
    await call('password',{id:u.id,password:value});await load();msg('已更新 '+u.name+' 的密码')
   })
   const block=btn(u.blocked?'恢复':'停用',async()=>{
    if(!await ask((u.blocked?'恢复':'停用')+'账号 '+u.name+'？',!u.blocked))return
    await call('block',{id:u.id,block:!u.blocked});await load()
   })
   const clear=btn('清空积分',async()=>{
    if(!await ask('确定清空账号 '+u.name+' 的全部积分？此操作不可恢复。',true))return
    await call('clear',{id:u.id});await load();msg('已清空 '+u.name+' 的积分')
   },'danger')
   const del=btn('删除',async()=>{
    if(!await ask('确定删除账号 '+u.name+' 及其全部积分、套餐、使用记录？此操作不可恢复。',true))return
    await call('delete',{id:u.id});await load();msg('已删除账号 '+u.name)
   },'danger')
   const box=document.createElement('div');box.className='row-actions';box.append(set,block,clear,del);return box
  })()
 ]))
 const scopes=new Map(d.batches.map(b=>[b.batch,b.scope]))
 table('records',['尾号','套餐','套餐模型','积分','批次','创建时间','兑换人','兑换时间'],d.codes.map(c=>[
  '…'+c.tail,c.plan||'历史额度',scopeDetails(scopes.get(c.batch)),points(c.value),c.batch,date(c.created),c.name,c.used?date(c.used):'未兑换'
 ]))
 table('ledger',['日期','账号','类型','积分变动','模型','上游成本','已知毛利'],d.history.map(r=>[
  date(r.ts),r.name,r.kind,points(r.delta),r.label||r.model,r.cost===null?'待核实':yuan(r.cost),
  r.cost===null||r.revenue===null?'—':yuan(r.revenue-r.cost)
 ]))
 table('models',['模型','请求','使用积分','成本','毛利','成本不全'],d.byModel.map(r=>[
  r.label||r.model,r.calls,points(r.spent),yuan(r.cost),yuan(r.profit),r.unknown
 ]))
 table('batches',['批次','渠道','套餐','套餐模型','已生成 / 已兑换','已兑换结算金额'],d.batches.map(r=>[
  r.batch,r.channel,r.plan,scopeDetails(r.scope),r.issued+' / '+r.redeemed,yuan(r.net/100)
 ]))
 table('pending',['日期','账号','模型','预扣积分','上游请求号','处理'],d.pending.map(r=>[
  date(r.ts),r.name,r.label||r.model,points(-r.delta),r.upstreamId,btn('核对结算',async()=>{
   const value=prompt('核对上游账单后输入实际积分，最多 '+points(-r.delta)+'，0 为全退')
   if(!value?.trim())return
   const charge=Math.round(Number(value)*10000)
   if(!Number.isSafeInteger(charge)||charge<0||charge>-r.delta)throw Error('积分超出范围')
   const cost=prompt('上游实际成本（美元），不能确定请先取消')
   if(!cost?.trim())return
   const usd=Number(cost)
   if(!Number.isFinite(usd)||usd<0)throw Error('成本不正确')
   if(!await ask('扣除 '+points(charge)+' 积分，录入 $'+usd+' 成本？'))return
   await call('reconcile',{id:r.id,charge,usd});await load()
  })
 ]))
}
action($('login'),'submit',async()=>{
 const d=await call('login',{setup,password:$('pw').value})
 token=d.token;$('pw').value=''
 await load(true)
 $('auth').hidden=true
 for(const id of ['dash','sidebar','refresh','exit'])$(id).hidden=false
 document.body.classList.add('authenticated')
 showPage()
})
$('addLink').onclick=()=>{msg('');detail('')}
$('backLinks').onclick=()=>{
 $('linkSecret').value='';$('linkDetail').hidden=true;$('linksHome').hidden=false;selectedLink='';msg('');window.scrollTo(0,0)
}
$('closePrice').onclick=()=>$('priceDialog').close()
$('openWarehouse').onclick=()=>{renderWarehouse();$('warehouseDialog').showModal();$('warehouseDialog').scrollTop=0}
$('closeWarehouse').onclick=()=>$('warehouseDialog').close()
$('modelSearch').oninput=renderModels
$('warehouseSearch').oninput=renderWarehouse
$('enabled').onchange=()=>{if(!$('enabled').checked)$('recommended').checked=false}
function currentLink(){return data.links.find(l=>l.id===selectedLink)}
function requireSaved(){
 const link=currentLink()
 if(!link||$('linkSecret').value||$('linkBase').value!==link.base||$('linkName').value!==link.name)throw Error('请先保存链路修改。')
 return link
}
async function sync(save){
 const body={id:selectedLink||undefined}
 if(save){
  Object.assign(body,{name:$('linkName').value.trim(),base:$('linkBase').value.trim(),key:$('linkSecret').value.trim()})
  if(body.key&&currentLink()?.active&&!await ask('更换凭据并同步成功后，当前链路将停止，需重新启动。继续？'))return
 }else requireSaved()
 const controls=Array.from($('linkSettings').elements).concat($('backLinks'),$('modelSearch'))
 controls.forEach(el=>el.disabled=true)
 $('directory').inert=true
 msg('正在获取上游模型…')
 try{
  const result=await call(save?'links':'link-models',body)
  $('linkSecret').value=''
  await load()
  detail(result.id)
  msg('已同步 '+result.count+' 个模型。'+(result.active?'链路运行中。':'链路已停止，核对成本后可启动。'))
 }finally{
  controls.forEach(el=>el.disabled=false)
  $('directory').inert=false
  if(currentLink())renderModels()
 }
}
action($('linkSettings'),'submit',()=>sync(true))
action($('syncModels'),'click',()=>sync(false))
action($('linkToggle'),'click',()=>toggle(requireSaved()))
$('plan').onchange=()=>{
 const custom=$('plan').value==='custom'
 $('customPointsRow').hidden=!custom
  $('customYuan').disabled=!custom
  const p=data.plans.find(p=>p.id===$('plan').value)
  if(p)$('cents').value=p.cents/100
  packageInfo();renderCodeModels()
 }
 $('customYuan').oninput=packageInfo
for(const id of ['factor','points','fx'])$(id).oninput=estimate
action($('settings'),'submit',async()=>{
 const body={id:selected||undefined,linkId:selectedLink,model:selectedModel}
 for(const k of ['requestId','displayName','level','mode'])body[k]=$(k).value.trim()
 for(const k of ['input','output','read','short','long','factor'])body[k]=Number($(k).value)
 for(const k of ['enabled','recommended','premium'])body[k]=$(k).checked
 if(!await ask('确认保存模型和新的扣费规则？只影响新请求。'))return
 const r=await call('config',body)
 selected=r.id
 $('priceDialog').close()
 await load()
 msg('模型设置已保存。'+(currentLink()?.active?'更改已对新请求生效。':'当前链路已停止。'))
})
action($('rates'),'submit',async()=>{
 if(!await ask('确认更新全局扣费规则？只影响新请求。'))return
 await call('rates',Object.fromEntries(['fx','points','daily'].map(k=>[k,Number($(k).value)])))
 await load();estimate();msg('全局计费已保存')
})
action($('codes'),'submit',async()=>{
 const linkId=$('codeLink').value,modelIds=checkedModels()
 if(!linkId||!modelIds.length)throw Error('请先选择链路和可用模型。')
 if($('issued').value&&!await ask('确认已保存上一批完整积分兑换码？'))return
 const custom=$('plan').value==='custom'
 const yuan=Number($('customYuan').value)
 if(custom&&!(Number.isFinite(yuan)&&yuan>=0.01&&yuan<=10000))throw Error('自定义人民币金额应为 0.01–10000 元。')
 const d=await call('codes',{linkId,modelIds,plan:$('plan').value,points:custom?Math.round(yuan*100):undefined,count:Number($('count').value),cents:Math.round(Number($('cents').value)*100),channel:$('channel').value})
 $('issued').value=d.codes.join('\n')
 await load();msg('已生成批次 '+d.batch+'，请立即保存完整积分兑换码。')
})
action($('copy'),'click',async()=>{if(!$('issued').value)return;await navigator.clipboard.writeText($('issued').value);msg('已复制')})
action($('refresh'),'click',async()=>{await load();msg('已刷新')})
$('exit').onclick=()=>{token='';$('issued').value='';location.reload()}
$('openAdminPw').onclick=()=>{
 $('adminPwForm').reset();$('adminPwError').textContent=''
 $('adminPwDialog').showModal()
}
$('closeAdminPw').onclick=()=>$('adminPwDialog').close()
$('adminPwForm').onsubmit=async e=>{
 e.preventDefault()
 const err=$('adminPwError'),save=$('saveAdminPw')
 err.textContent=''
 const current=$('adminCurrent').value,next=$('adminNew').value,confirm=$('adminConfirm').value
 if(!current)return err.textContent='请输入当前管理员密码'
 if(next.length<1||next.length>15)return err.textContent='新密码须为 1–15 个字符'
 if(next!==confirm)return err.textContent='两次输入的新密码不一致'
 save.disabled=true
 try{
  await call('admin-password',{current,password:next})
  $('adminPwDialog').close()
  msg('管理员密码已修改')
 }catch(e){err.textContent=e.message}
 finally{save.disabled=false}
}
fetch('/health').then(r=>r.json()).then(d=>{
 if(d.version!=='0.4.0')throw Error('请先重启新版 0.4 服务')
 setup=!d.initialized
 $('title').textContent=setup?'首次使用 · 设置管理员密码':'管理员登录'
 $('signin').textContent=setup?'创建管理员':'登录'
 $('signin').disabled=false
}).catch(e=>msg(e.message||'无法连接本机服务'))

