// Only operator configuration selects the upstream. Never trust a client URL,
// model ID or key. The studio-chat label is a stable wire identifier.
export function upstream(env=process.env){
 const endpoint=env.STUDIO_CHAT_ENDPOINT?.trim()
 const model=env.STUDIO_CHAT_MODEL?.trim()
 if(!endpoint||!model)throw Error('Configure STUDIO_CHAT_ENDPOINT and STUDIO_CHAT_MODEL')
 const url=new URL(endpoint)
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname==='/')
  throw Error('Expected a full HTTPS chat completions endpoint')
 if(model.length>200||/[\s\p{Cc}]/u.test(model))throw Error('Invalid model identifier')
 return {endpoint:url.href,model}
}
// What the model behind this service can do. The workbench asks, so that it neither cuts what would fit nor sends a
// picture to a model that cannot see. `extra` goes into every request as it stands, for example
// {"thinking":{"type":"enabled"},"reasoning_effort":"high"}.
const count=(v,name,d,min,max)=>{
 if(v===undefined||!String(v).trim())return d
 const n=Number(v);if(!Number.isInteger(n)||n<min||n>max)throw Error(name+' must be a whole number from '+min+' to '+max)
 return n
}
export function facts(env=process.env){
 let extra={}
 if(env.STUDIO_CHAT_EXTRA?.trim()){try{extra=JSON.parse(env.STUDIO_CHAT_EXTRA)}catch{extra=null}}
 if(!extra||typeof extra!=='object'||Array.isArray(extra))throw Error('STUDIO_CHAT_EXTRA must be a JSON object')
 const label=(env.STUDIO_CHAT_LABEL||'').trim();if(label.length>40||/\p{Cc}/u.test(label))throw Error('STUDIO_CHAT_LABEL is at most 40 characters')
 return {context:count(env.STUDIO_CHAT_CONTEXT,'STUDIO_CHAT_CONTEXT',1000000,8000,4000000),maxOutput:count(env.STUDIO_CHAT_MAX_OUTPUT,'STUDIO_CHAT_MAX_OUTPUT',384000,256,400000),
  vision:['1','true'].includes((env.STUDIO_CHAT_VISION||'').trim()),label,tokenParam:env.STUDIO_CHAT_TOKEN_PARAM?.trim()==='max_completion_tokens'?'max_completion_tokens':'max_tokens',extra}
}
// fetch itself hangs up after five minutes without a byte; a model that thinks without a word may need longer. So requests
// get an Agent of their own, of the kind fetch brings along (looking at Headers is what makes Node load it). A minute more
// than service.mjs waits by itself.
const SILENT=16*60000
void globalThis.Headers
const Agent=globalThis[Symbol.for('undici.globalDispatcher.1')]?.constructor
const patient=Agent?{dispatcher:new Agent({headersTimeout:SILENT,bodyTimeout:SILENT})}:{}
// Whatever the request says, the model is the operator's.
export function complete(fetcher,key,payload,signal){
 const {endpoint,model}=upstream()
 return fetcher(endpoint,{...patient,method:'POST',redirect:'error',signal,
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({...payload,model})})
}
