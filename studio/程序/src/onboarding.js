// 上手引导。两件事：
// 1. 真实空间第一次打开、还是空库时，首页换成一张卡：公司叫什么、做哪一行、怎么称呼你。填完直接到助手那里，
//    没激活的话先在那里填激活码（assistant.js 的同一张卡），第一句话已经写好在输入框里。设置里的「上手引导」可以重新打开。
//    之后首页最下面给一张「接下来试试」卡，三件都做过就消失。
// 2. Onboarding.tour(steps)：用页面上真实的元素做高亮导览（演示页的 60 秒导览在 showcase.js 里定义步骤）。
// 全局名：Onboarding.start()、Onboarding.shouldShow(state)、Onboarding.home(fallback)、Onboarding.act(kind,a,z,el)、
// Onboarding.afterBoot()、Onboarding.tour(steps,opts)。
const Onboarding=(()=>{
 const KEY='studio.onboard.v1'
 let memory=null
 const blank=()=>({started:false,finished:false,skipped:false,nextHidden:false})
 function clean(v){
  const o=blank()
  if(v&&typeof v==='object')for(const k of Object.keys(o))o[k]=v[k]===true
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
 // "空库"：还没有项目、同事、事项、资料、派活、随手记、日程和台账，也没有待确认，公司档案里也没写做哪一行。
 function isEmpty(st){
  if(!st||typeof st!=='object')return false
  const co=st.company||{}
  return !list(st.projects).length&&!list(st.people).some(x=>!x.left)&&!list(st.tasks).length&&!list(st.assets).length&&
   !list(st.dispatch?.work).length&&!list(st.office?.jots).length&&!list(st.inbox).some(x=>x.status==='open')&&!list(st.practice?.lessons).length&&
   !list(co.events).length&&!list(co.entries).length&&!list(co.ledgers).length&&!list(co.packs).length&&!co.profile?.industry
 }
 // Shown only in the owner's own space: on an empty one, or while a walk that was started is not finished or skipped.
 function eligible(st,flags,ctx={}){
  if(ctx.showcase||ctx.space!=='private'||!st)return false
  const f=clean(flags)
  if(f.finished||f.skipped)return false
  return f.started||isEmpty(st)
 }
 // The trades to choose from: packs made for one, the general one goes in by itself.
 const trades=items=>list(items).filter(x=>x&&x.id&&x.name&&!x.base).slice(0,12)
 // The trade of what is typed: its name, or the keyword that says most (「面包店」 is 餐饮). Follows match() in
 // brain/packs.mjs, which picks the words of the pages, so the box that is ticked here and those words agree.
 function tradeOf(text,packs){
  const same=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'')
  for(const v of same(text).split(/[，。；、,.;!?\uff01？\/]+/).filter(Boolean)){
   let best=null,top=0
   for(const x of list(packs))for(const w of [x.name,...list(x.industries)]){
    const k=same(w),at=v.lastIndexOf(k);if(!k||at<0||/^[a-z]+$/.test(k)&&(/[a-z]/.test(v[at-1]||'')||/[a-z]/.test(v[at+k.length]||'')))continue
    const score=v===k?99:k.length*2+(at+k.length)/v.length
    if(score>top){top=score;best=x}
   }
   if(best)return best
  }
  return null
 }
 // What a pack puts into the records, in words: 3 本台账、6 条经验
 const brings=c=>[[c?.ledgers,' 本台账'],[c?.lessons,' 条经验'],[c?.playbooks,' 套做法'],[c?.routines,' 件定时的事']].filter(([n])=>n>0).slice(0,3).map(([n,w])=>n+w).join('、')
 // The first sentence, ready to send. It asks for questions, so somebody who does not know what to type still gets going.
 const firstWords=(name,industry)=>'我们是'+(name||'一家小公司')+(industry?'，做'+industry+'的':'')+'。先问我几个问题，把公司的情况记下来，再说说你能帮我做什么。'
 // 「接下来试试」：三件事，做过的打勾；三件都做过（或老板收起）就不再出现。
 function nextItems(st){
  const lessons=list(st?.practice?.lessons).filter(x=>x.status!=='停用')
  return [
   {id:'entry',title:'交代一件事',note:'比如「小林周五前把报价给我」。',act:'oEntry',done:!!(list(st?.tasks).length||list(st?.dispatch?.work).length||list(st?.office?.jots).length)},
   {id:'lesson',title:'记一条经验',note:'比如「报价单一律发 PDF，写明有效期」。以后派活、验收时相似的事会提醒。',act:'slNote',done:lessons.some(x=>!['template','pack'].includes(x.source?.kind))},
   {id:'starter',title:'看看现成的经验',note:'经验库里有现成的行业做法，采用后就是你的，可以按自己的习惯改。',act:'nav:9',done:lessons.some(x=>x.source?.kind==='template')}
  ]
 }
 function nextVisible(st,flags,ctx={}){
  const f=clean(flags)
  if(ctx.showcase||ctx.space!=='private'||!f.finished||f.nextHidden)return false
  return nextItems(st).some(x=>!x.done)
 }
 // ---------- 页面 ----------
 const ctxNow=()=>({showcase:typeof showcase!=='undefined'&&showcase,space:typeof space!=='undefined'?space:'demo'})
 // Name and packs are settings of the computer: a paired phone may not change them, so it is not asked.
 const onPhone=()=>served&&localSeat&&typeof ChatKit!=='undefined'&&typeof location!=='undefined'&&!ChatKit.isHere(location.hostname)
 const shouldShow=st=>!onPhone()&&eligible(st,read(),ctxNow())
 // The name for the owner and the trade packs are kept by the computer the workbench runs on.
 const here=()=>served&&localSeat
 // What is typed survives a redraw of the page: every draw() builds this card again.
 let form={name:null,industry:'',address:'',pack:'',with:true},packs=null,packsWait=false,busy=''
 function loadPacks(){
  if(!here()||packs||packsWait)return
  packsWait=true
  api('brain/packs').then(v=>{packs=trades(v.items);fill()},()=>{packs=[]}).finally(()=>{packsWait=false})
 }
 const chosen=()=>list(packs).find(x=>x.id===form.pack)
 function choices(){
  if(!packs?.length)return ''
  return '<span class="obTrades" role="group" aria-label="常见的行业">'+packs.map(x=>'<button type="button" class="obTrade" data-act="obTrade:'+h(x.id)+'" aria-pressed="'+(form.pack===x.id)+'">'+h(x.name)+'</button>').join('')+'</span>'
 }
 function packLine(){
  const x=chosen(),what=x&&brings(x.counts)
  return what?'<label class="tick"><input type="checkbox" id="obWith"'+(form.with?' checked':'')+'><span>同时放进这一行常用的 '+h(what)+'，以后可以改，也可以撤回</span></label>':''
 }
 function fill(){
  const a=$('obTrades'),z=$('obPack');if(!a||!z)return
  const at=document.activeElement?.getAttribute?.('data-act')
  if(packs?.length)$('obIndustry').placeholder='选一个，或者自己写'
  a.innerHTML=choices();z.innerHTML=packLine()
  if(at?.startsWith('obTrade:'))a.querySelector('[data-act="'+CSS.escape(at)+'"]')?.focus({preventScroll:true})
 }
 function page(){
  loadPacks()
  if(form.name===null)form.name=brand.name||''
  if(!form.address&&globalThis.ownerAddress)form.address=globalThis.ownerAddress
  if(!form.industry&&s.company?.profile?.industry)form.industry=s.company.profile.industry
  const input=(id,label,value,sample,max,extra='')=>'<label class="obField">'+label+'<input id="'+id+'" type="text" maxlength="'+max+'" autocomplete="off" enterkeyhint="next" placeholder="'+h(sample)+'" value="'+h(value)+'"'+extra+'></label>'
  return '<section class="obWrap" data-key="onboard"><div class="obHead"><h1>先认识一下</h1><p>'+(served?'填好以后，助手就知道你是谁、该用什么说法。':'填好以后，这里就是你自己的工作台。')+'以后在设置里都能改。</p></div>'+
  '<div class="obCard" data-key="ob-card">'+
   input('obFirm','公司或店叫什么',form.name,'例如，老街面馆',40)+
   '<div class="obPick">'+input('obIndustry','做哪一行',form.industry,packs?.length?'选一个，或者自己写':'例如，餐饮、汽车维修',60)+'<div id="obTrades">'+choices()+'</div><div id="obPack">'+packLine()+'</div></div>'+
   (here()?input('obAddress','助手怎么称呼你',form.address,'例如，陈姐',14):'')+
   '<div class="obBtns">'+b('先跳过','obSkipAll','link')+b(busy||(served?'好了，去见助手':'好了，开始用'),'obBegin','mainBtn','arrow-right',busy?'disabled':'')+'</div></div>'+
  '<div class="obFoot">'+b('先看看示例（一家设计公司的）','swap','link','eye')+'</div></section>'
 }
 function nextCard(){
  const items=nextItems(s)
  return '<section class="obNextCard" data-key="ob-next"><div class="obNextHead"><h2>接下来试试</h2>'+ib('收起','obNextHide','x')+'</div><div class="obNextList">'+
  items.map(x=>x.done?'<div class="obTry done">'+ic('circle-check')+'<span><b>'+h(x.title)+'</b><small>做过了</small></span></div>':
   '<button type="button" class="obTry" data-act="'+h(x.act)+'">'+ic('arrow-right')+'<span><b>'+h(x.title)+'</b><small>'+h(x.note)+'</small></span></button>').join('')+'</div></section>'
 }
 // Called by draw() for the home page: the card, or the usual home with 「接下来试试」 at its end.
 function home(fallback){
  if(shouldShow(s))return page()
  return fallback()+(nextVisible(s,read(),ctxNow())?nextCard():'')
 }
 function start(){
  if(ctxNow().showcase){if(typeof showcaseTour==='function')showcaseTour();return}
  form={name:null,industry:'',address:'',pack:'',with:true}
  write({...blank(),started:true})
  if(typeof space!=='undefined'&&space!=='private'&&typeof action==='function')return action('swap')
  if(typeof navigate==='function')navigate(0);else draw()
 }
 async function begin(){
  if(busy)return
  const name=form.name.trim(),industry=form.industry.trim(),address=form.address.trim(),pack=form.with?chosen():null
  if(!name){$('obFirm')?.focus();throw Error('先写公司或店的名字')}
  // Started now, so a reload in the middle comes back to this card instead of losing it.
  write({started:true})
  busy='正在准备…';draw()
  let missed=''
  try{
   await brandWrite({name})
   if(industry&&industry!==(s.company?.profile?.industry||''))await save({type:'c-profile',set:{industry}})
   if(here()){
    if(address)try{await api('brain/prefs',{address})}catch(e){missed='称呼没有存上：'+e.message}
    if(pack&&!pack.installed)try{await api('brain/packs',{op:'install',id:pack.id});await syncWork('quiet')}catch(e){missed='这一行的台账和经验没有放进来：'+e.message}
   }
  }catch(e){busy='';draw();throw e}
  busy=''
  write({started:true,finished:true})
  view=0;project='';draw();window.scrollTo(0,0)
  if(missed)notice(missed+'。以后在设置里可以再试。')
  // The single file has no assistant to go to: the home page is the start there.
  if(!served||typeof BossChat==='undefined')return
  await BossChat.refresh().catch(()=>{})
  BossChat.open({text:firstWords(name,industry),gate:true})
 }
 async function act(kind,a){
  switch(kind){
   case 'obTrade':{
    const x=list(packs).find(p=>p.id===a);if(!x)return
    const off=form.pack===a
    form.pack=off?'':a;form.industry=off?'':x.name
    const n=$('obIndustry');if(n)n.value=form.industry
    return fill()
   }
   case 'obBegin':return begin()
   case 'obSkipAll':
    write({started:true,skipped:true})
    draw();window.scrollTo(0,0)
    return notice('好的。想再填，到「设置 → 上手引导」。')
   case 'obNextHide':write({nextHidden:true});return draw()
   case 'obNextShow':write({nextHidden:false});return notice('「接下来试试」已经放回首页。')
   case 'obRestart':return start()
   case 'obTour':if(typeof showcaseTour==='function')return showcaseTour();return
  }
  throw Error('刷新页面再试一次')
 }
 const fields={obFirm:'name',obIndustry:'industry',obAddress:'address'}
 document.addEventListener('input',e=>{
  const k=fields[e.target.id]
  if(e.target.id==='obWith')form.with=e.target.checked
  if(!k)return
  form[k]=e.target.value
  // Typing a trade chooses its pack, in whatever words; the line with the tick shows what comes with it. No match: no pack.
  if(k==='industry'){const hit=tradeOf(e.target.value,packs);if((hit?.id||'')!==form.pack){form.pack=hit?.id||'';fill()}}
 })
 document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||e.isComposing||e.keyCode===229||!fields[e.target.id])return
  e.preventDefault()
  const all=[...document.querySelectorAll('.obCard .obField input')],next=all[all.indexOf(e.target)+1]
  if(next)next.focus();else act('obBegin').catch(showError)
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
   return '<p>第一次打开时填的三样：公司叫什么、做哪一行、助手怎么称呼你。</p>'+
   setRow('重新填一遍',f.finished?'上次已经填好了。':f.skipped?'上次跳过了。':f.started?'还没填完。':'还没开始。',b('打开上手引导','obRestart','mainBtn','arrow-right'))+
   (f.finished&&f.nextHidden&&nextItems(s).some(x=>!x.done)?setRow('接下来试试','首页那张提示卡被收起了。',b('放回首页','obNextShow','plain','undo-2')):'')
  }})
 // After the first page is drawn: the demo page offers its tour once.
 function afterBoot(){
  if(ctxNow().showcase&&typeof showcaseFirstRun==='function')try{showcaseFirstRun()}catch(e){console.error(e)}
 }
 return {start,shouldShow,home,act,afterBoot,tour,end:()=>tourEnd(false),firstVisible,isEmpty,eligible,nextItems,nextVisible,clean,trades,tradeOf,brings,firstWords}
})()
