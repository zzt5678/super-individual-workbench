// 设置页（#settings）。Sections are registered: Settings.register({id,title,order,render(state,ctx),onAct(act,el),load?(ctx)}).
// Buttons inside a section use data-act="set:<id>:<action>[:arg]"; onAct receives "<action>[:arg]" and the button.
// Other packages fill 'ai' (AI：不用 / 我的 AI / 内置 AI) and 'connect' (连接我的 AI); until they do, those places show a short note.
// This file sits before the other screens in build.mjs, so a top-level Settings.register(...) anywhere works.
function deskUI(){return typeof document!=='undefined'&&typeof document.querySelector==='function'&&!!document.querySelector('meta[name="studio-conversation"]')&&typeof space!=='undefined'&&['demo','private'].includes(space)}
const Settings=(()=>{
 const list=new Map(),loaded=new Set()
 let live=false,activeId='',navTick=0
 const ctx=()=>({space,served,showcase,localSeat,offline:!served&&!showcase,state:s,day:d})
 function syncNav(id){
  if(!id)return
  activeId=id
  document.querySelectorAll('.setNav [data-act^="setGo:"]').forEach(n=>{
   if(n.dataset.act==='setGo:'+id)n.setAttribute('aria-current','true');else n.removeAttribute('aria-current')
  })
 }
 function register(sec){
  ensure(sec&&/^[a-z][a-z0-9-]{0,30}$/.test(sec.id||'')&&typeof sec.render==='function','设置分区的格式不对')
  list.set(sec.id,{order:100,title:sec.id,...sec})
  loaded.delete(sec.id)
  if(live&&view===11&&s){if(sec.load)load(sec.id);draw()}
 }
 const sections=()=>[...list.values()].filter(x=>!deskUI()||['brand','data','phone','log','import'].includes(x.id)).sort((a,b)=>a.order-b.order)
 const isolated=id=>deskUI()&&space==='demo'&&id!=='brand'
 function load(id){
  if(isolated(id)||deskUI()&&!sections().some(x=>x.id===id))return
  const sec=list.get(id)
  if(!sec?.load||loaded.has(id))return
  loaded.add(id)
  Promise.resolve().then(()=>sec.load(ctx())).catch(e=>{setData[id]={...setData[id],error:errorText(e)}}).finally(()=>refresh(id))
 }
 function refresh(id){
  if(!live||view!==11||!s)return
  if(id)loaded.add(id)
  draw()
 }
 function enter(){live=true;loaded.clear();const all=sections();if(!activeId||!all.some(x=>x.id===activeId))activeId=all[0]?.id||'';if(deskUI())load(activeId);else for(const sec of all)load(sec.id)}
 function reload(id){loaded.delete(id);load(id)}
 function body(sec){
  if(isolated(sec.id))return '<p class="setInfo">当前是示例数据。设备连接、真实资料和备份只在我的工作台操作。</p>'+b('切回我的工作台','swap','mainBtn','arrow-right')
  try{return sec.render(s,ctx())||''}catch(e){console.error(e);return hint('这一部分暂时打不开：'+errorText(e))}
 }
 function page(){
  const compact=deskUI()
  if(compact&&!activeId)activeId=new URLSearchParams(location.search).get('panel')||'brand'
  const all=sections(),cur=activeId&&all.some(x=>x.id===activeId)?activeId:all[0]?.id||''
  if(compact){
   const main=['brand','data','phone'],label=sec=>sec.id==='brand'?'名称与外观':sec.title
   const nav=sec=>b(label(sec),'setGo:'+sec.id,'','',sec.id===cur?'aria-current="true"':'')
   const links=all.filter(sec=>main.includes(sec.id)).map(nav).join('')
   const more='<details'+(main.includes(cur)?'':' open')+'><summary>更多设置</summary>'+all.filter(sec=>!main.includes(sec.id)).map(nav).join('')+'</details>'
   return '<div class="deskBack">'+b('工作台设置','day:settings','link','settings-2')+'</div><div class="settings"><nav class="setNav" aria-label="手动设置">'+links+more+'</nav><div class="setBody"><section class="setSection" id="set-'+h(cur)+'"><h2>'+h(label(list.get(cur)))+'</h2>'+body(list.get(cur))+'</section></div></div>'
  }
  return head('设置','',space==='demo'?'现在看的是示例数据。所名和外观对两边都生效。':'所里的名字、数据安全和手机连接都在这里。')+
  '<div class="settings"><nav class="setNav" aria-label="设置分区">'+all.map(sec=>b(sec.title,'setGo:'+sec.id,'','',sec.id===cur?'aria-current="true"':'')).join('')+'</nav><div class="setBody">'+
  all.map(sec=>'<section class="setSection'+(sec.danger?' danger':'')+'" id="set-'+h(sec.id)+'" aria-labelledby="set-'+h(sec.id)+'-h"><h2 id="set-'+h(sec.id)+'-h">'+h(sec.title)+'</h2>'+body(sec)+'</section>').join('')+'</div></div>'
 }
 async function act(raw,el){
  const [kind,id,...rest]=raw.split(':')
  if(kind==='setGo'){
   if(deskUI()&&list.has(id)){activeId=id;load(id);draw();window.scrollTo(0,0);return}
   const target=document.getElementById('set-'+id)
   syncNav(id)
   target?.scrollIntoView({block:'start',behavior:motionOK()?'smooth':'instant'})
   return
  }
  const sec=list.get(id)
  ensure(sec?.onAct,'这一项正在准备')
  return sec.onAct(rest.join(':'),el)
 }
 // Opens the settings page at one section (used by other parts, e.g. Assistant.openSettings → 'ai').
 function open(id){
  if(deskUI()&&!sections().some(x=>x.id===id))id='brand'
  activeId=id
  navigate('settings')
  if(deskUI()){load(id);draw()}
  syncNav(id)
  const go=()=>{syncNav(id);document.getElementById('set-'+id)?.scrollIntoView({block:'start'})}
  requestAnimationFrame(go)
  // Sections above load their data after the page is drawn and grow: look for the section again once they have.
  setTimeout(go,500)
 }
 if(typeof window!=='undefined')window.addEventListener('scroll',()=>{
  if(!live||view!==11||navTick||deskUI())return
  navTick=requestAnimationFrame(()=>{
   navTick=0;if(view!==11)return
   const secs=[...document.querySelectorAll('.setBody .setSection[id^="set-"]')]
   if(!secs.length)return
   let pick=secs[0]
   for(const el of secs)if(el.getBoundingClientRect().top<=136)pick=el
   const id=pick.id.slice(4)
   if(id&&id!==activeId)syncNav(id)
  })
 },{passive:true})
 return {register,refresh,reload,enter,page,act,open,sections,get:id=>list.get(id)}
})()
const setData={}
function settingsPage(){return Settings.page()}
const setRow=(name,note,control='')=>'<div class="setRow"><div><b>'+h(name)+'</b>'+(note?'<small>'+h(note)+'</small>':'')+'</div><div class="setCtl">'+control+'</div></div>'
const setWhen=v=>{if(!v)return '还没有';const t=new Date(v);if(isNaN(t))return String(v);const p=n=>String(n).padStart(2,'0');return (t.getMonth()+1)+'月'+t.getDate()+'日 '+p(t.getHours())+':'+p(t.getMinutes())}
const setSize=n=>n>=1073741824?(n/1073741824).toFixed(1)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB'
const setNote=t=>'<p class="setInfo">'+h(t)+'</p>'
const setFailed=id=>setData[id]?.error?'<p class="setInfo warnText" role="alert">'+h(setData[id].error)+'</p>':''
const setDemo='这是演示页，没有连着所里的电脑。'
async function setBusy(el,job){
 if(el){el.disabled=true;el.setAttribute('aria-busy','true')}
 try{return await job()}finally{if(el?.isConnected){el.disabled=false;el.removeAttribute('aria-busy')}}
}
function setFile(accept,id){return '<label class="softBtn setFile">'+ic('upload')+'<span>选择文件</span><input type="file" id="'+id+'" accept="'+accept+'" hidden></label>'}

