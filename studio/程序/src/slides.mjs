// Slides without any outside program: a list of {layout,title,points,pictures,table} becomes a real .pptx whose text,
// tables and pictures can be edited, and the same pages as HTML, from which the PDF is printed.
// Both are drawn from one plan (place), so what is checked in the PDF is what stands in the .pptx.
// The look: white, black type, wide margins, one accent colour of the firm at most.
import {Pack,isFigures,wide} from './office.mjs'
const {writeZip,relsXml,typesXml,rootRels,coreXml,appXml,DOC_TYPES,esc,XML,NS,FONT}=Pack
export const LAYOUTS={cover:'封面',points:'标题和要点',picture:'图和文字',grid:'多张图',table:'表格',closing:'结尾'}
const W=13.333,H=7.5,SIDE=.9,INNER=W-2*SIDE,TOP=.72,BODY=1.85,FLOOR=6.65   // inches
const INK='1A1A1A',SOFT='737373',LINE='D9D9D9',PALE='F2F1EF'
const list=v=>Array.isArray(v)?v:[],str=v=>String(v??'').trim()
// ---------- what the model wrote → what is drawn ----------
const NAMES={title:'cover',封面:'cover',text:'points',content:'points',bullets:'points',要点:'points',图文:'picture',image:'picture',pictures:'grid',gallery:'grid',图片:'grid',表格:'table',end:'closing',结尾:'closing',thanks:'closing'}
export function tidy(slides){
 return list(slides).filter(s=>s&&typeof s==='object').map((s,i,all)=>{
  const pictures=list(s.pictures).map(p=>typeof p==='string'?{file:p}:p).filter(p=>str(p?.file)).map(p=>({file:str(p.file),...(str(p.caption)?{caption:str(p.caption)}:{}),...(p.whole?{whole:true}:{})}))
  const table=s.table&&list(s.table.rows).length?{columns:list(s.table.columns).map(str),rows:s.table.rows.map(r=>list(r).map(c=>c===null||c===undefined?'':typeof c==='number'?c.toLocaleString('en-US',{maximumFractionDigits:6}):String(c)))}:null,points=list(s.points).map(str).filter(Boolean)
  const asked=LAYOUTS[s.layout]?s.layout:NAMES[s.layout]||'',guess=table?'table':pictures.length>1?'grid':pictures.length?'picture':!i&&!points.length?'cover':i===all.length-1&&i&&!points.length?'closing':'points'
  return {layout:asked==='table'&&!table||['picture','grid'].includes(asked)&&!pictures.length||asked==='points'&&guess!=='closing'&&guess!=='cover'?guess:asked||guess,title:str(s.title),...(str(s.subtitle)?{subtitle:str(s.subtitle)}:{}),...(points.length?{points}:{}),...(pictures.length?{pictures}:{}),...(table?{table}:{})}
 }).filter(s=>s.title||s.points||s.pictures||s.table)
}
// The same content as a paper: for reading on the page, for searching, and for the second pair of eyes (docs/brain.md §15).
export function slidesMarkdown(slides){
 const cell=c=>String(c).replace(/[|\n]/g,' ')
 return slides.map((s,i)=>['## 第 '+(i+1)+' 页　'+(s.title||LAYOUTS[s.layout]),s.subtitle||'',list(s.points).map(p=>'- '+p).join('\n'),s.table?[s.table.columns.length?s.table.columns:s.table.rows[0].map(()=>' '),s.table[' ']||null,...s.table.rows].filter(Boolean).map((r,k)=>'| '+r.map(cell).join(' | ')+' |'+(k?'':'\n|'+r.map(()=>'---|').join(''))).join('\n'):'',list(s.pictures).map(p=>'!['+(p.caption||'')+']('+p.file+')').join('\n')].filter(Boolean).join('\n\n')).join('\n\n')
}
// ---------- measuring ----------
// A Chinese character is as wide as the type is high, a Latin one about half of it.
const linesIn=(text,size,w)=>String(text).split('\n').reduce((n,l)=>n+Math.max(1,Math.ceil(wide(l)*size/144*1.03/w)),0)
const PITCH=1.5                                    // line to line, in type sizes; written out in points so that every font keeps it
const tall=(paras,size,w,gap=0)=>paras.reduce((n,p)=>n+linesIn(p,size,w)*size*PITCH/72+gap,0)
const fitted=(paras,sizes,w,h,gap=0)=>sizes.find(s=>tall(paras,s,w,gap)<=h)
// The first lines of a text that is longer than a page, and the rest. A sentence is not torn when it can be helped.
function chop(text,size,w,lines){
 const max=w*144/size/1.03;let at=0,n=0,x=0
 for(const c of text){const v=c==='\n'?0:wide(c);if(!n)n=1;if(c==='\n'||x+v>max){if(++n>lines)break;x=0}x+=v;at+=c.length}
 if(at>=text.length)return [text,'']
 const stop=Math.max(...['\n','。','；','！','？'].map(c=>text.lastIndexOf(c,at-1)))+1;if(stop>at*.6)at=stop
 const a=text.slice(0,at).trimEnd(),b=text.slice(at).trimStart();return a.split('**').length%2?[a,b]:[a+'**','**'+b]
}
const whole=(p,size,w,h)=>{const lines=Math.floor((h-.2)*72/size/PITCH),out=[];for(let rest=p;rest;){const [a,b]=chop(rest,size,w,lines);out.push(a);rest=b}return out}
const clean=t=>String(t).replace(/\*\*([^*]+)\*\*/g,'$1')
// **words** are bold, and so is the short head of 「材质：浅色橡木」.
function runs(t){
 if(/\*\*[^*]+\*\*/.test(t))return t.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(x=>/^\*\*/.test(x)?{t:x.slice(2,-2),b:true}:{t:x})
 const m=/^([^：:，。,\d]{2,10}[：:])(?!\/\/)([\s\S]+)$/.exec(t);return m?[{t:m[1],b:true},{t:m[2]}]:[{t}]
}
// ---------- the plan: boxes in inches ----------
const text=(x,y,w,h,size,paras,o={})=>({k:'text',x,y,w,h,size,paras:paras.map(p=>typeof p==='string'?{runs:[{t:p}]}:p),color:INK,...o})
const heading=(t,w=INNER)=>{const size=fitted([t],[28,26,24,22,20],w,.95)||18;return text(SIDE,TOP,w,.95,size,[t],{ph:'title',bold:true,anchor:'t'})}
// Cut so that the frame is full and nothing is stretched. A picture that would lose too much, or a drawing, is shown whole.
function frame(p,x,y,w,h,{least=.56}={}){
 if(!p?.pic)return [{k:'rect',x,y,w,h,fill:PALE},text(x+.2,y+h/2-.25,w-.4,.5,12,['这张图片已经不在了'],{color:SOFT,align:'c'})]
 const r=p.pic.w/p.pic.h,f=w/h,seen=Math.min(r/f,f/r)
 if(p.whole||seen<least){const k=r>f?[w,w/r]:[h*r,h];return [{k:'pic',x:x+(w-k[0])/2,y:y+(h-k[1])/2,w:k[0],h:k[1],pic:p.pic,crop:[0,0,0,0],alt:p.caption||''}]}
 const c=(1-seen)/2;return [{k:'pic',x,y,w,h,pic:p.pic,crop:r>f?[c,0,c,0]:[0,c,0,c],alt:p.caption||''}]
}
const captionHigh=(t,w)=>t?Math.min(6,linesIn(t,12,w))*.25+.09:0
const caption=(t,x,y,w)=>text(x,y,w,captionHigh(t,w),12,[t],{color:SOFT})
// As many points as fit go on one page; the rest goes on, nothing is dropped.
function flow(points,w,h,sizes=[20,18,17,16]){
 const plain=points.map(clean),size=fitted(plain,sizes,w-.3,h,.16);if(size)return [{size,points}]
 const small=sizes.at(-1),out=[];let page=[],used=0
 for(const p of points.flatMap(p=>whole(p,small,w-.3,h))){const n=tall([clean(p)],small,w-.3,.16);if(page.length&&used+n>h){out.push({size:small,points:page});page=[];used=0}page.push(p);used+=n}
 return [...out,{size:small,points:page}]
}
const bullets=(v,x,y,w,h)=>text(x,y,w,h,v.size,v.points.map(p=>({runs:runs(p),bullet:v.points.length>1})),{ph:'body',gap:.16})
const more=(t,i)=>i?t+'（续）':t
// What a layout has no place for follows on a page of its own: a table under pictures, a second picture of the cover, a text
// too long for a cover. Nothing that was written is left out.
function pagesOf(s,ctx){
 const pics=list(s.pictures).map(p=>({...p,pic:ctx.pictureOf(p.file)})),rest=(n,o={})=>[...(o.points?pagesOf({layout:'points',title:s.title,points:o.points},ctx):[]),...(s.table&&s.layout!=='table'?pagesOf({layout:'table',title:s.title,table:s.table},ctx):[]),...(pics.length>n?gridPages({title:s.title},pics.slice(n)):[])]
 // The line under a title and what does not fit there.
 const under=(w,h)=>{const all=[s.subtitle,...list(s.points)].filter(Boolean),size=fitted(all.map(clean),[16,15,14,13],w,h);return size?{size,sub:all}:s.subtitle&&tall([clean(s.subtitle)],13,w)<=h?{size:13,sub:[s.subtitle],points:list(s.points)}:{size:13,sub:[],points:all}}
 if(s.layout==='cover'){
  const p=pics[0],w=p?5.6:10.2,size=fitted([s.title],[40,36,32,28],w,2.2)||26,{sub,size:small,points}=under(w,2.1)
  return [{layout:'cover',boxes:[...(p?frame({...p,whole:false},7.2,0,W-7.2,H,{least:.3}):[]),...ctx.mark(SIDE,.8),{k:'rect',x:SIDE,y:4.42,w:.62,h:.05,fill:ctx.accent},
   text(SIDE,2.05,w,2.2,size,[s.title],{ph:'title',bold:true,anchor:'b'}),...(sub.length?[text(SIDE,4.72,w,2.1,small,sub.map(clean),{ph:'body',color:SOFT})]:[])]},...rest(1,{points})]
 }
 if(s.layout==='closing'){
  // Often the code to scan, so it is shown whole.
  const p=pics[0],w=p?7.2:10.2,{sub,size:small,points}=under(w,2.6)
  return [...(points?rest(9,{points}):[]),{layout:'closing',boxes:[...(p?frame({...p,whole:true},W-SIDE-3.4,1.75,3.4,3.9):[]),...ctx.mark(SIDE,.8),{k:'rect',x:SIDE,y:3.72,w:.62,h:.05,fill:ctx.accent},text(SIDE,1.75,w,1.8,fitted([s.title],[34,30,26],w,1.8)||22,[s.title],{ph:'title',bold:true,anchor:'b'}),...(sub.length?[text(SIDE,4.02,w,2.6,small,sub.map(clean),{ph:'body',color:SOFT})]:[])]},...rest(1)]
 }
 if(s.layout==='table')return [...tablePages(s,ctx),...rest(0)]
 if(s.layout==='grid'||s.layout==='picture'&&pics.length>1&&!s.points)return [...gridPages(s,pics),...rest(pics.length)]
 if(s.layout==='picture'){
  // The frame takes the shape of the picture as far as the page allows, so hardly anything is cut off.
  const p=pics[0],r=p.pic?Math.min(1.7,Math.max(.72,p.pic.w/p.pic.h)):1.4,most=wide([s.subtitle,...list(s.points)].join(''))>150?6.6:7.4,w=Math.min(5.5,most/r)*r,x=W-SIDE-w,tw=x-SIDE-.55,y=TOP+.08,h=Math.min(w/r,FLOOR+.2-y-.08-captionHigh(p.caption,w))
  const pages=flow([...(s.subtitle?[s.subtitle]:[]),...list(s.points)],tw,FLOOR-BODY-.35,[18,17,16,15]),size=fitted([s.title],[28,26,24,22,20],tw,1.45)||18
  const out=pages.map((v,i)=>({layout:'picture',boxes:[text(SIDE,TOP,tw,1.45,size,[more(s.title,i)],{ph:'title',bold:true,anchor:'t'}),...(v.points.length?[bullets(v,SIDE,BODY+.35,tw,FLOOR-BODY-.35)]:[]),...frame(p,x,y,w,h),...(p.caption?[caption(p.caption,x,y+h+.08,w)]:[])]}))
  return [...out,...rest(1)]
 }
 return [...flow([...(s.subtitle?[s.subtitle]:[]),...list(s.points)],10.6,FLOOR-BODY).map((v,i)=>({layout:'points',boxes:[heading(more(s.title,i)),bullets(v,SIDE,BODY,10.6,FLOOR-BODY)]})),...rest(0)]
}
function gridPages(s,pics){
 const n=pics.length,sheets=Math.ceil(n/6),out=[],words=[s.subtitle,...list(s.points)].filter(Boolean),lead=words.length&&!fitted([clean(words.join('　'))],[14,13,12,11],INNER,.62)
 if(lead)out.push(...flow(words,10.6,FLOOR-BODY).map((v,i)=>({layout:'points',boxes:[heading(more(s.title,i)),bullets(v,SIDE,BODY,10.6,FLOOR-BODY)]})))
 for(let at=0,i=0;i<sheets;i++){
  const part=pics.slice(at,at+Math.ceil((n-at)/(sheets-i)));at+=part.length
  const rows={1:[1],2:[2],3:[3],4:[2,2],5:[3,2],6:[3,3]}[part.length],gap=.22,note=!i&&words.length&&!lead?clean(words.join('　')):'',top=note?BODY+.45:s.title?BODY-.2:TOP,boxes=s.title?[heading(more(s.title,i+(lead?1:0)))]:[]
  if(note)boxes.push(text(SIDE,BODY-.35,INNER,.62,fitted([note],[14,13,12,11],INNER,.62),[note],{ph:'body',color:SOFT}))
  // Pictures of one row are equally high and as wide as their shape asks for. Where the page is too low a third may be cut off,
  // beyond that the row gets narrower instead; long words under narrow pictures then take the room that is left.
  const drawn=(row,room)=>{
   const shape=row.map(p=>p.pic?Math.min(2.4,Math.max(.5,p.pic.w/p.pic.h)):1.4),n=row.length,full=(INNER-gap*(n-1))/shape.reduce((a,v)=>a+v,0),f=Math.min(full,room/.66),w=shape.map(v=>v*f)
   const spare=row.some((p,i)=>p.caption&&linesIn(p.caption,12,w[i])>2)?(INNER-gap*(n-1)-w.reduce((a,v)=>a+v,0))/n:0;return {w,spare,h:Math.min(room,full),cap:Math.max(...row.map((p,i)=>captionHigh(p.caption,w[i]+spare)))}
  }
  // How high the pictures may be depends on the words under them, and the other way round: it settles after a few rounds.
  const parts=rows.map((c,i)=>part.slice(...[i,i+1].map(k=>rows.slice(0,k).reduce((a,v)=>a+v,0)))),roomWith=caps=>Math.max(.8,(FLOOR+.1-top-gap*(rows.length-1)-caps.reduce((a,v)=>a+v,0))/rows.length)
  let caps=rows.map(()=>0),y=top;for(let k=0;k<10;k++){const room=roomWith(caps);caps=caps.map((v,i)=>Math.max(v,drawn(parts[i],room).cap))}
  for(const [i,row] of parts.entries()){
   const {w,h,spare}=drawn(row,roomWith(caps));let x=SIDE
   for(const [q,p] of row.entries()){boxes.push(...frame(p,x,y,w[q],h,{least:.3}));if(p.caption)boxes.push(caption(p.caption,x,y+h+.04,w[q]+spare));x+=w[q]+spare+gap}
   y+=h+caps[i]+gap
  }
  out.push({layout:'grid',boxes})
 }
 return out
}
function tablePages(s,ctx){
 const {rows}=s.table,n=Math.max(s.table.columns.length,...rows.map(r=>r.length)),head=s.table.columns.length?Array.from({length:n},(_,k)=>s.table.columns[k]||''):null,full=rows.map(r=>Array.from({length:n},(_,k)=>clean(r[k]??'')))
 const want=Array.from({length:n},(_,k)=>Math.min(46,Math.max(5,...(head?[wide(head[k])]:[]),...full.slice(0,200).map(r=>Math.max(...r[k].split('\n').map(wide)))))+3),sum=want.reduce((a,v)=>a+v,0)
 // A figure or a word is never broken: the type gets smaller first. A narrow table keeps its natural width instead of being pulled across the page.
 const solid=c=>Math.max(0,...String(c).split(/[\s\u2e80-\uffef]+/).map(x=>Math.min(wide(x),26))),need=want.map((_,k)=>Math.max(1,...(head?[solid(head[k])]:[]),...full.map(r=>solid(r[k])))),least=z=>need.map(v=>v*z/144*1.08+.2),sumOf=l=>l.reduce((a,v)=>a+v,0)
 const natural=Math.min(INNER,n>4?INNER:Math.max(8.5,sum*14/144*1.35)),w=sumOf(least(12))>natural?INNER:natural,right=Array.from({length:n},(_,k)=>k>0&&isFigures(full.map(r=>r[k])))
 const colsAt=z=>{const min=least(z),spare=w-sumOf(min),fair=want.map(v=>w*(.2/n+.8*v/sum));if(spare<=0)return min.map(v=>v*w/sumOf(min));const less=fair.map((v,k)=>Math.max(0,v-min[k])),all=sumOf(less)||1;return min.map((v,k)=>v+spare*less[k]/all)}
 const high=(r,z,cols)=>Math.max(.36,...r.map((c,k)=>linesIn(c,z,cols[k]-.2)*z*1.4/72+.18)),note=[s.subtitle,...list(s.points)].filter(Boolean).map(clean),foot=note.length?tall(note,12,INNER)+.15:0,room=FLOOR-BODY-foot
 const total=z=>{const cols=colsAt(z);return [...(head?[head]:[]),...full].reduce((a,r)=>a+high(r,z,cols),0)},holds=z=>sumOf(least(z))<=w
 const size=[14,13,12].find(z=>holds(z)&&total(z)<=room)||[12,11,10,9,8].find(holds)||7,cols=colsAt(size),out=[],top=head?high(head,size,cols):0,line=size*1.4/72;let page=[],used=top;const turn=()=>{if(page.length)out.push(page);page=[];used=top}
 for(let r of full){
  let h=high(r,size,cols);if(h<=room-top){if(used+h>room)turn()}
  else for(;h>room-used;h=high(r,size,cols)){
   const lines=Math.floor((room-used-.18)/line);if(lines<4&&page.length){turn();continue}
   const parts=r.map((c,k)=>chop(c,size,cols[k]-.2,Math.max(1,lines))),cells=parts.map(p=>p[0]);page.push({cells,h:high(cells,size,cols)});turn();r=parts.map(p=>p[1])
  }
  page.push({cells:r,h});used+=h
 }
 turn()
 return out.map((p,i)=>({layout:'table',boxes:[heading(more(s.title,i)),{k:'table',x:SIDE,y:BODY-.1,w,cols,size,right,rows:[...(head?[{cells:head,h:top,head:true}]:[]),...p.map(r=>({...r,sum:/^(?:合计|总计|小计|共计)/.test(r.cells[0]||'')}))]},...(foot&&i===out.length-1?[text(SIDE,BODY+.1+top+p.reduce((a,r)=>a+r.h,0),INNER,foot,12,note,{ph:'body',color:SOFT})]:[])]}))
}
// → {pages:[{layout,boxes}], ...}. pictures: reference → {bytes,mime,ext,w,h}, as eyes.mjs prepares them.
export function place({title='',slides=[],pictures=new Map(),firm='',accent='',logo=null}){
 const color=/^#?[0-9a-f]{6}$/i.test(accent)?accent.replace('#','').toUpperCase():INK
 const mark=(x,y)=>{const out=[];let at=x;if(logo?.w){const h=.5,w=Math.min(2.4,h*logo.w/logo.h);out.push({k:'pic',x,y,w,h:w*logo.h/logo.w,pic:logo,crop:[0,0,0,0],alt:firm});at+=w+.18}if(firm)out.push(text(at,y+(logo?.w?.06:0),5,.4,13,[firm],{color:INK}));return out}
 const ctx={accent:color,mark,pictureOf:f=>pictures.get(f)||null},pages=tidy(slides).flatMap(s=>pagesOf(s,ctx))
 for(const [i,p] of pages.entries())if(!['cover','closing'].includes(p.layout)){if(firm)p.boxes.push(text(SIDE,6.93,8,.28,9.5,[firm],{color:SOFT}));p.boxes.push(text(W-SIDE-1,6.93,1,.28,9.5,[String(i+1)],{color:SOFT,align:'r',number:true}))}
 return {title:title||pages[0]?.title||'幻灯片',firm,accent:color,pages}
}
// ---------- .pptx ----------
const E=v=>Math.round(v*914400)
const A='xmlns:a="'+NS+'drawingml/2006/main" xmlns:r="'+NS+'officeDocument/2006/relationships" xmlns:p="'+NS+'presentationml/2006/main"'
const fill=c=>'<a:solidFill><a:srgbClr val="'+c+'"/></a:solidFill>',xfrm=(b,t='a')=>'<'+t+':xfrm><a:off x="'+E(b.x)+'" y="'+E(b.y)+'"/><a:ext cx="'+E(b.w)+'" cy="'+E(b.h)+'"/></'+t+':xfrm>'
const GROUP='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
const runXml=(r,size,color,bold)=>String(r.t).split('\n').map(t=>'<a:r><a:rPr lang="zh-CN" altLang="en-US" sz="'+Math.round(size*100)+'" b="'+(bold||r.b?1:0)+'" dirty="0">'+fill(color)+'</a:rPr><a:t>'+esc(t)+'</a:t></a:r>').join('<a:br/>')
const paraXml=(p,b)=>'<a:p><a:pPr'+(p.bullet?' marL="'+E(.28)+'" indent="-'+E(.28)+'"':' marL="0" indent="0"')+(b.align==='r'?' algn="r"':b.align==='c'?' algn="ctr"':'')+'><a:lnSpc><a:spcPts val="'+Math.round(b.size*PITCH*100)+'"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="'+Math.round((b.gap||0)*7200)+'"/></a:spcAft>'
 +(p.bullet?'<a:buClr><a:srgbClr val="'+SOFT+'"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>':'<a:buNone/>')+'</a:pPr>'+(b.number?'<a:fld id="{5B1E2C3D-0A4F-4C6B-9E7D-2F8A1B3C4D5E}" type="slidenum"><a:rPr lang="zh-CN" altLang="en-US" sz="'+b.size*100+'" dirty="0">'+fill(b.color)+'</a:rPr><a:t>'+esc(p.runs[0].t)+'</a:t></a:fld>':p.runs.map(r=>runXml(r,b.size,b.color,b.bold)).join(''))+'</a:p>'
