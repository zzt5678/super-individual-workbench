// 导入聊天记录与往年资料（前端）。全局 ChatImport：open(text?) 打开三步向导（粘贴或选文件 → 对号入座 → 提取与进度），
// available()、batches()、showSource(ref)。所内版把原文交给工作台保存并在那里分批整理；离线演示页全部在浏览器里跑，
// 原文存在这个浏览器里（互动演示只在本页内存里）。所有结果只进「待确认」，老板点确认才生效。
const ChatImport=(()=>{
 const esc=v=>typeof h==='function'?h(v):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
 const isDemo=()=>typeof showcase!=='undefined'&&!!showcase
 const online=()=>typeof served!=='undefined'&&!!served&&!isDemo()
 const today_=()=>typeof d!=='undefined'&&d?d:new Date().toISOString().slice(0,10)
 const state=()=>typeof s!=='undefined'&&s?s:{people:[],projects:[],inbox:[]}
 const spaceNow=()=>typeof space!=='undefined'?space:'demo'
 const say=t=>{if(typeof notice==='function')notice(t)}
 const words=e=>typeof errorText==='function'?errorText(e):String(e?.message||e||'没有完成')
 const call=(path,method='GET',body)=>api(path,method==='GET'&&body===undefined?{method}:{method,body,timeout:method==='POST'&&path==='chat/batches'?600000:60000})
 const statusNames={running:'正在整理',waiting:'等你的 AI 来整理',paused:'已暂停',failed:'有几批没整理成',done:'完成',deleting:'正在删除'}
 const howNames={exact:'名字一致',derived:'常用称呼',note:'备注里有名字',contains:'名字里包含',saved:'上次记住的',self:'',hint:'看名字像客户或外部'}
 const AI_HINT='接上 AI 后，还能从同一段记录里找出规则认不出的待办、决定和经验。'
 const BIG=200000
 // ---------- storage for pages without the workbench (offline file, public demo) ----------
 const Local=(()=>{
  const mem={batches:[],messages:new Map(),names:{}}
  let dbp=null
  const idb=()=>typeof indexedDB!=='undefined'&&!isDemo()
  function open(){
   if(!idb())return Promise.resolve(null)
   return dbp||(dbp=new Promise(ok=>{
    try{
     const r=indexedDB.open('studio-chat-v1',1)
     r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('batches',{keyPath:'id'});db.createObjectStore('messages')}
     r.onsuccess=()=>ok(r.result);r.onerror=()=>ok(null)
    }catch{ok(null)}
   }))
  }
  async function tx(store,mode,fn){
   const db=await open();if(!db)return undefined
   return new Promise((ok,bad)=>{const t=db.transaction(store,mode),req=fn(t.objectStore(store));t.oncomplete=()=>ok(req?.result);t.onerror=t.onabort=()=>bad(Error('浏览器没能保存原文，请检查可用空间'))})
  }
  // A batch and its source text must be committed or removed together. IDB delete() returns
  // undefined even on success, so do not use the return value to infer memory-only mode.
  async function changeBatch(id,batch,messages){
   const db=await open()
   if(!db){
    mem.batches=mem.batches.filter(x=>x.id!==id)
    if(batch){mem.batches.unshift(batch);mem.messages.set(id,messages)}
    else mem.messages.delete(id)
    return
   }
   return new Promise((ok,bad)=>{
    const t=db.transaction(['batches','messages'],'readwrite')
    t.oncomplete=()=>ok()
    t.onerror=t.onabort=()=>bad(Error('浏览器没能更新原文，请检查可用空间'))
    try{
     const a=t.objectStore('batches'),b=t.objectStore('messages')
     if(batch){a.put(batch);b.put(messages,id)}else{a.delete(id);b.delete(id)}
    }catch(e){t.abort();bad(e)}
   })
  }
  async function all(){const got=await tx('batches','readonly',st=>st.getAll());return (got===undefined?mem.batches:got).filter(b=>b.space===spaceNow())}
  return {
   async list(){return (await all()).sort((a,b)=>String(b.at).localeCompare(String(a.at)))},
   put:(batch,messages)=>changeBatch(batch.id,batch,messages),
   async messages(id){const got=await tx('messages','readonly',st=>st.get(id));return got===undefined?mem.messages.get(id)||[]:got||[]},
   remove:id=>changeBatch(id),
   async hashes(){const set=new Set();for(const b of await all())for(const x of b.hashes||[])set.add(x);return set},
   names(){if(isDemo())return mem.names[spaceNow()]||{};try{return JSON.parse(localStorage.getItem('studio.chat.names.'+spaceNow())||'{}')||{}}catch{return {}}},
   setNames(v){if(isDemo()){mem.names[spaceNow()]={...(mem.names[spaceNow()]||{}),...v};return}try{localStorage.setItem('studio.chat.names.'+spaceNow(),JSON.stringify({...this.names(),...v}))}catch{}}
  }
 })()
 // ---------- wizard state ----------
 let W=null,timer=0
 const blank=()=>({step:1,mode:'chat',text:'',fileName:'',name:'',format:'',choosing:false,parsed:null,rows:[],newFor:-1,project:'auto',remember:true,source:'chat',table:null,tableKind:'',paras:null,
  info:null,saved:{},preview:null,dup:null,dupWhere:[],mask:false,busy:false,error:'',note:'',result:null,job:null})
 const live=()=>(state().projects||[]).filter(p=>!p.closed)
 const mates=()=>(state().people||[]).filter(p=>!p.left&&!p.archived)
 const mapObj=()=>Object.fromEntries((W.rows||[]).filter(r=>r.type).map(r=>[r.name,{type:r.type,id:r.type==='staff'?r.id:''}]))
 const root=()=>typeof document!=='undefined'?document.getElementById('ciRoot'):null
 function paint(){
  const el=root()
  if(!el)return
  const prev=el.dataset?.step,stage=W.result?'done':String(W.step)+(W.choosing?'-format':'')
  el.innerHTML=view()
  if(!el.dataset)return
  el.dataset.step=stage
  if(prev!==stage||W.error){
   const head=el.querySelector(W.error?'[role="alert"]':W.choosing?'.ciChoose h3':W.result?'.aiDraftBox':'.steps [aria-current]')
   if(head){head.tabIndex=-1;head.focus({preventScroll:true});head.scrollIntoView({block:'nearest'})}
  }
 }
 const btn=(label,act,cls='plain',extra='')=>'<button type="button" class="'+cls+'" data-ci="'+esc(act)+'"'+(W?.busy?' disabled aria-busy="true"':'')+extra+'>'+esc(label)+'</button>'
 const actions=(...list)=>'<div class="ciActions tools">'+list.filter(Boolean).join('')+'</div>'
 const p_=t=>'<p class="hint">'+esc(t)+'</p>'
 function steps(){
  const names=W.mode==='chat'?['粘贴或选文件','对号入座','提取']:['粘贴或选文件','认一认','提取']
  return '<ol class="steps">'+names.map((t,i)=>'<li'+(i+1===W.step?' aria-current="step"':i+1<W.step?' class="done"':'')+'><span>'+esc(t)+'</span></li>').join('')+'</ol>'
 }
 function view(){
  if(!W)return ''
  const body=W.result?resultView():W.step===1?step1():W.step===2?(W.mode==='chat'?step2():step2data()):step3()
  return steps()+(W.error?'<p class="setInfo warnText" role="alert">'+esc(W.error)+'</p>':'')+(W.note?'<p class="hint" role="status">'+esc(W.note)+'</p>':'')+body
 }
 // ---------- step 1: paste or pick a file ----------
 function help(){
  return '<details class="ciHelp"><summary>怎么把聊天记录拿出来</summary><ul>'+
  ['微信电脑版：在聊天窗口里按住 Shift 点选，或右键「多选」，选好后复制，粘贴到上面。','合并转发：在手机上多选后「合并转发」给自己（文件传输助手），在电脑上打开那条聊天记录，全选复制。','手机：长按一条消息 →「多选」→ 勾好 →「更多」→「邮件」，把邮件正文复制过来。','企业微信、钉钉、飞书：用管理后台或客户端自带的导出，选文本或表格（.txt / .csv）。','也可以用你信得过的导出工具得到 .txt、.csv、.html 文件再选进来。'].map(t=>'<li>'+esc(t)+'</li>').join('')+
  '</ul>'+p_('工作台不读取、不解密任何聊天软件的数据库，只处理你粘贴或选进来的文字。')+'</details>'
 }
 function chooser(){
  const p=W.parsed
  const all=Object.entries(ChatParse.formats).filter(([k])=>!['table'].includes(k))
  const sample=p.messages.slice(0,6).map(m=>'<li><b>'+esc(m.speaker||'（没认出是谁）')+'</b> <small>'+esc(m.time||'')+'</small> '+esc(String(m.text).slice(0,60))+'</li>').join('')
  return '<section class="ciChoose" aria-label="选一下格式"><h3>拿不太准是哪种格式，选一下</h3>'+
   '<div class="pills">'+p.candidates.filter(c=>c.format!=='table').map(c=>'<button type="button" data-ci="fmt:'+esc(c.format)+'" aria-pressed="'+(c.format===p.format)+'">'+esc(c.label)+'<small>'+Math.round(c.score*100)+'%</small></button>').join('')+'</div>'+
   '<label>其他格式<select id="ciFormat"><option value="">选一个…</option>'+all.map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('')+'</select></label>'+
   '<p class="hint">按「'+esc(p.label)+'」读出来是这样：</p><ul class="ciPreview">'+(sample||'<li>没读出内容</li>')+'</ul>'+
   actions(btn('按这个格式继续','fmt:'+p.format,'mainBtn'))+'</section>'
 }
 function step1(){
  const chat=W.mode==='chat'
  const big=W.text.length>BIG
  return '<div class="pills" role="group" aria-label="导入什么">'+
   '<button type="button" data-ci="mode:chat" aria-pressed="'+chat+'">聊天记录</button><button type="button" data-ci="mode:data" aria-pressed="'+!chat+'">往年资料</button></div>'+
   (chat?p_('单聊、群聊都可以。粘贴一段，或选导出的文件（.txt .csv .html .json）。'):p_('从表格里整块复制（带表头），或选 .csv 文件：项目清单、同事名单、客户、供应商、材料价格、经验做法都认。往年总结、制度、流程这类文字也可以直接粘贴。'))+
   (big?'<div class="setRow"><div><b>已读取「'+esc(W.fileName||'粘贴的内容')+'」</b><small>'+W.text.length+' 字，内容太长就不在这里显示了</small></div><div class="setCtl">'+btn('换一份','clear','ghostBtn')+'</div></div>'
    :'<label>'+(chat?'把聊天记录粘贴到这里':'把表格或文字粘贴到这里')+'<textarea id="ciText" rows="9" maxlength="'+BIG+'" placeholder="'+esc(chat?'比如：\n橙鹿 2026/12/18 9:15\n好的，我周四上午发你':'比如从表格复制：\n项目名称\t客户\t面积\n借景小院\t丙先生\t320')+'">'+esc(W.text)+'</textarea></label>')+
   '<div class="tools"><label class="softBtn setFile"><span>选择文件</span><input type="file" id="ciFile" accept=".txt,.csv,.tsv,.md,.html,.htm,.json,.jsonl,.ndjson,.log,text/plain,text/csv,text/html,application/json" data-max-each="31457280" data-max-label="最多 30 MB" hidden></label>'+
   (chat?btn('用示例群聊试一下','sample','ghostBtn'):'')+(typeof pasteText==='function'?btn('从剪贴板粘贴','readClipboard','ghostBtn'):'')+'</div>'+
   (chat?'':p_('Excel、Word、PDF 文件不直接读：表格请另存为 CSV 或直接复制粘贴，文档请复制文字粘贴进来。'))+
   (W.choosing&&W.parsed?chooser():'')+
   (chat?help():'')+
   actions(btn('下一步','next1','mainBtn'))
 }
 // ---------- step 2: who is who ----------
 function options(r){
  const pick=r.type==='staff'?'staff:'+r.id:r.type
  const list=[['','请选'],['self','我自己'],...mates().map(p=>['staff:'+p.id,'同事 · '+p.name+(p.role?'（'+p.role+'）':'')]),['client','客户或外部'],['ignore','忽略'],['new','新建同事…']]
  return list.map(([v,n])=>'<option value="'+esc(v)+'"'+(v===pick?' selected':'')+'>'+esc(n)+'</option>').join('')
 }
 function step2(){
  const p=W.parsed,rows=W.rows,shown=rows.slice(0,60)
  const sample=new Map()
  for(const m of p.messages)if(!sample.has(m.speaker)&&m.text)sample.set(m.speaker,m.text.replace(/\s+/g,' ').slice(0,52))
  const range=p.range.from?p.range.from+(p.range.to&&p.range.to!==p.range.from?' 至 '+p.range.to:''):'没有日期'
  return '<p>认出 <b>'+p.messages.length+'</b> 条消息，'+rows.length+' 位说话的人（'+esc(range)+'）。格式：'+esc(p.label)+(p.inner?'（'+esc(p.innerLabel)+'）':'')+'。</p>'+
   p.warnings.map(w=>p_(w)).join('')+
   '<h3>这些人分别是谁</h3>'+p_('认出来的已经选好了，没认出的请选一下。选「忽略」会从本批原文和 AI 材料中排除该人的消息。其他人转述的内容仍会保留。')+
   shown.map((r,i)=>'<div class="setRow" data-key="ci'+i+'"><div><b>'+esc(r.name)+'</b><small>'+r.count+' 条'+(howNames[r.how]?' · '+esc(howNames[r.how]):'')+'</small>'+(sample.has(r.name)?'<small class="ciExample">“'+esc(sample.get(r.name))+'”</small>':'')+'</div><div class="setCtl"><select data-ci-map="'+i+'" aria-label="'+esc(r.name)+' 是谁">'+options(r)+'</select></div></div>'+
    (W.newFor===i?'<div class="setRow ciNew"><div><label>新同事的名字<input id="ciNewName" maxlength="40" value="'+esc(ChatParse.cleanName(r.name).base||r.name)+'"></label><label>岗位（可不填）<input id="ciNewRole" maxlength="50"></label></div><div class="setCtl">'+btn('建好','newStaff:'+i,'mainBtn')+btn('不建了','newCancel','ghostBtn')+'</div></div>':'')).join('')+
   (rows.length>60?p_('还有 '+(rows.length-60)+' 位说话少的人，按「客户或外部」处理。'):'')+
   '<h3>对应哪个项目</h3><label>这段聊天是关于<select id="ciProject"><option value="auto"'+(W.project==='auto'?' selected':'')+'>按消息内容自动分配</option>'+live().map(x=>'<option value="'+esc(x.id)+'"'+(W.project===x.id?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'<option value=""'+(W.project===''?' selected':'')+'>不挂项目</option></select></label>'+
   '<label class="check"><input type="checkbox" id="ciRemember"'+(W.remember?' checked':'')+'> 记住这些对应，下次导入自动认出</label>'+
   actions(btn('上一步','back','ghostBtn'),btn('下一步','next2','mainBtn'))
 }
 function step2data(){
  if(W.source==='table'){
   const t=W.table
   const kinds=[...Object.entries(ChatParse.tableKinds).map(([k,v])=>[k,v.label]),['other','其他表格']]
   return '<p>认成了 <b>'+esc(t.label)+'</b>，共 '+t.rows.length+' 行。</p>'+
    '<label>这张表是<select id="ciTableKind">'+kinds.map(([k,n])=>'<option value="'+esc(k)+'"'+(k===t.kind?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>'+
    p_('表头：'+t.headers.join('、')+'。主要按「'+t.nameCol+'」这一列整理。')+
    (ChatParse.tableStopped?.(t)?p_('有 '+ChatParse.tableStopped(t)+' 行状态是中止（或取消、暂停、流标这类），不会登记：工作台只分进行中和已交付，记成哪个都不对。'):'')+
    (t.dropped.length?p_('「'+t.dropped.join('」「')+'」这类联系方式不会放进去。'):'')+
    '<ul class="ciPreview">'+t.rows.slice(0,3).map(r=>'<li>'+esc(Object.entries(r).filter(([,v])=>v).map(([k,v])=>k+'：'+v).join('；').slice(0,120))+'</li>').join('')+'</ul>'+
    actions(btn('上一步','back','ghostBtn'),btn('下一步','next2','mainBtn'))
  }
  const list=W.paras||[]
  return '<p>按段落分成 <b>'+list.length+'</b> 段。</p>'+p_('制度、流程、往年总结会按段落整理成「长期记住」和「经验」，每一条都要你确认。')+
   '<ul class="ciPreview">'+list.slice(0,3).map(m=>'<li>'+esc(m.text.slice(0,120))+'</li>').join('')+'</ul>'+
   actions(btn('上一步','back','ghostBtn'),btn('下一步','next2','mainBtn'))
 }
 // ---------- step 3: extract ----------
 // What one piece is called: chat messages, table rows, or paragraphs of a document.
 const unit=()=>!W||W.mode==='chat'?'条消息':W.source==='table'?'行':'段'
 function messagesNow(){return W.mode==='chat'?ChatParse.includeSpeakers(W.parsed.messages,mapObj()):W.source==='table'?ChatParse.tableMessages(W.table):W.paras}
 const myWay=()=>{try{return typeof MyAI!=='undefined'&&MyAI&&typeof MyAI.mode==='function'?MyAI.mode():''}catch{return ''}}
 // The built-in AI only runs when the AI way is 内置 AI (or the page does not know the ways yet).
 function aiInfo(){
  if(!['','builtin'].includes(myWay()))return null
  const x=W.info?.ai
  return online()&&x?.available&&(W.source==='chat'||W.source==='prose')?x:null
 }
 function step3(){
  const msgs=messagesNow(),items=W.preview||[],by=ChatParse.summary(items)
  const ignored=W.mode==='chat'?W.parsed.messages.length-msgs.length:0
  if(!W.freshMessages?.length&&W.dup)return '<div class="setInfo" role="status">这 '+W.dup+' '+unit()+'以前导入过，没有新内容。不会重复创建记录，也不会调用 AI。</div>'+actions(btn('上一步','back','ghostBtn'),btn('再导入一份','again','mainBtn'))
  const chars=msgs.reduce((n,m)=>n+m.text.length,0)
  const fresh=W.freshMessages||msgs
  const parts=ChatParse.parts(fresh,12000).length
  const kinds=Object.entries(by).map(([k,n])=>(ChatParse.kindNames[k]||k)+' '+n+' 条').join('、')
  const ai=aiInfo(),mine=myWay()==='mine'&&(W.source==='chat'||W.source==='prose')
  // Speakers left at 「请选」 in step 2: say so here, with a way back (extract treats them as outsiders).
  const loose=W.mode==='chat'?(W.rows||[]).slice(0,60).filter(r=>!r.type).length:0
  return '<label>这批叫什么<input id="ciName" maxlength="60" value="'+esc(W.name)+'"></label>'+
   (loose?'<div class="entryRoute">'+(typeof ic==='function'?ic('info'):'')+'<span>还有 '+loose+' 人没对上：他们的话按外人处理，不会算成你交代的事，也不会记到同事名下。</span>'+btn('回去对一下','back','link')+'</div>':'')+
   (ignored?p_('已排除 '+ignored+' 条被忽略的消息，本批不保存这些原文，也不交给 AI。'):'')+
   '<p>共 <b>'+msgs.length+'</b> '+unit()+'，约 '+chars+' 字'+(W.dup?'，其中 '+W.dup+' '+unit()+'以前导入过'+(W.dupWhere.length?'（「'+esc(W.dupWhere.join('」「'))+'」）':'')+'，会跳过':'')+'。</p>'+
   '<section class="aiDraftBox"><span class="aiDraft">规则先找了一遍</span><p>'+(items.length?'找出 '+items.length+' 条：'+esc(kinds)+'。':'规则没找到明显的待办或决定。')+'</p>'+
   (items.length?'<ul class="ciPreview">'+items.slice(0,5).map(x=>'<li><b>'+esc(ChatParse.kindNames[x.kind]||x.kind)+'</b> '+esc(x.quote.slice(0,70))+'</li>').join('')+'</ul>':'')+
   // Online, 交给我的 AI and 复制给 AI hand the rule findings to the AI as candidates; this page alone puts them in first.
   p_(mine&&online()?'选「只按规则放进待确认」就直接放进去；交给 AI 时，这些会一起交给它，由它取舍。':'全部先放进「待确认」，你点确认才会生效。')+'</section>'+
   (ai?'<section class="setSection"><h3>再让 AI 整理一遍</h3><p>会发给「'+esc(ai.model)+'」（'+esc(ai.host)+(ai.local?'，在这台电脑上':'')+'）：共 '+fresh.length+' '+unit()+'、约 '+fresh.reduce((n,m)=>n+m.text.length,0)+' 字，预计分 '+parts+' 批。'+(ai.consented||ai.local?'':'第一次发到这个地址前会问你一次。')+'</p>'+
     '<label class="check"><input type="checkbox" id="ciMask"'+(W.mask?' checked':'')+'> 同事和说话人的名字、项目名、电话、门牌号换成代号再发（回来再换回；聊天里只提到的客户名不会换）</label>'+
     p_('AI 起草，发出前请看一眼：它找出来的也只进「待确认」。可以关掉这个窗口，整理会在所里的电脑上继续。')+'</section>'
    :mine?'<section class="setSection"><h3>再让我的 AI 整理一遍</h3><p>规则之外，你自己的 AI 能找出规则认不出的待办、决定和经验：共 '+fresh.length+' '+unit()+'、约 '+fresh.reduce((n,m)=>n+m.text.length,0)+' 字，分 '+parts+' 块。它找出来的也只进「待确认」。</p>'+
     (online()?p_('交给我的 AI：放进「待处理」，对你的 AI 说「'+(MyAI.SAY||'处理工作台')+'」它就来整理。它会读到这段原文。'):'')+
     p_('复制给 AI：一块一块复制给你常用的 AI，再把回答贴回来。不需要任何连接。')+'</section>'
    :myWay()==='off'?'':p_(online()&&W.info?.ai?.available&&W.source==='table'?'表格按列整理就够准，不用再让 AI 过一遍。':online()?AI_HINT:'这是演示页，只按规则整理。'+AI_HINT))+
   (online()&&!ai&&!mine&&myWay()!=='off'&&W.mode==='chat'?actions(btn('去设置接上 AI','aiSettings','link')):'')+
   (mine?actions(btn('上一步','back','ghostBtn'),btn('只按规则放进待确认','start:rules','ghostBtn'),btn('复制给 AI，再把回答贴回来','start:paste',online()?'plain':'mainBtn'),online()?btn('交给我的 AI','start:queue','mainBtn'):'')
   :actions(btn('上一步','back','ghostBtn'),ai?btn('只按规则放进待确认','start:rules','plain'):'',ai?btn('让 AI 再整理一遍','start:ai','mainBtn'):btn('放进待确认','start:rules','mainBtn')))
 }
 function progress(job){
  const b=job.batch,a=b.ai
  if(!a)return ''
  const pct=a.parts?Math.round((a.done+a.skipped+a.failed)/a.parts*100):100
  const state=b.status==='running'?'':b.status==='done'?' data-state="done"':b.status==='failed'?' data-state="error"':''
  const failed=(job.parts||[]).filter(p=>p.status==='failed')
  return '<div class="progressLabel"><span>'+esc(statusNames[b.status]||b.status)+'</span><span>'+(a.done+a.skipped)+' / '+a.parts+' 批</span></div>'+
   '<div class="progress"'+state+' style="--p:'+pct+'" role="progressbar" aria-valuenow="'+pct+'" aria-valuemin="0" aria-valuemax="100" aria-label="整理进度"></div>'+
   (b.error?p_(b.error):'')+
   (failed.length?'<ul class="ciPreview">'+failed.map(p=>'<li>第 '+(p.i+1)+' 批（第 '+p.from+'–'+p.to+' '+unit().replace('消息','')+'）：'+esc(p.error||'没整理成')+' '+btn('重试','retry:'+p.i,'link')+'</li>').join('')+'</ul>':'')+
   actions(b.status==='running'?btn('暂停','pause','plain'):'',['paused','failed'].includes(b.status)&&(a.queued||a.failed)?btn('继续','resume','mainBtn'):'',b.status!=='done'&&(a.queued||a.failed)?btn('剩下的只按规则处理','rules','ghostBtn'):'')
 }
 function resultView(){
  const r=W.result,b=W.job?.batch||r.batch,st=b?.stats||{}
  const running=b?.ai&&b.status!=='done'
  const added=st.added??r.added??0,skipped=st.skipped??r.skipped??0
  return '<section class="aiDraftBox"><span class="aiDraft">'+esc(running?statusNames[b.status]||'正在整理':'已放进待确认')+'</span>'+
   '<p>「'+esc(b?.name||W.name)+'」：'+(r.duplicates?r.duplicates+' '+unit()+'以前导入过，已跳过；':'')+'新增待确认 '+added+' 条'+(skipped?'，'+skipped+' 条重复没有再放':'')+(b?.ai?'，AI 已整理 '+(b.ai.done+b.ai.skipped)+' / '+b.ai.parts+' 批':'')+'。</p>'+(r.note?p_(r.note):'')+
   (r.offline?p_('这是演示，原文存在这个浏览器里'+(isDemo()?'，刷新后就没了':'')+'。'):'')+'</section>'+
   (W.job?progress(W.job):'')+
   (W.handed?'<section class="aiDraftBox"><span class="aiDraft">交给我的 AI</span><p>'+(W.handed.n?'有 '+W.handed.n+' 块放进了「待处理」':'已放进「待处理」')+'。对你的 AI 说「'+esc(MyAI.SAY||'处理工作台')+'」，它整理好的会出现在待确认里。</p>'+(W.handed.missing?p_('这台工作台还没有「待处理」清单，可以点下面「复制给 AI」一块块来。'):'')+actions('<button type="button" class="plain" data-my="list">看待处理</button>',btn('改成复制粘贴','paste','ghostBtn'))+'</section>':'')+
   (W.paste&&typeof MyAI!=='undefined'?'<section class="setSection"><h3>复制给 AI，再把回答贴回来</h3>'+MyAI.pasteHTML(W.paste)+'</section>':'')+
   actions(btn('去待确认看看','inbox','mainBtn'),btn('再导入一份','again','ghostBtn'))
 }
 // ---------- actions ----------
 async function readFile(file){
  if(!file)return
  if(file.size>30*1024*1024)throw Error('文件太大了（超过 30 MB），可以分几次导入')
  const buf=new Uint8Array(await file.arrayBuffer())
  const bad=ChatParse.unreadable(file.name,buf)
  if(bad)throw Error(bad==='聊天软件的数据文件'?'这像是聊天软件自己的数据文件。工作台不读取、不解密聊天软件的数据库，请用聊天软件自带的多选复制或导出功能':'这是'+bad+'，工作台不直接读。表格请另存为 CSV，文档请把文字直接复制粘贴进来')
  W.text=ChatParse.decode(buf);W.fileName=file.name;W.name=W.name||file.name.replace(/\.[^.]+$/,'').slice(0,60)
  W.parsed=null;W.choosing=false;W.format='';W.error=''
  if(W.mode==='chat'&&ChatParse.sniff(W.text,today_())==='table'){W.mode='data';W.note='这个文件像一张表格，先按往年资料处理。不对的话点上面的「聊天记录」。'}
  paint()
 }
 function enter2(){
  const text=W.text.trim()
  if(!text)throw Error('先粘贴一段内容，或选一个文件')
  W.error='';W.note=''
  if(W.mode==='chat'){
   const p=ChatParse.parse(text,{day:today_(),format:W.format||undefined})
   if(p.format==='table'&&!W.format){W.mode='data';W.note='这看起来是一张表格，不像聊天记录，先按往年资料处理。不对的话点上面的「聊天记录」再选格式。';return enter2()}
   if(!W.format&&p.uncertain){W.parsed=p;W.choosing=true;paint();return}
   if(!p.messages.length)throw Error('没认出任何消息，换一种格式试试')
   W.parsed=p;W.choosing=false
   W.rows=ChatParse.match(state(),p.speakers,W.saved)
   const g=ChatParse.groupProject(state(),ChatParse.includeSpeakers(p.messages,mapObj()));W.project=g||'auto';W.autoProject=true
   if(!W.name){W.name=autoName();W.defaultName=W.name}
  }else{
   const t=ChatParse.table(text,W.tableKind)
   if(t){W.table=t;W.source='table';W.paras=null;if(!W.name)W.name=t.label}
   else{W.source='prose';W.table=null;W.paras=ChatParse.proseMessages(text);if(!W.name)W.name='往年资料'}
  }
  if(W.mode==='chat')W.source='chat'
  W.step=2;paint()
 }
 function autoName(){
  return (W.rows.filter(r=>r.type!=='ignore'&&r.type!=='self').slice(0,2).map(r=>r.name).join('、')||'聊天').slice(0,50)+(W.parsed.range.from?' · '+W.parsed.range.from.slice(5):'')
 }
 async function enter3(){
  W.error=''
  const msgs=messagesNow()
  if(!msgs.length)throw Error('请保留至少一位说话人再继续')
  if(W.mode==='chat'&&W.name===W.defaultName)W.name=W.defaultName=autoName()
  const hashes=ChatParse.hashes(msgs)
  let dupSet=new Set()
  W.dup=0;W.dupWhere=[]
  let seen=new Set()
  if(online()){try{const r=await call('chat/check','POST',{hashes});seen=new Set(r.found||[]);W.dupWhere=r.batches||[]}catch{}}
  else seen=await Local.hashes()
  const inBatch=new Set()
  msgs.forEach((m,i)=>{if(seen.has(hashes[i])||inBatch.has(hashes[i]))dupSet.add(m.n);inBatch.add(hashes[i])})
  W.dup=dupSet.size
  W.freshMessages=msgs.filter(m=>!dupSet.has(m.n))
  W.preview=rulesFor('preview',dupSet)
  W.step=3;paint()
 }
 function rulesFor(batch,skip){
  const st=state(),day=today_()
  if(W.source==='table')return ChatParse.tableItems(st,W.table,{batch,name:W.name}).filter(x=>!skip.has(ChatParse.parseRef(x.source.ref)?.n))
  if(W.source==='prose')return ChatParse.proseItems(st,W.paras.filter(m=>!skip.has(m.n)),{batch,name:W.name})
  const map=mapObj()
  const msgs=messagesNow()
  return [...ChatParse.aliasItems(st,map,msgs.filter(m=>!skip.has(m.n)),{batch,name:W.name}),...ChatParse.extract(st,msgs,{batch,name:W.name,day,map,project:W.project,skip})]
 }
 async function withConsent(fn){
  try{return await fn()}catch(e){
   const nc=e?.data?.needConsent
   if(e?.status!==409||e?.data?.code!=='consent'||!nc)throw e
   if(!await askSure('第一次使用「'+nc.model+'」：这次的聊天内容会发到 '+nc.host+'。\n同意后，以后发往这个地址不再询问，可以在设置的「AI」里撤销。',{ok:'同意并继续'}))throw Error('已取消，没有发送任何内容')
   try{await call('ai/consent','POST',{host:nc.host,allow:true})}catch(x){throw Error(x.status===403?'请先在电脑上打开设置里的「AI」同意一次，再用手机发送':words(x))}
   return await fn()
  }
 }
 async function refreshState(){
  if(!online())return
  try{const r=await api('state');if(r?.state){s=r.state;if(r.day)d=r.day;if(typeof draw==='function')draw()}}catch{}
 }
 // how: rules | ai (built-in AI) | queue (交给我的 AI) | paste (复制给 AI，再把回答贴回来). With queue and paste the rule
 // findings go to the AI as candidates (it keeps what it wants); with rules and ai they go straight in.
 async function start(how){
  if(how===true||how===false)how=how?'ai':'rules'
  W.busy=true;W.error='';paint()
  try{
   if(!W.name.trim())W.name=W.source==='chat'?'聊天记录':W.source==='table'?W.table.label:'往年资料'
   if(online()){
    const mine=how==='queue'||how==='paste'
    const body={name:W.name.trim(),source:W.source,text:W.text,format:W.source==='chat'?(W.format||W.parsed.format):'',tableKind:W.source==='table'?W.table.kind:'',map:W.source==='chat'?mapObj():{},project:W.project,remember:W.remember,ai:{on:how==='ai',mask:!!W.mask,mine}}
    const r=await withConsent(()=>call('chat/batches','POST',body))
    W.result=r;W.job=r.batch.ai?{batch:r.batch,parts:[]}:null
    await refreshState()
    if(W.job)poll()
    if(how==='queue')await handOver(r.batch)
    if(how==='paste')await pasteOnline(r.batch)
   }else{
    await startLocal()
    if(how==='paste'){pasteLocal(W.result.batch);refresh()}
   }
  }finally{W.busy=false;paint()}
 }
 // 交给我的 AI: the batch's pieces wait in 待处理 (extract:<batch>#<n>) until the owner's AI takes them.
 async function handOver(batch){
  const q=typeof MyAI!=='undefined'?await MyAI.queue(true):null
  const n=(q?.jobs||[]).filter(j=>String(j.id).startsWith('extract:'+batch.id+'#')).length
  W.handed={n,missing:!q}
 }
 function pieces(batchId){
  const msgs=W.freshMessages||messagesNow(),me=(W.rows||[]).filter(r=>r.type==='self').map(r=>r.name)
  return ChatParse.parts(msgs,12000).map(p=>{
   const part=msgs.filter(m=>m.n>=p.from&&m.n<=p.to)
   return {material:{text:ChatParse.transcript(part),source:{name:W.name,ref:ChatParse.refOf(batchId,p.from)},me},messages:part,batch:batchId,name:W.name,label:'第 '+p.from+'–'+p.to+' '+unit().replace('条消息','条')}
  })
 }
 const shown=()=>{const g=typeof document!=='undefined'?document.getElementById('dlg'):null;return !!root()&&(!g||g.open&&!g.classList.contains('closing'))}
 const refresh=()=>{if(shown())paint();else reopen()}
 // 复制给 AI on the workbench: the queued pieces when the server has them, otherwise the same pieces made here.
 async function pasteOnline(batch){
  const q=typeof MyAI!=='undefined'?await MyAI.queue(true):null
  const list=(q?.jobs||[]).filter(j=>String(j.id).startsWith('extract:'+batch.id+'#'))
  W.handed=null
  W.paste=list.length?MyAI.extractFlow({parts:list.map(j=>({jobId:j.id,label:j.title||''})),reopen:refresh}):MyAI.extractFlow({parts:pieces(batch.id),reopen:refresh})
 }
 function pasteLocal(batch){
  if(typeof MyAI==='undefined'||!batch)return
  W.paste=MyAI.extractFlow({parts:pieces(batch.id),reopen:refresh})
 }
 // Offline file and public demo: same functions, run here; the inbox gets the proposals through save().
 async function startLocal(){
  const id='cb_'+Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-4)
  const msgs=messagesNow(),hashes=ChatParse.hashes(msgs),seen=await Local.hashes()
  const dup=new Set(),inBatch=new Set()
  msgs.forEach((m,i)=>{if(seen.has(hashes[i])||inBatch.has(hashes[i]))dup.add(m.n);inBatch.add(hashes[i])})
  if(msgs.length&&dup.size>=msgs.length)throw Error('这些内容以前都导入过了（共 '+msgs.length+' 条），没有新内容，这次没有再建导入记录')
  const items=rulesFor(id,dup)
  const days=msgs.map(m=>String(m.time).slice(0,10)).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)).sort()
  const chosen=mapObj()
  const batch={id,space:spaceNow(),name:W.name.trim().slice(0,60),at:new Date().toISOString(),source:W.source,format:W.source==='chat'?W.parsed.format:W.source==='table'?W.table.kind:'plain',count:msgs.length,range:{from:days[0]||'',to:days.at(-1)||''},
   speakers:(W.parsed?.speakers||[]).filter(p=>chosen[p.name]?.type!=='ignore').slice(0,200),status:'done',stats:{messages:msgs.length,fresh:msgs.length-dup.size,duplicate:dup.size,rules:items.length,byKind:ChatParse.summary(items),added:0,skipped:0},hashes}
  await Local.put(batch,msgs.map((m,i)=>({...m,hash:hashes[i],...(dup.has(m.n)?{dup:true}:{})})))
  if(W.remember&&W.source==='chat')Local.setNames(mapObj())
  const before=(state().inbox||[]).length
  const snapshot={...W}
  for(let i=0;i<items.length;i+=200)await save({type:'inbox-add',items:items.slice(i,i+200)})
  const added=(state().inbox||[]).length-before
  batch.stats.added=added;batch.stats.skipped=items.length-added
  await Local.put(batch,await Local.messages(id))
  W={...snapshot,result:{batch,duplicates:dup.size,added,skipped:items.length-added,offline:true},job:null,busy:false}
  if(!shown())reopen()
 }
 function reopen(){openSheet('<div id="ciRoot">'+view()+'</div>',{title:'导入聊天记录与资料',wide:true,onClose:closed})}
 // Closing the wizard: the settings list of imports shows the batch just added.
 function closed(){stopPoll();if(typeof Settings!=='undefined'&&typeof Settings.reload==='function'&&document.querySelector('[data-act="set:import:open"]'))try{Settings.reload('import')}catch{}}
 function stopPoll(){clearTimeout(timer);timer=0}
 // While the boss's own AI works through 待处理 (status waiting), look less often but keep the page current.
 function poll(wait=1500){
  stopPoll()
  if(!W?.job||!online())return
  timer=setTimeout(async()=>{
   if(!root()){stopPoll();return}
   try{
    const before=W.job.batch.stats?.added||0
    const r=await call('chat/batches/'+W.job.batch.id)
    W.job={batch:r.batch,parts:r.parts}
    if((r.batch.stats?.added||0)!==before)refreshState()
    paint()
    if(r.batch.status==='running')poll()
    else if(r.batch.status==='waiting')poll(5000)
   }catch(e){W.error=words(e);paint()}
  },wait)
 }
 async function jobAct(kind,arg){
  const id=W.job.batch.id
  const path='chat/batches/'+id+'/'+({pause:'pause',resume:'resume',retry:'resume',rules:'rules'})[kind]
  const body=kind==='retry'?{part:Number(arg)}:kind==='resume'?{failed:true}:{}
  const r=await withConsent(()=>call(path,'POST',body))
  const full=await call('chat/batches/'+id)
  W.job={batch:full.batch,parts:full.parts}
  if(kind==='rules')await refreshState()
  paint()
  if(full.batch.status==='running')poll()
  return r
 }
 async function run(act,el){
  const [kind,arg]=act.split(':')
  if(W.busy)return
  try{
   W.error=''
   switch(kind){
    case 'mode':W.mode=arg==='data'?'data':'chat';W.parsed=null;W.choosing=false;W.format='';W.note='';W.tableKind='';return paint()
    case 'sample':W.mode='chat';W.text=ChatParse.sample(today_());W.fileName='';W.name='示例群聊';W.format='';W.parsed=null;return enter2()
    case 'readClipboard':{const t=await pasteText();if(t){W.text=t;W.parsed=null;W.choosing=false;paint()}return}
    case 'clear':W.text='';W.fileName='';W.name='';W.parsed=null;return paint()
    case 'fmt':W.format=arg;W.choosing=false;return enter2()
    case 'next1':return enter2()
    case 'back':W.step=Math.max(1,W.step-1);W.newFor=-1;return paint()
    case 'next2':W.busy=true;paint();try{await enter3()}finally{W.busy=false;paint()}return
    case 'newCancel':W.newFor=-1;return paint()
    case 'newStaff':return await newStaff(Number(arg))
    case 'start':return await start(arg)
    case 'paste':{const b=W.job?.batch||W.result?.batch;if(!b)return;if(online())await pasteOnline(b);else pasteLocal(b);return paint()}
    case 'pause':case 'resume':case 'retry':case 'rules':return await jobAct(kind,arg)
    case 'aiSettings':if(typeof Assistant!=='undefined'&&Assistant.openSettings)return Assistant.openSettings();if(typeof Settings!=='undefined')return Settings.open('ai');return
    case 'inbox':stopPoll();if(typeof closeSheet==='function')closeSheet();if(typeof InboxUI!=='undefined')return setTimeout(()=>InboxUI.open(),260);return
    case 'again':{const keep={info:W.info,saved:W.saved};W={...blank(),...keep};paint();loadInfo();return}
   }
  }catch(e){W.error=words(e);W.busy=false;paint()}
 }
 async function newStaff(i){
  const name=(document.getElementById('ciNewName')?.value||'').trim(),role=(document.getElementById('ciNewRole')?.value||'').trim()
  if(!name)throw Error('请写新同事的名字')
  const snapshot={...W,rows:W.rows.map(r=>({...r}))}
  await save({type:'staff',name,...(role?{role}:{})},()=>{
   const p=(state().people||[]).find(x=>x.name===name&&!x.left)
   if(p)snapshot.rows[i]={...snapshot.rows[i],type:'staff',id:p.id,how:'new'}
   snapshot.newFor=-1;W=snapshot
   setTimeout(reopen,0)
  })
 }
 // ---------- public ----------
 async function loadInfo(){
  if(online()){
   const owner=W
   try{
    const r=await call('chat/batches')
    if(W===owner){
     W.info=r;W.saved=r.names||{}
     if(W.step===2&&W.parsed&&!W.busy&&W.newFor<0){
      const updated=ChatParse.match(state(),W.parsed.speakers,W.saved)
      W.rows=W.rows.map((row,i)=>row.manual?row:updated[i]);if(W.autoProject)W.project=ChatParse.groupProject(state(),messagesNow())||'auto';paint()
     }
     if(W.step===3&&!W.busy&&!W.result)paint()
    }
    return r
   }catch{return null}
  }
  if(W)W.saved=Local.names()
  return null
 }
 function open(text=''){
  stopPoll()
  W=blank()
  const t=typeof text==='string'?text:''
  W.text=t
  // Opened with text (from 交代工作): an old draft's 「恢复」 would overwrite what was just brought in, so drop that offer.
  if(t&&typeof document!=='undefined'&&typeof hideLane==='function'){const lane=document.getElementById('toast');if(lane?.querySelector('[data-draft]'))hideLane(lane,true)}
  if(t&&ChatParse.sniff(t,today_())==='table')W.mode='data'
  W.saved=online()?{}:Local.names()
  reopen()
  loadInfo()
 }
 async function openBatch(id){
  stopPoll()
  W=blank()
  if(online()){
   const r=await call('chat/batches/'+id)
   W.result={batch:r.batch,duplicates:r.batch.stats?.duplicate||0,added:r.batch.stats?.added||0,skipped:r.batch.stats?.skipped||0}
   W.job=r.batch.ai?{batch:r.batch,parts:r.parts}:null;W.step=3;W.name=r.batch.name
   reopen()
   if(r.batch.status==='running')poll()
  }else{
   const b=(await Local.list()).find(x=>x.id===id)
   if(!b)throw Error('找不到这次导入，请刷新')
   W.result={batch:b,duplicates:b.stats?.duplicate||0,added:b.stats?.added||0,skipped:b.stats?.skipped||0,offline:true};W.step=3;W.name=b.name
   reopen()
  }
 }
 const available=()=>typeof ChatParse!=='undefined'&&typeof document!=='undefined'
 async function batches(){
  if(online())return (await call('chat/batches')).items||[]
  return (await Local.list()).map(({hashes,...b})=>b)
 }
 async function remove(id){
  if(online()){const r=await call('chat/batches/'+id,'DELETE');await refreshState();return r}
  const b=(await Local.list()).find(x=>x.id===id)
  if(!b)throw Error('找不到这次导入，请刷新')
  const open_=(state().inbox||[]).filter(x=>x.status==='open'&&String(x.source?.ref||'').startsWith('chat:'+id+'#'))
  for(const x of open_)await save({type:'inbox-reject',id:x.id,reason:'删除了这次导入'})
  await Local.remove(id)
  return {deleted:id,rejected:open_.length}
 }
 function sourceHTML(v){
  const rows=v.messages.map(m=>{
   const body=m.kind==='text'||m.kind==='para'||m.kind==='row'?esc(m.text):'['+esc(ChatParse.kinds[m.kind]||'消息')+']'+(m.kind==='file'?' '+esc(m.text.replace(/^\[[^\]]*\]\s*/,'')):'')
   const focus=m.n===v.focus
   return '<li data-key="m'+m.n+'"'+(focus?' aria-current="true"':'')+'><div class="inboxMeta"><b>'+esc(m.speaker||'（没写是谁）')+'</b>'+(m.time?'<span>'+esc(m.time)+(m.approx?'（时间是推断的）':'')+'</span>':'')+(m.dup?'<span class="tag outline">以前导入过</span>':'')+'</div>'+
    (focus?'<blockquote class="inboxQuote"><mark>'+body+'</mark></blockquote>':'<p>'+body+'</p>')+'</li>'
  }).join('')
  return '<p class="hint">「'+esc(v.batch.name)+'」第 '+v.focus+' 条，前后各几条。只在这台电脑上能看到。</p><ol class="ciSource">'+(rows||'<li>这段原文已经找不到了</li>')+'</ol>'
 }
 async function showSource(ref){
  const r=ChatParse.parseRef(ref)
  if(!r)throw Error('找不到这段原文')
  let v
  if(online())v=await call('chat/source?ref='+encodeURIComponent(ref)+'&around=6')
  else{
   const b=(await Local.list()).find(x=>x.id===r.batch)
   if(!b)throw Error('这段原文所在的导入已经删除了')
   v={batch:b,focus:r.n,messages:(await Local.messages(b.id)).filter(m=>Math.abs(m.n-r.n)<=6)}
  }
  openSheet(sourceHTML(v),{title:'原文'})
  return v
 }
 const sourceButton=ref=>ChatParse.parseRef(ref)?'<button type="button" class="link" data-ci-src="'+esc(ref)+'">看原文</button>':''
 // 「看原文」 on inbox rows that came from an import, without touching the inbox module.
 function decorate(){
  if(typeof document==='undefined')return
  for(const el of document.querySelectorAll('.inboxItem[data-id]')){
   if(el.querySelector('[data-ci-src]')||[...el.querySelectorAll('button')].some(x=>/看原文/.test(x.textContent)))continue
   const x=(state().inbox||[]).find(v=>v.id===el.dataset.id)
   const html=sourceButton(x?.source?.ref)
   if(html)(el.querySelector('.inboxMeta')||el).insertAdjacentHTML('beforeend',html)
  }
 }
 // ---------- settings section ----------
 function sectionHTML(){
  const data=typeof setData!=='undefined'?setData.import:null
  const items=data?.items||[]
  const row=b=>{
   const range=b.range?.from?b.range.from+(b.range.to&&b.range.to!==b.range.from?' 至 '+b.range.to:''):''
   const waitAI=b.raw&&b.status==='waiting'?'格式没认出来，要 AI 来整理':''
   const note=[b.count+' 条',range,waitAI||statusNames[b.status]||'',b.stats?.added!=null?'放进待确认 '+b.stats.added+' 条':''].filter(Boolean).join(' · ')
   return '<div class="setRow" data-key="'+esc(b.id)+'"><div><b>'+esc(b.name)+'</b><small>'+esc(note)+'</small>'+(b.path&&b.path!==b.name?'<small>来源：'+esc(b.path)+'</small>':'')+(b.error?'<small class="warnText">'+esc(b.error)+'</small>':'')+'</div><div class="setCtl">'+
    '<button type="button" class="plain" data-act="set:import:view:'+esc(b.id)+'">'+(b.ai&&b.status!=='done'?'看进度':'详情')+'</button>'+
    '<button type="button" class="ghostBtn" data-act="set:import:del:'+esc(b.id)+'">删除</button></div></div>'
  }
  return '<p>老板的聊天记录和往年的表格、总结，是工作台最主要的资料来源。导入后先整理成「待确认」，你点确认才会生效。工作台不读取聊天软件的数据库，只处理你粘贴或选进来的文字。</p>'+
   (typeof setFailed==='function'?setFailed('import'):'')+
   '<div class="tools"><button type="button" class="mainBtn" data-act="set:import:open">导入聊天记录或资料</button><button type="button" class="ghostBtn" data-act="set:import:sample">用示例群聊试一下</button></div>'+
   (items.length?'<h3>导入过的</h3>'+items.map(row).join(''):'<p class="hint">还没有导入过。'+(online()?'原文保存在所里的电脑上，随备份一起走。':'这里是演示页，原文只存在这个浏览器里。')+'</p>')
 }
 async function sectionAct(raw,el){
  const [kind,id]=raw.split(':')
  if(kind==='open')return open()
  if(kind==='sample'){open(ChatParse.sample(today_()));W.name='示例群聊';return enter2()}
  if(kind==='view')return openBatch(id)
  if(kind==='del'){
   const b=(typeof setData!=='undefined'?setData.import?.items||[]:[]).find(x=>x.id===id)
   if(!await askSure('删除「'+(b?.name||'这次导入')+'」？\n原文和没确认的提议会从工作台删掉；已经确认生成的记录保留，命令日志和以前的备份里也还留有内容。删除后不能恢复。',{ok:'删除',danger:true}))return
   const run_=async()=>{const r=await remove(id);say('已删除，去掉了 '+r.rejected+' 条还没处理的提议');if(typeof Settings!=='undefined')Settings.reload('import')}
   return typeof setBusy==='function'?setBusy(el,run_):run_()
  }
 }
 async function sectionLoad(){
  try{setData.import={items:await batches()}}catch(e){setData.import={items:[],error:words(e)}}
 }
 if(typeof Settings!=='undefined'&&Settings&&typeof Settings.register==='function'){
  try{Settings.register({id:'import',title:'导入聊天记录与资料',order:35,render:sectionHTML,onAct:sectionAct,load:sectionLoad})}catch{}
 }
 // ---------- events ----------
 if(typeof document!=='undefined'&&document.addEventListener){
  document.addEventListener('click',e=>{
   const src=e.target.closest?.('[data-ci-src]')
   if(src){e.preventDefault();showSource(src.dataset.ciSrc).catch(x=>say(words(x)));return}
   const el=e.target.closest?.('#ciRoot [data-ci]')
   if(el){e.preventDefault();run(el.dataset.ci,el)}
  })
  document.addEventListener('input',e=>{
   if(!W)return
   const t=e.target
   if(t.id==='ciText'){W.text=t.value;W.parsed=null;W.choosing=false}
   else if(t.id==='ciName')W.name=t.value
  })
  document.addEventListener('change',e=>{
   if(!W||!e.target.closest?.('#ciRoot'))return
   const t=e.target
   if(t.id==='ciFile'){const f=t.files?.[0];t.value='';readFile(f).catch(x=>{W.error=words(x);paint()});return}
   if(t.id==='ciFormat'&&t.value){W.format=t.value;W.choosing=false;run('next1');return}
   if(t.id==='ciProject'){W.project=t.value;W.autoProject=false}
   if(t.id==='ciRemember')W.remember=t.checked
   if(t.id==='ciMask')W.mask=t.checked
   if(t.id==='ciTableKind'){W.tableKind=t.value;W.table=ChatParse.table(W.text,t.value)||W.table;paint()}
   if(t.dataset.ciMap!==undefined){
    const i=Number(t.dataset.ciMap),r=W.rows[i],v=t.value
    if(!r)return
    if(v==='new'){W.newFor=i;paint();return}
    W.newFor=-1
    r.manual=true
    if(v.startsWith('staff:'))Object.assign(r,{type:'staff',id:v.slice(6),how:''})
    else Object.assign(r,{type:v,id:'',how:''})
    if(W.autoProject){W.project=ChatParse.groupProject(state(),messagesNow())||'auto';const pick=document.getElementById('ciProject');if(pick)pick.value=W.project}
   }
  })
  document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target?.tagName==='INPUT'&&e.target.closest?.('#ciRoot'))e.preventDefault()})
  if(typeof MutationObserver!=='undefined'&&document.body){
   let queued=false
   new MutationObserver(()=>{if(queued)return;queued=true;(typeof requestAnimationFrame==='function'?requestAnimationFrame:setTimeout)(()=>{queued=false;if(document.querySelector('.inboxItem[data-id]'))decorate()})}).observe(document.body,{childList:true,subtree:true})
  }
 }
 return {open,available,batches,showSource,sourceButton,openBatch,remove,_view:()=>view(),_state:()=>W,_run:run,_section:sectionHTML,_local:Local}
})()
