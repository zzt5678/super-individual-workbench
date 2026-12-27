// Compiled only into the isolated, disposable public demonstration.
// The 重看导览 button: what this is, in one line, then one main road (the tour) and a few places to look around (BOSS-7, BOSS-19).
function showcaseGuide(){
 openBox('这是给老板用的工作台','<p class="demoPitch">谁还欠你东西、什么等你处理，打开就能看到。交代一句话，收回来点一下验收，退回的原因会记成经验。</p>'+
 b('看 60 秒导览','obTour','hit','circle-arrow-right')+
 b('派一项工作，扮一回员工交回','txQueue:avail','hit','send')+
 b('看项目和交付过的案例','nav:1','hit','folder-kanban')+
 b('看公司的经验和做法','slLibrary','hit','message-circle')+
 hint('示例是一家虚构的设计所，人名、项目都是编的，随便点。刷新页面就恢复原样，请不要填真实客户的资料。正式使用时，工作台装在你自己的电脑上，还会有一位内置助手替你查和办。')+
 toolsBar(b('恢复成刚打开的样子','demoReset','plain','refresh-cw')))
}
// 60-second tour on real elements of the demo home page. Each step points at something the visitor can click afterwards.
const showcaseChat='12月18日 上午10:02\n青松鼠：客户说餐厅别用深色木饰面，想要浅一点\n我：好，周五前出一版浅色的给我看\n蓝雀：主卧衣柜的五金样品我明天带去工地\n橙鹿：光影庭院的效果图下周一能交'
function showcaseTour(){
 const toHome=()=>{if(view!==0||project)navigate(0)}
 const find=Onboarding.firstVisible
 const chat=()=>typeof ChatImport!=='undefined'&&typeof ChatImport.open==='function'
 Onboarding.tour([
  {before:toHome,title:'60 秒看懂这个工作台',text:'这是一家虚构设计所的首页。下面带你看老板每天最常做的几件事，指到的都是页面上真的按钮，看完可以自己点。',nextLabel:'开始'},
  {before:toHome,find:()=>find('.dyFollowLink[data-act="oList:owed"]','.dyFocus'),title:'谁还欠我东西',text:'「等交回」里是派出去还没交回的活，聊天里别人答应了还没给的也在：谁、哪件事、过了几天。点进去按「催一下」会帮你写好催的话，你复制了自己发。'},
  {before:toHome,find:()=>find('.dyActions [data-act="oEntry"]'),title:'一句话交代',text:'写一句「灰鲸明天把光影庭院的餐厅图给我」，人、项目、日期会自动认出来，再生成一段发给他的消息。',
   actions:[{label:'试一句',run:()=>captureOne('','','','灰鲸明天把光影庭院的餐厅图给我')}]},
  {before:toHome,find:()=>find('.dyFocusList .dyRow:has(.isReview)','.dyFocusList .dyRow'),title:'交回与验收',text:'员工交回来的东西标着「待验收」。点开看一眼，按「验收通过」就记进项目和他的记录；点错了可以撤回。'},
  {before:toHome,find:()=>find('.dyFocusList .dyRow:has(.isReview)','.dyFocusList .dyRow'),title:'退回，就是在攒经验',text:'不满意就退回，写一句哪里要改。改好验收后，「上次为什么改」会自动记成一条经验，下次派类似的活会提醒。'},
  {when:chat,before:toHome,find:()=>find('.dyActions [data-act="oEntry"]'),title:'粘贴一段聊天记录',text:'把聊天工具里的一段聊天贴进来，工作台会找出里面交代的事、别人答应你的事，先放进「待确认」，不会直接改任何记录。',
   actions:[{label:'试一段示例聊天',run:()=>ChatImport.open(showcaseChat)}]},
  {when:()=>!!find('.dyBanner'),before:toHome,find:()=>find('.dyBanner'),title:'待确认',text:'从聊天记录、AI 和你接入的助手那里整理出来的提议都排在这里。每条写清楚将会发生什么、原话是什么，你点确认才生效。'},
  {when:()=>!find('.dyBanner'),before:toHome,title:'待确认',text:'从聊天记录、AI 和你接入的助手那里整理出来的提议，会在首页的「待我处理」里出现一行「有几条提议待确认」。每条写清楚将会发生什么、原话是什么，你点确认才生效。'},
  {before:toHome,title:'就这些',text:'这些都是编的例子，可以随便点。正式使用时，工作台装在你自己的电脑上，还会有一位内置助手替你查和办，资料只放在那里。想重看，到「设置」里点「重看导览」。',endLabel:'自己点点看'}
 ])
}
// First visit only (kept in this browser when it allows); a browser without storage shows it on every visit.
function showcaseFirstRun(){
 let seen=false
 try{seen=localStorage.getItem('studio.tour.v1')==='seen';localStorage.setItem('studio.tour.v1','seen')}catch{}
 if(!seen)showcaseTour()
}
function showcaseReset(){
 openBox('恢复初始演示',hint('刚才试填的内容会清空，回到刚打开时的样子。别人看到的演示不受影响。'),'demoRestart','恢复演示')
}
function previewReceipt(id){
 const record=assignment(id)
 ensure(showcase&&D.canReceive(record,d),'这份回单现在不能填写。')
 const seed=D.exposed(record)
 closeDialog()
 const overlay=document.createElement('dialog')
 overlay.setAttribute('aria-label','模拟员工填写')
 overlay.id='employeeDemo'
 overlay.innerHTML='<div class="demoTop"><button type="button" id="backToOwner">'+ic('arrow-left')+'返回老板视角</button><span>员工视角 · 演示</span></div>'+ticketMarkup
 let received=false
 document.body.append(overlay)
 overlay.querySelector('#backToOwner').onclick=()=>overlay.close()
 overlay.addEventListener('close',()=>{
  overlay.remove()
  if(received){deskNav('review');ownerToast('回单已交回，等你核对',b('看回复','txDetail:'+id))}
  else workCard(id)
 },{once:true})
 overlay.showModal()
 operateTicket(seed,overlay,async(reply,file,list=[])=>{
  const item=assignment(id)
  ensure(!received&&D.canReceive(item,d)&&reply.code===D.code(item),'当前回单已失效。')
  const body=D.response(item.kind,reply)
  if(list.length){body.files=[];for(const x of list)body.files.push({id:await storeFile(x.file),name:x.file.name,...(x.thumb?{thumb:await storeFile(x.thumb)}:{})})}
  else if(file){body.file=await storeFile(file);body.filename=file.name}
  await save({type:'d-reply',id,code:reply.code,...body},null,'preview')
  received=true
  overlay.querySelector('#backToOwner').innerHTML=ic('arrow-left')+'回老板端验收'
  overlay.scrollTop=0
 })
 installDemoExample(overlay,record)
}


