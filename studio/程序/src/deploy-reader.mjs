// Personal adapter. The installer's out-of-band binding identifies an already set-up read-only query tool.
// The browser cannot supply an executable, arguments, account ID or path. No refresh/capture operation.
import {execFile} from 'node:child_process'
import {readFileSync,realpathSync,lstatSync,existsSync} from 'node:fs'
import {createHash,randomBytes} from 'node:crypto'
import {join,relative,isAbsolute,sep} from 'node:path'
import {homedir} from 'node:os'
import {fail} from './http.mjs'
import {today} from './domain.mjs'
import {exact} from './managed-policy.mjs'

const bindingFile=new URL('../reader-binding.local.json',import.meta.url)
const token=()=>randomBytes(16).toString('hex')
const ttl=5*60*1000,limit=200
const problem=()=>fail(409,'当前查询工具不可用或版本已变，请在本机核对接入。未更改聊天工具或已有快照')
const clean=s=>typeof s==='string'?s.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,' ').trim().slice(0,80):''
const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
export function bindReader(root,home=homedir()){
 const base=realpathSync.native(home),dir=realpathSync.native(root),rel=relative(base,dir)
 if(!rel||rel.split(sep).includes('..')||isAbsolute(rel))throw problem()
 const hash=createHash('sha256')
 for(const file of ['manage.sh','manage.py','scripts/vault_cli.py']){
  const p=join(dir,file),s=lstatSync(p)
  if(realpathSync.native(p)!==p||!s.isFile()||s.size>2*1024*1024||s.mode&0o022)throw problem()
  hash.update(file).update('\0').update(readFileSync(p))
 }
 const py=realpathSync.native(join(dir,'.venv','bin','python'))
 if(!lstatSync(py).isFile())throw problem()
 hash.update(py)
 return {folder:rel,revision:hash.digest('hex')}
}
export function boundReader({home=homedir(),file=bindingFile}={}){
 if(!existsSync(file))return null
 let b,root
 try{
  if(!lstatSync(file).isFile())throw problem()
  b=JSON.parse(readFileSync(file,'utf8'))
  if(!exact(b,['folder','revision'])||typeof b.folder!=='string'||isAbsolute(b.folder)||b.folder.split(sep).includes('..'))throw problem()
  root=join(realpathSync.native(home),b.folder)
 }catch{return {query:async()=>{throw problem()}}}
 return {async query(args,signal){
  try{
   if(!['status','contacts','history'].includes(args[0]))throw problem()
   const checked=bindReader(root,home)
   if(checked.folder!==b.folder||checked.revision!==b.revision)throw problem()
   const raw=await new Promise((resolve,reject)=>{
    execFile(join(root,'manage.sh'),['query',...args],{cwd:root,windowsHide:true,timeout:20000,maxBuffer:4*1024*1024,signal,
     env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HOME:home,PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1'}},
     (err,stdout)=>err?reject(problem()):resolve(stdout))
   })
   return JSON.parse(raw,(name,v,c)=>['server_id','local_id'].includes(name)&&typeof v==='number'?c.source:v)
  }catch{throw problem()}
 }}
}
export function createReader({home,chat,reader=boundReader({home}),now=Date.now}){
 let choices=new Map(),scope=null,page=null,messageKeys=[],busy=false,clearTimer=null
 const ctrl=new AbortController()
 const forget=()=>{clearTimeout(clearTimer);page=scope=null;messageKeys=[];choices.clear()}
 const expire=()=>{clearTimeout(clearTimer);clearTimer=setTimeout(forget,ttl);clearTimer.unref()}
 const expired=()=>fail(409,'会话选择或预览已过期，请重新搜索')
 async function query(args){
  if(!reader||ctrl.signal.aborted)throw problem()
  try{return await reader.query(args,ctrl.signal)}catch{throw problem()}
 }
 async function status(){
  if(!reader)return {bound:false}
  const v=await query(['status'])
  if(v?.status!=='VERIFIED_SNAPSHOT_AVAILABLE'||typeof v.snapshot_captured_at!=='string'||!Number.isFinite(Date.parse(v.snapshot_captured_at)))throw fail(409,'没有已验证的本机快照，请先在原查询工具中核对状态')
  return {bound:true,at:new Date(v.snapshot_captured_at).toISOString()}
 }
 async function search(value){
  const name=clean(value)
  if(!name||name!==value.trim())throw fail(400,'请输入要找的联系人或群名')
  forget()
  const meta=await status()
  const data=await query(['contacts','--query='+name,'--limit','21','--format','json'])
  if(!Array.isArray(data?.contacts))throw problem()
  const results=[]
  for(const c of data.contacts.slice(0,20)){
   const username=c?.username,label=clean(c?.display_name)
   if(typeof username!=='string'||!/^[a-zA-Z0-9_@.][a-zA-Z0-9_@.-]{0,159}$/.test(username)||!label)continue
   const id=token()
   choices.set(id,{username,label,at:meta.at})
   results.push({id,label,group:!!c.is_group,note:clean(c.remark)===label?'':clean(c.remark)})
  }
  expire()
  return {...meta,results,more:data.contacts.length>20}
 }
 async function read(v){
  if(v.next){
   if(!page||page.id!==v.next||!page.more||!scope)throw expired()
   scope.offset+=limit
  }else{
   const target=choices.get(v.contact)
   if(!target)throw expired()
   if(!date(v.from)||!date(v.to)||v.from>v.to||v.to>today())throw fail(400,'请选择有效的起止日期，结束日期不晚于本机今天')
   scope={...target,from:v.from,to:v.to,offset:0}
  }
  const {username,label,at,from,to,offset}=scope
  page=null
  const check=async()=>{if((await status()).at!==at){forget();throw fail(409,'本机快照已更新，请重新确认会话和日期')}}
  await check()
  const data=await query(['history',username,'--start-time',from,'--end-time',to,'--type','text','--format','json','--limit',String(limit+1),'--offset',String(offset)])
  await check()
  if(!scope||data?.username!==username||!Array.isArray(data.messages)||data.messages.length>limit+1||data.count!==data.messages.length)throw problem()
  // The CLI returns the most recent rows, ordered oldest-first WITHIN each page.
  const keys=[]
  const messages=data.messages.slice(-limit).map(m=>{
   if(typeof m.time!=='string'||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(m.time)||m.time.slice(0,10)<from||m.time.slice(0,10)>to||
    typeof m.content!=='string'||m.local_type!==1)throw problem()
   const sid=String(m.server_id||'')
   const record=/^[1-9][0-9]{0,23}$/.test(sid)?['server',sid]:['local',m.local_id||'',m.time,m.sender_username||m.sender,m.content]
   keys.push(createHash('sha256').update(JSON.stringify(['chat-archive-v1',username,record])).digest('hex'))
   return {time:m.time,sender:clean(m.sender)||'未知成员',content:m.content}
  })
  messageKeys=keys
  page={id:token(),label,from,to,at,messages,more:data.messages.length>limit,offset}
  expire()
  return {page}
 }
 async function save(id,day){
  if(!page||!page.messages.length||page.id!==id||page.saved)throw expired()
  const p=page
  if(p.messages.some(m=>!m.content.trim()||m.content.length>20000))throw fail(409,'本页包含空消息或超长文字，未保存，请缩小日期范围')
  const text=JSON.stringify({messages:p.messages.map(m=>({date:m.time,from:m.sender,text:m.content}))})
  let result
  try{
   const r=await chat.importText('private',day,{text,source:'chat',name:'聊天工具 · '+p.label,remember:false,freshOnly:true},{route:'',messageKeys})
   result={fresh:r.fresh,duplicates:r.duplicates,added:r.added}
  }catch(e){
   if(e.extra?.code!=='duplicate')throw fail(409,'本机整理未完成，请检查文件格式或稍后重试')
   result={fresh:0,duplicates:e.extra.duplicates,added:0}
  }
  p.saved=true
  return result
 }
 async function run(action,v,day=today()){
  if(busy)throw fail(409,'上一项查询还在进行')
  if(!reader)throw fail(400,'此副本未绑定本机查询工具')
  busy=true
  try{
   if(action==='status'&&exact(v,[]))return await status()
   if(action==='search'&&exact(v,['name'])&&typeof v.name==='string')return await search(v.name)
   if(action==='read'&&(exact(v,['contact','from','to'])||exact(v,['next'])&&v.next))return await read(v)
   if(action==='save'&&exact(v,['id']))return await save(v.id,day)
   if(action==='forget'&&exact(v,[])){forget();return {}}
   throw fail(400,'请从本机查询页面操作')
  }finally{busy=false}
 }
 return {bound:!!reader,run,close(){ctrl.abort();forget()}}
}
