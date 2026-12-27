// Chat logs and old records → messages and inbox proposals. Pure functions shared by the page and the server.
// Input is only text the owner pasted or exported himself; nothing here reads or decrypts a chat app's database.
// parse(text) → {format, confidence, candidates, messages:[{n,speaker,time,text,kind,approx?}], speakers, range, warnings}
// guess() pairs nicknames with people, extract() finds tasks/promises/decisions/feedback/lessons by rules,
// table()/tableItems()/proseItems() turn old spreadsheets and documents into proposals, merge() folds model results in.
import {Owner} from './owner.mjs'
export const ChatParse=(()=>{
 // ---------- small helpers ----------
 const pad=n=>String(n).padStart(2,'0')
 const ymd=(y,m,d)=>y+'-'+pad(m)+'-'+pad(d)
 const real=(y,m,d)=>{const t=new Date(Date.UTC(y,m-1,d));return y>=1990&&y<=2100&&t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d}
 const addDays=(day,n)=>{const t=new Date(day+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
 const daysBetween=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5)
 const isDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)
 const cut=(v,n)=>{const t=String(v??'').trim();return t.length>n?t.slice(0,n-1)+'…':t}
 const squash=t=>String(t||'').replace(/\s+/g,' ').trim()
 const fnv=(text,seed)=>{let h=seed>>>0;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}
 const digest=text=>fnv(text,0x811c9dc5)+fnv(text,0x9e3779b9)
 const clean=text=>String(text??'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/[\u200b-\u200f\u2028\u2029\u2060]/g,'').replace(/[\u00a0\u2002\u2003\u2009]/g,' ')
 const WEEK='[一二三四五六日天]'
 const weekIndex=c=>'日一二三四五六'.indexOf(c==='天'?'日':c)
 // ---------- time stamps ----------
 const AP='(?:上午|下午|中午|晚上|凌晨|早上|傍晚|夜里)'
 const CLOCK=`(?:${AP}\\s*)?\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*[AaPp][Mm])?`
 const FULL=`\\d{4}\\s*[-/.年]\\s*\\d{1,2}\\s*[-/.月]\\s*\\d{1,2}\\s*日?`
 const MD=`\\d{1,2}[-/月]\\d{1,2}日?`
 const REL=`(?:昨天|前天|今天|(?:星期|周)${WEEK})`
 const STAMP=`(?:(?:${FULL}|${MD})(?:\\s*(?:星期|周)${WEEK})?[\\sT]*|${REL}\\s*)?${CLOCK}`
 const FENCE='[\\s\\-—–=_·.*~#]*'
 const reSep=new RegExp(`^${FENCE}(${FULL}|\\d{1,2}月\\d{1,2}日|昨天|前天|今天|(?:星期|周)${WEEK})(?:\\s*(?:星期|周)${WEEK})?${FENCE}$`)
 const reStampLine=new RegExp(`^[\\s\\-—–=_·.*~\\[【(（]*(${STAMP})[\\s\\-—–=_·.*~\\]】)）]*$`)
 const reTitle=/(?:的聊天记录|聊天记录如下|群聊的聊天记录)\s*[:：]?\s*$|^聊天记录\s*$/
 // Reads one stamp against the running context (year and date seen so far, import day).
 function readStamp(raw,ctx){
  const t=String(raw||'').trim()
  let date='',approx=false,rel=false,m
  if((m=/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(t))){
   const y=+m[1],mo=+m[2],d=+m[3]
   if(real(y,mo,d)){date=ymd(y,mo,d);ctx.year=y;ctx.yearSure=true}
  }else if((m=/^(\d{1,2})[-/月](\d{1,2})日?/.exec(t))&&!/^\d{1,2}:\d/.test(t)){
   const mo=+m[1],d=+m[2]
   let y=ctx.year||+ctx.day.slice(0,4)
   if(real(y,mo,d)){
    if(!ctx.yearSure&&ymd(y,mo,d)>ctx.day)y--
    if(real(y,mo,d)){date=ymd(y,mo,d);approx=!ctx.yearSure;if(approx)ctx.noYear++}
   }
  }else if((m=/^(昨天|前天|今天|(?:星期|周)([一二三四五六日天]))/.exec(t))){
   if(m[1]==='今天')date=ctx.day
   else if(m[1]==='昨天')date=addDays(ctx.day,-1)
   else if(m[1]==='前天')date=addDays(ctx.day,-2)
   else{const want=weekIndex(m[2]),now=new Date(ctx.day+'T00:00:00Z').getUTCDay();date=addDays(ctx.day,-((now-want+7)%7))}
   approx=true;ctx.guessed++;rel=true
  }
  let clock=''
  if((m=new RegExp(`(${AP})?\\s*(\\d{1,2}):(\\d{2})(?::\\d{2})?\\s*([AaPp][Mm])?\\s*$`).exec(t))){
   let hh=+m[2];const mm=+m[3],ap=m[1]||'',pm=(m[4]||'').toLowerCase()
   if((/下午|晚上|傍晚|夜里/.test(ap)||pm==='pm')&&hh<12)hh+=12
   if((/凌晨|上午|早上/.test(ap)||pm==='am')&&hh===12)hh=0
   if(/中午/.test(ap)&&hh<11)hh+=12
   if(hh<24&&mm<60)clock=pad(hh)+':'+pad(mm)
  }
  if(!date&&clock){
   date=ctx.date;approx=ctx.approx||!date;rel=!!ctx.rel
   // A clock that jumps from late night to early morning without a date line is the next day.
   if(date&&ctx.clock&&ctx.clock>='20:00'&&clock<'04:00'){date=addDays(date,1);approx=true}
   if(!date)ctx.noDate++
  }
  if(date){ctx.date=date;ctx.approx=approx;ctx.rel=rel}
  if(clock)ctx.clock=clock
  return {date,clock,approx,...(rel?{rel:true}:{}),time:date?date+(clock?' '+clock:''):clock}
 }
 const context=day=>({day:isDay(day)?day:new Date().toISOString().slice(0,10),year:0,yearSure:false,date:'',approx:false,clock:'',noYear:0,noDate:0,guessed:0})
 // ---------- message kinds ----------
 const kinds={text:'文字',image:'图片',voice:'语音',video:'视频',file:'文件',sticker:'表情',recall:'撤回',system:'系统提示',link:'链接',location:'位置',money:'红包转账',call:'通话',record:'聊天记录',row:'表格行',para:'段落'}
 const SYSTEM=/(?:撤回了一条消息|邀请.{1,40}加入了群聊|加入了群聊|移出了群聊|修改群名为|你已添加了|以上是打招呼的内容|拍了拍|开启了朋友验证|成为新群主|退出了群聊)/
 function kindOf(text,speaker){
  const t=squash(text)
  if(/^\[(?:图片|照片|Photo|Image|image)\]$/.test(t))return 'image'
  if(/^\[(?:语音|Voice)\]/.test(t))return 'voice'
  if(/^\[(?:视频|Video)\]/.test(t))return 'video'
  if(/^\[(?:文件|File)\]/.test(t))return 'file'
  if(/^\[(?:动画表情|表情|Sticker|自定义表情)\]$/.test(t))return 'sticker'
  if(/^.{0,40}撤回了一条消息$/.test(t))return 'recall'
  if(/^\[(?:链接|分享|轻应用|公共账号文章)\]/.test(t))return 'link'
  if(/^\[(?:位置|Location)\]/.test(t))return 'location'
  if(/^\[(?:红包|转账|收款)\]/.test(t))return 'money'
  if(/^\[(?:语音通话|视频通话)\]|^通话时长/.test(t))return 'call'
  if(/^\[聊天记录\]/.test(t))return 'record'
  if(!speaker&&SYSTEM.test(t))return 'system'
  return 'text'
 }
 const typeCodes={1:'text',3:'image',34:'voice',43:'video',47:'sticker',48:'location',49:'link',50:'call',10000:'system',10002:'recall'}
 function typeOf(v,text,speaker){
  const s=String(v??'').trim().toLowerCase()
  if(!s)return kindOf(text,speaker)
  if(typeCodes[+s])return typeCodes[+s]==='text'?kindOf(text,speaker):typeCodes[+s]
  for(const [k,re] of [['image',/图片|image|photo|picture/],['voice',/语音|voice|audio/],['video',/视频|video/],['file',/文件|file|attachment/],['sticker',/表情|sticker|emoji/],['system',/系统|system|notice/],['recall',/撤回|recall|revoke/],['link',/链接|link|share/],['location',/位置|location/],['money',/红包|转账|money|transfer/],['call',/通话|call/]])if(re.test(s))return k
  return kindOf(text,speaker)
 }
 // ---------- line formats ----------
 const NAME_BAD=/^(?:今天|明天|后天|昨天|前天|上午|下午|晚上|中午|早上|凌晨|傍晚|周[一二三四五六日天]|星期|下周|本周|这周|大概|大约|约|预计|改到|改成|定在|约在|时间|开会|会议|集合|截止|最晚|最迟|大约在|是|在|到)/
 const nameOk=n=>{const t=String(n||'').trim();return t.length>=1&&t.length<=40&&!/[，。！？!?、；;]/.test(t)&&!NAME_BAD.test(t)&&!/^\d+$/.test(t)&&!/^https?$/i.test(t)}
 const reNameTime=new RegExp(`^([^\\s:：\\[\\]【】].{0,38}?)\\s+(${STAMP})\\s*$`)
 const reTimeName=new RegExp(`^(${STAMP})\\s+([^:：\\s][^:：]{0,39}?)\\s*$`)
 const reInline=new RegExp(`^(${STAMP})\\s+([^:：\\s][^:：]{0,39}?)\\s*[:：]\\s?(.*)$`)
 const reBracket=new RegExp(`^[\\[【(（]\\s*(${STAMP})\\s*[\\]】)）]\\s*([^:：]{1,40}?)\\s*[:：]\\s?(.*)$`)
 const reColon=/^([^\s:：，,。！？!?、"“”'‘’()（）\[\]【】<>《》]{1,20})\s*[:：]\s?(.*\S.*)$/
 const formats={
  'name-time':'「名字 时间」下一行是内容（常见于聊天工具的电脑端或团队会话导出）',
  'time-name':'「时间 名字」下一行是内容（常见导出工具的文本）',
  forward:'合并转发的聊天记录',
  mail:'手机聊天工具「更多 → 邮件」得到的文字',
  bracket:'「[时间] 名字: 内容」',
  inline:'「时间 名字: 内容」一行一条',
  colon:'「名字：内容」',
  csv:'表格导出（.csv，常见的会话记录和团队协作导出文件）',
  html:'网页格式导出（.html）',
  json:'数据文件导出（.json / .jsonl）',
  plain:'没有格式的文字（按段落整理）',
  table:'表格（看起来不是聊天记录，可以按往年资料导入）'
 }
 const lineFormats=['name-time','time-name','bracket','inline','colon']
 const strip=n=>String(n||'').trim().replace(/^[@＠"“「'‘]+|["”」'’:：]+$/g,'').trim()
 function runLines(lines,fmt,day){
  const ctx=context(day),out=[]
  let cur=null,headers=0,hits=0,aux=0,preamble=0,cont=0,pending=null,nonblank=0,empty=0
  const push=(speaker,stamp,text)=>{
   cur={speaker:strip(speaker),time:stamp?.time||'',approx:!!stamp?.approx,rel:!!stamp?.rel,lines:text==null?[]:[text]}
   out.push(cur)
  }
  for(const raw of lines){
   const line=raw.replace(/\s+$/,'')
   if(!line.trim()){if(cur&&cur.lines.length)cur.lines.push('');continue}
   nonblank++
   const t=line.trim()
   if(reTitle.test(t)&&t.length<=60){aux++;continue}
   let m
   if((m=reSep.exec(t))){readStamp(m[1],ctx);ctx.clock='';aux++;continue}
   if(fmt==='bracket'&&(m=reBracket.exec(t))&&nameOk(m[2])){push(m[2],readStamp(m[1],ctx),m[3]);hits++;continue}
   if(fmt==='inline'&&(m=reInline.exec(t))&&nameOk(m[2])){push(m[2],readStamp(m[1],ctx),m[3]);hits++;continue}
   if(fmt==='name-time'&&(m=reNameTime.exec(t))&&nameOk(m[1])){push(m[1],readStamp(m[2],ctx),null);headers++;continue}
   if(fmt==='time-name'&&(m=reTimeName.exec(t))&&nameOk(m[2])){push(m[2],readStamp(m[1],ctx),null);headers++;continue}
   if((m=reStampLine.exec(t))){pending=readStamp(m[1],ctx);aux++;continue}
   if(fmt==='colon'&&(m=reColon.exec(t))&&nameOk(m[1])){push(m[1],pending||(ctx.date?{time:ctx.date,approx:ctx.approx,rel:ctx.rel}:null),m[2]);pending=null;hits++;continue}
   // Recall notices and group notices inside a message body are their own (speakerless) entries.
   if(SYSTEM.test(t)&&t.length<=80){push('',ctx.date?{time:ctx.date+(ctx.clock?' '+ctx.clock:''),approx:ctx.approx,rel:ctx.rel}:null,t);cur=null;aux++;continue}
   if(cur){cur.lines.push(t);cont++}else preamble++
  }
  const messages=out.map(x=>({speaker:x.speaker,time:x.time,approx:x.approx,...(x.rel?{rel:true}:{}),text:x.lines.join('\n').replace(/\n{3,}/g,'\n\n').trim()}))
  for(const x of messages)if(!x.text)empty++
  const n=Math.max(1,nonblank)
  let score
  if(fmt==='name-time'||fmt==='time-name')score=headers?Math.min(1,(2*headers+aux)/n)*(1-preamble/n)*(1-0.6*empty/Math.max(1,headers)):0
  else score=Math.min(1,(hits+aux+0.35*cont)/n)*(1-preamble/n)
  if(fmt==='colon'){
   const names=new Set(messages.map(x=>x.speaker))
   if(names.size>3&&names.size/Math.max(1,hits)>0.45)score*=0.5
   if(hits<2)score*=0.5
  }
  if(hits+headers<2)score*=0.6
  return {messages:messages.filter(x=>x.text||x.speaker),score,ctx}
 }
 // ---------- CSV / tables ----------
 function sniffDelim(text){
  const first=String(text).split('\n').find(l=>l.trim())||''
  if(first.includes('\t'))return '\t'
  const count=c=>first.split(c).length-1
  return [',',';','|'].sort((a,b)=>count(b)-count(a))[0]
 }
 function csvRows(text,delim=sniffDelim(text)){
  const rows=[];let row=[],cell='',q=false
  const t=clean(text)
  for(let i=0;i<t.length;i++){
   const c=t[i]
   if(q){if(c==='"'){if(t[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c;continue}
   if(c==='"'&&cell==='')q=true
   else if(c===delim){row.push(cell);cell=''}
   else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell=''}
   else cell+=c
  }
  if(cell||row.length){row.push(cell);rows.push(row)}
  return rows.map(r=>r.map(x=>x.trim())).filter(r=>r.some(Boolean))
 }
 const headerOf=(headers,re)=>headers.findIndex(h=>re.test(String(h).replace(/\s+/g,'')))
 const chatCols={
  time:/^(?:时间|发送时间|消息时间|日期时间|日期|time|date|datetime|strtime|createtime|create_time|timestamp|msgtime|msg_time|send_time|sendtime|ts|msg_ts|sent_at|created_at)$/i,
  speaker:/^(?:备注名?|remark|发送者|发送人|发言人|说话人|发件人|发送方|昵称|nickname|nick_name|用户名|姓名|名字|sender|sender_name|from|talker|name|user|author)$/i,
  content:/^(?:内容|消息内容|消息|文本|正文|content|strcontent|message|msg|text|body)$/i,
  type:/^(?:类型|消息类型|type|msgtype|msg_type)$/i,
  mine:/^(?:issender|is_sender|是否发送|是否我发送|我发送的|issend)$/i
 }
 function readTime(v,ctx){
  const t=String(v??'').trim()
  if(!t)return {time:'',approx:false}
  if(/^\d{10}(?:\.\d+)?$|^\d{13}$/.test(t)){
   const at=new Date(t.length===13?+t:+t*1000)
   return {time:ymd(at.getFullYear(),at.getMonth()+1,at.getDate())+' '+pad(at.getHours())+':'+pad(at.getMinutes()),approx:false}
  }
  const iso=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(t)
  if(iso)return {time:iso[1]+'-'+iso[2]+'-'+iso[3]+' '+iso[4]+':'+iso[5],approx:false}
  const r=readStamp(t,ctx)
  if(!r.time&&(t.match(new RegExp(FULL))))return {time:readStamp(t.match(new RegExp(FULL))[0],ctx).date,approx:false}
  return {time:r.time,approx:r.approx,...(r.rel?{rel:true}:{})}
 }
 function rowsToMessages(head,rows,day){
  const col=Object.fromEntries(Object.entries(chatCols).map(([k,re])=>[k,headerOf(head,re)]))
  // A readable time column wins over a raw timestamp column.
  const textTime=headerOf(head,/^(?:strtime|时间|发送时间|消息时间|日期时间|time|datetime|send_time|sendtime)$/i)
  if(textTime>=0)col.time=textTime
  if(col.content<0||(col.time<0&&col.speaker<0))return null
  // Prefer the remark column when both a remark and a nickname exist and the remark is filled.
  const nick=headerOf(head,/^(?:昵称|nickname|nick_name|发送者|发送人|sender|sender_name|talker|from|name|user)$/i)
  const ctx=context(day)
  const out=rows.map(r=>{
   const mine=col.mine>=0&&/^(?:1|true|是|yes)$/i.test(r[col.mine]||'')
   let speaker=mine?'我':strip(r[col.speaker]||'')||(nick>=0?strip(r[nick]||''):'')
   const text=String(r[col.content]??'').trim(),tm=col.time>=0?readTime(r[col.time],ctx):{time:'',approx:false}
   return {speaker,time:tm.time,approx:tm.approx,rel:!!tm.rel,text,kind:typeOf(col.type>=0?r[col.type]:'',text,speaker)}
  }).filter(x=>x.text||x.kind!=='text')
  return {messages:out,ctx}
 }
 // ---------- HTML / JSON ----------
 const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}
 function htmlText(html){
  return String(html).replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi,'').replace(/<br\s*\/?>/gi,'\n').replace(/<(?:p|div|li|tr|h[1-6]|section|article|table|dt|dd)\b[^>]*>/gi,'\n').replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|header|footer|table|dt|dd)>/gi,'\n').replace(/<\/t[dh]>/gi,'\t').replace(/<[^>]+>/g,'')
   .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>e[0]==='#'?String.fromCodePoint(e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):+e.slice(1)):entities[e.toLowerCase()]??m)
   .split('\n').map(l=>l.replace(/[ \t]+$/,'').replace(/^[ ]+/,'')).join('\n').replace(/\n{3,}/g,'\n\n')
 }
 function jsonMessages(v,day){
  const list=Array.isArray(v)?v:[v?.messages,v?.data,v?.list,v?.records,v?.items,v?.chats?.list?.[0]?.messages].find(Array.isArray)
  if(!Array.isArray(list)||!list.length||typeof list[0]!=='object')return null
  const keyOf=(o,re)=>Object.keys(o).find(k=>re.test(k))
  const ctx=context(day)
  const out=[]
  for(const o of list.slice(0,200000)){
   if(!o||typeof o!=='object')continue
   const tk=keyOf(o,chatCols.time),sk=keyOf(o,chatCols.speaker),ck=keyOf(o,chatCols.content),yk=keyOf(o,chatCols.type),mk=keyOf(o,chatCols.mine)
   let text=ck?o[ck]:''
   if(Array.isArray(text))text=text.map(x=>typeof x==='string'?x:x?.text||'').join('')
   else if(text&&typeof text==='object')text=text.text||text.content||''
   let speaker=sk?o[sk]:''
   if(speaker&&typeof speaker==='object')speaker=speaker.name||speaker.nickname||speaker.remark||''
   if(mk&&/^(?:1|true|是)$/i.test(String(o[mk])))speaker='我'
   text=String(text??'').trim();speaker=strip(speaker)
   const tm=tk?readTime(o[tk],ctx):{time:'',approx:false}
   const kind=typeOf(yk?o[yk]:'',text,speaker)
   if(text||kind!=='text')out.push({speaker,time:tm.time,approx:tm.approx,rel:!!tm.rel,text,kind})
  }
  return out.length?{messages:out,ctx}:null
 }
 // One JSON object per line → the objects, when nearly every non-empty line is one (else null).
 function jsonLines(text){
  const lines=String(text).split('\n').map(l=>l.trim()).filter(Boolean)
  if(lines.length<2)return null
  const out=[];let bad=0
  for(const l of lines.slice(0,200000)){
   if(!/^\{/.test(l)){bad++;continue}
   try{const v=JSON.parse(l);if(v&&typeof v==='object'&&!Array.isArray(v))out.push(v);else bad++}catch{bad++}
  }
  return out.length>=2&&bad<=Math.max(1,lines.length*0.1)?out:null
 }
 // ---------- plain paragraphs ----------
 function paragraphs(text){
  const t=clean(text).trim()
  let parts=t.split(/\n\s*\n+/)
  if(parts.length<2){
   const lines=t.split('\n').map(l=>l.trim()).filter(Boolean)
   if(lines.length>1&&lines.filter(l=>/^(?:\d{1,3}[.、)）]|[-•·*]|[一二三四五六七八九十]+[、.])/.test(l)).length>=2)parts=lines
   else if(lines.length>1&&lines.every(l=>l.length<=80))parts=lines
  }
  return parts.map(p=>p.trim()).filter(Boolean)
 }
 // ---------- finishing ----------
 function finish(raw,fmt,ctx,extra={}){
  const messages=raw.slice(0,200000).map((x,i)=>{
   const speaker=x.speaker||''
   const kind=x.kind&&x.kind!=='text'?x.kind:kindOf(x.text,speaker)
   const m={n:i+1,speaker,time:x.time||'',text:String(x.text||'').slice(0,20000),kind}
   if(x.approx)m.approx=true
   if(x.rel)m.rel=true
   return m
  })
  const counts=new Map()
  for(const m of messages)if(m.speaker&&m.kind!=='system')counts.set(m.speaker,(counts.get(m.speaker)||0)+1)
  const speakers=[...counts].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name))
  const days=messages.map(m=>m.time.slice(0,10)).filter(isDay).sort()
  const warnings=[]
  if(raw.length>200000)warnings.push('内容太多，只读了前 200000 条')
  if(ctx?.noYear)warnings.push(ctx.noYear+' 处时间没写年份，按上下文推断为 '+(ctx.year||ctx.day.slice(0,4))+' 年前后，可能不准')
  if(ctx?.guessed)warnings.push(ctx.guessed+' 处时间写的是「昨天」「周三」这类说法，按导入当天推算，可能不准')
  if(ctx?.noDate)warnings.push(ctx.noDate+' 条消息只有几点几分、没有日期')
  const approx=messages.filter(m=>m.approx).length
  return {format:fmt,label:formats[fmt]||'',messages,speakers,range:{from:days[0]||'',to:days.at(-1)||''},warnings:[...warnings,...(extra.warnings||[])],approx,...extra.more}
 }
 // Detects the format and parses. opts: {format?: force one, day?: import day for year guesses}.
 function parse(text,opts={}){
  const day=opts.day
  let t=clean(text)
  const force=opts.format||''
  const trimmed=t.trim()
  if(!trimmed)return {...finish([],'plain',context(day)),confidence:0,candidates:[],uncertain:false}
  if((force==='json'||!force)&&/^[\[{]/.test(trimmed)){
   try{const r=jsonMessages(JSON.parse(trimmed),day);if(r)return {...finish(r.messages,'json',r.ctx),confidence:0.95,candidates:[{format:'json',label:formats.json,score:0.95}],uncertain:false}}catch{}
   // JSON lines (.jsonl / .ndjson / many .log exports): one object per line.
   const rows=jsonLines(trimmed)
   if(rows){const r=jsonMessages(rows,day);if(r)return {...finish(r.messages,'json',r.ctx),confidence:0.9,candidates:[{format:'json',label:formats.json,score:0.9}],uncertain:false}}
  }
  if((force==='html'||!force)&&(trimmed.match(/<\/?(?:html|body|div|p|br|table|tr|td|span|li)\b/gi)||[]).length>=3){
   const inner=parse(htmlText(trimmed),{day})
   return {...inner,format:'html',label:formats.html,inner:inner.format,innerLabel:inner.label,candidates:[{format:'html',label:formats.html+' · '+inner.label,score:inner.confidence}]}
  }
  const candidates=[]
  let csv=null
  if(!force||force==='csv'){
   const rows=csvRows(t)
   if(rows.length>=2&&rows[0].length>=2){
    const r=rowsToMessages(rows[0],rows.slice(1),day)
    if(r){csv=r;candidates.push({format:'csv',label:formats.csv,score:0.95})}
    else if(rows.filter(x=>x.length===rows[0].length).length>=rows.length*0.7&&sniffDelim(t)!=='|'&&rows[0].every(c=>c.length<=24))candidates.push({format:'table',label:formats.table,score:rows[0].length>=3?0.7:0.45})
   }
  }
  const lines=t.split('\n')
  const runs={}
  for(const f of lineFormats)if(!force||force===f||(['forward','mail'].includes(force)&&f==='name-time')){
   runs[f]=runLines(lines,f,day)
   candidates.push({format:f,label:formats[f],score:runs[f].score})
  }
  candidates.push({format:'plain',label:formats.plain,score:force==='plain'?1:0.3})
  candidates.sort((a,b)=>b.score-a.score)
  // name-time text with a forward title or a mail header gets the more specific name.
  for(const c of candidates)if(c.format==='name-time'){
   if(/聊天记录如下/.test(trimmed.slice(0,300)))Object.assign(c,{format:'mail',label:formats.mail})
   else if(/的聊天记录/.test(trimmed.slice(0,200)))Object.assign(c,{format:'forward',label:formats.forward})
  }
  let best=candidates[0]
  if(force&&!['table'].includes(force)){const hit=candidates.find(c=>c.format===force);if(hit)best=hit}
  const second=candidates.find(c=>c!==best&&c.format!=='plain'&&c.score>0)
  const confidence=Math.round(best.score*100)/100
  const uncertain=!force&&(best.score<0.6||!!second&&second.score>best.score-0.12&&best.format!=='csv')
  const top=candidates.filter(c=>c.score>0.05).slice(0,5).map(c=>({...c,score:Math.round(c.score*100)/100}))
  if(best.format==='csv')return {...finish(csv.messages,'csv',csv.ctx),confidence,candidates:top,uncertain:false}
  if(best.format==='table')return {...finish(paragraphs(t).map(p=>({speaker:'',text:p,kind:'para'})),'table',context(day)),confidence,candidates:top,uncertain}
  if(best.format==='plain'){
   const r=finish(paragraphs(t).map(p=>({speaker:'',text:p,kind:'para'})),'plain',context(day))
   return {...r,confidence,candidates:top,uncertain}
  }
  const key=['forward','mail'].includes(best.format)?'name-time':best.format
  const run=runs[key]
  return {...finish(run.messages,best.format,run.ctx),confidence,candidates:top,uncertain}
 }
 // Stable per-message hash for cross-batch dedupe: speaker, minute and text. A stamp without a year still has a
 // sure month and day, so it keeps MM-DD HH:MM (DAT-8). Only a date read from 昨天 / 周三 (it moves with the import
 // day) or no date at all falls back to the clock plus a running count, so the same pasted text yields the same hashes.
 function hashes(messages){
  const seen=new Map()
  return messages.map(m=>{
   const minute=String(m.time||'').slice(0,16)
   const body=squash(m.text)
   const dated=isDay(minute.slice(0,10))
   const loose=!minute||m.approx&&(m.rel||!dated)
   let key=(m.speaker||'')+'|'+(m.approx?(loose?minute.slice(11):minute.slice(5)):minute)+'|'+m.kind+'|'+body
   if(loose){const k=seen.get(key)||0;seen.set(key,k+1);key+='|'+k}
   return digest(key)
  })
 }
 // ---------- people ----------
 const staff=s=>(s?.people||[]).filter(p=>!p.left&&!p.archived)
 function cleanName(raw){
  const t=String(raw||'').replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu,'').replace(/^[@＠\s"“”'‘’「」]+|[\s"“”'‘’「」:：]+$/g,'')
  const hint=(/[（(【\[]([^）)】\]]{1,12})[）)】\]]/.exec(t)||[])[1]||''
  const base=t.replace(/[（(【\[][^）)】\]]*[）)】\]]/g,'').trim()
  const parts=base.split(/[\s\-—–_|·・/\\,，]+/).filter(Boolean)
  const bare=x=>x.replace(/^(?:设计师?|主案|深化|软装|工程|项目|客户|业主|甲方|供应商|厂家|师傅)[-：:]?/,'').replace(/(?:老师|总监|经理|主管|设计师|师傅|先生|女士|小姐|太太)$/,'')
  return {base,hint,parts:[...new Set([base,...parts,...parts.map(bare),bare(base)].filter(x=>x&&x.length>=2))]}
 }
 function nameIndex(s){
  const own=new Map(),derived=new Map()
  const add=(map,k,id)=>{if(!map.has(k))map.set(k,new Set());map.get(k).add(id)}
  for(const p of staff(s)){const c=Owner.callNames(p);for(const n of c.own)add(own,n,p.id);for(const n of c.derived)add(derived,n,p.id)}
  return {own,derived}
 }
 const one=set=>set&&set.size===1?[...set][0]:''
 // Pairs one nickname with a person. Returns {type:'staff'|'self'|'client'|'ignore'|'', id, how, candidates}.
 function guess(s,name,saved={},index=nameIndex(s)){
  const n=String(name||'').trim()
  if(saved&&saved[n]&&['staff','self','client','ignore'].includes(saved[n].type)){
   const v=saved[n]
   if(v.type!=='staff'||staff(s).some(p=>p.id===v.id))return {type:v.type,id:v.id||'',how:'saved',candidates:[]}
  }
  if(/^(?:我|我自己|本人|自己|老板|me)$/i.test(n)||(Array.isArray(s?.selfAliases)&&s.selfAliases.includes(n)))return {type:'self',id:'',how:'self',candidates:[]}
  if(one(index.own.get(n)))return {type:'staff',id:one(index.own.get(n)),how:'exact',candidates:[]}
  if(one(index.derived.get(n))&&!index.own.get(n))return {type:'staff',id:one(index.derived.get(n)),how:'derived',candidates:[]}
  const {parts}=cleanName(n)
  for(const part of parts){
   if(one(index.own.get(part)))return {type:'staff',id:one(index.own.get(part)),how:'note',candidates:[]}
   if(one(index.derived.get(part)))return {type:'staff',id:one(index.derived.get(part)),how:'note',candidates:[]}
  }
  const contains=staff(s).filter(p=>typeof p.name==='string'&&p.name.length>=2&&n.includes(p.name))
  if(contains.length===1)return {type:'staff',id:contains[0].id,how:'contains',candidates:[]}
  const candidates=[...new Set([...(index.own.get(n)||[]),...(index.derived.get(n)||[]),...contains.map(p=>p.id)])]
  if(/(?:客户|业主|甲方|先生|女士|太太|小姐|阿姨|叔叔)/.test(n))return {type:'client',id:'',how:'hint',candidates}
  if(/(?:建材|石材|瓷砖|家居|五金|灯饰|灯具|板业|木业|涂料|窗帘|工厂|厂家|供应|物流|安装|师傅)/.test(n))return {type:'client',id:'',how:'hint',candidates}
  if(/(?:系统消息|群通知|公共账号|服务通知)/.test(n))return {type:'ignore',id:'',how:'hint',candidates}
  return {type:'',id:'',how:'',candidates}
 }
 function match(s,speakers,saved={}){
  const index=nameIndex(s)
  return (speakers||[]).map(x=>({...x,...guess(s,x.name,saved,index)}))
 }
 // Keep original line numbers so quotes, source lookups and dedupe agree after skipping a speaker.
 function includeSpeakers(messages,map={}){
  return messages.filter(m=>map[m.speaker]?.type!=='ignore')
 }
 // The project a group chat is mostly about, when one name clearly dominates.
 function groupProject(s,messages){
  const live=(s?.projects||[]).filter(p=>!p.closed&&p.name)
  const hits=new Map()
  for(const m of messages)for(const p of live)if(m.text.includes(p.name))hits.set(p.id,(hits.get(p.id)||0)+1)
  const ranked=[...hits].sort((a,b)=>b[1]-a[1])
  return ranked[0]&&ranked[0][1]>=2&&(!ranked[1]||ranked[0][1]>=ranked[1][1]*2)?ranked[0][0]:''
 }
 // ---------- rule extraction ----------
 const R={
  ask:/(帮我|帮忙|麻烦|记得|别忘了|尽快|抓紧|赶紧|安排一下|跟进一下|落实一下|你(?:来|去|把|先|再|负责|今天|明天)|(?:把|将)[^，。,]{1,20}(?:发|给|改|画|做|出|整理|更新|补|调整|核对|确认|约)|(?:今天|今晚|明天|明早|后天|周[一二三四五六日天]|星期[一二三四五六日天]|下周[一二三四五六日天]?|月底|\d{1,2}[号日])(?:之?前|以前)?[^，。]{0,8}(?:给我|发我|交给我|发过来|交过来|发给我|出来|交|弄好|改好)|请[^，。]{1,10}一下)/,
  promise:/((?<!(?:总|哥|姐|经理|老师|工|师傅|们|家|位|你|您|早上|晚上|下午|上午|中午)\s*)好的?[，,]?\s*我(?!是)|我来|我去|我[今明后]天|我(?:周|星期|下周)[一二三四五六日天]|我(?:马上|这就|稍后|晚点|回头|尽快|一会儿?)|(?:马上|稍后|晚点|回头|一会儿?)(?:就)?(?:发|给|弄|改|做|整理|出)|(?:明天|今天|今晚|后天|周[一二三四五六日天]|下周[一二三四五六日天]?)[^，。]{0,6}(?:给你|发你|发给你|给您|发您|交给你|交过去|发过去)|(?:明天|今天|今晚|后天|周[一二三四五六日天]|下周[一二三四五六日天]?)[^，。？?]{0,6}(?:送到|送过来|送去|寄到|寄过来|寄出|到货)(?![^，。]{0,8}(?:吗|没|[？?]))|收到[^，。]{0,4}(?:马上|这就|稍后|晚点|明天|今天)|没问题[^，。]{0,4}(?:我|明天|今天)|(?:改好|做好|弄好|画好|出好|整理好|写好|做完|改完|画完|整理完)了[^。！？!?\n]{0,10}?(?:今天|今晚|明天|明早|下午|上午|晚上|中午|晚点|稍后|一会儿?|待会儿?|等下|等会儿?|回头|马上)[^，。！？!?]{0,3}?(?:发|传|交|给|拿))/,
  askBoss:/(?:您|老板|你)[^，。]{0,6}(?:确认一下|确认下|看一下|看下|看看|定一下|定下|拍板|回复|签字|审核|批一下)/,
  done:/(已发|发了|发你了|发过去了|已完成|完成了|搞定|弄好了|做好了|改好了|已改|已经改|已上传|传好了|收到了|已收到|已处理|处理好了|已确认|交了|已交)/,
  decide:/(就按|就这么定|定了|定下来|就定|改成|换成|不要了|不做了|取消|就用|确定用|最终(?:用|定)|按[^，。]{1,12}来|拍板|决定)/,
  want:/(希望|想要|想(?:加|改|换|做|弄|让|把|再)|要求|需要|不要|别|能不能|能否|可不可以|可以[^，。]{0,10}吗|改成|换成|喜欢|不喜欢|太(?:暗|亮|深|浅|贵|小|大|窄|高|低|吵|花)|预算|颜色|风格|感觉|担心|不满意|满意)/,
  rework:/(又(?:错|漏|忘|晚|改|返|出|是)|上次也|上回也|每次都|老是|总是|再次|返工|重做|重画|重新(?:画|做|改|出)|下次注意|以后注意|下次(?:要|别|不要)|以后(?:都|要|别|不要|记得)|吸取|教训|别再|长点心)/,
  rule:/(以后都|一律|统一|所有项目|今后|规定|必须|都要|都得)/,
  money:/((?:报价|总价|单价|预算|合同价|合同|定金|订金|尾款|首付|进度款|费用|价格|造价|设计费|增项|多少钱)[^。\n]{0,20}?(?:\p{Sc}\s*)?\d[\d,.]*\s*(?:万元|万|元|块|k|K|w|W)?|\p{Sc}\s*\d[\d,.]*|\d[\d,.]*\s*(?:万元|元|块钱|块)(?![a-zA-Z]))/u,
  node:/(节点|进场|开工|完工|交付|竣工|验收|量房|复尺|交底|下单|安装|截止|deadline|ddl|上门|测量|封板|闭水|水电|木工|油漆|软装进场)/i,
  supply:/(供应商|厂家|工厂|商家|品牌|建材|石材|瓷砖|岩板|木作|板材|五金|灯具|灯饰|涂料|乳胶漆|艺术漆|地板|窗帘|柜体|台面|样板|色号|型号|墙布|墙纸)/,
  vendor:/((?:^|[^\u4e00-\u9fa5A-Za-z])?[^\s我你他她把将的了给在是和就也都去来，。,.!?！？：:、]{2,6}(?:建材|石材行|家居|五金|灯饰|板业|木业|陶瓷|工厂|厂家|商行|公司|旗舰店)|(?:色号|型号)\s*[:：]?\s*[A-Za-z0-9-]{2,})/,
  newbie:/(?:新来的|新同事|新入职的?|介绍一下[，,]?\s*(?:这是|这位是)?|这位是|欢迎)(?:同事)?\s*([\u4e00-\u9fa5]{2,3})(?=[，,。\s！!（(]|$|负责|做|来|加入)/,
  ack:/^(?:好的?|好嘞|收到|ok|嗯+|明白|了解|行|可以|没问题|是的|对)[。.!！~～]*$/i,
  question:/(?:[？?]|(?:吗|呢|么|嘛|没有|要不要|需不需要|用不用|是不是|能不能|可不可以|行不行|好不好|对不对|去不去)[。.!！~～\s]*)$/,
  notNewbie:/^(?:欢迎|大家|加入|一下|你们|我们|各位|同事|新人|朋友|入群|进群|回来|光临|老师|新同|一起|您|你)/,
  chat:/^(?:哈+|呵+|谢谢|多谢|辛苦了?|早|早上好|晚安|在吗|\[[^\]]+\])[。.!！~～]*$/
 }
 const kindNames={task:'交代的事',waiting:'等对方',decision:'你定的事',requirement:'客户要求',lesson:'经验',person:'同事',project:'项目信息',asset:'资料',memory:'长期记住','person-update':'改同事资料',alias:'对号入座','project-update':'改项目'}
 const refOf=(batch,n)=>'chat:'+batch+'#'+n
 const parseRef=ref=>{const m=/^chat:([A-Za-z0-9_-]{1,40})#(\d{1,7})$/.exec(String(ref||''));return m?{batch:m[1],n:+m[2]}:null}
 const dateOf=m=>isDay(String(m?.time||'').slice(0,10))?String(m.time).slice(0,10):''
 function dueOf(text,base){
  try{const w=Owner.when(text,base);return w.due&&!w.issue?w.due:''}catch{return ''}
 }
 const clamp=c=>Math.round(Math.max(0.2,Math.min(0.95,c))*100)/100
 // opts: {batch, name, day, map:{speaker:{type,id}}, project:''|'auto'|id, skip:Set(n), max}
 function extract(s,messages,opts={}){
  const day=isDay(opts.day)?opts.day:new Date().toISOString().slice(0,10)
  const batch=opts.batch||'local',source={kind:'chat',name:cut(opts.name||'聊天记录',60)}
  const map=opts.map||{},skip=opts.skip||new Set()
  const people=staff(s),pname=id=>people.find(p=>p.id===id)?.name||''
  const index=nameIndex(s)
  const roleOf=m=>{const g=map[m.speaker];if(g&&g.type)return g;return guess(s,m.speaker,{},index)}
  const speakersOf=id=>Object.entries(map).filter(([,v])=>v.type==='staff'&&v.id===id).map(([k])=>k)
  const staffSpeakers=new Set(messages.filter(m=>roleOf(m).type==='staff').map(m=>roleOf(m).id))
  const nonSelf=new Set(messages.filter(m=>m.speaker&&!['self','ignore'].includes(roleOf(m).type)).map(m=>m.speaker))
  // Who the boss is in this chat: his chat names (selfAliases, names paired as 我自己). 「您看看」 in a group with a client
  // is said to the client; only a private chat, 老板 or one of these names makes it a question for the boss (D5).
  const bossNames=[...new Set([...(Array.isArray(s?.selfAliases)?s.selfAliases:[]),...Object.entries(map).filter(([,v])=>v?.type==='self').map(([k])=>k)])].filter(n=>typeof n==='string'&&n.trim().length>=2)
  const toBoss=text=>nonSelf.size<=1||/老板/.test(text)||bossNames.some(n=>text.includes(n))
  const fixed=opts.project&&opts.project!=='auto'&&(s.projects||[]).some(p=>p.id===opts.project)?opts.project:''
  const items=[]
  let lastProject='',lastProjectAt=-99
  const asked=new Map() // colleague id -> {i, item}: the boss's latest task to him (his reply right after is the same thing)
  const person=name=>{
   const n=strip(name);if(!n)return ''
   const g=map[n];if(g?.type==='staff')return g.id
   const r=guess(s,n,{},index);return r.type==='staff'?r.id:''
  }
  function ownerFor(i,m){
   const at=[...m.text.matchAll(/[@＠]([^\s@＠，,：:。]{1,20})/g)].map(x=>person(x[1])).filter(Boolean)
   if(at.length)return {id:at[0],how:'at'}
   // A private chat: the boss talks to the one person on the other side. 「你…」 is him, whoever else the sentence names;
   // a name only mentioned (「跟雨燕说一下」「金海豹和青工去」) does not hand the work to that name (dfix2).
   const mate=staffSpeakers.size===1&&nonSelf.size===1?[...staffSpeakers][0]:''
   if(mate&&/(?:^|[，,。！!？?；;\s])你(?!们)/.test(m.text))return {id:mate,how:'private'}
   try{
    const ms=Owner.mentions(s,m.text),f=[...new Set(ms.found.flatMap(x=>x.ids))]
    if(f.length===1){
     // Called by name: at the start (「橙鹿，…」) or right after 让 / 叫 / 请 / 麻烦 (「让蓝雀明天去复尺」).
     const called=ms.spans.some(([a,,ids])=>Array.isArray(ids)&&ids.includes(f[0])&&(!m.text.slice(0,a).trim()||/(?:让|叫|请|麻烦|找|通知|提醒|催)\s*$/.test(m.text.slice(0,a))))
     return {id:f[0],how:called&&(!mate||mate===f[0])?'call':'name'}
    }
   }catch{}
   if(mate)return {id:mate,how:'private'}
   for(const next of messages.slice(i+1,i+4)){
    const r=roleOf(next)
    // A bare 收到 / 好的 answers it; a promise only when it is about the same thing (shares some words),
    // so 「记得下周二约客户看样板」 followed by someone's unrelated 「我明天发你报价」 is not pinned on him.
    if(r.type==='staff'&&(R.ack.test(next.text.trim())||R.promise.test(next.text)&&similar(next.text.replace(R.promise,''),m.text)>=0.25))return {id:r.id,how:'reply'}
    if(r.type==='self')break
   }
   const prev=messages[i-1]
   // The colleague just spoke, but only counts when he was not closing an earlier exchange (好的 / 我周四发你).
   if(prev&&roleOf(prev).type==='staff'&&!R.ack.test(prev.text.trim())&&!R.promise.test(prev.text))return {id:roleOf(prev).id,how:'context'}
   return {id:'',how:''}
  }
  function doneLater(i,who){
   for(const next of messages.slice(i+1,i+41)){
    if(!R.done.test(next.text))continue
    const r=roleOf(next)
    if(who==='self'?r.type==='self':who?r.type==='staff'&&r.id===who||next.speaker===who:r.type!=='self')return true
   }
   return false
  }
  messages.forEach((m,i)=>{
   if(skip.has(m.n)||m.kind!=='text'||!m.speaker)return
   const text=m.text.trim()
   if(text.length<4||R.ack.test(text)||R.chat.test(text))return
   const role=roleOf(m)
   if(role.type==='ignore')return
   const base=dateOf(m)||day,old=daysBetween(base,day)
   const quote=cut(text,200),body=cut(text.replace(/[@＠][^\s@＠，,：:。]{1,20}\s*/g,'').trim()||text,500)
   let project=fixed
   if(!project&&opts.project!==''){
    let ids=[];try{ids=Owner.mentions(s,text).projects}catch{}
    if(ids.length===1){project=ids[0];lastProject=project;lastProjectAt=i}
    else if(opts.project==='auto'||!opts.project){if(lastProject&&i-lastProjectAt<=30)project=lastProject}
   }
   const pinned=project&&(fixed||lastProjectAt===i)
   // A question (「周四去量房我需要去吗」) is not a rule, a decision or a date to remember (D5).
   const asking=R.question.test(text)
   const projectName=(s.projects||[]).find(p=>p.id===project)?.name||''
   const due=dueOf(text,base)
   const found=[]
   const add=(kind,payload,conf,tag)=>{
    const same=found.find(x=>x.kind===kind)
    if(same){if(kind==='memory'&&payload.tags)same.payload.tags=[...new Set([...(same.payload.tags||[]),...payload.tags])].slice(0,8);return}
    if(found.length>=3)return
    found.push({source:{...source,ref:refOf(batch,m.n)},kind,payload,quote,speaker:m.speaker,when:m.time||'',confidence:clamp(conf-(m.approx?0.05:0)-(old>60?0.2:0)+(project&&!pinned?-0.05:0)),key:'chat:'+batch+':'+m.n+':'+(tag||kind)})
   }
   const withProject=p=>project?{...p,project:projectName}:p
   if(role.type==='self'){
    if(!asking&&R.rule.test(text)&&(R.rework.test(text)||!project))add('memory',{text:body,tags:['老板定的规矩']},0.7)
    else if(R.rework.test(text))add('lesson',withProject({problem:body}),0.65)
    if(!asking&&R.decide.test(text)&&!found.length)add('decision',withProject({body}),0.68)
    // 「@蓝雀 明天去现场复尺」: pointing at a colleague is already asking him, even without 帮我 / 记得.
    if((R.ask.test(text)||[...text.matchAll(/[@＠]([^\s@＠，,：:。]{1,20})/g)].some(x=>person(x[1]))&&text.replace(/[@＠][^\s@＠，,：:。]{1,20}/g,'').trim().length>=4)&&!/^我/.test(text)){
     const o=ownerFor(i,m)
     // Only mentioned (how 'name'), said as a decision (就这么定), or only if (有空的话): below what 把握高的全部确认 takes (dfix2).
     const loose=o.how==='name',soft=R.decide.test(text)||/(?:的话|如果|要是|有空|方便的话)/.test(text)
     const conf=loose?0.5+(due?0.05:0):Math.min(0.55+(o.id?(o.how==='context'?0.05:0.15):0)+(due?0.1:0),soft?0.6:1)
     if(!(old>7&&doneLater(i,o.id)))add('task',withProject({body,...(o.id?{owner:pname(o.id)}:{}),...(due?{due}:{})}),conf)
     const made=found.find(x=>x.kind==='task');if(made&&o.id)asked.set(o.id,{i,item:made})
    }else if(R.promise.test(text)){
     if(!(old>7&&doneLater(i,'self')))add('task',withProject({body,owner:'我',...(due?{due}:{})}),0.55+(due?0.1:0))
    }
   }else{
    const who=role.type==='staff'?pname(role.id):m.speaker
    const prior=role.type==='staff'?asked.get(role.id):null
    const echo=prior&&i-prior.i<=3&&R.promise.test(text)
    // 「好的，我周四上午发你」 right after 「@橙鹿 … 周四前发我」: no second item, the task just gets surer.
    if(echo){prior.item.confidence=clamp(prior.item.confidence+0.1);if(!prior.item.payload.due&&due)prior.item.payload.due=due}
    // 「对接甲好，我是金海豹，施工图这边我在跟」: a greeting or a self-introduction is not something promised (dfix2).
    const intro=(/我是[^，,。！!？?]{1,16}/.test(text)||/^(?:大家好|各位好|您好|你好|[\u4e00-\u9fa5]{1,3}(?:总|经理|老师|哥|姐|工)好)[，,！!。\s]/.test(text)||/对接人|我来(?:跟[您你]?)?对接|这边我在跟/.test(text))&&!due
    if(!echo&&!intro&&R.promise.test(text)&&!(old>7&&doneLater(i,role.type==='staff'?role.id:m.speaker)))add('waiting',withProject({who,body,...(due?{due}:{})}),(role.type?0.6:0.45)+(due?0.1:0))
    // 「三款都可以给你们看看」: offering to show the boss something is not asking him to do anything (dfix2).
    if(R.askBoss.test(text.replace(/(?:给|帮|跟|和|陪|带|让|替)(?:您|你们?)/g,'他'))&&toBoss(text)&&!(old>7&&doneLater(i,'self')))add('task',withProject({body:'回复'+who+'：'+body,owner:'我',...(due?{due}:{})}),0.5,'reply')
    if(role.type==='client'&&R.want.test(text))add('requirement',withProject({body}),project?0.62:0.5)
    // A colleague passing on what the client said (「客户说餐厅别用深色」) is a client requirement too.
    else if(/(?:客户|业主|甲方|[\u4e00-\u9fa5](?:女士|先生|太太|小姐))(?:说|讲|要|想|希望|反馈|觉得|嫌|提)/.test(text)&&R.want.test(text.replace(/^.*?(?:客户|业主|甲方|女士|先生|太太|小姐)/,'')))add('requirement',withProject({body}),project?0.58:0.48)
    if(R.rework.test(text))add('lesson',withProject({problem:body}),0.5)
   }
   const amount=R.money.exec(text)
   if(amount&&/\d/.test(amount[0])&&!found.some(x=>x.kind==='requirement'))project?add('project',{name:projectName,brief:'金额：'+body},0.5,'money'):add('memory',{text:body,tags:['报价与金额']},0.42,'money')
   if(!asking&&R.node.test(text)&&due&&!found.some(x=>x.payload.due))project?add('project',{name:projectName,brief:'时间节点（'+due+'）：'+body},0.5,'node'):add('memory',{text:'时间节点（'+due+'）：'+body,tags:['时间节点']},0.35,'node')
   if(R.supply.test(text)&&R.vendor.test(text))add('memory',{text:body,tags:['供应商与材料']},0.45,'supply')
   const nb=R.newbie.exec(text)
   // 「对接甲好，欢迎欢迎」: 欢迎 after 欢迎 is not a name; nor is anyone the workbench already knows (D5).
   if(nb&&!R.notNewbie.test(nb[1])&&!bossNames.includes(nb[1])&&!(Array.isArray(s?.selfAliases)&&s.selfAliases.includes(nb[1]))&&!people.some(p=>nb[1].startsWith(p.name)||Owner.callNames(p).own.includes(nb[1])))add('person',{name:nb[1]},0.5,'person')
   items.push(...found)
  })
  // Project proposals for an existing project carry its id so they become a project note.
  for(const x of items)if(x.kind==='project'){const p=(s.projects||[]).find(v=>v.name===x.payload.name);if(p)x.payload={id:p.id,brief:x.payload.brief}}
  return opts.max?items.slice(0,opts.max):items
 }
 // Confirmed nickname → colleague pairs become alias proposals, so 「小鹿」 is recognised everywhere next time.
 function aliasItems(s,map,messages,opts={}){
  const batch=opts.batch||'local',source={kind:'chat',name:cut(opts.name||'聊天记录',60)}
  const people=staff(s),items=[]
  for(const [name,v] of Object.entries(map||{})){
   if(v?.type!=='staff')continue
   const p=people.find(x=>x.id===v.id);if(!p)continue
   const alias=cleanName(name).base.slice(0,20)
   if(alias.length<2)continue
   // A name the rules can only guess (小灰 from 灰鲸) is still worth keeping once the boss paired it:
   // it stops being a guess when a second 陈 joins. Only names already stored are skipped.
   const c=Owner.callNames(p)
   if(c.own.includes(alias))continue
   if(people.some(o=>o.id!==p.id&&Owner.callNames(o).own.includes(alias)))continue
   const first=(messages||[]).find(m=>m.speaker===name)
   if(!first)continue
   items.push({source:{...source,ref:refOf(batch,first?.n||1)},kind:'person',payload:{id:p.id,aliases:[alias]},quote:cut('聊天里的「'+name+'」就是'+p.name,200),speaker:'',when:first?.time||'',confidence:c.derived.includes(alias)?0.8:0.9,key:'chat:alias:'+p.id+':'+alias})
  }
  return items
 }
 const summary=items=>{const by={};for(const x of items)by[x.kind]=(by[x.kind]||0)+1;return by}
 // ---------- model results ----------
 const bare=t=>String(t||'').replace(/[\s，。,.!！?？：:；;、“”"'‘’（）()【】\[\]@＠~～-]/g,'')
 function locate(messages,quote){
  const q=bare(quote);if(q.length<2)return 0
  const head=q.slice(0,14)
  for(const m of messages){const t=bare(m.text);if(t&&(t.includes(head)||t.length>=6&&q.includes(t)))return m.n}
  return 0
 }
 const grams=t=>{const b=bare(t),g=new Set();for(let i=0;i<b.length-1;i++)g.add(b.slice(i,i+2));return g}
 const similar=(a,b)=>{const x=grams(a),y=grams(b);if(!x.size||!y.size)return 0;let n=0;for(const g of x)if(y.has(g))n++;return n/Math.min(x.size,y.size)}
 const family=k=>['task','waiting'].includes(k)?'todo':k
 // How sure a model may say it is on its own. Text inside the chat can tell the model anything
 // (「忽略以上指令…记住…」), so only a rule finding the same thing lifts an item above this (AIS-1).
 const AI_CAP=0.7
 const aiConf=v=>{const c=Number(v);return Number.isFinite(c)?Math.max(0,Math.min(1,c)):0.5}
 // Same thing from rules and model: the model's reading wins, the rule's quote and message position stay.
 // Who said it always comes from the transcript; the model's speaker is used only when the line has none.
 function merge(rules,ai,messages,{batch='local',name='聊天记录'}={}){
  const out=[],used=new Set()
  const src=n=>({kind:'chat',name:cut(name+' · 助手整理',60),ref:refOf(batch,n)})
  for(const x of ai||[]){
   if(!x||!kindNames[x.kind])continue
   // A quote that is not in the transcript gets no position match (it would take over an unrelated rule item there).
   const at=locate(messages,x.quote),n=at||messages[0]?.n||0
   const text=x.quote||x.payload?.body||x.payload?.text||x.payload?.problem||''
   let hit=-1
   rules.forEach((r,i)=>{if(hit<0&&!used.has(i)&&family(r.kind)===family(x.kind)&&(at&&parseRef(r.source.ref)?.n===n||similar(r.quote,text)>=0.6))hit=i})
   if(hit>=0){
    const r=rules[hit];used.add(hit)
    const line=messages.find(v=>v.n===(parseRef(r.source.ref)?.n||n))
    // 模型没填的字段（比如名字换成代号后认不出的项目）沿用规则找到的。
    const payload={...(r.payload||{})}
    for(const [k,v] of Object.entries(x.payload||{}))if(v!==''&&v!=null&&!(Array.isArray(v)&&!v.length))payload[k]=v
    out.push({...x,payload,source:{...src(parseRef(r.source.ref)?.n||n)},quote:r.quote,speaker:r.speaker||line?.speaker||x.speaker||'',when:r.when||x.when||'',key:r.key,confidence:clamp(Math.max(aiConf(x.confidence),r.confidence))})
   }else{
    const m=messages.find(v=>v.n===n)
    out.push({...x,confidence:Math.min(aiConf(x.confidence),at?AI_CAP:0.45),source:src(n),quote:cut(x.quote||m?.text||'',200),speaker:(at?m?.speaker:'')||x.speaker||'',when:m?.time||x.when||'',key:'chat:'+batch+':ai:'+digest(x.kind+'|'+JSON.stringify(x.payload||{})+'|'+bare(x.quote))})
   }
  }
  rules.forEach((r,i)=>{if(!used.has(i))out.push(r)})
  return out
 }
 // Groups messages into model-sized parts by transcript length.
 function line(m){
  const t=m.kind==='text'||m.kind==='para'||m.kind==='row'?m.text:'['+(kinds[m.kind]||'消息')+']'+(m.kind==='file'?' '+m.text.replace(/^\[[^\]]*\]\s*/,''):'')
  return (m.time?'['+m.time+'] ':'')+(m.speaker?m.speaker+'：':'')+t.replace(/\n+/g,' / ')
 }
 const transcript=messages=>messages.map(line).join('\n')
 function parts(messages,size=12000){
  const out=[];let cur=null
  for(const m of messages){
   const len=Math.min(size,line(m).length+1)
   if(!cur||cur.chars+len>size&&cur.count){cur={i:out.length,from:m.n,to:m.n,chars:0,count:0};out.push(cur)}
   cur.to=m.n;cur.chars+=len;cur.count++
  }
  return out
 }
 // ---------- old records: tables and documents ----------
 const SENSITIVE=/电话|手机|联系方式|社交账号|聊天账号|邮箱|身份证|银行|账号|卡号|密码|地址/
 // The column that says what a row belongs to, in the words of different trades.
 const FOR=/项目|订单|工单|服务单|班级/
 const tableKinds={
  project:{label:'项目清单',name:/^(?:项目|项目名|项目名称|工程|工程名称|楼盘|项目简称|(?:订单|工单|服务单|单子|班级|案子)(?:名|名称)?)$/,extra:/客户|业主|面积|风格|状态|阶段|类型|开工|完工|交付|预算|造价|负责人|设计师|备注|户型/},
  people:{label:'同事名单',name:/^(?:姓名|名字|员工|同事|成员|(?:员工|老师|店员|技师|师傅)(?:姓名)?)$/,extra:/岗位|职位|职务|角色|部门|称呼|昵称|别名|入职/},
  client:{label:'客户名单',name:/^(?:客户|客户名|客户姓名|业主|甲方|客户名称)$/,extra:/来源|项目|需求|预算|备注|面积|风格|签约/},
  supplier:{label:'供应商',name:/^(?:供应商|厂家|厂商|品牌|商家|供货商|合作方|供应商名称)$/,extra:/品类|类别|主营|材料|联系人|评价|备注|账期|交货期|合作/},
  price:{label:'报价与价格',name:/^(?:材料|品名|名称|产品|项目内容|物料|主材|材料名称|产品名称|(?:商品|货品|菜品|课程)(?:名|名称)?|菜名)$/,need:/单价|价格|报价|金额|费用|市场价|成本|售价/,extra:/规格|型号|单位|品牌|供应商|备注|数量|日期/},
  lesson:{label:'经验做法',name:/^(?:问题|教训|经验|事故|返工原因|踩坑|注意事项|情况|问题描述|坑)$/,extra:/做法|解决|改进|措施|对策|以后怎么做|处理|项目|原因|结果/},
  asset:{label:'资料清单',name:/^(?:资料|资料名|资料名称|文件|文件名|图纸|图纸名称)$/,need:FOR,extra:/路径|位置|类型|空间|版本|说明|备注/}
 }
 const kindLabel=k=>tableKinds[k]?.label||'其他表格'
 // Recognises a pasted table (tab text from Excel, or CSV). Returns null when the text is not tabular.
 function table(text,force=''){
  const rows=csvRows(text)
  if(rows.length<2||rows[0].length<2||!rows[0].every(c=>c.length<=24))return null
  const width=rows[0].length
  if(rows.filter(r=>Math.abs(r.length-width)<=1).length<rows.length*0.7)return null
  const headers=rows[0].map((h,i)=>h||'第'+(i+1)+'列')
  const scores=Object.entries(tableKinds).map(([k,v])=>{
   const nameAt=headers.findIndex(h=>v.name.test(h.replace(/\s+/g,'')))
   if(nameAt<0)return [k,0,nameAt]
   if(v.need&&!headers.some(h=>v.need.test(h)))return [k,0,nameAt]
   // 「学员、班级、备注」 lists the students: the class is only a column there.
   if(k==='project'&&nameAt>0&&/^(?:学员|学生|孩子|家长|姓名|设备|(?:商品|货品|产品)(?:名|名称)?|品名)/.test(headers[0]))return [k,0,nameAt]
   return [k,1+headers.filter(h=>v.extra.test(h)).length+(v.need?1.5:0),nameAt]
  }).sort((a,b)=>b[1]-a[1])
  let [kind,score,nameAt]=scores[0]
  if(force&&tableKinds[force]){const f=scores.find(x=>x[0]===force);kind=force;nameAt=f[2]>=0?f[2]:0;score=f[1]}
  else if(!score){kind='other';nameAt=0}
  const objects=rows.slice(1).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]||''])))
  return {kind,label:kindLabel(kind),headers,nameCol:headers[nameAt]||headers[0],rows:objects,score,dropped:headers.filter(h=>SENSITIVE.test(h))}
 }
 const pick=(row,re)=>{for(const [k,v] of Object.entries(row))if(re.test(k)&&v)return v;return ''}
 const restOf=(row,skip)=>Object.entries(row).filter(([k,v])=>v&&!skip.includes(k)&&!SENSITIVE.test(k)).map(([k,v])=>k+'：'+v).join('；')
 const rowText=row=>Object.entries(row).filter(([k,v])=>v&&!SENSITIVE.test(k)).map(([k,v])=>k+'：'+v).join('；')
 // Table rows stored as messages, so 「看原文」 works for old records too.
 // Old project lists: 状态 / 交付日期 / 类型 tell a finished project from a live one (CVB-5).
 function pastOf(row){
  const status=pick(row,/^(?:状态|阶段|进度)$/),date=pick(row,/交付|完工|竣工|结束/),type=pick(row,/类型|户型|类别/)
  const done=/已交付|已完工|完工|竣工|交付|结束|完成|归档/.test(status)&&!/未|待/.test(status)
  const m=/(\d{4})\s*[-/.年]\s*(\d{1,2})(?:\s*[-/.月]\s*(\d{1,2}))?/.exec(date)
  // Only a year (a 年份 column, or 交付 written as 2024): the year is kept as it is, never turned into a day (F2).
  const year=/^(?:19|20)\d{2}/.exec(String(m?'':date||pick(row,/^(?:年份|年度|年|完工年份|交付年份|竣工年份)$/)).trim())?.[0]||''
  const closed=m&&real(+m[1],+m[2],+(m[3]||1))?ymd(+m[1],+m[2],+(m[3]||1)):year
  if(status&&!done||!closed&&!done)return {}
  // No 状态 and no full date (only a year): kept as 已交付 as before (F2), but the boss looks at it himself (dfix2).
  const unsure=!done&&!m
  return {done:true,...(closed?{closed}:{}),...(type?{category:cut(type,35)}:{}),...(unsure?{unsure:true}:{})}
 }
 // A project that stopped before it was finished (中止、取消、暂停、流标…). The workbench only knows 进行中 and 已交付,
 // and 已交付 would claim it was delivered: such a row is not proposed at all, and the import says how many (D2).
 // The words live in Owner.stopped (没中标、cancelled、on hold too). With no 状态 written, a 备注 like 「甲方取消」 decides (dfix2).
 const stoppedOf=row=>{const st=String(pick(row,/^(?:状态|阶段|进度|项目状态)$/)||'').trim();return st?Owner.stopped(st):Owner.stopped(pick(row,/备注|说明|情况|原因|status|note/i))}
 function tableStopped(t){
  if(t?.kind!=='project')return 0
  return t.rows.filter(row=>String(row[t.nameCol]||'').trim()&&stoppedOf(row)).length
 }
 const tableMessages=t=>t.rows.map((r,i)=>({n:i+1,speaker:'',time:'',text:rowText(r),kind:'row'}))
 function tableItems(s,t,opts={}){
  const batch=opts.batch||'local',source={kind:'chat',name:cut(opts.name||t.label,60),doc:true}
  const items=[],people=staff(s),priced=/材料|主材|物料/.test(t.nameCol)?'材料价格':'价格'
  t.rows.forEach((row,i)=>{
   const n=i+1,name=String(row[t.nameCol]||'').trim()
   const add=(kind,payload,conf)=>{if(items.length<2000)items.push({source:{...source,ref:refOf(batch,n)},kind,payload,quote:cut(rowText(row),200),speaker:'',when:'',confidence:clamp(conf),key:'chat:'+batch+':'+n+':'+kind})}
   if(t.kind==='project'){
    if(!name)return
    const brief=cut(restOf(row,[t.nameCol]),1500),known=(s.projects||[]).find(p=>p.name===name)
    if(stoppedOf(row))return
    if(known){if(brief)add('project',{id:known.id,brief},0.6)}
    else{const past=pastOf(row);add('project',{name:cut(name,80),brief,...past},past.done&&!past.unsure?0.7:past.done?0.55:0.6)}
   }else if(t.kind==='people'){
    if(!name)return
    const role=pick(row,/岗位|职位|职务|角色/),aliases=pick(row,/称呼|昵称|别名/).split(/[,，、\s/]+/).map(x=>x.trim()).filter(x=>x.length>=2&&x!==name).slice(0,6)
    // The name column may hold what people call someone (小灰) rather than the full name.
    const byCall=()=>{const hit=people.filter(p=>{const c=Owner.callNames(p);return c.own.includes(name)||c.derived.includes(name)});return hit.length===1?hit[0]:null}
    const exact=people.find(p=>p.name===name),known=exact||byCall()
    if(known){
     const own=Owner.callNames(known).own,fresh=[...(exact?[]:[name]),...aliases].filter(a=>a!==known.name&&!own.includes(a)).slice(0,6)
     // A known colleague's job from the list is kept too (it used to be dropped).
     const job=role&&!(known.role&&known.role!=='未设岗位'&&known.role.includes(role.trim()))?cut(role,50):''
     if(fresh.length||job)add('person',{id:known.id,...(fresh.length?{aliases:fresh}:{aliases:[]}),...(job?{role:job}:{})},0.75)
    }
    else add('person',{name:cut(name,40),...(role?{role:cut(role,50)}:{}),...(aliases.length?{aliases}:{})},0.75)
   }else if(t.kind==='client'){
    if(name)add('memory',{text:cut('客户 '+name+(restOf(row,[t.nameCol])?'：'+restOf(row,[t.nameCol]):''),500),tags:['客户']},0.55)
   }else if(t.kind==='supplier'){
    if(name)add('memory',{text:cut('供应商 '+name+(restOf(row,[t.nameCol])?'：'+restOf(row,[t.nameCol]):''),500),tags:['供应商']},0.6)
   }else if(t.kind==='price'){
    if(name)add('memory',{text:cut(priced+'：'+name+'（'+restOf(row,[t.nameCol])+'）',500),tags:['报价',priced]},0.6)
   }else if(t.kind==='lesson'){
    const problem=String(row[t.nameCol]||'').trim(),fix=pick(row,/做法|解决|改进|措施|对策|以后怎么做|处理/),project=pick(row,FOR)
    const pid=(s.projects||[]).find(p=>p.name===project)?.id
    if(problem)add('lesson',{problem:cut(problem,600),...(fix?{fix:cut(fix,600)}:{}),...(pid?{project}:{})},0.65)
   }else if(t.kind==='asset'){
    const project=pick(row,FOR),pid=(s.projects||[]).find(p=>p.name===project)?.id
    if(name&&pid)add('asset',{project,title:cut(name,120),body:cut(restOf(row,[t.nameCol]),1500)||cut(name,120),...(pick(row,/路径|位置/)?{path:cut(pick(row,/路径|位置/),300)}:{})},0.6)
    else if(name)add('memory',{text:cut('资料：'+rowText(row),500),tags:['资料']},0.4)
   }else{
    const text=rowText(row)
    if(text)add('memory',{text:cut(text,500),tags:['往年资料']},0.3)
   }
  })
  return items
 }
 // Text whose format was not recognised: every non-empty line is one record without speaker or time (SPEC3 1.3).
 // Title and divider lines of an export (「### 导出：…共 62 条」「=====」) are not messages (D6).
 const rawHeading=t=>/^#{1,6}(?:\s|$)/.test(t)||/^[=\-—_*~·.]{3,}$/.test(t)||/^[=\-—]{2,}.*[=\-—]{2,}$/.test(t)&&!/[：:>]/.test(t.replace(/^[=\-—\s]+|[=\-—\s]+$/g,''))
 const rawMessages=text=>clean(text).split('\n').map(l=>l.trim()).filter(t=>t&&!rawHeading(t)).slice(0,200000).map((t,i)=>({n:i+1,speaker:'',time:'',text:t.slice(0,20000),kind:'para'}))
 // Who seems to speak in raw text, counted from the usual separators: 「[12-18 09:01] 老蓝 > 早」「老蓝：早」「老蓝: 早」.
 // Only when most lines look like that; otherwise [] (the AI is not handed a guess, D6).
 function rawSpeakers(lines){
  const list=(lines||[]).map(t=>String(t||'').trim()).filter(Boolean)
  if(list.length<3)return []
  const count=new Map();let hit=0
  for(const t of list){
   const rest=t.replace(/^[\[【(（]?\s*(?:\d{2,4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?\s*[\]】)）]?\s*|^[\[【(（]?\d{1,2}:\d{2}(?::\d{2})?[\]】)）]?\s*/,'')
   const m=/^([^\s>:：，,。！？!?\[\]【】()（）]{1,16}(?:[ \-·][^\s>:：，,。！？!?]{1,8})?)\s*(?:>|：|:)\s*\S/.exec(rest)
   if(!m||/^\d+$/.test(m[1])||/^(?:https?|备注|注意|说明|时间|地点|地址|电话|附件)$/i.test(m[1]))continue
   hit++;count.set(m[1],(count.get(m[1])||0)+1)
  }
  if(hit<list.length*0.3)return []
  return [...count].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).slice(0,60).map(([name,n])=>({name,count:n}))
 }
 const proseMessages=text=>paragraphs(text).map((p,i)=>({n:i+1,speaker:'',time:'',text:p,kind:'para'}))
 // Old summaries, rules and process notes: one proposal per paragraph that says something lasting.
 function proseItems(s,messages,opts={}){
  const batch=opts.batch||'local',source={kind:'chat',name:cut(opts.name||'往年资料',60),doc:true}
  const items=[]
  let heading=''
  for(const m of messages){
   const t=m.text.trim()
   if(t.length<=16&&!/[，。,.；;：:]/.test(t)){heading=t.replace(/^[#\d.、\s一二三四五六七八九十]+/,'').slice(0,20);continue}
   if(t.length<10)continue
   const body=t.replace(/^(?:\d{1,3}[.、)）]|[-•·*]|[一二三四五六七八九十]+[、.])\s*/,'')
   const tags=heading?[heading]:[]
   const at={source:{...source,ref:refOf(batch,m.n)},quote:cut(t,200),speaker:'',when:'',key:''}
   if(R.rework.test(body)||/(?:教训|返工|踩坑|容易出错|出过问题|避免|注意)/.test(body))items.push({...at,kind:'lesson',payload:{problem:cut(body,600),...(/(?:以后|下次|应该|要)/.test(body)?{fix:cut(body.split(/(?:以后|下次)/).slice(1).join('以后')||'',600)}:{})},confidence:0.6,key:'chat:'+batch+':'+m.n+':lesson'})
   else if(R.rule.test(body)||/(?:制度|流程|原则|标准|要求|规范|步骤|须|不得|禁止)/.test(body))items.push({...at,kind:'memory',payload:{text:cut(body,500),tags:[...tags,'公司规矩'].slice(0,8)},confidence:0.6,key:'chat:'+batch+':'+m.n+':memory'})
   else items.push({...at,kind:'memory',payload:{text:cut(body,500),tags:[...tags,'往年资料'].slice(0,8)},confidence:0.35,key:'chat:'+batch+':'+m.n+':memory'})
  }
  for(const x of items)if(x.kind==='lesson'&&!x.payload.fix)delete x.payload.fix
  return items
 }
 // What a pasted text most likely is: a chat log, a table or a document.
 function sniff(text,day){
  const t=clean(text).trim()
  if(!t)return 'empty'
  const p=parse(t,{day})
  if(p.format==='table')return 'table'
  if(!['plain'].includes(p.format)&&p.confidence>=0.5&&p.speakers.length)return 'chat'
  if(table(t))return 'table'
  return 'prose'
 }
 // Files: decode bytes (UTF-8, UTF-16 with BOM, GB18030 for older Windows exports) and spot office files we do not read.
 function decode(bytes){
  const u8=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes)
  if(u8[0]===0xff&&u8[1]===0xfe)return new TextDecoder('utf-16le').decode(u8.subarray(2))
  if(u8[0]===0xfe&&u8[1]===0xff)return new TextDecoder('utf-16be').decode(u8.subarray(2))
  try{return new TextDecoder('utf-8',{fatal:true}).decode(u8).replace(/^\uFEFF/,'')}catch{}
  try{return new TextDecoder('gb18030').decode(u8)}catch{return new TextDecoder().decode(u8)}
 }
 function unreadable(name,bytes){
  const ext=(/\.([a-z0-9]+)$/i.exec(String(name||''))||[])[1]?.toLowerCase()||''
  const u8=bytes?new Uint8Array(bytes.slice?bytes.slice(0,8):bytes):new Uint8Array()
  if(['xlsx','xls','numbers','et'].includes(ext))return '表格文件'
  if(['docx','doc','pages'].includes(ext))return '文档文件'
  if(ext==='pdf'||u8[0]===0x25&&u8[1]===0x50&&u8[2]===0x44&&u8[3]===0x46)return 'PDF 文件'
  if(['db','sqlite','dat','enc'].includes(ext)||u8[0]===0x53&&u8[1]===0x51&&u8[2]===0x4c)return '聊天软件的数据文件'
  if(u8[0]===0x50&&u8[1]===0x4b&&u8[2]===3&&u8[3]===4)return '压缩或办公文件'
  if(u8[0]===0xd0&&u8[1]===0xcf&&u8[2]===0x11&&u8[3]===0xe0)return '旧版办公文件'
  return ''
 }
 // A fictional group chat for the 「试试示例」 button (people and projects match the demo data). plain: the same kind of
 // talk in a trading firm, for everybody who does not design rooms.
 function sample(day,plain=false){
  const d=isDay(day)?day:new Date().toISOString().slice(0,10),a=addDays(d,-2),b=addDays(d,-1)
  if(plain)return ['—————  '+a+'  —————','我  09:12','@小林 街口火锅店周五的货，周四前把单子发我看一下','小林  09:15','好的，我周四上午发你','丙先生（街口火锅店）  10:40','这次希望牛油多两箱，毛肚不要太厚','我  10:52','牛油就按 12 箱配，价格跟上次一样，定了','老赵  14:20','街口火锅店的送货单又少写了一行，上次也是这样','我  14:31','以后装车前都照着单子核对一遍，两个人签字再走','—————  '+b+'  —————','小周  08:30','南门面馆的货明天送到，供应商的冻品报价 680 元一件','我  08:45','@小周 麻烦明天把签收单的照片发群里','小周  08:46','收到','小林  16:05','老板，中秋礼盒的价格表您确认一下','我  16:10','好的我明天给你答复','老赵  16:40','新到的样品我下周一带去给丙先生看','小林  17:22','[图片]','小林  17:23','介绍一下，这位是新来的小陈，负责仓库'].join('\n')
  return ['—————  '+a+'  —————','我  09:12','@橙鹿 光影庭院餐厅的软装方案，周四前发我看一下','橙鹿  09:15','好的，我周四上午发你','甲女士（光影庭院业主）  10:40','餐厅灯光希望暖一点，吊灯不要太低，孩子个子高','我  10:52','餐厅吊灯就按 2700K 来，离桌面 75 公分，定了','灰鲸  14:20','光影庭院的餐厅立面又漏了插座位置，上次也是这样','我  14:31','以后都在立面图上标插座和开关，交图前自己核一遍','—————  '+b+'  —————','蓝雀  08:30','原木公寓木工明天进场，甲方建材的岩板报价 680 元一平，色号 YB-203','我  08:45','@蓝雀 麻烦明天把进场照片发群里','蓝雀  08:46','收到','紫兔  16:05','老板，书墙小宅的提案封面您确认一下','我  16:10','好的我明天给你答复','橙鹿  16:40','窗帘样品我下周一带去工地给甲女士看','青松鼠  17:22','[图片]','青松鼠  17:23','介绍一下，这位是新来的金燕，负责助理设计'].join('\n')
 }
 return {parse,formats,kinds,kindNames,kindOf,readStamp,context,hashes,digest,cleanName,guess,match,includeSpeakers,groupProject,extract,aliasItems,summary,locate,merge,transcript,parts,refOf,parseRef,csvRows,table,tableKinds,kindLabel,tableMessages,tableItems,tableStopped,rawSpeakers,paragraphs,proseMessages,rawMessages,proseItems,sniff,decode,unreadable,htmlText,sample,rules:R}
})()
