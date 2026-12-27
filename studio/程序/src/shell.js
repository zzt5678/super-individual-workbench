// Page shell shared by every screen: in-place page updates, the two notice lanes, the sheet stack and history routing.
// Loaded before board.js so the capture listener below runs before the older hash listener there.
window.addEventListener('hashchange',e=>e.stopImmediatePropagation(),true)
const motionOK=()=>!matchMedia('(prefers-reduced-motion:reduce)').matches

// ---------- in-place update ----------
// draw() still builds HTML strings. morph() lays the new markup over the live nodes, matching children by
// id, data-key or data-act (then by position), so focus, typed values, scroll, open <details> and loaded images survive.
const morphKey=n=>n.nodeType===1?(n.id?'#'+n.id:n.getAttribute('data-key')?'k:'+n.getAttribute('data-key'):n.getAttribute('data-act')?'a:'+n.getAttribute('data-act'):''):''
const morphSame=(a,b)=>a.nodeType===b.nodeType&&a.nodeName===b.nodeName&&(a.nodeName!=='INPUT'||a.type===b.getAttribute('type')||!b.getAttribute('type')&&a.type==='text')
function morphAttrs(old,neu){
 const keepImg=old.nodeName==='IMG'&&old.dataset.file&&old.dataset.file===neu.getAttribute('data-file')
 for(const {name} of [...old.attributes]){
  if(neu.hasAttribute(name))continue
  if(keepImg&&(name==='src'||name==='class'))continue
  if(old.nodeName==='DETAILS'&&name==='open')continue
  old.removeAttribute(name)
 }
 for(const {name,value} of [...neu.attributes]){
  if(keepImg&&name==='class')continue
  if(old.nodeName==='DETAILS'&&name==='open')continue
  if(old.getAttribute(name)!==value)old.setAttribute(name,value)
 }
 if(old.nodeName==='IMG'&&!keepImg&&old.dataset.file&&!neu.hasAttribute('src')){old.removeAttribute('src');old.classList.remove('loaded')}
}
function morphNode(old,neu){
 if(old.nodeType===3||old.nodeType===8){if(old.nodeValue!==neu.nodeValue)old.nodeValue=neu.nodeValue;return}
 const focused=old===document.activeElement
 // Forms enhanced by setupFields own their markup; keep them while in use, otherwise take the fresh copy.
 if(old.nodeName==='FORM'&&old.studioFields){if(!old.contains(document.activeElement))old.replaceWith(neu);return}
 if(old.hasAttribute('data-keep')&&old.getAttribute('data-keep')===neu.getAttribute('data-keep'))return
 // A field marked data-typed keeps what was typed and not saved yet, as long as the saved value is still the same.
 const typed=old.nodeName==='INPUT'&&old.hasAttribute('data-typed')&&old.value!==old.defaultValue&&old.defaultValue===neu.defaultValue
 morphAttrs(old,neu)
 if(typed)return
 if(old.nodeName==='TEXTAREA'){if(!focused&&old.value!==neu.value)old.value=neu.value;return}
 if(old.nodeName==='INPUT'){
  if(!focused){if(old.type==='checkbox'||old.type==='radio')old.checked=neu.checked;else if(old.type!=='file'&&old.value!==neu.value)old.value=neu.value}
  return
 }
 if(old.nodeName==='CANVAS'||old.nodeName==='svg'&&old.outerHTML===neu.outerHTML)return
 morphChildren(old,neu)
 if(old.nodeName==='SELECT'&&!focused&&old.value!==neu.value)old.value=neu.value
}
function morphChildren(old,neu){
 const kids=[...old.childNodes],keyed=new Map(),loose=[]
 for(const n of kids){const k=morphKey(n);if(k&&!keyed.has(k))keyed.set(k,n);else loose.push(n)}
 const used=new Set()
 let ref=old.firstChild,at=0
 for(const nn of [...neu.childNodes]){
  const k=morphKey(nn)
  let match=null
  if(k){const c=keyed.get(k);if(c&&!used.has(c)&&morphSame(c,nn))match=c}
  else for(let j=at;j<Math.min(loose.length,at+4);j++){const c=loose[j];if(!used.has(c)&&morphSame(c,nn)){match=c;at=j+1;break}}
  while(ref&&used.has(ref))ref=ref.nextSibling
  if(match){
   used.add(match)
   if(match!==ref)old.insertBefore(match,ref);else ref=ref.nextSibling
   morphNode(match,nn)
  }else old.insertBefore(nn,ref)
 }
 for(const n of kids)if(!used.has(n)&&n.parentNode===old)n.remove()
}
function morph(target,html){
 const active=document.activeElement,inside=target.contains(active)&&active!==target
 const actKey=inside?active.getAttribute('data-act')||active.id:''
 const sel=inside&&'selectionStart' in active?[active.selectionStart,active.selectionEnd]:null
 const t=document.createElement('template');t.innerHTML=html
 morphChildren(target,t.content)
 if(!inside)return
 if(active.isConnected){
  if(document.activeElement!==active){active.focus({preventScroll:true});if(sel)try{active.setSelectionRange(...sel)}catch{}}
  return
 }
 const next=actKey&&([...target.querySelectorAll('[data-act],[id]')].find(el=>(el.getAttribute('data-act')||el.id)===actKey))
 if(next)next.focus({preventScroll:true})
 else{const h1=document.querySelector('#main h1');if(h1){h1.tabIndex=-1;h1.focus({preventScroll:true})}}
}

