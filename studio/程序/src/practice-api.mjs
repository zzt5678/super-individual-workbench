// Strict model path for skills (frozen prompts, verbatim preview, run receipts). Daily drafting uses ai.mjs.
// Model calls never hold a space write lock (SRV-8, API-11, AI-9): the input is frozen and checked against the
// preview first, the call runs unlocked, and the result is then applied to the LATEST state after re-checking
// that the frozen input is still current. Only the same job (or the same exam/digest) cannot run twice at once.
import {randomUUID,randomInt,createHash} from 'node:crypto'
import {Quotes} from './quotes.mjs'
import {Practice as P} from './practice.mjs'
import {ensure,clean,byId,instructions,today} from './domain.mjs'
export function modelInfo(m){
 const fingerprint=createHash('sha256').update(JSON.stringify([m.id,m.url,m.protocol,m.model,m.revision||'unversioned',P.runtime])).digest('hex').slice(0,20)
 return {key:m.id+'-'+fingerprint,id:m.id,title:m.model,host:new URL(m.url).host,revision:m.revision||''}
}
const validatePlan=(p,from)=>ensure(JSON.stringify(p)===JSON.stringify(from),'输入已变化，请刷新并核对后重试')
const shuffle=arr=>{
 const a=[...arr]
 for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}
 return a
}
const STALE='本次运行期间数据已变，未覆盖新内容。请重新检查。'
export function service({db,get,models,transport,review=null}){
 // Keys are "<space>:<kind>:<subject>". `lock.has(space)` stays false, so saving and staff replies are never blocked.
 const lock=new Set(),info=models.map(modelInfo)
 const pinned=review?.approved===true&&Number.isInteger(review.hour)&&review.hour>=0&&review.hour<=23&&info.find(x=>x.id===review.model&&x.revision&&x.key===review.modelKey)
 const busy=space=>[...lock].some(k=>k.startsWith(space+':'))
 // Applies `mutate` to the latest snapshot with a compare-and-set on rev. `mutate` re-validates its inputs.
 const commit=(scope,on,id,mutate)=>{
  for(let tries=0;tries<3;tries++){
   const s=get(scope,on),prev=s.rev
   const {msg,project=''}=mutate(s)
   s.rev++;s.changes.unshift({id,on,msg,project,task:'',owner:''})
   const ok=db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=? AND rev=?').run(s.rev,JSON.stringify(s),scope,prev)
   if(ok.changes)return s
  }
  throw Error(STALE)
 }
 const invoke=async(m,prompt)=>{
  const start=Date.now()
  let output
  try{output=String(await transport(m,prompt)??'')}
  catch(e){throw Error('模型未返回可用结果'+(e?.code&&/^[\u4e00-\u9fff]/.test(e.message||'')?'（'+e.message+'）':'')+'，未自动切换服务。')}
  ensure(output.trim(),'模型未返回可用结果，未自动切换服务。')
  // A long answer is kept (truncated) instead of being thrown away after it was paid for (API-10).
  return {output:output.length>32000?output.slice(0,32000):output.trim(),truncated:output.length>32000,ms:Date.now()-start,chars:prompt.length}
 }
 const hold=key=>{ensure(!lock.has(key),'该空间有请求正在运行，请勿重复提交');lock.add(key)}
 const work=async(scope,kind,c,scheduled=false,on=today(),authorityDay=on)=>{
  const s=get(scope,on);ensure(c.rev===s.rev,'数据已更新，重新载入后再试')
  const m=byId(models,c.provider),meta=modelInfo(m)
  const id='i'+randomUUID()
  ensure(c.confirm===true,'需逐次确认发送范围')
  const key=scope+':'+kind+':'+(kind==='run'?c.job:kind==='exam'?c.family+'/'+c.version:kind==='extract'?randomUUID():'all')
  hold(key)
  try{
   if(kind==='extract'){
    const prompt=Quotes.prompt(c.text)
    validatePlan(prompt,c.preview)
    const result=await invoke(m,prompt)
    return {...Quotes.excerpt(c.text,result.output),by:meta.key}
   }
   let state
   if(kind==='run'){
    const j=byId(s.jobs,c.job)
    ensure(!byId(s.projects,j.project).closed&&j.status!=='已采纳','只允许处理在做的任务')
    P.canRun(s,j.packet,meta.key,authorityDay)
    const prompt=instructions(j.packet)
    validatePlan(prompt,c.preview)
    const result=await invoke(m,prompt)
    state=commit(scope,on,id,latest=>{
     const j=byId(latest.jobs,c.job),x=j.packet.skill
     ensure(!byId(latest.projects,j.project).closed&&j.status!=='已采纳'&&instructions(j.packet)===prompt,STALE)
     P.canRun(latest,j.packet,meta.key,authorityDay)
     j.runs=j.runs||[];j.answer=result.output;j.provider=m.id+' / '+m.model;j.status='待审核'
     j.runs.unshift({id,kind:'provider',on,model:meta.key,revision:meta.revision,provider:j.provider,answer:result.output,prompt,ms:result.ms,chars:result.chars,skill:x?.version||'',...(result.truncated?{truncated:true}:{}),trace:x?(x.mode==='tool'?'已发送工具检查':'已发送技能正文')+(x.calculation&&x.mode!=='tool'?'及核对结果':'')+' · 已收到答复，采纳待核实':'无技能 · 已收到答复'})
     return {msg:'模型结果已保存，等待复核',project:j.project}
    })
   }else if(kind==='exam'){
    const plan=P.planExam(s,c,meta.key)
    validatePlan(plan.prompts,c.preview)
    const arms=[]
    for(const a of shuffle(plan.prompts)){
     const result=await invoke(m,a.prompt)
     arms.push({role:a.role,answer:result.output,ms:result.ms,chars:result.chars,prompt:a.prompt})
    }
    state=commit(scope,on,id,latest=>{
     const again=P.planExam(latest,c,meta.key)
     ensure(JSON.stringify(again.prompts)===JSON.stringify(plan.prompts),STALE)
     const {prompts,...rest}=again,r=latest.practice
     r.exams.unshift({...rest,arms:shuffle(arms),id,on,provider:m.id+' / '+m.model,revision:meta.revision})
     const msg='对照运行已完成，请按原定标准盲评'
     P.log(r,on,'exam',msg,again.family)
     return {msg}
    })
   }else if(kind==='digest'){
    if(scheduled)ensure(pinned&&scope==='private'&&meta.key===pinned.key,'定期复盘目标与授权不符')
    const index=Number(c.index||0),target=scheduled?pinned.key:''
    const plan=P.digestPlan(s,index,target)
    ensure(plan,'暂无获准且未处理的材料')
    if(!scheduled)validatePlan(plan.prompt,c.preview)
    const result=await invoke(m,plan.prompt)
    state=commit(scope,on,id,latest=>{
     const again=P.digestPlan(latest,index,target)
     ensure(again&&again.prompt===plan.prompt,STALE)
     const r=latest.practice
     const msg=P.finishDigest(latest,again,result.output,meta.key,on,id)
     if(scheduled)r.lastCheck=on
     r.reviews[0].mode=scheduled?'定期':'手动'
     P.log(r,on,'digest',msg,again.family)
     return {msg}
    })
   }else throw Error('未知类型')
   return {state,day:on}
  }catch(error){
   if(scheduled){
    const message='定期复盘失败，原版不变，待人工核查'
    commit(scope,on,id,next=>{next.practice.lastCheck=on;next.practice.reviews.unshift({id,on,model:meta.key,mode:'定期',refs:[],msg:message});return {msg:message}})
   }
   throw error
  }finally{lock.delete(key)}
 }
 // Plain drafts for a job without a skill. Writes nothing; the page must show the exact text being sent.
 const draft=async(scope,c,on=today())=>{
  ensure(c&&typeof c==='object','请求内容格式不对')
  const s=get(scope,on),j=byId(s.jobs,c.job),m=byId(models,c.provider)
  ensure(!j.packet.skill,'专业技能请通过带调用记录的 run 接口执行')
  ensure(c.confirm===true&&j.status!=='已采纳'&&!byId(s.projects,j.project).closed,'需要确认发送范围且项目在进行中')
  const prompt=instructions(j.packet)
  validatePlan(prompt,c.preview)
  const key=scope+':draft:'+j.id
  hold(key)
  try{
   let answer
   try{answer=clean((await invoke(m,prompt)).output,32000)}
   catch{const e=Error('模型未返回可用文本。任务与资料已保留，可改用手动方式。');e.status=502;throw e}
   return {answer,provider:m.id+' / '+m.model}
  }finally{lock.delete(key)}
 }
 const due=async(on,hour)=>{
  const now=new Date()
  on??=today(now);hour??=now.getHours()
  if(!pinned||hour<review.hour||busy('private'))return false
  const s=get('private')
  if(s.practice.lastCheck>=on||!P.digestPlan(s,0,pinned.key))return false
  await work('private','digest',{provider:review.model,rev:s.rev,confirm:true},true,on)
  return true
 }
 return {work,draft,due,lock,busy,info,scheduled:pinned?{model:pinned.id,modelKey:pinned.key,host:pinned.host,hour:review.hour}:null}
}
