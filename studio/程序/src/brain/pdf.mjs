// Papers as PDF: the page made by office.mjs or slides.mjs, printed by a browser that is on this computer anyway.
// The browser gets a profile that is thrown away, no way to the network, and one file to open. It is spoken to through
// a pipe, so nothing listens on a port, and only the process started here is ever ended.
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,readdir,readlink,rm,writeFile} from 'node:fs/promises'
import {homedir,tmpdir} from 'node:os'
import {basename,dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readDocument,toHTML,writeDocx} from '../office.mjs'
import {slidesHTML,writePptx} from '../slides.mjs'
const MAC=['Google Chrome','Microsoft Edge','Chromium','Google Chrome Beta','Brave Browser']
const WIN=[['Google','Chrome','Application','chrome.exe'],['Microsoft','Edge','Application','msedge.exe'],['Chromium','Application','chrome.exe'],['BraveSoftware','Brave-Browser','Application','brave.exe']]
const LINUX=['google-chrome','google-chrome-stable','chromium','chromium-browser','microsoft-edge','microsoft-edge-stable']
export function findBrowser({platform=process.platform,env=process.env,home=homedir(),exists=existsSync}={}){
 const at=platform==='darwin'?['/Applications',join(home,'Applications')].flatMap(d=>MAC.map(n=>join(d,n+'.app','Contents','MacOS',n)))
  :platform==='win32'?[env.PROGRAMFILES,env['PROGRAMFILES(X86)'],env.LOCALAPPDATA].filter(Boolean).flatMap(d=>WIN.map(p=>join(d,...p)))
  :['/usr/bin','/usr/local/bin','/snap/bin'].flatMap(d=>LINUX.map(n=>join(d,n)))
 return at.find(p=>exists(p))||''
}
// Every address resolves to nothing, and what has no name goes to a proxy that does not exist.
const FLAGS=['--headless=new','--remote-debugging-pipe','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:9','--no-pings',
 '--disable-background-networking','--disable-component-update','--disable-domain-reliability','--disable-sync','--disable-extensions','--disable-default-apps','--disable-client-side-phishing-detection','--disable-breakpad',
 '--metrics-recording-only','--no-first-run','--no-default-browser-check','--mute-audio','--hide-scrollbars','--use-mock-keychain','--password-store=basic','--disable-gpu']
