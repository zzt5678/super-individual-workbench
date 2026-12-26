import test from 'node:test'
import assert from 'node:assert/strict'
import {change,demoData,emptyState,fill,inboxCount,inboxGroups,inboxPreview,undoList,promiseTitle} from '../src/domain.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {auditState} from '../src/verify.mjs'
const d='2026-12-20'
let n=0
const act=(s,c,via)=>change(s,c,d,'ib'+(++n),via)
const chat={kind:'chat',name:'设计组群',ref:'file_1#12'}
const item=(kind,payload,over={})=>({source:chat,kind,payload,quote:'原话',speaker:'青松鼠',confidence:0.9,...over})
const add=(s,items,via='聊天导入')=>act(s,{type:'inbox-add',items},via)
test('旧快照没有待确认和长期记忆时自动补默认值，不改业务数据',()=>{
 const old=demoData(d);for(const k of ['inbox','inboxSeen','memory','voided','undo'])delete old[k]
 const before=structuredClone(old)
 const s=act(old,{type:'o-later',id:'t1'})
 for(const k of ['inbox','inboxSeen','memory','voided','undo'])assert(Array.isArray(s[k]),k)
 assert.deepEqual(s.tasks,before.tasks);assert.deepEqual(s.projects,before.projects)
 assert.deepEqual(fill(structuredClone(before)).inbox,[])
 for(const k of ['inbox','memory','voided','undo'])assert.deepEqual(emptyState()[k],[])
})
test('批量放入待确认带去重键，重复导入、清理后再导入都不会重复',()=>{
 let s=demoData(d)
 const items=[item('task',{body:'橙鹿下下周三交书墙小宅软装清单',owner:'橙鹿',project:'书墙小宅',when:'下下周三'}),item('memory',{text:'客户第一次见面不报总价'},{confidence:0.6})]
 s=add(s,items)
 assert.equal(inboxCount(s),2);assert.match(s.changes[0].msg,/2 条待你确认/)
 s=add(s,items);assert.equal(inboxCount(s),2);assert.match(s.changes[0].msg,/重复/)
 s=act(s,{type:'inbox-reject',id:s.inbox[0].id,reason:'不用记'})
 s=act(s,{type:'inbox-clear-decided'});assert.equal(s.inbox.length,1)
 s=add(s,items);assert.equal(s.inbox.length,1)
 assert.throws(()=>add(s,[{...items[0],kind:'unknown'}]))
 assert.throws(()=>add(s,[{...items[0],confidence:2}]))
 assert.equal(add(s,[{...items[0],key:'k1',quote:'x'.repeat(500)}]).inbox[0].quote.length,200)
})
test('确认待办会复用现有命令：派活、项目记录、经验草稿、称呼、长期记忆',()=>{
 let s=add(demoData(d),[
  item('task',{body:'橙鹿下下周三交书墙小宅软装清单',owner:'橙鹿',project:'书墙小宅',when:'下下周三'}),
  item('task',{body:'蓝雀周五前把营业执照年检办了',owner:'蓝雀',when:'周五前'}),
  item('requirement',{project:'p0',body:'客户要求餐桌能坐八个人'}),
  item('lesson',{project:'p1',problem:'木作收口没对缝',fix:'先放样再下单'}),
  item('person',{id:'u3',aliases:['雀哥']}),
  item('memory',{text:'报价单一律发 PDF',tags:['报价']}),
  item('waiting',{who:'门窗供应商',body:'周三前给样品',when:'周三前'})
 ])
 const groups=inboxGroups(s,d)
 assert.equal(groups.length,1);assert.equal(groups[0].label,'聊天记录 · 设计组群');assert.equal(groups[0].items.length,7)
 const byKind=k=>s.inbox.find(x=>x.kind===k&&x.status==='open')
 assert.match(inboxPreview(s,byKind('task'),d).text,/派活/)
 assert.throws(()=>act(s,{type:'inbox-accept',id:byKind('task').id},'平台 AI'),/老板本人/)
 const tasks=s.tasks.length
 s=act(s,{type:'inbox-accept',id:s.inbox.find(x=>x.payload.owner==='橙鹿').id})
 assert.equal(s.tasks.length,tasks+1);assert.equal(s.tasks[0].owner,'u2');assert.equal(s.tasks[0].due,'2026-12-30');assert.equal(s.tasks[0].title,'软装清单')
 s=act(s,{type:'inbox-accept',id:s.inbox.find(x=>x.payload.owner==='蓝雀').id})
 assert.equal(D.state(s).work[0].owner,'u3');assert.equal(D.state(s).work[0].due,'2026-12-25')
 s=act(s,{type:'inbox-accept',id:byKind('requirement').id});assert.equal(s.notes[0].source,'客户要求')
 const lessons=s.practice.lessons.length
 s=act(s,{type:'inbox-accept',id:byKind('lesson').id});assert.equal(s.practice.lessons.length,lessons+1)
 assert.equal(s.practice.lessons[0].said,'木作收口没对缝');assert.deepEqual(s.practice.lessons[0].do,['先放样再下单']);assert.equal(s.practice.lessons[0].status,'试用')
 s=act(s,{type:'inbox-accept',id:byKind('person').id});assert.deepEqual(s.people.find(p=>p.id==='u3').aliases,['雀哥'])
 s=act(s,{type:'inbox-accept',id:byKind('memory').id});assert.equal(s.memory[0].text,'报价单一律发 PDF')
 s=act(s,{type:'inbox-accept',id:byKind('waiting').id})
 const w=D.state(s).work[0];assert.equal(w.wait.who,'门窗供应商');assert.equal(w.owner,'');assert.equal(w.status,'waiting');assert.equal(w.sent,d,'不用老板再发，答应的日子就算发出')
 assert.equal(inboxCount(s),0);assert(s.inbox.every(x=>x.status==='accepted'&&x.result?.type))
 assert.doesNotThrow(()=>auditState(s,new Set(['blob_example'])))
})
test('改一下再确认；失败时整条不生效并说明原因；把握高的一次确认',()=>{
 let s=add(demoData(d),[item('task',{body:'小白明天交图',owner:'小白'}),item('requirement',{body:'客户想要开放厨房'},{confidence:0.95}),item('memory',{text:'周一上午不排现场'},{confidence:0.92})])
 const bad=s.inbox.find(x=>x.kind==='task')
 assert.throws(()=>act(s,{type:'inbox-accept',id:bad.id}),/没能确认.*小白/)
 const ok=act(s,{type:'inbox-accept',id:bad.id,patch:{owner:'u1',project:'p0'}})
 assert.equal(ok.tasks[0].owner,'u1');assert.equal(ok.inbox.find(x=>x.id===bad.id).payload.owner,'u1')
 s=add(s,[item('task',{body:'把光影庭院复尺照片发我',owner:'青松鼠',project:'光影庭院'},{confidence:0.95})])
 const mem=s.memory.length
 s=act(s,{type:'inbox-accept-high'})
 // Proposals that cannot go through yet and long-term memory are left for one-by-one confirmation (AIS-1, JRN-12).
 assert.match(s.changes[0].msg,/已确认 1 条.*3 条要你逐条看过再确认/)
 assert.equal(s.memory.length,mem)
 assert.equal(inboxCount(s),3)
})
test('长期记忆可以增改删，删错了可以撤回',()=>{
 let s=act({...demoData(d),memory:[]},{type:'memory-add',text:'不接 60 平以下的整装',tags:['接单'],weight:2})
 assert.throws(()=>act(s,{type:'memory-add',text:'不接 60 平以下的整装'}))
 assert.throws(()=>act(s,{type:'memory-add',text:'x'},'外部助手'))
 const id=s.memory[0].id
 s=act(s,{type:'memory-edit',id,text:'不接 50 平以下的整装',weight:3})
 assert.equal(s.memory[0].text,'不接 50 平以下的整装');assert.equal(s.memory[0].weight,3)
 s=act(s,{type:'memory-remove',id});assert.equal(s.memory.length,0)
 const key=s.changes[0].id
 assert(undoList(s).find(x=>x.id===key).can)
 s=act(s,{type:'undo',key});assert.equal(s.memory[0].text,'不接 50 平以下的整装')
})
test('确认过的提议可以撤回，撤回后回到待确认',()=>{
 let s=add(demoData(d),[item('requirement',{project:'p0',body:'客户要求留出钢琴位'})])
 s=act(s,{type:'inbox-accept',id:s.inbox[0].id})
 const key=s.changes[0].id,notes=s.notes.length
 s=act(s,{type:'undo',key})
 assert.equal(s.notes.length,notes-1);assert.equal(s.inbox[0].status,'open')
})

