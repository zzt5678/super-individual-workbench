import test from 'node:test'
import assert from 'node:assert/strict'
import {change,demoData,shift,stats,undoList,scopeLabels} from '../src/domain.mjs'
import {Owner as O} from '../src/owner.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {auditState} from '../src/verify.mjs'
const d='2026-12-20'
let n=0
const act=(s,c,via)=>change(s,c,d,'u'+(++n)+'x',via)
const last=s=>s.changes[0].id
const order=(s,over={})=>act(s,{type:'d-send',owner:'u0',kind:'feedback',title:'核实取色意见',body:'对照最终两稿',due:shift(d,1),...over})
const first=s=>D.state(s).work[0]
test('验收、退回、作废都进同一套撤回记录，不依赖提示条',()=>{
 let s=act(demoData(d),{type:'o-approve',id:'t2'})
 const key=last(s)
 assert(undoList(s,{task:'t2'}).some(x=>x.id===key&&x.can))
 s=act(s,{type:'o-later',id:'t1'})
 s=act(s,{type:'undo',key})
 assert.equal(s.tasks.find(t=>t.id==='t2').state,'待验收');assert.equal(stats(s,'u1',d).done.length,4)
 assert.throws(()=>act(s,{type:'undo',key}),/撤回过/)
 s=act(s,{type:'o-return',id:'t2',body:'补图'})
 const back=last(s)
 s=act(s,{type:'o-result',id:'t2',body:'已补图'})
 assert.equal(undoList(s).find(x=>x.id===back).can,false)
 assert.throws(()=>act(s,{type:'undo',key:back}),/新进展/)
})
test('撤回带文件的交付不留下孤儿资料；已被引用的资料先要取消引用',()=>{
 let s=demoData(d),assets=s.assets.length
 s=act(s,{type:'o-result',id:'t3',body:'',file:'blob_board',filename:'意向板.png'})
 const key=last(s),asset=s.assets[0].id
 assert.equal(s.assets.length,assets+1);assert.equal(s.assets[0].rights,'内部复用');assert.match(s.changes[0].settled,/资料库/)
 const undone=act(s,{type:'o-undo',id:'t3',key})
 assert.equal(undone.assets.length,assets);assert.deepEqual(undone.changes[0].files,['blob_board'])
 assert.doesNotThrow(()=>auditState(undone,new Set()))
 const linked=act(s,{type:'link',project:'p1',asset})
 assert.throws(()=>act(linked,{type:'undo',key}),/引用/)
})
test('派活单验收、退回、撤回填写页都可以撤回，撤回验收会删掉当时生成的记录',()=>{
 let s=order(demoData(d),{project:'p0'})
 s=act(s,{type:'d-reply',id:first(s).id,code:D.code(first(s)),answers:{result:'客户确认第二稿',next:'已签样'}})
 const notes=s.notes.length
 s=act(s,{type:'d-accept',id:first(s).id})
 assert.equal(first(s).status,'done');assert.equal(s.notes.length,notes+1)
 s=act(s,{type:'undo',key:last(s)})
 assert.equal(first(s).status,'review');assert.equal(s.notes.length,notes)
 s=act(s,{type:'d-back',id:first(s).id,body:'补充签样日期'})
 assert.equal(first(s).round,2)
 s=act(s,{type:'undo',key:last(s)});assert.equal(first(s).round,1);assert.equal(first(s).status,'review')
 let w=order(demoData(d));w=act(w,{type:'d-close',id:first(w).id,reason:'派重了'})
 assert.equal(first(w).reason,'派重了');w=act(w,{type:'undo',key:last(w)});assert.equal(first(w).status,'waiting')
})
test('任务可以作废（理由可选）、在已作废里恢复，统计和首页都不再算它',()=>{
 let s=demoData(d)
 const open=stats(s,'u2',d).open.length
 s=act(s,{type:'o-cancel',id:'t5'})
 assert(!s.tasks.some(t=>t.id==='t5'));assert.equal(O.voided(s)[0].id,'t5');assert.equal(stats(s,'u2',d).open.length,open-1)
 assert(!D.home(s,d).items.some(x=>x.id==='t5'))
 s=act(s,{type:'o-restore',id:'t5'});assert(s.tasks.some(t=>t.id==='t5'));assert.equal(O.voided(s).length,0)
 let x=act(demoData(d),{type:'d-send',kind:'task',task:'t0',title:'确认复尺',body:'确认复尺',due:d})
 x=act(x,{type:'o-cancel',id:'t0',reason:'业主改期'})
 assert.equal(first(x).status,'closed');assert.equal(O.voided(x)[0].voided.reason,'业主改期')
 x=act(x,{type:'undo',key:last(x)});assert(x.tasks.some(t=>t.id==='t0'));assert.equal(first(x).status,'waiting')
})
test('改负责人不用填理由，老板可以记不挂项目的自己的待办',()=>{
 let s=act(demoData(d),{type:'o-assign',id:'t5',owner:'u4'})
 const t=s.tasks.find(t=>t.id==='t5')
 assert.equal(t.owner,'u4');assert.equal(t.state,'待接单');assert.match(t.logs[0].body,/改为紫兔负责/)
 assert.throws(()=>act(s,{type:'o-assign',id:'t5',owner:'u4'}),/没有变/)
 s=act(s,{type:'o-assign',id:'t5',due:shift(d,3)});assert.equal(s.tasks.find(t=>t.id==='t5').due,shift(d,3))
 assert.throws(()=>act(s,{type:'o-assign',id:'t2',owner:'u0'}),/验收/)
 s=act(s,{type:'o-entry',owner:'self',body:'明天给物业打电话',due:shift(d,1)})
 const todo=s.office.jots[0]
 assert(todo.todo);assert.equal(todo.title,'给物业打电话');assert.equal(O.summary(s,d).todos.length,1)
 assert(!D.home(s,d).items.some(x=>x.id===todo.id));assert(D.home(s,shift(d,1)).items.some(x=>x.id===todo.id))
 s=act(s,{type:'o-tidy',id:todo.id});assert.equal(O.summary(s,d).todos.length,0);assert.match(s.changes[0].msg,/办完/)
})
test('派活单区分已发出和已催，生成不等于已发；重新生成后要重新发',()=>{
 let s=order(demoData(d))
 assert.equal(D.inbox(s,d).unsent.length,1);assert.equal(D.home(s,d).counts.unsent,D.home(demoData(d),d).counts.unsent+1,'首页「还没发」把一句话交代的事也算上')
 s=act(s,{type:'d-mark-sent',id:first(s).id,time:'14:02'})
 assert.equal(first(s).sent,d);assert.equal(first(s).sentTime,'14:02');assert.equal(D.inbox(s,d).unsent.length,0)
 s=act(s,{type:'d-nudge',id:first(s).id});s=act(s,{type:'d-nudge',id:first(s).id})
 assert.match(s.changes[0].msg,/今天催过 2 次/)
 assert.throws(()=>act(s,{type:'d-mark-sent',id:first(s).id,time:'25:00'}))
 s=act(s,{type:'d-renew',id:first(s).id});assert.equal(first(s).sent,'')
 let t=act(demoData(d),{type:'o-nudge',id:'t1'})
 assert.equal(t.tasks.find(x=>x.id==='t1').nudges.length,1);assert.equal(t.tasks.find(x=>x.id==='t1').sent,d)
 assert.throws(()=>act(t,{type:'o-nudge',id:'t7'}))
})
test('交付件默认所内可复用，可以改复用范围；有项目引用时不能改成不外发',()=>{
 let s=demoData(d)
 const a=s.assets.find(x=>x.rights==='禁止复用')
 s=act(s,{type:'asset-scope',id:a.id,rights:'内部复用'})
 assert.equal(s.assets.find(x=>x.id===a.id).rights,'内部复用');assert.match(s.changes[0].msg,/公司内可复用/)
 assert.equal(scopeLabels['禁止复用'],'不外发（仅限本项目）')
 s=act(s,{type:'link',project:'p1',asset:a.id})
 assert.throws(()=>act(s,{type:'asset-scope',id:a.id,rights:'禁止复用'}),/引用/)
 assert.doesNotThrow(()=>act(s,{type:'asset-scope',id:a.id,rights:'仅供参考'}))
 assert.throws(()=>act(s,{type:'asset-scope',id:a.id,rights:'内部复用'}),/没有变/)
})
test('验收返工任务时告诉老板留下了经验',()=>{
 let s=act(demoData(d),{type:'o-return',id:'t2',body:'门扇没有画完整'})
 s=act(s,{type:'o-result',id:'t2',body:'补齐轨迹 v04'})
 s=act(s,{type:'o-approve',id:'t2'})
 assert.match(s.changes[0].settled,/上次为什么改/)
 assert.equal(act(demoData(d),{type:'o-approve',id:'t2'}).changes[0].settled,undefined)
})
