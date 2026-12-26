import {randomBytes} from 'node:crypto'
import {homedir} from 'node:os'
import {fail} from './http.mjs'
import {today} from './domain.mjs'
import {exact,GUIDE_TAGS,ROUTES,DEPLOY_ROUNDS,deployChoices,validAdvice} from './managed-policy.mjs'
import {checkTools} from './workspace.mjs'
import {catalog,localProject,githubProject,fromCatalog,digest,resolveGitHub} from './deploy-source.mjs'
import {runtimes,analyse,prepareEnvironment,configure} from './deploy-runtime.mjs'
import {installs} from './deploy-files.mjs'
import {startNodeWeb} from './deploy-web.mjs'
import {localStudio} from './deploy-studio.mjs'
import {startSite} from './deploy-site.mjs'
import {projectLibrary} from './deploy-library.mjs'
import {chatInstaller} from './deploy-chat.mjs'
import {createReader} from './deploy-reader.mjs'

const rand=()=>randomBytes(16).toString('hex')
const normal=e=>e?.status&&/^[\u3400-\u9fffA-Za-z]/.test(e.message)&&!e.code?e:fail(409,'未能完成这一步，请核对目录权限和可用空间。已有文件已保留')
const publicModel=m=>m?{name:m.name,host:m.host}:null
export function provisioner({store,watch,chat,ai,managed,home=homedir(),options={},dayProject}){
 const {now=Date.now,fetcher=fetch,tools=runtimes,serve=startSite,prepare=prepareEnvironment}=options
 const files=installs({folder:store.folder,home}),live=new Map(),library=projectLibrary(store.folder)
 const chats=chatInstaller({store,watch,chat,home})
 const reader=createReader({home,chat,reader:options.reader,now})
 let scan=null,job=null,previewTimer=null,busy=false,closed=false,controller=null,work=null
 let progress=null
 const log=message=>{job.logs.push({at:now(),message});progress?.(message)}
 const discard=()=>{clearTimeout(previewTimer);scan=null}
 function running(id){
  const host=live.get(id)
  if(host?.active===false){live.delete(id);return null}
  return host
 }
 const summary=()=>{
  const m=managed.summary(),c=m.cards.setup
  return {...(dayProject?{dayProject:true}:{}),favorites:library.list(),catalog:catalog.map(({id,name,about,repo,commit})=>({id,name,about,repo,commit})),reader:reader.bound,
   hosted:!!(m.deploy&&m.host&&c?.state==='ready'&&c.remaining>0),model:publicModel(ai.deployModel()),
   busy,job,apps:files.list().map(x=>({...x,url:running(x.id)?.url||''})),folders:chats.list()}
 }
 const ensureFree=()=>{if(busy||closed)throw fail(409,'有任务正在进行，请等待本次检查或执行结束')}
 function remember(data,view){
  scan={...data,view:{...view,token:rand(),until:now()+600000}}
  previewTimer=setTimeout(discard,600000);previewTimer.unref()
  return scan.view
 }
 async function check(v,day=today(),context={}){
  ensureFree();discard()
  if(!exact(v,['source','value'])||!['wechat','catalog','local','github','saved'].includes(v.source)||typeof v.value!=='string'||v.value.length>1000)throw fail(400,'请先选择本机任务或项目')
  busy=true;controller=new AbortController()
  try{
   if(v.source==='saved')v=library.get(v.value)
   if(v.source==='wechat'){
    const preview=chats.check(v.value,day),{fingerprint,...data}=preview
    return remember({preview},{kind:'wechat',name:'微信导出文件夹',...data})
   }
   const signal=context.signal?AbortSignal.any([controller.signal,context.signal]):controller.signal
   const reuse=(name,commit)=>{
    const item=files.list().find(x=>!x.archived&&x.name===name&&x.commit===commit&&['site','app','web'].includes(x.stage))
    return item?files.verified(item.id):null
   }
   const opts={signal,fetcher,home,reuse,step:context.step},bins=tools(home)
   const src=v.source==='catalog'?await fromCatalog(v.value,opts):v.source==='local'?localProject(v.value,{home,dataDir:store.folder}):await githubProject(v.value,opts)
   signal.throwIfAborted()
   const {plans,available,notes,settings,fields,guide}=analyse(src,bins)
   const existing=src.reuse&&files.list().find(x=>x.id===src.reuse)
   const id=existing?.id||rand(),root=existing?.root||files.target(id)
   const system=checkTools({home,profile:'dev'}),model=plans.studio||plans.web?null:ai.deployModel()
   const facts={os:system.facts.os,arch:system.facts.arch,source:src.source,guide,tools:{npm:!!bins.npm,python:!!bins.python},available,tried:[],problem:'none'}
   const choices=available.map(k=>({id:k,label:ROUTES[k],entry:plans[k].entry,count:plans[k].count||0}))
   const m=managed.summary(),c=m.cards.setup
   const hosted=!plans.studio&&!plans.web&&!!(m.deploy&&c?.state==='ready'&&c.remaining>0&&m.host)
   return remember({id,src,existing,plans,bins,facts,settings,model,card:hosted?c.suffix:''},{kind:'project',source:src.source,name:src.name,location:src.location,commit:src.commit||'',
    root,choices,notes,fields,guide:guide.map(k=>GUIDE_TAGS[k]),count:src.files.size,skipped:src.skipped,total:src.total,revision:src.fingerprint.slice(0,12),facts,node:system.node,
    hosted,model:publicModel(model),voice:!!src.voice,favorite:!!library.find(src)})
  }catch(e){throw normal(e)}finally{controller=null;busy=false}
 }
 function validate(p){
  if(p.src.source==='local'){
   const current=localProject(p.src.location,{home,dataDir:store.folder})
   if(current.fingerprint!==p.src.fingerprint)throw fail(409,'项目文件已变化，请重新检查')
  }
  if(JSON.stringify(p.bins)!==JSON.stringify(tools(home))||!p.existing&&files.target(p.id)!==p.view.root)throw fail(409,'本机环境已变化，请重新检查')
 }
 async function run(p,mode,day,signal,context){
  if(p.preview){
   log('核对文件夹和预览结果')
   const folder=await chats.install(p.preview,day)
   if(!folder)throw fail(409,'文件夹接入已停止')
   job.folder=folder.id;job.result=folder.fresh?'接入完成，新增 '+folder.fresh+' 条消息':'已接入，等待新记录'
   log(job.result);return
  }
  validate(p)
  const {id,src,plans,bins}=p
  const facts={...p.facts,tried:[]}
  let root=p.existing?.root||'',last=''
  for(let round=0;round<DEPLOY_ROUNDS;round++){
   signal.throwIfAborted()
   const available=deployChoices(facts)
   if(!available.some(k=>k!=='stop'))break
   let choice
   if(mode==='local'){
    choice=!round&&available.includes(context.route)?context.route:available.includes('portable')&&round>0?'portable':available.includes('alternate')?'alternate':available[0]
    if(round)log('按检查结果改用其他可行方案')
    if(p.existing&&p.existing.route!==choice)throw fail(409,'已安装的版本使用另一种启动方式，保留了原数据目录')
   }else{
    log((mode==='hosted'?'DeepSeek':p.model.name)+(round?' 正在选择修复动作':' 正在选择部署动作'))
    choice=mode==='hosted'?await managed.decide(id,facts):await ai.deploy(facts,p.model.stamp,day,signal)
   }
   signal.throwIfAborted()
   if(!(mode==='local'&&(plans.studio||plans.web)?available.includes(choice):validAdvice('deploy',facts,{route:choice})))throw fail(409,'未取得可执行的方案，已停止')
   if(choice==='stop')break
   log(ROUTES[choice])
   if(!root){
    validate(p)
    log('创建专用目录，逐个写入并回读核验 '+src.files.size+' 个文件')
    root=files.begin(id,src)
   }
   const route=choice==='alternate'?'site':choice==='cache'?'node':choice
   const plan=plans[route]
   let listener
   try{
    if(route==='studio'){
     log('检查本机端口，核实应用身份和独立数据库')
     const installed=files.verified(id)
     const app=await localStudio(installed,{signal})
     try{
      signal.throwIfAborted()
      files.finish(id,{stage:'app',route,entry:plan.entry,port:app.port})
      job.result='设计所工作台 '+app.version+' 已在本机运行。主页、独立数据目录和业务接口均已通过检查。'
      job.url=app.url
      log(job.result)
      return
     }catch(e){if(app.fresh)await app.close();throw e}
    }
    if(route==='web'){
     if(!p.existing){
      await prepare({root,route:'node',plan,tools:bins,signal,log})
      if(Object.keys(p.settings).length)configure(root,p.settings)
     }
     files.verified(id)
     log('在独立进程中启动 Node 服务并回读首页')
     listener=running(id)||await startNodeWeb(root,plan,signal)
     job.result='Node 应用已在本机启动，首页回读通过。'
    }else if(route==='site'){
     if(p.existing)files.verified(id)
     listener=live.get(id)||await serve(src,plan,signal)
     signal.throwIfAborted()
     job.result='已在本机启动，网页入口回读通过'
    }else if(route==='portable'){
     files.verified(id);job.result='离线单文件已生成，校验通过'
    }else{
     await prepare({root,route:choice,plan,tools:bins,signal,log})
     files.verified(id)
     if(Object.keys(p.settings).length){log('根据当前电脑生成并检查 studio.local.json');configure(root,p.settings)}
     job.result=Object.keys(p.settings).length?'环境与本机配置已准备，未执行项目启动脚本':'环境已准备，未执行项目启动脚本'
    }
    signal.throwIfAborted()
    files.finish(id,{stage:['site','web','portable'].includes(route)?route:'prepared',route,entry:plan.entry})
    if(listener){live.set(id,listener);job.url=listener.url}
    log(job.result);return
   }catch(e){
    listener?.close()
    if(!e.reason||signal.aborted)throw e
    last=e.message;log(last)
    facts.tried.push(choice);facts.problem=e.reason
    if(round===DEPLOY_ROUNDS-1)break
   }
  }
  throw fail(409,last||'没有可继续的部署动作，请重新检查项目')
 }
 function start(v,day=today(),context={}){
  ensureFree()
  if(!exact(v,['token','mode'])||!scan||scan.view.token!==v.token||scan.view.until<=now())throw fail(409,'预览已变化或过期，请重新检查')
  const p=scan,{mode}=v
  if(!['local','hosted','own'].includes(mode)||p.preview&&mode!=='local'||mode==='hosted'&&(!p.card||p.card!==managed.summary().cards.setup?.suffix)||mode==='own'&&!p.model)throw fail(400,'请选择本次检查中可用的执行方式')
  discard()
  const ctrl=new AbortController()
  controller=ctrl;busy=true
  job={id:p.id||rand(),name:p.view.name,mode,stage:'running',at:now(),logs:[],result:''}
  progress=context.step
  work=Promise.resolve().then(()=>run(p,mode,day,ctrl.signal,context)).then(()=>{
   job.stage='done'
  }).catch(e=>{
   job.stage=ctrl.signal.aborted?'cancelled':'failed'
   job.result=ctrl.signal.aborted?'已停止。若已创建目录，可在安装记录中撤回':normal(e).message
   progress=null;log(job.result)
   if(p.id&&!p.existing)try{files.finish(p.id,{stage:job.stage})}catch{log('安装记录未能写回，请核对新目录')}
  }).finally(()=>{busy=false;controller=null;progress=null;job.ended=now()})
  return {job}
 }
 function stop(id){
  if(live.has(id)){live.get(id).close();live.delete(id)}
 }
 async function control(v,day=today()){
  if(!exact(v,['id','action'])||typeof v.id!=='string'||typeof v.action!=='string')throw fail(400,'请选择操作')
  const {id,action}=v
  if(action==='cancel'){
   if(!busy||job?.stage!=='running'||job.id!==id)throw fail(409,'任务已结束')
   if(job.mode==='hosted')managed.close()
   controller.abort()
   return {}
  }
  ensureFree();busy=true;controller=new AbortController()
  try{
   if(action==='bookmark'){
    if(!scan?.src||scan.view.token!==id||scan.view.until<=now())throw fail(409,'请先重新检查项目')
    library.add(scan.src)
    scan.view.favorite=true
    return {}
   }
   if(action==='unbookmark'){library.remove(id);return {}}
   if(['pause','resume','sync','detach'].includes(action)){await chats.control(id,action,day);return {}}
   const item=files.list().find(x=>x.id===id&&!x.archived)
   if(item?.stage==='app'&&['stop','archive','restart','open'].includes(action)){
    const app=await localStudio(files.verified(id),{signal:controller.signal,stop:['stop','archive'].includes(action),openOwner:action==='open'?options.openOwner:null})
    if(action==='archive')return {archived:files.archive(id)}
    if(app.url)return action==='open'&&options.openOwner?{opened:true}:{url:app.url}
    return {}
   }
   if(action==='stop'){stop(id);return {}}
   if(action==='archive'){stop(id);return {archived:files.archive(id)}}
   if(action==='restart'||action==='open'){
    const src=files.verified(id)
    if(running(id))return {url:live.get(id).url}
    if(src.x.stage==='web'){
     const {plans}=analyse({...src,source:src.x.source},tools(home))
     if(!plans.web||plans.web.entry!==src.x.entry)throw fail(409,'应用入口发生变化，请重新检查')
     const host=await startNodeWeb(src.root,plans.web,controller.signal)
     if(closed){host.close();throw fail(409,'工作台已关闭')}
     live.set(id,host);return {url:host.url}
    }
    if(src.x.stage!=='site')throw fail(400,'只有已通过检查的网页可以重新启动')
    if(src.voice){
     const original=await fromCatalog('voice')
     if(src.files.size!==original.files.size||[...original.files].some(([p,b])=>!src.files.has(p)||digest(src.files.get(p))!==digest(b)))throw fail(409,'内置项目版本已变化，请重新安装')
    }
    const {plans}=analyse(src,tools(home))
    if(!plans.site||plans.site.entry!==src.x.entry)throw fail(409,'入口已变化，请重新检查')
    const site=await serve(src,plans.site,controller.signal)
    if(closed){site.close();throw fail(409,'工作台已关闭')}
    live.set(id,site);return {url:site.url}
   }
   throw fail(400,'请选择有效操作')
  }catch(e){throw normal(e)}finally{controller=null;busy=false}
 }
 return {summary,check,start,control,resolve:(url,signal)=>resolveGitHub(url,{fetcher,home,signal}),wait:()=>work,reader,tick:chats.tick,close(){
  closed=true;discard();controller?.abort();reader.close();chats.close()
  for(const id of live.keys())stop(id)
 }}
}
export function registerProvision(A,params){
 if(!params.managed)return null
 const p=provisioner(params)
 const register=(method,suffix,fn)=>A(method,'/api/v1/provision'+suffix,async ctx=>{
  if(ctx.via!=='loop'||ctx.space!=='private'||!['session','key'].includes(ctx.identity.kind))throw fail(403,'请在本机的个人空间操作')
  const v=method==='GET'?{}:await ctx.json(8192)
  try{ctx.send(200,await fn(v,ctx.day))}catch(e){throw normal(e)}
 },{space:true})
 register('GET','',()=>p.summary())
 register('POST','/check',async(v,day)=>({preview:await p.check(v,day)}))
 register('POST','/start',p.start)
 register('POST','/control',p.control)
 for(const op of ['status','search','read','save','forget'])register('POST','/reader/'+op,(v,day)=>p.reader.run(op,v,day))
 return p
}
