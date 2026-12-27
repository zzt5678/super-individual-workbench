// The jobs that need the assistant for a moment, away from a conversation: sorting imported chats, a review opinion,
// the brief, one question, splitting a sentence, drafting an experience. They run on the assistant's own model
// (src/brain): one activation, one consent, one count of what was used. There is no model setting here.
// Calls never hold a space write lock and never write business data: results are drafts returned to the page.
import {createHash} from 'node:crypto'
import {AIPrompt} from './ai-prompt.mjs'
import {Owner} from './owner.mjs'
import {fail} from './http.mjs'
import {Dispatch} from './dispatch.mjs'
import {today} from './domain.mjs'
import {UPLOAD,sniffImage} from './attachments.mjs'
const TTL={brief:6*36e5}
// Who drafted it, as the page says it: 「助手 起草 · 今天 09:12」.
export const BY='助手'
const isPurpose=p=>AIPrompt.purposes.includes(p)
const picName=/\.(?:png|jpe?g|webp|gif)$/i
// Picture attachments handed back for one work item (every reply file that is a picture, newest reply first).
export function replyPictures(s,ref){
 const [kind,id]=String(ref||'').split(':')
 const work=Dispatch.state(s).work
 const x=kind==='work'?work.find(w=>w.id===id):kind==='task'?work.find(w=>w.task===id&&w.submission&&w.status!=='closed')||work.find(w=>w.task===id&&w.submission):null
 return Dispatch.files(x?.submission).filter(f=>picName.test(f.name||'')).map(f=>f.id)
}
// Picture budget for one call (API-6, AI-11): at most UPLOAD.images pictures, each at most UPLOAD.image bytes,
// all together at most UPLOAD.imagesBytes. Pure; returns what is sent and a plain note about what was left out.
export function pictureBudget(list,{count=UPLOAD.images,each=UPLOAD.image,total=UPLOAD.imagesBytes}={}){
 const sent=[];let bytes=0,big=0,over=0
 for(const x of list){
  const n=x.size??Math.floor((x.data?.length||0)*3/4)
  if(n>each){big++;continue}
  if(sent.length>=count||bytes+n>total){over++;continue}
  sent.push(x);bytes+=n
 }
 const notes=[]
 if(over)notes.push('一共 '+(sent.length+over+big)+' 张图，这次只看了前 '+sent.length+' 张')
 if(big)notes.push(big+' 张图超过 '+Math.round(each/1048576)+' MB，没有发')
 return {sent,bytes,skipped:over+big,notice:notes.join('；')}
}
// brain: () => the assistant (createBrain's result). It is made after this module in the server, so it is asked for late.
// helped: whether an AI of the boss is connected and may take queued work.
export function createAI({store,brain=()=>null,helped=()=>false,log=null,now=()=>Date.now(),SkillHints=null}){
 store.table({name:'ai_audit',kind:'meta',sql:"CREATE TABLE IF NOT EXISTS ai_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,day TEXT NOT NULL,space TEXT NOT NULL,purpose TEXT NOT NULL,model_id TEXT NOT NULL,model TEXT NOT NULL,host TEXT NOT NULL,chars_in INTEGER NOT NULL,chars_out INTEGER NOT NULL,images INTEGER NOT NULL DEFAULT 0,ms INTEGER NOT NULL,ok INTEGER NOT NULL,code TEXT NOT NULL DEFAULT '',cached INTEGER NOT NULL DEFAULT 0)",after:['CREATE INDEX IF NOT EXISTS ai_audit_day ON ai_audit(day,purpose)']})
 // ref: where the input came from (e.g. a chat import part), so deleting that import also drops its cached answers.
 store.table({name:'ai_cache',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS ai_cache(key TEXT PRIMARY KEY,at INTEGER NOT NULL,space TEXT NOT NULL,purpose TEXT NOT NULL,result TEXT NOT NULL)',columns:{ref:"TEXT NOT NULL DEFAULT ''"}})
 const db=store.db
 let SH=SkillHints||globalThis.SkillHints||null,shTried=!!SH
 async function skillHints(){
  if(!shTried){shTried=true;try{const m=await import('./skill-hints.mjs');SH=m.SkillHints||null}catch{}}
  return SH
 }
 // ---------- the assistant ----------
 // state: ready | consent | unset | expired. The line's own host name carries a fingerprint; the boss reads plain words.
 function who(){
  const b=brain(),m=b?.model?.status?.()||{state:'unset'}
  const state=m.state==='ready'&&!b.agent.consented()?'consent':m.state
  return {state,host:/^发行方专线 /.test(m.host||'')?'工作台发行方的模型服务':m.host||'',local:!!m.local,vision:m.state==='ready'&&b.model.config?.()?.vision===true}
 }
 const ready=()=>who().state==='ready'
 const SAY={unset:'助手还没有激活。把激活码填进「设置 → 助手」，这一步就能自动做',expired:'助手的使用期到了。联系给你开通的人续期，工作台里的记录都还在',consent:'第一次使用前，需要你在「助手」里同意把用到的内容发给它'}
 // Throws the reason why the assistant cannot work now. codes: none (not active), consent, limit (the operator's daily amount).
 function gate(space){
  const {state}=who()
  if(state!=='ready')throw fail(409,SAY[state]||SAY.unset,{code:state==='consent'?'consent':'none',state})
  try{brain().agent.gate(space)}catch(e){throw fail(e.code==='limit'?429:409,e.message,{code:e.code==='limit'?'limit':'none'})}
 }
 // Who does the queued work: the assistant when it is active, else an AI the boss connected, else nobody (rules only).
 function mode(){
  if(ready())return 'builtin'
  try{return helped()?'mine':'off'}catch{return 'off'}
 }
 function status(){
  const w=who()
  return {available:w.state==='ready',state:w.state,host:w.host,local:w.local,vision:w.vision,by:BY,labels:AIPrompt.labels,mode:mode(),...(w.state==='ready'?{}:{why:SAY[w.state]||SAY.unset})}
 }
 function usage(day){
  const rows=db.prepare('SELECT purpose,COUNT(*) AS calls,COALESCE(SUM(chars_in),0) AS chars FROM ai_audit WHERE day=? AND cached=0 GROUP BY purpose').all(day)
  const per=Object.fromEntries(AIPrompt.purposes.map(p=>{const r=rows.find(x=>x.purpose===p);return [p,{calls:Number(r?.calls||0),chars:Number(r?.chars||0)}]}))
  const month=db.prepare('SELECT COUNT(*) AS calls,COALESCE(SUM(chars_in),0) AS chars,COALESCE(SUM(ok),0) AS ok FROM ai_audit WHERE day>=? AND cached=0').get(day.slice(0,8)+'01')
  const cached=db.prepare('SELECT COUNT(*) AS n FROM ai_audit WHERE day=? AND cached=1').get(day).n
  const recent=db.prepare('SELECT at,purpose,host,chars_in,chars_out,images,ms,ok,code,cached FROM ai_audit ORDER BY id DESC LIMIT 20').all().map(r=>({at:new Date(r.at).toISOString(),purpose:r.purpose,host:r.host,charsIn:r.chars_in,charsOut:r.chars_out,images:r.images,ms:r.ms,ok:!!r.ok,code:r.code,cached:!!r.cached}))
  return {today:per,month:{calls:Number(month.calls),chars:Number(month.chars),ok:Number(month.ok)},cachedToday:Number(cached),recent}
 }
 // ---------- calls ----------
 function audit(row){
  db.prepare('INSERT INTO ai_audit(at,day,space,purpose,model_id,model,host,chars_in,chars_out,images,ms,ok,code,cached) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(now(),row.day,row.space,row.purpose,'brain',String(row.model||'').slice(0,120),who().host,row.charsIn|0,row.charsOut|0,row.images|0,row.ms|0,row.ok?1:0,row.code||'',row.cached?1:0)
 }
 // One answer of the assistant's model. The amount goes into the same count as its conversations.
 async function answer(space,{system,messages},imgs){
  const list=messages.map(m=>({role:m.role,content:m.content})),last=list.findLast(m=>m.role==='user'),t=now()
  if(imgs.length)last.content=[{type:'text',text:last.content},...imgs.map(i=>({type:'image_url',image_url:{url:'data:'+i.mime+';base64,'+i.data}}))]
  const r=await brain().model.chat({messages:[{role:'system',content:system},...list]})
  try{brain().sessions?.addUsage?.(space,today(new Date(now())),{calls:1,...r.usage})}catch(e){log?.warn?.('ai-usage',{msg:String(e?.message||'').slice(0,120)})}
  return {text:String(r.text||''),truncated:r.stop==='length',model:r.model||'',ms:now()-t}
 }
 const inflight=new Map()
 // Pictures for one call: explicit ones first (uploaded data or attachment ids), then the work item's
 // reply pictures. Only read when the chosen model can see pictures.
 function images(space,v,files){
  const list=[]
  for(const x of Array.isArray(v)?v.slice(0,12):[]){
   if(x?.file){files.unshift(x.file);continue}
   if(typeof x?.data!=='string'||x.data.length>7e6||!/^image\/(jpeg|png|webp|gif)$/.test(x.mime))throw fail(400,'图片只支持 jpg、png、webp，单张 5 MB 以内')
   list.push({mime:x.mime,data:x.data})
  }
  for(const id of [...new Set(files)].slice(0,12)){
   if(typeof id!=='string'||!/^blob_[A-Za-z0-9_-]+$/.test(id))continue
   const row=db.prepare('SELECT bytes FROM files WHERE id=? AND space=?').get(id,space)
   if(!row)continue
   const b=Buffer.from(row.bytes),mime=sniffImage(b)
   if(mime)list.push({mime,size:b.length,read:()=>b.toString('base64')})
  }
  const r=pictureBudget(list)
  return {images:r.sent.map(x=>({mime:x.mime,data:x.data??x.read()})),notice:r.notice}
 }
 async function run(space,v,{day}){
  if(!v||typeof v!=='object')throw fail(400,'请求内容格式不对')
  const purpose=v.purpose
  if(!isPurpose(purpose))throw fail(400,'不认识这个用途')
  const input=v.input
  const text=typeof input==='string'?input:typeof input?.text==='string'?input.text:''
  const max=60000
  if(text.length>max)throw fail(400,'内容太长了，这一项最多 '+max+' 字。可以分几次发')
  if(['parse','ask','extract','draft'].includes(purpose)&&!text.trim())throw fail(400,'请先写点内容')
  if(purpose==='review'&&typeof input?.ref!=='string')throw fail(400,'请选择要验收的事')
  const s=store.get(space,day)
  // Rules first (AI-16): a sentence the rules fully understand never costs a call.
  if(purpose==='parse'&&v.ruleFirst!==false){
   const r=Owner.infer(s,text,day)
   if(r.owner&&r.due&&!r.issue&&!r.unknown?.length)return {text:r.summary,data:{route:'task',owner:r.owner,ownerName:r.owner==='self'?'老板自己':s.people.find(p=>p.id===r.owner)?.name||'',project:r.project,projectName:s.projects.find(p=>p.id===r.project)?.name||'',due:r.due,title:r.title,body:text,note:r.note||''},model:'规则',ms:0,rule:true,draft:true,purpose}
  }
  // Renewed at the operator since the last time: ask for the new date before saying 「过期」.
  if(who().state==='expired')await brain().model.renew?.()
  gate(space)
  let built
  const files=[]
  if(purpose==='review'){try{files.push(...replyPictures(s,input.ref),...AIPrompt.reviewData(s,input.ref).files)}catch(e){throw fail(400,e.message)}}
  if(purpose==='ask'&&typeof input?.ref==='string')files.push(...replyPictures(s,input.ref))
  const wanted=files.length+(Array.isArray(v.images)?v.images.length:0)
  const pics=who().vision&&['review','ask','parse'].includes(purpose)?images(space,v.images,files):{images:[],notice:wanted&&['review','ask','parse'].includes(purpose)?'助手看不了图，这次只发了文字，图要你自己看一眼':''}
  const imgs=pics.images
  const masker=v.mask===true?AIPrompt.masker([...AIPrompt.names(s),...(Array.isArray(v.names)?v.names.filter(n=>typeof n==='string').slice(0,200):[])]):null
  try{built=AIPrompt.build(purpose,s,purpose==='review'?{...input,images:imgs.length}:input,{day,SkillHints:await skillHints(),mask:masker})}
  catch(e){throw fail(400,e.message)}
  if(purpose==='ask'&&imgs.length){const last=built.messages.at(-1);last.content+='\n\n附了 '+imgs.length+' 张交回的图片，请结合图片回答。看不清的就说看不清，不要从图上估尺寸。'}
  const c=brain().model.config?.()||{}
  const key=createHash('sha256').update(JSON.stringify([AIPrompt.version||'',purpose,who().host,c.model||'',built.system,built.messages,imgs.map(i=>createHash('sha256').update(i.data).digest('hex')),v.mask===true])).digest('hex')
  const source={kind:'ai',name:BY,ref:typeof input?.source?.ref==='string'?input.source.ref.slice(0,120):''}
  if(!v.fresh){
   const hit=db.prepare('SELECT at,result FROM ai_cache WHERE key=? AND space=?').get(key,space)
   if(hit&&now()-hit.at<(TTL[purpose]||24*36e5)){
    const r=JSON.parse(hit.result)
    audit({day,space,purpose,model:r.model,charsIn:0,charsOut:0,ms:0,ok:true,cached:true})
    return {...r,cached:true}
   }
  }
  if(inflight.has(key))return inflight.get(key)
  const job=(async()=>{
   let out
   try{out=await answer(space,built,imgs)}
   catch(e){
    const code=e?.code||'server'
    audit({day,space,purpose,charsIn:built.chars,images:imgs.length,ms:0,ok:false,code})
    log?.warn('ai-call',{purpose,code})
    // The assistant's own words for what went wrong (BrainError); anything else is a fault here and is not shown raw.
    throw fail(502,/^[\u4e00-\u9fff]/.test(e?.message||'')?e.message:'助手没有给出可用的回答，再试一次',{code})
   }
   let parsed
   try{parsed=AIPrompt.parseOutput(purpose,out.text,s,{refs:built.refs,source,day,expect:built.expect})}
   catch{
    audit({day,space,purpose,model:out.model,charsIn:built.chars,charsOut:out.text.length,images:imgs.length,ms:out.ms,ok:false,code:'format'})
    throw fail(502,'助手的回答格式不对，没能读懂。可以再试一次，或者先按规则处理',{code:'format'})
   }
   if(masker){parsed.text=masker.restore(parsed.text);parsed.data=masker.restore(parsed.data)}
   const notice=[pics.notice,out.truncated&&'回答太长，只保留了前面一部分'].filter(Boolean).join('；')
   const result={purpose,text:parsed.text,data:parsed.data,model:BY,ms:out.ms,notice,draft:true,hints:built.hints.map(h=>({id:h.id,title:h.title})),sources:built.sources||[],images:imgs.length}
   audit({day,space,purpose,model:out.model,charsIn:built.chars,charsOut:out.text.length,images:imgs.length,ms:out.ms,ok:true})
   note(space,day,purpose,input,result)
   db.prepare('INSERT INTO ai_cache(key,at,space,purpose,result,ref) VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at,result=excluded.result,ref=excluded.ref').run(key,now(),space,purpose,JSON.stringify(result),source.ref)
   db.prepare('DELETE FROM ai_cache WHERE at<?').run(now()-2*864e5)
   return result
  })()
  inflight.set(key,job)
  try{return await job}finally{inflight.delete(key)}
 }
 // Brief and review drafts are kept as 「AI 起草」 notes (state.aiNotes via the ai-note command), the same place the
 // boss's own AI writes them, so every mode shows them alike. A review note keeps the same fields as parseBack:
 // text = the opinion for the boss, reason = what to change when it suggests 退回 (the draft message to the colleague).
 function note(space,day,purpose,input,result){
  if(purpose!=='brief'&&purpose!=='review')return
  const key=purpose==='brief'?day:String(input?.ref||'')
  if(!key||!result.text)return
  const d=result.data||{},reasons=Array.isArray(d.reasons)?d.reasons.filter(x=>typeof x==='string'):[]
  const verdict=['pass','return'].includes(d.verdict)?d.verdict:''
  const text=purpose==='review'?(reasons.join('；')||String(result.text)):String(result.text)
  const c={type:'ai-note',kind:purpose,key,text:text.slice(0,20000),by:BY,at:new Date(now()).toISOString(),...(purpose==='brief'&&d.first?{first:d.first}:{}),...(purpose==='review'&&verdict?{suggest:verdict,...(verdict==='return'?{reason:String(d.draft||reasons.join('；')).slice(0,500)}:{})}:{})}
  try{store.apply(space,c,{on:day,actor:'ai:'+purpose,via:BY,label:BY})}catch(e){log?.warn?.('ai-note',{msg:String(e?.message||'').slice(0,160)})}
 }
 return {who,ready,gate,mode,status,usage,run}
}
// Registers /api/v1/ai/*: running one job is a business call; what was sent and used is for this computer.
// Also hardens the older /api/v1/draft route (preview + per-job guard).
export function register(routes,{store,logger=null,engine=null,...opts}){
 const ai=createAI({store,log:logger,...opts})
 const B=(m,p,h,o={})=>routes.add(m,p,{need:'business',...o},h)
 B('GET','/api/v1/ai/status',ctx=>ctx.send(200,ai.status()))
 B('POST','/api/v1/ai/run',async ctx=>ctx.send(200,await ai.run(ctx.space,await ctx.json(12*1024*1024),{day:ctx.day})),{space:true})
 routes.add('GET','/api/v1/ai/usage',{need:'admin'},ctx=>ctx.send(200,ai.usage(ctx.day)))
 const draft=routes.list.find(r=>r.method==='POST'&&r.path==='/api/v1/draft')
 if(draft&&engine?.draft)draft.handler=async ctx=>ctx.send(200,await engine.draft(ctx.space,await ctx.json(),ctx.ownerDay()))
 return ai
}
