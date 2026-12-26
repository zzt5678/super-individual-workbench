// 聊天记录文件夹 (SPEC3 1): folders outside the workbench that some other tool refreshes every day with exported
// chat logs. The workbench only reads them: nothing here ever writes, moves, renames or deletes anything in them.
// Settings `watch.dirs` = [{id, path (realpath), label, on}], at most 5; only the boss (installation key or the
// boss's own session on this computer) can change them, never a connection of 「连接我的 AI」.
// A scan walks each folder (read only), and registers every readable file in `watch_files`. A file whose size or
// time changed is hashed again; only a changed hash means new content, which becomes a job `watch:<row id>` in 待处理
// (queue.mjs imports it the same way as a file in the 收件夹, keeping only the messages never seen before).
import {readdirSync,lstatSync,statSync,realpathSync,openSync,fstatSync,readSync,closeSync,constants} from 'node:fs'
import {join,isAbsolute,parse as parsePath,sep,basename} from 'node:path'
import {homedir} from 'node:os'
import {createHash,randomBytes} from 'node:crypto'
import {INBOX_EXTS,INBOX_MAX} from './queue.mjs'
import {fail} from './http.mjs'
export const WATCH_MAX=5,WATCH_DEPTH=6,WATCH_ENTRIES=5000
export const WATCH_EVERY=10*60*1000,WATCH_THROTTLE=30*1000
const SKIP_SHOWN=20
// Chat apps' own data folders (their databases): never read, only exported text files are.
const APP_DIR=/WeChat Files|xinWeChat|xwechat_files|Tencent Files|com\.tencent\./i
// Whole folders of apps' own data (one level above a chat app's folder): never read as a whole either.
const APP_ROOT=/(?:^|[\/\\])(?:Library(?:[\/\\](?:Containers|Group Containers|Application Support))?|AppData(?:[\/\\](?:Roaming|Local|LocalLow))?)$/i
// Names that make a line break or look like one: a file name is data and must stay on one line in the material.
export const ODD_NAME=/[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u
// The app folders by their exact names, for folders found inside the chosen folder.
const APP_NAME=/^(?:dingtalk|dingtalkmac|com\.alibaba\.dingtalk.*|lark|larkshell|feishu|com\.bytedance\..*|钉钉|飞书)$/i
const APP_DIR2=/^(?:dingtalk.*|com\.alibaba\.dingtalk.*|lark.*|feishu.*|com\.bytedance\..*|钉钉|飞书)$/i
const inside=(p,base)=>p===base||p.startsWith(base.endsWith(sep)?base:base+sep)
const realOr=p=>{if(!p)return '';try{return realpathSync.native(p)}catch{return String(p)}}
// Is this folder a chat app's own data folder? Pure (on the path text).
export function chatAppDir(p){
 const s=String(p||'')
 if(APP_DIR.test(s)||APP_ROOT.test(s.replace(/[\/\\]+$/,'')))return true
 const parts=s.split(/[\/\\]+/)
 return /[\/\\](?:Library|AppData|\.config)[\/\\]/i.test(s)&&parts.some(x=>APP_DIR2.test(x))
}
// What people actually paste: "C:\\…" from Windows 「复制为路径」, '/…' from a terminal drag, file:///… from a browser,
// ~/… from instructions. → the bare path text (pure; never touches the disk).
export function cleanWatchPath(raw,home=homedir()){
 let p=String(raw??'').trim()
 const q=/^(['"\u201c\u2018])(.*)(['"\u201d\u2019])$/s.exec(p)
 if(q)p=q[2].trim()
 if(/^file:\/\//i.test(p)){try{const u=new URL(p);p=decodeURIComponent(u.pathname);if(/^\/[A-Za-z]:[\/\\]/.test(p))p=p.slice(1)}catch{}}
 if(home&&(p==='~'||/^~[\/\\]/.test(p)))p=home+p.slice(1)
 return p
}
// Checks a folder the boss wants read. → {why:'' , real} or {why:'人话原因'}. Looks at the disk (realpath, stat).
export function watchPathProblem(raw,{home=homedir(),dataDir='',dirs=[]}={}){
 if(typeof raw!=='string'||!raw.trim())return {why:'请贴上文件夹的完整位置'}
 const p=cleanWatchPath(raw,home)
 if(p.length>1000)return {why:'位置太长了，请核对'}
 if(!isAbsolute(p))return {why:'请贴完整的位置（Mac 上从 / 开头，Windows 上从 C:\\ 这样的盘符开头）'}
 let real
 try{real=realpathSync.native(p)}catch{return {why:'找不到这个文件夹，请核对位置'}}
 let st
 try{st=statSync(real)}catch{return {why:'这个文件夹打不开，请检查权限'}}
 if(!st.isDirectory())return {why:'这是一个文件，不是文件夹；请贴它所在的文件夹'}
 if(real===parsePath(real).root)return {why:'不能读整个磁盘，请选具体存放聊天记录的那个文件夹'}
 const H=realOr(home)
 if(H&&real===H)return {why:'不能读整个用户文件夹，请选里面具体存放聊天记录的那个文件夹'}
 const D=realOr(dataDir)
 if(D&&inside(real,D))return {why:'这是工作台自己的数据文件夹（或在它里面），不能当聊天记录文件夹'}
 if(D&&inside(D,real))return {why:'这个文件夹里包含工作台自己的数据，请选更具体的聊天记录文件夹'}
 if(chatAppDir(real))return {why:'这是聊天软件自己的数据位置。工作台不读聊天软件的数据库，只读导出的文字文件；请让导出工具把文件导出到别的文件夹，再选那个文件夹'}
 const same=dirs.find(d=>d.path===real)
 if(same)return {why:'这个文件夹已经加过了（「'+same.label+'」）'}
 const over=dirs.find(d=>inside(real,d.path)||inside(d.path,real))
 if(over)return {why:'和已经在读的「'+over.label+'」重叠了（一个在另一个里面），同一批文件不用读两遍'}
 if(dirs.length>=WATCH_MAX)return {why:'最多加 '+WATCH_MAX+' 个文件夹，先移除一个不用的'}
 return {why:'',real}
}
const extOf=name=>(/\.([A-Za-z0-9]{1,6})$/.exec(name)||[])[1]?.toLowerCase()||''
// Walks one folder, read only. → {files:[{rel,size,mtime}], skipped:[{rel,why}], settling:[rel], truncated, error?}.
// Names starting with a dot are passed over; links (to files or folders) are never followed.
export function scanDir(root,{settle=20,now=Date.now(),localOnly=false}={}){
 const files=[],skipped=[],settling=[]
 let seen=0,truncated=false
 let st
 try{st=lstatSync(root)}catch{return {files,skipped,settling,truncated,error:'文件夹不见了（被移走、改名或者移动硬盘没接上）'}}
 if(st.isSymbolicLink()||!st.isDirectory())return {files,skipped,settling,truncated,error:'这个位置现在不是一个文件夹了'}
 function walk(abs,prefix,level){
  let names
  try{names=readdirSync(abs).sort()}catch{skipped.push({rel:prefix||'.',why:'文件夹打不开（没有权限）'});return}
  for(const name of names){
   if(truncated)return
   if(++seen>WATCH_ENTRIES){truncated=true;return}
   if(name.startsWith('.'))continue
   const rel=prefix?prefix+'/'+name:name,p=join(abs,name)
   if(ODD_NAME.test(name)){skipped.push({rel:rel.replace(new RegExp(ODD_NAME.source,'gu'),' '),why:'名字里有换行等特殊字符，没读；请让导出工具用普通的名字'});continue}
   let s
   try{s=lstatSync(p)}catch{continue}
   if(s.isSymbolicLink()){skipped.push({rel,why:'是快捷方式（链接），不跟过去读'});continue}
   if(s.isDirectory()){
    // A chat app's own data folder inside the chosen folder (e.g. 文档/WeChat Files): never read (SPEC3 1.1).
    if(chatAppDir(p)||APP_NAME.test(name)){skipped.push({rel:rel+'/',why:'是聊天软件自己的数据位置，不读；工作台只读导出的文字文件'});continue}
    if(level>=WATCH_DEPTH)skipped.push({rel:rel+'/',why:'文件夹太深（超过 '+WATCH_DEPTH+' 层），没往里看'})
    else walk(p,rel,level+1)
    continue
   }
   if(!s.isFile()){skipped.push({rel,why:'不是普通文件'});continue}
   if(localOnly&&(s.nlink!==1||!['txt','csv','html','htm','json','jsonl','ndjson'].includes(extOf(name)))){skipped.push({rel,why:'仅接受独立的聊天导出文件'});continue}
   if(!INBOX_EXTS.includes(extOf(name))){skipped.push({rel,why:'类型不支持（只读 '+INBOX_EXTS.join('、')+'）'});continue}
   if(s.size>INBOX_MAX){skipped.push({rel,why:'超过 30 MB'});continue}
   if(!s.size){skipped.push({rel,why:'空文件'});continue}
   if(settle>0&&now-Math.floor(s.mtimeMs)<settle*1000){settling.push(rel);continue}
   files.push({rel,size:s.size,mtime:Math.floor(s.mtimeMs)})
  }
 }
 walk(root,'',1)
 return {files,skipped,settling,truncated}
}
// Reads one file without following links and without changing it. → {bytes,size,mtime} or throws.
export function readOnly(file,maxBytes=INBOX_MAX){
 const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
 try{
  const st=fstatSync(fd)
  if(!st.isFile())throw Error('不是普通文件')
  if(st.size>maxBytes)throw Error(maxBytes===INBOX_MAX?'超过 30 MB':'读取时文件变大，请重新检查')
  const buf=Buffer.alloc(st.size)
  let off=0
  while(off<st.size){const n=readSync(fd,buf,off,st.size-off,off);if(!n)break;off+=n}
  return {bytes:off<st.size?buf.subarray(0,off):buf,size:st.size,mtime:Math.floor(st.mtimeMs),ino:st.ino,dev:st.dev,links:st.nlink}
 }finally{closeSync(fd)}
}
// Reads <root>/<rel> only when no part of the way is a link and the file really is inside root (checked before
// and after opening, so a folder swapped for a link in between is caught). root is the folder's saved realpath.
export function readInside(root,rel,maxBytes=INBOX_MAX){
 const parts=String(rel).split('/')
 let p=root
 const r0=lstatSync(root)
 if(r0.isSymbolicLink()||!r0.isDirectory()||realpathSync.native(root)!==root)throw Error('文件夹的位置变了')
 for(const x of parts.slice(0,-1)){p=join(p,x);const s=lstatSync(p);if(s.isSymbolicLink()||!s.isDirectory())throw Error('路上有快捷方式（链接）')}
 const file=join(root,...parts)
 const got=readOnly(file,maxBytes)
 const again=lstatSync(file)
 if(again.isSymbolicLink()||again.ino!==got.ino||again.dev!==got.dev||realpathSync.native(file)!==file)throw Error('文件的位置变了')
 return got
}
const oneLine=v=>String(v).replace(new RegExp(ODD_NAME.source,'gu'),' ')
const sha=b=>createHash('sha256').update(b).digest('hex')
// One scan reads at most this many bytes of changed files; the rest waits for the next scan (the service stays responsive).
export const WATCH_BUDGET=200*1024*1024
const relOk=rel=>typeof rel==='string'&&rel&&!rel.split('/').some(x=>!x||x==='.'||x==='..'||x.startsWith('.'))
export function createWatch({store,log=null,now=()=>Date.now(),home=homedir(),settle=Number(process.env.STUDIO_WATCH_SETTLE??20)}={}){
 const db=store.db,SPACE='private'
 if(!Number.isFinite(settle)||settle<0)settle=20
 // 'content': it goes with backups and comes back with a restore, together with the chat tables it points to.
 store.table({name:'watch_files',kind:'content',sql:"CREATE TABLE IF NOT EXISTS watch_files(id INTEGER PRIMARY KEY AUTOINCREMENT,space TEXT NOT NULL,dir TEXT NOT NULL,rel TEXT NOT NULL,size INTEGER NOT NULL,mtime INTEGER NOT NULL,sha TEXT NOT NULL,status TEXT NOT NULL,batch TEXT NOT NULL DEFAULT '',at INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '',UNIQUE(space,dir,rel))"})
 const last=new Map()   // dir id → {at, files, skipped, skippedCount, settling, error}
 let lastAll=0
 const dirs=()=>{const v=store.setting('watch.dirs',[]);return Array.isArray(v)?v.filter(d=>d&&typeof d.id==='string'&&typeof d.path==='string'):[]}
 const save=list=>store.setSetting('watch.dirs',list.length?list:null)
 const byId=id=>dirs().find(d=>d.id===id)
 const cleanLabel=(v,fallback)=>String(typeof v==='string'&&v.trim()?v:fallback).replace(/[\/\\\u0000-\u001f]/g,' ').trim().slice(0,40)||'聊天记录'
 const count=(dir,status)=>db.prepare('SELECT COUNT(*) AS n FROM watch_files WHERE space=? AND dir=? AND status=?').get(SPACE,dir,status).n
 function pub(d){
  const l=last.get(d.id)
  return {id:d.id,path:d.path,label:d.label,on:d.on!==false,...(d.localOnly?{localOnly:true}:{}),lastScan:l?.at?new Date(l.at).toISOString():null,files:l?.files??0,pending:count(d.id,'new'),skipped:(l?.skipped||[]).slice(0,SKIP_SHOWN),skippedCount:l?.skipped?.length||0,settling:l?.settling||0,...(l?.truncated?{truncated:true}:{}),...(l?.error?{error:l.error}:{})}
 }
 const list=()=>({dirs:dirs().map(pub)})
 function check(path,label){
  const r=watchPathProblem(path,{home,dataDir:store.folder,dirs:dirs()})
  if(r.why)throw fail(400,r.why,{field:'path'})
  return {path:r.real,label:cleanLabel(label,basename(r.real))}
 }
 // What reading this folder would find, without saving anything.
 function dryRun(path,label){
  const c=check(path,label),r=scanDir(c.path,{settle,now:now()})
  return {id:'',path:c.path,label:c.label,on:true,lastScan:null,files:r.files.length,pending:r.files.length,skipped:r.skipped.slice(0,SKIP_SHOWN),skippedCount:r.skipped.length,settling:r.settling.length,...(r.truncated?{truncated:true}:{}),...(r.error?{error:r.error}:{})}
 }
 function add(path,label,{localOnly=false}={}){
  const c=check(path,label)
  const d={id:'w_'+randomBytes(4).toString('hex'),path:c.path,label:c.label,on:true}
  if(localOnly){
   const st=lstatSync(c.path)
   d.localOnly=true;d.identity=st.dev+'-'+st.ino
  }
  save([...dirs(),d])
  log?.info?.('watch-add',{dirs:dirs().length})
  scanOne(d)
  return pub(d)
 }
 function update(id,v){
  const list=dirs(),d=list.find(x=>x.id===id)
  if(!d)throw fail(404,'找不到这个文件夹，请刷新')
  if(v&&'label' in v)d.label=cleanLabel(v.label,basename(d.path))
  if(v&&typeof v.on==='boolean')d.on=v.on
  save(list)
  if(d.on)scanOne(d)
  return pub(d)
 }
 function remove(id){
  const list=dirs()
  if(!list.some(x=>x.id===id))throw fail(404,'找不到这个文件夹，请刷新')
  save(list.filter(x=>x.id!==id))
  db.prepare('DELETE FROM watch_files WHERE space=? AND dir=?').run(SPACE,id)
  last.delete(id)
  log?.info?.('watch-remove',{dirs:dirs().length})
 }
 // Registers what changed in one folder. Only reads. A file still being written (changed within `settle`
 // seconds, or changing while it is read) waits for the next scan.
 function scanOne(d){
  const t=now()
  if(d.localOnly&&!matches(d)){
   last.set(d.id,{at:t,files:0,skipped:[],error:'导出文件夹已经更换，请重新选择'})
   return 0
  }
  const r=scanDir(d.path,{settle,now:t,localOnly:d.localOnly})
  if(!r.error){try{if(realpathSync.native(d.path)!==d.path)r.error='这个位置现在不是原来那个文件夹了（被换成了快捷方式），请移除后重新添加'}catch{}}
  if(!r.error&&chatAppDir(d.path))r.error='这是聊天软件自己的数据位置，不读'
  if(r.error)r.files=[]
  let fresh=0,budget=WATCH_BUDGET
  const settling=[...r.settling]
  if(!r.error){
   const get=db.prepare('SELECT * FROM watch_files WHERE space=? AND dir=? AND rel=?')
   for(const f of r.files){
    const row=get.get(SPACE,d.id,f.rel)
    if(row&&row.size===f.size&&row.mtime===f.mtime){if(row.status==='gone')db.prepare("UPDATE watch_files SET status='new',note='' WHERE id=?").run(row.id);continue}
    if(budget<f.size){settling.push(f.rel);continue}
    budget-=f.size
    let got
    try{got=readInside(d.path,f.rel)}catch(e){r.skipped.push({rel:f.rel,why:'读不了：'+String(e?.message||'').slice(0,60)});continue}
    if(got.size!==f.size||got.mtime!==f.mtime){settling.push(f.rel);continue}
    const h=sha(got.bytes)
    if(row&&row.sha===h){db.prepare("UPDATE watch_files SET size=?,mtime=?,status=CASE status WHEN 'gone' THEN 'new' ELSE status END WHERE id=?").run(f.size,f.mtime,row.id);continue}
    if(row)db.prepare("UPDATE watch_files SET size=?,mtime=?,sha=?,status='new',at=?,note='' WHERE id=?").run(f.size,f.mtime,h,t,row.id)
    else db.prepare("INSERT INTO watch_files(space,dir,rel,size,mtime,sha,status,batch,at,note) VALUES(?,?,?,?,?,?,'new','',?,'')").run(SPACE,d.id,f.rel,f.size,f.mtime,h,t)
    fresh++
   }
   // A file that is gone (deleted or renamed by the export tool) is no longer a job; what was imported stays.
   if(!r.truncated){
    const here=new Set([...r.files.map(f=>f.rel),...r.settling])
    for(const row of db.prepare("SELECT id,rel FROM watch_files WHERE space=? AND dir=? AND status='new'").all(SPACE,d.id))if(!here.has(row.rel))db.prepare("UPDATE watch_files SET status='gone',note='文件已经不在了' WHERE id=?").run(row.id)
   }
  }
  last.set(d.id,{at:t,files:r.files.length,skipped:r.skipped,settling:settling.length,truncated:r.truncated,error:r.error||(r.truncated?'条目太多，只看了前 '+WATCH_ENTRIES+' 个':'')})
  return fresh
 }
 function scan(){
  let fresh=0
  for(const d of dirs())if(d.on!==false){try{fresh+=scanOne(d)}catch(e){last.set(d.id,{at:now(),files:0,skipped:[],error:'没读成：'+String(e?.message||'').slice(0,80)})}}
  lastAll=now()
  if(fresh)log?.info?.('watch-scan',{fresh})
  return fresh
 }
 // Scans when the last scan is older than 30 seconds (get_queue, the page's 待处理 list).
 const maybeScan=()=>now()-lastAll>=WATCH_THROTTLE?scan():0
 // Files with new content in folders that are on, oldest first.
 function matches(d){
  try{const s=lstatSync(d.path);return s.isDirectory()&&!s.isSymbolicLink()&&realpathSync.native(d.path)===d.path&&d.identity===s.dev+'-'+s.ino}catch{return false}
 }
 function pending(space,localOnly=false){
  if(space!==SPACE)return []
  const on=new Map(dirs().filter(d=>d.on!==false&&!!d.localOnly===localOnly&&(!localOnly||matches(d))).map(d=>[d.id,d]))
  if(!on.size)return []
  return db.prepare("SELECT id,dir,rel,size,at FROM watch_files WHERE space=? AND status='new' ORDER BY at,id").all(SPACE).filter(r=>on.has(r.dir)).map(r=>({id:r.id,...(localOnly?{dir:r.dir}:{}),rel:oneLine(r.rel),size:r.size,label:on.get(r.dir).label,source:on.get(r.dir).label+'/'+oneLine(r.rel)}))
 }
 // One registered file, read now (read only). → {row, dir, source, bytes, sha} or throws a 4xx.
 function open(id,localOnly=false){
  const row=db.prepare('SELECT * FROM watch_files WHERE id=? AND space=?').get(Number(id),SPACE)
  if(!row)throw fail(404,'没有这件活，请用 get_queue 重新看',{code:'gone'})
  const d=byId(row.dir)
  if(!d||d.on===false)throw fail(409,'这个聊天记录文件夹已经移除或关掉了',{code:'done'})
  if(!!d.localOnly!==localOnly||localOnly&&!matches(d))throw fail(403,'请核对文件夹授权')
  if(row.status!=='new')throw fail(409,'这个文件的新内容已经读过了',{code:'done'})
  if(!relOk(row.rel))throw fail(400,'文件位置不对')
  if(ODD_NAME.test(row.rel))throw fail(400,'文件名里有特殊字符，不读')
  let got
  try{got=readInside(d.path,row.rel)}
  catch{db.prepare("UPDATE watch_files SET status='gone',note='文件已经不在了' WHERE id=?").run(row.id);throw fail(404,'「'+d.label+'/'+row.rel+'」已经不在了，或者路上换成了快捷方式（链接），没读',{code:'gone'})}
  if(localOnly&&(got.links!==1||!matches(d)))throw fail(409,'导出文件已替换，请重新检查')
  const h=sha(got.bytes)
  // What is read must be what the scan registered; a file changed since then waits for the next scan (hashed again then).
  if(h!==row.sha){db.prepare("UPDATE watch_files SET size=-1 WHERE id=?").run(row.id);throw fail(409,'「'+d.label+'/'+row.rel+'」刚刚变过，下一次读的时候再领（大约 30 秒后用 get_queue 再看）',{code:'changed'})}
  return {row,dir:d,source:d.label+'/'+row.rel,bytes:got.bytes,size:got.size,mtime:got.mtime,sha:h}
 }
 function mark(id,{status,batch='',note='',size,mtime,sha:h}){
  const row=db.prepare('SELECT * FROM watch_files WHERE id=?').get(Number(id));if(!row)return
  db.prepare('UPDATE watch_files SET status=?,batch=?,note=?,at=?,size=?,mtime=?,sha=? WHERE id=?').run(status,batch,String(note).slice(0,300),now(),size??row.size,mtime??row.mtime,h??row.sha,row.id)
 }
 return {list,dirs,add,update,remove,dryRun,scan,maybeScan,pending,open,mark,settle}
}
// Routes for the boss only (admin: installation key or the boss's session on this computer). A connection of
// 「连接我的 AI」 has no admin scope, so every one of these answers 403 to it: an AI cannot make the workbench
// read another folder.
export function registerWatch(routes,{watch,after=()=>{}}){
 const A=(m,p,h)=>routes.add(m,p,{need:'admin'},h)
 A('GET','/api/v1/watch',ctx=>ctx.send(200,watch.list()))
 A('POST','/api/v1/watch/scan',ctx=>{watch.scan();after();ctx.send(200,watch.list())})
 A('POST','/api/v1/watch',async ctx=>{
  const v=await ctx.json(8192)
  if(v?.dryRun===true)return ctx.send(200,{dir:watch.dryRun(v?.path,v?.label),dryRun:true})
  const dir=watch.add(v?.path,v?.label)
  after()
  ctx.send(201,{dir,...watch.list()})
 })
 A('POST','/api/v1/watch/:id',async ctx=>{const v=await ctx.json(4096);const dir=watch.update(ctx.params.id,v||{});if(dir.on)after();ctx.send(200,{dir,...watch.list()})})
 A('POST','/api/v1/watch/:id/remove',ctx=>{watch.remove(ctx.params.id);ctx.send(200,watch.list())})
}
