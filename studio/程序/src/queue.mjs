// 待处理 (SPEC2 3.2): one place where the boss's own AI (or the boss with copy and paste) picks up the work the
// built-in AI would otherwise do. Four kinds of job:
//   extract:<batch>#<part>   a part of an imported chat or document that still waits for an AI to sort it
//   file:<name>              a file in <data folder>/收件夹/ that is not imported yet
//   watch:<row id>           a file in a 聊天记录文件夹 (watch.mjs) with content not read yet; reported as kind 'file'
//   review:<task:id|work:id> a reply that is waiting for 验收 and has no 验收意见 yet
//   brief:<YYYY-MM-DD>       today's 简报 is not written yet
// A job is taken with a 15-minute lease and handed back once; handing the same job back again changes nothing.
// Nothing here changes business data: extract results go into 待确认, review and brief results become AI notes.
import {readdirSync,lstatSync,readFileSync,renameSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {ChatParse} from './chat-parse.mjs'
import {ContextPack} from './context-pack.mjs'
import {SkillHints} from './skill-hints.mjs'
import {AIPrompt} from './ai-prompt.mjs'
import {Dispatch} from './dispatch.mjs'
import * as Domain from './domain.mjs'
import {fail} from './http.mjs'
import {sourceOf} from './chat-import.mjs'
export const INBOX_DIR='收件夹',IMPORTED_DIR='已导入'
export const INBOX_EXTS=['txt','csv','html','htm','json','jsonl','ndjson','log','md']
export const INBOX_MAX=30*1024*1024
export const LEASE_MS=15*60*1000
export const JOB_KINDS=['brief','review','extract','file']
const KIND_LABEL={extract:'整理导入的聊天或资料',file:'导入收件夹或聊天记录文件夹里的文件',review:'写验收意见',brief:'写今日简报'}
const sha=v=>createHash('sha256').update(String(v)).digest('hex').slice(0,16)
const isDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))
// ---------- proposal checks (shared with the gateway's propose) ----------
// The preview is written for the boss (「加入我的待办」); read by an assistant, 「我」 would be itself.
export const aiWords=v=>String(v||'').replace(/^加入我的待办/,'加入老板自己的待办')
// HH:MM of an ISO time in the boss's zone (X-Studio-Time-Zone) or this computer's.
export function clock(iso,zone){
 const t=new Date(iso)
 if(typeof zone==='string'&&/^[A-Za-z][A-Za-z0-9_.+\/-]{0,79}$/.test(zone)){try{return new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hour12:false}).format(t)}catch{}}
 return String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0')
}
// inboxCheck(state,item,day) → {ok,what,problems} from domain.mjs: a proposal with problems is not added.
// pending: earlier items of the same submission that were taken (a new colleague proposed before his first task).
export function proposalCheck(s,item,day,pending=[]){
 try{
  const r=Domain.inboxCheck(s,item,day,{pending})
  const problems=(Array.isArray(r?.problems)?r.problems:[]).map(p=>String(p).slice(0,200)).filter(Boolean)
  return {ok:!!r?.ok&&!problems.length,what:aiWords(r?.what)+(r?.ok&&r.warn?'（'+r.warn+'）':''),problems:r?.ok||problems.length?problems:['这一条还缺信息']}
 }catch(e){return {ok:false,what:'',problems:[String(Domain.inboxWords(e,item,Domain.INBOX_CHECK_BROKEN)).slice(0,200)]}}
}
// ---------- 收件夹 ----------
// '' when a file in the 收件夹 may be imported, otherwise why not. Pure.
export function inboxNameProblem(name){
 if(typeof name!=='string'||!name||name.length>120)return '文件名太长'
 if(/[\/\\:\u0000-\u001f]/.test(name)||name==='..')return '文件名里有不能用的符号'
 if(/^\./.test(name))return '隐藏文件不导入'
 const ext=(/\.([A-Za-z0-9]{1,6})$/.exec(name)||[])[1]?.toLowerCase()||''
 if(!INBOX_EXTS.includes(ext))return '只导入 '+INBOX_EXTS.join('、')+' 文件；表格请另存为 CSV'
 return ''
}
// Files waiting in the 收件夹 (plain files only; links, folders and other types are listed as skipped).
export function scanInbox(folder){
 const dir=join(folder,INBOX_DIR),files=[],skipped=[]
 let names=[]
 try{names=readdirSync(dir)}catch{return {dir,files,skipped}}
 for(const name of names.sort()){
  if(name===IMPORTED_DIR||/^\./.test(name))continue
  let st
  try{st=lstatSync(join(dir,name))}catch{continue}
  if(st.isDirectory())continue
  const why=st.isSymbolicLink()||!st.isFile()?'不是普通文件':inboxNameProblem(name)||(st.size>INBOX_MAX?'超过 30 MB，请分几个文件':st.size===0?'空文件':'')
  if(why)skipped.push({name,why});else files.push({name,size:st.size,at:new Date(st.mtimeMs).toISOString()})
 }
 return {dir,files,skipped}
}
// Moves an imported file to 收件夹/已导入/ (a name already there gets a number). Returns the new name.
export function moveImported(folder,name){
 const dir=join(folder,INBOX_DIR),to=join(dir,IMPORTED_DIR)
 mkdirSync(to,{recursive:true,mode:0o700})
 const dot=name.lastIndexOf('.'),base=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):''
 for(let i=0;i<1000;i++){
  const n=i?base+' ('+(i+1)+')'+ext:name
  try{lstatSync(join(to,n));continue}catch{}
  renameSync(join(dir,name),join(to,n))
  return n
 }
 throw Error('已导入文件夹里同名文件太多')
}
// ---------- job ids ----------
export function parseJob(id){
 const v=String(id||'')
 let m
 if((m=/^extract:(cb_[a-f0-9]{6,24})#(\d{1,5})$/.exec(v)))return {kind:'extract',batch:m[1],part:Number(m[2])}
 if((m=/^review:((?:task|work):[A-Za-z0-9_-]{1,80})$/.exec(v)))return {kind:'review',ref:m[1]}
 if((m=/^brief:(\d{4}-\d{2}-\d{2})$/.exec(v)))return {kind:'brief',day:m[1]}
 if(v.startsWith('file:')&&!inboxNameProblem(v.slice(5)))return {kind:'file',name:v.slice(5)}
 if((m=/^watch:([1-9]\d{0,11})$/.exec(v)))return {kind:'file',watch:Number(m[1])}
 return null
}
// What a reply that waits for 验收 looks like now; a new reply (after 退回修改) makes a new review job.
export function replySig(s,ref){
 const [kind,id]=String(ref).split(':')
 if(kind==='task'){const t=(s.tasks||[]).find(x=>x.id===id);return t?sha(JSON.stringify([t.state,t.evidence||'',(t.logs||[]).filter(l=>!l.undone).length])):''}
 const x=(s.dispatch?.work||[]).find(w=>w.id===id)
 return x?sha(JSON.stringify([x.status,x.round||0,x.submission||null])):''
}
const notes=s=>Array.isArray(s.aiNotes)?s.aiNotes:[]
// Review and brief jobs for one state. Pure. done(id,sig) says whether this job was already handed back.
// What today's 简报 is about: the home lists. When they change after a 简报 was written, a new brief job opens.
export function briefSig(s,day){const home=Dispatch.home(s,day);return sha(JSON.stringify([home.items.map(i=>i.ref).sort(),home.owed.map(r=>r.ref).sort()]))}
// Why there is no brief job for this day right now ('' when there is one). done(id,sig) as in draftJobs.
export function briefWhy(s,day,want,{done=()=>false,projects=null,any=()=>false}={}){
 if(projects)return '这个连接限定了项目，不写全所的简报'
 if(want!==day)return '只能写今天（'+day+'）的简报，编号写 brief:'+day
 const home=Dispatch.home(s,day)
 if(!home.items.length&&!home.owed.length)return '今天首页没有要看的事，也没有等交回的，不用写简报；老板确认了待确认里的提议、首页有事以后再来'
 if(done('brief:'+day,briefSig(s,day)))return '今天的简报已经写过了，首页的事没有变；首页的事变了（验收、退回、新派活）以后会再出现一件「更新简报」'
 // A brief written some other way today (built-in AI, an older version) counts until the home lists change.
 if(!any()&&notes(s).some(n=>n.kind==='brief'&&n.key===day))return '今天的简报已经有了（'+(notes(s).find(n=>n.kind==='brief'&&n.key===day)?.by||'')+'写的）'
 return ''
}
export function draftJobs(s,day,{done=()=>false,projects=null,any=()=>false}={}){
 const home=Dispatch.home(s,day),jobs=[]
 const allowed=p=>!projects||projects.includes(p)
 if(!briefWhy(s,day,day,{done,projects,any})){
  const again=notes(s).some(n=>n.kind==='brief'&&n.key===day)
  jobs.push({id:'brief:'+day,kind:'brief',title:(again?'更新今天的简报（首页的事变了，':'写今天的简报（')+home.counts.title+' 件要看，'+home.counts.waiting+' 条等交回）',size:home.items.length+home.owed.length,hint:'看今天的事，写几句给老板看的简报',sig:briefSig(s,day)})
 }
 for(const x of home.sections.review){
  if(x.kind!=='task'&&x.kind!=='work'||!allowed(x.project))continue
  const sig=replySig(s,x.ref)
  if(done('review:'+x.ref,sig))continue
  const day0=x.kind==='task'?((s.tasks||[]).find(t=>t.id===x.id)?.logs||[]).filter(l=>!l.undone)[0]?.on||'':''
  if(notes(s).some(n=>n.kind==='review'&&n.key===x.ref&&(!day0||String(n.at||'')>=day0)))continue
  jobs.push({id:'review:'+x.ref,kind:'review',title:'验收意见：'+ContextPack.clip(x.title,40)+(x.projectName?' · '+x.projectName:''),size:1,hint:'对照要求看交回的内容，写验收意见，可以建议通过或退回',sig})
 }
 return jobs
}
// Turns what an AI handed back into the shape each kind needs. Accepts the shape asked for, the built-in AI's
// shape and plain text (code fences and chatter around JSON are tolerated). Throws Error with what is missing.
export function resultOf(kind,result){
 let v=result
 // Text (pasted back, or an AI that answered in prose around the JSON): the same reader as 「复制给 AI，再贴回来」.
 if(typeof v==='string'){
  const text=v.trim()
  if(kind==='extract'){
   const r=AIPrompt.looseJSON(text,'array')
   if(r.error)throw Error(r.error+' 交回时 result 写成 {"items":[…]}。')
   v=r.value
  }else{
   const r=AIPrompt.parseBack(kind,text)
   if(!r.ok)throw Error(r.error)
   v=r.data
  }
 }
 if(kind==='extract'){
  const items=Array.isArray(v)?v:Array.isArray(v?.items)?v.items:Array.isArray(v?.data)?v.data:null
  if(!items)throw Error('result 要写成 {"items":[…]}，每一项是一条提议；没有可整理的就写 {"items":[]}')
  if(items.length>200)throw Error('一块最多交 200 条')
  return {items}
 }
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error(kind==='review'?'result 要写成 {"notes":"验收意见", "suggest":"pass 或 return", "reason":"退回原因"}':'result 要写成 {"text":"简报", "first":"最该先办的编号"}')
 const s=(x,n)=>typeof x==='string'?x.trim().slice(0,n):''
 if(kind==='review'){
  const checks=Array.isArray(v.checks)?v.checks.map(c=>s(c?.item,120)+(c?.status?'：'+({ok:'做到了',missing:'还缺',unclear:'看不清'}[c.status]||s(c.status,20)):'')+(c?.note?'（'+s(c.note,200)+'）':'')).filter(x=>x.length>1):[]
  const reasons=Array.isArray(v.reasons)?v.reasons.map(r=>s(r,200)).filter(Boolean):typeof v.reasons==='string'?[s(v.reasons,300)]:[]
  const notes=s(v.notes,3000)||s(v.text,3000)||[checks.map(c=>'- '+c).join('\n'),reasons.join('；'),s(v.draft,1200)].filter(Boolean).join('\n')
  if(!notes)throw Error('notes 是空的：请写验收意见（做到了什么、还缺什么、要老板当面确认什么）')
  const raw=String(v.suggest??v.verdict??'').toLowerCase()
  const suggest=['pass','通过'].includes(raw)?'pass':['return','退回'].includes(raw)?'return':''
  if(raw&&!suggest)throw Error('suggest 只能是 pass（建议通过）或 return（建议退回），拿不准就不写')
  const reason=s(v.reason,500)||(suggest==='return'?reasons.join('；').slice(0,500)||s(v.draft,500):'')
  if(suggest==='return'&&!reason)throw Error('建议退回时请在 reason 里写退回原因')
  return {notes,suggest,reason}
 }
 const text=s(v.text,3000)||s(v.brief,3000)||[s(v.reason,600),...(Array.isArray(v.next)?v.next.map(n=>s(n?.reason,200)):[])].filter(Boolean).join('\n')
 if(!text)throw Error('text 是空的：请写给老板看的简报')
 return {text,first:s(v.first,90)}
}
// ---------- the queue ----------
export function createQueue({store,chat,ai=null,watch=null,now=()=>Date.now(),log=null}){
 const db=store.db
 store.table({name:'queue_leases',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS queue_leases(space TEXT NOT NULL,id TEXT NOT NULL,by TEXT NOT NULL,until INTEGER NOT NULL,PRIMARY KEY(space,id))'})
 store.table({name:'queue_done',kind:'meta',sql:"CREATE TABLE IF NOT EXISTS queue_done(space TEXT NOT NULL,id TEXT NOT NULL,sig TEXT NOT NULL DEFAULT '',at INTEGER NOT NULL,by TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(space,id,sig))"})
 const folder=store.folder
 // The 收件夹 exists from the first start, so the folder the settings page shows is really there (blind test A-F13).
 if(folder)try{mkdirSync(join(folder,INBOX_DIR,IMPORTED_DIR),{recursive:true,mode:0o700})}catch(e){log?.warn?.('inbox-folder',{msg:String(e?.message||'').slice(0,160)})}
 const modeOf=()=>{try{return ai?.mode?.()?.mode||'mine'}catch{return 'mine'}}
 const doneRow=(space,id,sig='')=>db.prepare('SELECT * FROM queue_done WHERE space=? AND id=? AND sig=?').get(space,id,sig)
 const lease=(space,id)=>db.prepare('SELECT by,until FROM queue_leases WHERE space=? AND id=?').get(space,id)
 const live=(space,id)=>{const l=lease(space,id);return l&&l.until>now()?l:null}
 const anyBrief=(space,day)=>!!db.prepare('SELECT 1 FROM queue_done WHERE space=? AND id=? LIMIT 1').get(space,'brief:'+day)
 // Every job open in this space, in a stable order: brief, reviews, imported parts, files.
 function jobs(space,day,{projects=null}={}){
  const s=store.get(space,day)
  const out=[]
  if(modeOf()==='mine')out.push(...draftJobs(s,day,{projects,done:(id,sig)=>!!doneRow(space,id,sig),any:()=>anyBrief(space,day)}))
  if(!projects){
   for(const p of chat.waitingParts(space))out.push({id:'extract:'+p.batch+'#'+p.i,kind:'extract',title:'整理「'+ContextPack.clip(p.name,40)+'」第 '+(p.i+1)+'/'+p.total+' 块'+(p.raw?'（格式没认出来，要 AI 来整理）':''),size:p.chars,hint:p.raw?'格式没认出来的原文：自己判断谁说了什么，再找出交代的事、答应的事、客户要求、老板定的事和经验':'从这段聊天或资料里找出交代的事、别人答应的事、客户要求、老板定的事和经验',...(p.path?{source:p.path}:{}),...(p.raw?{raw:true}:{})})
   // The 收件夹 is the boss's real folder: only the 正式 space imports from it.
   if(space==='private')for(const f of scanInbox(folder).files)out.push({id:'file:'+f.name,kind:'file',title:'导入收件夹里的「'+ContextPack.clip(f.name,50)+'」',size:f.size,hint:'领走时工作台会先把它导入，再给你第一块去整理'})
   // 聊天记录文件夹: files with new content (only the 正式 space reads them).
   if(watch)for(const f of watch.pending(space))out.push({id:'watch:'+f.id,kind:'file',title:'读「'+ContextPack.clip(f.source,60)+'」里的新内容',size:f.size,hint:'领走时工作台只读这个文件里以前没见过的消息，导入后给你第一块去整理；文件本身不会被改动',source:f.source})
  }
  return out.map(j=>{const l=live(space,j.id);return {...j,...(l?{taken:{by:l.by,until:new Date(l.until).toISOString()}}:{})}})
 }
 function list(space,day,{projects=null,limit=20}={}){
  if(watch&&space==='private'&&!projects){try{watch.maybeScan();if(modeOf()!=='mine')autoWatch(space,day).catch(()=>{})}catch(e){log?.warn?.('watch-scan',{msg:String(e?.message||'').slice(0,160)})}}
  const all=jobs(space,day,{projects})
  const counts=Object.fromEntries(JOB_KINDS.map(k=>[k,all.filter(j=>j.kind===k).length]))
  counts.total=all.length
  const last=db.prepare('SELECT at,by FROM queue_done WHERE space=? ORDER BY at DESC LIMIT 1').get(space)
  return {jobs:all.slice(0,limit).map(({sig,...j})=>j),counts,more:Math.max(0,all.length-limit),mode:modeOf(),lastRun:last?{at:new Date(last.at).toISOString(),by:last.by}:null,inbox:space==='private'?{folder:join(folder,INBOX_DIR),skipped:scanInbox(folder).skipped.slice(0,20)}:null,...(watch&&space==='private'?{watch:{dirs:watch.dirs().filter(d=>d.on!==false).length}}:{})}
 }
 function hold(space,id,by){
  const l=live(space,id)
  if(l&&l.by!==by)throw fail(409,'「'+l.by+'」正在处理这件活，大约 '+Math.max(1,Math.ceil((l.until-now())/60000))+' 分钟后没交回就会放回来',{code:'taken'})
  const until=now()+LEASE_MS
  db.prepare('INSERT INTO queue_leases(space,id,by,until) VALUES(?,?,?,?) ON CONFLICT(space,id) DO UPDATE SET by=excluded.by,until=excluded.until').run(space,id,by,until)
  return new Date(until).toISOString()
 }
 const release=(space,id)=>db.prepare('DELETE FROM queue_leases WHERE space=? AND id=?').run(space,id)
 const FINISH={
  extract:'{"items":[{"kind":"task","payload":{"body":"…","owner":"周然","project":"光影庭院","due":"2026-12-24"},"quote":"原话","speaker":"说话人","when":"2026-12-20","confidence":0.6}]}',
  review:'{"notes":"做到了：…；还缺：…；要老板当面确认：…","suggest":"pass 或 return（拿不准就不写）","reason":"建议退回时写给员工的原因"}',
  brief:'{"text":"给老板看的今日简报，五六句话以内","first":"最该先办那件事的编号，如 task:t1（可不写）"}'
 }
 // How to hand a job back, after the shared output format of AIPrompt.job.
 const BACK={
  extract:'交回时调用 finish_job，id 写上面的编号，result 写成 {"items":[按上面格式的每一项]}（直接交那个列表也可以）；没有可整理的就交 {"items":[]}。',
  review:'交回时调用 finish_job，id 写上面的编号，result 就是上面「输出格式」那一段（对象，不是文字）。只根据交代、项目要求和交回的内容判断，不替老板做决定。suggest 写了 pass 或 return 时，工作台会顺手在待确认里放一条「验收通过 / 退回修改」的提议（退回用 reason 做退回原因），老板点确认才生效，不用再另外 propose。',
  brief:'交回时调用 finish_job，id 写上面的编号，result 就是上面「输出格式」那一段（对象，不是文字）。只用材料里有的事和编号。'
 }
 // The same ending for 「复制给 AI，再把回答贴回来」: a chat AI has no finish_job; the boss pastes its answer back.
 const PASTE_BACK={
  extract:'回答只写上面格式的那一个 JSON 数组（写成 {"items":[…]} 也可以），老板会把你的回答整段贴回工作台；没有可整理的就回 []。',
  review:'回答只写上面「输出格式」那一段，老板会把它整段贴回工作台。只根据交代、项目要求和交回的内容判断，不替老板做决定。suggest 写了 pass 或 return 时，工作台会在待确认里放一条「验收通过 / 退回修改」的提议，老板点确认才生效。',
  brief:'回答只写上面「输出格式」那一段，老板会把它整段贴回工作台。只用材料里有的事和编号。'
 }
 // The prompt of one job: the same material and text the built-in AI and 「复制给 AI」 use (AIPrompt.material + job).
 function prompt(kind,s,day,m,paste=false){
  const input=kind==='extract'?{text:m.text,source:m.source,me:m.me,...(m.raw?{raw:true}:{}),...(m.unknown?.length?{unknown:m.unknown}:{})}:kind==='review'?{ref:m.ref}:{}
  const shared=AIPrompt.job(kind,AIPrompt.material(kind,s,input,{day,SkillHints}))
  return shared+extra(kind,s,day,m)+'\n\n'+(paste?PASTE_BACK:BACK)[kind]
 }
 // What only this road adds to the shared job text: the rule findings to choose from (extract), and the project's
 // client requirements, the boss's decisions and the attachments of the work under review.
 function extra(kind,s,day,m){
  if(kind==='extract'){
   const list=(m.rules||[]).slice(0,60).map((r,i)=>{let what='';try{what=aiWords(Domain.inboxPreview(s,r,day).text)}catch{};return (i+1)+'. '+JSON.stringify({kind:r.kind,payload:r.payload,quote:ContextPack.clip(r.quote,120),speaker:r.speaker||'',when:r.when||''})+(what?'　→ '+what:'')})
   if(!list.length)return ''
   return '\n\n## 规则先找到的候选（'+list.length+' 条，由你取舍）\n这些是工作台的规则按字面找到的，常有噪音（寒暄、半句话、人名认错）。像样的就照抄或改好后写进你交回的 items；不像样的直接不写。你没写进 items 的候选不会放进老板的待确认。\n'+ContextPack.fence('规则候选',list.join('\n'))
  }
  if(kind==='review'){
   const [k,id]=String(m.ref).split(':')
   const t=k==='task'?(s.tasks||[]).find(x=>x.id===id):null,w=k==='work'?(s.dispatch?.work||[]).find(x=>x.id===id):t?(s.dispatch?.work||[]).find(x=>x.task===t.id&&x.submission):null
   const pid=t?.project||w?.project||'',p=s.projects.find(v=>v.id===pid)
   const out=[]
   if(p){
    const client=(s.notes||[]).filter(n=>n.project===p.id&&/客户|决定/.test(n.source||'')).slice(0,10).map(n=>'- '+(n.source||'记录')+'：'+ContextPack.clip(n.body,240))
    const req=[p.brief,p.palette].filter(Boolean).map(x=>'- '+ContextPack.clip(x,300))
    if(client.length||req.length)out.push('## 项目「'+ContextPack.clip(p.name,30)+'」的客户要求和老板定的事（验收时逐条对照）\n'+ContextPack.fence('项目要求',[...req,...client].join('\n')))
   }
   const files=[...(w?[w.submission,...(w.history||[]).map(h=>h.submission)].flatMap(x=>Dispatch.files(x)).map(f=>f.name||''):[]),...(t?[t.proof,...(t.logs||[]).filter(l=>l.fileId&&!l.undone).map(l=>l.fileId)].filter(Boolean).map(x=>(s.assets||[]).find(a=>a.id===x)).filter(Boolean).map(a=>(a.filename||a.title)+'（资料 '+a.id+'）'):[])].filter(Boolean)
   out.push('## 交回的附件\n'+(files.length?[...new Set(files)].map(f=>'- '+f).join('\n')+'\n能看图的连接用 get_attachment_image（ref 写 '+m.ref+'）看图；文件用 get_work 看清单。看不到图就在 notes 里写明「没看图，只按文字判断」。':'没有附件，只按文字判断。'))
   return '\n\n'+out.join('\n\n')
  }
  return ''
 }
 // Imports one file from the 收件夹. route: who sorts its parts ('mine' for an AI, the mode for the page).
 async function importFile(space,day,name,route){
  const problem=inboxNameProblem(name);if(problem)throw fail(400,problem)
  const file=join(folder,INBOX_DIR,name)
  let st
  try{st=lstatSync(file)}catch{throw fail(404,'收件夹里已经没有「'+name+'」了',{code:'gone'})}
  if(st.isSymbolicLink()||!st.isFile())throw fail(400,'「'+name+'」不是普通文件')
  if(st.size>INBOX_MAX)throw fail(400,'「'+name+'」超过 30 MB，请分几个文件')
  const bytes=readFileSync(file)
  const bad=ChatParse.unreadable(name,bytes)
  if(bad)throw fail(400,'「'+name+'」是'+bad+'，工作台读不了；聊天记录请导出成文字，表格请另存为 CSV')
  let text=ChatParse.decode(bytes)
  if(/\.html?$/i.test(name))text=ChatParse.htmlText(text)
  const kind=ChatParse.sniff(text,day),source=kind==='table'?'table':kind==='prose'?'prose':'chat'
  let r
  try{r=await chat.importText(space,day,{source,text,name:name.replace(/\.[^.]+$/,'').slice(0,60),file:name},{route:source==='table'?'':route})}
  catch(e){
   if(e?.extra?.code==='duplicate'){const moved=moveImported(folder,name);return {duplicate:true,moved,msg:'「'+name+'」以前都导入过了，没有新内容；文件已移到 收件夹/已导入/'}}
   throw e
  }
  const moved=moveImported(folder,name)
  log?.info?.('inbox-import',{space,source,parts:r.parts||0})
  return {batch:r.batch,moved,parts:r.parts||0,added:r.added,msg:'已导入「'+name+'」（'+r.batch.count+' 条）'+(r.parts?'，分成 '+r.parts+' 块等整理':'，规则放进待确认 '+r.added+' 条')+(r.note?'；'+r.note:'')+'；文件已移到 收件夹/已导入/'}
 }
 // Reads the new part of one file in a 聊天记录文件夹 (read only: the file stays where it is, as it is). Only messages
 // never imported before go into the batch. Text whose format is not recognised is imported as raw lines for an AI.
 // route as importFile; 'builtin' without a usable model (none, or not agreed to yet) falls back to 'mine'.
 async function importWatch(space,day,n,route){
  const f=watch.open(n)
  const done=(note,batch='')=>watch.mark(n,{status:'done',batch,note,size:f.size,mtime:f.mtime,sha:f.sha})
  const bad=ChatParse.unreadable(f.row.rel,f.bytes)
  if(bad){done('是'+bad+'，没读');return {msg:'「'+f.source+'」是'+bad+'，工作台读不了，跳过',parts:0}}
  let text=ChatParse.decode(f.bytes)
  if(/\.html?$/i.test(f.row.rel))text=ChatParse.htmlText(text)
  if(!text.trim()){done('没有文字');return {msg:'「'+f.source+'」里没有文字',parts:0}}
  const sniffed=ChatParse.sniff(text,day)
  let source=sniffed==='table'?'table':sniffed==='chat'?'chat':'raw'
  const base={text,name:ContextPack.clip(f.source,60),file:f.row.rel.split('/').pop(),path:f.source,freshOnly:true}
  const run=async(src,how)=>chat.importText(space,day,{...base,source:src},{route:src==='table'?'':how})
  let r
  try{
   try{r=await run(source,route)}
   catch(e){
    if(['none','consent'].includes(e?.extra?.code)&&route==='builtin'){route='mine';r=await run(source,route)}
    else if(source==='chat'&&/没有认出/.test(e?.message||'')){source='raw';r=await run(source,route)}
    else throw e
   }
  }catch(e){
   if(e?.extra?.code==='ignored'){done('全部说话人已忽略');return {duplicate:true,parts:0,msg:'没有需要整理的消息，所有说话人均已忽略'}}
   if(e?.extra?.code==='duplicate'){done('没有新内容');return {duplicate:true,parts:0,msg:'「'+f.source+'」里没有新内容（以前都读过了）'}}
   throw e
  }
  done(r.mine||r.parts?'已读进来，等整理':'已读进来',r.batch.id)
  log?.info?.('watch-import',{space,source,parts:r.parts||0,fresh:r.fresh})
  const raw=source==='raw'
  return {batch:r.batch,parts:r.parts||0,added:r.added,raw,source:f.source,msg:'读了「'+f.source+'」里的新内容（'+r.fresh+' 条'+(r.duplicates?'，以前读过的 '+r.duplicates+' 条跳过':'')+'）'+(raw?'，格式没认出来，按原文':'')+(r.parts?'，分成 '+r.parts+' 块等整理':'，规则放进待确认 '+r.added+' 条')+(r.note?'；'+r.note:'')+'；文件没有改动'}
 }
 // builtin / off: files with new content in a 聊天记录文件夹 are read in right away (builtin: the built-in AI sorts
 // them in the background; off: rules only, raw text waits in 待处理). mine: they wait for the boss's AI.
 let autoRun=null
 function autoWatch(space,day){
  if(!watch||space!=='private')return Promise.resolve(0)
  if(autoRun)return autoRun
  const mode=modeOf()
  if(mode==='mine')return Promise.resolve(0)
  autoRun=(async()=>{
   let n=0
   for(const f of watch.pending(space)){
    try{await take(space,day,'watch:'+f.id,{by:mode==='builtin'?'内置 AI':'规则',route:mode==='builtin'?'builtin':''});n++}
    catch(e){log?.warn?.('watch-auto',{msg:String(e?.message||'').slice(0,160)})}
   }
   return n
  })().finally(()=>{autoRun=null})
  return autoRun
 }
 // The open proposals one import put into 待确认 by rules, as the AI reads them: [{id, what}].
 function placedBy(space,day,batch){
  if(!batch)return []
  const st=store.get(space,day),cache={}
  return (st.inbox||[]).filter(x=>x.status==='open'&&String(x.key||'').startsWith('chat:'+batch+':')).reverse().map(x=>{let what='';try{what=aiWords(Domain.inboxWhat(st,x,day,cache))}catch(e){what=Domain.inboxWords(e,x)}return {id:x.id,what}})
 }
 // take(space, day, id, {by, projects, route}) → the material of one job and how to hand it back.
 async function take(space,day,id,{by='我的 AI',projects=null,route='mine',zone='',paste=false}={}){
  const j=parseJob(id)
  if(!j)throw fail(400,'活的编号不对，请用 get_queue 给的 id')
  if(projects&&j.kind!=='review')throw fail(403,'这个连接限定了项目，只能领验收意见的活')
  const s=store.get(space,day)
  if(j.kind==='file'){
   if(space!=='private')throw fail(400,j.watch?'聊天记录文件夹只读进正式空间':'收件夹只导入到正式空间')
   if(j.watch&&!watch)throw fail(404,'这个工作台没有设聊天记录文件夹')
   hold(space,id,by)
   let r
   try{r=j.watch?await importWatch(space,day,j.watch,route):await importFile(space,day,j.name,route)}finally{release(space,id)}
   if(!r.parts){
    db.prepare('INSERT OR REPLACE INTO queue_done(space,id,sig,at,by,result) VALUES(?,?,?,?,?,?)').run(space,id,'',now(),by,JSON.stringify({msg:r.msg}))
    // A table (or a file the rules sorted on their own) went straight into 待确认: say what went in, so the AI can
    // look and tell the boss what is wrong (D3).
    const placed=placedBy(space,day,r.batch?.id)
    const list=placed.length?'\n\n规则直接放进待确认的 '+placed.length+' 条（老板确认才生效，你不用再提）：\n'+placed.slice(0,60).map(x=>'- '+x.id+'：'+x.what).join('\n')+(placed.length>60?'\n- ……还有 '+(placed.length-60)+' 条，用 list_inbox 看':'')+'\n看一眼，有不对的告诉老板（比如状态、日期、名字读错了）。':''
    return {id,kind:'file',done:true,msg:r.msg,...(placed.length?{placed}:{}),text:r.msg+'。'+list+(list?'\n\n':'')+'这件活不用再交回，用 get_queue 看下一件。'}
   }
   if(route!=='mine')return {id,kind:'file',done:true,msg:r.msg,batch:r.batch,text:r.msg}
   const next=await take(space,day,'extract:'+r.batch.id+'#0',{by,projects,zone,paste})
   return {...next,imported:{file:j.name||r.source||'',...(r.source?{source:r.source}:{}),batch:r.batch.id,parts:r.parts,msg:r.msg,...(r.raw?{raw:true}:{})},text:r.msg+'。下面是它的第一块。\n\n'+next.text}
  }
  let m,title
  if(j.kind==='extract'){
   try{m=chat.partMaterial(space,j.batch,j.part)}catch(e){throw fail(404,e.message)}
   if(!['queued','running'].includes(m.status)||!chat.waitingParts(space).some(p=>p.batch===j.batch&&p.i===j.part))throw fail(409,'这一块已经处理过了，或者老板改成了别的方式处理',{code:'done'})
   title='整理「'+m.name+'」第 '+(m.i+1)+'/'+m.total+' 块'
   const unknown=chat.unknownNames(space,j.batch,s)
   m={name:m.name,i:m.i,total:m.total,text:m.text,me:m.me,ref:m.ref,source:sourceOf(m.name,m.ref,m.path),rules:m.rules||[],raw:m.raw,path:m.path,unknown}
  }else{
   const opts={projects,done:(x,sig)=>!!doneRow(space,x,sig),any:()=>anyBrief(space,day)}
   const open=draftJobs(s,day,opts)
   const hit=open.find(x=>x.id===id)
   if(!hit)throw fail(409,j.kind==='brief'?briefWhy(s,day,j.day,opts)||'现在没有要写的简报':'这件事现在不等验收，或者已经有验收意见了',{code:'done'})
   if(modeOf()!=='mine')throw fail(409,'现在设成由内置 AI 来做，不用领这件活',{code:'mode'})
   title=hit.title
   m=j.kind==='review'?{ref:j.ref,title:hit.title}:{day:j.day}
  }
  const until=hold(space,id,by)
  const body=prompt(j.kind,s,day,m,paste)
  const text=paste?'# '+KIND_LABEL[j.kind]+'\n'+title+'\n\n'+body:'# 待处理 · '+KIND_LABEL[j.kind]+'\n活的编号：'+id+'\n'+title+'\n请在 '+clock(until,zone)+' 前交回（15 分钟内，用 finish_job，id 写上面的编号），超时会放回队列。\n\n'+body
  return {id,kind:j.kind,title,lease:{by,until},text,finish:{tool:'finish_job',id,result:JSON.parse(FINISH[j.kind])}}
 }
 // finish(space, day, id, result, {by, check, actor, label}) → {added, rejected, ...}. Handing back twice is harmless.
 async function finish(space,day,id,result,{by='我的 AI',projects=null,actor='',label=''}={}){
  const j=parseJob(id)
  if(!j||j.kind==='file')throw fail(400,j?.kind==='file'?'读文件的活不用交回：领走时已经读进来了，接着领它的块':'活的编号不对，请用 get_queue 给的 id')
  if(projects&&j.kind!=='review')throw fail(403,'这个连接限定了项目，只能交验收意见的活')
  const s=store.get(space,day)
  const sig=j.kind==='review'?replySig(s,j.ref):j.kind==='brief'?briefSig(s,day):''
  const before=doneRow(space,id,sig)
  if(before){
   // Said once, with where each item stands now: nothing is added again.
   const old=JSON.parse(before.result),inbox=s.inbox||[],word={open:'还在待确认',accepted:'老板已确认',rejected:'老板放弃了'}
   const added=(old.added||[]).map(a=>{const x=inbox.find(v=>v.id===a.id);return {...a,status:x?.status||'gone',now:x?word[x.status]||x.status:'已撤回或已清理'}})
   const tally=Object.entries(added.reduce((m,a)=>(m[a.now]=(m[a.now]||0)+1,m),{})).map(([k,n])=>k+' '+n+' 条').join('，')
   return {...old,added,rejected:[],duplicate:true,msg:'这件活已经交回过了（'+before.by+'），这次没有重复记下'+(added.length?'；当时放进待确认的 '+added.length+' 条现在：'+tally:'')}
  }
  const l=live(space,id)
  if(l&&l.by!==by)throw fail(409,'「'+l.by+'」正在处理这件活，等它交回或 15 分钟后再交',{code:'taken'})
  const r=resultOf(j.kind,result)
  const who=String(by).slice(0,30)
  actor=actor||'agent:'+who;label=label||'我的 AI · '+who
  let out
  if(j.kind==='extract'){
   const taken=[],check=item=>{const p=proposalCheck(store.get(space,day),item,day,taken).problems;if(!p.length)taken.push(item);return p}
   let res
   try{res=await chat.finishPart(space,j.batch,j.part,r.items,{by:who,check,day})}catch(e){throw fail(404,e.message)}
   if(res.already)throw fail(409,res.msg,{code:'done'})
   const st=store.get(space,day)
   const cache={}
   for(const a of res.added){const x=(st.inbox||[]).find(v=>v.id===a.id);if(x){try{a.what=aiWords(Domain.inboxWhat(st,x,day,cache))}catch{}}}
   out={added:res.added,rejected:res.rejected,left:res.left,msg:res.msg}
  }else{
   if(j.kind==='review'){
    const x=Dispatch.home(s,day).sections.review.find(i=>i.ref===j.ref)
    if(!sig||!x||projects&&!projects.includes(x.project))throw fail(409,'这件事现在不等验收了，或者这个连接看不到它',{code:'done'})
   }
   if(j.kind==='brief'&&j.day!==day)throw fail(409,'只能交今天的简报',{code:'done'})
   // first may be any number the material listed (首页待办, 今天到期, 该催了), the same list the job handed out (F5).
   const refs=j.kind==='brief'?new Set(AIPrompt.material('brief',s,{},{day}).refs.map(([r])=>r)):new Set()
   const first=j.kind==='brief'&&r.first&&refs.has(r.first)?r.first:''
   const c={type:'ai-note',kind:j.kind,key:j.kind==='brief'?j.day:j.ref,text:j.kind==='brief'?r.text:r.notes,by:who,at:new Date(now()).toISOString(),...(first?{first}:{}),...(r.suggest?{suggest:r.suggest}:{}),...(r.reason?{reason:r.reason}:{})}
   store.apply(space,c,{on:day,actor,via:label,label})
   const warn=j.kind==='brief'&&r.first&&!first?'first 写的编号不在这次简报材料的表格里，没有采用；只能写材料里列出的编号（task:… 或 work:…）':''
   // 建议通过 / 退回 also goes into 待确认 as a review proposal, so the boss can act on it with one click (blind test F2).
   const added=[],rejected=[]
   if(j.kind==='review'&&r.suggest){
    const item={kind:'review',payload:{ref:j.ref,verdict:r.suggest,...(r.reason?{reason:r.reason}:{})},quote:'',confidence:0.6,source:{kind:'agent',name:who,ref:''}}
    const st=store.get(space,day),c2=proposalCheck(st,item,day)
    if(c2.ok){
     const ids=new Set((st.inbox||[]).map(x=>x.id))
     const after=store.apply(space,{type:'inbox-add',items:[item],by:who},{on:day,actor,via:label,label}).state
     const x=(after.inbox||[]).find(v=>!ids.has(v.id)&&v.kind==='review')
     if(x)added.push({index:0,id:x.id,what:c2.what})
    }else rejected.push({index:0,problems:c2.problems})
   }
   const say=added.length?'；待确认里放了一条「'+added[0].what+'」，老板确认才生效':rejected.length?'；没能放「'+(r.suggest==='pass'?'验收通过':'退回修改')+'」的提议：'+rejected[0].problems.join('；'):''
   out={added,rejected,note:{kind:j.kind,key:c.key,suggest:r.suggest||'',first},msg:(j.kind==='brief'?'今天的简报已记下':'验收意见已记下')+'，老板会在工作台里看到「'+who+' 起草」'+say+(warn?'；'+warn:''),...(warn?{warn}:{})}
  }
  db.prepare('INSERT OR REPLACE INTO queue_done(space,id,sig,at,by,result) VALUES(?,?,?,?,?,?)').run(space,id,sig,now(),who,JSON.stringify(out))
  db.prepare('DELETE FROM queue_done WHERE at<?').run(now()-60*864e5)
  release(space,id)
  return out
 }
 return {list,jobs,take,finish,importFile,importWatch,autoWatch,scan:()=>scanInbox(folder)}
}
// Page routes (this computer's session): the same queue for 「复制给 AI，再把回答贴回来」 and the home line.
export function registerQueue(routes,{queue,tokens=null,ai=null}){
 const B=(m,p,h)=>routes.add(m,p,{need:'business',space:true},h)
 const processTokens=space=>{try{return (tokens?.list?.()||[]).some(t=>t.scope==='process'&&!t.disabled&&t.space===space)}catch{return false}}
 B('GET','/api/v1/queue',ctx=>ctx.send(200,{...queue.list(ctx.space,ctx.day,{limit:Math.max(1,Math.min(100,Number(ctx.url.searchParams.get('limit'))||50))}),hasProcessToken:processTokens(ctx.space)}))
 // The import page reads the 收件夹 too (scanned when the page opens; there is no background watcher).
 B('GET','/api/v1/inbox-folder',ctx=>{const r=queue.scan();ctx.send(200,{folder:r.dir,files:ctx.space==='private'?r.files:[],skipped:r.skipped.slice(0,20),space:ctx.space,only:'private'})})
 B('POST','/api/v1/queue/take',async ctx=>{
  const v=await ctx.json(4096)
  const mode=ai?.mode?.()?.mode||'mine'
  ctx.send(200,await queue.take(ctx.space,ctx.day,String(v?.id||''),{by:'我的 AI（复制粘贴）',route:mode==='builtin'?'builtin':mode==='off'?'':'mine',paste:true}))
 })
 B('POST','/api/v1/queue/finish',async ctx=>{
  const v=await ctx.json(2*1024*1024)
  ctx.send(200,await queue.finish(ctx.space,ctx.day,String(v?.id||''),v?.result,{by:'我的 AI（复制粘贴）',actor:'owner',label:'复制粘贴 · 我的 AI'}))
 })
}
