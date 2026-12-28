// Stable per-user data location and the one-time copy from the old folder next to the program.
import {backup,DatabaseSync} from 'node:sqlite'
import {existsSync,mkdirSync,statSync,writeFileSync,chmodSync,readFileSync,openSync,closeSync,rmSync,renameSync,readdirSync,copyFileSync,statfsSync} from 'node:fs'
import {homedir} from 'node:os'
import path from 'node:path'
import {randomBytes} from 'node:crypto'
import {verifyCopy} from './verify.mjs'
export const APP_DIR={darwin:'StudioWorkbench',win32:'StudioWorkbench',other:'studio-workbench'}
export function defaultDataDir({platform=process.platform,env=process.env,home=homedir()}={}){
 const p=platform==='win32'?path.win32:path.posix
 if(env.STUDIO_DATA)return p.resolve(env.STUDIO_DATA)
 if(platform==='darwin')return p.join(home,'Library','Application Support',APP_DIR.darwin)
 if(platform==='win32')return p.join(env.APPDATA||p.join(home,'AppData','Roaming'),APP_DIR.win32)
 return p.join(env.XDG_DATA_HOME||p.join(home,'.local','share'),APP_DIR.other)
}
// Folders used by earlier releases: the double-click edition and the keyed workstation edition.
export const legacyDirs=root=>[path.join(root,'../本机数据'),path.join(root,'../studio-skills-data')]
const newest=dir=>Math.max(...['studio.sqlite','studio.sqlite-wal'].map(f=>{try{return statSync(path.join(dir,f)).mtimeMs}catch{return 0}}))
// Picks the most recently written old database. Pure apart from reading modification times.
export function pickLegacy(dirs,mtime=newest){
 const found=dirs.filter(d=>existsSync(path.join(d,'studio.sqlite'))).map(d=>({d,t:mtime(d)})).sort((a,b)=>b.t-a.t)
 return found[0]?.d||''
}
export const stamp=(d=new Date())=>d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')+'-'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join('')
// The hard check for a copied database: SQLite's own check passes, both spaces have a snapshot that
// parses and whose revision matches. Only this decides whether a copy (backup, migration) is usable.
export function integrity(file){
 const db=new DatabaseSync(file,{readOnly:true})
 try{
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('数据库一致性检查失败')
  const rows=db.prepare('SELECT space,rev,data FROM snapshots').all()
  for(const k of ['demo','private']){
   const r=rows.find(x=>x.space===k)
   if(!r)throw Error('缺少空间')
   let s=null;try{s=JSON.parse(r.data)}catch{}
   if(s?.schema!==2||s.rev!==r.rev)throw Error('记录读不出来或修订号不一致')
  }
  let files=0;try{files=db.prepare('SELECT COUNT(*) AS n FROM files').get().n}catch{}
  return {spaces:rows.length,files}
 }finally{db.close()}
}
// Integrity first (throws), then the full business check (verifyCopy). A broken business reference,
// e.g. a cover whose picture is missing, is returned as `warn`: the copy is still kept, because a
// backup with one dangling reference is far better than no backup at all.
export function checkCopy(file){
 const base=integrity(file)
 try{return {...verifyCopy(file),warn:''}}
 catch(e){return {...base,warn:String(e?.message||'业务记录核对没有通过').slice(0,200)}}
}
async function copyDb(from,to,single=false){
 let src
 try{src=new DatabaseSync(from,{readOnly:true})}catch{src=new DatabaseSync(from)}
 try{
  closeSync(openSync(to,'wx',0o600))
  await backup(src,to)
  chmodSync(to,0o600)
  if(single){const d=new DatabaseSync(to);try{d.exec('PRAGMA journal_mode=DELETE')}finally{d.close()}}
 }finally{src.close()}
 return checkCopy(to)
}
const FAILED='migration-failed.json'
// A target database nobody has used yet: every space still at revision 0 and an empty command log.
function untouched(file){
 try{
  const db=new DatabaseSync(file,{readOnly:true})
  try{return db.prepare('SELECT COUNT(*) AS n FROM snapshots WHERE rev<>0').get().n===0&&db.prepare('SELECT COUNT(*) AS n FROM journal').get().n===0}
  finally{db.close()}
 }catch{return false}
}
// He has not saved anything, but has talked with the assistant or brought in chats and files.
function inUse(file){
 const db=new DatabaseSync(file,{readOnly:true})
 try{return ['chat_batches','files','brain_turns','brain_notes','brain_files','brain_routines'].some(t=>{try{return db.prepare('SELECT 1 FROM '+t+' LIMIT 1').get()}catch{return false}})}finally{db.close()}
}
const dbFiles=f=>[f,f+'-wal',f+'-shm']
// What 1.8 kept next to its records: the talks and the drawings. bringEarlier() looks for them in the folder of today.
async function besides(from,target,log){
 for(const n of ['assistant.sqlite','assistant-demo.sqlite',path.join('agent-state','documents.sqlite')]){
  const a=path.join(from,n),b=path.join(target,n);if(!existsSync(a)||existsSync(b))continue
  try{mkdirSync(path.dirname(b),{recursive:true,mode:0o700});const d=openOld(a);try{await backup(d,b)}finally{d.close()};chmodSync(b,0o600)}catch(e){for(const f of dbFiles(b))rmSync(f,{force:true});log?.error('migrate-talks',e,{n})}
 }
}
// Copies (never moves) an old database into `target` when target has none yet. Keeps a separate
// pre-migration backup and leaves a note in the old folder. Returns what happened.
// A failed copy leaves migration-failed.json behind. While the new database is still untouched (or
// was only created empty after the failure), the next start tries again instead of settling on it.
export async function migrateLegacy({target,legacy,log}){
 const marker=path.join(target,'migration.json'),failedFile=path.join(target,FAILED),dbFile=path.join(target,'studio.sqlite')
 const from=pickLegacy(legacy.filter(d=>path.resolve(d)!==path.resolve(target)))
 if(existsSync(dbFile)){
  const moved=migrationInfo(target)?.from;if(moved)await besides(moved,target,log)   // brought over by a release that left the talks behind
  if(existsSync(marker)||!from||!untouched(dbFile)||!existsSync(failedFile)&&inUse(dbFile))return {migrated:false,reason:'exists'}
  // Nothing was ever saved here: set the empty database aside (kept, never deleted) and copy again.
  const aside=dbFile+'.empty-'+stamp()
  for(const [i,f] of dbFiles(dbFile).entries())if(existsSync(f))renameSync(f,aside+['','-wal','-shm'][i])
  log?.info('migrate-retry',{from,aside:path.basename(aside)})
 }
 if(!from)return {migrated:false,reason:'none'}
 let summary,safety
 try{
  mkdirSync(path.join(target,'backups'),{recursive:true,mode:0o700})
  safety=path.join(target,'backups','studio-'+stamp()+'-pre-migrate-'+randomBytes(2).toString('hex')+'.sqlite')
  try{await copyDb(path.join(from,'studio.sqlite'),safety,true)}catch(e){rmSync(safety,{force:true});throw e}
  summary=await copyDb(path.join(from,'studio.sqlite'),dbFile)
 }catch(e){
  for(const f of dbFiles(dbFile))rmSync(f,{force:true})
  try{writeFileSync(failedFile,JSON.stringify({from,at:new Date().toISOString(),why:String(e?.message||'复制没有完成').slice(0,200)},null,1),{mode:0o600})}catch{}
  log?.error('migrate',e,{from})
  throw e
 }
 await besides(from,target,log)
 rmSync(failedFile,{force:true})
 writeFileSync(marker,JSON.stringify({from,at:new Date().toISOString(),spaces:summary.spaces,files:summary.files,...(summary.warn?{warn:summary.warn}:{})},null,1),{mode:0o600})
 try{writeFileSync(path.join(from,'已迁移到新位置.txt'),'这里的数据已复制到：\n'+target+'\n工作台以后只读写新位置。这个旧文件夹没有删除，确认新位置一切正常后可以自行删除。\n')}catch{}
 log?.info('migrate',{from,target,files:summary.files})
 return {migrated:true,from,safety}
}
// A disk that is full, or a folder that is closed to us: said as what it is. '' for every other error.
export function diskTrouble(e,folder){
 const code=(e?.errcode||0)&255,full=()=>{try{const f=statfsSync(folder);return f.bavail*f.bsize<2**23}catch{return false}}
 if(['ENOSPC','EDQUOT'].includes(e?.code)||code===13||code&&full())return 'full'   // after a failed write SQLite may only say that there is nothing to roll back
 if([3,8,14,23].includes(code)||['EACCES','EPERM','EROFS','ENOTDIR','EEXIST'].includes(e?.code)&&String(e.path||'').startsWith(folder))return 'closed'
 return ''
}
// Why the workbench could not start, in one sentence for the owner.
export function startProblem(e,folder){
 if(/^[\u4e00-\u9fff「]/.test(e?.message||''))return e.message
 // A folder that refuses a new file first shows up as a file that is not there (access.mjs).
 const kind=diskTrouble(e,folder)||(e?.code==='ENOENT'&&String(e.path||'').startsWith(folder)?'closed':'')
 return {full:'这台电脑的磁盘满了，工作台打不开。清出一些空间再打开，你的记录都还在。',closed:'放记录的文件夹打不开，或者不让写入：'+folder+'。请看看它的权限，或者重启电脑再打开。'}[kind]||''
}
// A file can open and still have pages that cannot be read; then some part of the work fails every time.
export function soundRecords(db){
 let said;try{said=db.prepare('PRAGMA quick_check').all().map(r=>String(r.quick_check))}catch(e){if(![11,26].includes((e.errcode||0)&255))throw e;said=[e.message]}
 const bad=said.filter(t=>t!=='ok'&&!/^(?:NULL|TEXT|NUMERIC|CHECK|non-unique)/.test(t))
 if(bad.length)throw Object.assign(Error('database damaged: '+bad[0]),{errcode:11,partly:true})
}
// What can still be read in the damaged file is newer than the backup and comes over into `file`: a table that reads to
// the end replaces the one there; of a damaged one, the rows before and after the bad place. Returns the damaged ones.
function salvage(file,aside){
 const db=new DatabaseSync(file),lost=[],q=n=>'"'+n.replace(/"/g,'""')+'"';let bad
 try{
  bad=new DatabaseSync(aside,{readOnly:true})
  const names=d=>d.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all(),cols=(d,n)=>d.prepare('PRAGMA table_info('+q(n)+')').all().map(c=>c.name)
  const theirs=names(bad),mine=new Set(names(db).map(x=>x.name))
  for(const x of theirs)if(!mine.has(x.name))db.exec(x.sql)
  // The two companies are a row each: a bad page in one says nothing about the other.
  for(const k of ['demo','private'])try{
   const r=bad.prepare('SELECT rev,data FROM snapshots WHERE space=?').get(k),s=JSON.parse(r.data)
   if(s.schema!==2||s.rev!==r.rev)throw Error('unreadable')
   db.prepare('INSERT INTO snapshots(space,rev,data) VALUES(?,?,?) ON CONFLICT(space) DO UPDATE SET rev=excluded.rev,data=excluded.data').run(k,r.rev,r.data)
  }catch{lost.push('snapshots:'+k)}
  for(const {name} of theirs)if(name!=='snapshots'){
   const have=new Set(cols(bad,name)),l=cols(db,name).filter(c=>have.has(c)),add=db.prepare('INSERT OR REPLACE INTO '+q(name)+'('+l.map(q).join(',')+') VALUES('+l.map(()=>'?').join(',')+')')
   const copy=way=>{for(const row of bad.prepare('SELECT '+l.map(q).join(',')+' FROM '+q(name)+' ORDER BY rowid '+way).iterate())add.run(...l.map(c=>row[c]))}
   db.exec('BEGIN')
   try{db.exec('DELETE FROM '+q(name));copy('ASC')}catch{
    db.exec('ROLLBACK');lost.push(name);db.exec('BEGIN')
    for(const way of ['ASC','DESC'])try{copy(way)}catch{}
   }
   db.exec('COMMIT')
  }
  // An older company record under a newer log: its number goes past the log, or the next save would be refused.
  for(const k of ['demo','private'])if(lost.includes('snapshots:'+k)){
   const r=db.prepare('SELECT rev,data FROM snapshots WHERE space=?').get(k),top=db.prepare('SELECT COALESCE(MAX(rev),0) AS r FROM journal WHERE space=?').get(k).r
   if(!r)db.prepare('DELETE FROM journal WHERE space=?').run(k)
   else if(top>r.rev)db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=?').run(top+1,JSON.stringify({...JSON.parse(r.data),rev:top+1}),k)
  }
 }catch{return null}finally{bad?.close();db.close()}
 return lost
}
const PART=[[/^snapshots:demo$/,'示例公司的记录'],[/^snapshots:private$|^archive$/,'公司的记录'],[/^brain_(?:threads|turns|messages|approvals|artifacts|files)$/,'和助手的对话'],[/^brain_notes$/,'助手记住的事'],[/^files$/,'附件原件'],[/^journal$/,'操作日志'],[/^chat_/,'导入的聊天记录'],[/^brain_routines$/,'定时任务'],[/^brain_(?:sources|docs|doc_parts)$/,'资料文件夹的目录']]
// The record file itself can go bad: a worn disk, a copy cut short. The newest good backup takes its place, with all that
// can still be read in the bad one. That one stays next to it, and the owner is told once what is from which day. Without an error the question is whether the file
// has gone while its backups are still there (thrown away by hand, or by a tool that tidies the disk).
const DAMAGED='damaged.json'
export function rescue(folder,error,log){
 const dir=path.join(folder,'backups'),file=path.join(folder,'studio.sqlite')
 if(error?![11,26].includes((error.errcode||0)&255)&&!(error instanceof SyntaxError):existsSync(file)||!existsSync(dir))return null
 let names=[];try{names=readdirSync(dir).filter(n=>/^studio-\d{8}-\d{6}-[\w-]+\.sqlite$/.test(n)&&!n.includes('-uploaded')).sort().reverse()}catch{}
 const good=names.find(n=>{try{integrity(path.join(dir,n));return true}catch{return false}})
 if(!good&&!error)return null
 log?.error('record-file',error||Error('studio.sqlite is gone'),{backup:good||''})
 const aside=file+'.damaged-'+stamp(),parts=l=>[...new Set(l.map(t=>PART.find(([p])=>p.test(t))?.[1]||'设置'))],keep=info=>{chmodSync(file,0o600);writeFileSync(path.join(folder,DAMAGED),JSON.stringify(info,null,1),{mode:0o600});return info}
 if(!good){
  // No backup, but his company can still be read: a new file with all that can.
  const fresh=file+'.mending';rmSync(fresh,{force:true})
  let lost=null;try{lost=salvage(fresh,file)}catch{}
  if(!lost||lost.includes('snapshots:private')){
   for(const x of ['','-wal','-shm'])rmSync(fresh+x,{force:true})
   throw Error('记录文件坏了，读不出来，也没有找到能用的备份。文件还在「'+folder+'」里，先不要删，把这个文件夹交给帮你安装的人。')
  }
  for(const x of ['','-wal','-shm'])if(existsSync(file+x))renameSync(file+x,aside+x)
  renameSync(fresh,file)
  return keep({at:new Date().toISOString(),backup:'',from:'',aside:path.basename(aside),lost:parts(lost)})
 }
 for(const x of ['','-wal','-shm'])if(existsSync(file+x))renameSync(file+x,aside+x)
 copyFileSync(path.join(dir,good),file);chmodSync(file,0o600)
 const [,d,t]=/^studio-(\d{8})-(\d{6})/.exec(good),info={at:new Date().toISOString(),backup:good,from:new Date(+d.slice(0,4),d.slice(4,6)-1,+d.slice(6),+t.slice(0,2),+t.slice(2,4),+t.slice(4)).toISOString(),aside:existsSync(aside)?path.basename(aside):''}
 chmodSync(file,0o600);const lost=info.aside&&salvage(file,aside)
 if(lost)info.lost=parts(lost);else if(info.aside){for(const x of ['-wal','-shm'])rmSync(file+x,{force:true});copyFileSync(path.join(dir,good),file)}
 return keep(info)
}
export const rescued=folder=>{try{return JSON.parse(readFileSync(path.join(folder,DAMAGED),'utf8'))}catch{return null}}
// The assistant of 1.6 kept its conversations, and the drawings it was given, in databases of their own. They join the
// conversations of today; the old files stay where they are. Whoever goes back to 1.8 for a while and talks there finds
// that here too: later on only what was said since is brought over.
const openOld=file=>{const get=o=>{const d=new DatabaseSync(file,o);try{d.prepare('SELECT name FROM sqlite_master').all();return d}catch(e){d.close();throw e}};try{return get({readOnly:true})}catch{return get()}}
const OLD_STATE={failed:'failed',cancelled:'stopped',interrupted:'interrupted',running:'interrupted',confirming:'interrupted'}
function oldTurn(r){
 const cell=v=>String(v??'').replace(/[|\n]/g,' ').trim(),rows=r.stage==='done'&&Array.isArray(r.table)?r.table.filter(Array.isArray):[]
 const table=rows.length?[rows[0],rows[0].map(()=>'---'),...rows.slice(1)].map(x=>'| '+x.map(cell).join(' | ')+' |').join('\n'):''
 const status=OLD_STATE[r.stage]||'done',note=String(r.note||'')
 const left=r.stage==='review'?'这一步当时没有确认，没有执行。':['handoff','assigned','taken'].includes(r.stage)?'这件事当时没有交回来。':''
 const text=[rows.length?String(r.reply||'').split('\n')[0]:r.reply,table,r.partner,status==='done'&&note,left].map(x=>String(x||'').trim()).filter(Boolean).join('\n\n')
 return {status,text,said:text||note||'没有回答。',error:['failed','interrupted'].includes(status)?{code:'earlier',text:note||'这件事当时没有办完。'}:null}
}
export function bringEarlier({store,log}){
 const J=JSON.stringify,q=sql=>store.db.prepare(sql),brought={}
 const addThread=(id,space,title,from,to)=>q('INSERT OR IGNORE INTO brain_threads(id,space,title,created,updated) VALUES(?,?,?,?,?)').run(id,space,title.replace(/\s+/g,' ').trim().slice(0,24),from,to)
 const addTurn=(id,thread,space,at,ended,status,user,text,error)=>q('INSERT OR IGNORE INTO brain_turns(id,thread,space,at,ended,status,user,items,error) VALUES(?,?,?,?,?,?,?,?,?)').run(id,thread,space,at,ended,status,J(user),J(text?[{k:'text',text,seq:1}]:[]),error?J(error):'').changes
 const addMessages=(thread,space,turn,at,said,answer)=>{for(const m of [{role:'user',content:said},{role:'assistant',content:answer}])q('INSERT INTO brain_messages(thread,space,turn,at,data) VALUES(?,?,?,?,?)').run(thread,space,turn,at,J(m))}
 // Which old turns are here already, and how far each had come then. Goes along with backups, like the talks themselves.
 store.table({name:'brain_earlier',kind:'content',sql:'CREATE TABLE IF NOT EXISTS brain_earlier(id TEXT PRIMARY KEY,space TEXT NOT NULL,stage TEXT NOT NULL)'})
 store.db.exec('CREATE INDEX IF NOT EXISTS brain_messages_turn ON brain_messages(turn)')
 const seen=(id,space,stage)=>q('INSERT OR REPLACE INTO brain_earlier(id,space,stage) VALUES(?,?,?)').run(id,space,stage)
 const once=(key,file,read,later=false)=>{
  const was=store.setting('earlier.'+key,null),since=was?Date.parse(was.at)||0:0
  if(!existsSync(file)||was&&!later)return
  try{
   const old=openOld(file)
   try{const at=new Date().toISOString(),n=store.tx(()=>{const n=read(old,since);if(n||!was)store.setSetting('earlier.'+key,{n:(was?.n||0)+n,at});return n});if(n||!was)brought[key]=n}finally{old.close()}
  }catch(e){log?.error('bring-earlier',e,{key})}
 }
 for(const [space,name] of [['private','assistant.sqlite'],['demo','assistant-demo.sqlite']])once('talks.'+space,path.join(store.folder,name),(old,since)=>{
  const threads=new Map(),here=new Map(q('SELECT id,stage FROM brain_earlier WHERE space=?').all(space).map(x=>[x.id,x.stage])),plain=since&&!here.size;let n=0   // plain: brought by a release that only noted the time
  for(const row of old.prepare('SELECT body FROM turns ORDER BY rowid').iterate()){
   let r=null;try{r=JSON.parse(row.body)}catch{}
   if(!r?.id||!r.thread||typeof r.text!=='string')continue
   const stage=String(r.stage||''),had=here.get(r.id)??(plain&&!(Number(r.ts)>since)?'?':undefined)
   if(had===stage)continue
   seen(r.id,space,stage)
   if(had!==undefined){   // it was still open then: what became of it
    const x=oldTurn(r)
    if(q('UPDATE brain_turns SET ended=?,status=?,items=?,error=? WHERE id=? AND space=?').run(Number(r.ended)||Number(r.ts)||0,x.status,J(x.text?[{k:'text',text:x.text,seq:1}]:[]),x.error?J(x.error):'',r.id,space).changes)q("UPDATE brain_messages SET data=? WHERE turn=? AND json_extract(data,'$.role')='assistant'").run(J({role:'assistant',content:x.said}),r.id)
    continue
   }
   const at=Number(r.ts)||0,ended=Number(r.ended)||at,t=threads.get(r.thread)||threads.set(r.thread,{title:r.text,from:at,to:at}).get(r.thread),x=oldTurn(r)
   t.to=Math.max(t.to,ended)
   if(!addTurn(r.id,r.thread,space,at,ended,x.status,{text:r.text,files:[]},x.text,x.error))continue
   addMessages(r.thread,space,r.id,at,r.text,x.said);n++
  }
  for(const [id,t] of threads){addThread(id,space,t.title,t.from,t.to);if(since)q('UPDATE brain_threads SET updated=MAX(updated,?) WHERE id=?').run(t.to,id)}
  return n
 },true)
 once('drawings',path.join(store.folder,'agent-state','documents.sqlite'),old=>{
  const files=[],now=Date.now(),thread='earlier_drawings'
  for(const r of old.prepare("SELECT id,name,content,words,at FROM documents WHERE scope='owner' ORDER BY at").iterate()){
   let pages=[];try{pages=JSON.parse(r.words)}catch{}
   const id='fl_old_'+r.id,bytes=Buffer.from(r.content||[])
   q('INSERT OR IGNORE INTO brain_files(id,space,thread,name,kind,size,text,bytes,at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,'private',thread,r.name,'pdf',bytes.length,pages.map((t,i)=>'第 '+(i+1)+' 页\n'+t).join('\n\n').slice(0,2000000),bytes,r.at||now)
   files.push({id,name:r.name,kind:'pdf'})
  }
  if(files.length){
   const said='以前放进资料库的图纸',text='旧版本资料库里的 '+files.length+' 份图纸都搬到这个对话里了，原件和里面的字都在。要查图号、找内容，直接说。'
   addThread(thread,'private',said,now,now);addTurn(thread+'_1',thread,'private',now,now,'done',{text:said,files},text,null)
   addMessages(thread,'private',thread+'_1',now,said+'：'+files.map(f=>f.name+'（编号 '+f.id+'）').join('、'),text)
  }
  return files.length
 })
 if(Object.keys(brought).length)log?.info('bring-earlier',brought)
 return brought
}
export const migrationInfo=target=>{try{return JSON.parse(readFileSync(path.join(target,'migration.json'),'utf8'))}catch{return null}}
// The last failed copy from the old folder, while it has not succeeded since: {from, at, why} or null.
export const migrationFailed=target=>{try{return JSON.parse(readFileSync(path.join(target,FAILED),'utf8'))}catch{return null}}
