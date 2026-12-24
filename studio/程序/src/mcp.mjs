// Model Context Protocol, dual-era and stateless. Checked against the official specification on
// 2026-12-20 (modelcontextprotocol.io, revision 2026-07-28 and its backward-compatibility notes):
//  · modern (2026-07-28): no handshake; every request carries
//    _meta["io.modelcontextprotocol/protocolVersion"]; server/discover is required; results carry
//    resultType and serverInfo in _meta; list/read results carry ttlMs and cacheScope. On HTTP the
//    MCP-Protocol-Version, Mcp-Method and Mcp-Name headers must match the body (else 400, -32020);
//    an unsupported version gives 400 with -32022; an unknown method gives 404 with -32601.
//  · legacy (2025-11-25 and earlier): initialize / notifications/initialized / ping. No session id
//    is minted, so a legacy client simply keeps sending POSTs.
// The HTTP endpoint answers POST with application/json only (no SSE, no GET stream).
export const MODERN=['2026-07-28']
export const LEGACY=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
export const SUPPORTED=[...MODERN,...LEGACY]
const BATCH=['2025-03-26','2024-11-05']
export const ERR={parse:-32700,request:-32600,method:-32601,params:-32602,internal:-32603,headerMismatch:-32020,unsupported:-32022,legacyNotFound:-32002}
const PV='io.modelcontextprotocol/protocolVersion'
const CACHE={'server/discover':300000,'tools/list':60000,'prompts/list':60000,'resources/list':30000,'resources/read':30000,'resources/templates/list':300000}
// Mcp-Name / Mcp-Param values may be sent as =?base64?…?= (see Value Encoding in the spec).
export function headerValue(v){
 if(typeof v!=='string')return undefined
 const m=/^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(v)
 return m?Buffer.from(m[1],'base64').toString('utf8'):v
}
// Header value for a body value: plain when safe ASCII, base64 sentinel otherwise.
export function encodeHeader(v){
 const s=String(v)
 return /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(s)&&!/^=\?base64\?.*\?=$/.test(s)?s:'=?base64?'+Buffer.from(s,'utf8').toString('base64')+'?='
}
const rpcError=(id,code,message,data)=>({jsonrpc:'2.0',id:id??null,error:{code,message,...(data===undefined?{}:{data})}})
class McpError extends Error{constructor(code,message,data,status){super(message);this.code=code;this.data=data;this.status=status}}
export function createMcp({serverInfo,instructions='',tools,call,resources,read,prompts,prompt}){
 const capabilities={tools:{listChanged:false},resources:{subscribe:false,listChanged:false},prompts:{listChanged:false}}
 const named=new Set(['tools/call','resources/read','prompts/get'])
 // Era of one request: 'modern' with its version, or 'legacy'.
 function era(msg,headers){
  const meta=msg.params?._meta?.[PV],hv=headers?.['mcp-protocol-version']
  if(meta!==undefined||MODERN.includes(hv))return {modern:true,version:meta,header:hv}
  return {modern:false,version:hv||'2025-03-26',header:hv}
 }
 // Header checks for modern requests on HTTP.
 function checkHeaders(msg,e,headers){
  if(e.version===undefined)throw new McpError(ERR.headerMismatch,'Header mismatch: MCP-Protocol-Version header is set but the body has no _meta protocolVersion',undefined,400)
  if(!MODERN.includes(e.version))throw new McpError(ERR.unsupported,'Unsupported protocol version',{supported:SUPPORTED,requested:e.version},400)
  if(e.header!==e.version)throw new McpError(ERR.headerMismatch,'Header mismatch: MCP-Protocol-Version header '+(e.header?'value \''+e.header+'\' does not match body value \''+e.version+'\'':'is missing'),undefined,400)
  const hm=headers['mcp-method']
  if(hm!==msg.method)throw new McpError(ERR.headerMismatch,'Header mismatch: Mcp-Method header '+(hm?'value \''+hm+'\' does not match body value \''+msg.method+'\'':'is missing'),undefined,400)
  if(named.has(msg.method)){
   const want=msg.method==='resources/read'?msg.params?.uri:msg.params?.name,got=headerValue(headers['mcp-name'])
   if(got===undefined||got!==want)throw new McpError(ERR.headerMismatch,'Header mismatch: Mcp-Name header '+(got===undefined?'is missing':'does not match body value'),undefined,400)
  }
 }
 // These lists come in one page: no cursor was ever handed out, so any cursor is invalid.
 const noCursor=p=>{if(p.cursor!==undefined)throw new McpError(ERR.params,'Invalid params: cursor')}
 const str=(v,what)=>{if(typeof v!=='string'||!v||v.length>2000)throw new McpError(ERR.params,'Invalid params: '+what+' is required');return v}
 async function dispatch(ctx,msg,e){
  const p=msg.params&&typeof msg.params==='object'?msg.params:{}
  switch(msg.method){
   case 'server/discover':return {supportedVersions:SUPPORTED,capabilities,instructions:typeof instructions==='function'?instructions(ctx):instructions}
   case 'initialize':{
    const want=p.protocolVersion
    return {protocolVersion:LEGACY.includes(want)?want:LEGACY[0],capabilities,serverInfo,instructions:typeof instructions==='function'?instructions(ctx):instructions}
   }
   case 'ping':return {}
   case 'tools/list':noCursor(p);return {tools:await tools(ctx)}
   case 'tools/call':{
    const name=str(p.name,'name')
    if(p.arguments!==undefined&&(typeof p.arguments!=='object'||p.arguments===null||Array.isArray(p.arguments)))throw new McpError(ERR.params,'Invalid params: arguments must be an object')
    const r=await call(ctx,name,p.arguments||{})
    if(!r.ok&&r.code==='unknown')throw new McpError(ERR.params,'Unknown tool: '+name.slice(0,60))
    // Pictures (可看图) go as MCP image content after the text.
    return {content:[{type:'text',text:r.text},...(r.ok&&Array.isArray(r.images)?r.images.map(i=>({type:'image',data:i.data,mimeType:i.mime})):[])],...(r.ok?{structuredContent:r.structured??r.data}:{}),isError:!r.ok}
   }
   case 'resources/list':{
    const all=await resources(ctx),size=100
    // Cursors are the ones this server hands out (a position); anything else is an invalid cursor (pagination: -32602).
    if(p.cursor!==undefined&&!(typeof p.cursor==='string'&&/^[1-9]\d{0,5}$/.test(p.cursor)&&Number(p.cursor)<all.length))throw new McpError(ERR.params,'Invalid params: cursor')
    const start=p.cursor===undefined?0:Number(p.cursor)
    const out={resources:all.slice(start,start+size)}
    if(start+size<all.length)out.nextCursor=String(start+size)
    return out
   }
   case 'resources/templates/list':noCursor(p);return {resourceTemplates:[]}
   case 'resources/read':{
    const uri=str(p.uri,'uri'),text=await read(ctx,uri)
    if(text==null)throw new McpError(e.modern?ERR.params:ERR.legacyNotFound,'Resource not found',{uri})
    return {contents:[{uri,mimeType:'text/markdown',text}]}
   }
   case 'prompts/list':noCursor(p);return {prompts:await prompts(ctx)}
   case 'prompts/get':{
    const name=str(p.name,'name')
    if(p.arguments!==undefined&&(typeof p.arguments!=='object'||p.arguments===null))throw new McpError(ERR.params,'Invalid params: arguments must be an object')
    let r
    try{r=await prompt(ctx,name,p.arguments||{})}catch(err){throw new McpError(ERR.params,/^[\u4e00-\u9fff「]/.test(err.message||'')?err.message:'Invalid params')}
    if(!r)throw new McpError(ERR.params,'Unknown prompt: '+name.slice(0,60))
    return r
   }
   default:throw new McpError(ERR.method,'Method not found',undefined,e.modern?404:200)
  }
 }
 // One JSON-RPC message → {status, body}. body is null for an accepted notification (HTTP 202).
 async function handle(ctx,msg,headers={},{http=true}={}){
  if(Array.isArray(msg)){
   // JSON-RPC batches: 2025-03-26 says servers MUST receive them (2024-11-05 follows JSON-RPC 2.0, which has them);
   // 2025-06-18 and later removed them. A request without a version header is treated as 2025-03-26 (see era()).
   const hv=headers?.['mcp-protocol-version']
   if(hv&&!BATCH.includes(hv)||!msg.length||msg.length>50)return {status:400,body:rpcError(null,ERR.request,!msg.length?'Invalid Request: empty batch':msg.length>50?'Invalid Request: at most 50 messages in a batch':'Batch requests are not supported in protocol version '+String(hv).slice(0,20))}
   const out=[]
   for(const m of msg){
    if(Array.isArray(m)||m&&typeof m==='object'&&(m.method==='initialize'||m.params?._meta?.[PV]!==undefined)){if(m&&typeof m==='object'&&Object.hasOwn(m,'id')||Array.isArray(m))out.push(rpcError(Array.isArray(m)?null:m.id,ERR.request,'Invalid Request: not allowed in a batch'));continue}
    const r=await handle(ctx,m,headers,{http})
    if(r.body)out.push(r.body)
   }
   return out.length?{status:200,body:out}:{status:202,body:null}
  }
  if(!msg||typeof msg!=='object'||msg.jsonrpc!=='2.0')return {status:400,body:rpcError(msg?.id,ERR.request,'Invalid Request')}
  if(typeof msg.method!=='string'){
   // A client must not send responses; there is nothing for us to match them against.
   return {status:400,body:rpcError(msg.id,ERR.request,'Invalid Request: expected a request or notification')}
  }
  const isNote=!Object.hasOwn(msg,'id')
  if(isNote)return {status:202,body:null}
  if(!(typeof msg.id==='string'||Number.isInteger(msg.id)))return {status:400,body:rpcError(null,ERR.request,'Invalid Request: id must be a string or integer')}
  const e=era(msg,headers)
  try{
   if(e.modern){
    if(http)checkHeaders(msg,e,headers)
    else if(!MODERN.includes(e.version))throw new McpError(ERR.unsupported,'Unsupported protocol version',{supported:SUPPORTED,requested:e.version},400)
   }else if(http&&e.header&&!LEGACY.includes(e.header))throw new McpError(ERR.unsupported,'Unsupported protocol version',{supported:SUPPORTED,requested:e.header},400)
   const result=await dispatch(ctx,msg,e)
   if(e.modern){
    result.resultType='complete'
    result._meta={...(result._meta||{}),'io.modelcontextprotocol/serverInfo':serverInfo}
    if(CACHE[msg.method]){result.ttlMs=CACHE[msg.method];result.cacheScope='private'}
   }
   return {status:200,body:{jsonrpc:'2.0',id:msg.id,result}}
  }catch(err){
   if(err instanceof McpError)return {status:err.status||200,body:rpcError(msg.id,err.code,err.message,err.data)}
   const business=/^[\u4e00-\u9fff「]/.test(err?.message||'')
   return {status:business&&err.status===429?429:200,body:rpcError(msg.id,ERR.internal,business?err.message:'Internal error')}
  }
 }
 async function http(ctx,text,headers){
  let msg
  try{msg=JSON.parse(text)}catch{return {status:400,body:rpcError(null,ERR.parse,'Parse error')}}
  return handle(ctx,msg,headers,{http:true})
 }
 return {handle,http,capabilities}
}
