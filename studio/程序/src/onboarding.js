// 上手引导（BOSS-7、FLY-12）。两件事：
// 1. 真实空间第一次打开、还是空库时，首页换成一条四步的路（所名 → 同事 → 聊天记录或第一件事 → AI），每步可跳过，
//    走完后首页给一张「接下来试试」卡，三件都做过就消失。设置里的「上手引导」可以重新打开。
// 2. Onboarding.tour(steps)：用页面上真实的元素做高亮导览（演示页的 60 秒导览在 showcase.js 里定义步骤）。
// 全局名：Onboarding.start()、Onboarding.shouldShow(state)、Onboarding.home(fallback)、Onboarding.act(kind,a,z,el)、
// Onboarding.afterBoot()、Onboarding.tour(steps,opts)。别人本轮才提供的 ChatImport、Assistant 都先判断存在再用。
const Onboarding=(()=>{
 const KEY='studio.onboard.v1'
 let memory=null
 const blank=()=>({started:false,step:0,done:[],finished:false,skipped:false,nextHidden:false})
 function clean(v){
  const o=blank()
  if(!v||typeof v!=='object')return o
  o.started=v.started===true;o.finished=v.finished===true;o.skipped=v.skipped===true;o.nextHidden=v.nextHidden===true
  o.step=Number.isInteger(v.step)&&v.step>=0&&v.step<4?v.step:0
  o.done=Array.isArray(v.done)?[...new Set(v.done.filter(x=>Number.isInteger(x)&&x>=0&&x<4))]:[]
  return o
 }
 // The demo page and browsers without storage keep the progress in memory only.
 function read(){
  if(typeof showcase!=='undefined'&&showcase)return clean(memory)
  try{return clean(JSON.parse(localStorage.getItem(KEY)||'null'))}catch{return clean(memory)}
 }
 function write(next){
  const v=clean({...read(),...next})
  memory=v
  if(!(typeof showcase!=='undefined'&&showcase))try{localStorage.setItem(KEY,JSON.stringify(v))}catch{}
  return v
 }
 // ---------- 纯函数（有表驱动测试） ----------
 const list=v=>Array.isArray(v)?v:[]
 // "空库"：还没有项目、同事、事项、资料、派活、随手记，也没有待确认。
 function isEmpty(st){
  if(!st||typeof st!=='object')return false
  return !list(st.projects).length&&!list(st.people).some(x=>!x.left)&&!list(st.tasks).length&&!list(st.assets).length&&
   !list(st.dispatch?.work).length&&!list(st.office?.jots).length&&!list(st.inbox).some(x=>x.status==='open')&&!list(st.practice?.lessons).length
 }
 // Shown only in the owner's own space: on an empty one, or while a walk that was started is not finished or skipped.
 function eligible(st,flags,ctx={}){
  if(ctx.showcase||ctx.space!=='private'||!st)return false
  const f=clean(flags)
  if(f.finished||f.skipped)return false
  return f.started||isEmpty(st)
 }
 // The four steps. Step 3 depends on whether chat import exists in this build; step 4 on where the page runs.
 function plan(ctx={}){
  return [
   {id:'firm',title:'所名和颜色',after:'以后每天打开，页面顶上就是你们所的名字和颜色。'},
   {id:'mates',title:'把同事加进来',after:'交代工作时写名字就能认出是谁；派出去的活记在他名下，谁还欠你东西一眼就能看到。'},
   ctx.chat?{id:'chat',title:'放进聊天记录',after:'工作台会从聊天里找出交代过的事、别人答应你的事、客户提的要求，先放进「待确认」，你点确认才算数。'}
    :{id:'first',title:'交代第一件事',after:'写一句话，人、项目、日期会自动认出来，并生成一段发给对方的消息，由你自己发出去。'},
   {id:'ai',title:'选一种 AI 用法',after:ctx.ai==='here'?'用你自己订阅的 AI（Claude、ChatGPT 等）就够了：连上以后对它说「处理工作台」，它会整理聊天、写简报、看交回。也可以开「内置 AI」（增值），在后台自动做。AI 写的都先给你看，你确认了才算数。':
    ctx.ai==='offline'?'这个单文件版本可以用「我的 AI」：要 AI 出手的地方点「复制给 AI」，再把回答贴回来。装在所里的电脑上以后，还能在「设置 → 连接我的 AI」里直接连上。':'AI 的用法要在所里那台电脑上设置。'}
  ]
 }
 // 「接下来试试」：三件事，做过的打勾；三件都做过（或老板收起）就不再出现。
 function nextItems(st){
  const lessons=list(st?.practice?.lessons).filter(x=>x.status!=='停用')
  return [
   {id:'entry',title:'交代一件事',note:'比如「蓝雀周五前把平面图给我」。',act:'oEntry',done:!!(list(st?.tasks).length||list(st?.dispatch?.work).length||list(st?.office?.jots).length)},
   {id:'lesson',title:'记一条经验',note:'比如「报价单一律发 PDF，增项单独列」。以后派活、验收时相似的事会提醒。',act:'slNote',done:lessons.some(x=>x.source?.kind!=='template')},
   {id:'starter',title:'采用一份行业模板',note:'技能库里有现成的行业做法，采用后就是你的，可以按你们的做法改。',act:'nav:9',done:lessons.some(x=>x.source?.kind==='template')}
  ]
 }
 function nextVisible(st,flags,ctx={}){
  const f=clean(flags)
  if(ctx.showcase||ctx.space!=='private'||!f.finished||f.nextHidden)return false
  return nextItems(st).some(x=>!x.done)
 }
 // ---------- 页面 ----------
 const ctxNow=()=>({showcase:typeof showcase!=='undefined'&&showcase,space:typeof space!=='undefined'?space:'demo',
  chat:typeof ChatImport!=='undefined'&&typeof ChatImport.open==='function',
  ai:typeof served!=='undefined'&&served?(typeof localSeat!=='undefined'&&localSeat?'here':'remote'):'offline'})
 const shouldShow=st=>eligible(st,read(),ctxNow())
 const say=(t,cls='')=>'<p class="obAfter '+cls+'">'+ic('sparkles')+'<span><b>这一步之后：</b>'+h(t)+'</span></p>'
 const presets=()=>typeof accentPresets!=='undefined'&&Array.isArray(accentPresets)?accentPresets:['#9c5b3c','#3a6ea5','#2f6f5e','#6b4f8a','#7a5c2e','#b04a5a']
 let pickedColor=''
 function stepBody(i,c,step){
  if(i===0){
   const now=pickedColor||brand.accent||''
   return '<label class="obField">你们所叫什么<input id="obFirm" type="text" maxlength="40" autocomplete="organization" enterkeyhint="done" placeholder="比如，青禾设计" value="'+h(brand.name||'')+'"></label>'+
   '<div class="obField"><span>主色</span><span class="setSwatches">'+presets().map(x=>'<button type="button" class="swatch" data-act="obColor:'+h(x.slice(1))+'" style="background:'+h(x)+'" aria-label="用这个颜色 '+h(x)+'" aria-pressed="'+(x===now)+'"></button>').join('')+'</span></div>'+
   say(step.after)+(c.ai==='here'?'<div class="entryRoute">'+ic('settings-2')+'<span>查图纸、检查任务表，或接入其他工具。</span>'+b('本机助手','obPrepare','link')+'</div>':'')+'<div class="obBtns">'+b('跳过','obSkip','link')+b('保存，下一步','obFirm','mainBtn','arrow-right')+'</div>'
  }
  if(i===1){
   const have=s.people.filter(x=>!x.left)
   return '<label class="obField">同事的名字<textarea id="obNames" maxlength="3000" rows="4" placeholder="青松鼠 主案&#10;蓝雀、灰鲸、橙鹿"></textarea></label>'+
   hint('一行一个，或者用逗号、顿号隔开，可以带岗位。从聊天群成员列表里复制过来也行。')+'<p id="obNamesCount" class="hint" role="status">'+(have.length?'已经有 '+have.length+' 位：'+h(have.slice(0,6).map(x=>x.name).join('、'))+(have.length>6?'…':''):'')+'</p>'+
   say(step.after)+'<div class="obBtns">'+b('跳过','obSkip','link')+(have.length?b('下一步','obNext','plain','arrow-right'):'')+b('添加','obMates','mainBtn','user-plus')+'</div>'
  }
  if(i===2){
   if(step.id==='chat')return hint('把最近一两周和同事、客户的聊天工具聊天复制出来，或者选一份往年的项目清单、员工名单。只有你自己放进来的才会被读到，工作台不会去读你手机或电脑上的聊天软件。')+
    // 所内服务版: an export tool may drop the chats into a folder every day (SPEC3 1); then it is read by itself.
    (c.ai!=='offline'?hint('如果有导出工具每天把聊天记录放进电脑上的一个文件夹，点「接上文件夹」，以后工作台每天自己去读新增的内容。'):'')+
    say(step.after)+'<div class="obBtns">'+b('跳过','obSkip','link')+b('放好了，下一步','obNext','plain','arrow-right')+(c.ai!=='offline'?b('接上文件夹','obWatch','plain','folder-open'):'')+b('放进聊天记录','obChat','mainBtn','clipboard-list')+'</div>'
   return hint('想一件这两天要交代出去的事，写一句话就行。')+say(step.after)+'<div class="obBtns">'+b('跳过','obSkip','link')+b('记好了，下一步','obNext','plain','arrow-right')+b('写一句话','obFirst','mainBtn','pencil')+'</div>'
  }
  const go=c.ai==='here'
  return (go?say(step.after):'<p class="obAfter quiet">'+ic('info')+'<span>'+h(step.after)+'</span></p>')+hint('不接也能用：交代、派活、验收、记经验都照常，只是不会自动帮你拆句子、起草消息。以后随时可以在设置里接上。')+
   '<div class="obBtns">'+(go?b('先不接','obFinish','link')+b('去选 AI 用法','obAi','mainBtn','sparkles'):b('完成','obFinish','mainBtn','check'))+'</div>'
 }
 function page(){
  const f=read(),c=ctxNow(),steps=plan(c),i=f.step
  const bar='<ol class="steps obSteps">'+steps.map((x,n)=>'<li'+(n===i?' aria-current="step"':'')+(f.done.includes(n)&&n!==i?' class="done"':'')+'><span>'+h(x.title)+'</span></li>').join('')+'</ol>'
  return '<section class="obWrap" data-key="onboard"><div class="obHead"><div class="dateLine">'+h(fmt(d)+'　星期'+wday(d).slice(1))+'</div><h1>先花两分钟，把工作台变成你们所的</h1>'+
  '<p>一共四步，每一步都能跳过。以后在「设置 → 上手引导」里可以重新打开。</p></div>'+bar+
  '<div class="obCard" data-key="ob-step-'+i+'"><small class="obNo">第 '+(i+1)+' 步，共 4 步</small><h2>'+h(steps[i].title)+'</h2>'+stepBody(i,c,steps[i])+'</div>'+
  '<div class="obFoot">'+b('以后再说，先看看首页','obSkipAll','link','arrow-right')+b('先看看示例','swap','link','eye')+'</div></section>'
 }
 function nextCard(){
  const items=nextItems(s)
  return '<section class="obNextCard" data-key="ob-next"><div class="obNextHead"><h2>接下来试试</h2>'+ib('收起','obNextHide','x')+'</div><div class="obNextList">'+
  items.map(x=>x.done?'<div class="obTry done">'+ic('circle-check')+'<span><b>'+h(x.title)+'</b><small>做过了</small></span></div>':
   '<button type="button" class="obTry" data-act="'+h(x.act)+'">'+ic('arrow-right')+'<span><b>'+h(x.title)+'</b><small>'+h(x.note)+'</small></span></button>').join('')+'</div></section>'
 }
 // Called by draw() for the home page: the walk, or the usual home with the "接下来试试" card on top.
 function home(fallback){
  if(shouldShow(s))return page()
  const html=fallback()
  if(!nextVisible(s,read(),ctxNow()))return html
  // The first screen answers "what waits for me" (SPEC 3.7): once something does, the card moves below it.
  let busy=false;try{{const c=Dispatch.home(s,d).counts;busy=c.title>0||c.inbox>0}}catch{}
  return busy?html+nextCard():nextCard()+html
 }
 function advance(from,doneIt=true){
  const f=read(),done=doneIt?[...new Set([...f.done,from])]:f.done
  if(from>=3)return finish(done)
  write({started:true,step:from+1,done});draw();window.scrollTo(0,0)
 }
 function finish(done){
  if(typeof deskUI==='function'&&deskUI())sessionStorage.removeItem('desk-tour')
  write({started:true,finished:true,done:done||read().done})
  draw();window.scrollTo(0,0)
  notice('准备好了。首页的「接下来试试」里有三件可以先做的事。')
 }
 function start(){
  if(ctxNow().showcase){if(typeof showcaseTour==='function')showcaseTour();return}
  if(typeof deskUI==='function'&&deskUI())sessionStorage.setItem('desk-tour','1')
  write({...blank(),started:true})
  if(typeof space!=='undefined'&&space!=='private'&&typeof action==='function')return action('swap')
  if(typeof navigate==='function')navigate(0);else draw()
 }
 async function act(kind,a,z,el){
  const f=read()
  switch(kind){
   case 'obColor':{
    const hex='#'+String(a||'').toLowerCase()
    ensure(/^#[0-9a-f]{6}$/.test(hex),'颜色不对')
    if(typeof accentReadable==='function'&&!accentReadable(hex).ok)return notice('这个颜色太浅，文字会看不清，换深一点的颜色。')
    pickedColor=hex
    document.querySelectorAll('.obCard .swatch').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.act==='obColor:'+hex.slice(1))))
    return
   }
   case 'obFirm':{
    const name=($('obFirm')?.value||'').trim()
    if(name||pickedColor)await brandWrite({...(name?{name}:{}),...(pickedColor?{accent:pickedColor}:{})})
    pickedColor=''
    return advance(0,!!name)
   }
   case 'obMates':{
    const text=$('obNames')?.value||''
    ensure(text.trim(),'写下至少一个名字，或者点「跳过」')
    if(typeof managerSubmit==='function')await managerSubmit('oMates','',{names:text})
    else{
     const rows=splitNames(text),taken=new Set(s.people.filter(x=>!x.left).map(x=>x.name)),fresh=rows.filter(x=>!taken.has(x.name))
     ensure(fresh.length,'这些同事都已经在名单里了')
     for(const x of fresh)await save({type:'staff',name:x.name,role:x.role||'未设岗位'})
    }
    return advance(1)
   }
   case 'obChat':
    write({started:true,done:[...new Set([...f.done,2])]})
    if(typeof ChatImport!=='undefined'&&typeof ChatImport.open==='function')return ChatImport.open()
    return notice('这个版本还不能放聊天记录。可以先点「跳过」。')
   case 'obWatch':
    write({started:true})
    return Settings.open('watch')
   case 'obFirst':
    write({started:true,done:[...new Set([...f.done,2])]})
    return captureOne()
   case 'obPrepare':return Settings.open('agent')
   case 'obAi':
    write({started:true,finished:true,done:[...new Set([...f.done,3])]})
    if(typeof Assistant!=='undefined'&&typeof Assistant.openSettings==='function')return Assistant.openSettings()
    return Settings.open('ai')
   case 'obNext':return advance(f.step,f.done.includes(f.step))
   case 'obSkip':return advance(f.step,false)
   case 'obFinish':return finish()
   case 'obSkipAll':
    if(typeof deskUI==='function'&&deskUI())sessionStorage.removeItem('desk-tour')
    write({started:true,skipped:true})
    draw();window.scrollTo(0,0)
    return notice('好的。想再走一遍，到「设置 → 上手引导」。')
   case 'obNextHide':write({nextHidden:true});return draw()
   case 'obNextShow':write({nextHidden:false});return notice('「接下来试试」已经放回首页。')
   case 'obRestart':return start()
   case 'obTour':if(typeof showcaseTour==='function')return showcaseTour();return
  }
  throw Error('请刷新后再试')
 }
 document.addEventListener('input',e=>{
  if(e.target.id!=='obNames'||!$('obNamesCount'))return
  const rows=splitNames(e.target.value),taken=new Set(s.people.filter(x=>!x.left).map(x=>x.name)),fresh=rows.filter(x=>!taken.has(x.name))
  $('obNamesCount').textContent=rows.length?'会添加 '+fresh.length+' 位'+(fresh.length?'：'+fresh.slice(0,8).map(x=>x.name).join('、')+(fresh.length>8?'…':''):'')+(rows.length>fresh.length?'。'+(rows.length-fresh.length)+' 位已经在名单里':''):''
 })
 document.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.target.id==='obFirm'){e.preventDefault();act('obFirm').catch(showError)}
 })
 // ---------- 高亮导览 ----------
 // steps: [{find:()=>Element|null, title, text, before?:()=>void|Promise, when?:()=>bool, actions?:[{label, run, main?}]}]
 // Real page elements are highlighted (no video). Esc or 跳过 ends it; ←/→ move. Reduced motion: no smooth scroll, no transitions.
 let tourNow=null
 const visible=el=>{if(!el||!el.isConnected)return false;const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden'}
 const firstVisible=(...sel)=>{for(const q of sel)for(const el of document.querySelectorAll(q))if(visible(el))return el;return null}
 function tourEnd(done){
  const t=tourNow;if(!t)return
  tourNow=null
  removeEventListener('resize',t.place);removeEventListener('scroll',t.place,true);document.removeEventListener('keydown',t.key,true)
  t.layer.remove()
  if(t.back?.isConnected)t.back.focus({preventScroll:true})
  t.opts.onEnd?.(!!done)
 }
 function tour(all,opts={}){
  tourEnd(false)
  if(typeof closeDialog==='function'&&$('dlg')?.open)closeDialog()
  const steps=all.filter(x=>!x.when||x.when())
  if(!steps.length)return
  const layer=document.createElement('div')
  layer.className='obTour'
  layer.innerHTML='<div class="obBlock"></div><div class="obRing" aria-hidden="true" hidden></div><div class="obTip" role="dialog" aria-modal="true" aria-labelledby="obTipTitle" tabindex="-1"><small class="obCount" aria-live="polite"></small><h2 id="obTipTitle"></h2><p></p><div class="obTipBtns"></div></div>'
  document.body.append(layer)
  const ring=layer.querySelector('.obRing'),tip=layer.querySelector('.obTip')
  const t={layer,opts,i:0,el:null,back:document.activeElement,raf:0}
  tourNow=t
  t.place=()=>{cancelAnimationFrame(t.raf);t.raf=requestAnimationFrame(()=>position(t,ring,tip))}
  t.key=e=>{
   if(tourNow!==t)return
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();tourEnd(false)}
   else if(e.key==='ArrowRight'&&t.i<steps.length-1){e.preventDefault();go(t.i+1)}
   else if(e.key==='ArrowLeft'&&t.i>0){e.preventDefault();go(t.i-1)}
  }
  addEventListener('resize',t.place);addEventListener('scroll',t.place,true);document.addEventListener('keydown',t.key,true)
  layer.querySelector('.obBlock').addEventListener('click',e=>e.stopPropagation())
  tip.addEventListener('click',e=>{
   const btn=e.target.closest('button[data-tour]');if(!btn)return
   e.preventDefault();e.stopPropagation()
   const k=btn.dataset.tour
   if(k==='skip'||k==='end')return tourEnd(k==='end')
   if(k==='prev')return go(t.i-1)
   if(k==='next')return go(t.i+1)
   const fn=steps[t.i].actions?.[+k]?.run
   tourEnd(false)
   if(fn)Promise.resolve().then(fn).catch(typeof showError==='function'?showError:console.error)
  })
  async function go(n){
   t.i=Math.max(0,Math.min(steps.length-1,n))
   const st=steps[t.i],mine=t.i
   try{if(st.before)await st.before()}catch(e){console.error(e)}
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
   if(tourNow!==t||t.i!==mine)return
   let el=null;try{el=st.find?.()||null}catch{}
   t.el=visible(el)?el:null
   const pinned=n=>{for(;n&&n!==document.body;n=n.parentElement)if(getComputedStyle(n).position==='fixed')return true;return false}
   if(t.el&&!pinned(t.el)){
    const r=t.el.getBoundingClientRect(),phone=matchMedia('(max-width:720px)').matches
    const top=r.top+scrollY-Math.max(12,innerHeight*(phone?.12:.2))
    if(r.top<innerHeight*.08||r.bottom>innerHeight*(phone?.55:.8))scrollTo({top:Math.max(0,top),behavior:motionOK()?'smooth':'instant'})
   }
   const last=t.i===steps.length-1
   layer.querySelector('.obCount').textContent=steps.length>1?(t.i+1)+' / '+steps.length:''
   tip.querySelector('h2').textContent=st.title||''
   tip.querySelector('p').textContent=st.text||''
   const extra=(st.actions||[]).map((x,k)=>'<button type="button" class="'+(x.main?'mainBtn':'plain')+'" data-tour="'+k+'">'+h(x.label)+'</button>').join('')
   tip.querySelector('.obTipBtns').innerHTML=(last?'':'<button type="button" class="link" data-tour="skip">跳过</button>')+'<span class="spacer"></span>'+
    (t.i?'<button type="button" class="plain" data-tour="prev">上一步</button>':'')+extra+
    (last?'<button type="button" class="mainBtn" data-tour="end">'+h(st.endLabel||'自己点点看')+'</button>':'<button type="button" class="mainBtn" data-tour="next">'+h(st.nextLabel||'下一步')+'</button>')
   layer.classList.toggle('free',!t.el)
   position(t,ring,tip)
   tip.focus({preventScroll:true})
  }
  t.go=go
  go(0)
  return t
 }
 function position(t,ring,tip){
  if(tourNow!==t)return
  const phone=matchMedia('(max-width:720px)').matches
  if(!t.el||!t.el.isConnected){ring.hidden=true;t.layer.classList.remove('up');tip.style.removeProperty('top');tip.style.removeProperty('left');return}
  const r=t.el.getBoundingClientRect(),pad=6
  ring.hidden=false
  Object.assign(ring.style,{top:(r.top-pad)+'px',left:(r.left-pad)+'px',width:(r.width+pad*2)+'px',height:(r.height+pad*2)+'px'})
  // Phones: the card docks at the bottom, or at the top when the target itself sits low (the 交代工作 button).
  t.layer.classList.toggle('up',phone&&r.top+r.height/2>innerHeight*.5)
  if(phone){tip.style.removeProperty('top');tip.style.removeProperty('left');return}
  const w=tip.offsetWidth,hgt=tip.offsetHeight,gap=14
  let top=r.bottom+pad+gap
  if(top+hgt>innerHeight-12)top=r.top-pad-gap-hgt
  // A tall target leaves no room above or below: the card sits in the lower right corner over it.
  const tall=top<12
  if(tall)top=innerHeight-hgt-16
  const left=tall?innerWidth-w-24:Math.max(12,Math.min(innerWidth-w-12,r.left+r.width/2-w/2))
  tip.style.top=top+'px';tip.style.left=left+'px'
 }
 // ---------- 设置里的「上手引导」 ----------
 if(typeof Settings!=='undefined'&&typeof Settings.register==='function')Settings.register({id:'start',title:'上手引导',order:15,
  render(st,c){
   if(c.showcase)return '<p>用页面上真实的例子，60 秒走一遍：谁还欠你东西、怎么交代、怎么验收。</p>'+setRow('导览','随时可以重看，按 Esc 或点「跳过」就能停下。',b('重看导览','obTour','mainBtn','circle-arrow-right'))
   const f=read()
   return '<p>第一次进入「我的设计所」时的四步：所名、同事、'+(ctxNow().chat?'聊天记录':'第一件事')+'、AI 用法。</p>'+
   setRow('重新走一遍',f.finished?'上次已经走完了。':f.skipped?'上次跳过了。':f.started?'还没走完。':'还没开始。',b('打开上手引导','obRestart','mainBtn','arrow-right'))+
   (f.finished&&f.nextHidden&&nextItems(s).some(x=>!x.done)?setRow('接下来试试','首页那张提示卡被收起了。',b('放回首页','obNextShow','plain','undo-2')):'')
  }})
 // After the first page is drawn: the demo page offers its tour once.
 function afterBoot(){
  if(ctxNow().showcase&&!(typeof DayView!=='undefined'&&DayView.enabled())&&typeof showcaseFirstRun==='function')try{showcaseFirstRun()}catch(e){console.error(e)}
 }
 return {start,shouldShow,home,act,afterBoot,tour,end:()=>tourEnd(false),firstVisible,isEmpty,eligible,plan,nextItems,nextVisible,clean}
})()