// The visitor can play both sides on one device. No typing or external messaging is required.
function demoNextStep(record){
 return '<section class="demoNext"><div><b>下一步，看看员工怎么回复</b><p>可以填入示例，再回老板端验收。</p></div>'+
 b('模拟员工填写','demoReceipt:'+record.id,'mainBtn','users-round')+'</section>'
}
const demoExamples={
 note_sample_view:{
  normal:{result:'客户知道餐桌变大了，但没看出六个座位分别放在哪里。',next:'把新旧平面并排，标上六个座位和通道净宽。客户看过对比图后确认了布局。',proof:'对照餐区平面图 v02 与 v03。'},
  blocked:{result:'旧版图只剩截图，尺寸标注不完整。',next:'请主案补一份带原尺寸的平面图，再核对通道。'}
 },
 asset_a9:{
  normal:{name:'弧形沙发组合 v03',result:'保留分段弧度和布料参数。复用前先核对转角净宽，布料颜色以实际样板为准。',proof:'弧线公寓交付目录 / 客厅 / 沙发组合 v03.blend'},
  blocked:{result:'找到了渲染图，没法确认配套模型是哪一版。',next:'请主案确认交付清单中的模型编号。'}
 },
 note_sample_revision:{
  normal:{issue:'每次改色都换了相机曝光，客户没法直接比较材质。',result:'固定机位、光源和曝光，先交一张同条件的三色对比图。确定方向后再出整套效果图。',edge:'照明方案有调整时，先重新确认参照图。'},
  blocked:{result:'改稿前后的灯光参数没有记录，没法单独比较材质。',next:'需要上次交付的场景原件，先恢复原来的灯光。'}
 }
}
function installDemoExample(root,record){
 const sample=Object.hasOwn(demoExamples,record.source)?demoExamples[record.source]:null
 const form=root.querySelector('#ticketForm')
 if(!sample||!form||record.round!==1)return
 const controls=document.createElement('div')
 controls.className='demoExample'
 controls.innerHTML='<span role="status">可以直接试用虚构回复</span><button type="button">'+ic('file-text')+'填入示例</button>'
 form.querySelector('#fields').before(controls)
 const button=controls.querySelector('button'),status=controls.querySelector('[role=status]')
 function active(){return form.querySelector('#problem').getAttribute('aria-pressed')==='true'?sample.blocked:sample.normal}
 function emptyFields(){return [...form.querySelectorAll('#fields textarea')].filter(el=>!el.value.trim()&&active()[el.name])}
 function sync(){
  const free=emptyFields().length
  button.disabled=!free
  status.textContent=free?'只补空白项，可直接修改':'已填好，核对后交回'
 }
 button.onclick=()=>{
  const data=active()
  for(const el of emptyFields()){
   el.value=data[el.name];el.dispatchEvent(new Event('input',{bubbles:true}))
  }
  sync()
  if(!button.disabled)return
  const box=form.querySelector('#primary')
  if(box.getBoundingClientRect().bottom>innerHeight)box.scrollIntoView({block:'end',behavior:formTransitionOK()?'smooth':'instant'})
 }
 form.addEventListener('input',sync)
 form.querySelector('.ticketSwitch').addEventListener('click',sync)
 sync()
}
