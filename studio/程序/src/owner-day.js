// The home page and the main menu of every edition.
// All numbers are links into existing work, people, projects and knowledge records.
const DayView=(()=>{
 // Words of the installed industry pack; an answer without one of them falls back to the plain word.
 const prefs=()=>{const v=globalThis.deskPrefs||{};return {project:v.project||'项目',library:v.library||'资料库',staff:v.staff||'员工'}}
 const title=()=>prefs().project
 const chat=()=>typeof BossChat==='undefined'?null:BossChat
 const key=()=>space+'|'+d
 let cached=null,ui={key:''}
 function reset(){
  cached=null
  ui={key:key(),tab:'all',team:'all',more:false,assets:'docs'}
 }
 function snapshot(){
  if(ui.key!==key())reset()
  if(!cached||cached.source!==s||cached.rev!==s.rev){
   cached={source:s,rev:s.rev,data:OwnerDay.collect(s,d)}
  }
  return cached.data
 }
 const button=(act,content,cls='',extra='')=>'<button type="button" class="'+cls+'" data-act="'+h(act)+'" '+extra+'>'+content+'</button>'
 const more=(action,label='全部')=>button(action,h(label)+ic('chevron-right'),'dyMore')
 const num=n=>'<span class="dyCount">'+n+'</span>'
 const label=(v,cls='')=>'<span class="dyStatus '+cls+'">'+h(v)+'</span>'
 const heading=(name,value,actions)=>'<div class="dyHeading"><h2>'+h(name)+(value===null?'':num(value))+'</h2><div class="dyTools">'+actions+'</div></div>'
 function plain(headline,action,name){
  return '<div class="dyZero"><span>'+h(headline)+'</span>'+b(name,action,'dyAction','plus')+'</div>'
 }
 const shown=()=>!!(chat()?chat().visible():false)
 // Which menu entry a page belongs to: the library is part of 公司资产, the two detail lists of the lessons stay under 经验库.
 const pageOf=v=>v===2?14:v===5||v===10?9:v===6||v===7?1:v
 const places=(terms=prefs())=>[[0,'今天','sun','nav:0'],[13,'日程','calendar-days','co:calendar'],[8,'派活','send','txQueue'],[1,terms.project,'folder-kanban','nav:1'],[3,terms.staff,'users-round','nav:3'],[14,'公司资产','archive','co:ledgers'],[9,'经验库','book-open','nav:9']]
 function menu(){
  const row=(icon,name,action,now)=>button(action,ic(icon)+'<span>'+h(name)+'</span>'+ic('chevron-right'),'dyMenuRow'+(now?' isHere':''),now?'aria-current="page"':'')
  const here=project?1:pageOf(view)
  openBox('更多','<div class="dyMenu">'+places().slice(3).map(([i,name,icon,action])=>row(icon,name,action,here===i)).join('')+'</div><div class="dyMenu">'+
   row('search','搜索','search')+(space==='demo'&&showcase?'':row('layout-grid',space==='demo'?'返回我的工作台':'工作台与示例',space==='demo'?'swap':'oSpace'))+row('settings-2','设置','oSettings',view===11)+'</div>')
 }
 function mast(){
  const data=view===0&&!project?snapshot():null
  const count=(data?data.home:D.home(s,d)).badges.dispatch
  const terms=prefs()
  const here=project?1:pageOf(view)
  const entry=([i,name,icon,action],more='')=>{
   const chosen=here===i
   const mark=i===8&&count?'<span class="count pip" aria-label="'+count+' 条要处理">'+count+'</span>':''
   return button(action,ic(icon)+'<span class="dyNavName">'+h(name)+'</span>'+mark,'navbtn'+(chosen?' chosen':'')+more,chosen?'aria-current="page"':'')
  }
  // A phone holds five places: the rest of the menu is one tap further, and the assistant sits in the middle under the thumb.
  const [today,plan,work,...rest]=places(terms)
  const helper=button('day:help',(chat()?.icon||ic('message-circle'))+'<span class="dyNavName">助手</span>','navbtn dyThumb dyMidThumb'+(view===12?' chosen':''),'aria-label="打开助手" data-chat-door aria-expanded="'+shown()+'"')
  const other=rest.some(([i])=>i===here)||view===11
  const items=entry(today)+entry(plan)+helper+entry(work)+rest.map(x=>entry(x,' dyWide')).join('')+
   button('day:menu',ic('layout-grid')+'<span class="dyNavName">更多</span>','navbtn dyThumb'+(other?' chosen':''),'aria-label="更多页面"'+(other?' aria-current="page"':''))
  const mod=typeof submitKeys==='function'?submitKeys():'',keys=k=>mod?'（'+mod+(mod==='Ctrl'?'+':'')+k+'）':''
  // On a wide screen the menu stands at the side and these carry their names; in the bar on top only the picture shows.
  const tool=(name,action,icon,cls='',hint='',now=false)=>button(action,ic(icon)+'<span class="dyToolName">'+h(name)+'</span>'+(hint?'<kbd>'+h(hint)+'</kbd>':''),'icon dyTool '+cls+(now?' chosen':''),'aria-label="'+h(name)+'" title="'+h(name+(hint?'（'+hint+'）':''))+'"'+(now?' aria-current="page"':''))
  const tools=tool('搜索','search','search','dySearch',mod?mod+(mod==='Ctrl'?'+':'')+'K':'')+(space==='demo'?b(showcase?'示例数据':'返回我的工作台',showcase?'oSpace':'swap','dyDemo',showcase?'info':'arrow-left'):tool('工作台与示例','oSpace','layout-grid','dySpace'))+
   tool('设置','oSettings','settings-2','dySettings','',view===11)+
   button('day:help',(chat()?.icon||ic('message-circle'))+'<span>助手</span>','dyHelp','aria-label="打开助手" title="助手'+keys('J')+'" data-chat-door aria-expanded="'+shown()+'"')
  const name=space==='demo'?'示例公司':brand.name||'老板工作台'
  const logoMark=space==='demo'?logo:firmMark()
  return '<div class="cap dyCap">'+button('nav:0',logoMark+'<span>'+h(name)+'</span>','brand','title="'+h(name)+'"')+'<nav aria-label="主菜单">'+items+'</nav><div class="utils">'+tools+'</div></div>'
 }
 function top(x){
  const when=fmt(d)+' 星期'+wday(d).slice(1)
  const label=space==='private'&&globalThis.ownerAddress?globalThis.ownerAddress+'，今天的安排':'今天的安排'
  const actions=(x.empty&&!showcase?b('查看示例','swap','dyGhost','layout-grid'):b('今日简报','day:brief','dyGhost','file-text'))+
   (x.home.counts.waiting||x.home.counts.blocked?b('记交回','txImport','dyGhost','clipboard-check'):'')+
   b('交代工作','oEntry','dyPrimary','plus')
  return '<div class="dyTop"><div class="dyTitle"><h1>'+h(label)+'</h1><time datetime="'+h(d)+'">'+h(when)+'</time></div><div class="dyActions">'+actions+'</div></div>'
 }
 const separator=(parts)=>parts.filter(Boolean).map(h).join('<i aria-hidden="true">·</i>')
 const relative=t=>t===d?'今天':t===shift(d,1)?'明天':t===shift(d,-1)?'昨天':fmt(t)
 function date(t){
  if(!t.due)return ''
  if(t.due<d)return '逾期 '+Math.round((Date.parse(d)-Date.parse(t.due))/864e5)+' 天'
  return relative(t.due)+'截止'
 }
 function focusRow(t){
  const review=t.section==='review',risk=t.section==='blocked',todo=t.kind==='todo'
  const who=t.owner==='self'?'':t.who||s.people.find(u=>u.id===t.owner)?.name||''
  const state=review?'待验收':risk?(t.state==='受阻'?'受阻':'逾期'):'我来办'
  const act=t.work?'txDetail:'+t.work:todo?'day:todo:'+t.id:'taskInfo:'+t.id
  const name=review?'验收':risk?'查看':'处理'
  const note=separator([t.projectName,who,date(t)||(!t.projectName&&!who?'我的待办':'')])
  const icon=review?'clipboard-check':risk?'circle-alert':'notebook-pen'
  const mark='<span class="dyFlag '+(review?'isReview':risk?'isRisk':'isMine')+'">'+ic(icon)+h(state)+'</span>'
  const field=button(act,mark+'<span class="dySubject"><strong>'+h(t.title)+'</strong><small>'+note+'</small></span>','dyRead','title="'+h(t.title)+'"')
  return '<li class="dyRow" data-key="day-'+h(t.ref)+'">'+field+
   (todo?b('办完了','oTodo:'+t.id,'dyAction','check'):button(act,h(name)+ic('chevron-right'),'dyGo','aria-label="'+h(name+' '+t.title)+'"'))+'</li>'
 }
 function focus(x){
  const c=x.home.counts
  const groups=[['all','全部',x.focus],['blocked','受阻或逾期',x.home.sections.blocked],['review','待验收',x.home.sections.review],['decide','我来办',x.home.sections.decide]]
  const active=groups.find(([id])=>ui.tab===id)
  const list=ui.tab==='all'?x.focus:x.focus.filter(t=>t.section===ui.tab)
  const filters='<div class="dyTabs" role="group" aria-label="按事项状态筛选">'+groups.map(([id,name,items])=>button('day:tab:'+id,h(name)+'<b>'+items.length+'</b>','dyTab','aria-pressed="'+(ui.tab===id)+'"')).join('')+'</div>'
  const shown=ui.more?list:list.slice(0,4)
  const head=heading('待我处理',c.title,(x.focus.length?ib('记个待办','day:note','plus','dyAdd'):'')+more('day:all','全部工作'))
  const intro=c.inbox?button('oInbox',ic('bell')+'<span>有 '+c.inbox+' 条提议待确认</span>'+ic('chevron-right'),'dyBanner'):''
  let body='<ul class="dyFocusList">'+shown.map(focusRow).join('')+'</ul>'
  if(!list.length)body='<div class="dyClear"><strong>'+h(ui.tab!=='all'?'没有'+active[1]+'的事项':x.empty?'今天还没安排工作':x.doneToday.length?'今天已办完 '+x.doneToday.length+' 件事':'暂时没有需要处理的事')+'</strong>'+
    (ui.tab!=='all'?b('查看全部','day:tab:all','dyAction'):b('记个待办','day:note','dyAction','notebook-pen'))+'</div>'
  if(list.length>4)body+=b(ui.more?'收起':'展开余下 '+(list.length-4)+' 件','day:more','dyExpand','chevron-down')
  const track=c.waiting?button('oList:owed','<span>等交回</span><b>'+c.waiting+'</b>'+(c.unsent?'<small>'+c.unsent+' 未发</small>':'')+(c.poke?'<small>'+c.poke+' 该催</small>':'')+ic('chevron-right'),'dyFollowLink'):''
  const assign=c.avail?button('txQueue:avail','<span>待分派</span><b>'+c.avail+'</b>'+ic('chevron-right'),'dyFollowLink'):''
  const finished=button('day:finished','<span>今天办完</span><b>'+x.doneToday.length+'</b>'+ic('chevron-right'),'dyFollowLink')
  return '<section class="dyPanel dyFocus" aria-label="待我处理">'+head+(x.focus.length||ui.tab!=='all'?filters:'')+intro+body+'<div class="dyFollow">'+track+assign+finished+'</div></section>'
 }
 function person(row){
  const a=row.person
  const chip=row.block?label(row.block+' 受阻','isRisk'):row.late?label(row.late+' 逾期','isRisk'):row.review?label(row.review+' 待验收','isReview'):row.today?label('今天到期','isSoon'):row.unsent?label(row.unsent+' 待发','isSoon'):row.active.length?label('进行中','isNormal'):label('无待办')
  const job=row.active[0]?.title||a.role||''
  const details=[a.name,job,'今日新派 '+row.assigned+' 件','未完 '+row.active.length+' 件','近 30 天完成 '+row.recent+' 件'].filter(Boolean).join('，')
  return button('day:person:'+a.id,'<span class="dyId">'+memberPhoto(a)+'<span class="dyWho"><strong>'+h(a.name)+'</strong>'+(job?'<small>'+h(job)+'</small>':'')+'</span></span>'+chip+'<span class="dyGiven">'+row.assigned+'</span><span>'+row.active.length+'</span><span>'+row.recent+'</span>','dyPerson','aria-label="'+h(details)+'" title="'+h(details)+'"')
 }
 function staff(x){
  if(!x.teamRisk.length)ui.team='all'
  const team=ui.team==='risk'?x.teamRisk:x.people
  const filter=x.teamRisk.length||ui.team==='risk'?button('day:risk','需跟进 '+x.teamRisk.length,'dyRiskFilter','aria-pressed="'+(ui.team==='risk')+'"'):''
  const head=heading(prefs().staff+'状态',x.people.length,filter+more('nav:3'))
  const rows='<div class="dyCrewHead"><span>在岗</span><span>进度</span><span class="dyGiven">今日新派</span><span>未完</span><span>近 30 天完成</span></div>'+team.slice(0,5).map(person).join('')
  const tail=team.length>5?b('查看全部 '+team.length+' 人','day:staff','dyExpand','users-round'):''
  return '<section class="dyPanel dyCrew" aria-label="'+h(prefs().staff)+'状态">'+head+(team.length?rows+tail:x.people.length?b('目前没有需要跟进的人 · 查看全部','day:risk','dyExpand'):plain('还没添加'+prefs().staff,'oMates','添加'+prefs().staff))+'</section>'
 }
 const projectStatus=g=>g.block?label('受阻 '+g.block,'isRisk'):g.late?label('逾期 '+g.late,'isRisk'):g.review?label('待验收 '+g.review,'isReview'):g.today?label('今天到期','isSoon'):g.active.length?label('进行中','isNormal'):label('暂无待办')
 function projectRow(g,quiet){
  const a=g.project,total=g.done+g.active.length
  const lead=g.active[0],owner=lead&&lead.owner!=='self'&&s.people.find(t=>t.id===lead.owner)?.name
  const line=lead?[owner,lead.title].filter(Boolean).join(' / '):a.next||'暂无待办'
  const progress=total?'<span class="dyBar"><span style="width:'+Math.round(g.done*100/total)+'%"></span></span><small>完成 '+g.done+' / '+total+'</small>':'<small>未安排任务</small>'
  const thumb=a.cover||space==='demo'?businessPhoto(a):'<span class="dyInitial">'+h(Array.from(a.name)[0]||'')+'</span>'
  return button('project:'+a.id,'<span class="dyCover">'+thumb+'</span><span class="dySubject"><strong>'+h(a.name)+'</strong><small>'+h(line)+'</small></span><span class="dyProgress">'+progress+'</span>'+(quiet&&!g.risks&&!g.today?label(quiet+' 天未更新','isSoon'):projectStatus(g))+ic('chevron-right'),'dyProject','title="'+h(a.name+' · '+line)+'"')
 }
 function projects(x){
  const quiet=new Map(quietProjects(s,d).map(z=>[z.id,z.days]))
  const tools=ib('新建'+title(),'newProject','plus','dyAdd')+more('day:live','全部')
  return '<section class="dyPanel dyProjects" aria-label="进行中的'+h(title())+'">'+heading('进行中的'+title(),x.projects.length,tools)+(x.projects.length?x.projects.slice(0,4).map(row=>projectRow(row,quiet.get(row.project.id))).join(''):plain('还没有进行中的'+title(),'newProject','新建'+title()))+'</section>'
 }
 function assets(x){
  const rows={docs:[prefs().library,x.docs.length,'library-big','nav:2'],lessons:['经验库',x.skills.count,'book-open','slLibrary'],delivered:[ended('已交付'),x.finished.length,'archive','day:closed']}
  const active=ui.assets
  const bar=Object.entries(rows).map(([k,[caption,n,icon]])=>button('day:asset:'+k,'<span>'+ic(icon)+h(caption)+'</span><b>'+n+'</b>','dyAssetTab','aria-pressed="'+(k===active)+'"')).join('')
  const list=active==='docs'?x.docs.slice(0,2).map(a=>({name:a.title,meta:[assetKind(s,a.kind),a.ver?'v'+a.ver:''].filter(Boolean).join(' · '),icon:a.kind==='模型'?'box':/图/.test(a.kind)?'file-image':'file-text',act:'asset:'+a.id})):
   active==='lessons'?x.skills.recent.map(e=>({name:e.title,meta:e.status,icon:'book-open',act:slOpenAct(e)})):
   x.finished.slice(0,2).map(a=>({name:a.name,meta:a.closedUnknown?ended('已交付'):String(a.closed).slice(0,10),icon:'archive',act:'project:'+a.id}))
  const add=active==='docs'?(s.projects.length?'assetNew':'slNote'):active==='lessons'?'slNote':'day:live'
  const action=active==='docs'?(s.projects.length?'添加资料':'记一条经验'):active==='lessons'?'记经验':'看进行中的'+title()
  const recent=list.slice(0,2).map(r=>button(r.act,ic(r.icon)+'<span>'+h(r.name)+'</span><small>'+h(r.meta)+'</small>'+ic('chevron-right'),'dyAssetRow','title="'+h(r.name)+'"')).join('')
  const empty=list.length?'':'<div class="dyAssetEmpty">'+b(action,add,'dyAction',add==='day:live'?'folder-open':'plus')+'</div>'
  const head=heading('公司资产',null,more(rows[active][3],'查看'+rows[active][0]))
  return '<section class="dyPanel dyAssets" aria-label="公司资产">'+head+'<div class="dyAssetBar" role="group" aria-label="切换资产类型">'+bar+'</div>'+recent+empty+'</section>'
 }
 function dueCases(){
  if(!s.practice?.cases)return []
  const assigned=new Set(D.state(s).work.filter(D.live).map(w=>w.caseId))
  return Practice.followups(s,d).filter(t=>!assigned.has(t.id))
 }
 function tail(x){
  const h=x.home.counts
  const due=dueCases()
  const row=(txt,k,act,icon)=>button(act,ic(icon)+'<span>'+txt+'</span><b>'+k+'</b>','dyMinor')
  const actions=[row('随手记',x.notes.length,'day:notes','notebook-pen'),row('近 7 天办完',x.recently.length,'day:recent','check-check')]
  // Only what was agreed for a piece of work. The calendar has its own place, so an empty count here would deny it.
  if(x.day.next.length)actions.push(row('近期约定',x.day.next.length,'oList:next','calendar-days'))
  if(x.upcoming.length)actions.push(row('接下来',x.upcoming.length,'day:upcoming','clock-3'))
  if(h.held)actions.push(row('明天再看',h.held,'oList:held','history'))
  if(due.length)actions.push(row('待回访',due.length,'day:follow','bell'))
  const history=undoList(s).slice(0,5)
  return '<div class="dyTail">'+actions.join('')+b('详细日程','co:calendar','dyMinor','calendar-days')+'</div>'+(history.length?'<details class="dyHistory"><summary>最近操作</summary>'+recentOps(history,'').replace('<h2></h2>','')+'</details>':'')
 }
 function page(){
  const x=snapshot()
  if(!ui.pinned)ui.assets=x.docs.length?'docs':x.skills.count?'lessons':x.finished.length?'delivered':'docs'
  // The day and the box for the assistant on top. Below, his own work on the left; the calendar, what runs out, and the people on the right.
  const co=typeof CompanyUI==='undefined'?null:CompanyUI
  const day=[co?.homeAgenda?.(),co?.homeAlerts?.()].filter(Boolean).map(html=>'<div class="dyPanel dyAgenda">'+html+'</div>').join('')
  return '<div class="ownerDay">'+top(x)+(chat()?chat().home():'')+justDoneStrip()+'<div class="dyGrid"><div class="dyMain">'+focus(x)+projects(x)+'</div><div class="dySide">'+day+staff(x)+assets(x)+'</div></div>'+tail(x)+'</div>'
 }
 function info(id){
  const item=Owner.summary(s,d).todos.find(t=>t.id===id)
  if(!item)return notice('待办已更新')
  openBox('我的待办',row('内容',item.body)+row('截止',item.due?fmt(item.due):'未设置')+toolsBar(b('办完了','day:done:'+id,'mainBtn','check'),b('挪到明天','day:tomorrow:'+id,'plain','calendar-days'),b('改日期','day:date:'+id,'plain'),b('转成任务','oJot:'+id,'plain','plus')))
 }
 // Moving it writes the line again with the new day and closes the old one, as the assistant does; both can be undone.
 function moved(id,due){
  const item=Owner.summary(s,d).todos.find(t=>t.id===id);if(!item){notice('待办已更新');return null}
  return {type:'o-entry',owner:'self',body:item.body,due:due||'',...(item.title?{title:item.title}:{}),...(item.project?{project:item.project}:{}),jot:id}
 }
 function dateBox(id){
  const item=Owner.summary(s,d).todos.find(t=>t.id===id);if(!item)return notice('待办已更新')
  openBox('改日期',row('内容',item.title||item.body)+field('哪天办（空着就是不限日期）','due',item.due||'','date',10,false),'dayMove:'+id,'改好了')
 }
 function personalRow(t,done=false){
  return button(done?'day:past:'+t.id:'day:todo:'+t.id,ic(done?'circle-check':'notebook-pen')+'<span>'+h(t.title||t.body)+'</span><small>'+h(done?relative(t.finished)+' 完成':date(t)||'没有截止日')+'</small>','dyPersonal')
 }
 function list(what){
  const x=snapshot()
  if(what==='notes'){
   const lines=x.notes.map(t=>'<div class="jot">'+row(fmt(t.on),t.body)+toolsBar(b('转成任务','oJot:'+t.id,'plain','plus'),b('收起','oTidy:'+t.id,'link'))+'</div>').join('')
   return openBox('随手记',(lines||hint('还没有随手记。'))+toolsBar(b('记一件事','oEntry','mainBtn','plus'),b('查看全部记录','oList:jots','link','history')))
  }
  if(what==='all'){
   const open=x.ledger.filter(t=>!t.finished)
   const records=x.ledger.filter(t=>t.finished)
   const count=open.length+x.day.todos.length
   return openBox('全部工作',toolsBar(b('记个待办','day:note','plain','plus'),b('交代工作','oEntry','mainBtn','plus'))+bar('未办完 · '+count)+
    x.day.todos.map(t=>personalRow(t)).join('')+(open.length?taskList(open):count?'':hint('没有未办完的工作。'))+
    '<details><summary>已办完 · '+(records.length+x.resolved.length)+'</summary>'+x.resolved.map(t=>personalRow(t,true)).join('')+(records.length?taskList(records):'')+'</details>'+
    (Owner.voided(s).length?b('已作废 · '+Owner.voided(s).length,'oList:voided','link','archive'):''))
  }
  const finished=what==='finished'?x.doneToday:x.recently
  return openBox((what==='finished'?'今天办完':'近 7 天办完')+' · '+finished.length,finished.length?
   finished.map(t=>t.jot?personalRow(t,true):button(t.order?'txDetail:'+t.order:'taskInfo:'+t.id,
    ic('circle-check')+'<span>'+h(t.title)+'</span><small>'+separator([t.who||s.people.find(p=>p.id===t.owner)?.name,relative(t.finished)])+'</small>','dyPersonal')).join(''):hint('还没有办完的记录。'))
 }
 function note(){
  openBox('记个待办',area('内容','body','',1000)+field('截止日期（选填）','due','','date',10,false),'dayTodo','记下来')
 }
 function brief(){
  const x=snapshot(),c=x.home.counts
  const lines=[fmt(d)+' '+wday(d)+' · 工作简报','待我处理 '+c.title+' 件，等交回 '+c.waiting+' 件，今天办完 '+x.doneToday.length+' 件。']
  if(typeof Company!=='undefined'){
   const today=(Company.agenda(s,d,d,d)[0]?.items||[]).filter(e=>e.kind==='event'),near=Company.alerts(s,d,{once:true}).filter(e=>e.kind==='entry')
   if(today.length)lines.push('','今天的日程',...today.map(e=>[e.start?e.start+(e.end?'-'+e.end:''):'全天',e.title,e.place].filter(Boolean).join(' / ')))
   // He copies this into a chat with his people, so what a contract is worth stays out.
   if(near.length)lines.push('','快到期',...near.slice(0,8).map(e=>e.plain),...(near.length>8?['还有 '+(near.length-8)+' 条，见公司资产']:[]))
  }
  for(const [group,caption] of [['blocked','受阻或逾期'],['review','待验收'],['decide','我来办']]){
   const arr=x.focus.filter(t=>t.section===group)
   if(arr.length)lines.push('',caption+' · '+arr.length,...arr.map(t=>[t.title,t.who||s.people.find(u=>u.id===t.owner)?.name,t.projectName,date(t)].filter(Boolean).join(' / ')))
  }
  if(x.teamRisk.length)lines.push('','需要跟进',...x.teamRisk.map(g=>g.person.name+' · '+g.active[0].title))
  if(x.home.owed.length)lines.push('','等交回',...x.home.owed.map(t=>[t.ownerName,t.title,t.note].filter(Boolean).join(' / ')))
  if(x.doneToday.length)lines.push('','今天办完',...x.doneToday.map(t=>t.title))
  if(c.inbox)lines.push('','另有 '+c.inbox+' 条提议待确认')
  openBox('今日简报','<pre class="dyBrief">'+h(lines.join('\n'))+'</pre>'+toolsBar(b('复制简报','oBriefCopy','mainBtn','copy'))+briefExtra())
 }
 function act(which,arg){
  switch(which){
   case 'work':return managerAction('oEntry')
   case 'menu':return menu()
   case 'help':return sheetShown()?BossChat.open({}):BossChat.toggle()
   case 'settings':return Settings.open('look')
   case 'project':return BossChat.open(arg?{focus:'project:'+arg}:{})
   case 'brief':return brief()
   case 'finished':case 'recent':case 'all':case 'notes':return list(which)
   case 'past':{
    const t=snapshot().resolved.find(t=>t.id===arg)
    if(t)return openBox('已办完的待办',row('内容',t.body)+row('办完日期',fmt(t.finished))+b('放回待办','day:reopen:'+arg,'plain','undo-2'))
    return notice('记录已更新')
   }
   case 'reopen':return save({type:'o-tidy',id:arg})
   case 'note':return note()
   case 'todo':return info(arg)
   case 'date':return dateBox(arg)
   case 'tomorrow':{const c=moved(arg,shift(d,1));if(!c)return;closeDialog();return save(c)}
   case 'done':closeDialog();return managerAction('oTodo',arg)
   case 'person':return crewOpen(arg)
   case 'staff':crewGroup=ui.team;crewSearch='';return crewOpen('')
   case 'live':case 'closed':pTab=which==='closed'?2:1;return goto(1)
   case 'asset':if(['docs','lessons','delivered'].includes(arg)){ui.assets=arg;ui.pinned=true}break
   case 'more':ui.more=!ui.more;break
   case 'tab':if(['all','blocked','review','decide'].includes(arg)){ui.tab=arg;ui.more=false}break
   case 'risk':ui.team=ui.team==='risk'?'all':'risk';break
   case 'upcoming':return openBox('接下来的待办',snapshot().upcoming.map(t=>b(fmt(t.due)+' · '+t.title,'day:todo:'+t.id,'hit','calendar-days')).join(''))
   case 'follow':return openBox('待回访',dueCases().map(caseRow).join(''))
   default:return
  }
  draw()
 }
 return {reset,snapshot,mast,page,act,moved}
})()
