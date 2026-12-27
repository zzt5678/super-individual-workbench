import {complete,facts,upstream} from '../provider.mjs'
import {classify} from '../brain/classify.mjs'
// Device-bound streaming relay. Only dialogue explicitly sent from the local app is accepted.
// Two kinds of request: the fixed questions of 1.8, answered with text or one checked call, and native ones, whose answer
// is passed on piece by piece. Lines of a native answer: {facts}, then {d,f,u} and {beat}, then the closing {end}.
import {validCall} from '../../studio/程序/src/desk/agent-wire.mjs'
import {createPublicKey,verify,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:https'
import {join} from 'node:path'
import {MODEL,ID,ASKED,AT_ONCE,exact,packet,providerInput,accepted,validInput,isNative,nativeRequest} from '../../studio/程序/src/desk/protocol.mjs'
function check(value,code='invalid'){if(!value)throw Error(code)}
// The model takes a million tokens and writes 384 thousand. This size only keeps a broken peer from filling the memory.
const ANSWERED=256*1024*1024
// BEAT: how often a native answer says that it is still being worked on. QUIET: the vendor sent not even a keep-alive
// comment for this long, so that connection is dead.
const BEAT=10000,QUIET=15*60000
// Words the workbench understands. Anything else is reported as 'provider'.
const CODES=['invalid','busy','rate','expired','clock','binding','duplicate','tool','truncated','context','request','reasoning','quota','network','timeout','model']
export async function parseStream(body,emit,allow=accepted){
 const decoder=new TextDecoder('utf8',{fatal:true})
 let buffer='',reason='',name='',args='',text='',total=0,done=false
 function line(s){
  if(!s.startsWith('data:'))return
  const row=s.slice(5).trim()
  if(row==='[DONE]'){done=true;return}
  const choice=JSON.parse(row)?.choices?.[0]
  if(!choice)return
  const chunk=choice.delta||{}
  if(choice.finish_reason)reason=choice.finish_reason
  if(typeof chunk.content==='string'&&chunk.content){
   text+=chunk.content
   emit({text:chunk.content})
  }
  for(const tool of chunk.tool_calls||[]){
   check((tool.index??0)===0&&(!tool.type||tool.type==='function'),'tool')
   name+=tool.function?.name||''
   args+=tool.function?.arguments||''
   check(name.length<80,'tool')
  }
 }
 for await(const b of body){
  total+=b.length;check(total<ANSWERED,'size')
  buffer+=decoder.decode(b,{stream:true})
  const lines=buffer.split('\n');buffer=lines.pop()
  for(const v of lines)line(v.trim())
 }
 line((buffer+decoder.decode()).trim())
 check(done,'truncated')
 if(reason==='tool_calls'){
  const a=JSON.parse(args);check(allow(name,a),'tool');return {tool:name,args:a}
 }
 check((reason==='stop'||reason==='length')&&text.trim()&&!name,'truncated')
 return {finished:true,partial:reason==='length'}
}
// ---------- native ----------
// The vendor's status and words become one of our codes; the words themselves stay here. An empty account of ours is
// 'quota' (nothing the boss can do, but not a fault either), a wrong key is 'provider'.
const refused=(status,body)=>{const {code,why}=classify(status,body);return Object.assign(Error(why.startsWith('upstream_balance')?'quota':code==='server'?'provider':code),{status,why})}
const pick=d=>Object.fromEntries(['content','reasoning_content','reasoning','tool_calls'].filter(k=>d?.[k]!==undefined&&d[k]!==null).map(k=>[k,d[k]]))
// Every piece of the answer goes on as it came: {d:delta, f:finish_reason, u:usage}. Putting calls together, thinking and
// broken arguments are the workbench's business, which has one place for it (brain/model.mjs).
export async function nativeStream(body,emit,alive=()=>{}){
 const decoder=new TextDecoder()
 let buffer='',total=0,finish='',done=false,tools=false,begun=false
 function line(s){
  if(!s.startsWith('data:'))return
  const row=s.slice(5).trim();if(!row)return
  if(row==='[DONE]'){done=true;return}
  let v;try{v=JSON.parse(row)}catch{throw Object.assign(Error('provider'),{why:'upstream_garbage'})}
  if(v.error)throw refused(0,v)
  if(v.base_resp?.status_code)throw refused(0,{error:{message:String(v.base_resp.status_msg||'')}})   // one vendor's way to say no
  // A closing 「message」 repeats what has been streamed already.
  const c=v.choices?.[0],d=pick(c?.delta||(begun?null:c?.message)),out={...(Object.keys(d).length?{d}:{}),...(c?.finish_reason?{f:c.finish_reason}:{}),...(v.usage?{u:v.usage}:{})}
  if(d.tool_calls)tools=true
  if(d.content||d.reasoning_content||d.reasoning||d.tool_calls)begun=true
  if(c?.finish_reason)finish=c.finish_reason
  if(Object.keys(out).length)emit(out)
 }
 for await(const b of body){
  alive();total+=b.length;check(total<ANSWERED,'provider')
  buffer+=decoder.decode(b,{stream:true})
  const lines=buffer.split('\n');buffer=lines.pop()
  for(const v of lines)line(v.trim())
 }
 line((buffer+decoder.decode()).trim())
 check(done||finish,'network')
 return {finished:true,partial:finish==='length',calls:tools}
}
export async function native(key,input,emit,signal,fetcher=fetch,{can=facts(),beat=BEAT,quiet=QUIET}={}){
 // Said before the vendor is asked: the workbench learns whom it talks to, and that its request has arrived.
 emit({facts:publicFacts(can)})
 const dead=new AbortController(),all=AbortSignal.any([signal,dead.signal]);let timer=null
 const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>dead.abort(),quiet)},pulse=setInterval(()=>{try{emit({beat:1})}catch{}},beat)   // after a stop there is nobody to tell
 try{
  alive()
  const r=await complete(fetcher,key,nativeRequest(input,can),all,{native:true})
  if(!r.ok){let v=null;const t=(await r.text()).slice(0,65536);try{v=JSON.parse(t)}catch{};throw refused(r.status,v||t)}
  // A vendor that does not stream sends one JSON object.
  if(/application\/json/.test(r.headers.get('content-type')||''))return await nativeStream([Buffer.from('data:'+(await r.text()).replace(/\s*\n\s*/g,' '))],emit,alive)
  return await nativeStream(r.body,emit,alive)
 }catch(e){
  if(signal.aborted)throw e
  if(dead.signal.aborted||/HEADERS_TIMEOUT|BODY_TIMEOUT/.test(e?.cause?.code||''))throw Object.assign(Error('timeout'),{why:'upstream_quiet'})
  if(CODES.includes(e?.message)||e?.why)throw e
  // Not refused by the vendor and not ours: the way there broke.
  throw Object.assign(Error('network'),{why:'connect:'+String(e?.cause?.code||e?.name||'').slice(0,40)})
 }finally{clearTimeout(timer);clearInterval(pulse)}
}
export const publicFacts=({context,maxOutput,vision,label}=facts())=>({native:true,context,maxOutput,vision,atOnce:AT_ONCE,...(label?{label}:{})})
export async function stream(key,input,emit,signal,fetcher=fetch){
 if(input.mode==='native')return native(key,input,emit,signal,fetcher)
 // The older shapes come from workbenches that give up on an answer of more than 12000 characters or 90 seconds, and
 // everything they send is small. Whoever sends more has no such limit.
 const {max_tokens,...asked}=providerInput(input),can=facts(),wide=input.mode==='agent'&&(input.text.length>3500||JSON.stringify(input.agent).length>=36000)
 const r=await complete(fetcher,key,{...asked,[can.tokenParam]:Math.min(max_tokens,can.maxOutput,wide?Infinity:4096)},signal)
 if(!r.ok){await r.body?.cancel();throw Error(r.status===429?'rate':'provider')}
 return parseStream(r.body,emit,input.mode==='agent'?(name,args)=>input.agent.active.includes(name)&&validCall(name,args):accepted)
}
export function passage({peer,until,provider,now=Date.now,log=()=>{},device='',remember=null}){
 if(device)check(/^[a-f0-9]{64}$/.test(device)&&typeof remember==='function')
 let owner='',busy=0,times=[],used=0
 const seen=new Set(),tests=new Set()
 const state=()=>({until,expired:now()>=until,calls:used})
 // `arrived`: when the request began to come in. Pictures on a slow line can take minutes, and that says nothing about the
 // clock of the computer that signed it.
 async function run(address,v,emit,signal,arrived=now()){
  const ms=now()
  check(address===peer&&ms<until,'expired')
  check(exact(v,['key','nonce','ts','input','signature']))
  const {key,nonce,ts,input,signature}=v
  check(typeof key==='string'&&/^[a-zA-Z0-9_-]{59}$/.test(key)&&typeof nonce==='string'&&ID.test(nonce)&&typeof signature==='string'&&/^[a-zA-Z0-9_-]{86}$/.test(signature))
  check(!owner||owner===key,'binding')
  if(device)check(createHash('sha256').update(Buffer.from(key,'base64url')).digest('hex')===device,'binding')
  check(Number.isSafeInteger(ts)&&Math.abs(arrived-ts)<90000,'clock')
  // A native request that is wrong is told apart from 'invalid', the word of a service that does not know this shape yet.
  check(validInput(input),isNative(input)?'request':'invalid')
  const pub=createPublicKey({key:Buffer.from(key,'base64url'),type:'spki',format:'der'})
  check(pub.asymmetricKeyType==='ed25519'&&verify(null,packet(v),pub,Buffer.from(signature,'base64url')))
  check(!seen.has(nonce)&&!seen.has(input.id)&&nonce!==input.id,'duplicate')
  check(!input.trial||(!tests.has(input.trial)&&(input.trial===1||tests.has(1))),'duplicate')
  check(busy<AT_ONCE,'busy')
  if(device){
   check(remember(nonce,input.id,ms),'duplicate')
  }else{
   times=times.filter(t=>t>ms-60000);check(times.length<300,'rate')   // a job takes many quick steps
   seen.add(nonce);seen.add(input.id);times.push(ms)
  }
  owner=key;used++;busy++
  if(input.trial)tests.add(input.trial)
  // No answer is cut off for taking long; only the end of the lease ends it.
  const limit=AbortSignal.timeout(Math.min(2**31-1,Math.max(1,until-ms)))
  const abort=AbortSignal.any([signal,limit])
  let status='failed',why=''
  try{
   // What this service can do is answered here and never reaches the vendor.
   const end=input.mode==='facts'?{finished:true,facts:publicFacts()}:await provider(input,event=>{abort.throwIfAborted();check(now()<until,'expired');emit(event)},abort)
   abort.throwIfAborted()
   check(now()<until,'expired')
   status=input.mode==='facts'?'facts':end.tool||end.calls?'tool':end.partial?'partial':'reply'
   return {end,model:MODEL,nonce,number:used,until}
  }catch(e){why=String(e?.why||CODES.find(c=>c===e?.message)||'').slice(0,80);throw e}
  finally{
   busy--
   log({status,...(why?{why}:{}),acceptance:input.trial,model:MODEL,ms:now()-ms,at:ms,until,count:used})
  }
 }
 return {state,run,now}
}
// A restart: nothing new is taken, what is nearly written may be finished, the rest is cut off. The workbench asks again by
// itself for a few seconds, so waiting longer than that would turn the next question away.
export function halt(server,grace=4000){
 server.close();server.closeIdleConnections()
 setTimeout(()=>server.closeAllConnections(),grace).unref()
}
export function serve(tls,peer,pass){
 const server=createServer({...tls,minVersion:'TLSv1.2',maxHeaderSize:4096},async(req,res)=>{
  if(req.socket.remoteAddress!==peer||req.method!=='POST'||req.url!=='/conversation'||req.headers.origin||req.headers['sec-fetch-site']||req.headers['content-type']!=='application/json'){res.writeHead(403);res.end();return}
  const c=new AbortController(),arrived=pass.now?.()??Date.now()
  res.on('close',()=>c.abort())
  const send=v=>{if(!res.destroyed)res.write(JSON.stringify(v)+'\n')}
  res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','Connection':'close'})
  try{
   let n=0,parts=[]
   // Read to its end even when it is too big: whoever is cut off while sending never hears why.
   for await(const chunk of req){if((n+=chunk.length)<=ASKED)parts.push(chunk);else parts=[]}
   check(n<=ASKED,'context')
   const q=JSON.parse(Buffer.concat(parts))
   const result=await pass.run(peer,q,send,c.signal,arrived)
   send(result)
  }catch(e){
   const code=CODES.includes(e.message)?e.message:'provider'
   send({error:code})
  }finally{res.end()}
 })
 server.on('connection',s=>{if(s.remoteAddress!==peer)s.destroy()})
 server.requestTimeout=300000;server.headersTimeout=8000;server.maxConnections=40
 return server
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [addr,peer,port,expires]=process.argv.slice(2)
 const privateIP=t=>/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(t)
 const until=+expires
 check(privateIP(addr)&&privateIP(peer)&&addr!==peer&&+port>1024&&+port<65536&&until>Date.now()&&until<=Date.now()+86400000)
 upstream();facts()
 const secret=readFileSync(join(process.env.CREDENTIALS_DIRECTORY,'provider'),'utf8').trim()
 check(secret&&!/\s/.test(secret))
 const cert=n=>readFileSync(join(process.env.RUNTIME_DIRECTORY,n))
 const pass=passage({peer,until,provider:(i,emit,signal)=>stream(secret,i,emit,signal),log:v=>console.log(JSON.stringify(v))})
 const srv=serve({key:cert('tls-key'),cert:cert('tls-cert')},peer,pass)
 const stop=()=>{srv.close();srv.closeAllConnections()}
 setTimeout(stop,until-Date.now()).unref()
 process.once('SIGTERM',stop)
 srv.listen(+port,addr)
}
