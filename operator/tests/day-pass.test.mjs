process.env.STUDIO_CHAT_ENDPOINT='https://model.example.invalid/v1/chat/completions'
process.env.STUDIO_CHAT_MODEL='studio-chat'
import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto'
import {dayPass,requestAdvice,fetchModule} from '../day/issuer.mjs'
import {project,validFacts,acceptRoute,DAY,model,payload,prompt} from '../../studio/程序/src/projects/archive/recipe.mjs'
import {signed} from '../../studio/程序/src/projects/archive/advisor.mjs'

const peer='100.64.0.2'
const env={os:'mac',arch:'arm64',runtime:'absent',failed:'none',proof:'none'}
function setup(){
 let n=Date.now()
 const key=generateKeyPairSync('ed25519').privateKey
 const pass=dayPass({peer,now:()=>n,provider:async f=>f.proof==='passed'?'extend':'portable_github'})
 function make(facts=env,k=key){
  const q=signed(k,facts)
  q.stamp=n
  q.signature=sign(null,payload(q),k).toString('base64url')
  return q
 }
 return {pass,make,now:()=>n,advance:v=>{n+=v}}
}
test('首次激活开始 24 小时，不按自然日，不因重试续时；到点停用',async()=>{
 const h=setup()
 h.advance(65*60000)
 const v=await h.pass.act(peer,h.make())
 assert.equal(v.until,h.now()+DAY)
 h.advance(DAY-1)
 assert.equal((await h.pass.act(peer,h.make())).until,v.until)
 h.advance(1)
 await assert.rejects(h.pass.act(peer,h.make()),/closed/)
 assert.equal(h.pass.publicStatus().calls,2)
})
test('未激活的临时入口到期自动关闭，人工停用立即生效',async()=>{
 const h=setup();h.advance(7200000)
 await assert.rejects(h.pass.act(peer,h.make()),/closed/)
 const revoked=setup();revoked.pass.revoke()
 await assert.rejects(revoked.pass.act(peer,revoked.make()),/closed/)
})
test('绑定单个内网来源和设备，拒绝重复请求、未经批准字段和非部署请求',async()=>{
 const h=setup(),q=h.make()
 await assert.rejects(h.pass.act('100.64.0.3',q),/closed/)
 await assert.rejects(h.pass.act(peer,{...q,stamp:q.stamp+500000}),/clock/)
 await assert.rejects(h.pass.act(peer,{...q,signature:randomBytes(64).toString('base64url')}),/invalid/)
 await assert.rejects(h.pass.act(peer,{...q,messages:[]}),/invalid/)
 await assert.rejects(h.pass.act(peer,{...q,facts:{...env,path:'ignored'}}),/invalid/)
 await assert.rejects(h.pass.act(peer,h.make({...env,proof:'passed'})),/invalid/)
 assert.equal(h.pass.publicStatus().activated,false)
 await h.pass.act(peer,q)
 await assert.rejects(h.pass.act(peer,q),/replay/)
 await assert.rejects(h.pass.act(peer,h.make(env,generateKeyPairSync('ed25519').privateKey)),/device/)
 assert.equal(h.pass.publicStatus().calls,1)
})
test('单机短时限频，冷却后可继续，当天授权不变',async()=>{
 const h=setup()
 for(let i=0;i<6;i++)await h.pass.act(peer,h.make())
 await assert.rejects(h.pass.act(peer,h.make()),/rate/)
 const until=h.pass.publicStatus().until
 h.advance(60000)
 const res=await h.pass.act(peer,h.make())
 assert.equal(res.number,7);assert.equal(res.until,until)
})
test('只发送有限环境和状态，不接受任意网址、模型命令或聊天字段',async()=>{
 assert.equal(validFacts({...env,text:'message'}),false)
 assert.equal(acceptRoute(env,{route:'local_github'}),false)
 assert.equal(acceptRoute({...env,runtime:'full'},{route:'local_github'}),true)
 assert.equal(acceptRoute({...env,failed:'source'},{route:'portable_github'}),false)
 const p=prompt(env)
 assert.deepEqual(JSON.parse(p.messages[1].content).environment,env)
 const fetcher=answer=>async(url,opts)=>{
  assert.equal(url,'https://model.example.invalid/v1/chat/completions')
  assert.equal(JSON.parse(opts.body).model,model)
  assert.equal(opts.redirect,'error')
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]})
 }
 assert.equal(await requestAdvice('test',env,undefined,fetcher({route:'portable_github'})),'portable_github')
 await assert.rejects(requestAdvice('test',env,undefined,fetcher({route:'portable_github',run:'x'})),/model/)
 const refuse=()=>assert.fail('unexpected network')
 await assert.rejects(fetchModule('../other',refuse),/invalid/)
 await assert.rejects(fetchModule(Object.keys(project.files)[0],async()=>new Response('wrong')),/integrity/)
})
