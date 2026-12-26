// Platform AI (outbound): model settings, key storage, purpose routing, calls, limits, cache and audit.
// Settings and keys live in the data folder as owner-only files (never in a table, snapshot, backup or export).
// Calls never hold a space write lock and never write business data: results are drafts returned to the page.
import {readFileSync,writeFileSync,renameSync,chmodSync,existsSync,statSync} from 'node:fs'
import {join,isAbsolute} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {AIPrompt} from './ai-prompt.mjs'
import {Owner} from './owner.mjs'
import {deployPrompt,validAdvice} from './managed-policy.mjs'
import {modelRequest} from './agent/planning.mjs'
import {send,listModels,detectCli,hostOf,needsConsent,isLocalHost,endpoint,KINDS,AIError} from './transport.mjs'
import {fail} from './http.mjs'
import {Dispatch} from './dispatch.mjs'
import {UPLOAD,sniffImage} from './attachments.mjs'
export const CONFIG_FILE='ai-config.json',KEYS_FILE='ai-keys.json'
// Addresses checked against each vendor's own documentation on 2026-12-20. `list` is only set where the
// vendor documents a model-list endpoint; elsewhere the owner types the model name shown in the console.
export const PRESETS=[
 {id:'deepseek',name:'DeepSeek',kind:'openai',baseUrl:'https://api.deepseek.com',list:'/models',models:['deepseek-flash','deepseek-v4-pro'],site:'platform.deepseek.com'},
 {id:'dashscope',name:'通义千问（阿里云百炼）',kind:'openai',baseUrl:'https://dashscope.aliyuncs.com/compatible-mode/v1',list:'',models:[],site:'bailian.console.aliyun.com',note:'阿里云建议改用控制台里业务空间专属的地址：https://业务空间ID.cn-beijing.maas.aliyuncs.com/compatible-mode/v1，旧地址仍可用。模型名照控制台填写'},
 {id:'ark',name:'豆包（火山方舟）',kind:'openai',baseUrl:'https://ark.cn-beijing.volces.com/api/v3',list:'',models:[],site:'console.volcengine.com/ark',note:'模型名填控制台里已开通的模型 ID 或接入点 ID'},
 {id:'kimi',name:'Kimi（月之暗面）',kind:'openai',baseUrl:'https://api.moonshot.cn/v1',list:'',models:['kimi-k3.1-pro','kimi-k3'],site:'platform.kimi.com'},
 {id:'zhipu',name:'智谱 GLM',kind:'openai',baseUrl:'https://open.bigmodel.cn/api/paas/v4',list:'',models:['glm-5.4','glm-5.3-flash'],site:'open.bigmodel.cn',note:'glm-5.3-flash 支持看图，选它时可以勾上「能看图」'},
 {id:'siliconflow',name:'硅基流动',kind:'openai',baseUrl:'https://api.siliconflow.cn/v1',list:'/models?sub_type=chat',models:[],site:'cloud.siliconflow.cn'},
 {id:'openai',name:'OpenAI',kind:'openai',baseUrl:'https://api.openai.com/v1',list:'/models',models:[],site:'platform.openai.com'},
 {id:'anthropic',name:'Claude（Anthropic 接口）',kind:'anthropic',baseUrl:'https://api.anthropic.com',list:'/v1/models',models:['claude-opus-5-5','claude-sonnet-5-5','claude-haiku-5-5','claude-fable-5-2'],vision:true,site:'platform.claude.com'},
 {id:'ollama',name:'本机模型（Ollama）',kind:'ollama',baseUrl:'http://127.0.0.1:11434',list:'/api/tags',models:[],keyless:true,note:'先在这台电脑上安装并打开 Ollama。数据不出这台电脑。内容长时工作台会请它用更大的上下文，更吃内存；内存小的电脑请选小一点的模型'},
 {id:'custom',name:'其他兼容 OpenAI 的服务',kind:'openai',baseUrl:'',list:'/models',models:[]},
 {id:'cli-claude',name:'Claude 订阅（本机 Claude Code）',kind:'cli-claude',baseUrl:'',list:'',models:['opus','sonnet'],keyless:true,note:'用这台电脑上已登录的 Claude Code。没装的话：先安装 Claude Code，在终端里运行一次 claude 按提示登录'},
 {id:'cli-codex',name:'ChatGPT 订阅（本机 Codex）',kind:'cli-codex',baseUrl:'',list:'',models:[],vision:true,keyless:true,note:'用这台电脑上已登录的 Codex 命令行（ChatGPT 桌面版自带）。没登录的话：在终端里运行一次 codex 按提示登录。工作台启动它时已关掉执行命令和联网搜索，但这些开关没有在每个版本上核实过；万一不认，Codex 可能会自己读这台电脑上的文件。导入聊天这类内容不确定的活，更稳妥的是选 Claude 订阅或本机模型'}
]
const TTL={brief:6*36e5}
// Who does the AI work (SPEC2 3.1): 'mine' = the boss's own AI through 待处理 or copy and paste, 'builtin' = the built-in
// model right away (an extra), 'off' = rules only. Stored as a server setting; 'builtin' without a usable model runs as 'mine'.
export const AI_MODES=['mine','builtin','off']
export function effectiveMode(set,available){
 if(set==='off')return 'off'
 if(set==='mine')return 'mine'
 if(set==='builtin')return available?'builtin':'mine'
 return available?'builtin':'mine'
}
const mask=k=>k?'••••'+(k.length>=8?k.slice(-4):''):''
const isPurpose=p=>AIPrompt.purposes.includes(p)
function atomic(file,data){
 const tmp=file+'.'+randomBytes(4).toString('hex')+'.tmp'
 writeFileSync(tmp,JSON.stringify(data,null,1),{mode:0o600})
 renameSync(tmp,file);try{chmodSync(file,0o600)}catch{}
}
function readJSON(file,fallback){
 try{try{chmodSync(file,0o600)}catch{};return JSON.parse(readFileSync(file,'utf8'))}catch{return fallback}
}
// Can this model look at pictures? Declared in settings (vision), Codex CLI always, Claude CLI never (no image input).
export const cliModelOk=v=>/^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,119}$/.test(String(v||''))
export const seesImages=m=>!!m&&(m.kind==='cli-codex'||m.kind!=='cli-claude'&&m.vision===true)
const picName=/\.(?:png|jpe?g|webp|gif)$/i
// Picture attachments handed back for one work item (every reply file that is a picture, newest reply first).
export function replyPictures(s,ref){
 const [kind,id]=String(ref||'').split(':')
 const work=Dispatch.state(s).work
 const x=kind==='work'?work.find(w=>w.id===id):kind==='task'?work.find(w=>w.task===id&&w.submission&&w.status!=='closed')||work.find(w=>w.task===id&&w.submission):null
 return Dispatch.files(x?.submission).filter(f=>picName.test(f.name||'')).map(f=>f.id)
}
// Picture budget for one call (API-6, AI-11): at most UPLOAD.images pictures, each at most UPLOAD.image bytes,
// all together at most UPLOAD.imagesBytes. Pure; returns what is sent and a plain note about what was left out.
export function pictureBudget(list,{count=UPLOAD.images,each=UPLOAD.image,total=UPLOAD.imagesBytes}={}){
 const sent=[];let bytes=0,big=0,over=0
 for(const x of list){
  const n=x.size??Math.floor((x.data?.length||0)*3/4)
  if(n>each){big++;continue}
  if(sent.length>=count||bytes+n>total){over++;continue}
  sent.push(x);bytes+=n
 }
 const notes=[]
 if(over)notes.push('一共 '+(sent.length+over+big)+' 张图，这次只看了前 '+sent.length+' 张')
 if(big)notes.push(big+' 张图超过 '+Math.round(each/1048576)+' MB，没有发')
 return {sent,bytes,skipped:over+big,notice:notes.join('；')}
}
export function createAI({store,log=null,fetch:f=globalThis.fetch,spawn,env=process.env,retryDelay=1500,now=()=>Date.now(),SkillHints=null}){
 const folder=store.folder,cfgFile=join(folder,CONFIG_FILE),keyFile=join(folder,KEYS_FILE)
 store.table({name:'ai_audit',kind:'meta',sql:"CREATE TABLE IF NOT EXISTS ai_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,day TEXT NOT NULL,space TEXT NOT NULL,purpose TEXT NOT NULL,model_id TEXT NOT NULL,model TEXT NOT NULL,host TEXT NOT NULL,chars_in INTEGER NOT NULL,chars_out INTEGER NOT NULL,images INTEGER NOT NULL DEFAULT 0,ms INTEGER NOT NULL,ok INTEGER NOT NULL,code TEXT NOT NULL DEFAULT '',cached INTEGER NOT NULL DEFAULT 0)",after:['CREATE INDEX IF NOT EXISTS ai_audit_day ON ai_audit(day,purpose)']})
 // ref: where the input came from (e.g. a chat import part), so deleting that import also drops its cached answers.
 store.table({name:'ai_cache',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS ai_cache(key TEXT PRIMARY KEY,at INTEGER NOT NULL,space TEXT NOT NULL,purpose TEXT NOT NULL,result TEXT NOT NULL)',columns:{ref:"TEXT NOT NULL DEFAULT ''"}})
 const db=store.db
 const blank=()=>({version:1,models:[],routes:{},consents:{},limits:{},default:''})
 let cfg={...blank(),...readJSON(cfgFile,{})}
 const keys=()=>readJSON(keyFile,{})
 const save=()=>atomic(cfgFile,cfg)
 const saveKeys=k=>atomic(keyFile,k)
 let SH=SkillHints||globalThis.SkillHints||null,shTried=!!SH
 async function skillHints(){
  if(!shTried){shTried=true;try{const m=await import('./skill-hints.mjs');SH=m.SkillHints||null}catch{}}
  return SH
 }
 // ---------- settings ----------
 const pub=m=>{
  const k=keys()[m.id]||{}
  return {...m,host:hostOf(m),local:!needsConsent(m),consented:!needsConsent(m)||!!cfg.consents[hostOf(m)],key:mask(k.key||''),hasKey:!!k.key,headers:Object.fromEntries(Object.keys(k.headers||{}).map(n=>[n,mask(k.headers[n])])),cliFound:m.kind.startsWith('cli-')?!!(m.cliPath||detectCli(m.kind,env)):undefined}
 }
 const byId=id=>{const m=cfg.models.find(x=>x.id===id);if(!m)throw fail(404,'找不到这个模型，请刷新');return m}
 const str=(v,n,label)=>{if(v===undefined||v===null)return '';if(typeof v!=='string'||v.length>n)throw fail(400,label+'太长或格式不对');return v.trim()}
 function pairs(v,label){
  if(v==null||v==='')return {}
  if(typeof v!=='object'||Array.isArray(v))throw fail(400,label+'格式不对')
  const out={}
  for(const [k,x] of Object.entries(v)){
   if(!/^[A-Za-z0-9_.-]{1,60}$/.test(k)||typeof x!=='string'||x.length>500||/[\r\n]/.test(x))throw fail(400,label+'「'+String(k).slice(0,20)+'」格式不对')
   if(label==='请求头'&&/^(host|content-length|content-type|connection|transfer-encoding)$/i.test(k))throw fail(400,'请求头「'+k+'」不能自定义')
   out[k]=x
  }
  if(Object.keys(out).length>10)throw fail(400,label+'最多 10 项')
  return out
 }
 function checkModelInput(v){
  // A deployment card must never be stored as a customer model credential or forwarded to a provider.
  if(/WB1-[SD]-[a-f0-9]{24}-/i.test(JSON.stringify(v)))throw fail(400,'这是工作台的卡密，请在「设置 → 部署与授权」中激活。这里仅填写自己的模型凭证。')
 }
 function shape(v,old={}){
  checkModelInput(v)
  const kind=v.kind??old.kind
  if(!KINDS.includes(kind))throw fail(400,'请选择接入类型')
  const m={id:old.id,name:str(v.name??old.name,40,'名称')||PRESETS.find(p=>p.id===(v.preset??old.preset))?.name||kind,kind,preset:str(v.preset??old.preset??'',30,'预设'),
   baseUrl:str(v.baseUrl??old.baseUrl??'',300,'地址'),model:str(v.model??old.model??'',120,'模型名'),query:pairs(v.query??old.query,'查询参数'),
   vision:!!(v.vision??old.vision),stream:!!(v.stream??old.stream),timeoutSec:Math.round(Number(v.timeoutSec??old.timeoutSec??(kind.startsWith('cli-')?180:120))),maxTokens:Math.round(Number(v.maxTokens??old.maxTokens??0)),
   cliPath:str(v.cliPath??old.cliPath??'',400,'命令行位置'),created:old.created||new Date(now()).toISOString()}
  if(!(m.timeoutSec>=5&&m.timeoutSec<=1800))throw fail(400,'超时请填 5 到 1800 秒')
  if(!(m.maxTokens>=0&&m.maxTokens<=128000))throw fail(400,'输出长度请填 0 到 128000')
  if(kind.startsWith('cli-')){
   m.baseUrl=''
   // The model name becomes one command-line argument: it must never look like an option (-x, --flag).
   if(m.model&&!cliModelOk(m.model))throw fail(400,'命令行的模型名只能用字母、数字和 . _ : / -，并且不能以 - 开头')
   if(m.cliPath&&!(isAbsolute(m.cliPath)&&existsSync(m.cliPath)&&statSync(m.cliPath).isFile()))throw fail(400,'命令行位置要填完整路径，并且这个文件要存在')
  }else{
   if(!m.baseUrl)throw fail(400,'请填写服务地址')
   try{endpoint(m.baseUrl,'')}catch(e){throw fail(400,e.message)}
   if(!m.model)throw fail(400,'请填写模型名，可以点「获取模型列表」')
  }
  return m
 }
 function storeSecrets(id,v){
  const k=keys(),cur=k[id]||{}
  if(typeof v.key==='string'&&v.key.trim()){if(v.key.length>400||/[\r\n\s]/.test(v.key.trim()))throw fail(400,'密钥格式不对');cur.key=v.key.trim()}
  if(v.clearKey===true)delete cur.key
  if(v.headers!==undefined){
   const h=pairs(v.headers,'请求头'),old=cur.headers||{}
   // A masked value sent back unchanged keeps the stored secret.
   cur.headers=Object.fromEntries(Object.entries(h).map(([n,x])=>[n,/^••••/.test(x)&&old[n]?old[n]:x]))
  }
  k[id]=cur;saveKeys(k)
 }
 function addModel(v){
  if(!v||typeof v!=='object')throw fail(400,'请求内容格式不对')
  if(cfg.models.length>=20)throw fail(400,'最多保存 20 个模型')
  const preset=PRESETS.find(p=>p.id===v.preset)
  const m=shape({...(preset?{kind:preset.kind,baseUrl:preset.baseUrl,vision:!!preset.vision}:{}),...v})
  m.id='m_'+randomBytes(5).toString('hex')
  storeSecrets(m.id,v)
  cfg.models.push(m);if(!cfg.default)cfg.default=m.id
  save()
  log?.info('ai-model',{op:'add',kind:m.kind,host:hostOf(m)})
  return pub(m)
 }
 function editModel(id,v){
  const old=byId(id),m=shape(v||{},old)
  m.id=old.id
  storeSecrets(id,v||{})
  cfg.models[cfg.models.indexOf(old)]=m
  save()
  return pub(m)
 }
 function removeModel(id){
  byId(id)
  cfg.models=cfg.models.filter(m=>m.id!==id)
  for(const [p,x] of Object.entries(cfg.routes))if(x===id)delete cfg.routes[p]
  if(cfg.default===id)cfg.default=cfg.models[0]?.id||''
  const k=keys();delete k[id];saveKeys(k);save()
 }
 function setRoutes(v){
  const routes={}
  for(const [p,id] of Object.entries(v?.routes||{})){
   if(!isPurpose(p))throw fail(400,'不认识这个用途')
   if(id){byId(id);routes[p]=id}
  }
  cfg.routes=routes
  if(v?.default!==undefined){if(v.default)byId(v.default);cfg.default=v.default||cfg.models[0]?.id||''}
  save()
 }
 function setLimits(v){
  const out={}
  for(const [p,x] of Object.entries(v?.limits||{})){
   if(!isPurpose(p))throw fail(400,'不认识这个用途')
   const calls=Math.round(Number(x?.calls)),chars=Math.round(Number(x?.chars))
   if(!(calls>=0&&calls<=5000&&chars>=0&&chars<=20000000))throw fail(400,'上限请填合理的数字')
   out[p]={calls,chars}
  }
  cfg.limits=out;save()
 }
 function consent(v){
  const host=String(v?.host||'').toLowerCase()
  // pending: the boss is filling in a new model and pressed 获取模型列表 before saving it.
  const pending=v?.pending===true&&v.allow!==false&&/^([a-z0-9-]+\.)*[a-z0-9-]+$/.test(host)&&!isLocalHost(host)
  if(!pending&&!cfg.models.some(m=>needsConsent(m)&&hostOf(m)===host))throw fail(400,'没有用到这个地址的模型')
  if(v.allow===false)delete cfg.consents[host]
  else cfg.consents[host]={at:new Date(now()).toISOString()}
  save()
  log?.info('ai-consent',{host,allow:v.allow!==false})
  return consents()
 }
 const consents=()=>Object.entries(cfg.consents).map(([host,x])=>({host,at:x.at}))
 const limitOf=p=>({...AIPrompt.limits[p],...(cfg.limits[p]||{})})
 function usage(day){
  const rows=db.prepare('SELECT purpose,COUNT(*) AS calls,COALESCE(SUM(chars_in),0) AS chars FROM ai_audit WHERE day=? AND cached=0 GROUP BY purpose').all(day)
  const today=Object.fromEntries(AIPrompt.purposes.map(p=>{const r=rows.find(x=>x.purpose===p);return [p,{calls:Number(r?.calls||0),chars:Number(r?.chars||0),limit:limitOf(p)}]}))
  const month=db.prepare('SELECT COUNT(*) AS calls,COALESCE(SUM(chars_in),0) AS chars,COALESCE(SUM(ok),0) AS ok FROM ai_audit WHERE day>=? AND cached=0').get(day.slice(0,8)+'01')
  const cached=db.prepare('SELECT COUNT(*) AS n FROM ai_audit WHERE day=? AND cached=1').get(day).n
  const recent=db.prepare('SELECT at,purpose,model,host,chars_in,chars_out,images,ms,ok,code,cached FROM ai_audit ORDER BY id DESC LIMIT 20').all().map(r=>({at:new Date(r.at).toISOString(),purpose:r.purpose,model:r.model,host:r.host,charsIn:r.chars_in,charsOut:r.chars_out,images:r.images,ms:r.ms,ok:!!r.ok,code:r.code,cached:!!r.cached}))
  return {today,month:{calls:Number(month.calls),chars:Number(month.chars),ok:Number(month.ok)},cachedToday:Number(cached),recent}
 }
 const pick=p=>cfg.models.find(m=>m.id===cfg.routes[p])||cfg.models.find(m=>m.id===cfg.default)||cfg.models[0]||null
 function mode(){
  const set=store.setting?.('ai.mode','')||''
  const available=cfg.models.length>0
  return {mode:effectiveMode(AI_MODES.includes(set)?set:'',available),set:AI_MODES.includes(set)?set:'',builtin:available}
 }
 function setMode(v){
  const m=v?.mode
  if(!AI_MODES.includes(m))throw fail(400,'AI 方式只能是「我的 AI 来做」「内置 AI 自动做」或「先不用 AI」')
  store.setSetting('ai.mode',m)
  log?.info('ai-mode',{mode:m})
  return mode()
 }
 function status(){
  const purposes=Object.fromEntries(AIPrompt.purposes.map(p=>{const m=pick(p);return [p,m?{model:m.name,kind:m.kind,host:hostOf(m),local:!needsConsent(m),consented:!needsConsent(m)||!!cfg.consents[hostOf(m)]}:null]}))
  const md=mode()
  return {available:cfg.models.length>0,purposes,labels:AIPrompt.labels,mode:md.mode,modeSet:md.set}
 }
 function overview(day){
  return {models:cfg.models.map(pub),routes:cfg.routes,default:cfg.default,consents:consents(),limits:Object.fromEntries(AIPrompt.purposes.map(p=>[p,limitOf(p)])),usage:usage(day),purposes:AIPrompt.purposes.map(p=>({id:p,label:AIPrompt.labels[p],sends:AIPrompt.sends[p]}))}
 }
 function presets(){
  return {presets:PRESETS,cli:{'cli-claude':detectCli('cli-claude',env),'cli-codex':detectCli('cli-codex',env)}}
 }
 // ---------- calls ----------
 function gate(m){
  if(needsConsent(m)&&!cfg.consents[hostOf(m)]){
   const host=hostOf(m)
   throw fail(409,'第一次把内容发到 '+host+' 之前，需要你在电脑上同意一次',{code:'consent',needConsent:{host,model:m.name}})
  }
 }
 function audit(row){
  db.prepare('INSERT INTO ai_audit(at,day,space,purpose,model_id,model,host,chars_in,chars_out,images,ms,ok,code,cached) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(now(),row.day,row.space,row.purpose,row.m.id,String(row.model||row.m.model||row.m.kind).slice(0,120),hostOf(row.m),row.charsIn|0,row.charsOut|0,row.images|0,row.ms|0,row.ok?1:0,row.code||'',row.cached?1:0)
 }
 const providerError=e=>e instanceof AIError?fail(502,e.message,{code:e.code}):fail(502,'模型没有给出可用的回答',{code:'server'})
 const secretsOf=m=>{const k=keys()[m.id]||{};return {key:k.key||'',headers:k.headers||{}}}
 const live=(m,sec)=>({...m,headers:sec.headers})
 // Bound separately from general questions. No project contents, business context or tools enter this call.
 function deployModel(){
  const m=pick('ask')
  if(!m||mode().mode!=='builtin'||!['openai','ollama','anthropic'].includes(m.kind))return null
  try{gate(m)}catch{return null}
  return {name:m.name,host:hostOf(m),stamp:createHash('sha256').update(JSON.stringify([m.id,m.baseUrl,m.kind,m.model])).digest('hex')}
 }
 function deploy(facts,stamp,day,signal){
  return typedChoice({messages:deployPrompt(facts),accept:a=>validAdvice('deploy',facts,a)},stamp,day,signal)
 }
 function agentChoice(purpose,input,stamp,day,signal){
  return typedChoice(modelRequest(purpose,input),stamp,day,signal)
 }
 async function typedChoice({messages,accept},stamp,day,signal){
  const selected=deployModel()
  if(!selected||stamp!==selected.stamp)throw fail(409,'模型设置或同意状态已变化，请重新检查')
  const m=pick('ask'),purpose='ask',space='private',lim=limitOf(purpose),used=usage(day).today[purpose]
  const [system,user]=messages,charsIn=system.content.length+user.content.length
  if(used.calls+1>lim.calls||used.chars+charsIn>lim.chars)throw fail(429,'今天的提问额度已用完，可改用本机规则')
  const sec=secretsOf(m)
  let out
  try{
   out=await send({...live(m,sec),timeoutSec:35},{system:system.content,messages:[user],maxTokens:160},{key:sec.key,fetch:f,retryOnce:false,signal})
   const a=JSON.parse(out.text.trim())
   if(out.truncated||!accept(a))throw Error('format')
   audit({day,space,purpose,m,charsIn,charsOut:out.text.length,ms:out.ms,ok:true})
   return a.route
  }catch{
   audit({day,space,purpose,m,charsIn,ms:out?.ms||0,ok:false,code:'deployment'})
   throw fail(409,'所选模型未返回有效动作。已停止请求，可改用本机规则')
  }
 }
 async function test(id,day){
  const m=byId(id);gate(m)
  const sec=secretsOf(m)
  try{
   const out=await send(live(m,sec),{system:'这是一次连接测试。',messages:[{role:'user',content:'请只回复两个字：好的'}],maxTokens:m.kind==='anthropic'?64:undefined},{key:sec.key,fetch:f,spawn,env,retryDelay})
   audit({day,space:'-',purpose:'test',m,model:out.model,charsIn:20,charsOut:out.text.length,ms:out.ms,ok:true})
   return {ok:true,ms:out.ms,reply:out.text.slice(0,80),model:out.model||m.model}
  }catch(e){
   audit({day,space:'-',purpose:'test',m,charsIn:20,ms:0,ok:false,code:e.code||'server'})
   throw providerError(e)
  }
 }
 async function list(v){
  checkModelInput(v)
  let m,sec
  if(v?.id){m=byId(v.id);sec=secretsOf(m);if(v.key)sec={...sec,key:String(v.key).trim()}}
  else{
   const preset=PRESETS.find(p=>p.id===v?.preset)
   m=shape({...(preset?{kind:preset.kind,baseUrl:preset.baseUrl}:{}),...v,model:v.model||'-'})
   sec={key:typeof v.key==='string'?v.key.trim():'',headers:pairs(v.headers,'请求头')}
  }
  if(m.kind.startsWith('cli-'))throw fail(400,'命令行订阅不需要获取列表，模型名可以不填')
  const preset=PRESETS.find(p=>p.id===m.preset)
  if(needsConsent(m)&&!cfg.consents[hostOf(m)]){
   const host=hostOf(m)
   throw fail(409,'获取列表要先连到 '+host+'，需要你同意一次',{code:'consent',needConsent:{host,model:m.name}})
  }
  try{return {models:await listModels(live(m,sec),{key:sec.key,fetch:f,path:preset?.list||''})}}
  catch(e){throw providerError(e)}
 }
 const inflight=new Map()
 // Pictures for one call: explicit ones first (uploaded data or attachment ids), then the work item's
 // reply pictures. Only read when the chosen model can see pictures.
 function images(space,v,files){
  const list=[]
  for(const x of Array.isArray(v)?v.slice(0,12):[]){
   if(x?.file){files.unshift(x.file);continue}
   if(typeof x?.data!=='string'||x.data.length>7e6||!/^image\/(jpeg|png|webp|gif)$/.test(x.mime))throw fail(400,'图片只支持 jpg、png、webp，单张 5 MB 以内')
   list.push({mime:x.mime,data:x.data})
  }
  for(const id of [...new Set(files)].slice(0,12)){
   if(typeof id!=='string'||!/^blob_[A-Za-z0-9_-]+$/.test(id))continue
   const row=db.prepare('SELECT bytes FROM files WHERE id=? AND space=?').get(id,space)
   if(!row)continue
   const b=Buffer.from(row.bytes),mime=sniffImage(b)
   if(mime)list.push({mime,size:b.length,read:()=>b.toString('base64')})
  }
  const r=pictureBudget(list)
  return {images:r.sent.map(x=>({mime:x.mime,data:x.data??x.read()})),notice:r.notice}
 }
 async function run(space,v,{day}){
  if(!v||typeof v!=='object')throw fail(400,'请求内容格式不对')
  const purpose=v.purpose
  if(!isPurpose(purpose))throw fail(400,'不认识这个用途')
  const input=v.input
  const text=typeof input==='string'?input:typeof input?.text==='string'?input.text:''
  const max=purpose==='extract'?40000:purpose==='draft'?6000:4000
  if(text.length>max)throw fail(400,'内容太长了，这一项最多 '+max+' 字。可以分几次发')
  if(['parse','ask','extract','draft'].includes(purpose)&&!text.trim())throw fail(400,'请先写点内容')
  if(purpose==='review'&&typeof input?.ref!=='string')throw fail(400,'请选择要验收的事')
  const s=store.get(space,day)
  // Rules first (AI-16): a sentence the rules fully understand never costs a call.
  if(purpose==='parse'&&v.ruleFirst!==false){
   const r=Owner.infer(s,text,day)
   if(r.owner&&r.due&&!r.issue&&!r.unknown?.length)return {text:r.summary,data:{route:'task',owner:r.owner,ownerName:r.owner==='self'?'老板自己':s.people.find(p=>p.id===r.owner)?.name||'',project:r.project,projectName:s.projects.find(p=>p.id===r.project)?.name||'',due:r.due,title:r.title,body:text,note:r.note||''},model:'规则',ms:0,rule:true,draft:true,purpose}
  }
  const md=mode()
  if(md.set&&md.mode!=='builtin')throw fail(409,md.mode==='off'?'现在设成先不用 AI，这一步按规则处理。要用 AI 可以在设置的「AI」里改':'现在设成由你的 AI 来做：这件事已经可以放进「待处理」，或者复制给你的 AI',{code:'mode',mode:md.mode})
  const m=pick(purpose)
  if(!m)throw fail(400,'接上 AI 后可以自动处理这一步。可以在设置的「内置 AI」里添加',{code:'none'})
  gate(m)
  let built
  const files=[]
  if(purpose==='review'){try{files.push(...replyPictures(s,input.ref),...AIPrompt.reviewData(s,input.ref).files)}catch(e){throw fail(400,e.message)}}
  if(purpose==='ask'&&typeof input?.ref==='string')files.push(...replyPictures(s,input.ref))
  const wanted=files.length+(Array.isArray(v.images)?v.images.length:0)
  const pics=seesImages(m)&&['review','ask','parse'].includes(purpose)?images(space,v.images,files):{images:[],notice:wanted&&['review','ask','parse'].includes(purpose)?'这个模型看不了图，这次只发了文字。要让 AI 看图，可以在设置里换一个能看图的模型':''}
  const imgs=pics.images
  const masker=v.mask===true?AIPrompt.masker([...AIPrompt.names(s),...(Array.isArray(v.names)?v.names.filter(n=>typeof n==='string').slice(0,200):[])]):null
  try{built=AIPrompt.build(purpose,s,purpose==='review'?{...input,images:imgs.length}:input,{day,SkillHints:await skillHints(),mask:masker})}
  catch(e){throw fail(400,e.message)}
  if(purpose==='ask'&&imgs.length){const last=built.messages.at(-1);last.content+='\n\n附了 '+imgs.length+' 张交回的图片，请结合图片回答。看不清的就说看不清，不要从图上估尺寸。'}
  const lim=limitOf(purpose),used=usage(day).today[purpose]
  if(used.calls+1>lim.calls||used.chars+built.chars>lim.chars)throw fail(429,'今天「'+AIPrompt.labels[purpose]+'」的用量到上限了，明天会恢复。需要的话可以在设置里调高',{code:'limit'})
  const sec=secretsOf(m)
  const key=createHash('sha256').update(JSON.stringify([AIPrompt.version||'',purpose,m.id,m.kind,m.baseUrl,m.model,built.system,built.messages,imgs.map(i=>createHash('sha256').update(i.data).digest('hex')),v.mask===true])).digest('hex')
  const source={kind:'ai',name:'内置 AI · '+m.name,ref:typeof input?.source?.ref==='string'?input.source.ref.slice(0,120):''}
  if(!v.fresh){
   const hit=db.prepare('SELECT at,result FROM ai_cache WHERE key=? AND space=?').get(key,space)
   if(hit&&now()-hit.at<(TTL[purpose]||24*36e5)){
    const r=JSON.parse(hit.result)
    audit({day,space,purpose,m,model:r.model,charsIn:0,charsOut:0,ms:0,ok:true,cached:true})
    return {...r,cached:true}
   }
  }
  if(inflight.has(key))return inflight.get(key)
  const job=(async()=>{
   let out
   try{out=await send(live(m,sec),{system:built.system,messages:built.messages,images:imgs,maxTokens:m.maxTokens||undefined},{key:sec.key,fetch:f,spawn,env,retryDelay})}
   catch(e){
    audit({day,space,purpose,m,charsIn:built.chars,images:imgs.length,ms:0,ok:false,code:e.code||'server'})
    log?.warn('ai-call',{purpose,kind:m.kind,host:hostOf(m),code:e.code||'server'})
    throw providerError(e)
   }
   let parsed
   try{parsed=AIPrompt.parseOutput(purpose,out.text,s,{refs:built.refs,source,day,expect:built.expect})}
   catch{
    audit({day,space,purpose,m,model:out.model,charsIn:built.chars,charsOut:out.text.length,images:out.images,ms:out.ms,ok:false,code:'format'})
    throw fail(502,'AI 的回答格式不对，没能读懂。可以再试一次，或者先按规则处理',{code:'format'})
   }
   if(masker){parsed.text=masker.restore(parsed.text);parsed.data=masker.restore(parsed.data)}
   const notice=[pics.notice,out.notice,out.truncated&&'回答太长，只保留了前面一部分'].filter(Boolean).join('；')
   const result={purpose,text:parsed.text,data:parsed.data,model:m.name+(out.model?' · '+String(out.model).slice(0,60):''),ms:out.ms,notice,draft:true,hints:built.hints.map(h=>({id:h.id,title:h.title})),sources:built.sources||[],images:out.images}
   audit({day,space,purpose,m,model:out.model,charsIn:built.chars,charsOut:out.text.length,images:out.images,ms:out.ms,ok:true})
   note(space,day,purpose,input,result,m)
   db.prepare('INSERT INTO ai_cache(key,at,space,purpose,result,ref) VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at,result=excluded.result,ref=excluded.ref').run(key,now(),space,purpose,JSON.stringify(result),source.ref)
   db.prepare('DELETE FROM ai_cache WHERE at<?').run(now()-2*864e5)
   return result
  })()
  inflight.set(key,job)
  try{return await job}finally{inflight.delete(key)}
 }
 // Brief and review drafts are kept as 「AI 起草」 notes (state.aiNotes via the ai-note command), the same place the
 // boss's own AI writes them, so every mode shows them alike. A review note keeps the same fields as parseBack:
 // text = the opinion for the boss, reason = what to change when it suggests 退回 (the draft message to the colleague).
 function note(space,day,purpose,input,result,m){
  if(purpose!=='brief'&&purpose!=='review')return
  const key=purpose==='brief'?day:String(input?.ref||'')
  if(!key||!result.text)return
  const d=result.data||{},reasons=Array.isArray(d.reasons)?d.reasons.filter(x=>typeof x==='string'):[]
  const verdict=['pass','return'].includes(d.verdict)?d.verdict:''
  const text=purpose==='review'?(reasons.join('；')||String(result.text)):String(result.text)
  const c={type:'ai-note',kind:purpose,key,text:text.slice(0,4000),by:'内置 AI · '+m.name,at:new Date(now()).toISOString(),...(purpose==='brief'&&d.first?{first:d.first}:{}),...(purpose==='review'&&verdict?{suggest:verdict,...(verdict==='return'?{reason:String(d.draft||reasons.join('；')).slice(0,500)}:{})}:{})}
  try{store.apply(space,c,{on:day,actor:'ai:'+purpose,via:'内置 AI',label:'内置 AI'})}catch(e){log?.warn?.('ai-note',{msg:String(e?.message||'').slice(0,160)})}
 }
 const reload=()=>{cfg={...blank(),...readJSON(cfgFile,{})}}
 return {mode,setMode,presets,overview,status,deploy,deployModel,agentChoice,addModel,editModel,removeModel,setRoutes,setLimits,consent,consents,usage,test,list,run,reload,files:{config:cfgFile,keys:keyFile}}
}
// Registers the /api/v1/ai/* routes. Settings are admin-only (this computer or the installation key);
// running a purpose is a business call. Also hardens the older /api/v1/draft route (preview + per-job guard).
export function register(routes,{store,logger=null,engine=null,...opts}){
 const ai=createAI({store,log:logger,...opts})
 const A=(m,p,h,o={})=>routes.add(m,p,{need:'admin',...o},h)
 const B=(m,p,h,o={})=>routes.add(m,p,{need:'business',...o},h)
 B('GET','/api/v1/ai/status',ctx=>ctx.send(200,ai.status()))
 B('POST','/api/v1/ai/run',async ctx=>ctx.send(200,await ai.run(ctx.space,await ctx.json(12*1024*1024),{day:ctx.day})),{space:true})
 A('GET','/api/v1/ai/presets',ctx=>ctx.send(200,ai.presets()))
 A('GET','/api/v1/ai/models',ctx=>ctx.send(200,ai.overview(ctx.day)))
 A('POST','/api/v1/ai/models',async ctx=>ctx.send(201,{model:ai.addModel(await ctx.json(16384))}))
 A('POST','/api/v1/ai/models/:id',async ctx=>ctx.send(200,{model:ai.editModel(ctx.params.id,await ctx.json(16384))}))
 A('DELETE','/api/v1/ai/models/:id',ctx=>{ai.removeModel(ctx.params.id);ctx.send(200,ai.overview(ctx.day))})
 A('POST','/api/v1/ai/models/:id/test',async ctx=>ctx.send(200,await ai.test(ctx.params.id,ctx.day)))
 A('POST','/api/v1/ai/list',async ctx=>ctx.send(200,await ai.list(await ctx.json(16384))))
 A('POST','/api/v1/ai/routes',async ctx=>{ai.setRoutes(await ctx.json(8192));ctx.send(200,ai.overview(ctx.day))})
 A('POST','/api/v1/ai/limits',async ctx=>{ai.setLimits(await ctx.json(8192));ctx.send(200,ai.overview(ctx.day))})
 A('POST','/api/v1/ai/consent',async ctx=>ctx.send(200,{consents:ai.consent(await ctx.json(2048))}))
 A('GET','/api/v1/ai/usage',ctx=>ctx.send(200,ai.usage(ctx.day)))
 A('POST','/api/v1/ai/mode',async ctx=>ctx.send(200,{...ai.setMode(await ctx.json(1024)),...ai.status()}))
 const draft=routes.list.find(r=>r.method==='POST'&&r.path==='/api/v1/draft')
 if(draft&&engine?.draft)draft.handler=async ctx=>ctx.send(200,await engine.draft(ctx.space,await ctx.json(),ctx.ownerDay()))
 return ai
}
