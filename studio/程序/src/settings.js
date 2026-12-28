// 设置页（#settings）。Sections are registered: Settings.register({id,title,order,render(state,ctx),onAct(act,el),load?(ctx),submit?(arg,form)}).
// Buttons inside a section use data-act="set:<id>:<action>[:arg]"; onAct receives "<action>[:arg]" and the button.
// The page shows one group of sections at a time (groups below); a section nobody placed lands in 其他, so nothing
// that registers itself can disappear. Only the group on screen loads its data.
// This file sits before the other screens in build.mjs, so a top-level Settings.register(...) anywhere works.
const Settings=(()=>{
 const list=new Map(),loaded=new Set()
 const groups=[
  {id:'look',title:'公司与外观',icon:'briefcase-business',note:'公司名、标志、颜色和公司档案',sections:['brand','company']},
  {id:'helper',title:'助手',icon:'message-circle',note:'开通、停用、今天用了多少',sections:['assistant']},
  {id:'memory',title:'助手记住了什么',icon:'notebook-pen',note:'你定的规矩，和它自己记下的',sections:['notes']},
  {id:'timed',title:'定时任务',icon:'clock-3',note:'每天早上的简报、每周小结',sections:['routines']},
  {id:'apps',title:'助手装的程序',icon:'panels-top-left',note:'在这台电脑上装好的程序，打开、停下、看记录',sections:['apps']},
  {id:'devices',title:'我的设备',icon:'monitor',note:'云服务器、门店电脑、NAS，看状况、让助手去办事',sections:['devices']},
  {id:'trade',title:'行业包',icon:'box',note:'按你的行业配好的台账和做法',sections:['packs']},
  {id:'files',title:'信息源',icon:'folder-open',note:'资料文件夹、日历、聊天记录',sections:['sources','watch','import']},
  {id:'mine',title:'接入我自己的 AI',icon:'link-2',note:'用自己的 AI 工具查和记',sections:['connect']},
  {id:'safe',title:'数据与备份',icon:'hard-drive',note:'备份、恢复、导出',sections:['data']},
  {id:'mobile',title:'手机访问',icon:'smartphone',note:'在同一个 Wi-Fi 下用手机打开',sections:['phone']},
  {id:'more',title:'其他',icon:'settings-2',note:'操作记录、上手引导、版本和诊断',sections:['log','start','advanced'],index:true}
 ]
 // Shown names, where the registered title is too technical or repeats the group's name.
 const names={watch:'聊天记录文件夹',import:'导入聊天记录与资料'}
 const notes={log:'谁在什么时候做了什么',start:'再看一遍怎么用',advanced:'版本、数据位置、诊断包'}
 let live=false,activeId='',picked=false
 const ctx=()=>({space,served,showcase,localSeat,offline:!served&&!showcase,state:s,day:d})
 const known=()=>groups.flatMap(g=>g.sections)
 // A section may leave the page by itself, when this server has nothing behind it.
 const membersOf=g=>[...g.sections.filter(id=>list.has(id)&&!list.get(id).hidden?.()),...(g.index?[...list.values()].filter(x=>!known().includes(x.id)).sort((a,b)=>a.order-b.order).map(x=>x.id):[])]
 const shownGroups=()=>groups.filter(g=>membersOf(g).length)
 const groupOf=id=>shownGroups().find(g=>g.id===id)||shownGroups().find(g=>membersOf(g).includes(id))
 // What is on screen: a group with all its sections, or one section of 其他.
 function current(){
  const g=groupOf(activeId)||shownGroups()[0]
  if(!g)return {group:null,ids:[]}
  if(g.index)return {group:g,one:list.has(activeId)?activeId:'',ids:list.has(activeId)?[activeId]:[]}
  return {group:g,ids:membersOf(g)}
 }
 const titleOf=id=>names[id]||list.get(id)?.title||id
 function register(sec){
  ensure(sec&&/^[a-z][a-z0-9-]{0,30}$/.test(sec.id||'')&&typeof sec.render==='function','设置分区的格式不对')
  list.set(sec.id,{order:100,title:sec.id,...sec})
  loaded.delete(sec.id)
  if(live&&view===11&&s){if(current().ids.includes(sec.id))load(sec.id);draw()}
 }
 const sections=()=>[...list.values()].sort((a,b)=>a.order-b.order)
 function load(id){
  const sec=list.get(id)
  if(!sec?.load||loaded.has(id))return
  loaded.add(id)
  Promise.resolve().then(()=>sec.load(ctx())).catch(e=>{setData[id]={...setData[id],error:errorText(e)}}).finally(()=>refresh(id))
 }
 const loadShown=()=>{for(const id of current().ids)load(id)}
 function refresh(id){
  if(!live||view!==11||!s)return
  if(id)loaded.add(id)
  draw()
 }
 function enter(){
  live=true;loaded.clear()
  const asked=history.state?.set||new URLSearchParams(location.search).get('panel')||''
  // Coming back later starts at the list again on a phone; a reload or an address with a group opens that group.
  const was=picked
  picked=!!(asked&&groupOf(asked));if(picked)activeId=asked
  loadShown()
  // Whether these belong on the page at all is only known once they have asked.
  for(const x of list.values())if(x.early)load(x.id)
  if(was!==picked)draw()
 }
 function reload(id){loaded.delete(id);if(!live||view!==11||current().ids.includes(id))load(id)}
 function body(sec){
  try{return sec.render(s,ctx())||''}catch(e){console.error(e);return hint('这一部分暂时打不开：'+errorText(e))}
 }
 const sectionHTML=(id,alone)=>{
  const sec=list.get(id),title=alone&&alone!==id?alone:titleOf(id)
  return '<section class="setSection'+(sec.danger?' danger':'')+'" id="set-'+h(id)+'" data-key="sec-'+h(id)+'" aria-labelledby="set-'+h(id)+'-h"><h2 id="set-'+h(id)+'-h">'+h(title)+'</h2>'+body(sec)+'</section>'
 }
 function page(){
  const all=shownGroups(),{group:g,one,ids}=current()
  const nav=x=>'<button type="button" data-act="setGo:'+x.id+'" data-key="nav-'+x.id+'"'+(x.id===g?.id?' aria-current="true"':'')+'>'+ic(x.icon)+'<span>'+h(x.title)+'<small>'+h(x.note)+'</small></span>'+ic('chevron-right')+'</button>'
  const inner=g?.index&&!one?
   '<section class="setSection" data-key="sec-more"><h2>'+h(g.title)+'</h2><div class="setIndex">'+membersOf(g).map(id=>'<button type="button" data-act="setGo:'+h(id)+'" data-key="idx-'+h(id)+'"><span>'+h(titleOf(id))+(notes[id]?'<small>'+h(notes[id])+'</small>':'')+'</span>'+ic('chevron-right')+'</button>').join('')+'</div></section>':
   (one?'<div class="setUp">'+b(g.title,'setGo:'+g.id,'link','arrow-left')+'</div>':'')+ids.map(id=>sectionHTML(id,ids.length===1&&!one?g.title:'')).join('')
  return '<div class="setPage"'+(picked?' data-picked="yes"':'')+'>'+head('设置','',space==='demo'?'现在看的是示例数据。公司名和外观对两边都生效。':'')+
  '<div class="settings"><nav class="setNav" aria-label="设置分区">'+all.map(nav).join('')+'</nav><div class="setBody"><div class="setBack">'+b('全部设置','setAll','link','arrow-left')+'</div>'+inner+'</div></div></div>'
 }
 // On a phone the list of groups and one group are two screens, so Back has to know which one is open. On a wide
 // screen both are there at once and Back leaves the page.
 const narrow=()=>typeof matchMedia==='function'&&matchMedia('(max-width:720px)').matches
 function go(id,push){
  activeId=id;picked=true
  const st={...(history.state&&typeof history.state==='object'?history.state:{}),sw:'page',set:id}
  try{if(push&&narrow()&&!history.state?.set)history.pushState(st,'',location.href);else history.replaceState(st,'',location.href)}catch{}
  // What the assistant does by itself changes while the page is open, so these are read again on every visit.
  for(const x of ['assistant','notes','routines','apps'])loaded.delete(x)
  loadShown();draw();window.scrollTo(0,0)
 }
 function all(){
  picked=false
  try{const {set,...rest}=history.state||{};history.replaceState(rest,'',location.href)}catch{}
  draw();window.scrollTo(0,0)
 }
 async function act(raw,el){
  const [kind,id,...rest]=raw.split(':')
  if(kind==='setGo'){ensure(groupOf(id),'这一项已经不在了');return go(id,!picked)}
  if(kind==='setAll')return all()
  const sec=list.get(id)
  ensure(sec?.onAct,'这一项正在准备')
  return sec.onAct(rest.join(':'),el)
 }
 // A form opened by a section: data-form="coSet:<id>:<arg>", handed over by CompanyUI.submit.
 async function submit(id,arg,form){
  const sec=list.get(id);ensure(sec?.submit,'请刷新后再试')
  return sec.submit(arg||'',form)
 }
 // Opens the settings page at one section or group (used by other parts, e.g. the way to 助手 from a page that needs it).
 function open(id){
  if(!groupOf(id))id='look'
  const here=view===11
  if(!here){activeId=id;picked=true;navigate('settings')}
  go(id,here)
  const place=()=>{if(view===11)document.getElementById('set-'+id)?.scrollIntoView({block:'start'})}
  if((current().ids||[]).indexOf(id)>0){requestAnimationFrame(place);setTimeout(place,500)}
 }
 if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('popstate',e=>{
  if(!live||typeof view==='undefined'||view!==11||!s||e.state?.sw==='sheet')return
  const id=e.state?.set||''
  if(id===activeId&&picked||!id&&!picked)return
  picked=!!id;if(id&&groupOf(id))activeId=id
  loadShown();draw()
 })
 return {register,refresh,reload,enter,page,act,submit,open,sections,groups:()=>shownGroups().map(g=>({id:g.id,title:g.title,sections:membersOf(g)})),get:id=>list.get(id)}
})()
const setData={}
function settingsPage(){return Settings.page()}
const setRow=(name,note,control='')=>'<div class="setRow"><div><b>'+h(name)+'</b>'+(note?'<small>'+h(note)+'</small>':'')+'</div><div class="setCtl">'+control+'</div></div>'
const setWhen=v=>{if(!v)return '还没有';const t=new Date(v);if(isNaN(t))return String(v);const p=n=>String(n).padStart(2,'0');return (t.getMonth()+1)+'月'+t.getDate()+'日 '+p(t.getHours())+':'+p(t.getMinutes())}
const setSize=n=>n>=1073741824?(n/1073741824).toFixed(1)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB'
const setNote=t=>'<p class="setInfo">'+h(t)+'</p>'
const setFailed=id=>setData[id]?.error?'<p class="setInfo warnText" role="alert">'+h(setData[id].error)+'</p>':''
const setDemo='这是演示页，没有连着你的电脑。'
async function setBusy(el,job){
 if(el){el.disabled=true;el.setAttribute('aria-busy','true')}
 try{return await job()}finally{if(el?.isConnected){el.disabled=false;el.removeAttribute('aria-busy')}}
}
function setFile(accept,id){return '<label class="softBtn setFile">'+ic('upload')+'<span>选择文件</span><input type="file" id="'+id+'" accept="'+accept+'" hidden></label>'}

