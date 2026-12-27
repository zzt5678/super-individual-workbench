// Calendar files: the shapes 飞书, 钉钉, Outlook, Google and Apple write (rebuilt by hand, every name and event is made
// up), time zones, repeat rules checked against a slow day-by-day count, hostile files, and our own export.
import test from 'node:test'
import assert from 'node:assert/strict'
import {parseICS,writeICS,calendarName,decodeCalendar} from '../src/ics.mjs'
const crlf=s=>s.replace(/^\n/,'').replace(/\n/g,'\r\n')
const cal=(body,head='')=>crlf('BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Test//ZH\n'+(head?head+'\n':'')+body.trim()+'\nEND:VCALENDAR\n')
const ev=lines=>'BEGIN:VEVENT\n'+lines.trim()+'\nEND:VEVENT\n'
const R={from:'2026-12-01',to:'2027-05-31',zone:'Asia/Shanghai'}
const one=(text,o=R)=>{const l=parseICS(text,o);assert.equal(l.length,1,JSON.stringify(l,null,1));return l[0]}
const brief=e=>[e.title,e.on,e.start,e.end,e.repeat,e.until]
const SHANGHAI='BEGIN:VTIMEZONE\nTZID:Asia/Shanghai\nBEGIN:STANDARD\nTZNAME:CST\nDTSTART:19700101T000000\nTZOFFSETFROM:+0800\nTZOFFSETTO:+0800\nEND:STANDARD\nEND:VTIMEZONE\n'

const FEISHU=cal(SHANGHAI+ev(`
DTSTAMP:20261220T021530Z
UID:7f1c0a52-0000-4a11-9d11-000000000001_0
SUMMARY:和老银谈明年房租
DTSTART;TZID=Asia/Shanghai:20261228T100000
DTEND;TZID=Asia/Shanghai:20261228T113000
LOCATION:银杏路 88 号\\, 二楼
DESCRIPTION:带上今年的合同\\n视频会议：https://meeting.example.com/j/100200300
STATUS:CONFIRMED
SEQUENCE:0
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-PT15M
DESCRIPTION:提醒
END:VALARM`)+ev(`
DTSTAMP:20261220T021530Z
UID:7f1c0a52-0000-4a11-9d11-000000000002_0
SUMMARY:店长例会
DTSTART;TZID=Asia/Shanghai:20260907T093000
DTEND;TZID=Asia/Shanghai:20260907T100000
RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO
EXDATE;TZID=Asia/Shanghai:20261005T093000
STATUS:CONFIRMED`),'METHOD:PUBLISH\nX-WR-CALNAME:老板的日历\nX-WR-TIMEZONE:Asia/Shanghai')
test('飞书样式：转义、提醒块不混进来、每周重复带跳过',()=>{
 const [a,b]=parseICS(FEISHU,R)
 assert.deepEqual(brief(a),['和老银谈明年房租','2026-12-28','10:00','11:30','',''])
 assert.equal(a.place,'银杏路 88 号, 二楼');assert.equal(a.note,'带上今年的合同\n视频会议：https://meeting.example.com/j/100200300')
 assert.deepEqual(brief(b),['店长例会','2026-09-07','09:30','10:00','weekly','']);assert.deepEqual(b.skips,['2026-10-05'])
 assert.equal(calendarName(FEISHU),'老板的日历')
})

