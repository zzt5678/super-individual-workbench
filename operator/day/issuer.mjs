// Temporary private deployment issuer. No shell, free-form model requests or access to the regular ledger.
import {createServer} from 'node:https'
import {createHash,createPublicKey,verify} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {DAY,acceptRoute,exact,model,payload,project,prompt,rootURL,validFacts} from '../../studio/程序/src/projects/yichen/recipe.mjs'
const check=(ok,code='invalid')=>{if(!ok)throw Error(code)}
const hash=data=>createHash('sha256').update(data).digest('hex')
async function bounded(stream,max){
 const parts=[];let count=0
 for await(const part of stream){count+=part.length;check(count<=max,'size');parts.push(part)}
 return Buffer.concat(parts)
}
export async function deepseek(key,facts,signal,fetcher=fetch){
 const r=await fetcher('https://api.deepseek.com/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify(prompt(facts)),redirect:'error',signal})
 if(!r.ok){await r.body?.cancel();throw Error('model')}
 const choice=JSON.parse(await bounded(r.body,65536)).choices?.[0]
 check(choice?.finish_reason==='stop'&&typeof choice.message?.content==='string','model')
 const answer=JSON.parse(choice.message.content)
 check(acceptRoute(facts,answer),'model')
 return answer.route
}
export function dayPass({peer,provider,now=Date.now}){
 const issued=now(),openUntil=issued+2*3600000
 let until=0,owner='',calls=0,busy=false,seen=new Map(),recent=[],revoked=false
 const end=()=>until||openUntil
 const publicStatus=()=>({activated:!!owner,until,expired:revoked||now()>=end(),calls})
 async function act(ip,q){
  const ms=now()
  check(ip===peer&&ms>=issued-1000&&!publicStatus().expired,'closed')
  check(exact(q,['device','nonce','stamp','facts','signature']))
  const {device,nonce,stamp,facts,signature}=q
  check(typeof device==='string'&&/^[A-Za-z0-9_-]{59}$/.test(device))
  check(typeof nonce==='string'&&/^[a-f0-9]{32}$/.test(nonce))
  check(typeof signature==='string'&&/^[A-Za-z0-9_-]{86}$/.test(signature))
  check(Number.isSafeInteger(stamp)&&Math.abs(stamp-ms)<90000,'clock')
  check(validFacts(facts))
  check(!owner||owner===device,'device')
  const pub=createPublicKey({key:Buffer.from(device,'base64url'),format:'der',type:'spki'})
  check(pub.asymmetricKeyType==='ed25519'&&verify(null,payload(q),pub,Buffer.from(signature,'base64url')))
  for(const [key,at] of seen)if(ms-at>180000)seen.delete(key)
  check(!seen.has(nonce),'replay')
  check(!busy,'busy')
  recent=recent.filter(at=>ms-at<60000)
  check(recent.length<6,'rate')
  if(!owner){check(facts.proof==='none'&&facts.failed==='none');owner=device;until=ms+DAY}
  busy=true;seen.set(nonce,ms);recent.push(ms);calls++
  try{
   const route=await provider(facts,AbortSignal.timeout(Math.max(1,Math.min(32000,until-ms))))
   check(!publicStatus().expired,'closed')
   check(acceptRoute(facts,{route}),'model')
   return {route,nonce,model,until,number:calls}
  }finally{busy=false}
 }
 return {act,publicStatus,revoke(){revoked=true}}
}
// The fallback can serve only the three exact pinned, read-only project files to the one test Mac.
export async function fetchModule(name,fetcher=fetch){
 check(Object.hasOwn(project.files,name))
 const r=await fetcher(rootURL+name,{redirect:'error',signal:AbortSignal.timeout(18000)})
 check(r.ok,'source')
 const file=await bounded(r.body,65536)
 check(hash(file)===project.files[name],'integrity')
 return file
}
export function issuer({tls,peer,pass}){
 let inFlight=0
 const server=createServer({...tls,minVersion:'TLSv1.2',maxHeaderSize:4096},async(req,res)=>{
  const answer=(status,v)=>{
   if(!res.destroyed&&!res.headersSent){
    res.writeHead(status,{'Content-Type':Buffer.isBuffer(v)?'application/octet-stream':'application/json','Cache-Control':'no-store','Connection':'close'})
    res.end(Buffer.isBuffer(v)?v:JSON.stringify(v))
   }
  }
  if(req.socket.remoteAddress!==peer||req.headers.origin||req.headers['sec-fetch-site']||inFlight>=5)return answer(403,{error:'denied'})
  inFlight++
  try{
   const source=req.url.match(/^\/module\/([a-z_]+\.py)$/)
   if(req.method==='GET'&&source&&Object.hasOwn(project.files,source[1])){
    const status=pass.publicStatus()
    if(!status.activated||status.expired)return answer(403,{error:'closed'})
    return answer(200,await fetchModule(source[1]))
   }
   if(req.method!=='POST'||req.url!=='/plan'||req.headers['content-type']!=='application/json')return answer(404,{error:'route'})
   const job=JSON.parse(await bounded(req,2048))
   answer(200,await pass.act(peer,job))
  }catch(e){
   const code=['device','clock','closed','busy','replay','rate','invalid','source','integrity'].includes(e.message)?e.message:'model'
   answer(code==='model'?502:403,{error:code,...pass.publicStatus()})
  }finally{inFlight--}
 })
 server.on('connection',sock=>{if(sock.remoteAddress!==peer)sock.destroy()})
 server.headersTimeout=5000;server.requestTimeout=8000;server.maxConnections=10
 return server
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [addr,peer,port]=process.argv.slice(2)
 const allowed=v=>/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(v)
 check(allowed(addr)&&allowed(peer)&&addr!==peer&&Number(port)>1024&&Number(port)<65536)
 const credential=name=>readFileSync(join(process.env.CREDENTIALS_DIRECTORY,name))
 const key=credential('deepseek').toString().trim()
 check(key&&!/\s/.test(key))
 const stamp=(stage,route)=>console.log(JSON.stringify({stage,route,model,at:Date.now(),...pass.publicStatus()}))
 const pass=dayPass({peer,provider:async(facts,signal)=>{
  try{const route=await deepseek(key,facts,signal);stamp('completed',route);return route}
  catch(e){stamp('failed','none');throw Error('model')}
 }})
 const cert=name=>readFileSync(join(process.env.RUNTIME_DIRECTORY,name))
 const server=issuer({pass,peer,tls:{key:cert('tls-key'),cert:cert('tls-cert')}})
 const stop=()=>{pass.revoke();server.close();server.closeAllConnections()}
 const timer=setInterval(()=>{if(pass.publicStatus().expired)stop()},10000)
 timer.unref()
 process.on('SIGTERM',stop)
 server.listen(+port,addr)
}
