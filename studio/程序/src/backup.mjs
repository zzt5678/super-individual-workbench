// Automatic, verified, WAL-safe backups with a 14-day + 8-week retention policy, restore and import.
import {backup as sqliteBackup,DatabaseSync} from 'node:sqlite'
import {mkdirSync,readdirSync,statSync,renameSync,rmSync,copyFileSync,chmodSync,existsSync,writeFileSync} from 'node:fs'
import {join,isAbsolute,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {auditState} from './verify.mjs'
import {stamp,checkCopy,integrity} from './datadir.mjs'
import {SPACES} from './store.mjs'
import {ensure} from './domain.mjs'
// An exported file carries no attachments. References to pictures and files this computer does not have
// become empty placeholders (the file name stays, marked missing), so the imported data passes the same
// checks as everything else and later backups keep working. Pure; returns a new state.
export function withoutMissingFiles(state,have){
 const s=structuredClone(state),gone=id=>typeof id==='string'&&id.startsWith('blob_')&&!have.has(id)
 for(const p of s.people||[])if(gone(p.avatar)){p.avatar='';p.avatarType=''}
 for(const p of s.projects||[])if(gone(p.cover)){p.cover='';delete p.coverType}
 for(const a of s.assets||[]){
  if(gone(a.file)){a.file='';a.missingFile=true}
  if(gone(a.preview)){a.preview='';a.previewType=''}
 }
 for(const x of s.dispatch?.work||[])for(const r of [x.submission,...(x.history||[]).map(h=>h?.submission)].filter(Boolean)){
  if(gone(r.file)){r.file='';r.missingFile=true}
  if(Array.isArray(r.files))r.files=r.files.filter(f=>!gone(f?.id)).map(f=>gone(f.thumb)?(({thumb,...rest})=>rest)(f):f)
 }
 return s
}
// Backups are single self-contained files: switch the copy out of WAL mode before anyone reads it.
export function seal(file){const d=new DatabaseSync(file);try{d.exec('PRAGMA journal_mode=DELETE')}finally{d.close()}}
export const REASONS=['startup','daily','manual','pre-restore','pre-import','pre-migrate','pre-upgrade','uploaded']
const namePattern=new RegExp('^studio-(\\d{8})-(\\d{6})-('+REASONS.join('|')+')(?:-([a-f0-9]{4}))?\\.sqlite$')
export function parseBackup(name){
 const m=namePattern.exec(name)
 if(!m||!REASONS.includes(m[3]))return null
 const [y,mo,d]=[m[1].slice(0,4),m[1].slice(4,6),m[1].slice(6)].map(Number),[h,mi,s]=[m[2].slice(0,2),m[2].slice(2,4),m[2].slice(4)].map(Number)
 return {name,at:new Date(y,mo-1,d,h,mi,s).getTime(),reason:m[3]}
}
const dayKey=t=>{const d=new Date(t);return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()}
const weekKey=t=>{const d=new Date(t);d.setHours(0,0,0,0);d.setDate(d.getDate()-(d.getDay()+6)%7);return dayKey(d.getTime())}
// Which backups to keep: everything from the last `recentHours` (at most `recentMax`), the newest
// of each of the last `days` days, and the newest of each of the most recent `weeks` weeks. The copies made before
// an update stay on top of that, the newest `upgrades` of them.
export function retain(items,now,{days=14,weeks=8,recentHours=24,recentMax=12,upgrades=3}={}){
 const keep=new Set(items.filter(x=>x.reason==='pre-upgrade').sort((a,b)=>b.at-a.at).slice(0,upgrades).map(x=>x.name)),seenDays=new Set(),seenWeeks=new Set()
 let recent=0
 for(const it of [...items].sort((a,b)=>b.at-a.at)){
  const age=now-it.at
  if(age<recentHours*36e5&&recent<recentMax){keep.add(it.name);recent++}
  const d=dayKey(it.at),w=weekKey(it.at)
  if(age<days*864e5&&!seenDays.has(d)){seenDays.add(d);keep.add(it.name)}
  if(!seenWeeks.has(w)&&seenWeeks.size<weeks){seenWeeks.add(w);keep.add(it.name)}
 }
 return keep
}
// The first start of another edition: the records as the earlier one left them are set aside, whole and checked, before
// this one writes anything. Runs in one go (VACUUM INTO), so nothing can come in between. Returns the name of the copy,
// '' when none is needed and null when it could not be made.
// 1.8 knows nothing of app.version, but like every edition it writes backup.last anew when it starts, without `edition`:
// that is how a time spent back in 1.8 shows. settled() says that this edition really runs; a start that finds its port
// taken never gets there, and the next one makes no second copy of the same records.
const EDITION=2
const filled=(store,t,what='COUNT(*)')=>{try{return store.db.prepare('SELECT '+what+' AS n FROM '+t).get().n||0}catch{return 0}}
export function beforeUpgrade({store,version,log,now=()=>Date.now()}){
 const dir=join(store.folder,'backups'),last=store.setting('backup.last',null)
 // Half a copy of a start that was cut off. One that is being written right now, by 1.8 perhaps, is younger.
 for(const d of [dir,store.setting('backup.extraDir','')].filter(Boolean))try{for(const f of readdirSync(d))if(/^\.studio-.*\.partial(?:-journal|-wal|-shm)?$/.test(f)&&now()-statSync(join(d,f)).mtimeMs>36e5)rmSync(join(d,f),{force:true})}catch{}
 if(store.setting('app.version','')===version&&(!last||last.edition===EDITION))return ''
 const name='studio-'+stamp(new Date(now()))+'-pre-upgrade-'+randomBytes(2).toString('hex')+'.sqlite',tmp=join(dir,'.'+name+'.partial')
 const revs=SPACES.map(k=>store.rev(k)),brought=[['chat_batches'],['chat_batches','MAX(at)'],['files'],['files','MAX(created)']].map(x=>filled(store,...x)),talked=['brain_turns','brain_notes','brain_files','brain_routines'].map(t=>filled(store,t)),mark=[version,...revs,...brought].join(' '),kept=store.setting('app.before',null)
 if(![...revs,...brought,...talked].some(n=>n>0)||kept?.mark===mark&&existsSync(join(dir,kept.name)))return ''
 try{
  mkdirSync(dir,{recursive:true,mode:0o700});store.db.prepare('VACUUM INTO ?').run(tmp);chmodSync(tmp,0o600);integrity(tmp)
  // Clicked twice while a big file was being copied: whoever is done first keeps his, the other one is the same.
  const first=store.tx(()=>{const k=store.setting('app.before',null);if(k?.mark===mark&&existsSync(join(dir,k.name)))return k.name;renameSync(tmp,join(dir,name));store.setSetting('app.before',{mark,name});return ''})
  if(first){rmSync(tmp,{force:true});return first}
  log?.info('backup',{name,reason:'pre-upgrade',version})
  return name
 }catch(e){for(const f of [tmp,tmp+'-journal'])try{rmSync(f,{force:true})}catch{};log?.error('backup-failed',e,{reason:'pre-upgrade'});try{store.setSetting('app.version',null)}catch{};return null}   // no room for it: the work goes on, and the next start tries again
}
export function settled({store,version}){
 const last=store.setting('backup.last',null)
 store.setSetting('app.version',version);if(last&&last.edition!==EDITION)store.setSetting('backup.last',{...last,edition:EDITION})
}
export function createBackups({store,log,now=()=>Date.now(),onRestore=()=>{}}){
 const dir=join(store.folder,'backups')
 const extraDir=()=>store.setting('backup.extraDir','')
 let running=null,reading=''
 const scan=folder=>{
  try{return readdirSync(folder).map(parseBackup).filter(Boolean).map(b=>({...b,size:statSync(join(folder,b.name)).size}))}catch{return []}
 }
 function list(){
  const main=scan(dir).map(b=>({...b,where:'main'}))
  const extra=extraDir()?scan(extraDir()).filter(b=>!main.some(m=>m.name===b.name)).map(b=>({...b,where:'extra'})):[]
  return [...main,...extra].sort((a,b)=>b.at-a.at).map(b=>({...b,at:new Date(b.at).toISOString()}))
 }
 const locate=name=>{
  ensure(parseBackup(name),'备份名称不对')
  for(const folder of [dir,extraDir()].filter(Boolean))if(existsSync(join(folder,name)))return join(folder,name)
  throw Error('找不到这份备份')
 }
 // spare: a copy that is about to be read goes on living even when its days are over.
 function prune(){
  let removed=0
  for(const folder of [dir,extraDir()].filter(Boolean)){
   const items=scan(folder),keep=retain(items,now())
   for(const b of items)if(!keep.has(b.name)&&b.name!==reading){rmSync(join(folder,b.name),{force:true});removed++}
  }
  return removed
 }
 // Online backup through SQLite's backup API (safe while the server keeps writing in WAL mode),
 // written under a temporary name, verified read-only, then renamed into place.
 async function create(reason='manual'){
  ensure(REASONS.includes(reason),'备份类型无效')
  while(running)await running.catch(()=>{})
  const job=(async()=>{
   mkdirSync(dir,{recursive:true,mode:0o700})
   const name='studio-'+stamp(new Date(now()))+'-'+reason+'-'+randomBytes(2).toString('hex')+'.sqlite'
   const tmp=join(dir,'.'+name+'.partial')
   try{
    await sqliteBackup(store.db,tmp)
    chmodSync(tmp,0o600)
    seal(tmp)
    // Only a damaged copy fails the backup; a business reference that does not line up is kept as a warning.
    const check=checkCopy(tmp)
    if(check.warn)log?.warn('backup-check',{name,msg:check.warn})
    renameSync(tmp,join(dir,name))
    let mirrored=false
    const extra=extraDir()
    if(extra){
     try{mkdirSync(extra,{recursive:true});copyFileSync(join(dir,name),join(extra,'.'+name+'.partial'));renameSync(join(extra,'.'+name+'.partial'),join(extra,name));mirrored=true}
     catch(e){log?.warn('backup-mirror',{msg:String(e.message).slice(0,200)})}
    }
    prune()
    const item={name,reason,at:new Date(parseBackup(name).at).toISOString(),size:statSync(join(dir,name)).size,files:check.files,mirrored,...(check.warn?{warn:check.warn}:{})}
    // extraOk: whether the second copy arrived, for the page (an unplugged disk, a moved folder).
    store.setSetting('backup.last',{edition:EDITION,name,at:item.at,ok:true,...(extra?{extraOk:mirrored}:{}),...(check.warn?{warn:check.warn}:{})})
    log?.info('backup',{name,reason,size:item.size,mirrored})
    return item
   }catch(e){
    for(const f of [tmp,tmp+'-journal',tmp+'-wal',tmp+'-shm'])rmSync(f,{force:true})
    // Keep when the last good one was made (at, name), but say plainly that the latest attempt failed.
    const prev=store.setting('backup.last')||{}
    store.setSetting('backup.last',{edition:EDITION,...(prev.at?{name:prev.name,at:prev.at}:{}),ok:false,failedAt:new Date(now()).toISOString(),why:String(e?.message||'').slice(0,160)})
    log?.error('backup-failed',e,{reason})
    throw Error('备份没有完成，原数据没有改动')
   }
  })()
  running=job
  try{return await job}finally{if(running===job)running=null}
 }
 const pending=()=>running
 // Highest revision ever used by a space, so that restored data always moves forward.
 const nextRev=(space,candidate)=>Math.max(store.rev(space),candidate,store.db.prepare('SELECT COALESCE(MAX(rev),0) AS r FROM journal WHERE space=?').get(space).r)+1
 // Restores the business tables from a verified backup. Sessions, devices, settings and the
 // journal stay. A safety backup of the current data is taken first.
 async function restore(name){
  const file=locate(name);let src
  reading=name
  try{
  integrity(file)
  const safety=await create('pre-restore')
  src=new DatabaseSync(file,{readOnly:true})
  store.busy='正在恢复备份，请稍等几秒再保存'
   const revs={}
   store.tx(()=>{
    for(const t of store.tables.filter(t=>t.kind==='content')){
     const mine=store.db.prepare('SELECT name FROM pragma_table_info(?)').all(t.name).map(c=>c.name)
     const theirs=new Set(src.prepare('SELECT name FROM pragma_table_info(?)').all(t.name).map(c=>c.name))
     const cols=mine.filter(c=>theirs.has(c))
     if(!cols.length)continue
     if(t.name==='snapshots')continue
     store.db.exec('DELETE FROM '+t.name)
     const ins=store.db.prepare('INSERT INTO '+t.name+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')')
     for(const row of src.prepare('SELECT '+cols.join(',')+' FROM '+t.name).iterate())ins.run(...cols.map(c=>row[c]))
    }
    for(const space of SPACES){
     const row=src.prepare('SELECT rev,data FROM snapshots WHERE space=?').get(space)
     const data=JSON.parse(row.data),rev=nextRev(space,row.rev)
     data.rev=rev
     store.record(space,rev,{actor:'owner',via:'restore',command:{type:'restore',backup:name,from:row.rev}})
     store.db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=?').run(rev,JSON.stringify(data),space)
     revs[space]=rev
    }
    // The firm's name and look, how the boss is addressed, packs from a file: a new computer has none of these yet, or
    // only what its first card asked for. What is filled in here stays; what is blank comes back from the backup.
    if(src.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings'").get())for(const k of ['brand','desk.prefs','brain.packs']){
     const r=src.prepare('SELECT value FROM settings WHERE key=?').get(k),here=store.setting(k,null)
     if(!r||here!==null&&k==='brain.packs')continue
     let old;try{old=JSON.parse(r.value)}catch{continue}
     // How much is done without asking is said on this computer itself, not brought along by a file.
     if(k==='desk.prefs')delete old?.trust
     const value=JSON.stringify(here===null?old:{...old,...Object.fromEntries(Object.entries(here).filter(([,v])=>v!==''&&v!==null))})
     store.db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(k,value)
    }
    // Which talks of 1.8 are here already goes with the talks: a copy that has them brings its own list and times, or none.
    const has=n=>src.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(n)
    if(has('brain_turns')){
     if(!has('brain_earlier'))store.db.exec('DELETE FROM brain_earlier')
     for(const k of ['earlier.talks.private','earlier.talks.demo','earlier.drawings'])store.setSetting(k,JSON.parse(src.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value??'null'))
    }
    onRestore(store.db)
   })
   log?.info('restore',{name,safety:safety.name})
   return {restored:name,safety:safety.name,revs}
  }finally{store.busy='';reading='';src?.close()}
 }
 // Imports a state previously downloaded with 「导出」 into one space. Attachments are not part of
 // that file: references to files missing here are kept and counted so the owner knows.
 async function importState(space,state){
  ensure(SPACES.includes(space),'空间无效')
  ensure(state&&typeof state==='object'&&state.schema===2&&Array.isArray(state.projects),'这不是工作台导出的文件')
  const existing=new Set(store.db.prepare('SELECT id FROM files WHERE space=?').all(space).map(r=>r.id))
  const referenced=new Set(JSON.stringify(state).match(/blob_[A-Za-z0-9_-]+/g)||[])
  const missing=[...referenced].filter(id=>!existing.has(id))
  const placed=withoutMissingFiles(state,existing)
  auditState(placed,existing)
  const safety=await create('pre-import')
  const rev=nextRev(space,state.rev),data={...placed,rev}
  store.tx(()=>{
   store.record(space,rev,{actor:'import',via:'export-file',command:{type:'import-export',from:state.rev,missingFiles:missing.length}})
   store.db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=?').run(rev,JSON.stringify(data),space)
  })
  log?.info('import',{space,rev,missing:missing.length})
  return {space,rev,missingFiles:missing.length,safety:safety.name}
 }
 // Adopts an uploaded .sqlite (already streamed to `tmp`) as a backup after verifying it.
 function adopt(tmp){
  try{seal(tmp);checkCopy(tmp)}catch(e){rmSync(tmp,{force:true});throw Error('这个文件不是完整的工作台备份：'+e.message)}
  mkdirSync(dir,{recursive:true,mode:0o700})
  const name='studio-'+stamp(new Date(now()))+'-uploaded-'+randomBytes(2).toString('hex')+'.sqlite'
  renameSync(tmp,join(dir,name));chmodSync(join(dir,name),0o600)
  return {name,reason:'uploaded',at:new Date(parseBackup(name).at).toISOString(),size:statSync(join(dir,name)).size}
 }
 function setExtraDir(value){
  if(!value){store.setSetting('backup.extraDir',null);return ''}
  ensure(typeof value==='string'&&value.length<1000&&isAbsolute(value),'请填写完整的文件夹路径')
  const folder=resolve(value)
  ensure(resolve(folder)!==resolve(dir),'这是默认备份位置，请另选一个文件夹')
  try{mkdirSync(folder,{recursive:true});const probe=join(folder,'.studio-write-test');writeFileSync(probe,'ok');rmSync(probe)}
  catch{throw Error('这个文件夹不能写入，请换一个')}
  store.setSetting('backup.extraDir',folder)
  return folder
 }
 const last=()=>store.setting('backup.last',null)
 const ageMs=()=>{const l=last();return l?.at?now()-Date.parse(l.at):Infinity}
 return {dir,list,create,restore,importState,adopt,prune,locate,setExtraDir,extraDir,last,ageMs,pending,policy:{days:14,weeks:8}}
}