// ---------- notices ----------
// Two lanes: #toast carries a notice with a button (undo, view, continue); plain notices that arrive meanwhile
// go to #toastNote, so they never wipe out a button the owner may still need. Both move into an open sheet.
const sheetShown=()=>{const g=$('dlg');return !!g&&g.open&&!g.classList.contains('closing')}
function toastNoteEl(){
 let el=$('toastNote')
 if(!el){el=document.createElement('div');el.id='toastNote';el.setAttribute('role','status');el.hidden=true;document.body.append(el)}
 return el
}
// The notices live inside the sheet while it is open; take them out before the sheet content is replaced.
function parkToast(){for(const el of [document.getElementById('toast'),document.getElementById('toastNote')])if(el&&el.parentNode!==document.body)document.body.append(el)}
function placeToast(){
 const host=sheetShown()?$('dlg'):document.body
 for(const el of [$('toast'),$('toastNote')])if(el&&el.parentNode!==host)host.append(el)
}
const actionToastShown=()=>{const t=$('toast');return !!t&&!t.hidden&&!!t.querySelector('button')}
function showLane(el){
 placeToast();el.classList.remove('leaving')
 if(!el.hidden&&motionOK()){el.style.animation='none';void el.offsetWidth;el.style.animation=''}
 el.hidden=false
}
function hideLane(el,now=false){
 if(!el||el.hidden)return
 if(now||!motionOK()){el.hidden=true;el.classList.remove('leaving');return}
 el.classList.add('leaving')
 setTimeout(()=>{if(el.classList.contains('leaving')){el.hidden=true;el.classList.remove('leaving')}},140)
}
function notice(t){
 if(actionToastShown()){
  const el=toastNoteEl()
  clearTimeout(notice.noteTimer);el.textContent=t;showLane(el)
  notice.noteTimer=setTimeout(()=>hideLane(el),3200);return
 }
 const el=$('toast')
 clearTimeout(notice.timer);el.textContent=t;showLane(el)
 notice.timer=setTimeout(()=>hideLane(el),3400)
}
function noticeAction(text,label,fn,opts={}){
 const el=$('toast')
 clearTimeout(notice.timer)
 el.innerHTML='<span>'+h(text)+'</span>'
 const btn=document.createElement('button')
 btn.type='button';btn.className='toastAct';btn.textContent=label
 btn.addEventListener('click',async e=>{
  e.stopPropagation();hideLane(el,true)
  try{await fn?.()}catch(err){showError(err)}
 })
 el.append(btn);showLane(el)
 notice.timer=setTimeout(()=>hideLane(el),opts.ms||8000)
 return btn
}
function markCopied(btn){
 if(!btn||!btn.isConnected||btn.nodeType!==1){notice('已复制');return}
 btn.dataset.copied='已复制'
 clearTimeout(btn.copiedTimer)
 btn.copiedTimer=setTimeout(()=>{delete btn.dataset.copied},1500)
}
let lastClick={el:null,at:0}
const copyTarget=()=>lastClick.el?.isConnected&&Date.now()-lastClick.at<4000&&lastClick.el.matches('button,a')?lastClick.el:null
// The phone opens the workbench over plain http on the shop's network, where browsers keep navigator.clipboard away.
// The old way still works there: a hidden field, selected and copied. Inside an open dialog, or it could not be selected.
function plainCopy(text){
 const n=document.createElement('textarea'),back=document.activeElement,modal=[...document.querySelectorAll('dialog[open]')].at(-1)
 n.value=text;n.readOnly=true;n.setAttribute('aria-hidden','true');n.className='copyAside'
 ;(modal||document.body).append(n)
 try{n.focus({preventScroll:true});n.select();n.setSelectionRange(0,text.length);return document.activeElement===n&&document.execCommand('copy')===true}catch{return false}finally{n.remove();back?.focus?.({preventScroll:true})}
}
async function toClipboard(text){
 if(navigator.clipboard?.writeText)try{await navigator.clipboard.writeText(text);return true}catch{}
 return plainCopy(text)
}
async function copyText(text,btn=copyTarget()){
 try{
  if(!await toClipboard(text))throw Error('no clipboard')
  if(btn)markCopied(btn);else notice('已复制')
  return true
 }catch{manualText(text);return false}
}
function manualText(text){
 openSheet('<textarea readonly class="manualCopy" aria-label="要复制的文字">'+h(text)+'</textarea>'+hint('长按或拖选上面的文字，再复制。'),{title:'请手动复制'})
 const area=$('dlg').querySelector('.manualCopy');area?.focus({preventScroll:true});area?.select()
}
async function shareText(text,btn=copyTarget()){
 if(navigator.share&&matchMedia('(pointer:coarse)').matches){
  try{await navigator.share({text});return true}catch(e){if(e?.name==='AbortError')return false}
 }
 return copyText(text,btn)
}
// Page-level confirmation (some browsers and embedded panes block window.confirm). Resolves true / false.
// Opens its own small modal on top of any open sheet; Esc or 取消 is false.
function askSure(text,{ok='确定',cancel='取消',danger=false}={}){
 return new Promise(done=>{
  const g=document.createElement('dialog')
  g.className='sureBox';g.setAttribute('role','alertdialog');g.setAttribute('aria-label',String(text).split('\n')[0].slice(0,60))
  g.innerHTML='<div class="sureText">'+String(text).split('\n').map(x=>'<p>'+h(x)+'</p>').join('')+'</div><div class="sureBtns"><button type="button" class="plain" data-sure="0">'+h(cancel)+'</button><button type="button" class="'+(danger?'mainBtn danger':'mainBtn')+'" data-sure="1">'+h(ok)+'</button></div>'
  let settled=false
  const end=v=>{if(settled)return;settled=true;try{g.close()}catch{};g.remove();done(v)}
  g.addEventListener('click',e=>{const b=e.target.closest('[data-sure]');e.stopPropagation();if(b)end(b.dataset.sure==='1')})
  g.addEventListener('cancel',e=>{e.preventDefault();end(false)})
  g.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();end(false)}})
  document.body.append(g);g.showModal()
  g.querySelector('[data-sure="1"]').focus()
 })
}
async function pasteText(){
 try{
  if(!navigator.clipboard?.readText)throw Error('no clipboard')
  return (await navigator.clipboard.readText())||''
 }catch{notice('没能读取剪贴板，请长按输入框手动粘贴。');return ''}
}
;(()=>{
 // Runs while the page script loads, before app.js defines $().
 const el=document.getElementById('toast')
 if(!el)return
 // Notices written directly (ownerToast) still need to follow the open sheet.
 new MutationObserver(()=>{if(!el.hidden)placeToast()}).observe(el,{attributes:true,attributeFilter:['hidden'],childList:true})
 const pause=()=>clearTimeout(notice.timer)
 const resume=()=>{if(!el.hidden&&!el.contains(document.activeElement)){clearTimeout(notice.timer);notice.timer=setTimeout(()=>hideLane(el),2600)}}
 el.addEventListener('pointerenter',pause);el.addEventListener('focusin',pause)
 el.addEventListener('pointerleave',resume);el.addEventListener('focusout',()=>setTimeout(resume,0))
})()

