import {setupFields,studioFieldCSS} from './form-core.mjs'
// One autonomous form. No manager API or code, employee roster, or customer attachment is bundled.
function operateTicket(seed,root=document,preview=null){
 const by=k=>root.querySelector('#'+(k==='form'?'ticketForm':k))
 const text=(tag,value,className='')=>{const n=document.createElement(tag);n.textContent=value;n.className=className;return n}
 let card=seed,token=seed?'':location.hash.slice(1),issue=false,busy=false,finished=false
 const wechat=!preview&&ticketInWeChat(navigator.userAgent)
 const canDownload=!wechat&&'download' in document.createElement('a')
 // WeChat on Android enlarges text on its own; ask it to keep the page size.
 if(wechat){const keep=()=>{try{WeixinJSBridge.invoke('setFontSizeCallback',{fontSize:0})}catch{}};if(typeof WeixinJSBridge==='object')keep();else document.addEventListener('WeixinJSBridgeReady',keep,{once:true})}
 const model={normal:{},blocked:{}}
 const fields=setupFields(by('form'))
 const error=msg=>{by('error').textContent=msg;by('error').hidden=!msg}
 const rpc=async(path,body={})=>{
  let r
  try{r=await fetch('/'+path,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json','X-Receipt':token},body:JSON.stringify(body)})}
  catch{throw Error('网络没有连接上。内容还在，请重试或复制回复单独发送。')}
  let data=null
  try{data=await r.json()}catch{}
  if(!r.ok||!data||typeof data!=='object')throw Error(data&&data.error||'提交没有完成，内容还在。请稍后重试，或复制回复单独发送。')
  if(path==='submit'&&data.received!==true)throw Error('没有确认收到，内容还在。请重试，或复制回复单独发送。')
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
  by('primary').textContent=seed&&!preview?'复制交回内容':issue?'提交困难说明':'交回结果'
  by('offlineNote').textContent=preview?'本页模拟员工填写，仅在这次体验中交回。':seed?(canDownload?'此页面离线使用，不会自动发送。复制后粘贴给派活人，或把下载的交回文件发回。':'此页面离线使用，不会自动发送。复制后粘贴给派活人。'):'只会交回这项工作的内容。提交后由派活人核实。'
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
  const r=collect(),content=['【编号 '+card.code+'】',issue?'遇到困难':'已交回',...questions().map(([k,l])=>r.answers[k]?l+'：'+r.answers[k]:'')].filter(Boolean).join('\n')
  by('message').value=content
  by('copyArea').hidden=false
  try{await navigator.clipboard.writeText(content);by('delivery').textContent='已复制，请粘贴发送给派活人。'}
  catch{by('message').focus();by('message').select();by('delivery').textContent='长按下面的文字，全选复制后发给派活人。'}
  if(by('file').files.length)by('delivery').textContent+=' 照片或文件请单独发给派活人。'
  by('copyArea').scrollIntoView({block:'nearest'})
 }
 // The shared field kit rebuilds the file label, so the note line is re-created under the field when needed.
 function fileNote(){
  let n=by('fileNote')
  if(!n){n=document.createElement('small');n.id='fileNote';n.setAttribute('aria-live','polite');const box=by('file').closest('.wField')||by('file').parentElement;box.after(n)}
  return n
 }
 function noteFiles(){
  const files=by('file').files,check=ticketBudget(files,'send'),note=fileNote()
  let total=0;for(const f of files)total+=f.size
  note.textContent=!files.length?'可以选多张照片和文件，最多 9 个。照片会逐张压缩，其他文件单个最多 8 MB。':!check.ok?check.msg:(files.length>1?'已选 '+files.length+' 个，共 '+(Math.round(total/1048576*10)/10||0.1)+' MB。':'已选 '+files[0].name+'。')+(check.msg?' '+check.msg:'')
  note.dataset.level=check.ok?'':'error'
 }
 const read64=blob=>new Promise((ok,fail)=>{
  const reader=new FileReader()
  reader.onload=()=>ok(String(reader.result).split(',')[1])
  reader.onerror=()=>fail(Error('无法读取附件，请重新选择'))
  reader.readAsDataURL(blob)
 })
 // Each file on its own: photos are compressed one by one, other files go as they are. Every photo also
 // gets a small preview picture, so the boss's list shows the small one and opens the original on tap.
 async function prepared(mode){
  const files=Array.from(by('file').files),check=ticketBudget(files,mode)
  if(!check.ok)throw Error(check.msg)
  const out=[]
  let total=0
  for(const [i,f] of files.entries()){
   const plan=check.items[i]
   if(files.length>1)by('primary').textContent='正在整理第 '+(i+1)+' / '+files.length+' 个…'
   const main=plan==='shrink'?await ticketShrink(f,1600,check.each):f
   const thumb=plan==='file'?null:await ticketShrink(f,320,check.thumb).catch(()=>null)
   total+=main.size+(thumb?thumb.size:0)
   if(main.size>check.each||total>check.limit)throw Error('附件压缩后还是太大，请少选几个，或把大文件另发。')
   out.push({file:main,thumb})
  }
  return out
 }
 async function encoded(list){
  const out=[]
  for(const x of list)out.push({filename:x.file.name,base64:await read64(x.file),...(x.thumb?{thumb:await read64(x.thumb)}:{})})
  return out
 }
 async function run(mode){
  if(busy||finished||!fields.validate())return
  error('');busy=true;const primary=by('primary'),original=primary.textContent
  try{
   if(mode==='copy'){await copy();return}
   const value=collect()
   primary.disabled=true
   primary.textContent='正在整理…'
   const list=await prepared(mode==='file'?'file':'send')
   if(list.length)value.attachments=await encoded(list)
   if(mode==='file'){
    const link=document.createElement('a')
    link.download='交回-'+card.code+'.json'
    link.href=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),60000)
    // A download cannot be confirmed from the page, so never claim it worked.
    by('delivery').textContent='已开始下载交回文件。如果没看到下载提示，请改用「复制回复」。';by('copyArea').hidden=false;by('message').value='编号 '+card.code
   }else{
    primary.textContent='正在交回…'
    if(preview)await preview(value,list[0]?.file||null,list);else await rpc('submit',value)
    finished=true;token='';by('form').hidden=true;by('thanks').hidden=false
    by('thanks').textContent=preview?'演示内容已交回，可以返回老板视角。':issue?'困难说明已交回，等待对方处理。':'结果已交回，等待验收。可以关闭页面了。'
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
   ticketFirm(card.firm,root)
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
   by('save').hidden=!!preview||!canDownload
   by('wechat').hidden=!wechat
   by('file').onchange=noteFiles;noteFiles()
   by('plain').onclick=()=>run('copy')
   by('form').hidden=false;by('studio').hidden=false;by('loading').hidden=true
   draw()
  }catch(e){by('loading').textContent=e.message;by('loading').setAttribute('role','alert')}
 }
 mount()
}
// Pure helpers. They are also copied into the standalone page, so they must not use closures or imports.
export function ticketInWeChat(ua=''){return /MicroMessenger|wxwork/i.test(String(ua))}
// Rules for the attachments of one reply (the server checks the same numbers, see UPLOAD in attachments.mjs):
// up to 9 files; photos are compressed one by one; any other file at most 8 MB; all files at most 24 MB
// (4 MB for the offline reply file). items[i] is 'keep' (small photo sent as is), 'shrink' or 'file'.
export function ticketBudget(files=[],mode='send'){
 const MB=1024*1024,limit=mode==='file'?4*MB:24*MB,each=8*MB,thumb=96*1024,list=Array.from(files||[])
 const isImage=f=>/^image\/(?:jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.test(f.type||'')||/\.(?:jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.test(f.name||'')
 const allowed=/\.(?:png|jpe?g|webp|pdf|dwg|dxf|blend|fbx|glb|obj|3dm|skp|zip|tif|txt)$/i
 const size=n=>n>=MB?(Math.round(n/MB*10)/10)+' MB':Math.max(1,Math.round(n/1024))+' KB'
 const where=mode==='file'?'交回文件':'附件'
 const base={limit,each,thumb}
 if(!list.length)return {...base,ok:true,plan:'none',items:[],msg:''}
 if(list.some(f=>!f||!(f.size>0)))return {...base,ok:false,msg:'有文件是空的，请重新选择。'}
 if(list.some(f=>String(f.name||'').length>170))return {...base,ok:false,msg:'文件名太长，请改短后再选。'}
 if(list.length>9)return {...base,ok:false,msg:'一次最多 9 个，请分两次交，或先挑重点。'}
 const items=[]
 let others=0
 for(const f of list){
  if(isImage(f)){
   if(f.size>30*MB)return {...base,ok:false,msg:'有照片超过 30 MB，请先在手机相册里裁小或截图。'}
   items.push(/\.(?:jpe?g|png|webp)$/i.test(f.name||'')&&f.size<=MB?'keep':'shrink')
   if(items.at(-1)==='keep')others+=f.size
   continue
  }
  if(!allowed.test(f.name||''))return {...base,ok:false,msg:'「'+f.name+'」这种文件不能附在这里，请另发，并写明文件名。'}
  if(f.size>each)return {...base,ok:false,msg:'「'+f.name+'」有 '+size(f.size)+'，单个文件最多 '+size(each)+'。请另发，并写明文件名。'}
  others+=f.size;items.push('file')
 }
 if(others>limit)return {...base,ok:false,msg:'文件一共 '+size(others)+'，'+where+'最多 '+size(limit)+'。请少选几个，或把大文件另发。'}
 const shrink=items.filter(x=>x==='shrink').length
 return {...base,ok:true,plan:'list',items,msg:shrink?shrink+' 张照片会逐张压缩后交回。':''}
}
// One photo → a JPEG whose long edge is at most `edge` pixels and whose size is at most `max` bytes.
export async function ticketShrink(file,edge,max){
 let pic
 if(typeof createImageBitmap==='function'){try{pic=await createImageBitmap(file)}catch{}}
 if(!pic){
  const url=URL.createObjectURL(file)
  try{pic=await new Promise((ok,fail)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=fail;i.src=url})}
  catch{throw Error('有照片无法读取，请换成 JPG 或 PNG 再选。')}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
 }
 const base=String(file.name||'照片').replace(/\.[^.]+$/,'')||'照片'
 for(let scale=1,quality=.82,round=0;round<5;round++,scale*=.8,quality-=.06){
  const k=Math.min(1,edge*scale/Math.max(pic.width,pic.height)),width=Math.max(1,Math.round(pic.width*k)),height=Math.max(1,Math.round(pic.height*k))
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
  const g=canvas.getContext('2d');g.fillStyle='#ffffff';g.fillRect(0,0,width,height);g.drawImage(pic,0,0,width,height)
  const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',quality))
  if(blob&&blob.size<=max)return new File([blob],base+'.jpg',{type:'image/jpeg'})
 }
 throw Error('照片压缩后还是太大，请少选几张。')
}
// The boss's own firm name and mark at the top of the page (VIS-10). Text only through textContent.
export function ticketFirm(firm,root=document){
 const head=root.querySelector('.ticketBrand b')
 if(!head||!firm||typeof firm!=='object')return
 const name=typeof firm.name==='string'?firm.name.trim().slice(0,40):''
 if(name){const label=head.querySelector('.ticketLabel');if(label)label.textContent=name+' · 交回这件活';document.title=name+' · 交回这件活'}
 if(typeof firm.logo==='string'&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(firm.logo)){
  const img=document.createElement('img');img.className='ticketLogo ticketFirmLogo';img.alt='';img.src=firm.logo
  const mark=head.querySelector('.ticketLogo');if(mark)mark.replaceWith(img)
 }
 if(/^#[0-9a-f]{6}$/i.test(firm.accent||'')){try{if(typeof accentReadable!=='function'||accentReadable(firm.accent).ok)document.documentElement.style.setProperty('--accent',firm.accent)}catch{}}
}
export const replyPageCSS=String.raw`
*{box-sizing:border-box}
html{color-scheme:light}
body{background:var(--wash);color:var(--ink);margin:0;font:var(--fs-base)/1.65 var(--wf-font);-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%!important;text-size-adjust:100%!important}
.ticketRoot{box-sizing:border-box;width:min(650px,100% - 36px);margin:0 auto;padding:26px 0 max(46px,env(safe-area-inset-bottom));font:15px/1.65 var(--wf-font);color:var(--wf-ink)}
.ticketRoot [hidden]{display:none!important}
.ticketRoot :is(p,h1,h2,h3){margin:0;white-space:pre-line;overflow-wrap:anywhere}
.ticketRoot .ticketBrand,.ticketRoot .ticketBrand b,.ticketRoot .ticketBand,.ticketRoot .ticketSwitch,.ticketRoot .ticketMore{display:flex;align-items:center;justify-content:space-between;gap:10px}
.ticketRoot .ticketBrand{padding:0 1px 17px;color:var(--dim);font-size:var(--fs-xs)}
.ticketRoot .ticketBrand b{font-size:17px;letter-spacing:.02em;color:var(--ink);font-weight:var(--w-strong);gap:9px}
.ticketRoot .ticketLogo{height:23px;width:26px;fill:var(--accent);stroke:none}
.ticketRoot .ticketFirmLogo{width:auto;max-width:48px;object-fit:contain}
.ticketRoot #number{color:var(--dim);font-family:var(--mono);letter-spacing:.03em}
.ticketRoot .wechatNote{display:flex;gap:10px;align-items:flex-start;background:var(--warn-wash);color:var(--warn);border:1px solid var(--warn-line);border-radius:var(--r-md);padding:12px 14px;margin:0 0 14px;font-size:var(--fs-base);line-height:1.7}
.ticketRoot .wechatNote b{display:block;font-weight:var(--w-strong)}
.ticketRoot .ticketCard,.ticketRoot .ticketContent{padding:25px 27px;background:var(--wf-paper);border-radius:var(--r-lg);margin:0 0 17px;box-shadow:var(--sh-1);border:1px solid var(--line)}
.ticketRoot .ticketCard{position:relative;overflow:hidden;isolation:isolate;background:var(--ok-strong);color:#fffef9;border:0}
.ticketRoot .ticketCard:before{content:"";position:absolute;z-index:-1;width:215px;height:210px;border:1px solid #fcfef71c;top:-122px;right:-83px;transform:rotate(32deg);box-shadow:0 0 0 19px #f4ebd306,0 0 0 20px #fffffa10,0 0 0 36px #ffffff05,0 0 0 37px #ffffff0f}
.ticketRoot .ticketBand{justify-content:flex-start;font-size:var(--fs-sm);color:#efeede}
.ticketRoot .ticketBand b{font-size:var(--fs-xs);color:#f9e7be;background:#ffffff1a;padding:3px 9px;border-radius:var(--r-sm);font-weight:var(--w-medium)}
.ticketRoot .ticketCard h1{font:var(--w-strong) 25px/1.46 var(--serif);margin:14px 0 0;letter-spacing:.015em}
.ticketRoot #brief{margin-top:9px;color:#edf0e8;font-size:15px;line-height:1.8}
.ticketRoot #correction{border-top:1px solid #ffffff26;padding-top:13px;margin-top:13px;color:#ffdfb8}
.ticketRoot .ticketSwitch{padding:4px;background:var(--wash-2);border:1px solid var(--line);border-radius:var(--r-md);gap:4px}
.ticketRoot button{font:var(--w-medium) var(--fs-base)/1.4 var(--wf-font);background:none;border:0;cursor:pointer;border-radius:var(--r-md);min-height:44px;padding:9px 15px;color:var(--accent-strong)}
.ticketRoot button:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.ticketRoot .ticketSwitch button{width:50%;color:var(--dim);display:inline-flex;align-items:center;justify-content:center;gap:7px}
.ticketRoot .ticketSwitch button svg{width:17px;height:17px;stroke-width:1.8}
.ticketRoot .ticketSwitch [aria-pressed=true]{background:var(--paper);color:var(--ok);box-shadow:var(--sh-1)}
.ticketRoot .ticketSwitch #problem[aria-pressed=true]{color:var(--accent-strong)}
.ticketRoot #fields{margin:21px 0 0}
.ticketRoot .ticketFile{display:block;margin:20px 0 0;font-size:var(--fs-base);font-weight:var(--w-medium);color:var(--ink-2)}
.ticketRoot .ticketFile input{display:block;width:100%;margin-top:8px;font-size:16px;min-height:44px;padding:8px;border:1px dashed var(--line-strong);border-radius:var(--r-md);background:var(--wash)}
.ticketRoot #fileNote{display:block;margin-top:6px;font-size:var(--fs-sm);color:var(--dim);font-weight:var(--w-regular)}
.ticketRoot #fileNote[data-level=error]{color:var(--danger)}
/* Submit bar stays on screen (and above the soft keyboard where the browser resizes content). */
.ticketRoot .submitBar{position:sticky;bottom:0;z-index:3;margin:18px -27px 0;padding:12px 27px calc(12px + env(safe-area-inset-bottom));background:var(--paper);border-top:1px solid var(--line)}
.ticketRoot #primary,.ticketRoot .replySubmit{background:var(--accent);display:block;width:100%;min-height:48px;color:var(--on-accent);font-size:16px;font-weight:var(--w-strong)}
.ticketRoot .replySubmit{margin-top:22px}
@media(hover:hover){.ticketRoot #primary:hover,.ticketRoot .replySubmit:hover{background:var(--accent-strong)}}
.ticketRoot #primary:active{background:var(--accent-strong)}
.ticketRoot #primary:disabled{background:var(--accent-strong);cursor:progress}
.ticketRoot #error{color:var(--danger);background:var(--danger-wash);border:1px solid var(--danger-line);border-radius:var(--r-md);font-size:var(--fs-base);padding:10px 13px;margin:14px 0 0}
.ticketRoot :is(.ticketNote,#offlineNote,.ticketEnd){font:var(--w-regular) var(--fs-sm)/1.75 var(--wf-font);color:var(--dim);display:block;margin:8px 0 0;overflow-wrap:anywhere}
.ticketRoot .ticketEnd{text-align:center;font-size:var(--fs-xs);margin-top:20px}
.ticketRoot .ticketMore{justify-content:center;margin-top:10px;flex-wrap:wrap;gap:8px}
.ticketRoot .ticketMore button{font-size:var(--fs-sm)}
@media(hover:hover){.ticketRoot .ticketMore button:hover{background:var(--wash)}}
.ticketRoot :is(#copyArea,#thanks){background:var(--ok-wash);color:var(--ok);border:1px solid var(--ok-line);padding:17px;border-radius:var(--r-md);margin-top:17px;font-size:15px}
.ticketRoot #message{display:block;width:100%;outline:0;font:var(--w-regular) 16px/1.7 var(--wf-font);color:var(--wf-ink);border:1px solid var(--ok-line);background:var(--paper);min-height:148px;padding:12px;resize:vertical;border-radius:var(--r-md);margin-top:12px}
.ticketRoot #message:focus{border-color:var(--ok);box-shadow:0 0 0 3px var(--ok-line)}
.ticketRoot #loading{padding:36px 0;text-align:center;color:var(--dim)}
.ticketRoot #thanks{font-size:17px;text-align:center;padding:23px}
.ticketRoot details{border-top:1px solid var(--wf-rule);margin:20px 0 0;padding-top:16px}
.ticketRoot summary{cursor:pointer;color:var(--ok);font-size:var(--fs-base)}
.ticketRoot .noScript{background:var(--paper);border:1px solid var(--line);border-radius:var(--r-lg);padding:20px;margin:0 0 17px;font-size:15px}
.ticketRoot .noScript h1{font:var(--w-strong) 20px/1.5 var(--serif);margin:0 0 8px}
.ticketRoot .noScript pre{white-space:pre-wrap;font:inherit;background:var(--wash);border-radius:var(--r-md);padding:12px;margin:10px 0 0}
@media(max-width:720px){
 .ticketRoot{width:calc(100% - 24px);padding-top:17px;font-size:16px}
 .ticketRoot .ticketCard,.ticketRoot .ticketContent{margin-bottom:13px;padding:18px}
 .ticketRoot .submitBar{margin:16px -18px 0;padding:10px 18px calc(10px + env(safe-area-inset-bottom))}
 .ticketRoot .ticketBrand{padding:0 5px 14px}
 .ticketRoot .ticketBrand b{font-size:16px}
 .ticketRoot .ticketCard h1{font-size:22px}
 .ticketRoot #brief{font-size:15px;line-height:1.72}
 .ticketRoot .ticketSwitch button{padding:9px;font-size:15px}
 .ticketRoot #number{font-size:var(--fs-xs)}
 .ticketRoot .ticketMore button{padding:8px 12px;font-size:var(--fs-base)}
 .ticketRoot .ticketNote,.ticketRoot #offlineNote{font-size:var(--fs-sm)}
}
@media(prefers-reduced-motion:no-preference){
 .ticketRoot button{transition:background-color var(--t-base) var(--ease-out)}
 .ticketRoot #thanks{animation:wfShow var(--t-enter) var(--ease-out) both}
}
@media print{.ticketRoot .submitBar,.ticketRoot .ticketMore,.ticketRoot .ticketSwitch,.ticketRoot .ticketFile{display:none}}
`
export const ticketMark='<svg class="ticketLogo" aria-hidden="true" viewBox="0 0 42 38"><path d="M0 11 14 3v27L0 38zM17 8l14-8v27l-14 8zM34 3l8 4.5v26L34 29z"/></svg>'
const positiveMark='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>'
const needHelpMark='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.1"/></svg>'
export const ticketMarkup='<div class="ticketRoot"><div class="ticketBrand"><b>'+ticketMark+'<span class="ticketLabel">交回这件活</span></b><span id="number"></span></div><p class="wechatNote" id="wechat" hidden><span><b>建议在浏览器里打开</b>微信里可能无法下载或上传。请点右上角「···」，选「在浏览器打开」。</span></p><p id="loading">正在打开工作内容…</p><div id="studio" hidden><section class="ticketCard"><div class="ticketBand"><b id="kind"></b><span id="when"></span></div><h1 id="title"></h1><p id="brief"></p><p id="correction" hidden></p></section>'+
 '<form id="ticketForm" class="ticketContent" hidden><div class="ticketSwitch" role="group" aria-label="回复方式"><button type="button" id="ready">'+positiveMark+'交结果</button><button type="button" id="problem">'+needHelpMark+'遇到困难</button></div><div id="fields"></div><label class="ticketFile">照片或文件（选填）<input type="file" id="file" multiple data-max-files="9" data-max-each="31457280" data-max-label="照片 30 MB 内，其他文件 8 MB 内" accept="image/*,.pdf,.dwg,.dxf,.blend,.fbx,.glb,.obj,.3dm,.skp,.zip,.tif,.txt"><small id="fileNote" aria-live="polite"></small></label>'+
 '<small class="ticketNote">大文件请另发，并注明文件名。请勿填写无关的个人信息。</small><p id="error" role="alert" hidden></p><div class="submitBar"><button type="submit" id="primary">交回结果</button><small id="offlineNote"></small></div><div class="ticketMore"><button type="button" id="plain">复制回复</button><button type="button" id="save">下载交回文件</button></div><div id="copyArea" hidden><p id="delivery" aria-live="polite"></p><textarea aria-label="给派活人的回复" id="message" readonly></textarea></div></form><div id="thanks" hidden tabindex="-1" role="status"></div><div class="ticketEnd">此页只显示这一项工作</div></div></div>'
export function ticketPage(data=null){
 const packet=JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
 const csp="default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src "+(data?"'none'":"'self'")
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
 // Without scripts (some in-app previews) the employee still sees the job and a reply template to copy.
 const fallback='<noscript><div class="ticketRoot"><div class="noScript">'+(data?'<h1>'+esc(data.title)+'</h1><p>'+esc(data.body)+'</p><p>这个页面打不开填写功能。请用手机自带浏览器打开；或复制下面的文字，填好后发给派活人。</p><pre>'+esc('【回单 '+data.code+'】\n'+(data.fields||[]).map(f=>f[1]+'：').join('\n'))+'</pre>':'<p>这个页面需要在浏览器里打开才能填写。请点右上角，选「在浏览器打开」。</p>')+'</div></div></noscript>'
 const base='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"><meta name="color-scheme" content="light"><meta name="theme-color" content="#f3f0e9"><meta name="referrer" content="no-referrer"><meta name="format-detection" content="telephone=no"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>交回这件活</title><style>'+studioFieldCSS+replyPageCSS+'</style></head><body><main>'+fallback+ticketMarkup+'</main>'
 const helpers=[ticketInWeChat,ticketBudget,ticketShrink,ticketFirm].map(f=>f.toString()).join(';')
 return base+'<scr'+'ipt>const setupFields='+setupFields.toString()+';'+helpers+';('+operateTicket.toString()+')('+packet+')</scr'+'ipt></body></html>'
}
