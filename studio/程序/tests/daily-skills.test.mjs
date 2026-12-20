// Only synthetic state, a temporary in-memory database and a local model double.
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {DailySkills as Daily} from '../src/daily-skills.mjs'
import {Practice as P} from '../src/practice.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {service,modelInfo} from '../src/practice-api.mjs'
import {emptyState,instructions,shift} from '../src/domain.mjs'
import {fresh,day,step,job,feedback,verify} from './practice-fixtures.mjs'
const summary=(s,models=[],date=day)=>Daily.snapshot(s,date,models)
const fixture={id:'sample',url:'http://127.0.0.1:1/test-only',protocol:'chat',model:'test-transport-only',revision:'sample-v1'}
const meta=modelInfo(fixture)
function engine(t,state,transport=async()=> '模型替身的回复'){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec('CREATE TABLE snapshots(space TEXT PRIMARY KEY,rev INTEGER,data TEXT)')
 db.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('private',state.rev,JSON.stringify(state))
 const get=k=>JSON.parse(db.prepare('SELECT data FROM snapshots WHERE space=?').get(k).data)
 const api=service({db,get,models:[fixture],transport})
 return {read:()=>get('private'),ask:async()=>{
  const s=get('private'),j=s.jobs[0]
  const receipt=await api.work('private','run',{rev:s.rev,job:j.id,provider:fixture.id,confirm:true,preview:instructions(j.packet)},false,day)
  return receipt.state
 }}
}
function ready(){
 const s=fresh()
 s.practice.skills[0].deploy=[{model:meta.key,version:'dining_1',on:day,suspended:false}]
 return s
}
test('首页按工作空间生成。三项虚构技能只有试用资格，真实空库不混入演示、模板或虚构调用',()=>{
 const demo=fresh(),before=structuredClone(demo)
 for(let i=0;i<3;i++){
  const page=summary(demo)
  assert.equal(page.ready.length,3);assert.equal(page.deployed,0)
  assert.equal(page.items.filter(x=>x.f.project).length,1)
  assert.equal(page.activity.length,0);assert.equal(page.highlight,undefined)
 }
 assert.deepEqual(before,demo)
 const empty=summary(P.init(emptyState(),day))
 assert.equal(empty.items.length,0);assert.equal(empty.favorite,undefined)
 assert.equal(empty.activity.length,0)
})
test('有候选更新时保留实际在用的版本。旧型号、授权暂停和过期不会显示可自动匹配',()=>{
 const s=ready(),f=s.practice.skills[0]
 f.versions.unshift({...f.versions[0],n:2,id:'test_v2',title:'候选做法',status:'候选'})
 const view=summary(s,[meta])
 assert.equal(view.deployed,1);assert.equal(view.byFamily.get('dining').v.id,'dining_1')
 assert.equal(summary(s).deployed,0);assert.equal(summary(s,[{...meta,key:'other'}]).deployed,0)
 assert.equal(summary(s,[meta],shift(day,89)).deployed,1);assert.equal(summary(s,[meta],shift(day,90)).deployed,0)
 f.deploy[0].suspended=true;assert.equal(summary(s,[meta]).deployed,0)
 f.paused=true;assert.equal(summary(s,[meta]).byFamily.get('dining').state,'已暂停')
})
test('项目专属技能不能带到别的项目，项目交付后仅供回看',()=>{
 const s=fresh(),c={...job,goal:'复核庭院视线',purpose:'效果图',skill:'garden_1'}
 assert.throws(()=>step(s,{...c,project:'p1'}))
 let next=step(s,c,'garden');next=step(next,{type:'outline',job:'garden'},'garden-result')
 next.projects.find(x=>x.id==='p0').closed=day
 const z=summary(next)
 assert.equal(z.byFamily.get('garden').state,'已归档');assert.equal(z.byFamily.get('garden').canUse,false)
 assert.equal(z.highlight.run.id,'garden-result')
})
test('临时试算和准备任务书都不增加使用记录。修改后的数值随项目快照保存',()=>{
 const s=fresh(),inputs={...job.inputs,gap:'1720'}
 assert.match(P.measures('餐区净距',inputs).line,/余量 50 mm/)
 const next=step(s,{...job,inputs},'j')
 assert.equal(summary(next).activity.length,0)
 const x=summary(step(next,{type:'outline',job:'j'},'check'))
 assert.equal(x.today.model,0);assert.equal(x.today.local,1)
 assert.match(x.highlight.skill.calculation.line,/余量 50 mm/)
})
test('只有收到带技能的模型答复才记为 AI 调用，首页不重复调用、不会代替用户采纳',async t=>{
 let calls=0
 const s=step(ready(),{...job,skill:'auto',targetModel:meta.key},'task')
 const lab=engine(t,s,async(_m,prompt)=>{calls++;assert.match(prompt,/专业技能 · 餐桌落位/);return '演练答复'})
 assert.equal(summary(lab.read(),[meta]).today.model,0);assert.equal(calls,0)
 const next=await lab.ask(),z=summary(next,[meta])
 assert.equal(z.today.model,1);assert.equal(z.month.used,0);assert.equal(z.month.adopted,0)
 assert.equal(z.highlight.run.id,next.jobs[0].runs[0].id)
 assert.equal(z.highlight.skill.mode,'auto');assert.equal(z.deployed,1)
 assert.equal(summary(next,[meta]).activity.length,1);assert.equal(calls,1)
})
test('调用失败、无技能和仅工具三类记录不会夸大 AI 使用量',async t=>{
 const before=step(fresh(),job,'j')
 const bad=engine(t,before,async()=>{throw Error('模拟服务异常')})
 await assert.rejects(bad.ask());assert.equal(summary(bad.read()).today.model,0)
 const regular=await engine(t,step(fresh(),{...job,skill:'none'})).ask()
 assert.equal(summary(regular).activity.length,0)
 const tool=summary(await engine(t,step(fresh(),{...job,skill:'~dining_1'})).ask())
 assert.equal(tool.today.model,0);assert.equal(tool.today.tool,1);assert.equal(tool.highlight,undefined)
})
test('同一天多次运行与手动导回按提交次序展示，项目采纳只属于最新一份结果',async t=>{
 const lab=engine(t,step(fresh(),job,'task'))
 await lab.ask();const next=await lab.ask()
 assert.equal(summary(next).today.model,2)
 assert.equal(summary(next).highlight.run.id,next.jobs[0].runs[0].id)
 const adopted=step(next,{type:'adopt',job:'task',note:'只采用新版',confirm:true})
 const a=summary(adopted)
 assert.equal(a.month.adopted,1);assert.equal(a.month.used,0)
 assert.equal(a.highlight.adoption.body,'只采用新版');assert(!a.activity[1].adoption)
 const manual=step(next,{type:'answer',job:'task',provider:'手动',answer:'另一份结果'},'last')
 const b=summary(step(manual,{type:'adopt',job:'task',note:'采用手动回复',confirm:true}))
 assert.equal(b.today.manual,1);assert.equal(b.today.model,2);assert.equal(b.month.adopted,0)
 assert.equal(b.highlight.run.id,'last');assert.equal(b.highlight.adoption.body,'采用手动回复')
})
test('七日首页、三十天汇总和历史分开。跨月不丢失旧结果，未来记录不计入',async t=>{
 const s=await engine(t,step(fresh(),job)).ask()
 const at=n=>summary(s,[],shift(day,n))
 assert.equal(at(-1).activity.length,0)
 assert.equal(at(1).today.model,0);assert(at(6).highlight);assert(!at(7).highlight)
 assert.equal(at(29).month.model,1);assert.equal(at(30).month.model,0);assert.equal(at(90).activity.length,1)
})
test('归属校验排除缺失和跨项目的异常记录，重复回执只计算一次',async t=>{
 const s=await engine(t,step(fresh(),job,'j')).ask(),runs=s.jobs[0].runs
 runs.unshift({...runs[0]},{...runs[0],id:'other',skill:'wrong'},{...runs[0],id:'missing',answer:''})
 assert.equal(summary(s).today.model,1)
 s.jobs[0].project='unknown';assert.equal(summary(s).activity.length,0)
})
test('一次技能反馈可进入分派队列，收到意见和完成核实分别展示，冲突评价不计作已证实采用',async t=>{
 let s=await engine(t,step(fresh(),job,'j')).ask()
 const run=s.jobs[0].runs[0].id,jobLink={job:'j',run}
 s=step(s,{...feedback,type:'sk-quick',...jobLink},'review-a')
 assert.equal(summary(s).month.used,0)
 assert(D.inbox(s,day).avail.find(x=>x.caseId==='review-a'))
 s=step(s,{...verify,record:'review-a',locator:'合成依据',edge:'不同状态要分开',outcome:'主案复核',verifiedResult:'需改图',checkedFix:'分成两种状态计算'})
 assert.equal(summary(s).month.used,1)
 s=step(s,{...feedback,...jobLink,rating:'无增益',adherence:'未采用'},'review-b')
 s=step(s,{...verify,record:'review-b'})
 const out=summary(s)
 assert.equal(out.month.model,1);assert.equal(out.month.flagged,1);assert.equal(out.month.used,0)
 assert.equal(out.byFamily.get('dining').feedback.length,2)
})
