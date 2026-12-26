// The owner surface is derived from the existing ledger. Rules run first and need no model; when the platform AI
// is connected it adds drafts on top (brief, split, ask, review), always shown to the boss before anything is saved.
let expandedInbox=false,localSeat=false,entryDraft=null,justDone=null,lastTitle=null,homeFresh=false,splitDraft=null
const ownerStore=()=>Owner.memo(s)
// Optional capabilities from other packages: every call checks that the name exists first.
// aiOn: the built-in AI (内置 AI) does the work now. myMode: the AI way that actually runs (off / mine / builtin, SPEC2 3.1).
const myMode=()=>{try{return typeof MyAI!=='undefined'&&MyAI&&typeof MyAI.mode==='function'?MyAI.mode():''}catch{return ''}}
const aiOn=()=>{try{return typeof Assistant!=='undefined'&&typeof Assistant.available==='function'&&!!Assistant.available()&&['','builtin'].includes(myMode())}catch{return false}}
// Under the review checklist: the AI review note if one was written (any way, same byline), then the way to get one.
function reviewAIBlock(kind,id){
 const ref=kind+':'+id,mode=myMode()
 const n=mode!=='off'&&typeof MyAI!=='undefined'&&typeof MyAI.note==='function'?MyAI.note('review',ref):null
 const note=n?'<div class="aiDraftBox aiNote"><span class="aiDraft">验收意见 · '+h(MyAI.byline(n))+'</span>'+(n.suggest?'<p><b>'+(n.suggest==='pass'?'建议通过':'建议退回')+'</b>'+(n.reason&&n.reason!==n.text?'：'+h(n.reason):'')+'</p>':'')+'<p>'+h(n.text)+'</p><textarea data-ai-text hidden>'+h(n.text)+'</textarea><div class="aiFoot">'+(n.suggest!=='pass'&&n.text?'<button type="button" class="link" data-ai="useReturn:'+h(ref)+'">用这段退回</button>':'')+'</div><p class="hint">只是建议，通过还是退回由你来点。</p></div>':''
 const builtin=aiOn()&&typeof Assistant.review==='function'?b(n?'让 AI 再看一眼':'让 AI 先看一眼','oAiReview:'+id,'plain','sparkles'):''
 return note+toolsBar(packBtn('review',id),builtin)+(mode==='mine'&&typeof MyAI.pathsHTML==='function'?MyAI.pathsHTML('review',ref):'')
}
const packBtn=(scope,id='')=>!(typeof deskUI==='function'&&deskUI())&&typeof ContextPack!=='undefined'&&typeof ContextPack.build==='function'?b('复制给 AI','oPack:'+scope+':'+id,'subAction','sparkles','title="把背景整理成一段文字，贴给任何 AI 聊天"'):''
const actNode=act=>document.querySelector('[data-act="'+CSS.escape(act)+'"]')
// Buttons of a viewing dialog go into the sticky bar below the content (ui-contracts §4).
function viewActions(html){
 const box=$('form')?.querySelector('.dcontent')
 if(box&&html)box.insertAdjacentHTML('afterend','<div class="dlgActions">'+html+'</div>')
}
function ownerNotice(msg,label,fn,act){
 if(typeof noticeAction==='function')return noticeAction(msg,label,()=>Promise.resolve(fn()).catch(showError))
 ownerToast(msg,b(label,act))
}
// Share on phones (system sheet), copy elsewhere. Returns true only when the text left the page.
async function handOver(text,button,success='已复制，请粘贴到对话中发送。'){
 if(typeof shareText==='function'){
  try{const r=await shareText(text);if(r!==false){if(button?.isConnected&&typeof markCopied==='function')markCopied(button);return true}return false}catch{}
 }
 return clipForOwner(text,success,button)
}
async function undoKey(key){
 await save({type:'undo',key})
 if(typeof actionToastShown==='function'&&actionToastShown())hideLane($('toast'),true)
 if(justDone?.key===key){justDone=null;draw()}
}
async function markSent(kind,id,quiet=false){
 await save({type:kind==='work'?'d-mark-sent':'o-mark-sent',id,time:clockNow()})
 if(!quiet)ownerNotice('已记下：消息已发出','撤回',()=>save({type:kind==='work'?'d-mark-sent':'o-mark-sent',id,undo:true}),'oUnsent:'+kind+':'+id)
}
// "发出去": the first message (or the change request after 退回修改), then remember that it went out.
async function sendOut(kind,id){
 const node=actNode('oSend:'+kind+':'+id)
 let text,who
 if(kind==='work'){
  const x=assignment(id)
  if(!D.canReceive(x,d))return workCard(id)
  const info=receiver?.external?await getFieldLink(x).catch(()=>null):null
  text=D.broadcast(s,x,info?.external?info.url:'');who=workWho(x)
 }else{const t=byId(s.tasks,id);text=taskMessage(t);who=u(t.owner).name}
 if(await handOver(text,node,'已复制，请粘贴发送给'+who+'。'))await markSent(kind,id)
 else offerManual('oSentManual:'+kind+':'+id,'复制好、发出去以后，点这里记一下')
}
// When the browser refuses to copy, the boss copies by hand; this button records it afterwards.
function offerManual(act,text){
 const area=$('dlg').querySelector('textarea.manualCopy'),spot=$('clipHint')||$('manualCopy')||(area?.nextElementSibling?.matches('.hint')?area.nextElementSibling:area)
 if(!spot||$('dlg').querySelector('[data-act="'+CSS.escape(act)+'"]'))return
 spot.insertAdjacentHTML('afterend','<p class="hint manualSent">'+h(text)+' '+b(act.startsWith('oNudged')?'已经催过了':'已经发出去了',act,'link','check')+'</p>')
}
// "催一下": copy a short follow-up and record the nudge.
async function nudgeOut(kind,id){
 const node=actNode('oNudge:'+kind+':'+id)
 const text=kind==='work'?nudgeText(assignment(id)):taskMessage(byId(s.tasks,id),true)
 if(!await handOver(text,node,'催办的话已复制，请粘贴发送。'))return offerManual('oNudged:'+kind+':'+id,'复制好、发出去以后，点这里记一下')
 await save({type:kind==='work'?'d-nudge':'o-nudge',id,time:clockNow()})
}
const needsResend=t=>t.owner!=='self'&&!t.finished&&t.logs[0]?.action==='return'&&!t.sent
const businessPhoto=(a)=>a.cover?projectPhoto(a):space==='demo'&&(typeof deskUI!=='function'||!deskUI()||/^p[0-5]$/.test(a.id))?photo(a.art):'<span class="plainCover" aria-hidden="true">'+ic('house')+'<i>'+h(cut(a.name,8))+'</i></span>'
const otherPerson=t=>t.owner!=='self'
const clockLabel=t=>t.appt?'约在'+realDate(t.appt):t.due?t.due<d?'逾期 '+Math.round((Date.parse(d)-Date.parse(t.due))/86400000)+' 天':realDate(t.due)+'到期':''
const mainStatus=t=>t.finished?'已完成':t.state==='待验收'?'等你验收':t.state==='受阻'?'进度受阻':t.owner==='self'?'你来决定':t.due&&t.due<d?'进度逾期':t.state==='待接单'?(t.wait?'等对方':t.sent?'等交回':'还没发'):t.state
const ownerPeople=()=>s.people.filter(u=>!u.left)
const topSummary=t=>t.state==='待验收'?t.evidence:t.logs[0]?.body||t.description
const taskDesc=t=>{
 const text=topSummary(t)
 if(text===t.title)return otherPerson(t)?'还没有收到新的进展。':'办完后记下决定，也可以留到明天。'
 return text
}
function ownerNav(){
 if(view!==0)justDone=null
 const badge=D.home(s,d).badges.dispatch
 const items=[[0,'今天','sun','nav:0'],[8,'派活','send','txQueue'],[1,'项目','folder-kanban','nav:1'],[3,'员工','users-round','nav:3'],[2,'设计库','library-big','nav:2'],[9,'技能库','sparkles','nav:9']]
 const selected=i=>view===i||i===9&&(view===5||view===10)
 const searchTip=typeof submitKeys==='function'?'搜索（'+submitKeys()+'K）':'搜索'
 return '<div class="cap"><button class="brand" data-act="nav:0">'+logo+'<span>设计所工作台</span></button><nav aria-label="主菜单">'+items.map(([i,title,icon,act])=>'<button type="button" class="navbtn '+(selected(i)?'chosen':'')+'" data-act="'+act+'" '+(selected(i)?'aria-current="page"':'')+'>'+ic(icon)+h(title)+(i===8&&badge?'<span class="count pip" aria-label="'+badge+' 条要处理">'+badge+'</span>':'')+'</button>').join('')+'</nav><div class="utils">'+ib(searchTip,'search','search')+b(showcase?'体验版':space==='demo'?'示例数据':'我的设计所','oSpace','spaceBtn','chevron-down')+ib('设置','oSettings','settings-2')+'</div></div>'+
 (view===11?'':'<button type="button" class="fab" data-act="oEntry">'+ic('plus')+'交代工作</button>')
}
function ownerItem(t){
 const urgent=t.state==='受阻'||t.due&&t.due<d,approve=t.state==='待验收',mine=!otherPerson(t)
 const color=approve?'olive':urgent?'coral':'clay'
 const key=approve?'clipboard-check':urgent?'circle-alert':'notebook-pen'
 const sent=!mine&&!approve&&!D.forTask(s,t.id)?(needsResend(t)?'退回修改，还没告诉对方':t.sent||t.state==='待接单'?sentLabel(t,d):''):''
 const sub=[p(t.project).name,mine?'':taskWho(t),clockLabel(t),sent].filter(Boolean)
 const dispatch=D.forTask(s,t.id)
 const unsent=needsResend(t)||!t.sent&&t.state==='待接单'
 const left=dispatch?b(dispatch.status==='review'?'验收交回的活':'查看派活','txDetail:'+dispatch.id,'doAccept','clipboard-check'):approve?(t.proof?b('查看交付','oProof:'+t.id,'lineAction','eye'):'')+b('验收通过','oAccept:'+t.id,'doAccept','check')+b('退回修改','oReturn:'+t.id,'quietAction'):mine?b('记下决定','oDone:'+t.id,'lineAction','pencil')+b('明天再看','oLater:'+t.id,'quietAction'):(unsent?b(needsResend(t)?'复制修改要求':'发出去','oSend:task:'+t.id,'lineAction','send'):b('催一下','oNudge:task:'+t.id,'lineAction','bell'))+b('明天再看','oLater:'+t.id,'quietAction')
 return '<article class="ownerItem '+color+'"><div class="itemSign">'+ic(key)+'</div><div class="itemMain"><button class="readItem" data-act="taskInfo:'+t.id+'"><span class="statusLine"><b>'+h(mainStatus(t))+'</b><span>'+h(sub.join(' · '))+'</span></span><strong>'+h(t.title)+'</strong><span class="why">'+h(cut(taskDesc(t),approve?200:132))+'</span>'+ic('chevron-right')+'</button><div class="itemButtons">'+(approve&&t.evidence.length>200?b('查看完整交付','taskInfo:'+t.id,'lineAction','eye'):left)+'</div></div></article>'
}
// An assignment without a task shows up in the same list with the same card shape (FE-3).
function workItem(it){
 const x=assignment(it.id),review=x.status==='review',blocked=x.status==='blocked'
 const sub=[projectName(x.project),workWho(x),review||blocked?'':'逾期 '+Math.round((Date.parse(d)-Date.parse(x.due))/86400000)+' 天',review||blocked?'':sentLabel(x,d)].filter(Boolean)
 const why=x.submission?D.brief(x):x.body
 const btns=review?b('验收','txDetail:'+x.id,'doAccept','clipboard-check'):blocked?b('帮他处理','txDetail:'+x.id,'doAccept','arrow-right'):(x.sent?b('催一下','oNudge:work:'+x.id,'lineAction','bell'):b('发出去','oSend:work:'+x.id,'lineAction','send'))+(D.waitOf(x)&&x.sent?b('收到了','txImport:'+x.id,'quietAction','clipboard-check'):b('查看','txDetail:'+x.id,'quietAction'))
 return '<article class="ownerItem '+(review?'olive':'coral')+'"><div class="itemSign">'+ic(review?'clipboard-check':'circle-alert')+'</div><div class="itemMain"><button class="readItem" data-act="txDetail:'+h(x.id)+'"><span class="statusLine"><b>'+(review?'等你验收':blocked?'遇到困难':D.waitOf(x)&&x.sent?'过了约定的日子':'逾期没交回')+'</b><span>'+h(sub.join(' · '))+'</span></span><strong>'+h(x.title)+'</strong><span class="why">'+h(cut(why,review?200:132))+'</span>'+ic('chevron-right')+'</button><div class="itemButtons">'+btns+'</div></div></article>'
}
function todoItem(it){
 const late=it.due&&it.due<d
 return '<article class="ownerItem clay"><div class="itemSign">'+ic('notebook-pen')+'</div><div class="itemMain"><button class="readItem" data-act="oList:jots"><span class="statusLine"><b>我的待办</b><span>'+h(it.due?(late?'逾期 · ':'')+realDate(it.due):'没定日期')+'</span></span><strong>'+h(it.title)+'</strong>'+ic('chevron-right')+'</button><div class="itemButtons">'+b('办完了','oTodo:'+it.id,'lineAction','check')+'</div></div></article>'
}
const homeItem=it=>it.kind==='work'?workItem(it):it.kind==='todo'?todoItem(it):ownerItem(byId(s.tasks,it.id))
// "谁欠我东西": handed out (or promised in a chat), not back yet, and not already among the cards above.
// The rows are Dispatch.home(...).owed, the same list get_today, the 派活页 and the briefs count (item 2 of the fixes).
function owedRows(hm){
 return hm.owed.map(r=>({...r,x:r.work?assignment(r.work):byId(s.tasks,r.id),quiet:r.silent,kindKey:r.work?'work':'task',key:r.work||r.id}))
}
// Sent two or more days ago and still not back: 该催了 (AI-20, a rule, no model).
// Counted from the later of sending and the last nudge (JRN-11), so 「已经催过了」 takes it off the 该催了 list for two days.
function owedRow(r){return '<div class="owedRow'+(r.wait?' promised':'')+'"><button type="button" class="owedMain" data-act="'+h(r.work?'txDetail:'+r.work:'taskInfo:'+r.id)+'"><b>'+h(r.title)+'</b><small>'+h([r.ownerName,r.projectName||'公司事务',r.resend?'退回修改，还没告诉对方':r.quiet?r.status:(r.poke?'该催了 · ':'')+sentLabel(r.x,d)].join(' · '))+'</small></button>'+
  (r.unsent?b(r.resend?'复制修改要求':'发出去','oSend:'+r.kindKey+':'+r.key,'lineAction','send'):b('催一下','oNudge:'+r.kindKey+':'+r.key,'lineAction','bell'))+
  (r.wait?b('收到了','txImport:'+r.key,'quietAction','clipboard-check','aria-label="收到了，记下交回的内容：'+h(cut(r.title,20))+'"'):'')+'</div>'}
