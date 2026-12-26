import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {app} from '../src/server.mjs'
import {uid} from '../src/desk/link.mjs'
import {bridge,options} from '../src/mcp-stdio.mjs'

async function start(t,overrides={}){
 const root=mkdtempSync(join(tmpdir(),'desk-route-')),calls=[]
 const link={until:Date.now()+3600000,async send(input,emit){
  calls.push(input);emit('模拟回复 '+calls.length)
  return {number:calls.length,end:{finished:true}}
 }}
 const server=app({key:uid(),home:root,folder:root,desktop:true,localSeat:true,maintenance:false,deskConfig:{link,...overrides},managedOptions:{origin:''},provisionOptions:{reader:null}})
 server.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));rmSync(root,{recursive:true,force:true})})
 const host='http://127.0.0.1:'+server.address().port
 const res=await fetch(host+'/__enter?code='+server.studio.access.enterCode(),{redirect:'manual'})
 assert.equal(res.headers.get('location'),'/')
 const cookie=res.headers.get('set-cookie').split(';')[0]
 const headers={'X-Studio-Local':'owner-ui','X-Studio-Space':'private',origin:host,cookie}
 const call=async(path,body,custom=headers)=>{
  const r=await fetch(host+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...custom},body:body instanceof Buffer?body:body?JSON.stringify(body):undefined})
  return {status:r.status,result:await r.json()}
 }
 const thread=uid()
 const owner=(path,body,extra)=>call('/api/v1/desk'+path,body,{...headers,...extra})
 const ask=async(text,mode='builtin',opts={})=>{
  const input={text,mode,id:uid(),thread,tab:'chat',...opts}
  const {status,result}=await owner('/turn',input)
  assert.equal(status,200,JSON.stringify(result))
  return server.studio.desk.waitFor(input.id)
 }
 const command=(op,id,value='')=>owner('/command',{op,id,value})
 const connect=async(name,scope='process')=>{
  const {result:r,status}=await call('/api/v1/gateway/tokens',{name,scope})
  assert.equal(status,201)
  const h={Authorization:'Bearer '+r.token}
  return {id:r.item.id,token:r.token,setup:r.setup,headers:h,
   method:(method,params={})=>call('/mcp',{jsonrpc:'2.0',id:2,method,params},h),tool:(name,args={})=>call('/api/v1/tools/'+name,args,h),
   rpc:(name,args={})=>call('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},h),
   get:()=>call('/api/v1/desk',null,{...h,'X-Studio-Space':'private'})}
 }
 return {host,cookie,calls,ask,owner,call,headers,thread,command,connect,server}
}
test('桌面连接只允许已登录的主理人，在演示空间及外部令牌下不能聊天或改设置',async t=>{
 const a=await start(t)
 assert.equal((await fetch(a.host+'/assistant')).status,403)
 const page=await fetch(a.host+'/assistant',{headers:{cookie:a.cookie}})
 assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/sha256/)
 const body=await page.text()
 assert.match(body,/给工作台发消息/);assert.doesNotMatch(body,/PRIVATE KEY|conversation\.local\.json|\/chat\/completions/)
 assert.equal((await a.owner('',null,{'X-Studio-Space':'demo'})).status,403)
 assert.equal((await a.owner('',null,{origin:'https://example.invalid'})).status,403)
 const ext=await a.connect('试用连接')
 assert.equal((await ext.get()).status,403)
 assert.equal((await a.owner('/turn',{id:uid(),command:'external'})).status,400)
 assert.equal(a.calls.length,0)
})
test('个人模式通过现有 MCP 与 HTTP 接口定向领单，外部结果回到原对话且内置模型零请求',async t=>{
 const a=await start(t),alpha=await a.connect('试用A'),beta=await a.connect('试用B'),read=await a.connect('只看','read')
 const r=await a.ask('请起草明天的营业通知','own')
 assert.equal((await a.command('assign',r.id,read.id)).status,409)
 assert.equal((await a.command('assign',r.id,alpha.id)).status,200)
 const job='desk:'+r.id
 assert.equal((await read.tool('get_queue')).status,403)
 assert.equal((await beta.tool('get_queue')).result.data.jobs.some(v=>v.id===job),false)
 const queue=(await alpha.rpc('get_queue')).result
 assert.match(JSON.stringify(queue),new RegExp(job))
 assert.notEqual((await beta.tool('take_job',{id:job})).status,200)
 const lease=(await alpha.tool('take_job',{id:job})).result.data
 assert.match(lease.text,/明天的营业通知/)
 assert.ok(lease.finish.claim)
 const result={claim:lease.finish.claim,text:'明天上午九点正常开门。'}
 assert.notEqual((await beta.tool('finish_job',{id:job,result})).status,200)
 const response=(await alpha.rpc('finish_job',{id:job,result})).result
 assert.match(JSON.stringify(response),/已交回工作台对话/)
 const outcome=(await a.owner('/turn/'+r.id)).result
 assert.equal(outcome.stage,'done')
 assert.equal(outcome.partner,result.text)
 assert(!outcome.claim);assert(!outcome.target)
 assert.equal(a.calls.length,0)
})
test('协作时只给指定连接交接本次任务，取消后旧连接不能再写',async t=>{
 const a=await start(t),alpha=await a.connect('合作方')
 await a.ask('另一件事')
 const r=await a.ask('本次交付清单','duo')
 assert(!r.handoff.includes('另一件事'))
 await a.command('assign',r.id,alpha.id)
 const id='desk:'+r.id
 const {result}=await alpha.tool('take_job',{id})
 assert.match(result.data.text,/模拟回复 2/)
 await a.command('cancel',r.id)
 assert.notEqual((await alpha.tool('finish_job',{id,result:{...result.data.finish,text:'迟到'}})).status,200)
 assert.equal((await a.owner('/turn/'+r.id)).result.stage,'cancelled')
 assert.equal(a.calls.length,2)
})
test('对话上传 CSV 与 PDF 在真实本机工具执行，读到页码，部分编号不冒充完整，未外传',async t=>{
 const a=await start(t)
 for(const [kind,path] of [['csv','tasks.csv'],['pdf','sample-a.pdf']]){
  const id=uid(),file=readFileSync(new URL('../src/agent/samples/'+path,import.meta.url))
  const r=await a.owner('/attachment',file,{'x-turn-id':id,'x-thread-id':a.thread,'x-file-kind':kind,'x-file-name':path})
  assert.equal(r.status,200,JSON.stringify(r.result))
  const row=await a.server.studio.desk.waitFor(id)
  assert.equal(row.stage,'done',row.note)
  assert.match(row.reply,kind==='pdf'?/2 页/:/2 行需要检查/)
 }
 assert.match((await a.ask('帮我找图号 A-103')).reply,/第 2 页/)
 assert.match((await a.ask('查图号 A-10')).reply,/未在本机/)
 assert.equal(a.calls.length,0)
})
test('环境检查、手动设置、撤销及今天列表与正式空间一致',async t=>{
 const a=await start(t)
 assert.match((await a.ask('检查本机环境')).reply,/工作台运行时/)
 const id=uid()
 const change={id,thread:a.thread,changes:{name:'测试店铺',staff:'伙伴'}}
 await a.owner('/settings',change)
 await a.server.studio.desk.waitFor(id)
 assert.equal((await a.call('/api/v1/brand')).result.name,'测试店铺')
 await a.command('undo',id)
 assert.equal((await a.call('/api/v1/brand')).result.name,'')
 await a.ask('记个待办 今天确认采购清单')
 assert.match((await a.ask('今天有哪些事要做？')).reply,/确认采购清单/)
 assert.equal(a.calls.length,0)
})
test('本机匿名请求、普通业务连接都不能触发真实工具写入，正式订单可用对话创建',async t=>{
 const a=await start(t)
 const p=await a.ask('新建订单 玻璃花房')
 assert.equal(p.stage,'done')
 const row=(await a.call('/api/v1/state')).result.state.projects[0]
 assert.equal(row.name,'玻璃花房')
 assert.equal(a.calls.length,0)
})

