// Small HTTP helpers shared by the owner server and its ops routes. No framework, no dependencies.
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {createWriteStream} from 'node:fs'
import {ensure} from './domain.mjs'
// A business error whose text is safe to show to the owner. Status defaults to 400.
export function fail(status,text,extra){const e=Error(text);e.status=status;if(extra)e.extra=extra;return e}
export async function readBody(req,limit=2000000){
 const bufs=[];let total=0
 for await(const b of req){total+=b.length;if(total>limit)throw fail(413,'内容超过限制');bufs.push(b)}
 return Buffer.concat(bufs)
}
export async function readJSON(req,limit){
 const text=(await readBody(req,limit)).toString('utf8')
 try{return JSON.parse(text||'null')}catch{throw fail(400,'请求内容格式不对')}
}
// Stream a request body to a new file (never buffers the whole upload).
export function saveBody(req,path,limit){
 return new Promise((ok,bad)=>{
  let total=0
  const out=createWriteStream(path,{flags:'wx',mode:0o600})
  req.on('data',b=>{total+=b.length;if(total>limit){req.destroy();out.destroy();bad(fail(413,'内容超过限制'))}})
  req.on('error',bad);out.on('error',bad)
  out.on('finish',()=>ok(total))
  req.pipe(out)
 })
}
export function cookies(req){
 const out={}
 for(const part of (req.headers.cookie||'').split(';')){const i=part.indexOf('=');if(i>0)out[part.slice(0,i).trim()]=part.slice(i+1).trim()}
 return out
}
export function cookie(name,value,{maxAge=null}={}){
 return name+'='+value+'; Path=/; HttpOnly; SameSite=Strict'+(maxAge===null?'':'; Max-Age='+maxAge)
}
export const etagOf=buf=>'"'+createHash('sha1').update(buf).digest('base64url').slice(0,27)+'"'
// Writes a response with optional ETag/304 and gzip. Callers choose the cache policy explicitly.
export function respond(req,res,status,data,{mime='application/json; charset=utf-8',etag=false,cache=null,headers={}}={}){
 let buf=Buffer.isBuffer(data)?data:typeof data==='string'?Buffer.from(data):Buffer.from(JSON.stringify(data))
 const head={'Content-Type':mime,...headers}
 if(cache)head['Cache-Control']=cache
 if(etag&&status===200){
  const tag=typeof etag==='string'?etag:etagOf(buf)
  head.ETag=tag
  if((req.headers['if-none-match']||'').split(',').map(v=>v.trim()).includes(tag)){res.writeHead(304,head);return res.end()}
 }
 const zip=buf.length>1024&&/^(text\/|application\/json)/.test(mime)&&/\bgzip\b/.test(req.headers['accept-encoding']||'')
 if(/^(text\/|application\/json)/.test(mime))head.Vary='Accept-Encoding'
 if(zip){buf=gzipSync(buf,{level:6});head['Content-Encoding']='gzip'}
 head['Content-Length']=buf.length
 res.writeHead(status,head)
 res.end(req.method==='HEAD'?undefined:buf)
}
// Route table. Paths use :name segments. Each route declares what identity scope it needs.
export function router(){
 const list=[]
 function add(method,path,opts,handler){
  ensure(typeof handler==='function','路由缺少处理函数')
  const keys=[]
  const re=new RegExp('^'+path.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\/:([a-zA-Z]+)/g,(_,k)=>{keys.push(k);return '/([A-Za-z0-9_-][A-Za-z0-9_.-]*)'})+'$')
  ensure(!list.some(r=>r.method===method&&r.path===path),'路由重复 '+method+' '+path)
  list.push({method,path,re,keys,need:'business',space:false,...opts,handler})
 }
 function match(method,pathname){
  let known=false
  for(const r of list){
   const m=r.re.exec(pathname)
   if(!m)continue
   known=true
   if(r.method===method||(method==='HEAD'&&r.method==='GET'))return {route:r,params:Object.fromEntries(r.keys.map((k,i)=>[k,m[i+1]]))}
  }
  return {known}
 }
 return {add,match,list}
}
// Loopback and private-network peers only (RFC 1918, link-local, unique-local IPv6).
export function privateAddress(ip=''){
 ip=String(ip).replace(/^::ffff:/,'')
 if(ip==='127.0.0.1'||ip==='::1')return true
 const m=/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip)
 if(m){const [a,b]=[+m[1],+m[2]];return a===10||a===192&&b===168||a===172&&b>=16&&b<=31||a===169&&b===254}
 return /^(fe80|fc|fd)/i.test(ip)
}
export const loopback=ip=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(ip)
