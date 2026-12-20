// Compiled only into the isolated, disposable public demonstration.
function showcaseGuide(){
 openBox('体验设计所工作台',formNote('当前是虚构案例。操作只在这个标签页生效，刷新即重置。请勿填写客户资料。','info')+
 b('派一项工作，试试员工回单','txQueue:avail','hit','send')+
 b('查看项目和交付案例','nav:1','hit','folder-kanban')+
 b('查看团队工作','nav:3','hit','users-round')+
 b('试算专业技能','slLibrary','hit','sparkles')+
 hint('演示不连接真实微信、客户系统或外部 AI。可试用预置数据和本地功能。')+
 toolsBar(b('恢复初始演示','demoReset','plain','refresh-cw')))
}
function showcaseReset(){
 openBox('恢复初始演示',hint('本标签页里刚才试填的内容会清空。其他访客和正式数据都不受影响。'),'demoRestart','恢复演示')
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
 operateTicket(seed,overlay,async(reply,file)=>{
  const item=assignment(id)
  ensure(!received&&D.canReceive(item,d)&&reply.code===D.code(item),'当前回单已失效。')
  const body=D.response(item.kind,reply)
  if(file){body.file=await storeFile(file);body.filename=file.name}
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
  normal:{name:'弧形沙发组合 v03',result:'保留分段弧度和布料参数。复用前先核对转角净宽，布料颜色以实际样板为准。',proof:'梧桐公馆交付目录 / 客厅 / 沙发组合 v03.blend'},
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
