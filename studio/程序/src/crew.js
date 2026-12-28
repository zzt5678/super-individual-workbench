// People and assignments are two views of the same records.
const D=Dispatch
let crewId='',crewFilter='open',crewGroup='all',crewSearch='',dispatchTab='avail',dispatchSearch='',receiver=null,crewByTeam=false
// 组和上级（SPEC3 2.1）：people[].team 组名、people[].lead 上级的 id 或 'self'。老板手改和 AI 提议走同一条命令 staff（team/lead 传空串就清掉）。
const crewTeam=a=>String(a?.team||'').trim()
const leadName=a=>!a?.lead?'':a.lead==='self'?'老板自己':s.people.find(u=>u.id===a.lead)?.name||''
// Team names in the order people were added, 「没分组」 last.
function teamNames(list=s.people){const seen=[];for(const a of list){const t=crewTeam(a);if(t&&!seen.includes(t))seen.push(t)}return seen}
const teamMember=id=>s.people.find(a=>a.id===id)
const cardOwner=id=>teamMember(id)?.name||'老板'
// Who a work record waits on: a colleague, or an outside person kept by name (等对方 from a chat).
const workWho=x=>!x?.owner&&x?.wait?.who?x.wait.who:cardOwner(x?.owner)
const projectName=id=>id?p(id).name:'公司事务'
const teamStat=id=>D.overview(s,id,d)
const dayName=day=>!day?'未设期限':day===d?'今天':day===shift(d,1)?'明天':fmt(day)
const entryName=t=>{const v=t.replace(/[，,、；;：:。\s]+$/,'')||t;return v.length>24?v.slice(0,23)+'…':v}
const prefMotion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches
function memberPhoto(a,size=''){
 if(a.avatar)return '<span aria-hidden="true" class="portrait '+size+'"><img data-file="'+h(a.avatar)+'" data-type="'+h(a.avatarType)+'" alt=""></span>'
 const initial=Array.from(a.name).slice(0,1).join('')
 return '<span aria-hidden="true" class="portrait '+size+' hue'+((a.name.charCodeAt(0)||0)%5)+'">'+h(initial)+'</span>'
}
const onlyStatus=t=>t.finished?'已完成':t.state==='待接单'?t.owner==='self'?'待处理':t.wait?'等对方':t.sent?'等交回':'还没发':t.state
function teamView(){
 const active=ownerPeople(),all=D.state(s).work
 const open=activeTasks().filter(otherPerson).length+all.filter(x=>!x.task&&D.live(x)).length
 const group=active.length?'共 '+active.length+' 人在岗，'+open+' 件工作未完成':'加了同事，就能把工作整理成一段话发给对方。'
 return '<div class="crewHead">'+head(deskSay('员工'),b('加同事','oMates','plain','user-plus')+b('派活','txNew','mainBtn crewGlobal','plus'),group)+'</div>'+
 '<div class="teamView"><aside class="directory"><div class="crewSearch">'+ic('search')+'<input id="crewQuery" aria-label="'+h(deskSay('查找员工'))+'" placeholder="'+h(deskSay('搜姓名、项目或工作'))+'" type="search" value="'+h(crewSearch)+'"></div><div id="rosterTabs">'+teamFilters()+'</div><div class="roster" id="teamRoster">'+rosterRows()+'</div></aside><div id="teamDetail">'+crewDetails()+'</div></div>'
}
function teamFilters(){
 const roster=ownerPeople().map(a=>teamStat(a.id))
 return '<div class="crewFilter">'+[['all','在岗',roster.length],['risk','要跟进',roster.filter(v=>v.urgent.length||v.review.length).length],['left','离岗',s.people.length-roster.length]].map(([key,title,n])=>'<button data-act="txGroup:'+key+'" aria-pressed="'+(crewGroup===key)+'">'+title+'<span>'+n+'</span></button>').join('')+(teamNames().length?'<button data-act="txByTeam" aria-pressed="'+crewByTeam+'">按组看<span>'+teamNames().length+'</span></button>':'')+'</div>'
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
 if(!s.people.length)return ''
 let rows=filteredRoster()
 const groups=crewByTeam&&teamNames().length?[...teamNames(rows),''].map(t=>[t,rows.filter(a=>crewTeam(a)===t)]).filter(g=>g[1].length):null
 if(groups)rows=groups.flatMap(g=>g[1])
 if(!rows.some(a=>a.id===crewId))crewId=rows[0]?.id||''
 const heads=new Map((groups||[]).map(([t,list])=>[list[0].id,'<p class="rosterTeam">'+h(t||'没分组')+' · '+list.length+'</p>']))
 return rows.map(a=>(heads.get(a.id)||'')+(()=>{
  const st=teamStat(a.id)
  const flag=a.left?'已离岗':st.urgent.length?st.urgent.length+' 待跟进':st.review.length?st.review.length+' 待验收':st.open.length?st.open.length+' 未完':'已清空'
  const tint=st.urgent.length?'warning':st.review.length?'green':''
  return '<button type="button" class="rosterRow" aria-pressed="'+(crewId===a.id)+'" data-act="txSelect:'+a.id+'" aria-label="'+h(a.name+' '+a.role+' '+flag)+'">'+memberPhoto(a)+'<span class="rosterName"><strong>'+h(a.name)+'</strong><small>'+h([a.role==='未设岗位'?a.nick||'成员':a.role,!groups&&crewTeam(a)].filter(Boolean).join(' · '))+'</small></span><span class="rosterCount '+tint+'">'+h(flag)+'</span></button>'
 })()).join('')||hint(crewGroup==='left'?'暂无离岗人员。':crewGroup==='risk'?'暂时没有受阻、逾期或待验收的工作。':deskSay('没有匹配的员工。'))
}
function crewDetails(){
 const a=teamMember(crewId)
 if(!a)return '<div class="emptyCrew">'+ic('users-round')+'<h2>'+(s.people.length?deskSay('未找到符合条件的员工'):'先把团队放在这里')+'</h2>'+hint(s.people.length?'换个名字或切换筛选条件。':'写下名字就行，可以一次贴一串，用逗号或换行隔开。')+(s.people.length?b(deskSay('查看全部员工'),'txGroup:all','plain'):b('加同事','oMates','mainBtn','plus'))+'</div>'
 const st=teamStat(a.id)
 const recentLabel=st.dated.length?'近 30 天有截止日的 '+st.dated.length+' 件里，'+st.onTime.length+' 件按时交回':'近 30 天还没有标明截止日的完成记录'
 const banner='<div class="personHero"><div class="heroIdentity">'+memberPhoto(a,'big')+'<div><h2>'+h(a.name)+'</h2><p>'+h([a.role==='未设岗位'?a.nick||'团队成员':a.role,crewTeam(a),leadName(a)&&'上级 '+leadName(a)].filter(Boolean).join(' · ')+(a.left?' · 已离岗':''))+'</p></div></div><div class="heroControls">'+(a.left?'':b('给'+cut(a.name,5)+'派活','txGive:'+a.id,'personAssign','plus'))+ib('管理'+a.name+'的资料','txManage:'+a.id,'settings-2')+'</div></div>'
 const meters=[['open','未完成',st.open.length],['assigned','今天交代',st.assigned.length],['recent','近 30 天完成',st.recent.length],['review','待验收',st.review.length]]
 const stats='<div class="crewNumbers">'+meters.map(([k,n,v])=>'<button data-act="txMetric:'+k+'" aria-pressed="'+(crewFilter===k)+'"><span>'+n+'</span><b>'+v+'</b></button>').join('')+'</div>'
 const trend=Array.from({length:7},(_,i)=>st.recent.filter(t=>t.finished===shift(d,i-6)).length),max=Math.max(...trend,1)
 const strip='<button class="weekStrip" data-act="txMetric:recent" title="过去 7 天每日完成数" aria-label="'+h(recentLabel+'。查看交付记录')+'"><span class="spark">'+trend.map((n,i)=>'<i style="--h:'+(n?6+Math.round(n/max*15):3)+'px;--bar:'+i+'" title="'+fmt(shift(d,i-6))+'完成 '+n+' 件"></i>').join('')+'</span><span class="wkLabel">7 天完成 '+trend.reduce((a,n)=>a+n,0)+' 件</span><span class="wkCopy">'+h(recentLabel)+'</span>'+ic('chevron-right')+'</button>'
 return '<section class="personSheet">'+banner+stats+strip+'</section><div class="crewWork" id="crewWork">'+teamWork(a,st)+'</div>'
}
function teamWork(a,st){
 const labels={open:'手头工作',review:'等你验收',recent:'交回记录',assigned:'今天交代的事'}
 const tasks=st[crewFilter]||st.open,rest=a.left||!['open','assigned'].includes(crewFilter)?0:D.unsaid(s,a.id,d).length
 return '<div class="teamWorkHeader"><h2>'+labels[crewFilter]+' <span>'+tasks.length+'</span></h2><span class="headActs">'+(rest>1?b('没发的 '+rest+' 件一起复制','oBundle:'+a.id,'workButton',sayIcon()):'')+b('全部记录','oFullPerson:'+a.id,'subAction','arrow-right')+'</span></div>'+
 (tasks.map((t,i)=>crewWorkRow(t,i)).join('')||'<div class="noCrewWork">'+ic('circle-check')+hint(({open:'没有未完成的工作。',recent:'最近 30 天还没有交付记录。',review:'暂时没有需要验收的交付。',assigned:deskSay('今天还没有给这位员工派活。')})[crewFilter])+'</div>')+
 ((a.left||!st.all.length)?'':b('处理反馈或整理资料','txChoose:'+a.id,'moreFeedback','layers'))
}
// What a button puts on the clipboard stands in front of it: the words for the employee, or the follow-up (chase).
// A phone opens its own share sheet instead of copying, so there the button says so.
const canShare=()=>typeof navigator!=='undefined'&&!!navigator.share&&typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches
const sayWord=(resend=false)=>resend?(canShare()?'发修改要求':'复制修改要求'):canShare()?'发出去':'复制指令'
const sayIcon=()=>canShare()?'send':'copy'
function sayText(kind,id,chase=false,url=''){
 if(kind==='work'){const x=assignment(id);return chase?nudgeText(x):D.broadcast(s,x,url,d)}
 return taskMessage(byId(s.tasks,id),chase)
}
const sayLine=(kind,id)=>'<span class="sayLine">'+h(sayText(kind,id).replace(/\s*\n\s*/g,' '))+'</span>'
// kept: the text as the boss last left it, shown again after a copy.
function sayBox(kind,id,chase=false,status='',kept=''){
 const x=kind==='work'?assignment(id):byId(s.tasks,id),resend=kind==='task'&&needsResend(x),sent=!!x.sent&&!resend,promised=kind==='work'&&sent&&!!D.waitOf(x)
 const who=kind==='work'?workWho(x):u(x.owner).name,text=kept||sayText(kind,id,chase),open=!sent&&!chase
 return '<section class="sayBox"><div class="sayHead"><b>'+h((promised?'催':'发给')+who+'的话')+'</b>'+(promised||resend||!sent&&(kind==='work'||x.state==='待接单')?'':'<div class="pills sayPick" role="group" aria-label="看哪一段">'+[['say','派活'],['nudge','催一下']].map(([k,n])=>'<button type="button" data-act="oSay:'+k+'" aria-pressed="'+((k==='nudge')===chase)+'">'+n+'</button>').join('')+'</div>')+'</div>'+
  '<textarea id="changeMessage" aria-label="'+h('发给'+who+'的话')+'" rows="'+Math.min(12,text.split('\n').reduce((n,l)=>n+Math.max(1,Math.ceil(l.length/32)),0))+'" maxlength="5000" data-card="1" data-'+(kind==='work'?'receipt':'task')+'="'+h(id)+'"'+(chase?' data-chase="1"':'')+'>'+h(text)+'</textarea>'+
  '<div class="sayFoot"><p id="clipHint" class="hint" role="status">'+h(status||(chase?(sent?sentLabel(x,d)+'。':'')+'复制后记下今天催过。':sent?sentLabel(x,d):'可以先改字。复制后记成「已发出」。'))+'</p>'+(sent&&!promised&&!chase?b('改回还没发','oUnsent:'+kind+':'+id,'link'):'')+
  b(canShare()?'发给'+who:chase?'复制这句':sayWord(resend),'txCopyDraft',open?'mainBtn':'plain',sayIcon())+'</div></section>'
}
// With pages for employees on the internet the message carries the address of this one, which has to be asked for.
async function sayAddress(){
 const el=$('changeMessage'),id=el?.dataset.receipt,was=el?.value
 if(!id||el.dataset.chase||!receiver?.external)return
 const info=await getFieldLink(assignment(id)).catch(()=>null)
 if(info?.external&&el.isConnected&&el.value===was)el.value=sayText('work',id,false,info.url)
}
function saySwitch(chase){
 const el=$('changeMessage'),box=el?.closest('.sayBox');if(!box)return
 box.outerHTML=sayBox(el.dataset.receipt?'work':'task',el.dataset.receipt||el.dataset.task,chase);hydrate($('dlg').querySelector('.sayBox'));sayAddress()
}
// 「没发的几件一起复制」: one message instead of one for each.
function bundleCard(who){
 const list=D.unsaid(s,who,d);if(!list.length)return ownerToast('没有还没发的了')
 openBox('发给'+cardOwner(who)+' · '+list.length+' 件事','<label>发给对方的话<textarea id="changeMessage" rows="'+Math.min(16,list.length*2+3)+'" maxlength="20000">'+h(D.bundle(s,who,d,list))+'</textarea></label><p id="clipHint" class="hint" role="status">可以先改字。复制后，这 '+list.length+' 件都记成「已发出」。</p>','','',true)
 viewActions('<span class="spacer"></span>'+b(canShare()?'发给'+cardOwner(who):'复制指令','oBundleCopy:'+who,'mainBtn',sayIcon()))
}
async function bundleCopy(who,node){
 const list=D.unsaid(s,who,d),done=await handOver($('changeMessage').value,node);if(!list.length)return
 if(!done)return offerManual('oBundleSent:'+who,'复制好、发出去以后，点这里记一下')
 return bundleSent(who,'已复制，请粘贴发送。')
}
async function bundleSent(who,said=''){
 const list=D.unsaid(s,who,d);if(!list.length)return
 const mark=undo=>list.reduce((p,r)=>p.then(()=>save({type:r.kind==='work'?'d-mark-sent':'o-mark-sent',id:r.id,...(undo?{undo:true}:{time:clockNow()})})),Promise.resolve())
 await mark(false)
 ownerNotice(said+list.length+' 件都记成「已发出」了','撤回',()=>mark(true),'')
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
 else if(!t.finished&&wo)side=wo.sent?b('催一下','oNudge:work:'+wo.id,'workButton','bell'):b(sayWord(),'oSend:work:'+wo.id,'workButton copyWe',sayIcon())
 else if(!t.finished)side=needsResend(t.t)?b(sayWord(true),'oSend:task:'+t.id,'workButton copyWe',sayIcon()):t.status==='ready'&&!t.t.sent?b(sayWord(),'oSend:task:'+t.id,'workButton copyWe',sayIcon()):b('催一下','oNudge:task:'+t.id,'workButton','bell')
 else side=ib('查看交付 '+title,action,'arrow-up-right')
 const due=(t.finished?fmt(t.finished)+' 完成':t.due?dayName(t.due)+(late?' 已逾期':'到期'):'未约时间')
 const went=!t.finished&&(wo?.status==='waiting'||t.t&&t.status!=='review'&&(t.t.sent||t.status==='ready'))?sentLabel(wo?.status==='waiting'?wo:t.t,d):''
 const send=/data-act="oSend:(work|task):([^"]+)"/.exec(side),say=send?sayLine(send[1],send[1]==='work'?wo.id:t.id):''
 return '<article class="workLine" style="--row:'+Math.min(i,5)+'"><button data-act="'+h(action)+'" class="workCore"><span class="workMark '+cls+'">'+ic(t.sub?D.specs[t.kind].icon:t.finished?'check-check':t.status==='blocked'?'circle-alert':t.status==='review'?'clipboard-check':'file-text')+'</span><span><strong>'+h(title)+'</strong><small><b class="'+cls+'">'+h(tag)+'</b>'+h([projectName(t.project),due,went!==tag&&went].filter(Boolean).join(' · '))+'</small>'+say+'</span></button><div class="lineRight">'+side+'</div></article>'
}
function updateCrew(mode){
 const list=$('teamRoster'),target=$('teamDetail')
 if(!list||!target)return
 if(mode==='metric'){
  target.querySelectorAll('[data-act^="txMetric:"][aria-pressed]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.act==='txMetric:'+crewFilter)))
  $('crewWork').innerHTML=teamWork(teamMember(crewId),teamStat(crewId));hydrate($('crewWork'));return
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
 // MOT-5: switching people only nudges the header; no opacity on the whole panel, earlier runs are cancelled.
 const sheet=target.querySelector('.personSheet')
 if(prefMotion()&&mode==='select'&&sheet?.animate){target.getAnimations?.({subtree:true}).forEach(a=>a.cancel());sheet.animate([{transform:'translateY(4px)'},{transform:'none'}],{duration:160,easing:'cubic-bezier(.23,.7,.28,1)'})}
}
function crewProfile(id){
 const a=u(id)
 openBox(a.name+' · 资料与分组',row('岗位',a.role)+(a.nick?row('群内昵称',a.nick):'')+
 b('修改姓名与岗位','staffEdit:'+id,'hit','pencil')+orgLine(a)+aliasLine(a)+b('工作和经验记录','oFullPerson:'+id,'hit','history')+
 b(a.left?'恢复在岗':'离岗与交接','skTransfer:'+id,'hit','users-round'))
}
function teamReset(){
 crewId='';crewFilter='open';crewGroup='all';crewSearch='';dispatchSearch='';dispatchTab='avail';preferredAssignee=''
}
// ref 'task:<id>': copying or sharing marks the task as sent, so a change request stays on the card until it went out (UX-4).
function directMessage(label,content,extra='',ref=''){
 const taskId=ref.startsWith('task:')?ref.slice(5):'',t=taskId&&s.tasks.find(v=>v.id===taskId)
 openBox(label,'<label>发给对方的消息<textarea id="changeMessage" rows="6" maxlength="5000">'+h(content)+'</textarea></label>'+
 (t?hintsBlock(hintsFor(t.title+' '+t.description,t.project),'txHint'):'')+(extra?toolsBar(extra):'')+'<p id="clipHint" class="hint" role="status">'+h(t?'可以先改字。复制或分享后记成「已发出」，没发的话会留在首页「派出去的活」里提醒你。':'可以先改字再复制，由你自己发送。')+'</p>')
 if(taskId)$('changeMessage').dataset.task=taskId
 viewActions('<span class="spacer"></span>'+b(t&&canShare()?'发给'+u(t.owner).name:'复制这段话','txCopyDraft','mainBtn',typeof shareText==='function'?'send':'copy'))
}
function orgLine(a){
 return row('组',crewTeam(a)||'没分组')+row('上级',leadName(a)||'没定')+b('改组和上级','oOrgEdit:'+a.id,'hit','users')
}
// The form behind 「改组和上级」. Team names already in use are offered; a new one can be typed.
function orgForm(id){
 const a=s.people.find(u=>u.id===id);ensure(a,'找不到这位同事')
 const names=teamNames(),lead=a.lead||''
 const others=s.people.filter(u=>!u.left&&u.id!==a.id)
 return hint('组和上级只用来分组查看、让 AI 知道谁带谁，不会改动手上的工作。')+
  '<label>组名（不填就是没分组）<input type="text" name="team" maxlength="30" list="orgTeams" value="'+h(crewTeam(a))+'" placeholder="'+(designs()?'比如：设计一组':'比如：仓库、门店一')+'"></label><datalist id="orgTeams">'+names.map(t=>'<option value="'+h(t)+'"></option>').join('')+'</datalist>'+
  select('上级','lead',[['','没定'],['self','老板自己'],...others.map(u=>[u.id,u.name])],lead)
}
function aliasLine(a){
 const own=Array.isArray(a.aliases)?a.aliases:[]
 return row('平时怎么叫',own.length?own.join('、'):'还没记称呼')+b(own.length?'管理称呼':'加一个称呼','oAliasEdit:'+a.id,'hit','tag')
}
async function clipForOwner(body,success,button){
 const val=String(body||'').trim();ensure(val,'请先写下要发的内容')
 if(!await toClipboard(val)){
  const draft=$('changeMessage')
  if(draft&&$('dlg').open){
   draft.focus();draft.select()
   const hintEl=$('clipHint')
   if(hintEl)hintEl.textContent='浏览器未能自动复制。文字已选中，请手动复制。'
   else notice('文字已选中，请手动复制。')
   return false
  }
  openBox('长按或全选复制',hint('浏览器未能自动复制，请选中下方消息，手动复制。')+'<textarea id="manualCopy" rows="8" readonly>'+h(val)+'</textarea>')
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
 return x?b('查看派活','txDetail:'+x.id,'link','file-text'):needsResend(t)?b(sayWord(true),'oSend:task:'+t.id,'lineCopy',sayIcon()):forward&&!t.sent?b(sayWord(),'oSend:task:'+t.id,'lineCopy',sayIcon()):b('催一下','oNudge:task:'+t.id,'lineCopy','bell')
}
function crewOpen(id,metric='open'){
 if(id){crewId=id;crewGroup=teamMember(id)?.left?'left':'all';crewSearch=''}
 crewFilter=metric;goto(3)
}
document.addEventListener('input',ev=>{
 if(ev.target.id==='crewQuery'){crewSearch=ev.target.value;crewFilter='open';updateCrew('filter')}
 if(ev.target.id==='dispatchQuery'){dispatchSearch=ev.target.value;updateDispatch()}
})
