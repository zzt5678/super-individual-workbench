import {Dispatch} from '../dispatch.mjs'
import {OwnerDay} from '../owner-day.mjs'
import {checkTools} from '../workspace.mjs'
import {parseProfile,noWrite,validate,describe} from './profile.mjs'
import {gitTask,deploymentAction} from './deploy.mjs'
import {outline,executeWorkflow} from './workflow.mjs'
import {vocabulary} from './profile.mjs'
const warn=(message)=>{throw Object.assign(Error('note'),{userText:message})}
const menu={team:'查看员工状态',assets:'查看公司资产',finished:'核对今天办完的事',workflow:'整理工作台任务',progress:'核对项目进度',clarifyPlan:'需要补充信息',settings:'查看当前设置',today:'核对工作台记录',follow:'核对跟进记录',projects:'核对项目',environment:'检查本机环境',vault:'核对部署记录',recheck:'重新运行虚构样例',tools:'检查本机工具',tasks:'检查任务表工具',drawings:'检查图纸工具',panel:'打开手动设置',patch:'修改设置',undo:'撤销上一次设置',todo:'写入待办',project:'建立项目',complete:'完成待办',github:'检查公开项目',install:'部署已检查的项目',voice:'检查远端语音桥',look:'本机检索',clarify:'补全设置',pause:'暂停本机工具'}
export const title=o=>menu[o.name]||'处理任务'
export function parseLocal(raw,context={}){
 const text=raw.trim().replace(/[。！!]+$/,'')
 const user=text.replace(/^(?:请你|请|帮忙|麻烦你|麻烦|给我|帮我|替我|你先|我想|先|现在|\s)+/,'')
 if(/^(?:(?:把|切换到|切到|改成|还是|只用|以后|使用|用|只使用|切换成)\s*)*(?:我自己的|自己订阅的|个人|我的|自己买的)\s*(?:ai|模型)(?:来处理|接管|服务)?$|^(?:不要|关闭|停用|不用|停止|别)(?:再)?(?:调用|使用)?内置(?:ai|助手|模型|服务)$/i.test(user))return {name:'mode',value:'own'}
 if(/^(?:切换到|切到|换成|改用|启用|打开|用|选择)(?:内置助手|内置模型|内置\s*AI|在线模型)$/i.test(user))return {name:'mode',value:'builtin'}
 if(/^(?:切换到|切到|换成|改用|启用|打开|用|选择|两个AI)?(?:分工协作|一起协作|协作模式|一起干活|分工合作)$/.test(user))return {name:'mode',value:'duo'}
 if(/(?:怎么|如何|帮我|把|请)?(?:我自己的|我的|我订阅的|自备的|自己的)?\s*AI.*接进来|连接我的\s*AI|接入自己的\s*AI/i.test(user))return {name:'panel',panel:'connect'}
 if(/^(?:打开|查看|找|看看)(备份|手机访问|连接|高级|AI|助手|聊天导入|日志|本机工具)(?:设置)?$/i.test(user)){
  return {name:'panel',panel:/备份/.test(user)?'data':/手机/.test(user)?'phone':/聊天/.test(user)?'import':/日志/.test(user)?'log':/连接/.test(user)?'connect':/高级/.test(user)?'advanced':/ai/i.test(user)?'ai':'agent'}
 }
 if(/^(?:撤销|撤回|还原|取消上次设置|回到刚才|改回去|改回来|恢复上次)(?:刚才的?|上一步|刚刚的?|上次的?|这次的?|最后的?)?(?:设置|修改|变更|操作|调整)?$/.test(user))return {name:'undo'}
 if(/^(?:设置|打开设置|修改设置|我要设置|设置(?:一下)?工作台|改设置|配置工作台|帮我设置一下|个性化设置|当前设置|现在的设置|看看设置|查看设置|查看当前设置|我的设置|我现在叫什么|我们店叫什么|工作台叫什么名字)[?？]?$/.test(user))return {name:'settings'}
 if(/^(?:手动设置|更多设置|高级设置|打开手动设置)$/.test(user))return {name:'panel'}
 if(/^(?:换|设置|改|修改|更改|换个|换一下|改一下|改个)(?:工作台)?(?:名字|名称|店名|所名)$/.test(user))return {name:'clarify',field:'name'}
 // Management questions stay local. Neither the labels nor any employee or asset data
 // are needed by an upstream model to answer these questions.
 if(/^(?:看看|查看|打开|看下|查下|列出|查询|统计|看一下)?(?:今天|今日|现在|目前)?(?:员工|同事|团队|师傅|店员)(?:们|的)?(?:今天|今日|现在|目前)?(?:状态|进度|情况|工作情况|工作状态|任务进度|任务情况|在做什么|在忙什么|手上有哪些事|有哪些人|有几个人|各自做什么|谁需要跟进|谁的工作卡住了)(?:如何|怎么样|呢)?[?？]?$/.test(user)||/^(?:今天)?(?:谁卡住了|谁的工作卡住了|大家都在忙什么|团队里谁需要跟进)[?？]?$/.test(user))return {name:'team'}
 if(/^(?:看看|查看|打开|看下|查下|列出|查询|统计|看一下)?(?:我的|我们)?(?:公司|店里|工作台|团队)?(?:的|已|都|积累了|沉淀了|沉淀的|有哪些|有多少)*(?:公司资产|资产|资料库|经验库|交付记录|可用的经验|资料和经验)(?:有哪些|有多少|有什么|呢|清单|概览|情况)?[?？]?$/.test(user))return {name:'assets'}
 if(/^(?:看看|查看|列出|统计|看一下)?(?:今天|今日)(?:已|都|一共|已经)?(?:办完|做完|完成)(?:了|的)?(?:哪些工作|几件事|哪些事|什么|多少件|哪些|的事|的工作|工作|事项|任务)?[?？]?$/.test(user))return {name:'finished'}
 if(/^(?:今天|今日|我)?(?:还有|还要|有|该|要)?(?:哪些事(要[办做]|要处理)?|要办什么|做什么|要做什么|的待办|的任务|待办(?:清单)?|待办事项|要跟进什么|工作简报|简报|要处理什么|看看今天|有哪些待办|先做什么|有哪些未完成的事)[?？]?$/.test(user)||/^(?:列出|查看|看下|看看|查一下|查查)(?:今天|我的|今日)?(?:的)?(?:任务|安排|待办|待办清单|工作事项|事情)$/.test(user))return {name:'today'}
 if(/^(?:今天|现在|有哪些|看看|查一下)?(?:我)?(?:该催谁|谁该催|谁没交|谁还没交|谁还没回复|还有谁没交|催办清单|给我催办草稿|催办草稿|哪些人没交|谁的任务逾期了|哪些任务逾期了|哪些任务已经逾期|谁需要跟进)[?？]?$/.test(user)||/^(?:给|帮)?(?:已)?逾期[^。]{0,35}(?:写|拟)[^。]{0,20}(?:草稿|催办聊天工具|聊天工具草稿)/.test(user))return {name:'follow'}
 if(/^(?:查看|看看|列出|打开|显示|有|我们有|我有)?(?:所有|目前|现在|正在进行的|当前|哪些)?(?:业务|项目列表|项目|订单|工单|我的项目)[?？]?$/.test(user))return {name:'projects'}
 if(/^(?:检查|看下|查看|检测|自检|诊断|查一下|检查下|检查一下)?(?:一下|本机|这台|我的|电脑|开发|电脑的|运行|Mac|的)*(?:电脑环境|开发环境|环境|电脑|本机运行环境|Mac 环境|环境和工具)[?？]?$/i.test(user))return {name:'environment'}
 if(/^(?:查|查看|检查|看看|已安装的|列出|有哪些|我们有|我有)?(?:本机|内置|可用|已经安装的|已启用的)?(?:工具状态|工具|功能列表|本机能力|内置工具)[?？]?$/.test(user))return {name:'tools'}
 const github=gitTask(user,context.previousText)
 if(github)return github
 if(/聊天工具|message-archive-reader/i.test(text)&&!/(文案|发给|拟|起草|写|公共账号|营销|聊天回复)/.test(text)){
  return {name:!noWrite(text)&&/复验|重新检查|再验一次|运行样例|重新验证|自检/.test(user)?'recheck':'vault'}
 }
 if(/^(?:把|检查|安装|打开|启用|部署|验证|启动|测试|试试|停用|关闭|暂停|停止|一下|本机|的|我想用|再|并| )*(图纸检索|图纸搜索|任务清单检查|表格检查|任务表检查|清单检查|CSV 检查)(?:工具|功能|服务|组件|开起来|关掉)?$/i.test(user)){
  const target=/图纸/.test(user)?'drawings':'tasks'
  return /关掉|停用|暂停|关闭|停止/.test(user)?{name:'pause',id:target}:{name:target}
 }
 const find=user.match(/^(?:查|搜|找|检索|搜索)(?:一下|找|出)?(?:图号|图纸)\s*([a-z]{1,6}[-‐‑–—]\d{2,8}(?:[._-]\d+)?)$/i)
 if(find)return {name:'look',q:find[1]}
 if(noWrite(text))return null
 if(/^(?:(?:打开|部署|检查|安装|启动|启用)一下?)?(?:远端语音桥|语音桥)$/.test(user)||/^(?:部署|安装|启用|检查|打开)远端语音桥$/.test(user))return {name:'voice'}
 const profile=parseProfile(text,context)
 if(profile)return {name:'patch',changes:profile}
 const create=user.match(/^(?:新建|创建|建立|新增|加)(?:一个|个)?(?:项目|工单|订单)(?:叫做|叫|名为|名称是|是|为)?[\s：:]*(.+)$/)
 if(create&&create[1].length<=65)return {name:'project',title:create[1].replace(/^[“「"]|[”」"]$/g,'')}
 const todo=user.match(/^(?:记一下|记个待办|记一条待办|加(?:一条|个)?待办|新增待办|添加待办|创建待办|待办|记下|记住要)[，,：:\s]*(今天|明天|后天|\d{4}-\d\d-\d\d)?[\s，,:：]*(.+)$/)
 if(todo&&todo[2].length<=130)return {name:'todo',title:todo[2],due:todo[1]||''}
 const finish=user.match(/^(?:把|将)?(?:待办|这件事)?[ ：:“「]*(.+?)[”」]?(?:标为完成|已办完|标记为完成|标成已完成|做完了)$/)
 if(finish)return {name:'complete',title:finish[1]}
 return null
}
export function modelAction(out){
 const {tool,args}=out
 if(tool==='plan')return {name:'workflow',steps:args.steps,review:true}
 if(tool==='workbench')return {name:args.name}
 if(tool==='preferences')return {name:'patch',changes:validate(args)}
 if(tool==='record')return {name:'workflow',steps:[{kind:args.name,title:args.title,due:args.due}],review:true}
 return null
}
export function describeChange(job){
 if(job.name==='workflow')return outline(job.steps,job.term)+'\n只更新工作台，不发送消息。'
 if(job.name==='patch')return describe(validate(job.changes))
 if(job.name==='github')return '联网读取公开项目的文件清单。只向 GitHub 请求这个仓库。\n'+job.url
 if(job.name==='install')return '按上面核对的版本在本机部署。同一版本会复用已有目录。'
 return title(job)
}
export const confirmNeeded=(job,auto)=>job.name==='workflow'&&(!auto||job.review)||!auto&&['patch','tasks','drawings','recheck'].includes(job.name)
const stateWords={ready:'可用',new:'未启用',running:'检查中',interrupted:'需要恢复',stopped:'已暂停'}
const days=(n)=>n?String(n).slice(5).replace('-','月')+'日':'未定日期'
const brief=(s,day)=>{
 const view=OwnerDay.collect(s,day)
 const lines=[OwnerDay.report(view,'today')]
 const later=[...view.upcoming,...s.tasks.filter(t=>t.owner==='self'&&!t.finished&&t.due>day)]
  .filter(x=>!view.focus.some(i=>i.id===x.id))
  .sort((a,b)=>a.due.localeCompare(b.due))
 if(later.length)lines.push('','接下来 · '+later.length+' 件',...later.slice(0,12).map(t=>[days(t.due),s.projects.find(p=>p.id===t.project)?.name,t.title].filter(Boolean).join(' · ')))
 return lines.join('\n')
}
export function createActions({store,profile,agent,provision,project,home,link,space="private"}){
 const deploy=deploymentAction({provision,link,project})
 return async function execute(job,{id,day,signal,step,thread,checkpoint}){
  const name=job.name
  const local=(reply,more={})=>({reply,localResult:true,...more})
  signal.throwIfAborted()
  if(name==='clarifyPlan')return local(job.reason,{needsInput:true,noPlan:!!job.noPlan,pending:job.pending||""})
  if(name==='workflow')return executeWorkflow(job.steps,{store,space,day,request:id,signal,step,checkpoint,term:vocabulary(profile.read()).project})
  if(name==='settings')return local(describe(profile.read()),{open:'settings'})
  if(name==='clarify')return local('好的，想改成什么名字？',{pending:'name'})
  if(name==='patch'||name==='undo'){
   const r=name==='patch'?profile.apply(job.changes,id,job.expect):profile.undo(job.undo)
   const details=Object.fromEntries(r.keys.map(k=>[k,r.profile[k]]))
   return local(r.keys.length?(name==='undo'?'已撤销。':'已设置。')+'\n'+describe(details):'已经是这个设置了。',{undo:r.undo||'',changed:details})
  }
  if(name==='panel')return local(job.panel==='provision'?'可以在这里查看支持的项目类型和安装条件。':job.panel==='connect'?'可以用工作台接口接单，也能复制任务、粘贴答复。':'已找到对应的手动设置。',{open:job.panel||'manual'})
  if(name==='tools')return local(agent.use().summary().map(a=>a.name+' · '+stateWords[a.status]).join('\n')+'\n聊天工具资料只读查询 · '+(project?.info().ready?'样例通过':'未接入'),{open:'agent'})
  if(name==='environment'){
   const {facts}=checkTools({home,profile:'data'})
   const labels={node:'工作台运行时',git:'Git',python:'系统 Python',code:'VS Code',rg:'文本检索工具',jq:'JSON 工具'}
   const rows=Object.entries(facts.tools)
   return local(['这台 Mac · '+facts.arch,'可用 · '+rows.filter(i=>i[1]).map(i=>labels[i[0]]).join('、'),rows.some(i=>!i[1])?'未检测到 · '+rows.filter(i=>!i[1]).map(i=>labels[i[0]]).join('、'):'',project?.info().ready?'聊天查询已有独立运行环境。':''].filter(Boolean).join('\n'))
  }
  if(name==='vault'||name==='recheck'){
   if(!project)return local('这里没有已验证的资料库组件。可在本机助手中查看可用工具。',{open:'agent'})
   if(name==='recheck'){
    step('用虚构资料检查查询组件')
    const abort=()=>project.cancel()
    signal.addEventListener('abort',abort,{once:true})
    try{const r=await project.start('verify');signal.throwIfAborted();if(r.status!=='ready')warn('样例复验未通过。')}
    finally{signal.removeEventListener('abort',abort)}
   }
   const ok=project.info().ready
   return local((ok?'本机只读组件已通过虚构样例验证。':'只读组件尚未通过验收。')+'当前只能查询你主动选择的兼容快照，不能直接读取聊天工具里的聊天。对话助手没有读取你的聊天记录。',{open:'vault'})
  }
  if(['tasks','drawings','look','pause'].includes(name)){
   const a=agent.use(),kind=name==='look'?'drawings':name==='pause'?job.id:name
   const state=()=>a.summary().find(x=>x.id===kind)
   if(name==='pause'){await a.stop(kind);if(state().status==='ready')warn('暂停未完成。');return local(state().name+'已暂停。')}
   if(state().status!=='ready'){
    const abort=()=>{try{a.cancel(kind)}catch{}}
    const run=a.launch(kind);signal.addEventListener('abort',abort,{once:true})
    try{const res=await run.wait;signal.throwIfAborted();if(res.stage!=='done'||state().status!=='ready')warn('未通过启动检查，未报告为可用。')}
    finally{signal.removeEventListener('abort',abort)}
   }
   step('核对实际输出')
   if(name==='look'){
    const result=await a.execute(kind,'find',{q:job.q,scope:'owner'})
    const clean=s=>s.toUpperCase().replace(/[‐‑–—]/g,'-')
    const hits=result.hits.filter(h=>clean(h.snippet).split(/[^A-Z0-9._-]+/).includes(clean(job.q)))
    return local(hits.length?hits.map(h=>h.name+' · 第 '+h.page+' 页').join('\n'):'未在本机已选图纸中找到完整图号 '+job.q+'。',{open:'agent'})
   }
   if(kind==='tasks'){
    const data=await a.execute('tasks','example',{})
    if(data.affected!==2||data.counts.date!==1||data.counts.owner!==1||data.counts.duplicate!==1)warn('清单样例未通过核验。')
    return local('任务清单检查可用。样例 3 行里有 2 行异常，检出了重复编号、缺少负责人和无效日期。',{open:'agent'})
   }
   const r=await a.execute('drawings','find',{scope:'sample',q:'A-103'})
   if(r.total!==1||r.hits[0]?.page!==2)warn('样例图纸匹配失败。')
   return local('图纸检索可用。已在样张第 2 页定位到 A-103。',{open:'agent'})
  }
  if(['github','voice','install'].includes(name))return deploy(job,{day,signal,step,thread})
  const s=store.get(space,day)
  if(name==='progress'){
   const found=s.projects.filter(x=>x.name===job.project)
   if(found.length!==1)return local('请给出完整的项目名。可以先点「查看项目」。',{open:'projects',needsInput:true})
   const p=found[0],tasks=s.tasks.filter(t=>t.project===p.id)
   const lines=tasks.slice(0,30).map(t=>[t.finished?'已完成':t.due&&t.due<day?'已逾期':'未完成',t.title,t.owner==='self'?'我':s.people.find(x=>x.id===t.owner)?.name,t.due].filter(Boolean).join(' · '))
   return local([p.name+' · 共 '+tasks.length+' 项，已完成 '+tasks.filter(t=>t.finished).length+' 项',...lines,tasks.length>30?'其余请在项目中查看。':''].filter(Boolean).join('\n'),{open:'projects',projectId:p.id,projectName:p.name})
  }
  if(['team','assets','finished'].includes(name))return local(OwnerDay.report(OwnerDay.collect(s,day),name),{open:name==='team'?'team':'today'})
  if(name==='today')return local(brief(s,day),{open:'today'})
  if(name==='projects')return local(s.projects.filter(p=>!p.closed).slice(0,25).map(x=>x.name+(x.next?' · '+x.next:'')).join('\n')||'还没有进行中的项目。',{open:'projects'})
  if(name==='follow'){
   const list=Dispatch.owed(s,day).filter(r=>r.late&&r.poke)
   const drafts=list.slice(0,16).map(v=>{
    const work=v.work&&Dispatch.lookup(s,v.work)
    return work?Dispatch.nudge(s,work,day):Dispatch.message(s,s.tasks.find(t=>t.id===v.id),day,true)
   })
   return local(drafts.length?'已逾期、至少两天未跟进的事项有 '+list.length+' 件。仅生成草稿，未发送。\n\n'+drafts.join('\n\n'):'没有同时满足已逾期、未交回且两天内没催过的任务。',{open:'today'})
  }
  const apply=command=>store.apply(space,command,{on:day,cid:id,rev:s.rev,actor:'agent:本机助手',via:'对话'})
  if(name==='complete'){
   const tasks=s.tasks.filter(t=>t.owner==='self'&&!t.finished&&t.title===job.title)
   const hits=(s.office?.jots||[]).filter(t=>t.todo&&!t.closed&&t.title===job.title)
   if(!hits.length&&tasks.length===1){
    const p=s.projects.find(p=>p.id===tasks[0].project)
    if(p)return executeWorkflow([{kind:'complete',project:p.name,title:job.title}],{store,space,day,request:id,signal,step,checkpoint})
   }
   if(tasks.length||hits.length!==1)return local('没有唯一匹配的未完成待办。请在列表里核对。',{open:'today'})
   const r=apply({type:'o-tidy',id:hits[0].id})
   if(!r.state.office?.jots.find(j=>j.id===hits[0].id)?.closed)warn('未能核对完成状态。')
   return local('已办完 · '+job.title,{open:'today'})
  }
  throw Error('invalid')
 }
}
