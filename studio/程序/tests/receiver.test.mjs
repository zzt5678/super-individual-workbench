// Both listeners are on ephemeral loopback ports and only synthetic staff and deliverables are used.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {app} from '../src/server.mjs'
import {today,shift} from '../src/domain.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {inspectFolder} from '../src/verify.mjs'
import {snapshot} from '../src/snapshot.mjs'
const made=[]
const folder=()=>{const d=mkdtempSync(join(tmpdir(),'dispatch-receiver-'));made.push(d);return d}
after(()=>{for(const d of made)rmSync(d,{recursive:true,force:true})})
async function bench(t){
 const store=folder(),key=randomBytes(32).toString('hex')
 let server,owner
 const start=async()=>{
  server=app({folder:store,localSeat:true,key,staffPort:0,transport:async()=>{throw Error('no external service')}})
  await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)})
  owner='http://127.0.0.1:'+server.address().port
 }
 const end=()=>new Promise(done=>server.close(done))
 await start()
 t.after(async()=>{await end();rmSync(store,{recursive:true,force:true})})
 const manager=async(path,data,space='demo')=>{
  const r=await fetch(owner+'/api/v1/'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,'Content-Type':'application/json',Origin:owner},body:data?JSON.stringify(data):undefined})
  const json=await r.json();assert.equal(r.status,200,json.error||'ok');return json
 }
 const state=async space=>(await manager('state',null,space)).state
 const change=async command=>(await manager('change',{command,rev:(await state()).rev})).state
 const send=async(extra={})=>(await change({type:'d-send',title:'本次任务',owner:'u1',kind:'task',project:'p1',body:'请描述本次交付结果',due:shift(today(),1),...extra})).dispatch.work[0]
 const link=async x=>{
  const info=await manager('receipt-link',{id:x.id})
  assert(!info.external)
  const u=new URL(info.url)
  assert.equal(u.hostname,'127.0.0.1')
  assert(u.origin!==owner&&u.hash.length>32)
  return {origin:u.origin,token:u.hash.slice(1)}
 }
 const post=async(ref,path,data,headers={})=>{
  const r=await fetch(ref.origin+path,{method:'POST',headers:{'X-Receipt':ref.token,Origin:ref.origin,'Content-Type':'application/json',...headers},body:JSON.stringify(data||{})})
  return {status:r.status,body:await r.json()}
 }
 const form=(x,payload={})=>({format:'studio.reply/2',code:D.code(x),answers:{result:'交付稿 05',proof:'模拟签收单'},...payload})
 return {store,state,change,send,link,post,form,manager,restart:async()=>{await end();await start()}}
}
test('填写端只提供本单字段，不能读管理台、员工名单和文件库，口令不进入台账',async t=>{
 const b=await bench(t),x=await b.send(),page=await b.link(x)
 const html=await (await fetch(page.origin)).text()
 assert(!html.includes('林知夏')&&!html.includes(x.body)&&!html.includes(page.token))
 assert.equal((await fetch(page.origin+'/api/v1/state')).status,404)
 assert.equal((await b.post(page,'/api/v1/change',{type:'d-accept'})).status,404)
 assert.equal((await b.post(page,'/card',{}, {Origin:'https://example.invalid'})).status,410)
 assert.equal((await b.post({...page,token:'missing'},'/card')).status,410)
 const read=await b.post(page,'/card')
 assert.deepEqual(read.body,{...D.exposed(x),firm:{name:'',logo:'',accent:''}})
 assert(!JSON.stringify(await b.state()).includes(page.token))
 const other=await b.send({owner:'u2',title:'另一件事'})
 assert.equal((await b.post(page,'/submit',b.form(other))).status,410)
 assert.equal((await b.post(page,'/card')).body.title,'本次任务')
})
test('一次交回只接受一个结果，两个同时提交也不重复记账，表单不能自授验收权限',async t=>{
 const b=await bench(t),x=await b.send(),page=await b.link(x)
 const prepare=b.form(x,{type:'d-accept',owner:'u2',status:'done',approved:true,project:'p0'})
 const results=await Promise.all([b.post(page,'/submit',prepare),b.post(page,'/submit',prepare)])
 assert.deepEqual(results.map(x=>x.status).sort(),[200,410])
 const s=await b.state(),r=s.dispatch.work[0]
 assert.equal(r.status,'review');assert.equal(r.owner,'u1');assert.equal(r.project,'p1')
 assert.equal(s.dispatch.work.length,1);assert.equal(r.submission.via,'填写页提交')
 assert.equal((await b.post(page,'/card')).status,410)
 assert.equal((await b.state('private')).dispatch.work.length,0)
})
test('退回补充、更换人、续期和撤回时旧入口与旧编号均失效',async t=>{
 const b=await bench(t),x=await b.send(),page=await b.link(x)
 assert.equal((await b.post(page,'/submit',b.form(x,{blocked:true,answers:{result:'需要原图'}}))).status,200)
 let newer=(await b.change({type:'d-back',id:x.id,body:'请对照最终稿'})).dispatch.work[0]
 assert.equal(newer.history[0].submission.answers.result,'需要原图')
 let ref=await b.link(newer)
 assert.equal((await b.post(ref,'/card')).body.correct,'请对照最终稿')
 for(const command of [{type:'d-reassign',owner:'u2'},{type:'d-renew'},{type:'d-close'}]){
  const old=ref,oldRecord=newer
  newer=(await b.change({...command,id:x.id})).dispatch.work[0]
  assert.equal((await b.post(old,'/submit',b.form(oldRecord))).status,410)
  if(command.type!=='d-close'){
   ref=await b.link(newer)
   assert.notEqual(ref.token,old.token)
   assert.equal((await b.post(ref,'/submit',b.form(oldRecord))).status,410)
  }
 }
})
test('交回文稿和附件原子保存，普通工作只记一次，重启与备份仍能核对',async t=>{
 const b=await bench(t),x=await b.send({task:'t0'}),page=await b.link(x)
 const attachment={filename:'虚构签收.txt',base64:Buffer.from('fixture only').toString('base64')}
 assert.equal((await b.post(page,'/submit',b.form(x,{attachment:{...attachment,filename:'bad.html'}}))).status,400)
 assert.equal(inspectFolder(b.store).demo.files,0)
 assert.equal((await b.post(page,'/submit',b.form(x,{attachment}))).status,200)
 let s=await b.state()
 assert.equal(s.tasks[0].state,'待验收')
 assert.equal(inspectFolder(b.store).demo.files,1)
 s=await b.change({type:'d-accept',id:x.id})
 assert.equal(s.tasks[0].finished,today())
 assert.equal(s.assets[0].rights,'内部复用')
 assert.equal(s.tasks[0].proof,s.assets[0].id)
 await b.restart();assert.deepEqual(await b.state(),s)
 const copy=join(b.store,'copy')
 await snapshot(b.store,copy)
 assert.deepEqual(inspectFolder(copy),inspectFolder(b.store))
})
test('原工作换人时独立回单同步作废，原来的入口不能给新人提交',async t=>{
 const b=await bench(t),x=await b.send({task:'t0'}),page=await b.link(x)
 const s=await b.change({type:'transfer',id:'u0',next:'u1',confirm:true})
 assert.equal(s.dispatch.work[0].owner,'u1')
 assert.equal((await b.post(page,'/card')).status,410)
})
test('无论数据还是模型配置如何，免密本机版不接受外部员工入口配置',()=>{
 const dir=folder()
 try{assert.throws(()=>app({localSeat:true,staffOrigin:'https://example.invalid',staffPort:49831,key:'a'.repeat(32),folder:dir}),/本机/)}finally{rmSync(dir,{recursive:true,force:true})}
})
test('SEC-3 有人从本机代理乱发错误凭据和错误来源，也不会让员工交不了回单',async t=>{
 const b=await bench(t),x=await b.send(),page=await b.link(x)
 const cases=[
  // [what, request change, expected status]
  ['编造的凭据',i=>({...page,token:'A'.repeat(42)+String.fromCharCode(97+i%26)}),410],
  ['错误来源',()=>page,410,{Origin:'https://evil.example'}],
  ['格式不对的凭据',()=>({...page,token:'short'}),410]
 ]
 for(const [what,ref,want,headers] of cases)for(let i=0;i<35;i++)assert.equal((await b.post(ref(i),'/card',{},headers||{})).status,want,what)
 assert.equal((await b.post(page,'/card')).status,200,'合法凭据仍然能用')
 assert.equal((await b.post(page,'/submit',b.form(x))).status,200)
})
