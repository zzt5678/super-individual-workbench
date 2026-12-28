// The relay between the workbenches and the model vendor. It does two things: it checks who asks (a signature, an activation
// code, the lease), and it passes the conversation on with what belongs to the operator (model, key, switches, longest
// answer). What the assistant is told, which tools it has, what it remembers and what it does with an answer is all the
// workbench's business, on the boss's own computer; nothing of it is known here, kept here or written to the log.
// Lines of an answer: {facts}, then {d,f,u} and {beat} as the vendor's pieces come in, then the closing {end}.
// Computers that still run 1.8 need more than that; it is plugged in from old18.mjs.
import {createPublicKey,verify,createHash} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:https'
import {complete,facts} from '../provider.mjs'
import {classify} from '../brain/classify.mjs'
import {MODEL,ID,ASKED,AT_ONCE,exact,packet,isNative} from '../../studio/程序/src/desk/protocol.mjs'
// Whether a file is the program that was started, also when its folder is reached through a link.
export const started=url=>{try{return realpathSync(process.argv[1]||'')===fileURLToPath(url)}catch{return false}}
function check(value,code='invalid'){if(!value)throw Error(code)}
// The model takes a million tokens and writes 384 thousand. This size only keeps a broken peer from filling the memory.
export const ANSWERED=256*1024*1024
// BEAT: how often an answer says that it is still being worked on. QUIET: the vendor sent not even a keep-alive
// comment for this long, so that connection is dead.
const BEAT=10000,QUIET=15*60000
// Words the workbench understands. Anything else is reported as 'provider'.
export const CODES=['invalid','busy','rate','expired','clock','binding','duplicate','tool','truncated','context','request','reasoning','quota','network','timeout','model']
// ---------- what goes to the vendor ----------
// Any message, any function tool and any of these fields goes on as it came, so that a newer workbench needs no newer relay.
// What is not on the list stays here: it would choose another model or be billed on top (several answers at once, a search).
const GOES=['messages','tools','tool_choice','parallel_tool_calls','response_format','temperature','top_p','stop','seed','presence_penalty','frequency_penalty','logit_bias','logprobs','top_logprobs','verbosity']
// Tools the workbench runs itself. The other kinds run at the vendor, on the operator's account.
const OWN=['function','custom']
export const passable=x=>typeof x.id==='string'&&ID.test(x.id)&&(x.mode==='facts'||Array.isArray(x.messages)&&x.messages.length>0&&(x.tools===undefined||Array.isArray(x.tools)&&x.tools.every(t=>OWN.includes(t?.type))))
// `extra` are the operator's switches (thinking and the like). They may add to a request, never take over what it is made of.
const FIXED=['model','messages','tools','tool_choice','stream','stream_options']
export function outgoing(q,{maxOutput,tokenParam,extra}=facts()){
 const out=Object.fromEntries(GOES.filter(k=>q[k]!==undefined).map(k=>[k,q[k]]))
 if(!q.tools?.length)for(const k of ['tools','tool_choice','parallel_tool_calls'])delete out[k]
 Object.assign(out,{stream:true,stream_options:{include_usage:true},[tokenParam]:q.max_tokens>0?Math.min(q.max_tokens,maxOutput):maxOutput})
 for(const [k,v] of Object.entries(extra))if(!FIXED.includes(k))out[k]=v
 // How hard to think is the operator's setting. A small side job may ask for less, where the vendor knows the word at all.
 if(typeof q.effort==='string'&&Object.hasOwn(out,'reasoning_effort'))out.reasoning_effort=q.effort
 return out
}
// ---------- what comes back ----------
// The vendor's status and words become one of our codes; the words themselves stay here. An empty account of ours is
// 'quota' (nothing the boss can do, but not a fault either), a wrong key is 'provider'.
const refused=(status,body)=>{const {code,why}=classify(status,body);return Object.assign(Error(why.startsWith('upstream_balance')?'quota':code==='server'?'provider':code),{status,why})}
const pick=d=>Object.fromEntries(Object.entries(d||{}).filter(([k,v])=>k!=='role'&&v!==null&&v!==undefined))
// Every piece of the answer goes on as it came: {d:delta, f:finish_reason, u:usage, l:logprobs}. Putting calls together, thinking and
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
  const c=v.choices?.[0],d=pick(c?.delta||(begun?null:c?.message)),out={...(Object.keys(d).length?{d}:{}),...(c?.finish_reason?{f:c.finish_reason}:{}),...(v.usage?{u:v.usage}:{}),...(c?.logprobs?{l:c.logprobs}:{})}
  if(d.tool_calls)tools=true
  if(d.content||d.reasoning_content||d.reasoning||d.tool_calls)begun=true
  if(c?.finish_reason)finish=c.finish_reason
  if(Object.keys(out).length)emit(out)
 }
 try{
  for await(const b of body){
   alive();total+=b.length;check(total<ANSWERED,'provider')
   buffer+=decoder.decode(b,{stream:true})
   const lines=buffer.split('\n');buffer=lines.pop()
   for(const v of lines)line(v.trim())
   if(done)break
  }
  if(!done)line((buffer+decoder.decode()).trim())
 }catch(e){if(!finish||e.why||CODES.includes(e.message))throw e}   // everything had arrived; only the goodbye was rude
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
  const r=await complete(fetcher,key,outgoing(input,can),all)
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
// Who may ask: one address, or 'tailnet' for any computer of the private network. Then only the device key tells them apart.
const TAILNET=/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/
export const from=(peer,address)=>peer==='tailnet'?TAILNET.test(address||''):address===peer
const printOf=key=>createHash('sha256').update(Buffer.from(key,'base64url')).digest('hex')
// Three ways to know the computer: `device` is the fingerprint of its key, registered beforehand; `admit(fingerprint,code)`
// looks it up, and binds it at its first valid request with an activation code; without either the first one that asks owns it.
// `old` answers computers that still run 1.8 (old18.mjs). Without it their requests are 'invalid'.
export function passage({peer,until,provider,now=Date.now,log=()=>{},device='',admit=null,known=()=>true,remember=null,old=null}){
 if(device||admit)check(typeof remember==='function'&&(admit?typeof admit==='function'&&!device:/^[a-f0-9]{64}$/.test(device)))
 let owner='',times=[],used=0
 const busy=new Map()
 const seen=new Set()
 const state=()=>({until,expired:now()>=until,calls:used})
 // `arrived`: when the request began to come in. Pictures on a slow line can take minutes, and that says nothing about the
 // clock of the computer that signed it.
 async function run(address,v,emit,signal,arrived=now(),code=''){
  const ms=now()
  check(from(peer,address)&&ms<until,'expired')
  check(exact(v,['key','nonce','ts','input','signature']))
  const {key,nonce,ts,input,signature}=v
  check(typeof key==='string'&&/^[a-zA-Z0-9_-]{59}$/.test(key)&&typeof nonce==='string'&&ID.test(nonce)&&typeof signature==='string'&&/^[a-zA-Z0-9_-]{86}$/.test(signature))
  const print=printOf(key)
  if(!admit&&(owner&&owner!==print||device&&device!==print)){log({status:'refused',why:'other_computer',who:print.slice(0,8)});check(false,'binding')}
  check(Number.isSafeInteger(ts)&&Math.abs(arrived-ts)<90000,'clock')
  // A request that is wrong is told apart from 'invalid', the word of a service that does not know this shape at all.
  const today=isNative(input),about=input?.mode==='facts';check(today?passable(input):!!old?.valid(input),today?'request':'invalid')
  const pub=createPublicKey({key:Buffer.from(key,'base64url'),type:'spki',format:'der'})
  check(pub.asymmetricKeyType==='ed25519'&&verify(null,packet(v),pub,Buffer.from(signature,'base64url')))
  // Only now, with the signature proven: a code must never be tied to a key its sender does not hold.
  if(admit)check(admit(print,code,ms),'binding')
  check(!seen.has(nonce)&&!seen.has(input.id)&&nonce!==input.id,'duplicate')
  // By the fingerprint, not by `key`: the same key can be written in more than one way.
  if(!today)check(old.ready(print,input),'duplicate')
  check((busy.get(print)||0)<AT_ONCE,'busy')
  if(remember){
   check(remember(nonce,input.id,ms),'duplicate')
  }else{
   times=times.filter(t=>t>ms-60000);check(times.length<300,'rate')   // a job takes many quick steps
   seen.add(nonce);seen.add(input.id);times.push(ms)
  }
  owner=print;used++;busy.set(print,(busy.get(print)||0)+1)
  if(!today)old.taken(print,input)
  // No answer is cut off for taking long; only the end of the lease ends it.
  const limit=AbortSignal.timeout(Math.min(2**31-1,Math.max(1,until-ms)))
  const abort=AbortSignal.any([signal,limit])
  let status='failed',why='',begun=false
  try{
   // What this service can do is answered here and never reaches the vendor.
   const end=about?{finished:true,facts:publicFacts()}:await (today?provider:old.answer)(input,event=>{abort.throwIfAborted();check(now()<until,'expired');begun||=!!(event.text||event.d);emit(event)},abort)
   abort.throwIfAborted()
   check(now()<until,'expired')
   status=about?'facts':end.tool||end.calls?'tool':end.partial?'partial':'reply'
   return {end,model:MODEL,nonce,number:used,until}
  }catch(e){if(signal.aborted){status='stopped';why=signal.reason?.message==='restart'?'restart':begun?'':'no_answer_yet'}else why=String(e?.why||CODES.find(c=>c===e?.message)||'').slice(0,80);throw e}
  finally{
   const left=busy.get(print)-1;if(left)busy.set(print,left);else busy.delete(print)
   log({status,form:today?'native':'old',...(why?{why}:{}),who:print.slice(0,8),model:MODEL,ms:now()-ms,at:ms,until,count:used})
  }
 }
 return {state,run,now,known,refuse:why=>log({status:'refused',why})}
}
// A restart: nothing new is taken, what is nearly written may be finished, the rest is cut off. The workbench asks again by
// itself for a few seconds, so waiting longer than that would turn the next question away.
export function halt(server,grace=4000){
 server.close();server.closeIdleConnections()
 setTimeout(()=>server.closeAllConnections(),grace).unref()
}
// Who somebody is shows only when his whole request is here. Until then a computer that neither brings a code of ours nor
// names the key of one we know may send this much and take this long, and where any computer of the network may knock,
// none holds more lines than LINES.
const KNOCK=65536,PATIENCE=10000,LINES=16
export function serve(tls,peer,pass){
 const lines=new Map(),strange=new Set()
 const server=createServer({...tls,minVersion:'TLSv1.2',maxHeaderSize:4096},async(req,res)=>{
  if(!from(peer,req.socket.remoteAddress)||req.method!=='POST'||req.url!=='/conversation'||req.headers.origin||req.headers['sec-fetch-site']||req.headers['content-type']!=='application/json'){res.writeHead(403);res.end();return}
  const c=new AbortController(),arrived=pass.now?.()??Date.now(),code=String(req.headers['x-studio-activation']||''),ours=print=>pass.known?.(code,print)!==false
  let known=ours(),named=known,slow=false,told=false
  const late=known?null:setTimeout(()=>{slow=true;req.destroy()},PATIENCE)
  res.on('close',()=>c.abort(server.listening?undefined:Error('restart')))
  const send=v=>{if(!res.destroyed)res.write(JSON.stringify(v)+'\n')}
  res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','Connection':'close'})
  try{
   let n=0,parts=[]
   // Read to its end even when it is too big, or a stranger's: whoever is cut off while sending never hears why.
   for await(const chunk of req){if((n+=chunk.length)<=ASKED&&!told)parts.push(chunk);else parts=[]
    // The key is the first thing in a request (desk/link.mjs).
    if(!named&&n>80){named=true;const k=/^\{"key":"([\w-]{59})"/.exec(Buffer.concat(parts).subarray(0,80).toString('latin1'))?.[1];if(k&&ours(printOf(k))){known=true;clearTimeout(late)}}
    if(!known&&n>KNOCK&&!told){told=true;pass.refuse?.('big_without_code');send({error:'binding'})}}
   clearTimeout(late)
   if(told)return
   req.socket.setTimeout(0)   // it has arrived: from here on the old format may be silent while the model thinks
   check(n<=ASKED,'context')
   const q=JSON.parse(Buffer.concat(parts))
   const result=await pass.run(req.socket.remoteAddress,q,send,c.signal,arrived,code)
   send(result)
  }catch(e){
   if(told)return
   if(slow)pass.refuse?.('slow_without_code')
   const code=CODES.includes(e.message)?e.message:'provider'
   send({error:code})
  }finally{clearTimeout(late);res.end()}
 })
 server.on('connection',s=>{
  const who=s.remoteAddress,n=lines.get(who)||0
  if(!from(peer,who)||peer==='tailnet'&&n>=LINES){
   // Once for each address: the wrong one in the start command looks from outside as if nothing were running.
   if(who&&!strange.has(who)&&strange.size<100){strange.add(who);pass.refuse?.(from(peer,who)?'many_lines':'other_address')}
   s.destroy();return
  }
  lines.set(who,n+1);s.once('close',()=>{const left=lines.get(who)-1;if(left)lines.set(who,left);else lines.delete(who)})
 })
 // A slow line may take as long as it needs to send its pictures; one on which nothing moves while it sends is dead.
 server.requestTimeout=0;server.timeout=300000;server.headersTimeout=8000;server.maxConnections=peer==='tailnet'?400:40
 return server
}
