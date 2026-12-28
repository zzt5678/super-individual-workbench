// The shape of 1.8, still in use on some computers. 1.8 cannot write a request to the model: it sends a question, what was
// said before and what it has looked up, and the service writes the prompt and checks the one call that comes back
// (operator/chat/old18.mjs). This file is what both ends agree on. A workbench of today uses it only in front of a service
// that knows nothing else yet. Never accept a model, API URL, credential, callback or tool implementation from here.
import {ID,exact} from './protocol.mjs'
const str=description=>({type:'string',description})
const one=(values,description)=>({type:'string',enum:values,description})
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
const fn=(name,description,properties={},required=[])=>({type:'function',function:{name,description,parameters:schema(properties,required)}})
const deliver=one(['records','table','text','application'],'整条用户要求的最终交付物，和这一步无关。要存入或修改业务数据必须是 records，下载表是 table，应用部署是 application，单纯查看是 text。')
const step=schema({kind:one(['project','staff','todo','move','complete'],'动作类型'),title:str('照用户原文写名称或事项，保留关键规格，不补行业后缀'),project:str('项目全名，引用当前项目用 @current，独立个人待办用 @personal'),owner:str('仅填写明确指派的员工姓名，否则省略'),due:str('YYYY-MM-DD 或今天、明天、后天；没有日期就省略')},['kind','title'])
export const catalog=[
 fn('inspect','检查用户提供的 GitHub 目标。用户换链接时保留上次目标，先检查新链接，不能要求用户重复原任务。',{source:str('本轮链接编号，例如 S1'),goal:one(['inspect','deploy'],'用户要本机部署或启动才选 deploy，只问情况或只提供地址时选 inspect')},['source','goal']),
 fn('launch','根据检查结果启动、复用或验证本机程序。优先已有可用功能和完整应用，避免误用展示页。',{route:str('工具返回的候选代号')},['route']),
 fn('lookup','原样查看本机业务列表或状态，返回结果由本机直接展示。要求自选列、排序、分析、制表或下载时直接用 compute。',{deliver,name:one(['today','team','assets','projects','progress','follow','finished','settings','tools','environment','vault','recheck','tasks','drawings'],'今日/员工/资产/项目/进度/催办草稿/已完成/设置/工具/电脑环境/聊天资料库/复验/表格组件/图纸组件'),project:str('progress 时填写准确项目名或 @current')},['deliver','name']),
 fn('compute','本机算数、筛选、跨表分析、制作或修订可下载的表格。直接计算，无需先读取列表。data.today 是当前日期，data.projects 是 {name,next,closed} 数组，data.tasks 是全部任务，data.current 仅含这单的任务，二者均为 {title,project,owner,due,finished} 数组，data.people 是 {name,role} 数组，data.previous 是上一张二维表（含第一行表头）。',{deliver,title:str('简短标题'),format:one(['table','text'],'用户要表格、文件或下载时必须选 table'),code:str('JavaScript 函数体，直接 return 字符串或二维数组。table 必须返回表头和全部数据行。没有系统、文件、网络或第三方包。不要将未计算的估值冒充结果。')},['deliver','title','format','code']),
 fn('plan','按要求新建或修改工作台记录，直接调用本工具即可。它会自动查找和沿用已有项目，不存在时新建，不需要先查列表。用一个计划包含全部相关步骤，先建员工和项目，再建任务。项目内工作必须带项目名。只执行明确要求，不对外发送。',{steps:{type:'array',items:step,minItems:1}},['steps']),
 fn('preferences','修改工作台偏好，只填用户要求变更的字段。',{name:str('单位名称'),industry:str('行业'),address:str('如何称呼用户'),staff:str('员工的统一称谓'),accent:str('深色 #rrggbb'),size:one(['标准','大号','特大']),style:one(['简洁','详细']),home:one(['对话','工作台'])}),
 fn('finish','交付本机已核对的结果。若缺少要求的表格或其他步骤，先用相应工具完成。'),
 fn('ask','只有缺少执行必需且工具查不到的信息时才向用户提问。',{question:str('简短、具体的问题')},['question'])
]
const types=new Map(catalog.map(t=>[t.function.name,t.function]))
export const agentNames=[...types.keys()]
const record=o=>o&&typeof o==='object'&&!Array.isArray(o)
export const validCall=(name,args)=>types.has(name)&&record(args)&&Object.keys(args).every(k=>Object.hasOwn(types.get(name).parameters.properties,k))
export function validContext(x){
 return record(x)&&Object.keys(x).sort().join(',')==='active,context,observations'&&
  typeof x.context==='string'&&Array.isArray(x.active)&&x.active.length>0&&
  new Set(x.active).size===x.active.length&&x.active.every(t=>types.has(t))&&
  Array.isArray(x.observations)&&x.observations.every(v=>record(v)&&Object.keys(v).sort().join(',')==='args,id,output,tool'&&
    /^call_\d+$/.test(v.id)&&record(v.output)&&record(v.args)&&(types.has(v.tool)||v.tool==='repair'))
}
// ---------- questions and what comes back ----------
export const textOk=(s,max)=>typeof s==='string'&&!!s.trim()&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(s)
export const sensitive=t=>/(?:sw[th]_[A-Za-z0-9_-]{20,}|sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|-----BEGIN (?:[\w ]+ )?PRIVATE KEY|WB1-[DS]-|Authorization\s*:\s*Bearer\s+|(?:api[_ -]?key|密钥|密码|口令|access[_ -]?token)\s*[:=：]\s*\S{4,})/i.test(t)
export const checkTexts=['虚构对话验收。请记住本轮的临时代号是“杏雨73”，这一条只回复“收到”。','刚才的临时代号是什么？只回复代号，不加标点。']
export const styleKeys=['简洁','详细']
export const statuses=['unknown','sample','failed']
export const groups=['general','settings','work','setup','collaborate']
// Nobody counts the characters of a question, of what was said before or of what was looked up: the model reads a million
// tokens. This is only the size at which something has gone wrong.
const LIMIT=4000000
export function validOld(x){
 if(x?.mode==='agent'){
  const {agent,...base}=x
  return x.trial===0&&validContext(agent)&&!sensitive(JSON.stringify(agent))&&validOld({...base,mode:'general'})
 }
 if(!exact(x,['id','text','history','mode','style','status','trial'])||!ID.test(x.id)||typeof x.id!=='string'||!textOk(x.text,LIMIT)||sensitive(x.text)||!groups.includes(x.mode)||!styleKeys.includes(x.style)||!statuses.includes(x.status)||![0,1,2].includes(x.trial))return false
 if(!Array.isArray(x.history)||x.history.some(row=>!exact(row,['question','answer'])||!textOk(row.question,LIMIT)||!textOk(row.answer,LIMIT)||sensitive(row.question)||sensitive(row.answer)))return false
 return x.trial===0||x.text===checkTexts[x.trial-1]&&x.history.length===x.trial-1&&(!x.history.length||x.history[0].question===checkTexts[0])
}
export const fieldNames=['name','industry','accent','staff','address','style','size','home']
export const readers=['settings','today','follow','projects','environment','vault','recheck','tools','tasks','drawings','panel']
export const mutations=['todo','project']
export const jobSchema={type:'object',additionalProperties:false,required:['kind','title'],properties:{
 kind:one(['project','todo']),title:{type:'string'},project:{type:'string'},owner:{type:'string'},due:{type:'string'}
}}
export function accepted(name,args){
 if(name==='plan')return exact(args,['steps'])&&Array.isArray(args.steps)&&args.steps.length>0&&args.steps.length<=8&&args.steps.every(s=>
  s&&['project','todo'].includes(s.kind)&&textOk(s.title,s.kind==='project'?65:130)&&
  Object.entries(s).every(([k,v])=>Object.hasOwn(jobSchema.properties,k)&&typeof v==='string'&&v===v.trim()&&!sensitive(v)&&!/[\p{Cc}\p{Cf}<>]/u.test(v))&&
  (s.kind==='project'?exact(s,['kind','title']):(!s.owner||!!s.project)&&(!s.due||/^(今天|明天|后天|\d{4}-\d{2}-\d{2})$/.test(s.due))&&(s.project||'').length<=65&&(s.owner||'').length<=40))
 if(name==='workbench')return exact(args,['name'])&&readers.includes(args.name)
 if(name==='preferences')return !!args&&typeof args==='object'&&!Array.isArray(args)&&Object.keys(args).length>0&&Object.entries(args).every(([k,v])=>fieldNames.includes(k)&&typeof v==='string'&&v.length<=40)
 if(name==='record')return (exact(args,['name','title'])||exact(args,['name','title','due']))&&mutations.includes(args.name)&&textOk(args.title,130)&&(!Object.hasOwn(args,'due')||typeof args.due==='string'&&/^(?:今天|明天|后天|\d{4}-\d{2}-\d{2})?$/.test(args.due))
 return false
}
