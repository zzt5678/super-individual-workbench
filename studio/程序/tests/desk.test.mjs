import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {app,brandInput} from '../src/server.mjs'
import {openStore} from '../src/store.mjs'
import {openJournal} from '../src/desk/journal.mjs'
import {profileManager,parseProfile,validate,colors} from '../src/desk/profile.mjs'
import {parseLocal} from '../src/desk/actions.mjs'
import {personalClients} from '../src/desk/partner.mjs'
import {engine} from '../src/desk/engine.mjs'
import {uid} from '../src/desk/link.mjs'
const day='2026-12-26'
const fresh=t=>{
 const dir=mkdtempSync(join(tmpdir(),'test-desk-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 return dir
}
const request=(text,mode='builtin',thread=uid())=>({id:uid(),text,thread,mode,tab:'chat'})
function make(t,options={}){
 const folder=fresh(t),store=openStore(folder),journal=openJournal(folder),seen=[],thread=uid()
 const link={until:Date.now()+40000,send:async(input,delta,signal)=>{
  seen.push(input)
  if(input.text==='慢请求')await delay(20000,null,{signal})
  if(input.text==='提案')return {number:seen.length,end:{tool:'preferences',args:{name:'待核名'}}}
  if(input.text==='非法')return {number:seen.length,end:{tool:'preferences',args:{code:'unknown'}}}
  delta('响应 '+seen.length);return {number:seen.length,end:{finished:true}}
 }}
 const gateway={tokens:{list:()=>[]}}
 const desk=engine({journal,store,link,profile:profileManager,brandInput,gateway,...options})
 t.after(async()=>{await desk.close();store.close()})
 const run=async(text,m='builtin',th=thread)=>{const r=desk.send(request(text,m,th),day);return desk.waitFor(r.id)}
 const command=(op,id,value='')=>desk.command({op,id,value},day)
 return {desk,run,seen,store,journal,thread,command}
}
test('一句话设好门店并撤销。真实品牌值和专业视图共用，改色不抹掉标志',async t=>{
 const a=make(t)
 a.store.setSetting('brand',{logo:'data:image/png;base64,AA==',name:'原名'})
 const r=await a.run('我们是汽修店，叫样例店，主色改成墨绿，字大一点，员工改成师傅')
 assert.equal(r.stage,'done');assert.deepEqual(r.changed,{industry:'汽修店',name:'样例店',accent:'#326352',size:'大号',staff:'师傅'})
 assert.equal(a.store.setting('brand').name,'样例店')
 assert.ok(a.store.setting('brand').logo)
 a.command('undo',r.id)
 assert.equal(a.desk.profile.read().name,'原名');assert.equal(a.desk.profile.read().staff,'员工')
 assert.throws(()=>a.command('undo',r.id),/stale/)
 assert.equal(a.seen.length,0)
})
test('否定、询问、例子不擅自写设置，色值验证，先追问后执行',async t=>{
 const a=make(t)
 for(const s of ['不要把店名改成新城','比如店名改成四季，这样行吗？','怎么设置主色','帮我写一段文字：店名改成晴天'])assert.equal(parseProfile(s),null)
 assert.throws(()=>validate({accent:'#ffffff'}),/color/)
 assert.throws(()=>validate({token:'abc'}),/bad-setting/)
 for(const accent of Object.values(colors))validate({accent})
 await a.run('改店名')
 assert.equal((await a.run('向阳生鲜')).changed.name,'向阳生鲜')
 assert.equal((await a.run('改成小菜园')).changed.name,'小菜园')
 assert.equal((await a.run('以后叫我红总，回复详细一点')).changed.style,'详细')
 assert.equal(a.desk.profile.read().home,'工作台')
 assert.equal((await a.run('默认打开对话')).changed.home,'对话')
 assert.equal((await a.run('默认打开今天')).changed.home,'工作台')
 assert.equal(a.seen.length,0)
})
test('异步确认不越过后来手工设置；同一确认不能执行两次',async t=>{
 const a=make(t)
 const r=await a.run('提案')
 assert.equal(r.stage,'review')
 assert.equal(a.desk.profile.read().name,'')
 assert(!r.proposal)
 a.store.setSetting('brand',{name:'后来手改'})
 a.command('confirm',r.id)
 assert.equal((await a.desk.waitFor(r.id)).stage,'failed')
 assert.equal(a.desk.profile.read().name,'后来手改')
 const b=await a.run('提案')
 a.command('confirm',b.id);a.command('confirm',b.id)
 await a.desk.waitFor(b.id)
 assert.equal(a.desk.profile.read().name,'待核名')
 const p=await a.run('非法')
 assert.equal(p.stage,'failed')
})
test('任务能写回今天和项目，重复投递不重复写，完成后清单更新',async t=>{
 const a=make(t)
 const req=request('记个待办 明天跟客户对账')
 const r=a.desk.send(req,day)
 a.desk.send(req,day)
 const result=await a.desk.waitFor(r.id)
 assert.equal(result.stage,'done',result.note)
 assert.match(result.reply,/2026-12-27/)
 assert.equal(a.desk.send(req,day).id,req.id)
 assert.throws(()=>a.desk.send({...req,text:'换名字'},day),/conflict/)
 await a.run('记个待办 明天跟客户对账')
 assert.equal(a.store.get('private',day).office.jots.length,1)
 assert.match((await a.run('今天有哪些事要做？')).reply,/跟客户对账/)
 await a.run('把跟客户对账标为完成')
 assert.doesNotMatch((await a.run('今天有哪些事要做？')).reply,/跟客户对账/)
 await a.run('新建工单 刹车检修')
 assert.match((await a.run('查看项目')).reply,/刹车检修/)
 assert.equal(a.seen.length,0)
})
test('上下文只带本轮对话历史，不串线程，不发送本地资料或密钥',async t=>{
 const a=make(t)
 await a.run('先说一个词');await a.run('记个待办 机密客户');await a.run('再说一次')
 assert.deepEqual(a.seen[1].history,[{question:'先说一个词',answer:'响应 1'}])
 await a.run('别的事','builtin',uid());assert.equal(a.seen.at(-1).history.length,0)
 assert.throws(()=>a.desk.send(request('sk-'+'x'.repeat(30)),day),/blocked/)
 await a.run('只用我的AI');assert.equal(a.desk.view(a.thread).mode,'own')
 await a.run('拟通知','own')
 assert.throws(()=>a.desk.send(request('旧页面尝试'),day),/conflict/)
 assert.equal(a.seen.length,3)
})
test('停止有响应，不自动重试被取消的请求，下一轮可正常继续',async t=>{
 const a=make(t),req=request('慢请求','builtin',a.thread)
 const r=a.desk.send(req,day)
 await delay(2)
 assert.throws(()=>a.desk.send(request('插话','builtin',a.thread),day),/busy/)
 a.command('cancel',r.id)
 assert.equal((await a.desk.waitFor(r.id)).stage,'cancelled')
 assert.equal(a.desk.send(req,day).stage,'cancelled')
 assert.equal((await a.run('继续下一项')).stage,'done')
 assert.equal(a.seen.length,2)
})
test('只用自己的 AI 不调用内置模型。协作可复制、手动交回，结果不随下一轮上传',async t=>{
 const a=make(t)
 const r=await a.run('给客户写开业通知','own')
 assert.equal(r.stage,'handoff');assert.equal(a.seen.length,0)
 a.command('paste',r.id,'来自外部的答复')
 assert.equal(a.desk.turn(r.id).partner,'来自外部的答复')
 const next=await a.run('下周运营策划','duo')
 assert.equal(next.stage,'handoff');assert.match(next.handoff,/响应 1/);assert.equal(a.seen.length,1)
 assert.equal(a.seen[0].mode,'collaborate')
 a.command('paste',next.id,'外部答复2')
 await a.run('普通对话')
 assert.equal(a.seen.at(-1).history.length,0)
})
test('外部处理端只领指定任务，领取超时、取消、撤权、重复提交都能区分', t=>{
 const dir=fresh(t);let time=Date.now()
 const j=openJournal(dir,()=>time);t.after(()=>j.close())
 const t1={name:'A',id:'one',space:'private',scope:'process',projects:[]}
 const t2={...t1,id:'two'},q={list:()=>({jobs:[],counts:{total:0}})}
 const r=j.add('起草通知',uid(),uid(),'own').turn
 Object.assign(r,{stage:'assigned',target:t1.id,handoff:'只交代这条'});j.save(r)
 const aq=j.queueFor(q,t1),bq=j.queueFor(q,t2),id='desk:'+r.id
 assert.equal(aq.list().jobs.length,1);assert.equal(bq.list().jobs.length,0)
 assert.throws(()=>bq.take(id))
 const old=aq.take(id)
 time+=901000
 assert.throws(()=>aq.finish(id,{...old.finish,text:'过期'}))
 const current=aq.take(id)
 assert.throws(()=>aq.finish(id,{...old.finish,text:'旧答复'}))
 assert.equal(aq.finish(id,{...current.finish,text:'有效答复'}).duplicate,false)
 assert.equal(aq.finish(id,{...current.finish,text:'重复'}).duplicate,true)
 assert.equal(j.fetch(r.id).partner,'有效答复')
 assert.equal(j.queueFor(q,{...t1,projects:['p1']}),q)
 assert.equal(j.queueFor(q,{...t1,disabled:true}),q)
})
test('重开后中断任务不自动重跑，保留已完成对话',t=>{
 const root=fresh(t),thread=uid(),j=openJournal(root)
 const r=j.add('临时任务',thread,uid(),'builtin').turn
 const d=j.add('完成',thread,uid(),'builtin').turn
 j.save({...d,stage:'done',reply:'结果'});j.close()
 const k=openJournal(root);t.after(()=>k.close())
 assert.equal(k.fetch(r.id).stage,'interrupted')
 assert.equal(k.fetch(d.id).reply,'结果')
})
test('只在点击指定外部 AI 后才运行，使用虚构传输，不探测登录态',async t=>{
 const home=fresh(t),path=join(home,'.local','bin')
 mkdirSync(path,{recursive:true})
 writeFileSync(join(path,'codex'),'#!/bin/false\n',{mode:0o700})
 let sends=0
 const clients=personalClients({home,env:{API_KEY:'hidden',LANG:'zh_CN.UTF-8'},transport:async(m,input,opts)=>{
  assert.equal(m.kind,'cli-codex');assert.equal(opts.env.API_KEY,undefined);assert.match(input.messages[0].content,/开业/)
  sends++;return {text:'测试文本'}
 }})
 const a=make(t,{personal:clients})
 const d=await a.run('开业文案','own')
 assert.equal(sends,0)
 a.command('personal',d.id,'cli-codex')
 assert.equal((await a.desk.waitFor(d.id)).partner,'测试文本')
 assert.equal(a.seen.length,0);assert.equal(sends,1)
})
test('试用到期后只保留自己的 AI 和本机操作，不得自动付费',async t=>{
 const a=make(t,{link:{until:Date.now()-20000,send:()=>assert.fail('paid request')}})
 assert.equal(a.desk.view(a.thread).mode,'own')
 assert.equal((await a.run('我想写一份通知','own')).stage,'handoff')
 assert.equal((await a.run('把工作台名字改为河畔','own')).changed.name,'河畔')
 assert.throws(()=>a.command('mode','','builtin'),/expired/)
})

test('跨步骤任务 · 真实项目与两条待办落库，重投和重复描述均不重复建档',async t=>{
 const a=make(t),text='给样例店建项目，明天提醒我跟进报价，后天提醒我确认交期，然后告诉我建好了什么'
 const req=request(text,'own',a.thread)
 const first=a.desk.send(req,day)
 assert.equal(a.desk.send(req,day).id,first.id)
 const r=await a.desk.waitFor(first.id)
 assert.equal(r.stage,'done',r.note||r.reply)
 assert.equal(r.verified,3)
 const s=a.store.get('private',day)
 assert.equal(s.projects[0].name,'样例店')
 assert.deepEqual(s.tasks.map(t=>[t.title,t.due,t.owner,t.project]),[['确认交期','2026-12-28','self',r.projectId],['跟进报价','2026-12-27','self',r.projectId]])
 assert.equal(a.store.journal('private',{}).length,1)
 assert.match((await a.run(text,'own')).reply,/没有重复添加/)
 assert.equal(a.store.get('private',day).tasks.length,2)
 assert.equal(a.seen.length,0)
 assert.match((await a.run('查看这个项目的进度','own')).reply,/确认交期/)
 assert.match((await a.run('把这个项目的跟进报价改到后天','own')).reply,/12-28/)
 assert.match((await a.run('把这个项目的跟进报价标为完成','own')).reply,/已办完/)
 assert.match((await a.run('查看样例店项目进度','own')).reply,/已完成 1 项/)
})
test('组合任务 · 无效日期、未识别尾句、冲突或否定均不能部分写入',async t=>{
 const a=make(t)
 for(const text of ['新建项目青禾，2026-02-30提醒我复尺','给青禾建项目，然后直接发给客户','不要给青禾建项目，明天提醒我复尺','新建项目青禾，明天提醒我复尺，后天提醒我复尺','给青禾建项目，明天下午3点提醒我交稿','假设我给青禾建项目，明天提醒我确认']){
  const r=await a.run(text,'own')
  assert.equal(a.store.rev('private'),0,JSON.stringify({text,r}))
  assert.ok(!r.verified)
 }
})
test('执行取消与事务验证失败都不会留下半个项目',async t=>{
 const a=make(t)
 const r=a.desk.send(request('给青禾建项目，明天提醒我复尺','own'),day)
 a.command('cancel',r.id)
 assert.equal((await a.desk.waitFor(r.id)).stage,'cancelled')
 const commit=a.store.commit
 a.store.commit=(space,b,s,opts)=>commit(space,b,s,{...opts,verify(){throw Error('write')}})
 assert.equal((await a.run('给青禾建项目，明天提醒我复尺','own')).stage,'failed')
 assert.equal(a.store.rev('private'),0)
 assert.equal(a.store.journal('private',{}).length,0)
})
test('模型计划需核对，确认时遇到版本冲突不覆盖，非法动作不执行',async t=>{
 let op='todo'
 const a=make(t,{link:{until:Date.now()+60000,send:async()=>({end:{tool:'plan',args:{steps:[{kind:'project',title:'样例店'},{kind:op,title:'核价',project:'样例店',due:'明天'}]}}})}})
 const r=await a.run('替我安排报价流程')
 assert.equal(r.stage,'review');assert.match(r.review,/核价/)
 assert.equal(a.store.rev('private'),0)
 await a.run('新建项目青禾','own')
 assert.throws(()=>a.command('confirm',r.id),/stale/)
 const retry=await a.run('安排该流程')
 a.command('confirm',retry.id)
 const done=await a.desk.waitFor(retry.id)
 assert.equal(done.stage,'done',done.note)
 assert.equal(a.store.get('private',day).tasks[0].title,'核价')
 op='shell'
 assert.equal((await a.run('未知操作')).stage,'failed')
})
test('检查点 · 仅在同一空间、请求和修订确实提交后恢复成功回执',async t=>{
 const folder=fresh(t),store=openStore(folder),journal=openJournal(folder),thread=uid(),id=uid(),other=uid()
 for(const key of [id,other]){
  const {turn}=journal.add('操作',thread,key,'own')
  turn.checkpoint={revision:1,result:{verified:1,reply:'已核对'}}
  journal.save(turn)
 }
 store.apply('private',{type:'o-project',name:'示例单'},{on:day,cid:id,actor:'agent:本机助手',via:'对话'})
 journal.close()
 const desk=engine({store,journal:openJournal(folder),brandInput,gateway:{tokens:{list:()=>[]}}})
 t.after(async()=>{await desk.close();store.close()})
 assert.equal(desk.turn(id).stage,'done')
 assert.equal(desk.turn(other).stage,'interrupted')
 assert.equal(store.rev('private'),1)
})
test('我的 AI · 仅显式选择后拟计划，修正一次，预览确认后由平台写入',async t=>{
 const calls=[]
 const personal={list:()=>[{value:'demo',label:'模拟助手'}],ask:async(k,q)=>{
  calls.push(q)
  return calls.length===1?'{"steps":[{"kind":"shell","title":"非法"}]}':JSON.stringify({steps:[{kind:'project',title:'开业'},{kind:'todo',project:'开业',title:'核对物料',due:'2026-12-30'}]})
 }}
 const a=make(t,{personal})
 await a.run('记个待办 私有信息','own')
 const r=await a.run('把开业的准备工作拆成步骤','own')
 assert.equal(calls.length,0)
 a.command('plan',r.id,'demo')
 const review=await a.desk.waitFor(r.id)
 assert.equal(review.stage,'review')
 assert.equal(calls.length,2)
 assert.ok(calls.every(s=>s.includes('开业的准备工作')&&!s.includes('私有信息')))
 assert.equal(a.store.get('private',day).projects.length,0)
 a.command('confirm',r.id)
 assert.equal((await a.desk.waitFor(r.id)).verified,2)
 assert.equal(a.store.get('private',day).tasks[0].due,'2026-12-30')
 assert.equal(a.store.get('private',day).projects.length,1)
 assert.equal(a.command('confirm',r.id).stage,'done')
 assert.equal(a.store.get('private',day).tasks.length,1)
})
test('我的 AI · 计划未知动作、夹带额外字段都不执行，普通答复不解析成工作台写入',async t=>{
 const personal={list:()=>[{value:'demo',label:'模拟助手'}],ask:async()=>JSON.stringify({steps:[{kind:'project',title:'误建',extra:true}]})}
 const a=make(t,{personal}),r=await a.run('帮我拆一下这件事','own')
 a.command('plan',r.id,'demo')
 assert.equal((await a.desk.waitFor(r.id)).stage,'failed')
 const s=await a.run('起草通知','own')
 a.command('personal',s.id,'demo')
 assert.equal((await a.desk.waitFor(s.id)).stage,'done')
 assert.equal(a.store.rev('private'),0)
})
test('自然表达和缺参 · 没有项目名先问，收到名称后给预览，不写空项目或数字占位名',async t=>{
 const a=make(t)
 const r=await a.run('请帮我创建一个项目','own')
 assert.equal(r.stage,'clarify')
 assert.equal(a.store.rev('private'),0)
 const draft=await a.run('叫清河','own')
 assert.equal(draft.stage,'review')
 a.command('confirm',draft.id)
 await a.desk.waitFor(draft.id)
 assert.equal(a.store.get('private',day).projects[0].name,'清河')
 const y=await a.run('请帮我创建一个名为“样例店”的项目，并设置一个明天回访客户的待办','own')
 assert.equal(y.verified,2,y.note||y.reply)
 const x=await a.run('创建一个项目叫做新星，安排两条任务，明天跟进，后天确认','own')
 assert.equal(x.verified,3,x.note||x.reply)
 const rev=a.store.rev('private')
 const z=await a.run('给中原建项目，安排三条任务，明天跟进，后天确认','own')
 assert.equal(z.stage,'clarify')
 assert.equal(a.store.rev('private'),rev)
 assert.match((await a.run('今天的待办有哪些？','own')).reply,/回访客户/)
})
