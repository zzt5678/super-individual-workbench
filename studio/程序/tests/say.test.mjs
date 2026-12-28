// 发给员工的话: the boss sees the words, and the copy button stands beside them.
import test from 'node:test'
import assert from 'node:assert/strict'
import {openPages,readable} from './page-fixture.mjs'
import {change,demoData,shift} from '../src/domain.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {Owner} from '../src/owner.mjs'
const d='2026-12-28'
let n=0
const act=(s,c)=>change(s,c,d,'say'+(++n))
const plain=html=>readable(html).join('\n')
const box=html=>/<textarea id="changeMessage"[^>]*>([\s\S]*?)<\/textarea>/.exec(html)?.[1]??''
function company(){
 let s=demoData(d)
 s=act(s,{type:'task',project:'p0',title:'主卫防水验收单',owner:'u2',description:'请到现场核对主卫、次卫两处防水，拍照并填好验收单。',due:shift(d,1)})
 const task=s.tasks[0].id
 s=act(s,{type:'d-send',kind:'task',owner:'u2',project:'',title:'主卧衣柜的五金清单整理一下',body:'橙鹿 你把主卧衣柜的五金清单整理一下，周五前给我',due:shift(d,4)})
 return {s,task,work:D.state(s).work[0].id}
}
test('点开一件派给员工的活：第一眼就是发给他的整段话，复制按钮在旁边；改过的字、催一下都在同一处',async()=>{
 const {s,task}=company(),t=s.tasks.find(x=>x.id===task),p=openPages(s,{day:d}),html=await p.act('taskInfo:'+task)
 assert.equal(box(html),D.message(s,t,d));assert.match(box(html),/拍照并填好验收单/)
 const cut=html.slice(0,html.indexOf('txCopyDraft'));assert(cut.length&&!cut.includes('时间'),'那段话和按钮排在最前面')
 assert.match(plain(html),/复制指令/);assert.doesNotMatch(plain(html),/发出去|催一下/,'还没发的活不出现第二个发送按钮，也不催')
 assert.doesNotMatch(plain(html.replace(/<textarea[\s\S]*?<\/textarea>/g,'')).split('查看经过')[0],/请到现场核对主卫/,'同一段话不重复写两遍')
 const sent=act(s,{type:'o-mark-sent',id:task}),q=openPages(sent,{day:d}),after=await q.act('taskInfo:'+task)
 assert.equal(box(after),D.message(sent,sent.tasks.find(x=>x.id===task),d));assert.match(plain(after),/催一下/);assert.match(plain(after),/改回还没发/)
})
test('员工页和派活页：没发的活不用点进去就看得到要发的话；几件没发的能合成一段',async()=>{
 const {s,task,work}=company(),p=openPages(s,{day:d});await p.act('txSelect:u2');await p.act('txStage:waiting')
 const crew=p.page(3),queue=p.page(8)
 for(const [name,html] of [['员工页',crew],['派活页',queue]]){
  assert(html.includes('oSend:task:'+task),name);assert.match(html,/class="sayLine">[^<]*请到现场核对主卫/,name)
 }
 assert.match(crew,/没发的 \d+ 件一起复制/)
 const list=D.unsaid(s,'u2',d),text=D.bundle(s,'u2',d)
 assert(list.some(x=>x.id===task)&&list.some(x=>x.id===work));assert.equal(text.split('\n').length,list.length+2)
 assert.match(text,new RegExp('^橙鹿，这 '+list.length+' 件事麻烦你：\n1\\. '));assert.match(text,/主卫防水验收单：请到现场核对主卫、次卫两处防水，拍照并填好验收单（最晚12月29日）/)
 assert.match(text,/\d\. 把主卧衣柜的五金清单整理一下，周五前给我（周五是1月1日）\n/);assert.doesNotMatch(text,/你把主卧/)
 const html=await p.act('oBundle:u2');assert.equal(box(html),text)
 const next=act(act(s,{type:'o-mark-sent',id:task}),{type:'d-mark-sent',id:work});assert(!D.unsaid(next,'u2',d).some(x=>[task,work].includes(x.id)),'发过的不再算进来')
})
test('对方答应的事点进去：催他的那句话直接看得到、能复制',async()=>{
 const s=act(demoData(d),{type:'d-wait',owner:'u2',project:'',title:'餐厅平面图第二版',body:'你答应的：餐厅平面图第二版我周四上午发你',on:shift(d,-2),due:shift(d,3)}),x=D.state(s).work[0]
 const html=await openPages(s,{day:d}).act('txDetail:'+x.id);assert.equal(box(html),D.nudge(s,x,d));assert.match(plain(html),/复制这句/)
})
test('过了日子还没发的活，员工页、派活页、点进去，写的都是「已经晚了」，不再要人家前两天就交',async()=>{
 const late=shift(d,-1),s=change(demoData(late),{type:'d-send',kind:'task',owner:'u2',project:'',title:'厨房水电点位图再核对一遍',body:'厨房水电点位图再核对一遍',due:late},late,'say-late'),x=D.state(s).work[0],p=openPages(s,{day:d});await p.act('txSelect:u2');await p.act('txStage:review')
 const lines=html=>[...html.matchAll(/class="sayLine">([^<]*)/g)].map(m=>m[1]).filter(l=>l.includes('水电点位图'))
 for(const [name,got] of [['员工页',lines(p.page(3))],['派活页',lines(p.page(8))],['点进去',[box(await p.act('txDetail:'+x.id))]]]){assert.equal(got.length,1,name);assert.match(got[0],/原定12月27日，已经晚了/,name);assert.doesNotMatch(got[0],/最晚12月27日/,name)}
})
test('从聊天里来的一句话，照老板的原话发：不重复名字，说过哪天就不再另写一个截止日，光是个名称时不硬说「麻烦你」',()=>{
 const say=(body,title,due)=>{const s=act(demoData(d),{type:'d-send',kind:'task',owner:'u2',project:'',title:title??Owner.infer(demoData(d),body,d,{owner:'u2'}).title,body,due}),x=D.state(s).work[0];return D.broadcast(s,x,'',d).split('\n')[0]}
 for(const [body,due,want] of [
  ['橙鹿 你把主卧衣柜的五金清单整理一下，周五前给我','2027-01-01','橙鹿，麻烦你把主卧衣柜的五金清单整理一下，周五前给我（周五是1月1日）。'],
  ['橙鹿，把借景小院的灯具表核对完，明天给我','2026-12-29','橙鹿，麻烦你把借景小院的灯具表核对完，明天给我。'],
  ['@橙鹿 你去现场量一下门洞','2026-12-29','橙鹿，麻烦你去现场量一下门洞，最晚12月29日交给我。'],
  ['橙鹿灯具下单表，后天给我','2026-12-30','橙鹿灯具下单表，后天给我。'],
  ['橙鹿灯具下单表','2026-12-30','橙鹿灯具下单表，最晚12月30日交给我。']])assert.equal(say(body,undefined,due),want)
 assert.equal(Owner.infer(demoData(d),'橙鹿 你把主卧衣柜的五金清单整理一下，周五前给我',d,{owner:'u2'}).title,'主卧衣柜的五金清单整理一下')
 const s=act(demoData(d),{type:'task',project:'p0',title:'灯具下单表',owner:'u2',description:'把 2700K 的灯具数量按房间列出来。',due:shift(d,4)})
 assert.equal(D.message(s,s.tasks[0],d).split('\n')[0],'橙鹿，「光影庭院」的灯具下单表，麻烦你办一下。')
 const late=act(demoData(d),{type:'d-send',kind:'task',owner:'u2',project:'',title:'核对灯具',body:'核对灯具',due:d}),x=D.state(late).work[0]
 assert.match(D.broadcast(late,x,'',shift(d,2)),/^橙鹿，麻烦你核对灯具。原定12月28日，已经晚了/);assert.match(D.broadcast(late,x,'',d),/最晚12月28日交给我/)
})
test('旧聊天里截止日已经过了的活：点确认能收下，日子不改，写明已经晚了；自己手填时仍拦住填错的日子',()=>{
 const s=act(demoData(d),{type:'inbox-add',items:[{kind:'task',payload:{owner:'橙鹿',body:'橙鹿 把门窗表再核对一遍，明天给我',due:shift(d,-3)},source:{kind:'chat',name:'群',ref:'chat:b1#1'},confidence:0.8,quote:'把门窗表再核对一遍',speaker:'老板',when:shift(d,-4)+' 09:00'}]})
 const next=act(s,{type:'inbox-accept',id:s.inbox[0].id}),x=D.state(next).work[0]
 assert.equal(x.due,shift(d,-3));assert.equal(D.canReceive(x,d),true);assert.match(D.broadcast(next,x,'',d),/^橙鹿，麻烦你把门窗表再核对一遍，明天给我（12月24日说的）。原定12月25日，已经晚了/)
 const old=(body,due,on,project)=>{const a=act(demoData(d),{type:'inbox-add',items:[{kind:'task',payload:{owner:'橙鹿',body,due,...(project?{project}:{})},source:{kind:'chat',name:'群',ref:'chat:b2#1'},confidence:0.8,quote:'原话',speaker:'老板',when:on+' 09:00'}]}),b=act(a,{type:'inbox-accept',id:a.inbox[0].id});return project?D.message(b,b.tasks[0],d):D.broadcast(b,D.state(b).work[0],'',d)}
 // 「明天」 said four days ago is not tomorrow: the words stay, and the day they were said stands behind them.
 for(const project of ['','光影庭院'])assert.match(old('橙鹿 后天先出一版平面，下周三把清单也给我','2026-12-30',shift(d,-4),project),/后天先出一版平面，下周三把清单也给我（12月24日说的，下周三是12月30日）。/)
 // A job 1.8 had already taken in: no note of the day it was said, the deadline tells it. When it cannot be told, nothing is claimed.
 const from18=(body,due)=>{const b=act(demoData(d),{type:'o-entry',owner:'u2',project:'p0',body,due});delete b.tasks[0].heard;return D.message(b,b.tasks[0],shift(d,1)).split('\n')}
 assert.deepEqual(from18('橙鹿 把灯具表核对完，明天给我',shift(d,-5)),['橙鹿，「光影庭院」这边，麻烦你把灯具表核对完，明天给我（12月22日说的）。','原定12月23日，已经晚了，请看看最快什么时候能交，告诉我一声。有困难及时跟我说。'])
 assert.deepEqual(from18('橙鹿 把灯具表核对完，明天给我',shift(d,9)),['橙鹿，「光影庭院」这边，麻烦你把灯具表核对完，明天给我。','请最晚1月6日把结果发我，交的日子以这个为准。有困难及时跟我说。'])
 assert.throws(()=>act(s,{type:'d-send',kind:'task',owner:'u2',project:'',title:'甲',body:'乙',due:shift(d,-3)}),/请核对截止日期/)
})

