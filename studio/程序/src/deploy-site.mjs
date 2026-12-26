// Serve reviewed bytes, not a filesystem. An unrelated site does not share the owner's 127.0.0.1 origin.
import {randomBytes} from 'node:crypto'
import {createServer,request} from 'node:http'
import {extname} from 'node:path'
import {obstacle} from './deploy-runtime.mjs'
import {digest} from './deploy-source.mjs'

const mime={html:'text/html; charset=utf-8',htm:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',
 jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',avif:'image/avif',ico:'image/x-icon',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',wasm:'application/wasm',webmanifest:'application/manifest+json'}
const kind=name=>mime[extname(name).slice(1).toLowerCase()]
export function webFiles(src,plan){
 const map=new Map()
 for(const [file,data] of src.files)if(file.startsWith(plan.prefix)&&kind(file))map.set(file.slice(plan.prefix.length),data)
 if(!map.has('index.html'))throw obstacle('health','缺少网页入口')
 const html=map.get('index.html').toString('utf8')
 const resources=[...html.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)]
 for(const [tag,value] of resources){
  if(/^<link/i.test(tag)&&!/stylesheet/i.test(tag)||/^(?:data:|#)/i.test(value))continue
  if(/^(?:[a-z]+:|\/\/)/i.test(value)){
   if(/^<(?:script|link)/i.test(tag))throw obstacle('health','页面需要外部脚本或样式，请选择包含全部资源的离线构建目录')
   continue
  }
  let key
  try{key=decodeURIComponent(new URL(value,'http://localhost/').pathname.slice(1))}catch{throw obstacle('health','网页含无效的资源路径')}
  if(!map.has(key))throw obstacle('health','入口引用了不存在的本地资源，请提供完整的网页成品目录')
 }
 return map
}
function probe(port,path,signal){
 return new Promise((resolve,reject)=>{
  const r=request({hostname:'127.0.0.1',port,path,agent:false,headers:{Host:'localhost:'+port},signal,timeout:4000},res=>{
   const parts=[]
   res.on('data',b=>parts.push(b));res.on('error',reject)
   res.on('end',()=>res.statusCode===200?resolve(Buffer.concat(parts)):reject(Error('health')))
  })
  r.on('error',reject);r.on('timeout',()=>r.destroy(Error('timeout')));r.end()
 })
}
export async function startSite(src,plan,signal){
 const map=webFiles(src,plan),prefix='/'+randomBytes(18).toString('base64url')+'/'
 // Adapt common root-relative references to the per-install URL, keeping original files unchanged.
 if(!src.voice)for(const [name,bytes] of map){
  if(!/\.(?:html?|css)$/i.test(name))continue
  const rewritten=bytes.toString('utf8').replace(/(\b(?:src|href|poster)\s*=\s*["']|url\(\s*["']?)\/(?!\/)/gi,(_,start)=>start+prefix)
  map.set(name,Buffer.from(rewritten))
 }
 const trusted=!!src.voice
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
  'Permissions-Policy':'camera=(), geolocation=(), microphone='+(trusted?'(self)':'()'),
  'Content-Security-Policy':(trusted?'':'sandbox allow-scripts; ')+"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}
 let host=''
 const server=createServer({requestTimeout:8000,headersTimeout:5000},(req,res)=>{
  const reject=()=>{res.writeHead(404,headers);res.end()}
  if(req.headers.host!==host||!['GET','HEAD'].includes(req.method)||!req.url.startsWith(prefix))return reject()
  let key
  try{key=decodeURIComponent(req.url.slice(prefix.length).split('?')[0])||'index.html'}catch{return reject()}
  if(!map.has(key))return reject()
  const data=map.get(key)
  res.writeHead(200,{...headers,'Content-Type':kind(key),'Content-Length':data.length,...(!trusted&&req.headers.origin==='null'?{'Access-Control-Allow-Origin':'null'}:{})})
  res.end(req.method==='HEAD'?undefined:data)
 })
 server.maxConnections=24
 const close=()=>{server.close();server.closeAllConnections()}
 try{
  await new Promise((resolve,reject)=>{
   const bad=()=>reject(obstacle('port','未能启动本机临时端口'))
   server.once('error',bad)
   server.listen(0,'127.0.0.1',()=>{server.off('error',bad);server.on('error',close);resolve()})
  })
  const port=server.address().port
  host='localhost:'+port
  const page=await probe(port,prefix,signal)
  if(digest(page)!==digest(map.get('index.html')))throw Error()
  return {url:'http://'+host+prefix,close}
 }catch(e){close();throw e.reason?e:obstacle('health','网页入口未通过本机回读检查')}
}
