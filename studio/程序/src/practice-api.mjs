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
export function service({db,get,models,transport,review=null}){
 const lock=new Set(),info=models.map(modelInfo)
 const pinned=review?.approved===true&&Number.isInteger(review.hour)&&review.hour>=0&&review.hour<=23&&info.find(x=>x.id===review.model&&x.revision&&x.key===review.modelKey)
 const commit=(scope,s,id,on,msg,project='')=>{
  const prev=s.rev
  s.rev++;s.changes.unshift({id,on,msg,project,task:'',owner:''})
  const ok=db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=? AND rev=?').run(s.rev,JSON.stringify(s),scope,prev)
  ensure(ok.changes,'本次运行期间数据已变，未覆盖新内容。请重新检查。')
 }
 const invoke=async(m,prompt)=>{
  const start=Date.now()
  try{
   const output=clean(await transport(m,prompt),32000)
   return {output,ms:Date.now()-start,chars:prompt.length}
  }catch{throw Error('模型未返回可用结果，未自动切换服务。')}
 }
 const work=async(scope,kind,c,scheduled=false,on=today())=>{
  ensure(!lock.has(scope),'该空间有请求正在运行，请勿重复提交')
  const s=get(scope);ensure(c.rev===s.rev,'数据已更新，重新载入后再试')
  const m=byId(models,c.provider),meta=modelInfo(m)
  const id='i'+randomUUID(),r=s.practice
  ensure(c.confirm===true,'需逐次确认发送范围')
  let msg='',project=''
  lock.add(scope)
  try{
   if(kind==='extract'){
    const prompt=Quotes.prompt(c.text)
    validatePlan(prompt,c.preview)
    const result=await invoke(m,prompt)
    return {...Quotes.excerpt(c.text,result.output),by:meta.key}
   }else if(kind==='run'){
    const j=byId(s.jobs,c.job)
    ensure(!byId(s.projects,j.project).closed&&j.status!=='已采纳','只允许处理在做的任务')
    P.canRun(s,j.packet,meta.key,on)
    const prompt=instructions(j.packet)
    validatePlan(prompt,c.preview)
    const result=await invoke(m,prompt),x=j.packet.skill
    j.runs=j.runs||[];j.answer=result.output;j.provider=m.id+' / '+m.model;j.status='待审核'
    j.runs.unshift({id,kind:'provider',on,model:meta.key,revision:meta.revision,provider:j.provider,answer:result.output,prompt,ms:result.ms,chars:result.chars,skill:x?.version||'',trace:x?(x.mode==='tool'?'已发送工具检查':'已发送技能正文')+(x.calculation&&x.mode!=='tool'?'及核对结果':'')+' · 已收到答复，采纳待核实':'无技能 · 已收到答复'})
    msg='模型结果已保存，等待复核';project=j.project
   }else if(kind==='exam'){
    const plan=P.planExam(s,c,meta.key)
    validatePlan(plan.prompts,c.preview)
    const arms=[]
    for(const a of shuffle(plan.prompts)){
     const result=await invoke(m,a.prompt)
     arms.push({role:a.role,answer:result.output,ms:result.ms,chars:result.chars,prompt:a.prompt})
    }
    const {prompts,...rest}=plan
    r.exams.unshift({...rest,arms:shuffle(arms),id,on,provider:m.id+' / '+m.model,revision:meta.revision})
    msg='对照运行已完成，请按原定标准盲评'
    P.log(r,on,'exam',msg,plan.family)
   }else if(kind==='digest'){
    if(scheduled)ensure(pinned&&scope==='private'&&meta.key===pinned.key,'定期复盘目标与授权不符')
    const plan=P.digestPlan(s,Number(c.index||0),scheduled?pinned.key:'')
    ensure(plan,'暂无获准且未处理的材料')
    if(!scheduled)validatePlan(plan.prompt,c.preview)
    const result=await invoke(m,plan.prompt)
    msg=P.finishDigest(s,plan,result.output,meta.key,on,id)
    if(scheduled)r.lastCheck=on
    r.reviews[0].mode=scheduled?'定期':'手动'
    P.log(r,on,'digest',msg,plan.family)
   }else throw Error('未知类型')
   commit(scope,s,id,on,msg,project)
   return {state:s,day:on}
  }catch(error){
   if(scheduled){
    const next=get(scope)
    next.practice.lastCheck=on
    const message='定期复盘失败，原版不变，待人工核查'
    next.practice.reviews.unshift({id,on,model:meta.key,mode:'定期',refs:[],msg:message})
    commit(scope,next,id,on,message)
   }
   throw error
  }finally{lock.delete(scope)}
 }
 const due=async(on=today(),hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Shanghai',hour:'2-digit',hourCycle:'h23'}).format(new Date())))=>{
  if(!pinned||hour<review.hour||lock.has('private'))return false
  const s=get('private')
  if(s.practice.lastCheck>=on||!P.digestPlan(s,0,pinned.key))return false
  await work('private','digest',{provider:review.model,rev:s.rev,confirm:true},true,on)
  return true
 }
 return {work,due,lock,info,scheduled:pinned?{model:pinned.id,modelKey:pinned.key,host:pinned.host,hour:review.hour}:null}
}
