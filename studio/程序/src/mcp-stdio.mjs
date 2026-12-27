#!/usr/bin/env node
// stdio launcher for outside assistants (Claude Code, Claude desktop, Codex CLI …). The assistant
// starts this file as a child process; every JSON-RPC line from stdin is forwarded to the running
// workbench's /mcp endpoint on this computer, and the answer is written to stdout. It never opens
// the database itself. Logs go to stderr only.
//
//   node mcp-stdio.mjs [--url http://127.0.0.1:4179/mcp] [--token-file /path/to/file]
//   token: STUDIO_TOKEN environment variable, or the first line of --token-file
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {encodeHeader} from './mcp.mjs'
const PV='io.modelcontextprotocol/protocolVersion'
export const DEFAULT_URL='http://127.0.0.1:4179/mcp'
export function options(argv=process.argv.slice(2),env=process.env){
 const arg=k=>{const i=argv.indexOf(k);return i>=0?argv[i+1]:undefined}
 const url=arg('--url')||env.STUDIO_URL||DEFAULT_URL
 let token=env.STUDIO_TOKEN||'',problem=''
 const file=arg('--token-file')||env.STUDIO_TOKEN_FILE
 if(!token&&file){try{token=readFileSync(file,'utf8').split(/\r?\n/)[0].trim()}catch{problem='读不到令牌文件：'+file}}
 let u=null
 try{u=new URL(url)}catch{}
 if(!u||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))problem='工作台地址只能是本机地址（http://127.0.0.1:端口/mcp）或 https 地址'
 else if(token.startsWith('swh_')&&(!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.username||u.password||u.pathname!=='/mcp'||u.search||u.hash))problem='交接连接只用于这台电脑的工作台'
 else if(!token)problem=problem||'没有令牌：请在工作台「设置 → 接入我自己的 AI」里新建连接，把令牌放进 STUDIO_TOKEN 环境变量'
 else if(!/^sw[th]_[A-Za-z0-9_-]{20,80}$/.test(token))problem='令牌格式不对，请从工作台重新复制'
 return {url,token,problem}
}
const err=(id,code,message)=>({jsonrpc:'2.0',id:id??null,error:{code,message}})
export function bridge({url,token,problem='',fetchImpl=fetch,log=m=>process.stderr.write('[studio-mcp] '+m+'\n')}){
 let legacy=''   // protocol version agreed by an initialize handshake, sent as a header afterwards
 let warned=false
 const live=new Map()   // request id → AbortController, so notifications/cancelled can stop it
 const key=id=>typeof id+':'+String(id)
 function post(msg,headers,id){
  const ac=new AbortController()
  if(id!==undefined)live.set(key(id),ac)
  return fetchImpl(url,{method:'POST',redirect:'error',headers,body:JSON.stringify(msg),signal:AbortSignal.any([ac.signal,AbortSignal.timeout(60000)])}).finally(()=>{if(id!==undefined&&live.get(key(id))===ac)live.delete(key(id))})
 }
 function down(e,id){
  const why=[e?.cause?.code,e?.cause?.message,e?.message].filter(Boolean).join(' ')
  const off=/ECONNREFUSED|ECONNRESET|ENOTFOUND|EHOSTUNREACH|EADDRNOTAVAIL/i.test(why)
  const text=off?'连不上 '+url+'：老板工作台没有启动，或者不在这个地址。请先双击「打开老板工作台」再重试；工作台换了端口时，把 STUDIO_URL 环境变量（或 --url）改成「设置 → 接入我自己的 AI」里给的地址。':e?.name==='TimeoutError'?'工作台 60 秒内没有回应，请稍后再试':'连不上工作台：'+why.slice(0,120)
  if(!warned||!off){log(text+'（'+url+'）');warned=true}
  return err(id,-32000,text)
 }
 const auth=(status,body,id)=>err(id,status===401||status===403?-32001:-32000,status===401?'工作台不认这个令牌：可能已停用或删除，请在「连接我的 AI」里重新创建':status===429?(body?.error||'调用太频繁，请稍后再试'):body?.error||'工作台返回了错误（'+status+'）')
 async function forward(line){
  let msg
  try{msg=JSON.parse(line)}catch{return err(null,-32700,'Parse error')}
  // A batch (2025-03-26 and older clients): handed on as it is; the workbench answers each message.
  if(Array.isArray(msg)){
   const ids=msg.filter(m=>m&&typeof m==='object'&&Object.hasOwn(m,'id')).map(m=>m.id)
   if(problem)return ids.length?ids.map(id=>err(id,-32001,problem)):null
   const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+token}
   if(legacy)headers['MCP-Protocol-Version']=legacy
   let r
   try{r=await post(msg,headers)}catch(e){const x=down(e,null);return ids.length?ids.map(id=>({...x,id})):null}
   warned=false
   if(r.status===202)return null
   let body=null
   try{body=await r.json()}catch{}
   return Array.isArray(body)||body?.jsonrpc==='2.0'?body:auth(r.status,body,null)
  }
  if(!msg||typeof msg!=='object')return err(null,-32600,'Invalid Request')
  const isNote=!Object.hasOwn(msg,'id')
  // Cancelling: the request in flight is stopped and its answer is never written (stdio, 2026-07-28).
  if(isNote&&msg.method==='notifications/cancelled'){const id=msg.params?.requestId;const ac=id!==undefined&&live.get(key(id));if(ac){live.delete(key(id));ac.abort()}return null}
  if(isNote||typeof msg.method!=='string')return null
  if(problem)return err(msg.id,-32001,problem)
  const meta=msg.params?._meta?.[PV]
  const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+token,'Mcp-Method':msg.method}
  if(meta)headers['MCP-Protocol-Version']=meta
  else if(legacy&&msg.method!=='initialize')headers['MCP-Protocol-Version']=legacy
  if(['tools/call','prompts/get'].includes(msg.method)&&typeof msg.params?.name==='string')headers['Mcp-Name']=encodeHeader(msg.params.name)
  if(msg.method==='resources/read'&&typeof msg.params?.uri==='string')headers['Mcp-Name']=encodeHeader(msg.params.uri)
  let r
  try{r=await post(msg,headers,msg.id)}
  catch(e){
   if(e?.name==='AbortError')return null   // cancelled by the client or at shutdown: no answer
   return down(e,msg.id)
  }
  warned=false
  if(r.status===202)return null
  let body=null
  try{body=await r.json()}catch(e){if(e?.name==='AbortError')return null}
  if(body&&body.jsonrpc==='2.0'){
   if(msg.method==='initialize'&&body.result?.protocolVersion)legacy=body.result.protocolVersion
   return body
  }
  return auth(r.status,body,msg.id)
 }
 // Stops every request still in flight (stdin closed).
 forward.abortAll=()=>{for(const ac of live.values())ac.abort();live.clear()}
 return forward
}
// stdin closed: requests in flight get `grace` ms to finish, then they are stopped and the process ends.
export function run({input=process.stdin,output=process.stdout,grace=2000,...o}=options()){
 if(o.problem)process.stderr.write('[studio-mcp] '+o.problem+'\n')
 const forward=bridge(o),pending=new Set()
 const rl=createInterface({input,crlfDelay:Infinity})
 rl.on('line',line=>{
  if(!line.trim())return
  const p=forward(line).then(out=>{if(out)output.write(JSON.stringify(out)+'\n')}).catch(e=>process.stderr.write('[studio-mcp] '+String(e?.message||e)+'\n')).finally(()=>pending.delete(p))
  pending.add(p)
 })
 return new Promise(done=>rl.on('close',()=>{
  const t=setTimeout(()=>forward.abortAll(),grace);t.unref?.()
  Promise.allSettled([...pending]).then(()=>{clearTimeout(t);done()})
 }))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))run()
