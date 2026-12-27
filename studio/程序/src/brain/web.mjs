// Reads one public web page, or the PDF or office file behind a link, as text. Only http(s) and only addresses on the open internet: the name is resolved here,
// every address it gives is checked, and the connection goes to exactly that address, so a page cannot point the
// workbench at the office network. Every redirect is checked again. No cookies, no identity, nothing but GET.
import http from 'node:http'
import https from 'node:https'
import {isIP} from 'node:net'
import dns from 'node:dns/promises'
import {createGunzip,createInflate,createInflateRaw,createBrotliDecompress} from 'node:zlib'
import {answers,publicAddress,createHelper} from './sources.mjs'
export const MAX_PAGE=10e6,MAX_FILE=30*1024*1024
const WAIT=15000,FILE_WAIT=90000,HOPS=4,MAX_TEXT=2000000,MAX_LINKS=2000
const chinese=t=>/^[㐀-鿿「]/.test(String(t||''))
const INSIDE='这个网址指向公司内网或这台电脑，助手不读这样的地址。需要一个外网能打开的网页'
// Mail, databases and the like also answer on public addresses; none of them is a web page. The ports no browser opens.
const PORTS=new Set([1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,101,102,103,104,109,110,111,113,115,117,119,123,135,137,139,143,161,179,389,427,465,512,513,514,515,526,530,531,532,540,548,554,556,563,587,601,636,989,990,993,995,1719,1720,1723,2049,3306,3389,3659,4045,4190,5060,5061,5432,6000,6379,6566,6665,6666,6667,6668,6669,6679,6697,10080,11211,27017])
const many=(t,c)=>t.split(c).length-1
// Marks around a link in a sentence. A bracket that was opened inside the address belongs to it: 「…/水泥_(建材)」.
function unwrap(raw){
 let t=String(raw??'').trim().replace(/^["'「<（(]+/,'')
 while(/["'」>）)。，,]$/.test(t)&&!(t.endsWith(')')&&many(t,'(')>=many(t,')')))t=t.slice(0,-1)
 return t
}
export function pageUrl(raw){
 let t=unwrap(raw)
 if(!t)throw Error('没有给网址')
 if(t.length>2000)throw Error('网址太长了，核对一下是不是多贴了内容')
 if(!/^[a-z][a-z0-9+.-]*:/i.test(t)||/^[\w.-]+:\d+(?:\/|$)/.test(t))t='https://'+t
 let u;try{u=new URL(t)}catch{throw Error('这不像一个网址，应该是 https 开头的链接')}
 if(u.protocol!=='https:'&&u.protocol!=='http:')throw Error('只能读 http 或 https 开头的网页')
 if(u.username||u.password)throw Error('网址里带了用户名和密码，这样不安全，没有打开')
 const host=u.hostname.toLowerCase().replace(/\.$/,''),ip=isIP(host.replace(/^\[|\]$/g,''))
 if(ip?!publicAddress(host):!host.includes('.')||/(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|localdomain|arpa|onion)$/.test(host))throw Error(INSIDE)
 if(PORTS.has(+u.port))throw Error('这个网址用的不是网页的端口，没有打开')
 u.hash=''
 return u
}
// Notices, standards and price lists are often a PDF, an office file or a picture behind a link. They may be larger than a
// page. Many servers name no type for them, or a wrong one: then the first bytes tell.
const FILE=/pdf|msword|officedocument|ms-?excel|x-xls|ms-powerpoint|zip|octet-stream|download|text\/csv|^image\//
const isFile=h=>FILE.test(String(header(h,'content-type')||'').toLowerCase())||/^\s*attachment/i.test(String(header(h,'content-disposition')||''))
const MAGIC=/^(?:%pdf|pk\x03\x04|\xd0\xcf\x11\xe0|rar!\x1a|7z\xbc\xaf|\xff\xd8\xff|\x89png|gif8|riff[\s\S]{4}webp)/i,opening=(b,n=16)=>Buffer.from(b.buffer,b.byteOffset,Math.min(b.length,n)).toString('latin1')
const RETRY=new Set(['ECONNREFUSED','EHOSTUNREACH','ENETUNREACH','ETIMEDOUT','EADDRNOTAVAIL','ECONNRESET'])
// One request to an address that was already checked. Only the first bytes up to the limit are kept in memory: of a very
// long or endless page the beginning is read (`cut`), half a file is of no use.
export async function request(url,{addresses,signal,limit=MAX_PAGE,files=0,onFile}){
 const secure=url.protocol==='https:',name=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'')
 const one=a=>new Promise((ok,bad)=>{
  const req=(secure?https:http).request({host:a.address,family:a.family,...(secure?{servername:isIP(name)?undefined:name}:{}),port:url.port||(secure?443:80),path:url.pathname+url.search,method:'GET',agent:false,signal,timeout:WAIT,
   headers:{Host:url.host,Accept:'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8,*/*;q=0.1','Accept-Language':'zh-CN,zh;q=0.9,en;q=0.5','Accept-Encoding':'gzip, deflate, br','User-Agent':'Mozilla/5.0 (compatible; page-reader/1.0)'}},res=>{
   const bufs=[],fine=files>0&&res.statusCode===200;let n=0,file=fine&&isFile(res.headers),over=false
   if(file)onFile?.()
   res.on('data',b=>{
    if(over)return
    if(!n&&fine&&!file&&MAGIC.test(opening(b))){file=true;onFile?.()}
    const left=(file?files:limit)-n;n+=b.length;bufs.push(b.length>left?b.subarray(0,left):b);if(b.length<=left)return
    over=true;if(file)bad(Error('这个文件超过 30 MB，太大了，没有读'));else ok({status:res.statusCode,headers:res.headers,body:Buffer.concat(bufs),cut:true})
    res.destroy()
   })
   res.on('error',bad);res.on('aborted',()=>bad(Error('网页没有收完整，可以再试一次')))
   res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body:Buffer.concat(bufs)}))
  })
  req.on('timeout',()=>req.destroy(Error('等了太久没有回应，网页没有打开')))
  req.on('error',bad);req.end()
 })
 let last
 for(const a of addresses.slice(0,4))try{return await one(a)}catch(e){last=e;if(signal?.aborted||!RETRY.has(e?.code))throw e}
 throw last||Error('连不上这个网页')
}
const header=(h,k)=>typeof h?.get==='function'?h.get(k):h?.[k]
// → {body, cut}. Unpacks no more than is wanted, so a small download cannot become a huge page.
async function unpack(body,enc,max){
 enc=String(enc||'').trim().toLowerCase()
 const plain=()=>({body:body.subarray(0,max),cut:body.length>max}),make={gzip:createGunzip,'x-gzip':createGunzip,br:createBrotliDecompress,deflate:(body[0]&15)===8&&(body[0]*256+body[1])%31===0?createInflate:createInflateRaw}[enc]
 if(!make||!body.length||/gzip/.test(enc)&&!(body[0]===0x1f&&body[1]===0x8b))return plain()
 const z=make(),out=[];let n=0
 return new Promise((ok,bad)=>{
  const done=cut=>ok({body:Buffer.concat(out).subarray(0,max),cut})
  z.on('data',b=>{out.push(b);n+=b.length;if(n>max){done(true);z.destroy()}});z.on('end',()=>done(false))
  // A page that was cut ends in the middle of the packed data. What came out before that is good.
  z.on('error',e=>n&&/BUF_ERROR|unexpected end/i.test(e?.code+' '+e?.message)?done(true):bad(Error('网页的内容解不开，没有读到')))
  z.end(body)
 })
}
// The page says which encoding it uses in the header or in its first lines. Many older Chinese sites are GBK and do not
// say so, or say something else: a server's own 「ISO-8859-1」, or 「gb2312」 on a page that became UTF-8 long ago. Text
// that is flawless UTF-8 is UTF-8, whatever is said about it.
export function decode(body,type=''){
 const bom=body[0]===0xef&&body[1]===0xbb&&body[2]===0xbf?'utf-8':body[0]===0xff&&body[1]===0xfe?'utf-16le':body[0]===0xfe&&body[1]===0xff?'utf-16be':''
 const said=[/charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1],/<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(body.subarray(0,4096).toString('latin1'))?.[1]].filter(Boolean).map(n=>/^(?:gb2312|gbk|gb_2312-80|x-gbk|gb18030|cp936)$/i.test(n)?'gb18030':n.toLowerCase())
 const read=(n,o)=>{try{return new TextDecoder(n,o).decode(body)}catch{return null}},faults=t=>(t.match(/\ufffd/g)||[]).length
 if(bom)return read(bom)
 let high=0;for(const b of body)if(b>127&&++high>=12)break
 const utf=high?read('utf-8',{fatal:true}):null;if(utf!==null&&(high>=12||!said.length))return utf
 // Latin letters are what a server names when it knows nothing: any other word about it counts more.
 const latin=n=>/^(?:iso-?8859-1|latin-?1|us-ascii|ascii|windows-1252)$/.test(n),names=[...said.filter(n=>!latin(n)),...said.filter(latin)]
 for(const n of names){const t=read(n);if(t!==null&&faults(t)<=3)return t}
 // The last character may be cut in half; only a page with many errors is another encoding.
 const u=read('utf-8'),gb=read('gb18030');return faults(u)<=3||faults(gb)>=faults(u)?u:gb
}
const NAMED={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ensp:' ',emsp:' ',thinsp:' ',copy:'©',reg:'®',trade:'™',hellip:'…',mdash:'—',ndash:'–',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',laquo:'«',raquo:'»',lsaquo:'‹',rsaquo:'›',middot:'·',bull:'•',times:'×',divide:'÷',yen:'¥',euro:'€',pound:'£',deg:'°',plusmn:'±',rarr:'→',larr:'←',zwnj:'',zwj:'',shy:''}
export const entity=t=>t.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));?/gi,(m,d,x,n)=>{if(n)return NAMED[n]??NAMED[n.toLowerCase()]??m;const c=d?+d:parseInt(x,16);return c>0&&c<=0x10ffff&&(c<0xd800||c>0xdfff)?String.fromCodePoint(c):''})
// Whole parts that hold no reading matter. The first group ends at its own closing tag whatever is in between.
const RAW=new Set(['script','style','noscript','template','svg','iframe','textarea','select','canvas','object','math','audio','video']),FRAME=new Set(['nav','footer','aside','button','dialog','menu'])
const BLOCK=new Set(['p','div','section','article','main','header','ul','ol','dl','dt','dd','table','thead','tbody','blockquote','pre','form','fieldset','figure','figcaption','address','hr','li','tr','h1','h2','h3','h4','h5','h6','title','body','html','details','summary'])
// Same length as the page, so that a place in one is a place in the other: 「İ」 becomes two characters in small letters.
const small=t=>{const l=t.toLowerCase();return l.length===t.length?l:t.replace(/[A-Z]+/g,c=>c.toLowerCase())}
export function readable(html){
 html=String(html||'');const low=small(html),open=new Set(),title=[],out=[];let misses=0,inTitle=false,pre=0,heading=''
 // The end of the tag that starts at i, honouring quotes. A quote that never closes counts as text.
 const tagEnd=i=>{let q='';const stop=Math.min(html.length,i+20000);for(let k=i;k<stop;k++){const c=html[k];if(q){if(c===q)q=''}else if(c==='"'||c==="'")q=c;else if(c==='>')return k}const k=html.indexOf('>',i);return k}
 // The matching end of a nested element, or -1. A page full of tags that never close must not cost quadratic time.
 const close=(name,from)=>{
  if(misses>30)return -1
  let depth=1,i=from
  const re=new RegExp('<(/?)'+name+'(?=[\\s>/])','g');re.lastIndex=i
  for(let m;m=re.exec(low);){depth+=m[1]?-1:1;if(!depth){const e=html.indexOf('>',m.index);return e<0?html.length:e+1}}
  misses++;return -1
 }
 const put=t=>{if(inTitle)title.push(t);else out.push(t)}
 let i=0
 while(i<html.length){
  const lt=html.indexOf('<',i)
  if(lt<0){put(text(html.slice(i)));break}
  if(lt>i)put(text(html.slice(i,lt)))
  if(low.startsWith('<!--',lt)){const e=low.indexOf('-->',lt+4);i=e<0?html.length:e+3;continue}
  const m=/^<(\/?)([a-z][a-z0-9:-]*)/.exec(low.slice(lt,lt+40))
  if(!m){if(/^<[!?]/.test(low.slice(lt,lt+2))){const e=html.indexOf('>',lt);i=e<0?html.length:e+1}else{put('<');i=lt+1}continue}
  const name=m[2],shut=!!m[1],end=tagEnd(lt+m[0].length)
  if(end<0)break
  i=end+1
  if(name==='title'&&!title.length){inTitle=!shut;continue}
  if(name==='title'){inTitle=false;continue}
  if(shut){if(name==='pre')pre=Math.max(0,pre-1);if(/^h[1-6]$/.test(name))heading='';if(name==='td'||name==='th')out.push(' | ');else if(BLOCK.has(name)&&name!=='li'&&name!=='tr')out.push('\n');continue}
  const attrs=low.slice(lt+m[0].length,Math.min(end,lt+4000)),alone=attrs.endsWith('/')
  // One that is never closed is looked for once and not again from every place where it stands.
  if(RAW.has(name)&&!alone){const e=open.has(name)?-1:low.indexOf('</'+name,i);if(e<0){open.add(name);if(name==='script'||name==='style')break;continue}const g=html.indexOf('>',e);i=g<0?html.length:g+1;continue}
  // 「visibility:hidden」 stays: that is how 公众号 articles arrive before their script shows them.
  const hidden=/(?:^|\s)hidden(?=[\s=/>]|$)/.test(attrs)||/style\s*=\s*["'][^"']*display\s*:\s*none/.test(attrs)
  if((FRAME.has(name)||hidden)&&!alone&&!['body','html','main','article','br','img','input','meta','link','hr'].includes(name)){const e=close(name,i);if(e>=0){i=e;continue}}
  if(name==='pre')pre++
  if(name==='br')out.push('\n')
  else if(name==='li')out.push('\n- ')
  else if(/^h[1-6]$/.test(name)){heading=name;out.push('\n'+'#'.repeat(Math.min(4,+name[1]))+' ')}
  else if(BLOCK.has(name))out.push('\n')
 }
 function text(t){t=entity(t);return pre||t.length<1?t:t.replace(/\s+/g,' ')}
 const clean=out.join('').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u0000-\u0008\u000b-\u001f]/g,'').replace(/[ \t\u00a0\u3000]+/g,' ').split('\n').map(l=>l.replace(/^(?: \|)+ ?| \| ?$/g,'').trim())
 const kept=[];for(const l of clean){if(/^(?:-|#{1,4}|\|)?$/.test(l)){if(kept.length&&kept.at(-1))kept.push('');continue}kept.push(l)}
 return {title:title.join('').replace(/\s+/g,' ').trim().slice(0,200),text:kept.join('\n').replace(/\n{3,}/g,'\n\n').trim()}
}
// The article itself when the page marks it and it is not just a teaser.
export function mainPart(html){
 const low=small(html)
 for(const [open,shut] of [['<article','</article>'],['<main','</main>']]){
  const a=low.indexOf(open),b=low.lastIndexOf(shut)
  if(a>=0&&b>a&&b-a>400)return html.slice(a,b+shut.length)
 }
 return ''
}
const NETWORK={ENOTFOUND:'找不到这个网址，核对一下链接，或者看看网络通不通',EAI_AGAIN:'网络好像断了，网页没有打开',ECONNREFUSED:'对方的网站没有回应，网页没有打开',ETIMEDOUT:'等了太久没有回应，网页没有打开'}
const sick=(status,text,o={})=>Object.assign(Error(text),{status,...o})
// The answer to one GET, unpacked, whatever it is. Errors are written for the boss and carry the status, if there was one.
export async function fetchRaw(raw,{fetcher=request,lookup=h=>dns.lookup(h,{all:true,verbatim:true}),signal,wait=WAIT,files=0}={}){
 const stop=new AbortController(),halt=()=>stop.abort();let timer=setTimeout(halt,wait)
 if(signal?.aborted){clearTimeout(timer);throw Error('已停止')}
 signal?.addEventListener('abort',halt,{once:true})
 const onFile=()=>{clearTimeout(timer);timer=setTimeout(halt,Math.max(wait,FILE_WAIT))}
 const go=async()=>{
  let url=pageUrl(raw)
  for(let hop=0;hop<=HOPS;hop++){
   const host=url.hostname.replace(/^\[|\]$/g,''),ip=isIP(host)
   const found=ip?[{address:host,family:ip}]:answers(await lookup(host))
   if(!found.length)throw Object.assign(Error(''),{code:'ENOTFOUND'})
   // One private address among several is enough to refuse. A proxy on this computer answers names with 198.18.x.x.
   if(!found.every(a=>publicAddress(a?.address,{named:!ip})))throw Error(INSIDE)
   const r=await fetcher(url,{addresses:found,signal:stop.signal,limit:MAX_PAGE,files,onFile,redirect:'manual'})
   if([301,302,303,307,308].includes(r.status)){
    const to=header(r.headers,'location');if(!to)throw Error('这个网址转来转去打不开')
    // The bytes as the server sent them: some put a Chinese address there without writing it as %….
    let next;try{next=new URL(String(to).replace(/[\x80-\xff]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()),url).href}catch{throw Error('这个网址转来转去打不开')}
    try{url=pageUrl(next)}catch(e){throw Error(e.message===INSIDE?'这个网址跳转到了公司内网或这台电脑，没有打开':'这个网址跳转到了不能读的地方，没有打开')}
    continue
   }
   // 412, 418 and 521 are how the guards in front of many Chinese sites turn away whatever is not a browser.
   if([401,403,405,412,418,451,521].includes(r.status))throw sick(r.status,'对方的网站不让直接读这一页，可能要登录。可以把内容复制过来，或者截图发来')
   if(r.status===404||r.status===410)throw sick(r.status,'这个网页已经不在了，核对一下链接')
   if(r.status===429)throw sick(429,'对方的网站说访问太频繁，过一会儿再试',{after:Number(header(r.headers,'retry-after'))||0})
   if(!(r.status>=200&&r.status<300))throw sick(r.status,'对方的网站现在打不开这一页，过一会儿再试')
   return {url,...r}
  }
  throw Error('这个网址转来转去打不开')
 }
 try{
  const limit=new Promise((_,bad)=>stop.signal.addEventListener('abort',()=>bad(Error(signal?.aborted?'已停止':'等了太久没有回应，网页没有打开')),{once:true}))
  const r=await Promise.race([go(),limit])
  let body=r.body
  if(typeof body==='string')body=Buffer.from(body);else if(!(body instanceof Uint8Array))body=typeof r.arrayBuffer==='function'?Buffer.from(await Promise.race([r.arrayBuffer(),limit])):Buffer.alloc(0)
  body=Buffer.from(body.buffer,body.byteOffset,body.byteLength)
  const type=String(header(r.headers,'content-type')||'').toLowerCase(),file=files>0&&(isFile(r.headers)||MAGIC.test(opening(body))),v=await unpack(body,header(r.headers,'content-encoding'),file?files:MAX_PAGE)
  if(file&&v.cut)throw Error('这个文件超过 30 MB，太大了，没有读')
  return {url:r.url,type,headers:r.headers,body:v.body,cut:!!r.cut||v.cut}
 }catch(e){
  if(chinese(e?.message))throw e
  throw Object.assign(Error(NETWORK[e?.code]||(/CERT|SSL|TLS|SELF_SIGNED|ALTNAME/i.test(String(e?.code))?'对方网站的安全证书不对，没有打开':'连不上这个网页，没有打开')),{offline:['ENOTFOUND','EAI_AGAIN'].includes(e?.code)})
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',halt)}
}
// A name for a file behind a link: what the server calls it, else the end of the address. The type decides the ending.
function fileName(url,headers,type){
 // Raw bytes or %…, in UTF-8 or in the GBK of an older site.
 const words=t=>{if(!t)return '';if(/[^\x00-\xff]/.test(t))return t;const b=Buffer.from(t.replace(/%([0-9a-f]{2})/gi,(m,h)=>String.fromCharCode(parseInt(h,16))),'latin1');try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return new TextDecoder('gb18030').decode(b)}}
 const said=String(header(headers,'content-disposition')||''),star=/filename\*\s*=\s*[\w-]*'[^']*'([^;]+)/i.exec(said)?.[1],plain=/filename\s*=\s*"?([^";]+)/i.exec(said)?.[1]
 const name=words(star||plain||url.pathname.split('/').at(-1)).replace(/[\\/\u0000-\u001f]/g,'').trim().slice(0,120)||'文件'
 const ext=/\.\w{2,5}$/.test(name)?'':/pdf/.test(type)?'.pdf':/wordprocessing/.test(type)?'.docx':/spreadsheet/.test(type)?'.xlsx':/presentation/.test(type)?'.pptx':/csv/.test(type)?'.csv':''
 return name+ext
}
// Read in a worker of its own: a file from outside may be slow or broken, and several may come at once. The words on a
// picture or a scanned notice are read on this computer (eyes.mjs).
let own=null
const sight=async()=>own||=(await import('./eyes.mjs')).createEyes()
async function fileText(name,body,eyes){
 const helper=createHelper()
 try{const d=await helper.run({kind:'read',name,bytes:new Uint8Array(body)},FILE_WAIT);return d.kind==='image'||d.scans?.length?await (eyes||await sight()).fill(d,body):d}finally{helper.stop()}
}
const bareText=t=>entity(String(t).replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim()
// Where a page leads: absolute web addresses with the words on them. readable() leaves addresses out of the text.
export function linksOf(html,base){
 const out=[],seen=new Set([String(base).replace(/#.*$/,'')]);let from=base
 try{const b=/<base\s[^>]{0,500}?href\s*=\s*["']?([^"'\s>]+)/i.exec(html.slice(0,20000));if(b)from=new URL(entity(b[1]),base).href}catch{}
 for(const m of html.matchAll(/<a\s([^<>]{0,4000})>((?:(?!<a\s)[\s\S]){0,1500}?)<\/a\s*>/gi)){
  const h=/(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(m[1]);if(!h)continue
  let u;try{u=new URL(entity(h[1]??h[2]??h[3]).trim(),from)}catch{continue}
  if(!/^https?:$/.test(u.protocol)||u.username||u.password)continue
  u.hash='';if(seen.has(u.href)||u.href.length>2000)continue
  const text=(bareText(m[2])||bareText(/(?:^|\s)title\s*=\s*["']([^"']*)/i.exec(m[1])?.[1]||'')).slice(0,120);if(!text)continue
  seen.add(u.href);out.push({text,url:u.href});if(out.length>=MAX_LINKS)break
 }
 return out
}
// The day a page was published, as the page itself says it. '' when it does not.
export function publishedOn(html,text=''){
 const day=t=>{const m=/(20\d\d|19\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(t||'');if(!m||+m[2]<1||+m[2]>12||+m[3]<1||+m[3]>31)return '';return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')}
 for(const m of html.slice(0,200000).matchAll(/<meta\s[^>]{0,1000}>/gi))if(/(?:name|property|itemprop)\s*=\s*["']?(?:article:published_time|og:published_time|pubdate|publishdate|publish[_-]?time|datepublished|weibo:article:create_at)["'\s]/i.test(m[0])){const d=day(/content\s*=\s*["']([^"']*)/i.exec(m[0])?.[1]);if(d)return d}
 return day(/"datePublished"\s*:\s*"([^"]{8,40})"/.exec(html)?.[1])||day(/(?:(?:发布|发文|成文|更新|公布)(?:时间|日期)|发布于)\s*[:：|]*\s*([^\n]{8,24})/.exec(text.slice(0,20000))?.[1])
}
// Where a page that says nothing itself sends its reader: on to another address, or into the frames it is made of.
const DOCUMENT=/\.(?:pdf|docx?|xlsx?|pptx?|csv)(?:$|[?#&])/i
function onward(page,base){
 // What stands in <noscript> is for browsers without scripts. Tags are cut out one by one: a page full of openings that
 // never close must not cost a search to the end for each of them.
 const low=small(page);let html='',i=0;for(;;){const a=low.indexOf('<noscript',i),b=a<0?-1:low.indexOf('</noscript',a);if(b<0){html+=page.slice(i);break}html+=page.slice(i,a);i=b+10}
 const at=u=>{try{const v=new URL(entity(u).trim(),base),f=/^https?:/.test(v.protocol)&&/viewer/i.test(v.pathname)&&v.searchParams.get('file');return /^https?:$/.test(v.protocol)?f?new URL(f,v).href:v.href:''}catch{return ''}}
 const tagAt=i=>html.slice(i,i+3000).split('>',1)[0],k=html.search(/http-equiv\s*=\s*["']?refresh/i),tag=k<0?'':tagAt(html.lastIndexOf('<',k)),meta=/^<meta\s/i.test(tag)?tag:'',wait=/content\s*=\s*["']?\s*(\d*)/i.exec(meta)?.[1],to=/url\s*=\s*["']?([^"'>\s]+)/i.exec(meta)?.[1]
 const script=html.length<20000&&(/(?<![\w$])location(?:\.href)?\s*=\s*(["'])([^"'\n]{1,1000})\1/.exec(html)?.[2]||/(?<![\w$])location\.(?:replace|assign)\(\s*(["'])([^"'\n]{1,1000})\1/.exec(html)?.[2])
 const frames=[];for(const m of html.matchAll(/<(?:i?frame|embed|object)\s/gi)){const u=/\s(?:src|data)\s*=\s*["']?([^"'\s]+)/i.exec(tagAt(m.index))?.[1],to=u?at(u):'';if(to)frames.push(to);if(frames.length>=100)break}
 return {next:to&&+wait<=10?at(to):script?at(script):'',frames:[...new Set(frames)]}
}
// Lines that say how to reach the people behind a page. They stand at its foot, which is left out otherwise.
const CONTACT=/(?<!\d)(?:400[- ]?\d{3,4}[- ]?\d{3,4}|\(?0\d{2,3}\)?[- ]?\d{7,8}|1[3-9]\d[- ]?\d{4}[- ]?\d{4})(?!\d)|[\w.+-]+@[\w-]+\.\w+|(?:地址|电话|手机|热线|传真|微信|QQ|Tel|Address)\s*[:：]\s*\S{2,}/i
function contacts(page,whole,text){
 const low=small(page),a=low.lastIndexOf('<footer'),b=low.indexOf('</footer',a),foot=a>=0?readable('<div'+page.slice(a+7,b<0?a+50000:b)).text:''
 const said=new Set(text.split('\n')),out=new Set();for(const l of (whole+'\n'+foot).split('\n')){if(l.length<=200&&!said.has(l)&&CONTACT.test(l))out.add(l.replace(/^- /,''));if(out.size>=8)break}
 return [...out]
}
// A gate instead of the page.
const GATE=/安全验证|人机验证|滑动验证|访问验证|行为验证|完成验证|拖动.{0,6}滑块|访问异常|异常访问|captcha|just a moment|verify (?:that )?you are (?:a )?human/i
export async function fetchPage(raw,o={}){
 const r=await fetchRaw(raw,{...o,files:MAX_FILE}),{body,type}=r,head=opening(body,512).replace(/^\xef\xbb\xbf/,'').trimStart().toLowerCase(),LONG='内容很长，只读了前面一部分'
 if((isFile(r.headers)||MAGIC.test(head))&&!/^<(?:!doctype html|html|head|meta|!--)/.test(head)){
  const name=fileName(r.url,r.headers,type),d=await fileText(name,body,o.eyes),picture=d.kind==='image'||/^image\//.test(type),text=picture&&d.kind!=='image'?'':String(d.text||'').trim(),notes=[d.note,text.length>MAX_TEXT&&LONG].filter(Boolean).join('；')
  if(!text)throw Error('打开了链接里的'+(picture?'图片':'文件')+'「'+name+'」，但没有读到文字。'+(d.note||'可以把它下载下来直接发过来'))
  return {url:r.url.href,title:name,text:text.slice(0,MAX_TEXT),links:[],file:true,...(notes?{note:notes}:{})}
 }
 if(/^(?:audio|video|font)\//.test(type))throw Error('这个链接是音视频，不是网页，读不出文字')
 let page=decode(body,type);const html=/html|xml/.test(type)?!/\bjson\b/.test(type):/^\s*<(?:!doctype|html|\?xml|head|body)/i.test(page)
 if(!html){const text=page.replace(/\u0000/g,'').trim();if(!text)throw Error('这个网页是空的');return {url:r.url.href,title:'',text:text.slice(0,MAX_TEXT),links:[],...(r.cut||text.length>MAX_TEXT?{note:LONG}:{})}}
 // A news feed: its texts are wrapped, and its parts stand next to each other without anything between them.
 if(/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[^>]*-->\s*)*<(?:rss|feed|rdf:RDF|urlset)\b/i.test(page))page=page.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/&lt;(\/?[a-z][^<>]{0,500}?)&gt;/gi,'<$1>').replace(/<\/(?:item|entry|title|link|description|summary|content|content:encoded|pubDate|updated|published|author|name|guid|id|loc|lastmod)>/gi,'$&<br>')
 const whole=readable(page),part=mainPart(page),main=part?readable(part).text:'',mine=main.length>=200&&main.length*4>=whole.text.length,on=onward(page,r.url.href),left=o.hops??3
 if(whole.text.length<120&&left>0){
  const more=u=>fetchPage(u,{...o,hops:left-1}).catch(e=>{if(o.signal?.aborted)throw e;return null})
  if(on.next&&on.next!==r.url.href){const v=await more(on.next);if(v)return v}
  const got=on.frames.length?(await Promise.all(on.frames.slice(0,4).map(more))).filter(Boolean):[]
  if(got.length)return {url:r.url.href,title:whole.title||got[0].title,text:[whole.text,...got.map(v=>v.text)].filter(Boolean).join('\n\n').slice(0,MAX_TEXT),links:got.flatMap(v=>v.links).slice(0,MAX_LINKS),...(got.find(v=>v.date)?{date:got.find(v=>v.date).date}:{}),...(got.find(v=>v.note)?{note:got.find(v=>v.note).note}:{})}
 }
 let text=(mine?main:whole.text).slice(0,MAX_TEXT)
 if(text.length<300&&GATE.test(whole.title+' '+text))throw Error('对方的网站要先做人机验证，这一页没有读到。可以在浏览器里打开，把内容复制过来，或者截图发来')
 if(!text)throw Error('网页打开了，但没有读到文字，可能要登录，或者要在浏览器里才显示。可以把内容复制过来')
 // Links inside the article come first, the menus of the site after them. A file or a page of the same site that is shown
 // inside this one counts as a link: what matters is often in there.
 const inside=[...on.frames.filter(u=>DOCUMENT.test(u)||new URL(u).host===r.url.host).slice(0,10).map(url=>({text:DOCUMENT.test(url)?'页面里嵌着的文件':'页面里嵌着的另一页',url})),...(mine?linksOf(part,r.url.href):[])],known=new Set(inside.map(l=>l.url)),links=[...inside,...linksOf(page,r.url.href).filter(l=>!known.has(l.url))].slice(0,MAX_LINKS),date=publishedOn(page,whole.text)
 const title=whole.title||text.split('\n')[0].replace(/^#+ /,'').slice(0,80),notes=[text.length<120&&/<script/i.test(page)&&'读到的文字很少，这个网页的内容可能要在浏览器里才显示',(r.cut||(mine?main:whole.text).length>MAX_TEXT)&&LONG].filter(Boolean).join('；'),foot=contacts(page,mine?whole.text:'',text)
 // At the end of a long page nobody would see it.
 if(foot.length){const f='页面底部写着：\n'+foot.join('\n');text=text.length>3000?f+'\n\n'+text:text+'\n\n'+f}
 return {url:r.url.href,title,text,links,...(date?{date}:{}),...(notes?{note:notes}:{})}
}