const DING=cal(ev(`
CREATED:20261201T010203Z
UID:dtcal-0001@calendar.example
SUMMARY:全员盘点
DTSTART;VALUE=DATE:20261231
DTEND;VALUE=DATE:20270103
TRANSP:OPAQUE`)+ev(`
UID:dtcal-0002@calendar.example
SUMMARY:晨会
DTSTART:20261130T004500Z
DTEND:20261130T010000Z
RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20270115T155959Z
EXDATE:20270101T004500Z`)+ev(`
UID:dtcal-0003@calendar.example
SUMMARY:取消了的会
DTSTART:20261229T020000Z
DTEND:20261229T030000Z
STATUS:CANCELLED`),'CALSCALE:GREGORIAN')
test('钉钉样式：UTC 时间换成本地，全天多日，工作日重复拆成五条，取消的不进来',()=>{
 const l=parseICS(DING,R)
 assert.deepEqual(brief(l[0]),['全员盘点','2026-12-31','','','daily','2027-01-02'],'结束日是不含当天的')
 const w=l.slice(1);assert.equal(w.length,5)
 assert.deepEqual(w.map(e=>[e.uid.split('#')[1],e.on,e.start,e.end,e.repeat,e.until]),[['MO','2026-11-30','08:45','09:00','weekly','2027-01-11'],['TU','2026-12-01','08:45','09:00','weekly','2027-01-12'],['WE','2026-12-02','08:45','09:00','weekly','2027-01-13'],['TH','2026-12-03','08:45','09:00','weekly','2027-01-14'],['FR','2026-12-04','08:45','09:00','weekly','2027-01-15']])
 assert.deepEqual(w[4].skips,['2027-01-01']);assert(!l.some(e=>/取消/.test(e.title)))
})

const OUTLOOK=cal(`
BEGIN:VTIMEZONE
TZID:China Standard Time
BEGIN:STANDARD
DTSTART:16010101T000000
TZOFFSETFROM:+0800
TZOFFSETTO:+0800
END:STANDARD
END:VTIMEZONE
BEGIN:VTIMEZONE
TZID:Customized Time Zone
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
`+ev(`
UID:040000008200E00074C5B7101A82E00800000000A0B0C0D0E0F00000000000000000100
 0000000000000000000000000000001
SUMMARY;LANGUAGE=zh-cn:每月对账
DTSTART;TZID=China Standard Time:20261225T150000
DTEND;TZID=China Standard Time:20261225T160000
RRULE:FREQ=MONTHLY;COUNT=6;INTERVAL=1;BYMONTHDAY=25
CLASS:PUBLIC
SEQUENCE:0
X-MICROSOFT-CDO-ALLDAYEVENT:FALSE`)+ev(`
UID:040000008200E00074C5B7101A82E008000000000000000000000000000000000000002
SUMMARY:海外客户周会
DTSTART;TZID=Customized Time Zone:20270222T200000
DTEND;TZID=Customized Time Zone:20270222T210000
RRULE:FREQ=WEEKLY;COUNT=5;BYDAY=MO`)+ev(`
UID:040000008200E00074C5B7101A82E008000000000000000000000000000000000000003
SUMMARY:年会
DTSTART;TZID=China Standard Time:20270120T000000
DTEND;TZID=China Standard Time:20270121T000000
X-MICROSOFT-CDO-ALLDAYEVENT:TRUE`),'METHOD:PUBLISH')
test('Outlook 样式：折行、Windows 时区名、自定义时区跨夏令时按实际钟点拆开、零点到零点算全天',()=>{
 const l=parseICS(OUTLOOK,R)
 assert.deepEqual(brief(l[0]),['每月对账','2026-12-25','15:00','16:00','monthly','2027-05-25']);assert.equal(l[0].uid.length,102)
 const w=l.filter(e=>e.title==='海外客户周会')
 assert.deepEqual(w.map(e=>[e.on,e.start,e.end,e.repeat]),[['2027-02-23','09:00','10:00',''],['2027-03-02','09:00','10:00',''],['2027-03-09','09:00','10:00',''],['2027-03-16','08:00','09:00',''],['2027-03-23','08:00','09:00','']])
 assert.equal(new Set(w.map(e=>e.uid)).size,5)
 assert.deepEqual(brief(l.at(-1)),['年会','2027-01-20','','','',''])
 // Without the VTIMEZONE block the Windows name alone is enough.
 assert.equal(one(cal(ev('UID:a\nSUMMARY:x\nDTSTART;TZID=China Standard Time:20261225T150000'))).start,'15:00')
 assert.equal(one(cal(ev('UID:a\nSUMMARY:x\nDTSTART;TZID=(UTC+08:00) Beijing, Chongqing, Hong Kong, Urumqi:20261225T150000'))).start,'15:00')
 assert.equal(one(cal(ev('UID:a\nSUMMARY:x\nDTSTART;TZID="Tokyo Standard Time":20261225T150000'))).start,'14:00')
})

