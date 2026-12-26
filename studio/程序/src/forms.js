// Common dialog shell and input behaviours. The original controls remain the source of truth.
const formSection=(title,icon,markup,summary='')=>'<section class="formSection" data-section="'+h(title)+'" aria-label="'+h(title)+'"><div class="formSectionHead"><span>'+ic(icon)+'</span><h3>'+h(title)+'</h3>'+(summary?'<small>'+h(summary)+'</small>':'')+'</div>'+markup+'</section>'
const formNote=(text,icon='info')=>'<div class="formNote">'+ic(icon)+'<span>'+h(text)+'</span></div>'
const formFold=(title,content,icon='settings-2',open=false)=>'<details class="formFold" '+(open?'open':'')+'><summary>'+ic(icon)+'<span>'+h(title)+'</span></summary><div class="foldBody">'+content+'</div></details>'
const fieldExamples={
 'oProject.name':'例如，格栅茶室', 'project.name':'例如，格栅茶室','project.size':'如 120','project.style':'例如，自然原木、暖灰色调',
 'project.brief':'空间怎么用？有哪些尺寸、动线或现场条件需要保留？','project.palette':'例如，白橡木、亚麻，尽量保留侧窗柔光','project.next':'例如，周五前确认餐区平面',
 'oProject.brief':'例如，保留窗外的树景，一家六口能围桌用餐','staff.name':'填写常用姓名或工作昵称','staff.role':'例如，主案设计师、项目经理',
 'oAsset.body':'例如，柜体颜色以现场签样为准，效果图只用作参考。','oAsset.title':'留空时使用文件名或第一句内容','oAsset.room':'例如，客餐厅','oAsset.avoid':'例如，换项目时需要重新核对尺寸和版权。',
 'txFeedback.body':'粘贴一句原话，或简短记下具体遇到的问题。','txAssign.body':'写清要做的事、交付内容和注意事项。','txAssign.title':'一句话说明这次要解决的问题','txImport.reply':'把员工发来的回复粘贴到这里，有回单编号会自动匹配。','txBack.body':'指出要修改的位置和交回时需要补充的内容。',
 'oResult.body':'例如，复尺完成，已确认柜门改用移门。也可以只附文件。','oDone.body':'写下最终决定，方便以后回看。','oUpdate.body':'现在进展如何？还有什么需要协调？','oReturn.body':'告诉对方需要修改的地方，或补充一份什么资料。',
 'oBrief.goal':'例如，复核餐桌和柜门的使用空间，给出两套调整思路。','slComment.fix':'说说实际采用的做法，或遇到的一个具体问题。','slApply.goal':'说说当前项目需要解决的问题。',
 'skQuote.text':'问题：当时发生了什么\n修改：做了哪些调整\n结果：最后采用了哪一版\n反例：什么情况不能照搬',
 'skQuick.fix':'例如，核对出了开柜冲突，但需要补画开启轨迹。','skCreate.title':'例如，柜门与就座空间核对','skCreate.match':'餐桌落位、开柜冲突','skCreate.exclude':'只看配色、风格灵感','skCreate.method':'列出判断的依据、具体步骤和需要复核的条件。','skCreate.trigger':'描述适用的业务场景和必要条件。','skCreate.guard':'说明不能套用的情况，或信息不足时应如何处理。','skCreate.verify':'完成后，用什么依据判断结果是否可用？','skCreate.reason':'根据哪次经历做了哪些调整？',
 'skPast.name':'例如，双厅住宅','skPast.style':'例如，浅木色与自然织物','skPast.summary':'记录这次交付中，团队最值得保留的一条做法。','skRecord.problem':'一句话说明当时要解决的问题。','skRecord.fix':'为什么改？具体改了哪一处？','skRecord.result':'最终用了什么方案，哪些地方还需核实？','skRecord.edge':'例如，门扇和座椅错开时，需要另外核对。','skRecord.locator':'例如，现场复尺单 A17 / 第 3 页',
 'asset.path':'只登记位置，不读取外部目录','asset.room':'例如，客厅','asset.title':'例如，双柱胡桃木长桌','asset.body':'写下可以借鉴的设计决定和理由。','asset.avoid':'哪些条件变化后需要重新确认？','asset.colors':'例如 #E1D2B9 #5A473B','asset.ver':'例如 03',
 'answer.answer':'粘贴 AI 的完整回复，保存后仍可核对。','note.body':'例如，客户已确认哑光样板，现场复核时间另约。','skVerify.verified':'填写实际核实人的姓名','skVerify.verifiedResult':'写下已经核实的实际结果。','task.title':'一句话说明这次交付','task.description':'说明要求、参考和完成标准。'
}
const visualKind=(title,key)=>{
 if(/^(?:staff|members|groups|skTransfer)$/.test(key)||!key&&/员工|成员|离岗|岗位/.test(title))return 'users-round'
 if(/^(?:txAssign|task|oEntry|txTransfer)$/.test(key)||!key&&/交给|派活消息|发给/.test(title))return 'send'
 if(/(?:Feedback|Comment|Quick|Reply)/.test(key)||/反馈|意见/.test(title))return 'notebook-pen'
 if(/^(?:oAsset|asset|link|bundle|unlink)/.test(key)||!key&&/资料|原件|图纸/.test(title))return 'folder-open'
 if(/^(?:project|oProject|skPast|deliver|reopen)$/.test(key)||!key&&/项目/.test(title))return 'folder-kanban'
 if(/^(?:job|oBrief|model|answer|sl|sk)/.test(key)||!key&&/技能|试用|做法/.test(title))return 'sparkles'
 if(/撤回|移除|停用|暂停|删除/.test(title))return 'circle-alert'
 if(/设置|工具|接入/.test(title))return 'settings-2'
 if(/搜索/.test(title))return 'search'
 if(/回单|验收|交付|核对|修改/.test(title))return 'clipboard-check'
 if(/每日|约定|日期|跟进/.test(title))return 'calendar-days'
 return 'file-text'
}
function formHeading(title,key){
 const glyph=visualKind(title,key)
 const tone=/users-round|folder-kanban|clipboard-check/.test(glyph)?'sage':/file-text|folder-open|calendar-days/.test(glyph)?'slate':'earth'
 return '<div class="dialogHeading"><span class="dialogGlyph '+tone+'">'+ic(glyph)+'</span><h2>'+h(title)+'</h2></div>'
}
function commitValue(el,value){
 if(el.value===value)return
 el.value=value
 el.dispatchEvent(new Event('input',{bubbles:true}))
 if(el.isConnected)el.dispatchEvent(new Event('change',{bubbles:true}))
}
function choiceSet(el,ctx,options,style=''){
 const group=document.createElement('div')
 group.className='choiceSet '+style;group.setAttribute('role','radiogroup');group.setAttribute('aria-label',ctx.caption)
 ctx.shell.hidden=true;ctx.box.classList.add('hasChoices');ctx.shell.after(group)
 const items=[...el.options].map((o,i)=>{
  const token=options[o.value]||[],label=token[0]||o.textContent
  const button=document.createElement('button')
  button.type='button';button.setAttribute('role','radio');button.disabled=o.disabled
  button.innerHTML=(token[1]?ic(token[1]):'')+'<span>'+h(label)+'</span>'
  button.addEventListener('click',()=>commitValue(el,o.value))
  button.addEventListener('keydown',e=>{
   const n={ArrowRight:1,ArrowLeft:-1,ArrowUp:-1,ArrowDown:1}[e.key]
   if(!n)return
   e.preventDefault();const next=items[(i+n+items.length)%items.length]
   next.focus();next.click()
  })
  group.append(button);return button
 })
 const sync=()=>items.forEach((button,i)=>{const on=el.selectedIndex===i;button.setAttribute('aria-checked',String(on));button.tabIndex=on?0:-1})
 el.addEventListener('change',sync);sync()
}
function dateOptions(el,ctx,make){
 const row=make('div','quickDates')
 const update=()=>{
  for(const b of row.children){
   const date=b.dataset.day
   b.disabled=!!date&&(!!el.min&&date<el.min||!!el.max&&date>el.max)
   b.setAttribute('aria-pressed',String(el.value===date))
  }
 }
 for(const [n,label] of [[0,'今天'],[1,'明天'],[3,'三天后']]){
  const btn=make('button','',label)
  btn.type='button';btn.dataset.day=shift(d,n)
  btn.setAttribute('aria-label',ctx.caption+'设为'+label)
  btn.addEventListener('click',()=>commitValue(el,btn.dataset.day))
  row.append(btn)
 }
 ctx.shell.after(row);ctx.syncDate=update
 el.addEventListener('change',update)
 queueMicrotask(update)
}
// General workspaces share the form renderer. Use a business example only in
// the assistant edition so design studios and historical data keep their vocabulary.
function fieldExample(key){
 const prefs=typeof deskUI==='function'&&deskUI()&&globalThis.deskPrefs
 if(!prefs||prefs.library==='设计库')return fieldExamples[key]
 if(key==='oProject.name'||key==='project.name')return prefs.project==='工单'?'例如，周一到店检查':prefs.project==='订单'?'例如，周五客户补货':'例如，新店开业'
 return ({
  'oProject.brief':'客户的要求、时间和交付标准','project.brief':'客户要求和现场情况','project.next':'例如，周五前确认报价',
  'staff.role':'例如，店长、客户经理','oAsset.body':'写下内容或注意事项','oAsset.room':'例如，前台','oAsset.avoid':'例如，更换客户前先确认使用范围',
  'oResult.body':'写下本次处理结果，也可以只附文件。','oBrief.goal':'这次需要解决什么问题？',
  'skQuick.fix':'写下有效做法和仍需改进的地方','skCreate.title':'例如，客户回访','skCreate.match':'回访、售后','skCreate.exclude':'例如，已取消的订单',
  'skPast.name':'例如，春节前备货','note.body':'例如，客户已确认报价，周五再联系。'
 })[key]??fieldExamples[key]
}
function decorateField(el,ctx,make,icon){
 const form=el.form,key=form.dataset.form?.split(':')[0]||'',name=el.name
 const sample=fieldExample(key+'.'+name)
 if(sample&&!el.placeholder)el.placeholder=sample
 if(/^mm_/.test(name)&&el.tagName==='INPUT'){el.placeholder='输入数值';el.inputMode='decimal'}
 if(el.type==='number'&&name==='size')el.inputMode='decimal'
 const isOwner=['who','targetPerson','owner'].includes(name)
 const isProject=['project','pid','target'].includes(name)
 if(el.tagName==='SELECT'){
  if(el.options[0]?.value===''&&/^请选/.test(el.options[0]?.textContent||'')&&['txAssign','skQuick','skRecord','slComment','skStartPattern'].includes(key))el.required=true
  if(key==='project'&&name==='art'){
   choiceSet(el,ctx,{},'coverChoices')
   ;[...ctx.box.querySelectorAll('.coverChoices button')].forEach((button,i)=>button.insertAdjacentHTML('afterbegin',photo(i)+ic('circle-check')))
   return
  }
  if((key==='txAssign'||key==='txFeedback')&&name==='kind'){
   choiceSet(el,ctx,key==='txAssign'?{task:['工作结果','clipboard-check'],feedback:['客户反馈','notebook-pen'],improve:['改进建议','refresh-cw'],asset:['整理资料','layers']}:{},key==='txAssign'?'assignTypes':'feedbackTypes')
   return
  }
  if(isOwner||isProject)ctx.shell.prepend(icon(make('span','wLead'),isOwner?'person':'folder'))
  if(!el.multiple)studioPicker.attach(el,ctx)
 }
 if(el.type==='date'&&['due','follow'].includes(name)&&['txAssign','oEntry','task','skRecord','skQuick','progress'].includes(key))dateOptions(el,ctx,make)
 if(key==='staff'&&el.type==='text'&&['name','role'].includes(name))ctx.shell.prepend(icon(make('span','wLead'),name==='name'?'person':'briefcase'))
 if(key==='oEntry'&&name==='body'||key==='txFeedback'&&name==='body')ctx.box.classList.add('primaryText')
 if(name==='picture'&&key==='staff')ctx.box.classList.add('avatarUpload')
 if(el.tagName==='TEXTAREA'&&name==='reply'&&key==='txImport')ctx.box.classList.add('pasteReply')
 if(el.name==='mm_overlap')ctx.box.classList.add('checkProjection')
 if(el.name==='follow'&&key==='skRecord')ctx.box.append(make('small','wInfo','将在「今天」提醒复核。'))
}
const studioPicker=(()=>{
 let current=null
 function close(refocus=false){
  const state=current
  if(!state)return
  current=null
  state.abort.abort()
  state.el.removeAttribute('aria-controls');state.el.setAttribute('aria-expanded','false')
  state.ctx.shell.classList.remove('wPopped')
  state.panel.remove()
  if(refocus&&state.el.isConnected)state.el.focus({preventScroll:true})
 }
 function open(el,ctx){
  if(current?.el===el){close(true);return}
  close()
  const host=$('dlg')
  if(!host.open||!el.isConnected||el.disabled)return
  const abort=new AbortController(),signal=abort.signal
  const panel=document.createElement('div');panel.className='optionPanel'
  const isPerson=['owner','who'].includes(el.name)&&!!el.options.length
  const searchLabel=isPerson?'搜索员工姓名或岗位':['project','target','pid'].includes(el.name)?'搜索项目名称':'搜索选项'
  const searchable=el.options.length>=6||(['owner','project','target','who','pid'].includes(el.name)&&el.options.length>=4)
  const listId=el.id+'-choices'
  panel.innerHTML=(searchable?'<div class="pickerSearch">'+ic('search')+'<input type="search" autocomplete="off" placeholder="'+h(searchLabel)+'" aria-label="'+h(searchLabel)+'"></div>':'')+'<div class="optionList" role="listbox" id="'+h(listId)+'" aria-label="'+h(ctx.caption)+'"></div>'
  host.append(panel)
  current={el,ctx,panel,abort}
  const search=panel.querySelector('input'),list=panel.querySelector('.optionList'),target=search||el
  const source=[...el.options].filter(o=>!(o.value===''&&el.required&&/^请选/.test(o.textContent))).map((o,i)=>{
   const person=isPerson?s.people.find(p=>p.id===o.value):null
   return {o,i,label:o.textContent,person,match:[o.textContent,person?.name,person?.nick,person?.role].filter(Boolean).join(' ').toLowerCase()}
  })
  let rows,active=0
  ctx.shell.classList.add('wPopped')
  el.setAttribute('aria-expanded','true');el.setAttribute('aria-controls',listId)
  if(search){search.setAttribute('role','combobox');search.setAttribute('aria-expanded','true');search.setAttribute('aria-controls',listId)}
  function position(){
   const box=host.getBoundingClientRect(),r=ctx.shell.getBoundingClientRect()
   const gap=6,margin=9
   const width=Math.min(box.width-2*margin,Math.max(r.width,Math.min(340,Math.max(isPerson?300:240,...source.slice(0,80).map(x=>x.label.length*14+63)))))
   const left=Math.max(margin,Math.min(box.width-width-margin,r.left-box.left))
   const below=box.bottom-r.bottom-gap-margin,above=r.top-box.top-gap-margin
   const natural=Math.min(310,rows.length*43+16+(search?47:0))
   const goesUp=below<natural&&above>below
   const room=Math.max(124,goesUp?above:below)
   panel.style.left=left+'px';panel.style.width=width+'px';panel.style.maxHeight=Math.min(room,310)+'px'
   panel.style.top=(goesUp?Math.max(margin,r.top-box.top-gap-panel.offsetHeight):Math.min(box.height-panel.offsetHeight-margin,r.bottom-box.top+gap))+'px'
  }
  function mark(index){
   active=Math.min(Math.max(0,index),Math.max(0,rows.length-1))
   list.querySelector('.highlight')?.classList.remove('highlight')
   const item=list.children[active]
   if(!rows.length||!item){target.removeAttribute('aria-activedescendant');return}
   item.classList.add('highlight');target.setAttribute('aria-activedescendant',item.id)
   const lr=list.getBoundingClientRect(),ir=item.getBoundingClientRect()
   if(ir.top<lr.top)list.scrollTop-=lr.top-ir.top
   if(ir.bottom>lr.bottom)list.scrollTop+=ir.bottom-lr.bottom
  }
  function draw(value=''){
   const filter=value.trim().toLowerCase()
   rows=source.filter(r=>!r.o.disabled&&(!filter||r.match.includes(filter)))
   list.innerHTML=rows.map((x,i)=>'<div class="pickerItem" id="'+h(listId)+'-'+i+'" data-index="'+i+'" role="option" aria-selected="'+x.o.selected+'">'+(x.person?memberPhoto(x.person,'mini')+'<span class="optionName"><b>'+h(x.person.name)+'</b><small>'+h(x.person.role==='未设岗位'?'团队成员':x.person.role)+'</small></span>'+(x.label.includes('件未完')?'<small class="openCount">'+h(x.label.split(' · ').at(-1))+'</small>':''):'<span>'+h(x.label)+'</span>')+(x.o.selected?ic('check'):'')+'</div>').join('')||'<div class="noOption">没有匹配项，换个词试试。</div>'
   if(isPerson)hydrate(list);position();mark(filter?0:rows.findIndex(r=>r.o.selected))
  }
  function choose(i){const row=rows[i];if(!row)return;close(true);commitValue(el,row.o.value)}
  const stop=()=>close()
  list.addEventListener('click',ev=>{const node=ev.target.closest('[data-index]');if(node)choose(+node.dataset.index)})
  list.addEventListener('mousedown',ev=>ev.preventDefault())
  if(search)search.addEventListener('input',()=>draw(search.value))
  document.addEventListener('pointerdown',e=>{if(!panel.contains(e.target)&&!ctx.shell.contains(e.target))close()}, {capture:true,signal})
  document.addEventListener('keydown',e=>{
   if(e.isComposing)return
   if(e.key==='Tab'){close(true);return}
   if(!['ArrowUp','ArrowDown','Enter','Escape','Home','End'].includes(e.key))return
   if(search&&['Home','End'].includes(e.key)&&search.value)return
   e.preventDefault();e.stopImmediatePropagation()
   if(e.key==='Escape')close(true)
   else if(e.key==='Enter')choose(active)
   else mark(e.key==='Home'?0:e.key==='End'?rows.length-1:active+(e.key==='ArrowDown'?1:-1))
  },{capture:true,signal})
  host.querySelector('.dcontent')?.addEventListener('scroll',stop,{signal,passive:true})
  window.addEventListener('resize',stop,{signal,passive:true})
  host.addEventListener('close',stop,{signal})
  signal.addEventListener('abort',()=>target.removeAttribute('aria-activedescendant'),{once:true})
  draw();target.focus({preventScroll:true})
 }
 function attach(el,ctx){
  const custom=()=>el.isConnected&&window.matchMedia('(min-width:731px) and (hover:hover)').matches&&el.closest('dialog')?.clientHeight>=300
  el.addEventListener('mousedown',e=>{
   if(e.button!==0||!custom()||el.disabled)return
   e.preventDefault();el.focus({preventScroll:true});open(el,ctx)
  })
  el.addEventListener('keydown',e=>{
   if(!current&&custom()&&['Enter',' ','ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();open(el,ctx)}
  })
 }
 return {attach,close}
})()

const formTransitionOK=()=>!matchMedia('(prefers-reduced-motion:reduce)').matches
function dialSections(form){
 const body=form.querySelector('.dcontent')
 const sections=[...body.children].filter(n=>n.classList.contains('formSection'))
 if(sections.length<3)return
 const label=document.createElement('div')
 label.className='sectionMenu';label.setAttribute('role','group');label.setAttribute('aria-label','跳至表单分组')
 const controls=sections.map((section,i)=>{
  const link=document.createElement('button')
  section.id='form-part-'+i;link.type='button';link.textContent=section.dataset.section
  link.setAttribute('aria-controls',section.id)
  link.addEventListener('click',()=>{
   const delta=section.getBoundingClientRect().top-body.getBoundingClientRect().top
   body.scrollTo({top:Math.max(0,body.scrollTop+delta-15),behavior:formTransitionOK()?'smooth':'instant'})
  })
  label.append(link);return link
 })
 body.before(label)
 const update=()=>{
  let idx=0
  const top=body.getBoundingClientRect().top
  if(body.scrollTop>5&&body.scrollTop+body.clientHeight>=body.scrollHeight-3)idx=sections.length-1
  else for(const [i,section]of sections.entries())if(section.getBoundingClientRect().top-top<Math.min(90,body.clientHeight*.24))idx=i
  controls.forEach((c,i)=>{if(i===idx)c.setAttribute('aria-current','location');else c.removeAttribute('aria-current')})
 }
 body.addEventListener('scroll',update,{passive:true});requestAnimationFrame(update)
}
function styleDialog(form){
 arrangeSections(form)
 const ctx=setupFields(form,{decorate:decorateField})
 const content=form.querySelector('.dcontent')
 const key=form.dataset.form.split(':')[0]
 dialSections(form)
 const dirty=event=>{
  if(event.target.matches('input:not([type=hidden],[type=search]),textarea:not([readonly]),select')){form.dataset.edited='yes';draftLater(form)}
  const error=form.querySelector('#alert')
  if(error)error.hidden=true
 }
 form.addEventListener('input',dirty);form.addEventListener('change',dirty)
 const name=form.elements.namedItem('name')
 if(key==='staff'&&name){
  const head=content.querySelector('.avatarSample')
  const glyph=head?.querySelector('.avatarLetter')
  const update=()=>{if(glyph)glyph.textContent=Array.from(name.value.trim())[0]||'';if(head)head.classList.toggle('filled',!!name.value.trim())}
  name.addEventListener('input',update);update()
  const picture=form.elements.picture
  const spot=content.querySelector('.avatarUpload .wFileGlyph')
  if(spot&&head){spot.before(head);head.classList.add('onFile')}
  const clear=form.elements.clearAvatar
  if(clear){
   clear.addEventListener('change',()=>{head?.classList.toggle('cleared',clear.checked);if(clear.checked&&picture.files[0]){picture.value='';picture.dispatchEvent(new Event('change',{bubbles:true}))}})
   picture.addEventListener('change',()=>{if(picture.files[0]){clear.checked=false;head?.classList.remove('cleared')}})
  }
 }
 if(key==='oAsset'){
  const title=form.elements.title,file=form.elements.binary
  if(title&&file)file.addEventListener('change',()=>{title.placeholder=file.files[0]?.name||fieldExamples['oAsset.title']})
 }
 if(key==='groups'||key==='members')form.classList.add('importList')
 if(!form.querySelector('.wField'))form.classList.add('readPanel')
 for(const t of content.querySelectorAll('details:not(.formFold)'))if(t.querySelector('.wField,.tick'))t.classList.add('fieldFold')
 const sectionTail=content.querySelector('label.tick:last-child')
 if(sectionTail?.querySelector('[required]'))sectionTail.classList.add('acknowledge')
 requestAnimationFrame(()=>{if(form.isConnected&&$('dlg').open){ctx.scan();form.querySelectorAll('.wDate input').forEach(el=>ctx.entry(el)?.syncDate?.())}})
}
// field: named by the rule that failed (preferred). The wording match below is only for older rules without one.
function formInlineError(message,field=''){
 const form=$('form'),kit=form?.studioFields
 if(!kit)return false
 const key=form.dataset.form.split(':')[0]
 const names=field?[field]:/同名项目|名称.*重复/.test(message)?['name','title']:/至少选择一|请选择.*员工|负责人|在岗成员/.test(message)?['owner','who']:/头像|图片无法|预览图/.test(message)?['picture']:/请选择.*项目|项目名称/.test(message)?['project','name']:/截止时间|截止日|日期无效|时间范围/.test(message)?['due','closed','follow']:/写一句|请补充|选一份文件或|请填写内容/.test(message)?['body','fix','reason']:/文件格式|请选.*文件|大于|附件过大|不符合要求的文件/.test(message)?['binary','receipt','picture','caseFile']:/请粘贴员工回复|对应的待收回单|回复没有编号/.test(message)?['reply']:/选一下这句话/.test(message)?['which']:/没有.*匹配|技能的使用条件/.test(message)?['goal']:key==='slComment'&&/反馈人/.test(message)?['who']:[]
 for(const name of names){
  const el=form.elements.namedItem(name)
  if(el&&el.nodeType===1&&!el.closest('[hidden]')&&kit.feedback(el,message))return true
 }
 return false
}
const reversibleForms=new Set(['project','oProject','oEntry','staff','oAsset','asset','oUpdate','oResult','oReturn','oDone','txAssign','txFeedback','txBack','txImport','slApply','slComment','oBrief','skRecord','skCreate','skQuote','skPast','skQuick','task','note','job'])
let reopenDialog=null
function dismissEditor(offer=true){
 const dlg=$('dlg'),form=$('form'),key=form?.dataset.form.split(':')[0]
 if(saving)return
 const edited=offer&&form?.dataset.edited==='yes'&&reversibleForms.has(key)
 const capture={space,cls:dlg.className,label:dlg.getAttribute('aria-label'),formKey:dlg.dataset.key}
 if(edited)draftFlush()
 closeDialog()
 if(!edited)return
 // The form element itself is kept, so 继续填写 brings back exactly what was typed, even after a sync or a page change.
 reopenDialog=()=>{
  if(capture.space!==space){notice('已经换到另一份记录，原来的内容保存在草稿里。');return}
  if(sheetShown())return
  stopClosing()
  $('toast').hidden=true;clearTimeout(notice.timer)
  if(form!==$('form')||!dlg.contains(form)){parkToast();dlg.replaceChildren(form);dlg.className=capture.cls;dlg.dataset.key=capture.formKey||'';if(capture.label)dlg.setAttribute('aria-label',capture.label)}
  const back=dlg.querySelector('.dhead [data-act=sheetBack]');if(back)back.hidden=true
  lastFocus=document.activeElement;lastFocusAct=lastFocus?.getAttribute?.('data-act')||''
  sheet.stack=[];sheet.cur={act:'',title:capture.label||'',submit:true,onClose:null}
  dlg.showModal();sheetHistoryArm();placeToast()
  form.studioFields?.scan()
 }
 ownerToast('表单已关闭，内容还没保存',b('继续填写','wfRestore'))
 const thisRestore=reopenDialog
 setTimeout(()=>{if(reopenDialog===thisRestore&&!dlg.open)reopenDialog=null},15000)
}
function restoreEditor(){
 const revive=reopenDialog;reopenDialog=null
 if(revive)revive()
}
function clearResume(){
 if(reopenDialog){
  reopenDialog=null
  if($('toast')?.querySelector('[data-act="wfRestore"]'))$('toast').hidden=true
 }
}
// Drafts of half-filled forms survive a reload, a closed tab or a phone that reclaimed the page.
// They are keyed by record space and form, not by revision: restoring is offered whenever the same form opens again.
const draftStoreKey='studio.drafts.v1'
let draftTimer=0,draftPending=null
const draftArea=()=>{try{return showcase?sessionStorage:localStorage}catch{return null}}
const draftId=form=>form?.dataset?.form?space+'|'+form.dataset.form:''
function draftsRead(){try{const v=JSON.parse(draftArea()?.getItem(draftStoreKey)||'{}');return v&&typeof v==='object'?v:{}}catch{return {}}}
function draftsWrite(map){try{draftArea()?.setItem(draftStoreKey,JSON.stringify(pruneDrafts(map,Date.now())))}catch{}}
function draftFields(form){
 const out={}
 let filled=false
 for(const el of form.elements){
  if(!el.name||['file','hidden','submit','button','search','password'].includes(el.type))continue
  if(el.type==='checkbox'||el.type==='radio'){out[el.name+'='+el.value]=el.checked;continue}
  out[el.name]=el.value
  if((el.tagName==='TEXTAREA'||el.type==='text')&&el.value.trim())filled=true
 }
 return filled?out:null
}
function draftLater(form){
 if(!reversibleForms.has((form.dataset.form||'').split(':')[0]))return
 draftPending=form;clearTimeout(draftTimer);draftTimer=setTimeout(draftFlush,600)
}
function draftFlush(){
 clearTimeout(draftTimer)
 const form=draftPending;draftPending=null
 if(!form)return
 const id=draftId(form),fields=draftFields(form),map=draftsRead()
 if(fields)map[id]={at:Date.now(),title:$('dlg').getAttribute('aria-label')||'',fields};else delete map[id]
 draftsWrite(map)
}
function draftClear(id){
 if(!id)return
 if(draftPending&&draftId(draftPending)===id){clearTimeout(draftTimer);draftPending=null}
 const map=draftsRead();if(map[id]){delete map[id];draftsWrite(map)}
}
function draftFill(form,fields){
 for(const el of form.elements){
  if(!el.name||el.type==='file'||el.type==='hidden')continue
  if(el.type==='checkbox'||el.type==='radio'){const k=el.name+'='+el.value;if(k in fields)el.checked=!!fields[k]}
  else if(el.name in fields)el.value=fields[el.name]
  el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))
 }
 form.dataset.edited='yes';form.studioFields?.scan()
}
function offerDraft(form){
 if(!form||!reversibleForms.has((form.dataset.form||'').split(':')[0]))return
 const id=draftId(form),saved=draftsRead()[id]
 if(!saved)return
 const now=draftFields(form)||{}
 if(Object.entries(saved.fields).every(([k,v])=>now[k]===v))return
 const btn=noticeAction('上次没写完的内容还在','恢复',()=>{if($('form')===form)draftFill(form,saved.fields)},{ms:12000})
 if(btn)btn.dataset.draft='1'
}
function setupLiveFields(){
 // Esc (and Android Back on a modal) goes back one layer first, then closes.
 document.getElementById('dlg').addEventListener('cancel',e=>{
  e.preventDefault()
  if(studioPicker&&document.querySelector('.optionPanel'))return studioPicker.close(true)
  if(sheet.stack.length)sheetBack();else dismissEditor(true)
 })
}


