// Shared input design for owner dialogs and self-contained, single-job pages.
// Keep this module independent of the ledger, the network and user data.
export const studioFieldCSS=String.raw`
:root{
 --wf-paper:#fffefa;--wf-ink:#292a24;--wf-muted:#716e64;--wf-edge:#d9d6cb;
 --wf-rule:#e8e4dc;--wf-quiet:#f6f4ee;--wf-sage:#4a604b;--wf-leaf:#eff3eb;
 --wf-brand:#994324;--wf-brand-ink:#82371d;--wf-ring:#a34d2721;--wf-error:#ad3825;
 --wf-height:44px;--wf-radius:10px;--wf-gap:19px;--wf-font:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
}
.wForm [hidden]{display:none!important}
.wForm :is(.wField,.wShell,.wCap,.wUpload,.wCopy,.wError,.wInfo,.wLead,.wTrail){box-sizing:border-box}
.wForm .wField{position:relative;min-width:0;width:100%;margin:var(--wf-gap) 0 0;scroll-margin:13px 0;flex:none}
.wForm .wField:where(:first-child){margin-top:0}
.wForm .wCap{display:flex;align-items:center;gap:7px;min-height:20px;min-width:0;flex-wrap:wrap;line-height:1.45;margin:0 0 8px}
.wForm .wCap label{display:inline;min-width:0;font:550 13.5px/1.55 var(--wf-font);color:#3d3e35;letter-spacing:.005em;padding:0;margin:0;text-align:left;overflow-wrap:anywhere;cursor:text}
.wForm .wCap .wOptional{padding:1px 5px;border-radius:4px;background:#f0eee7;color:#706e64;font-size:11px;line-height:1.5;font-weight:430;white-space:nowrap}
.wForm .wMeter{font-size:11px;color:#77746b;line-height:1.4;letter-spacing:.02em;margin-left:auto;opacity:0;white-space:nowrap;font-weight:420;font-variant-numeric:tabular-nums}
.wForm .wField:focus-within .wMeter,.wForm .wMeter.wLimit{opacity:1}
.wForm .wMeter.wLimit{color:var(--wf-brand-ink)}
.wForm .wShell{position:relative;display:flex;align-items:center;width:100%;min-width:0;border:1px solid var(--wf-edge);border-radius:var(--wf-radius);background:#fff;box-shadow:0 1px 2px #43362306;min-height:var(--wf-height);color:var(--wf-ink);overflow:visible}
.wForm .wShell:hover{border-color:#b5b0a3}
.wForm .wShell:focus-within,.wForm .wShell.wPopped{border-color:#a64e29;box-shadow:0 0 0 3px var(--wf-ring),0 1px 2px #4a2e2105}
.wForm .wShell:focus-within .wLead,.wForm .wShell:focus-within .wTrail{color:var(--wf-brand)}
.wForm .wField .wShell :is(input:not([type=file]),select,textarea){
 appearance:none;-webkit-appearance:none;outline:0;box-sizing:border-box;width:100%;min-width:0;max-width:100%;flex:1;margin:0;padding:10px 13px;
 font:420 14.5px/1.55 var(--wf-font);color:var(--wf-ink);letter-spacing:normal;background:transparent;
 border:0;box-shadow:none;border-radius:inherit;height:calc(var(--wf-height) - 2px);min-height:calc(var(--wf-height) - 2px);text-overflow:ellipsis
}
.wForm .wField .wShell textarea{min-height:var(--wf-text,88px);line-height:1.68;text-overflow:clip;height:auto;display:block;resize:vertical;max-height:min(38dvh,355px);scrollbar-width:thin;scrollbar-color:#cec9bc transparent}
.wForm .wShell textarea[readonly]{background:#f7f6f1;cursor:text}
.wForm .wField .wShell:has(.wLead) :is(input,select){padding-left:39px}
.wForm .wField .wShell:has(.wTrail) :is(input,select){padding-right:39px}
.wForm .wField .wShell select{cursor:pointer;white-space:nowrap;word-break:normal;line-height:normal;text-align:left;font-weight:450;overflow:hidden}
.wForm .wField .wShell select:disabled,.wForm .wField .wShell input:disabled{cursor:not-allowed;opacity:.65;color:var(--wf-muted)}
.wForm .wField .wShell select.wChoose{color:#79786d}
.wForm .wField .wShell input[type=number]{appearance:textfield;-moz-appearance:textfield}
.wForm .wField .wShell input[type=number]::-webkit-inner-spin-button,.wForm .wField .wShell input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none}
.wForm .wField .wShell input[type=date]{cursor:pointer;min-width:0;display:block;color-scheme:light;font-weight:430;padding-right:10px;position:relative}
.wForm input[type=date]::-webkit-date-and-time-value{text-align:left;min-height:1.5em}
.wForm input[type=date]::-webkit-calendar-picker-indicator{opacity:0;cursor:pointer;margin:0;width:23px;position:absolute;left:9px;top:0;bottom:0;height:auto}
.wForm input[type=date]::-webkit-datetime-edit{padding:0;line-height:1.4}
.wForm input[type=date]:not(:focus):invalid::-webkit-datetime-edit{color:#878479}
.wForm :is(input,textarea)::placeholder{font-weight:400;color:#76746b;opacity:1}
.wForm .wLead,.wForm .wTrail{display:inline-flex;align-items:center;justify-content:center;position:absolute;top:50%;transform:translateY(-50%);color:#858475;pointer-events:none;line-height:1;font:450 13px/1 var(--wf-font)}
.wForm .wLead{left:13px}.wForm .wTrail{right:13px}
.wForm .wLead svg,.wForm .wTrail svg{width:16px;height:16px;display:block;stroke-width:1.7}
.wForm .wShell.wPopped .wTrail{transform:translateY(-50%) rotate(180deg)}
.wForm .wError,.wForm .wInfo{font:420 12.5px/1.55 var(--wf-font);color:var(--wf-muted);display:block;margin:6px 0 0;overflow-wrap:anywhere}
.wForm .wError{color:var(--wf-error);font-weight:500}
.wForm .wField.wInvalid .wShell{border-color:#c46250;background:#fffaf8}
.wForm .wField.wInvalid .wShell:focus-within{box-shadow:0 0 0 3px #a5332318}
.wForm .wField.wInvalid .wCap label{color:var(--wf-error)}
.wForm .wShell.wUpload{display:flex;position:relative;min-height:79px;border-style:dashed;border-color:#c9c6b8;border-radius:12px;padding:15px;align-items:center;column-gap:13px;background:#f8f8f3;box-shadow:none}
.wForm .wUpload:hover,.wForm .wUpload.wOver,.wForm .wUpload:focus-within{background:var(--wf-leaf);border-color:#72836c}
.wForm .wUpload:focus-within{box-shadow:0 0 0 3px #526d4b1c}
.wForm .wUpload.wOver{border-style:solid}
.wForm .wField .wShell input[type=file]{
 box-sizing:border-box;display:block;position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:pointer;z-index:1
}
.wForm .wFileGlyph{display:grid;place-items:center;min-width:42px;width:42px;height:42px;border-radius:10px;background:#ebece4;color:#5a6753;flex:none;overflow:hidden}
.wForm .wFileGlyph img{display:block;width:100%;height:100%;min-width:0;min-height:0;object-fit:cover}
.wForm .wFileGlyph svg{width:21px;height:21px;stroke-width:1.6}
.wForm .wCopy{display:flex;flex-direction:column;align-items:flex-start;font:430 12px/1.5 var(--wf-font);gap:4px;color:var(--wf-muted);flex:1;min-width:0}
.wForm .wCopy>strong{color:#454c3e;font-size:14px;font-weight:550;display:block;overflow:hidden;max-width:100%;white-space:nowrap;text-overflow:ellipsis}
.wForm .wUpload .wFileBtn{flex:none;font:500 13px/1.45 var(--wf-font);display:inline-flex;align-items:center;justify-content:center;color:#495c43;border-radius:7px;border:1px solid #d1d7c8;padding:7px 12px;background:#fffefa}
.wForm .wUpload.wPicked{border-style:solid;background:#f3f6ef;border-color:#d0dac7}
.wForm .wUpload button.wRemove{min-width:36px;width:36px;height:36px;min-height:36px;flex:none;display:grid;place-items:center;border:none;background:transparent;color:#606655;border-radius:8px;z-index:2;position:relative;cursor:pointer;padding:0;margin:0}
.wForm .wUpload .wRemove:hover{background:#e6ebdf}
.wForm .wUpload .wRemove svg{height:16px;width:16px}
.wForm .wInvalid .wUpload{border-style:dashed;border-color:#cb7869}
.wForm :is(.tick,.groupChoice,.candidate) input[type=checkbox]{
 display:inline-grid;appearance:none;-webkit-appearance:none;place-items:center;flex:none;width:18px;height:18px;min-width:18px;min-height:18px;margin:1px 0;padding:0;cursor:pointer;border:1.3px solid #c1beaf;border-radius:5px;background:#fff;box-shadow:0 1px 1px #392b1605
}
.wForm input[type=checkbox]:checked,.wForm :is(.tick,.groupChoice,.candidate) input[type=checkbox]:checked{background:var(--wf-sage);border-color:var(--wf-sage);color:white}
.wForm input[type=checkbox]:checked:after{content:"";width:9px;height:5px;transform:translateY(-1px) rotate(-45deg);border:solid currentColor;border-width:0 0 2px 2px}
.wForm input[type=checkbox]:focus-visible{outline:3px solid #49664833;outline-offset:2px}
.wForm .tick{font:440 14px/1.65 var(--wf-font);color:#46473e;cursor:pointer;padding:3px 0;gap:10px}
.wForm .tick:hover{color:var(--wf-sage)}
.wForm .tick:has([aria-invalid=true]){color:var(--wf-error)}
.wForm .tick:has([aria-invalid=true]) input{border-color:#bd4c38}
@media(prefers-reduced-motion:no-preference){
 .wForm .wShell,.wForm .wMeter,.wForm .wTrail,.wForm input[type=checkbox]{transition:box-shadow .18s ease,border-color .18s ease,opacity .17s ease,transform .17s ease,background-color .17s ease}
 .wForm .wError:not([hidden]){animation:wfShow .17s ease-out}
 @keyframes wfShow{from{opacity:0;transform:translateY(-3px)}}
}
@media(max-width:730px){
 .wForm{--wf-height:46px;--wf-radius:10px;--wf-gap:17px}
 .wForm .wField .wShell :is(input:not([type=file]),select,textarea){font-size:16px;padding-inline:12px}
 .wForm .wCap{margin-bottom:7px;gap:6px}
 .wForm .wCap label{font-size:13.5px}
 .wForm .wShell.wUpload{padding:13px;column-gap:10px;min-height:76px}
 .wForm .wUpload .wFileBtn{font-size:12px;padding:6px 8px}
 .wForm .wFileGlyph{width:38px;height:38px;min-width:38px}
 .wForm .wCopy{font-size:11.5px}
 .wForm .wCopy>strong{font-size:13.5px}
 .wForm .wField .wShell textarea{line-height:1.62;max-height:max(120px,32dvh)}
}
@media(max-width:370px){.wForm .wFileBtn{display:none!important}.wForm .wShell.wUpload{padding:12px}.wForm .wCap label{font-size:13px}}
@media(forced-colors:active){.wForm .wField .wShell{border:1px solid CanvasText}.wForm .wShell:focus-within{outline:2px solid Highlight}.wForm input[type=checkbox]{appearance:auto!important}}
`

