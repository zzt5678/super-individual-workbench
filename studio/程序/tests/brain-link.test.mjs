// The assistant over a device-signed service of the older kind, which does not know native requests: it answers them with
// 'invalid', and everything here has to work as before. Native requests: brain-native.test.mjs. Every request here is checked by the service's own code
// (operator/chat/service.mjs with old18.mjs): signature, shape, size, credential filter, one call per answer. No network, no real model.
import test from 'node:test'
import assert from 'node:assert/strict'
import https from 'node:https'
import {syncBuiltinESMExports} from 'node:module'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {generateKeyPairSync} from 'node:crypto'
import {mkdtempSync,rmSync,writeFileSync,existsSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createModel} from '../src/brain/model.mjs'
import {pack,clean,directory,readLink} from '../src/brain/link.mjs'
import {openSessions} from '../src/brain/session.mjs'
import {createMemory} from '../src/brain/memory.mjs'
import {createAgent} from '../src/brain/agent.mjs'
import * as registry from '../src/brain/tools.mjs'
import {systemPrompt} from '../src/brain/prompt.mjs'
import {GUIDE} from '../src/brain/workshop-tools.mjs'
import {openStore} from '../src/store.mjs'
import {envelope,uid} from '../src/desk/link.mjs'
import {passage} from '../../../operator/chat/service.mjs'
import {old18,parseStream,agentRequest} from '../../../operator/chat/old18.mjs'
import {validOld} from '../src/desk/agent-wire.mjs'
const DAY='2026-12-26',PEER='100.100.1.2'
// Made for this test; its private key was never kept.
const CERT='-----BEGIN CERTIFICATE-----\nMIICKDCCAc6gAwIBAgIJALXAFiJ4S4CBMAoGCCqGSM49BAMCMBQxEjAQBgNVBAMM\nCXRlc3Qgb25seTAgFw0yNjEyMjYxOTM1NThaGA8yMTI2MTIwMjE5MzU1OFowFDES\nMBAGA1UEAwwJdGVzdCBvbmx5MIIBSzCCAQMGByqGSM49AgEwgfcCAQEwLAYHKoZI\nzj0BAQIhAP////8AAAABAAAAAAAAAAAAAAAA////////////////MFsEIP////8A\nAAABAAAAAAAAAAAAAAAA///////////////8BCBaxjXYqjqT57PrvVV2mIa8ZR0G\nsMxTsPY7zjw+J9JgSwMVAMSdNgiG5wSTamZ44ROdJreBn36QBEEEaxfR8uEsQkf4\nvOblY6RA8ncDfYEt6zOg9KE5RdiYwpZP40Li/hp/m47n60p8D54WK84zV2sxXs7L\ntkBoN79R9QIhAP////8AAAAA//////////+85vqtpxeehPO5ysL8YyVRAgEBA0IA\nBD2FHH0VIG10s1/Me3FahvFVfg2+zcTJMnOA1vQwORLR7M9+hF6MQrGyaGzcU+It\nQlYCL509EKKURTpb/FYI/vOjEzARMA8GA1UdEQQIMAaHBGRkAQEwCgYIKoZIzj0E\nAwIDSAAwRQIhANTC/jgTck0OpdRf7TdQ7bOWf1eox8Ks+1MEHFg5XnZlAiBqvgrZ\n/cKq6+QejNkdh4TCXJlqtmnke3U5smGrvfvNtA==\n-----END CERTIFICATE-----'
const CONFIG={ip:'100.100.1.1',port:24000,cert:CERT,until:Date.now()+864e5,activation:'activation-for-test',agentVersion:1}
const folder=t=>{const d=mkdtempSync(join(tmpdir(),'link-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d}
const tool=(name,description,properties={},required=[])=>({type:'function',function:{name,description,parameters:{type:'object',properties,required}}})
const TOOLS=[tool('find','查找',{q:{type:'string',description:'要找的词'}},['q']),tool('add_todo','记待办',{body:{type:'string'},due:{type:'string',description:'日期'}},['body'])]
// The service with a scripted provider: a string is text, an array is the steps of one plan call, an Error is a failure.
function service(steps,{until=CONFIG.until,delay=0}={}){
 const seen=[],{privateKey}=generateKeyPairSync('ed25519');let live=0,peak=0,line=null
 const provider=async(input,emit,signal)=>{
  seen.push(input);peak=Math.max(peak,++live)
  try{
   if(delay)await wait(delay,null,{signal})
   let s=steps.length>1?steps.shift():steps[0];if(typeof s==='function')s=s(input)
   if(s instanceof Error)throw s
   if(Array.isArray(s))return {tool:'plan',args:{steps:s}}
   for(const p of s.match(/[\s\S]{1,6}/g))emit({text:p})
   return {finished:true,partial:false}
  }finally{live--}
 }
 const connect=()=>({send:(input,delta,signal)=>{if(['native','facts'].includes(input.mode))throw Error('invalid');line||=passage({peer:PEER,until,old:{...old18(''),answer:provider}});return line.run(PEER,envelope(privateKey,input),e=>delta(e.text),signal||new AbortController().signal)}})
 return {seen,connect,peak:()=>peak}
}
function modelFor(t,steps,o){
 const dir=folder(t),file=join(dir,'conversation.local.json'),s=service(steps,o);writeFileSync(file,JSON.stringify({...CONFIG,...(o?.config||{})}))
 return {...s,dir,model:createModel({folder:dir,env:{STUDIO_LINK:file},backoff:1,device:dir,connect:s.connect})}
}
test('上一版的服务一次只收三万六千字：装不下就自己写短再发，之后直接按短的发；一段话太长说的是太长；真断网了不会赖它小',async t=>{
 const x=modelFor(t,['好。']),asked=[];let down=false
 // What operator/chat/service.mjs of the last release let through; more than 192 KB it hung up on.
 const before=input=>{
  const n=JSON.stringify(input);asked.push([input.mode,n.length]);if(down||Buffer.byteLength(n)>196608)throw Error('offline')
  if(input.mode!=='agent'||JSON.stringify(input.agent).length>=36000||input.agent.context.length>=3000||input.text.length>3500||input.history.length>6||input.history.some(r=>r.question.length>1600||r.answer.length>2000)||JSON.stringify(input.history).length>6400)throw Error('invalid')
 }
 const send=x.connect().send,make=()=>createModel({folder:x.dir,env:{STUDIO_LINK:join(x.dir,'conversation.local.json')},backoff:1,device:x.dir,connect:()=>({send:async(input,...a)=>{before(input);return send(input,...a)}})}),model=make()
 const turn=i=>[{role:'user',content:'第'+i+'问'},{role:'assistant',content:null,tool_calls:[{id:'c'+i,type:'function',function:{name:'find',arguments:'{"q":"欠款'+i+'"}'}}]},{role:'tool',tool_call_id:'c'+i,content:JSON.stringify({rows:Array.from({length:60},(_,k)=>['客户'+i+'-'+k,'尾款没有结清，已经催过一次',1000+k])})},{role:'assistant',content:'最多的是客户'+i+'-59。'}]
 const talk=n=>[{role:'system',content:'你是店里的助手。'},...Array.from({length:n},(_,i)=>turn(i)).flat(),{role:'user',content:'老板说：那这个月呢'}]
 assert.equal((await model.chat({messages:talk(60),tools:TOOLS})).text,'好。');assert.deepEqual(asked.map(a=>a[0]),['native','facts','agent','agent']);assert.ok(asked[3][1]<38000)
 assert.equal((await model.chat({messages:talk(12),tools:TOOLS})).text,'好。');assert.equal(asked.length,5)
 asked.length=0;assert.equal((await make().chat({messages:talk(25),tools:TOOLS})).text,'好。');assert.ok(asked.at(-2)[1]>40000&&asked.at(-1)[1]<38000)
 await assert.rejects(model.chat({messages:[{role:'user',content:'帮我看看这段话。'.repeat(700)}],tools:TOOLS}),e=>e.code==='long')
 const fresh=createModel({folder:x.dir,env:{STUDIO_LINK:join(x.dir,'conversation.local.json')},backoff:1,device:x.dir,connect:()=>({send:async(input,...a)=>{if(input.mode!=='agent')throw Error('invalid');if(down)throw Error('offline');return send(input,...a)}})})
 down=true;await assert.rejects(fresh.chat({messages:talk(60),tools:TOOLS}),e=>e.code==='network');down=false;assert.equal((await fresh.chat({messages:talk(60),tools:TOOLS})).text,'好。');assert.ok(JSON.stringify(x.seen.at(-1)).length>100000,'能装的服务还是整段发')
})
test('专线配置：状态可用，但地址、证书、激活值都不外露；没有配置时不影响别的方式',t=>{
 const {model}=modelFor(t,['好']),out=JSON.stringify([model.status(),model.config()])
 assert.equal(model.status().state,'ready');assert.equal(model.status().local,false);assert.match(model.status().host,/^发行方专线 [0-9a-f]{6}$/)
 for(const v of [CONFIG.ip,String(CONFIG.port),'CERTIFICATE','activation-for-test'])assert.equal(out.includes(v),false,v)
 assert.equal(modelFor(t,['好'],{config:{until:Date.now()-1}}).model.status().state,'expired')
 assert.equal(createModel({folder:folder(t),env:{STUDIO_LINK:'off'},root:folder(t)}).status().state,'unset')
 assert.throws(()=>{const f=join(folder(t),'x.json');writeFileSync(f,JSON.stringify({...CONFIG,activation:'a\r\nX: 1'}));readLink(f)},/不完整/)
 assert.equal(createModel({folder:folder(t),env:{STUDIO_LINK:'off',STUDIO_CHAT_ENDPOINT:'http://127.0.0.1:9/v1/x',STUDIO_CHAT_MODEL:'m'}}).status().source,'env')
})
test('文字回答逐段到，工具调用一次可以有几个，历史格式和别的接口一致',async t=>{
 const x=modelFor(t,[[{name:'find',args:{q:'王总'}},{name:'add_todo',args:{body:'回电话'}}],'查到了两条。']),ev=[]
 const messages=[{role:'system',content:'你是示例小店的内置助手。'},{role:'user',content:'<现场>\n现在：周六\n</现场>\n\n老板说：查一下王总，再记个回电话'}]
 const a=await x.model.chat({messages,tools:TOOLS,onEvent:e=>ev.push(e.type)})
 assert.deepEqual(a.calls.map(c=>[c.name,c.args]),[['find',{q:'王总'}],['add_todo',{body:'回电话'}]]);assert.equal(a.stop,'tools');assert.equal(a.message.tool_calls.length,2);assert.deepEqual(ev,['call','call'])
 messages.push(a.message,...a.calls.map((c,i)=>({role:'tool',tool_call_id:c.id,content:i?'回执：已记下':'{"rows":["甲"]}'})))
 const b=await x.model.chat({messages,tools:TOOLS,onEvent:e=>ev.push(e.type)});assert.equal(b.text,'查到了两条。');assert.equal(b.stop,'end');assert.ok(ev.includes('text'))
 const q=x.seen[1];assert.equal(q.text,'查一下王总，再记个回电话')
 const last=q.agent.observations.at(-1);assert.deepEqual(last.args.steps.map(s=>s.tool),['find','add_todo']);assert.deepEqual(last.output.结果[0],{name:'find',内容:{rows:['甲']}})
 // What the provider finally sees contains role, tools, scene and result, in that order.
 const sent=JSON.stringify(agentRequest(q,'m').messages);assert.ok(sent.indexOf('内置助手')<sent.indexOf('要找的词')&&sent.indexOf('要找的词')<sent.indexOf('现在：周六')&&sent.indexOf('现在：周六')<sent.indexOf('回执：已记下'))
 assert.ok(b.usage.input>0&&b.usage.output>0)
})
test('写错的步骤整组作废重来；说不清的错误换成能看懂的话',async t=>{
 const x=modelFor(t,[[{kind:'todo',title:'回电话'}],[{name:'add_todo',body:'回电话'}]])
 const r=await x.model.chat({messages:[{role:'user',content:'记一下'}],tools:TOOLS});assert.deepEqual(r.calls[0].args,{body:'回电话'});assert.match(x.seen[1].agent.context,/全部作废/)
 for(const [word,code,text] of [['binding','device',/这台电脑/],['expired','expired',/使用期/],['clock','clock',/时间不准/],['provider','server',/出了点问题/]]){
  const y=modelFor(t,[Error(word)]);await assert.rejects(y.model.chat({messages:[{role:'user',content:'在吗'}]}),e=>e.code===code&&text.test(e.message),word)
 }
})
test('同时来的请求排队，服务那边始终只有一个；排队时可以取消',async t=>{
 const x=modelFor(t,['好'],{delay:25}),ac=new AbortController(),say=(o={})=>x.model.chat({messages:[{role:'user',content:'在吗'}],...o})
 const jobs=[say(),say(),say({signal:ac.signal})];await wait(5);ac.abort()
 const r=await Promise.allSettled(jobs);assert.deepEqual(r.map(v=>v.status),['fulfilled','fulfilled','rejected']);assert.equal(r[2].reason.code,'cancelled');assert.equal(x.peak(),1);assert.equal(x.seen.length,2)
})
test('密码和密钥在发出前拿掉，其他内容照常',async t=>{
 const secret='店里 WiFi 密码：abcd12345，电费 300 元。api_key = zzzz9999xx。sk-abcdefghijklmnop'
 const c=clean(secret);for(const v of ['abcd12345','zzzz9999xx','sk-abcdefghijklmnop'])assert.equal(c.includes(v),false);assert.match(c,/电费 300 元/)
 const x=modelFor(t,['好的']),messages=[{role:'user',content:'帮我记住 '+secret},{role:'assistant',content:null,tool_calls:[{id:'a',type:'function',function:{name:'find',arguments:'{"q":"密码：abcd12345"}'}}]},{role:'tool',tool_call_id:'a',content:JSON.stringify({rows:[{名称:'路由器',密码:'abcd12345',备注:'口令:'}]})}]
 await x.model.chat({messages,tools:TOOLS});assert.equal(JSON.stringify(x.seen[0]).includes('abcd12345'),false);assert.match(JSON.stringify(x.seen[0]),/路由器/)
})
test('再长的对话也装得下：先舍旧的，最新的结果和岗位说明一直在',()=>{
 const messages=[{role:'system',content:'岗位说明。'+'规矩'.repeat(1500)}]
 for(let i=0;i<30;i++)messages.push({role:'user',content:'<现场>\n旧的现场'+i+'\n</现场>\n\n老板说：第'+i+'句'+'内容'.repeat(200)},{role:'assistant',content:null,tool_calls:[{id:'c'+i,type:'function',function:{name:'find',arguments:'{"q":"x"}'}}]},{role:'tool',tool_call_id:'c'+i,content:'"旧结果\n'.repeat(1500)},{role:'assistant',content:'回答'+i+'字'.repeat(900)})
 messages.push({role:'user',content:'<现场>\n新的现场\n</现场>\n\n老板说：'+'这次的要求很长'.repeat(900)+'结尾'})
 for(let i=0;i<9;i++)messages.push({role:'assistant',content:null,tool_calls:[{id:'n'+i,type:'function',function:{name:'find',arguments:'{"q":"'+i+'"}'}}]},{role:'tool',tool_call_id:'n'+i,content:'新结果'+i+'"\n'.repeat(4000)})
 const {input}=pack({messages,tools:TOOLS,room:36000}),s=JSON.stringify(input);assert.ok(validOld(input));assert.ok(JSON.stringify(input.agent).length<36000)
 for(const v of ['岗位说明。','新的现场','新结果8','要找的词','第29句'])assert.ok(s.includes(v),v);assert.equal(s.includes('旧的现场'),false);assert.ok(input.history.length>=2&&input.history.length<=6)
 assert.equal(pack({messages:[{role:'system',content:'长'.repeat(1200000)},{role:'user',content:'在吗'}],tools:TOOLS}).reason,'context')
 // With the room the model has now nothing is left out, neither the first sentence nor the oldest result.
 const all=pack({messages,tools:TOOLS}).input;assert.equal(all.history.length,30);for(const v of ['第0句','新结果0'])assert.ok(JSON.stringify(all).includes(v),v);assert.equal(JSON.stringify(all).split('旧结果').length-1,45000)
})
test('在电脑上办一件几十步的事：目标、指引、每一步做过什么和最新的输出都在，用不上的工具只留一行',()=>{
 const tools=registry.toolList(),fn=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}}),m=[{role:'system',content:'岗位'},{role:'user',content:'把叫号屏装起来'}]
 const say=(n)=>JSON.stringify(pack({messages:m,tools,room:36000}).input),whole=say()
 m.push({role:'assistant',content:'',tool_calls:[fn('a','workshop',{op:'open',name:'叫号屏',goal:'装好'})]},{role:'tool',tool_call_id:'a',content:'{"guide":"亲手验证过才算"}'})
 for(let i=1;i<=70;i++)m.push({role:'assistant',content:'',tool_calls:[fn('c'+i,'run_command',{what:'第'+i+'步试法',command:'npm run s'+i+' '+'x'.repeat(200)})]},{role:'tool',tool_call_id:'c'+i,content:JSON.stringify({result:'没成',output:('第'+i+'次的输出\n').repeat(400)})})
 const long=say()
 for(const w of ['把叫号屏装起来','亲手验证过','第1步试法','第35步试法','第70步试法','第70次的输出'])assert(long.includes(w),w)
 assert(long.length>30000&&long.length<=36200,String(long.length))   // room counts the contents, not the envelope around them
 assert(whole.includes('例：{\\"ledger\\":\\"应收款')&&!long.includes('例：{\\"ledger\\":\\"应收款'));for(const t of tools)assert(long.includes(t.function.name+'('),t.function.name)
})
test('做过的步骤里写明搜的是哪个词、看的是哪一段；同一页看了几遍只留最后一遍',()=>{
 const tools=registry.toolList(),m=[{role:'system',content:'岗位'},{role:'user',content:'装起来'}];let n=0
 const add=(name,args,content)=>{const id='c'+ ++n;m.push({role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}]},{role:'tool',tool_call_id:id,content})}
 add('work_files',{op:'search',path:'app',text:'isDev'},'{"hits":[],"more":"没有找到"}');add('work_files',{op:'read',path:'app/env.js',from:76},JSON.stringify({text:'第七十六行起的内容 '.repeat(60)}))
 for(let i=0;i<4;i++)add('work_files',{op:'read',path:'app/utils.js'},JSON.stringify({text:'只该留一遍的内容'})+(i>1?'\n（提醒：这一步已经看过 '+(i+1)+' 次，内容没有变，再看也一样。）':''))
 for(let i=0;i<30;i++)add('run_command',{what:'第'+i+'步',command:'x '+i},JSON.stringify({output:'输出'.repeat(900)}))
 const v=JSON.stringify(pack({messages:m,tools,room:36000}).input);assert(v.includes('search｜app｜isDev'),'搜的词');assert(v.includes('app/env.js｜第 76 行起'),'看的那一段');assert.equal(v.split('只该留一遍的内容').length,2)
})
test('装东西时看过的文件一直摊开着：每个文件一份、几段拼在一起；改过的收走，换一件事就不带',()=>{
 const tools=registry.toolList(),m=[{role:'system',content:systemPrompt({})},{role:'user',content:'把短链接装起来'}];let n=0
 const body=f=>Array.from({length:90},(_,i)=>f+' 第'+(i+1)+'行 设置项'),add=(name,args,content)=>{const id='c'+ ++n;m.push({role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}]},{role:'tool',tool_call_id:id,content:typeof content==='string'?content:JSON.stringify(content)})}
 const read=(f,from=1,to=90)=>add('work_files',{op:'read',path:'app/'+f,from,lines:to-from+1},{path:'app/'+f,text:body(f).slice(from-1,to).join('\n'),from,to,total:90}),view=()=>pack({messages:m,tools,room:36000}).input.agent.observations,files=()=>view().find(o=>o.args.steps?.[0]?.tool==='open_files')?.output.结果[0].内容||{},open=()=>files()['看过的文件（就是现在的内容，不用再读）']||[]
 for(const f of ['env.js','auth.js','routes.js'])read(f,1,40);for(let i=0;i<12;i++)for(const f of ['env.js','auth.js','routes.js'])read(f,i%2?41:1,i%2?90:60)
 for(let i=0;i<20;i++)add('run_command',{what:'第'+i+'步',command:'npm run s'+i},{result:'成功',output:'ok '.repeat(90)})
 assert.deepEqual(open().map(f=>f.文件).sort(),['app/auth.js','app/env.js','app/routes.js']);for(const f of open()){assert.equal(f.行,'1–90，共 90 行');assert.equal(f.内容,body(f.文件.slice(4)).join('\n'))}
 let s=JSON.stringify(view());assert.equal(s.split('env.js 第7行').length,2,'只留一份');assert(s.length<=36000);assert(s.includes('第0步'),'别的步骤还记着')
 add('run_command',{what:'改端口',command:"sed -i '' s/a/b/ app/env.js 2>&1"},{result:'成功'});add('work_files',{op:'edit',path:'app/auth.js',old:'a',text:'b'},'改好了');assert.deepEqual(open().map(f=>f.文件),['app/routes.js']);read('env.js',10,20);add('run_command',{command:'node app/env.js 2>/dev/null'},{result:'成功'})
 assert.equal(open().find(f=>f.文件==='app/env.js').行,'10–20，共 90 行')
 m.push({role:'assistant',content:'等你点确认。'},{role:'user',content:'（系统：老板已经点了确认「填密码」。接着把刚才那件事办完，不用再问一遍。）'});assert.equal(open().length,2,'点了确认还是同一件事')
 m.push({role:'assistant',content:'装好了。'},{role:'user',content:'明天有什么安排'});assert.equal(open().length,0,'换了一件事')
 const big=[...m.slice(0,2)];m.length=0;m.push(...big);for(let i=0;i<9;i++)add('work_files',{op:'read',path:'app/big'+i+'.js'},{path:'app/big'+i+'.js',text:('big'+i+' 很长的一行内容 '.repeat(8)+'\n').repeat(60),from:1,to:60,total:60});assert(JSON.stringify(view()).length<=36000);assert.match(files()['也看过，放不下没有摊开的'],/app\/big0\.js/);assert.equal(open()[0].文件,'app/big7.js')
})
test('弄清楚的事和没办好的事，隔多少步都在眼前；换了启动方式、链接打得开了才算了结',()=>{
 const tools=registry.toolList(),m=[{role:'system',content:'岗位'},{role:'user',content:'装起来'}];let n=0
 const add=(name,args,result)=>{const id='c'+ ++n;m.push({role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}]},{role:'tool',tool_call_id:id,content:JSON.stringify(result)})},busy=()=>{for(let i=0;i<40;i++)add('run_command',{what:'第'+i+'步',command:'x'},{output:'输出'.repeat(500)})}
 const points=()=>pack({messages:m,tools}).input.agent.observations.find(o=>o.args.steps?.[0]?.tool==='open_points')?.output.结果[0].内容||{}
 assert.deepEqual(points(),{});add('run_command',{what:'试',command:'curl'},{result:'成功',dead_link:'https://localhost:3000/a 打不开'});add('work_files',{op:'search',text:'https',known:'链接在 utils.js 里拼，正式模式一律 https'},{hits:[]});busy()
 assert.deepEqual(points(),{你已经弄清楚的:['链接在 utils.js 里拼，正式模式一律 https'],'还没有办好的':'https://localhost:3000/a 打不开'})
 add('run_command',{command:'curl'},{links:'打得开'});assert.ok(points()['还没有办好的'],'没有重新启动过，不算');add('workshop',{op:'serve'},{url:'x'});add('run_command',{command:'curl'},{links:'打得开'});assert.equal(points()['还没有办好的'],undefined)
})
test('只要文字的请求（整理记忆、压缩、收尾）不带工具',()=>{
 const learn=pack({messages:[{role:'system',content:'只输出 JSON'},{role:'user',content:'老板说：\n<<<\n以后都要我批\n>>>'}]}).input
 assert.match(learn.text,/^老板说：/);assert.deepEqual(learn.agent.active,['inspect']);assert.match(learn.agent.context,/只写文字/)
 const wrap=pack({messages:[{role:'user',content:'<现场>\nx\n</现场>\n\n老板说：办事'},{role:'assistant',content:null,tool_calls:[{id:'a',type:'function',function:{name:'find',arguments:'{}'}}]},{role:'tool',tool_call_id:'a',content:'结果甲'},{role:'user',content:'<系统提示>\n现在收尾\n</系统提示>'}],tools:TOOLS,toolChoice:'none'}).input
 assert.equal(wrap.text,'现在收尾');assert.match(JSON.stringify(wrap),/结果甲/);assert.equal(wrap.history[0].question,'办事')
 assert.match(directory(TOOLS),/find\(q:文字（要找的词）\) 查找/)
})
test('名字里碰巧有密钥样子的项目照样发得出去，助手写回来的名字一字不差；真的密钥还是去掉',async t=>{
 const user=c=>({role:'user',content:'<现场>\nx\n</现场>\n\n老板说：'+c}),names=['flask-restful-example','task-management-system','disk-usage-analyzer','node_modules/task-runner-utils/index.js','laughs_and_giggles_x']
 for(const n of names){const a=pack({messages:[{role:'system',content:'岗位'},user('把 https://github.com/x/'+n+' 装起来'),{role:'assistant',content:'',tool_calls:[{id:'a',type:'function',function:{name:'find',arguments:JSON.stringify({q:n})}}]},{role:'tool',tool_call_id:'a',content:'找到 '+n}],tools:TOOLS});assert.ok(a.input,n+' '+a.reason);assert.ok(validOld(a.input))}
 const x=modelFor(t,[q=>[{name:'find',args:{q:q.text.match(/x\/(\S+)/)[1]}}],q=>'装好了 '+JSON.stringify(q.agent).match(/fla[^" ]+/)[0]]),m=[{role:'system',content:'岗位'},user('装 x/flask-restful-example 吧')];let r=await x.model.chat({messages:m,tools:TOOLS});assert.deepEqual(r.calls[0].args,{q:'flask-restful-example'})
 const shown=[];r=await x.model.chat({messages:[...m,r.message,{role:'tool',tool_call_id:r.calls[0].id,content:'flask-restful-example'}],tools:TOOLS,onEvent:e=>e.delta&&shown.push(e.delta)});assert.equal(r.text,'装好了 flask-restful-example');assert.equal(shown.join(''),r.text)
 for(const k of ['sk-live-abcdefghijklmnop1234','KEY_sk-abcdefghijklmnop1234','xsk-live-abcdefghijklmnop1234','ghp_abcdefghijklmnop1234'])assert.doesNotMatch(clean('用这个 '+k),/abcdefghijklmnop/)
})
test('老板的话一个字不丢：带提醒重发也不截掉末尾；一段话实在太长，说的是怎么办',async t=>{
 const user=c=>({role:'user',content:'<现场>\nx\n</现场>\n\n老板说：'+c}),end='最后一句：报价单先不要发给客户',long='内'.repeat(3293-end.length)+end,x=modelFor(t,[Error('provider'),'好']);await x.model.chat({messages:[{role:'system',content:'岗位'},user(long)],tools:TOOLS});assert.equal(x.seen.length,2);assert.ok(x.seen[1].text.includes(end));assert.match(x.seen[1].text,/plan/)
 await assert.rejects(x.model.chat({messages:[{role:'system',content:'岗位'.repeat(3000)},user('合同条款。'.repeat(300000))],tools:TOOLS}),e=>e.code==='long'&&/存成文件/.test(e.message))
})
test('服务那边等满了才说不行：只再试一次，不让老板干等五分钟',async t=>{
 const dir=folder(t),file=join(dir,'c.json');writeFileSync(file,JSON.stringify(CONFIG));let n=0;const model=createModel({folder:dir,env:{STUDIO_LINK:file},backoff:1,slowMs:30,device:dir,connect:()=>({send:async q=>{if(q.mode==='native')throw Error('invalid');n++;await wait(40);throw Error('provider')}})})
 await assert.rejects(model.chat({messages:[{role:'user',content:'老板说：在吗'}],tools:TOOLS}),e=>e.code==='timeout');assert.equal(n,2)
})
test('服务说这次没生成好：换一句提醒再发，写在老板的话后面；刚点完确认单的那一轮第一次就带上',async t=>{
 const bad=()=>Error('provider'),ask=(...m)=>[{role:'system',content:'岗位'},...m],user=c=>({role:'user',content:'<现场>\nx\n</现场>\n\n'+c})
 let x=modelFor(t,[bad(),[{name:'find',args:{q:'甲'}}]]),r=await x.model.chat({messages:ask(user('老板说：查一下甲')),tools:TOOLS});assert.equal(r.calls[0].name,'find');assert.equal(x.seen.length,2);assert.equal(x.seen[0].text,'查一下甲');assert.match(x.seen[1].text,/^查一下甲（要接着办就用 plan/)
 x=modelFor(t,['好']);await x.model.chat({messages:ask(user('（系统：老板已经点了确认「连上」。接着把刚才那件事办完，不用再问一遍。）')),tools:TOOLS});assert.match(x.seen[0].text,/（这一步要用 plan 来办，工具写在 steps 里）$/)
 x=modelFor(t,['好']);await x.model.chat({messages:ask(user('老板说：'+'长'.repeat(9000))),tools:TOOLS});assert.ok(validOld(x.seen[0]))
 x=modelFor(t,[bad()]);const at=Date.now();await assert.rejects(x.model.chat({messages:ask(user('老板说：查')),tools:TOOLS}),e=>e.code==='server');assert.ok(x.seen.length<=5,'一直不行就停下来说，不会没完没了');assert.ok(Date.now()-at<3000)
})
test('整轮对话走专线：查、写、回执、下一轮接得上；撤回同意后立刻不再发',async t=>{
 const store=openStore(folder(t));t.after(()=>store.close())
 const x=modelFor(t,[q=>q.agent.active[0]==='inspect'?'{"title":"回电话","notes":[]}':q.agent.observations.some(o=>o.args.steps?.[0].tool==='add_todo')||/刚才/.test(q.text)?'记下了。':[{name:'add_todo',args:{body:'回电话'}}]])
 const sessions=openSessions(store),tools={TOOLS:[{name:'add_todo',title:'记待办',effect:'write'},{name:'open_record',title:'打开',effect:'read'}],toolList:()=>TOOLS,effectOf:v=>v.effect,
  runTool:async(n,a,ctx)=>{const w=ctx.write({type:'o-entry',owner:'self',body:a.body},{ref:id=>'todo:'+id});return {ok:true,data:{},receipts:[w.receipt]}}}
 const agent=createAgent({store,model:x.model,sessions,memory:createMemory({sessions,model:x.model}),tools,firm:()=>'示例小店'}),say=async(id,text)=>{const {run}=agent.send('private',{id,thread:'thread_0001',text},{day:DAY});await run.done;return run}
 assert.throws(()=>agent.send('private',{id:'turn_000000',thread:'thread_0001',text:'在吗'},{day:DAY}),e=>e.code==='consent');agent.consent(true)
 const a=await say('turn_000001','提醒我回电话');assert.equal(a.turn.status,'done');assert.deepEqual(a.turn.items.map(i=>i.k),['tool','receipt','text']);assert.equal(store.get('private',DAY).office.jots.length,1)
 const b=await say('turn_000002','刚才记了什么');assert.equal(b.turn.status,'done');const q=x.seen.filter(v=>v.agent.active[0]==='plan').at(-1)
 assert.deepEqual(q.history,[{question:'提醒我回电话',answer:'记下了。'}]);assert.match(JSON.stringify(q.agent),/前几轮办过和查过的/);assert.match(JSON.stringify(q.agent),/现在：2026年12月26日/)
 const n=x.seen.length,{run}=agent.send('private',{id:'turn_000003',thread:'thread_0001',text:'再记一个'},{day:DAY});agent.consent(false);await run.done;assert.equal(run.turn.error?.code,'consent');assert.equal(x.seen.length,n)
})
test('请求带激活请求头，固定证书，只走专线地址；设备密钥只存在本机',async t=>{
 const dir=folder(t),real=https.request;let opts=null,body=null
 https.request=(o,cb)=>{opts=o;const req=new EventEmitter();req.end=b=>{body=JSON.parse(b);const r=new PassThrough();r.statusCode=200;cb(r);r.end(body.input.mode==='native'?JSON.stringify({error:'invalid'})+'\n':JSON.stringify({text:'在'})+'\n'+JSON.stringify({end:{finished:true,partial:false},model:'studio-chat',nonce:body.nonce,number:1,until:CONFIG.until})+'\n')};return req}
 syncBuiltinESMExports();t.after(()=>{https.request=real;syncBuiltinESMExports()})
 const file=join(dir,'c.json');writeFileSync(file,JSON.stringify(CONFIG))
 const model=createModel({folder:dir,device:dir,env:{STUDIO_LINK:file}});assert.equal(existsSync(join(dir,'desk-device.pem')),false)
 assert.equal((await model.chat({messages:[{role:'user',content:'在吗'}]})).text,'在')
 assert.equal(opts.headers['X-Studio-Activation'],'activation-for-test');assert.equal(opts.ca,CERT);assert.equal(opts.rejectUnauthorized,true);assert.equal(opts.method+' '+opts.hostname+opts.path,'POST 100.100.1.1/conversation')
 assert.equal(JSON.stringify(body).includes('activation-for-test'),false);assert.equal(statSync(join(dir,'desk-device.pem')).mode&0o777,0o600);assert.ok(body.signature&&body.key)
})
// ---------- what three reviewers got it to do wrong ----------
test('台账里的密码不管是刚查到的、折成一行的、还是上一轮的，都不发出去',()=>{
 const PW='Zx9kQw77Lm',tools=[{type:'function',function:{name:'query_ledger',description:'查台账。',parameters:{type:'object',properties:{}}}}]
 const work=(res,n)=>[res,...Array(n).fill('{"ok":1}')].flatMap((r,i)=>[{role:'assistant',content:null,tool_calls:[{id:'c'+i,type:'function',function:{name:'query_ledger',arguments:'{}'}}]},{role:'tool',tool_call_id:'c'+i,content:r}])
 const boss=t=>({role:'user',content:'<现场>\nx\n</现场>\n\n老板说：'+t}),sent=m=>{const r=pack({messages:[{role:'system',content:'s'},...m],tools});assert.ok(r.input,r.reason);return JSON.stringify(r.input)}
 for(const rec of [{密码:PW},{登录密码:PW},{output:JSON.stringify({密码:PW})}]){
  const res=JSON.stringify({rows:[{名称:'后台',...rec}]})
  for(const m of [[boss('查一下'),...work(res,0)],[boss('查一下'),...work(res,14)],[boss('查一下'),...work(res,0),{role:'assistant',content:'好'},boss('再看看')],[boss('查一下'),...work(res+'\n回执：记好了',0)]])assert.equal(sent(m).includes(PW),false,JSON.stringify(rec))
 }
 // The list of accounts as a tool reads it: the word stands once, at the top.
 const table=JSON.stringify({columns:['平台','登录密码'],rows:[['美团',PW],['抖音','找小王要']]});for(const n of [0,14]){const s=sent([boss('整理一下'),...work(table,n)]);assert.equal(s.includes(PW),false);if(!n)assert.match(s,/找小王要/)}
 // Wherever a long text is shortened, a label and its value are not torn apart.
 for(let p=0;p<400;p+=3)assert.equal(sent([boss('查一下'),...work('a'.repeat(p)+' 密码: '+PW+PW+' '+'b'.repeat(400-p),14)]).includes(PW.slice(3)),false,String(p))
 assert.match(sent([boss('查一下'),...work(JSON.stringify({rows:[{密码:PW,名称:'后台登录'}]}),14)]),/后台登录/)
})
test('一连写几个长文件，专线照样装得下：写过的全文不再来回带，最新的结果还在',()=>{
 for(const size of [6000,8000,11000]){
  const messages=[{role:'system',content:systemPrompt({})},{role:'user',content:'<现场>\n现在：周六\n</现场>\n\n老板说：把系统装起来'}]
  for(let i=1;i<=6;i++)messages.push({role:'assistant',content:null,tool_calls:[{id:'w'+i,type:'function',function:{name:'work_files',arguments:JSON.stringify({op:'write',path:'app/f'+i+'.js',text:'const a = "1";\n'.repeat(700).slice(0,size)})}}]},{role:'tool',tool_call_id:'w'+i,content:'写好了'})
  const {input,reason}=pack({messages,tools:registry.toolList({}),room:36000});assert.ok(input,size+' '+reason);const s=JSON.stringify(input);for(let i=1;i<=6;i++)assert.ok(s.includes('app/f'+i+'.js'))
 }
})
test('专线上做到第 60、160 步，前面做过的每一步、没成的原因和老板中途补充的话都还在；收尾和换轮时也在',()=>{
 for(const N of [20,60,160]){
  const messages=[{role:'system',content:systemPrompt({})},{role:'user',content:'<现场>\n现在：周六\n</现场>\n\n老板说：把问卷系统装起来'}]
  for(let i=1;i<=N;i++){
   messages.push({role:'assistant',content:null,tool_calls:[{id:'r'+i,type:'function',function:{name:'run_command',arguments:JSON.stringify({what:'装组件',command:'npm i package-'+i+' && npm run build'})}}]},{role:'tool',tool_call_id:'r'+i,content:JSON.stringify(i%9?{result:'成功',output:'added 12 packages\n'.repeat(18)}:{result:'没成，退出码 1',last:'Error: E_'+i+'_',output:'npm warn\n'.repeat(30)})})
   if(i===3)messages.push({role:'user',content:'（老板补充）数据库用 SQLite，千万不要装 MySQL'})
  }
  const all=[['下一步',pack({messages,tools:registry.toolList({}),room:36000})],['收尾',pack({messages:[...messages,{role:'user',content:'<系统提示>\n现在收尾\n</系统提示>'}],tools:registry.toolList({}),toolChoice:'none',room:36000})],['换轮',pack({messages:[...messages,{role:'user',content:'<现场>\n现在：周六\n</现场>\n\n（系统：老板已经点了确认「密钥」。）'}],tools:registry.toolList({}),room:36000})]]
  for(const [k,{input,reason}] of all){
   assert.ok(input,reason);const s=JSON.stringify(input),gone=Array.from({length:N},(_,i)=>i+1).filter(i=>!s.includes('package-'+i+' ')||i%9===0&&!s.includes('E_'+i+'_'))
   assert.deepEqual(gone,[],N+' 步，'+k);assert.match(s,/千万不要装 MySQL/,N+' 步，'+k)
  }
 }
})
test('专线上一次写得太长被截断：告诉模型分几次写，而不是报「连不上」',async t=>{
 // What the service says when the provider stops inside a call.
 const cut=async function*(){yield Buffer.from([{choices:[{delta:{tool_calls:[{index:0,function:{name:'plan',arguments:'{"steps":[{"name":"add_todo","args":{"body":"很长'}}]}}]},{choices:[{delta:{},finish_reason:'length'}]}].map(v=>'data: '+JSON.stringify(v)+'\n\n').join('')+'data: [DONE]\n\n')}
 await assert.rejects(parseStream(cut(),()=>{},()=>true),/^Error: truncated$/)
 const x=modelFor(t,[q=>/太长被截断/.test(q.agent.context)?[{name:'add_todo',args:{body:'短一点'}}]:Error('truncated')])
 const r=await x.model.chat({messages:[{role:'user',content:'写个长文件'}],tools:TOOLS});assert.deepEqual(r.calls[0].args,{body:'短一点'});assert.equal(x.seen.length,2)
})
test('专线上隔了一张确认单，做事方法还在，老板先前发的文件也还放得进工作间',async t=>{
 const store=openStore(folder(t));t.after(()=>store.close())
 const shop=[],brought=[],workshop={base:'/x',home:'/',list:()=>shop,get:(s,id)=>shop.find(w=>w.id===id||w.name===id)||null,facts:async()=>({os:'macOS',isolated:true,has:{}}),open:(s,v)=>{const w={...v,id:'ws_1',dir:'/x/a',isolated:true,services:[],secrets:[],tools:[]};shop.push(w);return w},setSecrets(){},bring:async(s,id,f)=>{brought.push([f.name,f.bytes.toString()]);return 'in/'+f.name}}
 const steps=[[{name:'workshop',args:{op:'open',name:'群发',goal:'按名单发短信'}}],[{name:'workshop',args:{op:'need',keys:[{name:'SMS_KEY',label:'短信平台的密钥'}]}}],[{name:'workshop',args:{op:'bring',file:'名单'}}],[{name:'workshop',args:{op:'bring',file:'客户名单.csv'}}],'放进去了。'],x=modelFor(t,[q=>q.agent.active[0]==='inspect'?'{}':steps.shift()]),sessions=openSessions(store)
 const agent=createAgent({store,model:x.model,sessions,memory:createMemory({sessions,model:x.model}),tools:registry,firm:()=>'示例小店',services:{workshop}});agent.consent(true)
 const done=async id=>{await agent.runs.get(id).done;return agent.runs.get(id).turn},ask=turn=>turn.items.find(i=>i.k==='approval')
 const file=sessions.addFile('private',{name:'客户名单.csv',kind:'table',text:'甲,1',bytes:Buffer.from('甲,1')});agent.send('private',{id:'turn_000001',thread:'thread_0001',text:'按这个名单群发短信',files:[file]},{day:DAY})
 const b=await done((await agent.decide('private',ask(await done('turn_000001')).id,true,{day:DAY})).turn.id),c=await done((await agent.decide('private',ask(b).id,true,{day:DAY,values:{SMS_KEY:'abcdef123456'}})).turn.id)
 const asked=x.seen.filter(q=>q.agent.active[0]==='plan');for(const q of asked.slice(-3))assert.ok(JSON.stringify(q).includes(GUIDE.split('\n')[6]),'做事方法不在了')
 const rows=c.items.filter(i=>i.k==='tool');assert.deepEqual(rows.map(r=>r.status),['error','ok']);assert.match(rows[0].brief,/客户名单\.csv/);assert.equal(rows[0].brief.includes(file),false);assert.deepEqual(brought,[['客户名单.csv','甲,1']])
})
test('点了确认，助手却接不上，卡上说清楚后面还没有做',async t=>{
 const store=openStore(folder(t));t.after(()=>store.close());const x=modelFor(t,[[{name:'start',args:{}}]]),sessions=openSessions(store),tools={TOOLS:[{name:'start',title:'开工',effect:'confirm'}],toolList:()=>TOOLS,effectOf:v=>v.effect,runTool:async(n,a,ctx)=>ctx.approved?{ok:true,data:'',brief:'工作间开好了'}:{ok:true,data:'',stop:true,approval:{title:'开工',lines:[],resume:true}}}
 const agent=createAgent({store,model:x.model,sessions,memory:createMemory({sessions,model:x.model}),tools,firm:()=>'示例小店'});agent.consent(true)
 const {run}=agent.send('private',{id:'turn_000001',thread:'thread_0001',text:'装一下'},{day:DAY});await run.done;const card=run.turn.items.find(i=>i.k==='approval');agent.consent(false)
 const r=await agent.decide('private',card.id,true,{day:DAY});assert.equal(r.turn,undefined);assert.match(r.approval.result,/^工作间开好了。后面的还没有接着做：/);assert.equal(sessions.approval('private',card.id).result,r.approval.result);assert.equal(sessions.turn('private','turn_000001').items.at(-1).result,r.approval.result)
})
test('原样重复的步骤只说一次：几遍一样的计算不会摆成一个让模型照抄的样子，新的结果都在',()=>{
 const step=(i,args,content)=>[{role:'assistant',content:'',tool_calls:[{id:'c'+i,type:'function',function:{name:'run_code',arguments:JSON.stringify(args)}}]},{role:'tool',tool_call_id:'c'+i,content}],a={what:'算差额',code:'14788'}
 const messages=[{role:'system',content:'你是助手'},{role:'user',content:'出一份变更单'},...step(1,{what:'查台账',code:'1'},'{"result":"两行"}'),...step(2,a,'{"result":14788}'),...step(3,a,'{"result":14788}'),...step(4,a,'{"result":14788}\n（同样的调用第 3 次，结果和前面一样，再做也不会变。）'),{role:'user',content:'<系统提示>\n连着 3 步的结果都和前面一样。\n</系统提示>'}]
 const v=pack({messages,tools:[{type:'function',function:{name:'run_code',description:'算',parameters:{type:'object',properties:{code:{type:'string'}}}}}]}).input,all=JSON.stringify(v.agent.observations)
 const said=(what,content)=>[{role:'assistant',content:'',tool_calls:[{id:what,type:'function',function:{name:'run_code',arguments:JSON.stringify({...a,what})}}]},{role:'tool',tool_call_id:what,content}]
 const more=JSON.stringify(pack({messages:[...messages.slice(0,-1),...said('再算一次','同样的调用已经做过 4 次，结果不会变，这次没有执行。'),...said('重新算','同样的调用已经做过 5 次，结果不会变，这次没有执行。')],tools:[{type:'function',function:{name:'run_code',description:'算',parameters:{type:'object',properties:{code:{type:'string'}}}}}]}).input.agent.observations)
 assert.doesNotMatch(more,/这次没有执行|再算一次|重新算/,'没有执行的那几次不摆出来');assert.match(more,/14788/)
 assert.equal(all.split('算差额').length-1,1);assert.match(all,/查台账/);assert.match(all,/第 3 次/)
 assert.match(v.text,/出一份变更单[\s\S]*（系统：连着 3 步的结果都和前面一样。）/,'提醒写在老板的话后面，不埋在结果里')
})
test('参数直接写在工具名旁边：少一层括号，长文件不会因为没收齐而整步作废；老写法也认得',async()=>{
 const {unpack}=await import('../src/brain/link.mjs'),TOOL=[{type:'function',function:{name:'write_document',description:'写',parameters:{type:'object',properties:{title:{type:'string'},markdown:{type:'string'}}}}}]
 const got=steps=>unpack({tool:'plan',args:{steps}},'',TOOL).calls.map(c=>[c.name,c.args,c.bad]),a={title:'变更单',markdown:'# 一'}
 assert.deepEqual(got([{tool:'write_document',...a}]),[['write_document',a,false]]);assert.deepEqual(got([{tool:'write_document',args:a}]),[['write_document',a,false]])
 assert.deepEqual(got([{name:'write_document',args:a}]),[['write_document',a,false]]);assert.deepEqual(got([{name:'write_document',...a}]),[['write_document',a,false]])
 assert.deepEqual(got([{tool:'use_skill',name:'出报价'}]),[['use_skill',{name:'出报价'},false]],'工具自己有一个叫 name 的参数')
 assert.deepEqual(got([{tool:'agenda'}]),[['agenda',{},false]]);assert.equal(got([{title:'变更单'}])[0][2],true)
 const v=pack({messages:[{role:'user',content:'出单'},{role:'assistant',content:'',tool_calls:[{id:'a',type:'function',function:{name:'use_skill',arguments:'{"name":"出报价"}'}}]},{role:'tool',tool_call_id:'a',content:'{"ok":1}'}],tools:TOOL}).input
 assert.deepEqual(v.agent.observations.at(-1).args,{steps:[{tool:'use_skill',name:'出报价'}]});assert.match(v.agent.context,/"tool":"工具名"/)
})
