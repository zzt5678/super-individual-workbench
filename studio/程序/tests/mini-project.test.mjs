import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {app} from '../src/server.mjs'
import {stage} from '../src/projects/archive/runtime.mjs'
import {createProject} from '../src/projects/archive/project.mjs'
import {DAY,model} from '../src/projects/archive/recipe.mjs'
function temp(t){
 const folder=mkdtempSync(join(tmpdir(),'read-only-trial-'))
 t.after(()=>rmSync(folder,{force:true,recursive:true}));return folder
}
function testProject(t,over={}){
 const folder=temp(t),seen=[],until=Date.now()+DAY
 const advisor={choose:async facts=>{
  seen.push(facts)
  return {model,until,number:seen.length,route:facts.proof==='passed'?'extend':facts.failed==='source'?'portable_relay':'portable_github'}
 },module(){throw Error('no network')}}
 const impl={inspect:async()=>({runtime:'absent',native:''}),download(){throw Error('no network')},stage:async()=>{},
  prepare:async()=>'/mock',fingerprint:()=>'',verify:async(a,suite)=>({ok:true,suite}),pickFolder:async()=>'/synthetic/data',
  runReader:async(a,input)=>({select:{snapshot:'hidden',files:7},contacts:{items:[{id:'private',label:'synthetic'}]},messages:{items:[{text:'synthetic message',at:'noon'}]}}[input.op]),
  ...over}
 const entry=createProject({folder,advisor,impl,delay:async()=>{}})
 t.after(()=>entry.close())
 return {entry,seen,folder,advisor}
}
test('首启触发真实执行流程，模型选路线及复核，重复启动不再发请求，复验也不计费',async t=>{
 const {entry,seen}=testProject(t)
 entry.boot();entry.boot()
 const r=await entry.whenDone()
 assert.equal(r.status,'ready');assert.equal(r.ready,true)
 assert.deepEqual(seen.map(x=>x.proof),['none','passed'])
 entry.boot()
 assert.equal((await entry.start('verify')).status,'ready')
 assert.equal(seen.length,2)
})
test('直连失败只可切换固定模块备选，文件被改则停止，不假装完成',async t=>{
 const run=testProject(t,{stage:async src=>{if(src!==run.advisor.module)throw Error('source')}})
 const r=await run.entry.start()
 assert.equal(r.status,'ready')
 assert.equal(r.events.find(e=>e.stage==='repair').choice,'portable_relay')
 const bad=testProject(t,{stage:async()=>{throw Error('integrity')}})
 const failure=await bad.entry.start()
 assert.equal(failure.ready,false);assert.equal(failure.error,'integrity');assert.equal(bad.seen.length,1)
 await assert.rejects(stage(async()=>Buffer.from('bad'),temp(t),new AbortController().signal),/integrity/)
})
test('不接收模型的命令或额外参数，样例不通过禁用入口',async t=>{
 const bad=testProject(t);bad.advisor.choose=async()=>({route:'anything',model,number:1,until:Date.now()+DAY})
 assert.equal((await bad.entry.start()).ready,false)
 const badSample=testProject(t,{verify:async()=>({ok:false})})
 assert.equal((await badSample.entry.start()).error,'test')
 assert.equal(badSample.entry.info().proof,null)
})
test('必须由本机选择快照，会话隔离，响应和验收单不保存路径、用户查询或标识',async t=>{
 const {entry,folder,seen}=testProject(t);await entry.start()
 const api=(op,q={},who='one')=>entry.query(who,op,q)
 await assert.rejects(api('select',{path:'foo'}),/invalid/)
 assert.deepEqual(await api('select'),{files:7,partial:false})
 await assert.rejects(api('contacts',{q:'tag'},'two'),/expired/)
 const contacts=await api('contacts',{q:'tag'}),id=contacts.items[0].id
 assert.notEqual(id,'private')
 await assert.rejects(api('messages',{id:'private',q:''}),/invalid/)
 assert.equal((await api('messages',{id,q:'text'})).items[0].text,'synthetic message')
 await api('forget')
 await assert.rejects(api('messages',{id,q:''}),/expired/)
 assert.equal(seen.length,2)
 const receipt=readFileSync(join(folder,'agent-state/archive/receipt.json'),'utf8')
 assert.doesNotMatch(receipt,/private|synthetic|hidden|"tag"/)
})
test('主理人入口首次重定向、只用本机会话，不允许密钥、演示空间或跨站访问',async t=>{
 const {entry,folder}=testProject(t),key=randomBytes(32).toString('hex')
 const server=app({folder,key,localSeat:true,desktop:true,maintenance:false,dayProject:entry,home:folder,managedOptions:{origin:''},provisionOptions:{reader:null}})
 await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
 t.after(()=>server.close())
 const url='http://127.0.0.1:'+server.address().port
 const res=await fetch(url+'/__enter?code='+server.studio.access.enterCode(),{redirect:'manual'})
 assert.equal(res.headers.get('location'),'/projects/archive')
 const cookie=res.headers.get('set-cookie').split(';')[0]
 const headers={cookie,'x-studio-local':'owner-ui','x-studio-space':'private'}
 const view=await fetch(url+'/projects/archive',{headers:{cookie}})
 assert.equal(view.status,200);assert.match(view.headers.get('content-security-policy'),/sha256/)
 assert.match(await view.text(),/message-archive-reader/)
 assert.equal((await fetch(url+'/projects/archive')).status,403)
 const endpoint=url+'/api/v1/day-project'
 for(const hdr of [{Authorization:'Bearer '+key,'x-studio-space':'private'},{...headers,'x-studio-space':'demo'},{...headers,origin:'https://example.org'}]){
  assert.equal((await fetch(endpoint,{headers:hdr})).status,403)
 }
 assert.equal((await fetch(endpoint,{headers})).status,200)
 assert.equal((await fetch(endpoint+'/deploy',{method:'POST',headers:{...headers,origin:url},body:'{"url":"other"}'})).status,409)
 assert.equal((await fetch(endpoint+'/deploy',{method:'POST',headers:{...headers,origin:url},body:'{}'})).status,200)
 await entry.whenDone();assert.equal(entry.info().ready,true)
})
