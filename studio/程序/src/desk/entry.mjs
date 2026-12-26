import {readFileSync,existsSync,realpathSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {demoData} from '../domain.mjs'
import {vocabulary} from './profile.mjs'
import {openJournal} from './journal.mjs'
import {personalClients} from './partner.mjs'
import {engine,messages} from './engine.mjs'
import {installedHost} from './alma.mjs'
import {conversationLink} from './link.mjs'
import {exact,ID} from './protocol.mjs'
import {createProject} from '../projects/archive/project.mjs'
import {pageCSP,scriptHashes} from '../pwa.mjs'
import {fail} from '../http.mjs'
export const readConfig=()=>{
 const url=new URL('../../conversation.local.json',import.meta.url)
 if(!existsSync(url))return null
 return {...JSON.parse(readFileSync(url,'utf8')),single:true,acceptance:false}
}
export function previousComponent(folder,home=homedir()){
 const old=join(home,'Library','Application Support','StudioWorkbench-MiniTest-1.6.1')
 const previous=join(old,'agent-state','archive')
 try{
  if(!existsSync(join(previous,'current.json'))||!existsSync(join(previous,'receipt.json'))||realpathSync.native(previous)!==previous||!lstatSync(previous).isDirectory())return null
  // Reuse only the local, verified installation. No earlier account, business DB or tokens are attached.
  return createProject({folder,existing:old,advisor:{choose:async()=>{throw Error('closed')}}})
 }catch{return null}
}
export function connectDesk({folder,config}){
 const journal=openJournal(folder)
 const link=config.link||config.ip&&conversationLink(folder,config)||null
 return {journal,link,check:config.acceptance===true}
}
const safe=(v,k='invalid')=>{if(!v)throw Error(k)}
function loadPage(){
 const read=f=>readFileSync(new URL('./'+f,import.meta.url),'utf8')
 const icons={}
 for(const key of ['plus','archive','x','clipboard-list','box','folder-kanban','users','layout-grid','settings-2','notebook-pen','panels-top-left','trash-2','chevron-down','sparkles','copy','pencil','undo-2','check','circle-check','arrow-up-right','link-2','refresh-cw','activity','swatch-book','clock-3','clipboard-check','book-open','settings','chevron-right']){
  const svg=readFileSync(new URL('../../icons/'+key+'.svg',import.meta.url),'utf8')
  if(/<script|onload=|href=|foreignObject/i.test(svg))throw Error('icon')
  icons[key]=svg.slice(svg.indexOf('<svg'))
 }
 const html=read('home.html').replace('/*desk-skin*/',()=>read('desk.css')).replace('/*desk-frontend*/',()=>'const glyphs='+JSON.stringify(icons)+';\n'+read('desk.js'))
 return {html,csp:pageCSP(scriptHashes(html))}
}
export function registerDesk(A,opts){
 const primary=registerWorkspace(A,{...opts,host:opts.host||installedHost()},'private')
 const demoStore={
  folder:opts.store.folder,
  tx:opts.store.tx,
  setting:(key,fallback)=>{
   if(key!=='desk.prefs')return opts.store.setting('demo.'+key,fallback)
   const {industry,staff,size,style}=opts.store.setting(key,{})
   const defaults=Object.fromEntries(Object.entries({industry,staff,size,style}).filter(([,v])=>v!==undefined))
   return opts.store.setting('demo.'+key,defaults)
  },
  setSetting:(key,value)=>opts.store.setSetting('demo.'+key,value),
  ...Object.fromEntries(['get','apply','commit','rev','committed'].map(k=>[k,(scope,...args)=>{
   safe(scope==='demo','denied');return opts.store[k](scope,...args)
  }]))
 }
 const demo=registerWorkspace(A,{single:opts.single,store:demoStore,brandInput:opts.brandInput,journal:openJournal(opts.store.folder,Date.now,true),gateway:{tokens:{list:()=>[]}}},'demo')
 return {...primary,demo,close:()=>Promise.all([primary.close(),demo.close()])}
}
function registerWorkspace(A,opts,space){
 const demo=space==='demo'
 const root=demo?'/api/v1/demo-desk':'/api/v1/desk'
 const d=engine({...opts,space,personal:(demo||opts.single)?null:opts.personal||personalClients({home:opts.home})})
 let page
 const register=(method,path,run)=>A(method,root+path,async ctx=>{
  if(ctx.via!=='loop'||ctx.space!==space||ctx.identity.kind!=='session')throw fail(403,messages.denied)
  try{
   const input=method==='GET'?null:await ctx.json(64000)
   const result=await run(ctx,input)
   ctx.send(200,result)
  }catch(e){
   const key=Object.hasOwn(messages,e.message)?e.message:'internal'
   throw fail(key==='invalid'?400:409,messages[key],{code:key})
  }
 },{space:true})
 register('GET','',ctx=>{
  const view=d.view(ctx.url.searchParams.get('thread')||'')
  if(demo)view.sample={rev:opts.store.rev(space),canRestore:opts.store.setting('before-reset-rev')===opts.store.rev(space)}
  return view
 })
 if(demo)register('POST','/sample',(ctx,v)=>{
  safe(exact(v,['op','rev'])&&['reset','restore'].includes(v.op))
  safe(!d.view('').active.length,'busy')
  const s=opts.store,before=s.get(space,ctx.day)
  safe(before.rev===v.rev,'stale')
  const reset=v.op==='reset'
  if(!reset)safe(s.setting('before-reset-rev')===before.rev,'stale')
  const next=reset?demoData(ctx.day):s.setting('before-reset')
  safe(next&&Array.isArray(next.projects),'stale')
  next.rev=before.rev+1
  s.commit(space,before,next,{actor:'owner',via:'示例参考',command:{type:'sample-'+v.op},
   extra:()=>{
    s.setSetting('before-reset',reset?before:null)
    s.setSetting('before-reset-rev',reset?next.rev:null)
   }})
  return {ok:true}
 })
 register('GET','/project/:id',ctx=>{
  const match=opts.store.get(space,ctx.day).projects.find(v=>v.id===ctx.params.id&&!v.closed)
  safe(match,'missing');return {name:match.name}
 })
 register('GET','/profile',()=>{const profile=d.profile.read();return {profile,terms:vocabulary(profile)}})
 register('GET','/turn/:id',ctx=>{safe(ID.test(ctx.params.id));const r=d.turn(ctx.params.id);safe(r,'missing');return r})
 register('POST','/turn',(ctx,v)=>{
  safe(exact(v,['id','text','thread','mode','tab']))
  if(opts.single)safe(v.mode==='auto'&&v.tab==='chat','denied')
  return d.send(v,ctx.day,undefined,{session:ctx.identity.id,zone:ctx.req.headers['x-studio-time-zone']})
 })
 if(!demo&&!opts.single)register('POST','/revise',(ctx,v)=>{safe(exact(v,['id','thread','source','text']));return d.revise(v,ctx.day)})
 register('POST','/settings',(ctx,v)=>{safe(exact(v,['id','thread','changes']));return d.manual(v,ctx.day)})
 register('POST','/command',(ctx,v)=>{
  safe(exact(v,['op','id','value'])&&typeof v.op==='string'&&typeof v.id==='string'&&typeof v.value==='string')
  safe(!(demo||opts.single)||['confirm','undo','forget','cancel'].includes(v.op)||(!demo&&v.op==='resumeMessages'),'denied')
  return d.command(v,ctx.day,ctx.identity.id)
 })
 if(!demo)A('POST','/api/v1/desk/attachment',async ctx=>{
  if(ctx.via!=='loop'||ctx.space!==space||ctx.identity.kind!=='session')throw fail(403,messages.denied)
  try{
   const head=ctx.req.headers,typ=head['x-file-kind']
   const pdf=typ==='pdf'
   safe(pdf||typ==='csv')
   const name=decodeURIComponent(head['x-file-name']||'')
   safe(name&&name.length<=158&&!/[/\\\p{Cc}\p{Cf}]/u.test(name)&&name.toLowerCase().endsWith('.'+typ))
   const bytes=await ctx.body((pdf?32:2)*1024*1024)
   safe(bytes.length&&(!pdf||bytes.subarray(0,5).toString()==='%PDF-'))
   ctx.send(200,d.send({id:head['x-turn-id'],thread:head['x-thread-id'],text:'本机文件 · '+name,mode:'own',tab:'chat'},ctx.day,{kind:typ,bytes,name}))
  }catch(e){throw fail(400,'请选择不超过 32 MB 的文字 PDF 或 2 MB 的 CSV。文件只在本机处理。')}
 },{space:true})
 return {...d,page:()=>page||(page=loadPage())}
}
