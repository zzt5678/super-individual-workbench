// A provider can only return a draft. It cannot write to projects or invoke tools.
export async function callProvider(m,prompt,request=fetch){
 const url=new URL(m.url)
 if(!(url.protocol==='https:'||(url.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(url.hostname)))||url.username||url.password||url.search||url.hash)throw Error('模型地址不符合要求')
 const headers={'Content-Type':'application/json'}
 if(m.keyEnv){
  if(!process.env[m.keyEnv])throw Error('未配置密钥')
  headers.Authorization='Bearer '+process.env[m.keyEnv]
 }
 const r=await request(url,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(90000),body:JSON.stringify({model:m.model,messages:[{role:'user',content:prompt}],stream:false})})
 if(!r.ok)throw Error('模型响应异常')
 const v=await r.json()
 return m.protocol==='ollama'?v.message?.content:v.choices?.[0]?.message?.content
}
