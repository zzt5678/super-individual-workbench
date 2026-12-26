import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyState,change,demoData,groupSamples,stats,candidates,shift,in30,knowledge,localOutline} from '../src/domain.mjs'
import {suggestions,archive} from '../src/resources.mjs'
import {samples} from '../src/samples.mjs'
import {callProvider} from '../src/transport.mjs'
const d='2026-12-20',s=demoData(d),input=groupSamples(d)
let k=0
const doIt=(s,c,date=d)=>change(s,c,date,'trial'+(++k))
const act=(type,params={},state=s)=>doIt(state,{type,...params})
const attach=(asset,project='p0',state=s)=>act('link',{asset,project},state)
test('日期按设备本地自然日，含今天和前29天，排除未来',()=>{assert.equal(in30(shift(d,-29),d),true);assert(!in30(shift(d,-30),d));assert(!in30(shift(d,1),d))})
test('完整群列出未发言者，跨群按稳定 ID 去重，同名分开',()=>{
 const list=candidates(s,input,['a','b','d'],d)
 assert.equal(list.length,8);assert.equal(list.filter(v=>v.nick==='青鹭').length,2)
 assert.equal(list.find(v=>v.nick==='小苔').seen,'')
 assert.equal(list.find(v=>v.accountRef==='demo/staff1').groups.length,2)
})
test('仅发言群排除窗口外发言，成员缺稳定 ID 则拒绝导入',()=>{
 const data=structuredClone(input);data.groups[2].members[2].seen=shift(d,-31)
 assert.equal(candidates(s,data,['c'],d).length,2)
 delete data.groups[2].members[2].id;assert.throws(()=>candidates(s,data,['c'],d))
})
test('成员重复导入保留改名，不把同名误合并',()=>{
 const rows=candidates(s,input,['a','b'],d)
 const a=act('import',{rows}),b=act('staff',{id:a.people.at(-1).id,name:'测试成员',role:'主案'},a)
 const result=act('import',{rows},b)
 assert.equal(result.people.length,9);assert.equal(result.people.at(-1).name,'测试成员');assert.equal(result.people.at(-1).nick,'门窗供应商')
})
test('派工待验收不算完成，核实后接续新任务，按期只含有截止日的完成项',()=>{
 const st=stats(s,'u1',d)
 assert.equal(st.review.length,1);assert.equal(st.done.length,4);assert.equal(st.ontime.length,3)
 assert.throws(()=>act('progress',{id:'t2',state:'已完成',note:'好'}))
 const a=act('progress',{id:'t2',state:'已完成',note:'已核对',confirm:true,next:'复尺',nextDue:shift(d,1),nextAppt:shift(d,2)})
 assert.equal(stats(a,'u1',d).done.length,5);assert.equal(a.tasks[0].state,'待接单');assert.equal(a.tasks[0].parent,'t2')
 assert.equal(a.tasks[0].appt,shift(d,2))
})
test('原约取消后移除旧日程并保留依据，旧项目仍有未完事项则拦截交付',()=>{
 const a=act('progress',{id:'t0',state:'进行中',note:'确认',due:shift(d,1),appt:shift(d,2)})
 const b=act('progress',{id:'t0',state:'进行中',note:'取消，周五仅建议',due:d,appt:''},a)
 assert.equal(b.tasks[0].appt,'');assert.equal(b.tasks[0].logs[1].appt,shift(d,2))
 assert.throws(()=>act('deliver',{project:'p0',summary:'不应成功'},b))
})
test('不允许直接办结、空凭据与跨项目违规引用',()=>{
 assert.throws(()=>act('progress',{id:'t0',state:'已完成',confirm:true,note:'声称完成'}))
 assert.throws(()=>act('progress',{id:'t0',state:'待验收',evidence:'',note:'声称完成'}))
 assert.throws(()=>attach('a5'));assert.throws(()=>attach('a1','p3'));assert.throws(()=>attach('a0','p0',attach('a0')))
})
test('同风格优先，未交付项目与受限条目不自动推荐',()=>{
 const rec=suggestions(s,'p0')
 assert(rec.length>0&&rec.every(r=>r.asset.rights==='内部复用'&&s.projects.find(v=>v.id===r.asset.project).closed&&r.why))
 assert(!rec.some(r=>r.asset.id==='a5'))
})
test('任务包不含参考限制条目、路径、员工名单或附件数据',()=>{
 const a=attach('a1','p0',attach('a3'))
 const pkt=knowledge(a,'p0','Blender 建模','餐桌')
 assert.equal(pkt.sources.length,1);assert.equal(pkt.sources[0].id,'a1')
 assert(!/青松鼠|table\.obj|demo\/staff|群内昵称|庭院客厅定稿/.test(JSON.stringify(pkt)))
 assert.throws(()=>knowledge(a,'p0','Blender 建模','餐桌',['a3']))
 assert.throws(()=>knowledge(a,'p0','设计方案','茶室',['a4']))
})
test('更换提供方、移除引用与发布新版不改旧输入和历史；正式采纳需复核',()=>{
 let a=attach('a1'),v=a.assets[1]
 a=act('job',{project:'p0',purpose:'设计方案',goal:'方案'},a)
 const job=a.jobs[0],snap=structuredClone(job.packet)
 a=act('asset',{...v,type:'asset',prev:v.id,ver:'04',path:'新目录',file:''},a)
 a=act('unlink',{project:'p0',asset:v.id},a)
 for(const provider of ['模型 A','模型 B'])a=act('answer',{job:job.id,answer:'新稿',provider},a)
 assert.deepEqual(a.jobs[0].packet,snap);assert.equal(a.jobs[0].runs.length,2);assert(localOutline(snap).includes('v03'));assert.equal(a.notes.length,0)
 assert.throws(()=>act('adopt',{job:job.id,note:'采用'},a))
 a=act('adopt',{job:job.id,note:'仅采用材料组合',confirm:true},a)
 assert.equal(a.notes.length,1);assert.throws(()=>act('answer',{job:job.id,provider:'A',answer:'覆盖'},a))
})
test('空空间建项目、归档并重新开启，不生成虚构员工',()=>{
 let a=act('project',{name:'新项目',category:'平层',style:'自然',size:88,phase:'设计深化',brief:'需求',owner:'self',next:'',palette:'',art:0},emptyState())
 const id=a.projects[0].id
 a=act('deliver',{project:id,summary:'留白'},a);assert.equal(a.projects[0].closed,d)
 a=act('reopen',{project:id},a);assert(!a.projects[0].closed);assert.equal(a.people.length,0)
})
test('本地样例 OBJ 顶点、面和毫米平面示例完整',()=>{
 const obj=samples['table.obj'].split('\n');assert.equal(obj.filter(l=>l.startsWith('v ')).length,48)
 assert.equal(obj.filter(l=>l.startsWith('f ')).length,30);assert.equal(samples['dining.dxf'].split('LINE').length-1,28)
 const vertices=obj.filter(l=>l.startsWith('v ')).map(l=>l.slice(2).split(' ').map(Number))
 assert.deepEqual([0,1,2].map(i=>Math.max(...vertices.map(v=>v[i]))-Math.min(...vertices.map(v=>v[i]))),[2,.9,.75])
})
test('ZIP 只接受本地生成的文件名，不带外部目录',async()=>{
 assert.throws(()=>archive([['../demo.obj','abc']]))
 const bytes=await archive(Object.entries(samples)).arrayBuffer();assert.equal(new DataView(bytes).getUint32(0,true),0x04034b50)
})
test('两种文本响应按协议取值，不使用外网',async()=>{
 const model={id:'local',model:'sample',url:'http://127.0.0.1:19110/mock'}
 let n=0
 for(const protocol of ['chat','ollama']){
  const v=await callProvider({...model,protocol},'mock',async(url,req)=>{n++;const body=JSON.parse(req.body);assert.equal(body.messages[0].content,'mock');assert.equal(body.stream,false);return {ok:true,json:async()=>protocol==='chat'?{choices:[{message:{content:'ok'}}]}:{message:{content:'ok'}}}})
  assert.equal(v,'ok')
 }
 assert.equal(n,2)
})
test('模型失败只报错，不切换外部服务',async()=>{
 let count=0
 await assert.rejects(callProvider({url:'http://127.0.0.1:19110/mock'},'mock',async()=>{count++;return {ok:false}}))
 assert.equal(count,1)
})
test('已核实的联系可以接续，禁止将其他工作当作联系办结',()=>{
 const cmd={id:'t0',next:'到场验收',note:'双方已确认',confirm:true,nextAppt:shift(d,2),nextDue:shift(d,1)}
 const r=act('book',cmd)
 assert.equal(r.tasks[0].appt,shift(d,2));assert.equal(r.tasks[1].finished,d)
 assert.throws(()=>act('book',{...cmd,id:'t1'}))
 assert.throws(()=>act('book',{...cmd,confirm:false}))
 assert.throws(()=>act('book',{...cmd,nextDue:shift(d,3)}))
})
test('风格参考色号可追溯，模型输入排除未选项',()=>{
 const a=attach('a1','p0',attach('a0'))
 const pkt=knowledge(a,'p0','设计方案','设计依据',['a0'])
 assert.equal(pkt.sources[0].colors.length,5);assert.equal(pkt.sources.length,1)
 assert.throws(()=>act('asset',{...s.assets[0],type:'asset',colors:'格式错误',ver:'08'}))
})
