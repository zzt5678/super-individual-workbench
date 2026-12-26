process.env.STUDIO_CHAT_ENDPOINT='https://model.example.invalid/v1/chat/completions'
process.env.STUDIO_CHAT_MODEL='studio-chat'
import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync,existsSync,symlinkSync,mkdirSync,writeFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createRelay,ledger,issue,revoke,inventory,requestAdvice,promptFor} from '../relay.mjs'
import {client,signedRequest} from '../../studio/程序/src/managed.mjs'
import {bundle} from '../manage.mjs'
import {suggestions,serviceOrigin} from '../../studio/程序/src/managed-policy.mjs'
import {app} from '../../studio/程序/src/server.mjs'
const setup={os:'mac',arch:'arm64',profile:'studio',tools:{node:true,git:true,python:false,code:false,rg:false,jq:false}}
const daily={blocked:2,review:1,decide:0,inbox:0,unsent:0}
const day=86400000
const key=()=>generateKeyPairSync('ed25519').privateKey
const temp=t=>{const dir=mkdtempSync(join(tmpdir(),'studio-deploy-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
const service='https://service.example.invalid'
function fixture(t,opts={}){
 let clock=Date.UTC(2026,11,24,9)
 const now=()=>clock
 const folder=temp(t),home=temp(t),db=ledger(join(folder,'license-test.sqlite')),calls=[]
 t.after(()=>db.close())
 const provider=async(kind,x)=>{calls.push([kind,x]);return kind==='setup'?suggestions(x):{order:Object.keys(x).filter(k=>x[k]).reverse()}}
 const relay=createRelay({db,provider,now,...opts})
 const send=async v=>relay.handle(v)
 const fetcher=async(url,opt)=>{
  assert.equal(url,service+'/v1/assist');assert.equal(opt.redirect,'error')
  try{return Response.json(await send(JSON.parse(opt.body)))}catch(e){return Response.json({code:e.code},{status:e.status||500})}
 }
 const local=temp(t),readCounts=()=>daily
 const open=()=>client({folder:local,home,now,fetcher,origin:service,readCounts})
 const user=key()
 const card=(kind='setup',params={})=>issue(db,kind,{now:now(),...params})
 const req=(c,op='activate',body={code:c.code},who=user)=>signedRequest(who,op,c.id,body,now())
 return {calls,db,card,req,send,open,home,folder,local,now,fetcher,relay,advance:n=>{clock+=n}}
}
test('单次部署：绑定、签名、重放保护、同机补领结果、跨机和跨卡拒绝',async t=>{
 const {card,send,req,db,calls,advance}=fixture(t)
 const c=card(),v=req(c)
 const a=await send(v)
 assert.equal(a.remaining,1)
 assert(!JSON.stringify(inventory(db)).includes(c.code))
 assert(!JSON.stringify(db.prepare('SELECT * FROM cards').all()).includes(c.code))
 await assert.rejects(send(v),{code:'replay'})
 await assert.rejects(send(req(c,'activate',undefined,key())),{code:'denied'})
 await assert.rejects(send(req(c,'run',daily)),{code:'input'})
 const tampered=req(c,'run',setup);tampered.body={...setup,profile:'data'}
 await assert.rejects(send(tampered),{code:'denied'})
 await assert.rejects(send(req(c,'run',{...setup,messages:[]})),{code:'input'})
 await assert.rejects(send(req(c,'run',{...setup,os:'unlisted'})),{code:'input'})
 const first=await send(req(c,'run',setup))
 assert.deepEqual(first.advice,suggestions(setup));assert.equal(first.remaining,0)
 assert.deepEqual(await send(req(c,'run',setup)),first)
 await assert.rejects(send(req(c,'run',{...setup,profile:'dev'})),{code:'used'})
 const old=req(c,'status',{});advance(150000)
 await assert.rejects(send(old),{code:'clock'})
 revoke(db,c.id)
 await assert.rejects(send(req(c,'status',{})),{code:'denied'})
 assert.equal(calls.length,1)
})
test('并发领取、全局硬上限、任务卡总次数、过期及停卡',async t=>{
 const {card,send,req,advance,db,calls}=fixture(t,{dailyCap:1})
 const a=card('daily',{days:3,budget:2}),b=card()
 await send(req(a));await send(req(b))
 await assert.rejects(send(req(a,'run',setup)),{code:'input'})
 const same=await Promise.allSettled(Array.from({length:8},()=>send(req(a,'run',daily))))
 assert.equal(same.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(calls.length,1)
 await assert.rejects(send(req(b,'run',setup)),{code:'limit'})
 advance(day)
 assert.equal((await send(req(a,'run',daily))).remaining,0)
 advance(day)
 await assert.rejects(send(req(a,'run',daily)),{code:'exhausted'})
 advance(day)
 await assert.rejects(send(req(a,'run',daily)),{code:'denied'})
 assert.equal(inventory(db).filter(x=>x.used===2).length,1)
})
test('服务端拒绝模型的命令、自选模型、额外字段、非枚举结果和截断回复',async t=>{
 const out={...suggestions(setup),command:'unexpected'}
 const {send,card,req,db}=fixture(t,{provider:async()=>out})
 const c=card();await send(req(c))
 await assert.rejects(send(req(c,'run',setup)),{code:'upstream'})
 assert.equal(inventory(db)[0].used,1)
 await assert.rejects(send(req(c,'run',setup)),{code:'used'})
 assert.throws(()=>promptFor('setup',{...setup,model:'any'}))
 const fake=(answer,reason='stop')=>async(url,opt)=>{
  assert.equal(url,'https://model.example.invalid/v1/chat/completions')
  assert.equal(opt.redirect,'error')
  const p=JSON.parse(opt.body);assert.equal(p.model,'studio-chat')
  assert.equal(p.max_tokens,320);assert.match(p.messages[0].content,/github\.com\/git\/git/)
  return Response.json({choices:[{finish_reason:reason,message:{content:JSON.stringify(answer)}}]})
 }
 for(const answer of [out,{actions:['folders','unknown'],tools:[]},{actions:['folders'],tools:['node']}]){
  await assert.rejects(requestAdvice('fake','setup',setup,{fetcher:fake(answer)}))
 }
 await assert.rejects(requestAdvice('fake','setup',setup,{fetcher:fake(suggestions(setup),'length')}))
 assert.deepEqual(await requestAdvice('fake','setup',setup,{fetcher:fake(suggestions(setup))}),suggestions(setup))
})
test('部署不会启动日常调用，另卡需显式开启，重启、暂停、无事项和故障均控量',async t=>{
 const f=fixture(t),m=f.open(),a=f.card(),b=f.card('daily')
 await m.activate('setup',a.code)
 assert.throws(()=>m.enable(true))
 await m.tick();assert.equal(f.calls.length,0)
 const scan=m.scan('data'),preview=await m.plan(scan.token)
 assert.equal(preview.source,'provider')
 assert.throws(()=>m.apply(scan.token));assert.equal(readdirSync(f.home).length,0)
 const result=m.apply(preview.token)
 assert(existsSync(join(result.root,'02-整理脚本','示例.csv')))
 assert.throws(()=>m.apply(preview.token))
 await m.activate('daily',b.code);await m.tick()
 assert.equal(f.calls.length,1)
 m.enable(true);await Promise.all([m.tick(),m.tick()])
 assert.equal(f.calls.length,2)
 assert.deepEqual(f.calls[1],['daily',daily])
 const restart=f.open()
 await restart.tick();assert.equal(f.calls.length,2)
 f.advance(day);restart.enable(false);await restart.tick();assert.equal(f.calls.length,2)
 restart.enable(true)
 const empty=client({folder:f.local,home:f.home,now:f.now,origin:service,fetcher:f.fetcher,readCounts:()=>({...daily,review:0,blocked:0})})
 await empty.tick();assert.equal(f.calls.length,2)
 const outage=client({folder:f.local,home:f.home,now:f.now,origin:service,fetcher:async()=>{throw Error('offline')},readCounts:()=>daily})
 await outage.tick();assert.equal(outage.summary().enabled,false)
 assert.equal(f.open().summary().enabled,false)
 const state=readFileSync(join(f.local,'managed-state.local.json'),'utf8')
 for(const word of [a.code,b.code,'PRIVATE KEY',f.home+'/secret'])assert(!state.includes(word))
 assert.equal(f.calls.length,2)
})
test('路径只由本机决定，拒绝覆盖、链接和非预览请求；不绑定服务仍能完成本地配置',t=>{
 const home=temp(t),folder=temp(t),other=temp(t)
 const m=client({home,folder,origin:''})
 assert.throws(()=>m.scan('../test'))
 const p=m.scan('dev')
 symlinkSync(other,p.root,'dir')
 assert.throws(()=>m.apply(p.token));assert.equal(readdirSync(other).length,0)
 const q=m.scan('studio')
 mkdirSync(q.root);writeFileSync(join(q.root,'.gitignore'),'keep')
 assert.throws(()=>m.apply(q.token));assert.equal(readFileSync(join(q.root,'.gitignore'),'utf8'),'keep')
 const z=m.scan('data');assert(m.apply(z.token).files.length>1)
 assert(!existsSync(join(folder,'managed-device.pem')))
})
test('只绑定 HTTPS 根地址，客户包不携带运营程序、凭据、数据库或聊天记录',t=>{
 for(const url of ['http://example.invalid','https://a:b@example.invalid','https://example.invalid/v1','https://example.invalid?x=1'])assert.throws(()=>serviceOrigin(url))
 const dest=join(temp(t),'package')
 const files=bundle(dest,service)
 assert(files.includes('程序/src/managed.mjs'))
 assert(!files.some(f=>/operator|\.key|\.pem|ai-config|\.sqlite|\.local\.json|\.log$|\.git\/|tests/.test(f)))
 assert.deepEqual(JSON.parse(readFileSync(join(dest,'程序/managed-service.json'))),{origin:service})
 assert.throws(()=>bundle(dest,service))
})
test('真实本机 HTTP 路由：无登录拒绝、只接受固定用途、按已批准预览执行，日志不含卡密',async t=>{
 const f=fixture(t),key='t'.repeat(40)
 const server=app({folder:f.local,home:f.home,key,localSeat:true,maintenance:false,managedOptions:{origin:service,fetcher:f.fetcher,now:f.now}})
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>new Promise(r=>server.close(r)))
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/managed'
 const call=async(path,body)=>{
  const r=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
  return {status:r.status,data:await r.json()}
 }
 assert.equal((await fetch(base)).status,401)
 assert.equal((await call('/check',{profile:'dev'})).status,200)
 const c=f.card(),a=await call('/activate',{kind:'setup',code:c.code})
 assert.equal(a.status,200);assert(!JSON.stringify(a.data).includes(c.code))
 const q=await call('/check',{profile:'studio'})
 const p=await call('/plan',{token:q.data.scan.token})
 assert.equal(p.status,200)
 const y=await call('/apply',{token:p.data.scan.token})
 assert.equal(y.status,200);assert.equal(y.data.created.dirs.length,3)
 for(const name of readdirSync(join(f.local,'logs')))assert(!readFileSync(join(f.local,'logs',name),'utf8').includes(c.code))
})
test('网关 HTTP 无通用转发接口，限制请求体，不接受网页直接请求',async t=>{
 const {relay,req,card}=fixture(t)
 await new Promise(r=>relay.server.listen(0,'127.0.0.1',r))
 t.after(()=>new Promise(r=>relay.server.close(r)))
 const root='http://127.0.0.1:'+relay.server.address().port
 const send=(url,body,headers={})=>fetch(root+url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
 assert.equal((await send('/v1/chat/completions',{})).status,404)
 assert.equal((await send('/v1/assist',{}, {Origin:'https://example.invalid'})).status,404)
 assert.equal((await send('/v1/assist',{input:'a'.repeat(5000)})).status,413)
 assert.equal((await send('/v1/assist',req(card()))).status,200)
})

test('服务端独立限制并发和分钟调用，停卡后不返回在途结果，不记录上游错误',async t=>{
 let settle
 const f=fixture(t,{perMinute:1,concurrency:1,provider:()=>new Promise(r=>{settle=r})})
 const a=f.card(),b=f.card()
 await f.send(f.req(a));await f.send(f.req(b))
 const call=f.send(f.req(a,'run',setup))
 await assert.rejects(f.send(f.req(b,'run',setup)),{code:'busy'})
 revoke(f.db,a.id)
 settle(suggestions(setup))
 await assert.rejects(call,{code:'denied'})
 await assert.rejects(f.send(f.req(b,'run',setup)),{code:'limit'})
 assert.equal(f.db.prepare('SELECT result FROM jobs WHERE id=?').get(a.id).result,null)
 assert.equal(inventory(f.db).find(c=>c.id===b.id).used,0)
})
test('授权回复丢失时查询同一笔方案，不向模型重发；停卡即时拒绝后续服务',async t=>{
 const f=fixture(t),c=f.card()
 let lost=true
 const m=client({folder:f.local,home:f.home,now:f.now,origin:service,fetcher:async(url,opt)=>{
  const data=await f.fetcher(url,opt)
  if(JSON.parse(opt.body).op==='run'&&lost){lost=false;throw Error('timeout')}
  return data
 }})
 await m.activate('setup',c.code)
 await assert.rejects(m.plan(m.scan('dev').token),/刷新状态/)
 await m.refresh('setup')
 assert.equal(m.scan('dev').source,'saved')
 assert.equal(f.calls.length,1)
 revoke(f.db,c.id)
 await assert.rejects(m.refresh('setup'),/已停用/)
 assert.equal(m.summary().cards.setup.state,'denied')
})
test('任务只发五项数字，没有任务细节，卡密和上游错误不会流入用户消息',async t=>{
 const {dayCounts}=await import('../../studio/程序/src/managed.mjs')
 const {demoData}=await import('../../studio/程序/src/domain.mjs')
 const d='2026-12-24',counts=dayCounts(demoData(d),d)
 assert.deepEqual(Object.keys(counts).sort(),['blocked','decide','inbox','review','unsent'])
 assert(Object.values(counts).every(v=>typeof v==='number'))
 const f=fixture(t,{provider:async()=>{throw Error('test-only-internal')}})
 const c=f.card('daily'),m=f.open()
 await m.activate('daily',c.code)
 m.enable(true);await m.tick()
 assert.equal(m.summary().enabled,false)
 assert(!JSON.stringify(m.summary()).includes('test-only-internal'))
 assert.equal(inventory(f.db)[0].used,1)
})

const deployment=(tried=[],problem='none')=>({task:'a'.repeat(32),round:tried.length,facts:{
 os:'mac',arch:'arm64',source:'catalog',guide:['site'],tools:{npm:false,python:true},available:['site','portable'],tried,problem
}})
test('同一部署最多三轮，同一步补领不重扣，换项目、换设备、跨卡和伪造上一步一律拒绝',async t=>{
 const seen=[]
 const f=fixture(t,{provider:async(kind,facts)=>{
  assert.equal(kind,'deploy');seen.push(facts)
  return {route:['site','alternate','portable'][facts.tried.length]}
 }})
 const c=f.card(),d=f.card('daily')
 assert.equal((await f.send(f.req(c))).deploy,1)
 await f.send(f.req(d))
 const step=(x,card=c)=>f.send(f.req(card,'deploy',x))
 const first=deployment(),second=deployment(['site'],'port'),third=deployment(['site','alternate'],'port')
 await assert.rejects(step(first,d),{code:'input'})
 await assert.rejects(step({...first,facts:{...first.facts,readme:'user data'}}),{code:'input'})
 await assert.rejects(step(second),{code:'used'})
 const a=await step(first)
 assert.equal(a.remaining,0)
 assert.deepEqual(await step(first),a)
 await assert.rejects(f.send(f.req(c,'run',setup)),{code:'used'})
 await assert.rejects(f.send(f.req(c,'deploy',second,key())),{code:'denied'})
 await assert.rejects(step({...second,task:'b'.repeat(32)}),{code:'used'})
 await assert.rejects(step({...second,facts:{...second.facts,source:'local'}}),{code:'used'})
 await assert.rejects(step(deployment(['portable'],'port')),{code:'used'})
 assert.equal((await step(second)).advice.route,'alternate')
 assert.equal((await step(third)).advice.route,'portable')
 await assert.rejects(step(deployment(['site','alternate','portable'],'health')),{code:'input'})
 assert.equal(inventory(f.db).find(x=>x.id===c.id).used,1)
 assert.deepEqual(seen,[first.facts,second.facts,third.facts])
 assert(!JSON.stringify(promptFor('deploy',second.facts)).includes(first.task))
 assert(!JSON.stringify(f.db.prepare('SELECT * FROM deploy_steps').all()).includes(first.task))
})
test('部署修复受服务总量、30 分钟时限和上游输出限制；待配置不扣费',async t=>{
 let ready=false
 const f=fixture(t,{ready:()=>ready,dailyCap:2,provider:async()=>({route:'site'})})
 const c=f.card(),b=f.card()
 await f.send(f.req(c));await f.send(f.req(b))
 const first=deployment(),second=deployment(['site'],'port')
 await assert.rejects(f.send(f.req(c,'deploy',first)),{code:'offline'})
 assert.equal(inventory(f.db).find(x=>x.id===c.id).used,0)
 ready=true
 await f.send(f.req(c,'deploy',first))
 await assert.rejects(f.send(f.req(c,'deploy',second)),{code:'upstream'})
 await assert.rejects(f.send(f.req(b,'run',setup)),{code:'limit'})
 f.advance(1800000)
 await assert.rejects(f.send(f.req(c,'deploy',first)),{code:'used'})
 const bad=fixture(t,{provider:async()=>({route:'site',command:'extra'})})
 const card=bad.card(),m=bad.open()
 await m.activate('setup',card.code)
 assert(m.summary().deploy)
 await assert.rejects(m.decide(first.task,first.facts),/有效方案/)
 assert.equal(m.summary().enabled,false)
})
test('部署卡只能由实际执行端编排，换卡后不会将修复记入另一张卡',async t=>{
 const f=fixture(t,{provider:async()=>({route:'site'})}),m=f.open()
 const first=deployment(),second=deployment(['site'],'port')
 await m.activate('setup',f.card().code)
 assert.equal(await m.decide(first.task,first.facts),'site')
 await m.activate('setup',f.card().code)
 await assert.rejects(m.decide(second.task,second.facts),/授权已变化/)
 assert.equal(m.summary().cards.setup.remaining,1)
})

test('本机 Agent 排错只收四个枚举，按需扣一次，不接受文件、命令或自动任务卡',async t=>{
 const seen=[]
 const f=fixture(t,{provider:async(kind,x)=>{seen.push([kind,x]);return {route:'replace'}}})
 const c=f.card(),d=f.card('daily'),m=f.open()
 await m.activate('setup',c.code)
 assert.equal(m.summary().repair,true)
 const ask=m.repairAdvisor()
 assert.equal(inventory(f.db).find(x=>x.kind==='setup').used,0)
 const facts={capability:'drawings',system:'darwin',arch:'arm64',problem:'verify'}
 const model=promptFor('repair',facts)
 assert.equal(model.messages.at(-1).content,JSON.stringify(facts))
 assert.equal(await ask({...facts,secret:'do not forward',path:'not sent',options:['retry','replace']}),'replace')
 assert.deepEqual(seen,[['repair',facts]])
 await assert.rejects(ask(facts));assert.throws(()=>m.repairAdvisor())
 assert.equal(m.summary().cards.setup.remaining,0)
 await f.send(f.req(d))
 await assert.rejects(f.send(f.req(d,'repair',facts)),{code:'denied'})
 const b=f.card();await f.send(f.req(b))
 await assert.rejects(f.send(f.req(b,'repair',{...facts,raw:'hidden'})),{code:'input'})
 assert.equal(inventory(f.db).find(x=>x.id===b.id).used,0)
 const result=await f.send(f.req(b,'repair',facts))
 assert.equal(result.remaining,0)
 assert.deepEqual(await f.send(f.req(b,'repair',facts)),result)
 await assert.rejects(f.send(f.req(b,'run',setup)),{code:'used'})
 assert.equal(seen.length,2)
 const bad=fixture(t,{provider:async()=>({route:'replace',command:'untrusted'})}),bc=bad.card()
 await bad.send(bad.req(bc))
 await assert.rejects(bad.send(bad.req(bc,'repair',facts)),{code:'upstream'})
})
