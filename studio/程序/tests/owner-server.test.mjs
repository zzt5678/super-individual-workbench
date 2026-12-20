import test from 'node:test'
import assert from 'node:assert/strict'
import {app} from '../src/server.mjs'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
// Only private fixture directories. No customer configuration. The transport throws on any provider call.
const fixture=()=>({folder:mkdtempSync(join(tmpdir(),'owner-http-')),key:randomBytes(30).toString('hex'),localSeat:true,transport:async()=>{throw Error('provider forbidden')}})
test('本机模式禁止公网入口、已接入的模型或定期调用，受控模式仍需密钥',()=>{
 const conf=fixture()
 assert.throws(()=>app({...conf,publicOrigin:'https://example.invalid'}),/本机/)
 assert.throws(()=>app({...conf,models:[{}]}),/本机/)
 assert.throws(()=>app({...conf,review:{approved:true}}),/本机/)
})
test('本机网站可直接使用，拒绝其他来源、未知附件和无凭据停机，独立信息隔离',async t=>{
 const config=fixture()
 const start=async()=>{
  const server=app(config)
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  return server
 }
 let server=await start()
 const addr=()=>'http://127.0.0.1:'+server.address().port
 const stop=()=>new Promise(ok=>server.close(ok))
 t.after(stop)
 const read=async(path,post,space='demo',override={})=>fetch(addr()+path,{method:post?'POST':'GET',body:post?(typeof post==='string'?post:JSON.stringify(post)):undefined,headers:{'X-Studio-Local':'owner-ui','X-Studio-Space':space,Origin:addr(),...override}})
 const state=async space=>(await (await read('/api/v1/state',null,space)).json()).state
 const page=await (await fetch(addr())).text()
 assert(page.includes('name="studio-seat" content="local"'));assert(!page.includes(config.key))
 assert.equal((await read('/api/v1/state',null,'demo',{Origin:'https://example.invalid'})).status,403)
 assert.equal((await fetch(addr()+'/api/v1/state')).status,403)
 assert.equal((await read('/__close','x')).status,403)
 const s=await state('demo')
 assert.equal(s.tasks.filter(t=>t.state==='待验收').length,1)
 assert.equal((await read('/api/v1/change',{rev:s.rev,command:{type:'o-result',id:'t1',file:'blob_other',filename:'other.png'}})).status,400)
 const file=await (await read('/api/v1/files','synthetic-only')).json()
 const task={type:'o-result',id:'t1',file:file.id,filename:'example.pdf',body:''}
 assert.equal((await read('/api/v1/change',{rev:s.rev,command:task})).status,200)
 const fresh=await state('demo')
 assert.equal(fresh.assets[0].file,file.id)
 assert.equal((await read('/api/v1/files/'+file.id,null,'private')).status,404)
 assert.equal((await read('/api/v1/change',{rev:s.rev,command:{type:'o-approve',id:'t1'}})).status,409)
 assert.equal((await read('/api/v1/change',{rev:fresh.rev,command:{type:'o-approve',id:'t1'}})).status,200)
 const saved=await state('demo')
 assert.equal((await state('private')).projects.length,0)
 await stop();server=await start()
 assert.deepEqual(await state('demo'),saved)
 assert.equal(await (await read('/api/v1/files/'+file.id)).text(),'synthetic-only')
})