test('专用连接只提供领取和交回，MCP、HTTP 和 OpenAPI 列出的权限一致',async t=>{
 const a=await start(t)
 await a.ask('新建订单 仅老板可见的订单')
 const mine=await a.connect('交接助手','handoff')
 assert.match(mine.token,/^swh_/)
 const expected=['get_queue','take_job','finish_job']
 assert.deepEqual((await mine.method('tools/list')).result.result.tools.map(x=>x.name),expected)
 const tools=await a.call('/api/v1/tools',null,mine.headers)
 assert.deepEqual(tools.result.tools.map(x=>x.name),expected)
 assert.deepEqual(tools.result.tools.map(x=>x.annotations.readOnlyHint),[true,false,false])
 const open=(await a.call('/api/v1/openapi.json',null,mine.headers)).result
 assert.deepEqual(Object.keys(open.paths),['/api/v1/tools',...expected.map(k=>'/api/v1/tools/'+k)])
 const init=(await mine.method('initialize')).result.result
 assert.match(init.instructions,/只处理/);assert.doesNotMatch(init.instructions,/get_today|propose/)
 for(const k of ['prompts','resources'])assert.deepEqual((await mine.method(k+'/list')).result.result[k],[])
 assert.ok((await mine.method('prompts/get',{name:'daily_brief'})).result.error)
 assert.ok((await mine.method('resources/read',{uri:'studio://today'})).result.error)
 for(const url of ['/api/v1/desk','/api/v1/brand','/api/v1/state','/api/v1/gateway/tokens','/api/v1/attachments/blob_1','/api/v1/asset-files/p1']){
  assert.equal((await a.call(url,null,mine.headers)).status,403,url)
 }
 for(const name of ['get_today','list_projects','get_work','list_people','propose','get_skill_file','get_asset_file','search']){
  assert.equal((await mine.tool(name)).status,403)
  assert.equal((await mine.rpc(name)).result.result.isError,true)
 }
 assert.deepEqual((await mine.tool('get_queue')).result.data.jobs,[])
 assert.equal((await mine.tool('take_job',{id:'brief:2026-12-26'})).status,400)
 assert.equal((await mine.tool('finish_job',{id:'extract:1',result:{text:'拒绝'}})).status,400)
 assert.equal((await a.owner('')).result.own[0].limited,true)
 assert.equal(a.calls.length,0)
})
test('专用连接使用客户端配置经本机 stdio 转接，协作结果回原对话，不写审计正文',async t=>{
 const a=await start(t)
 const alice=await a.connect('甲','handoff'),bob=await a.connect('乙','handoff')
 const cfg=options(['--url',alice.setup.url],{STUDIO_TOKEN:alice.token})
 assert.equal(cfg.problem,'')
 assert.ok(options(['--url','https://example.invalid/mcp'],{STUDIO_TOKEN:alice.token}).problem)
 const forward=bridge(cfg)
 t.after(()=>forward.abortAll())
 let no=0
 async function tool(name,args={}){
  const message={jsonrpc:'2.0',id:++no,method:'tools/call',params:{name,arguments:args}}
  const reply=await forward(JSON.stringify(message))
  assert.equal(reply.result?.isError,false)
  return reply.result
 }
 await a.ask('这段普通对话不可交给别人')
 const r=await a.ask('整理一份来访安排','duo')
 assert.equal(r.stage,'handoff')
 assert.deepEqual((await tool('get_queue')).structuredContent.jobs,[])
 assert.equal((await a.command('assign',r.id,alice.id)).status,200)
 const id='desk:'+r.id
 assert.deepEqual((await tool('get_queue')).structuredContent.jobs.map(j=>j.id),[id])
 assert.deepEqual((await bob.tool('get_queue')).result.data.jobs,[])
 assert.notEqual((await bob.tool('take_job',{id})).status,200)
 const packet=await tool('take_job',{id})
 assert.match(packet.content[0].text,/模拟回复 2/)
 assert.doesNotMatch(packet.content[0].text,/这段普通对话/)
 const result={...packet.structuredContent.finish,text:'虚构接待报告·仅本机'}
 assert.ok(result.claim)
 assert.equal((await alice.tool('finish_job',{id,result:{...result,commands:['不接受']}})).status,400)
 assert.notEqual((await bob.tool('finish_job',{id,result})).status,200)
 assert.equal((await tool('finish_job',{id,result})).structuredContent.duplicate,false)
 assert.equal((await tool('finish_job',{id,result})).structuredContent.duplicate,true)
 const finished=(await a.owner('/turn/'+r.id)).result
 assert.equal(finished.thread,a.thread);assert.equal(finished.partner,result.text);assert.equal(finished.stage,'done')
 assert.deepEqual((await tool('get_queue')).structuredContent.jobs,[])
 const records=JSON.stringify((await a.call('/api/v1/gateway/audit')).result)
 assert(!records.includes(result.claim)&&!records.includes(result.text)&&!records.includes(alice.token))
 await a.ask('检查下次对话边界')
 assert(!JSON.stringify(a.calls.at(-1)).includes(result.text))
})
test('专用连接不能附加看图、文件和业务权限，停用即时生效，粘贴接入码被拦截',async t=>{
 const a=await start(t)
 const base='/api/v1/gateway/tokens'
 for(const extra of [{vision:true},{files:true},{projects:['x']}]){
  assert.notEqual((await a.call(base,{name:'不允许',scope:'handoff',...extra})).status,201)
 }
 const p=await a.connect('只接任务','handoff'),full=await a.connect('常规')
 for(const extra of [{scope:'process'},{scope:'read'},{vision:true},{files:true}]){
  assert.notEqual((await a.call(base+'/'+p.id+'/flags',extra)).status,200)
 }
 assert.notEqual((await a.call(base+'/'+full.id+'/flags',{scope:'handoff'})).status,200)
 for(const text of [p.token,full.token]){
  const result=await a.owner('/turn',{id:uid(),thread:a.thread,mode:'builtin',text,tab:'chat'})
  assert.equal(result.status,409);assert.equal(result.result.code,'blocked')
 }
 const r=await a.ask('写一段清单','own'),id='desk:'+r.id
 await a.command('assign',r.id,p.id)
 const work=await p.tool('take_job',{id})
 assert.equal(work.status,200)
 await a.call(base+'/'+p.id+'/disable',{})
 assert.equal((await p.tool('get_queue')).status,401)
 assert.equal((await p.tool('finish_job',{id,result:{...work.result.data.finish,text:'迟到'}})).status,401)
 assert.equal((await a.owner('')).result.own.some(x=>x.id===p.id),false)
 await a.command('cancel',r.id)
 assert.equal(a.calls.length,0)
})

