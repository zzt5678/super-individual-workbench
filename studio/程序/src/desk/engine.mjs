import {oldProbe,messageReport} from './message-data.mjs'
import {runAssistant} from './agent.mjs'
import {recoverReceipts,propose} from './runner.mjs'
import {registrationIntent,checkedRegistration} from './intent.mjs'
import {parseWorkflow} from './workflow.mjs'
import {uid} from './link.mjs'
import {profileManager,validate,describe,vocabulary,noWrite} from './profile.mjs'
import {ID,LIMIT,checkTexts,accepted,sensitive,textOk,MODEL} from './protocol.mjs'
import {canReceive} from './journal.mjs'
import {createActions,modelAction,parseLocal,confirmNeeded,describeChange,title} from './actions.mjs'
import {writeFileSync,renameSync} from 'node:fs'
import {join} from 'node:path'
export const messages={
 invalid:'请检查输入内容。',conflict:'这条请求已存在，请刷新后再试。',expired:'在线服务已到期。仍可在本机处理项目、待办和文件。',offline:'没连上内置服务，请检查专用网络。',busy:'另一件事正在执行，可等它完成或先停止。',stale:'设置已被更新，未覆盖新值。请重新确认。',denied:'请从这台电脑的工作台进入。',write:'没有核实写入结果，先检查实际记录。',tool:'本次工具请求未通过核对，没有执行。',truncated:'回复中断，没有据此执行任务。',clock:'请校准电脑时间。',binding:'这台设备还没有对话权限。',duplicate:'这条请求已提交，不会重复执行。',rate:'刚才操作较快，请稍后再试。',provider:'内置模型这次没有回复。',cancel:'已停止，没有重发。',blocked:'内容中可能有密钥或密码，请去掉后再发送。',color:'这个颜色太浅，请试试更深的主色。','bad-setting':'设置值无效，请换一个简短的名称或选项。',internal:'本次未能完成，未核实成功。',missing:'当前没有这份任务，请刷新。',revoked:'这个连接已停用，请重新选择。',unknown:'没有匹配到可执行的设置，换个说法试试。'
}
const check=(v,code='invalid')=>{if(!v)throw Error(code)}
const error=e=>e?.userText||(Object.hasOwn(messages,e?.message)?messages[e.message]:messages.internal)
const modes=['builtin','own','duo']
const taskText=(r)=>['本次任务',r.text,r.model&&r.reply?'\n内置助手给出的分工\n'+r.reply:'','\n请直接返回成果和需要我确认的事项，不要代我对外发送。'].filter(Boolean).join('\n')
const matchTab=t=>/名字|店名|行业|门店|字号|页面|颜色|换成|默认|称呼|改名|字体|设置|配置好|切换|工作台叫|回答简短/.test(t)?'settings':/办一件事|待办|项目|客户|催办|派工|任务/.test(t)?'work':/部署|环境|本机工具/.test(t)?'setup':'general'
function exposure(r){
 if(!r)return null
 const {claim,proposal,target,lease,checkpoint,...rest}=r
 // Keep historical records intact and correct past false successes on read.
 if(r.stage==='done'&&r.localResult&&r.agentRun?.tools?.some(t=>t.tool==='compute')&&oldProbe(r.reply)){
  rest.stage='failed';rest.reply='';rest.note='上次只检查了可用字段，没有完成统计。请点「重试」继续。'
 }
 if(proposal&&r.stage==='review')rest.review=describeChange(proposal)
 return rest
}
export function engine({store,journal,brandInput,gateway,agent,provision,project,home,link,host=null,personal,single=false,space="private",now=Date.now}){
 recoverReceipts(journal,store,space,now)
 const profile=profileManager(store,brandInput)
 const execute=createActions({store,profile,agent,provision,project,home,link:single?link:null,space})
 const inflight=new Map()
 let closing=false,trial=null
 const people=()=>single?[]:gateway.tokens.list().filter(canReceive).map(({id,name,scope})=>({id,name,limited:scope==='handoff'}))
 const validMode=m=>modes.includes(m)&&(m==='own'||!!link&&link.until>now())
 const mode=()=>single?'auto':validMode(journal.get('mode'))?journal.get('mode'):validMode('builtin')?'builtin':'own'
 const get=id=>inflight.get(id)?.row||journal.fetch(id)
 const status=()=>!project?'unknown':project.info().ready?'sample':'failed'
 function view(thread){
  check(!thread||ID.test(thread))
  const list=journal.threads()
  const current=thread||list[0]?.thread||''
  const turns=current?journal.page(current).map(r=>exposure(inflight.get(r.id)?.row||r)):[]
  const prefs=profile.read()
  return {thread:current,turns,list,profile:prefs,terms:vocabulary(prefs),last:profile.last(),mode:mode(),own:people(),clients:single?[]:personal?.list()||[],
   link:!!link,until:link?.until||0,ready:validMode('builtin'),project:status(),proof:journal.get('proof'),active:[...inflight.keys()]}
 }
 function context(thread,day){
  const prev=journal.page(thread,3).at(-1)
  return {project:prev?.projectName,previousText:prev?.text,current:profile.read(),previous:prev?.changed||{},pending:prev?.pending||'',day}
 }
 function start(row,work){
  check(!closing,'busy')
  check(![...inflight.values()].some(t=>t.row.thread===row.thread),'busy')
  const ctrl=new AbortController(),signal=ctrl.signal
  const save=()=>{if(!closing)journal.save(row)}
  const step=label=>{signal.throwIfAborted();row.events.push({label,at:now()});save()}
  const ctrlState={row,ctrl}
  inflight.set(row.id,ctrlState)
  const run=Promise.resolve().then(async()=>{
   try{
    await work({signal,step,checkpoint:(revision,result)=>{
     signal.throwIfAborted()
     if(closing)throw Error('cancel')
     row.checkpoint={revision,result}
     save()
    }})
    if(row.stage==='running'||row.stage==='confirming')row.stage=row.needsInput?'clarify':'done'
   }catch(e){
    const cancelled=signal.aborted||e?.message==='cancel'
    row.note=cancelled?messages.cancel:error(e)
    row.stage=cancelled?'cancelled':'failed'
    if(row.model&&row.reply&&!row.verified&&!row.deployment&&!row.proof){
     if(single)row.reply=''
     else row.partial=true
    }
    if(row.planner)row.reply=''
   }finally{
    delete row.checkpoint
    row.ended=now()
    try{journal.save(row)}finally{inflight.delete(row.id)}
   }
   return exposure(row)
  })
  ctrlState.run=run
  run.catch(()=>{})
  return exposure(row)
 }
 async function perform(r,job,auto,ctx){
  if(!job)throw Error('tool')
  if(confirmNeeded(job,auto)){
   if(job.name==='workflow'){job.rev=store.rev(space);job.term=vocabulary(profile.read()).project}
   if(job.name==='patch'){
    const p=profile.read()
    job.expect=Object.fromEntries(Object.keys(job.changes).map(k=>[k,p[k]]))
   }
   r.proposal=job;r.stage='review';r.localResult=true;r.reviewAt=now()
   r.reply=job.supplemented?'在线服务识别了'+job.term+'名称，本机根据原话整理了 '+job.supplemented+' 项任务。请核对后再执行。':'请核对后再执行。'
   return
  }
  ctx.step(title(job))
  const result=await execute(job,{id:r.id,day:r.day,thread:r.thread,...ctx})
  Object.assign(r,result)
  if(result.proposal)r.stage='review'
 }
 function handoff(r){
  r.handoff=taskText(r)
  r.stage='handoff'
  r.events.push({label:'等待交给我的 AI',at:now()})
 }
 function finishTurn(r,answer){
  journal.complete(r,answer,'已贴回我的 AI 的结果')
  return exposure(r)
 }
 function send({id,text,thread,mode:m,tab},day,attachment,local={}){
  if(single&&!attachment)check(m==='auto','denied')
  if(m==='auto'&&!single)m=space==='demo'?'own':mode()
  check(ID.test(thread)&&ID.test(id)&&typeof id==='string'&&typeof thread==='string'&&(modes.includes(m)||m==='auto'&&single)&&['settings','chat'].includes(tab)&&textOk(text,LIMIT))
  text=text.trim()
  check(!sensitive(text),'blocked')
  const old=get(id)
  if(old){
   check(old.thread===thread&&old.mode===m&&old.text===text,'conflict')
   return exposure(old)
  }
  check(![...inflight.values()].some(t=>t.row.thread===thread)&&inflight.size<3,'busy')
  // The packaged single-assistant workspace goes straight to Alma. Old
  // local parsers are only for the offline, demo and legacy editions.
  const useAgent=!!(single&&space==='private'&&host&&link?.native&&validMode('builtin')&&!attachment)
  const prior=useAgent?journal.page(thread,6):null
  const last=useAgent?null:context(thread,day)
  let job=attachment||useAgent?null:parseWorkflow(text,last)||parseLocal(text,last)
  if(space==='demo'){
   check(!attachment&&(m==='own'||m==='auto'),'denied')
   if(!job||!['clarifyPlan','workflow','settings','clarify','patch','undo','projects','progress','today','follow','team','finished','assets','project','todo','complete'].includes(job.name))
    job={name:'clarifyPlan',reason:'示例里可以查进度、建项目、安排任务和调外观。要用真实文件或在线服务，请回到我的工作台。'}
  }
  if(job&&['project','todo'].includes(job.name))job={name:'workflow',steps:[{kind:job.name,title:job.title,due:job.due}],review:true}
  if(single&&(job?.name==='mode'||job?.name==='panel'&&['connect','ai','agent','advanced'].includes(job.panel)))
   job={name:'clarifyPlan',noPlan:true,reason:'直接告诉我想完成的工作即可。例如“给示例单建项目，明天提醒我核对报价”。'}
  if(single&&!attachment&&!job&&!validMode('builtin'))job={name:'clarifyPlan',noPlan:true,
   reason:(link?'在线服务已到期。':'这台工作台尚未连接在线服务。')+'这次没有执行。可以直接查员工进度、建项目、列待办或核对文件。'}
  if(!single&&!job&&!attachment&&m!=='own'){
   check(validMode(m),'expired')
   if(journal.get('mode')==='own')throw Error('conflict')
  }
  const {turn:r}=journal.add(text,thread,id,m)
  r.day=day
  return start(r,async ctx=>{
   const {signal,step}=ctx
   if(attachment){
    const {kind,bytes}=attachment
    step('在本机检查文件')
    const a=agent.use()
    const type=kind==='pdf'?'drawings':'tasks'
    if(!a.summary().some(x=>x.id===type&&x.status==='ready')){
     const job=a.launch(type)
     const cancel=()=>{try{a.cancel(type)}catch{}}
     signal.addEventListener('abort',cancel,{once:true})
     try{const out=await job.wait;signal.throwIfAborted();check(out.stage==='done','tool')}finally{signal.removeEventListener('abort',cancel)}
    }
    step(kind==='pdf'?'读取文字页并核对索引':'核对编号、负责人和日期')
    r.localResult=true
    if(kind==='pdf'){
     const result=await a.execute(type,'put',{scope:'owner',name:attachment.name,bytes})
     r.reply=(result.duplicate?'资料库里已有这份文件。':'已加入本机资料库。')+' 共 '+result.pages+' 页，其中 '+result.indexed+' 页有文字。现在可以输入“查图号 A-103”。'
    }else{
     const data=await a.execute(type,'check',{bytes})
     const labels={missing:'缺编号',shape:'列数不符',duplicate:'重复编号',owner:'缺负责人',date:'日期无效'}
     r.reply='核对了 '+data.rows+' 行。'+(data.affected?data.affected+' 行需要检查。\n'+data.examples.slice(0,20).map(x=>'第 '+x.row+' 行 · '+x.problems.map(k=>labels[k]).join('、')).join('\n')+(data.affected>20?'\n显示前 20 行。':''):'未检出上述格式问题。')
    }
    r.open='agent';return
   }
   if(useAgent){
    return runAssistant({host,link,row:r,prior,store,profile,project,provision,execute,perform,ctx:{...ctx,session:local.session,zone:local.zone}})
   }
   if(job?.name==='mode'){
    check(validMode(job.value),'expired')
    if(job.value==='own')for(const task of inflight.values())if(task.row.model)task.ctrl.abort()
    journal.set('mode',job.value)
    r.localResult=true;r.reply=({own:'已切换到我的 AI。不会调用内置模型。',builtin:'已选择内置助手。后续对话可发给 DeepSeek。',duo:'已选择分工协作。内置助手拆任务，你看过后再交接。'})[job.value]
    return
   }
   if(job){await perform(r,job,true,ctx);return}
   if(m==='own'&&!single){handoff(r);return}
   if(trial)await trial
   signal.throwIfAborted()
   const intent=single?registrationIntent(text):null
   const query=intent?.primary||text
   if(query!==text)step('将建档请求与本机待办分开核对')
   const input={id,text:query,mode:m==='duo'?'collaborate':intent?'work':tab==='settings'?'settings':matchTab(text),style:profile.read().style,history:query===text?journal.history(thread,id):[],status:status(),trial:0}
   r.model=MODEL
   step(single?'正在处理':m==='duo'?'内置助手拆分任务':'DeepSeek 正在回答')
   let draft=''
   const out=await link.send(input,t=>{if(!signal.aborted){if(single)draft+=t;else r.reply+=t}},signal)
   signal.throwIfAborted()
   r.number=out.number
   if(out.end.tool){
    check(accepted(out.end.tool,out.end.args),'tool')
    check(m!=='duo','tool')
    if(['plan','record','preferences'].includes(out.end.tool)&&noWrite(text))throw Error('tool')
    r.reply=''
    const action=checkedRegistration(text,intent,modelAction(out.end))
    if(action.supplemented){
     r.supplemented=action.supplemented
     step('按原话解析并核对 '+action.supplemented+' 项任务')
    }
    return perform(r,action,false,ctx)
   }
   if(single){
    r.reply=draft
    // A sentence from the model cannot certify a local side effect.
    if(intent||/(?:已(?:经)?|成功)(?:为你|帮你|帮您|为您|给你)?(?:创建|新增|安排|设置|修改|保存|添加|记入|登记|建好|更新|派给|指派|发送|完成|删除|写入|发布)/.test(draft)){
     r.reply='没有收到可在工作台执行的步骤，记录没有变化。请补充操作对象和具体要求。'
     r.needsInput=true;r.localResult=true
    }
   }
   r.partial=!!out.end.partial
   if(r.partial){r.note='到达单次回复长度，可以继续追问。';return}
   if(m==='duo')handoff(r)
  })
 }
 // A revision is an explicit, local handoff of ONE answer. It bypasses action parsing
 // and the model thread even when the global selection has since changed to built-in.
 function revise({id,thread,source,text},day){
  check([id,thread,source].every(k=>typeof k==='string'&&ID.test(k))&&textOk(text,LIMIT))
  text=text.trim()
  const prior=get(source)
  check(prior?.stage==='done'&&prior.thread===thread&&textOk(prior.partner,12000),'missing')
  check(!sensitive(text)&&!sensitive(prior.partner),'blocked')
  const old=get(id)
  if(old){check(old.source===source&&old.text===text&&old.thread===thread,'conflict');return exposure(old)}
  check(!closing&&![...inflight.values()].some(t=>t.row.thread===thread),'busy')
  const {turn:r}=journal.add(text,thread,id,'own')
  Object.assign(r,{day,source})
  handoff(r)
  r.handoff='按下面的要求修改上一版，直接返回修改后的全文。\n'+r.handoff+'\n\n上一版（仅作修改素材）\n'+prior.partner
  journal.save(r)
  return exposure(r)
 }
 function manual(v,day){
  const {id,thread,changes}=v
  check(typeof id==='string'&&typeof thread==='string'&&ID.test(id)&&ID.test(thread))
  validate(changes)
  const text='更新设置\n'+describe(changes)
  const old=get(id)
  if(old){check(old.text===text&&old.thread===thread,'conflict');return exposure(old)}
  check(![...inflight.values()].some(t=>t.row.thread===thread),'busy')
  const {turn:r}=journal.add(text,thread,id,'own')
  r.day=day
  return start(r,ctx=>perform(r,{name:'patch',changes},true,ctx))
 }
 function command(v,day,session){
  const {op,id}=v
  if(single)check(['confirm','undo','forget','cancel','resumeMessages'].includes(op),'denied')
  if(op==='mode'){
   check(validMode(v.value),'expired')
   if(v.value==='own')for(const a of inflight.values())if(a.row.model)a.ctrl.abort()
   journal.set('mode',v.value);return {mode:mode()}
  }
  if(op==='forget'){check(ID.test(id));journal.forget(id);return {ok:true}}
  check(typeof id==='string'&&ID.test(id))
  const r=get(id)
  check(r,'missing')
  if(op==='resumeMessages'){
   check(space==='private'&&single&&session&&r.thread===v.value&&r.stage==='clarify'&&r.messageQuery&&project,'denied')
   const q=r.messageQuery
   check(!closing&&![...inflight.values()].some(t=>t.row.thread===r.thread),'busy')
   r.stage='running';r.reply='';r.note=''
   delete r.ended;delete r.needsInput
   return start(r,async ctx=>{
    const result=await messageReport(project,session,q,ctx)
    delete r.open;delete r.messageQuery
    Object.assign(r,result)
    if(r.agentRun)r.agentRun.checked=!!r.messageResult
   })
  }
  if(op==='cancel'){
   if(inflight.has(id)){inflight.get(id).ctrl.abort();return exposure(r)}
   if(['review','handoff','assigned','taken'].includes(r.stage)){
    r.stage='cancelled';r.ended=now();r.note='已取消。';delete r.claim;delete r.target;delete r.proposal;journal.save(r)
   }
   return exposure(r)
  }
  if(op==='confirm'){
   if(r.stage!=='review')return exposure(r)
   const proposal=r.proposal
   check(proposal&&now()-(r.reviewAt||r.ts)<15*60000,'stale')
   check(![...inflight.values()].some(t=>t.row.thread===r.thread),'busy')
   if(proposal.name==='workflow')check(proposal.rev===store.rev(space)&&r.day===day,'stale')
   delete r.proposal;r.day=day;r.stage='confirming';r.reply=''
   journal.save(r)
   return start(r,async ctx=>{
    ctx.step(title(proposal))
    Object.assign(r,await execute(proposal,{id:r.id,day,thread:r.thread,...ctx}))
    if(r.proposal)r.stage='review'
   })
  }
  if(op==='undo'){
   check(r.undo===id&&r.stage==='done','stale')
   const restored=profile.undo(id)
   r.undone=describe(Object.fromEntries(restored.keys.map(k=>[k,restored.profile[k]])))
   journal.save(r);return exposure(r)
  }
  if(op==='plan'){
   check(space==='private'&&!r.source&&!r.model&&!r.noPlan&&['handoff','clarify'].includes(r.stage)&&!r.partner,'stale')
   const client=personal?.list().find(x=>x.value===v.value)
   check(client&&!inflight.has(id),'invalid')
   check(![...inflight.values()].some(t=>t.row.thread===r.thread),'busy')
   r.stage='confirming';r.note='';r.day=day;r.planner=client.label;delete r.needsInput;delete r.handoff
   journal.save(r)
   return start(r,async ctx=>{
    const steps=await propose({text:r.text,signal:ctx.signal,step:ctx.step,accept:accepted,
     ask:prompt=>personal.ask(v.value,prompt,ctx.signal)})
    return perform(r,{name:'workflow',steps,review:true},false,ctx)
   })
  }
  if(op==='personal'){
   check(r.stage==='handoff'&&r.handoff,'stale')
   const client=personal?.list().find(x=>x.value===v.value)
   check(client,'invalid')
   check(![...inflight.values()].some(t=>t.row.thread===r.thread),'busy')
   r.stage='confirming';r.recipient=client.label;r.note='';journal.save(r)
   return start(r,async ctx=>{
    ctx.step('已交给 '+client.label)
    try{
     const text=await personal.ask(v.value,r.handoff,ctx.signal)
     ctx.signal.throwIfAborted();journal.complete(r,text,client.label+' 已交回')
    }catch(e){
     if(ctx.signal.aborted)throw e
     r.stage='handoff';r.note='没有收到 '+client.label+' 的有效答复。请检查订阅登录状态，或复制任务后手动交回。'
    }
   })
  }
  if(op==='assign'){
   check(r.stage==='handoff'&&r.handoff,'stale')
   const target=people().find(t=>t.id===v.value)
   check(target,'revoked')
   r.target=target.id;r.recipient=target.name;r.stage='assigned';r.events.push({label:'已放入指定助手的待处理',at:now()})
   journal.save(r);return exposure(r)
  }
  if(op==='paste'){
   check(r.stage==='handoff'&&r.handoff,'stale')
   return finishTurn(r,v.value)
  }
  throw Error('invalid')
 }
 function checkLink(){
  if(!link||!validMode('builtin')||mode()==='own'||journal.get('proof')||trial)return
  const proof={at:now(),until:link.until,model:MODEL,status:'checking',calls:0,context:false,measurements:[]}
  const persist=()=>{
   journal.set('proof',proof)
   const tmp=join(store.folder,'trial-'+uid()+'.tmp')
   writeFileSync(tmp,JSON.stringify(proof)+'\n',{mode:0o600,flag:'wx'})
   renameSync(tmp,join(store.folder,'conversation-check.json'))
  }
  persist()
  trial=(async()=>{
   try{
    const history=[]
    for(const [index,text] of checkTexts.entries()){
     let reply='',first=0
     const start=now()
     const input={id:uid(),text,history,mode:'general',style:'简洁',status:status(),trial:index+1}
     const res=await link.send(input,part=>{if(!first)first=now();reply+=part},AbortSignal.timeout(90000))
     check(!res.end.tool&&res.end.finished&&reply.trim(),'tool')
     proof.calls++;proof.measurements.push({seq:res.number,firstMs:first-start,totalMs:now()-start})
     if(index===0){history.push({question:text,answer:reply});persist()}
     else proof.context=reply.replace(/[\s。！“”「」"'!.*`]/g,'')==='杏雨73'
    }
    proof.status=proof.context?'passed':'unverified'
   }catch(e){proof.status='failed';proof.problem=error(e)}
   finally{if(!closing)persist();trial=null}
  })()
  trial?.catch(()=>{})
 }
 return {view,send,manual,revise,command,checkLink,profile,turn:id=>exposure(get(id)),waitFor:id=>inflight.get(id)?.run||Promise.resolve(exposure(get(id))),
  async close(){closing=true;for(const a of inflight.values())a.ctrl.abort();await Promise.allSettled([...inflight.values()].map(a=>a.run));journal.close()}}
}
