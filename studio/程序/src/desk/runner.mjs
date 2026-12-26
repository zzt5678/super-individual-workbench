// Workbench adaptation of the step/checkpoint and keyed replay patterns.
// See operator/chat/HARNESS.md for upstream revisions, changes and licenses.
import {setImmediate as yieldTurn} from 'node:timers/promises'
const fail=key=>{throw Error(key)}

// Persist each boundary before the next tool. Work in a private candidate
// snapshot until the whole operation has passed its domain checks.
export async function runSteps(steps,{signal,step},apply,observe){
 if(!Array.isArray(steps)||steps.length<1)fail('tool')
 const deadline=performance.now()+10000
 for(const [index,action] of steps.entries()){
  await yieldTurn(undefined,{signal})
  if(performance.now()>deadline)fail('busy')
  const label='第 '+(index+1)+'/'+steps.length+' 步 · '
  step(label+({staff:'核对员工姓名',project:'查找或建立项目',todo:'安排待办',complete:'核对完成状态',move:'调整截止日期'}[action.kind]||'检查操作'))
  apply(action)
  if(!observe())fail('write')
  step(label+'预检通过')
 }
 await yieldTurn(undefined,{signal})
 signal.throwIfAborted()
}

// The session log and business ledger are two SQLite databases. Persist a
// pending receipt first. On restart match its operation id and exact revision
// to the business journal. Never execute an interrupted write a second time.
export function recoverReceipts(journal,store,space,now){
 for(const row of journal.interrupted()){
  const pending=row.checkpoint
  if(!pending)continue
  if(store.committed(space,row.id,pending.revision)){
   Object.assign(row,pending.result,{stage:'done',ended:now(),note:'已从工作台写入记录恢复回执，没有重复执行。'})
  }else{
   row.note='未查到对应的提交记录。请核对工作台后再决定是否继续。'
  }
  delete row.checkpoint
  journal.save(row)
 }
}

// An explicitly chosen text client can suggest work. Only the initial
// request and a fixed format hint may leave the machine. No project list,
// local tool output or content returned by a previous client is forwarded.
export async function propose({ask,text,signal,step,accept}){
 const spec='请只起草工作台计划，输出纯 JSON，不能调用工具。只允许新建或沿用项目，以及添加待办。格式为 {"steps":[{"kind":"project","title":"项目全名"},{"kind":"todo","title":"一项具体工作","project":"项目全名","due":"明天"}]}。最多 8 步。已有项目不需要创建。个人待办省略 project。仅用户明确给出员工姓名时才填写 owner，必须有项目。日期限今天、明天、后天或 YYYY-MM-DD，没指定就省略。不要虚构项目名称、人名或日期。不确定或无法完成返回 {"steps":[]}。'
 for(let i=0;i<2;i++){
  signal.throwIfAborted()
  step(i?'计划格式有误，重新整理一次':'整理可在工作台执行的步骤')
  const value=await ask(spec+(i?' 上一版未通过格式核对，请只使用上述字段，顶层必须是 steps 对象。':'')+'\n用户原话\n'+text)
  signal.throwIfAborted()
  let draft
  try{draft=JSON.parse(value.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''))}catch{}
  if(Array.isArray(draft?.steps)&&!draft.steps.length)break
  if(accept('plan',draft))return draft.steps
 }
 throw Object.assign(Error('tool'),{userText:'没有得到可核对的计划，未执行。请补充项目名称、待办和截止日期。'})
}