test('同事答应的事做成派活标题：去掉称呼、应答和「我明天发你」，剩不下内容就留空',()=>{
 for(const [text,want] of [
  ['老板，书墙小宅的材质意向板我明天下午发你','书墙小宅的材质意向板'],
  ['书墙小宅的报价单我下周一前做好','书墙小宅的报价单'],
  ['好的，我周四上午发你',''],
  ['收到，周五前给你',''],
  ['好的明天上午给你',''],
  ['窗帘样品我下周一带去工地给甲女士看','窗帘样品'],
  ['白总，户型图今晚发你','户型图'],
  ['现场照片我晚点发你','现场照片'],
  ['好的，我下周三前把灯具清单发你','灯具清单'],
  ['我明天把光影庭院的软装方案发给你','光影庭院的软装方案'],
  ['我明天去工地量尺','我明天去工地量尺'],
  ['平面图第二版已经改好了，下午发群里','平面图第二版'],
  ['餐厅效果图做好了，晚点传网盘','餐厅效果图'],
  ['户型图我明天发给你们','户型图'],
  ['岩板样品下周一送到工作室','岩板样品'],
  ['好的，我明天发您','']
 ])assert.equal(promiseTitle(text),want,text)
 const s=act(fill(emptyState()),{type:'staff',name:'紫兔',role:'助理'})
 const next=add(s,[item('waiting',{who:'紫兔',body:'老板，书墙小宅的材质意向板我明天下午发你'})])
 assert.match(inboxPreview(next,next.inbox[0],d).text,/记下等紫兔交：书墙小宅的材质意向板/)
 const cmd=inboxPreview(next,next.inbox[0],d).command
 assert.equal(cmd.type,'d-wait');assert.match(cmd.body,/^你答应的：老板，书墙小宅/)
})