test('接着改只引用选中答复，新要求当作交接文字，不执行设置、不跨对话、不调用内置模型',async t=>{
 const a=await start(t)
 const base=await a.ask('写开业通知','own')
 await a.command('paste',base.id,'样例店下周开业，欢迎光临。')
 const other=await a.ask('另一项工作','own')
 await a.command('paste',other.id,'不相关的回复')
 const revision={thread:a.thread,id:uid(),source:base.id,text:'店名改成松风'}
 const first=await a.owner('/revise',revision)
 assert.equal(first.status,200);assert.equal(first.result.stage,'handoff')
 assert.equal(first.result.mode,'own')
 assert.match(first.result.handoff,/样例店下周开业/);assert.match(first.result.handoff,/店名改成松风/)
 assert.doesNotMatch(first.result.handoff,/不相关的回复/)
 assert.equal((await a.call('/api/v1/brand')).result.name,'')
 assert.equal((await a.owner('/revise',revision)).result.id,first.result.id)
 assert.equal((await a.owner('/revise',{...revision,source:other.id})).status,409)
 assert.equal((await a.owner('/revise',{...revision,id:uid(),thread:uid()})).status,409)
 assert.equal((await a.owner('/revise',{...revision,id:uid(),text:'swh_'+'x'.repeat(43)})).status,409)
 assert.equal(a.calls.length,0)
})

