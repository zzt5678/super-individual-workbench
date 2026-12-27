// Changing a Word file somebody made: words, blanks and table rows, with the look they have. The text parts are taken
// apart into a tree whose untouched pieces are written back letter for letter; all other parts of the package go over as
// they are (sheets.mjs partsOf). docs/brain.md 「改文件」.
import {Open,Pack} from './office.mjs'
import {partsOf} from './sheets.mjs'
const {relations,related,decodeRefs,attr}=Open,{esc}=Pack
const fail=t=>{throw Error(t)},need=(ok,t)=>{if(!ok)fail(t)}
const plain=t=>String(t??'').normalize('NFKC').toLowerCase().replace(/[\s:：()（）]+/g,''),cut=(t,n)=>{const v=[...String(t??'').replace(/\s+/g,' ').trim()];return v.length>n?v.slice(0,n-1).join('')+'…':v.join('')}
// ---------- the tree ----------
function grow(xml){
 const root={n:'',open:'',close:'',kids:[],up:null},re=/<(\/?)([\w.:-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;let at=root,i=0
 for(const m of xml.matchAll(re)){
  if(m.index>i)at.kids.push(xml.slice(i,m.index));i=m.index+m[0].length
  if(m[1]){if(!at.up)Open.stop(Open.DAMAGED);at.close=m[0];at=at.up;continue}
  const node={n:m[2].slice(m[2].indexOf(':')+1),q:m[2],open:m[0],close:'',kids:[],up:at};at.kids.push(node);if(!m[4])at=node
 }
 if(at!==root)Open.stop(Open.DAMAGED)
 if(i<xml.length)root.kids.push(xml.slice(i));return root
}
const flat=n=>typeof n==='string'?n:n.open+n.kids.map(flat).join('')+n.close
const copy=(n,up)=>{if(typeof n==='string')return n;const v={...n,up,kids:[]};v.kids=n.kids.map(k=>copy(k,v));return v}
const kid=(n,name)=>n?.kids.find(k=>k.n===name)
function* all(n,name,stop=null){for(const k of [...n.kids])if(typeof k!=='string'){if(k.n===name)yield k;if(k.n!==stop&&k.n!=='Fallback')yield* all(k,name,stop)}}
const inside=(n,name)=>{for(let u=n.up;u;u=u.up)if(u.n===name)return u;return null}
const make=(q,kids=[],attrs='')=>{const v={n:q.slice(q.indexOf(':')+1),q,open:'<'+q+attrs+(kids.length?'>':'/>'),close:kids.length?'</'+q+'>':'',kids,up:null};for(const k of kids)if(typeof k!=='string')k.up=v;return v}
const drop=n=>{const l=n.up.kids;l.splice(l.indexOf(n),1)}
const put=(n,after,node)=>{node.up=n;n.kids.splice(after?n.kids.indexOf(after)+1:0,0,node);return node}
const prefix=n=>n.q.slice(0,n.q.length-n.n.length)
// ---------- words ----------
// The pieces of text of one paragraph. A text box inside it has paragraphs of its own; deleted text is not text.
function pieces(p){
 const out=[];const go=n=>{for(const k of n.kids)if(typeof k!=='string'){if(k.n==='t')out.push({node:k,t:decodeRefs(k.kids.filter(x=>typeof x==='string').join(''))});else if(k.n==='tab'&&n.n==='r')out.push({node:k,t:'\t',fixed:true});else if(k.n==='br'||k.n==='cr')out.push({node:k,t:'\n',fixed:true});else if(!['p','del','moveFrom','pPr','rPr','Fallback','instrText'].includes(k.n))go(k)}}
 go(p);let at=0;for(const x of out){x.at=at;at+=x.t.length}return out
}
const textOf=p=>pieces(p).map(x=>x.t).join('')
const under=(n)=>[...all(n,'p')].map(textOf).join('\n')
// Several lines in one place become line breaks inside the same run.
function write(t,text){
 const w=prefix(t),lines=text.split('\n'),one=s=>make(w+'t',[esc(s)],/^\s|\s$/.test(s)?' xml:space="preserve"':''),r=t.up,i=r.kids.indexOf(t),fresh=lines.flatMap((s,k)=>[...(k?[make(w+'br')]:[]),...(s||!k?[one(s)]:[])])
 for(const x of fresh)x.up=r;r.kids.splice(i,1,...fresh)
 // A field that showed its prompt in grey now holds a real answer.
 const box=inside(r,'sdt'),grey=kid(kid(box,'sdtPr'),'showingPlcHdr');if(grey)drop(grey)
}
// Exchanges text.slice(a,b) of the paragraph. The words go into the piece they begin in, or into the one that holds most
// of the place (a blank line of its own look), and take on how it looks.
function exchange(p,a,b,neu,{widest=false}={}){
 const list=pieces(p),hit=list.filter(x=>x.at<b&&x.at+x.t.length>a||a===b&&!x.fixed&&x.at<=a&&x.at+x.t.length>=a),own=hit.filter(x=>!x.fixed),size=x=>Math.min(b,x.at+x.t.length)-Math.max(a,x.at)
 let to=widest?[...own].sort((x,y)=>size(y)-size(x))[0]:a===b?own.at(-1):own[0]
 if(!to){const near=hit[0]?.node.up||[...all(p,'r','p')].at(-1),w=prefix(p);const r=near||put(p,p.kids.filter(k=>typeof k!=='string').at(-1),make(w+'r',[]));if(!near){const look=kid(kid(p,'pPr'),'rPr');r.open='<'+w+'r>';r.close='</'+w+'r>';if(look)put(r,null,copy(look,r))}if(!r.close){r.open=r.open.replace(/\s*\/>$/,'>');r.close='</'+r.q+'>'}const t=put(r,hit[0]?.node||r.kids.at(-1),make(w+'t',['']));to={node:t,t:'',at:a};own.push(to)}
 for(const x of hit)if(x.fixed)drop(x.node)
 for(const x of own){const from=Math.max(0,a-x.at),till=Math.min(x.t.length,Math.max(0,b-x.at));write(x.node,x.t.slice(0,from)+(x===to?neu:'')+x.t.slice(till))}
}
// ---------- tables ----------
const rowsOf=t=>[...all(t,'tr','tbl')].filter(r=>inside(r,'tbl')===t),cellsOf=r=>[...all(r,'tc','tbl')].filter(c=>inside(c,'tr')===r)
const cellText=c=>under(c).trim()
// Cells with the column they begin in: a cell may reach over several.
function placed(r){let at=Number(attr(kid(kid(r,'trPr'),'gridBefore')?.open||'','val'))||0;return cellsOf(r).map(c=>{const w=Number(attr(kid(kid(c,'tcPr'),'gridSpan')?.open||'','val'))||1,v={c,at,w};at+=w;return v})}
function writeCell(c,text){
 const w=prefix(c),ps=c.kids.filter(k=>k.n==='p'),p=ps[0]||put(c,c.kids.filter(k=>k.n==='tcPr').at(-1),make(w+'p',[],''));for(const x of ps.slice(1))drop(x)
 if(!p.close){p.open=p.open.replace(/\s*\/>$/,'>');p.close='</'+p.q+'>'}
 exchange(p,0,textOf(p).length,String(text))
}
const merged=c=>kid(kid(c,'tcPr'),'vMerge'),begins=m=>m&&/restart/.test(m.open)
// ---------- the file ----------
export function editLetter(bytes,edits){
 const buf=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);if(buf.length<4||buf.readUInt32LE(0)!==0x04034b50)fail('这个文件不是 .docx，改不了。用 WPS 或 Word 打开，另存为 .docx 再发来')
 const parts=partsOf(buf),{zip}=parts,main=related(zip,relations(zip,''),'officeDocument','word/document.xml');if(!main||!/document\w*\.xml$/i.test(main))fail('这个文件不是 .docx，改不了。用 WPS 或 Word 打开，另存为 .docx 再发来')
 const pages=[[main,grow(parts.get(main))],...[...relations(zip,main).values()].filter(r=>/^(?:header|footer|footnotes|endnotes)$/.test(r.type)&&zip.has(r.part)).map(r=>[r.part,grow(parts.get(r.part))])],was=pages.map(([,t])=>flat(t)),body=pages[0][1]
 const every=()=>pages.flatMap(([,t])=>[...all(t,'p')]),tables=()=>[...all(body,'tbl')],did=[],changes=[],notes=new Set()
 const where=p=>{const t=inside(p,'tbl');if(t){const r=inside(p,'tr'),k=tables().indexOf(t);return k<0?'页眉页脚的表格':'第 '+(k+1)+' 张表第 '+(rowsOf(t).indexOf(r)+1)+' 行'}const k=[...all(body,'p')].filter(x=>textOf(x).trim()).indexOf(p);return k<0?'页眉页脚':'第 '+(k+1)+' 段'}
 const told=(p,go)=>{const from=textOf(p),at=where(p);go();changes.push({at,from:cut(from,120),to:cut(textOf(p),120)})}
 // ---- which table, which row ----
 const labels=t=>rowsOf(t).map(r=>cellsOf(r).map(cellText))
 function tableFor(e,row){
  const l=tables();need(l.length,'这份 Word 里没有表格')
  if(e.table!==undefined&&/^\s*\d+\s*$/.test(String(e.table))){const t=l[Number(e.table)-1];need(t,'一共只有 '+l.length+' 张表格');return t}
  let hit=e.table!==undefined?l.filter(t=>plain(under(t)).includes(plain(e.table))):l
  if(hit.length>1&&row!==undefined&&!/^\s*\d+\s*$/.test(String(row))){const h=hit.filter(t=>labels(t).some(r=>r.some(c=>plain(c)===plain(row))));const part=h.length?h:hit.filter(t=>labels(t).some(r=>r.some(c=>plain(c).includes(plain(row)))));if(!part.length)fail('表格里没有「'+cut(row,20)+'」这一行，有：'+hit.flatMap(labels).slice(0,14).map(r=>cut(r.join(' '),20)).filter(Boolean).join('；'));hit=part}
  if(hit.length>1)hit=hit.filter(t=>!hit.some(x=>x!==t&&inside(x,'tbl')===t))   // the inner one of two tables in each other
  need(hit.length,'没有找到有「'+cut(e.table,20)+'」的表格');if(hit.length>1)fail('有 '+hit.length+' 张表格都对得上，table 写第几张：'+hit.slice(0,8).map(t=>(l.indexOf(t)+1)+' '+cut(labels(t)[0]?.join(' | '),40)).join('；'))
  return hit[0]
 }
 function rowIn(t,want){
  const rows=rowsOf(t),l=labels(t);if(typeof want==='number'||/^\s*第?\s*\d+\s*行?\s*$/.test(String(want))){const n=Number(String(want).replace(/\D/g,''));need(rows[n-1],'这张表格只有 '+rows.length+' 行');return n-1}
  const k=plain(want);let hit=l.map((r,i)=>r.some(c=>plain(c)===k)?i:-1).filter(i=>i>=0);if(!hit.length)hit=l.map((r,i)=>r.some(c=>plain(c).includes(k))?i:-1).filter(i=>i>=0)
  if(hit.length===1)return hit[0];return fail(hit.length?'「'+cut(want,20)+'」在表格里有好几行：'+hit.slice(0,8).map(i=>'第 '+(i+1)+' 行（'+cut(l[i].join(' '),30)+'）').join('、')+'。写行号':'表格里没有「'+cut(want,20)+'」这一行，有：'+l.slice(0,12).map((r,i)=>(i+1)+' '+cut(r.join(' '),20)).join('；'))
 }
 function columnIn(t,want,row){
  const rows=rowsOf(t),k=plain(want);for(const same of [true,false])for(let i=Math.max(0,row-1);i>=0;i--){const h=placed(rows[i]).filter(x=>same?plain(cellText(x.c))===k:k.length>1&&plain(cellText(x.c)).includes(k));if(h.length===1)return h[0].at;if(h.length>1)fail('「'+cut(want,20)+'」对得上好几列，写第几列')}
  if(/^\d+$/.test(String(want).trim())){const x=placed(rows[row]||rows[0])[want-1];if(x)return x.at}
  return fail('表格里没有「'+cut(want,20)+'」这一列，第一行写的是：'+labels(t)[0].map(x=>cut(x,12)).join('、'))
 }
 const cellAt=(r,at)=>placed(r).find(x=>at>=x.at&&at<x.at+x.w)?.c||fail('这一行没有对应的那一格')
 const setCell=(c,v)=>{const p=c.kids.find(k=>k.n==='p');if(p)told(p,()=>writeCell(c,v));else writeCell(c,v)}
 const sums=t=>{const l=labels(t).map(r=>r.join(' ')).filter(r=>/合计|小计|总计|总价/.test(r));if(l.length)notes.add('Word 表格里的合计是写死的字，不会自己变。现在写着：'+l.slice(0,4).map(x=>'「'+cut(x,40)+'」').join('、')+'，数变了就一起改')}
 // 序号 1, 2, 3 … goes on counting when a row comes in or goes out.
 const count=(t,fresh=[])=>{const rows=rowsOf(t),h=rows.findIndex(r=>/^(?:序号?|编号|项次|no\.?)$/i.test(cellText(cellsOf(r)[0]||r)));if(h<0)return;const own=rows.slice(h+1).filter(r=>cellsOf(r)[0]&&(/^\d+$/.test(cellText(cellsOf(r)[0]))||fresh.includes(r)&&!cellText(cellsOf(r)[0]))).map(r=>cellsOf(r)[0]),old=own.map(cellText).filter(Boolean).map(Number);if(!old.length||old[0]>2||old.some((n,i)=>i&&n<=old[i-1]))return;let k=1;for(const c of own){if(cellText(c)!==String(k))writeCell(c,String(k));k++}}
 // ---- what is still empty ----
 const HOLE=/\{\{\s*([^{}]{1,40}?)\s*\}\}|｛｛\s*([^｛｝]{1,40}?)\s*｝｝|\$\{\s*([^{}]{1,40}?)\s*\}/g,LINE=/([\p{L}\p{N}（）()、\/]{1,20})\s*[：:]\s*(?:[_＿]{2,}|[ \u3000\t]{3,}|$)/gu
 const holes=()=>[...new Set(every().flatMap(p=>{const t=textOf(p);return [...[...t.matchAll(HOLE)].map(m=>m[1]||m[2]||m[3]),...[...t.matchAll(LINE)].map(m=>m[1])]}))]
 function fill(name,value){
  const k=String(name).trim(),q=k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');let n=0;need(k,'没有写要填的是哪一项')
  const marks=[new RegExp('\\{\\{\\s*'+q+'\\s*\\}\\}|｛｛\\s*'+q+'\\s*｝｝|\\$\\{\\s*'+q+'\\s*\\}'),new RegExp('【\\s*'+q+'\\s*】|\\[\\s*'+q+'\\s*\\]')]
  for(const re of marks){if(n)break;for(const p of every())for(let i=0,m;i<200&&(m=re.exec(textOf(p)));i++){told(p,()=>exchange(p,m.index,m.index+m[0].length,value));n++;if(re.test(value))break}}
  if(n)return n
  // 「甲方：____」 and 「甲方：」 at the end of a line; in a form the empty cell next to the word.
  const line=new RegExp('(?:^|[\\s　。；;，,（(])'+q+'(?:[（(][^（）()]{0,20}[)）])?\\s*[：:]?\\s*?([ \\u3000\\t_＿]*年[ \\u3000\\t_＿]*月[ \\u3000\\t_＿]*日|[_＿]{2,}|[ \\u3000\\t]{2,}|$)')
  for(const p of every()){
   const t=textOf(p),m=line.exec(t),c=inside(p,'tc'),r=c&&inside(c,'tr'),next=r&&cellsOf(r)[cellsOf(r).indexOf(c)+1]
   if(next&&plain(cellText(c))===plain(k)&&!cellText(next).replace(/[_＿\s]/g,'')){setCell(next,value);n++;continue}
   if(!m||!m[1]&&!/[：:]\s*$/.test(t))continue
   const b=m.index+m[0].length,a=b-m[1].length;told(p,()=>exchange(p,a,b,value,{widest:true}));n++
  }
  return n
 }
 // ---- the edits ----
 const DO={
  replace(e){
   const old=String(e.old??''),neu=String(e.new??'');need(old.trim(),'没有写要换掉的字（old）');let n=0
   const loose=new RegExp(old.trim().split(/\s+/).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s*'),'g')
   const run=find=>{for(const p of every()){const hits=find(textOf(p));if(!hits.length)continue;told(p,()=>{for(const [a,b] of hits.reverse())exchange(p,a,b,neu)});n+=hits.length;if(!neu&&!textOf(p).trim()&&!inside(p,'tc')&&!kid(kid(p,'pPr'),'sectPr')&&![...all(p,'drawing')].length)drop(p)}}
   run(t=>{const l=[];for(let i=t.indexOf(old);i>=0;i=t.indexOf(old,i+old.length))l.push([i,i+old.length]);return l});if(!n)run(t=>[...t.matchAll(loose)].map(m=>[m.index,m.index+m[0].length]))
   // read_file shows the number Word puts before a clause; it is not among the words of the file.
   const no=!n&&/^\s*(?:\d+(?:\.\d+)*[.、．)）]?|[（(]?[一二三四五六七八九十]+[）)]?[、.．]?|第[一二三四五六七八九十百\d]+[条章节款])\s*(?=\S)/.exec(old)?.[0];if(no&&neu.startsWith(no.trim())&&every().some(p=>textOf(p).startsWith(old.slice(no.length))))return DO.replace({...e,old:old.slice(no.length),new:neu.slice(no.trim().length).trimStart()})
   need(n,'「'+cut(old,40)+'」在文里找不到，要一字不差。'+(old.includes('\n')?'一次只写一段里的字，跨段的分几处改':'先读一遍看原文'));did.push('「'+cut(old,24)+'」'+(neu?'换成「'+cut(neu,24)+'」':'删掉')+'，'+n+' 处')
  },
  fill(e){const l=Object.entries(e.values||{});need(l.length,'没有写要填什么，values 写成 {"甲方":"…"}');const none=l.filter(([k,v])=>!fill(k,String(v??'')));need(!none.length,'没有找到要填的'+none.map(([k])=>'「'+cut(k,20)+'」').join('')+(h=>h.length?'。文里空着的有：'+h.slice(0,30).map(x=>cut(x,16)).join('、'):'。文里没有看到空着的地方，用 replace 直接换字')(holes()));did.push('填了 '+l.length+' 项：'+cut(l.map(x=>x[0]).join('、'),80))},
  set(e){need(e.row!==undefined&&e.column!==undefined&&'value' in e,'Word 表格写 row（哪一行）、column（哪一列）和 value');const t=tableFor(e,e.row),i=rowIn(t,e.row);setCell(cellAt(rowsOf(t)[i],columnIn(t,e.column,i)),String(e.value??''));sums(t)},
  insert_row(e,full=false){
   need(e.after!==undefined,'没有写加在哪一行后面（after）');const t=tableFor(e,e.after),i=rowIn(t,e.after),rows=rowsOf(t),lines=Array.isArray(e.rows)&&e.rows.length?e.rows:Array.from({length:Math.max(1,Number(e.count)||1)},()=>e.values||{})
   const j=e.like!==undefined?rowIn(t,e.like):i===0&&rows[1]&&!/合计|小计|总计/.test(under(rows[1]))?1:i;let last=rows[i];const fresh=[]
   for(const v of lines){
    const r=copy(rows[j],last.up);last.up.kids.splice(last.up.kids.indexOf(last)+1,0,r)
    // Numbers that may stand only once in a file, and bookmarks, stay with the first row.
    const clean=n=>{if(typeof n==='string')return;n.open=n.open.replace(/\s(?:w14:paraId|w14:textId)="[^"]*"/g,'');n.kids=n.kids.filter(k=>!['bookmarkStart','bookmarkEnd'].includes(k.n));n.kids.forEach(clean)};clean(r)
    const head=kid(kid(r,'trPr'),'tblHeader');if(head)drop(head)
    if(!full)for(const c of cellsOf(r)){const m=merged(c);if(begins(m))m.open='<'+m.q+'/>';writeCell(c,'')}
    for(const [k,x] of Array.isArray(v)?v.map((x,k)=>[k,x]):Object.entries(v))writeCell(Array.isArray(v)?cellsOf(r)[k]||fail('这张表格一行只有 '+cellsOf(r).length+' 格'):cellAt(r,columnIn(t,k,i+1)),String(x??''))
    fresh.push(r);last=r;changes.push({at:where([...all(r,'p')][0]||r),from:'',to:cut(cellsOf(r).map(cellText).join(' | '),120)})
   }
   count(t,fresh);did.push('表格加了 '+lines.length+' 行');sums(t)
  },
  copy_row(e){need(e.row!==undefined,'没有写要照抄哪一行（row）');DO.insert_row({...e,like:e.row,after:e.after??e.row},true)},
  delete_row(e){
   need(e.row!==undefined,'没有写删哪一行（row）');const t=tableFor(e,e.row),rows=rowsOf(t),a=rowIn(t,e.row),b=e.to!==undefined?rowIn(t,e.to):a+Math.max(1,Number(e.count)||1)-1;need(b>=a&&b<rows.length,'只有 '+rows.length+' 行');need(b-a+1<rows.length,'不能把整张表格的行都删掉，要去掉整张表用 replace 换字，或者重新写一份')
   for(let i=a;i<=b;i++)changes.push({at:'第 '+(tables().indexOf(t)+1)+' 张表第 '+(i+1)+' 行',from:cut(cellsOf(rows[i]).map(cellText).join(' | '),120),to:'（删掉）'})
   // A field over several rows that began in a deleted row begins in the next one, with its words.
   const next=rows[b+1];if(next)for(const x of placed(next)){const m=merged(x.c);if(!m||begins(m))continue;for(let i=b;i>=a;i--){const up=placed(rows[i]).find(y=>y.at===x.at),u=up&&merged(up.c);if(!u)break;if(begins(u)){m.open='<'+m.q+' '+prefix(m)+'val="restart"/>';const s=cellText(up.c);if(s&&!cellText(x.c))writeCell(x.c,s);break}}}
   for(let i=a;i<=b;i++)drop(rows[i]);count(t);did.push('表格删了 '+(b-a+1)+' 行');sums(t)
  },
  add_text(e){
   const t=String(e.value??e.new??'').trim();need(t,'没有写要加什么（value）');need(e.after!==undefined,'没有写加在哪一段后面（after 写那一段里的几个字）');const k=plain(e.after),l=[...all(body,'p')].filter(p=>plain(textOf(p)).includes(k)),same=l.filter(p=>plain(textOf(p))===k),hit=same.length===1?same:l;need(hit.length,'没有找到「'+cut(e.after,30)+'」这一段');need(hit.length===1,'「'+cut(e.after,30)+'」有 '+hit.length+' 段都对得上，多写几个字')
   let last=hit[0];for(const x of t.split(/\n+/)){const p=copy(last,last.up),w=prefix(p);last.up.kids.splice(last.up.kids.indexOf(last)+1,0,p);p.open=p.open.replace(/\s(?:w14:paraId|w14:textId)="[^"]*"/g,'');const look=copy(kid([...all(p,'r','p')].find(r=>kid(r,'t')),'rPr')||'',null),sect=kid(kid(p,'pPr'),'sectPr');if(sect)drop(sect)
    p.kids=p.kids.filter(k=>k.n==='pPr');const r=put(p,p.kids.at(-1),make(w+'r',[make(w+'t',[esc(x)])]));if(look)put(r,null,look);if(!p.close){p.open=p.open.replace(/\s*\/>$/,'>');p.close='</'+p.q+'>'}last=p;changes.push({at:where(p),from:'',to:cut(x,120)})}
   did.push('加了一段')
  }
 }
 edits.forEach((e,i)=>{const f=Object.hasOwn(DO,e.do||'replace')?DO[e.do||'replace']:null;try{need(f,'Word 文件里没有「'+cut(e.do,20)+'」这种改法');f(e.do==='set'&&e.cells?fail('Word 文件没有格子编号，用 row 和 column 说是哪一格'):e)}catch(x){if(x.constructor===Error&&edits.length>1)x.message='第 '+(i+1)+' 处：'+x.message;throw x}})
 pages.forEach(([part,t],i)=>{const v=flat(t);if(v!==was[i])parts.put(part,v)})
 return {bytes:parts.save(),did,changes,unsure:[],notes:[...notes],left:holes().slice(0,30)}
}
