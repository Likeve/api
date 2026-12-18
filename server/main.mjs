// ChentoAI: single local process, Node 22.13+; 10,000 ledger units per point.
import {wallet} from './wallet.mjs'
import {catalog} from './catalog.mjs'
import {price,usage,plans,UNIT,custom,customPlan} from './pricing.mjs'
import {stripeReady,rechargePlans,rechargeCustom,createCheckout,retrieveCheckout} from './stripe.mjs'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import {mkdirSync,readFileSync,existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'

process.umask(0o077)
const test=process.argv.includes('--fixture')
const port=Number(process.env.PORT)||(test?14617:4617)
const bind=process.env.BIND||'127.0.0.1'
const publicOrigins=(process.env.PUBLIC_ORIGIN||'').split(',').map(s=>s.trim().replace(/^https?:\/\//,'').replace(/\/+$/,'')).filter(Boolean)
const publicOrigin=publicOrigins.length?process.env.PUBLIC_ORIGIN.split(',')[0].trim().replace(/\/+$/,''):''
const host=(()=>{try{return publicOrigin?new URL(publicOrigin).host:bind+':'+port}catch{return bind+':'+port}})()
const dir=process.env.DATA_DIR||(test?process.cwd():process.platform==='darwin'?join(homedir(),'Library/Application Support/RelayKit/Server'):join(homedir(),'.local/share/relaykit-server'))
mkdirSync(dir,{recursive:true,mode:0o700})
const db=new DatabaseSync(join(dir,'relay.sqlite'))
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;')
db.exec('CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);'+
'CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,pw TEXT,credit INTEGER DEFAULT 0,blocked INTEGER DEFAULT 0);'+
'CREATE TABLE IF NOT EXISTS codes(hash TEXT PRIMARY KEY,tail TEXT,value INTEGER,created INTEGER,user INTEGER,used INTEGER);'+
'CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user INTEGER,kind TEXT,expires INTEGER);'+
'CREATE TABLE IF NOT EXISTS payments(session TEXT PRIMARY KEY,user INTEGER,plan TEXT,points INTEGER,days INTEGER,cents INTEGER,created INTEGER);'+
'CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY,user INTEGER,ts INTEGER,kind TEXT,delta INTEGER,model TEXT,input INTEGER,output INTEGER,held INTEGER DEFAULT 0);'+
'CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user,id);')
const get=(q,...p)=>db.prepare(q).get(...p), all=(q,...p)=>db.prepare(q).all(...p)
const run=(q,...p)=>db.prepare(q).run(...p), now=()=>Math.floor(Date.now()/1000)
const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{let result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
const setting=k=>get('SELECT v FROM settings WHERE k=?',k)?.v
const save=(k,v)=>run('INSERT OR REPLACE INTO settings VALUES(?,?)',k,v)
const hash=v=>createHash('sha256').update(v).digest('hex')
const random=()=>randomBytes(32).toString('base64url')
function check(ok,msg='无效请求',status=400){if(!ok)throw Object.assign(new Error(msg),{status})}
function password(p,min=8,max=128) {
  check(typeof p==='string' && p.length>=min && p.length<=max,`密码须为 ${min}–${max} 位`)
  const salt=random()
  return salt+':'+scryptSync(p,salt,32).toString('hex')
}
function matches(p,h) {
  const [salt,key]=h.split(':')
  return typeof p==='string' && p.length<=128 && timingSafeEqual(scryptSync(p,salt,32),Buffer.from(key,'hex'))
}
function issue(user,kind,ttl){
  const token=random()
  run('DELETE FROM sessions WHERE expires<=?',now())
  run('INSERT INTO sessions VALUES (?,?,?,?)',hash(token),user,kind,now()+ttl)
  return {token,expires:now()+ttl}
}
// Snapshot the old DB, including committed WAL pages, before changing its schema.
if(!setting('walletV3') && (setting('admin')||get('SELECT 1 FROM users LIMIT 1'))){
  const copy=join(dir,'before-v3-'+Date.now()+'.sqlite')
  if(!existsSync(copy))db.prepare('VACUUM INTO ?').run(copy)
}
const store={db,get,all,run,now,tx,check,hash,setting,save,dir,test}
if(setting('walletV3')&&!get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='code_scopes'")){
  db.prepare('VACUUM INTO ?').run(join(dir,'before-code-models-'+Date.now()+'.sqlite'))
}
if(!setting('links') && setting('routes') && setting('routes')!=='[]'){
  db.prepare('VACUUM INTO ?').run(join(dir,'before-links-'+Date.now()+'.sqlite'))
}
const catalogues=catalog(store)
const billing=wallet(store,catalogues)
function json(res,data,code=200){
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
}
function summary(id){
  const {scope,...info}=billing.status(id)
  const rates=billing.rates()
  const models=info.total>0 ? catalogues.models({plan:info.plan,scope},rates) : []
  return {id,name:get('SELECT name FROM users WHERE id=?',id).name,...info,models,...models[0],rates:{fx:rates.fx},plans:rechargePlans(),custom:rechargeCustom(),
    history:all("SELECT ts,kind,delta,coalesce(label,'') model FROM ledger WHERE user=? ORDER BY id DESC LIMIT 100",id)}
}
function admin(path,b,sessionHash='') {
  if(path==='/admin/admin-password')return tx(()=>{
    const saved=setting('admin')
    check(saved && typeof b.current==='string' && matches(b.current,saved),'当前管理员密码不正确',401)
    check(typeof b.password==='string' && b.password.length>=1 && b.password.length<=15,'新密码须为 1–15 个字符')
    save('admin',password(b.password,1,15))
    run("DELETE FROM sessions WHERE kind='admin' AND hash<>?",sessionHash)
    return {ok:true}
  })
  if(path==='/admin/data')return {...billing.report(),routes:catalogues.list(),links:catalogues.listLinks()}
  if(path==='/admin/links')return catalogues.updateLink(b)
  if(path==='/admin/link-models')return catalogues.fetchModels(b.id)
  if(path==='/admin/link-state')return catalogues.toggleLink(b)
  if(path==='/admin/config')return catalogues.update(b)
  if(path==='/admin/rates')return billing.saveRates(b)
  if(path==='/admin/codes')return billing.issueCodes(b)
  if(path==='/admin/reconcile')return billing.reconcile(b)
  if(path==='/admin/password')return tx(()=>{
    check(Number.isSafeInteger(b.id)&&b.id>0,'用户不正确')
    check(get('SELECT 1 FROM users WHERE id=?',b.id),'用户不存在')
    const pw=password(b.password)
    run('UPDATE users SET pw=?,pwplain=? WHERE id=?',pw,b.password,b.id)
    run('DELETE FROM sessions WHERE user=?',b.id)
    return {ok:true}
  })
  if(path==='/admin/block')return tx(()=>{
    check(Number.isSafeInteger(b.id)&&b.id>0)
    run('UPDATE users SET blocked=? WHERE id=?',b.block?1:0,b.id)
    run('DELETE FROM sessions WHERE user=?',b.id)
    return {ok:true}
  })
  if(path==='/admin/clear')return tx(()=>{
    check(Number.isSafeInteger(b.id)&&b.id>0,'用户不正确')
    check(get('SELECT * FROM users WHERE id=?',b.id),'用户不存在')
    run("UPDATE ledger SET kind='已退回',delta=0,held=0 WHERE user=? AND kind IN ('预扣','待核对')",b.id)
    run('UPDATE periods SET leftover=0 WHERE user=?',b.id)
    run('UPDATE periods SET total=0 WHERE user=? AND starts IS NULL',b.id)
    run("INSERT INTO ledger(user,ts,kind,delta) VALUES(?,?,'清空积分',0)",b.id,now())
    return {ok:true}
  })
  if(path==='/admin/delete')return tx(()=>{
    check(Number.isSafeInteger(b.id)&&b.id>0,'用户不正确')
    check(get('SELECT 1 FROM users WHERE id=?',b.id),'用户不存在')
    for(const table of ['sessions','periods','ledger','payments'])run('DELETE FROM '+table+' WHERE user=?',b.id)
    run('DELETE FROM users WHERE id=?',b.id)
    return {ok:true}
  })
  check(false,'不存在',404)
}
async function relay(user,b,res) {
  const info=billing.status(user)
  check(info.credit>0,'套餐已到期、额度用完或正在结算，请查看工作台',402)
  const c=catalogues.resolve(info,b.model)
  check(c,'该模型不可用，请在 ChentoAI 刷新后重新启动',403)
  check(b.stream===true && b.input && !b.previous_response_id && !b.conversation,'仅支持独立的流式 Responses 请求')
  // Only an explicit subset of Responses fields is forwarded. No downstream headers.
  const body={model:c.model,stream:true,store:false}
  for(const field of ['input','instructions','tools','tool_choice','parallel_tool_calls','reasoning','text','include','temperature','top_p','truncation']) {
    if(field in b)body[field]=b[field]
  }
  check(!b.tools || (Array.isArray(b.tools) && b.tools.every(t=>['function','custom','namespace','tool_search','web_search','web_search_preview'].includes(t.type))),'暂不支持该工具')
  const key=catalogues.key(c)
  const rates=billing.rates()
  const {id,limit}=billing.hold(user,c,rates,catalogues.exposed(c).displayName,
    Buffer.byteLength(JSON.stringify(body)),Number.isSafeInteger(b.max_output_tokens)?b.max_output_tokens:16384)
  body.max_output_tokens=limit
  let done=false
  let marked=false
  const markPending=()=>{if(!marked){run("UPDATE ledger SET kind='待核对' WHERE id=?",id);marked=true}}
  const settleOnce=invoice=>{if(!done){try{tx(()=>billing.settle(id,invoice))}catch(e){if(e?.message!=='该笔已处理')throw e}done=true}}
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),600000)
  let received=false
  try {
    const up=await fetch(c.base+'/responses',{method:'POST',redirect:'error',headers:{
      Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'text/event-stream'
    },body:JSON.stringify(body),signal:controller.signal})
    if(!up.ok) {
      await up.body?.cancel()
      settleOnce({charge:0,kind:'已退回'})
      check(false,'上游返回 HTTP '+up.status+'，请检查地址、模型、密钥及 Responses 支持',502)
    }
    received=true
    check(up.headers.get('content-type')?.includes('text/event-stream'),'上游未返回流式 Responses',502)
    res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'})
    let buffer=''
    function event(block) {
      const data=block.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5).trimStart()).join('\n')
      if(!data || data==='[DONE]')return block
      let e
      try{e=JSON.parse(data)}catch{return block}
      if(['response.completed','response.incomplete','response.failed'].includes(e.type)){
        const counts=usage(e.response?.usage,c.mode)
        const upstreamId=typeof e.response?.id==='string'?e.response.id.slice(0,180):null
        if(counts)settleOnce({...price(c,rates,counts),counts,fx:rates.fx,upstreamId})
        else if(!done)run('UPDATE ledger SET upstreamId=? WHERE id=?',upstreamId,id)
      }
      if(typeof e.response?.model==='string' && e.response.model!==b.model){
        e.response.model=b.model
        const fields=block.split(/\r?\n/).filter(s=>!s.startsWith('data:'))
        return [...fields,'data: '+JSON.stringify(e)].join('\n')
      }
      return block
    }
    for await(const chunk of up.body.pipeThrough(new TextDecoderStream())){
      buffer+=chunk
      check(buffer.length<32*1024*1024,'事件过大',502)
      const blocks=buffer.split(/\r?\n\r?\n/)
      buffer=blocks.pop()
      for(const block of blocks){
        const outgoing=event(block)
        if(!res.destroyed){
          const safe=outgoing.includes(key)?'data: {"type":"error","message":"Upstream error"}':outgoing
          if(!res.write(safe+'\n\n')) await new Promise(resolve=>{
            const ready=()=>{res.off('close',ready);res.off('drain',ready);resolve()}
            res.once('close',ready);res.once('drain',ready)
          })
        }
      }
    }
    if(buffer.trim()){const outgoing=event(buffer);if(!res.destroyed&&!outgoing.includes(key))res.write(outgoing+'\n\n')}
    if(!done)markPending()
    res.end()
  } finally {
    clearTimeout(timer)
    controller.abort()
    if(!done && !received)settleOnce({charge:0,kind:'已退回'})
    if(!done)markPending()
  }
}
function returnPage(ok){
  const title=ok?'支付完成':'支付已取消'
  const text=ok?'请返回 ChentoAI 客户端，积分会自动到账；也可以点击「刷新额度」。':'你可以关闭此页面，回到 ChentoAI 重新选择套餐。'
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ChentoAI</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f6f7;color:#111113;font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
main{max-width:420px;margin:24px;padding:32px;background:#fff;border:1px solid #e3e3e6;border-radius:20px;text-align:center}
h1{margin:0 0 10px;font-size:22px}p{margin:0;color:#6b6b73}b{display:inline-grid;place-items:center;width:44px;height:44px;margin-bottom:18px;border-radius:14px;background:#4242F5;color:#fff;font-size:22px}</style></head>
<body><main><b>${ok?'✓':'×'}</b><h1>${title}</h1><p>${text}</p></main></body></html>`
}
const stripePlan=id=>plans.find(p=>p.id===id)
let windowStart=0,attempts=0
function throttle(){
  if(now()-windowStart>60){windowStart=now();attempts=0}
  check(++attempts<=30,'操作过于频繁，请稍后再试',429)
}
async function route(req,res){
  const allowed=new Set([...publicOrigins,'127.0.0.1:'+port,'localhost:'+port])
  const reqOrigin=req.headers.origin?.replace(/^https?:\/\//,'')
  check(allowed.has(req.headers.host) && (!reqOrigin || allowed.has(reqOrigin)),'来源不正确',403)
  const url=new URL(req.url,'http://'+host)
  const path=url.pathname
  const post=req.method==='POST'
  if(!post && path==='/') {
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    res.setHeader('Content-Type','text/html; charset=utf-8')
    return res.end(readFileSync(new URL('admin.html',import.meta.url)))
  }
  if(!post && path==='/admin.js'){
    res.setHeader('Content-Type','text/javascript')
    return res.end(readFileSync(new URL('admin.js',import.meta.url)))
  }
  if(!post && path==='/billing/return'){
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
    res.setHeader('Content-Type','text/html; charset=utf-8')
    return res.end(returnPage(!!url.searchParams.get('session_id') && !url.searchParams.get('canceled')))
  }
  if(!post && path==='/health')return json(res,{app:'ChentoAI',version:'0.4.0',initialized:!!setting('admin'),stripe:stripeReady()})
  const chunks=[]
  if(post){
    check(req.headers['content-type']?.startsWith('application/json'),'需要 JSON',415)
    let size=0
    for await(const chunk of req){
      size+=chunk.length
      check(size<=(path==='/v1/responses'?16*1024*1024:32768),'请求过大',413)
      chunks.push(chunk)
    }
  }
  let b={}
  if(chunks.length)try{b=JSON.parse(Buffer.concat(chunks))}catch{check(false)}
  check(b && typeof b==='object')
  if(post&&path==='/admin/login'){
    throttle()
    const saved=setting('admin')
    if(!saved){
      check(b.setup===true && typeof b.password==='string' && b.password.length>=1 && b.password.length<=15,'管理员密码须为 1–15 个字符')
      save('admin',password(b.password,1,15))
    }else check(!b.setup&&matches(b.password,saved),'管理员密码不正确或已完成初始化',401)
    return json(res,issue(0,'admin',7200))
  }
  if(post&&['/register','/login'].includes(path)){
    throttle()
    const name=String(b.name||'').trim().toLowerCase()
    if(path==='/register')check(/^[a-z0-9]{3,16}$/.test(name),'账号须为 3–16 位字母或数字，不能包含标点符号')
    else check(/^(?:[a-z0-9_\-.]{3,30}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})$/.test(name)&&name.length<=120,'请输入账号')
    let u=get('SELECT * FROM users WHERE name=?',name)
    if(path==='/register'){
      check(!u,'该账号已注册')
      const id=run('INSERT INTO users(name,pw,pwplain) VALUES(?,?,?)',name,password(b.password),b.password).lastInsertRowid
      u={id}
    }else check(u&&!u.blocked&&matches(b.password,u.pw),'账号或密码错误，或账号不可用',401)
    return json(res,{...issue(u.id,'app',86400),...summary(u.id)})
  }
  const h=hash((req.headers.authorization||'').replace(/^Bearer /,''))
  const s=get('SELECT * FROM sessions WHERE hash=? AND expires>?',h,now())
  check(s,'请重新登录或启动',401)
  const {user,kind}=s
  if(path.startsWith('/admin/')){
    check(post&&kind==='admin','请登录管理员',403)
    return json(res,await admin(path,b,h))
  }
  check(user>0&&!get('SELECT blocked FROM users WHERE id=?',user)?.blocked,'账号已停用',403)
  if(path.startsWith('/v1/')){
    check(kind==='model','需要模型授权',403)
    if(!post&&path==='/v1/models') {
      const data=catalogues.models(billing.status(user),billing.rates()).map(m=>({id:m.model,display_name:m.displayName,object:'model',owned_by:'chentoai'}))
      return json(res,{object:'list',data})
    }
    if(post&&path==='/v1/responses')return relay(user,b,res)
    check(false,'仅支持 Responses API',404)
  }
  check(kind==='app'&&post,'请先登录客户端',403)
  if(path==='/me')return json(res,summary(user))
  if(path==='/redeem'){throttle();const message=billing.redeem(user,b.code);return json(res,{...summary(user),message})}
  if(path==='/billing/checkout'){
    throttle()
    check(stripeReady(),'在线充值暂未开放，请使用积分兑换码。',503)
    let plan
    if(b.points!==undefined){
      const points=Number(b.points)
      check(Number.isSafeInteger(points)&&points>=custom.min&&points<=custom.max,`自定义积分须为 ${custom.min}–${custom.max} 的整数`)
      plan=customPlan(points)
    }else{
      plan=stripePlan(String(b.plan||''))
      check(plan,'请选择充值套餐')
      plan=plan.id
    }
    const session=await createCheckout(user,plan,publicOrigin||`http://localhost:${port}`)
    return json(res,{id:session.id,url:session.url})
  }
  if(path==='/billing/status'){
    const id=String(b.id||'')
    check(/^cs_[A-Za-z0-9_]+$/.test(id),'支付会话不正确')
    const paid=get('SELECT 1 FROM payments WHERE session=?',id)
    if(paid)return json(res,{paid:true,...summary(user),message:'支付成功，积分已到账。'})
    check(stripeReady(),'在线充值暂未开放，请使用积分兑换码。',503)
    const session=await retrieveCheckout(id)
    check(String(session.metadata?.user||'')===String(user),'支付会话不属于当前账号',403)
    if(session.payment_status!=='paid')return json(res,{paid:false,...summary(user)})
    const meta=session.metadata||{}
    let plan=stripePlan(meta.plan)||stripePlan(b.plan)
    if(meta.plan==='custom'){
      const points=Number(meta.points),days=Number(meta.days),cents=Number(meta.cents)
      check(Number.isSafeInteger(points)&&points>=custom.min&&points<=custom.max&&
        Number.isSafeInteger(days)&&days>0&&days<=3650&&
        Number.isSafeInteger(cents)&&cents===points*custom.rateCents,'支付套餐信息无法识别，请联系管理员。')
      plan={id:'custom',name:'自定义',days,points,cents}
    }
    check(plan,'支付套餐信息无法识别，请联系管理员。')
    const message=billing.credit(user,{plan:plan.name,days:plan.days,value:plan.points*UNIT,cents:plan.cents,
      order:{session:id,plan:plan.id,points:plan.points,days:plan.days,cents:plan.cents}})
    return json(res,{paid:true,...summary(user),message:message||'支付成功，积分已到账。'})
  }
  if(path==='/launch' || path==='/probe'){
    const info=billing.status(user)
    check(info.credit>0,'请先兑换积分额度',402)
    check(catalogues.resolve(info,b.model),'模型未配置或已更改，请刷新')
    if(path==='/launch')run("DELETE FROM sessions WHERE user=? AND kind='model'",user)
    return json(res,issue(user,'model',path==='/launch'?86400:90))
  }
  if(path==='/logout'){
    run("DELETE FROM sessions WHERE user=?",user)
    return json(res,{ok:true})
  }
  check(false,'不存在',404)
}
const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  route(req,res).catch(e=>{
    if(res.headersSent||res.destroyed)return res.end()
    json(res,{error:{message:e.status?e.message:'服务暂不可用，请检查上游连接和本机配置'}},e.status||502)
  })
})
server.listen(port,bind,()=>{
  run("UPDATE ledger SET kind='待核对' WHERE kind='预扣'")
  console.log('ChentoAI  '+(publicOrigin||'http://'+bind+':'+port))
})

