let preferredAssignee='',receiptDraft=null,visibleSync=0
// JRN-7: the 派活 page lists everything handed to a colleague. Its 等你处理 and 等交回 tabs are the home lists
// themselves (Dispatch.home): 等你处理 = 首页「等你验收」+「进度受阻」, 等交回 = 首页「派出去的活」, so the numbers agree.
function bagOfWork(){
 const r=D.inbox(s,d),hm=D.home(s,d)
 const rowOf=it=>{
  if(it.work)return D.state(s).work.find(w=>w.id===it.work)||null
  const t=s.tasks.find(v=>v.id===it.id);if(!t)return null
  return {...it,ownerName:it.ownerName||u(t.owner).name,status:it.status||it.state,task:t,fromTask:true,on:t.assigned||'',sent:t.sent||'',body:t.said||t.description||''}
 }
 const review=hm.sections.review.map(rowOf).filter(Boolean),stuck=hm.sections.blocked.map(rowOf).filter(Boolean)
 return {...r,review:[...review,...stuck],reviewN:review.length,stuckN:stuck.length,waiting:hm.owed.map(rowOf).filter(Boolean)}
}
const assignment=id=>D.lookup(s,id)
const typeName=k=>D.specs[k].label
const boardLabels={avail:'待派',waiting:'等交回',review:'等你处理',done:'已验收',parked:'已收起',closed:'已撤回'}
const deskNav=(tab='',pref='')=>{
 const box=bagOfWork()
 preferredAssignee=pref
 dispatchTab=tab||(box.review.length?'review':box.avail.length?'avail':box.waiting.length?'waiting':'avail')
 dispatchSearch='';goto(8)
}
// Related experience from the skills package, when it is there (SkillHints.forWork).
let shownHints=[]
function hintsFor(text,project){
 if(typeof SkillHints==='undefined'||typeof SkillHints.forWork!=='function')return []
 try{return (SkillHints.forWork(s,{text,project},d)||[]).filter(x=>x&&x.title).slice(0,3)}catch{return []}
}
// What to check before accepting: SkillHints.forReview (includes this work's own earlier returns), else the work hints.
function reviewHints(id,text,project){
 if(typeof SkillHints!=='undefined'&&typeof SkillHints.forReview==='function'){try{return (SkillHints.forReview(s,id,d)||[]).filter(x=>x&&x.title).slice(0,3)}catch{}}
 return hintsFor(text,project)
}
function hintsBlock(list,act,chosen=[]){
 shownHints=list
 if(!list.length)return ''
 return '<div class="hintList"><b>这次要注意</b>'+list.map((x,i)=>'<div class="hintRow"><span><strong>'+h(x.title)+'</strong>'+(x.why?'<small>'+h(x.why)+'</small>':'')+'</span>'+(!shareableHint(x)?'<span class="tag outline">不外发</span>':chosen.some(c=>c.id===x.id)?'<span class="copyDone">已附上</span>':b('附进消息',act+':'+i,'link','plus'))+'</div>').join('')+'</div>'
}
function checklistBlock(list){
 const rows=list.flatMap(x=>(Array.isArray(x.checklist)&&x.checklist.length?x.checklist:[x.title]).map(c=>[x.title,c]))
 if(!rows.length)return ''
 return '<div class="hintList"><b>验收时对照</b>'+rows.slice(0,8).map(([from,c])=>'<label class="tick"><input type="checkbox"><span>'+h(c)+'<small> · '+h(from)+'</small></span></label>').join('')+'</div>'
}
function attachHint(i,node){
 const x=shownHints[+i];if(!x)return
 ensure(shareableHint(x),'这条经验标了不外发，不能附给员工')
 const form=$('form')
 if(form?.dataset.form==='oEntry'){if(!entryDraft.hints.some(c=>c.id===x.id))entryDraft.hints.push(x)}
 else{
  const box=$('changeMessage')||form?.elements.body
  const next=box?withHints(box.value,[x]):''
  if(box&&next!==box.value){box.value=next;box.dispatchEvent(new Event('input',{bubbles:true}))}
 }
 if(node?.isConnected)node.outerHTML='<span class="copyDone">已附上</span>'
}
// A short, friendly reminder for an assignment that has not come back (等对方: what they promised). One wording with get_today.
function nudgeText(x){return D.nudge(s,x,d)}
function queuePage(){
 const r=bagOfWork()
 const title=preferredAssignee?'派给'+cardOwner(preferredAssignee):'派活'
 const intro=preferredAssignee?'选一件事，这次会默认交给'+cardOwner(preferredAssignee)+'。':'派出去的活都在这里：还没发的、等交回的、等你验收的，用一句话交代给同事的也在。'
 return '<div class="crewHead">'+head(title,(r.waiting.length?b('记交回','txImport','plain','clipboard-check'):'')+b('记一条反馈','txFeedback','plain','notebook-pen')+b('派活','txAssign','mainBtn','plus'),intro)+'</div>'+
 '<div class="queueFilter"><div id="queueChoices">'+queueChoices(r)+'</div><div class="crewSearch">'+ic('search')+'<input id="dispatchQuery" aria-label="搜索分派记录" type="search" value="'+h(dispatchSearch)+'" placeholder="'+h(deskSay('工作、员工或项目'))+'"></div></div>'+
 '<div id="queueBody">'+queueBody(r)+'</div>'
}
function queueChoices(r){
 return '<div class="queuePills">'+Object.keys(boardLabels).filter(k=>!['parked','closed'].includes(k)||r[k].length||dispatchTab===k).map(k=>'<button class="queuePill" aria-pressed="'+(k===dispatchTab)+'" data-act="txStage:'+k+'"'+(k==='review'?' aria-label="等你处理：待验收 '+r.reviewN+' 件，卡住了 '+r.stuckN+' 件"':'')+'>'+boardLabels[k]+'<span>'+r[k].length+'</span></button>').join('')+'</div>'
}
function updateDispatch(){
 if(!$('queueBody'))return
 const r=bagOfWork()
 $('queueChoices').innerHTML=queueChoices(r);$('queueBody').innerHTML=queueBody(r);hydrate($('queueBody'))
}
function queueBody(r){
 const waiting=dispatchTab==='waiting',reviewing=dispatchTab==='review',park=dispatchTab==='parked',fresh=dispatchTab==='avail'||park
 const arr=r[dispatchTab].filter(x=>matches(dispatchSearch,x.title,x.body,projectName(x.project),x.owner||D.outside(x)?workWho(x):'',x.from||'',typeName(x.kind)))
 const empty={avail:'现在没有堆积的反馈。以后有返工、待核实的经验或缺少资料时，会出现在这里。',waiting:'派出去的活会留在这里，直到对方交回。',review:'还没收到需要验收的结果。',done:'验收后可在这里回看。',parked:'没有收起的反馈。',closed:'没有撤回的派活。'}
 // 等你处理 says what is in it, the same two numbers as the home page (等你验收 / 进度受阻).
 const split=reviewing?'<p class="queueSplit">待验收 '+r.reviewN+' · 卡住了 '+r.stuckN+'</p>':''
 const quick=waiting?'<div class="pasteBar"><span>'+ic('clipboard-list')+'对方已经回消息、交东西了？</span>'+b('贴进来记下','txImport','lineAction','arrow-down-to-line')+'</div>':''
 return split+quick+(arr.length?'<div class="assignRows">'+arr.map((x,i)=>x.fromTask?taskQueueRow(x,i):queueRow(x,i,fresh,park)).join('')+'</div>':blank(dispatchSearch?'没找到对应工作。':empty[dispatchTab],dispatchSearch?b('清空搜索','txClearSearch','plain','rotate-ccw'):''))+
 '<details class="finePrint"><summary>这些事从哪来？</summary>'+hint('「待派」里是你记下的反馈、还没核实的经验、改过的返工、新做法，以及缺文件的资料。派出去以后就不再列在这里。不重要的可以收起，原记录不删。')+hint(deskSay('员工交回后由你验收，验收后才算完成。反馈不会自己变成全公司的规矩。'))+'</details>'
}
function queueRow(x,i,fresh,park){
 const info=D.specs[x.kind],user=teamMember(fresh?(preferredAssignee||x.suggest):x.owner),actor=user?user.name:fresh?deskSay('待选员工'):workWho(x)
 const promised=!fresh&&x.status==='waiting'&&!!x.sent&&!!D.waitOf(x)
 const expired=!fresh&&x.status==='waiting'&&x.expires<d&&!D.waitOf(x)
 const date=fresh?fmt(x.on)+' 记录':x.finished?fmt(x.finished):x.closed?fmt(x.closed):(x.due<d?'逾期 · ':'')+fmt(x.due)+'到期'
 const buttonAct=fresh?'txAssign:'+x.key:'txDetail:'+x.id
 const desc=fresh?x.from:x.status==='blocked'?deskSay('员工遇到困难'):x.status==='review'?x.submission.via:x.status==='done'?'已验收':x.status==='closed'?'已撤回':expired?'填写页过期':(x.correct?'退回修改 · ':'')+sentLabel(x,d)
 const cta=park?b('放回','txPark:'+x.key,'lineAction','undo-2'):fresh?b('派活',buttonAct,'workButton solid','arrow-right'):x.status==='waiting'&&!expired?(x.sent?b('催一下','oNudge:work:'+x.id,'workButton','bell'):b(sayWord(),'oSend:work:'+x.id,'workButton copyWe',sayIcon())):b(x.status==='review'?'验收':x.status==='blocked'?'帮忙处理':expired?'更新填写页':x.status==='closed'?'看记录':'看结果',buttonAct,'workButton'+(x.status==='review'?' solid':''),'arrow-right')
 return '<article class="dispatchRow" style="--row:'+Math.min(i,6)+'"><button class="sourceOpen" data-act="'+h(buttonAct)+'"><span class="kindStamp kind-'+x.kind+'">'+ic(info.icon)+'</span><span class="sourceName"><small>'+(x.priority?'<b>优先</b>':'')+h((promised?'等对方':info.label)+'　/　'+projectName(x.project))+'</small><strong>'+h(cut(x.title,64))+'</strong><span>'+h(desc+' · '+date)+'</span>'+(/oSend:work:/.test(cta)?sayLine('work',x.id):'')+'</span></button>'+
 '<div class="assignPerson">'+(user?memberPhoto(user,'mini'):'')+'<span><small>'+h(fresh?'建议交给':'负责人')+'</small><b>'+h(actor)+'</b></span></div><div class="assignButtons">'+cta+(fresh&&!park?b('收起','txPark:'+x.key,'parkAction','','aria-label="收起 '+h(cut(x.title,15))+'"'):promised?b('收到了','txImport:'+x.id,'workButton','clipboard-check'):!fresh&&x.status==='waiting'?ib('查看 '+cut(x.title,15),buttonAct,'chevron-right'):'')+'</div></article>'
}
// A task handed out with one sentence (no fill-in page): same buttons as the home "派出去的活" row.
function taskQueueRow(x,i){
 const t=x.task,user=teamMember(t.owner),late=t.due&&t.due<d,review=t.state==='待验收',stuck=t.state==='受阻'
 const resend=!review&&!stuck&&needsResend(t),unsent=resend||!t.sent&&t.state==='待接单'
 const desc=review?'等你验收':stuck?'对方遇到困难':resend?'退回修改，还没告诉对方':t.sent?sentLabel(t,d):x.status
 const date=t.due?(late?'逾期 · ':'')+fmt(t.due)+'到期':'没定日期'
 const cta=review||stuck?b(review?'验收':'帮忙处理','taskInfo:'+t.id,'workButton'+(review?' solid':''),'arrow-right'):unsent?b(sayWord(resend),'oSend:task:'+t.id,'workButton copyWe',sayIcon()):b('催一下','oNudge:task:'+t.id,'workButton','bell')
 return '<article class="dispatchRow" style="--row:'+Math.min(i,6)+'"><button class="sourceOpen" data-act="taskInfo:'+h(t.id)+'"><span class="kindStamp kind-task">'+ic(D.specs.task.icon)+'</span><span class="sourceName"><small>'+h('一句话交代　/　'+projectName(t.project))+'</small><strong>'+h(cut(t.title,64))+'</strong><span>'+h(desc+' · '+date)+'</span>'+(unsent?sayLine('task',t.id):'')+'</span></button>'+
 '<div class="assignPerson">'+(user?memberPhoto(user,'mini'):'')+'<span><small>负责人</small><b>'+h(user?user.name:x.ownerName||'')+'</b></span></div><div class="assignButtons">'+cta+ib('查看 '+cut(t.title,15),'taskInfo:'+t.id,'chevron-right')+'</div></article>'
}
// Experience that already appears in a request (by its checklist lines) counts as attached.
const citedIn=(text,list)=>(list||[]).filter(x=>shareableHint(x)&&(Array.isArray(x.checklist)&&x.checklist.length?x.checklist.slice(0,2):[x.title]).every(c=>String(text).includes(c)))
function assignRepeat(owner,text){
 const rr=owner?repeatReturns(s,owner,text):null
 return rr?repeatLine(owner,rr):''
}
function assignmentForm(source='',taskId='',pref=''){
 const task=taskId?byId(s.tasks,taskId):null
 const prior=task?D.forTask(s,task.id):null
 if(prior)return workCard(prior.id)
 const src=source?byId(D.sources(s,d).map(x=>({...x,id:x.key})),source):null
 const people=ownerPeople()
 if(!people.length)return openBox(deskSay('先添加一位员工'),hint('填一个名字就可以派活。')+toolsBar(b(deskSay('添加员工'),'staffNew','mainBtn','user-plus'),b(deskSay('从员工群导入'),'import','plain','users-round')))
 const purpose=task?'task':src?.kind||'task'
 const owner=task?.owner||pref||preferredAssignee||src?.suggest||(people.length===1?people[0].id:'')
 const due=task?.due&&task.due>=d?task.due:shift(d,1)
 const hasTarget=task||src
 const intro=task?'交回的内容会记在原来这件事下面。'+(task.due?'原截止日为 '+fmt(task.due)+'。':''):src?'内部记录不会附在填写页上。':''
 const raw=src?.body||task?.description||''
 // 这次要注意 (BOSS-14): when the request already says what it is about, related experience is written in, visible and editable.
 const first=raw?hintsFor((src?.title||task?.title||'')+' '+raw,(task||src)?.project||''):[]
 const body=raw?withHints(raw,first):''
 const rawTitle=src?.title?.replaceAll('「','“').replaceAll('」','”')||task?.title||''
 const title=hasTarget?.project&&!rawTitle.includes(projectName(hasTarget.project))?cut(projectName(hasTarget.project)+' · '+rawTitle,115):rawTitle
 const fullRows=people.map(a=>[a.id,a.name+' · '+teamStat(a.id).open.length+' 件未完'])
 openBox(task?deskSay('让员工填结果'):src?'派活 · '+typeName(src.kind):'派活',
 (src?.context?'<details><summary>查看内部记录（不随单附上）</summary>'+hint(src.context)+'</details>':'')+
 (hasTarget?'<div class="srcMeta">'+h(projectName(hasTarget.project))+' · '+h(src?.from||'已有工作')+'</div>':'')+
 (!hasTarget?select('想收到什么','kind',[['task','工作结果'],['feedback','客户反馈'],['improve','改进建议'],['asset','整理好的资料']],purpose):'')+
 duo(task?row('交给谁',cardOwner(task.owner)):select('交给谁','owner',[['',deskSay('请选择员工')],...fullRows],owner),hasTarget?field('什么时候交','due',due,'date',10):select(deskSay('关联项目'),'project',[['','公司事务'],...listP()]))+
 (!hasTarget?'<div class="dateInline">'+field('什么时候交','due',due,'date',10)+'</div>':'')+
 (hasTarget?field(deskSay('发给员工的标题'),'title',title,'text',120):'')+
 area(deskSay('发给员工的要求'),'body',body,1500)+
 '<div id="assignRepeat">'+assignRepeat(task?.owner||owner,body)+'</div>'+
 '<div id="assignHints">'+(()=>{const list=hintsFor(title+' '+body,hasTarget?.project||'');return hintsBlock(list,'txHint',citedIn(body,list))})()+'</div>'+
 '<div class="askSource"><span>'+ic('clipboard-check')+'对方会交回什么</span><small id="dispatchFields">'+h(D.specs[purpose].fields.filter(x=>!x[3]).map(x=>x[1]).join('、'))+'</small></div>'+
 hint(intro+(showcase?deskSay('生成后可以切换到员工视角，体验交回结果。'):'生成后给你一段话，由你发给对方。')),
 'txAssign:'+source+':'+taskId,'生成派活消息')
 $('form').elements.body.placeholder='例如，整理本周收到的客户意见，说明哪些已经解决。'
 $('form').elements.due.min=d
}
function noteFormForWork(){
 openBox('记一条反馈',area('客户或同事怎么说','body','',1000)+select('要做什么','kind',[['feedback','核实反馈'],['improve','改进做法'],['asset','整理资料']])+select(deskSay('关联项目（选填）'),'project',[['','公司事务'],...listP()])+tick('priority','优先处理')+hint('保存后可以直接派活。'),'txFeedback','放进待分派')
 $('form').elements.body.focus({preventScroll:true})
}
function getFieldLink(x){
 if(!served||!receiver?.active||!D.canReceive(x,d))return Promise.resolve(null)
 return api('receipt-link',{id:x.id})
}
function localReplyLink(info){
 if(!info)return ''
 const url=new URL(info.url)
 // Same-network access gives http://<private IPv4>:<port> (receipt-host near link); otherwise https or this computer only.
 const lanHost=/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)
 ensure(url.protocol==='https:'||url.protocol==='http:'&&(url.hostname==='127.0.0.1'||info.lan&&lanHost),'填写页地址不可用')
 return '<a href="'+h(url.href)+'" class="workButton deskLink" target="_blank" rel="noopener noreferrer">'+ic('external-link')+(info.external?'打开填写页':info.lan?'打开填写页（同一网络）':'在本机打开填写页')+'</a>'
}
const sendText=(x)=>x.sent?nudgeOut('work',x.id):sendOut('work',x.id)
function fileCard(id){
 const x=assignment(id);ensure(D.canReceive(x,d),'填写页已失效，请先更新')
 download('交回这件活-'+D.code(x)+'.html',new Blob([ticketPage(D.exposed(x))],{type:'text/html;charset=utf-8'}))
}
// The message panel after 派活. Copy or share marks it as sent (with undo); the card then shows "已发出 · 2 天没回".
// kept: the words as the boss changed them, so that they are still there once the message has been copied.
async function sharePanel(x,autocopy=false,hints=[],status='',kept=''){
 let info
 try{info=await getFieldLink(x)}catch{info=null}
 const online=!!info?.external
 if(showcase)autocopy=false
 // JRN-8: the task already went out with the home 「发出去」; this message only adds the fill-in page and keeps the sent date.
 const followUp=linkOnly(x)
 const message=kept||withHints(followUp?linkMessage(x,online?info.url:''):D.broadcast(s,x,online?info.url:'',d),hints)
 openBox('交给'+workWho(x),'<div class="shareTop">'+memberPhoto(u(x.owner))+'<div><strong>'+h(x.title)+'</strong><small>'+h(fmt(x.due)+'前 · '+typeName(x.kind))+'</small></div></div>'+
 (showcase?demoNextStep(x):'')+
 '<div class="sentLine">'+ic(x.sent?'send':'clock-3')+'<span>'+h(sentLabel(x,d))+'</span>'+(x.sent?b('催一下','oNudge:work:'+x.id,'lineAction','bell')+b('改回还没发','oUnsent:work:'+x.id,'link'):'')+'</div>'+
 '<label>派活消息<textarea id="changeMessage" rows="6" maxlength="5000">'+h(message)+'</textarea></label>'+
 (()=>{const list=hintsFor(x.title+' '+x.body,x.project);return hintsBlock(list,'txHint',[...hints,...citedIn(message,list)])})()+
 '<div id="clipHint" role="status" class="hint">'+h(status||(showcase?'可复制体验文案，不会代发消息。':autocopy?'正在复制…':'复制或分享后，会记成「已发出」，可以撤回。'))+'</div>'+
 (showcase?'':'<details class="shipFile"><summary>'+deskSay(online?'员工可以打开消息里的专属填写页':'员工想用单独的网页填？')+'</summary>'+
 hint(deskSay(online?'交回一次后关闭。请只发给指定员工。':'员工直接回消息就行。想用单独网页，就把下面的文件一起发给他，他在浏览器打开，填完复制回复发回来。'))+
 toolsBar(b(deskSay('下载员工填写页'),'txFile:'+x.id,'plain','arrow-down-to-line'),localReplyLink(info))+'</details>')+
 '<details><summary>换人或撤回</summary>'+manageButtons(x)+'</details>','','',true)
 $('changeMessage').dataset.receipt=x.id
 // Drawn after a wait, when the act that opened it is no longer known: 「问助手」 is put in here.
 if(typeof BossChat!=='undefined'&&typeof askHere==='function')askHere('work:'+x.id,x.title)
 viewActions(b('记交回','txImport:'+x.id,'plain','clipboard-check')+'<span class="spacer"></span>'+b(canShare()?'发给'+workWho(x):x.sent?'再复制一次':'复制指令','txCopyDraft','mainBtn',sayIcon()))
 if(autocopy&&await clipForOwner(message,'已复制，请粘贴到对话中发送。',selClipboard())){
  if(followUp)return sharePanel(assignment(x.id),false,hints,'已复制，请粘贴发送。这件事原来就记着已发出，不用再点一次。')
  await markSent('work',x.id,true)
  return sharePanel(assignment(x.id),false,hints,'已复制，并记成「已发出」。没发出去的话，点「改回还没发」。')
 }
 if(autocopy&&!x.sent&&!followUp)offerManual('oSentManual:work:'+x.id,'复制好、发出去以后，点这里记一下')
}
// A fill-in page made for a task that was already sent: no second "发出去", only a short note with the link or reply code.
const linkOnly=x=>!!(x.task&&x.sent&&!x.events.some(e=>e.action==='已发出'||e.action==='改回还没发'))
function linkMessage(x,url){
 const name=x.owner==='self'?'':workWho(x)+'，'
 return url?name+'补一个填写页：「'+x.title+'」做完在这个页面里交给我，有困难也可以在里面说：\n'+url:name+'「'+x.title+'」交回时请带上编号【回单 '+D.code(x)+'】，方便我对上。'
}
const selClipboard=()=>$('dlg')?.querySelector('[data-act="txCopyDraft"]')
function manageButtons(x){
 return toolsBar(b('换人处理','txTransfer:'+x.id,'link','users-round'),...(x.status==='waiting'?[b('更新填写页','txRenew:'+x.id,'link','refresh-cw'),b('撤回这次派活','txClose:'+x.id,'link','undo-2')]:[]))
}
// Every attachment of a reply on its own: the small preview in the list, the original on tap, one download each.
function responseRows(x,r){
 const fields=D.fields(x.kind,r.blocked).filter(([k])=>r.answers[k]).map(([k,label])=>row(label,r.answers[k])).join('')
 const list=D.files(r)
 if(!list.length)return fields
 const pics=list.map((f,i)=>[f,i]).filter(([f])=>imageType(f.name))
 const preview=pics.length?'<div class="receiptPreview'+(pics.length>1?' receiptGrid':'')+'">'+pics.map(([f,i])=>'<button type="button" class="plain receiptPic" data-act="'+h('txPic:'+x.id+':'+r.id+'.'+i)+'" aria-label="'+h('看原图 '+f.name)+'">'+actualPhoto(f.thumb||f.id,f.thumb?'image/jpeg':imageType(f.name),deskSay('员工交回的图片 ')+(i+1))+'</button>').join('')+'</div>':''
 return fields+preview+toolsBar(...list.map((f,i)=>b('下载 '+f.name,'txDownload:'+x.id+':'+r.id+'.'+i,'link fileDownload','download')))
}
// 等对方: someone promised it in a chat. Nothing to send; chase it or write down what came back.
function waitCard(x,status='',kept=''){
 const id=x.id,said=String(x.body||'').replace(/^你答应的：/,'')
 openBox(x.title,'<div class="chips">'+chip('等对方')+chip(workWho(x)+(D.outside(x)?'（外部）':''))+chip(projectName(x.project))+'</div>'+
 sayBox('work',id,true,status,kept)+
 row('对方答应的',said)+row('答应的日子',fmt(x.wait.on))+row('约定',x.due?fmt(x.due)+(x.due<d?' · 已经过了':''):'没约日子')+
 hint('这是对方答应的事，不用再派一次。到时候没给，把上面这句发过去；收到了就点「收到了」记下交回的内容，再验收。')+
 '<details><summary>换人或不等了</summary>'+toolsBar(D.outside(x)?'':b('换人处理','txTransfer:'+id,'link','users-round'),b('不等了','txClose:'+id,'link','undo-2'))+'</details>'+
 lastStep({work:id})+'<details><summary>处理经过</summary>'+x.events.map(e=>row(fmt(e.on)+' · '+e.action,e.note||e.action)).join('')+'</details>','','',true)
 viewActions('<span class="spacer"></span>'+b('收到了，记下交回的内容','txImport:'+id,'mainBtn','clipboard-check'))
}
function workCard(id){
 const x=assignment(id),r=x.submission
 if(x.status==='waiting'&&x.sent&&D.waitOf(x))return waitCard(x)
 if(D.canReceive(x,d))return sharePanel(x)
 const prior=x.history||[],review=x.status==='review'
 openBox(x.title,'<div class="chips">'+chip(D.stage(x))+chip(workWho(x))+chip(projectName(x.project))+'</div>'+row('当初交代',x.body)+(x.correct?row('退回时要求补充',x.correct):'')+
 (r?bar(r.blocked?'遇到的困难':'交回的内容')+hint(fmt(r.on)+' · '+(r.direct?'你直接记下的原话':r.via)+'。请核对实际是谁交的、依据是什么。')+responseRows(x,r):'')+
 (review?checklistBlock(reviewHints(id,x.title+' '+x.body,x.project))+reviewAIBlock('work',id):'')+
 (x.status==='blocked'?toolsBar(b('换人处理','txTransfer:'+id,'plain','users-round')):x.status==='waiting'?hint('这次的填写页已过期。可以更新填写页，也可以直接把对方的回复贴进来记下。')+toolsBar(b('记交回','txImport:'+id,'plain','clipboard-check'))+manageButtons(x):'')+
 (x.status==='done'&&x.owner!=='self'?toolsBar(b('给'+workWho(x)+'发一句结果','oFeedback:work~'+x.id,'link','send')):'')+
 (x.status==='done'&&x.project&&!x.task&&!x.caseId?b(deskSay('整理成项目做法'),'skSource:returned_'+x.id,'link','layers'):'')+
 (x.caseId?b('查看原反馈','skCase:'+x.caseId,'link','notebook-pen'):'')+
 ((x.asset||x.sourceAsset)?toolsBar(x.sourceAsset?b('查看原资料','asset:'+x.sourceAsset,'plain','layers'):'',x.asset?b('查看存进'+deskTerms().library+'的资料','asset:'+x.asset,'plain','folder-open'):''):'')+
 lastStep({work:id})+
 (prior.length?'<details><summary>以前交回的 · '+prior.length+'</summary>'+prior.map(a=>bar('第 '+a.round+' 次 · '+cardOwner(a.owner))+responseRows(x,a.submission)).join('')+'</details>':'')+
 '<details><summary>处理经过</summary>'+x.events.map(e=>row(fmt(e.on)+' · '+e.action,e.note||e.action)).join('')+'</details>','','',true)
 if(review)viewActions(b('退回修改','txBack:'+id,'plain','undo-2')+'<span class="spacer"></span>'+b('验收通过','txAccept:'+id,'mainBtn','check'))
 else if(x.status==='blocked')viewActions(b('给出下一步','txBack:'+id,'mainBtn','arrow-right'))
}
function acceptBack(id){
 const x=assignment(id)
 openBox(x.status==='blocked'?'给'+workWho(x)+'下一步建议':'退回修改',row('对方交回的',D.brief(x))+area('要改什么，或接下来怎么做','body','',800)+hint('原来交回的会留着。保存后给你一段话，发给对方。'),'txBack:'+id,'保存并生成消息')
}
// 记交回: paste what the employee sent back. With or without a code; old codes and expired links still have a way in.
let receiptTarget=''
function receiptInbox(id=''){
 const x=id?assignment(id):null
 receiptTarget=id
 openBox('记下交回的内容',(x?row(workWho(x)+' · '+x.title,sentLabel(x,d)):hint(deskSay('把员工回的话贴进来。有没有编号都行，认不出是哪件事就选一下。')))+
 '<div class="pasteLine">'+area('对方怎么回的','reply','',10000,false)+(typeof pasteText==='function'?b('粘贴','txPaste','plain','clipboard-list'):'')+'</div>'+
 '<div id="receiptMatch" aria-live="polite"></div>'+
 '<details class="noPhone"><summary>对方发回的是回复文件？</summary><label>选择回复文件<input type="file" accept=".json" name="receipt"></label></details>','txImport:'+id,'下一步')
 const el=$('form').elements.reply
 el.addEventListener('input',receiptMatchUpdate)
 receiptMatchUpdate()
 el.focus({preventScroll:true})
}
function receiptMatchUpdate(){
 const box=$('receiptMatch'),el=$('form')?.elements.reply
 if(!box||!el)return
 const text=el.value,m=text.trim()?D.match(s,text,d):null
 if(receiptTarget){box.innerHTML=m?.item&&m.item.id!==receiptTarget?hint('贴进来的话里带着另一件事的编号，会按你打开的这件事记下。'):'';return}
 if(m&&['received','closed'].includes(m.status)){box.innerHTML='<div class="matchNote">'+h(m.message)+b('打开这件事','txDetail:'+m.item.id,'link','arrow-right')+'</div>';return}
 const all=D.find(s,{},d).filter(r=>r.record)
 let rows=text.trim()?D.find(s,{text,fuzzy:true},d).filter(r=>r.record):[]
 if(!rows.length)rows=all.slice()
 if(m?.item&&!rows.some(r=>r.work===m.item.id)){const hit=all.find(r=>r.work===m.item.id);if(hit)rows.unshift(hit)}
 rows=rows.slice(0,8)
 const pick=m?.item?rows.find(r=>r.work===m.item.id):rows[0]
 const note=!m?'':m.status==='ok'?'对上了：'+workWho(m.item)+' · '+cut(m.item.title,30):m.message
 box.innerHTML=(note?'<div class="matchNote">'+h(note)+'</div>':'')+(rows.length?'<fieldset class="matchPick"><legend>是哪件事</legend>'+rows.map(r=>'<label class="tick"><input type="radio" name="target" value="'+h(r.record.type+':'+r.record.id)+'" '+(r===pick?'checked':'')+'><span>'+h(r.ownerName+' · '+cut(r.title,40))+'<small> · '+h((r.projectName||'公司事务')+' · '+r.status)+'</small></span></label>').join('')+'</fieldset>':hint('现在没有在等交回的事。'))
}
function manualTask(t,text){
 openBox('记下'+u(t.owner).name+'交回的内容',row(p(t.project).name,t.title)+area('交回内容','body',text,1200,false)+fileInput()+hint('填一句或选一份文件就行。记下后等你验收。'),'oResult:'+t.id,'记下，等我验收')
}
// plain: the employee's own words. One box, nothing else is required (UX-2), saved with d-record so expiry never blocks.
function manualReturn(x,reply=null,file=null,plain=!!reply?.plain){
 const blocked=!!reply?.blocked
 const fields=plain?[['result',blocked?'卡在哪里':'交回内容','',false]]:D.fields(x.kind,blocked)
 receiptDraft={file,id:x.id,code:D.code(x),blocked,plain}
 openBox('核对'+workWho(x)+'交回的',row('对应的事',x.title)+hint(plain?'这是对方的原话，原样记下。要先看附件再决定，选「稍后验收」。':'核对是谁交的、说了什么。要先看附件再决定，选「稍后验收」。')+
 fields.map(([key,label,,optional])=>area(label+(optional?'（选填）':''),'entry_'+key,reply?.answers?.[key]||'',plain?4000:1200,!optional)).join('')+
 (file?row('附带文件',file.name):'<label>附文件（选填，最多 8 MB）<input type="file" name="binary" accept=".png,.jpg,.jpeg,.webp,.pdf,.dwg,.dxf,.blend,.fbx,.glb,.obj,.3dm,.skp,.zip,.tif,.txt"></label>')+
 '<div id="inlineFile" class="receiptPreview" hidden></div>'+
 b(blocked?'这是正常交回':'对方遇到困难','txManual:'+x.id+(blocked?'':':blocked'),'link','circle-alert'),
 'txStore:'+x.id,blocked?'记下困难':'验收通过',true)
 const slot=$('inlineFile'),input=$('form').elements.binary
 let shown=null
 const preview=current=>{
  slot.replaceChildren();slot.hidden=true;shown=current
  if(!current?.size||current.size>8*1024*1024||!imageType(current.name))return
  const img=document.createElement('img'),reader=new FileReader()
  img.alt='交回的图片预览'
  reader.onload=()=>{
   if(!slot.isConnected||current!==shown)return
   img.onerror=()=>{slot.textContent='暂时无法预览，请核对原文件。'}
   img.src=String(reader.result);slot.append(img);slot.hidden=false
  }
  reader.readAsDataURL(new Blob([current],{type:imageType(current.name)}))
 }
 if(input)input.addEventListener('change',()=>preview(input.files[0]))
 if(file)preview([].concat(file)[0])
 if(!blocked)$('form').querySelector('.actions button[type=submit]').insertAdjacentHTML('beforebegin',b('稍后验收','txWait:'+x.id,'plain'))
}
async function readReceipt(v,id){
 let text=v.reply?.trim()||''
 if(v.receipt?.size){
  ensure(!text,'文字和文件选一种就行');ensure(v.receipt.size<=12*1024*1024,'回复文件太大')
  const raw=await v.receipt.text()
  let data;try{data=JSON.parse(raw)}catch{throw Error('这个文件认不出来，请让员工直接回消息')}
  const list=D.state(s).work.filter(x=>D.code(x)===data?.code&&(!id||x.id===id))
  ensure(list.length===1&&D.canReceive(list[0],d),'这个回复文件对不上在等交回的事，可能已经换人、过期或交过了。可以把文字直接贴进来记下')
  const x=list[0],parsed=D.parseReply(JSON.stringify({...data,attachment:null,attachments:null}),x)
  const files=[]
  const items=Array.isArray(data.attachments)?data.attachments:data.attachment?[data.attachment]:[]
  ensure(items.length<=9,'附件最多 9 个')
  for(const a of items){
   ensure(a&&typeof a.filename==='string'&&a.filename.length<=170&&typeof a.base64==='string'&&a.base64.length<11500000&&/\.(?:png|jpe?g|webp|pdf|dwg|dxf|blend|fbx|glb|obj|3dm|skp|zip|tif|txt)$/i.test(a.filename),'附件类型或大小不符')
   let bytes;try{bytes=Uint8Array.from(atob(a.base64),c=>c.charCodeAt(0))}catch{throw Error('附件不完整')}
   ensure(bytes.length&&bytes.length<=8*1024*1024,'附件应小于 8 MB')
   files.push(new File([bytes],a.filename,{type:'application/octet-stream'}))
  }
  return manualReturn(x,parsed,files.length>1?files:files[0]||null,false)
 }
 ensure(text,'请贴上员工的回复，或选择回复文件')
 const target=id?'d-record:'+id:v.target
 ensure(target,'选一下这段话是哪件事')
 const [type,tid]=target.split(':')
 if(type==='o-result')return manualTask(byId(s.tasks,tid),text)
 const x=assignment(tid)
 ensure(x.status==='waiting','这件事已经交回或撤回，打开核对就行')
 const m=D.match(s,text,d)
 if(m.status==='ok'&&m.item.id===x.id){try{return manualReturn(x,D.parseReply(text,x),null,false)}catch{}}
 return manualReturn(x,{plain:true,blocked:false,answers:{result:text}},null,true)
}
// Reuse scope can be changed right on the asset (FLY-7, UX-14). Shown inside the asset dialog.
function assetScope(id){
 const a=s.assets.find(x=>x.id===id)
 if(!a)return ''
 return '<div class="scopeLine"><small>复用范围</small><div class="scopePick" role="group" aria-label="复用范围">'+modes.map(m=>'<button type="button" data-act="'+h('oScope:'+id+':'+m)+'" aria-pressed="'+(a.rights===m)+'">'+h(deskSay(scopeLabels[m]))+'</button>').join('')+'</div></div>'
}
function assetReceipts(id){
 return assetScope(id)+assetWork(id)
}
function assetWork(id){
 const related=D.state(s).work.filter(x=>x.status!=='closed'&&(x.sourceAsset===id||x.asset===id))
 const missing=bagOfWork().avail.find(item=>item.asset===id)
 if(!related.length&&!missing)return ''
 const results=related.map(x=>{
  const partner=x.asset===id?x.sourceAsset:x.asset
  const action=partner?b(x.asset===id?'查看原资料':'查看补交资料','asset:'+partner,'plain','layers'):''
  return toolsBar(b(workWho(x)+' · '+D.stage(x)+' · 查看','txDetail:'+x.id,'link','clipboard-check'),action)
 }).join('')
 return bar(deskSay('员工补充的记录'))+results+(missing?b(deskSay('请员工补齐资料'),'txAssign:'+missing.key,'plain','users-round'):'')
}
function storedMethods(pid){
 const arr=D.state(s).work.filter(x=>!x.task&&x.status==='done'&&(!pid||x.project===pid))
 return arr.length?bar(deskSay('员工整理的结果'))+arr.map(x=>b(typeName(x.kind)+' · '+cut(x.title,42),'txDetail:'+x.id,'hit',D.specs[x.kind].icon)).join(''):''
}
function turnStatus(type,id){
 const x=assignment(id)
 if(type==='txTransfer'){
  const list=ownerPeople().filter(a=>a.id!==x.owner)
  return openBox('换人处理',row('原负责人',workWho(x))+hint('之前交回的内容会留着，旧链接和编号作废。新负责人只看到这件事和最新要求。')+
    (list.length?select('新负责人','owner',list.map(a=>[a.id,a.name+' · '+teamStat(a.id).open.length+' 件未完'])):hint(deskSay('还没有其他在岗员工。'))),type+':'+id,list.length?'换人并生成消息':'')
 }
 const renew=type==='txRenew'
 openBox(renew?'更新填写页':'撤回填写页',row('对应工作',x.title)+hint('旧链接和编号会作废。已经发出去的文字没法远程收回。'+(renew?'请把新消息发给对方。':'原记录保留。')),type+':'+id,renew?'生成新版':'确认撤回')
}
async function txAction(kind,a,z,node){
 const task=()=>byId(s.tasks,a)
 switch(kind){
 case 'txStaff':crewOpen('');break
 case 'txByTeam':crewByTeam=!crewByTeam;updateCrew('filter');break
 case 'txGroup':crewGroup=a;crewSearch='';crewFilter='open';$('crewQuery').value='';updateCrew('filter');break
 case 'txSelect':crewId=a;crewFilter=teamMember(a)?.left?'recent':'open';updateCrew('select');break
 case 'txMetric':crewFilter=a;updateCrew('metric');break
 case 'txManage':crewProfile(a);break
 case 'txNew':return ownerPeople().length?captureOne():openBox('先加同事',hint('写下名字就能把工作交给他，可以一次贴一串名字。')+b('加同事','oMates','mainBtn','plus'))
 case 'txGive':return captureOne('',a)
 case 'txQueue':return deskNav(a)
 case 'txChoose':return deskNav('avail',a)
 case 'txStage':dispatchTab=a;dispatchSearch='';$('dispatchQuery').value='';updateDispatch();break
 case 'txClearSearch':dispatchSearch='';if($('dispatchQuery')){$('dispatchQuery').value='';$('dispatchQuery').focus()}updateDispatch();break
 case 'txAssign':return assignmentForm(a)
 case 'txTask':return assignmentForm('',a)
 case 'txDetail':return workCard(a)
 case 'txFeedback':noteFormForWork();break
 case 'txPark':await save({type:'d-park',source:a});break
 case 'txImport':return receiptInbox(a)
 case 'txWait':if($('form').reportValidity())return txSubmit('txStore',a,'later',Object.fromEntries(new FormData($('form'))));break
 case 'txManual':{
  const el=$('form').elements,result=el.entry_result?.value||el.reply?.value||''
  const previous=receiptDraft?.id===a&&el.entry_result?receiptDraft.file:null
  return manualReturn(assignment(a),{blocked:z==='blocked',plain:true,answers:{result}},previous||el.binary?.files?.[0]||null,true)
 }
 case 'txPaste':{
  const text=await pasteText()
  if(typeof text==='string'&&text&&$('form')?.elements.reply){const el=$('form').elements.reply;el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}))}
  break
 }
 case 'txHint':attachHint(a,node);break
 case 'txText':return sendOut('task',a)
 case 'txFollow':return nudgeOut('task',a)
 case 'txCopy':return sendText(assignment(a),node)
 case 'txCopyDraft':{
  const el=$('changeMessage'),work=el.dataset.receipt,taskId=el.dataset.task,chase=!!el.dataset.chase,card=!!el.dataset.card,text=el.value
  if(!await handOver(el.value,node)){
   if(chase){offerManual('oNudged:'+(work?'work:'+work:'task:'+taskId),'复制好、发出去以后，点这里记一下');break}
   const x=work&&assignment(work),t=taskId&&s.tasks.find(v=>v.id===taskId)
   if(x&&x.status==='waiting'&&!x.sent)offerManual('oSentManual:work:'+work,'复制好、发出去以后，点这里记一下')
   else if(t&&!t.finished&&(!t.sent||needsResend(t)))offerManual('oSentManual:task:'+taskId,'复制好、发出去以后，点这里记一下')
   break
  }
  if(chase){
   await save({type:work?'d-nudge':'o-nudge',id:work||taskId,time:clockNow()})
   const said='已复制，请粘贴发送。今天催过，已经记下。'
   if(!card)break
   const x=work&&assignment(work)
   return x&&D.waitOf(x)?waitCard(x,said,text):ownerTask(work?x.task:taskId,said,{chase,text})
  }
  if(card){
   const x=work?assignment(work):byId(s.tasks,taskId),first=work?x.status==='waiting'&&!x.sent:!x.sent||needsResend(x)
   if(first)await markSent(work?'work':'task',work||taskId,true)
   return ownerTask(work?x.task:taskId,first?'已复制，并记成「已发出」。':'已复制，请粘贴发送。',{text})
  }
  if(work){const x=assignment(work);if(x.status==='waiting'&&!x.sent){await markSent('work',work,true);return sharePanel(assignment(work),false,[],'已复制，并记成「已发出」。没发出去的话，点「改回还没发」。',text)}}
  else if(taskId){const t=s.tasks.find(v=>v.id===taskId);if(t&&!t.finished&&(!t.sent||needsResend(t)))return markSent('task',taskId)}
  break
 }
 case 'txEdit':return directMessage('派活消息',taskMessage(task()),b(deskSay('让员工填结果'),'txTask:'+a,'plain','file-text'),'task:'+a)
 case 'txAccept':return acceptWork(a)
 case 'txBack':return acceptBack(a)
 case 'txTransfer':case 'txClose':case 'txRenew':return turnStatus(kind,a)
 case 'txFile':fileCard(a);break
 case 'txRefresh':return syncWork(true)
 case 'txDownload':{
  const x=assignment(a)
  const [rid,at]=String(z).split('.'),r=[x.submission,...x.history.map(y=>y.submission)].find(v=>v&&v.id===rid),f=D.files(r)[Number(at)||0]
  ensure(f,'这次交回没有附文件');const blob=await fileRead(f.id);ensure(blob,'无法打开附件')
  download(f.name,blob);break
 }
 case 'txPic':{
  const x=assignment(a),[rid,at]=String(z).split('.'),r=[x.submission,...x.history.map(y=>y.submission)].find(v=>v&&v.id===rid),f=D.files(r)[Number(at)||0]
  ensure(f&&imageType(f.name),'这张图已经不在了')
  return openSheet('<div class="preview">'+actualPhoto(f.id,imageType(f.name),deskSay('员工交回的原图'))+'</div><div class="dlgActions"><span class="spacer"></span>'+b('下载原图','txDownload:'+x.id+':'+z,'plain','download')+'</div>',{title:f.name})
 }
 }
}
async function txSubmit(kind,a,z,v){
 switch(kind){
 case 'txFeedback':{
  await save({...v,type:'d-note',priority:!!v.priority})
  const item=D.state(s).notes[0]
  if(view===8&&dispatchTab!=='avail')deskNav('avail')
  ownerToast('反馈已记下',b('现在派活','txAssign:note_'+item.id));break
 }
 case 'txAssign':{
  const requested=v.body.trim().split('\n')[0].slice(0,60)
  const title=v.title||(v.project&&!requested.includes(projectName(v.project))?cut(projectName(v.project)+' · '+requested,115):requested)
  const cited=citedIn(v.body,[...shownHints,...hintsFor(title+' '+v.body,v.project||'')])
  await save({...v,title,type:'d-send',source:a,task:z})
  preferredAssignee=''
  const item=D.state(s).work[0]
  await citeHints(cited)
  if(view===8){dispatchTab='waiting';dispatchSearch='';draw()}
  await sharePanel(item,true);break
 }
 case 'txBack':case 'txTransfer':case 'txRenew':{
  const wasReview=kind==='txBack'&&assignment(a).status==='review'
  await save({...v,id:a,type:({txBack:'d-back',txTransfer:'d-reassign',txRenew:'d-renew'})[kind]})
  if(wasReview){const x=assignment(a);await proposeFromReturn(x.task?'task:'+x.task:'work:'+a,v.body,'work:'+a);notice('已记下修改要求。退回理由放进了待确认，你点头后会记成经验')}
  await sharePanel(assignment(a),kind!=='txRenew');break
 }
 case 'txClose':await save({type:'d-close',id:a});break
 case 'txImport':await readReceipt(v,a);break
 case 'txStore':{
  const x=assignment(a),r=receiptDraft
  ensure(r&&r.id===x.id&&x.status==='waiting','这件事已经交回或撤回，请重新打开')
  if(!r.plain)ensure(D.code(x)===r.code&&D.canReceive(x,d),'派活单已经更新，请重新打开')
  const payload=r.plain?{type:'d-record',text:String(v.entry_result||'').trim(),blocked:r.blocked}:{...D.response(x.kind,{answers:Object.fromEntries(D.fields(x.kind,r.blocked).map(([key])=>[key,v['entry_'+key]])),blocked:r.blocked}),type:'d-reply',code:r.code}
  if(r.plain)ensure(payload.text,'贴上对方的原话')
  const picked=[].concat(r.file||v.binary||[]).filter(f=>f?.size)
  for(const file of picked)ensure(file.size<=8*1024*1024&&file.name.length<=170&&/\.(?:png|jpe?g|webp|pdf|dwg|dxf|blend|fbx|glb|obj|3dm|skp|zip|tif|txt)$/i.test(file.name),'请选择 8 MB 以内的图片、文档或其他常用文件')
  if(picked.length){payload.files=[];for(const file of picked)payload.files.push({id:await storeFile(file),name:file.name})}
  const acceptNow=!r.blocked&&z!=='later'
  await save({...payload,id:a,acceptNow})
  receiptDraft=null
  if(view===8){dispatchTab=acceptNow?'done':'review';dispatchSearch='';draw()}
  if(!acceptNow)return workCard(a)
  return settleNotice('已验收「'+cut(x.title,24)+'」',x.owner!=='self'?'work:'+a:'')
 }
 }
}
// After 验收: a lasting strip with 撤回 on the home page (MOB-8) and what was kept (UX-20).
function settleNotice(text,fb=''){
 const first=s.changes[0]
 justDone={text,key:first.id,settled:first.settled||'',fb}
 draw()
 ownerNotice(first.msg+(first.settled?'　'+first.settled:''),'撤回',()=>undoKey(first.id),'oUndoKey:'+first.id)
}
async function acceptWork(id){
 const x=assignment(id)
 await save({type:'d-accept',id})
 settleNotice('已验收「'+cut(x.title,24)+'」',x.owner!=='self'?'work:'+id:'')
}
function activeShare(){
 const el=$('changeMessage')
 return $('dlg').open&&el?.dataset.receipt&&el.value===el.defaultValue?el.dataset.receipt:''
}
// The chat and the box for it on the home page keep their own text through every redraw, so they do not hold back an update.
function isOpenEditor(){
 const at=document.activeElement
 return $('dlg').open&&!activeShare()||at?.matches('input,textarea,select,[contenteditable=true]')&&!at.closest?.('.chat,.chHome')
}
let doingSync=false
async function syncWork(force=false){
 if(!s||document.hidden||saving||doingSync)return
 if(!served){
  const next=today()
  if(d===next||isOpenEditor()||document.querySelector('dialog[open]'))return
  if(reportDate===d||reportDate>next)reportDate=next
  d=next;draw();return
 }
 if(!localSeat&&!token)return
 const rev=s.rev,k=space
 if(!force&&(Date.now()-visibleSync<1200||isOpenEditor()))return
 doingSync=true;visibleSync=Date.now()
 try{
  const metadata=await api('revision')
  if(metadata.rev===rev&&d===metadata.day){if(force===true)notice('已经是最新记录');return}
  const out=await api('state')
  if(saving||space!==k||s?.rev!==rev||isOpenEditor())return
  const watching=activeShare(),oldRound=watching?assignment(watching).round:null,before=new Set(D.inbox(s,d).review.map(a=>a.id))
  if(reportDate===d||reportDate>out.day)reportDate=out.day
  s=out.state;d=out.day;receiver=out.receiver;models=out.models;reviewSchedule=out.review;reviewBlocked=out.reviewBlocked;signal=''
  const fresh=D.inbox(s,d).review.filter(x=>!before.has(x.id))
  if(view===8&&fresh.length)dispatchTab='review'
  draw()
  if(watching){
   const target=D.state(s).work.find(x=>x.id===watching)
   if(!target)closeDialog()
   else if(!D.canReceive(target,d))return workCard(watching)
   else if(target.round!==oldRound)await sharePanel(target)
  }
  if(fresh.length)ownerToast('收到 '+fresh.length+' 份交回',b('查看','txQueue:review'))
  else if(force===true)notice('已更新')
 }catch{if(force===true)notice('暂时无法更新，请稍后再试')}finally{doingSync=false}
}
document.addEventListener('change',ev=>{
 if(ev.target.name==='owner'&&$('assignRepeat')&&$('form')?.dataset.form?.startsWith('txAssign'))$('assignRepeat').innerHTML=assignRepeat(ev.target.value,$('form').elements.body?.value||'')
 if(ev.target.name==='kind'&&$('dispatchFields'))$('dispatchFields').textContent=D.specs[ev.target.value].fields.filter(x=>!x[3]).map(x=>x[1]).join('、')
})
window.addEventListener('focus',()=>syncWork())
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncWork()})
window.addEventListener('pageshow',()=>syncWork())
setInterval(()=>{
 if(!s||document.hidden)return
 if(!served||d!==today()){syncWork();return}
 const daily=[0,9,10,13,14].includes(view)
 if((daily||[1,2,3,8].includes(view)||activeShare())&&(D.state(s).work.some(x=>x.status==='waiting')||daily&&Date.now()-visibleSync>=26000))syncWork()
},10000)
function methodReturns(id){
 const rows=D.state(s).work.filter(x=>x.version===id&&x.status==='done')
 return rows.length?bar(deskSay('参与试用的员工意见'))+rows.map(x=>b(workWho(x)+' · '+cut(x.submission.answers.result,52),'txDetail:'+x.id,'hit','clipboard-check')).join(''):''
}
const managerRoutes={0:'',1:'#projects',2:'#library',3:'#employees',8:'#dispatch',9:'#skills',10:'#skill-history'}
function lookAtRoute(){return Number(Object.keys(managerRoutes).find(k=>managerRoutes[k]===location.hash)||0)}
function initialDispatchTab(){
 const m=bagOfWork()
 return m.review.length?'review':m.avail.length?'avail':m.waiting.length?'waiting':'avail'
}
window.addEventListener('hashchange',()=>{
 if(!s||saving)return
 const id=lookAtRoute()
 if(id===8)deskNav();else if(id===3)crewOpen('');else if(id===9||id===10)slPage(id);else goto(id)
})
let hintTimer=0
document.addEventListener('input',ev=>{
 const f=$('form')
 if(!$('assignHints')||ev.target.name!=='body'||!f?.dataset.form.startsWith('txAssign'))return
 clearTimeout(hintTimer)
 hintTimer=setTimeout(()=>{
  if(!$('assignHints'))return
  const body=f.elements.body.value,list=hintsFor((f.elements.title?.value||'')+' '+body,f.elements.project?.value||'')
  $('assignHints').innerHTML=hintsBlock(list,'txHint',citedIn(body,list))
 },400)
})
