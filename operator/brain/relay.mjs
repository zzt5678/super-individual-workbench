// The seller's model relay: every customer's workbench talks to this service with its own revocable token, and only
// this service holds the provider key. OpenAI-compatible Chat Completions in, the one configured model out.
//  - whole lines of the answer are passed on, unchanged, the moment they arrive;
//  - prompts and answers are never logged or stored, only customer id, sizes, status and time;
//  - whatever the provider says about our account or key stays here. Customers get one of our own codes.
import {createServer,request as plainRequest,Agent as PlainAgent} from 'node:http'
import {request as secureRequest,Agent as SecureAgent} from 'node:https'
import {randomBytes} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {openLedger,calendar} from './ledger.mjs'
import {home,load,providerKey,LEDGER} from './config.mjs'
import {classify} from './classify.mjs'
export {classify}
const MAX_LINE=8*1024*1024,MAX_ANSWER=32*1024*1024,MAX_ERROR=64*1024
// code → [http status, words]. key…network are the eight stable codes. 'request' and 'context' exist so that a
// too long conversation is not reported to the boss as a wrongly configured model.
const PROBLEMS={
 key:[401,'激活码不对，或者已经换过新的。联系给你开通的人'],
 quota:[429,'用量用完了。联系给你开通的人'],
 expired:[403,'使用期到了。联系给你开通的人续期'],
 busy:[429,'这会儿太忙，过一分钟再试'],
 timeout:[504,'等了很久没有回应，可以再试一次'],
 model:[502,'模型的配置不对。联系给你开通的人处理'],
 server:[502,'服务出了点问题，再试一次。一直不行就联系给你开通的人'],
 network:[502,'网关连不上模型服务，过一会儿再试'],
 request:[400,'这次发来的内容不符合要求，没有处理'],
 context:[400,'上下文太长，超过了模型能装下的长度'],
 // The workbench mends this one itself: it sends the older turns in another form.
 reasoning:[400,'前面的对话少了一部分，没有处理。再说一次']
}
class Problem extends Error{constructor(code,text='',extra={}){super(text||PROBLEMS[code][1]);this.code=code;this.status=PROBLEMS[code][0];Object.assign(this,extra)}}
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const natural=v=>Number.isFinite(v)&&v>0?Math.round(v):0
// Rough token count, used only while a call runs and when the provider reports no usage. Pictures count as a flat 1500.
export function weigh(v){
 if(typeof v==='string'){
  if(v.startsWith('data:image/'))return 1500
  let wide=0;for(let i=0;i<v.length;i++)if(v.charCodeAt(i)>0x2e7f)wide++
  return wide*.7+(v.length-wide)*.3
 }
 if(Array.isArray(v)){let n=1;for(const x of v)n+=weigh(x);return n}
 if(plain(v)){let n=1;for(const k of Object.keys(v))n+=1+weigh(v[k]);return n}
 return 1
}
// Only these fields travel. Messages go through as they came, because some vendors refuse a later request when an
// earlier assistant turn was altered (missing reasoning, for example).
export function shape(v,config){
 const no=text=>{throw new Problem('request',text)}
 if(!plain(v))no('请求内容格式不对')
 if(!Array.isArray(v.messages)||!v.messages.length||v.messages.length>5000||!v.messages.every(m=>plain(m)&&typeof m.role==='string'&&m.role.length<=40))no('对话内容 messages 的格式不对')
 const {upstream,maxOutput}=config,tools=v.tools??[]
 // Function tools only: vendors also offer hosted tools (web search and so on) that are billed per use.
 if(!Array.isArray(tools)||tools.length>128||!tools.every(t=>plain(t)&&t.type==='function'&&plain(t.function)&&typeof t.function.name==='string'))no('工具 tools 的格式不对，只支持 function 工具')
 const choice=v.tool_choice??'auto'
 if(choice!=='auto'&&choice!=='none')no('工具选择 tool_choice 只支持 auto 和 none')
 const send=tools.length&&(choice==='auto'||upstream.toolChoiceNone)
 const asked=[v.max_tokens,v.max_completion_tokens].find(n=>Number.isSafeInteger(n)&&n>0)
 const out={model:upstream.model,messages:v.messages,...(send?{tools,tool_choice:choice}:{}),
  ...(typeof v.temperature==='number'&&v.temperature>=0&&v.temperature<=2?{temperature:v.temperature}:{}),
  [upstream.tokenParam]:Math.min(asked||maxOutput,maxOutput),...upstream.extra}
 for(const k of Object.keys(upstream.extra))if(upstream.extra[k]===null)delete out[k]    // null = never send this field
 const stream=v.stream===true
 return {...out,stream,...(stream?{stream_options:{include_usage:true}}:{})}
}
const tokens=u=>({input:natural(u.prompt_tokens),output:natural(u.completion_tokens),cached:natural(u.prompt_tokens_details?.cached_tokens??u.prompt_cache_hit_tokens??u.cached_tokens)})
export function createRelay({db,config,key,now=Date.now,log=()=>{},onUpstream=null}){
 const {upstream,limits,seconds}=config,url=new URL(upstream.endpoint),secure=url.protocol==='https:'
 const agent=new (secure?SecureAgent:PlainAgent)({keepAlive:true,maxSockets:limits.active})
 const day=calendar(config.zone),busy=new Map(),recent=new Map(),unsaved=[]
 let active=0
 // ---------- who is asking, and may they ----------
 function who(req){
  const m=/^Bearer (\S{16,200})$/i.exec(req.headers.authorization||''),c=m&&db.byToken(m[1])
  if(!c)throw new Problem('key')
  return c
 }
 const state=c=>c.paused?'paused':c.until<=now()?'expired':'ok'
 // Counts that could not be written (disk full, locked) are kept and tried again; until they are saved nobody gets
 // free calls.
 function save(id,entry){
  unsaved.push([id,day(now()),entry,now()])
  try{while(unsaved.length){db.record(...unsaved[0]);unsaved.shift()}return true}
  catch(e){log({ev:'ledger',why:String(e?.code||'write')});return false}
 }
 function settled(){
  if(!unsaved.length)return
  try{while(unsaved.length){db.record(...unsaved[0]);unsaved.shift()}}catch{throw new Problem('server','',{why:'ledger'})}
 }
 function enter(c){
  const s=state(c),t=now()
  if(s!=='ok')throw new Problem('expired',s==='paused'?'这个账号暂时停用了。联系给你开通的人':'',{why:s})
  settled()
  const mine=busy.get(c.id)||{n:0,held:0},hits=(recent.get(c.id)||[]).filter(x=>x>t-60000)
  if(hits.length>=c.per_minute)throw new Problem('busy','一分钟里问得太多了，稍等一下再试',{wait:Math.ceil((hits[0]+60000-t)/1000),why:'per_minute'})
  if(mine.n>=c.concurrency)throw new Problem('busy','同时进行的太多了，等前面的做完',{wait:3,why:'concurrency'})
  if(active>=limits.active)throw new Problem('busy','',{wait:5,why:'active'})
  // Calls still running count with their estimate, so several at once cannot slip past the limit together.
  const today=day(t),over=(limit,used)=>limit>0&&used+mine.held>=limit
  if(over(c.daily,db.used(c.id,today)))throw new Problem('quota','今天的用量用完了，明天恢复。急用就联系给你开通的人',{why:'daily'})
  if(over(c.monthly,db.used(c.id,today.slice(0,8)+'01',today)))throw new Problem('quota','这个月的用量用完了，下个月恢复。急用就联系给你开通的人',{why:'monthly'})
  hits.push(t);recent.set(c.id,hits);mine.n++;busy.set(c.id,mine);active++
  let held=0,left=false
  return {
   hold(n){held=n;mine.held+=n},
   leave(){if(left)return;left=true;mine.n--;mine.held-=held;active--;if(!mine.n)busy.delete(c.id)}
  }
 }
 async function body(req){
  const max=limits.bodyMB*1048576,big=()=>new Problem('context','这次发来的内容太大，上下文太长装不下',{status:413,why:'body'})
  if(Number(req.headers['content-length'])>max)throw big()
  // Not for-await: leaving that loop early destroys the connection, and the customer would never see the reason.
  const bytes=await new Promise((ok,bad)=>{
   const parts=[];let n=0
   req.on('data',b=>{if((n+=b.length)>max){parts.length=0;bad(big())}else parts.push(b)})
   req.on('end',()=>ok(Buffer.concat(parts)))
   req.on('error',bad);req.on('close',()=>bad(Error('closed')))
  })
  try{return [JSON.parse(bytes.toString('utf8')),bytes.length]}catch{throw new Problem('request','请求内容格式不对')}
 }
 // ---------- one call to the provider ----------
 // Resolves when the customer's answer is finished, whatever happened. Never rejects.
 function forward(res,wanted){
  const payload=Buffer.from(JSON.stringify(wanted)),stream=wanted.stream,t0=now()
  const seen={status:0,code:'',why:'',up:0,out:0,first:0,text:0,usage:null,ended:false}
  return new Promise(finish=>{
   let up=null,answer=null,over=false,retried=false,opened=false,strange=false,carry=Buffer.alloc(0),scanned=0,taken=0
   const timers={}
   const arm=(name,sec,fn)=>{clearTimeout(timers[name]);timers[name]=setTimeout(fn,sec*1000)}
   const headers=type=>({'Content-Type':type,'Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'})
   function close(){
    over=true
    for(const t of Object.values(timers))clearTimeout(t)
    clearInterval(beat)
    // A finished answer leaves its connection for the next call; it gets a moment to close its last chunk.
    if(!seen.ended)up?.destroy()
    else if(!answer.complete){answer.resume();const t=setTimeout(()=>up.destroy(),2000);t.unref();answer.on('end',()=>clearTimeout(t))}
    finish(seen)
   }
   function fail(problem){
    if(over)return
    seen.code=problem.code;seen.why=problem.why||problem.code
    seen.status=res.headersSent?200:problem.status||PROBLEMS[problem.code][0]
    if(res.headersSent&&res.writableNeedDrain)res.destroy()         // nobody is reading on the other side
    else if(res.headersSent){if(!res.destroyed)res.end('\ndata: '+JSON.stringify({error:{code:problem.code,message:problem.message||PROBLEMS[problem.code][1]}})+'\n\n')}
    else refuse(res,problem)
    close()
   }
   const trouble=(code,why,extra)=>fail(new Problem(code,'',{why,...extra}))
   function done(){
    if(over)return
    seen.status=200;seen.ended=true
    res.end();close()
   }
   function pass(bytes){
    if(!res.headersSent){res.writeHead(200,headers('text/event-stream; charset=utf-8'))}
    seen.first||=now()-t0
    seen.out+=bytes.length
    if(!res.write(bytes)&&answer){answer.pause();res.once('drain',()=>{if(!over){alive();answer.resume()}})}
   }
   // Proxies and the workbench both give up on a silent connection. A comment line is legal anywhere between lines.
   const beat=setInterval(()=>{
    if(!stream||over||res.writableNeedDrain)return
    if(!res.headersSent)res.writeHead(200,headers('text/event-stream; charset=utf-8'))
    res.write(': keep-alive\n')
   },seconds.beat*1000)
   const alive=()=>arm('idle',seconds.idle,()=>seen.finished&&!res.writableNeedDrain?done():trouble('timeout','idle'))
   // Looks at one complete line. Returns a problem when the provider reports one inside the stream.
   function inspect(line){
    if(!line.startsWith('data:'))return null
    const data=line.slice(5).trim()
    if(!data)return null
    if(data==='[DONE]'){seen.finished=seen.last=true;return null}
    let v;try{v=JSON.parse(data)}catch{return {code:'server',why:'upstream_garbage'}}
    if(v?.error){onUpstream?.({status:200,body:v});return classify(0,v)}
    if(plain(v?.usage))seen.usage=v.usage
    const c=v?.choices?.[0],d=c?.delta||c?.message
    if(d)seen.text+=weigh(d.content??'')+weigh(d.reasoning_content??d.reasoning??'')+(d.tool_calls?weigh(d.tool_calls):0)
    if(c?.finish_reason)seen.finished=true
    return null
   }
   function take(chunk){
    if((taken+=chunk.length)>MAX_ANSWER)return trouble('server','upstream_size')
    carry=carry.length?Buffer.concat([carry,chunk]):chunk
    if(strange)return
    let from=0,i
    while((i=carry.indexOf(10,Math.max(from,scanned)))>=0){
     const line=carry.toString('utf8',from,i)
     if(!opened&&line.trim()){
      // A 200 that is not an event stream: a JSON answer, an error object or some proxy's web page.
      if(!/^\ufeff?(data|event|id|retry)?:/.test(line)){strange=true;return}
      opened=true
     }
     const problem=inspect(line)
     if(problem){if(from)pass(carry.subarray(0,from));return trouble(problem.code,problem.why)}
     from=i+1
    }
    if(from){pass(carry.subarray(0,from));carry=carry.subarray(from)}
    scanned=carry.length
    if(seen.last)done()
    else if(carry.length>MAX_LINE)trouble('server','upstream_size')
   }
   function whole(status,bytes){
    let v=null;try{v=JSON.parse(bytes.toString('utf8'))}catch{}
    if(status!==200||!plain(v)||v.error||!Array.isArray(v.choices)){
     onUpstream?.({status,body:v??bytes.toString('utf8').slice(0,2000)})
     const p=status===200&&!v?.error?{code:'server',why:'upstream_garbage'}:classify(status===200?0:status,v)
     const wait=Number(answer?.headers['retry-after'])
     return trouble(p.code,p.why,wait>0?{wait:Math.min(Math.ceil(wait),120)}:{})
    }
    seen.usage=plain(v.usage)?v.usage:null
    const m=v.choices[0]?.message;if(m)seen.text=weigh(m)
    seen.finished=true
    seen.first||=now()-t0;seen.out=bytes.length
    if(res.headersSent)res.write('data: '+JSON.stringify(v)+'\n\ndata: [DONE]\n\n')
    else{res.writeHead(200,{...headers('application/json; charset=utf-8'),'Content-Length':bytes.length});res.write(bytes)}
    done()
   }
   function receive(r){
    answer=r;seen.up=r.statusCode;opened=false
    const live=stream&&r.statusCode===200
    const cap=r.statusCode===200?MAX_ANSWER:MAX_ERROR,parts=[];let n=0
    r.on('data',b=>{
     if(over)return
     clearTimeout(timers.first);alive()
     if(live)return take(b)
     if((n+=b.length)<=cap)parts.push(b)
     else if(r.statusCode===200)trouble('server','upstream_size')
    })
    r.on('end',()=>{
     if(over)return
     if(!live)return whole(r.statusCode,Buffer.concat(parts))
     if(carry.length)take(Buffer.from('\n\n'))                          // a last line without its line break
     if(over)return
     if(strange||!opened)return whole(200,carry)
     if(!seen.finished)return trouble('network','upstream_cut')
     done()
    })
    r.on('error',()=>trouble('network','upstream_cut'))
    r.on('close',()=>{if(!over&&!r.complete)trouble('network','upstream_cut')})
   }
   function send(){
    up=(secure?secureRequest:plainRequest)(url,{method:'POST',agent,headers:{Authorization:'Bearer '+(typeof key==='function'?key():key),'Content-Type':'application/json','Content-Length':payload.length,Accept:stream?'text/event-stream':'application/json','Accept-Encoding':'identity','User-Agent':'studio-relay'}},receive)
    const mine=up
    up.on('socket',s=>{
     if(!s.connecting)return
     arm('connect',seconds.connect,()=>trouble('network','connect_timeout'))
     s.once(secure?'secureConnect':'connect',()=>clearTimeout(timers.connect))
    })
    up.on('error',e=>{
     if(over||mine!==up||answer)return
     // A kept-alive connection the provider closed a moment ago: nothing was processed, one fresh try is safe.
     if(up.reusedSocket&&!retried&&['ECONNRESET','EPIPE'].includes(e.code)){retried=true;return send()}
     trouble('network',/^[A-Z_]{3,40}$/.test(e.code||'')?'connect:'+e.code:'connect')
    })
    up.end(payload)
   }
   // The customer pressed stop or lost the connection: stop paying for words nobody reads.
   res.on('close',()=>{if(!over&&!res.writableFinished){seen.status=499;seen.code='cancelled';seen.why='client_gone';close()}})
   if(res.destroyed){seen.status=499;seen.code='cancelled';seen.why='client_gone';return close()}
   arm('first',seconds.first,()=>trouble('timeout','first_byte'))
   arm('total',seconds.total,()=>trouble('timeout','total'))
   send()
  })
 }
 async function chat(req,res,c,line){
  const place=enter(c)
  try{
   const [v,size]=await body(req)
   line.in=size
   const wanted=shape(v,config),input=Math.ceil(weigh(wanted.messages)+weigh(wanted.tools||[]))
   place.hold(input)
   const r=await forward(res,wanted)
   // The provider bills what it has read and written even if the answer broke off, so an interrupted call is
   // counted from our own estimate. A call it refused or never answered costs the customer nothing.
   const free=!r.usage&&!r.text&&r.code!=='cancelled'
   const u=r.usage?tokens(r.usage):free?{input:0,output:0,cached:0}:{input,output:Math.ceil(r.text),cached:0}
   save(c.id,{...u,failed:r.ended||r.code==='cancelled'?0:1,estimated:r.usage||free?0:1,counted:Math.round(u.input-Math.min(u.cached,u.input)*(1-limits.cachedWeight)+u.output)})
   Object.assign(line,{status:r.status,out:r.out,first:r.first,...(r.code?{code:r.code,why:r.why}:{}),up:r.up,tokens:[u.input,u.cached,u.output]})
  }finally{place.leave()}
 }
 // ---------- http ----------
 const reply=(res,status,v,more={})=>{const b=Buffer.from(JSON.stringify(v));res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':b.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...more});res.end(b)}
 function refuse(res,p){
  const code=PROBLEMS[p.code]?p.code:'server'
  if(res.headersSent||res.destroyed)return
  reply(res,p.status||PROBLEMS[code][0],{error:{code,message:p.code?p.message:PROBLEMS.server[1]}},p.wait?{'Retry-After':String(p.wait)}:{})
 }
 function account(c){
  const today=day(now()),s=state(c)
  return {name:c.name,until:c.until,state:s,daily:{used:db.used(c.id,today),limit:c.daily},month:{used:db.used(c.id,today.slice(0,8)+'01',today),limit:c.monthly}}
 }
 const model=()=>({id:config.model,object:'model',created:0,owned_by:'studio',context:config.context,max_output:config.maxOutput,vision:config.vision})
 const routes={
  '/health':['GET',(req,res)=>{db.used('-','-');reply(res,200,{ok:true})}],
  '/v1/models':['GET',(req,res)=>{who(req);reply(res,200,{object:'list',data:[model()]})}],
  '/v1/account':['GET',(req,res)=>reply(res,200,account(who(req)))],
  '/v1/chat/completions':['POST',(req,res,line)=>{const c=who(req);line.id=c.id;return chat(req,res,c,line)}]
 }
 const server=createServer({requestTimeout:120000,headersTimeout:20000,keepAliveTimeout:75000,maxHeaderSize:16384},async(req,res)=>{
  const t=now(),path=String(req.url).split('?')[0],route=Object.hasOwn(routes,path)?routes[path]:null,line={ev:'call',id:'-'}
  req.on('error',()=>{});res.on('error',()=>{})
  try{
   if(!route)return reply(res,404,{error:{code:'request',message:'没有这个地址'}})
   if(req.method!==route[0])return reply(res,405,{error:{code:'request',message:'请求方式不对'}},{Allow:route[0]})
   await route[1](req,res,line)
  }catch(e){
   const p=e instanceof Problem?e:new Problem('server','',{why:'fault'}),gone=!(e instanceof Problem)&&res.destroyed
   Object.assign(line,gone?{code:'cancelled',why:'client_gone',status:499}:{code:p.code,why:p.why||p.code,status:p.status})
   if(!(e instanceof Problem)&&!gone)log({ev:'fault',why:String(e?.code||e?.name||'error').slice(0,60),at:String(e?.stack||'').split('\n')[1]?.trim().slice(0,160)})
   refuse(res,p)
  }finally{
   if(path==='/v1/chat/completions')log({...line,status:line.status??res.statusCode,ms:now()-t})
  }
 })
 server.on('close',()=>agent.destroy())
 return Object.assign(server,{relay:{account,active:()=>active}})
}
// ---------- service ----------
export function serve({dir=home(),env=process.env,out=console}={}){
 const config=load(dir),key=providerKey(dir,env)
 mkdirSync(dir,{recursive:true,mode:0o700})
 const db=openLedger(join(dir,LEDGER))
 const server=createRelay({db,config,key,log:v=>out.log(JSON.stringify({t:new Date().toISOString(),...v}))})
 server.on('close',()=>db.close())
 server.on('error',e=>{out.error(e.code==='EADDRINUSE'?'端口 '+config.listen.port+' 已经被占用':'网关启动失败：'+(e.code||e.message));process.exitCode=1;db.close()})
 server.listen(config.listen.port,config.listen.host,()=>out.log('模型网关已启动 http://'+config.listen.host+':'+server.address().port+'，厂商 '+new URL(config.upstream.endpoint).host+'，模型 '+config.upstream.model))
 // Answers that are nearly done get four seconds. The rest are cut, and the workbenches ask again by themselves: while the
 // old process waits, the new one is not up, and every question of every customer meets a closed door.
 // A connection that falls idle meanwhile would otherwise hold the process until its keep-alive time runs out.
 const stop=()=>{server.close();setInterval(()=>server.closeIdleConnections(),200).unref();setTimeout(()=>server.closeAllConnections(),4000).unref()}
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,stop)
 return server
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 process.umask(0o077)
 try{serve()}catch(e){console.error(e.message);process.exitCode=1}
}
