// Workbench-specific binding. Only a local owner in the real space can invoke agent actions.
import {createAgent} from './agent/capabilities.mjs'
import {fault,safeError} from './agent/kernel.mjs'
import {questionPlan} from './agent/planning.mjs'
import {exact} from './managed-policy.mjs'
import {fail} from './http.mjs'
export function registerAgent(A,{store,localSeat,ai,managed,dayProject}){
 if(!localSeat)return null
 let instance=null,closed=false
 const use=()=>{
  if(closed)throw fault('stopped')
  return instance||(instance=createAgent({root:store.folder}))
 }
 function modelState(){
  const m=ai.deployModel()
  return m?{name:m.name,host:m.host,stamp:m.stamp}:null
 }
 const allowedScope=(v,day)=>{
  if(v==='owner'||v==='sample')return v
  if(typeof v!=='string'||!store.get('private',day).projects?.some(x=>x.id===v))throw fault('invalid')
  return v
 }
 const route=(method,path,fn)=>A(method,'/api/v1/agent'+path,async ctx=>{
  if(ctx.via!=='loop'||ctx.space!=='private'||!['session','key'].includes(ctx.identity.kind))throw fail(403,'只允许在本机工作台的主理人空间操作')
  try{
   const data=await fn(ctx,use())
   if(Buffer.isBuffer(data))return ctx.send(200,data,{mime:'image/png',cache:'private, no-store'})
   ctx.send(200,data)
  }catch(e){
   if(e.status&&!e.agentCode)throw e
   throw safeError(e)
  }
 },{space:true})
 const post=(path,keys,fn)=>route('POST',path,async(ctx,a)=>{
  const v=await ctx.json(4096)
  if(!exact(v,keys))throw fault('invalid',400)
  return fn(a,v,ctx)
 })
 route('GET','',(_,a)=>{
  const m=managed.summary(),c=m.cards.setup
  return {...(dayProject?{dayProject:true}:{}),tools:a.summary(),model:modelState(),phrases:a.phrases(),repair:m.repair&&c?.state==='ready'&&c.remaining>0?m.host:''}
 })
 route('GET','/report',(_,a)=>({report:a.report()}))
 post('/plan',['text','model'],async(a,v,ctx)=>{
  if(typeof v.text!=='string'||typeof v.model!=='string')throw fault('invalid')
  const result=questionPlan(v.text)
  if(!v.model){
   const saved=a.recognize(v.text)
   return saved?{...questionPlan(v.text,saved),via:'learned'}:{...result,via:'local'}
  }
  const pick=await ai.agentChoice('intent',v.text,v.model,ctx.day,AbortSignal.timeout(38000))
  return {...questionPlan(v.text,pick),via:'model'}
 })
 post('/start',['id','action','model'],(a,v,ctx)=>{
  if(!['enable','repair','revert','check'].includes(v.action)||typeof v.model!=='string')throw fault('invalid',400)
  if(v.model&&v.model!=='hosted'&&v.model!==modelState()?.stamp)throw fail(409,'模型设置已变，请重新确认')
  if(v.model&&!['enable','repair'].includes(v.action))throw fault('invalid',400)
  const advisor=v.model==='hosted'?managed.repairAdvisor():v.model?(input,signal)=>ai.agentChoice('repair',input,v.model,ctx.day,signal):null
  const {job,wait}=a.launch(v.id,{action:v.action,advisor})
  wait.catch(()=>{})
  return {job:job.id}
 })
 post('/stop',['id'],async(a,v)=>{await a.stop(v.id);return {ok:true}})
 post('/cancel',['id'],(a,v)=>{a.cancel(v.id);return {ok:true}})
 post('/teach',['id','label'],(a,v)=>{a.teach(v.id,v.label);return {ok:true}})
 post('/forget',['id','label'],(a,v)=>{a.forget(v.id,v.label);return {ok:true}})
 post('/rate',['id','rating'],(a,v)=>{a.rate(v.id,v.rating);return {ok:true}})
 post('/drawings/list',['scope'],(a,v,ctx)=>a.execute('drawings','list',{scope:allowedScope(v.scope,ctx.day)}))
 post('/drawings/find',['scope','q'],(a,v,ctx)=>a.execute('drawings','find',{scope:allowedScope(v.scope,ctx.day),q:v.q}))
 post('/drawings/page',['scope','id','page'],(a,v,ctx)=>a.execute('drawings','page',{...v,scope:allowedScope(v.scope,ctx.day)}))
 post('/drawings/remove',['scope','id'],(a,v,ctx)=>a.execute('drawings','remove',{scope:allowedScope(v.scope,ctx.day),id:v.id}))
 route('POST','/drawings/file',async(ctx,a)=>{
  let name,scope
  try{
   name=decodeURIComponent(ctx.req.headers['x-file-name']||'')
   scope=allowedScope(decodeURIComponent(ctx.req.headers['x-agent-scope']||''),ctx.day)
  }catch{throw fault('invalid')}
  if(scope==='sample'||!name)throw fault('invalid')
  return a.execute('drawings','put',{name,scope,bytes:await ctx.body(32*1024*1024)})
 })
 route('POST','/tasks/file',async(ctx,a)=>a.execute('tasks','check',{bytes:await ctx.body(2*1024*1024)}))
 post('/tasks/example',[],a=>a.execute('tasks','example'))
 return {restore:()=>use().restore(),close:()=>{closed=true;return instance?.close()},use}
}
