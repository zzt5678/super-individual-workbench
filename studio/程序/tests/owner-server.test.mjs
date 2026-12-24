import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {app} from '../src/server.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {raw,enter} from './helpers.mjs'
// Temporary folders hold whole databases: removed when this file is done (DAT-11).
const keptDirs=[],keepDir=d=>{keptDirs.push(d);return d}
after(()=>{for(const d of keptDirs)rmSync(d,{recursive:true,force:true})})
// Only private fixture directories. No customer configuration. The transport throws on any provider call.
const fixture=()=>({folder:keepDir(mkdtempSync(join(tmpdir(),'owner-http-'))),key:randomBytes(30).toString('hex'),localSeat:true,transport:async()=>{throw Error('provider forbidden')}})
test('本机模式禁止公网入口或定期调用，模型照常可配，受控模式仍需密钥',()=>{
 const conf=fixture()
 assert.throws(()=>app({...conf,publicOrigin:'https://example.invalid'}),/本机/)
 assert.throws(()=>app({...conf,models:[{}]}),/模型配置无效/)
 assert.doesNotThrow(()=>app({...fixture(),models:[{id:'A',url:'http://127.0.0.1:1/x',protocol:'chat',model:'m'}]}).studio.store.close?.())
 assert.throws(()=>app({...conf,review:{approved:true}}),/本机/)
})
test('本机网站凭一次性链接进入，拒绝其他来源、未知附件和无凭据停机，独立信息隔离',async t=>{
 const config={...fixture(),maintenance:false}
 const start=async()=>{
  const server=app(config)
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  return server
 }
 let server=await start()
 const addr=()=>'http://127.0.0.1:'+server.address().port
 const stop=()=>new Promise(ok=>server.close(ok))
 t.after(stop)
 // Without the launcher's link the page and the API stay closed, even with the old fixed header.
 const bare=await fetch(addr())
 assert.equal(bare.status,401);const bareText=await bare.text()
 assert(bareText.includes('打开设计所工作台')&&!bareText.includes('studio-seat'))
 assert.equal((await fetch(addr()+'/api/v1/state',{headers:{'X-Studio-Local':'owner-ui','X-Studio-Space':'private',Origin:addr()}})).status,401)
 assert.equal((await fetch(addr()+'/__enter-code',{method:'POST'})).status,403)
 assert.equal((await fetch(addr()+'/__enter-code',{method:'POST',headers:{Authorization:'Bearer '+config.key,Origin:addr()}})).status,403)
 const pass=await enter(addr(),config.key)
 assert.equal(pass.status,303);assert.match(pass.raw,/HttpOnly/);assert.match(pass.raw,/SameSite=Strict/);assert.match(pass.cookie,/^sw_session=/)
 assert.equal((await fetch(pass.url,{redirect:'manual'})).status,403)
 assert.equal((await fetch(addr()+'/__enter?code=guess',{redirect:'manual'})).status,403)
 const jar=pass.cookie
 const read=async(path,post,space='demo',override={})=>fetch(addr()+path,{method:post?'POST':'GET',body:post?(typeof post==='string'?post:JSON.stringify(post)):undefined,headers:{Cookie:jar,'X-Studio-Local':'owner-ui','X-Studio-Space':space,Origin:addr(),...override}})
 const state=async space=>(await (await read('/api/v1/state',null,space)).json()).state
 const page=await (await fetch(addr(),{headers:{Cookie:jar}})).text()
 assert(page.includes('name="studio-seat" content="local"'));assert(!page.includes(config.key))
 assert.equal((await read('/api/v1/state',null,'demo',{Origin:'https://example.invalid'})).status,403)
 assert.equal(await raw(server.address().port,'/api/v1/state',{Host:'evil.example:'+server.address().port,Cookie:jar,'X-Studio-Local':'owner-ui','X-Studio-Space':'demo'}),403)
 assert.equal((await read('/api/v1/state',null,'demo',{'Sec-Fetch-Site':'cross-site'})).status,403)
 assert.equal((await read('/api/v1/state',null,'demo',{'X-Studio-Local':''})).status,403)
 assert.equal((await read('/api/v1/change','{}','demo',{Origin:''})).status,403)
 assert.equal((await fetch(addr()+'/api/v1/state',{method:'OPTIONS',headers:{Origin:'https://example.invalid','Access-Control-Request-Method':'GET'}})).status,403)
 assert.equal((await fetch(addr()+'/api/v1/state')).status,401)
 assert.equal((await read('/__close','x')).status,403)
 assert.equal((await read('/api/v1/files','x'.repeat(10),'demo',{})).status,201)
 assert.equal((await read('/api/v1/ops/backups')).status,200)
 const s=await state('demo')
 assert.equal(s.tasks.filter(t=>t.state==='待验收').length,1)
 assert.equal((await read('/api/v1/change',{rev:s.rev,command:{type:'o-result',id:'t1',file:'blob_other',filename:'other.png'}})).status,400)
 const file=await (await read('/api/v1/files','synthetic-only')).json()
 const task={type:'o-result',id:'t1',file:file.id,filename:'example.pdf',body:''}
 assert.equal((await read('/api/v1/change',{rev:s.rev,command:task})).status,200)
 const fresh=await state('demo')
 assert.equal(fresh.assets[0].file,file.id)
 assert.equal((await read('/api/v1/files/'+file.id,null,'private')).status,404)
 // The approval was written against an older page; the server replays it on the latest state.
 const late=await (await read('/api/v1/change',{rev:s.rev,command:{type:'o-approve',id:'t1'}})).json()
 assert.equal(late.replayed,true);assert.equal(late.state.rev,fresh.rev+1)
 assert.equal((await read('/api/v1/change',{rev:late.state.rev,command:{type:'o-approve',id:'t1'}})).status,400)
 const saved=await state('demo')
 assert.equal((await state('private')).projects.length,0)
 // Sessions are stored (hashed) in the database: a restart keeps the owner signed in.
 await stop();server=await start()
 assert.deepEqual(await state('demo'),saved)
 assert.equal(await (await read('/api/v1/files/'+file.id)).text(),'synthetic-only')
 assert.equal((await read('/api/v1/session/end','{}')).status,200)
 assert.equal((await read('/api/v1/state')).status,401)
})
