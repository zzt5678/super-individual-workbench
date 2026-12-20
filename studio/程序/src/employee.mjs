import {setupFields,studioFieldCSS} from './form-core.mjs'
// One autonomous form. No manager API or code, employee roster, or customer attachment is bundled.
function operateTicket(seed,root=document,preview=null){
 const by=k=>root.querySelector('#'+(k==='form'?'ticketForm':k))
 const text=(tag,value,className='')=>{const n=document.createElement(tag);n.textContent=value;n.className=className;return n}
 let card=seed,token=seed?'':location.hash.slice(1),issue=false,busy=false,finished=false
 const model={normal:{},blocked:{}}
 const fields=setupFields(by('form'))
 const error=msg=>{by('error').textContent=msg;by('error').hidden=!msg}
 const rpc=async(path,body={})=>{
  let r
  try{r=await fetch('/'+path,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json','X-Receipt':token},body:JSON.stringify(body)})}
  catch{throw Error('网络没有连接上。内容还在，请重试或复制回微信。')}
  const data=await r.json()
  if(!r.ok)throw Error(data.error||'提交没有完成，请联系派活人。')
  return data
 }
 const questions=()=>issue?card.blocked:card.fields
 function draw(){
  const list=by('fields');list.replaceChildren();by('copyArea').hidden=true
  by('ready').setAttribute('aria-pressed',String(!issue));by('problem').setAttribute('aria-pressed',String(issue))
  for(const [key,label,placeholder,optional]of questions()){
   const item=text('label',label+(optional?'（选填）':''))
   const el=document.createElement('textarea')
   el.name=key;el.placeholder=placeholder;el.maxLength=1200;el.required=!optional;el.rows=optional?2:3;el.value=model[issue?'blocked':'normal'][key]||''
   el.addEventListener('input',()=>{model[issue?'blocked':'normal'][key]=el.value;error('');by('copyArea').hidden=true})
   item.append(el);list.append(item)
  }
  fields.scan(list)
  by('primary').textContent=seed&&!preview?'复制回单，发回微信':issue?'提交困难说明':'交回结果'
  by('offlineNote').textContent=preview?'本页模拟员工填写，仅在这次体验中交回。':seed?'此页面离线使用。复制后请粘贴到微信，或将下载的回单文件交回。没有自动发送。':'只会交回这项工作的内容。提交后由派活人核实。'
  error('')
 }
 function collect(){
  const answers={}
  for(const [key,label,,optional]of questions()){
   const el=by('form').elements[key]
   if(!optional&&!el.value.trim()){el.focus();throw Error('请填写'+label)}
   answers[key]=el.value.trim()
  }
  return {format:'studio.reply/2',code:card.code,blocked:issue,answers}
 }
 async function copy(){
  const r=collect(),content=['【回单 '+card.code+'】',issue?'遇到困难':'已交回',...questions().map(([k,l])=>r.answers[k]?l+'：'+r.answers[k]:'')].filter(Boolean).join('\n')
  by('message').value=content
  by('copyArea').hidden=false
  try{await navigator.clipboard.writeText(content);by('delivery').textContent='回单已复制。请打开微信粘贴发送。'}
  catch{by('message').focus();by('message').select();by('delivery').textContent='长按下面的文字，全选复制后发回微信。'}
  if(by('file').files[0])by('delivery').textContent+=' 附件请单独发，或随回单文件交回。'
  by('copyArea').scrollIntoView({block:'nearest'})
 }
 function attachment(){
  const file=by('file').files[0]
  if(!file)return Promise.resolve(null)
  if(file.size<=0||file.size>8*1024*1024||file.name.length>170||!/\.(?:pdf|jpe?g|webp|png|txt|dxf|dwg|obj|blend|glb|fbx|skp)$/i.test(file.name))throw Error('请选 8 MB 内的图片、PDF、文稿或设计文件。较大文件请另发并写明位置。')
  return new Promise((ok,fail)=>{
   const reader=new FileReader()
   reader.onload=()=>ok({filename:file.name,base64:String(reader.result).split(',')[1]})
   reader.onerror=()=>fail(Error('无法读取附件，请重新选择'))
   reader.readAsDataURL(file)
  })
 }
 async function run(mode){
  if(busy||finished||!fields.validate())return
  error('');busy=true;const primary=by('primary'),original=primary.textContent
  try{
   if(mode==='copy'){await copy();return}
   const value=collect()
   primary.disabled=true
   primary.textContent='正在整理…'
   value.attachment=await attachment()
   if(mode==='file'){
    const link=document.createElement('a')
    link.download='工作回单-'+card.code+'.json'
    link.href=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),5000)
    by('delivery').textContent='已准备回单文件，记得发回给派活人。';by('copyArea').hidden=false;by('message').value='回单编号 '+card.code
   }else{
    if(preview)await preview(value,by('file').files[0]);else await rpc('submit',value)
    finished=true;token='';by('form').hidden=true;by('thanks').hidden=false
    by('thanks').textContent=preview?'演示回单已交回，可以返回老板视角。':issue?'困难说明已交回，等待对方处理。':'结果已交回，等待验收。可以关闭页面了。'
    by('thanks').focus()
   }
  }catch(e){error(e.message)}finally{busy=false;primary.disabled=false;primary.textContent=original}
 }
 async function mount(){
  try{
   if(!seed){
    if(!token)throw Error('填写地址不完整，请向派活人索取本次链接。')
    card=await rpc('card')
   }
   by('kind').textContent=card.label
   by('title').textContent=card.title
   by('brief').textContent=card.body
   by('brief').hidden=card.title===card.body
   by('number').textContent=card.code
   by('when').textContent=Number(card.due.slice(5,7))+' 月 '+Number(card.due.slice(8))+' 日前'
   by('correction').textContent=card.correct?'请补充 · '+card.correct:''
   by('correction').hidden=!card.correct
   by('ready').onclick=()=>{if(!busy&&issue){issue=false;draw()}}
   by('problem').onclick=()=>{if(!busy&&!issue){issue=true;draw()}}
   by('form').onsubmit=e=>{e.preventDefault();run(seed&&!preview?'copy':'send')}
   by('save').onclick=()=>run('file')
   by('plain').hidden=!!seed
   by('save').hidden=!!preview
   by('plain').onclick=()=>run('copy')
   by('form').hidden=false;by('studio').hidden=false;by('loading').hidden=true
   draw()
  }catch(e){by('loading').textContent=e.message;by('loading').setAttribute('role','alert')}
 }
 mount()
}
export const replyPageCSS=String.raw`
*{box-sizing:border-box}
body{background:#f6f4ee;color:#272a23;margin:0;font:15px/1.65 var(--wf-font);-webkit-font-smoothing:antialiased}
.ticketRoot{box-sizing:border-box;width:min(650px,100% - 36px);margin:0 auto;padding:26px 0 max(46px,env(safe-area-inset-bottom));font:15px/1.65 var(--wf-font);color:var(--wf-ink)}
.ticketRoot [hidden]{display:none!important}
.ticketRoot :is(p,h1,h2,h3){margin:0;white-space:pre-line;overflow-wrap:anywhere}
.ticketRoot .ticketBrand,.ticketRoot .ticketBrand b,.ticketRoot .ticketBand,.ticketRoot .ticketSwitch,.ticketRoot .ticketMore{display:flex;align-items:center;justify-content:space-between;gap:10px}
.ticketRoot .ticketBrand{padding:0 1px 17px;color:#756e5e;font-size:12px}
.ticketRoot .ticketBrand b{font-size:17px;letter-spacing:.02em;color:#38372f;font-weight:630;gap:9px}
.ticketRoot .ticketLogo{height:23px;width:26px;fill:var(--wf-brand);stroke:none}
.ticketRoot #number{color:#797567;font-family:ui-monospace,monospace;letter-spacing:.03em}
.ticketRoot .ticketCard,.ticketRoot .ticketContent{padding:25px 27px;background:var(--wf-paper);border-radius:17px;margin:0 0 17px;box-shadow:0 4px 17px #352e1c05;border:1px solid #e5e2d9}
.ticketRoot .ticketCard{position:relative;overflow:hidden;isolation:isolate;background:#354b3d;color:#fffef9;border:0}
.ticketRoot .ticketCard:before{content:"";position:absolute;z-index:-1;width:215px;height:210px;border:1px solid #fcfef71c;top:-122px;right:-83px;transform:rotate(32deg);box-shadow:0 0 0 19px #f4ebd306,0 0 0 20px #fffffa10,0 0 0 36px #ffffff05,0 0 0 37px #ffffff0f}
.ticketRoot .ticketBand{justify-content:flex-start;font-size:13px;color:#efeede}
.ticketRoot .ticketBand b{font-size:12px;color:#f9e7be;background:#ffffff13;padding:3px 9px;border-radius:6px;font-weight:520}
.ticketRoot .ticketCard h1{font:600 25px/1.46 "Songti SC",STSong,serif;margin:14px 0 0;letter-spacing:.015em}
.ticketRoot #brief{margin-top:9px;color:#edf0e8;font-size:14.5px;line-height:1.8}
.ticketRoot #correction{border-top:1px solid #ffffff26;padding-top:13px;margin-top:13px;color:#ffdfb8}
.ticketRoot .ticketSwitch{padding:4px;background:#f1efe9;border:1px solid #ebe9df;border-radius:12px;gap:4px}
.ticketRoot button{font:520 14px/1.4 var(--wf-font);background:none;border:0;cursor:pointer;border-radius:9px;min-height:41px;padding:9px 15px;color:var(--wf-brand-ink)}
.ticketRoot button:focus-visible{outline:3px solid #b4663d;outline-offset:2px}
.ticketRoot .ticketSwitch button{width:50%;color:#716f63;display:inline-flex;align-items:center;justify-content:center;gap:7px}
.ticketRoot .ticketSwitch button svg{width:17px;height:17px;stroke-width:1.8}
.ticketRoot .ticketSwitch [aria-pressed=true]{background:white;color:var(--wf-sage);box-shadow:0 1px 5px #3c321311}
.ticketRoot .ticketSwitch #problem[aria-pressed=true]{color:var(--wf-brand)}
.ticketRoot #fields{margin:21px 0 0}
.ticketRoot #primary,.ticketRoot .replySubmit{background:var(--wf-brand);box-shadow:0 2px 4px #76391217;display:block;width:100%;min-height:47px;color:#fff;font-size:15px;font-weight:540;margin-top:22px}
.ticketRoot #primary:hover,.ticketRoot .replySubmit:hover{background:var(--wf-brand-ink)}
.ticketRoot #primary:disabled{opacity:.62;cursor:progress}
.ticketRoot #error{color:#8f3422;background:#fbebe3;border-radius:9px;font-size:14px;padding:10px 13px;margin:14px 0}
.ticketRoot :is(.ticketNote,#offlineNote,.ticketEnd){font:420 12.5px/1.75 var(--wf-font);color:#757268;display:block;margin:8px 0 0;overflow-wrap:anywhere}
.ticketRoot .ticketEnd{text-align:center;font-size:12px;margin-top:20px}
.ticketRoot .ticketMore{justify-content:center;margin-top:10px;flex-wrap:wrap;gap:7px}
.ticketRoot .ticketMore button{font-size:13px}
.ticketRoot .ticketMore button:hover{background:#f4f0e7}
.ticketRoot :is(#copyArea,#thanks){background:#eaf0e5;color:#465942;border:1px solid #d9e4d3;padding:17px;border-radius:12px;margin-top:17px;font-size:15px}
.ticketRoot #message{display:block;width:100%;outline:0;font:420 15px/1.7 var(--wf-font);color:var(--wf-ink);border:1px solid #c3ceb9;background:white;min-height:148px;padding:12px;resize:vertical;border-radius:9px;margin-top:12px}
.ticketRoot #message:focus{border-color:var(--wf-sage);box-shadow:0 0 0 3px #839e741c}
.ticketRoot #loading{padding:36px 0;text-align:center;color:#766e5d}
.ticketRoot #thanks{font-size:17px;text-align:center;padding:23px}
.ticketRoot details{border-top:1px solid var(--wf-rule);margin:20px 0 0;padding-top:16px}
.ticketRoot summary{cursor:pointer;color:#52624a;font-size:14px}
@media(max-width:580px){
 .ticketRoot{width:calc(100% - 24px);padding-top:17px}
 .ticketRoot .ticketCard,.ticketRoot .ticketContent{border-radius:15px;margin-bottom:13px;padding:18px}
 .ticketRoot .ticketBrand{padding:0 5px 14px}
 .ticketRoot .ticketBrand b{font-size:16px}
 .ticketRoot .ticketCard h1{font-size:22px}
 .ticketRoot #brief{font-size:14px;line-height:1.72}
 .ticketRoot .ticketSwitch button{min-height:41px;padding:9px;font-size:14px}
 .ticketRoot #number{font-size:11px}
 .ticketRoot .ticketMore button{min-height:42px;padding:8px 12px}
 .ticketRoot .ticketNote,.ticketRoot #offlineNote{font-size:12px}
}
@media(prefers-reduced-motion:no-preference){
 .ticketRoot button{transition:transform .15s ease,background-color .17s ease}
 .ticketRoot button:active{transform:scale(.98)}
 .ticketRoot #fields .wField,.ticketRoot #thanks{animation:wfShow .18s ease-out both}
}
`
export const ticketMark='<svg class="ticketLogo" aria-hidden="true" viewBox="0 0 42 38"><path d="M0 11 14 3v27L0 38zM17 8l14-8v27l-14 8zM34 3l8 4.5v26L34 29z"/></svg>'
const positiveMark='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>'
const needHelpMark='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.1"/></svg>'
export const ticketMarkup='<div class="ticketRoot"><div class="ticketBrand"><b>'+ticketMark+'工作回单</b><span id="number"></span></div><p id="loading">正在打开工作内容…</p><div id="studio" hidden><section class="ticketCard"><div class="ticketBand"><b id="kind"></b><span id="when"></span></div><h1 id="title"></h1><p id="brief"></p><p id="correction" hidden></p></section>'+
 '<form id="ticketForm" class="ticketContent" hidden><div class="ticketSwitch" role="group" aria-label="回复方式"><button type="button" id="ready">'+positiveMark+'交结果</button><button type="button" id="problem">'+needHelpMark+'遇到困难</button></div><div id="fields"></div><label>图片或文件（选填）<input type="file" id="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.obj,.dxf,.dwg,.blend,.glb,.fbx,.skp"></label>'+
 '<small class="ticketNote">大文件请另发，并注明文件名。请勿填写无关的个人信息。</small><p id="error" role="alert" hidden></p><button type="submit" id="primary">交回结果</button><small id="offlineNote"></small><div class="ticketMore"><button type="button" id="plain">复制回微信</button><button type="button" id="save">下载回单文件</button></div><div id="copyArea" hidden><p id="delivery" aria-live="polite"></p><textarea aria-label="给派活人的回复" id="message" readonly></textarea></div></form><div id="thanks" hidden tabindex="-1" role="status"></div><div class="ticketEnd">此页只显示这一项工作</div></div></div>'
export function ticketPage(data=null){
 const packet=JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
 const csp="default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src "+(data?"'none'":"'self'")
 const base='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>工作回单</title><style>'+studioFieldCSS+replyPageCSS+'</style></head><body><main>'+ticketMarkup+'</main>'
 return base+'<scr'+'ipt>const setupFields='+setupFields.toString()+';('+operateTicket.toString()+')('+packet+')</scr'+'ipt></body></html>'
}