const GOOGLE=cal(`
BEGIN:VTIMEZONE
TZID:Asia/Shanghai
X-LIC-LOCATION:Asia/Shanghai
BEGIN:STANDARD
TZOFFSETFROM:+0800
TZOFFSETTO:+0800
TZNAME:GMT+8
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE
`+ev(`
DTSTART;TZID=Asia/Shanghai:20261202T140000
DTEND;TZID=Asia/Shanghai:20261202T150000
RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE
DTSTAMP:20261226T040506Z
UID:abc123def456@google.com
DESCRIPTION:<p>看<b>账</b>&nbsp;和库存</p><br>老时间&lt;不变&gt;
SEQUENCE:1
SUMMARY:双周复盘
X-GOOGLE-CONFERENCE:https://meet.example.com/abc-defg-hij`)+ev(`
DTSTART;TZID=Asia/Shanghai:20261231T160000
DTEND;TZID=Asia/Shanghai:20261231T170000
RECURRENCE-ID;TZID=Asia/Shanghai:20261230T140000
UID:abc123def456@google.com
SEQUENCE:2
SUMMARY:双周复盘（改到周四）`)+ev(`
DTSTART;TZID=Asia/Shanghai:20270113T140000
DTEND;TZID=Asia/Shanghai:20270113T150000
RECURRENCE-ID;TZID=Asia/Shanghai:20270113T140000
UID:abc123def456@google.com
SEQUENCE:2
STATUS:CANCELLED
SUMMARY:双周复盘`)+ev(`
DTSTART;VALUE=DATE:20200214
DTEND;VALUE=DATE:20200215
RRULE:FREQ=YEARLY
UID:birthday-1@google.com
SUMMARY:开店纪念日`),'CALSCALE:GREGORIAN\nMETHOD:PUBLISH\nX-WR-CALNAME:工作\nX-WR-TIMEZONE:Asia/Shanghai')
test('Google 样式：隔周重复、改期的一次单列、取消的一次跳过、网页格式的备注变成文字、每年重复',()=>{
 const l=parseICS(GOOGLE,R),a=l.find(e=>e.uid==='abc123def456@google.com')
 assert.deepEqual(brief(a),['双周复盘','2026-12-02','14:00','15:00','biweekly','']);assert.deepEqual(a.skips,['2026-12-30','2027-01-13'])
 assert.equal(a.note,'看账 和库存\n\n老时间<不变>\n会议链接：https://meet.example.com/abc-defg-hij')
 const m=l.find(e=>e.uid==='abc123def456@google.com#2026-12-30')
 assert.deepEqual(brief(m),['双周复盘（改到周四）','2026-12-31','16:00','17:00','',''])
 assert.deepEqual(brief(l.find(e=>/纪念/.test(e.title))),['开店纪念日','2020-02-14','','','yearly','']);assert.equal(l.length,3)
})

