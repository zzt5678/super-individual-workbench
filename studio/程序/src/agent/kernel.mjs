// Platform-independent job controller. No workbench state, browser, provider or project-specific imports.
// A capability is registered by trusted code, never by a caller, a repository or a model.
import {DatabaseSync} from 'node:sqlite'
import {existsSync,mkdirSync,lstatSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'

const messages={
 invalid:'请选择支持的操作',unavailable:'当前系统暂不支持此功能',busy:'已有任务在执行，请稍后重试',cancelled:'已停止，未切换版本',
 missing:'组件不完整，可从本机安装包恢复',integrity:'文件校验未通过，已阻止启动',start:'服务启动失败',timeout:'服务响应超时',
 exited:'服务已退出，可尝试恢复',verify:'样例任务未得到预期结果',storage:'本机目录不可用或空间不足',
 input:'请检查所选文件与参数',format:'文件格式无法识别',limits:'文件过大或内容超出本机处理范围',
 encrypted:'文件已加密或禁止复制，请使用获授权的可读 PDF',scanned:'没有识别到文字层，扫描件需要先做 OCR',
 columns:'表格需要编号、负责人和截止日期三列，请检查表头和重复列',stopped:'服务尚未启用，请先启动',
 incompatible:'没有与当前程序兼容的可回退版本',empty:'没有可用文件',internal:'本次操作未完成，原数据已保留'
}
export function fault(code,status=409){
 if(!Object.hasOwn(messages,code))code='internal'
 return Object.assign(new Error(messages[code]),{agentCode:code,status,extra:{reason:code}})
}
export const safeError=e=>Object.hasOwn(messages,e?.agentCode)?fault(e.agentCode,e.status):fault('internal')
export const tag=()=>randomBytes(12).toString('hex')
export function directory(root,name){
 if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))throw fault('invalid')
 const p=join(root,name)
 if(!existsSync(p))mkdirSync(p,{mode:0o700})
 if(!lstatSync(p).isDirectory()||realpathSync.native(p)!==p)throw fault('storage')
 return p
}
const checkSignal=signal=>{if(signal.aborted)throw fault('cancelled')}
const choices=(code,current,attempt)=>{
 if(attempt>=2)return []
 if(['missing','integrity'].includes(code))return current?['replace']:[]
 if(!['timeout','start','exited','verify'].includes(code))return []
 if(attempt===1)return ['replace']
 return ['retry','replace']
}
const parse=s=>{try{return JSON.parse(s)}catch{return []}}
export function createKernel({root,adapters,now=Date.now}){
 const specs=new Map(adapters.map(a=>[a.id,a]))
 if(!specs.size||specs.size!==adapters.length||[...specs].some(([id,s])=>!/^[a-z][a-z0-9-]{0,47}$/.test(id)||typeof s.verify!=='function'||typeof s.open!=='function'))throw fault('invalid')
 const folder=directory(realpathSync.native(root),'agent-state')
 const dbPath=join(folder,'runs.sqlite')
 if(existsSync(dbPath)&&(!lstatSync(dbPath).isFile()||lstatSync(dbPath).nlink!==1))throw fault('storage')
 const db=new DatabaseSync(dbPath)
 db.exec("PRAGMA busy_timeout=2500; PRAGMA trusted_schema=OFF;"+
  "CREATE TABLE IF NOT EXISTS slots(name TEXT PRIMARY KEY,revision TEXT NOT NULL,previous TEXT,version TEXT,enabled INTEGER,verified INTEGER);"+
  "CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,name TEXT,version TEXT,action TEXT,at INTEGER,ended INTEGER,stage TEXT,cause TEXT,steps TEXT,rating INTEGER);"+
  "CREATE INDEX IF NOT EXISTS runs_by_name ON runs(name,at);"+
  "CREATE TABLE IF NOT EXISTS phrases(key TEXT PRIMARY KEY,label TEXT NOT NULL,name TEXT NOT NULL,at INTEGER NOT NULL);"+
  "CREATE TABLE IF NOT EXISTS fixes(name TEXT,version TEXT,os TEXT,problem TEXT,action TEXT,success INTEGER DEFAULT 0,fail INTEGER DEFAULT 0,PRIMARY KEY(name,version,os,problem,action));")
 const spec=id=>{const a=specs.get(id);if(!a)throw fault('invalid',400);return a}
 const slot=id=>db.prepare('SELECT * FROM slots WHERE name=?').get(id)
 const live=new Map(),running=new Map(),inUse=new Map()
 let closing=false,closeWait=null
 const os=process.platform+'-'+process.arch
 const fixes=a=>db.prepare('SELECT problem,action,success,fail FROM fixes WHERE name=? AND version=? AND os=? ORDER BY success-fail DESC,action').all(a.id,a.version,os)
 const record=(a,problem,action,ok)=>db.prepare('INSERT INTO fixes VALUES(?,?,?,?,?,?,?) ON CONFLICT(name,version,os,problem,action) DO UPDATE SET success=success+excluded.success,fail=fail+excluded.fail').run(a.id,a.version,os,problem,action,+ok,+!ok)
 const history=(id,n=8)=>db.prepare('SELECT * FROM runs WHERE name=? ORDER BY rowid DESC LIMIT ?').all(id,n).map(x=>({...x,steps:parse(x.steps)}))
 const last=(id,task)=>{const x=db.prepare("SELECT * FROM runs WHERE name=? AND "+(task?"action LIKE 'task.%'":"action NOT LIKE 'task.%'")+" ORDER BY rowid DESC LIMIT 1").get(id);return x?{...x,steps:parse(x.steps)}:null}
 const summary=()=>[...specs.values()].map(a=>{
  const s=slot(a.id),current=live.get(a.id),active=running.get(a.id)
  const ready=!!current?.alive()
  return {id:a.id,name:a.name,about:a.about,version:a.version,available:a.available!==false,enabled:!!s?.enabled,
   status:active?'running':ready?'ready':s?.enabled?'interrupted':s?'stopped':'new',
   installed:s?.version||'',verified:s?.verified||0,canRevert:!!s?.previous&&s.version===a.version,
   run:active?.job||last(a.id,false),lastWork:last(a.id,true),learning:fixes(a),source:a.source,dependency:a.dependency}
 })
 function saveJob(j){
  db.prepare('INSERT OR REPLACE INTO runs(id,name,version,action,at,ended,stage,cause,steps,rating) VALUES(?,?,?,?,?,?,?,?,?,?)').run(j.id,j.name,j.version,j.action,j.at,j.ended||0,j.stage,j.cause,JSON.stringify(j.steps),j.rating??null)
 }
 function transaction(fn){
  db.exec('BEGIN IMMEDIATE')
  try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}
 }
 function launch(id,{action='enable',advisor=null}={}){
  const a=spec(id)
  if(closing||running.has(id)||inUse.has(id))throw fault('busy')
  if(!['enable','repair','revert','restore','check'].includes(action))throw fault('invalid')
  if(a.available===false)throw fault('unavailable')
  const prev=slot(id)
  if(action==='revert'&&(!prev?.previous||prev.version!==a.version))throw fault('incompatible')
  const job={id:tag(),name:id,version:a.version,action,at:now(),stage:'running',cause:'',steps:[]}
  const abort=new AbortController(),signal=abort.signal
  const step=(key,detail='')=>{job.steps.push({key,detail,at:now()});saveJob(job)}
  const context={signal,root:folder,step}
  const wait=Promise.resolve().then(async()=>{
   let candidate=null,pending=null
   try{
    checkSignal(signal);step('inspect');await a.inspect?.(context)
    let ref=action==='revert'?prev.previous:!prev||prev.version!==a.version||action==='repair'?'':prev.revision
    for(let attempt=0;attempt<3;attempt++){
     checkSignal(signal)
     try{
      if(!ref){step('install');ref=await a.install(context)}
      checkSignal(signal);step('integrity');await a.check(ref,context)
      checkSignal(signal);step('start');candidate=await a.open(ref,context)
      checkSignal(signal);step('verify');const proof=await a.verify(candidate,context)
      if(proof!==true||!candidate.alive())throw fault('verify')
      checkSignal(signal);step('load');await a.hydrate?.(candidate,context)
      checkSignal(signal)
      if(!candidate.alive())throw fault('exited')
      const old=live.get(id),prior=ref===prev?.revision?prev.previous:(prev?.version===a.version?prev.revision:null)
      const ended=now()
      transaction(()=>{
       db.prepare('INSERT OR REPLACE INTO slots VALUES(?,?,?,?,?,?)').run(id,ref,prior||null,a.version,1,ended)
       if(pending)record(a,pending.code,pending.action,true)
       job.stage='done';job.ended=ended;step('verified')
      })
      live.set(id,candidate);candidate=null
      try{await old?.close()}catch{}
      try{await a.collect?.([ref,prior].filter(Boolean),context)}catch{}
      return job
     }catch(e){
      try{await candidate?.close()}catch{}candidate=null
      checkSignal(signal)
      if(pending){record(a,pending.code,pending.action,false);pending=null}
      const code=safeError(e).agentCode
      const allowed=action==='revert'?[]:choices(code,!!ref,attempt)
      if(!allowed.length)throw e
      step('fault',code)
      const known=fixes(a).find(x=>x.problem===code&&x.success>x.fail&&allowed.includes(x.action))
      let next=known?.action||allowed[0],origin=known?'history':'rules'
      if(advisor&&allowed.length>1){
       try{
        const answer=await advisor(Object.freeze({capability:id,system:process.platform,arch:process.arch,problem:code,options:[...allowed]}),signal)
        if(allowed.includes(answer)){next=answer;origin='model'}else step('model-fallback')
       }catch{if(!signal.aborted)step('model-fallback')}
      }
      checkSignal(signal);step(origin,next);pending={code,action:next}
      if(next==='replace')ref=''
     }
    }
    throw fault('verify')
   }catch(e){
    job.stage=signal.aborted?'cancelled':'failed';job.cause=signal.aborted?'cancelled':safeError(e).agentCode
    job.ended=now()
    step(live.get(id)?.alive()?'retained':'halted',job.cause)
    return job
   }finally{
    if(candidate)try{await candidate.close()}catch{}
    running.delete(id)
   }
  })
  running.set(id,{job,abort,wait})
  return {job,wait}
 }
 async function execute(id,operation,input){
  const a=spec(id),s=live.get(id)
  if(closing||running.has(id)||inUse.has(id))throw fault('busy')
  if(!s?.alive())throw fault('stopped')
  const logged=Array.isArray(a.record)&&a.record.includes(operation)
  const j=logged?{id:tag(),name:id,version:a.version,action:'task.'+operation,at:now(),steps:[],cause:''}:null
  let release
  inUse.set(id,new Promise(resolve=>{release=resolve}))
  try{
   const out=await a.execute(s,operation,input)
   if(j){j.stage='done';j.ended=now();saveJob(j)}
   return out
  }catch(e){
   const err=safeError(e)
   if(j){j.stage='failed';j.ended=now();j.cause=err.agentCode;saveJob(j)}
   throw err
  }finally{inUse.delete(id);release()}
 }
 function cancel(id){
  const x=running.get(id)
  if(!x||x.job.stage!=='running')throw fault('invalid')
  x.abort.abort()
 }
 async function stop(id){
  spec(id)
  if(closing||inUse.has(id)||running.has(id))throw fault('busy')
  db.prepare('UPDATE slots SET enabled=0 WHERE name=?').run(id)
  const s=live.get(id);live.delete(id);await s?.close()
 }
 function rate(id,value){
  if(![1,-1].includes(value)||typeof id!=='string')throw fault('invalid')
  if(!db.prepare("UPDATE runs SET rating=? WHERE id=? AND stage IN ('done','failed')").run(value,id).changes)throw fault('invalid')
 }
 // Local, explicit aliases only. A phrase selects the tool; it never starts work on its own.
 const phraseKey=text=>typeof text==='string'?text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' '):''
 const phrases=()=>db.prepare('SELECT name,label FROM phrases ORDER BY at DESC').all().filter(x=>specs.has(x.name))
 const recognize=text=>{const id=db.prepare('SELECT name FROM phrases WHERE key=?').get(phraseKey(text))?.name;return specs.has(id)?id:''}
 function teach(id,label){
  spec(id)
  const key=phraseKey(label)
  if(key.length<2||key.length>40||label.length>60||/[\p{Cc}\p{Cf}<>\\/]/u.test(label))throw fault('input')
  const other=recognize(label)
  if(other&&other!==id)throw fault('busy')
  if(!other&&phrases().length>=40)throw fault('limits')
  if(!live.get(id)?.alive()||!slot(id)?.verified)throw fault('stopped')
  db.prepare('INSERT OR REPLACE INTO phrases VALUES(?,?,?,?)').run(key,label.trim(),id,now())
 }
 function forget(id,label){
  spec(id)
  if(!db.prepare('DELETE FROM phrases WHERE key=? AND name=?').run(phraseKey(label),id).changes)throw fault('invalid')
 }
 function report(){
  return [...specs.values()].map(a=>({id:a.id,version:a.version,environment:os,
   results:db.prepare("SELECT action,stage,cause,COUNT(*) n,SUM(rating=1) positive,SUM(rating=-1) negative FROM runs WHERE name=? AND version=? AND stage!='running' GROUP BY action,stage,cause").all(a.id,a.version),
   fixes:fixes(a)}))
 }
 async function restore(){
  for(const a of specs.values()){
   if(closing)return
   if(a.available!==false&&slot(a.id)?.enabled&&!running.has(a.id)&&!live.get(a.id)?.alive()){
    await launch(a.id,{action:'restore'}).wait
   }
  }
 }
 function close(){
  if(closeWait)return closeWait
  closing=true
  closeWait=(async()=>{
   for(const x of running.values())x.abort.abort()
   await Promise.allSettled([...running.values()].map(x=>x.wait))
   await Promise.allSettled([...inUse.values()])
   await Promise.allSettled([...live.values()].map(x=>x.close()))
   live.clear()
   for(const a of specs.values())try{await a.close?.()}catch{}
   db.close()
  })()
  return closeWait
 }
 return {summary,launch,execute,cancel,stop,rate,report,restore,close,history,teach,recognize,forget,phrases}
}