const BODYPR=b=>'<a:bodyPr vert="horz" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="'+(b.anchor||'t')+'"><a:normAutofit/></a:bodyPr><a:lstStyle/>'
function boxXml(b,id,rel){
 if(b.k==='rect')return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="色块 '+id+'"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>'+xfrm(b)+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'+fill(b.fill)+'<a:ln><a:noFill/></a:ln></p:spPr></p:sp>'
 if(b.k==='text')return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+(b.ph==='title'?'标题':'文字')+' '+id+'"/><p:cNvSpPr'+(b.ph?'><a:spLocks noGrp="1"/></p:cNvSpPr>':' txBox="1"/>')+'<p:nvPr>'+(b.ph?'<p:ph type="'+b.ph+'"'+(b.ph==='body'?' idx="1"':'')+'/>':'')+'</p:nvPr></p:nvSpPr><p:spPr>'+xfrm(b)+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody>'+BODYPR(b)+b.paras.map(p=>paraXml(p,b)).join('')+'</p:txBody></p:sp>'
 if(b.k==='pic'){const c=b.crop.map(v=>Math.round(v*100000));return '<p:pic><p:nvPicPr><p:cNvPr id="'+id+'" name="图片 '+id+'" descr="'+esc(b.alt)+'"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="'+rel(b.pic)+'"/>'+(c.some(Boolean)?'<a:srcRect l="'+c[0]+'" t="'+c[1]+'" r="'+c[2]+'" b="'+c[3]+'"/>':'')+'<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>'+xfrm(b)+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'}
 const none=n=>'<a:'+n+' w="0"><a:noFill/></a:'+n+'>',edge=(n,c,w)=>'<a:'+n+' w="'+w+'">'+fill(c)+'</a:'+n+'>'
 const cell=(c,k,r)=>'<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>'+String(c).split('\n').map(t=>'<a:p><a:pPr algn="'+(b.right[k]?'r':'l')+'"><a:lnSpc><a:spcPts val="'+Math.round(b.size*140)+'"/></a:lnSpc></a:pPr>'+(t?runXml({t},b.size,INK,r.head||r.sum):'')+'<a:endParaRPr lang="zh-CN" sz="'+b.size*100+'"/></a:p>').join('')+'</a:txBody><a:tcPr marL="'+(k?E(.1):0)+'" marR="'+(k<b.cols.length-1?E(.1):b.right[k]?0:E(.1))+'" marT="'+E(.08)+'" marB="'+E(.08)+'" anchor="ctr">'+none('lnL')+none('lnR')+(r.sum?edge('lnT',INK,9525):none('lnT'))+(r.head?edge('lnB',INK,12700):edge('lnB',LINE,6350))+'<a:noFill/></a:tcPr></a:tc>'
 return '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="'+id+'" name="表格 '+id+'"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'+xfrm({...b,h:b.rows.reduce((n,r)=>n+r.h,0)},'p')+'<a:graphic><a:graphicData uri="'+NS+'drawingml/2006/table"><a:tbl><a:tblPr'+(b.rows[0].head?' firstRow="1"':'')+'/><a:tblGrid>'+b.cols.map(w=>'<a:gridCol w="'+E(w)+'"/>').join('')+'</a:tblGrid>'+b.rows.map(r=>'<a:tr h="'+E(r.h)+'">'+r.cells.map((c,k)=>cell(c,k,r)).join('')+'</a:tr>').join('')+'</a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
}
const BG='<p:bg><p:bgPr>'+fill('FFFFFF')+'<a:effectLst/></p:bgPr></p:bg>'
// Where title and text stand when the boss adds a page of his own in PowerPoint.
const PLACES={cover:[[SIDE,2.05,10.2,2.2,40,'b'],[SIDE,4.72,10.2,1.7,16]],points:[[SIDE,TOP,INNER,.95,28],[SIDE,BODY,10.6,FLOOR-BODY,20]],picture:[[SIDE,TOP,4.2,1.45,28],[SIDE,BODY+.35,4.2,FLOOR-BODY-.35,18]],grid:[[SIDE,TOP,INNER,.95,28],[SIDE,BODY-.35,INNER,.62,14]],table:[[SIDE,TOP,INNER,.95,28],[SIDE,6.1,INNER,.5,12]],closing:[[SIDE,1.75,10.2,1.8,34,'b'],[SIDE,4.02,10.2,2.2,16]]}
const holder=(kind,[x,y,w,h,size,anchor='t'],id)=>'<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+(kind==='title'?'标题':'文字')+'"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="'+kind+'"'+(kind==='body'?' idx="1"':'')+'/></p:nvPr></p:nvSpPr><p:spPr>'+xfrm({x,y,w,h})+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="'+anchor+'"><a:normAutofit/></a:bodyPr><a:lstStyle><a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="'+size*100+'"/></a:lvl1pPr></a:lstStyle><a:p><a:r><a:rPr lang="zh-CN"/><a:t>'+(kind==='title'?'标题':'文字')+'</a:t></a:r></a:p></p:txBody></p:sp>'
export function writePptx(input){
 const plan=place(input),media=new Map(),kinds=Object.keys(LAYOUTS),files=[]
 const part=p=>{if(!media.has(p))media.set(p,'image'+(media.size+1)+'.'+p.ext);return media.get(p)}
 for(const [i,p] of plan.pages.entries()){
  const rels=[['rId1','slideLayout','../slideLayouts/slideLayout'+(kinds.indexOf(p.layout)+1)+'.xml']],mine=new Map(),rel=pic=>{if(!mine.has(pic)){mine.set(pic,'rId'+(rels.length+1));rels.push([mine.get(pic),'image','../media/'+part(pic)])}return mine.get(pic)}
  const body=p.boxes.map((b,k)=>boxXml(b,k+2,rel)).join('')
  files.push(['ppt/slides/slide'+(i+1)+'.xml',XML+'<p:sld '+A+'><p:cSld><p:spTree>'+GROUP+body+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'],['ppt/slides/_rels/slide'+(i+1)+'.xml.rels',relsXml(rels)])
 }
 const n=plan.pages.length,main='officedocument.presentationml.',lvl=(k,size,bold)=>'<a:lvl'+k+'pPr marL="0" indent="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/><a:defRPr sz="'+size+'" b="'+(bold?1:0)+'" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl'+k+'pPr>'
 const font=t=>'<a:'+t+'Font><a:latin typeface="'+FONT+'"/><a:ea typeface="'+FONT+'"/><a:cs typeface="Arial"/></a:'+t+'Font>',color=(k,v)=>'<a:'+k+'><a:srgbClr val="'+v+'"/></a:'+k+'>'
 const theme=XML+'<a:theme xmlns:a="'+NS+'drawingml/2006/main" name="简洁"><a:themeElements><a:clrScheme name="简洁">'+color('dk1',INK)+color('lt1','FFFFFF')+color('dk2','404040')+color('lt2',PALE)+color('accent1',plan.accent)+color('accent2',SOFT)+color('accent3','A6A6A6')+color('accent4','BFB8AD')+color('accent5','8C8577')+color('accent6',LINE)+color('hlink',INK)+color('folHlink',SOFT)+'</a:clrScheme><a:fontScheme name="简洁">'+font('major')+font('minor')+'</a:fontScheme><a:fmtScheme name="简洁"><a:fillStyleLst>'+'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+[6350,12700,19050].map(w=>'<a:ln w="'+w+'"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>').join('')+'</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+'</a:effectStyleLst><a:bgFillStyleLst>'+'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
 return writeZip([
  ['[Content_Types].xml',typesXml([['ppt/presentation.xml',main+'presentation.main'],['ppt/slideMasters/slideMaster1.xml',main+'slideMaster'],...kinds.map((_,i)=>['ppt/slideLayouts/slideLayout'+(i+1)+'.xml',main+'slideLayout']),...plan.pages.map((_,i)=>['ppt/slides/slide'+(i+1)+'.xml',main+'slide']),['ppt/theme/theme1.xml','officedocument.theme'],['ppt/presProps.xml',main+'presProps'],['ppt/viewProps.xml',main+'viewProps'],['ppt/tableStyles.xml',main+'tableStyles'],...DOC_TYPES],[...media.keys()])],
  ['_rels/.rels',rootRels('ppt/presentation.xml')],
  ['ppt/presentation.xml',XML+'<p:presentation '+A+' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+plan.pages.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(10+i)+'"/>').join('')+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'],
  ['ppt/_rels/presentation.xml.rels',relsXml([['rId1','slideMaster','slideMasters/slideMaster1.xml'],['rId2','theme','theme/theme1.xml'],['rId3','presProps','presProps.xml'],['rId4','viewProps','viewProps.xml'],['rId5','tableStyles','tableStyles.xml'],...plan.pages.map((_,i)=>['rId'+(10+i),'slide','slides/slide'+(i+1)+'.xml'])])],
  ['ppt/presProps.xml',XML+'<p:presentationPr '+A+'/>'],['ppt/viewProps.xml',XML+'<p:viewPr '+A+'/>'],['ppt/tableStyles.xml',XML+'<a:tblStyleLst xmlns:a="'+NS+'drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>'],['ppt/theme/theme1.xml',theme],
  ['ppt/slideMasters/slideMaster1.xml',XML+'<p:sldMaster '+A+'><p:cSld>'+BG+'<p:spTree>'+GROUP+holder('title',PLACES.points[0],2)+holder('body',PLACES.points[1],3)+'</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>'+kinds.map((_,i)=>'<p:sldLayoutId id="'+(2147483649+i)+'" r:id="rId'+(i+1)+'"/>').join('')+'</p:sldLayoutIdLst><p:txStyles><p:titleStyle>'+lvl(1,2800,true)+'</p:titleStyle><p:bodyStyle>'+[2000,1800,1600,1600,1600].map((z,i)=>lvl(i+1,z)).join('')+'</p:bodyStyle><p:otherStyle>'+lvl(1,1800)+'</p:otherStyle></p:txStyles></p:sldMaster>'],
  ['ppt/slideMasters/_rels/slideMaster1.xml.rels',relsXml([...kinds.map((_,i)=>['rId'+(i+1),'slideLayout','../slideLayouts/slideLayout'+(i+1)+'.xml']),['rId'+(kinds.length+1),'theme','../theme/theme1.xml']])],
  ...kinds.flatMap((k,i)=>[['ppt/slideLayouts/slideLayout'+(i+1)+'.xml',XML+'<p:sldLayout '+A+' preserve="1" userDrawn="1"><p:cSld name="'+LAYOUTS[k]+'"><p:spTree>'+GROUP+holder('title',PLACES[k][0],2)+holder('body',PLACES[k][1],3)+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'],['ppt/slideLayouts/_rels/slideLayout'+(i+1)+'.xml.rels',relsXml([['rId1','slideMaster','../slideMasters/slideMaster1.xml']])]]),
  ...files,...[...media].map(([p,name])=>['ppt/media/'+name,p.bytes]),
  ['docProps/core.xml',coreXml(plan.title,plan.firm)],['docProps/app.xml',appXml]
 ])
}
// ---------- the same pages as HTML ----------
export function slidesHTML(input){
 const plan=place(input),box=b=>'left:'+b.x.toFixed(3)+'in;top:'+b.y.toFixed(3)+'in;width:'+b.w.toFixed(3)+'in;'+(b.h?'height:'+b.h.toFixed(3)+'in;':'')
 const one=b=>{
  if(b.k==='rect')return '<div style="'+box(b)+'background:#'+b.fill+'"></div>'
  if(b.k==='pic'){const [l,t,r,d]=b.crop,w=1-l-r,h=1-t-d;return '<div style="'+box(b)+'overflow:hidden"><img alt="'+esc(b.alt)+'" src="data:'+b.pic.mime+';base64,'+b.pic.bytes.toString('base64')+'" style="width:'+100/w+'%;height:'+100/h+'%;left:'+-100*l/w+'%;top:'+-100*t/h+'%"></div>'}
  if(b.k==='text'){const tag=b.ph==='title'?'h2':'div';return '<div class="tx" style="'+box(b)+'font-size:'+b.size+'pt;line-height:'+PITCH+';color:#'+b.color+';'+(b.anchor==='b'?'justify-content:flex-end;':'')+(b.align?'text-align:'+({r:'right',c:'center'})[b.align]+';':'')+'">'+b.paras.map(p=>'<'+tag+' class="'+(p.bullet?'bu':'')+'" style="'+(b.bold?'font-weight:700;':'')+(b.gap?'margin-bottom:'+b.gap+'in':'')+'">'+p.runs.map(r=>(r.b?'<b>':'')+esc(r.t).replaceAll('\n','<br>')+(r.b?'</b>':'')).join('')+'</'+tag+'>').join('')+'</div>'}
  return '<table style="'+box(b)+'font-size:'+b.size+'pt"><colgroup>'+b.cols.map(w=>'<col style="width:'+w.toFixed(3)+'in">').join('')+'</colgroup>'+b.rows.map(r=>'<tr class="'+(r.head?'hd':r.sum?'su':'')+'" style="height:'+r.h.toFixed(3)+'in">'+r.cells.map((c,k)=>'<td'+(b.right[k]?' class="r"':'')+'>'+esc(c).replaceAll('\n','<br>')+'</td>').join('')+'</tr>').join('')+'</table>'
 }
 return '<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><title>'+esc(plan.title)+'</title><style>@page{size:13.333in 7.5in;margin:0}*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;background:#e9e9e7;font-family:"Microsoft YaHei","微软雅黑","PingFang SC","Noto Sans CJK SC",sans-serif;color:#'+INK+'}'
  +'section{position:relative;width:13.333in;height:7.5in;margin:24px auto;background:#fff;overflow:hidden;break-after:page;break-inside:avoid}section>*{position:absolute}img{position:absolute;max-width:none}.tx{display:flex;flex-direction:column;overflow-wrap:anywhere}h2{margin:0;font-size:inherit}.bu{padding-left:.28in;position:relative}.bu::before{content:"•";position:absolute;left:0;color:#'+SOFT+'}'
  +'table{border-collapse:collapse;table-layout:fixed;line-height:1.4}td{padding:.08in .1in;border-bottom:.5pt solid #'+LINE+';vertical-align:middle;overflow-wrap:anywhere}td:first-child{padding-left:0}td.r{text-align:right}td.r:last-child{padding-right:0}.hd td{font-weight:700;border-bottom:1pt solid #'+INK+'}.su td{font-weight:700;border-top:.75pt solid #'+INK+'}aside{position:fixed;inset:auto 0 0;padding:12px 20px;background:#1f2933;color:#fff;font-size:14px;text-align:center}@media print{aside{display:none}body{background:#fff}section{margin:0}}</style></head><body>'
  +plan.pages.map(p=>'<section>'+p.boxes.map(one).join('')+'</section>').join('')+(input.hint?'<aside>'+esc(input.hint)+'</aside>':'')+'</body></html>\n'
}