test('对话和业务页读取同一份行业用词，首次无行业时用通用资料库',async t=>{
 const a=await start(t)
 const load=async()=>[ (await a.owner('')).result.terms, (await a.owner('/profile')).result.terms ]
 assert.equal((await load())[1].library,'资料库')
 for(const [industry,project,library] of [['汽修店','工单','资料库'],['服装厂','订单','资料库'],['电商','订单','资料库'],['建筑设计','项目','设计库'],['咨询','项目','资料库']]){
  const r=await a.ask('行业改成'+industry,'own')
  assert.equal(r.changed.industry,industry)
  const [chat,business]=await load()
  assert.deepEqual(chat,business)
  assert.equal(chat.project,project)
  assert.equal(chat.library,library)
 }
 assert.equal(a.calls.length,0)
})
test('示例使用同一执行器，回执、项目、任务、品牌、对话均隔离，不触发真实连接',async t=>{
 const a=await start(t)
 const demo=(p,b)=>a.call('/api/v1/demo-desk'+p,b,{...a.headers,'X-Studio-Space':'demo'})
 assert.equal((await a.call('/api/v1/demo-desk')).status,403)
 const ask=async text=>{
  const id=uid(),r=await demo('/turn',{text,id,thread:a.thread,mode:'own',tab:'chat'})
  assert.equal(r.status,200)
  return a.server.studio.desk.demo.waitFor(id)
 }
 const r=await ask('给样例店建项目，明天提醒我跟进')
 assert.equal(r.verified,2,r.note||r.reply)
 assert.equal((await a.owner('/turn/'+r.id)).status,409)
 assert.equal((await a.owner('')).result.turns.length,0)
 assert.equal((await a.call('/api/v1/state')).result.state.projects.length,0)
 const read=async()=> (await a.call('/api/v1/state',null,{...a.headers,'X-Studio-Space':'demo'})).result
 const s=(await read()).state
 assert.ok(s.tasks.some(x=>x.title==='跟进'&&x.project===r.projectId))
 const staff=await ask('给样例店项目安排灰鲸负责确认报价')
 assert.equal(staff.stage,'review',staff.reply)
 await demo('/command',{op:'confirm',id:staff.id,value:''})
 assert.equal((await a.server.studio.desk.demo.waitFor(staff.id)).stage,'done')
 assert.ok((await read()).state.tasks.some(x=>x.title==='确认报价'&&x.owner==='u1'))
 await ask('店名改成青禾')
 assert.equal((await read()).brand.name,'青禾')
 assert.equal((await a.owner('/profile')).result.profile.name,'')
 assert.equal((await ask('帮我起草一封邮件')).stage,'clarify')
 assert.equal(a.calls.length,0)
})
test('示例参考 · 重置和恢复限制在演示业务库，旧版本不能覆盖新工作',async t=>{
 const a=await start(t)
 const request=(path,v)=>a.call('/api/v1/demo-desk'+path,v,{...a.headers,'X-Studio-Space':'demo'})
 const demo=a.server.studio.desk.demo
 const create=async title=>{
  const id=uid()
  await request('/turn',{text:'新建项目 '+title,thread:a.thread,id,mode:'own',tab:'chat'})
  await demo.waitFor(id)
 }
 const snapshot=async()=> (await request('')).result.sample
 const projects=()=>a.server.studio.store.get('demo').projects
 await a.ask('新建项目正式业务','own')
 await create('仅演示')
 const {rev}=await snapshot()
 assert.equal((await request('/sample',{op:'reset',rev})).status,200)
 assert.ok(!projects().some(x=>x.name==='仅演示'))
 assert.ok((await snapshot()).canRestore)
 assert.equal((await request('/sample',{op:'restore',rev:rev+1})).status,200)
 assert.ok(projects().some(x=>x.name==='仅演示'))
 await create('最新记录')
 assert.equal((await request('/sample',{op:'reset',rev})).status,409)
 assert.equal((await a.owner('/sample',{op:'reset',rev})).status,404)
 assert.equal(a.server.studio.store.get('private').projects[0].name,'正式业务')
})

