// 设置 →「聊天记录文件夹」（SPEC3 1.1、3）：导出工具每天把聊天记录放进某个文件夹，工作台每天去读里面新增的内容。
// 接口（w-watch）：GET /api/v1/watch → {dirs:[{id,path,label,on,lastScan,files,pending,skipped:[{rel,why}],skippedCount,error?}]}；
// POST /api/v1/watch {path,label?,dryRun?}（dryRun 只检查不保存，回同样形状的一项）；POST /api/v1/watch/:id {label?,on?,allow?}；
// ask:true 的一项是旧版本加的文件夹，老板答应交给助手（allow:true）之前不读；
// POST /api/v1/watch/:id/remove；POST /api/v1/watch/scan（现在读一次）。网关令牌一律 403，AI 改不了读哪个文件夹。
// 离线单文件版和演示版只说明「要装在公司的电脑上」；不是老板本人（403）时只说明谁能设置。
const WatchUI=(()=>{
 const esc=v=>typeof h==='function'?h(v):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
 const btn=(label,act,cls='plain',icon='',extra='')=>typeof b==='function'?b(label,act,cls,icon,extra):'<button type="button" class="'+cls+'" data-act="'+esc(act)+'" '+extra+'>'+esc(label)+'</button>'
 const note=t=>'<p class="setInfo">'+esc(t)+'</p>'
 const alarm=t=>'<p class="setInfo warnText" role="alert">'+esc(t)+'</p>'
 const MAX=5
 // The page's own state for this section. path/label survive a redraw; check is the last 「检查」 answer for that path.
 const V={dirs:null,denied:false,error:'',path:'',label:'',check:null,checkError:'',sure:'',mode:''}
 const num=v=>Math.max(0,Number(v)||0)
 const when=v=>{
  if(!v)return '还没读过'
  if(typeof setWhen==='function')return setWhen(v)
  const t=new Date(v);if(isNaN(t))return String(v)
  const p=n=>String(n).padStart(2,'0');return (t.getMonth()+1)+'月'+t.getDate()+'日 '+p(t.getHours())+':'+p(t.getMinutes())
 }
 // Who reads the new content, as the server says it (queue.mjs watchMode): the assistant, a connected AI, or the rules.
 function whoReads(m=V.mode){
  if(m==='builtin')return '读到的新内容由助手自动整理：聊天内容会发给助手用的模型，整理出来的事先放进「待确认」，你点头才生效。'
  if(m==='mine')return '读到的新内容会放进「待处理」。每天对你接入的 AI 说一句「处理工作台」，它来整理；整理出来的事先放进「待确认」，你点头才生效。'
  return '助手还没有开通，读到的新内容先按规则找出交代的事和日期，放进「待确认」，你点头才生效。格式认不出的先留着，助手开通后会接着整理。'
 }
 // One line for a folder or a 检查 answer: what was found and what is waiting.
 function counts(x,checking=false){
  const files=num(x.files),pending=num(x.pending),skipped=num(x.skippedCount??(Array.isArray(x.skipped)?x.skipped.length:0))
  if(checking)return '会读 '+files+' 个文件'+(skipped?'，'+skipped+' 个不会读':'')+'。'
  return [(x.lastScan?'上次读：'+when(x.lastScan):'还没读过'),'发现 '+files+' 个文件',pending?pending+' 个有新内容在等整理':'没有在等整理的',skipped?skipped+' 个没读':''].filter(Boolean).join(' · ')
 }
 function skippedList(x,open=false){
  const list=Array.isArray(x.skipped)?x.skipped.slice(0,20):[],total=num(x.skippedCount??list.length)
  if(!list.length&&!total)return ''
  const rest=total-list.length
  return '<details class="watchSkipped"'+(open?' open':'')+'><summary>没读的文件 · '+total+'</summary><ul>'+list.map(s=>'<li><span>'+esc(s?.rel||'')+'</span><small>'+esc(s?.why||'原因没记下')+'</small></li>').join('')+'</ul>'+(rest>0?note('还有 '+rest+' 个没有列出来。'):'')+'</details>'
 }
 function dirHTML(x){
  const id=String(x?.id||'')
  const ok=/^[\w-]{1,40}$/.test(id)
  const label=String(x.label||'').trim()||String(x.path||'').split(/[\\/]/).filter(Boolean).pop()||'文件夹'
  const sure=V.sure===id
  if(x.ask&&ok)return '<li class="watchDir" data-key="wd-'+esc(id)+'"><div class="watchMain"><b>让助手整理「'+esc(label)+'」吗？</b><small class="watchPath">'+esc(x.path||'')+'</small><small>这是以前加的聊天记录文件夹，只在这台电脑上整理。原来那个功能已经并进助手，你点头之前不再读新内容。交给助手的话，里面的聊天内容会发给助手用的模型，整理出来的事照旧先放进「待确认」。</small></div>'+
   '<div class="setCtl">'+btn('可以','set:watch:allow:'+id,'mainBtn','check')+btn('不用了，移出名单','set:watch:remove:'+id,'plain')+'</div></li>'
  return '<li class="watchDir" data-key="wd-'+esc(id)+'" data-on="'+(x.on===false?'off':'on')+'">'+
   '<div class="watchMain"><b>'+esc(label)+(x.on===false?' <span class="tag outline">已暂停</span>':'')+'</b><small class="watchPath">'+esc(x.path||'')+'</small><small>'+esc(counts(x))+'</small>'+
   (x.error?alarm(x.error):'')+skippedList(x)+'</div>'+
   (ok?'<div class="setCtl">'+btn(x.on===false?'继续读':'暂停','set:watch:toggle:'+id,'plain',x.on===false?'rotate-ccw':'minus')+btn(sure?'再点一次移除':'移除','set:watch:remove:'+id,'ghostBtn','trash-2')+'</div>':'')+
   '</li>'
 }
 function checkHTML(){
  if(V.checkError)return alarm(V.checkError)
  const x=V.check
  if(!x)return ''
  if(x.error)return alarm(x.error)
  return '<div class="watchCheck" role="status"><p><b>'+esc(counts(x,true))+'</b></p>'+(num(x.files)?'':note('现在里面还没有能读的文件，也可以先加上，导出工具放进文件以后会自动读到。'))+skippedList(x,true)+'</div>'
 }
 function render(c={}){
  const intro='<p>如果有导出工具每天把聊天记录放进一个文件夹，把这个文件夹填在这里，工作台自己去读里面新增的内容。</p>'
  if(c.showcase||c.offline)return intro+note((c.showcase?'这是演示页，不能设置。':'')+'这一项要在公司的电脑上装好工作台以后才能用。单文件版请用「导入聊天记录与资料」手动导入。')
  if(c.space==='demo')return intro+note('只在「我的公司」里读，示例数据里不读。切到你自己的记录再设置。')
  if(V.denied)return intro+note('聊天记录文件夹只能由老板本人在公司的电脑上设置。')
  const safe=note('工作台只读这个文件夹：不会改动、移动、改名或删除里面的任何东西；也不读聊天软件自己的数据，只读导出来的文本文件（txt、csv、html、json、jsonl、log、md）。你的 AI 也改不了读哪个文件夹。')
  if(!V.dirs)return intro+safe+(V.error?alarm(V.error):note('正在读取…'))
  const dirs=V.dirs,full=dirs.length>=MAX
  const add=full?note('最多加 '+MAX+' 个文件夹。要换一个，先移除一个。'):
   '<div class="setRow watchAdd"><div><b>加一个文件夹</b><small>把文件夹的完整路径贴进来，先点「检查」看看会读到哪些文件，再点「加上」。</small></div>'+
   '<div class="setCtl watchForm"><input id="setWatchPath" type="text" autocomplete="off" spellcheck="false" inputmode="url" placeholder="/完整/文件夹/路径" value="'+esc(V.path)+'" aria-label="聊天记录文件夹的完整路径">'+
   '<input id="setWatchLabel" type="text" autocomplete="off" maxlength="40" placeholder="叫什么（选填）" value="'+esc(V.label)+'" aria-label="给这个文件夹起个名字（选填）">'+
   btn('检查','set:watch:check','plain','search')+(V.check&&!V.check.error&&!V.checkError?btn('加上','set:watch:add','mainBtn','plus'):'')+'</div></div>'+checkHTML()
  const list=dirs.length?'<ul class="setList watchList">'+dirs.map(dirHTML).join('')+'</ul>':note('还没有加文件夹。')
  const scan=dirs.length?setRowLike('现在读一次','工作台开着时每 10 分钟看一次，你接入的 AI 来领活时也会看。急的话点这里。',btn('现在读一次','set:watch:scan','plain','refresh-cw')):''
  return intro+safe+note(whoReads())+(V.error?alarm(V.error):'')+list+scan+add
 }
 const setRowLike=(name,sub,ctl)=>typeof setRow==='function'?setRow(name,sub,ctl):'<div class="setRow"><div><b>'+esc(name)+'</b><small>'+esc(sub)+'</small></div><div class="setCtl">'+ctl+'</div></div>'
 function take(r){
  const dirs=Array.isArray(r?.dirs)?r.dirs:null
  if(dirs){V.dirs=dirs.filter(x=>x&&typeof x==='object');V.error='';V.mode=r.mode||''}
  return dirs
 }
 async function load(c={}){
  if(!c.served||c.showcase||c.offline||c.space==='demo'||typeof api!=='function')return
  try{take(await api('watch'));V.denied=false}
  catch(e){
   if(e?.status===403){V.denied=true;return}
   V.error=e?.message||'读不出文件夹的情况，请稍后再试'
  }
 }
 const redraw=()=>{if(typeof Settings!=='undefined'&&Settings&&typeof Settings.refresh==='function')Settings.refresh('watch');else if(typeof draw==='function')draw()}
 const busy=(el,job)=>typeof setBusy==='function'?setBusy(el,job):job()
 const field=id=>typeof document!=='undefined'?document.getElementById(id):null
 function readForm(){
  const p=field('setWatchPath'),l=field('setWatchLabel')
  if(p)V.path=String(p.value||'').trim()
  if(l)V.label=String(l.value||'').trim().slice(0,40)
 }
 // Something new may be waiting now: the list for the boss's own AI is read again.
 const queueAgain=()=>{try{if(typeof MyAI!=='undefined'&&MyAI&&typeof MyAI.queue==='function')MyAI.queue(true)}catch{}}
 async function act(raw,el){
  const [k,id]=String(raw||'').split(':')
  const say=t=>{if(typeof notice==='function')notice(t)}
  const why=e=>e?.status===403?(V.denied=true,''):e?.message||'没有成功，请稍后再试'
  if(k==='check'){
   readForm()
   V.check=null;V.checkError=''
   if(!V.path){V.checkError='先把文件夹的完整路径贴进来。';return redraw()}
   return busy(el,async()=>{
    try{const r=await api('watch',{method:'POST',body:{path:V.path,...(V.label?{label:V.label}:{}),dryRun:true}});V.check=r?.dir||{}}
    catch(e){V.checkError=why(e)}
    redraw()
   })
  }
  if(k==='add'){
   readForm()
   if(!V.path){V.checkError='先把文件夹的完整路径贴进来。';return redraw()}
   return busy(el,async()=>{
    try{
     const r=await api('watch',{method:'POST',body:{path:V.path,...(V.label?{label:V.label}:{})}})
     take(r)
     V.path='';V.label='';V.check=null;V.checkError=''
     say('加上了。工作台会每天读这个文件夹里新增的内容')
     queueAgain()
    }catch(e){V.checkError=why(e)}
    redraw()
   })
  }
  if(k==='scan')return busy(el,async()=>{
   try{const r=await api('watch/scan',{method:'POST',body:{}});take(r);const on=(V.dirs||[]).filter(x=>x.on!==false&&!x.ask),n=on.reduce((a,x)=>a+num(x.pending),0);say(!on.length?'文件夹都暂停了，这次没有读。要读的话先点「继续读」':n?'读完了，有 '+n+' 个文件的新内容在等整理':'读完了，没有新内容');queueAgain()}
   catch(e){V.error=why(e)}
   redraw()
  })
  if(k==='toggle'||k==='remove'||k==='allow'){
   if(!/^[\w-]{1,40}$/.test(id||''))throw Error('找不到这个文件夹，请刷新后再试')
   const x=(V.dirs||[]).find(v=>v.id===id)
   if(k==='remove'&&!x?.ask&&V.sure!==id){V.sure=id;redraw();setTimeout(()=>{if(V.sure===id){V.sure='';redraw()}},4000);return}
   V.sure=''
   return busy(el,async()=>{
    try{
     const r=k==='allow'?await api('watch/'+id,{method:'POST',body:{allow:true}}):k==='toggle'?await api('watch/'+id,{method:'POST',body:{on:x?.on===false}}):await api('watch/'+id+'/remove',{method:'POST',body:{}})
     take(r)
     if(k==='allow')queueAgain()
     say(k==='allow'?'好，助手会接着整理这个文件夹':k==='remove'?'已移除。以前读进来的内容不受影响，文件夹里的文件也没有动':x?.on===false?'会继续读这个文件夹':'先不读这个文件夹了，以前读进来的内容不受影响')
    }catch(e){V.error=why(e)}
    redraw()
   })
  }
 }
 if(typeof document!=='undefined'&&document&&typeof document.addEventListener==='function')document.addEventListener('input',e=>{
  const t=e.target
  if(t?.id==='setWatchPath'){const v=String(t.value||'').trim();if(v!==V.path){V.path=v;V.check=null;V.checkError=''}}
  if(t?.id==='setWatchLabel')V.label=String(t.value||'').trim().slice(0,40)
 })
 try{if(typeof Settings!=='undefined'&&Settings&&typeof Settings.register==='function')Settings.register({id:'watch',title:'聊天记录文件夹',order:35,
  load:c=>load(c),render:(st,c)=>render(c),onAct:(a,el)=>act(a,el)})}catch{}
 return {render,load,act,whoReads,counts,state:V}
})()
