import {validContext,agentRequest} from './agent-wire.mjs'
// Protocol for the short lived, device-bound conversation service. No remote addresses,
// model overrides, direct model messages, filesystem parameters, or executable instructions.
export const MODEL='studio-chat'
export const ID=/^[a-f0-9]{32}$/
export const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
export const textOk=(s,max)=>typeof s==='string'&&!!s.trim()&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(s)
export const sensitive=t=>/(?:sw[th]_[A-Za-z0-9_-]{20,}|sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|-----BEGIN (?:[\w ]+ )?PRIVATE KEY|WB1-[DS]-|Authorization\s*:\s*Bearer\s+|(?:api[_ -]?key|密钥|密码|口令|access[_ -]?token)\s*[:=：]\s*\S{4,})/i.test(t)
export const checkTexts=['虚构对话验收。请记住本轮的临时代号是“杏雨73”，这一条只回复“收到”。','刚才的临时代号是什么？只回复代号，不加标点。']
export const packet=({key,nonce,ts,input})=>Buffer.from(JSON.stringify(['studio-chat/v1',key,ts,nonce,input]))
export const styleKeys=['简洁','详细']
export const statuses=['unknown','sample','failed']
export const groups=['general','settings','work','setup','collaborate']
export const LIMIT=3500
export function validInput(x){
 if(x?.mode==='agent'){
  const {agent,...base}=x
  return x.trial===0&&validContext(agent)&&!sensitive(JSON.stringify(agent))&&validInput({...base,mode:'general'})
 }
 if(!exact(x,['id','text','history','mode','style','status','trial'])||!ID.test(x.id)||typeof x.id!=='string'||!textOk(x.text,LIMIT)||sensitive(x.text)||!groups.includes(x.mode)||!styleKeys.includes(x.style)||!statuses.includes(x.status)||![0,1,2].includes(x.trial))return false
 if(!Array.isArray(x.history)||x.history.length>6||x.history.some(row=>!exact(row,['question','answer'])||!textOk(row.question,1600)||!textOk(row.answer,2000)||sensitive(row.question)||sensitive(row.answer)))return false
 if(JSON.stringify(x.history).length>6400)return false
 return x.trial===0||x.text===checkTexts[x.trial-1]&&x.history.length===x.trial-1&&(!x.history.length||x.history[0].question===checkTexts[0])
}
export const fieldNames=['name','industry','accent','staff','address','style','size','home']
const readers=['settings','today','follow','projects','environment','vault','recheck','tools','tasks','drawings','panel']
const mutations=['todo','project']
const tool=(name,description,properties,required=[])=>({type:'function',function:{name,description,parameters:{type:'object',properties,required,additionalProperties:false}}})
const one=values=>({type:'string',enum:values})
const action=tool('workbench','从工作台核对真实状态或打开功能。settings 查偏好，today 今日工作，follow 哪些要催，projects 查项目，environment 本机工具检测，vault 聊天工具部署状态，recheck 虚构样例复验，tools 工具列表，tasks 核验表格组件，drawings 核验图纸组件，panel 打开手动设置。只有用户明确提出时才调用。',{name:one(readers)},['name'])
const configure=tool('preferences','只在明确要求修改工作台设置时，提出需要变更的字段。name 是店名或单位名，industry 是行业，address 是怎么称呼本人，staff 是团队成员的统一称呼。颜色使用深色 #rrggbb。没有提到的字段不填。',{name:{type:'string'},industry:{type:'string'},address:{type:'string'},staff:{type:'string'},accent:{type:'string'},style:one(styleKeys),size:one(['标准','大号','特大']),home:one(['对话','工作台'])})
const write=tool('record','用户要求创建待办或项目时，拟一项本机记录。日期仅可填写今天、明天、后天或用户明确给的 YYYY-MM-DD，不明确则留空。',{name:one(mutations),title:{type:'string'},due:{type:'string'}},['name','title'])
const jobSchema={type:'object',additionalProperties:false,required:['kind','title'],properties:{
 kind:one(['project','todo']),title:{type:'string'},project:{type:'string'},owner:{type:'string'},due:{type:'string'}
}}
const plan=tool('plan','给一个或多个项目安排任务，最多八步。先 project，再 todo。todo.project 要写对应项目全名，个人待办省略。只写明确指定的负责人，日期限今天、明天、后天或 YYYY-MM-DD。不要推测缺失的名称或日期。执行前用户会核对整个计划。',{steps:{type:'array',items:jobSchema,minItems:1,maxItems:8}},['steps'])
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
export function providerInput(q){
 if(!validInput(q))throw Error('invalid')
 if(q.mode==='agent')return agentRequest(q,MODEL)
 const condition={sample:'聊天工具只读组件的虚构样例已通过，未证明接入真实聊天。',unknown:'没有收到聊天工具项目状态。',failed:'聊天组件尚未通过验证。'}[q.status]
 const collab=q.mode==='collaborate'?'这次你和老板自己的 AI 分工。写简短的执行步骤、验收标准和可交给另一位助手的具体任务，最多四点，不虚构已执行。':''
 const policy=collab+'你是实体经营者的工作台助手。用简明自然的中文，先给结果，少用术语。可以多轮讨论、起草内容或调用工具。不要假装已经查到、设置、发送、安装或执行过任何事。操作只用工具提出，由电脑实际执行并反馈，不能通过回复文字执行。不要虚构业务记录。没有真实资料时直说，必要时只问一个问题。用户只想了解、举例或要求不要修改时不执行。只能读已授权可读资料，不指导绕过保护、提取凭据或索要密钥。不得要求用户关闭安全保护。'+condition+' 回复偏好：'+q.style+'。'
 const input={model:MODEL,messages:[{role:'system',content:policy},...q.history.flatMap(h=>[{role:'user',content:h.question},{role:'assistant',content:h.answer}]),{role:'user',content:q.text}],
  stream:true,temperature:0.25,thinking:{type:'disabled'},max_tokens:q.trial?70:q.style==='详细'?1800:980}
 if(!q.trial&&q.mode!=='collaborate')input.tools=q.mode==='settings'?[configure,action]:q.mode==='setup'?[action]:q.mode==='work'?[write,action,plan]:[action,configure,write,plan]
 return input
}
