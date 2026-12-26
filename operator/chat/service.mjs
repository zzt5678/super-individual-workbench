// Device-bound streaming relay. Only dialogue explicitly sent from the local app is accepted.
import {validCall} from '../../studio/程序/src/desk/agent-wire.mjs'
import {createPublicKey,verify,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:https'
import {join} from 'node:path'
import {MODEL,ID,exact,packet,providerInput,accepted,validInput} from '../../studio/程序/src/desk/protocol.mjs'
function check(value,code='invalid'){if(!value)throw Error(code)}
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
   text+=chunk.content;check(text.length<=12000,'size')
   emit({text:chunk.content})
  }
  for(const tool of chunk.tool_calls||[]){
   check((tool.index??0)===0&&(!tool.type||tool.type==='function'),'tool')
   name+=tool.function?.name||''
   args+=tool.function?.arguments||''
   check(args.length<(allow===accepted?4096:24000)&&name.length<80,'tool')
  }
 }
 for await(const b of body){
  total+=b.length;check(total<512000,'size')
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
export async function stream(key,input,emit,signal,fetcher=fetch){
 const r=await fetcher('https://api.deepseek.com/chat/completions',{method:'POST',redirect:'error',signal,
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(providerInput(input))})
 if(!r.ok){await r.body?.cancel();throw Error(r.status===429?'rate':'provider')}
 return parseStream(r.body,emit,input.mode==='agent'?(name,args)=>input.agent.active.includes(name)&&validCall(name,args):accepted)
}
export function passage({peer,until,provider,now=Date.now,log=()=>{},device='',remember=null}){
 if(device)check(/^[a-f0-9]{64}$/.test(device)&&typeof remember==='function')
 let owner='',busy=false,times=[],used=0
 const seen=new Set(),tests=new Set()
 const state=()=>({until,expired:now()>=until,calls:used})
 async function run(address,v,emit,signal){
  const ms=now()
  check(address===peer&&ms<until,'expired')
  check(exact(v,['key','nonce','ts','input','signature']))
  const {key,nonce,ts,input,signature}=v
  check(typeof key==='string'&&/^[a-zA-Z0-9_-]{59}$/.test(key)&&typeof nonce==='string'&&ID.test(nonce)&&typeof signature==='string'&&/^[a-zA-Z0-9_-]{86}$/.test(signature))
  check(!owner||owner===key,'binding')
  if(device)check(createHash('sha256').update(Buffer.from(key,'base64url')).digest('hex')===device,'binding')
  check(Number.isSafeInteger(ts)&&Math.abs(ms-ts)<90000,'clock')
  check(validInput(input))
  const pub=createPublicKey({key:Buffer.from(key,'base64url'),type:'spki',format:'der'})
  check(pub.asymmetricKeyType==='ed25519'&&verify(null,packet(v),pub,Buffer.from(signature,'base64url')))
  check(!seen.has(nonce)&&!seen.has(input.id)&&nonce!==input.id,'duplicate')
  check(!input.trial||(!tests.has(input.trial)&&(input.trial===1||tests.has(1))),'duplicate')
  check(!busy,'busy')
  if(device){
   check(remember(nonce,input.id,ms),'duplicate')
  }else{
   times=times.filter(t=>t>ms-60000);check(times.length<6,'rate')
   seen.add(nonce);seen.add(input.id);times.push(ms)
  }
  owner=key;used++;busy=true
  if(input.trial)tests.add(input.trial)
  const limit=AbortSignal.timeout(Math.min(80000,Math.max(1,until-ms)))
  const abort=AbortSignal.any([signal,limit])
  let status='failed'
  try{
   const end=await provider(input,event=>{abort.throwIfAborted();check(now()<until,'expired');emit(event)},abort)
   abort.throwIfAborted()
   check(now()<until,'expired')
   status=end.tool?'tool':end.partial?'partial':'reply'
   return {end,model:MODEL,nonce,number:used,until}
  }finally{
   busy=false
   log({status,acceptance:input.trial,model:MODEL,ms:now()-ms,at:ms,until,count:used})
  }
 }
 return {state,run}
}
export function serve(tls,peer,pass){
 const server=createServer({...tls,minVersion:'TLSv1.2',maxHeaderSize:4096},async(req,res)=>{
  if(req.socket.remoteAddress!==peer||req.method!=='POST'||req.url!=='/conversation'||req.headers.origin||req.headers['sec-fetch-site']||req.headers['content-type']!=='application/json'){res.writeHead(403);res.end();return}
  const c=new AbortController()
  res.on('close',()=>c.abort())
  const send=v=>{if(!res.destroyed)res.write(JSON.stringify(v)+'\n')}
  res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','Connection':'close'})
  try{
   let n=0,parts=[]
   for await(const chunk of req){n+=chunk.length;check(n<=196608);parts.push(chunk)}
   const q=JSON.parse(Buffer.concat(parts))
   const result=await pass.run(peer,q,send,c.signal)
   send(result)
  }catch(e){
   const code=['invalid','busy','rate','expired','clock','binding','duplicate','tool','truncated'].includes(e.message)?e.message:'provider'
   send({error:code})
  }finally{res.end()}
 })
 server.on('connection',s=>{if(s.remoteAddress!==peer)s.destroy()})
 server.requestTimeout=12000;server.headersTimeout=8000;server.maxConnections=10
 return server
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [addr,peer,port,expires]=process.argv.slice(2)
 const privateIP=t=>/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(t)
 const until=+expires
 check(privateIP(addr)&&privateIP(peer)&&addr!==peer&&+port>1024&&+port<65536&&until>Date.now()&&until<=Date.now()+86400000)
 const secret=readFileSync(join(process.env.CREDENTIALS_DIRECTORY,'deepseek'),'utf8').trim()
 check(secret&&!/\s/.test(secret))
 const cert=n=>readFileSync(join(process.env.RUNTIME_DIRECTORY,n))
 const pass=passage({peer,until,provider:(i,emit,signal)=>stream(secret,i,emit,signal),log:v=>console.log(JSON.stringify(v))})
 const srv=serve({key:cert('tls-key'),cert:cert('tls-cert')},peer,pass)
 const stop=()=>{srv.close();srv.closeAllConnections()}
 setTimeout(stop,until-Date.now()).unref()
 process.once('SIGTERM',stop)
 srv.listen(+port,addr)
}
