// 「我的 AI」在页面上的部分（SPEC2 3.1、3.2、3.5）：
// - AI 方式三选一：off 不用 AI（规则照常）、mine 我的 AI（老板自己订阅的）、builtin 内置 AI（增值，后台自动做）。
//   所内版存在服务端（Assistant.mode / setMode），单文件版和演示版存在这个浏览器里；没有可用内置模型时按 mine 运转。
// - 待处理：GET /api/v1/queue 的清单。首页一行「有 N 件事在等你的 AI」，点开能复制粘贴着做。
// - 两条路：「交给我的 AI」（放进待处理，看状态）和「复制给 AI，再把回答贴回来」（不需要任何连接，离线也能用）。
//   复制的内容 = AIPrompt.material + AIPrompt.job（和内置 AI、待处理是同一份）；贴回来用 AIPrompt.parseBack，
//   解析不了时说清缺什么。排了队的活经 /api/v1/queue/finish 把贴回的原文交给服务端，用同一个 parseBack 读。
// - AI 起草的简报和验收意见（state.aiNotes）统一署名「谁 起草 · 何时」。
const MyAI=(()=>{
 const esc=v=>typeof h==='function'?h(v):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
 const isDemo=()=>typeof showcase!=='undefined'&&!!showcase
 const online=()=>typeof served!=='undefined'&&!!served&&!isDemo()
 const st=()=>typeof s!=='undefined'&&s?s:null
 const today=()=>typeof d!=='undefined'&&d?d:new Date().toISOString().slice(0,10)
 const icon=k=>typeof ic==='function'?ic(k):''
 const say=t=>{if(typeof notice==='function')notice(t)}
 const SAY='处理工作台'
 const BY_PASTE='我的 AI（复制粘贴）'
 const MODE_KEY='studio.aiMode.v1'
 const modes=[
  ['off','不用 AI','全部按规则走：首页、简报、验收清单、导入整理都照常能用，只是不会帮你起草。'],
  ['mine','我的 AI','用你自己订阅的 Claude、ChatGPT 等。连上以后对它说「处理工作台」，它来领活、交回；没连也可以复制给它，再把回答贴回来。'],
  ['builtin','内置 AI','工作台在后台自动整理聊天、写简报、看交回，不用你动手。这是增值服务，要先接上模型。']]
 const kindNames={extract:'整理聊天和资料',file:'收件夹里的文件',review:'验收意见',brief:'今日简报',parse:'拆一句话',ask:'问一句'}
 // ---------- AI 方式 ----------
 function chosen(){
  if(online()){
   const m=typeof Assistant!=='undefined'&&Assistant&&typeof Assistant.mode==='function'?Assistant.mode():''
   return ['off','mine','builtin'].includes(m)?m:''
  }
  try{const m=localStorage.getItem(MODE_KEY);return ['off','mine'].includes(m)?m:''}catch{return ''}
 }
 const builtinReady=()=>{try{return online()&&typeof Assistant!=='undefined'&&!!Assistant&&typeof Assistant.available==='function'&&!!Assistant.available()}catch{return false}}
 // The mode that actually runs: builtin without a usable model works as mine (SPEC2 3.1).
 function mode(){
  if(typeof deskUI==='function'&&deskUI())return 'off'
  const m=chosen()
  if(m==='off'||m==='mine')return m
  return builtinReady()?'builtin':'mine'
 }
 async function setMode(m){
  if(!modes.some(x=>x[0]===m))throw Error('不认识这个选项')
  if(online()){
   if(typeof Assistant==='undefined'||!Assistant||typeof Assistant.setMode!=='function')throw Error('这一项暂时改不了，请刷新后再试')
   await Assistant.setMode(m)
  }else{
   if(m==='builtin')throw Error('内置 AI 要在所里电脑上的工作台里开，这个页面只能用「我的 AI」或不用 AI')
   try{localStorage.setItem(MODE_KEY,m)}catch{throw Error('这个浏览器没能记住这个选择')}
  }
  if(typeof draw==='function'&&st())try{draw()}catch{}
  return mode()
 }
 function modeHTML(){
  const now=chosen()||mode(),eff=mode()
  const off=!online()
  return '<fieldset class="aiModes"><legend>AI 怎么帮你</legend>'+modes.map(([v,label,sub])=>{
   const dis=off&&v==='builtin'
   return '<label class="aiMode'+(dis?' disabled':'')+'"><input type="radio" name="aiMode" value="'+v+'" data-my-mode'+(now===v?' checked':'')+(dis?' disabled':'')+'><span><b>'+esc(label)+(v==='builtin'?' <span class="tag accent">增值</span>':v==='mine'?' <span class="tag outline">基础</span>':'')+'</b><small>'+esc(sub)+(dis?' 这个页面没有连着工作台，开不了。':'')+'</small></span></label>'
  }).join('')+'</fieldset>'+
  (now==='builtin'&&eff==='mine'?'<p class="hint" role="status">还没有能用的内置模型，先按「我的 AI」运转：要 AI 做的事会放进待处理，也可以复制粘贴着做。</p>':'')+
  (eff==='mine'?'<p class="hint">'+(off?'要 AI 出手的地方（整理导入的聊天、今日简报、验收、拆一句话、问一句）都有「复制给 AI，再把回答贴回来」：复制给你常用的 AI，再把它的回答贴回来。做出来的都先进「待确认」或只给你看，你点头才生效。':'要 AI 做的事（整理导入的聊天、写今日简报、看交回）会放进「待处理」。对你的 AI 说「'+SAY+'」，它会一件件领走、做完交回；也可以在每个地方点「复制给 AI，再把回答贴回来」。做出来的都先进「待确认」，你点头才生效。')+'</p>':'')
 }
 // ---------- 待处理 ----------
 let Q=null,qAt=0,qBusy=null,qMissing=false
 function queue(force=false){
  if(!online()||qMissing||typeof api!=='function')return Promise.resolve(null)
  if(!force&&qAt&&Date.now()-qAt<20000)return Promise.resolve(Q)
  return qBusy||(qBusy=api('queue').then(v=>{Q=v&&typeof v==='object'?v:null;qAt=Date.now();return Q},e=>{if(e?.status===404)qMissing=true;qAt=Date.now();return Q}).finally(()=>{qBusy=null}))
 }
 const jobs=()=>Array.isArray(Q?.jobs)?Q.jobs:[]
 const count=()=>Number(Q?.counts?.total??jobs().length)||0
 const job=id=>jobs().find(j=>j&&j.id===id)||null
 const when=v=>{
  if(!v)return ''
  if(/^\d{4}-\d{2}-\d{2}$/.test(v))return Number(v.slice(5,7))+'月'+Number(v.slice(8))+'日'
  const t=new Date(v);if(isNaN(t))return ''
  const hm=String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0')
  return t.toDateString()===new Date().toDateString()?'今天 '+hm:(t.getMonth()+1)+'月'+t.getDate()+'日 '+hm
 }
 // A job someone has taken carries taken:{by, until} (GET /api/v1/queue).
 // size means characters for a piece of an import and bytes for a file in the 收件夹; a count elsewhere (not shown).
 const sizeText=j=>{const k=String(j?.kind||String(j?.id||'').split(':')[0]),n=Number(j?.size)||0
  if(!n)return ''
  if(k==='extract')return n+' 字'
  if(k==='file')return n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(n/1024))+' KB'
  return ''}
 // 聊天记录文件夹里读到的新内容（watch:<id>）报 kind 'file'，带 source '<名字>/<相对路径>'（SPEC3 1.3）。
 const jobLabel=j=>String(j?.id||'').startsWith('watch:')?'聊天记录文件夹':kindNames[j?.kind]||kindNames[String(j?.id||'').split(':')[0]]||'一件活'
 const jobState=j=>j?.taken?'处理中 · '+(j.taken.by||'你的 AI'):'已排队'
 // The line on the home page. The list is fetched in the background and the page redraws when the count changes.
 function homeLine(){
  if(mode()!=='mine'||!online())return ''
  if(!qAt||Date.now()-qAt>20000){const before=count();queue().then(()=>{if(count()!==before&&typeof draw==='function')try{draw()}catch{}})}
  const n=count()
  if(!n)return ''
  const last=Q?.lastRun?.at?'；上次是'+(Q.lastRun.by||'你的 AI')+'在'+when(Q.lastRun.at)+' 处理的':''
  return '<button type="button" class="inboxCard myAiCard" data-my="list">'+icon('sparkles')+'<span><b>有 '+n+' 件事在等你的 AI</b><small>对它说「'+SAY+'」'+esc(last)+'</small></span>'+icon('chevron-right')+'</button>'
 }
 function sayBlock(){
  const has=Q?.hasProcessToken
  return '<div class="mySay"><span>对你的 AI 说</span><b>「'+SAY+'」</b><button type="button" class="plain" data-my="say">复制这句话</button></div>'+
   (Q&&!has?'<p class="hint">还没有「可以替我整理」的连接，你的 AI 领不了这些活。<button type="button" class="link" data-my="connect">去建一个</button>　也可以点每件事的「复制给 AI」，再把回答贴回来。</p>':'')
 }
 function listHTML(filter=''){
  const list=jobs().filter(j=>!filter||String(j.id).startsWith(filter))
  return '<div class="myQueue">'+sayBlock()+
   (Q?.lastRun?.at?'<p class="hint">上次处理：'+esc((Q.lastRun.by||'你的 AI')+' · '+when(Q.lastRun.at))+'</p>':'')+
   (list.length?list.map(j=>'<article class="inboxItem myJob" data-status="new"><div class="inboxWhat">'+esc(j.title||j.id)+'</div>'+
    (j.source?'<p class="myJobSource">来源：'+esc(j.source)+'</p>':'')+
    '<div class="inboxMeta"><span>'+esc(jobLabel(j))+'</span>'+(sizeText(j)?'<span>'+esc(sizeText(j))+'</span>':'')+'<span>'+esc(jobState(j))+'</span></div>'+
    (j.hint?'<p class="hint">'+esc(j.hint)+'</p>':'')+
    ('<div class="inboxActions"><button type="button" class="plain" data-my="take:'+esc(j.id)+'">复制给 AI，再把回答贴回来</button></div>')+'</article>').join('')+(Q?.more?'<p class="hint">还有 '+esc(Q.more)+' 件，先处理完上面这些。</p>':'')
   :'<div class="empty">'+icon('circle-check')+'<b>没有等你的 AI 处理的事</b><p>导入了聊天记录、员工交回了东西、新的一天开始时，这里会出现要它做的事。</p></div>')+'</div>'
 }
 async function openList(filter=''){
  await queue(true)
  if(typeof openBox==='function')openBox('等你的 AI 处理',listHTML(filter),'','',true)
 }
 // ---------- 复制给 AI，再把回答贴回来 ----------
 // The same text the built-in AI and the queue use: AIPrompt.material + AIPrompt.job; read back with AIPrompt.parseBack.
 // 拆一句话 is the job 'split'; a file in the 收件夹 is sorted like any import ('extract').
 const jobKind=k=>k==='parse'?'split':k==='file'?'extract':k
 function jobText(kind,m={}){
  const S=st(),day=today(),k=jobKind(kind)
  const input=k==='review'?{ref:m.ref}:k==='extract'?{text:String(m.text||''),source:m.source||{},me:m.me||[]}:k==='brief'?{}:{text:String(m.text||'')}
  const mat=AIPrompt.material(k,S,input,{day})
  return {text:AIPrompt.job(k,mat),built:{refs:new Map(mat.refs||[])}}
 }
 const NO_JSON='没找到按格式写的那一段：回答里要有一段以 { 开头、以 } 结尾（整理聊天时是 [ 开头、] 结尾）的内容。可以对 AI 说「只按上面的格式再回答一次」，再贴回来'
 const human=e=>{const m=String(e?.message||e||'');return !m||m==='格式'?NO_JSON:m}
 // → {ok, data, problems, note}. data is parseBack's: extract {items}, review {notes,suggest,reason,checks},
 // brief {text,first,reason,next}, split {items}, ask {answer,refs}.
 function parseBack(kind,text,part={}){
  const t=String(text||'').trim()
  if(!t)return {ok:false,problems:['还没贴 AI 的回答']}
  const k=jobKind(kind)
  let r
  try{r=AIPrompt.parseBack(k,t,{state:st(),day:today(),refs:part.built?.refs,source:{kind:'chat',name:'我的 AI 整理',ref:'',...(part.material?.source||{})}})}
  catch(e){return {ok:false,problems:[human(e)]}}
  if(!r?.ok)return {ok:false,problems:[r?.error||NO_JSON]}
  return {ok:true,data:r.data,problems:[],note:r.note||''}
 }
 // ---------- flows ----------
 const flows=new Map()
 let seq=0
 // o: {kind, title, parts:[{material, jobId, label, source}], apply(data, part, flow) → {msg, html?}, reopen?()}
 function flow(kind,o={}){
  const f={id:'mp'+(++seq),kind,title:o.title||'复制给 AI，再把回答贴回来',parts:(o.parts||[{material:o.material||{},jobId:o.jobId||''}]).map(x=>({...x})),i:0,apply:o.apply,reopen:o.reopen||null,problems:[],msg:'',html:'',busy:false,done:0}
  flows.set(f.id,f)
  if(flows.size>20)flows.delete(flows.keys().next().value)
  return f
 }
 async function prepare(f){
  const part=f.parts[f.i]
  if(!part||part.text)return part
  // A queued job is taken first: the server hands out the same material and format its own AI would get.
  if(part.jobId&&online()&&typeof api==='function'){
   try{
    const r=await api('queue/take',{id:part.jobId})
    // A file (收件夹 or 聊天记录文件夹) is read in when taken: nothing new means nothing to copy; otherwise the answer
    // goes back as its first block, which has its own id (the other blocks wait in 待处理 as their own jobs).
    if(r?.done&&!r?.lease){part.taken=true;f.i=f.parts.length;f.msg=String(r.msg||'没有要整理的新内容')+'，不用再复制给 AI';return null}
    if(r?.id&&r.id!==part.jobId)part.jobId=String(r.id)
    if(r?.imported?.parts>1)part.label=(part.label?part.label+' · ':'')+'共 '+r.imported.parts+' 块，这是第一块，别的块在「待处理」里'
    const t=r?.text||r?.prompt||r?.job?.text||''
    if(t){part.text=String(t);part.taken=true;return part}
    if(r?.material)part.material={...(part.material||{}),...r.material}
    part.taken=true
   }catch(e){if(e?.status!==404)throw e;part.jobId=''}
  }
  const j=jobText(f.kind,part.material||{})
  part.text=j.text;part.built=j.built
  return part
 }
 function pasteHTML(f){
  const part=f.parts[f.i],n=f.parts.length
  if(!part)return '<div class="myPaste" id="'+f.id+'"><div class="aiDraftBox"><span class="aiDraft">都贴回来了</span><p>'+esc(f.msg||'这件事处理完了。')+'</p></div>'+f.html+'</div>'
  return '<div class="myPaste" id="'+f.id+'">'+
   (n>1?'<p class="myPart"><b>第 '+(f.i+1)+' / '+n+' 块</b>'+(part.label?'<small>'+esc(part.label)+'</small>':'')+'</p>':'')+
   (f.msg?'<p class="hint" role="status">'+esc(f.msg)+'</p>':'')+
   '<ol class="myPasteSteps">'+
   '<li><b>复制给 AI</b><span>把这件活连同格式要求复制下来，贴给你常用的 AI（Claude、ChatGPT、豆包都行）。</span>'+
   '<div class="tools"><button type="button" class="mainBtn" data-my="copy:'+f.id+'"'+(f.busy?' disabled':'')+'>复制给 AI</button></div>'+
   (part.text?'<details><summary>看看要复制的内容 · '+part.text.length+' 字</summary><textarea readonly rows="6" class="myCopyText" aria-label="要复制给 AI 的内容">'+esc(part.text)+'</textarea></details>':'')+'</li>'+
   '<li><b>把回答贴回来</b><span>AI 回答后，整段复制，贴到下面。前后的客套话、代码框都不要紧。</span>'+
   '<textarea rows="6" data-my-back="'+f.id+'" aria-label="AI 的回答">'+esc(f.pasted||'')+'</textarea>'+
   '<div class="tools"><button type="button" class="mainBtn" data-my="back:'+f.id+'"'+(f.busy?' disabled aria-busy="true"':'')+'>读回答</button>'+(n>1?'<button type="button" class="ghostBtn" data-my="skip:'+f.id+'">这一块先跳过</button>':'')+'</div></li></ol>'+
   (f.problems.length?'<div class="myProblems" role="alert"><b>解析不了，缺这些：</b><ul>'+f.problems.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><p class="hint">把上面这几句告诉 AI，让它照格式重写一遍，再贴回来。</p></div>':'')+
   f.html+'</div>'
 }
 // reopen: when saving closed the dialog, the flow is shown again (never from show itself, so it cannot loop).
 function paint(f,reopen=true){
  const el=typeof document!=='undefined'?document.getElementById(f.id):null
  // A dialog that saving just closed (or is closing) still holds the old copy: that one does not count.
  const box=el?.closest?.('dialog')
  if(el&&(!box||box.open&&!box.classList.contains('closing'))){el.outerHTML=pasteHTML(f);return true}
  if(reopen&&f.reopen){f.reopen();return true}
  return false
 }
 function show(f){
  if(typeof openSheet==='function')openSheet(pasteHTML(f),{title:f.title,wide:true})
  else if(typeof openBox==='function')openBox(f.title,pasteHTML(f),'','',true)
  if(!f.reopen)f.reopen=()=>show(f)
  prepare(f).then(()=>paint(f,false),e=>{f.problems=[human(e)];paint(f,false)})
  return f
 }
 async function copy(f,el){
  const part=await prepare(f)
  if(!part)return
  let ok=true
  if(typeof copyText==='function')ok=await copyText(part.text,el)!==false
  else{try{await navigator.clipboard.writeText(part.text);say('已复制')}catch{ok=false;say('没能复制，请展开「看看要复制的内容」手动复制')}}
  // When the browser refused, the page shows the text to copy by hand on top: leave that in front.
  if(ok&&!document.getElementById(f.id)?.querySelector('.myCopyText'))paint(f,false)
 }
 async function back(f){
  const area=document.querySelector('[data-my-back="'+f.id+'"]'),text=area?.value||''
  f.pasted=text
  const part=await prepare(f)
  if(!part){paint(f);return {ok:false,problems:[]}}
  const r=parseBack(f.kind,text,part)
  if(!r.ok){f.problems=r.problems.length?r.problems:[NO_JSON];f.msg='';paint(f);return r}
  f.problems=[];f.busy=true
  let out
  try{out=await f.apply(r.data,part,f,r)}
  catch(e){f.busy=false;f.problems=[typeof errorText==='function'?errorText(e):human(e)];paint(f);return r}
  f.busy=false;f.done++
  // The server's own per-item answer (queue) already counts what parseBack dropped: do not say it twice.
  f.msg=(out?.msg||'已记下')+(r.note&&!out?.counted?'（'+r.note+'）':'')
  f.html=out?.html||''
  f.pasted=''
  f.i++
  paint(f)
  if(out?.msg)say(out.msg)
  return r
 }
 // ---------- results ----------
 async function refreshState(){
  if(!online()||typeof api!=='function')return
  try{const r=await api('state');if(r?.state){s=r.state;if(r.day)d=r.day;if(typeof draw==='function')draw()}}catch{}
 }
 // Through the queue when the job came from there (the server checks every item and answers which ones it took).
 async function finish(id,result){
  const r=await api('queue/finish',{id,result,by:'paste'})
  qAt=0
  await refreshState()
  return r||{}
 }
 // The server words its reasons for the AI (field names); the boss reads them here, so the commonest is said plainly.
 const plainProblem=t=>/^payload 缺主要内容/.test(String(t))?'AI 没写具体是什么事':String(t)
 const feedback=r=>{
  const added=Array.isArray(r?.added)?r.added.length:Number(r?.added)||0
  const rejected=Array.isArray(r?.rejected)?r.rejected:[]
  return {added,rejected,html:rejected.length?'<div class="myProblems"><b>'+rejected.length+' 条没收下：</b><ul>'+rejected.slice(0,12).map(x=>'<li>第 '+esc((Number(x.index)||0)+1)+' 条：'+esc((x.problems||[]).map(plainProblem).join('；')||'信息不全')+'</li>').join('')+'</ul><p class="hint">没收下的不会进待确认。确实要办的，可以自己在首页交代一句。</p></div>':''}
 }
 const UNKEPT='没能存下 AI 的意见，下面是它这次的回答，可以直接参考'
 async function keepNote(c){
  if(typeof save!=='function')return false
  // at: the time too, so the byline reads 「… 起草 · 今天 07:48」 like the notes the queue and the built-in AI keep.
  try{await save({type:'ai-note',by:BY_PASTE,at:new Date().toISOString(),...c});return true}catch{return false}
 }
 const noteList=()=>Array.isArray(st()?.aiNotes)?st().aiNotes:[]
 function note(kind,key){
  let best=null
  for(const n of noteList())if(n&&n.kind===kind&&n.key===key&&(!best||String(n.at||'')>=String(best.at||'')))best=n
  return best
 }
 const byline=n=>n?(n.by||'AI')+' 起草'+(n.at?' · '+when(n.at):''):''
 // The review note in the shape the 验收助手 card draws (verdict, reasons, draft to send when 退回).
 function reviewDone(ref,v,via){
  const data={verdict:v.suggest||'',reasons:v.notes?[v.notes]:[],draft:v.suggest==='return'?v.reason||'':v.notes||'',checks:v.checks||[]}
  return typeof Assistant!=='undefined'&&Assistant&&typeof Assistant._render==='function'?Assistant._render({data,ref,model:via,text:data.draft}):'<div class="aiDraftBox"><p>'+esc(v.notes||'')+'</p>'+(v.reason?'<p>'+esc(v.reason)+'</p>':'')+'</div>'
 }
 // A queued job goes back through the server with the pasted text itself: it reads it with the same parseBack.
 const pastedOf=f=>String(f.pasted||'')
 // 验收助手 on paper: the material of one handed-in piece of work, the answer back as a review note.
 function review(ref){
  const jobId=online()&&job('review:'+ref)?'review:'+ref:''
  return show(flow('review',{title:'复制给 AI 看交回',material:{ref},jobId,apply:async(v,part,f)=>{
   if(part.jobId&&online())await finish(part.jobId,pastedOf(f))
   else if(!await keepNote({kind:'review',key:ref,text:v.notes,...(v.suggest?{suggest:v.suggest}:{}),...(v.reason?{reason:v.reason}:{})}))return {msg:UNKEPT,html:reviewDone(ref,v,BY_PASTE)}
   return {msg:'已记下验收意见，还要你自己点通过或退回',html:reviewDone(ref,v,BY_PASTE)}
  }}))
 }
 function brief(){
  const day=today(),jobId=online()&&job('brief:'+day)?'brief:'+day:''
  return show(flow('brief',{title:'复制给 AI 写今日简报',material:{day},jobId,apply:async(v,part,f)=>{
   if(part.jobId&&online())await finish(part.jobId,pastedOf(f))
   else if(!await keepNote({kind:'brief',key:day,text:v.text,first:v.first||''})){
    const title=part.built?.refs?.get?.(v.first)||''
    return {msg:UNKEPT,html:'<div class="aiDraftBox"><span class="aiDraft">'+esc(BY_PASTE+' 起草')+'</span><p>'+(title?'<b>先办「'+esc(title)+'」</b>：':'')+esc(v.text)+'</p></div>'}
   }
   return {msg:'今天的简报记下了，首页的简报里能看到'}
  }}))
 }
 // 问一句 never queues (SPEC2 3.5): the answer is shown here and changes nothing.
 function ask(text){
  return show(flow('ask',{title:'复制给 AI 问一句',material:{text},apply:async(v,part)=>{
   const data={...v,refs:(v.refs||[]).map(r=>typeof r==='string'?{ref:r,title:part.built?.refs?.get?.(r)||r}:r),sources:[],by:BY_PASTE,draft:true}
   const html=typeof Assistant!=='undefined'&&Assistant&&typeof Assistant._answer==='function'?Assistant._answer(data):'<div class="aiDraftBox"><p>'+esc(v.answer)+'</p></div>'
   return {msg:'这是 AI 的回答，只是参考，没有改动任何记录',html}
  }}))
 }
 // 拆一句话: the answer fills the entry form the same way the built-in AI does (use(data) is the page's own).
 // One piece fills the form; several open the same piece-by-piece list.
 function parse(text,use){
  return show(flow('parse',{title:'复制给 AI 拆这句话',material:{text},apply:async v=>{
   const items=Array.isArray(v.items)?v.items:[]
   if(typeof closeSheet==='function')closeSheet()
   setTimeout(()=>{try{use?.({...(items.length===1?items[0]:{}),items,by:BY_PASTE,draft:true})}catch(e){say(e.message)}},0)
   return {msg:'AI 拆好了，已经填进表单，请看一眼再记下'}
  }}))
 }
 // 整理聊天：一块一块复制。chunks: [{material:{text,source,me}, messages, batch, name, label}], or queued jobs [{jobId, label}].
 function extractFlow(o){
  return flow('extract',{title:o.title||'复制给 AI 整理',parts:o.parts,reopen:o.reopen,apply:async(data,part,f)=>{
   if(part.jobId&&online()){
    const fb=feedback(await finish(part.jobId,pastedOf(f)))
    return {msg:'这一块收下 '+fb.added+' 条，放进了待确认'+(fb.rejected.length?'，'+fb.rejected.length+' 条信息不全没收下':''),html:fb.html,counted:true}
   }
   let items=(data?.items||[]).filter(x=>x&&typeof x==='object')
   if(typeof ChatParse!=='undefined'&&typeof ChatParse.merge==='function'&&part.messages)items=ChatParse.merge([],items,part.messages,{batch:part.batch||'local',name:part.name||'聊天记录'})
   items=items.map(x=>({...x,source:{kind:'chat',name:((part.name?part.name+' · ':'')+'我的 AI 整理').slice(0,60),ref:x.source?.ref||part.material?.source?.ref||''}}))
   if(!items.length)return {msg:'这一块 AI 没找到要办的事'}
   const before=(st()?.inbox||[]).length
   for(let i=0;i<items.length;i+=200)await save({type:'inbox-add',items:items.slice(i,i+200),by:BY_PASTE})
   const added=(st()?.inbox||[]).length-before
   return {msg:'这一块放进待确认 '+added+' 条'+(items.length-added>0?'，'+(items.length-added)+' 条以前就有，没有再放':'')}
  }})
 }
 // 交给我的 AI: the status of one queued thing, said the same way everywhere.
 function status(kind,key){
  const n=note(kind,key),j=job(kind+':'+key)
  // A job next to a note means the note is out of date (the home page changed since the brief was written).
  if(j)return n&&kind==='brief'?'要更新 · '+jobState(j):jobState(j)
  if(n)return '已完成 · '+byline(n)
  return ''
 }
 // The two ways, for one place. kind: review | brief. key: the ref or the day.
 function pathsHTML(kind,key,{queue:canQueue=true}={}){
  if(mode()!=='mine')return ''
  if(online()&&canQueue&&!qAt)queue()
  const line=online()&&canQueue?status(kind,key):''
  return '<div class="myPaths" data-key="my-'+esc(kind)+'"><span class="myPathsHead">'+icon('sparkles')+'<span>让我的 AI 来'+(line?' · <b>'+esc(line)+'</b>':'')+'</span></span><span class="myPathsBtns">'+
   (online()&&canQueue?'<button type="button" class="plain" data-my="hand:'+esc(kind)+':'+esc(key)+'">交给我的 AI</button>':'')+
   '<button type="button" class="plain" data-my="paste:'+esc(kind)+':'+esc(key)+'">复制给 AI，再把回答贴回来</button></span></div>'
 }
 async function hand(kind,key){
  const v=await queue(true)
  const n=note(kind,key),j=job(kind+':'+key)
  const what=n?'已经有了：'+byline(n):j?jobState(j)+'。对你的 AI 说「'+SAY+'」，它就会来做。':!v?'这台工作台还没有「待处理」清单，先用「复制给 AI，再把回答贴回来」。':kind==='review'?'待处理里没有这件：可能已经有验收意见了，或者它还没交回。':'待处理里没有这件，可能已经做过了。'
  if(typeof openBox==='function')openBox('交给我的 AI','<div class="aiDraftBox"><span class="aiDraft">'+esc(kindNames[kind]||'这件事')+'</span><p>'+esc(what)+'</p></div>'+(v?sayBlock():'')+
   '<div class="dlgActions"><span class="spacer"></span><button type="button" class="plain" data-my="paste:'+esc(kind)+':'+esc(key)+'">复制给 AI，再把回答贴回来</button>'+(v&&count()?'<button type="button" class="mainBtn" data-my="list">看全部待处理 · '+count()+'</button>':'')+'</div>')
 }
 async function act(name,el){
  const [a,...rest]=name.split(':'),arg=rest.join(':')
  if(a==='list')return openList()
  if(a==='say'){if(typeof copyText==='function')return copyText(SAY,el);return navigator.clipboard?.writeText(SAY)}
  if(a==='connect'){if(typeof closeDialog==='function')closeDialog();if(typeof Settings!=='undefined'&&Settings?.open)return Settings.open('connect');return}
  if(a==='take'){
   const j=job(arg),kind=String(j?.kind||arg.split(':')[0])
   const key=arg.slice(arg.indexOf(':')+1)
   if(kind==='review')return review(key)
   if(kind==='brief')return brief()
   return show(extractFlow({title:'复制给 AI 整理',parts:[{jobId:arg,label:j?.title||''}]}))
  }
  if(a==='hand'){const [k,...r]=arg.split(':');return hand(k,r.join(':'))}
  if(a==='paste'){const [k,...r]=arg.split(':'),key=r.join(':');return k==='review'?review(key):k==='brief'?brief():null}
  const f=flows.get(arg)
  if(!f)throw Error('这一步已经过期了，请重新打开')
  if(a==='copy')return copy(f,el)
  if(a==='back')return back(f)
  if(a==='skip'){f.i++;f.problems=[];f.pasted='';f.msg='跳过了一块';return paint(f)}
 }
 if(typeof document!=='undefined'&&document.addEventListener){
  document.addEventListener('click',e=>{
   const el=e.target.closest?.('[data-my]')
   if(!el)return
   e.preventDefault()
   Promise.resolve(act(el.dataset.my,el)).catch(err=>{if(typeof showError==='function')showError(err);else say(err.message)})
  })
  document.addEventListener('change',e=>{
   const el=e.target
   if(!el?.matches?.('[data-my-mode]'))return
   setMode(el.value).then(m=>{say(m==='off'?'已改成不用 AI，一切按规则走':m==='mine'?'已改成「我的 AI」':'已改成「内置 AI」');if(typeof Assistant!=='undefined'&&Assistant?.rerender)Assistant.rerender()},err=>{say(err.message);if(typeof Assistant!=='undefined'&&Assistant?.rerender)Assistant.rerender()})
  })
 }
 return {SAY,BY_PASTE,modes,mode,chosen,setMode,modeHTML,queue,homeLine,openList,listHTML,jobText,parseBack,flow,show,pasteHTML,extractFlow,review,brief,ask,parse,note,byline,status,pathsHTML,when,_act:act,_jobs:jobs}
})()