const APPLE=cal(`
BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
DTSTART:20070311T020000
TZNAME:GMT-4
TZOFFSETTO:-0400
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
DTSTART:20071104T020000
TZNAME:GMT-5
TZOFFSETTO:-0500
END:STANDARD
END:VTIMEZONE
`+ev(`
CREATED:20261201T080000Z
UID:5D1F1B1A-0000-4C4C-8888-AAAAAAAAAAAA
DTEND;TZID=America/New_York:20270108T220000
TRANSP:OPAQUE
X-APPLE-TRAVEL-ADVISORY-BEHAVIOR:AUTOMATIC
SUMMARY:电话会
DTSTART;TZID=America/New_York:20270108T210000
DTSTAMP:20261201T080000Z
X-APPLE-STRUCTURED-LOCATION;VALUE=URI;X-ADDRESS="银杏路 88 号: 二楼";X-TITLE="老店":geo:31.2,121.4
LOCATION:老店\\n银杏路 88 号
SEQUENCE:0`)+ev(`
UID:5D1F1B1A-0000-4C4C-8888-BBBBBBBBBBBB
SUMMARY:夜里进货
DTSTART:20261230T230000
DTEND:20261231T020000
RRULE:FREQ=WEEKLY;UNTIL=20270201`)+ev(`
UID:5D1F1B1A-0000-4C4C-8888-CCCCCCCCCCCC
SUMMARY:出差
DTSTART:20270303T140000
DTEND:20270305T120000`))
test('Apple 样式：外地时区换成本地、不带时区按本地、跨夜和跨几天都说得清',()=>{
 const [a,b,c]=parseICS(APPLE,R)
 assert.deepEqual(brief(a),['电话会','2027-01-09','10:00','11:00','','']);assert.equal(a.place,'老店 银杏路 88 号')
 assert.deepEqual(brief(b),['夜里进货','2026-12-30','23:00','02:00','weekly','2027-01-27'])
 assert.deepEqual(brief(c),['出差','2027-03-03','','','daily','2027-03-05']);assert.equal(c.note,'3月3日 14:00 到 3月5日 12:00')
})

test('夏令时地区的本地周会还是一条；空档里的钟点往后顺',()=>{
 const NY={from:'2027-01-01',to:'2027-12-31',zone:'America/New_York'}
 assert.deepEqual(brief(one(cal(ev('UID:w\nSUMMARY:周会\nDTSTART;TZID=America/New_York:20270104T090000\nDURATION:PT1H\nRRULE:FREQ=WEEKLY')),NY)),['周会','2027-01-04','09:00','10:00','weekly',''])
 // The 1st after midnight in Tokyo is the last evening of the month before in Shanghai: no simple monthly repeat says that.
 assert.deepEqual(parseICS(cal(ev('UID:m\nSUMMARY:月会\nDTSTART;TZID=Asia/Tokyo:20261201T003000\nRRULE:FREQ=MONTHLY')),{from:'2026-11-01',to:'2027-03-31',zone:'Asia/Shanghai'}).map(e=>[e.on,e.start,e.repeat]),['2026-11-30','2026-12-31','2027-01-31','2027-02-28','2027-03-31'].map(d=>[d,'23:30','']))
 const g=one(cal(ev('UID:g\nSUMMARY:空档\nDTSTART;TZID=America/New_York:20270314T023000\nDURATION:PT30M')),{...NY,zone:'UTC'})
 assert.equal(g.start,'07:30')
 const f=one(cal(ev('UID:f\nSUMMARY:重复钟点\nDTSTART;TZID=Europe/Berlin:20271031T023000\nDURATION:PT30M')),{...NY,zone:'UTC'})
 assert.equal(f.start,'00:30','秋天重复的钟点取第一次')
})

