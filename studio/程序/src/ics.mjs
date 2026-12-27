// Calendar files (iCalendar, RFC 5545): reading what 飞书, 钉钉, Outlook, Google and Apple export, and writing our own.
// Pure and without dependencies. An event of the workbench has one day, clock times and a simple repeat
// ('', daily, weekly, biweekly, monthly, yearly); everything a calendar can say beyond that is either split into
// several simple series or written out as single events inside the asked range.
// The simple form is never trusted from the look of a rule: it is expanded again and compared with the real
// occurrences in the range, and only an exact match is kept.
const DAY=864e5,DM=1440
const pad=(n,w=2)=>String(n).padStart(w,'0')
// Days are counted since 1970-01-01 and clock times in minutes, so no local clock or DST can shift them.
const dayNo=(y,m,d)=>{const t=new Date(0);t.setUTCFullYear(y,m-1,d);return Math.round(t.getTime()/DAY)}
const ymd=n=>{const d=new Date(n*DAY);return [d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate()]}
const dayText=n=>{const [y,m,d]=ymd(n);return pad(y,4)+'-'+pad(m)+'-'+pad(d)}
const dayOf=s=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(s||'');if(!m)return null;const n=dayNo(+m[1],+m[2],+m[3]);return dayText(n)===s?n:null}
const clock=min=>pad(Math.floor(min/60))+':'+pad(min%60)
const mod=(a,b)=>((a%b)+b)%b
const wd=n=>mod(n+3,7)      // Monday = 0
const monthLen=(y,m)=>new Date(Date.UTC(2000+y%400,m,0)).getUTCDate()
const WD={MO:0,TU:1,WE:2,TH:3,FR:4,SA:5,SU:6},WDN=Object.keys(WD)
// ---------- time zones ----------
// Windows names used by Outlook and Exchange, for files that leave out the VTIMEZONE block.
const WINDOWS={'china standard time':'Asia/Shanghai','taipei standard time':'Asia/Taipei','tokyo standard time':'Asia/Tokyo','korea standard time':'Asia/Seoul','singapore standard time':'Asia/Singapore','se asia standard time':'Asia/Bangkok','w. australia standard time':'Australia/Perth','aus eastern standard time':'Australia/Sydney','new zealand standard time':'Pacific/Auckland','india standard time':'Asia/Kolkata','arabian standard time':'Asia/Dubai','arab standard time':'Asia/Riyadh','russian standard time':'Europe/Moscow','turkey standard time':'Europe/Istanbul','gmt standard time':'Europe/London','greenwich standard time':'Atlantic/Reykjavik','w. europe standard time':'Europe/Berlin','romance standard time':'Europe/Paris','central europe standard time':'Europe/Budapest','central european standard time':'Europe/Warsaw','e. europe standard time':'Europe/Chisinau','gtb standard time':'Europe/Bucharest','fle standard time':'Europe/Kiev','israel standard time':'Asia/Jerusalem','egypt standard time':'Africa/Cairo','south africa standard time':'Africa/Johannesburg','eastern standard time':'America/New_York','central standard time':'America/Chicago','mountain standard time':'America/Denver','us mountain standard time':'America/Phoenix','pacific standard time':'America/Los_Angeles','alaskan standard time':'America/Anchorage','hawaiian standard time':'Pacific/Honolulu','atlantic standard time':'America/Halifax','e. south america standard time':'America/Sao_Paulo','argentina standard time':'America/Buenos_Aires','utc':'UTC','coordinated universal time':'UTC'}
const formats=new Map()
function formatOf(zone){
 let f=formats.get(zone)
 if(f===undefined){
  try{f=new Intl.DateTimeFormat('en-US',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'})}catch{f=null}
  if(formats.size>300)formats.clear()
  formats.set(zone,f)
 }
 return f
}
export const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'
const isZone=z=>typeof z==='string'&&/^[A-Za-z][A-Za-z0-9_.+\/-]{0,79}$/.test(z)&&!!formatOf(z)
// A zone turns wall-clock minutes into absolute minutes and back.
function ianaZone(name){
 const f=formatOf(name)
 const offset=u=>{const p={};for(const x of f.formatToParts(u*6e4))p[x.type]=+x.value;return dayNo(p.year,p.month,p.day)*DM+p.hour*60+p.minute-u}
 return {
  key:name,
  toUtc(w){
   // The offsets a day before and a day after show whether a clock change is near.
   const before=offset(w-DM),after=offset(w+DM)
   if(before===after)return w-before
   const a=w-before,b=w-after
   if(offset(a)===before)return a        // also the first of two equal clock times in autumn
   if(offset(b)===after)return b
   return a                              // a clock time skipped in spring: RFC 5545 says use the offset before the gap
  },
  fromUtc:u=>u+offset(u)
 }
}
const fixedZone=min=>({key:'fixed'+min,toUtc:w=>w-min,fromUtc:u=>u+min})
const offsetMin=s=>{const m=/^([+-])(\d\d):?(\d\d)/.exec(String(s||'').trim());return m?(m[1]==='-'?-1:1)*(+m[2]*60+ +m[3]):null}
// A VTIMEZONE block: the last change at or before a wall-clock time decides the offset.
function blockZone(name,parts){
 const rules=parts.map(p=>({from:offsetMin(p.from),to:offsetMin(p.to),start:p.start&&readTime(p.start),rule:p.rrule?parseRule(p.rrule):null,until:null})).filter(r=>r.to!==null&&r.start&&r.start.day!==undefined)
 if(!rules.length)return null
 for(const r of rules){
  if(r.from===null)r.from=r.to
  if(r.rule?.until){const u=readTime({value:r.rule.until});if(u)r.until=u.utc!==undefined?u.utc+r.from:u.day*DM+(u.min??DM-1)}
 }
 const years=new Map()
 function changes(y){
  let list=years.get(y)
  if(!list){
   list=[]
   for(const r of rules){
    if(!r.rule||r.rule.bad){list.push([r.start.day*DM+(r.start.min||0),r]);continue}
    for(const d of expand(r.rule,r.start.day,dayNo(y,1,1),dayNo(y,12,31),{budget:{left:400}})){const at=d*DM+(r.start.min||0);if(r.until===null||at<=r.until)list.push([at,r])}
   }
   list.sort((a,b)=>a[0]-b[0])
   if(years.size>500)years.clear()
   years.set(y,list)
  }
  return list
 }
 function offset(w){
  const [y]=ymd(Math.floor(w/DM))
  for(const yy of [y,y-1]){const l=changes(yy);for(let i=l.length-1;i>=0;i--)if(l[i][0]<=w)return l[i][1].to}
  let last=null
  for(const r of rules){const at=r.start.day*DM+(r.start.min||0);if(at<=w&&(!last||at>last[0]))last=[at,r]}
  return last?last[1].to:rules[0].from
 }
 const all=[...new Set(rules.map(r=>r.to))]
 const toUtc=w=>w-offset(w)
 return {key:'block:'+name,toUtc,fromUtc(u){for(const o of all)if(toUtc(u+o)===u)return u+o;return u+offset(u)}}
}
// '/mozilla.org/20050126_1/Asia/Shanghai' and the like carry the real name at the end.
function zoneNamed(raw,blocks){
 const id=String(raw||'').trim()
 if(!id)return null
 if(isZone(id)&&(id.includes('/')||/^(UTC|GMT|[A-Z]{3}\d[A-Z]{3})$/.test(id)))return ianaZone(id)
 const win=WINDOWS[id.toLowerCase()]
 if(win&&isZone(win))return ianaZone(win)
 const tail=/([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_]+)?)$/.exec(id.slice(-60))?.[1]
 if(tail)for(const t of [tail,tail.split('/').slice(-2).join('/')])if(isZone(t))return ianaZone(t)
 if(blocks.has(id)){const b=blockZone(id,blocks.get(id));if(b)return b}
 const m=/(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d\d))?/i.exec(id)
 if(m)return fixedZone((m[1]==='-'?-1:1)*(+m[2]*60+ +(m[3]||0)))
 return null
}
// ---------- reading lines ----------
// Bytes → text. Folding may cut a Chinese character in half, so continuation lines are joined before decoding.
export function decodeCalendar(input){
 if(typeof input==='string')return input.replace(/^\ufeff/,'')
 const b=Buffer.from(input.buffer??input,input.byteOffset??0,input.byteLength??input.length)
 if(b[0]===0xff&&b[1]===0xfe)return new TextDecoder('utf-16le').decode(b).replace(/^\ufeff/,'')
 if(b[0]===0xfe&&b[1]===0xff)return new TextDecoder('utf-16be').decode(b).replace(/^\ufeff/,'')
 const joined=Buffer.from(b.toString('latin1').replace(/\r?\n[ \t]/g,''),'latin1')
 for(const [data,enc] of [[joined,'utf-8'],[b,'utf-8'],[joined,'gb18030']])try{return new TextDecoder(enc,{fatal:true}).decode(data).replace(/^\ufeff/,'')}catch{}
 return joined.toString('utf8')
}
const unfold=t=>t.replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'').split('\n')
const TIMES=new Set(['DTSTART','DTEND','RECURRENCE-ID','EXDATE','RDATE'])
const WANTED=new Set([...TIMES,'BEGIN','END','DURATION','SUMMARY','LOCATION','DESCRIPTION','UID','RRULE','STATUS','SEQUENCE','TZID','TZOFFSETFROM','TZOFFSETTO','METHOD','X-WR-CALNAME','X-WR-TIMEZONE','X-GOOGLE-CONFERENCE'])
function readLine(line){
 let i=0
 while(i<line.length&&line[i]!==';'&&line[i]!==':')i++
 if(i===line.length)return null
 const name=line.slice(0,i).trim().toUpperCase()
 if(!WANTED.has(name))return null
 let colon=-1
 // Date values never contain a colon, but some programs write 'TZID=(UTC+08:00) Beijing' without quotes.
 if(TIMES.has(name))colon=line.lastIndexOf(':')
 else for(let j=i,q=false;j<line.length;j++){if(line[j]==='"')q=!q;else if(line[j]===':'&&!q){colon=j;break}}
 if(colon<i)colon=line.indexOf(':',i)
 if(colon<0)return null
 const params={}
 if(colon>i)for(const p of line.slice(i+1,Math.min(colon,i+2000)).match(/[A-Za-z0-9-]+=(?:"[^"]*"|[^;]*)/g)||[]){const e=p.indexOf('=');params[p.slice(0,e).toUpperCase()]=p.slice(e+1).replace(/^"|"$/g,'')}
 return {name,params,value:line.slice(colon+1)}
}
const unescapeText=v=>v.replace(/\\([\\;,nN])/g,(_,c)=>c==='n'||c==='N'?'\n':c)
const CTRL=/[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g
const ENT={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ','#39':"'"}
function plain(v,max){
 let t=unescapeText(String(v||'').slice(0,20000))
 if(/<\/?(?:p|br|div|a|span|html|body|b|strong|ul|ol|li|table|font)\b/i.test(t))t=t.replace(/<(?:br|\/p|\/div|\/li|\/tr)\b[^<>]*>/gi,'\n').replace(/<[^<>]*>/g,'').replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g,(_,k)=>ENT[k])
 return t.replace(CTRL,'').split('\n').map(x=>x.replace(/[ \t\u00a0]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,max).trim()
}
// One date or date-time → {day} | {day,min,zone?} | {utc} in minutes, or null when it is not a real date.
function readTime({params={},value}){
 const m=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/i.exec(String(value||'').trim().split('/')[0])
 if(!m)return null
 const [y,mo,d]=[+m[1],+m[2],+m[3]],day=dayNo(y,mo,d)
 if(mo<1||mo>12||d<1||d>monthLen(y,mo)||y<1)return null
 if(m[4]===undefined)return {day}
 const h=+m[4],mi=+m[5]
 if(h>24||mi>59)return null
 const at=day*DM+h*60+mi
 if(m[7])return {utc:at}
 return {day:Math.floor(at/DM),min:mod(at,DM),tzid:params.TZID||''}
}
function minutesOf(v){
 const m=/^([+-])?P(?:(\d{1,5})W)?(?:(\d{1,5})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,6})M)?(?:(\d{1,8})S)?)?$/i.exec(String(v||'').trim())
 if(!m||m[1]==='-')return null
 return (+(m[2]||0))*7*DM+(+(m[3]||0))*DM+(+(m[4]||0))*60+ +(m[5]||0)+Math.floor(+(m[6]||0)/60)
}
// ---------- repeat rules ----------
function parseRule(text){
 const o={}
 for(const p of String(text||'').slice(0,2000).split(';')){const i=p.indexOf('=');if(i>0)o[p.slice(0,i).trim().toUpperCase()]=p.slice(i+1).trim().toUpperCase()}
 const nums=(k,lo,hi)=>(o[k]||'').split(',').filter(Boolean).slice(0,400).map(Number).filter(n=>Number.isInteger(n)&&n>=lo&&n<=hi&&n!==0)
 const r={freq:o.FREQ,interval:Math.min(1000,Math.max(1,parseInt(o.INTERVAL,10)||1)),count:/^\d+$/.test(o.COUNT||'')?+o.COUNT:0,until:o.UNTIL||'',
  byday:(o.BYDAY||'').split(',').slice(0,400).map(x=>/^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(x.trim())).filter(Boolean).map(m=>({n:+(m[1]||0),wd:WD[m[2]]})),
  bymonthday:nums('BYMONTHDAY',-31,31),bymonth:nums('BYMONTH',1,12),bysetpos:nums('BYSETPOS',-366,366),wkst:WD[o.WKST]??0}
 const many=k=>(o[k]||'').includes(',')
 r.bad=!['DAILY','WEEKLY','MONTHLY','YEARLY'].includes(r.freq)||!!o.BYWEEKNO||!!o.BYYEARDAY||many('BYHOUR')||many('BYMINUTE')||(o.BYDAY||'')!==''&&!r.byday.length
 return r
}
const setpos=(r,days)=>{if(!r.bysetpos.length)return days;const out=new Set();for(const p of r.bysetpos){const d=days[p>0?p-1:days.length+p];if(d!==undefined)out.add(d)}return [...out].sort((a,b)=>a-b)}
const nth=(list,n)=>{const d=list[n>0?n-1:list.length+n];return d===undefined?[]:[d]}
function monthDays(r,y,m,fallback){
 const first=dayNo(y,m,1),len=monthLen(y,m)
 const byDom=()=>r.bymonthday.map(d=>d>0?d:len+1+d).filter(d=>d>=1&&d<=len).map(d=>first+d-1)
 if(!r.byday.length)return r.bymonthday.length?byDom():fallback<=len?[first+fallback-1]:[]
 const out=[]
 for(const b of r.byday){
  const list=[];for(let d=first+mod(b.wd-wd(first),7);d<first+len;d+=7)list.push(d)
  out.push(...(b.n?nth(list,b.n):list))
 }
 if(!r.bymonthday.length)return out
 const dom=new Set(byDom())
 return out.filter(d=>dom.has(d))
}
// The days of the i-th period counted from the one the first day is in, ascending.
function periodDays(r,start,i){
 const [y,m,d]=ymd(start)
 let out=[]
 if(r.freq==='DAILY'){
  const x=start+i*r.interval,[,xm,xd]=ymd(x)
  if((!r.bymonth.length||r.bymonth.includes(xm))&&(!r.byday.length||r.byday.some(b=>b.wd===wd(x)))&&(!r.bymonthday.length||r.bymonthday.some(n=>n>0?n===xd:monthLen(ymd(x)[0],xm)+1+n===xd)))out=[x]
 }else if(r.freq==='WEEKLY'){
  const week=start-mod(wd(start)-r.wkst,7)+7*r.interval*i
  out=(r.byday.length?r.byday.map(b=>b.wd):[wd(start)]).map(w=>week+mod(w-r.wkst,7))
  if(r.bymonth.length)out=out.filter(x=>r.bymonth.includes(ymd(x)[1]))
 }else if(r.freq==='MONTHLY'){
  const k=y*12+m-1+r.interval*i,ky=Math.floor(k/12),km=k%12+1
  if(!r.bymonth.length||r.bymonth.includes(km))out=monthDays(r,ky,km,d)
 }else{
  const yy=y+r.interval*i
  if(r.byday.length&&!r.bymonth.length&&!r.bymonthday.length){
   const first=dayNo(yy,1,1),last=dayNo(yy,12,31)
   for(const b of r.byday){const list=[];for(let x=first+mod(b.wd-wd(first),7);x<=last;x+=7)list.push(x);out.push(...(b.n?nth(list,b.n):list))}
  }else for(const mm of r.bymonth.length?r.bymonth:r.bymonthday.length?[1,2,3,4,5,6,7,8,9,10,11,12]:[m])out.push(...monthDays(r,yy,mm,d))
 }
 return setpos(r,[...new Set(out)].sort((a,b)=>a-b))
}
const periodStart=(r,start,i)=>{
 const [y,m]=ymd(start)
 if(r.freq==='DAILY')return start+i*r.interval
 if(r.freq==='WEEKLY')return start-mod(wd(start)-r.wkst,7)+7*r.interval*i
 if(r.freq==='MONTHLY'){const k=y*12+m-1+r.interval*i;return dayNo(Math.floor(k/12),k%12+1,1)}
 return dayNo(y+r.interval*i,1,1)
}
const span={DAILY:1,WEEKLY:7,MONTHLY:28,YEARLY:365}
// Occurrences of a rule between two days (inclusive), with COUNT and UNTIL honoured. `past(day)` says the day is
// after UNTIL. The budget is shared by a whole file, so a hostile file cannot keep the program busy.
function expand(r,start,from,to,{past=()=>false,budget={left:20000}}={}){
 const out=[]
 let n=0
 // Without COUNT nothing before the range matters, so old series do not have to be walked from their first day.
 let i=r.count?0:Math.max(0,Math.floor((from-start)/((span[r.freq]+(r.freq==='MONTHLY'?3:r.freq==='YEARLY'?1:0))*r.interval))-1)
 for(;;i++){
  if(budget.left--<=0||periodStart(r,start,i)>to)break
  for(const d of periodDays(r,start,i)){
   if(d<start)continue
   if(past(d)||r.count&&++n>r.count)return out
   if(d>to)return out
   if(d>=from)out.push(d)
  }
 }
 return out
}
// The workbench's own repeats, as Company.occurrences reads them (the 31st and 29 February fall on the last day of
// a shorter month). Only used to check a translation.
function simpleDays(on,repeat,until,skips,from,to){
 const out=[],end=until===null?to:Math.min(until,to),[y,m,d]=ymd(on)
 const push=x=>{if(x>=from&&x<=end&&x>=on&&!skips.has(x))out.push(x)}
 const step={daily:1,weekly:7,biweekly:14}[repeat]
 if(step)for(let x=on+Math.max(0,Math.ceil((from-on)/step))*step;x<=end;x+=step)push(x)
 else if(repeat==='monthly')for(let k=y*12+m-1;;k++){const yy=Math.floor(k/12),mm=k%12+1,x=dayNo(yy,mm,Math.min(d,monthLen(yy,mm)));if(x>end)break;push(x)}
 else for(let yy=y;;yy++){const x=dayNo(yy,m,Math.min(d,monthLen(yy,m)));if(x>end)break;push(x)}
 return out
}
// ---------- one calendar event ----------
const MAX_SINGLES=400,MAX_OUT=5000,MAX_SKIPS=300
export function parseICS(input,{from,to,zone}={}){
 const text=decodeCalendar(input)
 if(!/BEGIN:VCALENDAR/i.test(text.slice(0,20000)))throw Error('这不是日历文件，里面没有日历内容')
 const target=ianaZone(isZone(zone)?zone:localZone())
 const today=Math.floor(target.fromUtc(Math.floor(Date.now()/6e4))/DM)
 const lo=dayOf(from),hi=dayOf(to)
 // Repeating events need a range; without one, a month back and a year ahead.
 const F=lo??today-31,T=hi??Math.max(F,today+366)
 const inRange=(a,b)=>(lo===null||b>=lo)&&(hi===null||a<=hi)
 // ----- collect components -----
 const events=[],blocks=new Map(),stack=[]
 let cur=null,tz=null,part=null,method='',wrZone=''
 for(const raw of unfold(text)){
  const l=raw&&readLine(raw)
  if(!l)continue
  const top=stack.at(-1)
  if(l.name==='BEGIN'){
   const kind=l.value.trim().toUpperCase()
   stack.push(kind)
   if(stack.length>20)throw Error('日历文件的结构不对，读不了')
   if(kind==='VEVENT')cur={exdate:[],rdate:[]}
   else if(kind==='VTIMEZONE')tz={id:'',parts:[]}
   else if((kind==='STANDARD'||kind==='DAYLIGHT')&&tz)part={}
   continue
  }
  if(l.name==='END'){
   const kind=l.value.trim().toUpperCase()
   if(kind==='VEVENT'&&cur){events.push(cur);cur=null}
   else if(kind==='VTIMEZONE'&&tz){if(tz.id&&blocks.size<500)blocks.set(tz.id,tz.parts);tz=null}
   else if((kind==='STANDARD'||kind==='DAYLIGHT')&&part){tz?.parts.push(part);part=null}
   const at=stack.lastIndexOf(kind)
   if(at>=0)stack.length=at
   continue
  }
  if(top==='VCALENDAR'){if(l.name==='METHOD')method=l.value.trim().toUpperCase();else if(l.name==='X-WR-TIMEZONE')wrZone=l.value.trim()}
  else if(top==='VTIMEZONE'){if(l.name==='TZID'&&tz)tz.id=l.value.trim()}
  else if(part&&(top==='STANDARD'||top==='DAYLIGHT')){
   if(l.name==='DTSTART')part.start=l
   else if(l.name==='TZOFFSETFROM')part.from=l.value
   else if(l.name==='TZOFFSETTO')part.to=l.value
   else if(l.name==='RRULE')part.rrule=l.value
  }else if(top==='VEVENT'&&cur){
   if(l.name==='EXDATE'||l.name==='RDATE'){const list=cur[l.name.toLowerCase()];if(list.length<2000)for(const v of l.value.split(',').slice(0,2000))list.push({params:l.params,value:v})}
   else cur[l.name]??=l
  }
 }
 const zones=new Map()
 const named=id=>{if(!zones.has(id))zones.set(id,zoneNamed(id,blocks));return zones.get(id)}
 const floating=named(wrZone)&&wrZone?named(wrZone):target
 const zoneOf=t=>t.tzid?named(t.tzid)||floating:floating
 // ----- group by UID -----
 const groups=new Map()
 for(const e of events){
  const start=e.DTSTART&&readTime(e.DTSTART)
  if(!start&&!e['RECURRENCE-ID'])continue
  e.start=start
  e.seq=parseInt(e.SEQUENCE?.value,10)||0
  e.uid=plain(e.UID?.value,200).replace(/\s+/g,'')||'x'+hash((e.SUMMARY?.value||'')+'|'+(e.DTSTART?.value||''))
  if(!groups.has(e.uid))groups.set(e.uid,{master:null,changed:new Map()})
  const g=groups.get(e.uid)
  if(e['RECURRENCE-ID']){
   const k=e['RECURRENCE-ID'].value.trim()
   if(!g.changed.has(k)||g.changed.get(k).seq<=e.seq)g.changed.set(k,e)
  }else if(!g.master||g.master.seq<=e.seq)g.master=e
 }
 const cancelled=e=>method==='CANCEL'||/^CANCELLED$/i.test(e.STATUS?.value?.trim()||'')
 const budget={left:400000}
 const out=[]
 const push=v=>{if(out.length<MAX_OUT)out.push(v)}
 // The event's own clock: {day,min|null,zone,len} with len in minutes (timed) or days (all-day).
 function timing(e){
  let s=e.start,z=null,min=null,day
  if(!s)return null
  if(s.utc!==undefined){z=UTC;day=Math.floor(s.utc/DM);min=mod(s.utc,DM)}
  else{day=s.day;if(s.min!==undefined){min=s.min;z=zoneOf(s)}}
  const end=e.DTEND&&readTime(e.DTEND),dur=e.DURATION?minutesOf(e.DURATION.value):null
  if(min===null){
   let days=1
   if(end&&end.day!==undefined)days=end.day-day
   else if(dur!==null)days=Math.round(dur/DM)
   return {day,min:null,zone:null,len:Math.min(3660,Math.max(1,days))}
  }
  const utc=z.toUtc(day*DM+min)
  let len=0
  if(end)len=(end.utc!==undefined?end.utc:end.min===undefined?z.toUtc(end.day*DM):zoneOf(end).toUtc(end.day*DM+end.min))-utc
  else if(dur!==null)len=dur
  return {day,min,zone:z,len:Math.min(3660*DM,Math.max(0,len))}
 }
 const same=z=>z===target||z.key===target.key
 // One occurrence on a day of the event's own clock → what the workbench shows on the target clock.
 function shape(t,day){
  if(t.min===null)return {on:day,last:day+t.len-1,start:'',end:'',head:''}
  let a=day*DM+t.min,b=a+t.len
  if(!same(t.zone)){const u=t.zone.toUtc(a);a=target.fromUtc(u);b=target.fromUtc(u+t.len)}
  const on=Math.floor(a/DM),sm=mod(a,DM),last=Math.floor(b/DM),em=mod(b,DM)
  // Exchange writes whole days as midnight to midnight.
  if(!sm&&!em&&last>on)return {on,last:last-1,start:'',end:'',head:''}
  if(b===a)return {on,last:on,start:clock(sm),end:'',head:''}
  if(last===on)return {on,last:on,start:clock(sm),end:clock(em),head:''}
  // Past midnight but shorter than a day: an end before the start means the next day, as in company.mjs.
  if(b-a<DM)return {on,last:on,start:clock(sm),end:clock(em),head:''}
  const [,m1,d1]=ymd(on),[,m2,d2]=ymd(last)
  return {on,last:em?last:last-1,start:'',end:'',head:m1+'月'+d1+'日 '+clock(sm)+' 到 '+m2+'月'+d2+'日 '+clock(em)}
 }
 const base=e=>{
  const link=e['X-GOOGLE-CONFERENCE']?.value?.trim()||'',note=plain(e.DESCRIPTION?.value,1900)
  return {title:plain(e.SUMMARY?.value,400).replace(/\s*\n\s*/g,' ').slice(0,120).trim()||'（没有标题的日程）',place:plain(e.LOCATION?.value,400).replace(/\s*\n\s*/g,' ').slice(0,120).trim(),note:/^https:\/\/\S{1,300}$/.test(link)&&!note.includes(link)?(note?note+'\n':'')+'会议链接：'+link:note}
 }
 const join=(head,note)=>(head?head+(note?'\n'+note:''):note).slice(0,2000)
 const single=(uid,b,s)=>({uid,title:b.title,on:dayText(s.on),start:s.start,end:s.end,place:b.place,note:join(s.head,b.note),repeat:s.last>s.on?'daily':'',until:s.last>s.on?dayText(s.last):'',skips:[]})
 // Which day of the event's own clock an EXDATE or RECURRENCE-ID names, or null when it names none.
 function namedDay(t,v){
  const x=readTime(v)
  if(!x)return null
  if(t.min===null)return x.utc!==undefined?Math.floor(target.fromUtc(x.utc)/DM):x.day
  if(x.utc===undefined&&(x.min===undefined||x.min===0&&t.min!==0))return x.day
  const z=x.utc===undefined?zoneOf(x):null
  const w=x.utc===undefined&&z.key===t.zone.key?x.day*DM+x.min:t.zone.fromUtc(x.utc??z.toUtc(x.day*DM+x.min))
  return mod(w,DM)===t.min?Math.floor(w/DM):null
 }
 for(const [uid,g] of groups){
  const e=g.master
  if(e&&cancelled(e))continue
  const t=e&&timing(e)
  // Changed occurrences without their series (an invitation to one meeting of a series) stand on their own.
  if(!t){for(const [k,c] of g.changed){const ct=!cancelled(c)&&timing(c);if(ct){const s=shape(ct,ct.day);if(inRange(s.on,s.last))push(single(uid+'#'+k.slice(0,40),base(c),s))}}continue}
  const b=base(e),rule=e.RRULE?parseRule(e.RRULE.value):null
  if(!rule&&!e.rdate.length&&!g.changed.size){const s=shape(t,t.day);if(inRange(s.on,s.last))push(single(uid,b,s));continue}
  if(rule?.bad){const s=shape(t,t.day);if(inRange(s.on,s.last))push(single(uid,{...b,note:join('这个日程在日历里会重复，但规则特殊，这里只登记了第一次。',b.note)},s));continue}
  // ----- a series -----
  const len=t.min===null?t.len:Math.ceil(t.len/DM),lead=len+2
  let past=()=>false,untilDay=null
  if(rule?.until){
   const u=readTime({value:rule.until})
   if(u){
    if(t.min===null||u.utc===undefined&&u.min===undefined){untilDay=u.utc!==undefined?Math.floor(target.fromUtc(u.utc)/DM):u.day;past=d=>d>untilDay}
    else{const lim=u.utc??t.zone.toUtc(u.day*DM+u.min);untilDay=Math.floor(t.zone.fromUtc(lim)/DM);past=d=>d>untilDay+1||d>=untilDay-1&&t.zone.toUtc(d*DM+t.min)>lim}
   }
  }
  const opts={past,budget}
  const days=rule?expand(rule,t.day,F-lead,T+2,opts):[t.day]
  const off=new Set(),extra=[]
  for(const v of e.exdate){const d=namedDay(t,v);if(d!==null)off.add(d)}
  for(const [k,c] of g.changed){
   const d=namedDay(t,c['RECURRENCE-ID'])
   const ct=!cancelled(c)&&timing(c)
   if(ct&&d!==null){
    // An occurrence that only differs in something the workbench does not keep stays part of the series.
    const x=shape(ct,ct.day),y=shape(t,d),cb=base(c)
    if(x.on===y.on&&x.last===y.last&&x.start===y.start&&x.end===y.end&&cb.title===b.title&&cb.place===b.place&&cb.note===b.note)continue
   }
   if(d!==null)off.add(d)
   if(ct){const s=shape(ct,ct.day);if(inRange(s.on,s.last))extra.push(single(uid+'#'+(d===null?k.slice(0,40):dayText(d)),base(c),s))}
  }
  const known=new Set(days)
  for(const v of e.rdate){
   const d=namedDay(t,v)
   if(d===null){const x=readTime(v);if(x&&t.min!==null){const w=x.utc!==undefined?t.zone.fromUtc(x.utc):x.day*DM+(x.min??t.min),s=shape({...t,min:mod(w,DM)},Math.floor(w/DM));if(inRange(s.on,s.last))extra.push(single(uid+'#'+dayText(s.on)+'T'+s.start.replace(':',''),b,s))}}
   else if(!known.has(d)&&!off.has(d)){known.add(d);const s=shape(t,d);if(inRange(s.on,s.last))extra.push(single(uid+'#'+dayText(d),b,s))}
  }
  const shown=days.filter(d=>!off.has(d)).map(d=>({d,s:shape(t,d)})).filter(x=>inRange(x.s.on,x.s.last)&&x.s.on<=T&&x.s.last>=F)
  const compact=rule&&shown.length?simplify(rule,t,shown,off,opts,untilDay):null
  if(compact)for(const c of compact)push({uid:c.tag?uid+'#'+c.tag:uid,title:b.title,on:dayText(c.on),start:c.start,end:c.end,place:b.place,note:join(c.head,b.note),repeat:c.repeat,until:c.until===null?'':dayText(c.until),skips:c.skips.map(dayText)})
  else if(shown.length===1&&!rule)push(single(uid,b,shown[0].s))
  else for(const x of shown.slice(0,MAX_SINGLES))push(single(uid+'#'+dayText(x.d),b,x.s))
  for(const x of extra.slice(0,MAX_SINGLES))push(x)
 }
 // Tries to say a series with the workbench's own repeats. null when they cannot say exactly the same days.
 function simplify(r,t,shown,off,opts,untilDay){
  const one=shown[0].s
  if(shown.some(x=>x.s.last!==x.s.on||x.s.start!==one.start||x.s.end!==one.end||x.s.head!==one.head))return null
  const [,m,d]=ymd(t.day)
  let repeat='',weekdays=null
  const plainRule=!r.byday.length&&!r.bymonthday.length&&!r.bymonth.length&&!r.bysetpos.length
  // 「每月最后一天」 and the way writeICS says 「31号，没有就取月底」.
  const tail=!r.byday.length&&(!r.bysetpos.length&&r.bymonthday.join()==='-1'&&d===31||r.bysetpos.join()==='-1'&&d>28&&r.bymonthday.join()===upTo(d))
  if(tail&&r.freq==='MONTHLY'&&r.interval===1&&!r.bymonth.length)repeat='monthly'
  else if(tail&&r.freq==='YEARLY'&&r.interval===1&&r.bymonth.join()===String(m))repeat='yearly'
  else if(r.bysetpos.length)return null
  else if(r.freq==='DAILY'&&r.interval===1&&plainRule)repeat='daily'
  else if(r.freq==='DAILY'&&(r.interval===7||r.interval===14)&&plainRule)repeat=r.interval===7?'weekly':'biweekly'
  else if((r.freq==='WEEKLY'&&r.interval<=2||r.freq==='DAILY'&&r.interval===1&&!r.bymonthday.length)&&!r.bymonth.length){
   repeat=r.freq==='WEEKLY'&&r.interval===2?'biweekly':'weekly'
   weekdays=[...new Set(r.byday.length?r.byday.map(x=>x.wd):[wd(t.day)])].sort((a,b)=>a-b)
   if(weekdays.length===7&&repeat==='weekly'){repeat='daily';weekdays=null}
  }
  else if(r.freq==='MONTHLY'&&r.interval===1&&!r.byday.length&&!r.bymonth.length&&r.bymonthday.length<=1&&(r.bymonthday[0]??d)===d&&d<=28)repeat='monthly'
  else if((r.freq==='YEARLY'&&r.interval===1||r.freq==='MONTHLY'&&r.interval===12)&&!r.byday.length&&(!r.bymonth.length||r.bymonth.length===1&&r.bymonth[0]===m)&&(!r.bymonthday.length||r.bymonthday.length===1&&r.bymonthday[0]===d)&&!(m===2&&d===29))repeat='yearly'
  else return null
  const shift=x=>shape(t,x).on
  const early=expand(r,t.day,t.day,t.day+(repeat==='yearly'?366:repeat==='monthly'?31:15),opts)
  // The end of a finite series: the last day it really happens on, so 'until' means the same however it is read.
  let lastDays=null
  if(untilDay!==null)lastDays=expand(r,t.day,untilDay-(repeat==='yearly'?370:repeat==='monthly'?32:16),untilDay+1,opts)
  else if(r.count&&r.count<=5000)lastDays=expand(r,t.day,t.day,t.day+r.count*({daily:7,weekly:7,biweekly:14,monthly:31,yearly:366}[repeat]),opts)
  const series=[]
  for(const w of weekdays||[null]){
   const mine=x=>w===null||wd(x)===w
   const first=early.find(mine)
   if(first===undefined){if(lastDays)continue;return null}
   const end=lastDays?lastDays.filter(mine).at(-1):undefined
   if(lastDays&&end===undefined)return null
   const on=shift(first),until=lastDays?shift(end):null
   if(until!==null&&until<F)continue
   const all=new Set(simpleDays(on,repeat,until,new Set(),on,Math.max(on,...[...off].filter(mine).map(shift))))
   const skips=[...new Set([...off].filter(mine).map(shift))].filter(x=>all.has(x)).sort((a,b)=>a-b)
   if(skips.length>MAX_SKIPS)return null
   series.push({tag:weekdays&&weekdays.length>1?WDN[w]:'',on,until,repeat,skips,start:one.start,end:one.end,head:one.head})
  }
  const got=series.flatMap(s=>simpleDays(s.on,s.repeat,s.until,new Set(s.skips),F,T)).sort((a,b)=>a-b)
  const want=shown.map(x=>x.s.on).sort((a,b)=>a-b)
  return got.length===want.length&&got.every((x,i)=>x===want[i])?series:null
 }
 return out
}
const UTC=fixedZone(0)
// A short stable number for events without a UID (FNV-1a).
function hash(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),0x01000193)>>>0;return h.toString(36)}
// The calendar's own name, when the file carries one.
export function calendarName(input){
 for(const l of unfold(decodeCalendar(input).slice(0,20000))){const x=readLine(l);if(x?.name==='X-WR-CALNAME')return plain(x.value,60).replace(/\s*\n\s*/g,' ');if(x?.name==='BEGIN'&&/VEVENT/i.test(x.value))break}
 return ''
}
// ---------- writing ----------
const esc=v=>String(v??'').replace(CTRL,'').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n')
// Lines are at most 75 bytes; a character is never cut in half.
function fold(line){
 if(Buffer.byteLength(line)<=75)return line
 const out=[];let cur='',n=0
 for(const ch of line){const b=Buffer.byteLength(ch);if(n+b>75){out.push(cur);cur=' ';n=1}cur+=ch;n+=b}
 out.push(cur)
 return out.join('\r\n')
}
const compactDay=n=>dayText(n).replaceAll('-','')
const stampOf=(w,z='')=>compactDay(Math.floor(w/DM))+'T'+clock(mod(w,DM)).replace(':','')+'00'+z
const offText=o=>(o<0?'-':'+')+pad(Math.floor(Math.abs(o)/60))+pad(Math.abs(o)%60)
// The clock changes a zone really has between two days, each written out as its own block.
function zoneBlock(name,z,from,to){
 const off=u=>z.fromUtc(u)-u,lines=['BEGIN:VTIMEZONE','TZID:'+name]
 const part=(start,a,b,summer)=>lines.push('BEGIN:'+(summer?'DAYLIGHT':'STANDARD'),'DTSTART:'+stampOf(start+a),'TZOFFSETFROM:'+offText(a),'TZOFFSETTO:'+offText(b),'END:'+(summer?'DAYLIGHT':'STANDARD'))
 let u=from*DM,o=off(u)
 part(u,o,o,false)
 for(let next=u+7*DM;next<to*DM;next+=7*DM){
  const p=off(next)
  if(p!==o){let a=next-7*DM,b=next;while(b-a>1){const c=Math.floor((a+b)/2);if(off(c)===o)a=c;else b=c}part(b,o,p,p>o);o=p}
 }
 lines.push('END:VTIMEZONE')
 return lines
}
// 28,29,30,31 with BYSETPOS=-1: the wanted day, or the last one of a shorter month.
const upTo=d=>[28,29,30,31].filter(x=>x<=d).join()
const RULES={daily:'FREQ=DAILY',weekly:'FREQ=WEEKLY',biweekly:'FREQ=WEEKLY;INTERVAL=2',monthly:'FREQ=MONTHLY',yearly:'FREQ=YEARLY'}
const minuteOf=s=>{const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s||'');return m?+m[1]*60+ +m[2]:null}
// events: workbench events ({id|uid,title,on,start,end,place,who,note,repeat,until,skips,status}). Broken ones are left out.
export function writeICS(events,{name='',zone,now=Date.now()}={}){
 const tzid=isZone(zone)?zone:localZone(),z=ianaZone(tzid),stamp=stampOf(Math.floor(now/6e4),'Z')
 const body=[],seen=new Set()
 let min=Infinity,max=-Infinity
 for(const e of Array.isArray(events)?events:[]){
  const day=dayOf(e?.on)
  if(day===null)continue
  const start=minuteOf(e.start),end=minuteOf(e.end),until=dayOf(e.until),rule=RULES[e.repeat]
  let uid=String(e.uid||e.id||hash(e.title+'|'+e.on+'|'+(e.start||''))).replace(/\s/g,'')
  if(!uid.includes('@'))uid+='@workbench'
  if(seen.has(uid))uid=hash(uid+seen.size)+'-'+uid
  seen.add(uid)
  const at=(prop,d)=>start===null?prop+';VALUE=DATE:'+compactDay(d):prop+';TZID='+tzid+':'+stampOf(d*DM+start)
  body.push('BEGIN:VEVENT','UID:'+esc(uid),'DTSTAMP:'+stamp,'SUMMARY:'+(esc(e.title)||'日程'),at('DTSTART',day))
  if(start===null)body.push('DTEND;VALUE=DATE:'+compactDay(day+1))
  else{
   min=Math.min(min,day);max=Math.max(max,rule?(until??day+3660):day)
   // An end before the start means it runs past midnight.
   if(end!==null&&end!==start)body.push('DTEND;TZID='+tzid+':'+stampOf((end<start?day+1:day)*DM+end))
  }
  if(rule){
   const [,m,d]=ymd(day)
   let r=rule
   if(d>28&&(e.repeat==='monthly'||e.repeat==='yearly'&&m===2))r+=(e.repeat==='yearly'?';BYMONTH=2':'')+';BYMONTHDAY='+upTo(d)+';BYSETPOS=-1'
   if(until!==null)r+=';UNTIL='+(start===null?compactDay(until):stampOf(z.toUtc(until*DM+start),'Z'))
   body.push('RRULE:'+r)
   for(const s of [...new Set(e.skips||[])].map(dayOf))if(s!==null)body.push(at('EXDATE',s))
  }
  if(e.place)body.push('LOCATION:'+esc(e.place))
  const who=(Array.isArray(e.who)?e.who:[]).filter(Boolean),note=[who.length?'参加：'+who.join('、'):'',e.note||''].filter(Boolean).join('\n')
  if(note)body.push('DESCRIPTION:'+esc(note))
  if(e.status==='cancelled')body.push('STATUS:CANCELLED')
  body.push('END:VEVENT')
 }
 const head=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Workbench//Calendar//ZH','CALSCALE:GREGORIAN','METHOD:PUBLISH']
 if(name)head.push('X-WR-CALNAME:'+esc(name).slice(0,200))
 if(min<=max)head.push('X-WR-TIMEZONE:'+tzid,...zoneBlock(tzid,z,min-370,Math.min(max,min+3660)+370))
 return [...head,...body,'END:VCALENDAR'].map(fold).join('\r\n')+'\r\n'
}
