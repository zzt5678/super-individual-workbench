// The formulas of a workbook: taken apart, moved along when rows move, and worked out again after a cell has changed.
// Used by sheets.mjs (editing a file) and by the tables the assistant writes. Whatever is not known here is never
// guessed: Unsure says what it was, the value is left out and Excel works it out when the file is opened.
export class Unsure extends Error{}
export class Bad{constructor(e){this.e=e}toString(){return this.e}}
const unsure=t=>{throw new Unsure(t)},bad=e=>{throw new Bad(e)}
export const letters=i=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s}
export const column=t=>{let c=0;for(const k of t.toUpperCase())c=c*26+k.charCodeAt(0)-64;return c-1}
// ---------- taking apart ----------
// A token keeps its own text, so a formula that is put together again differs only where a reference has moved.
const SHEET=String.raw`(?:'(?:[^']|'')+'|(?:\[\d+\])?[\p{L}\p{N}_.]+)!`,CELL=String.raw`\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}`,END=String.raw`(?![\p{L}\p{N}_.(!\[])`
const RULES=[
 ['ws',/\s+/yu],['str',/"(?:[^"]|"")*"/yu],['err',new RegExp('(?:'+SHEET+')?#REF!|#(?:N/A|VALUE!|DIV/0!|NAME\\?|NUM!|NULL!)','yu')],
 ['odd',new RegExp(String.raw`[\p{L}\p{N}_.]+:[\p{L}\p{N}_.]+!`+CELL+'(?::'+CELL+')?','yu')],
 ['ref',new RegExp('('+SHEET+')?(?:('+CELL+')(?::('+CELL+'))?|(\\$?[A-Za-z]{1,3}):(\\$?[A-Za-z]{1,3})|(\\$?[1-9]\\d{0,6}):(\\$?[1-9]\\d{0,6}))'+END,'yu')],
 ['num',/(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/yu],['fn',/[\p{L}_][\p{L}\p{N}_.]*(?=\s*\()/yu],
 ['odd',/(?:[\p{L}_][\p{L}\p{N}_.]*)?\[(?:[^[\]]|\[[^\]]*\])*\]/yu],['name',/(?:(?:'(?:[^']|'')+'|[\p{L}\p{N}_.]+)!)?[\p{L}_\\][\p{L}\p{N}_.\\?]*/yu],
 ['op',/<>|<=|>=|[-+*/^&=<>%(),:]/yu],['arr',/\{[^{}]*\}/yu]
]
const point=t=>{const m=/^(\$?)([A-Za-z]+)(\$?)(\d+)$/.exec(t);return {c:column(m[2]),r:+m[4]-1,ca:!!m[1],ra:!!m[3]}}
export function tokens(src){
 const out=[];let at=0
 next:while(at<src.length){
  for(const [k,re] of RULES){
   re.lastIndex=at;const m=re.exec(src);if(!m)continue
   const t={k,t:m[0]};at+=m[0].length
   if(k==='ref'){
    t.q=m[1]||'';t.sheet=t.q?t.q.slice(0,-1).replace(/^'([^]*)'$/,'$1').replaceAll("''","'"):''
    if(t.sheet.includes('['))t.k='ext';else if(t.sheet.includes(':'))t.k='odd'
    else if(m[2]){t.a=point(m[2]);t.b=m[3]?point(m[3]):null}
    else if(m[4]){t.cols=true;t.a={c:column(m[4].replace('$','')),r:0,ca:m[4][0]==='$'};t.b={c:column(m[5].replace('$','')),r:1048575,ca:m[5][0]==='$'}}
    else{t.rows=true;t.a={c:0,r:+m[6].replace('$','')-1,ra:m[6][0]==='$'};t.b={c:16383,r:+m[7].replace('$','')-1,ra:m[7][0]==='$'}}
   }
   out.push(t);continue next
  }
  unsure('公式里的「'+src.slice(at,at+12)+'」')
 }
 return out
}
const spot=(p,t)=>t.cols?(p.ca?'$':'')+letters(p.c):t.rows?(p.ra?'$':'')+(p.r+1):(p.ca?'$':'')+letters(p.c)+(p.ra?'$':'')+(p.r+1)
const refText=t=>t.q+spot(t.a,t)+(t.b?':'+spot(t.b,t):'')
export const join=l=>l.map(t=>t.t).join('')
const gone=t=>({k:'err',t:'#REF!',was:t})
// The formula as it reads in another cell, `dr` rows down and `dc` columns to the right.
export function moved(l,dr,dc=0){
 return l.map(t=>{
  if(t.k!=='ref')return t
  const go=p=>({...p,r:p.ra||t.cols?p.r:p.r+dr,c:p.ca||t.rows?p.c:p.c+dc}),v={...t,a:go(t.a),b:t.b&&go(t.b)}
  if([v.a,v.b].some(p=>p&&(p.r<0||p.c<0||p.r>1048575||p.c>16383)))return gone(t)
  v.t=refText(v);return v
 })
}
// Two formulas of one column, one in row r, the other in row q: null when they do not say the same about their own rows.
// Otherwise for every reference which of its ends goes along with the row (true) and which stays where it is (false),
// whether somebody wrote the $ or not.
export function alike(l,r,m,q){
 if(!l||l.length!==m?.length)return null
 const out=[],end=(p,o)=>!p?null:p.c!==o.c?undefined:p.r-r===o.r-q?r===q?!p.ra:true:p.r===o.r?false:undefined
 for(const [i,t] of l.entries()){
  const u=m[i];if(t.k!==u.k)return null
  if(t.k!=='ref'){if(t.t.toUpperCase()!==u.t.toUpperCase())return null;out.push(null);continue}
  if(t.q!==u.q||!t.b!==!u.b||!t.cols!==!u.cols||!t.rows!==!u.rows)return null
  const w={a:end(t.a,u.a),b:end(t.b,u.b)};if(w.a===undefined||w.b===undefined)return null;out.push(w)
 }
 return out
}
// The formula of row `from` as a row put in at `to` needs it. l: as it was, now: the same one after everything has moved,
// goes: what goes along with the row (alike).
export function repeated(l,now,goes,from,to){
 return l.map((t,i)=>{
  if(t.k!=='ref'||t.cols||now[i].k!=='ref'&&!(goes[i].a&&(!t.b||goes[i].b)))return now[i]
  const go=(p,q,k)=>p&&(k?{...p,r:p.r-from+to}:q),v={...t,a:go(t.a,now[i].a,goes[i].a),b:go(t.b,now[i].b,goes[i].b)}
  if([v.a,v.b].some(p=>p&&(p.r<0||p.r>1048575)))return gone(t)
  v.t=refText(v);return v
 })
}
// One reference of a formula, pointed at another row.
export const turned=(t,r)=>{const v={...t,a:{...t.a,r}};v.t=refText(v);return v}
// Single cells of one column added up one by one, 「=F5+F6+F7」: the places of these references, one list per sum.
export function plusRuns(l){
 const v=l.map((t,i)=>({t,i})).filter(x=>x.t.k!=='ws'),op=(t,s)=>!t||t.t.k==='op'&&s.includes(t.t.t),low=['=','<','>','<=','>=','<>','&',',','+'],out=[];let run=[]
 // What stands beside a cell must not bind stronger than the plus: 「A1+A2*2」 is no list.
 for(const [k,{t,i}] of v.entries()){
  if(t.k!=='ref'||t.b||!op(v[k-1],[...low,'('])||!op(v[k+1],[...low,')','-']))continue
  const last=run.length&&l[run.at(-1)];if(last&&v[k-2]?.i===run.at(-1)&&v[k-1].t.t==='+'&&last.a.c===t.a.c&&last.sheet===t.sheet)run.push(i);else{if(run.length>1)out.push(run);run=[i]}
 }
 if(run.length>1)out.push(run);return out
}
// Rows went in or out on `sheet`. at: first row that moves; n: how many (negative: taken out). like: the row the new
// ones were made from. A range that holds this row and ends right at the gap takes the new rows in, so a total still
// adds up everything. runs(t,i) says that this range ends in the row of its own formula and goes along with it (a
// running total): such a one stays as it is. {list, hit}: hit when what it covers changed.
export function shifted(l,{home,row=-1,sheet,at,n,like=-1,runs=t=>home===sheet&&(row===t.b.r&&!t.b.ra||row===t.a.r&&!t.a.ra)}){
 let hit=false,any=false
 const list=l.map((t,i)=>{
  if(t.k!=='ref'||t.cols||(t.sheet||home)!==sheet)return t
  let a=t.a.r,b=t.b?t.b.r:a
  if(n>0){
   const takes=t.b&&(a!==b||t.a.c===t.b.c)&&like>=a&&like<=b&&!runs(t,i)
   if(a>=at&&!(takes&&a===at))a+=n
   if(b>=at||takes&&b===at-1)b+=n
   if(b-a!==(t.b?t.b.r:t.a.r)-t.a.r)hit=true
  }else{
   const end=at-n   // rows at … end-1 are gone
   if(a>=at&&b<end){hit=any=true;return gone(t)}
   if(a>=end)a+=n;else if(a>=at){a=at;hit=true}
   if(b>=end)b+=n;else if(b>=at){b=at-1;hit=true}
   if(t.b&&b-a!==t.b.r-t.a.r)hit=true
  }
  if(a===t.a.r&&b===(t.b?t.b.r:t.a.r))return t
  any=true;const v={...t,a:{...t.a,r:a},b:t.b&&{...t.b,r:b}};v.t=refText(v);return v
 })
 return {list,hit,any}
}
// What a formula looks at: rectangles, names, tables (「订单[金额]」), and whether it may look anywhere.
export function looksAt(l){
 const rects=[],names=[],tables=[];let any=false
 for(const t of l){
  if(t.k==='ref'){const b=t.b||t.a;rects.push({sheet:t.sheet,whole:!!t.cols,r1:Math.min(t.a.r,b.r),r2:Math.max(t.a.r,b.r),c1:Math.min(t.a.c,b.c),c2:Math.max(t.a.c,b.c)})}
  else if(t.k==='name'&&!/^(?:TRUE|FALSE)$/i.test(t.t))names.push(t.t)
  else if(t.k==='odd'&&t.t.endsWith(']'))tables.push(t.t)
  else if(t.k==='odd'||t.k==='fn'&&/^(?:INDIRECT|OFFSET)$/i.test(t.t)||t.k==='op'&&t.t===':')any=true
 }
 return {rects,names,tables,any}
}
// ---------- into a tree ----------
export function parse(l){
 const v=l.filter(t=>t.k!=='ws');let i=0
 const op=(...o)=>v[i]?.k==='op'&&o.includes(v[i].t)?v[i++].t:'',want=o=>op(o)||unsure('公式的写法')
 const level=(ops,next)=>()=>{let a=next();for(let o;(o=op(...ops));)a={op:o,a,b:next()};return a}
 const atom=()=>{
  const t=v[i++];if(!t)unsure('公式的写法')
  if(t.k==='num')return {v:Number(t.t)}
  if(t.k==='str')return {v:t.t.slice(1,-1).replaceAll('""','"')}
  if(t.k==='err')return {v:new Bad(t.t.slice(t.t.lastIndexOf('#')))}
  if(t.k==='odd'&&t.t.endsWith(']'))return {table:t.t}
  if(t.k==='ref')return {ref:t}
  if(t.k==='name')return /^(?:TRUE|FALSE)$/i.test(t.t)?{v:/^t/i.test(t.t)}:{name:t.t}
  if(t.k==='arr')return {grid:t.t.slice(1,-1).split(';').map(r=>r.split(',').map(x=>{const s=x.trim();return /^".*"$/s.test(s)?s.slice(1,-1).replaceAll('""','"'):/^(?:TRUE|FALSE)$/i.test(s)?/^t/i.test(s):s!==''&&Number.isFinite(+s)?+s:unsure('公式里的「'+s.slice(0,12)+'」')}))}
  if(t.k==='fn'){
   const name=t.t.toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/,''),args=[];want('(')
   if(!op(')'))for(;;){args.push(v[i]?.k==='op'&&[',',')'].includes(v[i].t)?{v:null}:full());if(op(')'))break;want(',')}
   return {fn:name,args}
  }
  if(t.k==='op'&&t.t==='('){const x=full();want(')');return x}
  return unsure('公式里的「'+t.t.slice(0,20)+'」')
 }
 const reach=()=>{let a=atom();while(op(':'))a={op:':',a,b:atom()};return a}
 const post=()=>{let a=reach();while(op('%'))a={op:'/',a,b:{v:100}};return a}
 const sign=()=>{const o=op('-','+');return o?{op:o==='-'?'neg':'pos',a:sign()}:post()}
 const power=level(['^'],sign),times=level(['*','/'],power),plus=level(['+','-'],times),text=level(['&'],plus),full=level(['=','<>','<','>','<=','>='],text)
 const tree=full();if(i<v.length)unsure('公式里的「'+v[i].t.slice(0,20)+'」');return tree
}
// ---------- values ----------
const NUMBER=/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?(?:e[-+]?\d+)?(%)?$/i
export function toNumber(v){
 if(v===null||v===undefined)return 0
 if(typeof v==='number')return v
 if(typeof v==='boolean')return v?1:0
 if(v instanceof Bad)throw v
 const s=String(v).trim(),m=/\d/.test(s)&&NUMBER.exec(s);if(m){const n=Number(s.replace(/[,%]/g,''));if(Number.isFinite(n))return m[1]?n/100:n}
 const d=dayNumber(s);if(d!==null)return d
 // 「１２００」「¥1,200」「8:30」: Excel in Chinese reads some of these as numbers.
 return /\d/.test(s.normalize('NFKC'))&&/^[-+\d.,:/%¥$年月日时分秒\s元()]+$/.test(s.normalize('NFKC'))?unsure('把文字「'+s.slice(0,16)+'」当成数'):bad('#VALUE!')
}
const dayNumber=s=>{const m=/^(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})日?$/.exec(s);if(!m)return null;const d=new Date(Date.UTC(+m[1],m[2]-1,+m[3]));return d.getUTCDate()===+m[3]&&+m[1]>1900?d/864e5+25569:null}
const toText=v=>v===null||v===undefined?'':typeof v==='boolean'?v?'TRUE':'FALSE':v instanceof Bad?(()=>{throw v})():typeof v==='number'?String(Number(v.toPrecision(15))):String(v)
const toBool=v=>typeof v==='string'?/^true$/i.test(v)?true:/^false$/i.test(v)?false:bad('#VALUE!'):toNumber(v)!==0
const rank=v=>typeof v==='number'?0:typeof v==='string'?1:2
const low=v=>typeof v==='string'?v.toLowerCase():v
function compare(a,b){
 if(a instanceof Bad)throw a;if(b instanceof Bad)throw b
 if(a===null)a=typeof b==='string'?'':typeof b==='boolean'?false:0
 if(b===null)b=typeof a==='string'?'':typeof a==='boolean'?false:0
 if(rank(a)!==rank(b))return rank(a)-rank(b)
 a=low(a);b=low(b);if(typeof a==='number'){a=Number(a.toPrecision(15));b=Number(b.toPrecision(15))}
 return a<b?-1:a>b?1:0
}
const ok=n=>Number.isFinite(n)?n:bad('#NUM!')
// 0.3-0.1-0.2 is 0 in Excel too, not the rest that binary fractions leave behind.
const near=(r,a,b)=>r!==0&&Math.abs(r)<1e-15*Math.max(Math.abs(a),Math.abs(b))*4?0:r
const scale=(v,n)=>{const [m,e='0']=String(v).split('e');return Number(m+'e'+(+e+n))}
const rounded=(v,n,how)=>{const s=v<0?-1:1,x=Number(scale(Math.abs(Number(v.toPrecision(15))),n).toPrecision(15));return s*scale(how(x),-n)||0}
const BIN={
 '+':(a,b)=>{const x=toNumber(a),y=toNumber(b);return ok(near(x+y,x,y))},'-':(a,b)=>{const x=toNumber(a),y=toNumber(b);return ok(near(x-y,x,y))},
 '*':(a,b)=>ok(toNumber(a)*toNumber(b)),'/':(a,b)=>{const x=toNumber(a),y=toNumber(b);return y===0?bad('#DIV/0!'):ok(x/y)},'^':(a,b)=>ok(toNumber(a)**toNumber(b)),
 '&':(a,b)=>toText(a)+toText(b),'=':(a,b)=>compare(a,b)===0,'<>':(a,b)=>compare(a,b)!==0,'<':(a,b)=>compare(a,b)<0,'>':(a,b)=>compare(a,b)>0,'<=':(a,b)=>compare(a,b)<=0,'>=':(a,b)=>compare(a,b)>=0,
 neg:a=>-toNumber(a)||0,pos:a=>a
}
const isGrid=v=>v&&typeof v==='object'&&typeof v.at==='function'
const made=rows=>({h:rows.length,w:Math.max(...rows.map(r=>r.length)),at:(r,c)=>rows[r]?.[c]??null})
const tried=f=>{try{return f()}catch(e){if(e instanceof Bad)return e;throw e}}
// The same calculation for every cell of a range; a single value or a single row or column is used again for each.
function spread(f,list){
 const g=list.filter(isGrid),h=Math.max(...g.map(x=>x.h)),w=Math.max(...g.map(x=>x.w));if(h*w>2e6)unsure('这么大的范围')
 const pick=(x,r,c)=>!isGrid(x)?x:x.h!==1&&r>=x.h||x.w!==1&&c>=x.w?new Bad('#N/A'):x.at(x.h===1?0:r,x.w===1?0:c)
 return made(Array.from({length:h},(_,r)=>Array.from({length:w},(_,c)=>tried(()=>f(...list.map(x=>pick(x,r,c)))))))
}
const each=(g,f)=>{for(let r=0;r<g.h;r++)for(let c=0;c<g.w;c++)f(g.at(r,c),r,c)}
// The same where empty cells say nothing: only as far as the sheet is filled.
const filled=(g,f)=>{const {h,w}=g.used||g;for(let r=0;r<h;r++)for(let c=0;c<w;c++)f(g.at(r,c),r,c)}
// Numbers of SUM and its relatives: text and yes/no inside a range do not count, written out they do.
const numbers=list=>{const out=[];for(const v of list)if(isGrid(v))filled(v,x=>{if(x instanceof Bad)throw x;if(typeof x==='number')out.push(x)});else if(v!==null)out.push(toNumber(v));return out}
const total=l=>{let s=0,rest=0;for(const x of l){const y=x-rest,t=s+y;rest=t-s-y;s=t}return ok(Number.isInteger(s)?s:Number(s.toPrecision(15)))}
const wild=t=>new RegExp('^'+t.replace(/~([*?~])|[.+^${}()|[\]\\]|\*|\?/g,(m,k)=>k?'\\'+k:m==='*'?'[^]*':m==='?'?'[^]':'\\'+m)+'$','i')
// 「>100」, 「<>已收」, 「*灶*」 or a plain value, as SUMIF and COUNTIF take it.
function test(want){
 if(want instanceof Bad)throw want
 if(typeof want!=='string')return v=>v!==null&&typeof v===typeof(want??0)&&compare(v,want)===0||typeof v==='string'&&typeof want==='number'&&v.trim()!==''&&Number(v)===want
 const [,op,rest]=/^(<>|<=|>=|=|<|>)?([^]*)$/.exec(want),n=/\d/.test(rest)?tried(()=>toNumber(rest)):NaN,num=typeof n==='number'&&!Number.isNaN(n)
 if(!op||op==='='||op==='<>'){
  const re=num||!rest?null:wild(rest),same=v=>!rest?v===null||v===''&&!op:num?typeof v==='number'?compare(v,n)===0:typeof v==='string'&&tried(()=>toNumber(v))===n&&v.trim()!=='':typeof v==='string'&&re.test(v)||typeof v==='boolean'&&low(toText(v))===low(rest)
  return op==='<>'?v=>!same(v):same
 }
 return v=>(num?typeof v==='number':typeof v==='string')&&BIN[op](v,num?n:rest)
}
const grid=v=>isGrid(v)?v:made([[v]])
const matching=l=>{const g=grid(l[0]),tests=[];for(let i=0;i<l.length;i+=2){const x=grid(l[i]);if(x.h!==g.h||x.w!==g.w)bad('#VALUE!');tests.push([x,test(isGrid(l[i+1])?l[i+1].at(0,0):l[i+1])])}const out=[];each(g,(_,r,c)=>{if(tests.every(([x,f])=>f(x.at(r,c))))out.push([r,c])});return out}
// The cells to be added up and those that are asked about lie side by side, equally many.
const equal=l=>{const g=grid(l[0]),q=grid(l[1]);return g.h===q.h&&g.w===q.w?g:bad('#VALUE!')}
const flag=v=>v===undefined||v===null?false:toBool(v)
function find(v,g,size,at,mode){
 if(v instanceof Bad)throw v
 if(mode===0){const re=typeof v==='string'&&/[*?~]/.test(v)?wild(v):null;for(let i=0;i<size;i++){const x=at(i);if(x!==null&&!(x instanceof Bad)&&(re?typeof x==='string'&&re.test(x):rank(x)===rank(v??0)&&compare(x,v)===0))return i}return bad('#N/A')}
 // Excel halves the list again and again here. In a list that is not in order the answer depends on that, and the order
 // of Chinese words is its own; only what is certain is answered.
 let hit=-1,over=false,mixed=false,last=null;if(typeof v==='string'&&/[^\x00-\x7f]/.test(v))unsure('没有写精确匹配的查找')
 for(let i=0;i<size;i++){const x=at(i);if(x===null||x instanceof Bad||rank(x)!==rank(v??0))continue;if(last!==null&&(mode>0?compare(x,last)<0:compare(x,last)>0))mixed=true;last=x;const d=compare(x,v);if(mode>0?d<=0:d>=0){if(!over)hit=i}else over=true}
 if(mixed&&over)unsure('没有写精确匹配、又没有排好序的查找')
 return hit<0?bad('#N/A'):hit
}
const date=n=>{n=Math.floor(toNumber(n));if(n<61||n>2958465)unsure('这么早的日期');return new Date((n-25569)*864e5)},serial=(y,m,d)=>{const t=Date.UTC(y,m,d)/864e5+25569;return t<61?unsure('这么早的日期'):t}
// 12005 → 壹万贰仟零伍, as 「[DBNum2]」 shows an amount in words
function capital(n,digits='零壹贰叁肆伍陆柒捌玖',units='拾佰仟'){
 const four=k=>{let s='',zero=false;for(let i=3;i>=0;i--){const d=Math.floor(k/10**i)%10;if(!d){zero=!!s;continue}s+=(zero?digits[0]:'')+digits[d]+(i?units[i-1]:'');zero=false}return s}
 if(!n)return digits[0]
 const parts=[];for(let k=n,i=0;k>0;k=Math.floor(k/1e4),i++)parts.unshift([k%1e4,['','万','亿','万亿'][i]])
 let s='',gap=false;for(const [k,u] of parts){if(!k){gap=!!s;continue}s+=(s&&(gap||k<1000)?digits[0]:'')+four(k)+u;gap=false}return s
}
function shown(v,f){
 const code=toText(f),big=/^\[DBNum2\](?:\[\$-[0-9a-f]+\])?(?:General|G\/通用格式|0)?$/i.exec(code);if(big){const n=toNumber(v);return Number.isInteger(n)&&Math.abs(n)<1e12?(n<0?'-':'')+capital(Math.abs(n)):unsure('TEXT 的格式「'+code.slice(0,20)+'」')}
 const m=/^(#,##)?0(?:\.(0+))?(%)?$/.exec(code)
 if(m){const n=toNumber(v)*(m[3]?100:1),d=m[2]?.length||0,s=rounded(n,d,Math.round).toFixed(d);return (m[1]?s.replace(/\B(?=(\d{3})+(?!\d))(?<!\.\d*)/g,','):s)+(m[3]||'')}
 const d=/^(yyyy)([-/年.])(m{1,2})([-/月.])(d{1,2})(日)?$/i.exec(code);if(d){const t=date(v),p=(n,k)=>String(n).padStart(k,'0');return t.getUTCFullYear()+d[2]+p(t.getUTCMonth()+1,d[3].length)+d[4]+p(t.getUTCDate(),d[5].length)+(d[6]||'')}
 return code==='@'?toText(v):unsure('TEXT 的格式「'+code.slice(0,20)+'」')
}
// One value in, one value out: over a range they work cell by cell (inside SUMPRODUCT and array formulas).
const ONE={
 ROUND:(v,n=0)=>rounded(toNumber(v),toNumber(n),x=>Math.floor(x+.5)),ROUNDUP:(v,n=0)=>rounded(toNumber(v),toNumber(n),Math.ceil),ROUNDDOWN:(v,n=0)=>rounded(toNumber(v),toNumber(n),Math.floor),TRUNC:(v,n=0)=>rounded(toNumber(v),toNumber(n),Math.floor),
 INT:v=>Math.floor(Number(toNumber(v).toPrecision(15))),ABS:v=>Math.abs(toNumber(v)),SQRT:v=>{const n=toNumber(v);return n<0?bad('#NUM!'):Math.sqrt(n)},POWER:(a,b)=>ok(toNumber(a)**toNumber(b)),
 SIGN:v=>Math.sign(toNumber(v)),MOD:(a,b)=>{const x=toNumber(a),y=toNumber(b);if(y===0)return bad('#DIV/0!');const r=x-y*Math.floor(Number((x/y).toPrecision(15)));return Math.abs(r)<1e-14*Math.abs(x)*4?0:Number(r.toPrecision(15))},
 CEILING:(v,s=1)=>{const n=toNumber(v),k=toNumber(s);return k===0?0:n>0&&k<0?bad('#NUM!'):Number((Math.ceil(Number((n/k).toPrecision(15)))*k).toPrecision(15))},FLOOR:(v,s=1)=>{const n=toNumber(v),k=toNumber(s);return k===0?bad('#DIV/0!'):n>0&&k<0?bad('#NUM!'):Number((Math.floor(Number((n/k).toPrecision(15)))*k).toPrecision(15))},
 NOT:v=>!toBool(v),ISNUMBER:v=>typeof v==='number',ISTEXT:v=>typeof v==='string',ISBLANK:v=>v===null,ISERROR:v=>v instanceof Bad,ISNA:v=>v instanceof Bad&&v.e==='#N/A',N:v=>typeof v==='number'?v:v===true?1:v instanceof Bad?(()=>{throw v})():0,
 LEN:v=>toText(v).length,TRIM:v=>toText(v).trim().replace(/ +/g,' '),LEFT:(v,n=1)=>toText(v).slice(0,toNumber(n)),RIGHT:(v,n=1)=>{const s=toText(v),k=toNumber(n);return k?s.slice(-k):''},MID:(v,a,n)=>{const k=toNumber(a);return k<1?bad('#VALUE!'):toText(v).substr(k-1,toNumber(n))},
 UPPER:v=>toText(v).toUpperCase(),LOWER:v=>toText(v).toLowerCase(),SUBSTITUTE:(v,a,b,n)=>{const s=toText(v),k=toText(a);if(!k)return s;if(n===undefined)return s.replaceAll(k,()=>toText(b));const w=Math.floor(toNumber(n));if(w<1)return bad('#VALUE!');let i=-k.length;for(let j=0;j<w;j++){i=s.indexOf(k,i+k.length);if(i<0)return s}return s.slice(0,i)+toText(b)+s.slice(i+k.length)},VALUE:v=>toNumber(v),TEXT:shown,EXACT:(a,b)=>toText(a)===toText(b),
 FIND:(a,b,n=1)=>{const i=toText(b).indexOf(toText(a),toNumber(n)-1);return i<0?bad('#VALUE!'):i+1},SEARCH:(a,b,n=1)=>/[*?~]/.test(toText(a))?unsure('SEARCH 里的通配符'):(i=>i<0?bad('#VALUE!'):i+1)(toText(b).toLowerCase().indexOf(toText(a).toLowerCase(),toNumber(n)-1)),
 YEAR:v=>date(v).getUTCFullYear(),MONTH:v=>date(v).getUTCMonth()+1,DAY:v=>date(v).getUTCDate(),DATE:(y,m,d)=>serial(toNumber(y),toNumber(m)-1,toNumber(d)),DAYS:(a,b)=>toNumber(a)-toNumber(b),
 WEEKDAY:(v,k=1)=>{const d=date(v).getUTCDay(),t=toNumber(k);return t===1?d+1:t===2?(d+6)%7+1:t===3?(d+6)%7:t>=11&&t<=17?(d-(t-10)%7+7)%7+1:bad('#NUM!')},
 DATEDIF:(a,b,u)=>{const x=date(a),y=date(b),k=toText(u).toLowerCase();if(x>y)return bad('#NUM!');const m=(y.getUTCFullYear()-x.getUTCFullYear())*12+y.getUTCMonth()-x.getUTCMonth()-(y.getUTCDate()<x.getUTCDate()?1:0);return k==='d'?Math.round((y-x)/864e5):k==='m'?m:k==='y'?Math.floor(m/12):k==='ym'?m%12:unsure('DATEDIF 的这种用法')},
 EOMONTH:(v,n)=>{const t=date(v);return serial(t.getUTCFullYear(),t.getUTCMonth()+toNumber(n)+1,0)},EDATE:(v,n)=>{const t=date(v),y=t.getUTCFullYear(),m=t.getUTCMonth()+toNumber(n);return serial(y,m,Math.min(t.getUTCDate(),new Date(Date.UTC(y,m+1,0)).getUTCDate()))}
}
const SEES_ERRORS=new Set(['ISERROR','ISNA','ISNUMBER','ISTEXT','ISBLANK'])
const MANY={
 SUM:l=>total(numbers(l)),PRODUCT:l=>{const n=numbers(l);return n.length?ok(Number(n.reduce((a,b)=>a*b,1).toPrecision(15))):0},AVERAGE:l=>{const n=numbers(l);return n.length?total(n)/n.length:bad('#DIV/0!')},
 MIN:l=>{const n=numbers(l);return n.length?n.reduce((a,b)=>Math.min(a,b)):0},MAX:l=>{const n=numbers(l);return n.length?n.reduce((a,b)=>Math.max(a,b)):0},
 COUNT:l=>{let n=0;for(const v of l)if(isGrid(v))filled(v,x=>{if(typeof x==='number')n++});else if(typeof tried(()=>toNumber(v))==='number')n++;return n},COUNTA:l=>{let n=0;for(const v of l)if(isGrid(v))filled(v,x=>{if(x!==null)n++});else n++;return n},COUNTBLANK:l=>{const g=grid(l[0]);let n=g.size??g.h*g.w;filled(g,x=>{if(x!==null&&x!=='')n--});return n},
 LARGE:l=>{const n=numbers([l[0]]).sort((a,b)=>b-a),k=count(l[1]);return n[Math.ceil(k)-1]??bad('#NUM!')},SMALL:l=>{const n=numbers([l[0]]).sort((a,b)=>a-b),k=count(l[1]);return n[Math.ceil(k)-1]??bad('#NUM!')},
 CONCATENATE:l=>l.map(v=>toText(one(v))).join(''),CONCAT:l=>{let s='';for(const v of l)if(isGrid(v))each(v,x=>{s+=toText(x)});else s+=toText(v);return s},
 AND:l=>{let y=true;for(const v of l)if(isGrid(v))filled(v,x=>{if(x instanceof Bad)throw x;if(x!==null&&typeof x!=='string'&&!toBool(x))y=false});else if(!toBool(v))y=false;return y},OR:l=>{let y=false;for(const v of l)if(isGrid(v))filled(v,x=>{if(x instanceof Bad)throw x;if(x!==null&&typeof x!=='string'&&toBool(x))y=true});else if(toBool(v))y=true;return y},
 SUMPRODUCT(l){const g=l.map(grid);if(g.some(x=>x.h!==g[0].h||x.w!==g[0].w))bad('#VALUE!');const out=[];each(g[0],(_,r,c)=>{let p=1;for(const x of g){const v=x.at(r,c);if(v instanceof Bad)throw v;p*=typeof v==='number'?v:0}out.push(p)});return total(out)},
 COUNTIF:l=>matching(l.slice(0,2)).length,COUNTIFS:l=>matching(l).length,
 SUMIF:l=>{const g=l[2]?.from?l[2].from(grid(l[0])):grid(l[2]??l[0]);return total(numbers(matching(l.slice(0,2)).map(([r,c])=>made([[g.at(r,c)]]))))},SUMIFS:l=>{const g=equal(l);return total(numbers(matching(l.slice(1)).map(([r,c])=>made([[g.at(r,c)]]))))},
 AVERAGEIF:l=>{const g=l[2]?.from?l[2].from(grid(l[0])):grid(l[2]??l[0]);return MANY.AVERAGE(matching(l.slice(0,2)).map(([r,c])=>made([[g.at(r,c)]])))},AVERAGEIFS:l=>{const g=equal(l);return MANY.AVERAGE(matching(l.slice(1)).map(([r,c])=>made([[g.at(r,c)]])))},MAXIFS:l=>{const g=equal(l);return MANY.MAX(matching(l.slice(1)).map(([r,c])=>made([[g.at(r,c)]])))},MINIFS:l=>{const g=equal(l);return MANY.MIN(matching(l.slice(1)).map(([r,c])=>made([[g.at(r,c)]])))},
 MEDIAN:l=>{const n=numbers(l).sort((a,b)=>a-b),m=n.length>>1;return n.length?n.length%2?n[m]:(n[m-1]+n[m])/2:bad('#NUM!')},RANK:l=>{const v=toNumber(one(l[0])),n=numbers([l[1]]);if(!n.includes(v))bad('#N/A');const up=l[2]!==undefined&&toNumber(one(l[2]))!==0;return n.filter(x=>up?x<v:x>v).length+1},'RANK.EQ':l=>MANY.RANK(l),
 TEXTJOIN:l=>{const gap=toText(one(l[0])),skip=flag(one(l[1])),out=[];for(const v of l.slice(2)){const add=x=>{const t=toText(x);if(t||!skip)out.push(t)};if(isGrid(v))each(v,add);else add(v)}return out.join(gap)},
 LOOKUP(l){const g=grid(l[1]),v=grid(l[2]??l[1]);if(g.h>1&&g.w>1||v.h>1&&v.w>1)unsure('LOOKUP 的这种用法');const w=one(l[0]),i=find(w,g,g.h*g.w,g.w===1?i=>g.at(i,0):i=>g.at(0,i),1);return v.w===1?v.at(i,0):v.at(0,i)},
 VLOOKUP(l){const g=grid(l[1]),k=count(l[2]);if(k<1)bad('#VALUE!');if(k>g.w)bad('#REF!');return g.at(find(one(l[0]),g,g.h,i=>g.at(i,0),l[3]===undefined||flag(one(l[3]))?1:0),k-1)},HLOOKUP(l){const g=grid(l[1]),k=count(l[2]);if(k<1)bad('#VALUE!');if(k>g.h)bad('#REF!');return g.at(k-1,find(one(l[0]),g,g.w,i=>g.at(0,i),l[3]===undefined||flag(one(l[3]))?1:0))},
 MATCH(l){const g=grid(l[1]);if(g.h>1&&g.w>1)bad('#N/A');const m=l[2]===undefined?1:count(l[2]);return find(one(l[0]),g,g.h*g.w,g.w===1?i=>g.at(i,0):i=>g.at(0,i),Math.sign(m))+1},
 INDEX(l){const g=grid(l[0]);let r=count(l[1]),c=l[2]===undefined?0:count(l[2]);if(l[2]===undefined&&g.h===1){c=r;r=1}if(!c&&g.w===1)c=1;if(!r&&g.h===1)r=1;if(r<1||c<1)unsure('INDEX 取整行整列');return r>g.h||c>g.w?bad('#REF!'):g.at(r-1,c-1)},
 XLOOKUP(l){const g=grid(l[1]),v=grid(l[2]);if(l[4]!==undefined&&count(l[4])!==0||l[5]!==undefined)unsure('XLOOKUP 的这种用法');const i=tried(()=>find(one(l[0]),g,g.h*g.w,g.w===1?i=>g.at(i,0):i=>g.at(0,i),0));return typeof i==='number'?g.w===1?v.at(i,0):v.at(0,i):l[3]!==undefined?one(l[3]):bad('#N/A')}
}
const one=v=>isGrid(v)?v.h===1&&v.w===1?v.at(0,0):unsure('公式里拿整个范围当一个数'):v
const count=v=>Math.floor(toNumber(one(v)))
const SUB={1:'AVERAGE',2:'COUNT',3:'COUNTA',4:'MAX',5:'MIN',6:'PRODUCT',9:'SUM'}
// ---------- working out ----------
// env: cell(sheet,r,c) → value; size(sheet) → {rows,cols} in use, or null when there is no such sheet; name(text,sheet) →
// tree of a defined name; about(sheet,r,c) → {sub,hidden,filtered}, only for SUBTOTAL; today: day number. Values are numbers,
// text, true/false, null for an empty cell and Bad for #N/A and the like. at: {sheet, array}.
export function work(tree,env,at){
 const range=(sheet,r1,c1,r2,c2)=>{
  const s=env.size(sheet);if(!s)bad('#REF!')
  // Whole columns end where the sheet ends; the height counts only where two ranges have to be equally long.
  const whole=r2>=1048575||c2>=16383,h=Math.max(1,whole?Math.min(r2+1,Math.max(s.rows,r1+1))-r1:r2-r1+1),w=Math.max(1,whole?Math.min(c2+1,Math.max(s.cols,c1+1))-c1:c2-c1+1)
  const used={h:Math.max(0,Math.min(h,s.rows-r1)),w:Math.max(0,Math.min(w,s.cols-c1))};env.spend?.(used.h*used.w+1)
  return {h,w,used,size:(r2-r1+1)*(c2-c1+1),at:(r,c)=>r1+r<s.rows&&c1+c<s.cols?env.cell(sheet,r1+r,c1+c):null,rect:{sheet,r1,c1},from:g=>range(sheet,r1,c1,r1+g.h-1,c1+g.w-1)}
 }
 const go=n=>{
  if(n.table){const q=env.table?.(n.table,at)||unsure('公式里的「'+n.table.slice(0,20)+'」');return q.r1===q.r2&&q.c1===q.c2?env.cell(q.sheet,q.r1,q.c1):range(q.sheet,q.r1,q.c1,q.r2,q.c2)}
  if('v' in n){if(n.v instanceof Bad)throw n.v;return n.v}
  if(n.grid)return made(n.grid)
  if(n.ref){const {a,b,sheet}=n.ref,s=sheet||at.sheet;if(!b){if(!env.size(s))bad('#REF!');return env.cell(s,a.r,a.c)}return range(s,Math.min(a.r,b.r),Math.min(a.c,b.c),Math.max(a.r,b.r),Math.max(a.c,b.c))}
  if(n.name){const t=env.name(n.name,at.sheet);return t?go(t):unsure('名称「'+n.name.slice(0,20)+'」')}
  if(n.op===':'){const a=spotOf(n.a),b=spotOf(n.b),end=x=>[x.rect.r1+x.h-1,x.rect.c1+x.w-1];if(a.rect.sheet!==b.rect.sheet)bad('#REF!');return range(a.rect.sheet,Math.min(a.rect.r1,b.rect.r1),Math.min(a.rect.c1,b.rect.c1),Math.max(end(a)[0],end(b)[0]),Math.max(end(a)[1],end(b)[1]))}
  if(n.op){const a=go(n.a);if(n.b===undefined)return isGrid(a)?arrays(BIN[n.op],[a]):BIN[n.op](a);const b=go(n.b);return isGrid(a)||isGrid(b)?arrays(BIN[n.op],[a,b]):BIN[n.op](a,b)}
  return call(n.fn,n.args)
 }
 const arrays=(f,l)=>l.every(x=>!isGrid(x)||x.h===1&&x.w===1)?f(...l.map(one)):at.array?spread(f,l):unsure('公式里拿整个范围当一个数')
 const inside=f=>{const was=at.array;at.array=true;try{return f()}finally{at.array=was}}
 // A reference handed over as a cell, not as its value: SUM(F5) leaves out the text in F5.
 const cells=x=>x.ref&&!x.ref.b?(()=>{const {a,sheet}=x.ref;return range(sheet||at.sheet,a.r,a.c,a.r,a.c)})():go(x)
 const spotOf=x=>{const g=x.fn==='INDEX'?at_(x.args):cells(x);if(isGrid(g)&&g.rect)return g;return unsure('公式的写法')}
 // INDEX as a place and not as its value: 「SUM(E3:INDEX(E:E,ROW()-1))」.
 const at_=args=>{const g=cells(args[0]);if(!isGrid(g)||!g.rect)unsure('INDEX 的这种用法');let r=count(go(args[1])),c=args[2]?count(go(args[2])):0;if(!args[2]&&g.h===1){c=r;r=1}c||=1;r||=1;return r<1||c<1||r>g.h&&r>1048576||c>g.w?bad('#REF!'):range(g.rect.sheet,g.rect.r1+r-1,g.rect.c1+c-1,g.rect.r1+r-1,g.rect.c1+c-1)}
 function call(name,args){
  if(name==='IF'){const t=go(args[0]);if(isGrid(t)&&!(t.h===1&&t.w===1))return at.array?spread((q,a,b)=>toBool(q)?a:b,[t,args[1]?go(args[1]):true,args[2]?go(args[2]):false]):unsure('公式里拿整个范围当一个数');return toBool(one(t))?args[1]?go(args[1])??0:true:args[2]?go(args[2])??0:false}
  if(name==='IFERROR'||name==='IFNA'){const v=tried(()=>go(args[0])),no=x=>x instanceof Bad&&(name==='IFERROR'||x.e==='#N/A');if(isGrid(v)&&at.array){const o=args[1]?go(args[1]):null;return spread((x,y)=>no(x)?y:x,[v,o])}if(no(v))return args[1]?go(args[1])??0:0;if(v instanceof Bad)throw v;return v??0}
  if(name==='IFS'){for(let i=0;i+1<args.length;i+=2)if(toBool(one(go(args[i]))))return go(args[i+1])??0;return bad('#N/A')}
  if(name==='CHOOSE'){const x=args[Math.floor(toNumber(one(go(args[0]))))];return x&&x!==args[0]?go(x):bad('#VALUE!')}
  if(name==='PI')return Math.PI;if(name==='TRUE')return true;if(name==='FALSE')return false;if(name==='NA')return bad('#N/A')
  if(name==='TODAY')return env.today??unsure('TODAY')
  if(name==='ROW'||name==='COLUMN'){const r=args[0]?.ref;return args.length?r&&!r.b?name==='ROW'?r.a.r+1:r.a.c+1:unsure(name+' 的这种用法'):at.r===undefined?unsure(name):name==='ROW'?at.r+1:at.c+1}
  if(name==='OFFSET'){
   const g=spotOf(args[0]||unsure(name)),n=(i,or)=>args[i]&&args[i].v!==null?Math.trunc(toNumber(one(go(args[i])))):or,h=n(3,g.h),w=n(4,g.w);if(h<1||w<1)unsure('OFFSET 的这种用法')
   const r=g.rect.r1+n(1,0),c=g.rect.c1+n(2,0);return r<0||c<0||r+h>1048576||c+w>16384?bad('#REF!'):range(g.rect.sheet,r,c,r+h-1,c+w-1)
  }
  if(name==='INDIRECT'){
   if(args[1]&&!toBool(one(go(args[1]))))unsure('INDIRECT 的这种用法');let l;try{l=tokens(toText(one(go(args[0]))).trim())}catch(e){if(e instanceof Unsure)return bad('#REF!');throw e}
   return l.length===1&&l[0].k==='ref'?cells({ref:l[0]}):unsure('INDIRECT 的这种用法')
  }
  if(name==='ROWS'||name==='COLUMNS'){const g=cells(args[0]||unsure(name));if(!isGrid(g))return 1;const t=args[0].ref;return t?.cols&&name==='ROWS'?1048576:name==='ROWS'?g.h:g.w}
  if(name==='SUBTOTAL'){
   const k=toNumber(one(go(args[0]))),f=SUB[k%100];if(!f)unsure('SUBTOTAL 的这种用法')
   return MANY[f](args.slice(1).map(x=>{const g=cells(x);if(!g.rect)unsure('SUBTOTAL 的这种用法');const {sheet,r1,c1}=g.rect;return {...g,at:(r,c)=>{const o=env.about(sheet,r1+r,c1+c);return o?.sub||(k>100?o?.hidden:o?.filtered)?null:g.at(r,c)}}}))
  }
  const f=ONE[name]
  if(f){const l=args.map(a=>SEES_ERRORS.has(name)?tried(()=>go(a)):go(a)),v=l.some(isGrid)?arrays(f,l):f(...l);return v}
  const g=MANY[name];if(!g)unsure('函数 '+name)
  // Asked about a whole list of customers, a COUNTIF answers for each of them: 「SUMPRODUCT(1/COUNTIF(A2:A8,A2:A8))」.
  if(/^(?:COUNT|SUM|AVERAGE|MAX|MIN)IFS?$/.test(name)){const l=args.map(cells),first=/^COUNT|IF$/.test(name)?1:2,k=l.map((_,i)=>i).filter(i=>i>=first&&(i-first)%2===0&&(name.endsWith('S')||i===1)&&isGrid(l[i])&&l[i].h*l[i].w>1);if(!k.length)return g(l);if(!at.array)unsure('公式里拿整个范围当一个数');return spread((...v)=>{const m=[...l];k.forEach((i,j)=>{m[i]=v[j]});return g(m)},k.map(i=>l[i]))}
  if(name==='LOOKUP')return inside(()=>g(args.map(cells)))
  return name==='SUMPRODUCT'?inside(()=>g(args.map(cells))):g(args.map(name==='COUNTA'||name==='COUNT'?a=>tried(()=>cells(a)):cells))
 }
 let v=tried(()=>go(tree))
 if(isGrid(v))v=v.h===1&&v.w===1||at.array?tried(()=>v.at(0,0)):unsure('公式的结果是一整片')
 return v===null?0:typeof v==='number'&&!Number.isFinite(v)?new Bad('#NUM!'):v
}
// Formulas that fetch or send something when the file is opened have no place in a file made here.
const REACHES=/^(?:WEBSERVICE|FILTERXML|RTD|CALL|REGISTER(?:\.ID)?|EXEC|DDE|IMPORTDATA|IMPORTXML|IMPORTHTML|IMPORTFEED|IMPORTRANGE|SQL\.REQUEST)$/i
// Functions younger than the file format carry a prefix in the file; without it Excel shows #NAME?.
const YOUNG=/^(?:IFS|SWITCH|MAXIFS|MINIFS|CONCAT|TEXTJOIN|XLOOKUP|XMATCH|IFNA|DAYS|ISOWEEKNUM|NUMBERVALUE|FORMULATEXT|SHEETS?|XOR|UNICODE|UNICHAR|CEILING\.MATH|FLOOR\.MATH|RANK\.(?:EQ|AVG)|PERCENTILE\.(?:INC|EXC)|QUARTILE\.(?:INC|EXC)|STDEV\.[SP]|VAR\.[SP]|MODE\.(?:SNGL|MULT)|AGGREGATE|UNIQUE|SEQUENCE|SORTBY|RANDARRAY|TEXTBEFORE|TEXTAFTER|TEXTSPLIT|VSTACK|HSTACK|TOROW|TOCOL|TAKE|DROP|CHOOSECOLS|CHOOSEROWS|FILTER|SORT)$/i
export const filed=l=>l.map(t=>t.k==='fn'&&YOUNG.test(t.t)?{...t,t:(/^(?:FILTER|SORT)$/i.test(t.t)?'_xlfn._xlws.':'_xlfn.')+t.t.toUpperCase()}:t)
// A formula as somebody writes it: with or without =, and with the full-width signs of a Chinese keyboard.
export function written(text){
 const src=String(text).trim().replace(/^[=＝]/,'').split(/("(?:[^"]|"")*"|'(?:[^']|'')+')/).map((s,i)=>i%2?s:s.replace(/[，（）：＝＋－＊／；]/g,c=>({'，':',','（':'(','）':')','：':':','＝':'=','＋':'+','－':'-','＊':'*','／':'/','；':','})[c])).join('')
 let l;try{l=tokens(src);parse(l)}catch(e){if(e instanceof Unsure)throw Error('公式「='+src.slice(0,80)+'」看不懂：'+e.message+'。写成 Excel 里的样子，例如 =SUM(F5:F10)');throw e}
 const no=l.find(t=>t.k==='fn'&&REACHES.test(t.t.replace(/^_xlfn\./i,'')));if(no)throw Error('公式里不能用 '+no.t+'，打开文件时它会往外面取数据')
 l=filed(l);return {text:join(l),list:l}
}