// The browser needs to know where its system lies, not what is in our environment.
const KEEP=/^(?:PATH|HOME|USER|LOGNAME|LANG|LC_\w+|TMPDIR|TEMP|TMP|SystemRoot|windir|SystemDrive|ProgramFiles(?:\(x86\))?|ProgramData|LOCALAPPDATA|APPDATA|USERPROFILE|DISPLAY|XDG_\w+)$/i
// Customers' papers lie in these folders for a moment. Each carries the number of our process, so that what a power cut or
// a forced quit left behind is known for sure, and removed at the next start.
export const privateFolder=what=>mkdtemp(join(tmpdir(),'workbench-'+what+'-'+process.pid+'-'))
async function clear(dir){
 // Chrome keeps a socket in a small folder of its own and leaves it there when it is ended; its profile says which one.
 const own=await readlink(join(dir,'profile','SingletonSocket')).then(dirname,()=>'')
 // The helper processes of the browser may still hold a file of the profile for a moment.
 await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:150}).catch(()=>{})
 if(/^(?:com\.google\.Chrome|org\.chromium|\.?com\.\w+)[\w.]*\.\w{6}$/.test(basename(own)))await rm(own,{recursive:true,force:true}).catch(()=>{})
}
const running=pid=>{try{process.kill(pid,0);return true}catch(e){return e.code==='EPERM'}}
export async function clearOld(){for(const n of await readdir(tmpdir()).catch(()=>[])){const m=/^workbench-(?:page|eyes)-(\d+)-\w{6}$/.exec(n);if(m&&!running(Number(m[1])))await clear(join(tmpdir(),n))}}
export const NO_BROWSER='这台电脑上没有找到 Chrome 或 Edge，做不了 PDF。可以先下载网页版，打开后点打印，选「存储为 PDF」'
// fn(page) with page.open(html) and page.send(method,params). Whatever happens, the browser and its folder go away.
export async function withPage(fn,{browser=findBrowser(),signal,ms=90000}={}){
 if(!browser)throw Object.assign(Error(NO_BROWSER),{code:'browser'})
 signal?.throwIfAborted()
 const dir=await privateFolder('page')
 let child=null,timer=null,stop=()=>{}
 try{
  child=spawn(browser,[...FLAGS,'--user-data-dir='+join(dir,'profile'),'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe'],windowsHide:true,env:Object.fromEntries(Object.entries(process.env).filter(([k])=>KEEP.test(k)))})
  const calls=new Map(),ears=new Map(),gone=new Promise((_,bad)=>{
   stop=why=>{const e=Object.assign(Error(why),{code:signal?.aborted?'cancelled':'browser'});for(const c of calls.values())c.bad(e);calls.clear();bad(e)}
   child.on('error',()=>stop('浏览器没有打开，PDF 没有做成。可以先下载网页版再打印'))
   child.on('exit',()=>stop('浏览器中途关掉了，PDF 没有做成。再试一次，或者下载网页版再打印'))
   timer=setTimeout(()=>stop('做 PDF 花的时间太久，先停下了。图片多的话拆成几份再试'),ms)
  });gone.catch(()=>{})
  const quit=()=>stop('已经停下');signal?.addEventListener('abort',quit,{once:true})
  let n=0,rest=[]
  child.stdio[3].on('error',()=>{});child.stdio[4].on('error',()=>{})
  child.stdio[4].on('data',b=>{
   for(let i;(i=b.indexOf(0))>=0;b=b.subarray(i+1)){
    const text=Buffer.concat([...rest,b.subarray(0,i)]).toString('utf8');rest=[]
    let m;try{m=JSON.parse(text)}catch{continue}
    const c=calls.get(m.id);if(c){calls.delete(m.id);m.error?c.bad(Object.assign(Error('浏览器没有办成这一步'),{detail:m.error.message})):c.ok(m.result)}
    else if(m.method)ears.get(m.method)?.(m.params)
   }
   if(b.length)rest.push(b)
  })
  const call=(method,params={},sessionId)=>new Promise((ok,bad)=>{const id=++n;calls.set(id,{ok,bad});child.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0')})
  const once=name=>new Promise(ok=>ears.set(name,v=>{ears.delete(name);ok(v)}))
  const work=async()=>{
   const {targetId}=await call('Target.createTarget',{url:'about:blank'}),{sessionId}=await call('Target.attachToTarget',{targetId,flatten:true}),send=(m,p)=>call(m,p,sessionId)
   await send('Page.enable');await send('Network.enable');await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0}).catch(()=>{})
   const page={send,dir,
    async open(html){const file=join(dir,'page'+(++n)+'.html');await writeFile(file,html,{mode:0o600});const up=once('Page.loadEventFired');await send('Page.navigate',{url:pathToFileURL(file).href});await up;await page.ask('document.fonts.ready.then(()=>1)')},
    async ask(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Object.assign(Error('浏览器没有办成这一步'),{detail:r.exceptionDetails.exception?.description||r.exceptionDetails.text});return r.result.value}}
   const out=await fn(page)
   await Promise.race([call('Browser.close').catch(()=>{}),new Promise(r=>setTimeout(r,1500))]);return out
  }
  try{return await Promise.race([work(),gone])}finally{signal?.removeEventListener('abort',quit)}
 }finally{
  clearTimeout(timer)
  if(child?.pid&&child.exitCode===null&&child.signalCode===null){const over=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await Promise.race([over,new Promise(r=>setTimeout(r,2000))])}
  await clear(dir)
 }
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const strip=(left,right)=>'<div style="width:100%;margin:0 18mm;display:flex;justify-content:space-between;font:8px \'PingFang SC\',\'Microsoft YaHei\',sans-serif;color:#8a8f98"><span>'+left+'</span><span>'+right+'</span></div>'
// Runs in the page. A figure, a date or a short name is not broken over two lines, and longer words keep a column one can
// read: the type of the table gets smaller first, down to the given share. → true when a table does not fit even so.
const settle=least=>{
 let tight=false
 for(const t of document.querySelectorAll('table')){
  const cells=[...t.querySelectorAll('th,td')],box=getComputedStyle(t.parentElement),room=t.parentElement.clientWidth-parseFloat(box.paddingLeft)-parseFloat(box.paddingRight)
  const keep=em=>{for(const c of cells){const s=c.textContent.trim(),whole=em&&s.length<5||s.length<25&&/^[\d\s.,:%¥￥$€+\-\u2010-\u2015−\/年月日元×xX*()（）#]+$/.test(s);c.style.whiteSpace=whole?'nowrap':'';c.style.minWidth=whole||!em?'':Math.min(em,s.length)+'em'}}
  const fits=()=>{for(const k of [1,.93,.86,.79,.72,.65].filter(k=>k>=least)){t.style.fontSize=k<1?14*k+'px':'';t.style.lineHeight=k<1?'1.5':'';for(const c of cells){c.style.paddingBlock=k<1?8*k+'px':'';c.style.paddingInline=k<1?10*k*k+'px':''}if(t.offsetWidth<=room+1)return true}return false}
  if([9,5].some(em=>{keep(em);return fits()}))continue
  tight=true;if(least>.7)continue
  keep(0);if(!fits())for(const c of cells)c.style.whiteSpace=''
 }
 return tight
}
// paper: an A4 page with the firm on top and page numbers below. Without it the page brings its own size (slides).
// across: the paper lies on its side, for tables with many columns. It also does when a table does not fit otherwise.
// → {pdf, wide, cut}: wide is how much of the page stuck out at the right before it was made to fit, cut how many texts
// are longer than their place on a slide; 0 is normal for both.
export async function toPDF(html,{firm='',title='',paper=true,across=false,...o}={}){
 return withPage(async page=>{
  await page.open(html)
  // Measured as it will be printed: 174 mm between the margins.
  if(paper){
   const lay=async()=>{await page.send('Emulation.setDeviceMetricsOverride',{width:across?985:658,height:across?640:930,deviceScaleFactor:1,mobile:false});if(across)await page.ask("document.head.insertAdjacentHTML('beforeend','<style>@page{size:A4 landscape}</style>')");return page.ask('('+settle+')('+(across?.65:.79)+')')}
   await page.send('Emulation.setEmulatedMedia',{media:'print'});if(await lay()&&!across){across=true;await lay()}
  }
  const wide=paper?await page.ask('document.documentElement.scrollWidth>innerWidth+2?document.documentElement.scrollWidth/innerWidth:0'):0
  if(paper)await page.send('Emulation.clearDeviceMetricsOverride')
  const cut=paper?0:await page.ask('[...document.querySelectorAll(".tx")].filter(b=>b.scrollHeight>b.clientHeight+3||b.scrollWidth>b.clientWidth+3).length')
  const r=await page.send('Page.printToPDF',{printBackground:true,preferCSSPageSize:true,...(paper?{displayHeaderFooter:true,scale:wide?Math.max(.5,1/wide):1,
   headerTemplate:strip(esc(firm),''),footerTemplate:strip(esc([...title].slice(0,60).join('')),'第 <span class="pageNumber"></span> 页，共 <span class="totalPages"></span> 页')}:{})})
  return {pdf:Buffer.from(r.data,'base64'),wide,cut}
 },o)
}
// Pictures that office programs cannot show (webp) or that lie on their side: drawn once by the browser, upright.
export async function redraw(bytes,mime,{max=2400,...o}={}){
 return withPage(async page=>{
  await page.open('<!DOCTYPE html><meta charset="utf-8"><img src="data:'+mime+';base64,'+bytes.toString('base64')+'">')
  const url=await page.ask('(async()=>{const i=document.images[0];await i.decode();const k=Math.min(1,'+Number(max)+'/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement("canvas");c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(i,0,0,c.width,c.height);return c.toDataURL("image/jpeg",.88)})()')
  return Buffer.from(url.slice(url.indexOf(',')+1),'base64')
 },o)
}
// What stands in the source has to stand in the PDF as well: every run of digits and letters is looked for. Only ever a hint.
export function missingFrom(source,printed){
 const flat=t=>String(t).normalize('NFKC').replace(/[\s,，]+/g,''),have=flat(printed)
 return [...new Set(String(source).replace(/!?\[[^\]]*\]\([^)]*\)/g,' ').normalize('NFKC').match(/\d[\d,.]*\d|[\u4e00-\u9fff]{4,12}/g)||[])].filter(w=>!have.includes(flat(w))).slice(0,20)
}
// ---------- what the boss downloads ----------
export const HINT='这台电脑上没有找到 Chrome 或 Edge，先给您网页版：按 Ctrl+P（苹果电脑按 ⌘P），目标选「存储为 PDF」'
const PPTX='application/vnd.openxmlformats-officedocument.presentationml.presentation',DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
// A table of the assistant as a paper, figures written the way one reads them.
function tableText(d){
 const cell=c=>String(c??'').replace(/[|\n]/g,' '),show=(v,type)=>typeof v!=='number'?cell(v):type==='money'?v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):cell(v)
 const one=t=>{const cols=(t.columns||[]).map(c=>typeof c==='object'&&c?c:{name:c});return '| '+cols.map(c=>cell(c.name)).join(' | ')+' |\n|'+cols.map(()=>'---|').join('')+'\n'+(t.rows||[]).map(r=>'| '+cols.map((c,i)=>show(r[i],c.type)).join(' | ')+' |').join('\n')}
 return d.sheets?.length?d.sheets.map(s=>'## '+(s.name||'')+'\n\n'+one(s)).join('\n\n'):one(d)
}
// What formats a finished paper can be had in, the first one being what it was asked for.
export const formatsOf=a=>{const l=a.data?.slides?['pptx','pdf','docx','md','html']:a.kind==='table'?['xlsx','csv','pdf']:['docx','pdf','md','html'],as=a.data?.as;return l.includes(as)?[as,...l.filter(x=>x!==as)]:l}
// a: a stored paper → {bytes,mime,ext}. load(ref) brings the bytes of a picture (references as findPicture gives them).
// Without a browser, or when it fails, the page itself is handed over with a line on how to print it.
export async function makeFile(a,as,{eyes,load=()=>null,firm='',brand={},log=null,browser=findBrowser,signal}={}){
 const pictures=new Map(),d=a.data||{},title=a.title,table=a.kind==='table'
 for(const [raw,ref] of Object.entries(d.pics||{})){const b=await Promise.resolve(load(ref)).catch(()=>null),p=b&&await eyes.fit(Buffer.from(b));if(p)pictures.set(raw,p)}
 const markdown=table?tableText(d):a.kind==='message'?String(d.text||''):String(d.markdown||'')
 if(as==='docx')return {bytes:writeDocx({title,markdown,firm,pictures}),mime:DOCX,ext:'docx'}
 if(as==='html')return {bytes:Buffer.from(toHTML({title,markdown,firm,pictures})),mime:'text/html; charset=utf-8',ext:'html'}
 let logo=null;const m=/^data:image\/(?:png|jpeg|webp);base64,(.+)$/.exec(brand.logo||'');if(d.slides&&m)logo=await eyes.fit(Buffer.from(m[1],'base64'))
 const deck=o=>({title,slides:d.slides,pictures,firm,accent:brand.accent||'',logo,...o})
 if(as==='pptx')return {bytes:writePptx(deck()),mime:PPTX,ext:'pptx'}
 const page=hint=>d.slides?slidesHTML(deck({hint})):toHTML({title,markdown,firm:hint?firm:'',pictures,hint}),web=hint=>({bytes:Buffer.from(page(hint)),mime:'text/html; charset=utf-8',ext:'html'}),exe=browser()
 if(!exe)return web(HINT)
 try{
  const {pdf,wide,cut}=await toPDF(page(),{firm,title,paper:!d.slides,across:table&&Math.max(d.columns?.length||0,...(d.sheets||[]).map(s=>s.columns?.length||0))>7,browser:exe,signal,ms:180000})
  // A look at one's own work: words that did not arrive in print. It is noted for whoever maintains this, never in the way.
  setImmediate(async()=>{try{const lost=missingFrom(d.slides?JSON.stringify(d.slides.map(s=>[s.title,s.points,s.table])):markdown,(await readDocument('x.pdf',pdf)).text||'').length;if(wide||cut||lost)log?.info?.('brain-pdf',{wide:Math.round(wide*100)/100,cut,lost})}catch{}})
  return {bytes:pdf,mime:'application/pdf',ext:'pdf'}
 }catch(e){if(signal?.aborted)throw e;log?.warn?.('brain-pdf',{msg:String(e.detail||e.message).slice(0,160)});return web(e.message.split('。')[0]+'。先给您网页版：按 Ctrl+P（苹果电脑按 ⌘P），目标选「存储为 PDF」')}
}