// Keep the native elements, field names and previous input alive while grouping long editors.
function arrangeSections(form){
 const key=form.dataset.form.split(':')[0],body=form.querySelector('.dcontent')
 const layouts={
  skCreate:[['.origin','适用范围','layers'],['title','触发条件','sliders-horizontal'],['trigger','专业做法','notebook-pen'],['guard','边界与验证','clipboard-check']],
  skRecord:[['.origin','项目信息','folder-kanban'],['problem','处理经过','notebook-pen'],['result','结果与依据','clipboard-check']],
  skVerify:[['verified','核实信息','users-round'],['outcome','实际结果','clipboard-check'],['batch','复用范围','layers']],
  skExam:[['.origin','测试项目','folder-kanban'],['goal','任务条件','sliders-horizontal'],['criteria','评判依据','clipboard-check']],
  job:[['.origin','设计目标','notebook-pen'],['#optionsSkill','使用技能','sparkles'],['.sect','项目参考','layers']],
  slApply:[['.origin','项目和目标','folder-kanban'],['#skillTrace','核对尺寸','sliders-horizontal']],
  skQuote:[['project','资料来源','folder-input'],['text','原文摘录','file-text']],
  task:[['.origin','项目与人员','users-round'],['title','任务内容','clipboard-check'],['due','时间安排','calendar-days']]
 }
 const groups=layouts[key]
 if(!groups||!body||body.querySelector('.formSection'))return
 const nodes=[...body.children].filter(el=>el.id!=='alert'),points=[]
 for(const [anchor,title,icon]of groups){
  let node=anchor==='.origin'?nodes[0]:anchor.startsWith('.')||anchor.startsWith('#')?body.querySelector(anchor):form.elements.namedItem(anchor)
  if(!node||!node.parentElement)continue
  while(node.parentElement&&node.parentElement!==body)node=node.parentElement
  const index=nodes.indexOf(node)
  if(index<0||points.length&&index<=points.at(-1).index)continue
  points.push({index,title,icon})
 }
 if(points.length<2)return
 points.forEach(({index,title,icon},i)=>{
  const next=points[i+1]?.index??nodes.length
  const list=nodes.slice(index,next)
  const section=document.createElement('section')
  section.className='formSection';section.dataset.section=title;section.setAttribute('aria-label',title)
  section.innerHTML='<div class="formSectionHead"><span>'+ic(icon)+'</span><h3>'+h(title)+'</h3></div>'
  list[0].before(section)
  for(const el of list){
   if(el.classList.contains('sect')&&el.textContent.includes('勾选本次')){el.remove();continue}
   section.append(el)
  }
 })
}
