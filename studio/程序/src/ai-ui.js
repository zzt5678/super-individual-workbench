// The assistant's short jobs in the page (global Assistant): split a sentence, a review opinion, the brief, one question,
// an experience drafted from words. They run on the assistant's own model (server: ai.mjs); it is opened under
// 设置 → 助手 and has no other setting. Everything it returns is a draft: prefilled or shown for the owner to check.
// Without a server (offline demo) Assistant.available() is false and every entry shows a gentle hint instead.
const Assistant=(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
 const online=()=>typeof served!=='undefined'&&!!served&&!(typeof showcase!=='undefined'&&showcase)
 const DRAFT='助手起草，发出前请看一眼'
 const hints={parse:'助手开通后可以自动把这句话拆成谁来做、是哪件事、哪天交',review:'助手开通后可以自动对照要求，起草验收意见',brief:'助手开通后每天可以帮你排一排先办哪件',ask:'助手开通后可以直接问，它会翻记录回答',extract:'助手开通后可以从聊天记录里自动找出要办的事',draft:'助手开通后可以帮你起草经验'}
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
  if(!online())throw Error('这个页面没有连着工作台，助手暂时用不了')
  let r
  try{r=await fetch('/api/v1/'+path,{method,headers:headers(body!==undefined),body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'})}
  catch{throw Error('连不上工作台，请检查后再试')}
  let v={};try{v=await r.json()}catch{}
  if(!r.ok){const e=Error(v.error||'请求没有完成');e.status=r.status;e.code=v.code||'';throw e}
  return v
 }
 async function refresh(){
  if(!online()){status=null;return null}
  lastTry=Date.now()
  // The page asks before the answer is in: when the assistant becomes available, it is drawn again.
  const was=status?(status.mode||'')+'|'+!!status.available:''
  pending=pending||call('GET','ai/status').then(v=>{status=v;const now=(v?.mode||'')+'|'+!!v?.available;if(now!==was&&typeof draw==='function'&&typeof s!=='undefined'&&s)setTimeout(()=>{try{draw()}catch{}},0);return v},()=>status=null).finally(()=>pending=null)
  return pending
 }
 function available(){
  if(!online())return false
  // Not active yet: asked again now and then, so that activating it is noticed without a reload.
  if(!status?.available&&Date.now()-lastTry>30000)refresh()
  return !!status?.available
 }
 const ready=()=>online()?(status?Promise.resolve(status):refresh()):Promise.resolve(null)
 // Who does the queued work (ai.mjs mode): 'builtin' the assistant, 'mine' an AI the boss connected, 'off' rules only.
 const mode=()=>{if(online()&&!status&&Date.now()-lastTry>30000)refresh();return ['off','mine','builtin'].includes(status?.mode)?status.mode:''}
 const hint=purpose=>hints[purpose]||'助手开通后可以自动起草'
 const run=(purpose,input,extra={})=>call('POST','ai/run',{purpose,input,...extra})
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
  const r=await run('brief',{},{fresh:!!opts.fresh})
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
  const basis=sent.length?(cited.length?'<p class="hint">依据：回答用到了 '+cited.length+' 条，这次一共给助手看了 '+sent.length+' 条记录</p>':'<p class="hint">回答没有直接引用记录。下面是这次给助手看的全部 '+sent.length+' 条，可以点开核对</p>')+sourcesBlock(sent,cited)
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
   rows.push('<li><b>交回的文字</b> '+(b.hasText?'助手看到了':'交回里没有文字')+'</li>')
  }
  rows.push('<li><b>交回的图片</b> '+(r.images?'助手看了 '+esc(r.images)+' 张图':b?.image?'交回里有图片，这次助手没有看图，只对照了文字。图要你自己看一眼':'交回里没有图片')+'</li>')
  rows.push('<li><b>相关经验</b> '+(r.hints?.length?esc(r.hints.map(x=>x.title).join('、')):'没有命中公司的经验')+'</li>')
  const sent=(r.sources||[]).filter(x=>x.ref&&!['asked','returned','images','back'].includes(x.kind))
  return '<h3>对照依据</h3><ul class="aiBasis">'+rows.join('')+'</ul>'+(sent.length?'<details><summary>这次一起给助手看的记录 · '+sent.length+'</summary>'+sourcesBlock(sent,[])+'</details>':'')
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
 // The same 「今天 07:48」 as every other 「… 起草 · 时间」 line (MyAI.when), whichever AI wrote it.
 const when=iso=>{if(typeof MyAI!=='undefined'&&typeof MyAI.when==='function'){const w=MyAI.when(iso);if(w)return w}try{const t=new Date(iso);return (t.getMonth()+1)+'月'+t.getDate()+'日 '+String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0')}catch{return ''}}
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
 }
 if(typeof document!=='undefined')document.addEventListener('click',e=>{const el=e.target.closest?.('[data-ai]');if(!el)return;e.preventDefault();Promise.resolve(act(el.dataset.ai,el)).catch(err=>{if(typeof showError==='function')showError(err);else if(typeof notice==='function')notice(err.message)})})
 const openSettings=()=>{if(typeof Settings!=='undefined'&&typeof Settings?.open==='function')return Settings.open('assistant')}
 return {available,ready,refresh,mode,hint,parse,review,brief,ask,draftSkill,openSettings,trust,markWrong,bossVoice,takeReturn:()=>{const v=lastReturn;lastReturn=null;return v},DRAFT,_render:reviewHTML,_answer:answerHTML}
})()