test('往年资料（表格、制度文字）在待确认里按「往年资料」分组，不写成聊天记录',()=>{
 const s=add(fill(emptyState()),[item('memory',{text:'报价单统一发 PDF'},{source:{kind:'chat',name:'往年资料',ref:'cb_1#1',doc:true}}),item('memory',{text:'图纸外发前主案复核'},{source:{kind:'chat',name:'项目清单',ref:'cb_2#1',doc:true}}),item('memory',{text:'吊顶改平顶'},{source:{kind:'chat',name:'设计组群',ref:'cb_3#1'}})])
 const labels=inboxGroups(s,d).map(g=>g.label).sort()
 assert.deepEqual(labels,['往年资料','往年资料 · 项目清单','聊天记录 · 设计组群'].sort())
})

test('确认、放弃、批量确认的记录写明是什么、从哪来，不只写「一条提议」',()=>{
 let s=add(demoData(d),[item('task',{body:'蓝雀周五前把灯具清单发我',owner:'蓝雀',when:'周五前'}),item('memory',{text:'报价单一律发 PDF'}),
  item('requirement',{project:'p0',body:'客户要求餐桌能坐八个人'},{confidence:0.95}),item('requirement',{project:'p1',body:'客户想要开放厨房'},{confidence:0.95}),item('requirement',{project:'p2',body:'客户希望玄关有换鞋凳'},{confidence:0.95})])
 const task=s.inbox.find(x=>x.kind==='task')
 s=act(s,{type:'inbox-accept',id:task.id})
 assert.match(s.changes[0].msg,/^已确认：给蓝雀派活：灯具清单.*周五.*（来自设计组群）$/)
 assert.equal(s.changes[0].about,s.changes[0].msg.replace(/^已确认：/,''))
 s=act(s,{type:'inbox-reject',id:s.inbox.find(x=>x.kind==='memory').id})
 assert.equal(s.changes[0].about,'记住：报价单一律发 PDF（来自设计组群）');assert.equal(s.changes[0].msg,'已放弃：记住：报价单一律发 PDF（来自设计组群）')
 s=act(s,{type:'inbox-accept-high'})
 assert.match(s.changes[0].about,/^3 条：记进「.+」的客户要求：.+（来自设计组群）；记进「.+」的客户要求：.+（来自设计组群） 等$/)
 assert.match(s.changes[0].msg,/^已确认 3 条（.+ 等）/)
})
