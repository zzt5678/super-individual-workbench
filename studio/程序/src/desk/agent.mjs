import {messageCapability,queryProgram,diagnostic,oldProbe,makeQuery,messageReport} from './message-data.mjs'
import {setTimeout as delay} from 'node:timers/promises'
import {uid} from './link.mjs'
import {catalog,validCall} from './agent-wire.mjs'
import {sensitive,textOk,MODEL,exact} from './protocol.mjs'
import {runAlma,calculate,fault,almaRevision} from './alma.mjs'
import {addresses,inspectSource,launchSource} from './deploy.mjs'
import {parseGitHub} from '../deploy-source.mjs'
import {validate,vocabulary} from './profile.mjs'
import {executeWorkflow} from './workflow.mjs'
import {createHash} from 'node:crypto'

// Tools describe operations, never matching phrases or industry-specific tasks.
// Model input contains user instructions and public observations, not DB rows,
// raw documents, source files, install paths or a transcript of local results.
const tools=catalog.map(t=>({name:t.function.name,description:t.function.description})).concat({name:'repair',description:'修复工具参数'})
const registry=new Set(tools.map(t=>t.name))
const questionOnly=/不要(?:安装|部署|执行|改|动|写|建|创建|运行|保存)|(?:先别|禁止|暂不|仅|只)(?:操作|动手|安装|部署|执行|运行|查询|检查|解释|分析|了解|看|读|讨论|预览)|\b(?:do not|don't|only explain|read.only)\b/i
const names=['today','team','assets','projects','progress','follow','finished','settings','tools','environment','vault','recheck','tasks','drawings']
const mask=s=>{
 for(const url of addresses(s))s=s.replace(url,'[GitHub 链接]')
 return s.replace(/(?:\/Users\/|\/private\/|\/Volumes\/|[A-Z]:\\)[^\s，。]+/g,'[本机路径]')
}
function historyOf(list){
 const history=[]
 for(const r of list.slice().reverse()){
  if(!r?.text||r.text.startsWith('本机文件 · ')||r.stage==='cancelled'||sensitive(r.text))continue
  const question=mask(r.text).slice(0,1200)
  // User-supplied goals can be carried forward without exposing the results.
  const answer=r.stage==='done'&&!r.localResult&&r.model&&r.reply&&!sensitive(r.reply)?r.reply.slice(0,1200):
   r.messageQuery?'上次的消息统计需要选择快照。':r.messageResult?'上次已按所选聊天快照完成了统计。':r.open==='vault'?'已处理聊天资料库组件，消息数据需由本机核实。':r.deploymentKind?'上次已执行本机部署。':r.table?'上次已制作一份表格，可用 data.previous 读取。':r.verified?'上次已写入并核实 '+r.verified+' 项。':r.stage==='clarify'||r.stage==='failed'?'上次未完成。':'上次本机操作状态 '+r.stage
  if(!question.trim()||sensitive(answer))continue
  if(JSON.stringify([...history,{question,answer}]).length>5700||history.length===5)break
  history.unshift({question,answer})
 }
 return history
}
function references(text,prior){
 const current=addresses(text)
 const last=prior.slice().reverse().find(r=>addresses(r.text).length&&r.stage!=='cancelled')
 const links=current.length?current:addresses(last?.text||'')
 const sources=new Map()
 let goal=text
 for(const url of [...new Set(links)]){
  const key='S'+(sources.size+1)
  sources.set(key,url)
  if(current.length)goal=goal.replaceAll(url,'[GitHub '+key+']')
 }
 return {sources,goal:mask(goal),recent:!current.length&&!!sources.size}
}
// Only the signed provider's native tool channel may propose operations.
// Plain text is always rendered as prose, never interpreted as commands.
export async function askAgent({link,goal,history,available,observations,day,handles,style,signal}){
 const active=available.filter(t=>t.name!=='repair').map(t=>t.name)
 const agent={active,context:'今天 '+day+'。'+handles,observations:observations.slice(-5)}
 while(JSON.stringify(agent).length>31000&&agent.observations.length>1)agent.observations.shift()
 const input={id:uid(),text:goal,history,mode:'agent',agent,style,status:'unknown',trial:0}
 let draft=''
 const out=await link.send(input,s=>{if(!signal.aborted)draft+=s},signal)
 signal.throwIfAborted()
 const {tool,args,partial}=out.end
 if(partial)throw Error('truncated')
 if(tool&&(!active.includes(tool)||!validCall(tool,args)))throw Error('tool')
 const decision=tool?{tool,args}:{text:draft.trim()}
 if(!tool&&!decision.text)throw Error('truncated')
 return {decision,number:out.number}
}
function localData(state,day,focus,previous){
 const user=new Map(state.people.map(p=>[p.id,p.name])),projects=new Map(state.projects.map(p=>[p.id,p.name]))
 const data={today:day,projects:state.projects.map(p=>({name:p.name,next:p.next||'',closed:!!p.closed})),
  people:state.people.filter(x=>!x.left).map(p=>({name:p.name,role:p.role||''})),
  tasks:[...state.tasks.map(t=>({title:t.title,project:projects.get(t.project)||'',owner:t.owner==='self'?'我':user.get(t.owner)||'',due:t.due||'',finished:!!t.finished})),
   ...(state.office?.jots||[]).filter(t=>t.todo).map(t=>({title:t.title,project:'',owner:'我',due:t.due||'',finished:!!t.closed}))]}
 data.current=focus?state.tasks.map((t,i)=>t.project===focus?data.tasks[i]:null).filter(Boolean):[]
 data.previous=previous||[]
 return data
}
function shape(value,title){
 if(diagnostic(value))throw Error('diagnostic')
 const titleText=textOk(title,65)&&!sensitive(title)?title:'计算结果'
 if(Array.isArray(value)&&value.length&&value.every(row=>Array.isArray(row)&&row.length&&row.length===value[0].length&&row.every(v=>!['function','object'].includes(typeof v)||v===null))){
  const rows=value.map(r=>r.map(x=>String(x??'')))
  if(rows.some(r=>r.some(x=>x.includes('[object Object]')||diagnostic(x))))throw Error('diagnostic')
  const preview=rows.slice(0,8).map(r=>r.join(' · ')).join('\n')
  return {reply:titleText+'\n'+preview+(rows.length>8?'\n共 '+(rows.length-1)+' 行数据，可下载完整表格。':''),table:rows,localResult:true}
 }
 if(value==null||value==='')throw Error('missing_result')
 if(!['string','number','boolean'].includes(typeof value))throw Error('diagnostic')
 const text=String(value)
 if(/^\s*(?:```(?:json)?\s*)?[{[]/.test(text)){
  let decoded
  try{decoded=JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g,''))}catch{}
  if(decoded&&typeof decoded==='object')throw Error('diagnostic')
 }
 if(text.includes('[object Object]')||oldProbe(text))throw Error('diagnostic')
 if(!textOk(text,20000))throw Error('reduce_output')
 return {reply:titleText+'\n'+text,localResult:true}
}
function checkedPlan(v,current){
 if(!exact(v,['steps'])||!Array.isArray(v.steps)||!v.steps.length)throw Error('format')
 const fields=['kind','project','title','owner','due']
 const plan=v.steps.map(s=>{
  if(!s||!['staff','project','todo','move','complete'].includes(s.kind)||!textOk(s.title,130)||
    !Object.entries(s).every(([k,t])=>fields.includes(k)&&typeof t==='string'&&t.length<=130&&!sensitive(t)&&!/[<>\p{Cc}\p{Cf}]/u.test(t)))throw Error('format')
  if(['staff','project'].includes(s.kind)&&fields.slice(1).some(k=>k!=='title'&&s[k]))throw Error('format')
  if(s.kind==='move'&&!s.due)throw Error('format')
  return {...s,...s.owner==='我'||s.owner==='自己'?{owner:''}:{}}
 })
 const projects=plan.filter(s=>s.kind==='project')
 for(const s of plan){
  if(['project','staff'].includes(s.kind))continue
  if(s.project==='@current'){
   if(!current)throw Error('ambiguous')
   s.project=current.name
  }else if(s.project==='@personal')delete s.project
  else if(!s.project&&projects.length===1)s.project=projects[0].title
  else if(!s.project&&projects.length>1)throw Error('ambiguous')
 }
 return plan
}
const answerOf=output=>({observation:output,stop:false})
const invalid=code=>answerOf({ok:false,problem:code,action:'请修正参数或改用其他可用工具。'})
const publicOut=v=>({ok:true,kind:v.table?'table':'local',...v.table?{rows:v.table.length-1}:{},delivery:v.table?'表格可下载，使用 finish 交付。':'仅得到文字。请核对交付目标，缺少表格时应继续 compute。'})
const hint={diagnostic:'返回的是字段或调试数据，尚未得到用户需要的结果。请改用可用数据源，或说明缺少哪份数据。',bad_query:'请检查消息统计的起止日期和分组。',invalid_stats:'消息统计未通过核对，不能作为结果。',ambiguous:'任务与项目还没有一一对应，请补齐 project',syntax:'JavaScript 语法错误',undefined_variable:'变量未定义，请仅用函数参数 data 和标准 JavaScript',bad_type:'类型不符，请检查字段和数组',missing_result:'未返回结果，请使用 return',reduce_output:'请缩小输出或改为汇总',formula:'计算未完成，请简化算法'}
const stamp=(name,args)=>createHash('sha256').update(JSON.stringify([name,args])).digest('hex')
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)

// Create a turn-scoped tool set. References and capabilities are resolved
// by this workspace. The model can only refer to user inputs by stable ID.
export async function runAssistant({host,link,row,prior,store,profile,project,provision,execute,perform,ctx}){
 const {day,text,id,thread}=row,{signal,step}=ctx
 const {goal,recent,sources}=references(text,prior)
 const history=historyOf(prior),seen=new Map(),reads=[],inputs=new Map()
 const display=profile.read()
 const canChange=!questionOnly.test(text)
 const focusID=[...prior].reverse().find(t=>t.stage==='done'&&t.projectId)?.projectId
 const current=focusID&&store.get('private',day).projects.find(p=>p.id===focusID&&!p.closed)
 const previous=[...prior].reverse().find(t=>t.stage==='done'&&t.table?.length)
 const priorData=previous?.table||[]
 const carry=[
  current?'已有当前项目。用户说这单或上个项目时，data.current 直接给出此项目的任务数组，项目写入用 @current。':'',
  priorData.length?'data.previous 是上一张表的原始二维数组（含首行表头），'+priorData.length+'行、'+priorData[0].length+'列。要修改时直接取它做计算。'+(previous.columns?'表头 '+JSON.stringify(previous.columns):''):''
 ].join(' ')
 const handles=messageCapability(project,prior,day)+' '+carry+(sources.size?(recent?'前文可继续引用的':'当前用户指定的')+' GitHub 目标 '+[...sources.keys()].join('、')+'。先用 inspect 获取真实入口，用户纠正目标时保留原本意图。':'')
 const runtime={signal,step,day,project,provision}
 const ops={id,thread,day,...ctx}
 let pendingCalculation=false
 let ticket,authorized=false,reason='',outcome='',failures=0,used=0
 const trace={core:'alma',revision:almaRevision,requests:[],tools:[],steps:0}
 row.agentRun=trace
 row.model=MODEL
 const active=()=>{
  if(ticket&&authorized)return ['launch','ask','repair']
  if(outcome==='application'&&sources.size)return ['inspect','ask','repair']
  if(outcome==='records'&&canChange)return ['plan','ask','repair']
  if(outcome==='table'&&host.compute)return ['compute','ask','repair']
  const group=['lookup','repair','ask']
  if(host.compute)group.push('compute')
  if(sources.size)group.push('inspect')
  if(canChange&&!ticket)group.push('plan','preferences')
  if(readyToDeliver())group.push('finish')
  return group
 }
 const preview=()=>reads.at(-1)
 const readyToDeliver=()=>!pendingCalculation&&reads.length&&(!outcome||outcome==='text'||outcome==='table'&&preview()?.table)
 const resultContext=()=>[...new Set(reads.map(x=>x.reply))]
 const submit=result=>{
  Object.assign(row,result)
  if(result.proposal)row.stage='review'
  return {observation:{ok:true},stop:true}
 }
 const finish=()=>{
  if(!readyToDeliver())return invalid('尚未完成要求的交付类型 '+outcome)
  const result={...preview()}
  if(reads.length>1&&!result.table)result.reply=resultContext().join('\n\n')
  return submit(result)
 }
 async function processCall(name,args){
  if(!isObject(args)||name==='repair')return invalid('工具名或参数无效，使用本轮可用的工具名和 args 对象')
  if(name==='finish')return finish()
  if(name==='ask'){
   if(!textOk(args.question,1200)||sensitive(args.question))return invalid('请给出具体问题')
   return submit({reply:args.question,needsInput:true})
  }
  if(name==='inspect'){
   if(!exact(args,['source','goal'])||!sources.has(args.source)||!['inspect','deploy'].includes(args.goal))return invalid('请用本轮提供的链接编号 '+[...sources.keys()].join('、')+'，并指明 inspect 或 deploy')
   const url=sources.get(args.source)
   parseGitHub(url)
   step('核对你给的项目和已安装的功能')
   ticket=await inspectSource(url,runtime)
   authorized=canChange&&args.goal==='deploy'&&sources.size===1
   if(!authorized){
    const result={reply:[ticket.name+' · '+ticket.commit.slice(0,8),...ticket.notes,...ticket.choices.map(x=>x.label)].join('\n'),localResult:true,...ticket.native?{open:'vault'}:{}}
    if(sources.size>1&&args.goal==='deploy')return submit({reply:'这次提供了多个目标，请指定要部署的那个项目。',needsInput:true,localResult:true})
    return submit(result)
   }
   return answerOf({ok:true,checked:true,installed:!!ticket.native&&ticket.choices[0].id==='verify',
    choices:ticket.choices.map(x=>[x.id,x.label]),next:'用 launch 执行最符合用户目标的可用方案，尚未完成。'})
  }
  if(name==='launch'){
   if(!exact(args,['route'])||!ticket.choices.some(c=>c.id===args.route))return invalid('请使用已核对的 route')
   step('执行选定方案并回读结果')
   const result=await launchSource(ticket,args.route,runtime)
   return submit(result)
  }
  if(name==='lookup'){
   if(!names.includes(args.name)||!exact(args,args.name==='progress'?['name','project']:['name']))return invalid('查询对象或参数有误')
   if(args.name==='progress'&&args.project==='@current'&&current)args.project=current.name
   if(args.name==='progress'&&!textOk(args.project,65))return invalid('需要项目名')
   if(ticket&&authorized)return invalid('检查已完成，需要执行 launch')
   step('读取当前工作台记录')
   const out=await execute({name:args.name,...args.name==='progress'?{project:args.project}:{}},ops)
   if(out.needsInput&&outcome!=='records')return submit(out)
   reads.push(out)
   const state=store.get('private',day)
   const count={projects:state.projects.length,team:state.people.length,assets:state.assets.length,progress:state.tasks.filter(t=>t.project===out.projectId).length}[args.name]
   return answerOf({...publicOut(out),lookup:args.name,count,
    ...(args.name==='vault'?{delivery:'这是聊天组件安装状态，不含消息。统计消息请用 compute 返回 data.archive.count(起始日,截止日,分组)。'}:{}),
    ...(outcome==='records'?{delivery:'还没有写入，请调用 plan 完成用户交代的全部工作。'}:{}),focusedTasks:current?state.tasks.filter(t=>t.project===current.id).length:undefined})
  }
  if(name==='compute'){
   pendingCalculation=true
   if(!exact(args,['code','title','format'])||!['text','table'].includes(args.format))return invalid('计算需要 code, title, format')
   if(outcome==='records')return invalid('需要提交业务记录，单纯计算不能写入。')
   if(outcome==='table'&&args.format!=='table')return invalid('最终交付物需要可下载的表格。')
   outcome=args.format
   trace.outcome=outcome
   step('在本机计算并检查输出')
   const enabled=!!project?.info().ready
   if(typeof args.code!=='string'||!args.code.trim())return invalid('计算缺少公式')
   const value=await calculate(host.compute,queryProgram(args.code,enabled),localData(store.get('private',day),day,current?.id,preview()?.table||priorData),signal)
   if(enabled&&value?.source==='archive'){
    const q=makeQuery(value,args.format,ctx.zone)
    const result=await messageReport(project,ctx.session,q,ctx)
    trace.source='archive';trace.checked=!!result.messageResult
    return submit(result)
   }
   const out=shape(value,args.title)
   if(out.table){
    const heads=out.table[0]
    if(heads.every(s=>s.length<=40&&!sensitive(s)&&(args.code.includes(s)||previous?.columns?.includes(s))))out.columns=heads
   }else if(outcome==='table')return invalid('输出应为首行是表头的二维数组')
   pendingCalculation=false
   reads.push(out)
   if(out.table||outcome==='text')return submit(out)
   return answerOf(publicOut(out))
  }
  if(name==='plan'){
   const steps=checkedPlan(args,current)
   const term=vocabulary(display).project
   await executeWorkflow(steps,{store,space:'private',day,request:id,signal,step:()=>{},checkpoint:()=>{},term,preview:true})
   // The local store checks every precondition again at commit. Model-authored
   // changes not grounded in the request remain a single reversible review.
   const direct=steps.every(s=>['todo','project'].includes(s.kind)&&!s.owner&&text.includes(s.title)&&(!s.project||text.includes(s.project))&&(!s.due||text.includes(s.due)))
   const confirm=!direct||!canChange||/[?？]|[不别勿]要?(?:改|建|添加|写|执行)|怎么|如何|假设|举例|只看/.test(text)
   await perform(row,{name:'workflow',steps,review:confirm},true,ctx)
   return {observation:{ok:true},stop:true}
  }
  if(name==='preferences'){
   const changes=validate(args)
   await perform(row,{name:'patch',changes},false,ctx)
   return {observation:{ok:true},stop:true}
  }
  return invalid('未知工具')
 }
 async function tool(name,args,call){
  signal.throwIfAborted()
  if(!active().includes(name))throw Error('tool')
  inputs.set(call,structuredClone(args))
  if(['lookup','compute'].includes(name)){
   const target=args.deliver
   if(['records','table','application','text'].includes(target)&&(!outcome||outcome==='text'))outcome=target
   if(outcome)trace.outcome=outcome
   args={...args};delete args.deliver
  }
  const key=stamp(name,args)
  const count=(seen.get(key)||0)+1
  seen.set(key,count)
  if(count>1&&readyToDeliver()&&name!=='lookup')return finish()
  const event={call,tool:registry.has(name)?name:'repair',status:'running'}
  trace.tools.push(event)
  let r
  if(count>1)r=invalid('相同调用没有取得进展，请换一个工具或说明缺少的条件。')
  else try{r=await processCall(name,args)}catch(e){
   signal.throwIfAborted()
   if(e?.message==='write'||row.checkpoint){event.status='failed';throw e}
   const message=e.userText||(e.status&&!e.code&&e.message)||hint[e.message]||''
   reason=message||reason
   if(name==='inspect'||name==='launch'){
    event.status='failed'
    event.problem=Number.isInteger(e.status)?'http-'+e.status:'project'
    throw fault(message||(name==='inspect'?'项目检查没有成功。请点「重试」重新连接 GitHub。':'启动检查未通过，保留原有目录和数据。'))
   }
   r=invalid(hint[e.message]||(name==='inspect'?'项目检查未通过，请核对分支和入口':name==='plan'?'工作台无法匹配完整记录，请核对任务、日期和负责人。':'工具参数无效'))
  }
  event.status=r.observation.ok?'ok':'failed'
  if(!r.observation.ok){
   failures++
   if(count>2||failures>=3)throw fault(reason||'工具未能完成，已停止重复尝试。')
   step('根据工具反馈调整方案')
  }else{failures=0;reason=''}
  return r
 }
 const generate=async e=>{
  signal.throwIfAborted()
  step(used++?'根据实际结果决定下一步':'结合当前要求和前文选择工具')
  let next
  try{
   for(const backoff of [0,2500,12000,48000]){
    if(backoff){
     step('等待模型接口恢复，保留当前任务进度')
     await delay(backoff,undefined,{signal})
    }
    try{
     next=await askAgent({link,goal,history,available:e.tools,observations:e.observations.map(e=>({...e,args:inputs.get(e.id)||{}})),day,handles:handles+(outcome?' 目标交付 '+outcome:''),style:display.style,signal})
     break
    }catch(err){
     if(readyToDeliver()||!['rate','busy'].includes(err.message)||backoff===48000)throw err
    }
   }
  }catch(error){
   signal.throwIfAborted()
   if(readyToDeliver())return {tool:'finish',args:{}}
   if(reason)throw fault(reason)
   if(error.message==='tool'||error.message==='truncated')return {tool:'repair',args:{}}
   throw error
  }
  trace.requests.push(next.number);row.number=next.number
  const decision=next.decision
  if(decision.tool==='inspect')outcome=decision.args.goal==='deploy'?'application':'text'
  if(decision.tool==='plan')outcome='records'
  if(outcome)trace.outcome=outcome
  if(decision.text){
   if(oldProbe(decision.text)||diagnostic(decision.text)||decision.text.includes('[object Object]'))return {tool:'repair',args:{}}
   if(readyToDeliver())return {tool:'finish',args:{}}
   if(pendingCalculation&&reason&&failures)throw fault(reason)
   if(reads.length||outcome==='records'||outcome==='table')return {tool:'repair',args:{}}
   if(ticket&&authorized)return {tool:'repair',args:{}}
   if(/已(?:经)?(?:成功|为你|为您|帮你|帮您|给你)?(?:创建|新增|安排|设置|修改|保存|部署|安装|检查了|打开|添加|记入|登记|建好|更新|派给|指派|发送|完成|删除|写入|发布)/.test(decision.text))return {tool:'repair',args:{}}
   if(reason&&failures)throw fault(reason)
  }
  return decision
 }
 const end=await runAlma({host,goal,tools,active,signal,generate,execute:tool,onStep:e=>{trace.steps=e.index+1}})
 if(!row.reply&&!row.proposal){
  if(!end.text?.trim())throw fault(reason||'这次没有得到可核对的结果。')
  row.reply=end.text.trim()
 }
}
