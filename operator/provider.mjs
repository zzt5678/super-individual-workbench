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
export function complete(fetcher,key,payload,signal){
 const {endpoint,model}=upstream()
 const {thinking,...body}=payload
 return fetcher(endpoint,{method:'POST',redirect:'error',signal,
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({...body,model})})
}
