// Independent, capability-limited receiver. The manager routes are never installed on this server.
import {randomBytes,randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {Dispatch as D} from './dispatch.mjs'
import {ticketPage} from './employee.mjs'
import {today,ensure,change} from './domain.mjs'
const fieldsHTML=Buffer.from(ticketPage())
const limit=8*1024*1024
async function jsonBody(req){
 let total=0
 const chunks=[]
 for await(const part of req){total+=part.length;ensure(total<limit*1.36+65536,'附件太大，请改为另发文件');chunks.push(part)}
 return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')
}
export function attachment(v){
 if(v==null)return null
 ensure(typeof v.filename==='string'&&typeof v.base64==='string'&&v.base64.length<limit*1.35&&/^[A-Za-z0-9+/]+={0,2}$/.test(v.base64),'附件格式不正确')
 const bytes=Buffer.from(v.base64,'base64')
 ensure(bytes.length&&bytes.length<=limit,'文件过大或为空')
 return {id:'blob_'+randomUUID(),name:v.filename,bytes}
}
export function createReceiver({db,get,engine,origin='',port=0}){
 if(origin)ensure(new URL(origin).protocol==='https:'&&new URL(origin).origin===origin&&port>0,'填写页需要独立的 HTTPS 来源和固定的本机端口')
 ensure(Number.isInteger(port)&&port>=0&&port<65536,'请检查填写页端口')
 db.exec('CREATE TABLE IF NOT EXISTS reply_links (space TEXT NOT NULL,item TEXT NOT NULL,turn INTEGER NOT NULL,token TEXT NOT NULL UNIQUE,PRIMARY KEY(space,item,turn))')
 let instance,available='',failure=''
 const info=()=>({active:!!available,external:!!origin&&!!available,host:origin?new URL(origin).host:'',offlineReason:failure})
 function start(){
  instance=createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store, max-age=0')
   res.setHeader('Referrer-Policy','no-referrer')
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Cross-Origin-Resource-Policy','same-origin')
   res.setHeader('X-Frame-Options','DENY')
   res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
   const write=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))}
   const fail=()=>write(410,{error:'填写页已经交回、过期或撤回，请联系派活人。'})
   try{
    const local='http://127.0.0.1:'+instance.address().port
    const allowed=[local,...(origin?[origin]:[])]
    if(req.socket.remoteAddress!=='127.0.0.1'||!allowed.some(x=>new URL(x).host===req.headers.host))return fail()
    if(req.url==='/'&&req.method==='GET'){
     res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fieldsHTML);return
    }
    if(req.method!=='POST'||!['/card','/submit'].includes(req.url))return write(404,{error:'这里只接收工作回单。'})
    if(!allowed.includes(req.headers.origin)||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'||!(req.headers['content-type']||'').startsWith('application/json'))return fail()
    const token=req.headers['x-receipt']
    if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return fail()
    const row=db.prepare('SELECT space,item,turn FROM reply_links WHERE token=?').get(token)
    if(!row)return fail()
    const on=today()
    let s=get(row.space),x=D.state(s).work.find(a=>a.id===row.item)
    if(!D.canReceive(x,on)||x.round!==row.turn)return fail()
    if(req.url==='/card')return write(200,D.exposed(x))
    const data=await jsonBody(req)
    if(engine.lock.has(row.space))return write(409,{error:'工作站正在处理其他请求，稍后重新提交即可。'})
    // Read current state AFTER the upload. Only one result is allowed for this round.
    s=get(row.space);x=D.state(s).work.find(a=>a.id===row.item)
    const receivedOn=today()
    if(!D.canReceive(x,receivedOn)||x.round!==row.turn)return fail()
    if(data.format!=='studio.reply/2'||data.code!==D.code(x))return fail()
    const reply=D.response(x.kind,data),file=attachment(data.attachment)
    const command={type:'d-reply',id:x.id,code:D.code(x),...reply,...(file?{file:file.id,filename:file.name}:{})}
    const next=change(s,command,receivedOn,'i'+randomUUID(),'填写页提交')
    db.exec('BEGIN IMMEDIATE')
    try{
     if(file)db.prepare('INSERT INTO files VALUES (?,?,?)').run(file.id,row.space,file.bytes)
     const changed=db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=? AND rev=?').run(next.rev,JSON.stringify(next),row.space,s.rev)
     ensure(changed.changes===1,'状态已变，请核对任务后重试')
     db.prepare('DELETE FROM reply_links WHERE space=? AND item=?').run(row.space,x.id)
     db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    write(200,{received:true})
   }catch(e){write(400,{error:/^[\u4e00-\u9fff]/.test(e.message)?e.message:'没有收到完整回单，请检查内容后重试。'})}
  })
  instance.requestTimeout=60000
  instance.on('error',()=>{failure='填写端口暂不可用，可下载独立页或直接粘贴文字回复';available=''})
  instance.listen(port,'127.0.0.1',()=>{available=origin||'http://127.0.0.1:'+instance.address().port})
 }
 function link(scope,id){
  ensure(available,'填写页尚未就绪，可下载独立页')
  const x=D.lookup(get(scope),id)
  ensure(D.canReceive(x,today()),'当前回单已不可填写')
  db.prepare('DELETE FROM reply_links WHERE space=? AND item=? AND turn<>?').run(scope,x.id,x.round)
  db.prepare('INSERT OR IGNORE INTO reply_links VALUES(?,?,?,?)').run(scope,x.id,x.round,randomBytes(32).toString('base64url'))
  const key=db.prepare('SELECT token FROM reply_links WHERE space=? AND item=? AND turn=?').get(scope,x.id,x.round).token
  return {url:available+'/#'+key,external:!!origin}
 }
 function close(){
  available=''
  if(instance){instance.close();instance.closeAllConnections()}
 }
 return {start,close,info,link}
}
