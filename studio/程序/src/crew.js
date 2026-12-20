// People and assignments are two views of the same records.
const D=Dispatch
let crewId='',crewFilter='open',crewGroup='all',crewSearch='',dispatchTab='avail',dispatchSearch='',receiver=null
const teamMember=id=>s.people.find(a=>a.id===id)
const cardOwner=id=>teamMember(id)?.name||'主理人'
const projectName=id=>id?p(id).name:'公司事务'
const teamStat=id=>D.overview(s,id,d)
const dayName=day=>!day?'未设期限':day===d?'今天':day===shift(d,1)?'明天':fmt(day)
const entryName=v=>v.length>24?v.slice(0,23)+'…':v
const prefMotion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches
function memberPhoto(a,size=''){
 if(a.avatar)return '<span aria-hidden="true" class="portrait '+size+'"><img data-file="'+h(a.avatar)+'" data-type="'+h(a.avatarType)+'" alt=""></span>'
 const mockId=space==='demo'&&/^u[0-4]$/.test(a.id)&&a.wx==='demo/staff'+a.id.slice(1)?Number(a.id.slice(1)):-1
 const pos=mockId<0?'':'background-position:'+(mockId%3*50)+'% '+(mockId<3?'0':'100')+'%;'
 const initial=Array.from(a.name).slice(0,1).join('')
 return '<span aria-hidden="true" class="portrait '+size+' hue'+((a.name.charCodeAt(0)||0)%5)+(mockId>=0?' demoFace':'')+'" style="'+pos+'">'+(mockId<0?h(initial):'')+'</span>'
}
const onlyStatus=t=>t.finished?'已完成':t.state==='待接单'?t.owner==='self'?'待处理':'待反馈':t.state
function crewTabs(inbox=false){
 const bag=D.inbox(s,d),count=bag.avail.length+bag.review.length
 return '<div class="crewTabs">'+b('员工概览','txStaff',inbox?'':'selected','users-round','aria-pressed="'+(!inbox)+'"')+'<button type="button" data-act="txQueue" class="'+(inbox?'selected':'')+'" aria-pressed="'+inbox+'">'+ic('layers')+'工作分派'+(count?'<span class="dotCount">'+count+'</span>':'')+'</button></div>'
}
function teamView(){
 const active=ownerPeople(),all=D.state(s).work
 const open=activeTasks().filter(otherPerson).length+all.filter(x=>!x.task&&D.live(x)).length
 const group=active.length?'共 '+active.length+' 人在岗，'+open+' 件工作未完成':'添加员工后，就能把工作整理成微信消息派给对方。'
 return '<div class="crewHead">'+head('员工',b('从员工群导入','import','plain','users-round')+b('添加员工','staffNew','plain','user-plus')+b('派活','txNew','mainBtn crewGlobal','plus'),group)+crewTabs()+'</div>'+
 '<div class="teamView"><aside class="directory"><div class="crewSearch">'+ic('search')+'<input id="crewQuery" aria-label="查找员工" placeholder="搜姓名、项目或工作" type="search" value="'+h(crewSearch)+'"></div><div id="rosterTabs">'+teamFilters()+'</div><div class="roster" id="teamRoster">'+rosterRows()+'</div></aside><div id="teamDetail">'+crewDetails()+'</div></div>'
}
function teamFilters(){
 const roster=ownerPeople().map(a=>teamStat(a.id))
 return '<div class="crewFilter">'+[['all','在岗',roster.length],['risk','要跟进',roster.filter(v=>v.urgent.length||v.review.length).length],['left','离岗',s.people.length-roster.length]].map(([key,title,n])=>'<button data-act="txGroup:'+key+'" aria-pressed="'+(crewGroup===key)+'">'+title+'<span>'+n+'</span></button>').join('')+'</div>'
}
function filteredRoster(){
 return s.people.filter(a=>{
  if(!!a.left!==(crewGroup==='left'))return false
  const stat=teamStat(a.id)
  if(crewGroup==='risk'&&!stat.review.length&&!stat.urgent.length)return false
  return matches(crewSearch,a.name,a.nick,a.role,...stat.all.map(t=>projectName(t.project)+' '+t.title))
 })
}
function rosterRows(){
 const rows=filteredRoster()
 if(!rows.some(a=>a.id===crewId))crewId=rows[0]?.id||''
 return rows.map(a=>{
  const st=teamStat(a.id)
  const flag=a.left?'已离岗':st.urgent.length?st.urgent.length+' 待跟进':st.review.length?st.review.length+' 待验收':st.open.length?st.open.length+' 未完':'已清空'
  const tint=st.urgent.length?'warning':st.review.length?'green':''
  return '<button type="button" class="rosterRow" aria-pressed="'+(crewId===a.id)+'" data-act="txSelect:'+a.id+'" aria-label="'+h(a.name+' '+a.role+' '+flag)+'">'+memberPhoto(a)+'<span class="rosterName"><strong>'+h(a.name)+'</strong><small>'+h(a.role==='未设岗位'?a.nick||'成员':a.role)+'</small></span><span class="rosterCount '+tint+'">'+h(flag)+'</span></button>'
 }).join('')||hint(crewGroup==='left'?'暂无离岗人员。':crewGroup==='risk'?'暂时没有受阻、逾期或待验收的工作。':'没有匹配的员工。')
}
function crewDetails(){
 const a=teamMember(crewId)
 if(!a)return '<div class="emptyCrew">'+ic('users-round')+'<h2>'+(s.people.length?'未找到符合条件的员工':'先把团队放在这里')+'</h2>'+hint(s.people.length?'换个名字或切换筛选条件。':'只需填一个名字，也可以导入最近有活动的员工群名单。')+(s.people.length?b('查看全部员工','txGroup:all','plain'):b('添加第一位员工','staffNew','mainBtn','plus'))+'</div>'
 const st=teamStat(a.id),work=st.open.find(x=>x.project)||st.recent.find(x=>x.project)
 const cover=work?.project?p(work.project):s.projects.find(x=>x.owner===a.id&&!x.closed)
 const photo=cover&&((space==='demo'&&/^p[0-5]$/.test(cover.id))||cover.cover)?businessPhoto(cover):''
 const recentLabel=st.dated.length?'近 30 天有截止日的 '+st.dated.length+' 件里，'+st.onTime.length+' 件按时完成':'近 30 天还没有标明截止日的完成记录'
 const banner='<div class="personHero">'+(photo?'<div class="heroScene">'+photo+'</div>':'<span class="lineArt"></span>')+'<div class="heroIdentity">'+memberPhoto(a,'big')+'<div><h2>'+h(a.name)+'</h2><p>'+h(a.role==='未设岗位'?a.nick||'团队成员':a.role)+(a.left?' · 已离岗':'')+'</p></div></div><div class="heroControls">'+(a.left?'':b('给'+cut(a.name,5)+'派活','txGive:'+a.id,'personAssign','plus'))+ib('管理'+a.name+'的资料','txManage:'+a.id,'settings-2')+'</div></div>'
 const meters=[['open','未完成',st.open.length],['assigned','今天交代',st.assigned.length],['recent','近 30 天完成',st.recent.length],['review','待验收',st.review.length]]
 const stats='<div class="crewNumbers">'+meters.map(([k,n,v])=>'<button data-act="txMetric:'+k+'" aria-pressed="'+(crewFilter===k)+'"><span>'+n+'</span><b>'+v+'</b></button>').join('')+'</div>'
 const trend=Array.from({length:7},(_,i)=>st.recent.filter(t=>t.finished===shift(d,i-6)).length),max=Math.max(...trend,1)
 const strip='<button class="weekStrip" data-act="txMetric:recent" title="过去 7 天每日完成数" aria-label="'+h(recentLabel+'。查看交付记录')+'"><span class="spark">'+trend.map((n,i)=>'<i style="--h:'+(n?6+Math.round(n/max*15):3)+'px;--bar:'+i+'" title="'+fmt(shift(d,i-6))+'完成 '+n+' 件"></i>').join('')+'</span><span class="wkLabel">7 天完成 '+trend.reduce((a,n)=>a+n,0)+' 件</span><span class="wkCopy">'+h(recentLabel)+'</span>'+ic('chevron-right')+'</button>'
 return '<section class="personSheet">'+banner+stats+strip+'</section><div class="crewWork" id="crewWork">'+teamWork(a,st)+'</div>'
}
function teamWork(a,st){
 const labels={open:'手头工作',review:'等你验收',recent:'交付记录',assigned:'今天交代的事'}
 const tasks=st[crewFilter]||st.open
 return '<div class="teamWorkHeader"><h2>'+labels[crewFilter]+' <span>'+tasks.length+'</span></h2>'+b('全部记录','oFullPerson:'+a.id,'subAction','arrow-right')+'</div>'+
 (tasks.map((t,i)=>crewWorkRow(t,i)).join('')||'<div class="noCrewWork">'+ic('circle-check')+hint(({open:'没有未完成的工作。',recent:'最近 30 天还没有交付记录。',review:'暂时没有需要验收的交付。',assigned:'今天还没有给这位员工派活。'})[crewFilter])+'</div>')+
 ((a.left||!st.all.length)?'':b('处理反馈或整理资料','txChoose:'+a.id,'moreFeedback','layers'))
}
function crewWorkRow(t,i){
 const wo=t.sub?t:D.forTask(s,t.id)
 const title=entryName(t.title)
 const tag=t.sub?D.stage(t):onlyStatus(t.t),late=!t.finished&&t.due&&t.due<d
 const cls=late||t.status==='blocked'?'warning':t.status==='review'||t.finished?'green':''
 const action=wo&&!wo.task||wo&&wo.status!=='waiting'?'txDetail:'+wo.id:'taskInfo:'+t.id
 let side=''
 if(t.status==='review'||t.status==='blocked'&&wo)side=b(t.status==='blocked'?'看困难':'看结果',action,'workButton solid','eye')
 else if(!t.finished&&wo&&!D.canReceive(wo,d))side=b('更新填写页','txRenew:'+wo.id,'workButton','refresh-cw')
 else if(!t.finished&&wo)side=b('复制派活','txCopy:'+wo.id,'workButton copyWe','copy')
 else if(!t.finished)side=b(t.status==='ready'?'复制微信派活':t.t?.logs[0]?.action==='return'?'复制修改要求':'复制跟进消息',t.status==='ready'?'txText:'+t.id:'txFollow:'+t.id,'workButton copyWe','copy')
 else side=ib('查看交付 '+title,action,'arrow-up-right')
 const due=t.finished?fmt(t.finished)+' 完成':t.due?dayName(t.due)+(late?' 已逾期':'到期'):'未约时间'
 return '<article class="workLine" style="--row:'+Math.min(i,5)+'"><button data-act="'+h(action)+'" class="workCore"><span class="workMark '+cls+'">'+ic(t.sub?D.specs[t.kind].icon:t.finished?'check-check':t.status==='blocked'?'circle-alert':t.status==='review'?'clipboard-check':'file-text')+'</span><span><strong>'+h(title)+'</strong><small><b class="'+cls+'">'+h(tag)+'</b>'+h(projectName(t.project))+' · '+h(due)+'</small></span></button><div class="lineRight">'+side+'</div></article>'
}
function updateCrew(mode){
 const list=$('teamRoster'),target=$('teamDetail')
 if(!list||!target)return
 if(mode==='metric'){
  target.querySelectorAll('[data-act^="txMetric:"][aria-pressed]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.act==='txMetric:'+crewFilter)))
  $('crewWork').innerHTML=teamWork(teamMember(crewId),teamStat(crewId));return
 }
 if(mode==='select'){
  list.querySelectorAll('.rosterRow').forEach(btn=>{
   const selected=btn.dataset.act==='txSelect:'+crewId
   btn.setAttribute('aria-pressed',String(selected))
   if(selected&&innerWidth<=760)btn.scrollIntoView({block:'nearest',inline:'center',behavior:prefMotion()?'smooth':'auto'})
  })
 }else{
  $('rosterTabs').innerHTML=teamFilters()
  list.innerHTML=rosterRows();hydrate(list)
 }
 target.innerHTML=crewDetails();hydrate(target)
 if(prefMotion()&&mode==='select')target.animate([{opacity:.4,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:220,easing:'cubic-bezier(.23, .7, .28, 1)'})
}
function crewProfile(id){
 const a=u(id)
 openBox(a.name+' · 成员管理',row('岗位',a.role)+(a.nick?row('微信昵称',a.nick):'')+
 b('修改姓名与岗位','staffEdit:'+id,'hit','pencil')+b('工作和经验记录','oFullPerson:'+id,'hit','history')+
 b(a.left?'恢复在岗':'离岗与交接','skTransfer:'+id,'hit','users-round'))
}
function teamReset(){
 crewId='';crewFilter='open';crewGroup='all';crewSearch='';dispatchSearch='';dispatchTab='avail';preferredAssignee=''
}
function directMessage(label,content,extra=''){
 openBox(label,'<label>发给员工的微信文字<textarea id="changeMessage" rows="6" maxlength="5000">'+h(content)+'</textarea></label>'+
 toolsBar(b('复制微信派活','txCopyDraft','mainBtn','copy'),extra)+hint('可先改字再复制。微信需要你自行粘贴发送。'))
}
async function clipForOwner(body,success,button){
 const val=String(body||'').trim();ensure(val,'请先写下要发的内容')
 try{await navigator.clipboard.writeText(val)}catch{
  const draft=$('changeMessage')
  if(draft&&$('dlg').open){
   draft.focus();draft.select()
   const hintEl=$('clipHint')
   if(hintEl)hintEl.textContent='浏览器未能自动复制。文字已选中，请手动复制。'
   else notice('文字已选中，请手动复制。')
   return false
  }
  openBox('长按或全选复制',hint('浏览器未能自动复制，选中下方内容后粘贴到微信。')+'<textarea id="manualCopy" rows="8" readonly>'+h(val)+'</textarea>')
  $('manualCopy').focus();$('manualCopy').select();return false
 }
 if(button?.isConnected){
  const old=button.innerHTML
  if(!button.disabled){
   button.innerHTML=ic('check')+'已复制';button.classList.add('copied');button.disabled=true
   setTimeout(()=>{button.disabled=false;button.innerHTML=old;button.classList.remove('copied')},1600)
  }
 }
 if($('dlg').open){
  let status=$('clipHint')
  if(!status){status=document.createElement('p');status.id='clipHint';status.setAttribute('role','status');$('form').querySelector('.dcontent').append(status)}
  status.textContent=success
 }else ownerToast(success)
 return true
}
function taskMessage(t,follow=false){return D.message(s,t,d,follow)}
function regularCopy(t){
 if(t.finished||t.owner==='self'||t.state==='待验收')return ''
 const x=D.forTask(s,t.id)
 const forward=t.state==='待接单'
 return x?b('查看填写页','txDetail:'+x.id,'link','file-text'):b(forward?'复制微信派活':t.logs[0]?.action==='return'?'复制修改要求':'复制跟进消息',(forward?'txText:':'txFollow:')+t.id,'lineCopy','copy')
}
function crewOpen(id,metric='open'){
 if(id){crewId=id;crewGroup=teamMember(id)?.left?'left':'all';crewSearch=''}
 crewFilter=metric;goto(3)
}
document.addEventListener('input',ev=>{
 if(ev.target.id==='crewQuery'){crewSearch=ev.target.value;crewFilter='open';updateCrew('filter')}
 if(ev.target.id==='dispatchQuery'){dispatchSearch=ev.target.value;updateDispatch()}
})
