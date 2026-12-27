// The strict model path of the old skill page (practice-api.mjs): a model file named at start, one exact prompt, one
// answer, nothing else sent. The assistant has its own client (brain/model.mjs) and shares the address rule below.
// Failures are classified into plain-language errors (AIError.code) so the owner knows what to do next.
const MAX_BODY=4*1024*1024,MAX_TEXT=64000,TIMEOUT=180
const human={
 key:'密钥不对或已失效，请找给你安装的人换一个',
 quota:'这个账号的额度或余额不够了，请到服务商那边充值或换一个模型',
 busy:'服务商那边暂时太忙或请求太频繁，请过一会儿再试',
 timeout:'等了太久没有回答，已经停下。可以换一个更快的模型',
 model:'服务商说找不到这个模型。请核对模型名和地址是否填对',
 network:'连不上这个地址。请检查网络、地址是否填对；本机模型要先打开',
 server:'服务商那边出错了，请稍后再试',
 empty:'模型没有给出可用的文字',
 request:'服务商拒绝了这次请求',
 address:'模型地址不符合要求'
}
export class AIError extends Error{
 constructor(code,detail=''){super(human[code]+(detail?'：'+String(detail).slice(0,160):''));this.code=code;this.detail=String(detail||'').slice(0,300)}
}
export const aiError=(code,detail)=>new AIError(code,detail)
const LOCAL=['127.0.0.1','localhost','[::1]','::1']
export const isLocalHost=host=>LOCAL.includes(String(host).toLowerCase())
function privateHost(h){
 const m=/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h)
 if(m){const [a,b]=[+m[1],+m[2]];return a===10||a===192&&b===168||a===172&&b>=16&&b<=31||a===127}
 return /\.local$/i.test(h)
}
// https anywhere; plain http only on this computer or a private network (an Ollama box in the office).
export function endpoint(base,path,query={}){
 let url
 try{url=new URL(String(base||'').replace(/\/+$/,'')+path)}catch{throw aiError('address','请填写完整地址，以 https:// 开头')}
 if(url.username||url.password||url.hash)throw aiError('address','地址里不能带用户名、密码或 #')
 if(!(url.protocol==='https:'||url.protocol==='http:'&&(isLocalHost(url.hostname)||privateHost(url.hostname))))throw aiError('address','外网地址必须以 https:// 开头')
 for(const [k,v] of Object.entries(query||{}))if(k)url.searchParams.set(k,String(v))
 return url
}
async function readCapped(r){
 const reader=r.body?.getReader?.()
 if(!reader)return typeof r.text==='function'?await r.text():typeof r.json==='function'?JSON.stringify(await r.json()):''
 const parts=[];let n=0
 for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX_BODY){reader.cancel().catch(()=>{});throw aiError('server','回答内容过大')}parts.push(value)}
 return Buffer.concat(parts.map(p=>Buffer.from(p))).toString('utf8')
}
function classify(status,text){
 let msg=''
 try{const v=JSON.parse(text);msg=v?.error?.message||v?.error?.type||v?.message||v?.msg||(typeof v?.error==='string'?v.error:'')||''}catch{msg=text.slice(0,200)}
 const t=(msg+' '+text.slice(0,500)).toLowerCase()
 if(/insufficient|quota|balance|billing|arrear|余额|欠费|额度|spend_limit|credit/.test(t))return aiError('quota',msg)
 if(status===401||status===403||/invalid.{0,12}(api.?key|token)|authentication|unauthori[sz]ed/.test(t))return aiError('key',msg)
 if(status===402)return aiError('quota',msg)
 if(status===404||/model.{0,40}(not.?(exist|found)|does not exist|unknown|不存在)|模型不存在/.test(t))return aiError('model',msg)
 if(status===408||status===504)return aiError('timeout',msg)
 if(status===429||status===503||status===529||/overload/.test(t))return aiError('busy',msg)
 if(status>=500)return aiError('server',msg)
 return aiError('request',msg)
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
// Ollama keeps only a small context unless asked (often 4k on an ordinary Mac) and silently drops the
// start of a longer prompt. Estimate one token per character (unsegmented text is close to that), leave room
// for the answer and round up to 8k / 16k / 32k.
export const OLLAMA_CONTEXTS=[8192,16384,32768]
export const ollamaContext=chars=>OLLAMA_CONTEXTS.find(n=>n>=chars+2048)||OLLAMA_CONTEXTS.at(-1)
// m: {protocol: chat | ollama, url (the full endpoint), model, keyEnv (name of the variable with the key), timeoutSec}.
// One retry for "busy" and server errors.
export async function callProvider(m,prompt,request=fetch,{retryDelay=1500}={}){
 const ollama=m.protocol==='ollama',key=m.keyEnv?process.env[m.keyEnv]:''
 if(m.keyEnv&&!key)throw aiError('key','未配置密钥')
 const url=endpoint(m.url,''),headers={'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})}
 const body=JSON.stringify({model:m.model,messages:[{role:'user',content:prompt}],stream:false,...(ollama?{options:{num_ctx:ollamaContext(prompt.length)}}:{})})
 for(let attempt=0;;attempt++){
  try{
   const r=await request(url,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(Math.max(5,Math.min(1800,Number(m.timeoutSec)||TIMEOUT))*1000),body})
   if(!r.ok)throw classify(r.status,await readCapped(r).catch(()=>''))
   let v;try{v=JSON.parse(await readCapped(r))}catch(e){if(e instanceof SyntaxError)throw aiError('server','回答不是有效的格式');throw e}
   const c=ollama?{message:v?.message,finish_reason:v?.done_reason}:v?.choices?.[0],text=c?.message?.content
   const said=typeof text==='string'?text:Array.isArray(text)?text.map(p=>p?.text||'').join(''):''
   if(!said.trim())throw aiError('empty',c?.finish_reason==='length'?'输出长度不够，被截断了':'')
   return said.slice(0,MAX_TEXT)
  }catch(e){
   if(e instanceof AIError&&attempt===0&&['busy','server'].includes(e.code)){await sleep(retryDelay);continue}
   if(e instanceof AIError)throw e
   throw e?.name==='TimeoutError'||e?.name==='AbortError'?aiError('timeout'):aiError('network',e?.cause?.code||'')
  }
 }
}
