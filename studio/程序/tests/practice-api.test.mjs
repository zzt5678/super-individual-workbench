// All models are in-memory fixtures. Local HTTP is only used for the temporary studio itself.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {app} from '../src/server.mjs'
import {service,modelInfo} from '../src/practice-api.mjs'
import {Practice as P} from '../src/practice.mjs'
import {Quotes as Q} from '../src/quotes.mjs'
import {shift,instructions} from '../src/domain.mjs'
import {fresh,day,step,job,record,verify,feedback,draft,create,allow,companyEvidence,exam,grade} from './practice-fixtures.mjs'
// Temporary folders hold whole databases: removed when this file is done (DAT-11).
const keptDirs=[],keepDir=d=>{keptDirs.push(d);return d}
after(()=>{for(const d of keptDirs)rmSync(d,{recursive:true,force:true})})
const fixture={id:'A',url:'http://127.0.0.1:1/never-used',protocol:'chat',model:'stub-only',revision:'test-v1'}
const models=[fixture,{...fixture,id:'B',revision:'test-v2'},{...fixture,id:'C',revision:''}]
const key=modelInfo(fixture).key
const optIn={approved:true,model:'A',modelKey:key,hour:21}
const authorizeBatch=()=>{
 let state=companyEvidence()
 for(const x of state.practice.cases.filter(x=>['e0','e1'].includes(x.id))){x.allowAI=true;x.scheduledFor=key;x.batch='同类冲突'}
 return state
}
function isolated(t,state,transport,review=null){
 const db=new DatabaseSync(':memory:')
 db.exec('CREATE TABLE snapshots(space TEXT PRIMARY KEY,rev INTEGER,data TEXT)')
 db.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('private',state.rev,JSON.stringify(state))
 const get=scope=>{
  assert.equal(scope,'private')
  return JSON.parse(db.prepare('SELECT data FROM snapshots WHERE space=?').get(scope).data)
 }
 t.after(()=>db.close())
 return {...service({db,get,models,review,transport}),read:()=>get('private')}
}
test('修订号、模型名、协议、端点变化均需重验，模型密钥不包含在指纹元数据',()=>{
 for(const option of [{revision:'2'},{model:'stub2'},{protocol:'ollama'},{url:fixture.url+'2'}])
  assert.notEqual(key,modelInfo({...fixture,...option}).key)
 assert(!JSON.stringify(modelInfo({...fixture,keyEnv:'fakeenv'})).includes('fakeenv'))
})
test('模拟定期复盘，未启用、未授权、未到时和无材料都不调用',async t=>{
 let n=0
 for(const [config,state,hour]of [[null,authorizeBatch(),22],[{...optIn,approved:false},authorizeBatch(),23],[{...optIn,modelKey:'removed'},authorizeBatch(),23],[optIn,authorizeBatch(),20],[optIn,fresh(),22]]){
  const engine=isolated(t,state,async()=>{n++;return '{}'},config)
  assert.equal(await engine.due(day,hour),false)
 }
 assert.equal(n,0)
})
test('定期检查一天一组、同材料不重复，模型只能提出候选且不改动父版本',async t=>{
 let n=0
 const s=authorizeBatch(),snapshot=structuredClone(s.practice.skills)
 const e=isolated(t,s,async(m,p)=>{
  n++;assert.equal(m.id,'A');assert.match(p,/E2/);assert.doesNotMatch(p,/青松鼠|case-a|P-Secret/)
  return JSON.stringify({...draft,reason:'E1 E2',status:'试用',publish:true})
 },optIn)
 assert.equal(await e.due(day,21),true)
 assert.equal(await e.due(day,23),false)
 assert.equal(await e.due(shift(day,1),21),false)
 const next=e.read()
 assert.equal(n,1)
 assert.deepEqual(next.practice.skills.slice(1),snapshot)
 assert.equal(next.practice.skills[0].versions[0].status,'候选')
 assert.equal(next.practice.reviews[0].mode,'定期')
 assert.equal(next.practice.cases.filter(x=>x.processed).length,2)
})
test('定期异常不会连续重试或改写技能。次日可给出不修改的建议',async t=>{
 let n=0
 const s=authorizeBatch()
 const e=isolated(t,s,async()=>++n===1?'bad':'{"skip":"证据不足，保留原版"}',optIn)
 await assert.rejects(e.due(day,21),/JSON/)
 const after=e.read()
 assert.deepEqual(after.practice.skills,s.practice.skills);assert.deepEqual(after.practice.cases,s.practice.cases)
 assert.equal(after.practice.lastCheck,day)
 assert.equal(await e.due(day,22),false)
 assert.equal(await e.due(shift(day,1),21),true)
 assert.match(e.read().practice.reviews[0].msg,/暂不改动/);assert.equal(n,2)
})
test('相同空间只允许一个请求在处理，多次点击不重复调用',async t=>{
 let done,count=0
 const s=authorizeBatch(),e=isolated(t,s,async()=>{count++;return await new Promise(ok=>{done=ok})})
 const payload={provider:'A',confirm:true,rev:s.rev,preview:P.digestPlan(s).prompt}
 const first=e.work('private','digest',payload)
 await assert.rejects(e.work('private','digest',payload),/正在运行/)
 done('{"skip":"不足"}')
 await first
 await assert.rejects(e.work('private','digest',payload),/已更新/)
 assert.equal(count,1)
})
test('手动复盘仅处理获准的反馈，保留原运行和同一技能旧版本，允许拒绝套用和只存项目',async t=>{
 let state=step(fresh(),job,'job')
 state=step(state,{type:'outline',job:'job'},'run')
 state=step(state,{...feedback,job:'job',run:'run'},'e')
 const restricted=step(state,{...verify,record:'e',allowAI:true,share:false})
 assert.equal(P.digestPlan(restricted).project,'p0');assert.equal(P.digestPlan(restricted).parent,'')
 state=step(state,{...verify,record:'e',allowAI:true})
 const plan=P.digestPlan(state),original=P.read(state,'dining').versions[0]
 const e=isolated(t,state,async()=>JSON.stringify({...draft,tool:'任意',status:'启用',reason:'E1 改为单独标注'}))
 await e.work('private','digest',{rev:state.rev,confirm:true,provider:'A',preview:plan.prompt})
 const out=e.read(),f=P.read(out,'dining')
 assert.deepEqual(f.versions[1],original);assert.equal(f.versions[0].tool,original.tool)
 assert.equal(f.versions[0].parent,original.id);assert.equal(f.versions[0].status,'候选')
 assert.deepEqual(out.jobs,state.jobs)
})
test('临时工作站全程，预览一致、请求留痕、对照生成、人工授权、换模型与文件隔离',async t=>{
 const folder=keepDir(mkdtempSync(join(tmpdir(),'studio-skill-fixture-'))),secret=randomBytes(32).toString('hex'),requests=[]
 let fail=false
 const transport=async(m,prompt)=>{
  requests.push({id:m.id,prompt})
  if(fail)throw Error('synthetic failure')
  if(prompt.startsWith('你只定位'))return '{"problem":1,"fix":2,"result":0,"edge":0}'
  return '合成答复 · '+requests.length
 }
 const start=async()=>{
  const server=app({folder,key:secret,models,transport})
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  return server
 }
 let server=await start()
 const stop=()=>new Promise(ok=>server.close(ok))
 t.after(stop)
 let s
 async function call(path,data,expected=200,space='demo'){
  const url='http://127.0.0.1:'+server.address().port+'/api/v1/'+path
  const r=await fetch(url,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+secret,'X-Studio-Space':space},...(data?{body:JSON.stringify({rev:s.rev,...data})}:{})})
  const result=await r.json()
  assert.equal(r.status,expected,result.error||'status')
  if(space==='demo'&&expected===200&&result.state)s=result.state
  return result
 }
 const cmd=(command,expected)=>call('change',{command},expected)
 const boot=await call('state')
 assert.equal(boot.models[0].key,key);assert.equal(boot.review,null)
 await t.test('原文摘录只返回选中的原句，不保存原文或自动批准',async()=>{
  const text='椅背挡住柜门\n改用推拉门\n不相关内容'
  const c={text,preview:Q.prompt(text),provider:'A',confirm:true}
  await call('extract',{...c,confirm:false},400)
  await call('extract',{...c,preview:'different'},400);assert.equal(requests.length,0)
  const out=await call('extract',c)
  assert.equal(out.picked.problem.text,'椅背挡住柜门');assert(!JSON.stringify(out).includes('不相关内容'))
  assert.deepEqual((await call('state')).state,boot.state)
 })
 await t.test('指定技能不能绕过带回执的接口，发送前核对预览和确认；失败不改原任务',async()=>{
  await cmd(job)
  const j=s.jobs[0],before=requests.length,c={confirm:true,job:j.id,provider:'A',preview:instructions(j.packet)}
  await call('draft',c,400)
  await call('run',{...c,confirm:false},400)
  await call('run',{...c,preview:'数据不一致'},400)
  assert.equal(requests.length,before)
  fail=true;await call('run',c,400);fail=false
  assert.equal((await call('state')).state.jobs[0].runs,undefined)
  await call('run',c)
  const r=s.jobs[0].runs[0]
  assert.equal(r.model,key);assert.equal(r.kind,'provider')
  assert.equal(requests.at(-1).prompt,r.prompt);assert.equal(r.skill,'dining_1')
  assert.match(r.prompt,/580 mm/);assert.doesNotMatch(r.prompt,/复尺单|青松鼠/)
  assert.deepEqual(P.impact(s,r.skill),{receipts:1,reviewed:0,used:0,outcome:0,none:0,flagged:0})
  for(const rating of ['有效','无增益']){
   await cmd({...feedback,job:j.id,run:r.id,rating})
   await cmd({...verify,record:s.practice.cases[0].id,share:false})
  }
  assert.deepEqual(P.impact(s,r.skill),{receipts:1,reviewed:1,used:1,outcome:1,none:1,flagged:1})
  assert.equal(P.impact(s,r.skill,modelInfo(models[1]).key).receipts,0)
 })
 await t.test('两项目提炼，留出三题分别与无技能和纯工具比较，评分后方可按修订号启用',async()=>{
  const refs=[]
  for(let i=0;i<2;i++){
   await cmd({...record,project:'p'+(i+3),locator:'train'+i,problem:'不同旧案'+i})
   const id=s.practice.cases[0].id
   refs.push(id);await cmd({...verify,record:id})
  }
  await cmd({...create,refs})
  const f=s.practice.skills[0],family=f.id,version=f.versions[0].id
  await cmd({...allow,version,family})
  const release={type:'sk-deploy',model:key,family,version,confirm:true}
  await cmd(release,400)
  for(let i=0;i<3;i++){
   const c={...exam(i),family,version,confirm:true,provider:'A'}
   const plan=P.planExam(s,c,key),before=requests.length
   await call('exam',{...c,preview:[]},400)
   await call('exam',{...c,preview:plan.prompts})
   assert.equal(requests.length-before,3)
   for(const r of requests.slice(before))assert(!r.prompt.includes(c.criteria)&&!r.prompt.includes(c.locator))
   const e=s.practice.exams[0]
   assert.deepEqual(e.arms.map(x=>x.role).sort(),['候选','无技能','仅工具'].sort())
   await cmd(grade(e))
   if(i===0)await cmd(grade(e),400)
  }
  const noRevision=await cmd({...release,model:modelInfo(models[2]).key},400)
  assert.match(noRevision.error,/修订号/)
  await cmd(release)
  await cmd({...job,skill:'auto',targetModel:key})
  const j=s.jobs[0],c={provider:'A',job:j.id,preview:instructions(j.packet),confirm:true}
  assert.equal(j.packet.skill.mode,'auto');assert.equal(j.packet.skill.version,version)
  const before=requests.length
  await call('run',{...c,provider:'B'},400)
  assert.equal(requests.length,before)
  await call('run',c)
  assert.equal(s.jobs[0].runs[0].skill,version)
  await cmd({...job,skill:'auto',targetModel:modelInfo(models[1]).key})
  assert.equal(s.jobs[0].packet.skill.strict,false)
  await cmd({type:'sk-disable',model:key,family})
  await call('run',c,400)
 })
 await t.test('重启后任务、证据、对照、版本和撤销记录保留，个人空间没有演示数据',async()=>{
  const before=s;await stop();server=await start()
  assert.deepEqual((await call('state')).state,before)
  const privateData=await call('state',null,200,'private')
  assert.equal(privateData.state.practice.skills.length,0)
  assert.equal(privateData.state.jobs.length,0)
 })
})
test('已授权手动的材料不进定期复盘，只有单独授权且目标一致时才处理；撤回同时取消两者',async t=>{
 let state=step(companyEvidence(),{type:'sk-consent',record:'e0',allowAI:true})
 const manual=isolated(t,state,async()=>{throw Error('cannot be called')},optIn)
 assert(P.digestPlan(state));assert.equal(await manual.due(day,22),false)
 state=step(state,{type:'sk-consent',record:'e0',allowAI:true,scheduledFor:key})
 assert.equal(P.digestPlan(state,0,key).refs[0],'e0')
 assert.equal(P.digestPlan(state,0,'M-new'),null)
 state=step(state,{type:'sk-consent',record:'e0',allowAI:false})
 assert.equal(P.digestPlan(state,0,key),null);assert.equal(P.digestPlan(state),null)
})

test('后台复盘采用工作站本地日期与小时，跨年也只运行一次',async t=>{
 const old=process.env.TZ
 t.after(()=>{if(old===undefined)delete process.env.TZ;else process.env.TZ=old})
 process.env.TZ='Pacific/Kiritimati'
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-31T10:59:00Z')})
 let calls=0
 const engine=isolated(t,authorizeBatch(),async()=>{calls++;return JSON.stringify({...draft,reason:'E1 E2'})},{...optIn,hour:1})
 assert.equal(await engine.due(),false)
 t.mock.timers.setTime(Date.parse('2026-12-31T11:00:00Z'))
 assert.equal(await engine.due(),true)
 assert.equal(engine.read().practice.lastCheck,'2027-01-01')
 assert.equal(await engine.due(),false)
 assert.equal(calls,1)
})
