import test from 'node:test'
import assert from 'node:assert/strict'
import {Owner as O} from '../src/owner.mjs'
import {change,emptyState,demoData,shift,stats} from '../src/domain.mjs'
import {auditState} from '../src/verify.mjs'
const d='2026-12-20',start=()=>demoData(d)
let counter=0
const act=(s,type,rest={},id='tst'+(++counter))=>change(s,{type:'o-'+type,...rest},d,id)
const task=(s,id='t2')=>s.tasks.find(x=>x.id===id)
test('日常首页三条待办来自八条未完成，其他工作可追查，过去七天有四条实际完成',()=>{
 const s=start(),a=O.summary(s,d)
 assert.equal(a.active.length,8);assert.deepEqual(a.focus.map(x=>x.id),['t2','t1','t7']);assert.equal(a.recent.length,4)
 assert.equal(a.routine.length,5);assert.equal(O.summary(s,shift(d,1)).focus.length,4)
 assert.equal(new Set([...a.focus,...a.routine,...a.held].map(x=>x.id)).size,a.active.length)
})
test('只填项目名可开工，不造面积、人员、风格或公司知识',()=>{
 const s=act(emptyState(),'project',{name:'新家'},'p0')
 assert.equal(s.projects.length,1);assert.equal(s.projects[0].size,null)
 assert.equal(s.people.length+s.practice.skills.length+s.tasks.length,0)
 assert.throws(()=>act(s,'project',{name:'新家'}))
 assert.throws(()=>act(s,'entry',{body:'   '}))
})
test('一句话匹配人名、项目和自然日，保留原话并进入员工与项目记录',()=>{
 const s=start(),body='灰鲸明天把光影庭院的餐厅图给我'
 const args=O.infer(s,body,d)
 assert.deepEqual({owner:args.owner,project:args.project,due:args.due,issue:args.issue,title:args.title},{owner:'u1',project:'p0',due:shift(d,1),issue:'',title:'餐厅图'})
 const next=act(s,'entry',{body,owner:args.owner,project:args.project,due:args.due})
 assert.equal(next.tasks[0].description,body);assert.equal(next.tasks[0].state,'待接单')
 assert.equal(stats(next,'u1',d).today.length,1)
 assert.equal(next.changes[0].project,'p0');assert.match(next.changes[0].msg,/消息尚未发送/)
 assert.equal(O.infer(s,'光影庭院下周三提醒我复核',d).due,'2026-12-23')
 assert.equal(O.infer(s,'12月24日复尺',d).due,'2026-12-24')
 assert.equal(O.infer(s,'灰鲸大后天交稿',d).due,shift(d,3))
})
test('重名、多位员工、多个项目、取消和存在歧义的日期不擅自指派',()=>{
 const s=start();s.people.push({...s.people[1],id:'repeat'})
 assert.equal(O.infer(s,'灰鲸明天交稿',d).owner,'')
 for(const body of ['蓝雀和紫兔处理','紫兔明天不用来','橙鹿已经交稿','提醒我找橙鹿'])assert.equal(O.infer(s,body,d).owner,'')
 assert.equal(O.infer(s,'光影庭院和原木公寓的报价',d).project,'')
 assert.equal(O.infer(s,'明天或后天来',d).due,'')
 assert.equal(O.infer(s,'2月30日',d).due,'')
 assert.throws(()=>act(s,'entry',{owner:'u1',body:'新安排'}))
 assert.throws(()=>act(s,'entry',{owner:'u1',project:'p3',body:'新安排'}))
})
test('随手记不会凭空派工，可以一次性转任务且保留原记事',()=>{
 const s=act(start(),'entry',{body:'重新比较两种照明',project:'p0'},'jot1')
 assert.equal(O.summary(s,d).jots.length,1);assert.equal(s.notes[0].id,'jot1')
 const args={owner:'self',body:'重新比较两种照明',jot:'jot1',project:'p0'}
 const t=act(s,'entry',args)
 assert.equal(O.summary(t,d).jots.length,0);assert.equal(t.notes.length,s.notes.length)
 assert.throws(()=>act(t,'entry',args))
})
test('明天再看不改变截止日，新的员工进展立即让它重新出现',()=>{
 const s=start(),later=act(s,'later',{id:'t1'})
 assert.deepEqual(s.tasks,later.tasks)
 assert.equal(O.summary(later,d).held.length,1)
 assert(O.summary(later,shift(d,1)).focus.some(t=>t.id==='t1'))
 const t=act(later,'update',{id:'t1',body:'复验结果仍不符合',blocked:true})
 assert.equal(O.summary(t,d).held.length,0);assert(O.summary(t,d).focus.some(t=>t.id==='t1'))
})
test('一键通过后完成数和员工历史同步，撤回恢复交付和凭据，拒绝重复或过期撤回',()=>{
 const original=start(),s=act(original,'approve',{id:'t2'},'accept')
 assert.equal(stats(s,'u1',d).done.length,5);assert.equal(O.summary(s,d).recent.length,5)
 assert.throws(()=>act(s,'approve',{id:'t2'}));assert.throws(()=>act(original,'approve',{id:'t1'}))
 const r=act(s,'undo',{id:'t2',key:'accept'})
 assert.equal(task(r).state,'待验收');assert.equal(task(r).evidence,task(original).evidence)
 assert.equal(task(r).proof,task(original).proof);assert.equal(stats(r,'u1',d).done.length,4)
 assert.throws(()=>act(r,'undo',{id:'t2',key:'accept'}))
 const edit=act(r,'return',{id:'t2',body:'补图'},'old')
 const newer=act(edit,'result',{id:'t2',body:'已补图'})
 assert.throws(()=>act(newer,'undo',{id:'t2',key:'old'}))
})
test('交付改稿自动串起退回意见和最终收件，未通过、撤回、错误项目均不计经验',()=>{
 let s=act(start(),'return',{id:'t2',body:'门扇没有画完整'})
 assert.equal(O.lessons(s).length,0)
 s=act(s,'result',{id:'t2',body:'补齐完整轨迹，发回 v04'})
 assert.equal(O.lessons(s).length,0)
 s=act(s,'approve',{id:'t2'},'ok')
 const lesson=O.lessons(s,'p0')[0];assert.equal(lesson.reason,'门扇没有画完整')
 assert.match(lesson.result,/v04/);assert.match(lesson.earlier,/平面图/)
 assert.equal(O.lessons(s,'p2').length,0);assert.equal(s.practice.cases.length,start().practice.cases.length)
 assert.equal(O.lessons(act(s,'undo',{id:'t2',key:'ok'})).length,0)
})
test('只交文件也能归档，默认所内可复用，原件与退回记录可查，凭据丢失会被检测',()=>{
 const file='blob_example'
 const s=act(start(),'result',{id:'t1',file,filename:'复验单.pdf',body:''})
 const t=task(s,'t1'),a=s.assets[0]
 assert.equal(a.id,t.proof);assert.equal(a.rights,'内部复用');assert.equal(a.project,t.project)
 assert.equal(t.state,'待验收')
 assert.throws(()=>auditState(s,new Set()))
 assert.equal(auditState(s,new Set([file])).assets,s.assets.length)
 const after=act(s,'return',{id:'t1',body:'需要日期'})
 assert.equal(task(after,'t1').proof,'');assert.equal(after.assets[0].id,a.id)
 assert.throws(()=>act(after,'result',{id:'t1',body:''}))
})
test('不越过员工验收，不允许别人名下的工作被记成老板本人决定',()=>{
 const s=start();assert.throws(()=>act(s,'decide',{id:'t1',body:'开工'}))
 const next=act(s,'decide',{id:'t7',body:'等技术评估后再确认'})
 assert.equal(task(next,'t7').finished,d)
 assert.equal(task(next,'t7').evidence,'等技术评估后再确认')
})