// This function is also serialized in the two offline pages. Do not close over application objects.
export function setupFields(form,options={}){
 if(form.studioFields)return form.studioFields
 const add=(tag,cls,txt)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(txt!=null)el.textContent=txt;return el}
 const icon=(target,type)=>{
  target.setAttribute('aria-hidden','true')
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const d={arrow:'M6 9l6 6 6-6',date:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18M7.8 14h.4m3.6 0h.4m3.6 0h.4M8 17h.2m3.6 0h.4',image:'M5 3H19q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l6-6 5 5 3-3 4 4M14 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',file:'M6 3h8l5 5v13H6zM14 3v6h5M9 13h7m-7 4h5',upload:'M3 15v4q0 2 2 2h14q2 0 2-2v-4M12 3v13M6 9l6-6 6 6',x:'M6 6l12 12M18 6 6 18',person:'M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4 21v-2q0-4 4-4h8q4 0 4 4v2',folder:'M3 6q0-2 2-2h5l3 3h6q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 10h18',briefcase:'M4 7h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM8 7V4h8v3M2 12h20M12 12v3'}[type]
  const p=document.createElementNS(svg.namespaceURI,'path')
  p.setAttribute('d',d||'');svg.append(p)
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round','stroke-width':'1.7',focusable:'false'}))svg.setAttribute(k,v)
  target.replaceChildren(svg);return target
 }
 const entries=new WeakMap(),pending=new WeakSet()
 let seq=0,firstInvalid=null
 const key=form.dataset.form?.split(':')[0]||''
 form.classList.add('wForm')
 const compact=val=>val.trim().replace(/（[^（）]*?(?:选填|必填|可留空|可清除|最多|mm|MB|㎡)[^（）]*?）/g,'').trim()
 function idFor(el){
  if(!el.id){let id;do{id='wf-'+(form.id||'page')+'-'+(++seq)}while(document.getElementById(id));el.id=id}
  return el.id
 }
 const seen=el=>!el.disabled&&el.type!=='hidden'&&!el.closest('[hidden]')&&!el.closest('[inert]')
 const sizeText=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?Math.ceil(n/1024)+' KB':n+' B'
 function fileRule(el,caption){
  const n=el.name||el.id
  const limit=n==='groupFile'?4999999:n==='caseFile'?1999999:n==='receipt'?12*1048576:n==='reply'?31999:n==='picture'||n==='file'||/8\s*MB/.test(caption)?8*1048576:100*1048576
  const json=el.accept.includes('.json'),photos=n==='picture'
  const max=n==='groupFile'?'5 MB':n==='caseFile'?'2 MB':n==='reply'?'32 KB':Math.round(limit/1048576)+' MB'
  const text=json?'JSON 文件':photos?'JPG、PNG 或 WebP':matchMedia('(max-width:450px)').matches?'图纸、图片或文档':'图片、文档或设计文件'
  return {limit,max,json,photos,text,extensions:el.accept.toLowerCase().split(',').map(x=>x.trim()).filter(x=>x.startsWith('.'))}
 }
 function fileMessage(el,file){
  if(!file)return el.required?'请选择一份文件':''
  const spec=entries.get(el)?.spec
  if(!spec)return ''
  if(!file.size)return '这个文件是空的，请换一份。'
  if(file.size>spec.limit)return '文件大小为 '+sizeText(file.size)+'，请换成 '+spec.max+' 以内的文件。'
  if(spec.extensions.length&&!spec.extensions.some(ext=>file.name.toLowerCase().endsWith(ext)))return '请选择支持的文件格式。'+spec.extensions.slice(0,15).join('、')
  return ''
 }
 function setError(el,why){
  const f=entries.get(el);if(!f)return
  if(!why){el.removeAttribute('aria-invalid');f.box.classList.remove('wInvalid');f.error.textContent='';f.error.hidden=true;pending.delete(el);return}
  el.setAttribute('aria-invalid','true');f.box.classList.add('wInvalid')
  f.error.textContent=why;f.error.hidden=false;pending.add(el)
 }
 function message(el){
  if(!seen(el)||el.readOnly)return ''
  const name=entries.get(el)?.caption||'这一项'
  if(el.type==='file')return fileMessage(el,el.files[0])
  if(el.type==='checkbox')return el.required&&!el.checked?'请先确认这一项。':''
  if(el.validity?.badInput)return '请填写有效的'+(el.type==='date'?'日期。':'数值。')
  if(el.required&&!el.value.trim()){
   if(el.tagName==='SELECT')return ({owner:'先选一位员工。',rating:'请选择实际感受。',who:'请选择反馈人。',ref:'请选择一条依据。'})[el.name]||'请选择一项。'
   if(el.type==='date')return '请选择日期。'
   if(el.tagName==='TEXTAREA'&&form.id==='ticketForm')return '请填写「'+name+'」。'
   if(el.tagName==='TEXTAREA'&&el.placeholder)return ({body:'请写下具体内容。',goal:'请写下要解决的问题。',fix:'请写下实际修改或反馈。'})[el.name]||'请补充这一项。'
   return name.length>13?'请补充这一项。':'请填写'+name+'。'
  }
  if(el.validity?.rangeUnderflow)return el.type==='date'?'请选择 '+el.min+' 或之后的日期。':'数值应不小于 '+el.min+'。'
  if(el.validity?.rangeOverflow)return el.type==='date'?'请选择 '+el.max+' 或之前的日期。':'数值应不超过 '+el.max+'。'
  if(el.validity?.stepMismatch)return '请按 '+el.step+' 为单位填写。'
  if(el.maxLength>0&&el.value.length>el.maxLength)return '请将内容控制在 '+el.maxLength+' 字以内。'
  return el.validity&&!el.validity.valid?el.validationMessage:''
 }
 function reveal(el){
  let parent=el.closest('details')
  while(parent){parent.open=true;parent=parent.parentElement?.closest('details')}
  requestAnimationFrame(()=>{
   if(!el.isConnected||!seen(el))return
   el.focus({preventScroll:true})
   const box=entries.get(el)?.box||el
   const rect=box.getBoundingClientRect(),boundary=el.closest('.dcontent')?.getBoundingClientRect()
   if(rect.top<(boundary?.top||0)+8||rect.bottom>(boundary?.bottom||innerHeight)-8)box.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
  })
 }
 function validate(){
  let first
  for(const el of Array.from(form.elements)){
   if(!entries.has(el))continue
   const msg=message(el);setError(el,msg)
   if(msg&&!first)first=el
  }
  if(first)reveal(first)
  return !first
 }
 function update(el){
  const ctx=entries.get(el)
  if(!ctx)return
  if(ctx.count){
   ctx.count.textContent=el.value.length+' / '+el.maxLength
   ctx.count.classList.toggle('wLimit',el.value.length>=el.maxLength*.9)
  }
  if(el.tagName==='SELECT')el.classList.toggle('wChoose',el.value===''&&/^(请选择|请选)/.test(el.selectedOptions[0]?.textContent||''))
  if(el.tagName==='TEXTAREA'&&el.clientWidth&&!el.dataset.resized){
   const scroll=el.closest('.dcontent'),top=scroll?.scrollTop
   el.style.height='auto'
   const computed=getComputedStyle(el),min=parseFloat(computed.minHeight)||80,max=parseFloat(computed.maxHeight)||360
   const height=Math.max(min,Math.min(max,el.scrollHeight+2))
   el.style.height=height+'px'
   if(scroll&&top!==undefined)scroll.scrollTop=top
  }
  if(pending.has(el))setError(el,message(el))
 }
 function defineFile(el,ctx){
  const {box,shell,original}=ctx,spec=ctx.spec=fileRule(el,original)
  const avatar=spec.photos&&key==='staff'
  shell.classList.add('wUpload');box.classList.add('wFile')
  const glyph=add('span','wFileGlyph'),copy=add('span','wCopy')
  const title=add('strong'),subtitle=add('span')
  copy.append(title,subtitle)
  const cta=add('span','wFileBtn',avatar?'选头像':spec.photos?'选图片':'选文件')
  const clear=add('button','wRemove');clear.type='button';clear.setAttribute('aria-label','移除已选的'+ctx.caption);clear.append(icon(add('span'),'x'))
  shell.append(glyph,copy,cta,clear)
  copy.setAttribute('aria-live','polite');cta.setAttribute('aria-hidden','true')
  subtitle.id=idFor(el)+'-format';el.setAttribute('aria-describedby',ctx.error.id+' '+subtitle.id)
  let last
  const sync=()=>{
   const file=el.files[0]
   if(last===file&&shell.dataset.ready)return
   shell.dataset.ready='1';last=file
   shell.classList.toggle('wPicked',!!file)
   cta.hidden=!!file;clear.hidden=!file
   title.textContent=file?.name||(avatar?'上传员工头像':spec.photos?'选择图片或拖到这里':spec.json?'选择回单或名单文件':'选择文件或拖到这里')
   if(spec.json&&!file)title.textContent='选择 JSON 文件或拖到这里'
   if(matchMedia('(max-width:730px)').matches&&!file)title.textContent=avatar?'添加头像（选填）':spec.photos?'选择相册图片':spec.json?'选择 JSON 文件':'从设备中选取文件'
   title.title=file?.name||''
   subtitle.textContent=file?sizeText(file.size)+' · 点击可替换':spec.text+' · 最多 '+spec.max.replace(' ','\u00a0')
   const problem=file?fileMessage(el,file):''
   setError(el,problem)
   icon(glyph,file?'file':spec.photos?'image':'upload')
   if(!file||problem||file.size>8*1048576||!/\.(?:jpe?g|png|webp)$/i.test(file.name))return
   const img=new Image();img.alt='';img.decoding='async'
   const url=URL.createObjectURL(file)
   img.onload=()=>{URL.revokeObjectURL(url);if(last===file&&img.naturalWidth*img.naturalHeight<=30000000)glyph.replaceChildren(img)}
   img.onerror=()=>{URL.revokeObjectURL(url);if(last===file&&spec.photos)setError(el,'图片无法打开，请检查原件。')}
   img.src=url
  }
  clear.addEventListener('click',()=>{el.value='';el.dispatchEvent(new Event('change',{bubbles:true}));el.focus({preventScroll:true})})
  el.addEventListener('change',sync)
  for(const type of ['dragenter','dragover','dragleave','drop'])shell.addEventListener(type,e=>{
   if(type==='dragenter'||type==='dragover'){shell.classList.add('wOver');if(type==='dragover')e.preventDefault();return}
   shell.classList.remove('wOver')
   if(type!=='drop')return
   e.preventDefault()
   const files=e.dataTransfer?.files
   if(!files||files.length!==1){setError(el,'一次只能选一份文件。');return}
   try{el.files=files;el.dispatchEvent(new Event('change',{bubbles:true}))}
   catch{setError(el,'这个浏览器不支持拖入，请点击选文件。')}
  })
  ctx.syncFile=sync;sync()
 }
 function adapt(el){
  if(entries.has(el)||el.closest('.wField,.wSkip')||el.type==='hidden'||el.type==='range'||el.type==='search'||el.type==='radio')return
  const label=el.closest('label')
  if(!label||!form.contains(label))return
  const clone=label.cloneNode(true)
  clone.querySelectorAll('input,select,textarea,svg').forEach(child=>child.remove())
  const original=clone.textContent.trim()
  const error=add('span','wError');error.id=idFor(el)+'-error';error.hidden=true;error.setAttribute('role','alert')
  const described=el.getAttribute('aria-describedby')
  el.setAttribute('aria-describedby',[described,error.id].filter(Boolean).join(' '))
  if(el.type==='checkbox'){
   label.after(error)
   entries.set(el,{box:label,error,caption:original})
   return
  }
  const box=add('div','wField'),cap=add('div','wCap'),shell=add('div','wShell')
  const caption=compact(original)||original
  box.dataset.name=el.name||el.id
  const ctx={box,cap,shell,original,caption,error}
  entries.set(el,ctx)
  label.replaceWith(box);box.append(cap,shell,error)
  const newLabel=add('label','',caption);newLabel.htmlFor=el.id;cap.append(newLabel)
  const optional=/选填|可留空|可清除/.test(original)
  if(optional)cap.append(add('span','wOptional','选填'))
  if(!el.hasAttribute('aria-label'))el.setAttribute('aria-label',original||caption)
  shell.append(el)
  if(el.type==='file')defineFile(el,ctx)
  else if(el.tagName==='TEXTAREA'){
   box.classList.add('wText')
   if(el.maxLength>0&&!el.readOnly){ctx.count=add('span','wMeter');ctx.count.setAttribute('aria-hidden','true');cap.append(ctx.count)}
   if(el.rows>3)box.style.setProperty('--wf-text',Math.min(210,el.rows*23+22)+'px')
   let start
   el.addEventListener('pointerdown',()=>{start=el.clientHeight})
   el.addEventListener('pointerup',()=>{if(start&&Math.abs(start-el.clientHeight)>5)el.dataset.resized='yes'})
  }else if(el.tagName==='SELECT'){
   shell.append(icon(add('span','wTrail'),'arrow'));box.classList.add('wSelect')
  }else if(el.type==='date'){
   shell.prepend(icon(add('span','wLead'),'date'));box.classList.add('wDate')
  }else if(el.name?.startsWith('mm_')||/㎡/.test(original)){
   const suffix=add('span','wTrail',el.name?.startsWith('mm_')?'mm':'㎡')
   suffix.setAttribute('aria-hidden','true');shell.append(suffix)
  }
  if(options.decorate)options.decorate(el,ctx,add,icon)
  update(el)
 }
 function scan(scope=form){
  for(const el of scope.querySelectorAll('label input,label textarea,label select'))adapt(el)
  for(const el of scope.querySelectorAll('.wField input,.wField textarea,.wField select'))if(entries.has(el))update(el)
 }
 function feedback(el,reason){if(entries.has(el)){setError(el,reason);reveal(el);return true}return false}
 form.addEventListener('input',e=>{if(!e.isComposing)update(e.target)})
 form.addEventListener('compositionend',e=>update(e.target))
 form.addEventListener('change',e=>update(e.target))
 form.addEventListener('toggle',e=>{if(e.target.open)scan(e.target)},true)
 form.addEventListener('invalid',e=>{
  if(!entries.has(e.target))return
  e.preventDefault();setError(e.target,message(e.target))
  // Browsers can drain the microtask queue between native invalid events for one submit.
  // Select the earliest error once, after all controls in this submission have reported.
  if(!firstInvalid){
   firstInvalid=e.target
   setTimeout(()=>{const field=firstInvalid;firstInvalid=null;if(field?.isConnected&&pending.has(field))reveal(field)},0)
  }
 },true)
 form.addEventListener('submit',e=>{if(!validate()){e.preventDefault();e.stopImmediatePropagation()}},true)
 form.studioFields={scan,feedback,update,validate,entry:el=>entries.get(el)}
 scan()
 return form.studioFields
}
