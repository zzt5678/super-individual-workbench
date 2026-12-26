// Outbound model transports. A provider can only return a draft: it cannot write to projects or invoke tools.
// Kinds: openai (chat/completions compatible), anthropic (Messages API), ollama, cli-claude, cli-codex.
// Failures are classified into plain-language errors (AIError.code) so the owner knows what to do next.
import {spawn as nodeSpawn} from 'node:child_process'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,accessSync,constants,existsSync} from 'node:fs'
import {tmpdir,homedir} from 'node:os'
import {join,delimiter,win32} from 'node:path'
export const KINDS=['openai','anthropic','ollama','cli-claude','cli-codex']
export const ANTHROPIC_VERSION='2026-10-21'
const MAX_BODY=4*1024*1024,MAX_TEXT=64000
const human={
 key:'密钥不对或已失效，请在设置里重新填一次密钥',
 quota:'这个账号的额度或余额不够了，请到服务商那边充值或换一个模型',
 busy:'服务商那边暂时太忙或请求太频繁，请过一会儿再试',
 timeout:'等了太久没有回答，已经停下。可以把超时调长一点，或换一个更快的模型',
 model:'服务商说找不到这个模型。请核对模型名（可以点「获取模型列表」），或检查地址是否填对',
 network:'连不上这个地址。请检查网络、地址是否填对；本机模型要先打开',
 server:'服务商那边出错了，请稍后再试',
 refused:'模型拒绝回答这次的内容',
 empty:'模型没有给出可用的文字',
 request:'服务商拒绝了这次请求',
 address:'模型地址不符合要求',
 'cli-missing':'没找到这个命令行程序。请先在这台电脑上安装并登录一次',
 'cli-login':'命令行程序还没有登录。请在终端里运行一次并按提示登录',
 cli:'命令行程序没有正常结束'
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
// Data leaves this computer unless the model runs here. CLI kinds talk to their vendor.
export function hostOf(m){
 if(m.kind==='cli-claude')return 'anthropic.com'
 if(m.kind==='cli-codex')return 'openai.com'
 try{return new URL(m.baseUrl).hostname.toLowerCase()}catch{return ''}
}
export const needsConsent=m=>m.kind.startsWith('cli-')||!isLocalHost(hostOf(m))
const safeHeaders=h=>Object.fromEntries(Object.entries(h||{}).filter(([k,v])=>/^[A-Za-z0-9-]{1,60}$/.test(k)&&typeof v==='string'&&v.length<=500&&!/[\r\n]/.test(v)))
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
// Splits a server-sent stream into JSON events. Ollama streams one JSON object per line.
async function* lines(r){
 const reader=r.body.getReader(),dec=new TextDecoder();let buf='',n=0
 for(;;){
  const {done,value}=await reader.read()
  if(done)break
  n+=value.length;if(n>MAX_BODY){reader.cancel().catch(()=>{});throw aiError('server','回答内容过大')}
  buf+=dec.decode(value,{stream:true})
  let i
  while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(line)yield line}
 }
 if(buf.trim())yield buf.trim()
}
const sse=line=>{if(!line.startsWith('data:'))return null;const v=line.slice(5).trim();if(v==='[DONE]')return {done:true};try{return JSON.parse(v)}catch{return null}}
const imgPart={
 openai:x=>({type:'image_url',image_url:{url:'data:'+x.mime+';base64,'+x.data}}),
 anthropic:x=>({type:'image',source:{type:'base64',media_type:x.mime,data:x.data}})
}
// Builds the provider request. Images go with the last user message; models without vision get text only.
export function request(m,{system='',messages=[],images=[],maxTokens},key=''){
 const msgs=messages.map(x=>({role:x.role==='assistant'?'assistant':'user',content:String(x.content)}))
 const last=msgs.findLastIndex(x=>x.role==='user')
 const headers={'Content-Type':'application/json',...safeHeaders(m.headers)}
 const stream=!!m.stream
 // A legacy model file gives the full endpoint; settings give a base address.
 const at=path=>m.endpoint?endpoint(m.endpoint,'',m.query):endpoint(m.baseUrl,path,m.query)
 if(m.kind==='openai'){
  if(key)headers.Authorization='Bearer '+key
  const out=msgs.map((x,i)=>i===last&&images.length?{role:x.role,content:[{type:'text',text:x.content},...images.map(imgPart.openai)]}:x)
  return {url:at('/chat/completions'),headers,body:{model:m.model,messages:system?[{role:'system',content:system},...out]:out,stream,...(maxTokens?{max_tokens:maxTokens}:{})}}
 }
 if(m.kind==='anthropic'){
  if(key)headers['x-api-key']=key
  headers['anthropic-version']=ANTHROPIC_VERSION
  const out=msgs.map((x,i)=>i===last&&images.length?{role:x.role,content:[...images.map(imgPart.anthropic),{type:'text',text:x.content}]}:x)
  return {url:at('/v1/messages'),headers,body:{model:m.model,max_tokens:maxTokens||16000,...(system?{system}:{}),messages:out,stream}}
 }
 if(m.kind==='ollama'){
  if(key)headers.Authorization='Bearer '+key
  const out=msgs.map((x,i)=>i===last&&images.length?{...x,images:images.map(i=>i.data)}:x)
  return {url:at('/api/chat'),headers,body:{model:m.model,messages:system?[{role:'system',content:system},...out]:out,stream,options:{num_ctx:ollamaContext(system,msgs)}}}
 }
 throw aiError('request','不支持的接入类型')
}
// Ollama keeps only a small context unless asked (often 4k on an ordinary Mac) and silently drops the
// start of a longer prompt. Estimate one token per character (unsegmented text is close to that), leave room
// for the answer and round up to 8k / 16k / 32k.
export const OLLAMA_CONTEXTS=[8192,16384,32768]
export function ollamaContext(system,messages){
 const chars=String(system||'').length+(messages||[]).reduce((n,x)=>n+String(x?.content??'').length,0)
 const need=chars+2048
 return OLLAMA_CONTEXTS.find(n=>n>=need)||OLLAMA_CONTEXTS.at(-1)
}
function readReply(kind,v){
 if(kind==='openai'){
  const c=v?.choices?.[0],msg=c?.message||{}
  const text=typeof msg.content==='string'?msg.content:Array.isArray(msg.content)?msg.content.map(p=>p?.text||'').join(''):''
  if(!text.trim()&&(msg.reasoning_content||msg.reasoning))throw aiError('empty','只返回了思考过程，没有正文。可以换一个模型或调大输出长度')
  return {text,finish:c?.finish_reason||'',model:v?.model||'',usage:v?.usage||null}
 }
 if(kind==='anthropic'){
  if(v?.stop_reason==='refusal')throw aiError('refused')
  const text=(v?.content||[]).filter(b=>b?.type==='text').map(b=>b.text).join('')
  return {text,finish:v?.stop_reason||'',model:v?.model||'',usage:v?.usage||null}
 }
 return {text:v?.message?.content||'',finish:v?.done_reason||'',model:v?.model||'',usage:v?.eval_count?{output_tokens:v.eval_count,input_tokens:v.prompt_eval_count}:null}
}
async function readStream(kind,r){
 let text='',finish='',model='',usage=null
 for await(const line of lines(r)){
  if(kind==='ollama'){let v;try{v=JSON.parse(line)}catch{continue};text+=v?.message?.content||'';if(v.done){finish=v.done_reason||'stop';model=v.model||model}continue}
  const v=sse(line);if(!v)continue;if(v.done)break
  if(kind==='openai'){text+=v.choices?.[0]?.delta?.content||'';finish=v.choices?.[0]?.finish_reason||finish;model=v.model||model;usage=v.usage||usage}
  else{
   if(v.type==='error')throw classify(500,JSON.stringify(v))
   if(v.type==='message_start')model=v.message?.model||model
   if(v.type==='content_block_delta'&&v.delta?.type==='text_delta')text+=v.delta.text
   if(v.type==='message_delta'){finish=v.delta?.stop_reason||finish;usage=v.usage||usage}
  }
 }
 if(finish==='refusal')throw aiError('refused')
 return {text,finish,model,usage}
}
// One HTTP call with timeout, a single retry for "busy" and server errors, and classified failures.
async function http(m,input,{key='',fetch:f=fetch,retryDelay=1500,retryOnce=true,signal}={}){
 const req=request(m,input,key),timeout=Math.max(5,Math.min(1800,Number(m.timeoutSec)||120))*1000
 for(let attempt=0;;attempt++){
  let r
  try{r=await f(req.url,{method:'POST',headers:req.headers,redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout),body:JSON.stringify(req.body)})}
  catch(e){
   if(e?.name==='TimeoutError'||e?.name==='AbortError')throw aiError('timeout')
   throw aiError('network',e?.cause?.code||'')
  }
  let retry=false
  try{
   if(!r.ok){
    const err=classify(r.status,await readCapped(r).catch(()=>''))
    if(retryOnce&&attempt===0&&['busy','server'].includes(err.code))retry=true
    else throw err
   }else if(req.body.stream)return await readStream(m.kind,r)
   else{
    const text=await readCapped(r)
    let v;try{v=JSON.parse(text)}catch{throw aiError('server','回答不是有效的格式')}
    return readReply(m.kind,v)
   }
  }catch(e){
   if(e?.name==='TimeoutError'||e?.name==='AbortError')throw aiError('timeout')
   throw e
  }
  if(retry)await sleep(retryDelay)
 }
}
// ---------- command line subscriptions ----------
const exe=f=>{try{accessSync(f,constants.X_OK);return true}catch{return false}}
export const cliNames={'cli-claude':'claude','cli-codex':'codex'}
// On Windows a real .exe always comes before an npm .cmd wrapper (a wrapper cannot be started without a shell).
export function cliCandidates(kind,env=process.env,{platform=process.platform,home=homedir()}={}){
 const name=cliNames[kind],win=platform==='win32'
 const dirs=String(env.PATH||'').split(win?';':delimiter).filter(Boolean)
 if(win){
  const npm=join(env.APPDATA||join(home,'AppData','Roaming'),'npm')
  const exes=[...dirs.map(d=>join(d,name+'.exe')),join(home,'.local','bin',name+'.exe'),...(kind==='cli-claude'?[join(home,'.claude','local',name+'.exe')]:[])]
  const cmds=[...dirs.map(d=>join(d,name+'.cmd')),join(npm,name+'.cmd')]
  return [...new Set([...exes,...cmds])]
 }
 const fromPath=dirs.map(d=>join(d,name))
 const known=kind==='cli-claude'?[join(home,'.local/bin/claude'),join(home,'.claude/local/claude'),'/opt/homebrew/bin/claude','/usr/local/bin/claude']
  :['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex','/opt/homebrew/bin/codex','/usr/local/bin/codex',join(home,'.local/bin/codex')]
 return [...new Set([...fromPath,...known])]
}
// npm's Windows wrapper (foo.cmd) only runs "node <package>/cli.js %*". Read the script path out of it so the
// program can be started with this Node and an argument array, still without a shell. Pure; '' when unsure.
export function cmdShimEntry(text,cmdPath){
 const m=/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:c|m)?js)"/i.exec(String(text||''))
 if(!m)return ''
 const rel=m[1].replace(/\//g,'\\')
 if(rel.split('\\').includes('..'))return ''
 return win32.join(win32.dirname(String(cmdPath)),rel)
}
// The child gets only what it needs to find its own login and the network: never the workbench's keys.
const ENV_KEEP=/^(PATH|PATHEXT|HOME|USER|USERNAME|LOGNAME|SHELL|TMPDIR|TMP|TEMP|TZ|LANG|LC_[A-Z]+|CODEX_HOME|CLAUDE_CONFIG_DIR|XDG_[A-Z]+_(HOME|DIR)|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|SYSTEMROOT|SYSTEMDRIVE|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|COMSPEC|HOMEDRIVE|HOMEPATH|COMPUTERNAME)$/i
export function cliEnv(env=process.env){
 const out={}
 for(const [k,v] of Object.entries(env||{}))if(ENV_KEEP.test(k)&&!/^STUDIO_/i.test(k)&&!/KEY|TOKEN|SECRET|PASSWORD/i.test(k)&&typeof v==='string')out[k]=v
 return out
}
export function detectCli(kind,env=process.env){
 return cliCandidates(kind,env).find(f=>existsSync(f)&&exe(f))||''
}
export const CLI_SYSTEM='你只负责根据下面的说明起草文字。不要运行命令、不要读写文件、不要联网，只输出答复正文。'
// Arguments are an array (never a shell string). The prompt goes through stdin.
export function cliArgs(kind,{model='',dir,out,images=[]}){
 // A model name can never become an option of its own (e.g. a name starting with "-").
 if(!/^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,119}$/.test(String(model||'')))model=''
 if(kind==='cli-claude')return ['-p','--output-format','json','--tools','','--permission-mode','dontAsk','--no-session-persistence','--safe-mode','--strict-mcp-config','--disable-slash-commands','--system-prompt',CLI_SYSTEM,...(model?['--model',model]:[])]
 return ['exec','--skip-git-repo-check','--ephemeral','--ignore-user-config','--ignore-rules','--sandbox','read-only','-c','approval_policy="never"','--disable','shell_tool','-c','web_search="disabled"','-c','shell_environment_policy.inherit="none"','--color','never','-C',dir,'-o',out,...(model?['-m',model]:[]),...images.flatMap(f=>['-i',f]),'--','-']
}
const extOf=mime=>({'image/png':'png','image/webp':'webp','image/gif':'gif'})[mime]||'jpg'
export function flatten({system='',messages=[]}){
 return [system,...messages.map(x=>(x.role==='assistant'?'【之前的回答】\n':'')+x.content)].filter(Boolean).join('\n\n')
}
// Which program to start and with which leading arguments. A Windows .cmd/.bat wrapper is opened as
// "<this Node> <its script>"; one that cannot be read that way is refused with a plain message.
export function launchPlan(path,{platform=process.platform,read=f=>readFileSync(f,'utf8'),execPath=process.execPath}={}){
 if(!/\.(cmd|bat)$/i.test(path))return {file:path,pre:[]}
 let entry=''
 try{entry=cmdShimEntry(read(path),path)}catch{}
 if(!entry||!existsSync(entry))throw aiError('cli','这是一个 .cmd 包装，工作台不经命令行外壳启动它。请在「高级」里填 .exe 的完整位置')
 return {file:execPath,pre:[entry]}
}
async function cli(m,input,{spawn=nodeSpawn,env=process.env,signal}={}){
 if(signal?.aborted)throw aiError('timeout')
 const path=m.cliPath||detectCli(m.kind,env)
 if(!path)throw aiError('cli-missing')
 const plan=launchPlan(path)
 const dir=mkdtempSync(join(tmpdir(),'studio-ai-')),out=join(dir,'answer.txt')
 const timeout=Math.max(5,Math.min(1800,Number(m.timeoutSec)||180))*1000
 try{
  const images=m.kind==='cli-codex'?(input.images||[]).map((x,i)=>{const f=join(dir,'image-'+(i+1)+'.'+extOf(x.mime));writeFileSync(f,Buffer.from(x.data,'base64'));return f}):[]
  const args=cliArgs(m.kind,{model:m.model,dir,out,images})
  const res=await new Promise((ok,bad)=>{
   let stdout='',stderr='',done=false,timer
   let child
   // A program that cannot even start (e.g. EINVAL for a wrapper script) is a command-line problem, not the network.
   try{child=spawn(plan.file,[...plan.pre,...args],{cwd:dir,env:cliEnv(env),shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']})}
   catch(e){return bad(e?.code==='ENOENT'?aiError('cli-missing'):aiError('cli','命令行启动不了（'+(e?.code||'未知原因')+'）'))}
   const finish=(fn,v)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);fn(v)}
   const abort=()=>{try{child.kill('SIGKILL')}catch{};finish(bad,aiError('timeout'))}
   timer=setTimeout(abort,timeout)
   signal?.addEventListener('abort',abort,{once:true})
   if(signal?.aborted)abort()
   child.on('error',e=>finish(bad,e?.code==='ENOENT'?aiError('cli-missing'):aiError('cli',e?.code||'')))
   child.stdout.on('data',b=>{if(stdout.length<MAX_BODY)stdout+=b})
   child.stderr.on('data',b=>{if(stderr.length<20000)stderr+=b})
   child.on('close',code=>finish(ok,{code,stdout,stderr}))
   child.stdin.on('error',()=>{})
   child.stdin.end(flatten(input))
  })
  if(res.code!==0){
   const t=(res.stderr+res.stdout).toLowerCase()
   if(/log ?in|logged|auth|unauthori|credential|登录/.test(t))throw aiError('cli-login')
   if(/quota|usage limit|rate limit|额度/.test(t))throw aiError('quota')
   throw aiError('cli','退出码 '+res.code)
  }
  let text=''
  if(m.kind==='cli-claude'){
   try{const v=JSON.parse(res.stdout);if(v.is_error)throw aiError(/log ?in|auth/i.test(v.result||'')?'cli-login':'cli',v.result);text=String(v.result||'')}
   catch(e){if(e instanceof AIError)throw e;text=res.stdout}
  }else{
   try{text=readFileSync(out,'utf8')}catch{text=res.stdout}
  }
  return {text,finish:'',model:m.model||m.kind,usage:null}
 }finally{rmSync(dir,{recursive:true,force:true})}
}
// The single entry point. Returns {text, truncated, notice, model, usage, ms}. Never throws a raw error.
export async function send(m,input,opts={}){
 const start=Date.now()
 let images=(input.images||[]).filter(x=>x&&typeof x.data==='string'&&/^image\/(jpeg|png|webp|gif)$/.test(x.mime))
 let notice=''
 const vision=m.kind==='cli-codex'||m.kind!=='cli-claude'&&m.vision===true
 if(images.length&&!vision){notice='这个模型看不了图，这次只发了文字';images=[]}
 const call={...input,images}
 if(notice)call.system=(call.system||'')+'\n本次没有提供图片。不得声称看过图片。'
 let out
 try{out=m.kind.startsWith('cli-')?await cli(m,call,opts):await http(m,call,opts)}
 catch(e){if(e instanceof AIError)throw e;throw aiError('network',e?.code||'')}
 let text=String(out.text||'')
 if(!text.trim())throw aiError('empty',out.finish==='length'||out.finish==='max_tokens'?'输出长度不够，被截断了':'')
 const truncated=text.length>MAX_TEXT||out.finish==='length'||out.finish==='max_tokens'
 if(text.length>MAX_TEXT)text=text.slice(0,MAX_TEXT)
 return {text,truncated,notice,model:out.model||m.model,usage:out.usage,ms:Date.now()-start,images:images.length}
}
// Model list for the settings page. OpenAI shape {data:[{id}]}, Ollama {models:[{name}]}.
export async function listModels(m,{key='',fetch:f=fetch,path=''}={}){
 const p=path||(m.kind==='anthropic'?'/v1/models':m.kind==='ollama'?'/api/tags':'/models')
 const url=endpoint(m.baseUrl,p.split('?')[0],{...Object.fromEntries(new URLSearchParams(p.split('?')[1]||'')),...(m.query||{})})
 const headers={...safeHeaders(m.headers)}
 if(key){if(m.kind==='anthropic')headers['x-api-key']=key;else headers.Authorization='Bearer '+key}
 if(m.kind==='anthropic')headers['anthropic-version']=ANTHROPIC_VERSION
 let r
 try{r=await f(url,{headers,redirect:'error',signal:AbortSignal.timeout(20000)})}
 catch(e){throw e?.name==='TimeoutError'?aiError('timeout'):aiError('network',e?.cause?.code||'')}
 const text=await readCapped(r)
 if(!r.ok)throw classify(r.status,text)
 let v;try{v=JSON.parse(text)}catch{throw aiError('server','回答不是有效的格式')}
 const ids=(v.data||v.models||[]).map(x=>x?.id||x?.name||x?.model).filter(x=>typeof x==='string')
 return [...new Set(ids)].slice(0,300)
}
// Legacy strict path (practice-api): static model files with protocol chat|ollama and a full endpoint URL.
export async function callProvider(m,prompt,request=fetch){
 const kind=m.protocol==='ollama'?'ollama':'openai'
 const key=m.keyEnv?process.env[m.keyEnv]:''
 if(m.keyEnv&&!key)throw aiError('key','未配置密钥')
 const out=await send({kind,endpoint:m.url,model:m.model,timeoutSec:m.timeoutSec||180},{messages:[{role:'user',content:prompt}]},{key,fetch:request})
 return out.text
}
