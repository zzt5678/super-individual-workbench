// The strict model path of the old skill page (src/transport.mjs) and the address rule it shares with the assistant.
// Local fake answers only. Nothing leaves this computer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {callProvider,endpoint,isLocalHost,ollamaContext,AIError} from '../src/transport.mjs'
const answer=(status,v)=>new Response(typeof v==='string'?v:JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}})
const said=text=>({choices:[{message:{content:text},finish_reason:'stop'}]})
const model={url:'http://127.0.0.1:1/v1/chat/completions',protocol:'chat',model:'m'}
test('地址检查：外网必须 https，本机和内网可以 http，不能带用户名',()=>{
 assert.equal(endpoint('https://a.example.com/v1/','/chat/completions').href,'https://a.example.com/v1/chat/completions')
 for(const ok of ['http://127.0.0.1:11434','http://192.168.1.8:11434','http://studio.local/v1'])assert(endpoint(ok,''))
 for(const [bad,re] of [['http://a.example.com',/https/],['https://u:p@a.example.com',/用户名/],['不是地址',/完整地址/],['ftp://127.0.0.1',/https/]])assert.throws(()=>endpoint(bad,''),re,bad)
 assert(isLocalHost('LOCALHOST')&&isLocalHost('[::1]')&&!isLocalHost('192.168.1.8'))
})
test('失败归类：密钥、额度、模型不存在、连不上都说人话；忙和服务出错只重试一次；密钥只进请求头',async()=>{
 process.env.STUDIO_TEST_KEY='sk-strict-1'
 try{
  const cases=[[401,{error:{message:'invalid api key'}},'key',1],[402,{},'quota',1],[404,{error:{message:'model not found'}},'model',1],[400,{error:'bad'},'request',1],[429,{},'busy',2],[500,{},'server',2],[200,'不是 JSON','server',2],[200,said(''),'empty',1]]
  for(const [status,body,code,calls] of cases){
   let n=0
   const e=await callProvider({...model,keyEnv:'STUDIO_TEST_KEY'},'问',async(url,init)=>{n++;assert.equal(init.headers.Authorization,'Bearer sk-strict-1');assert(!init.body.includes('sk-strict'));return answer(status,body)},{retryDelay:1}).catch(e=>e)
   assert(e instanceof AIError,code);assert.equal(e.code,code,status+' '+JSON.stringify(body));assert.equal(n,calls,code);assert.match(e.message,/^[\u4e00-\u9fff]/)
  }
  let n=0
  assert.equal(await callProvider(model,'问',async()=>++n===1?answer(503,{}):answer(200,said('第二次好了')),{retryDelay:1}),'第二次好了')
  assert.equal((await callProvider(model,'问',async()=>{throw Object.assign(Error('x'),{cause:{code:'ECONNREFUSED'}})}).catch(e=>e)).code,'network')
  assert.equal((await callProvider({...model,keyEnv:'STUDIO_NO_SUCH_KEY'},'问',async()=>assert.fail('没有密钥不该发')).catch(e=>e)).code,'key')
 }finally{delete process.env.STUDIO_TEST_KEY}
})
test('Ollama：按内容长短要上下文，8k / 16k / 32k，长了不会被悄悄截掉开头',async()=>{
 for(const [chars,want] of [[10,8192],[6000,8192],[7000,16384],[16000,32768],[100000,32768]])assert.equal(ollamaContext(chars),want,String(chars))
 let body
 assert.equal(await callProvider({...model,protocol:'ollama'},'z'.repeat(9000),async(url,init)=>{body=JSON.parse(init.body);return answer(200,{message:{content:'好'},done_reason:'stop'})}),'好')
 assert.equal(body.options.num_ctx,16384);assert.equal(body.stream,false)
})
