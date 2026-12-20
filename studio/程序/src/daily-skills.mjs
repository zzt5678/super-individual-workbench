// A read-only view of project activity. The screen never invokes a model or changes a release.
import {Practice} from './practice.mjs'
export const DailySkills=(()=>{
 const recent=(when,d,days)=>!!when&&when<=d&&Date.parse(d+'T00:00:00Z')-Date.parse(when+'T00:00:00Z')<days*86400000
 function descriptor(f,modelKeys,d,project){
  const latest=f.versions[0]
  const enabled=f.versions.filter(v=>v.status==='试用'&&!f.paused&&f.deploy.some(use=>modelKeys.has(use.model)&&Practice.serving(f,v,use.model,d)))
  const trial=f.versions.find(v=>v.status==='试用')
  const v=enabled[0]||trial||latest
  const state=f.paused?'已暂停':project?.closed?'已归档':enabled.length?'可自动匹配':trial?'可试用':latest.status==='候选'?'待验证':'已停用'
  return {f,v,latest,enabled,state,canUse:state==='可自动匹配'||state==='可试用',scope:f.project?project?.name||'原项目':'公司通用',activity:[],feedback:[]}
 }
 const runKind=(j,r)=>{
  const x=j.packet?.skill
  if(!x?.version||r.skill!==x.version||!r.id||!r.on||!r.answer||!['provider','local','manual'].includes(r.kind))return ''
  if(!['auto','pilot','tool'].includes(x.mode))return ''
  if(x.mode==='tool')return 'tool'
  return r.kind
 }
 function usage(fb){
  const accepted=fb.filter(x=>x.approved&&!x.dismissed)
  const used=accepted.some(x=>['按方法执行','部分采用'].includes(x.adherence))
  const contested=accepted.some(x=>x.rating==='有害')||accepted.some(x=>x.rating==='有效')&&accepted.some(x=>['无增益','未采用'].includes(x.rating))
  return {verified:!!accepted.length,used:used&&!contested,contested}
 }
 function snapshot(s,d,models=[]){
  const modelKeys=new Set(models.map(m=>m.key))
  const projects=new Map(s.projects.map(a=>[a.id,a]))
  const items=s.practice.skills.filter(f=>f.versions?.length).map(f=>descriptor(f,modelKeys,d,projects.get(f.project)))
  const byFamily=new Map(items.map(item=>[item.f.id,item])),byRun=new Map()
  const order=new Map((s.changes||[]).map((a,i)=>[a.id,i]))
  const notes=new Map((s.notes||[]).filter(n=>n.job&&n.created<=d).map(n=>[n.job,n]))
  for(const c of s.practice.cases){
   if(!c.run||!c.skill||c.dismissed||c.on>d)continue
   if(!byRun.has(c.run))byRun.set(c.run,[])
   byRun.get(c.run).push(c)
  }
  const activity=[],seen=new Set()
  for(const j of s.jobs){
   const skill=j.packet?.skill,item=byFamily.get(skill?.family)
   if(!item||!item.f.versions.some(v=>v.id===skill.version)||!projects.has(j.project)||item.f.project&&item.f.project!==j.project)continue
   for(const run of j.runs||[]){
    const kind=runKind(j,run)
    if(!kind||run.on>d||seen.has(run.id))continue
    seen.add(run.id)
    const feedback=(byRun.get(run.id)||[]).filter(c=>c.job===j.id&&c.version===skill.version&&c.skill===skill.family)
    const adoption=j.status==='已采纳'&&j.runs[0].id===run.id?notes.get(j.id):null
    const entry={j,run,kind,skill,project:projects.get(j.project),adoption,feedback,...usage(feedback)}
    activity.push(entry)
   }
  }
  const rank=id=>order.get(id)??Number.MAX_SAFE_INTEGER
  activity.sort((a,b)=>b.run.on.localeCompare(a.run.on)||rank(a.run.id)-rank(b.run.id))
  for(const entry of activity){
   const item=byFamily.get(entry.skill.family)
   item.activity.push(entry)
   if(entry.kind!=='tool')item.feedback.push(...entry.feedback)
  }
  const today=activity.filter(x=>x.run.on===d)
  const count=kind=>today.filter(x=>x.kind===kind).length
  const last30=activity.filter(x=>recent(x.run.on,d,30)),month=last30.filter(x=>x.kind==='provider')
  const ready=items.filter(i=>i.canUse)
  const highlight=activity.find(x=>x.kind!=='tool'&&recent(x.run.on,d,7))
  const favorite=ready.find(x=>x.enabled.length)||ready.find(x=>Practice.fields[x.v.tool])||ready[0]||items[0]
  return {items,byFamily,activity,ready,highlight,favorite,modelCount:modelKeys.size,
   deployed:ready.filter(x=>x.enabled.length).length,today:{model:count('provider'),local:count('local'),manual:count('manual'),tool:count('tool')},
   month:{model:month.length,local:last30.filter(x=>x.kind==='local').length,manual:last30.filter(x=>x.kind==='manual').length,tool:last30.filter(x=>x.kind==='tool').length,projects:new Set(month.map(x=>x.j.project)).size,adopted:month.filter(x=>x.adoption).length,used:month.filter(x=>x.used).length,flagged:month.filter(x=>x.contested).length}}
 }
 return {snapshot,recent,runKind,usage}
})()