// ---------- 公司名与外观 ----------
const accentPresets=['#9c5b3c','#3a6ea5','#2f6f5e','#6b4f8a','#7a5c2e','#b04a5a']
Settings.register({id:'brand',title:'名称与外观',order:10,
 render(){
  const name=brand.name,accent=brand.accent||getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#9c5b3c'
  return setRow('公司名','显示在页面左上角和导出的文件里。','<input id="setFirm" data-typed type="text" maxlength="40" autocomplete="organization" enterkeyhint="done" value="'+h(name)+'" placeholder="例如，青禾商贸" aria-label="公司名">')+
  setRow('标志','PNG、JPG、WebP 或 SVG，300 KB 以内。方形效果最好。','<span class="setLogo">'+firmMark()+'</span>'+setFile('.png,.jpg,.jpeg,.webp,.svg','setLogoFile')+(brand.logo?b('不用标志','set:brand:logoClear','link'):''))+
  setRow('主色','按钮和重点文字的颜色。太浅的颜色会让文字看不清，这种颜色不会被采用。','<span class="setSwatches">'+accentPresets.map(c=>'<button type="button" class="swatch" data-act="set:brand:pick:'+c.slice(1)+'" style="background:'+c+'" aria-label="用这个颜色 '+c+'" aria-pressed="'+(c===accent)+'"></button>').join('')+'<input id="setAccent" type="color" value="'+h(/^#[0-9a-f]{6}$/i.test(accent)?accent:'#9c5b3c')+'" aria-label="自选颜色"></span><p class="setInfo" id="setAccentNote" aria-live="polite"></p>')+
  '<div class="setActions">'+b('恢复默认','set:brand:reset','link')+b('保存','set:brand:save','mainBtn','check')+'</div>'
 },
 async onAct(act,el){
  const [k,arg]=act.split(':')
  if(k==='pick'){const input=$('setAccent');if(input){input.value='#'+arg;input.dispatchEvent(new Event('input',{bubbles:true}))}return}
  if(k==='logoClear'){await brandWrite({logo:''});draw();return notice('已去掉标志')}
  if(k==='reset'){await brandWrite({name:'',logo:'',accent:''});if($('setFirm'))$('setFirm').value='';draw();return notice('已恢复默认的名字和颜色')}
  if(k==='save'){
   const name=($('setFirm')?.value||'').trim().slice(0,40),accent=($('setAccent')?.value||'').toLowerCase()
   if(accent&&accent!==brand.accent&&!accentReadable(accent).ok){$('setAccentNote').textContent='这个颜色太浅，文字会看不清，换深一点的颜色。';return}
   await brandWrite({name,accent:accent||brand.accent});draw();markCopiedLike(el,brandShared()?'已保存，电脑和手机都会用':'已保存')
  }
 }
})
function markCopiedLike(el,text){if(el?.isConnected){el.dataset.copied=text;setTimeout(()=>{delete el.dataset.copied},1500)}else notice(text)}
document.addEventListener('input',e=>{
 if(e.target.id!=='setAccent')return
 const v=e.target.value,note=$('setAccentNote')
 let ok=false;try{ok=accentReadable(v).ok}catch{}
 if(note)note.textContent=ok?'预览中，点「保存」后生效。':'这个颜色太浅，文字会看不清，换深一点的颜色。'
 if(ok)document.documentElement.style.setProperty('--accent',v)
 document.querySelectorAll('.setSwatches .swatch').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.act.endsWith(v.slice(1)))))
})
document.addEventListener('change',async e=>{
 const el=e.target
 try{
  if(el.id==='setLogoFile'&&el.files[0]){
   const f=el.files[0]
   ensure(/\.(?:png|jpe?g|webp|svg)$/i.test(f.name)&&f.size<=300*1024,'标志请用 300 KB 以内的 PNG、JPG、WebP 或 SVG')
   const url=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>fail(Error('读不出这个文件，请换一张'));r.readAsDataURL(f)})
   const fixed=/\.svg$/i.test(f.name)?url.replace(/^data:[^;,]*/,'data:image/svg+xml'):url
   await brandWrite({logo:fixed});draw();notice('标志已换上')
  }
  if(el.id==='setBackupFile'&&el.files[0])await backupUpload(el.files[0],el)
  if(el.id==='setImportFile'&&el.files[0])await importAsk(el.files[0])
  if(el.id==='setPackFile'&&el.files[0])await packImport(el.files[0])
 }catch(err){showError(err)}finally{if(el.type==='file'&&el.id?.startsWith('set'))el.value=''}
})

// ---------- 助手的各项设置（/api/v1/brain/*） ----------
const brainPost=(path,body={},timeout=30000)=>api('brain/'+path,{method:'POST',body,timeout})
// The assistant lives in the installed program: a page opened as a file or the showcase has none.
const brainAway=c=>c.showcase||c.offline?setNote((c.showcase?setDemo:'')+'这一项要在装好的工作台里用。'):''
const setPill=(id,on,words)=>'<button type="button" class="queuePill" data-act="'+h(id)+'" aria-pressed="'+!!on+'">'+h(words)+'</button>'
async function assistantStatus(){const v=await api('brain/status');setData.assistant={...setData.assistant,status:v,error:''};return v}
// Said on the pages that only make sense once the assistant is on.
const brainOff=()=>{const v=setData.assistant?.status;return v&&v.state!=='ready'?'<p class="setInfo">'+h(v.state==='consent'?'助手还差最后一步：在「助手」里点一下同意。':v.state==='expired'?'助手的激活码过期了，换一个新的才会继续。':'助手还没有开通，开通后这里才会动起来。')+b('去开通','setGo:helper','link','arrow-right')+'</p>':''}
const deskSizes=[['标准','标准'],['大号','大号'],['特大','特大']]
// The page follows the way of speaking at once, without a reload.
function applyDesk(v){
 if(v?.terms)globalThis.deskPrefs={...(globalThis.deskPrefs||{}),...v.terms}
 if(!v?.prefs)return
 globalThis.ownerAddress=v.prefs.address||''
 const size=v.prefs.size==='特大'?20:v.prefs.size==='大号'?18:16
 document.documentElement.style.fontSize=size===16?'':size+'px'
 document.documentElement.dataset.daySize=String(size)
}
Settings.register({id:'assistant',title:'助手',order:18,
 async load(c){if(c.served)await assistantStatus()},
 render(st,c){
  if(brainAway(c))return brainAway(c)
  const box=setData.assistant,v=box?.status
  if(!v)return setFailed('assistant')||setNote('正在读取…')
  const code='<input id="setBrainCode" data-typed type="password" autocomplete="off" spellcheck="false" maxlength="4000" placeholder="贴在这里" aria-label="激活码">'+b('激活','set:assistant:activate','mainBtn')
  const admin=c.localSeat,only=setNote('开通和停用要在装了工作台的那台电脑上操作。')
  if(v.state==='unset'||v.state==='expired')return setFailed('assistant')+
   setRow(v.state==='expired'?'激活码过期了':'还没有开通',v.problem&&v.state==='unset'?v.problem:v.state==='expired'?'找给你开通的人续期。续好以后过一分钟刷新这一页，就能接着用；他给了新的激活码，就贴在这里。没有助手，工作台的其他功能照常可用。':'向给你安装工作台的人要一个激活码，贴进来就能用。没有助手，工作台的其他功能照常可用。',admin?code:'')+(admin?'':only)
  const u=v.usage||{},used=Math.max(0,(u.input||0)-(u.cached||0)+(u.output||0)),share=u.limit?Math.min(100,Math.round(used/u.limit*100)):0
  const where=v.local?'助手就在这台电脑上运行，内容不会发到外面。':'你说的话、发的文件，要它整理的聊天记录和要它看的交回，还有办这些事用得着的公司记录，会发到 '+v.host+' 处理。'
  if(v.state==='consent')return setFailed('assistant')+setRow('还差一步',where+'同意后，每个工作日早上 8:30 还会自动写一份简报，不想要可以在「定时任务」里停掉。',admin?b('同意，开始用','set:assistant:consent','mainBtn','check'):'')+(admin?setRow('换一个激活码','',b('移除现在的激活码','set:assistant:deactivate','link')):only)
  return setFailed('assistant')+
   '<div class="setRow"><div><b>'+h(v.label||'助手')+' <span class="tag ok">可以用了</span></b><small>'+h(where+(v.until?' 有效期到 '+ymdOf(v.until)+'。':''))+'</small></div><div class="setCtl">'+b('测试一下','set:assistant:test','plain')+'</div></div>'+
   (box.test?'<p class="setInfo'+(box.test.ok?'':' warnText')+'" role="status">'+h(box.test.ok?'连得上，用时 '+(Math.max(1,Math.round((box.test.ms||0)/100))/10)+' 秒。':box.test.error||'这次没有连上，过一会儿再试。')+'</p>':'')+
   '<div class="setRow"><div><b>今天用了多少</b><small>'+h(u.calls?(u.limit?'今天的额度用了 '+(share||'不到 1')+'%，夜里零点重新算。':'今天请教了模型 '+u.calls+' 次。'):'今天还没有用过。')+'</small></div>'+(u.limit&&u.calls?'<div class="setCtl"><span class="setMeter" role="img" aria-label="已用 '+share+'%"><i style="width:'+share+'%"></i></span></div>':'')+'</div>'+
   (admin?prefsHTML(v.prefs||{})+(v.local?'':setRow('停用助手','停用后不再发出任何内容，定时任务也停下。对话和记录都留着，随时可以再打开。',b('停用','set:assistant:stop','plain')))+
   setRow('换一个激活码','',b('移除现在的激活码','set:assistant:deactivate','link')):only)
 },
 async onAct(act,el){
  const [k,arg]=act.split(':'),put=v=>{setData.assistant={status:v,error:''};draw()}
  if(k==='activate'){
   const code=($('setBrainCode')?.value||'').trim()
   ensure(code,'把激活码贴进来')
   return setBusy(el,async()=>{const v=await brainPost('activate',{code});put(v);aiAgain();notice(v.state==='ready'?'激活码填好了，可以问助手一句试试':v.state==='consent'?'激活码填好了，还差最后一步':v.problem||'这个激活码已经过期了，要一个新的')})
  }
  if(k==='consent')return setBusy(el,async()=>{put(await brainPost('consent',{on:true}));aiAgain();notice('助手可以用了')})
  if(k==='stop'){if(!await askSure('停用助手？\n不再发出任何内容，定时任务也会停下。对话和记录都留着。',{ok:'停用',cancel:'先不停'}))return;put(await brainPost('consent',{on:false}));aiAgain();return notice('助手已停用')}
  if(k==='deactivate'){if(!await askSure('移除激活码？\n移除后助手就不能用了，要重新贴一个激活码才行。',{ok:'移除',cancel:'先留着'}))return;put(await brainPost('deactivate'));aiAgain();return notice('激活码已移除')}
  if(k==='test')return setBusy(el,async()=>{const r=await brainPost('test',{},60000);setData.assistant={...setData.assistant,test:r};draw()})
  if(k==='pref'){
   const [name,value]=[arg,act.split(':')[2]]
   if(name==='trust'&&value==='all'&&!await askSure('以后都直接办？\n在这台电脑和你的其他设备上执行命令、让做出来的程序用工作台的内容，都不再先问你。删了找不回来的、要你填密码的，还是会先问。随时能改回来。',{ok:'都直接办',cancel:'先不改'}))return
   const body=name?{[name]:value}:{address:($('setAddress')?.value||'').trim(),staff:($('setStaff')?.value||'').trim()}
   return setBusy(el,async()=>{const v=await brainPost('prefs',body);applyDesk(v);put(v);if(name==='trust')aiAgain();notice('已保存')})
  }
 }
})
// The buttons that use the assistant for one step (Assistant) ask again whether it is there.
const aiAgain=()=>{if(typeof Assistant!=='undefined')Assistant.refresh?.()}
const ymdOf=ms=>{const t=new Date(ms);return t.getFullYear()+' 年 '+(t.getMonth()+1)+' 月 '+t.getDate()+' 日'}
const trusts=[['ask','每次问我','要你点头的事，都先出确认单，你点了才办。'],['usual','常规的直接办','工作台里的记录（能撤回）、关在自己文件夹里的活，直接办。碰到这台电脑别的地方和你的其他设备，还是先问你。'],['all','都直接办','不再一步步问。删了找不回来的、要你填密码的，还是会问。定时任务没有人看着，最多只办常规的。']]
function prefsHTML(p){
 const now=trusts.find(x=>x[0]===p.trust)||trusts[0]
 return '<h3 class="setSub">办事之前</h3>'+
 setRow('要不要先问你',now[2],'<span class="queuePills">'+trusts.map(([v,n])=>setPill('set:assistant:pref:trust:'+v,v===now[0],n)).join('')+'</span>')+
 '<h3 class="setSub">说话的方式</h3>'+
 setRow('怎么称呼','它怎么叫你，又怎么叫你的团队。例如「陈姐」和「店员」。','<input id="setAddress" data-typed type="text" maxlength="14" value="'+h(p.address||'')+'" placeholder="你的称呼" aria-label="你的称呼"><input id="setStaff" data-typed type="text" maxlength="14" value="'+h(p.staff||'')+'" placeholder="员工" aria-label="团队的称呼">'+b('保存','set:assistant:pref','plain'))+
 setRow('回答','','<span class="queuePills">'+['简洁','详细'].map(x=>setPill('set:assistant:pref:style:'+x,(p.style||'简洁')===x,x)).join('')+'</span>')+
 setRow('字的大小','整个工作台都会变。','<span class="queuePills">'+deskSizes.map(([x,n])=>setPill('set:assistant:pref:size:'+x,(p.size||'标准')===x,n)).join('')+'</span>')
}

