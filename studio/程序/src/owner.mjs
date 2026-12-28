// Read the same project ledger. Daily operations never send messages or authorize model use.
export const Owner=(()=>{
 const add=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
 const ok=(p,s)=>{if(!p)throw Error(s)}
 const get=(a,k)=>{const v=a.find(t=>t.id===k);ok(v,'这条记录已变化，请刷新后查看');return v}
 const txt=(x,n=1000,optional=false)=>{ok(typeof x==='string'&&(optional||x.trim())&&x.length<=n,'请写下具体内容，最多 '+n+' 字');return x.trim()}
 const date=x=>{ok(typeof x==='string'&&(!x||/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&add(x,0)===x),'请核对日期');return x}
 const rank=t=>t.state==='待验收'?0:t.state==='受阻'?1:t.owner==='self'?2:3
 const ordered=(a,b)=>rank(a)-rank(b)||(a.due||'9999').localeCompare(b.due||'9999')
 const memo=s=>s.office||{later:{},jots:[],decisions:[]}
 const todos=s=>(memo(s).jots||[]).filter(x=>x.todo&&!x.closed)
 const validLater=(s,t)=>{const a=memo(s).later[t.id];return a&&a.step===t.logs.length?a:null}
 const callout=(t,d)=>t.state==='待验收'||t.state==='受阻'||(t.owner==='self'&&(!t.due||t.due<=d||t.appt===d))||!!(t.due&&t.due<d)
 function summary(s,d){
  const active=s.tasks.filter(t=>!t.finished),focus=[],held=[],routine=[]
  for(const t of active){
   const later=validLater(s,t)
   if(later&&later.until>d)held.push(t)
   else if(later||callout(t,d))focus.push(t)
   else routine.push(t)
  }
  const recent=s.tasks.filter(t=>t.finished&&t.finished>=add(d,-6)&&t.finished<=d)
  const next=active.filter(t=>t.appt&&t.appt>=d&&t.appt<=add(d,6)).sort((a,b)=>a.appt.localeCompare(b.appt))
  return {active,focus:focus.sort(ordered),held,routine:routine.sort(ordered),recent,next,
   assigned:active.filter(t=>t.owner!=='self'&&t.assigned===d),pending:active.filter(t=>t.state==='待验收'),delayed:active.filter(t=>t.due&&t.due<d),jots:memo(s).jots.filter(x=>!x.closed),todos:todos(s),mine:todos(s).filter(x=>!x.due||x.due<=d)}
 }
 // Dates are read from a table. Every rule returns {date,kind,note}; kind due|guess count as a deadline,
 // past|repeat are shown as a hint only, bad blocks the date, weak counts only when nothing else matched.
 const NUM='(\\d{1,2}|[一二三四五六七八九十两廿]{1,3})'
 const cnNum=x=>{
  if(/^\d+$/.test(x))return Number(x)
  const m={〇:0,零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9}
  if(x[0]==='廿')return x.length===1?20:x.length===2&&m[x[1]]!==undefined?20+m[x[1]]:NaN
  const i=x.indexOf('十')
  if(i<0)return x.length===1&&m[x]!==undefined?m[x]:NaN
  const a=i===0?1:m[x.slice(0,i)],b=i===x.length-1?0:m[x.slice(i+1)]
  return x.length<=3&&a!==undefined&&b!==undefined?a*10+b:NaN
 }
 const NOT_DAY='[楼线房院门机位馆厅桌柜床库室栋座层子]|电池|店(?![庆里内休员长])',UNIT='米|m|cm|mm|元|万|%|寸|kg|倍|平|㎡|版|号|折|斤|公斤|克|吨|块|升(?![级学旗职])|度(?!假)|包邮'
 const dow=x=>new Date(x+'T00:00:00Z').getUTCDay()||7
 const ymd=(y,m,dd)=>String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(dd).padStart(2,'0')
 const real=x=>{try{date(x);return !!x}catch{return false}}
 // A month-day without a year rolls into next year only when that is within about eleven months.
 const soon=(x,d)=>Date.parse(x)-Date.parse(d)<=330*86400000
 const monthEnd=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate()
 const nextMonth=(y,m,n=1)=>{const k=y*12+m-1+n;return [Math.floor(k/12),k%12+1]}
 const weekdays='一二三四五六日'
 const wdIndex=c=>{const i='一二三四五六日天七1234567'.indexOf(c);return i<0?0:i<7?i+1:i===7||i===8?7:i-8}
 function echo(x,d){
  if(!x)return ''
  const y=x.slice(0,4)!==d.slice(0,4)?Number(x.slice(0,4))+'年':'',gap=Math.round((Date.parse(x)-Date.parse(d))/86400000)
  return y+Number(x.slice(5,7))+'月'+Number(x.slice(8))+'日 周'+weekdays[dow(x)-1]+(['（今天）','（明天）','（后天）'][gap]||'')
 }
 const notBefore={明:'说表声阐证查透分文光鲜聪精英发开简高神黎清失标注载申辨指昌澄通显照严',后:'最之以然先落此往背随事日向退今',今:'如至迄'}
 // 「确认一下周三的时间」 is this Wednesday: the 下 belongs to 一下. 「早上周三」 is no 上周三 either.
 const rules=[
  // 2026-12-31 / 2026/12/31
  [/(?<!\d)(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/g,(m,d,text)=>{const v=ymd(+m[1],+m[2],+m[3]);return !real(v)||/[a-z]\s*[-_]?$|编号\s*[:：]?\s*$|单号\s*[:：]?\s*$/i.test(text.slice(0,m.index))||/^\s*(?:版|号|[-_]\d|的|到期的)/.test(text.slice(m.index+m[0].length))?null:v<d?{kind:'past',note:'「'+m[0]+'」已经过去，没当作截止日'}:{kind:'due',date:v}}],
  // 2027年1月5日 / 明年1月5日 / 1月5日 / 一月五号
  [new RegExp('(?:(\\d{4})\\s*年|(今年|明年|后年))?\\s*'+NUM+'\\s*月\\s*'+NUM+'\\s*(?:日|号)?','g'),(m,d,text)=>{
   const y0=Number(d.slice(0,4)),mo=cnNum(m[3]),dd=cnNum(m[4])
   const y=m[1]?Number(m[1]):m[2]?y0+['今年','明年','后年'].indexOf(m[2]):y0
   let v=ymd(y,mo,dd)
   if(!real(v))return {kind:'bad',note:'「'+m[0].trim()+'」不是有效日期'}
   const next=ymd(y+1,mo,dd),old=Date.parse(next)-Date.parse(d)>180*86400000&&/^\s*(?:那|这|的|当天|当日|下的|签的|发的)/.test(text.slice(m.index+m[0].length))   // 「11月5日那单的发票」 in December
   if(!m[1]&&!m[2]&&v<d&&!old&&real(next)&&soon(next,d))v=next
   return v<d?{kind:'past',note:'「'+m[0].trim()+'」已经过去，没当作截止日'}:{kind:'due',date:v}
  }],
  // 下个月5号 / 本月20日
  [new RegExp('(下个?月|本月|这个?月)\\s*'+NUM+'\\s*(?:日|号)','g'),(m,d)=>{
   const [y,mo]=nextMonth(Number(d.slice(0,4)),Number(d.slice(5,7)),m[1].startsWith('下')?1:0),v=ymd(y,mo,cnNum(m[2]))
   if(!real(v))return {kind:'bad',note:'「'+m[0]+'」不是有效日期'}
   return v<d?{kind:'bad',note:'「'+m[0]+'」已经过去了，请核对'}:{kind:'due',date:v}
  }],
  // 12/25 12.25
  [new RegExp('(^|[^\\d.\\/a-zA-Z])(\\d{1,2})[\\/.](\\d{1,2})(?![\\d.\\/]|\\s*(?:'+UNIT+'))','g'),(m,d)=>{
   const y=Number(d.slice(0,4)),mo=Number(m[2]),dd=Number(m[3])
   if(mo<1||mo>12||dd<1||dd>31)return null
   let v=ymd(y,mo,dd);if(!real(v))return {kind:'bad',note:'「'+m[0].trim()+'」不是有效日期'}
   if(v<d&&real(ymd(y+1,mo,dd))&&soon(ymd(y+1,mo,dd),d))v=ymd(y+1,mo,dd)
   return v<d?{kind:'past',note:'「'+m[0].trim()+'」已经过去，没当作截止日'}:{kind:'due',date:v}
  },2],
  // 三天后 / 3天内 / 两周内
  [new RegExp(NUM+'\\s*个?\\s*(天|日|周|星期|礼拜)\\s*(?:后|之后|以后|内|之内|以内)','g'),(m,d,text)=>{
   const n=cnNum(m[1]);if(!Number.isFinite(n)||n<1||n>90)return null
   if(/(?:后|到|到货|签收|付款|发货|(?<![今明后]天|[月日号])起)\s*$/.test(text.slice(0,m.index))||/(?:近|最近|过去|入职|离职|提前|每)\s*$/.test(text.slice(0,m.index))||(/内$/.test(m[0])?/^[没未的]/:/^[没未]/).test(text.slice(m.index+m[0].length)))return null   // 「收货后7天内可以退换」 is a rule, 「3天内没跟进的客户」 looks back
   return ['天','日'].includes(m[2])?{kind:'due',date:add(d,n)}:{kind:'guess',date:add(d,7*n),note:'「'+m[0]+'」按'+echo(add(d,7*n),d).replace(/（.+）/,'')+'算'}
  }],
  // 半个月内 / 两个月内 / 5个工作日内, when something is to be done in it. 「六个月内到期的合同」 is about the contracts.
  [new RegExp('(?:(?<![个年\\d一二两三])(半)\\s*个?|'+NUM+'\\s*个)\\s*(月|工作日)\\s*(?:之|以)?内(?=\\s*(?:$|[，,。；;！!\\n]|把|将(?!到期|过期)|要(?!到期|过期|[^把将，,]{1,6}的)|必须|给我|发我|交(?![的过房货]|付的)|完成(?!的|交付的)|搞定|做完|做好|弄好))','g'),(m,d,text)=>{
   const n=m[1]?0:cnNum(m[2]);if(m[1]?m[3]!=='月':!(n>=1&&n<=(m[3]==='月'?11:60))||/(?:后|到|到货|签收|付款|发货|近|最近|过去|入职|离职|提前|每)\s*$/.test(text.slice(0,m.index)))return null
   if(m[1])return {kind:'due',date:add(d,15)}
   if(m[3]==='月'){const [y,mo]=nextMonth(Number(d.slice(0,4)),Number(d.slice(5,7)),n);return {kind:'due',date:ymd(y,mo,Math.min(Number(d.slice(8)),monthEnd(y,mo)))}}
   let v=d;for(let i=n;i>0;){v=add(v,1);if(dow(v)<6)i--}
   return {kind:'due',date:v}
  }],
  // 明后两天
  [/明后(?:两|2)?天(?!的)/g,(m,d)=>({kind:'due',date:add(d,2)})],
  // 大后天 后天 明天 今天
  [/大后天|后天|明天|明日|明早|明晚|明儿个?|今天|今日|今晚|今早|今儿个?/g,(m,d,text)=>{
   const w=m[0],before=text[m.index-1]||''
   if(before&&w[0]==='明'&&notBefore.明.includes(before)&&(w==='明日'||!/[说查发开标分]/.test(before)))return null   // 「客户说明天来」, 「查明天的高铁」
   if(before&&w==='后天'&&notBefore.后.includes(before))return null
   if(before&&w[0]==='今'&&notBefore.今.includes(before))return null
   if(w==='明天'&&/^(?:花板|窗|井)/.test(text.slice(m.index+2)))return null
   return {kind:'due',date:add(d,w==='大后天'?3:w==='后天'?2:w[0]==='明'?1:0)}
  }],
  // 周末 / 下周末
  [/((?<![早晚马])上上个?|(?<![早晚马])上个?|(?<!(?<![统唯同])一)下下|(?<!(?<![统唯同])一)下个|(?<!(?<![统唯同])一)下|本|这个|这)?\s*(?:周末|礼拜天末)/g,(m,d)=>{
   if(m[1]?.startsWith('上'))return {kind:'past',note:'「'+m[0]+'」已经过去，没当作截止日'}
   const now=dow(d),sat=add(d,6-now+(now===7?7:0))
   return {kind:'due',date:add(sat,m[1]==='下下'?14:m[1]&&m[1].startsWith('下')?(now===7?0:7):0)}
  }],
  // 上周三 / 每周一 / 下下周三 / 本周五 / 周三 / 星期三 / 礼拜三。「跟小周一起」 is a colleague.
  [/((?<![早晚马])上上|(?<![早晚马])上个|(?<![早晚马])上|(?<!(?<![统唯同])一)下下|(?<!(?<![统唯同])一)下个|下一个|下一|(?<!(?<![统唯同])一)下|本|这个|这|每个|每)?\s*(?<![小老阿])(?:周|星期|礼拜|週)\s*([一二三四五六天七1-7]|日(?!程(?!序)|常(?![规温])|报(?![名到价税告修])|历(?!史)|志(?!愿)|记(?![得住着])|用品))/g,(m,d,text)=>{
   const p=m[1]||'',day=wdIndex(m[2]),now=dow(d)
   if((p.startsWith('每')||!p&&/[一二两三\d]/.test(text[m.index-1]||''))&&/^\s*(?:次(?![卧日品要])|天(?![台花])|回(?![访收公款来去家])|[遍趟])/.test(text.slice(m.index+m[0].length)))return null   // 「每周一次」, 「一周三次」: how often
   if(p.startsWith('每'))return {kind:'repeat',note:'「'+m[0]+'」是固定安排，没当作截止日'}
   if(p.startsWith('上'))return {kind:'past',note:'「'+m[0]+'」已经过去，没当作截止日'}
   const base=day-now,offset=p==='下下'?base+14:p.startsWith('下')?base+7:p?base:base<0?base+7:base
   if(offset<0)return {kind:'bad',note:'「'+m[0]+'」已经过去了，请核对'}
   return {kind:'due',date:add(d,offset)}
  }],
  // 下周 / 本周（没说周几）
  [/((?<!(?<![统唯同])一)下下|(?<!(?<![统唯同])一)下个|(?<!(?<![统唯同])一)下|本|这个|这)\s*(?:周|星期|礼拜)(?![一二三四五六天七1-7末]|日(?!程(?!序)|常(?![规温])|报(?![名到价税告修])|历(?!史)|志(?!愿)|记(?![得住着])|用品))/g,(m,d)=>{
   const now=dow(d),w=m[1]==='下下'?14:m[1].startsWith('下')?7:0,fri=add(d,5-now+w)
   const v=fri<d?d:fri
   return {kind:'guess',date:v,note:'「'+m[0]+'」没说周几，先按'+echo(v,d).replace(/（.+）/,'')+'算'}
  }],
  // 3月底 / 明年3月初 / 十二月中旬
  [new RegExp('(去年|今年|明年|后年|\\d{4}\\s*年)?\\s*'+NUM+'\\s*月(?:份)?\\s*(底|末|初|中旬)','g'),(m,d)=>{
   const mo=cnNum(m[2]),y=Number(d.slice(0,4));if(!(mo>=1&&mo<=12))return null
   const at=n=>m[3]==='初'?ymd(n,mo,5):m[3]==='中旬'?ymd(n,mo,15):ymd(n,mo,monthEnd(n,mo))
   let v=at(!m[1]?y:/^\d/.test(m[1])?parseInt(m[1]):y+['去年','今年','明年','后年'].indexOf(m[1])-1)
   if(!m[1]&&v<d&&soon(at(y+1),d))v=at(y+1)
   if(v<d)return {kind:'past',note:'「'+m[0].trim()+'」已经过去，没当作截止日'}
   return ['底','末'].includes(m[3])?{kind:'due',date:v}:{kind:'guess',date:v,note:'「'+m[0].trim()+'」先按'+echo(v,d).replace(/（.+）/,'')+'算'}
  }],
  // 月底 / 下月底 / 月初 / 月中 / 年底
  [/((?<!(?<![统唯同])一)下个?月|本月|这个?月|(?<![早晚马])上个?月)?\s*(月底|月末|底|末|月初|初|月中|中旬)|(?:去年?|今年?|明年?|后年?)?(?:年底|年末)/g,(m,d)=>{
   if(!m[1]&&['底','末','初','中旬'].includes(m[2]))return null
   const y=Number(d.slice(0,4)),mo=Number(d.slice(5,7))
   if(/年[底末]$/.test(m[0])){const n=y+({去:-1,明:1,后:2}[m[0][0]]||0);return n<y?{kind:'past',note:'「'+m[0]+'」已经过去，没当作截止日'}:{kind:'due',date:ymd(n,12,31)}}
   if(m[1]?.startsWith('上'))return {kind:'past',note:'「'+m[0]+'」已经过去，没当作截止日'}
   const later=!!m[1]&&m[1].startsWith('下'),part=m[2].replace('月','')
   if(part==='底'||part==='末'){const [a,b]=nextMonth(y,mo,later?1:0);return {kind:'due',date:ymd(a,b,monthEnd(a,b))}}
   if(part==='初'){const [a,b]=nextMonth(y,mo,later||Number(d.slice(8))>=5?1:0),v=ymd(a,b,5);return {kind:'guess',date:v<d?d:v,note:'「'+m[0]+'」先按'+echo(v<d?d:v,d).replace(/（.+）/,'')+'算'}}
   const [a,b]=nextMonth(y,mo,later||Number(d.slice(8))>15?1:0),v=ymd(a,b,15)
   return {kind:'guess',date:v,note:'「'+m[0]+'」先按'+echo(v,d).replace(/（.+）/,'')+'算'}
  }],
  // 25号 / 五号
  [new RegExp('(^|[^\\d第编型账信几序代页])'+NUM+'\\s*(?:号|日)(?!'+NOT_DAY+')','g'),(m,d)=>{
   const n=cnNum(m[2]);if(!Number.isFinite(n)||n<1||n>31)return null
   const y=Number(d.slice(0,4)),mo=Number(d.slice(5,7)),[a,b]=nextMonth(y,mo,n<Number(d.slice(8))?1:0),v=ymd(a,b,n)
   return real(v)?{kind:'due',date:v}:{kind:'bad',note:'「'+m[0].trim()+'」不是有效日期'}
  },2],
  // 下班前 下午 晚上：没有别的日期时按今天
  [/下班前|下班之前|下班以前|收工前|晚上|下午|中午|上午|傍晚/g,(m,d)=>({kind:'weak',date:d})],
  [/尽快|抓紧|越快越好|有空|方便时|ASAP/gi,m=>({kind:'vague',note:'「'+m[0]+'」没有具体日期，可以在下面选一个'})]
 ]
 const tail=/^\s*(?:之前|以前|前|之内|以内|内|截止|为止)/
 const UNREAD=new RegExp('截止|期限|deadline|ddl|\\d\\s*[号日](?!'+NOT_DAY+')|月\\s*\\d|\\d[\\/.]\\d(?!\\d|\\s*(?:'+UNIT+'))','i')
 function when(text,d){
  date(d);ok(typeof text==='string','请写下具体内容')
  let rest=text
  const hits=[]
  for(const [re,fn,lead=0] of rules){
   re.lastIndex=0
   for(const m of [...rest.matchAll(re)]){
    const pad=lead?(m[1]||'').length:0,index=m.index+pad,raw=m[0].slice(pad)
    if(!raw.trim())continue
    const r=fn(m,d,rest)
    if(!r)continue
    const after=rest.slice(index+raw.length).match(tail),span=raw.length+(after?after[0].length:0)
    hits.push({text:rest.slice(index,index+span).trim(),index,length:span,...r})
    rest=rest.slice(0,index)+'\u3000'.repeat(span)+rest.slice(index+span)
   }
  }
  hits.sort((a,b)=>a.index-b.index)
  // 「下周二到周四」: the second day is in the same week as the first, or in the one after it.
  hits.forEach((x,i)=>{const a=hits[i-1];if(a?.date&&x.date<a.date&&/^(?:周|星期|礼拜|週)/.test(x.text)&&/(?:周|星期|礼拜|週)\S$/.test(a.text)&&/^\s*(?:到|至|[-—~])\s*$/.test(text.slice(a.index+a.length,x.index)))x.date=add(x.date,7)})
  const strong=hits.filter(x=>x.kind==='due'||x.kind==='guess'),bad=hits.filter(x=>x.kind==='bad')
  const dates=[...new Set(strong.map(x=>x.date))]
  const weak=hits.find(x=>x.kind==='weak')
  const notes=hits.filter(x=>x.note&&x.kind!=='bad').map(x=>x.note)
  let due='',issue=''
  if(bad.length)issue=bad[0].note
  else if(dates.length>1)issue='提到了几个日期（'+dates.map(x=>echo(x,d).replace(/（.+）/,'')).join('、')+'），请核对'
  else if(dates.length===1)due=dates[0]
  // 「每天下班前发日报」 is no deadline today; 「下班前把每日报表发我」 is one.
  else if(weak&&!/(?:每(?:天|日|晚|早|个?月|个?工作日|(?:周|星期|礼拜)[一二三四五六日天]?)|天天)(?:都|要|得|必须|在|的)*\s*$/.test(text.slice(0,weak.index)))due=d
  else if(UNREAD.test(rest))issue='没认出日期，请在下面选一下'
  // Of several days the last one by which something is wanted (周五前), else the last one named: better than none, to be checked.
  const by=strong.filter(x=>/[前内止]$/.test(x.text)),named=strong.filter(x=>x.kind==='due'),latest=bad.length?'':(by.length?by:named.length?named:strong).map(x=>x.date).sort().at(-1)||''
  return {due,latest:due||latest,echo:echo(due,d),issue,note:notes.join('；'),hits}
 }
 // Rewritten words that name a day the old ones did not are said today.
 const newDay=(was,text,d)=>when(text,d).hits.some(x=>!was.includes(x.text))
 // People: real name, nickname, aliases saved on the person, then common ways to address someone.
 const compound=['欧阳','司马','上官','诸葛','东方','皇甫','尉迟','公孙','慕容','长孙','宇文','司徒','夏侯','令狐','端木','南宫']
 function callNames(v){
  const own=[v.name,v.nick,...(Array.isArray(v.aliases)?v.aliases:[])].filter(n=>typeof n==='string'&&n.trim().length>=2).map(n=>n.trim())
  const first=typeof v.nick==='string'?v.nick.trim().split(/[\s·・\-_|/（(]+/)[0]:''
  if(first&&first.length>=2&&!own.includes(first))own.push(first)
  const derived=[],name=typeof v.name==='string'?v.name.trim():''
  if(/^[\u4e00-\u9fa5]{2,4}$/.test(name)){
   const sur=compound.find(x=>name.startsWith(x)&&name.length>2)||name[0],given=name.slice(sur.length)
   if(given.length>=2)derived.push(given)
   if(sur.length===1)derived.push('小'+sur,'老'+sur,sur+'哥',sur+'姐',sur+'工',sur+'总')
   if(given.length===1)derived.push(given+'哥',given+'姐','阿'+given)
  }
  return {own,derived:derived.filter(x=>!own.includes(x))}
 }
 const notName=/^(?:小区|小时|小样|小图|小宅|小院|小心|小姐|小孩|小组|小票|小事|小件|小样|小程|小红|小屋|老板|老师|老家|老房|老宅|老人|老客|老样|老地|老规|老图|老版|阿姨|大哥|大姐|表哥|表姐)/
 const mask=(t,a,b)=>t.slice(0,a)+'\u3000'.repeat(b-a)+t.slice(b)
 function mentions(s,text){
  let rest=text
  const projects=[],spans=[]
  const live=s.projects.filter(p=>!p.closed&&typeof p.name==='string'&&p.name.trim()).sort((a,b)=>b.name.length-a.name.length)
  for(const p of live){
   let i=rest.indexOf(p.name)
   while(i>=0){if(!projects.includes(p.id))projects.push(p.id);spans.push([i,i+p.name.length]);rest=mask(rest,i,i+p.name.length);i=rest.indexOf(p.name)}
  }
  const tokens=[]
  for(const v of s.people.filter(v=>!v.left)){
   const {own,derived}=callNames(v)
   for(const t of own)tokens.push({t,id:v.id,own:true})
   for(const t of derived)tokens.push({t,id:v.id,own:false})
  }
  tokens.sort((a,b)=>b.t.length-a.t.length||Number(b.own)-Number(a.own))
  const found=[]
  for(const len of [...new Set(tokens.map(x=>x.t.length))]){
   const group=tokens.filter(x=>x.t.length===len)
   for(const word of [...new Set(group.map(x=>x.t))]){
    const lower=rest.toLowerCase(),key=word.toLowerCase()
    let i=lower.indexOf(key)
    if(i<0)continue
    const owners=group.filter(x=>x.t===word),strong=owners.filter(x=>x.own)
    const ids=[...new Set((strong.length?strong:owners).map(x=>x.id))]
    while(i>=0){spans.push([i,i+word.length,ids]);rest=mask(rest,i,i+word.length);i=rest.toLowerCase().indexOf(key)}
    found.push({word,ids})
   }
  }
  const unknown=[]
  for(const m of rest.matchAll(/(?:^|[让请叫给跟和与找，,、\s])((?:小|老|阿)[\u4e00-\u9fa5]|[\u4e00-\u9fa5](?:哥|姐))(?=[\u4e00-\u9fa5，,、\s]|$)/g))
   if(!notName.test(m[1])&&!unknown.includes(m[1]))unknown.push(m[1])
  return {projects,found,unknown,rest,spans}
 }
 const conflictWords=/(?:暂时?不(?:用|要|做|必|需要)|先别|暂缓|取消|不用|不必|别再|别让|改天|未确定|作废|等通知|已完成|已经(?!确认的|定好的|发的|做的|画的|改的|签的|给的|交的|说的|定的)|不要(?!漏|忘|拖|晚|迟|错|超|再拖))/
 const selfWords=/提醒我|我自己|我负责|我来(?!审|看|定|确认|验收|核对|把关|签)/
 // owner: when the task's 负责人 is known (a proposal names him), a colleague's name at the start is cut only when it is
 // him being addressed. 「给银狐开工作站账号」 for 小棕 keeps 「给银狐」: it is what the work is about (D4).
 function title(text,spans,owner=''){
  let t=text,kept=false
  const keptWords=[]
  // Names, projects and dates are cut only at the start or the end of the first sentence (「小蓝，周五前把平面图发我」
  // → 平面图). In the middle they are part of what is meant and stay: 「接手示例住宅的现状照片整理（原来小金在做）」 (F10).
  const lead=/^(?:[\s\u3000，,、。:：]|和|与|跟|及|让|请|叫|给|麻烦|帮我|帮忙|提醒我|记得|安排|一起|的|把|将|提交|交给我|交)*$/
  const tail=/^(?:[\s\u3000、:：]|之前|以前|前|之内|以内|内|截止|为止|交给我|发给我|给我看看|给我|发我|交我|交|发|给|吧|了|一下)*(?:[，,。！!？?；;\n]|$)/
  for(const [a,b] of [...spans].sort((x,y)=>x[0]-y[0])){
   const before=t.slice(0,a),after=text.slice(b)
   const ids=spans.find(x=>x[0]===a&&x[1]===b&&Array.isArray(x[2]))?.[2]
   // At the start too: 「金哥，把柜子深度改成450」 handed to 小棕 keeps 「金哥」 (dfix2).
   if(owner&&ids&&!(ids.length===1&&ids[0]===owner)){kept=true;keptWords.push(text.slice(a,b));continue}
   const atStart=lead.test(before),clock=/^(?:上午|下午|中午|晚上|早上|傍晚)?\s*[\d一二三四五六七八九十两]+\s*[点:：时]/.test(after)
   if(atStart&&!clock||tail.test(after))t=mask(t,a,b)
  }
  t=t.replace(/[让请叫给和跟与](?=\u3000)/g,'').replace(/\u3000+(?:之前|以前|前|之内|以内|内|截止|为止)/g,'\u3000')
  t=t.replace(/\u3000+/g,'').replace(/\s+/g,' ').trim()
  t=t.split(/[\n。！？!?；;]/)[0].trim()
  // The first clause stands for the whole when it names the thing (「软装清单，不要漏了窗帘」 → 软装清单). Not when it is
  // only 「你…」, a 不用 / 别, or the name of someone else being talked to: 「你先自己跟雨燕说一下，别让她从我这听到」、
  // 「你不用去，…你在公司把客厅效果图做完」、「金哥，把柜子深度改成450」 keep the rest, which is what they mean (dfix2).
  const clause=t.split(/[，,]/)[0].trim()
  if(clause.length>=2&&!/^(?:你|不用|不要|别|先别|暂时不)/.test(clause)&&!keptWords.includes(clause))t=clause
  // 「你把五金清单整理一下」: 「你」 is the one who is asked, not part of the thing.
  t=t.replace(/^你(?=[把将])/,'')
  let prev
  // A kept name (someone else than the 负责人) keeps the word that ties it in: 「跟银狐核对…」 stays as it is.
  do{prev=t;t=t.replace(kept?/^(?:[，,、。:：\s]|麻烦|帮我|帮忙|提醒我|记得|安排|一起|的|把|将)+/:/^(?:[，,、。:：\s]|和|与|跟|及|让|请|叫|麻烦|帮我|帮忙|提醒我|记得|安排|一起|的|把|将)+/,'')}while(t!==prev)
  t=t.replace(/^(?:提交|交给我|交)(?![底接])(?=[\u4e00-\u9fa5]{2})/,'')
  // 「…你在公司把客厅效果图做完」: with 把 in the last clause the verb is what is asked, not a tail (dfix2).
  const held=/[把将][^，,]*$/.test(t)
  t=t.replace(held?/\s*(?:一下|吧)?[，。！!？?、\s]*$/:/\s*(?:交给我|发给我|给我看看|给我|发我|交我|办了|办好|做好|做完|弄好|搞定|(?<![理看问改查催量画写擦洗扫搬修清做弄办])一下|吧|了)?[，。！!？?、\s]*$/,'').trim()
  if(!held)t=t.replace(/([对理做画改发交写排算查])完$/,'$1')
  t=t.replace(/[，,、；;：:\s]+$/,'')
  return t.length>=2?(t.length>40?t.slice(0,39)+'…':t):''
 }
 function infer(s,text,d,{owner:given=''}={}){
  const said=typeof text==='string'?text.trim():''
  const m=mentions(s,said),ids=[...new Set(m.found.flatMap(x=>x.ids))]
  const w=when(m.rest,d)
  const conflict=conflictWords.test(m.rest),self=selfWords.test(m.rest)
  const vague=m.found.find(x=>x.ids.length>1)
  const name=k=>s.people.find(v=>v.id===k)?.name||''
  let owner='',issue=''
  if(vague)issue='「'+vague.word+'」可能是'+vague.ids.map(name).join('或')+'，请选一位'
  else if(ids.length>1)issue='提到了几位同事（'+ids.map(name).join('、')+'），请选一位负责人'
  else if(ids.length&&m.unknown.length)issue='还提到了「'+m.unknown[0]+'」，没认出是谁，请确认负责人'
  else if(ids.length&&self)issue='既提到你自己又提到'+name(ids[0])+'，请选一位负责人'
  else if(!ids.length&&!self&&m.unknown.length)issue='没认出「'+m.unknown[0]+'」是谁。选一位同事，或在同事资料里加上这个称呼'
  else owner=self?'self':ids[0]||''
  const suggest=conflict&&(owner||w.due)?{owner,due:w.due}:null
  if(conflict){owner='';issue=issue||'看起来像变更或说明，先记下来。要派活可以在下面选人'}
  if(!issue&&m.projects.length>1)issue='提到了几个项目，请选一个'
  if(!issue&&w.issue)issue=w.issue
  const due=conflict||w.issue?'':w.due,latest=conflict?'':w.latest
  const project=m.projects.length===1?m.projects[0]:''
  const spans=[...m.spans,...w.hits.map(x=>[x.index,x.index+x.length])]
  const parts=[owner==='self'?'老板自己':name(owner),project?s.projects.find(p=>p.id===project).name:'',due?echo(due,d):''].filter(Boolean)
  return {owner,project,due,latest,issue,echo:due?echo(due,d):'',note:w.note,title:title(said,spans,given),said,people:ids,unknown:m.unknown,suggest,
   summary:parts.length?'已识别：'+parts.join(' · '):''}
 }
 function lessons(s,pid=''){
  const out=[]
  for(const t of s.tasks){
   if(!t.finished||pid&&t.project!==pid)continue
   const corrections=t.logs.filter(l=>l.action==='return'&&!l.undone)
   if(!corrections.length||!t.evidence)continue
   const change=corrections[0]
   out.push({id:t.id,project:t.project,title:t.title,reason:change.body,earlier:change.previous||'',result:t.evidence,on:t.finished,owner:t.owner})
  }
  return out.sort((a,b)=>b.on.localeCompare(a.on))
 }
 const clock=x=>{ok(x===undefined||x===''||typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x),'时间格式应为 14:05');return x||''}
 function voided(s){return s.voided||[]}
 // A rework that ends in acceptance leaves a "why it changed" note; tell the boss it was kept.
 function settledNote(t){
  const back=t.logs.filter(l=>l.action==='return'&&!l.undone).length
  return back?'已留下 1 条「上次为什么改」，项目经验里能看到，也会出现在待分派的复盘里':''
 }
 // more.phase: the first phase of this company's projects (domain.mjs knows it; this file stands alone).
 function apply(s,c,d,id,more={}){
  const panel=s.office||(s.office=memo(s))
  if(!panel.jots)panel.jots=[];if(!panel.later)panel.later={}
  let msg='',pid='',doc='',who='',settled=''
  const note=(t,body,action,m={})=>{
   t.logs.unshift({on:d,body,state:t.state,due:t.due,appt:t.appt,owner:t.owner,evidence:t.evidence,action,...m})
   delete panel.later[t.id]
  }
  const project=k=>{const z=get(s.projects,k);ok(!z.closed,'项目已经结束，请选择进行中的项目');return z}
  const staff=k=>{if(k==='self')return k;const v=get(s.people,k);ok(!v.left,'请选在岗员工');return v.id}
  if(c.type==='o-project'){
   const name=txt(c.name,65)
   ok(!s.projects.some(x=>x.name===name),'已经有同名项目，直接打开即可')
   s.projects.unshift({id,name,owner:'self',refs:[],closed:'',created:d,updated:d,type:'其他',size:null,phase:more.phase||'待开始',style:'',palette:'',brief:txt(c.brief||'',20000,true),next:'',art:s.projects.length%6})
   pid=id;msg='已建立「'+name+'」'
  }else if(c.type==='o-entry'){
   const body=txt(c.body,20000),owner=c.owner||'',due=date(c.due||'')
   if(c.project)pid=project(c.project).id
   if(owner==='self'&&!pid){
    // The boss's own to-do without a project lives with the notes and can be ticked off with o-tidy.
    panel.jots.unshift({id,project:'',body,on:d,closed:'',todo:true,due,title:c.title?txt(c.title,140):infer(s,body,d,{owner:'self'}).title||(body.length>60?body.slice(0,59)+'…':body)})
    doc='';msg='已加入我的待办'
   }else if(owner){
    ok(pid,'选择一个项目，或改为只记下来')
    const person=owner==='self'?null:get(s.people,owner);ok(!person?.left,'请选在岗员工')
    const auto=c.title?txt(c.title,140):infer(s,body,d,{owner}).title
    const title=auto||(body.length>100?body.slice(0,99)+'…':body)
    s.tasks.unshift({id,title,owner,project:pid,state:'待接单',assigned:d,description:body,said:body,finished:'',evidence:'',appt:'',due,sent:'',nudges:[],heard:c.heard&&date(c.heard)<d?c.heard:panel.jots.find(x=>x.id===c.jot&&x.body===body&&x.on<d)?.on||d,
     logs:[{on:d,body,state:'待接单',owner,due,appt:'',action:'capture'}]})
    who=owner;doc=id;msg=person?'已记到'+person.name+'名下，消息尚未发送':'已加入我的待办'
   }else{
    if(pid)s.notes.unshift({id,project:pid,body,source:'随手记',created:d})
    panel.jots.unshift({id,project:pid,body,on:d,closed:''})
    msg=pid?'已记入项目动态':'已存入随手记'
   }
   if(c.jot){
    const source=get(panel.jots,c.jot);ok(!source.closed&&owner,'原记录已处理，或尚未指定负责人')
    source.closed=d;source.link=id
    // The same to-do with another day is not a new one.
    if(source.todo&&owner==='self'&&!pid&&source.body===body)msg=due===source.due?'待办已更新':due?'改到 '+Number(due.slice(5,7))+'月'+Number(due.slice(8))+'日':'改成不限日期'
   }
  }else if(c.type==='o-tidy'){
   const entry=get(panel.jots,c.id);entry.closed=entry.closed?'':d
   msg=entry.todo?(entry.closed?'这条待办已办完':'已放回我的待办'):entry.closed?'已收起，原记录保留':'已重新显示'
  }else if(c.type==='o-restore'){
   const list=voided(s),i=list.findIndex(t=>t.id===c.id);ok(i>=0,'这件事不在已作废里')
   const t=list[i]
   project(t.project)
   const owner=c.owner?staff(c.owner):t.owner
   ok(owner==='self'||!get(s.people,owner).left,'原负责人已离岗，请选一位新的负责人')
   list.splice(i,1);delete t.voided
   if(owner!==t.owner){t.owner=owner;t.assigned=d}
   note(t,'恢复这件事','restore')
   s.tasks.unshift(t);doc=t.id;pid=t.project;who=t.owner;msg='已恢复，回到原来的进度'
  }else{
   const t=get(s.tasks,c.id)
   doc=t.id;pid=t.project;who=t.owner;project(pid)
   ok(!t.finished,'此事已经办完')
   if(c.type==='o-later'){
    if(c.reset){delete panel.later[doc];msg='已放回今天'}
    else{panel.later[doc]={until:add(d,1),step:t.logs.length};msg='明天再看，原截止日不变'}
    pid=''
   }else if(c.type==='o-mark-sent'){
    if(c.undo===true){t.sent='';t.sentTime='';msg='已改回还没发'}
    else{t.sent=d;t.sentTime=clock(c.time);msg='已记下：消息已发出'}
    pid=''
   }else if(c.type==='o-nudge'){
    ok(t.owner!=='self','自己的事不用催')
    t.nudges=[{on:d,time:clock(c.time)},...(t.nudges||[])].slice(0,20)
    if(!t.sent){t.sent=d;t.sentTime=clock(c.time)}
    msg='已记下：今天催过 '+t.nudges.filter(x=>x.on===d).length+' 次';pid=''
   }else if(c.type==='o-cancel'){
    const reason=txt(c.reason||'',300,true)
    const list=s.voided||(s.voided=[])
    s.tasks.splice(s.tasks.indexOf(t),1);delete panel.later[t.id]
    t.voided={on:d,reason}
    list.unshift(t);msg='已作废，可以在「已作废」里恢复'
   }else if(c.type==='o-edit'){
    // Title, request or project of an open task (what an assistant's 「改一件事」 proposal does once confirmed).
    const parts=[]
    if(c.title!==undefined){const v=txt(c.title,140);if(v!==t.title){parts.push('标题改为「'+v+'」');t.title=v}}
    if(c.body!==undefined){const v=txt(c.body,20000);if(v!==(t.description||'')){parts.push('要求已改');if(newDay(t.description||'',v,d))t.heard=d;t.description=v}}
    if(c.project!==undefined&&c.project!==t.project){const z=project(c.project);parts.push('改挂到「'+z.name+'」');t.project=z.id;pid=z.id}
    ok(parts.length,'标题、要求和项目都没有变')
    note(t,parts.join('，'),'edit');msg=parts.join('，')
   }else if(c.type==='o-assign'){
    ok(t.state!=='待验收','这件事等你验收，先验收或退回')
    const owner=c.owner===undefined||c.owner===''?t.owner:staff(c.owner),due=c.due===undefined?t.due:date(c.due)
    ok(owner!==t.owner||due!==t.due,'负责人和日期都没有变')
    const extra=txt(c.note||'',600,true),parts=[]
    if(owner!==t.owner){
     parts.push('改为'+(owner==='self'?'自己':get(s.people,owner).name)+'负责')
     t.owner=owner;t.assigned=d;t.state='待接单';t.evidence='';t.proof='';t.sent='';t.nudges=[]
    }
    if(due!==t.due){parts.push(due?'截止日改为'+Number(due.slice(5,7))+'月'+Number(due.slice(8))+'日':'取消截止日');t.due=due}
    note(t,extra||parts.join('，'),'reassign');who=t.owner
    msg=parts.join('，')+(owner!=='self'&&parts[0].startsWith('改为')?'，消息尚未发送':'')
   }else{
    let body='',action=''
    const prior={evidence:t.evidence,proof:t.proof||''}
    if(c.type==='o-approve'){
     ok(t.state==='待验收'&&t.evidence,'还没有可核对的交付记录')
     action='accept';body='已核对交付，验收通过';msg='验收通过，已记入项目和员工记录'
     t.finished=d;t.state='已完成';t.appt=''
     settled=settledNote(t)
    }else if(c.type==='o-return'){
     ok(t.state==='待验收'&&t.evidence,'只可退回待验收的结果')
     action='return';body=txt(c.body,900);msg='已记下修改要求，未发送消息'
     t.state='进行中';t.evidence='';t.proof=''
    }else if(c.type==='o-result'){
     ok(t.state!=='待验收','已有待验收记录')
     // A guessed field name used to pass silently and lose the file (blind test A-F14).
     ok(c.files===undefined&&c.attachments===undefined,'o-result 的附件写 file（上传后得到的 blob_ 编号）和 filename，一次一个；不认 files')
     action='submit'
     if(c.file){
      ok(typeof c.file==='string'&&/^blob_[a-zA-Z0-9_-]+$/.test(c.file),'附件尚未保存')
      const filename=txt(c.filename,250),kind=/\.(?:obj|blend|fbx|glb|skp|3dm)$/i.test(filename)?'模型':/\.(?:jpg|jpeg|webp|png)$/i.test(filename)?'效果图':/\.(?:dxf|dwg|pdf)$/i.test(filename)?'设计图':'材料'
      body=txt(c.body||'',20000,true)||'已提交 '+filename
      const previous=t.logs.find(l=>l.fileId&&!l.undone)?.fileId
      const prev=s.assets.find(a=>a.id===previous&&a.kind===kind&&!s.assets.some(r=>r.prev===a.id))
      const v=t.logs.filter(l=>l.fileId).length+1
      t.proof='file_'+id
      s.assets.unshift({id:t.proof,project:pid,art:project(pid).art,kind,colors:[],room:'交付记录',title:filename.slice(0,100),ver:String(v).padStart(2,'0'),body,avoid:'再次使用前，先核对尺寸、数量和条件是否一样。',rights:'内部复用',path:'',file:c.file,filename,created:d,prev:prev?.id||''})
      settled='交付文件已存进资料库，以后可以复用'
     }else{body=txt(c.body,20000);t.proof=''}
     t.evidence=body;t.state='待验收';msg='交付已记录，等待验收'
    }else if(c.type==='o-decide'){
     ok(t.owner==='self'&&t.state!=='待验收','请先核实负责人')
     action='decide';body=txt(c.body,20000);t.evidence=body;t.state='已完成';t.finished=d;t.appt='';msg='已记下决定，这件事已办完'
    }else if(c.type==='o-update'){
     action='update';body=txt(c.body,20000);t.state=c.blocked?'受阻':'进行中';msg='进展已更新'
    }else throw Error('不支持此操作')
    note(t,body,action,{decision:id,previous:prior.evidence,previousFile:prior.proof,...(action==='submit'&&t.proof?{fileId:t.proof}:{})})
   }
  }
  return {msg,pid,doc,who,settled}
 }
 // A project that stopped before it was finished, as an old list or a note writes it: 中止、取消、没中标、on hold… (D2).
 const stopWords=/中止|终止|取消|撤销|暂停|暂缓|停工|停止|搁置|未签|没签|未中标|没中标|未成交|没谈成|流标|废标|丢单|作废|放弃|黄了|黄掉|不做了|cancel|abort|\bhold\b|paus|suspend|terminat|\bhalt|\bdropped\b/i
 function stopped(text){const v=String(text||'').trim();return !!v&&stopWords.test(v)&&!/恢复|重启|复工|resum|restart|reopen/i.test(v)}
 return {summary,infer,when,newDay,echo,callNames,mentions,title,validLater,lessons,apply,memo,voided,stopped}
})()
