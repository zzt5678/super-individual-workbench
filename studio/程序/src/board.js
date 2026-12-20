let preferredAssignee='',receiptDraft=null,visibleSync=0
const bagOfWork=()=>D.inbox(s,d)
const assignment=id=>D.lookup(s,id)
const typeName=k=>D.specs[k].label
const boardLabels={avail:'待分派',waiting:'等回复',review:'待验收',done:'已收好',parked:'已收起',closed:'已撤回'}
const deskNav=(tab='',pref='')=>{
 const box=bagOfWork()
 preferredAssignee=pref
 dispatchTab=tab||(box.review.length?'review':box.avail.length?'avail':box.waiting.length?'waiting':'avail')
 dispatchSearch='';goto(8)
}
function boardSignal(){
 const box=bagOfWork(),open=box.avail.length+box.review.length+box.waiting.length
 const x=box.review[0]||box.late[0]||box.avail[0]||box.waiting[0]
 const focus=box.review.length?'review':box.late.length?'waiting':box.avail.length?'avail':'waiting'
 if(!open)return '<div class="readySignal">'+b('工作分派','txQueue','subAction','layers')+b('记反馈','txFeedback','subAction','plus')+'</div>'
 const caption=[box.avail.length?box.avail.length+' 待分派':'',box.waiting.length?box.waiting.length+' 等回复'+(box.late.length?'（'+box.late.length+' 逾期）':''):'',box.review.length?box.review.length+' 需处理':''].filter(Boolean).join(' · ')
 const mode=focus==='avail'
 return '<aside class="workSignal"><button class="sigOpen" data-act="txQueue:'+focus+'"><span class="sigIcon">'+ic(focus==='review'?'clipboard-check':'layers')+'</span><span><b>工作分派 <small>'+h(caption)+'</small></b><span>'+h(mode?cut(x.title,36):cardOwner(x.owner)+' · '+cut(x.title,30))+'</span></span></button>'+
 b(mode?'派活':focus==='review'?'看回复':'查看',mode?'txAssign:'+x.key:'txDetail:'+x.id,'sigDo',mode?'arrow-right':'chevron-right')+'</aside>'
}
function queuePage(){
 const r=bagOfWork()
 const title=preferredAssignee?'派给'+cardOwner(preferredAssignee):'工作分派'
 const intro=preferredAssignee?'选一件事，这次会默认交给'+cardOwner(preferredAssignee)+'。':'反馈、返工和缺资料的项目集中在这里。派出后，等结果回来再看。'
 return '<div class="crewHead">'+head(title,(r.waiting.length?b('收回单','txImport','plain','clipboard-check'):'')+b('记一条反馈','txFeedback','plain','notebook-pen')+b('新派工作','txAssign','mainBtn','plus'),intro)+crewTabs(true)+'</div>'+
 '<div class="queueFilter"><div id="queueChoices">'+queueChoices(r)+'</div><div class="crewSearch">'+ic('search')+'<input id="dispatchQuery" aria-label="搜索分派记录" type="search" value="'+h(dispatchSearch)+'" placeholder="工作、员工或项目"></div></div>'+
 '<div id="queueBody">'+queueBody(r)+'</div>'
}
function queueChoices(r){
 return '<div class="queuePills">'+Object.keys(boardLabels).filter(k=>!['parked','closed'].includes(k)||r[k].length||dispatchTab===k).map(k=>'<button class="queuePill" aria-pressed="'+(k===dispatchTab)+'" data-act="txStage:'+k+'">'+boardLabels[k]+'<span>'+r[k].length+'</span></button>').join('')+'</div>'
}
function updateDispatch(){
 if(!$('queueBody'))return
 const r=bagOfWork()
 $('queueChoices').innerHTML=queueChoices(r);$('queueBody').innerHTML=queueBody(r);hydrate($('queueBody'))
}
function queueBody(r){
 const waiting=dispatchTab==='waiting',reviewing=dispatchTab==='review',park=dispatchTab==='parked',fresh=dispatchTab==='avail'||park
 const arr=r[dispatchTab].filter(x=>matches(dispatchSearch,x.title,x.body,projectName(x.project),x.owner?cardOwner(x.owner):'',x.from||'',typeName(x.kind)))
 const empty={avail:'现在没有堆积的反馈。以后有返工、待核实体验或缺少资料时，会出现在这里。',waiting:'准备好的工作单会留在这里，直到对方交回。',review:'还没收到需要验收的结果。',done:'验收后可在这里回看处理结果。',parked:'没有收起的反馈。',closed:'没有撤回的工作。'}
 const quick=waiting?'<div class="pasteBar"><span>'+ic('clipboard-list')+'员工已经发回消息了？</span>'+b('粘贴或导入回单','txImport','lineAction','arrow-down-to-line')+'</div>':''
 return quick+(arr.length?'<div class="assignRows">'+arr.map((x,i)=>queueRow(x,i,fresh,park)).join('')+'</div>':blank(dispatchSearch?'没找到对应工作。':empty[dispatchTab]))+
 '<details class="finePrint"><summary>这些工作从哪来？</summary>'+hint('待分派包含你记下的反馈、未核实的经验、已验收的返工、新做法和缺文件的可复用资料。发出后不重复列出。可以收起不重要的条目，不删除原记录。')+hint('收到员工回复后由老板确认。提交次数不等于完成，验收后才计入。反馈不会自行变成全公司规则。')+'</details>'
}
function queueRow(x,i,fresh,park){
 const info=D.specs[x.kind],user=teamMember(fresh?(preferredAssignee||x.suggest):x.owner),actor=user?user.name:'待选员工'
 const expired=!fresh&&x.status==='waiting'&&x.expires<d
 const date=fresh?fmt(x.on)+' 记录':x.finished?fmt(x.finished):x.closed?fmt(x.closed):(x.due<d?'逾期 · ':'')+fmt(x.due)+'到期'
 const buttonAct=fresh?'txAssign:'+x.key:'txDetail:'+x.id
 const desc=fresh?x.from:x.status==='blocked'?'员工遇到困难':x.status==='review'?x.submission.via:x.status==='done'?'已验收':x.status==='closed'?'已撤回':expired?'填写页过期':x.correct?'待补充':'等待回复'
 const cta=park?b('放回','txPark:'+x.key,'lineAction','undo-2'):fresh?b('派活',buttonAct,'workButton solid','arrow-right'):x.status==='waiting'&&!expired?b('复制派活','txCopy:'+x.id,'workButton copyWe','copy'):b(x.status==='review'?'验收结果':x.status==='blocked'?'帮他处理':expired?'更新填写页':x.status==='closed'?'看记录':'看结果',buttonAct,'workButton'+(x.status==='review'?' solid':''),'arrow-right')
 return '<article class="dispatchRow" style="--row:'+Math.min(i,6)+'"><button class="sourceOpen" data-act="'+h(buttonAct)+'"><span class="kindStamp kind-'+x.kind+'">'+ic(info.icon)+'</span><span class="sourceName"><small>'+(x.priority?'<b>优先</b>':'')+h(info.label+'　/　'+projectName(x.project))+'</small><strong>'+h(cut(x.title,64))+'</strong><span>'+h(desc+' · '+date)+'</span></span></button>'+
 '<div class="assignPerson">'+(user?memberPhoto(user,'mini'):'')+'<span><small>'+h(fresh?'建议交给':'负责人')+'</small><b>'+h(actor)+'</b></span></div><div class="assignButtons">'+cta+(fresh&&!park?b('收起','txPark:'+x.key,'parkAction','','aria-label="收起 '+h(cut(x.title,15))+'"'):!fresh&&x.status==='waiting'?ib('查看回单 '+cut(x.title,15),buttonAct,'chevron-right'):'')+'</div></article>'
}
function assignmentForm(source='',taskId='',pref=''){
 const task=taskId?byId(s.tasks,taskId):null
 const prior=task?D.forTask(s,task.id):null
 if(prior)return workCard(prior.id)
 const src=source?byId(D.sources(s,d).map(x=>({...x,id:x.key})),source):null
 const people=ownerPeople()
 if(!people.length)return openBox('先添加一位员工',hint('填一个名字就可以派活。')+toolsBar(b('添加员工','staffNew','mainBtn','user-plus'),b('从员工群导入','import','plain','users-round')))
 const purpose=task?'task':src?.kind||'task'
 const owner=task?.owner||pref||preferredAssignee||src?.suggest||(people.length===1?people[0].id:'')
 const due=task?.due&&task.due>=d?task.due:shift(d,1)
 const hasTarget=task||src
 const intro=task?'回单保存在原工作下。'+(task.due?'原截止日为 '+fmt(task.due)+'。':''):src?'内部记录不会附在填写页上。':''
 const body=src?.body||task?.description||''
 const rawTitle=src?.title?.replaceAll('「','“').replaceAll('」','”')||task?.title||''
 const title=hasTarget?.project&&!rawTitle.includes(projectName(hasTarget.project))?cut(projectName(hasTarget.project)+' · '+rawTitle,115):rawTitle
 const fullRows=people.map(a=>[a.id,a.name+' · '+teamStat(a.id).open.length+' 件未完'])
 openBox(task?'让员工填结果':src?'派活 · '+typeName(src.kind):'派一件工作',
 (src?.context?'<details><summary>查看内部记录（不随单附上）</summary>'+hint(src.context)+'</details>':'')+
 (hasTarget?'<div class="srcMeta">'+h(projectName(hasTarget.project))+' · '+h(src?.from||'已有工作')+'</div>':'')+
 (!hasTarget?select('想收到什么','kind',[['task','工作结果'],['feedback','客户反馈'],['improve','改进建议'],['asset','整理好的资料']],purpose):'')+
 duo(task?row('交给谁',cardOwner(task.owner)):select('交给谁','owner',[['','请选择员工'],...fullRows],owner),hasTarget?field(task?'回单什么时候交':'什么时候交','due',due,'date',10):select('关联项目','project',[['','公司事务'],...listP()]))+
 (!hasTarget?'<div class="dateInline">'+field('什么时候交','due',due,'date',10)+'</div>':'')+
 (hasTarget?field('发给员工的标题','title',title,'text',120):'')+
 area('发给员工的要求','body',body,1500)+
 '<div class="askSource"><span>'+ic('clipboard-check')+'员工会填什么</span><small id="dispatchFields">'+h(D.specs[purpose].fields.filter(x=>!x[3]).map(x=>x[1]).join('、'))+'</small></div>'+
 hint(intro+(showcase?'生成后可以切换到员工视角，体验交回结果。':'复制后请粘贴到对话中发送。')),
 'txAssign:'+source+':'+taskId,showcase?'生成派活单':'生成并复制派活消息')
 $('form').elements.body.placeholder='例如，整理本周收到的客户意见，说明哪些已经解决。'
 $('form').elements.due.min=d
}
function noteFormForWork(){
 openBox('记一条反馈',area('客户或同事怎么说','body','',1000)+select('要做什么','kind',[['feedback','核实反馈'],['improve','改进做法'],['asset','整理资料']])+select('关联项目（选填）','project',[['','公司事务'],...listP()])+tick('priority','优先处理')+hint('保存后可以直接派活。'),'txFeedback','放进待分派')
 $('form').elements.body.focus({preventScroll:true})
}
function getFieldLink(x){
 if(!served||!receiver?.active||!D.canReceive(x,d))return Promise.resolve(null)
 return api('receipt-link',{id:x.id})
}
function localReplyLink(info){
 if(!info)return ''
 const url=new URL(info.url)
 ensure(url.protocol==='https:'||url.protocol==='http:'&&url.hostname==='127.0.0.1','填写页地址不可用')
 return '<a href="'+h(url.href)+'" class="workButton deskLink" target="_blank" rel="noopener noreferrer">'+ic('external-link')+(info.external?'打开填写页':'在本机打开填写页')+'</a>'
}
async function sendText(x,button){
 if(!D.canReceive(x,d))return workCard(x.id)
 const info=receiver?.external?await getFieldLink(x):null
 return clipForOwner(D.broadcast(s,x,info?.external?info.url:''),'已复制，请粘贴发送给'+cardOwner(x.owner)+'。',button)
}
function fileCard(id){
 const x=assignment(id);ensure(D.canReceive(x,d),'填写页已失效，请先更新')
 download('工作回单-'+D.code(x)+'.html',new Blob([ticketPage(D.exposed(x))],{type:'text/html;charset=utf-8'}))
}
async function sharePanel(x,autocopy=false){
 let info
 try{info=await getFieldLink(x)}catch{info=null}
 const online=!!info?.external
 if(showcase)autocopy=false
 const message=D.broadcast(s,x,online?info.url:'')
 openBox('交给'+cardOwner(x.owner),'<div class="shareTop">'+memberPhoto(u(x.owner))+'<div><strong>'+h(x.title)+'</strong><small>'+h(fmt(x.due)+'前 · '+typeName(x.kind)+' · '+D.code(x))+'</small></div></div>'+
 (showcase?demoNextStep(x):'')+
 '<label>派活消息<textarea id="changeMessage" rows="6" maxlength="5000">'+h(message)+'</textarea></label>'+
 toolsBar(b('复制派活消息','txCopyDraft','mainBtn','copy'),b('收回单','txImport:'+x.id,'plain','clipboard-check'))+
 '<div id="clipHint" role="status" class="hint">'+(showcase?'可复制体验文案，不会代发消息。':autocopy?'正在复制…':'复制后请粘贴到对话中发送。')+'</div>'+
 (showcase?'':'<div class="shipFile"><strong>'+(online?'员工可打开消息里的专属填写页':'员工在另一台设备？')+'</strong>'+
 hint(online?'本轮提交一次后关闭。请只发给指定员工。':'消息里已附回单格式，员工直接回复消息即可。想用单独网页，就把下面的文件一并发给他。对方在浏览器打开，填完复制回复或下载回单发回。')+
 toolsBar(b('下载员工填写页','txFile:'+x.id,'plain','arrow-down-to-line'),localReplyLink(info))+
 (!online?hint('消息里不含本机地址。收到文字回复或回单文件后，点「收回单」。'):'')+'</div>')+
 '<details><summary>更换负责人或撤回</summary>'+manageButtons(x)+'</details>','','',true)
 $('changeMessage').dataset.receipt=x.id
 if(autocopy)await clipForOwner(message,'已复制，请粘贴到对话中发送。',selClipboard())
}
const selClipboard=()=>$('form')?.querySelector('[data-act="txCopyDraft"]')
function manageButtons(x){
 return toolsBar(b('换人处理','txTransfer:'+x.id,'link','users-round'),...(x.status==='waiting'?[b('更新填写页','txRenew:'+x.id,'link','refresh-cw'),b('撤回本单','txClose:'+x.id,'link','undo-2')]:[]))
}
function responseRows(x,r){
 const fields=D.fields(x.kind,r.blocked).filter(([k])=>r.answers[k]).map(([k,label])=>row(label,r.answers[k])).join('')
 if(!r.file)return fields
 const type=imageType(r.filename)
 const preview=type?'<div class="receiptPreview">'+actualPhoto(r.file,type,'员工交回的图片')+'</div>':''
 return fields+preview+toolsBar(b('下载 '+r.filename,'txDownload:'+x.id+':'+r.id,'link fileDownload','download'))
}
function workCard(id){
 const x=assignment(id),r=x.submission
 if(D.canReceive(x,d))return sharePanel(x)
 const prior=x.history||[]
 openBox(x.title,'<div class="chips">'+chip(D.stage(x))+chip(cardOwner(x.owner))+chip(projectName(x.project))+'</div>'+row('当初交代',x.body)+(x.correct?row('补充要求',x.correct):'')+
 (r?bar(r.blocked?'遇到的困难':'交回的内容')+hint(fmt(r.on)+' · '+r.via+' · '+D.code(x)+'。请核对实际交付人和依据。')+responseRows(x,r):'')+
 (x.status==='review'?toolsBar(b('验收并保存','txAccept:'+id,'mainBtn','check'),b('退回补充','txBack:'+id,'plain','undo-2'))+hint('保留原始回复和来源。不会自动发布新做法。'):x.status==='blocked'?toolsBar(b('给出下一步','txBack:'+id,'mainBtn','arrow-right'),b('换人处理','txTransfer:'+id,'plain','users-round')):x.status==='waiting'?hint('本轮填写页已过期。更新后原链接无法再提交。')+manageButtons(x):'')+
 (x.status==='done'&&x.project&&!x.task&&!x.caseId?b('用于整理项目做法','skSource:returned_'+x.id,'link','layers'):'')+
 (x.caseId?b('查看原反馈','skCase:'+x.caseId,'link','notebook-pen'):'')+
 ((x.asset||x.sourceAsset)?toolsBar(x.sourceAsset?b('查看原资料','asset:'+x.sourceAsset,'plain','layers'):'',x.asset?b('查看归档资料','asset:'+x.asset,'plain','folder-open'):''):'')+
 (prior.length?'<details><summary>以前的回单 · '+prior.length+'</summary>'+prior.map(a=>bar('第 '+a.round+' 次 · '+cardOwner(a.owner))+responseRows(x,a.submission)).join('')+'</details>':'')+
 '<details><summary>处理经过</summary>'+x.events.map(e=>row(fmt(e.on)+' · '+e.action,e.note||e.action)).join('')+'</details>','','',true)
}
function acceptBack(id){
 const x=assignment(id)
 openBox(x.status==='blocked'?'给'+cardOwner(x.owner)+'下一步建议':'退回补充',row('员工原话',D.brief(x))+area('需要补什么，或接下来怎么做','body','',800)+hint('旧回单会保留，只接受新一轮回复。'),'txBack:'+id,'更新并复制消息')
}
function receiptInbox(id=''){
 const x=id?assignment(id):null
 openBox('收回单',(x?row(cardOwner(x.owner)+' · '+D.code(x),x.title):hint('粘贴员工回复或导入回单。有编号会自动匹配，没有编号也可以直接贴原话。'))+
 area('粘贴员工回复','reply','',10000,false)+
 (!x?'<div id="receiptChoice" hidden>'+select('没有回单编号，选一下是哪件事','which',[['','请选择工作'],...bagOfWork().waiting.filter(t=>D.canReceive(t,d)).map(t=>[t.id,cardOwner(t.owner)+' · '+cut(t.title,44)])])+'</div>':'')+
 '<label>或者导入回单文件<input type="file" accept=".json" name="receipt"></label>'+
 (x?b('对方没有按格式回复？直接记下','txManual:'+id,'link','pencil'):'')+
 hint('下一步可以先核对，确认后才会记录。'),'txImport:'+id,'预览回复')
 const el=$('form').elements.reply
 if(!x)el.addEventListener('input',()=>{$('receiptChoice').hidden=!D.isPlain(el.value)})
 el.focus({preventScroll:true})
}
function manualReturn(x,reply=null,file=null){
 const fields=D.fields(x.kind,!!reply?.blocked)
 receiptDraft={file,id:x.id,code:D.code(x),blocked:!!reply?.blocked}
 openBox('核对'+cardOwner(x.owner)+'的回单',row('对应工作',x.title)+hint('核对员工和原话。需要先看附件时，选「稍后验收」。')+
 fields.map(([key,label,,optional])=>area(label+(optional?'（选填）':''),'entry_'+key,reply?.answers?.[key]||'',1200,!optional)).join('')+
 (file?row('附带文件',file.name):'<label>附回单文件（选填，最多 8 MB）<input type="file" name="binary" accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.obj,.dwg,.dxf,.blend,.glb,.fbx,.skp"></label>')+
 '<div id="inlineFile" class="receiptPreview" hidden></div>'+
 (reply?.answers&&!reply.plain?'':b(receiptDraft.blocked?'返回普通回复':'对方遇到困难','txManual:'+x.id+(receiptDraft.blocked?'':':blocked'),'link','circle-alert')),
 'txStore:'+x.id,receiptDraft.blocked?'记下困难':'验收并保存',true)
 const slot=$('inlineFile'),input=$('form').elements.binary
 let shown=null
 const preview=current=>{
  slot.replaceChildren();slot.hidden=true;shown=current
  if(!current?.size||current.size>8*1024*1024||!imageType(current.name))return
  const img=document.createElement('img'),reader=new FileReader()
  img.alt='回单图片预览'
  reader.onload=()=>{
   if(!slot.isConnected||current!==shown)return
   img.onerror=()=>{slot.textContent='暂时无法预览，请核对原文件。'}
   img.src=String(reader.result);slot.append(img);slot.hidden=false
  }
  reader.readAsDataURL(new Blob([current],{type:imageType(current.name)}))
 }
 if(input)input.addEventListener('change',()=>preview(input.files[0]))
 if(file)preview(file)
 if(!receiptDraft.blocked)$('form').querySelector('.actions button[type=submit]').insertAdjacentHTML('beforebegin',b('稍后验收','txWait:'+x.id,'plain'))
}
async function readReceipt(v,id){
 let text=v.reply?.trim()||'',file=null
 if(v.receipt?.size){
  ensure(!text,'请选择文字或文件其中一种');ensure(v.receipt.size<=12*1024*1024,'回单过大')
  text=await v.receipt.text()
 }
 if(!v.receipt?.size&&D.isPlain(text)){
  ensure(id||v.which,'选一下这句话对应的工作')
  const x=assignment(id||v.which)
  return manualReturn(x,D.plain(x,text,d))
 }
 ensure(text.trim(),'请粘贴员工回复，或选择回单文件')
 let data=null
 if(text.trimStart().startsWith('{')){try{data=JSON.parse(text)}catch{throw Error('回单不是可识别的格式')}}
 const code=data?.code||text.match(/【回单 ([A-Z0-9-]+)】/)?.[1]
 const list=D.state(s).work.filter(x=>D.code(x)===code&&(!id||x.id===id))
 ensure(list.length===1&&D.canReceive(list[0],d),'没有对应的待收回单，请检查编号、是否换人、过期或已提交')
 const x=list[0],parsed=D.parseReply(data?JSON.stringify({...data,attachment:null}):text,x)
 if(data?.attachment){
  const a=data.attachment
  ensure(typeof a.filename==='string'&&a.filename.length<=170&&typeof a.base64==='string'&&a.base64.length<11500000&&/\.(?:jpg|jpeg|png|webp|txt|pdf|obj|dxf|dwg|blend|glb|fbx|skp)$/i.test(a.filename),'附件类型或大小不符')
  let bytes;try{bytes=Uint8Array.from(atob(a.base64),c=>c.charCodeAt(0))}catch{throw Error('附件不完整')}
  ensure(bytes.length&&bytes.length<=8*1024*1024,'附件应小于 8 MB')
  file=new File([bytes],a.filename,{type:'application/octet-stream'})
 }
 manualReturn(x,parsed,file)
}
function assetReceipts(id){
 const related=D.state(s).work.filter(x=>x.status!=='closed'&&(x.sourceAsset===id||x.asset===id))
 const missing=bagOfWork().avail.find(item=>item.asset===id)
 if(!related.length&&!missing)return ''
 const results=related.map(x=>{
  const partner=x.asset===id?x.sourceAsset:x.asset
  const action=partner?b(x.asset===id?'查看原资料':'查看补交资料','asset:'+partner,'plain','layers'):''
  return toolsBar(b(cardOwner(x.owner)+' · '+D.stage(x)+' · 查看回单','txDetail:'+x.id,'link','clipboard-check'),action)
 }).join('')
 return bar('员工补充记录')+results+(missing?b('请员工补齐资料','txAssign:'+missing.key,'plain','users-round'):'')
}
function storedMethods(pid){
 const arr=D.state(s).work.filter(x=>!x.task&&x.status==='done'&&(!pid||x.project===pid))
 return arr.length?bar('员工整理的结果')+arr.map(x=>b(typeName(x.kind)+' · '+cut(x.title,42),'txDetail:'+x.id,'hit',D.specs[x.kind].icon)).join(''):''
}
function turnStatus(type,id){
 const x=assignment(id)
 if(type==='txTransfer'){
  const list=ownerPeople().filter(a=>a.id!==x.owner)
  return openBox('换人处理',row('原负责人',cardOwner(x.owner))+hint('之前的回单保留，旧链接与回单编号失效。新负责人只看到本项工作和最新要求。')+
    (list.length?select('新负责人','owner',list.map(a=>[a.id,a.name+' · '+teamStat(a.id).open.length+' 件未完'])):hint('还没有其他在岗员工。')),type+':'+id,list.length?'换人并复制新要求':'')
 }
 const renew=type==='txRenew'
 openBox(renew?'更新填写页':'撤回填写页',row('对应工作',x.title)+hint('旧链接和回单编号将失效。已经发出去的文件或文字不能被远程收回。'+(renew?'请把新的编号发给对方。':'原记录保留。')),type+':'+id,renew?'生成新版':'确认撤回')
}
async function txAction(kind,a,z,node){
 const task=()=>byId(s.tasks,a)
 switch(kind){
 case 'txStaff':crewOpen('');break
 case 'txGroup':crewGroup=a;crewSearch='';crewFilter='open';$('crewQuery').value='';updateCrew('filter');break
 case 'txSelect':crewId=a;crewFilter=teamMember(a)?.left?'recent':'open';updateCrew('select');break
 case 'txMetric':crewFilter=a;updateCrew('metric');break
 case 'txManage':crewProfile(a);break
 case 'txNew':return ownerPeople().length?(live().length?captureOne():assignmentForm()):openBox('先添加员工',hint('登记姓名后即可把工作交给他。')+b('添加员工','staffNew','mainBtn','plus'))
 case 'txGive':return live().length?captureOne('',a):assignmentForm('','',a)
 case 'txQueue':return deskNav(a)
 case 'txChoose':return deskNav('avail',a)
 case 'txStage':dispatchTab=a;dispatchSearch='';$('dispatchQuery').value='';updateDispatch();break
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
  return manualReturn(assignment(a),{blocked:z==='blocked',plain:true,answers:{result}},previous||el.binary?.files?.[0]||null)
 }
 case 'txText':case 'txFollow':await clipForOwner(taskMessage(task(),kind==='txFollow'),'已复制，请粘贴发送给'+u(task().owner).name+'。',node);break
 case 'txCopy':return sendText(assignment(a),node)
 case 'txCopyDraft':return clipForOwner($('changeMessage').value,'已复制，请粘贴到对话中发送。',node)
 case 'txEdit':return directMessage('派活消息',taskMessage(task()),b('让员工填结果','txTask:'+a,'plain','file-text'))
 case 'txAccept':await save({type:'d-accept',id:a});ownerToast('验收通过，已留存结果',b('查看','txDetail:'+a));break
 case 'txBack':return acceptBack(a)
 case 'txTransfer':case 'txClose':case 'txRenew':return turnStatus(kind,a)
 case 'txFile':fileCard(a);break
 case 'txRefresh':return syncWork(true)
 case 'txDownload':{
  const x=assignment(a)
  const r=[x.submission,...x.history.map(y=>y.submission)].find(v=>v&&v.id===z)
  ensure(r?.file,'该回单未附文件');const blob=await fileRead(r.file);ensure(blob,'无法打开附件')
  download(r.filename,blob);break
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
  await save({...v,title,type:'d-send',source:a,task:z})
  preferredAssignee=''
  const item=D.state(s).work[0]
  if(view===8){dispatchTab='waiting';dispatchSearch='';draw()}
  await sharePanel(item,true);break
 }
 case 'txBack':case 'txTransfer':case 'txRenew':{
  await save({...v,id:a,type:({txBack:'d-back',txTransfer:'d-reassign',txRenew:'d-renew'})[kind]})
  await sharePanel(assignment(a),kind!=='txRenew');break
 }
 case 'txClose':await save({type:'d-close',id:a});break
 case 'txImport':await readReceipt(v,a);break
 case 'txStore':{
  const x=assignment(a),r=receiptDraft
  ensure(r&&r.id===x.id&&D.code(x)===r.code&&D.canReceive(x,d),'回单已更新，请重新打开')
  const answers=Object.fromEntries(D.fields(x.kind,r.blocked).map(([key])=>[key,v['entry_'+key]]))
  const payload=D.response(x.kind,{answers,blocked:r.blocked})
  const file=r.file||v.binary
  if(file?.size){
   ensure(file.size<=8*1024*1024&&file.name.length<=170&&/\.(?:png|jpe?g|webp|pdf|txt|obj|dwg|dxf|blend|glb|fbx|skp)$/i.test(file.name),'请选择 8 MB 以内的图片、文档或设计文件')
   payload.file=await storeFile(file);payload.filename=file.name
  }
  const acceptNow=!r.blocked&&z!=='later'
  await save({...payload,id:a,type:'d-reply',code:r.code,acceptNow})
  receiptDraft=null
  if(view===8){dispatchTab=acceptNow?'done':'review';dispatchSearch='';draw()}
  if(!acceptNow)workCard(a);else ownerToast('回单已经验收，已保留处理结果',b('查看','txDetail:'+a));break
 }
 }
}
function activeShare(){
 const el=$('changeMessage')
 return $('dlg').open&&el?.dataset.receipt&&el.value===el.defaultValue?el.dataset.receipt:''
}
function isOpenEditor(){return $('dlg').open&&!activeShare()||document.activeElement?.matches('input,textarea,select,[contenteditable=true]')||$('startStudio')?.elements?.name?.value}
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
  if(metadata.rev===rev&&d===metadata.day){if(force)notice('已经是最新记录');return}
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
  if(fresh.length)ownerToast('收到 '+fresh.length+' 份回单',b('查看','txQueue:review'))
  else if(force)notice('已更新')
 }catch{if(force)notice('暂时无法更新，请稍后再试')}finally{doingSync=false}
}
document.addEventListener('change',ev=>{
 if(ev.target.name==='kind'&&$('dispatchFields'))$('dispatchFields').textContent=D.specs[ev.target.value].fields.filter(x=>!x[3]).map(x=>x[1]).join('、')
})
window.addEventListener('focus',()=>syncWork())
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncWork()})
window.addEventListener('pageshow',()=>syncWork())
setInterval(()=>{
 if(!s||document.hidden)return
 if(!served||d!==today()){syncWork();return}
 const daily=[0,9,10].includes(view)
 if((daily||[1,2,3,8].includes(view)||activeShare())&&(D.state(s).work.some(x=>x.status==='waiting')||daily&&Date.now()-visibleSync>=26000))syncWork()
},10000)
function methodReturns(id){
 const rows=D.state(s).work.filter(x=>x.version===id&&x.status==='done')
 return rows.length?bar('参与试用的员工意见')+rows.map(x=>b(cardOwner(x.owner)+' · '+cut(x.submission.answers.result,52),'txDetail:'+x.id,'hit','clipboard-check')).join(''):''
}
const managerRoutes={0:'',1:'#projects',2:'#library',3:'#employees',8:'#dispatch',9:'#skills',10:'#skill-history'}
function lookAtRoute(){return Number(Object.keys(managerRoutes).find(k=>managerRoutes[k]===location.hash)||0)}
function initialDispatchTab(){
 const m=bagOfWork()
 return m.review.length?'review':m.avail.length?'avail':m.waiting.length?'waiting':'avail'
}
function reflectRoute(){
 if(!served&&!showcase)return
 const route=managerRoutes[view]||''
 if(location.hash!==route)try{history.replaceState(null,'',location.pathname+location.search+route)}catch{if(!showcase)throw Error('页面地址没有更新。')}
}
window.addEventListener('hashchange',()=>{
 if(!s||saving)return
 const id=lookAtRoute()
 if(id===8)deskNav();else if(id===3)crewOpen('');else if(id===9||id===10)slPage(id);else goto(id)
})
