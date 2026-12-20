// The owner surface is derived from the existing ledger and does not need a model.
let expandedInbox=false,localSeat=false,entryDraft=null
const ownerStore=()=>Owner.memo(s)
const businessPhoto=(a)=>a.cover?projectPhoto(a):space==='demo'?photo(a.art):'<span class="plainCover" aria-hidden="true">'+ic('house')+'<i>'+h(cut(a.name,8))+'</i></span>'
const otherPerson=t=>t.owner!=='self'
const clockLabel=t=>t.appt?'约在'+realDate(t.appt):t.due?t.due<d?'逾期 '+Math.round((Date.parse(d)-Date.parse(t.due))/86400000)+' 天':realDate(t.due)+'到期':''
const mainStatus=t=>t.finished?'已完成':t.state==='待验收'?'等你验收':t.state==='受阻'?'进度受阻':t.owner==='self'?'你来决定':t.due&&t.due<d?'进度逾期':t.state==='待接单'?'待反馈':t.state
const ownerPeople=()=>s.people.filter(u=>!u.left)
const topSummary=t=>t.state==='待验收'?t.evidence:t.logs[0]?.body||t.description
const taskDesc=t=>{
 const text=topSummary(t)
 if(text===t.title)return otherPerson(t)?'还没有收到新的进展。':'办完后记下决定，也可以留到明天。'
 return text
}
function ownerNav(){
 const items=[[0,'今天','sun'],[1,'项目','folder-kanban'],[3,'员工','users-round'],[2,'设计库','library-big'],[9,'技能库','sparkles']]
 const selected=i=>view===i||i===3&&view===8||i===9&&(view===5||view===10)
 return '<div class="cap"><button class="brand" data-act="nav:0">'+logo+'<span>设计所工作台</span></button><nav aria-label="主菜单">'+items.map(([i,title,icon])=>b(title,'nav:'+i,'navbtn '+(selected(i)?'chosen':''),icon,selected(i)?'aria-current="page"':'')).join('')+'</nav><div class="utils">'+ib('搜索','search','search')+b(showcase?'体验版':space==='demo'?'演示数据':'我的设计所','oSpace','spaceBtn','chevron-down')+ib('设置','oSettings','settings-2')+'</div></div>'
}
function ownerItem(t){
 const urgent=t.state==='受阻'||t.due&&t.due<d,approve=t.state==='待验收',mine=!otherPerson(t)
 const color=approve?'olive':urgent?'coral':'clay'
 const key=approve?'clipboard-check':urgent?'circle-alert':'notebook-pen'
 const sub=[p(t.project).name,mine?'':u(t.owner).name,clockLabel(t)].filter(Boolean)
 const dispatch=D.forTask(s,t.id)
 const left=dispatch?b(dispatch.status==='review'?'验收回单':'查看分派','txDetail:'+dispatch.id,'doAccept','clipboard-check'):approve?(t.proof?b('查看交付','oProof:'+t.id,'lineAction','eye'):'')+b('验收通过','oAccept:'+t.id,'doAccept','check')+b('退回修改','oReturn:'+t.id,'quietAction'):mine?b('记下决定','oDone:'+t.id,'lineAction','pencil')+b('明天再看','oLater:'+t.id,'quietAction'):b(t.state==='待接单'?'复制微信派活':t.logs[0]?.action==='return'?'复制修改要求':'复制跟进消息',(t.state==='待接单'?'txText:':'txFollow:')+t.id,'lineAction','copy')+b('明天再看','oLater:'+t.id,'quietAction')
 return '<article class="ownerItem '+color+'"><div class="itemSign">'+ic(key)+'</div><div class="itemMain"><button class="readItem" data-act="taskInfo:'+t.id+'"><span class="statusLine"><b>'+mainStatus(t)+'</b><span>'+h(sub.join(' · '))+'</span></span><strong>'+h(t.title)+'</strong><span class="why">'+h(cut(taskDesc(t),approve?200:132))+'</span>'+ic('chevron-right')+'</button><div class="itemButtons">'+(approve&&t.evidence.length>200?b('查看完整交付','taskInfo:'+t.id,'lineAction','eye'):left)+'</div></div></article>'
}
function ownerProjectStrip(){
 const arr=live()
 if(!arr.length)return '<div class="projectEmpty">'+ic('folder-open')+'<h3>从手上的项目开始</h3>'+hint('只需填项目名。以后交代给谁、交了什么，都能在这里找回来。')+b('新建项目','newProject','mainBtn','plus')+'</div>'
 const active=D.ledger(s).tasks.filter(t=>!t.finished)
 return '<div class="ownerSection"><h2>进行中的项目 <span>'+arr.length+'</span></h2>'+b('全部项目','nav:1','subAction','arrow-right')+'</div><div class="managerProjects">'+arr.slice(0,4).map((a,i)=>{
  const t=active.filter(t=>t.project===a.id),waiting=t.filter(t=>t.state==='待验收'),blocked=t.filter(t=>t.state==='受阻')
  const line=blocked.length?blocked.length+' 件受阻':waiting.length?waiting.length+' 件待验收':t.length?t.length+' 件进行中':a.phase
  return '<button class="ownerProject '+(!i?'feature':'')+'" data-act="project:'+a.id+'">'+businessPhoto(a)+'<span class="identityProj"><strong>'+h(a.name)+'</strong><small>'+h([a.phase===line?'':a.phase,line].filter(Boolean).join(' · '))+'</small></span>'+ic('arrow-up-right')+'</button>'
 }).join('')+'</div>'
}
function ownerSummary(){
 const now=Owner.summary(s,d),daily=now.focus,show=expandedInbox?daily:daily.slice(0,4)
 const date=fmt(d)+'　星期'+wday(d).slice(1)
 const pendingFollow=P.followups(s,d).filter(x=>!D.state(s).work.some(t=>t.caseId===x.id&&D.live(t))),rollup=Owner.summary(D.ledger(s),d),days=rollup.recent
 if(!s.projects.length&&!D.state(s).work.some(x=>x.status!=='closed'))return firstProjectScreen(now)+boardSignal()
 const ready=true
 const needed=rollup.focus.length
 const title=needed?'今天有 <em>'+needed+'</em> 件事等你处理':ready?'今天没有待处理的事':'今天，从一个项目开始'
 const sub=days.length?'过去 7 天完成 '+days.length+' 件':'最近 7 天暂无完成记录'
 const late=days.filter(t=>t.due&&t.finished>t.due)
 
 return '<div class="ownerWelcome"><div><div class="dateLine">'+h(date)+'</div><h1>'+title+'</h1></div><div class="welcomeActions">'+b('今日简报','oBriefView','subAction','file-text')+(ready?b('交代工作','oEntry','mainBtn','plus'):b('新建项目','newProject','mainBtn','plus'))+'</div></div>'+
 '<div class="ownerBoard"><div class="focusPanel">'+boardSignal()+(show.length?'<div class="focusList">'+show.map(ownerItem).join('')+(daily.length>4?b(expandedInbox?'收起':'再看 '+(daily.length-4)+' 件','oMore','expandFocus','chevron-down'):'')+'</div>':
 '<div class="freeNow">'+ic('circle-check')+'<h2>'+(ready?(needed?'先看上方的工作分派':'等你处理的工作已经看完'):'把散落的安排放在一起')+'</h2><p>'+(ready?(needed?'跟进逾期工作，或核对员工回复。':'后续交付、延期和卡住的工作会自动出现在这里。'):'项目还没定也可以随手记。比如“周三去现场量餐厅尺寸”。')+'</p>'+b(ready?'查看所有工作':'先记一句话',ready?'oList:allTasks':'oEntry','plain',ready?'list':'notebook-pen')+'</div>')+
 (now.held.length||pendingFollow.length?'<div class="heldLine">'+(now.held.length?b('明天再看 · '+now.held.length,'oList:held','subAction','clock-3'):'')+(pendingFollow.length?b('等回访 · '+pendingFollow.length,'oList:follow','subAction','calendar-days'):'')+'</div>':'')+
 (ready?'<div class="followBar">'+b('全部工作','oList:allTasks','subAction','list')+b('随手记'+(now.jots.length?' · '+now.jots.length:''),'oList:jots','subAction','notebook-pen')+(now.next.length?b('约定 · '+now.next.length,'oList:next','subAction','calendar-days'):'')+'</div>':'')+
 '</div><aside class="officeSide">'+slHome()+ownerProjectStrip()+
 (ready?'<div class="resultsRibbon">'+b(sub,'oList:recent','recentStats','chevron-right')+'<p>'+h(late.length?late.length+' 件晚于截止日':'点开可查原始交付记录')+'</p></div>':'')+'</aside></div>'
}
function ownerSpace(){
 openBox('切换工作空间',hint(space==='demo'?'这里的人名和项目都是示例。切换后可以登记自己的项目，示例不会带过去。':'你的记录保存在这台工作站。切换空间不会删除数据。')+b(space==='demo'?'进入我的设计所':'看演示数据','swap','mainBtn','arrow-right'))
}
function ownerSettings(){
 openBox('设置与工具',row('当前空间',space==='demo'?'演示数据 · 和自己的记录分开保存':'我的设计所 · '+s.projects.length+' 个项目')+
 b(space==='demo'?'进入我的设计所':'查看演示数据','swap','hit','folder-open')+
 b('备份与接入说明','settings','hit','hard-drive')+b('导出文字台账','export','hit','download')+
 '<details class="professional"><summary>专业工具</summary>'+hint('给负责维护流程的人使用。日常派工与验收不需要在这里配置。')+
 b('管理专业方法与版本','skTab:0','hit','layers')+b('核实案例与反馈','skTab:1','hit','clipboard-check')+b('查看模型调用','skTab:2','hit','history')+
 b('评测与复盘配置','skTab:3','hit','settings-2')+b('详细日程与派工','oLegacy','hit','calendar-days')+'</details>')
}
function ownerList(kind){
 const ledger=D.ledger(s),data=Owner.summary(ledger,d),arr={allTasks:data.active,recent:data.recent,held:data.held,assigned:data.assigned,all:data.active.filter(otherPerson),finished:ledger.tasks.filter(t=>t.finished===d),next:data.next}[kind]
 const label={allTasks:'全部工作',recent:'过去 7 天完成的工作',held:'明天再看',assigned:'今天新交代的事',all:'员工在做的事',finished:'今天已办完',jots:'随手记',follow:'到期回访',next:'本周约定'}[kind]
 if(kind==='follow')return openBox(label,hint('这些是之前约好要回看结果的事项。')+P.followups(s,d).map(caseRow).join(''))
 if(kind==='jots')return openBox(label,b('交代工作','oEntry','mainBtn','plus')+bar('已记下')+(data.jots.map(x=>'<div class="jot">'+row(fmt(x.on)+(x.project?' · '+p(x.project).name:''),x.body)+toolsBar(b('转成任务','oJot:'+x.id,'plain','plus'),b('收起','oTidy:'+x.id,'link'))+'</div>').join('')||hint('随手记会留在这里。'))+'<details><summary>收起的记录</summary>'+ownerStore().jots.filter(x=>x.closed).map(x=>row(fmt(x.on),x.body)+(x.link?b('查看任务','taskInfo:'+x.link,'link'):b('放回','oTidy:'+x.id,'link'))).join('')+'</details>')
 if(kind==='held')return openBox(label,arr.map(t=>row(p(t.project).name,t.title)+b('放回今天','oBack:'+t.id,'link','undo-2')).join(''))
 openBox(label,(kind==='recent'?hint('按实际完成日计算，含今天。点开工作可查看交付或决定。'):'')+taskList(arr)+(kind==='allTasks'?'<details><summary>已办完</summary>'+taskList(ledger.tasks.filter(t=>t.finished))+'</details>':''),'','',true)
}
function captureOne(pid='',person='',memoId=''){
 const memo=memoId?byId(ownerStore().jots,memoId):null
 entryDraft={project:pid||memo?.project||'',owner:person,jot:memoId,locks:new Set()}
 const label=person?'交给'+u(person).name:pid?'给'+p(pid).name+'记一件事':memo?'转成任务':'交代工作或随手记'
 openBox(label,'<div class="simple-entry">'+area('要做什么','body',memo?.body||'',1200)+
 '<div id="entryPicks" '+(memo||pid||person?'':'hidden')+'>'+
 (live().length||ownerPeople().length?duo(select('项目','project',[['','公司事务'],...listP(true)],entryDraft.project),select('交给谁','owner',[['','只记下来'],...(live().length?[['self','我自己']]:[]),...ownerPeople().map(x=>[x.id,x.name+' · '+x.role])],person)):'')+
 '<div id="entryDate" hidden>'+field('截止日（可留空）','due','','date',10,false)+'</div></div>'+
 '<p id="entryHint" class="hint">写出人名、项目和日期，会自动帮你填好。也可以只记一句话。</p></div>','oEntry','记下来')
 const el=$('form').elements.body
 el.placeholder=space==='demo'?'例如，陈屿明天把西山庭院的餐厅图给我':'写下安排，或粘贴一句工作消息'
 refreshEntry();el.focus({preventScroll:true})
}
function refreshEntry(){
 const el=$('form');if(!el||el.dataset.form!=='oEntry')return
 const {body,project:pj,owner,due}=el.elements,parsed=Owner.infer(s,body.value,d)
 if(pj&&owner){
  if(!entryDraft.locks.has('project'))pj.value=entryDraft.project||parsed.project||''
  if(!entryDraft.locks.has('owner'))owner.value=entryDraft.owner||parsed.owner
  if(!entryDraft.locks.has('due'))due.value=parsed.due
 }
 for(const field of [pj,owner,due])if(field){el.studioFields?.update(field);el.studioFields?.entry(field)?.syncDate?.()}
 $('entryPicks').hidden=!body.value&&!entryDraft.project&&!entryDraft.owner&&!entryDraft.jot
 $('entryDate').hidden=!owner?.value
 const btn=el.querySelector('[type=submit]')
 btn.textContent=owner?.value?(owner.value==='self'?'加入我的待办':'记下并复制微信派活'):'记下来'
 const unbound=owner?.value&&owner.value!=='self'&&!pj?.value
 if(unbound)btn.textContent='生成并复制微信派活'
 const note=unbound?'记为公司事务，'+(due.value?'按上面的日期交回。':'默认明天交回，可改日期。'):!owner?'现在会先收进随手记。也可以从员工页添加同事。':owner.value&&!pj.value?'请选择项目或只做随手记。':owner.value?owner.value==='self'?'保存在你的待办。':'记下后可直接粘贴给'+u(owner.value).name+'，由你发送。':pj.value?'保存在项目动态和随手记，不会派给员工。':'只保存在随手记。选好项目和负责人就可以派活。'
 $('entryHint').textContent=(parsed.issue&&!entryDraft.locks.size?parsed.issue:'')+(body.value||entryDraft.project||entryDraft.owner||!live().length?note:'写出人名、项目和日期，会自动帮你填好。也可以只记一句话。')
}
function ownerToast(msg,buttons=''){
 const el=$('toast')
 clearTimeout(notice.timer);el.innerHTML='<span>'+h(msg)+'</span>'+buttons;el.hidden=false
 notice.timer=setTimeout(()=>{el.hidden=true},7400)
}
function followText(t,sendTask=false){
 const name=otherPerson(t)?u(t.owner).name+'，':''
 const due=t.due?'（'+realDate(t.due)+'）':''
 if(sendTask)return t.description.includes(p(t.project).name)?t.description:name+'「'+p(t.project).name+'」'+t.title+due+'，完成后把结果发我。'
 if(t.logs[0]?.action==='return')return name+'「'+p(t.project).name+'」'+t.title+'还需要调整。'+t.logs[0].body+'，改好后辛苦再发一版。'
 return name+'「'+p(t.project).name+'」'+t.title+'现在进展怎么样了？'+(t.state==='受阻'?'还差什么条件、预计什么时候可以继续？':'有需要我协调的地方吗？')
}
async function ownerCopy(id,sendTask){
 const t=byId(s.tasks,id),body=followText(t,sendTask)
 try{await navigator.clipboard.writeText(body);ownerToast('已复制，可以粘贴到微信。没有自动发送。')}catch{openBox('复制给'+u(t.owner).name,hint('长按或选中文字复制，工作台不会代发。')+'<textarea readonly>'+h(body)+'</textarea>');$('form').querySelector('textarea').select()}
}
function ownerTask(id){
 const t=byId(s.tasks,id),can=!p(t.project).closed,lt=Owner.validLater(s,t)
 const related=D.forTask(s,id)
 if(related&&related.status!=='waiting')return workCard(related.id)
 const back=otherPerson(t)&&!t.finished&&t.state!=='待验收'?toolsBar(regularCopy(t),t.state==='待接单'&&!related?b('改一下话术','txEdit:'+id,'link','pencil'):'',!related?b('让员工填结果','txTask:'+id,'link','file-text'):''):''
 const controls=t.finished?b('重新打开','progress:'+id+':1','plain','rotate-ccw'):
 t.state==='待验收'?b('验收通过','oAccept:'+id,'mainBtn','check')+b('退回修改','oReturn:'+id,'plain'):
 (otherPerson(t)?b('记录交付','oResult:'+id,'mainBtn','clipboard-check'):b('记下决定','oDone:'+id,'mainBtn','pencil'))+b('更新进展','oUpdate:'+id,'plain')
 const contact=/联系|预约|约时间|确认.*时间|确认.*日期/.test(t.title)&&!t.parent&&!t.appt&&!t.finished&&t.state!=='待验收'
 const prev=t.logs.find(l=>l.action==='return'&&!l.undone)
 openBox(t.title,'<div class="chips">'+chip(mainStatus(t))+chip(p(t.project).name)+chip(u(t.owner).name)+'</div>'+
 (t.proof?b('查看交付文件','oProof:'+id,'link','eye'):'')+
 (t.evidence?row(t.state==='待验收'?'交付内容':'最终结果',t.evidence):row('当前进展',topSummary(t)))+
 (prev&&prev!==t.logs[0]?row('上次退回的原因',prev.body):'')+
 (t.description!==topSummary(t)?row('最初交代',t.description):'')+
 (t.due||t.appt?row('时间',[t.due?'截止 '+fmt(t.due):'',t.appt?'已约 '+fmt(t.appt):''].filter(Boolean).join(' · ')):'')+
 (can?back+toolsBar(controls):'')+
 (can&&!t.finished?toolsBar(contact?b('已约好时间','book:'+id,'link','calendar-days'):'',lt?b('放回今天','oBack:'+id,'link','undo-2'):b('明天再看','oLater:'+id,'link','clock-3'),t.state!=='待验收'?b('改负责人或日期','progress:'+id+':1','link','pencil'):''):'')+
 '<details><summary>查看经过 · '+t.logs.length+' 条</summary>'+t.logs.map(l=>row(fmt(l.on)+' · '+u(l.owner).name+' · '+l.state+(l.undone?'（已撤回）':''),l.body+(l.evidence&&l.evidence!==l.body?' / '+l.evidence:''))).join('')+'</details>'+toolsBar(b('打开项目','project:'+t.project,'link','arrow-right'),b('完整记录','oFullTask:'+id,'link','history')))
}
function singleDecision(kind,id){
 const t=byId(s.tasks,id)
 const [title,prompt,button]={
 oReturn:['退回给'+u(t.owner).name,'哪里要改','记下修改要求'],
 oResult:['记录'+u(t.owner).name+'交来的结果','交了什么，或对应哪份文件','保存交付内容'],
 oUpdate:['更新进展','有什么变化','保存进展'],
 oDone:['记下决定','这件事怎么定的','记录并办完']
 }[kind]
 openBox(title,row(p(t.project).name,t.title)+(kind==='oReturn'?row('当前交付',t.evidence):'')+
 area(prompt,'body','',kind==='oReturn'?900:1200,kind!=='oResult')+(kind==='oResult'?fileInput() +hint('填一句结果或直接选文件，任选一种即可。文件自动归到本项目。'):'')+(kind==='oUpdate'?tick('blocked','这件事卡住了，需要我跟进','yes',t.state==='受阻'):'')+
 (kind==='oReturn'?hint('原交付和修改意见会一起保留。可复制给对方，不会自动发消息。'):''),
 kind+':'+id,button)
 $('form').elements.body.focus({preventScroll:true})
}
async function processDecision(type,id,body='',blocked=false,extra={}){
 if(saving)return
 await save({type,id,body,blocked,...extra})
 const first=s.changes[0]
 ownerToast(first.msg,(type==='o-return'?b('复制给对方','oCopy:'+id):'')+b('撤回','oUndo:'+id+':'+first.id))
}
function newSimpleProject(){
 openBox('新建项目',field('项目名称','name','','text',65)+formFold('补充客户要求（选填）',area('客户希望怎么做','brief','',1200,false),'notebook-pen'),'oProject','创建项目')
 $('form').elements.name.focus({preventScroll:true})
}
function plainLesson(t){
 openBox(t.title,row('当时的版本',t.earlier||'见工作记录')+row('为什么退回',t.reason)+row('最后通过的内容',t.result)+hint('来自「'+p(t.project).name+'」的工作记录，未自动推广到其他项目。')+b('查看这件事','taskInfo:'+t.id,'link','history'))
}
function dayBrief(){
 const ledger=D.ledger(s),a=Owner.summary(ledger,d)
 const all=ledger.tasks.filter(t=>t.finished===d)
 const text=[fmt(d)+' · 工作简报',...[[a.focus,'需要处理'],[all,'今天完成'],[a.assigned,'今天交代、还没完成'],[a.next,'近期约定']].flatMap(([arr,label])=>['',label+' '+arr.length+' 件',...arr.map(t=>projectName(t.project)+' / '+u(t.owner).name+' · '+t.title+(t.finished?' · '+cut(t.evidence,100):' · '+mainStatus(t)))])].join('\n')
 openBox('今日简报','<pre>'+h(text)+'</pre>'+toolsBar(b('复制简报','oBriefCopy','mainBtn','copy'),b('看其他日期','nav:4','link','calendar-days')),'','',true)
}
function ownerProjectPage(){
 const a=p(project),done=!!a.closed,all=D.ledger(s).tasks.filter(x=>x.project===a.id),pending=all.filter(x=>!x.finished),finished=all.filter(x=>x.finished)
 const mine=s.assets.filter(x=>x.project===a.id),linked=a.refs.map(id=>byId(s.assets,id)),jobs=s.jobs.filter(x=>x.project===a.id),notes=s.notes.filter(x=>x.project===a.id)
 const top='<div class="crumb">'+b('全部项目','nav:1','link','arrow-left')+b('项目设置','oProjectOptions:'+a.id,'subAction','settings-2')+'</div>'+
 '<div class="projectHero ownerDetail">'+businessPhoto(a)+'<div><div class="meta">'+h([done?'已交付':a.phase,a.type==='其他'?'':a.type,a.size?a.size+' ㎡':''].filter(Boolean).join(' · '))+'</div><h1>'+h(a.name)+'</h1>'+
 (a.brief||a.summary?'<p>'+h(cut(done?a.summary||a.brief:a.brief,130))+'</p>':'')+
 toolsBar(done?b('挑选本案资料','reuse:'+a.id,'mainBtn','layers'):b('交代工作','oEntry:'+a.id,'mainBtn','plus')+b('准备设计任务','oDesign:'+a.id,'plain','sparkles'))+'</div></div>'
 const tabs=pills([done?'交付回顾':'项目进展',['图纸与资料',mine.length+linked.length],'设计经验'],detailTab,'detailTab')
 const info=bar('关于这个项目')+
  row('负责人',u(a.owner).name)+(a.next&&!done?row('下一步',a.next):'')+(a.style?row('设计风格',a.style):'')+(a.palette?row('材料与光线',a.palette):'')+
  (a.brief?row('项目要求',a.brief):'')+(a.closed?row('交付日期',a.closed):'')+(a.summary?row('交付回顾',a.summary):'')+
  (!done?b('补充项目信息','editProject:'+a.id,'link','pencil'):'')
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
async function managerAction(kind,a,z){
 switch(kind){
  case 'oCalc':return plainCalculator(a)
  case 'oFullAsset':return assetFromSimple(a)
  case 'oMore':expandedInbox=!expandedInbox;draw();return
  case 'oSpace':return ownerSpace()
  case 'oSettings':return ownerSettings()
  case 'oEntry':return captureOne(a||'',z||'')
  case 'oJot':return captureOne('','',a)
  case 'oTidy':await save({type:'o-tidy',id:a});return ownerList('jots')
  case 'oList':return ownerList(a)
  case 'oLater':await save({type:'o-later',id:a});return ownerToast('明天再看，截止日不变',b('撤回','oBack:'+a))
  case 'oBack':return save({type:'o-later',id:a,reset:true})
  case 'oProof':return proofViewer(a)
  case 'oAccept':return processDecision('o-approve',a)
  case 'oReturn':case 'oResult':case 'oDone':case 'oUpdate':return singleDecision(kind,a)
  case 'oUndo':return save({type:'o-undo',id:a,key:z})
  case 'oCopy':return ownerCopy(a,false)
  case 'oCopyTask':return ownerCopy(a,true)
  case 'oBriefView':return dayBrief()
  case 'oBriefCopy':return copyText($('form').querySelector('pre').textContent)
  case 'oProjectOptions':return projectOptions(a)
  case 'oDeliver':return ownerDeliver(a)
  case 'oDesign':return ownerDesign(a)
  case 'oLesson':return plainLesson(byId(Owner.lessons(s),a))
  case 'oMethod':return slDetail(a)
  case 'oMethods':return openBox('设计经验',practiceShelf(),'','',true)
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
async function managerSubmit(key,a,v){
 switch(key){
  case 'oAsset':return submitSimpleAsset(v)
  case 'oProject':return save({...v,type:'o-project'},ev=>{view=1;project=ev.project;detailTab=0;pTab=0;window.scrollTo(0,0)})
  case 'oEntry':{
   if(!v.project&&v.owner&&v.owner!=='self'){
    await save({type:'d-send',kind:'task',owner:v.owner,project:'',title:cut(v.body.trim().split('\n')[0],68),body:v.body,due:v.due||shift(d,1),jot:entryDraft.jot})
    crewId=v.owner
    return sharePanel(D.state(s).work[0],true)
   }
   await save({type:'o-entry',project:v.project||'',owner:v.owner||'',body:v.body,due:v.owner?v.due||'':'',jot:entryDraft.jot})
   const item=s.changes[0]
   if(item.task&&item.owner!=='self'){
    crewId=item.owner;crewFilter='open'
    if(view===3)draw()
    const message=taskMessage(byId(s.tasks,item.task))
    directMessage('发给'+u(item.owner).name,message,b('让员工填结果','txTask:'+item.task,'plain','file-text'))
    return clipForOwner(message,'已复制，去微信粘贴给'+u(item.owner).name+'。',selClipboard())
   }
   ownerToast(item.msg,b('查看',item.task?'taskInfo:'+item.task:'oList:jots'))
   return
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
 (t.state==='待验收'?toolsBar(b('验收通过','oAccept:'+id,'mainBtn','check'),b('退回修改','oReturn:'+id,'plain')):''),'','',true)
}
function firstProjectScreen(data){
 return '<div class="startOwner"><div><div class="dateLine">'+h(fmt(d)+'　星期'+wday(d).slice(1))+'</div><h1>手上在做哪个项目？</h1><p>记下项目名，就能跟进谁在做、交了哪一稿。日常事务也可以直接派给员工。</p><form id="startStudio"><label>项目名称<input name="name" required maxlength="65" placeholder="比如，西山庭院" autocomplete="off"></label><button type="submit" class="mainBtn">创建项目'+ic('arrow-right')+'</button></form><div class="tools">'+b(ownerPeople().length?'直接派活':'先添加员工',ownerPeople().length?'txNew':'staffNew','link','users-round')+b('先记一句话','oEntry','link','notebook-pen')+(data.jots.length?b('随手记 · '+data.jots.length,'oList:jots','link','history'):'')+'</div></div><div class="quietScene">'+slHome()+photo(1)+'</div></div>'
}
document.addEventListener('submit',async event=>{
 if(event.target.id!=='startStudio')return
 event.preventDefault()
 if(saving)return
 try{await managerSubmit('oProject','',Object.fromEntries(new FormData(event.target)))}catch(err){showError(err)}
})
function simpleAsset(pid=''){
 const target=pid||s.projects[0]?.id
 if(!target)return newSimpleProject()
 const details=field('资料名称（默认用文件名）','title','','text',100,false)+
 duo(select('分类','kind',[['','按文件识别'],...kinds]),field('空间（选填）','room','','text',60,false))+
 select('可用范围','rights',[['禁止复用','仅限原项目'],['仅供参考','其他项目可查看'],['内部复用','其他项目可引用，允许用于设计任务']])+
 area('使用限制（选填）','avoid','',500,false)+hint('复用前请核实授权。只有允许用于设计任务的资料才进入模型输入。')
 openBox('添加设计资料',select('存入项目','project',listP(),target)+
 '<label class="upload">图纸、图片或模型<input type="file" name="binary" accept="'+fileTypes+'"></label>'+
 area('设计做法或备注','body','',1600,false)+
 hint('文件或文字填一项就能保存，默认只留在本项目。')+
 formFold('名称、分类和复用范围',details,'layers')+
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
