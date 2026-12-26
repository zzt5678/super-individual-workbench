// Built-in AI (内置 AI, the paid extra) in the page: the「AI」settings section and the global Assistant object.
// The choice between 不用 AI / 我的 AI / 内置 AI is drawn by MyAI.modeHTML at the top of the same section.
// Everything the AI returns is a draft: it is prefilled or shown for the owner to check, never written directly.
// Without a server (offline demo) Assistant.available() is false and every AI entry shows a gentle hint instead.
const Assistant=(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
 const online=()=>typeof served!=='undefined'&&!!served&&!(typeof showcase!=='undefined'&&showcase)
 const DRAFT='AI 起草，发出前请看一眼'
 const hints={parse:'接上 AI 后可以自动把这句话拆成负责人、项目和日期',review:'接上 AI 后可以自动对照要求，起草验收意见',brief:'接上 AI 后每天可以帮你排一排先办哪件',ask:'接上 AI 后可以直接问，它会翻记录回答',extract:'接上 AI 后可以从聊天记录里自动找出要办的事',draft:'接上 AI 后可以帮你起草消息和经验'}
 const kindNames={openai:'兼容 OpenAI 的接口','anthropic':'Claude 接口',ollama:'本机模型','cli-claude':'Claude 订阅（命令行）','cli-codex':'ChatGPT 订阅（命令行）'}
 let status=null,lastTry=0,pending=null
 function headers(json){
  const hd={}
  if(typeof localSeat!=='undefined'&&localSeat)hd['X-Studio-Local']='owner-ui'
  else if(typeof token!=='undefined'&&token)hd.Authorization='Bearer '+token
  if(typeof space!=='undefined'&&space)hd['X-Studio-Space']=space
  try{const z=Intl.DateTimeFormat().resolvedOptions().timeZone;if(z&&z.length<=80&&/^[A-Za-z][A-Za-z0-9_.+\/-]*$/.test(z))hd['X-Studio-Time-Zone']=z}catch{}
  if(json)hd['Content-Type']='application/json'
  return hd
 }
 async function call(method,path,body){
  if(!online())throw Error('这个页面没有连着工作台，AI 功能暂时用不了')
  let r
  try{r=await fetch('/api/v1/'+path,{method,headers:headers(body!==undefined),body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'})}
  catch{throw Error('连不上工作台，请检查后再试')}
  let v={};try{v=await r.json()}catch{}
  if(!r.ok){const e=Error(v.error||'请求没有完成');e.status=r.status;e.code=v.code||'';e.needConsent=v.needConsent||null;throw e}
  return v
 }
 async function refresh(){
  if(!online()){status=null;return null}
  lastTry=Date.now()
  // The home page asks before the answer is in: when the AI way or availability changes, it is drawn again.
  const was=status?(status.mode||'')+'|'+!!status.available:''
  pending=pending||call('GET','ai/status').then(v=>{status=v;const now=(v?.mode||'')+'|'+!!v?.available;if(now!==was&&typeof draw==='function'&&typeof s!=='undefined'&&s)setTimeout(()=>{try{draw()}catch{}},0);return v},()=>status=null).finally(()=>pending=null)
  return pending
 }
 function available(){
  if(!online())return false
  if(!status&&Date.now()-lastTry>30000)refresh()
  return !!status?.available
 }
 const ready=()=>online()?(status?Promise.resolve(status):refresh()):Promise.resolve(null)
 // AI 方式 (SPEC2 3.1) as the server keeps it: '' while unknown or on a server that does not say.
 const mode=()=>{if(online()&&!status&&Date.now()-lastTry>30000)refresh();return ['off','mine','builtin'].includes(status?.mode)?status.mode:''}
 async function setMode(m){
  try{await call('POST','ai/mode',{mode:m})}catch(e){throw e.status===404?Error('这台工作台还不能切换 AI 方式，请先更新工作台'):e.status===403?Error('AI 方式只能在所里那台电脑上改'):e}
  await refresh()
  return mode()
 }
 const hint=purpose=>hints[purpose]||'接上 AI 后可以自动起草'
 // First send to an address outside this computer needs one explicit yes (recorded with the host and time).
 async function withConsent(fn,pending=false){
  try{return await fn()}catch(e){
   if(e.code!=='consent'||!e.needConsent)throw e
   const {host,model}=e.needConsent
   if(!await askSure('第一次使用「'+model+'」：这次的内容会发到 '+host+'。\n同意后，以后发往这个地址不再询问，可以在设置的「AI」里撤销。',{ok:'同意并继续'}))throw Error('已取消，没有发送任何内容')
   try{await call('POST','ai/consent',{host,allow:true,...(pending?{pending:true}:{})})}catch(x){throw Error(x.status===403?'请先在电脑上打开设置里的「AI」同意一次，再用手机发送':x.message)}
   return await fn()
  }
 }
 const run=(purpose,input,extra={},quiet=false)=>quiet?call('POST','ai/run',{purpose,input,...extra}):withConsent(()=>call('POST','ai/run',{purpose,input,...extra}))
 // How often the boss said an AI judgement was wrong (AI-13). Kept on this device; two in 30 days lowers trust:
 // the result then lists what was compared and gives no verdict.
 const TRUST_KEY='studio.aiWrong.v1'
 const wrongs=()=>{try{const v=JSON.parse(localStorage.getItem(TRUST_KEY)||'[]');return Array.isArray(v)?v:[]}catch{return []}}
 function trust(purpose){const since=Date.now()-30*864e5;const n=wrongs().filter(x=>x&&x.purpose===purpose&&x.at>=since).length;return {wrong:n,low:n>=2}}
 function markWrong(purpose,note=''){try{localStorage.setItem(TRUST_KEY,JSON.stringify([{at:Date.now(),purpose,note:String(note).slice(0,80)},...wrongs()].slice(0,50)))}catch{}return trust(purpose)}
 // Text an employee will read is always the boss's own words: no "AI 认为" or "AI 审图" (AI-14).
 const bossVoice=t=>String(t||'').split('\n').map(l=>l.replace(/(?:AI|ai)\s*审图(?=结果|意见)/g,'核对').replace(/(?:经|由|据)?\s*(?:AI|ai|人工智能|模型|系统)\s*(?:审图|审核|检查|判断|认为|看了|发现|建议)[，,：:]?\s*/g,'').replace(/AI\s*审图/g,'核对')).join('\n').trim()
 let lastReturn=null
 // ---------- purposes ----------
 async function parse(text,opts={}){
  const r=await run('parse',String(text||''),{ruleFirst:opts.ruleFirst,images:opts.images})
  return {...r.data,by:r.model,rule:!!r.rule,notice:r.notice||'',draft:true}
 }
 async function brief(opts={}){
  const r=await run('brief',{},{fresh:!!opts.fresh},!!opts.quiet)
  return {...(r.data||{reason:r.text,next:[]}),text:r.text,by:r.model,notice:r.notice||'',sources:r.sources||[],cached:!!r.cached,draft:true}
 }
 async function ask(text,opts={}){
  const into=opts.into
  if(into)into.innerHTML='<p class="hint">正在翻记录…</p>'
  try{
   const r=await run('ask',String(text||''),{images:opts.images})
   const data={...(r.data||{answer:r.text,refs:[]}),sources:r.sources||[],by:r.model,notice:r.notice||'',draft:true}
   if(into)into.innerHTML=answerHTML(data)
   return data
  }catch(e){if(into)into.innerHTML='<p class="hint">'+esc(e.message)+'</p>';throw e}
 }
 // Every record that was sent to the model is listed, cited or not, so "nothing matched" never hides what was sent.
 const pageState=()=>typeof s!=='undefined'?s:null
 function sourcesBlock(list,cited){
  if(!list?.length)return ''
  if(typeof sourceList==='function'&&pageState())return sourceList(pageState(),list,cited)
  return '<ul class="sourceList">'+list.map(x=>'<li><div class="sourceRow"><span>'+esc(x.title||x.ref)+'</span></div></li>').join('')+'</ul>'
 }
 const rememberBtn=text=>typeof MemoryUI!=='undefined'&&MemoryUI&&typeof MemoryUI.remember==='function'&&String(text||'').trim()?'<button type="button" class="link" data-ai="remember" data-text="'+esc(String(text).slice(0,500))+'">记住这一点</button>':''
 const answerHTML=a=>{
  const cited=(a.refs||[]).map(x=>x.ref),sent=(a.sources||[]).filter(x=>x.ref)
  const basis=sent.length?(cited.length?'<p class="hint">依据：回答用到了 '+cited.length+' 条，这次一共给 AI 看了 '+sent.length+' 条记录</p>':'<p class="hint">回答没有直接引用记录。下面是这次给 AI 看的全部 '+sent.length+' 条，可以点开核对</p>')+sourcesBlock(sent,cited)
   :a.refs?.length?'<p class="hint">依据：'+a.refs.map(x=>esc(x.title||x.ref)).join('、')+'</p>':'<p class="hint">这次没有查到相关记录，回答只凭你的问题和长期记忆</p>'
  return '<div class="aiDraftBox"><span class="aiDraft">'+DRAFT+'</span>'+(a.by?'<p class="hint aiBy">'+esc(a.by+' 起草 · '+when(new Date().toISOString()))+'</p>':'')+'<p>'+esc(a.answer)+'</p>'+basis+(a.notice?'<p class="hint">'+esc(a.notice)+'</p>':'')+'<div class="aiFoot">'+rememberBtn(a.answer)+'</div></div>'
 }
 async function draftSkill(text){
  const r=await run('draft',{kind:'skill',text:String(text||'')})
  const v=r.data||{},list=x=>Array.isArray(x)?x.map(String).filter(Boolean):typeof x==='string'&&x.trim()?x.split(/\n+/).map(t=>t.trim()).filter(Boolean):[]
  // Older-style answers (trigger/method/guard/verify/match) are mapped onto the experience fields.
  return {...v,title:v.title||'',when:v.when||v.trigger||'',do:list(v.do).length?list(v.do):list(v.method),dont:list(v.dont).length?list(v.dont):list(v.guard),
   checklist:list(v.checklist).length?list(v.checklist):list(v.verify),tags:list(v.tags).length?list(v.tags):String(v.match||'').split(/[，,、\s]+/).filter(Boolean),example:v.example||'',by:r.model,draft:true}
 }
 async function draftMessage(text){
  const r=await run('draft',{kind:'message',text:String(text||'')})
  return {text:r.text,by:r.model,draft:true}
 }
 // Long chat logs go in batches; progress is reported and the run can be stopped between batches.
 function chunks(text,size){
  const out=[];let cur=''
  for(const line of String(text||'').split('\n')){
   if(cur&&cur.length+line.length+1>size){out.push(cur);cur=''}
   cur+=(cur?'\n':'')+(line.length>size?line.slice(0,size):line)
  }
  if(cur.trim())out.push(cur)
  return out
 }
 async function extract(text,opts={}){
  const parts=chunks(text,Math.max(1000,Math.min(30000,opts.chunk||12000))),items=[]
  let dropped=0
  for(let i=0;i<parts.length;i++){
   if(opts.signal?.aborted)break
   const ref=(opts.source?.ref||'')+(parts.length>1?'#'+(i+1):'')
   const r=await run('extract',{text:parts[i],source:{name:opts.source?.name||'',ref},me:opts.me||[]},{mask:!!opts.mask,names:opts.names||[]})
   for(const x of r.data||[])items.push(x)
   dropped+=Number(String(r.text).match(/(\d+) 条信息不全/)?.[1]||0)
   opts.onProgress?.({done:i+1,total:parts.length,items:items.length})
  }
  items.dropped=dropped
  return items
 }
 // ---------- review layer ----------
 const refOf=id=>{
  id=String(id||'')
  if(/^(task|work):/.test(id))return id
  const work=typeof s!=='undefined'&&s?.dispatch?.work||[]
  return work.some(x=>x.id===id)?'work:'+id:'task:'+id
 }
 const box=(title,html)=>{if(typeof openBox==='function'){openBox(title,html);return true}return false}
 const statusWord={ok:'有',missing:'缺',unclear:'看不清'}
 // What the check was based on, read from the page's own records (works even when the server sends no list).
 function basisOf(ref){
  const st=pageState(),[k,id]=[ref.split(':')[0],ref.slice(ref.indexOf(':')+1)]
  if(!st)return null
  const work=(st.dispatch?.work||[]),t=k==='task'?(st.tasks||[]).find(x=>x.id===id):null,x=k==='work'?work.find(w=>w.id===id):t?work.find(w=>w.task===t.id&&w.status!=='closed'):null
  if(!t&&!x)return null
  const sub=x?.submission,files=[sub?.filename,t?.proof&&(st.assets||[]).find(a=>a.id===t.proof)?.filename].filter(Boolean)
  const backs=t?(t.logs||[]).filter(l=>l.action==='return'&&!l.undone).map(l=>l.body):Dispatch.backs(x)
  return {asked:String(t?.said||t?.description||x?.said||x?.body||''),backs,hasText:!!(sub?Object.values(sub.answers||{}).some(v=>String(v||'').trim()):t?.evidence),image:files.some(f=>/\.(?:png|jpe?g|webp|gif|heic)$/i.test(f)),title:t?.title||x?.title||'',owner:t?.owner||x?.owner||'',kind:t&&!x?'task':'work',id:t&&!x?t.id:x.id,open:t?t.state==='待验收':x.status==='review'}
 }
 function basisHTML(r,b){
  const cut=(v,n)=>{v=String(v||'');return v.length>n?v.slice(0,n-1)+'…':v}
  const rows=[]
  if(b){
   rows.push('<li><b>任务要求</b> '+esc(b.asked?cut(b.asked,120):'当初没有写具体要求')+'</li>')
   rows.push('<li><b>上一轮退回的地方</b> '+esc(b.backs.length?b.backs.slice(-2).map(x=>cut(x,60)).join('；'):'没有退回过')+'</li>')
   rows.push('<li><b>交回的文字</b> '+(b.hasText?'AI 看到了':'交回里没有文字')+'</li>')
  }
  rows.push('<li><b>交回的图片</b> '+(r.images?'AI 看了 '+esc(r.images)+' 张图':b?.image?'交回里有图片，这次 AI 没有看图，只对照了文字。图要你自己看一眼':'交回里没有图片')+'</li>')
  rows.push('<li><b>相关经验</b> '+(r.hints?.length?esc(r.hints.map(x=>x.title).join('、')):'没有命中所里的经验')+'</li>')
  const sent=(r.sources||[]).filter(x=>x.ref&&!['asked','returned','images','back'].includes(x.kind))
  return '<h3>对照依据</h3><ul class="aiBasis">'+rows.join('')+'</ul>'+(sent.length?'<details><summary>这次一起给 AI 看的记录 · '+sent.length+'</summary>'+sourcesBlock(sent,[])+'</details>':'')
 }
 function reviewHTML(r){
  const d=r.data||{},b=r.ref?basisOf(r.ref):null,t=trust('review')
  const verdict=t.low?'最近有 '+t.wrong+' 次你说它判断得不对，这次只列对照，不给结论':d.verdict==='pass'?'可以过':d.verdict==='return'?'建议退回':'没有给出明确建议'
  const canAct=!!(b&&b.open&&typeof action==='function')
  return '<div class="aiDraftBox aiReview"><span class="aiDraft">'+DRAFT+'</span>'+(r.model?'<p class="hint aiBy">'+esc(r.model+' 起草 · '+(r.at?when(r.at):when(new Date().toISOString())))+'</p>':'')+
   '<p><b>'+esc(verdict)+'</b></p>'+
   (d.checks?.length?'<ul class="aiChecks">'+d.checks.map(c=>'<li data-status="'+esc(c.status)+'"><b>'+esc(statusWord[c.status]||'看不清')+'</b> '+esc(c.item)+(c.note?'<small> · '+esc(c.note)+'</small>':'')+'</li>').join('')+'</ul>':'')+
   (d.reasons?.length&&!t.low?'<p>理由：'+d.reasons.map(esc).join('；')+'</p>':'')+
   '<label>'+(d.verdict==='pass'?'确认的话（草稿）':'退回说明（草稿，发出时是你的名义）')+'<textarea data-ai-text rows="4">'+esc(bossVoice(d.draft||r.text||''))+'</textarea></label></div>'+
   basisHTML(r,b)+
   '<p class="hint">'+esc([r.model,r.ms?'用时 '+Math.round(r.ms/100)/10+' 秒':'',r.cached?'用的是刚才的结果':'',r.notice].filter(Boolean).join(' · '))+'</p>'+
   '<div class="aiWrong" hidden data-ai-wrong><fieldset><legend>哪里说得不对</legend>'+[['pass','它说可以过，其实不行'],['return','它说要退回，其实可以过'],['miss','漏看或看错了内容'],['other','别的']].map(([v,l],i)=>'<label class="tick"><input type="radio" name="aiWrongKind" value="'+v+'"'+(i===(d.verdict==='return'?1:0)?' checked':'')+'><span>'+l+'</span></label>').join('')+'</fieldset>'+
   '<label>以后要注意什么（选填，写了会放进待确认，你点头后记成长期记忆）<textarea data-ai-wrong-note rows="2" maxlength="300"></textarea></label>'+
   '<div class="dlgActions"><span class="spacer"></span><button type="button" class="mainBtn" data-ai="wrongSave:'+esc(r.ref||'')+'">记下</button></div></div>'+
   '<div class="dlgActions"><button type="button" class="link" data-ai="wrong">这次说得不对</button>'+rememberBtn(d.draft&&d.verdict!=='pass'?d.reasons?.join('；')||'':'')+'<span class="spacer"></span><button type="button" class="plain" data-ai="copy">复制草稿</button>'+
   (canAct?'<button type="button" class="plain" data-ai="useReturn:'+esc(r.ref)+'">用这段退回</button><button type="button" class="'+(d.verdict==='pass'&&!t.low?'mainBtn':'plain')+'" data-ai="pass:'+esc(r.ref)+'">这次可以过</button>':'<button type="button" class="mainBtn" data-ai="close">知道了</button>')+'</div>'
 }
 async function review(id,opts={}){
  const ref=refOf(id),open=opts.open!==false
  if(open)box('验收助手','<div class="aiReview"><p class="hint">正在对照要求看交回的内容…</p><div class="progress" data-state="busy" role="progressbar"></div></div>')
  try{
   const r=await run('review',{ref},{fresh:!!opts.fresh})
   if(open)box('验收助手',reviewHTML({...r,ref}))
   try{document.dispatchEvent(new CustomEvent('assistant:review',{detail:{ref,result:r}}))}catch{}
   return {...(r.data||{}),text:r.text,hints:r.hints||[],by:r.model,draft:true}
  }catch(e){
   if(open)box('验收助手','<div class="aiReview"><p>'+esc(e.message)+'</p></div><div class="dlgActions"><span class="spacer"></span><button type="button" class="mainBtn" data-ai="close">知道了</button></div>')
   throw e
  }
 }
 // ---------- settings section ----------
 let ov=null,pre=null,adding=null,busy='',message=''
 const sections=()=>[...document.querySelectorAll('[data-ai-settings]')]
 const presetOf=id=>pre?.presets.find(p=>p.id===id)
 const row=(title,sub,control='')=>'<div class="setRow"><div><b>'+esc(title)+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</div>'+(control?'<div>'+control+'</div>':'')+'</div>'
 const btn=(label,act,cls='plain',extra='')=>'<button type="button" class="'+cls+'" data-ai="'+esc(act)+'"'+extra+'>'+esc(label)+'</button>'
 // The same 「今天 07:48」 as every other 「… 起草 · 时间」 line (MyAI.when), whichever AI wrote it.
 const when=iso=>{if(typeof MyAI!=='undefined'&&typeof MyAI.when==='function'){const w=MyAI.when(iso);if(w)return w}try{const t=new Date(iso);return (t.getMonth()+1)+'月'+t.getDate()+'日 '+String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0')}catch{return ''}}
 function modelRows(){
  if(!ov.models.length)return '<p>还没有接上模型。点下面「添加模型」，选一家服务，使用自己的密钥。用本机 Ollama 或 Claude、ChatGPT 订阅也可以。</p>'
  return ov.models.map(m=>row(m.name+(ov.default===m.id?'（默认）':''),
   esc([kindNames[m.kind],m.kind.startsWith('cli-')?(m.cliFound?'已找到命令行':'没找到命令行'):m.host,m.model].filter(Boolean).join(' · '))+(m.hasKey?' · 密钥 <span class="keyMask">'+esc(m.key)+'</span>':'')+(m.vision?' · 能看图':'')+(m.local?' · 数据不出这台电脑':m.consented?' · 已同意发往 '+esc(m.host):' · 第一次发送前会问你')+'<span data-ai-out="'+esc(m.id)+'"></span>',
   btn('测试连接','test:'+m.id)+' '+btn('删除','remove:'+m.id,'plain dangerBtn'))).join('')
 }
 function addPanel(){
  if(!adding)return '<div class="setRow"><div><b>添加模型</b><small>可选择预设接口，也可以填写兼容服务的地址和模型名。</small></div><div>'+btn('添加模型','add','mainBtn')+'</div></div>'
  const p=presetOf(adding.preset)||{},cli=String(p.kind||'').startsWith('cli-'),found=cli?pre.cli[p.kind]:''
  const list=(adding.list||p.models||[])
  return '<div class="aiAdd" data-ai-form>'+
   '<label>选一家服务<select data-ai-preset>'+pre.presets.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===adding.preset?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>'+
   (p.note?'<p class="hint">'+esc(p.note)+'</p>':'')+
   (cli?'<p class="hint">'+(found?'已在这台电脑上找到：'+esc(found):'这台电脑上还没找到这个命令行。'+esc(p.kind==='cli-claude'?'请先安装 Claude Code，在终端里运行一次 claude 并按提示登录。':'请先安装 ChatGPT 桌面版或 Codex 命令行，在终端里运行一次 codex 并按提示登录。')+'装好后可以在下面「高级」里填完整位置。')+'</p>':'')+
   '<label>名称<input data-f="name" maxlength="40" value="'+esc(adding.name??p.name??'')+'"></label>'+
   (cli?'':'<label>服务地址<input data-f="baseUrl" maxlength="300" value="'+esc(adding.baseUrl??p.baseUrl??'')+'" placeholder="https://"></label>')+
   '<label>模型名'+(cli?'（可不填，用命令行默认的）':'')+'<input data-f="model" maxlength="120" list="aiModelList" value="'+esc(adding.model??list[0]??'')+'" placeholder="照服务商控制台里的名字填"></label><datalist id="aiModelList">'+list.map(x=>'<option value="'+esc(x)+'">').join('')+'</datalist>'+
   (!cli&&p.list?btn('获取模型列表','list')+' ':'')+
   (cli||p.keyless?'':'<label>密钥<input data-f="key" type="password" autocomplete="off" maxlength="400" value="'+esc(adding.key||'')+'" placeholder="'+esc(p.site?'在 '+p.site+' 里创建':'服务商给的 API Key')+'"></label>')+
   '<label class="check"><input type="checkbox" data-f="vision"'+((adding.vision??p.vision)?' checked':'')+'> 这个模型能看图</label>'+
   '<details><summary>高级</summary><label>超时（秒）<input data-f="timeoutSec" type="number" min="5" max="1800" value="'+esc(adding.timeoutSec??(cli?180:120))+'"></label>'+
   (cli?'<label>命令行完整位置（找不到时再填）<input data-f="cliPath" maxlength="400" value="'+esc(adding.cliPath||'')+'"></label>':
   '<label>自定义请求头（每行一个，名称: 值）<textarea data-f="headers" rows="2">'+esc(adding.headers||'')+'</textarea></label><label>地址查询参数（每行一个，名称=值）<textarea data-f="query" rows="2">'+esc(adding.query||'')+'</textarea></label><label class="check"><input type="checkbox" data-f="stream"'+(adding.stream?' checked':'')+'> 边生成边接收（回答很长时更稳）</label>')+
   '</details>'+
   (cli||p.kind==='ollama'?'':'<p class="hint">这里只填你自己的 API 密钥。部署卡和自动任务卡请到「部署与授权」激活。自备密钥存在这台电脑的数据目录，不进工作台备份和导出。调用费用由你的模型账户承担。</p>')+
   '<div class="dlgActions"><span class="spacer"></span>'+btn('取消','cancel')+' '+btn('保存','save','mainBtn')+'</div></div>'
 }
 function render(){
  const modes=typeof MyAI!=='undefined'&&MyAI&&typeof MyAI.modeHTML==='function'?MyAI.modeHTML():''
  const html='<h2>AI</h2>'+modes+(!ov?'<h3>内置 AI 的模型 <span class="tag accent">增值</span></h3><p>'+esc(message||'正在读取…')+'</p>':
   '<h3>内置 AI 的模型 <span class="tag accent">增值</span></h3><p>接上一个模型后，选了「内置 AI」时，整理聊天记录、今日简报、验收、拆一句话、问一句都由它在后台先起草。它写的都是草稿，你看过、确认后才生效。用「我的 AI」或不用 AI 时，这里可以不管。</p>'+
   (message?'<p class="hint" role="status">'+esc(message)+'</p>':'')+
   '<h3>我的模型</h3>'+modelRows()+addPanel()+
   (ov.models.length?'<h3>各用途用哪个模型</h3>'+row('默认模型','没单独选的用途都用它','<select data-ai-default>'+ov.models.map(m=>'<option value="'+esc(m.id)+'"'+(ov.default===m.id?' selected':'')+'>'+esc(m.name)+'</option>').join('')+'</select>')+
    ov.purposes.map(p=>row(p.label,'会发送：'+esc(p.sends),'<select data-ai-route="'+esc(p.id)+'"><option value="">跟默认一样</option>'+ov.models.map(m=>'<option value="'+esc(m.id)+'"'+(ov.routes[p.id]===m.id?' selected':'')+'>'+esc(m.name)+'</option>').join('')+'</select>')).join(''):'')+
   '<h3>发往外部的同意记录</h3>'+(ov.consents.length?ov.consents.map(c=>row(c.host,esc(when(c.at))+' 同意',btn('撤销','revoke:'+c.host))).join(''):'<p>还没有同意过发往外部地址。第一次发送时会问你。</p>')+
   '<h3>今天用了多少</h3>'+ov.purposes.map(p=>{const u=ov.usage.today[p.id];return row(p.label,esc(u.calls+' 次 / 上限 '+u.limit.calls+' 次 · 约 '+u.chars+' 字'))}).join('')+
   row('本月合计',esc(ov.usage.month.calls+' 次，约 '+ov.usage.month.chars+' 字'+(ov.usage.cachedToday?'；今天有 '+ov.usage.cachedToday+' 次直接用了刚才的结果，没有花钱':'')))+
   (ov.usage.recent.length?'<details><summary>最近的调用记录</summary><ul>'+ov.usage.recent.map(r=>'<li>'+esc(when(r.at)+' · '+(ov.purposes.find(p=>p.id===r.purpose)?.label||'测试连接')+' · '+r.model+' · '+(r.cached?'用了刚才的结果':r.ok?'成功，用时 '+Math.round(r.ms/100)/10+' 秒':'没成功'))+'</li>').join('')+'</ul></details>':''))
  for(const el of sections()){el.innerHTML=el.dataset.inline?html.replace(/^<h2>AI<\/h2>/,''):html;el.dataset.ready='1'}
 }
 async function load(){
  if(!online()){message='这个页面没有连着工作台，接不了内置 AI。「我的 AI」照样能用：在要 AI 出手的地方点「复制给 AI」，再把回答贴回来。';ov=null;render();return}
  try{[ov,pre]=await Promise.all([call('GET','ai/models'),pre?Promise.resolve(pre):call('GET','ai/presets')]);message=message||''}
  catch(e){ov=null;message=e.status===403?'模型设置只能在这台电脑上改。':e.message}
  render()
 }
 const lines=(t,sep)=>Object.fromEntries(String(t||'').split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{const i=l.indexOf(sep);return i>0?[l.slice(0,i).trim(),l.slice(i+1).trim()]:[l,'']}))
 function readForm(){
  const f=document.querySelector('[data-ai-form]');if(!f)return adding
  const v={...adding}
  for(const el of f.querySelectorAll('[data-f]'))v[el.dataset.f]=el.type==='checkbox'?el.checked:el.value
  return v
 }
 function payload(v){
  const p=presetOf(v.preset)||{}
  return {preset:v.preset,kind:p.kind,name:v.name,baseUrl:v.baseUrl,model:v.model,key:v.key||undefined,vision:!!v.vision,stream:!!v.stream,timeoutSec:Number(v.timeoutSec)||undefined,cliPath:v.cliPath||'',headers:lines(v.headers,':'),query:lines(v.query,'=')}
 }
 async function act(name,el){
  const [a,arg]=[name.split(':')[0],name.slice(name.indexOf(':')+1)]
  if(a==='close'){if(typeof closeDialog==='function')closeDialog();else document.getElementById('dlg')?.close();return}
  if(a==='copy'){
   const t=el.closest('dialog,section,body')?.querySelector('[data-ai-text]')?.value||''
   if(typeof copyText==='function')return copyText(t,el)
   try{await navigator.clipboard.writeText(t);el.dataset.copied='已复制';setTimeout(()=>delete el.dataset.copied,1500)}catch{if(typeof notice==='function')notice('没能复制，请手动选中文字')}
   return
  }
  // 用这段退回: open the normal 退回修改 form with the AI draft already in it; the boss still edits and saves.
  if(a==='useReturn'){
   const t=bossVoice(el.closest('dialog,section,body')?.querySelector('[data-ai-text]')?.value||''),[k,id]=[arg.split(':')[0],arg.slice(arg.indexOf(':')+1)]
   const b0=basisOf(arg)
   await action((b0?.kind||k)==='work'?'txBack:'+(b0?.id||id):'oReturn:'+(b0?.id||id))
   const b=document.getElementById('form')?.elements?.body
   if(b&&t){b.value=t;b.dispatchEvent(new Event('input',{bubbles:true}));lastReturn={ref:(b0?.kind||k)+':'+(b0?.id||id),text:t}}
   return
  }
  // 这次可以过: the same 验收通过 as the card's own button.
  if(a==='pass'){
   const b0=basisOf(arg);if(!b0?.open)throw Error('这件事已经不在等验收了')
   if(typeof closeDialog==='function')closeDialog()
   return action(b0.kind==='work'?'txAccept:'+b0.id:'oAccept:'+b0.id)
  }
  if(a==='wrong'){const box=el.closest('dialog,section,body')?.querySelector('[data-ai-wrong]');if(box){box.hidden=false;box.querySelector('textarea')?.focus()}return}
  // 这次说得不对: lowers trust for this purpose; a note becomes a long-term memory candidate in 待确认 (source rule).
  if(a==='wrongSave'){
   const root=el.closest('[data-ai-wrong]'),kind=root?.querySelector('input[name=aiWrongKind]:checked')?.value||'other',note=String(root?.querySelector('[data-ai-wrong-note]')?.value||'').trim()
   const t=markWrong('review',kind)
   const b0=arg?basisOf(arg):null
   if(note&&typeof save==='function')await save({type:'inbox-add',items:[{source:{kind:'rule',name:'验收助手反馈',ref:arg||''},kind:'memory',payload:{text:'验收时：'+note,tags:['验收']},quote:(b0?.title?'「'+b0.title+'」：':'')+note,confidence:0.9}]})
   if(typeof closeDialog==='function')closeDialog()
   if(typeof notice==='function')notice('已记下'+(note?'，这条注意事项放进了待确认':'')+(t.low?'。之后验收助手只列对照，不再给结论':''))
   return
  }
  if(a==='remember'){if(typeof MemoryUI!=='undefined'&&MemoryUI?.remember)MemoryUI.remember(el.dataset.text||'');return}
  if(busy)return
  busy=a
  try{
   if(a==='add'){adding={preset:pre.presets[0].id};message=''}
   else if(a==='cancel'){adding=null}
   else if(a==='list'){
    const v=readForm(),p=payload(v);adding=v
    const r=await withConsent(()=>call('POST','ai/list',p),true)
    adding={...readForm(),list:r.models};message=r.models.length?'找到 '+r.models.length+' 个模型，可以在「模型名」里选':'没有拿到模型列表，请照控制台里的名字填'
   }else if(a==='save'){
    const v=readForm()
    await call('POST','ai/models',payload(v))
    adding=null;message='已保存。可以点「测试连接」试一下'
    await refresh()
   }else if(a==='remove'){
    if(!await askSure('删除这个模型？\n它的密钥也会一起删掉。',{ok:'删除',danger:true}))return
    ov=await call('DELETE','ai/models/'+encodeURIComponent(arg));message='已删除';await refresh();render();return
   }else if(a==='test'){
    const out=document.querySelector('[data-ai-out="'+arg.replace(/[^A-Za-z0-9_-]/g,'')+'"]')
    if(out)out.textContent=' · 正在测试…'
    const r=await withConsent(()=>call('POST','ai/models/'+encodeURIComponent(arg)+'/test',{}))
    message='连上了，用时 '+Math.round(r.ms/100)/10+' 秒，回答：'+r.reply
   }else if(a==='revoke'){
    await call('POST','ai/consent',{host:arg,allow:false});message='已撤销，下次发往 '+arg+' 前会再问你';await refresh()
   }
   await load()
  }catch(e){
   if(adding&&a!=='add'&&a!=='cancel')adding={...adding,...readForm()}
   message=e.message;render()
  }finally{busy=''}
 }
 async function setRoute(el){
  try{
   const routes={...ov.routes}
   if(el.dataset.aiRoute!==undefined){if(el.value)routes[el.dataset.aiRoute]=el.value;else delete routes[el.dataset.aiRoute]}
   ov=await call('POST','ai/routes',{routes,...(el.dataset.aiDefault!==undefined?{default:el.value}:{})})
   message='已保存';await refresh()
  }catch(e){message=e.message}
  render()
 }
 if(typeof document!=='undefined'){
  document.addEventListener('click',e=>{const el=e.target.closest?.('[data-ai]');if(!el)return;e.preventDefault();Promise.resolve(act(el.dataset.ai,el)).catch(err=>{if(typeof showError==='function')showError(err);else if(typeof notice==='function')notice(err.message)})})
  document.addEventListener('change',e=>{
   const el=e.target
   if(el.matches?.('[data-ai-preset]')){const p=presetOf(el.value)||{};adding={preset:el.value,name:p.name,baseUrl:p.baseUrl,vision:!!p.vision};render()}
   else if(el.matches?.('[data-ai-route],[data-ai-default]'))setRoute(el)
  })
 }
 const sectionHTML=()=>'<section class="setSection" data-ai-settings><h2>AI</h2><p>正在读取…</p></section>'
 // Fills any placeholder section that appears in the page (Settings may render it later or re-render it).
 function watch(){
  if(typeof MutationObserver==='undefined'||!document.body)return
  new MutationObserver(()=>{if(sections().some(el=>!el.dataset.ready)){if(ov)render();load()}}).observe(document.body,{childList:true,subtree:true})
 }
 function openSettings(){
  if(typeof Settings!=='undefined'&&Settings&&typeof Settings.open==='function')return Settings.open('ai')
  if(box('AI','<div class="settings">'+sectionHTML()+'</div>'))load()
 }
 function registerSection(){
  if(typeof Settings==='undefined'||!Settings||typeof Settings.register!=='function')return false
  // data-keep: the page redraw leaves this block alone once the script has filled it.
  Settings.register({id:'ai',title:'AI',order:20,render:()=>'<div data-ai-settings data-keep="ai-settings" data-inline="1"><p>正在读取…</p></div>'})
  return true
 }
 if(typeof document!=='undefined')setTimeout(()=>{registerSection();watch()},0)
 return {available,ready,refresh,mode,setMode,rerender:()=>render(),hint,parse,review,brief,ask,draftSkill,draftMessage,extract,openSettings,chunks,trust,markWrong,bossVoice,takeReturn:()=>{const v=lastReturn;lastReturn=null;return v},DRAFT,_render:reviewHTML,_answer:answerHTML}
})()
