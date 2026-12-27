// 信息源: folders of documents the assistant may search, and calendars it follows.
// Folders are read only: nothing here writes, moves or deletes anything in them. A scan notes every document, reads only
// what changed since the last time, and does the heavy part in a worker thread so the page stays quick and a broken file
// can be given up on. The words on pictures and scanned pages are read afterwards, one by one, on this computer
// (eyes.mjs). What cannot be read at all is noted with its name, so that it can still be found.
// Calendars come from a public https address or a pasted .ics file. Their events are written with `c-events` under
// `cal:<id>`; an event of any other origin is never touched. The address is a secret and is kept in a private file
// next to the database, never in a table, a log line or an answer.
import {promises as fsp,constants,readFileSync,writeFileSync,renameSync,rmSync,realpathSync,chmodSync} from 'node:fs'
import {join,sep,basename} from 'node:path'
import {homedir} from 'node:os'
import {randomBytes,createHash} from 'node:crypto'
import {deflateRawSync,inflateRawSync,gunzipSync,inflateSync,brotliDecompressSync} from 'node:zlib'
import {DatabaseSync} from 'node:sqlite'
import {Worker} from 'node:worker_threads'
import {promises as dns} from 'node:dns'
import {BlockList,isIP} from 'node:net'
import https from 'node:https'
import {fail} from '../http.mjs'
import {today} from '../domain.mjs'
import {watchPathProblem,cleanWatchPath,chatAppDir,ODD_NAME} from '../watch.mjs'
import {parseICS,calendarName,localZone} from '../ics.mjs'
export const TYPES=['docx','docm','xlsx','xlsm','pptx','csv','tsv','txt','md','pdf']
const PICTURES=['jpg','jpeg','png','webp','heic','heif','bmp','tif','tiff']
// Written by old office programs: people expect these to be found, so the folder says that they are not read.
const OLD_TYPES=['doc','xls','ppt','wps','et','dps']
export const MAX_FILE=30*1024*1024,MAX_FILES=20000,MAX_ENTRIES=200000,MAX_DEPTH=12,MAX_CHARS=400000,PART=8000
// Text kept per space. It travels with every backup, so it is capped (and stored compressed).
export const MAX_TOTAL=60000000
export const FOLDER_EVERY=10*60*1000,CALENDAR_EVERY=30*60*1000,MAX_ICS=5*1024*1024,ICS_WAIT=15000
const MAX_SOURCES=20,MAX_EVENTS=1000,MAX_STORED=1950,BATCH=400,READ_WAIT=60000,SLICE=12
const iso=ms=>ms?new Date(ms).toISOString():''
const chinese=t=>/^[\u4e00-\u9fff「]/.test(t)
const J=(t,d)=>{try{return JSON.parse(t)??d}catch{return d}}
const oneLine=v=>String(v).normalize('NFC').replace(new RegExp(ODD_NAME.source,'gu'),' ')
// A picture or scan whose words are still to be read carries this note; it is also what the next round looks for.
const WAITING='图上的字还在认，过一会儿就能按内容搜到',UNSEEN='这是图片，这台电脑上没有现成的识字功能，只能按文件名找'
const OLD='旧格式，内容读不了，只记了名字。用 WPS 或 Office 另存为 docx、xlsx 或 pptx 就能读',BIG='文件超过 30 MB，内容没有读，只记了名字'
// Said by office.mjs about a scan before the words on pictures could be read here.
const SCAN=/^这份 PDF (?:看起来是扫描件|里没有读到文字)/
const extOf=name=>(/\.([A-Za-z0-9]{1,6})$/.exec(name)||[])[1]?.toLowerCase()||''
// Lets other requests in when the present piece of work has taken long enough.
const pacer=()=>{let t=performance.now();return async()=>{if(performance.now()-t<SLICE)return;await new Promise(r=>setImmediate(r));t=performance.now()}}
// ---------- words ----------
// Same length as the input, so a position in the folded text is a position in the original.
export function fold(v){
 const t=String(v??'').normalize('NFC').replace(/[\uff01-\uff5e]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/\u3000/g,' '),low=t.toLowerCase()
 return low.length===t.length?low:t.replace(/[A-Z]/g,c=>c.toLowerCase())
}
const RUNS=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|[\p{L}\p{N}\p{M}]+?(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[^\p{L}\p{N}\p{M}]|$)/gu
const CJK=/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
// Chinese has no spaces, so a run of characters is indexed as overlapping pairs plus its last character:
// 装修合同 → 装修 修合 合同 同. A phrase is then a sequence of neighbouring pieces.
function pieces(folded,{closed=true}={}){
 const out=[],runs=folded.match(RUNS)||[]
 for(const [i,r] of runs.entries()){
  if(!CJK.test(r)){out.push(r.slice(0,64));continue}
  const c=[...r]
  for(let k=0;k<c.length-1;k++)out.push(c[k]+c[k+1])
  if(closed||i<runs.length-1||c.length===1)out.push(c.at(-1))
 }
 return out
}
// Pairs with a word like 的 or 怎么 in them say little about what is asked for.
const WEAK=/[的了是在和与及就都也还吗呢吧啊呀么怎什哪谁这那我你他她它们请把给被让帮个些]/
// ---------- one document → what is stored ----------
const strip=t=>String(t??'').normalize('NFC').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'')
function split(text){
 const out=[]
 for(let i=0;i<text.length;){
  let end=Math.min(text.length,i+PART)
  if(end<text.length){
   const near=text.lastIndexOf('\n',end)
   if(near>i+PART*0.6)end=near+1
   else if(/[\ud800-\udbff]/.test(text[end-1]))end--
  }
  out.push(text.slice(i,end));i=end
 }
 return out
}
// Rows of a table are kept as rows (for sums), and as text (for searching).
function keepSheets(sheets){
 let room=MAX_CHARS,left=0
 const out=[]
 for(const s of sheets){
  const rows=[]
  for(const r of Array.isArray(s?.rows)?s.rows:[]){
   const n=JSON.stringify(r)?.length||0
   if(n>room){left++;room=0;continue}
   room-=n;rows.push(r)
  }
  out.push({name:String(s?.name??'').slice(0,80),rows})
 }
 return {sheets:out,left}
}
export function prepare(d){
 const table=Array.isArray(d?.sheets)&&d.sheets.length?keepSheets(d.sheets):null
 const whole=table?table.sheets.map(s=>(table.sheets.length>1?'# '+s.name+'\n':'')+s.rows.map(r=>(Array.isArray(r)?r:[r]).map(c=>c===null||c===undefined?'':String(c)).join(' | ')).join('\n')).join('\n\n'):strip(d?.text)
 const text=strip(whole).slice(0,MAX_CHARS),notes=[]
 if(d?.note)notes.push(String(d.note).slice(0,200))
 if(whole.length>MAX_CHARS||table?.left)notes.push('文件很长，只读了前面一部分')
 return {kind:String(d?.kind||'text'),chars:text.length,note:notes.join('；'),
  parts:split(text).map(t=>({data:deflateRawSync(Buffer.from(t)),words:pieces(fold(t)).join(' ')})),
  sheets:table?deflateRawSync(Buffer.from(JSON.stringify(table.sheets))):null,
  // Words that are only in a picture, for eyes.mjs.
  ...(d?.kind==='image'&&!text||d?.scans?.length?{look:true}:{})}
}
const unzip=b=>inflateRawSync(b).toString('utf8')
// Runs inside the worker thread.
export async function work(job){
 if(job.kind==='ics')return parseICS(job.bytes,job.options)
 if(job.kind==='text')return prepare(job.doc)
 const {readDocument}=await import('../office.mjs')
 if(job.kind==='read')return readDocument(job.name,Buffer.from(job.bytes))
 return prepare(await readDocument(job.name,Buffer.from(job.bytes)))
}
const THREAD='const {parentPort:p,workerData:w}=require("node:worker_threads");const m=import(w);p.on("message",async j=>{try{p.postMessage({ok:true,value:await (await m).work(j)})}catch(e){p.postMessage({ok:false,error:String(e&&e.message||"").slice(0,300)})}})'
// One worker, one job at a time: who asks in between waits, for an answer does not say which file it belongs to. A job
// that takes too long or runs out of memory ends the worker, not the program.
export function createHelper(){
 let w=null,line=Promise.resolve()
 const stop=()=>{const x=w;w=null;x?.terminate().catch(()=>{})}
 const run=(job,wait)=>{const p=line.then(()=>once(job,wait));line=p.catch(()=>{});return p}
 function once(job,wait){
  if(!w){w=new Worker(THREAD,{eval:true,workerData:import.meta.url,resourceLimits:{maxOldGenerationSizeMb:768},execArgv:[]});w.unref();w.on('error',()=>{})}
  const mine=w
  return new Promise((ok,bad)=>{
   const end=(f,v,kill)=>{clearTimeout(timer);mine.off('message',done);mine.off('error',broke);mine.off('exit',gone);if(kill&&w===mine)stop();f(v)}
   const done=m=>m.ok?end(ok,m.value):end(bad,Error(m.error)),broke=()=>end(bad,Error('这个文件太复杂，读不出来'),true),gone=()=>end(bad,Error('读取停下了'),true)
   const timer=setTimeout(()=>end(bad,Error('这个文件读得太久，先放下了'),true),wait)
   mine.on('message',done);mine.on('error',broke);mine.on('exit',gone)
   // A file read for this job only is handed over instead of copied.
   const b=job.bytes,own=job.kind==='doc'&&b.byteLength===b.buffer.byteLength
   mine.postMessage(own?{...job,bytes:new Uint8Array(b.buffer)}:job,own?[b.buffer]:[])
  })
 }
 // rest(): lets the worker go once nobody waits for it any more.
 return {run,stop,rest(){line=line.then(stop)}}
}
// ---------- folders ----------
// 「Client Files」 is an ordinary folder name, 「XXChat Files」 is not.
const CHATTY=/chat|weixin|wxwork|tencent|qq|msg|messag|talk|lark|feishu|telegram|whatsapp|skype|teams|slack/i
// 「iCloud 云盘」, OneDrive, Dropbox and the like keep his own folders below ~/Library on a Mac.
const CLOUD=/^(.*[\\/])Library[\\/](?:Mobile Documents[\\/]com~apple~CloudDocs|CloudStorage[\\/][^\\/]+)(?=[\\/])/i
const appDir=p=>chatAppDir(String(p).replace(CLOUD,'$1cloud').split(/[\\/]/).map(x=>/^[a-z0-9._-]+[ _]files$/i.test(x)&&!CHATTY.test(x)?'x':x).join('/'))
const SYSTEM=/^(?:\/(?:System|usr|bin|sbin|etc|private\/etc|dev|proc|sys|boot|cores|Applications)(?:\/|$)|\/(?:Users|home|Volumes|mnt|media|opt|tmp|var|private|private\/var|private\/tmp)\/?$|[A-Z]:\\(?:Windows|Program Files|Program Files \(x86\)|ProgramData)(?:\\|$)|[A-Z]:\\Users\\?$)/i
export function folderProblem(raw,{home=homedir(),dataDir='',folders=[]}={}){
 const r=watchPathProblem(raw,{home,dataDir,dirs:[]})
 let real=r.real
 if(!real){
  try{real=realpathSync.native(cleanWatchPath(raw,home))}catch{}
  // Its one rule that is too strict here is the name rule for chat programs' folders.
  if(!/聊天软件自己/.test(r.why)||!real)return {why:r.why.replaceAll('聊天记录','资料')}
 }
 if(appDir(real))return {why:'这是别的软件自己存数据的位置，不能当资料文件夹。请选平时放文档的那个文件夹'}
 let own=home;try{own=realpathSync.native(home)}catch{}
 if(own&&own.startsWith(real+sep))return {why:'不能读所有人的用户文件夹，请选具体放资料的那个文件夹'}
 if(SYSTEM.test(real))return {why:'这是系统自己的文件夹，请选具体放资料的那个文件夹'}
 if(real.split(sep).some(x=>x.startsWith('.')&&x.length>1))return {why:'这是隐藏的文件夹，请选平时看得见的资料文件夹'}
 const at=x=>x.endsWith(sep)?x:x+sep
 const same=folders.find(f=>f.path===real);if(same)return {why:'这个文件夹已经加过了（「'+same.name+'」）'}
 const over=folders.find(f=>at(real).startsWith(at(f.path))||at(f.path).startsWith(at(real)))
 if(over)return {why:'和已经加过的「'+over.name+'」重叠了，一个在另一个里面，不用加两遍'}
 return {why:'',real}
}
const SKIP_DIR=/^(?:node_modules|__MACOSX|\$RECYCLE\.BIN|System Volume Information)$|\.(?:app|pages|numbers|key|rtfd|photoslibrary|bundle|framework)$/i
const SKIP_FILE=/^(?:\.|~\$|~.*\.tmp$)/
const MISSING=new Set(['ENOENT','ENOTDIR'])
// Lists the files of a folder without following links: documents, pictures, and what is only noted by name with the
// reason why. `closed()` stops it early.
export async function listFolder(root,{closed=()=>false}={}){
 const files=[],pictures=[],named=[],blind=[],queue=[['',1]]
 let seen=0,skipped=0,old=0,truncated=false
 const pause=pacer()
 while(queue.length&&!closed()){
  const [rel,level]=queue.shift()
  let names
  try{names=await fsp.readdir(rel?join(root,...rel.split('/')):root)}
  catch(e){if(!rel)throw e;blind.push(rel+'/');skipped++;continue}
  names.sort()
  for(const name of names){
   if(++seen>MAX_ENTRIES||files.length+pictures.length+named.length>=MAX_FILES){truncated=true;queue.length=0;break}
   if(SKIP_FILE.test(name))continue
   if(ODD_NAME.test(name)){skipped++;continue}
   const path=rel?rel+'/'+name:name,abs=join(root,...path.split('/'))
   let st
   try{st=await fsp.lstat(abs)}catch(e){if(!MISSING.has(e?.code)){blind.push(path);skipped++}continue}
   if(st.isSymbolicLink())continue
   if(st.isDirectory()){
    if(SKIP_DIR.test(name)||appDir(abs))continue
    if(level>=MAX_DEPTH)skipped++
    else queue.push([path,level+1])
    continue
   }
   if(!st.isFile()||!st.size)continue
   const ext=extOf(name),dated=OLD_TYPES.includes(ext),picture=PICTURES.includes(ext),f={rel:path,size:st.size,mtime:Math.floor(st.mtimeMs)}
   if(!dated&&!picture&&!TYPES.includes(ext))continue
   if(dated){old++;named.push({...f,why:OLD})}
   else if(st.size>MAX_FILE)named.push({...f,why:BIG})
   else (picture?pictures:files).push(f)
   await pause()
  }
 }
 return {files,pictures,named,blind,skipped,old,truncated}
}
const later=()=>Object.assign(Error('文件正在变'),{later:true})
// Reads one listed file: no link anywhere on the way, still the same file after reading, unchanged meanwhile.
export async function readListed(root,f){
 const parts=f.rel.split('/'),file=join(root,...parts)
 let p=root
 for(const x of parts.slice(0,-1)){p=join(p,x);const s=await fsp.lstat(p);if(s.isSymbolicLink()||!s.isDirectory())throw later()}
 const h=await fsp.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
 try{
  const a=await h.stat()
  if(!a.isFile()||a.size!==f.size||Math.floor(a.mtimeMs)!==f.mtime)throw later()
  const buf=Buffer.alloc(a.size)
  let off=0
  while(off<a.size){const {bytesRead:n}=await h.read(buf,off,a.size-off,off);if(!n)break;off+=n}
  const b=await h.stat(),c=await fsp.lstat(file)
  if(off<a.size||b.size!==a.size||b.mtimeMs!==a.mtimeMs||c.isSymbolicLink()||c.ino!==a.ino||c.dev!==a.dev||await fsp.realpath(file)!==file)throw later()
  return buf
 }finally{await h.close().catch(()=>{})}
}
const limited=(promise,ms,text)=>{let t;return Promise.race([promise,new Promise((_,bad)=>{t=setTimeout(()=>bad(Error(text)),ms);t.unref?.()})]).finally(()=>clearTimeout(t))}
// ---------- calendar addresses ----------
const closedNet=new BlockList()
for(const [a,n] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]])closedNet.addSubnet(a,n,'ipv4')
for(const [a,n] of [['2001::',32],['2001:db8::',32],['2002::',16]])closedNet.addSubnet(a,n,'ipv6')
const FAKE=new BlockList();FAKE.addSubnet('198.18.0.0',15,'ipv4')
const open6=new BlockList();open6.addSubnet('2000::',3,'ipv6')
// May this address be reached? Everything that is not plainly on the public internet is refused.
export function publicAddress(ip,{named=false}={}){
 ip=String(ip||'').replace(/^\[|\]$/g,'').replace(/%.*$/,'')
 const kind=isIP(ip)
 if(kind===4)return !closedNet.check(ip,'ipv4')&&(named||!FAKE.check(ip,'ipv4'))
 if(kind!==6)return false
 // An IPv4 address inside an IPv6 one (::ffff:10.0.0.1, or NAT64 on some phone networks) counts as what it is.
 const host=new URL('http://['+ip+']').hostname.slice(1,-1),m=/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
 if(m){const a=parseInt(m[1],16),b=parseInt(m[2],16);return publicAddress([a>>8,a&255,b>>8,b&255].join('.'))}
 return open6.check(ip,'ipv6')&&!closedNet.check(ip,'ipv6')
}
// The answers for a name. A proxy that answers with 198.18.x.x often adds an address of its own for IPv6 (fc00::…), which is
// left out: nothing is sent there, and the page is reached through the other one.
export const answers=found=>{const all=[found].flat().map(a=>typeof a==='string'?{address:a,family:isIP(a)}:a).filter(Boolean);return all.some(a=>a.family===4&&FAKE.check(a.address,'ipv4'))?all.filter(a=>a.family!==6||publicAddress(a.address)):all}
// 「webcal://」 is https with another name. Returns a URL or throws the reason.
export function calendarUrl(raw){
 const t=String(raw??'').trim().replace(/^["'「<]+|["'」>]+$/g,'').replace(/^webcals?:\/\//i,'https://')
 if(!t)throw fail(400,'把日历的订阅链接贴进来',{field:'url'})
 let u
 try{u=new URL(t)}catch{throw fail(400,'这不像日历链接，应该是 https 或 webcal 开头',{field:'url'})}
 if(t.length>2000)throw fail(400,'链接太长了，核对一下是不是多贴了内容',{field:'url'})
 if(u.protocol!=='https:')throw fail(400,'日历链接要以 https 或 webcal 开头',{field:'url'})
 if(u.username||u.password)throw fail(400,'链接里带了用户名和密码，这样不安全。请换成日历软件给的订阅链接',{field:'url'})
 const host=u.hostname.toLowerCase().replace(/\.$/,''),ip=isIP(host.replace(/^\[|\]$/g,''))
 if(ip?!publicAddress(host):!host.includes('.')||/(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host))throw fail(400,'这个链接指向公司内网或这台电脑，读不了。需要一个外网能打开的订阅链接',{field:'url'})
 u.hash=''
 return u
}
const NETWORK={ENOTFOUND:'找不到这个网址，核对一下链接，或者看看网络通不通',EAI_AGAIN:'网络好像断了，过一会儿会自动再试'}
// Connects to exactly the address that was checked: the name is not looked up a second time, so it cannot point
// somewhere else in between. The certificate is still checked against the name.
export function download(url,{addresses,signal,limit=MAX_ICS,request=https.request}){
 const one=a=>new Promise((ok,bad)=>{
  const req=request({host:a.address,family:a.family,servername:isIP(url.hostname.replace(/^\[|\]$/g,''))?undefined:url.hostname.replace(/\.$/,''),port:url.port||443,path:url.pathname+url.search,method:'GET',agent:false,signal,timeout:ICS_WAIT,
   headers:{Host:url.host,Accept:'text/calendar, text/plain;q=0.5, */*;q=0.1','Accept-Encoding':'gzip, identity','User-Agent':'calendar-subscription/1.0'}},res=>{
   const bufs=[];let n=0
   res.on('data',b=>{n+=b.length;if(n>limit){bad(Error('这个日历超过 5 MB，太大了'));res.destroy()}else bufs.push(b)})
   res.on('error',bad);res.on('aborted',()=>bad(Error('日历没有收完整，过一会儿会自动再试')))
   res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body:Buffer.concat(bufs)}))
  })
  req.on('timeout',()=>req.destroy(Error('等了太久没有回应，过一会儿会自动再试')))
  req.on('error',bad);req.end()
 })
 return (async()=>{
  let last
  for(const a of addresses.slice(0,4))try{return await one(a)}catch(e){last=e;if(signal?.aborted||!['ECONNREFUSED','EHOSTUNREACH','ENETUNREACH','ETIMEDOUT','EADDRNOTAVAIL','ECONNRESET'].includes(e?.code))throw e}
  throw last||Error('连不上这个日历，过一会儿会自动再试')
 })()
}
const header=(h,k)=>typeof h?.get==='function'?h.get(k):h?.[k]
async function plainBody(r){
 let b=r.body
 if(typeof b==='string')b=Buffer.from(b)
 else if(!(b instanceof Uint8Array))b=typeof r.arrayBuffer==='function'?Buffer.from(await r.arrayBuffer()):Buffer.alloc(0)
 const big=()=>Error('这个日历超过 5 MB，太大了')
 if(b.length>MAX_ICS)throw big()
 const enc=String(header(r.headers,'content-encoding')||'').toLowerCase(),un={gzip:gunzipSync,'x-gzip':gunzipSync,deflate:inflateSync,br:brotliDecompressSync}[enc]
 if(!un)return b
 try{return un(b,{maxOutputLength:MAX_ICS})}catch(e){throw e?.code==='ERR_BUFFER_TOO_LARGE'?big():Error('日历的内容解不开，过一会儿会自动再试')}
}
// Every hop is checked anew: https only, no credentials, a public address.
export async function fetchCalendar(raw,{fetcher=download,lookup=h=>dns.lookup(h,{all:true,verbatim:true}),wait=ICS_WAIT}={}){
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),wait)
 const go=async()=>{
  let url=calendarUrl(raw)
  for(let hop=0;hop<=5;hop++){
   const host=url.hostname.replace(/^\[|\]$/g,''),ip=isIP(host)
   const found=ip?[{address:host,family:ip}]:answers(await lookup(host))
   if(!found.length)throw Object.assign(Error(''),{code:'ENOTFOUND'})
   // Proxies on this computer often answer every name with 198.18.x.x; that range is no one's office network.
   if(!found.every(a=>publicAddress(a?.address,{named:!ip})))throw Error('这个链接指向公司内网或这台电脑，读不了。需要一个外网能打开的订阅链接')
   const r=await fetcher(url,{addresses:found,signal:stop.signal,limit:MAX_ICS,redirect:'manual'})
   if([301,302,303,307,308].includes(r.status)){
    const to=header(r.headers,'location')
    if(!to)throw Error('这个日历的链接转来转去打不开，请重新复制一次')
    let next;try{next=new URL(to,url)}catch{throw Error('这个日历的链接转来转去打不开，请重新复制一次')}
    try{url=calendarUrl(next.href)}catch{throw Error('这个链接转到了不能读的地方，没有打开')}
    continue
   }
   if(r.status===401||r.status===403)throw Error('对方不让看这个日历，链接可能过期了，去日历软件里重新复制一次')
   if(r.status===404||r.status===410)throw Error('这个日历链接已经失效，去日历软件里重新复制一次')
   if(r.status!==200)throw Error('对方的日历服务现在打不开，过一会儿会自动再试')
   return plainBody(r)
  }
  throw Error('这个日历的链接转来转去打不开，请重新复制一次')
 }
 try{
  const limit=new Promise((_,bad)=>stop.signal.addEventListener('abort',()=>bad(Error('等了太久没有回应，过一会儿会自动再试')),{once:true}))
  return await Promise.race([go(),limit])
 }catch(e){
  // Raw network errors may contain the address, so only fixed sentences leave this function.
  if(chinese(e?.message||''))throw e
  throw Error(NETWORK[e?.code]||(/CERT|SSL|TLS|SELF_SIGNED|ALTNAME/i.test(String(e?.code))?'对方网站的安全证书不对，没有打开':'连不上这个日历，过一会儿会自动再试'))
 }finally{clearTimeout(timer)}
}
// ---------- the word index ----------
// A cache in its own file: it can always be rebuilt from the stored text, stays out of backups, and repairs itself
// after a restore because it compares which parts it holds with which parts exist.
function openIndex(file,log){
 let db=null
 const wipe=()=>{try{db?.close()}catch{}db=null;for(const x of ['','-wal','-shm'])rmSync(file+x,{force:true})}
 function open(){
  if(db)return db
  for(let i=0;i<2;i++){
   try{
    db=new DatabaseSync(file,{timeout:2000})
    try{chmodSync(file,0o600)}catch{}
    db.exec("PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;CREATE TABLE IF NOT EXISTS have(id INTEGER PRIMARY KEY);CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(body,space,content='',contentless_delete=1,tokenize='unicode61 remove_diacritics 0')")
    db.prepare('SELECT COUNT(*) FROM have').get()
    return db
   }catch(e){log?.warn?.('brain-index',{msg:String(e?.message||'').slice(0,120)});wipe()}
  }
  throw Error('搜索用的索引打不开')
 }
 // A damaged file is thrown away and the next sync writes a new one. A refused query (1) or a locked file (5, 6) is
 // no reason for that.
 const guard=f=>{try{return f(open())}catch(e){log?.warn?.('brain-index',{msg:String(e?.message||'').slice(0,120)});if(![1,5,6].includes((e?.errcode||11)&255))wipe();return null}}
 return {
  guard,wipe,
  add:list=>guard(d=>{d.exec('BEGIN');try{const a=d.prepare('INSERT OR IGNORE INTO have(id) VALUES(?)'),b=d.prepare('INSERT INTO words(rowid,body,space) VALUES(?,?,?)');for(const x of list)if(a.run(x.id).changes)b.run(x.id,x.words,x.space);d.exec('COMMIT')}catch(e){try{d.exec('ROLLBACK')}catch{}throw e}return true}),
  drop:ids=>guard(d=>{if(!ids.length)return true;d.exec('BEGIN');try{const a=d.prepare('DELETE FROM have WHERE id=?'),b=d.prepare('DELETE FROM words WHERE rowid=?');for(const id of ids)if(a.run(id).changes)b.run(id);d.exec('COMMIT')}catch(e){try{d.exec('ROLLBACK')}catch{}throw e}return true}),
  find:(space,query,limit)=>guard(d=>d.prepare('SELECT rowid AS id FROM words WHERE words MATCH ? ORDER BY bm25(words,1,0) LIMIT ?').all('{space} : "'+space+'" AND {body} : ('+query+')',limit).map(r=>r.id))||[],
  count:(space,query)=>guard(d=>d.prepare('SELECT COUNT(*) AS n FROM words WHERE words MATCH ?').get('{space} : "'+space+'" AND {body} : ('+query+')').n)||0,
  sum:()=>guard(d=>d.prepare('SELECT COUNT(*) AS n,TOTAL(id%1000003) AS s FROM have').get()),
  ids:()=>guard(d=>new Set(d.prepare('SELECT id FROM have').all().map(r=>r.id)))||new Set(),
  close(){try{db?.close()}catch{}db=null}
 }
}
// ---------- the service ----------
export function createSources({store,log=null,home=homedir(),fetcher,lookup,now=()=>new Date(),readDocument=null,wait=ICS_WAIT,eyes=null}={}){
 store.table({name:'brain_sources',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_sources(id TEXT PRIMARY KEY,space TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,loc TEXT NOT NULL,count INTEGER NOT NULL DEFAULT 0,at INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',seen TEXT NOT NULL DEFAULT '{}',created INTEGER NOT NULL)"})
 store.table({name:'brain_docs',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_docs(id TEXT PRIMARY KEY,space TEXT NOT NULL,source TEXT NOT NULL,rel TEXT NOT NULL,name TEXT NOT NULL,kind TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL,mtime INTEGER NOT NULL,chars INTEGER NOT NULL DEFAULT 0,parts INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '',error TEXT NOT NULL DEFAULT '',at INTEGER NOT NULL,UNIQUE(source,rel))",after:['CREATE INDEX IF NOT EXISTS brain_docs_space ON brain_docs(space)']})
 // n = -1 holds the rows of a table file. A part is written once and never changed; its id is random, so the same id
 // always means the same text, also after a restore or on another computer.
 store.table({name:'brain_doc_parts',kind:'content',sql:'CREATE TABLE IF NOT EXISTS brain_doc_parts(id INTEGER PRIMARY KEY,doc TEXT NOT NULL,n INTEGER NOT NULL,data BLOB NOT NULL)',after:['CREATE UNIQUE INDEX IF NOT EXISTS brain_doc_parts_doc ON brain_doc_parts(doc,n)']})
 const db=store.db,index=openIndex(join(store.folder,'brain-index.sqlite'),log),helper=createHelper(),secretFile=join(store.folder,'brain-calendars.json')
 const busy=new Map()     // source id → promise of the work under way
 // A folder may take an hour to read; a calendar, which answers within seconds, does not wait behind it.
 const lines={folder:Promise.resolve(),calendar:Promise.resolve()},took=new Map(),seeing=new Map()
 let closed=false,timer=null,first=null,office,syncing=null,gazing=null,blocked={until:0,why:''}
 // Its own reader: a photo sent in a conversation does not wait behind a folder full of them.
 const reader=async()=>eyes||=(await import('./eyes.mjs')).createEyes({log})
 const ms=()=>+now()
 const row=id=>db.prepare('SELECT * FROM brain_sources WHERE id=?').get(String(id??''))
 const rows=space=>db.prepare('SELECT * FROM brain_sources WHERE space=? ORDER BY created,rowid').all(space)
 const alive=id=>!closed&&!!db.prepare('SELECT 1 FROM brain_sources WHERE id=?').get(id)
 function mine(space,id){const r=row(id);if(!r||r.space!==space)throw fail(404,'这个信息源已经不在了');return r}
 const waits=id=>db.prepare('SELECT COUNT(*) AS n FROM brain_docs WHERE source=? AND note=?').get(id,WAITING).n
 const pub=r=>{const n=r.kind==='folder'?waits(r.id):0,note=[n&&(ms()<blocked.until&&blocked.why?n+' 张图片或扫描件上的字没有认：'+blocked.why:'还有 '+n+' 张图片或扫描件上的字在认，认好了就能按内容搜'),r.note].filter(Boolean).join('；');return {id:r.id,kind:r.kind,name:r.name,where:r.kind==='file'?'导入的文件':r.loc,count:r.count,at:iso(r.at),error:r.error,busy:busy.has(r.id),...(note?{note}:{})}}
 const list=space=>rows(space).map(pub)
 const cleanName=(v,d)=>(oneLine(typeof v==='string'&&v.trim()?v:d).replace(/[\\/]/g,' ').replace(/\s+/g,' ').trim()||d).slice(0,40)
 function insert(space,kind,name,loc){
  if(rows(space).length>=MAX_SOURCES)throw fail(400,'信息源最多 '+MAX_SOURCES+' 个，先移除不用的')
  const id='s_'+randomBytes(6).toString('hex')
  db.prepare('INSERT INTO brain_sources(id,space,kind,name,loc,created) VALUES(?,?,?,?,?,?)').run(id,space,kind,name,loc,ms())
  return row(id)
 }
 const mark=(id,v)=>{if(!closed)for(const k of Object.keys(v))db.prepare('UPDATE brain_sources SET '+k+'=? WHERE id=?').run(v[k],id)}
 // Folders are read one after another; asking twice for the same source joins the work under way.
 function queue(id,work,lane='calendar'){
  if(busy.has(id))return busy.get(id)
  const p=lines[lane].then(()=>alive(id)?work():null).finally(()=>{if(busy.get(id)===p)busy.delete(id)})
  busy.set(id,p)
  lines[lane]=p.catch(()=>{})
  return p
 }
 // ----- addresses -----
 const secrets=()=>{try{return J(readFileSync(secretFile,'utf8'),{})}catch{return {}}}
 function setSecret(id,url){
  const v=secrets();if(url)v[id]=url;else delete v[id]
  writeFileSync(secretFile+'.tmp',JSON.stringify(v),{mode:0o600});renameSync(secretFile+'.tmp',secretFile)
 }
 // ----- folders -----
 // The program's own reader runs in the worker thread; another one (tests) runs here.
 async function inThread(){office??=await import('../office.mjs').then(m=>m.readDocument).catch(()=>null);return !readDocument||readDocument===office}
 const toParts=async(name,bytes)=>await inThread()?helper.run({kind:'doc',name,bytes},READ_WAIT):prepare(await readDocument(name,bytes))
 const whole=async(name,bytes)=>await inThread()?helper.run({kind:'read',name,bytes},READ_WAIT):readDocument(name,bytes)
 const partIds=doc=>db.prepare('SELECT id FROM brain_doc_parts WHERE doc=?').all(doc).map(r=>r.id)
 function forget(doc){
  const ids=partIds(doc)
  store.tx(()=>{db.prepare('DELETE FROM brain_doc_parts WHERE doc=?').run(doc);db.prepare('DELETE FROM brain_docs WHERE id=?').run(doc)})
  return ids
 }
 // Puts one file into the records. The source may have been removed while the file was read. `same`: only when the
 // record is still about the file as it was then.
 async function keep(src,f,old,out,error,pause,same=false){
  const id=old?.id||'doc_'+randomBytes(8).toString('hex'),gone=old?partIds(old.id):[],parts=[]
  let note=out?.note||''
  if(out?.chars){
   const used=db.prepare('SELECT TOTAL(chars) AS n FROM brain_docs WHERE space=? AND id<>?').get(src.space,id).n
   if(used+out.chars>MAX_TOTAL){out={...out,parts:[],sheets:null,chars:0};note='资料总量太大，这份只记了文件名'}
   for(const [n,p] of out.parts.entries())parts.push({id:parseInt(randomBytes(6).toString('hex'),16)+1,n,data:p.data,words:p.words,space:src.space})
  }
  const t=ms(),ok=store.tx(()=>{
   if(!alive(src.id)||same&&!db.prepare('SELECT 1 FROM brain_docs WHERE id=? AND size=? AND mtime=?').get(id,f.size,f.mtime))return false
   db.prepare('DELETE FROM brain_doc_parts WHERE doc=?').run(id)
   const add=db.prepare('INSERT INTO brain_doc_parts(id,doc,n,data) VALUES(?,?,?,?)')
   for(const p of parts)add.run(p.id,id,p.n,p.data)
   if(out?.sheets)add.run(parseInt(randomBytes(6).toString('hex'),16)+1,id,-1,out.sheets)
   db.prepare('INSERT INTO brain_docs(id,space,source,rel,name,kind,size,mtime,chars,parts,note,error,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,size=excluded.size,mtime=excluded.mtime,chars=excluded.chars,parts=excluded.parts,note=excluded.note,error=excluded.error,at=excluded.at').run(id,src.space,src.id,f.rel,oneLine(basename(f.rel)),out?.kind||'',f.size,f.mtime,out?.chars||0,parts.length,note,error,t)
   return true
  })
  if(!ok)return
  index.drop(gone)
  for(let i=0;i<parts.length;i+=4){await pause();if(closed)return;index.add(parts.slice(i,i+4))}
 }
 async function scanFolder(src,{force=false}={}){
  const started=ms()
  let real='',st=null
  try{st=await limited(fsp.lstat(src.loc),READ_WAIT,'文件夹很久没有反应，看看是不是网络盘断了');real=await fsp.realpath(src.loc)}
  catch(e){return mark(src.id,{at:started,error:chinese(e?.message||'')?e.message:MISSING.has(e?.code)?'文件夹不见了，可能被移走、改名，或者移动硬盘没接上。之前读过的内容还能搜到':'这个文件夹打不开，看看有没有权限'})}
  if(!st.isDirectory()||real!==src.loc||appDir(real))return mark(src.id,{at:started,error:'这个位置现在不是原来那个文件夹了，移除后重新加一次'})
  let found
  // A network drive that takes minutes to go through is not gone through every ten minutes; see tick().
  try{found=await listFolder(src.loc,{closed:()=>closed});took.set(src.id,ms()-started)}
  catch(e){return mark(src.id,{at:started,error:['EPERM','EACCES'].includes(e?.code)?'没有权限看这个文件夹。Mac 上到「系统设置 → 隐私与安全性 → 文件和文件夹」里允许一下':'这个文件夹打不开，过一会儿会自动再试'})}
  if(!alive(src.id))return
  const pause=pacer(),have=new Map(db.prepare('SELECT id,rel,size,mtime,error,note,at FROM brain_docs WHERE source=?').all(src.id).map(r=>[r.rel,r])),here=new Set([found.files,found.pictures,found.named].flatMap(l=>l.map(f=>f.rel)))
  // Gone, renamed or no longer readable files leave the index. A place that could not be looked into keeps its files.
  for(const r of have.values()){
   if(here.has(r.rel)||found.blind.some(b=>r.rel===b||r.rel.startsWith(b)))continue
   if(found.truncated)try{const s=await fsp.lstat(join(src.loc,...r.rel.split('/')));if(s.isFile()&&s.size<=MAX_FILE)continue}catch(e){if(!MISSING.has(e?.code))continue}
   if(closed)return
   index.drop(forget(r.id));have.delete(r.rel)
   await pause()
  }
  const count=()=>db.prepare('SELECT COUNT(*) AS n FROM brain_docs WHERE source=?').get(src.id).n
  const eye=await reader(),scans=eye.can('pages'),changed=(f,r)=>!r||r.size!==f.size||r.mtime!==f.mtime||r.error&&(force||started-r.at>864e5)
  if(force)blocked={until:0,why:''}
  // Names cost nothing, so they come first: a photo can be found by its name before anybody has read it.
  const blank=eye.can('image')?WAITING:UNSEEN
  for(const f of [...found.named,...found.pictures]){
   const r=have.get(f.rel),note=f.why||blank;if(!changed(f,r)&&(r.note===note||![WAITING,UNSEEN,OLD,BIG].includes(r.note)))continue
   if(!alive(src.id))return
   await keep(src,f,r,{kind:f.why?'file':'image',chars:0,note,parts:[],sheets:null},'',pause);await pause()
  }
  // Small files first: most of the folder is searchable before the big ones are read. Files that failed go last.
  const todo=found.files.filter(f=>{const r=have.get(f.rel);return changed(f,r)||scans&&SCAN.test(r.note)}).sort((a,b)=>(have.get(a.rel)?.error?1:0)-(have.get(b.rel)?.error?1:0)||a.size-b.size)
  let moving=0,n=0,stuck=false
  for(const f of todo){
   if(!alive(src.id))return
   const old=have.get(f.rel)
   let out=null,error='',bytes=null
   try{bytes=await limited(readListed(src.loc,f),READ_WAIT,'这个文件很久读不出来')}
   catch(e){
    if(e?.later||MISSING.has(e?.code)){moving++;continue}
    // A disk that does not answer would hold up every file after this one as well.
    if(/很久/.test(e?.message||'')){stuck=true;break}
    error=['EPERM','EACCES'].includes(e?.code)?'没有权限读这份文件':'这份文件打不开'
   }
   if(bytes)try{out=await toParts(oneLine(basename(f.rel)),bytes)}catch(e){error=chinese(e?.message||'')?e.message.slice(0,120):'这份文件读不出来，可能坏了'}
   if(closed)return
   if(out?.look&&eye.can(out.kind==='image'?'image':'pages'))out.note=WAITING
   try{await keep(src,f,old,out,error,pause)}
   catch(e){if(closed)return;log?.warn?.('source-keep',{msg:String(e?.message||'').slice(0,120)});throw Error('记录资料时出错了，过一会儿会自动再试')}
   if(++n%10===0)mark(src.id,{count:count()})
   await pause()
  }
  if(!alive(src.id))return
  const bad=db.prepare("SELECT COUNT(*) AS n FROM brain_docs WHERE source=? AND error<>''").get(src.id).n,notes=[]
  if(bad)notes.push(bad+' 份文件没读出来，只能按文件名搜')
  if(found.old)notes.push(found.old+' 份是旧格式（doc、xls 这类），只能按文件名搜，另存为 docx、xlsx 就能查内容')
  if(found.truncated)notes.push('文件太多，只读了前 '+MAX_FILES+' 份')
  const big=found.named.filter(f=>f.why===BIG).length;if(big)notes.push(big+' 份超过 30 MB，只能按文件名搜')
  if(found.skipped)notes.push(found.skipped+' 个太深或打不开的跳过了')
  // A file caught in the middle of being saved is looked at again soon, not only at the next round.
  mark(src.id,{at:moving?started-FOLDER_EVERY+60000:started,count:count(),error:stuck?'有文件很久读不出来，看看是不是网络盘断了，过一会儿会自动再试':'',note:notes.join('；')})
  if(n)log?.info?.('source-folder',{read:n,bad})
  gaze()
 }
 // ----- pictures and scans -----
 const UNREAD=/^这次没有读出|光学字符识别/
 function see(id){
  if(seeing.has(id))return seeing.get(id)
  const p=(async()=>{
   const d=db.prepare('SELECT * FROM brain_docs WHERE id=?').get(id),src=d&&row(d.source);if(!src||d.note!==WAITING)return ''
   const bytes=await limited(readListed(src.loc,d),READ_WAIT,'这个文件很久读不出来'),plain=d.kind==='image'?{kind:'image',text:'',note:''}:await whole(d.name,bytes)
   const v=await (await reader()).fill(plain,bytes),why=UNREAD.test(v.note||'')?v.note:'';if(closed)return ''
   const out=(v.text||'').length<20000&&!v.sheets?prepare(v):await helper.run({kind:'text',doc:{kind:v.kind,text:v.text,sheets:v.sheets,note:v.note}},READ_WAIT)
   await keep(src,d,d,{...out,note:why?'':out.note},why,pacer(),true);return why
  })().finally(()=>seeing.delete(id))
  seeing.set(id,p);return p
 }
 // One after another, papers before photos, the newest first, with a rest after each: hundreds of photos must not keep
 // the computer busy.
 function gaze(){
  if(gazing||closed)return
  gazing=(async()=>{
   const tried=new Set();let bad=0
   for(let more=true;more;){
    more=false
    for(const {id} of db.prepare("SELECT id FROM brain_docs WHERE note=? ORDER BY kind='image',mtime DESC").all(WAITING)){
     if(closed||ms()<blocked.until)return
     if(tried.has(id))continue
     tried.add(id);more=true;const t=performance.now();let why=''
     // A file that changed or went away meanwhile is for the next scan.
     try{why=await see(id)}catch(e){if(!closed)log?.warn?.('source-see',{msg:String(e?.message||'').slice(0,120)})}
     // When the computer cannot read at all, hundreds of tries will not help.
     bad=why?bad+1:0;if(/光学字符识别/.test(why)||bad>=5){blocked={until:ms()+(bad>=5?36e5:864e5),why};return}
     await new Promise(r=>setTimeout(r,Math.min(2000,performance.now()-t)))
    }
   }
  })().catch(e=>{if(!closed)log?.warn?.('source-see',{msg:String(e?.message||'').slice(0,120)})}).finally(()=>{gazing=null})
 }
 function addFolder(space,{path,name}={}){
  const r=folderProblem(path,{home,dataDir:store.folder,folders:db.prepare("SELECT loc AS path,name FROM brain_sources WHERE space=? AND kind='folder'").all(space)})
  if(r.why)throw fail(400,r.why,{field:'path'})
  const src=insert(space,'folder',cleanName(name,oneLine(basename(r.real))||'资料'),r.real)
  void run(src,{force:true}).catch(()=>{})
  return pub(src)
 }
 // ----- calendars -----
 // The range moves once a month, so a quiet calendar does not cause a change every day.
 function range(){const d=now(),f=x=>today(x);return {from:f(new Date(d.getFullYear(),d.getMonth()-1,1,12)),to:f(new Date(d.getFullYear(),d.getMonth()+7,0,12)),zone:localZone()}}
 async function readEvents(bytes,options){
  const parsed=bytes.length>200000?await helper.run({kind:'ics',bytes,options},30000):parseICS(bytes,options)
  return parsed.filter(e=>e.uid&&e.title)
 }
 const sourceOf=id=>'cal:'+id
 const eventsOf=(space,id)=>(store.get(space,today(now())).company?.events||[]).filter(e=>e.source===sourceOf(id))
 const write=(space,c)=>store.apply(space,c,{on:today(now()),actor:'agent:信息源',via:'信息源'})
 // What is new or changed and what is gone travel together, so an ordinary update is one step to undo.
 async function send(space,id,items,gone=[]){
  for(let i=0;i<Math.max(items.length,gone.length);i+=BATCH){
   const less=gone.slice(i,i+BATCH)
   write(space,{type:'c-events',source:sourceOf(id),items:items.slice(i,i+BATCH),...(less.length?{gone:less}:{})})
   await new Promise(r=>setImmediate(r))
   if(!alive(id))return
  }
 }
 // Brings the workbench in line with the calendar. Only what changed over there is written, so a note the boss added
 // or an occurrence the boss cancelled here stays. `force` also brings back what was undone here.
 async function follow(src,items,{from},force){
  const day=today(now()),before=J(src.seen,{}),state=new Map(eventsOf(src.space,src.id).map(e=>[e.uid,e]))
  let note='',free=Math.max(0,MAX_STORED-(store.get(src.space,day).company?.events||[]).length)
  if(items.length>MAX_EVENTS||items.filter(e=>!state.has(e.uid)).length>free){
   const far=e=>e.repeat?0:Math.abs(Date.parse(e.on)-Date.parse(day)),total=items.length
   items=[...items].sort((a,b)=>far(a)-far(b)).filter(e=>state.has(e.uid)||free-->0).slice(0,MAX_EVENTS)
   note='日程太多，'+total+' 条里只登记了离今天最近的 '+items.length+' 条'
  }
  const seen={},put=[]
  for(const e of items){
   const h=createHash('sha1').update(JSON.stringify(e)).digest('base64url').slice(0,16),was=before[e.uid],have=state.get(e.uid)
   seen[e.uid]={h,d:e.repeat?e.until||'9999-12-31':e.on,...(e.skips.length?{s:e.skips}:{})}
   if(was&&!was.x&&was.h===h&&(have||!force))continue
   // Occurrences cancelled here (not over there) stay cancelled.
   const own=(have?.skips||[]).filter(x=>!(was?.s||[]).includes(x))
   put.push(own.length?{...e,skips:[...new Set([...e.skips,...own])].sort()}:e)
  }
  // What is no longer over there goes, except the past: that is a record of what was.
  const gone=[]
  for(const [uid,v] of Object.entries(before)){
   if(seen[uid])continue
   if(v.x){if(v.d>=from)seen[uid]=v;continue}
   if(v.d<from)continue
   if(state.has(uid)){gone.push(uid);seen[uid]={h:'',d:v.d,x:1}}
  }
  await send(src.space,src.id,put,gone)
  if(!alive(src.id))return
  mark(src.id,{seen:JSON.stringify(seen),count:items.length,note})
 }
 async function refreshCalendar(src,{force=false,bytes=null}={}){
  const at=ms()
  try{
   if(!bytes){
    const url=secrets()[src.id]
    if(!url)throw Error('这个日历的链接没有跟着备份过来，移除后重新贴一次')
    bytes=await fetchCalendar(url,{...(fetcher?{fetcher}:{}),...(lookup?{lookup}:{}),wait})
   }
   const r=range(),items=await readCalendar(bytes,r)
   if(!alive(src.id))return
   await follow(row(src.id),items,r,force)
   mark(src.id,{at,error:''})
  }catch(e){
   if(closed)return
   const text=chinese(e?.message||'')?e.message.slice(0,160):'日历没有更新成功，过一会儿会自动再试'
   mark(src.id,{at,error:text})
   if(text!==e?.message)log?.warn?.('source-calendar',{msg:String(e?.message||'').slice(0,120)})
   throw Error(text)
  }
 }
 async function readCalendar(bytes,r){
  const tail=Buffer.from(bytes.subarray(Math.max(0,bytes.length-4000))).toString('latin1').replaceAll('\0','')
  try{
   const items=await readEvents(bytes,r)
   // Half a download must not look like a calendar with most events removed.
   if(!/END:VCALENDAR/i.test(tail))throw Error('日历没有收完整，过一会儿会自动再试')
   return items
  }catch(e){throw /^这不是日历文件/.test(e?.message||'')?Error('这个链接打开的不是日历。要用日历软件里「订阅链接」或「iCal 链接」那一项'):e}
 }
 async function addCalendar(space,{url,text,name}={}){
  if(typeof text==='string'&&text.trim()){
   const bytes=Buffer.from(text)
   if(bytes.length>MAX_ICS)throw fail(400,'这个文件超过 5 MB，请分几次导出再导入')
   let items
   const r=range()
   try{items=await readEvents(bytes,r)}catch(e){throw fail(400,chinese(e?.message||'')?e.message:'这个文件读不出日程')}
   if(!items.length)throw fail(400,'这个文件里没有最近一个月到半年内的日程')
   const label=cleanName(name,calendarName(bytes)||'导入的日历')
   // The same file imported again replaces what it brought before.
   const old=rows(space).find(x=>x.kind==='file'&&x.name===label),src=old||insert(space,'file',label,'')
   try{await queue(src.id,()=>refreshCalendar(src,{force:true,bytes}))}catch(e){if(!old)db.prepare('DELETE FROM brain_sources WHERE id=?').run(src.id);throw fail(400,e.message)}
   return pub(row(src.id)||src)
  }
  const u=calendarUrl(url),known=secrets()
  if(rows(space).some(x=>known[x.id]===u.href))throw fail(400,'这个日历已经接进来了',{field:'url'})
  // Read it once before anything is stored: a wrong address is told right away.
  let bytes
  try{bytes=await fetchCalendar(u.href,{...(fetcher?{fetcher}:{}),...(lookup?{lookup}:{}),wait});await readCalendar(bytes,range())}
  catch(e){throw e?.status?e:fail(400,e.message,{field:'url'})}
  const src=insert(space,'calendar',cleanName(name,calendarName(bytes)||u.hostname),u.hostname)
  try{setSecret(src.id,u.href);await queue(src.id,()=>refreshCalendar(src,{force:true,bytes}))}
  catch(e){db.prepare('DELETE FROM brain_sources WHERE id=?').run(src.id);setSecret(src.id,'');throw fail(400,e.message)}
  return pub(row(src.id)||src)
 }
 // ----- both -----
 const run=(src,o={})=>src.kind==='file'?Promise.resolve():queue(src.id,()=>src.kind==='folder'?scanFolder(src,o):refreshCalendar(src,o),src.kind)
 async function remove(space,id){
  const src=mine(space,id)
  if(src.kind!=='folder')await send(space,src.id,[],eventsOf(space,src.id).map(e=>e.uid))
  const docs=db.prepare('SELECT id FROM brain_docs WHERE source=?').all(src.id).map(r=>r.id)
  // The source goes first: work still under way sees that and stops.
  db.prepare('DELETE FROM brain_sources WHERE id=?').run(src.id)
  if(src.kind==='calendar')setSecret(src.id,'')
  const pause=pacer()
  for(const d of docs){if(closed)break;index.drop(forget(d));await pause()}
  return {removed:src.id}
 }
 async function refresh(space,id){
  const some=id===undefined||id===null||id===''?rows(space):[mine(space,id)]
  const done=await Promise.allSettled(some.map(s=>run(s,{force:true})))
  if(some.length===1&&done[0].status==='rejected')throw fail(502,chinese(done[0].reason?.message||'')?done[0].reason.message:'没有更新成功，过一会儿会自动再试')
  return list(space)
 }
 // ----- searching -----
 const quote=(t,prefix)=>'"'+t.replaceAll('"','')+'"'+(prefix?'*':'')
 // A phrase as neighbouring pieces. A last word or single character may go on (「inv」 finds INV-2026, 「税」 finds 税务).
 function phrase(t){const p=pieces(t,{closed:false});if(!p.length)return '';const last=p.at(-1);return quote(p.join(' '),!CJK.test(last)||[...last].length===1)}
 const stored=()=>db.prepare('SELECT COUNT(*) AS n,TOTAL(id%1000003) AS s FROM brain_doc_parts WHERE n>=0').get()
 // Brings the word index in line with the stored parts: `quick` does a little at once, the rest follows in steps.
 function mismatch(){
  const a=stored(),b=index.sum()
  if(b&&a.n===b.n&&a.s===b.s)return null
  const have=index.ids(),want=new Set(db.prepare('SELECT id FROM brain_doc_parts WHERE n>=0').all().map(r=>r.id))
  return {drop:[...have].filter(x=>!want.has(x)),add:[...want].filter(x=>!have.has(x))}
 }
 function addParts(ids){
  const get=db.prepare('SELECT p.id,p.data,d.space FROM brain_doc_parts p JOIN brain_docs d ON d.id=p.doc WHERE p.id=?')
  const list=ids.map(id=>get.get(id)).filter(Boolean).map(r=>({id:r.id,space:r.space,words:pieces(fold(unzip(r.data))).join(' ')}))
  if(list.length)index.add(list)
 }
 function sync(quick=false){
  if(closed)return
  // Scans keep both sides equal themselves; while one runs a difference is normal.
  if(busy.size&&!quick)return
  const m=mismatch();if(!m)return
  const stop=performance.now()+30
  if(quick){while(m.drop.length&&performance.now()<stop)index.drop(m.drop.splice(0,50));while(m.add.length&&performance.now()<stop)addParts(m.add.splice(0,2))}
  if((m.drop.length||m.add.length)&&!syncing)syncing=(async()=>{
   const pause=pacer()
   while(m.drop.length&&!closed){index.drop(m.drop.splice(0,50));await pause()}
   while(m.add.length&&!closed){addParts(m.add.splice(0,2));await pause()}
  })().catch(e=>log?.warn?.('brain-index',{msg:String(e?.message||'').slice(0,120)})).finally(()=>{syncing=null})
 }
 const pathOf=d=>d.sourceName+'/'+oneLine(d.rel)
 function snippet(text,folded,q,terms,grams){
  let at=q?folded.indexOf(q):-1,len=q.length
  if(at<0)for(const t of [...terms].sort((a,b)=>b.length-a.length)){at=folded.indexOf(t);if(at>=0){len=t.length;break}}
  if(at<0&&grams.length){
   // Where most different pieces of the question stand close together.
   const hits=[]
   for(const g of grams)for(let i=folded.indexOf(g),n=0;i>=0&&n<40;i=folded.indexOf(g,i+1),n++)hits.push([i,g])
   hits.sort((a,b)=>a[0]-b[0])
   let best=0
   for(let i=0;i<hits.length;i++){const near=new Set();for(let k=i;k<hits.length&&hits[k][0]<hits[i][0]+100;k++)near.add(hits[k][1]);if(near.size>best){best=near.size;at=hits[i][0];len=100}}
  }
  if(at<0){at=0;len=0}
  let a=Math.max(0,at-50),b=Math.min(text.length,at+Math.max(len,30)+90)
  if(/[\udc00-\udfff]/.test(text[a]||''))a++
  if(/[\ud800-\udbff]/.test(text[b-1]||''))b--
  const t=text.slice(a,b).replace(/\s+/g,' ').trim()
  return t?(a>0?'…':'')+t+(b<text.length?'…':''):''
 }
 // File names and exact phrases first, then how much of the question a passage covers.
 function search(space,query,{limit=8}={}){
  if(closed)return []
  const q=fold(String(query??'').slice(0,200)).replace(/\s+/g,' ').trim(),terms=[...new Set(q.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean))].slice(0,12)
  if(!terms.length)return []
  limit=Math.max(1,Math.min(50,Math.floor(Number(limit))||8))
  try{sync(true)}catch{}
  const all=[...new Set(terms.flatMap(t=>pieces(t,{closed:false})))],strong=all.filter(g=>!WEAK.test(g)),grams=(strong.length?strong:all).slice(0,40),share=(list,t)=>list.length?list.reduce((n,g)=>n+(t.includes(g)?1:0),0)/list.length:0
  const names=new Map(rows(space).map(r=>[r.id,r.name])),docs=new Map(),part=new Map()
  for(const d of db.prepare('SELECT id,source,rel,name,mtime,parts,note,error FROM brain_docs WHERE space=?').all(space)){
   d.sourceName=names.get(d.source)||'资料'
   const n=fold(d.name.replace(/\.[^.]+$/,'')),c=share(grams,n),own=pieces(n,{closed:false}).filter(g=>!WEAK.test(g)),back=own.length>1?share(own,q):0,dir=fold(pathOf(d).slice(0,-d.name.length))
   d.score=n===q?120:n.includes(q)?100:terms.every(t=>n.includes(t))?80:back===1?70:c>=0.5||back>=0.5?45*Math.max(c,back):terms.some(t=>t.length>1&&n.includes(t))?25:0
   if(terms.some(t=>t.length>1&&dir.includes(t)))d.score+=12
   docs.set(d.id,d)
  }
  if(!docs.size)return []
  const words=terms.map(phrase).filter(Boolean),ids=new Set(),one=g=>quote(g,!CJK.test(g)||[...g].length===1)
  // A rare pair says more than a common one, and a pair no document has says nothing (同里 in 合同里写的税率).
  // A number or foreign word no document has does count against the others: what was asked for is not here.
  const total=index.sum()?.n||0,weight=new Map(grams.map(g=>{const n=index.count(space,one(g));return [g,n?Math.log(1+total/n):CJK.test(g)?0:Math.log(2+total)]})),sum=[...weight.values()].reduce((a,b)=>a+b,0)
  const cover=t=>sum?grams.reduce((n,g)=>n+(t.includes(g)?weight.get(g):0),0)/sum:0
  if(words.length>1)for(const id of index.find(space,phrase(q),30))ids.add(id)
  for(const id of index.find(space,words.join(' AND '),40))ids.add(id)
  if(grams.length>1)for(const id of index.find(space,grams.filter(g=>weight.get(g)).map(one).join(' OR ')||'""',60))ids.add(id)
  const get=db.prepare('SELECT doc,n,data FROM brain_doc_parts WHERE id=?')
  for(const id of ids){
   const p=get.get(id),d=p&&docs.get(p.doc)
   if(!d)continue
   const text=unzip(p.data),f=fold(text),hit=terms.filter(t=>f.includes(t)).length/terms.length,c=cover(f)
   // One common pair out of a long question is chance, not an answer.
   if(!hit&&c<0.2)continue
   const s=(f.includes(q)?50:0)+30*hit+20*c,had=part.get(d.id)
   if(!had||s>had.s||s===had.s&&p.n<had.n)part.set(d.id,{s,n:p.n,text,f})
  }
  return [...docs.values()].map(d=>({d,p:part.get(d.id),s:d.score+(part.get(d.id)?.s||0)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s||b.d.mtime-a.d.mtime||(a.d.rel<b.d.rel?-1:1)).slice(0,limit).map(({d,p,s})=>{
   let text=p?snippet(p.text,p.f,q,terms,grams):''
   if(!p&&d.parts){const r=db.prepare('SELECT data FROM brain_doc_parts WHERE doc=? AND n=0').get(d.id);if(r)text=unzip(r.data).slice(0,140).replace(/\s+/g,' ').trim()}
   return {id:d.id,name:d.name,path:pathOf(d),snippet:text||(d.error||d.note||'这份文件里没有读到文字'),score:Math.round(s*10)/10,at:iso(d.mtime),part:p?.n||0}
  })
 }
 // A picture or scan nobody has read yet is read now for whoever asks; then the answer is a promise.
 function doc(space,id,o={}){
  const d=db.prepare('SELECT id,note FROM brain_docs WHERE id=? AND space=?').get(String(id??''),space)
  return d?.note===WAITING&&!closed?see(d.id).catch(()=>{}).then(()=>open(space,id,o)):open(space,id,o)
 }
 function open(space,id,{part=0}={}){
  const d=db.prepare('SELECT * FROM brain_docs WHERE id=? AND space=?').get(String(id??''),space)
  if(!d)return null
  d.sourceName=row(d.source)?.name||'资料'
  const n=Math.max(0,Math.floor(Number(part))||0),r=db.prepare('SELECT data FROM brain_doc_parts WHERE doc=? AND n=?').get(d.id,n),t=db.prepare('SELECT data FROM brain_doc_parts WHERE doc=? AND n=-1').get(d.id)
  return {id:d.id,name:d.name,path:pathOf(d),text:r?unzip(r.data):'',part:n,parts:Math.max(1,d.parts),chars:d.chars,at:iso(d.mtime),...(t?{sheets:J(unzip(t.data),[])}:{}),...(d.error||d.note?{note:d.error||d.note}:{})}
 }
 // ----- timing -----
 async function tick(){
  if(closed)return
  try{
   const t=ms()
   for(const s of db.prepare("SELECT * FROM brain_sources WHERE kind<>'file' ORDER BY at").all()){
    const age=t-s.at
    // A negative age means the clock was set back.
    if(!busy.has(s.id)&&(age<0||age>=(s.kind==='folder'?Math.max(FOLDER_EVERY,20*(took.get(s.id)||0)):CALENDAR_EVERY)))await run(s).catch(()=>{})
    if(closed)return
   }
   sync()
   gaze()
  }catch(e){if(!closed)log?.warn?.('sources-tick',{msg:String(e?.message||'').slice(0,160)})}
  finally{helper.rest()}
 }
 function start(){
  if(timer||closed)return
  first=setTimeout(()=>void tick(),5000);first.unref?.()
  timer=setInterval(()=>void tick(),60000);timer.unref?.()
 }
 function close(){closed=true;clearInterval(timer);clearTimeout(first);timer=null;helper.stop();eyes?.close?.();index.close()}
 // Resolves when nothing is being read any more.
 async function idle(){while(busy.size||syncing||gazing)await Promise.allSettled([...busy.values(),syncing,gazing])}
 async function http(space,v){
  if(v===undefined||v===null)return {items:list(space)}
  const soon=p=>Promise.race([p.catch(()=>{}),new Promise(r=>setTimeout(r,1500))])
  if(v.op==='add-folder')addFolder(space,v)
  else if(v.op==='add-calendar')await addCalendar(space,v)
  else if(v.op==='remove')await remove(space,v.id)
  else if(v.op==='refresh'){
   // A calendar answers within seconds, so its result is waited for; a folder goes on in the background.
   if(v.id&&mine(space,v.id).kind!=='folder')await refresh(space,v.id)
   else await soon(refresh(space,v.id))
  }else throw fail(400,'不支持此操作')
  return {items:list(space)}
 }
 return {list,addFolder,addCalendar,remove,refresh,search,doc,start,close,http,tick,idle}
}
