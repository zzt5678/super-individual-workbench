// The model relay against a scripted provider on loopback. No real provider, no real key.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createServer as createTcp} from 'node:net'
import {once} from 'node:events'
import {execFileSync,spawn} from 'node:child_process'
import {existsSync,mkdtempSync,rmSync,readFileSync,readdirSync,writeFileSync,chmodSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {createRelay,shape,classify} from '../brain/relay.mjs'
import {openLedger,digest,DAY} from '../brain/ledger.mjs'
import {TEMPLATE,check,providerKey,privateHost} from '../brain/config.mjs'
import {main,checkUpstream} from '../brain/manage.mjs'
import {createModel,decodeActivation} from '../../studio/程序/src/brain/model.mjs'
const REPO=fileURLToPath(new URL('../../',import.meta.url)),inGit=existsSync(join(REPO,'.git'))
const KEY='sk-provider-0123456789abcdef',dirs=[],closers=[]
const temp=()=>{const d=mkdtempSync(join(tmpdir(),'studio-relay-'));dirs.push(d);return d}
after(async()=>{for(const c of closers)await c();for(const d of dirs)rmSync(d,{recursive:true,force:true})})
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');closers.push(()=>new Promise(ok=>{s.closeAllConnections();s.close(ok);s.closeAllConnections()}));return 'http://127.0.0.1:'+s.address().port}
// ---------- scripted provider ----------
const frame=v=>'data: '+JSON.stringify(v)+'\n\n',END='data: [DONE]\n\n'
const say=(content,finish=null,more={})=>frame({id:'x',model:'vendor-large',choices:[{index:0,delta:{content},finish_reason:finish}],...more})
const spent=(input,output,cached=0)=>frame({choices:[],usage:{prompt_tokens:input,completion_tokens:output,prompt_tokens_details:{cached_tokens:cached}}})
const sse=res=>res.writeHead(200,{'Content-Type':'text/event-stream'})
async function provider(){
 const seen=[],p={seen,script:(req,body,res)=>{sse(res);res.end(say('好','stop')+spent(10,5)+END)}}
 const server=createServer(async(req,res)=>{
  const parts=[];for await(const b of req)parts.push(b)
  const body=JSON.parse(Buffer.concat(parts).toString()),call={body,headers:req.headers,gone:false,socket:req.socket}
  res.on('close',()=>{call.gone=!res.writableFinished})
  seen.push(call);p.script(req,body,res,call)
 })
 p.base=await listen(server)
 return p
}
const settings=(base,{limits,seconds,upstream,...more}={})=>check({...TEMPLATE,public:'https://ai.shop.test/v1/chat/completions',...more,
 upstream:{...TEMPLATE.upstream,endpoint:base+'/v1/chat/completions',model:'vendor-large',...upstream},limits:{...TEMPLATE.limits,...limits},seconds:{...TEMPLATE.seconds,...seconds}})
async function setup(options={}){
 const p=await provider(),dir=temp(),logs=[],clock={now:Date.parse('2026-12-26T04:00:00Z')},config=settings(p.base,options)
 const db=openLedger(join(dir,'relay.sqlite')),relay=createRelay({db,config,key:KEY,now:options.real?Date.now:()=>clock.now,log:v=>logs.push(v)})
 const base=await listen(relay);closers.push(()=>{try{db.close()}catch{}})
 const add=(name,v={})=>db.add({name,until:clock.now+30*DAY,daily:0,monthly:0,perMinute:1000,concurrency:5,...v},clock.now)
 const send=(token,body={},init={})=>fetch(base+'/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:typeof body==='string'?body:JSON.stringify({model:'whatever',messages:[{role:'user',content:'你好'}],stream:true,...body}),...init})
 const account=async token=>(await fetch(base+'/v1/account',{headers:{Authorization:'Bearer '+token}})).json()
 return {p,dir,logs,clock,config,db,relay,base,add,send,account}
}
const problem=async r=>{const text=await r.text();assert(!text.includes(KEY)&&!text.includes('sk-'),text);const v=JSON.parse(text);assert.equal(typeof v.error.message,'string');assert.match(v.error.message,/^[\u4e00-\u9fff]/);return [r.status,v.error.code]}
const until=async(fn,ms=3000)=>{const t=Date.now();while(!fn()){if(Date.now()-t>ms)throw Error('waited too long for '+fn);await wait(5)}}

test('内容到一段转一段，字节不变，供应商密钥和模型由网关决定',async()=>{
 const x=await setup(),{token}=x.add('甲店')
 let next
 x.p.script=async(req,body,res)=>{sse(res);res.write(say('第一段'));await new Promise(ok=>{next=ok});res.write(say('第二段','stop'));res.end(spent(100,20,60)+END)}
 const r=await x.send(token),reader=r.body.getReader(),dec=new TextDecoder()
 assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/event-stream/);assert.equal(r.headers.get('x-accel-buffering'),'no')
 // The provider sends its second piece only after the first one has reached the customer.
 let text=dec.decode((await reader.read()).value,{stream:true})
 assert.equal(text,say('第一段'));next()
 for(;;){const {done,value}=await reader.read();if(done)break;text+=dec.decode(value,{stream:true})}
 assert.equal(text,say('第一段')+say('第二段','stop')+spent(100,20,60)+END)
 const call=x.p.seen[0]
 assert.equal(call.headers.authorization,'Bearer '+KEY);assert.equal(call.body.model,'vendor-large')
 assert.deepEqual((await x.account(token)).daily,{used:120,limit:0})
})
test('一个字被拆到几次网络包里也不会坏，连续两次用同一条连接',async()=>{
 const x=await setup(),{token}=x.add('甲店'),whole=Buffer.from(say('整改通知单：灶台边缘有 3 处裂纹')+say('，周五前修好','stop')+spent(9,9)+END)
 x.p.script=async(req,body,res)=>{sse(res);res.socket.setNoDelay(true);for(let i=0;i<whole.length;i+=7){res.write(whole.subarray(i,i+7));if(i%70===0)await wait(1)}res.end()}
 for(let i=0;i<2;i++)assert.deepEqual(Buffer.from(await (await x.send(token)).arrayBuffer()),whole)
 assert.equal(x.p.seen[0].socket,x.p.seen[1].socket)
})
test('客户点停止，厂商那边立刻断开，用量按估算记上，名额放出来',async()=>{
 const x=await setup(),{token}=x.add('甲店',{concurrency:1}),stop=new AbortController()
 x.p.script=(req,body,res)=>{sse(res);res.write(say('写了一半的回答'))}
 const r=await x.send(token,{messages:[{role:'user',content:'请'.repeat(1000)}]},{signal:stop.signal}),reader=r.body.getReader()
 await reader.read();assert.equal(x.relay.relay.active(),1)
 stop.abort();await reader.read().catch(()=>{})
 await until(()=>x.p.seen[0].gone&&x.relay.relay.active()===0)
 const used=(await x.account(token)).daily.used
 assert(used>=700&&used<=760,String(used))
 assert.equal(x.logs.at(-1).code,'cancelled')
 // Stopped before the first word: the question itself was already sent, so it is counted too.
 x.p.script=()=>{};const early=new AbortController(),p=x.send(token,{messages:[{role:'user',content:'请'.repeat(1000)}]},{signal:early.signal}).catch(()=>{})
 await until(()=>x.p.seen.length===2);early.abort();await p;await until(()=>x.relay.relay.active()===0)
 assert((await x.account(token)).daily.used>=used+700)
})
test('用量到了当天停，第二天恢复，月上限单独算',async()=>{
 const x=await setup(),{token,customer}=x.add('甲店',{daily:1000})
 x.p.script=(req,body,res)=>{sse(res);res.end(say('好','stop')+spent(800,100)+END)}
 assert.equal((await x.send(token)).status,200);await until(()=>x.relay.relay.active()===0)
 assert.equal((await (await x.send(token)).text()).includes('[DONE]'),true)          // 900 of 1000: this one crosses the line and still finishes
 assert.deepEqual(await problem(await x.send(token)),[429,'quota'])
 assert.equal(x.p.seen.length,2);assert.equal((await x.account(token)).daily.used,1800)
 x.clock.now=Date.parse('2026-12-26T15:59:00Z');assert.deepEqual(await problem(await x.send(token)),[429,'quota'])
 x.clock.now=Date.parse('2026-12-26T16:01:00Z')                                     // midnight in Shanghai
 assert.equal((await x.send(token)).status,200);await until(()=>x.relay.relay.active()===0)
 assert.deepEqual([(await x.account(token)).daily.used,(await x.account(token)).month.used],[900,2700])
 x.db.limit(customer.id,{daily:0,monthly:2700})
 assert.deepEqual(await problem(await x.send(token)),[429,'quota'])
 x.clock.now=Date.parse('2026-12-31T17:00:00Z');assert.equal((await x.send(token)).status,200)
})
test('几个问题同时进行时，正在用的也算进额度',async()=>{
 const x=await setup(),{token}=x.add('甲店',{daily:1000}),open=[]
 x.p.script=(req,body,res)=>{sse(res);res.write(say('…'));open.push(res)}
 const big={messages:[{role:'user',content:'请'.repeat(1600)}]}
 const first=await x.send(token,big);assert.equal(first.status,200)
 assert.deepEqual(await problem(await x.send(token,big)),[429,'quota'])
 open[0].end(say('','stop')+spent(10,1)+END);await first.text()
 assert.equal((await x.send(token,{})).status,200);open[1].end(END)
})
test('到期、停用、换码、删除、乱写的令牌都进不来，说法各不相同',async()=>{
 const x=await setup(),{token,customer}=x.add('甲店',{until:Date.parse('2026-12-27T00:00:00Z')})
 assert.equal((await x.send(token)).status,200)
 x.db.pause(customer.id,true);const paused=await x.send(token);assert.match((await paused.clone().json()).error.message,/停用/);assert.deepEqual(await problem(paused),[403,'expired'])
 assert.equal((await x.account(token)).state,'paused');x.db.pause(customer.id,false)
 x.clock.now=Date.parse('2026-12-27T00:00:00Z');const late=await x.send(token);assert.match((await late.clone().json()).error.message,/到期|到了/);assert.deepEqual(await problem(late),[403,'expired'])
 assert.equal((await x.account(token)).state,'expired')
 x.db.renew(customer.id,x.clock.now+DAY);assert.equal((await x.send(token)).status,200)
 const again=x.db.rotate(customer.id).token
 assert.deepEqual(await problem(await x.send(token)),[401,'key']);assert.equal((await x.send(again)).status,200)
 x.db.remove(customer.id);assert.deepEqual(await problem(await x.send(again)),[401,'key'])
 for(const bad of ['wbk_wrongwrongwrongwrong','x',"' OR 1=1 --------------"])assert.deepEqual(await problem(await x.send(bad)),[401,'key'])
 for(const path of ['/v1/models','/v1/account'])assert.equal((await fetch(x.base+path)).status,401)
 assert.equal(x.p.seen.length,3)
 assert(!readdirSync(x.dir).some(f=>readFileSync(join(x.dir,f)).includes(token)),'令牌原文不应写进账本')
 assert.equal(digest(token).length,64)
})
test('只转发允许的字段，上限和厂商开关由配置决定',async()=>{
 const x=await setup({maxOutput:4096,upstream:{tokenParam:'max_completion_tokens',extra:{thinking:{type:'enabled'},temperature:null}}}),{token}=x.add('甲店')
 const tools=[{type:'function',function:{name:'find_people',description:'查员工',parameters:{type:'object',properties:{}}}}]
 const messages=[{role:'user',content:'谁有空'},{role:'assistant',content:null,reasoning_content:'先查一下',tool_calls:[{id:'c1',type:'function',function:{name:'find_people',arguments:'{}'}}]},{role:'tool',tool_call_id:'c1',content:'[]'}]
 await (await x.send(token,{model:'gpt-expensive',messages,tools,tool_choice:'none',temperature:1.5,max_tokens:999999,n:5,user:'甲',logprobs:true,stream_options:{include_usage:false},store:true})).text()
 assert.deepEqual(x.p.seen[0].body,{model:'vendor-large',messages,tools,tool_choice:'none',max_completion_tokens:4096,thinking:{type:'enabled'},stream:true,stream_options:{include_usage:true}})
 await (await x.send(token,{stream:false,max_tokens:50})).text()
 assert.deepEqual([x.p.seen[1].body.stream,x.p.seen[1].body.stream_options,x.p.seen[1].body.max_completion_tokens],[false,undefined,50])
 const only=settings('http://127.0.0.1:1',{upstream:{toolChoiceNone:false}})
 assert.deepEqual(Object.keys(shape({messages,tools,tool_choice:'none',temperature:.3},only)),['model','messages','temperature','max_tokens','stream'])
 for(const bad of [{messages:[]},{messages:'你好'},{messages:[null]},{tools:[{type:'web_search'}]},{tools:{}},{tool_choice:'required'},{tool_choice:{type:'function'}}])assert.deepEqual(await problem(await x.send(token,bad)),[400,'request'])
 assert.deepEqual(await problem(await x.send(token,'{"messages":')),[400,'request'])
 assert.equal(x.p.seen.length,2)
})
test('很大的工具参数和结果能来回，超过上限说清楚',async()=>{
 const x=await setup({limits:{bodyMB:6}}),{token}=x.add('甲店'),args=JSON.stringify({rows:Array.from({length:17000},(_,i)=>['客户'+i,'1,2'+i,'备注'.repeat(20)])})
 x.p.script=(req,body,res)=>{sse(res);res.write(frame({choices:[{index:0,delta:{tool_calls:[{index:0,id:'c1',type:'function',function:{name:'save_rows',arguments:args}}]},finish_reason:null}]}));res.end(frame({choices:[{index:0,delta:{},finish_reason:'tool_calls'}]})+spent(5,5)+END)}
 const messages=[{role:'user',content:'整理'},{role:'assistant',content:null,tool_calls:[{id:'c0',type:'function',function:{name:'read',arguments:args}}]},{role:'tool',tool_call_id:'c0',content:args}]
 const text=await (await x.send(token,{messages})).text()
 assert(args.length>1e6);assert.equal(JSON.parse(text.split('\n')[0].slice(5)).choices[0].delta.tool_calls[0].function.arguments,args)
 assert.deepEqual(x.p.seen[0].body.messages,messages)
 // The customer still gets the reason although it was not done sending.
 const r=await x.send(token,{messages:[{role:'user',content:'x'.repeat(7*1048576)}]});assert.deepEqual(await problem(r),[413,'context'])
 assert.equal((await x.send(token)).status,200);assert.equal(x.p.seen.length,2)
})
test('厂商各种报错都换成我们自己的说法，密钥和原话不外传，也不收客户的量',async()=>{
 const x=await setup(),{token}=x.add('甲店'),leak='Incorrect API key provided: '+KEY
 const cases=[[401,{error:{message:leak,code:'invalid_api_key'}},502,'server'],[403,{error:{message:leak}},502,'server'],[402,{error:{message:'Insufficient Balance'}},502,'server'],[429,{error:{message:'rate limit '+KEY}},429,'busy'],[500,leak,502,'server'],[503,'',429,'busy'],[504,'<html>gateway</html>',504,'timeout'],[404,{error:{message:'model not found'}},502,'model'],[400,{error:{message:"This model's maximum context length is 131072 tokens"}},400,'context'],[400,{error:{message:'bad field'}},400,'request'],[302,'',502,'server']]
 for(const [status,body,want,code] of cases){
  x.p.script=(req,b,res)=>{res.writeHead(status,{'Content-Type':'application/json',...(status===429?{'Retry-After':'7'}:{}),...(status===302?{Location:'http://127.0.0.1:9/'}:{})});res.end(typeof body==='string'?body:JSON.stringify(body))}
  const r=await x.send(token),wait=r.headers.get('retry-after');assert.deepEqual(await problem(r),[want,code],String(status));if(status===429)assert.equal(wait,'7')
 }
 assert.equal((await x.account(token)).daily.used,0)
 const logged=JSON.stringify(x.logs);assert(!logged.includes(KEY)&&!logged.includes('Incorrect'));assert.match(logged,/upstream_key:invalid_api_key/);assert.match(logged,/upstream_balance/)
})
test('厂商答非所问、答一半断掉、流里报错，客户都能分清',async()=>{
 const x=await setup(),{token}=x.add('甲店')
 const tail=async()=>{const t=await (await x.send(token)).text();assert(!t.includes('sk-')&&!t.includes('[DONE]'),t);return JSON.parse(t.trim().split('\n').at(-1).slice(5)).error.code}
 for(const body of ['<html><body>维护中</body></html>','','{"ok":true}','null','data'])for(const type of ['text/html','text/event-stream']){
  x.p.script=(req,b,res)=>{res.writeHead(200,{'Content-Type':type});res.end(body)}
  assert.deepEqual(await problem(await x.send(token)),[502,'server'],JSON.stringify(body))
 }
 x.p.script=(req,b,res)=>{sse(res);res.end(frame({error:{message:'overloaded '+KEY,type:'overloaded_error'}}))};assert.deepEqual(await problem(await x.send(token)),[429,'busy'])
 x.p.script=(req,b,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'余额不足'}}))};assert.deepEqual(await problem(await x.send(token)),[502,'server'])
 x.p.script=(req,b,res)=>{sse(res);res.write(say('开头'));res.end(frame({error:{message:'boom '+KEY}}))};assert.equal(await tail(),'server')
 x.p.script=(req,b,res)=>{sse(res);res.write(say('开头'));res.end('data: {"choices":[{"del\n\n')};assert.equal(await tail(),'server')
 x.p.script=(req,b,res)=>{sse(res);res.end(say('开头'))};assert.equal(await tail(),'network')
 x.p.script=(req,b,res)=>{sse(res);res.write(say('开头'));setTimeout(()=>res.destroy(),20)};assert.equal(await tail(),'network')
 x.p.script=(req,b,res)=>{res.destroy()};assert.deepEqual(await problem(await x.send(token)),[502,'network'])
 // No [DONE], but a proper finish: complete.
 x.p.script=(req,b,res)=>{sse(res);res.end(say('完整','stop').trimEnd())};assert.match(await (await x.send(token)).text(),/完整/);assert.equal(x.logs.at(-1).code,undefined)
 // One JSON object although a stream was asked for.
 const one={choices:[{index:0,message:{role:'assistant',content:'一次给完'},finish_reason:'stop'}],usage:{prompt_tokens:3,completion_tokens:4}}
 x.p.script=(req,b,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(one,null,2))};const r=await x.send(token);assert.match(r.headers.get('content-type'),/json/);assert.deepEqual(await r.json(),one)
})
test('等太久会停：连不上、一直不开口、说到一半没声音',async()=>{
 const x=await setup({seconds:{first:.15,idle:.15,beat:60}}),{token}=x.add('甲店')
 x.p.script=()=>{};assert.deepEqual(await problem(await x.send(token)),[504,'timeout']);await until(()=>x.p.seen[0].gone)
 x.p.script=(req,b,res)=>{sse(res);res.write(say('说到一半'))};const t=await (await x.send(token)).text();assert.match(t,/说到一半/);assert.match(t,/"code":"timeout"/);await until(()=>x.p.seen[1].gone)
 // Finished, but the provider leaves the connection open: that is an answer, not a timeout.
 x.p.script=(req,b,res)=>{sse(res);res.write(say('说完了','stop')+END)};const s=Date.now();assert.equal(await (await x.send(token)).text(),say('说完了','stop')+END);assert(Date.now()-s<140)
 x.p.script=(req,b,res)=>{sse(res);res.write(say('说完了','stop'))};assert.equal(await (await x.send(token)).text(),say('说完了','stop'))
 const dead=createRelay({db:x.db,config:settings('http://127.0.0.1:1'),key:KEY}),base=await listen(dead)
 assert.deepEqual(await problem(await fetch(base+'/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+token},body:'{"messages":[{"role":"user","content":"在吗"}],"stream":true}'})),[502,'network'])
})
test('对方只接电话不说话，也会按连不上处理',async()=>{
 const silent=createTcp(()=>{}),sockets=[];silent.on('connection',x=>sockets.push(x));silent.listen(0,'127.0.0.1');await once(silent,'listening');closers.push(()=>new Promise(ok=>{sockets.forEach(x=>x.destroy());silent.close(ok)}))
 const x=await setup({upstream:{endpoint:'https://127.0.0.1:'+silent.address().port+'/v1/chat/completions'},seconds:{connect:.15}}),{token}=x.add('甲店')
 assert.deepEqual(await problem(await x.send(token)),[502,'network']);assert.equal(x.logs.at(-1).why,'connect_timeout')
})
test('客户那边读得慢，网关不囤货，内容也不缺',async()=>{
 // Bytes, not a string: Node 24 can lose 'drain' for a server that writes multi-byte strings, and this fake would hang.
 const x=await setup(),{token}=x.add('甲店'),piece=Buffer.from(say('慢'.repeat(4000))),count=1500;let held=0
 x.p.script=async(req,b,res)=>{sse(res);for(let i=0;i<count;i++)if(!res.write(piece)){held++;await once(res,'drain')}res.end(say('','stop')+END)}
 const r=await x.send(token),reader=r.body.getReader(),total=piece.length*count+Buffer.byteLength(say('','stop')+END);let n=(await reader.read()).value.length;await wait(150)
 // With nobody reading, the provider is held back too instead of the whole answer piling up here.
 const passed=held;await wait(100);assert.equal(held,passed)
 assert(held>0);for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length}
 assert.equal(n,total);await until(()=>x.relay.relay.active()===0);assert.equal(x.logs.at(-1).out,total)
})
test('模型想得久时先报平安，之后出错也说得清楚',async()=>{
 const x=await setup({seconds:{beat:.05}}),{token}=x.add('甲店')
 x.p.script=async(req,b,res)=>{await wait(180);sse(res);res.end(say('想好了','stop')+END)}
 const r=await x.send(token),t=await r.text();assert.equal(r.status,200);assert.match(t,/^: keep-alive\n/);assert(t.endsWith(say('想好了','stop')+END))
 x.p.script=async(req,b,res)=>{await wait(120);res.writeHead(429);res.end('{"error":{"message":"'+KEY+'"}}')}
 const late=await (await x.send(token)).text();assert(!late.includes(KEY));assert.match(late,/data: \{"error":\{"code":"busy"/)
})
test('厂商关掉旧连接时悄悄重来一次，不让客户看到',async()=>{
 const x=await setup(),{token}=x.add('甲店');await (await x.send(token)).text()
 const first=x.p.seen[0].socket,ok=x.p.script;let cut=0
 x.p.script=(req,b,res,call)=>{if(call.socket===first&&!cut++)return first.resetAndDestroy();ok(req,b,res)}
 const r=await x.send(token);assert.equal(r.status,200);await r.text();assert.deepEqual([cut,x.p.seen.length],[1,3])
})
test('没有用量数字时按字数估，缓存可以打折',async()=>{
 const x=await setup({limits:{cachedWeight:.1}}),{token,customer}=x.add('甲店')
 x.p.script=(req,b,res)=>{sse(res);res.end(say('答'.repeat(100),'stop')+END)}
 await (await x.send(token,{messages:[{role:'user',content:[{type:'text',text:'问'.repeat(100)},{type:'image_url',image_url:{url:'data:image/png;base64,'+'A'.repeat(200000)}}]}]})).text()
 const a=(await x.account(token)).daily.used;assert(a>1600&&a<1700,String(a));assert.equal(x.db.days(customer.id,'2026-12')[0].estimated,1)
 x.p.script=(req,b,res)=>{sse(res);res.end(say('好','stop')+frame({choices:[],usage:{prompt_tokens:1000,completion_tokens:50,prompt_cache_hit_tokens:900}})+END)}
 await (await x.send(token)).text();assert.equal((await x.account(token)).daily.used,a+100+90+50)
})
test('两位客户互不影响：名额、次数、用量、账号都分开',async()=>{
 const x=await setup(),a=x.add('甲店',{concurrency:1,perMinute:2}),b=x.add('乙店',{daily:500}),held=[]
 x.p.script=(req,body,res)=>{sse(res);res.write(say(body.messages[0].content));held.push(res)}
 const first=await x.send(a.token,{messages:[{role:'user',content:'甲的账'}]})
 const full=await x.send(a.token);assert.equal(full.headers.get('retry-after'),'3');assert.deepEqual(await problem(full),[429,'busy'])
 const other=await x.send(b.token,{messages:[{role:'user',content:'乙的账'}]});assert.equal(other.status,200)
 held[0].end(say('','stop')+spent(100,1)+END);held[1].end(say('','stop')+spent(7,1)+END)
 const [ta,tb]=await Promise.all([first.text(),other.text()]);assert(ta.includes('甲的账')&&!ta.includes('乙的账'));assert(tb.includes('乙的账')&&!tb.includes('甲的账'))
 const va=await x.account(a.token),vb=await x.account(b.token)
 assert.deepEqual([va.name,va.daily.used,vb.name,vb.daily,vb.month.used],['甲店',101,'乙店',{used:8,limit:500},8])
 x.p.script=(req,body,res)=>{sse(res);res.end(say('好','stop')+END)}
 await (await x.send(a.token)).text()                                               // second accepted call within the minute
 const many=await x.send(a.token);assert(Number(many.headers.get('retry-after'))>0);assert.deepEqual(await problem(many),[429,'busy'])
 assert.equal((await x.send(b.token)).status,200)
 x.clock.now+=61000;assert.equal((await x.send(a.token)).status,200)
})
test('问的和答的不进日志，也不进账本',async()=>{
 const x=await setup(),{token}=x.add('甲店'),secret='张三欠款八万六',reply='建议先发对账单'
 x.p.script=(req,b,res)=>{sse(res);res.end(say(reply,'stop')+spent(20,6)+END)};await (await x.send(token,{messages:[{role:'user',content:secret}]})).text()
 x.p.script=(req,b,res)=>{res.writeHead(400);res.end(JSON.stringify({error:{message:'cannot read: '+secret}}))};await (await x.send(token,{messages:[{role:'user',content:secret}]})).text()
 await x.send(token,'不是 JSON '+secret);await until(()=>x.relay.relay.active()===0)
 const files=readdirSync(x.dir).map(f=>readFileSync(join(x.dir,f)))
 for(const word of [secret,reply,token,KEY]){assert(!JSON.stringify(x.logs).includes(word));assert(!files.some(b=>b.includes(word)),word)}
 assert.deepEqual(Object.keys(x.logs[0]).sort(),['ev','first','id','in','ms','out','status','tokens','up']);assert.deepEqual(x.logs[0].tokens,[20,0,6])
})
test('用量写不进去时先不放行，写得进去就补上',async()=>{
 const x=await setup(),{token}=x.add('甲店'),record=x.db.record;await (await x.send(token)).text()
 x.db.record=()=>{throw Object.assign(Error('full'),{code:'ERR_SQLITE_ERROR'})}
 assert.equal((await x.send(token)).status,200);await until(()=>x.logs.some(l=>l.ev==='ledger'))
 assert.deepEqual(await problem(await x.send(token)),[502,'server']);x.db.record=record
 assert.equal((await x.send(token)).status,200);await until(()=>x.relay.relay.active()===0);assert.equal((await x.account(token)).daily.used,45)
})
test('其他地址：健康检查不用令牌，模型只有一个，别的都没有',async()=>{
 const x=await setup(),{token}=x.add('甲店'),get=(p,o={})=>fetch(x.base+p,{headers:{Authorization:'Bearer '+token},...o})
 assert.deepEqual(await (await fetch(x.base+'/health')).json(),{ok:true})
 assert.deepEqual((await (await get('/v1/models')).json()).data.map(m=>[m.id,m.context,m.max_output]),[['workbench',1000000,384000]])
 assert.equal((await get('/v1/embeddings')).status,404);assert.equal((await get('/__proto__')).status,404);assert.equal((await get('/v1/chat/completions')).status,405)
})
test('配置写错会指出是哪一项',()=>{
 const ok=settings('http://127.0.0.1:1');assert.equal(ok.upstream.model,'vendor-large')
 const bad=(v,re)=>assert.throws(()=>check({...TEMPLATE,public:'https://ai.shop.test/v1/chat/completions',...v,upstream:{...ok.upstream,...v.upstream}}),re)
 assert.throws(()=>check(TEMPLATE),/还没有填好/)
 bad({upstream:{endpoint:'http://api.vendor.com/v1/chat/completions'}},/https/);bad({upstream:{endpoint:'https://u:p@api.vendor.com/v1/chat/completions'}},/不带账号/)
 bad({upstream:{extra:{model:'x'}}},/不能写 model/);bad({upstream:{extra:{stream_options:null}}},/stream_options/);bad({limits:{daily:-1}},/limits\.daily/);bad({zone:'火星'},/zone/);bad({public:'http://ai.shop.test/v1/chat/completions'},/https/)
 for(const [h,v] of [['127.0.0.1',1],['10.1.2.3',1],['172.20.0.1',1],['172.32.0.1',0],['100.64.1.1',1],['8.8.8.8',0],['localhost',1],['gpu.internal',1],['localhost.evil.com',0],['[::1]',1],['fcbank.com',0]])assert.equal(privateHost(h),!!v,h)
 assert.equal(classify(400,{error:{message:'Range of input length should be [1, 1000], input is too long'}}).code,'context')
 const d=temp(),f=join(d,'provider.key');assert.throws(()=>providerKey(d,{}),/没有找到/);writeFileSync(f,KEY+'\n',{mode:0o644})
 if(process.platform!=='win32')assert.throws(()=>providerKey(d,{}),/chmod 600/)
 chmodSync(f,0o600);assert.equal(providerKey(d,{}),KEY);assert.equal(providerKey(d,{STUDIO_BRAIN_KEY:'sk-from-env-1'}),'sk-from-env-1');assert.throws(()=>providerKey(d,{STUDIO_BRAIN_KEY:'在这里填密钥'}),/内容不对/)
})
test('管理命令：开通、看、续、改、停、换、删、对账',async()=>{
 const p=await provider(),dir=temp(),env={STUDIO_BRAIN_DIR:dir},lines=[]
 let clock=Date.parse('2026-12-26T04:00:00Z')
 const run=async(...a)=>{lines.length=0;await main(a,{env,out:t=>lines.push(String(t)),tty:true,now:()=>clock});return lines.join('\n')}
 await assert.rejects(run('customer','list'),/init/)
 assert.match(await run('init'),/provider\.key/);await assert.rejects(run('init'),/没有改动/);await assert.rejects(run('customer','list'),/还没有填好/)
 if(process.platform!=='win32')assert.equal(statSync(join(dir,'config.json')).mode&0o777,0o600)
 const save=v=>writeFileSync(join(dir,'config.json'),JSON.stringify({...settings(p.base),...v}))
 save({public:'https://ai.example.com/v1/chat/completions'});await assert.rejects(run('customer','add','青禾商行'),/示例网址/);save({})
 const out=await run('customer','add','青禾商行','--days','30','--daily','50万','--label','青禾助手'),code=/WBAI1\.\S+/.exec(out)[0]
 const v=JSON.parse(Buffer.from(code.slice(6),'base64url').toString())
 assert.deepEqual([v.e,v.m,v.n,v.u,Object.keys(v).join('')],['https://ai.shop.test/v1/chat/completions','workbench','青禾助手',clock+30*DAY,'emknu'])
 assert.deepEqual((({endpoint,model,key,label,until})=>[endpoint,model,key,label,until])(decodeActivation(code)),[v.e,v.m,v.k,v.n,v.u])   // the workbench reads it the same way
 await assert.rejects(run('customer','add','青禾商行'),/已经有叫/);await assert.rejects(run('customer','add','乙','--daily','很多'),/--daily/);await assert.rejects(run('customer','add','乙','--days','0'),/--days/);await assert.rejects(run('customer','add'),/名称/);await assert.rejects(run('customer','list','--days','3'),/不用 --days/);await assert.rejects(run('constructor'),/没有这个命令/)
 await assert.rejects(main(['customer','add','丙店'],{env,out:()=>{},tty:false}),/终端/)
 const table=await run('customer','list');assert.match(table,/青禾商行\s+正常\s+2027-01-25\s+0\s+500,000/);assert(!table.includes(v.k))
 assert.match(await run('customer','renew','青禾商行','--until','2027-06-30'),/到期 2027-06-30/)
 await assert.rejects(run('customer','renew','青禾商行','--until','2026-12-20'),/已经过去/);assert.match(await run('customer','list'),/正常\s+2027-06-30/)
 assert.match(await run('customer','limit','青禾商行','--daily','0','--rpm','9'),/每日 不限.*每分钟 9 次/);await assert.rejects(run('customer','limit','青禾商行'),/写明/)
 assert.match(await run('customer','pause','青禾商行'),/已停用/);assert.match(await run('customer','list'),/停用/);assert.match(await run('customer','resume','青禾商行'),/已恢复/)
 const file=join(dir,'brain-model.local.json');await run('customer','rotate','青禾商行','--file',file)
 const made=JSON.parse(readFileSync(file,'utf8'));assert.notEqual(made.key,v.k);assert.equal(made.until,undefined);assert.equal(made.endpoint,v.e)
 const ledger=openLedger(join(dir,'relay.sqlite'));assert.equal(ledger.byToken(v.k),null);const id=ledger.byToken(made.key).id
 await assert.rejects(run('customer','rotate','青禾商行','--file',file),/没有覆盖/);assert.equal(ledger.byToken(made.key).id,id)           // refused before the old code was replaced
 const lost=join(dir,'没有这个文件夹','x.json');await assert.rejects(run('customer','rotate','青禾商行','--file',lost),/没有做任何改动.*文件夹不存在/);assert.equal(ledger.byToken(made.key).id,id)   // nowhere to put the new code: the old one still works
 await assert.rejects(run('customer','add','乙店','--file',lost),/没有做任何改动/);await assert.rejects(run('customer','add','青禾商行','--file',join(dir,'y.json')),/已经有叫/);assert(!existsSync(join(dir,'y.json')));assert.doesNotMatch(await run('customer','list'),/乙店/)
 ledger.record(id,'2026-12-26',{input:1000,cached:400,output:200,counted:1200});ledger.record(id,'2026-12-27',{input:10,output:5,counted:15,estimated:1});ledger.close()
 assert.match(await run('usage'),/青禾商行\s+2\s+2\s+0\s+1,010\s+400\s+205\s+1,215\s+1/);assert.match(await run('usage','青禾商行'),/2026-12-27\s+1/);assert.match(await run('usage','--month','2026-11'),/没有用量/);await assert.rejects(run('usage','--month','12月'),/--month/)
 await assert.rejects(run('customer','remove','青禾商行'),/--yes/);assert.match(await run('customer','remove',id,'--yes'),/已删除/);assert.match(await run('usage'),/（已删除）/);await assert.rejects(run('customer','pause',id),/没有这位客户/)
})
test('客户的开通信息、本机设置、评测报告和打好的包，放在仓库里也不会被提交；开通文件换别的名字不给写',{skip:!inGit},async()=>{
 const git=(args,input='')=>execFileSync('git',['-c','core.quotepath=off',...args],{cwd:REPO,input,encoding:'utf8'}).split('\0').filter(Boolean)
 const names=['青禾商行.local.json','conversation.json','激活码.txt','青禾商行-激活码.txt','.studio-brain/config.json','.studio-brain/provider.key','.studio-operator/cards.sqlite','试用/public.json','试用/tls.crt','改前.json','部署-改后.json','老板工作台.app/Contents/Info.plist','青禾商行.zip',
  ...['install.key','studio.sqlite','studio.sqlite-wal','ai-config.json','ai-keys.json','brain-model.json','brain-calendars.json','brain-index.sqlite','workshop-secrets.json','desk-device.pem','device.pem','managed-device.pem','managed-state.local.json','projects.local.json','logs/studio.log'].map(n=>'试用数据/'+n),
  ...['conversation','brain-model','reader-binding','day-project','desktop-seat'].map(n=>'studio/程序/'+n+'.local.json')]
 assert.deepEqual(git(['check-ignore','--no-index','-z','--stdin'],names.join('\0')),names)
 assert.deepEqual(git(['ls-files','-z','-ci','--exclude-per-directory=.gitignore']),[])   // and nothing that belongs in the repository is caught
 const p=await provider(),dir=temp(),run=(...a)=>main(a,{env:{STUDIO_BRAIN_DIR:dir},out:()=>{},tty:true})
 writeFileSync(join(dir,'config.json'),JSON.stringify(settings(p.base)));openLedger(join(dir,'relay.sqlite')).close()
 await assert.rejects(run('customer','add','丁店','--file',join(REPO,'丁店.json')),/以 \.local\.json 结尾/)
 assert(!existsSync(join(REPO,'丁店.json')));const l=openLedger(join(dir,'relay.sqlite'));assert.equal(l.list().length,0);l.close()
})
test('自检：流式工具调用、结果回传、厂商原话只给发行方看',async()=>{
 const p=await provider(),config=settings(p.base)
 const call=(delta,finish=null)=>frame({choices:[{index:0,delta,finish_reason:finish}]})
 p.script=(req,b,res)=>{sse(res);if(b.messages.at(-1).role==='tool'){assert.equal(b.messages[1].reasoning_content,'要查天气');return res.end(say('小雨，9 度','stop')+END)}
  res.end(call({reasoning_content:'要查天气'})+call({tool_calls:[{index:0,id:'c1',type:'function',function:{name:'get_weather',arguments:'{"ci'}}]})+call({tool_calls:[{index:0,function:{arguments:'ty":"上海"}'}}]})+call({},'tool_calls')+spent(90,12)+END)}
 const r=await checkUpstream(config,KEY,{loop:true});assert.equal(r.ok,true,r.lines.join('\n'));assert.match(r.lines.join('\n'),/工具调用：可用.*工具结果回传：可用/s)
 p.script=(req,b,res)=>{sse(res);res.end(say('上海今天不错','stop')+END)};assert.equal((await checkUpstream(config,KEY)).ok,false)
 p.script=(req,b,res)=>{res.writeHead(401);res.end(JSON.stringify({error:{message:'bad key '+KEY}}))};const e=(await checkUpstream(config,KEY)).lines.join('\n');assert.match(e,/状态 401/);assert.match(e,/〔密钥〕/);assert(!e.includes(KEY))
 const off=structuredClone(config);off.upstream.endpoint='http://127.0.0.1:1/v1/chat/completions';assert.match((await checkUpstream(off,KEY)).lines.join('\n'),/连不上 127\.0\.0\.1:1（connect:/)   // no answer at all: say why
})
test('工作台自己的模型客户端接得上：回答、工具、到期、忙',async()=>{
 const x=await setup({real:true}),{token,customer}=x.add('甲店',{until:Date.now()+DAY}),folder=temp()
 const model=createModel({folder,env:{STUDIO_CHAT_ENDPOINT:x.base+'/v1/chat/completions',STUDIO_CHAT_MODEL:'workbench',STUDIO_CHAT_KEY:token},backoff:1,retries:2})
 x.p.script=(req,b,res)=>{sse(res);res.end(frame({choices:[{index:0,delta:{reasoning_content:'想',tool_calls:[{index:0,id:'c1',type:'function',function:{name:'f',arguments:'{"a":1}'}}]},finish_reason:'tool_calls'}]})+spent(30,4,20)+END)}
 const r=await model.chat({messages:[{role:'user',content:'查'}],tools:[{type:'function',function:{name:'f',parameters:{type:'object'}}}]})
 assert.deepEqual([r.calls[0].args,r.reasoning,r.usage],[{a:1},'想',{input:30,output:4,cached:20}])
 const code=async()=>{try{await model.chat({messages:[{role:'user',content:'查'}]});return 'ok'}catch(e){return e.code}}
 x.p.script=(req,b,res)=>{res.writeHead(401);res.end('{"error":{"message":"bad"}}')};assert.equal(await code(),'server')     // our key trouble never looks like the customer's
 x.p.script=(req,b,res)=>{res.writeHead(400);res.end('{"error":{"message":"maximum context length exceeded"}}')};assert.equal(await code(),'context')
 x.p.script=(req,b,res)=>{res.writeHead(429);res.end('{}')};assert.equal(await code(),'busy')
 x.db.pause(customer.id,true);assert.equal(await code(),'expired');x.db.pause(customer.id,false);x.db.rotate(customer.id);assert.equal(await code(),'key')
})
test('重启时有长回答在写，新来的问题也不会被挡在门外',{skip:process.platform==='win32'},async()=>{
 const p=await provider(),dir=temp(),relay=fileURLToPath(new URL('../brain/relay.mjs',import.meta.url));p.script=(req,b,res)=>{sse(res);const i=setInterval(()=>res.write(say('字')),50);res.on('close',()=>clearInterval(i))}
 writeFileSync(join(dir,'config.json'),JSON.stringify({...settings(p.base),listen:{host:'127.0.0.1',port:0}}));writeFileSync(join(dir,'provider.key'),KEY,{mode:0o600});const db=openLedger(join(dir,'relay.sqlite')),{token}=db.add({name:'甲店',until:Date.now()+DAY,daily:0,perMinute:9,concurrency:2});db.close()
 const child=spawn(process.execPath,[relay],{env:{PATH:process.env.PATH,STUDIO_BRAIN_DIR:dir}});let text='';child.stdout.on('data',b=>{text+=b});closers.push(()=>child.kill('SIGKILL'));await until(()=>/已启动 (\S+?)，/.test(text))
 const r=await fetch(/已启动 (\S+?)，/.exec(text)[1]+'/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({messages:[{role:'user',content:'写长'}],stream:true})}),reader=r.body.getReader();await reader.read()
 // A workbench tries again for about nine seconds before it says that it cannot connect.
 const t0=Date.now(),ended=once(child,'exit');child.kill('SIGTERM');await assert.rejects(async()=>{for(;;)if((await reader.read()).done)break});await Promise.race([ended,wait(9000).then(()=>assert.fail('还没有关掉'))]);assert.ok(Date.now()-t0<7000)
})
test('作为服务启动，重启时让正在写的回答写完',{skip:process.platform==='win32'},async()=>{
 const p=await provider(),dir=temp(),relay=fileURLToPath(new URL('../brain/relay.mjs',import.meta.url));let release
 writeFileSync(join(dir,'config.json'),JSON.stringify({...settings(p.base),listen:{host:'127.0.0.1',port:0}}))
 const start=()=>{const c=spawn(process.execPath,[relay],{env:{PATH:process.env.PATH,STUDIO_BRAIN_DIR:dir}});c.text='';for(const s of [c.stdout,c.stderr])s.on('data',b=>{c.text+=b});return c}
 const none=start();const [exit]=await once(none,'close');assert.equal(exit,1);assert.match(none.text,/没有找到厂商密钥/)
 writeFileSync(join(dir,'provider.key'),KEY,{mode:0o600});const db=openLedger(join(dir,'relay.sqlite')),{token}=db.add({name:'甲店',until:Date.now()+DAY,daily:0,perMinute:9,concurrency:2});db.close()
 p.script=async(req,b,res)=>{sse(res);res.write(say('前半'));await new Promise(ok=>{release=ok});res.end(say('后半','stop')+END)}
 const child=start();await until(()=>/已启动 (\S+?)，/.test(child.text));const base=/已启动 (\S+?)，/.exec(child.text)[1]
 const r=await fetch(base+'/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({messages:[{role:'user',content:'机密问题'}],stream:true})}),reader=r.body.getReader()
 await reader.read();child.kill('SIGTERM');await wait(80);assert.equal(child.exitCode,null);release()
 let rest='';for(;;){const {done,value}=await reader.read();if(done)break;rest+=Buffer.from(value)}
 assert.match(rest,/后半/);if(child.exitCode===null)await once(child,'exit');assert.equal(child.exitCode,0)
 assert(!child.text.includes('机密')&&!child.text.includes(token)&&!child.text.includes(KEY));assert.match(child.text,/"ev":"call"/)
})
