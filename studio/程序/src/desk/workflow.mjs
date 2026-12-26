// One typed intent per operation. Both local recognition and model suggestions
// go through the same state-aware executor. No free-form command execution.
import {runSteps} from './runner.mjs'
import {randomUUID} from 'node:crypto'
import {change,isDate,shift} from '../domain.mjs'
import {noWrite} from './profile.mjs'
import {sensitive} from './protocol.mjs'

const stop=message=>{throw Object.assign(Error('workflow'),{userText:message})}
const clean=t=>t.trim().replace(/^[“「"](.+)[”」"]$/,'$1').trim()
const date=(day,v)=>!v?'':v==='今天'?day:v==='明天'?shift(day,1):v==='后天'?shift(day,2):isDate(v)?v:stop('日期无效，请用今天、明天、后天或完整年月日。')
const time='(今天|明天|后天|\\d{4}-\\d{2}-\\d{2})'
const validTitle=t=>t&&!/[\p{Cc}\p{Cf}<>]/u.test(t)&&!/[，,；;。！？?\n]|(?:同时|并且|然后|顺便|不要|别再|别给|不想|不用|能否|如果|假设|提醒我|创建项目|新建项目|发送给)/.test(t)
const invalid=(reason,noPlan=false)=>({name:'clarifyPlan',reason:reason+' 没有改动工作台。',noPlan})
const summary=/^(?:完成后|最后)?(?:给我汇报|汇报给我|告诉我|看看|列出|给我看|查看|核对|确认|检查|汇报|总结)(?:一下)?(?:结果|建好了什么|完成了什么|都建了什么|新建的内容|是否成功|建好了吗|刚才的记录|执行结果|今天的待办|待办|项目和待办|任务清单)?$/
const inProject=/^(?:给|为|在)(.{1,65}?)(?:新建|创建|建|建立)(?:一?[个张笔])?(?:项目|工单|订单)$/
const newProject=/^(?:新增|创建|建立|新建|建)(?:一?个)?(?:项目|工单|订单)(?:叫做|叫|名为|名称是|为|是)?[\s：:]*(.+)$/
const inExisting=/^(?:在|给|为)(.{1,65}?)(?:项目|工单|订单)(?:下|中|里|里边|里头)?[：: ]*(.*)$/
const todo=/^(?:提醒我|提醒一下我|记一下|记个待办|记一条待办|加(?:一条|个)?待办|新增待办|添加待办|创建待办|待办|记下|记住要|加(?:一条|个)?任务|新建任务|添加任务|安排任务)[\s：:]*(.+)$/
const ask=/^(?:请你|请|帮我|麻烦你|麻烦|先|再帮我|再|并且|并|然后|顺便|最后|同时|\s)+/
function parseWork(line,project){
 let t=line.trim().replace(ask,'')
 const personName=t.match(/^(?:新增|添加|新建)(?:一位|一名|一个)?(?:员工|同事|师傅|店员)(?:叫做|叫|姓名是|名为|[：:\s])?\s*([\p{Script=Han}a-zA-Z·]{2,14})$/u)
 if(personName&&!/(?:进度|状态|资料|任务|设置|账号|权限|并|然后|明天|今天|之后|工作|负责|跟进)/.test(personName[1]))return {kind:'staff',title:personName[1]}
 let m=t.match(inProject)||t.match(newProject)||t.match(/^(?:新增|创建|建立|新建|建)(?:一?个)?(?:名为|叫做|叫)?[「“]?(.{1,65}?)[」”]?(?:的)?(?:项目|订单|工单)$/)
 if(m)return /^(?:一?个|新|新的|一?个新的?|名为|叫做|叫)$/.test(m[1])?null:{kind:'project',title:clean(m[1])}
 if(summary.test(t)&&t.length>2)return {kind:'report'}
 if((m=t.match(inExisting))){
  project=clean(m[1]);t=m[2].replace(ask,'')
  if(!t)return {kind:'select',project}
 }
 t=t.replace(/^(?:给项目)?(?:加|安排|添加|设置|创建)一?[个条](.+?)的(?:待办|任务)$/,'待办$1')
 let due='',owner=''
 function leadingDate(){
  const d=t.match(new RegExp('^'+time+'\\s*'))
  if(d){if(due)return false;due=d[1];t=t.slice(d[0].length).trim()}
  return true
 }
 leadingDate()
 const person=t.match(/^(?:让|安排|交给|指派给)([\p{Script=Han}a-zA-Z]{1,14}?)(?:负责|处理一下|完成|做一下|[：: ]+)(.+)$/u)
 if(person){owner=person[1];t=person[2].trim()}
 else if((m=t.match(todo)))t=m[1].trim()
 else if(!project||!due||/^(?:发|删除|停止|取消|调用|支付|转账|打开|关闭)/.test(t))return null
 if(!leadingDate())return null
 const end=t.match(new RegExp('(?:，?截止(?:到|日期)?|[， ]?于)'+time+'(?:前)?$'))
 if(end){if(due)return null;due=end[1];t=t.slice(0,-end[0].length)}
 if(due)t=t.replace(/^提醒我/,'')
 if(!t||/^(?:截止|前|提醒|安排)$|(?:[上下]午|早上|晚上|中午|\d+[点时]|\d+:\d+|周[一二三四五六日天]|下周|每[天周月]|下个月|\d+月\d+日)/.test(t))return null
 return {kind:'todo',title:clean(t),project,owner,due}
}
// Accept only independently dated, unambiguous task clauses. Never infer a
// person or silently turn an external action into an executed operation.
export function parseDatedTask(raw,project){
 const t=raw.trim().replace(ask,'')
 if(!/^(?:今天|明天|后天|\d{4}-\d{2}-\d{2})/.test(t)||noWrite(t)||sensitive(t))return null
 const x=parseWork(t,project)
 if(x?.kind!=='todo'||x.project!==project||!x.due||!validTitle(x.title)||x.title.length>130)return null
 if(/^(?:交给|让|安排|由|请|指派给|转给|取消|新增|停用|付款|通知|发布|投递|下单|删|别|先不|不要)|负责|截止|今天|明天|后天|[，,；;。]/.test(x.title))return null
 if(/^\d/.test(x.due)&&!isDate(x.due))return null
 return x
}
export function parseWorkflow(raw,context={}){
 const text=raw.trim().replace(/[。！!]+$/,'')
 if(/^(?:请|帮我|查一下|查看|查询|看看|列出|显示|\s)*(?:今天|我今天|今日|我的)?(?:的|还有|有|需要|有哪些|什么|哪些|未完成的|还剩|要处理的)*(?:待办|任务|工作)(?:清单|有哪些|有什么|都有哪些|还剩哪些)?[？?]?$/.test(text))return {name:'today'}
 const pieces=text.replace(/^(记个待办|记一下|待办|添加待办)[，,]\s*/,"$1 ")
  .replace(/(项目|订单|工单)[，,]\s*(?:项目名|名字|名称)(?:叫|是|为)/,'$1叫')
  .replace(/[，,]\s*(今天|明天|后天|\d{4}-\d{2}-\d{2})截止(?=$|[，,。；;])/g,'截止$1')
  .replace(/(?:，|,)?\s*(?:然后|并且|顺便|再帮我|同时|并|再)(?=(?:给|为|在|提醒我|让|明天|今天|后天|添加|新建|创建|记个|告诉我|查看|列出|核对|安排|加个|设置一个))/g,'，')
  .split(/[,，;；。\n]+/).map(t=>t.trim()).filter(Boolean)
 if(context.pending==='projectName'&&!noWrite(text)&&!/^(?:不|别|算了|取消|放弃|先|暂|今天|查看|看看|不要|不用|停止|退出|先别|帮我|记个|创建|新建|请)/.test(text)&&validTitle(text)&&text.length<=65){
  const title=clean(text.replace(/^(?:项目名|名字|名称)?(?:就叫|叫做|叫|是|为)/,''))
  if(title)return {name:'workflow',steps:[{kind:'project',title}],review:true}
 }
 if(/^(?:新增|创建|建立|新建|建)(?:一?个)?(?:新(?:的)?)?(?:项目|工单|订单)(?:叫做|叫|名为)?$/.test(text.replace(ask,'')))return {name:'clarifyPlan',pending:'projectName',noPlan:true,reason:'项目叫什么名字？告诉我名称，核对后再建立。'}
 const progress=text.match(/^(?:帮我)?(?:查看|看看|查一下|查查|列出|核对)(?:一下)?(.{1,65}?)(?:项目|订单|工单)(?:的)?(?:进度|任务|待办|情况|进展|还有什么没做)[?？]?$/)
 if(progress)return {name:'progress',project:['这个','该','刚才的'].includes(progress[1])?context.project:clean(progress[1])}
 const finish=text.match(/^(?:请|帮我)?把(.{1,65}?)(?:项目|工单|订单)(?:里的|下的|的)?(.{1,130}?)(?:标记为完成|标为完成|标成已完成|改到今天|改到明天|改到后天|推迟到明天|推迟到后天)$/)
 if(finish&&!noWrite(text)){
  const name=['这个','该','刚才的'].includes(finish[1])?context.project:clean(finish[1])
  if(!name)return invalid('请告诉我项目名称。')
  const due=text.match(/(今天|明天|后天)$/)?.[1]
  return {name:'workflow',steps:[{kind:due?'move':'complete',project:name,title:clean(finish[2]),due}],review:false}
 }
 const isWork=/(?:添加|新增|新建)(?:一位|一名|一个)?(?:员工|同事|师傅|店员)|(?:新建|建立|建|创建|新增)(?:一?个)?(?:项目|工单|订单)|提醒我|待办|添加任务|新建任务/.test(text)
 const isRef=/^(?:这个项目|刚才的项目|该项目|它|这个工单|这笔订单)$/
 if(!isWork&&!/^(请|帮我|再|给|为|在|让|安排|交给|指派给|新建|建|创建|建立)/.test(text))return null
 if(noWrite(text)||/^(?:写|生成|拟|转述|翻译|解释|假如|假定|能不能|要是|比如|演示|讨论|先不|别|不|仅|只看)|(?:不要|别建|先不|不建|不用|不必|暂不|先别|无需|是否|不能|别提醒|取消提醒)/.test(text)){
  return isWork&&/^(?:请|先|勿|不要|别|不|暂|无需|先别|给|帮我|建|新建|创建|明天|今天)/.test(text)?invalid('未确认执行意图。',true):null
 }
 if(pieces.length>8)return isWork?invalid('一次最多处理 8 步。'):null
 const steps=[]
 let count=null
 let project=/^(?:再|接着|继续)(?:帮我)?(?:加|安排|提醒|记|今天|明天|后天)/.test(text)?context.project||'':''
 for(const piece of pieces){
  const amount=piece.match(/^(?:再|并)?(?:安排|创建|添加|加)(?:以下)?([1-8一二两三四五六七八])[个条项](?:任务|待办)[：:]?$/)
  if(amount&&count===null){
   count=Number(amount[1])||'一二三四五六七八'.indexOf(amount[1].replace('两','二'))+1
   continue
  }
  const r=parseWork(piece,project)
  if(!r||'title' in r&&!validTitle(r.title)||r.project&&!validTitle(r.project)){
   if(steps.length||isWork&&/^(?:请|帮我|先|创建|建立|新建|记个待办|给|提醒我|明天提醒我|今天提醒我|添加待办|在)/.test(text)&&pieces.length>1)
    return invalid('请把「'+piece.slice(0,40)+'」写成明确的项目名、事项和日期。')
   if(/^(?:今天|明天|后天)?提醒我/.test(text)||/^(?:记个待办|待办|创建项目|新建项目|添加待办)/.test(text))return invalid('工作台可以登记截止日，暂不提供定时推送。请写清需要跟进的事项。')
   return null
  }
  if(r.kind==='project')project=r.title
  if(r.kind==='select'||r.kind==='todo'){
   if(isRef.test(r.project+'项目')||isRef.test(r.project)){
    r.project=project||context.project||''
    if(!r.project)return invalid('请指定项目名称。')
   }
   if(r.project)project=r.project
  }
  steps.push(r)
 }
 if(count!==null&&steps.filter(x=>x.kind==='todo').length!==count)return invalid('任务数量和列出的事项不一致。')
 if(!steps.some(r=>['project','todo','staff'].includes(r.kind)))return null
 if(steps.at(-1).kind==='select'||steps.some((r,i)=>r.kind==='report'&&i!==steps.length-1))return invalid('请把要做的事写在前面，最后再核对结果。')
 if(steps.some((x,i)=>x.kind==='select'&&steps[i+1]?.kind!=='todo'))return invalid('请在已有项目后面写明要安排的事项。')
 const actions=steps.filter(r=>r.kind!=='select'&&r.kind!=='report')
 return {name:'workflow',steps:actions,review:actions.some(a=>a.owner||a.kind==='staff')}
}
export function outline(steps,term='项目'){
 return steps.map((x,i)=>(i+1)+'. '+(x.kind==='staff'?'登记员工「'+x.title+'」':x.kind==='project'?'建立或使用'+term+'「'+x.title+'」':[x.project||'个人待办',x.title,x.owner?'交给 '+x.owner:'自己负责',x.due||'未设日期'].join(' · '))).join('\n')
}
const id=()=> 'i'+randomUUID()
export async function executeWorkflow(steps,{store,space,day,request,signal,step,checkpoint,term='项目',preview=false}){
 if(!Array.isArray(steps)||!steps.length)throw Error('tool')
 const base=store.get(space,day),commands=[],checks=[],receipts=[]
 let current=base,selected=null
 const openProject=name=>{
  const hits=current.projects.filter(p=>p.name===name&&!p.closed)
  if(hits.length!==1)stop('找不到唯一进行中的'+term+'「'+name+'」。请核对名称。')
  return hits[0]
 }
 const apply=cmd=>{
  const key=id()
  current=change(current,cmd,day,key,'对话')
  commands.push({id:key,cmd})
  return key
 }
 await runSteps(steps,{signal,step},x=>{
  signal.throwIfAborted()
  if(!['project','todo','staff','complete','move'].includes(x.kind)||typeof x.title!=='string'||!validTitle(x.title)||x.title.length>(x.kind==='project'?65:130)||sensitive(x.title))throw Error('tool')
  if(x.kind==='staff'){
   const hits=current.people.filter(t=>t.name===x.title)
   if(hits.length>1||hits[0]?.left)stop('员工姓名重复或已离岗，请先核对员工记录。')
   const key=hits[0]?.id||apply({type:'staff',name:x.title,role:'未设岗位'})
   checks.push(s=>s.people.some(v=>v.id===key&&v.name===x.title&&!v.left))
   receipts.push((hits.length?'沿用员工':'已登记员工')+' · '+x.title)
   return
  }
  if(x.kind==='project'){
   const exists=current.projects.some(p=>p.name===x.title)
   if(!exists)apply({type:'o-project',name:x.title})
   const p=selected=openProject(x.title)
   checks.push(s=>s.projects.some(v=>v.id===p.id&&v.name===x.title&&!v.closed))
   receipts.push((exists?'沿用':'已建')+term+' · '+x.title)
   return
  }
  const due=date(day,x.due)
  const p=x.project?openProject(x.project):null
  if(p)selected=p
  const staff=x.owner?current.people.filter(u=>!u.left&&u.name===x.owner):[]
  if(x.owner&&(!p||staff.length!==1))stop('请指定一个进行中的'+term+'和唯一在岗的负责人「'+x.owner+'」。')
  const owner=x.owner?staff[0].id:'self'
  const find=s=>p?s.tasks.filter(t=>t.project===p.id&&t.title===x.title&&!t.finished):(s.office?.jots||[]).filter(t=>t.todo&&!t.closed&&t.title===x.title)
  const existing=find(current)
  if(x.kind==='move'||x.kind==='complete'){
   const t=existing[0]
   if(!p||existing.length!==1||t.owner!=='self'||t.state==='待验收')stop('请指定一个由我负责、尚未完成的任务。不能替员工验收。')
   const done=x.kind==='complete'
   if(done)apply({type:'o-decide',id:t.id,body:'本人在工作台确认完成'})
   else if(due!==t.due)apply({type:'o-assign',id:t.id,due})
   checks.push(s=>s.tasks.some(v=>v.id===t.id&&v.project===p.id&&(done?v.finished===day:v.due===due)))
   receipts.push(p.name+' · '+x.title+' · '+(done?'已办完':'截止 '+due))
   return
  }
  if(existing.length>1||existing.some(t=>(t.due||'')!==due||(t.owner||'self')!==owner))stop('已有同名待办「'+x.title+'」，请核对日期和负责人。')
  const key=existing[0]?.id||apply({type:'o-entry',owner,project:p?.id||'',body:x.title,title:x.title,due})
  checks.push(s=>find(s).some(t=>t.id===key&&(t.due||'')===due&&(t.owner||'self')===owner))
  receipts.push((existing.length?'待办已存在，没有重复添加':'已加入待办')+' · '+[p?.name,x.title,x.owner,due].filter(Boolean).join(' · '))
 },()=>checks.every(ok=>ok(current)))
 const verify=s=>{if(!checks.every(ok=>ok(s)))throw Error('write')}
 verify(current)
 signal.throwIfAborted()
 step('回读并核对工作台记录')
 const result={reply:receipts.join('\n')+(steps.some(x=>x.kind==='todo'&&x.due)?'\n日期已核对，仅登记到工作台，不发送通知。':steps.some(x=>x.owner)?'\n未对外发送消息。':''),
  open:selected?'projects':steps.every(x=>x.kind==='staff')?'team':'today',projectId:selected?.id||'',projectName:selected?.name||'',verified:checks.length,localResult:true}
 if(preview)return result
 if(commands.length){
  checkpoint(current.rev,result)
  store.commit(space,base,current,{actor:'agent:本机助手',via:'对话',cid:request,
   command:commands.length===1?commands[0].cmd:{type:'desk-plan',commands},
   verify:()=>verify(store.get(space,day))})
 }else verify(store.get(space,day))
 return result
}
