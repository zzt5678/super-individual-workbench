import {parseGitHub} from '../deploy-source.mjs'
import {noWrite} from './profile.mjs'
import {MODEL} from './protocol.mjs'
import {uid} from './link.mjs'

const warn=message=>{throw Object.assign(Error('note'),{userText:message})}
export const addresses=text=>[...text.matchAll(/https?:\/\/github\.com\/[\p{L}\p{M}\p{N}_./@%#=&?+~-]+/giu)].map(x=>x[0].replace(/[.]+$/,''))
const deploy=/部署|安装|启动|运行起来|跑起来|搭建|装到|装在|本机运行|\b(?:deploy|install|run)\b/i
export function gitTask(text,previous=''){
 const list=addresses(text)
 if(!list.length&&/^(?:好[的啊]?[,， ]*)?(?:那就|现在|直接|继续|重新|再|帮我|确认|请|就|在本机)*(?:部署|安装|启动|跑起来|重试)(?:一下|吧|它|这个|刚才的|上一个|仓库|项目|应用|到本机|到本地|一遍|一次|呢|啊|呀|了|[。！!])*$/i.test(text))list.push(...addresses(previous))
 if(!list.length)return null
 if(list.length!==1)return {name:'clarifyPlan',reason:'这条消息有多个仓库，请指定本次要处理的项目。'}
 const [url]=list
 try{parseGitHub(url)}catch{return {name:'clarifyPlan',reason:'请发 GitHub 公开仓库首页地址，也可以带 /tree/版本 或 /commit/提交号。'}}
 const task=text.replace(url,'').trim()
 const readonly=noWrite(task)||/别(?:再)?(?:装|部署|运行|启动)|先不|不(?:用|要|必|能|许|安装|部署|运行)|暂不|无需|只(?:看|检查|分析|读|了解|解释|介绍)|教程|可否|是否|支持吗|失败|未成功|没成功|报错|原因|流程|步骤|可行性|为何|咋|啥意思|^(?:解释|分析|介绍)|\b(?:do not|don't|how|why|only|preview)\b/i.test(task)
 const remote=/部署到(?:服务器|公网|线上)|公网部署|发布到|推送到|上线到|生产环境|云服务器|远程服务器/i.test(task)
 if(remote&&!readonly)return {name:'clarifyPlan',reason:'当前入口可以在这台电脑上部署。要发布到其他机器，请先指定目标和发布方式。'}
 return {name:'github',url,execute:!readonly&&(deploy.test(task)||/^(?:重试|继续重试|再试)/.test(task)),readonly,web:/静态页|只要网页|展示页|演示页|只部署前端/.test(task)}
}
async function choose(view,{link,step,signal,web}){
 const choices=view.choices
 if(web&&choices.some(x=>x.id==='site'))return {route:'site'}
 const preferred=choices[0].id
 if(choices.length<2||!link||link.until<=Date.now())return {route:preferred}
 // The advisor sees only locally derived route labels, never the project text,
 // project name or path, operator settings, previous conversations or commands.
 const labels=choices.map(({id,label})=>id+' = '+label).join('\n')
 const text='请选择本机部署方案。目标是让完整应用可用，优先能读写业务数据的服务，避免把介绍页当成应用。只做方案选择，无需调用工具或实际操作。请仅回复一个候选方案的英文代号。\n'+labels
 let reply=''
 step('DeepSeek 正在选择应用入口')
 try{
  const out=await link.send({id:uid(),text,history:[],mode:'setup',style:'简洁',status:'unknown',trial:0},s=>{reply+=s},AbortSignal.any([signal,AbortSignal.timeout(18000)]))
  signal.throwIfAborted()
  const selected=reply.trim().replace(/^[*'"\s\x60]+|[*'"\s\x60。.]+$/g,'').toLowerCase()
  const plan=choices.find(x=>x.id===selected)
  if(!plan||out.end?.tool||out.end?.partial||['studio','web'].includes(preferred)&&selected!==preferred)throw Error('route')
  step('DeepSeek 选择了'+plan.label)
  return {route:selected,model:MODEL,number:out.number}
 }catch{
  signal.throwIfAborted()
  step('在线助手没有给出可用入口，继续按本机确认的方案执行')
  return {route:preferred}
 }
}
// Resolve against the actual installed integration. Match repo + directory + exact
// version, never a substring of a project name or a phrase in the conversation.
export function sameProject(url,descriptor){
 if(!descriptor?.url)return false
 const a=parseGitHub(url),b=parseGitHub(descriptor.url)
 return a.name.toLowerCase()===b.name.toLowerCase()&&a.subdir===b.subdir&&(a.ref===b.ref||a.ref===descriptor.revision)
}
export async function inspectSource(url,{provision,project,signal,step,day}){
 const state=project?.info(),d=state?.project
 if(!sameProject(url,d))return provision.check({source:'github',value:url},day,{signal,step})
 step('对照项目地址、GitHub 提交和本机组件')
 const target=parseGitHub(url)
 let current=target.ref===d.revision
 if(!current){
  try{
   const resolved=await provision.resolve(url,signal)
   current=resolved.commit===d.revision
   if(!current)step('远端有新提交，保留本机已核对的版本')
  }catch(e){
   signal.throwIfAborted()
   if(!state.ready)throw e
   step('远端版本暂未核实，保留本机已核对的版本')
  }
 }
 const mode=state.ready?'verify':'deploy'
 if(!state.ready&&state.existing)warn('资料库安装文件没有通过完整性检查，未覆盖原文件。')
 return {native:true,name:d.title,commit:d.revision,current,choices:[{id:mode,label:state.ready?'复用已安装组件并实际运行只读查询测试':'安装并核验本机只读查询组件'}],notes:[state.ready?'本机已有这个组件。':'尚未启用。',...current?[]:['仅核对了本机版本，未更新远端代码。']]}
}
export async function launchSource(view,route,{provision,project,day,step,signal}){
 signal.throwIfAborted()
 if(!view.choices.some(x=>x.id===route))warn('没有这个启动方式，请重新检查项目。')
 if(view.native){
  const before=project.info()
  if(before.running||before.project.revision!==view.commit)warn('资料库状态已变化，请稍后重试。')
  step(route==='verify'?'复用已安装组件，核对联系人、消息与关键词查询':'安装并检查只读组件')
  const cancel=()=>project.cancel()
  signal.addEventListener('abort',cancel,{once:true})
  try{
   const r=await project.start(route)
   signal.throwIfAborted()
   if(!r.ready||r.status!=='ready'||!r.proof?.ok)warn(r.problem||'查询检查未通过，未标记为可用。')
   step('查询与会话隔离检查通过')
   const version=view.current?'与 GitHub 指定版本一致':'远端新版本未核实，沿用本机版本'
   return {reply:'微信资料库已就绪，'+version+'（'+view.commit.slice(0,8)+'）。\n已用示例数据验证联系人和消息查询。选择本机的明文快照后即可查自己的资料。',localResult:true,open:'vault',deploymentKind:'integration',proof:r.proof}
  }catch(e){
   if(e.message==='busy')warn('本机组件正在使用，未中断当前操作。')
   throw e
  }finally{signal.removeEventListener('abort',cancel)}
 }
 const {job:r}=provision.start({token:view.token,mode:'local'},day,{route,step})
 const cancel=()=>provision.control({id:r.id,action:'cancel'}).catch(()=>{})
 signal.addEventListener('abort',cancel,{once:true})
 try{
  await provision.wait();signal.throwIfAborted()
  if(r.stage!=='done')warn(r.result||'没有核实部署结果。')
  const lines=[view.name+' · '+view.commit.slice(0,8),r.result]
  if(r.url){
   if(route==='studio')lines.push(r.url)
   return {reply:lines.join('\n'),localResult:true,deployment:r.id,deploymentKind:route}
  }
  lines.push(view.root)
  if(route!=='portable')lines.push('仅完成准备，应用尚未启动。')
  return {reply:lines.join('\n'),localResult:true,needsInput:route!=='portable'}
 }finally{signal.removeEventListener('abort',cancel)}
}
export function deploymentAction({provision,link,project}){
 const previews=new Map()
 return async function run(job,{day,thread,signal,step}){
  const local=(reply,more={})=>({reply,localResult:true,...more})
  try{
   let preview
   if(job.name==='install'){
    preview=previews.get(job.key)
    if(!preview||preview.thread!==thread||preview.view.until<=Date.now())warn('检查记录已过期，请重新发送仓库地址。')
    previews.delete(job.key)
   }else{
    const view=job.name==='voice'?await provision.check({source:'catalog',value:'voice'},day,{signal,step}):await inspectSource(job.url,{provision,project,signal,step,day})
    if(view.native){
     if(!job.execute)return local(view.name+' · '+view.commit.slice(0,8)+'\n'+view.notes.join(''),{open:'vault'})
     return await launchSource(view,view.choices[0].id,{provision,project,day,step,signal})
    }
    signal.throwIfAborted()
    const title=view.name+' · '+view.commit.slice(0,8)
    const description=[title,...view.choices.map(v=>v.label),...view.notes].join('\n')
    if(job.readonly)return local(description+'\n只检查了仓库，没有安装。')
    if(!view.choices.length)warn(description+'\n未找到可启动的入口。')
    preview={thread,view,web:!!job.web}
    if(!job.execute){
     const key=uid()
     previews.clear();previews.set(key,preview)
     return local(description,{proposal:{name:'install',key},reviewAt:Date.now()})
    }
   }
   const {view,web}=preview
   const {route,...advisor}=await choose(view,{link,step,signal,web})
   signal.throwIfAborted()
   return {...await launchSource(view,route,{provision,project,day,step,signal}),...advisor}
  }catch(e){
   if(!signal.aborted&&e.status&&typeof e.message==='string'&&!e.code)warn(e.message)
   throw e
  }
 }
}