// ---------- sheet stack ----------
// One <dialog id="dlg"> shows the top layer. Opening a detail from a list inside a sheet keeps the list node
// (with its scroll and search text) on the stack; 返回 puts it back as it was.
const sheet={stack:[],cur:null,pushNext:false}
let actCtx=null,lastFocus=null,lastFocusAct='',closing=null
const sheetKey=act=>act?String(act).split(':').slice(0,2).join(':'):''
function formEdited(){
 const f=$('form')
 return !!f&&$('dlg').contains(f)&&f.dataset.edited==='yes'&&typeof reversibleForms!=='undefined'&&reversibleForms.has((f.dataset.form||'').split(':')[0])
}
// openBox() calls this before it replaces the content of an open sheet.
function sheetBeforeOpen(){
 const g=$('dlg'),reviving=!!closing
 if(reviving)stopClosing()
 if(!g.open){
  lastFocus=document.activeElement;lastFocusAct=lastFocus?.getAttribute?.('data-act')||''
  sheet.stack=[];sheet.cur=null
  return {was:false}
 }
 const ctx=actCtx,act=ctx?.act||''
 const c=sheet.cur
 const push=!reviving&&c&&g.firstElementChild&&(sheet.pushNext||ctx?.inSheet&&!c.submit&&sheetKey(act)!==sheetKey(c.act))
 if(push){
  c.node=g.firstElementChild;c.scroll=g.querySelector('.dcontent')?.scrollTop||0
  c.cls=g.className;c.key=g.dataset.key;c.label=g.getAttribute('aria-label')
  sheet.stack.push(c)
 }else if(c&&!reviving)sheetDrop(c)
 return {was:true}
}
function sheetAfterOpen(title,submit){
 sheet.cur={act:actCtx?.act||'',title,submit:!!submit,onClose:null}
 sheet.pushNext=false
 const back=$('dlg').querySelector('.dhead [data-act=sheetBack]')
 if(back)back.hidden=!sheet.stack.length
}
function sheetDrop(layer){
 const fn=layer?.onClose
 if(layer)layer.onClose=null
 if(typeof fn==='function')try{fn()}catch(e){console.error(e)}
}
function sheetBack(force=false){
 if(!sheet.stack.length)return dismissEditor(true)
 if(!force&&formEdited())return noticeAction('还没保存，确定返回上一层吗？','返回',()=>sheetBack(true))
 studioPicker.close()
 const prev=sheet.stack.pop(),g=$('dlg')
 sheetDrop(sheet.cur)
 parkToast();g.replaceChildren(prev.node)
 g.className=prev.cls||'';g.dataset.key=prev.key||'';if(prev.label)g.setAttribute('aria-label',prev.label)
 const back=g.querySelector('.dhead [data-act=sheetBack]')
 if(back)back.hidden=!sheet.stack.length
 const body=g.querySelector('.dcontent')
 if(body){body.classList.remove('swapIn');if(motionOK()){void body.offsetWidth;body.classList.add('swapIn')}body.scrollTop=prev.scroll||0}
 sheet.cur=prev;prev.node=null
 placeToast()
 ;(g.querySelector('.dcontent [data-act],.dcontent input,.dhead button:not([hidden])')||g).focus({preventScroll:true})
}
function openSheet(html,o={}){
 if(sheetShown()&&sheet.cur)sheet.pushNext=true
 openBox(o.title||'',html,'','',!!o.wide)
 if(sheet.cur)sheet.cur.onClose=typeof o.onClose==='function'?o.onClose:null
 return $('dlg')
}
function closeSheet(){return sheet.stack.length?sheetBack(true):closeDialog()}
function stopClosing(){
 if(!closing)return
 const g=$('dlg')
 clearTimeout(closing.timer);g.removeEventListener('animationend',closing.end)
 g.classList.remove('closing');closing=null
}
function closeDialog(){
 studioPicker.close()
 const g=$('dlg')
 for(const layer of [sheet.cur,...sheet.stack.slice().reverse()])sheetDrop(layer)
 sheet.stack=[];sheet.cur=null;sheet.pushNext=false
 if(!g.open||closing)return
 if(!motionOK()){finishClose();return}
 g.classList.add('closing')
 const end=e=>{if(e.target===g)finishClose()}
 closing={end,timer:setTimeout(finishClose,230)}
 g.addEventListener('animationend',end)
}
function finishClose(){
 const g=$('dlg')
 if(closing){clearTimeout(closing.timer);g.removeEventListener('animationend',closing.end);closing=null}
 g.classList.remove('closing')
 if(g.open)g.close()
 placeToast()
 focusBack()
 sheetHistoryRelease()
 if(served&&s&&typeof syncWork==='function'&&[0,1,2,3,8,9,10,13,14].includes(view)&&!reopenDialog)setTimeout(()=>syncWork(),60)
}
function focusBack(){
 // Someone who went on typing to the assistant keeps the cursor there.
 if(sheetShown()||document.activeElement?.closest?.('.chat'))return
 const pick=act=>act?[...document.querySelectorAll('#main [data-act],#mast [data-act]')].find(el=>el.getAttribute('data-act')===act):null
 const el=lastFocus?.isConnected&&lastFocus!==document.body&&!lastFocus.closest('#dlg,[hidden]')?lastFocus:pick(lastFocusAct)
 if(el){el.focus({preventScroll:true});return}
 const h1=document.querySelector('#main h1')
 if(h1){h1.tabIndex=-1;h1.focus({preventScroll:true})}
}

