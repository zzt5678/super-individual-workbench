// One SQLite database per installation: a table registry, snapshot reads and the single write path.
// Every executed command is journaled in the same transaction as the snapshot update.
import {DatabaseSync} from 'node:sqlite'
import {chmodSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {demoData,emptyState,today,isDate,ensure,change,fill} from './domain.mjs'
import {Dispatch} from './dispatch.mjs'
import {Practice} from './practice.mjs'
export const SPACES=['demo','private']
// kind 'content': business data, replaced by a restore. kind 'meta': belongs to this installation
// (sessions, devices, journal, settings) and survives a restore. Secrets never go into any table.
const core=[
 {name:'snapshots',kind:'content',sql:'CREATE TABLE IF NOT EXISTS snapshots(space TEXT PRIMARY KEY,rev INTEGER,data TEXT)'},
 {name:'files',kind:'content',sql:'CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,space TEXT,bytes BLOB)',columns:{created:'INTEGER',sha:'TEXT',size:'INTEGER'},
  // Files from earlier releases get a fresh grace period instead of being treated as ancient.
  after:["UPDATE files SET created=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER),size=length(bytes) WHERE created IS NULL",'CREATE INDEX IF NOT EXISTS files_sha ON files(space,sha)']},
 {name:'journal',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY AUTOINCREMENT,space TEXT NOT NULL,rev INTEGER NOT NULL,at INTEGER NOT NULL,actor TEXT NOT NULL,via TEXT NOT NULL DEFAULT \'\',type TEXT NOT NULL,command TEXT NOT NULL,UNIQUE(space,rev))',
  // cid: the page's own number for one save, so a save sent again after a timeout runs only once (DAT-7).
  columns:{cid:"TEXT NOT NULL DEFAULT ''"},after:["CREATE INDEX IF NOT EXISTS journal_cid ON journal(space,cid) WHERE cid<>''"]},
 {name:'settings',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)'},
 // History moved out of the snapshot by compactState() (SRV-4). Business data: it goes with backups and restores.
 {name:'archive',kind:'content',sql:'CREATE TABLE IF NOT EXISTS archive(space TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,at INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(space,kind,id))'}
]
const maxCommand=1000000
// Size control for the snapshot (SRV-4). Pure; table-tested. Keeps the newest history in the snapshot and
// returns what was moved out, so it can be kept in the archive table.
export const COMPACT={changes:300,decided:200,seen:5000,undoBytes:256*1024,warnBytes:8*1024*1024}
export function compactState(s,limits=COMPACT){
 const archived={inbox:[]}
 if(Array.isArray(s.changes)&&s.changes.length>limits.changes)s.changes=s.changes.slice(0,limits.changes)
 if(Array.isArray(s.inbox)){
  const decided=s.inbox.filter(x=>x&&x.status!=='open')
  if(decided.length>limits.decided){
   // Newest decisions stay; older ones leave the snapshot but keep their dedupe keys.
   const keep=new Set([...decided].sort((a,b)=>String(b.decidedAt||b.at||'').localeCompare(String(a.decidedAt||a.at||''))).slice(0,limits.decided).map(x=>x.id))
   archived.inbox=decided.filter(x=>!keep.has(x.id))
   const gone=new Set(archived.inbox.map(x=>x.id))
   s.inbox=s.inbox.filter(x=>!gone.has(x?.id))
   s.inboxSeen=[...new Set([...archived.inbox.map(x=>x.key).filter(Boolean),...(s.inboxSeen||[])])].slice(0,limits.seen)
  }
 }
 if(Array.isArray(s.undo)&&s.undo.length>1){
  // Undo records hold before-copies; very large ones are dropped from the oldest end (the newest always stays).
  let total=0,n=0
  for(const e of s.undo){const size=JSON.stringify(e).length;if(n>0&&total+size>limits.undoBytes)break;total+=size;n++}
  if(n<s.undo.length)s.undo=s.undo.slice(0,n)
 }
 return archived
}
// Commands that write a whole record from a form (every field at once), and the field naming the record.
export const EDITS={project:'id',staff:'id','memory-edit':'id'}
export const validCid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(v)?v:''
export function actorOk(a){return typeof a==='string'&&/^(owner|import|system|staff:.{1,60}|ai:.{1,80}|agent:.{1,80})$/.test(a)}
export function openStore(folder,{now=()=>Date.now(),log=null,limits=COMPACT}={}){
 mkdirSync(folder,{recursive:true,mode:0o700})
 const path=join(folder,'studio.sqlite')
 const db=new DatabaseSync(path,{timeout:5000})
 chmodSync(path,0o600)
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
 const registry=[]
 function table(t){
  ensure(/^[a-z_]+$/.test(t.name)&&['content','meta'].includes(t.kind)&&/^CREATE TABLE IF NOT EXISTS /.test(t.sql),'表定义无效')
  if(registry.some(x=>x.name===t.name))return
  db.exec(t.sql)
  const have=new Set(db.prepare('SELECT name FROM pragma_table_info(?)').all(t.name).map(c=>c.name))
  for(const [col,type] of Object.entries(t.columns||{}))if(!have.has(col))db.exec('ALTER TABLE '+t.name+' ADD COLUMN '+col+' '+type)
  for(const sql of t.after||[])db.exec(sql)
  registry.push(t)
 }
 for(const t of core)table(t)
 // Writes that bypass commit() (older modules) are still journaled, as 'system'.
 db.exec(`CREATE TRIGGER IF NOT EXISTS journal_direct AFTER UPDATE OF data ON snapshots WHEN NEW.rev<>OLD.rev BEGIN
  INSERT OR IGNORE INTO journal(space,rev,at,actor,via,type,command) VALUES(NEW.space,NEW.rev,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER),'system','','direct','{"type":"direct"}');
 END`)
 for(const [k,v] of [['demo',demoData(today())],['private',emptyState()]])db.prepare('INSERT OR IGNORE INTO snapshots(space,rev,data) VALUES(?,0,?)').run(k,JSON.stringify(v))
 const rev=k=>db.prepare('SELECT rev FROM snapshots WHERE space=?').get(k).rev
 function get(k,on=today()){
  const {data,rev}=db.prepare('SELECT data,rev FROM snapshots WHERE space=?').get(k)
  const value=JSON.parse(data)
  // Only the untouched, exact demo fixture is relative to the viewer's calendar.
  // Never rebase an edited ledger, imported records or a private workspace.
  if(k==='demo'&&rev===0){
   const original=value.tasks?.[0]?.assigned
   if(original!==on&&isDate(original)&&[demoData(original),{...demoData(original),company:undefined}].some(v=>data===JSON.stringify(v)))return demoData(on)   // the second form is the demo of 1.8
  }
  fill(value)
  return Dispatch.init(Practice.init(value,on,k==='demo'),on,k==='demo')
 }
 let busy=''
 const tx=fn=>{
  db.exec('BEGIN IMMEDIATE')
  try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}
 }
 function record(space,revision,{actor,via='',command,cid=''}){
  ensure(actorOk(actor),'操作者无效')
  let text=JSON.stringify(command??{})
  if(text.length>maxCommand)text=JSON.stringify({type:command?.type||'unknown',truncated:true})
  db.prepare('INSERT INTO journal(space,rev,at,actor,via,type,command,cid) VALUES(?,?,?,?,?,?,?,?)').run(space,revision,now(),actor,String(via).slice(0,80),String(command?.type||'unknown').slice(0,40),text,cid)
 }
 // The only snapshot writer for new code. `extra(db)` runs inside the same transaction.
 function commit(space,from,next,{actor,via,command,cid='',extra,verify,conflict='写入冲突，请刷新后重试'}){
  if(busy)throw Error(busy)
  ensure(next.rev===from.rev+1||next.rev>from.rev,'修订号无效')
  return tx(()=>{
   record(space,next.rev,{actor,via,command,cid})
   extra?.(db)
   const archived=compactState(next,limits)
   const at=now()
   for(const x of archived.inbox)db.prepare('INSERT OR REPLACE INTO archive(space,kind,id,at,data) VALUES(?,?,?,?,?)').run(space,'inbox',String(x.id),at,JSON.stringify(x))
   const data=JSON.stringify(next)
   const r=db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=? AND rev=?').run(next.rev,data,space,from.rev)
   ensure(r.changes===1,conflict)
   verify?.()
   sizes[space]=data.length
   if(data.length>limits.warnBytes&&at-(warned[space]||0)>36e5){warned[space]=at;log?.warn?.('snapshot-size',{space,bytes:data.length})}
   return next
  })
 }
 const sizes={},warned={}
 // Snapshot size per space, for ops/status and diagnostics (SRV-4 warning threshold).
 function size(space){
  if(sizes[space]===undefined)sizes[space]=Number(db.prepare('SELECT length(data) AS n FROM snapshots WHERE space=?').get(space)?.n||0)
  return {bytes:sizes[space],warn:sizes[space]>limits.warnBytes,limit:limits.warnBytes}
 }
 const archivedCount=space=>Number(db.prepare('SELECT COUNT(*) AS n FROM archive WHERE space=?').get(space).n)
 // Run one change() command against the LATEST state. A stale client revision is not a conflict by
 // itself: the command is replayed and only a failed domain check is reported (as e.conflict).
 //
 // Two exceptions: a save already done under the same cid is not done again (duplicate:true), and a whole-
 // record edit (EDITS) made from an old copy is refused when someone edited the same record after that copy,
 // so the older form cannot silently overwrite the newer one (DAT-5).
 function apply(space,c,{rev,on=today(),actor='owner',via='',label,prepare,cid='',steps,agreed=false}={}){
  cid=validCid(cid)
  const current=get(space,on),stale=Number.isInteger(rev)&&rev!==current.rev
  if(cid&&db.prepare('SELECT 1 FROM journal WHERE space=? AND cid=?').get(space,cid))return {state:current,replayed:true,duplicate:true,base:current}
  if(stale&&rev<current.rev&&editedSince(space,c,rev)){const e=Error('另一台设备刚改过这一条');e.conflict=true;throw e}
  let next
  try{prepare?.(current);next=change(current,c,on,'i'+randomUUID(),label,steps,agreed)}
  catch(e){if(stale)e.conflict=true;throw e}
  // A decided proposal is logged with what it was (「给蓝雀派活：灯具清单…（来自设计组群）」), not just its id.
  const about=typeof c?.type==='string'&&c.type.startsWith('inbox-')&&typeof next.changes?.[0]?.about==='string'?next.changes[0].about.slice(0,300):''
  commit(space,current,next,{actor,via,command:about?{...c,about}:c,cid})
  return {state:next,replayed:stale,base:current}
 }
 function editedSince(space,c,rev){
  const key=EDITS[c?.type]
  if(!key||typeof c[key]!=='string'||!c[key])return false
  for(const r of db.prepare('SELECT command FROM journal WHERE space=? AND rev>? AND type=?').iterate(space,rev,c.type)){
   try{if(JSON.parse(r.command)?.[key]===c[key])return true}catch{}
  }
  return false
 }
 function journal(space,{limit=50,before=null}={}){
  limit=Math.max(1,Math.min(200,Number(limit)||50))
  const rows=before?db.prepare('SELECT seq,rev,at,actor,via,type,command FROM journal WHERE space=? AND seq<? ORDER BY seq DESC LIMIT ?').all(space,Number(before),limit):db.prepare('SELECT seq,rev,at,actor,via,type,command FROM journal WHERE space=? ORDER BY seq DESC LIMIT ?').all(space,limit)
  return rows.map(r=>({seq:r.seq,rev:r.rev,at:new Date(r.at).toISOString(),actor:r.actor,via:r.via,type:r.type,command:JSON.parse(r.command)}))
 }
 // Later enrichment of rows journaled by the trigger (e.g. a model run written by practice-api).
 function claim(space,afterRev,{actor,via='',command}){
  const r=db.prepare("UPDATE journal SET actor=?,via=?,type=?,command=? WHERE space=? AND rev>? AND actor='system' AND type='direct'").run(actor,via,String(command.type).slice(0,40),JSON.stringify(command),space,afterRev)
  return Number(r.changes)
 }
 const setting=(key,fallback=null)=>{const r=db.prepare('SELECT value FROM settings WHERE key=?').get(key);return r?JSON.parse(r.value):fallback}
 const setSetting=(key,value)=>value==null?db.prepare('DELETE FROM settings WHERE key=?').run(key):db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value))
 const committed=(space,cid,rev)=>!!db.prepare("SELECT 1 FROM journal WHERE space=? AND cid=? AND rev=? AND actor='agent:本机助手'").get(space,cid,rev)
 return {db,path,folder,table,tables:registry,get,rev,commit,apply,record,journal,claim,setting,setSetting,tx,size,archivedCount,limits,committed,
  get busy(){return busy},set busy(v){busy=v||''},
  close:()=>db.close()}
}