// One job without a project and one with, said on `on` and sent on `day`; only the sentence itself and the deadline.
const job=(body,due,{on=d,project=false,title}={})=>{const s0=demoData(on),s=change(s0,project?{type:'o-entry',owner:'u2',project:'p0',body,due}:{type:'d-send',kind:'task',owner:'u2',project:'',title:title??(Owner.infer(s0,body,on,{owner:'u2'}).title||body),body,due},on,'job'+(++n));return {s,x:project?s.tasks[0]:D.state(s).work[0]}}
const line=(body,due,day=d,o)=>{const {s,x}=job(body,due,o);return D.broadcast(s,x,'',day).split('\n做完直接')[0]},one=(s,x,day)=>D.bundle(s,x.owner,day,D.unsaid(s,x.owner,day).filter(r=>r.id===x.id)).split('\n')[1]
test('老板的话原样发：几天、钟点、地点、交给谁、带什么都在；没写截止日时先记的那天不拿去催人',()=>{
 for(const [body,due,want] of [
  ['橙鹿 来公司开会，明天下午两点二楼','2026-12-29','橙鹿，有件事麻烦你：来公司开会，明天下午两点二楼。'],
  ['橙鹿 你周四来公司开会','2026-12-31','橙鹿，你周四来公司开会（周四是12月31日）。'],
  ['橙鹿 周四停电，冷柜里的东西提前转走','2026-12-31','橙鹿，有件事麻烦你：周四停电，冷柜里的东西提前转走（周四是12月31日）。'],
  ['橙鹿 明天起每天早上量一次体温','2026-12-29','橙鹿，有件事麻烦你：明天起每天早上量一次体温。'],
  ['橙鹿 周六日去展会帮忙','2027-01-02','橙鹿，有件事麻烦你：周六日去展会帮忙（周六是1月2日）。'],
  ['橙鹿 把门窗表核对完，明天下午3点前发甲方','2026-12-29','橙鹿，麻烦你把门窗表核对完，明天下午3点前发甲方。'],
  ['橙鹿 把这季度的税算好，15号前交','2027-01-15','橙鹿，麻烦你把这季度的税算好，15号前交。'],
  ['橙鹿 把报价单发出去，今晚8点前',d,'橙鹿，麻烦你把报价单发出去，今晚8点前。'],
  ['橙鹿 把门店打扫干净，早上开门前','2026-12-29','橙鹿，麻烦你把门店打扫干净，早上开门前，最晚12月29日交给我。'],
  ['麻烦橙鹿把主卧平面图发给客户','2026-12-30','橙鹿，麻烦你把主卧平面图发给客户，最晚12月30日交给我。'],
  ['@橙鹿\u2005把周报发我，今天',d,'橙鹿，麻烦你把周报发我，今天。'],
  ['安排橙鹿明天去工地验收防水','2026-12-29','橙鹿，麻烦你明天去工地验收防水。'],
  ['周四前橙鹿把软装清单给我','2026-12-31','橙鹿，麻烦你周四前把软装清单给我（周四是12月31日）。'],
  ['橙鹿 先出一版平面，周三量房，周五把图给我','2027-01-01','橙鹿，麻烦你先出一版平面，周三量房，周五把图给我（周五是1月1日）。'],
  ['橙鹿 你俩明天去工地量尺寸','2026-12-29','橙鹿，你俩明天去工地量尺寸。'],
  ['橙鹿 你家的钥匙放前台','2026-12-30','橙鹿，你家的钥匙放前台，最晚12月30日交给我。'],
  ['橙鹿 补充协议，后天给我','2026-12-30','橙鹿，有件事麻烦你：补充协议，后天给我。'],
  ['橙鹿 请假条补一下','2026-12-30','橙鹿，有件事麻烦你：请假条补一下，最晚12月30日交给我。']])assert.equal(line(body,due),want)
 const {s,x}=job('橙鹿 来公司开会，明天下午两点二楼','2026-12-29');assert.equal(one(s,x,d),'1. 来公司开会，明天下午两点二楼')
 // Several days: the last one by which something is wanted is taken, not tomorrow. Nothing readable: tomorrow stands in the records only.
 const last=text=>Owner.infer(demoData(d),text,d).latest;assert.deepEqual(['橙鹿 先出一版平面，周三量房，周五把图给我','橙鹿 把下周的排班表排好，周六之前发到群里','橙鹿 这批货1月6日要发，1月4日前全部打包好','橙鹿 下周二到周四去上海看展','橙鹿 周五前不要动那面墙'].map(last),['2027-01-01','2027-01-02','2027-01-04','2027-01-07',''])
 const g=act(demoData(d),{type:'d-send',kind:'task',owner:'u2',project:'',title:'那面墙先别动',body:'周五前不要动那面墙',said:'周五前不要动那面墙',due:'2026-12-29',guess:true}),w=D.state(g).work[0]
 assert.equal(D.broadcast(g,w,'',d).split('\n')[0],'橙鹿，有件事麻烦你：周五前不要动那面墙。');const set=act(g,{type:'d-edit',id:w.id,due:'2026-12-30'});assert.match(D.broadcast(set,D.state(set).work[0],'',d),/周五前不要动那面墙。交的日子以12月30日为准。/)
})
test('隔天再发，原话不动，后面写明是哪天说的；同事的名字、固定安排不会被当成日子',()=>{
 for(const [body,due,day,want] of [
  ['橙鹿 你把五金清单整理一下，周五前给我','2027-01-01','2026-12-29','橙鹿，麻烦你把五金清单整理一下，周五前给我（12月28日说的，周五是1月1日）。'],
  ['橙鹿 跟小周一起去量房，后天上午','2026-12-30','2026-12-29','橙鹿，麻烦你跟小周一起去量房，后天上午（12月28日说的，「后天」指12月30日）。'],
  ['橙鹿 周五出样，周一给客户看','2027-01-01','2026-12-29','橙鹿，有件事麻烦你：周五出样，周一给客户看（12月28日说的，周五是1月1日）。'],
  ['橙鹿 3天内把图改完','2026-12-31','2026-12-29','橙鹿，有件事麻烦你：3天内把图改完（12月28日说的，「3天内」指12月31日）。'],
  ['橙鹿 昨天那张图不对，改好发我','2026-12-30','2026-12-29','橙鹿，有件事麻烦你：昨天那张图不对，改好发我（12月28日说的），最晚12月30日交给我。'],
  ['橙鹿 把明年的排期表做出来，1月10号给我','2027-01-10','2027-01-04','橙鹿，麻烦你把明年的排期表做出来，1月10号给我（12月28日说的）。'],
  ['橙鹿 整理一下周报，1月5日给我','2027-01-05','2026-12-29','橙鹿，麻烦你整理一下周报，1月5日给我。'],
  ['橙鹿 跟小周一起核对灯具表','2026-12-30','2026-12-29','橙鹿，麻烦你跟小周一起核对灯具表，最晚12月30日交给我。'],
  ['橙鹿 灯具下单表','2026-12-30','2026-12-29','橙鹿，有件事麻烦你：灯具下单表，最晚12月30日交给我。']])assert.equal(line(body,due,day),want)
 const {s,x}=job('橙鹿 准备明天下午的会议材料','2026-12-29');assert.match(D.nudge(s,x,'2026-12-30'),/「准备明天下午的会议材料」（12月28日说的）现在怎么样了？原定12月29日/)
 const y=job('橙鹿 准备明天下午的会议材料','2026-12-29',{project:true});assert.match(D.message(y.s,y.x,'2026-12-30',true),/准备明天下午的会议材料（12月28日说的），目前进展怎么样/)
 assert.deepEqual(['确认一下周三的时间','统一下周三交','整理一下周报','核对上月底的账','客户说明天来看样品','说明天花板怎么做','把上周末的客流数据整理出来','收货后7天内可以退换','把3天内没跟进的客户列出来','跟小周一起去','明儿个送过去'].map(v=>Owner.when(v,d).due),['2026-12-30','2027-01-06','','','2026-12-29','','','','','','2026-12-29'])
})
test('昨天记下的待办今天交给人：「明天」从记下那天算；表单里也按那天填',async()=>{
 const noted=change(demoData(d),{type:'o-entry',owner:'self',body:'明天上午把图纸送去打印店',due:'2026-12-29'},d,'say'+(++n)),j=noted.office.jots[0],on='2026-12-29'
 const s=change(noted,{type:'d-send',kind:'task',owner:'u2',project:'',title:j.title,body:j.body,due:on,jot:j.id},on,'say'+(++n)),x=D.state(s).work[0]
 assert.equal(x.heard,d);assert.match(D.broadcast(s,x,'',on),/明天上午把图纸送去打印店（12月28日说的，「明天」指12月29日）。/)
 const t=change(noted,{type:'o-entry',owner:'u2',project:'p0',body:j.body,due:on,jot:j.id},on,'say'+(++n));assert.equal(t.tasks[0].heard,d)
})
test('老板改了日期，发出去的话写明以新的那天为准；换了人，说给上一个人听的话不会安到新的人头上',()=>{
 let {s,x}=job('橙鹿 你把门窗表核对完，明天给我','2026-12-29');s=act(s,{type:'d-edit',id:x.id,due:'2026-12-31'});x=D.state(s).work[0]
 assert.equal(D.broadcast(s,x,'',d).split('\n')[0],'橙鹿，麻烦你把门窗表核对完，明天给我。交的日子以12月31日为准。');assert.equal(one(s,x,d),'1. 把门窗表核对完，明天给我（最晚12月31日，以这个日子为准）')
 let y=job('橙鹿 墙布到货了就通知我，最晚周四','2026-12-31',{project:true}),t=act(y.s,{type:'o-assign',id:y.x.id,due:'2027-01-06'})
 assert.match(D.message(t,t.tasks[0],d),/墙布到货了就通知我，最晚周四。\n请最晚1月6日把结果发我，交的日子以这个为准。/)
 const to=(body,due)=>{const {s,x}=job(body,due),r=act(s,{type:'d-reassign',id:x.id,owner:'u3'}),w=D.state(r).work[0];return [D.broadcast(r,w,'',d).split('\n')[0],one(r,w,d)]}
 assert.deepEqual(to('橙鹿 你把门窗表核对完，明天给我','2026-12-29'),['蓝雀，麻烦你把门窗表核对完，明天给我。','1. 把门窗表核对完，明天给我'])
 assert.deepEqual(to('橙鹿 你上次做的报价再改一版，明天给我','2026-12-29'),['蓝雀，这件事原来是跟橙鹿说的，请你接手：你上次做的报价再改一版，明天给我。','1. 原来是跟橙鹿说的：你上次做的报价再改一版，明天给我'])
 for(const v of ['橙鹿那边的灯具清单催一下','橙鹿说的那个柜子尺寸改一下','橙鹿上次做的报价再改一版'])assert.deepEqual(to(v+'，明天要','2026-12-29'),['蓝雀，有件事麻烦你：'+v+'，明天要。','1. '+v+'，明天要'])
 assert.equal(line('橙鹿那边的灯具清单催一下，明天要','2026-12-29'),'橙鹿，你那边的灯具清单催一下，明天要。')
 // Words written anew count from the day they are written; the rest from the day it was said.
 const z=job('盘点冷库','2026-12-31'),w=change(z.s,{type:'d-edit',id:z.x.id,body:'盘点冷库，后天下班前发我'},'2026-12-29','say'+(++n));assert.match(D.broadcast(w,D.state(w).work[0],'','2026-12-30'),/盘点冷库，后天下班前发我（12月29日说的，「后天」指12月31日）/)
})
test('退回修改以后又改了日期：要改什么还在，也说新的日子；退回的话里说「明天」，隔天发写明是哪天说的',()=>{
 let {s,x}=job('橙鹿 把灯具表做出来，周四给我','2026-12-31',{project:true});const on='2026-12-29',go=c=>{s=change(s,{id:x.id,...c},on,'say'+(++n));return s.tasks[0]}
 go({type:'o-result',body:'做好了'});let t=go({type:'o-return',body:'尺寸标错了，明天给我新的'})
 assert.match(D.message(s,t,on),/麻烦再改一下。\n尺寸标错了，明天给我新的。\n改好后把新版发我，谢谢。/);assert.match(D.message(s,t,'2026-12-30'),/明天给我新的（12月29日说的）。/);assert.equal(D.resendTask(t),true)
 t=go({type:'o-assign',due:'2027-01-06'});assert.match(D.message(s,t,on),/尺寸标错了，明天给我新的。\n改好后最晚1月6日把新版发我，日子以这个为准，谢谢。/);assert.equal(D.resendTask(t),true)
 t=go({type:'o-assign',owner:'u3'});assert.match(D.message(s,t,on),/^蓝雀，「光影庭院」这边，麻烦你把灯具表做出来/)
})
test('和员工同姓的客户还是客户：王总、张工不会写成「你」，也不会被去掉；真的在叫他时才去掉',()=>{
 const s=demoData(d),p=s.people.find(v=>v.id==='u2');p.name='王磊';p.nick='';const say=body=>{const v=act(s,{type:'d-send',kind:'task',owner:'u2',project:'',title:'改效果图',body,due:'2026-12-30'});return D.broadcast(v,D.state(v).work[0],'',d).split('\n')[1]}
 assert.equal(say('改好以后先发给王总确认'),'改好以后先发给王总确认');assert.equal(say('王总那边的报价单也看一下'),'王总那边的报价单也看一下');assert.equal(say('王总把尺寸发过来了'),'王总把尺寸发过来了')
 assert.equal(say('小王，水电图发我'),'水电图发我');assert.equal(say('王磊尚未交的那张'),'你尚未交的那张')
 // 小王 is him also without a pause; a street or a shop that is called like him stays.
 const says=body=>{const v=act(s,{type:'d-send',kind:'task',owner:'u2',project:'',title:'改效果图',body,said:body,due:'2026-12-29'});return D.broadcast(v,D.state(v).work[0],'',d).split('\n')[0]}
 assert.equal(says('小王明天去工地量尺寸'),'王磊，麻烦你明天去工地量尺寸。');assert.equal(says('让小王明天把钥匙带来'),'王磊，麻烦你明天把钥匙带来。');assert.equal(says('王总明天来看样板间，你准备一下'),'王磊，有件事麻烦你：王总明天来看样板间，你准备一下。')
 p.name='王建国';assert.equal(say('建国路188号，联系人刘姐，明天10点前送到'),'建国路188号，联系人刘姐，明天10点前送到');p.name='朝阳';assert.equal(say('朝阳区酒仙桥路10号，找店长'),'朝阳区酒仙桥路10号，找店长')
})
test('退回的活合在一起发，要改什么也写着；助手替老板记的进展不发给员工',()=>{
 let {s,x}=job('盘点冷库，把缺的货列出来','2026-12-30');s=act(act(s,{type:'d-record',id:x.id,text:'都盘了'}),{type:'d-back',id:x.id,body:'牛肉没写公斤数，补上'});x=D.state(s).work[0]
 assert.match(one(s,x,d),/这次请补充：牛肉没写公斤数，补上/);s=act(act(s,{type:'d-record',id:x.id,text:'补了'}),{type:'d-back',id:x.id,body:'今晚把照片也发我'});x=D.state(s).work[0];for(const text of [D.broadcast(s,x,'','2026-12-29'),D.bundle(s,'u2','2026-12-29')])assert.match(text,/这次请补充：今晚把照片也发我（12月28日说的）/)
 let y=job('盘点冷库，把缺的货列出来','2026-12-30');s=act(y.s,{type:'d-edit',id:y.x.id,body:y.x.body+'\n（12月28日进展：还没动静，可能要换人做）'});x=D.state(s).work[0]
 for(const text of [D.broadcast(s,x,'',d),D.bundle(s,'u2',d),JSON.stringify(D.exposed(x))])assert.doesNotMatch(text,/换人做/);assert.match(x.body,/换人做/)
})
test('复制以后，老板改过的字还在；浏览器不让复制时，单件和几件一起的都能手动记成已发出',async()=>{
 const {s,task,work}=company(),mine='橙鹿，五金清单今晚帮我理一下。';let saved=[],p=openPages(s,{day:d}),ok=true,manual=[]
 const start=()=>{p=openPages(s,{day:d});saved=[];manual=[];p.env.handOver=async()=>ok;p.env.save=async c=>{saved.push([c.type,c.id]);p.env.__page.load(act(saved.state||s,c),{day:d,space:'private',terms:{project:'项目',library:'资料库',staff:'员工'}})};p.env.offerManual=a=>{manual.push(a)}}
 start();await p.act('oBundle:u2');ok=false;await p.act('oBundleCopy:u2');assert.deepEqual([saved,manual],[[],['oBundleSent:u2']])
 await p.act('oBundleSent:u2');assert.deepEqual(saved.map(x=>x[1]).filter(id=>[task,work].includes(id)).sort(),[task,work].sort())
 start();ok=true;const kept=[];const real=p.env.sharePanel;p.env.sharePanel=(...a)=>{kept.push(a);return real(...a)};await p.act('txDetail:'+work)
 const el=p.env.document.getElementById('changeMessage');el.value=mine;el.dataset={receipt:work};const html=await p.act('txCopyDraft');assert.equal(box(html),mine)
})