// ---------- history ----------
// Pages push history entries (#projects, #projects/<id>, #settings …). An open sheet adds one guard entry,
// so Back closes the sheet (or returns one layer) before it changes the page. The first entry is a guard too:
// Back on the home page asks once more instead of leaving straight away.
let routingAt=0,skipPop=0,leaveAt=0,lastPage=null
function sheetHistoryArm(){
 if(history.state?.sw==='sheet')return
 try{history.pushState({sw:'sheet'},'',location.href)}catch{}
}
function sheetHistoryRelease(){
 setTimeout(()=>{if(!$('dlg').open&&history.state?.sw==='sheet'){skipPop++;history.back()}},0)
}
function syncRoute(changed){
 const route=routeOf({view,project}),now=location.hash==='#'?'':location.hash
 if(route===now)return
 const url=location.pathname+location.search+route
 try{
  if(changed&&Date.now()-routingAt>800){
   const st=history.state&&typeof history.state==='object'?history.state:{}
   history.replaceState({...st,sw:st.sw||'page',y:scrollY},'')
   history.pushState({sw:'page'},'',url)
  }else history.replaceState(history.state,'',url)
 }catch{}
}
function navigate(route){
 const r=typeof route==='number'?{view:route,project:''}:parseRoute(String(route??'').startsWith('#')?route:'#'+String(route??'').replace(/^\/+/,'').replace(/^home$/,''))
 if(!s)return
 if(r.project&&!s.projects.some(x=>x.id===r.project))r.project=''
 if(r.view===8&&typeof deskNav==='function')return deskNav()
 if(r.view===3&&typeof crewOpen==='function')return crewOpen('')
 if((r.view===9||r.view===10)&&typeof slPage==='function')return slPage(r.view)
 return goto(r.view,r.project)
}
function applyRoute(){
 if(!s)return
 routingAt=Date.now()
 const y=history.state?.y
 navigate(location.hash)
 routingAt=Date.now()
 if(typeof y==='number')requestAnimationFrame(()=>scrollTo(0,y))
}
const routeURL=()=>location.pathname+location.search+routeOf({view,project})
function leaveGuard(){
 if(view!==0||project){
  routingAt=0;goto(0)
  if(history.state?.sw==='root')try{history.pushState({sw:'page'},'',routeURL())}catch{}
  return
 }
 if(Date.now()-leaveAt<3000){history.back();return}
 leaveAt=Date.now()
 try{history.pushState({sw:'page'},'',routeURL())}catch{}
 notice('再按一次返回，就会离开工作台')
}
function historyGuard(){
 if(history.state?.sw)return
 // The entry below the app is always the home page, so the first back lands there rather than on a deep link.
 try{const here=location.href;history.replaceState({sw:'root'},'',location.pathname+location.search);history.pushState({sw:'page'},'',here)}catch{}
}
window.addEventListener('popstate',e=>{
 if(skipPop){skipPop--;return}
 const st=e.state||{}
 if(sheetShown()){
  if(sheet.stack.length)sheetBack()
  else dismissEditor(true)
  if(sheetShown())sheetHistoryArm()
  else if(st.sw==='root')try{history.pushState({sw:'page'},'',routeURL())}catch{}
  return
 }
 if(st.sw==='root')return leaveGuard()
 applyRoute()
})
