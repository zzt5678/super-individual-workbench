// 日程（第 13 页）、公司资产与台账（第 14 页）、公司档案。
// Every row and number is read from s.company through Company (company.mjs); every write is one c-* command through
// save(), so each step lands in the log and can be undone like any other step.
// Buttons use data-act="co:<a>:<z>" → act(a,z,node); forms use data-form="co…" → submit(kind,form).
const CompanyUI=(()=>{
 const at=id=>document.getElementById(id)
 const blankCompany=()=>({schema:1,profile:{},events:[],ledgers:[],entries:[],agents:[],packs:[]})
 // Records written before this feature have no company part: read them as an empty one, without touching the page's copy.
 const st=()=>s.company?s:{...s,company:blankCompany()}
 const co=()=>st().company
 const term=()=>globalThis.deskPrefs?.project||'项目'
 // A column that points at a project is headed with the company's own word for one.
 const colName=f=>f.type==='project'?f.name.replace('项目',term()):f.name
 const online=()=>typeof served!=='undefined'&&served&&!(typeof showcase!=='undefined'&&showcase)
 const ui={from:'',view:null,paste:null,ledger:null,shown:''}

 // ---------- small helpers ----------
 const WEEK='一二三四五六日'
 const dayNo=x=>(new Date(x+'T00:00:00Z').getUTCDay()+6)%7
 const monday=x=>shift(x,-dayNo(x))
 const weekName=x=>'周'+WEEK[dayNo(x)]
 const md=x=>Number(x.slice(5,7))+'月'+Number(x.slice(8))+'日'
 const ymd=x=>(x.slice(0,4)===d.slice(0,4)?'':Number(x.slice(0,4))+'年')+md(x)
 const near=x=>x===d?'今天':x===shift(d,1)?'明天':x===shift(d,-1)?'昨天':''
 const mins=t=>/^\d\d:\d\d$/.test(t||'')?+t.slice(0,2)*60+ +t.slice(3):null
 const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
 const span=x=>x.start?x.start+(x.end?'–'+x.end:''):'全天'
 const cap=(v,n)=>[...String(v||'')].length>n?[...String(v)].slice(0,n-1).join('')+'…':String(v||'')
 const button=(act,inner,cls='',extra='')=>'<button type="button" class="'+cls+'" data-act="'+h(act)+'" '+extra+'>'+inner+'</button>'
 const helper=()=>typeof BossChat!=='undefined'&&!!BossChat&&typeof BossChat.open==='function'
 const askBtn=(label,key,cls='plain')=>helper()?b(label,'co:ask:'+key,cls,'message-circle'):''
 // Prepared sentences for the assistant. The boss sees and can change them before sending.
 const asks={
  calendar:'帮我把这些安排记进日程：',
  ledger:'我想把公司的一份表格建成台账，我把文件发给你，请看看有哪些列、适合怎么管，问清楚再建。',
  profile:'帮我把公司档案补齐，一次问我一个问题就行。',
  entries:'我把一份文件发给你，请把里面的内容整理进这本台账：'
 }
 // Saving a form nobody changed is not a mistake: close it and say so.
 const same=async job=>{try{return await job()}catch(e){if(!/^和原来一样/.test(errorText(e)))throw e;closeDialog();notice('没有改动')}}
 async function undoable(command,text=''){
  await save(command)
  const key=s.changes[0].id
  noticeAction(text||s.changes[0].msg,'撤回',async()=>{await save({type:'undo',key})})
 }

 // ---------- 日程：数据 ----------
 // Everything dated in the range, by day. Cancelled items are left out: nobody has to act on them.
 function byDay(from,to){
  const out=new Map()
  for(let x=from;x<=to;x=shift(x,1))out.set(x,[])
  for(const g of Company.agenda(st(),from,to,d))if(out.has(g.date))out.get(g.date).push(...g.items.filter(x=>x.status!=='cancelled'))
  return out
 }
 // Side-by-side columns for overlapping blocks. An event without an end is drawn as one hour; one that runs past
 // midnight ends at the bottom of the day it starts on; nothing is drawn shorter than half an hour.
 function lanes(items){
  const list=items.map(x=>{
   const a=mins(x.start),z=mins(x.end)
   return {x,a,z:Math.min(1440,z===null?a+60:z<=a?1440:Math.max(z,a+30))}
  }).filter(v=>v.a!==null).sort((p,q)=>p.a-q.a||q.z-p.z)
  let group=[],edge=-1
  const out=[],close=()=>{const n=Math.max(1,...group.map(v=>v.col+1));for(const v of group)out.push({item:v.x,from:v.a,to:v.z,col:v.col,cols:n});group=[]}
  for(const v of list){
   if(group.length&&v.a>=edge)close()
   if(!group.length)edge=-1
   const busy=new Set(group.filter(g=>g.z>v.a).map(g=>g.col))
   v.col=0;while(busy.has(v.col))v.col++
   group.push(v);edge=Math.max(edge,v.z)
  }
  if(group.length)close()
  return out
 }
 function hours(blocks){
  let from=8,to=20
  for(const v of blocks){from=Math.min(from,Math.floor(v.from/60));to=Math.max(to,Math.ceil(v.to/60))}
  return [from,to]
 }
 const kindIcon={task:'clipboard-check',work:'send',todo:'check',entry:'bell',event:'calendar-days'}
 const kindName={task:'要交的事',work:'派出去的活',todo:'待办',entry:'台账提醒',event:'日程'}
 function openAct(x){
  if(x.kind==='event')return 'co:event:'+x.id
  if(x.kind==='entry')return 'co:entry:'+x.id
  if(x.kind==='work')return 'txDetail:'+x.id
  if(x.kind==='todo')return 'day:todo:'+x.id
  return 'taskInfo:'+x.id
 }
 const isDone=x=>x.status==='done'||/^已(?:完成|结|办)/.test(x.status||'')
 const flags=(x,day)=>' data-kind="'+h(x.kind)+'"'+(isDone(x)?' data-done="yes"':x.late?' data-late="yes"':'')+' data-on="'+h(day)+'" data-key="'+h(x.kind+x.id+day)+'"'
 const about=x=>[x.kind==='entry'?x.note:'',x.place,(x.who||[]).join('、'),x.projectName].filter(Boolean).join(' · ')

 // ---------- 日程：页面 ----------
 function chipHTML(x,day){
  return button(openAct(x),(x.kind==='event'?'':ic(kindIcon[x.kind]))+'<span>'+h(x.title)+'</span>','coChip',flags(x,day)+' title="'+h([kindName[x.kind],x.title,about(x)].filter(Boolean).join(' · '))+'"')
 }
 function blockHTML(v,top,day){
  const x=v.item,rows=(v.to-v.from)/60,size=(rows<.9?' short':rows<1.4?' slim':'')+(v.cols>1&&rows<1.4?' half':'')
  const place='top:calc(var(--coh)*'+((v.from-top*60)/60).toFixed(3)+');height:calc(var(--coh)*'+rows.toFixed(3)+' - 2px);left:'+(100/v.cols*v.col).toFixed(2)+'%;width:calc('+(100/v.cols).toFixed(2)+'% - 2px)'
  return button(openAct(x),'<b>'+h(x.title)+'</b><small'+(size?'':' style="-webkit-line-clamp:'+Math.max(1,Math.floor(rows*46/16)-2)+'"')+'>'+h([span(x),about(x)].filter(Boolean).join(' · '))+'</small>','coEvent'+size,flags(x,day)+' style="'+place+'" title="'+h([span(x),x.title,about(x)].filter(Boolean).join(' · '))+'"')
 }
 const nowMinute=()=>{const t=new Date();return t.getHours()*60+t.getMinutes()}
 const nowTop=top=>'calc(var(--coh)*'+((nowMinute()-top*60)/60).toFixed(3)+')'
 function weekHTML(from,map){
  const list=[...map],blocks=new Map(list.map(([day,items])=>[day,lanes(items.filter(x=>x.start))]))
  const [top,bottom]=hours([...blocks.values()].flat()),rows=bottom-top
  const heads=list.map(([day,items])=>button('co:day:'+day,'<small>'+weekName(day)+'</small><b>'+Number(day.slice(8))+'</b>','coDay',(day===d?'aria-current="date" ':'')+'aria-label="'+h(ymd(day)+' '+weekName(day)+'，'+(items.length?items.length+' 项':'没有安排'))+'" data-key="h'+day+'"')).join('')
  const allday=list.map(([day,items])=>{
   const list=items.filter(x=>!x.start),room=list.length>4?3:4
   return '<div data-key="a'+day+'"'+(day===d?' data-today="yes"':'')+'>'+list.slice(0,room).map(x=>chipHTML(x,day)).join('')+(list.length>room?button('co:day:'+day,'还有 '+(list.length-room)+' 项','coMoreDay','data-key="m'+day+'"'):'')+'</div>'
  }).join('')
  const times=Array.from({length:rows},(_,i)=>'<span>'+(i?top+i+':00':'')+'</span>').join('')
  const cols=list.map(([day])=>'<div class="coCol" data-key="c'+day+'"'+(day===d?' data-today="yes"':'')+'>'+
   // The empty hours are a shortcut for the mouse; the keyboard has 加日程 and the day headings.
   Array.from({length:rows},(_,i)=>{const t=clock((top+i)*60);return button('co:new:'+day,'','coSlot','tabindex="-1" data-at="'+t+'" data-key="s'+t+'" aria-label="'+h(md(day)+' '+t+' 加日程')+'"')}).join('')+
   blocks.get(day).map(v=>blockHTML(v,top,day)).join('')+
   (day===d&&nowMinute()>=top*60&&nowMinute()<=bottom*60?'<i class="coNow" data-top="'+top+'" style="top:'+nowTop(top)+'"></i>':'')+'</div>').join('')
  return '<div class="coWeek" data-key="week"><div class="coHeads"><span></span>'+heads+'</div><div class="coAll"><small>全天</small>'+allday+'</div><div class="coGrid"><div class="coHours" aria-hidden="true">'+times+'</div>'+cols+'</div></div>'
 }
 function lineHTML(x,day){
  const meta=[x.kind==='event'||x.kind==='entry'?'':kindName[x.kind],about(x)].filter(Boolean).join(' · ')
  return button(openAct(x),'<span class="coTime">'+(x.start?h(x.start)+(x.end?'<small>到 '+h(x.end)+'</small>':''):x.kind==='event'?'全天':ic(kindIcon[x.kind]))+'</span><span class="coWhat"><b>'+h(x.title)+'</b>'+(meta?'<small>'+h(meta)+'</small>':'')+'</span>'+(isDone(x)?'<span class="tag ok">办完了</span>':x.late?'<span class="tag danger">过期</span>':''),'coLine',flags(x,day))
 }
 function dayHTML([day,items]){
  return '<section class="coListDay" data-key="l'+day+'"'+(day===d?' data-today="yes"':'')+'><div class="coListHead"><h2>'+h(near(day)||weekName(day))+'<small>'+h((near(day)?weekName(day)+' · ':'')+md(day))+'</small></h2>'+ib(md(day)+'加日程','co:new:'+day,'plus')+'</div>'+
   (items.length?items.map(x=>lineHTML(x,day)).join(''):'<p class="coNone">没有安排</p>')+'</section>'
 }
 function listHTML(map){
  const list=[...map],past=list.some(([day])=>day===d)?list.filter(([day])=>day<d):[],rest=list.filter(x=>!past.includes(x))
  const n=past.reduce((sum,[,items])=>sum+items.length,0)
  return '<div class="coList" data-key="list">'+(past.length?'<details class="coPast" data-key="past"><summary>这周前几天 · '+(n?n+' 项':'没有安排')+'</summary>'+past.map(dayHTML).join('')+'</details>':'')+rest.map(dayHTML).join('')+'</div>'
 }
 function calendar(){
  // A page left open over the weekend moves on with the day; a week the boss turned to stays.
  if(!ui.from||ui.week!==d){if(!ui.from||!ui.week||ui.from===monday(ui.week))ui.from=monday(d);ui.week=d}
  const from=ui.from,to=shift(from,6),map=byDay(from,to),here=d>=from&&d<=to
  const label=ymd(from)+' 到 '+(to.slice(0,4)===from.slice(0,4)?md(to):ymd(to))
  const none=!co().events.some(x=>x.status!=='cancelled')
  return '<div class="coCal">'+head('日程',b('接入其他日历','co:sync','plain','link-2')+b('加日程','co:new','mainBtn','plus'))+
   '<div class="coBar">'+b('今天','co:today','plain','',here?'disabled':'')+ib('前一周','co:prev','chevron-left','plain')+ib('后一周','co:next','chevron-right','plain')+
   '<span class="coRange">'+button('co:pick',h(label),'','title="选一个日期" aria-label="'+h(label+'，点这里选日期')+'"')+'<input type="date" id="coJump" tabindex="-1" aria-label="跳到哪一天" value="'+h(here?d:from)+'"></span></div>'+
   (none?'<div class="coTip" data-key="tip"><p><b>还没有日程</b>会议、见客户、交房租都可以记在这里。有截止日的工作和台账提醒会自动出现。</p><div class="tools">'+askBtn('发给助手来记','calendar')+b('接入正在用的日历','co:sync','link','link-2')+'</div></div>':'')+
   weekHTML(from,map)+listHTML(map)+'</div>'
 }
 // Moves the line of the current time while the page stays open all day.
 if(typeof document!=='undefined'&&typeof setInterval==='function'){
  const tick=setInterval(()=>{const line=document.querySelector?.('.coNow');if(line&&!document.hidden)line.style.top=nowTop(+line.dataset.top)},60000)
  tick?.unref?.()
 }
 function daySheet(day){
  const items=byDay(day,day).get(day)||[]
  openSheet((items.length?'<div class="coList inSheet">'+items.map(x=>lineHTML(x,day)).join('')+'</div>':hint('这一天没有安排。'))+'<div class="dlgActions"><span class="spacer"></span>'+b('加日程','co:new:'+day,'mainBtn','plus')+'</div>',{title:ymd(day)+' '+weekName(day)})
 }

 // ---------- 日程：填写 ----------
 const repeats=[['','不重复'],['daily','每天'],['weekly','每周'],['biweekly','每两周'],['monthly','每月'],['yearly','每年']]
 const repeatName=v=>(repeats.find(x=>x[0]===v)||repeats[0])[1]
 const reminds=[['','不提醒'],['0','当天'],['1','提前 1 天'],['2','提前 2 天'],['3','提前 3 天'],['7','提前一周'],['14','提前两周'],['30','提前一个月']]
 const time=(label,name,v)=>'<label>'+label+'<input type="time" name="'+name+'" value="'+h(v||'')+'"></label>'
 const people=()=>(s.people||[]).filter(x=>!x.left)
 const openProjects=()=>(s.projects||[]).filter(x=>!x.closed)
 // An event brought in from elsewhere carries source 'cal:<id>'. A file was read once, so its events are the boss's to
 // change; a link is read again and would undo any change made here. Until the list has been read, assume a link.
 const cals=()=>ui.calsOf===space&&Array.isArray(ui.cals)?ui.cals:null
 const brought=e=>/^cal:/.test(String(e?.source||''))
 const byLink=e=>brought(e)&&(cals()?.find(x=>'cal:'+x.id===e.source)?.kind??(cals()?'file':'calendar'))!=='file'
 const names=v=>[...new Set(String(v||'').split(/[、,，;；\n]+/).map(x=>x.trim()).filter(Boolean))].slice(0,20)
 function eventForm(id='',on='',from=''){
  const e=id?co().events.find(x=>x.id===id):null
  if(id)ensure(e,'这条日程已经不在了')
  if(e&&byLink(e))return eventInfo(e,on)
  // Opened from a search or a receipt there is no day: the next time it takes place is the one that is meant.
  const many=!!e?.repeat,next=many&&!on?Company.occurrences(e,d,shift(d,366*4)).find(x=>!(e.dones||[]).includes(x)):'',day=many&&on||next||e?.on||(isDate(on)?on:d),v=e||{}
  const start=e?e.start:from,end=e?e.end:from?clock(Math.min(1439,mins(from)+60)):''
  const list=people().slice(0,10),project=v.project||'',known=openProjects().map(x=>[x.id,x.name])
  if(project&&!known.some(x=>x[0]===project))known.push([project,(s.projects||[]).find(x=>x.id===project)?.name||project])
  const extra=!!(v.repeat||v.note||v.project||v.remind||v.remind===0)
  const every=[...reminds];if(v.remind!=null&&v.remind!==''&&!every.some(x=>x[0]===String(v.remind)))every.push([String(v.remind),'提前 '+v.remind+' 天'])
  if(many)ui.series={on:e.on,day}
  openBox(e?'改日程':'加日程',
   (many?select('这是'+repeatName(e.repeat)+'重复的日程，改动用在','scope',[['one','只改 '+md(day)+' 这一次'],['all','整个系列']],'one'):'')+
   field('做什么','title',v.title||'','text',120)+
   field('日期','on',day,'date',10)+
   duo(time('开始（选填）','start',start),time('结束（选填）','end',end))+
   '<p class="hint coClash" id="coClash" hidden></p>'+
   duo(field('地点（选填）','place',v.place||'','text',120,false),field('和谁（选填）','people',(v.who||[]).join('、'),'text',200,false))+
   (list.length?'<div class="quickDates coWho" role="group" aria-label="点名字加进来">'+list.map(x=>'<button type="button" data-co-who="'+h(x.name)+'" aria-pressed="'+(v.who||[]).includes(x.name)+'">'+h(x.name)+'</button>').join('')+'</div>':'')+
   '<div class="coFold">'+formFold('重复、提醒、'+term()+'和备注',
    '<div class="coSeries"'+(many?' hidden':'')+'>'+duo(select('重复','repeat',repeats,v.repeat||''),field('重复到哪天（选填）','until',v.until||'','date',10,false))+'</div>'+
    duo(select('提醒','remind',every,v.remind==null?'':String(v.remind)),select('关联'+term()+'（选填）','project',[['','不关联'],...known],project))+
    area('备注（选填）','note',v.note||'',2000,false),'sliders-horizontal',extra)+'</div>'+
   (e?'<div class="tools coMoreActs">'+(e.status==='done'||many&&(e.dones||[]).includes(day)?b('还没办完','co:evDone:'+id,'link','rotate-ccw','data-on="'+h(day)+'" data-back="yes"'):b(many?'这次办完了':'办完了','co:evDone:'+id,'link','check','data-on="'+h(day)+'"'))+b(many?'这次取消':'取消这条日程','co:evCancel:'+id,'link','trash-2','data-on="'+h(day)+'"')+(many?b('整个系列都取消','co:evCancelAll:'+id,'link','trash-2'):'')+'</div>':''),
   'coEvent:'+id+':'+(e?day:''),'保存')
  clash()
 }
 // From a subscribed calendar: the next refresh would overwrite a change made here, so it is shown read only.
 function eventInfo(e,on){
  const day=e.repeat&&(on||Company.occurrences(e,d,shift(d,366*4))[0])||e.on
  openSheet(row('时间',ymd(day)+' '+weekName(day)+' '+span(e)+(e.repeat?'，'+repeatName(e.repeat)+'重复':''))+(e.place?row('地点',e.place):'')+(e.who?.length?row('和谁',e.who.join('、')):'')+(e.note?row('备注',e.note):'')+
   hint('这条来自你接入的日历。要改时间，请在原来的日历里改，这里会自动更新。'),{title:e.title})
 }
 // Said while filling in, never a barrier: two things at once is sometimes what the boss wants.
 function clash(){
  const f=at('form'),box=at('coClash')
  if(!box||!f?.elements.start)return
  const [,id='']=f.dataset.form.split(':'),v=n=>f.elements[n]?.value||''
  let hits=[]
  if(v('start')&&isDate(v('on')))try{hits=Company.conflicts(st(),{on:v('on'),start:v('start'),end:v('end'),id})||[]}catch{hits=[]}
  box.hidden=!hits.length
  if(hits.length)box.textContent='这个时间已经有：'+hits.slice(0,3).map(x=>(x.start||'')+' '+cap(x.title,20)).join('、')+(hits.length>3?' 等 '+hits.length+' 项':'')+'。'
 }
 async function saveEvent(form){
  const [,id='',day='']=form.dataset.form.split(':'),v=Object.fromEntries(new FormData(form))
  const fail=(text,name)=>{const e=Error(text);e.field=name;throw e}
  const title=String(v.title||'').trim()
  if(!title)fail('写一句要做什么','title')
  if(!isDate(v.on))fail('选一个日期','on')
  if(v.end&&!v.start)fail('只填了结束时间，开始时间也填一下','start')
  // An evening that runs past midnight is fine; anything else that ends before it starts is a slip.
  if(v.end&&v.end<v.start&&!(v.start>='18:00'&&v.end<='08:00'))fail('结束时间比开始时间早，改一下','end')
  if(v.repeat&&v.until&&v.until<v.on)fail('重复的截止日期要晚于第一次','until')
  const base={title,on:v.on,start:v.start||'',end:v.end||'',place:String(v.place||'').trim(),who:names(v.people),project:v.project||'',note:String(v.note||'').trim(),remind:v.remind===''?null:Number(v.remind)}
  const e=id?co().events.find(x=>x.id===id):null
  if(id)ensure(e,'这条日程已经不在了')
  if(e?.repeat&&v.scope!=='all'){
   const old={...e,on:day},as=x=>JSON.stringify([x.title,x.on,x.start||'',x.end||'',x.place||'',x.who||[],x.project||'',x.note||'',x.remind??''])
   if(as({...base,remind:base.remind??''})===as(old)){closeDialog();return notice('没有改动')}
   // One occurrence: it leaves the series and becomes a single event. Added before the day is skipped, so a failure
   // in between shows the item twice instead of losing it.
   await save({type:'c-event',...base,repeat:'',until:''})
   await save({type:'c-event-status',id,status:'cancelled',on:day})
   ui.from=monday(base.on);draw()
   return notice('已改好 '+md(day)+' 这一次，其他几次不变')
  }
  await same(()=>save({type:'c-event',...(id?{id}:{}),...base,repeat:v.repeat||'',until:v.repeat&&v.until||''}))
  // Show the week it is in, unless one of its days is on screen already.
  const now=id?co().events.find(x=>x.id===id):co().events.find(x=>x.id===s.changes[0].id)
  if(view===13&&now&&!Company.occurrences(now,ui.from,shift(ui.from,6)).length){ui.from=monday(now.on);draw()}
 }

 // ---------- 日程：接入与导出 ----------
 const linkHelp=[
  ['Outlook','网页版或新版 Outlook：设置 → 日历 → 共享日历，在「发布日历」里选好日历和权限，点「发布」，复制 ICS 那条链接。'],
  ['苹果日历','在日历列表里点这个日历旁边的共享或 ⓘ 按钮，打开「公开日历」，再拷贝链接。webcal 开头的也可以直接贴。'],
  ['飞书、钉钉','它们多数用账号同步，不一定提供这种链接。日历设置里能找到「订阅链接」就贴在这里；能导出 .ics 文件就用下面的「导入文件」。都没有的话，把安排复制成一段文字发给助手，它可以帮你记进来。'],
  ['其他日历','在设置里找「订阅」「ICS」或「iCal」。网址是 https 或 webcal 开头的就能用。']
 ]
 async function syncSheet(){
  if(!online())return openSheet(hint('接入日历需要在自己电脑上运行的工作台，这个页面做不了。')+(co().events.length?'<div class="dlgActions"><span class="spacer"></span>'+b('导出我的日程','co:ics','plain','download')+'</div>':''),{title:'接入其他日历'})
  openBox('接入其他日历',
   '<h3 class="coSub">订阅链接，之后自动更新</h3>'+field('日历的链接','url','','text',2000,false)+field('叫什么（选填）','name','','text',40,false)+
   '<div class="tools coGap">'+b('接入','co:subscribe','mainBtn','link-2')+'</div>'+
   formFold('链接在哪里找',linkHelp.map(([k,t])=>row(k,t)).join(''),'info')+
   '<h3 class="coSub">导入文件，只导入一次</h3>'+hint('选一个从别的日历导出的 .ics 文件。同一个文件再导一次，不会重复。')+
   '<div class="tools coGap"><label class="softBtn setFile wSkip">'+ic('upload')+'<span>选 .ics 文件</span><input type="file" id="coIcs" accept=".ics,text/calendar" hidden></label></div>'+
   '<div id="coCals">'+calsHTML()+'</div>'+
   '<h3 class="coSub">把这里的日程拿出去</h3>'+hint('存成 .ics 文件，可以导入手机日历、飞书、Outlook 等。')+'<div class="tools coGap">'+b('导出我的日程','co:ics','plain','download')+'</div>','coSync')
  await loadCals()
 }
 const isCal=x=>x.kind==='calendar'||x.kind==='file'
 function calsHTML(){
  if(ui.calError)return '<p class="setInfo warnText" role="alert">'+h(ui.calError)+'</p>'
  const list=(cals()||[]).filter(isCal)
  if(!list.length)return ''
  return '<h3 class="coSub">已经接入的</h3><ul class="setList">'+list.map(x=>'<li data-key="cal-'+h(x.id)+'"><span><b>'+h(x.name||'日历')+'</b><small>'+h([x.kind==='file'?'导入的文件':x.where,x.count!=null?x.count+' 条':'',x.at?(x.kind==='file'?'导入于 ':'更新于 ')+setWhen(x.at):''].filter(Boolean).join(' · '))+'</small>'+(x.error?'<small class="warnText">'+h(x.error)+'</small>':'')+'</span><span class="setCtl">'+(x.kind==='calendar'?b('更新','co:calRefresh:'+x.id,'link','refresh-cw'):'')+b('移除','co:calRemove:'+x.id,'link','trash-2')+'</span></li>').join('')+'</ul>'
 }
 const paintCals=()=>{const box=at('coCals');if(box)morph(box,calsHTML())}
 async function loadCals(){
  const of=space
  try{ui.cals=(await api('brain/sources')).items||[];ui.calsOf=of;ui.calError=''}
  catch(e){ui.calError=e?.status===404?'':errorText(e)}
  paintCals()
 }
 async function source(body,done){
  const r=await api('brain/sources',{method:'POST',body,timeout:60000})
  if(Array.isArray(r.items)){ui.cals=r.items;ui.calsOf=space;if(typeof setData!=='undefined'&&setData.sources)setData.sources.items=r.items}
  ui.calError=''
  await stateReload();paintCals()
  if(done)notice(typeof done==='function'?done(r):done)
  return r
 }
 async function subscribe(){
  const f=at('form').elements,url=String(f.url.value||'').trim().replace(/^webcals?:\/\//i,'https://')
  if(!url){const e=Error('把日历的链接贴进来');e.field='url';throw e}
  if(!/^https:\/\/[^\s/]+\.[^\s/]+/i.test(url)){const e=Error('这不像日历链接。链接应该是 https 或 webcal 开头');e.field='url';throw e}
  try{await source({op:'add-calendar',url,name:String(f.name.value||'').trim()},'已接入，之后会自动更新')}
  // Nothing was stored, so nothing will be tried again by itself.
  catch(e){if(e?.message)e.message=e.message.replace('过一会儿会自动再试','过一会儿再接一次');throw e}
  f.url.value='';f.name.value=''
 }
 async function importIcs(file){
  ensure(file.size<=5*1024*1024,'这个文件超过 5 MB，请分几次导出再导入')
  const text=await file.text()
  ensure(/BEGIN:VCALENDAR/i.test(text),'这个文件里没有日程。请选从日历导出的 .ics 文件')
  await source({op:'add-calendar',text,name:file.name.replace(/\.ics$/i,'').slice(0,40)},'已导入「'+cap(file.name,24)+'」')
 }
 // iCalendar text of the boss's own events. Times have no zone on purpose: every calendar reads them as local time.
 function icsText(events,stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z'){
  const esc=v=>String(v||'').replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/([,;])/g,'\\$1')
  const day=x=>x.replaceAll('-',''),when=(on,t)=>day(on)+'T'+t.replace(':','')+'00'
  const rule={daily:'FREQ=DAILY',weekly:'FREQ=WEEKLY',biweekly:'FREQ=WEEKLY;INTERVAL=2',monthly:'FREQ=MONTHLY',yearly:'FREQ=YEARLY'}
  // Other calendars leave out a month without a 31st; here it falls on the last day, so that is what the file says.
  const end=e=>{const n=+e.on.slice(8),last=k=>';BYMONTHDAY='+Array.from({length:k-27},(_,i)=>28+i).join(',')+';BYSETPOS=-1';return e.repeat==='monthly'&&n>28?last(n):e.repeat==='yearly'&&e.on.slice(5)==='02-29'?';BYMONTH=2'+last(29):''}
  const out=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//workbench//calendar//CN','CALSCALE:GREGORIAN']
  for(const e of events){
   out.push('BEGIN:VEVENT','UID:'+esc(e.uid||e.id+'@workbench'),'DTSTAMP:'+stamp,'SUMMARY:'+esc(e.title))
   if(e.start)out.push('DTSTART:'+when(e.on,e.start),'DTEND:'+(e.end?when(e.end<e.start?shift(e.on,1):e.on,e.end):mins(e.start)+60<1440?when(e.on,clock(mins(e.start)+60)):when(shift(e.on,1),clock(mins(e.start)+60-1440))))
   else out.push('DTSTART;VALUE=DATE:'+day(e.on),'DTEND;VALUE=DATE:'+day(shift(e.on,1)))
   if(rule[e.repeat])out.push('RRULE:'+rule[e.repeat]+end(e)+(e.until?';UNTIL='+(e.start?when(e.until,'23:59'):day(e.until)):''))
   for(const x of e.repeat&&e.skips||[])out.push(e.start?'EXDATE:'+when(x,e.start):'EXDATE;VALUE=DATE:'+day(x))
   if(e.place)out.push('LOCATION:'+esc(e.place))
   const note=[e.who?.length?'和：'+e.who.join('、'):'',e.note].filter(Boolean).join('\n');if(note)out.push('DESCRIPTION:'+esc(note))
   out.push('END:VEVENT')
  }
  out.push('END:VCALENDAR')
  // Lines are folded at 75 bytes, never inside a character.
  const size=c=>c<'\x80'?1:c<'\u0800'?2:c.length>1?4:3
  return out.map(line=>{let n=0,r='';for(const c of line){if(n+size(c)>74){r+='\r\n ';n=1}r+=c;n+=size(c)}return r}).join('\r\n')+'\r\n'
 }
 function exportIcs(){
  // What came in by link is in another calendar already; sending it back would show it there twice.
  const all=co().events.filter(x=>x.status!=='cancelled'),list=all.filter(x=>!(brought(x)&&cals()?.some(c=>c.kind==='calendar'&&'cal:'+c.id===x.source))),left=all.length-list.length
  ensure(list.length,left?'这里的日程都是从别的日历接进来的，不用再导出':'还没有日程可以导出')
  download('日程-'+d+'.ics',new Blob([icsText(list)],{type:'text/calendar;charset=utf-8'}))
  notice('已导出 '+list.length+' 条日程'+(left?'，从别的日历接进来的没有重复导出':''))
 }

 // ---------- 公司资产：数据 ----------
 const typeName={text:'文字',long:'长文字',number:'数字',money:'金额',date:'日期',select:'选项',person:'人',project:'项目',phone:'电话',check:'是 / 否'}
 const typeLabel=t=>t==='project'?term():typeName[t]||'文字'
 const numeric=f=>f.type==='money'||f.type==='number'
 const alerts=()=>Company.alerts(st(),d,{ahead:0})
 const money=n=>Number(n||0).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
 const plain=n=>Number(n||0).toLocaleString('zh-CN',{maximumFractionDigits:4})
 const dayWords=n=>n<0?'过期 '+-n+' 天':n===0?'今天到期':n===1?'明天到期':'还有 '+n+' 天'
 const ledgerIcon=l=>typeof icons!=='undefined'&&Object.hasOwn(icons,l.icon||'')?l.icon:'clipboard-list'
 function ledgerOf(id){const l=co().ledgers.find(x=>x.id===id);ensure(l,'这本台账已经不在了');return l}
 // The open ledger lives in the browser's history entry, so Back returns to the list and a reload stays where it was.
 function chosen(){
  const now=typeof history!=='undefined'?history.state:null
  if(now&&now.sw!=='sheet')ui.shown=now.ledger||''
  return co().ledgers.some(x=>x.id===ui.shown)?ui.shown:''
 }
 function openLedger(id){
  ledgerOf(id)
  if(sheetShown())closeDialog()
  const here=view===14
  if(!here)goto(14)
  ui.shown=id
  try{if(here)history.pushState({sw:'page',ledger:id},'',location.href);else history.replaceState({...(history.state||{}),sw:'page',ledger:id},'',location.href)}catch{}
  draw();window.scrollTo(0,0)
 }
 function closeLedger(){
  ui.shown=''
  try{if(history.state?.ledger){const {ledger,...rest}=history.state;history.replaceState(rest,'',location.href)}}catch{}
  draw();window.scrollTo(0,0)
 }
 if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('popstate',e=>{
  // The shell has already handled the page; only the choice between the list and one ledger is left.
  if(typeof view==='undefined'||view!==14||!s||sheetShown())return
  const id=e.state?.sw==='sheet'?ui.shown:e.state?.ledger||''
  if(id!==ui.shown){ui.shown=id;draw()}
 })
 const rowsOf=(id,opts={})=>Company.table(st(),id,{...opts,limit:20000,day:d})
 const sums=(fields,rows)=>Object.fromEntries(fields.filter(numeric).map(f=>[f.key,rows.reduce((n,r)=>n+(Number(r.values[f.key])||0),0)]))

 // ---------- 公司资产：总览 ----------
 const profileFields=[['industry','行业','例如，火锅店、汽车维修、服装批发',60],['about','公司是做什么的','一两句话，像跟新来的人介绍一样',1000],['products','卖什么、提供什么服务','主要的产品、服务和价位',1000],['customers','客户是谁','主要客户、从哪里来',1000],['goals','今年最想办成的事','例如，再开一家店、把应收款收回来',1000],['address','地址','',200],['style','做事和写东西的习惯','例如，说话简短客气，报价单一律用公司全称',1000]]
 function alertHTML(x){
  return button(x.kind==='event'?'co:event:'+String(x.ref).replace(/^event:/,''):'co:entry:'+String(x.ref).replace(/^entry:/,''),
   '<span class="tag '+(x.level==='late'?'danger':x.level==='today'?'warn':'outline')+'">'+h(dayWords(x.days))+'</span><span class="coWhat"><b>'+h(x.title)+'</b><small>'+h([x.ledgerName,x.field&&x.date?x.field+' '+ymd(x.date):x.date?ymd(x.date):''].filter(Boolean).join(' · '))+'</small></span>'+ic('chevron-right'),
   'coLine coAlert',' data-key="al'+h(x.ref+x.field)+'"'+(x.date?' data-on="'+h(x.date)+'"':''))
 }
 function cardHTML(l,sum,due){
  // A record with two dates is one record: counted once, by its more urgent date (the list is sorted by it).
  const refs=new Set(),mine=due.filter(x=>x.ledger===l.id&&!refs.has(x.ref)&&refs.add(x.ref)),late=mine.filter(x=>x.level==='late').length
  const m=l.fields.find(f=>f.type==='money'),total=m?sum?.sums?.[m.name]:null,count=sum?.count??0
  return button('co:ledger:'+l.id,'<span class="coLedName">'+ic(ledgerIcon(l))+'<b>'+h(l.name)+'</b><small>'+count+' 条</small></span>'+
   '<span class="coLedFoot">'+(mine.length?'<span class="coLedDue" data-level="'+(late?'late':'soon')+'">'+(late?late+' 条过期':'')+(late&&mine.length>late?'，':'')+(mine.length>late?mine.length-late+' 条快到了':'')+'</span>':'<span class="coLedDue">'+h(count?'没有要处理的':'还没有内容')+'</span>')+
   // Money that comes in and money that goes out are never one number, and what is paid already is off it.
   (sum?.owed?.count?'<span class="coLedSum">'+([['in','还要收'],['out','还要付'],['other','还差']].filter(([k])=>sum.owed[k]).map(([k,t])=>'<small>'+t+'</small><b>'+h(money(sum.owed[k]))+'</b>').join('')||'<small>'+h(m.name)+'</small><b>都结清了</b>')+'</span>':
    m&&count?'<span class="coLedSum"><small>'+h(m.name)+(l.done?.field?'（未了结）':'合计')+'</small><b>'+h(money(total))+'</b></span>':'')+'</span>','coLed','data-key="led-'+h(l.id)+'"')
 }
 function profileLine(){
  const p=co().profile||{},filled=profileFields.filter(([k])=>String(p[k]||'').trim()).length
  return button('co:profile',ic('briefcase-business')+'<span class="coWhat"><b>公司档案</b><small>'+h(filled?cap([p.industry,p.about].filter(Boolean).join(' · ')||'已填 '+filled+' 项',60)+(filled<profileFields.length?'（还有 '+(profileFields.length-filled)+' 项没填）':''):'行业、产品、客户、目标。填好后，助手做事会更贴合你的公司。')+'</small></span>'+ic('chevron-right'),'coLine')
 }
 function ledgers(){
  const id=chosen()
  if(id)return ledgerPage(ledgerOf(id))
  const list=co().ledgers,due=list.length?alerts().filter(x=>x.kind==='entry'):[],sum=new Map(list.length?Company.summary(st(),d).ledgers.map(x=>[x.id,x]):[])
  const files=(s.assets||[]).length,lib=typeof libraryName==='function'?libraryName():globalThis.deskPrefs?.library||'资料库',all=ui.allDue?due:due.slice(0,5)
  return head('公司资产',list.length?b('新建台账','co:ledgerNew','mainBtn','plus'):'','合同、证照、应收款、库存、客户，都在这里管，快到期的会提醒。')+
  (list.length?
   (due.length?'<section class="coDue"><h2>要处理的<small>'+due.length+' 条</small></h2>'+all.map(alertHTML).join('')+(due.length>5?b(ui.allDue?'收起':'看全部 '+due.length+' 条','co:allDue','link','chevron-down'):'')+'</section>':'')+
   '<div class="coLeds">'+list.map(l=>cardHTML(l,sum.get(l.id),due)).join('')+'</div>':
   '<div class="empty">'+ic('clipboard-list')+'<b>还没有台账</b><p>台账就是一张会提醒的表：合同哪天到期、谁还欠你钱、证照什么时候年检。手上有现成的 Excel，粘贴进来或者发给助手，就能直接变成台账。</p><div class="tools">'+b('选一个样式开始','co:ledgerNew','mainBtn','plus')+b('从 Excel 粘贴','co:paste','plain','copy')+askBtn('发文件给助手','ledger')+'</div></div>')+
  '<section class="coRest">'+profileLine()+button('co:library',ic('library-big')+'<span class="coWhat"><b>'+h(lib)+'</b><small>'+h(files?files+' 份文件和资料':'图片、文档和其他文件放在这里')+'</small></span>'+ic('chevron-right'),'coLine')+'</section>'
 }

 // ---------- 一本台账 ----------
 function viewOf(id){
  if(ui.view?.id!==id)ui.view={id,q:'',sort:null,where:{},due:false,old:false,rows:60}
  return ui.view
 }
 function queryRows(l,v=viewOf(l.id)){
  const where=Object.entries(v.where).filter(([k,x])=>x&&l.fields.some(f=>f.key===k)).map(([field,value])=>({field,op:'=',value}))
  const t=rowsOf(l.id,{where,q:v.q.trim(),archived:v.old,...(v.sort?{sort:v.sort}:{})})
  const due=new Map();for(const x of alerts())if(x.ledger===l.id){const k=String(x.ref).replace(/^entry:/,'');if(!due.has(k))due.set(k,x)}
  const rows=v.due?t.rows.filter(r=>due.has(r.id)):t.rows
  return {rows,due,sums:sums(l.fields,rows)}
 }
 const shownText=(l,r,f)=>{const x=r.shown?.[f.key];return x!=null?String(x):String(Company.display(st(),f,r.values[f.key])??'')}
 function cellHTML(l,r,f,due){
  const v=r.values[f.key],text=v==null||v===''||v===false?'':shownText(l,r,f)
  if(!text)return ''
  if(f.type==='select')return '<span class="tag '+(l.done?.field===f.key&&(l.done.values||[]).includes(v)?'ok':'outline')+'">'+h(text)+'</span>'
  if(f.type==='date'&&due&&(due.field===f.name||due.field===f.key))return '<span class="coDate">'+h(text)+'<em class="coDueTag" data-level="'+h(due.level)+'">'+h(dayWords(due.days))+'</em></span>'
  if(f.type==='long')return h(cap(text,60))
  return h(text)
 }
 function tableHTML(l){
  const v=viewOf(l.id),{rows,due,sums:total}=queryRows(l,v),fields=l.fields
  if(!rows.length){
   const filtered=v.q.trim()||v.due||Object.values(v.where).some(Boolean)
   if(filtered)return '<div class="blank">没有符合条件的记录。'+b('清空条件','co:clear','plain','rotate-ccw')+'</div>'
   if(v.old)return '<div class="blank">没有归档的记录。</div>'
   return '<div class="empty">'+ic(ledgerIcon(l))+'<b>还没有内容</b><p>可以一条条加，也可以把 Excel 里的表格整块复制过来。</p><div class="tools">'+b('加一条','co:entryNew:'+l.id,'mainBtn','plus')+b('从 Excel 粘贴','co:paste:'+l.id,'plain','copy')+askBtn('发文件给助手','entries')+'</div></div>'
  }
  const notes=rows.some(r=>r.note),name=(r,i)=>i?'':'<button type="button" class="coRowOpen" data-act="'+h('co:entry:'+r.id)+'">'
  const headRow=fields.map(f=>{
   const on=v.sort?.field===f.key?v.sort.dir:''
   return '<th scope="col"'+(numeric(f)?' class="num"':'')+' aria-sort="'+(on==='asc'?'ascending':on==='desc'?'descending':'none')+'"><button type="button" data-act="'+h('co:sort:'+f.key)+'" title="点一下排序">'+h(colName(f))+'<i aria-hidden="true">'+(on==='asc'?'↑':on==='desc'?'↓':'')+'</i></button></th>'
  }).join('')
  const body=rows.slice(0,v.rows).map(r=>{
   const x=due.get(r.id)
   return '<tr data-key="r-'+h(r.id)+'" data-act="'+h('co:entry:'+r.id)+'"'+(x?' data-level="'+h(x.level)+'"':'')+'>'+fields.map((f,i)=>{
    const c=cellHTML(l,r,f,x)
    return '<td data-label="'+h(colName(f))+'"'+(numeric(f)?' class="num"':f.type==='date'?' class="day"':'')+(c||!i?'':' data-empty="yes"')+'>'+name(r,i)+(c||(i?'':h(r.title||'没写名称')))+(i?'':'</button>')+'</td>'
   }).join('')+(notes?'<td data-label="备注" class="note"'+(r.note?'':' data-empty="yes"')+'>'+h(cap(r.note||'',40))+'</td>':'')+'</tr>'
  }).join('')
  const foot=fields.some(numeric)?'<tfoot><tr>'+fields.map((f,i)=>numeric(f)?'<td class="num" data-label="'+h(f.name)+'合计">'+h(f.type==='money'?money(total[f.key]):plain(total[f.key]))+'</td>':i?'<td data-empty="yes"></td>':'<th scope="row">合计 '+rows.length+' 条</th>').join('')+(notes?'<td data-empty="yes"></td>':'')+'</tr></tfoot>':''
  // The total counts everything on the page; what is still open is the number the boss acts on.
  const open=l.done&&!v.old?rows.filter(r=>!r.done):rows,cash=fields.find(f=>f.type==='money'),owed=v.old?null:Company.owed(l,rows)
  const still=owed?.count&&(owed.in||owed.out||owed.other)?Company.owedText(owed):''
  const left=open.length&&open.length<rows.length?'。还没了结 '+open.length+' 条'+(owed?.count?'，'+Company.owedText(owed):cash?'，'+cash.name+' '+money(sums([cash],open)[cash.key]):''):still?'。'+still:''
  return '<div class="coTableBox" tabindex="0" role="region" aria-label="'+h(l.name)+'"><table class="coTable"><thead><tr>'+headRow+(notes?'<th scope="col">备注</th>':'')+'</tr></thead><tbody>'+body+'</tbody>'+foot+'</table></div>'+
   '<p class="coCount">'+(rows.length>v.rows?'显示前 '+v.rows+' 条，共 '+rows.length+' 条'+h(left)+' '+b('再看 60 条','co:more','link','chevron-down'):'共 '+rows.length+' 条'+h(left))+'</p>'
 }
 function ledgerPage(l){
  const v=viewOf(l.id),pick=l.fields.filter(f=>f.type==='select'&&f.options?.length).slice(0,3),dated=l.fields.some(f=>f.type==='date'&&f.remind!=null)
  const any=co().entries.some(x=>x.ledger===l.id)
  return '<div class="coLedger" data-key="ledger-'+h(l.id)+'"><div class="crumb">'+b('全部台账','co:ledgers','link','arrow-left')+'</div>'+
  head(l.name,(any?b('导出','co:csv:'+l.id,'link','download'):'')+b('改列和名称','co:ledgerEdit:'+l.id,'link','sliders-horizontal')+b('从 Excel 粘贴','co:paste:'+l.id,'plain','copy')+b('加一条','co:entryNew:'+l.id,'mainBtn','plus'),l.about||'')+
  (any?'<div class="coFilters"><div class="query">'+ic('search')+'<input type="search" id="coFind" autocomplete="off" enterkeyhint="search" aria-label="在这本台账里找" placeholder="在这本台账里找" value="'+h(v.q)+'"></div>'+
   pick.map(f=>'<select data-co-filter="'+h(f.key)+'" aria-label="按'+h(f.name)+'筛选">'+opts([['','全部'+f.name],...f.options.map(x=>[x,x])],v.where[f.key]||'')+'</select>').join('')+
   (dated?'<button type="button" class="queuePill" data-act="co:onlyDue" aria-pressed="'+v.due+'">只看要处理的</button>':'')+
   '<button type="button" class="queuePill" data-act="co:onlyOld" aria-pressed="'+v.old+'">已归档的</button></div>':'')+
  '<div id="coRows">'+tableHTML(l)+'</div></div>'
 }
 const repaint=()=>{const id=chosen(),box=at('coRows');if(id&&box)morph(box,tableHTML(ledgerOf(id)))}

 // ---------- 一条记录 ----------
 const inputName=i=>'v'+i
 function inputHTML(f,i,v){
  const name=inputName(i),label=colName(f)+(f.required?'':'（选填）'),need=!!f.required,text=v==null?'':String(v)
  if(f.type==='long')return area(label,name,text,2000,need)
  if(f.type==='date')return field(label,name,text,'date',10,need)
  if(f.type==='select'){const list=[...(f.options||[])];if(text&&!list.includes(text))list.push(text);return select(label,name,[['','请选择'],...list.map(x=>[x,x])],text)}
  if(f.type==='check')return '<label class="tick"><input type="checkbox" name="'+name+'" value="1"'+(v===true?' checked':'')+'>'+h(f.name)+'</label>'
  if(numeric(f))return '<label>'+h(f.type==='money'&&!/[（(]/.test(f.name)?f.name+'（元'+(need?'':'，选填')+'）':label)+'<input type="text" inputmode="decimal" name="'+name+'" maxlength="40" autocomplete="off" value="'+h(text)+'"'+(need?' required':'')+'></label>'
  if(f.type==='phone')return '<label>'+h(label)+'<input type="tel" name="'+name+'" maxlength="40" value="'+h(text)+'"'+(need?' required':'')+'></label>'
  const list=f.type==='person'?people().map(x=>x.name):f.type==='project'?openProjects().map(x=>x.name):null
  return '<label>'+h(label)+'<input type="text" name="'+name+'" maxlength="120" value="'+h(list&&text?Company.display(st(),f,v):text)+'"'+(list?.length?' list="co-list-'+i+'"':'')+(need?' required':'')+'></label>'+(list?.length?'<datalist id="co-list-'+i+'">'+list.slice(0,200).map(x=>'<option value="'+h(x)+'">').join('')+'</datalist>':'')
 }
 function entryForm(ledgerId,id=''){
  const e=id?co().entries.find(x=>x.id===id):null
  if(id)ensure(e,'这条记录已经不在了')
  const l=ledgerOf(e?e.ledger:ledgerId)
  if(e?.archived)return openSheet(hint('这条已经归档，不再提醒。要改的话，放回台账再改。')+l.fields.filter(f=>e.values[f.key]!=null&&e.values[f.key]!=='').map(f=>row(colName(f),Company.display(st(),f,e.values[f.key]))).join('')+(e.note?row('备注',e.note):'')+'<div class="dlgActions"><span class="spacer"></span>'+b('放回台账','co:entryBack:'+e.id,'mainBtn','undo-2')+'</div>',{title:Company.entryTitle(st(),e)||l.name})
  // Short fields sit two by two; a long text or a tick box takes the whole width.
  const parts=[],wide=f=>f.type==='long'||f.type==='check'
  for(let i=0;i<l.fields.length;){
   const f=l.fields[i],g=l.fields[i+1],one=inputHTML(f,i,e?.values?.[f.key])
   if(i&&!wide(f)&&g&&!wide(g)){parts.push(duo(one,inputHTML(g,i+1,e?.values?.[g.key])));i+=2}else{parts.push(one);i++}
  }
  const phone=l.fields.filter(f=>f.type==='phone').map(f=>e?.values?.[f.key]).find(Boolean),call=phone?String(phone).replace(/[^\d+]/g,''):''
  openBox(e?Company.entryTitle(st(),e)||l.name:'加一条 · '+l.name,parts.join('')+area('备注（选填）','note',e?.note||'',2000,false)+
   (e?'<div class="tools coMoreActs">'+(call?'<a class="link" href="tel:'+h(call)+'">'+ic('smartphone')+'打电话</a>':'')+b('归档，不再提醒','co:entryOld:'+e.id,'link','archive')+'</div>':''),
   'coEntry:'+l.id+':'+id,'保存')
 }
 async function saveEntry(form){
  const [,ledgerId='',id='']=form.dataset.form.split(':'),l=ledgerOf(ledgerId),e=id?co().entries.find(x=>x.id===id):null
  if(id)ensure(e,'这条记录已经不在了')
  const values={}
  l.fields.forEach((f,i)=>{
   const el=form.elements.namedItem(inputName(i));if(!el)return
   const raw=f.type==='check'?el.checked:String(el.value||'').trim(),old=e?.values?.[f.key]
   if(raw===''){if(old!=null&&old!=='')values[f.key]='';return}
   let v
   try{v=Company.normalize(st(),f,raw,d)}catch(x){x.field=inputName(i);throw x}
   if(e?old!==v&&!(f.type==='check'&&!v&&old==null):v!==false)values[f.key]=v
  })
  const note=String(form.elements.note.value||'').trim()
  if(e){
   if(!Object.keys(values).length&&note===(e.note||'')){closeDialog();return notice('没有改动')}
   return save({type:'c-entry',id,values,...(note!==(e.note||'')?{note}:{})})
  }
  ensure(Object.keys(values).length,'至少填一项内容')
  await save({type:'c-entry',ledger:l.id,values,...(note?{note}:{})})
  noticeAction(s.changes[0].msg,'再加一条',()=>entryForm(l.id))
 }

 // ---------- 建台账、改列 ----------
 const F=(name,type='text',more={})=>({name,type,...more})
 const starts=[
  {name:'合同',icon:'file-text',about:'签了哪些合同，什么时候到期',fields:[F('合同名称','text',{required:true}),F('对方'),F('金额','money'),F('签订日期','date'),F('到期日期','date',{remind:30}),F('状态','select',{options:['执行中','已到期','已终止']}),F('经手人','person')],done:['状态',['已到期','已终止']]},
  {name:'应收款',icon:'arrow-down-to-line',about:'谁还欠我们钱',fields:[F('客户','text',{required:true}),F('事由'),F('金额','money'),F('约定收款日','date',{remind:3}),F('状态','select',{options:['未收','部分收到','已收']}),F('电话','phone')],done:['状态',['已收']]},
  {name:'应付款',icon:'arrow-up-right',about:'我们要付给谁',fields:[F('付给谁','text',{required:true}),F('事由'),F('金额','money'),F('付款日','date',{remind:3}),F('状态','select',{options:['未付','部分已付','已付']})],done:['状态',['已付']]},
  {name:'证照',icon:'clipboard-check',about:'营业执照、许可证、健康证的有效期',fields:[F('证照名称','text',{required:true}),F('证号'),F('持有人'),F('办理日期','date'),F('到期日期','date',{remind:30}),F('放在哪里')]},
  {name:'客户',icon:'users-round',about:'老客户和正在谈的客户',fields:[F('客户名称','text',{required:true}),F('联系人'),F('电话','phone'),F('来源'),F('阶段','select',{options:['刚认识','在谈','已成交','暂时不做']}),F('下次联系','date',{remind:0}),F('需求','long')],done:['阶段',['暂时不做']]},
  {name:'供应商',icon:'box',about:'进货和外协找谁',fields:[F('供应商','text',{required:true}),F('供什么'),F('联系人'),F('电话','phone'),F('账期'),F('评价','long')]},
  {name:'库存',icon:'layers',about:'还剩多少，什么时候该补',fields:[F('名称','text',{required:true}),F('规格'),F('数量','number'),F('单位'),F('单价','money'),F('保质期到','date',{remind:15}),F('放在哪里')]},
  {name:'设备',icon:'monitor',about:'买了什么设备，什么时候保养',fields:[F('设备名称','text',{required:true}),F('编号'),F('购买日期','date'),F('价格','money'),F('下次保养','date',{remind:7}),F('保管人','person')]},
  {name:'固定开支',icon:'calendar-days',about:'房租、水电、社保这些要按时交的钱',fields:[F('项目名称','text',{required:true}),F('金额','money'),F('下次付款','date',{remind:5}),F('多久一次','select',{options:['每月','每季度','每半年','每年']}),F('付给谁')]}
 ]
 function startSheet(){
  const have=new Set(co().ledgers.map(x=>x.name))
  openSheet(hint('选一个最接近的，列名下一步都能改。')+'<div class="coStarts">'+starts.map((x,i)=>button('co:start:'+i,ic(x.icon)+'<span class="coWhat"><b>'+h(x.name)+(have.has(x.name)?'<em>已有同名的</em>':'')+'</b><small>'+h(x.about)+'</small></span>'+ic('chevron-right'),'coLine')).join('')+
   button('co:start:x',ic('plus')+'<span class="coWhat"><b>自己定</b><small>从一张空表开始</small></span>'+ic('chevron-right'),'coLine')+
   button('co:paste',ic('copy')+'<span class="coWhat"><b>用现成的 Excel</b><small>复制表格贴进来，列名和内容一起带过来</small></span>'+ic('chevron-right'),'coLine')+
   (helper()?button('co:ask:ledger',ic('message-circle')+'<span class="coWhat"><b>发文件给助手</b><small>它看过文件后，和你商量怎么建</small></span>'+ic('chevron-right'),'coLine'):'')+'</div>',{title:'新建台账'})
 }
 function ledgerForm(id='',from=null){
  const l=id?ledgerOf(id):null,x=l||from||{name:'',about:'',icon:'',fields:[F('名称','text',{required:true}),F('日期','date')]}
  let done=null
  if(l?.done?.field)done={field:l.fields.find(f=>f.key===l.done.field)?.name||'',values:[...(l.done.values||[])]}
  else if(from?.done)done={field:from.done[0],values:[...from.done[1]]}
  const used=new Set(l?co().entries.filter(e=>e.ledger===id).flatMap(e=>Object.keys(e.values||{}).filter(k=>e.values[k]!=null&&e.values[k]!=='')):[])
  ui.ledger={id,icon:x.icon||'',done,fields:x.fields.map(f=>({key:f.key||'',name:f.name,type:f.type,options:(f.options||[]).join('、'),remind:f.remind==null?'':String(f.remind),required:!!f.required,used:used.has(f.key)})),
   had:l?l.fields.map(f=>f.key):[],keepDone:!!l?.done&&l.fields.find(f=>f.key===l.done.field)?.type==='text'}
  const action='coLedger:'+id
  if(typeof draftClear==='function')draftClear(space+'|'+action)
  const empty=l&&!co().entries.some(e=>e.ledger===id)
  openBox(l?'改列和名称':'新建台账',field('台账名称','name',x.name,'text',30)+field('用来做什么（选填）','about',x.about||'','text',300,false)+
   '<h3 class="coSub">有哪些列</h3><div id="coFields">'+fieldsHTML()+'</div>'+
   (l?'<div class="tools coMoreActs">'+(empty?b('删除这本台账','co:ledgerDrop:'+id,'link','trash-2'):'<small>台账里还有记录，所以不能删除整本。不用的记录可以归档。</small>')+'</div>':''),action,l?'保存':'建好台账',true)
 }
 const splitOptions=v=>[...new Set(String(v||'').split(/[、,，;；\n]+/).map(x=>x.trim()).filter(Boolean))].slice(0,40)
 function fieldsHTML(){
  const v=ui.ledger,types=Object.keys(typeName)
  const rows=v.fields.map((f,i)=>'<div class="coField" data-key="f'+i+'-'+h(f.type)+'"><input type="text" data-co-f="'+i+':name" maxlength="30" value="'+h(f.name)+'" placeholder="列名" aria-label="第 '+(i+1)+' 列的名称">'+
   '<select data-co-f="'+i+':type" aria-label="第 '+(i+1)+' 列填什么"'+'>'+opts(types.map(t=>[t,typeLabel(t)]),f.type)+'</select>'+
   ib('去掉这一列','co:fieldDrop:'+i,'x')+
   (f.type==='select'?'<label class="wSkip coFieldMore">可以选<input type="text" data-co-f="'+i+':options" maxlength="1300" value="'+h(f.options)+'" placeholder="用顿号隔开，例如 未收、已收"></label>':'')+
   (f.type==='date'?'<label class="wSkip coFieldMore">到期提醒<select data-co-f="'+i+':remind">'+opts(remindList(f.remind),f.remind)+'</select></label>':'')+'</div>').join('')
  const picks=v.fields.map((f,i)=>({f,i,list:f.type==='select'?splitOptions(f.options):f.type==='check'?[true]:[]})).filter(x=>x.list.length&&x.f.name.trim())
  const reminded=v.fields.some(f=>f.type==='date'&&f.remind!=='')
  return rows+'<div class="tools">'+b('加一列','co:fieldAdd','link','plus')+'</div>'+
   (picks.length&&reminded?'<div class="coDone"><small>选中哪个状态算办完了，办完后不再提醒</small>'+picks.map(({f,i,list})=>'<div class="coDoneRow"><span>'+h(f.name)+'</span>'+list.map(x=>'<button type="button" class="queuePill" data-act="'+h('co:donePick:'+i)+'" data-value="'+h(x===true?'':x)+'" data-key="dp'+i+h(x)+'" aria-pressed="'+!!(v.done?.field===f.name&&v.done.values.includes(x))+'">'+h(x===true?'勾上':x)+'</button>').join('')+'</div>').join('')+'</div>':'')
 }
 const remindList=v=>{const l=[['','不提醒'],['0','当天提醒'],['1','提前 1 天'],['3','提前 3 天'],['5','提前 5 天'],['7','提前一周'],['15','提前 15 天'],['30','提前一个月'],['60','提前两个月']];if(v!==''&&v!=null&&!l.some(x=>x[0]===String(v)))l.push([String(v),'提前 '+v+' 天']);return l}
 const paintFields=()=>{const box=at('coFields');if(box)morph(box,fieldsHTML())}
 // The rule 「哪个状态算办完」 as the command wants it: a field and the chosen values that still exist.
 function doneRule(v,fields){
  if(!v.done?.field)return null
  const f=fields.find(x=>x.name===v.done.field&&['select','check'].includes(x.type)),values=f?v.done.values.filter(x=>f.type==='check'?x===true:f.options.includes(x)):[]
  return f&&values.length?{field:f.key||f.name,values}:null
 }
 function ledgerCommand(name,aboutText,v){
  const rows=v.fields.map(f=>({...f,name:f.name.trim()})).filter(f=>f.name)
  ensure(name,'给台账起个名字','name')
  ensure(rows.length,'至少要有一列')
  const twice=rows.find((f,i)=>rows.findIndex(x=>x.name===f.name)!==i)
  ensure(!twice,'有两列都叫「'+twice?.name+'」，改一个名字')
  const fields=rows.map(f=>({...(f.key?{key:f.key}:{}),name:f.name,type:f.type,...(f.type==='select'?{options:splitOptions(f.options)}:{}),...(f.type==='date'?{remind:f.remind===''?'':Number(f.remind)}:{}),required:!!f.required}))
  const blank=fields.find(f=>f.type==='select'&&!f.options.length)
  ensure(!blank,'「'+blank?.name+'」这一列还没写可以选什么')
  // A column left out of the list would simply stay, so the ones taken off are named.
  const gone=(v.had||[]).filter(k=>!rows.some(f=>f.key===k))
  return {type:'c-ledger',name,about:aboutText,fields,...(gone.length?{remove:gone}:{}),...(v.keepDone?{}:{done:doneRule(v,fields)}),...(v.icon?{icon:v.icon}:{})}
 }
 async function saveLedger(form){
  const [,id='']=form.dataset.form.split(':'),c=ledgerCommand(String(form.elements.name.value||'').trim(),String(form.elements.about.value||'').trim(),ui.ledger)
  await same(()=>save(id?{...c,id}:c))
  if(!id){const made=co().ledgers.find(x=>x.id===s.changes[0].id)||co().ledgers.find(x=>x.name===c.name);if(made)openLedger(made.id)}
 }

 // ---------- 从 Excel 粘贴 ----------
 // Copied cells: tab between columns, quoted when a cell holds a line break. A pasted CSV works too.
 function parseGrid(text){
  const src=String(text||'').replace(/^\ufeff/,'').replace(/\r\n?/g,'\n'),tab=src.includes('\t'),sep=tab?'\t':/^[^\n]*,/.test(src)?',':/^[^\n]*，/.test(src)?'，':'\t'
  const rows=[];let row=[],cell='',quoted=false
  for(let i=0;i<src.length;i++){
   const c=src[i]
   if(quoted){if(c==='"'){if(src[i+1]==='"'){cell+='"';i++}else quoted=false}else cell+=c}
   else if(c==='"'&&cell===''&&src.indexOf('"',i+1)>0)quoted=true
   else if(c===sep){row.push(cell);cell=''}
   else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell=''}
   else cell+=c
  }
  row.push(cell);rows.push(row)
  const kept=rows.map(r=>r.map(x=>x.replace(/\u00a0/g,' ').trim())).filter(r=>r.some(Boolean))
  const n=Math.max(0,...kept.map(r=>r.length));let width=0
  for(let i=0;i<n;i++)if(kept.some(r=>r[i]))width=i+1
  return kept.map(r=>Array.from({length:width},(_,i)=>r[i]||''))
 }
 const looks={
  date:v=>/^\d{4}\s*[-\/.年]\s*\d{1,2}\s*[-\/.月]\s*\d{1,2}\s*日?$/.test(v)||/^\d{1,2}月\d{1,2}日$/.test(v),
  money:v=>/^[¥￥]\s*-?[\d,]+(?:\.\d+)?$/.test(v)||/^-?[\d,]+(?:\.\d+)?\s*万?元$/.test(v),
  number:v=>/^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(v)&&!/^0\d/.test(v),
  phone:v=>/^(?:\+?86[- ]?)?1[3-9]\d{9}$/.test(v)||/^0\d{2,3}-?\d{7,8}$/.test(v)
 }
 // What people type into a cell to say there is nothing in it.
 const nothing=v=>/^(?:[-—–\/\\]+|无|暂无|没有|待定|未定|n\/?a|null)$/i.test(v)
 function guessType(name,cells){
  const list=cells.filter(v=>v&&!nothing(v)),all=f=>list.length>0&&list.every(f)
  // One 「明年」 among the dates must not cost the whole column its reminders: the name of the column decides then.
  const most=(f,hint)=>{const n=list.filter(f).length;return n>=2&&n>=list.length*.6&&hint.test(name)}
  if(all(looks.date)||most(looks.date,/日$|日期|时间|到期|截止/))return 'date'
  if(all(looks.phone))return 'phone'
  const cash=/金额|价|款|费|钱|成本|收入|工资/,sum=v=>looks.number(v)||looks.money(v)
  if(all(looks.money)||all(sum)&&cash.test(name)||most(sum,cash))return 'money'
  if(all(looks.number)&&!list.some(v=>v.replace(/\D/g,'').length>12)&&!/号|编码|年份/.test(name))return 'number'
  if(list.some(v=>v.length>60||v.includes('\n')))return 'long'
  return 'text'
 }
 // A new column from a sheet: its type, the choices of a status column, and a reminder when it holds the day something is due.
 // Old lists are full of past dates; without a way to tell what is finished a reminder would only shout, so then there is none.
 const settled=/^(?:已(?:收|收款|收到|收齐|付|付款|付清|结|结清|结算|完成|办完|还|还清|归还|到货|交货|交付|终止|取消|作废|关闭)|完成|办完|结清|还清|作废|取消|关闭|终止)$/
 function newColumn(key,name,cells){
  const list=cells.filter(Boolean),type=guessType(name,list.slice(0,200)),f={key,name,type}
  if(type==='text'&&/状态|进度|阶段|类型|类别|分类|级别|等级/.test(name)){
   const kinds=[...new Set(list.filter(v=>!nothing(v)))]
   if(kinds.length>1&&kinds.length<=8&&kinds.every(v=>v.length<=10)&&(kinds.length<list.length||/状态|进度|阶段/.test(name))){f.type='select';f.options=kinds}
  }
  return f
 }
 function finishing(fresh,cellsOf){
  const f=fresh.find(x=>x.type==='select'&&/状态|进度|阶段/.test(x.name)&&x.options.some(v=>settled.test(v))),done=f?{field:f.name,values:f.options.filter(v=>settled.test(v))}:null
  for(const x of fresh)if(x.type==='date'&&/到期|截止|约定|有效期|下次|收款|付款|还款|年检|交货/.test(x.name)){
   const days=cellsOf(x).filter(v=>v&&!nothing(v)).map(v=>{try{return Company.normalize(st(),x,v,d)}catch{return ''}}).filter(Boolean)
   if(done||days.filter(v=>v<d).length*2<=days.length)x.remind=7
  }
  return done
 }
 const newField=({name,type,options,remind})=>({name,type,...(options?{options}:{}),...(remind!=null?{remind}:{})})
 const bare=v=>String(v||'').replace(/[（(【\[].*?[）)】\]]/g,'').replace(/[\s*:：/_-]/g,'').toLowerCase()
 function matchColumn(name,fields,taken){
  const free=fields.filter(f=>!taken.has(f.key)),n=bare(name)
  if(!n)return ''
  return (free.find(f=>f.name===name)||free.find(f=>bare(f.name)===n)||free.find(f=>{const x=bare(f.name);return x.length>1&&n.length>1&&(x.includes(n)||n.includes(x))}))?.key||''
 }
 function pasteForm(id=''){
  const l=id?ledgerOf(id):null
  ui.paste={id,name:'',grid:[],headed:true,map:[],match:''}
  openBox(l?'粘贴到「'+l.name+'」':'用现成的表格建台账',hint('在 Excel 或在线表格里选中要的部分，连列名一起复制，贴到下面。')+
   '<label>贴在这里<textarea name="text" id="coPasteText" rows="8" required spellcheck="false" placeholder="'+h('客户\t金额\t收款日\n春风贸易\t12000\t2026/3/5')+'"></textarea></label>'+
   (helper()?'<div class="tools coGap">'+b('文件太大或格式乱，发给助手','co:ask:'+(l?'entries':'ledger'),'link','message-circle')+'</div>':''),'coPaste:'+id,'下一步')
 }
 function startMapping(text){
  const p=ui.paste,l=p.id?ledgerOf(p.id):null
  ensure(String(text||'').length<=3000000,'一次贴得太多了，分几次贴','text')
  const grid=parseGrid(text)
  ensure(grid.length,'没有看到内容，连列名一起复制过来试试','text')
  ensure(grid[0].length<=40,'这张表超过 40 列，只复制需要的几列','text')
  ensure(grid.length<=5001,'这张表超过 5000 行，分几次贴','text')
  p.grid=grid
  // A first row made only of words is taken as the column names; anything with dates or numbers in it is content.
  p.headed=grid.length>1&&grid[0].every(v=>!looks.date(v)&&!looks.number(v)&&!looks.money(v)&&!looks.phone(v))&&grid[0].filter(Boolean).length>=Math.max(1,grid[0].length/2)
  automap(p,l);mapSheet()
 }
 // Every record has a 备注 beside its columns; a pasted column of that name belongs there.
 const noteField={key:'note',name:'备注',type:'long'}
 const targets=l=>{const own=l?.fields||[];return own.some(f=>f.key==='note'||f.name==='备注')?own:[...own,noteField]}
 function automap(p,l){
  const taken=new Set()
  p.map=p.grid[0].map((_,i)=>{
   const name=p.headed?p.grid[0][i]:'',k=p.headed?matchColumn(name,targets(l),taken):l?.fields[i]?.key||''
   if(k){taken.add(k);return k}
   return l?(p.headed&&name?'':'-'):'+'
  })
  p.match=''
 }
 const columnName=(p,i)=>(p.headed&&p.grid[0][i]||'第 '+(i+1)+' 列').slice(0,30)
 const bodyRows=p=>p.headed?p.grid.slice(1):p.grid
 // How the import command compares two values.
 const tag=v=>String(v).normalize('NFKC').toLowerCase().replace(/\s+/g,'')
 // What the import would do: the new columns it creates, the rows that are ready and the ones that cannot be read.
 function plan(p=ui.paste){
  const l=p.id?ledgerOf(p.id):null,rows=bodyRows(p),fresh=[],cols=[],seen=new Set((l?.fields||[]).map(f=>f.name))
  p.map.forEach((to,i)=>{
   if(!to||to==='-')return
   if(to==='+'){
    let name=columnName(p,i),n=2;while(seen.has(name))name=columnName(p,i).slice(0,26)+' '+n++
    seen.add(name)
    const f=newColumn('+'+i,name,rows.map(r=>r[i]))
    fresh.push(f);cols.push({i,f})
   }else{const f=targets(l).find(x=>x.key===to);if(f)cols.push({i,f})}
  })
  const done=finishing(fresh,f=>rows.map(r=>r[+f.key.slice(1)]))
  // The columns every row must have, and (when updating) which records already carry the same value.
  const must=(l?.fields||[]).filter(f=>f.required),keyF=p.match&&cols.find(c=>c.f.key===p.match)?.f,have=new Map()
  if(keyF)for(const e of co().entries)if(e.ledger===l.id&&!e.archived&&e.values[keyF.key]!=null){const k=tag(e.values[keyF.key]);have.set(k,(have.get(k)||0)+1)}
  const good=[],lines=[],bad=[],first=new Map();let moved=0
  rows.forEach((r,n)=>{
   const values={},why=[],aside=[]
   for(const {i,f} of cols){
    if(r[i]===''||nothing(r[i])&&(f.type==='select'?!f.options?.includes(r[i]):!['text','long'].includes(f.type)))continue
    try{const v=Company.normalize(st(),f,r[i],d);if(v!=null&&v!=='')values[f.key]=v}catch(e){
     // In a new ledger nothing depends on the column yet: the row comes in, and the words that do not fit go to its 备注.
     if(l)why.push(errorText(e));else aside.push(f.name+'：'+r[i])
    }
   }
   if(aside.length&&Object.keys(values).length){values.note=[values.note,...aside].filter(Boolean).join('\n').slice(0,2000);moved+=aside.length}
   const hits=keyF&&values[keyF.key]!=null?have.get(tag(values[keyF.key]))||0:0
   // Two rows of the sheet with the same customer and different amounts: importing both would leave only the last one.
   if(keyF&&values[keyF.key]!=null){const k=tag(values[keyF.key]),o=first.get(k);if(!o)first.set(k,{line:n+(p.headed?2:1),values});else if(Object.keys(values).some(f=>o.values[f]!=null&&JSON.stringify(o.values[f])!==JSON.stringify(values[f])))why.push('和第 '+o.line+' 行的「'+keyF.name+'」一样、内容不一样，分不清是两条还是同一条')}
   if(hits>1)why.push('台账里有 '+hits+' 条「'+keyF.name+'」一样的，分不清改哪一条')
   const empty=!hits&&Object.keys(values).length?must.find(f=>values[f.key]==null):null
   if(empty&&!why.length)why.push('「'+empty.name+'」是空的，这一列必须有内容')
   if(why.length)bad.push({line:n+(p.headed?2:1),cells:r,why:why[0]})
   else if(Object.keys(values).some(k=>k!=='note'||l?.fields.some(f=>f.key==='note'))){good.push(values);lines.push(n)}
  })
  return {ledger:l,cols,fresh,done:l?null:done,good,lines,bad,moved,total:rows.length,over:Math.max(0,(l?.fields.length||0)+fresh.length-24)}
 }
 const asWhat=(x,i)=>{const f=x.fresh.find(v=>v.key==='+'+i);return f?'当作'+typeLabel(f.type)+(f.remind!=null?'，提前 '+f.remind+' 天提醒':'')+(x.done?.field===f.name?'，「'+x.done.values.join('」「')+'」算办完':''):''}
 function mapHTML(){
  const p=ui.paste,x=plan(p),l=x.ledger,taken=new Set(p.map.filter(v=>v&&!'+-'.includes(v)))
  const choices=i=>[['-','不要这一列'],...targets(l).filter(f=>!taken.has(f.key)||p.map[i]===f.key).map(f=>[f.key,f.name]),['+','新加一列「'+cap(columnName(p,i),12)+'」']]
  const rows=bodyRows(p),undecided=p.map.filter(v=>v==='').length
  const keyed=x.cols.filter(c=>!c.f.key.startsWith('+')&&['text','phone','number'].includes(c.f.type))
  return '<label class="tick wSkip"><input type="checkbox" id="coHeaded"'+(p.headed?' checked':'')+'>第一行是列名</label>'+
  '<div class="coMap">'+p.map.map((to,i)=>'<div class="coMapRow" data-key="mp'+i+'"><div><b>'+h(columnName(p,i))+'</b><small>'+h(cap(rows.map(r=>r[i]).filter(Boolean).slice(0,3).join('、')||'空的',46))+(to==='+'?'<em>'+h(asWhat(x,i))+'</em>':'')+'</small></div>'+ic('arrow-right')+'<select data-co-map="'+i+'" aria-label="「'+h(columnName(p,i))+'」放到哪一列"'+(to===''?' class="todo"':'')+'>'+opts([...(to===''?[['','选一下放到哪列']]:[]),...choices(i)],to)+'</select></div>').join('')+'</div>'+
  (l&&keyed.length&&co().entries.some(e=>e.ledger===l.id)?'<label class="wSkip coFieldMore">已经有的记录<select id="coMatch">'+opts([['','全部当新的加进去'],...keyed.map(c=>[c.f.key,c.f.name+'一样的就更新，没有的才加'])],p.match)+'</select></label>':'')+
  '<div class="coPlan" role="status"><p><b>'+(x.cols.length?'共 '+x.total+' 行，可以导入 '+x.good.length+' 行':'还没有选要导入的列')+'</b>'+(x.over?'<small class="warnText">一本台账最多 24 列，多了 '+x.over+' 列，把不用的选成「不要这一列」。</small>':'')+(x.moved?'<small>有 '+x.moved+' 格写的不是日期或数字，原来的字会放进那一条的备注。</small>':'')+(undecided?'<small>有 '+undecided+' 列还没选放到哪里，不选就不导入。</small>':'')+'</p>'+
   (x.bad.length?'<details><summary>'+x.bad.length+' 行看不懂，不会导入</summary><ul>'+x.bad.slice(0,8).map(v=>'<li><span>第 '+v.line+' 行</span>'+h(v.why)+'</li>').join('')+'</ul>'+(x.bad.length>8?hint('还有 '+(x.bad.length-8)+' 行没有列出来。'):'')+b('复制这些行，改好再贴','co:copyBad','link','copy')+'</details>':'')+'</div>'
 }
 function mapSheet(){
  const p=ui.paste,l=p.id?ledgerOf(p.id):null
  openBox(l?'粘贴到「'+l.name+'」':'建成台账',(l?'':field('台账叫什么','name',p.name,'text',30))+'<div id="coMapBox">'+mapHTML()+'</div>','coPasteGo:'+p.id,'导入',true)
 }
 const paintMap=()=>{const box=at('coMapBox');if(box)morph(box,mapHTML())}
 async function importRows(form){
  const p=ui.paste;ensure(p?.grid.length,'内容已经不在了，重新贴一次')
  const x=plan(p)
  ensure(x.cols.some(c=>c.f!==noteField),'除了备注，至少再选一列放进来')
  ensure(!x.over,'一本台账最多 24 列，把不用的选成「不要这一列」')
  ensure(x.good.length,'没有可以导入的行，看看上面列出的原因')
  let l=x.ledger,rename=new Map()
  if(!l){
   const name=String(form.elements.name.value||'').trim()
   ensure(name,'给台账起个名字','name');p.name=name
   await save({type:'c-ledger',name,about:'',fields:x.fresh.map(newField),...(x.done?{done:x.done}:{})})
   l=co().ledgers.find(v=>v.id===s.changes[0].id)||co().ledgers.find(v=>v.name===name)
  }else if(x.fresh.length){
   await save({type:'c-ledger',id:l.id,fields:x.fresh.map(newField)})
   l=ledgerOf(l.id)
  }
  for(const f of x.fresh)rename.set(f.key,l.fields.find(v=>v.name===f.name)?.key)
  // Pressing 导入 again after a failure goes on from here: the columns exist now, and rows already in are not sent twice.
  p.id=l.id;for(const {i,f} of x.cols)if(rename.has(f.key))p.map[i]=rename.get(f.key)
  const rows=x.good.map(v=>Object.fromEntries(Object.entries(v).map(([k,y])=>[rename.get(k)||k,y])))
  let done=0
  try{
   // New records go on top, so the last part is sent first and the table keeps the order of the sheet.
   for(let end=rows.length;end>0;end=Math.max(0,end-500)){const part=rows.slice(Math.max(0,end-500),end);await save({type:'c-entries',ledger:l.id,rows:part,...(p.match?{match:p.match}:{})});done+=part.length}
  }catch(e){
   if(done){const sent=new Set(x.lines.slice(rows.length-done)),first=p.headed?1:0;p.grid=p.grid.filter((_,i)=>!sent.has(i-first))}
   // Every finished step closes the sheet, so it is opened again with what is left to do.
   if(sheetShown())paintMap();else mapSheet()
   if(done){e.message='后面 '+done+' 行已经导入，前面 '+(rows.length-done)+' 行没有成功：'+errorText(e);e.human=true}
   throw e
  }
  const left=x.bad.length
  ui.paste=null
  openLedger(l.id)
  notice('已导入 '+rows.length+' 行'+(left?'，有 '+left+' 行看不懂没有导入':''))
 }
 const badText=()=>{const p=ui.paste,x=plan(p);return [...(p.headed?[p.grid[0]]:[]),...x.bad.map(v=>v.cells)].map(r=>r.map(c=>/[\t\n"]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c).join('\t')).join('\n')}

 // ---------- 导出表格 ----------
 // A cell that starts like a formula is kept as text, so opening the file in Excel runs nothing.
 const csvCell=v=>{let t=String(v??'');if(/^[=+\-@\t\r]/.test(t)&&!/^-?\d+(?:\.\d+)?$/.test(t))t="'"+t;return /[",\n\r]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t}
 function csvText(l,rows){
  const notes=rows.some(r=>r.note)
  return '\ufeff'+[[...l.fields.map(f=>f.name),...(notes?['备注']:[])],...rows.map(r=>[...l.fields.map(f=>numeric(f)?r.values[f.key]??'':r.values[f.key]==null||r.values[f.key]===''?'':shownText(l,r,f)),...(notes?[r.note||'']:[])])].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n'
 }
 function exportCsv(id){
  const l=ledgerOf(id),v=viewOf(id),{rows}=queryRows(l,v)
  ensure(rows.length,'没有可以导出的记录')
  download(l.name+'-'+d+'.csv',new Blob([csvText(l,rows)],{type:'text/csv;charset=utf-8'}))
  notice(v.q.trim()||v.due||v.old||Object.values(v.where).some(Boolean)?'只导出了筛选出来的 '+rows.length+' 条':'已导出 '+rows.length+' 条，可以用 Excel 打开')
 }

 // ---------- 公司档案 ----------
 function profileForm(){
  const p=co().profile||{}
  openBox('公司档案',hint('想到什么写什么，都可以不填。助手回答问题、写东西时会参考。')+profileFields.map(([k,label,,max])=>max<=200?field(label+'（选填）',k,p[k]||'','text',max,false):area(label+'（选填）',k,p[k]||'',max,false)).join('')+
   field(term()+'阶段（选填，用顿号隔开，2 到 12 个）','phases',phaseLine(),'text',200,false),'coProfile','保存')
  for(const [k,,sample] of profileFields){const el=at('form').elements[k];if(el&&sample)el.placeholder=sample}
 }
 // The phases shown are the ones in use, wherever they came from; only a change of the boss's own is stored.
 const phaseLine=()=>Company.phasesOf(st()).join('、')
 async function saveProfile(form){
  const p=co().profile||{},set={}
  for(const [k] of profileFields){const v=String(form.elements[k]?.value||'').trim();if(v!==String(p[k]||''))set[k]=v}
  const steps=form.elements.phases&&String(form.elements.phases.value||'').trim()
  if(steps!==undefined&&steps!==phaseLine())set.phases=steps
  if(!Object.keys(set).length){closeDialog();return notice('没有改动')}
  await same(()=>save({type:'c-profile',set}))
 }

 // ---------- 首页的两小块 ----------
 // Both return plain HTML strings for the home page. No calendar, no ledger: they stay out of the way.
 function homeAgenda(){
  if(!s||typeof Company==='undefined')return ''
  const next=shift(d,1),map=byDay(d,next),mine=day=>(map.get(day)||[]).filter(x=>x.kind==='event')
  const today=mine(d),later=mine(next),now=nowMinute()
  // One that runs past midnight is not over before midnight.
  const over=x=>{const a=mins(x.start),z=mins(x.end);return a!==null&&(z===null?a+60:z<a?1440:z)<=now}
  const rows=[...today.filter(x=>!over(x)).map(x=>[x,d]),...later.map(x=>[x,next])],shown=rows.slice(0,5)
  return '<section class="coHome" data-key="co-agenda" aria-label="日程"><div class="coHomeHead"><h2>日程'+(today.length?'<small>今天 '+today.length+' 项</small>':'')+'</h2><div class="tools">'+ib('加日程','co:new:'+d,'plus')+b('看这一周','co:calendar','link')+'</div></div>'+
   (shown.length?shown.map(([x,day],i)=>(day===next&&(!i||shown[i-1][1]===d)?'<p class="coHomeDay">明天</p>':'')+lineHTML(x,day)).join('')+(rows.length>5?b('还有 '+(rows.length-5)+' 项','co:calendar','link'):''):
    '<p class="coNone">'+(today.length?'今天的安排都过去了，明天还没有安排。':'今天和明天没有安排。')+'</p>')+'</section>'
 }
 // Dates from the ledgers, and events somebody wants to hear about early (today and tomorrow are in the agenda above).
 function homeAlerts(){
  if(!s||typeof Company==='undefined')return ''
  const list=alerts().filter(x=>x.kind==='entry'||x.days>1)
  if(!list.length)return ''
  return '<section class="coHome" data-key="co-alerts" aria-label="快到期的"><div class="coHomeHead"><h2>快到期<small>'+list.length+' 条</small></h2><div class="tools">'+b('公司资产','co:ledgers','link')+'</div></div>'+list.slice(0,4).map(alertHTML).join('')+(list.length>4?b('看全部 '+list.length+' 条','co:ledgers','link'):'')+'</section>'
 }

 // ---------- 按钮 ----------
 async function act(a,z='',node=null){
  z=z||''
  const on=node?.dataset?.on||''
  switch(a){
   case 'calendar':if(sheetShown())closeDialog();ui.from=monday(d);return goto(13)
   case 'today':ui.from=monday(d);return draw()
   case 'prev':ui.from=shift(ui.from||monday(d),-7);return draw()
   case 'next':ui.from=shift(ui.from||monday(d),7);return draw()
   case 'pick':{const el=at('coJump');try{el.showPicker()}catch{el?.focus()}return}
   case 'day':return daySheet(z)
   case 'new':return eventForm('',isDate(z)?z:view===13&&ui.from&&!(d>=ui.from&&d<=shift(ui.from,6))?ui.from:d,node?.dataset?.at||'')
   case 'event':{
    if(online()&&!cals()&&brought(co().events.find(x=>x.id===z)))await loadCals()
    return eventForm(z,on)
   }
   case 'evDone':{const back=node?.dataset?.back==='yes',e=co().events.find(x=>x.id===z);ensure(e,'这条日程已经不在了');return undoable({type:'c-event-status',id:z,status:back?'':'done',...(e.repeat&&on?{on}:{})})}
   case 'evCancel':{const e=co().events.find(x=>x.id===z);ensure(e,'这条日程已经不在了');return undoable({type:'c-event-status',id:z,status:'cancelled',...(e.repeat&&on?{on}:{})})}
   case 'evCancelAll':if(!await askSure('以后每次都取消？\n这个重复的日程会整个拿掉，取消后可以马上撤回。',{ok:'都取消',cancel:'先留着'}))return;return undoable({type:'c-event-status',id:z,status:'cancelled'})
   case 'sync':return syncSheet()
   case 'subscribe':return subscribe()
   case 'calRefresh':return source({op:'refresh',id:z},'已更新')
   case 'calRemove':if(!await askSure('移除这个日历？\n以后不再更新，从它带进来的日程也会一起拿掉。原来的日历不受影响。',{ok:'移除'}))return;return source({op:'remove',id:z},'已移除')
   case 'ics':return exportIcs()
   case 'ledgers':if(sheetShown())closeDialog();if(view!==14)return goto(14);return closeLedger()
   case 'ledger':return openLedger(z)
   case 'allDue':ui.allDue=!ui.allDue;return draw()
   case 'library':return goto(2)
   case 'entry':return entryForm('',z)
   case 'entryNew':return entryForm(z)
   case 'entryOld':case 'entryBack':return undoable({type:'c-entry-archive',id:z,...(a==='entryBack'?{restore:true}:{})})
   case 'sort':{const v=viewOf(chosen());v.sort=v.sort?.field!==z?{field:z,dir:'asc'}:v.sort.dir==='asc'?{field:z,dir:'desc'}:null;return repaint()}
   case 'onlyDue':{const v=viewOf(chosen());v.due=!v.due;v.old=false;v.rows=60;return draw()}
   case 'onlyOld':{const v=viewOf(chosen());v.old=!v.old;v.due=false;v.rows=60;return draw()}
   case 'clear':{const v=viewOf(chosen());Object.assign(v,{q:'',where:{},due:false,rows:60});const el=at('coFind');if(el)el.value='';return draw()}
   case 'more':viewOf(chosen()).rows+=60;return repaint()
   case 'csv':return exportCsv(z)
   case 'ledgerNew':return startSheet()
   case 'start':return ledgerForm('',z==='x'?null:starts[+z])
   case 'ledgerEdit':return ledgerForm(z)
   case 'ledgerDrop':{const l=ledgerOf(z);if(!await askSure('删除「'+l.name+'」这本台账？\n里面没有在用的记录。删除后可以马上撤回。',{ok:'删除',danger:true}))return;ui.shown='';await undoable({type:'c-ledger-remove',id:z});return closeLedger()}
   case 'fieldAdd':ensure(ui.ledger.fields.length<24,'一本台账最多 24 列');ui.ledger.fields.push({key:'',name:'',type:'text',options:'',remind:'',required:false,used:false});paintFields();return at('coFields')?.querySelector('.coField:last-of-type input')?.focus()
   case 'fieldDrop':{const f=ui.ledger.fields[+z];ensure(f,'这一列已经不在了');ensure(!f.used,'「'+f.name+'」这一列里还有内容，不能去掉');ui.ledger.fields.splice(+z,1);return paintFields()}
   case 'donePick':{
    const v=ui.ledger,f=v.fields[+z];if(!f)return
    const x=f.type==='check'?true:node?.dataset?.value||''
    v.keepDone=false
    if(v.done?.field!==f.name)v.done={field:f.name,values:[]}
    v.done.values=v.done.values.includes(x)?v.done.values.filter(y=>y!==x):[...v.done.values,x]
    return paintFields()
   }
   case 'paste':return pasteForm(z)
   case 'copyBad':return copyText(badText())
   case 'profile':return profileForm()
   case 'ask':{
    if(!helper())return notice('助手还没有准备好，可以自己填')
    const l=view===14&&chosen()?ledgerOf(chosen()):null
    if(sheetShown())closeDialog()
    return void BossChat.open({text:asks[z]+(z==='entries'&&l?'「'+l.name+'」':''),...(z==='entries'&&l?{focus:'ledger:'+l.id}:{})})
   }
  }
  throw Error('请刷新后再试')
 }
 async function submit(kind,form){
  const key=String(kind||'').split(':')[0]
  if(key==='coEvent')return saveEvent(form)
  if(key==='coEntry')return saveEntry(form)
  if(key==='coLedger')return saveLedger(form)
  if(key==='coProfile')return saveProfile(form)
  if(key==='coPaste')return startMapping(form.elements.text.value)
  if(key==='coPasteGo')return importRows(form)
  if(key==='coSync')return subscribe()
  if(key==='coSet'){const [,id,arg='']=form.dataset.form.split(':');return Settings.submit(id,arg,form)}
  throw Error('请刷新后再试')
 }

 // ---------- 页面上的输入 ----------
 let findTimer=0
 function onInput(e){
  const el=e.target
  if(el?.id==='coFind'){
   if(e.isComposing)return
   clearTimeout(findTimer);findTimer=setTimeout(()=>{const id=chosen();if(!id)return;const v=viewOf(id);v.q=el.value;v.rows=60;repaint()},120)
   return
  }
  const f=el?.dataset?.coF
  if(f&&ui.ledger){
   const [i,k]=f.split(':'),x=ui.ledger.fields[+i];if(!x)return
   if(k==='name'&&ui.ledger.done?.field===x.name)ui.ledger.done.field=el.value.trim()
   x[k]=el.value
  }
 }
 async function onChange(e){
  const el=e.target
  if(!el)return
  try{
   if(el.id==='coJump'&&isDate(el.value)){ui.from=monday(el.value);return draw()}
   if(el.id==='coIcs'&&el.files?.[0]){const f=el.files[0];try{await importIcs(f)}finally{el.value=''}return}
   if(el.dataset?.coFilter){const v=viewOf(chosen());v.where[el.dataset.coFilter]=el.value;v.rows=60;return repaint()}
   if(el.dataset?.coF){onInput(e);return paintFields()}
   if(el.dataset?.coMap&&ui.paste){ui.paste.map[+el.dataset.coMap]=el.value;return paintMap()}
   if(el.id==='coHeaded'&&ui.paste){ui.paste.headed=el.checked;automap(ui.paste,ui.paste.id?ledgerOf(ui.paste.id):null);return paintMap()}
   if(el.id==='coMatch'&&ui.paste){ui.paste.match=el.value;return paintMap()}
   const f=el.form
   if(f?.dataset?.form?.startsWith('coEvent')){
    if(el.name==='scope'){
     const all=el.value==='all',box=f.querySelector('.coSeries')
     if(box)box.hidden=!all
     f.elements.on.value=all?ui.series.on:ui.series.day
     if(all){const fold=f.querySelector('.formFold');if(fold)fold.open=true}
     f.studioFields?.scan()
    }
    if(el.name==='start'){
     // The length stays when the start moves; a first start gets an hour.
     const end=f.elements.end,a=mins(el.value),old=mins(el.dataset.was||el.defaultValue)
     if(a!==null)end.value=clock(Math.min(1439,a+(old!==null&&mins(end.value)>old?mins(end.value)-old:60)))
     el.dataset.was=el.value
    }
    if(['on','start','end'].includes(el.name))clash()
    if(el.name==='people')paintWho(f)
   }
  }catch(err){showError(err)}
 }
 const paintWho=f=>{const has=new Set(names(f.elements.people.value));f.querySelectorAll('[data-co-who]').forEach(x=>x.setAttribute('aria-pressed',String(has.has(x.dataset.coWho))))}
 if(typeof document!=='undefined'&&document.addEventListener){
  document.addEventListener('input',onInput)
  document.addEventListener('compositionend',e=>{if(e.target?.id==='coFind')onInput({target:e.target})})
  document.addEventListener('change',onChange)
  document.addEventListener('click',e=>{
   const x=e.target?.closest?.('[data-co-who]'),f=x?.closest('form')
   if(!f)return
   const list=names(f.elements.people.value),n=x.dataset.coWho
   f.elements.people.value=(list.includes(n)?list.filter(y=>y!==n):[...list,n]).join('、')
   f.elements.people.dispatchEvent(new Event('input',{bubbles:true}));paintWho(f)
  })
 }
 // Half-filled forms keep a draft and ask before they are thrown away, like the other editors.
 if(typeof reversibleForms!=='undefined')for(const k of ['coEvent','coEntry','coLedger','coProfile'])reversibleForms.add(k)

 // ---------- 设置里的「公司档案」 ----------
 if(typeof Settings!=='undefined'&&Settings&&typeof Settings.register==='function')Settings.register({id:'company',title:'公司档案',order:12,
  render(){
   const p=co().profile||{},filled=profileFields.filter(([k])=>String(p[k]||'').trim())
   return '<p>助手回答问题、写东西时会参考这里。</p>'+(filled.length?filled.map(([k,label])=>row(label,cap(p[k],140))).join(''):'<p class="setInfo">还没有填。</p>')+
   '<div class="setActions">'+askBtn('让助手问我来填','profile','link')+b(filled.length?'改一下':'填写','co:profile','plain','pencil')+'</div>'
  }
 })
 return {calendar,ledgers,homeAgenda,homeAlerts,act,submit,
  // Pure parts, for tests.
  _:{lanes,hours,parseGrid,guessType,matchColumn,icsText,csvText,csvCell,names,starts,ledgerCommand,plan,newColumn,finishing,ui,monday,dayWords}}
})()
