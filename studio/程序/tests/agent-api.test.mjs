import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {readFileSync,mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {once} from 'node:events'
import {app} from '../src/server.mjs'
import {randomBytes} from 'node:crypto'
import {createAI} from '../src/ai.mjs'
import {openStore} from '../src/store.mjs'
const base=t=>{const folder=mkdtempSync(join(tmpdir(),'agent-api-'));t.after(()=>rmSync(folder,{force:true,recursive:true}));return folder}
const sample=n=>readFileSync(new URL('../src/agent/samples/'+n,import.meta.url))
async function run(t){
 const folder=base(t),home=base(t),key=randomBytes(32).toString('hex')
 const server=app({folder,key,home,localSeat:true,maintenance:false,managedOptions:{origin:''},provisionOptions:{reader:null}})
 server.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(async()=>{server.close();await once(server,'close');await server.studio.agent.close()})
 const root='http://127.0.0.1:'+server.address().port+'/api/v1/agent'
 const call=async(path='',body,headers={})=>{
  const binary=Buffer.isBuffer(body)
  const r=await fetch(root+path,{method:body===undefined?'GET':'POST',headers:{
   Authorization:'Bearer '+key,'X-Studio-Space':'private','Content-Type':binary?'application/octet-stream':'application/json',...headers
  },body:body===undefined?undefined:binary?body:JSON.stringify(body)})
  const value=r.headers.get('Content-Type')==='image/png'?Buffer.from(await r.arrayBuffer()):await r.json()
  return {status:r.status,value}
 }
 const activate=async id=>{
  const x=await call('/start',{id,action:'enable',model:''})
  assert.equal(x.status,200)
  for(let i=0;i<200;i++){
   const t=(await call()).value.tools.find(a=>a.id===id)
   if(t.status!=='running'){assert.equal(t.status,'ready',JSON.stringify(t));return t}
   await new Promise(r=>setTimeout(r,20))
  }
  assert.fail('timeout')
 }
 return {server,call,folder,home,activate}
}
test('本机入口拒绝未登录、示例、外部助手、局域网和注入参数。只发送自愿提交的请求',async t=>{
 const {server,call,activate}=await run(t)
 assert.equal((await call('',undefined,{Authorization:''})).status,401)
 assert.equal((await call('',undefined,{'X-Studio-Space':'demo'})).status,403)
 const {route}=server.studio.routes.match('POST','/api/v1/agent/drawings/file')
 assert.equal(route.need,'admin')
 for(const params of [{via:'lan'},{identity:{kind:'token'}},{identity:{kind:'device'}}])await assert.rejects(route.handler({via:'loop',space:'private',identity:{kind:'session'},...params}),{status:403})
 assert.equal((await call('/start',{id:'tasks',action:'enable',model:'',cmd:'never'})).status,400)
 assert.equal((await call('/start',{id:'tasks',action:'enable',model:'hosted'})).status,409)
 assert.equal((await call('/start',{id:'tasks',action:'restore',model:''})).status,400)
 assert.equal((await call('/plan',{text:'帮我找 A-103',model:''})).value.id,'drawings')
 assert.equal((await call('/plan',{text:'检查这份任务清单',model:''})).value.id,'tasks')
 assert.equal((await call('/tasks/example',{})).status,409)
 await activate('tasks')
 assert.equal((await call('/tasks/file',sample('tasks.csv'))).value.affected,2)
 assert.equal((await call('/teach',{id:'tasks',label:'每周核对'})).status,200)
 assert.equal((await call('/plan',{text:'每周核对',model:''})).value.via,'learned')
 const x=(await call()).value.tools.find(x=>x.id==='tasks')
 assert.equal((await call('/rate',{id:x.lastWork.id,rating:1})).status,200)
 assert(!JSON.stringify((await call('/report')).value).includes('每周核对'))
 assert.equal((await call('/stop',{id:'tasks'})).status,200)
 assert.equal((await call('/tasks/file',sample('tasks.csv'))).status,409)
})
test('HTTP 本机 PDF 导入、重启工具、原页预览及删除。请求体、检索内容及文件名不写日志',{skip:process.platform!=='darwin'},async t=>{
 const {call,activate,folder}=await run(t)
 await activate('drawings')
 const scope='owner',file='虚构测试稿-77.pdf',headers={'X-File-Name':encodeURIComponent(file),'X-Agent-Scope':scope}
 const bytes=sample('sample-a.pdf')
 const added=await call('/drawings/file',bytes,headers)
 assert.equal(added.value.indexed,2)
 assert((await call('/drawings/file',bytes,headers)).value.duplicate)
 assert.equal((await call('/drawings/file',bytes,{...headers,'X-Agent-Scope':'sample'})).status,409)
 assert.equal((await call('/drawings/file',bytes,{...headers,'X-Agent-Scope':'unknown-project'})).status,409)
 const id=added.value.id
 await call('/stop',{id:'drawings'});await activate('drawings')
 const result=await call('/drawings/find',{scope,q:'A-103'})
 assert.equal(result.value.hits[0].name,file);assert.equal(result.value.hits[0].page,2)
 const page=await call('/drawings/page',{scope,id,page:2})
 assert.equal(page.value.readUInt32BE(16),1740)
 assert.equal((await call('/drawings/remove',{scope,id})).status,200)
 assert.equal((await call('/drawings/list',{scope})).value.files.length,0)
 for(const k of readdirSync(join(folder,'logs'))){
  const data=readFileSync(join(folder,'logs',k),'utf8')
  for(const p of [file,'A-103',encodeURIComponent(file),id,'Window Elevation'])assert(!data.includes(p))
 }
})
test('自备模型只返回注册工具或恢复动作，限定输入、模型变化、异常输出和重试',async t=>{
 const store=openStore(base(t));t.after(()=>store.close())
 const calls=[];let answer={route:'tasks'}
 const ai=createAI({store,fetch:async(url,o)=>{calls.push(JSON.parse(o.body));return Response.json({choices:[{message:{content:JSON.stringify(answer)},finish_reason:'stop'}]})}})
 const model=ai.addModel({name:'本机模拟',preset:'custom',model:'test',baseUrl:'http://127.0.0.1:9999/v1',key:'testkey'})
 const {stamp}=ai.deployModel()
 const ask=(kind,v)=>ai.agentChoice(kind,v,stamp,'2026-12-24',new AbortController().signal)
 assert.equal(await ask('intent','周五检查任务清单'),'tasks')
 const facts={capability:'drawings',system:'darwin',arch:'arm64',problem:'timeout',raw:'local-private'}
 answer={route:'retry'};assert.equal(await ask('repair',facts),'retry')
 assert(!JSON.stringify(calls[1]).includes('local-private'))
 answer={route:'tasks',payload:'unexpected'};await assert.rejects(ask('intent','帮我看看'))
 ai.editModel(model.id,{model:'changed'});await assert.rejects(ask('intent','新任务'))
 assert.equal(calls.length,3)
})
