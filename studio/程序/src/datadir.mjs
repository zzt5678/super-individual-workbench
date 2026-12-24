// Stable per-user data location and the one-time copy from the old folder next to the program.
import {backup,DatabaseSync} from 'node:sqlite'
import {existsSync,mkdirSync,statSync,writeFileSync,chmodSync,readFileSync,openSync,closeSync,rmSync,renameSync} from 'node:fs'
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
const dbFiles=f=>[f,f+'-wal',f+'-shm']
// Copies (never moves) an old database into `target` when target has none yet. Keeps a separate
// pre-migration backup and leaves a note in the old folder. Returns what happened.
// A failed copy leaves migration-failed.json behind. While the new database is still untouched (or
// was only created empty after the failure), the next start tries again instead of settling on it.
export async function migrateLegacy({target,legacy,log}){
 const marker=path.join(target,'migration.json'),failedFile=path.join(target,FAILED),dbFile=path.join(target,'studio.sqlite')
 const from=pickLegacy(legacy.filter(d=>path.resolve(d)!==path.resolve(target)))
 if(existsSync(dbFile)){
  if(existsSync(marker)||!from||!untouched(dbFile))return {migrated:false,reason:'exists'}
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
 rmSync(failedFile,{force:true})
 writeFileSync(marker,JSON.stringify({from,at:new Date().toISOString(),spaces:summary.spaces,files:summary.files,...(summary.warn?{warn:summary.warn}:{})},null,1),{mode:0o600})
 try{writeFileSync(path.join(from,'已迁移到新位置.txt'),'这里的数据已复制到：\n'+target+'\n工作台以后只读写新位置。这个旧文件夹没有删除，确认新位置一切正常后可以自行删除。\n')}catch{}
 log?.info('migrate',{from,target,files:summary.files})
 return {migrated:true,from,safety}
}
export const migrationInfo=target=>{try{return JSON.parse(readFileSync(path.join(target,'migration.json'),'utf8'))}catch{return null}}
// The last failed copy from the old folder, while it has not succeeded since: {from, at, why} or null.
export const migrationFailed=target=>{try{return JSON.parse(readFileSync(path.join(target,FAILED),'utf8'))}catch{return null}}
