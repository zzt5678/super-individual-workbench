// Client-side of the optional operator service. Only the local owner's session may use these routes.
// Nothing inside this module accepts a generic prompt, remote URL, command or output path from the browser.
import {createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,sign} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {Dispatch} from './dispatch.mjs'
import {today} from './domain.mjs'
import {fail} from './http.mjs'
import {checkTools,prepareWorkspace,workspacePlan} from './workspace.mjs'
import {validDeployment,GROUPS,kinds,payloadBytes,serviceOrigin,validFacts,validAdvice,suggestions} from './managed-policy.mjs'

const messages={denied:'这张卡无效、已过期、已停用或已经绑定另一台电脑。请向发行方核对。',exhausted:'额度已经用完。需要继续时请联系发行方。',clock:'电脑时间与授权服务相差较大，请校准后再试。',used:'本期额度已经使用，请刷新授权状态。',pending:'这一份已经在处理，请稍后刷新状态，不要重复提交。',limit:'服务用量达到上限，请稍后再试。',busy:'服务正在忙，请稍后再试。',upstream:'模型未能返回有效方案，本次调用已计入额度。请改用本地方案，或联系发行方。',offline:'暂时无法核对授权。请先刷新状态，工作台的本地功能仍然可用。'}
const unavailable=code=>fail(400,messages[code]||messages.offline,{code})
const dateKey=ms=>new Date(ms).toISOString().slice(0,10)
const publicKeyOf=key=>createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url')
export function signedRequest(key,op,id,body,time=Date.now()){
 const v={op,id,publicKey:publicKeyOf(key),time,nonce:randomBytes(18).toString('base64url'),body}
 return {...v,signature:sign(null,payloadBytes(v),key).toString('base64url')}
}
function deviceKey(folder){
 const file=join(folder,'managed-device.pem')
 if(!existsSync(file)){
  const {privateKey}=generateKeyPairSync('ed25519')
  writeFileSync(file,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'})
 }
 return createPrivateKey(readFileSync(file))
}
function config(){
 try{return serviceOrigin(JSON.parse(readFileSync(new URL('../managed-service.json',import.meta.url),'utf8')).origin)}catch{return ''}
}
export function dayCounts(s,d){
 const c=Dispatch.home(s,d).counts
 return Object.fromEntries(Object.keys(GROUPS).map(k=>[k,Math.min(99,c[k]||0)]))
}
export function client({folder,origin=config(),fetcher=fetch,now=Date.now,home,readCounts}){
 const host=origin?serviceOrigin(origin):''
 const file=join(folder,'managed-state.local.json')
 let state={cards:{},enabled:false}
 if(existsSync(file)){
  try{const value=JSON.parse(readFileSync(file,'utf8'));if(value.host===host&&value.cards)state=value}catch{}
 }
 let busy=false,preview=null,controller=null
 function save(){
  const tmp=file+'.'+randomBytes(6).toString('hex')+'.tmp'
  writeFileSync(tmp,JSON.stringify({...state,host}),{flag:'wx',mode:0o600})
  renameSync(tmp,file)
 }
 const summary=()=>({
  host,enabled:state.enabled,groups:GROUPS,deploy:state.cards.setup?.deploy===1,repair:state.cards.setup?.repair===1,
  cards:Object.fromEntries(kinds.flatMap(k=>{
   const c=state.cards[k]
   return c?[[k,{suffix:c.id.slice(-6),expires:c.expires,remaining:c.remaining,state:c.expires<=now()?'expired':c.state,period:c.period}]]:[]
  })),
  daily:state.daily||null,completed:state.completed||null,busy
 })
 if(state.daily?.pending){state.enabled=false;state.daily.note='上次调用中断，已暂停。请刷新状态。';delete state.daily.pending;save()}
 const exclusive=async run=>{
  if(busy)throw fail(409,'上一步还在处理，请稍等')
  busy=true
  try{return await run()}finally{busy=false}
 }
 async function request(kind,op,body={},id=state.cards[kind]?.id){
  if(!host)throw fail(400,'这个版本没有绑定授权服务，可以直接用本地方案')
  if(!id||!kinds.includes(kind))throw fail(400,'请先激活对应的卡')
  const v=signedRequest(deviceKey(folder),op,id,body,now())
  controller=new AbortController()
  let data,ok
  try{
   const r=await fetcher(host+'/v1/assist',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v),redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(37000)])})
   ok=r.ok;const chunks=[];let bytes=0
   for await(const part of r.body){if((bytes+=part.length)>4096)throw Error();chunks.push(part)}
   data=JSON.parse(Buffer.concat(chunks).toString())
  }catch{throw unavailable('offline')}finally{controller=null}
  if(!ok){
   const code=Object.hasOwn(messages,data?.code)?data.code:'offline'
   if(op!=='activate'&&['denied','exhausted','upstream','used'].includes(code)){
    if(kind==='daily')state.enabled=false
    state.cards[kind].state=code;save()
   }
   throw unavailable(code)
  }
  if(data?.kind!==kind||data.id!==id||!Number.isSafeInteger(data.expires)||!Number.isSafeInteger(data.remaining)||data.remaining<0||!['ready','ok','pending','failed'].includes(data.state)||!/^([0-9]{4}-[0-9]{2}-[0-9]{2}|once)$/.test(data.period))throw unavailable('offline')
  const {expires,remaining,period,state:result}=data
  state.cards[kind]={id,expires,remaining,period,state:result,deploy:data.deploy===1?1:0,repair:data.repair===1?1:0}
  if(kind==='daily'&&(op==='activate'||remaining===0||result==='failed'))state.enabled=false
  if(op==='activate'&&kind==='daily')delete state.daily
  save()
  return data
 }
 // Internal capability only. There is deliberately no route accepting a browser-supplied model turn.
 let deployment=null
 function decide(task,facts){
  return exclusive(async()=>{
   const card=state.cards.setup,round=facts.tried.length,body={task,round,facts}
   if(!validDeployment(body))throw fail(400,'检查结果不符合当前部署方案，请重新检查')
   if(card?.deploy!==1)throw fail(400,'请先刷新部署卡状态。该服务尚未启用项目部署时，可用本机方案')
   if(round===0){
    if(!card.remaining||card.expires<=now()||card.state!=='ready')throw fail(409,'请先激活未使用的部署卡')
    deployment={id:card.id,task}
   }
   if(deployment?.id!==card.id||deployment.task!==task)throw fail(409,'授权已变化，本次修复停止')
   const r=await request('setup','deploy',body)
   if(!validAdvice('deploy',facts,r.advice))throw unavailable('offline')
   return r.advice.route
  })
 }
 function repairAdvisor(){
  const c=state.cards.setup
  if(!c||c.repair!==1||c.state!=='ready'||c.remaining<1||c.expires<=now())throw fail(409,'请核对部署卡和服务版本')
  let tried=false
  return (v,signal)=>exclusive(async()=>{
   const {capability,system,arch,problem}=v
   const facts={capability,system,arch,problem}
   if(tried||signal?.aborted||c!==state.cards.setup||!validFacts('repair',facts))throw unavailable('used')
   tried=true
   const abort=()=>controller?.abort()
   signal?.addEventListener('abort',abort,{once:true})
   try{
    const r=await request('setup','repair',facts)
    if(!validAdvice('repair',facts,r.advice))throw unavailable('offline')
    return r.advice.route
   }finally{signal?.removeEventListener('abort',abort)}
  })
 }
 function activate(kind,code){
  const parts=/^WB1-([SD])-([a-f0-9]{24})-[a-zA-Z0-9_-]{32}$/.exec(String(code||'').trim())
  if(!parts||(parts[1]==='S'?'setup':'daily')!==kind)throw fail(400,'请检查卡密类型和完整性。部署卡与自动任务卡不能混用。')
  return exclusive(async()=>{await request(kind,'activate',{code:parts[0]},parts[2])})
 }
 function scan(profile){
  if(busy)throw fail(409,'正在处理上一步，请稍后再检查')
  const checked=checkTools({profile,home})
  preview={checked,token:randomBytes(12).toString('hex'),advice:suggestions(checked.facts),source:'local'}
  if(state.setup&&JSON.stringify(state.setup.facts)===JSON.stringify(checked.facts)&&validAdvice('setup',checked.facts,state.setup.advice)){
   preview.advice=state.setup.advice;preview.source='saved'
  }
  return details()
 }
 function details(){
  const {checked,token,advice,source}=preview
  const {files,...plan}=workspacePlan(checked,advice)
  return {...checked,token,plan:{...plan,files:Object.keys(files)},source}
 }
 function current(token){
  if(!preview||token!==preview.token)throw fail(409,'检查结果已更新，请重新检查')
  return preview
 }
 function plan(token){
  return exclusive(async()=>{
   const p=current(token)
   const facts=p.checked.facts
   if(p.checked.issue||!validFacts('setup',facts))throw fail(400,'请先处理环境检查中标出的阻塞项')
   state.pendingFacts={id:state.cards.setup?.id,facts};save()
   const r=await request('setup','run',facts)
   if(!validAdvice('setup',facts,r.advice))throw unavailable('offline')
   state.setup={facts,advice:r.advice};delete state.pendingFacts;save()
   current(token);p.advice=r.advice;p.source='deepseek';p.token=randomBytes(12).toString('hex')
   return details()
  })
 }
 function apply(token){
  if(busy)throw fail(409,'请等方案生成完毕再创建')
  const p=current(token),check=checkTools({home,profile:p.checked.facts.profile})
  if(JSON.stringify(p.checked)!==JSON.stringify(check))throw fail(409,'电脑环境或目标目录发生了变化，请重新检查')
  const out=prepareWorkspace(check,p.advice)
  state.completed={...out,at:now()};preview=null;save()
  return out
 }
 function refresh(kind){
  return exclusive(async()=>{
   const r=await request(kind,'status')
   if(kind==='setup'&&state.pendingFacts?.id===r.id&&validAdvice('setup',state.pendingFacts.facts,r.advice)){
    state.setup={facts:state.pendingFacts.facts,advice:r.advice};delete state.pendingFacts;save()
   }
   if(kind==='daily'&&state.daily?.period===r.period&&state.daily.counts&&validAdvice('daily',state.daily.counts,r.advice)){
    state.daily={...state.daily,order:r.advice.order,note:'已取回今日建议'};save()
   }
  })
 }
 function enable(on){
  if(typeof on!=='boolean')throw fail(400,'请指定是否开启')
  const c=state.cards.daily
  if(on&&(!host||!c||c.expires<=now()||!c.remaining||['denied','exhausted','failed','upstream'].includes(c.state)))throw fail(400,'请先激活有效的自动任务卡')
  state.enabled=on;save()
 }
 async function tick(){
  if(!state.enabled||busy||!host)return
  const at=now(),period=dateKey(at),c=state.cards.daily
  if(!c||c.expires<=at||c.remaining<=0){enable(false);return}
  if(state.daily?.period===period)return
  const counts=readCounts()
  if(!validFacts('daily',counts))return
  await exclusive(async()=>{
   // Save the attempt before I/O. No retries on restarts, timeouts or failed calls.
   state.daily={period,counts,at,pending:true,note:'已请求今日建议'};save()
   try{
    const r=await request('daily','run',counts)
    if(!validAdvice('daily',counts,r.advice))throw unavailable('offline')
    state.daily={period,counts,at,order:r.advice.order,note:'已生成今日建议'}
   }catch(e){state.enabled=false;delete state.daily.pending;state.daily.note=messages[e?.extra?.code]||messages.offline}
   save()
  })
 }
 return {summary,activate,refresh,scan,plan,apply,enable,tick,decide,repairAdvisor,close:()=>controller?.abort()}
}
export function registerManaged(A,{store,localSeat,home,options={},dayProject}){
 if(!localSeat)return null
 const m=client({folder:store.folder,home,readCounts:()=>{const day=today();return dayCounts(store.get('private',day),day)},...options})
 const local=fn=>async ctx=>{
  if(ctx.via!=='loop'||!['session','key'].includes(ctx.identity.kind))throw fail(403,'只允许在工作台所在电脑上操作')
  const result=await fn(ctx.req.method==='GET'?{}:await ctx.json(1024))
  ctx.send(200,{...m.summary(),...(dayProject&&ctx.identity.kind==='session'?{dayProject:true}:{}),...result})
 }
 A('GET','/api/v1/managed',local(()=>({})))
 const post=(id,fn)=>A('POST','/api/v1/managed/'+id,local(fn))
 post('activate',v=>m.activate(v.kind,v.code))
 post('status',v=>m.refresh(v.kind))
 post('check',v=>({scan:m.scan(v.profile)}))
 post('plan',async v=>({scan:await m.plan(v.token)}))
 post('apply',v=>({created:m.apply(v.token)}))
 post('daily',async v=>{m.enable(v.on);if(v.on)await m.tick()})
 return m
}
