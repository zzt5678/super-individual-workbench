// Independent, capability-limited receiver. The manager routes are never installed on this server.
// Reachable from this computer by default; from the same network when the owner turns that on;
// from the internet only behind a reverse proxy with its own HTTPS origin (see docs/deploy.md).
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {Dispatch as D} from './dispatch.mjs'
import {ticketPage} from './employee.mjs'
import {today,ensure,change} from './domain.mjs'
import {privateAddress,loopback} from './http.mjs'
import {UPLOAD,uploadProblem,signatureOk,sniffImage} from './attachments.mjs'
import {sha256Source} from './pwa.mjs'
export {signatureOk}
const fieldsPage=ticketPage(),fieldsHTML=Buffer.from(fieldsPage)
const hash=v=>createHash('sha256').update(v).digest('hex')
const R=UPLOAD.reply
// Whole request: every file and preview as base64 (4/3) plus the text answers.
const bodyLimit=Math.ceil((R.total+R.count*R.thumb)*1.37)+256*1024
async function jsonBody(req){
 let total=0
 const chunks=[]
 for await(const part of req){total+=part.length;ensure(total<bodyLimit,'附件一共超过 '+Math.round(R.total/1048576)+' MB，请少选几个，或改为另发文件');chunks.push(part)}
 return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')
}
const b64=v=>typeof v==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(v)
export function attachment(v){
 if(v==null)return null
 ensure(typeof v.filename==='string'&&b64(v.base64)&&v.base64.length<R.each*1.35,'附件格式不正确')
 const bytes=Buffer.from(v.base64,'base64')
 const problem=uploadProblem(v.filename,bytes,R.each)
 ensure(!problem,problem==='空文件'?'文件过大或为空':problem)
 let thumb=null
 if(v.thumb!=null){
  // The small preview picture made on the phone: JPEG only, a few dozen KB.
  ensure(b64(v.thumb)&&v.thumb.length<R.thumb*1.35,'预览图格式不正确')
  const t=Buffer.from(v.thumb,'base64')
  ensure(t.length&&t.length<=R.thumb&&sniffImage(t)==='image/jpeg','预览图格式不正确')
  thumb={id:'blob_'+randomUUID(),bytes:t}
 }
 return {id:'blob_'+randomUUID(),name:v.filename,bytes,thumb}
}
// Several attachments (attachments:[…]) or the older single one (attachment:{…}). Limits in UPLOAD.reply.
export function attachments(data){
 const list=Array.isArray(data?.attachments)?data.attachments:data?.attachment?[data.attachment]:[]
 ensure(list.length<=R.count,'一次最多交回 '+R.count+' 个附件')
 const out=list.map(attachment)
 ensure(out.reduce((n,f)=>n+f.bytes.length,0)<=R.total,'附件一共超过 '+Math.round(R.total/1048576)+' MB，请少选几个，或改为另发文件')
 return out
}
export const tables=[{name:'reply_tokens',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS reply_tokens(hash TEXT PRIMARY KEY,space TEXT NOT NULL,item TEXT NOT NULL,turn INTEGER NOT NULL,created INTEGER NOT NULL)'}]
// SRV-12: only the page's own script runs (hash source), never an injected one.
const CSP="default-src 'none'; script-src "+sha256Source(fieldsPage.slice(fieldsPage.lastIndexOf('<script>')+8,fieldsPage.lastIndexOf('</script>')))+"; style-src 'unsafe-inline'; connect-src 'self'; img-src blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
// The firm's own name, mark and colour for the top of the staff page (VIS-10). Never the roster or other work.
export function firmCard(brand){
 const b=brand&&typeof brand==='object'?brand:{}
 return {name:typeof b.name==='string'?b.name.slice(0,40):'',logo:typeof b.logo==='string'&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(b.logo)?b.logo:'',accent:/^#[0-9a-f]{6}$/i.test(b.accent||'')?b.accent:''}
}
// Who a failed guess is counted against. Behind the same-machine reverse proxy (docs/deploy.md) every
// request comes from 127.0.0.1, so the socket address would put all staff in one bucket that anyone
// could fill: use the address the proxy adds last in X-Forwarded-For, and do not count loopback
// requests that carry none (a link credential is 256 bits; counting is only a brake, not the lock).
// Pure; null means "not counted".
export function throttleKey(ip,forwarded,{origin=''}={}){
 if(!loopback(ip))return String(ip||'')||null
 if(!origin)return null
 const last=String(forwarded||'').split(',').map(v=>v.trim()).filter(Boolean).at(-1)||''
 return /^[0-9a-fA-F.:]{2,45}$/.test(last)?'fwd:'+last.toLowerCase():null
}
export function createReceiver({store,engine,origin='',port=0,log}){
 if(origin)ensure(new URL(origin).protocol==='https:'&&new URL(origin).origin===origin&&port>0,'填写页需要独立的 HTTPS 来源和固定的本机端口')
 ensure(Number.isInteger(port)&&port>=0&&port<65536,'请检查填写页端口')
 const db=store.db,get=store.get
 for(const t of tables)store.table(t)
 // Earlier releases kept the raw link tokens. Convert them to hashes once, so links already sent keep working.
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reply_links'").get()){
  store.tx(()=>{
   for(const r of db.prepare('SELECT space,item,turn,token FROM reply_links').all())db.prepare('INSERT OR IGNORE INTO reply_tokens VALUES(?,?,?,?,?)').run(hash(r.token),r.space,r.item,r.turn,Date.now())
   db.exec('DROP TABLE reply_links')
  })
 }
 let instance,available='',failure='',lan=null,boundPort=port
 const misses=new Map()
 const info=()=>({active:!!available,external:!!origin&&!!available,lan:!!lan&&!origin&&!!available,host:origin?new URL(origin).host:'',offlineReason:failure})
 const allowedHosts=()=>{
  const p=instance?.address()?.port
  return [...(p?['127.0.0.1:'+p,...(lan?lan():[]).map(a=>a+':'+p)]:[]),...(origin?[new URL(origin).host]:[])]
 }
 function throttled(ip){
  const now=Date.now(),m=misses.get(ip)
  if(m&&now-m.since>6e5){misses.delete(ip);return false}
  return !!m&&m.n>=30
 }
 const miss=ip=>{const m=misses.get(ip)||{n:0,since:Date.now()};m.n++;misses.set(ip,m);if(misses.size>5000)misses.clear()}
 function handler(req,res){
  res.setHeader('Cache-Control','no-store, max-age=0')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Content-Security-Policy',CSP)
  const write=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))}
  const ip=req.socket.remoteAddress,guessKey=throttleKey(ip,req.headers['x-forwarded-for'],{origin})
  // Only a well-formed credential that matches nothing counts as a guess. A wrong address, an old page
  // or a link that was already used or withdrawn is refused without counting.
  const fail=(guess=false)=>{if(guess&&guessKey)miss(guessKey);write(410,{error:'填写页已经交回、过期或撤回，请联系派活人。'})}
  return (async()=>{
   try{
    const peerOk=loopback(ip)||!!lan&&privateAddress(ip)
    const hosts=allowedHosts()
    if(!peerOk||!hosts.includes(req.headers.host))return fail()
    const self=origin&&req.headers.host===new URL(origin).host?origin:'http://'+req.headers.host
    if(req.url==='/'&&req.method==='GET'){
     res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fieldsHTML);return
    }
    if(req.method!=='POST'||!['/card','/submit'].includes(req.url))return write(404,{error:'这里只接收工作回单。'})
    if(guessKey&&throttled(guessKey))return write(429,{error:'尝试次数太多，请十分钟后再试。'})
    if(req.headers.origin!==self||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'||!(req.headers['content-type']||'').startsWith('application/json'))return fail()
    const token=req.headers['x-receipt']
    if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return fail()
    const row=db.prepare('SELECT space,item,turn FROM reply_tokens WHERE hash=?').get(hash(token))
    if(!row)return fail(true)
    const on=today()
    let s=get(row.space),x=D.state(s).work.find(a=>a.id===row.item)
    if(!D.canReceive(x,on)||x.round!==row.turn)return fail()
    if(req.url==='/card')return write(200,{...D.exposed(x),firm:firmCard(store.setting('brand'))})
    const data=await jsonBody(req)
    if(engine.lock.has(row.space))return write(409,{error:'工作站正在处理其他请求，稍后重新提交即可。'})
    // Read current state AFTER the upload. Only one result is allowed for this round.
    s=get(row.space);x=D.state(s).work.find(a=>a.id===row.item)
    const receivedOn=today()
    if(!D.canReceive(x,receivedOn)||x.round!==row.turn)return fail()
    if(data.format!=='studio.reply/2'||data.code!==D.code(x))return fail()
    const reply=D.response(x.kind,data),files=attachments(data)
    const command={type:'d-reply',id:x.id,code:D.code(x),...reply,...(files.length?{files:files.map(f=>({id:f.id,name:f.name,...(f.thumb?{thumb:f.thumb.id}:{})}))}:{})}
    const next=change(s,command,receivedOn,'i'+randomUUID(),'填写页提交')
    const who=s.people.find(p=>p.id===x.owner)?.name||x.owner
    store.commit(row.space,s,next,{actor:'staff:'+String(who).slice(0,60),via:'receipt',command,conflict:'状态已变，请核对任务后重试',extra:db=>{
     const put=db.prepare('INSERT INTO files(id,space,bytes,created,sha,size) VALUES (?,?,?,?,?,?)')
     for(const f of files)for(const b of [f,f.thumb].filter(Boolean))put.run(b.id,row.space,b.bytes,Date.now(),hash(b.bytes),b.bytes.length)
     db.prepare('DELETE FROM reply_tokens WHERE space=? AND item=?').run(row.space,x.id)
    }})
    write(200,{received:true})
   }catch(e){
    if(/^[\u4e00-\u9fff]/.test(e.message))return write(400,{error:e.message})
    const ref=log?.error('receipt',e)||''
    write(e instanceof SyntaxError?400:500,{error:e instanceof SyntaxError?'没有收到完整回单，请检查内容后重试。':'填写端出了点问题，已记下'+(ref?'（编号 '+ref+'）':'')+'。请稍后再交，或直接把内容发给派活人。'})
   }
  })()
 }
 function listen(host){
  return new Promise(done=>{
   instance=createServer(handler)
   instance.requestTimeout=60000
   instance.on('error',()=>{failure='填写端口暂不可用，可下载独立页或直接粘贴文字回复';available='';done()})
   instance.listen(boundPort,host,()=>{
    boundPort=port||instance.address().port
    failure=''
    available=origin||'http://127.0.0.1:'+instance.address().port
    done()
   })
  })
 }
 function start(){return listen(lan?'0.0.0.0':'127.0.0.1')}
 // Same network on/off. `addresses` returns this computer's current private IPv4 addresses.
 async function setLan(addresses){
  lan=typeof addresses==='function'?addresses:null
  if(instance){const old=instance;available='';await new Promise(r=>{old.close(()=>r());old.closeAllConnections()})}
  await start()
 }
 function link(scope,id){
  ensure(available,'填写页尚未就绪，可下载独立页')
  const x=D.lookup(get(scope),id)
  ensure(D.canReceive(x,today()),'当前回单已不可填写')
  // Each request gets its own token; earlier tokens for this round stay valid until the reply arrives.
  const token=randomBytes(32).toString('base64url')
  db.prepare('DELETE FROM reply_tokens WHERE space=? AND item=? AND turn<>?').run(scope,x.id,x.round)
  db.prepare('INSERT INTO reply_tokens VALUES(?,?,?,?,?)').run(hash(token),scope,x.id,x.round,Date.now())
  const near=!origin&&lan?lan()[0]:''
  return {url:(near?'http://'+near+':'+instance.address().port:available)+'/#'+token,external:!!origin,lan:!!near}
 }
 function close(){
  available=''
  if(instance){instance.close();instance.closeAllConnections()}
 }
 const revokeAll=db=>db.exec('DELETE FROM reply_tokens')
 return {start,close,info,link,setLan,revokeAll}
}
