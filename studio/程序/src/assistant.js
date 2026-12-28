// The chat with the built-in assistant. Server contract: docs/brain.md §6.
// ChatKit holds the parts without page state (Markdown, stream events, grouping), so the tests can run them in Node.
const ChatKit=(()=>{
 // ---------- Markdown → tree. Nothing here ever produces HTML text: the tree becomes DOM nodes in render(). ----------
 const INLINE=new RegExp([
  '\\\\([\\\\`*_{}\\[\\]()#+\\-.!~|>])',                                                      // 1 escaped character
  '(`{1,3})(?!`)([^\\n]{0,1000}?[^`\\n])\\2(?!`)',                                              // 2,3 code
  '\\*\\*((?:(?!\\*\\*)[^\\n]){1,2000})\\*\\*',                                                // 4 bold
  '\\*(?![\\s*])([^*\\n]{0,500}[^\\s*])\\*(?!\\*)',                                             // 5 italic
  '~~([^~\\n]{1,500})~~',                                                                      // 6 struck out
  '!?\\[([^\\[\\]\\n]{0,300})\\]\\(\\s{0,3}<?((?:[^()\\s<>]|\\([^()\\s<>]{0,200}\\)){1,2000})>?(?:\\s{1,3}["\'][^"\'\\n]{0,200}["\'])?\\s{0,3}\\)', // 7,8 link
  '(https?:\\/\\/[A-Za-z0-9\\-._~:/?#@!$&\'()*+,;=%\\[\\]]{1,2000})',                           // 9 bare address
  '(<br\\s{0,3}\\/?>)'                                                                         // 10 line break
 ].join('|'),'gi')
 // The model now and then leaves out the 「ref:」 in front of a record it names; the link works all the same.
 const REF=/^(?:ref:(?=[a-z]{2,12}:)|(?=(?:doc|file|project|task|work|event|entry|ledger|note|lesson|memory|person|memo):[A-Za-z0-9]))([a-z]{2,12}:[A-Za-z0-9_.:-]{1,120})$/
 // Browsers send a cookie to every port of the same address. A program on this computer is opened under the other name
 // of the same place, so it never receives the workbench's own.
 function apart(u){
  const here=typeof location==='undefined'?null:location,other={'127.0.0.1':'localhost',localhost:'127.0.0.1'}[u.hostname]
  if(other&&here?.hostname===u.hostname&&here.port!==u.port)u.hostname=other
  return u
 }
 // Only web pages and records of this workbench become links; everything else stays plain text.
 function target(href){
  const r=REF.exec(href);if(r)return {ref:r[1]}
  try{const u=apart(new URL(href));if(u.protocol==='http:'||u.protocol==='https:')return {href:u.href,host:u.hostname}}catch{}
  return null
 }
 const bareHost=t=>/^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[:/?#]|$)/i.exec(String(t).trim())?.[1]?.toLowerCase()||''
 function inline(text,depth=0){
  const out=[],put=t=>{if(!t)return;if(typeof out.at(-1)==='string')out[out.length-1]+=t;else out.push(t)}
  if(depth>4){put(text);return out}
  let at=0
  INLINE.lastIndex=0
  const found=[];for(let m;(m=INLINE.exec(text));)found.push(m)
  for(const m of found){
   const before=text[m.index-1]||''
   put(text.slice(at,m.index));at=m.index+m[0].length
   if(m[1]!=null)put(m[1])
   else if(m[3]!=null)out.push({t:'code',v:m[3].trim()||m[3]})
   else if(m[4]!=null)m[4].trim()?out.push({t:'b',c:inline(m[4].trim(),depth+1)}):put(m[0])
   // 3*4*5 is a sum, not emphasis.
   else if(m[5]!=null)/[0-9A-Za-z*]/.test(before)?put(m[0]):out.push({t:'i',c:inline(m[5],depth+1)})
   else if(m[6]!=null)out.push({t:'s',c:inline(m[6],depth+1)})
   else if(m[8]!=null){
    const to=target(m[8]),label=m[7].trim()||(to?.host||'')
    if(!to){put(label);continue}
    const shown=bareHost(label)
    // A label that names another site than the real one gets the real one written next to it.
    out.push({t:to.ref?'ref':'a',...to,c:inline(label,depth+3),...(to.href&&shown&&shown!==to.host?{real:to.host}:{})})
   }else if(m[9]!=null){
    let u=m[9].replace(/[.,;:!?'*]+$/,'');if(u.endsWith(')')&&!u.includes('('))u=u.replace(/\)+$/,'')
    const to=target(u)
    if(to)out.push({t:'a',...to,c:[u.length>64?u.slice(0,60)+'…':u]});else put(u)
    put(m[9].slice(u.length))
   }else out.push({t:'br'})
  }
  put(text.slice(at))
  return out
 }
 const FENCE=/^ {0,3}(`{3,}|~{3,}) *([^`]*)$/,HEAD=/^ {0,3}(#{1,6})(?: +|(?=[\u3400-\u9fff]))(.*?)(?: +#+)? *$/,RULE=/^ {0,3}(?:(?:- *){3,}|(?:\* *){3,}|(?:_ *){3,})$/,QUOTE=/^ {0,3}> ?/
 // 「1.核对尺寸」 without a space is a list item too; 「1.5 倍」 is not.
 const ITEM=/^( *)(?:([-*+•])|(\d{1,9})[.)])(?: +(.*)|)$/,TIGHT=/^( *)(\d{1,3})\.(?=[\u3400-\u9fff「（*])(.*)$/
 const RAIL=/^ *\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/
 const isRail=l=>RAIL.test(l)&&(l.includes('|')||/^ *:?-{3,}:? *$/.test(l))
 const itemOf=l=>{
  const m=ITEM.exec(l);if(m)return RULE.test(l)?null:{pad:m[1].length,mark:m[2]?'ul':'ol',no:m[3]?Number(m[3]):0,text:m[4]||'',width:l.length-(m[4]||'').length}
  const t=TIGHT.exec(l);return t?{pad:t[1].length,mark:'ol',no:Number(t[2]),text:t[3],width:l.length-t[3].length}:null
 }
 function cells(line){
  const t=line.trim().replace(/^\|/,'').replace(/(^|[^\\])\|$/,'$1'),out=['']
  for(let i=0,code=false;i<t.length;i++){
   const c=t[i]
   if(c==='\\'&&t[i+1]==='|'){out[out.length-1]+='|';i++;continue}
   if(c==='`')code=!code
   if(c==='|'&&!code)out.push('');else out[out.length-1]+=c
  }
  return out.map(x=>x.trim())
 }
 function blocks(source){return parse(String(source??'').replace(/\r\n?/g,'\n').replace(/\t/g,'    ').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').split('\n'),0)}
 function parse(lines,depth){
  const out=[]
  let i=0
  while(i<lines.length){
   const line=lines[i]
   if(!line.trim()){i++;continue}
   let m=FENCE.exec(line)
   if(m){
    const end=new RegExp('^ {0,3}'+(m[1][0]==='`'?'`':'~')+'{'+m[1].length+',} *$'),body=[]
    for(i++;i<lines.length&&!end.test(lines[i]);)body.push(lines[i++])
    i++;out.push({t:'pre',v:body.join('\n')});continue
   }
   if((m=HEAD.exec(line))&&m[2]){out.push({t:'h',n:m[1].length,c:inline(m[2])});i++;continue}
   if(RULE.test(line)){out.push({t:'hr'});i++;continue}
   if(QUOTE.test(line)&&depth<4){
    const body=[];while(i<lines.length&&QUOTE.test(lines[i]))body.push(lines[i++].replace(QUOTE,''))
    out.push({t:'quote',c:parse(body,depth+1)});continue
   }
   if(line.includes('|')&&i+1<lines.length&&isRail(lines[i+1])){
    const head=cells(line),rail=cells(lines[i+1]),rows=[]
    if(head.length>1||line.trim().startsWith('|')){
     for(i+=2;i<lines.length&&lines[i].trim()&&lines[i].includes('|');)rows.push(cells(lines[i++]))
     const wide=Math.min(40,Math.max(head.length,...rows.map(r=>r.length).slice(0,400)))
     const fit=r=>Array.from({length:wide},(_,k)=>inline(r[k]||''))
     // Figures line up on the right, whatever the model wrote in the ruler line.
     const num=Array.from({length:wide},(_,k)=>{const v=rows.map(r=>(r[k]||'').replace(/\*\*/g,'').trim()).filter(Boolean);return v.length>0&&v.every(x=>/^[-+¥￥$]?\s?\d[\d,，.]*\s?(?:%|元|万|万元|件|个|人|天|次|单|台|斤|公斤|㎡)?$/.test(x)||/^[-—–/]$/.test(x))&&v.some(x=>/\d/.test(x))})
     // On the right nothing wraps, so a column of whole sentences stays on the left even when the ruler says otherwise.
     const brief=k=>rows.every(r=>(r[k]||'').replace(/\*\*/g,'').trim().length<=16)
     out.push({t:'table',head:fit(head),rows:rows.map(fit),align:num.map((n,k)=>n||/-:$/.test(rail[k]||'')&&!/^:/.test(rail[k]||'')&&brief(k)?'end':/^:-+:$/.test(rail[k]||'')?'mid':'')});continue
    }
   }
   const first=itemOf(line)
   if(first&&depth<8){
    const items=[];let cur=null
    while(i<lines.length){
     const l=lines[i],it=itemOf(l)
     if(it&&it.pad<first.pad+2){if(it.mark!==first.mark)break;cur={lines:[it.text],width:Math.min(it.width,it.pad+4)};items.push(cur);i++;continue}
     if(!l.trim()){
      let j=i+1;while(j<lines.length&&!lines[j].trim())j++
      const next=lines[j],n=next!=null&&itemOf(next)
      if(next==null||!(n&&n.pad<first.pad+2&&n.mark===first.mark||/^ */.exec(next)[0].length>=first.pad+2))break
      cur.lines.push('');i++;continue
     }
     if(/^ */.exec(l)[0].length<first.pad+2)break
     cur.lines.push(l.slice(Math.min(cur.width,/^ */.exec(l)[0].length)));i++
    }
    out.push({t:first.mark,...(first.mark==='ol'?{start:first.no}:{}),items:items.map(x=>{
     const box=/^\[([ xX])\] +/.exec(x.lines[0]);if(box)x.lines[0]=x.lines[0].slice(box[0].length)
     return {c:parse(x.lines,depth+1),...(box?{check:box[1]!==' '}:{})}
    })})
    continue
   }
   const para=[line.trim()];i++
   while(i<lines.length){
    const l=lines[i]
    if(!l.trim()||FENCE.test(l)||HEAD.test(l)&&HEAD.exec(l)[2]||RULE.test(l)||QUOTE.test(l)&&depth<4||itemOf(l)&&depth<8||l.includes('|')&&i+1<lines.length&&isRail(lines[i+1]))break
    para.push(l.trim());i++
   }
   out.push({t:'p',c:para.flatMap((l,k)=>k?[{t:'br'},...inline(l)]:inline(l))})
  }
  return out
 }
 // ---------- streaming: what is finished stays, only the last block is drawn again ----------
 // The last place where everything before it can no longer change: a blank line outside a code block, followed by
 // a line that starts something new at the left edge (a list that goes on after a gap is not finished yet).
 function stableCut(text){
  let cut=0,fence='',at=0,blank=false,list=false
  const lines=text.split('\n')
  for(let i=0;i<lines.length-1;i++){
   const l=lines[i],m=/^ {0,3}(`{3,}|~{3,})/.exec(l)
   if(!fence&&/^\S/.test(l)){const it=!!itemOf(l);if(blank&&!(it&&list))cut=at;if(it||blank)list=it}
   if(m){if(!fence)fence=m[1];else if(m[1][0]===fence[0]&&m[1].length>=fence.length&&/^[ `~]*$/.test(l))fence=''}
   blank=!l.trim();at+=l.length+1
  }
  return cut
 }
 // Half-typed marks in the last line are closed or left out, so bold does not flash as stars first.
 function mend(text){
  const nl=text.lastIndexOf('\n'),before=text.slice(0,nl+1)
  let last=text.slice(nl+1)
  const fences=(text.match(/^ {0,3}(?:`{3,}|~{3,})/gm)||[]).length
  if(fences%2)return text
  if(/^ {0,3}(?:`{1,2}|~{1,2})$/.test(last)||/^\s*(?:[-*+•]|#{1,6}|\d{1,3}[.)]?|>|\*\*)?\s*$/.test(last))return before
  // A table shows once its second line is there, not as a line with bars.
  if(/^\s*\|/.test(last)&&!/^\s*\|/.test(before.trimEnd().split('\n').pop()||''))return before
  last=last.replace(/!?\[([^\[\]\n]*)\]\([^)\n]*$/,'$1').replace(/!?\[([^\[\]\n]*)\]?$/,'$1')
  if((last.match(/`+/g)||[]).filter(x=>x.length===1).length%2)last=/`$/.test(last)?last.slice(0,-1):last+'`'
  else{
   last=last.replace(/(^|[^*])\*$/,'$1')
   if((last.match(/\*\*/g)||[]).length%2)last=/\*\*$/.test(last)?last.slice(0,-2):last.trimEnd()+'**'
  }
  return before+last
 }
 // ---------- tree → nodes ----------
 function render(doc,list,{openRef=null}={}){
  const node=(tag,cls,kids)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(kids)n.append(...kids);return n}
  const soft=c=>c.map(x=>{
   if(typeof x==='string')return doc.createTextNode(x)
   if(x.t==='br')return node('br')
   if(x.t==='code'){const n=node('code');n.textContent=x.v;return n}
   if(x.t==='ref'){
    if(!openRef)return node('span','',soft(x.c))
    const n=node('button','chRef',soft(x.c));n.type='button';n.setAttribute('data-act','chat:ref');n.setAttribute('data-ref',x.ref);return n
   }
   if(x.t==='a'){
    const n=node('a','',soft(x.c));n.setAttribute('href',x.href);n.setAttribute('target','_blank');n.setAttribute('rel','noopener noreferrer');n.setAttribute('title',x.href)
    if(x.real)n.append(doc.createTextNode('（'+x.real+'）'))
    return n
   }
   return node({b:'strong',i:'em',s:'s'}[x.t],'',soft(x.c))
  })
  const hard=b=>{
   switch(b.t){
   case 'h':{const n=node(b.n<=2?'h3':'h4','',soft(b.c));return n}
   case 'pre':{const n=node('pre');n.setAttribute('tabindex','0');const c=node('code');c.textContent=b.v;n.append(c);return n}
   case 'hr':return node('hr')
   case 'quote':return node('blockquote','',b.c.map(hard))
   case 'ul':case 'ol':{
    const n=node(b.t);if(b.t==='ol'&&b.start>1)n.setAttribute('start',String(b.start))
    for(const it of b.items){
     const li=node('li',it.check==null?'':'chCheck')
     if(it.check!=null){const s=node('span','chTick');s.textContent=it.check?'✓':'';s.setAttribute('role','img');s.setAttribute('aria-label',it.check?'已完成':'未完成');li.append(s)}
     it.c.forEach((c,k)=>c.t==='p'&&k===0?li.append(...soft(c.c)):li.append(hard(c)))
     n.append(li)
    }
    return n
   }
   case 'table':{
    const wrap=node('div','chTable');wrap.setAttribute('tabindex','0');wrap.setAttribute('role','region');wrap.setAttribute('aria-label','表格，可以左右滑动')
    const t=node('table'),line=(r,tag)=>node('tr','',r.map((c,k)=>{const n=node(tag,b.align[k],soft(c));if(tag==='th')n.setAttribute('scope','col');else if(plain([{t:'p',c}]).trim().length<=10)n.className=(n.className+' one').trim();return n}))
    t.append(node('thead','',[line(b.head,'th')]),node('tbody','',b.rows.map(r=>line(r,'td'))));wrap.append(t);return wrap
   }
   default:return node('p','',soft(b.c))
   }
  }
  return list.map(hard)
 }
 // What 「复制」 puts on the clipboard: readable in WeChat, without Markdown marks.
 function plain(list){
  const soft=c=>c.map(x=>typeof x==='string'?x:x.t==='br'?'\n':x.t==='code'?x.v:x.t==='a'?(t=>t===x.href||x.href.startsWith(t.replace('…',''))?x.href:t+'（'+x.href+'）')(soft(x.c)):soft(x.c)).join('')
  const hard=(b,pad='')=>{
   switch(b.t){
   case 'pre':return b.v
   case 'hr':return ''
   case 'quote':return b.c.map(x=>hard(x,pad)).join('\n')
   case 'ul':case 'ol':return b.items.map((it,i)=>pad+(b.t==='ol'?(b.start||1)+i+'. ':it.check!=null?(it.check?'[已完成] ':'[未完成] '):'· ')+it.c.map((c,k)=>k?(/^[uo]l$/.test(c.t)?'\n'+hard(c,pad+'  '):'\n'+pad+'  '+hard(c)):hard(c)).join('')).join('\n')
   case 'table':return [b.head,...b.rows].map(r=>r.map(soft).join('\t')).join('\n')
   default:return soft(b.c)
   }
  }
  return list.map(b=>hard(b)).filter(Boolean).join('\n\n').replace(/\n{3,}/g,'\n\n').trim()
 }
 // ---------- the event stream ----------
 // Feeds on text as it arrives and returns the finished messages. A message cut in two by the network waits for its rest.
 function reader(){
  let buf=''
  return chunk=>{
   buf+=chunk;const out=[]
   for(let m;(m=/\r?\n\r?\n/.exec(buf));){
    const raw=buf.slice(0,m.index);buf=buf.slice(m.index+m[0].length)
    const data=raw.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).replace(/^ /,'')).join('\n')
    if(data)try{out.push(JSON.parse(data))}catch{}
   }
   return out
  }
 }
 // One event onto one turn. Returns false for something seen before (a stream picked up again overlaps).
 function apply(turn,e){
  if(!e||typeof e!=='object')return false
  if(Number.isFinite(e.n)){if(e.n<=(turn.n||0))return false;turn.n=e.n}
  const items=turn.items||(turn.items=[])
  if(e.t==='item'&&e.item){
   let i=items.findIndex(x=>x.seq===e.item.seq)
   // The page put a receipt up itself after a click; the stream's own copy takes its place.
   if(i<0&&e.item.k==='receipt')i=items.findIndex(x=>x.mine&&x.k==='receipt'&&x.id===e.item.id)
   if(i<0)items.push(e.item);else items[i]=e.item
   items.sort((a,b)=>a.seq-b.seq)
  }else if(e.t==='delta'){
   let x=items.find(x=>x.seq===e.seq)
   if(!x){x={seq:e.seq,k:'text',text:''};items.push(x);items.sort((a,b)=>a.seq-b.seq)}
   if(x.k==='text')x.text+=String(e.text??'')
  }else if(e.t==='turn'&&e.turn){turn.status=e.turn.status||turn.status}
  else if(e.t==='end'&&e.turn){
   const keep=new Map(items.filter(x=>x.undone).map(x=>[x.id,1]))
   Object.assign(turn,e.turn);turn.over=true
   for(const x of turn.items||[])if(x.k==='receipt'&&keep.has(x.id))x.undone=true
  }else if(e.t!=='approval')return false
  return true
 }
 // What the screen shows for one answer: tool lines fold into one row per stretch, receipts into one card. A stretch
 // with commands in it is a job and shows more of itself while it goes on.
 // A step that put a card in front of the boss has done nothing yet. It waits as long as the card does, and then says
 // what he decided.
 function asked(x,items){
  if(!/^等你/.test(x.brief||''))return x
  const card=items.find(y=>y.k==='approval'&&y.seq>x.seq);if(!card)return x
  return card.status==='open'?{...x,held:true}:{...x,brief:{approved:/^等你填/.test(x.brief)?'你填好了':'你同意了',declined:'你没有同意',failed:'没有办成'}[card.status]||'没有办'}
 }
 function rows(items){
  const out=[];let act=null,rec=null,from=0
  for(const x of items||[]){
   if(x.k==='tool'||x.k==='agent'){
    if(!act){act={k:'act',key:'act'+x.seq,items:[]};out.splice(from,0,act)}
    act.items.push(asked(x,items));if(isWork(x)&&act.k==='act'){act.k='job';act.key='job'+act.items[0].seq}
    continue
   }
   if(x.k==='text'){if(!String(x.text||'').trim())continue;out.push({k:'text',key:'text'+x.seq,item:x});act=rec=null;from=out.length;continue}
   if(x.k==='receipt'){if(!rec){rec={k:'receipts',key:'rec'+x.seq,items:[]};out.push(rec)}rec.items.push(x);continue}
   rec=null
   // A program started a second time is the same program: one card, where it was named last.
   if(x.k==='app'){const key='app'+appKey(x),at=out.findIndex(r=>r.key===key);if(at>=0){out.splice(at,1);if(at<from)from--}out.push({k:'app',key,item:x});continue}
   if(['approval','artifact','ask','plan','note'].includes(x.k))out.push({k:x.k,key:x.k+x.seq,item:x})
  }
  return out
 }
 const secs=ms=>ms>=59500?Math.floor(Math.round(ms/1000)/60)+' 分 '+Math.round(ms/1000)%60+' 秒':ms>=950?(ms<9950?(ms/1000).toFixed(1).replace(/\.0$/,''):Math.round(ms/1000))+' 秒':''
 const stepName=x=>x.k==='agent'?(x.name||'岗位助手')+'：'+(x.task||''):x.label||x.name||'查记录'
 // In an answer that is over nothing runs any more, whatever a step said last.
 const stepState=(x,on=true)=>x.status==='running'?(on?'running':'error'):['error','failed','stopped'].includes(x.status)?'error':x.held?'held':'ok'
 const stepIcon=st=>st==='error'?'circle-alert':st==='held'?'clock-3':'check'
 // Steps that went wrong and were not made good by a later one of the same kind. The rest is only told when he unfolds them.
 const unmended=(items,on=true)=>items.filter((x,i)=>stepState(x,on)==='error'&&!items.slice(i+1).some(y=>y.k===x.k&&y.name===x.name&&stepState(y,on)!=='error')).length
 // The one line that stands for a stretch of steps.
 function activity(items,running){
  const busy=running?items.filter(x=>stepState(x)==='running'):[],bad=unmended(items),none=items.every(x=>stepState(x)==='error')
  const took=secs(items.reduce((n,x)=>n+(Number(x.ms)||0),0))
  if(busy.length)return {state:'running',text:stepName(busy.at(-1)),more:items.length>1?'第 '+items.length+' 步':''}
  const names=[...new Set(items.map(stepName))],text=names.slice(0,2).join('、')+(names.length>2?' 等 '+items.length+' 步':'')
  return {state:none?'error':items.some(x=>x.held)?'held':'ok',text,more:[items.find(x=>x.held)?.brief||'',none?'没成':bad?bad+' 步没成':'',took].filter(Boolean).join(' · ')}
 }
 // ---------- work on this computer: commands, what they print, programs that keep running ----------
 const isWork=x=>x?.k==='tool'&&!!x.cmd
 const appKey=x=>x.id+'/'+(x.service||'')
 // The line above the steps of a job. `going` also covers the pauses in which the next step is being thought of, so the
 // words do not flicker a hundred times.
 function jobLine(items,on,going=on){
  const busy=on?items.filter(x=>stepState(x)==='running').length:0,done=items.length-busy,bad=unmended(items,on),none=items.every(x=>stepState(x,on)==='error')
  const took=secs(items.reduce((n,x)=>n+(stepState(x,on)==='running'?0:Number(x.ms)||0),0)),still=on&&(going||busy>0)
  return {state:still?'running':none?'error':items.some(x=>x.held)?'held':'ok',text:done?'做了 '+done+' 步'+(still?'，还在做':''):'正在做',more:[!still&&items.find(x=>x.held)?.brief||'',bad?bad+' 步没成':'',took].filter(Boolean).join(' · ')}
 }
 // Folded, a job shows what runs now, its last few steps, and the ones the boss has opened.
 const lastSteps=(items,on,isOpen=()=>false,keep=3)=>items.filter((x,i)=>i>=items.length-keep||stepState(x,on)==='running'||isOpen(x))
 // Output as a person would see it: no colour codes, a progress bar as it stands now, no half line at the start.
 function outText(t){
  t=String(t??'').replace(/\r\n/g,'\n');const cut=t.length>=1200
  t=t.replace(/\u001b(?:\[[0-9;?]*[ -\/]*[@-~]|\][^\u0007\u001b]{0,400}(?:\u0007|\u001b\\)|[@-Z\\-_])/g,'').split('\n').map(l=>l.replace(/\r+$/,'').split('\r').pop()).join('\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'')
  const nl=t.indexOf('\n');return (cut&&nl>=0&&nl<t.length-1?t.slice(nl+1):t).replace(/^\n+|\s+$/g,'')
 }
 // The boss agrees to exactly this text, so signs that hide or turn round a part of it are written out.
 const exact=t=>String(t??'').replace(/\r\n/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\u{e0000}-\u{e007f}]/gu,c=>'⟨U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')+'⟩')
 // An address that only means something on the computer the program runs on.
 const isHere=host=>/^(?:localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/.test(String(host||''))||/\.localhost$/.test(String(host||''))
 // ---------- the list of conversations ----------
 const dayOf=t=>{const x=new Date(t);return Number.isNaN(x.getTime())?'':x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')}
 function groups(items,now=new Date()){
  const today=dayOf(now),back=n=>{const x=new Date(now);x.setDate(x.getDate()-n);return dayOf(x)},yesterday=back(1),week=back(6),out=new Map()
  const put=(k,x)=>{if(!out.has(k))out.set(k,[]);out.get(k).push(x)}
  const sorted=[...items].sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||'')))
  for(const x of sorted)if(x.pinned)put('置顶',x)
  for(const x of sorted){
   if(x.pinned)continue
   const k=dayOf(x.updated)
   put(!k||k>=today?'今天':k===yesterday?'昨天':k>=week?'最近 7 天':k.slice(0,4)===today.slice(0,4)?Number(k.slice(5,7))+' 月':k.slice(0,4)+' 年',x)
  }
  return [...out].map(([name,list])=>({name,items:list}))
 }
 const clock=t=>{const x=new Date(t);return Number.isNaN(x.getTime())?'':String(x.getHours()).padStart(2,'0')+':'+String(x.getMinutes()).padStart(2,'0')}
 // ---------- files the boss may send ----------
 // Any kind may come. What cannot be read is kept all the same, to be renamed, sorted, packed or converted; the server says which.
 const MAX_FILE=30*1024*1024,MAX_FILES=200
 function fileProblem(size){
  if(!size)return '这是一个空文件'
  if(size>MAX_FILE)return '超过 30 MB 了，拆小一点再发，或者直接放进工作间的文件夹'
  return ''
 }
 const newId=p=>p+Array.from(crypto.getRandomValues(new Uint8Array(15)),x=>(x%36).toString(36)).join('')
 return {blocks,inline,target,apart,render,plain,stableCut,mend,reader,apply,rows,activity,stepName,stepState,stepIcon,secs,isWork,appKey,jobLine,lastSteps,outText,exact,isHere,groups,dayOf,clock,fileProblem,newId,MAX_FILES}
})()
// One chat for the whole page. It lives on <body>, outside #main, so page changes never touch it, and shows as
// a panel beside the page, as a drawer over it, or as the page #assistant (always so on a phone, where the
// browser's own Back button then closes it).
const BossChat=(()=>{
 const K=ChatKit,BASE='/api/v1/brain',LONG_PASTE=8000,MAX_TEXT=2000000
 const draw24=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>'
 // Shapes the shared icon folder does not have.
 const shapes={chat:'<path d="M21 12a8 8 0 0 1-8 8H4l1.8-3.2A8 8 0 1 1 21 12Z"/>',clip:'<path d="m20.5 11.5-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/>',
  stop:'<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>',up:'<path d="M12 19V5m-6 6 6-6 6 6"/>',down:'<path d="M12 5v14m-6-6 6 6 6-6"/>',
  good:'<path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Zm0 0 4-7.5A2.5 2.5 0 0 1 14 5v4h5.3a2 2 0 0 1 2 2.3l-1.2 7.4a2 2 0 0 1-2 1.7H7"/>',bad:'<path d="M17 14V3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1Zm0 0-4 7.5A2.5 2.5 0 0 1 10 19v-4H4.700a2 2 0 0 1-2-2.300L3.900 5.300A2 2 0 0 1 5.900 3.600H17"/>',
  pin:'<path d="M12 17v5M8 3h8l-1 7 3 3v2H6v-2l3-3-1-7Z"/>',dots:'<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>',
  dock:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14.500 4v16"/>'}
 const icon=draw24(shapes.chat)
 // ---------- small builders: every text goes in as text, never as HTML ----------
 const el=(tag,cls='',...kids)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.append(...kids.flat(3).filter(k=>k!=null&&k!==false&&k!==''));return n}
 const pic=name=>{const t=document.createElement('template');t.innerHTML=shapes[name]?draw24(shapes[name]):typeof ic==='function'?ic(name):'';const n=t.content.querySelector('svg')||document.createTextNode('');n.setAttribute?.('aria-hidden','true');return n}
 const button=(label,act,cls='',glyph='',data={})=>{
  const n=el('button',cls,glyph?pic(glyph):'',cls.includes('chIcon')?'':label);n.type='button';n.dataset.act='chat:'+act
  if(cls.includes('chIcon')){n.setAttribute('aria-label',label);n.title=label}
  for(const [k,v] of Object.entries(data))if(v!=null)n.dataset[k]=v
  return n
 }
 const put=(n,...kids)=>{
  // A card drawn again under the finger keeps the keyboard focus where it was.
  const a=document.activeElement,inside=a&&a!==n&&n.contains(a)?[a.dataset.act,a.dataset.id]:null
  n.replaceChildren(...kids.flat(3).filter(k=>k!=null&&k!==false&&k!==''))
  if(inside&&!n.contains(document.activeElement)){const next=[...n.querySelectorAll('[data-act]')].find(x=>x.dataset.act===inside[0]&&x.dataset.id===inside[1]&&!x.disabled);(next||input)?.focus({preventScroll:true})}
 }
 // Children by key: what is still there keeps its node, so nothing on screen flickers or loses its place.
 function keyed(box,specs){
  const old=new Map([...box.children].map(n=>[n.dataset.k,n])),keys=new Set(specs.map(x=>x.key))
  // What is gone leaves first: a node that has to step aside for another loses its focus and its scroll position.
  for(const [k,n] of old)if(!keys.has(k)){n.remove();old.delete(k)}
  let ref=box.firstChild
  for(const x of specs){
   let n=old.get(x.key);const born=!n
   if(n)old.delete(x.key);else{n=x.make();n.dataset.k=x.key}
   if(n===ref)ref=ref.nextSibling;else box.insertBefore(n,ref)
   x.update?.(n,born)
  }
 }
 const media=q=>typeof matchMedia==='function'&&matchMedia(q).matches
 const phone=()=>media('(max-width:720px)'),wide=()=>media('(min-width:1081px)')
 // Pages without a server behind them: the public demonstration and the single file somebody keeps in a browser.
 const local=()=>showcase||!served,plainPage=()=>showcase?'演示页面':'单文件版本'
 const store=(area,key,value)=>{try{if(value===undefined)return JSON.parse(area().getItem(key)||'null');if(value===null)area().removeItem(key);else area().setItem(key,JSON.stringify(value))}catch{}return null}
 const tab=()=>sessionStorage,disk=()=>localStorage
 // ---------- state ----------
 let host=null,input,side,list_,main_,flow,scroll,live,shade,parts={}
 let bound='',cur=null,mode='',opened=false,sideOpen=false,stick=true,news=false,origin=null,from=null
 let threads=new Map(),drafts=new Map(),items=null,find='',finding=0,menu='',naming='',dropping='',trusting=false
 const openSteps=new Set(),busy=new Set(),said=new Map(),arts=new Map(),dirty=new Set(),ears=[]
 // Programs as they stand now, by workshop and name: a card of last week must not claim that something still runs.
 const apps=new Map();let shops={at:0,wait:null,ids:null},calm=0,heard=[],hearing=0
 let S={data:null,at:0,wait:null,fail:''},gate='',waiting=null,painting=0,all=true
 const ready=()=>S.data?.state==='ready'
 const call=(path,o={})=>api(BASE+path,{method:'GET',...o,headers:{'X-Studio-Space':bound,...(o.headers||{})}})
 const send_=(path,body,o={})=>call(path,{method:'POST',body,...o})
 // ---------- status: who the assistant is, what it may do, the words this company uses ----------
 function useStatus(v,quiet=false){
  const was=JSON.stringify([globalThis.deskPrefs,globalThis.ownerAddress])
  if(v.terms&&typeof v.terms==='object')globalThis.deskPrefs=v.terms
  if(v.prefs)globalThis.ownerAddress=v.prefs.address||''
  if(v.prefs?.size){
   const size=v.prefs.size==='特大'?20:v.prefs.size==='大号'?18:16
   document.documentElement.style.fontSize=size===16?'':size+'px';document.documentElement.dataset.daySize=String(size)
  }
  if(!quiet&&was!==JSON.stringify([globalThis.deskPrefs,globalThis.ownerAddress])&&typeof s!=='undefined'&&s&&!isOpenEditor())draw()
 }
 function status(force=false){
  if(local())return Promise.resolve(S.data={state:'local',starters:[],running:[],terms:null})
  bind()
  if(S.wait)return S.wait
  if(!force&&S.data&&Date.now()-S.at<60000)return Promise.resolve(S.data)
  const at=bound
  S.wait=call('/status').then(v=>{
   if(at!==bound)return S.data
   S.data=v;S.at=Date.now();S.fail='';store(disk,'studio.desk.'+at,{terms:v.terms,prefs:v.prefs&&{address:v.prefs.address,size:v.prefs.size}})
   useStatus(v);if(v.state==='ready')gate=''
   for(const f of ears)try{f(v)}catch(e){console.error(e)}
   home_();paint(true)
   if(v.state==='ready'&&waiting){const w=waiting;waiting=null;say(w.text,w);keep(true)}
   return v
  }).catch(e=>{
   if(at===bound){S.fail=e.status===404?'missing':errorText(e);paint(true)}
   throw e
  }).finally(()=>{if(at===bound)S.wait=null})
  return S.wait
 }
 const refresh=()=>status(true).catch(()=>S.data)
 const onReady=f=>{if(typeof f!=='function')return;ears.push(f);if(S.data)f(S.data)}
 // The words and the text size of last time are used until the server has answered, so labels do not jump.
 function boot(){
  if(local())return
  const v=store(disk,'studio.desk.'+space);if(v)useStatus(v,true)
  bind();if(store(tab,'studio.chat.open')&&wide())opened=true
  status().catch(()=>{})
 }
 // ---------- conversations ----------
 const isNew=t=>!t.turns.length&&t.fresh
 function blankThread(){return {id:K.newId('th_'),title:'',turns:[],fresh:true,loaded:true,shown:20}}
 const lastKey=()=>'studio.chat.last.'+bound
 // The chat belongs to one set of records. Switching between the own and the sample records starts it afresh.
 function bind(){
  if(bound===space)return
  // What was half typed stays with the records it was typed for.
  if(bound&&input){draft().text=input.value;keep(true)}
  for(const t of threads.values())for(const x of t.turns)drop(x)
  bound=space;threads=new Map();drafts=new Map();items=null;find='';menu=naming=dropping='';gate='';waiting=null;arts.clear();busy.clear();said.clear();openSteps.clear();apps.clear();shops={at:0,wait:null,ids:null}
  S={data:null,at:0,wait:null,fail:''}
  for(const [k,v] of Object.entries(store(tab,'studio.chat.drafts.'+bound)||{}))drafts.set(k,{text:String(v.text||''),focus:v.focus||null,files:(v.files||[]).map(f=>({...f,key:K.newId('f_')})),after:!!v.after})
  const last=store(tab,lastKey())||store(disk,lastKey())
  cur=blankThread()
  // A conversation of the last hours goes on; a new day starts with a clean page.
  if(last?.id&&Date.now()-last.at<6*36e5&&!local())cur={id:last.id,title:'',turns:[],loaded:false,shown:20}
  threads.set(cur.id,cur);all=true
  // The panel may be open: layout() then loads and draws as if it had just been opened.
  if(host){mode='';sideOpen=false;toComposer()}
 }
 const draftKey=()=>cur.fresh&&!cur.turns.length?'new':cur.id
 function draft(){const k=draftKey();if(!drafts.has(k))drafts.set(k,{text:'',files:[],focus:null});return drafts.get(k)}
 let keepTimer=0
 function keep(now=false){
  clearTimeout(keepTimer)
  const go=()=>{
   if(!bound)return
   const out={},add=(k,v)=>{if(v.text||v.focus||v.files?.some(f=>f.id)){const o=out[k];out[k]={text:[o?.text,v.text].filter(Boolean).join('\n'),focus:o?.focus||v.focus||null,files:[...o?.files||[],...(v.files||[]).filter(f=>f.id).map(({id,name,kind,note})=>({id,name,kind,note}))],...(o?.after||v.after?{after:true}:{})}}}
   // A message that did not get out, or waits for the activation, is only on this page: a reload finds it in the composer.
   for(const t of threads.values())for(const x of t.turns)if(x.status==='unsent')add(t.id,x.user)
   if(waiting){const t=threads.get(waiting.thread);add(!t||isNew(t)?'new':t.id,waiting)}
   for(const [k,v] of drafts)add(k,v)
   store(tab,'studio.chat.drafts.'+bound,Object.keys(out).length?out:null)
  }
  if(now)go();else keepTimer=setTimeout(go,300)
 }
 function remember(){if(!cur.fresh){const v={id:cur.id,at:Date.now()};store(tab,lastKey(),v);store(disk,lastKey(),v)}else{store(tab,lastKey(),null);store(disk,lastKey(),null)}}
 function select(id){
  if(input)draft().text=input.value
  const t=threads.get(id)||{id,title:items?.find(x=>x.id===id)?.title||'',turns:[],loaded:false,shown:20}
  threads.set(id,t);cur=t;stick=true;news=false;remember();toComposer()
  if(!t.loaded)load(t);else if(!t.turns.some(x=>x.live))load(t,true)
  paint(true)
 }
 function fresh(focus=null){
  if(input&&cur)draft().text=input.value
  if(!isNew(cur)){cur=blankThread();threads.set(cur.id,cur)}
  if(focus)draft().focus=focus
  stick=true;news=false;gate='';remember();toComposer();paint(true)
 }
 async function load(t,quiet=false){
  if(local()||t.loading)return
  t.loading=true;t.fail='';if(!quiet)paint(true)
  let gone=false
  try{
   const v=await call('/threads/'+t.id)
   const asked=new Map((v.approvals||[]).map(a=>[a.id,a])),mine=new Map(t.turns.map(x=>[x.id,x]))
   t.title=v.thread.title;t.loaded=true;t.fresh=false
   t.turns=(v.turns||[]).map(x=>{
    const old=mine.get(x.id);if(old?.live)return old
    for(const i of x.items||[])if(i.k==='approval'&&asked.has(i.id))Object.assign(i,{status:asked.get(i.id).status,result:asked.get(i.id).result||i.result})
    return {...x,over:x.status!=='running',n:0}
   })
   for(const x of mine.values())if((x.live||x.unstored||x.status==='unsent')&&!t.turns.some(y=>y.id===x.id))t.turns.push(x)
   for(const x of t.turns)if(x.status==='running'&&!x.live)follow(t,x)
   sendWaiting(t)
  }catch(e){
   // The conversation is not in this database, e.g. after a backup was restored: a new one opens, with what he was typing.
   if(e.status===400||e.status===404){threads.delete(t.id);if(cur===t){const text=[...t.turns.filter(x=>x.status==='unsent').map(x=>x.user.text),input?.value||draft().text].filter(Boolean).join('\n');cur=blankThread();threads.set(cur.id,cur);draft().text=text||'';gone=true;remember();toComposer()}}
   else t.fail=errorText(e)
  }finally{t.loading=false;if(cur===t||gone)paint(true)}
 }
 let listWait=0
 async function loadList(){
  if(local())return
  const q=find.trim(),mark=++listWait
  try{const v=await call('/threads'+(q?'?q='+encodeURIComponent(q):''));if(mark!==listWait)return;items=v.items||[];finding=0;for(const x of items){const t=threads.get(x.id);if(t&&x.title&&!q)t.title=x.title}}
  catch(e){if(mark!==listWait)return;finding=0;if(!items)items=[];parts.listFail=errorText(e)}
  paintSide();paintHead()
 }
 // ---------- one answer ----------
 function drop(turn){turn.gone=true;try{turn.ctrl?.abort()}catch{}}
 const running=t=>t.turns.find(x=>x.status==='running'&&!x.gone)
 const headers=()=>({...authHeaders(),...deviceZoneHeaders(),'X-Studio-Space':bound})
 const pause=(ms,turn)=>new Promise(done=>{const end=()=>{clearTimeout(t);removeEventListener('online',end);turn.wake=null;done()},t=setTimeout(end,ms);turn.wake=end;addEventListener('online',end)})
 // Reads the answer until it is complete. A dropped line is picked up where it stopped; a message that may or may
 // not have arrived is sent again with the same number, and the server runs it once.
 async function follow(t,turn,first=null){
  if(turn.live)return
  turn.live=true;turn.link='';let tries=0
  try{
   while(!turn.over&&!turn.gone){
    const ctrl=turn.ctrl=new AbortController();let watch=0
    const beat=()=>{clearTimeout(watch);watch=setTimeout(()=>ctrl.abort(),45000)}
    try{
     beat()
     const r=await fetch(first?BASE+'/send':BASE+'/turns/'+turn.id+'/stream?after='+(turn.n||0),{method:first?'POST':'GET',headers:{...headers(),Accept:'text/event-stream',...(first?{'Content-Type':'application/json'}:{})},body:first?JSON.stringify(first):undefined,signal:ctrl.signal,cache:'no-store',credentials:'same-origin'})
     if(!r.ok){
      const data=await r.json().catch(()=>null),denied=apiDenied(r.status,data)
      if(!denied&&r.status>=502&&!data?.code)throw Error('gateway')
      throw denied||Object.assign(apiError(data?.error?plainError(data.error):'工作台没有正常回应，再试一次。',r.status,data),{final:true})
     }
     connection('up');if(first){first=null;keep(true)}
     if(!turn.n&&turn.items?.length)turn.items=[]
     const read=r.body.getReader(),text=new TextDecoder(),feed=K.reader()
     for(;;){
      const {value,done}=await read.read();if(done)break
      beat();if(turn.link){turn.link='';mark(turn)}
      tries=0
      for(const e of feed(text.decode(value,{stream:true})))take(t,turn,e)
     }
    }catch(e){if(e.final||e.status===401){refused(t,turn,e,!!first);return}}
    finally{clearTimeout(watch)}
    if(turn.over||turn.gone)break
    if(first&&++tries>4){turn.status='unsent';turn.first=first;mark(turn);paint();keep(true);return}
    if(!first)tries++
    turn.link='lost';mark(turn)
    await pause(Math.min(8000,400*2**tries),turn)
   }
  }finally{turn.live=false;mark(turn);paint()}
 }
 // The server said no. Nothing was stored, so the words go back to the composer.
 function refused(t,turn,e,mine){
  const code=e.data?.code||''
  if(!mine){
   if(e.status===404||e.status===400){turn.over=true;t.loaded=false;if(cur===t)load(t)}
   else{turn.status='failed';turn.over=true;turn.error={code:'link',text:e.message}}
   return
  }
  const back=()=>{t.turns=t.turns.filter(x=>x!==turn);if(!t.turns.length&&!items?.some(x=>x.id===t.id))t.fresh=true}
  if(['unset','expired','consent'].includes(code)){
   back();hold({text:turn.user.text,files:turn.user.files||[],focus:turn.user.focus,thread:t.id});gate=code
   if(S.data)S.data={...S.data,state:code}
   refresh();paint(true);return
  }
  if(code==='running'){
   back();t.fresh=t.loaded=false;back_(t.id,turn.user);load(t);notice('这个对话里还有一件事在办');return
  }
  // A key pasted into the conversation is not put back: the composer is kept in the browser's storage.
  if(code==='secret')turn.user={...turn.user,text:'（这句话没有发出去，也没有留下）'}
  turn.status='failed';turn.over=true;turn.unstored=true;turn.error={code:code||(e.status===400?'refused':'server'),text:e.message}   // refused: the same words would be refused again
  if(code!=='secret')back_(t.id,turn.user)
 }
 // Words that were not taken go back in front of what has been typed since.
 function back_(k,u){
  if(!drafts.has(k))drafts.set(k,{text:'',files:[],focus:null})
  const v=drafts.get(k);if(input&&draftKey()===k)v.text=input.value
  v.text=[u.text,v.text].filter(Boolean).join('\n');v.files=[...u.files||[],...v.files||[]];v.focus=v.focus||u.focus||null
  if(draftKey()===k)toComposer();keep(true)
 }
 function take(t,turn,e){
  const before=turn.status,had=(turn.items||[]).filter(x=>x.k==='receipt').length,was=e?.item&&(turn.items||[]).find(x=>x.seq===e.item.seq)?.status
  if(!K.apply(turn,e))return
  if(e.t==='item'&&K.isWork(e.item)&&cur===t&&mode&&was!==e.item.status){
   const name=K.stepName(e.item);if(e.item.status==='running')hear('开始：'+name);else if(was==='running'&&!/^等你/.test(e.item.brief||''))hear((K.stepState(e.item)==='ok'?'做完了：':'没成：')+name)
  }
  if(e.t==='item'&&e.item.k==='app'){apps.set(K.appKey(e.item),{state:e.item.state,url:e.item.url,lan:e.item.lan||''});shops.ids?.add(e.item.id)}
  if(e.t==='approval')for(const x of t.turns)for(const i of x.items||[])if(i.k==='approval'&&i.id===e.approval?.id){Object.assign(i,{status:e.approval.status,result:e.approval.result});mark(x)}
  if(e.turn?.title&&e.turn.title!==t.title){t.title=e.turn.title;const i=items?.find(x=>x.id===t.id);if(i)i.title=t.title;paintHead();paintSide()}
  if((turn.items||[]).filter(x=>x.k==='receipt').length>had||e.t==='approval'){turn.wrote=true;syncSoon()}
  if(before==='running'&&turn.status!=='running')settled(t,turn)
  if(cur===t&&!stick&&e.t!=='turn'){news=true}
  mark(turn);paint()
 }
 let syncTimer=0
 // The page behind follows what was written, without a notice and without disturbing an open form.
 function syncSoon(ms=500){clearTimeout(syncTimer);syncTimer=setTimeout(()=>{if(typeof syncWork==='function')Promise.resolve(syncWork('quiet')).catch(()=>{})},ms)}
 function settled(t,turn){
  if(turn.wrote)syncSoon(80)
  if((turn.items||[]).some(x=>x.k==='app'))shops.at=0
  if(S.data)S.data.running=(S.data.running||[]).filter(x=>x!==t.id)
  loadList();setTimeout(()=>sendWaiting(t))
  clearTimeout(hearing);hearing=0;heard=[]
  const ask=(turn.items||[]).find(x=>x.k==='approval'&&x.status==='open'),text=(turn.items||[]).filter(x=>x.k==='text').at(-1)?.text||''
  tell(turn.status==='failed'?turn.error?.text||'没有办完':turn.status==='stopped'?'已停下':ask?'需要你确认：'+ask.title:'助手回答：'+K.plain(K.blocks(text)).slice(0,160))
  const seen=cur===t&&mode
  // Which matter it is: he may have handed over several and walked away. A question left open is not 「办完了」.
  const short=(v,n)=>{v=String(v||'').replace(/\s+/g,' ').trim();return v.length>n?v.slice(0,n)+'…':v},about=short(turn.user?.text||turn.user?.routine||t.title,24),asks=(turn.items||[]).filter(x=>x.k==='text'||x.k==='ask'||x.k==='receipt').at(-1)?.k==='ask'
  if(!seen&&turn.status!=='stopped')noticeAction(ask?'助手等你确认：'+short(ask.title,40):(turn.status==='failed'?'助手没有办完':asks?'助手有个问题要问你':'助手办完了')+(about?'：'+about:''),'看看',()=>open({thread:t.id}),{ms:ask||asks?20000:8000})
 }
 function tell(text){if(live){live.textContent='';setTimeout(()=>{live.textContent=text},60)}}
 // Of a command a screen reader hears that it began and how it ended, never its output. Quick ones are read together.
 function hear(text){heard.push(text);if(!hearing)hearing=setTimeout(()=>{const l=heard.slice(-2);hearing=0;heard=[];tell(l.join('。'))},500)}
 const focusOf=f=>{
  const v=typeof f==='string'?{ref:f}:f
  if(!v||!/^[a-z]+:[A-Za-z0-9_.:-]{1,120}$/.test(String(v.ref||'')))return null
  return {ref:v.ref,title:String(v.title||nameOf(v.ref)||'').slice(0,120)}
 }
 // The name of a record as the page knows it, for the 「正在说」 line.
 function nameOf(ref){
  const [k,id]=[ref.slice(0,ref.indexOf(':')),ref.slice(ref.indexOf(':')+1)],by=l=>(l||[]).find(x=>x.id===id),c=s?.company||{}
  try{
   const x={project:()=>by(s.projects)?.name,person:()=>by(s.people)?.name,task:()=>by(s.tasks)?.title,work:()=>by(D.state(s).work)?.title,asset:()=>by(s.assets)?.title,event:()=>by(c.events)?.title,ledger:()=>by(c.ledgers)?.name,lesson:()=>by(s.practice?.lessons)?.title,
    entry:()=>{const e=by(c.entries),l=(c.ledgers||[]).find(z=>z.id===e?.ledger);return e?String(e.values?.[l?.fields?.[0]?.key]??l?.name??''):''},todo:()=>Owner.memo(s).jots.find(z=>z.id===id)?.body}[k]?.()
   return x||''
  }catch{return ''}
 }
 async function say(text,{files=[],focus=null,thread='',behind=false}={}){
  text=String(text||'').trim()
  if(!text&&!files.length)return
  if(text.length>MAX_TEXT)return notice('内容太长了，作为文件发给助手')
  if(thread&&threads.has(thread)&&cur.id!==thread&&!behind)select(thread)
  const t=behind&&threads.get(thread)||cur
  if(local())return sample(t,text)
  if(!ready()&&S.data&&['unset','expired','consent'].includes(S.data.state)){gate=S.data.state;hold({text,files,focus,thread:t.id});paint(true);nudgeGate();return}
  if(running(t))return files.length?later(t,{text,files,focus}):steer(t,text)
  const v={id:K.newId('tn_'),thread:t.id,text,files:files.map(f=>f.id),...(focus?{focus}:{})}
  // Words typed for a new conversation wait there; this one started with something else (a starter, a record).
  if(input&&t===cur&&draftKey()==='new')draft().text=input.value
  const turn={id:v.id,thread:t.id,at:new Date().toISOString(),status:'running',user:{text,files:files.map(({id,name,kind})=>({id,name,kind})),...(focus?{focus}:{})},items:[],learned:[],n:0}
  t.turns=t.turns.filter(x=>!x.unstored);t.turns.push(turn);t.fresh=false;t.at=Date.now();if(!t.title)t.title=(text||files[0]?.name||'').replace(/\s+/g,' ').slice(0,24)
  if(t===cur){stick=true;news=false;gate=''}remember();tell('已经发给助手')
  if(items&&!items.some(x=>x.id===t.id))items.unshift({id:t.id,title:t.title,updated:turn.at,status:'running',pinned:false})
  if(t===cur)toComposer()
  mark(turn);paint(true)
  follow(t,turn,v)
 }
 // Files cannot join what is being done now. They wait in the composer, with their words, and go out by themselves after it.
 function later(t,u){if(u)back_(t.id,u);const v=drafts.get(t.id);v.after=true;keep(true);if(cur===t)paintFoot()}
 function sendWaiting(t){
  const v=drafts.get(t.id);if(!v?.after||running(t)||t.loading||!t.loaded&&!t.turns.length||bound!==space)return
  if(cur===t&&input)v.text=input.value
  if(v.files.some(f=>!f.id&&!f.error))return
  if(v.files.some(f=>f.error)){v.after=false;keep(true);if(cur===t)paintFoot();return notice('有文件没传上，去掉它再发')}
  drafts.delete(t.id);if(cur===t)toComposer();keep(true)
  say(v.text,{files:v.files,focus:v.focus,thread:t.id,behind:true})
 }
 // One message waits for the activation; a second one is added to it, and a reload keeps both.
 function hold(w){waiting=waiting?{...waiting,text:[waiting.text,w.text].filter(Boolean).join('\n'),files:[...waiting.files||[],...w.files||[]],focus:waiting.focus||w.focus}:w;keep(true)}
 async function steer(t,text){
  const turn=running(t)
  try{await send_('/turns/'+turn.id+'/steer',{text})}
  catch(e){
   // It finished in the meantime: the words become the next message.
   if(e.status===400||e.status===404||e.status===409){if(turn.status==='running')await new Promise(r=>setTimeout(r,400));if(!running(t))return say(text,{thread:t.id,behind:true})}
   back_(t.id,{text})
   showError(e)
  }
 }
 async function stop(){
  const turn=running(cur);if(!turn)return
  turn.stopping=true;mark(turn);paint()
  try{await send_('/turns/'+turn.id+'/stop',{})}catch(e){turn.stopping=false;mark(turn);paint();showError(e)}
 }
 // The self-contained sample has no server: it answers from the records on the page and says so.
 function sample(t,text){
  const key=/员工|同事|进度|团队|谁/.test(text)?'team':/资料|资产|经验|交付/.test(text)?'assets':/办完|完成/.test(text)?'finished':/今天|待办|事项|处理|验收|受阻|今日|先做/.test(text)?'today':''
  let body='';try{body=key?OwnerDay.report(DayView.snapshot(),key).replace(/\n(?!\n)/g,'\n\n'):''}catch{}
  t.turns.push({id:K.newId('tn_'),thread:t.id,at:new Date().toISOString(),status:'done',over:true,user:{text,files:[]},items:[{seq:1,k:'text',text:body||'这是'+plainPage()+'，只能查待办、员工进度、公司资产和办完的事。装在电脑上的工作台里，助手能查全部记录，也能动手办。'}],learned:[]})
  t.fresh=false;t.title=t.title||text.slice(0,24);stick=true;paint(true)
 }
 // ---------- opening and closing ----------
 function modeNow(){
  if(!s||typeof view==='undefined')return ''
  if(view===12&&!project)return phone()?'full':'page'
  return opened&&!phone()?(wide()?'dock':'over'):''
 }
 // Called after every redraw and resize. The one place that decides how the chat is shown.
 function layout(){
  if(!host&&!opened&&view!==12)return
  mount();bind()
  if(view!==12||project)from={view,project}
  const was=mode;mode=modeNow()
  const over=mode==='over',b=document.body.classList
  host.hidden=!mode;host.dataset.mode=mode
  b.toggle('dyWithPanel',mode==='dock'||over);b.toggle('dyOverlay',over);b.toggle('chPage',mode==='page'||mode==='full');b.toggle('chFull',mode==='full')
  shade.hidden=!over
  if(over){host.setAttribute('role','dialog');host.setAttribute('aria-modal','true')}else{host.setAttribute('role',mode==='dock'?'complementary':'region');host.removeAttribute('aria-modal')}
  for(const id of ['mast','main','foot']){
   const n=$(id),off=over||mode==='full'
   if(off&&!n.inert){n.inert=true;n.dataset.chatInert='1'}else if(!off&&n.dataset.chatInert){n.inert=false;delete n.dataset.chatInert}
  }
  // The menu is a bar on top, or a column at the side on a wide screen; the page of the chat starts where it ends.
  if(mode==='page'){const r=$('mast').getBoundingClientRect(),side=r.height>r.width;host.style.setProperty('--chat-top',(side?0:Math.max(0,Math.round(r.bottom)))+'px');host.style.setProperty('--chat-left',(side?Math.round(r.right):0)+'px')}
  for(const n of document.querySelectorAll('[data-chat-door]'))n.setAttribute('aria-expanded',String(!!mode))
  if(mode===was)return
  if(mode){
   if(mode==='page'){sideOpen=false;loadList()}
   if(!cur.loaded)load(cur)
   status().catch(()=>{})
   paint(true)
  }
 }
 function mind(){store(tab,'studio.chat.open',opened?1:null)}
 function open(o={}){
  const v=typeof o==='string'?{text:o}:o||{}
  mount();bind()
  // The sheet on top would lock the chat out; an unsaved form stays available through 「继续填写」.
  if(sheetShown())dismissEditor(true)
  if(!mode)origin=document.activeElement
  const focus=focusOf(v.focus),files=v.file?[].concat(v.file):[]
  // Opened again from the menu: a record picked a while ago and never written about is not what is meant now.
  if(!mode&&!focus&&!v.thread){const x=draft();if(x.focus&&!x.text&&!x.files?.length)x.focus=null}
  if(v.thread)select(v.thread)
  else if(v.send&&v.text||v.fresh)fresh(v.send?null:focus)
  else if(focus&&draft().focus?.ref!==focus.ref&&cur.turns.at(-1)?.user?.focus?.ref!==focus.ref)fresh(focus)
  if(phone()){if(view!==12)goto(12)}
  else if(view!==12){opened=true;mind();layout()}
  if(v.send&&v.text&&!files.length)say(v.text,{focus})
  else if(v.text){
   // The boss's own unsent words stay; a suggestion nobody touched makes way for the next one.
   const x=draft(),own=x.text&&x.text!==x.given&&x.text!==v.text
   x.text=own?x.text.trimEnd()+'\n'+v.text:v.text;x.given=own||v.own?'':v.text;toComposer();keep()
  }
  if(files.length)addFiles(files)
  if(!v.send||!phone())focusInput()
  // First run: what is still missing (code, consent) is asked for right away, not after the first message.
  if(v.gate&&!local())status().then(x=>{if(x&&x.state!=='ready'&&!gate&&mode){gate=x.state;paint(true);nudgeGate()}},()=>{})
 }
 function focusInput(){
  if(!mode||!input)return
  // A whole sentence we suggested is marked: Enter sends it, typing replaces it. One that waits for its end is written on.
  input.focus({preventScroll:true});const n=input.value.length,x=draft(),ours=x.given&&input.value===x.given&&/[。？\uff01]$/.test(x.given);try{input.setSelectionRange(ours?0:n,n)}catch{}
 }
 function close(){
  if(!mode)return
  keep(true);sideOpen=false
  const back=from||{view:0,project:''}
  if(mode==='page'||mode==='full'){
   opened=false;mind()
   // On the phone the arrow does what the Back button does, so the page history stays short.
   if(history.length>1&&history.state?.sw==='page'&&from){
    const at=location.hash;history.back();setTimeout(()=>{if(view===12&&location.hash===at)goto(back.view,back.project)},300)
   }else goto(back.view,back.project)
  }else{opened=false;mind();layout()}
  const to=origin?.isConnected?origin:[...document.querySelectorAll('[data-chat-door]')].find(n=>n.offsetParent);to?.focus?.({preventScroll:true});origin=null
 }
 const toggle=()=>mode?close():open()
 const visible=()=>!!mode
 // Page ↔ panel, the same conversation in both.
 function expand(){
  if(mode==='page'){const back=from||{view:0,project:''};opened=true;mind();goto(back.view===12?0:back.view,back.project)}
  else{opened=false;mind();goto(12)}
  focusInput()
 }
 // ---------- frame ----------
 function mount(){
  if(host)return host
  shade=el('div','chShade');shade.hidden=true;shade.onclick=()=>close()
  host=el('section','chat');host.id='chat';host.hidden=true;host.setAttribute('aria-label','助手')
  side=el('aside','chSide');side.setAttribute('aria-label','对话列表')
  const q=el('input','chFind');q.type='search';q.placeholder='找以前说过的';q.setAttribute('aria-label','搜索对话');q.autocomplete='off';q.enterKeyHint='search'
  let wait=0;q.oninput=()=>{find=q.value;finding=1;clearTimeout(wait);wait=setTimeout(loadList,250);paintSide()}
  list_=el('div','chList')
  side.append(el('div','chSideHead',el('h2','','对话'),button('收起列表','side','chIcon chSideClose','x')),button('新对话','new','chNew','plus'),q,list_)
  parts.find=q
  parts.head=el('header','chHead')
  flow=el('div','chFlow');scroll=el('div','chScroll',flow);scroll.tabIndex=-1;scroll.setAttribute('role','log');scroll.setAttribute('aria-live','off');scroll.setAttribute('aria-label','对话内容')
  scroll.addEventListener('scroll',()=>{const end=near();if(end!==stick){stick=end;if(end)news=false;paintDown()}},{passive:true})
  parts.down=button('回到最新','bottom','chDown','down');parts.down.hidden=true
  input=el('textarea','chInput');input.rows=1;input.id='chatInput';input.setAttribute('aria-label','跟助手说');input.enterKeyHint='send';input.autocomplete='off'
  input.oninput=()=>{draft().text=input.value;fit(input);keep();paintSend()}
  input.onkeydown=e=>{
   // While an input method is choosing words, Enter belongs to it (Safari reports that key as 229).
   if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return
   if(e.shiftKey||e.altKey)return
   e.preventDefault();if(!e.repeat)submit_()
  }
  input.onpaste=paste
  parts.picker=el('input');parts.picker.type='file';parts.picker.multiple=true;parts.picker.hidden=true;parts.picker.onchange=()=>{addFiles([...parts.picker.files]);parts.picker.value=''}
  parts.focus=el('div','chFocus');parts.files=el('div','chFiles');parts.send=el('div','chSend')
  parts.tip=el('p','chTip')
  parts.trust=el('div','chTrust')
  const box=el('div','chBox',input,el('div','chBar',button('加文件','pick','chIcon','clip'),parts.trust,parts.picker,parts.send));box.onclick=e=>{if(e.target===box)input.focus()}
  main_=el('div','chMain',parts.head,scroll,el('div','chDownWrap',parts.down),el('footer','chFoot',parts.focus,parts.files,box,parts.tip))
  live=el('div','visuallyHidden');live.setAttribute('role','status')
  parts.drop=el('div','chDrop',el('span','','松开就加进来'));parts.drop.hidden=true
  host.append(side,main_,parts.drop,live)
  document.addEventListener('pointerdown',e=>{if(trusting&&!parts.trust.contains(e.target))trustMenu(false,false)})
  host.addEventListener('keydown',e=>{
   if(e.key!=='Escape'||e.isComposing)return
   if(trusting){e.preventDefault();return trustMenu(false)}
   if(naming||dropping||menu){e.preventDefault();naming=dropping=menu='';paintSide();return}
   if(sideOpen){e.preventDefault();sideOpen=false;paintSide();return}
   if(mode==='over'){e.preventDefault();close()}
  })
  let depth=0
  const carries=e=>[...(e.dataTransfer?.types||[])].includes('Files')
  host.addEventListener('dragenter',e=>{if(carries(e)){e.preventDefault();depth++;parts.drop.hidden=false}})
  host.addEventListener('dragover',e=>{if(carries(e)){e.preventDefault();e.dataTransfer.dropEffect='copy'}})
  host.addEventListener('dragleave',e=>{if(carries(e)&&--depth<=0){depth=0;parts.drop.hidden=true}})
  host.addEventListener('drop',e=>{if(!carries(e))return;e.preventDefault();depth=0;parts.drop.hidden=true;const l=dropped(e);l?l.then(addFiles):addFiles([...e.dataTransfer.files])})
  document.body.append(shade,host)
  // Keyboard focus stays inside while the drawer covers the page.
  document.addEventListener('focusin',e=>{if(mode==='over'&&!host.contains(e.target)&&!sheetShown()&&!e.target.closest?.('dialog,#toast,#toastNote,.copyAside'))focusInput()})
  let turned=0;addEventListener('resize',()=>{cancelAnimationFrame(turned);turned=requestAnimationFrame(()=>{layout();fit(input);if(stick)bottom()})})
  addEventListener('pagehide',()=>keep(true))
  document.addEventListener('visibilitychange',()=>{if(document.hidden)return keep(true);for(const x of cur?.turns||[])x.wake?.();if(mode&&flow.querySelector('.ch_app')){shops.at=0;lookApps()}})
  new ResizeObserver(()=>{if(stick)bottom()}).observe(flow)
  // Notices stay clear of the box to write in, however many files are waiting in it.
  const foot=host.querySelector('.chFoot');new ResizeObserver(()=>document.body.style.setProperty('--ch-foot',foot.offsetHeight+'px')).observe(foot)
  // The page reads what was half typed before a reload when it starts, which is before there is a box to put it in.
  if(bound)toComposer()
  return host
 }
 function fit(n){if(!n)return;n.style.height='auto';n.style.height=Math.min(n.scrollHeight,Math.max(120,Math.round(innerHeight*.32)))+'px'}
 function toComposer(){if(!input)return;input.value=draft().text;fit(input);paintFoot()}
 function bottom(){scroll.scrollTop=scroll.scrollHeight}
 const near=()=>scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<56
 // Something opened to be read stays under the finger; following the end of the conversation starts again at the end.
 function fold(id){
  const turn=cur.turns.find(x=>id.startsWith(x.id)),opens=!openSteps.has(id);if(!turn)return
  if(opens)openSteps.add(id);else openSteps.delete(id)
  mark(turn);stick=false;paintNow();stick=near()&&!(opens&&running(cur));paintDown()
 }
 function submit_(){
  const v=draft(),text=input.value.trim(),live_=running(cur)
  if(v.files.some(f=>!f.id&&!f.error))return notice('文件还在传，传完再发')
  if(v.files.some(f=>f.error))return notice('有文件没传上，去掉它再发')
  if(!text&&!v.files.length)return
  if(text.length>MAX_TEXT)return notice('内容太长了，作为文件发给助手')
  if(live_&&v.files.length){v.text=input.value;return later(cur)}
  const files=v.files,focus=v.focus
  drafts.delete(draftKey());input.value='';fit(input);keep(true)
  say(text,{files,focus});paintFoot()
 }
 // ---------- files ----------
 // A folder that is dropped stands for what is in it, down to its last folder.
 function dropped(e){
  const all=[...e.dataTransfer.items||[]].map(i=>i.webkitGetAsEntry?.()).filter(Boolean);if(!all.some(x=>x.isDirectory))return null
  const read=(r,out=[])=>new Promise(done=>r.readEntries(l=>l.length?done(read(r,[...out,...l])):done(out),()=>done(out)))
  const walk=async x=>x.name.startsWith('.')||x.name==='Thumbs.db'?[]:x.isDirectory?(await Promise.all((await read(x.createReader())).map(walk))).flat():new Promise(done=>x.file(f=>done([f]),()=>done([])))
  return Promise.all(all.map(walk)).then(l=>{const files=l.flat();if(!files.length)notice('这个文件夹是空的');return files})
 }
 function paste(e){
  const c=e.clipboardData;if(!c)return
  const files=[...c.files||[]]
  // Cells copied from Excel arrive as text and as a picture; the text is what helps.
  if(files.length&&!c.types.includes('text/plain')){e.preventDefault();return addFiles(files)}
  const text=c.getData('text/plain')
  if(text.length>LONG_PASTE){e.preventDefault();addFiles([new File([text],'粘贴的文字.txt',{type:'text/plain'})]);notice('内容比较长，已经作为文件附上')}
 }
 function addFiles(list){
  if(!list.length)return
  if(local())return notice(plainPage()+'不能收文件')
  const v=draft(),k=draftKey()
  for(const f of list){
   if(v.files.length>=K.MAX_FILES){notice('一次最多发 '+K.MAX_FILES+' 个文件');break}
   const name=!f.name||/^image\.\w+$/.test(f.name)?'截图 '+K.clock(new Date()).replace(':','.')+'.'+((f.type.split('/')[1]||'png').replace('jpeg','jpg')):f.name
   const x={key:K.newId('f_'),name,kind:'',size:f.size,done:0,error:K.fileProblem(f.size)}
   if(/^image\/(?:png|jpe?g|webp|gif)$/.test(f.type)&&!x.error)x.url=URL.createObjectURL(f)
   v.files.push(x)
   if(!x.error)upload(f,x).then(r=>{x.id=r.id;x.kind=r.kind;x.note=r.kind==='file'?r.note||'':'';keep()},e=>{x.error=e?.name==='gone'?'':errorText(e)}).finally(()=>{if(drafts.get(k)===v)paintFoot();if(v.after&&threads.has(k))sendWaiting(threads.get(k))})
  }
  paintFoot();focusInput()
 }
 function upload(file,x){
  return new Promise((done,fail)=>{
   const r=new XMLHttpRequest();let stall=0
   const kick=()=>{clearTimeout(stall);stall=setTimeout(()=>r.abort(),60000)}
   r.open('POST',BASE+'/files')
   for(const [k,v] of Object.entries({...authHeaders(),'X-Studio-Space':bound,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(x.name)}))r.setRequestHeader(k,v)
   r.upload.onprogress=e=>{kick();if(e.lengthComputable){x.done=e.loaded/e.total;const bar=parts.files.querySelector('[data-k="'+x.key+'"] .chMeter');if(bar)bar.style.setProperty('--p',Math.round(x.done*100))}}
   r.onload=()=>{clearTimeout(stall);let v=null;try{v=JSON.parse(r.responseText)}catch{};if(r.status>=200&&r.status<300&&v?.id)done(v);else fail(apiDenied(r.status,v)||apiError(v?.error?plainError(v.error):'没有传上去，再试一次',r.status,v))}
   r.onerror=()=>{clearTimeout(stall);fail(apiError('没有传上去，检查一下网络再试'))}
   r.onabort=()=>{clearTimeout(stall);fail(x.off?Object.assign(Error('gone'),{name:'gone'}):apiError('传了很久没有进展，已经停下'))}
   x.stop=()=>{x.off=true;r.abort()};kick();r.send(file)
  })
 }
 // ---------- painting ----------
 const mark=turn=>dirty.add(turn.id)
 // At most once per screen frame. The timer covers a tab in the background, where frames do not come.
 function paint(whole=false){
  if(whole)all=true
  if(!host||painting)return
  const go=()=>{if(!painting)return;clearTimeout(slow);cancelAnimationFrame(frame);painting=0;paintNow()}
  const slow=setTimeout(go,120),frame=requestAnimationFrame(go);painting=1
 }
 function paintNow(){
  if(!host||!mode){return}
  const whole=all;all=false
  if(whole){paintHead();paintSide();paintFoot()}else paintSend()
  paintFlow(whole);dirty.clear()
  if(stick)bottom()
  paintDown()
 }
 function paintDown(){
  parts.down.hidden=stick||!cur.turns.length||near()
  const label=news?'有新内容，回到最新':'回到最新'
  if(parts.down.lastChild.textContent!==label)parts.down.lastChild.textContent=label
 }
 function paintHead(){
  if(!host)return
  const page=mode==='page',full=mode==='full'
  put(parts.head,
   full?button('返回','close','chIcon','arrow-left'):'',
   button('对话列表','side','chIcon chSideBtn','list'),
   el('h2','chTitle',isNew(cur)?'助手':cur.title||'对话'),
   el('div','chHeadEnd',button('新对话','new','chIcon','plus'),full?'':page?button('放到旁边','expand','chIcon','dock'):button('展开成整页','expand','chIcon','expand'),page||full?'':button('关闭（⌘J）','close','chIcon','x')))
 }
 function paintSide(){
  if(!host)return
  host.dataset.side=sideOpen?'open':''
  const covers=sideOpen&&mode!=='page'
  main_.inert=covers
  if(!(sideOpen||mode==='page'))return
  if(local())return put(list_,el('p','chNone',plainPage()+'不保存对话。'))
  if(!items||finding)return items?null:put(list_,el('p','chNone','正在打开…'))
  if(!items.length)return put(list_,el('p','chNone',find.trim()?'没有找到「'+find.trim().slice(0,20)+'」':'还没有对话。说过的事会留在这里。'))
  const line=x=>{
   const on=x.id===cur.id,busy_=threads.get(x.id)?.turns.some(z=>z.status==='running')||(S.data?.running||[]).includes(x.id)
   if(naming===x.id){
    const n=el('input','chRename'),was=list_.querySelector?.('.chRename');n.value=was?.dataset.id===x.id?was.value:x.title;n.dataset.id=x.id;n.maxLength=60;n.setAttribute('aria-label','对话名字')
    n.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();rename(x,n.value)}}
    return el('div','chRow isEdit',n,el('div','chRowActs',button('保存','rename','chSmall','',{id:x.id}),button('取消','menu','chSmall')))
   }
   if(dropping===x.id)return el('div','chRow isEdit',el('p','','删除「'+(x.title||'这个对话')+'」？删了找不回来，已经办好的事不受影响。'),el('div','chRowActs',button('删除','erase','chSmall isRisk','',{id:x.id}),button('取消','menu','chSmall')))
   return el('div','chRow'+(on?' isOn':''),
    (n=>{if(on)n.setAttribute('aria-current','true');return n})(button('','go','chRowMain','',{id:x.id})),
    button('更多','menu','chIcon chRowMore','',{id:x.id}),
    menu===x.id?el('div','chRowActs',button('改名','name','chSmall','',{id:x.id}),button(x.pinned?'取消置顶':'置顶','pin','chSmall','',{id:x.id}),button('删除','drop','chSmall','',{id:x.id})):'',
    busy_?el('i','chDot'):'')
  }
  const nodes=[]
  for(const g of find.trim()?[{name:'找到 '+items.length+' 个',items}]:K.groups(items)){
   nodes.push(el('h3','chDay',g.name))
   for(const x of g.items){
    const n=line(x),a=n.querySelector('.chRowMain');if(a)a.append(x.pinned?pic('pin'):'',el('span','',x.title||'新对话'));n.querySelector('.chRowMore')?.append(pic('dots'))
    nodes.push(n)
   }
  }
  const top=list_.scrollTop;put(list_,nodes);list_.scrollTop=top
  const n=list_.querySelector('.chRename');if(n&&document.activeElement!==n){n.focus();if(n.value===items.find(x=>x.id===n.dataset.id)?.title)n.select()}
 }
 // ---------- how much the assistant asks before it does something ----------
 const TRUST=[['ask','每次问我','要你点头的事，都先出确认单等你'],['usual','常规的直接办','工作台里的记录、关在自己文件夹里的活，直接办。碰到这台电脑别的地方和你的其他设备，先问你'],['all','都直接办','不再一步步问。删了找不回来的、要你填密码的，还是会问']]
 const trust=()=>S.data?.prefs?.trust||'ask',LEVEL={ask:0,usual:1,all:2}
 // Only at the computer the workbench runs on: the choice is about what may happen there.
 const mayTrust=()=>S.data?.state==='ready'&&typeof localSeat!=='undefined'&&!!localSeat
 function trustMenu(on,back=true){trusting=on;paintTrust();const n=parts.trust.querySelector(on?'[aria-checked=true]':'.chTrustNow');if(on||back)n?.focus({preventScroll:true})}
 function paintTrust(){
  const may=mayTrust(),now=trust();if(!may)trusting=false
  const key=[may,now,trusting].join();if(parts.trust.dataset.key===key)return
  parts.trust.dataset.key=key
  if(!may)return parts.trust.replaceChildren()
  const b=button(TRUST.find(x=>x[0]===now)[1],'trust','chTrustNow');b.append(pic('chevron-down'));b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded',String(trusting));b.title='办事之前要不要先问你'
  const list=trusting?el('div','chTrustMenu',TRUST.map(([v,name,note])=>{const n=button('','trustTo','',v===now?'check':'',{v});n.append(el('b','',name),el('small','',note));n.setAttribute('role','menuitemradio');n.setAttribute('aria-checked',String(v===now));return n})):null
  if(list){
   list.setAttribute('role','menu');list.setAttribute('aria-label','办事之前要不要先问你')
   list.onkeydown=e=>{const all=[...list.children],i=all.indexOf(document.activeElement),to={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:all.length-1}[e.key];if(to===undefined)return;e.preventDefault();all[(to+all.length)%all.length].focus()}
   list.addEventListener('focusout',e=>{if(trusting&&e.relatedTarget&&!parts.trust.contains(e.relatedTarget))trustMenu(false,false)})
  }
  parts.trust.replaceChildren(...[b,list].filter(Boolean))
 }
 // → whether it is set as asked for now.
 async function trustTo(v){
  if(trusting)trustMenu(false)
  if(v===trust())return true
  if(v==='all'&&!await askSure('以后都直接办？\n在这台电脑和你的其他设备上执行命令、让做出来的程序用工作台的内容，都不再先问你。删了找不回来的、要你填密码的，还是会先问。随时能在输入框下面改回来。',{ok:'都直接办',cancel:'先不改'}))return false
  try{S.data=await send_('/prefs',{trust:v});S.at=Date.now();useStatus(S.data,true);all=true;paint(true);paintTrust();tell(v==='ask'?'以后每次都先问你':v==='usual'?'以后常规的直接办':'以后都直接办，删东西还是先问你');return true}
  catch(e){notice(errorText(e));return false}
 }
 function paintSend(){
  paintTrust()
  const v=draft(),busy_=running(cur),text=!!input.value.trim()||v.files.length>0
  const kind=busy_?(text&&!v.after?'steer':'stop'):'send',key=kind+(busy_?.stopping?'!':'')+(kind==='send'&&!text?'-':'')+(kind==='steer'&&v.files.length?'+':'')
  if(parts.send.dataset.kind===key)return
  parts.send.dataset.kind=key
  const had=parts.send.contains(document.activeElement)
  const b=kind==='stop'?button(busy_.stopping?'正在停下':'停下','stop','chIcon chGo isStop','stop'):button(kind!=='steer'?'发送':v.files.length?'这件事办完就发':'补充这一句','send','chIcon chGo','up')
  b.disabled=kind==='stop'?!!busy_.stopping:kind==='send'&&!text
  parts.send.replaceChildren(...(kind==='steer'?[button('停下','stop','chIcon chStopSmall','stop')]:[]),b)
  if(had)(b.disabled?input:b).focus({preventScroll:true})
  input.placeholder=busy_?'还想补充什么，直接说':'交代一件事，或者问一句'
 }
 function paintFoot(){
  if(!host)return
  const v=draft()
  put(parts.focus,v.focus?[el('span','',el('small','','正在说'),el('b','',v.focus.title||'这条记录')),button('不说这个了','unfocus','chIcon','x')]:[])
  keyed(parts.files,v.files.map(f=>({key:f.key,make:()=>el('div','chFile'),update:n=>{
   const sig=[f.error,!!f.id].join();if(n.sig===sig)return;n.sig=sig;n.classList.toggle('isBad',!!f.error)
   const meter=el('i','chMeter');meter.style.setProperty('--p',Math.round((f.done||0)*100))
   let face=pic(f.kind==='image'||f.url?'image':'file-text');if(f.url){face=el('img');face.src=f.url;face.alt=''}
   put(n,face,el('span','',el('b','',f.name),f.error?el('small','',f.error):f.id?f.note?el('small','',f.note):'':el('small','','正在传'),),!f.id&&!f.error?meter:'',button('去掉 '+f.name,'unfile','chIcon','x',{id:f.key}))
  }})))
  if(v.after&&running(cur))put(parts.tip,el('span','','手上这件办完，这些就接着发出去'),button('先不发','notYet','chNotYet'))
  else put(parts.tip,el('span','','要紧的数字，点开记录核对一下'),media('(pointer:coarse)')?'':el('span','','Enter 发送，Shift+Enter 换行'))
  paintSend()
 }
 // ---------- the conversation ----------
 const gap=(a,b)=>!a||K.dayOf(a.at)!==K.dayOf(b.at)||Date.parse(b.at)-Date.parse(a.at)>45*60000
 function when(at){
  const k=K.dayOf(at),now=K.dayOf(new Date());if(!k)return ''
  const y=new Date();y.setDate(y.getDate()-1)
  return (k===now?'今天':k===K.dayOf(y)?'昨天':(k.slice(0,4)===now.slice(0,4)?'':k.slice(0,4)+' 年 ')+Number(k.slice(5,7))+' 月 '+Number(k.slice(8))+' 日')+' '+K.clock(at)
 }
 function paintFlow(whole){
  const t=cur,specs=[],shown=t.turns.slice(-(t.shown||20))
  if(t.loading&&!t.turns.length)specs.push({key:'load',make:()=>el('div','chWait',el('span','chDots',el('i'),el('i'),el('i')),'正在打开这个对话')})
  else if(t.fail)specs.push({key:'fail',make:()=>el('div','chErr'),update:n=>put(n,el('p','',t.fail),button('再试一次','reload','chSmall','refresh-cw'))})
  else if(!t.turns.length&&!gate)specs.push({key:'hello',make:()=>el('div','chHello'),update:(n,born)=>{if(born||whole)hello(n)}})
  if(t.turns.length>shown.length)specs.push({key:'older',make:()=>button('看更早的','older','chOlder','history')})
  shown.forEach((x,i)=>{
   if(gap(shown[i-1],x))specs.push({key:'at'+x.id,make:()=>el('div','chAt'),update:n=>{const v=when(x.at);if(n.textContent!==v)n.textContent=v}})
   specs.push({key:x.id,make:()=>el('article','chTurn'),update:(n,born)=>{if(born||whole||dirty.has(x.id))paintTurn(n,t,x,i===shown.length-1)}})
  })
  const g=gate||(!t.turns.length||running(t)?'':['unset','expired','consent'].includes(S.data?.state)&&waiting?S.data.state:'')
  if(g)specs.push({key:'gate'+g,make:()=>gateCard(g)})
  keyed(flow,specs)
 }
 const hello_=()=>{const n=new Date().getHours();return n<5?'夜深了':n<9?'早上好':n<12?'上午好':n<14?'中午好':n<18?'下午好':'晚上好'}
 // Before the company has said anything about itself these four fit any trade.
 const plainStarters=[{label:'今天先做什么',ask:'看一下今天的日程、到期的事和等我处理的，告诉我先做哪几件，为什么'},{label:'谁的活卡住了',ask:'看看每个人手上的活，哪些卡住了或者快到期，卡在哪里，我该怎么办'},{label:'这周要留意什么',ask:'看一下这一周的日程、截止日和台账提醒，列出我要留意的，按急的在前'},{label:'帮我记一件事',ask:'我要交代一件事：'}]
 const starters=n=>{const l=(S.data?.starters||[]).filter(x=>x?.label&&x?.ask);return (l.length>=3?l:[...l,...plainStarters.filter(x=>!l.some(y=>y.label===x.label))]).slice(0,n)}
 function hello(n){
  const st=S.data?.state,name=globalThis.ownerAddress||''
  if(S.fail&&!S.data)return put(n,el('h3','',S.fail==='missing'?'助手还没有装好':'暂时连不上助手'),el('p','',S.fail==='missing'?'这个版本里没有助手，更新工作台以后就有了。':S.fail),button('再试一次','status','chSmall','refresh-cw'))
  if(['unset','expired','consent'].includes(st)){const was=n.querySelector?.('.chCode')?.value;put(n,gateCard(st));const x=was&&n.querySelector('.chCode');if(x)x.value=was;return}
  put(n,el('h3','',hello_()+(name?'，'+name:'')),
   el('p','',local()?showcase?'这是演示页面，可以问问示例里的情况。':'这是单文件版本，可以查待办、员工进度和办完的事。':'交代一件事，或者问一句。人、活、日程和台账我都查得到，办了什么会留下回执。'),
   el('div','chStarts',starters(4).map((x,i)=>button(x.label,'start:'+i,'chStart'))))
 }
 function paintTurn(n,t,turn,last){
  if(!n.firstChild)n.append(el('div','chAsk'),el('div','chReply'),el('div','chEnd'))
  const [ask,reply,end]=n.children,on=turn.status==='running'
  n.classList.toggle('isLast',last)
  const usig=JSON.stringify(turn.user)
  if(ask.sig!==usig){
   ask.sig=usig;const v=turn.user||{}
   if(v.via==='routine'||turn.via==='routine')put(ask,el('div','chRoutine',pic('clock-3'),el('span','','到点自动办的：'+(t.title||'定时任务'))))
   else if(v.resume)put(ask,el('div','chRoutine',pic('check'),el('span','','你确认了：'+v.resume)))
   else put(ask,v.focus?.title?el('small','chAbout','说的是 '+v.focus.title):'',(v.files||[]).length?el('div','chSent',v.files.map(f=>el('span','',pic(f.kind==='image'?'image':'file-text'),f.name))):'',v.text?el('div','chBubble',v.text):'')
  }
  const list=K.rows(turn.items),lastText=[...(turn.items||[])].reverse().find(x=>x.k==='text')
  keyed(reply,list.map(r=>({key:r.key,make:()=>el('div','ch_'+r.k),update:x=>rowKinds[r.k]?.(x,r,{t,turn,on,last,streaming:on&&r.item===lastText&&r===list.at(-1),end:r===list.at(-1)})})))
  paintEnd(end,t,turn,last,list)
 }
 const changed_=(n,v)=>{const sig=JSON.stringify(v);if(n.sig===sig)return false;n.sig=sig;return true}
 // Text on its way: finished paragraphs stay as they are, only the last one is drawn again each frame.
 function paintText(n,text,streaming){
  const v=n.v||(n.v={cut:0,done:'',tail:[]})
  if(v.text===text&&v.streaming===streaming)return
  if(!text.startsWith(v.done)){n.replaceChildren();Object.assign(v,{cut:0,done:'',tail:[]})}
  v.text=text;v.streaming=streaming
  const nodes=src=>K.render(document,K.blocks(src),{openRef:true}),cut=v.cut+K.stableCut(text.slice(v.cut))
  for(const x of v.tail)x.remove()
  if(cut>v.cut){n.append(...nodes(text.slice(v.cut,cut)));v.cut=cut;v.done=text.slice(0,cut)}
  v.tail=nodes(streaming?K.mend(text.slice(cut)):text.slice(cut));n.append(...v.tail)
 }
 const mini=(label,act,data,glyph='',cls='')=>button(label,act,'chSmall '+cls,glyph,data)
 const rowKinds={
  text:(n,r,c)=>{n.classList.add('chText');paintText(n,r.item.text,c.streaming)},
  act:(n,r,c)=>{
   const id=c.turn.id+r.key,openNow=openSteps.has(id)
   if(!changed_(n,[r.items,c.on,openNow]))return
   const v=K.activity(r.items,c.on)
   n.dataset.state=v.state
   const line=button('','steps','chActLine','',{id});line.setAttribute('aria-expanded',String(openNow))
   line.append(v.state==='running'?el('i','chSpin'):pic(K.stepIcon(v.state)),el('span','',v.text),v.more?el('small','',v.more):'',pic('chevron-down'))
   put(n,line,openNow?el('ol','chSteps',r.items.map(x=>{const st=K.stepState(x);return el('li','is-'+st,st==='running'?el('i','chSpin'):pic(K.stepIcon(st)),el('span','',K.stepName(x),x.brief?el('small','',x.brief):'',x.k==='agent'&&x.text?el('small','chAgentText',x.text.slice(0,600)):''),el('time','',K.secs(x.ms||0)))})):'')
  },
  // A job on this computer can take a hundred commands. Every step keeps its node, and only the steps on show have one.
  job:(n,r,c)=>{
   const id=c.turn.id+r.key,all=openSteps.has(id),one=r.items.length===1,sid=x=>id+'.'+x.seq
   if(!n.list){n.head=button('','steps','chActLine','',{id});n.list=el('ol','chSteps chJob');n.append(n.head,n.list)}
   const v=K.jobLine(r.items,c.on,c.end);n.dataset.state=v.state;n.head.hidden=one
   if(changed_(n.head,[v.state,v.text,all])){n.head.setAttribute('aria-expanded',String(all));n.took=el('small');n.head.replaceChildren(v.state==='running'?el('i','chSpin'):pic(K.stepIcon(v.state)),el('span','',v.text),n.took,pic('chevron-down'))}
   if(n.took.textContent!==v.more)n.took.textContent=v.more
   const opened=x=>openSteps.has(sid(x)),show=one||all?r.items:c.last?K.lastSteps(r.items,c.on,opened):r.items.filter(opened)
   n.list.hidden=!show.length;n.list.classList.toggle('isOne',one)
   keyed(n.list,show.map(x=>({key:'s'+x.seq,make:()=>el('li','chStep'),update:li=>step(li,x,c.on,sid(x))})))
  },
  app:(n,r,c)=>{
   const x=appNow(r.item),key=K.appKey(x),off=busy.has('app'+key),bad=said.get('app'+key)||''
   if(!c.on)lookApps()
   if(!changed_(n,[x.name,x.service,x.url,x.lan||'',x.state,off,bad]))return
   // On a phone the address of this computer leads nowhere; the one of the shop's network does, if the program is open to it.
   const here=K.target(String(x.url||'')),near=x.lan?K.target(String(x.lan)):null,far=!atDesk()&&K.isHere(here?.host),to=far&&near||here,away=far&&!near,on=x.state==='running',data={id:x.id,name:x.service||'',key}
   const go=(label,op,cls='')=>{const b=mini(label,'app',{...data,op},'',cls);b.setAttribute('aria-disabled',String(off));return b}
   const open_=on&&to?.href&&!away?(a=>{a.href=to.href;a.target='_blank';a.rel='noopener noreferrer';return a})(el('a','chSmall isMain','打开',el('span','visuallyHidden','，在新标签页'))):''
   put(n,el('div','chCardHead',pic('monitor'),el('b','',x.name+(x.service&&x.service!=='web'&&x.service!==x.name?' · '+x.service:'')),el('small','is-'+x.state,{running:'正在运行',stopped:'停着',failed:'自己停了',gone:'已经收起来了'}[x.state]||'')),
    on&&to?.href?el('p','chDim chWeb',to.href):'',on&&near&&!far?el('p','chDim','同一个网络里的手机和电脑也打得开：'+near.href):'',away&&on?el('p','chDim','要在装了工作台的那台电脑上打开。'):!on&&x.state!=='gone'&&!mayRun()?el('p','chDim','要在装了工作台的那台电脑上启动。'):'',bad?el('p','isRisk',bad):'',
    x.state==='gone'||!open_&&!mayRun()?'':el('div','chActs',open_,!mayRun()?'':on?go(off?'正在停下':'停下','stop'):go(off?'正在启动':'启动','start','isMain')))
  },
  receipts:(n,r,c)=>{
   if(!changed_(n,[r.items,r.items.map(x=>[busy.has(x.id),said.get(x.id)])]))return
   put(n,r.items.map(x=>el('div','chDone'+(x.undone?' isBack':''),pic(x.undone?'undo-2':'circle-check'),
    el('span','',x.text,x.undone?el('small','','已撤回'):'',said.get(x.id)?el('small','isRisk',said.get(x.id)):''),
    el('div','chDoneActs',x.ref&&!x.undone?mini('打开','ref',{ref:x.ref}):'',x.undo&&!x.undone?(b=>{b.disabled=busy.has(x.id);return b})(mini('撤回','undo',{id:x.id,turn:c.turn.id})):''))))
  },
  approval:(n,r,c)=>{
   // The receipt under the card already says what was done; the card does not repeat it.
   const x=r.item,told=!x.result||x.result===x.title||c.turn.items.some(i=>i.k==='receipt'&&i.text===x.result),open_=x.status==='open'
   // Drawn anew only when the card itself changes: errors and waiting are written around the fields, so what was
   // typed into them stays and lives nowhere else.
   if(changed_(n,[x.id,x.status,x.title,x.lines||[],x.form||[],x.code||'',x.warn||'',x.paste||null,open_?'':x.result||'',told,open_&&less(x)])){
    const had=n.contains(document.activeElement)
    n.classList.toggle('isOpen',open_)
    n.bad=el('p','isRisk');n.wait=el('p','chDim');n.acts=open_?[mini('确认','yes',{id:x.id,turn:c.turn.id},'','isMain'),mini('不做','no',{id:x.id,turn:c.turn.id}),...(less(x)?[mini(x.reach>1?'确认，以后都直接办':'确认，以后常规的直接办','always',{id:x.id,turn:c.turn.id,v:x.reach>1?'all':'usual'},'','isQuiet')]:[])]:[]
    n.replaceChildren(...[el('b','chCardTitle',open_?'等你点头：':'',x.title),(x.lines||[]).length?el('ul','chLines',x.lines.map(l=>el('li','',l))):'',
     x.code?[el('p','chDim chOver','会一字不差地执行：'),(p=>{p.tabIndex=0;p.setAttribute('role','region');p.setAttribute('aria-label','要执行的命令');return p})(el('pre','chCmd',K.exact(x.code)))]:'',
     x.warn&&open_?el('p','chWarn',pic('circle-alert'),el('span','',x.warn)):'',open_&&(x.form||[]).length?keyForm(x):'',
     x.paste?.text&&open_?el('details','chPaste',el('summary','',x.paste.label),(p=>{p.tabIndex=0;p.setAttribute('role','region');p.setAttribute('aria-label','要贴过去的那一行');return p})(el('pre','chCmd',K.exact(x.paste.text)))):'',
     n.bad,n.wait,open_?el('div','chActs',n.acts):el('p','chState is-'+x.status,pic(x.status==='approved'?'circle-check':x.status==='declined'?'x':'circle-alert'),x.status==='approved'?(x.own?x.result:!x.result?'确认了，正在办':x.code&&x.resume?'确认了：'+x.result:told?'办好了':'办好了：'+x.result):x.status==='declined'?'没有办':x.result||'情况变了，没有办')].flat().filter(Boolean))
    // The focus must not drop into the next card or the box to write in.
    if(had){n.tabIndex=-1;n.focus({preventScroll:true})}
   }
   const off=busy.has(x.id);n.bad.textContent=open_&&said.get(x.id)||'';n.wait.textContent=off&&x.code?x.resume?'马上开始执行，过程在下面能看到。':'正在执行，做完会自己接着往下办。':''
   for(const b of n.acts)b.setAttribute('aria-disabled',String(off))
  },
  artifact:(n,r,c)=>{n.hidden=!!r.item.old;artifact(n,r.item,c)},
  ask:(n,r,c)=>{
   const x=r.item,open_=c.last&&!c.on,chosen=c.t.turns[c.t.turns.indexOf(c.turn)+1]?.user?.text||''
   if(!changed_(n,[x,open_,chosen]))return
   if(x.more?.length)return severalAsked(n,[x,...x.more],open_,chosen,c.turn.id+x.seq)
   put(n,el('b','chCardTitle',x.question),(x.options||[]).length?el('div','chChoices',x.options.map(o=>{const b=button('','answer','chChoice'+(chosen===o.label?' isOn':''),'',{answer:o.label});b.append(el('b','',o.label),o.hint?el('small','',o.hint):'');b.disabled=!open_;return b})):'',open_&&(x.options||[]).length?el('p','chDim','都不合适就直接在下面说'):'')
  },
  plan:(n,r,c)=>{
   if(!changed_(n,[r.item,c.on]))return
   // An answer that is over has nothing under way any more, whatever the list last said.
   const l=(r.item.items||[]).map(x=>x.status==='doing'&&!c.on?{...x,status:'todo'}:x),done=l.filter(x=>x.status==='done').length
   put(n,el('b','chCardTitle','分 '+l.length+' 步办',el('small','',done===l.length?'都办完了':'办完 '+done+' 步')),el('ol','chPlan',l.map(x=>el('li','is-'+x.status,x.status==='done'?pic('check'):el('i',x.status==='doing'?'chSpin':'chRing'),el('span','',x.text),el('span','visuallyHidden',{done:'已办完',doing:'正在办',todo:'还没办'}[x.status]||'')))))
  },
  note:(n,r)=>{if(changed_(n,r.item.text))put(n,el('p','',r.item.text))}
 }
 // A paired phone is served the same page as the computer itself, so the address tells the two apart.
 const atDesk=()=>(typeof localSeat==='undefined'||!!localSeat)&&(typeof location==='undefined'||K.isHere(location.hostname))
 // Such a phone may look and confirm, but starting and stopping programs is refused by the server.
 const mayRun=()=>atDesk()||typeof localSeat!=='undefined'&&!localSeat
 // What a card asks for goes from these fields into one request and nowhere else: no draft, no copy in the page.
 function keyForm(x){
  const box=el('div','chKeys',(x.form||[]).map((f,i)=>{
   const n=el('input','chKey');n.type=f.secret===false?'text':'password';n.autocomplete='off';n.spellcheck=false;n.maxLength=8000;n.dataset.name=f.name;n.dataset.label=f.label||f.name;if(f.optional)n.dataset.optional='1'
   for(const [k,v] of [['autocapitalize','off'],['autocorrect','off'],['data-1p-ignore',''],['data-lpignore','true']])n.setAttribute(k,v)
   n.onkeydown=e=>{
    if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return
    e.preventDefault();const next=box.querySelectorAll('.chKey')[i+1];if(next)next.focus();else decide(x.id,true,n)
   }
   return el('label','',el('span','',f.label||f.name),n,f.hint?el('small','',f.hint):'')
  }),el('p','chWhere',pic('lock-keyhole'),el('span','',(x.form||[]).every(f=>f.once)?'只用这一次，不保存，助手也看不到。':atDesk()?'只存在这台电脑上，助手看不到。':'只存在装了工作台的那台电脑上，助手看不到。')))
  return box
 }
 // One step of a job: the sentence first; the exact command and the end of its output fold out below it.
 function step(n,x,on,id){
  const st=K.stepState(x,on),open=openSteps.has(id),work=K.isWork(x),took=st==='running'&&!x.ms?'':K.secs(Number(x.ms)||0)
  if(n.was===x&&n.st===st&&n.open===open)return
  n.was=x;n.st=st;n.open=open
  if(!n.line||n.work!==work){n.work=work;n.more=null;n.line=work?button('','step','chStepLine','',{id}):el('div','chStepLine');n.time=el('time');n.replaceChildren(n.line)}
  // The last line of a command's output only says something to the boss when it went wrong.
  const brief=x.name==='run_command'&&st!=='error'&&!/^(?:等你|你同意|你填好|你没有同意|没有办)/.test(x.brief||'')?'':x.brief||(st==='error'&&x.status==='running'?'没有做完':'')
  if(changed_(n.line,[st,K.stepName(x),brief])){
   n.className='chStep is-'+st
   n.line.replaceChildren(...[st==='running'?el('i','chSpin'):pic(K.stepIcon(st)),el('span','',K.stepName(x),el('span','visuallyHidden',{running:'，正在做',error:'，没成'}[st]||''),brief?el('small','',brief):'',x.k==='agent'&&x.text?el('small','chAgentText',x.text.slice(0,600)):''),n.time,work?pic('chevron-down'):''].filter(Boolean))
  }
  if(n.time.textContent!==took)n.time.textContent=took
  if(!work)return
  // While a command runs its newest line moves under it, so a long wait does not look like a standstill.
  const now=st==='running'&&!open?K.outText(x.out).split('\n').filter(l=>l.trim()).at(-1)?.trim().slice(0,160)||'':''
  if(now){if(!n.now){n.now=el('p','chNow');n.now.setAttribute('aria-hidden','true')}if(n.now.textContent!==now)n.now.textContent=now;if(n.now.parentNode!==n)n.append(n.now)}else if(n.now){n.now.remove();n.now=null}
  n.line.setAttribute('aria-expanded',String(open))
  if(!open){n.more?.remove();n.more=null;return}
  if(!n.more){
   const box=(name,label)=>{const p=el('pre',name);p.tabIndex=0;p.setAttribute('role','region');p.setAttribute('aria-label',label);p.setAttribute('aria-live','off');return p}
   n.out=box('chOut','最后几行输出');n.tail=el('p','chDim');const code=box('chCmd','执行的命令');code.textContent=K.exact(x.cmd)
   n.more=el('div','chMore',el('p','chDim',x.dir?'在 '+x.dir+' 里执行的命令':'执行的命令'),code,n.tail,n.out);n.append(n.more)
  }
  const text=K.outText(x.out)||(st==='running'?'':String(x.brief||''))
  n.tail.textContent=text?'最后几行输出':st==='running'?'还没有输出':'没有输出';n.out.hidden=!text
  // Whoever reads further up, or is marking a piece to copy, is left alone.
  const mine=st==='running'&&typeof getSelection==='function'&&(g=>g&&!g.isCollapsed&&n.out.contains(g.anchorNode))(getSelection())
  if(n.out.textContent!==text&&!mine){const end=n.out.scrollHeight-n.out.scrollTop-n.out.clientHeight<16;n.out.textContent=text;if(end)n.out.scrollTop=n.out.scrollHeight}
 }
 // ---------- programs that keep running ----------
 const appNow=x=>shops.ids&&!shops.ids.has(x.id)?{...x,state:'gone'}:{...x,...apps.get(K.appKey(x))||(shops.ids?{state:'stopped'}:{})}
 const paintApps=()=>{for(const t of cur.turns)if((t.items||[]).some(x=>x.k==='app'))mark(t);paint()}
 // The list as the server knows it, from the card's own question or from the settings page.
 function useApps(v){
  if(!Array.isArray(v?.items))return
  apps.clear();shops.at=Date.now();shops.ids=new Set(v.items.map(w=>w.id))
  for(const w of v.items)for(const x of w.services||[])apps.set(w.id+'/'+x.name,{state:x.state,url:x.url,lan:x.lan||''})
  if(host)paintApps()
 }
 function lookApps(){
  if(local()||shops.wait||Date.now()-shops.at<20000)return
  const at=bound,mine=shops;mine.at=Date.now()
  mine.wait=call('/workshops').then(v=>{if(at===bound)useApps(v)},()=>{}).finally(()=>{mine.wait=null})
 }
 async function runApp(op,id,name,key){
  key='app'+key;if(busy.has(key)||!['start','stop'].includes(op))return
  busy.add(key);said.delete(key);paintApps()
  // Starting waits until the program answers, which can take a minute.
  try{const v=await send_('/workshops',{op,id,name},{timeout:120000});useApps(v);if(typeof Settings!=='undefined')Settings.get('apps')?.put?.(v);tell(op==='start'?'启动了':'停下了')}
  catch(e){said.set(key,errorText(e));tell(errorText(e));shops.at=0}
  finally{busy.delete(key);paintApps()}
 }
 // Documents and tables: the card shows the beginning, the whole thing opens in a sheet or as a file.
 function whole(id){
  if(!arts.has(id)){const x={v:null,wait:null};x.wait=call('/artifacts/'+id).then(v=>{x.v=v;return v},e=>{arts.delete(id);throw e});arts.set(id,x)}
  return arts.get(id).wait
 }
 const columnsOf=v=>(v?.columns||[]).map(c=>typeof c==='object'&&c?String(c.name??c.key??''):String(c))
 const rowsOf=v=>(v?.rows||[]).map(r=>Array.isArray(r)?r:(v.columns||[]).map(c=>r?.[c?.key??c?.name??c]))
 function sheetNode(v,max=200){
  const cols=columnsOf(v),rows=rowsOf(v),num=cols.map((_,k)=>rows.slice(0,50).every(r=>r[k]==null||r[k]===''||typeof r[k]==='number'))
  const show=x=>x==null?'':typeof x==='number'?x.toLocaleString('zh-CN',{maximumFractionDigits:4}):x===true?'是':x===false?'否':String(x)
  const wrap=el('div','chTable',el('table','',el('thead','',el('tr','',cols.map((c,k)=>{const n=el('th',num[k]&&rows.length?'end':'',c);n.scope='col';return n}))),el('tbody','',rows.slice(0,max).map(r=>el('tr','',cols.map((_,k)=>el('td',num[k]?'end':'',show(r[k]))))))))
  wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','表格，可以左右滑动')
  return wrap
 }
 const toName=to=>typeof to==='string'?to:to?.name||''
 // The card already carries the title, so a first heading that repeats it is left out.
 function docBody(x){
  const list=K.blocks(K.mend(String(x.preview||'')))
  return list[0]?.t==='h'&&K.plain([list[0]]).trim()===String(x.title||'').trim()?list.slice(1):list
 }
 // A few things to settle at once: pick or write for each, then one button sends them together.
 function severalAsked(n,all,open_,chosen,key){
  const mine=picks.get(key)||picks.set(key,all.map(()=>'')).get(key),line=(q,v)=>q.question.replace(/[？?：:]\s*$/,'')+'：'+v
  const parts=all.map((q,i)=>{
   const on=v=>open_?mine[i]===v:chosen.includes(line(q,v)),own=el('input','chKey');own.type='text';own.placeholder='自己写';own.setAttribute('aria-label',q.question+'，自己写');own.value=mine[i]&&!(q.options||[]).some(o=>o.label===mine[i])?mine[i]:''
   const buttons=(q.options||[]).map(o=>{const b=el('button','chChoice'+(on(o.label)?' isOn':''),el('b','',o.label),o.hint?el('small','',o.hint):'');b.type='button';b.disabled=!open_;b.setAttribute('aria-pressed',String(on(o.label)));b.onclick=()=>{mine[i]=mine[i]===o.label?'':o.label;own.value='';for(const x of buttons)show(x)};b.v=o.label;return b}),show=b=>{const y=mine[i]===b.v;b.classList.toggle('isOn',y);b.setAttribute('aria-pressed',String(y))}
   own.oninput=()=>{mine[i]=own.value.trim();buttons.forEach(show)}
   return el('div','chQuestion',el('b','chCardTitle',q.question),el('div','chChoices',buttons),open_?own:'')
  })
  const go=open_?mini('就按这些办','','','','isMain'):null
  if(go)go.onclick=e=>{e.stopPropagation();if(!mine.some(Boolean)){tell('先选一个，或者写一句');return}say(all.map((q,i)=>line(q,mine[i]||'你看着定')).join('\n'))}
  put(n,parts,go?el('div','chActs',go,el('span','chDim','没选的由助手定')):'')
 }
 const picks=new Map()
 // What the second reader still found is said on the paper itself, where he decides whether to send it.
 const doubts=x=>x.doubts?.length?el('div','chDoubts',el('b','','发出去之前看一眼'),el('ul','',x.doubts.map(t=>el('li','',t)))):''
 function artifact(n,x,c){
  const got=arts.get(x.id)?.v,sent=busy.has('sent'+x.id)
  if(!changed_(n,[x,!!got,sent,busy.has('get'+x.id),c.turn.items.length]))return
  // Read once more by a second pair of eyes before it was handed over (docs/brain.md §15).
  const seen=x.checked?'，交出前核对过':''
  const kind=x.as==='pptx'?'幻灯片':{doc:'文档',table:'表格',message:'消息草稿'}[x.kind]||'文件'
  if(x.kind==='file'){
   const b=mini(busy.has('get'+x.id)?'正在下载':'下载','get',{id:x.id,name:x.title||'文件'},'download','isMain');b.disabled=busy.has('get'+x.id)
   return put(n,el('div','chCardHead',pic('file-box'),el('b','',x.title||kind),el('small','',String(x.preview||'').slice(0,60)+seen)),doubts(x),el('div','chActs',b))
  }
  // The list only carries the start of it; a table needs its rows and a long message its end.
  if(!got&&!c.on&&(x.kind==='table'||x.kind==='message'&&String(x.preview||'').length>=600))whole(x.id).then(()=>{n.sig='';mark(c.turn);paint()},()=>{})
  if(x.kind==='message'){
   const text=String(got?.data?.text||x.preview||''),ref=typeof x.to==='object'&&/^(?:work|task):/.test(x.to?.ref||'')?x.to.ref:''
   // Said once, under the last draft of the answer.
   const who=toName(x.to),title=x.title||'消息草稿',only=c.turn.items.findLast?.(i=>i.k==='artifact'&&i.kind==='message')||x
   put(n,el('div','chCardHead',pic('send'),el('b','',title),el('small','',((!who?kind:title.includes(who)?'':'发给 '+who)+seen).replace(/^，/,''))),el('div','chLetter',text),doubts(x),
    el('div','chActs',mini('复制','copyMsg',{id:x.id},'copy','isMain'),ref?(b=>{b.disabled=sent;return b})(mini(sent?'已标记发送':'标记已发送','sent',{id:x.id,ref},sent?'check':'')):''),only.id===x.id?el('p','chDim','助手不会替你发出去，复制后自己发。'):'')
   return
  }
  const body=x.kind==='table'?(got?sheetNode(got.data?.sheets?.[0]||got.data,4):el('p','chDim',x.preview||'')):el('div','chText chClip',K.render(document,docBody(x),{openRef:true}))
  const n_=got?rowsOf(got.data?.sheets?.[0]||got.data).length:0,get=busy.has('get'+x.id)
  // What he asked for comes first; the other forms of the same paper stand next to it.
  const FORMS={docx:'Word',pdf:'PDF',pptx:'PPT',xlsx:'Excel',csv:'CSV'},of_=x.kind==='table'?['xlsx','pdf','csv']:x.as==='pptx'?['pptx','pdf']:['docx','pdf'],files=[...of_].sort((a,b)=>(b===x.as)-(a===x.as)).map((as,i)=>[as,i?FORMS[as]:'下载 '+FORMS[as]])
  put(n,el('div','chCardHead',pic(x.kind==='table'?'layout-grid':'file-text'),el('b','',x.title||kind),el('small','',(x.kind==='table'&&n_?'共 '+n_+' 行':kind)+seen)),body,doubts(x),
   el('div','chActs',mini('看全部','view',{id:x.id},'','isMain'),files.map(([as,label])=>{const b=mini(label,'get',{id:x.id,as,name:x.title||kind},as===files[0][0]?'download':'');b.disabled=get;return b})))
 }
 function paintEnd(n,t,turn,last,list){
  const on=turn.status==='running',e=turn.error,note=said.get('fb'+turn.id),offers=(turn.items||[]).filter(x=>x.k==='offer'&&x.status!=='dropped')
  if(!changed_(n,[turn.status,turn.link,turn.stopping,last,e,turn.learned,turn.feedback,note,busy.has('fb'+turn.id),list.length>0,[...said].filter(([k])=>(turn.learned||[]).some(x=>x.id===k)),offers.map(x=>[x.id,x.status])]))return
  n.dataset.state=turn.status
  const dots=()=>el('span','chDots',el('i'),el('i'),el('i'))
  if(on)return put(n,el('div','chPulse',dots(),turn.link==='lost'?'连接断了，正在接上。事情还在办':turn.stopping?'正在停下':list.length?'':'正在想'))
  const out=[],again=(label,text)=>last?mini(label,'again',{id:turn.id,text},'refresh-cw'):''
  if(turn.status==='unsent')out.push(el('div','chErr',el('p','','没发出去，可能是网络断了。'),mini('重新发送','resend',{id:turn.id},'refresh-cw','isMain')))
  else if(turn.status==='failed'){
   const code=e?.code||''
   out.push(el('div','chErr',el('p','',e?.text||'没有办完。'),!last?'':['unset','expired','key'].includes(code)?mini('填激活码','gate',{state:'unset'},'','isMain'):code==='consent'?mini('去看看','gate',{state:'consent'},'','isMain'):code==='context'?mini('开个新对话','new',{},'plus','isMain'):turn.unstored||['quota','limit','refused','secret'].includes(code)?'':again('再试一次',turn.user?.text||turn.user?.files?.length?null:'继续')))
  }else if(turn.status==='interrupted')out.push(el('div','chErr',el('p','',e?.text||'工作台中途关闭了，这件事没有做完。'),again('接着办','继续')))
  else if(turn.status==='stopped')out.push(el('div','chErr isCalm',el('p','','已停下。前面办好的都在。'),again('接着办','继续')))
  for(const x of (turn.learned||[]).slice(0,4))out.push(el('div','chLearned',pic('bookmark'),el('span','',said.get(x.id)==='off'?'已忘掉':'记住了：'+x.text),said.get(x.id)==='off'?'':mini('忘掉','forget',{id:x.id,turn:turn.id})))
  // One improvement to a way of working. He sees the exact words before he keeps them; a passed one goes away.
  for(const x of offers){
   const full=el('details','chOffer',el('summary','','看全文'),el('ul','',(x.more||[]).map(t=>el('li','',t))))
   out.push(el('div','chLearned isOffer',pic('bookmark'),el('span','',x.status==='kept'?'存下了：'+(x.say||x.name||''):x.text,x.more?.length?full:''),...(x.status==='open'&&!local()?[mini('存下','offerYes',{id:x.id,turn:turn.id}),mini('不用','offerNo',{id:x.id,turn:turn.id})]:[])))
  }
  const words=(turn.items||[]).some(x=>x.k==='text'&&x.text.trim())
  if(words&&turn.status!=='unsent'){
   const fb=turn.feedback,mk=(label,act,g,yes)=>{const b=button(label,act,'chIcon',g,{id:turn.id});b.setAttribute('aria-pressed',String(yes));return b}
   out.push(el('div','chAfter',button('复制回答','copy','chIcon','copy',{id:turn.id}),local()?'':[mk('有用','good','good',fb?.ok===true),mk('不对','bad','bad',fb?.ok===false)]))
   if(note==='ask'){
    const x=el('textarea','chWhy');x.rows=2;x.maxLength=600;x.placeholder='哪里不对，写一句';x.value=n.querySelector?.('.chWhy')?.value||'';x.setAttribute('aria-label','哪里不对')
    out.push(el('div','chWhyBox',x,el('div','chActs',mini('告诉助手','why',{id:turn.id},'','isMain'),mini('算了','whyNot',{id:turn.id}))))
   }else if(note)out.push(el('p','chDim',note))
  }
  put(n,out)
 }
 // ---------- before first use ----------
 function gateCard(state){
  const box=el('div','chGate')
  if(state==='consent'){
   const where=S.data?.host||'助手的服务器'
   box.append(el('h3','','第一次用，先说清楚'),el('p','','助手要看到内容才能帮上忙。你同意以后：'),
    el('ul','',el('li','','你说的话、发的文件，要它整理的聊天记录和要它看的交回，和回答时用得着的记录（人、活、日程、台账、资料文字），会发到 ',el('b','',where),' 处理。'),el('li','','用不着的记录留在这台电脑上。助手不会替你给别人发消息。'),el('li','','要查外面的价格、规范、厂家时，它会上网搜，搜的那几个字会发到公开的搜索网站。'),el('li','','工作日早上 8:30 会自动看一遍，写一份简报。不要的话在「设置」里关掉。'),el('li','','随时可以在「设置」里停用。')),
    el('div','chActs',mini('同意，开始用','agree',{},'','isMain'),mini('先不用','gateOff',{})),el('p','chGateErr isRisk'))
  }else{
   const x=el('textarea','chCode');x.rows=3;x.placeholder='把收到的激活码整段贴进来';x.setAttribute('aria-label','激活码');x.spellcheck=false;x.autocomplete='off'
   x.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();box.querySelector('[data-act="chat:activate"]')?.click()}}
   box.append(el('h3','',state==='expired'?'助手的使用期到了':'填上激活码，助手就能用'),el('p','',state==='expired'?'找给你开通的人续期。续好以后过一分钟刷新这一页，就能接着用；他给了新的激活码，就贴在下面。工作台里的记录都还在。':S.data?.problem||'激活码由给你装工作台的人提供，WBAI1 开头。没有它，工作台的其他功能照常用。'),x,
    el('div','chActs',mini('激活','activate',{},'','isMain'),gate?mini('先不填','gateOff',{}):''),el('p','chGateErr isRisk'))
  }
  return box
 }
 function nudgeGate(){setTimeout(()=>{const n=flow?.querySelector('.chGate');if(!n)return;n.scrollIntoView({block:'nearest'});(n.querySelector('.chCode')||n.querySelector('button'))?.focus({preventScroll:true})},160)}
 async function pass(node,path,body){
  const box=node.closest('.chGate'),err=box.querySelector('.chGateErr');err.textContent='';node.disabled=true
  try{
   const v=await send_(path,body,{timeout:40000})
   S.data=v;S.at=Date.now();useStatus(v);home_()
   gate=v.state==='ready'?'':v.state
   for(const f of ears)try{f(v)}catch{}
   if(typeof Assistant!=='undefined')Assistant.refresh?.()
   const w=waiting;if(!gate&&w){waiting=null;say(w.text,w);keep(true)}
   paint(true);if(!gate)focusInput();else nudgeGate()
  }catch(e){err.textContent=e.status===403?'这一步要在装了工作台的那台电脑上做。':errorText(e)}
  finally{node.disabled=false}
 }
 // ---------- records ----------
 const openers={project:id=>'project:'+id,task:id=>'taskInfo:'+id,work:id=>'txDetail:'+id,todo:id=>'day:todo:'+id,person:id=>'day:person:'+id,event:id=>'co:event:'+id,entry:id=>'co:entry:'+id,ledger:id=>'co:ledger:'+id,lesson:id=>'slLesson:'+id,asset:id=>'asset:'+id,memory:id=>'srchMem:'+id}
 // These lead to another page, so the chat makes room; the others open as a sheet on top of it.
 const pages=new Set(['project','person','ledger'])
 const there=(k,id)=>{const c=s.company||{},l={project:s.projects,task:s.tasks,person:s.people,asset:s.assets,event:c.events,entry:c.entries,ledger:c.ledgers,lesson:s.practice?.lessons,memory:s.memory}[k];return k==='work'?D.state(s).work.some(x=>x.id===id):!Array.isArray(l)||l.some(x=>x.id===id)}
 async function openRef(ref){
  const at=String(ref).indexOf(':'),k=ref.slice(0,at),id=ref.slice(at+1)
  if(!Object.hasOwn(openers,k))return
  if(!there(k,id)&&typeof syncWork==='function')await syncWork('quiet')
  if(!there(k,id))return notice('这条记录已经不在了')
  if(pages.has(k)){if(mode==='over'){opened=false;mind()}else if(mode==='page'){opened=true;mind()}}
  return action(openers[k](id))
 }
 const kinds={taskInfo:'task',txDetail:'work',asset:'asset',slLesson:'lesson',person:'person'},parts2={day:['todo'],co:['event','entry']}
 // 'txDetail:w1' → 'work:w1': which record an act shows, '' when it is not one.
 function refOf(act){
  const [k,a,z]=String(act||'').split(':'),r=Object.hasOwn(kinds,k)&&a?kinds[k]+':'+a:Object.hasOwn(parts2,k)&&parts2[k].includes(a)&&z?a+':'+z:''
  return /^[a-z]+:[A-Za-z0-9_.-]{1,120}$/.test(r)?r:''
 }
 const less=x=>!!x.reach&&mayTrust()&&LEVEL[trust()]<x.reach   // a card that he could spare himself from now on
 const turnOf=id=>cur.turns.find(x=>x.id===id)
 async function decide(id,ok,node){
  const t=cur,at=bound,card=()=>{for(const turn of t.turns)for(const x of turn.items||[])if(x.k==='approval'&&x.id===id)return {turn,x};return null}
  const show=()=>{const c=card();if(c)mark(c.turn);paint()}
  // The second half of a double click must not land on the card that moved up into this place.
  if(busy.has(id)||!card()||Date.now()-calm<400)return
  const fields=[...node?.closest?.('.ch_approval')?.querySelectorAll('.chKey')||[]],body={ok}
  if(ok&&fields.length){
   const empty=fields.find(n=>!n.value.trim()&&!n.dataset.optional);if(empty){said.set(id,'「'+empty.dataset.label+'」还没有填');show();tell(said.get(id));empty.focus();return}
   body.values=Object.fromEntries(fields.map(n=>[n.dataset.name,n.value.trim()]))
  }
  busy.add(id);said.delete(id)
  // Further cards are waiting: the page stays where it is, so that none of them slides away under the pointer.
  if(t.turns.some(x=>(x.items||[]).some(i=>i.k==='approval'&&i.id!==id&&i.status==='open')))stick=false
  show()
  try{
   // A command that ends its job is carried out before the answer comes; one the assistant waits for runs in the next turn.
   const asked=send_('/approvals/'+id,body,{timeout:card().x.code?1860000:90000})
   // From here on the values are nowhere in the page, whatever the answer will be.
   delete body.values;for(const n of fields)n.value=''
   const r=await asked;if(at!==bound)return
   // The conversation may have been read again meanwhile, so the card is looked up anew.
   const c=card();if(c)settle(c,r)
   if(ok)syncSoon(50)
   if(r.turn)goOn(r.turn,r.approval.title||c?.x.title||'')
  }catch(e){
   if(at!==bound)return
   // Somebody else may have answered it, or the answer was lost on the way: show how it stands now.
   if(!e.status||e.status===400||e.status===409)await after(t,card)
   const c=at===bound?card():null;if(c?.x.status==='open'){said.set(id,errorText(e).replace(/[。.]?$/,'。')+(fields.length?'刚才填的没有留下，要重新填一次。':''));tell(said.get(id))}
  }finally{busy.delete(id);calm=Date.now();show()}
 }
 function settle({turn,x},r){
  Object.assign(x,{status:r.approval.status,result:r.approval.result})
  let seq=x.seq
  for(const q of r.receipts||[])if(!turn.items.some(i=>i.k==='receipt'&&i.id===q.id))turn.items.push({k:'receipt',id:q.id,text:q.text,ref:q.ref||'',undo:!!q.undo,seq:seq+=.01,mine:true})
  turn.items.sort((a,b)=>a.seq-b.seq)
  tell(x.status==='approved'?(r.turn?'确认了，助手接着办':'办好了'):x.status==='declined'?'没有办':x.result||'没有办成')
 }
 // Confirmed but without a result yet: the command is still at work, so the page looks again until it is over.
 async function after(t,card){
  for(let i=0;i<400;i++){
   await load(t,true);const x=card()?.x
   if(!x||x.status!=='approved'||x.result||t.fail||threads.get(t.id)!==t){t.fail='';return}
   await new Promise(done=>setTimeout(done,5000))
  }
 }
 // The assistant goes on by itself after a card. The server names the turn, and it is watched like any other: one node,
 // one stream, whether this answer, another card or the conversation read again brought it here first.
 function goOn(v,title){
  if(!/^[A-Za-z0-9_-]{8,64}$/.test(v.id||'')||!/^[A-Za-z0-9_-]{8,64}$/.test(v.thread||''))return
  let t=threads.get(v.thread);if(!t){t={id:v.thread,title:items?.find(x=>x.id===v.thread)?.title||'',turns:[],loaded:false,shown:20};threads.set(t.id,t)}
  let turn=t.turns.find(x=>x.id===v.id)
  if(!turn){turn={id:v.id,thread:t.id,at:new Date().toISOString(),status:'running',user:{text:'',files:[],resume:title},items:[],learned:[],n:0};t.turns.push(turn);t.fresh=false;t.at=Date.now();if(cur===t){remember();if(!stick)news=true}}
  if(!turn.over&&!turn.live)follow(t,turn)
  mark(turn);paint(true)
 }
 async function undo(id,turnId){
  if(busy.has(id))return
  const turn=turnOf(turnId),x=turn?.items.find(i=>i.k==='receipt'&&i.id===id);if(!x)return
  busy.add(id);said.delete(id);mark(turn);paint()
  try{await send_('/undo',{id});x.undone=true;for(const o of turn.items)if(o.k==='offer'&&o.id===x.offer)o.status='open';tell('已撤回');syncSoon(50)}
  catch(e){said.set(id,errorText(e))}
  finally{busy.delete(id);mark(turn);paint()}
 }
 async function feedback(id,ok,note=''){
  const turn=turnOf(id);if(!turn)return
  const old=turn.feedback;turn.feedback={ok,note}
  if(ok)said.set('fb'+id,'');else if(!note)said.set('fb'+id,'ask')
  mark(turn);paint()
  try{await send_('/turns/'+id+'/feedback',{ok,note});if(note)said.delete('fb'+id)}
  catch(e){turn.feedback=old;if(!note)said.delete('fb'+id);showError(e);mark(turn);return paint()}
  mark(turn);paint()
  // What was wrong is told to the assistant in this conversation: it corrects the matter now, and learns from it like
  // from anything else he says. An older answer is named, so that it does not correct the wrong one.
  if(note){const last=threads.get(turn.thread)?.turns.at(-1)?.id===id,words=K.plain(K.blocks((turn.items||[]).filter(x=>x.k==='text').map(x=>x.text).join('\n'))).replace(/\s+/g,' ').trim();await say((last||!words?'刚才那条不对：':'前面说「'+(words.length>30?words.slice(0,30)+'…':words)+'」的那条不对：')+note,{thread:turn.thread})}
 }
 async function editThread(id,set){
  const r=await send_('/threads/'+id,set),x=items?.find(z=>z.id===id),t=threads.get(id)
  if(x)Object.assign(x,r.thread,{status:x.status});if(t)t.title=r.thread.title
  naming=menu='';paintSide();paintHead()
 }
 const rename=(x,title)=>{title=title.trim();if(!title)return notice('给对话起个名字');return editThread(x.id,{title}).catch(showError)}
 // ---------- buttons ----------
 function act(a,z,node){
  const d=node?.dataset||{}
  switch(a){
  case 'toggle':return toggle()
  case 'open':return open()
  case 'close':return close()
  case 'new':fresh();if(!draft().text)draft().focus=null;toComposer();sideOpen=false;paintSide();return focusInput()
  case 'expand':return expand()
  case 'about':return open({focus:{ref:d.ref,title:d.title||''}})
  case 'side':sideOpen=!sideOpen;if(sideOpen)loadList();paintSide();if(!sideOpen)return focusInput()
   // On a phone the keyboard would cover the list that was just asked for.
   return (media('(pointer:coarse)')||phone()?list_.querySelector('button')||parts.find:parts.find).focus({preventScroll:true})
  case 'go':{const id=d.id;sideOpen=false;select(id);return phone()?undefined:focusInput()}
  case 'thread':return open({thread:d.id})
  case 'menu':menu=menu===d.id?'':d.id||'';naming=dropping='';return paintSide()
  case 'name':naming=d.id;menu='';return paintSide()
  case 'rename':return rename(items.find(x=>x.id===d.id),list_.querySelector('.chRename')?.value||'')
  case 'pin':return editThread(d.id,{pinned:!items.find(x=>x.id===d.id)?.pinned})
  case 'drop':dropping=d.id;menu='';return paintSide()
  case 'erase':return call('/threads/'+d.id,{method:'DELETE'}).then(()=>{
   items=items.filter(x=>x.id!==d.id);dropping='';for(const x of threads.get(d.id)?.turns||[])drop(x);threads.delete(d.id);drafts.delete(d.id);keep()
   if(cur.id===d.id){cur=blankThread();threads.set(cur.id,cur);remember();toComposer()}
   paint(true);paintSide()
  })
  case 'older':{const h=scroll.scrollHeight;cur.shown=(cur.shown||20)+20;stick=false;all=true;paintNow();scroll.scrollTop+=scroll.scrollHeight-h;return}
  // While text is still coming in, a slow glide would never arrive: the places it passes count as reading higher up.
  case 'bottom':stick=true;news=false;scroll.scrollTo({top:scroll.scrollHeight,behavior:motionOK()&&!running(cur)?'smooth':'auto'});return paintDown()
  case 'send':submit_();return phone()?undefined:input.focus({preventScroll:true})
  case 'stop':stop();return
  case 'pick':return parts.picker.click()
  case 'unfile':{const v=draft(),f=v.files.find(x=>x.key===d.id);f?.stop?.();if(f?.url)URL.revokeObjectURL(f.url);v.files=v.files.filter(x=>x!==f);if(!v.files.length)v.after=false;keep();paintFoot();return focusInput()}
  case 'notYet':draft().after=false;keep();paintFoot();return focusInput()
  case 'unfocus':draft().focus=null;keep();paintFoot();return focusInput()
  case 'start':{const x=starters(6)[+z];if(!x)return;if(/[：:]$/.test(x.ask)){draft().text=x.ask;toComposer();return focusInput()}say(x.ask);return}
  case 'find':{const v=$('q')?.value.trim();return open(v?{text:'帮我找一下：'+v,send:true}:{})}
  case 'homeStart':{const x=starters(6)[+z];if(x)open({text:x.ask,send:!/[：:]$/.test(x.ask),fresh:true});return}
  case 'homeFile':{const n=document.createElement('input');n.type='file';n.multiple=true;n.accept=K.ACCEPT;n.onchange=()=>takeFiles([...n.files]);n.click();return}
  case 'homeSend':{const n=$('chHomeText'),v=n?.value.trim();if(!v)return n?.focus();n.value='';fit(n);open({text:v,send:true});return}
  case 'answer':say(d.answer);return
  case 'again':{const x=turnOf(d.id);if(d.text)say(d.text);else if(x)say(x.user.text,{files:x.user.files||[],focus:x.user.focus||null});return}
  case 'resend':{const x=turnOf(d.id);if(x?.first){x.status='running';mark(x);paint();follow(cur,x,x.first)}return}
  case 'steps':case 'step':return fold(d.id)
  case 'ref':return openRef(d.ref)
  case 'yes':case 'no':return decide(d.id,a==='yes',node)
  case 'always':return trustTo(d.v).then(ok=>ok&&decide(d.id,true,node))
  case 'trust':return trustMenu(!trusting)
  case 'trustTo':return trustTo(d.v)
  case 'app':return runApp(d.op,d.id,d.name,d.key)
  case 'undo':return undo(d.id,d.turn)
  case 'offerYes':case 'offerNo':return send_('/turns/'+d.turn+'/offer',{offer:d.id,ok:a==='offerYes'}).then(r=>{const t=turnOf(d.turn);if(t){t.items=r.items||t.items;mark(t)}paint()})
  case 'forget':return send_('/notes',{op:'remove',id:d.id}).catch(e=>{if(e.status!==400&&e.status!==404)throw e}).then(()=>{said.set(d.id,'off');const x=turnOf(d.turn);if(x)mark(x);paint()})
  case 'copy':return copyText(K.plain(K.blocks((turnOf(d.id)?.items||[]).filter(x=>x.k==='text').map(x=>x.text).join('\n\n'))),node)
  case 'good':return feedback(d.id,true)
  case 'bad':return feedback(d.id,false)
  case 'why':{const v=node.closest('.chWhyBox').querySelector('textarea').value.trim();if(!v)return node.closest('.chWhyBox').querySelector('textarea').focus();return feedback(d.id,false,v)}
  case 'whyNot':said.delete('fb'+d.id);{const x=turnOf(d.id);if(x)mark(x)}return paint()
  case 'copyMsg':{const got=arts.get(d.id)?.v,x=cur.turns.flatMap(t=>t.items||[]).find(i=>i.k==='artifact'&&i.id===d.id);return copyText(String(got?.data?.text||x?.preview||''),node)}
  case 'sent':{
   const [k,id]=d.ref.split(':')
   return save({type:k==='work'?'d-mark-sent':'o-mark-sent',id,time:new Date().toTimeString().slice(0,5)}).then(()=>{busy.add('sent'+d.id);for(const t of cur.turns)mark(t);paint()})
  }
  case 'view':return whole(d.id).then(v=>{
   openBox(v.title||'内容','<div class="chSheet"></div>')
   const box=$('dlg').querySelector('.chSheet');if(!box)return
   if(v.kind!=='table'){box.classList.add('chText');box.append(...K.render(document,docBody({preview:v.data?.markdown||v.data?.text||'',title:v.title}),{openRef:true}));return}
   for(const t of v.data?.sheets||[v.data]){const n=rowsOf(t).length;if(v.data?.sheets?.length>1)box.append(el('h3','',t.name||'表格'));box.append(sheetNode(t));if(n>200)box.append(el('p','chDim','这里只显示前 200 行，共 '+n+' 行。下载后看全部。'))}
  })
  case 'get':{
   busy.add('get'+d.id);const again=()=>{busy.delete('get'+d.id);for(const t of cur.turns)mark(t);paint()};for(const t of cur.turns)mark(t);paint()
   return call('/artifacts/'+d.id+'/download'+(d.as?'?as='+d.as:''),{blob:true,timeout:d.as&&d.as!=='pdf'?120000:600000}).then(b=>download((d.name||'文件')+(d.as?'.'+(/^text\/html/.test(b.type)?'html':d.as):''),b)).finally(again)
  }
  case 'gate':gate=d.state;paint(true);return nudgeGate()
  case 'gateOff':gate='';if(waiting){const w=waiting;waiting=null;back_(draftKey(),w)}paint(true);if(!cur.turns.length&&S.data?.state!=='ready')close();return
  case 'agree':return pass(node,'/consent',{on:true})
  case 'activate':{const n=node.closest('.chGate').querySelector('.chCode'),code=n.value.replace(/\s+/g,'');if(!code){node.closest('.chGate').querySelector('.chGateErr').textContent='先把激活码贴进来';return n.focus()}return pass(node,'/activate',{code})}
  case 'status':S.fail='';paint(true);return refresh()
  case 'reload':cur.loaded=false;return load(cur)
  }
 }
 // ---------- the box at the top of the home page ----------
 const chips_=()=>starters(3).map((x,i)=>b(x.label,'chat:homeStart:'+i,'chHomeStart')).join('')
 function newsLine(){
  const x=(S.data?.news||[])[0];if(!x?.text||store(disk,'studio.chat.read.'+bound)===x.turn)return ''
  const text=K.plain(K.blocks(x.text)).replace(/\s+/g,' ')
  return '<button type="button" class="chHomeNews" data-act="chat:thread" data-id="'+h(x.thread)+'" data-turn="'+h(x.turn)+'">'+ic('file-text')+'<b>'+h(x.name||'简报')+'</b><span>'+h(text)+'</span><small>'+h(K.clock(x.at))+'</small></button>'
 }
 function home(){
  return '<section class="chHome" data-key="chHome" aria-label="交代给助手"><div class="chHomeBox" data-keep="chHome"><textarea id="chHomeText" rows="1" enterkeyhint="send" autocomplete="off" aria-label="交代一件事，或者问一句" placeholder="交代一件事，或者问一句"></textarea>'+
   (local()?'':'<button type="button" class="chIcon chClip" data-act="chat:homeFile" aria-label="加文件" title="加文件">'+draw24(shapes.clip)+'</button>')+
   '<button type="button" class="chIcon chGo" data-act="chat:homeSend" aria-label="交给助手" title="交给助手">'+draw24(shapes.up)+'</button></div><div class="chHomeStarts">'+chips_()+'</div>'+newsLine()+'</section>'
 }
 // What he has typed on the home page goes along with the file.
 function takeFiles(files){if(!files.length)return;const n=$('chHomeText'),text=n?.value.trim()||'';if(n){n.value='';fit(n)}open({file:files,...(text?{text,own:true}:{})})}
 function home_(){
  const n=typeof document!=='undefined'&&document.querySelector('.chHome');if(!n)return
  const box=n.querySelector('.chHomeStarts');if(box&&box.innerHTML!==chips_())box.innerHTML=chips_()
  const line=newsLine(),old=n.querySelector('.chHomeNews');if(line&&!old)n.insertAdjacentHTML('beforeend',line);else if(!line&&old)old.remove()
 }
 if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
  // A file let go anywhere on the page is for the assistant. Without this the browser leaves the workbench to open it.
  // Places with their own use for a file (this chat, forms, a file field) have already said so.
  const mine=e=>!e.defaultPrevented&&[...(e.dataTransfer?.types||[])].includes('Files')&&!e.target.closest?.('input[type=file]'),free=()=>typeof s!=='undefined'&&s&&!local()&&!sheetShown(),cue=on=>{if(on)document.documentElement.dataset.drop='yes';else delete document.documentElement.dataset.drop}
  document.addEventListener('dragover',e=>{if(!mine(e))return cue(false);e.preventDefault();const ok=free();e.dataTransfer.dropEffect=ok?'copy':'none';cue(ok)})
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)cue(false)})
  document.addEventListener('drop',e=>{cue(false);if(!mine(e))return;e.preventDefault();if(free())takeFiles([...e.dataTransfer.files])})
  document.addEventListener('input',e=>{if(e.target?.id==='chHomeText')fit(e.target)})
  document.addEventListener('keydown',e=>{
   if(e.target?.id==='chHomeText'&&e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey&&!e.altKey){e.preventDefault();if(!e.repeat)act('homeSend')}
   if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey&&e.key?.toLowerCase()==='j'&&typeof s!=='undefined'&&s&&!document.querySelector('.sureBox')){e.preventDefault();toggle()}
  })
  document.addEventListener('click',e=>{const n=e.target.closest?.('.chHomeNews');if(n){store(disk,'studio.chat.read.'+bound,n.dataset.turn);n.remove()}},true)
 }
 return {open,close,toggle,act,visible,status,refresh,onReady,boot,layout,home,icon,focusOf,refOf,apps:useApps,get mode(){return mode}}
})()
// 「问助手」 next to a record: the chat opens knowing which one is meant.
const askButton=(ref,title='',cls='link')=>'<button type="button" class="'+cls+' askChat" data-act="chat:about" data-ref="'+h(ref)+'" data-title="'+h(title)+'" aria-label="'+h('问助手'+(title?'：'+title:''))+'">'+BossChat.icon+'<span>问助手</span></button>'
// The same in the head of the sheet that is open now.
function askHere(ref,title=''){
 const box=$('dlg')?.querySelector('.dhead');if(!box||box.querySelector('.askChat'))return
 const last=box.querySelector('[data-act="close"]');const t=document.createElement('template');t.innerHTML=askButton(ref,title,'askHead')
 if(last)last.before(t.content);else box.append(t.content)
}
