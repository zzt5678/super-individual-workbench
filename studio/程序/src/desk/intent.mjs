// The relay can return either the original single-record tool or a full plan.
// The user message, never a model answer, supplies missing dated steps.
import {noWrite} from './profile.mjs'
import {parseDatedTask} from './workflow.mjs'

const registration=/(?:登记|录入|立项|新建|创建|建立|新增|建成|建一[个张笔]|记为|建为)[^，。；,;\n]{0,32}?(项目|订单|工单)/u
const counted=/(?:安排|排|加|添加|设置|列|登记|跟进|创建|记下|挂上|挂|设)(?:上|好|以下|这|下面|另外|给我|共|一共|这几)?\s*([一二两三四五六七八九十\d]+)\s*[件条项个](?:事(?:项|情)?|任务|待办|工作|跟进)(?:事项)?/u
const afterDate=/(?:^|[，,、；;。\n：:])\s*(?:再|然后|并)?(?:今天|明天|后天|\d{4}-\d{2}-\d{2})/gu
const clarify=(why)=>({name:'clarifyPlan',reason:why+' 没有写入工作台。',noPlan:true})
export function registrationIntent(text){
 if(noWrite(text))return null
 const create=registration.exec(text)
 if(!create)return null
 const at=create.index+create[0].length
 const tail=text.slice(at).trim().replace(/[。!！]+$/,'')
 const n=counted.exec(tail)
 const dates=Array.from(tail.matchAll(afterDate))
 const needsTasks=n||/(?:并|再|也|还|同时|然后).{0,24}(?:安排|待办|任务|提醒我|排[一二两三四五六七八九十\d])/.test(tail)||dates.length>1
 if(!needsTasks)return {term:create[1],count:0}
 const count=n?(Number(n[1])||'一二三四五六七八'.indexOf(n[1].replace('两','二'))+1):dates.length
 const body=n?tail.slice(n.index+n[0].length):dates.length?tail.slice(dates[0].index):''
 const clauses=body.replace(/^[：:，,、；;。\n\s]+/,'').split(/[，,、；;。\n]+/).map(t=>t.trim()).filter(Boolean)
 // Older relays accept only one tool call per turn. If the text separates
 // the project from a counted work list, send just the registration clause.
 // Never drop qualifiers that could change the user's intent.
 const intro=text.slice(0,at)
 const connector=n?tail.slice(0,n.index):''
 const standalone=n&&/^[\s，,、；;。\n]*(?:并且|并|再|请|同时|然后|另)?(?:在(?:这张|这个|该|本|这笔)?(?:订单|工单|项目|单子|业务)(?:下面|下|中|里))?(?:给我|为我)?$/u.test(connector)
 const primary=standalone?intro:text
 return {term:create[1],count,clauses,primary}
}
export function checkedRegistration(text,intent,job){
 if(!intent)return job
 if(job?.name!=='workflow'||job.steps[0]?.kind!=='project')return clarify('没有取得可核对的'+intent.term+'名称，请写清要建立的'+intent.term+'。')
 const [project,...tasks]=job.steps
 if(!(intent.primary||text).includes(project.title))return clarify('返回的名称与原话不一致，请明确名称。')
 if(!intent.clauses)return tasks.length?clarify('返回了额外任务，请核对要登记的内容。'):job
 const {count,clauses}=intent
 if(count<1||count>7||clauses.length!==count)return clarify('任务数量与原话没有对齐，请逐项列出日期和事项。')
 const items=clauses.map(t=>parseDatedTask(t,project.title))
 if(items.some(t=>!t)||new Set(items.map(t=>t.title)).size!==count)return clarify('有事项的名称、日期或负责人不明确，请逐项说明。')
 if(tasks.length){
  if(tasks.length!==count||items.some((item,i)=>['kind','project','title','owner','due'].some(k=>(tasks[i][k]||'')!==(item[k]||''))))return clarify('服务返回的计划与逐项核对的结果不符，请核对后再试。')
  return job
 }
 return {...job,steps:[project,...items],supplemented:items.length,review:true}
}