function owedPanel(hm){
 const rows=owedRows(hm)
 if(!rows.length)return ''
 const late=hm.counts.poke
 return '<section class="owedPanel"><div class="ownerSection"><h2>派出去的活'+(late?' <span>'+late+' 件该催了</span>':'')+'</h2>'+b('全部','oList:owed','subAction','arrow-right')+'</div>'+rows.slice(0,5).map(owedRow).join('')+(rows.length>5?hint('还有 '+(rows.length-5)+' 件，点「全部」看。'):'')+'</section>'
}
function opTitle(e){
 const t=e.task&&(s.tasks.find(x=>x.id===e.task)||Owner.voided(s).find(x=>x.id===e.task)),x=!t&&e.work&&D.state(s).work.find(v=>v.id===e.work)
 const name=t?.title||x?.title||''
 return (name?'「'+cut(name,16)+'」':'')+(e.label||'')
}
function recentOps(list,title='最近操作'){
 if(!list.length)return ''
 return '<section class="recentOps"><h2>'+h(title)+'</h2>'+list.map(e=>'<div class="opRow"><span><b>'+h(cut(opTitle(e),46))+'</b><small>'+h(dayName(e.on)+(e.can?'':' · '+e.why))+'</small></span>'+b('撤回','oUndoKey:'+e.id,'lineAction','undo-2',e.can?'':'disabled aria-disabled="true" title="'+h(e.why)+'"')+'</div>').join('')+'</section>'
}
function lastStep(filter){
 const e=undoList(s,filter)[0]
 if(!e)return ''
 return '<div class="opRow single"><span><b>上一步：'+h(cut(e.label,40))+'</b>'+(e.can?'':'<small>'+h(e.why)+'</small>')+'</span>'+b('撤回上一步','oUndoKey:'+e.id,'lineAction','undo-2',e.can?'':'disabled aria-disabled="true"')+'</div>'
}
function justDoneStrip(){
 if(!justDone)return ''
 return '<div class="justDone" role="status">'+ic('circle-check')+'<span><b>'+h(justDone.text)+'</b>'+(justDone.settled?'<small>已沉淀：'+h(justDone.settled)+'</small>':'')+'</span>'+(justDone.fb?b('给'+feedbackWho(justDone.fb)+'发一句结果','oFeedback:'+justDone.fb.replace(':','~'),'lineAction','send'):'')+b('撤回','oUndoKey:'+justDone.key,'lineAction','undo-2')+ib('收起提示','oDoneHide','x')+'</div>'
}
function weekLine(){
 const w=weekRecap(s,d)
 if(w.empty)return ''
 return '<section class="weekRecap"><h2>这周</h2><p>'+h(w.parts.join(' · '))+'</p>'+b('看完成记录','oList:recent','subAction','chevron-right')+'</section>'
}
function ownerProjectStrip(){
 const arr=live()
 if(!arr.length)return '<div class="projectEmpty">'+ic('folder-open')+'<h3>从手上的项目开始</h3>'+hint('只需填项目名。以后交代给谁、交了什么，都能在这里找回来。')+b('新建项目','newProject','mainBtn','plus')+'</div>'
 const active=D.ledger(s).tasks.filter(t=>!t.finished),quiet=new Map(quietProjects(s,d).map(x=>[x.id,x.days]))
 return '<div class="ownerSection"><h2>进行中的项目 <span>'+arr.length+'</span></h2>'+b('全部项目','nav:1','subAction','arrow-right')+'</div><div class="managerProjects">'+arr.slice(0,4).map((a,i)=>{
  const t=active.filter(t=>t.project===a.id),waiting=t.filter(t=>t.state==='待验收'),blocked=t.filter(t=>t.state==='受阻')
  const still=quiet.get(a.id)
  const line=blocked.length?blocked.length+' 件受阻':waiting.length?waiting.length+' 件待验收':still?still+' 天没动静':t.length?t.length+' 件进行中':a.phase
  return '<button class="ownerProject '+(!i?'feature':'')+'" data-act="project:'+a.id+'">'+businessPhoto(a)+'<span class="identityProj"><strong>'+h(a.name)+'</strong><small>'+h([a.phase===line?'':a.phase,line].filter(Boolean).join(' · '))+'</small></span>'+ic('arrow-up-right')+'</button>'
 }).join('')+'</div>'
}
// Every number on the home page comes from Dispatch.home (UX-6, FE-3). First screen: what waits for me, who owes me.
function ownerSummary(){
 const now=Owner.summary(s,d),hm=D.home(s,d),c=hm.counts
 if(!s.projects.length&&!D.state(s).work.some(x=>x.status!=='closed')&&!c.inbox&&!c.decide&&!(typeof deskUI==='function'&&deskUI()&&s.office?.jots?.some(x=>x.todo&&!x.closed)))return firstProjectScreen(now)+boardSignal()
 const items=hm.items,show=expandedInbox?items:items.slice(0,4)
 const date=fmt(d)+'　星期'+wday(d).slice(1)
 const pendingFollow=P.followups(s,d).filter(x=>!D.state(s).work.some(t=>t.caseId===x.id&&D.live(t)))
 const bump=lastTitle!==null&&lastTitle!==c.title;lastTitle=c.title
 const title=c.title?'今天有 <em'+(bump?' class="bump"':'')+'>'+c.title+'</em> 件事等你处理':c.inbox?'今天先过一遍 <em>'+c.inbox+'</em> 条待确认':'今天没有要你处理的事'
 // Same rows as the 派出去的活 panel below and get_today (Dispatch.home owed), so the numbers always agree.
 const sub=[c.avail?b('另有 '+c.avail+' 条可以派出去','txQueue:avail','subAction','layers'):'',c.waiting?b(c.waiting+' 条等交回'+(c.unsent?'（'+c.unsent+' 条还没发）':''),'oList:owed','subAction','clock-3'):''].filter(Boolean).join('')
 const fresh=homeFresh;homeFresh=false
 return '<div class="ownerWelcome"><div><div class="dateLine">'+h(date)+'</div><h1>'+title+'</h1>'+(sub?'<div class="homeSub">'+sub+'</div>':'')+'</div><div class="welcomeActions">'+(typeof ProvisionUI!=='undefined'?ProvisionUI.shortcut():'')+packBtn('today')+b('今日简报','oBriefView','subAction','file-text')+(c.waiting||D.find(s,{},d).some(r=>r.record)?b('记交回','txImport','plain','clipboard-check'):'')+b('交代工作','oEntry','mainBtn','plus')+'</div></div>'+
 (typeof ManagedUI!=='undefined'?ManagedUI.line(c):'')+briefPanel()+InboxUI.card(s,c.inbox)+(typeof MyAI!=='undefined'&&typeof MyAI.homeLine==='function'?MyAI.homeLine():'')+
 '<div class="ownerBoard"><div class="focusPanel">'+justDoneStrip()+(show.length?'<div class="focusList"'+(fresh?' data-fresh':'')+'>'+show.map(homeItem).join('')+(items.length>4?b(expandedInbox?'收起':'再看 '+(items.length-4)+' 件','oMore','expandFocus','chevron-down'):'')+'</div>':
 '<div class="freeNow">'+ic('circle-check')+'<h2>等你处理的事已经看完</h2><p>交回的结果、卡住和逾期的事，会自动出现在这里。</p>'+b('查看所有工作','oList:allTasks','plain','list')+'</div>')+
 owedPanel(hm)+
 (c.held||pendingFollow.length?'<div class="heldLine">'+(c.held?b('明天再看 · '+c.held,'oList:held','subAction','clock-3'):'')+(pendingFollow.length?b('等回访 · '+pendingFollow.length,'oList:follow','subAction','calendar-days'):'')+'</div>':'')+
 '<div class="followBar">'+b('全部工作','oList:allTasks','subAction','list')+b('随手记'+(now.jots.length?' · '+now.jots.length:''),'oList:jots','subAction','notebook-pen')+(now.next.length?b('约定 · '+now.next.length,'oList:next','subAction','calendar-days'):'')+'</div>'+
 '</div><aside class="officeSide">'+ownerProjectStrip()+slHome()+weekLine()+recentOps(undoList(s).slice(0,4))+'</aside></div>'
}
function ownerSpace(){
 if(typeof deskUI==='function'&&deskUI()){
  const demo=space==='demo'
  return openBox('切换工作台',hint(demo?'示例里的人名和项目是虚构的。修改示例不会改动你的业务记录。':'示例参考提供一套填好的项目和任务，可以直接练习。')+b(demo?'回到我的工作台':'打开示例参考','swap','mainBtn','arrow-right'))
 }
 openBox('示例数据和我的记录',hint(space==='demo'?'现在看的是示例数据，人名和项目都是虚构的。你自己的记录在「我的设计所」，两边互不影响。':'现在看的是你自己的记录。示例数据单独存放，看完不会影响这里。')+b(space==='demo'?'进入我的设计所':'看示例数据','swap','mainBtn','arrow-right'))
}
function ownerSettings(){
 openBox('设置与工具',row('现在看的是',space==='demo'?'示例数据 · 和自己的记录分开保存':'我的设计所 · '+s.projects.length+' 个项目')+
 b(space==='demo'?'进入我的设计所':'看示例数据','swap','hit','folder-open')+
 b('备份与接入说明','settings','hit','hard-drive')+b('导出这份记录','export','hit','download')+
 '<details class="professional"><summary>专业工具</summary>'+hint('给负责维护流程的人使用。日常派工与验收不需要在这里配置。')+
 b('管理专业方法与版本','skTab:0','hit','layers')+b('核实案例与反馈','skTab:1','hit','clipboard-check')+b('查看模型调用','skTab:2','hit','history')+
 b('评测与复盘配置','skTab:3','hit','settings-2')+b('详细日程与派工','oLegacy','hit','calendar-days')+b('从群名单文件导入同事','import','hit','users-round')+'</details>')
}
function ownerList(kind){
 const ledger=D.ledger(s),data=Owner.summary(ledger,d),arr={allTasks:data.active,recent:data.recent,held:data.held,assigned:data.assigned,all:data.active.filter(otherPerson),finished:ledger.tasks.filter(t=>t.finished===d),next:data.next}[kind]
 const label={allTasks:'全部工作',recent:'过去 7 天完成的工作',held:'明天再看',assigned:'今天新交代的事',all:'员工在做的事',finished:'今天已办完',jots:'随手记',follow:'到期回访',next:'本周约定',voided:'已作废'}[kind]
 if(kind==='voided')return openBox(label,(Owner.voided(s).map(t=>'<div class="jot">'+row(fmt(t.voided?.on)+' 作废 · '+projectName(t.project)+' · '+u(t.owner).name,t.title+(t.voided?.reason?'（'+t.voided.reason+'）':''))+toolsBar(b('恢复','oRestore:'+t.id,'plain','undo-2'))+'</div>').join('')||hint('没有作废的事。'))+recentOps(undoList(s).filter(e=>e.type==='o-cancel'||e.type==='o-restore').slice(0,3),'最近作废或恢复'))
 if(kind==='follow')return openBox(label,hint('这些是之前约好要回看结果的事项。')+P.followups(s,d).map(caseRow).join(''))
 if(kind==='jots')return openBox(label,b('交代工作','oEntry','mainBtn','plus')+bar('已记下')+(data.jots.map(x=>'<div class="jot">'+row(fmt(x.on)+(x.project?' · '+p(x.project).name:''),x.body)+toolsBar(b('转成任务','oJot:'+x.id,'plain','plus'),b('收起','oTidy:'+x.id,'link'))+'</div>').join('')||hint('随手记会留在这里。'))+'<details><summary>收起的记录</summary>'+ownerStore().jots.filter(x=>x.closed).map(x=>row(fmt(x.on),x.body)+(x.link?b('查看任务','taskInfo:'+x.link,'link'):b('放回','oTidy:'+x.id,'link'))).join('')+'</details>')
 if(kind==='owed'){const rows=owedRows(D.home(s,d));return openBox('派出去的活',hint('交代给同事、还没交回的事，和聊天里别人答应你、还没给的东西。首页「等你处理」里已有的不在这里重复。')+(rows.map(owedRow).join('')||hint('派出去的活都交回了。'))+b('去派活页','txQueue:waiting','subAction','arrow-right'))}
 if(kind==='held')return openBox(label,arr.map(t=>row(p(t.project).name,t.title)+b('放回今天','oBack:'+t.id,'link','undo-2')).join(''))
 openBox(label,(kind==='recent'?hint('按实际完成日计算，含今天。点开工作可查看交付或决定。'):'')+taskList(arr)+(kind==='allTasks'?'<details><summary>已办完</summary>'+taskList(ledger.tasks.filter(t=>t.finished))+'</details>'+(Owner.voided(s).length?b('已作废 · '+Owner.voided(s).length,'oList:voided','link','archive'):''):''),'','',true)
}
// One box for everything: a work instruction, a question, a pasted chat log (SPEC 3.7). Rules decide, the boss sees it first.
function captureOne(pid='',person='',memoId='',text=''){
 const memo=memoId?byId(ownerStore().jots,memoId):null
 entryDraft={project:pid||memo?.project||'',owner:person,jot:memoId,locks:new Set(),hints:[],dropped:new Set(),extraKey:'',aiOwner:'',aiRoute:'',manualPicks:false}
 const label=person?'交给'+u(person).name:pid?'给'+p(pid).name+'记一件事':memo?'转成任务':'交代工作或随手记'
 const showPicks=!!(memo||pid||person||text)
 openBox(label,'<div class="simple-entry">'+area('要做什么','body',memo?.body||text||'',1200)+
 '<p id="entryEcho" class="entryEcho" hidden></p><p id="entryIssue" class="entryIssue" role="status" hidden></p><div id="entryExtra"></div>'+
 '<div id="entryPicks" '+(showPicks?'':'hidden')+'>'+
 duo(select('项目','project',[['','不挂项目'],...listP(true)],entryDraft.project),select('交给谁','owner',[['','只记下来'],['self','我自己'],...ownerPeople().map(x=>[x.id,x.name+(x.role&&x.role!=='未设岗位'?' · '+x.role:'')])],person))+
 '<div id="entryDate" hidden>'+field('截止日（可留空）','due','','date',10,false)+'</div></div>'+
 '<div id="entryPickOpen" '+(showPicks?'hidden':'')+'>'+b('先选项目或负责人','oEntryPicks','link','sliders-horizontal')+'</div>'+
 '<p id="entryHint" class="hint">写出人名、项目和日期，会自动帮你填好。也可以只记一句话、问一句，或贴一段聊天记录。</p>'+
 (splitDraft&&splitDraft.editing!=null?toolsBar(b('回到拆开的列表','oSplitView','link','list')):'')+'</div>','oEntry','记下来')
 const el=$('form').elements.body
 el.placeholder=space==='demo'?'例如，灰鲸明天把光影庭院的餐厅图给我':'写下安排，或粘贴一句工作消息'
 refreshEntry();el.focus({preventScroll:true})
}
// The extra row under the box. Rules decide where the text goes (a chat log, a question, several pieces of work);
// the AI can be asked to judge again. Nothing here saves anything: every route shows the result first.
function entryExtras(body,parsed,owner,project){
 const kind=entryKind(body),parts=[]
 if(typeof AgentUI!=='undefined'&&AgentUI.seat()&&kind!=='chat'&&body.length<=300&&/(?:查找|检索|搜索|找|查|核对|检查|搜).*(?:图号|图纸|表格|清单|CSV|PDF|[A-Z]{1,6}-\d{2,})|(?:CSV|PDF|图纸|图号|任务清单).*(?:查|找|搜|核对|哪一页)/i.test(body))parts.push('<div class="entryRoute">'+ic('sparkles')+'<span>可以在本机检索图纸或检查清单。</span>'+b('交给本机助手','oRunLocal','plain','arrow-right')+'</div>')
 if(entryDraft.aiRoute==='ask'&&kind!=='ask')parts.push('<div class="entryRoute">'+ic('sparkles')+'<span>AI 觉得这是在问问题。</span>'+b('问一句','oAsk','plain','arrow-right')+'</div>')
 if((kind==='chat'||entryDraft.aiRoute==='chat')&&typeof ChatImport!=='undefined'&&typeof ChatImport.open==='function')parts.push('<div class="entryRoute">'+ic('clipboard-list')+'<span>看起来是一段聊天记录，要从里面找出待办吗？</span>'+b('找出待办','oChat','plain','arrow-right')+'</div>')
 if(kind==='ask')parts.push('<div class="entryRoute">'+ic('info')+'<span>这像是一个问题。'+(aiOn()?'':'没接 AI 时会把相关记录列出来。')+'</span>'+b('问一句','oAsk','plain','arrow-right')+'</div>')
 const pieces=kind==='work'?splitEntry(s,body,d):[]
 if(pieces.length>=2)parts.push('<div class="entryRoute splitHint">'+ic('list')+'<span>这句话里有 '+pieces.length+' 件事：'+h(pieces.map(x=>(x.owner==='self'?'我':u(x.owner).name)+'「'+cut(x.title,12)+'」').join('、'))+'</span>'+b('拆开逐条确认','oSplit','plain','arrow-right')+'</div>')
 const who=parsed.unknown?.[0]
 if(who&&kind!=='chat'){
  const mates=ownerPeople()
  parts.push('<div class="entryRoute">'+ic('user-plus')+'<span>没认出「'+h(who)+'」。</span>'+b('加为同事并交给他','oAddMate:'+who,'plain','plus')+
   (mates.length&&Array.from(who).length>=2?'<span class="aliasPick"><select id="entryAliasWho" aria-label="是哪位同事的称呼"><option value="">是谁的称呼…</option>'+opts(mates.map(x=>[x.id,x.name]))+'</select>'+b('记为称呼','oAlias:'+who,'link','tag')+'</span>':'')+'</div>')
 }
 if(parsed.suggest&&!owner)parts.push('<div class="entryRoute">'+ic('send')+'<span>先按记录处理了。</span>'+b('还是要派活','oEntrySuggest','link','arrow-right')+'</div>')
 // AI-13: the model never overwrites a person the rules already filled in; it only offers the change.
 if(entryDraft.aiOwner&&entryDraft.aiOwner!==owner&&ownerPeople().some(x=>x.id===entryDraft.aiOwner))parts.push('<div class="entryRoute">'+ic('sparkles')+'<span>AI 觉得是交给'+h(u(entryDraft.aiOwner).name)+'。</span>'+b('改成'+u(entryDraft.aiOwner).name,'oEntryAiOwner','link','arrow-right')+'</div>')
 if(aiOn()&&typeof Assistant.parse==='function'&&body.trim().length>=6&&kind!=='chat')parts.push('<div class="entryRoute">'+ic('sparkles')+'<span>句子复杂，或者想让 AI 再判断一次？</span>'+b('AI 帮我拆','oAiParse','link','arrow-right')+'</div>')
 else if(myMode()==='mine'&&body.trim().length>=6&&kind==='work')parts.push('<div class="entryRoute">'+ic('sparkles')+'<span>句子复杂？可以让你的 AI 拆。</span>'+b('复制给 AI，再把回答贴回来','oMyParse','link','arrow-right')+'</div>')
 if(owner&&owner!=='self'){
  const rr=repeatReturns(s,owner,body)
  if(rr)parts.push(repeatLine(owner,rr))
 }
 if(owner&&owner!=='self'&&body.trim().length>=4){
  const list=hintsFor(body,project)
  // 这次要注意 (BOSS-14): related experience goes with the message unless it is marked not to leave the studio.
  for(const x of list)if(shareableHint(x)&&!entryDraft.dropped.has(x.id)&&!entryDraft.hints.some(c=>c.id===x.id))entryDraft.hints.push(x)
  if(list.length)parts.push(entryHintsBlock(list))
 }
 return parts.join('')
}
// The same person sent back twice for the same kind of thing: offer to put the lesson into this request (AI-20).
function repeatLine(owner,rr){
 return '<div class="entryRoute repeatHint">'+ic('history')+'<span>'+h(u(owner).name)+'最近 '+rr.count+' 次因为类似的问题被退回：「'+h(cut(rr.reason,46))+'」。这次在要求里写清楚？</span>'+b('写进要求','oRepeat:'+owner,'link','plus')+'</div>'
}
function entryHintsBlock(list){
 shownHints=list
 return '<div class="hintList"><b>这次要注意</b>'+list.map((x,i)=>{
  const on=entryDraft.hints.some(c=>c.id===x.id)
  return '<div class="hintRow"><span><strong>'+h(x.title)+'</strong>'+(x.why?'<small>'+h(x.why)+'</small>':'')+'</span>'+(!shareableHint(x)?'<span class="tag outline">不外发</span>':on?'<span class="copyDone">会附进消息</span>'+b('不附','oHintDrop:'+i,'link','x'):b('附进消息','txHint:'+i,'link','plus'))+'</div>'
 }).join('')+'</div>'
}
function refreshEntry(){
 const el=$('form');if(!el||el.dataset.form!=='oEntry')return
 const {body,project:pj,owner,due}=el.elements,parsed=Owner.infer(s,body.value,d)
 if(!entryDraft.locks.has('project'))pj.value=entryDraft.project||parsed.project||''
 if(!entryDraft.locks.has('owner'))owner.value=entryDraft.owner||parsed.owner
 if(!entryDraft.locks.has('due'))due.value=parsed.due
 for(const field of [pj,owner,due])if(field){el.studioFields?.update(field);el.studioFields?.entry(field)?.syncDate?.()}
 const hidePicks=!entryDraft.manualPicks&&!body.value&&!entryDraft.project&&!entryDraft.owner&&!entryDraft.jot
 $('entryPicks').hidden=hidePicks;if($('entryPickOpen'))$('entryPickOpen').hidden=!hidePicks
 $('entryDate').hidden=!owner.value
 const btn=el.querySelector('[type=submit]'),unbound=owner.value&&owner.value!=='self'&&!pj.value
 btn.textContent=!owner.value?'记下来':owner.value==='self'?'加入我的待办':'记下并生成派活消息'
 const echo=[parsed.summary,parsed.note].filter(Boolean).join('　')
 $('entryEcho').textContent=echo;$('entryEcho').hidden=!echo
 const issue=parsed.issue&&!entryDraft.locks.has('owner')?parsed.issue:''
 $('entryIssue').textContent=issue;$('entryIssue').hidden=!issue
 const key=[entryKind(body.value),parsed.unknown?.[0]||'',!!parsed.suggest,owner.value,pj.value,body.value.trim().length>=6,entryDraft.aiOwner,entryDraft.aiRoute,entryDraft.dropped.size,entryDraft.hints.length].join('|')+'|'+(owner.value&&owner.value!=='self'||entryKind(body.value)==='work'?body.value.trim():'')
 if(key!==entryDraft.extraKey){entryDraft.extraKey=key;$('entryExtra').innerHTML=entryExtras(body.value,parsed,owner.value,pj.value)}
 const note=unbound?'不挂项目，'+(due.value?'按上面的日期交回。':'默认明天交回，可以改日期。'):!owner.value?(pj.value?'会记进项目动态和随手记，不派给员工。':'会先收进随手记。选了交给谁就能派活。'):owner.value==='self'?(pj.value?'记在你名下，挂在这个项目上。':'记进你自己的待办，不挂项目。'):'记下后生成一段消息，由你发给'+u(owner.value).name+'。'
 $('entryHint').textContent=body.value||entryDraft.project||entryDraft.owner?note:'写出人名、项目和日期，会自动帮你填好。也可以只记一句话，或贴一段聊天记录。'
}
function ownerToast(msg,buttons=''){
 const el=$('toast')
 clearTimeout(notice.timer);el.innerHTML='<span>'+h(msg)+'</span>'+buttons;el.hidden=false
 notice.timer=setTimeout(()=>{el.hidden=true},7400)
}
// One wording for every message about a task: Dispatch.message (UX-4 found two).
function ownerCopy(id){
 const t=byId(s.tasks,id)
 directMessage('发给'+u(t.owner).name,taskMessage(t),'','task:'+id)
}
function ownerTask(id){
 const t=byId(s.tasks,id),can=!p(t.project).closed,lt=Owner.validLater(s,t)
 const related=D.forTask(s,id)
 if(related&&related.status!=='waiting')return workCard(related.id)
 const other=otherPerson(t)&&!t.finished&&t.state!=='待验收'
 const sent=other&&!related?'<div class="sentLine">'+ic(t.sent?'send':'clock-3')+'<span>'+h(needsResend(t)?'退回修改，还没告诉对方':t.sent||t.state==='待接单'?sentLabel(t,d):'进行中')+'</span>'+(needsResend(t)||!t.sent&&t.state==='待接单'?b(needsResend(t)?'复制修改要求':'发出去','oSend:task:'+id,'lineAction','send'):b('催一下','oNudge:task:'+id,'lineAction','bell'))+(t.sent?b('改回还没发','oUnsent:task:'+id,'link'):'')+'</div>':''
 const back=other?toolsBar(regularCopy(t),t.state==='待接单'&&!related?b('改一下话术','txEdit:'+id,'link','pencil'):'',!related?b('让员工填结果','txTask:'+id,'link','file-text'):''):''
 const controls=t.finished?b('重新打开','progress:'+id+':1','plain','rotate-ccw'):
 t.state==='待验收'?b('退回修改','oReturn:'+id,'plain')+b('验收通过','oAccept:'+id,'mainBtn','check'):
 b('更新进展','oUpdate:'+id,'plain')+(otherPerson(t)?b('记下交回','oResult:'+id,'mainBtn','clipboard-check'):b('记下决定','oDone:'+id,'mainBtn','pencil'))
 const contact=/联系|预约|约时间|确认.*时间|确认.*日期/.test(t.title)&&!t.parent&&!t.appt&&!t.finished&&t.state!=='待验收'
 const prev=t.logs.find(l=>l.action==='return'&&!l.undone)
 const review=t.state==='待验收'
 openBox(t.title,'<div class="chips">'+chip(mainStatus(t))+chip(p(t.project).name)+chip(u(t.owner).name)+'</div>'+sent+
 (t.proof?b('查看交付文件','oProof:'+id,'link','eye'):'')+
 (t.finished&&otherPerson(t)?toolsBar(b('给'+u(t.owner).name+'发一句结果','oFeedback:task~'+id,'link','send')):'')+
 (t.evidence?row(review?'交回的内容':'最终结果',t.evidence):row('当前进展',topSummary(t)))+
 (prev&&prev!==t.logs[0]?row('上次退回的原因',prev.body):'')+
 (t.description!==topSummary(t)?row('最初交代',t.description):'')+
 (t.due||t.appt?row('时间',[t.due?'截止 '+fmt(t.due):'',t.appt?'已约 '+fmt(t.appt):''].filter(Boolean).join(' · ')):'')+
 (review?checklistBlock(reviewHints(id,t.title+' '+t.description,t.project))+reviewAIBlock('task',id):'')+
 (can?back:'')+
 (can&&!t.finished?toolsBar(contact?b('已约好时间','book:'+id,'link','calendar-days'):'',lt?b('放回今天','oBack:'+id,'link','undo-2'):b('明天再看','oLater:'+id,'link','clock-3'),!review?b('改负责人或日期','oAssign:'+id,'link','pencil'):'',b('作废','oCancel:'+id,'link','archive')):'')+
 lastStep({task:id})+
 '<details><summary>查看经过 · '+t.logs.length+' 条</summary>'+t.logs.map(l=>row(fmt(l.on)+' · '+u(l.owner).name+' · '+l.state+(l.undone?'（已撤回）':''),l.body+(l.evidence&&l.evidence!==l.body?' / '+l.evidence:''))).join('')+'</details>'+toolsBar(b('打开项目','project:'+t.project,'link','arrow-right'),b('完整记录','oFullTask:'+id,'link','history')))
 if(can)viewActions(controls)
}
// Change owner or date without a reason (UX-12). A new owner gets the message right away.
function assignForm(id){
 const t=byId(s.tasks,id)
 openBox('改负责人或日期',row(p(t.project).name,t.title)+duo(select('交给谁','owner',listU(),t.owner),field('截止日（可留空）','due',t.due,'date',10,false))+area('补一句说明（选填）','note','',600,false),'oAssign:'+id,'保存')
}
function singleDecision(kind,id){
 const t=byId(s.tasks,id)
 const [title,prompt,button]={
 oReturn:['退回给'+u(t.owner).name,'哪里要改','记下修改要求'],
 oResult:['记下'+u(t.owner).name+'交回的内容','交了什么，或对应哪份文件','记下，等我验收'],
 oUpdate:['更新进展','有什么变化','保存进展'],
 oDone:['记下决定','这件事怎么定的','记录并办完']
 }[kind]
 openBox(title,row(p(t.project).name,t.title)+(kind==='oReturn'?row('当前交付',t.evidence):'')+
 area(prompt,'body','',kind==='oReturn'?900:1200,kind!=='oResult')+(kind==='oResult'?fileInput() +hint('填一句结果或直接选文件，任选一种即可。文件自动归到本项目。'):'')+(kind==='oUpdate'?tick('blocked','这件事卡住了，需要我跟进','yes',t.state==='受阻'):'')+
 (kind==='oReturn'?hint('原来交回的内容和修改意见都会留着。保存后会给你一段话，发给对方。'):''),
 kind+':'+id,button)
 $('form').elements.body.focus({preventScroll:true})
}
async function processDecision(type,id,body='',blocked=false,extra={}){
 if(saving)return
 const t=byId(s.tasks,id)
 // A change request must be sent again, so the old "sent" mark is cleared before the return is recorded.
 if(type==='o-return'&&t.sent)await save({type:'o-mark-sent',id,undo:true})
 const node=type==='o-approve'?actNode('oAccept:'+id)?.closest('.ownerItem'):null
 node?.classList.add('leaving')
 try{await save({type,id,body,blocked,...extra})}catch(e){node?.classList.remove('leaving');throw e}
 const first=s.changes[0],note=first.msg+(first.settled?'。'+first.settled:'')
 if(type==='o-approve'){justDone={text:'已验收「'+cut(t.title,24)+'」',key:first.id,settled:first.settled||'',fb:t.owner!=='self'?'task:'+id:''};draw()}
 if(type==='o-return'){await proposeFromReturn('task:'+id,body);notice(first.msg+'。退回理由放进了待确认，你点头后会记成经验')}
 if(type==='o-return')return directMessage('把修改要求发给'+u(t.owner).name,taskMessage(byId(s.tasks,id)),'','task:'+id)
 ownerNotice(note,'撤回',()=>undoKey(first.id),'oUndoKey:'+first.id)
}
function newSimpleProject(){
 const term=typeof deskUI==='function'&&deskUI()&&globalThis.deskPrefs?.project||'项目'
 openBox('新建'+term,field(term+'名称','name','','text',65)+formFold('补充客户要求（选填）',area('客户希望怎么做','brief','',1200,false),'notebook-pen'),'oProject','创建'+term)
 $('form').elements.name.focus({preventScroll:true})
}
function plainLesson(t){
 openBox(t.title,row('当时的版本',t.earlier||'见工作记录')+row('为什么退回',t.reason)+row('最后通过的内容',t.result)+hint('来自「'+p(t.project).name+'」的工作记录，未自动推广到其他项目。')+b('查看这件事','taskInfo:'+t.id,'link','history'))
}
function dayBrief(){
 const ledger=D.ledger(s),a=Owner.summary(ledger,d)
 const all=ledger.tasks.filter(t=>t.finished===d)
 const text=[fmt(d)+' · 工作简报',...[[a.focus,'需要处理'],[all,'今天完成'],[a.assigned,'今天交代、还没完成'],[a.next,'近期约定']].flatMap(([arr,label])=>['',label+' '+arr.length+' 件',...arr.map(t=>projectName(t.project)+' / '+taskWho(t)+' · '+t.title+(t.finished?' · '+cut(t.evidence,100):' · '+mainStatus(t)))])].join('\n')
 openBox('今日简报','<pre>'+h(briefText())+'</pre><details><summary>按事情列出的明细</summary><pre class="briefDetail">'+h(text)+'</pre></details>'+toolsBar(b('看其他日期','nav:4','link','calendar-days')),'','',true)
 viewActions(packBtn('today')+'<span class="spacer"></span>'+b('复制简报','oBriefCopy','mainBtn','copy'))
}
function ownerProjectPage(){
 const a=p(project),done=!!a.closed,all=D.ledger(s).tasks.filter(x=>x.project===a.id),pending=all.filter(x=>!x.finished),finished=all.filter(x=>x.finished)
 const mine=s.assets.filter(x=>x.project===a.id),linked=a.refs.map(id=>byId(s.assets,id)),jobs=s.jobs.filter(x=>x.project===a.id),notes=s.notes.filter(x=>x.project===a.id)
 const term=typeof deskUI==='function'&&deskUI()&&globalThis.deskPrefs?.project||'项目'
 const general=typeof deskUI==='function'&&deskUI()&&globalThis.deskPrefs?.library==='资料库'
 const top='<div class="crumb">'+b('全部'+term,'nav:1','link','arrow-left')+b(term+'设置','oProjectOptions:'+a.id,'subAction','settings-2')+'</div>'+
 '<div class="projectHero ownerDetail">'+businessPhoto(a)+'<div><div class="meta">'+h([done?'已交付':a.phase,a.type==='其他'?'':a.type,a.size?a.size+' ㎡':''].filter(Boolean).join(' · '))+'</div><h1>'+h(a.name)+'</h1>'+
 (a.brief||a.summary?'<p>'+h(cut(done?a.summary||a.brief:a.brief,130))+'</p>':'')+
 toolsBar(done?b('挑选本案资料','reuse:'+a.id,'mainBtn','layers'):b('交代工作','oEntry:'+a.id,'mainBtn','plus')+(general?b('让助手跟进','day:project:'+a.id,'plain','sparkles'):b('准备设计任务','oDesign:'+a.id,'plain','sparkles')),general?'':packBtn('project',a.id))+'</div></div>'
 const tabs=pills([done?'交付回顾':term+'进展',[general?'资料':'图纸与资料',mine.length+linked.length],'经验'],detailTab,'detailTab')
 const info=bar('关于这个'+term)+
  row('负责人',u(a.owner).name)+(a.next&&!done?row('下一步',a.next):'')+(a.style?row('设计风格',a.style):'')+(a.palette?row('材料与光线',a.palette):'')+
  (a.brief?row('项目要求',a.brief):'')+(a.closed?row('交付日期',a.closed):'')+(a.summary?row('交付回顾',a.summary):'')+
  (!done?b('补充'+term+'信息','editProject:'+a.id,'link','pencil'):'')
 const docs=bar('项目资料',b('添加资料','assetNew:'+a.id,'link','plus'))+assetGrid(mine)+
  (linked.length?bar('从旧项目选入的参考')+assetGrid(linked,a.id):'')+(done?'':toolsBar(b('从其他项目挑选','pick:'+a.id,'plain','layers'))+recommendations(a.id))
 const memo=notes.length?bar('项目动态')+notes.slice(0,8).map(n=>row(fmt(n.created)+' · '+n.source,n.body)).join('')+(notes.length>8?b('查看全部记录','oFullProject:'+a.id,'link','history'):''):''
 const keyjobs=jobs.length?bar('设计任务')+jobs.map(jobRow).join(''):''
 const flow=(pending.length?bar('正在做 · '+pending.length)+taskList([...pending].sort((a,b)=>Number(b.state==='待验收')-Number(a.state==='待验收'))):done?'':bar('正在做')+hint('还没有交代的事。写一句工作安排，就能在这里跟进。'))+
  (done?bar('交付资料')+assetGrid(mine.slice(0,4))+(mine.length>4?b('看全部资料','detailTab:1','link','arrow-right'):''):'')+keyjobs+memo+
  (finished.length?'<details '+(done?'open':'')+'><summary>已完成 '+finished.length+' 件</summary>'+taskList(finished)+'</details>':'')
 let body='<div class="split"><div>'+flow+'</div><div>'+info+'</div></div>'
 if(detailTab===1)body=docs
 if(detailTab===2)body=practiceShelf(a.id)
 return top+tabs+body
}
function projectOptions(id){
 const a=p(id)
 openBox(a.name,toolsBar(a.closed?b('重新开展','reopen:'+id,'plain'):b('编辑项目','editProject:'+id,'plain','pencil')+b('确认交付','oDeliver:'+id,'plain','check-check'))+
 b('完整项目记录','oFullProject:'+id,'hit','history')+b('查看全部设计资料','detailTab:1','hit','layers'))
}
function ownerDeliver(id){
 const a=p(id),open=activeTasks().filter(x=>x.project===id),list=D.ledger(s).tasks.filter(t=>t.project===id),done=list.filter(t=>t.finished),follow=list.filter(t=>!t.finished&&t.order)
 if(open.length)return openBox('还有 '+open.length+' 件工作没办完',hint('先确认下面的进展，再交付项目。')+taskList(open))
 const n=s.assets.filter(r=>r.project===id).length
 const text=done.length?done.slice().sort((a,b)=>b.finished.localeCompare(a.finished)).slice(0,3).map(t=>t.title+' · '+t.evidence).join('\n'):(a.brief||'项目交付已确认')
 openBox('确认交付「'+a.name+'」',hint('将保留 '+n+' 份资料和 '+done.length+' 件已完成的工作，可从已交付项目重新打开。')+(follow.length?hint('另有 '+follow.length+' 件独立分派工作仍在跟进，交付项目后仍可交回。'):'')+
 area('交付回顾（已整理，可以直接保存）','summary',cut(text,1580),1600),'deliver:'+id,'确认交付')
}
function practiceShelf(pid=''){
 const logs=Owner.lessons(s,pid),arr=skills().filter(f=>!f.paused&&(!pid||!f.project||f.project===pid)).map(f=>({f,v:f.versions.find(x=>x.status==='试用')})).filter(x=>x.v)
 return storedMethods(pid)+(logs.length?bar('上次为什么改')+logs.map(t=>b(t.title+' · '+cut(t.reason,39),'oLesson:'+t.id,'hit','history')).join(''):'')+
  bar('可参考的设计做法')+(arr.length?arr.map(({f,v})=>'<button class="teamMethod" data-act="oMethod:'+v.id+'"><span><small>'+h(f.project?p(f.project).name+' · 仅本案':'所内方法')+'</small><strong>'+h(v.title)+'</strong><span>'+h(v.trigger)+'</span></span>'+ic('chevron-right')+'</button>').join(''):hint('交付返工前后的改动会自动留在这里。'))+
  (pid?'':toolsBar(b('看已交付项目','oPastProjects','plain','folder-open')))
}
function ownerDesign(pid){
 const a=p(pid)
 openBox('准备设计任务',row('项目',a.name)+area('想让 AI 帮你解决什么','goal',a.next||'',1200)+
  '<details><summary>参考资料与设置</summary>'+select('产出类型','purpose',[['','按需求判断'],...purposes])+
  (models.length?select('使用的模型','targetModel',models.map(m=>[m.key,m.title])):'')+
  hint('使用本项目已选用、允许内部复用的资料和已验证的专业方法。')+b('手动选用方法和资料','jobNew:'+pid,'link','layers')+'</details>'+
  hint(models.length?'先核对模型会收到什么，再决定是否发送。':'还没连接模型。可以先整理好任务书，复制给自己常用的 AI。'),'oBrief:'+pid,models.length?'预览任务':'整理任务书')
}
function plainJob(id){
 const j=byId(s.jobs,id),closed=p(j.project).closed||j.status==='已采纳'
 const skill=j.packet.skill
 openBox(j.packet.purpose+' · '+j.status,row('项目',p(j.project).name)+row('设计问题',j.packet.goal)+
 (skill?row('本次使用',skill.title+' · v'+skill.n)+(skill.calculation?row(skill.calculation.status,skill.calculation.line):''):'')+
 (j.answer?row('最新结果',j.answer):skill?'<details><summary>查看完整任务书</summary><pre>'+h(instructions(j.packet))+'</pre></details>':'<pre>'+h(instructions(j.packet))+'</pre>')+
 (!closed&&skill?toolsBar(!j.runs?.length?b('本地检查并留档','slLocal:'+id,'mainBtn','clipboard-check'):'',...models.filter(m=>skill.mode!=='auto'||skill.model===m.key).map(m=>b('预览发送给 '+m.title,'model:'+id+':'+m.id,'plain','sparkles')))+hint('任务书已保存。本地检查不会调用模型。'):'')+
 toolsBar(b('复制任务书','copyJob:'+id,'plain','copy'),!closed?b('填入 AI 回复','paste:'+id,'plain','notebook-pen'):'',j.answer&&!closed?b('采用或修改','adopt:'+id,'mainBtn','check'):'')+
 b('查看资料、版本和历次结果','oFullJob:'+id,'link','history'),'','',true)
}
// ---- 今日简报 at the top of the home page (AI-21, BOSS-4) ----
// The rule version is ready the moment the page opens. With the platform AI it adds one「先办这一件」with a reason,
// fetched once a day without a consent prompt (if consent is still missing, a button asks for it). Collapsed state,
// the AI line and the reminder choice are kept on this device only.
const briefKey=()=>'studio.brief.'+(space||'demo')
function briefPrefs(){try{const v=JSON.parse(localStorage.getItem(briefKey())||'{}');return v&&typeof v==='object'?v:{}}catch{return {}}}
function briefSet(v){try{localStorage.setItem(briefKey(),JSON.stringify({...briefPrefs(),...v}))}catch{}}
let briefBusy=false
function briefFetch(force=false){
 if(briefBusy||showcase||!aiOn()||typeof Assistant.brief!=='function')return Promise.resolve()
 const p=briefPrefs()
 if(!force&&(p.aiDay===d||p.aiTried===d))return Promise.resolve()
 briefBusy=true;briefSet({aiTried:d})
 return Assistant.brief({quiet:!force}).then(r=>{
  briefSet({aiDay:d,ai:{first:r.first||'',title:r.title||'',reason:r.reason||'',next:(r.next||[]).slice(0,3),by:r.by||'内置 AI',at:new Date().toISOString()},aiConsent:''})
  if(view===0&&!project)draw()
 },e=>{if(e?.code==='consent')briefSet({aiConsent:d});if(force)throw e}).finally(()=>{briefBusy=false})
}
// The AI line is shown only while the thing it points at is still waiting today.
// With no usable model (deleted, or the page is not connected) a cached AI line is not shown: back to the rule brief.
// The written note for today (state.aiNotes, from any AI way) comes first; the built-in AI's cached line second.
function briefAI(rule){
 const mode=myMode()
 if(mode==='off')return null
 const items=[...D.home(s,d).items,...rule.groups.flatMap(g=>g.items)],open=new Set(items.map(i=>i.ref))
 const titleOf=ref=>items.find(i=>i.ref===ref)?.title||''
 const n=typeof MyAI!=='undefined'&&typeof MyAI.note==='function'?MyAI.note('brief',d):null
 if(n?.first&&open.has(n.first))return {first:n.first,title:titleOf(n.first),reason:n.text||'',next:(Array.isArray(n.next)?n.next:[]).filter(x=>open.has(x?.ref)).map(x=>({...x,title:titleOf(x.ref)})).slice(0,3),by:n.by||'AI',at:n.at||''}
 // A brief written without a 先办 is shown as text; one whose 先办 is done already is not shown.
 if(n?.text&&!n.first)return {first:'',title:'',reason:n.text,next:[],by:n.by||'AI',at:n.at||''}
 if(!aiOn())return null
 const p=briefPrefs(),ai=p.aiDay===d?p.ai:null
 if(!ai?.first)return null
 return open.has(ai.first)?ai:null
}
const briefBy=ai=>typeof MyAI!=='undefined'&&typeof MyAI.byline==='function'?MyAI.byline({by:ai.by||'AI',at:ai.at}):(ai.by||'AI')+' 起草'
const refAct=ref=>sourceAct(s,ref)||''
function briefText(){
 const r=briefRules(s,d),ai=briefAI(r)
 return r.text+(ai?'\n\n'+briefBy(ai)+'的建议：'+(ai.first?'先办「'+ai.title+'」。':'')+ai.reason:'')
}
function briefPanel(){
 const r=briefRules(s,d)
 if(r.empty)return ''
 const p=briefPrefs(),ai=briefAI(r)
 briefFetch()
 const first=r.first?'<button type="button" class="briefFirst" data-act="'+h(r.first.act)+'"><small>先办这一件</small><b>'+h(r.first.title)+'</b><span>'+h(r.first.why)+'</span></button>':''
 const aiLine=ai?'<div class="aiDraftBox briefAI"><span class="aiDraft">'+h(briefBy(ai))+'</span><p>'+(ai.first?'<b>先办「'+h(ai.title)+'」</b>'+(ai.reason?'：':''):'')+h(ai.reason||'')+'</p>'+(ai.next?.length?'<p class="hint">接着：'+h(ai.next.map(x=>x.title+(x.reason?'（'+x.reason+'）':'')).join('；'))+'</p>':'')+'<div class="aiFoot">'+(ai.first&&refAct(ai.first)?b('打开这件事',refAct(ai.first),'link','arrow-right'):'')+(typeof MemoryUI!=='undefined'&&ai.reason?b('记住这一点','oMemNote:brief','link','notebook-pen'):'')+'</div></div>'+
   // The home page changed since this brief was written: the update waits in 待处理, with the same two ways.
   (myMode()==='mine'&&typeof MyAI.pathsHTML==='function'&&typeof MyAI._jobs==='function'&&MyAI._jobs().some(j=>j&&j.id==='brief:'+d)?MyAI.pathsHTML('brief',d):'')
  :aiOn()&&p.aiConsent===d?'<div class="entryRoute">'+ic('sparkles')+'<span>让 AI 帮你排一排先办哪件</span>'+b('排一下','oBriefAI','link','arrow-right')+'</div>'
  :myMode()==='mine'&&typeof MyAI.pathsHTML==='function'?MyAI.pathsHTML('brief',d):''
 const groups=r.groups.map(g=>'<div class="briefGroup"><b>'+h(g.label)+' · '+g.items.length+'</b>'+g.items.slice(0,3).map(i=>'<button type="button" class="briefRow" data-act="'+h(i.act)+'"><span>'+h(i.title)+'</span><small>'+h(i.sub)+'</small></button>').join('')+(g.items.length>3?'<small class="briefMore">还有 '+(g.items.length-3)+(g.key==='quiet'?' 个':' 件')+'</small>':'')+'</div>').join('')
 return '<details class="dayBrief" data-key="dayBrief"'+(p.opened===d&&p.closed!==d?' open':'')+'><summary>'+ic('file-text')+'<span><b>今日简报</b><small>'+h(r.short)+'</small></span>'+ic('chevron-down')+'</summary><div class="briefBody">'+first+aiLine+(groups?'<div class="briefGroups">'+groups+'</div>':'')+
 '<div class="briefActions">'+b('复制','oBriefCopyText','subAction','copy')+b('复制到聊天工具','oBriefShare','subAction','send')+remindButton()+b('完整简报','oBriefView','subAction','chevron-right')+'</div></div></details>'
}
document.addEventListener('toggle',e=>{if(e.target?.classList?.contains('dayBrief'))briefSet({closed:e.target.open?'':d,opened:e.target.open?d:''})},true)
// 每天早上提醒: a local notification while the workbench is open in the browser. Asked once; a no is never asked again.
const remindKey='studio.remind.v1'
function remindPrefs(){try{return JSON.parse(localStorage.getItem(remindKey)||'{}')||{}}catch{return {}}}
function remindSet(v){try{localStorage.setItem(remindKey,JSON.stringify({...remindPrefs(),...v}))}catch{}}
const canNotify=()=>!showcase&&typeof Notification!=='undefined'
function remindButton(){
 if(!canNotify())return ''
 const p=remindPrefs()
 if(p.declined||Notification.permission==='denied')return ''
 if(p.on&&Notification.permission==='granted')return b('每天 '+p.hour+' 点提醒 · 关掉','oRemindOff','subAction','bell')
 return b('每天早上提醒我','oRemind','subAction','bell')
}
function remindTick(){
 if(!s||!canNotify())return
 const p=remindPrefs(),now=new Date()
 if(!p.on||Notification.permission!=='granted'||p.shown===d||now.getHours()<(p.hour||9))return
 remindSet({shown:d})
 try{
  const n=new Notification('今日简报',{body:briefRules(s,d).short,tag:'studio-brief'})
  n.onclick=()=>{try{window.focus()}catch{};if(view!==0||project)goto(0);n.close()}
 }catch{}
}
setInterval(remindTick,60000)
function remindForm(){
 openBox('每天早上提醒我',hint('工作台在浏览器里开着时（页面没关就行，可以在后台），每天到点会弹一条系统通知，告诉你今天有几件事等你。')+
  hint('浏览器会问你是否允许。不允许也没关系，以后不会再问。手机上更稳的办法是把简报「复制到聊天工具」给自己或文件传输助手。')+
  select('几点提醒','hour',[['8','早上 8 点'],['9','早上 9 点'],['10','上午 10 点']],String(remindPrefs().hour||9)),'oRemind','好，问一下浏览器')
}
// ---- One sentence, several things: confirm piece by piece (SPEC 3.7) ----
const splitReady=p=>!!p.owner&&!p.issue&&!p.unsure&&(p.owner==='self'||!!ownerPeople().find(x=>x.id===p.owner))
function splitPreview(p){
 const who=p.owner==='self'?'':ownerPeople().find(x=>x.id===p.owner)?.name||''
 const due=p.due?'，'+Owner.echo(p.due,d).replace(/（.+）/,'')+'交':p.owner&&p.owner!=='self'&&!p.project?'，默认明天交':''
 return (p.owner==='self'?'加入我的待办':who?'给'+who+'派活':'还没定交给谁')+(p.project?'（'+projectName(p.project)+'）':'')+'：'+cut(p.title||p.text,30)+due
}
function splitOpen(pieces,by=''){
 // The sentence moves into the split list: its 交代工作 draft is done with (no 「上次没写完」 offer next time).
 {const f=$('form');if(f&&/^oEntry/.test(f.dataset.form||'')&&typeof draftClear==='function')draftClear(draftId(f))}
 splitDraft={pieces:pieces.map(p=>({...p})),by,done:{},skip:{},editing:null}
 splitView()
}
function splitView(){
 const x=splitDraft;if(!x)return
 const ready=x.pieces.filter((p,i)=>!x.done[i]&&!x.skip[i]&&splitReady(p)).length
 openBox('拆成 '+x.pieces.length+' 件事',(x.by==='ai'?'<div class="aiDraftBox"><span class="aiDraft">'+h(Assistant.DRAFT)+'</span>由 AI 拆开。每一条看一眼，确认后才记下。</div>':hint('按人名拆开了。每一条看一眼，确认后才记下；派给员工的，记下后点「发出去」。'))+
  '<div class="splitList">'+x.pieces.map((p,i)=>{
   const done=x.done[i],skip=x.skip[i]
   return '<article class="inboxItem splitItem" data-key="sp'+i+'" data-status="'+(done?'done':skip?'ignored':'new')+'"><div class="inboxWhat">'+h(splitPreview(p))+'</div><blockquote class="inboxQuote">'+h(p.text)+'</blockquote>'+
   (p.issue||p.unsure?'<p class="entryIssue">'+h(p.issue||p.unsure)+'</p>':'')+
   '<div class="inboxActions">'+(done?'<span class="copyDone">已记下</span>'+(done.send?b(done.sent?'再发一次':'发出去','oSplitSend:'+i,'lineAction','send'):''):
    skip?'<span class="copyDone">跳过了</span>'+b('放回','oSplitBack:'+i,'link','undo-2'):
    b('跳过','oSplitSkip:'+i,'ghostBtn')+b('改一下','oSplitEdit:'+i,splitReady(p)?'plain':'mainBtn','pencil')+(splitReady(p)?b('确认','oSplitOk:'+i,'mainBtn','check'):''))+'</div></article>'
  }).join('')+'</div>','','',true)
 viewActions(ready>1?'<span class="spacer"></span>'+b('没问题的全部确认 · '+ready,'oSplitAll','mainBtn','check-check'):'')
}
// Saves one piece the way the single entry does: an employee without a project gets a dispatch, the rest a task.
async function splitSave(i){
 const p=splitDraft.pieces[i]
 ensure(splitReady(p),'这一条还缺信息，点「改一下」')
 const hints=p.owner!=='self'?hintsFor(p.text,p.project).filter(shareableHint):[]
 if(p.owner!=='self'&&!p.project){
  await save({type:'d-send',kind:'task',owner:p.owner,project:'',title:cut(p.title||p.text,68),body:withHints(p.text,hints),said:p.text,due:p.due||shift(d,1)})
  splitDraft.done[i]={kind:'work',id:D.state(s).work[0].id,send:true,hints}
 }else{
  await save({type:'o-entry',project:p.project||'',owner:p.owner,body:p.text,due:p.due||'',...(p.title?{title:cut(p.title,68)}:{})})
  splitDraft.done[i]={kind:'task',id:s.changes[0].task,send:p.owner!=='self',hints}
 }
 await citeHints(hints)
}
async function splitSend(i){
 const done=splitDraft.done[i];if(!done)return
 if(done.kind==='work')await sendOut('work',done.id)
 else{
  const t=byId(s.tasks,done.id)
  if(await handOver(withHints(taskMessage(t),done.hints),actNode('oSplitSend:'+i),'已复制，请粘贴发送给'+u(t.owner).name+'。'))await markSent('task',done.id,true)
  else return offerManual('oSentManual:task:'+done.id,'复制好、发出去以后，点这里记一下')
 }
 done.sent=true
 splitView()
}
// ---- 问一句 without a model: what the records say, every row openable ----
function localAsk(text,into,why=''){
 const list=localAnswer(s,text,d)
 into.innerHTML='<div class="askLocal">'+(why?'<p class="hint">'+h(why)+'</p>':'')+'<p><b>'+(list.length?'按记录找到 '+list.length+' 条相关的':'记录里没找到相关的')+'</b></p>'+(list.length?sourceList(s,list):'')+
  '<p class="hint">'+h((typeof Assistant!=='undefined'?Assistant.hint('ask'):'接上 AI 后可以直接问，它会翻记录回答')+'。现在先把相关的记录列出来，点开就能看。')+'</p></div>'
 hydrate(into)
}
// ---- After 验收: a short result note for the employee, written in the boss's name (BOSS-14) ----
const fbParts=fb=>{const v=String(fb||'').replace('~',':');return [v.slice(0,v.indexOf(':')),v.slice(v.indexOf(':')+1)]}
function feedbackWho(fb){
 const [k,id]=fbParts(fb)
 const owner=k==='work'?D.state(s).work.find(x=>x.id===id)?.owner:s.tasks.find(t=>t.id===id)?.owner
 return owner&&owner!=='self'?cardOwner(owner):'对方'
}
function resultNote(fb){
 const [k,id]=fbParts(fb)
 const x=k==='work'?D.state(s).work.find(v=>v.id===id):null,t=k==='task'?s.tasks.find(v=>v.id===id):null
 ensure(x||t,'这件事已经不在了')
 const name=cardOwner(x?.owner||t.owner),title=x?.title||t.title
 const backs=t?t.logs.filter(l=>l.action==='return'&&!l.undone).map(l=>l.body):(x.history||[]).map(y=>y.correct).filter(Boolean)
 const ok=x?x.status==='done':!!t.finished
 if(!ok)return name+'，「'+title+'」我看过了，还要改一下：'+(backs.at(-1)||'具体见我刚发的消息')+'。改好直接回我。'
 return name+'，「'+title+'」我看过了，通过。'+(backs.length?'上次说的「'+cut(backs[0],30)+'」这次改到位了。':'')+'辛苦了。'
}
// Return reasons and edits to an AI draft become candidates in 待确认 (source: rule). Nothing goes straight in.
async function proposeFromReturn(ref,body,alt=''){
 const items=P.proposals(s,d).filter(x=>x.source?.ref===ref)
 const ai=typeof Assistant!=='undefined'&&typeof Assistant.takeReturn==='function'?Assistant.takeReturn():null
 const said=String(body||'').trim()
 if(ai&&(ai.ref===ref||alt&&ai.ref===alt)&&said&&ai.text.trim()!==said&&alike(ai.text,said)<0.9)items.push({source:{kind:'rule',name:'你改了 AI 草稿',ref},kind:'memory',payload:{text:'写退回说明时照这样写：'+cut(said,180),tags:['退回']},quote:cut('AI 草稿：'+ai.text,95)+' → 你改成：'+cut(said,95),confidence:0.5,key:'edit:'+ref+':'+cut(said,40)})
 if(!items.length)return
 try{await save({type:'inbox-add',items:items.slice(0,5)})}catch{}
}
// AI split of the one-line entry. Several pieces → the same piece-by-piece list as the rules. One piece → it only
// fills fields that are still empty; a person the rules already chose is never replaced, only offered (AI-13).
async function aiParseEntry(){
 const said=entryText()
 return useParse(said,await Assistant.parse(said,{ruleFirst:false}))
}
// The same for an answer pasted back from the owner's own AI (MyAI.parse).
function useParse(said,r){
 const f=$('form');if(!f||f.dataset.form!=='oEntry'||!r||f.elements.body.value!==said)return
 if(Array.isArray(r.items)&&r.items.length>=2)return splitOpen(r.items.map(i=>({text:i.body||i.title,owner:i.owner,project:i.project||'',due:i.due||'',title:i.title||'',unsure:i.unsure||(i.owner?'':'没认出交给谁')})),'ai')
 const el=f.elements,has=(sel,v)=>v!=null&&v!==''&&[...sel.options].some(o=>o.value===v)
 entryDraft.aiRoute=['ask','chat'].includes(r.route)?r.route:''
 if(has(el.owner,r.owner)){if(!el.owner.value){entryDraft.owner=r.owner;el.owner.value=r.owner;entryDraft.locks.add('owner')}else if(el.owner.value!==r.owner)entryDraft.aiOwner=r.owner}
 if(has(el.project,r.project)&&!el.project.value){entryDraft.project=r.project;el.project.value=r.project;entryDraft.locks.add('project')}
 if(/^\d{4}-\d{2}-\d{2}$/.test(r.due||'')&&el.due&&!el.due.value){el.due.value=r.due;entryDraft.locks.add('due')}
 entryDraft.extraKey=''
 refreshEntry()
 notice((r.rule?'规则已经认出来了':(r.by?r.by+' 起草，':'')+'记下前请看一眼')+(r.notice?'。'+r.notice:'')+(r.note?'。'+r.note:''))
}
// Experience the owner attached to the message counts as used once (sk-use, how:'cite'). Never blocks the save.
async function citeHints(list){
 const refs=[...new Set((list||[]).map(x=>x?.id).filter(r=>/^(?:skill|lesson):/.test(r||'')))].slice(0,10)
 if(refs.length)try{await save({type:'sk-use',refs,how:'cite'})}catch{}
}
const entryText=()=>$('form')?.dataset.form==='oEntry'?$('form').elements.body.value:''
async function managerAction(kind,a,z){
 if(kind.startsWith('oIn'))return InboxUI.act(kind,a)
 if(/^oMem(?:|Add|Edit|W|Del)$/.test(kind))return MemoryUI.act(kind,a,z)
 switch(kind){
  case 'oCalc':return plainCalculator(a)
  case 'oFullAsset':return assetFromSimple(a)
  case 'oMore':expandedInbox=!expandedInbox;draw();return
  case 'oSpace':return ownerSpace()
  case 'oSettings':return ownerSettings()
  case 'oEntry':return captureOne(a||'',z||'')
  case 'oJot':return captureOne('','',a)
  case 'oTidy':await save({type:'o-tidy',id:a});return ownerList('jots')
  case 'oTodo':await save({type:'o-tidy',id:a});return ownerNotice(s.changes[0].msg,'撤回',()=>save({type:'o-tidy',id:a}),'oTidyBack:'+a)
  case 'oTidyBack':return save({type:'o-tidy',id:a})
  case 'oList':return ownerList(a)
  case 'oLater':await save({type:'o-later',id:a});return ownerToast('明天再看，截止日不变',b('撤回','oBack:'+a))
  case 'oBack':return save({type:'o-later',id:a,reset:true})
  case 'oProof':return proofViewer(a)
  case 'oAccept':return processDecision('o-approve',a)
  case 'oReturn':case 'oResult':case 'oDone':case 'oUpdate':return singleDecision(kind,a)
  case 'oUndo':return save({type:'o-undo',id:a,key:z})
  case 'oUndoKey':return undoKey(a)
  case 'oDoneHide':justDone=null;return draw()
  case 'oCopy':case 'oCopyTask':return ownerCopy(a)
  case 'oSend':return sendOut(a,z)
  case 'oSentManual':return markSent(a,z)
  case 'oNudged':return save({type:a==='work'?'d-nudge':'o-nudge',id:z,time:clockNow()})
  case 'oNudge':return nudgeOut(a,z)
  case 'oUnsent':return save({type:a==='work'?'d-mark-sent':'o-mark-sent',id:z,undo:true})
  case 'oCancel':{
   const t=byId(s.tasks,a)
   await save({type:'o-cancel',id:a})
   const key=s.changes[0].id
   return ownerNotice('已作废「'+cut(t.title,16)+'」，可以在「已作废」里恢复','撤回',()=>undoKey(key),'oUndoKey:'+key)
  }
  case 'oRestore':{
   const t=Owner.voided(s).find(x=>x.id===a);ensure(t,'这件事已经恢复过了')
   if(t.owner!=='self'&&teamMember(t.owner)?.left)return openBox('恢复「'+t.title+'」',hint('原负责人已离岗，选一位新的负责人。')+select('交给谁','owner',listU(),'self'),'oRestore:'+a,'恢复')
   return save({type:'o-restore',id:a})
  }
  case 'oAssign':return assignForm(a)
  case 'oScope':await save({type:'asset-scope',id:a,rights:z});return assetInfo(a)
  case 'oMates':return matesForm()
  case 'oEntryPicks':if(entryDraft){entryDraft.manualPicks=true;refreshEntry()}return
  case 'oOrgEdit':{const m=u(a);return openBox(m.name+' · 组和上级',orgForm(a),'oOrgSave:'+a,'保存')}
  case 'oAliasEdit':return aliasForm(a)
  case 'oAliasDel':await save({type:'alias',id:a,remove:[decodeURIComponent(z||'')]});return aliasForm(a)
  case 'oPack':{
   const text=ContextPack.build(s,d,{scope:a,id:z||undefined})
   ensure(text,'暂时没有可以整理的内容')
   return handOver(String(text),actNode('oPack:'+a+':'+(z||'')),'已复制，可以贴给任何 AI 聊天。')
  }
  case 'oAiReview':return Assistant.review(a)
  case 'oAiParse':return aiParseEntry()
  case 'oMyParse':{const said=entryText();ensure(said.trim(),'先写下要交代的事');return MyAI.parse(said,r=>useParse(said,r))}
  case 'oMyAsk':{const said=entryText();ensure(said.trim(),'先写下要问的事');return MyAI.ask(said)}
  case 'oRunLocal':{
   const text=entryText().trim(),pid=$('form')?.elements?.project?.value||entryDraft.project||''
   if(text&&typeof AgentUI!=='undefined'&&AgentUI.seat()){closeDialog();AgentUI.open(text,pid)}
   return
  }
  case 'oAsk':{
   // The answer shows under the box; it is a draft and changes nothing. Without the AI, the records answer.
   let into=$('entryAnswer')
   if(!into&&$('entryExtra')){into=document.createElement('div');into.id='entryAnswer';into.setAttribute('data-keep','entry-answer');$('entryExtra').after(into)}
   const text=entryText();ensure(text.trim(),'先写下要问的事')
   if(!into)return
   if(myMode()==='mine'){localAsk(text,into);into.insertAdjacentHTML('beforeend','<div class="entryRoute">'+ic('sparkles')+'<span>想让你的 AI 翻着记录回答？</span>'+b('复制给 AI，再把回答贴回来','oMyAsk','link','arrow-right')+'</div>');return}
   if(!aiOn()||typeof Assistant.ask!=='function')return localAsk(text,into)
   try{await Assistant.ask(text,{into});hydrate(into)}catch(e){localAsk(text,into,'AI 这次没回答上来（'+e.message+'）。先按记录列出相关的：')}
   return
  }
  case 'oChat':{
   // The pasted chat moves into the import wizard: the 交代工作 draft is done with, and its 「上次没写完 / 恢复」 offer goes away.
   const text=entryText(),f=$('form')
   if(text&&f&&typeof draftClear==='function')draftClear(draftId(f))
   return ChatImport.open(text)
  }
  case 'oInbox':return InboxUI.open()
  case 'oEntrySuggest':{
   const el=$('form').elements,sg=Owner.infer(s,el.body.value,d).suggest
   if(sg){el.owner.value=sg.owner||'';el.due.value=sg.due||'';entryDraft.locks.add('owner');entryDraft.locks.add('due');refreshEntry()}
   return
  }
  case 'oAddMate':{
   const body=entryText(),pj=$('form')?.elements.project?.value||entryDraft?.project||'',jot=entryDraft?.jot||''
   await save({type:'staff',name:a,role:'未设岗位'})
   return captureOne(pj,s.people.at(-1).id,jot,body)
  }
  case 'oAlias':{
   const who=$('entryAliasWho')?.value,body=entryText(),pj=$('form')?.elements.project?.value||'',jot=entryDraft?.jot||''
   ensure(who,'先选一下是哪位同事')
   await save({type:'alias',id:who,add:[a]})
   return captureOne(pj,who,jot,body)
  }
  case 'oBriefView':return dayBrief()
  case 'oBriefCopy':return copyText($('form').querySelector('pre').textContent)
  case 'oBriefCopyText':return copyText(briefText(),actNode('oBriefCopyText'))
  case 'oBriefShare':{
   const sent=await handOver(briefText(),actNode('oBriefShare'),'已复制。打开聊天工具，发给「文件传输助手」或你自己，手机上就能看到。')
   if(sent&&!(typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches))notice('已复制。打开聊天工具，发给「文件传输助手」或你自己，手机上就能看到。')
   return
  }
  case 'oBriefAI':await briefFetch(true);return draw()
  case 'oRemind':return remindForm()
  case 'oRemindOff':remindSet({on:false});notice('已关掉每天的提醒');return draw()
  case 'oSplit':{const pieces=splitEntry(s,entryText(),d);ensure(pieces.length>=2,'这句话拆不开，按一件事记就行');return splitOpen(pieces)}
  case 'oSplitView':return splitView()
  case 'oSplitOk':await splitSave(+a);return splitView()
  case 'oSplitAll':{for(const [i,p] of splitDraft.pieces.entries())if(!splitDraft.done[i]&&!splitDraft.skip[i]&&splitReady(p))await splitSave(i);return splitView()}
  case 'oSplitSkip':splitDraft.skip[+a]=true;return splitView()
  case 'oSplitBack':delete splitDraft.skip[+a];return splitView()
  case 'oSplitSend':return splitSend(+a)
  case 'oSplitEdit':{const p=splitDraft.pieces[+a];splitDraft.editing=+a;return captureOne(p.project||'',p.owner||'','',p.text)}
  case 'oFeedback':return directMessage('发给'+feedbackWho(a),resultNote(a),'','')
  case 'oHintDrop':{const x=shownHints[+a];if(x){entryDraft.dropped.add(x.id);entryDraft.hints=entryDraft.hints.filter(c=>c.id!==x.id);entryDraft.extraKey='';refreshEntry()}return}
  case 'oEntryAiOwner':{const el=$('form')?.elements;if(el?.owner&&entryDraft.aiOwner){el.owner.value=entryDraft.aiOwner;entryDraft.owner=entryDraft.aiOwner;entryDraft.locks.add('owner');entryDraft.aiOwner='';refreshEntry()}return}
  case 'oRepeat':{
   const rr=repeatReturns(s,a),el=$('form')?.elements.body
   if(rr&&el&&!el.value.includes(rr.reason)){el.value=el.value.replace(/\s+$/,'')+'\n上次的教训：'+cut(rr.reason,120);el.dispatchEvent(new Event('input',{bubbles:true}))}
   return
  }
  case 'oMemNote':{const ai=briefAI(briefRules(s,d));return MemoryUI.remember(a==='brief'&&ai?.reason?'先办哪件时：'+ai.reason:'')}
  case 'oProjectOptions':return projectOptions(a)
  case 'oDeliver':return ownerDeliver(a)
  case 'oDesign':return ownerDesign(a)
  case 'oLesson':return plainLesson(byId(Owner.lessons(s),a))
  case 'oMethod':return slDetail(a)
  case 'oMethods':return openBox('经验',practiceShelf(),'','',true)
  case 'oPeople':return crewOpen('')
  case 'oPastProjects':pTab=2;return goto(1)
  case 'oFullProject':return goto(6,a)
  case 'oLegacy':return goto(7)
  case 'oFullPerson':return personInfo(a)
  case 'oFullTask':return taskInfo(a)
  case 'oFullJob':return jobInfo(a)
  default:throw Error('请刷新后再试')
 }
}
function aliasForm(id){
 const m=u(id),own=Array.isArray(m.aliases)?m.aliases:[],auto=Owner.callNames(m).derived.slice(0,6)
 const chips=own.length?'<div class="aliasChips" role="list" aria-label="已记下的称呼">'+own.map(n=>'<span class="aliasChip" role="listitem"><span>'+h(n)+'</span>'+b('去掉','oAliasDel:'+id+':'+encodeURIComponent(n),'','x','aria-label="去掉称呼 '+h(n)+'"')+'</span>').join('')+'</div>':''
 openBox('平时怎么叫'+m.name,hint('写下大家平时叫他的说法，比如「小蓝」「雀哥」。一句话交代工作和整理聊天时就能认出来。')+chips+
  field(own.length?'再加称呼（多个用逗号或顿号隔开）':'新的称呼（多个用逗号或顿号隔开）','aliases','','text',120,!own.length)+
  (auto.length?hint('不用单独记也会自动认出：'+auto.join('、')+'。'):''),'oAliasSave:'+id,'记下')
}
// Paste a list of names, no file format needed (BOSS-15, UX-17).
function matesForm(){
 openBox('加同事',area('同事的名字','names','',3000)+hint('一行一个，或者用逗号、顿号隔开。可以带岗位，比如「青松鼠 主案」。从聊天群成员列表里复制过来也行。')+'<p id="matesCount" class="hint" role="status"></p>','oMates','添加')
 $('form').elements.names.placeholder='青松鼠 主案\n蓝雀、灰鲸、橙鹿'
 $('form').elements.names.focus({preventScroll:true})
}
function matesPlan(text){
 const all=splitNames(text),taken=new Set(s.people.filter(x=>!x.left).map(x=>x.name))
 return {fresh:all.filter(x=>!taken.has(x.name)),known:all.filter(x=>taken.has(x.name))}
}
document.addEventListener('input',e=>{
 if(e.target.name==='names'&&$('form')?.dataset.form==='oMates'&&$('matesCount')){
  const m=matesPlan(e.target.value)
  $('matesCount').textContent=m.fresh.length||m.known.length?'会添加 '+m.fresh.length+' 位：'+m.fresh.slice(0,8).map(x=>x.name).join('、')+(m.fresh.length>8?'…':'')+(m.known.length?'。'+m.known.length+' 位已经在名单里':''):''
 }
})
// Text the entry produced plus the experience the boss chose to attach.
// 这次要注意 lines that are not in the text yet; experience marked not to leave the studio never goes out.
const withHints=(text,list)=>{const fresh=(list||[]).filter(x=>shareableHint(x)&&!(Array.isArray(x.checklist)&&x.checklist.length?x.checklist.slice(0,2):[x.title]).every(c=>String(text).includes(c)));const c=careLines(fresh);return c?String(text).replace(/\s+$/,'')+'\n\n'+c:text}
async function managerSubmit(key,a,v){
 switch(key){
  case 'oAsset':return submitSimpleAsset(v)
  case 'oProject':return save({...v,type:'o-project'},ev=>{view=1;project=ev.project;detailTab=0;pTab=0;window.scrollTo(0,0)})
  case 'oInSave':return InboxUI.submit(a,$('form'))
  case 'oMemSave':return MemoryUI.submit(a,v)
  case 'oRemind':{
   const hour=[8,9,10].includes(Number(v.hour))?Number(v.hour):9
   closeDialog()
   let res='default'
   try{res=await Notification.requestPermission()}catch{}
   if(res==='granted'){remindSet({on:true,hour,declined:false});notice('好，工作台开着时每天 '+hour+' 点会提醒你')}
   else{remindSet({on:false,declined:true});notice('浏览器没有允许，以后不再问。可以每天把简报复制到聊天工具')}
   return draw()
  }
  case 'oMates':{
   const m=matesPlan(v.names)
   ensure(m.fresh.length,m.known.length?'这些同事都已经在名单里了':'写下至少一个名字')
   let added=0
   for(const x of m.fresh){await save({type:'staff',name:x.name,role:x.role||'未设岗位'});added++}
   crewId=s.people.at(-1)?.id||crewId
   if(view===3)draw()
   return ownerNotice('已添加 '+added+' 位同事'+(m.known.length?'，'+m.known.length+' 位已经在名单里':''),'去派活',()=>captureOne(),'oEntry')
  }
  case 'oAssign':{
   const t=byId(s.tasks,a),before=t.owner
   await save({type:'o-assign',id:a,owner:v.owner,due:v.due||'',note:v.note||''})
   const now=byId(s.tasks,a),key=s.changes[0].id
   if(now.owner!==before&&now.owner!=='self')return directMessage('发给'+u(now.owner).name,taskMessage(now),'','task:'+a)
   return ownerNotice(s.changes[0].msg,'撤回',()=>undoKey(key),'oUndoKey:'+key)
  }
  case 'oRestore':return save({type:'o-restore',id:a,owner:v.owner})
  case 'oOrgSave':{
   const p=u(a),lead=v.lead==='self'||s.people.some(x=>x.id===v.lead&&x.id!==a)?v.lead:''
   return save({type:'staff',id:a,name:p.name,role:p.role||'未设岗位',team:String(v.team||'').trim().slice(0,30),lead})
  }
  case 'oAliasSave':{
   const add=String(v.aliases||'').split(/[,，、\s]+/).map(x=>x.trim()).filter(Boolean)
   if(!add.length&&Array.isArray(u(a).aliases)&&u(a).aliases.length){closeDialog();return}
   ensure(add.length,'请写下至少一个称呼')
   return save({type:'alias',id:a,add})
  }
  case 'oEntry':{
   const parsed=Owner.infer(s,v.body,d),current=v.owner&&v.owner!=='self'?hintsFor(v.body,v.project||''):[]
   const hints=current.filter(x=>entryDraft.hints.some(c=>c.id===x.id))
   const piece=splitDraft&&splitDraft.editing!=null?splitDraft.editing:null
   if(!v.project&&v.owner&&v.owner!=='self'){
    await save({type:'d-send',kind:'task',owner:v.owner,project:'',title:cut(parsed.title||v.body.trim().split('\n')[0],68),body:withHints(v.body,hints),said:v.body,due:v.due||shift(d,1),jot:entryDraft.jot})
    crewId=v.owner
    const wid=D.state(s).work[0].id
    await citeHints(hints)
    if(piece!=null){splitDraft.done[piece]={kind:'work',id:wid,send:true,hints};splitDraft.editing=null}
    return sharePanel(D.state(s).work.find(x=>x.id===wid),true,hints)
   }
   await save({type:'o-entry',project:v.project||'',owner:v.owner||'',body:v.body,due:v.owner?v.due||'':'',jot:entryDraft.jot})
   const item=s.changes[0]
   await citeHints(hints)
   if(piece!=null){splitDraft.done[piece]={kind:'task',id:item.task,send:!!item.task&&item.owner!=='self',hints};splitDraft.editing=null}
   if(item.task&&item.owner!=='self'){
    crewId=item.owner;crewFilter='open'
    if(view===3)draw()
    return directMessage('发给'+u(item.owner).name,withHints(taskMessage(byId(s.tasks,item.task)),hints),b('让员工填结果','txTask:'+item.task,'plain','file-text')+(splitDraft&&splitDraft.pieces.some((p,i)=>!splitDraft.done[i]&&!splitDraft.skip[i])?b('回到拆开的列表','oSplitView','plain','list'):''),'task:'+item.task)
   }
   const key=item.id
   return ownerNotice(item.msg,'撤回',()=>undoKey(key),'oUndoKey:'+key)
  }
  case 'oResult':{
   if(v.binary?.size)return processDecision('o-result',a,v.body,false,{filename:v.binary.name,file:await storeFile(v.binary)})
   ensure(v.body?.trim(),'写一句结果或选一份文件即可');return processDecision('o-result',a,v.body)
  }
  case 'oReturn':case 'oDone':case 'oUpdate':return processDecision(({oReturn:'o-return',oDone:'o-decide',oUpdate:'o-update',oResult:'o-result'})[key],a,v.body,!!v.blocked)
  case 'oBrief':{
   const purpose=v.purpose||(/blender|建模|模型导入|尺度复核/i.test(v.goal)?'Blender 建模':/效果图|取景|渲染|视点|材质复现/.test(v.goal)?'效果图':'设计方案')
   await save({type:'job',project:a,goal:v.goal,purpose,skill:'auto',targetModel:v.targetModel||''},()=>{detailTab=0})
   const j=s.jobs[0],m=models.find(x=>x.key===v.targetModel)
   return m?showModel(j.id,m.id):plainJob(j.id)
  }
 }
}
function proofViewer(id){
 const t=byId(s.tasks,id),a=byId(s.assets,t.proof)
 const preview=!!(a.preview||sampleFiles[a.file]||imageType(a.filename))
 openBox('查看交付 · '+a.title,(preview?'<div class="preview">'+thumb(a)+'<small>'+h(sampleFiles[a.file]?'虚构图纸 · 仅演示座位排布':caption(a))+'</small></div>':'')+
 row(p(t.project).name+' · '+u(t.owner).name,t.evidence||a.body)+
 (a.file?b('下载原件','file:'+a.id,'link','download'):'')+
 '','','',true)
 if(t.state==='待验收')viewActions(b('退回修改','oReturn:'+id,'plain')+b('验收通过','oAccept:'+id,'mainBtn','check'))
}
function firstProjectScreen(data){
 if(typeof deskUI==='function'&&deskUI()){
  const term=globalThis.deskPrefs?.project||'项目'
  const example=term==='订单'?'例如，周五客户补货':term==='工单'?'例如，周一到店检查':'例如，新店开业'
  return '<div class="startOwner"><div><div class="dateLine">'+h(fmt(d)+'　星期'+wday(d).slice(1))+'</div><h1>先记一件事</h1><form id="startStudio"><label>'+term+'名称<input name="name" required maxlength="65" placeholder="'+example+'" autocomplete="off"></label><button type="submit" class="mainBtn">创建'+term+ic('arrow-right')+'</button></form><div class="tools">'+b('加同事','oMates','link','users-round')+b('记待办','oEntry','link','notebook-pen')+'<a class="plain" href="/assistant">直接和助手说</a></div></div></div>'
 }
 return '<div class="startOwner"><div><div class="dateLine">'+h(fmt(d)+'　星期'+wday(d).slice(1))+'</div><h1>手上在做哪个项目？</h1><p>记下项目名，就能跟进谁在做、交了哪一稿。日常事务也可以直接派给员工。</p><form id="startStudio"><label>项目名称<input name="name" required maxlength="65" placeholder="比如，光影庭院" autocomplete="off"></label><button type="submit" class="mainBtn">创建项目'+ic('arrow-right')+'</button></form><div class="tools">'+b(ownerPeople().length?'直接派活':'先加同事',ownerPeople().length?'txNew':'oMates','link','users-round')+b('先记一句话','oEntry','link','notebook-pen')+(typeof ProvisionUI!=='undefined'?ProvisionUI.shortcut():'')+(data.jots.length?b('随手记 · '+data.jots.length,'oList:jots','link','history'):'')+'</div>'+(typeof MyAI!=='undefined'&&typeof MyAI.homeLine==='function'?MyAI.homeLine():'')+'</div><div class="quietScene">'+slHome()+(space==='demo'?photo(1):'')+'</div></div>'
}
document.addEventListener('submit',async event=>{
 if(event.target.id!=='startStudio')return
 event.preventDefault()
 if(saving)return
 try{await managerSubmit('oProject','',Object.fromEntries(new FormData(event.target)))}catch(err){showError(err)}
})
function simpleAsset(pid=''){
 const general=typeof deskUI==='function'&&deskUI()&&globalThis.deskPrefs?.library==='资料库'
 const target=pid||s.projects[0]?.id
 if(!target)return newSimpleProject()
 const details=field('资料名称（默认用文件名）','title','','text',100,false)+
 duo(select('分类','kind',[['','按文件识别'],...kinds]),field('空间（选填）','room','','text',60,false))+
 area('使用限制（选填）','avoid','',500,false)+hint('客户原件或有授权限制的，请把复用范围改成「'+scopeLabels['禁止复用']+'」。')
 openBox(general?'添加资料':'添加设计资料',select(general?'存入'+globalThis.deskPrefs.project:'存入项目','project',listP(),target)+
 '<label class="upload">'+(general?'选择文件':'图纸、图片或模型')+'<input type="file" name="binary" accept="'+fileTypes+'"></label>'+
 area(general?'内容或备注':'设计做法或备注','body','',1600,false)+
 select('复用范围','rights',modes.map(m=>[m,scopeLabels[m]]),'内部复用')+
 hint(general?'文件或文字填一项即可，默认可在团队内复用。':'文件或文字填一项就能保存。默认所内可复用，以后在资料里随时能改。')+
 formFold('名称、分类和使用限制',details,'layers')+
 b('登记文件路径或详细参数','oFullAsset:'+pid,'link','settings-2'),'oAsset','保存资料')
}
function assetFromSimple(pid){
 if($('form')?.dataset.form!=='oAsset')return newAsset(pid||'')
 const draft=Object.fromEntries(new FormData($('form')))
 if(!draft.title&&draft.binary?.size)draft.title=cut(draft.binary.name,98)
 if(!draft.kind&&draft.binary?.size){
  const suffix=draft.binary.name.split('.').pop().toLowerCase()
  draft.kind=/^(obj|blend|fbx|glb|3dm|skp)$/.test(suffix)?'模型':/^(dwg|dxf|pdf)$/.test(suffix)?'设计图':/^(jpe?g|png|webp|tif)$/.test(suffix)?'效果图':'材料'
 }
 return newAsset(draft.project||pid,'',draft)
}
async function submitSimpleAsset(v){
 const file=v.binary?.size?v.binary:null,body=v.body.trim()
 ensure(file||body,'选一份文件或写下一个做法即可')
 const suffix=(file?.name||'').split('.').at(-1).toLowerCase()
 const kind=v.kind||(!file?'风格笔记':/^(obj|blend|fbx|skp|glb|3dm)$/.test(suffix)?'模型':/^(dwg|dxf|pdf)$/.test(suffix)?'设计图':/^(png|jpg|jpeg|webp|tif)$/.test(suffix)?'效果图':'材料')
 ensure(file||!['模型','设计图','效果图'].includes(kind),'请附上所选类型的原件')
 const title=v.title?.trim()||cut(file?.name||body,88),filename=file?.name||''
 ensure(filename.length<=250,'请缩短文件名')
 const found=s.assets.filter(x=>x.project===v.project&&x.title===title),taken=new Set(found.map(x=>x.ver))
 let n=1;while(taken.has(String(n).padStart(2,'0')))n++
 const ver=String(n).padStart(2,'0')
 const prior=found.find(x=>x.kind===kind&&!s.assets.some(o=>o.prev===x.id))
 const id=file?await storeFile(file):''
 await save({type:'asset',project:v.project,kind,title,room:v.room?.trim()||'未分空间',ver,prev:prior?.id||'',file:id,filename,body:body||title,avoid:v.avoid?.trim()||(v.rights==='禁止复用'?'仅限原项目。':'使用前复核当前条件，不沿用原项目尺寸。'),rights:v.rights},()=>{if(project)detailTab=1;else{aTab=0;q='';filterStyle=filterProject=''}})
}
function plainCalculator(id){
 const v=versionOf(id),demo=space==='demo'&&v.origin==='演示样例'
 openBox(v.title,hint(demo?'这里是虚构尺寸，可直接改动试算。':'仅使用当前填入的数据。不足时会提示缺少的项目。')+
 '<div id="skillTrace" data-vid="'+id+'">'+metricsInputs(v.tool,demo)+'<div id="mmResult" aria-live="polite"></div></div>'+row('使用条件',v.guard)+hint('试算仅在当前页显示，不会计入项目记录。')+toolsBar(b('查看技能','slDetail:'+id,'link','layers'),slTargets(familyOf(id)).length?b('用于项目','slUseCalc:'+id,'plain','arrow-right'):''))
 refreshMeasure()
}
