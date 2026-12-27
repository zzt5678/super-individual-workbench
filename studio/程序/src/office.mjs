// Office, CSV and PDF files in; Word, Excel, CSV and printable pages out. No dependencies beyond node:zlib.
// Every file comes from outside (customers, suppliers, exports of other systems), so a reader never trusts a size,
// a count or a nesting depth it finds in the file, never loads anything the file points at, and never writes to disk.
// Whatever goes wrong reaches the boss as a Chinese sentence that says what to do next.
// (resources.mjs archive() is not reused: it refuses names like [Content_Types].xml and does not compress.)
import {createRequire} from 'node:module'
import {inflateSync,inflateRawSync,deflateRawSync,crc32,constants} from 'node:zlib'
import {extOf,sniffImage} from './attachments.mjs'
const MB=1024*1024
const FILE_MAX=30*MB
const PART_MAX=60*MB            // one part of an Office file, unpacked
const SHEET_MAX=120*MB          // one worksheet: beyond this only its beginning is read
const TOTAL_MAX=260*MB          // everything unpacked from one file
const ENTRIES_MAX=20000
const ROWS_MAX=100000,CELLS_MAX=1000000,COLS_MAX=500
const TEXT_MAX=400000           // characters of the text version of a workbook
const DOC_TEXT_MAX=1500000
const BLOCKS_MAX=400000         // paragraphs and cells of one Word file
const LIST_MAX=70000            // styles, number definitions, sheets, relationships
const PDF_PAGES=500,PDF_MS=8000
class Trouble extends Error{}
const stop=text=>{throw new Trouble(text)}
const DAMAGED='文件已经损坏或者不完整，读不出来。让对方重新发一次，或者用原来的软件打开后另存一份'
const LOCKED='文件设了打开密码，读不了。去掉密码另存一份就能读'
const BOMB='文件解开以后大得不正常，为安全没有读取'
const HUGE='文件内容太多，一次读不完。拆成几份再发来'
const num=v=>Number.isFinite(v)?v:0
const said=list=>{const v=list.filter(Boolean);return v.length?{note:v.join('。')+'。'}:{}}
// ---------- the way in ----------
export function readDocument(name,bytes){
 try{return read(String(name??''),toBuffer(bytes))}catch(e){
  if(e instanceof Trouble)throw e
  // Out-of-range reads, recursion limits and so on: always a file that is not what it claims to be.
  throw new Trouble(DAMAGED)
 }
}
function toBuffer(v){
 if(Buffer.isBuffer(v))return v
 if(ArrayBuffer.isView(v))return Buffer.from(v.buffer,v.byteOffset,v.byteLength)
 if(v instanceof ArrayBuffer)return Buffer.from(v)
 return stop('没有收到文件内容，重新选一次文件')
}
const IMAGE_EXTS=['png','jpg','jpeg','gif','webp','bmp','tif','tiff','heic','heif','svg','ico']
const LEGACY={doc:['旧版 Word 文件（.doc）','.docx'],wps:['旧版 WPS 文字（.wps）','.docx'],xls:['旧版 Excel 文件（.xls）','.xlsx'],et:['旧版 WPS 表格（.et）','.xlsx'],ppt:['旧版幻灯片（.ppt）','PDF']}
// The content decides, the name only breaks ties: files are renamed and mislabelled all the time.
function read(name,buf){
 if(!buf.length)stop('文件是空的，里面什么都没有')
 if(buf.length>FILE_MAX)stop('文件超过 30 MB，太大了读不了。拆小一点，或者只发需要的那几页')
 const ext=extOf(name)
 if(buf.length>3&&buf[0]===0x50&&buf[1]===0x4b&&(buf[2]===3&&buf[3]===4||buf[2]===5&&buf[3]===6))return readPackage(buf)
 if(/^(?:526172211a07|377abcaf271c)/.test(buf.subarray(0,6).toString('hex')))stop('压缩包是 '+(buf[0]===0x37?'7z':'rar')+' 格式，这里只打得开 zip。解开以后重新压成 zip，或者把里面的文件直接发来')
 if(buf.subarray(0,1024).indexOf('%PDF-')>=0)return readPDF(buf)
 if(buf.length>7&&buf.readUInt32BE(0)===0xd0cf11e0){
  // Password-protected .docx/.xlsx are wrapped in the old container format, with this stream name inside.
  if(buf.indexOf(Buffer.from('EncryptedPackage','utf16le'))>=0)stop(LOCKED)
  const [what,to]=LEGACY[ext]||['旧版办公文件',' .docx 或 .xlsx']
  stop('文件是'+what+'，这里还读不了。用 WPS 或 Office 打开，另存为 '+to.trim()+' 就能读')
 }
 if(sniffImage(buf)||IMAGE_EXTS.includes(ext))return {kind:'image',text:'',note:'这是图片，图片上的字没有提取。'}
 // The first bytes of a file cut off in transit, or a name that promises what the content is not.
 if(ext==='pdf'||buf[0]===0x50&&(buf.length===1||buf[1]===0x4b)&&/^(?:doc|xls|ppt)[xm]$|^zip$/.test(ext))stop(DAMAGED)
 const text=decodeText(buf)
 if(['csv','tsv','tab'].includes(ext))return readCSV(name,text,ext)
 if(/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--|<!doctype html|<html|<head|<meta|<table|<style)/i.test(text.slice(0,2000)))return readHTML(name,text,ext)
 // Many order and till systems export plain text or a web page and just call it .xls.
 if(['xls','xlsx','et'].includes(ext)){
  if(/<Workbook[\s>]/.test(text.slice(0,4000)))stop('表格是很老的 XML 格式，这里还读不了。用 WPS 或 Excel 打开，另存为 .xlsx 就能读')
  return readCSV(name,text,ext)
 }
 return {kind:'text',text:text.slice(0,DOC_TEXT_MAX),...said([text.length>DOC_TEXT_MAX&&'内容太长，只读了前面一部分'])}
}
// ---------- plain text ----------
const count=(s,re)=>{let n=0;for(const _ of s.matchAll(re))n++;return n}
function decodeText(buf){
 let text
 if(buf[0]===0xff&&buf[1]===0xfe)text=new TextDecoder('utf-16le').decode(buf)
 else if(buf[0]===0xfe&&buf[1]===0xff)text=new TextDecoder('utf-16be').decode(buf)
 else{
  const head=buf.subarray(0,4096)
  let odd=0,even=0
  head.forEach((b,i)=>{if(!b)i&1?odd++:even++})
  if(odd>head.length*0.15&&even<odd/8)text=new TextDecoder('utf-16le').decode(buf)
  else if(even>head.length*0.15&&odd<even/8)text=new TextDecoder('utf-16be').decode(buf)
  else text=eightBit(buf)
 }
 if(count(text.slice(0,20000),/[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/g)>Math.min(text.length,20000)*0.02)stop('文件不是文字、表格或 PDF，这里读不了')
 return text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n').replaceAll('\u0000','')
}
function eightBit(buf){
 try{return new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{}
 // One broken byte (a file cut off in transit) must not turn a whole UTF-8 file into GB18030 gibberish.
 const loose=new TextDecoder('utf-8').decode(buf),bad=count(loose,/\ufffd/g)
 if(bad<=Math.max(2,count(loose,/[\u0080-\ufffc]/g)*0.01)&&count(loose,/[\u0080-\ufffc]/g)>=bad*10)return loose
 const gb=new TextDecoder('gb18030').decode(buf)
 return count(gb,/\ufffd/g)<=bad?gb:loose
}
// ---------- CSV ----------
// quoted=false reads quotes as ordinary characters: the way out when a stray inch mark swallowed the rest of the file.
function splitCSV(text,delim,{rows:maxRows=ROWS_MAX,cells:maxCells=CELLS_MAX,quoted=true}={}){
 const rows=[],n=text.length
 let row=[],i=0,cells=0,cut=false
 const endRow=()=>{if(row.some(v=>v!==''))rows.push(row);row=[]}
 while(i<=n){
  if(rows.length>=maxRows||cells>=maxCells){cut=i<n;break}
  let cell=''
  if(quoted&&text[i]==='"'){
   i++
   for(;;){
    const q=text.indexOf('"',i)
    if(q<0)return splitCSV(text,delim,{rows:maxRows,cells:maxCells,quoted:false})
    cell+=text.slice(i,q);i=q+1
    if(text[i]!=='"')break
    cell+='"';i++
   }
  }
  const from=i
  while(i<n&&text[i]!==delim&&text[i]!=='\n')i++
  cell+=text.slice(from,i)
  row.push(tidyCell(cell));cells++
  if(i>=n){endRow();break}
  if(text[i]==='\n')endRow()
  i++
 }
 return {rows,cut}
}
// Exports protect long numbers from Excel with ="00123", a leading ' or a tab. The wrapping is not part of the value.
function tidyCell(v){
 const t=v.trim(),m=/^="([^"]*)"$/.exec(t)
 if(m)return m[1].trim()
 return /^'[\d+=@-]/.test(t)?t.slice(1):t
}
function sniffDelim(text){
 const sample=text.slice(0,20000).split('\n').slice(0,30).join('\n')
 let best=',',top=0
 for(const d of [',','\t',';','|']){
  const widths=splitCSV(sample,d).rows.map(r=>r.length),tally=new Map()
  for(const w of widths)tally.set(w,(tally.get(w)||0)+1)
  const [w,c]=[...tally].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0]||[1,0]
  const score=w>1?c/widths.length+Math.min(w,50)/1000:0
  if(score>top){top=score;best=d}
 }
 return best
}
// Excel shows a column of digits as numbers; so do we, but only when every value survives the trip: codes with leading
// zeros, phone numbers, card numbers and anything mixed stay exactly as written.
const PLAIN=/^-?(?:0|[1-9]\d{0,9})(?:\.\d{1,8})?$/
function numericColumns(rows){
 const width=rows.reduce((n,r)=>Math.max(n,r.length),0)
 for(let c=0;c<width;c++){
  let seen=0,ok=true
  for(let r=1;r<rows.length&&ok;r++){const v=rows[r][c]??'';if(v!==''){seen++;ok=PLAIN.test(v)}}
  if(ok&&seen)for(let r=1;r<rows.length;r++)if((rows[r][c]??'')!=='')rows[r][c]=Number(rows[r][c])
 }
 return rows
}
const sheetNameOf=name=>name.replace(/^.*[\\/]/,'').replace(/\.[^.]*$/,'').trim().slice(0,60)||'表格'
function readCSV(name,text,ext){
 let delim=ext==='tsv'||ext==='tab'?'\t':''
 const sep=/^sep=(.)\n/i.exec(text)
 if(sep){delim=sep[1];text=text.slice(6)}
 const {rows,cut}=splitCSV(text,delim||sniffDelim(text))
 const sheets=[{name:sheetNameOf(name),rows:squeeze(numericColumns(rows)).rows}]
 return {kind:'table',text:sheetsText(sheets),sheets,...said([!rows.length&&'表格是空的',cut&&rows.length&&'表格太长，只读了前 '+rows.length+' 行，合计和统计会不全'])}
}
// Drops columns nobody filled in and gives every row the same width. Empty rows are never collected in the first place.
function squeeze(rows){
 const used=new Set()
 for(const r of rows)r.forEach((v,c)=>{if(v!==''&&v!==undefined)used.add(c)})
 let cols=[...used].sort((a,b)=>a-b)
 const wide=cols.length>COLS_MAX
 cols=cols.slice(0,COLS_MAX)
 const most=Math.max(1,Math.floor(5*CELLS_MAX/Math.max(1,cols.length)))
 return {rows:rows.slice(0,most).map(r=>cols.map(c=>r[c]??'')),cols,wide,cut:rows.length>most}
}
// ---------- web pages (and .xls files that are web pages inside) ----------
const HTML_NAMES=new Map(Object.entries({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',yen:'¥',middot:'·',times:'×',mdash:'—',ndash:'–',hellip:'…',ldquo:'“',rdquo:'”',copy:'©',reg:'®',deg:'°'}))
// Walks the tags once from left to right; an unclosed tag ends the walk, so hostile input cannot make it slow.
function readHTML(name,html,ext){
 const out=[],tables=[],spans=[]
 // Spans multiply: a few bytes can ask for millions of cells, so every cell made is counted.
 let i=0,cell=null,row=null,table=null,title='',room=CELLS_MAX
 const say=s=>{const t=decodeRefs(s,HTML_NAMES).replace(/[ \t\n]+/g,' ');if(cell)cell.text+=t;else if(!table&&t.trim())out.push(t)}
 const endCell=()=>{
  if(!cell||!row)return
  const {at,text,cols,down}=cell
  cell=null
  if(at>=COLS_MAX||room<=0)return
  row[at]=text.replace(/ *\n */g,'\n').trim();room--
  for(let k=1;k<cols&&at+k<COLS_MAX;k++,room--)row[at+k]=''
  if(down>1)for(let k=0;k<cols&&at+k<COLS_MAX;k++)spans[at+k]={left:down-1,text:k?'':row[at]}
 }
 const endRow=()=>{endCell();if(row?.some(Boolean)&&table.length<ROWS_MAX)table.push(row);row=null}
 const endTable=()=>{endRow();if(table?.length){tables.push(table);out.push('\n\n\u0001'+(tables.length-1)+'\n\n')}table=null;spans.length=0}
 for(;;){
  const lt=html.indexOf('<',i)
  if(lt<0){say(html.slice(i));break}
  if(lt>i)say(html.slice(i,lt))
  if(html.startsWith('<!--',lt)){const e=html.indexOf('-->',lt+4);if(e<0)break;i=e+3;continue}
  const gt=html.indexOf('>',lt)
  if(gt<0)break
  const m=/^<(\/?)([a-z][a-z0-9]*)/i.exec(html.slice(lt,lt+20))
  i=gt+1
  if(!m)continue
  const tag=m[2].toLowerCase(),closing=!!m[1]
  if(!closing&&['script','style','title','noscript','template'].includes(tag)){
   const re=new RegExp('</'+tag,'ig')
   re.lastIndex=i
   const e=re.exec(html)?.index
   if(e===undefined)break
   if(tag==='title')title=decodeRefs(html.slice(i,e),HTML_NAMES).trim().slice(0,60)
   const g=html.indexOf('>',e)
   if(g<0)break
   i=g+1;continue
  }
  if(tag==='table'){if(closing)endTable();else{endTable();table=[]}}
  else if(tag==='tr'&&table){endRow();if(!closing)row=[]}
  else if((tag==='td'||tag==='th')&&table){
   endCell()
   if(!closing){
    row??=[]
    let at=row.length
    // A cell that spans rows pushes the cells below it to the right.
    while(spans[at]?.left>0){spans[at].left--;row[at]=spans[at].text;at++;room--}
    const raw=html.slice(lt,gt),n=(k,max)=>Math.min(max,Math.max(1,parseInt(new RegExp('\\s'+k+'\\s*=\\s*["\']?(\\d{1,5})','i').exec(raw)?.[1]||'1',10)))
    cell={at,text:'',cols:n('colspan',COLS_MAX),down:n('rowspan',5000)}
   }
  }else if(cell){if(tag==='br'||tag==='p'&&closing||tag==='div'&&closing)cell.text+='\n'}
  else if(/^h[1-6]$/.test(tag))out.push(closing?'\n\n':'\n\n'+'#'.repeat(+tag[1])+' ')
  else if(tag==='li'&&!closing)out.push('\n- ')
  else if(/^(?:p|div|br|ul|ol|section|article|header|footer|blockquote|hr)$/.test(tag))out.push(tag==='p'?'\n\n':'\n')
 }
 endTable()
 const sheets=tables.map((rows,k)=>({name:(tables.length>1?(title||sheetNameOf(name))+' '+(k+1):title||sheetNameOf(name)),rows:squeeze(numericColumns(rows)).rows}))
 if(['xls','xlsx','et'].includes(ext)&&sheets.length)return {kind:'table',text:sheetsText(sheets),sheets}
 const text=out.join('').replace(/\u0001(\d+)/g,(_,k)=>tableText(sheets[+k],{maxRows:2000,maxChars:TEXT_MAX,title:false})).replace(/[ \t]+\n/g,'\n').replace(/\n[ \t]+/g,'\n').replace(/\n{3,}/g,'\n\n').trim()
 return {kind:'text',text:text.slice(0,DOC_TEXT_MAX),...(sheets.length?{sheets}:{}),...said([!text&&'页面里没有文字'])}
}
// ---------- zip ----------
// Chinese Windows writes names in its own code page and says so nowhere; a Mac writes UTF-8 and does not say so either.
// One program wrote all names of an archive, so the names are judged together: one that cannot be UTF-8 settles it for
// all, and so does one that reads as Chinese. What is left is short (「图纸」 passes for two odd UTF-8 letters, 「30°」 for
// one Chinese character); there it counts which system wrote the archive. Some programs add the right name in a field.
const decoded=(raw,name)=>{try{return new TextDecoder(name,{fatal:true}).decode(raw)}catch{return null}}
function nameEntries(list){
 const open=[]
 for(const e of list){
  const x=e.extra;let own=null
  for(let p=0;p+4<=x.length;p+=4+x.readUInt16LE(p+2))if(x.readUInt16LE(p)===0x7075&&x.readUInt16LE(p+2)>5&&p+9<=x.length&&x.readUInt32LE(p+5)===crc32(e.raw)){own=x.toString('utf8',p+9,p+4+x.readUInt16LE(p+2));break}
  const utf=own??decoded(e.raw,'utf-8');e.name=utf??''
  if(own===null&&!(e.flags&0x800&&utf!==null)&&e.raw.some(b=>b>127))open.push({e,utf})
 }
 const gb=open.some(x=>x.utf===null)?true:open.some(x=>/[\u0800-\uffff]/.test(x.utf))?false:null
 for(const {e,utf} of open){
  const other=gb===false?null:decoded(e.raw,'gb18030'),unix=[3,19].includes(e.by)
  e.name=other!==null&&(gb||!unix&&/[\u4e00-\u9fff]/.test(other))?other:utf??e.raw.toString('utf8')
 }
 for(const e of list){e.name=e.name.replaceAll('\\','/').replace(/^\/+/,'');delete e.raw;delete e.extra}
}
// What a Mac or Windows adds to an archive by itself.
const ZIP_JUNK=/(?:^|\/)(?:__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._)/i
// The files of an ordinary zip, without folders and leftovers. data() of one is read only when it is wanted.
export function openArchive(bytes){
 const buf=toBuffer(bytes),zip=openZip(buf)
 const files=zip.entries().filter(e=>!e.name.endsWith('/')&&e.name&&!ZIP_JUNK.test(e.name)).map(e=>({name:e.name,size:e.size,locked:!!(e.flags&1),data:()=>zip.data(e,{max:TOTAL_MAX})}))
 return {files}
}
const sizeText=n=>n<1024?n+' 字节':n<MB?Math.round(n/1024)+' KB':(n/MB).toFixed(1)+' MB'
function readArchive(buf){
 const {files}=openArchive(buf);if(!files.length)stop('压缩包是空的，里面一个文件都没有')
 return {kind:'archive',text:'压缩包里有 '+files.length+' 个文件：\n'+files.slice(0,400).map(f=>f.name+'（'+sizeText(f.size)+'）').join('\n')+(files.length>400?'\n还有 '+(files.length-400)+' 个没有列出':''),note:files.some(f=>f.locked)?'压缩包设了密码，看得到文件名，打不开里面的内容。':''}
}
function openZip(buf){
 let end=-1
 for(let i=buf.length-22,low=Math.max(0,buf.length-65557);i>=low;i--)if(buf.readUInt32LE(i)===0x06054b50){end=i;break}
 if(end<0)stop(DAMAGED)
 let total=buf.readUInt16LE(end+10),at=buf.readUInt32LE(end+16)
 const big=p=>{const v=buf.readBigUInt64LE(p);return v>BigInt(buf.length)?stop(DAMAGED):Number(v)}
 // zip64: written by some export programs even for small files. Everything still has to lie inside this buffer.
 if(total===0xffff||at===0xffffffff||buf.readUInt32LE(end+12)===0xffffffff){
  if(end<20||buf.readUInt32LE(end-20)!==0x07064b50)stop(DAMAGED)
  const e=big(end-12)
  if(buf.readUInt32LE(e)!==0x06064b50)stop(DAMAGED)
  total=big(e+32);at=big(e+48)
 }
 if(total>ENTRIES_MAX)stop(BOMB)
 const files=new Map(),all=[]
 let spent=0
 for(let k=0;k<total;k++){
  if(at+46>buf.length||buf.readUInt32LE(at)!==0x02014b50)stop(DAMAGED)
  const nameLen=buf.readUInt16LE(at+28),extraLen=buf.readUInt16LE(at+30)
  const e={flags:buf.readUInt16LE(at+8),method:buf.readUInt16LE(at+10),crc:buf.readUInt32LE(at+16),packed:buf.readUInt32LE(at+20),size:buf.readUInt32LE(at+24),at:buf.readUInt32LE(at+42),by:buf[at+5],raw:buf.subarray(at+46,at+46+nameLen),extra:buf.subarray(at+46+nameLen,at+46+nameLen+extraLen)}
  if([e.size,e.packed,e.at].includes(0xffffffff)){
   let p=at+46+nameLen
   const last=p+extraLen
   while(p+4<=last&&buf.readUInt16LE(p)!==1)p+=4+buf.readUInt16LE(p+2)
   if(p+4>last)stop(DAMAGED)
   p+=4
   if(e.size===0xffffffff){const v=buf.readBigUInt64LE(p);e.size=v>9007199254740991n?stop(BOMB):Number(v);p+=8}
   if(e.packed===0xffffffff){e.packed=big(p);p+=8}
   if(e.at===0xffffffff)e.at=big(p)
  }
  all.push(e)
  at+=46+nameLen+extraLen+buf.readUInt16LE(at+32)
 }
 // Two drawings called A1.dwg and a1.dwg are two files; only the parts of an Office file are looked up by name.
 nameEntries(all);for(const e of all)files.set(e.name.toLowerCase(),e)
 // prefix: give back the beginning of a part that is honestly too big instead of refusing the whole file.
 function data(name,{max=PART_MAX,prefix=false}={}){
  const e=typeof name==='object'?name:files.get(String(name).toLowerCase())
  if(!e)return null
  if(e.flags&1)stop(LOCKED)
  if(e.method!==0&&e.method!==8)stop('文件的压缩方式很少见，读不了。用 WPS 或 Office 打开后另存一份就能读')
  if(e.at+30>buf.length||buf.readUInt32LE(e.at)!==0x04034b50)stop(DAMAGED)
  const from=e.at+30+buf.readUInt16LE(e.at+26)+buf.readUInt16LE(e.at+28)
  if(from+e.packed>buf.length)stop(DAMAGED)
  const raw=buf.subarray(from,from+e.packed),limit=Math.min(max,TOTAL_MAX-spent)
  // Real worksheets shrink 5 to 60 times. Hundreds of times means a file built to fill the memory.
  if(e.size>max&&e.size>raw.length*150)stop(BOMB)
  if(e.size>limit){
   if(!prefix||limit<MB)stop(HUGE)
   for(let share=limit/e.size*0.9;share>0.001;share*=0.6)try{
    const out=e.method?inflateRawSync(raw.subarray(0,Math.floor(raw.length*share)),{finishFlush:constants.Z_SYNC_FLUSH,maxOutputLength:limit}):raw.subarray(0,limit)
    spent+=out.length
    return Object.assign(out,{partial:true})
   }catch(err){if(err.code!=='ERR_BUFFER_TOO_LARGE')stop(DAMAGED)}
   stop(BOMB)
  }
  let out=raw
  if(e.method)try{out=inflateRawSync(raw,{maxOutputLength:Math.max(1,limit)})}catch(err){stop(err.code==='ERR_BUFFER_TOO_LARGE'?BOMB:DAMAGED)}
  if(out.length!==e.size||e.crc&&crc32(out)!==e.crc)stop(DAMAGED)
  spent+=out.length
  return out
 }
 return {has:n=>files.has(String(n).toLowerCase()),data,names:()=>[...files.keys()],entries:()=>all,xml:(n,o)=>{const b=data(n,o);return b&&Object.assign(new String(xmlDecode(b)),{partial:!!b.partial})}}
}
function xmlDecode(b){
 if(b[0]===0xff&&b[1]===0xfe||b[0]===0x3c&&b[1]===0)return new TextDecoder('utf-16le').decode(b).replace(/^\ufeff/,'')
 if(b[0]===0xfe&&b[1]===0xff||b[0]===0&&b[1]===0x3c)return new TextDecoder('utf-16be').decode(b).replace(/^\ufeff/,'')
 return b.toString('utf8').replace(/^\ufeff/,'')
}
// ---------- XML ----------
const XML_NAMES=new Map([['amp','&'],['lt','<'],['gt','>'],['quot','"'],['apos',"'"]])
const char=n=>n>0&&n<=0x10ffff&&!(n>=0xd800&&n<0xe000)?String.fromCodePoint(n):''
function decodeRefs(s,names=XML_NAMES){
 if(!s.includes('&'))return s
 return s.replace(/&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[A-Za-z][A-Za-z0-9]{0,15});/g,(m,k)=>k[0]!=='#'?names.get(k)??m:char(/x/i.test(k[1])?parseInt(k.slice(2),16):+k.slice(1)))
}
// Calls open(name, attributes, selfClosing) / close(name) / text(raw) in order. No tree, no recursion, and no document
// type at all: Office files may not contain one, and it is the only door for entity expansion and outside references.
function scan(xml,{open,close,text},loose=false){
 xml=String(xml)
 const n=xml.length
 for(let i=0;;){
  const lt=xml.indexOf('<',i)
  if(lt<0){if(i<n)text?.(xml.slice(i));return}
  if(lt>i)text?.(xml.slice(i,lt))
  const c=xml.charCodeAt(lt+1)
  if(c===33||c===63){
   let e
   if(c===63)e=xml.indexOf('?>',lt)+1
   else if(xml.startsWith('<!--',lt))e=xml.indexOf('-->',lt+4)+2
   else if(xml.startsWith('<![CDATA[',lt)){e=xml.indexOf(']]>',lt)+2;if(e>1)text?.(xml.slice(lt+9,e-2),true)}
   else stop('文件里夹带了不该有的内容，为安全没有读取')
   if(e<=lt){if(loose)return;stop(DAMAGED)}
   i=e+1;continue
  }
  let j=lt+1,q=0
  for(;j<n;j++){const k=xml.charCodeAt(j);if(q){if(k===q)q=0}else if(k===62)break;else if(k===34||k===39)q=k}
  if(j>=n){if(loose)return;stop(DAMAGED)}
  if(c===47)close?.(xml.slice(lt+2,j).trim())
  else{
   const self=xml.charCodeAt(j-1)===47,e=self?j-1:j
   let k=lt+1
   while(k<e&&xml.charCodeAt(k)>32)k++
   const name=xml.slice(lt+1,k)
   if(open?.(name,xml.slice(k,e),self)===false)return
   if(self)close?.(name)
  }
  i=j+1
 }
}
const ATTR=new Map()
function attr(raw,name){
 let re=ATTR.get(name)
 if(!re)ATTR.set(name,re=new RegExp('(?:^|\\s)(?:[\\w.-]+:)?'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')'))
 const m=re.exec(raw)
 return m?decodeRefs(m[1]??m[2]):undefined
}
const local=n=>n.slice(n.indexOf(':')+1)
const isOn=v=>v===undefined||!/^(?:0|false|off|none)$/i.test(v)
function resolvePart(base,target){
 const parts=target.startsWith('/')?[]:base.split('/').slice(0,-1)
 for(const p of target.split('/'))if(p==='..')parts.pop();else if(p&&p!=='.')parts.push(p)
 return parts.join('/')
}
function relations(zip,part){
 const cut=part.lastIndexOf('/')+1,xml=zip.xml(part.slice(0,cut)+'_rels/'+part.slice(cut)+'.rels'),out=new Map()
 if(xml)scan(xml,{open(name,raw){
  if(out.size>LIST_MAX)return false
  if(local(name)==='Relationship'&&attr(raw,'TargetMode')!=='External')out.set(attr(raw,'Id'),{type:local((attr(raw,'Type')||'').replace(/^.*\//,'')),part:resolvePart(part,attr(raw,'Target')||'')})
 }})
 return out
}
const related=(zip,rels,type,fallback)=>{for(const r of rels.values())if(r.type===type&&zip.has(r.part))return r.part;return zip.has(fallback)?fallback:''}
function readPackage(buf){
 const zip=openZip(buf)
 const main=related(zip,relations(zip,''),'officeDocument',['word/document.xml','xl/workbook.xml','ppt/presentation.xml'].find(p=>zip.has(p))||'')
 if(!main){
  const names=zip.names()
  // By their own marks, not by a folder that happens to be called index.
  if(names.some(n=>/^index\/[^/]+\.iwa$/.test(n))||names.includes('index.zip')&&names.some(n=>/^(?:metadata|data)\/|^preview[^/]*\.jpg$/.test(n)))stop('文件是苹果的 Pages 或 Numbers 格式，这里读不了。在苹果电脑上选「文件」里的「导出为」，存成 Word 或 Excel 就能读')
  if(names.includes('content.xml')&&/^application\/vnd\.oasis/.test(String(zip.data('mimetype')||'')))stop('文件是 OpenDocument 格式，这里读不了。用 WPS 或 Office 打开，另存为 .docx 或 .xlsx 就能读')
  return readArchive(buf)
 }
 if(/\.bin$/i.test(main))stop('表格是二进制格式（.xlsb），这里读不了。用 Excel 或 WPS 打开，另存为 .xlsx 就能读')
 const xml=zip.xml(main)
 let root=''
 scan(xml,{open(name){root=local(name);return false}},true)
 if(root==='document')return readDocx(zip,main,xml)
 if(root==='workbook')return readXlsx(zip,main,xml,buf)
 if(root==='presentation')return readPptx(zip,main,xml)
 return stop(DAMAGED)
}
// ---------- slides ----------
// The words of one slide in the order they were put there; tables row by row. Placeholders for date and page number say nothing.
function slideText(xml){
 const out=[];let skip=false,para='',row=null,cell=null,on=false,title='',number=false
 const line=t=>{if(!t.trim())return;if(cell)cell.push(t.trim());else out.push(t.trim())}
 scan(xml,{
  open(name,raw){
   const n=local(name)
   if(n==='sp'){skip=false;title=''}else if(n==='ph'){const t=attr(raw,'type');skip=['sldNum','dt','ftr','hdr','sldImg'].includes(t);if(['title','ctrTitle'].includes(t))title='# '}
   else if(n==='tr')row=[];else if(n==='tc')cell=[];else if(n==='p')para='';else if(n==='br')para+=' ';else if(n==='t')on=true;else if(n==='fld')number=attr(raw,'type')==='slidenum'
  },
  close(name){
   const n=local(name)
   if(n==='t')on=false
   else if(n==='fld')number=false
   else if(n==='p'){if(!skip)line((para.trim()?title:'')+para);para='';title=''}
   else if(n==='tc'){row?.push((cell||[]).join('；'));cell=null}
   else if(n==='tr'){if(row?.some(Boolean))out.push(row.join(' | '));row=null}
   else if(n==='sp')skip=false
  },
  text(t,literal){if(on&&!skip&&!number)para+=literal?t:decodeRefs(t)}
 })
 return out
}
function readPptx(zip,main,xml){
 const rels=relations(zip,main),order=[],texts=[];let pictures=0
 scan(xml,{open(name,raw){if(local(name)==='sldId'){const r=rels.get(attr(raw,'r:id')??attr(raw,'id'));if(r&&zip.has(r.part)&&order.length<LIST_MAX)order.push(r.part)}}})
 for(const [i,part] of order.entries()){
  const own=[...relations(zip,part).values()],body=slideText(zip.xml(part)),note=own.find(r=>r.type==='notesSlide'&&zip.has(r.part)),said=note?slideText(zip.xml(note.part)):[]
  pictures+=own.filter(r=>r.type==='image').length
  texts.push('【第 '+(i+1)+' 页】\n'+(body.join('\n')||'（这一页没有文字）')+(said.length?'\n备注：'+said.join('\n'):''))
 }
 if(!order.length)stop('幻灯片里一页都没有')
 const text=texts.join('\n\n')
 return {kind:'doc',text:text.slice(0,DOC_TEXT_MAX),...said(['幻灯片，一共 '+order.length+' 页',pictures&&'里面有 '+pictures+' 张图片，图片上的字没有读',text.length>DOC_TEXT_MAX&&'内容太长，只读了前面一部分'])}
}
// ---------- Word ----------
const CN='零一二三四五六七八九',CN_LEGAL='零壹贰叁肆伍陆柒捌玖'
function chinese(n,digits=CN,units=['','十','百','千']){
 if(n>=10000||n<0)return String(n)
 if(!n)return digits[0]
 let out='',gap=false
 for(let p=3;p>=0;p--){
  const d=Math.floor(n/10**p)%10
  if(d){out+=(gap&&out?digits[0]:'')+(d===1&&p===1&&!out&&digits===CN?'':digits[d])+units[p];gap=false}else gap=true
 }
 return out
}
function roman(n){let out='';for(const [v,s] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(n>=v&&out.length<20){out+=s;n-=v}return out}
const letter=n=>n>0?String.fromCharCode(97+(n-1)%26).repeat(Math.min(10,Math.ceil(n/26))):''
function ordinal(n,fmt){
 switch(fmt){
  case 'upperLetter':return letter(n).toUpperCase()
  case 'lowerLetter':return letter(n)
  case 'upperRoman':return roman(n)
  case 'lowerRoman':return roman(n).toLowerCase()
  case 'decimalZero':return String(n).padStart(2,'0')
  case 'chineseCounting':case 'chineseCountingThousand':case 'japaneseCounting':case 'taiwaneseCounting':case 'taiwaneseCountingThousand':return chinese(n)
  case 'ideographDigital':case 'japaneseDigitalTenThousand':case 'taiwaneseDigital':return String(n).replace(/\d/g,d=>'〇一二三四五六七八九'[d])
  case 'chineseLegalSimplified':case 'ideographLegalTraditional':case 'japaneseLegal':return chinese(n,CN_LEGAL,['','拾','佰','仟'])
  case 'ideographTraditional':return '甲乙丙丁戊己庚辛壬癸'[(n-1)%10]||''
  case 'decimalEnclosedCircle':case 'decimalEnclosedCircleChinese':return n>0&&n<=20?String.fromCharCode(0x245f+n):'('+n+')'
  case 'none':return ''
  default:return String(n)
 }
}
function readStyles(xml){
 const styles=new Map()
 let cur=null
 if(xml)scan(xml,{open(name,raw){
  const n=local(name)
  if(n==='style')cur=attr(raw,'type')==='paragraph'?{id:attr(raw,'styleId')}:null
  else if(!cur)return
  else if(n==='name')cur.name=attr(raw,'val')||''
  else if(n==='basedOn')cur.based=attr(raw,'val')
  else if(n==='outlineLvl')cur.outline=+attr(raw,'val')
  else if(n==='numId')cur.num=attr(raw,'val')
  else if(n==='ilvl')cur.ilvl=+attr(raw,'val')
 },close(name){if(local(name)==='style'&&cur){if(styles.size<LIST_MAX)styles.set(cur.id,cur);cur=null}}})
 return id=>{
  const out={name:styles.get(id)?.name||''}
  for(let s=styles.get(id),k=0;s&&k<12;s=styles.get(s.based),k++){
   out.outline??=s.outline
   if(out.num===undefined&&s.num!==undefined){out.num=s.num;out.ilvl=s.ilvl;out.numStyle=s.id}
   const h=/^(?:heading|标题)\s*([1-9])$/i.exec(s.name||'')
   if(h)out.outline??=+h[1]-1
  }
  return out
 }
}
// Contracts live on automatic numbers (第一条, 3.2, (一)), and Word stores none of them as text: they are counted here.
function readNumbering(xml){
 const abstracts=new Map(),nums=new Map(),counts=new Map(),begun=new Set()
 let abs=null,lvl=null,cur=null,over=null
 if(xml)scan(xml,{open(name,raw){
  const n=local(name),v=()=>attr(raw,'val')
  if(abstracts.size+nums.size>LIST_MAX)return false
  if(n==='abstractNum')abstracts.set(attr(raw,'abstractNumId'),abs={levels:[]})
  else if(n==='num')nums.set(attr(raw,'numId'),cur={over:[]})
  else if(n==='abstractNumId'&&cur)cur.abs=v()
  else if(n==='lvlOverride'&&cur)over=Math.min(8,+attr(raw,'ilvl')||0)
  else if(n==='startOverride'&&cur&&over!==null)(cur.over[over]??={}).start=+v()
  else if(n==='lvl'){lvl={fmt:'decimal',text:'',start:1};const at=Math.min(8,+attr(raw,'ilvl')||0);if(cur&&over!==null)(cur.over[over]??={}).level=lvl;else if(abs)abs.levels[at]=lvl}
  else if(n==='numStyleLink'&&abs)abs.link=v()
  else if(n==='styleLink'&&abs)abs.name=v()
  else if(!lvl)return
  else if(n==='start')lvl.start=+v()||0
  else if(n==='numFmt')lvl.fmt=v()||'decimal'
  else if(n==='lvlText')lvl.text=v()||''
  else if(n==='suff')lvl.suff=v()
  else if(n==='pStyle')lvl.style=v()
  else if(n==='isLgl')lvl.legal=isOn(v())
 },close(name){const n=local(name);if(n==='abstractNum')abs=null;else if(n==='num')cur=null;else if(n==='lvl')lvl=null;else if(n==='lvlOverride')over=null}})
 return function label(numId,ilvl,style){
  const one=nums.get(numId)
  let a=one&&abstracts.get(one.abs),key=one?.abs
  if(a?.link&&!a.levels.length)for(const [k,v] of abstracts)if(v.name===a.link){a=v;key=k;break}
  if(!a)return null
  if(ilvl===undefined)ilvl=Math.max(0,a.levels.findIndex(l=>l&&l.style===style))
  ilvl=Math.min(8,Math.max(0,num(ilvl)))
  const level=k=>one.over[k]?.level||a.levels[k]||{fmt:'decimal',text:'%'+(k+1)+'.',start:1}
  const at=level(ilvl),list=counts.get(key)||[]
  counts.set(key,list)
  const mark=numId+':'+ilvl
  if(one.over[ilvl]?.start!==undefined&&!begun.has(mark))list[ilvl]=one.over[ilvl].start-1
  begun.add(mark)
  list[ilvl]=(list[ilvl]??at.start-1)+1
  list.length=ilvl+1
  if(at.fmt==='bullet')return {bullet:true,ilvl}
  const text=at.text.replace(/%([1-9])/g,(_,d)=>{const l=level(d-1);return ordinal(list[d-1]??l.start,at.legal?'decimal':l.fmt)}).trim()
  return {text,ilvl,gap:at.suff==='nothing'?'':' '}
 }
}
const SYMBOLS={wingdings:{a8:'□','6f':'□',71:'□',fe:'☑',fd:'☒',fc:'✓',fb:'✗','6c':'●','6e':'■',e0:'→',d8:'➢'},'wingdings 2':{a3:'□',52:'☑',53:'☒',50:'✓',51:'☒',54:'☒','2a':'□'},symbol:{b7:'•',b4:'×',b1:'±',a3:'≤',b3:'≥',d7:'·'}}
function symbol(font,code){
 const n=parseInt(code,16)||0
 return SYMBOLS[(font||'').toLowerCase()]?.[(n&0xff).toString(16)]??(n>=0xe000&&n<=0xf8ff?'':char(n))
}
const WORD_NS=/xmlns(?::([\w.-]+))?\s*=\s*["'](?:http:\/\/schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main|http:\/\/purl\.oclc\.org\/ooxml\/wordprocessingml\/main)["']/
const WORD_SKIP=new Set(['instrText','delText','delInstrText','rt','sdtPr','sdtEndPr','fldData','sectPr','tblGrid','rPrChange','pPrChange','tblPrChange','tblPrExChange','tcPrChange','trPrChange','sectPrChange','tblGridChange','numberingChange'].map(n=>'w:'+n))
// One pass over a document part. Paragraphs, table cells and text boxes nest in any combination, so each of them that
// holds paragraphs gets a frame. seen collects what the reader should be told about, found the footnotes by id.
function wordBlocks(xml,{styleOf,label,seen,found}){
 xml=String(xml)
 const m=WORD_NS.exec(xml.slice(0,20000)),prefix=m?m[1]??'':'w',names=new Map()
 const plain=n=>{
  let v=names.get(n)
  if(v===undefined){const i=n.indexOf(':'),p=i<0?'':n.slice(0,i);names.set(n,v=p===prefix?'w:'+n.slice(i+1):n)}
  return v
 }
 const frame=()=>({blocks:[],carry:'',para:null,hidden:false,tables:[]})
 const body=frame(),frames=[body],stack=[],choice=[]
 let f=body,skip=-1,made=0
 const add=s=>{if(f.hidden)seen.hidden=true;else if(f.para)f.para.text+=s}
 const table=()=>f.tables.at(-1),row=()=>table()?.row
 function endPara(){
  const p=f.para
  f.para=null
  if(!p)return
  // A deleted paragraph mark joins this paragraph to the next one, exactly as Word does when changes are accepted.
  if(p.gone)f.carry=p.text
  else{
   const s=styleOf(p.style),outline=p.outline??s.outline,numId=p.num??s.num
   const mark=numId&&numId!=='0'?label(numId,p.ilvl??(p.num===undefined?s.ilvl:0),s.numStyle):null
   const level=outline>=0&&outline<9?outline+1:/^(?:title|标题)$/i.test(s.name)?1:0
   if(!/^(?:toc|目录)\s*\d/i.test(s.name))f.blocks.push({t:'p',text:p.text,level:Math.min(6,level),mark})
  }
  f.blocks.push(...p.boxes)
 }
 scan(xml,{open(name,raw){
  const n=plain(name),depth=stack.length,parent=stack[depth-1]
  if(depth>600)stop(DAMAGED)
  stack.push(n)
  if(skip>=0)return
  if((n==='w:p'||n==='w:tc'||n==='w:tr'||n==='w:tbl')&&++made>BLOCKS_MAX)stop(HUGE)
  if(WORD_SKIP.has(n)){skip=depth;return}
  const v=k=>attr(raw,k||'val')
  switch(n){
   case 'w:p':endPara();f.para={text:f.carry,boxes:[]};f.carry='';break
   case 'w:r':f.hidden=false;break
   case 'w:pStyle':if(f.para&&parent==='w:pPr')f.para.style=v();break
   case 'w:outlineLvl':if(f.para)f.para.outline=+v();break
   case 'w:ilvl':if(f.para)f.para.ilvl=+v();break
   case 'w:numId':if(f.para)f.para.num=v()||'0';break
   case 'w:vanish':if(parent==='w:rPr'&&stack[depth-2]==='w:r'&&isOn(v()))f.hidden=true;break
   case 'w:tab':case 'w:ptab':if(parent==='w:r')add('\t');break
   case 'w:br':case 'w:cr':if(parent==='w:r')add('\n');break
   case 'w:noBreakHyphen':add('-');break
   case 'w:sym':add(symbol(v('font'),v('char')));break
   case 'w:footnoteReference':case 'w:endnoteReference':{const id=(n==='w:footnoteReference'?'f':'e')+v('id');if(seen.notes&&!v('customMarkFollows')){let k=seen.notes.length<2000?seen.notes.indexOf(id):0;if(k<0)k=seen.notes.push(id)-1;add('［注'+(k+1)+'］')}break}
   case 'w:del':case 'w:moveFrom':
    seen.changed=true
    if(parent==='w:rPr'){if(stack[depth-2]==='w:pPr'&&f.para)f.para.gone=true}
    else if(parent==='w:trPr'){if(row())row().gone=true}
    else skip=depth
    break
   case 'w:ins':case 'w:moveTo':seen.changed=true;break
   // The same drawing is stored twice, for new and for old versions of Word: read one of them.
   case 'mc:AlternateContent':choice[depth+1]=false;break
   case 'mc:Choice':choice[depth]=true;break
   case 'mc:Fallback':if(choice[depth])skip=depth;break
   case 'pic:pic':case 'v:imagedata':seen.pictures=(seen.pictures||0)+1;break
   case 'w:tbl':f.tables.push({rows:[],row:null});break
   case 'w:tr':if(table())table().row={cells:[],before:0};break
   case 'w:gridBefore':if(row())row().before=Math.min(63,+v()||0);break
   case 'w:tc':if(row()){row().cell={span:1};frames.push(f=frame());break}skip=depth;break
   case 'w:gridSpan':case 'w:vMerge':{const c=frames.at(-2)?.tables.at(-1)?.row?.cell;if(c){if(n==='w:gridSpan')c.span=Math.min(63,Math.max(1,+v()||1));else c.merged=v()!=='restart'}break}
   case 'w:txbxContent':frames.push(f=frame());break
   case 'w:footnote':case 'w:endnote':frames.push(f=frame());f.id=v('id');break
  }
 },close(name){
  const n=plain(name)
  if(stack.pop()!==n)stop(DAMAGED)
  if(skip>=0){if(stack.length===skip)skip=-1;return}
  switch(n){
   case 'w:p':endPara();break
   case 'w:r':f.hidden=false;break
   case 'w:tc':case 'w:txbxContent':case 'w:footnote':case 'w:endnote':{
    if(frames.length<2)break
    endPara()
    if(f.carry)f.blocks.push({t:'p',text:f.carry,level:0,mark:null})
    const {blocks,id}=frames.pop()
    f=frames.at(-1)
    if(n==='w:footnote'||n==='w:endnote')found?.set(id,blocks)
    else if(n==='w:txbxContent')f.para?f.para.boxes.push(...blocks):f.blocks.push(...blocks)
    else if(row()?.cell){row().cells.push({...row().cell,blocks});row().cell=null}
    break
   }
   case 'w:tr':{const t=table();if(t?.row&&!t.row.gone&&t.row.cells.length)t.rows.push(t.row);if(t)t.row=null;break}
   case 'w:tbl':{const t=f.tables.pop();if(t?.rows.length)f.blocks.push({t:'table',rows:t.rows});break}
  }
 },text(raw,literal){
  if(skip<0&&(stack.at(-1)==='w:t'||stack.at(-1)==='m:t'))add(literal?raw:decodeRefs(raw))
 }})
 if(stack.length)stop(DAMAGED)
 if(body.carry)body.blocks.push({t:'p',text:body.carry,level:0,mark:null})
 return body.blocks
}
// Split and trim instead of /\s*\n\s*/: such patterns take minutes on a cell with a million spaces.
const linesOf=s=>s.split('\n').map(l=>l.trim()).filter(Boolean)
const cellSafe=s=>linesOf(String(s)).join('<br>').replace(/\\?\|/g,'\\|').replace(/\t/g,' ')
// Text of a table cell on one line: nested tables become 「a ； b」 lines.
function flatBlocks(blocks,deep=0){
 if(deep>20)return ''
 return blocks.map(b=>b.t==='table'?b.rows.map(r=>r.cells.map(c=>flatBlocks(c.blocks,deep+1)).filter(Boolean).join(' ； ')).filter(Boolean).join('\n')
  :((b.mark?b.mark.bullet?'• ':b.mark.text+b.mark.gap:'')+b.text).trim()).filter(Boolean).join('\n')
}
function gridText(rows){
 const width=rows.reduce((n,r)=>Math.max(n,r.length),0)
 const line=r=>'| '+Array.from({length:width},(_,i)=>cellSafe(r[i]??'').trim()).join(' | ')+' |'
 return [line(rows[0]),'|'+' --- |'.repeat(width),...rows.slice(1).map(line)].join('\n')
}
function blocksText(blocks,deep=0){
 let out='',list=false
 const put=(s,item=false)=>{if(s.trim()){out+=(out?item&&list?'\n':'\n\n':'')+s;list=item}}
 for(const b of blocks){
  if(b.t==='table'){
   const rows=b.rows.map(r=>[...Array(r.before).fill(''),...r.cells.flatMap(c=>[c.merged?'':flatBlocks(c.blocks),...Array(c.span-1).fill('')])]).filter(r=>r.some(Boolean))
   if(!rows.length)continue
   // A frame drawn with a one-cell table is a box around text, not a table.
   if(b.rows.length===1&&b.rows[0].cells.length===1&&deep<10)put(blocksText(b.rows[0].cells[0].blocks,deep+1))
   else put(gridText(rows))
   continue
  }
  const rows=b.text.split('\n').map(l=>l.trimEnd()),m=b.mark
  while(rows.length&&!rows[0])rows.shift()
  while(rows.length&&!rows.at(-1))rows.pop()
  const text=rows.join('\n')
  if(!text)continue
  if(b.level)put('#'.repeat(b.level)+' '+(m&&!m.bullet?m.text+m.gap:'')+linesOf(text).join(' '))
  else if(m?.bullet)put('  '.repeat(m.ilvl)+'- '+text,true)
  else if(m&&(m.ilvl||/^\d+[.、)]?$/.test(m.text)))put('  '.repeat(m.ilvl)+m.text+(m.text?' ':'')+text,true)
  else put((m?m.text+m.gap:'')+text)
 }
 return out
}
function readDocx(zip,main,xml){
 const rels=relations(zip,main),part=(type,fallback)=>{const p=related(zip,rels,type,fallback);return p?zip.xml(p):null}
 const styleOf=readStyles(part('styles','word/styles.xml')),label=readNumbering(part('numbering','word/numbering.xml'))
 const seen={notes:[]}
 let text=blocksText(wordBlocks(xml,{styleOf,label,seen}))
 for(const [type,key] of [['footnotes','f'],['endnotes','e']]){
  if(!seen.notes.some(n=>n[0]===key))continue
  const src=part(type,'word/'+type+'.xml')
  if(!src)continue
  const found=new Map()
  wordBlocks(src,{styleOf,label,seen:{},found})
  seen.notes.forEach((id,k)=>{const t=id[0]===key&&found.has(id.slice(1))?blocksText(found.get(id.slice(1))).trim():'';if(t)text+='\n\n［注'+(k+1)+'］'+t})
 }
 const comments=part('comments','word/comments.xml'),remarks=comments?count(String(comments),/<(?:[\w.-]+:)?comment[\s>]/g):0
 const cut=text.length>DOC_TEXT_MAX
 return {kind:'doc',text:cut?text.slice(0,DOC_TEXT_MAX):text,...said([
  !text&&'文档里没有读到文字',cut&&'文档太长，只读了前面一部分',
  seen.changed&&'文档里有修订记录，这里按接受全部修订之后的内容读',
  remarks&&'有 '+remarks+' 条批注没有读进来',
  seen.pictures&&'里面有 '+seen.pictures+' 张图片，图片上的字没有读',
  seen.hidden&&'有隐藏的文字，没有读进来'])}
}
// ---------- Excel ----------
const DATE_IDS=new Set([14,15,16,17,22,27,28,29,30,31,36,50,51,52,53,54,57,58]),TIME_IDS=new Set([18,19,20,21,32,33,34,35,55,56,45,47])
// What a number format means for the reader: {t:'date',day,time} | {t:'span'} | {t:'percent'} | {t:'pad',n} | {t:'n',money}
function formatKind(id,code){
 if(!code){
  if(id===22)return {t:'date',day:true,time:true}
  if(id===46)return {t:'span'}
  if(DATE_IDS.has(id))return {t:'date',day:true}
  if(TIME_IDS.has(id))return {t:'date',time:true}
  return id===9||id===10?{t:'percent'}:{t:'n'}
 }
 code=code.slice(0,300)
 const bare=code.replace(/"[^"]*"/g,'').replace(/\\./g,'').replace(/[_*]./g,'')
 if(/\[(?:h+|m+|s+)\]/i.test(bare))return {t:'span'}
 const first=bare.replace(/\[[^\]]*\]/g,'').split(';')[0].replace(/AM\/PM|A\/P|上午\/下午/gi,'').replace(/E[+-]/gi,'')
 if(!/general|通用格式/i.test(first)){
  const time=/[hs]/i.test(first),day=/[yde]|a{3}/i.test(first)||/m/i.test(first)&&!time
  if(day||time)return {t:'date',day,time}
  if(first.includes('%'))return {t:'percent'}
  if(/^0{2,}$/.test(first.trim()))return {t:'pad',n:first.trim().length}
 }
 const tag=/\[\$([^\]-]+)(?:-([0-9a-f]+))?\]/i.exec(code),sign=tag?tag[1].trim():/(?:US|HK|NT|A)?\$|€|£|USD|EUR|HKD|GBP|JPY/.exec(code.replace(/["\\]/g,'').replace(/\[[^\]]*\]/g,''))?.[0]||''
 const yen=/^[¥￥]$/.test(sign)&&/411$/i.test(tag?.[2]||'')
 return {t:'n',money:yen?'日元':sign&&!/^(?:[¥￥]|CN[¥Y]|RMB|元|人民币)$/i.test(sign)?sign:''}
}
const two=n=>String(n).padStart(2,'0')
const clock=s=>two(Math.floor(s/3600))+':'+two(Math.floor(s/60)%60)+(s%60?':'+two(s%60):'')
function serialDate(v,{day,time},d1904){
 if(v<0||v>=2958466)return Number(v.toPrecision(15))
 let d=Math.floor(v),s=Math.round((v-d)*86400)
 if(s===86400){d++;s=0}
 if(!day&&!d)return clock(s)
 // Excel believes 1900 was a leap year: day 60 never existed and everything before it is off by one.
 if(!d1904&&d===60)return '1900-02-29'
 const at=new Date(d1904?Date.UTC(1904,0,1+d):Date.UTC(1899,11,30+d+(d<60?1:0)))
 return at.toISOString().slice(0,10)+(time||s?' '+clock(s):'')
}
function cellNumber(raw,kind,d1904){
 const v=Number(raw)
 if(raw.trim()===''||!Number.isFinite(v))return raw
 if(kind.t==='date')return serialDate(v,kind,d1904)
 if(kind.t==='percent')return Number((v*100).toPrecision(12))+'%'
 if(kind.t==='span'&&v>=0&&v<1e6)return clock(Math.round(v*86400))
 if(kind.t==='pad'&&Number.isInteger(v)&&v>=0)return String(v).padStart(kind.n,'0')
 // 15 digits is all Excel shows: hides the 0.30000000000000004 that some programs store.
 return Number(v.toPrecision(15))
}
// 「_x000D_」 is how a workbook writes characters XML cannot hold.
const cellText=s=>s.includes('_x')?s.replace(/_x([0-9A-Fa-f]{4})_/g,(_,h)=>{const n=parseInt(h,16);return n===13?'':n===10?'\n':n===9?'\t':char(n).replace(/[\u0000-\u0008\u000b-\u001f]/g,'')}):s
function readShared(xml){
 const out=[]
 let cur=null,want=false,ruby=0
 if(xml)scan(xml,{open(name){const n=local(name);if(n==='si')cur='';else if(n==='rPh')ruby++;else if(n==='t')want=!ruby&&cur!==null},
  close(name){const n=local(name);if(n==='si'){out.push(cellText(cur??''));cur=null}else if(n==='rPh')ruby--;else if(n==='t')want=false},
  text(s,literal){if(want)cur+=literal?s:decodeRefs(s)}})
 return out
}
function readFormats(xml){
 const codes=new Map(),out=[]
 let inside=false
 if(xml)scan(xml,{open(name,raw){
  const n=local(name)
  if(n==='numFmt'&&attr(raw,'numFmtId')!==undefined){if(!codes.has(+attr(raw,'numFmtId')))codes.set(+attr(raw,'numFmtId'),attr(raw,'formatCode')||'')}
  else if(n==='cellXfs')inside=true
  else if(n==='xf'&&inside&&out.length<LIST_MAX){const id=+(attr(raw,'numFmtId')||0);out.push(formatKind(id,codes.get(id)))}
 },close(name){if(local(name)==='cellXfs')inside=false}})
 return out
}
// 'AB12' → [column, row], both counted from 0; -1 where missing.
function cellAt(ref){
 let c=0,i=0
 for(;i<ref.length;i++){const k=ref.charCodeAt(i)&~32;if(k<65||k>90)break;c=c*26+k-64}
 const r=parseInt(ref.slice(i),10)
 return [c-1,Number.isFinite(r)?r-1:-1]
}
// late: the file leaves all its sums to Excel, and a 0 behind a formula only holds the place.
function readSheet(xml,{shared,formats,d1904,budget,late}){
 const rows=new Map(),merges=[],money=new Map()
 let r=-1,c=-1,cell=null,want=false,buf='',formula=false,cur=null,missing=0,hidden=0,cut=xml.partial,last=0,inData=false
 function endCell(){
  const {t,s}=cell,kind=formats[s]||{t:'n'}
  let v=''
  if(t==='s')v=shared[+buf]??''
  else if(t==='b')v=buf.trim()==='1'||/^true$/i.test(buf.trim())
  else if(t==='str'||t==='inlineStr'||t==='e')v=cellText(buf)
  else if(t==='d')v=/T00:00(?::00(?:\.0+)?)?Z?$/.test(buf)?buf.slice(0,10):buf.replace('T',' ').replace(/(?::00)?(?:\.\d+)?Z?$/,'')
  else if(buf){v=cellNumber(buf,kind,d1904);if(kind.money&&typeof v==='number')money.set(c,kind.money)}
  if(formula&&(!buf&&t!=='str'||late&&t==='n'&&Number(buf)===0))missing++
  if(typeof v==='string')v=v.trim()
  if(v!==''&&c>=0&&c<16384){
   if(!cur)rows.set(r,cur=[])
   cur[c]=v
   budget.cells--
  }
 }
 scan(xml,{open(name,raw){
  const n=local(name)
  if(n==='sheetData')inData=true
  else if(n==='row'&&inData){
   const at=attr(raw,'r')
   r=at!==undefined&&+at>0?+at-1:r+1;c=-1;cur=null
   if(attr(raw,'hidden')!==undefined&&isOn(attr(raw,'hidden')))hidden++
   if(budget.cells<=0||budget.rows-rows.size<=0){cut=true;last=r;return false}
  }else if(n==='c'&&inData){
   const ref=attr(raw,'r')
   c=ref?cellAt(ref)[0]:c+1
   cell={t:attr(raw,'t')||'n',s:+(attr(raw,'s')||0)};buf='';formula=false
  }else if(cell&&(n==='v'||n==='t'))want=n==='v'||cell.t==='inlineStr'
  else if(cell&&n==='f')formula=true
  else if(n==='mergeCell'&&merges.length<50000)merges.push(attr(raw,'ref')||'')
 },close(name){
  const n=local(name)
  if(n==='c'&&cell){endCell();cell=null}
  else if(n==='v'||n==='t')want=false
  else if(n==='sheetData')inData=false
 },text(s,literal){if(want)buf+=literal?s:decodeRefs(s)}},!!xml.partial)
 // A name merged over several rows belongs to each of them. Numbers are left alone (a repeated total would be counted
 // twice), and so are rows with nothing else in them.
 let steps=500000
 for(const ref of merges){
  const [a,b]=ref.split(':')
  if(!b)continue
  const [col,top]=cellAt(a),[,bottom]=cellAt(b),v=rows.get(top)?.[col]
  if(typeof v!=='string'||v.length>60)continue
  for(let k=top+1;k<=bottom&&steps-->0;k++){const line=rows.get(k);if(line&&line[col]===undefined)line[col]=v}
 }
 const order=[...rows.keys()].sort((a,b)=>a-b)
 const flat=squeeze(order.map(k=>rows.get(k)))
 budget.rows-=flat.rows.length
 return {rows:flat.rows,missing,hidden,cut:cut||flat.cut,wide:flat.wide,last,money:[...money].map(([col,sign])=>[flat.cols.indexOf(col),sign]).filter(([i])=>i>=0)}
}
function readXlsx(zip,main,xml,buf=null){
 const rels=relations(zip,main),list=[]
 let d1904=false,late=false
 scan(xml,{open(name,raw){
  const n=local(name)
  if(n==='calcPr')late=!!buf&&attr(raw,'fullCalcOnLoad')!==undefined&&isOn(attr(raw,'fullCalcOnLoad'))
  else if(n==='workbookPr')d1904=attr(raw,'date1904')!==undefined&&isOn(attr(raw,'date1904'))
  else if(n==='sheet'&&list.length<1000)list.push({name:attr(raw,'name')||'表'+(list.length+1),rel:rels.get(/(?:^|\s)[\w.-]+:id\s*=\s*["']([^"']*)/.exec(raw)?.[1]),hidden:/hidden/i.test(attr(raw,'state')||'')})
 }})
 const part=(type,fallback)=>{const p=related(zip,rels,type,fallback);return p?zip.xml(p):null}
 const shared=readShared(part('sharedStrings','xl/sharedStrings.xml')),formats=readFormats(part('styles','xl/styles.xml'))
 const budget={rows:ROWS_MAX,cells:CELLS_MAX},sheets=[],notes=[]
 let missing=0,hidden=0
 for(const s of list.slice(0,200)){
  if(!s.rel||s.rel.type!=='worksheet'||!zip.has(s.rel.part))continue
  if(budget.rows<=0||budget.cells<=0){notes.push('内容太多，「'+s.name+'」和后面的表没有读');break}
  const got=readSheet(zip.xml(s.rel.part,{max:SHEET_MAX,prefix:true}),{shared,formats,d1904,budget,late})
  sheets.push({name:s.name,rows:got.rows,...(s.hidden?{hidden:true}:{})})
  missing+=got.missing;hidden+=got.hidden
  if(got.cut)notes.push('「'+s.name+'」太长，只读了前 '+got.rows.length+' 行，合计和统计会不全')
  if(got.wide)notes.push('「'+s.name+'」的列太多，只读了前 '+COLS_MAX+' 列')
  if(got.money.length)notes.push('「'+s.name+'」里'+got.money.slice(0,6).map(([i,sign])=>'「'+(String(got.rows[0]?.[i]??'').slice(0,20)||'第 '+(i+1)+' 列')+'」').join('')+'的金额单位是 '+[...new Set(got.money.map(m=>m[1]))].join('、')+'，不是人民币')
 }
 if(!sheets.length&&list.length)stop(DAMAGED)
 // Written by a program that never worked its formulas out: that is done here, by the part that also changes workbooks.
 // It builds on this file, so it is fetched only now.
 if(missing&&buf)try{const b=createRequire(import.meta.url)('./sheets.mjs').settled(buf);if(b){const z=openZip(b);return readXlsx(z,main,z.xml(main))}}catch{}
 const secret=sheets.filter(s=>s.hidden).map(s=>'「'+s.name+'」')
 return {kind:'table',text:sheetsText(sheets),sheets,...said([
  !sheets.some(s=>s.rows.length)&&'表格是空的',...notes,
  secret.length&&secret.slice(0,10).join('')+'在原表里是隐藏的，也读进来了',
  hidden&&'有 '+hidden+' 行在原表里是隐藏或筛掉的，也读进来了',
  missing&&'有 '+missing+' 个公式没有存下结果，读出来是空的'+(late?'或者 0':'')+'。用 Excel 或 WPS 打开保存一次就有了'])}
}
// ---------- tables as text ----------
const shown=v=>v===true?'是':v===false?'否':v===null||v===undefined?'':typeof v==='object'?v instanceof Date?isoDay(v):JSON.stringify(v):String(v)
const isoDay=d=>Number.isNaN(+d)?'':d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())
const colsOf=v=>(Array.isArray(v)?v:[]).map(c=>c&&typeof c==='object'?{key:c.key,name:shown(c.name??c.key),type:c.type}:{name:shown(c)})
const rowsOf=(v,cols)=>(Array.isArray(v)?v:[]).map(r=>Array.isArray(r)?r:r&&typeof r==='object'?cols.map(c=>r[c.key??c.name]??r[c.name]):[r])
export function tableText(sheet,{maxRows=60,maxChars=12000,title=true}={}){
 const cols=colsOf(sheet?.columns),all=rowsOf(sheet?.rows,cols)
 const head=cols.length?cols.map(c=>c.name):all[0]||[],rows=cols.length?all:all.slice(1)
 const width=rows.slice(0,maxRows).reduce((n,r)=>Math.max(n,r.length),head.length)
 const line=r=>'| '+Array.from({length:width},(_,i)=>{const t=cellSafe(shown(r[i]).trim());return t.length>300?t.slice(0,300)+'…':t}).join(' | ')+' |'
 let out=title&&sheet?.name?'## '+shown(sheet.name).replace(/\s+/g,' ')+(sheet.hidden?'（隐藏的表）':'')+'\n':''
 if(!width)return out+'（空表）'
 const top=line(head)+'\n|'+' --- |'.repeat(width),room=Math.max(200,maxChars)-60
 out+=top.length+out.length>room?top.slice(0,Math.max(0,room-out.length))+'…':top
 let k=0
 for(;k<rows.length&&k<maxRows;k++){
  const t=line(rows[k])
  if(out.length+t.length+1>room)break
  out+='\n'+t
 }
 if(k<rows.length)out+='\n（一共 '+rows.length+' 行，这里只列了'+(k?'前 '+k+' 行':'表头')+'，还有 '+(rows.length-k)+' 行没有列出）'
 return out
}
function sheetsText(sheets){
 const out=[]
 let left=TEXT_MAX
 sheets.forEach((s,i)=>{
  if(left<500){if(i&&left>-1e9)out.push('（后面还有 '+(sheets.length-i)+' 张表没有列出）');left=-1e9;return}
  const t=tableText(s,{maxRows:20000,maxChars:left})
  out.push(t);left-=t.length
 })
 return out.join('\n\n')
}
// ---------- PDF ----------
// Values: number, true/false/null, '/Name', {s:bytes as latin1}, {r:object number}, {k:keyword}, Array, Map.
const isGap=c=>c===32||c===10||c===13||c===9||c===12||c===0
const isEdge=c=>isGap(c)||c===40||c===41||c===60||c===62||c===91||c===93||c===123||c===125||c===47||c===37
const REF=/[ \t\r\n]{1,8}\d{1,6}[ \t\r\n]{1,8}R(?![A-Za-z0-9])/y
const END={k:''}
function pdfLexer(s,pos=0,refs=true){
 const n=s.length
 function string(){
  let depth=1,out='',from=++pos
  for(;pos<n;pos++){
   const c=s.charCodeAt(pos)
   if(c===92){
    out+=s.slice(from,pos);pos++
    const e=s[pos],o=/^[0-7]{1,3}/.exec(s.slice(pos,pos+3))
    if(o){out+=String.fromCharCode(parseInt(o[0],8)&255);pos+=o[0].length-1}
    else if(e==='\r'){if(s[pos+1]==='\n')pos++}
    else if(e!=='\n')out+={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'}[e]??e??''
    from=pos+1
   }else if(c===40)depth++
   else if(c===41&&!--depth){out+=s.slice(from,pos);pos++;return {s:out}}
  }
  return {s:out+s.slice(from,n)}
 }
 function hex(){
  const e=s.indexOf('>',pos),h=s.slice(pos+1,e<0?n:e).replace(/[^0-9a-fA-F]/g,'')
  pos=e<0?n:e+1
  return {s:Buffer.from(h.length&1?h+'0':h,'hex').toString('latin1')}
 }
 function next(depth=0){
  if(depth>60)stop(DAMAGED)
  for(;pos<n;pos++){const c=s.charCodeAt(pos);if(c===37){while(pos<n&&s.charCodeAt(pos)!==10&&s.charCodeAt(pos)!==13)pos++}else if(!isGap(c))break}
  if(pos>=n)return END
  const c=s.charCodeAt(pos)
  if(c===40)return string()
  if(c===60&&s.charCodeAt(pos+1)!==60)return hex()
  if(c===60){
   pos+=2
   const d=new Map()
   for(;;){
    const k=next(depth+1)
    if(k===END||k?.k==='>>')return d
    if(typeof k!=='string')continue
    const v=next(depth+1)
    if(v===END||v?.k==='>>')return d
    d.set(k.slice(1),v)
   }
  }
  if(c===62){pos+=s.charCodeAt(pos+1)===62?2:1;return {k:'>>'}}
  if(c===91){pos++;const a=[];for(;;){const v=next(depth+1);if(v===END||v?.k===']')return a;if(v?.k===undefined||v===null)a.push(v)}}
  if(c===93){pos++;return {k:']'}}
  if(c===123||c===125||c===41){pos++;return {k:s[pos-1]}}
  const from=pos++
  while(pos<n&&!isEdge(s.charCodeAt(pos)))pos++
  const t=s.slice(from,pos)
  if(c===47)return t.includes('#')?t.replace(/#([0-9a-fA-F]{2})/g,(_,h)=>String.fromCharCode(parseInt(h,16))):t
  if(c>=48&&c<=57||c===43||c===45||c===46){
   const v=parseFloat(t)
   if(refs&&/^\d+$/.test(t)){REF.lastIndex=pos;if(REF.test(s)){pos=REF.lastIndex;return {r:v}}}
   return num(v)
  }
  return t==='true'?true:t==='false'?false:t==='null'?null:{k:t}
 }
 return {next,get pos(){return pos},set pos(v){pos=v}}
}
// These three collect plain numbers, so they stop far earlier than the compressed formats do.
const SLOW_MAX=16*MB
const A85=s=>{
 const out=[]
 let v=0,k=0
 for(const ch of s.replace(/^\s*<~/,'')){
  const c=ch.charCodeAt(0)
  if(c===126)break
  if(out.length>SLOW_MAX)stop(HUGE)
  if(c===122&&!k){out.push(0,0,0,0);continue}
  if(c<33||c>117)continue
  v=v*85+c-33
  if(++k===5){out.push(v>>>24&255,v>>>16&255,v>>>8&255,v&255);v=k=0}
 }
 if(k>1){for(let i=k;i<5;i++)v=v*85+84;for(let i=0;i<k-1;i++)out.push(Math.floor(v/2**(24-8*i))&255)}
 return Buffer.from(out)
}
function lzw(b,early,max){
 const out=[]
 let table=[],bits=9,acc=0,have=0,prev=null
 const reset=()=>{table=Array.from({length:258},(_,i)=>i<256?[i]:[]);bits=9;prev=null}
 reset()
 for(const byte of b){
  acc=(acc<<8|byte)&0xffffff;have+=8
  if(have<bits)continue
  const code=acc>>>have-bits&(1<<bits)-1
  have-=bits
  if(code===257)break
  if(code===256){reset();continue}
  const word=code<table.length?table[code]:prev?[...prev,prev[0]]:null
  if(!word)break
  for(const x of word)out.push(x)
  if(out.length>max)stop(HUGE)
  if(prev&&table.length<4096)table.push([...prev,word[0]])
  prev=word
  if(table.length+early>=1<<bits&&bits<12)bits++
 }
 return Buffer.from(out)
}
function runLength(b,max){
 const out=[]
 for(let i=0;i<b.length&&b[i]!==128;){const n=b[i++];if(n<128){out.push(...b.subarray(i,i+n+1));i+=n+1}else{for(let k=257-n;k>0;k--)out.push(b[i]);i++}if(out.length>max)stop(HUGE)}
 return Buffer.from(out)
}
function unpredict(b,p){
 const step=Math.max(1,Math.ceil(num(p.get('Colors')??1)*num(p.get('BitsPerComponent')??8)/8)),w=Math.ceil(num(p.get('Columns')??1)*num(p.get('Colors')??1)*num(p.get('BitsPerComponent')??8)/8)
 if(!(num(p.get('Predictor'))>=10)||w<1||w>1e6)return b
 const rows=Math.floor((b.length+w)/(w+1)),out=Buffer.alloc(rows*w)
 for(let r=0;r<rows;r++)for(let i=0;i<w;i++){
  const at=r*w+i,x=b[r*(w+1)+1+i]||0,a=i>=step?out[at-step]:0,u=r?out[at-w]:0,c=r&&i>=step?out[at-w-step]:0
  let add=0
  switch(b[r*(w+1)]){
   case 1:add=a;break
   case 2:add=u;break
   case 3:add=a+u>>1;break
   case 4:{const q=a+u-c,pa=Math.abs(q-a),pb=Math.abs(q-u),pc=Math.abs(q-c);add=pa<=pb&&pa<=pc?a:pb<=pc?u:c}
  }
  out[at]=x+add&255
 }
 return out
}
// Objects are found by walking the file, not through its index: indexes are often damaged, objects rarely are, and the
// later copy of an object wins, which is what an edited PDF means.
function pdfFile(buf){
 const s=buf.toString('latin1'),objects=new Map(),trailers=[],budget={left:TOTAL_MAX,codes:3000000}
 const get=v=>{for(let k=0;k<20&&v&&typeof v==='object'&&v.r!==undefined;k++)v=objects.get(v.r)?.v;return v??null}
 const dict=v=>{const d=get(v);return d instanceof Map?d:new Map()}
 function data(ref,wanted='text'){
  let o=ref
  for(let k=0;k<20&&o&&o.r!==undefined;k++)o=objects.get(o.r)
  if(!o?.at)return null
  let b=buf.subarray(o.at[0],o.at[1])
  const names=[get(o.v.get('Filter'))].flat().map(get).filter(Boolean),parms=[get(o.v.get('DecodeParms')??o.v.get('DP'))].flat()
  for(const [i,f] of names.slice(0,8).entries()){
   const max=Math.max(1,Math.min(PART_MAX,budget.left))
   if(f==='/FlateDecode'||f==='/Fl'){
    const opt={maxOutputLength:max,finishFlush:constants.Z_SYNC_FLUSH}
    // Second try without the wrapper: a wrong checksum at the end does not make the text wrong.
    try{b=inflateSync(b,opt)}catch(e){if(e.code==='ERR_BUFFER_TOO_LARGE')stop(BOMB);try{b=inflateRawSync(b.subarray(2),opt)}catch(x){if(x.code==='ERR_BUFFER_TOO_LARGE')stop(BOMB);return null}}
   }else if(f==='/ASCII85Decode'||f==='/A85')b=A85(b.toString('latin1'))
   else if(f==='/ASCIIHexDecode'||f==='/AHx')b=Buffer.from(b.toString('latin1').split('>')[0].replace(/[^0-9a-fA-F]/g,''),'hex')
   else if(f==='/LZWDecode'||f==='/LZW')b=lzw(b,num(dict(parms[i]).get('EarlyChange')??1),Math.min(max,SLOW_MAX))
   else if(f==='/RunLengthDecode'||f==='/RL')b=runLength(b,Math.min(max,SLOW_MAX))
   else return null                        // a picture format
   const p=dict(parms[i])
   if(p.has('Predictor'))b=unpredict(b,p)
   budget.left-=b.length
   if(budget.left<0)stop(BOMB)
  }
  return wanted==='text'?b.toString('latin1'):b
 }
 const re=/(\d{1,9})[ \t\r\n]{1,8}\d{1,6}[ \t\r\n]{1,8}obj|\btrailer\b/g
 for(let m;(m=re.exec(s))&&objects.size<400000;){
  const lex=pdfLexer(s,re.lastIndex)
  let v
  // Continue after the place that could not be read, not after the start of the object, or a hostile file is read many times.
  try{v=lex.next()}catch{re.lastIndex=Math.max(re.lastIndex,lex.pos);continue}
  if(m[1]===undefined){if(v instanceof Map)trailers.push(v);re.lastIndex=Math.max(re.lastIndex,lex.pos);continue}
  const o={v}
  let p=lex.pos
  if(v instanceof Map){
   while(p<s.length&&isGap(s.charCodeAt(p)))p++
   if(s.startsWith('stream',p)){
    p+=6
    if(s[p]==='\r')p++
    if(s[p]==='\n')p++
    const len=v.get('Length')
    let e=typeof len==='number'&&len>=0&&/^\s*endstream/.test(s.slice(p+len,p+len+20))?p+len:s.indexOf('endstream',p)
    if(e<0)e=s.length
    o.at=[p,e];p=e
   }
  }
  objects.set(+m[1],o)
  re.lastIndex=Math.max(re.lastIndex,p)
  if(o.at&&v.get('Type')==='/XRef')trailers.push(v)
  if(o.at&&v.get('Type')==='/ObjStm'&&!trailers.some(t=>t.has('Encrypt'))){
   const text=data(o)
   if(!text)continue
   const head=pdfLexer(text),first=num(v.get('First')),list=[]
   for(let k=Math.min(num(v.get('N')),200000);k>0;k--){const id=head.next(),off=head.next();if(typeof id!=='number'||typeof off!=='number')break;list.push([id,off])}
   for(const [id,off] of list)try{objects.set(id,{v:pdfLexer(text,first+off).next()})}catch{}
  }
 }
 return {get,dict,data,objects,trailers,budget}
}
const GLYPHS=new Map(('space:20 exclam:21 quotedbl:22 numbersign:23 dollar:24 percent:25 ampersand:26 quotesingle:27 parenleft:28 parenright:29 asterisk:2a plus:2b comma:2c hyphen:2d minus:2212 period:2e slash:2f zero:30 one:31 two:32 three:33 four:34 five:35 six:36 seven:37 eight:38 nine:39 colon:3a semicolon:3b less:3c equal:3d greater:3e question:3f at:40 bracketleft:5b backslash:5c bracketright:5d asciicircum:5e underscore:5f grave:60 braceleft:7b bar:7c braceright:7d asciitilde:7e yen:a5 sterling:a3 Euro:20ac cent:a2 section:a7 degree:b0 plusminus:b1 multiply:d7 divide:f7 periodcentered:b7 bullet:2022 endash:2013 emdash:2014 quoteleft:2018 quoteright:2019 quotedblleft:201c quotedblright:201d ellipsis:2026 copyright:a9 registered:ae trademark:2122 fi:fb01 fl:fb02 ff:fb00 ffi:fb03 ffl:fb04 nbspace:a0 mu:b5 onehalf:bd germandbls:df eacute:e9 egrave:e8 adieresis:e4 odieresis:f6 udieresis:fc ccedilla:e7 ntilde:f1').split(' ').map(v=>{const [k,h]=v.split(':');return [k,String.fromCharCode(parseInt(h,16))]}))
const glyph=name=>GLYPHS.get(name)??(/^[A-Za-z]$/.test(name)?name:/^uni[0-9A-F]{4}/.test(name)?char(parseInt(name.slice(3,7),16)):/^u[0-9A-F]{4,6}$/.test(name)?char(parseInt(name.slice(1),16)):name.includes('.')&&!name.startsWith('.')?glyph(name.split('.')[0]):undefined)
const HELVETICA=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584]
const byteCode=s=>{let n=0;for(let i=0;i<s.length;i++)n=n*256+s.charCodeAt(i);return n}
const utf16=s=>new TextDecoder('utf-16be').decode(Buffer.from(s,'latin1'))
// budget.codes counts loop steps over all fonts of a file: ranges may overlap and repeat without end.
function readCMap(text,budget){
 const map=new Map(),sizes=new Set(),lex=pdfLexer(text,0,false)
 let last=null
 for(let t;(t=lex.next())!==END;last=t){
  if(t?.k==='begincodespacerange'){for(let a;(a=lex.next())?.s!==undefined;){sizes.add(a.s.length);lex.next()}}
  else if(t?.k==='beginbfchar'){for(let a;(a=lex.next())?.s!==undefined&&budget.codes-->0;){const b=lex.next();if(b?.s!==undefined)map.set(byteCode(a.s),utf16(b.s))}}
  else if(t?.k==='beginbfrange'){for(let a;(a=lex.next())?.s!==undefined;){
   const lo=byteCode(a.s),hi=Math.min(byteCode(lex.next()?.s||''),lo+65535),to=lex.next()
   for(let k=lo;k<=hi&&budget.codes-->0;k++){
    if(Array.isArray(to)){if(to[k-lo]?.s!==undefined)map.set(k,utf16(to[k-lo].s))}
    else if(to?.s){const low=(to.s.charCodeAt(to.s.length-1)+(to.s.length>1?to.s.charCodeAt(to.s.length-2)*256:0)+k-lo)&0xffff;map.set(k,utf16(to.s.slice(0,-2)+String.fromCharCode(low>>8,low&255)))}
   }
  }}
 }
 return {map,sizes}
}
// How the printing world names its Chinese, Japanese and Korean encodings.
const CJK=[[/^\/Uni/,'utf-16be'],[/^\/GB/,'gb18030'],[/^\/(?:B5|ETen|HK)/,'big5'],[/RKSJ/,'shift_jis'],[/^\/KSC/,'euc-kr'],[/^\/EUC/,'euc-jp']]
// Adobe's fixed numbering of simplified Chinese glyphs, which some PDFs use without saying what the numbers mean. It
// follows GB2312 row by row: [first number, first position in the 94 × 94 grid, how many]. Rare characters are not covered.
const GBK=new TextDecoder('gb18030')
const GB1=[[96,0,94],[190,110,50],[240,162,10],[250,174,12],[262,188,177],[439,376,86],[525,470,24],[549,502,24],[602,564,33],[635,612,33],[668,658,26],[700,694,37],[738,755,76],[940,1410,3755],[4695,5170,3008]]
function gb1(cid){
 if(cid>0&&cid<96)return char(31+cid)
 if(cid>=814&&cid<908)return char(cid-781)
 const run=GB1.find(([from,,n])=>cid>=from&&cid<from+n),at=run&&run[1]+cid-run[0]
 return run?GBK.decode(Uint8Array.of(161+Math.floor(at/94),161+at%94)):''
}
// → {decode(bytes) → [{u:text ('' unknown), w:width in 1/1000 em, gap:is a one-byte space}]}
function pdfFont(pdf,font){
 const {dict,get,data}=pdf,sub=get(font.get('Subtype')),cmap=font.has('ToUnicode')?data(font.get('ToUnicode')):null
 const uni=cmap?readCMap(cmap,pdf.budget):{map:new Map(),sizes:new Set()},enc=get(font.get('Encoding'))
 if(sub==='/Type0'){
  const child=dict((get(font.get('DescendantFonts'))||[])[0]),widths=new Map(),dw=num(get(child.get('DW'))??1000)
  const w=get(child.get('W'))
  if(Array.isArray(w))for(let i=0;i<w.length&&pdf.budget.codes>0;){
   const a=get(w[i]),b=get(w[i+1])
   if(Array.isArray(b)){b.forEach((v,k)=>widths.set(a+k,num(get(v))));pdf.budget.codes-=b.length;i+=2}
   else{for(let k=a;k<=Math.min(b,a+65535)&&pdf.budget.codes-->0;k++)widths.set(k,num(get(w[i+2])));i+=3}
  }
  const native=typeof enc==='string'?CJK.find(([re])=>re.test(enc))?.[1]:null,decoder=native&&new TextDecoder(native)
  const one=uni.sizes.size===1&&uni.sizes.has(1),byNumber=get(dict(child.get('CIDSystemInfo')).get('Ordering'))?.s==='GB1'&&typeof enc==='string'?gb1:()=>''
  return {decode(s){
   const out=[]
   for(let i=0;i<s.length;){
    const first=s.charCodeAt(i),n=one||decoder&&native!=='utf-16be'&&first<128?1:2
    const raw=s.slice(i,i+n),code=byteCode(raw)
    i+=n
    out.push({u:uni.map.get(code)??(decoder?decoder.decode(Buffer.from(raw,'latin1')).replaceAll('\ufffd',''):byNumber(code)),w:decoder?n===1?500:dw:widths.get(code)??dw,gap:n===1&&code===32})
   }
   return out
  }}
 }
 const names=new Map(),base=enc instanceof Map?get(enc.get('BaseEncoding')):enc
 if(enc instanceof Map){let k=0;for(const v of get(enc.get('Differences'))||[]){const x=get(v);if(typeof x==='number')k=x;else if(typeof x==='string')names.set(k++,x.slice(1))}}
 const table=new TextDecoder(base==='/MacRomanEncoding'?'macintosh':'windows-1252')
 const first=num(get(font.get('FirstChar'))),widths=(get(font.get('Widths'))||[]).map(v=>num(get(v)))
 const scale=sub==='/Type3'?Math.abs(num(get((get(font.get('FontMatrix'))||[])[0]))||0.001)*1000:1,mono=/courier/i.test(String(get(font.get('BaseFont'))))
 const cache=new Map()
 return {decode:s=>Array.from(s,ch=>{
  const code=ch.charCodeAt(0)
  let g=cache.get(code)
  if(!g){
   const u=uni.map.get(code)??(names.has(code)?glyph(names.get(code))??'':sub==='/Type3'?'':table.decode(Uint8Array.of(code)))
   const w=widths[code-first]
   cache.set(code,g={u,w:w>0?w*scale:widths.length?500*scale:mono?600:HELVETICA[code-32]??556,gap:code===32})
  }
  return g
 })}
}
const mul=(a,b)=>[a[0]*b[0]+a[1]*b[2],a[0]*b[1]+a[1]*b[3],a[2]*b[0]+a[3]*b[2],a[2]*b[1]+a[3]*b[3],a[4]*b[0]+a[5]*b[2]+b[4],a[4]*b[1]+a[5]*b[3]+b[5]]
const matrix=v=>Array.isArray(v)&&v.length>=6?v.slice(0,6).map(num):[1,0,0,1,0,0]
// Runs the drawing instructions of a page, keeping only where each piece of text lands.
function pdfPieces(pdf,page,limits){
 const {get,dict,data}=pdf,pieces=[],stat={images:0,area:0,unknown:0,glyphs:0}
 const fontOf=(res,name)=>{
  const d=dict(dict(res.get('Font')).get(name.slice(1)))
  if(!limits.fonts.has(d)){let f=null;try{f=pdfFont(pdf,d)}catch{}limits.fonts.set(d,f)}
  return limits.fonts.get(d)
 }
 function draw(code,res,ctm,depth){
  if(!code||depth>8||limits.runs--<0)return
  const lex=pdfLexer(code,0,false),saved=[]
  let args=[],g={ctm,font:null,size:0,tc:0,tw:0,tz:1,tl:0,ts:0},tm=[1,0,0,1,0,0],line=tm
  const move=(x,y)=>{line=mul([1,0,0,1,num(x),num(y)],line);tm=line}
  function show(list){
   if(!g.font)return
   let piece=null
   const end=()=>{if(piece?.t)pieces.push(piece);piece=null}
   for(const v of list){
    if(typeof v==='number'){
     const shift=-v/1000*g.size*g.tz
     if(Math.abs(v)>200)end()
     tm=mul([1,0,0,1,shift,0],tm)
     continue
    }
    if(v?.s===undefined)continue
    for(const c of g.font.decode(v.s)){
     const at=mul(tm,g.ctm)
     piece??={t:'',x:at[4],y:at[5],a:at[0]*Math.sign(g.size||1),b:at[1]*Math.sign(g.size||1),h:Math.abs(g.size)*Math.hypot(at[2],at[3])||1,w:0}
     stat.glyphs++
     if(!c.u)stat.unknown++
     piece.t+=c.u||'\ufffd'
     tm=mul([1,0,0,1,(c.w/1000*g.size+g.tc+(c.gap?g.tw:0))*g.tz,0],tm)
     const to=mul(tm,g.ctm)
     piece.w=Math.hypot(to[4]-piece.x,to[5]-piece.y)
    }
   }
   end()
  }
  for(let t;(t=lex.next())!==END;){
   if(t===null||t?.k===undefined){if(args.length<200000)args.push(t);continue}
   if(limits.ops--<0||(limits.ops&2047)===0&&Date.now()>limits.until){limits.late=true;return}
   const a=args
   args=[]
   switch(t.k){
    case 'q':if(saved.length<500)saved.push({...g});break
    case 'Q':if(saved.length)g=saved.pop();break
    case 'cm':g.ctm=mul(matrix(a),g.ctm);break
    case 'BT':tm=line=[1,0,0,1,0,0];break
    case 'Tf':if(typeof a.at(-2)==='string')g.font=fontOf(res,a.at(-2));g.size=num(a.at(-1));break
    case 'Tc':g.tc=num(a[0]);break
    case 'Tw':g.tw=num(a[0]);break
    case 'Tz':g.tz=num(a[0])/100||1;break
    case 'TL':g.tl=num(a[0]);break
    case 'Td':move(a[0],a[1]);break
    case 'TD':g.tl=-num(a[1]);move(a[0],a[1]);break
    case 'Tm':tm=line=matrix(a);break
    case 'T*':move(0,-g.tl);break
    case 'Tj':show(a);break
    case 'TJ':show(Array.isArray(a[0])?a[0]:[]);break
    case "'":move(0,-g.tl);show(a);break
    case '"':g.tw=num(a[0]);g.tc=num(a[1]);move(0,-g.tl);show(a.slice(2));break
    case 'BI':{const e=/[\s]EI(?=[\s]|$)/g;e.lastIndex=lex.pos;stat.images++;if(!e.exec(code))return;lex.pos=e.lastIndex;break}
    case 'Do':{
     if(typeof a[0]!=='string')break
     const ref=dict(res.get('XObject')).get(a[0].slice(1)),x=dict(ref)
     if(get(x.get('Subtype'))==='/Image'){stat.images++;stat.area+=Math.abs(g.ctm[0]*g.ctm[3]-g.ctm[1]*g.ctm[2])}
     else if(get(x.get('Subtype'))==='/Form')draw(data(ref),x.has('Resources')?dict(x.get('Resources')):res,mul(matrix(get(x.get('Matrix'))),g.ctm),depth+1)
    }
   }
  }
 }
 const parts=[get(page.contents)].flat().filter(Boolean),raw=page.contents
 const code=(Array.isArray(parts[0]&&get(raw))?get(raw):[raw]).slice(0,5000).map(r=>data(r)||'').join('\n')
 draw(code,page.res,[1,0,0,1,0,0],0)
 // Filled-in form fields and typed notes keep their text in small pictures of their own.
 for(const ref of (get(page.annots)||[]).slice(0,2000)){
  const n=dict(dict(ref).get('AP')).get('N'),x=dict(n),rect=get(dict(ref).get('Rect')),box=get(x.get('BBox'))
  if(Array.isArray(rect)&&Array.isArray(box))draw(data(n),dict(x.get('Resources')),[1,0,0,1,num(get(rect[0]))-num(get(box[0])),num(get(rect[1]))-num(get(box[1]))],1)
 }
 return {pieces,stat}
}
// Pieces land on the page in any order: put them back into lines by position.
const WIDE=/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/
function pdfLines(pieces){
 const turned=new Map()
 for(const p of pieces){
  const len=Math.hypot(p.a,p.b)||1,cos=p.a/len,sin=p.b/len,key=Math.round(Math.atan2(sin,cos)*36/Math.PI)
  p.u=num(p.x*cos+p.y*sin);p.v=num(-p.x*sin+p.y*cos)
  turned.has(key)?turned.get(key).push(p):turned.set(key,[p])
 }
 const out=[]
 for(const list of [...turned.values()].sort((a,b)=>b.length-a.length)){
  list.sort((a,b)=>b.v-a.v)
  const lines=[]
  for(const p of list){
   const l=lines.at(-1)
   if(l&&l.v-p.v<=0.45*Math.max(l.h,p.h)){l.list.push(p);l.h=Math.max(l.h,p.h)}else lines.push({v:p.v,h:p.h,list:[p]})
  }
  let before=null
  for(const l of lines){
   l.list.sort((a,b)=>a.u-b.u)
   const bits=[]
   let end=null,prev=null
   for(const p of l.list){
    // Fake bold prints the same word twice, a hair apart.
    if(prev&&prev.t===p.t&&Math.abs(prev.u-p.u)<0.2*p.h)continue
    const last=prev?.t.at(-1)||''
    if(end!==null&&!/\s/.test(last)&&!/\s/.test(p.t[0])){
     const gap=(p.u-end)/p.h
     if(gap>1.5)bits.push('  ')
     else if(gap>(WIDE.test(last)&&WIDE.test(p.t[0])?0.5:0.2))bits.push(' ')
    }
    bits.push(p.t);end=Math.max(end??-Infinity,p.u+p.w);prev=p
   }
   const text=bits.join('').trimEnd()
   if(!text.trim())continue
   if(before&&before.v-l.v>2.2*Math.max(l.h,before.h))out.push('')
   out.push(text);before=l
  }
  out.push('')
 }
 return out.join('\n').trim()
}
// Some fonts call 「用」 by the code of the radical that looks the same; searching would never find it.
// Browsers on a Mac store 页 长 门 车 as the look-alike signs of the radical table; a search for 门 has to find them.
const RADICALS=new Map([...'⺟母⺠民⻁虎⻄西⻅见⻆角⻉贝⻋车⻓长⻔门⻘青⻙韦⻚页⻛风⻜飞⻝食⻢马⻣骨⻤鬼⻥鱼⻦鸟⻧卤⻨麦⻩黄⻪黾⻬齐⻮齿⻰龙⻳龟'].reduce((l,c,i,a)=>i%2?l:[...l,[c,a[i+1]]],[]))
const tidyPDF=s=>s.replace(/[\u2e80-\u2ef3]/g,c=>RADICALS.get(c)||c).replace(/[\u2f00-\u2fdf\uf900-\ufaff\ufb00-\ufb06]/g,c=>c.normalize('NFKC')).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u200b\ufeff]/g,'').replaceAll('\u00a0',' ')
function pdfPages(pdf){
 const {get,dict,objects,trailers}=pdf,pages=[],seen=new Set()
 const root=trailers.map(t=>dict(t.get('Root'))).findLast(d=>d.has('Pages'))||[...objects.values()].map(o=>o.v).findLast(v=>v instanceof Map&&v.get('Type')==='/Catalog')
 const page=(d,res,box)=>pages.push({box:get(d.get('MediaBox'))||box,contents:d.get('Contents'),annots:d.get('Annots'),res:d.has('Resources')?dict(d.get('Resources')):res})
 const todo=root?[[root.get('Pages'),new Map(),null]]:[]
 while(todo.length&&pages.length<=PDF_PAGES){
  const [ref,res,box]=todo.pop(),d=dict(ref)
  if(seen.has(d))continue
  seen.add(d)
  const own=d.has('Resources')?dict(d.get('Resources')):res,kids=get(d.get('Kids')),size=get(d.get('MediaBox'))||box
  if(Array.isArray(kids)&&get(d.get('Type'))!=='/Page')for(let k=kids.length-1;k>=0;k--)todo.push([kids[k],own,size])
  else if(d.size)page(d,res,box)
 }
 if(!pages.length)for(const o of objects.values())if(o.v instanceof Map&&o.v.get('Type')==='/Page'&&pages.length<=PDF_PAGES)page(o.v,new Map())
 return pages
}
function readPDF(buf){
 const pdf=pdfFile(buf)
 if(pdf.trailers.some(t=>pdf.get(t.get('Encrypt'))))return {kind:'pdf',text:'',scans:[0],note:'这份 PDF 加了保护，里面的字读不出来。能打开的话，打印或另存成一份新的 PDF 就能读。'}
 const all=pdfPages(pdf)
 if(!all.length)stop(DAMAGED)
 const limits={ops:4000000,runs:20000,until:Date.now()+PDF_MS,fonts:new Map(),late:false},texts=[],pictures=[]
 let unknown=0,glyphs=0,images=0,done=0
 for(const [i,page] of all.slice(0,PDF_PAGES).entries()){
  const {pieces,stat}=pdfPieces(pdf,page,limits),text=tidyPDF(pdfLines(pieces))
  unknown+=stat.unknown;glyphs+=stat.glyphs;images+=stat.images
  // A scanning app prints a line of its own on the picture of the page: that is not what the page says.
  const words=text.replace(/[\s\ufffd]/g,'').length,b=Array.isArray(page.box)?page.box.map(x=>Number(pdf.get(x))||0):[],full=Math.abs((b[2]-b[0])*(b[3]-b[1]))||501000
  if(stat.images&&(!words||words<60&&stat.area>full*.6))pictures.push(i+1)
  texts.push(text);done=i+1
  if(limits.late)break
 }
 // scans: pages whose words are only in a picture, for a reader that can look at them (brain/eyes.mjs). 0 stands for all.
 const readable=texts.join('').replace(/[\s\ufffd]/g,'').length
 if(!readable||unknown>glyphs*0.6){
  return {kind:'pdf',text:'',scans:all.slice(0,PDF_PAGES).map((_,i)=>i+1),texts:all.slice(0,PDF_PAGES).map(()=>''),note:(all.length>PDF_PAGES?'页数太多，只读了前 '+PDF_PAGES+' 页。':'')+(glyphs?'这份 PDF 里的字用了特殊字体，认不出来。有原来的 Word 或 Excel 就发原件。':images?'这份 PDF 看起来是扫描件或照片，里面的字读不出来。可以用手机的文字识别转一下，或者把关键内容打字发来。':'这份 PDF 里没有读到文字，可能是扫描件。')}
 }
 const text=texts.length>1?texts.map((t,i)=>'【第 '+(i+1)+' 页】\n'+(t||'（这一页没有文字）')).join('\n\n'):texts[0]
 return {kind:'pdf',text:text.slice(0,DOC_TEXT_MAX),...(pictures.length?{scans:pictures,texts}:{}),...said([
  done<all.length&&'页数太多，只读了前 '+done+' 页',
  text.length>DOC_TEXT_MAX&&'内容太长，只读了前面一部分',
  pictures.length&&'第 '+pictures.slice(0,20).join('、')+(pictures.length>20?' 等 '+pictures.length:'')+' 页是图片，上面的字读不出来',
  unknown&&'有 '+unknown+' 个字认不出来，用 \ufffd 代替'])}
}
// ---------- markdown ----------
// Block = {t:'heading',level,runs} | {t:'p',runs} | {t:'list',ordered,start,delim,items:[{runs,blocks,checked?}]}
//       | {t:'table',align:[''|'left'|'center'|'right'],head:[runs],rows:[[runs]]} | {t:'quote',blocks} | {t:'code',lang,text} | {t:'hr'}
// runs = [{text,b?,i?,s?,code?,href?}]; a line break inside a run is '\n'.
const DEEP=8
export const wide=s=>{let n=0;for(const c of s)n+=c.codePointAt(0)>0x2e7f?2:1;return n}
const depthOf=s=>{let n=0;for(const c of s)n+=c==='\t'?4-n%4:1;return n}
function marker(line){
 const m=/^([ \t]*)([-*+•]|(\d{1,9})([.)、）．]))([ \t]*)(.*)$/.exec(line)
 if(!m||!m[5]&&m[6]&&!'、）'.includes(m[4]||'?'))return null
 const at=depthOf(m[1])
 return {at,in:at+m[2].length+Math.min(4,Math.max(1,m[5].length)),ordered:m[3]!==undefined,n:+m[3],delim:m[4]==='、'?'、':m[4]===')'||m[4]==='）'?')':'.',rest:m[6]}
}
const isRule=l=>/^ {0,3}(?:-[ \t]*){3,}$|^ {0,3}(?:\*[ \t]*){3,}$|^ {0,3}(?:_[ \t]*){3,}$/.test(l.slice(0,300))&&l.length<=300
const headingOf=l=>/^ {0,3}(#{1,6})[ \t]+(.*)$|^ {0,3}(#{2,6})([^#\s].*)$/.exec(l)
const fenceOf=l=>/^[ \t]*(`{3,}|~{3,})[ \t]*([^`]*)$/.exec(l)
function splitRow(line){
 const out=[]
 let cell='',s=line.trim()
 if(s.startsWith('|'))s=s.slice(1)
 for(let i=0;i<s.length;i++){
  if(s[i]==='\\'&&s[i+1]==='|'){cell+='|';i++}
  else if(s[i]==='|'){out.push(cell.trim());cell=''}
  else cell+=s[i]
 }
 if(cell.trim()||!out.length)out.push(cell.trim())
 return out
}
const isAlign=l=>l!==undefined&&l.includes('-')&&l.includes('|')&&/^[ \t|:-]+$/.test(l)&&splitRow(l).every(c=>/^:?-+:?$/.test(c))
export function parseMarkdown(md){
 const text=String(md??'').replace(/\r\n?/g,'\n').replaceAll('\u0000','')
 return blocksOf(text.split('\n'),0)
}
function blocksOf(lines,depth){
 const out=[]
 for(let i=0;i<lines.length;){
  const l=lines[i]
  if(!l.trim()){i++;continue}
  const fence=fenceOf(l)
  if(fence){
   const body=[]
   for(i++;i<lines.length;i++){const t=lines[i].trim();if(t.startsWith(fence[1])&&!t.replaceAll(fence[1][0],''))break;body.push(lines[i])}
   i++
   out.push({t:'code',lang:fence[2].trim().slice(0,40),text:body.join('\n')});continue
  }
  if(isRule(l)){out.push({t:'hr'});i++;continue}
  const h=headingOf(l)
  if(h){const s=(h[2]??h[4]).trim().replace(/(?:^|[ \t])#{1,20}$/,'').trim();if(s)out.push({t:'heading',level:(h[1]||h[3]).length,runs:inline(s)});i++;continue}
  if(l.includes('|')&&isAlign(lines[i+1])){
   const head=splitRow(l),rows=[]
   const align=splitRow(lines[i+1]).map(c=>c.startsWith(':')?c.endsWith(':')&&c.length>1?'center':'left':c.endsWith(':')?'right':'')
   for(i+=2;i<lines.length&&lines[i].includes('|')&&lines[i].trim();i++)rows.push(splitRow(lines[i]))
   // More cells than headings: widen the table, never drop what was written.
   const width=rows.reduce((n,r)=>Math.max(n,r.length),head.length),full=r=>Array.from({length:width},(_,k)=>inline(r[k]??''))
   out.push({t:'table',align:Array.from({length:width},(_,k)=>align[k]||''),head:full(head),rows:rows.map(full)});continue
  }
  if(/^[ \t]*>/.test(l)&&depth<DEEP){
   const body=[]
   for(;i<lines.length&&/^[ \t]*>/.test(lines[i]);i++)body.push(lines[i].replace(/^[ \t]*> ?/,''))
   out.push({t:'quote',blocks:blocksOf(body,depth+1)});continue
  }
  if(marker(l)&&depth<DEEP){
   const [list,next]=listOf(lines,i,depth)
   out.push(list);i=next;continue
  }
  const body=[l.trim()]
  for(i++;i<lines.length&&lines[i].trim()&&!startsBlock(lines,i,depth);i++)body.push(lines[i].trim())
  out.push({t:'p',runs:inline(body.join('\n').replace(/\\$/gm,''))})
 }
 return out
}
const startsBlock=(lines,i,depth)=>{const l=lines[i];return !!fenceOf(l)||isRule(l)||!!headingOf(l)||depth<DEEP&&(/^[ \t]*>/.test(l)||!!marker(l))||l.includes('|')&&isAlign(lines[i+1])}
function listOf(lines,i,depth){
 const top=marker(lines[i]),list={t:'list',ordered:top.ordered,start:top.ordered?top.n:1,delim:top.delim,items:[]}
 while(i<lines.length){
  const m=marker(lines[i])
  if(!m||isRule(lines[i])||m.ordered!==top.ordered||m.at>top.at+1||m.at<top.at-1&&list.items.length||m.ordered&&m.delim!==top.delim)break
  const body=[m.rest]
  let gap=false
  for(i++;i<lines.length;i++){
   const l=lines[i]
   if(!l.trim()){gap=true;body.push('');continue}
   const at=depthOf(/^[ \t]*/.exec(l)[0])
   if(at<=m.at+1&&(gap||startsBlock(lines,i,0)))break
   gap=false
   // Remove the item's own indentation so that what is inside reads like a small document.
   let k=0,n=0
   while(n<m.in&&(l[k]===' '||l[k]==='\t'))n+=l[k++]==='\t'?4:1
   body.push(l.slice(k))
  }
  while(body.length>1&&!body.at(-1).trim())body.pop()
  const check=/^\[([ xX✓√])\][ \t]+/.exec(body[0])
  if(check)body[0]=body[0].slice(check[0].length)
  const inner=blocksOf(body,depth+1),first=inner[0]?.t==='p'?inner.shift().runs:[]
  list.items.push({runs:first,blocks:inner,...(check?{checked:check[1]!==' '}:{})})
 }
 return [list,i]
}
const WORDY=/[\p{L}\p{N}]/u
const URL_AT=/https?:\/\/[^\s<>"'`|\u3000-\u303f\uff00-\uffef“”‘’]{1,2000}/y
const safeLink=u=>{try{const v=new URL(u);return ['http:','https:','mailto:','tel:'].includes(v.protocol)&&v.href.length<2000?v.href:''}catch{return ''}}
function inline(src,style={},depth=0,out=[]){
 let buf=''
 const none=new Set()          // marks that have no partner further on: looked for once, so a hostile line stays cheap
 const put=(text,more={})=>{
  if(!text)return
  const run={text,...style,...more},last=out.at(-1)
  if(last&&['b','i','s','code','href','pic'].every(k=>last[k]===run[k]))last.text+=text;else out.push(run)
 }
 const flush=()=>{put(buf);buf=''}
 const find=(mark,from)=>{if(none.has(mark))return -1;const e=src.indexOf(mark,from);if(e<0)none.add(mark);return e}
 const within=(from,to,more)=>{flush();if(depth<6)inline(src.slice(from,to),{...style,...more},depth+1,out);else put(src.slice(from,to),more)}
 for(let i=0;i<src.length;){
  const c=src[i],prev=src[i-1]||'',next=src[i+1]||''
  if(c==='\\'&&/[!-\/:-@[-`{-~]/.test(next)){buf+=next;i+=2;continue}
  if(c==='`'){
   let n=1
   while(src[i+n]==='`')n++
   const e=find('`'.repeat(n),i+n)
   if(e>0){flush();put(src.slice(i+n,e).trim()||' ',{code:true});i=e+n}else{buf+=src.slice(i,i+n);i+=n}
   continue
  }
  if(c==='*'){
   let n=1
   while(src[i+n]==='*')n++
   // 80*60*40 is a size, not emphasis.
   if(n>3||/\s/.test(src[i+n]||' ')||/[0-9A-Za-z]/.test(prev)&&/[0-9A-Za-z]/.test(src[i+n])){buf+=src.slice(i,i+n);i+=n;continue}
   let e=find('*'.repeat(n),i+n)
   if(n===1)while(e>0&&(src[e+1]==='*'||/\s/.test(src[e-1]))){let k=e;while(src[k]==='*')k++;e=src.indexOf('*',k)}
   if(e>i+n){within(i+n,e,n===3?{b:true,i:true}:n===2?{b:true}:{i:true});i=e+n}else{buf+=src.slice(i,i+n);i+=n}
   continue
  }
  if(c==='_'){
   let n=1
   while(src[i+n]==='_')n++
   // 签字：____ is a line to write on, file_name_1 is a name.
   const e=n<3&&!WORDY.test(prev)&&WORDY.test(src[i+n]||'')?find('_'.repeat(n),i+n):-1
   if(e>0&&WORDY.test(src[e-1])&&src[e+n]!=='_'&&!WORDY.test(src[e+n]||'')){within(i+n,e,n===2?{b:true}:{i:true});i=e+n}else{buf+=src.slice(i,i+n);i+=n}
   continue
  }
  if(c==='~'&&next==='~'){
   const e=/\s/.test(src[i+2]||' ')?-1:find('~~',i+2)
   if(e>i+2){within(i+2,e,{s:true});i=e+2}else{buf+='~~';i+=2}
   continue
  }
  if(c==='['||c==='!'&&next==='['){
   const from=c==='!'?i+2:i+1,mid=find('](',from),nested=src.indexOf('[',from)
   if(mid>=0&&!(nested>=0&&nested<mid)){
    let e=mid+2,open=1
    for(;e<src.length&&e<mid+2100;e++){if(src[e]==='(')open++;else if(src[e]===')'&&!--open)break;else if(src[e]==='\n'){open=9;break}}
    if(!open){
     const label=src.slice(from,mid),href=style.href?'':safeLink(src.slice(mid+2,e).trim().split(/\s/)[0])
     if(c==='!'){flush();const to=src.slice(mid+2,e).trim().replace(/\s+"[^"]*"$/,'');put(label?'〔图片：'+label+'〕':'〔图片〕',!to||/^[a-z]+:\/\//i.test(to)?{}:{pic:to,alt:label})}
     else if(label.trim())within(from,mid,href?{href}:{})
     else buf+=src.slice(mid+2,e)
     i=e+1;continue
    }
   }
   buf+=src.slice(i,from);i=from;continue
  }
  if(c==='<'){
   const m=/^<br\s{0,3}\/?>/i.exec(src.slice(i,i+9))
   if(m){buf+='\n';i+=m[0].length;continue}
  }
  if(c==='h'&&!/[A-Za-z0-9]/.test(prev)&&!style.href){
   URL_AT.lastIndex=i
   const m=URL_AT.exec(src)
   if(m){
    const u=m[0].replace(/[.,;:!?)\]*_~]{1,20}$/,''),href=safeLink(u)
    if(href){flush();put(u,{href});i+=u.length;continue}
   }
  }
  buf+=c;i++
 }
 flush()
 return out
}
const plainRuns=runs=>runs.map(r=>r.text).join('')
// ---------- writing: shared ----------
const DOC_MAX=2000000
// pictures: what the references in the text stand for, reference → {bytes,mime,ext,w,h}. One that is missing stays the words 〔图片：…〕.
function docParts({title,markdown,firm,pictures}={}){
 const md=String(markdown??'')
 if(md.length>DOC_MAX)stop('内容太长，一份文档放不下。分成几份再导出')
 const blocks=parseMarkdown(md)
 let name=String(title??'').replace(/\s+/g,' ').trim().slice(0,200)
 const first=blocks[0]?.t==='heading'&&blocks[0].level===1?plainRuns(blocks[0].runs).replace(/\s+/g,' ').trim():''
 // The model often repeats the title as the first heading: print it once.
 if(first&&(!name||name===first)){name=first;blocks.shift()}
 return {name:name||'文档',blocks,pictureOf:r=>r.pic&&pictures?.get(r.pic)||null,firm:String(firm??'').replace(/\s+/g,' ').trim().slice(0,100)}
}
// A paragraph of nothing but pictures: they stand side by side, each with its own words below.
const gallery=(b,pictureOf)=>b.t==='p'&&b.runs.some(r=>r.pic)&&b.runs.every(r=>r.pic?pictureOf(r):!r.text.trim())?b.runs.filter(r=>r.pic):null
const rowsOfPictures=l=>{const n=l.length===4?2:3,out=[];for(let i=0;i<l.length;i+=n)out.push(l.slice(i,i+n));return out}
// In one row all are equally high: each is as wide as its shape asks for.
const shapeOf=p=>Math.min(3,Math.max(.4,p.w/p.h))
const xmlSafe=v=>String(v).toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
const esc=v=>xmlSafe(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS='http://schemas.openxmlformats.org/'
function writeZip(files){
 const body=[],toc=[]
 let at=0
 for(const [name,text] of files){
  const data=Buffer.isBuffer(text)?text:Buffer.from(text,'utf8'),small=deflateRawSync(data),n=Buffer.from(name)
  const head=Buffer.alloc(30),dir=Buffer.alloc(46)
  head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(8,8);head.writeUInt16LE(33,12)
  head.writeUInt32LE(crc32(data),14);head.writeUInt32LE(small.length,18);head.writeUInt32LE(data.length,22);head.writeUInt16LE(n.length,26)
  dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);head.copy(dir,6,4,30);dir.writeUInt32LE(at,42)
  body.push(head,n,small);toc.push(dir,n);at+=30+n.length+small.length
 }
 const list=Buffer.concat(toc),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(list.length,12);end.writeUInt32LE(at,16)
 return Buffer.concat([...body,list,end])
}
const relsXml=list=>XML+'<Relationships xmlns="'+NS+'package/2006/relationships">'+list.map(([id,type,target,external])=>'<Relationship Id="'+id+'" Type="'+(type.includes(':')?type:NS+'officeDocument/2006/relationships/'+type)+'" Target="'+esc(target)+'"'+(external?' TargetMode="External"':'')+'/>').join('')+'</Relationships>'
const typesXml=(list,pictures=[])=>XML+'<Types xmlns="'+NS+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+[...new Map(pictures.map(p=>[p.ext,p.mime]))].map(([ext,mime])=>'<Default Extension="'+ext+'" ContentType="'+mime+'"/>').join('')+list.map(([part,type])=>'<Override PartName="/'+part+'" ContentType="application/vnd.openxmlformats-'+type+'+xml"/>').join('')+'</Types>'
const rootRels=main=>relsXml([['rId1','officeDocument',main],['rId2',NS+'package/2006/relationships/metadata/core-properties','docProps/core.xml'],['rId3','extended-properties','docProps/app.xml']])
const coreXml=(title,by)=>{const now=new Date().toISOString().slice(0,19)+'Z';return XML+'<cp:coreProperties xmlns:cp="'+NS+'package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>'+esc(title)+'</dc:title><dc:creator>'+esc(by)+'</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">'+now+'</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">'+now+'</dcterms:modified></cp:coreProperties>'}
const appXml=XML+'<Properties xmlns="'+NS+'officeDocument/2006/extended-properties"><Application>Microsoft Office</Application></Properties>'
const DOC_TYPES=[['docProps/core.xml','package.core-properties'],['docProps/app.xml','officedocument.extended-properties']]
const FONT='微软雅黑'
export const Pack={writeZip,relsXml,typesXml,rootRels,coreXml,appXml,DOC_TYPES,esc,XML,NS,FONT}
// Columns of figures read better flush right; a dash or an empty cell does not change that.
const FIGURE=/^[-+(]?\s*[¥￥$€£]?\s*[-+]?\d[\d,]*(?:\.\d+)?\s*(?:%|元|万|万元)?\)?$/
export const isFigures=cells=>{const v=cells.map(s=>s.slice(0,60).trim()).filter(s=>s&&!/^[-—–/]+$/.test(s));return v.length>0&&v.every(s=>FIGURE.test(s))}
// ---------- Word out ----------
const PAGE_W=9298              // A4 width minus the margins, in 1/20 pt
// Written on every table as well as in the style: several previewers ignore borders that come from a style.
const BORDERS='<w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(n=>'<w:'+n+' w:val="single" w:sz="4" w:space="0" w:color="BFC7D1"/>').join('')+'</w:tblBorders>'
export function writeDocx(input={}){
 const {name,blocks,firm,pictureOf}=docParts(input)
 const links=new Map(),nums=[],media=new Map();let drawn=0
 // Every picture is stored once, however often it is shown. w and h are the room it may take, in 1/20 pt; it is never stretched.
 const drawing=(r,w,h=9600)=>{
  const p=pictureOf(r),k=Math.min(w/(p.w*15),h/(p.h*15),1),cx=Math.round(p.w*15*k*635),cy=Math.round(p.h*15*k*635),n=++drawn
  if(!media.has(p))media.set(p,{id:'rId'+(5000+media.size),part:'media/image'+(media.size+1)+'.'+p.ext})
  return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+n+'" name="图片 '+n+'" descr="'+esc(r.alt||'')+'"/><a:graphic xmlns:a="'+NS+'drawingml/2006/main"><a:graphicData uri="'+NS+'drawingml/2006/picture"><pic:pic xmlns:pic="'+NS+'drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="'+n+'" name="图片 '+n+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="'+media.get(p).id+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
 }
 const tag=(n,v)=>'<w:'+n+' w:val="'+v+'"/>'
 const props=r=>(r.href?tag('rStyle','Hyperlink'):r.code?tag('rStyle','CodeChar'):'')+(r.b?'<w:b/><w:bCs/>':'')+(r.i?'<w:i/><w:iCs/>':'')+(r.s?'<w:strike/>':'')
 const words=text=>esc(text).split(/(\n|\t)/).map(t=>t==='\n'?'<w:br/>':t==='\t'?'<w:tab/>':t?'<w:t xml:space="preserve">'+t+'</w:t>':'').join('')
 let room=PAGE_W
 const run=r=>{if(pictureOf(r))return drawing(r,room);const p=props(r),x='<w:r>'+(p?'<w:rPr>'+p+'</w:rPr>':'')+words(r.text)+'</w:r>';return r.href?'<w:hyperlink r:id="'+link(r.href)+'" w:history="1">'+x+'</w:hyperlink>':x}
 const link=href=>{if(!links.has(href))links.set(href,'rId'+(100+links.size));return links.get(href)}
 const para=(runs,pPr='')=>'<w:p>'+(pPr?'<w:pPr>'+pPr+'</w:pPr>':'')+runs.map(run).join('')+'</w:p>'
 // One picture stands alone; several share the width in a table without lines, so that Word keeps them side by side.
 function figures(l,left){
  const cap=(r,w)=>'<w:p><w:pPr><w:keepNext/>'+tag('pStyle','Picture')+'</w:pPr>'+drawing(r,w,l.length>1?6200:9600)+'</w:p>'+(r.alt?para([{text:r.alt}],tag('pStyle','Caption')):'')
  if(l.length===1)return cap(l[0],PAGE_W-left)
  return rowsOfPictures(l).map(row=>{
  const sum=row.reduce((n,r)=>n+shapeOf(pictureOf(r)),0),cols=row.map(r=>Math.floor((PAGE_W-left-(row.length===1?PAGE_W/2:0)-216*row.length)*shapeOf(pictureOf(r))/sum)+216)
  return '<w:tbl><w:tblPr><w:tblW w:w="'+cols.reduce((a,v)=>a+v,0)+'" w:type="dxa"/><w:jc w:val="center"/>'+(left?'<w:tblInd w:w="'+left+'" w:type="dxa"/>':'')+'<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>'+cols.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'
   +'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+row.map((r,k)=>'<w:tc><w:tcPr><w:tcW w:w="'+cols[k]+'" w:type="dxa"/></w:tcPr>'+cap(r,cols[k]-216)+'</w:tc>').join('')+'</w:tr></w:tbl><w:p><w:pPr>'+tag('pStyle','TableText')+'</w:pPr></w:p>'}).join('')
 }
 const inset=left=>left?'<w:ind w:left="'+left+'"/>':''
 function table(b,left){
  const n=b.head.length,total=PAGE_W-left
  if(n>63)return b.rows.map(r=>para([{text:r.map((c,k)=>(plainRuns(b.head[k])||'第 '+(k+1)+' 列')+'：'+plainRuns(c)).join('；')}])).join('')
  const lines=k=>[b.head[k],...b.rows.slice(0,200).map(r=>r[k])].map(plainRuns)
  const want=Array.from({length:n},(_,k)=>Math.min(44,Math.max(5,...lines(k).map(s=>Math.max(...s.split('\n').map(wide))))))
  const sum=want.reduce((a,v)=>a+v,0),cols=want.map(v=>Math.floor(total*(0.25/n+0.75*v/sum)))
  cols[0]+=total-cols.reduce((a,v)=>a+v,0)
  const side=b.align.map((a,k)=>a||(isFigures(b.rows.map(r=>plainRuns(r[k])))?'right':''))
  const cell=(runs,k,head)=>{room=cols[k]-216;const v='<w:tc><w:tcPr><w:tcW w:w="'+cols[k]+'" w:type="dxa"/>'+(head?'<w:shd w:val="clear" w:color="auto" w:fill="EEF2F6"/>':'')+'<w:vAlign w:val="center"/></w:tcPr>'+para(head?runs.map(r=>({...r,b:true})):runs,tag('pStyle','TableText')+(side[k]&&side[k]!=='left'?tag('jc',side[k]):''))+'</w:tc>';room=PAGE_W;return v}
  const row=(cells,head)=>'<w:tr><w:trPr><w:cantSplit/>'+(head?'<w:tblHeader/>':'')+'</w:trPr>'+cells.map((c,k)=>cell(c,k,head)).join('')+'</w:tr>'
  return '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="'+total+'" w:type="dxa"/>'+(left?'<w:tblInd w:w="'+left+'" w:type="dxa"/>':'')+BORDERS+'<w:tblLayout w:type="fixed"/><w:tblLook w:val="0420" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>'+cols.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+row(b.head,true)+b.rows.map(r=>row(r)).join('')+'</w:tbl>'
   // Two tables in a row would grow together, and a document may not end with one.
   +'<w:p><w:pPr>'+tag('pStyle','TableText')+'</w:pPr></w:p>'
 }
 function body(list,left=0,level=0,quoted=false){
  let out=''
  for(const b of list){
   if(b.t==='heading')out+=para(b.runs,tag('pStyle','Heading'+b.level))
   else if(gallery(b,pictureOf))out+=figures(gallery(b,pictureOf),left)
   else if(b.t==='p')out+=para(b.runs,(quoted?tag('pStyle','Quote'):'')+inset(left))
   else if(b.t==='quote')out+=body(b.blocks,left+(quoted?300:0),level,true)
   else if(b.t==='code')out+=para([{text:b.text||' '}],tag('pStyle','Code')+inset(left))
   else if(b.t==='hr')out+='<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFC7D1"/></w:pBdr></w:pPr></w:p>'
   else if(b.t==='table')out+=table(b,left)
   else if(b.t==='list'){
    const at=Math.min(8,level)
    let id=1
    // Every numbered list counts for itself, so each gets its own number definition.
    if(b.ordered){nums.push({kind:{'.':2,'、':3,')':4}[b.delim]||2,at,start:Math.min(30000,Math.max(0,b.start))});id=nums.length+1}
    for(const item of b.items){
     const runs=item.checked===undefined?item.runs:[{text:item.checked?'☑ ':'☐ '},...item.runs]
     out+=para(runs,tag('pStyle','ListParagraph')+'<w:numPr><w:ilvl w:val="'+at+'"/><w:numId w:val="'+id+'"/></w:numPr>')
     if(item.blocks.length)out+=body(item.blocks,Math.min(3780,420*(at+1)),level+1,quoted)
    }
   }
  }
  return out
 }
 const main=para([{text:name}],tag('pStyle','Title'))+body(blocks)
 const level=(k,fmt,text,font='')=>'<w:lvl w:ilvl="'+k+'"><w:start w:val="1"/><w:numFmt w:val="'+fmt+'"/><w:lvlText w:val="'+text+'"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="'+420*(k+1)+'" w:hanging="420"/></w:pPr>'+font+'</w:lvl>'
 const nine=make=>Array.from({length:9},(_,k)=>make(k)).join('')
 const plan=(id,make)=>'<w:abstractNum w:abstractNumId="'+id+'"><w:multiLevelType w:val="hybridMultilevel"/>'+nine(make)+'</w:abstractNum>'
 const counted=(id,end)=>plan(id,k=>k%3===0?level(k,'decimal','%'+(k+1)+end):k%3===1?level(k,'decimal','(%'+(k+1)+')'):level(k,'decimalEnclosedCircle','%'+(k+1)))
 const wns='xmlns:w="'+NS+'wordprocessingml/2006/main"'
 const numbering=XML+'<w:numbering '+wns+'>'+plan(1,k=>level(k,'bullet',['•','–','▪'][k%3],'<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial" w:hint="default"/></w:rPr>'))+counted(2,'.')+counted(3,'、')+counted(4,')')
  +'<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>'+nums.map((n,i)=>'<w:num w:numId="'+(i+2)+'"><w:abstractNumId w:val="'+n.kind+'"/><w:lvlOverride w:ilvl="'+n.at+'"><w:startOverride w:val="'+n.start+'"/></w:lvlOverride></w:num>').join('')+'</w:numbering>'
 const field=code=>'<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> '+code+' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
 const said=t=>'<w:r><w:t xml:space="preserve">'+esc(t)+'</w:t></w:r>'
 const footer=XML+'<w:ftr '+wns+'><w:p><w:pPr>'+tag('pStyle','Footer')+'</w:pPr>'+said(firm)+'<w:r><w:tab/></w:r>'+said('第 ')+field('PAGE')+said(' 页，共 ')+field('NUMPAGES')+said(' 页')+'</w:p></w:ftr>'
 const document=XML+'<w:document '+wns+' xmlns:r="'+NS+'officeDocument/2006/relationships" xmlns:wp="'+NS+'drawingml/2006/wordprocessingDrawing"><w:body>'+main+'<w:sectPr><w:footerReference w:type="default" r:id="rId5"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1304" w:bottom="1304" w:left="1304" w:header="851" w:footer="737" w:gutter="0"/><w:cols w:space="425"/></w:sectPr></w:body></w:document>'
 return writeZip([
  ['[Content_Types].xml',typesXml([['word/document.xml','officedocument.wordprocessingml.document.main'],...['styles','settings','fontTable','numbering'].map(n=>['word/'+n+'.xml','officedocument.wordprocessingml.'+n]),['word/footer1.xml','officedocument.wordprocessingml.footer'],...DOC_TYPES],[...media.keys()])],
  ['_rels/.rels',rootRels('word/document.xml')],
  ['word/document.xml',document],
  ['word/_rels/document.xml.rels',relsXml([['rId1','styles','styles.xml'],['rId2','settings','settings.xml'],['rId3','fontTable','fontTable.xml'],['rId4','numbering','numbering.xml'],['rId5','footer','footer1.xml'],...[...links].map(([href,id])=>[id,'hyperlink',href,true]),...[...media.values()].map(m=>[m.id,'image',m.part])])],
  ...[...media].map(([p,m])=>['word/'+m.part,p.bytes]),
  ['word/styles.xml',wordStyles(wns)],['word/numbering.xml',numbering],['word/footer1.xml',footer],
  ['word/settings.xml',XML+'<w:settings '+wns+'><w:zoom w:percent="100"/><w:defaultTabStop w:val="420"/><w:characterSpacingControl w:val="compressPunctuation"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="en-US" w:eastAsia="zh-CN"/></w:settings>'],
  // altName is the format's own way to say which font to use where 微软雅黑 is not installed (Macs).
  ['word/fontTable.xml',XML+'<w:fonts '+wns+'><w:font w:name="'+FONT+'"><w:altName w:val="PingFang SC"/><w:panose1 w:val="020B0503020204020204"/><w:charset w:val="86"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font><w:font w:name="Arial"><w:altName w:val="Helvetica"/><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font><w:font w:name="Consolas"><w:altName w:val="Menlo"/><w:charset w:val="00"/><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font></w:fonts>'],
  ['docProps/core.xml',coreXml(name,firm)],['docProps/app.xml',appXml]
 ])
}
function wordStyles(wns){
 const fonts='<w:rFonts w:ascii="'+FONT+'" w:hAnsi="'+FONT+'" w:eastAsia="'+FONT+'" w:cs="Arial"/>',size=n=>'<w:sz w:val="'+n+'"/><w:szCs w:val="'+n+'"/>',color=c=>'<w:color w:val="'+c+'"/>'
 const space=(before,after,line)=>'<w:spacing w:before="'+before+'" w:after="'+after+'"'+(line?' w:line="'+line+'" w:lineRule="auto"':'')+'/>'
 const style=(id,name,{type='paragraph',based=type==='paragraph'?'Normal':'',next='',quick=true,p='',r='',t='',first=false}={})=>'<w:style w:type="'+type+'"'+(first?' w:default="1"':'')+' w:styleId="'+id+'"><w:name w:val="'+name+'"/>'+(based&&based!==id?'<w:basedOn w:val="'+based+'"/>':'')+(next?'<w:next w:val="'+next+'"/>':'')+(quick?'<w:qFormat/>':'')+(p?'<w:pPr>'+p+'</w:pPr>':'')+(r?'<w:rPr>'+r+'</w:rPr>':'')+t+'</w:style>'
 return XML+'<w:styles '+wns+'><w:docDefaults><w:rPrDefault><w:rPr>'+fonts+size(21)+'<w:lang w:val="en-US" w:eastAsia="zh-CN" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>'+space(0,120,336)+'</w:pPr></w:pPrDefault></w:docDefaults>'
  +style('Normal','Normal',{first:true})
  +style('Title','Title',{next:'Normal',p:'<w:keepNext/>'+space(120,320)+'<w:jc w:val="center"/>',r:'<w:b/><w:bCs/>'+size(36)})
  +[32,28,25,23,22,21].map((n,i)=>style('Heading'+(i+1),'heading '+(i+1),{next:'Normal',p:'<w:keepNext/><w:keepLines/>'+space(i?220:300,100)+'<w:outlineLvl w:val="'+i+'"/>',r:'<w:b/><w:bCs/>'+size(n)})).join('')
  +style('ListParagraph','List Paragraph',{p:space(0,60)})
  +style('Quote','Quote',{p:'<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="BFC7D1"/></w:pBdr><w:ind w:left="240"/>',r:color('5A6572')})
  +style('Picture','Picture',{quick:false,p:space(120,60,240)+'<w:jc w:val="center"/>'})
  +style('Caption','caption',{p:space(0,200,280)+'<w:jc w:val="center"/>',r:color('6B7480')+size(18)})
  +style('Code','Code',{p:'<w:shd w:val="clear" w:color="auto" w:fill="F4F6F8"/>'+space(60,120,280),r:'<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="'+FONT+'" w:cs="Consolas"/>'+size(19)})
  +style('TableText','Table Text',{p:space(40,40,280),r:size(20)})
  +style('Footer','footer',{quick:false,p:'<w:tabs><w:tab w:val="right" w:pos="'+PAGE_W+'"/></w:tabs>'+space(0,0,240),r:color('7A8591')+size(17)})
  +style('DefaultParagraphFont','Default Paragraph Font',{type:'character',quick:false,first:true})
  +style('Hyperlink','Hyperlink',{type:'character',quick:false,r:color('1F5FA8')+'<w:u w:val="single"/>'})
  +style('CodeChar','Code Char',{type:'character',quick:false,r:'<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="'+FONT+'" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F4F6F8"/>'})
  +style('TableNormal','Normal Table',{type:'table',quick:false,first:true,t:'<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>'})
  +style('TableGrid','Table Grid',{type:'table',based:'TableNormal',quick:false,t:'<w:tblPr>'+BORDERS+'</w:tblPr>'})
  +'</w:styles>'
}
// ---------- Excel out ----------
const colName=i=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s}
// Order matters: these are the positions in cellXfs below.
const XF={plain:0,head:1,any:2,money:3,date:4,stamp:5,text:6,long:7,percent:8,guard:9,guardLong:10}
function sheetTitle(name,used){
 const base=(xmlSafe(name??'').slice(0,200).replace(/[:\\/?*[\]\n\t]/g,' ').replace(/\s+/g,' ').trim().replace(/^'+|'+$/g,'').trim()||'表格')
 for(let k=1;;k++){
  const tail=k>1?' '+k:'',v=base.slice(0,31-tail.length).toWellFormed().replaceAll('\ufffd','').trim()+tail
  if(!used.has(v.toLowerCase())&&v.toLowerCase()!=='history'){used.add(v.toLowerCase());return v}
 }
}
const LONG_DIGITS=/\d{16}/
function amount(v){
 if(v.length>60)return null
 const s=v.trim(),m=/^([-+]?)\s*[¥￥]?\s*([-+]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*元?$/.exec(s)
 if(!m||m[1]&&m[2]||LONG_DIGITS.test(m[3].replaceAll(',','')))return null
 return Number((m[1]||m[2])+m[3].replaceAll(',','')+(m[4]||''))
}
function dateSerial(v){
 if(v.length>60)return null
 const m=/^(\d{4})(?:-|\/|\.|年)(\d{1,2})(?:-|\/|\.|月)(\d{1,2})日?(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?)?$/.exec(v.trim())
 if(!m)return null
 const at=Date.UTC(+m[1],m[2]-1,+m[3]),d=new Date(at),sec=(+m[4]||0)*3600+(+m[5]||0)*60+(+m[6]||0)
 // Before March 1900 Excel and the calendar disagree: keep those as text.
 if(d.getUTCMonth()!==m[2]-1||d.getUTCDate()!==+m[3]||+m[1]<1901||sec>=86400)return null
 return {n:Math.round(at/864e5)+25569+(sec?sec/86400:0),time:m[4]!==undefined}
}
// → {xf, n} for a number, {xf, t} for text, {xf} for an empty cell
function cellOut(v,type){
 const textXf=type==='long'?XF.long:XF.text
 if(v instanceof Date)v=isoDay(v)
 if(Array.isArray(v))v=v.map(shown).join('、')
 if(v===null||v===undefined||v===''||typeof v==='number'&&!Number.isFinite(v))return {xf:type==='money'?XF.money:type==='date'?XF.date:type==='long'?XF.long:XF.any}
 if(typeof v==='number'||typeof v==='bigint'){
  if(type==='percent')return {xf:XF.percent,n:Number(v)}
  if(['text','phone','long','select','person','project'].includes(type)||Math.abs(Number(v))>=1e15)return {xf:textXf,t:String(v)}
  return {xf:type==='money'?XF.money:XF.any,n:Number(v)}
 }
 const s=shown(v)
 if(type==='money'||type==='number'){const n=amount(s);if(n!==null)return {xf:type==='money'?XF.money:XF.any,n}}
 if(type==='percent'){const m=/^\s*(-?\d+(?:\.\d+)?)\s*%\s*$/.exec(s);if(m)return {xf:XF.percent,n:Number((m[1]/100).toPrecision(12))}}
 if(type==='date'){const d=dateSerial(s);if(d)return {xf:d.time?XF.stamp:XF.date,n:d.n}}
 // quotePrefix is the invisible ' of Excel: the text stays text even after somebody edits the cell.
 return {xf:/^[=+@-]/.test(s)?type==='long'?XF.guardLong:XF.guard:textXf,t:s}
}
// What changing a file (sheets.mjs, letters.mjs) shares with reading one.
export const Open={openZip,scan,attr,local,relations,related,decodeRefs,readShared,readFormats,cellNumber,cellText,dateSerial,serialDate,cellOut,sheetTitle,stop,DAMAGED}
// formulas: {F2:'C2*D2'} beside the rows, whose values are then what the formulas come to (sheets.mjs workOut).
export function writeXlsx({sheets}={}){
 const list=(Array.isArray(sheets)?sheets:sheets?[sheets]:[]).filter(Boolean)
 if(!list.length)stop('没有可以导出的表格')
 if(list.length>200)stop('表太多了，一个文件最多放 200 张')
 const used=new Set(),names=[],strings=new Map(),parts=[]
 let total=0,later=false
 // 32767 characters is the most one cell can hold; a longer one makes Excel call the whole file damaged.
 const text=s=>{const v=xmlSafe(s).replace(/\r\n?/g,'\n'),t=v.length>32767?v.slice(0,32760).toWellFormed()+'…':v;total++;if(!strings.has(t))strings.set(t,strings.size);return strings.get(t)}
 for(const [at,sheet] of list.entries()){
  const cols=colsOf(sheet.columns),rows=rowsOf(sheet.rows,cols),headed=cols.length>0
  const width=Math.max(1,rows.reduce((n,r)=>Math.max(n,r.length),cols.length))
  if(width>16384)stop('列太多了，一张表放不下')
  if(rows.length>1048575)stop('行太多了，一张表放不下')
  names.push(sheetTitle(sheet.name||'表格',used))
  const size=Array.from({length:width},(_,k)=>k<cols.length?wide(cols[k].name)+2:6),xml=[]
  let y=0
  const line=(cells,extra='')=>{y++;xml.push('<row r="'+y+'"'+extra+'>'+cells.map((c,k)=>{const at=colName(k)+y,f=sheet.formulas?.[at];if(f&&c.t===undefined&&c.n===undefined)later=true;return f?'<c r="'+at+'" s="'+c.xf+'"'+(c.t!==undefined?' t="str"':'')+'><f>'+esc(f)+'</f>'+(c.t!==undefined?'<v>'+esc(c.t)+'</v>':c.n!==undefined?'<v>'+c.n+'</v>':'')+'</c>':'<c r="'+at+'" s="'+c.xf+'"'+(c.t!==undefined?' t="s"><v>'+text(c.t)+'</v></c>':c.n!==undefined?'><v>'+c.n+'</v></c>':'/>')}).join('')+'</row>')}
  if(headed)line(Array.from({length:width},(_,k)=>({xf:XF.head,t:cols[k]?.name||''})),' ht="24" customHeight="1"')
  for(const r of rows){
   const cells=Array.from({length:width},(_,k)=>cellOut(r[k],cols[k]?.type))
   if(y<500)cells.forEach((c,k)=>{const n=c.t!==undefined?Math.max(...c.t.slice(0,400).split('\n').map(wide)):c.xf===XF.stamp?16:c.xf===XF.date?10:c.xf===XF.money?Math.abs(c.n||0).toFixed(2).length*1.35:String(c.n??'').length;size[k]=Math.max(size[k],n+2)})
   line(cells)
  }
  const span='A1:'+colName(width-1)+Math.max(1,y)
  parts.push(XML+'<worksheet xmlns="'+NS+'spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="'+span+'"/><sheetViews><sheetView'+(at?'':' tabSelected="1"')+' workbookViewId="0">'
   +(headed?'<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>':'')+'</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>'
   +size.map((n,k)=>'<col min="'+(k+1)+'" max="'+(k+1)+'" width="'+Math.min(cols[k]?.type==='long'?60:48,Math.max(8,Math.round(n*10)/10))+'" customWidth="1"/>').join('')+'</cols><sheetData>'+xml.join('')
   +'</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="'+(width>6?'landscape':'portrait')+'" fitToHeight="0"/></worksheet>')
 }
 const main='officedocument.spreadsheetml.',quote=n=>"'"+n.replaceAll("'","''")+"'"
 const titles=list.map((s,i)=>colsOf(s.columns).length?'<definedName name="_xlnm.Print_Titles" localSheetId="'+i+'">'+esc(quote(names[i])+'!$1:$1')+'</definedName>':'').join('')
 return writeZip([
  ['[Content_Types].xml',typesXml([['xl/workbook.xml',main+'sheet.main'],...parts.map((_,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',main+'worksheet']),['xl/styles.xml',main+'styles'],['xl/sharedStrings.xml',main+'sharedStrings'],...DOC_TYPES])],
  ['_rels/.rels',rootRels('xl/workbook.xml')],
  ['xl/workbook.xml',XML+'<workbook xmlns="'+NS+'spreadsheetml/2006/main" xmlns:r="'+NS+'officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets>'+names.map((n,i)=>'<sheet name="'+esc(n)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets>'+(titles?'<definedNames>'+titles+'</definedNames>':'')+(later?'<calcPr calcId="0" fullCalcOnLoad="1"/>':'')+'</workbook>'],
  ['xl/_rels/workbook.xml.rels',relsXml([...parts.map((_,i)=>['rId'+(i+1),'worksheet','worksheets/sheet'+(i+1)+'.xml']),['rId'+(parts.length+1),'styles','styles.xml'],['rId'+(parts.length+2),'sharedStrings','sharedStrings.xml']])],
  ...parts.map((x,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',x]),
  ['xl/styles.xml',sheetStyles()],
  // 「_x0041_」 typed by a person must not be read back as the letter it would stand for.
  ['xl/sharedStrings.xml',XML+'<sst xmlns="'+NS+'spreadsheetml/2006/main" count="'+total+'" uniqueCount="'+strings.size+'">'+[...strings.keys()].map(s=>'<si><t'+(/^\s|\s$|\n/.test(s)?' xml:space="preserve"':'')+'>'+esc(s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g,'_x005F_'))+'</t></si>').join('')+'</sst>'],
  ['docProps/core.xml',coreXml(names[0],'')],['docProps/app.xml',appXml]
 ])
}
function sheetStyles(){
 const font=(size,more='')=>'<font>'+more+'<sz val="'+size+'"/><color rgb="FF1F2933"/><name val="'+FONT+'"/><family val="2"/><charset val="134"/></font>'
 const line=n=>'<'+n+' style="thin"><color rgb="FFD5DBE1"/></'+n+'>'
 const xf=(fmt,{font=0,fill=0,border=1,align='',guard=false}={})=>'<xf numFmtId="'+fmt+'" fontId="'+font+'" fillId="'+fill+'" borderId="'+border+'" xfId="0"'+(guard?' quotePrefix="1"':'')+(fmt?' applyNumberFormat="1"':'')+' applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment '+align+'vertical="'+(align.includes('wrap')?'top':'center')+'"/></xf>'
 return XML+'<styleSheet xmlns="'+NS+'spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts><fonts count="2">'+font(11)+font(11,'<b/>')+'</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>'+['left','right','top','bottom'].map(line).join('')+'<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">'
  +'<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+xf(0,{font:1,fill:2})+xf(0)+xf(4)+xf(164,{align:'horizontal="left" '})+xf(165,{align:'horizontal="left" '})+xf(49)+xf(49,{align:'wrapText="1" '})+xf(10)+xf(49,{guard:true})+xf(49,{guard:true,align:'wrapText="1" '})
  +'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>'
}
// ---------- CSV out ----------
const NUMERIC=/^[-+]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%?$/
export function toCSV({columns,rows}={}){
 const cols=colsOf(columns)
 const cell=v=>{
  let s=(v instanceof Date?isoDay(v):Array.isArray(v)?v.map(shown).join('、'):shown(v)).toWellFormed().replaceAll('\u0000','')
  // A cell that a spreadsheet would run as a formula gets a visible ' in front. Dashes alone are only a placeholder.
  if(/^[\s]*[=+\-@]/.test(s)&&!NUMERIC.test(s.trim())&&!/^-+$/.test(s.trim()))s="'"+s
  return /[",\n\r]|^\s|\s$/.test(s)?'"'+s.replaceAll('"','""')+'"':s
 }
 const line=r=>Array.from({length:Math.max(cols.length,r.length)},(_,i)=>cell(r[i])).join(',')
 return '\ufeff'+[...(cols.length?[line(cols.map(c=>c.name))]:[]),...rowsOf(rows,cols).map(line)].map(l=>l+'\r\n').join('')
}
// ---------- a page to print or send ----------
export function toHTML(input={}){
 const {name,blocks,firm,pictureOf}=docParts(input)
 const image=r=>{const p=pictureOf(r);return '<img src="data:'+p.mime+';base64,'+p.bytes.toString('base64')+'" width="'+p.w+'" height="'+p.h+'" alt="'+esc(r.alt||'')+'">'}
 const run=r=>{
  if(pictureOf(r))return image(r)
  let t=esc(r.text).replaceAll('\n','<br>')
  if(r.code)t='<code>'+t+'</code>'
  if(r.s)t='<s>'+t+'</s>'
  if(r.i)t='<em>'+t+'</em>'
  if(r.b)t='<strong>'+t+'</strong>'
  return r.href?'<a href="'+esc(r.href)+'" rel="noopener noreferrer nofollow">'+t+'</a>':t
 }
 const runs=list=>list.map(run).join('')
 const body=list=>list.map(b=>{
  if(b.t==='heading')return '<h'+Math.min(6,b.level+1)+'>'+runs(b.runs)+'</h'+Math.min(6,b.level+1)+'>'
  const g=gallery(b,pictureOf);if(g)return rowsOfPictures(g).map(row=>'<div class="pics">'+row.map(r=>'<figure style="flex:'+(row.length>1?shapeOf(pictureOf(r)).toFixed(3)+' 1 0':'0 1 auto')+'">'+image(r)+(r.alt?'<figcaption>'+esc(r.alt)+'</figcaption>':'')+'</figure>').join('')+'</div>').join('')
  if(b.t==='p')return '<p>'+runs(b.runs)+'</p>'
  if(b.t==='quote')return '<blockquote>'+body(b.blocks)+'</blockquote>'
  if(b.t==='code')return '<pre>'+esc(b.text)+'</pre>'
  if(b.t==='hr')return '<hr>'
  if(b.t==='list')return (b.ordered?'<ol'+(b.start!==1?' start="'+b.start+'"':'')+'>':'<ul>')+b.items.map(i=>'<li>'+(i.checked===undefined?'':i.checked?'☑ ':'☐ ')+runs(i.runs)+body(i.blocks)+'</li>').join('')+(b.ordered?'</ol>':'</ul>')
  const side=b.align.map((a,k)=>a||(isFigures(b.rows.map(r=>plainRuns(r[k])))?'right':'')),at=k=>side[k]?' style="text-align:'+side[k]+'"':''
  return '<table><thead><tr>'+b.head.map((c,k)=>'<th'+at(k)+'>'+runs(c)+'</th>').join('')+'</tr></thead><tbody>'+b.rows.map(r=>'<tr>'+r.map((c,k)=>'<td'+at(k)+'>'+runs(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
 }).join('\n')
 return '<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><title>'+esc(name)+'</title><style>'
  +'@page{size:A4;margin:20mm 18mm}*{box-sizing:border-box}body{margin:0 auto;max-width:190mm;padding:32px 24px;color:#1f2933;background:#fff;font:15px/1.75 "PingFang SC","Microsoft YaHei","微软雅黑","Noto Sans CJK SC",sans-serif;overflow-wrap:anywhere}'
  +'h1{font-size:26px;text-align:center;line-height:1.4;margin:0 0 28px}h2{font-size:20px;margin:28px 0 10px}h3{font-size:17px;margin:22px 0 8px}h4,h5,h6{font-size:15px;margin:18px 0 6px}h2,h3,h4,h5,h6{break-after:avoid}p{margin:0 0 12px}ul,ol{margin:0 0 12px;padding-left:1.8em}li>p{margin:4px 0}'
  +'table{width:100%;border-collapse:collapse;margin:0 0 16px;font-size:14px}th,td{border-bottom:1px solid #dfe3e8;padding:8px 10px;text-align:left;vertical-align:top}th{border-bottom:1.5px solid #1f2933}th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}thead{display:table-header-group}tr{break-inside:avoid}'
  +'blockquote{margin:0 0 12px;padding:2px 0 2px 14px;border-left:3px solid #bfc7d1;color:#5a6572}pre,code{font-family:Menlo,Consolas,monospace;font-size:13px;background:#f4f6f8}pre{padding:12px;white-space:pre-wrap}hr{border:0;border-top:1px solid #bfc7d1;margin:20px 0}a{color:#1f5fa8}img{max-width:100%;height:auto;vertical-align:middle}.pics,tr{break-inside:avoid}p:has(+.pics){break-after:avoid}.pics{display:flex;justify-content:center;gap:14px;margin:6px 0 18px}figure{min-width:0;margin:0;break-inside:avoid;text-align:center}figure img{max-height:165mm;object-fit:contain}figcaption{margin-top:6px;color:#6b7480;font-size:13px}.pics figure[style*=" 1 0"] img{width:100%}td img{width:32mm;max-height:40mm;object-fit:contain}footer{margin-top:36px;color:#7a8591;font-size:13px}'
  +'aside{position:fixed;inset:auto 0 0;padding:12px 20px;background:#1f2933;color:#fff;font-size:14px;text-align:center}@media print{aside{display:none}body{padding:0;max-width:none}th{print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body><h1>'+esc(name)+'</h1>\n'+body(blocks)+(firm?'\n<footer>'+esc(firm)+'</footer>':'')+(input.hint?'\n<aside>'+esc(input.hint)+'</aside>':'')+'</body></html>\n'
}
