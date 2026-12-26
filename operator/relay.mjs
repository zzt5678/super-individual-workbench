// Operator host only. This is deliberately not a general model API.
import {createHash,createPublicKey,randomBytes,verify} from 'node:crypto'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {repairPrompt,deployPrompt,DEPLOY_TTL,validDeployment,ACTIONS,TOOLS,PROFILES,GROUPS,kinds,exact,validFacts,validAdvice,payloadBytes,suggestions} from '../studio/程序/src/managed-policy.mjs'

const DAY=86400000
const hash=text=>createHash('sha256').update(text).digest('hex')
const problem=(status,code)=>Object.assign(Error(code),{status,code})
const assert=(ok,status,code)=>{if(!ok)throw problem(status,code)}
const cap=(n,max)=>Number.isInteger(n)&&n>0&&n<=max
const windowOf=ms=>new Date(ms).toISOString().slice(0,10)
export function ledger(path){
 const db=new DatabaseSync(path)
 db.exec(`PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS cards(
 id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, expires INTEGER NOT NULL,
 budget INTEGER NOT NULL, device TEXT, disabled INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS jobs(
 id TEXT NOT NULL, period TEXT NOT NULL, at INTEGER NOT NULL, fingerprint TEXT NOT NULL,
 state TEXT NOT NULL, result TEXT, PRIMARY KEY(id,period));
 CREATE INDEX IF NOT EXISTS job_time ON jobs(at);
 CREATE TABLE IF NOT EXISTS deploy_steps(
 id TEXT NOT NULL, step INTEGER NOT NULL, at INTEGER NOT NULL, binding TEXT NOT NULL,
 fingerprint TEXT NOT NULL, state TEXT NOT NULL, route TEXT, PRIMARY KEY(id,step));
 CREATE INDEX IF NOT EXISTS deploy_time ON deploy_steps(at);
 CREATE TABLE IF NOT EXISTS used_nonces(id TEXT, nonce TEXT, at INTEGER, PRIMARY KEY(id,nonce));
 CREATE INDEX IF NOT EXISTS nonce_time ON used_nonces(at);`)
 return db
}
export function issue(db,kind,{days=kind==='setup'?7:30,budget=kind==='setup'?1:days,now=Date.now()}={}){
 assert(kinds.includes(kind)&&cap(days,366)&&cap(budget,days)&&(kind!=='setup'||budget===1),400,'terms')
 const id=randomBytes(12).toString('hex')
 const code='WB1-'+(kind==='setup'?'S':'D')+'-'+id+'-'+randomBytes(24).toString('base64url')
 const expires=now+days*DAY
 db.prepare('INSERT INTO cards(id,digest,kind,expires,budget) VALUES (?,?,?,?,?)').run(id,hash(code),kind,expires,budget)
 return {id,kind,code,expires,budget}
}
export function inventory(db){
 return db.prepare(`SELECT id,kind,expires,budget,device IS NOT NULL AS activated,disabled,
 (SELECT COUNT(*) FROM jobs WHERE jobs.id=cards.id) AS used FROM cards ORDER BY rowid DESC`).all()
}
export function revoke(db,id){
 return db.prepare('UPDATE cards SET disabled=1 WHERE id=?').run(id).changes===1
}
export function promptFor(kind,facts){
 assert(validFacts(kind,facts),400,'input')
 if(kind==='deploy'||kind==='repair'){
  return {model:'deepseek-flash',thinking:{type:'disabled'},response_format:{type:'json_object'},max_tokens:64,temperature:0,stream:false,messages:kind==='deploy'?deployPrompt(facts):repairPrompt(facts)}
 }
 const instruction=kind==='setup'
  ?'你是本机部署规划员。根据系统、用途和工具检测，用下面审核过的开源项目说明选择适合的配置。只返回 JSON 对象 {"actions":["folders",...],"tools":[...]}。actions 以 folders 开头，只能从给定操作中选择，不重复。tools 是建议补齐的缺失工具 ID，已检测到的不要列。禁止输出命令、链接、解释或其他字段。'
  :'你是设计所的排程助手。根据各类积压数量和紧急程度优先处理阻塞和等验收的事项。只输出 JSON 对象 {"order":[...]}，把所有非零分组的英文 ID 各列一次，按优先级排序，不含其他字段。'
 const context=kind==='setup'?{references:TOOLS,profiles:PROFILES,actions:ACTIONS,baseline:suggestions(facts)}:{groups:GROUPS}
 return {model:'deepseek-flash',thinking:{type:'disabled'},response_format:{type:'json_object'},max_tokens:320,temperature:0,stream:false,messages:[
  {role:'system',content:instruction+'\n'+JSON.stringify(context)},
  {role:'user',content:JSON.stringify(facts)}
 ]}
}
export async function deepseek(secret,kind,facts,{fetcher=fetch,signal}={}){
 if(!secret)throw Error('missing operator key')
 const response=await fetcher('https://api.deepseek.com/chat/completions',{method:'POST',redirect:'error',
  headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(promptFor(kind,facts)),
  signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)})
 if(!response.ok){await response.body?.cancel();throw Error('provider')}
 const chunks=[];let len=0
 for await(const part of response.body){if((len+=part.length)>65536)throw Error('size');chunks.push(part)}
 const c=JSON.parse(Buffer.concat(chunks).toString()).choices?.[0]
 if(c?.finish_reason!=='stop'||typeof c.message?.content!=='string')throw Error('incomplete')
 const parsed=JSON.parse(c.message.content)
 assert(validAdvice(kind,facts,parsed),502,'format')
 return parsed
}
function proof(v,now){
 assert(exact(v,['op','id','publicKey','time','nonce','body','signature'])&&['activate','status','run','deploy','repair'].includes(v.op),400,'input')
 const match=(s,re)=>typeof s==='string'&&re.test(s)
 assert(match(v.id,/^[a-f0-9]{24}$/)&&match(v.publicKey,/^[a-zA-Z0-9_-]{59}$/)&&match(v.signature,/^[a-zA-Z0-9_-]{86}$/)&&match(v.nonce,/^[a-zA-Z0-9_-]{24}$/),400,'input')
 assert(Number.isSafeInteger(v.time)&&Math.abs(now-v.time)<=120000,400,'clock')
 let ok=false
 try{
  const key=createPublicKey({type:'spki',format:'der',key:Buffer.from(v.publicKey,'base64url')})
  ok=key.asymmetricKeyType==='ed25519'&&key.export({type:'spki',format:'der'}).toString('base64url')===v.publicKey&&verify(null,payloadBytes(v),key,Buffer.from(v.signature,'base64url'))
 }catch{}
 assert(ok,403,'denied')
}
function transaction(db,fn){
 db.exec('BEGIN IMMEDIATE')
 try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}
}
// Charge the allowance BEFORE a provider call. An uncertain timeout never retries automatically.
// The database stores only the device public key, operation metadata, a request digest and enumerated results.
export function createRelay({db,provider,now=Date.now,dailyCap=50,perMinute=6,concurrency=2,requestCap=120,ready=()=>true}){
 if(!db||typeof provider!=='function'||![dailyCap,perMinute,concurrency,requestCap].every(x=>cap(x,100000)))throw Error('invalid service settings')
 const card=db.prepare('SELECT * FROM cards WHERE id=?')
 const usage=db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE id=?')
 const jobs=db.prepare('SELECT * FROM jobs WHERE id=? AND period=?')
 const active=new Map()
 const steps=db.prepare('SELECT * FROM deploy_steps WHERE id=? ORDER BY step')
 const countCalls=db.prepare('SELECT (SELECT COUNT(*) FROM jobs WHERE at>=?) + (SELECT COUNT(*) FROM deploy_steps WHERE step>0 AND at>=?) AS n')
 function allowance(at){
  assert(ready(),503,'offline')
  assert(active.size<concurrency,429,'busy')
  const start=Date.parse(windowOf(at)+'T00:00:00Z')
  const since=ms=>countCalls.get(ms,ms).n
  assert(since(start)<dailyCap&&since(at-60000)<perMinute,429,'limit')
 }
 function authorizeDeployment(c,v,info,job,at){
  assert(c.kind==='setup'&&validDeployment(v.body),400,'input')
  const {task,round,facts}=v.body
  const binding=hash(JSON.stringify([task,facts.os,facts.arch,facts.source,facts.tools,facts.available,facts.guide]))
  const fingerprint=hash(JSON.stringify(v.body)),rows=steps.all(c.id)
  if(job){
   assert(rows.length&&rows[0].binding===binding&&at-job.at<DEPLOY_TTL,409,'used')
   if(rows[round]){
    const old=rows[round]
    assert(old.state==='ok'&&old.fingerprint===fingerprint,409,old.state==='pending'&&job.state==='pending'?'pending':'used')
    return {reply:{...info,state:'ok',advice:{route:old.route}}}
   }
   assert(job.state==='ok'&&round===rows.length&&rows.every((r,i)=>r.route!=='stop'&&r.route===facts.tried[i]),409,'used')
  }else assert(round===0&&info.remaining>0,409,'used')
  allowance(at)
  if(!job)db.prepare("INSERT INTO jobs VALUES(?,'once',?,?,'pending',NULL)").run(c.id,at,fingerprint)
  else db.prepare("UPDATE jobs SET state='pending' WHERE id=? AND period='once'").run(c.id)
  db.prepare("INSERT INTO deploy_steps VALUES(?,?,?,?,?,'pending',NULL)").run(c.id,round,at,binding,fingerprint)
  return {info:{...info,remaining:0},round}
 }
 function auth(v,at){
  const c=card.get(v.id)
  assert(c&&!c.disabled&&c.expires>at,403,'denied')
  if(v.op==='activate'){
   assert(exact(v.body,['code'])&&typeof v.body.code==='string'&&hash(v.body.code)===c.digest,403,'denied')
   if(!c.device){db.prepare('UPDATE cards SET device=? WHERE id=?').run(v.publicKey,c.id);c.device=v.publicKey}
  }
  assert(c.device===v.publicKey,403,'denied')
  db.prepare('DELETE FROM used_nonces WHERE at<?').run(at-250000)
  assert(db.prepare('INSERT OR IGNORE INTO used_nonces VALUES(?,?,?)').run(c.id,v.nonce,at).changes===1,409,'replay')
  const period=c.kind==='setup'?'once':windowOf(at)
  const job=jobs.get(c.id,period)
  if(job?.state==='pending'&&at-(steps.all(c.id).at(-1)?.at||job.at)>90000&&!active.has(c.id+':'+period)){
   db.prepare("UPDATE jobs SET state='failed' WHERE id=? AND period=? AND state='pending'").run(c.id,period)
   job.state='failed'
  }
  const info={id:c.id,kind:c.kind,deploy:1,repair:1,expires:c.expires,remaining:c.budget-usage.get(c.id).n,period,state:job?.state||'ready'}
  if(v.op==='deploy')return authorizeDeployment(c,v,info,job,at)
  const reply=job?.state==='ok'&&job.result?{...info,advice:JSON.parse(job.result)}:info
  if(v.op!=='run'&&v.op!=='repair')return {reply}
  if(v.op==='repair')assert(c.kind==='setup',403,'denied')
  assert(validFacts(v.op==='repair'?'repair':c.kind,v.body),400,'input')
  const fingerprint=hash(JSON.stringify(v.body))
  if(job){
   assert(job.state==='ok'&&job.fingerprint===fingerprint,409,job.state==='pending'?'pending':'used')
   return {reply}
  }
  assert(info.remaining>0,403,'exhausted')
  allowance(at)
  db.prepare("INSERT INTO jobs VALUES(?,?,?,?,'pending',NULL)").run(c.id,period,at,fingerprint)
  return {info}
 }
 async function handle(v){
  const at=now()
  proof(v,at)
  if(v.op==='status')assert(exact(v.body,[]),400,'input')
  const {info,reply,round}=transaction(db,()=>auth(v,at))
  if(reply)return reply
  const {id,kind,period}=info
  const key=id+':'+period,ctrl=new AbortController()
  active.set(key,ctrl)
  try{
   const task=v.op==='repair'?'repair':round===undefined?kind:'deploy',facts=task==='deploy'?v.body.facts:v.body
   const result=await provider(task,facts,ctrl.signal)
   if(!validAdvice(task,facts,result))throw Error('format')
   const c=card.get(id)
   assert(c&&!c.disabled&&c.expires>now(),403,'denied')
   transaction(db,()=>{
    if(task==='deploy')db.prepare("UPDATE deploy_steps SET state='ok',route=? WHERE id=? AND step=?").run(result.route,id,round)
    db.prepare("UPDATE jobs SET state='ok',result=? WHERE id=? AND period=?").run(task==='deploy'?null:JSON.stringify(result),id,period)
   })
   return {...info,state:'ok',remaining:task==='deploy'?0:info.remaining-1,advice:result}
  }catch(e){
   if(round!==undefined)db.prepare("UPDATE deploy_steps SET state='failed' WHERE id=? AND step=?").run(id,round)
   db.prepare("UPDATE jobs SET state='failed' WHERE id=? AND period=?").run(id,period)
   throw problem(e.code==='denied'?403:502,e.code==='denied'?'denied':'upstream')
  }finally{active.delete(key)}
 }
 let window=-1,requests=0
 const server=createServer({maxHeaderSize:8192,requestTimeout:12000,headersTimeout:8000},async(req,res)=>{
  const send=(status,v)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(v))}
  try{
   if(req.method==='GET'&&req.url==='/health'&&req.socket.remoteAddress==='127.0.0.1')return send(200,{service:'studio-assist',configured:ready()})
   const w=Math.floor(now()/60000)
   if(window!==w){window=w;requests=0}
   assert(++requests<=requestCap,429,'busy')
   assert(req.method==='POST'&&req.url==='/v1/assist'&&!req.headers.origin,404,'route')
   assert(/^application\/json(?:;|$)/i.test(req.headers['content-type']||''),415,'input')
   let len=0;const data=[]
   for await(const chunk of req){assert((len+=chunk.length)<=4096,413,'size');data.push(chunk)}
   let v
   try{v=JSON.parse(Buffer.concat(data).toString())}catch{throw problem(400,'input')}
   send(200,await handle(v))
  }catch(e){send(e.status||500,{code:e.status?e.code:'internal'})}
 })
 server.on('close',()=>{for(const ctrl of active.values())ctrl.abort()})
 return {server,handle}
}
