// Project entry point, launched by the signed desktop build. All queries stay local.
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {setTimeout as pause} from 'node:timers/promises'
import {localAdvisor} from './advisor.mjs'
import {project,acceptRoute,exact,model} from './recipe.mjs'
import * as tools from './runtime.mjs'
import {fail} from '../../http.mjs'
export const errors={
 unconfigured:'当前版本未配置兼容的聊天资料读取组件。请使用导出的文本或表格导入。',
 closed:'本次部署授权已到期或尚未激活。已安装的本地查询仍可使用。',
 offline:'未连接部署服务。请确认专用网络可用，再重试。',clock:'电脑时间与授权服务不一致，请检查系统时间。',
 model:'在线模型暂时没有返回可用方案。没有改用本机模拟。',rate:'短时间请求较多，请稍后重试。',
 busy:'上一项操作还在进行。',device:'授权已绑定另一台设备，或本机授权文件已变化。',
 platform:'此试用包需要 Apple 芯片 Mac。',runtime:'未能准备独立运行环境，原系统未改动。',
 source:'固定版本的组件未能下载完成。请检查网络后重试。',integrity:'文件完整性未通过，已停止加载。',
 test:'合成样例未通过，未启用此版本。',stop:'在线模型建议停止，未启用新版本。',
 interrupted:'上次运行中断，可以继续重新部署。',cancelled:'本次部署已停止。',invalid:'请检查操作和输入。',
 picker:'未打开目录选择窗口，请重试。',snapshot:'请选择完整、已授权且不再写入的只读快照目录。请检查目录清单与数据库格式。',
 expired:'上一次选择已过期。请重新选择资料。',internal:'本次运行未完成。旧版本和原资料均保留。'
}
const issue=e=>Object.hasOwn(errors,e?.message)?e.message:'internal'
const ensure=(condition,code='invalid')=>{if(!condition)throw Error(code)}
const alive=s=>ensure(!s.aborted,'cancelled')
const token=()=>randomBytes(12).toString('hex')
const ttl=5*60*1000
const publicReceipt=(state)=>({...state,problem:state.error?errors[state.error]:'',project:{title:project.title,url:project.url,revision:project.revision}})
export function createProject({folder,config,advisor,impl=tools,now=Date.now,delay=pause,existing=''}){
 const place=tools.workspace(folder)
 const brain=advisor||localAdvisor(place.root,config)
 let active=null,job=null,control=null,closed=false,using=false,opened=null,timer,attempted=false
 const main=join(place.root,'receipt.json')
 let state={status:'new',events:[],until:0,calls:0,attempt:0,error:'',proof:null}
 try{
  if(existsSync(main)){state=JSON.parse(readFileSync(main,'utf8'));attempted=true}
  if(existing){
   const source=tools.workspace(existing)
   active=source.reload()
   if(!attempted&&active){
    const prev=JSON.parse(readFileSync(join(source.root,'receipt.json'),'utf8'))
    ensure(prev.status==='ready'&&prev.proof?.ok===true,'test')
    state={status:'ready',mode:'verify',events:[{stage:prev.proof.suite==='extended'?'extended':'base',at:prev.ended}],until:prev.until,calls:prev.calls,attempt:0,error:'',proof:prev.proof}
   }
   attempted=true
  }else active=place.reload()
  if(state.status==='running')Object.assign(state,{status:'failed',error:'interrupted'})
  if(state.status==='ready'&&!active)throw Error('integrity')
 }catch{
  attempted=true
  state={status:'failed',error:'integrity',events:[],proof:null,calls:0,until:0,attempt:0}
 }
 function info(){
  return publicReceipt({...state,existing:!!existing,ready:!!active,expired:!!state.until&&state.until<=now(),running:!!job})
 }
 function save(){
  const data={...state,revision:project.revision}
  tools.save(place.root,'receipt.json',data)
  if(/^[a-f0-9]{24}$/.test(data.run||''))tools.save(place.root,'run-'+data.run+'.json',data)
 }
 function record(stage,choice='',by='workbench'){
  state.events.push({stage,choice,by,at:now()})
  save()
 }
 async function ask(facts,signal){
  for(let i=0;i<3;i++){
   alive(signal)
   try{
    const r=await brain.choose(facts,signal)
    alive(signal)
    ensure(r.model===model&&Number.isSafeInteger(r.number)&&r.number>0&&acceptRoute(facts,{route:r.route}),'model')
    ensure(Number.isSafeInteger(r.until)&&r.until>now(),'closed')
    state.until=r.until;state.calls=r.number
    record(facts.proof==='passed'?'review':facts.failed==='none'?'plan':'repair',r.route,'provider')
    if(r.route==='stop')throw Error('stop')
    return r.route
   }catch(e){
    if(Number.isSafeInteger(e.calls))state.calls=e.calls
    if(Number.isSafeInteger(e.until)&&e.until>0)state.until=e.until
    if(i===2||!['offline','model','busy','rate'].includes(issue(e)))throw e
    record('retry',issue(e))
    await delay(e.message==='rate'?62000:(i+1)*3000,undefined,{signal})
   }
  }
 }
 async function deploy(signal){
  const env=await impl.inspect(place.root,signal)
  record('inspect',env.runtime)
  const facts={os:'mac',arch:'arm64',runtime:env.runtime,failed:'none',proof:'none'}
  let srcFailed=false,pyFailed=false
  for(let i=0;i<3;i++){
   const route=await ask(facts,signal)
   const [engine,source]=route.split('_')
   const candidate=place.fresh()
   try{
    record('download',source)
    await impl.stage(source==='github'?impl.download:brain.module,candidate.dir,signal)
    record('checked','three')
    record('runtime',engine)
    candidate.python=await impl.prepare(candidate.dir,engine,env.native,signal)
    candidate.runtimeDigest=impl.fingerprint(candidate.python,candidate.dir)
    record('sample')
    let proof=await impl.verify(candidate,'base',signal)
    ensure(proof?.ok===true,'test')
    record('base')
    const verdict=await ask({...facts,proof:'passed'},signal)
    if(verdict==='extend'){
     proof=await impl.verify(candidate,'extended',signal)
     ensure(proof?.ok===true&&proof.suite==='extended','test')
     record('extended')
    }
    alive(signal)
    ensure(state.until>now(),'closed')
    place.commit(candidate)
    active=candidate;state.proof=proof
    record('committed')
    return
   }catch(e){
    alive(signal)
    if(e.message==='source'&&source==='github'&&!srcFailed)srcFailed=true
    else if(['runtime','test'].includes(e.message)&&engine==='local'&&!pyFailed)pyFailed=true
    else throw e
    facts.failed=srcFailed&&pyFailed?'both':srcFailed?'source':'runtime'
    record('fault',facts.failed)
   }
  }
  throw Error('test')
 }
 function clear(){opened=null;clearTimeout(timer)}
 function start(mode='deploy'){
  if(impl===tools&&!project.configured)throw Error('unconfigured')
  ensure(!closed&&!job&&!using,'busy')
  ensure(['deploy','verify'].includes(mode))
  if(existing&&mode!=='verify')throw Error('closed')
  if(mode==='verify')ensure(active,'test')
  else ensure(!state.until||state.until>now(),'closed')
  if(mode!=='verify')clear()
  attempted=true
  state={run:token(),status:'running',mode,events:[],started:now(),until:state.until,calls:state.calls,attempt:(+state.attempt||0)+1,error:'',proof:null}
  control=new AbortController()
  const signal=control.signal
  record('start',mode)
  job=Promise.resolve().then(async()=>{
   try{
    if(mode==='verify'){
     const r=await impl.verify(active,'extended',signal)
     ensure(r.ok&&r.suite==='extended','test');state.proof=r;record('extended')
    }else await deploy(signal)
    alive(signal);state.status='ready'
   }catch(e){
    state.error=signal.aborted?'cancelled':issue(e)
    if(mode==='verify'||state.error==='integrity')active=null
    state.status='failed'
   }finally{
    state.ended=now();control=null;job=null;save()
   }
   return info()
  })
  job.catch(()=>{})
  return job
 }
 function boot(){
  if(impl===tools&&!project.configured){state={...state,status:'failed',error:'unconfigured'};return}
  if(!existing&&!attempted&&!active)start()
  else save()
 }
 function cancel(){control?.abort()}
 function validQuery(q){return typeof q==='string'&&q.length<=80&&!/[\p{Cc}\p{Cf}]/u.test(q)}
 function touch(){clearTimeout(timer);timer=setTimeout(clear,ttl);timer.unref()}
 async function query(who,op,v,signal){
  ensure(active&&!job&&!using&&!closed,'busy')
  if(op==='forget'){ensure(exact(v,[]));if(opened?.who===who)clear();return {ok:true}}
  const abort=new AbortController()
  using=abort
  try{
   if(op==='select'){
    ensure(exact(v,[]));clear()
    const path=await impl.pickFolder(abort.signal)
    if(!path)return {cancelled:true}
    const result=await impl.runReader(active,{op:'select',root:path},abort.signal)
    ensure(typeof result.snapshot==='string'&&Number.isSafeInteger(result.files),'snapshot')
    alive(abort.signal)
    opened={who,path,snapshot:result.snapshot,handles:new Map()};touch()
    return {files:result.files,partial:!!result.partial}
   }
   ensure(who&&opened&&opened.who===who,'expired')
   const data=opened
   if(op==='stats'){
    ensure(exact(v,['from','to','group','timeZone'])&&[v.from,v.to].every(d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d))&&
     v.from<=v.to&&['total','hour','day'].includes(v.group)&&typeof v.timeZone==='string'&&/^[a-zA-Z][a-zA-Z0-9_+/-]{0,79}$/.test(v.timeZone))
    const combined=signal?AbortSignal.any([signal,abort.signal]):abort.signal
    const result=await impl.runReader(active,{op,root:data.path,snapshot:data.snapshot,...v},combined)
    alive(combined);ensure(data===opened,'expired')
    touch()
    return {total:result.total,chats:result.chats,buckets:result.buckets,partial:!!result.partial,earliest:result.earliest,latest:result.latest}
   }
   ensure(validQuery(v?.q))
   const base={root:data.path,snapshot:data.snapshot,q:v.q.trim()}
   if(op==='contacts'){
    ensure(exact(v,['q'])&&base.q)
    data.handles.clear()
    const r=await impl.runReader(active,{op,...base},abort.signal)
    ensure(data===opened,'expired')
    const items=r.items.map(c=>{
     const id=token();data.handles.set(id,c.id)
     return {id,label:c.label}
    })
    touch();return {items}
   }
   ensure(op==='messages'&&exact(v,['id','q'])&&data.handles.has(v.id))
   const r=await impl.runReader(active,{op,...base,id:data.handles.get(v.id)},abort.signal)
   ensure(data===opened,'expired')
   touch();return {items:r.items}
  }finally{using=false}
 }
 return {info,boot,start,cancel,query,whenDone:()=>job||Promise.resolve(info()),close(){closed=true;cancel();if(using)using.abort();clear()}}
}
export function registerDayProject(A,entry){
 async function allow(ctx,fn){
  if(ctx.via!=='loop'||ctx.identity.kind!=='session'||ctx.space!=='private')throw fail(403,'请从本机桌面工作台进入')
  try{ctx.send(200,await fn())}catch(e){const code=issue(e);throw fail(409,errors[code],{code})}
 }
 A('GET','/api/v1/day-project',ctx=>allow(ctx,()=>entry.info()),{space:true})
 for(const op of ['deploy','verify','cancel','select','contacts','messages','forget']){
  A('POST','/api/v1/day-project/'+op,async ctx=>allow(ctx,async()=>{
   const v=await ctx.json(1024)
   if(['deploy','verify','cancel'].includes(op)){
    ensure(exact(v,[]))
    if(op==='cancel')entry.cancel()
    else entry.start(op)
    return entry.info()
   }
   return entry.query(ctx.identity.id,op,v)
  }),{space:true})
 }
}