// ---------- 所名与外观 ----------
const accentPresets=['#9c5b3c','#3a6ea5','#2f6f5e','#6b4f8a','#7a5c2e','#b04a5a']
Settings.register({id:'brand',title:'所名与外观',order:10,
 render(){
  const name=brand.name,accent=brand.accent||getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#9c5b3c'
  const compact=deskUI(),title=compact?'名称':'所名'
  return (compact?'':'<p>页面左上角会显示你自己的所名和标志。</p>')+
  setRow(title,compact?'':'最多 40 个字，比如「青禾设计」。','<input id="setFirm" type="text" maxlength="40" autocomplete="organization" enterkeyhint="done" value="'+h(name)+'" placeholder="'+(compact?'工作台':'设计所工作台')+'" aria-label="'+title+'">')+
  setRow('标志','PNG、JPG、WebP 或 SVG，300 KB 以内。方形效果最好。','<span class="setLogo">'+firmMark()+'</span>'+setFile('.png,.jpg,.jpeg,.webp,.svg','setLogoFile')+(brand.logo?b('不用标志','set:brand:logoClear','link'):''))+
  setRow('主色','按钮和重点文字的颜色。太浅的颜色会让文字看不清，这种颜色不会被采用。','<span class="setSwatches">'+accentPresets.map(c=>'<button type="button" class="swatch" data-act="set:brand:pick:'+c.slice(1)+'" style="background:'+c+'" aria-label="用这个颜色 '+c+'" aria-pressed="'+(c===accent)+'"></button>').join('')+'<input id="setAccent" type="color" value="'+h(/^#[0-9a-f]{6}$/i.test(accent)?accent:'#9c5b3c')+'" aria-label="自选颜色"></span><p class="setInfo" id="setAccentNote" aria-live="polite"></p>')+
  '<div class="setActions">'+b('恢复默认','set:brand:reset','link')+b('保存','set:brand:save','mainBtn','check')+'</div>'
 },
 async onAct(act,el){
  const [k,arg]=act.split(':')
  if(k==='pick'){const input=$('setAccent');if(input){input.value='#'+arg;input.dispatchEvent(new Event('input',{bubbles:true}))}return}
  if(k==='logoClear'){await brandWrite({logo:''});draw();return notice('已去掉标志')}
  if(k==='reset'){await brandWrite({name:'',logo:'',accent:''});draw();return notice('已恢复默认的名字和颜色')}
  if(k==='save'){
   const name=($('setFirm')?.value||'').trim().slice(0,40),accent=($('setAccent')?.value||'').toLowerCase()
   if(accent&&accent!==brand.accent&&!accentReadable(accent).ok){$('setAccentNote').textContent='这个颜色太浅，文字会看不清，换深一点的颜色。';return}
   await brandWrite({name,accent:accent||brand.accent});draw();markCopiedLike(el,brandShared()?'已保存，所里的电脑和手机都会用':'已保存')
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
 }catch(err){showError(err)}finally{if(el.type==='file'&&el.id?.startsWith('set'))el.value=''}
})

// ---------- AI / 连接我的 AI（由其他部分注册） ----------
for(const [id,title,order] of [['ai','AI',20],['connect','连接我的 AI',30]])Settings.register({id,title,order,placeholder:true,render:()=>setNote('这一项正在准备。')})

// ---------- 数据与备份 ----------
Settings.register({id:'data',title:'数据与备份',order:40,
 async load(c){if(c.served&&c.localSeat)setData.data={...(await api('ops/backups')),error:''}},
 render(st,c){
  const which=setRow('现在看的是',space==='demo'?'示例数据：人名和项目都是虚构的，和你自己的记录分开放。':'你自己的记录。',showcase?'':b(space==='demo'?'进入我的设计所':'看示例数据','set:data:swap','plain','arrow-right'))
  const out=setRow('导出这份记录','存成一个文件，可以在另一台电脑上导入。不含图纸和图片原件。',b('导出','export','plain','download'))
  if(c.showcase)return which+setNote(setDemo+'这里的内容只在这个标签页里，刷新就恢复原样，没有备份。')
  if(c.offline)return which+setNote('记录保存在这个浏览器里。换电脑、清理浏览器都会丢失，请定期导出一份放到别处。')+out
  if(!c.localSeat)return which+out+setNote('备份由维护人在所里的电脑上设置。')
  const v=setData.data
  if(!v)return which+(setFailed('data')||setNote('正在读取备份情况…'))+out
  const items=v.items||[],shown=setData.dataAll?items:items.slice(0,6)
  // Backup trouble, self-check and an unfinished move from the old folder are said in plain words (DAT-3, DAT-4).
  const fresh=v.last?.at&&Date.now()-Date.parse(v.last.at)<48*36e5
  const last=v.last?.ok===false?'最近一次备份没有成功（'+setWhen(v.last.failedAt)+'），原数据没有改动。'+(v.last.at?'上一份成功的是 '+setWhen(v.last.at)+'。':''):v.last?.at?'上次备份：'+setWhen(v.last.at)+(fresh?'':'。已经超过两天没有新的备份。'):'还没有备份'
  const alarms=[v.last?.ok===false||v.last?.at&&!fresh?'备份出了问题：请点「立即备份」再试一次；还不行，请到「高级」里导出诊断包发给维护人。':'',v.check?.ok===false?'工作台自检发现有记录对不上（'+(v.check.error||'原因没记下')+'）。数据还在，请到「高级」里导出诊断包发给维护人。':'',v.migrationFailed?'旧数据还没搬过来，旧文件夹在 '+(v.migrationFailed.from||'程序旁边')+'，里面的数据没有动。关掉工作台再打开会自动重试；还不行请导出诊断包发给维护人。':''].filter(Boolean).map(setNote).join('')
  const why={startup:'打开时',daily:'每天',manual:'手动','pre-restore':'恢复前','pre-import':'导入前','pre-migrate':'搬家前',uploaded:'从文件'}
  return which+setFailed('data')+alarms+
  setRow('自动备份','每次打开、每天各备份一份；保留最近 14 天每天一份、8 周每周一份。'+last,b('立即备份','set:data:backup','mainBtn','hard-drive'))+
  (items.length?'<ul class="setList">'+shown.map(x=>'<li data-key="bk-'+h(x.name)+'"><span><b>'+h(setWhen(x.at))+'</b><small>'+h([why[x.reason]||'备份',setSize(x.size||0),x.where==='extra'?'另存的文件夹':''].filter(Boolean).join(' · '))+'</small></span>'+(x.where==='extra'?'':b('下载','set:data:download:'+x.name,'link','download')+b('恢复这一份','set:data:restore:'+x.name,'link','rotate-ccw'))+'</li>').join('')+'</ul>'+(items.length>6?b(setData.dataAll?'收起':'看全部 '+items.length+' 份','set:data:all','link','chevron-down'):''):setNote('还没有备份。'))+
  setRow('从备份文件恢复','选一份以前下载或另存的备份文件（.sqlite），先放进列表，再决定是否恢复。',setFile('.sqlite','setBackupFile'))+
  setRow('导入之前导出的文件','把用「导出」存下的记录文件导入到「'+(space==='demo'?'示例数据':'我的设计所')+'」。导入前会自动先备份一份。',setFile('.json,application/json','setImportFile'))+
  setRow('另存一份到','比如网盘同步的文件夹。每份备份会再复制一份过去。','<input id="setExtraDir" type="text" autocomplete="off" spellcheck="false" placeholder="/完整/文件夹/路径" value="'+h(v.extraDir||'')+'" aria-label="另存备份的文件夹">'+b('保存','set:data:extra','plain'))+
  out
 },
 async onAct(act,el){
  const [k,arg]=act.split(':')
  if(k==='swap')return action('swap')
  if(k==='all'){setData.dataAll=!setData.dataAll;return draw()}
  if(k==='backup')return setBusy(el,async()=>{const r=await api('ops/backups',{method:'POST'});notice('已备份'+(r.item?.mirrored?'，也存到了另设的文件夹':''));Settings.reload('data')})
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
 openSheet(row('文件',file.name+' · '+setSize(file.size))+hint('会替换「'+(space==='demo'?'示例数据':'我的设计所')+'」里现在的内容。导入前会自动备份一份，随时可以恢复。')+'<div class="dlgActions"><span class="spacer"></span>'+b('先不导入','close','plain')+b('导入','set:data:importGo','mainBtn','download')+'</div>',{title:'导入这个文件？',onClose:()=>{setData.importFile=null}})
}

// ---------- 手机访问 ----------
Settings.register({id:'phone',title:'手机访问',order:50,
 async load(c){
  if(!c.served||!c.localSeat)return
  const [lan,devices]=await Promise.all([api('ops/lan'),api('ops/devices')])
  setData.phone={...setData.phone,lan,devices:devices.items||[],error:''}
 },
 render(st,c){
  if(c.showcase||c.offline)return setNote((c.showcase?setDemo:'')+'在所里的电脑上装好工作台后，这里可以让同一个 Wi-Fi 下的手机连上，不用每次输入密码。')
  if(!c.localSeat)return setNote('手机访问由维护人设置。')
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
  if(k==='pair')return setBusy(el,async()=>{const r=await api('ops/devices/pair',{method:'POST'});v.pair=r;if(r.pairUrl)v.lan={...v.lan,pairUrl:r.pairUrl};draw()})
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
  return '<p>谁在什么时候做了什么，包括员工交回、AI 和导入放进来的提议。</p>'+setFailed('log')+(v.items.length?'<ul class="setList log">'+v.items.map(x=>'<li data-key="j-'+h(x.seq)+'"><span><b>'+h(journalLine(x))+'</b><small>'+h(setWhen(x.at))+'</small></span></li>').join('')+'</ul>'+(v.more?b('再往前看','set:log:more','link','chevron-down'):''):setNote('还没有操作记录。'))
 },
 async onAct(act,el){
  if(act!=='more')return
  const v=setData.log,lastSeq=v?.items.at(-1)?.seq
  if(!lastSeq)return
  return setBusy(el,async()=>{const r=await api('journal?limit=30&before='+encodeURIComponent(lastSeq));v.items.push(...(r.items||[]));v.more=(r.items||[]).length>=30;draw()})
 }
})

// ---------- 高级 ----------
Settings.register({id:'advanced',title:'高级',order:70,
 async load(c){if(c.served&&c.localSeat)setData.advanced={status:await api('ops/status'),error:''}},
 render(st,c){
  const v=setData.advanced?.status
  const info=c.showcase?setRow('版本','互动演示版'):c.offline?setRow('版本','单文件版 · 记录保存在这个浏览器里'):v?setRow('版本',[v.version&&'v'+v.version,v.mode].filter(Boolean).join(' · '))+setRow('数据位置',v.dataDir||''):c.localSeat?(setFailed('advanced')||setNote('正在读取…')):setRow('版本','所内服务器版')
  const tools='<details class="setTools"><summary>专业工具</summary><div class="setToolList">'+b('管理专业方法与版本','skTab:0','hit','layers')+b('核实案例与反馈','skTab:1','hit','clipboard-check')+b('查看模型调用','skTab:2','hit','history')+b('评测与复盘配置','skTab:3','hit','settings-2')+b('详细日程与派工','oLegacy','hit','calendar-days')+'</div></details>'
  return '<p>给维护人看的信息。遇到问题时，可以把诊断包发给维护人。</p>'+info+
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
 openBox('示例数据和我的记录',hint(space==='demo'?'现在看的是示例数据，人名和项目都是虚构的。你自己的记录在「我的设计所」，两边互不影响。':'现在看的是你自己的记录。示例数据单独存放，看完不会影响这里。')+
 '<div class="dlgActions">'+b('打开设置','oSettings','link','settings-2')+'<span class="spacer"></span>'+b(space==='demo'?'进入我的设计所':'看示例数据','swap','mainBtn','arrow-right')+'</div>')
}
