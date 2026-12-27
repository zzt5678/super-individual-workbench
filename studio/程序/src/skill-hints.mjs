// Lesson reminders for the two things a boss does every day: handing out work and checking it.
// Pure reads. Showing a hint changes nothing; confirming one is a separate sk-use command.
import {Practice} from './practice.mjs'
import {Owner} from './owner.mjs'
import {Dispatch} from './dispatch.mjs'
export const SkillHints=(()=>{
 const LIMIT=3
 const cap=(v,n)=>{const t=String(v??'');return t.length>n?t.slice(0,n-1)+'…':t}
 const projectName=(s,id)=>s.projects.find(p=>p.id===id)?.name||''
 // Earlier return reasons are hints too: "this kind of work was sent back before because…".
 function returns(s,text,project,skip=''){
  const out=[],kept=new Set((s.practice?.lessons||[]).filter(l=>l.status!=='停用').map(l=>l.source?.ref).filter(Boolean))
  // Work handed out without a project has no task of its own; its last return reason counts just the same.
  // A round's `correct` was written about the round before it; advice after 受阻 is not a return.
  const lastBack=w=>{const r=[w,...(w.history||[])];return r.find((x,i)=>x.correct&&r[i+1]&&!r[i+1].submission?.blocked)?.correct||''}
  const errands=(s.dispatch?.work||[]).filter(w=>w.status==='done'&&!w.task).map(w=>({id:w.id,title:w.title,project:w.project||'',reason:lastBack(w)})).filter(w=>w.reason)
  for(const x of [...Owner.lessons(s),...errands]){
   // JRN-9: once the boss wrote this return down as a lesson, the lesson speaks for it (matched by findLessons).
   if(x.id===skip||kept.has('task:'+x.id)||kept.has('work:'+x.id))continue
   const e={ref:'return:'+x.id,title:x.title,when:'',do:[x.reason],dont:[],checklist:[x.reason],example:'',tags:[],exclude:[],project:x.project,ptype:'',use:{}}
   const z=Practice.similar(text,e,{project})
   if(z.score>=Practice.THRESHOLD)out.push({id:e.ref,title:'上次这类活被退回过',why:'「'+cap(x.title,20)+'」'+(projectName(s,x.project)?'（'+projectName(s,x.project)+'）':'')+'退回过',checklist:[cap(generic(s,x.reason),200)],score:z.score-0.05})
  }
  return out
 }
 // A return sentence reused for new work: drop the "小蓝，" address and the round ("第二版" -> "每一版").
 function generic(s,v){
  const names=new Set((s.people||[]).flatMap(p=>{const n=String(p.name||'');return [n,n.slice(1),'小'+n[0],'老'+n[0],p.nick,...(Array.isArray(p.aliases)?p.aliases:[])]}).filter(n=>typeof n==='string'&&n.length>=1))
  let t=String(v??'').trim()
  const m=t.match(/^([^，,。\s]{1,4})[，,]\s*/)
  if(m&&names.has(m[1]))t=t.slice(m[0].length)
  return t.replace(/第[一二三四五六七八九十两\d]+(版|稿|轮)/g,'每一$1')
 }
 const fromEntry=(z,list)=>({id:z.e.ref,title:z.e.title,why:z.why+(z.e.status==='已核实'?'':' · 试用中'),checklist:list(z.e).slice(0,4).map(x=>cap(x,200)),score:z.score})
 // JRN-9: what goes into a dispatch message is the boss's own advice (do/dont); the checklist is the fallback.
 const workList=e=>e.do.length||e.dont.length?e.do.concat(e.dont.map(x=>'别'+x.replace(/^别/,''))):e.checklist
 const reviewList=e=>(e.checklist.length?e.checklist:e.do).concat(e.dont.map(x=>'没有：'+x.replace(/^(别|不要)/,'')))
 const finish=rows=>rows.sort((a,b)=>b.score-a.score).slice(0,LIMIT).map(({score,...x})=>x)
 // forWork(state, {text, project}, day) -> [{id,title,why,checklist}], at most 3.
 function forWork(s,{text='',project=''}={},d=''){
  if(!s?.practice||!String(text).trim())return []
  const lessons=Practice.findLessons(s,{text,project,limit:LIMIT},d).map(z=>fromEntry(z,workList))
  return finish(lessons.concat(returns(s,text,project)))
 }
 function workOf(s,id){
  const t=s.tasks?.find(x=>x.id===id)
  if(t)return {text:[t.title,t.said||'',t.description||''].join(' '),project:t.project,own:t.logs.filter(l=>l.action==='return'&&!l.undone).map(l=>l.body).reverse(),task:t.id}
  const w=s.dispatch?.work?.find(x=>x.id===id)
  if(w)return {text:[w.title,w.said||'',w.body||''].join(' '),project:w.project||'',own:Dispatch.backs(w),task:w.task||''}
  return null
 }
 // forReview(state, workId, day) -> [{id,title,why,checklist}]: what to check before accepting.
 function forReview(s,id,d=''){
  const w=s?.practice&&workOf(s,id)
  if(!w)return []
  const own=w.own.length?[{id:'return:'+(w.task||id),title:'上一轮退回的地方',why:'这件活退回过 '+w.own.length+' 次，看看这次改到了没有',checklist:w.own.slice(-4).map(x=>cap(x,200)),score:9}]:[]
  const lessons=Practice.findLessons(s,{text:w.text,project:w.project,limit:LIMIT},d).map(z=>fromEntry(z,reviewList))
  return finish(own.concat(lessons,returns(s,w.text,w.project,w.task)))
 }
 // match(state, text, {limit, project, day}) -> [{id,ref,title,why,body,kind,score}] for the platform AI prompt.
 // id is the skill family for skill entries (as the older matchers use) and the lesson id otherwise.
 function match(s,text,{limit=LIMIT,project='',day=''}={}){
  if(!s?.practice||!String(text).trim())return []
  return Practice.findLessons(s,{text,project,limit},day).map(z=>({id:z.e.src==='skill'?z.e.family:z.e.id,ref:z.e.ref,title:z.e.title,why:z.why,kind:z.e.kind,score:z.score,
   body:cap([z.e.when,...z.e.do,...z.e.dont.map(x=>'别'+x.replace(/^别/,'')),...z.e.checklist.map(x=>'核对：'+x)].filter(Boolean).join('；'),300)}))
 }
 return {forWork,forReview,match,skillIndex:(s,o)=>skillIndex(s,o)}
})()
// The skill catalogue an assistant reads before it starts (SPEC2 3.4): every skill and lesson in use, one line each —
// id, title, when to use it, when not to. A strong model picks from the whole list better than a word matcher does.
// skillIndex(state, {project?, limit=200}) -> {items:[{ref,title,when,not,kind,project,status}], lines, text, total, more}
export function skillIndex(s,{project='',limit=200}={}){
 const one=v=>String(v??'').replace(/\s+/g,' ').trim()
 const cap=(v,n)=>{const t=one(v);return t.length>n?t.slice(0,n-1)+'…':t}
 const pname=id=>(s?.projects||[]).find(p=>p.id===id)?.name||''
 const n=Math.max(1,Math.min(500,Number(limit)||200))
 const all=(s?.practice?Practice.entries(s):[]).filter(e=>e.status!=='停用'&&e.status!=='待整理'&&(!project||!e.project||e.project===project))
  .sort((a,b)=>Number(b.src==='skill')-Number(a.src==='skill')||Number(b.status==='已核实')-Number(a.status==='已核实')||String(b.on||'').localeCompare(String(a.on||'')))
 const items=all.slice(0,n).map(e=>({ref:e.ref,title:cap(e.title,56),kind:e.kind,status:e.status,project:e.project||'',
  when:cap([one(e.when).replace(/[。；;，,\s]+$/,''),e.tags.length?'说法：'+e.tags.slice(0,6).join('、'):''].filter(Boolean).join('；'),160),
  not:cap((e.src==='skill'?[e.exclude.join('、'),e.dont[0]||'']:e.dont.slice(0,2)).map(x=>one(x).replace(/[。；;，,\s]+$/,'')).filter(Boolean).join('；'),120)}))
 const lines=items.map(x=>x.ref+' | '+x.title+(x.project?'（仅限「'+(pname(x.project)||'原项目')+'」）':'')+(x.status==='已核实'?'':'（试用中）')+' | 用：'+(x.when||'没写')+' | 不用：'+(x.not||'没写'))
 const more=all.length-items.length
 return {items,lines,total:all.length,more,text:(lines.length?['技能目录（编号 | 标题 | 什么时候用 | 什么时候不用）',...lines]:['（还没有技能或经验）']).concat(more>0?['还有 '+more+' 条没列出']:[]).join('\n')}
}
