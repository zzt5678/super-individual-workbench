// Local-only exported chat ingestion. It never creates an AI queue item, even for a format we cannot parse.
import {join,relative,sep} from 'node:path'
import {lstatSync,mkdirSync,realpathSync,accessSync,constants} from 'node:fs'
import {createHash} from 'node:crypto'
import {ChatParse} from './chat-parse.mjs'
import {watchPathProblem,scanDir,readInside,cleanWatchPath,WATCH_MAX} from './watch.mjs'
import {fail} from './http.mjs'
import {today} from './domain.mjs'

const stamp=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const key=id=>'deploy.wechat.'+id
function inspect(name,bytes,day){
 if(ChatParse.unreadable(name,bytes)||bytes.subarray(0,16).toString('ascii').startsWith('SQLite format 3'))return null
 const text=ChatParse.decode(bytes)
 if(!text.trim()||text.includes('\0'))return null
 const p=ChatParse.parse(text,{day})
 if(!p.messages.length||!p.speakers.length||p.confidence<0.5||['plain','table'].includes(p.format))return null
 return {text,format:p.label||p.format,count:p.messages.length}
}
export function chatInstaller({store,watch,chat,home}){
 const base=realpathSync.native(home)
 const list=()=>watch.list().dirs.filter(d=>d.localOnly).map(({id,path,on,pending,settling,error,skippedCount,lastScan})=>
  ({id,path,on,pending,settling,error,skippedCount,lastScan,...store.setting(key(id),{})}))
 function check(input,day=today()){
  const raw=cleanWatchPath(input,base),path=raw||join(base,'Studio-WeChat-Exports')
  if(/^[/\\]{2}/.test(path))throw fail(400,'请选择这台电脑上的导出文件夹')
  if(watch.dirs().length>=WATCH_MAX)throw fail(409,'文件夹名额已满，请先在设置中移除不用的文件夹')
  let create=false
  try{
   const s=lstatSync(path)
   if(s.isSymbolicLink())throw fail(400,'请选择导出文件夹本身，不能选快捷方式')
  }catch(e){
   if(e.status)throw e
   if(raw||e.code!=='ENOENT')throw fail(400,'找不到文件夹，请核对位置。也可以留空创建专用目录')
   try{accessSync(base,constants.W_OK)}catch{throw fail(403,'当前用户目录无法写入')}
   create=true
  }
  if(create)return {path,create,count:0,settling:0,skipped:0,sample:0,formats:[],fingerprint:stamp([path,create])}
  const r=watchPathProblem(path,{home:base,dataDir:store.folder,dirs:watch.dirs()})
  if(r.why)throw fail(400,r.why)
  const rel=relative(base,r.real).split(sep)
  if(rel.length===1&&/^(?:desktop|documents|downloads|library|appdata|pictures|文档|桌面|下载)$/i.test(rel[0])||rel.some(x=>x.startsWith('.')&&x!=='..'))throw fail(400,'请选择专门放导出记录的子文件夹')
  const st=lstatSync(r.real)
  const q=scanDir(r.real,{settle:watch.settle,localOnly:true})
  if(q.error||q.truncated||q.skipped.some(s=>s.rel==='.'))throw fail(400,'文件夹打不开或内容过多，请选更具体的导出文件夹')
  const formats=new Set(),samples=[]
  let budget=8*1024*1024,sample=0
  for(const f of q.files.slice(0,5)){
   if(f.size>budget)continue
   budget-=f.size
   try{
    const got=readInside(r.real,f.rel)
    if(got.links!==1)continue
    const parsed=inspect(f.rel,got.bytes,day)
    samples.push(createHash('sha256').update(got.bytes).digest('hex'))
    if(parsed){formats.add(parsed.format);sample+=parsed.count}
   }catch{throw fail(409,'抽查时文件发生变化或无法读取，请稍后再检查')}
  }
  if(!q.files.length&&!q.settling.length&&q.skipped.length)throw fail(400,'没有可读的明文导出文件。请另选存放 TXT、CSV、JSON 或 HTML 聊天导出的目录')
  if(q.files.length&&samples.length===q.files.length&&!sample&&!q.settling.length)throw fail(400,'没有识别出带说话人的聊天记录，请检查导出格式。原件没有改动')
  return {path:r.real,create:false,count:q.files.length,settling:q.settling.length,skipped:q.skipped.length,sample,formats:[...formats],
   fingerprint:stamp([r.real,st.dev,st.ino,q.files,q.settling,samples])}
 }
 let closed=false,running=null
 async function importNew(day){
  const pending=watch.pending('private',true)
  let budget=60*1024*1024
  for(const f of pending.slice(0,30)){
   if(closed||budget<f.size)break
   budget-=f.size
   let file
   try{file=watch.open(f.id,true)}catch{continue}
   const k=key(f.dir),stats=store.setting(k,{fresh:0,added:0,duplicates:0,unread:0,filesDone:0})
   let note='',batch=''
   try{
    const parsed=inspect(f.rel,file.bytes,day)
    if(!parsed){note='格式未识别，已跳过';stats.unread++}
    else{
     const out=await chat.importText('private',day,{text:parsed.text,source:'chat',file:f.rel.split('/').pop(),name:'微信导出',remember:false,freshOnly:true},{route:''})
     batch=out.batch.id;stats.fresh+=out.fresh;stats.added+=out.added;stats.duplicates+=out.duplicates
     note='本机已整理';stats.filesDone++
    }
   }catch(e){
    if(e.extra?.code==='duplicate'){stats.duplicates+=e.extra.duplicates||0;note='没有新消息'}
    else if(e.extra?.code==='ignored'){stats.unread++;note='所有说话人已忽略'}
    else {stats.problem='有文件暂未导入。请在模型空闲、文件写完后重试';store.setSetting(k,stats);continue}
   }
   if(closed)return
   watch.mark(f.id,{status:'done',batch,note})
   if(watch.dirs().some(d=>d.id===f.dir))store.setSetting(k,{...stats,problem:'',updated:Date.now()})
  }
 }
 function tick(day=today()){
  if(closed)return Promise.resolve()
  if(!running)running=importNew(day).finally(()=>{running=null})
  return running
 }
 async function install(preview,day=today()){
  const current=check(preview.create?'':preview.path,day)
  if(current.fingerprint!==preview.fingerprint)throw fail(409,'文件夹或导出内容有变化，请重新检查后再接入')
  if(current.create)mkdirSync(current.path,{mode:0o700})
  const d=watch.add(current.path,'微信导出',{localOnly:true})
  if(d.error){watch.remove(d.id);throw fail(409,'读取失败，已取消接入。请检查文件夹权限')}
  try{if(running)await running;await tick(day)}catch{throw fail(409,'已接入，读取中断。可在下方重新扫描或停止接入')}
  return list().find(x=>x.id===d.id)
 }
 async function control(id,action,day=today()){
  if(!list().some(d=>d.id===id))throw fail(404,'此文件夹已停止接入')
  if(action==='detach'){watch.remove(id);store.setSetting(key(id),null)}
  else if(action==='pause')watch.update(id,{on:false})
  else if(action==='resume'||action==='sync'){
   if(action==='sync'&&!list().find(d=>d.id===id).on)throw fail(409,'请先恢复接入')
   watch.update(id,{on:true})
   if(running)await running
   await tick(day)
  }else throw fail(400,'请选择有效操作')
 }
 return {check,install,tick,list,control,close(){closed=true}}
}
