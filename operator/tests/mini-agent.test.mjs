import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import https from 'node:https'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createHash,createPublicKey,generateKeyPairSync,sign} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {envelope,uid} from '../../studio/程序/src/desk/link.mjs'
import {packet} from '../../studio/程序/src/desk/protocol.mjs'
import {validOld} from '../../studio/程序/src/desk/agent-wire.mjs'
import {passage as relay,serve,native} from '../chat/service.mjs'
import {old18,providerInput,stream} from '../chat/old18.mjs'
import {replayLedger,activationList,bindings,deviceServer,olds} from '../chat/device.mjs'
import {check,keys} from '../chat/check.mjs'
import {defaultDataDir} from '../../studio/程序/src/datadir.mjs'
const q=()=>({id:uid(),mode:'agent',text:'工作台本地试验',style:'简洁',status:'unknown',trial:0,history:[],
 agent:{active:['inspect','ask'],context:'当前任务来自本机',observations:[]}})
// Whoever asks, in the shape of today or of 1.8, one scripted provider answers.
const passage=({provider,...o})=>relay({provider,...o,old:{...old18(''),answer:provider}})
const fresh=()=>generateKeyPairSync('ed25519').privateKey
// The upstream comes only from the operator's environment; nothing here reaches it.
process.env.STUDIO_CHAT_ENDPOINT='https://model.example.invalid/v1/chat/completions';process.env.STUDIO_CHAT_MODEL='test-model'
test('长期连接先核对预置公钥及专网来源，拒绝其他设备，重启不重放，正常连用不沿用试用次数',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'mini-accept-')),path=join(dir,'test.sqlite')
 const key=fresh(),peer='100.80.50.5',until=Date.now()+1000000
 const device=createHash('sha256').update(createPublicKey(key).export({format:'der',type:'spki'})).digest('hex')
 let db=replayLedger(path),calls=0
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
 const server=()=>passage({peer,until,device,remember:db.remember,provider:async()=>{calls++;return {finished:true}}})
 let p=server()
 const run=(k,e,ip=peer)=>p.run(ip,e||envelope(k,q()),()=>{},new AbortController().signal)
 await assert.rejects(run(fresh()),/binding/)
 await assert.rejects(run(key,null,'100.80.50.4'),/expired/)
 const first=envelope(key,q())
 await run(key,first)
 await assert.rejects(run(key,first),/duplicate/)
 db.close();db=replayLedger(path);p=server()
 await assert.rejects(run(key,first),/duplicate/)
 await assert.rejects(run(fresh()),/binding/)
 for(let i=0;i<9;i++)await run(key)
 assert.equal(calls,10)
})
test('传了几分钟才到齐的请求，也不能原样再放一遍',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ledger-')),db=replayLedger(join(dir,'requests.sqlite'));try{assert.equal(db.remember('一次性号码','编号一',1000000),true);assert.equal(db.remember('别的','编号二',1360000),true);assert.equal(db.remember('一次性号码','编号三',1360001),false);assert.equal(db.remember('一次性号码','编号四',1700000),true)}finally{db.close();rmSync(dir,{recursive:true,force:true})}
})
test('环境里漏写或写错，服务起不来，并且说得出是哪一项',()=>{
 const start=env=>{const r=spawnSync(process.execPath,[fileURLToPath(new URL('../chat/device.mjs',import.meta.url)),'100.64.0.1','100.64.0.2','24000','0'.repeat(64)],{env:{PATH:process.env.PATH,...env},encoding:'utf8',timeout:15000});assert.notEqual(r.status,0);return r.stderr}
 const right={STUDIO_CHAT_ENDPOINT:'https://model.example.invalid/v1/chat/completions',STUDIO_CHAT_MODEL:'x'}
 assert.match(start({STUDIO_CHAT_ENDPOINT:right.STUDIO_CHAT_ENDPOINT}),/STUDIO_CHAT_MODEL/);assert.match(start({STUDIO_CHAT_MODEL:'x'}),/STUDIO_CHAT_ENDPOINT/);assert.match(start({...right,STUDIO_CHAT_EXTRA:'{thinking}'}),/STUDIO_CHAT_EXTRA/)
})
test('长期接口携带真正的可用工具、配对的 tool_result 和固定模型，不接受任意服务地址',async()=>{
 const input=q()
 input.agent.active=['launch','ask']
 input.agent.observations=[{id:'call_1',tool:'inspect',args:{source:'S1',goal:'deploy'},output:{ok:true,choices:['verify']}}]
 const body=providerInput(input)
 assert.deepEqual(body.messages.slice(-2).map(x=>x.role),['assistant','tool'])
 assert.equal(body.messages.at(-2).tool_calls[0].id,body.messages.at(-1).tool_call_id)
 assert(body.tools.some(x=>x.function.name==='launch')&&!body.tools.some(x=>x.function.name==='inspect'))
 assert(!validOld({...input,endpoint:'bad'}))
 assert(!validOld({...input,agent:{...input.agent,active:['random']}}))
 const data={choices:[{delta:{tool_calls:[{index:0,type:'function',function:{name:'launch',arguments:'{"route":"verify"}'}}]},finish_reason:'tool_calls'}]}
 const output=await stream('mock',input,()=>{},new AbortController().signal,async()=>new Response('data: '+JSON.stringify(data)+'\n\ndata: [DONE]\n\n'))
 assert.deepEqual(output,{tool:'launch',args:{route:'verify'}})
})
const sha=v=>createHash('sha256').update(v).digest('hex'),print=k=>sha(createPublicKey(k).export({format:'der',type:'spki'}))
test('激活码第一次有效请求就绑定这台电脑：以后只认设备密钥，别的电脑拿同一个码进不来，重启也记得',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'bind-')),path=join(dir,'requests.sqlite'),peer='100.80.50.5',until=Date.now()+1000000,logs=[]
 let db=replayLedger(path),calls=0;t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
 const server=list=>passage({peer:'tailnet',until,...bindings(db.db,activationList(list),v=>logs.push(v)),remember:db.remember,provider:async()=>{calls++;return {finished:true}}})
 const list=sha('code-one')+'  # 第一台\n\n'+sha('code-two')+'\n';let p=server(list)
 const run=(k,code,ip=peer,e)=>p.run(ip,e||envelope(k,q()),()=>{},new AbortController().signal,undefined,code),[a,b,c]=[fresh(),fresh(),fresh()]
 await assert.rejects(run(a,''),/binding/);await assert.rejects(run(a,'code-x'),/binding/)
 // Neither a request that is wrong nor one signed by somebody else uses the code up.
 await assert.rejects(run(a,'code-one',peer,{...envelope(b,q()),key:envelope(a,q()).key}),/invalid/);await assert.rejects(run(a,'code-one','8.8.8.8'),/expired/)
 await run(a,'code-one');await run(a,'');await run(a,'code-one','100.99.1.2')
 await assert.rejects(run(b,'code-one'),/binding/);await run(b,'code-two')
 db.close();db=replayLedger(path);p=server(list)
 await run(a,'');await assert.rejects(run(c,'code-one'),/binding/);assert.equal(calls,5)
 // A line taken out ends that computer's access; a new code lets it in again.
 p=server(sha('code-two'));await assert.rejects(run(a,'code-one'),/binding/);p=server(sha('code-two')+'\n'+sha('code-three'));await run(a,'code-three');await assert.rejects(run(c,'code-three'),/binding/)
 // Moved over from another service: the line names the computer it belongs to, and only that one gets in.
 p=server(sha('code-four')+' '+print(c));await assert.rejects(run(b,'code-four'),/binding/);await run(c,'');assert.equal(calls,7)
 // What the list said stays when the fingerprint is taken out later, also against who was tied to that code before.
 p=server(sha('code-two')+' '+print(c));await run(c,'');await assert.rejects(run(b,'code-two'),/binding/);p=server(sha('code-two'));await run(c,'');await assert.rejects(run(b,'code-two'),/binding/)
 // A computer that is known already and comes with a new code takes it: nobody else can, and the old line may go.
 p=server(sha('code-two')+'\n'+sha('code-five'));await run(c,'code-five');await assert.rejects(run(b,'code-five'),/binding/);p=server(sha('code-five'));await run(c,'')
 assert.deepEqual([...new Set(logs.map(l=>l.why||l.status))].sort(),['bound','code_in_use','no_code','unknown_code']);assert.ok(!JSON.stringify(logs).includes('code-one'))
 for(const bad of ['','# 空的','不是指纹',sha('x')+' y',sha('x')+'\n'+sha('x')])assert.throws(()=>activationList(bad),/activation list/)
})
test('几台电脑各算各的：一台占满了，另一台照样能用',async()=>{
 const free=[],p=passage({peer:'tailnet',until:Date.now()+60000,admit:()=>true,remember:()=>true,provider:()=>new Promise(ok=>free.push(()=>ok({finished:true})))}),[a,b]=[fresh(),fresh()]
 const run=k=>p.run('100.80.50.5',envelope(k,q()),()=>{},new AbortController().signal),all=Array.from({length:8},()=>run(a))
 await assert.rejects(run(a),/busy/);all.push(run(b));await new Promise(r=>setTimeout(r,20));for(const f of free)f();assert.equal((await Promise.all(all)).length,9);const last=run(a);await new Promise(r=>setTimeout(r,5));free.at(-1)();await last
 // The same key written another way is still the same computer: the last two bits of its text mean nothing.
 const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',pem=createPublicKey(a).export({format:'der',type:'spki'}).toString('base64url'),same=[0,1,2,3].map(n=>pem.slice(0,-1)+A[(A.indexOf(pem.at(-1))&~3)+n])
 assert.equal(new Set(same.map(k=>Buffer.from(k,'base64url').toString('hex'))).size,1)
 const twist=k=>{const input=q(),v={key:k,nonce:uid(),ts:Date.now(),input};return {...v,signature:sign(null,packet(v),a).toString('base64url')}};free.length=0
 const many=Array.from({length:8},(_,i)=>p.run('100.80.50.5',twist(same[i%4]),()=>{},new AbortController().signal));await new Promise(r=>setTimeout(r,20));await assert.rejects(p.run('100.80.50.5',twist(same[1]),()=>{},new AbortController().signal),/busy/);for(const f of free)f();await Promise.all(many)
})
test('换完服务跑的核对：新服务全过；还是旧服务、陌生电脑进得来，都说得出来',async()=>{
 const row=(delta,finish)=>'data: '+JSON.stringify({choices:[{delta,finish_reason:finish||null}]})+'\n\n',end='data: [DONE]\n\n'
 // Stands in for the vendor and answers what was asked.
 const vendor=async(url,o)=>{
  const {messages,tools}=JSON.parse(o.body),last=messages.at(-1),text=typeof last.content==='string'?last.content:last.content.map(p=>p.text||'').join('')
  if(last.role==='user'&&tools?.some(x=>x.function.name==='stock'))return new Response(row({reasoning_content:'要查'})+row({tool_calls:[{index:0,id:'c1',type:'function',function:{name:'stock',arguments:'{"name":'}}]})+row({tool_calls:[{index:0,function:{arguments:'"糯米"}'}}]},'tool_calls')+end)
  if(last.role==='tool')assert.equal(messages.at(-2).reasoning_content,'要查')
  return new Response(row({content:last.role==='tool'?'糯米'+last.content:/门牌/.test(text)?'7319':/颜色/.test(text)?'红色':/只回复这个数/.test(text)?text.match(/\d+/)[0]:'好'})+row({},'stop')+end)
 }
 const until=Date.now()+100000,key=fresh(),other=fresh(),device=print(key),p=relay({peer:'100.80.50.5',until,device,remember:()=>true,provider:(i,emit,sig)=>native('mock',i,emit,sig,vendor),old:old18('mock',vendor)})
 const by=k=>async(input,delta,signal)=>p.run('100.80.50.5',envelope(k,input),v=>{signal.throwIfAborted();delta(input.mode==='native'?v:v.text)},signal)
 process.env.STUDIO_CHAT_VISION='1';let lines=[];const go=(send,stranger)=>{lines=[];return check({send,stranger,tell:l=>lines.push(l),long:20000})}
 try{
  assert.equal((await go(by(key),by(other))).bad,0,lines.join('\n'));assert.equal(lines.filter(l=>l.startsWith('过')).length,9);assert.match(lines.at(-1),/全过了/)
  const old=async(input,delta)=>{if(input.mode==='native'||input.mode==='facts')throw Error('invalid');delta('好')}
  assert.deepEqual((({bad,native})=>({bad,native}))(await go(old,by(other))),{bad:1,native:false});assert.match(lines.at(-1),/还是旧服务/)
  assert.equal((await go(by(key),by(key))).bad,1);assert.match(lines.join('\n'),/陌生电脑进不来：让它进来了/)
  // Each trouble has its own last line, and what could not be tried is not called good.
  for(const [code,end] of [['binding',/不认这台电脑/],['clock',/时间差/],['expired',/证书到期/],['provider',/2 项没过/]]){const no=async(input,delta)=>{if(input.mode==='facts')throw Error(code);delta('好')};await go(no,async()=>{throw Error(code==='provider'?'provider':code)});assert.match(lines.at(-1),end);assert.doesNotMatch(lines.at(-1),/还是旧服务/)}
  assert.match(lines.join('\n'),/没过  没有激活码的陌生电脑进不来：前面没通/);const off=async()=>{throw Error('offline')};assert.equal((await go(off,off)).bad,1);assert.match(lines.at(-1),/连不上服务/)
 }finally{delete process.env.STUDIO_CHAT_VISION}
})
test('核对用的钥匙和工作台是同一把：App 和文件夹版各有一把时停下来问，不自己挑；坏了的配置不把内容印出来',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'keys-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 // The usual place of this system, in a made-up home.
 const usual=defaultDataDir({env:{XDG_DATA_HOME:dir,APPDATA:dir},home:dir}),root=dirname(usual),own=join(dir,'自己选的')
 const at=(where,k)=>{mkdirSync(where,{recursive:true});writeFileSync(join(where,'desk-device.pem'),k.export({format:'pem',type:'pkcs8'}),{mode:0o600});return where},[a,b,c]=[fresh(),fresh(),fresh()],file=join(dir,'conversation.local.json')
 const run=(...args)=>{const r=spawnSync(process.execPath,[fileURLToPath(new URL('../chat/check.mjs',import.meta.url)),'--config',file,...args],{env:{PATH:process.env.PATH,HOME:dir,USERPROFILE:dir,XDG_DATA_HOME:dir,APPDATA:dir,STUDIO_DATA:own},encoding:'utf8',timeout:20000});return {...r,all:r.stdout+r.stderr}}
 writeFileSync(file,JSON.stringify({ip:'100.64.0.9',port:24000,cert:'x',until:Date.now()+1e6,activation:'code-one'}));assert.match(run('--who').all,/还没有设备密钥/)
 const app=at(join(root,'StudioWorkbench-Conversation-1.6.2'),a);assert.deepEqual(keys({},usual).map(k=>k.folder),[app]);assert.equal(run('--who').stdout.trim(),sha('code-one')+' '+print(a))
 at(usual,b);const two=run('--who');assert.equal(two.status,2);assert.match(two.all,/两把不同的设备密钥/);assert.equal(two.stdout,'');
 // A data folder of its own without a key: the workbench uses the usual one. With a key: that one, and nobody is asked.
 assert.equal(keys({STUDIO_DATA:own},usual).length,2);at(own,c);assert.deepEqual(keys({STUDIO_DATA:own},usual).map(k=>k.folder),[own]);assert.equal(run('--who').stdout.trim(),sha('code-one')+' '+print(c));
 assert.equal(run('--who','--data',app).stdout.trim(),sha('code-one')+' '+print(a))
 assert.match(run('--data',app).all,/地址、端口、证书或期限不对/);assert.match(run('--port','abc').all,/--port/);assert.match(run('--nope').all,/不认识/)
 writeFileSync(file,'{"activation":SECRETCODE12345}');const broken=run('--data',app);assert.equal(broken.status,2);assert.match(broken.all,/格式坏了/);assert.doesNotMatch(broken.all,/SECRET/)
})
test('从链接过来的文件夹里启动，照样是启动，不会一声不响就退出',t=>{
 const dir=mkdtempSync(join(tmpdir(),'link-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));symlinkSync(fileURLToPath(new URL('../..',import.meta.url)),join(dir,'repo'),'dir')
 const go=f=>spawnSync(process.execPath,[join(dir,'repo/operator/chat',f)],{env:{PATH:process.env.PATH},encoding:'utf8',timeout:15000})
 assert.match(go('device.mjs').stderr,/STUDIO_CHAT_ENDPOINT/);const r=spawnSync(process.execPath,[join(dir,'repo/operator/chat/check.mjs'),'--port','1'],{encoding:'utf8',timeout:15000});assert.match(r.stderr,/--port/)
})
test('服务记录说得出原因：厂商退回、中途停下、来的是别的电脑',async()=>{
 const logs=[],key=fresh(),until=Date.now()+60000,p=v=>relay({peer:'100.80.50.5',until,device:print(key),remember:()=>true,log:l=>logs.push(l),old:old18('mock',v)}),ask=(v,k=key,s=new AbortController().signal)=>p(v).run('100.80.50.5',envelope(k,q()),()=>{},s)
 await assert.rejects(ask(async()=>new Response('{"error":{"message":"Insufficient Balance"}}',{status:402})),/^Error: provider$/);await assert.rejects(ask(async()=>new Response('慢一点',{status:429})),/^Error: rate$/);await assert.rejects(ask(async()=>{throw Object.assign(TypeError('fetch failed'),{cause:{code:'ENOTFOUND'}})}),/^Error: provider$/)
 const c=new AbortController();await assert.rejects(ask(async(u,o)=>{c.abort();o.signal.throwIfAborted()},key,c.signal));await assert.rejects(ask(null,fresh()),/binding/)
 assert.deepEqual(logs.map(l=>[l.status,l.why]),[['failed','upstream_balance'],['failed','upstream_busy'],['failed','connect:ENOTFOUND'],['stopped','no_answer_yet'],['refused','other_computer']]);assert.equal(logs[0].form,'old')
 logs.length=0;const data=(...v)=>async()=>new Response(v.map(x=>'data: '+(typeof x==='string'?x:JSON.stringify(x))+'\n\n').join(''))
 await assert.rejects(ask(data({error:{message:'Insufficient Balance'}})),/truncated/);await assert.rejects(ask(data('{坏了')));await assert.rejects(ask(async()=>new Response(new ReadableStream({pull(x){x.error(Object.assign(TypeError('terminated'),{cause:{code:'UND_ERR_SOCKET'}}))}}))))
 // Stopped by the other side: whether the vendor had begun to speak, and whether it was this service that went away.
 const cut=(reason,said)=>{const s=new AbortController();return ask((u,o)=>new Promise((ok,no)=>{const go=()=>{setTimeout(()=>s.abort(reason),20)};if(!said){o.signal.addEventListener('abort',()=>no(o.signal.reason));return go()}ok(new Response(new ReadableStream({start(x){x.enqueue(Buffer.from('data: {"choices":[{"delta":{"content":"半句"}}]}\n\n'));o.signal.addEventListener('abort',()=>x.error(o.signal.reason));go()}})))}),key,s.signal)}
 await assert.rejects(cut(undefined,false));await assert.rejects(cut(undefined,true));await assert.rejects(cut(Error('restart'),true))
 assert.deepEqual(logs.map(l=>[l.status,l.why]),[['failed','upstream_balance'],['failed','upstream_garbage'],['failed','connect:UND_ERR_SOCKET'],['stopped','no_answer_yet'],['stopped',undefined],['stopped','restart']])
})
test('内网里没有激活码的电脑：占不满连接，也塞不进大文件；登记过的照常',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'knock-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const K=join(dir,'k'),C=join(dir,'c')
 try{execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',K,'-out',C,'-days','2','-subj','/CN=test only'],{stdio:'ignore'})}catch{return t.skip('这台电脑上没有 openssl')}
 // On this computer everybody comes from 127.0.0.1; for this test that stands for one address of the private network.
 const real=net.Socket.prototype._getpeername;net.Socket.prototype._getpeername=function(){const v=real.call(this);return v?.address?{...v,address:'100.80.50.5'}:v};t.after(()=>{net.Socket.prototype._getpeername=real})
 const logs=[],db=replayLedger(join(dir,'requests.sqlite')),key=fresh(),list=activationList(sha('code-one')+' '+print(key)),pass=passage({peer:'tailnet',until:Date.now()+60000,...bindings(db.db,list),log:v=>logs.push(v),remember:db.remember,provider:async(i,emit)=>{emit({text:'好'});return {finished:true}}})
 const server=serve({key:readFileSync(K),cert:readFileSync(C)},'tailnet',pass);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const port=server.address().port,open=[];t.after(()=>{for(const s of open)s.destroy();server.closeAllConnections();server.close();db.close()})
 const send=(code,input,k=key)=>new Promise(ok=>{const r=https.request({host:'127.0.0.1',port,path:'/conversation',method:'POST',agent:false,rejectUnauthorized:false,headers:{'Content-Type':'application/json','X-Studio-Activation':code}},async m=>{let s='';try{for await(const b of m)s+=b}catch{};ok(s)});r.on('error',e=>ok('断开 '+e.code));r.end(JSON.stringify(envelope(k,input)))})
 const long=()=>({...q(),agent:{...q().agent,context:'长'.repeat(100000)}});assert.match(await send('code-one',long()),/"end"/)
 // A computer that is known by its key may send as much without a code; one that is not is stopped early, and the log says so.
 assert.match(await send('',long()),/"end"/);assert.match(await send('code-x',long()),/"end"/);assert.deepEqual(await send('code-x',long(),fresh()),'{"error":"binding"}\n');assert.deepEqual(logs.at(-1),{status:'refused',why:'big_without_code'})
 // However much he sends, he hears why, and nothing of it is kept or goes any further.
 for(const size of [1e6,3e6,8e6]){const got=[];for(let i=0;i<4;i++)got.push(await send('code-x',{id:uid(),mode:'native',messages:[{role:'user',content:'x'.repeat(size)}],tools:[],tool_choice:'none'},fresh()));assert.deepEqual([...new Set(got)],['{"error":"binding"}\n'],size+' 字节')}
 assert.equal(logs.filter(x=>x.why==='slow_without_code').length,0);assert.equal(server.requestTimeout,0)
 const slow=await new Promise(ok=>{const at=Date.now(),r=https.request({host:'127.0.0.1',port,path:'/conversation',method:'POST',agent:false,rejectUnauthorized:false,headers:{'Content-Type':'application/json','Content-Length':500}},m=>{m.on('error',()=>{});m.on('close',()=>ok(Date.now()-at));m.resume()});r.on('error',()=>ok(Date.now()-at));r.write('{')});assert.ok(slow>9000&&slow<13000,'等了 '+slow);assert.equal(logs.at(-1).why,'slow_without_code')
 for(let i=0;i<30;i++){const s=net.connect(port,'127.0.0.1');s.on('error',()=>{});open.push(s)}
 await new Promise(r=>setTimeout(r,300));const live=open.filter(s=>!s.destroyed&&s.readyState==='open').length;assert.ok(live<=16,'还连着 '+live);for(const s of open)s.destroy();await new Promise(r=>setTimeout(r,100));assert.match(await send('code-one',q()),/"end"/)
})
test('真的那个启动程序：1.8 和 2.0 的电脑都接着用；写了 off 就只剩 2.0；1.8 发来的格式不对不往厂商送',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'both-')),K=join(dir,'k.pem'),C=join(dir,'c.pem');t.after(()=>rmSync(dir,{recursive:true,force:true}))
 try{execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',K,'-out',C,'-days','2','-subj','/CN=test only','-addext','subjectAltName=IP:100.64.0.9'],{stdio:'ignore'})}catch{return t.skip('这台电脑上没有 openssl')}
 const sent=[],real=globalThis.fetch;t.after(()=>{globalThis.fetch=real});globalThis.fetch=async(u,o)=>{sent.push(JSON.parse(o.body));return new Response('data: '+JSON.stringify({choices:[{delta:{content:'好'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')}
 const key=fresh(),at=async setting=>{const folder=mkdtempSync(join(dir,'s-')),s=deviceServer({addr:'100.64.0.9',peer:'100.64.0.2',port:24000,device:print(key),certificate:readFileSync(C),key:readFileSync(K),secret:'k',folder,log:()=>{},old:await olds({STUDIO_CHAT_OLD:setting})})
  t.after(()=>s.emit('close'))
  // The request as the server gets it, without a private network to send it through.
  return input=>new Promise(ok=>{const lines=[],v={key:envelope(key,q()).key,nonce:uid(),ts:Date.now(),input},body=Buffer.from(JSON.stringify({...v,signature:sign(null,packet(v),key).toString('base64url')}))
   s.emit('request',Object.assign((async function*(){yield body})(),{method:'POST',url:'/conversation',headers:{'content-type':'application/json'},socket:{remoteAddress:'100.64.0.2',setTimeout(){}},destroy(){}}),{on(){},writeHead(){},write(l){lines.push(JSON.parse(l))},end(){ok(lines)}})})}
 const today=()=>({id:uid(),mode:'native',messages:[{role:'user',content:'在吗'}],tools:[],tool_choice:'none'}),both=await at(),one=await at('off')
 assert.equal((await both(q())).at(-1).end.finished,true);assert.equal((await both(today())).at(-1).end.finished,true);assert.equal(sent.length,2);assert.equal(sent[0].messages[0].role,'system');assert.deepEqual(sent[1].messages,today().messages)
 assert.deepEqual(await one(q()),[{error:'invalid'}]);assert.equal((await one(today())).at(-1).end.finished,true)
 for(const wrong of [{...q(),model:'x'},{...q(),agent:{active:['random'],context:'',observations:[]}},null,'x',{mode:'other'}])assert.deepEqual(await both(wrong),[{error:'invalid'}]);assert.equal(sent.length,3)
})
test('模型一声不吭地想：请求自己带着更长的等待时间，不用 fetch 默认的五分钟',async()=>{
 let seen;await native('k',{mode:'native',messages:[{role:'user',content:'好'}],max_tokens:100},()=>{},new AbortController().signal,async(url,o)=>{seen=o;return new Response('data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})})
 // Without it nothing breaks, but a model that thinks for more than five minutes is cut off: a new Node version has to be looked at.
 assert.equal(typeof seen.dispatcher?.dispatch,'function')
})
