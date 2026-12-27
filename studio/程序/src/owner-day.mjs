// One read of the workspace. No prompt, provider, file IO or independent task store.
// For the dashboard, "needs me" and "not back" must have exactly the same members as get_today.
import {Owner} from './owner.mjs'
import {Dispatch} from './dispatch.mjs'
import {DailySkills} from './daily-skills.mjs'
export const OwnerDay=(()=>{
 const cmp=(a,b)=>a===b?0:a<b?-1:1
 const deadline=t=>t.due||'9999-12-31'
 const order=(a,b)=>cmp(deadline(a),deadline(b))
 const stage=t=>t.state==='受阻'?0:t.state==='待验收'?1:2
 const urgent=(t,d)=>t.state==='受阻'||!!t.due&&t.due<d
 const workOrder=d=>(a,b)=>Number(urgent(b,d))-Number(urgent(a,d))||stage(a)-stage(b)||order(a,b)
 const recency=t=>[t.assigned,t.finished,t.logs?.[0]?.on].filter(Boolean).sort().at(-1)||''
 function group(){
  return {active:[],done:0,recent:0,assigned:0,today:0,block:0,late:0,review:0,unsent:0,risks:0,updated:''}
 }
 function tally(g,t,d,since){
  if(t.assigned===d)g.assigned++
  const when=recency(t)
  if(when>g.updated)g.updated=when
  if(t.finished){
   g.done++
   if(t.finished<=d&&t.finished>=since)g.recent++
   return
  }
  g.active.push(t)
  if(t.due===d)g.today++
  if(t.state==='受阻')g.block++
  if(t.state==='待验收')g.review++
  if(t.due&&t.due<d)g.late++
  if(t.state==='待接单'&&!t.sent&&t.owner!=='self'&&!t.wait)g.unsent++
  if(urgent(t,d)||t.state==='待验收')g.risks++
 }
 const rank=g=>g.block?0:g.late?1:g.review?2:g.today?3:g.unsent?4:g.active.length?5:6
 function priority(a,b){
  return rank(a)-rank(b)||b.risks-a.risks||b.today-a.today||b.active.length-a.active.length||cmp(b.updated,a.updated)
 }
 const iso=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10)
 function collect(s,d,home=Dispatch.home(s,d)){
  const day=Owner.summary(s,d),ledger=Dispatch.ledger(s).tasks
  const people=s.people.filter(a=>!a.left).map(person=>({...group(),person}))
  const projects=s.projects.filter(a=>!a.closed).map(project=>({...group(),project}))
  const finished=s.projects.filter(a=>a.closed).sort((a,b)=>cmp(String(b.closed),String(a.closed)))
  const byPerson=new Map(people.map(row=>[row.person.id,row]))
  const byProject=new Map(projects.map(row=>[row.project.id,row]))
  const since=iso(d,-29),from=iso(d,-6),week=Array(7).fill(0)
  const recently=[],doneToday=[]
  // Turning a jot into an assignment closes its source. That is a transfer, not a completion.
  const resolved=(Owner.memo(s).jots||[]).filter(t=>t.todo&&t.closed&&!t.link)
    .map(t=>({id:t.id,title:t.title||t.body,body:t.body,owner:'self',finished:t.closed,jot:true}))
  function completed(t){
   if(t.finished&&t.finished<=d&&t.finished>=from){
    const offset=Math.round((Date.parse(t.finished)-Date.parse(from))/864e5)
    if(offset>=0&&offset<7){week[offset]++;recently.push(t)}
    if(t.finished===d)doneToday.push(t)
   }
  }
  for(const t of ledger){
   if(byPerson.has(t.owner))tally(byPerson.get(t.owner),t,d,since)
   if(byProject.has(t.project))tally(byProject.get(t.project),t,d,since)
   completed(t)
  }
  for(const t of resolved)completed(t)
  recently.sort((a,b)=>cmp(b.finished,a.finished))
  for(const row of [...projects,...people])row.active.sort(workOrder(d))
  people.sort(priority);projects.sort(priority)
  const focus=['blocked','review','decide'].flatMap(k=>[...home.sections[k]].sort(order))
  const all=DailySkills.overview(s,d)
  // What an industry pack brought along is not yet anything of this firm's own.
  const own=(s.practice?.lessons||[]).some(x=>x.source?.kind!=='pack')||!!s.practice?.skills?.length||!!s.company?.entries?.length||!!s.company?.events?.length
  const docs=s.assets.slice().sort((a,b)=>cmp(String(b.created||''),String(a.created||'')))
  const upcoming=day.todos.filter(t=>t.due&&t.due>d).sort(order)
  const teamRisk=people.filter(row=>row.risks>0)
  return {
   home,focus,day,upcoming,people,teamRisk,projects,finished,docs,skills:all,
   week,recently,doneToday,resolved,ledger,notes:day.jots.filter(j=>!j.todo),
   empty:!ledger.length&&!Owner.memo(s).jots.length&&!people.length&&!s.projects.length&&!docs.length&&!own&&!home.counts.inbox&&!home.counts.avail
  }
 }
 function report(x,what){
  if(what==='today'){
   const c=x.home.counts
   return ['待我处理 '+c.title+' 件，等交回 '+c.waiting+' 件。',...x.focus.slice(0,20).map(t=>({review:'待验收',decide:'我来办',blocked:'需跟进'})[t.section]+' · '+t.title)].join('\n')
  }
  if(what==='team'){
   if(!x.people.length)return '还没添加员工。'
   const lines=[x.people.length+' 人在岗，'+x.teamRisk.length+' 人有受阻、逾期或待验收事项。']
   for(const row of x.people.slice(0,20)){
    const it=row.active[0]
    const msg=it?[row.block?'受阻':row.late?'逾期':row.review?'待验收':row.today?'今天到期':'在办',it.title].join(' · '):''
    lines.push(row.person.name+' · 今日新派 '+row.assigned+'，未完 '+row.active.length+'，近 30 天完成 '+row.recent+(msg?'\n'+msg:''))
   }
   if(x.people.length>20)lines.push('其余人员可在员工页查看。')
   return lines.join('\n\n')
  }
  if(what==='assets'){
   const lines=['资料 '+x.docs.length+' 份，经验 '+x.skills.count+' 条，已交付 '+x.finished.length+' 项。']
   const linesFor=(name,list,key)=>{if(list.length)lines.push(name+' · '+list.slice(0,3).map(a=>a[key]).join('、'))}
   linesFor('近期资料',x.docs,'title');linesFor('经验',x.skills.recent,'title');linesFor('已交付',x.finished,'name')
   return lines.join('\n')
  }
  if(what==='finished')return x.doneToday.length?['今天办完 '+x.doneToday.length+' 件',...x.doneToday.slice(0,30).map(t=>t.title)].join('\n'):'今天还没有办完的记录。'
  throw Error('unknown report')
 }
 return {collect,rank,report}
})()
