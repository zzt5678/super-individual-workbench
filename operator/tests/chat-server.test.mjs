process.env.STUDIO_CHAT_ENDPOINT='https://model.example.invalid/v1/chat/completions'
process.env.STUDIO_CHAT_MODEL='studio-chat'
import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {passage as relay} from '../chat/service.mjs'
import {old18,parseStream,providerInput,stream} from '../chat/old18.mjs'
import {envelope,uid} from '../../studio/程序/src/desk/link.mjs'
import {MODEL,packet} from '../../studio/程序/src/desk/protocol.mjs'
import {checkTexts,validOld} from '../../studio/程序/src/desk/agent-wire.mjs'
// What 1.8 asks and gets; a scripted provider stands in for the model.
const passage=({provider,...o})=>relay({...o,old:{...old18(''),answer:provider}})
const peer='100.64.0.1'
const key=generateKeyPairSync('ed25519').privateKey
const input=(options={})=>({text:'试写一份简讯',history:[],style:'简洁',mode:'general',id:uid(),trial:0,status:'sample',...options})
const answer=(delta,reason=null)=>'data: '+JSON.stringify({choices:[{delta,finish_reason:reason}]})+'\n\n'
const end='data: [DONE]\n\n'
async function* split(s){const b=Buffer.from(s);for(let i=0;i<b.length;i+=3)yield b.subarray(i,i+3)}
test('流式内容跨 UTF8 和事件边界不丢字，未收到结束事件不报成功',async()=>{
 let v=''
 const chunks=answer({role:'assistant'})+answer({content:'你好'})+answer({content:'，工作台。'},'stop')
 assert.deepEqual(await parseStream(split(chunks+end),u=>{v+=u.text}),{finished:true,partial:false})
 assert.equal(v,'你好，工作台。')
 await assert.rejects(parseStream(split(chunks),()=>{}),/truncated/)
})
test('只采纳一个已登记的工具提议，拒绝无关参数和额外调用',async()=>{
 const tool=(name,args,i=0)=>({tool_calls:[{index:i,type:'function',function:{name,arguments:args}}]})
 const row=answer(tool('preferences','{"industry":'))+answer(tool('','"理发店"}'),'tool_calls')+end
 assert.deepEqual(await parseStream(split(row),()=>{}),{tool:'preferences',args:{industry:'理发店'}})
 for(const delta of [tool('workbench','{"name":"other"}'),tool('preferences','{"code":"a"}'),tool('record','{"name":"todo","title":"A"}',1)])await assert.rejects(parseStream(split(answer(delta,'tool_calls')+end),()=>{}),/tool/)
})
test('接口拒绝用户自定模型、提示角色、历史泄漏、密钥和重放',async()=>{
 for(const opts of [{system:'another'},{mode:'root'},{model:'unused'},{history:[{role:'assistant',content:'a'}]},{text:'sk-'+'S'.repeat(22)},{history:[{question:'test',answer:'密码: 12345678'}]}])assert(!validOld(input(opts)))
 let n=0
 const until=Date.now()+20000
 const pass=passage({peer,until,provider:async()=>{n++;return {finished:true}}})
 const call=(q,ip=peer)=>pass.run(ip,q,()=>{},new AbortController().signal)
 const valid=envelope(key,input())
 const wrong={...valid,input:{...valid.input,mode:'root'}};wrong.signature=sign(null,packet(wrong),key).toString('base64url');await assert.rejects(call(wrong),/invalid/);assert.equal(n,0)
 await assert.rejects(call(valid,'100.64.1.2'),/expired/)
 await assert.rejects(call({...valid,ts:0}),/clock/)
 await assert.rejects(call({...valid,input:input()}),/invalid/)
 assert.equal(n,0)
 assert.equal((await call(valid)).until,until)
 await assert.rejects(call(valid),/duplicate/)
 await assert.rejects(call(envelope(key,valid.input)),/duplicate/)
 await assert.rejects(call(envelope(generateKeyPairSync('ed25519').privateKey,input())),/binding/)
 assert.equal(n,1)
})
test('沿用原授权截止时间，到点中止，不能通过新会话续期',async()=>{
 let ms=Date.now()
 const until=ms+9000,records=[]
 const pass=passage({peer,until,provider:async()=>{ms=until;return {finished:true}},now:()=>ms,log:v=>records.push(v)})
 const q=envelope(key,input())
 for(let i=0;i<2;i++)await assert.rejects(pass.run(peer,q,()=>{},new AbortController().signal),/expired/)
 assert.equal(records.length,1)
 assert.equal(records[0].until,until)
 assert(!JSON.stringify(records).includes(q.input.text))
})
test('验收只允许两条固定试题，用户正常聊天工具按需加载，分工不调用执行工具',async()=>{
 const pass=passage({peer,until:Date.now()+60000,provider:async()=>({finished:true})})
 const call=q=>pass.run(peer,envelope(key,q),()=>{},new AbortController().signal)
 const a=input({text:checkTexts[0],trial:1}),b=input({text:checkTexts[1],trial:2,history:[{question:checkTexts[0],answer:'收到'}]})
 assert(!providerInput(a).tools)
 assert(!providerInput(input({mode:'collaborate'})).tools)
 assert.equal(providerInput(input({mode:'setup'})).tools.length,1)
 await assert.rejects(call(b),/duplicate/)
 await call(a);await call(b)
 await assert.rejects(call({...a,id:uid()}),/duplicate/)
 assert.equal(pass.state().calls,2)
 assert.throws(()=>envelope(key,input({text:'新题',trial:1})),/invalid/)
})
test('旧工作台遇到新服务照旧能用：回答不超过它收得下的长度，也不超过模型写得了的；厂商要的参数名照样用',async t=>{
 const env=v=>{for(const [k,x] of Object.entries(v)){process.env[k]=x;t.after(()=>{delete process.env[k]})}},sent=[]
 const ask=q=>stream('mock',q,()=>{},new AbortController().signal,async(url,o)=>{sent.push(JSON.parse(o.body));return new Response(answer({content:'好'},'stop')+end)}),{style,...rest}=input(),agent=context=>({...rest,style,mode:'agent',agent:{active:['plan'],context,observations:[]}})
 await ask(input());await ask(agent('短'));await ask(agent('长'.repeat(40000)));assert.deepEqual(sent.map(b=>b.max_tokens),[4096,4096,384000])
 env({STUDIO_CHAT_MAX_OUTPUT:'2000',STUDIO_CHAT_TOKEN_PARAM:'max_completion_tokens'});await ask(agent('短'));assert.equal(sent[3].max_completion_tokens,2000);assert.equal('max_tokens' in sent[3],false)
})
test('没有预先配对的服务也办得完一件很多步的事',async()=>{
 const pass=passage({peer,until:Date.now()+60000,provider:async()=>({finished:true})});for(let i=0;i<40;i++)await pass.run(peer,envelope(key,input()),()=>{},new AbortController().signal);assert.equal(pass.state().calls,40)
})
test('固定模型与服务器地址，返回严格限制，模拟接口不联网',async()=>{
 const out=[]
 await stream('mock',input(),u=>out.push(u),new AbortController().signal,async(url,opts)=>{
  assert.equal(url,'https://model.example.invalid/v1/chat/completions')
  assert.equal(opts.redirect,'error')
  const request=JSON.parse(opts.body)
  assert.equal(request.model,MODEL)
  assert.equal(request.stream,true)
  assert.equal(request.messages[0].role,'system')
  return new Response(answer({content:'好'},'stop')+end)
 })
 assert.deepEqual(out,[{text:'好'}])
})
