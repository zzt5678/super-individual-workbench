// Changing a workbook somebody made, without rebuilding it: only the parts of the .xlsx that have to change are written
// anew, every other part goes over as the bytes it was. Inside a sheet only the rows that were touched are written anew.
// So the look, the widths, the pictures and the print settings stay what they were. docs/brain.md 「改文件」.
import {crc32,deflateRawSync} from 'node:zlib'
import {Open,Pack} from './office.mjs'
import {Bad,Unsure,alike,column,filed,join,letters,looksAt,moved,parse,plusRuns,repeated,shifted,tokens,turned,work,written} from './formulas.mjs'
const {openZip,relations,related,attr,local,scan,decodeRefs,readShared,readFormats,cellNumber,cellText,dateSerial}=Open,{esc,NS,XML}=Pack
const fail=t=>{throw Error(t)},need=(ok,t)=>{if(!ok)fail(t)}
const plain=t=>String(t??'').normalize('NFKC').toLowerCase().replace(/[\s:：()（）]+/g,''),cut=(t,n)=>{const v=[...String(t??'').replace(/\s+/g,' ').trim()];return v.length>n?v.slice(0,n-1).join('')+'…':v.join('')}
export const place=(r,c)=>letters(c)+(r+1)
const spot=t=>{const m=/^\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/.exec(String(t).trim());return m?{c:column(m[1]),r:+m[2]-1}:null}
const area=t=>{const [a,b=a]=t.split(':'),x=spot(a),y=spot(b);return x&&y?{r1:x.r,c1:x.c,r2:y.r,c2:y.c}:null},areaText=v=>place(v.r1,v.c1)+(v.r1===v.r2&&v.c1===v.c2?'':':'+place(v.r2,v.c2))
// ---------- the package ----------
// The same package with some parts exchanged. What is not named is copied as it lies there, still packed.
export function repack(buf,{changed=new Map(),gone=new Set(),added=[]}){
 const body=[],toc=[];let at=0,n=0
 const put=(name,flags,method,time,crc,raw,size)=>{
  const h=Buffer.alloc(30),d=Buffer.alloc(46)
  h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(flags,6);h.writeUInt16LE(method,8);time.copy(h,10);h.writeUInt32LE(crc,14);h.writeUInt32LE(raw.length,18);h.writeUInt32LE(size,22);h.writeUInt16LE(name.length,26)
  d.writeUInt32LE(0x02014b50,0);d.writeUInt16LE(20,4);h.copy(d,6,4,30);d.writeUInt32LE(at,42)
  body.push(h,name,raw);toc.push(d,name);at+=30+name.length+raw.length;n++
 }
 const fresh=(name,flags,time,text)=>{const data=Buffer.isBuffer(text)?text:Buffer.from(text,'utf8');put(name,flags,8,time,crc32(data),deflateRawSync(data),data.length)},noon=Buffer.from([0,0,33,0])
 for(const e of openZip(buf).entries()){
  const k=e.name.toLowerCase();if(gone.has(k))continue
  const from=e.at+30+buf.readUInt16LE(e.at+26)+buf.readUInt16LE(e.at+28),time=buf.subarray(e.at+10,e.at+14),name=Buffer.from(e.name),utf=/[^\x20-\x7e]/.test(e.name)?0x800:0
  if(changed.has(k))fresh(name,utf,time,changed.get(k))
  else put(name,e.flags&~0x808|utf,e.method,time,e.crc,buf.subarray(from,from+e.packed),e.size)
 }
 for(const [name,text] of added)fresh(Buffer.from(name),0,noon,text)
 const list=Buffer.concat(toc),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(n,8);end.writeUInt16LE(n,10);end.writeUInt32LE(list.length,12);end.writeUInt32LE(at,16)
 return Buffer.concat([...body,list,end])
}
// Text parts of a package that is being changed.
export function partsOf(buf){
 const zip=openZip(buf),changed=new Map(),added=new Map(),gone=new Set()
 return {zip,has:n=>!gone.has(n.toLowerCase())&&(zip.has(n)||added.has(n)),
  get(n){const k=n.toLowerCase();if(added.has(n))return added.get(n);if(!changed.has(k)){const x=zip.xml(n,{max:120*1024*1024});return x&&noExtras(String(x))}return changed.get(k)},
  put(n,text){if(zip.has(n))changed.set(n.toLowerCase(),text);else added.set(n,text)},drop(n){gone.add(n.toLowerCase())},
  touched:()=>[...changed.keys(),...added.keys()],save:()=>repack(buf,{changed,gone,added:[...added]})}
}
// Comments and CDATA are allowed but never needed; without them the text can be taken apart with simple patterns.
const noExtras=x=>{if(/<!DOCTYPE/i.test(x))Open.stop('文件里夹带了不该有的内容，为安全没有读取');return x.includes('<!')?x.replace(/<!--[^]*?-->/g,'').replace(/<!\[CDATA\[([^]*?)\]\]>/g,(_,t)=>esc(t)):x}
const setAttr=(raw,name,v)=>{const re=new RegExp('((?:^|\\s)'+name+'\\s*=\\s*)(?:"[^"]*"|\'[^\']*\')');return re.test(raw)?raw.replace(re,(_,k)=>k+'"'+v+'"'):raw+' '+name+'="'+v+'"'}
const noAttr=(raw,name)=>raw.replace(new RegExp('(^|\\s)'+name+'\\s*=\\s*(?:"[^"]*"|\'[^\']*\')'),'')
const A='((?:[^>"\'/]|/(?!>)|"[^"]*"|\'[^\']*\')*)'   // the attributes of a tag
const tag=(name,flags='g')=>new RegExp('<('+name+')(?=[\\s/>])'+A+'(?:/>|>([^]*?)</\\1>)',flags)
// ---------- a workbook ----------
export function openBook(bytes){
 const buf=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);if(buf.length<4||buf.readUInt32LE(0)!==0x04034b50)fail('这个文件不是 .xlsx，改不了。用 WPS 或 Excel 打开，另存为 .xlsx 再发来')
 const parts=partsOf(buf),{zip}=parts,main=related(zip,relations(zip,''),'officeDocument','xl/workbook.xml')
 if(!main||!/workbook\.xml$/i.test(main))fail('这个文件不是 .xlsx，改不了。用 WPS 或 Excel 打开，另存为 .xlsx 再发来')
 const rels=relations(zip,main),book={parts,main,sheets:[],unsure:[],notes:[],lost:new Set(),fresh:[],day:null,structure:false,tables:null},at=(t,f)=>related(zip,rels,t,f)
 let xml=parts.get(main);const styles=at('styles','xl/styles.xml'),strings=at('sharedStrings','xl/sharedStrings.xml'),shared=strings?readShared(zip.xml(strings)):[]
 scan(xml,{open(name,raw){
  const n=local(name)
  if(n==='workbookPr')book.d1904=/^(?:1|true)$/i.test(attr(raw,'date1904')||'')
  else if(n==='sheet'){const id=/(?:^|\s)[\w.-]+:id\s*=\s*["']([^"']*)/.exec(raw)?.[1],r=rels.get(id);if(r?.type==='worksheet'&&zip.has(r.part))book.sheets.push({name:attr(raw,'name')||'',part:r.part,hidden:/hidden/i.test(attr(raw,'state')||'')});else book.sheets.push({name:attr(raw,'name')||'',other:true})}
 }})
 let formats=null;book.kind=s=>{formats||=readFormats(styles?parts.get(styles):null);return formats[+s||0]||{t:'n'}}
 // ---- names ----
 const NAMES=tag('(?:[\\w.-]+:)?definedName'),nameList=()=>[...xml.matchAll(NAMES)].map(m=>({raw:m[0],tag:m[1],attrs:m[2],text:decodeRefs(m[3]||''),name:attr(m[2],'name')||'',home:attr(m[2],'localSheetId')}))
 let named=null;const nameOf=(t,home)=>{named||=nameList();const [,sheet,k]=/^(?:(.*)!)?(.*)$/s.exec(t),own=sheet?.replace(/^'|'$/g,'')||home,i=String(book.sheets.findIndex(s=>s.name===own)),all=named.filter(n=>n.name.toLowerCase()===k.toLowerCase()),n=all.find(n=>n.home===i)||all.find(n=>n.home===undefined);return n?n.list||=(()=>{try{return tokens(n.text)}catch{return null}})():null}
 // ---- tables: 「订单[金额]」 ----
 const tables=()=>book.tables||=worksheets().flatMap(s=>[...relations(zip,s.part).values()].filter(r=>r.type==='table'&&parts.has(r.part)).map(r=>{const x=parts.get(r.part),a=/<(?:[\w.-]+:)?table(?=\s)((?:[^>"]|"[^"]*")*)>/.exec(x)?.[1]||'',q=area(attr(a,'ref')||'');return q&&{s,q,names:[attr(a,'name'),attr(a,'displayName')].filter(Boolean).map(n=>n.toLowerCase()),head:attr(a,'headerRowCount')==='0'?0:1,foot:+(attr(a,'totalsRowCount')||0),cols:[...x.matchAll(tag('(?:[\\w.-]+:)?tableColumn'))].map(m=>cellText(attr(m[2],'name')||'').replace(/\s+/g,' ').toLowerCase())}}).filter(Boolean))
 // → {sheet,r1,c1,r2,c2}, or null when it is not understood. row: where the formula stands, for 「@」 and 「#This Row」.
 function tableArea(t,home,row,col){
  const m=/^([\p{L}_][\p{L}\p{N}_.]*)?\[([^]*)\]$/u.exec(t);if(!m)return null
  const k=m[1]?.toLowerCase(),b=tables().find(b=>k?b.names.includes(k):b.s.name===home&&row>=b.q.r1&&row<=b.q.r2&&col>=b.q.c1&&col<=b.q.c2);if(!b)return null
  const un=v=>v.replace(/'([[\]#'@])/g,'$1').replace(/\s+/g,' ').trim().toLowerCase();let rest=m[2].trim(),part='#data',names=[]
  if(/^@/.test(rest)){part='#this row';rest=rest.slice(1).trim();if(rest&&rest[0]!=='[')rest='['+rest+']'}
  if(!rest)names=[];else if(rest[0]!=='['){if(rest[0]==='#')part=rest.toLowerCase();else names=[un(rest)]}
  else{const l=[...rest.matchAll(/\[((?:[^[\]']|'.)*)\]\s*([,:]?)\s*/g)];if(l.map(x=>x[0]).join('').length!==rest.length)return null;for(const x of l){if(x[1][0]==='#'){if(part!=='#data')return null;part=x[1].toLowerCase()}else names.push(un(x[1]))}if(names.length>2||names.length===2&&l.at(-2)[2]!==':')return null}
  const at=names.map(n=>b.cols.indexOf(n));if(at.includes(-1))return null
  const c1=b.q.c1+(at.length?Math.min(...at):0),c2=at.length?b.q.c1+Math.max(...at):b.q.c2,top=b.q.r1+b.head,end=b.q.r2-b.foot
  const [r1,r2]={'#data':[top,end],'#all':[b.q.r1,b.q.r2],'#headers':[b.q.r1,b.q.r1],'#totals':[b.q.r2,b.q.r2],'#this row':[row,row]}[part]||[];if(r1===undefined||r2<r1||part==='#headers'&&!b.head||part==='#totals'&&!b.foot||part==='#this row'&&(row<top||row>end))return null
  return {sheet:b.s.name,r1,c1,r2,c2}
 }
 // ---- sheets ----
 const worksheets=()=>book.sheets.filter(s=>!s.other);need(worksheets().length,'这个文件里没有能改的表')
 function load(s){
  if(s.rows)return s
  const x=parts.get(s.part),m=/<((?:[\w.-]+:)?)sheetData(?:\s[^>]*)?(\/)?>/.exec(x);if(!m)Open.stop(Open.DAMAGED)
  const p=s.pre=m[1],close='</'+p+'sheetData>',end=m[2]?m.index+m[0].length:x.lastIndexOf(close);if(end<0)Open.stop(Open.DAMAGED)
  s.gone=[];s.head=x.slice(0,m.index);s.tail=x.slice(end+(m[2]?0:close.length));s.rows=new Map();s.groups=new Map();s.cols=0
  const body=m[2]?'':x.slice(m.index+m[0].length,end),cells=tag(p+'c'),inner=tag('(?:'+p+')(?:f|v|is)');let r=-1
  for(const k of body.matchAll(tag(p+'row'))){
   const n=attr(k[2],'r');r=n>0?n-1:r+1;const row={r,was:r,attrs:k[2],raw:k[0],cells:new Map(),hidden:/^(?:1|true)$/i.test(attr(k[2],'hidden')||'')};let c=-1
   for(const q of (k[3]||'').matchAll(cells)){
    const ref=spot(attr(q[2],'r')||'');c=ref?ref.c:c+1;const cell={row,c,attrs:q[2],raw:q[0],s:attr(q[2],'s')||'',t:attr(q[2],'t')||'n',f:null,v:undefined}
    if(q[3])for(const i of q[3].matchAll(inner)){const n=i[1].slice(p.length);if(n==='v')cell.v=decodeRefs(i[3]||'')||(cell.t==='n'?undefined:'');else if(n==='is')cell.is=i[3]||'';else cell.f={attrs:i[2],text:decodeRefs(i[3]||''),kind:attr(i[2],'t')||'',si:attr(i[2],'si'),ref:attr(i[2],'ref')}}
    if(cell.f?.kind==='shared'){if(!s.groups.has(cell.f.si))s.groups.set(cell.f.si,[]);s.groups.get(cell.f.si).push(cell);if(cell.f.text)s.groups.get(cell.f.si).master=cell}
    row.cells.set(c,cell);s.cols=Math.max(s.cols,c+1)
   }
   s.rows.set(r,row)
  }
  s.merges=[...s.tail.matchAll(tag(p+'mergeCell'))].map(m=>area(attr(m[2],'ref')||'')).filter(Boolean)
  return s
 }
 const last=s=>{let n=0;for(const r of s.rows.keys())n=Math.max(n,r+1);return n}
 const get=(s,r,c)=>s.rows.get(r)?.cells.get(c)
 const own=c=>{   // what the cell holds, as a formula sees it
  if('val' in c)return c.val
  const v=c.v;return c.val=c.t==='s'?shared[+v]??'':c.t==='inlineStr'?cellText([...(c.is||'').replace(/<(?:[\w.-]+:)?rPh[^]*?<\/(?:[\w.-]+:)?rPh>/g,'').matchAll(tag('(?:[\\w.-]+:)?t'))].map(m=>decodeRefs(m[3]||'')).join('')):v===undefined?null:c.t==='str'?cellText(v):c.t==='b'?v.trim()==='1'||/^true$/i.test(v):c.t==='e'?new Bad(v):v.trim()===''?null:c.t==='d'?dateSerial(v.replace('T',' '))?.n??v:Number(v)
 }
 const seen=c=>{const v=c?own(c):null;return v===null||v===undefined?'':v instanceof Bad?v.e:typeof v==='number'?cellNumber(String(v),book.kind(c.s),book.d1904):v===true?'是':v===false?'否':v}
 // A shared formula is written once and counted on from there.
 const listOf=(s,c)=>{if(c.f.list!==undefined)return c.f.list;let l=null;try{if(c.f.kind==='shared'&&!c.f.text){const m=s.groups.get(c.f.si)?.master;l=m?moved(listOf(s,m),c.row.r-(m.home?.r??m.row.r),c.c-m.c):null}else l=c.f.kind==='dataTable'?null:tokens(c.f.text)}catch(e){if(!(e instanceof Unsure))throw e}return c.f.list=l}
 const formula=(s,c)=>{if(!c?.f)return '';const l=listOf(s,c);return (l?join(l):c.f.text).replace(/_xlfn\.(?:_xlws\.)?/gi,'')}
 const dirty=c=>{c.raw=null;c.row.dirty=true}
 function alone(s,c){   // out of its shared group, together with everybody who counts on it
  const g=c.f?.kind==='shared'&&s.groups.get(c.f.si);if(!g)return
  for(const x of g)if(x.f?.kind==='shared'){const l=listOf(s,x);x.f={attrs:'',text:l?join(l):x.f.text,kind:'',list:l};dirty(x)}
  s.groups.delete(c.f.si)
 }
 // ---- styles ----
 const look=new Map();let sheetXml=null
 const append=(name,item)=>{let i=0;sheetXml=sheetXml.replace(new RegExp('<((?:[\\w.-]+:)?)'+name+'(?=[\\s/>])'+A+'(?:/>|>([^]*?)</\\1'+name+'>)'),(_,p,a,inner='')=>{i=[...inner.matchAll(tag(p+(name==='cellXfs'?'xf':name.slice(0,-1))))].length;return '<'+p+name+setAttr(a,'count',i+1)+'>'+inner+item(p,i)+'</'+p+name+'>'});return i}
 const FORMAT={money:[4],percent:[10],text:[49],number:[0],date:[0,'yyyy\\-mm\\-dd']}
 function numberFormat(f){
  const [id,code]=FORMAT[f]||[0,String(f)];if(!code)return id
  const list=[...sheetXml.matchAll(tag('(?:[\\w.-]+:)?numFmt'))],hit=list.find(m=>attr(m[2],'formatCode')===code);if(hit)return +attr(hit[2],'numFmtId')
  const n=Math.max(163,...list.map(m=>+attr(m[2],'numFmtId')||0))+1
  if(!/<(?:[\w.-]+:)?numFmts[\s>]/.test(sheetXml))sheetXml=sheetXml.replace(/(<((?:[\w.-]+:)?)styleSheet(?:[^>"]|"[^"]*")*>)/,(_,o,p)=>o+'<'+p+'numFmts count="0"></'+p+'numFmts>')
  append('numFmts',p=>'<'+p+'numFmt numFmtId="'+n+'" formatCode="'+esc(code)+'"/>');return n
 }
 // The style `s` with another number format, or with a face of its own; the rest of it stays.
 function styled(s,f,more=null){
  const k=s+'|'+f+'|'+(more?JSON.stringify(more):'');if(look.has(k))return look.get(k)
  need(styles,'这个文件没有样式表，格式改不了');sheetXml=parts.get(styles)
  const id=f===null?null:numberFormat(f),xfs=/<((?:[\w.-]+:)?)cellXfs(?=[\s>])[^>]*>([^]*?)<\/\1cellXfs>/.exec(sheetXml)
  const i=append('cellXfs',p=>{let [,,a,inner]=[...xfs[2].matchAll(tag(p+'xf'))][+s||0]||[,,' numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"'];if(id!==null)a=setAttr(setAttr(a,'numFmtId',id),'applyNumberFormat','1');a=noAttr(a,'quotePrefix');for(const [n,v] of Object.entries(more||{}))a=setAttr(a,n,v);return '<'+p+'xf'+a+(inner?'>'+inner+'</'+p+'xf>':'/>')})
  parts.put(styles,sheetXml);formats=null;look.set(k,String(i));return String(i)
 }
 // ---- one cell ----
 function cellFor(s,r,c){
  const m=s.merges.find(m=>r>=m.r1&&r<=m.r2&&c>=m.c1&&c<=m.c2);if(m){r=m.r1;c=m.c1}   // a merged field is its first cell
  let row=s.rows.get(r);if(!row)s.rows.set(r,row={r,was:-1,attrs:'',raw:null,cells:new Map(),dirty:true})
  let cell=row.cells.get(c);if(!cell){row.cells.set(c,cell={row,c,attrs:'',raw:null,s:attr(row.attrs,'s')||'',t:'n',f:null,v:undefined,val:null});row.dirty=true;s.cols=Math.max(s.cols,c+1)}
  return cell
 }
 const log=[],byCell=new Map()
 function note(s,cell,from){if(byCell.has(cell))return;const x={sheet:s,cell,from};byCell.set(cell,x);log.push(x)}
 // What stands around an empty cell in its column says what is meant there: numbers under numbers, text under text.
 const ways=(s,r,c)=>{
  let head='',up;for(let k=r-1;k>=0&&k>r-2000;k--){const v=own(get(s,k,c)||{val:null});if(v===null||v==='')continue;if(up===undefined)up=v;if(typeof v==='string'){head=v;break}}
  let down;for(let k=r+1,e=last(s);k<e&&k<r+2000;k++){const x=get(s,k,c),v=x&&!x.f?own(x):null;if(v===null||v==='')continue;down=v;break}
  return {head,like:typeof up==='number'?up:typeof down==='number'?down:null,number:typeof up==='number'||(up===undefined||up===head)&&typeof down==='number',text:typeof up==='string'&&up!==head||typeof up==='string'&&typeof down==='string'}
 }
 const AMOUNT=/^([-+]?)\s*¥?\s*([-+]?(?:\d{1,3}(?:,\d{3})+|\d{1,15})(?:\.\d+)?|\.\d+)\s*(万|亿)?\s*元?$/
 // 「4台」, 「12㎡」: a number with the unit it was given in. 「9折」 is nine tenths where shares stand, and 9 where such figures stand.
 const UNIT=/^([-+]?(?:\d{1,3}(?:,\d{3})+|\d{1,15})(?:\.\d+)?)\s*(?![万亿千百])(?:\p{Script=Han}{1,2}|[cmk]?m[23]?|kg|g|t|l|pcs)$/iu,OFF=/^(\d{1,2}(?:\.\d+)?)\s*折$/
 function set(s,r,c,input,{format='',quiet=false}={}){
  const cell=cellFor(s,r,c),before=own(cell),from=seen(cell),wasFormula=formula(s,cell);let v=input===undefined?null:input
  if(cell.f){if(cell.f.kind==='array'&&cell.f.ref?.includes(':'))fail(place(r,c)+' 是一整片数组公式的一部分，单改一格会弄坏它');alone(s,cell);cell.f=null;book.structure=true}
  if(format)cell.s=styled(cell.s,format)
  const kind=book.kind(cell.s);delete cell.unsure;delete cell.is
  delete cell.given;delete cell.words
  if(typeof v==='string'&&/^\s*[=＝]/.test(v)&&v.trim().length>1){const w=written(v);cell.f={attrs:'',text:w.text,kind:'',list:w.list};cell.val=undefined;book.structure=true}
  else{
   if(typeof v==='string'){
    // Full-width digits and signs are what a Chinese keyboard gives.
    const t=v.normalize('NFKC').trim(),d=dateSerial(t),m=AMOUNT.exec(t),pct=/^([-+]?\d+(?:\.\d+)?)\s*%$/.exec(t),off=OFF.exec(t),unit=!d&&!m&&!off&&UNIT.exec(t),near=format==='text'||!d&&!m&&!pct&&!off&&!unit?{}:before===null&&!wasFormula&&!cell.hint?ways(s,cell.row.r,cell.c):{head:m?.[3]?ways(s,cell.row.r,cell.c).head:'',number:typeof before==='number'||!!wasFormula||cell.hint==='number',text:cell.hint==='text'}
    const n=m&&!(m[1]&&/^[-+]/.test(m[2]))?Number((Number((m[1]+m[2]).replace(/,/g,''))*(m[3]&&!/万|亿/.test(near.head)?{万:1e4,亿:1e8}[m[3]]:1)).toPrecision(15)):NaN
    // Nothing around it, and written the way only money is; a code or a telephone number is not.
    const sum=near.number||before===null&&!near.text&&/[¥,.元万亿]/.test(t)
    if(format!=='text'&&(d&&(kind.t==='date'||!format&&kind.t==='n'&&!near.text&&(before===null||typeof before==='number')))){v=d.n-(book.d1904?1462:0);if(kind.t!=='date')cell.s=styled(cell.s,d.time?'yyyy\\-mm\\-dd\\ hh:mm':'date')}
    else if(format!=='text'&&pct&&(kind.t==='percent'||near.number)){v=Number((pct[1]/100).toPrecision(12));if(kind.t!=='percent')cell.s=styled(cell.s,'percent')}
    else if(format!=='text'&&off&&(kind.t==='percent'||near.number)){const k=typeof before==='number'?before:ways(s,cell.row.r,cell.c).like;v=kind.t==='percent'||k!==null&&k>0&&k<=1?Number((off[1]/(off[1]<=10?10:100)).toPrecision(12)):Number(off[1])}
    else if(!format&&unit&&near.number&&kind.t==='n'){v=Number(unit[1].replace(/,/g,''));cell.s=styled(cell.s,'General"'+input.trim().replace(/^[^\p{L}\p{So}]+/u,'').replaceAll('"','')+'"')}
    // A telephone number or a code stays text; where a number stood, or a sum is meant, a number is meant again.
    else if(format!=='text'&&Number.isFinite(n)&&(sum||['money','number','percent'].includes(format)))v=n
    else if(t==='')v=null
   }else if(typeof v==='bigint')v=Number(v);else if(v&&typeof v==='object')v=Array.isArray(v)?v.join('、'):JSON.stringify(v)
   if(typeof v==='number'&&!Number.isFinite(v))v=null
   if(format!=='text'&&typeof v==='string'&&/\d/.test(v)&&(typeof before==='number'||cell.hint==='number'))cell.words=true
   if(typeof v==='string'&&v.length>32767)fail(place(r,c)+' 的内容太长了，一格最多 32767 个字')
   cell.val=v
  }
  cell.hot=true;dirty(cell);if(!quiet)note(s,cell,{text:from,formula:wasFormula});return cell
 }
 // ---- rows ----
 const everyFormula=function*(){for(const s of worksheets()){load(s);for(const row of s.rows.values())for(const c of row.cells.values())if(c.f)yield [s,c]}}
 // These give another answer when the row of the formula is another one, although nothing they name has changed.
 const PLACED=/^(?:ROWS?|CELL|ADDRESS|INDIRECT|OFFSET)$/i
 // What a list says about its neighbours has to go on over a gap: the balance of a cash book counts on the row above, also
 // when that row is new or the old one is gone. → cell → [place in the formula, row it points at from now on]
 function bridged(s,at,n,like,was){
  // Row r names row `from` and is to name row `to`, provided it says the same as row q. A row that can only be compared
  // with itself goes on when it counts on its own column.
  const out=new Map(),end=at-n,look=(r,from,to,...rows)=>{for(const c of s.rows.get(r)?.cells.values()||[]){
   const l=was.get(c);if(!l)continue
   let goes=null,q=-1;for(q of rows)if(goes=alike(l,r,was.get(get(s,q,c.c)),q))break
   if(goes)for(const [i,t] of l.entries())if(t.k==='ref'&&!t.b&&!t.cols&&!t.rows&&goes[i].a&&(t.sheet||s.name)===s.name&&t.a.r===from&&(q!==r||t.a.c===c.c)){if(!out.has(c))out.set(c,[]);out.get(c).push([i,to])}
  }}
  if(n>0){if(like>=0){look(at,at-1,at-1+n,...like===at?[at+1,at]:[like]);look(at-1,at,at,...like===at-1?[at-2,at-1]:[like])}}
  else{look(end,end-1,at-1,at);look(at-1,at,at,end-1)}
  return out
 }
 // 「=F5+F6+F7」 written out one by one: a new item of the same kind belongs to it, one that is gone falls out of it.
 function addends(s,at,n,like,was,list,v,c,h){
  const kin=(k,a,b)=>{const x=get(s,a,k),y=get(s,b,k);return !!x&&!!y&&(x.f&&y.f?!!alike(was.get(x),a,was.get(y),b):!x.f&&!y.f&&typeof own(x)==='number'&&typeof own(y)==='number')}
  let out=v.list,done=false
  for(const run of plusRuns(list).reverse()){
   if((list[run[0]].sheet||h.name)!==s.name)continue
   const k=list[run[0]].a.c,rows=run.map(i=>list[i].a.r);if(h===s&&rows.includes(c.row.r))continue
   if(n>0){
    const i=run.find(i=>list[i].a.r===like);if(i===undefined||!rows.some(r=>Math.abs(r-like)===1&&kin(k,r,like)))continue
    out=out.flatMap((t,j)=>j===i?[t,...Array.from({length:n},(_,y)=>[{k:'op',t:'+'},turned(t,at+y)]).flat()]:[t]);done=true
   }else{
    const off=run.filter(i=>out[i].k==='err'),stay=run.filter(i=>out[i].k!=='err');if(!off.length||!stay.length||!off.every(i=>rows.some(r=>r!==list[i].a.r&&kin(k,r,list[i].a.r))))continue
    const away=new Set(off);for(const i of off){let j=i+1;while(out[j]&&out[j].k==='ws')j++;if(out[j]?.t==='+')for(let q=i;q<=j;q++)away.add(q);else{j=i-1;while(out[j]&&(out[j].k==='ws'||away.has(j)))j--;for(let q=j;q<=i;q++)away.add(q)}}
    out=out.filter((_,j)=>!away.has(j));done=true
   }
  }
  if(done){v.list=out;v.any=v.hit=true}
 }
 // All that points at rows of `s` follows them: formulas, names, conditional formats, choices, links, pictures, notes, charts.
 function follow(s,at,n,like=-1,{goesOn=true}={}){
  const o={sheet:s.name,at,n,like},line=(r,edge=0)=>n>0?r+(r>=at?n:0):r<at?r:r>=at-n?r+n:at-edge
  for(const g of [...s.groups.values()])alone(s,g[0])
  const area1=(t,like=o.like)=>{const a=area(t);if(!a)return t;const v=shifted(tokens(areaText(a).includes(':')?areaText(a):areaText(a)+':'+areaText(a)),{...o,like:areaText(a).includes(':')?like:-1,home:s.name,row:-1}).list[0];if(v.k==='err')return '';const [x,y]=v.t.split(':');return x===y?x:v.t}
  const all=[...everyFormula()],was=new Map(all.map(([h,c])=>[c,listOf(h,c)])),bridge=goesOn?bridged(s,at,n,like,was):new Map()
  // A range that ends in the row of its own formula goes along with it only when the row beside it does it the same way.
  const runs=(h,c,l)=>(t,i)=>{const r=c.row.r;if(h!==s||!(r===t.b.r&&!t.b.ra||r===t.a.r&&!t.a.ra))return false;for(const d of [-1,1]){const k=was.get(get(h,r+d,c.c))?.[i];if(k?.k==='ref'&&k.b&&was.get(get(h,r+d,c.c)).length===l.length)return k.a.r!==t.a.r||k.b.r!==t.b.r}return true}
  for(const [h,c] of all){
   const l=was.get(c);if(h===s&&c.f.kind==='array'&&c.f.ref&&(n>0||c.row.r<at||c.row.r>=at-n)){const ref=area1(c.f.ref,-1);if(ref&&ref!==c.f.ref){c.f={...c.f,ref};dirty(c)}}
   if(!l){if(c.f.kind!=='dataTable'&&(h===s||c.f.text.includes(s.name)))book.lost.add(c);continue}
   const v=shifted(l,{...o,home:h.name,row:c.row.r,runs:runs(h,c,l)});for(const [i,r] of bridge.get(c)||[]){v.list[i]=turned(l[i],r);v.any=v.hit=true}
   if(goesOn)addends(s,at,n,like,was,l,v,c,h)
   if(l.some(t=>t.k==='fn'&&PLACED.test(t.t))&&(v.any||h===s&&c.row.r>=at))c.hot=true
   if(!v.any&&!v.hit)continue
   if(c.f.kind==='shared')alone(h,c)
   c.f={...c.f,text:join(v.list),list:v.list};if(v.hit)c.hot=true;dirty(c)
  }
  if(n<0){for(const q of s.gone)q.at=line(q.at);const k=[];for(const r of s.rows.values())if(r.r>=at&&r.r<at-n)k.push(...r.cells.keys());s.gone.push({at,cols:new Set(k)})}else for(const q of s.gone)q.at=line(q.at)
  book.tables=null
  const areas=t=>t.trim().split(/\s+/).map(x=>area1(x)).filter(Boolean).join(' ')   // several areas in one line
  const text=(t,home=s.name)=>{try{const v=shifted(tokens(decodeRefs(t)),{...o,home});return v.any?esc(join(v.list)):t}catch(e){if(e instanceof Unsure)return t;throw e}}
  // A rule of a conditional format or a drop-down is written for the first row of its area and goes along from there.
  const topOf=t=>Math.min(...String(t).trim().split(/\s+/).map(a=>area(a)?.r1??1/0)),rule=(t,from,to)=>{try{const l=tokens(decodeRefs(t)),v=shifted(l,{...o,home:s.name}).list;const w=!Number.isFinite(from+to)?v:repeated(l,v,l.map(t=>t.k==='ref'?{a:!t.a.ra&&!t.cols&&(t.sheet||s.name)===s.name,b:!!t.b&&!t.b.ra&&!t.cols&&(t.sheet||s.name)===s.name}:null),from,to);const y=join(w);return y===join(l)?t:esc(y)}catch(e){if(e instanceof Unsure)return t;throw e}}
  // Names, print areas and print titles.
  xml=xml.replace(NAMES,(m,t,a,x)=>{const v=text(x||'','');return v===(x||'')?m:'<'+t+a+'>'+v+'</'+t+'>'});named=null
  // Whatever stands behind the rows in the sheet itself.
  const p=s.pre,shut=(name,attrName)=>{s.tail=s.tail.replace(tag(p+name),(m,t,a,inner)=>{const old=attr(a,attrName)||'',v=areas(old);if(!v)return '';return '<'+t+setAttr(a,attrName,v)+(inner===undefined?'/>':'>'+inner.replace(tag(p+'(?:formula[12]?)'),(m,t,a,x)=>x===undefined?m:'<'+t+a+'>'+rule(x,topOf(old),topOf(v))+'</'+t+'>')+'</'+t+'>')})}
  for(const name of ['conditionalFormatting','dataValidation','ignoredError','protectedRange'])shut(name,'sqref')
  for(const name of ['autoFilter','hyperlink'])shut(name,'ref')
  for(const [box,item] of [['dataValidations','dataValidation'],['hyperlinks','hyperlink'],['ignoredErrors','ignoredError'],['protectedRanges','protectedRange']])s.tail=s.tail.replace(tag(p+box),(m,t,a,inner='')=>{const k=[...inner.matchAll(tag(p+item))].length;return k?'<'+t+(/count\s*=/.test(a)?setAttr(a,'count',k):a)+'>'+inner+'</'+t+'>':''})
  s.tail=s.tail.replace(/<(x14:(?:conditionalFormatting|dataValidation))(?=[\s>])[^]*?<\/\1>/g,m=>{const q=/<xm:sqref>([^<]*)<\/xm:sqref>/.exec(m)?.[1];if(!q)return m;const v=areas(q)||q;return m.replace(/<xm:(sqref|f)>([^<]*)<\/xm:\1>/g,(_,k,x)=>'<xm-:'+k+'>'+(k==='f'?rule(x,topOf(q),topOf(v)):v)+'</xm-:'+k+'>')})
   .replace(/<xm:(sqref|f)>([^<]*)<\/xm:\1>/g,(m,k,x)=>'<xm:'+k+'>'+(k==='f'?text(x):areas(x)||x)+'</xm:'+k+'>').replaceAll('<xm-:','<xm:').replaceAll('</xm-:','</xm:').replace(tag(p+'rowBreaks'),m=>m.replace(/(\sid\s*=\s*")(\d+)"/g,(_,k,r)=>k+line(+r)+'"'))
  // Pictures, notes and lists that belong to the sheet, and charts wherever they are.
  const change=(part,f)=>{const x=parts.get(part);if(!x)return;const v=f(x);if(v!==x)parts.put(part,v)},inRows=r=>n<0&&r>=at&&r<at-n
  for(const r of relations(zip,s.part).values()){
   if(r.type==='drawing')change(r.part,x=>x.replace(/<((?:[\w.-]+:)?)(twoCellAnchor|oneCellAnchor)(?=[\s>])([^>]*)>([^]*?)<\/\1\2>/g,(m,p,k,a,inner)=>/editAs\s*=\s*"absolute"/.test(a)?m:'<'+p+k+a+'>'+inner.replace(new RegExp('(<'+p+'(from|to)>[^]*?<'+p+'row>)(\\d+)','g'),(_,b,w,r)=>b+line(+r))+'</'+p+k+'>'))
   else if(/^(?:comments|threadedComment)$/.test(r.type))change(r.part,x=>x.replace(tag('(?:[\\w.-]+:)?(?:comment|threadedComment)'),(m,t,a,inner)=>{const v=area1(attr(a,'ref')||'');return v?'<'+t+setAttr(a,'ref',v)+(inner===undefined?'/>':'>'+inner+'</'+t+'>'):''}))
   else if(r.type==='vmlDrawing')change(r.part,x=>x.replace(/<v:shape(?=[\s>])[^]*?<\/v:shape>/g,m=>{const k=/<x:Row>\s*(\d+)\s*<\/x:Row>/.exec(m);if(!k)return m;if(inRows(+k[1]))return '';const d=line(+k[1])-k[1];return d?m.replace(k[0],'<x:Row>'+line(+k[1])+'</x:Row>').replace(/(<x:Anchor>)([^<]*)/,(_,b,t)=>{const v=t.split(',').map(Number);if(v.length===8){v[2]+=d;v[6]+=d}return b+v.join(', ')}):m}))
   else if(/^(?:table|pivotTable)$/.test(r.type))change(r.part,x=>x.replace(/(<(?:[\w.-]+:)?(?:table|autoFilter|location)(?=\s)[^>]*?\sref\s*=\s*")([^"]*)"/g,(m,b,t)=>b+(area1(t)||t)+'"'))
  }
  for(const e of zip.entries()){
   if(/^xl\/charts\/chart[^/]*\.xml$/i.test(e.name))change(e.name,x=>x.replace(/<((?:[\w.-]+:)?f)>([^<]*)<\/\1>/g,(m,t,f)=>'<'+t+'>'+text(f,'')+'</'+t+'>'))
   else if(/^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/i.test(e.name))change(e.name,x=>x.replace(/(<(?:[\w.-]+:)?worksheetSource)(\s[^>]*?)(\/?>)/g,(m,b,a,z)=>attr(a,'sheet')===s.name&&attr(a,'ref')?b+setAttr(a,'ref',area1(attr(a,'ref'))||attr(a,'ref'))+z:m))
  }
  // Merged fields, then the rows themselves.
  s.merges=s.merges.flatMap(m=>{const v=area(area1(areaText(m),-1)||'');return v&&(v.r1!==v.r2||v.c1!==v.c2)?[v]:[]});s.mergesMoved=true
  const rows=[...s.rows.values()];s.rows=new Map();for(const r of rows){if(inRows(r.r)){book.fresh=book.fresh.filter(f=>f.row!==r&&f.like!==r);for(const c of r.cells.values()){byCell.delete(c);book.lost.delete(c);const i=log.findIndex(x=>x.cell===c);if(i>=0)log.splice(i,1)}continue}r.r=line(r.r);s.rows.set(r.r,r)}
  book.structure=true
 }
 // bare: the row next to it is a total or a heading; the new ones take its look and not its formulas.
 function insertRows(s,at,n,like,{full=false,bare=false}={}){
  load(s);const old=s.rows.get(like),beside=c=>{const l=listOf(s,c);if(l)for(const q of [like-1,like+1]){const y=get(s,q,c.c),g=y?.f&&alike(l,like,listOf(s,y),q);if(g)return g}return null},goesOf=c=>beside(c)||alike(listOf(s,c),like,listOf(s,c),like)
  // The sum of what stands above it in its own column is no pattern for a new line, unless its neighbour does the same.
  const sums=c=>!beside(c)&&!!listOf(s,c)?.some(t=>t.k==='ref'&&t.b&&!t.cols&&(t.sheet||s.name)===s.name&&t.a.c===c.c&&t.b.c===c.c&&t.b.r<like)
  const base=old&&[...old.cells.values()].map(c=>{const f=c.f&&(full||!bare&&!sums(c)&&!/\bDISPIMG\(/i.test(c.f.text))&&listOf(s,c);return {c:c.c,s:c.s,from:c,list:f||null,goes:f?goesOf(c):null,hint:c.f||typeof own(c)==='number'?'number':typeof own(c)==='string'&&own(c)!==''?'text':'',val:full&&!c.f?own(c):null,is:full&&!c.f&&c.t==='s'?undefined:c.is}})
  const merged=s.merges.filter(m=>m.r1===like&&m.r2===like)
  follow(s,at,n,like,{goesOn:full||!bare})
  const made=[]
  for(let i=0;i<n;i++){
   const r=at+i,row={r,was:-1,attrs:old?noAttr(noAttr(old.attrs,'r'),'hidden'):'',raw:null,cells:new Map(),dirty:true};s.rows.set(r,row);made.push(r)
   for(const b of base||[]){const cell={row,c:b.c,attrs:'',raw:null,s:b.s,t:'n',f:null,v:undefined,val:b.val,hint:b.hint};if(b.list){const l=repeated(b.list,listOf(s,b.from),b.goes,like,r);cell.f={attrs:'',text:join(l),kind:b.from.f.kind==='array'&&!b.from.f.ref?.includes(':')?'array':'',list:l};cell.val=undefined;cell.hot=true}else if(b.val!==null)cell.hot=true;row.cells.set(b.c,cell)}
   for(const m of merged)s.merges.push({...m,r1:r,r2:r})
  }
  return made
 }
 const deleteRows=(s,at,n)=>{load(s);follow(s,at,-n)}
 // ---- a new sheet ----
 function addSheet(name,{columns=[],rows=[],types=[]}={}){
  const title=cut(name,31).replace(/[:\\/?*[\]]/g,' ').trim()||'新表';need(!book.sheets.some(s=>s.name.toLowerCase()===title.toLowerCase()),'已经有一张叫「'+title+'」的表了，换个名字')
  let k=1;while(parts.has('xl/worksheets/sheet'+k+'.xml')||book.sheets.some(s=>s.part==='xl/worksheets/sheet'+k+'.xml'))k++
  const part='xl/worksheets/sheet'+k+'.xml',relPart=main.replace(/([^/]+)$/,'_rels/$1.rels'),relXml=parts.get(relPart),ids=[...relXml.matchAll(/\sId\s*=\s*"([^"]*)"/g)].map(m=>m[1]);let id=1;while(ids.includes('rId'+id))id++
  parts.put(relPart,relXml.replace(/<\/((?:[\w.-]+:)?)Relationships>\s*$/,(_,p)=>'<'+p+'Relationship Id="rId'+id+'" Type="'+NS+'officeDocument/2006/relationships/worksheet" Target="/'+part+'"/></'+p+'Relationships>'))
  const types_=parts.get('[Content_Types].xml');parts.put('[Content_Types].xml',types_.replace(/<\/((?:[\w.-]+:)?)Types>\s*$/,(_,p)=>'<'+p+'Override PartName="/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></'+p+'Types>'))
  const sid=Math.max(0,...[...xml.matchAll(/\ssheetId\s*=\s*"(\d+)"/g)].map(m=>+m[1]))+1
  xml=xml.replace(/<\/((?:[\w.-]+:)?)sheets>/,(_,p)=>'<'+p+'sheet xmlns:r="'+NS+'officeDocument/2006/relationships" name="'+esc(title)+'" sheetId="'+sid+'" r:id="rId'+id+'"/></'+p+'sheets>')
  const s={name:title,part,pre:'',gone:[],rows:new Map(),groups:new Map(),merges:[],cols:0,fresh:true,head:XML+'<worksheet xmlns="'+NS+'spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">'+(columns.length?'<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>':'')+'</sheetView></sheetViews>',tail:'<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" fitToHeight="0"/></worksheet>'}
  book.sheets.push(s)
  sheetXml=parts.get(styles);const font=append('fonts',p=>{const f=[...sheetXml.matchAll(tag(p+'font'))][0];return '<'+p+'font><'+p+'b/>'+(f?.[3]||'').replace(new RegExp('<'+p+'b(?=[\\s/>])[^>]*>','g'),'')+'</'+p+'font>'}),fill=append('fills',p=>'<'+p+'fill><'+p+'patternFill patternType="solid"><'+p+'fgColor rgb="FFEEF2F6"/><'+p+'bgColor indexed="64"/></'+p+'patternFill></'+p+'fill>'),edge=append('borders',p=>'<'+p+'border>'+['left','right','top','bottom'].map(e=>'<'+p+e+' style="thin"><'+p+'color rgb="FFD5DBE1"/></'+p+e+'>').join('')+'<'+p+'diagonal/></'+p+'border>');parts.put(styles,sheetXml)
  const box={borderId:edge,applyBorder:'1'},wide=[]
  const put=(r,c,v,style)=>{set(s,r,c,v,{quiet:true});const cell=get(s,r,c);cell.s=style||(cell.s?styled(cell.s,null,box):styled('0',null,box));dirty(cell);wide[c]=Math.max(wide[c]||8,Math.min(48,[...String(v??'')].reduce((n,x)=>n+(x.codePointAt(0)>0x2e7f?2:1),2)))}
  columns.forEach((c,i)=>put(0,i,c,styled('0',null,{...box,fontId:font,fillId:fill,applyFont:'1',applyFill:'1'})))
  rows.forEach((row,i)=>row.forEach((v,c)=>{const t=types[c];put(i+(columns.length?1:0),c,v,'');if(FORMAT[t]&&t!=='number'&&t!=='text'){const cell=get(s,i+(columns.length?1:0),c);cell.s=styled(cell.s,t)}}))
  if(wide.length)s.head+='<cols>'+wide.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols>'
  return s
 }
 // ---- working out again ----
 // Only what depends on a changed cell is worked out; every other value stays as Excel left it.
 function recalc(open=null,most=1/0){
  const homes=new Map(worksheets().map(s=>[s.name.toLowerCase(),load(s)])),sizes=new Map(),spots=new Map(),results=[]
  const sheetOf=n=>homes.get(String(n).toLowerCase())
  for(const s of homes.values()){sizes.set(s,{rows:last(s),cols:s.cols});const m=new Map();for(const r of [...s.rows.values()].sort((a,b)=>a.r-b.r))for(const c of r.cells.values())if(c.f||c.hot){if(!m.has(c.c))m.set(c.c,[]);m.get(c.c).push(c)}spots.set(s,m)}
  const changed=[...spots.values()].some(m=>[...m.values()].some(l=>l.some(c=>c.hot)))||[...homes.values()].some(s=>s.gone.length)
  const anyHot=(home,l,at,deep=0)=>{
   const {rects,names,tables,any}=looksAt(l);if(any)return changed
   for(const t of tables){const q=tableArea(t,home.name,at?.row.r,at?.c);if(!q)return changed;rects.push({...q,whole:true})}
   for(const q of rects){
    const s=sheetOf(q.sheet||home.name);if(!s)continue
    // A row that was taken out leaves no trace in 「F:F」, in a name or in a table, but their sum is another one now.
    if((q.whole||deep)&&s.gone.some(g=>g.at>=q.r1&&g.at<=q.r2+1&&[...g.cols].some(c=>c>=q.c1&&c<=q.c2)))return true
    for(const [c,col] of spots.get(s)){
     if(c<q.c1||c>q.c2)continue
     let a=0,b=col.length;while(a<b){const m=a+b>>1;if(col[m].row.r<q.r1)a=m+1;else b=m}
     for(;a<col.length&&col[a].row.r<=q.r2;a++)if(col[a].hot||col[a].f&&stale(s,col[a]))return true
    }
   }
   return deep<8&&names.some(n=>{const t=nameOf(n,home.name);return t?anyHot(home,t,at,deep+1):false})
  }
  const stale=(s,c)=>{if(c.stale!==undefined)return c.stale===true;c.stale='?';const l=listOf(s,c);return c.stale=!!c.hot||(l?anyHot(s,l,c):changed&&!!c.f)}
  let spent=0;const env={today:book.day,spend(n){spent+=n;if(spent>most)fail('这个文件里的公式太多')},size:n=>{const s=sheetOf(n);return s?sizes.get(s):null},name:(n,home)=>{const l=nameOf(n,home);return l&&parse(l)},table:(t,at)=>tableArea(t,at.sheet,at.r,at.c),about:(n,r,c)=>{const s=sheetOf(n),row=s.rows.get(r),f=row?.hidden&&/<(?:[\w.-]+:)?filterColumn[\s>]/.test(s.tail)?area(attr(tag('(?:[\\w.-]+:)?autoFilter','').exec(s.tail)?.[2]||'','ref')||''):null;return {hidden:row?.hidden,filtered:!!f&&r>f.r1&&r<=f.r2,sub:/\bSUBTOTAL\(/i.test(formula(s,row?.cells.get(c)))}},
   cell(n,r,c){const s=sheetOf(n),x=get(s,r,c);if(!x)return null;if(x.f&&(stale(s,x)||x.unknown||own(x)===undefined||x.v===undefined&&x.t!=='str'&&x.val===null))result(s,x);return own(x)}}
  function result(s,c){
   if(c.done){if(c.unsure)throw new Unsure(c.unsure);return}
   if(c.busy)throw new Unsure('循环引用')
   c.busy=true;c.before='val' in c&&c.val===undefined?undefined:own(c)
   try{const l=listOf(s,c);if(!l)throw new Unsure(c.f.kind==='dataTable'?'模拟运算表':'公式里的写法');if(book.d1904&&l.some(t=>t.k==='fn'&&/^(?:DATE|YEAR|MONTH|DAY|TODAY|EOMONTH|EDATE|TEXT)$/i.test(t.t)))throw new Unsure('从 1904 年算起的日期');if(c.f.kind==='array'&&c.f.ref?.includes(':'))throw new Unsure('一整片的数组公式');c.val=work(parse(l),env,{sheet:s.name,array:c.f.kind==='array',r:c.row.r,c:c.c})}
   catch(e){if(!(e instanceof Unsure||e instanceof RangeError)){c.busy=false;throw e}c.unsure=e instanceof RangeError?'一环套一环太长的公式':e.message;c.val=undefined}
   // The amount was given together with its number and price: the formula stays when it says the same.
   if(c.given!==undefined&&!(typeof c.val==='number'&&Math.abs(c.val-c.given)<.005)){c.val=c.given;c.f=null;c.unsure=undefined}
   c.done=true;c.busy=false;results.push([s,c]);if(c.unsure)throw new Unsure(c.unsure)
  }
  for(const s of homes.values())for(const row of [...s.rows.values()].sort((a,b)=>a.r-b.r))for(const c of row.cells.values())if(c.f&&stale(s,c)&&!c.done)try{result(s,c)}catch(e){if(!(e instanceof Unsure))throw e}
  if(open){for(const [,c] of results)if(open.has(c)){dirty(c);if(c.unsure){c.val=null;c.unknown=true}}else if(c.unsure){const {val,...as}=c;c.val=own(as)}return}
  for(const [s,c] of results){
   const same=!c.unsure&&(c.before===c.val||typeof c.val==='number'&&typeof c.before==='number'&&Number(c.val.toPrecision(12))===Number(c.before.toPrecision(12))||c.val instanceof Bad&&c.before instanceof Bad&&c.val.e===c.before.e)
   if(same){if(c.raw)c.val=c.before;continue}
   dirty(c);if(c.unsure){book.unsure.push({sheet:s,cell:c,why:c.unsure});if(c.f?.kind==='array'&&c.f.ref)eachIn(area(c.f.ref),(r,k)=>{const x=get(s,r,k);if(x&&x!==c&&!x.f){x.val=null;dirty(x)}})}
   if(!byCell.has(c)&&c.row.was>=0)note(s,c,{text:c.before===undefined?'':(v=>{c.val=c.before;const t=seen(c);c.val=v;return t})(c.val),formula:formula(s,c)})
  }
 }
 // Some programs write formulas without their results, or with 0 as a placeholder, and leave the work to Excel. What they
 // come to is worked out before anything is changed; otherwise a new total would be made of these zeros.
 function settle(only=null,most=1/0){
  const late=/^(?:1|true)$/i.test(attr(tag('(?:[\\w.-]+:)?calcPr','').exec(xml)?.[2]||'','fullCalcOnLoad')||''),empty=c=>c.f&&c.t!=='str'&&c.t!=='s'&&(c.v===undefined||late&&own(c)===0)
  if(!late&&only&&![...only.rows.values()].some(r=>[...r.cells.values()].some(empty)))return
  const open=new Set();for(const s of worksheets()){load(s);for(const r of s.rows.values())for(const c of r.cells.values())if(empty(c)){open.add(c);c.hot=true}}
  if(!open.size)return 0
  recalc(open,most);for(const s of worksheets())for(const r of s.rows.values())for(const c of r.cells.values()){delete c.hot;delete c.stale;delete c.done;delete c.busy;delete c.before;delete c.unsure}
  return open.size
 }
 const eachIn=(a,f)=>{if(a)for(let r=a.r1;r<=a.r2;r++)for(let c=a.c1;c<=a.c2;c++)f(r,c)}
 // ---- writing ----
 function cellXml(p,c){
  const at=place(c.row.r,c.c)
  if(c.raw)return c.row.r===c.row.was?c.raw:c.raw.replace(/^(<[\w.:-]+)([^>]*?)(\/?>)/,(_,n,a,z)=>n+' '+setAttr(a,'r',at).trim()+z)
  const v=own(c),f=c.f?'<'+p+'f'+(c.f.kind==='array'?' t="array" ref="'+(c.f.ref?.includes(':')?c.f.ref:at)+'"':c.f.kind==='shared'?c.f.attrs:'')+(c.f.kind==='shared'&&!c.f.text?'/>':'>'+esc(c.f.text)+'</'+p+'f>'):''
  const [t,x]=v===null||v===undefined?['','']:typeof v==='number'?['','<'+p+'v>'+v+'</'+p+'v>']:typeof v==='boolean'?['b','<'+p+'v>'+(v?1:0)+'</'+p+'v>']:v instanceof Bad?['e','<'+p+'v>'+v.e+'</'+p+'v>']:f?['str','<'+p+'v>'+esc(v)+'</'+p+'v>']:['inlineStr','<'+p+'is>'+(c.is??'<'+p+'t'+(/^\s|\s$|\n/.test(v)?' xml:space="preserve"':'')+'>'+esc(v.replace(/_(?=x[0-9A-Fa-f]{4}_)/g,'_x005F_'))+'</'+p+'t>')+'</'+p+'is>']
  return '<'+p+'c r="'+at+'"'+(c.s?' s="'+c.s+'"':'')+(t?' t="'+t+'"':'')+(f||x?'>'+f+x+'</'+p+'c>':'/>')
 }
 const rowXml=(p,row)=>row.raw&&!row.dirty&&row.r===row.was?row.raw:'<'+p+'row '+(setAttr(noAttr(row.attrs,'spans'),'r',row.r+1)).trim()+(row.cells.size?'>'+[...row.cells.values()].sort((a,b)=>a.c-b.c).map(c=>cellXml(p,c)).join('')+'</'+p+'row>':'/>')
 function save(){
  recalc()
  for(const s of worksheets()){
   if(!s.rows||!s.fresh&&!s.mergesMoved&&![...s.rows.values()].some(r=>r.dirty))continue
   const p=s.pre,rows=[...s.rows.values()].sort((a,b)=>a.r-b.r)
   let tail=s.tail,head=s.head;if(s.mergesMoved){const m=s.merges.length?'<'+p+'mergeCells count="'+s.merges.length+'">'+s.merges.map(m=>'<'+p+'mergeCell ref="'+areaText(m)+'"/>').join('')+'</'+p+'mergeCells>':'',re=tag(p+'mergeCells','');tail=re.test(tail)?tail.replace(re,()=>m):tail}
   const full=rows.filter(r=>r.cells.size),box=full.length?{r1:full[0].r,r2:full.at(-1).r,c1:Math.min(...full.map(r=>Math.min(...r.cells.keys()))),c2:Math.max(...full.map(r=>Math.max(...r.cells.keys())))}:null
   if(box)head=head.replace(new RegExp('(<'+p+'dimension\\s[^>]*?ref=")[^"]*"'),(_,b)=>b+areaText(box)+'"')
   parts.put(s.part,head+'<'+p+'sheetData>'+rows.map(r=>rowXml(p,r)).join('')+'</'+p+'sheetData>'+tail)
  }
  // The order in which Excel last worked things out names cells that may be gone; it makes a new one by itself.
  const chain=related(zip,relations(zip,main),'calcChain','xl/calcChain.xml')
  if(book.structure&&chain&&parts.has(chain)){const relPart=main.replace(/([^/]+)$/,'_rels/$1.rels');parts.drop(chain);parts.put(relPart,parts.get(relPart).replace(tag('(?:[\\w.-]+:)?Relationship'),(m,t,a)=>/\/calcChain$/.test(attr(a,'Type')||'')?'':m));parts.put('[Content_Types].xml',parts.get('[Content_Types].xml').replace(tag('(?:[\\w.-]+:)?Override'),(m,t,a)=>(attr(a,'PartName')||'').toLowerCase()==='/'+chain.toLowerCase()?'':m))}
  if(book.unsure.length){
   const re=tag('(?:[\\w.-]+:)?calcPr','')
   if(re.test(xml))xml=xml.replace(re,(m,t,a)=>'<'+t+setAttr(a,'fullCalcOnLoad','1')+'/>')
   else xml=xml.replace(/(<\/((?:[\w.-]+:)?)sheets>(?:\s*<\2(?:functionGroups|externalReferences|definedNames)(?=[\s/>])(?:[^>"]|"[^"]*")*(?:\/>|>[^]*?<\/\2(?:functionGroups|externalReferences|definedNames)>))*)/,(_,a,p)=>a+'<'+p+'calcPr calcId="0" fullCalcOnLoad="1"/>')
  }
  if(xml!==parts.get(main))parts.put(main,xml)
  return parts.save()
 }
 const sheet=(name='')=>{const all=worksheets(),t=String(name??'').trim();if(!t)return load(all.find(s=>!s.hidden)||all[0]);const s=all.find(s=>s.name===t)||all.find(s=>plain(s.name)===plain(t))||all[+t-1]||(l=>l.length===1?l[0]:null)(all.filter(s=>plain(s.name).includes(plain(t))));need(s,'没有叫「'+cut(t,30)+'」的表，有：'+all.map(s=>s.name).join('、'));return load(s)}
 return Object.assign(book,{sheet,names:()=>worksheets().map(s=>s.name),get,own,seen,formula:(s,c)=>formula(s,c),set,insertRows,deleteRows,addSheet,save,last,log,reword:(s,c,l)=>{alone(s,c);c.f={...c.f,text:join(l),list:l};c.hot=true;dirty(c)},list:listOf,rich:(s,c)=>c.t==='s'&&c.raw?richOf(+c.v):c.is,note,dirty,settle,
  amount:v=>{if(typeof v==='number')return v;const m=typeof v==='string'&&AMOUNT.exec(v.normalize('NFKC').trim());return m&&!m[3]?Number((m[1]+m[2]).replace(/,/g,'')):null}})
 // The text of a cell with its own bold and coloured pieces, when it has any.
 function richOf(i){book.raws||=strings?[...parts.get(strings).matchAll(tag('(?:[\\w.-]+:)?si'))].map(m=>m[3]||''):[];const x=book.raws[i]||'';return /<(?:[\w.-]+:)?r(?=[\s>])/.test(x)?x:null}
}
// The same workbook with the results its writer left out, or null when none are missing. A file of strangers gets only so
// much time for it: a small one is read while everybody waits, a big one in a thread of its own.
export function settled(bytes){const book=openBook(bytes);return book.settle(null,bytes.length<65536?5e6:5e7)?book.save():null}
// ---------- finding a place by its words ----------
const isText=v=>typeof v==='string'&&v.trim()!==''
const words=(book,s,row)=>[...row.cells.values()].sort((a,b)=>a.c-b.c).map(c=>[c,book.own(c)]).filter(([,v])=>isText(v))
// The row a number or a name means. A name has to fit one row only; which ones it could be is said otherwise.
export function rowOf(book,s,want,what='行'){
 if(typeof want==='number'||/^\s*第?\s*\d+\s*行?\s*$/.test(String(want))){const n=Number(String(want).replace(/\D/g,''));need(n>0&&n<=1048576,what+'写第几行，从 1 开始')
  // 「1001」 may be the number of an item instead of a line far below the table.
  if(n>book.last(s)&&typeof want==='string'){const t=String(want).trim(),l=[...s.rows.values()].filter(r=>[...r.cells.values()].some(c=>!c.f&&String(book.seen(c)).trim()===t));if(l.length===1)return l[0].r;need(!l.length,'「'+t+'」在「'+s.name+'」里有好几行：'+l.slice(0,8).map(r=>'第 '+(r.r+1)+' 行').join('、')+'。写行号')}
  return n-1}
 const k=plain(want);need(k,'没有写是哪一行');const rows=[...s.rows.values()].sort((a,b)=>a.r-b.r)
 let hits=rows.filter(r=>words(book,s,r).some(([,v])=>plain(v)===k));if(!hits.length)hits=rows.filter(r=>words(book,s,r).some(([,v])=>plain(v).includes(k)))
 // A result that happens to read the same (「最贵的一项：一体灶」) is not the line of that item.
 if(hits.length>1){const typed=hits.filter(r=>words(book,s,r).some(([c,v])=>!c.f&&plain(v)===k));if(typed.length===1)hits=typed}
 if(hits.length===1)return hits[0].r
 fail(hits.length?'「'+cut(want,30)+'」在「'+s.name+'」里有好几行：'+hits.slice(0,8).map(r=>'第 '+(r.r+1)+' 行（'+cut(words(book,s,r).map(x=>x[1]).join(' '),30)+'）').join('、')+'。写行号':'「'+s.name+'」里没有「'+cut(want,30)+'」这一行。先读一遍，看清有哪些行')
}
const LETTER=/^[A-Za-z]{1,3}$/
export function columnOf(book,s,want,row){
 const t=String(want??'').trim(),k=plain(t);need(k,'没有写是哪一列')
 // The nearest heading above the row counts: one sheet may hold several tables below each other.
 for(const exact of [true,false])for(let r=row;r>=0;r--){const w=s.rows.get(r);if(!w)continue;const hits=words(book,s,w).filter(([,v])=>exact?plain(v)===k:k.length>1&&plain(v).includes(k)&&[...v].length<=k.length+12);if(hits.length===1)return hits[0][0].c;if(hits.length>1&&r<row)fail('「'+cut(t,20)+'」对得上好几列：'+hits.map(([c,v])=>letters(c.c)+' 列（'+cut(v,16)+'）').join('、')+'。写列的字母')}
 if(LETTER.test(t))return column(t)
 const head=[...s.rows.values()].filter(w=>w.r<row).sort((a,b)=>words(book,s,b).length-words(book,s,a).length)[0]
 return fail('「'+s.name+'」里没有「'+cut(t,20)+'」这一列'+(head?'，第 '+(head.r+1)+' 行写的是：'+words(book,s,head).map(([c,v])=>letters(c.c)+' '+cut(v,12)).join('、'):''))
}
// What a cell is about, for the boss and for the model: 「一体灶 · 单价」.
// `heads` keeps, per sheet and column, the rows that look like headings, so a long list is not searched again per cell.
function about(book,s,cell,heads){
 if(!heads.has(s)){const m=new Map();for(const row of [...s.rows.values()].sort((a,b)=>b.r-a.r)){const w=words(book,s,row);if(w.length>=3)for(const [c,v] of w){if(!m.has(c.c))m.set(c.c,[]);m.get(c.c).push([row.r,v])}}heads.set(s,m)}
 const w=words(book,s,cell.row).filter(([c,v])=>c!==cell&&[...v].length<=40),row=w.length?cut(w[0][1],20):'',l=heads.get(s).get(cell.c)||[];let a=0,b=l.length;while(a<b){const m=a+b>>1;if(l[m][0]<cell.row.r)b=m;else a=m+1}
 const col=l[a]?cut(l[a][1],12):''
 return [row,col].filter(Boolean).join(' · ')
}
// ---------- the edits ----------
// Numbered lines (1, 2, 3 …) go on counting when a row comes in or goes out.
function counted(book,s,at,n,made){
 const head=c=>{for(let r=at-1;r>=0;r--){const x=book.get(s,r,c),v=x&&book.own(x);if(isText(v))return /^(?:序号?|编号|项次|项号|行号|期次|期号|顺序号?|no\.?|#)$/i.test(plain(v))}return false}
 for(let c=0;c<Math.min(s.cols,4);c++){
  if(!head(c))continue
  const num=r=>{const x=book.get(s,r,c);return x&&!x.f&&Number.isInteger(book.own(x))?book.own(x):null}
  let k=num(at-1)??0;if(made)for(const r of made)if(num(r)===null||num(r)<=k)book.set(s,r,c,++k,{quiet:true});else k=num(r)
  for(let r=made?at+n:at,old=made?k-made.length:k+n;num(r)!==null&&num(r)===++old;r++)book.set(s,r,c,++k,{quiet:true})
  return true
 }
}
// A heading, of the table or of one part of it: words only, and the row below it has figures and is no total.
const isHead=(book,s,r)=>{const l=[...(s.rows.get(r)?.cells.values()||[])],n=[...(s.rows.get(r+1)?.cells.values()||[])];return l.some(c=>isText(book.own(c)))&&l.every(c=>!c.f&&typeof book.own(c)!=='number')&&n.some(c=>c.f||typeof book.own(c)==='number')&&!isSum(book,s,r+1)}
const isSum=(book,s,r)=>{const w=s.rows.get(r);return !!w&&words(book,s,w).map(([,v])=>v.replace(/\s/g,'')).some(v=>[...v].length<=12&&/合计|小计|总计|共计|总价|总额/.test(v))&&[...w.cells.values()].some(c=>c.f||typeof book.own(c)==='number')}
const DO={
 set(book,s,e,say){
  if(e.cells){for(const [at,v] of Object.entries(e.cells)){const p=spot(at);need(p,'「'+cut(at,20)+'」不是格子的位置，写成 F7 这样');book.set(s,p.r,p.c,v,{format:e.format})}return}
  need(e.row!==undefined&&e.column!==undefined,'写清楚改哪一格：cells 写 {"F7":4200}，或者 row 写那一行的名字、column 写列名');need('value' in e,'没有写改成什么（value）')
  const r=rowOf(book,s,e.row);book.set(s,r,columnOf(book,s,e.column,r-1),e.value,{format:e.format})
 },
 replace(book,s,e,say){
  const old=String(e.old??''),neu=String(e.new??'');need(old,'没有写要换掉的字（old）');let n=0
  for(const t of e.sheet?[s]:book.names().map(x=>book.sheet(x)))for(const row of t.rows.values())for(const c of row.cells.values()){
   if(c.f){   // the word a formula looks for: 「SUMIF(…,"一体灶",…)」
    const l=book.list(t,c),said=k=>k.t.slice(1,-1).replaceAll('""','"');if(!l?.some(k=>k.k==='str'&&said(k).includes(old)))continue
    const from={text:book.seen(c),formula:book.formula(t,c)};book.reword(t,c,l.map(k=>k.k==='str'&&said(k).includes(old)?{...k,t:'"'+said(k).split(old).join(neu).replaceAll('"','""')+'"'}:k));book.note(t,c,from);n++;continue
   }
   const v=book.own(c);if(typeof v==='number'&&book.amount(old)===v&&book.amount(neu)!==null){book.set(t,c.row.r,c.c,book.amount(neu));n++;continue}
   if(typeof v!=='string'||!v.includes(old))continue
   const rich=book.rich(t,c),from={text:v,formula:''},is=rich?swapRuns(rich,old,neu):null;book.set(t,c.row.r,c.c,v.split(old).join(neu),{format:/^\s*[=＝]/.test(v)?'text':'',quiet:true});if(is)c.is=is;book.note(t,c,from);n++
  }
  need(n,'「'+cut(old,40)+'」在表里找不到，要一字不差。先读一遍看原文');say.push('「'+cut(old,24)+'」换成「'+cut(neu,24)+'」，'+n+' 处')
 },
 insert_row(book,s,e,say,full=false){
  const n=Math.max(1,Math.floor(Number(e.count)||(Array.isArray(e.rows)?e.rows.length:1)));need(n<=20000,'一次最多加 20000 行');need(e.after!==undefined||e.before!==undefined,'没有写加在哪一行后面（after）')
  const after=e.after!==undefined?rowOf(book,s,e.after,'after'):rowOf(book,s,e.before,'before')-1,at=after+1,odd=r=>r<0||!s.rows.get(r)?.cells.size||isHead(book,s,r)||isSum(book,s,r),like=e.like!==undefined?rowOf(book,s,e.like,'like'):!odd(after)?after:!odd(at)&&(e.after===undefined||isHead(book,s,after)||after<0)?at:after>=0&&!isHead(book,s,after)?after:at,bare=!full&&e.like===undefined&&odd(like)
  const lines=Array.isArray(e.rows)?e.rows:e.values?[e.values]:[],from=s.rows.get(like)&&words(book,s,s.rows.get(like))[0]?.[1],made=book.insertRows(s,at,n,like,{full,bare}),top=at-1
  lines.slice(0,n).forEach((v,i)=>{for(const [k,x] of Array.isArray(v)?v.map((x,c)=>[letters(c),x]):Object.entries(v)){if(Array.isArray(v)&&(x===null||x===''||x===undefined))continue;const c=Array.isArray(v)?column(k):columnOf(book,s,k,top),cell=book.get(s,made[i],c),sum=cell?.f&&!e.format?book.amount(x):null;if(sum!==null)cell.given=sum;else book.set(s,made[i],c,x,{format:e.format})}})
  const on=counted(book,s,at,n,made);for(const r of made)book.fresh.push({s,row:s.rows.get(r),like:s.rows.get(like>=at?like+n:like)})
  say.push('在「'+s.name+'」第 '+at+' 行后面加了 '+n+' 行，'+(bare?'样子照':'样子和公式照')+(from?'「'+cut(from,20)+'」那一行':'旁边那一行')+(on?'，序号接着排':''));for(const r of made)for(const c of s.rows.get(r).cells.values())if(c.f||book.own(c)!==null)book.note(s,c,{text:'',formula:'',fresh:true})
 },
 copy_row(book,s,e,say){need(e.row!==undefined,'没有写要照抄哪一行（row）');const r=rowOf(book,s,e.row);DO.insert_row(book,s,{...e,like:r+1,after:e.after??r+1},say,true)},
 delete_row(book,s,e,say){
  need(e.row!==undefined,'没有写删哪一行（row）');const a=rowOf(book,s,e.row),b=e.to!==undefined?rowOf(book,s,e.to,'to'):a+Math.max(1,Math.floor(Number(e.count)||1))-1;need(b>=a,'to 要在 row 后面')
  const text=[];for(let r=a;r<=b&&text.length<8;r++){const w=s.rows.get(r);if(w)text.push('第 '+(r+1)+' 行 '+cut([...w.cells.values()].sort((x,y)=>x.c-y.c).map(c=>book.seen(c)).filter(v=>v!=='').join(' | '),80))}
  book.deleteRows(s,a,b-a+1);counted(book,s,a,b-a+1,null);say.push('从「'+s.name+'」删掉 '+(b-a+1)+' 行：'+text.join('；'))
 },
 add_sheet(book,s,e,say){need(e.name,'没有写新表叫什么（name）');need(e.rows?.length||e.columns?.length,'新表没有写内容（columns 和 rows）');const rows=(e.rows||[]).map(r=>Array.isArray(r)?r:(e.columns||[]).map(c=>r?.[c]??'')),t=book.addSheet(e.name,{columns:e.columns||[],rows,types:e.types||[]});say.push('加了一张表「'+t.name+'」，'+rows.length+' 行')}
}
// Words inside pieces with their own look: the first piece takes the new words, the others give up theirs.
export function swapRuns(xml,old,neu,name='(?:[\\w.-]+:)?t'){
 const spots=[],re=tag(name);let text='';for(const m of xml.matchAll(re)){const t=decodeRefs(m[3]||'');spots.push({at:m.index,raw:m[0],tag:m[1],attrs:m[2],t,n:t.length,from:text.length});text+=t}
 const hits=[];for(let i=text.indexOf(old);i>=0;i=text.indexOf(old,i+old.length))hits.push(i);if(!hits.length)return null
 for(const h of hits.reverse()){let left=neu,open=true;for(const p of spots){const a=Math.max(h,p.from)-p.from,b=Math.min(h+old.length,p.from+p.n)-p.from;if(b<=a)continue;p.t=p.t.slice(0,a)+(open?left:'')+p.t.slice(b);open=false}}
 let out='',i=0;for(const p of spots){out+=xml.slice(i,p.at)+'<'+p.tag+(/^\s|\s$/.test(p.t)?setAttr(p.attrs,'xml:space','preserve'):p.attrs)+'>'+esc(p.t)+'</'+p.tag+'>';i=p.at+p.raw.length}
 return out+xml.slice(i)
}
const today=day=>/^\d{4}-\d\d-\d\d$/.test(day||'')?Date.parse(day+'T00:00:00Z')/864e5+25569:null
// The one door for changing a workbook. edits: [{do,sheet,…}], carried out in the order given.
// → {bytes, did:[…], changes:[{sheet,at,about,from,to,formula}], unsure:[{sheet,at,why}], notes}
export function editSheets(bytes,edits,{day=''}={}){
 const book=openBook(bytes),did=[];book.day=today(day);book.settle()
 edits.forEach((e,i)=>{const f=Object.hasOwn(DO,e.do||'set')?DO[e.do||'set']:null;try{need(f,'表格里没有「'+cut(e.do,20)+'」这种改法');f(book,book.sheet(e.do==='add_sheet'?'':e.sheet),e,did)}catch(x){if(x.constructor===Error&&edits.length>1)x.message='第 '+(i+1)+' 处：'+x.message;throw x}})
 const out=book.save(),many=book.names().length>1,heads=new Map()
 const changes=book.log.map(({sheet:s,cell:c,from})=>({sheet:many?s.name:'',at:place(c.row.r,c.c),about:about(book,s,c,heads),from:from.text,to:c.unsure?'（打开时再算）':book.seen(c),...(c.f?{formula:'='+book.formula(s,c)}:{}),...(from.fresh?{fresh:true}:{})})).filter(x=>x.from!==x.to||x.formula)
 const notes=[];if(book.parts.zip.names().some(n=>/^xl\/pivottables\//.test(n)))notes.push('表里有透视表，打开后要点一下「刷新」，数才会跟着变')
 // Sums written out cell by cell that count the line beside a new one and not the new one.
 const left=new Map();for(const {s,row,like} of book.fresh)for(const [k,c] of row.cells)if(like&&(c.f||typeof book.own(c)==='number'))for(const w of s.rows.values())if(w!==row&&w!==like)for(const x of w.cells.values()){const l=x.f&&book.list(s,x);if(l&&plusRuns(l).some(run=>!l[run[0]].sheet&&l[run[0]].a.c===k&&run.some(i=>l[i].a.r===like.r)&&!run.some(i=>l[i].a.r===row.r)))left.set(x,[s,[...left.get(x)?.[1]||[],row.r+1]])}
 for(const [x,[s,rows]] of left)notes.push((many?s.name+' ':'')+place(x.row.r,x.c)+' 的公式 ='+cut(book.formula(s,x),80)+' 是一格一格加的，新加的第 '+[...new Set(rows)].join('、')+' 行没有算进去。要算进去就把公式也改了')
 const words=book.log.filter(({cell:c})=>c.words&&!c.f&&typeof book.own(c)==='string');if(words.length)notes.push(words.slice(0,8).map(({sheet:s,cell:c})=>(many?s.name+' ':'')+place(c.row.r,c.c)+'「'+cut(book.own(c),12)+'」').join('、')+' 填的是字，不是数，合计不会算它。要算进去就只写数')
 const hurt=changes.filter(c=>c.to==='#REF!'&&c.from!=='#REF!');if(hurt.length)notes.push('删掉的行别处还在用，'+hurt.slice(0,12).map(c=>(c.sheet?c.sheet+' ':'')+c.at).join('、')+(hurt.length>12?' 等 '+hurt.length+' 格':'')+' 现在显示 #REF!。先把最前面那一格的公式改对，再交给老板')
 const stuck=[...book.lost].filter(c=>c.f);if(stuck.length)notes.push(stuck.slice(0,8).map(c=>place(c.row.r,c.c)+'（'+cut(c.f.text,40)+'）').join('、')+' 的公式这里看不懂，加减行以后里面写的位置没有跟着改，要核对一遍')
 return {bytes:out,did,changes,unsure:book.unsure.map(x=>({sheet:x.sheet.name,at:place(x.cell.row.r,x.cell.c),why:x.why})),notes}
}
// ---------- reading with addresses ----------
// Every filled cell with its address, its value and the formula behind it. rows: [{n, cells:[{at,value,formula?}]}]
export function readCells(bytes,{sheet=''}={}){
 const book=openBook(bytes),s=book.sheet(sheet);book.settle(s)
 const rows=[...s.rows.values()].sort((a,b)=>a.r-b.r).map(r=>({n:r.r+1,...(r.hidden?{hidden:true}:{}),cells:[...r.cells.values()].sort((a,b)=>a.c-b.c).map(c=>({at:place(r.r,c.c),value:book.seen(c),...(c.f?{formula:'='+book.formula(s,c)}:{})})).filter(c=>c.value!==''||c.formula)})).filter(r=>r.cells.length)
 return {name:s.name,sheets:book.names(),rows,merged:s.merges.map(areaText)}
}
// ---------- tables written here ----------
const WHOLE=/^(?:SUM|AVERAGE|MIN|MAX|COUNT|COUNTA|PRODUCT|COUNTIF|SUMIF|SUMIFS|COUNTIFS|AVERAGEIF|SUMPRODUCT|SUBTOTAL)$/i
// 「=[数量]*[单价]」 and 「=SUM([金额])」: a column by its name. Alone it is the cell in the same row, inside SUM and its
// relatives it is all rows above.
function byName(text,names,row){
 const open=[];let out='',i=0
 for(const m of text.matchAll(/"(?:[^"]|"")*"|([\p{L}_][\p{L}\p{N}_.]*)?(\()|(\))|(?<![\p{L}\p{N}_])\[([^[\]]+)\]/gu)){
  if(m[2])open.push(m[1]||'(');else if(m[3])open.pop()
  else if(m[4]!==undefined){const c=names.findIndex(n=>plain(n)===plain(m[4]));need(c>=0,'公式里的「'+cut(m[4],20)+'」不是列名，有：'+names.join('、'));const L=letters(c);out+=text.slice(i,m.index)+(WHOLE.test(open.at(-1)||'')?L+'2:'+L+Math.max(2,row):L+(row+1));i=m.index+m[0].length}
 }
 return out+text.slice(i)
}
// sheets: [{name,columns:[{name,type}],rows}] with values like 「=C2*D2」. Row 1 is the heading, so the first row of data
// is row 2. → the same sheets with worked-out values in rows, and the formulas next to them: {F2:'C2*D2'}.
export function workOut(sheets,{day=''}={}){
 const used=new Set(),list=sheets.map(s=>({...s,name:Open.sheetTitle(s.name||'表格',used),rows:s.rows.map(r=>[...r]),formulas:{}})),of=n=>list.find(s=>s.name.toLowerCase()===String(n).toLowerCase())||list[sheets.findIndex(s=>String(s.name).toLowerCase()===String(n).toLowerCase())],unsure=[]
 const cells=new Map(list.map(s=>[s,new Map()]))
 for(const [k,s] of list.entries())for(const [y,r] of s.rows.entries())for(const [x,v] of r.entries()){
  if(typeof v!=='string'||!/^\s*[=＝]\s*[^\s=]/.test(v))continue
  const w=(()=>{try{return written(byName(v.trim().replace(/^[=＝]/,'='),s.columns.map(c=>c.name),y+1))}catch(e){e.message=(list.length>1?'「'+s.name+'」':'')+'第 '+(y+1)+' 行「'+cut(s.columns[x]?.name,16)+'」：'+e.message;throw e}})()
  // A sheet may have got another name on its way into the file.
  const l=w.list.map(t=>{const to=t.sheet&&of(t.sheet);return to&&to.name!==t.sheet?{...t,sheet:to.name,t:"'"+to.name.replaceAll("'","''")+"'!"+t.t.slice(t.q.length)}:t});cells.get(s).set(y+','+x,{list:l});s.formulas[place(y+1,x)]=join(l)
 }
 const raw=(s,r,c)=>{if(r<1)return s.columns[c]?.name||null;const o=Open.cellOut(s.rows[r-1]?.[c],s.columns[c]?.type);return o.n??o.t??null}
 const env={today:today(day),size:n=>{const s=of(n);return s?{rows:s.rows.length+1,cols:s.columns.length}:null},name:()=>null,about:(n,r,c)=>({sub:/\bSUBTOTAL\(/i.test(of(n).formulas[place(r,c)]||'')}),cell(n,r,c){const s=of(n),f=cells.get(s).get((r-1)+','+c);return f?value(s,f,r,c):raw(s,r,c)}}
 const value=(s,f,r,c)=>{if(f.why)throw new Unsure(f.why);if('val' in f)return f.val;if(f.busy)throw new Unsure('循环引用');f.busy=true;try{return f.val=work(parse(f.list),env,{sheet:s.name,r,c})}catch(e){if(!(e instanceof Unsure||e instanceof RangeError))throw e;f.why=e instanceof RangeError?'一环套一环太长的公式':e.message;throw new Unsure(f.why)}}
 for(const s of list)for(const [k,f] of cells.get(s)){
  const [y,x]=k.split(',').map(Number);let v='';try{v=value(s,f,y+1,x)}catch(e){if(!(e instanceof Unsure))throw e;unsure.push({sheet:s.name,at:place(y+1,x),why:f.why})}
  s.rows[y][x]=v
 }
 for(const s of list)for(const [k,f] of cells.get(s)){const [y,x]=k.split(',').map(Number),v=s.rows[y][x];s.rows[y][x]=v instanceof Bad?v.e:s.columns[x]?.type==='date'&&typeof v==='number'?Open.serialDate(v,{day:true},false):typeof v==='number'?Number(v.toPrecision(15)):v}
 return {sheets:list,unsure}
}
