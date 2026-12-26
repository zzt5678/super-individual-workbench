// The embedded assistant is bound to one workspace. A switch replaces its view.
const SideDesk=(()=>{
 let panel,shade,client,origin,lastProfile='',lastWrite='',pending=false
 const visible=()=>!!panel&&!panel.hidden
 const narrow=()=>window.matchMedia('(max-width:1080px)').matches
 function refreshLayout(){
  if(!panel)return
  const active=visible(),overlay=active&&narrow()
  document.body.classList.toggle('dyWithPanel',active)
  document.body.classList.toggle('dyOverlay',overlay)
  shade.hidden=!overlay
  panel.setAttribute('role',overlay?'dialog':'complementary')
  if(overlay)panel.setAttribute('aria-modal','true')
  else panel.removeAttribute('aria-modal')
  for(const id of ['mast','main','foot']){
   const n=$(id)
   if(overlay&&!n.inert){n.inert=true;n.dataset.dayInert='1'}
   else if(!overlay&&n.dataset.dayInert){n.inert=false;delete n.dataset.dayInert}
  }
  const button=document.querySelector('[data-act="day:help"]')
  if(button)button.setAttribute('aria-expanded',String(active))
 }
 function applyProfile(p,terms){
  const id=JSON.stringify([p,terms])
  if(lastProfile===id)return false
  lastProfile=id
  globalThis.deskPrefs=terms
  globalThis.ownerAddress=p.address||''
  const size=p.size==='特大'?20:p.size==='大号'?18:16
  document.documentElement.style.fontSize=size===16?'':size+'px'
  document.documentElement.dataset.daySize=String(size)
  return true
 }
 async function profile(){
  const result=await api(space==='demo'?'demo-desk/profile':'desk/profile')
  if(deskUI())applyProfile(result.profile,result.terms)
 }
 // Never redraw a live business form from an assistant event. A deferred refresh
 // reads the regular revision endpoint when editing has finished.
 async function sync(){
  if(!pending||!deskUI()||!s||isOpenEditor()||saving||doingSync)return
  pending=false
  await syncWork('quiet')
 }
 function updated(p,terms,r){
  if(!deskUI()||!s||client?.workspace!==space)return
  const changed=applyProfile(p,terms)
  const identity=r?.id+'|'+r?.stage+'|'+(r?.undone||'')
  if(changed){
   brandFromServer({...brand,name:p.name,accent:p.accent})
   if(!isOpenEditor())draw()
  }
  if(r?.localResult&&r.stage==='done'&&lastWrite!==identity){lastWrite=identity;pending=true}
  if(pending)return sync().catch(showError)
 }
 function dismiss(){
  if(!visible())return
  client.leave?.()
  panel.hidden=true
  refreshLayout()
  if(origin?.isConnected)origin.focus({preventScroll:true})
  else document.querySelector('[data-act="day:help"]')?.focus({preventScroll:true})
  if(pending)return sync().catch(showError)
 }
 function go(url){
  if(!deskUI()||url.origin!==location.origin||url.pathname!=='/')return
  if(url.searchParams.has('space')&&url.searchParams.get('space')!==space)return
  const setting=url.searchParams.get('panel')
  if(narrow()||setting)dismiss()
  if(setting)Settings.open(setting)
  else navigate(url.hash||'home')
 }
 // The self-contained preview never opens the owner's conversation or credentials.
 // Its quick queries use the same local report functions and the sample's current records.
 function preview(){
  const root=client.root
  root.innerHTML='<style>:host{font:14px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;background:#fff;color:#282922}*{box-sizing:border-box}header,footer,.choices,form{display:flex;gap:8px;align-items:center}header{padding:16px 18px;border-bottom:1px solid #eee}header strong{flex:1;font-size:16px}button{font:inherit;font-size:13px;padding:6px 11px;color:inherit;background:white;border:1px solid #e8e8e6;border-radius:9px;cursor:pointer}button:hover{background:#f6f5f1}button[aria-label]{border:0;font-size:18px}section{display:flex;flex-direction:column;height:100%}article{display:flex;min-height:0;flex:1;overflow:auto;flex-direction:column;gap:12px;padding:18px}p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.ask{padding:8px 13px;align-self:flex-end;background:#f3f3f1;border-radius:12px}.choices{flex-wrap:wrap;padding:12px 16px}form{border:1px solid #dfdfdc;border-radius:14px;margin:0 16px;padding:12px}input{flex:1;border:0;min-width:0;font:inherit;padding:6px}form button{background:#252724;color:white}form button:hover{background:#414340}footer{justify-content:center;color:#676761;font-size:12px;padding:12px}</style>'+
   '<section><header><strong>工作助手</strong><button type="button" aria-label="关闭助手">×</button></header><article role="log" aria-label="本机速查"></article><div class="choices"></div><form><input aria-label="查询示例记录" placeholder="今天有什么要处理？" maxlength="100"><button type="submit">查看</button></form><footer>示例数据 · 仅在本机查询</footer></section>'
  const log=root.querySelector('article'),field=root.querySelector('input')
  const append=(text,asked=false)=>{const p=document.createElement('p');p.textContent=text;if(asked)p.className='ask';log.append(p)}
  const ask=text=>{
   if(!text.trim())return
   const key=/员工|同事|进度|团队|谁/.test(text)?'team':/资料|资产|经验|交付/.test(text)?'assets':/办完|完成/.test(text)?'finished':/今天|待办|事项|处理|验收|受阻|今日/.test(text)?'today':''
   append(text,true)
   append(key?OwnerDay.report(DayView.snapshot(),key):'这里只查示例中的待办、员工进度、公司资产和完成记录。')
   log.scrollTop=log.scrollHeight
  }
  for(const name of ['今天的事','员工进度','公司资产','今天办完']){
   const b=document.createElement('button')
   b.type='button';b.textContent=name;b.onclick=()=>ask(name)
   root.querySelector('.choices').append(b)
  }
  root.querySelector('header button').onclick=dismiss
  root.querySelector('form').onsubmit=e=>{e.preventDefault();ask(field.value);field.value='';field.focus()}
  root.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'&&!e.isComposing)dismiss()})
  client.resume=async()=>{if(!log.children.length)ask('今天的事');field.focus({preventScroll:true})}
  client.mode=()=> 'chat'
  client.alert=e=>notice(e.message)
 }
 function mount(){
  panel=document.createElement('aside')
  panel.id='dayPanel';panel.hidden=true;panel.setAttribute('aria-label','工作助手')
  shade=document.createElement('div')
  shade.id='dyShade';shade.hidden=true;shade.setAttribute('aria-hidden','true');shade.onclick=dismiss
  const root=panel.attachShadow({mode:'open'})
  client={root,visible,updated,dismiss,navigate:go,workspace:space}
  if(showcase&&DayView.enabled())preview()
  else makeSidePanel(client,icons)
  document.body.append(shade,panel)
  window.matchMedia('(max-width:1080px)').addEventListener('change',refreshLayout)
  document.addEventListener('focusout',()=>{if(pending)setTimeout(()=>sync().catch(showError),0)})
  document.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&!event.isComposing&&visible()&&!sheetShown()&&!event.defaultPrevented)dismiss()
  })
 }
 async function open(mode='chat',arg=''){
  if(!(showcase&&DayView.enabled())&&(!deskUI()||typeof makeSidePanel!=='function'))return
  if(!client)mount()
  if(visible()&&mode==='chat'&&client.mode?.()==='chat')return dismiss()
  if(!visible())origin=document.activeElement
  panel.hidden=false
  refreshLayout()
  try{await client.resume(mode,arg)}catch(e){client.alert(e)}
 }
 async function initial(){
  const flag=new URL(location.href)
  const v=flag.searchParams.get('assistant')
  if(!['open','settings'].includes(v))return
  flag.searchParams.delete('assistant')
  history.replaceState(history.state,'',flag.pathname+flag.search+flag.hash)
  await open(v==='open'?'chat':v)
 }
 return {open,profile,initial,visible,dismiss}
})()
