import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {OwnerDay} from '../src/owner-day.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {Owner} from '../src/owner.mjs'
import {DailySkills} from '../src/daily-skills.mjs'
import {Practice} from '../src/practice.mjs'
import {demoData,emptyState,change,shift} from '../src/domain.mjs'
import {build} from '../build.mjs'
const d='2026-12-26'
const project=(s,id='p0')=>change(s,{type:'o-project',name:'门店备货'},d,id)
const todo=(s,id='mine',due=d)=>change(s,{type:'o-entry',body:'核对合同',owner:'self',due},d,id)
const tidy=(s,id='mine',date=d)=>change(s,{type:'o-tidy',id},date,'tidy'+s.rev)
test('首次打开是空工作台，无虚构员工或资产，样例数据不会写回',()=>{
 const s=emptyState(),old=JSON.stringify(s),x=OwnerDay.collect(s,d)
 assert.equal(x.empty,true)
 for(const k of ['focus','people','teamRisk','projects','finished','docs','upcoming','doneToday','recently','notes'])assert.deepEqual(x[k],[])
 assert.equal(x.skills.count,0)
 assert.equal(OwnerDay.report(x,'team'),'还没添加员工。')
 assert.equal(JSON.stringify(s),old)
})
test('首页与派工、验收、员工和经验库口径一致，风险优先，不改变原始数据或顺序',()=>{
 const s=demoData(d),before=JSON.stringify(s),x=OwnerDay.collect(s,d)
 assert.deepEqual(x.focus.map(t=>t.section),['blocked','review','decide'])
 assert.deepEqual(x.focus.map(t=>t.ref).sort(),Dispatch.home(s,d).items.map(t=>t.ref).sort())
 assert.equal(x.home.counts.title,x.focus.length)
 assert.equal(x.home.counts.waiting,x.home.owed.length)
 const refs=[...x.focus,...x.home.owed].map(t=>t.ref)
 assert.equal(new Set(refs).size,refs.length)
 assert.deepEqual(x.teamRisk.map(r=>r.person.name),['蓝雀','灰鲸'])
 assert.equal(x.docs.length,13);assert.equal(x.skills.count,DailySkills.overview(s,d).count)
 assert.equal(x.finished.length,3);assert.equal(x.projects.length,3)
 for(const g of x.people){
  const detail=Dispatch.overview(s,g.person.id,d)
  assert.equal(g.recent,detail.recent.length)
  assert.equal(g.active.length,detail.open.length)
  assert.equal(g.assigned,detail.assigned.length)
  assert.equal(g.review,detail.review.length)
  assert.equal(g.risks,new Set([...detail.urgent,...detail.review].map(t=>t.id)).size)
 }
 assert.equal(x.week.reduce((a,b)=>a+b,0),x.recently.length)
 assert.equal(JSON.stringify(s),before)
})
test('老板待办办结与撤回同时影响当日、近七日、简报和原列表，跨天正确',()=>{
 const fresh=todo(emptyState()),done=tidy(fresh)
 const before=OwnerDay.collect(fresh,d),after=OwnerDay.collect(done,d)
 assert.equal(before.focus.length,1);assert.equal(before.notes.length,0)
 assert.equal(after.focus.length,0);assert.equal(after.empty,false)
 assert.equal(after.doneToday.length,1);assert.equal(after.week[6],1)
 assert.equal(after.recently[0].jot,true)
 assert.match(OwnerDay.report(after,'finished'),/核对合同/)
 assert.equal(OwnerDay.collect(done,shift(d,1)).doneToday.length,0)
 assert.equal(OwnerDay.collect(done,shift(d,6)).recently.length,1)
 assert.equal(OwnerDay.collect(done,shift(d,7)).recently.length,0)
 assert.equal(OwnerDay.collect(done,shift(d,-1)).recently.length,0)
 const restored=OwnerDay.collect(tidy(done),d)
 assert.equal(restored.doneToday.length,0);assert.equal(restored.focus.length,1)
})
test('随手记收起、待办转派不算完成，已有工作与派活不会重复统计',()=>{
 let s=project(emptyState())
 s=todo(s)
 s=change(s,{type:'o-entry',body:'核对客户合同',jot:'mine',project:'p0',owner:'self',due:d},d,'next')
 s=change(s,{type:'o-entry',body:'现场随手记'},d,'note')
 assert.equal(OwnerDay.collect(s,d).notes.length,1)
 s=tidy(s,'note')
 const x=OwnerDay.collect(s,d)
 assert.equal(x.notes.length,0);assert.equal(x.doneToday.length,0);assert.equal(x.focus.length,1)
 assert.equal(x.projects[0].active.length,1)
 assert.equal(x.day.todos.length,0)
 const data=demoData(d)
 const t=data.tasks.find(t=>!t.finished&&t.owner==='u1')
 data.dispatch.work.unshift({id:'paired',task:t.id,project:t.project,owner:t.owner,status:'review',events:[],title:t.title,due:d})
 const fx=OwnerDay.collect(data,d)
 assert.equal(fx.ledger.filter(t=>t.title===data.dispatch.work[0].title).length,1)
 assert.equal(fx.people.find(g=>g.person.id==='u1').active.length,1)
 assert.equal(fx.focus.filter(i=>i.id===t.id&&i.work==='paired').length,1)
})
test('员工优先显示真实阻塞，离岗不进入在岗列表；新派、近一月按本地日期计数',()=>{
 const s=demoData(d)
 s.people.find(a=>a.id==='u1').left=d
 s.tasks=s.tasks.filter(t=>t.owner!=='u0')
 const base={owner:'u0',project:'p0',title:'核对',assigned:d,logs:[],state:'已完成',due:d}
 for(const offset of [1,0,-29,-30])s.tasks.push({...base,id:'r'+offset,finished:shift(d,offset)})
 const x=OwnerDay.collect(s,d),member=x.people.find(r=>r.person.id==='u0')
 assert(!x.people.some(r=>r.person.id==='u1'))
 assert.equal(member.recent,2);assert.equal(member.assigned,4);assert.equal(member.active.length,0)
 assert.equal(x.people[0].person.id,'u3')
 assert.equal(x.doneToday.filter(t=>t.owner==='u0').length,1)
})
test('推迟的工作与未来待办不会出现在今天；到期后自动回到首页',()=>{
 const s=change(demoData(d),{type:'o-later',id:'t2'},d,'hold')
 const later=todo(s,'next',shift(d,1)),before=OwnerDay.collect(later,d)
 assert.equal(before.upcoming.length,1);assert.equal(before.home.counts.held,1)
 assert(!before.focus.some(t=>['next','t2'].includes(t.id)))
 const after=OwnerDay.collect(later,shift(d,1))
 assert.equal(after.upcoming.length,0)
 assert(after.focus.some(t=>t.id==='next'));assert(after.focus.some(t=>t.id==='t2'))
})
test('资料、经验、已交付分别按实际记录统计，最近资料排序不改写原数据',()=>{
 const s=demoData(d)
 s.assets.push({...s.assets[0],id:'todayTest',title:'门店手册',created:d,rights:'禁止复用'})
 const x=OwnerDay.collect(s,d)
 assert.equal(x.docs[0].title,'门店手册')
 assert.equal(x.skills.count,Practice.entries(s).filter(t=>!['停用','待整理'].includes(t.status)).length)
 assert.equal(x.docs.length,s.assets.length)
 assert.equal(x.docs[0].rights,'禁止复用')
 assert.match(OwnerDay.report(x,'assets'),/门店手册/)
 assert.equal(s.assets.at(-1).id,'todayTest')
})
test('独立示例只含演示数据，交付页内联同一侧栏实现，保持脚本与网络策略',()=>{
 const showcase=build(false,fileURLToPath(new URL('../../演示配图',import.meta.url)),{ownerPreview:true})
 assert.match(showcase,/studio-day-preview" content="sample"/)
 assert.match(showcase,/connect-src 'none'/)
 assert.doesNotMatch(showcase,/function makeSidePanel\(/)
 const html=build(true)
 assert.match(html,/function makeSidePanel\(dockHost,glyphs\)/)
 assert.match(html,/\.attachShadow\(/)
 assert.match(html,/script-src 'sha256-/)
 const policy=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1]
 assert.ok(policy);assert.doesNotMatch(policy,/script-src [^;]+unsafe-inline/)
 assert.doesNotMatch(html,/<iframe|<script[^>]+src=/)
 assert.doesNotMatch(html,/PRIVATE KEY-----/)
 assert.equal(readFileSync(new URL('../index.html',import.meta.url),'utf8'),html)
})

function render(state,staff='员工'){
 const src=readFileSync(new URL('../src/owner-day.js',import.meta.url),'utf8')
 const h=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
 const ctx={globalThis:{deskPrefs:{staff,project:'项目',library:'资料库'}},brand:{name:'样例组'},d,s:state,space:'private',view:0,project:'',showcase:false,D:Dispatch,Practice,Owner,OwnerDay,shift,SideDesk:{visible:()=>false},deskUI:()=>true,
  b:(label,act)=>'<button data-act="'+h(act)+'">'+h(label)+'</button>',ib:()=>'',ic:()=>'',h,logo:'',firmMark:()=>'',memberPhoto:()=>'',fmt:v=>v,wday:()=>'周六',justDoneStrip:()=>'',quietProjects:()=>[],undoList:()=>[],slOpenAct:e=>'slDetail:'+e.id}
 const view=new Function(...Object.keys(ctx),src+';return DayView')(...Object.values(ctx))
 return view.mast()+view.page()
}
test('管理视角不随工种变化。员工导航和员工状态固定，员工名与资料标题只按文字显示',()=>{
 const s=demoData(d)
 s.people[3].name='<员工>'
 s.assets[0].title='<img src=x>'
 s.assets[0].created=d
 const html=render(s,'师傅')
 assert.match(html,/>员工<\/span>/)
 assert.match(html,/<h2>员工状态/)
 assert.doesNotMatch(html,/师傅状态|>师傅<|<img src=x>|<员工>/)
 assert.match(html,/&lt;员工&gt;/)
 assert.match(html,/&lt;img src=x&gt;/)
 assert.match(html,/data-act="day:person:u3"/)
 assert.match(html,/data-act="day:help"/)
 assert.doesNotMatch(html,/<textarea|给工作台发消息|最近对话/)
})
test('空白公司也有老板首页，示例是可选入口，无派工或验收不提示假任务',()=>{
 const s=emptyState(),html=render(s,'顾问')
 assert.match(html,/查看示例/)
 assert.match(html,/还没添加员工/)
 assert.match(html,/添加员工/)
 assert.match(html,/记一条经验/)
 assert.doesNotMatch(html,/顾问状态|需跟进 0|有 0 条提议|打开对话|青禾设计/)
 const x=OwnerDay.collect(todo(s),d)
 assert.equal(x.empty,false)
})
