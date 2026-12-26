// Pending proposals (待确认) and the small pure helpers the home page shares with it.
// Only two input listeners are registered at load time; every function reads the current state when called.
const confLevel=c=>c>=0.8?'high':c>=0.5?'mid':'low'
const confText=c=>({high:'把握高',mid:'把握一般',low:'把握低'})[confLevel(c)]
const clockNow=(now=new Date())=>String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')
// "青松鼠 主案、蓝雀，小鹿" pasted from a chat member list → [{name,role}]. Latin nick parts stay with the name.
function splitNames(text){
 const out=[],seen=new Set()
 const numbered=String(text||'').split(/[\n\r]+/).map(l=>l.replace(/^\s*(?:\d{1,3}\s*[.、)）]|[-•·*])\s*/,'')).join('\n')
 for(const raw of numbered.split(/[\n,，、;；]+/)){
  const part=raw.replace(/^\s*@\s*/,'').trim()
  if(!part||/^\d+$/.test(part))continue
  const words=part.split(/\s+/)
  let name=words.shift(),rest=words.join(' ')
  if(rest&&/^[A-Za-z][A-Za-z .'-]*$/.test(rest)){name+=' '+rest;rest=''}
  name=name.slice(0,80);rest=rest.slice(0,50)
  if(!name||seen.has(name))continue
  seen.add(name);out.push({name,role:rest})
 }
 return out.slice(0,50)
}
// Where a typed or pasted text should go: a chat log, a question, or a work instruction.
function entryKind(text){
 const t=String(text||'').trim()
 if(!t)return ''
 const lines=t.split(/\n+/).map(x=>x.trim()).filter(Boolean)
 const stamp=/^\[?(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s*)?\d{1,2}:\d{2}(?::\d{2})?\]?$/
 const said=/^(?:\[?(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s*)?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?[^\s:：]{1,20}\s*[:：]\s*\S/
 const talk=lines.filter(l=>stamp.test(l)||said.test(l)||/^\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?\s+\d{1,2}:\d{2}/.test(l)).length
 if(lines.length>=3&&talk>=2||lines.length>=6)return 'chat'
 // CVA-1: the chat parser knows more layouts (桌面聊天工具「蓝雀 10:01」, [时间] 名字: 内容). Two or more timed messages
 // with a speaker are a chat; a single message, or plain lines like「蓝雀：改吊顶」, stay a work instruction.
 if(lines.length>=2&&typeof ChatParse!=='undefined'&&typeof ChatParse.parse==='function'){
  try{
   const r=ChatParse.parse(t,{day:typeof d==='string'?d:undefined})
   if(!['plain','table','csv','colon'].includes(r.format)&&(r.messages||[]).filter(m=>m.speaker&&m.time&&String(m.text||'').trim()).length>=2)return 'chat'
  }catch{}
 }
 if(lines.length===1&&t.length<=40&&Dispatch.owedAsk(t))return 'ask'
 if(lines.length===1&&(/[?？]\s*$/.test(t)||/(?:吗|呢|么)[。.]?$/.test(t)||/^(?:怎么|为什么|为啥|是不是|有没有|哪些|哪个|哪里|多少|什么时候|能不能|可不可以|要不要)/.test(t)))return 'ask'
 return 'work'
}
// "已发出 · 2 天没回 · 今天催过" for a task or an assignment that carries sent / nudges.
// 等对方 (x.wait): x.sent is the day they promised it, so it reads 「对方答应 3 天了」.
function sentLabel(x,day){
 if(!x?.sent)return '还没发'
 const days=Math.max(0,Math.round((Date.parse(day)-Date.parse(x.sent))/86400000))
 const all=x.nudges||[],today=all.filter(n=>n.on===day).length
 return (typeof x.wait?.on==='string'&&x.wait.on?'对方答应 · '+(days?days+' 天了':'今天'):'已发出 · '+(days?days+' 天没回':'今天'))+(today?' · 今天催过'+(today>1?' '+today+' 次':''):all.length?' · 催过 '+all.length+' 次':'')
}
// Real numbers for the last 7 days. parts is empty when nothing happened, so the home shows nothing rather than filler.
function weekRecap(state,day){
 const from=shift(day,-6),inRange=v=>typeof v==='string'&&v>=from&&v<=day
 let received=0,accepted=0,returned=0
 for(const t of state.tasks||[])for(const l of t.logs||[]){
  if(l.undone||!inRange(l.on))continue
  if(l.action==='submit'||l.action==='employee')received++
  else if(l.action==='accept')accepted++
  else if(l.action==='return')returned++
 }
 for(const x of state.dispatch?.work||[]){
  if(x.task)continue
  for(const e of x.events||[]){
   if(!inRange(e.on))continue
   if(e.action==='交回结果')received++
   else if(e.action==='老板已验收')accepted++
   else if(e.action==='退回补充')returned++
  }
 }
 const lessons=Owner.lessons(state).filter(x=>inRange(x.on)).length
 const assets=(state.assets||[]).filter(a=>inRange(a.created)).length
 const decided=(state.inbox||[]).filter(x=>x.status!=='open'&&inRange(x.decidedAt))
 const inbox=decided.length
 // What the platform AI and the chat import actually brought (AI-12, BOSS-5): proposals the boss accepted,
 // and experience that was attached to real work (sk-use). Zero means the line is not shown.
 const ai=decided.filter(x=>x.status==='accepted'&&['ai','agent'].includes(x.source?.kind)).length
 const chat=decided.filter(x=>x.status==='accepted'&&x.source?.kind==='chat').length
 const used=(state.changes||[]).filter(c=>inRange(c.on)).reduce((n,c)=>n+Number(/用上了 (\d+) 条经验/.exec(c.msg||'')?.[1]||0),0)
 const parts=[received&&'收回 '+received+' 件',accepted&&'验收 '+accepted+' 件',returned&&'退回修改 '+returned+' 次',lessons&&'沉淀 '+lessons+' 条经验',assets&&'新增 '+assets+' 份资料',inbox&&'处理待确认 '+inbox+' 条',ai&&'AI 起草被采用 '+ai+' 次',chat&&'从聊天记录确认 '+chat+' 件事',used&&'经验用上 '+used+' 次'].filter(Boolean)
 return {received,accepted,returned,lessons,assets,inbox,ai,chat,used,parts,empty:!parts.length}
}
// ---- Rules that need no model (AI-20). Pure reads of the state; the home page and the brief show them. ----
const dayGap=(from,to)=>from&&to?Math.round((Date.parse(to)-Date.parse(from))/86400000):0
// Two-character pieces, for "these two sentences talk about the same thing".
function pairsOf(t){
 const out=new Set(),x=String(t||'').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu,' ')
 for(const seg of x.split(' ')){const cs=[...seg];for(let i=0;i<cs.length-1;i++)out.add(cs[i]+cs[i+1])}
 return out
}
function alike(a,b){
 const x=pairsOf(a),y=pairsOf(b)
 if(!x.size||!y.size)return 0
 let n=0;for(const g of x)if(y.has(g))n++
 return n/Math.min(x.size,y.size)
}
// Handed out, not back: sent `days` or more days ago and still waiting → 该催了.
// JRN-11: the clock restarts at the last nudge. Sent 3 days ago and nudged today is not "该催了" until 2 days after the nudge.
function lastPoke(x){
 let on=typeof x?.sent==='string'?x.sent:''
 for(const n of x?.nudges||[])if(typeof n?.on==='string'&&n.on>on)on=n.on
 return on
}
// Rows of Dispatch.home(...).owed, the list behind 首页「N 条等交回」 and get_today, so the brief counts the same things.
function owedLate(state,day,days=2){
 return Dispatch.home(state,day).owed.filter(r=>r.sent&&!r.unsent&&r.quiet>=days).sort((a,b)=>b.days-a.days)
}
// Projects with nothing new for `days` days: no task step, note, file or update.
function quietProjects(state,day,days=14){
 const last=new Map()
 const seen=(pid,on)=>{if(pid&&typeof on==='string'&&on<=day&&on>(last.get(pid)||''))last.set(pid,on)}
 for(const p of state.projects||[])seen(p.id,p.updated||p.created)
 for(const t of state.tasks||[]){for(const l of t.logs||[])seen(t.project,l.on);seen(t.project,t.created)}
 for(const n of state.notes||[])seen(n.project,n.created)
 for(const a of state.assets||[])seen(a.project,a.created)
 for(const x of Dispatch.state(state).work||[])for(const e of x.events||[])seen(x.project,e.on)
 return (state.projects||[]).filter(p=>!p.closed&&last.get(p.id)).map(p=>({id:p.id,name:p.name,days:dayGap(last.get(p.id),day)})).filter(p=>p.days>=days).sort((a,b)=>b.days-a.days)
}
// The same person sent back twice or more for the same kind of thing: the lesson to repeat next time.
function repeatReturns(state,owner,text=''){
 if(!owner||owner==='self')return null
 const rows=[]
 for(const t of state.tasks||[])if(t.owner===owner)for(const l of t.logs||[])if(l.action==='return'&&!l.undone&&l.body)rows.push({on:l.on,body:l.body,title:t.title})
 for(const x of Dispatch.state(state).work||[]){
  // JRN-10: a fill-in page that belongs to a task writes its returns into the task's logs too; count them once.
  if(x.task)continue
  for(const y of x.history||[])if((y.owner||x.owner)===owner&&y.correct)rows.push({on:y.submission?.on||x.on||'',body:y.correct,title:x.title})
  if(x.owner===owner&&x.correct&&!(x.history||[]).some(y=>y.correct===x.correct))rows.push({on:x.on||'',body:x.correct,title:x.title})
 }
 rows.sort((a,b)=>String(b.on).localeCompare(String(a.on)))
 const recent=rows.slice(0,6)
 for(let i=0;i<recent.length;i++){
  const same=recent.filter((r,j)=>j!==i&&alike(r.body,recent[i].body)>=0.3)
  if(same.length){
   const all=[recent[i],...same]
   return {count:all.length,reason:recent[i].body,titles:[...new Set(all.map(r=>r.title))].slice(0,3),related:text?alike(text,recent[i].body+' '+recent[i].title)>=0.15:false}
  }
 }
 return null
}
// Pieces of one sentence that hand work to different people:「让橙鹿周三前出软装清单，灰鲸明天去量房」→ two pieces.
// Only returned when every piece has exactly one person; otherwise the single-entry form handles it.
function splitEntry(state,text,day){
 const t=String(text||'').trim()
 if(!t||t.length>600||entryKind(t)!=='work')return []
 const clauses=t.split(/[，,；;。\n]+|\s+|(?:另外|还有|同时)/).map(x=>x.trim()).filter(Boolean)
 if(clauses.length<2)return []
 const pieces=[]
 for(const c of clauses){
  const r=Owner.infer(state,c,day),who=r.people||[]
  const own=who.length===1?who[0]:who.length?'?':''
  const last=pieces.at(-1)
  if(own&&(!last||last.owner&&last.owner!==own))pieces.push({parts:[c],owner:own})
  else if(last){last.parts.push(c);if(own&&!last.owner)last.owner=own}
  else pieces.push({parts:[c],owner:own})
 }
 if(pieces.length<2||pieces.some(p=>!p.owner||p.owner==='?'))return []
 const whole=Owner.infer(state,t,day)
 return pieces.map(p=>{
  const said=p.parts.join('，'),r=Owner.infer(state,said,day)
  return {text:said,owner:r.owner||p.owner,project:r.project||whole.project||'',due:r.due||'',echo:r.echo||'',title:r.title||said,issue:r.issue||''}
 })
}
// Hints that may go to an employee: anything marked not to leave the studio stays out.
const shareableHint=x=>!!x&&!(x.share===false||x.private||x.internal||x.noShare||x.rights==='禁止复用'||x.scope==='不外发')
// The lines added to a message or a work card:「这次要注意：· …」.
function careLines(list){
 const rows=[]
 for(const x of (list||[]).filter(shareableHint))for(const c of (Array.isArray(x.checklist)&&x.checklist.length?x.checklist:[x.title]).slice(0,2))if(c&&!rows.includes(c))rows.push(c)
 return rows.length?'这次要注意：\n'+rows.slice(0,4).map(c=>'· '+c).join('\n'):''
}
// Where a source of an AI answer or a search hit opens. Unknown or missing records give ''.
function sourceAct(state,ref,kind=''){
 const [k,id]=[String(ref||'').slice(0,String(ref||'').indexOf(':')),String(ref||'').slice(String(ref||'').indexOf(':')+1)]
 if(!id)return ''
 if(k==='task'||k==='return')return (state.tasks||[]).some(t=>t.id===id)?'taskInfo:'+id:''
 if(k==='work')return (Dispatch.state(state).work||[]).some(x=>x.id===id)?'txDetail:'+id:''
 if(k==='note'){const n=(state.notes||[]).find(x=>x.id===id);return n?'project:'+n.project:''}
 if(k==='project')return (state.projects||[]).some(p=>p.id===id)?'project:'+id:''
 if(k==='memory')return (state.memory||[]).some(m=>m.id===id)?'srchMem:'+id:''
 if(k==='lesson')return (state.practice?.lessons||[]).some(x=>x.id===id)?'slLesson:'+id:''
 if(k==='skill'){const f=(state.practice?.skills||[]).find(x=>x.id===id),v=f?.versions?.find(v=>v.status==='试用');return v?'slDetail:'+v.id:''}
 if(k==='todo')return 'oList:jots'
 return ''
}
// Without a model, 问一句 answers with what the records say: matching work, project notes, memory, returns.
function localAnswer(state,text,day){
 const q=String(text||'').trim()
 if(!q)return []
 const out=[]
 // The search box matches whole words; a question rarely is one, so rows are also matched piece by piece.
 // 「欠我东西的都有谁」 names nobody: the answer is the list of work handed out and not back (JRN-3).
 if(Dispatch.owedAsk(q)){
  for(const r of Dispatch.owed(state,day).slice(0,8))out.push({ref:r.ref,kind:r.work?'work':'task',title:r.title,sub:[r.ownerName,r.projectName,r.note,r.due?'截止 '+r.due:''].filter(Boolean).join(' · ')})
  if(out.length)return out
 }
 let rows=Dispatch.find(state,{text:q,self:true},day).filter(r=>r.score>0)
 if(!rows.length)rows=Dispatch.find(state,{self:true},day).map(r=>({r,n:alike(q,[r.title,r.ownerName,r.projectName].join(' '))})).filter(x=>x.n>=0.3).sort((a,b)=>b.n-a.n).map(x=>x.r)
 for(const r of rows.slice(0,5))out.push({ref:r.ref,kind:r.ref.startsWith('work:')?'work':'task',title:r.title,sub:[r.ownerName,r.projectName,r.status,r.due?'截止 '+r.due:''].filter(Boolean).join(' · ')})
 const pname=id=>(state.projects||[]).find(p=>p.id===id)?.name||''
 const notes=(state.notes||[]).map(n=>({n,score:alike(q,n.body)+(pname(n.project)&&q.includes(pname(n.project))?0.3:0)})).filter(x=>x.score>=0.25).sort((a,b)=>b.score-a.score).slice(0,3)
 for(const {n} of notes)out.push({ref:'note:'+n.id,kind:'note',title:n.body.length>40?n.body.slice(0,39)+'…':n.body,sub:[pname(n.project),n.source,n.created].filter(Boolean).join(' · ')})
 for(const l of Owner.lessons(state).filter(l=>alike(q,l.title+' '+l.reason)>=0.2).slice(0,2))out.push({ref:'task:'+l.id,kind:'return',title:'上次为什么改：'+l.title,sub:l.reason})
 for(const m of (state.memory||[]).filter(m=>alike(q,m.text+' '+(m.tags||[]).join(' '))>=0.25).slice(0,3))out.push({ref:'memory:'+m.id,kind:'memory',title:m.text,sub:'长期记忆'})
 return out
}
// The evidence list under an AI answer or a search answer. Every row that leads somewhere opens it.
const sourceKinds={task:'事情',work:'派活',note:'项目动态',memory:'长期记忆',return:'返工原因',hint:'经验',lesson:'经验',skill:'经验',asked:'任务要求',returned:'交回的内容',back:'上一轮退回',images:'交回的图片'}
function sourceList(state,list,cited=[]){
 const used=new Set(cited||[])
 return '<ul class="sourceList">'+(list||[]).map(x=>{
  const act=sourceAct(state,x.ref,x.kind),label=sourceKinds[x.kind]||'记录'
  const inner='<small>'+h(label)+(used.has(x.ref)?' · 回答用到了':'')+'</small><span>'+h(x.title||x.ref)+'</span>'+(x.sub?'<small>'+h(x.sub)+'</small>':'')
  return '<li'+(used.has(x.ref)?' data-cited':'')+'>'+(act?'<button type="button" class="sourceRow" data-act="'+h(act)+'">'+inner+ic('chevron-right')+'</button>':'<div class="sourceRow">'+inner+'</div>')+'</li>'
 }).join('')+'</ul>'
}
// 今日简报, rule version (AI-21, BOSS-4): ready the moment the page opens, no model needed.
function briefRules(state,day){
 const hm=Dispatch.home(state,day),people=new Map((state.people||[]).map(p=>[p.id,p.name]))
 const who=(id,i)=>id==='self'?'我':people.get(id)||i?.who||''
 const act=i=>i.kind==='todo'?'oList:jots':i.kind==='work'?'txDetail:'+i.id:'taskInfo:'+i.id
 const row=(i,sub)=>({ref:i.ref,title:i.title,sub:sub||[who(i.owner,i),i.projectName].filter(Boolean).join(' · '),act:act(i)})
 const review=hm.sections.review.map(i=>row(i))
 const blocked=hm.sections.blocked.map(i=>row(i,[who(i.owner,i),i.projectName,i.state==='受阻'||i.state==='遇到困难'?'卡住了':i.due&&i.due<day?'逾期 '+dayGap(i.due,day)+' 天':i.state].filter(Boolean).join(' · ')))
 const taken=new Set([...hm.sections.review,...hm.sections.blocked].map(i=>i.ref))
 const due=[...hm.sections.decide.filter(i=>i.due===day).map(i=>row(i)),...Dispatch.find(state,{self:true},day).filter(r=>r.due===day&&!taken.has(r.ref)&&!hm.sections.decide.some(i=>i.ref===r.ref)).map(r=>({ref:r.ref,title:r.title,sub:[r.ownerName,r.projectName].filter(Boolean).join(' · '),act:r.ref.startsWith('work:')?'txDetail:'+r.ref.slice(5):'taskInfo:'+r.ref.slice(5)}))]
 const owed=owedLate(state,day).map(r=>({ref:r.ref,title:r.title,sub:[r.ownerName,(r.wait?'对方答应 '+r.days+' 天了':'发出 '+r.days+' 天没回')+(r.nudged?' · 今天催过':'')].join(' · '),act:r.work?'txDetail:'+r.work:'taskInfo:'+r.id,days:r.days,wait:r.wait}))
 const quiet=quietProjects(state,day).map(p=>({ref:'project:'+p.id,title:p.name,sub:p.days+' 天没有新动静',act:'project:'+p.id}))
 const inbox=hm.counts.inbox||0
 const first=review[0]?{...review[0],why:'交回来了，等你验收'}:blocked[0]?{...blocked[0],why:'卡着，等你拿主意'}:due[0]?{...due[0],why:'今天到期'}:owed[0]?{...owed[0],why:(owed[0].wait?'对方答应 '+owed[0].days+' 天了':'发出去 '+owed[0].days+' 天没回')+'，该催了'}:null
 const groups=[['review','等你验收',review],['blocked','被卡住',blocked],['due','今天到期',due],['owed','该催了',owed],['quiet','项目没动静',quiet]].filter(([, ,list])=>list.length).map(([key,label,items])=>({key,label,items}))
 const [y,m,dd]=day.split('-').map(Number),wk='日一二三四五六'[new Date(Date.UTC(y,m-1,dd)).getUTCDay()]
 const title=m+'月'+dd+'日 周'+wk+' · 今日简报'
 const list=g=>g.items.slice(0,4).map(i=>i.title+(i.sub?'（'+i.sub+'）':'')).join('；')+(g.items.length>4?' 等 '+g.items.length+' 件':'')
 const lines=[title,...(first?['先办：'+first.title+'，'+first.why]:[]),...groups.map(g=>g.label+' '+g.items.length+(g.key==='quiet'?' 个':' 件')+'：'+list(g)),...(hm.counts.waiting?['等交回 '+hm.counts.waiting+' 条'+(hm.counts.unsent?'（'+hm.counts.unsent+' 条还没发）':'')]:[]),...(inbox?['待你确认 '+inbox+' 条']:[])]
 if(!first&&!groups.length&&!inbox)lines.push('今天没有等你处理的事。')
 const counts=[review.length&&review.length+' 件等你验收',blocked.length&&blocked.length+' 件卡住',due.length&&due.length+' 件今天到期',owed.length&&owed.length+' 件该催了',inbox&&inbox+' 条待确认'].filter(Boolean)
 return {title,first,groups,inbox,waiting:hm.counts.waiting,text:lines.join('\n'),short:counts.length?'今天：'+counts.join('，')+(first?'。先办：'+first.title:''):'今天没有等你处理的事',empty:!first&&!groups.length&&!inbox}
}
// 待确认里改动已有记录的提议（SPEC2 3.3）：review 验收 / update 改一件事 / mark 标记 / result 我的 AI 交回的成果 /
// skill-use 技能用得怎样 / case 补一个案例；SPEC3 2.2 的 person-update 改人 / alias 对号入座 / project-update 改项目。
// 它们都不进「全部确认」，要一条条看「原来 → 改成」。
const inboxNewKinds=new Set(['review','update','mark','result','skill-use','case','person-update','alias','project-update'])
// What such a proposal will change, read from the current records: {target, rows:[{label,from,to}], files, what, missing}.
// Pure: reads state only. Unknown records give missing, never a guess.
function inboxChange(state,x){
 const p=x?.payload&&typeof x.payload==='object'?x.payload:{},out={target:'',rows:[],files:[],what:'',missing:'',lost:false}
 const cut=(v,n=60)=>{v=String(v??'').replace(/\s+/g,' ').trim();return v.length>n?v.slice(0,n-1)+'…':v}
 const ref=String(p.ref||''),at=ref.indexOf(':'),k=at>0?ref.slice(0,at):'',id=at>0?ref.slice(at+1):ref
 const work=Dispatch.state(state).work||[]
 const t=ref&&k!=='work'?(state.tasks||[]).find(v=>v.id===id)||null:null
 const w=ref&&!t&&k!=='task'?work.find(v=>v.id===id)||null:null
 const rec=t||w
 const who=v=>v==='self'?'老板自己':(state.people||[]).find(u=>u.id===v||u.name===v)?.name||(v?String(v):'没定')
 const pj=v=>(state.projects||[]).find(a=>a.id===v||a.name===v)?.name||(v?String(v):'不挂项目')
 const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?Number(v.slice(5,7))+'月'+Number(v.slice(8))+'日':v?String(v):'没定日期'
 const now=rec?(t?(t.finished?'已办完':t.state||''):Dispatch.stage?.(w)||w.status||''):''
 const row=(label,from,to)=>out.rows.push({label,from:from==null?'':String(from),to:to==null?'':String(to)})
 out.target=rec?.title||''
 if(['review','update','mark','result'].includes(x?.kind)&&(!rec)){out.lost=true;out.missing=ref?'找不到这件事，可能已经删掉或作废了':'没写是哪件事'}
 const name=out.target?'「'+cut(out.target,30)+'」':'这件事'
 const skillTitle=v=>{const f=(state.practice?.skills||[]).find(a=>a.id===v||'skill:'+a.id===v);const ver=f?.versions?.find(a=>a.status==='试用')||f?.versions?.[0];if(ver?.title||f?.title)return ver?.title||f.title
  // An adopted 行业模板 is a lesson: show its title, not the id.
  const bare=String(v||'').replace(/^(?:skill|lesson):/,'');let e=null;try{e=typeof Practice!=='undefined'&&typeof Practice.entries==='function'?Practice.entries(state).find(x=>x.id===bare):null}catch{}
  return e?.title||(v?String(v):'')}
 switch(x?.kind){
  case 'review':{
   const pass=p.verdict==='pass'
   out.what=(pass?'验收通过':'退回修改')+name
   row('状态',now,pass?'验收通过':'退回修改')
   if(!pass||p.reason)row('退回原因','',p.reason||'（没写原因，确认前要补上）')
   break
  }
  case 'update':{
   out.what='改'+name
   if(p.due)row('截止日',day(rec?.due),day(p.due))
   if(p.owner)row('负责人',rec?who(rec.owner):'',who(p.owner))
   if(p.title)row('标题',rec?.title||'',cut(p.title))
   if(p.body)row('内容',cut(t?t.description:w?.body||'',40),cut(p.body,80))
   if(p.project)row('项目',rec?pj(rec.project):'',pj(p.project))
   if(!out.rows.length)out.missing=out.missing||'没写要改什么'
   break
  }
  case 'mark':{
   const nudges=(rec?.nudges||[]).length
   if(p.action==='sent'){out.what='记下'+name+'已发出';row('发出',rec?.sent?'已发出 '+day(rec.sent):'还没发','已发出')}
   else if(p.action==='nudged'){out.what='记下'+name+'催过一次';row('催办',nudges+' 次',(nudges+1)+' 次')}
   else if(p.action==='received'){out.what='记下'+name+'对方交回的内容';row('交回的内容',t?.evidence?cut(t.evidence,40):w?.submission?'已有一次交回':'还没有',cut(p.text||'（没写内容，确认前要补上）',80));row('状态',now,'等你验收')}
   else if(p.action==='cancel'){out.what='作废'+name;row('状态',now,'作废（可以在「已作废」里恢复）')}
   else out.missing=out.missing||'不认识要标记成什么'
   break
  }
  case 'result':{
   out.what='我的 AI 做完了'+name+'，记成一次交回'
   row('状态',now,'交回，等你验收')
   if(p.text)row('成果说明','',cut(p.text,120))
   if(p.skill)row('用的技能','',skillTitle(p.skill))
   out.files=(Array.isArray(p.files)?p.files:[]).map(f=>String(f||'')).filter(Boolean).slice(0,20)
   break
  }
  case 'skill-use':{
   const word={helped:'帮上了',partly:'帮上一部分',wrong:'用错了或不对'}[p.outcome]||'没说'
   out.what='记一次技能使用：'+(skillTitle(p.skill)||'没写是哪条技能')
   row('效果','',word)
   if(p.note)row('备注','',cut(p.note,80))
   if(rec)row('用在','',out.target)
   break
  }
  case 'person-update':{
   const set=p.set&&typeof p.set==='object'?p.set:{},a=inboxPerson(state,p.who)
   if(!a){out.lost=true;out.missing=p.who?'没认出是谁（'+cut(p.who,30)+'）':'没写是哪位'}
   else if(a.left)out.lost=true
   const name=a?a.name:cut(p.who||'这位',20)
   out.target=a?.name||''
   out.what='改'+name+'的资料'
   if(set.name)row('姓名',a?.name||'',cut(set.name,40))
   if(set.role)row('岗位',a?.role||'没写',cut(set.role,40))
   if(set.team!==undefined)row('组',a?.team||'没分组',set.team?cut(set.team,30):'不分组')
   if(set.lead)row('上级',inboxLeadName(state,a?.lead),inboxLeadName(state,set.lead))
   const add=(Array.isArray(set.addAliases)?set.addAliases:[]).map(v=>cut(v,20)).filter(Boolean)
   if(add.length){const own=Array.isArray(a?.aliases)?a.aliases:[];row('平时怎么叫',own.join('、')||'还没记',[...new Set([...own,...add])].join('、'))}
   if(set.left){out.what=name+'离岗';row('状态',a?.left?'已离岗':'在岗','离岗'+(set.transferTo?'，手上的事交给'+who(set.transferTo):''))}
   if(!out.rows.length)out.missing=out.missing||'没写要改什么'
   break
  }
  case 'alias':{
   const said=cut(p.name,20),to=p.is==='self'?null:inboxPerson(state,p.is)
   const now=said?inboxAliasOwner(state,said):''
   out.what='对号入座：聊天里的「'+(said||'？')+'」是'+(p.is==='self'?'老板自己':to?to.name:cut(p.is||'？',20))
   row('「'+(said||'？')+'」是谁',now||'还不认识',p.is==='self'?'老板自己':to?to.name:cut(p.is||'',20))
   if(!said)out.missing='没写聊天里的称呼'
   else if(p.is!=='self'&&!to){out.lost=true;out.missing=p.is?'没认出是谁（'+cut(p.is,30)+'）':'没写是谁'}
   break
  }
  case 'project-update':{
   const set=p.set&&typeof p.set==='object'?p.set:{},q=String(p.project||''),pr=(state.projects||[]).find(a=>a.id===q||a.name===q)||null
   if(!pr){out.lost=true;out.missing=q?'找不到这个项目（'+cut(q,30)+'）':'没写是哪个项目'}
   else if(pr.closed&&!set.closed)out.lost=true
   out.target=pr?.name||''
   const name=pr?'「'+cut(pr.name,30)+'」':'这个项目'
   out.what='改项目'+name
   if(set.name)row('项目名',pr?.name||'',cut(set.name,40))
   if(set.phase)row('进行到',pr?.phase||'没写',cut(set.phase,30))
   if(set.client)row('客户',pr?.client||'没记',cut(set.client,30))
   if(set.type)row('类型',pr?.type||'没写',cut(set.type,30))
   if(set.brief)row('项目信息',cut(pr?.brief||'',40)||'没写',cut(set.brief,80))
   if(set.closed){out.what='把项目'+name+'记成已交付';row('状态',pr?.closed?'已交付':'进行中','已交付')}
   if(!out.rows.length)out.missing=out.missing||'没写要改什么'
   break
  }
  case 'case':{
   out.what=p.skill?'给技能「'+cut(skillTitle(p.skill),24)+'」补一个案例':'记一条经验'
   if(p.problem)row('问题','',cut(p.problem,80))
   if(p.approach)row('怎么做的','',cut(p.approach,80))
   if(p.result)row('结果','',cut(p.result,80))
   if(p.project)row('项目','',pj(p.project))
   break
  }
 }
 return out
}
// Who a proposal means: an id, a name, a nickname or a recorded 称呼. Pure.
function inboxPerson(state,v){
 const q=String(v??'').trim()
 if(!q||q==='self')return null
 const all=state.people||[]
 return all.find(u=>u.id===q)||all.find(u=>u.name===q)||all.find(u=>u.nick===q||(Array.isArray(u.aliases)&&u.aliases.includes(q)))||null
}
function inboxLeadName(state,v){
 if(!v)return '没定'
 if(v==='self')return '老板自己'
 return inboxPerson(state,v)?.name||String(v)
}
// Who a 称呼 already belongs to, or ''.
function inboxAliasOwner(state,said){
 if((Array.isArray(state.selfAliases)?state.selfAliases:[]).includes(said))return '老板自己'
 return (state.people||[]).find(u=>u.name===said||u.nick===said||(Array.isArray(u.aliases)&&u.aliases.includes(said)))?.name||''
}
// The rules package gives c.diff ([[项, 原来, 改成]]) on change proposals; use it when it is there (SPEC3 5).
function inboxDiffRows(p,c){
 if(p?.change&&Array.isArray(p.diff)&&p.diff.length)return {...c,rows:p.diff.filter(r=>Array.isArray(r)).map(([label,from,to])=>({label:String(label??''),from:from==null?'':String(from),to:to==null?'':String(to)}))}
 return c
}
// What one 待确认 card says: {title, c (the 「原来 → 改成」 table or null), issue}. The domain preview p is the word on
// what the proposal does; played is that preview worked out as if the new colleagues / projects it waits for were
// confirmed (inboxPlayed), wait the sentence saying so. inboxChange only fills in when the domain gives no rows, and
// never against it: when the domain cannot run the proposal, its sentence stands alone and the page's own guess at
// the target (missing, 「原来」 read from a record that is not there) is left out. Pure.
function inboxCardParts(state,x,p,played,wait){
 const fresh=inboxNewKinds.has(x.kind)||!!p.change
 if(!fresh)return {title:p.text,c:null,issue:''}
 const dp=played?.ok?played:p
 let c=inboxDiffRows(dp,inboxChange(state,x))
 if(dp.ok){
  // The domain ran it: its sentence is the title, its rows (or ours when it gave none) the table.
  return {title:wait||dp.text,c:{...c,missing:''},issue:''}
 }
 if(wait)return {title:wait,c:null,issue:''}
 // The domain says what is wrong. A target the page cannot find either has no table to draw.
 if(c.lost)return {title:p.text,c:null,issue:''}
 c={...c,missing:''}
 return c.what?{title:c.what,c,issue:p.text}:{title:p.text,c,issue:''}
}
function inboxChangeHTML(c){
 if(!c||(!c.rows.length&&!c.files.length&&!c.missing))return ''
 return '<dl class="inboxDiff">'+c.rows.map(r=>'<div><dt>'+h(r.label)+'</dt><dd>'+(r.from?'<s>'+h(r.from)+'</s><span aria-hidden="true">→</span><span class="visuallyHidden">改成</span>':'')+'<b>'+h(r.to)+'</b></dd></div>').join('')+'</dl>'+
 (c.files.length?'<div class="inboxFiles"><small>成果文件 · '+c.files.length+'</small><ul>'+c.files.map(f=>'<li>'+ic('file-text')+'<span>'+h(f)+'</span></li>').join('')+'</ul></div>':'')+
 (c.missing?'<p class="entryIssue">'+h(c.missing)+'</p>':'')
}
const InboxUI=(()=>{
 const kindNames={task:'交代的事',waiting:'等对方',decision:'你定的事',requirement:'客户要求',lesson:'经验',person:'同事',project:'项目',asset:'资料',memory:'长期记住',review:'验收',update:'改一件事',mark:'标记',result:'我的 AI 交回的成果','skill-use':'技能用得怎样',case:'补一个案例','person-update':'改同事资料',alias:'对号入座','project-update':'改项目'}
 const fields={
  task:[['body','要做什么','area'],['owner','交给谁','owner'],['project','项目','project'],['due','截止日','date']],
  waiting:[['who','等谁','text'],['body','等什么','area'],['project','项目','project'],['due','截止日','date']],
  decision:[['body','定了什么','area'],['project','项目（不选就当成公司规矩记住）','project']],
  requirement:[['body','客户要求','area'],['project','项目','project']],
  lesson:[['project','项目','project'],['problem','出了什么问题','area'],['fix','以后怎么做','area']],
  person:[['name','姓名','text'],['role','岗位（选填）','text'],['aliases','平时怎么叫（逗号分开）','text']],
  personAlias:[['id','是哪位同事','mate'],['aliases','平时怎么叫（逗号分开）','text']],
  alias:[['name','聊天里的称呼','text'],['is','是谁','mateSelf']],
  'person-update':[],
  'project-update':[],
  project:[['name','项目名','text'],['brief','项目信息','area']],
  asset:[['project','项目','project'],['title','资料名称','text'],['body','内容','area'],['rights','复用范围','rights']],
  memory:[['text','要记住的事','area']],
  review:[['verdict','结论','verdict'],['reason','退回原因（退回时必须写）','area']],
  update:[['due','改成哪天交','date'],['owner','改成交给谁','owner2'],['title','改成的标题','text'],['body','改成的内容','area'],['project','改到哪个项目','project2']],
  mark:[['text','对方交回的内容（记交回时必须写）','area']],
  result:[['text','成果说明','area']],
  'skill-use':[['outcome','效果','outcome'],['note','备注','area']],
  case:[['problem','遇到的问题','area'],['approach','怎么做的','area'],['result','结果怎样','area']]
 }
 const errors={}
 let last=''
 const item=id=>(s.inbox||[]).find(x=>x.id===id)
 // 看原文 needs the chat import package (ChatImport.showSource) and a reference back to the original lines.
 const canSource=x=>!!x?.source?.ref&&typeof ChatImport!=='undefined'&&!!ChatImport&&typeof ChatImport.showSource==='function'
 const shape=x=>x.kind==='person'&&x.payload?.id&&s.people.some(p=>p.id===x.payload.id)?'personAlias':x.kind
 function card(state,n){
  const count=n??Dispatch.home(state,d).counts.inbox
  if(!count)return ''
  return '<button type="button" class="inboxCard" data-act="oInbox">'+ic('bell')+'<span><b>有 '+count+' 条待你确认</b><small>从聊天记录、AI 和助手那里整理出来的，你点确认才会生效</small></span>'+ic('chevron-right')+'</button>'
 }
 // inboxWhat (domain) plays the open 新增同事 / 新项目 proposals through once per state; the cache lives as long as it.
 let whatCache={},whatKey=null
 function waitWhat(x,p){
  if(typeof inboxWhat!=='function')return ''
  try{const t=inboxWhat(s,x,d,whatNow());return t&&t!==p.text?t:''}catch{return ''}
 }
 function whatNow(){
  const key=[s,(s.inbox||[]).filter(v=>v.status==='open').length,(s.people||[]).length,(s.projects||[]).length,d]
  if(!whatKey||key.some((v,i)=>v!==whatKey[i])){whatCache={};whatKey=key}
  return whatCache
 }
 // The preview as if what it waits for were confirmed (inboxPlayed, domain), on the same cache as waitWhat.
 function waitPlayed(x){
  if(typeof inboxPlayed!=='function')return null
  try{return inboxPlayed(s,x,d,whatNow())}catch{return null}
 }
 // The same table as the card, for the 改一下 box.
 function editTable(x){
  const p=inboxPreview(s,x,d),played=!p.ok&&p.waitFor?.length?waitPlayed(x):null
  const v=inboxCardParts(s,x,p,played,'')
  return v.c?inboxChangeHTML(v.c):''
 }
 function row(x){
  const p=x.preview||inboxPreview(s,x,d),err=errors[x.id]||x.error||''
  const fresh=inboxNewKinds.has(x.kind)||!!p.change
  // Waiting for a new colleague or project that is itself still in 待确认: say what it will do, and that it waits,
  // instead of only 「还缺信息」 (and not 「没认出是谁」 about the very colleague it waits for).
  const wait=!p.ok&&p.waitFor?.length?waitWhat(x,p):''
  const played=wait&&fresh?waitPlayed(x):null
  const v=inboxCardParts(s,x,p,played,wait)
  const meta=[x.speaker,x.when,kindNames[x.kind],fresh&&x.source?.name?'来自 '+x.source.name:''].filter(Boolean)
  return '<article class="inboxItem" data-status="new" data-kind="'+h(x.kind)+'" data-id="'+h(x.id)+'"><div class="inboxWhat">'+h(v.title)+'</div><span class="conf" data-level="'+confLevel(x.confidence)+'">'+confText(x.confidence)+'</span>'+
  (v.c?inboxChangeHTML(v.c):'')+(v.issue?'<p class="entryIssue">'+h(v.issue)+'</p>':'')+
  (p.cut&&p.full?'<details class="inboxFull"><summary>共 '+h(String(p.size||p.full.length))+' 字，展开看全部</summary><p>'+h(p.full)+'</p></details>':'')+
  (x.quote?'<blockquote class="inboxQuote">'+h(x.quote)+'</blockquote>':'')+
  '<div class="inboxMeta">'+meta.map(t=>'<span>'+h(t)+'</span>').join('')+(p.warn?'<span class="tag warn">'+h(p.warn)+'</span>':'')+(err?'<span class="tag warn">没能确认：'+h(String(err).replace(/^没能确认：/,''))+'</span>':'')+'</div>'+
  '<div class="inboxActions">'+(canSource(x)?b('看原文','oInSource:'+x.id,'link','file-text'):'')+b('不要','oInReject:'+x.id,'ghostBtn')+b('改一下','oInEdit:'+x.id,p.ok?'plain':'mainBtn','pencil')+(p.ok?b('确认','oInAccept:'+x.id,'mainBtn','check'):'')+'</div></article>'
 }
 function decided(x){
  const what=x.status==='accepted'?x.result?.msg||'已确认':'已放弃'+(x.reason?'：'+x.reason:'')
  return '<article class="inboxItem" data-status="'+(x.status==='accepted'?'done':'ignored')+'"><div class="inboxWhat">'+h(what)+'</div>'+(x.quote?'<blockquote class="inboxQuote">'+h(x.quote)+'</blockquote>':'')+'<div class="inboxMeta"><span>'+h(fmt(x.decidedAt))+'</span>'+(x.speaker?'<span>'+h(x.speaker)+'</span>':'')+'</div></article>'
 }
 function render(state){
  // Proposals that change existing work never count toward 「全部确认」, whatever the rules package says (SPEC2 3.3).
  const groups=inboxGroups(state,d).map(g=>{const plain=g.items.filter(x=>!inboxNewKinds.has(x.kind)).length;return {...g,high:Math.min(g.high,plain),ready:Math.min(g.ready,plain)}}),done=(state.inbox||[]).filter(x=>x.status!=='open')
  const open=groups.reduce((n,g)=>n+g.items.length,0),high=groups.reduce((n,g)=>n+g.high,0)
  return '<div class="inbox" id="inboxRoot">'+(last?'<p class="hint" role="status">'+h(last)+'</p>':'')+
  '<div class="inboxBulk"><span>'+(open?open+' 条等你确认':'都处理完了')+'</span><span class="spacer"></span>'+(high?b('把握高的全部确认 · '+high,'oInHigh','plain','check-check'):'')+(done.length?b('清理已处理 · '+done.length,'oInClear','ghostBtn','archive'):'')+'</div>'+
  (open?'<p class="hint">长期记住、同事、经验，改已有的事（验收、改日期、换人、标记、作废）、改同事资料、对号入座、改项目、AI 交回的成果，以及内容较长或日期待核对的，要逐条看过再确认。</p>':'')+
  (open?groups.map((g,i)=>'<section class="inboxGroup"><h3>'+h(g.label)+'<small>'+g.items.length+' 条</small>'+(groupBulk(g)?'<span class="spacer"></span>'+b('这一组全部确认 · '+g.ready,'oInGroup:'+i,'plain','check-check'):'')+'</h3>'+(groupBulk(g)&&g.ready<g.items.length?'<p class="hint">'+(g.items.length-g.ready)+' 条还缺信息或要逐条看过，会留下来等你处理。</p>':'')+g.items.map(row).join('')+'</section>').join(''):'<div class="empty">'+ic('circle-check')+'<b>没有等你确认的事</b><p>导入聊天记录或接上 AI 后，整理出来的待办、决定和经验会先放在这里，等你点头。</p></div>')+
  (done.length?'<details><summary>已处理 '+done.length+' 条</summary>'+done.slice(0,30).map(decided).join('')+'</details>':'')+'</div>'
 }
 // CVB-4: a pasted list or one chat batch is confirmed as a group. Outside assistants' proposals are looked at one by one.
 const groupBulk=g=>g.kind!=='agent'&&g.items.length>=2&&g.ready>0
 function open(){openBox('待你确认',render(s),'','',true)}
 function initial(x,key){
  const p=x.payload||{}
  if(key==='body')return p.body||p.text||x.quote||''
  if(key==='problem')return p.problem||p.text||''
  if(key==='aliases')return (Array.isArray(p.aliases)?p.aliases:p.alias?[p.alias]:[]).join('，')
  if(key==='is'){const v=p.is||'';if(!v||v==='self')return v;return inboxPerson(s,v)?.id||''}
  if(key==='owner'||key==='id'){const v=p[key]||'';if(!v||v==='self'||s.people.some(u=>u.id===v))return v;const hit=s.people.find(u=>!u.left&&(u.name===v||(u.aliases||[]).includes(v)||u.nick===v));return hit?.id||''}
  if(key==='project'){const v=p.project||'';const hit=s.projects.find(a=>a.id===v||a.name===v);const fresh=inboxNewProject(s,x);return hit?.id||(fresh?'__new:'+fresh:'')}
  if(key==='due')return p.due||(typeof p.when==='string'&&p.when?Owner.when(p.when,d).due:'')
  if(key==='rights')return p.rights||'内部复用'
  return p[key]||''
 }
 function input([key,label,type],x){
  const v=initial(x,key)
  if(type==='area')return area(label,'in_'+key,v,1500,false)
  if(type==='date')return field(label,'in_'+key,v,'date',10,false)
  if(type==='project'){const fresh=inboxNewProject(s,x);return select(label,'in_'+key,[['','不挂项目'],...(fresh?[['__new:'+fresh,'新建项目：'+fresh]]:[]),...listP(true)],v)}
  if(type==='owner')return select(label,'in_'+key,[['','只记下来'],['self','老板自己'],...ownerPeople().map(u=>[u.id,u.name])],v)
  if(type==='owner2')return select(label,'in_'+key,[['','不改'],['self','老板自己'],...ownerPeople().map(u=>[u.id,u.name])],v)
  if(type==='project2')return select(label,'in_'+key,[['','不改'],...listP(true)],v)
  if(type==='verdict')return select(label,'in_'+key,[['pass','验收通过'],['return','退回修改']],v||'return')
  if(type==='outcome')return select(label,'in_'+key,[['helped','帮上了'],['partly','帮上一部分'],['wrong','用错了或不对']],v||'helped')
  if(type==='mateSelf')return select(label,'in_'+key,[['self','老板自己'],...s.people.filter(u=>!u.left).map(u=>[u.id,u.name])],v)
  if(type==='mate')return select(label,'in_'+key,ownerPeople().map(u=>[u.id,u.name]),v)
  if(type==='rights')return select(label,'in_'+key,modes.map(m=>[m,scopeLabels[m]]),v)
  return field(label,'in_'+key,v,'text',200,false)
 }
 function patchOf(form,x){
  const out={}
  for(const [key]of fields[shape(x)]||[]){
   const el=form.elements['in_'+key];if(!el)continue
   out[key]=key==='aliases'?el.value.split(/[,，、\s]+/).map(t=>t.trim()).filter(Boolean):el.value.trim()
   if(key==='project'&&out.project.startsWith('__new:')){out.newProject=out.project.slice(6);out.project=''}
   // 改一件事: an empty field means 不改, so it stays out of the patch.
   if(x.kind==='update'&&out[key]==='')delete out[key]
  }
  if(out.due)delete out.when
  return out
 }
 function edit(id){
  const x=item(id);ensure(x&&x.status==='open','这条已经处理过了')
  const fresh=(fields[shape(x)]||[]).some(f=>f[2]==='project')?inboxNewProject(s,x):''
  openBox('改一下再确认','<div class="aiDraftBox"><span class="aiDraft">将会</span> <span id="inboxPreview">'+h(inboxPreview(s,x,d,fresh?{project:'',newProject:fresh}:undefined).text)+'</span></div>'+(inboxNewKinds.has(x.kind)?editTable(x):'')+(x.quote?'<blockquote class="inboxQuote">'+h(x.quote)+'</blockquote>':'')+(fields[shape(x)]||[]).map(f=>input(f,x)).join(''),'oInSave:'+id,'确认')
 }
 function refresh(form){
  const id=form?.dataset.form?.startsWith('oInSave:')?form.dataset.form.slice(8):'',x=id&&item(id)
  if(!x||!$('inboxPreview'))return
  const p=inboxPreview(s,x,d,patchOf(form,x))
  $('inboxPreview').textContent=p.text
 }
 async function decide(command,id){
  const node=id&&document.querySelector('.inboxItem[data-id="'+CSS.escape(id)+'"]')
  node?.classList.add('leaving')
  // After a confirm, say what happened in the preview's own words (项目决定、客户要求…), not a generic line.
  const said=command.type==='inbox-accept'&&id?inboxPreview(s,item(id),d,command.patch):null
  try{await save(command);last=said?.ok&&said.text?'已确认：'+said.text:s.changes[0].msg;if(id)delete errors[id]}
  catch(e){node?.classList.remove('leaving');if(!id)throw e;errors[id]=e.message;last=''}
  if(last&&typeof notice==='function')notice(last)
  open()
 }
 async function act(kind,id){
  switch(kind){
   case 'oInbox':last='';return open()
   case 'oInAccept':return decide({type:'inbox-accept',id},id)
   case 'oInReject':return decide({type:'inbox-reject',id},id)
   case 'oInEdit':return edit(id)
   case 'oInHigh':return decide({type:'inbox-accept-high'})
   case 'oInGroup':{const g=inboxGroups(s,d)[+id];ensure(g,'这一组已经处理完了');return decide({type:'inbox-accept-high',group:g.key})}
   case 'oInClear':return decide({type:'inbox-clear-decided'})
   case 'oInSource':{const x=item(id);ensure(x&&canSource(x),'这条提议没有可以查看的原文');return ChatImport.showSource(x.source.ref)}
  }
 }
 async function submit(id,form){
  const x=item(id);ensure(x,'这条已经处理过了')
  const patch=patchOf(form,x),said=inboxPreview(s,x,d,patch)
  try{await save({type:'inbox-accept',id,patch});last=said.ok&&said.text?'已确认：'+said.text:s.changes[0].msg;delete errors[id]}
  catch(e){errors[id]=e.message;throw e}
  if(typeof notice==='function')notice(last)
  open()
 }
 document.addEventListener('input',e=>{if(e.target.form?.dataset.form?.startsWith('oInSave:'))refresh(e.target.form)})
 document.addEventListener('change',e=>{if(e.target.form?.dataset.form?.startsWith('oInSave:'))refresh(e.target.form)})
 return {open,card,render,act,submit,edit}
})()