// ---------- 助手记住了什么 ----------
Settings.register({id:'notes',title:'助手记住了什么',order:21,
 async load(c){if(c.served)setData.notes={...setData.notes,items:(await api('brain/notes')).items||[],error:''}},
 render(st,c){
  const rules=typeof MemoryUI!=='undefined'?MemoryUI.section():'',v=setData.notes
  const own=brainAway(c)?'':'<div class="setPart"><div><h3>它自己记下的</h3><small>聊天时从你的话里记的，用来少问你一遍。记错了就改掉或删掉；一直有用的，可以升为你定的规矩。</small></div></div>'+
   (!v?.items?setFailed('notes')||setNote('正在读取…'):setFailed('notes')+(v.items.length?'<ul class="setList setNotes">'+(v.all?v.items:v.items.slice(0,30)).map(n=>'<li data-key="nt-'+h(n.id)+'"><span><b>'+h(n.text)+'</b><small>'+h([n.quote?'你说过「'+n.quote+'」':'',n.about,setWhen(n.updated||n.at),n.uses?'用过 '+n.uses+' 次':''].filter(Boolean).join(' · '))+'</small></span><span class="setCtl">'+b('升为规矩','set:notes:promote:'+n.id,'link')+b('改','set:notes:edit:'+n.id,'link')+b('删除','set:notes:remove:'+n.id,'link')+'</span></li>').join('')+'</ul>'+(v.items.length>30&&!v.all?b('看全部 '+v.items.length+' 条','set:notes:all','link','chevron-down'):''):setNote('还没有。用一段时间，它会把你说过的习惯和要求记在这里。')))
  return rules+own
 },
 async onAct(act,el){
  const [k,id]=act.split(':'),v=setData.notes,n=v?.items?.find(x=>x.id===id)
  if(k==='all'){v.all=true;return draw()}
  ensure(n,'这一条已经不在了')
  if(k==='edit')return openBox('改一下',area('记住的内容','text',n.text,300)+field('和谁、和哪件事有关（选填）','about',n.about||'','text',40,false),'coSet:notes:'+id,'保存')
  const put=r=>{setData.notes={...v,items:r.items||[]}}
  if(k==='promote')return setBusy(el,async()=>{put(await brainPost('notes',{op:'promote',id}));if(typeof syncWork==='function')await syncWork('quiet');draw();notice('已升为规矩，以后都会照着做')})
  if(k==='remove')return setBusy(el,async()=>{put(await brainPost('notes',{op:'remove',id}));draw();noticeAction('已删除','撤回',async()=>{put(await brainPost('notes',{op:'add',text:n.text,about:n.about||''}));draw()})})
 },
 async submit(id,form){
  const r=await brainPost('notes',{op:'edit',id,text:form.elements.text.value,about:form.elements.about.value})
  setData.notes={...setData.notes,items:r.items||[]};closeDialog();draw();notice('已改好')
 }
})

// ---------- 定时任务 ----------
const whenKinds=[['daily','每天'],['weekdays','每个工作日'],['week','每周的某几天'],['month','每月的某几天'],['once','只做一次'],['every','隔一阵做一次']]
// A rhythm the form cannot draw (only within some hours, until some day) stays as it is unless he picks another one.
const whenKind=w=>w?.once?'once':w?.until||w?.from||w?.every&&w.days?'keep':w?.every?'every':Array.isArray(w?.month)?'month':Array.isArray(w?.days)?'week':w?.days==='weekdays'?'weekdays':'daily'
let routineTimer=0
Settings.register({id:'routines',title:'定时任务',order:22,
 async load(c){
  if(!c.served)return
  const [r]=await Promise.all([api('brain/routines'),assistantStatus().catch(()=>null)])
  setData.routines={...setData.routines,items:r.items||[],error:''}
  this.watch()
 },
 // While one is being done the list is read again, until it is over or the page is left.
 watch(){
  clearTimeout(routineTimer)
  if(!setData.routines?.items?.some(x=>x.running))return
  routineTimer=setTimeout(async()=>{
   if(view!==11||!document.getElementById('set-routines'))return
   try{setData.routines.items=(await api('brain/routines')).items||[];Settings.refresh('routines')}catch{}
   this.watch()
  },4000)
 },
 render(st,c){
  if(brainAway(c))return brainAway(c)
  const v=setData.routines
  if(!v?.items)return setFailed('routines')||setNote('正在读取…')
  const add=c.localSeat?'<div class="setActions">'+b('加一个','set:routines:edit','mainBtn','plus')+'</div>':''
  return '<p>到点了助手会自己去做，结果放在对话里，没有事就不出声。这台电脑要开着；每天、每周这种错过了，当天六个小时以内打开还会补做，只做一次的什么时候打开都会补上。想让它盯着一个网页、一本台账或一个资料文件夹，在对话里跟它说一声就行。</p>'+brainOff()+setFailed('routines')+
  (v.items.length?'<ul class="setList">'+v.items.map(x=>'<li data-key="rt-'+h(x.id)+'"'+(x.paused?' class="off"':'')+'><span><b>'+h(x.name)+'</b><small>'+h(x.text||'')+(x.over?' · '+h(x.over):x.paused?' · 已停下':x.next?' · 下次 '+h(setWhen(x.next)):'')+(x.checked&&!x.over?' · 上次看过 '+h(setWhen(x.checked)):'')+'</small>'+(x.state?'<small>'+h('记着：'+x.state.slice(0,120))+'</small>':'')+
   (x.running?'<small class="setLive" role="status">正在做…</small>':x.error?'<small class="warnText">'+h((x.last?setWhen(x.last.at)+' ':'')+x.error)+'</small>':x.last?'<small>'+h('上次 '+setWhen(x.last.at)+(x.last.ok?' 做完了':' 没有做完'))+'</small>':'')+'</span>'+
   (c.localSeat?'<span class="setCtl">'+(x.running?'':b('现在做一次','set:routines:run:'+x.id,'link'))+b('改','set:routines:edit:'+x.id,'link')+setPill('set:routines:pause:'+x.id,!x.paused,x.paused?'停着':'开着')+'</span>':'')+'</li>').join('')+'</ul>':setNote('还没有定时任务。可以让它每天早上写简报，每周五做小结。'))+add
 },
 async onAct(act,el){
  const [k,id]=act.split(':'),v=setData.routines||{items:[]},x=v.items?.find(y=>y.id===id)
  const put=r=>{setData.routines={...v,items:r.items||[],error:''};this.watch();draw()}
  if(k==='edit')return routineForm(x)
  ensure(x,'这个定时任务已经不在了')
  if(k==='run')return setBusy(el,async()=>{put(await brainPost('routines',{op:'run',id}));notice('开始做了，做完会放在对话里')})
  if(k==='pause')return setBusy(el,async()=>{put(await brainPost('routines',{op:'pause',id,on:!x.paused}));notice(x.paused?'「'+x.name+'」会按时做':'「'+x.name+'」已停下')})
  if(k==='remove'){if(!await askSure('删除「'+x.name+'」？\n只想停一阵的话，点「开着」就能停下。',{ok:'删除',danger:true}))return;const r=await brainPost('routines',{op:'remove',id});closeDialog();put(r);return notice('已删除')}
 },
 async submit(id,form){
  const f=form.elements,kind=f.kind.value,at=f.at.value,fail=(t,n)=>{const e=Error(t);e.field=n;throw e}
  if(!f.name.value.trim())fail('起个名字','name')
  if(!f.prompt.value.trim())fail('写下要它做什么','prompt')
  if(!/^\d\d:\d\d$/.test(at))fail('选一个时间','at')
  const days=[...form.querySelectorAll('[data-set-day][aria-pressed=true]')].map(x=>+x.dataset.setDay),dom=[...new Set(f.dom.value.normalize('NFKC').split(/[^\d]+/).filter(Boolean).map(Number))].sort((a,b)=>a-b)
  if(kind==='week'&&!days.length)throw Error('选一下是周几')
  if(kind==='month'&&!(dom.length&&dom.every(n=>n>=1&&n<=31)))fail('写 1 到 31 之间的日子，几天就用顿号隔开','dom')
  const n=Number(f.every.value),unit=f.unit.value
  if(kind==='every'&&!(Number.isInteger(n)&&n>=1&&n<=999))fail('写隔多久，要整数','every')
  if(kind==='once'&&!/^\d{4}-\d\d-\d\d$/.test(f.on.value))fail('选一下是哪一天','on')
  const when=kind==='keep'?undefined:kind==='once'?{once:f.on.value+' '+at}:kind==='every'?{every:n,unit,...(unit==='day'?{at}:{})}:kind==='month'?{at,month:dom}:{at,days:kind==='week'?days:kind}
  const r=await brainPost('routines',{op:'save',...(id?{id}:{}),name:f.name.value.trim(),prompt:f.prompt.value.trim(),...(when?{when}:{}),stop:f.stop.value.trim(),agent:f.agent?.value||''})
  setData.routines={...setData.routines,items:r.items||[]};closeDialog();draw();notice(id?'已改好':'加好了，到点会自己做')
 }
})
const atHidden=(kind,unit)=>kind==='keep'||kind==='every'&&(unit||'hour')!=='day'
function routineForm(x){
 const w=x?.when||{at:'09:00',days:'daily'},kind=whenKind(w),agents=(s.company?.agents||[]).filter(a=>!a.paused)
 openBox(x?'改定时任务':'加一个定时任务',field('名称','name',x?.name||'','text',40)+
  area('让它做什么','prompt',x?.prompt||'',4000)+
  duo(select('什么时候','kind',[...(kind==='keep'?[['keep','照旧：'+(x.text||'').slice(0,60)]]:[]),...whenKinds],kind),'<label id="setAt"'+(atHidden(kind,w.unit)?' hidden':'')+'>几点<input type="time" name="at" value="'+h(w.at||w.once?.slice(11)||'09:00')+'" required></label>')+
  '<div class="quickDates" id="setDays" role="group" aria-label="周几"'+(kind==='week'?'':' hidden')+'>'+[...'一二三四五六日'].map((c,i)=>'<button type="button" data-set-day="'+(i+1)+'" aria-pressed="'+(Array.isArray(w.days)?w.days.includes(i+1):i===0)+'">周'+c+'</button>').join('')+'</div>'+
  '<div id="setDom"'+(kind==='month'?'':' hidden')+'><label>几号<input type="text" name="dom" maxlength="100" value="'+h((w.month||[1]).join('、'))+'"></label>'+hint('可以写几天，例如 1、15。没有 31 号的月份，会在最后一天做。')+'</div>'+
  '<div id="setOnce"'+(kind==='once'?'':' hidden')+'><label>哪一天<input type="date" name="on" value="'+h(w.once?.slice(0,10)||'')+'"></label></div>'+
  '<div id="setEvery"'+(kind==='every'?'':' hidden')+'>'+duo('<label>每隔<input type="text" inputmode="numeric" name="every" maxlength="3" value="'+h(w.every||2)+'"></label>',select('单位','unit',[['minute','分钟'],['hour','小时'],['day','天']],w.unit||'hour'))+'</div>'+
  '<label>什么情况下就不用再做了（可以不写）<input type="text" name="stop" maxlength="300" value="'+h(x?.stop||'')+'" placeholder="例如，尾款收到"></label>'+
  (agents.length?select('让谁做','agent',[['','助手'],...agents.map(a=>[a.id,a.name])],x?.agent||''):'')+
  (x?'<div class="tools coMoreActs">'+b('删除这个任务','set:routines:remove:'+x.id,'link','trash-2')+'</div>':''),
  'coSet:routines:'+(x?.id||''),'保存')
 const text=$('form').elements.prompt;if(!x)text.placeholder='例如，看一下明天到期的收款和合同，列成一张表，写清楚该找谁。'
}
if(typeof document!=='undefined'&&document.addEventListener){
 document.addEventListener('click',e=>{const n=e.target?.closest?.('[data-set-day]');if(n)n.setAttribute('aria-pressed',String(n.getAttribute('aria-pressed')!=='true'))})
 document.addEventListener('change',e=>{
  const f=e.target?.form
  if(!['kind','unit'].includes(e.target?.name)||!f?.dataset?.form?.startsWith('coSet:routines'))return
  const kind=f.elements.kind.value;$('setDays').hidden=kind!=='week';$('setDom').hidden=kind!=='month';$('setOnce').hidden=kind!=='once';$('setEvery').hidden=kind!=='every';$('setAt').hidden=atHidden(kind,f.elements.unit.value)
 })
}

