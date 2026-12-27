// Checks a v2 database, including optional skill records. This module never opens a provider.
import {DatabaseSync} from 'node:sqlite'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const ok=(p,why)=>{if(!p)throw Error(why)}
const mapById=arr=>{
 ok(Array.isArray(arr),'记录集合缺失')
 const map=new Map(arr.map(o=>[o.id,o]))
 ok(map.size===arr.length&&!map.has(undefined)&&!map.has(''),'缺少标识或记录重复')
 return map
}
export function auditState(s,blobs){
 ok(s?.schema===2&&Number.isInteger(s.rev),'未知数据格式，请勿直接升级')
 const projects=mapById(s.projects),people=mapById(s.people),jobs=mapById(s.jobs),assets=mapById(s.assets)
 const knownOwner=id=>id==='self'||people.has(id)
 const hasFile=id=>!id||!id.startsWith('blob_')||blobs.has(id)
 for(const a of people.values())if(a.avatar)ok(blobs.has(a.avatar),'员工头像文件缺失')
 for(const p of projects.values()){
  ok(knownOwner(p.owner)&&Array.isArray(p.refs)&&p.refs.every(a=>assets.has(a)),'项目负责人或资料引用缺失')
  ok(hasFile(p.cover),'缺少项目封面')
 }
 for(const a of assets.values()){
  ok(projects.has(a.project)&&(!a.prev||assets.has(a.prev)),'资产所属项目或前版缺失')
  ok(hasFile(a.file)&&hasFile(a.preview),'原件或预览附件缺失')
 }
 for(const t of s.tasks){
  ok(projects.has(t.project)&&knownOwner(t.owner),'待办关联缺失')
  if(t.proof)ok(assets.get(t.proof)?.project===t.project,'交付文件引用缺失')
  for(const e of t.logs)if(e.fileId)ok(assets.get(e.fileId)?.project===t.project,'历史交付文件引用缺失')
 }
 const r=s.practice
 ok(!r||r.edition===1,'不支持此技能记录版本')
 const cases=mapById(r?.cases||[]),skills=mapById(r?.skills||[]),exams=mapById(r?.exams||[])
 const version=(id,vid)=>skills.get(id)?.versions.find(x=>x.id===vid)
 let runs=0,versions=0
 for(const j of jobs.values()){
  ok(projects.has(j.project)&&j.packet?.project?.id===j.project,'设计任务项目引用失效')
  ok(j.packet.sources.every(x=>assets.has(x.id)),'任务引用的设计资产缺失')
  const x=j.packet.skill
  ok(!x||version(x.family,x.version),'设计任务引用的技能缺失')
  runs+=(j.runs||[]).length
 }
 for(const c of cases.values()){
  ok(projects.has(c.project)&&knownOwner(c.who),'经验来源缺失')
  if(c.job)ok(jobs.get(c.job)?.runs?.some(a=>a.id===c.run),'原始运行记录缺失')
  if(c.skill)ok(version(c.skill,c.version),'反馈关联版本缺失')
  if(c.artifact)ok(assets.get(c.artifact)?.project===c.project,'结果所附资料缺失')
 }
 for(const f of skills.values()){
  if(f.project)ok(projects.has(f.project),'技能适用项目缺失')
  mapById(f.versions)
  for(const v of f.versions){
   versions++
   if(v.parent)ok(version(f.id,v.parent)?.n<v.n,'缺少有效前版')
   ok(v.refs.length&&v.refs.every(k=>{
    const c=cases.get(k)
    return c?.approved&&(c.share||c.project===f.project)&&v.purpose===c.purpose
   }),'技能的核实依据缺失或范围不符')
  }
  for(const a of f.deploy)ok(version(f.id,a.version)&&a.tests.every(k=>exams.get(k)?.grade&&exams.get(k)?.version===a.version&&exams.get(k)?.model===a.model),'缺少启用依据')
 }
 for(const e of exams.values())ok(version(e.family,e.version)&&(!e.current||version(e.family,e.current))&&projects.has(e.project),'对照题链接缺失')
 for(const a of r?.reviews||[])ok(a.refs.every(id=>cases.has(id)),'复盘来源缺失')
 const orders=mapById(s.dispatch?.work||[])
 if(s.dispatch)ok(s.dispatch.schema===1,'不支持的分派版本')
 const active=new Set()
 for(const x of orders.values()){
  // 等对方 from an outside person (client, supplier): no staff record, the name is kept in wait.who.
  const outside=!x.owner&&typeof x.wait?.who==='string'&&!!x.wait.who.trim()
  ok((people.has(x.owner)||outside)&&(!x.project||projects.has(x.project)),'员工回单关联不完整')
  if(x.asset)ok(assets.get(x.asset)?.project===x.project,'交付成果丢失')
  if(x.caseId)ok(cases.has(x.caseId),'找不到原始反馈')
  if(x.task)ok(s.tasks.some(t=>t.id===x.task&&t.project===x.project),'找不到分派原任务')
  ok(Number.isInteger(x.round)&&x.round>0&&['waiting','blocked','review','done','closed'].includes(x.status),'回单状态异常')
  if(['review','blocked','done'].includes(x.status))ok(x.submission?.answers,'已收件的回单缺少内容')
  for(const r of [x.submission,...x.history.map(v=>v.submission)].filter(Boolean)){
   ok(people.has(r.owner)||outside&&!r.owner,'回单的提交者记录缺失')
   for(const id of [r.file,...(Array.isArray(r.files)?r.files.flatMap(f=>[f?.id,f?.thumb]):[])].filter(Boolean))ok(blobs.has(id),'回单所附文件缺失')
  }
  if(['review','blocked','waiting'].includes(x.status)&&(x.task||x.source)){
   const k=x.task?'t:'+x.task:'s:'+x.source
   ok(!active.has(k),'同一工作被重复分派');active.add(k)
  }
 }
 for(const x of cases.values())if(x.handled)ok(orders.get(x.handled)?.caseId===x.id,'反馈缺少对应回单')
 // Company records (absent in snapshots from before 1.9). An event or an entry may outlive its project or colleague, not its ledger.
 const co=s.company
 if(co){
  ok(co.schema===1,'不支持的公司资料版本')
  ok(co.phases===undefined||Array.isArray(co.phases)&&co.phases.every(x=>typeof x==='string'&&x),'阶段的写法不对')
  const ledgers=mapById(co.ledgers),entries=mapById(co.entries)
  for(const k of ['events','agents','packs'])mapById(co[k])
  for(const l of ledgers.values())ok(Array.isArray(l.fields)&&new Set(l.fields.map(f=>f.key)).size===l.fields.length,'台账的列有重复')
  for(const e of entries.values())ok(ledgers.has(e.ledger)&&e.values&&typeof e.values==='object','台账记录找不到所属台账')
 }
 return {schema:s.schema,skillsEdition:r?.edition||0,orders:orders.size,rev:s.rev,projects:projects.size,people:people.size,assets:assets.size,files:blobs.size,jobs:jobs.size,runs,cases:cases.size,skills:skills.size,versions,exams:exams.size,events:co?.events.length||0,ledgers:co?.ledgers.length||0,entries:co?.entries.length||0}
}
export function auditDatabase(db){
 ok(db.prepare('PRAGMA quick_check').get().quick_check==='ok','数据库一致性检查失败')
 const summary={}
 for(const k of ['demo','private']){
  const row=db.prepare('SELECT rev,data FROM snapshots WHERE space=?').get(k)
  ok(row,'缺少空间')
  const s=JSON.parse(row.data)
  ok(row.rev===s.rev,'修订号不一致')
  const ids=new Set(db.prepare('SELECT id FROM files WHERE space=?').all(k).map(x=>x.id))
  summary[k]=auditState(s,ids)
 }
 return summary
}
// Opens a finished copy read-only and checks it fully: integrity, every state, and that every
// attachment the states reference is inside the copy. Used by snapshot, backups, restore and import.
export function verifyCopy(file){
 const db=new DatabaseSync(file,{readOnly:true})
 try{
  const summary=auditDatabase(db)
  const files=db.prepare('SELECT space,id FROM files').all()
  for(const r of db.prepare('SELECT space,data FROM snapshots ORDER BY space').all()){
   const s=JSON.parse(r.data)
   const refs=[...s.projects.map(p=>p.cover),...s.assets.flatMap(a=>[a.file,a.preview])].filter(f=>f?.startsWith('blob_'))
   ok(refs.every(id=>files.some(v=>v.space===r.space&&v.id===id)),'副本内部附件缺失')
  }
  return {spaces:Object.keys(summary).length,files:files.length,summary}
 }finally{db.close()}
}
export function inspectFolder(folder){
 const db=new DatabaseSync(join(folder,'studio.sqlite'),{readOnly:true})
 try{
  db.exec('BEGIN')
  return auditDatabase(db)
 }finally{db.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2])throw Error('用法 node src/verify.mjs 数据目录')
 try{console.log(JSON.stringify(inspectFolder(resolve(process.argv[2])),null,2))}
 catch(e){console.error(/^[\u4e00-\u9fff]/.test(e.message)?e.message:'无法完整检查数据，请核实目录和版本');process.exitCode=1}
}
