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
const search=(placeholder,val='')=>'<div class="query">'+ic('search')+'<input type="search" id="q" enterkeyhint="search" autocomplete="off" aria-label="'+h(placeholder)+'" placeholder="'+h(placeholder)+'" value="'+h(val)+'"></div>'
const matches=(q,...fields)=>{const terms=searchTerms(q);if(!terms.length)return true;const v=fields.join(' ').toLowerCase();return terms.every(t=>v.includes(t))}
const photo=(n,cls='')=>'<span class="photo '+cls+'"><i class="pic p'+Number(n)+'"></i></span>'
// What a design firm chooses from. Every other trade writes its own words.
const types=['平层住宅','庭院住宅','别墅','旧宅改造','茶室改造','商业空间','其他']
const kicons=['box','file-text','image','book-open','swatch-book']
const titleKey='studio.owner.v1.'
let space='demo',s,d=today(),models=[],token='',dbOk=true,view=1,project='',detailTab=0,pTab=0,aTab=0,teamTab=0,teaDay=0,filterProject='',filterStyle='',layout=null,q='',saving=false,submitting=false,importData=null,importIds=[],importing=[],draftResponse=null,pickFor='',reportDate='',signal='',link='up'
// Floor area, style, materials and drawings belong to design firms only (company.mjs decides). Kept until the records change.
let designsFor=null,designsNow=false
const designs=()=>{if(designsFor!==s){designsFor=s;designsNow=designFirm(s)}return designsNow}
// A project is handed over in a design firm; an order, a class or a service job is simply finished. For fixed words only.
const ended=text=>designs()?text:text.replaceAll('交付','完成')
// A design firm has always called it 设计库, also before it chose a trade pack.
const libraryName=()=>{const v=deskTerms().library;return v==='资料库'&&designs()?'设计库':v}
// 「风格待整理」 is what older versions wrote into an empty field.
const styleOf=a=>a.style==='风格待整理'?'':a.style||''
const roomOf=a=>a.room==='未分空间'&&!designs()?'':a.room||''
// The next open thing of a project with a date on it.
const nextDate=t=>sorted(t).find(x=>x.due)?.due||''
const p=id=>byId(s.projects,id),u=id=>id==='self'?{id:'self',name:'我',role:'老板'}:byId(s.people,id)
// A ledger row for an outside person (client, supplier) has no staff record: the name is in who.
const taskWho=t=>t.who||u(t.owner).name
const live=()=>s.projects.filter(v=>!v.closed)
const listP=(only=false)=>(only?live():s.projects).map(a=>[a.id,a.name])
const listU=()=>[['self','我 · 老板'],...s.people.filter(a=>!a.left).map(a=>[a.id,a.name+' · '+a.role])]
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
// VIS-10: messages sent to staff start with the firm's own name once it is set.
{const plain=Dispatch.broadcast;Dispatch.broadcast=(st,x,url='')=>{const t=plain(st,x,url);return brand.name?'【'+brand.name+'】'+t:t}}
// Long lists (FE-17): the first 60 rows, then 「再看 60 条」. Expanded counts are kept per list, so a redraw keeps them.
const PAGE_ROWS=60,listShown=new Map(),listRest=new Map()
function paged(key,arr,render,{grid=false}={}){
 const n=Math.max(PAGE_ROWS,listShown.get(key)||0)
 if(arr.length<=n)return arr.map(render).join('')
 if(listRest.size>40)listRest.clear()
 listRest.set(key,{arr,render})
 return arr.slice(0,n).map(render).join('')+moreButton(key,arr.length-n,grid)
}
const moreButton=(key,left,grid)=>'<button type="button" class="link moreRows" data-act="'+h('moreRows:'+encodeURIComponent(key))+'" data-key="'+h('more|'+key)+'"'+(grid?' style="grid-column:1/-1"':'')+'>'+ic('chevron-down')+h('再看 '+Math.min(PAGE_ROWS,left)+' 条（还有 '+left+' 条）')+'</button>'
function moreRows(raw,node){
 const key=decodeURIComponent(raw||''),v=listRest.get(key)
 if(!v||!node)return
 const from=Math.max(PAGE_ROWS,listShown.get(key)||0),to=from+PAGE_ROWS
 listShown.set(key,to)
 const box=node.parentElement
 node.insertAdjacentHTML('beforebegin',v.arr.slice(from,to).map(v.render).join(''))
 if(to>=v.arr.length)node.remove();else node.outerHTML=moreButton(key,v.arr.length-to,node.style.gridColumn!=='')
 if(box)hydrate(box)
}
const fileInput=()=>'<label>附原件（选填，单件最多 100 MB）<input type="file" name="binary" accept="'+fileTypes+'"></label>'
const stored=()=>{try{return localStorage.getItem(groupKey())}catch{return null}}
const errorText=e=>{if(e?.human)return e.message;const t=plainError(e?.message,e?.name);if(t!==e?.message)console.error(e);return t}
// FE-17: the field comes with the error (e.field from the shared rules, data.field from the server).
const errorField=e=>typeof e?.field==='string'?e.field:typeof e?.data?.field==='string'?e.data.field:''
function showError(e){
 const raw=errorText(e),t=deskSay(raw),box=sheetShown()?$('dlg').querySelector('#alert'):null
 if(box){if(formInlineError(t,errorField(e),raw))return;box.textContent=t;box.hidden=false;box.scrollIntoView({block:'nearest'})}else notice(t)
}
// Re-read the system zone for every request, including after travel or a clock change.
function deviceZoneHeaders(){
 try{
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
  if(zone&&zone.length<=80&&/^[A-Za-z][A-Za-z0-9_.+\/-]*$/.test(zone))return {'X-Studio-Time-Zone':zone}
 }catch{}
 return {}
}
// Two call styles: api(path, payload, file) as before, or api(path, {method, body, timeout, blob, space, headers, raw}).
// Errors are already in plain words; 409 errors carry the newest state in e.data.
const authHeaders=()=>localSeat?{'X-Studio-Local':'owner-ui'}:token?{Authorization:'Bearer '+token}:{}
const apiWait=path=>/^(?:run|exam|digest|extract|draft)\b|^ai\//.test(path)?150000:/^ops\/(?:backups|import|diagnostics)/.test(path)?600000:20000
// The Mac app sits in the menu bar; the folder edition is a file to double-click.
const howIn=()=>document.querySelector('meta[name="studio-app"]')?'点屏幕顶上菜单栏里的「老板工作台」，再点「打开工作台」，':'双击「打开老板工作台」'
function apiError(message,status=0,data=null){const e=Error(message);e.human=true;e.status=status;e.data=data;e.conflict=status===409;return e}
function apiDenied(status,data){
 if(status!==401)return null
 if(localSeat){connection('session');return apiError('登录已过期，'+howIn()+'重新进入。',401,data)}
 if(token){token='';try{sessionStorage.removeItem('studio.session')}catch{};setTimeout(()=>login(),0)}
 return apiError('访问密钥已失效，请重新输入。',401,data)
}
async function api(path,payload,file=false){
 if(showcase)throw Error('演示版只在本页运行。')
 const opts=payload&&typeof payload==='object'&&!(payload instanceof Blob)&&typeof payload.method==='string'&&/^(?:GET|POST|PUT|PATCH|DELETE)$/.test(payload.method)?payload:null
 const method=opts?opts.method:payload?'POST':'GET',body=opts?opts.body:payload
 const binary=body instanceof Blob,wantBlob=opts?!!opts.blob:file&&!payload
 const headers={...authHeaders(),...(opts?.space===false?{}:{'X-Studio-Space':space}),...(binary?{}:deviceZoneHeaders()),...(body!=null?{'Content-Type':binary?'application/octet-stream':'application/json'}:{}),...(opts?.headers||{})}
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),opts?.timeout||apiWait(path))
 let r
 try{r=await fetch(path.startsWith('/')?path:'/api/v1/'+path,{method,headers,body:body==null?undefined:binary||typeof body==='string'?body:JSON.stringify(body),signal:ctrl.signal,cache:wantBlob?'default':'no-store',credentials:'same-origin'})}
 catch(e){
  clearTimeout(timer)
  if(ctrl.signal.aborted)throw apiError('工作台没有及时回应，请稍后再试。')
  connection('down');throw apiError(plainError(e?.message,e?.name))
 }
 clearTimeout(timer)
 if(!r.ok){
  let data=null;try{data=await r.json()}catch{}
  if(r.status!==401)connection('up')
  throw apiDenied(r.status,data)||apiError(data?.error?plainError(data.error):r.status>=500?'工作台内部出错，请稍后再试。':'工作台没有正常回应，请稍后再试。',r.status,data)
 }
 connection('up')
 if(opts?.raw)return r
 try{return wantBlob?await r.blob():await r.json()}catch{throw apiError('工作台没有正常回应，请稍后再试。',r.status)}
}
// Upload with progress; stops when nothing moves for a minute.
function sendFile(file,progress){
 return new Promise((resolve,reject)=>{
  const x=new XMLHttpRequest()
  x.open('POST','/api/v1/files')
  for(const [k,v] of Object.entries({...authHeaders(),'X-Studio-Space':space,'Content-Type':'application/octet-stream',...(file?.name?{'X-File-Name':encodeURIComponent(file.name)}:{})}))x.setRequestHeader(k,v)
  let stall=0
  const kick=()=>{clearTimeout(stall);stall=setTimeout(()=>x.abort(),60000)}
  x.upload.onprogress=e=>{kick();if(e.lengthComputable&&progress)progress(e.loaded/e.total)}
  x.onload=()=>{
   clearTimeout(stall)
   let data=null;try{data=JSON.parse(x.responseText)}catch{}
   if(x.status>=200&&x.status<300&&data?.id){connection('up');resolve(data);return}
   reject(apiDenied(x.status,data)||apiError(data?.error?plainError(data.error):'上传没有完成，请再试一次。',x.status,data))
  }
  x.onerror=()=>{clearTimeout(stall);connection('down');reject(apiError(plainError('Failed to fetch')))}
  x.onabort=()=>reject(apiError('上传很久没有进展，已经停下。请检查网络后再试。'))
  kick();x.send(file)
 })
}
// Connection state shown as the banner above the page.
let linkText=''
function connection(state){
 if(state===link||link==='session'&&state!=='up')return
 link=state
 // At the computer itself nothing is wrong with a network: the workbench was closed, and he can open it again.
 const closed=localSeat&&ChatKit.isHere(location.hostname)?'如果工作台关了，'+howIn().replace(/，$/,'')+'。':''
 const text=state==='down'?'暂时连不上工作台，页面上可能不是最新内容，连上后会自动更新。'+closed:state==='session'?'登录已过期，'+howIn()+'重新进入。':''
 if(text){signal=text;linkText=text}else if(signal===linkText){signal='';linkText=''}
 if(s&&!sheetShown())draw()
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
 if(served)return (await sendFile(file,uploadMeter)).id
 const id='blob_'+idgen();await blobDb(id,file);return id
}
const fileRead=key=>showcase?Promise.resolve(sessionFiles.get(key)):served?api('files/'+key,null,true):blobDb(key)
// Upload progress on the submit button of the open form.
function uploadMeter(p){
 const form=$('form'),btn=sheetShown()?form?.querySelector('button[type=submit]'):null
 if(!btn)return
 const pct=Math.max(0,Math.min(100,Math.round(p*100)))
 if(!btn.dataset.label)btn.dataset.label=btn.textContent
 btn.textContent='正在上传 '+pct+'%'
 let bar=form.querySelector('.uploadBar')
 if(!bar){bar=document.createElement('div');bar.className='progress uploadBar';bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','上传进度');form.querySelector('.actions')?.prepend(bar)}
 bar.style.setProperty('--p',pct);bar.setAttribute('aria-valuenow',pct)
}
function download(name,v){
 const link=document.createElement('a');link.href=URL.createObjectURL(v instanceof Blob?v:new Blob([v],{type:'text/plain;charset=utf-8'}));link.download=name.replace(/[\/\\:*?"<>|]/g,'_');link.click();setTimeout(()=>URL.revokeObjectURL(link.href),8000)
}
async function loadSpace(keepRoute=true){
 clearResume();clearURLs()
 d=today()
 if(showcase){
  space='demo';dbOk=true;models=[];receiver=null;reviewSchedule=null;reviewBlocked=false;sessionFiles.clear();s=demoData(d)
 }else if(served){
  // An address that names the records keeps telling the truth after a switch, so a reload stays on the same ones.
  const at=new URL(location.href)
  if(at.searchParams.has('space')&&at.searchParams.get('space')!==space){at.searchParams.set('space',space);try{history.replaceState(history.state,'',at)}catch{}}
  const r=await api('state');s=r.state;brandFromServer(r.brand);receiver=r.receiver||null;models=r.models;reviewSchedule=r.review;reviewBlocked=r.reviewBlocked;d=r.day;rescuedInfo=r.rescued||null
 }else{
  dbOk=true
  try{localStorage.setItem(titleKey+'probe','1');localStorage.removeItem(titleKey+'probe')}catch{dbOk=false}
  const raw=stored()
  s=raw?JSON.parse(raw):space==='demo'?demoData(d):emptyState()
  ensure(s?.schema===2,'数据版本不匹配，原记录保留')
  P.init(s,d,space==='demo');Dispatch.init(s,d,space==='demo');if(!raw&&dbOk)localStorage.setItem(groupKey(),JSON.stringify(s))
 }
 teamReset();slScope='all';slQuery='';receiptDraft=null;quoteDraft=null;reportDate=d;importData=null;pickFor='';filterProject='';filterStyle='';project='';const route=keepRoute?parseRoute(location.hash):{view:0,project:''};view=route.view;if(route.project&&s.projects.some(x=>x.id===route.project))project=route.project;else if(view===6)view=1;if(view===8)dispatchTab=initialDispatchTab();skTab=0;skCategory=0;pTab=aTab=teamTab=detailTab=0;q='';signal='';if(!showcase)try{localStorage.setItem('owner.space',space)}catch{};if(served&&typeof BossChat!=='undefined')BossChat.boot();draw()
}
// SRV-4: the server answers with only what changed when this page's copy is the one it changed from.
// Anything unexpected (another device saved in between, a broken delta) falls back to the whole state.
async function changed(result){
 if(result.state)return result.state
 if(result.delta&&s&&s.rev===result.base){
  try{const next=Delta.patch(s,result.delta);if(next?.rev===result.rev&&next.schema===2)return next}catch{}
 }
 const r=await api('state');brandFromServer(r.brand);return r.state
}
let pendingSave=null
async function save(c,after,source){
 if(saving)return
 saving=true
 const btn=sheetShown()?$('dlg').querySelector('button[type=submit]'):null
 if(btn)btn.disabled=true
 try{
  if(served){
   let result
   // DAT-7: the same command sent again after a timeout keeps its number, so the server does it only once.
   const body=JSON.stringify(c);if(pendingSave?.body!==body)pendingSave={body,cid:'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,12)}
   try{result=await api('change',{method:'POST',body:{command:c,rev:s.rev,cid:pendingSave.cid},headers:{'X-Studio-Delta':'1'}});pendingSave=null}
   catch(e){
    if(e.status)pendingSave=null
    // The server already replays on the newest copy; 409 means the change itself no longer fits. Show the newest state, keep the input.
    if(e.status===409&&e.data?.state){s=e.data.state;d=e.data.day||d;draw()}
    throw e
   }
   s=await changed(result);d=result.day
  }else{
   d=today()
   let swapped=false
   if(dbOk&&!showcase){
    // Another tab saved first: apply this command to that newer copy instead of refusing it.
    const prev=stored(),latest=prev?JSON.parse(prev):null
    if(latest?.schema===2&&latest.rev!==s.rev){s=latest;signal='';swapped=true}
   }
   let next
   try{next=change(s,c,d,idgen(),showcase&&source==='preview'&&c.type==='d-reply'?'模拟员工填写':undefined)}
   catch(e){if(swapped)draw();throw e}
   if(dbOk&&!showcase)localStorage.setItem(groupKey(),JSON.stringify(next))
   s=next
  }
  saveCount++
  closeDialog()
  if(after)after(s.changes[0])
  const last=s.changes[0]
  draw();notice(deskLine(last.msg+(last.settled?'　'+last.settled:''))+(dbOk?'':' · 仅本页有效'))
 }finally{saving=false;if(btn)btn.disabled=false}
}
function login(){
 $('mast').innerHTML='';$('foot').innerHTML=''
 $('main').innerHTML='<section class="login">'+firmMark()+'<h1>'+h(firmName())+'</h1>'+hint('输入维护人给你的访问密钥。手机和电脑看到的是同一份记录。')+'<form id="access"><label>访问密钥<input type="password" required autocomplete="current-password" enterkeyhint="go" name="key"></label><button class="mainBtn" type="submit">进入工作台</button></form></section>'
 setupFields($('access'))
 $('access').onsubmit=async e=>{e.preventDefault();token=new FormData(e.target).get('key').trim();try{await loadSpace();sessionStorage.setItem('studio.session',token)}catch(err){showError(err)}}
}
const submitKeys=()=>/Mac|iPhone|iPad/.test(navigator.platform||navigator.userAgent)?'⌘':'Ctrl'
function openBox(title,content,action='',submit='',wide=false){
 const dlg=$('dlg'),formKey=action.split(':')[0]
 studioPicker.close();clearResume()
 const {was}=sheetBeforeOpen()
 dlg.className=wide?'wide':''
 dlg.dataset.key=formKey
 parkToast()
 dlg.innerHTML='<form id="form" data-form="'+h(action)+'"><div class="dhead">'+ib('返回上一层','sheetBack','arrow-left','sheetBack')+formHeading(title)+ib('关闭','close','x')+'</div><div class="dcontent'+(was&&motionOK()?' swapIn':'')+'">'+content+'<p id="alert" role="alert" hidden></p></div>'+(submit?'<div class="actions">'+b('取消','close','plain')+'<button type="submit" class="mainBtn" title="'+submitKeys()+' + Enter 也能提交">'+h(submit)+'</button></div>':'')+'</form>'
 dlg.setAttribute('aria-label',title)
 sheetAfterOpen(title,submit)
 // The act that opened the sheet names the record it shows; forms opened from there carry no 「问助手」.
 const about=typeof BossChat!=='undefined'?BossChat.refOf(sheet.cur?.act):''
 if(about)askHere(about,title)
 styleDialog($('form'));hydrate(dlg)
 if(!dlg.open){dlg.showModal();sheetHistoryArm()}else(dlg.querySelector('.dhead button:not([hidden])')||dlg).focus({preventScroll:true})
 dlg.scrollTop=0
 placeToast()
 offerDraft($('form'))
}
function goto(i,id='',tab=0){
 clearResume()
 // Leaving with a half-filled form keeps it: the notice offers 继续填写 and the draft stays saved.
 if(sheetShown())dismissEditor(true);else closeDialog()
 view=i;project=id;detailTab=tab;q='';if(i!==2){pickFor='';filterProject='';filterStyle=''}if(i===4)reportDate=d
 draw(true);window.scrollTo(0,0)
}
let enterTimer=0,saveCount=0
// Entrance motion only on a page switch (ui-contracts §3); redraws after typing, saving or syncing stay still.
function pageEnter(){
 if(!motionOK())return
 const root=document.documentElement
 root.dataset.enter='';clearTimeout(enterTimer)
 enterTimer=setTimeout(()=>{delete root.dataset.enter},600)
}
function footLine(){
 const who=space==='demo'?deskSay('示例数据，人名和项目都是虚构的'):firmName()
 const where=showcase?'演示页，刷新后恢复原样':served?(localSeat?'记录保存在这台电脑上':'记录保存在公司那台电脑上'):dbOk?'记录保存在这个浏览器里':'这个页面不能保存，请先导出'
 return '<span>'+h(who)+'　/　'+h(where)+'</span>'+b('设置','oSettings','link','settings')
}
function draw(move=false){
 const key=space+'|'+view+'|'+project,fresh=lastPage!==key,changed=lastPage!==null&&fresh
 lastPage=key
 syncRoute(changed)
 if(view!==0)justDone=null
 document.body.classList.add('dyMode')
 document.body.classList.toggle('dyToday',view===0&&!project)
 morph($('mast'),DayView.mast())
 morph($('foot'),footLine())
 const home=()=>typeof Onboarding!=='undefined'?Onboarding.home(DayView.page):DayView.page()
 // Pages of their own module; the text only shows in the minute a build has the address but not the part.
 const other=(name)=>()=>typeof CompanyUI!=='undefined'&&typeof CompanyUI[name]==='function'?CompanyUI[name]():blank('这一页还没有准备好。')
 const ledgers=()=>{
  const html=other('ledgers')(),id=/data-key="ledger-([A-Za-z0-9_.-]+)"/.exec(html)?.[1]
  return id&&!html.includes('askChat')?html.replace('<div class="tools">',m=>m+askButton('ledger:'+id,s.company?.ledgers?.find(x=>x.id===id)?.name)):html
 }
 // The chat itself lives outside #main (assistant.js) and lays itself over this empty stand.
 const chatStand=()=>'<div class="chStand" data-key="chStand"></div>'
 const pages=[home,projectsPage,libraryPage,teamView,reportPage,skLanding,projectsPage,todayPage,queuePage,slLibrary,slHistory,settingsPage,chatStand,other('calendar'),ledgers]
 const page=project?(view===6?projectPage():ownerProjectPage()):(pages[view]||home)()
 const html=(!dbOk?'<div class="warn">本页无法持久保存，关闭前请导出。请勿录入真实资料。</div>':'')+(signal?'<div class="warn" data-key="signal">'+h(signal)+(link==='session'?'':b('重新载入','reload','link'))+'</div>':'')+'<section class="enter">'+page+'</section>'
 if(fresh||move&&changed){$('main').innerHTML=html;pageEnter()}else morph($('main'),html)
 hydrate($('main'))
 hydrate($('mast'));document.title=space==='demo'?'示例数据 · 老板工作台':firmName()
 if(fresh&&view===11)Settings.enter()
 if(typeof BossChat!=='undefined')BossChat.layout()
}
function projectTile(a,t,assetCount){
 const late=t.filter(t=>t.due&&t.due<d)
 const line=a.closed?(a.closedUnknown?ended('交付日期不详'):/^\d{4}$/.test(a.closed)?a.closed+' 年':fmt(a.closed))+ended('交付　·　')+assetCount+' 份资料'+(t.length?' · '+t.length+' 件跟进中':''):t.length?t[0].title+(t[0].due&&t[0].due>=d?' · '+realDate(t[0].due)+'到期':''):a.next||'暂无待办'
 // Who it is for and who looks after it; type and style only when somebody wrote them down.
 const about=[designs()?'':a.client,styleOf(a),a.type==='其他'?'':a.type,u(a.owner).name].filter(Boolean)
 return '<button class="projectTile" data-act="'+h('project:'+a.id)+'"><div class="media">'+businessPhoto(a)+chip(a.closed?ended('已交付'):a.phase,a.closed?'dim':'')+'<span class="launch">'+ic('arrow-up-right')+'</span></div><div class="tileBody"><div class="line"><h3>'+h(a.name)+'</h3>'+(a.size?'<span class="sqm">'+a.size+' m²</span>':'')+'</div><div class="meta">'+about.map(h).join('<i></i>')+'</div><div class="tileTail">'+ic(a.closed?'layers':late.length?'circle-alert':'clock-3')+'<span>'+h(line)+'</span>'+(a.closed?'':late.length?'<strong>'+late.length+' 逾期</strong>':'<small>'+t.length+' 未完</small>')+'</div></div></button>'
}
// Pictures lead a design firm's projects. An order or a class has none, so it starts as a list until the boss picks.
const pictured=()=>space==='demo'||s.projects.some(a=>a.cover)
const asRows=()=>layout===null?!designs()||!pictured():!!layout
function projectList(){
 const term=deskTerms().project
 const tasksByProject=new Map(),assetCounts=new Map()
 for(const t of sorted(D.ledger(s).tasks.filter(t=>!t.finished&&t.project))){
  if(!tasksByProject.has(t.project))tasksByProject.set(t.project,[])
  tasksByProject.get(t.project).push(t)
 }
 for(const a of s.assets)assetCounts.set(a.project,(assetCounts.get(a.project)||0)+1)
 const arr=s.projects.filter(a=>(!pTab||(pTab===1?!a.closed:a.closed))&&matches(q,a.name,a.client||'',a.type,styleOf(a),a.brief,a.palette,a.next||'',u(a.owner).name))
 return arr.length?'<div class="gallery '+(asRows()?'rows':'')+'">'+arr.map(a=>projectTile(a,tasksByProject.get(a.id)||[],assetCounts.get(a.id)||0)).join('')+'</div>':blank(s.projects.length?'没有符合条件的'+term+'。':'还没有'+term+'。',(s.projects.length&&(pTab||q.trim())?b('清空筛选','clearProj','plain','rotate-ccw'):'')+b('新建'+term,'newProject',s.projects.length?'link':'mainBtn','plus'))
}
function projectsPage(){
 const term=deskTerms().project
 return head('全部'+term,b('新建'+term,'newProject','mainBtn','plus'),live().length+' 个进行中，'+(s.projects.length-live().length)+ended(' 个已交付'))+
 '<div class="filters">'+pills([['全部',s.projects.length],['进行中',live().length],[ended('已交付'),s.projects.length-live().length]],pTab,'pTab')+'<div class="tools">'+search('搜索'+term+(designs()?'、风格、负责人':'、客户、负责人'),q)+'<div class="tog">'+ib('画廊','layout:0','layout-grid',asRows()?'':'selected')+ib('列表','layout:1','list',asRows()?'selected':'')+'</div></div></div><div id="results">'+projectList()+'</div>'
}
function projectForm(a){
 const term=deskTerms().project,design=designs(),style=a?styleOf(a):'',keep=(list,v)=>v&&!list.includes(v)?[v,...list]:list
 const covers=['庭院会客','木调餐厅','餐厅书墙','庭院借景','榻榻米茶室','中古客厅'].map((t,i)=>[i,t])
 // The phase and the type it already has stay in the list, also when the company's own list has changed since.
 const base=duo(field(term+'名称','name',a?.name,'text',65),field('客户（选填）','client',a?.client,'text',60,false))+
  duo(select('负责人','owner',listU(),a?.owner),select('阶段','phase',keep(phasesOf(s),a?.phase),a?.phase))+
  duo(design?select('类型','category',keep(types,a?.type),a?.type):field('类型（选填）','category',a?.type==='其他'?'':a?.type,'text',35,false),field('下一步（选填）','next',a?.next,'text',180,false))+
  // Asked of design firms; elsewhere only shown when somebody has filled them in.
  (design||a?.size||style?duo(field('面积（㎡，选填）','size',a?.size,'number',15,false),field(design?'设计风格（选填）':'风格（选填）','style',style,'text',80,false)):'')
 const brief=area(design?'设计需求与现场限制（选填）':'客户要求和说明（选填）','brief',a?.brief,1200,false)+(design||a?.palette?field('材质、色彩与光线（选填）','palette',a?.palette,'text',240,false):'')
 const samplesVisible=space==='demo'&&!a?.cover&&(typeof showcase!=='undefined'&&showcase||!!a&&(!a.id||/^p[0-5]$/.test(a.id)))
 const cover=(a?.cover?'<div class="coverLive">'+projectPhoto(a)+'</div>':'')+
  (samplesVisible?select('示意封面','art',covers,a?.art??0):'<input type="hidden" name="art" value="'+h(a?.art??0)+'">')+
  pictureField(a?.cover?'更换封面':'使用自己的封面图')+
  hint(a?.cover?'不选择新图片时保留原封面。':samplesVisible?deskSay('自己上传的图片优先显示。示意图只用于识别项目。'):'可以先留空，列表里会用'+term+'名称做封面。')
 openBox((a?'编辑':'新建')+term,formSection('基本信息','folder-kanban',base)+formSection(design?'设计要求':'要求和说明',design?'swatch-book':'notebook-pen',brief)+formSection('封面','image',cover),'project:'+(a?.id||''),'保存'+term,true)
}
function projectPage(){
 const a=p(project),done=a.closed,assets=s.assets.filter(r=>r.project===project),all=D.ledger(s).tasks.filter(t=>t.project===project),linked=a.refs.map(id=>byId(s.assets,id))
 const jobs=s.jobs.filter(t=>t.project===project),notes=s.notes.filter(t=>t.project===project)
 const term=deskTerms().project,design=designs(),drafts=design||jobs.length>0,tab=detailTab===2&&!drafts?0:detailTab
 let detail=''
 const tasks=bar(term+'里的工作',!done?b('派活','task:'+a.id,'smallBtn','plus'):'')+taskList(sorted(all.filter(x=>!x.finished)))+(all.some(t=>t.finished)?'<details><summary>已完成 '+all.filter(t=>t.finished).length+' 项</summary>'+taskList(all.filter(t=>t.finished))+'</details>':'')
 const brief=bar(done?ended('交付回顾'):term+'简述')+(design||!a.client?'':row('客户',a.client))+row(design?'设计需求':'客户要求',a.brief||'未填写')+(design||a.palette?row('材质与光线',a.palette||'未填写'):'')+row(done?ended('交付日期'):'下一步',done||a.next||'暂未安排')+(a.summary?row('回顾',a.summary):'')
 const timeline=bar(term+'动态',done?'':b('补记','note:'+project,'link','notebook-pen'))+([...notes.map(n=>({date:n.created,t:n.source,body:n.body})),...all.flatMap(t=>t.logs.map(l=>({date:l.on,t:t.title+' · '+l.state,body:l.body})))].sort((x,y)=>y.date.localeCompare(x.date)).map((n,i)=>({...n,id:'n'+i})).reduce((html,n,i,all)=>i?html:paged('timeline|'+project+'|'+all.length,all,v=>row(v.date+' / '+v.t,v.body)),'')||hint('还没有补记。'))
 const own=bar(design?'项目原件与经验':term+'资料',b('登记资料','assetNew:'+a.id,'smallBtn','plus'))+assetGrid(assets)
 const resource=bar(design?'引用的设计资料':'引用的资料',done?'':b('去'+libraryName()+'选取','pick:'+a.id,'link','library-big'))+assetGrid(linked,a.id)
 const ai=bar('设计任务',done?'':b('新建设计任务','jobNew:'+project,'mainBtn','message-circle'))+hint('任务会固定所选资料的版本和设计原则。原文件不会自动发送。')+(jobs.map(jobRow).join('')||blank('尚未建立设计任务。'))
 if(tab===0)detail=done?own+brief+resource:'<div class="split"><div>'+tasks+timeline+'</div><div>'+brief+bar(design?'设计资料':'资料',b('打开资料','detailTab:1','link','arrow-right'))+hint('原有 '+assets.length+' 份，已引用 '+linked.length+' 份。')+(linked.length?assetGrid(linked.slice(0,2),a.id):b(design?'从旧案例选取参考':'从以前的资料里选','pick:'+a.id,'softBtn','layers'))+recommendations(a.id)+'</div></div>'
 if(tab===1)detail=resource+own+(done?'':recommendations(a.id))
 if(tab===2)detail=ai+resource
 if(tab===4)detail=projectSkills(a.id)
 if(tab===3)detail=timeline+tasks
 // Without drafts for an AI model there is no page for them; the numbers of the other pages stay what they were.
 const tabs=[['概览'],[design?'设计资料':'资料',assets.length+linked.length],...(drafts?[['设计任务',jobs.length]]:[]),['动态与工作'],['经验']],at=drafts?[0,1,2,3,4]:[0,1,3,4]
 return '<div class="crumb">'+b('全部'+term,'nav:1','link','arrow-left')+b(term+'摘要','summary:'+a.id,'link','file-text')+'</div><div class="projectHero">'+businessPhoto(a)+'<div><div class="meta">'+h(projectFacts(a))+'</div><h1>'+h(a.name)+'</h1><p>'+h([styleOf(a),u(a.owner).name].filter(Boolean).join('　/　'))+'</p><div class="tools">'+(done?b(design?'引用本案资料':'引用这里的资料','reuse:'+project,'mainBtn','layers')+b('重新开展','reopen:'+a.id,'plain'):(design?b('设计任务','detailTab:2','mainBtn','message-circle'):b('交代工作','oEntry:'+a.id,'mainBtn','plus'))+b('编辑','editProject:'+a.id,'plain','pencil')+b(ended('确认交付'),'deliver:'+a.id,'plain'))+'</div></div></div>'+
 '<div class="pills">'+tabs.map(([name,count],i)=>'<button data-act="detailTab:'+at[i]+'" aria-pressed="'+(tab===at[i])+'">'+h(name)+(count!=null?'<small>'+count+'</small>':'')+'</button>').join('')+'</div>'+detail
}
// One line above the name: how far it is, whose it is, what kind, and the area when it is known.
const projectFacts=a=>[a.closed?ended('已交付'):a.phase,designs()?'':a.client,a.type==='其他'?'':a.type,a.size?a.size+' ㎡':''].filter(Boolean).join(' · ')
function summary(id){
 const a=p(id),term=deskTerms().project;openBox(term+'摘要',row(term,a.name+' · '+(a.closed?ended('已交付'):a.phase))+(a.client?row('客户',a.client):'')+row(designs()?'项目要求':'客户要求',a.brief||'未填写')+row('下一步',a.closed?ended('已交付'):a.next||'暂未安排')+row('当前未完',D.ledger(s).tasks.filter(t=>!t.finished&&t.project===id).map(t=>taskWho(t)+' · '+t.title+' · '+(t.due||'时间待定')).join('\n')||'无')+row('参考来源',a.refs.map(r=>{let v=byId(s.assets,r);return v.title+' v'+v.ver+' · '+p(v.project).name}).join('\n')||'暂无')+hint('只给公司里的人交接用。'))
}
const libFiltered=()=>!!(aTab||filterProject||filterStyle||q.trim())
function assetGrid(arr,target=''){
 if(!arr.length)return view===2&&!project&&s.assets.length&&libFiltered()?blank('没有符合筛选条件的资料。',b('清空筛选','clearLib','plain','rotate-ccw')):blank('暂无资料。')
 return '<div class="assetGrid">'+paged('assets|'+target+'|'+arr.length+'|'+arr[0].id,arr,a=>{
 const linked=target&&p(target).refs.includes(a.id),lock=a.rights==='禁止复用'
 return '<article class="asset"><button class="assetOpen" data-act="'+h('asset:'+a.id)+'"><div class="media">'+thumb(a)+'<span class="badge">'+ic(kicons[kinds.indexOf(a.kind)])+h(assetKind(s,a.kind))+'</span>'+(caption(a).startsWith('场景')?'<small class="illustration">场景示意</small>':'')+'</div><h3>'+h(a.title)+'</h3><small>'+h([p(a.project).name,roomOf(a),'v'+a.ver].filter(Boolean).join(' · '))+'</small></button><div class="line"><small>'+h(a.rights)+(a.path&&!a.file?' · 路径':'')+'</small>'+(linked&&!p(target).closed?b('取消引用','unlink:'+a.id+':'+target,'link'):!linked&&!lock?b('引用','link:'+a.id,'link','plus'):ib('查看资料','asset:'+a.id,'arrow-up-right'))+'</div></article>'
 },{grid:true})+'</div>'
}
function filteredAssets(){
 return s.assets.filter(a=>(!aTab||kinds[aTab-1]===a.kind)&&(!filterProject||filterProject===a.project)&&(!filterStyle||filterStyle===p(a.project).style)&&(!pickFor||a.project!==pickFor)&&matches(q,a.title,a.room,a.kind,assetKind(s,a.kind),a.body,a.avoid,a.path,a.filename,a.file,(a.colors||[]).join(' '),p(a.project).style,p(a.project).name,p(a.project).palette,a.ver))
}
function libraryPage(){
 const styles=[...new Set(s.projects.map(styleOf).filter(Boolean))],general=!designs()
 return head(libraryName(),b(general?'常用做法':'设计经验','oMethods','plain','layers')+(s.projects.length?b('添加资料','assetNew','mainBtn','plus'):b('新建'+deskTerms().project,'newProject','mainBtn','plus')),general?'':'找回交付过的图纸、模型和做法。')+
 (pickFor?'<div class="context">正在为「'+h(p(pickFor).name)+'」选资料'+b('返回'+deskTerms().project,'project:'+pickFor+':1','link','arrow-left')+'</div>':'')+
 (general?(s.assets.length?'<div class="filters">'+search('查资料或文件',q)+(libFiltered()?b('清空筛选','clearLib','link','rotate-ccw'):'')+'</div>':''):
 '<div class="filters">'+pills(['全部',...kinds],aTab,'aTab')+search('查空间、材质、风格、文件',q)+'</div><div class="selects"><select id="byProject" aria-label="'+h('筛选'+deskTerms().project)+'">'+opts([['','全部来源'+deskTerms().project],...listP()],filterProject)+'</select><select id="byStyle" aria-label="筛选风格">'+opts([['','全部风格'],...styles],filterStyle)+'</select>'+(libFiltered()?b('清空筛选','clearLib','link','rotate-ccw'):'')+'</div>')+'<div id="results">'+assetGrid(filteredAssets(),pickFor)+'</div>'
}
function assetInfo(id){
 const a=byId(s.assets,id),source=p(a.project),used=s.projects.filter(v=>v.refs.includes(id))
 const next=s.assets.find(v=>v.prev===id)
 openBox(a.title,'<div class="preview">'+thumb(a)+'<small>'+h(caption(a))+'</small></div>'+(a.file==='table.obj'?'<label>旋转预览<input id="angle" type="range" min="0" max="628" value="62"></label>':'')+
 '<div class="chips">'+chip(assetKind(s,a.kind))+chip('v'+a.ver)+chip(a.rights)+'</div>'+(designs()?row('空间 / 项目',a.room+' / '+source.name):row(deskTerms().project,[source.name,roomOf(a)].filter(Boolean).join(' / ')))+(a.colors?.length?row('配色参考',a.colors.join('  ')):'')+row(designs()?'可借鉴之处':'内容',a.body)+row('限制与反例',a.avoid)+(a.path?row('原件路径（仅登记，未读取）',a.path):'')+
 (a.file?row('附带原件',a.filename||a.file)+b('下载原件','file:'+a.id,'smallBtn','download'):'')+
 assetReceipts(a.id)+row('引用它的'+deskTerms().project,used.map(v=>v.name).join('、')||'暂无')+'<div class="tools">'+(a.prev?b('上一版','asset:'+a.prev,'link','history'):'')+(next?b('看新版','asset:'+next.id,'link','arrow-right'):b('登记新版','assetNext:'+a.id,'link','plus'))+b('来源'+deskTerms().project,'project:'+a.project,'link','arrow-up-right')+'</div>'+
 (a.rights!=='禁止复用'?'<div class="actions">'+b('引用到进行中的'+deskTerms().project,'link:'+id,'mainBtn','layers')+'</div>':hint(deskSay('未开放跨项目引用。'))))
}
function newAsset(pid,prev,initial=null){
 const a=prev?byId(s.assets,prev):null,term=deskTerms().project,design=designs()
 // The stored kinds stay the same for every trade; the list shows the words this one uses, the everyday ones first.
 const kindList=(design?kinds:['材料','设计图','效果图','风格笔记',...(initial?.kind==='模型'?['模型']:[])]).map(k=>[k,assetKind(s,k)])
 const info=(prev?row(term+' / 类型',p(a.project).name+' / '+assetKind(s,a.kind)):duo(select(term,'project',listP(),pid),select('资料类型','kind',kindList,initial?.kind||(design?'风格笔记':'材料'))))+
  field('资料名称','title',a?.title||initial?.title,'text',100)+duo(design?field('空间','room',a?.room||initial?.room,'text',60):field('分类（选填）','room',(a?roomOf(a):'')||initial?.room,'text',60,false),field('版本号','ver',prev?'':'01','text',25))
 const scope=select('复用范围','rights',modes,a?.rights||initial?.rights||'禁止复用')+hint(design?'仅供参考的资料不会带入设计任务。禁止复用的资料只在原案中留档。':deskSay('禁止复用的资料只留在原来的项目里。'))+
  (design||a?.colors?.length?field('参考色号（选填，如 #E1D2B9 #5A473B）','colors',a?.colors?.join(' '),'text',160,false):'')+area(design?'哪些设计决定值得复用，为什么':'内容要点','body',a?.body||initial?.body,1800)+area(design?'适用限制、反例或禁用项':'用的时候要注意什么','avoid',a?.avoid||initial?.avoid,1000)
 const files=field('原件路径（只登记位置）','path','','text',500,false)+fileInput()+pictureField('配套预览图')+formNote((design?'模型、设计图和效果图':'文档和图片')+'至少登记路径或附一份文件。超出大小的原件请留在原目录。')
 openBox(prev?'登记新版本':design?'登记设计资料':'登记资料',formSection('资料信息','file-text',info)+formSection('复用说明','layers',scope)+formSection('文件与预览','file-box',files),'asset:'+(prev||''),'保存资料',true)
 if(initial?.binary?.size){
  const el=$('form').elements.binary
  try{const batch=new DataTransfer();batch.items.add(initial.binary);el.files=batch.files;el.dispatchEvent(new Event('change',{bubbles:true}))}
  catch{showError(Error('已带入文字，请在文件与预览里重新选择原件。'))}
 }
}
function linkAsset(id){
 const a=byId(s.assets,id),targets=live().filter(r=>r.id!==a.project&&!r.refs.includes(id))
 const focus=pickFor||project
 openBox('引用到'+deskTerms().project,row(assetKind(s,a.kind)+' · v'+a.ver,a.title)+row('来源',p(a.project).name)+row('适用限制',a.avoid)+
 (targets.length?select('目标'+deskTerms().project,'project',targets.map(r=>[r.id,r.name]),focus)+hint(a.rights==='仅供参考'&&designs()?'只挂参考条目，不带入 AI 设计任务。':deskSay('固定引用本版本。原件仍在原项目，新版不会自动替换。')):hint(deskSay('没有可添加的项目，可能已经引用该版本。'))),'link:'+id,targets.length?'确认引用':'')
}
function jobRow(j){return '<button class="jobRow" data-act="'+h('job:'+j.id)+'"><span>'+ic('message-circle')+'<b>'+h(j.packet.purpose)+'</b><small>'+h(j.created)+' · '+j.packet.sources.length+' 份参考</small></span><span>'+h(j.status)+ic('chevron-right')+'</span></button>'}
function jobForm(id,pre=null){
 const a=p(id)
 const refs=s.assets.filter(r=>(a.refs.includes(r.id)||r.project===id)&&r.rights==='内部复用')
 openBox('新建设计任务',select('产出目标','purpose',purposes,pre?.v.purpose)+area('要解决的设计问题','goal',pre?.prompt||a.next||a.brief,1200)+jobSkillConfig()+
 (refs.length?bar('勾选本次使用的资料')+refs.map(v=>'<label class="tick"><input type="checkbox" name="selection" value="'+h(v.id)+'" '+(a.refs.includes(v.id)?'checked':'')+'>'+h(v.title+' v'+v.ver+' · '+p(v.project).name)+'</label>').join(''):hint('暂时没有可用参考。仍可仅凭项目需求建任务。'))+hint('仅供参考和禁止复用的资料不能勾选。原件可以另外打包保存，不会发送给文本模型。')+b('去'+deskTerms().library+'选资料','pick:'+id,'link','layers'),'job:'+id,'建立任务',true)
 updateChoice(pre?.v.id||'',pre?.sample||false)
}
function jobInfo(id){
 const j=byId(s.jobs,id),readonly=j.status==='已采纳'||!!p(j.project).closed
 const runs=j.runs||[]
 openBox(j.packet.purpose+' · '+j.status,row('需求与目标',j.packet.goal)+row('固定输入',j.created+' · '+j.packet.sources.length+' 份设计依据')+jobSkillInfo(j)+
 '<details><summary>查看发送给模型的完整文字</summary><pre>'+h(instructions(j.packet))+'</pre></details><div class="tools">'+b('含原件的任务包','bundle:'+id,'link','archive')+b('导出任务 JSON','packet:'+id,'link','download')+b('复制任务书','copyJob:'+id,'link','copy')+'</div>'+
 (!readonly?bar('选择处理方式')+'<div class="stack">'+b('执行本地检查并留档','outline:'+id,'plain','clipboard-list')+b('粘贴自有 AI 的回复','paste:'+id,'plain','notebook-pen')+models.map(m=>b('预览发送给 '+m.title,'model:'+id+':'+m.id,'plain','message-circle')).join('')+'</div>'+hint('本地清单使用规则生成。外部模型需要工作站配置并逐次确认，不会自动发送。'):'')+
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
 return paged('tasks|'+arr.length+'|'+(arr[0].id||arr[0].order||''),arr,t=>{
  if(t.order){
   const x=assignment(t.order),canCopy=D.canReceive(x,d)&&!D.waitOf(x)
   const when=t.finished?fmt(t.finished)+' 完成':t.due?(t.due<d?'逾期 · ':'')+realDate(t.due):''
   return (canCopy?'<div class="taskWithCopy">':'')+'<button class="taskRow" data-act="'+h('txDetail:'+t.order)+'"><span class="taskLead">'+ic('clipboard-check')+'</span><span class="grow"><b>'+h(t.title)+'</b><small>'+h(projectName(t.project)+' · '+(t.who||cardOwner(t.owner)))+'</small></span><span class="end">'+h(onlyStatus(t))+'<small>'+h(when)+'</small></span>'+ic('chevron-right')+'</button>'+(canCopy?b('复制派活','txCopy:'+t.order,'lineCopy','copy')+'</div>':'')
  }
  const who=u(t.owner),late=t.due&&t.due<d&&!t.finished,quick=regularCopy(t)
  return (quick?'<div class="taskWithCopy">':'')+'<button class="taskRow" data-act="'+h('taskInfo:'+t.id)+'"><span class="taskLead '+(late||t.state==='受阻'?'rust':'')+'">'+ic(t.finished?'circle-check':t.state==='待验收'?'clipboard-check':late||t.state==='受阻'?'circle-alert':'clock-3')+'</span><span class="grow"><b>'+h(t.title)+'</b><small>'+h(p(t.project).name)+' · '+h(who.name)+(t.appt&&!t.finished?' · 约定 '+realDate(t.appt):'')+'</small></span><span class="end '+(late?'rust':'')+'">'+h(onlyStatus(t))+'<small>'+h(t.finished?fmt(t.finished)+' 完成':t.due?(late?'逾期 · ':'')+realDate(t.due):'时间待定')+'</small></span>'+ic('chevron-right')+'</button>'+(quick?quick+'</div>':'')
 })
}
function taskForm(pid,who){
 if(!live().length){openBox('先建一个'+deskTerms().project,hint(deskSay('当前没有进行中的项目。'))+b('新建'+deskTerms().project,'newProject','mainBtn','plus'));return}
 openBox('登记派工',duo(select('进行中的'+deskTerms().project,'project',listP(true),pid),select('交给谁','owner',listU(),who||'self'))+field('交付事项','title','','text',140)+area('交代内容、来源和完成标准','description')+duo(field('跟进截止日（选填）','due','','date',10,false),field('已确认约定（选填）','appt','','date',10,false))+hint('登记后列为待接单。未确认日期请留空，不自动外发。'),'task','登记派工')
}
function taskInfo(id){
 const t=byId(s.tasks,id),can=!p(t.project).closed
 openBox(t.title, '<div class="chips">'+chip(t.state)+chip(u(t.owner).name)+chip(p(t.project).name)+'</div>'+row('交代内容',t.description)+row('派工日 / 跟进截止 / 约定',t.assigned+' / '+(t.due||'待定')+' / '+(t.appt||'待定'))+(t.evidence?row('交付依据',t.evidence):'')+
 '<div class="tools">'+(can?(t.finished?b('重新打开','progress:'+id+':1','plain','rotate-ccw'):(t.state==='待验收'?b('验收通过','progress:'+id+':3','mainBtn','check')+b('退回修改','progress:'+id+':1','plain'):b('更新进展','progress:'+id+':1','mainBtn','pencil')+b('登记交付','progress:'+id+':2','plain','upload'))+b('拟跟进','chase:'+id,'link','send')+(t.state!=='待验收'?(t.appt?b('撤下原约','cancelDate:'+id,'link','calendar-days'):(/联系|预约|约时间|确认.*时间|确认.*日期/.test(t.title)&&!t.parent?b('确认约定并接续','book:'+id,'link','calendar-days'):'')):'')):'')+'</div>'+bar('历史与依据')+t.logs.map(l=>row(l.on+' · '+u(l.owner).name+' · '+l.state,l.body+(l.evidence&&l.evidence!==l.body?'\n依据　'+l.evidence:'')+(l.appt?'\n约定　'+l.appt:''))).join('')+
 b('打开'+deskTerms().project,'project:'+t.project,'link','arrow-up-right'))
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
 '<div class="split"><div>'+bar('需要我跟进',b('全部事项','allTasks','link','list'))+taskList(priority)+dueReviews()+bar('没有跟进日期')+taskList(queue.filter(t=>!t.due&&!t.appt))+'</div><div>'+bar('未来七天')+'<div class="week">'+Array.from({length:7},(_,i)=>{const dt=shift(d,i);return '<button data-act="teaDay:'+i+'" aria-pressed="'+(teaDay===i)+'"><small>'+wday(dt)+'</small><b>'+Number(dt.slice(-2))+'</b><i>'+(queue.some(t=>t.due===dt||t.appt===dt)?'•':'')+'</i></button>'}).join('')+'</div>'+taskList(schedule)+bar('补记',b('查看简报','nav:4','link'))+(s.notes.slice(0,4).map(n=>row(p(n.project).name+' · '+n.source,n.body)).join('')||hint('这里显示电话、会议和现场补记。'))+'</div></div>'
}
// What a task last said, up to a day. Records are kept newest first; the sample company keeps them the other way round.
const lastLog=(t,day='9999')=>(t.logs||[]).filter(l=>!l.undone&&l.on<=day).reduce((a,l)=>!a||l.on>a.on?l:a,null)
function reportPage(){
 const dt=reportDate,rows=D.ledger(s).tasks.map(t=>{const l=lastLog(t,dt);return l?{...t,...l,finished:l.state==='已完成'?l.on:'',appt:l.appt||'',mark:l.on}:null}).filter(Boolean)
 const changed=rows.filter(t=>t.mark===dt),open=rows.filter(t=>!t.finished)
 return head('工作简报','<input id="reportDay" type="date" aria-label="简报日期" max="'+d+'" value="'+dt+'">'+b('回到今天','dayNow','plain'),dt+'　·　'+changed.length+' 件有进展，'+open.length+' 件未完成')+
 hint('按登记日回看当日最后状态。点事项查看最新情况和历史。仅含已登记内容，不代表全部聊天记录'+(designs()?'或现场':'和实际')+'进展。')+
 '<div class="split"><div>'+bar('当天有变化')+taskList(changed)+bar(designs()?'现场与会议':'当天的动态')+(s.notes.filter(v=>v.created===dt).map(n=>row(p(n.project).name,n.body)).join('')||hint('当天没有补记。'))+'</div><div>'+bar('当日仍未完成')+taskList(sorted(open))+'</div></div>'
}
function initials(a){return memberPhoto(a)}
function personInfo(id,tab='0'){
 const a=u(id),st=stats(D.ledger(s),id,d)
 const arr=[st.open,st.today,st.all,st.done,st.late,st.review]
 openBox('同事详情','<div class="line">'+
 '<div class="identity">'+initials(a)+'<div><h3>'+h(a.name)+'</h3><small>'+h(a.role)+(a.nick?' · 群内昵称 '+h(a.nick):'')+'</small></div></div><div class="tools">'+ib('修改姓名与岗位','staffEdit:'+a.id,'pencil')+(a.left?'':b('派活','assign:'+id,'mainBtn','plus'))+'</div></div>'+
 hint(a.groups.length?'来自 '+a.groups.join('、'):'手动添加')+b(a.left?'恢复在岗':'离岗与经验交接','skTransfer:'+id,'link','history')+bar('近 30 天的交付记录')+hint(shift(d,-29)+' 至 '+d)+
 '<div class="statGrid">'+[['新交代',st.month.length],['已完成',st.done.length],['按期 / 有期限',st.dated.length?st.ontime.length+' / '+st.dated.length:'暂无'],['当前受阻',st.blocked.length]].map(([n,v])=>'<div><small>'+n+'</small><strong>'+v+'</strong></div>').join('')+'</div>'+
 hint('未完和逾期包含跨月任务。收到材料待验收的事项仍记未完。')+
 pills(['未完成','今日派工','全部交代','近月完成','逾期','待验收'].map((n,i)=>[n,arr[i].length]),+tab,'person:'+id)+taskList(+tab===3?[...arr[3]].sort((a,b)=>b.finished.localeCompare(a.finished)):sorted(arr[+tab]))+bar('留下的经验与任务反馈')+(repo().cases.filter(x=>x.who===id).map(caseRow).join('')||hint('还没有关联反馈。')), '','',true)
}
function staffForm(a){
 const avatar='<span class="avatarSample" aria-hidden="true">'+ic('user-plus')+'<span class="avatarLetter"></span>'+(a?.avatar?'<img data-file="'+h(a.avatar)+'" data-type="'+h(a.avatarType)+'" alt="">':'')+'</span>'
 openBox(a?'修改同事资料':'添加同事',avatar+pictureField('头像')+(a?.avatar?tick('clearAvatar','改回文字头像'):'')+
 (a?.nick?row('群内昵称（保留）',a.nick):'')+field('姓名','name',a?.name,'text',80)+field('岗位（选填）','role',a?.role==='未设岗位'?'':a?.role||'','text',50,false),
 'staff:'+(a?.id||''),a?'保存修改':'添加同事')
 if(!a)$('form').elements.name.focus({preventScroll:true})
}
function importBox(reset=true){
 if(reset){importData=space==='demo'?groupSamples(d):null;importIds=[]}
 const groups=importData?recentGroups(importData,d):[]
 openBox(deskSay('选择员工群'),hint('第一步 · 近 30 天（'+shift(d,-29)+' 至 '+d+'）有活动的群。可多选。')+
 '<div class="context">'+(space==='demo'&&importData?.scope==='demo'?'当前为虚构群样例':'只读取你选取的授权名单')+'，没有连接聊天账号。完整名单含未发言者，仅有发言记录的群可能缺人。</div>'+
 '<label class="upload">导入群名单文件<input type="file" id="groupFile" accept=".json,application/json"></label>'+b('下载格式样例','exampleGroups','link','download')+
 (groups.length?groups.map(g=>'<label class="groupChoice"><input type="checkbox" name="groups" value="'+h(g.id)+'" '+(importIds.includes(g.id)?'checked':'')+'><span><b>'+h(g.name)+'</b><small>'+h(g.date)+' · '+(g.complete?'完整名单':'仅发言人')+'</small></span><small>'+candidates(s,importData,[g.id],d).length+' 人</small></label>').join(''):'<div class="blank">暂无可选群。请导入近 30 天的授权名单。</div>')+'<p id="groupInfo" class="hint"></p>','groups',groups.length?'下一步 · 核对成员':'')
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
 openBox('核对群成员',hint('第二步 · '+importing.length+' 位。仅勾选真实的同事，未勾选者不导入。重名的不同账号要分别核对。')+
 '<div class="line">'+b('重新选群','groupsBack','link','arrow-left')+b('选择全部新成员','chooseAll','link','check-check')+'</div>'+
 importing.map((a,i)=>{
  const existing=a.existing?u(a.existing):null
  return '<div class="candidate"><label class="tick"><input type="checkbox" name="who" value="'+i+'" '+(existing?'checked':'')+'><span><b>'+h(a.nick)+'</b> '+(existing?chip('已在册'):dupe(a.nick)?chip('同名分列'):'')+'<small>'+h(a.groups.join(' / '))+' · '+(a.seen?fmt(a.seen)+' 发言':'无近期发言记录')+(dupe(a.nick)?' · 账号尾号 '+h(a.accountRef.slice(-5)):'')+'</small></span></label>'+
  (existing?hint('保留 '+existing.name+' · '+existing.role):duo(field('显示姓名','name'+i,a.nick,'text',80,false),field('岗位（选填）','role'+i,'','text',50,false)))+'</div>'
 }).join('')+'<p class="hint" id="selectedCount"></p>','members','导入勾选成员',true)
 countSelected()
}
function countSelected(){if($('selectedCount'))$('selectedCount').textContent='已勾选 '+document.querySelectorAll('input[name=who]:checked').length+' 人。未填姓名时使用群内昵称。'}
function noteForm(pid){
 if(!live().length)return openBox(deskSay('请先建一个进行中的项目'),hint(deskSay('补记要归到一个项目里。'))+b('新建'+deskTerms().project,'newProject','mainBtn','plus'))
 openBox('补记动态',duo(select(deskTerms().project,'project',listP(true),pid),select('来源','source',[designs()?'现场补记':'当面说的','消息摘录','电话纪要','会议纪要','个人备忘']))+area('原话与变化','body','',3000)+hint(deskSay('补记会留在项目的动态里。需要跟进时，请另外派活。')),'note','保存补记')
}
// Search covers decisions, deliveries, return reasons, project notes, jots, long-term memory and open proposals.
// Several words narrow the result; when nothing has all of them, the closest partial matches are listed.
function searchBox(){openBox('搜索工作台',search('人名、事情、资料、经验里的词')+'<div id="hits" aria-live="polite"></div>');$('q').focus();findAll('')}
function searchRows(){
 const rows=[],add=(kind,title,act,text,sub='')=>rows.push({kind,title:String(title||''),act,text:String(text||''),sub})
 const pn=id=>id?s.projects.find(x=>x.id===id)?.name||'':''
 const who=id=>id==='self'?'我':s.people.find(x=>x.id===id)?.name||''
 const word=deskTerms()
 for(const r of s.projects)add(word.project,r.name,'project:'+r.id,[r.client,styleOf(r),r.type,r.brief,r.palette,r.next,r.summary].filter(Boolean).join(' '),r.closed?ended('已交付'):r.phase)
 for(const t of s.tasks){
  add(t.finished?'已办完':'工作',t.title,'taskInfo:'+t.id,[t.description,t.said,t.evidence,who(t.owner)].join(' '),[pn(t.project)||'公司事务',who(t.owner),t.due?fmt(t.due):''].filter(Boolean).join(' · '))
  for(const l of t.logs||[]){
   if(!l.body||l.body===t.title||l.body===t.description)continue
   add(l.action==='return'?'退回原因':l.state==='已完成'||l.state==='待验收'?'决定与交付':'进展',t.title,'taskInfo:'+t.id,[l.body,l.evidence].join(' '),[pn(t.project),l.on?fmt(l.on):''].filter(Boolean).join(' · '))
  }
 }
 for(const x of D.state(s).work){
  const answers=x.submission?.answers?Object.values(x.submission.answers).join(' '):''
  add(answers?word.staff+'交回':'派活',x.title,'txDetail:'+x.id,[x.body,answers,cardOwner(x.owner)].join(' '),[x.project?pn(x.project):'公司事务',cardOwner(x.owner)].join(' · '))
 }
 for(const n of s.notes)add(word.project+'动态',pn(n.project)+' · '+n.source,'project:'+n.project,n.body,n.created?fmt(n.created):'')
 for(const j of s.office?.jots||[])add(j.todo?'我的待办':'随手记',j.title||cut(j.body,30),'oList:jots',j.body,[pn(j.project),j.on?fmt(j.on):''].filter(Boolean).join(' · '))
 for(const m of s.memory||[])add('长期记忆',cut(m.text,30),'srchMem:'+m.id,[m.text,(m.tags||[]).join(' ')].join(' '))
 for(const i of (s.inbox||[]).filter(i=>i.status==='open'))add('待确认',cut(i.quote||Object.values(i.payload||{}).filter(v=>typeof v==='string').join(' '),30),'srchInbox:'+i.id,[i.quote,i.speaker,i.source?.name,...Object.values(i.payload||{}).filter(v=>typeof v==='string')].join(' '),i.source?.name||'')
 for(const r of s.assets)add(assetKind(s,r.kind),r.title,'asset:'+r.id,[roomOf(r),r.body,r.avoid,r.path,r.filename,(r.colors||[]).join(' ')].join(' '),pn(r.project))
 for(const r of s.people)add(word.staff,r.name,'person:'+r.id,[r.nick,r.role,(r.aliases||[]).join(' ')].join(' '),r.left?'已离岗':r.role)
 if(typeof P!=='undefined'&&P.entries)try{for(const e of P.entries(s))if(e.src==='lesson'&&e.status!=='停用')add('经验',e.title,'slLesson:'+e.id,[...new Set([e.said,e.when,...(e.do||[]),...(e.dont||[]),...(e.checklist||[]),...(e.tags||[])].filter(v=>v&&v!==e.title))].join(' '),e.project?pn(e.project):'公司通用')}catch{}
 const co=s.company||{},text=v=>Array.isArray(v)?v.join(' '):String(v??'')
 for(const e of co.events||[])add('日程',e.title,'co:event:'+e.id,[e.place,e.note,text(e.who)].join(' '),e.on?fmt(e.on)+(e.start?' '+e.start:''):'')
 for(const l of co.ledgers||[])add('台账',l.name,'co:ledger:'+l.id,l.about,'')
 for(const e of co.entries||[]){
  if(e.archived)continue
  const l=(co.ledgers||[]).find(x=>x.id===e.ledger);if(!l)continue
  const shown=l.fields.filter(f=>e.values?.[f.key]!=null&&e.values[f.key]!=='').map(f=>text(e.values[f.key]))
  add(l.name,shown[0]||l.name,'co:entry:'+e.id,[...shown,e.note].join(' '),shown.slice(1,3).join(' · '))
 }
 if(typeof slSnapshot==='function')try{for(const {f,v} of slSnapshot().items)add('做法',v.title,'slDetail:'+v.id,[v.trigger,v.match,typeof scopeText==='function'?scopeText(f):''].join(' '))}catch{}
 return rows
}
const marked=(text,terms,width)=>snippetParts(text,terms,width).map(p=>p.mark?'<mark>'+h(p.text)+'</mark>':h(p.text)).join('')
function findAll(term){
 const box=$('hits');if(!box)return
 const terms=searchTerms(term)
 if(!terms.length){morph(box,hint('输入人名、事情、资料或经验里的词。多个词用空格分开，比如「周五 报价」。'));return}
 let scored=searchRows().map(r=>{const all=r.title+' '+r.kind+' '+r.text+' '+r.sub;return {...r,hits:searchScore(all,terms),inTitle:searchScore(r.title,terms)}}).filter(r=>r.hits)
 // No record holds the words as written (「餐桌排布」): fall back to two-character pieces (CVA-2).
 let near=false
 if(!scored.length){near=true;const pieces=searchPieces(terms);scored=searchRows().map(r=>{const all=r.title+' '+r.kind+' '+r.text+' '+r.sub;return {...r,hits:searchNear(all,terms),inTitle:searchNear(r.title,terms)}}).filter(r=>r.hits);if(scored.length)terms.splice(0,terms.length,...pieces)}
 const full=near?[]:scored.filter(r=>r.hits===terms.length),list=(full.length?full:scored).sort((a,b)=>b.hits-a.hits||b.inTitle-a.inTitle).slice(0,40)
 morph(box,list.length?hint('找到 '+list.length+' 条'+(full.length||terms.length<2&&!near?'':'，没有同时含全部词的，下面是最接近的')+'（↑↓ 选择，回车打开）。')+list.map((r,i)=>{
  const snip=searchScore(r.text,terms)?marked(r.text,terms,64):''
  return '<button type="button" class="hit searchHit" aria-selected="'+(i===0)+'" data-act="'+h(r.act)+'" data-key="'+h(r.kind+'|'+r.act+'|'+r.title)+'"><span class="hitKind">'+h(r.kind)+'</span><span class="hitBody"><b>'+marked(r.title,terms,120)+'</b>'+(r.sub?'<small>'+h(r.sub)+'</small>':'')+(snip?'<span class="hitSnip">'+snip+'</span>':'')+'</span>'+ic('arrow-up-right')+'</button>'
 }).join(''):blank('没有找到。换个说法，或少写几个词试试。',typeof BossChat!=='undefined'?b('让助手找找','chat:find','plain','search'):''))
}
function memoryInfo(id){
 const m=(s.memory||[]).find(x=>x.id===id);ensure(m,'这条长期记忆已经不在了')
 openBox('长期记忆',row('内容',m.text)+(m.tags?.length?row('标签',m.tags.join('、')):'')+(m.at?row('记下时间',String(m.at).slice(0,10)):'')+hint('长期记忆会作为背景交给助手和你自己的 AI 参考。'))
}
function inboxInfo(id){
 const it=(s.inbox||[]).find(x=>x.id===id);ensure(it,'这条提议已经处理过了')
 const pre=typeof inboxPreview==='function'?inboxPreview(s,it,d):null
 openBox('待确认的提议',row('将会发生什么',inboxSay(pre?.text||''))+(it.quote?row('原话',it.quote):'')+row('来源',[it.source?.name,it.speaker,it.when].filter(Boolean).join(' · '))+hint('回到首页「有待你确认」那张卡里确认、修改或放弃。'))
}
function results(){
 const box=$('results')
 if(!box)return
 morph(box,view===5?skRows():view===1?projectList():view===2?assetGrid(filteredAssets(),pickFor):'')
 hydrate(box)
}
async function action(act,node){
 const [kind,a,z]=act.split(':')
 if(saving)return
 if(kind==='moreRows')return moreRows(a,node)
 if(kind==='wfRestore')return restoreEditor()
 if(kind==='sheetBack')return sheetBack()
 if(kind==='set'||kind==='setGo'||kind==='setAll')return Settings.act(act,node)
 if(kind==='chat')return BossChat.act(a,z,node)
 if(kind==='co')return CompanyUI.act(a,z,node)
 if(kind==='day')return DayView.act(a,z)
 if(kind==='oSettings'||kind==='settings')return navigate('settings')
 if(showcase&&['oSpace','swap'].includes(kind))return showcaseGuide()
 if(kind==='oSpace')return spaceSheet()
 if(kind==='srchMem')return memoryInfo(a)
 if(kind==='srchInbox')return inboxInfo(a)
 if(showcase&&kind==='demoReceipt')return previewReceipt(a)
 if(showcase&&kind==='demoReset')return showcaseReset()
 if(kind.startsWith('ob')&&typeof Onboarding!=='undefined')return Onboarding.act(kind,a,z,node)
 if(kind.startsWith('sl'))return slAction(kind,a,z)
 if(kind.startsWith('tx'))return txAction(kind,a,z,node)
 if(/^o[A-Z]/.test(kind))return managerAction(kind,a,z)
 if(kind.startsWith('sk'))return practiceAction(kind,a,z)
 if(['packet','copyJob'].includes(kind)){const j=byId(s.jobs,a);P.canRun(s,j.packet,j.packet.skill?.model||'',d)}
 switch(kind){
 case 'nav':if(+a===9)return slPage(9);if(+a===3){crewSearch='';crewGroup='all';crewFilter='open'}return goto(+a)
 case 'close':if(node?.closest('.actions')&&sheet.stack.length)return sheetBack();return dismissEditor(true)
 case 'project':return goto(1,a,Number(z||0))
 case 'newProject':return newSimpleProject()
 case 'editProject':return projectForm(p(a))
 case 'summary':return summary(a)
 case 'deliver':{
  const left=activeTasks().filter(t=>t.project===a),drafts=s.jobs.filter(j=>j.project===a&&j.status!=='已采纳')
  if(left.length)return openBox('还有 '+left.length+' 项未完成',hint(deskSay('请先核对以下事项，再归档项目。'))+taskList(left))
  return openBox(ended('交付并归档'),hint((designs()?ended('交付后转入案例库，仍可补充资料。'):deskSay(ended('交付后收进已交付的项目，仍可补充资料。')))+'已有版本保留各自的授权范围。'+(drafts.length?'还有 '+drafts.length+' 个设计任务未采纳，归档后只读。':''))+area(designs()?'复盘 · 最成功的选择、做法和限制':'回顾：做了什么、结果怎样、下次注意什么','summary','',1600),'deliver:'+a,ended('确认交付'))
 }
 case 'reopen':return openBox(deskSay('重新开展项目'),hint('会回到之前的阶段，历史记录都保留。'),'reopen:'+a,'重新开展')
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
 case 'unlink':return openBox('取消这条引用',hint(deskSay('原项目和原件不会改变。')),'unlink:'+a+':'+z,'确认取消引用')
 case 'file':{
  const r=byId(s.assets,a)
  if(sampleFiles[r.file])return download(r.file,sampleFiles[r.file])
  const blob=await fileRead(r.file);ensure(blob,'本机没有原件，请检查附件存储');return download(r.filename,blob)
 }
 case 'clearProj':pTab=0;q='';break
 case 'clearLib':filterProject=filterStyle=q='';aTab=0;break
 case 'jobNew':return jobForm(a)
 case 'job':return view===5||view===6?jobInfo(a):plainJob(a)
 case 'bundle':return openBox('导出设计任务包',hint('本地 ZIP 含勾选且允许内部复用的原件、资料清单和设计说明。仅登记路径的文件不会打包。请确认资料用途后再交给其他工具。'),'bundle:'+a,'确认下载 ZIP')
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
 case 'search':return searchBox()
 case 'swap':{
  if(!dbOk)return notice('这个页面不能保存，请先导出现有记录。')
  const old=space
  space=space==='demo'?'private':'demo'
  try{
   DayView.reset()
   await loadSpace(false);closeDialog();window.scrollTo(0,0)
  }catch(e){space=old;throw e}
  return
 }
 case 'export':return download((space==='demo'?'示例数据':firmName())+'-导出-'+d+'.json',JSON.stringify(s,null,2))
 case 'rescueList':closeDialog();return Settings.open('data')
 case 'reload':closeDialog();await loadSpace();return
 case 'logout':clearURLs();sessionStorage.removeItem('studio.session');token='';s=null;closeDialog();parkToast();$('dlg').innerHTML='';return login()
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
// The person page is drawn by crew.js; its head gets the same quiet door to the assistant.
if(typeof crewDetails==='function'&&typeof askButton==='function'){
 const plain=crewDetails
 crewDetails=()=>{const html=plain(),who=teamMember(crewId);return who&&!html.includes('askChat')?html.replace('<div class="heroControls">',m=>m+askButton('person:'+who.id,who.name,'personAsk')):html}
}
// One lock for the whole submission, uploads included: a second click or Ctrl+Enter cannot create a second record.
async function submit(form){
 if(saving||submitting)return notice('正在保存，请稍等')
 submitting=true
 // The old-draft offer belongs to the form being sent; once it is sent the offer is stale.
 if($('toast')?.querySelector('[data-draft]'))hideLane($('toast'),true)
 const btn=form.querySelector('button[type=submit]'),draft=draftId(form)
 if(btn){btn.disabled=true;btn.setAttribute('aria-busy','true')}
 try{await submitForm(form);draftClear(draft)}
 finally{
  submitting=false
  if(btn){btn.disabled=false;btn.removeAttribute('aria-busy');if(btn.dataset.label){btn.textContent=btn.dataset.label;delete btn.dataset.label}}
  form.querySelector('.uploadBar')?.remove()
 }
}
// The record file was damaged and a backup took its place (datadir.mjs): said once on every screen he uses.
let rescuedInfo=null
function sayRescued(){
 const x=rescuedInfo,key='studio.rescued.v1'
 if(!x?.at)return
 try{if(localStorage.getItem(key)===x.at)return;localStorage.setItem(key,x.at)}catch{}
 openBox(!x.from?'记录文件坏了一处，已经修好':x.aside?'记录文件坏了，已经换成备份':'记录文件不见了，已经换成备份',hint((x.aside?'原来的记录文件'+(x.lost?'有地方':'')+'读不出来':'原来的记录文件不在了')+'，'+(x.from?'工作台用了 '+setWhen(x.from)+' 的备份接着开。':'也没有找到备份，工作台把读得出来的都搬进了一个新文件。')+(!x.lost?'那以后到 '+setWhen(x.at)+' 之间记的东西，这里没有，麻烦看一眼，缺的补上。':x.lost.length?'坏的只是一部分：'+x.lost.join('、')+'里有几处读不出来，'+(x.from?'那几处停在备份那一刻':'那几处没有了')+'，麻烦看一眼，缺的补上。其余的都从原来的文件里搬过来了，是最新的。':'原来的内容都还读得出来，已经全部搬过来，没有少东西。'))+(x.aside?hint('坏的文件没有删，叫「'+x.aside+'」，在记录文件夹里。里面有要紧的内容，可以交给帮你安装的人试着取出来。'):''))
 viewActions(b('看看有哪些备份','rescueList','plain')+'<span class="spacer"></span>'+b('知道了','close','mainBtn'))
}
// Links from outside: /?assistant=open and /?assistant=settings.
function openAsked(){
 const at=new URL(location.href),want=at.searchParams.get('assistant')
 if(want==null)return
 at.searchParams.delete('assistant')
 try{history.replaceState(history.state,'',at.pathname+at.search+at.hash)}catch{}
 if(want==='open')BossChat.open({})
 if(want==='settings')Settings.open('assistant')
}
async function submitForm(form){
 const [key,a,z]=form.dataset.form.split(':')
 const data=new FormData(form),v=Object.fromEntries(data)
 if(showcase&&key==='demoRestart'){closeDialog();await loadSpace(false);window.scrollTo(0,0);return}
 if(key==='dayTodo')return save({type:'o-entry',body:v.body,owner:'self',due:v.due||''},()=>{DayView.reset()})
 if(key==='dayMove'){const c=DayView.moved(a,v.due);return c?save(c,()=>DayView.reset()):undefined}
 if(key==='slApply')return slSave(a,form)
 if(key==='slComment')return slSaveComment(a,v)
 if(key.startsWith('tx'))return txSubmit(key,a,z,v)
 if(/^o[A-Z]/.test(key))return managerSubmit(key,a,v)
 if(key.startsWith('sk'))return practiceSubmit(form,key,a,z,v,data)
 if(key.startsWith('co'))return CompanyUI.submit(form.dataset.form,form)
 switch(key){
 case 'bundle':return exportPackage(a)
 case 'project':if(v.picture?.size)[v.cover,v.coverType]=await attachPicture(v.picture);delete v.picture;return save({...v,type:'project',category:v.category?.trim()||'其他',size:v.size===undefined?undefined:v.size?Number(v.size):null,art:Number(v.art),id:a},ev=>{project=ev.project;view=1;detailTab=0;q='';pTab=0})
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
  ensure(rows.length,'至少勾选一位同事')
  return save({type:'import',rows},()=>{teamTab=0;q='';teamReset();importing=[];importData=null})
 }
 }
}
// Clicks: one handler for every data-act. The pressed control shows a busy ring after a short pause,
// and pressing it again while it works does nothing.
document.addEventListener('click',event=>{
 const el=event.target.closest('[data-act]')
 if(!el)return
 event.preventDefault()
 if(el.getAttribute('aria-busy')==='true')return
 if(saving||submitting){if(!el.closest('.dhead'))notice('上一步还在保存，请稍等');return}
 lastClick={el,at:Date.now()}
 const mine={act:el.dataset.act,inSheet:!!el.closest('#dlg')}
 actCtx=mine
 const slow=setTimeout(()=>{if(el.isConnected)el.setAttribute('aria-busy','true')},160)
 let run
 try{run=action(el.dataset.act,el)}finally{if(actCtx===mine)actCtx=null}
 Promise.resolve(run).catch(showError).finally(()=>{clearTimeout(slow);el.removeAttribute('aria-busy')})
})
setupLiveFields()
$('dlg').addEventListener('submit',e=>{e.preventDefault();submit(e.target).catch(showError)})
document.addEventListener('input',e=>{
 if($('dlg').open&&$('form')?.dataset.form==='oEntry'&&e.target.name==='body')refreshEntry()
 if($('optionsSkill')&&e.target.name==='goal')updateChoice()
 if(e.target.name?.startsWith('mm_'))refreshMeasure()
 if(e.target.id==='angle')paint($('dlg').querySelector('canvas'),Number(e.target.value)/100)
 if(e.target.id==='q'){
  if($('dlg').open)return findAll(e.target.value)
  q=e.target.value
  if(view===2){const clear=document.querySelector('[data-act="clearLib"]'),sel=document.querySelector('.selects');if(libFiltered()&&!clear&&sel){sel.insertAdjacentHTML('beforeend',b('清空筛选','clearLib','link','rotate-ccw'))}else if(!libFiltered()&&clear)clear.remove()}
  results()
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
  if(el.id==='byProject'){filterProject=el.value;draw();return}
  if(el.id==='byStyle'){filterStyle=el.value;draw();return}
  if(el.id==='reportDay'&&isDate(el.value)&&el.value<=d){reportDate=el.value;draw()}
 }catch(err){showError(err)}
})
document.addEventListener('keydown',e=>{
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&s&&!sheetShown()){e.preventDefault();searchBox();return}
 if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key==='/'&&s&&!sheetShown()&&!e.target.matches?.('input,textarea,select,[contenteditable=true]')){
  const inp=document.querySelector('#main :is(#q,#crewQuery,#dispatchQuery,#slQuery,#slLogSearch)')
  e.preventDefault();if(inp&&inp.offsetParent)inp.focus();else searchBox();return
 }
 if(sheetShown()&&$('hits')&&!e.isComposing){
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   const hits=[...$('hits').querySelectorAll('.searchHit')]
   if(hits.length){
    e.preventDefault()
    const cur=hits.findIndex(x=>x.getAttribute('aria-selected')==='true'),next=cur<0?0:(cur+(e.key==='ArrowDown'?1:hits.length-1))%hits.length
    hits.forEach((x,i)=>x.setAttribute('aria-selected',String(i===next)))
    hits[next].scrollIntoView({block:'nearest'})
   }
   return
  }
  if(e.key==='Enter'&&e.target.id==='q'){
   const hit=$('hits').querySelector('.searchHit[aria-selected=true],.searchHit')
   if(hit){e.preventDefault();hit.click()}
   return
  }
 }
 // Cmd/Ctrl+Enter submits the open form, the same as pressing its main button.
 if((e.metaKey||e.ctrlKey)&&e.key==='Enter'&&!e.isComposing&&sheetShown()){
  const form=$('form'),btn=form?.querySelector('.actions button[type=submit]')
  if(btn&&!btn.disabled){e.preventDefault();form.requestSubmit?form.requestSubmit(btn):btn.click()}
 }
})
// Images can be pasted (or dropped anywhere on the sheet) straight into the form's attachment field.
const takesImages=el=>{const a=(el.accept||'').toLowerCase();return !a||a.includes('image')||/\.(?:png|jpe?g|webp)\b/.test(a)}
function putFiles(input,files){
 const limit=input.multiple?Math.max(1,+input.dataset.maxFiles||9):1
 const stamp=new Date().toTimeString().slice(0,8).replaceAll(':','')
 const list=[...(input.multiple?[...input.files]:[]),...files].slice(-limit).map((f,i)=>!f.name||/^image\.\w+$/.test(f.name)?new File([f],'粘贴的图片-'+stamp+(i?'-'+i:'')+'.'+((f.type.split('/')[1]||'png').replace('jpeg','jpg')),{type:f.type}):f)
 try{
  const box=new DataTransfer();for(const f of list)box.items.add(f)
  input.files=box.files;input.dispatchEvent(new Event('change',{bubbles:true}))
  const name=input.closest('.wField')?.querySelector('.wCap label')?.textContent||'附件'
  notice('已放进「'+name+'」')
 }catch{notice('这个浏览器不支持直接粘贴，请点「选文件」。')}
}
function fileSlot(images){return [...$('dlg').querySelectorAll('input[type=file]')].find(el=>!el.disabled&&!el.closest('[hidden]')&&(!images||takesImages(el)))}
// The browser cuts what does not fit without a word; he would only find out when he misses it.
function cutPaste(e){
 const n=e.target,max=n?.maxLength,t=max>0?(e.clipboardData?.getData('text/plain')||'').replace(/\r\n?/g,'\n'):''
 const over=t?n.value.length-((n.selectionEnd||0)-(n.selectionStart||0))+t.length-max:0
 if(over>0)notice('这一格最多 '+max+' 字，最后 '+over+' 字没有放进来')
}
document.addEventListener('paste',e=>{
 cutPaste(e)
 if(!sheetShown())return
 const files=[...(e.clipboardData?.files||[])].filter(f=>/^image\//.test(f.type))
 if(!files.length)return
 if(e.clipboardData.types.includes('text/plain')&&e.target.matches?.('textarea,input:not([type=file])'))return
 const input=fileSlot(true)
 if(!input)return
 e.preventDefault();putFiles(input,files)
})
$('dlg').addEventListener('dragover',e=>{if(sheetShown()&&e.dataTransfer?.types?.includes('Files')&&fileSlot(false))e.preventDefault()})
$('dlg').addEventListener('drop',e=>{
 if(!sheetShown()||e.target.closest?.('.wUpload'))return
 const files=[...(e.dataTransfer?.files||[])],input=files.length&&fileSlot(files.every(f=>/^image\//.test(f.type)))
 if(!input)return
 e.preventDefault();putFiles(input,files)
})
// Tapping the dimmed area closes the sheet; unsaved input asks first.
let backdropDown=false
const outsideSheet=e=>{const g=$('dlg'),r=g.getBoundingClientRect();return e.target===g&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)}
$('dlg').addEventListener('pointerdown',e=>{backdropDown=outsideSheet(e)})
$('dlg').addEventListener('click',e=>{
 if(!backdropDown||!outsideSheet(e)||!sheetShown()||saving||submitting)return
 backdropDown=false
 if(formEdited())return noticeAction('还没保存，要关掉吗？','不保存，关掉',()=>dismissEditor(true))
 dismissEditor(true)
})
// iOS keeps the layout height when the keyboard opens; --kb lets the bottom sheet sit above it.
if(window.visualViewport){
 const kb=()=>document.documentElement.style.setProperty('--kb',kbHeight(innerHeight,visualViewport.height,visualViewport.offsetTop)+'px')
 visualViewport.addEventListener('resize',kb);visualViewport.addEventListener('scroll',kb)
}
// Leaving the page with a half-filled form: keep the draft and let the browser ask.
addEventListener('pagehide',()=>draftFlush())
addEventListener('beforeunload',e=>{if(sheetShown()&&formEdited()){draftFlush();e.preventDefault();e.returnValue=''}})
window.addEventListener('storage',e=>{if(!showcase&&!served&&s&&e.key===groupKey()){signal='其他窗口已更新，请重新载入。';if(!$('dlg').open)draw()}})
async function boot(){
 applyBrand();historyGuard()
 // JRN-1: a fresh install opens on the owner's own (empty) space so the first-run walk shows; the demo stays one tap away.
 if(!showcase)try{space=localStorage.getItem('owner.space')==='demo'?'demo':'private'}catch{space='private'}
 if(served){token=sessionStorage.getItem('studio.session')||'';localSeat=document.querySelector('meta[name=studio-seat]')?.content==='local';if(!localSeat&&!token)return login()}
 if(served){const asked=new URLSearchParams(location.search).get('space');if(asked==='demo'||asked==='private')space=asked}
 // Asked at once, so that the first dialog the boss opens already offers what the assistant can do.
 try{await loadSpace();if(served&&typeof Assistant!=='undefined')Assistant.refresh();if(typeof Onboarding!=='undefined')Onboarding.afterBoot();if(served){openAsked();sayRescued()}}catch(err){if(served&&!localSeat)login();else if(localSeat)$('main').innerHTML=blank(link==='session'?howIn()+'重新进入。':'暂时连不上工作台。看看装了工作台的那台电脑开着没有，再点重新连接。',link==='session'?'':b('重新连接','reload','plain','refresh-cw'));showError(err)}
}
boot()