// As the page does it: without a day in the words, tomorrow is written down and marked as nobody's choice.
const typed=(body,{name='',project=false,title}={})=>{
 const s0=demoData(d),p=s0.people.find(v=>v.id==='u2');if(name){p.name=name;p.nick='';p.aliases=[]}
 const f=Owner.infer(s0,body,d,{owner:'u2'}),due=f.due||f.latest,s=act(s0,project?{type:'o-entry',owner:'u2',project:'p0',body,due}:{type:'d-send',kind:'task',owner:'u2',project:'',title:title||f.title||body,body,said:body,due:due||shift(d,1),...(due?{}:{guess:true})})
 return {s,x:project?s.tasks[0]:D.state(s).work[0]}
}
const told=(s,x,day=d)=>D.broadcast(s,x,'',day).split('\n做完直接')[0]
test('没人定过的日子不拿去催人：话里说了「年前」「每周五」「等客户确认了」，就只发原话，隔几天也不说人家晚了',()=>{
 for(const v of ['年前把所有供应商的账结清','每周一次给会员打电话','每周五下班前把库存表发我','有空把仓库理一下','等客户确认了再发报价','活动结束以后把物料收回来','客户付款后3天内把货发了','周四前把清单给我，不用太细']){
  const {s,x}=typed('橙鹿 '+v);assert.equal(x.guess,true,v)
  for(const day of [d,shift(d,2)])for(const text of [told(s,x,day),one(s,x,day),D.nudge(s,x,day)])assert.doesNotMatch(text,/12月29日|晚了/,v)
 }
 const {s,x}=typed('橙鹿 把仓库理一下');assert.equal(told(s,x),'橙鹿，麻烦你把仓库理一下，最晚12月29日交给我。');assert.match(told(s,x,shift(d,2)),/原定12月29日，已经晚了/)
 assert.deepEqual(['半个月内把旧库存清掉','两个月内把账理清','5个工作日内把发票开好','明后两天盘点','2026-12-31前把合同寄出'].map(v=>typed('橙鹿 '+v).x.due),['2027-01-12','2027-02-28','2027-01-04','2026-12-30','2026-12-31'])
 assert.equal(told(...Object.values(typed('橙鹿 半个月内把旧库存清掉'))),'橙鹿，有件事麻烦你：半个月内把旧库存清掉（「半个月内」指1月12日）。')
})
test('话的开头不一定是在叫他：两个人一起的、带称呼的、和他同名的楼和花，原样发，不切掉半个名字',()=>{
 for(const [v,name] of [['橙鹿、蓝雀明天去工地量尺寸'],['橙鹿或者蓝雀明天去一趟银行'],['白云大厦的钥匙送一下，明天','白云'],['春晓路店的桌椅送一下，明天','春晓'],['海棠花明天到货，提前腾好冷柜','海棠'],['李娜老师把教室的投影修一下，明天','李娜'],['张明店长，明天把排班发我','张明']]){
  const {s,x}=typed(v,{name});assert.equal(told(s,x),v+'。');assert.equal(one(s,x,d),'1. '+v);const y=typed(v,{name,project:true});assert.equal(D.message(y.s,y.x,d).split('\n')[0],'「光影庭院」这边，'+v+'。')
 }
 for(const [v,want,name] of [['白云，把样板送来，明天','白云，麻烦你把样板送来，明天。','白云'],['告诉小王明天把库存给我','王建国，麻烦你明天把库存给我。','王建国'],['跟小王说一声，明天把库存给我','王建国，麻烦你明天把库存给我。','王建国'],['@橙鹿周报发我，明天','橙鹿，有件事麻烦你：周报发我，明天。']]){const {s,x}=typed(v,{name});assert.equal(told(s,x),want)}
 const s=demoData(d),p=s.people.find(v=>v.id==='u2'),detail=(name,body)=>{p.name=name;p.nick='';const v=act(s,{type:'d-send',kind:'task',owner:'u2',project:'',title:'准备样板',body,due:shift(d,1)});return D.broadcast(v,D.state(v).work[0],'',d).split('\n')[1]}
 for(const [name,v] of [['白云','白云石的样板拿两块来'],['小雨','今天有小雨，带雨布'],['海棠','海棠花换成绣球']])assert.equal(detail(name,v),v)
})
test('换人：说的是上一个人的事就留着他的名字；转一圈又回到本人，不说成「原来是跟别人说的」；他答应的事换人做，说清是谁答应的',()=>{
 const to=(s,x,owner)=>{const r=act(s,{type:'d-reassign',id:x.id,owner});return {s:r,x:D.state(r).work[0]}}
 let a=typed('橙鹿 你家离工地近，明天去开个门'),b=to(a.s,a.x,'u3');assert.equal(told(b.s,b.x),'蓝雀，这件事原来是跟橙鹿说的，请你接手：你家离工地近，明天去开个门。');b=to(b.s,b.x,'u2');assert.equal(told(b.s,b.x),'橙鹿，你家离工地近，明天去开个门。')
 for(const v of ['橙鹿请假了，你去一趟工地，明天拍照给我','橙鹿把图画错了，你重新画一版，明天给我']){a=typed(v);b=to(a.s,a.x,'u3');assert.equal(told(b.s,b.x),'蓝雀，这件事原来是跟橙鹿说的，请你接手：'+v+'。')}
 const w=act(demoData(d),{type:'d-wait',owner:'u2',project:'',title:'灯具表',body:'你答应的：周四把灯具表发你',on:d,due:shift(d,3)});b=to(w,D.state(w).work[0],'u3')
 assert.equal(told(b.s,b.x),'蓝雀，橙鹿原来答应的「灯具表」，请你接手，最晚12月31日交给我。');assert.equal(D.nudge(b.s,b.x,d),'蓝雀，「灯具表」现在怎么样了？做完直接回我就行，有困难也跟我说。')
})
test('改过的都说清楚：截止日改到话里另一天、不定日子了、只改了标题',()=>{
 let {s,x}=typed('橙鹿 周三量房，周五把图给我');s=act(s,{type:'d-edit',id:x.id,due:'2026-12-30'});assert.match(told(s,D.state(s).work[0]),/交的日子以12月30日为准。/)
 let y=typed('橙鹿 周三量房，周五把图给我',{project:true}),t=act(y.s,{type:'o-assign',id:y.x.id,due:'2026-12-30'});assert.match(D.message(t,t.tasks[0],d),/请最晚12月30日把结果发我，交的日子以这个为准。/)
 t=act(t,{type:'o-assign',id:y.x.id,due:''});assert.match(D.message(t,t.tasks[0],d),/\n交的日子不按原来说的，做完把结果发我。/);assert.match(one(t,t.tasks[0],d),/（日子不按原来说的）/)
 const named=(title,project)=>{const a=typed('橙鹿 你把主卧衣柜的五金清单整理一下，周五前给我',{project}),r=act(a.s,{type:project?'o-edit':'d-edit',id:a.x.id,title});return project?D.message(r,r.tasks[0],d).split('\n')[0].replace('「光影庭院」这边，',''):told(r,D.state(r).work[0])}
 for(const project of [false,true]){
  assert.equal(named('五金清单',project),'橙鹿，麻烦你把主卧衣柜的五金清单整理一下，周五前给我（周五是1月1日）。','只是把标题改短，要求一个字不少')
  const a=typed('橙鹿 三楼的空调修一下，明天',{project}),r=act(a.s,{type:project?'o-edit':'d-edit',id:a.x.id,title:'空调维修'}),x=project?r.tasks[0]:D.state(r).work[0],text=project?D.message(r,x,d):told(r,x)
  assert.match(text,/空调维修/);assert.match(text,/原来说的是：三楼的空调修一下，明天/);assert.equal(x.description??x.body,a.x.description??a.x.body,'原话不动')
 }
})
test('按时交了又退回的，说要改什么，不说人家晚了；退回的话里只是提到「今天」，截止日照样写着',()=>{
 const on=shift(d,1),back=(v,c)=>{const {s,x}=typed(v),a=act(s,{type:'d-record',id:x.id,text:'好了'}),b=change(a,{type:'d-back',id:x.id,body:c},on,'say'+(++n));return {s:b,x:D.state(b).work[0]}}
 let r=back('橙鹿 把冷库盘点一下，今天下班前给我','牛肉没写公斤数，补上，明天给我');assert.equal(told(r.s,r.x,on),'橙鹿，「冷库盘点」麻烦再改一下。\n这次请补充：牛肉没写公斤数，补上，明天给我');assert.equal(one(r.s,r.x,on),'1. 冷库盘点，麻烦再改一下。这次请补充：牛肉没写公斤数，补上，明天给我')
 const other=change(r.s,{type:'d-reassign',id:r.x.id,owner:'u3'},on,'say'+(++n));assert.equal(told(other,D.state(other).work[0],on),'蓝雀，麻烦你把冷库盘点一下，今天下班前给我（12月28日说的）。\n这次请补充：牛肉没写公斤数，补上，明天给我','接手的人看得到整件事，也不说他晚了')
 const moved=change(r.s,{type:'d-edit',id:r.x.id,due:'2027-01-05'},on,'say'+(++n));assert.match(told(moved,D.state(moved).work[0],on),/麻烦再改一下，最晚1月5日交给我，日子以这个为准。/)
 r=back('橙鹿 灯具表周四给我','今天客户看了，说颜色太深，换成浅灰');assert.match(told(r.s,r.x,on),/麻烦再改一下，最晚12月31日交给我。/)
 const y=typed('橙鹿 灯具表周四给我',{project:true});let t=act(y.s,{type:'o-result',id:y.x.id,body:'好了'});t=act(t,{type:'o-return',id:y.x.id,body:'跟周三的图对不上，重画'});assert.match(D.message(t,t.tasks[0],d),/改好后最晚12月31日把新版发我/)
})
test('核实反馈这类活隔天才发，也写明是哪天说的，过了日子不再要人家前两天回话；「这次要注意」排在截止日后面',()=>{
 const s=act(demoData(d),{type:'d-send',kind:'feedback',owner:'u2',project:'',title:'业主说卫生间漏水',body:'明天上午给业主回个电话，后天带师傅过去看',due:shift(d,2)}),x=D.state(s).work[0]
 assert.match(D.broadcast(s,x,'',shift(d,1)),/后天带师傅过去看（12月28日说的，「后天」指12月30日）/);assert.match(D.broadcast(s,x,'',shift(d,7)),/原定12月30日，已经晚了，最快什么时候能给我回个话/)
 const h=act(demoData(d),{type:'d-send',kind:'task',owner:'u2',project:'',title:'灯具表',body:'灯具表\n\n这次要注意：\n· 尺寸要写到毫米\n· 上次漏了抽屉滑轨',due:shift(d,1)}),w=D.state(h).work[0]
 assert.equal(told(h,w),'橙鹿，有件事麻烦你：灯具表，最晚12月29日交给我。\n这次要注意：\n· 尺寸要写到毫米\n· 上次漏了抽屉滑轨');assert.equal(one(h,w,d),'1. 灯具表（最晚12月29日）。这次要注意： · 尺寸要写到毫米 · 上次漏了抽屉滑轨')
})

