// macOS: a conventional Node HTTP entry runs in its own process. It gets no
// external network, login environment, or direct TCP listener. Only the owner
// proxy binds to loopback. A fresh hostname keeps the owner's cookies separate.
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {createServer,request} from 'node:http'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {existsSync,lstatSync,mkdirSync,mkdtempSync,realpathSync,rmdirSync,unlinkSync} from 'node:fs'
import {fail} from './http.mjs'
const policy="(version 1)\n(deny default)\n(import \"dyld-support.sb\")\n(allow file-test-existence)\n(allow file-map-executable (literal (param \"NODE\")) (subpath \"/usr/lib\") (subpath \"/System/Library\"))\n(allow process-exec (literal (param \"NODE\")))\n(allow sysctl-read)\n(allow file-read-metadata)\n(allow file-read* (literal (param \"NODE\")) (subpath \"/usr/lib\") (subpath \"/System/Library\") (literal \"/dev/null\") (literal \"/dev/urandom\") (literal \"/dev/random\") (subpath (param \"CODE\")) (subpath (param \"DATA\")))\n(allow file-read* file-write* (subpath (param \"RUN\")))\n(allow file-write* (subpath (param \"DATA\")) (literal \"/dev/null\"))\n(allow network-bind network-inbound (local unix-socket (literal (param \"SOCKET\"))))"
const shim="import {Server} from 'node:net';const listen=Server.prototype.listen;Server.prototype.listen=function(...args){const cb=args.at(-1);return listen.call(this,process.env.STUDIO_SOCKET,...(typeof cb==='function'?[cb]:[]))}"
const failure=msg=>fail(409,msg)
const localHeaders={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; worker-src 'none'; object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
 'Permissions-Policy':'camera=(), geolocation=(), microphone=()'}
const pick=(headers,keys)=>Object.fromEntries(keys.filter(k=>headers[k]!==undefined).map(k=>[k,headers[k]]))
function bridge(socketPath,name){
 let origin=''
 const server=createServer({headersTimeout:6000,requestTimeout:30000},(req,res)=>{
  const bad=code=>{if(!res.headersSent)res.writeHead(code,localHeaders);res.end()}
  if(!origin||req.headers.host!==origin||!req.url.startsWith('/')||req.url.startsWith('//')||
   req.headers.origin&&req.headers.origin!=='http://'+origin||
   req.headers['sec-fetch-site']==='cross-site'&&req.method!=='GET')return bad(403)
  const headers=pick(req.headers,['accept','content-type','if-none-match','if-modified-since','accept-language','content-length','cookie','range','user-agent'])
  const upstream=request({socketPath,path:req.url,method:req.method,headers:{...headers,host:origin},timeout:30000,agent:false},r=>{
   const out=pick(r.headers,['content-type','content-disposition','content-length','content-range','content-encoding','etag','last-modified','cache-control'])
   if(r.headers.location){
    let dest
    try{dest=new URL(r.headers.location,'http://'+origin+req.url)}catch{return bad(502)}
    if(dest.origin!=='http://'+origin)return bad(403)
    out.location=dest.pathname+dest.search+dest.hash
   }
   const cookies=r.headers['set-cookie']?.filter(c=>!/(?:^|;)\s*domain\s*=/i.test(c))
   if(cookies?.length)out['set-cookie']=cookies
   res.writeHead(r.statusCode,{...out,...localHeaders});r.on('error',()=>res.destroy());r.pipe(res)
  })
  upstream.on('error',()=>bad(502));upstream.on('timeout',()=>upstream.destroy())
  res.on('close',()=>upstream.destroy());req.on('error',()=>upstream.destroy());req.pipe(upstream)
 })
 return {server,listen:async()=>{
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  origin=name+'.localhost:'+server.address().port
  return 'http://'+origin+'/'
 }}
}
function health(server,url,signal){
 return new Promise((ok,no)=>{
  const req=request({agent:false,hostname:'127.0.0.1',port:server.address().port,path:'/',headers:{Host:new URL(url).host},timeout:4000,signal},r=>{
   let bytes=0
   r.on('error',no)
   r.on('data',b=>{bytes+=b.length})
   r.on('end',()=>ok(r.statusCode>=200&&r.statusCode<300&&bytes>0?r.statusCode:0))
  })
  req.on('error',no);req.on('timeout',()=>req.destroy());req.end()
 })
}
export async function startNodeWeb(root,plan,signal){
 const code=join(root,'project'),data=join(root,'data'),entry=join(code,plan.entry)
 const bin=realpathSync.native(process.execPath)
 if(process.platform!=='darwin'||!existsSync('/usr/bin/sandbox-exec'))throw failure('当前系统无法启动隔离的 Node 网页应用')
 if(!existsSync(data))mkdirSync(data,{mode:0o700})
 if(!lstatSync(data).isDirectory()||realpathSync.native(data)!==data||realpathSync.native(code)!==code||
    !entry.startsWith(code+'/')||!lstatSync(entry).isFile()||realpathSync.native(entry)!==entry)throw failure('应用入口或数据目录已改变，请重新检查')
 const run=mkdtempSync('/private/tmp/studio-web-'),socket=join(run,'app.sock')
 const params=Object.entries({NODE:bin,CODE:code,DATA:data,RUN:run,SOCKET:socket}).flatMap(([k,v])=>['-D',k+'='+v])
 const args=[...params,'-p',policy,bin,'--permission','--disable-sigusr1','--max-old-space-size=512','--allow-fs-read='+code,'--allow-fs-read='+data,'--allow-fs-write='+data,
  '--allow-fs-read='+run,'--allow-fs-write='+run,'--import','data:text/javascript,'+encodeURIComponent(shim),entry]
 const env={HOME:data,TMPDIR:run,DATA_DIR:data,STUDIO_SOCKET:socket,LANG:'en_US.UTF-8',HOST:'127.0.0.1',PORT:'0',NODE_ENV:'production'}
 const {server,listen}=bridge(socket,randomBytes(16).toString('hex'))
 let app,dead=false,closing=false
 const clean=()=>{try{unlinkSync(socket)}catch{}try{rmdirSync(run)}catch{}}
 function close(){
  if(closing)return
  closing=true;server.close();server.closeAllConnections()
  if(app&&!dead){
   app.kill('SIGTERM')
   setTimeout(()=>{if(!dead)app.kill('SIGKILL')},3000).unref()
  }else clean()
 }
 try{
  signal.throwIfAborted()
  app=spawn('/usr/bin/sandbox-exec',args,{cwd:code,env,stdio:'ignore'})
  const ended=()=>{dead=true;close();clean()}
  app.once('error',ended);app.once('exit',ended);server.on('error',close)
  const url=await listen()
  for(let i=0;i<150&&!dead;i++){
   await wait(150,undefined,{signal})
   if(dead)break
   if(!existsSync(socket))continue
   const status=await health(server,url,signal)
   if(status)return {url,close,get active(){return !dead&&!closing}}
   if(status===0)throw failure('Node 服务已响应，但首页没有返回可用内容。请核对服务入口和所需配置')
  }
  throw failure(dead?'Node 应用启动后退出，请核对入口、依赖和环境配置':'未检测到 HTTP 服务，请确认程序使用 Node 的 listen 启动')
 }catch(e){
  close()
  signal.throwIfAborted()
  if(e.status)throw e
  throw failure('未能在本机启动 Node 网页服务，已保留安装目录')
 }
}
