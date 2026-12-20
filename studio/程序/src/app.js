const $=id=>document.getElementById(id)
const h=(v='')=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
const ic=k=>icons[k]||''
const b=(label,act,cls='',icon='',extra='')=>'<button type="button" class="'+cls+'" data-act="'+h(act)+'" '+extra+'>'+ic(icon)+h(label)+'</button>'
const ib=(label,act,icon,cls='')=>b('',act,'icon '+cls,icon,'aria-label="'+h(label)+'" title="'+h(label)+'"')
const chip=(t,cls='')=>'<span class="chip '+cls+'">'+h(t)+'</span>'
const hint=t=>'<p class="hint">'+h(t)+'</p>'
const blank=(t,a='')=>'<div class="blank">'+h(t)+a+'</div>'
const opts=(list,pick)=>list.map(i=>{const [v,n]=Array.isArray(i)?i:[i,i];return '<option value="'+h(v)+'" '+(pick===v?'selected':'')+'>'+h(n)+'</option>'}).join('')
const field=(label,name,v='',type='text',max=160,req=true)=>'<label>'+h(label)+'<input type="'+type+'" name="'+name+'" maxlength="'+max+'" value="'+h(v)+'" '+(req?'required':'')+(type==='number'?' min="1" step="0.1"':'')+'></label>'
const area=(label,name,v='',max=1500,req=true)=>'<label>'+h(label)+'<textarea name="'+name+'" maxlength="'+max+'" '+(req?'required':'')+'>'+h(v)+'</textarea></label>'
const select=(label,name,list,pick)=>'<label>'+h(label)+'<select name="'+name+'">'+opts(list,pick)+'</select></label>'
const duo=(a,c)=>'<div class="duo">'+a+c+'</div>'
const row=(label,value)=>'<div class="kv"><small>'+h(label)+'</small><div>'+h(value||'待定')+'</div></div>'
const head=(title,act='',txt='')=>'<div class="heading"><div><h1>'+h(title)+'</h1>'+(txt?hint(txt):'')+'</div><div class="tools">'+act+'</div></div>'
const bar=(title,act='')=>'<div class="line sect"><h2>'+h(title)+'</h2><div class="tools">'+act+'</div></div>'
const pills=(arr,pick,action)=>'<div class="pills">'+arr.map((item,i)=>{const [name,count]=Array.isArray(item)?item:[item];return '<button data-act="'+action+':'+i+'" aria-pressed="'+(pick===i)+'">'+h(name)+(count!=null?'<small>'+count+'</small>':'')+'</button>'}).join('')+'</div>'
const search=(placeholder,val='')=>'<div class="query">'+ic('search')+'<input type="search" id="q" aria-label="'+h(placeholder)+'" placeholder="'+h(placeholder)+'" value="'+h(val)+'"></div>'
const matches=(q,...fields)=>q.trim().toLowerCase().split(/\s+/).every(t=>fields.join(' ').toLowerCase().includes(t))
const photo=(n,cls='')=>'<span class="photo '+cls+'"><i class="pic p'+Number(n)+'"></i></span>'
const spaces=['演示空间','我的设计所']
const nav=[['今日','sun'],['项目','folder-kanban'],['设计库','library-big'],['员工','users-round'],['简报','file-text'],['技能','layers']]
const types=['平层住宅','庭院住宅','别墅','旧宅改造','茶室改造','商业空间','其他']
const kicons=['box','file-text','image','book-open','swatch-book']
const titleKey='studio.owner.v1.'
let space='demo',s,d=today(),models=[],token='',dbOk=true,view=1,project='',detailTab=0,pTab=0,aTab=0,teamTab=0,teaDay=0,filterProject='',filterStyle='',layout=0,q='',clockMsg='',saving=false,importData=null,importIds=[],importing=[],draftResponse=null,pickFor='',reportDate='',lastFocus,signal='',scrolled=0
const p=id=>byId(s.projects,id),u=id=>id==='self'?{id:'self',name:'我',role:'主理人'}:byId(s.people,id)
const live=()=>s.projects.filter(v=>!v.closed)
const listP=(only=false)=>(only?live():s.projects).map(a=>[a.id,a.name])
const listU=()=>[['self','我 · 主理人'],...s.people.filter(a=>!a.left).map(a=>[a.id,a.name+' · '+a.role])]
const groupKey=()=>titleKey+space
const sessionFiles=new Map()
const idgen=()=>'i'+crypto.randomUUID()
const fmt=dt=>dt?Number(dt.slice(5,7))+'月'+Number(dt.slice(8))+'日':'待定'
const realDate=dt=>dt===d?'今天':dt===shift(d,1)?'明天':fmt(dt)
const wday=dt=>'周'+'日一二三四五六'[new Date(dt+'T00:00:00Z').getUTCDay()]
const cut=(v,n=38)=>v.length>n?v.slice(0,n)+'…':v
const activeTasks=()=>s.tasks.filter(t=>!t.finished)
const sorted=a=>[...a].sort((x,y)=>(x.due||'9999').localeCompare(y.due||'9999')||y.assigned.localeCompare(x.assigned))
const fileTypes='.png,.jpg,.jpeg,.webp,.pdf,.dwg,.dxf,.blend,.fbx,.glb,.obj,.3dm,.skp,.zip,.tif,.txt'
const fileInput=()=>'<label>附原件（选填，单件最多 100 MB）<input type="file" name="binary" accept="'+fileTypes+'"></label>'
const stored=()=>{try{return localStorage.getItem(groupKey())}catch{return null}}
const errorText=e=>e.message==='Failed to fetch'?'连接中断，请检查工作站后刷新。':e.message
function notice(t){clearTimeout(notice.timer);$('toast').textContent=t;$('toast').hidden=false;notice.timer=setTimeout(()=>$('toast').hidden=true,3400)}
function showError(e){const t=errorText(e);if($('dlg').open){if(formInlineError(t))return;$('alert').textContent=t;$('alert').hidden=false;$('alert').scrollIntoView({block:'nearest'})}else notice(t)}
// Re-read the system zone for every request, including after travel or a clock change.
function deviceZoneHeaders(){
 try{
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
  if(zone&&zone.length<=80&&/^[A-Za-z][A-Za-z0-9_.+\/-]*$/.test(zone))return {'X-Studio-Time-Zone':zone}
 }catch{}
 return {}
}
async function api(path,payload,file=false){
 if(showcase)throw Error('客户体验版只在本页运行。')
 const r=await fetch('/api/v1/'+path,{method:payload?'POST':'GET',headers:{...(localSeat?{'X-Studio-Local':'owner-ui'}:{Authorization:'Bearer '+token}),'X-Studio-Space':space,...(file?{}:deviceZoneHeaders()),...(payload?{'Content-Type':file?'application/octet-stream':'application/json'}:{})},body:payload?file?payload:JSON.stringify(payload):undefined,cache:'no-store'})
 if(!r.ok)throw Error((await r.json()).error||'请求未完成')
 return !payload&&file?r.blob():r.json()
}
function blobDb(key,blob){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('design-owner-v1-'+space,1)
  req.onupgradeneeded=()=>req.result.createObjectStore('objects')
  req.onerror=()=>reject(Error('无法使用附件存储，请改登记文件路径'))
  req.onsuccess=()=>{
   const base=req.result,tx=base.transaction('objects',blob?'readwrite':'readonly'),st=tx.objectStore('objects')
   const item=blob?st.put(blob,key):st.get(key)
   tx.oncomplete=()=>{resolve(item.result);base.close()}
   tx.onabort=()=>reject(Error('附件存储失败，请核对可用空间'))
  }
 })
}
async function storeFile(file){
 ensure(file.size<=100*1024*1024&&file.size,'请选取 100 MB 以内且非空的文件')
 if(showcase){const id='blob_'+idgen();sessionFiles.set(id,file);return id}
 if(served)return (await api('files',file,true)).id
 const id='blob_'+idgen();await blobDb(id,file);return id
}
const fileRead=key=>showcase?Promise.resolve(sessionFiles.get(key)):served?api('files/'+key,null,true):blobDb(key)
function download(name,v){
 const link=document.createElement('a');link.href=URL.createObjectURL(v instanceof Blob?v:new Blob([v],{type:'text/plain;charset=utf-8'}));link.download=name.replace(/[\/\\:*?"<>|]/g,'_');link.click();setTimeout(()=>URL.revokeObjectURL(link.href),8000)
}
async function loadSpace(keepRoute=true){
 clearResume();clearURLs()
 d=today()
 if(showcase){
  space='demo';dbOk=true;models=[];receiver=null;reviewSchedule=null;reviewBlocked=false;sessionFiles.clear();s=demoData(d)
 }else if(served){
  const r=await api('state');s=r.state;receiver=r.receiver||null;models=r.models;reviewSchedule=r.review;reviewBlocked=r.reviewBlocked;d=r.day
 }else{
  dbOk=true
  try{localStorage.setItem(titleKey+'probe','1');localStorage.removeItem(titleKey+'probe')}catch{dbOk=false}
  const raw=stored()
  s=raw?JSON.parse(raw):space==='demo'?demoData(d):emptyState()
  ensure(s?.schema===2,'数据版本不匹配，原记录保留')
  P.init(s,d,space==='demo');Dispatch.init(s,d,space==='demo');if(!raw&&dbOk)localStorage.setItem(groupKey(),JSON.stringify(s))
 }
 teamReset();slScope='all';slQuery='';receiptDraft=null;quoteDraft=null;reportDate=d;importData=null;pickFor='';filterProject='';filterStyle='';project='';view=keepRoute?lookAtRoute():0;if(view===8)dispatchTab=initialDispatchTab();expandedInbox=false;skTab=0;skCategory=0;pTab=aTab=teamTab=detailTab=0;q='';signal='';if(!showcase)try{localStorage.setItem('owner.space',space)}catch{};draw()
}
async function save(c,after,source){
 if(saving)return
 saving=true
 const btn=$('dlg').querySelector('button[type=submit]')
 if(btn)btn.disabled=true
 try{
  if(served){const result=await api('change',{command:c,rev:s.rev});s=result.state;d=result.day}
  else{
   d=today()
   const next=change(s,c,d,idgen(),showcase&&source==='preview'&&c.type==='d-reply'?'模拟员工填写':undefined)
   if(dbOk&&!showcase){
    const prev=stored();ensure(prev&&JSON.parse(prev).rev===s.rev,'其他页面已更改，请先保留输入再刷新')
    localStorage.setItem(groupKey(),JSON.stringify(next))
   }
   s=next
  }
  closeDialog()
  if(after)after(s.changes[0])
  draw();notice(s.changes[0].msg+(dbOk?'':' · 仅本页有效'))
 }finally{saving=false;if(btn)btn.disabled=false}
}
function login(){
 $('mast').innerHTML='';$('foot').innerHTML=''
 $('main').innerHTML='<section class="login">'+logo+'<h1>设计所工作台</h1>'+hint('用工作站本次启动时的访问密钥进入，手机与电脑共用同一份项目记录。')+'<form id="access"><label>主理人访问密钥<input type="password" required autocomplete="off" name="key"></label><button class="mainBtn" type="submit">进入工作台</button></form></section>'
 setupFields($('access'))
 $('access').onsubmit=async e=>{e.preventDefault();token=new FormData(e.target).get('key').trim();try{await loadSpace();sessionStorage.setItem('studio.session',token)}catch(err){showError(err)}}
}
function openBox(title,content,action='',submit='',wide=false){
 const dlg=$('dlg'),formKey=action.split(':')[0]
 studioPicker.close();clearResume()
 if(!dlg.open)lastFocus=document.activeElement
 dlg.className=wide?'wide':''
 dlg.dataset.key=formKey
 dlg.innerHTML='<form id="form" data-form="'+h(action)+'"><div class="dhead">'+formHeading(title,formKey)+ib('关闭','close','x')+'</div><div class="dcontent">'+content+'<p id="alert" role="alert" hidden></p></div>'+(submit?'<div class="actions">'+b('取消','close','plain')+'<button type="submit" class="mainBtn">'+h(submit)+'</button></div>':'')+'</form>'
 dlg.setAttribute('aria-label',title)
 styleDialog($('form'));hydrate(dlg);if(!dlg.open)dlg.showModal();else dlg.querySelector('button').focus({preventScroll:true})
 dlg.scrollTop=0
}
function closeDialog(){studioPicker.close();if($('dlg').open)$('dlg').close();if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true})}
function goto(i,id='',tab=0){
 clearResume();closeDialog();view=i;project=id;detailTab=tab;q='';if(i!==2){pickFor='';filterProject='';filterStyle=''}if(i===4)reportDate=d
 draw(true);window.scrollTo(0,0)
}
function draw(move=false){
 reflectRoute()
 $('mast').innerHTML=ownerNav()
 $('foot').innerHTML='<span>'+h(space==='demo'?'虚构数据 · 仅供体验':'我的设计所')+'　/　'+h(showcase?'体验版 · 刷新重置':served?'本机工作站':dbOk?'本浏览器保存':'临时空间')+'</span>'+b('设置','oSettings','link','settings')
 const page=project?(view===6?projectPage():ownerProjectPage()):[ownerSummary,projectsPage,libraryPage,teamView,reportPage,skLanding,projectsPage,todayPage,queuePage,slLibrary,slHistory][view]()
 $('main').innerHTML=(!dbOk?'<div class="warn">本页无法持久保存，关闭前请导出。请勿录入真实资料。</div>':'')+(signal?'<div class="warn">'+h(signal)+b('重新载入','reload','link')+'</div>':'')+'<section class="'+(move?'enter':'')+'">'+page+'</section>'
 hydrate($('main'))
 if($('startStudio'))setupFields($('startStudio'))
}
function previewImg(n,cap){return '<div class="preview">'+photo(n)+'<small>'+h(cap)+'</small></div>'}
function projectTile(a,t,assetCount){
 const late=t.filter(t=>t.due&&t.due<d)
 const line=a.closed?fmt(a.closed)+'交付　·　'+assetCount+' 份资料'+(t.length?' · '+t.length+' 件跟进中':''):t.length?t[0].title:a.next||'暂无待办'
 return '<button class="projectTile" data-act="project:'+a.id+'"><div class="media">'+businessPhoto(a)+chip(a.closed?'已交付':a.phase,a.closed?'dim':'')+'<span class="launch">'+ic('arrow-up-right')+'</span></div><div class="tileBody"><div class="line"><h3>'+h(a.name)+'</h3><span class="sqm">'+(a.size?a.size+' m²':'面积待核')+'</span></div><div class="meta">'+h(a.style)+'<i></i>'+h(a.type)+'<i></i>'+h(u(a.owner).name)+'</div><div class="tileTail">'+ic(a.closed?'layers':late.length?'circle-alert':'clock-3')+'<span>'+h(line)+'</span>'+(a.closed?'':late.length?'<strong>'+late.length+' 逾期</strong>':'<small>'+t.length+' 未完</small>')+'</div></div></button>'
}
function projectList(){
 const tasksByProject=new Map(),assetCounts=new Map()
 for(const t of sorted(D.ledger(s).tasks.filter(t=>!t.finished&&t.project))){
  if(!tasksByProject.has(t.project))tasksByProject.set(t.project,[])
  tasksByProject.get(t.project).push(t)
 }
 for(const a of s.assets)assetCounts.set(a.project,(assetCounts.get(a.project)||0)+1)
 const arr=s.projects.filter(a=>(!pTab||(pTab===1?!a.closed:a.closed))&&matches(q,a.name,a.type,a.style,a.brief,a.palette,u(a.owner).name))
 return arr.length?'<div class="gallery '+(layout?'rows':'')+'">'+arr.map(a=>projectTile(a,tasksByProject.get(a.id)||[],assetCounts.get(a.id)||0)).join('')+'</div>':blank('没有符合条件的项目。',b('新建项目','newProject','link','plus'))
}
function projectsPage(){
 return head('全部项目',b('新建项目','newProject','mainBtn','plus'),live().length+' 个进行中，'+(s.projects.length-live().length)+' 个已交付')+
 '<div class="filters">'+pills([['全部',s.projects.length],['进行中',live().length],['已交付',s.projects.length-live().length]],pTab,'pTab')+'<div class="tools">'+search('搜索项目、风格、负责人',q)+'<div class="tog">'+ib('画廊','layout:0','layout-grid',!layout?'selected':'')+ib('列表','layout:1','list',layout?'selected':'')+'</div></div></div><div id="results">'+projectList()+'</div>'
}
function projectForm(a){
 const covers=['庭院会客','木调餐厅','餐厅书墙','庭院借景','榻榻米茶室','中古客厅'].map((t,i)=>[i,t])
 const base=duo(field('项目名称','name',a?.name,'text',65),select('类型','category',types,a?.type))+
  duo(select('负责人','owner',listU(),a?.owner),select('阶段','phase',phases,a?.phase))+
  duo(field('面积（㎡，选填）','size',a?.size,'number',15,false),field('设计风格（选填）','style',a?.style,'text',80,false))
 const brief=area('设计需求与现场限制（选填）','brief',a?.brief,1200,false)+field('材质、色彩与光线（选填）','palette',a?.palette,'text',240,false)+field('下个节点（选填）','next',a?.next,'text',180,false)
 const samplesVisible=space==='demo'&&!a?.cover
 const cover=(a?.cover?'<div class="coverLive">'+projectPhoto(a)+'</div>':'')+
  (samplesVisible?select('示意封面','art',covers,a?.art??0):'<input type="hidden" name="art" value="'+h(a?.art??0)+'">')+
  pictureField(a?.cover?'更换项目封面':'使用自己的项目封面')+
  hint(a?.cover?'不选择新图片时保留原封面。':samplesVisible?'自己上传的图片优先显示。示意图只用于识别项目。':'可以先留空，项目列表会用项目名称做封面。')
 openBox(a?'编辑项目':'新建项目',formSection('基本信息','folder-kanban',base)+formSection('设计要求','swatch-book',brief)+formSection('项目封面','image',cover),'project:'+(a?.id||''),'保存项目',true)
}
function projectPage(){
 const a=p(project),done=a.closed,assets=s.assets.filter(r=>r.project===project),all=D.ledger(s).tasks.filter(t=>t.project===project),linked=a.refs.map(id=>byId(s.assets,id))
 const jobs=s.jobs.filter(t=>t.project===project),notes=s.notes.filter(t=>t.project===project)
 let detail=''
 const tasks=bar('项目任务',!done?b('派活','task:'+a.id,'smallBtn','plus'):'')+taskList(sorted(all.filter(x=>!x.finished)))+(all.some(t=>t.finished)?'<details><summary>已完成 '+all.filter(t=>t.finished).length+' 项</summary>'+taskList(all.filter(t=>t.finished))+'</details>':'')
 const brief=bar(done?'交付回顾':'项目简述')+row('设计需求',a.brief)+row('材质与光线',a.palette)+row(done?'交付日期':'下个节点',done||a.next)+(a.summary?row('项目复盘',a.summary):'')
 const timeline=bar('项目动态',done?'':b('补记','note:'+project,'link','notebook-pen'))+([...notes.map(n=>({date:n.created,t:n.source,body:n.body})),...all.flatMap(t=>t.logs.map(l=>({date:l.on,t:t.title+' · '+l.state,body:l.body})))].sort((x,y)=>y.date.localeCompare(x.date)).map(n=>row(n.date+' / '+n.t,n.body)).join('')||hint('还没有补记。'))
 const own=bar('项目原件与经验',b('登记资料','assetNew:'+a.id,'smallBtn','plus'))+assetGrid(assets)
 const resource=bar('引用的设计资料',done?'':b('去设计库选取','pick:'+a.id,'link','library-big'))+assetGrid(linked,a.id)
 const ai=bar('设计任务',done?'':b('新建设计任务','jobNew:'+project,'mainBtn','sparkles'))+hint('任务会固定所选资料的版本和设计原则。原文件不会自动发送。')+(jobs.map(jobRow).join('')||blank('尚未建立设计任务。'))
 if(detailTab===0)detail=done?own+brief+resource:'<div class="split"><div>'+tasks+timeline+'</div><div>'+brief+bar('设计资料',b('打开资料','detailTab:1','link','arrow-right'))+hint('原有 '+assets.length+' 份，已引用 '+linked.length+' 份。')+(linked.length?assetGrid(linked.slice(0,2),a.id):b('从旧案例选取参考','pick:'+a.id,'softBtn','layers'))+recommendations(a.id)+'</div></div>'
 if(detailTab===1)detail=resource+own+(done?'':recommendations(a.id))
 if(detailTab===2)detail=ai+resource
 if(detailTab===4)detail=projectSkills(a.id)
 if(detailTab===3)detail=timeline+tasks
 return '<div class="crumb">'+b('全部项目','nav:1','link','arrow-left')+b('项目摘要','summary:'+a.id,'link','file-text')+'</div><div class="projectHero">'+businessPhoto(a)+'<div><div class="meta">'+h(done?'已交付':a.phase)+' · '+h(a.type)+' · '+(a.size?a.size+' ㎡':'面积待核')+'</div><h1>'+h(a.name)+'</h1><p>'+h(a.style)+'　/　'+h(u(a.owner).name)+'</p><div class="tools">'+(done?b('引用本案资料','reuse:'+project,'mainBtn','layers')+b('重新开展','reopen:'+a.id,'plain'):b('设计任务','detailTab:2','mainBtn','sparkles')+b('编辑','editProject:'+a.id,'plain','pencil')+b('确认交付','deliver:'+a.id,'plain'))+'</div></div></div>'+
 pills(['概览',['设计资料',assets.length+linked.length],['设计任务',jobs.length],'动态与任务','项目技能'],detailTab,'detailTab')+detail
}
function summary(id){
 const a=p(id);openBox('项目摘要',row('项目',a.name+' · '+(a.closed?'已交付':a.phase))+row('主理要求',a.brief)+row('下一步',a.closed?'已交付':a.next)+row('当前未完',D.ledger(s).tasks.filter(t=>!t.finished&&t.project===id).map(t=>u(t.owner).name+' · '+t.title+' · '+(t.due||'时间待定')).join('\n')||'无')+row('参考来源',a.refs.map(r=>{let v=byId(s.assets,r);return v.title+' v'+v.ver+' · '+p(v.project).name}).join('\n')||'暂无')+hint('仅用于所内交接。'))
}
function assetGrid(arr,target=''){
 if(!arr.length)return blank('暂无资料。')
 return '<div class="assetGrid">'+arr.map(a=>{
 const linked=target&&p(target).refs.includes(a.id),lock=a.rights==='禁止复用'
 return '<article class="asset"><button class="assetOpen" data-act="asset:'+a.id+'"><div class="media">'+thumb(a)+'<span class="badge">'+ic(kicons[kinds.indexOf(a.kind)])+a.kind+'</span>'+(caption(a).startsWith('场景')?'<small class="illustration">场景示意</small>':'')+'</div><h3>'+h(a.title)+'</h3><small>'+h(p(a.project).name)+' · '+h(a.room)+' · v'+h(a.ver)+'</small></button><div class="line"><small>'+h(a.rights)+(a.path&&!a.file?' · 路径':'')+'</small>'+(linked&&!p(target).closed?b('取消引用','unlink:'+a.id+':'+target,'link'):!linked&&!lock?b('引用','link:'+a.id,'link','plus'):ib('查看资料','asset:'+a.id,'arrow-up-right'))+'</div></article>'
 }).join('')+'</div>'
}
function filteredAssets(){
 return s.assets.filter(a=>(!aTab||kinds[aTab-1]===a.kind)&&(!filterProject||filterProject===a.project)&&(!filterStyle||filterStyle===p(a.project).style)&&(!pickFor||a.project!==pickFor)&&matches(q,a.title,a.room,a.kind,a.body,a.avoid,a.path,a.filename,a.file,(a.colors||[]).join(' '),p(a.project).style,p(a.project).name,p(a.project).palette,a.ver))
}
function libraryPage(){
 const styles=[...new Set(s.projects.map(a=>a.style))]
 return head('设计库',b('设计经验','oMethods','plain','layers')+(s.projects.length?b('添加资料','assetNew','mainBtn','plus'):b('新建项目','newProject','mainBtn','plus')),'找回交付过的图纸、模型和做法。')+
 (pickFor?'<div class="context">正在为「'+h(p(pickFor).name)+'」选资料'+b('返回项目','project:'+pickFor+':1','link','arrow-left')+'</div>':'')+
 '<div class="filters">'+pills(['全部',...kinds],aTab,'aTab')+search('查空间、材质、风格、文件',q)+'</div><div class="selects"><select id="byProject" aria-label="筛选项目">'+opts([['','全部来源项目'],...listP()],filterProject)+'</select><select id="byStyle" aria-label="筛选风格">'+opts([['','全部风格'],...styles],filterStyle)+'</select>'+b('清空筛选','clearLib','link','rotate-ccw')+'</div><div id="results">'+assetGrid(filteredAssets(),pickFor)+'</div>'
}
function assetInfo(id){
 const a=byId(s.assets,id),source=p(a.project),used=s.projects.filter(v=>v.refs.includes(id))
 const next=s.assets.find(v=>v.prev===id)
 openBox(a.title,'<div class="preview">'+thumb(a)+'<small>'+h(caption(a))+'</small></div>'+(a.file==='table.obj'?'<label>旋转预览<input id="angle" type="range" min="0" max="628" value="62"></label>':'')+
 '<div class="chips">'+chip(a.kind)+chip('v'+a.ver)+chip(a.rights)+'</div>'+row('空间 / 项目',a.room+' / '+source.name)+(a.colors?.length?row('配色参考',a.colors.join('  ')):'')+row('可借鉴之处',a.body)+row('限制与反例',a.avoid)+(a.path?row('原件路径（仅登记，未读取）',a.path):'')+
 (a.file?row('附带原件',a.filename||a.file)+b('下载原件','file:'+a.id,'smallBtn','download'):'')+
 assetReceipts(a.id)+row('引用项目',used.map(v=>v.name).join('、')||'暂无')+'<div class="tools">'+(a.prev?b('上一版','asset:'+a.prev,'link','history'):'')+(next?b('看新版','asset:'+next.id,'link','arrow-right'):b('登记新版','assetNext:'+a.id,'link','plus'))+b('来源项目','project:'+a.project,'link','arrow-up-right')+'</div>'+
 (a.rights!=='禁止复用'?'<div class="actions">'+b('引用到进行中项目','link:'+id,'mainBtn','layers')+'</div>':hint('未开放跨项目引用。')))
}
function newAsset(pid,prev,initial=null){
 const a=prev?byId(s.assets,prev):null
 const info=(prev?row('项目 / 类型',p(a.project).name+' / '+a.kind):duo(select('项目','project',listP(),pid),select('资料类型','kind',kinds,initial?.kind||'风格笔记')))+
  field('资料名称','title',a?.title||initial?.title,'text',100)+duo(field('空间','room',a?.room||initial?.room,'text',60),field('版本号','ver',prev?'':'01','text',25))
 const scope=select('复用范围','rights',modes,a?.rights||initial?.rights||'禁止复用')+hint('仅供参考的资料不会带入设计任务。禁止复用的资料只在原案中留档。')+
  field('参考色号（选填，如 #E1D2B9 #5A473B）','colors',a?.colors?.join(' '),'text',160,false)+area('哪些设计决定值得复用，为什么','body',a?.body||initial?.body,1800)+area('适用限制、反例或禁用项','avoid',a?.avoid||initial?.avoid,1000)
 const files=field('原件路径（只登记位置）','path','','text',500,false)+fileInput()+pictureField('配套预览图')+formNote('模型、设计图和效果图至少登记路径或附一份文件。超出大小的原件请留在原目录。')
 openBox(prev?'登记新版本':'登记设计资料',formSection('资料信息','file-text',info)+formSection('复用说明','layers',scope)+formSection('文件与预览','file-box',files),'asset:'+(prev||''),'保存资料',true)
 if(initial?.binary?.size){
  const el=$('form').elements.binary
  try{const batch=new DataTransfer();batch.items.add(initial.binary);el.files=batch.files;el.dispatchEvent(new Event('change',{bubbles:true}))}
  catch{showError(Error('已带入文字，请在文件与预览里重新选择原件。'))}
 }
}
function linkAsset(id){
 const a=byId(s.assets,id),targets=live().filter(r=>r.id!==a.project&&!r.refs.includes(id))
 const focus=pickFor||project
 openBox('引用到项目',row(a.kind+' · v'+a.ver,a.title)+row('来源',p(a.project).name)+row('适用限制',a.avoid)+
 (targets.length?select('目标项目','project',targets.map(r=>[r.id,r.name]),focus)+hint(a.rights==='仅供参考'?'只挂参考条目，不带入 AI 设计任务。':'固定引用本版本。原件仍在原项目，新版不会自动替换。'):hint('没有可添加的项目，可能已经引用该版本。')),'link:'+id,targets.length?'确认引用':'')
}
function jobRow(j){return '<button class="jobRow" data-act="job:'+j.id+'"><span>'+ic('sparkles')+'<b>'+h(j.packet.purpose)+'</b><small>'+j.created+' · '+j.packet.sources.length+' 份参考</small></span><span>'+h(j.status)+ic('chevron-right')+'</span></button>'}
function jobForm(id,pre=null){
 const a=p(id)
 const refs=s.assets.filter(r=>(a.refs.includes(r.id)||r.project===id)&&r.rights==='内部复用')
 openBox('新建设计任务',select('产出目标','purpose',purposes,pre?.v.purpose)+area('要解决的设计问题','goal',pre?.prompt||a.next||a.brief,1200)+jobSkillConfig()+
 (refs.length?bar('勾选本次使用的资料')+refs.map(v=>'<label class="tick"><input type="checkbox" name="selection" value="'+v.id+'" '+(a.refs.includes(v.id)?'checked':'')+'>'+h(v.title+' v'+v.ver+' · '+p(v.project).name)+'</label>').join(''):hint('暂时没有可用参考。仍可仅凭项目需求建任务。'))+hint('仅供参考和禁止复用的资料不能勾选。原件可另存为所内包，不会发送给文本模型。')+b('去设计库选资料','pick:'+id,'link','layers'),'job:'+id,'建立任务',true)
 updateChoice(pre?.v.id||'',pre?.sample||false)
}
function jobInfo(id){
 const j=byId(s.jobs,id),readonly=j.status==='已采纳'||!!p(j.project).closed
 const runs=j.runs||[]
 openBox(j.packet.purpose+' · '+j.status,row('需求与目标',j.packet.goal)+row('固定输入',j.created+' · '+j.packet.sources.length+' 份设计依据')+jobSkillInfo(j)+
 '<details><summary>查看发送给模型的完整文字</summary><pre>'+h(instructions(j.packet))+'</pre></details><div class="tools">'+b('含原件的任务包','bundle:'+id,'link','archive')+b('导出任务 JSON','packet:'+id,'link','download')+b('复制任务书','copyJob:'+id,'link','copy')+'</div>'+
 (!readonly?bar('选择处理方式')+'<div class="stack">'+b('执行本地检查并留档','outline:'+id,'plain','clipboard-list')+b('粘贴自有 AI 的回复','paste:'+id,'plain','notebook-pen')+models.map(m=>b('预览发送给 '+m.title,'model:'+id+':'+m.id,'plain','sparkles')).join('')+'</div>'+hint('本地清单使用规则生成。外部模型需要工作站配置并逐次确认，不会自动发送。'):'')+
 (runs.length?bar('历次结果')+runs.map((r,i)=>runUI(j,r,i)).join(''):'')+
 (j.status==='待审核'&&!readonly?'<div class="actions">'+b('复核最新结果','adopt:'+id,'mainBtn','check')+'</div>':''),
 '','',true)
}
function showModel(id,provider){
 const j=byId(s.jobs,id),m=byId(models,provider)
 P.canRun(s,j.packet,m.key,d)
 openBox('确认调用模型',row('发送至',m.host+' / '+m.title)+hint('只发送下列文字，可能产生模型费用。确认有权提供这些内容后再继续。')+'<pre>'+h(instructions(j.packet))+'</pre>','model:'+id+':'+provider,'确认调用')
}
function answerForm(id,answer='',provider='手动导回'){
 openBox('保存设计草稿',field('来源 / 模型版本','provider',provider,'text',100)+area('草稿正文','answer',answer,32000)+hint('保存后可继续用其他模型处理同一任务。结果不自动覆盖项目知识。'),'answer:'+id,'保存草稿',true)
}
function taskList(arr){
 if(!arr.length)return blank('没有符合条件的事项。')
 return arr.map(t=>{
  if(t.order){
   const x=assignment(t.order),canCopy=D.canReceive(x,d)
   const when=t.finished?fmt(t.finished)+' 完成':t.due?(t.due<d?'逾期 · ':'')+realDate(t.due):''
   return (canCopy?'<div class="taskWithCopy">':'')+'<button class="taskRow" data-act="txDetail:'+t.order+'"><span class="taskLead">'+ic('clipboard-check')+'</span><span class="grow"><b>'+h(t.title)+'</b><small>'+h(projectName(t.project)+' · '+cardOwner(t.owner))+'</small></span><span class="end">'+h(onlyStatus(t))+'<small>'+h(when)+'</small></span>'+ic('chevron-right')+'</button>'+(canCopy?b('复制派活','txCopy:'+t.order,'lineCopy','copy')+'</div>':'')
  }
  const who=u(t.owner),late=t.due&&t.due<d&&!t.finished,quick=regularCopy(t)
  return (quick?'<div class="taskWithCopy">':'')+'<button class="taskRow" data-act="taskInfo:'+t.id+'"><span class="taskLead '+(late||t.state==='受阻'?'rust':'')+'">'+ic(t.finished?'circle-check':t.state==='待验收'?'clipboard-check':late||t.state==='受阻'?'circle-alert':'clock-3')+'</span><span class="grow"><b>'+h(t.title)+'</b><small>'+h(p(t.project).name)+' · '+h(who.name)+(t.appt&&!t.finished?' · 约定 '+realDate(t.appt):'')+'</small></span><span class="end '+(late?'rust':'')+'">'+h(onlyStatus(t))+'<small>'+h(t.finished?fmt(t.finished)+' 完成':t.due?(late?'逾期 · ':'')+realDate(t.due):'时间待定')+'</small></span>'+ic('chevron-right')+'</button>'+(quick?quick+'</div>':'')
 }).join('')
}
function taskForm(pid,who){
 if(!live().length){openBox('先建立项目',hint('当前没有进行中的项目。')+b('新建项目','newProject','mainBtn','plus'));return}
 openBox('登记派工',duo(select('进行中项目','project',listP(true),pid),select('交给谁','owner',listU(),who||'self'))+field('交付事项','title','','text',140)+area('交代内容、来源和完成标准','description')+duo(field('跟进截止日（选填）','due','','date',10,false),field('已确认约定（选填）','appt','','date',10,false))+hint('登记后列为待接单。未确认日期请留空，不自动外发。'),'task','登记派工')
}
function taskInfo(id){
 const t=byId(s.tasks,id),can=!p(t.project).closed
 openBox(t.title, '<div class="chips">'+chip(t.state)+chip(u(t.owner).name)+chip(p(t.project).name)+'</div>'+row('交代内容',t.description)+row('派工日 / 跟进截止 / 约定',t.assigned+' / '+(t.due||'待定')+' / '+(t.appt||'待定'))+(t.evidence?row('交付依据',t.evidence):'')+
 '<div class="tools">'+(can?(t.finished?b('重新打开','progress:'+id+':1','plain','rotate-ccw'):(t.state==='待验收'?b('验收通过','progress:'+id+':3','mainBtn','check')+b('退回修改','progress:'+id+':1','plain'):b('更新进展','progress:'+id+':1','mainBtn','pencil')+b('登记交付','progress:'+id+':2','plain','upload'))+b('拟跟进','chase:'+id,'link','send')+(t.state!=='待验收'?(t.appt?b('撤下原约','cancelDate:'+id,'link','calendar-days'):(/联系|预约|约时间|确认.*时间|确认.*日期/.test(t.title)&&!t.parent?b('确认约定并接续','book:'+id,'link','calendar-days'):'')):'')):'')+'</div>'+bar('历史与依据')+t.logs.map(l=>row(l.on+' · '+u(l.owner).name+' · '+l.state,l.body+(l.evidence&&l.evidence!==l.body?'\n依据　'+l.evidence:'')+(l.appt?'\n约定　'+l.appt:''))).join('')+
 b('打开项目','project:'+t.project,'link','arrow-up-right'))
}
function progressForm(id,i){
 const t=byId(s.tasks,id),dest=statuses[+i],final=dest==='已完成'
 let inputs=final?row('核对交付依据',t.evidence)+'<label class="tick"><input type="checkbox" name="confirm" required>已核对交付结果，确认本项完成</label>':
  t.finished?hint('重新打开后回到进行中，原记录保留。'):
  (dest==='待验收'?area('交付凭据或文件版本','evidence',t.evidence,1200):duo(select('进展','state',['待接单','进行中','受阻'],dest),select('负责人','owner',listU(),t.owner)))+duo(field('跟进截止（可清除）','due',t.due,'date',10,false),field('确定的约定（可清除）','appt',t.appt,'date',10,false))
 inputs+=area(final?'验收意见':'进展依据或变更原话','note','',1600)
 if(final)inputs+='<details><summary>办结后继续跟进下一步</summary>'+field('下一件事','next','','text',140,false)+duo(field('下次跟进','nextDue','','date',10,false),field('已约日期','nextAppt','','date',10,false))+'</details>'
 openBox(t.title,inputs,'progress:'+id+':'+i,final?'确认验收':'保存进展')
}
function todayPage(){
 const queue=sorted(activeTasks())
 const priority=queue.filter(t=>t.state==='受阻'||t.state==='待验收'||t.owner==='self'||(t.due&&t.due<=d)||t.appt===d)
 const drawDay=shift(d,teaDay)
 const schedule=queue.filter(t=>t.due===drawDay||t.appt===drawDay)
 return head(fmt(d)+' · '+wday(d),b('随手记','note','plain','notebook-pen')+b('派活','task','mainBtn','plus'),'优先处理 '+priority.length+' 件，今天新派 '+s.tasks.filter(t=>t.assigned===d&&t.owner!=='self').length+' 件')+
 '<div class="split"><div>'+bar('需要我跟进',b('全部事项','allTasks','link','list'))+taskList(priority)+dueReviews()+bar('没有跟进日期')+taskList(queue.filter(t=>!t.due&&!t.appt))+'</div><div>'+bar('未来七天')+'<div class="week">'+Array.from({length:7},(_,i)=>{const dt=shift(d,i);return '<button data-act="teaDay:'+i+'" aria-pressed="'+(teaDay===i)+'"><small>'+wday(dt)+'</small><b>'+Number(dt.slice(-2))+'</b><i>'+(queue.some(t=>t.due===dt||t.appt===dt)?'•':'')+'</i></button>'}).join('')+'</div>'+taskList(schedule)+bar('项目补记',b('查看简报','nav:4','link'))+(s.notes.slice(0,4).map(n=>row(p(n.project).name+' · '+n.source,n.body)).join('')||hint('这里显示电话、会议和现场补记。'))+'</div></div>'
}
function reportPage(){
 const dt=reportDate,rows=D.ledger(s).tasks.map(t=>{let l=t.logs.find(l=>l.on<=dt);return l?{...t,...l,finished:l.state==='已完成'?l.on:'',appt:l.appt||'',mark:l.on}:null}).filter(Boolean)
 const changed=rows.filter(t=>t.mark===dt),open=rows.filter(t=>!t.finished)
 return head('工作简报','<input id="reportDay" type="date" aria-label="简报日期" max="'+d+'" value="'+dt+'">'+b('回到今天','dayNow','plain'),dt+'　·　'+changed.length+' 件有进展，'+open.length+' 件未完成')+
 hint('按登记日回看当日最后状态。点事项查看最新情况和历史。仅含已登记内容，不代表全部聊天记录或现场进展。')+
 '<div class="split"><div>'+bar('当天有变化')+taskList(changed)+bar('现场与会议')+(s.notes.filter(v=>v.created===dt).map(n=>row(p(n.project).name,n.body)).join('')||hint('当天没有补记。'))+'</div><div>'+bar('当日仍未完成')+taskList(sorted(open))+'</div></div>'
}
function staffPage(){
 const t=s.tasks.filter(t=>t.owner!=='self')
 return head('员工与派工',b('从员工群导入','import','plain','users-round')+b('派活','task','mainBtn','plus'),s.people.length+' 位成员 · 统计截至 '+d)+
 '<div class="filters">'+pills([['员工',s.people.length],['今日派工',t.filter(t=>t.assigned===d).length],['未完成',t.filter(t=>!t.finished).length],['待验收',t.filter(t=>t.state==='待验收').length]],teamTab,'teamTab')+'<div class="tools">'+search('查姓名、昵称、岗位或项目',q)+ib('手动添加员工','staffNew','user-plus')+'</div></div><div id="results">'+teamResults()+'</div>'+
 hint('近 30 天按验收通过日期统计，按期数只比较有截止日的完成项。点姓名查证据。记录不全时，仅代表已登记任务。')
}
function initials(a){return memberPhoto(a)}
function teamResults(){
 let people=s.people.filter(a=>matches(q,a.name,a.nick,a.role,a.groups.join(' '),...s.tasks.filter(t=>t.owner===a.id).map(t=>p(t.project).name+' '+t.title)))
 if(teamTab)return taskList(sorted(s.tasks.filter(t=>people.some(a=>a.id===t.owner)&&[false,t.assigned===d,!t.finished,t.state==='待验收'][teamTab])))
 if(!people.length)return blank('没有匹配的员工。',b('手动添加员工','staffNew','link','user-plus'))
 return '<div class="peopleHead"><span>成员 / 岗位</span><span>今日派工</span><span>未完成 · 状态分布</span><span>待验收</span><span>近 30 天完成</span><span>其中按期</span><span></span></div>'+
 people.map(a=>{
  const st=stats(s,a.id,d)
  return '<button class="person" data-act="person:'+a.id+'"><span class="identity">'+initials(a)+'<span><b>'+h(a.name)+'</b><small>'+h(a.role)+(a.left?' · 已离岗':'')+'</small></span></span>'+
  '<span class="daily"><small>今日派工</small>'+st.today.length+'</span><span class="load"><small>未完成</small><b>'+st.open.length+'</b><span class="meter">'+[0,1,2,4].map(i=>'<i class="m'+i+'" style="flex:'+st.open.filter(v=>v.state===statuses[i]).length+'"></i>').join('')+'</span>'+(st.late.length?'<em>逾期 '+st.late.length+'</em>':'')+'</span>'+
  '<span class="checkCount"><small>待验收</small>'+st.review.length+'</span><span class="finished"><small>30 天完成</small>'+st.done.length+'</span><span class="ontime"><small>按期</small>'+(st.dated.length?st.ontime.length+' / '+st.dated.length:'无样本')+'</span>'+ic('chevron-right')+'</button>'
 }).join('')+'<div class="legend">'+[0,1,2,4].map(i=>'<span><i class="m'+i+'"></i>'+statuses[i]+'</span>').join('')+'</div>'
}
function personInfo(id,tab='0'){
 const a=u(id),st=stats(D.ledger(s),id,d)
 const arr=[st.open,st.today,st.all,st.done,st.late,st.review]
 openBox('员工详情','<div class="line">'+
 '<div class="identity">'+initials(a)+'<div><h3>'+h(a.name)+'</h3><small>'+h(a.role)+(a.nick?' · 群内昵称 '+h(a.nick):'')+'</small></div></div><div class="tools">'+ib('修改姓名与岗位','staffEdit:'+a.id,'pencil')+(a.left?'':b('派活','assign:'+id,'mainBtn','plus'))+'</div></div>'+
 hint(a.groups.length?'来自 '+a.groups.join('、'):'手动添加')+b(a.left?'恢复在岗':'离岗与经验交接','skTransfer:'+id,'link','history')+bar('近 30 天的交付记录')+hint(shift(d,-29)+' 至 '+d)+
 '<div class="statGrid">'+[['新交代',st.month.length],['已完成',st.done.length],['按期 / 有期限',st.dated.length?st.ontime.length+' / '+st.dated.length:'无样本'],['当前受阻',st.blocked.length]].map(([n,v])=>'<div><small>'+n+'</small><strong>'+v+'</strong></div>').join('')+'</div>'+
 hint('未完和逾期包含跨月任务。收到材料待验收的事项仍记未完。')+
 pills(['未完成','今日派工','全部交代','近月完成','逾期','待验收'].map((n,i)=>[n,arr[i].length]),+tab,'person:'+id)+taskList(+tab===3?[...arr[3]].sort((a,b)=>b.finished.localeCompare(a.finished)):sorted(arr[+tab]))+bar('留下的经验与任务反馈')+(repo().cases.filter(x=>x.who===id).map(caseRow).join('')||hint('还没有关联反馈。')), '','',true)
}
function staffForm(a){
 const avatar='<span class="avatarSample" aria-hidden="true">'+ic('user-plus')+'<span class="avatarLetter"></span>'+(a?.avatar?'<img data-file="'+h(a.avatar)+'" data-type="'+h(a.avatarType)+'" alt="">':'')+'</span>'
 openBox(a?'编辑员工':'添加员工',avatar+pictureField('员工头像')+(a?.avatar?tick('clearAvatar','改回姓名头像'):'')+
 (a?.nick?row('群内昵称（保留）',a.nick):'')+field('显示姓名','name',a?.name,'text',80)+field('岗位（选填）','role',a?.role==='未设岗位'?'':a?.role||'','text',50,false),
 'staff:'+(a?.id||''),a?'保存修改':'添加员工')
 if(!a)$('form').elements.name.focus({preventScroll:true})
}
function importBox(reset=true){
 if(reset){importData=space==='demo'?groupSamples(d):null;importIds=[]}
 const groups=importData?recentGroups(importData,d):[]
 openBox('选择员工群',hint('第一步 · 近 30 天（'+shift(d,-29)+' 至 '+d+'）有活动的群。可多选。')+
 '<div class="context">'+(space==='demo'&&importData?.scope==='demo'?'当前为虚构群样例':'只读取你选取的授权名单')+'，没有连接聊天账号。完整名单含未发言者，仅有发言记录的群可能缺人。</div>'+
 '<label class="upload">导入群名单 JSON<input type="file" id="groupFile" accept=".json,application/json"></label>'+b('下载格式样例','exampleGroups','link','download')+
 (groups.length?groups.map(g=>'<label class="groupChoice"><input type="checkbox" name="groups" value="'+h(g.id)+'" '+(importIds.includes(g.id)?'checked':'')+'><span><b>'+h(g.name)+'</b><small>'+g.date+' · '+(g.complete?'完整名单':'仅发言人')+'</small></span><small>'+candidates(s,importData,[g.id],d).length+' 人</small></label>').join(''):'<div class="blank">暂无可选群。请导入近 30 天的授权名单。</div>')+'<p id="groupInfo" class="hint"></p>','groups',groups.length?'下一步 · 核对成员':'')
 countCandidates()
}
function countCandidates(){
 const ids=[...document.querySelectorAll('input[name=groups]:checked')].map(n=>n.value)
 if($('groupInfo'))$('groupInfo').textContent=ids.length?'已选 '+ids.length+' 个群，按账号去重后 '+candidates(s,importData,ids,d).length+' 人。':''
}
function membersForm(){
 importing=candidates(s,importData,importIds,d)
 ensure(importing.length,'这些群没有可导入的成员')
 const dupe=nick=>importing.filter(r=>r.nick===nick).length>1
 openBox('核对群成员',hint('第二步 · '+importing.length+' 位。仅勾选真实员工，未勾选者不导入。重名的不同账号要分别核对。')+
 '<div class="line">'+b('重新选群','groupsBack','link','arrow-left')+b('选择全部新成员','chooseAll','link','check-check')+'</div>'+
 importing.map((a,i)=>{
  const existing=a.existing?u(a.existing):null
  return '<div class="candidate"><label class="tick"><input type="checkbox" name="who" value="'+i+'" '+(existing?'checked':'')+'><span><b>'+h(a.nick)+'</b> '+(existing?chip('已在册'):dupe(a.nick)?chip('同名分列'):'')+'<small>'+h(a.groups.join(' / '))+' · '+(a.seen?fmt(a.seen)+' 发言':'无近期发言记录')+(dupe(a.nick)?' · 账号尾号 '+h(a.wx.slice(-5)):'')+'</small></span></label>'+
  (existing?hint('保留 '+existing.name+' · '+existing.role):duo(field('显示姓名','name'+i,a.nick,'text',80,false),field('岗位（选填）','role'+i,'','text',50,false)))+'</div>'
 }).join('')+'<p class="hint" id="selectedCount"></p>','members','导入勾选成员',true)
 countSelected()
}
function countSelected(){if($('selectedCount'))$('selectedCount').textContent='已勾选 '+document.querySelectorAll('input[name=who]:checked').length+' 人。未填姓名时使用群内昵称。'}
function noteForm(pid){
 if(!live().length)return openBox('请先创建一个进行中的项目',hint('现场补记需要归属项目。')+b('新建项目','newProject','mainBtn','plus'))
 openBox('补记项目动态',duo(select('项目','project',listP(true),pid),select('来源','source',['现场补记','消息摘录','电话纪要','会议纪要','个人备忘']))+area('原话与变化','body','',3000)+hint('补记保留在项目时间线。需要跟进时，请另外登记派工。'),'note','保存补记')
}
function settingsBox(){
 openBox('工作台设置',row('当前空间',spaces[+(space==='private')]+' · '+s.projects.length+' 个项目 · '+s.people.length+' 位员工')+
 hint(space==='demo'?'示例只使用虚构记录。真实资料请放在独立的“我的设计所”空间。':'本版本供主理人本人使用，尚未开放员工登录。')+
 '<div class="tools">'+b(space==='demo'?'进入我的设计所':'返回演示空间','swap','mainBtn','folder-open')+b('导出台账','export','plain','download')+'</div>'+
 hint('导出为明文 JSON，含原话和文件路径，不包含原件或密钥。请另存原件。')+
 bar('模型与知识')+row('可用方式','本地检查清单、手动导入回复'+(models.length?'、'+models.map(m=>m.title).join('、'):''))+
 hint('在项目内建立设计任务，查看固定输入、选择模型、核对结果。工作流、原件和风格笔记独立保存。')+
 bar('数据和手机访问')+row('当前位置',served?'工作站 · 共享数据库':'单文件 · 仅此浏览器')+
 hint(localSeat?'当前仅供此 Mac 使用，不需要登录。本机其他能访问此端口的用户也可打开。多人、手机或模型接入请使用受控工作站模式。':served?'手机需通过同一工作站的受控地址登录。完成编辑后，另一台设备刷新可读取最新状态。':'此文件不会跨设备同步。若需在手机查看同一份数据，请使用配套工作站版。')+
 hint('工作群仅支持获授权的 JSON 名单导入。未自动读取或发送消息。')+
 (served&&!localSeat?b('退出访问','logout','plain','lock-keyhole'):'')+b('刷新数据','reload','link','refresh-cw'))
}
function searchBox(){openBox('搜索工作台',search('项目、员工、资料、技能或工作')+'<div id="hits"></div>');$('q').focus();findAll('')}
function findAll(term){
 const arr=[...D.state(s).work.filter(x=>x.status!=='closed').map(x=>[x.title,'分派','txDetail:'+x.id,x.body+' '+cardOwner(x.owner)]),...slSnapshot().items.map(({f,v})=>[v.title,'技能','slDetail:'+v.id,v.trigger+' '+v.match+' '+scopeText(f)]),...s.projects.map(r=>[r.name,'项目','project:'+r.id,r.style+' '+r.brief]),...s.assets.map(r=>[r.title,r.kind,'asset:'+r.id,r.room+' '+r.body]),...s.people.map(r=>[r.name,'员工','person:'+r.id,r.nick+' '+r.role]),...s.tasks.map(t=>[t.title,'任务','taskInfo:'+t.id,p(t.project).name+' '+u(t.owner).name])]
 $('hits').innerHTML=arr.filter(([n,k,a,v])=>matches(term,n,k,v)).slice(0,35).map(([n,k,a])=>b(k+'　'+n,a,'hit','arrow-up-right')).join('')||blank('未找到结果')
}
function copyText(text){navigator.clipboard?.writeText(text).then(()=>notice('已复制')).catch(()=>manualText(text));if(!navigator.clipboard)manualText(text)}
function manualText(text){openBox('请手动复制','<textarea readonly>'+h(text)+'</textarea>')}
function results(){
 if(!$('results'))return
 if(view===5){$('results').innerHTML=skRows();return}
 $('results').innerHTML=view===1?projectList():view===2?assetGrid(filteredAssets(),pickFor):teamResults()
 hydrate($('results'))
}
async function action(act,node){
 const [kind,a,z]=act.split(':')
 if(saving)return
 if(kind==='wfRestore')return restoreEditor()
 if(showcase&&['oSpace','oSettings','swap','settings'].includes(kind))return showcaseGuide()
 if(showcase&&kind==='demoReceipt')return previewReceipt(a)
 if(showcase&&kind==='demoReset')return showcaseReset()
 if(kind.startsWith('sl'))return slAction(kind,a,z)
 if(kind.startsWith('tx'))return txAction(kind,a,z,node)
 if(/^o[A-Z]/.test(kind))return managerAction(kind,a,z)
 if(kind.startsWith('sk'))return practiceAction(kind,a,z)
 if(['packet','copyJob'].includes(kind)){const j=byId(s.jobs,a);P.canRun(s,j.packet,j.packet.skill?.model||'',d)}
 switch(kind){
 case 'nav':if(+a===9)return slPage(9);if(+a===3){crewSearch='';crewGroup='all';crewFilter='open'}return goto(+a)
 case 'close':dismissEditor(!node?.closest('.actions'));if(!reopenDialog&&served&&s&&[0,3,8,9,10].includes(view))syncWork();return
 case 'project':return goto(1,a,Number(z||0))
 case 'newProject':return newSimpleProject()
 case 'editProject':return projectForm(p(a))
 case 'summary':return summary(a)
 case 'deliver':{
  const left=activeTasks().filter(t=>t.project===a),drafts=s.jobs.filter(j=>j.project===a&&j.status!=='已采纳')
  if(left.length)return openBox('还有 '+left.length+' 项未完成',hint('请先核对以下事项，再归档项目。')+taskList(left))
  return openBox('交付并归档',hint('交付后转入案例库，仍可补充资料。已有版本保留各自的授权范围。'+(drafts.length?'还有 '+drafts.length+' 个设计任务未采纳，归档后只读。':''))+area('复盘 · 最成功的选择、做法和限制','summary','',1600),'deliver:'+a,'确认交付')
 }
 case 'reopen':return openBox('重新开展项目',hint('将恢复到之前的项目阶段，保留历史记录。'),'reopen:'+a,'重新开展')
 case 'taskInfo':return ownerTask(a)
 case 'task':return view===7||view===6?taskForm(a):captureOne(a||'')
 case 'assign':return captureOne('',a)
 case 'progress':return progressForm(a,z)
 case 'book':{
  const t=byId(s.tasks,a)
  return openBox('确认约定并接续',row('办结联系事项',t.title)+hint('仅在已联系且各方同意后使用。确认后仍保留到场任务。')+area('各方确认的依据','note','',1200)+field('下一件事','next',t.title.includes('复尺')?'到场复尺并交回实测记录':'','text',140)+duo(field('约定日','nextAppt','','date'),field('提醒日（选填）','nextDue','','date',10,false))+'<label class="tick"><input type="checkbox" required name="confirm">我已核实各方确认，原联系工作已完成</label>','book:'+a,'确认并接续')
 }
 case 'cancelDate':{
  const t=byId(s.tasks,a)
  return openBox('撤下原约',row('原约日期',t.appt)+hint('原日期和对应提醒将从日历移除，保留历史和未完成事项。新提议先不排期。')+area('明确取消的原话或依据','note')+field('重新核实日期','due',d,'date'),'cancelDate:'+a,'确认撤下')
 }
 case 'chase':{const t=byId(s.tasks,a);return openBox('跟进草稿',area('请核对，未外发','draft',u(t.owner).name+'，想确认一下'+p(t.project).name+'的「'+t.title+'」。'+(t.state==='受阻'?'现在还卡在哪里，需要我协调什么？':'请回传当前进度、交付依据和预计完成时间。'))+b('复制草稿','copyText','plain','copy'))}
 case 'copyText':return copyText($('form').elements.draft.value)
 case 'allTasks':return openBox('全部事项',taskList(sorted(activeTasks()))+'<details><summary>已完成</summary>'+taskList(s.tasks.filter(t=>t.finished))+'</details>')
 case 'note':return noteForm(a)
 case 'asset':return assetInfo(a)
 case 'assetNew':return simpleAsset(a||'')
 case 'assetNext':return newAsset('',a)
 case 'pick':pickFor=a;filterProject=filterStyle='';aTab=0;return goto(2)
 case 'reuse':filterProject=a;pickFor=filterStyle='';aTab=0;return goto(2)
 case 'link':return linkAsset(a)
 case 'unlink':return openBox('取消这条引用',hint('原项目、原件和已建立的设计任务不会改变。'),'unlink:'+a+':'+z,'确认取消引用')
 case 'file':{
  const r=byId(s.assets,a)
  if(sampleFiles[r.file])return download(r.file,sampleFiles[r.file])
  const blob=await fileRead(r.file);ensure(blob,'本机没有原件，请检查附件存储');return download(r.filename,blob)
 }
 case 'clearLib':filterProject=filterStyle=q='';aTab=0;break
 case 'jobNew':return jobForm(a)
 case 'job':return view===5||view===6?jobInfo(a):plainJob(a)
 case 'bundle':return openBox('导出所内设计任务包',hint('本地 ZIP 含勾选且允许内部复用的原件、资料清单和设计说明。仅登记路径的文件不会打包。请确认资料用途后再交给其他工具。'),'bundle:'+a,'确认下载 ZIP')
 case 'packet':return download('设计任务-'+a+'.json',JSON.stringify(byId(s.jobs,a).packet,null,2))
 case 'copyJob':return copyText(instructions(byId(s.jobs,a).packet))
 case 'outline':await save({type:'outline',job:a});return jobInfo(a)
 case 'paste':return answerForm(a)
 case 'model':return showModel(a,z)
 case 'adopt':return openBox('确认采纳',hint('请核对实际尺寸与参考资料，写下最终采用的部分。该版本会锁定。')+area('实际采用的内容（可直接修改）','note',cut(byId(s.jobs,a).answer,1990),2000),'adopt:'+a,'确认采纳')
 case 'person':return z!==undefined?personInfo(a,z):crewOpen(a)
 case 'staffNew':return staffForm()
 case 'staffEdit':return staffForm(u(a))
 case 'import':return importBox()
 case 'groupsBack':return importBox(false)
 case 'chooseAll':{
  const els=[...document.querySelectorAll('input[name=who]')].filter(el=>!importing[+el.value].existing),set=els.some(el=>!el.checked)
  els.forEach(el=>el.checked=set);countSelected();return
 }
 case 'exampleGroups':return download('虚构群成员样例.json',JSON.stringify(groupSamples(d),null,2))
 case 'settings':return settingsBox()
 case 'search':return searchBox()
 case 'swap':{
  if(!dbOk)return notice('当前空间无法保存，请先保留已有数据。')
  const old=space;space=space==='demo'?'private':'demo'
  try{await loadSpace(false);closeDialog();window.scrollTo(0,0)}catch(e){space=old;throw e}
  return
 }
 case 'export':return download('设计所台账-'+space+'-'+d+'.json',JSON.stringify(s,null,2))
 case 'reload':closeDialog();await loadSpace();return
 case 'logout':clearURLs();sessionStorage.removeItem('studio.session');token='';s=null;closeDialog();$('dlg').innerHTML='';return login()
 case 'pTab':pTab=+a;break
 case 'aTab':aTab=+a;break
 case 'teamTab':teamTab=+a;break
 case 'layout':layout=+a;break
 case 'detailTab':closeDialog();detailTab=+a;break
 case 'teaDay':teaDay=+a;break
 case 'dayNow':reportDate=d;break
 }
 draw()
}
async function submit(form){
 if(saving)return
 const [key,a,z]=form.dataset.form.split(':')
 const data=new FormData(form),v=Object.fromEntries(data)
 if(showcase&&key==='demoRestart'){closeDialog();await loadSpace(false);window.scrollTo(0,0);return}
 if(key==='slApply')return slSave(a,form)
 if(key==='slComment')return slSaveComment(a,v)
 if(key.startsWith('tx'))return txSubmit(key,a,z,v)
 if(/^o[A-Z]/.test(key))return managerSubmit(key,a,v)
 if(key.startsWith('sk'))return practiceSubmit(form,key,a,z,v,data)
 switch(key){
 case 'bundle':return exportPackage(a)
 case 'project':if(v.picture?.size)[v.cover,v.coverType]=await attachPicture(v.picture);delete v.picture;return save({...v,type:'project',size:v.size?Number(v.size):null,art:Number(v.art),id:a},ev=>{project=ev.project;view=1;detailTab=0;q='';pTab=0})
 case 'task':return save({...v,type:'task'},()=>{if(view===3)teamTab=1;if(project)detailTab=0;q=''})
 case 'progress':{
  if(!v.next&&(v.nextDue||v.nextAppt))throw Error('请填写下一件事的名称')
  const t=byId(s.tasks,a)
  return save({due:t.due,appt:t.appt,...v,type:'progress',id:a,state:v.state||statuses[+z],confirm:!!v.confirm})
 }
 case 'book':return save({...v,type:'book',id:a,confirm:!!v.confirm})
 case 'cancelDate':return save({...v,type:'progress',id:a,state:'进行中',appt:''})
 case 'note':return save({...v,type:'note'})
 case 'deliver':case 'reopen':return save({...v,type:key,project:a},()=>{pTab=0;detailTab=0})
 case 'asset':{
  const old=a?byId(s.assets,a):null,file=v.binary;delete v.binary
  if(v.picture?.size)[v.preview,v.previewType]=await attachPicture(v.picture);delete v.picture
  if(file?.size){v.filename=file.name;v.file=await storeFile(file)}
  if(old){v.project=old.project;v.kind=old.kind}
  return save({...v,type:key,prev:a},()=>{if(project)detailTab=1;else{aTab=0;q='';filterStyle=filterProject=''}})
 }
 case 'link':return save({type:key,project:v.project,asset:a},()=>{if(!pickFor){view=1;project=v.project;detailTab=1;window.scrollTo(0,0)}})
 case 'unlink':return save({type:key,project:z,asset:a})
 case 'job':{
  await save({...v,type:key,project:a,selection:data.getAll('selection'),inputs:getInputs(data)},()=>{detailTab=2})
  return jobInfo(s.jobs[0].id)
 }
 case 'model':{
  const j=byId(s.jobs,a)
  return remoteSave('run',{rev:s.rev,job:a,provider:z,confirm:true,preview:instructions(j.packet)},()=>jobInfo(a))
 }
 case 'answer':await save({...v,type:key,job:a});return jobInfo(a)
 case 'adopt':return save({...v,type:key,job:a,confirm:true})
 case 'staff':{
  if(v.picture?.size)[v.avatar,v.avatarType]=await attachPicture(v.picture)
  delete v.picture
  return save({...v,role:v.role?.trim()||'未设岗位',type:key,id:a},()=>{teamTab=0;q='';teamReset();crewId=a||s.people.at(-1)?.id||''})
 }
 case 'groups':importIds=data.getAll('groups');ensure(importIds.length,'至少选择一个群');return membersForm()
 case 'members':{
  const rows=data.getAll('who').map(i=>({...importing[i],name:v['name'+i]?.trim()||importing[i].nick,role:v['role'+i]?.trim()||'未设岗位'}))
  ensure(rows.length,'至少勾选一位员工')
  return save({type:'import',rows},()=>{teamTab=0;q='';teamReset();importing=[];importData=null})
 }
 }
}
document.addEventListener('click',event=>{const el=event.target.closest('[data-act]');if(el){event.preventDefault();action(el.dataset.act,el).catch(showError)}})
setupLiveFields()
$('dlg').addEventListener('submit',e=>{e.preventDefault();submit(e.target).catch(showError)})
document.addEventListener('input',e=>{
 if($('dlg').open&&$('form')?.dataset.form==='oEntry'&&e.target.name==='body')refreshEntry()
 if($('optionsSkill')&&e.target.name==='goal')updateChoice()
 if(e.target.name?.startsWith('mm_'))refreshMeasure()
 if(e.target.id==='angle')paint($('dlg').querySelector('canvas'),Number(e.target.value)/100)
 if(e.target.id==='q'){
  if($('dlg').open)return findAll(e.target.value)
  q=e.target.value;results()
 }
 if(e.target.name==='groups')countCandidates()
 if(e.target.name==='who')countSelected()
})
document.addEventListener('change',async e=>{
 const el=e.target
 try{
  if($('dlg').open&&$('form')?.dataset.form==='oEntry'&&['owner','project','due'].includes(el.name)){entryDraft.locks.add(el.name);refreshEntry()}
  if(el.id==='whichModel')skEval(el.dataset.version,el.value)
  if($('optionsSkill')&&['purpose','targetModel'].includes(el.name))updateChoice()
  if($('optionsSkill')&&el.name==='skill')updateTrace()
  if(el.name==='nextAppt'&&el.value&&$('form').dataset.form.startsWith('book:')){
   const tracker=$('form').elements.nextDue
   if(!tracker.value||tracker.value===tracker.dataset.suggested){tracker.value=el.value>d?shift(el.value,-1):d;tracker.dataset.suggested=tracker.value}
  }
  if(el.id==='groupFile'&&el.files[0]){
   ensure(el.files[0].size<5000000,'名单文件过大')
   let data;try{data=JSON.parse(await el.files[0].text())}catch{throw Error('请选择格式正确的 JSON 文件')}
   recentGroups(data,d);importData=data;importIds=[];importBox(false)
  }
  if(el.id==='byProject'){filterProject=el.value;results()}
  if(el.id==='byStyle'){filterStyle=el.value;results()}
  if(el.id==='reportDay'&&isDate(el.value)&&el.value<=d){reportDate=el.value;draw()}
 }catch(err){showError(err)}
})
document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&s&&!$('dlg').open){e.preventDefault();searchBox()}})
window.addEventListener('storage',e=>{if(!showcase&&!served&&s&&e.key===groupKey()){signal='其他窗口已更新，请重新载入。';if(!$('dlg').open)draw()}})
async function boot(){
 if(!showcase)try{space=localStorage.getItem('owner.space')==='private'?'private':'demo'}catch{}
 if(served){token=sessionStorage.getItem('studio.session')||'';localSeat=document.querySelector('meta[name=studio-seat]')?.content==='local';if(!localSeat&&!token)return login()}
 try{await loadSpace()}catch(err){if(served&&!localSeat)login();else if(localSeat)$('main').innerHTML=blank('本机工作站未连接，请刷新或重新打开。',b('重新连接','reload','plain','refresh-cw'));showError(err)}
}
boot()
