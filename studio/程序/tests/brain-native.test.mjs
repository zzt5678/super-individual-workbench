// Native mode on the signed line, end to end: the assistant's model client, the signed request, the service's own checks
// and a scripted vendor behind it. Nothing leaves this computer and no real model is called.
import test from 'node:test'
import assert from 'node:assert/strict'
import https from 'node:https'
import {createServer} from 'node:http'
import {createServer as plug,connect} from 'node:net'
import {syncBuiltinESMExports} from 'node:module'
import {execFileSync} from 'node:child_process'
import {createHash,createPublicKey,createPrivateKey,generateKeyPairSync,sign} from 'node:crypto'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync,chmodSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createModel,check,fromUpstream,assembler,argumentsOf,encodeActivation,fitted,told,thinkingWhole,tokensOf} from '../src/brain/model.mjs'
import {hide,guarded,nativeInput} from '../src/brain/link.mjs'
import {envelope,uid,conversationLink} from '../src/desk/link.mjs'
import {validNative,packet} from '../src/desk/protocol.mjs'
import {passage,native,passable,outgoing,serve,publicFacts,halt} from '../../../operator/chat/service.mjs'
import {old18,providerInput} from '../../../operator/chat/old18.mjs'
import {facts,complete} from '../../../operator/provider.mjs'
import {classify} from '../../../operator/brain/classify.mjs'
import {openSessions} from '../src/brain/session.mjs'
import {createMemory} from '../src/brain/memory.mjs'
import {createAgent} from '../src/brain/agent.mjs'
import {openStore} from '../src/store.mjs'
process.env.STUDIO_CHAT_ENDPOINT='https://model.example.invalid/v1/chat/completions';process.env.STUDIO_CHAT_MODEL='vendor-large'
const PEER='127.0.0.1',CONFIG={ip:'100.100.1.1',port:24000,cert:'-----BEGIN CERTIFICATE-----\nx',until:Date.now()+864e5,activation:'activation-for-test',agentVersion:1}
const folder=t=>{const d=mkdtempSync(join(tmpdir(),'native-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d}
const tool=(name,properties={})=>({type:'function',function:{name,description:'测试用',parameters:{type:'object',properties}}}),TOOLS=[tool('find',{q:{type:'string'}}),tool('add_todo',{body:{type:'string'}})]
const user=content=>({role:'user',content}),frame=v=>'data: '+JSON.stringify(v)+'\n\n',END='data: [DONE]\n\n'
const piece=(delta,finish_reason=null)=>frame({id:'x',model:'vendor-large',choices:[{index:0,delta,finish_reason}]}),USED=frame({choices:[],usage:{prompt_tokens:1000,completion_tokens:50,prompt_cache_hit_tokens:900}})
const call=(index,name,args,id='call_'+name)=>[piece({tool_calls:[{index,id,type:'function',function:{name,arguments:''}}]}),...args.match(/[\s\S]{1,5}/g).map(a=>piece({tool_calls:[{index,function:{arguments:a}}]}))]
// A vendor on loopback. Each step: a string (plain answer), a list of chunks, or (body,res,req) → anything.
async function vendor(t,steps){
 const seen=[],server=createServer(async(req,res)=>{
  const parts=[];for await(const b of req)parts.push(b)
  const body=JSON.parse(Buffer.concat(parts));seen.push({body,auth:req.headers.authorization})
  const s=steps.length>1?steps.shift():steps[0]
  if(typeof s==='function')return s(body,res,req)
  if(s.status){res.writeHead(s.status,{'Content-Type':'application/json'});return res.end(JSON.stringify(s.body??{}))}
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  for(const c of typeof s==='string'?[piece({content:s}),piece({},'stop'),USED,END]:s)res.write(c)
  res.end()
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>{server.closeAllConnections();server.close()})
 return {seen,fetch:(url,o)=>{assert.equal(url,'https://model.example.invalid/v1/chat/completions');return fetch('http://127.0.0.1:'+server.address().port+'/v1/x',o)}}
}
// The service in front of it, with a paired device as in operator/chat/device.mjs. `older` answers like the one from before.
function service(v,{older=false,options}={}){
 const key=generateKeyPairSync('ed25519').privateKey,device=createHash('sha256').update(createPublicKey(key).export({format:'der',type:'spki'})).digest('hex'),known=new Set(),logs=[],asked=[]
 const remember=(...ids)=>{const two=ids.slice(0,2);if(two.some(i=>known.has(i)))return false;two.forEach(i=>known.add(i));return true}
 const line=passage({peer:PEER,until:CONFIG.until,device,remember,log:l=>logs.push(l),provider:(i,emit,signal)=>native('key-of-the-operator',i,emit,signal,v.fetch,options),old:old18('key-of-the-operator',v.fetch)})
 const state={older}
 const connect=()=>({send:async(input,delta,signal)=>{
  asked.push(input.mode);if(state.older&&['native','facts'].includes(input.mode))throw Error('invalid')
  // Through JSON, as on the wire.
  return line.run(PEER,JSON.parse(JSON.stringify(envelope(key,input))),e=>{const x=JSON.parse(JSON.stringify(e));if(x.beat)return;delta(['native','facts'].includes(input.mode)?x:x.text)},signal||new AbortController().signal)
 }})
 return {connect,logs,asked,state,line,key}
}
async function setup(t,steps,o={}){
 const v=await vendor(t,steps),s=service(v,o),dir=folder(t),file=join(dir,'conversation.local.json');writeFileSync(file,JSON.stringify(CONFIG))
 const clock={now:Date.now()},model=createModel({folder:dir,env:{STUDIO_LINK:file},backoff:1,device:dir,connect:s.connect,now:()=>clock.now,...o.model})
 return {v,...s,dir,file,model,clock}
}
const env=(t,values)=>{const was={};for(const [k,v] of Object.entries(values)){was[k]=process.env[k];process.env[k]=v}t.after(()=>{for(const [k,v] of Object.entries(was))if(v===undefined)delete process.env[k];else process.env[k]=v})}

test('原样送到：消息、工具、思考、两个一起的调用和用量都在；下一轮把上一轮的思考一字不差带回去',async t=>{
 env(t,{STUDIO_CHAT_EXTRA:'{"thinking":{"type":"enabled"},"reasoning_effort":"high","messages":[]}'})
 const first=[piece({role:'assistant',content:null,reasoning_content:'先查'}),piece({reasoning_content:'王总，\n再记。'}),...call(0,'find','{"q":"王总"}'),...call(1,'add_todo','{"body":"回电话"}'),piece({},'tool_calls'),USED,END]
 const x=await setup(t,[first,'查到两条。']),ev=[],system={role:'system',content:'你是示例小店的内置助手。'},messages=[system,user('查一下王总，再记个回电话')]
 const a=await x.model.chat({messages,tools:TOOLS,onEvent:e=>ev.push(e.type)})
 assert.deepEqual(a.calls.map(c=>[c.id,c.name,c.args]),[['call_find','find',{q:'王总'}],['call_add_todo','add_todo',{body:'回电话'}]]);assert.equal(a.reasoning,'先查王总，\n再记。')
 assert.deepEqual(a.usage,{input:1000,output:50,cached:900});assert.deepEqual(ev,['reasoning','reasoning','call','call'])
 const sent=x.v.seen[0];assert.equal(sent.auth,'Bearer key-of-the-operator')
 assert.deepEqual(sent.body,{model:'vendor-large',messages,tools:TOOLS,tool_choice:'auto',stream:true,stream_options:{include_usage:true},max_tokens:384000,thinking:{type:'enabled'},reasoning_effort:'high'})
 messages.push(a.message,...a.calls.map(c=>({role:'tool',tool_call_id:c.id,content:'{"rows":["甲"]}'})))
 const b=await x.model.chat({messages,tools:TOOLS});assert.equal(b.text,'查到两条。')
 assert.deepEqual(x.v.seen[1].body.messages,messages);assert.equal(x.v.seen[1].body.messages[2].reasoning_content,'先查王总，\n再记。')
 assert.deepEqual(x.asked,['native','native']);assert.deepEqual(x.logs.map(l=>l.status),['tool','reply']);assert.equal(JSON.stringify(x.logs).includes('王总'),false)
})
test('以前没有带思考的轮次：先注明没有，厂商还不收就写成一段记录；老板只看到答案',async t=>{
 const no={status:400,body:{error:{message:'The `reasoning_content` in the thinking mode must be passed back to the API.',type:'invalid_request_error'}}}
 const old=[user('问一'),{role:'assistant',content:null,tool_calls:[{id:'a',type:'function',function:{name:'find',arguments:'{"q":"甲"}'}}]},{role:'tool',tool_call_id:'a',content:'甲欠 300 元'},{role:'assistant',content:'答一'},user('问二')]
 const x=await setup(t,[no,no,'好了。','接着好。']);assert.equal((await x.model.chat({messages:old,tools:TOOLS})).text,'好了。')
 const [a,b,c]=x.v.seen.map(s=>s.body.messages);assert.deepEqual(a,old);assert.deepEqual(b.filter(m=>m.role==='assistant').map(m=>m.reasoning_content),['',''])
 assert.deepEqual(c.map(m=>m.role),['user','user','user']);assert.match(c[1].content,/find \{"q":"甲"\}\n {2}结果：甲欠 300 元\n- 你说：答一/)
 // Known from now on: the next question goes through at once, and a turn with thinking stays a turn.
 await x.model.chat({messages:[...old,{role:'assistant',content:'好了。',reasoning_content:'想'},user('问三')],tools:TOOLS});assert.equal(x.v.seen.length,4);assert.deepEqual(x.v.seen[3].body.messages.at(-2),{role:'assistant',content:'好了。',reasoning_content:'想'})
 // The gateway of operator/brain says the same with its own word.
 assert.equal(classify(400,no.body).code,'reasoning');const g=fromUpstream(400,'{"error":{"code":"reasoning","message":"x"}}');assert.deepEqual([g.code,g.reasoning],['request',true])
 assert.equal(thinkingWhole(old),old);assert.deepEqual(thinkingWhole([...old,{role:'assistant',content:'x',reasoning_content:'想'}]).filter(m=>m.role==='assistant').map(m=>m.reasoning_content),['','','想'])
})
test('旧的服务不认识新格式：当次就换回老办法，半小时内直接用老办法，之后再试',async t=>{
 const x=await setup(t,[[...call(0,'plan','{"steps":[{"name":"find","args":{"q":"甲"}}]}'),piece({},'tool_calls'),END],'第二次。','第三次。'],{older:true}),ask=()=>x.model.chat({messages:[{role:'system',content:'岗位'},user('老板说：查一下甲')],tools:TOOLS})
 const a=await ask();assert.deepEqual(a.calls.map(c=>[c.name,c.args]),[['find',{q:'甲'}]]);assert.deepEqual(x.asked,['native','agent']);assert.equal(x.v.seen[0].body.tools[0].function.name,'plan');assert.equal(x.model.config().vision,false)
 assert.equal((await ask()).text,'第二次。');assert.deepEqual(x.asked,['native','agent','agent'])
 x.state.older=false;x.clock.now+=31*60000;assert.equal((await ask()).text,'第三次。');assert.equal(x.asked.at(-1),'native');assert.deepEqual(x.v.seen[2].body.tools,TOOLS)
})
test('几个请求同时办；第九个说忙，等一下自己再来',async t=>{
 let live=0,peak=0;const slow=async(b,res)=>{peak=Math.max(peak,++live);await wait(60);live--;res.writeHead(200,{'Content-Type':'text/event-stream'});res.end(piece({content:b.messages[0].content},'stop')+END)}
 const x=await setup(t,[slow]),r=await Promise.all(['甲','乙'].map(m=>x.model.chat({messages:[user(m)]})));assert.deepEqual(r.map(a=>a.text),['甲','乙']);assert.equal(peak,2)
 const run=()=>{const q=envelope(x.key,nativeInput({messages:[user('x')]}));return x.line.run(PEER,q,()=>{},new AbortController().signal)}
 const nine=await Promise.allSettled(Array.from({length:9},run));assert.deepEqual(nine.map(v=>v.status),[...Array(8).fill('fulfilled'),'rejected']);assert.equal(nine[8].reason.message,'busy');assert.equal(peak,8)
 const ac=new AbortController(),gone=x.model.chat({messages:[user('停')],signal:ac.signal});await wait(10);ac.abort();await assert.rejects(gone,e=>e.code==='cancelled')
})
test('想得很久也不会当成断线：一直报平安；厂商真的没有声音了才算断',async t=>{
 const lines=[],hold=async(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});for(let i=0;i<4;i++){res.write(': keep-alive\n\n');await wait(20)}res.end(piece({content:'想好了'},'stop')+END)}
 const v=await vendor(t,[hold,(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.write(': x\n')}]),input=nativeInput({messages:[user('难题')]}),go=o=>native('k',input,l=>lines.push(l),new AbortController().signal,v.fetch,o)
 await go({beat:15,quiet:60});assert.deepEqual(lines[0],{facts:{native:true,context:1000000,maxOutput:384000,vision:false,atOnce:8}});assert.ok(lines.filter(l=>l.beat).length>=3);assert.deepEqual(lines.find(l=>l.d),{d:{content:'想好了'},f:'stop'})
 const n=lines.length;await assert.rejects(go({beat:10,quiet:50}),/^Error: timeout$/);const after=lines.length;assert.ok(after>n);await wait(40);assert.equal(lines.length,after,'结束以后不再报')
})
test('厂商说了什么就报什么：太长、没钱、参数不对、限流、断线各是各的，原话不外传',async t=>{
 const err=(status,message)=>({status,body:{error:{message}}}),secret='sk-operator-secret-1234567890'
 const cases=[[err(400,"This model's maximum context length is 1000000 tokens"),'context',1],[err(402,'Insufficient Balance'),'quota',1],[err(400,'bad field '+secret),'request',1],[err(429,'rate limit'),'busy',4],[err(401,'Incorrect API key '+secret),'server',4],[err(500,'x'),'server',4],[(b,res)=>res.destroy(),'network',4],[(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.write(piece({content:'写到一'}));setTimeout(()=>res.destroy(),5)},'network',4],[[frame({error:{message:'context length exceeded'}})],'context',1]]
 for(const [step,code,times] of cases){
  const x=await setup(t,[step],{model:{retries:4}});let reset=0
  if(code==='busy')x.model.chat=((f)=>o=>Promise.race([f(o),wait(300).then(()=>{throw Object.assign(Error('busy'),{code:'busy'})})]))(x.model.chat)   // it waits 2.5 s between tries
  await assert.rejects(x.model.chat({messages:[user('在吗')],onEvent:e=>e.type==='reset'&&reset++}),e=>{assert.equal(e.code,code,JSON.stringify(step));assert.equal((e.message+e.detail).includes('secret'),false);return true})
  if(code!=='busy')assert.equal(x.v.seen.length,times,code);assert.equal(JSON.stringify(x.logs).includes('secret'),false);if(typeof step==='function'&&step.toString().includes('写到一'))assert.ok(reset>=3)
 }
 // The service tells a wrong native request from one it does not know.
 const v=await vendor(t,['好']),s=service(v),bad=envelope(s.key,nativeInput({messages:[user('x')]}));bad.input={...bad.input,tools:[{type:'web_search'}]}
 await assert.rejects(s.line.run(PEER,bad,()=>{},new AbortController().signal),/^Error: request$/);assert.equal(v.seen.length,0)
})
test('服务先说自己能装多少、看不看得见图；看得见才发图，重启以后还记得',async t=>{
 env(t,{STUDIO_CHAT_VISION:'1',STUDIO_CHAT_CONTEXT:'500000',STUDIO_CHAT_MAX_OUTPUT:'64000',STUDIO_CHAT_LABEL:'店里的助手'})
 const x=await setup(t,['是一张报价单。']);assert.equal(x.model.config().vision,false);await x.model.ready();assert.deepEqual(x.asked,['facts']);assert.equal(x.v.seen.length,0)
 const c=x.model.config();assert.deepEqual([c.vision,c.context,c.maxOutput,x.model.status().label],[true,500000,64000,'店里的助手']);await x.model.ready();assert.equal(x.asked.length,1)
 const url='data:image/png;base64,iVBORw0KGgo=',messages=[user([{type:'text',text:'这是什么'},{type:'image_url',image_url:{url}}])]
 await x.model.chat({messages});assert.deepEqual(x.v.seen[0].body.messages,messages);assert.equal(x.v.seen[0].body.max_tokens,64000)
 assert.equal(createModel({folder:x.dir,env:{STUDIO_LINK:x.file},device:x.dir,connect:x.connect}).config().vision,true)
 assert.equal(readFileSync(join(x.dir,'brain-facts.json'),'utf8').includes('activation-for-test'),false)
 assert.deepEqual(publicFacts(),{native:true,context:500000,maxOutput:64000,vision:true,atOnce:8,label:'店里的助手'});process.env.STUDIO_CHAT_EXTRA='[1]';try{assert.throws(()=>facts(),/STUDIO_CHAT_EXTRA/)}finally{delete process.env.STUDIO_CHAT_EXTRA}
})
test('工作台签名之前先查自己要发的：别的角色、别的工具、外网图片、多出来的字段都不发；1.8 的格式另有一套',()=>{
 const ok=(o={})=>({id:uid(),mode:'native',messages:[user('x')],tools:TOOLS,tool_choice:'auto',...o});assert.ok(validNative(ok()));assert.ok(validNative(ok({effort:'low',tools:[]})));assert.ok(validNative({id:uid(),mode:'facts'}))
 for(const o of [{model:'x'},{messages:[]},{messages:[{role:'developer',content:'x'}]},{messages:[{role:'user',content:null}]},{messages:[user([{type:'image_url',image_url:{url:'https://a.b/c.png'}}])]},{tools:[{type:'web_search'}]},{tool_choice:'required'},{effort:'x'},{id:'x'},{messages:[{role:'assistant',content:null,tool_calls:[{id:'a',type:'function',function:{name:'f',arguments:{}}}]}]},{messages:[{...user('x'),name:'y'}]}]){assert.equal(validNative(ok(o)),false,JSON.stringify(o));assert.throws(()=>envelope(generateKeyPairSync('ed25519').privateKey,ok(o)),/invalid/)}
 assert.throws(()=>providerInput(ok()),/invalid/)
})
test('服务只管放行和转发：以后的工作台多带什么，不用改服务也原样到厂商；换模型、另外计费的不放',async t=>{
 env(t,{STUDIO_CHAT_EXTRA:'{"reasoning_effort":"high","model":"x","messages":[],"stream":false}',STUDIO_CHAT_MAX_OUTPUT:'5000'})
 const v=await vendor(t,[[piece({role:'assistant',content:null}),piece({content:'好',audio_note:{a:1}}),piece({refusal:null},'stop'),END]]),s=service(v),lines=[]
 // As a workbench of later might send it: signed with the same key, not checked by this one.
 const send=input=>{const q={id:uid(),mode:'native',...input},e=envelope(s.key,{id:uid(),mode:'facts'}),v={key:e.key,nonce:uid(),ts:Date.now(),input:q};return s.line.run(PEER,{...v,signature:sign(null,packet(v),s.key).toString('base64url')},l=>lines.push(l),new AbortController().signal)}
 const later={messages:[{role:'developer',content:'岗位'},{role:'user',name:'boss',content:[{type:'text',text:'看'},{type:'file',file:{filename:'a.pdf',file_data:'x'}},{type:'image_url',image_url:{url:'https://a.b/c.png'}}]}],tools:[...TOOLS,{type:'custom',custom:{name:'shell'}}],tool_choice:'required',response_format:{type:'json_object'},temperature:0.2,parallel_tool_calls:false}
 await send({...later,effort:'none',max_tokens:300});assert.deepEqual(v.seen[0].body,{...later,model:'vendor-large',stream:true,stream_options:{include_usage:true},max_tokens:300,reasoning_effort:'none'})
 assert.deepEqual(lines.filter(l=>l.d||l.f),[{d:{content:'好',audio_note:{a:1}}},{f:'stop'}])
 // Another model, several answers, a search at the vendor and the operator's own fields never get there.
 await send({messages:[user('x')],model:'dearest',models:['a'],n:9,web_search_options:{},service_tier:'priority',store:true,stream:false,max_tokens:9e9,max_completion_tokens:9e9});assert.deepEqual(v.seen[1].body,{model:'vendor-large',messages:[user('x')],stream:true,stream_options:{include_usage:true},max_tokens:5000,reasoning_effort:'high'})
 for(const o of [{messages:[]},{messages:'x'},{},{messages:[user('x')],tools:[{type:'web_search'}]},{messages:[user('x')],tools:[...TOOLS,{type:'builtin_function',function:{name:'$web_search'}}]},{messages:[user('x')],tools:{}},{messages:[user('x')],id:'x'}])await assert.rejects(send(o),/^Error: request$/,JSON.stringify(o));assert.equal(v.seen.length,2)
 // How hard to think is said only where the operator uses the word.
 const plain={maxOutput:10,tokenParam:'max_completion_tokens',extra:{}},q={id:uid(),mode:'native',messages:[user('x')],tools:[],tool_choice:'none',effort:'low'};assert.ok(passable(q));assert.deepEqual(outgoing(q,plain),{messages:q.messages,stream:true,stream_options:{include_usage:true},max_completion_tokens:10})
 const out=[];await complete((u,o)=>out.push(JSON.parse(o.body)),'k',{model:'dearest',a:1});assert.deepEqual(out,[{model:'vendor-large',a:1}])
})
test('1.8 的那一套是另外插上去的：拿掉以后，新的照常，旧的说不认识',async t=>{
 const v=await vendor(t,['好。']),key=generateKeyPairSync('ed25519').privateKey,logs=[],line=o=>passage({peer:PEER,until:CONFIG.until,log:l=>logs.push(l),provider:(i,emit,signal)=>native('k',i,emit,signal,v.fetch),...o}),go=(p,i)=>p.run(PEER,envelope(key,i),()=>{},new AbortController().signal)
 const old=()=>({id:uid(),text:'在吗',history:[],mode:'general',style:'简洁',status:'unknown',trial:0}),today=()=>nativeInput({messages:[user('在吗')]}),both=line({old:old18('k',v.fetch)}),one=line({})
 assert.equal((await go(both,old())).end.finished,true);assert.equal((await go(both,today())).end.finished,true);assert.equal('thinking' in v.seen[0].body,false);assert.deepEqual(logs.map(l=>l.form),['old','native'])
 await assert.rejects(go(one,old()),/^Error: invalid$/);assert.equal((await go(one,today())).end.finished,true);assert.equal(v.seen.length,3)
})
// The whole way over TLS on this computer. Null: there is no openssl to make a certificate with.
async function wire(t,steps,o={}){
 const dir=folder(t),K=join(dir,'k.pem'),C=join(dir,'c.pem')
 try{execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',K,'-out',C,'-days','2','-subj','/CN=test only','-addext','subjectAltName=IP:100.100.1.1'],{stdio:'ignore'})}catch{t.skip('这台电脑上没有 openssl');return null}
 const v=await vendor(t,steps),cert=readFileSync(C,'utf8')
 const run={now:null},pass={run:(...a)=>run.now(...a),...(o.now?{now:o.now}:{})},server=serve({key:readFileSync(K),cert},'127.0.0.1',pass);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>{server.closeAllConnections();server.close()})
 const at={port:server.address().port},real=https.request;https.request=(o,cb)=>{assert.equal(o.hostname,'100.100.1.1');return real({...o,hostname:'127.0.0.1',port:at.port,checkServerIdentity:(h,c)=>assert.match(c.subjectaltname,/100\.100\.1\.1/)&&undefined},cb)};syncBuiltinESMExports();t.after(()=>{https.request=real;syncBuiltinESMExports()})
 const until=Date.now()+36e5,line=passage({peer:'127.0.0.1',until,provider:(i,emit,signal)=>native('k',i,emit,signal,v.fetch),old:old18('k',v.fetch),...(o.now?{now:o.now}:{})});run.now=line.run
 const file=join(dir,'conversation.local.json'),config={...CONFIG,cert,until};writeFileSync(file,JSON.stringify(config));const model=createModel({folder:dir,device:dir,env:{STUDIO_LINK:file},backoff:1})
 return {v,dir,server,run,until,config,model,at}
}
test('真的走一遍加密连接：固定证书、签名、逐行回来，断在半路说得清',async t=>{
 const w=await wire(t,[[piece({reasoning_content:'想'}),...call(0,'find','{"q":"甲"}'),...call(1,'find','{"q":"乙"}','call_2'),piece({},'tool_calls'),USED,END],'好。']);if(!w)return
 const {dir,run,until,model}=w
 const a=await model.chat({messages:[user('查')],tools:TOOLS});assert.deepEqual(a.calls.map(c=>c.args),[{q:'甲'},{q:'乙'}]);assert.equal(a.message.reasoning_content,'想');assert.equal(model.config().context,1000000)
 run.now=async(p,q,emit)=>{emit({facts:publicFacts()});emit({d:{content:'半句'}});return {end:{finished:true},model:'studio-chat',nonce:'0'.repeat(32),number:1,until}};let n=0
 await assert.rejects(model.chat({messages:[user('查')],onEvent:e=>e.type==='reset'&&n++}),e=>e.code==='network');assert.equal(n,3);assert.ok(existsSync(join(dir,'desk-device.pem')))
})
test('太大的说太大，不说断网；传得慢不算电脑时间不准；没有人接的十秒就知道；钥匙权限松了自己收紧',async t=>{
 let off=0;const w=await wire(t,[async(b,res)=>{if(w.v.slow)await wait(500);res.writeHead(200,{'Content-Type':'text/event-stream'});res.end(piece({content:'好'},'stop')+END)}],{now:()=>Date.now()+off});if(!w)return
 const {dir,config,model,at}=w,line=conversationLink(dir,config),send=(l,input)=>l.send(input,()=>{},new AbortController().signal)
 await assert.rejects(send(line,nativeInput({messages:[user([{type:'image_url',image_url:{url:'data:image/png;base64,'+'Ab3/'.repeat(9*1048576)}}])]})),/^Error: context$/)
 // A minute and forty seconds for the photos to go up: the signature was made at the start.
 const body=Buffer.from(JSON.stringify(envelope(createPrivateKey(readFileSync(join(dir,'desk-device.pem'))),nativeInput({messages:[user('x'.repeat(300000))]})))),said=await new Promise((ok,no)=>{const r=https.request({hostname:'100.100.1.1',path:'/conversation',method:'POST',agent:false,rejectUnauthorized:false,headers:{'Content-Type':'application/json','Content-Length':body.length}},async res=>{let s='';for await(const b of res)s+=b;ok(s)});r.on('error',no);r.write(body.subarray(0,100000));setTimeout(()=>{off=100000;r.end(body.subarray(100000))},60)})
 assert.match(said,/"end":\{"finished":true/);off=0;assert.equal((await model.chat({messages:[user('在吗')]})).text,'好')
 chmodSync(join(dir,'desk-device.pem'),0o644);assert.equal((await createModel({folder:dir,device:dir,env:{STUDIO_LINK:join(dir,'conversation.local.json')},backoff:1}).chat({messages:[user('在吗')]})).text,'好');if(process.platform!=='win32')assert.equal(statSync(join(dir,'desk-device.pem')).mode&0o777,0o600)
 // Being slow to answer is not the same as not being there. A broken key is a matter of this computer, not of his words.
 w.v.slow=true;assert.equal((await new Promise((ok,no)=>{let s='';conversationLink(dir,config,{reach:250}).send(nativeInput({messages:[user('想久一点')]}),l=>{s+=l.d?.content||''},new AbortController().signal).then(()=>ok(s),no)})),'好');w.v.slow=false
 const other=folder(t);writeFileSync(join(other,'desk-device.pem'),'not a key',{mode:0o600});await assert.rejects(createModel({folder:other,device:other,env:{STUDIO_LINK:join(dir,'conversation.local.json')},backoff:1}).chat({messages:[user('在吗')]}),e=>e.code==='device')
 const open=new Set(),dumb=plug(s=>{open.add(s)});await new Promise(ok=>dumb.listen(0,'127.0.0.1',ok));t.after(()=>{open.forEach(s=>s.destroy());dumb.close()});at.port=dumb.address().port
 const t0=Date.now();await assert.rejects(send(conversationLink(dir,config,{reach:60}),nativeInput({messages:[user('在吗')]})),/^Error: offline$/);assert.ok(Date.now()-t0<5000)
})
test('服务前面还有一层时：那一层说服务没起来，就等一下再来；说内容太大，就是太长，都不怪这台电脑',async t=>{
 const w=await wire(t,['好']);if(!w)return
 const back=w.at.port,codes=[],front=https.createServer({key:readFileSync(join(w.dir,'k.pem')),cert:w.config.cert},async(q,r)=>{for await(const b of q);r.writeHead(codes.shift()||502,{'Content-Type':'text/html'});r.end('<html>');if(!codes.length)w.at.port=back});await new Promise(ok=>front.listen(0,'127.0.0.1',ok));t.after(()=>{front.closeAllConnections();front.close()})
 const ask=(...list)=>{codes.push(...list);w.at.port=front.address().port;return w.model.chat({messages:[user('在吗')]})}
 assert.equal((await ask(502,503,408)).text,'好');await assert.rejects(ask(413),e=>e.code==='context');await assert.rejects(ask(403),e=>e.code==='device')
})
test('服务重启时不让新来的话干等：快写完的写完，剩下的断开，工作台自己重发',async t=>{
 const w=await wire(t,[async(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});while(!res.destroyed){res.write(piece({content:'字'}));await wait(20)}}]);if(!w)return
 let begun;const first=new Promise(ok=>begun=ok),ac=new AbortController(),long=w.model.chat({messages:[user('写一篇长的')],signal:ac.signal,onEvent:()=>begun()}).catch(e=>e.code);await first
 const t0=Date.now(),closed=new Promise(ok=>w.server.once('close',ok));halt(w.server,80);await Promise.race([closed,wait(3000).then(()=>assert.fail('还没有关掉'))]);assert.ok(Date.now()-t0<2000);ac.abort();await long
})
test('一次来十二件也都办得成：排不上的在这边等，按停就不等了',async t=>{
 let live=0,peak=0;const x=await setup(t,[async(b,res)=>{peak=Math.max(peak,++live);await wait(30);live--;res.writeHead(200,{'Content-Type':'text/event-stream'});res.end(piece({content:b.messages[0].content},'stop')+END)}]),ac=new AbortController(),t0=Date.now()
 const all=Array.from({length:12},(_,i)=>x.model.chat({messages:[user('第'+i+'件')],...(i===11?{signal:ac.signal}:{})})),last=assert.rejects(all.pop(),e=>e.code==='cancelled');ac.abort();await last
 assert.deepEqual((await Promise.all(all)).map(a=>a.text),Array.from({length:11},(_,i)=>'第'+i+'件'));assert.equal(peak,8);assert.ok(Date.now()-t0<2000,'没有人被退回来重试');assert.ok(x.logs.every(l=>l.status==='reply'))
})
test('厂商的怪脾气：最后把全文再发一遍不会变成两份，用自己的格式报错也听得懂，一次七十个调用一个不少，没说完就收尾的参数不替它补',async t=>{
 const whole=[piece({content:'你好'}),piece({content:'，王总。'}),frame({choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:'你好，王总。'}}]}),END]
 const many=[...Array.from({length:70},(_,i)=>piece({tool_calls:[{index:i,id:'c'+i,type:'function',function:{name:'find',arguments:'{"q":"'+i+'"}'}}]})),piece({},'tool_calls'),END],half=[piece({tool_calls:[{index:0,id:'a',type:'function',function:{name:'find',arguments:'{"q":"王总"'}}]}),END]
 const x=await setup(t,[whole,many,half,(b,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"base_resp":{"status_code":1008,"status_msg":"insufficient balance"}}')}]),ask=()=>x.model.chat({messages:[user('在吗')],tools:TOOLS})
 assert.equal((await ask()).text,'你好，王总。');assert.equal((await ask()).calls.length,70);assert.deepEqual((await ask()).calls.map(c=>c.bad),[true]);await assert.rejects(ask(),e=>e.code==='quota');assert.equal(x.v.seen.length,4)
})
test('传得慢、想得久都不算断线：图片一直在往上传就等着，1.8 的格式想的时候不吭声也等着；传到一半不动了才断',async t=>{
 const w=await wire(t,[async(b,res)=>{if(w.v.slow)await wait(1500);res.writeHead(200,{'Content-Type':'text/event-stream'});res.end(piece({content:'好'},'stop')+END)}]);if(!w)return
 const {dir,config,at,server}=w,ask=(o,input)=>new Promise((ok,no)=>{let s='';conversationLink(dir,config,o).send(input,l=>{s+=l.text??l.d?.content??(typeof l==='string'?l:'')},new AbortController().signal).then(()=>ok(s),no)})
 server.timeout=500;w.v.slow=true   // on the service: how long nothing may move while a request is coming in
 assert.equal(await ask({},{id:uid(),text:'在吗',history:[],mode:'general',style:'简洁',status:'unknown',trial:0}),'好');assert.equal(await ask({},nativeInput({messages:[user('在吗')]})),'好');w.v.slow=false
 // A narrow line: 64KB every 40 ms. It takes far longer than `silent`, and never stands still.
 const real=at.port,big=nativeInput({messages:[user('x'.repeat(5e6))]});let stop=Infinity;const pipes=[],thin=plug(a=>{const b=connect(real,'127.0.0.1');pipes.push(a,b);let n=0;b.pipe(a);a.on('data',d=>{n+=d.length;a.pause();b.write(d);if(n<stop)setTimeout(()=>a.resume(),40)});for(const x of [a,b])x.on('error',()=>{}).on('close',()=>{a.destroy();b.destroy()})})
 await new Promise(ok=>thin.listen(0,'127.0.0.1',ok));t.after(()=>{pipes.forEach(x=>x.destroy());thin.close()});at.port=thin.address().port
 let t0=Date.now();assert.equal(await ask({silent:1600},big),'好');assert.ok(Date.now()-t0>2000,'比「多久没动静」长得多')
 stop=5e5;server.timeout=60000;t0=Date.now();await assert.rejects(ask({silent:700},big),/^Error: offline$/);assert.ok(Date.now()-t0<20000)
})
test('厂商答完了就把线一扔：答案收下，不清掉重问；没答完就断的才算断',async t=>{
 const slam=(...rows)=>async(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});for(const r of rows)res.write(r);await wait(30);res.destroy()}
 const x=await setup(t,[slam(piece({content:'还剩 320 袋。'}),piece({},'stop'),USED,END),slam(piece({content:'还剩 320 袋。'}),piece({},'stop'),USED),slam(piece({content:'还剩 3'})),'还剩 320 袋。']),ask=()=>x.model.chat({messages:[user('糯米还剩多少')]})
 for(const asked of [1,2,4]){const a=await ask();assert.equal(a.text,'还剩 320 袋。');assert.equal(a.usage.output,50);assert.equal(x.v.seen.length,asked)}
 assert.deepEqual(x.logs.map(l=>l.status),['reply','reply','failed','reply'])
 // Something more after the end, cut in the middle of the line: the answer is there, in both formats.
 for(const rest of [['data: [DO','NE]\n\n'],[USED.slice(0,40),USED.slice(40)]])for(const old of [false,true]){
  const y=await setup(t,[async(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.write(piece({content:'好。'})+piece({},'stop')+END+rest[0]);await wait(30);res.end(rest[1])}])
  const r=await y.line.run(PEER,envelope(y.key,old?{id:uid(),text:'在吗',history:[],mode:'general',style:'简洁',status:'unknown',trial:0}:nativeInput({messages:[user('在吗')]})),()=>{},new AbortController().signal);assert.equal(r.end.finished,true)
 }
})
test('调用编号每一步都从头数的厂商：写成记录时不会把后面那一步的结果拿走，也不会把别的结果当成程序代码',()=>{
 const step=(name,args,result,think)=>[{role:'assistant',content:null,...(think?{reasoning_content:think}:{}),tool_calls:[{id:'call_0',type:'function',function:{name,arguments:args}}]},{role:'tool',tool_call_id:'call_0',content:result}],list=[user('一'),...step('find','{"q":"1"}','结果1'),user('二'),...step('find','{"q":"2"}','结果2','想')]
 const out=thinkingWhole(list,2);assert.deepEqual(out.slice(-2),list.slice(-2));assert.match(out[1].content,/结果1/)
 const mixed=guarded([...step('work_files','{"op":"read"}','x'),...step('find','{"q":"网银"}','{"密码":"admin123"}')],new Set(['work_files']));assert.equal(mixed.at(-1).content,'{"密码":"（内容已隐去）"}')
})
test('图片加起来太重时，旧的留下、最新的照样发，并且告诉模型少了哪张',async t=>{
 env(t,{STUDIO_CHAT_VISION:'1'});const x=await setup(t,['看到了。']),pic=c=>({type:'image_url',image_url:{url:'data:image/png;base64,'+c.repeat(10*1048576)}}),messages=[user([{type:'text',text:'第一张'},pic('A')]),{role:'assistant',content:'好'},user([{type:'text',text:'后两张'},pic('B'),pic('C')])]
 assert.equal((await x.model.chat({messages})).text,'看到了。');const m=x.v.seen[0].body.messages;assert.deepEqual(m[2],messages[2]);assert.deepEqual(m[0].content.map(p=>p.type),['text','text']);assert.match(m[0].content[1].text,/这次没有带上/)
})
test('服务被换回上一版：长对话一发就被挂断，也自己换回老办法，不说断网',async t=>{
 const x=await setup(t,['好。']);assert.equal((await x.model.chat({messages:[user('在吗')]})).text,'好。');x.state.older=true
 const seen=[],real=x.connect().send,model=createModel({folder:x.dir,env:{STUDIO_LINK:x.file},backoff:1,device:x.dir,connect:()=>({send:async(input,...a)=>{const size=JSON.stringify(input).length;seen.push(input.mode);if(size>150000)throw Error('offline');return real(input,...a)}})})
 const list=[user('第一问'),{role:'assistant',content:'答'.repeat(200000)},user('那现在呢')];assert.equal((await model.chat({messages:list})).text,'好。');assert.deepEqual(seen.slice(0,2),['native','facts']);assert.equal(seen.at(-1),'agent');assert.equal(seen.filter(m=>m==='native').length,1)
})
test('从网页上复制来的密钥带着看不见的字也能用；不像密钥的说是配置不对，不说断网',async t=>{
 const v=await vendor(t,['好']),make=k=>createModel({folder:folder(t),env:{STUDIO_LINK:'off',STUDIO_CHAT_ENDPOINT:'https://model.example.invalid/v1/chat/completions',STUDIO_CHAT_MODEL:'m',STUDIO_CHAT_KEY:k},fetch:v.fetch,backoff:1})
 assert.equal((await make(' own-key-\u200b9f8e\ufeff\n').chat({messages:[user('在吗')]})).text,'好');assert.equal(v.seen[0].auth,'Bearer own-key-9f8e');assert.throws(()=>check({version:1,endpoint:'https://a.example/v1/chat/completions',model:'m',key:'密钥在这里'}),/密钥格式不对/)
})
test('办到一半断了网多等一会儿再说不行；刚问就断网的很快说',async t=>{
 const run=async(messages,down)=>{let n=0;const x=await setup(t,['办好了。']),send=x.connect().send;const m=createModel({folder:x.dir,env:{STUDIO_LINK:x.file},backoff:1,device:x.dir,connect:()=>({send:(...a)=>{if(n++<down)throw Error('offline');return send(...a)}})});return [await m.chat({messages}).then(r=>r.text,e=>e.code),n]}
 const job=[user('装起来'),{role:'assistant',content:null,tool_calls:[{id:'a',type:'function',function:{name:'find',arguments:'{}'}}]},{role:'tool',tool_call_id:'a',content:'ok'}]
 assert.deepEqual(await run(job,6),['办好了。',7]);assert.deepEqual(await run(job,99),['network',8]);assert.deepEqual(await run([user('在吗')],99),['network',4])
})
test('太长了各家说法不同，都要听成太长，好自己腾地方；限流里提到词元不算',()=>{
 for(const m of ['<400> InternalError.Algo.InvalidParameter: Range of input length should be [1, 129024]','Invalid request: Your request exceeded model token limit: 262144 (requested: 300000)','Prompt exceeds max length','Total tokens of image and text exceed max message tokens','Prompt 超长','The input token count (300000) exceeds the maximum number of tokens allowed (262144)',"This model's maximum context length is 131072 tokens"]){const b={error:{message:m,code:'x'}};assert.equal(classify(400,b).code,'context',m);assert.equal(fromUpstream(400,JSON.stringify(b)).code,'context',m)}
 // The web server in front of the service turns it down before the service has seen it.
 assert.equal(classify(413,'<html>Request Entity Too Large</html>').code,'context');assert.equal(fromUpstream(413,'<html>Request Entity Too Large</html>').code,'context')
 for(const m of ['You have exceeded your token limit per minute','rate limit: input tokens exceeded']){const b={error:{message:m}};assert.equal(classify(429,b).code,'busy',m);assert.equal(fromUpstream(429,JSON.stringify(b)).code,'busy',m)}
 assert.equal(classify(400,{error:{message:'Invalid max_tokens value, the valid range of max_tokens is [1, 8192]'}}).code,'request')
})
test('厂商把密钥原样念回来，也进不了日志和界面',async t=>{
 const KEY='own-key-9f8e7d6c5b4a',said=[(b,res)=>{res.writeHead(401);res.end(JSON.stringify({error:{message:'Incorrect API key provided: '+KEY}}))},(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.end(frame({error:{message:'令牌 '+KEY+' 已停用',code:'x'}}))}],v=await vendor(t,said)
 const model=createModel({folder:folder(t),env:{STUDIO_LINK:'off',STUDIO_CHAT_ENDPOINT:'https://model.example.invalid/v1/chat/completions',STUDIO_CHAT_MODEL:'m',STUDIO_CHAT_KEY:KEY},fetch:v.fetch,backoff:1,retries:1})
 for(let i=0;i<2;i++)await assert.rejects(model.chat({messages:[user('在吗')]}),e=>{assert.ok(e.detail.includes('隐去'));return !JSON.stringify([e.message,e.detail,String(e.stack)]).includes(KEY)})
})
test('激活码接的网关：每天问一次能装多少、看不看图，问不到照旧能用',async t=>{
 const asked=[];let reply={data:[{id:'workbench',context:1000000,max_output:384000,vision:true}]},now=Date.now()
 const f=async(url,o={})=>{asked.push([String(url).split('/v1')[1],o.body&&JSON.parse(o.body).max_tokens]);if(/models$/.test(url)){assert.equal(o.headers.Authorization,'Bearer wbk_test');if(!reply)throw Error('x');return {ok:true,json:async()=>reply}}return new Response(piece({content:'在'},'stop')+END,{headers:{'Content-Type':'text/event-stream'}})}
 const dir=folder(t),make=()=>createModel({folder:dir,env:{STUDIO_LINK:'off'},fetch:f,now:()=>now}),m=make(),say=x=>x.chat({messages:[user('在吗')]});m.activate(encodeActivation({endpoint:'https://ai.example.com/v1/chat/completions',model:'workbench',key:'wbk_test'}));assert.equal(m.config().context,128000);assert.equal(asked.length,0)
 await say(m);assert.deepEqual(asked,[['/models',undefined],['/chat/completions',384000]]);assert.deepEqual([m.config().context,m.config().maxOutput,m.config().vision],[1000000,384000,true])
 await say(m);assert.equal(asked.length,3);assert.equal(make().config().vision,true);now+=25*36e5;reply={data:[{id:'workbench',context:200000,max_output:8000,vision:false}]};await say(m);await wait(5);assert.equal(m.config().context,200000)
 const d2=folder(t),n=createModel({folder:d2,env:{STUDIO_LINK:'off'},fetch:f,now:()=>now});reply=null;n.activate(encodeActivation({endpoint:'https://ai.example.com/v1/chat/completions',model:'workbench',key:'wbk_test'}));assert.equal((await say(n)).text,'在')
})
test('工具参数里的小毛病自己改好；说不准的和被截断的交还给它重写',()=>{
 for(const [raw,want] of [['{"a":[1,2,],}',{a:[1,2]}],['{"t":"第一行\n第二行\t完"}',{t:'第一行\n第二行\t完'}],['```json\n{"a":1}\n```',{a:1}],['{"a":{"b":1}',{a:{b:1}}],['{"a":"x,]}"',{a:'x,]}'}],['',{}],['"{\\"a\\":1}"',{a:1}]]){const r=argumentsOf(raw);assert.deepEqual(r.args,want,raw);assert.deepEqual(JSON.parse(r.text),want)}
 for(const raw of ['{"a":"没写完','{"a":{"b":[1','[1]','{"a":"说"好"了"}','{"a":1]'])assert.equal(argumentsOf(raw).args,null,raw)
 assert.equal(argumentsOf('{"a":1',{cut:true}).args,null)
 const a=assembler();for(const l of [...call(0,'find','{"q":"甲",}'),...call(1,'find','{"q":"乙','b'),piece({},'tool_calls')])a.feed(l.trim());const r=a.end();assert.deepEqual(r.calls.map(c=>c.bad),[false,true]);assert.equal(r.message.tool_calls[0].function.arguments,'{"q":"甲"}')
 const t0=Date.now();assert.equal(argumentsOf('{"a":['+'[1,],'.repeat(100000)).args,null);assert.ok(Date.now()-t0<1500)
})
test('活做得很长时，思考要么整段带、要么连那一步一起写成记录，不会带半截',()=>{
 const step=i=>[{role:'assistant',content:'',reasoning_content:('想'+i+'。').repeat(200),tool_calls:[{id:'c'+i,type:'function',function:{name:'run_command',arguments:'{"command":"s'+i+'"}'}}]},{role:'tool',tool_call_id:'c'+i,content:'ok '+i}],list=[{role:'system',content:'s'},user('装起来'),...Array.from({length:100},(_,i)=>step(i)).flat()]
 assert.equal(fitted(list,1e9),list);const out=fitted(list,30000);assert.ok(out.reduce((n,m)=>n+tokensOf(m),0)<=30000);for(const m of out)if(m.role==='assistant')assert.ok(list.includes(m))
 const ids=new Set(out.flatMap(m=>m.tool_calls||[]).map(c=>c.id));for(const m of out)if(m.role==='tool')assert.ok(ids.has(m.tool_call_id));assert.deepEqual(out.at(-1),list.at(-1));for(const i of [0,50,99])assert.ok(JSON.stringify(out).includes('s'+i+'\\'),String(i))
 // The beginning stays the same while the job goes on for a few more steps.
 assert.equal(fitted([...list,...step(100)],30000)[2].content,out[2].content);assert.equal(told(list,()=>false).length,list.length)
})
test('只隐去像密码的内容：代码、变量、一句话都留着，真的密码和密钥出不去',async t=>{
 for(const s of ['access_token = make_token(user)','登录密码：由物业统一发放','password: string;','password: ${DB_PASSWORD}','密码是多少来着','密码：2026年底再换','{"total_tokens":123456}','密码 SHA256 加密','忘记密码 点这里','if (password === confirmPassword) {','密钥放在 .env 里','DB_PASSWORD=<your password>'])assert.equal(hide(s),s)
 for(const [s,x] of [['WiFi 密码：abcd12345，电费 300 元','abcd12345'],['密码：1234','1234'],['密码 abcd1234','abcd1234'],['口令：zhimakaimen','zhimakaimen'],['{"password":"sunshine"}','sunshine'],['密码：默认是 abcd1234，进门右手边','abcd1234'],['登录密码：Zx9k.Qw77,Lm!','Qw77'],['token: 8f3a9b2c7d1e4f56','8f3a9b2c'],['Authorization: Bearer abcdef1234567890zz','abcdef12'],['x\\"password\\":\\"Zx9kQw77\\"','Zx9kQw77'],['-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----','abc']])assert.equal(hide(s).includes(x),false,s)
 assert.match(hide('密码：默认是 abcd1234，进门右手边'),/默认是.*进门右手边/)
 const read={id:'w',type:'function',function:{name:'work_files',arguments:'{"op": "read", "path": "a.js"}'}},code='const token = make_token(user)\npassword: "admin123"\nSMTP_PASSWORD=Zx9kQw77Lm'
 const x=await setup(t,['好']),messages=[{role:'system',content:'店里的规矩。后台密码：Qq99887766'},user('网银密码：Abc12345'),{role:'assistant',content:null,reasoning_content:'看一下 a.js',tool_calls:[read]},{role:'tool',tool_call_id:'w',content:code}]
 await x.model.chat({messages,tools:TOOLS});const m=x.v.seen[0].body.messages,all=JSON.stringify(x.v.seen[0].body);for(const s of ['Qq99887766','Abc12345','Zx9kQw77Lm'])assert.equal(all.includes(s),false,s)
 assert.equal(m[3].content,code.replace('Zx9kQw77Lm','（内容已隐去）'));assert.equal(m[2].tool_calls[0].function.arguments,read.function.arguments,'没有要隐去的就一个字节都不动');assert.equal(m[2].reasoning_content,'看一下 a.js')
 assert.equal(guarded([{role:'tool',tool_call_id:'q',content:'{"rows":[{"密码":"Zz778899","门锁密码":123456,"登录密码":"找前台要","tokens":123456}]}'}])[0].content,'{"rows":[{"密码":"（内容已隐去）","门锁密码":"（内容已隐去）","登录密码":"找前台要","tokens":123456}]}')
})
test('账号密码表：表头写着密码的那一列不发出去，别的列都留着；挨着写的、带括号的、数据库地址里的也一样',()=>{
 const one=c=>guarded([{role:'tool',tool_call_id:'q',content:c}])[0].content,G='（内容已隐去）'
 for(const [a,b] of [['平台,账号,登录密码,备注\n美团,shop001,Mt778899xy,老板手机\n银行,6222,135790,"U盾, 在保险柜"\n\n下单 HT-2026-0012,abc123x','平台,账号,登录密码,备注\n美团,shop001,'+G+',老板手机\n银行,6222,'+G+',"U盾, 在保险柜"\n\n下单 HT-2026-0012,abc123x'],
  ['| 平台 | 密码 |\n| --- | --- |\n| 美团 | Mt778899xy |\n| 抖音 | 找小王要 |','| 平台 | 密码 |\n| --- | --- |\n| 美团 | '+G+' |\n| 抖音 | 找小王要 |'],['平台\t美团\n密码\tMt778899xy','平台\t美团\n密码\t'+G],
  ['{"columns":["账号","密码"],"rows":[["a","wang8888"],["b",135790]]}','{"columns":["账号","密码"],"rows":[["a","'+G+'"],["b","'+G+'"]]}'],['{"columns":["登录密码"],"columns_hold":["登录密码：数字，最小 135790，最大 990011"],"rows":[]}','{"columns":["登录密码"],"columns_hold":["登录密码：'+G+'"],"rows":[]}'],['[["账号","密码"],["a","wang8888"]]\n（同样的调用第 3 次）','[["账号","密码"],["a","'+G+'"]]\n（同样的调用第 3 次）'],
  ['{"rows":[["平台","美团"],["密码","wang8888"]]}','{"rows":[["平台","美团"],["密码","'+G+'"]]}'],['mysql://root:Pa55word9@10.0.0.2/db','mysql://root:'+G+'@10.0.0.2/db']])assert.equal(one(a),b)
 for(const [s,x] of [['密码Aa112233','Aa112233'],['wifi密码88886666，自己连','88886666'],['密码（新）：wang8888','wang8888'],['登录密码“Qw8812ab”','Qw8812ab'],['密码「Qw8812ab」','Qw8812ab'],['密码 Qw8812ab找小王问','Qw8812ab'],['密码：ｑｗ１２３４５６','ｑｗ１２３４５６']])assert.equal(hide(s).includes(x),false,s)
 for(const s of ['密码锁 DS2000 单价 1280 元','密码2楼前台有','密码 2026 年 1 月要换','密码,找小王\n好的,HT2026x01','{"columns":["客户","密码锁数量"],"rows":[["甲","HT2026x01"]]}','{"columns":["token"],"rows":[[123456]]}','https://pan.baidu.com/s/1abcDEFghiJKLmnop 提取码: ab12'])assert.equal(one(s),s)
 for(const s of ['密码'+' '.repeat(300000)+'x',('密码'+' '.repeat(2000)).repeat(200),'密码,'.repeat(100000),'密码“'.repeat(100000)]){const t0=Date.now();hide(s);assert.ok(Date.now()-t0<8000)}
})
test('整轮对话走原样的专线：两件事一次办完，思考跟着每一步和下一轮走',async t=>{
 const store=openStore(folder(t));t.after(()=>store.close())
 const answers=[[piece({reasoning_content:'两件一起记。'}),...call(0,'add_todo','{"body":"回电话"}','a1'),...call(1,'add_todo','{"body":"催尾款"}','a2'),piece({},'tool_calls'),USED,END],[piece({reasoning_content:'都好了。'}),piece({content:'两件都记下了。'}),piece({},'stop'),USED,END],[piece({reasoning_content:'问的是刚才。'}),piece({content:'回电话和催尾款。'}),piece({},'stop'),USED,END]]
 const x=await setup(t,[(b,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});for(const c of b.tools?answers.shift():[piece({content:'{"title":"","notes":[]}'},'stop'),END])res.write(c);res.end()}])
 const sessions=openSessions(store),tools={TOOLS:[{name:'add_todo',title:'记待办',effect:'write'},{name:'open_record',title:'打开',effect:'read'}],toolList:()=>TOOLS,effectOf:v=>v.effect,
  runTool:async(n,a,ctx)=>{const w=ctx.write({type:'o-entry',owner:'self',body:a.body},{ref:id=>'todo:'+id});return {ok:true,data:{},receipts:[w.receipt]}}}
 const agent=createAgent({store,model:x.model,sessions,memory:createMemory({sessions,model:x.model}),tools,firm:()=>'示例小店'});agent.consent(true)
 const say=async(id,text)=>{const {run}=agent.send('private',{id,thread:'thread_0001',text},{day:'2026-12-26'});await run.done;return run.turn}
 const a=await say('turn_000001','提醒我回电话，还有催尾款');assert.equal(a.status,'done',JSON.stringify(a.error));assert.equal(a.items.filter(i=>i.k==='receipt').length,2);assert.equal(store.get('private','2026-12-26').office.jots.length,2);assert.ok(a.usage.input>=2000)
 const b=await say('turn_000002','刚才记了什么');assert.equal(b.items.at(-1).text,'回电话和催尾款。')
 const main=x.v.seen.filter(s=>s.body.tools).map(s=>s.body);assert.equal(main.length,3);assert.deepEqual(main[2].messages.filter(m=>m.role==='assistant').map(m=>m.reasoning_content),['两件一起记。','都好了。'])
 assert.deepEqual(main[2].messages.slice(0,main[1].messages.length),main[1].messages,'前面的内容一字不变，厂商不用重读');assert.match(main[0].messages[1].content,/回电话，还有催尾款/);assert.ok(!x.asked.includes('agent'))
})