// A deliberately slow reading of the rule: every day from the start is asked whether it belongs.
const DAY=864e5,D=s=>Date.parse(s+'T00:00:00Z')/DAY,S=n=>new Date(n*DAY).toISOString().slice(0,10),W=n=>(((n+3)%7)+7)%7
const parts=n=>S(n).split('-').map(Number),last=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate(),NAMES=['MO','TU','WE','TH','FR','SA','SU']
function slow(start,r,from,to){
 const o=Object.fromEntries(r.split(';').map(p=>p.split('='))),n=+(o.INTERVAL||1),s=D(start),[sy,sm,sd]=parts(s),out=[]
 const by=(o.BYDAY||'').split(',').filter(Boolean),dom=(o.BYMONTHDAY||'').split(',').filter(Boolean).map(Number)
 let count=0
 for(let x=s;x<=D(to);x++){
  const [y,m,d]=parts(x),len=last(y,m)
  const dayOk=by.length?by.some(b=>{const k=b.slice(0,-2),w=NAMES.indexOf(b.slice(-2));if(w!==W(x))return false;if(!k)return true;return +k>0?Math.ceil(d/7)===+k:Math.ceil((len-d+1)/7)===-k}):null
  const domOk=dom.length?dom.some(v=>v>0?v===d:len+1+v===d):null
  let ok
  if(o.FREQ==='DAILY')ok=(x-s)%n===0&&dayOk!==false&&domOk!==false
  else if(o.FREQ==='WEEKLY')ok=((x-W(x))-(s-W(s)))/7%n===0&&(dayOk??W(x)===W(s))
  else if(o.FREQ==='MONTHLY')ok=((y-sy)*12+m-sm)%n===0&&(dayOk===null&&domOk===null?d===sd:dayOk!==false&&domOk!==false)
  else ok=(y-sy)%n===0&&(o.BYMONTH?o.BYMONTH.split(',').map(Number).includes(m):m===sm)&&(dayOk===null&&domOk===null?d===sd:dayOk!==false&&domOk!==false)
  if(!ok)continue
  if(o.UNTIL&&S(x).replaceAll('-','')>o.UNTIL)break
  if(o.COUNT&&++count>+o.COUNT)break
  if(S(x)>=from)out.push(S(x))
 }
 return out
}
// Workbench events → the days they show on, read the plain way.
function days(list,from,to){
 const out=[]
 for(const e of list){
  const [y,m,d]=parts(D(e.on))
  for(let x=D(e.on);x<=D(to);x++){
   const [,mm,dd]=parts(x),k=x-D(e.on)
   const want=Math.min(d,last(...parts(x).slice(0,2)))
   const hit=e.repeat===''?k===0:e.repeat==='daily'?true:e.repeat==='weekly'?k%7===0:e.repeat==='biweekly'?k%14===0:e.repeat==='monthly'?dd===want:mm===m&&dd===want
   if(e.until&&S(x)>e.until)break
   if(hit&&S(x)>=from&&!e.skips.includes(S(x)))out.push(S(x))
  }
 }
 return out.sort()
}
test('重复规则：几十种写法都和逐日数出来的一样，能用简单重复的就是一条',()=>{
 const from='2026-12-01',to='2027-12-31'
 for(const [start,rule,n] of [
  ['2026-12-03','FREQ=DAILY',1],['2019-01-05','FREQ=DAILY',1],['2026-12-03','FREQ=DAILY;INTERVAL=3'],['2026-12-03','FREQ=DAILY;INTERVAL=7',1],['2026-12-03','FREQ=DAILY;COUNT=10',1],
  ['2026-12-03','FREQ=DAILY;BYDAY=SA,SU',2],['2026-12-03','FREQ=WEEKLY',1],['2026-12-03','FREQ=WEEKLY;BYDAY=TH',1],['2026-12-03','FREQ=WEEKLY;BYDAY=MO,WE,FR',3],['2026-12-03','FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH',2],
  ['2026-12-03','FREQ=WEEKLY;INTERVAL=3'],['2026-12-03','FREQ=WEEKLY;COUNT=7;BYDAY=TU,TH',2],['2021-03-01','FREQ=WEEKLY;UNTIL=20270210;BYDAY=MO,SU',2],['2026-12-03','FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU',1],
  ['2026-12-15','FREQ=MONTHLY',1],['2026-12-31','FREQ=MONTHLY'],['2026-12-30','FREQ=MONTHLY'],['2026-12-15','FREQ=MONTHLY;BYMONTHDAY=15',1],['2026-12-01','FREQ=MONTHLY;BYMONTHDAY=1,15'],['2026-12-31','FREQ=MONTHLY;BYMONTHDAY=-1',1],['2026-12-30','FREQ=MONTHLY;BYMONTHDAY=-1'],
  ['2026-12-01','FREQ=MONTHLY;BYDAY=1TU'],['2026-12-25','FREQ=MONTHLY;BYDAY=-1FR'],['2026-12-15','FREQ=MONTHLY;INTERVAL=3'],['2026-12-15','FREQ=MONTHLY;INTERVAL=12',1],['2026-12-15','FREQ=MONTHLY;COUNT=4',1],['2027-01-13','FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13'],
  ['2020-02-14','FREQ=YEARLY',1],['2020-02-29','FREQ=YEARLY'],['2026-12-26','FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=26',1],['2020-05-10','FREQ=YEARLY;BYMONTH=5;BYDAY=2SU'],['2020-06-01','FREQ=YEARLY;BYMONTH=6,11'],['2020-06-01','FREQ=YEARLY;INTERVAL=2']
 ]){
  const l=parseICS(cal(ev('UID:r\nSUMMARY:r\nDTSTART;VALUE=DATE:'+start.replaceAll('-','')+'\nRRULE:'+rule)),{from,to,zone:'Asia/Shanghai'}),want=slow(start,rule,from,to)
  assert.deepEqual(days(l,from,to),want,start+' '+rule);if(n)assert.equal(l.length,n,rule)
 }
 assert.deepEqual(days(parseICS(cal(ev('UID:r\nSUMMARY:r\nDTSTART:20261201T090000\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1')),{from:'2026-12-01',to:'2027-02-28',zone:'Asia/Shanghai'}),'2026-12-01','2027-02-28'),['2026-12-31','2027-01-29','2027-02-26'],'每月最后一个工作日')
})
test('重复规则认不出来时只登记第一次并说明；RDATE、只带改期的一次也都进来',()=>{
 const x=one(cal(ev('UID:h\nSUMMARY:每小时\nDTSTART:20261228T090000\nRRULE:FREQ=HOURLY')));assert.equal(x.repeat,'');assert.match(x.note,/只登记了第一次/)
 assert.deepEqual(parseICS(cal(ev('UID:d\nSUMMARY:几个日子\nDTSTART:20261228T090000\nRDATE:20270105T090000,20270106T150000')),R).map(e=>[e.on,e.start]),[['2026-12-28','09:00'],['2027-01-05','09:00'],['2027-01-06','15:00']])
 assert.deepEqual(brief(one(cal(ev('UID:o\nSUMMARY:只请我参加这一次\nRECURRENCE-ID:20261228T010000Z\nDTSTART:20261229T010000Z\nDTEND:20261229T020000Z')))),['只请我参加这一次','2026-12-29','09:00','10:00','',''])
 // The highest SEQUENCE wins, wherever it stands in the file.
 assert.equal(one(cal(ev('UID:s\nSEQUENCE:3\nSUMMARY:新\nDTSTART:20261228T090000')+ev('UID:s\nSEQUENCE:1\nSUMMARY:旧\nDTSTART:20261228T080000'))).title,'新')
 // A changed occurrence that only differs in something we do not keep does not split the series.
 assert.equal(one(cal(ev('UID:k\nSUMMARY:例会\nDTSTART:20261228T090000\nRRULE:FREQ=WEEKLY')+ev('UID:k\nRECURRENCE-ID:20270104T090000\nSUMMARY:例会\nDTSTART:20270104T090000\nX-NOTE:1'))).skips.length,0)
 assert.deepEqual(parseICS(cal(ev('UID:z\nSUMMARY:作废\nDTSTART:20261228T090000'),'METHOD:CANCEL'),R),[])
})
test('范围：以前的和太远的不进来，正在进行的留下',()=>{
 const t=cal(ev('UID:1\nSUMMARY:早过了\nDTSTART:20261101T090000')+ev('UID:2\nSUMMARY:跨进来\nDTSTART;VALUE=DATE:20261128\nDTEND;VALUE=DATE:20261203')+ev('UID:3\nSUMMARY:太远\nDTSTART:20280101T090000')+ev('UID:4\nSUMMARY:停了的\nDTSTART:20250101T090000\nRRULE:FREQ=WEEKLY;COUNT=3'))
 assert.deepEqual(parseICS(t,R).map(e=>e.title),['跨进来']);assert.deepEqual(parseICS(t,{zone:'Asia/Shanghai'}).map(e=>e.title),['早过了','跨进来','太远'])
})

