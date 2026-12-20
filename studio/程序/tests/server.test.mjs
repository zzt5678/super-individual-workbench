import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {app} from '../src/server.mjs'
const folder=mkdtempSync(join(tmpdir(),'studio-fixture-')),key=randomBytes(32).toString('hex')
const models=['A','B','fail'].map(id=>({id,model:'fixture'+id,url:'http://127.0.0.1:19999/mock',protocol:'chat'}))
const calls=[]
const transport=async(m,prompt)=>{calls.push([m.id,prompt]);if(m.id==='fail')throw Error('fake');return 'fixture-'+m.id}
let server,base
async function setup(){
 server=app({folder,key,models,transport})
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)})
 base='http://127.0.0.1:'+server.address().port
}
const stop=()=>new Promise(resolve=>server.close(resolve))
async function send(path,opt={},space='demo'){
 const res=await fetch(base+'/api/v1/'+path,{...opt,headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,...opt.headers}})
 return {code:res.status,v:res.headers.get('Content-Type').startsWith('application/json')?await res.json():await res.text()}
}
const post=(path,data,space)=>send(path,{method:'POST',body:typeof data==='string'?data:JSON.stringify(data)},space)
const load=async(space)=>(await send('state',{},space)).v.state
test('临时 SQLite 工作站与两个客户端',async t=>{
 await setup()
 t.after(stop)
 await t.test('未授权和非许可来源无法读取业务数据',async()=>{
  assert.equal((await send('state',{headers:{authorization:''}})).code,401)
  assert.equal((await send('state',{headers:{origin:'https://example.invalid'}})).code,403)
  assert.equal((await send('state',{},'other')).code,400)
 })
 await t.test('第二个客户端读取更新，过期写入被拒绝，私人空间隔离',async()=>{
  const a=await load(),b=await load()
  assert.equal(a.rev,b.rev)
  const c=await post('change',{rev:a.rev,command:{type:'link',asset:'a0',project:'p0'}})
  assert.equal(c.code,200);assert.equal((await load()).projects[0].refs[0],'a0')
  assert.equal((await post('change',{rev:b.rev,command:{type:'staff',name:'迟到写入',role:'助理'}})).code,409)
  assert.equal((await load('private')).projects.length,0)
 })
 await t.test('存入原件后可以跨请求读取，禁止跨空间下载',async()=>{
  const f=await post('files','sample-test')
  assert.equal(f.code,201)
  assert.equal((await send('files/'+f.v.id)).v,'sample-test')
  assert.equal((await send('files/'+f.v.id,{},'private')).code,404)
  assert.equal((await post('change',{rev:0,command:{type:'asset',file:f.v.id}},'private')).code,400)
 })
 await t.test('模型更换保留相同输入，未确认不发，失败不写回，模型只返回草稿',async()=>{
  const save=await post('change',{rev:(await load()).rev,command:{type:'job',project:'p0',purpose:'设计方案',goal:'庭院方案'}})
  const current=save.v.state,payload={rev:current.rev,job:current.jobs[0].id,provider:'A'}
  assert.equal((await post('draft',payload)).code,400);assert.equal(calls.length,0)
  for(const provider of ['A','B','fail']){
   const r=await post('draft',{...payload,provider,confirm:true})
   assert.equal(r.code,provider==='fail'?502:200)
   if(r.code===200)assert.equal(r.v.answer,'fixture-'+provider)
  }
  assert.equal(calls.length,3);assert.equal(calls[0][1],calls[1][1]);assert(!calls[0][1].includes('林知夏'))
  assert.deepEqual(await load(),current)
 })
 await t.test('重启保留引用、项目和任务',async()=>{
   const before=await load();await stop();await setup()
   assert.deepEqual(await load(),before)
 })
})
test('已打包工作站页面、静态资源与授权只读入口', async t=>{
 const opts={folder:mkdtempSync(join(tmpdir(),'studio-page-')),key}
 const instance=app(opts)
 t.after(()=>new Promise(resolve=>instance.close(resolve)))
 await new Promise((ok,bad)=>{instance.once('error',bad);instance.listen(0,'127.0.0.1',ok)})
 const root='http://127.0.0.1:'+instance.address().port
 const page=await (await fetch(root)).text()
 assert(page.includes('const served=true'))
 assert(!page.includes(key))
 assert((await fetch(root+'/assets/cases.png')).ok)
 assert.equal((await fetch(root+'/src/server.mjs')).status,401)
 const state=await (await fetch(root+'/api/v1/state',{headers:{Authorization:'Bearer '+key,'X-Studio-Space':'private'}})).json()
 assert.equal(state.state.tasks.length,0)
})
