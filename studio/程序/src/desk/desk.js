'use strict'
const dock=typeof dockHost==='undefined'?null:dockHost
const scope=dock?.root||document
const $=id=>scope.getElementById(id)
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
const el=(tag,text='',cls='')=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node}
const glyph=name=>{const node=el('i');node.innerHTML=glyphs[name]||'';node.setAttribute('aria-hidden','true');return node}
for(const t of scope.querySelectorAll('[data-i]'))t.innerHTML=glyphs[t.dataset.i]||''
const iconBtn=(label,fn,name,cls='smallBtn')=>{
 const b=el('button','',cls);b.type='button'
 if(name)b.append(glyph(name))
 b.append(document.createTextNode(label))
 b.onclick=()=>guard(fn)
 return b
}
const link=(label,href,icon='arrow-up-right')=>{
 const n=el('a',label,'link');n.href=href.startsWith('/')&&href!=='/projects/wechat'?workspaceURL(href):href;n.append(glyph(icon));return n
}
const busy=t=>['running','confirming'].includes(t.stage)
const url=new URL(location.href)
const demo=(dock?.workspace||url.searchParams.get('space'))==='demo'
const space=demo?'demo':'private'
const threadKey='assistant.last.'+space
const requested=(!dock&&url.hash.slice(1))||sessionStorage.getItem(threadKey)||''
let thread=/^[a-f0-9]{32}$/.test(requested)?requested:uid()
const tab='chat'
function workspaceURL(path){
 const target=new URL(path,location.origin)
 target.searchParams.set('space',space)
 return target.pathname+target.search+target.hash
}
let data,turns=[],profile={},epoch=0,timer=0,sending=false,retry=null,composing=false
const active=()=>turns.find(busy)
const keys={name:'名称',industry:'行业',address:'怎么称呼你',staff:'员工称谓',accent:'主色',size:'字号',home:'启动页',style:'回复风格'}
const paths={vault:['打开微信资料库','/projects/wechat'],team:['查看员工','/#employees'],data:['数据与备份','/?panel=data#settings'],phone:['手机访问','/?panel=phone#settings'],import:['导入资料','/?panel=import#settings'],log:['执行记录','/?panel=log#settings'],today:['查看今天','/'],projects:['打开项目','/#projects'],manual:['更多设置','/?panel=brand#settings']}
function openError(e){
 $('notices').hidden=false;$('notices').textContent=e.message||'连接中断，请在菜单栏重新打开。'
}
async function guard(run){
 $('notices').hidden=true
 try{await run()}catch(e){openError(e)}
}
const on=(key,fn)=>{$(key).onclick=()=>guard(fn)}
const api=(path='',body,headers={})=>localRequest((demo?'/api/v1/demo-desk':'/api/v1/desk')+path,body,headers)
async function localRequest(path,body,headers={}){
 const response=await fetch(path,{method:body?'POST':'GET',headers:{
 'X-Studio-Local':'owner-ui','X-Studio-Space':space,'X-Studio-Time-Zone':Intl.DateTimeFormat().resolvedOptions().timeZone,'Content-Type':'application/json',...headers},
 body:body instanceof File?body:body?JSON.stringify(body):undefined,cache:'no-store'})
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'请从这台电脑重新打开工作台。')
 return result
}
async function command(op,id='',value=''){return api('/command',{op,id,value})}
function fmt(t){return new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}
const focus=()=>{if(dock&&!dock.visible())return;$('text').focus({preventScroll:true});autosize()}
function edit(text){$('text').value=text;focus()}
async function clip(value,button){
 await navigator.clipboard.writeText(value)
 if(button){const old=button.textContent;button.textContent='已复制';setTimeout(()=>button.textContent=old,1500)}
}
function copyBtn(label,text){
 const b=iconBtn(label,()=>clip(text,b),'copy','link')
 return b
}
function autosize(){
 const t=$('text')
 t.style.height='auto'
 t.style.height=Math.min(t.scrollHeight+1,176)+'px'
 $('counter').textContent=t.value.length>2800?t.value.length+' / 3500':''
 const running=!!active()
 $('send').disabled=!t.value.trim()||sending
 $('send').hidden=running&&!t.value.trim()
 $('stop').hidden=!running
 $('send').setAttribute('aria-label',running?'停止上一步并发送修改':'发送')
 $('attach').disabled=sending||running
}
function modal(title,...parts){
 $('modalTitle').textContent=title;$('modalBody').replaceChildren(...parts)
 if(!$('modal').open)$('modal').showModal()
}
const close=()=>$('modal').close()
const opts=(...items)=>{const n=el('div','','opts');n.append(...items);return n}
function option(name,info,icon,fn,checked=false){
 const b=iconBtn('',fn,icon,'option'+(checked?' chosen':''))
 const p=el('span');p.append(el('strong',name),el('small',info));b.append(p)
 if(checked)b.append(glyph('check'))
 return b
}
$('modal').addEventListener('close',()=>{if(!$('modal').open)$('modalBody').replaceChildren()})
function sampleDialog(){
 const restore=data.sample.canRestore
 const prompt=restore?'恢复上次重置前的示例项目和待办？':'用初始样例替换示例中的业务记录？'
 const accept=iconBtn(restore?'恢复示例记录':'重置示例记录',async()=>{
  accept.disabled=true
  try{
   await api('/sample',{op:restore?'restore':'reset',rev:data.sample.rev})
   close();await go(uid())
  }catch(e){close();await reload();throw e}
 },'refresh-cw','smallBtn primary')
 modal(prompt,el('p','只影响示例，保留历史对话和设置。'+(restore?'':'在示例中继续写入新记录前，可在这里撤销重置。')),opts(iconBtn('取消',close),accept))
}
function profileBox(){
 drawer(false)
 const entries=[],fields={size:['标准','大号','特大'],style:['简洁','详细'],home:['对话','工作台']}
 for(const [key,label] of Object.entries(keys)){
  const node=el('label',label)
  const inp=el(fields[key]?'select':'input')
  if(fields[key])for(const opt of fields[key])inp.append(new Option(key==='home'&&opt==='对话'?'工作台和助手':opt,opt))
  else {inp.autocomplete='off';inp.maxLength=key==='name'?40:key==='industry'?24:14}
  if(key==='accent')inp.type='color'
  inp.value=profile[key]||(key==='accent'?'#90533a':'')
  entries.push({node,inp,key,before:inp.value})
  node.append(inp)
 }
 const problem=el('p')
 const actions=opts(link('高级设置',paths.manual[1]),iconBtn('保存',async()=>{
  const changes=Object.fromEntries(entries.filter(e=>e.before!==e.inp.value.trim()).map(e=>[e.key,e.inp.value.trim()]))
  if(!Object.keys(changes).length){close();return}
  if(active()||sending){problem.textContent='请等当前操作结束后再保存。';return}
  try{
   const result=await api('/settings',{thread,id:uid(),changes})
   close();await receive(result)
  }catch(e){problem.textContent=e.message}
 },'check','smallBtn primary'))
 if(demo)actions.prepend(iconBtn(data.sample.canRestore?'撤销重置':'重置示例',sampleDialog,'refresh-cw','link'))
 modal('工作台设置',el('p',demo?'只调整示例，个人工作台不受影响。':'保存后回到当前对话，也可以直接告诉助手要改什么。'),...entries.map(e=>e.node),problem,actions)
}
function askForget(){
 const key=thread
 modal('删除这段对话？',el('p','从本机清除这段对话。已经保存的设置和待办会保留。'),
 opts(iconBtn('取消',close),iconBtn('删除对话',async()=>{await command('forget',key);close();await go(uid())},null,'smallBtn primary')))
}
function prose(text){
 const p=el('div','','answer')
 const lines=String(text||'').split('\n')
 for(const [i,line] of lines.entries()){
  if(i)p.append(document.createTextNode('\n'))
  const s=line.replace(/^#{1,4}\s+(.+)$/,'**$1**').replace(/^[-*]\s+/,'• ')
  for(const part of s.split(/(\*\*[^*\n]{1,500}\*\*|\x60[^\x60\n]{1,340}\x60)/g)){
   if(part.length>4&&part.startsWith('**')&&part.endsWith('**'))p.append(el('strong',part.slice(2,-2)))
   else if(part.length>2&&part.startsWith('\x60')&&part.endsWith('\x60'))p.append(el('code',part.slice(1,-1)))
   else p.append(document.createTextNode(part))
  }
 }
 return p
}
function byline(label,running=false){
 const div=el('div','',running?'byline live':'byline')
 div.append(glyph(running?'activity':'sparkles'),document.createTextNode(label));return div
}
function turnView(r){
 const box=el('section','','turn');box.dataset.turn=r.id
 box.append(el('div',r.text,'user'))
 const running=busy(r)
 const source=r.model&&!r.localResult?'工作助手 · 回复':'工作助手'
 if(running||!r.partner||r.reply)box.append(byline(running?(r.events.at(-1)?.label||'处理中')+'…':source,running))
 if(r.verified&&r.stage==='done'){
  const receipt=el('div','','receipt')
  const head=el('div','已核对 '+r.verified+' 项工作台记录','verified')
  head.prepend(glyph('circle-check'));receipt.append(head)
  for(const line of r.reply.split('\n')){
   const row=el('div','','record')
   const parts=line.split(' · ')
   if(parts.length<2){receipt.append(el('small',line));continue}
   const date=/^\d{4}-\d{2}-\d{2}$/.test(parts.at(-1))?parts.pop():''
   const label=parts.shift()
   row.append(el('span',label),el('strong',parts.join(' · ')))
   if(date){const time=el('time',date);time.dateTime=date;row.append(time)}
   receipt.append(row)
  }
  box.append(receipt)
 }
 else if(r.table?.length&&r.stage==='done'){
  const frame=el('div','','sheetResult')
  const cap=el('div','','sheetCaption')
  cap.append(el('strong',r.reply.split('\n')[0]),el('small',Math.max(0,r.table.length-1)+' 行'))
  const area=el('div','','sheetScroll')
  area.tabIndex=0;area.setAttribute('aria-label','结果表格')
  const table=el('table')
  for(const [i,values] of r.table.slice(0,51).entries()){
   const tr=el('tr')
   for(const v of values)tr.append(el(i?'td':'th',String(v)))
   table.append(tr)
  }
  area.append(table);frame.append(cap,area)
  if(r.table.length>51)frame.append(el('small','预览前 50 行，下载可查看全部数据。'))
  box.append(frame)
 }
 else if(r.reply)box.append(prose(r.reply))
 if(r.stage==='review'){
  const block=el('div','','handoff')
  block.append(prose(r.review),opts(iconBtn('取消',()=>update('cancel',r)),iconBtn('确认执行',()=>update('confirm',r),'check','smallBtn primary')))
  box.append(block)
 }
 if(r.partner)box.append(prose(r.partner))
 if(!r.partner&&!r.reply&&['handoff','assigned','taken'].includes(r.stage))box.append(el('p','旧版未完成的任务，未自动重发。','meta'))
 if(r.note)box.append(el('p',r.note,'banner'))
 if(r.undone)box.append(el('p','已撤销\n'+r.undone,'meta'))
 if(running)return box
 const actions=el('div','','resultActions')
 if(r.undo&&r.undo===data.last&&!r.undone)actions.append(iconBtn('撤销',()=>update('undo',r),'undo-2','link'))
 if(!demo&&r.deployment&&r.stage==='done'){
  const show=iconBtn('打开应用',async()=>{
   show.disabled=true
   try{
    const result=await localRequest('/api/v1/provision/control',{action:'open',id:r.deployment})
    if(result.opened)return
    if(!/^http:\/\/(?:(?:[0-9a-f]{32}\.)?localhost|127\.0\.0\.1):\d+\/(?:[\w-]+\/)?$/.test(result.url))throw Error('没有核实可打开的本机地址。')
    const go=link('打开应用',result.url)
    go.target='_blank';go.rel='noopener noreferrer'
    go.click()
   }finally{show.disabled=false}
  },'arrow-up-right','smallBtn primary')
  actions.append(show)
 }
 if(r.table?.length&&r.stage==='done')actions.append(iconBtn('下载表格',()=>{
  const cell=v=>{
   const raw=String(v??'')
   const clean=/^\s*[=+@-]/.test(raw)&&!/^[-+]?\d+(?:\.\d+)?$/.test(raw)?"'"+raw:raw
   return '"'+clean.replaceAll('"','""')+'"'
  }
  const blob=new Blob(['\ufeff'+r.table.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'})
  const a=el('a');a.href=URL.createObjectURL(blob);a.download='工作台结果-'+r.day+'.csv'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 },'arrow-up-right','smallBtn primary'))
 if(r.messageQuery&&!demo&&r.stage==='clarify'){
  const pick=iconBtn('选择微信快照并统计',async()=>{
   if(sending||active())return
   const current=thread
   pick.disabled=true
   try{
    const selected=await localRequest('/api/v1/day-project/select',{})
    if(selected.cancelled||current!==thread)return
    await update('resumeMessages',r,current)
   }finally{pick.disabled=false}
  },'archive','smallBtn primary')
  actions.append(pick)
 }
 if(r.open==='settings')actions.append(iconBtn('工作台设置',profileBox,'settings-2','link'))
 if(r.projectId)actions.append(link('查看'+data.terms.project+'与任务','/#projects/'+encodeURIComponent(r.projectId)))
 else if(!r.messageQuery&&paths[r.open]&&(!demo||r.open!=='vault')){
  const navigate=link(...paths[r.open])
  if(r.open==='vault')navigate.className='smallBtn primary openVault'
  actions.append(navigate)
 }
 if(r.stage==='failed'&&!r.text.startsWith('本机文件 · '))actions.append(iconBtn('重试',()=>sendTurn(r.text),'refresh-cw','link'))
 if(r.reply||r.partner)actions.append(copyBtn('复制',r.table?.length?r.table.map(row=>row.join('\t')).join('\n'):r.partner||r.reply))
 if(!r.text.startsWith('本机文件 · '))actions.append(iconBtn('改一下',()=>edit(r.text),'pencil','link'))
 if(r.events?.length){
  const d=el('details');d.append(el('summary','过程'))
  for(const v of r.events)d.append(el('div',new Date(v.at).toLocaleTimeString('zh-CN',{hour12:false})+'　'+v.label,'meta'))
  if(r.ended)d.append(el('div',((r.ended-r.ts)/1000).toFixed(1)+' 秒','meta'))
  actions.append(d)
 }
 box.append(actions);return box
}
function paintTurn(r,force=false){
 const feed=$('feed'),down=force||feed.scrollHeight-feed.scrollTop-feed.clientHeight<100
 const prior=feed.querySelector('[data-turn="'+r.id+'"]'),next=turnView(r)
 if(prior)prior.replaceWith(next);else feed.append(next)
 if(down)feed.scrollTop=feed.scrollHeight
 autosize()
}
function drawList(){
 const root=$('threads');root.replaceChildren()
 if(!data.list.length)root.append(el('small','还没有对话'))
 for(const item of data.list){
  const b=iconBtn(item.title.length>18?item.title.slice(0,18)+'…':item.title,()=>go(item.thread),null,'recent'+(thread===item.thread?' active':''))
  b.title=item.title
  root.append(b)
 }
}
function setProfile(){
 const n=profile.name||'工作台'
 const style=(dock?scope.host:document.documentElement).style
 style.setProperty('--accent',profile.accent||'#90533a')
 style.setProperty('--size',({标准:16,大号:18,特大:20}[profile.size]||16)+'px')
 $('firm').textContent=n;if(!dock)document.title=n+' · 助手'
 $('peopleName').textContent='员工'
 $('projectName').textContent=data.terms.project
 $('wechat').hidden=data.project==='unknown'
}
function scene(){
 setProfile();drawList()
 const empty=turns.length===0
 $('stage').classList.toggle('blank',empty)
 $('trash').hidden=empty
 $('title').textContent=demo?'工作助手 · 示例':'工作助手'
 $('greeting').textContent=(profile.address?profile.address+'，':'')+'今天要处理什么？'
 $('text').placeholder='例如，给样例店建'+data.terms.project+'，明天跟进报价'
 const chips=$('chips');chips.replaceChildren()
 const item=(name,icon,fn)=>chips.append(iconBtn(name,fn,icon,'chip'))
 const insert=text=>()=>edit(text)
 if(empty){
  item('待我处理','clipboard-list',()=>sendTurn('今天有哪些事要做？'))
  item('安排跟进','folder-kanban',insert('给样例店建'+data.terms.project+'，明天提醒我跟进报价'))
  item('公司资产','book-open',()=>sendTurn('公司资产'))
  item('员工进度','users',()=>sendTurn('员工进度'))
 }
 $('footnote').textContent=demo?'只操作示例数据':data.ready?'对话由工作台服务处理，文件留在本机':'本机处理项目和待办 · 在线服务未连接'
 const feed=$('feed');feed.replaceChildren(...turns.map(turnView))
 feed.scrollTop=feed.scrollHeight
 autosize()
}
function route(){
 sessionStorage.setItem(threadKey,thread)
 if(dock)return
 const newURL='/assistant?space='+space+'#'+thread
 history.replaceState(null,'',newURL)
}
function schedule(){
 clearTimeout(timer)
 const r=active()
 if(!r||document.hidden||dock&&!dock.visible()&&!busy(r))return
 const rev=epoch
 timer=setTimeout(async()=>{
  try{
   const next=await api('/turn/'+r.id)
   if(rev!==epoch)return
   const index=turns.findIndex(t=>t.id===r.id)
   if(index<0)return
   turns[index]=next
   if(!busy(next)){await reload();return}
   if(JSON.stringify(r)!==JSON.stringify(next))paintTurn(next)
   schedule()
  }catch(e){openError(e);if(rev===epoch)timer=setTimeout(()=>guard(reload),3000)}
 },busy(r)?250:3200)
}
async function reload(){
 const rev=++epoch
 const next=await api('?thread='+thread)
 if(rev!==epoch)return
 data=next;profile=data.profile
 turns=data.turns;scene();schedule()
 if(dock)await dock.updated(data.profile,data.terms,turns.at(-1))
}
function drawer(show){
 const frame=dock?$('dockBody'):document.body
 frame.classList.toggle('drawer',show);$('veil').hidden=!show
 if(dock)$('sidebar').setAttribute('aria-expanded',String(show))
}
async function go(id){
 drawer(false)
 if($('text').value.trim())sessionStorage.setItem('draft-'+space+'-'+thread,$('text').value)
 else sessionStorage.removeItem('draft-'+space+'-'+thread)
 thread=id;route();retry=null
 $('text').value=sessionStorage.getItem('draft-'+space+'-'+thread)||''
 await reload();focus()
}
async function receive(r){
 if(r.thread!==thread)return
 if(!turns.find(v=>v.id===r.id))turns.push(r)
 if(busy(r)){scene();schedule()}
 else await reload()
 focus()
}
async function update(op,turn,value=''){
 if(sending)return
 sending=true
 try{
  const next=await command(op,turn.id,value)
  const i=turns.findIndex(t=>t.id===turn.id);if(i>=0)turns[i]=next
  if(busy(next)){paintTurn(next,true);schedule()}else await reload()
 }finally{sending=false;autosize()}
}
async function beforeNew(){
 const prev=active()
 if(prev){
  await command('cancel',prev.id)
  for(let i=0;i<24;i++){
   const r=await api('/turn/'+prev.id)
   if(!busy(r))break
   if(i===23)throw Error('正在停止上一步，稍后再发。')
   await new Promise(done=>setTimeout(done,100))
  }
 }
 const prior=turns.at(-1)
 if(prior?.stage==='review')await command('cancel',prior.id)
}
async function sendTurn(value){
 const text=value.trim()
 if(!text||sending)return
 sending=true;autosize();$('notices').hidden=true
 const target=thread
 try{
  await beforeNew()
  const v=retry?.text===text&&retry?.thread===thread?retry:{text,id:uid(),thread,mode:'auto',tab}
  retry=v
  const response=await api('/turn',v)
  retry=null
  if(target!==thread)return
  $('text').value='';sessionStorage.removeItem('draft-'+space+'-'+thread)
  await receive(response)
 }finally{sending=false;autosize()}
}
async function upload(file){
 if(sending||!file)return
 const kind=file.name.split('.').pop().toLowerCase()
 if(!['pdf','csv'].includes(kind)||file.size>(kind==='pdf'?32:2)*1024*1024)throw Error('请选择不超过 32 MB 的 PDF 或 2 MB 的 CSV。')
 sending=true;autosize()
 try{
  const r=await api('/attachment',file,{'X-Turn-Id':uid(),'X-Thread-Id':thread,'X-File-Name':encodeURIComponent(file.name),'X-File-Kind':kind,'Content-Type':'application/octet-stream'})
  await receive(r)
 }finally{sending=false;autosize();$('upload').value=''}
}
function tools(){
 const items=[option('检查这台电脑','核对运行环境和常用工具','activity',async()=>{close();await sendTurn('检查本机环境')}),
 option('任务清单','本机核对 CSV 的异常行','clipboard-check',()=>{close();$('upload').accept='.csv';$('upload').click()}),
 option('图纸检索','选择本机 PDF 后按图号查找','folder-kanban',()=>{close();$('upload').accept='.pdf';$('upload').click()})]
 if(data.project!=='unknown')items.push(option('微信资料库','本机选择快照，按日期统计消息','archive',()=>{close();return sendTurn('查看微信资料库部署状态')}))
 modal('本机工具',...items)
}
on('add',()=>go(uid()))
on('new',()=>go(uid()))
on('settings',profileBox)
on('inbox',async()=>{await go(uid());await sendTurn('今天有哪些事要做？')})
on('machine',()=>{drawer(false);if(demo)return modal('本机工具',el('p','示例中不访问本机文件。请在我的工作台中使用。'));tools()})
on('close',close);on('trash',askForget)
on('stop',async()=>{if(active())await update('cancel',active())})
on('attach',()=>{$('upload').accept='.pdf,.csv';$('upload').click()})
$('upload').onchange=()=>guard(()=>upload($('upload').files[0]))
on('sidebar',()=>{if(dock||matchMedia('(max-width:780px)').matches)drawer(true);else document.body.classList.toggle('closed')})
on('hide',()=>drawer(false));on('veil',()=>drawer(false))
$('composer').onsubmit=e=>{e.preventDefault();guard(()=>sendTurn($('text').value))}
$('text').oninput=autosize
$('text').oncompositionstart=()=>{composing=true}
$('text').oncompositionend=()=>{composing=false}
$('text').onkeydown=e=>{
 if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!composing&&e.keyCode!==229){e.preventDefault();guard(()=>sendTurn($('text').value))}
}
scope.addEventListener('keydown',e=>{
 if(dock)e.stopPropagation()
 if(e.key==='Escape'&&!e.isComposing){
  if($('modal').open)return
  if(!$('veil').hidden)drawer(false)
  else if(dock){e.preventDefault();dock.dismiss()}
 }
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='n'&&!$('modal').open){e.preventDefault();guard(()=>go(uid()))}
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&(!dock||dock.visible()))guard(reload)})
window.addEventListener('pageshow',e=>{if(e.persisted&&(!dock||dock.visible()))guard(reload)})
function rememberDraft(){
 const key='draft-'+space+'-'+thread
 if($('text').value.trim())sessionStorage.setItem(key,$('text').value)
 else sessionStorage.removeItem(key)
}
window.addEventListener('pagehide',rememberDraft)
for(const a of scope.querySelectorAll('#rail a[href^="/"]'))if(a.id!=='wechat')a.href=workspaceURL(a.getAttribute('href'))
$('switch').append(glyph('book-open'),document.createTextNode(demo?'回到我的工作台':'打开示例参考'))
$('switch').href='/?assistant=open&space='+(demo?'private':'demo')
$('attach').hidden=demo
$('text').value=sessionStorage.getItem('draft-'+space+'-'+thread)||''
async function resume(mode='chat',project=''){
 route()
 await reload()
 drawer(false)
 if($('modal').open&&mode!=='settings')close()
 if(mode==='settings')return profileBox()
 if(mode==='work')return focus()
 if(project&&/^[a-zA-Z0-9_-]{1,80}$/.test(project)){
  const {name}=await api('/project/'+project)
  modal('跟进'+data.terms.project,el('p',name),
   option('查看进度','核对任务、负责人和截止日','clipboard-list',async()=>{close();await sendTurn('查看'+name+data.terms.project+'进度')}),
   option('安排跟进','在输入框里修改内容，发送后生效','notebook-pen',()=>{close();edit('给'+name+data.terms.project+'添加待办 明天跟进报价')}))
 }
 else focus()
}
if(dock){
 on('dockClose',()=>dock.dismiss())
 $('sidebar').setAttribute('aria-label','最近对话')
 scope.addEventListener('click',event=>{
  const a=event.target.closest?.('a[href]')
  if(!a||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return
  const u=new URL(a.href)
  if(u.origin!==location.origin||u.pathname!=='/'||u.searchParams.get('space')!==space)return
  event.preventDefault()
  if($('modal').open)close()
  drawer(false)
  dock.navigate(u)
 })
 dock.mode=()=>tab
 dock.resume=resume
 dock.leave=()=>{if($('modal').open)close();drawer(false);rememberDraft();if(!active())clearTimeout(timer)}
 dock.alert=openError
}else guard(()=>resume(url.searchParams.get('tab'),url.searchParams.get('project')))