test('编码：折行切在汉字中间、GBK 文件、UTF-16、文件头标记',()=>{
 const body=Buffer.from(cal(ev('UID:c\nSUMMARY:和老银谈明年房租\nDTSTART:20261228T090000')))
 const cut=body.indexOf(Buffer.from('老'))+1
 const folded=Buffer.concat([body.subarray(0,cut),Buffer.from('\r\n '),body.subarray(cut)])
 for(const b of [body,folded,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),folded]),new Uint8Array(body),body.toString('utf8'),'\ufeff'+body.toString('utf8')])assert.equal(one(b).title,'和老银谈明年房租')
 const gbk=Buffer.concat([Buffer.from('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:g\r\nSUMMARY:'),Buffer.from([0xc5,0xcc,0xb5,0xe3]),Buffer.from('\r\nDTSTART:20261228T090000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n')])
 assert.equal(one(gbk).title,'盘点')
 assert.equal(one(Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(body.toString('utf8'),'utf16le')])).title,'和老银谈明年房租')
 assert.equal(one(body.toString('utf8').replaceAll('\r\n','\n')).title,'和老银谈明年房租');assert.equal(typeof decodeCalendar(body),'string')
})
test('坏的和恶意的文件：说得清或跳过，不卡住',()=>{
 for(const bad of ['','<html>请登录</html>',Buffer.alloc(100)])assert.throws(()=>parseICS(bad,R),/^Error: 这不是日历文件/)
 assert.throws(()=>parseICS('BEGIN:VCALENDAR\n'+'BEGIN:VEVENT\n'.repeat(50),R),/结构不对/)
 assert.deepEqual(parseICS('BEGIN:VCALENDAR\nEND:VCALENDAR',R),[])
 const odd=parseICS(cal(ev('UID:1\nSUMMARY:没有时间')+ev('UID:2\nSUMMARY:假日期\nDTSTART:20261340T990000')+ev('UID:3\nDTSTART:20261228T090000')+ev('SUMMARY:没有编号\nDTSTART:20261228T090000\nDTEND:20261228T080000')+'END:VEVENT\n:::\nSUMMARY\n'),R)
 assert.deepEqual(odd.map(e=>[e.title,e.start,e.end]),[['（没有标题的日程）','09:00',''],['没有编号','09:00','']]);assert(odd[1].uid)
 const long=one(cal(ev('UID:l\nSUMMARY:'+'长'.repeat(5000)+'\nDESCRIPTION:'+'<'.repeat(50000)+'\nLOCATION:a\u0007b\u202ec\nDTSTART:20261228T090000')))
 assert.equal(long.title.length,120);assert(long.note.length<=2000);assert.equal(long.place,'abc')
 const t0=performance.now()
 let many='';for(let i=0;i<4000;i++)many+=ev('UID:m'+i+'\nSUMMARY:刷屏\nDTSTART:19000101T090000\nRRULE:FREQ=DAILY;INTERVAL=1;COUNT=999999999\nEXDATE:'+'20261228T090000,'.repeat(20))
 parseICS(cal(many),R)
 const ms=performance.now()-t0;assert(ms<8000,'用了 '+Math.round(ms)+' 毫秒')
 parseICS(cal(ev('UID:q\nSUMMARY:x\nDTSTART:20261228T090000\nRRULE:'+'FREQ=YEARLY;BYDAY='+'99MO,'.repeat(2000))),R)
})