// ---------- 助手装的程序 ----------
// Projects the assistant has set up on this computer, each in a folder of its own, and the programs running from them.
const appAsks=['帮我把这个开源项目装起来：','帮我搭一个能收预约的网页，先在这台电脑上跑起来']
const appStates={running:['正在运行','ok'],stopped:['停着','outline'],failed:['自己停了','danger']}
// The usual name of the one program of a project says nothing to the boss.
const appName=n=>n==='web'?'网页':n
const appLink=url=>{try{const u=new URL(url);return /^https?:$/.test(u.protocol)?u:null}catch{return null}}
// The other name of the same computer, so the browser does not hand the workbench's cookie to the program (see ChatKit.apart).
const apartApp=u=>u&&typeof ChatKit!=='undefined'?ChatKit.apart(u):u
// Where an archived folder goes: next to the folder of the working ones.
const appShelf=dir=>{const m=/^(.*)([\\/])work[\\/][^\\/]+[\\/]?$/.exec(String(dir||''));return m?m[1]+m[2]+'Archived':'个人文件夹里的 StudioApps/Archived'}
// A paired phone gets the same page as the computer, and the server lets it look but not switch programs.
const appDesk=c=>c.localSeat&&/^(?:127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname),appMay=c=>!c.localSeat||appDesk(c)
let appTimer=0
// What a program wrote into the workbench, newest first, each taken back on its own.
const appWrites=(w,l)=>l?.length?'<ul class="setList appWrites">'+l.map(x=>'<li><span><b>'+h(x.text)+'</b><small>'+h(new Date(x.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))+'</small></span><span class="setCtl">'+(x.undone?'<span class="tag outline">撤回了</span>':b('撤回','set:apps:takeback:'+w.id+':'+encodeURIComponent(x.id),'link','','aria-label="'+h('撤回 '+x.text.slice(0,40))+'"'))+'</span></li>').join('')+'</ul>'+(l.length%100?'':b('再往前','set:apps:writes:'+w.id+':'+encodeURIComponent(l.at(-1).id),'link')):'<p>它还没有改过什么。</p>'
Settings.register({id:'apps',title:'助手装的程序',order:22.5,early:true,
 // An older server has no such route; then there is nothing to show.
 hidden:()=>!!setData.apps?.missing,
 async load(c){
  if(!c.served)return
  try{const v=await api('brain/workshops');setData.apps={...setData.apps,missing:false};this.put(v,true)}
  catch(e){if(e.status!==404)throw e;setData.apps={missing:true};return}
  this.watch()
 },
 // Also called by the chat when a program was started or stopped there.
 put(v,quiet=false){
  if(!Array.isArray(v?.items))return
  setData.apps={...setData.apps,items:v.items,facts:v.facts||setData.apps?.facts,error:''}
  if(!quiet)Settings.refresh('apps')
 },
 // A program can stop by itself, so the list is read again while it is on screen.
 watch(){
  clearTimeout(appTimer)
  appTimer=setTimeout(async()=>{
   if(view!==11||!document.getElementById('set-apps'))return
   if(!document.hidden&&!setData.apps?.busy)try{
    const was=JSON.stringify(setData.apps.items),v=await api('brain/workshops')
    if(!setData.apps.busy&&JSON.stringify(v.items)!==was){this.put(v);if(typeof BossChat!=='undefined')BossChat.apps?.(v)}
   }catch{}
   this.watch()
  },6000)
 },
 render(st,c){
  if(brainAway(c))return brainAway(c)
  const v=setData.apps
  if(!v?.items)return setFailed('apps')||setNote('正在读取…')
  // Put away, but what it wrote can still be taken back.
  const gone=appDesk(c)&&v.gone?.length?'<div class="appDoor"><div><b>收起来的程序，写过的还能撤回</b></div><span class="setCtl">'+v.gone.map(w=>b(w.name+'改过什么','set:apps:writes:'+w.id,'link')).join('')+'</span></div>':''
  if(!v.items.length)return setFailed('apps')+'<p>还没有。把项目的网址发给助手，或者说要办成什么，它就在这台电脑上装好、跑起来。</p>'+brainOff()+'<div class="setAsks">'+appAsks.map((x,i)=>b(x,'set:apps:ask:'+i,'plain')).join('')+'</div>'+gone
  const run=(w,x)=>{
   const key=w.id+':'+encodeURIComponent(x.name),on=x.state==='running',[words,tone]=appStates[x.state]||appStates.stopped,to=on&&apartApp(appLink(x.url)),away=to&&!appDesk(c)&&/^(?:localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(to.hostname),busy=v.busy===key
   const act=(label,op,cls='link',more='')=>b(label,'set:apps:'+op+':'+key,cls,'','aria-label="'+h(label+' '+appName(x.name))+'"'+(busy?' disabled':'')+more)
   return '<li data-key="run-'+h(key)+'"><span><b>'+h(appName(x.name))+' <span class="tag '+tone+'">'+words+'</span></b>'+(to?'<small>'+h(to.href)+'</small>':'')+(on&&x.lan?'<small>同一个网络里的手机和电脑也打得开：'+h(x.lan)+'</small>':'')+(away?'<small>要在装了工作台的那台电脑上打开。</small>':'')+'</span><span class="setCtl">'+
    (to&&!away?'<a class="link" href="'+h(to.href)+'" target="_blank" rel="noopener noreferrer" aria-label="'+h('打开 '+appName(x.name)+'，在新标签页')+'">打开</a>':'')+
    (!appMay(c)?'':(on?act(busy?'正在停下':'停下','stop'):act(busy?'正在启动':'启动','start'))+act('看记录','log')+
    act('和工作台一起启动','keep','queuePill',' aria-pressed="'+!!x.keep+'"'))+'</span></li>'
  }
  return '<p>每个项目放在自己的文件夹里。'+(v.facts?.isolated===false?'这台电脑没有办法把它们和别的文件隔开，来路不明的项目不要装。':'')+(appMay(c)?'点亮「和工作台一起启动」的，下次打开工作台时自己跑起来。':'启动、停下和看记录要在装了工作台的那台电脑上操作。')+'</p>'+brainOff()+setFailed('apps')+
  '<ul class="setList setApps">'+v.items.map(w=>'<li data-key="ws-'+h(w.id)+'"><div class="setPart"><div><h3>'+h(w.name)+'</h3>'+(w.goal?'<small>'+h(w.goal)+'</small>':'')+(w.missing?'<small class="warnText">文件夹已经不在这台电脑上了。</small>':'')+'</div>'+
   (appDesk(c)?'<span class="setCtl">'+(w.missing?'':b('打开文件夹','set:apps:reveal:'+w.id,'link','','aria-label="'+h('打开文件夹 '+w.name)+'"'))+b('收起来','set:apps:archive:'+w.id,'link','','aria-label="'+h('收起来 '+w.name)+'"')+'</span>':'')+'</div>'+
   ((w.services||[]).length&&!w.missing?'<ul class="setList">'+w.services.map(x=>run(w,x)).join('')+'</ul>':w.missing?'':'<p class="setInfo">没有要一直开着的程序。</p>')+
   (w.opens?.length||w.wrote?'<div class="appDoor"><div><b>'+(w.opens?.length?'它用着工作台里的':'它不再用工作台里的内容')+'</b>'+(w.opens||[]).map(o=>'<small>'+h(o.text)+'</small>').join('')+'</div>'+(appDesk(c)?'<span class="setCtl">'+(w.wrote?b('它改过什么','set:apps:writes:'+w.id,'link','','aria-label="'+h(w.name+' 改过什么')+'"'):'')+(w.opens?.length?b('收回','set:apps:shut:'+w.id,'link','','aria-label="'+h('不再让 '+w.name+' 用工作台里的内容')+'"'):'')+'</span>':'')+'</div>':'')+'</li>').join('')+'</ul>'+gone
 },
 async onAct(act,el){
  const [k,id,raw]=act.split(':'),v=setData.apps||{items:[]}
  if(k==='ask'){const text=appAsks[+id];if(text&&typeof BossChat!=='undefined')BossChat.open({text,fresh:true});return}
  const w=v.items?.find(x=>x.id===id)||v.gone?.find(x=>x.id===id);ensure(w,'这个项目已经不在了')
  const put=r=>{this.put(r);if(typeof BossChat!=='undefined')BossChat.apps?.(r)},send=(body,ms)=>brainPost('workshops',{id,...body},ms)
  if(k==='reveal')return setBusy(el,async()=>{await send({op:'reveal'});notice('文件夹打开了')})
  if(k==='archive'){
   if(!await askSure('把「'+w.name+'」收起来？\n正在运行的程序会停下，填过的密钥会从这台电脑上清掉。\n文件夹不会删，会挪到 '+appShelf(w.dir)+'，以后要用可以再找出来。',{ok:'收起来',cancel:'先留着'}))return
   return setBusy(el,async()=>{put(await send({op:'archive'},120000));notice('「'+w.name+'」收起来了，文件夹还在')})
  }
  if(k==='shut'){
   if(!await askSure('不再让「'+w.name+'」用工作台里的内容？\n马上生效。它写过的都还在，以后要用可以再同意。',{ok:'收回',cancel:'先留着'}))return
   return setBusy(el,async()=>{put(await send({op:'shut'}));notice('收回了，「'+w.name+'」看不到工作台里的内容了')})
  }
  if(k==='writes')return setBusy(el,async()=>{const before=decodeURIComponent(raw||''),r=await send({op:'writes',...(before?{before}:{})}),all=before?[...(appWrites.list||[]),...r.writes]:r.writes;appWrites.list=all;openSheet(appWrites(w,all),{title:'「'+w.name+'」改过什么',wide:true})})
  if(k==='takeback')return setBusy(el,async()=>{const r=await send({op:'takeback',write:decodeURIComponent(raw||'')});put(r);openSheet(appWrites(w,r.writes),{title:'「'+w.name+'」改过什么',wide:true});notice('撤回了')})
  const name=decodeURIComponent(raw||''),x=(w.services||[]).find(y=>y.name===name);ensure(x,'这个程序已经不在了')
  if(k==='log')return setBusy(el,async()=>{
   const r=await send({op:'log',name})
   openSheet('<pre class="setLog" tabindex="0" role="region" aria-label="运行记录">'+h(r.log||'还没有记录。')+'</pre>'+hint('看不懂没关系，把出错的那几行发给助手就行。'),{title:w.name+' · '+appName(name)+'的记录',wide:true})
   const n=document.querySelector('#dlg .setLog');if(n)n.scrollTop=n.scrollHeight
  })
  if(k==='keep')return setBusy(el,async()=>{put(await send({op:'keep',name,on:!x.keep}));notice(x.keep?'以后不会自己启动':'以后打开工作台，它会一起启动')})
  if(k==='start'||k==='stop'){
   ensure(!v.busy,'上一个还没弄完，等一下再点')
   // The words on the button carry the waiting: starting can take a minute and the page is drawn again meanwhile.
   setData.apps.busy=id+':'+raw;Settings.refresh('apps')
   try{const r=await send({op:k,name},120000);setData.apps.busy='';put(r);const now=r.items?.find(y=>y.id===id)?.services?.find(y=>y.name===name);notice(k==='stop'?'停下了':now&&now.state!=='running'?'没有启动起来，点「看记录」看看原因':'启动了')}
   finally{setData.apps.busy='';Settings.refresh('apps')}
  }
 }
})

// ---------- 我的设备 ----------
// Other machines of the boss, reached over SSH. The password is typed once, goes into one request and is not kept.
const devStates={ok:['正常','ok'],warn:['要留意','warn'],away:['连不上','danger'],new:['还没看过','outline']}
const devUp=n=>n>172800?'开机 '+Math.floor(n/86400)+' 天':n>7200?'开机 '+Math.floor(n/3600)+' 小时':n?'刚开机不久':''
const devRoom=i=>{const l=(i?.disks||[]).slice(0,3).map(x=>(x.at==='/'||/^\/System\/Volumes\/Data$/.test(x.at)?'磁盘':x.at)+'还空 '+x.free+' / '+x.total+' GB');if(i?.memory?.total)l.push(i.memory.free===null||i.memory.free===undefined?'内存 '+i.memory.total+' GB':'内存还空 '+i.memory.free+' / '+i.memory.total+' GB');const up=devUp(i?.up);if(up)l.push(up);const n=(i?.boxes||[]).filter(x=>x.up).length;if(n)l.push(n+' 个容器在跑');return l.join(' · ')}
Settings.register({id:'devices',title:'我的设备',order:22.7,early:true,
 hidden:()=>!!setData.devices?.missing,
 async load(c){
  if(!c.served)return
  try{const v=await api('brain/devices');setData.devices={...setData.devices,missing:false};this.put(v,true)}
  catch(e){if(e.status!==404)throw e;setData.devices={missing:true}}
 },
 put(v,quiet=false){if(!Array.isArray(v?.items))return;setData.devices={...setData.devices,items:v.items,error:''};if(!quiet)Settings.refresh('devices')},
 render(st,c){
  if(brainAway(c))return brainAway(c)
  const v=setData.devices
  if(!v?.items)return setFailed('devices')||setNote('正在读取…')
  const mine=appDesk(c),add=mine?'<div class="setActions">'+b('加一台','set:devices:add','mainBtn','plus')+(v.items.length>1?b('都看一眼','set:devices:checkAll','plain','refresh-cw'):'')+'</div>':''
  if(!v.items.length)return setFailed('devices')+'<p>把云服务器、门店电脑、NAS 加进来，工作台每半小时看它一眼，磁盘快满、连不上会告诉你。要在上面装东西、传文件，跟助手说一声就行，动手之前会先问你。</p>'+(add||'<p class="setInfo">要在装了工作台的那台电脑上加。</p>')
  return '<p>每半小时看一眼。助手要在上面动手会先问你，做过的每一步都记在「记录」里。</p>'+setFailed('devices')+'<ul class="setList setApps">'+v.items.map(m=>{
   const [words,tone]=devStates[m.state]||devStates.new,busy=v.busy===m.id,room=devRoom(m.info),act=(label,op,cls='link')=>b(label,'set:devices:'+op+':'+m.id,cls,'','aria-label="'+h(label+' '+m.name)+'"'+(busy?' disabled':''))
   return '<li data-key="mc-'+h(m.id)+'"><div class="setPart"><div><h3>'+h(m.name)+' <span class="tag '+tone+'">'+words+'</span></h3><small>'+h([m.note,m.user+'@'+m.host+(m.port===22?'':':'+m.port),m.info?.system].filter(Boolean).join(' · '))+'</small>'+
    (m.last&&m.state!=='ok'?'<small class="warnText">'+h(m.last)+'</small>':'')+(room&&m.state!=='away'?'<small>'+h(room)+'</small>':'')+(m.info?.unseen&&m.state!=='away'?'<small>'+h(m.info.unseen)+'</small>':'')+(m.checked?'<small>'+h(setWhen(m.checked)+' 看的')+'</small>':'')+
    (m.working?'<small class="setLive">你同意过助手在上面办：'+h(m.working+(m.until?'。到 '+setWhen(m.until)+' 为止':''))+'</small>':'')+'</div>'+
    '<span class="setCtl">'+(mine?(m.working?act('收回同意','revoke'):'')+act(busy?'正在看':'看一眼','check')+act('记录','log')+act('改','edit')+act('移除','remove'):act('记录','log'))+'</span></div></li>'}).join('')+'</ul>'+add
 },
 async onAct(act,el){
  const [k,id]=act.split(':'),v=setData.devices||{items:[]},send=(body,ms=60000)=>brainPost('devices',{id,...body},ms)
  if(k==='add')return openBox('加一台设备',field('起个名字','name','','text',30)+duo(field('地址','host','','text',253),field('登录账号','user','','text',64))+
   '<label>登录密码<input type="password" name="password" autocomplete="off" spellcheck="false" maxlength="1000"></label>'+hint('只用这一次，用来放一把钥匙过去，不保存。')+
   '<div id="devLine" hidden>'+hint('不能用密码登录的，在那台设备上执行这一行，再点一次「连上」：')+'<pre class="setLog" tabindex="0" role="region" aria-label="要在那台设备上执行的一行"></pre></div>'+
   '<details><summary>端口和用途（选填）</summary>'+duo(field('端口','port','22','text',5,false),field('做什么用的','note','','text',200,false))+'</details>'+
   hint('云服务器的账号一般是 root 或 ubuntu。Mac 要先在「设置 → 通用 → 共享」里打开「远程登录」，群晖在「控制面板 → 终端机」里打开 SSH。Windows 电脑现在还管不了。'),'coSet:devices:','连上')
  if(k==='checkAll')return setBusy(el,async()=>{this.put(await send({op:'checkAll'},120000));const bad=setData.devices.items.filter(m=>m.state!=='ok');notice(bad.length?bad.map(m=>m.name).join('、')+' 要看一下':'都正常')})
  const m=v.items?.find(x=>x.id===id);ensure(m,'这台设备已经不在名单里了')
  if(k==='edit')return openBox('改一下「'+m.name+'」',field('名字','name',m.name,'text',30)+field('做什么用的','note',m.note||'','text',200,false)+hint('地址或账号变了，移除以后重新加一次。'),'coSet:devices:'+id,'保存')
  if(k==='log')return setBusy(el,async()=>{
   const r=await send({op:'log'})
   openSheet((r.log||[]).length?'<ul class="setList">'+r.log.map(j=>'<li><span><b>'+h((j.ok||j.open?'':'没成：')+j.what)+'</b><small>'+h(setWhen(j.at)+(j.brief?' · '+j.brief:''))+'</small>'+(j.command?'<pre class="setLog">'+h(j.command)+'</pre>':'')+'</span></li>').join('')+'</ul>':'<p>还没有在上面做过什么。</p>',{title:m.name+'的记录',wide:true})
  })
  if(k==='revoke')return setBusy(el,async()=>{this.put(await send({op:'revoke'}));notice('收回了，助手再要动手会重新问你')})
  if(k==='remove'){
   if(!await askSure('不再管「'+m.name+'」？\n会从名单里去掉，记录一起清掉。\n放在那台设备上的钥匙会拿掉，别的都不动。',{ok:'移除',danger:true}))return
   return setBusy(el,async()=>{const r=await send({op:'remove'});this.put(r);notice(r.cleaned?'移除了，那台设备上的钥匙也拿掉了':'移除了。它现在连不上，上面的钥匙没有拿掉，要自己去 authorized_keys 里删掉 studio-workbench 那一行')})
  }
  if(k==='check'){
   ensure(!v.busy,'上一台还没看完，等一下再点');setData.devices.busy=id;Settings.refresh('devices')
   try{const r=await send({op:'check'});setData.devices.busy='';this.put(r);const now=r.items.find(x=>x.id===id);notice(!now?'':now.state==='ok'?'「'+now.name+'」正常':now.last||'连不上')}
   finally{setData.devices.busy='';Settings.refresh('devices')}
  }
 },
 async submit(arg,form){
  const f=form.elements,id=arg,val=n=>String(f[n]?.value||'').trim()
  if(id){this.put(await brainPost('devices',{op:'edit',id,name:val('name'),note:val('note')}));closeDialog();return notice('已改好')}
  const password=f.password.value;f.password.value=''
  const r=await brainPost('devices',{op:'add',name:val('name'),host:val('host'),user:val('user'),port:val('port'),note:val('note'),password},90000)
  if(r.need==='key'){const n=document.getElementById('devLine');n.hidden=false;n.querySelector('pre').textContent=r.line;throw Error(r.error)}
  this.put(r);closeDialog();const now=r.items.find(x=>x.id===r.id);notice('连上了「'+(now?.name||'')+'」'+(now?.state==='warn'?'，'+now.last:''))
 }
})

// ---------- 行业包 ----------
const packKinds={ledgers:'本台账',agents:'个岗位助手',lessons:'条经验',playbooks:'套做法',routines:'个定时任务'}
const packKindName={ledger:'台账',agent:'岗位助手',lesson:'经验',playbook:'做法',routine:'定时任务',persona:'说话方式',starter:'常用的问法',vocab:'叫法',memory:'规矩',profile:'公司介绍',question:'建档时的问题'}
const packCounts=c=>Object.entries(packKinds).filter(([k])=>c?.[k]).map(([k,n])=>c[k]+' '+n).join('、')
const packGroups=(list,line)=>[...new Set(list.map(x=>x.kind))].map(k=>'<h3 class="coSub">'+h(packKindName[k]||'其他')+'</h3><ul class="setList setPackList">'+list.filter(x=>x.kind===k).map(line).join('')+'</ul>').join('')
Settings.register({id:'packs',title:'行业包',order:23,
 async load(c){if(c.served)setData.packs={...setData.packs,items:(await api('brain/packs')).items||[],error:''}},
 render(st,c){
  if(brainAway(c))return brainAway(c)
  const v=setData.packs
  if(!v?.items)return setFailed('packs')||setNote('正在读取…')
  const list=v.items.filter(x=>!x.base&&x.id!=='base').sort((a,z)=>(z.installed?1:0)-(a.installed?1:0)||(z.suggested?1:0)-(a.suggested?1:0)),any=list.some(x=>x.suggested||x.installed),shown=v.all||list.length<=6?list:list.slice(0,6)
  return '<p>按行业配好的台账、岗位助手和做法。装上后都能改，也不会动你已有的内容。</p>'+setFailed('packs')+
  (!any&&list.length?'<p class="setInfo">填好公司是做什么的，这里会推荐合适的。'+b('填公司档案','co:profile','link','pencil')+'</p>':'')+
  (list.length?'<ul class="setList">'+shown.map(x=>'<li data-key="pk-'+h(x.id)+'"><span><b>'+h(x.name)+(x.installed?' <span class="tag ok">已装上</span>':x.suggested?' <span class="tag accent">适合你</span>':x.imported?' <span class="tag outline">导入的</span>':'')+'</b><small>'+h([x.about,packCounts(x.counts)].filter(Boolean).join(' · '))+'</small></span>'+(x.missing?'':'<span class="setCtl">'+(x.installed&&x.installed>=x.rev?b('看看有什么','set:packs:preview:'+x.id,'link'):b(x.installed?'有更新':'看看有什么','set:packs:preview:'+x.id,'plain'))+'</span>')+'</li>').join('')+'</ul>'+(list.length>shown.length?b('看全部 '+list.length+' 个','set:packs:all','link','chevron-down'):''):setNote('还没有可以装的行业包。'))+
  (c.localSeat?setRow('把我的做法整理成行业包','从你的台账结构、经验和做法里整理一份，去掉人名、客户和金额，你逐条看过再存成文件。可以给分店或同行用。',b('开始整理','set:packs:harvest','plain'))+
  setRow('装一个别人给的行业包','选一个 .json 文件，先看清里面有什么，再决定装不装。',setFile('.json,application/json','setPackFile')):'')
 },
 async onAct(act,el){
  const [k,id]=act.split(':'),v=setData.packs||{}
  if(k==='all'){v.all=true;return draw()}
  if(k==='preview')return setBusy(el,()=>packPreview(id))
  if(k==='routines')return setBusy(el,async()=>{const list=await routinesLeft(setData.pack?.routines);if(!list.length)return notice('这个行业包的定时任务都开着了');routinePick('挑几个定时任务','',list)})
  if(k==='undo'){
   // Newest first, the way they went in.
   const keys=[...(setData.packUndo||[])].reverse();ensure(keys.length,'已经撤回过了')
   return setBusy(el,async()=>{for(const key of keys)await save({type:'undo',key});setData.packUndo=null;closeDialog();Settings.reload('packs');notice('已撤回，这次装进来的都拿掉了')})
  }
  if(k==='harvest'){const p=s.company?.profile||{};return openBox('整理成行业包',field('给它起个名字','name',p.industry?p.industry+'的做法':'','text',40)+field('适合什么行业（用顿号隔开）','industries',p.industry||'','text',120)+hint('不会带上客户名、员工名、电话、金额和具体日期。整理好先给你逐条看。'),'coSet:packs:harvest','开始整理')}
 },
 async submit(arg,form){
  const f=form.elements
  if(arg==='harvest'){
   const r=await brainPost('packs',{op:'harvest',name:f.name.value.trim(),industries:f.industries.value.split(/[、,，;；\s]+/).filter(Boolean)},60000)
   ensure(r.items?.length,'还没有可以整理的内容。台账和做法改成自己的样子、经验标成「已核实」之后，再来整理')
   setData.harvest=r
   return harvestSheet(r)
  }
  if(arg==='finish'){
   const r=setData.harvest;ensure(r,'内容已经不在了，重新整理一次')
   const keep=[...form.querySelectorAll('input[name=keep]:checked')].map(x=>x.value);ensure(keep.length,'至少留一条')
   const out=await brainPost('packs',{op:'finish',pack:r.pack,keep},60000),pack=out.pack||out
   download(out.file||'行业包.json',new Blob([JSON.stringify(pack,null,1)],{type:'application/json'}))
   setData.harvest=null;closeDialog();notice('行业包已存成文件，共 '+keep.length+' 条')
  }
  if(arg==='install')return packInstall(form)
  if(arg==='routines'){
   const list=(setData.packRoutines||[]).filter((_,i)=>form.elements['r'+i]?.checked)
   for(const x of list)await brainPost('routines',{op:'save',name:x.name,prompt:x.prompt,when:x.when,...(x.pack?{pack:x.pack}:{})})
   if(list.length)setData.routines=null
   closeDialog();Settings.reload('routines');notice(list.length?'已开好 '+list.length+' 个定时任务':'好了，没有开定时任务')
  }
 }
})
// What a pack would bring, before anything is stored. Ledgers are the boss's to pick; the rest can be changed later.
async function packPreview(id,file=null){
 const r=await brainPost('packs',{op:'preview',...(file?{pack:file}:{id})}),p=r.preview
 if(!p)throw Error('这个行业包用不了：'+(r.problems||[]).slice(0,3).join('；'))
 setData.pack={id:p.id,file,routines:p.routines||[]}
 const x=setData.packs?.items?.find(y=>y.id===p.id),busy=x?.installed,open=!p.nothing&&localSeat
 const item=(title,text,tag='')=>'<li><span><b>'+h(title)+tag+'</b>'+(text?'<small>'+h(text)+'</small>':'')+'</span></li>',have=' <span class="tag outline">已有</span>'
 const ledger=l=>{
  const cols=l.fields?.length?(l.action==='grow'?'补上：':'')+l.fields.join('、'):'',text=[l.action==='keep'?'':l.about,cols,l.why].filter(Boolean).join('\n')
  return l.action==='keep'||!open?item(l.name,text,l.action==='keep'?have:''):'<li><label class="tick wSkip"><input type="checkbox" name="ledger" value="'+h(l.slug)+'"'+(l.on?' checked':'')+'><span><b>'+h(l.name)+'</b><small>'+h(text)+'</small></span></label></li>'
 }
 const block=(name,list,line)=>list?.length?'<h3 class="coSub">'+name+'</h3><ul class="setList setPackList">'+list.map(line).join('')+'</ul>':''
 const fold=(name,list,line,icon)=>list?.length?formFold(name,'<ul class="setList setPackList">'+list.map(line).join('')+'</ul>',icon):''
 const fresh=(p.lessons||[]).filter(l=>l.action!=='keep').length
 const html=(p.about?hint(p.about):'')+(p.with?.length?hint('会一起装上「'+p.with.map(y=>y.name).join('」「')+'」，里面的台账和做法各行各业都用得上。'):'')+
  (p.phases?.length?hint('「'+(p.vocab?.project||'项目')+'」分这几步走：'+p.phases.join(' → ')+'。不合适的话，装好以后在公司档案里改。'):'')+
  block('台账',p.ledgers,ledger)+
  block('岗位助手',p.agents,y=>item(y.name,[y.role,y.why].filter(Boolean).join('\n'),y.action==='keep'?have:''))+
  '<div class="coFold">'+fold('经验 '+(p.lessons?.length||0)+' 条'+(fresh&&fresh<p.lessons.length?'，新的 '+fresh+' 条':''),p.lessons,y=>item(y.title||y.text,y.title?y.text:'',y.action==='keep'?have:''),'notebook-pen')+
  fold('做法 '+(p.playbooks?.length||0)+' 套',p.playbooks,y=>item(y.name,y.when),'list')+
  fold('定时任务 '+(p.routines?.length||0)+' 个'+(p.installed?'':'，装好后再选要不要开'),p.routines,y=>item(y.name,y.text||''),'clock-3')+'</div>'
 if(!open)return openSheet(html+(p.nothing?hint('这个行业包里的内容都已经装上了。'):'')+(localSeat&&p.installed&&p.routines?.length?'<div class="tools coMoreActs">'+b('挑几个定时任务开起来','set:packs:routines','plain','clock-3')+'</div>':''),{title:p.name})
 openBox(p.name,html+hint('你已有的台账和经验不会动。装上后可以马上撤回。'),'coSet:packs:install',busy?'更新':'装上')
}
async function packInstall(form){
 const {id,file}=setData.pack||{};ensure(id,'内容已经不在了，重新打开一次')
 const boxes=[...form.querySelectorAll('input[name=ledger]')],ledgers=boxes.filter(x=>x.checked).map(x=>x.value)
 if(file)await brainPost('packs',{op:'import',pack:file},60000)
 const r=await brainPost('packs',{op:'install',id,...(boxes.length?{ledgers}:{})},60000)
 setData.packUndo=r.changes||[];setData.pack=null
 if(r.items)setData.packs={...setData.packs,items:r.items}
 closeDialog();await stateReload()
 const more=await routinesLeft(r.routines)
 if(!more.length)return noticeAction(r.text||'已装上','撤回',()=>Settings.get('packs').onAct('undo'))
 routinePick('装好了',hint(r.text)+'<h3 class="coSub">要不要让助手到点自己做这些</h3>',more,'<div class="tools coMoreActs">'+b('撤回这次安装','set:packs:undo','link','undo-2')+b('去看台账','co:ledgers','link','clipboard-list')+'</div>')
}
// A pack never switches a timed job on by itself: the boss ticks the ones he wants.
async function routinesLeft(list){
 const had=new Set(((await api('brain/routines').catch(()=>null))?.items||[]).map(x=>x.name))
 return (list||[]).filter(x=>!had.has(x.name))
}
function routinePick(title,top,list,tail=''){
 setData.packRoutines=list
 openBox(title,top+'<ul class="setList setPackList">'+list.map((x,i)=>'<li><label class="tick wSkip"><input type="checkbox" name="r'+i+'" value="1"><span><b>'+h(x.name)+'</b><small>'+h((x.text||'')+'\n'+(x.prompt||'').slice(0,120))+'</small></span></label></li>').join('')+'</ul>'+hint('不勾也行，以后在「定时任务」里随时能加。')+tail,'coSet:packs:routines','好了')
}
function harvestSheet(r){
 const names=x=>x.title||x.text
 openBox('逐条看一遍',hint('打勾的会存进文件。看到不想给别人知道的，把勾去掉。')+
  packGroups(r.items,x=>'<li><label class="tick wSkip"><input type="checkbox" name="keep" value="'+h(x.id)+'"'+(x.warn?.length?'':' checked')+'><span><b>'+h(names(x))+'</b>'+(x.title&&x.text?'<small>'+h(x.text)+'</small>':'')+(x.warn?.length?'<small class="warnText">'+h([].concat(x.warn).join('；'))+'</small>':'')+'</span></label></li>')+
  (r.dropped?.length?'<div class="coFold">'+formFold('没有带上的 '+r.dropped.length+' 条','<ul class="setList setPackList">'+r.dropped.map(x=>'<li><span><b>'+h(x.title||'')+'</b><small>'+h(x.why||'')+'</small></span></li>').join('')+'</ul>','info')+'</div>':''),'coSet:packs:finish','存成文件',true)
}
async function packImport(file){
 ensure(file.size<=4*1024*1024,'这个文件太大，不像行业包')
 let pack;try{pack=JSON.parse((await file.text()).replace(/^\ufeff/,''))}catch{throw Error('这个文件读不出来，请选别人发给你的行业包文件')}
 return packPreview('',pack)
}

// ---------- 信息源 ----------
let sourceTimer=0
Settings.register({id:'sources',title:'资料文件夹和日历',order:34,
 async load(c){if(c.served){setData.sources={...setData.sources,items:(await api('brain/sources')).items||[],error:''};this.watch()}},
 // A big folder takes a while: the counts move on the page until it has been read.
 watch(){
  clearTimeout(sourceTimer)
  if(!setData.sources?.items?.some(x=>x.busy))return
  sourceTimer=setTimeout(async()=>{
   if(view!==11||!document.getElementById('set-sources'))return
   try{setData.sources.items=(await api('brain/sources')).items||[];Settings.refresh('sources')}catch{}
   this.watch()
  },3000)
 },
 render(st,c){
  if(brainAway(c))return brainAway(c)
  const v=setData.sources
  if(!v?.items)return setFailed('sources')||setNote('正在读取…')
  const line=(x,words)=>'<li data-key="src-'+h(x.id)+'"><span><b>'+h(x.name||words)+'</b><small>'+h([x.where,x.count!=null?x.count+(x.kind==='folder'?' 份文件':' 条日程'):'',x.busy?'正在读…':x.at?'更新于 '+setWhen(x.at):''].filter(Boolean).join(' · '))+'</small>'+(x.error?'<small class="warnText">'+h(x.error)+'</small>':x.note?'<small>'+h(x.note)+'</small>':'')+'</span>'+(c.localSeat?'<span class="setCtl">'+(x.kind==='file'?'':b('更新','set:sources:refresh:'+x.id,'link'))+b('移除','set:sources:remove:'+x.id,'link')+'</span>':'')+'</li>'
  const dirs=v.items.filter(x=>x.kind==='folder'),cals=v.items.filter(x=>x.kind!=='folder')
  return setFailed('sources')+'<div class="setPart"><div><h3>资料文件夹</h3><small>放合同、报价、制度的文件夹。助手能从里面找答案，只看不改。</small></div>'+(c.localSeat?b('加文件夹','set:sources:folder','plain','plus'):'')+'</div>'+
  (dirs.length?'<ul class="setList">'+dirs.map(x=>line(x,'文件夹')).join('')+'</ul>':setNote('还没有加。'))+
  '<div class="setPart"><div><h3>日历</h3><small>把手机、飞书、Outlook 里的日程接进来，一起显示在「日程」里。</small></div>'+(c.localSeat?b('接入日历','co:sync','plain','plus'):'')+'</div>'+
  (cals.length?'<ul class="setList">'+cals.map(x=>line(x,'日历')).join('')+'</ul>':setNote('还没有接。'))
 },
 async onAct(act,el){
  const [k,id]=act.split(':'),v=setData.sources||{},x=v.items?.find(y=>y.id===id)
  const put=r=>{setData.sources={...v,items:r.items||[],error:''};this.watch();draw()}
  if(k==='folder')return openBox('加一个资料文件夹',field('文件夹的位置','path','','text',1000)+field('叫什么（选填）','name','','text',40,false)+
   formFold('怎么拿到文件夹的位置',row('苹果电脑','在访达里找到文件夹，按住 Option 键点右键，选「将…拷贝为路径名称」，再贴到上面。')+row('Windows','在文件夹上按住 Shift 点右键，选「复制文件地址」，再贴到上面。'),'info')+
   hint('会读里面的 Word、Excel、PDF、幻灯片、文本和表格文件，照片和扫描件上的字也认，只看不改。整个桌面或整个硬盘不行，要选具体的一个文件夹。'),'coSet:sources:folder','加上')
  ensure(x,'这一项已经不在了')
  if(k==='refresh')return setBusy(el,async()=>{put(await brainPost('sources',{op:'refresh',id},120000));await stateReload();notice('已更新')})
  if(k==='remove'){
   if(!await askSure(x.kind==='folder'?'不再看「'+x.name+'」？\n文件夹和里面的文件都不会动。':'移除「'+x.name+'」？\n从它带进来的日程也会一起拿掉，原来的日历不受影响。',{ok:'移除'}))return
   put(await brainPost('sources',{op:'remove',id},60000));await stateReload();return notice('已移除')
  }
 },
 async submit(arg,form){
  // A path copied on Windows comes in quotes.
  const path=form.elements.path.value.trim().replace(/^["']|["']$/g,'')
  if(!path){const e=Error('把文件夹的位置贴进来');e.field='path';throw e}
  const r=await brainPost('sources',{op:'add-folder',path,name:form.elements.name.value.trim()},120000)
  setData.sources={...setData.sources,items:r.items||[],error:''};closeDialog();this.watch();draw();notice('已加上，正在读里面的文件')
 }
})
// The records changed on the server (a pack installed, a calendar removed): read them again and show the page anew.
async function stateReload(){
 const k=space,r=await api('state')
 if(space!==k)return
 s=r.state;if(r.day)d=r.day
 draw()
}

// ---------- 数据与备份 ----------
Settings.register({id:'data',title:'数据与备份',order:40,
 async load(c){if(c.served&&c.localSeat)setData.data={...(await api('ops/backups')),error:''}},
 render(st,c){
  const which=setRow('现在看的是',space==='demo'?'示例数据：人名和项目都是虚构的，和你自己的记录分开放。':'你自己的记录。',showcase?'':b(space==='demo'?'进入我的记录':'看示例数据','set:data:swap','plain','arrow-right'))
  const out=setRow('导出这份记录','存成一个文件，可以在另一台电脑上导入。不含图片和文件原件。',b('导出','export','plain','download'))
  if(c.showcase)return which+setNote(setDemo+'这里的内容只在这个标签页里，刷新就恢复原样，没有备份。')
  if(c.offline)return which+setNote('记录保存在这个浏览器里。换电脑、清理浏览器都会丢失，请定期导出一份放到别处。')+out
  if(!c.localSeat)return which+out+setNote('备份要在装了工作台的那台电脑上设置。')
  const v=setData.data
  if(!v)return which+(setFailed('data')||setNote('正在读取备份情况…'))+out
  const items=v.items||[],shown=setData.dataAll?items:items.slice(0,6)
  // Backup trouble, self-check and an unfinished move from the old folder are said in plain words (DAT-3, DAT-4).
  const fresh=v.last?.at&&Date.now()-Date.parse(v.last.at)<48*36e5
  const last=v.last?.ok===false?'最近一次备份没有成功（'+setWhen(v.last.failedAt)+'），原数据没有改动。'+(v.last.at?'上一份成功的是 '+setWhen(v.last.at)+'。':''):v.last?.at?'上次备份：'+setWhen(v.last.at)+(fresh?'':'。已经超过两天没有新的备份。'):''
  const alarms=[v.last?.ok===false||v.last?.at&&!fresh?'备份出了问题：请点「立即备份」再试一次；还不行，请到「其他」里的「版本与诊断」导出诊断包，发给维护人。':'',v.extraDir&&v.last?.extraOk===false?'最近这份备份没有另存到「'+v.extraDir+'」：那个文件夹打不开，请看看它还在不在。这台电脑上的那份是好的。':'',v.check?.ok===false?'工作台自检发现有记录对不上（'+(v.check.error||'原因没记下')+'）。数据还在，请到「其他」里的「版本与诊断」导出诊断包，发给维护人。':'',v.migrationFailed?'旧数据还没搬过来，旧文件夹在 '+(v.migrationFailed.from||'程序旁边')+'，里面的数据没有动。关掉工作台再打开会自动重试；还不行请导出诊断包发给维护人。':''].filter(Boolean).map(setNote).join('')
  const moved=v.migration?.at?setNote('这里的记录是 '+setWhen(v.migration.at)+' 从旧文件夹复制过来的，以后只更新这里。旧的那份还在 '+v.migration.from+'，确认没有问题后可以自己删掉。'):''
  const why={startup:'打开时',daily:'每天',manual:'手动','pre-restore':'恢复前','pre-import':'导入前','pre-migrate':'搬家前','pre-upgrade':'升级前',uploaded:'从文件'}
  return which+setFailed('data')+alarms+
  setRow('自动备份','每次打开、每天各备份一份；保留最近 14 天每天一份、8 周每周一份。换新版第一次打开时，会先存一份「升级前」的，最近三次的一直留着。'+last,b('立即备份','set:data:backup','mainBtn','hard-drive'))+
  (items.length?'<ul class="setList">'+shown.map(x=>'<li data-key="bk-'+h(x.name)+'"><span><b>'+h(setWhen(x.at))+'</b><small>'+h([why[x.reason]||'备份',setSize(x.size||0),x.where==='extra'?'另存的文件夹':''].filter(Boolean).join(' · '))+'</small></span>'+(x.where==='extra'?'':b('下载','set:data:download:'+x.name,'link','download')+b('恢复这一份','set:data:restore:'+x.name,'link','rotate-ccw'))+'</li>').join('')+'</ul>'+(items.length>6?b(setData.dataAll?'收起':'看全部 '+items.length+' 份','set:data:all','link','chevron-down'):''):setNote('还没有备份。'))+
  setRow('从备份文件恢复','选一份以前下载或另存的备份文件（.sqlite），先放进列表，再决定是否恢复。',setFile('.sqlite','setBackupFile'))+
  setRow('导入之前导出的文件','把用「导出」存下的记录文件导入到「'+(space==='demo'?'示例数据':'我的记录')+'」。导入前会自动先备份一份。',setFile('.json,application/json','setImportFile'))+
  setRow('另存一份到','比如网盘同步的文件夹。每份备份会再复制一份过去。','<input id="setExtraDir" data-typed type="text" autocomplete="off" spellcheck="false" placeholder="/完整/文件夹/路径" value="'+h(v.extraDir||'')+'" aria-label="另存备份的文件夹">'+b('保存','set:data:extra','plain'))+
  moved+out
 },
 async onAct(act,el){
  const [k,arg]=act.split(':')
  if(k==='swap')return action('swap')
  if(k==='all'){setData.dataAll=!setData.dataAll;return draw()}
  if(k==='backup')return setBusy(el,async()=>{const r=await api('ops/backups',{method:'POST'});notice('已备份'+(r.item?.mirrored?'，也存到了另设的文件夹':setData.data?.extraDir?'，但没能存到另设的文件夹':''));Settings.reload('data')})
  if(k==='extra')return setBusy(el,async()=>{const r=await api('ops/backups/settings',{method:'POST',body:{extraDir:($('setExtraDir')?.value||'').trim()}});notice(r.extraDir?'以后每份备份都会另存一份过去':'已取消另存');Settings.reload('data')})
  // DOC-7: one whole backup as a file (all records, drawings and chat originals) to keep elsewhere or take along.
  if(k==='download'){
   ensure(/^[\w.-]+$/.test(arg||''),'备份名称不对')
   return setBusy(el,async()=>{const blob=await api('ops/backups/'+encodeURIComponent(arg),{method:'GET',blob:true,space:false,timeout:600000});download(arg,blob);notice('备份文件已开始下载。里面有全部记录，请放在安全的地方')})
  }
  if(k==='restore'){
   ensure(/^[\w.-]+$/.test(arg||''),'备份名称不对')
   const item=(setData.data?.items||[]).find(x=>x.name===arg)
   return openSheet(hint('恢复后，所有记录会回到 '+setWhen(item?.at)+' 的样子。恢复前会自动把现在的记录再备份一份，随时可以改回来。')+hint('已经发给员工的填写链接会失效，需要重新发。')+'<div class="dlgActions"><span class="spacer"></span>'+b('先不恢复','close','plain')+b('恢复这一份','set:data:restoreGo:'+arg,'mainBtn','rotate-ccw')+'</div>',{title:'恢复到这份备份？'})
  }
  if(k==='restoreGo')return setBusy(el,async()=>{
   await api('ops/backups/restore',{method:'POST',body:{name:arg}})
   closeDialog();await loadSpace();notice('已恢复。恢复前的记录也备份好了。');Settings.reload('data')
  })
  if(k==='importGo'){
   const file=setData.importFile;ensure(file,'请重新选择要导入的文件')
   return setBusy(el,async()=>{
    const r=await api('ops/import',{method:'POST',body:await file.text()})
    setData.importFile=null;closeDialog();await loadSpace()
    notice('已导入'+(r.missingFiles?'，有 '+r.missingFiles+' 份原件这台电脑上没有，需要另外拷过来':''))
   })
  }
 }
})
async function backupUpload(file,input){
 ensure(/\.sqlite$/i.test(file.name),'请选择以 .sqlite 结尾的备份文件')
 notice('正在放进备份列表…')
 const r=await api('ops/backups/upload',{method:'POST',body:file,timeout:600000})
 setData.data={...(await api('ops/backups')),error:''}
 draw()
 if(r.item?.name)Settings.act('set:data:restore:'+r.item.name)
}
async function importAsk(file){
 ensure(/\.json$/i.test(file.name)&&file.size<=64*1024*1024,'请选择 64 MB 以内、之前用「导出」存下的记录文件')
 setData.importFile=file
 openSheet(row('文件',file.name+' · '+setSize(file.size))+hint('会替换「'+(space==='demo'?'示例数据':'我的记录')+'」里现在的内容。导入前会自动备份一份，随时可以恢复。')+'<div class="dlgActions"><span class="spacer"></span>'+b('先不导入','close','plain')+b('导入','set:data:importGo','mainBtn','download')+'</div>',{title:'导入这个文件？',onClose:()=>{setData.importFile=null}})
}

// ---------- 手机访问 ----------
// While a number is on the screen, look every few seconds whether the phone has come in: then the used number goes
// away and the phone is in the list, with 「停用」 beside it.
function phoneWait(){
 clearTimeout(setData.phoneTimer)
 const pair=setData.phone?.pair
 if(!pair||Date.parse(pair.expiresAt)<=Date.now())return
 setData.phoneTimer=setTimeout(async()=>{
  try{
   const list=(await api('ops/devices')).items||[],v=setData.phone,had=new Set((v?.devices||[]).map(x=>x.id)),came=list.find(x=>!had.has(x.id))
   if(v?.pair===pair&&came){v.devices=list;v.pair=null;notice('「'+(came.name||'手机')+'」已经连上');if(document.querySelector('.pairCode'))draw();return}
  }catch{}
  phoneWait()
 },4000)
}
Settings.register({id:'phone',title:'手机访问',order:50,
 async load(c){
  if(!c.served||!c.localSeat)return
  const [lan,devices]=await Promise.all([api('ops/lan'),api('ops/devices')])
  setData.phone={...setData.phone,lan,devices:devices.items||[],error:''}
 },
 render(st,c){
  if(c.showcase||c.offline)return setNote((c.showcase?setDemo:'')+'在自己的电脑上装好工作台后，这里可以让同一个 Wi-Fi 下的手机连上，不用每次输入密码。')
  if(!c.localSeat)return setNote('手机访问要在装了工作台的那台电脑上设置。')
  const v=setData.phone
  if(!v?.lan)return setFailed('phone')||setNote('正在读取…')
  const lan=v.lan,pair=v.pair&&Date.parse(v.pair.expiresAt)>Date.now()?v.pair:null
  const rows=[setFailed('phone'),
   setRow('同一网络的手机访问',lan.enabled?'已打开。手机和这台电脑连同一个 Wi-Fi 就能用。':lan.available===false?'这台电脑现在没有连上局域网。':'关闭时，只有这台电脑能打开工作台。',b(lan.enabled?'关闭':'打开','set:phone:toggle','plain',lan.enabled?'unplug':'wifi'))]
  if(lan.enabled){
   rows.push(setRow('让手机连上',pair?'在手机浏览器打开下面的地址，输入 8 位数字。数字 10 分钟内有效，只能用一次。':'点「生成数字」，会给出手机要打开的地址和 8 位数字。数字 10 分钟内有效，只能用一次。',b('生成数字','set:phone:pair','mainBtn','smartphone')))
   if(pair)rows.push('<div class="pairCode" aria-live="polite"><small>在手机上打开</small><b class="pairUrl">'+h(lan.pairUrl||'')+'</b>'+b('复制地址','set:phone:copy','link','copy')+'<small>然后输入</small><strong>'+h(String(pair.code).replace(/(\d{4})(\d{4})/,'$1 $2'))+'</strong><small>'+h(setWhen(pair.expiresAt))+' 前有效</small></div>')
  }
  const list=v.devices||[],note=phoneNote(lan.enabled,list)
  if(!lan.enabled)rows.push(setNote(note))
  rows.push(list.length?'<h3 class="setSub">'+(lan.enabled?'已连上的手机':'之前连过的手机')+'</h3><ul class="setList">'+list.map(x=>'<li data-key="dev-'+h(x.id)+'"><span><b>'+h(x.name||'手机')+(x.disabled?' · 已停用':'')+'</b><small>'+h('连上于 '+setWhen(x.createdAt)+(x.lastSeenAt?' · 最近用过 '+setWhen(x.lastSeenAt):''))+'</small></span><span class="setCtl">'+b(x.disabled?'恢复':'停用','set:phone:'+(x.disabled?'enable':'disable')+':'+x.id,'link')+b('删除','set:phone:remove:'+x.id,'link','trash-2')+'</span></li>').join('')+'</ul>':lan.enabled?setNote(note):'')
  return rows.join('')
 },
 async onAct(act,el){
  const [k,id]=act.split(':')
  const v=setData.phone||{}
  // The device list is read again: a phone may have paired after this page loaded it.
  if(k==='toggle')return setBusy(el,async()=>{v.lan=await api('ops/lan',{method:'POST',body:{enabled:!v.lan?.enabled}});v.pair=null;try{v.devices=(await api('ops/devices')).items||[]}catch{}notice(v.lan.enabled?'手机访问已打开':'手机访问已关闭');draw()})
  if(k==='pair')return setBusy(el,async()=>{const r=await api('ops/devices/pair',{method:'POST'});v.pair=r;if(r.pairUrl)v.lan={...v.lan,pairUrl:r.pairUrl};draw();phoneWait()})
  if(k==='copy')return copyText(v.lan?.pairUrl||'',el)
  if(['disable','enable','remove'].includes(k)){
   ensure(/^[\w-]+$/.test(id||''),'找不到这台设备')
   if(k==='remove'&&el?.dataset.sure!=='1'){el.dataset.sure='1';el.lastChild.textContent='再点一次删除';setTimeout(()=>{if(el.isConnected){delete el.dataset.sure;el.lastChild.textContent='删除'}},4000);return}
   return setBusy(el,async()=>{const r=await api('ops/devices/'+id+'/'+k,{method:'POST'});v.devices=r.items||[];notice(k==='disable'?'这台手机已停用，马上生效':k==='enable'?'这台手机可以用了':'已删除这台手机');draw()})
  }
 }
})

// ---------- 最近发生了什么 ----------
Settings.register({id:'log',title:'最近发生了什么',order:60,
 async load(c){if(c.served){const r=await api('journal?limit=30');setData.log={items:r.items||[],more:(r.items||[]).length>=30,error:''}}},
 render(st,c){
  if(!c.served){
   const rows=(s.changes||[]).slice(0,30)
   return '<p>最近保存过的操作。</p>'+(rows.length?'<ul class="setList log">'+rows.map(x=>'<li><span><b>'+h(x.msg||'做了一项修改')+'</b><small>'+h(x.on?fmt(x.on):'')+(x.via?' · '+h(x.via):'')+'</small></span></li>').join('')+'</ul>':setNote('还没有操作记录。'))
  }
  const v=setData.log
  if(!v)return setFailed('log')||setNote('正在读取…')
  return '<p>'+deskSay('谁在什么时候做了什么，包括员工交回、AI 和导入放进来的提议。')+'</p>'+setFailed('log')+(v.items.length?'<ul class="setList log">'+v.items.map(x=>'<li data-key="j-'+h(x.seq)+'"><span><b>'+h(journalLine(x))+'</b><small>'+h(setWhen(x.at))+'</small></span></li>').join('')+'</ul>'+(v.more?b('再往前看','set:log:more','link','chevron-down'):''):setNote('还没有操作记录。'))
 },
 async onAct(act,el){
  if(act!=='more')return
  const v=setData.log,lastSeq=v?.items.at(-1)?.seq
  if(!lastSeq)return
  return setBusy(el,async()=>{const r=await api('journal?limit=30&before='+encodeURIComponent(lastSeq));v.items.push(...(r.items||[]));v.more=(r.items||[]).length>=30;draw()})
 }
})

// ---------- 高级 ----------
Settings.register({id:'advanced',title:'版本与诊断',order:70,
 async load(c){if(c.served&&c.localSeat)setData.advanced={status:await api('ops/status'),error:''}},
 render(st,c){
  const v=setData.advanced?.status
  const info=c.showcase?setRow('版本','互动演示版'):c.offline?setRow('版本','单文件版 · 记录保存在这个浏览器里'):v?setRow('版本',[v.version&&'v'+v.version,v.mode].filter(Boolean).join(' · '))+setRow('数据位置',v.dataDir||''):c.localSeat?(setFailed('advanced')||setNote('正在读取…')):setRow('版本','连着公司电脑使用')
  const tools='<details class="setTools"><summary>专业工具</summary><div class="setToolList">'+b('管理专业方法与版本','skTab:0','hit','layers')+b('核实案例与反馈','skTab:1','hit','clipboard-check')+b('查看模型调用','skTab:2','hit','history')+b('评测与复盘配置','skTab:3','hit','settings-2')+b('详细日程与派工','oLegacy','hit','calendar-days')+'</div></details>'
  // Installed by an earlier release; the page that ran them is gone, the programs are not.
  const old=v?.oldApps?.length?setRow('以前装的程序','旧版本装的，现在不由工作台打开和停下，文件都还在：'+v.oldApps.map(x=>x.name+'（'+x.dir+'）').join('；')+'。还想用的话，把位置告诉助手，让它看看怎么打开；不用了可以自己删掉。'):''
  return '<p>给维护人看的信息。遇到问题时，可以把诊断包发给维护人。</p>'+info+old+
  (c.served&&c.localSeat?setRow('诊断包','包含版本、运行记录和数据计数，不含项目内容、密钥和聊天原文。',b('导出诊断包','set:advanced:diag','plain','download')):'')+
  setRow('重新读取','从工作台重新读取最新记录。',b('刷新','reload','plain','refresh-cw'))+
  (c.served&&!c.localSeat?setRow('退出','在这台设备上退出，下次需要重新输入访问密钥。',b('退出','logout','plain','lock-keyhole')):'')+
  tools
 },
 async onAct(act,el){
  if(act==='diag')return setBusy(el,async()=>{const blob=await api('ops/diagnostics',{method:'GET',blob:true,space:false});download('studio-diagnostics.zip',blob);notice('诊断包已开始下载')})
 }
})

// Switching between the example data and the owner's own records, in plain words.
function spaceSheet(){
 openBox('示例数据和我的记录',hint(space==='demo'?'现在看的是示例数据，人名和项目都是虚构的。你自己的记录单独存放，两边互不影响。':'现在看的是你自己的记录。示例数据单独存放，看完不会影响这里。')+
 '<div class="dlgActions">'+b('打开设置','oSettings','link','settings-2')+'<span class="spacer"></span>'+b(space==='demo'?'进入我的记录':'看示例数据','swap','mainBtn','arrow-right')+'</div>')
}
