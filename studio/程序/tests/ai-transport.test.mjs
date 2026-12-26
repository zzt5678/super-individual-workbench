// Outbound transports against local fake servers and a fake command line. Nothing leaves this computer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtempSync,writeFileSync,readFileSync,chmodSync,rmSync,existsSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {send,listModels,request,endpoint,hostOf,needsConsent,cliArgs,detectCli,ANTHROPIC_VERSION,AIError} from '../src/transport.mjs'
const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
async function fake(t,handler){
 const seen=[]
 const server=createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c
  const r={method:req.method,url:req.url,headers:req.headers,body:body?JSON.parse(body):null}
  seen.push(r)
  await handler(r,res,seen.length)
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>new Promise(ok=>{server.closeAllConnections();server.close(ok)}))
 return {base:'http://127.0.0.1:'+server.address().port,seen}
}
const json=(res,status,v)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(v))}
const input={system:'平台规则',messages:[{role:'user',content:'第一句'},{role:'assistant',content:'回答'},{role:'user',content:'第二句'}],images:[{mime:'image/png',data:PNG}]}
test('OpenAI 兼容：system、多轮、图片部件、查询参数与自定义请求头',async t=>{
 const f=await fake(t,(r,res)=>json(res,200,{model:'m-real',choices:[{message:{content:'好的'},finish_reason:'stop'}],usage:{prompt_tokens:3}}))
 const out=await send({kind:'openai',baseUrl:f.base+'/v1',model:'m1',vision:true,query:{'api-version':'2026-01'},headers:{'X-Org':'studio'}},input,{key:'k-123'})
 assert.equal(out.text,'好的');assert.equal(out.model,'m-real');assert.equal(out.images,1);assert.equal(out.notice,'')
 const r=f.seen[0]
 assert.equal(r.url,'/v1/chat/completions?api-version=2026-01');assert.equal(r.headers.authorization,'Bearer k-123');assert.equal(r.headers['x-org'],'studio')
 assert.deepEqual(r.body.messages.map(m=>m.role),['system','user','assistant','user'])
 assert.equal(r.body.messages[3].content[0].text,'第二句');assert.equal(r.body.messages[3].content[1].image_url.url,'data:image/png;base64,'+PNG)
 assert.equal(r.body.stream,false)
})
test('Anthropic：x-api-key、版本头、system 字段、图片块在文字前',async t=>{
 const f=await fake(t,(r,res)=>json(res,200,{model:'claude-sonnet-5-5',content:[{type:'thinking',thinking:''},{type:'text',text:'可以'}],stop_reason:'end_turn'}))
 const out=await send({kind:'anthropic',baseUrl:f.base,model:'claude-sonnet-5-5',vision:true},input,{key:'sk-ant'})
 assert.equal(out.text,'可以')
 const r=f.seen[0]
 assert.equal(r.url,'/v1/messages');assert.equal(r.headers['x-api-key'],'sk-ant');assert.equal(r.headers['anthropic-version'],ANTHROPIC_VERSION);assert.equal(r.headers.authorization,undefined)
 assert.equal(r.body.system,'平台规则');assert.equal(r.body.max_tokens,16000);assert(!('temperature' in r.body))
 assert.deepEqual(r.body.messages[2].content[0],{type:'image',source:{type:'base64',media_type:'image/png',data:PNG}})
 assert.deepEqual(r.body.messages[2].content[1],{type:'text',text:'第二句'})
})
test('Ollama：images 字段；不能看图的模型明确降级并告知',async t=>{
 const f=await fake(t,(r,res)=>json(res,200,{model:'local-model',message:{content:'本机回答'},done:true}))
 const out=await send({kind:'ollama',baseUrl:f.base,model:'local-model',vision:true},input)
 assert.equal(out.text,'本机回答');assert.deepEqual(f.seen[0].body.messages.at(-1).images,[PNG]);assert.equal(f.seen[0].url,'/api/chat')
 const plain=await send({kind:'ollama',baseUrl:f.base,model:'local-model'},input)
 assert.equal(plain.notice,'这个模型看不了图，这次只发了文字');assert.equal(plain.images,0)
 assert.equal(f.seen[1].body.messages.at(-1).images,undefined);assert.match(f.seen[1].body.messages[0].content,/不得声称看过图片/)
})
test('流式接收：三种格式都能拼出完整回答',async t=>{
 const f=await fake(t,(r,res)=>{
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  if(r.url.endsWith('/chat/completions'))res.end('data: {"model":"x","choices":[{"delta":{"content":"你"}}]}\n\ndata: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
  else if(r.url==='/v1/messages')res.end('event: message_start\ndata: {"type":"message_start","message":{"model":"c"}}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"你"}}\n\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"好"}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n')
  else res.end('{"message":{"content":"你"},"done":false}\n{"message":{"content":"好"},"done":true,"done_reason":"stop"}\n')
 })
 for(const kind of ['openai','anthropic','ollama']){
  const out=await send({kind,baseUrl:f.base,model:'m',stream:true},{messages:[{role:'user',content:'x'}]})
  assert.equal(out.text,'你好',kind)
 }
 assert(f.seen.every(r=>r.body.stream===true))
})
test('失败分类：密钥、额度、模型不存在、太忙（重试一次）、超时、网络不通、只给思考',async t=>{
 const plan={
  '/key/chat/completions':(r,res)=>json(res,401,{error:{message:'Invalid API key'}}),
  '/quota/chat/completions':(r,res)=>json(res,402,{error:{message:'Insufficient Balance'}}),
  '/quota429/chat/completions':(r,res)=>json(res,429,{error:{message:'You exceeded your current quota',type:'insufficient_quota'}}),
  '/model/chat/completions':(r,res)=>json(res,404,{error:{message:'The model `x` does not exist'}}),
  '/model400/chat/completions':(r,res)=>json(res,400,{error:{message:'Model Not Exist'}}),
  '/busy/chat/completions':(r,res,n)=>n%2?json(res,429,{error:{message:'rate limit'}}):json(res,200,{choices:[{message:{content:'第二次成功'}}]}),
  '/down/chat/completions':(r,res)=>json(res,503,{error:{message:'overloaded'}}),
  '/slow/chat/completions':()=>{},
  '/think/chat/completions':(r,res)=>json(res,200,{choices:[{message:{content:'',reasoning_content:'想了很多'}}]}),
  '/refuse/v1/messages':(r,res)=>json(res,200,{content:[],stop_reason:'refusal'}),
 }
 const f=await fake(t,(r,res,n)=>{const k=Object.keys(plan).find(p=>r.url.startsWith(p));plan[k](r,res,n)})
 const call=(path,extra={})=>send({kind:'openai',baseUrl:f.base+path,model:'m',...extra},{messages:[{role:'user',content:'x'}]},{retryDelay:5})
 const rows=[['/key','key',/密钥不对/],['/quota','quota',/额度或余额/],['/quota429','quota',/额度/],['/model','model',/找不到这个模型/],['/model400','model',/找不到/],['/down','busy',/太忙/],['/think','empty',/只返回了思考/]]
 for(const [path,code,text] of rows){
  const e=await call(path).catch(e=>e)
  assert(e instanceof AIError,path);assert.equal(e.code,code,path);assert.match(e.message,text)
 }
 assert.equal((await call('/busy')).text,'第二次成功')
 const slow=await call('/slow',{timeoutSec:5}).catch(e=>e)
 assert.equal(slow.code,'timeout');assert.match(slow.message,/等了太久/)
 const net=await send({kind:'openai',baseUrl:'http://127.0.0.1:1',model:'m'},{messages:[{role:'user',content:'x'}]}).catch(e=>e)
 assert.equal(net.code,'network');assert.match(net.message,/连不上/)
 const refused=await send({kind:'anthropic',baseUrl:f.base+'/refuse',model:'m'},{messages:[{role:'user',content:'x'}]}).catch(e=>e)
 assert.equal(refused.code,'refused')
 assert.equal(f.seen.filter(r=>r.url.startsWith('/down')).length,2)
 assert.equal(f.seen.filter(r=>r.url.startsWith('/key')).length,1)
})
test('地址规则：外网必须 https，局域网与本机可用 http，同意门槛只看是否出本机',()=>{
 const ok=['https://model.example.invalid','http://127.0.0.1:11434','http://192.168.1.20:11434','http://localhost:8080/v1']
 for(const u of ok)assert.doesNotThrow(()=>endpoint(u,'/x'),u)
 for(const u of ['http://api.example.com','https://u:p@api.example.com','ftp://x','not a url','https://a.com/#x'])assert.throws(()=>endpoint(u,'/x'),/地址/,u)
 const rows=[[{kind:'openai',baseUrl:'https://model.example.invalid'},'model.example.invalid',true],[{kind:'ollama',baseUrl:'http://127.0.0.1:11434'},'127.0.0.1',false],[{kind:'openai',baseUrl:'http://192.168.1.2:1'},'192.168.1.2',true],[{kind:'cli-claude'},'anthropic.com',true],[{kind:'cli-codex'},'openai.com',true]]
 for(const [m,host,need] of rows){assert.equal(hostOf(m),host);assert.equal(needsConsent(m),need)}
 const h=request({kind:'openai',baseUrl:'https://a.com',model:'m',headers:{'Bad Header':'x','X-Ok':'1','X-Evil':'a\r\nb'}},{messages:[]}).headers
 assert.equal(h['Bad Header'],undefined);assert.equal(h['X-Evil'],undefined);assert.equal(h['X-Ok'],'1')
})
test('获取模型列表：OpenAI、Ollama、Anthropic 三种格式',async t=>{
 const f=await fake(t,(r,res)=>r.url.startsWith('/api/tags')?json(res,200,{models:[{name:'local-model:7b'}]}):r.url.startsWith('/v1/models')?json(res,200,{data:[{id:'claude-haiku-5-5'}]}):json(res,200,{data:[{id:'a'},{id:'b'},{id:'a'}]}))
 assert.deepEqual(await listModels({kind:'openai',baseUrl:f.base},{key:'k',path:'/models?sub_type=chat'}),['a','b'])
 assert.equal(f.seen[0].url,'/models?sub_type=chat');assert.equal(f.seen[0].headers.authorization,'Bearer k')
 assert.deepEqual(await listModels({kind:'ollama',baseUrl:f.base}),['local-model:7b'])
 assert.deepEqual(await listModels({kind:'anthropic',baseUrl:f.base},{key:'sk'}),['claude-haiku-5-5'])
 assert.equal(f.seen[2].headers['x-api-key'],'sk')
})
// A fake command line: records its arguments, working folder and stdin, then answers like the real tool.
function fakeCli(t,body){
 const dir=mkdtempSync(join(tmpdir(),'studio-fakecli-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'tool'),log=join(dir,'log.json')
 writeFileSync(file,'#!/usr/bin/env node\nconst fs=require("fs");let input="";process.stdin.on("data",c=>input+=c);process.stdin.on("end",()=>{fs.writeFileSync('+JSON.stringify(log)+',JSON.stringify({args:process.argv.slice(2),cwd:process.cwd(),files:fs.readdirSync(process.cwd()),input}));'+body+'})\n')
 chmodSync(file,0o755)
 return {file,log,read:()=>JSON.parse(readFileSync(log,'utf8'))}
}
test('Claude 命令行：参数数组、不给工具、提示词走 stdin、空临时目录运行、结束后清理',async t=>{
 const c=fakeCli(t,'process.stdout.write(JSON.stringify({type:"result",is_error:false,result:"命令行回答"}))')
 const out=await send({kind:'cli-claude',cliPath:c.file,model:'sonnet'},{system:'规则',messages:[{role:'user',content:'请起草；rm -rf / $(whoami)'}],images:[{mime:'image/png',data:PNG}]})
 assert.equal(out.text,'命令行回答');assert.equal(out.notice,'这个模型看不了图，这次只发了文字')
 const r=c.read()
 assert.deepEqual(r.args.slice(0,4),['-p','--output-format','json','--tools']);assert.equal(r.args[4],'')
 assert(r.args.includes('--safe-mode')&&r.args.includes('--no-session-persistence')&&r.args.includes('--strict-mcp-config'))
 assert.equal(r.args[r.args.indexOf('--permission-mode')+1],'dontAsk');assert.equal(r.args.at(-1),'sonnet')
 assert(!r.args.some(a=>a.includes('rm -rf')));assert.match(r.input,/规则[\s\S]*rm -rf \/ \$\(whoami\)/)
 assert.deepEqual(r.files,[]);assert.match(r.cwd,/studio-ai-/);assert(!existsSync(r.cwd))
})
test('Codex 命令行：只读沙箱、忽略用户配置、图片作为文件传入、读最后一条回答',async t=>{
 const c=fakeCli(t,'const a=process.argv.slice(2);fs.writeFileSync(a[a.indexOf("-o")+1],"codex 回答")')
 const out=await send({kind:'cli-codex',cliPath:c.file},{messages:[{role:'user',content:'看图'}],images:[{mime:'image/png',data:PNG}]})
 assert.equal(out.text,'codex 回答');assert.equal(out.images,1)
 const r=c.read()
 assert.equal(r.args[0],'exec');assert.equal(r.args[r.args.indexOf('--sandbox')+1],'read-only')
 assert(r.args.includes('--ignore-user-config')&&r.args.includes('--ephemeral')&&r.args.includes('--skip-git-repo-check'))
 assert.equal(r.args.at(-1),'-');assert(r.cwd.endsWith(r.args[r.args.indexOf('-C')+1].split('/').pop()))
 assert.deepEqual(r.files,['image-1.png']);assert.equal(r.input,'看图')
 assert.deepEqual(cliArgs('cli-codex',{dir:'/d',out:'/d/o'}).filter(a=>a==='-m'),[])
})
test('命令行超时会杀进程；没装、没登录各有人话提示',async t=>{
 const slow=fakeCli(t,'setTimeout(()=>{},60000)')
 const started=Date.now()
 const e=await send({kind:'cli-claude',cliPath:slow.file,timeoutSec:5},{messages:[{role:'user',content:'x'}]}).catch(e=>e)
 assert.equal(e.code,'timeout');assert(Date.now()-started<9000)
 const login=fakeCli(t,'process.stderr.write("Not logged in. Please run /login");process.exit(1)')
 assert.equal((await send({kind:'cli-claude',cliPath:login.file},{messages:[{role:'user',content:'x'}]}).catch(e=>e)).code,'cli-login')
 const missing=await send({kind:'cli-codex',cliPath:join(tmpdir(),'no-such-tool-'+Date.now())},{messages:[{role:'user',content:'x'}]}).catch(e=>e)
 assert.equal(missing.code,'cli-missing');assert.match(missing.message,/安装并登录/)
 assert.equal(detectCli('cli-claude',{PATH:''}).includes('no-such'),false)
 const dir=mkdtempSync(join(tmpdir(),'studio-detect-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 writeFileSync(join(dir,'claude'),'#!/bin/sh\n',{mode:0o755})
 assert.equal(detectCli('cli-claude',{PATH:dir}),join(dir,'claude'))
})