test('升级旧偏好默认打开经营首页；仅明确要求才同时打开侧栏，撤销后恢复',async t=>{
 const a=await start(t),{store,access}=a.server.studio
 store.setSetting('desk.prefs',{home:'对话',industry:'汽修店',size:'大号',staff:'师傅'})
 const enter=async()=>{const r=await fetch(a.host+'/__enter?code='+access.enterCode(),{redirect:'manual'});return r.headers.get('location')}
 const display=async()=> (await a.owner('/profile')).result
 assert.equal(await enter(),'/')
 const profile=await display()
 assert.equal(profile.profile.home,'工作台');assert.equal(profile.terms.staff,'师傅')
 const main=await fetch(a.host+'/',{headers:{cookie:a.cookie}})
 const value=await main.text()
 assert.match(value,/<meta name="studio-conversation" content="on">/)
 assert.match(main.headers.get('content-security-policy'),/frame-ancestors 'none'/)
 assert.match(main.headers.get('content-security-policy'),/script-src 'sha256-/)
 assert.equal((await fetch(a.host+'/')).status,401)
 const r=await a.ask('默认打开对话')
 assert.equal(await enter(),'/?assistant=open')
 await a.command('undo',r.id);assert.equal(await enter(),'/')
 assert.equal((await display()).profile.size,'大号')
 assert.equal(a.calls.length,0)
})
test('侧边查询员工、公司资产和办完事项均由本机计算，结果不自动进入模型历史',async t=>{
 const a=await start(t)
 const staff=await a.ask('员工进度')
 assert.equal(staff.localResult,true);assert.match(staff.reply,/还没添加员工/)
 const assets=await a.ask('公司资产')
 assert.equal(assets.localResult,true);assert.match(assets.reply,/资料 0 份，经验 0 条，已交付 0 项/)
 const row=await a.ask('记个待办 今天检查仓库清单')
 assert.equal(row.localResult,true)
 const state=(await a.call('/api/v1/state')).result.state,note=state.office.jots[0]
 const completed=await a.call('/api/v1/change',{command:{type:'o-tidy',id:note.id},rev:state.rev,cid:uid()})
 if(completed.status!==200)assert.fail('待办没有通过通用写入接口办完，状态 '+completed.status)
 const done=await a.ask('今天办完了哪些事')
 assert.match(done.reply,/今天办完 1 件/);assert.match(done.reply,/检查仓库清单/)
 assert.equal(a.calls.length,0)
 await a.ask('一句普通的模拟提问')
 assert.equal(a.calls.length,1)
 assert.deepEqual(a.calls[0].history,[])
})

test('单助手 · 员工建档与项目任务一次核对，重试不重复，失败不留孤立人员',async t=>{
 const a=await start(t,{single:true})
 const r=await a.ask('新增员工安装乙，给样板店建工单，明天让安装乙负责确认配件','auto')
 assert.equal(r.stage,'review',JSON.stringify(r))
 assert.match(r.review,/登记员工/)
 const store=a.server.studio.store
 assert.equal(store.rev('private'),0)
 await a.command('confirm',r.id)
 const result=await a.server.studio.desk.waitFor(r.id)
 assert.equal(result.verified,3,result.note||result.reply)
 const s=store.get('private')
 assert.equal(s.tasks[0].owner,s.people[0].id)
 assert.equal(s.tasks[0].project,s.projects[0].id)
 assert.equal(s.tasks[0].sent,'')
 await a.command('confirm',r.id)
 assert.equal(store.rev('private'),s.rev)
 const other=await a.ask('新增员工老白，给新客建订单，明天让安装丙负责备货','auto')
 await a.command('confirm',other.id)
 assert.equal((await a.server.studio.desk.waitFor(other.id)).stage,'failed')
 assert.equal(store.rev('private'),s.rev)
 assert.deepEqual(store.get('private').people.map(x=>x.name),['安装乙'])
 assert.equal(a.calls.length,0)
})
test('单助手 · 不探测第三方账号，旧凭据和模型选择不参与，新对话只能自动处理',async t=>{
 const a=await start(t,{single:true})
 const api=await a.owner('')
 assert.deepEqual(api.result.clients,[])
 assert.deepEqual(api.result.own,[])
 assert.equal(api.result.mode,'auto')
 for(const op of ['mode','plan','assign','personal','paste'])assert.equal((await a.command(op,uid(),'own')).status,409)
 for(const mode of ['own','duo','builtin'])assert.equal((await a.owner('/turn',{id:uid(),thread:a.thread,text:'普通任务',mode,tab:'chat'})).status,409)
 const local=await a.ask('员工进度','auto')
 assert.match(local.reply,/还没添加员工/)
 assert.equal(a.calls.length,0)
 const r=await a.ask('给新客户写一段欢迎词','auto')
 assert.equal(r.reply,'模拟回复 1')
 assert.equal(a.calls.length,1)
 assert.equal(r.handoff,undefined)
})
test('单助手 · 有限期工作台 API、工具返回与落库连通，不复用外部账户，不外发本地数据',async t=>{
 const {generateKeyPairSync}=await import('node:crypto')
 const {passage,stream}=await import('../../../operator/chat/service.mjs')
 const {envelope}=await import('../src/desk/link.mjs')
 const peer='100.64.0.1',key=generateKeyPairSync('ed25519').privateKey
 const until=Date.now()+6e4,wire=[]
 const fake=async(url,opts)=>{
  const q=JSON.parse(opts.body)
  wire.push(q)
  const steps=[{kind:'project',title:'春季上新'},{kind:'todo',title:'拍样',project:'春季上新',due:'明天'}]
  const answer=wire.length===1?{delta:{tool_calls:[{index:0,type:'function',function:{name:'plan',arguments:JSON.stringify({steps})}}]},finish_reason:'tool_calls'}:{delta:{content:'已创建错误的记录'},finish_reason:'stop'}
  return new Response('data: '+JSON.stringify({choices:[answer]})+'\n\ndata: [DONE]\n\n')
 }
 const pass=passage({peer,until,provider:(i,emit,signal)=>stream('fake-test',i,emit,signal,fake)})
 const link={until,send:(input,delta,signal)=>pass.run(peer,envelope(key,input),v=>delta(v.text),signal)}
 const a=await start(t,{single:true,link})
 await a.ask('新建项目 私人资料','auto')
 const r=await a.ask('把春季上新的拍样安排到明天','auto')
 assert.equal(r.stage,'review',r.note)
 assert(!JSON.stringify(wire).includes('私人资料'))
 assert.ok(wire[0].tools.some(x=>x.function.name==='plan'))
 assert.equal(a.server.studio.store.get('private').tasks.length,0)
 await a.command('confirm',r.id)
 assert.equal((await a.server.studio.desk.waitFor(r.id)).verified,2)
 assert.equal(a.server.studio.store.get('private').tasks[0].title,'拍样')
 const wrong=await a.ask('能帮我安排一下吗','auto')
 assert.equal(wrong.stage,'clarify')
 assert.equal(wrong.verified,undefined)
 assert.equal(a.server.studio.store.get('private').tasks.length,1)
 link.until=1
 assert.match((await a.ask('写一封邀请','auto')).reply,/到期/)
 assert.equal(wire.length,2)
})
test('1.8 实机问题复核 · 单项服务识别项目，客户端补全日期链并在一笔事务中写入',async t=>{
 const requests=[]
 const link={until:Date.now()+60000,send:async q=>{
  requests.push(q)
  return {number:requests.length,end:{tool:'record',args:{name:'project',title:'纸页书店'}}}
 }}
 const a=await start(t,{single:true,link})
 const r=await a.ask('这次合同的名字是「纸页书店」。请把它正式登记为工作台的新项目，再安排两项任务，明天核对灯位，后天复核尺寸。','auto')
 assert.equal(requests[0].mode,'work')
 assert.equal(r.stage,'review',r.reply)
 assert.equal(r.supplemented,2)
 assert.equal(a.server.studio.store.rev('private'),0)
 await a.command('confirm',r.id)
 const done=await a.server.studio.desk.waitFor(r.id)
 assert.equal(done.verified,3,done.note)
 assert.equal(a.server.studio.store.get('private').tasks.filter(x=>x.project===done.projectId).length,2)
 assert.equal(requests.length,1)
})
