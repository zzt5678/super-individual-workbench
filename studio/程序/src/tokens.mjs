// Access tokens for outside assistants (Claude Code, Claude desktop, Codex …) and their call audit.
// A token is shown once when created; only its SHA-256 hash is stored. Scopes: 'read' (look only)
// 'propose' (look and put proposals into 待确认) or 'process' (可以替我整理: also take jobs from 待处理, which means reading
// imported chat text), 'direct' (可以直接办事: the built-in assistant's own tools, with receipts the boss can take back;
// big or hard-to-undo steps still wait for the boss's click); any of them may add 'vision' (可看图: fetch reply and asset pictures) and 'files' (可取文件: fetch asset
// files such as models and drawings). Tokens never get 'business' or 'admin', so they
// cannot reach /api/v1/change, settings or ops routes. Audit rows live in their own table, never in
// the business snapshot.
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {ensure} from './domain.mjs'
export const TOKEN_PREFIX='swt_'
export const TOKEN_SCOPES={read:['read'],propose:['read','propose'],process:['read','propose','process'],direct:['read','propose','process','direct']}
export const LIMITS={perMinute:60,perDay:5000,tokens:20,auditDays:90,auditRows:20000}
const hash=v=>createHash('sha256').update(String(v)).digest('hex')
export const tables=[
 {name:'gateway_tokens',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS gateway_tokens(id TEXT PRIMARY KEY,hash TEXT NOT NULL UNIQUE,name TEXT NOT NULL,scope TEXT NOT NULL,projects TEXT NOT NULL DEFAULT \'[]\',space TEXT NOT NULL,created INTEGER NOT NULL,last_used INTEGER NOT NULL DEFAULT 0,disabled INTEGER NOT NULL DEFAULT 0,calls INTEGER NOT NULL DEFAULT 0)',columns:{vision:'INTEGER NOT NULL DEFAULT 0',files:'INTEGER NOT NULL DEFAULT 0'}},
 {name:'gateway_audit',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS gateway_audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,token TEXT NOT NULL,name TEXT NOT NULL,tool TEXT NOT NULL,args TEXT NOT NULL DEFAULT \'\',size INTEGER NOT NULL DEFAULT 0,ok INTEGER NOT NULL DEFAULT 1,ms INTEGER NOT NULL DEFAULT 0)',columns:{files:"TEXT NOT NULL DEFAULT ''"},after:['CREATE INDEX IF NOT EXISTS gateway_audit_token ON gateway_audit(token,at)']}
]
// Validation for a new connection. Pure, table-tested.
export function tokenInput(v,{spaces=['demo','private'],projects=null}={}){
 ensure(v&&typeof v==='object','请求内容格式不对')
 const name=typeof v.name==='string'?v.name.replace(/[\u0000-\u001f<>]/g,'').trim():''
 ensure(name.length>=1&&name.length<=30,'给这个助手起个名字，30 个字以内')
 const scope=v.scope||'read'
 ensure(Object.hasOwn(TOKEN_SCOPES,scope),'权限只能是「只能看」「可以提建议」「可以替我整理」或「可以直接办事」')
 const list=v.projects==null?[]:v.projects
 ensure(Array.isArray(list)&&list.length<=50&&list.every(p=>typeof p==='string'&&/^[A-Za-z0-9_-]{1,60}$/.test(p)),'限定的项目不对')
 if(projects)ensure(list.every(p=>projects.includes(p)),'限定的项目不存在')
 ensure(spaces.includes(v.space),'空间无效')
 ensure(v.vision==null||typeof v.vision==='boolean','「可看图」只能开或关')
 ensure(v.files==null||typeof v.files==='boolean','「可取文件」只能开或关')
 // The direct tools work on the whole company, so a project limit would be a promise nobody keeps.
 if(scope==='direct')ensure(!list.length,'「可以直接办事」会用到整个公司的数据，不能只限定几个项目')
 return {name,scope,projects:[...new Set(list)],space:v.space,vision:v.vision===true,files:v.files===true}
}
// Changing an existing connection: its level and its two switches. Pure, table-tested.
export function tokenFlags(v){
 ensure(v&&typeof v==='object'&&!Array.isArray(v),'请求内容格式不对')
 const out={}
 if(v.scope!==undefined){ensure(Object.hasOwn(TOKEN_SCOPES,v.scope),'权限只能是「只能看」「可以提建议」「可以替我整理」或「可以直接办事」');out.scope=v.scope}
 for(const k of ['vision','files'])if(v[k]!==undefined){ensure(typeof v[k]==='boolean','开关只能开或关');out[k]=v[k]}
 ensure(Object.keys(out).length,'没有要改的')
 return out
}
// Short, privacy-preserving summary of call arguments for the audit list.
export function argSummary(args){
 if(!args||typeof args!=='object')return ''
 const parts=[]
 for(const [k,v] of Object.entries(args)){
  if(k==='items'&&Array.isArray(v)){parts.push('items×'+v.length+(v.length?'('+[...new Set(v.map(x=>x?.kind).filter(Boolean))].join(',').slice(0,40)+')':''));continue}
  const t=typeof v==='string'?v:JSON.stringify(v)
  parts.push(k+'='+String(t).replace(/\s+/g,' ').slice(0,40))
 }
 return parts.join(' ').slice(0,200)
}
// Sliding-window limiter, memory only. Returns 0 when allowed, otherwise seconds to wait.
export function limiter({perMinute=LIMITS.perMinute,perDay=LIMITS.perDay}={}){
 const seen=new Map()
 return (key,now)=>{
  const list=(seen.get(key)||[]).filter(t=>t>now-864e5)
  const minute=list.filter(t=>t>now-6e4)
  if(minute.length>=perMinute){seen.set(key,list);return Math.max(1,Math.ceil((minute[0]+6e4-now)/1000))}
  if(list.length>=perDay){seen.set(key,list);return Math.max(1,Math.ceil((list[0]+864e5-now)/1000))}
  list.push(now);seen.set(key,list);return 0
 }
}
const row=r=>({id:r.id,name:r.name,scope:r.scope,vision:!!r.vision,files:!!r.files,projects:JSON.parse(r.projects||'[]'),space:r.space,createdAt:new Date(r.created).toISOString(),lastUsedAt:r.last_used?new Date(r.last_used).toISOString():'',disabled:!!r.disabled,calls:r.calls})
export function createTokens({store,now=()=>Date.now(),limits=LIMITS}){
 for(const t of tables)store.table(t)
 const db=store.db,limit=limiter(limits)
 function create(input){
  ensure(db.prepare('SELECT COUNT(*) AS n FROM gateway_tokens').get().n<limits.tokens,'最多连接 '+limits.tokens+' 个助手，先删掉不用的')
  ensure(!db.prepare('SELECT 1 FROM gateway_tokens WHERE name=?').get(input.name),'已经有一个叫「'+input.name+'」的连接，换个名字')
  const token=TOKEN_PREFIX+randomBytes(32).toString('base64url'),id='tok_'+randomUUID().slice(0,8)
  db.prepare('INSERT INTO gateway_tokens(id,hash,name,scope,projects,space,created,vision,files) VALUES(?,?,?,?,?,?,?,?,?)').run(id,hash(token),input.name,input.scope,JSON.stringify(input.projects),input.space,now(),input.vision?1:0,input.files?1:0)
  return {token,item:get(id)}
 }
 const get=id=>{const r=db.prepare('SELECT * FROM gateway_tokens WHERE id=?').get(id);ensure(r,'找不到这个连接');return row(r)}
 const list=()=>db.prepare('SELECT * FROM gateway_tokens ORDER BY created DESC').all().map(row)
 function setDisabled(id,disabled){ensure(db.prepare('UPDATE gateway_tokens SET disabled=? WHERE id=?').run(disabled?1:0,id).changes,'找不到这个连接')}
 function update(id,flags){
  const old=get(id)
  const f=tokenFlags(flags)
  // A connection of a kind that no longer exists can be removed, never turned into one that works.
  ensure(Object.hasOwn(TOKEN_SCOPES,old.scope),'这是旧版本留下的连接，已经不能用了。请删掉它，再新建一个')
  ensure(f.scope!=='direct'||!old.projects.length,'这个连接限定了项目，不能改成「可以直接办事」。请另建一个不限项目的连接')
  for(const [k,v] of Object.entries(f))db.prepare('UPDATE gateway_tokens SET '+k+'=? WHERE id=?').run(k==='scope'?v:v?1:0,id)
  return get(id)
 }
 function remove(id){ensure(db.prepare('DELETE FROM gateway_tokens WHERE id=?').run(id).changes,'找不到这个连接')}
 // Identity resolver for access.resolver(): Authorization: Bearer swt_… on the loopback listener only.
 function resolve(req,{via}={}){
  const m=/^Bearer (swt_[A-Za-z0-9_-]{20,80})$/.exec(req.headers?.authorization||'')
  if(!m||via!=='loop')return null
  const r=db.prepare('SELECT * FROM gateway_tokens WHERE hash=?').get(hash(m[1]))
  if(!r||r.disabled||!Object.hasOwn(TOKEN_SCOPES,r.scope))return null
  if(now()-r.last_used>6e4)db.prepare('UPDATE gateway_tokens SET last_used=? WHERE id=?').run(now(),r.id)
  const t=row(r)
  return {kind:'token',id:t.id,label:'助手:'+t.name,scopes:[...TOKEN_SCOPES[t.scope],...(t.vision?['vision']:[]),...(t.files?['files']:[])],token:t}
 }
 const allow=id=>limit(id,now())
 let writes=0
 // files: ids of the pictures an assistant looked at (可看图), so the boss can see exactly what left.
 function audit({token,name,tool,args,size=0,ok=true,ms=0,files=[]}){
  db.prepare('INSERT INTO gateway_audit(at,token,name,tool,args,size,ok,ms,files) VALUES(?,?,?,?,?,?,?,?,?)').run(now(),token,String(name).slice(0,30),String(tool).slice(0,60),argSummary(args),size|0,ok?1:0,ms|0,(Array.isArray(files)?files:[]).filter(f=>typeof f==='string').join(',').slice(0,600))
  db.prepare('UPDATE gateway_tokens SET calls=calls+1,last_used=? WHERE id=?').run(now(),token)
  if(++writes%200===1){
   db.prepare('DELETE FROM gateway_audit WHERE at<?').run(now()-limits.auditDays*864e5)
   db.prepare('DELETE FROM gateway_audit WHERE seq<=(SELECT seq FROM gateway_audit ORDER BY seq DESC LIMIT 1 OFFSET ?)').run(limits.auditRows)
  }
 }
 function recent({token='',limit:n=50,before=null}={}){
  n=Math.max(1,Math.min(200,Number(n)||50))
  const where=[],args=[]
  if(token){where.push('token=?');args.push(token)}
  if(before){where.push('seq<?');args.push(Number(before))}
  return db.prepare('SELECT * FROM gateway_audit'+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY seq DESC LIMIT ?').all(...args,n)
   .map(r=>({seq:r.seq,at:new Date(r.at).toISOString(),token:r.token,name:r.name,tool:r.tool,args:r.args,size:r.size,ok:!!r.ok,ms:r.ms,files:r.files?r.files.split(','):[]}))
 }
 return {create,get,list,setDisabled,update,remove,resolve,allow,audit,recent}
}