test('导出：再读回来一样；转义、折行、时区和重复都按标准写',()=>{
 const events=[
  {id:'e1',title:'和老银, 谈房租; 第二次\\',on:'2026-12-28',start:'10:00',end:'11:30',place:'银杏路 88 号',who:['蓝雀','橙鹿'],note:'带合同\n和收据',repeat:'',until:'',skips:[]},
  {id:'e2',title:'例会',on:'2026-12-07',start:'09:30',end:'10:00',repeat:'weekly',until:'2027-03-29',skips:['2027-02-15']},
  {id:'e3',title:'盘点',on:'2026-12-31',start:'',end:'',repeat:'',skips:[]},
  {id:'e4',title:'双周复盘'+'很长的标题'.repeat(12),on:'2026-12-02',start:'14:00',end:'',repeat:'biweekly'},
  {id:'e5',title:'交租',on:'2026-12-05',start:'',repeat:'monthly',until:'2027-12-05'},{id:'e6',title:'店庆',on:'2020-02-14',repeat:'yearly'},{id:'e7',title:'夜班',on:'2026-12-30',start:'22:00',end:'02:00'},{id:'e8',title:'月底结账',on:'2026-12-31',start:'18:00',repeat:'monthly'},{id:'e9',title:'闰年开的店',on:'2024-02-29',repeat:'yearly'},
  {id:'bad',title:'坏的',on:'不是日期'},null
 ]
 for(const zone of ['Asia/Shanghai','America/New_York']){
  const text=writeICS(events,{name:'公司日程',zone,now:Date.UTC(2026,11,26)})
  for(const l of text.split('\r\n'))assert(Buffer.byteLength(l)<=75,l)
  assert(!/[^\r]\n/.test(text));assert.match(text,/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:/);assert.match(text,/\r\nEND:VCALENDAR\r\n$/);assert.equal(calendarName(text),'公司日程')
  const back=parseICS(text,{from:'2026-12-01',to:'2027-12-31',zone}),by=t=>back.find(e=>e.title.startsWith(t))
  assert.equal(back.length,9)
  assert.deepEqual(brief(by('和老银')),['和老银, 谈房租; 第二次\\','2026-12-28','10:00','11:30','','']);assert.equal(by('和老银').note,'参加：蓝雀、橙鹿\n带合同\n和收据')
  assert.deepEqual([...brief(by('例会')),by('例会').skips],['例会','2026-12-07','09:30','10:00','weekly','2027-03-29',['2027-02-15']])
  assert.deepEqual(brief(by('盘点')),['盘点','2026-12-31','','','','']);assert.equal(by('双周').repeat,'biweekly');assert.deepEqual(brief(by('交租')).slice(1),['2026-12-05','','','monthly','2027-12-05']);assert.deepEqual(brief(by('店庆')).slice(1),['2020-02-14','','','yearly',''])
  assert.deepEqual(brief(by('夜班')),['夜班','2026-12-30','22:00','02:00','','']);assert.deepEqual(brief(by('月底')).slice(1),['2026-12-31','18:00','','monthly','']);assert.deepEqual(brief(by('闰年')).slice(1),['2024-02-29','','','yearly',''])
  // Read somewhere else, the same meeting shows at the right local time.
  const abroad=parseICS(text,{from:'2026-12-01',to:'2027-02-28',zone:'Europe/London'}).find(e=>e.title.startsWith('和老银'))
  assert.deepEqual([abroad.on,abroad.start],zone==='Asia/Shanghai'?['2026-12-28','02:00']:['2026-12-28','15:00'])
 }
 const inj=writeICS([{id:'x',title:'a\r\nEND:VEVENT\r\nBEGIN:VEVENT',on:'2026-12-28',start:'10:00'}],{zone:'Asia/Shanghai'})
 assert.equal(inj.match(/^BEGIN:VEVENT/gm).length,1,'标题里的换行不能另起一条')
 assert.deepEqual(parseICS(writeICS([],{}),R),[])
})