test('读日子：周日记得、20号店员培训、12.30升级、三天后的会议认得；品名里的日子不算',()=>{
 const due=v=>Owner.when(v,d).due
 const table=[['周日记得去展会拿样册','2027-01-03'],['下周日记得去展会拿样册','2027-01-10'],['周日报名截止，把名单汇总给我','2027-01-03'],['20号店员培训，把课件准备好','2027-01-20'],['12.30升级收银系统，提前备份好数据','2026-12-30'],['1.4升旗仪式的主持稿写好','2027-01-04'],['12.29度假村踩点','2026-12-29'],
  ['三天后的会议材料准备一下','2026-12-31'],['两天后的婚宴备料清单列出来','2026-12-30'],['下班前把每日销售报表发我',d],['把每日巡场照片下班前发我',d],['今天把明后两天的菜备好',d],['明后两天盘点','2026-12-30'],['半个月内把旧库存清掉','2027-01-12'],['一个月内要把旧货清完','2027-01-28'],
  ['一个月内要到期的会员名单拉出来',''],['三个月内要过期的药品清理出来',''],['半个月内交房的业主名单发我',''],['两个月内完成的项目列个表',''],['一个月内交过定金的客户',''],['3天内的退货单',''],['把2027-12-31到期的租约整理出来',''],['合同编号2026-12-28-03的尾款催一下',''],['把2026.12.28版平面图发给施工队',''],['每天下班前发日报',''],['每周五下班前把周报发我','']]
 for(const [v,want] of table)assert.equal(due(v),want,v)
 for(const v of ['每周三回访老客户','每周五回公司交账','每周三天台打扫一次'])assert.match(Owner.when(v,d).note,/固定安排/,v)
})
test('没人定过的日子：品名里带日子的照样说清哪天交，话里另有时间的不说',()=>{
 for(const v of ['把这个月的考勤表发我','把春节海报的尺寸改成A3','给回头客打个电话','五一路店的灯箱修一下','天天快递的单子查一下','每日报表给我看看','把灯具、开关等配件清点了','把仓库理一下'])assert.match(line(v,shift(d,1),d,{}),/最晚12月29日交给我|今天/,v)
 const free=v=>{const {s,x}=typed('橙鹿 '+v);return told(s,x)}
 for(const v of ['把这个月的考勤表发我','给回头客打个电话','五一路店的灯箱修一下','每日报表给我看看','把灯具、开关等配件清点了'])assert.match(free(v),/最晚12月29日交给我/,v)
 for(const v of ['有空把仓库理一下','每周五把周报发我','等客户确认了再发','年前把仓库理一下'])assert.doesNotMatch(free(v),/12月29日/,v)
 const {s,x}=typed('橙鹿 明天把图发我，不用打印'),g={...x,guess:true};assert.match(D.broadcast(s,g,'','2026-12-30'),/原定12月29日，已经晚了/)
})
test('退回和接手：改的话里说了哪天就按哪天，没人定过的日子不拿来催；说过的事不剪断',()=>{
 const on=shift(d,1),back=(v,c,form={type:'d-record',text:'好了'})=>{const {s,x}=typed(v),a=act(s,{...form,id:x.id}),b=change(a,{type:'d-back',id:x.id,body:c},on,'say'+(++n));return told(b,D.state(b).work[0],on)}
 for(const c of ['尺寸错了，今天改完','下周二再给一版','不对，明天重画','今晚补齐'])assert.doesNotMatch(back('橙鹿 灯具表周四给我',c),/最晚12月31日/,c)
 assert.match(back('橙鹿 灯具表周四给我','今天客户看了，说颜色太深'),/最晚12月31日交给我/)
 assert.doesNotMatch(back('橙鹿 有空把仓库理一下','少了二楼'),/12月29日|今天给我/)
 assert.match(back('橙鹿 灯具表明天给我','少了次卧'),/^橙鹿，「[^」]+」(?:（[^）]*）)?麻烦再改一下/)
 const say=(v,to='u2')=>{let {s,x}=typed(v);if(to!=='u2')s=act(s,{type:'d-reassign',id:x.id,owner:to});return told(s,D.state(s).work[0])}
 assert.doesNotMatch(say('跟橙鹿说好了，明天去量房'),/：好了/);assert.doesNotMatch(say('和橙鹿说清楚，明天不能迟到'),/：清楚/);assert.match(say('跟橙鹿说一声，明天去量房'),/^橙鹿，[^橙]*明天去量房/)
 assert.match(say('橙鹿说的那家供应商，明天联系一下'),/你说的那家供应商/)
})
