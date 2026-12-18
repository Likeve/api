import {plans,UNIT,defaultRates,reserve} from './pricing.mjs'
import {randomBytes} from 'node:crypto'

export function wallet({db,get,all,run,now,tx,check,hash,setting,save},catalogues){
  if(!setting('walletV3'))tx(()=>{
    db.exec(`
      CREATE TABLE periods(
        id INTEGER PRIMARY KEY,user INTEGER NOT NULL, plan TEXT NOT NULL,days INTEGER NOT NULL,
        total INTEGER NOT NULL,leftover INTEGER NOT NULL,starts INTEGER,ends INTEGER,
        cents INTEGER,batch TEXT,channel TEXT
      );
      CREATE INDEX period_user ON periods(user,id);
      ALTER TABLE codes ADD COLUMN plan TEXT;
      ALTER TABLE codes ADD COLUMN days INTEGER;
      ALTER TABLE codes ADD COLUMN cents INTEGER;
      ALTER TABLE codes ADD COLUMN batch TEXT;
      ALTER TABLE codes ADD COLUMN channel TEXT;
      ALTER TABLE ledger ADD COLUMN period INTEGER;
      ALTER TABLE ledger ADD COLUMN label TEXT;
      ALTER TABLE ledger ADD COLUMN details TEXT;
      ALTER TABLE ledger ADD COLUMN usd REAL;
      ALTER TABLE ledger ADD COLUMN cost REAL;
      ALTER TABLE ledger ADD COLUMN revenue REAL;
      ALTER TABLE ledger ADD COLUMN upstreamId TEXT;
      CREATE INDEX period_ledger ON ledger(period,kind);
      INSERT INTO periods(user,plan,days,total,leftover,starts)
        SELECT id,'历史额度',0,credit,credit,0 FROM users WHERE credit>0 OR EXISTS
          (SELECT 1 FROM ledger WHERE user=users.id AND kind IN ('预扣','待核对'));
      UPDATE ledger SET period=(SELECT id FROM periods WHERE periods.user=ledger.user)
        WHERE kind IN ('预扣','待核对');
      UPDATE periods SET total=total+COALESCE((SELECT SUM(held) FROM ledger WHERE period=periods.id),0);
      UPDATE users SET credit=0;
    `)
    save('walletV3','1')
  })
  // Codes and periods already share a batch. Pre-upgrade batches have no scope.
  db.exec('CREATE TABLE IF NOT EXISTS code_scopes(batch TEXT PRIMARY KEY, scope TEXT NOT NULL)')
  if(!all('PRAGMA table_info(codes)').some(c=>c.name==='period')){
    tx(()=>db.exec('ALTER TABLE codes ADD COLUMN period INTEGER'))
  }
  if(!all('PRAGMA table_info(codes)').some(c=>c.name==='code')){
    tx(()=>db.exec('ALTER TABLE codes ADD COLUMN code TEXT'))
  }
  if(!all('PRAGMA table_info(users)').some(c=>c.name==='pwplain')){
    tx(()=>db.exec('ALTER TABLE users ADD COLUMN pwplain TEXT'))
  }
  const scopeFor=batch=>batch?JSON.parse(get('SELECT scope FROM code_scopes WHERE batch=?',batch)?.scope??'null'):null
  const rates=()=>JSON.parse(setting('rates')||'null')??defaultRates
  function saveRates(b){
    check(Number.isFinite(b.fx)&&b.fx>0&&b.fx<=100,'请检查汇率')
    check(Number.isSafeInteger(b.points)&&b.points>=1&&b.points<=100000,'每美元积分应为 1–100000 的整数')
    check(Number.isSafeInteger(b.daily)&&b.daily>=0&&b.daily<=1000000,'每日上限应为 0–1000000 的整数')
    save('rates',JSON.stringify({fx:b.fx,points:b.points,daily:b.daily}))
    return {ok:true}
  }
  function issueCodes(b){
    const custom=b.plan==='custom'
    const p=plans.find(p=>p.id===b.plan)
    check((p||custom)&&Number.isInteger(b.count)&&b.count>=1&&b.count<=50,'请选择套餐和 1–50 张积分兑换码')
    if(custom)check(Number.isSafeInteger(b.points)&&b.points>=1&&b.points<=1000000,'自定义积分应为 1–1000000 的整数')
    const points=custom?b.points:p.points
    const name=custom?'自定义':p.name
    const days=custom?30:p.days
    const channel=b.channel?.trim()||'自营'
    const cents=b.cents??p?.cents
    check(channel.length<=40&&Number.isSafeInteger(cents)&&cents>=0&&cents<=1000000,'请核对渠道和结算价格')
    const batch=randomBytes(6).toString('hex')
    const scope=catalogues.codeScope(name,b)
    return tx(()=>{
      run('INSERT INTO code_scopes(batch,scope) VALUES(?,?)',batch,JSON.stringify(scope))
      const codes=Array.from({length:b.count},()=>{
        const code='RK-'+randomBytes(12).toString('hex').toUpperCase().match(/.{4}/g).join('-')
        run('INSERT INTO codes(hash,code,tail,value,created,plan,days,cents,batch,channel) VALUES(?,?,?,?,?,?,?,?,?,?)',
            hash(code),code,code.slice(-4),points*UNIT,now(),name,days,cents,batch,channel)
        return code
      })
      return {batch,codes}
    })
  }
  // Don't roll over a period just because all its credits are temporarily held.
  function current(user){
    const time=now()
    const active=get(`SELECT * FROM periods p WHERE user=? AND starts IS NOT NULL AND (ends IS NULL OR ends>?)
      AND (leftover>0 OR EXISTS(SELECT 1 FROM ledger WHERE period=p.id AND kind IN ('预扣','待核对')))
      ORDER BY days=0,id LIMIT 1`,user,time)
    if(active?.days)return active
    const queue=all('SELECT * FROM periods WHERE user=? AND starts IS NULL ORDER BY id',user)
    if(queue.length){
      const last=get('SELECT ends FROM periods WHERE user=? AND ends IS NOT NULL ORDER BY id DESC LIMIT 1',user)
      let start=last&&last.ends<=time?last.ends:time
      for(const p of queue){
        p.starts=start;p.ends=start+p.days*86400
        run('UPDATE periods SET starts=?,ends=? WHERE id=?',p.starts,p.ends,p.id)
        if(p.ends>time)return p
        start=p.ends
      }
    }
    return active
  }
  function redeem(user,code){
    return tx(()=>{
      const k=hash(String(code).trim().toUpperCase())
      const c=get('SELECT * FROM codes WHERE hash=? AND user IS NULL',k)
      check(c,'积分兑换码无效或已兑换')
      const scope=scopeFor(c.batch)
      check(!scope||catalogues.canUse({plan:c.plan,scope}),'该套餐的模型暂不可用，积分兑换码未核销，请稍后再试或联系卖家')
      const plan=c.plan||'历史额度'
      const g=grant(user,{plan,days:c.days||0,value:c.value,cents:c.cents||0,batch:c.batch,channel:c.channel,kind:'兑换'})
      run('UPDATE codes SET user=?,used=?,period=? WHERE hash=?',user,now(),g.id,k)
      if(g.merged)return '兑换成功，'+c.value/UNIT+' 积分已累加到当前套餐，有效期延长 '+c.days+' 天。'
      return g.queued?'续订成功，本期用完或到期后自动生效。':c.plan?'已开通'+plan+'，有效期 '+c.days+' 天。':'历史额度已到账，限时套餐优先使用。'
    })
  }
  // Add a top-up to the user's current period when it still has unused points,
  // so recharges accumulate immediately and extend the expiry. Otherwise fall
  // back to starting now or queueing behind the current plan.
  function grant(user,{plan,days,value,cents=0,batch=null,channel=null,kind}){
    const previous=current(user)
    if(days>0 && previous?.days>0 && previous.ends>now() && previous.leftover>0){
      const rank=name=>{if(name==='自定义')return 1;const i=plans.findIndex(p=>p.name===name);return i<0?plans.length:i}
      const upgrade=rank(plan)>rank(previous.plan)
      const keep=upgrade?plan:previous.plan
      run(`UPDATE periods SET total=total+?,leftover=leftover+?,ends=?,cents=?,plan=?,batch=?,channel=? WHERE id=?`,
        value,value,previous.ends+days*86400,(previous.cents??0)+cents,keep,upgrade?batch:previous.batch,
        upgrade?(channel??previous.channel):previous.channel,previous.id)
      run('INSERT INTO ledger(user,ts,kind,delta,period) VALUES(?,?,?,?,?)',user,now(),keep+' · '+kind,value,previous.id)
      return {id:previous.id,merged:true,queued:false}
    }
    const queued=!!(days && previous?.days)
    const start=queued?null:now()
    const end=start&&days?start+days*86400:null
    const id=run(`INSERT INTO periods(user,plan,days,total,leftover,starts,ends,cents,batch,channel)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,user,plan,days||0,value,value,start,end,cents,batch,channel).lastInsertRowid
    run('INSERT INTO ledger(user,ts,kind,delta,period) VALUES(?,?,?,?,?)',user,now(),plan+(queued?' · 已排队':' · '+kind),value,id)
    return {id,merged:false,queued}
  }
  // Grant a paid period (e.g. Stripe Checkout). When `order` is provided the
  // payment row is inserted in the same transaction, so a session can only
  // ever be credited once even if two polls race. Returns null if already used.
  function credit(user,{plan,days,value,cents=0,batch='stripe',channel='Stripe',order=null}){
    return tx(()=>{
      if(order){
        if(get('SELECT 1 FROM payments WHERE session=?',order.session))return null
        run('INSERT INTO payments(session,user,plan,points,days,cents,created) VALUES(?,?,?,?,?,?,?)',
          order.session,user,order.plan,order.points,order.days,order.cents,now())
      }
      const g=grant(user,{plan,days,value,cents,batch,channel,kind:'充值'})
      if(g.merged)return '支付成功，'+value/UNIT+' 积分已累加到当前套餐，有效期延长 '+days+' 天。'
      return g.queued?'支付成功，积分额度已排队，本期用完或到期后自动生效。':'支付成功，已充值'+plan+'，积分已到账。'
    })
  }
  function status(user){
    const p=current(user)
    const recent=p||get('SELECT * FROM periods WHERE user=? AND starts IS NOT NULL ORDER BY id DESC LIMIT 1',user)
    const other=get('SELECT count(*) queued,coalesce(sum(total),0) upcoming FROM periods WHERE user=? AND starts IS NULL',user)
    const legacy=get('SELECT coalesce(sum(leftover),0) legacy FROM periods WHERE user=? AND days=0 AND id<>?',user,p?.id||0)
    const held=get("SELECT coalesce(sum(held),0) held FROM ledger WHERE user=? AND kind IN ('预扣','待核对')",user)
    return {credit:p?.leftover||0,total:recent?.total||0,plan:recent?.plan||'',ends:recent?.ends||0,
      scope:scopeFor(recent?.batch),...other,...legacy,...held}
  }
  const today=()=>Math.floor((now()+8*3600)/86400)*86400-8*3600
  function hold(user,c,r,publicName,bytes,maxTokens){
    return tx(()=>{
      const p=current(user)
      check(p?.leftover>0,'套餐已到期、额度用完或正在结算，请查看工作台',402)
      check(!c.premium||p.plan!=='体验版','体验版不支持该模型',403)
      const scope=scopeFor(p.batch)
      check(!scope||scope.models.some(m=>m.model===catalogues.exposed(c).model),'当前套餐不含该模型，请刷新后重试',403)
      let available=p.leftover
      if(r.daily){
        const spent=get('SELECT coalesce(-sum(delta),0) n FROM ledger WHERE user=? AND ts>=? AND delta<0',user,today()).n
        available=Math.min(available,r.daily*UNIT-spent)
      }
      const quote=reserve(c,r,bytes,maxTokens,available)
      check(quote,available<p.leftover?'本次请求超出每日限额':'剩余积分不足以处理当前对话，请缩短对话或兑换积分',402)
      const id=run(`INSERT INTO ledger(user,ts,kind,delta,model,held,period,label) VALUES(?,?,'预扣',?,?,?,?,?)`,
        user,now(),-quote.hold,c.model,quote.hold,p.id,publicName).lastInsertRowid
      run('UPDATE periods SET leftover=leftover-? WHERE id=?',quote.hold,p.id)
      return {id,limit:quote.limit}
    })
  }
  function settle(id,{charge,usd=null,counts=null,fx=0,kind='消费',upstreamId=null}){
    check(Number.isSafeInteger(charge)&&charge>=0,'账单金额超出范围')
    const row=get("SELECT * FROM ledger WHERE id=? AND kind IN ('预扣','待核对')",id)
    check(row,'该笔已处理')
    const p=get('SELECT * FROM periods WHERE id=?',row.period)
    if(charge>row.held+p.leftover){charge=row.held+p.leftover;kind='超额'}
    const left=p.leftover+row.held-charge
    const revenue=p.cents===null?null:p.cents/100*charge/p.total
    run('UPDATE periods SET leftover=? WHERE id=?',left,p.id)
    run(`UPDATE ledger SET kind=?,delta=?,input=?,output=?,details=?,usd=?,cost=?,revenue=?,upstreamId=? WHERE id=?`,
      kind,-charge,counts?.input??null,counts?.output??null,counts?JSON.stringify(counts):null,
      usd,usd===null?null:usd*fx,revenue,upstreamId,id)
    if(!left && p.ends && p.ends>now() && !get("SELECT 1 FROM ledger WHERE period=? AND kind IN ('预扣','待核对')",p.id)){
      run('UPDATE periods SET ends=? WHERE id=?',now(),p.id)
      current(row.user)
    }
  }
  function reconcile(b){
    return tx(()=>{
      const row=get("SELECT * FROM ledger WHERE id=? AND kind='待核对'",b.id)
      check(row,'该笔已处理或正在请求中')
      check(Number.isSafeInteger(b.charge)&&b.charge>=0 && b.charge<=row.held,'请输入预扣以内的实际积分')
      check(Number.isFinite(b.usd)&&b.usd>=0&&b.usd<=100000,'请填写核对后的美元成本')
      settle(row.id,{charge:b.charge,usd:b.usd,fx:rates().fx,kind:'人工结算'})
      return {ok:true}
    })
  }
  function warehouse(){
    const codes=all(`SELECT c.tail,c.code,c.plan,c.days,c.value,c.created,c.used,c.batch,c.channel,c.user,c.period,u.name
      FROM codes c LEFT JOIN users u ON u.id=c.user ORDER BY c.rowid DESC`)
    const periods=all('SELECT id,user,batch,leftover,total,starts,ends FROM periods')
    const byId=new Map(periods.map(p=>[p.id,p]))
    const byKey=new Map()
    for(const p of periods)if(p.batch){
      const key=p.user+'|'+p.batch
      if(!byKey.has(key))byKey.set(key,[])
      byKey.get(key).push(p)
    }
    const claimed=new Set(),time=now()
    return codes.map(c=>{
      let p=c.period?byId.get(c.period):null
      if(!p&&c.user!==null&&c.batch)p=(byKey.get(c.user+'|'+c.batch)||[]).find(x=>!claimed.has(x.id))||null
      if(p)claimed.add(p.id)
      const status=c.user===null?'unused':!p?'active':p.leftover<=0?'empty':p.ends&&p.ends<=time?'expired':'active'
      return {tail:c.tail,code:c.code||null,plan:c.plan||'历史额度',days:c.days,value:c.value,created:c.created,used:c.used,
        batch:c.batch,channel:c.channel,user:c.user,name:c.user===null?null:c.name??'已删除账号',status,
        remaining:p?.leftover??null,total:p?.total??c.value,starts:p?.starts??null,ends:p?.ends??null}
    })
  }
  function report(){
    const users=all('SELECT id,name,blocked,pwplain FROM users ORDER BY id DESC').map(u=>({...u,pwplain:u.pwplain??null,...status(u.id)}))
    const stats=`count(*) calls,coalesce(sum(-delta),0) spent,coalesce(sum(usd),0) usd,
      coalesce(sum(cost),0) cost,coalesce(sum(revenue),0) earned,
      coalesce(sum(revenue-cost),0) profit,count(*)-count(revenue-cost) unknown`
    const from=" FROM ledger WHERE kind IN ('消费','超额','人工结算')"
    const metrics=get('SELECT '+stats+from)
    const pending=all("SELECT name,l.* FROM ledger l JOIN users ON users.id=l.user WHERE kind='待核对' ORDER BY l.id DESC")
    return {plans,rates:rates(),users,metrics,pending,
      byModel:all('SELECT label,model,'+stats+from+' GROUP BY label,model ORDER BY spent DESC'),
      byUser:all('SELECT user,'+stats+from+' GROUP BY user'),
      batches:all(`SELECT batch,channel,plan,count(*) issued,count(used) redeemed,sum(CASE WHEN used IS NOT NULL THEN cents ELSE 0 END) net
        FROM codes WHERE batch IS NOT NULL GROUP BY batch ORDER BY max(created) DESC`).map(b=>({...b,scope:scopeFor(b.batch)})),
      codes:all('SELECT tail,plan,value,created,used,name,batch FROM codes LEFT JOIN users ON user=users.id ORDER BY codes.rowid DESC LIMIT 100'),
      warehouse:warehouse(),
      history:all('SELECT name,l.* FROM ledger l JOIN users ON users.id=l.user ORDER BY l.id DESC LIMIT 100')}
  }
  return {rates,saveRates,issueCodes,current,redeem,credit,status,hold,settle,reconcile,report}
}

