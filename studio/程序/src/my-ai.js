// 老板自己接入的 AI（设置 → 接入我自己的 AI）在页面上的部分：
// - 待处理：GET /api/v1/queue 的清单，它经网关来领、来交（get_queue、take_job、finish_job）；页面上只看，不在这里做。
// - AI 起草的简报和验收意见（state.aiNotes）统一署名「谁 起草 · 何时」，不管是助手还是接入的 AI 写的。
const MyAI=(()=>{
 const esc=v=>typeof h==='function'?h(v):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
 const isDemo=()=>typeof showcase!=='undefined'&&!!showcase
 const online=()=>typeof served!=='undefined'&&!!served&&!isDemo()
 const st=()=>typeof s!=='undefined'&&s?s:null
 const icon=k=>typeof ic==='function'?ic(k):''
 const say=t=>{if(typeof notice==='function')notice(t)}
 const SAY='处理工作台'
 const kindNames={extract:'整理聊天和资料',file:'收件夹里的文件',review:'验收意见',brief:'今日简报'}
 // ---------- 待处理 ----------
 let Q=null,qAt=0,qBusy=null,qMissing=false
 function queue(force=false){
  if(!online()||qMissing||typeof api!=='function')return Promise.resolve(null)
  if(!force&&qAt&&Date.now()-qAt<20000)return Promise.resolve(Q)
  return qBusy||(qBusy=api('queue').then(v=>{Q=v&&typeof v==='object'?v:null;qAt=Date.now();return Q},e=>{if(e?.status===404)qMissing=true;qAt=Date.now();return Q}).finally(()=>{qBusy=null}))
 }
 // Whether an AI of the boss may take work from the list; null while the list has not been read.
 const connected=()=>Q&&'hasProcessToken' in Q?!!Q.hasProcessToken:null
 const jobs=()=>Array.isArray(Q?.jobs)?Q.jobs:[]
 const count=()=>Number(Q?.counts?.total??jobs().length)||0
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
 function sayBlock(){
  return '<div class="mySay"><span>对你的 AI 说</span><b>「'+SAY+'」</b><button type="button" class="plain" data-my="say">复制这句话</button></div>'+
   (Q&&!Q.hasProcessToken?'<p class="hint">还没有「可以替我整理」的连接，你的 AI 领不了这些活。<button type="button" class="link" data-my="connect">去建一个</button></p>':'')
 }
 function listHTML(filter=''){
  const list=jobs().filter(j=>!filter||String(j.id).startsWith(filter))
  return '<div class="myQueue">'+sayBlock()+
   (Q?.lastRun?.at?'<p class="hint">上次处理：'+esc((Q.lastRun.by||'你的 AI')+' · '+when(Q.lastRun.at))+'</p>':'')+
   (list.length?list.map(j=>'<article class="inboxItem myJob" data-status="new"><div class="inboxWhat">'+esc(j.title||j.id)+'</div>'+
    (j.source?'<p class="myJobSource">来源：'+esc(j.source)+'</p>':'')+
    '<div class="inboxMeta"><span>'+esc(jobLabel(j))+'</span>'+(sizeText(j)?'<span>'+esc(sizeText(j))+'</span>':'')+'<span>'+esc(jobState(j))+'</span></div>'+
    (j.hint?'<p class="hint">'+esc(j.hint)+'</p>':'')+'</article>').join('')+(Q?.more?'<p class="hint">还有 '+esc(Q.more)+' 件，先处理完上面这些。</p>':'')
   :'<div class="empty">'+icon('circle-check')+'<b>没有等你的 AI 处理的事</b><p>'+(typeof deskSay==='function'?deskSay:String)('导入了聊天记录、员工交回了东西、新的一天开始时，这里会出现要它做的事。')+'</p></div>')+'</div>'
 }
 async function openList(filter=''){
  await queue(true)
  if(typeof openBox==='function')openBox('等你的 AI 处理',listHTML(filter),'','',true)
 }
 const noteList=()=>Array.isArray(st()?.aiNotes)?st().aiNotes:[]
 function note(kind,key){
  let best=null
  for(const n of noteList())if(n&&n.kind===kind&&n.key===key&&(!best||String(n.at||'')>=String(best.at||'')))best=n
  return best
 }
 const byline=n=>n?(n.by||'AI')+' 起草'+(n.at?' · '+when(n.at):''):''
 async function act(name,el){
  if(name==='list')return openList()
  if(name==='say'){if(typeof copyText==='function')return copyText(SAY,el);return navigator.clipboard?.writeText(SAY)}
  if(name==='connect'){if(typeof closeDialog==='function')closeDialog();if(typeof Settings!=='undefined'&&Settings?.open)return Settings.open('connect')}
 }
 if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('click',e=>{
  const el=e.target.closest?.('[data-my]')
  if(!el)return
  e.preventDefault()
  Promise.resolve(act(el.dataset.my,el)).catch(err=>{if(typeof showError==='function')showError(err);else say(err.message)})
 })
 return {SAY,queue,connected,count,openList,listHTML,note,byline,when,_act:act}
})()
