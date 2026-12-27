// Company records: profile, calendar, ledgers (台账), assistant roles and installed packs. Contract: docs/brain.md §3.
// Pure functions shared by the server (domain.mjs imports this file) and the page (build.mjs puts it in one script, before
// domain.mjs). That is why it has no imports and keeps every helper inside the closure.
export const Company=(()=>{
 const TYPES=['text','long','number','money','date','select','person','project','phone','check']
 const typeNames={text:'文字',long:'长文字',number:'数字',money:'金额',date:'日期',select:'单选',person:'人员',project:'项目',phone:'电话',check:'勾选'}
 const REPEATS=['','daily','weekly','biweekly','monthly','yearly']
 const PROFILE={industry:{name:'行业',max:60},about:{name:'公司介绍',max:1000},products:{name:'产品和服务',max:1000},customers:{name:'客户',max:1000},goals:{name:'目标',max:1000},address:{name:'地址',max:200},style:{name:'做事风格',max:1000}}
 const LISTS=['events','ledgers','entries','agents','packs']
 // Phases (阶段) of a project, order or event: the list for any trade, and the one every company had before trades had their own.
 const PHASES=['待开始','进行中','等确认','收尾'],DESIGN=['需求沟通','概念设计','设计深化','施工落地','软装进场','竣工验收']
 const PHASE={min:2,max:12,len:14}
 const CAP={ledgers:30,fields:24,options:40,entries:20000,events:2000,rows:500,agents:30,text:120,long:2000}
 // ---- Small helpers ----
 const ok=(p,text,field)=>{if(!p){const e=Error(text);if(field)e.field=field;throw e}}
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)
 const at=(o,k)=>typeof k==='string'&&own(o,k)?o[k]:undefined
 const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
 const blank=v=>v===undefined||v===null||v===''
 const list=(s,k)=>Array.isArray(s?.company?.[k])?s.company[k]:[]
 // Control characters and direction overrides can hide or reorder text on screen; they never belong in a record.
 // String() and Number() throw on some objects JSON can carry, such as {"toString":null}; these two never do.
 const word=v=>typeof v==='string'?v:v&&typeof v==='object'?JSON.stringify(v):v===undefined||v===null||typeof v==='symbol'?'':String(v)
 const num=v=>typeof v==='number'||typeof v==='string'?Number(v):NaN
 const tidy=v=>word(v).replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'')
 const flat=v=>tidy(v).replace(/\s+/g,' ').trim()
 const key=v=>tidy(v).normalize('NFKC').toLowerCase().replace(/\s+/g,'')
 const cut=(v,n)=>{const t=[...word(v)];return t.length>n?t.slice(0,n-1).join('')+'…':t.join('')}
 const shown=v=>cut(flat(v),30)
 // One line of text. Numbers and lists of words are accepted because spreadsheets and models send them.
 function text(v,max,label){
  if(blank(v))return ''
  if(Array.isArray(v)&&v.every(x=>['string','number'].includes(typeof x)))v=v.join('、')
  ok(['string','boolean'].includes(typeof v)||Number.isFinite(v),label+'写法不对')
  const t=flat(v);ok(t.length<=max,label+'最多 '+max+' 字，现在有 '+t.length+' 字');return t
 }
 function para(v,max,label){
  if(blank(v))return ''
  if(Array.isArray(v)&&v.every(x=>['string','number'].includes(typeof x)))v=v.join('\n')
  ok(['string','boolean'].includes(typeof v)||Number.isFinite(v),label+'写法不对')
  const t=tidy(v).trim();ok(t.length<=max,label+'最多 '+max+' 字，现在有 '+t.length+' 字');return t
 }
 const recordId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v)&&!(v in {})
 // ---- Days. Labels only, no time zones, so the arithmetic cannot be moved by daylight saving. ----
 const add=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+864e5*n).toISOString().slice(0,10)
 const isDay=v=>typeof v==='string'&&/^(?:19|20|21)\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&add(v,0)===v
 const days=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5)
 const dow=d=>new Date(d+'T00:00:00Z').getUTCDay()||7
 const ymd=(y,m,d)=>String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0')
 const monthEnd=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate()
 // Moves by whole months; the 31st becomes the last day of a shorter month.
 const months=(d,n,dd=+d.slice(8))=>{const k=+d.slice(0,4)*12+(+d.slice(5,7))-1+n,y=Math.floor(k/12),m=k%12+1;return ymd(y,m,Math.min(dd,monthEnd(y,m)))}
 const localDay=()=>{const n=new Date();return ymd(n.getFullYear(),n.getMonth()+1,n.getDate())}
 const week='一二三四五六日'
 const dayText=(x,day)=>(isDay(day)&&x.slice(0,4)!==day.slice(0,4)?+x.slice(0,4)+'年':'')+ +x.slice(5,7)+'月'+ +x.slice(8)+'日'
 // ---- Numbers as people write them: 1,200.5 · 1.2万 · 3万5 · 三万五 · 壹万贰仟元整 · (300) · -¥80 ----
 const UNITS=[['亿',1e8],['万',1e4],['千',1e3],['百',100],['十',10]]
 const DIGITS='零一二三四五六七八九'
 function spelled(t){
  if(/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(t))return Number(t)
  if(/^[零一二三四五六七八九]+$/.test(t))return Number([...t].map(x=>DIGITS.indexOf(x)).join(''))
  for(const [unit,size] of UNITS){
   const i=t.indexOf(unit);if(i<0)continue
   const left=t.slice(0,i),rest=t.slice(i+1),right=rest.replace(/^零/,'')
   const a=left?spelled(left):size===10?1:NaN
   let b=right?spelled(right):0
   // 三万五 is 35000 and 一百二 is 120; 三万零五 is 30005.
   if(size>10&&right===rest&&/^[1-9一二三四五六七八九]$/.test(right))b=Number.isInteger(a)?b*size/10:NaN
   return b<size?a*size+b:NaN
  }
  return NaN
 }
 const formal={'〇':'零','两':'二','壹':'一','贰':'二','叁':'三','肆':'四','伍':'五','陆':'六','柒':'七','捌':'八','玖':'九','拾':'十','佰':'百','仟':'千','萬':'万','億':'亿',w:'万',W:'万',k:'千',K:'千'}
 const spell=t=>spelled(t.replace(/[〇两壹贰叁肆伍陆柒捌玖拾佰仟萬億wWkK]/g,x=>formal[x]))
 // NaN means 「not understood」. Commas must sit where thousands (or 万) go, so 「3,5」 is refused instead of becoming 35.
 function readNumber(v,money=false){
  if(typeof v==='number')return Number.isFinite(v)?v:NaN
  if(typeof v!=='string')return NaN
  let t=tidy(v).normalize('NFKC').replace(/[\s_]/g,''),sign=1
  if(!t||t.length>40)return NaN
  const brackets=/^\((.+)\)$/.exec(t);if(brackets){t=brackets[1];sign=-1}
  // One sign, before or after the currency: -¥80 and ¥-80, but not --80.
  const m0=(money?/^([-−–—负+])?(?:人民币|RMB|CNY|¥)?([-−–—负+])?/i:/^([-−–—负+])?()/).exec(t)
  if(m0[1]&&m0[2]||brackets&&(m0[1]||m0[2]))return NaN
  if((m0[1]||m0[2]||'+')!=='+')sign=-1
  t=t.slice(m0[0].length)
  if(t.includes(',')){if(!/^(?:\d{1,3}(?:,\d{3})+|\d{1,4}(?:,\d{4})+)(?:\.\d+)?(?:[^\d,.][^,]*)?$/.test(t))return NaN;t=t.replace(/,/g,'')}
  if(!t)return NaN
  if(/^\d+(?:\.\d+)?e\+?\d{1,2}$/i.test(t))return sign*Number(t)
  if(!money)return sign*spell(t.replace(/%$/,''))
  // 12元5角8分 / 3块5
  t=t.replace(/(?:人民币|RMB|CNY)$/i,'').replace(/整$/,'')
  const m=/^(.+?)(?:元|块钱?|圆)(?:([\d零一二三四五六七八九])(?:角|毛)?)?(?:([\d一二三四五六七八九])分)?$/.exec(t)
  return sign*(m?spell(m[1])+(m[2]?spell(m[2])/10:0)+(m[3]?spell(m[3])/100:0):spell(t))
 }
 // ---- Dates as people write them ----
 const INT='(\\d{1,4}|[〇零一二两三四五六七八九十百廿]{1,5})'
 const int=t=>spell(t.replace(/^廿/,'二十'))
 const TAIL='(?:[T ]\\s*\\d{1,2}:\\d{2}.*|\\s*\\(?(?:周|星期)[一二三四五六日天]\\)?)?$'
 const fullDate=new RegExp('^(\\d{4}|\\d{2})\\s*([年\\-/.])\\s*(\\d{1,2})\\s*[月\\-/.]\\s*(\\d{1,2})\\s*[日号]?'+TAIL)
 const monthDay=new RegExp('^(去年|今年|明年|后年)?\\s*'+INT+'\\s*月\\s*'+INT+'\\s*[日号]?'+TAIL)
 const endOfMonth=new RegExp('^(去年|今年|明年|后年|\\d{4}\\s*年)?\\s*'+INT+'\\s*月(?:份)?(?:底|末)'+TAIL)
 const spanDate=new RegExp('^'+INT+'\\s*(天|日|个?周|个?星期|个?礼拜|个月|年)\\s*(?:之|以)?(后|前)$')
 const inMonth=new RegExp('^(上|本|这|下)个?月\\s*'+INT+'\\s*[日号]$')
 const onlyDay=new RegExp('^'+INT+'\\s*[日号]$')
 const near=(all,day)=>all.filter(Boolean).reduce((a,b)=>!a||Math.abs(days(day,b))<=Math.abs(days(day,a))?b:a,'')
 // '' means 「not understood」. `lean` decides a date without a year: 'ahead' (deadlines, appointments) takes the coming one
 // unless it passed within about a month (then it is overdue, not next year's); 'near' takes the closest one.
 function readDay(v,day,lean='near'){
  if(!isDay(day))day=localDay()
  if(typeof v==='number')v=String(v)
  if(typeof v!=='string')return ''
  const t=tidy(v).normalize('NFKC').trim(),y0=+day.slice(0,4),real=(y,m,d)=>{const x=ymd(y,m,d);return isDay(x)?x:''}
  if(!t||t.length>40)return ''
  let m
  if((m=fullDate.exec(t))){
   const y=+m[1]
   if(m[1].length===2&&m[2]!=='年'&&y<=12)return '' // 12-5-6: no way to tell which part is the year
   return real(m[1].length===4?y:y<70?2000+y:1900+y,+m[3],+m[4])
  }
  if((m=/^(\d{4})(\d\d)(\d\d)$/.exec(t)))return real(+m[1],+m[2],+m[3])
  // A date cell that lost its format arrives as the spreadsheet day number (46382 = 2026-12-26).
  if(/^\d{5}(?:\.\d+)?$/.test(t))return +t>=20000&&+t<80000?add('1899-12-30',Math.floor(+t)):''
  const coming=(mo,dd)=>{
   const all=[y0-1,y0,y0+1].map(y=>real(y,mo,dd)).filter(Boolean)
   return lean==='ahead'&&all.find(x=>days(day,x)>=-35&&days(day,x)<=330)||near(all,day)
  }
  if((m=monthDay.exec(t)))return m[1]?real(y0+['去年','今年','明年','后年'].indexOf(m[1])-1,int(m[2]),int(m[3])):coming(int(m[2]),int(m[3]))
  if((m=/^(\d{1,2})[\/.\-](\d{1,2})$/.exec(t)))return coming(+m[1],+m[2])
  if((m=endOfMonth.exec(t))){
   const mo=int(m[2]),last=y=>mo>=1&&mo<=12?months(ymd(y,mo,1),0,31):''
   if(m[1])return last(/^\d/.test(m[1])?parseInt(m[1]):y0+['去年','今年','明年','后年'].indexOf(m[1])-1)
   const all=[y0-1,y0,y0+1].map(last).filter(Boolean)
   return lean==='ahead'&&all.find(x=>days(day,x)>=-35&&days(day,x)<=330)||near(all,day)
  }
  const word={大前天:-3,前天:-2,昨天:-1,昨日:-1,今天:0,今日:0,明天:1,明日:1,后天:2,大后天:3}
  if(own(word,t))return add(day,word[t])
  if((m=/^半(个月|年)(?:之|以)?(后|前)$/.exec(t))){const n=m[2]==='后'?1:-1;return m[1]==='年'?months(day,6*n):add(day,15*n)}
  if((m=spanDate.exec(t))){
   const n=int(m[1])*(m[3]==='后'?1:-1);if(!Number.isInteger(n)||Math.abs(n)>3660)return ''
   const x=m[2]==='年'?(Math.abs(n)<=100?months(day,12*n):''):m[2]==='个月'?(Math.abs(n)<=1200?months(day,n):''):add(day,/天|日/.test(m[2])?n:7*n)
   return isDay(x)?x:''
  }
  if((m=/^(上上|上|本|这|下下|下)?个?(?:周|星期|礼拜)([一二三四五六日天1-7])$/.exec(t))){
   const want=m[2]==='天'?7:/\d/.test(m[2])?+m[2]:week.indexOf(m[2])+1,gap=want-dow(day)
   return add(day,m[1]?gap+{上上:-14,上:-7,本:0,这:0,下:7,下下:14}[m[1]]:lean==='ahead'&&gap<0?gap+7:gap)
  }
  const part={上:-1,本:0,这:0,下:1}
  if((m=inMonth.exec(t))){const x=months(day,part[m[1]],1);return real(+x.slice(0,4),+x.slice(5,7),int(m[2]))}
  if((m=/^(上|本|这|下)?个?月(?:底|末)$/.exec(t)))return months(day,part[m[1]]||0,31)
  if((m=/^(去|今|明|后)?年?年(?:底|末)$/.exec(t)))return ymd(y0+({去:-1,明:1,后:2}[m[1]]||0),12,31)
  if((m=onlyDay.exec(t))){
   const all=[-1,0,1].map(n=>{const x=months(day,n,1);return real(+x.slice(0,4),+x.slice(5,7),int(m[1]))})
   return lean==='ahead'?all.find(x=>x&&x>=day)||'':near(all,day)
  }
  return ''
 }
 // Clock time → 'HH:MM', '' when empty, null when not understood. 「3点」 alone could be either half of the day: not guessed.
 function readClock(v){
  if(blank(v)||typeof v==='string'&&!v.trim())return ''
  if(typeof v!=='string')return null
  const t=tidy(v).normalize('NFKC').replace(/\s+/g,'')
  let h,min=0,m
  if((m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t))){h=+m[1];min=+m[2]}
  else if((m=/^(\d{1,2})(?::(\d{2}))?([ap])m$/i.exec(t))){h=+m[1]%12+(/p/i.test(m[3])?12:0);min=+(m[2]||0);if(+m[1]>12)return null}
  else if((m=/^(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上)?(\d{1,2}|[零一二两三四五六七八九十]{1,3})(?::(\d{2})|[点时](?:(\d{1,2}|[零一二三四五六七八九十]{1,3})分?|(半)|([一三])刻|整|钟)?)$/.exec(t))){
   h=int(m[2]);min=m[3]?+m[3]:m[4]?int(m[4]):m[5]?30:m[6]?(m[6]==='一'?15:45):0
   if(!m[1]&&!m[3]&&h<9)return null
   if(/下午|傍晚|晚上/.test(m[1]||'')){if(h===12&&m[1]==='晚上')return null;if(h<12)h+=12}
   if(m[1]==='中午'&&h<4)h+=12
  }else return null
  if(h===24&&min===0)return '23:59'
  return h>=0&&h<24&&min>=0&&min<60?String(h).padStart(2,'0')+':'+String(min).padStart(2,'0'):null
 }
 const mins=t=>+t.slice(0,2)*60+ +t.slice(3)
 // ---- People and projects: known ones are stored by id, everyone else (a client's driver) as typed ----
 const SELF=['self','我','我自己','老板','老板自己','老板本人','本人']
 function personId(s,t){
  if(SELF.includes(t)||(Array.isArray(s?.selfAliases)?s.selfAliases:[]).includes(t))return 'self'
  const all=s?.people||[];if(all.some(p=>p.id===t))return t
  const hits=all.filter(p=>[p.name,p.nick,...(Array.isArray(p.aliases)?p.aliases:[])].some(n=>typeof n==='string'&&n.trim()&&key(n)===key(t)))
  const now=hits.filter(p=>!p.left),use=now.length?now:hits
  ok(use.length<2,'有 '+use.length+' 位同事都叫「'+shown(t)+'」，请写清是哪一位');return use[0]?.id||''
 }
 function projectId(s,t){
  const all=s?.projects||[];if(all.some(p=>p.id===t))return t
  const hits=all.filter(p=>key(p.name||'')===key(t)),now=hits.filter(p=>!p.closed),use=now.length?now:hits
  ok(use.length<2,'有 '+use.length+' 个项目都叫「'+shown(t)+'」，请写清是哪一个');return use[0]?.id||''
 }
 // Generated ids that no longer lead anywhere must not be shown to people as text.
 const gone=v=>/^i[0-9a-f]{8}-[0-9a-f]{4}-/.test(v)
 const personName=(s,v)=>v==='self'?'老板':(s?.people||[]).find(p=>p.id===v)?.name||(gone(v)?'（已删除的同事）':v)
 const projectName=(s,v)=>(s?.projects||[]).find(p=>p.id===v)?.name||(gone(v)?'（已删除的项目）':v)
 // ---- What kind of firm this is, and the phases its projects go through ----
 // Interior design and decoration: only there do floor area, style and materials belong to a project. 「服装设计」 is a design
 // trade of another kind, and 「装修材料批发」 sells goods.
 const otherDesign=/(?:服装|服饰|时装|面料|布料|家纺|鞋|箱包|玩具|文具|礼品|平面|网页|网站|软件|程序|系统|电路|芯片|电子|电器|机械|模具|工业|产品|包装|广告|品牌|标志|商标|logo|ui|交互|游戏|动画|动漫|影视|插画|视觉|珠宝|首饰|饰品|发型|美甲|课程|活动|婚礼|婚庆|花艺|印刷|图文)[^，。、,;；\s和与及兼店厅馆室房铺间展]{0,4}设计/gi
 // The last word says what a firm does: 「室内设计培训」 teaches, 「建筑机械租赁」 rents out, 「汽车装潢」 is about cars.
 const otherTrade=/(?:汽车|车身|车内|婚礼|婚庆|节日|圣诞|会场|气球|派对|宴会)[^，。、,;；\s店厅馆室房铺间]{0,4}(?:装饰|装潢|布置)|(?:培训|学校|教育|租赁|出租|劳务|招聘|清运|保洁|清洁|养护|苗木|苗圃|花卉|种植|食堂|餐饮|乐园|游乐|滑雪|滑冰|游泳|球馆|球场|健身|攀岩|机械|机具|设备)(?!.*(?:设计|装修|装潢|装饰|施工|工程))/
 const sellsGoods=/(?:批发|零售|经销|代理|贸易|商贸|门市|五金店|专卖|超市|材料店|建材店|材料|建材|用品|摆件|装饰画|装饰品)/
 const roomTrade=/设计|装修|装潢|装饰|室内|家装|工装(?:公司|工程)|软装|硬装|全屋定制|景观|园林|建筑/
 const isRoomTrade=v=>flat(v).split(/[，。、；,;/|\s和与及兼]+/).some(t=>{const rest=t.replace(otherDesign,'');return roomTrade.test(rest)&&!sellsGoods.test(rest)&&!otherTrade.test(rest)})
 // 需求沟通 used to be everybody's first phase, so it says nothing about the firm.
 const drawn=new Set(DESIGN.slice(1))
 // What the boss says his business is comes first, then the trade pack put in last. A firm that says neither is a design studio
 // when its projects are kept like one. One that says another trade needs more: its orders may carry a design phase only because
 // there was nothing else to pick.
 function designFirm(s){
  const says=s?.company?.profile?.industry||'',trade=list(s,'packs').find(p=>p?.id!=='base')?.id
  if(isRoomTrade(says)||trade==='decor')return true
  const other=!!(flat(says)||trade),styled=p=>!!p.style&&p.style!=='风格待整理'
  return (Array.isArray(s?.projects)?s.projects:[]).some(p=>other?drawn.has(p.phase)&&(p.size>0||styled(p)):drawn.has(p.phase)||p.size>0&&styled(p))
 }
 const goodPhases=v=>Array.isArray(v)&&v.length>=PHASE.min&&v.length<=PHASE.max&&v.every(x=>typeof x==='string'&&x&&x===flat(x)&&[...x].length<=PHASE.len)&&new Set(v.map(key)).size===v.length
 // What a project that is over is called: handed over in a design firm, finished everywhere else. For fixed words only.
 const ended=(s,text)=>designFirm(s)?text:text.replaceAll('交付','完成')
 const phasesOf=s=>[...(goodPhases(s?.company?.phases)?s.company.phases:designFirm(s)?DESIGN:PHASES)]
 // Typed as a list or as one line: 「接单、备货、发货」. Nothing at all means: go back to the usual ones.
 function shapePhases(v){
  const all=[...new Set((Array.isArray(v)?v:blank(v)?[]:word(v).split(/[、,，;；\n]+|→|->|—>/)).map(x=>text(x,PHASE.len,'阶段名称')).filter(Boolean))]
  if(!all.length)return null
  ok(all.length>=PHASE.min&&all.length<=PHASE.max,'阶段写 '+PHASE.min+' 到 '+PHASE.max+' 个，用顿号隔开','phases')
  ok(new Set(all.map(key)).size===all.length,'有两个阶段的名字一样，请改一个','phases')
  const over=all.find(x=>x==='已交付'||x==='已完成');ok(!over,'「'+over+'」会在结束以后自动标上，不用写进阶段','phases')
  return all
 }
 // ---- The company object. Missing parts are added, unknown newer parts are left alone, existing records keep every value. ----
 function fill(s){
  const c=plain(s.company)?s.company:(s.company={})
  if(c.schema===undefined)c.schema=1
  if(!plain(c.profile))c.profile={}
  for(const k of Object.keys(PROFILE))if(typeof c.profile[k]!=='string')c.profile[k]=''
  for(const k of LISTS){
   if(!Array.isArray(c[k]))c[k]=[]
   else if(!c[k].every(x=>plain(x)&&typeof x.id==='string'&&x.id))c[k]=c[k].filter(x=>plain(x)&&typeof x.id==='string'&&x.id)
  }
  for(const e of c.events)for(const k of ['who','skips'])if(!Array.isArray(e[k]))e[k]=[]
  // No list of phases means the usual ones (phasesOf); a list that cannot be used counts as none.
  if(c.phases!==undefined&&!goodPhases(c.phases)){delete c.phases;delete c.phasesPack}
  for(const l of c.ledgers){if(!Array.isArray(l.fields))l.fields=[];if(l.done===undefined)l.done=null}
  for(const e of c.entries)if(!plain(e.values))e.values={}
  return s
 }
 // Links inside the company data that must hold. Projects and people may be gone, a ledger may not.
 function broken(s){
  const ids=new Set(list(s,'ledgers').map(l=>l.id))
  return list(s,'entries').every(e=>ids.has(e.ledger))?'':'台账记录找不到所属台账'
 }
 // ---- Values ----
 const label=f=>'这一列「'+f.name+'」'
 // Dates in columns that look forward (到期日, 约定回款日) read 「1月5日」 as the coming one.
 const leanOf=f=>Number.isInteger(f.remind)||/到期|截止|期限|有效期|下次|下一次|约定|预计|计划|应付|应收|续|交货|交付|生日/.test(f.name||'')?'ahead':'near'
 const phoneOk=t=>/^[\d+()\-.,;\/、 *#转分机ext]+$/i.test(t)&&(t.match(/\d/g)||[]).length>=5
 const YES=['true','1','是','是的','对','有','已','yes','y','on','√','✓','✔','☑','已办','办完','完成','已完成','已做','好了']
 const NO=['false','0','否','不','不是','没','没有','无','未','no','n','off','×','✗','✘','x','☐','未办','没办','未完成','没完成','未做']
 // Loose input → the stored value. '' means the cell is empty (and stays out of the record).
 function normalize(s,f,value,day){
  if(blank(value)||typeof value==='string'&&!flat(value))return ''
  if(Array.isArray(value)&&value.length===1)value=value[0]
  const bad=hint=>{throw Error(label(f)+'看不懂「'+shown(value)+'」，'+hint)}
  switch(f.type){
  case 'long':return para(value,CAP.long,label(f))
  case 'number':case 'money':{
   const money=f.type==='money'
   if(money&&typeof value==='string'&&/[$€£]|美元|美金|欧元|港币|日元|USD|EUR|HKD/i.test(value))throw Error(label(f)+'按人民币记，「'+shown(value)+'」先换算成元再填')
   let n=readNumber(value,money)
   if(!Number.isFinite(n))bad(money?'写成 12000 或 1.2万 就行':'这里只填数字，单位写到列名或备注里')
   n=Math.round(n*(money?100:1e6))/(money?100:1e6)
   ok(Math.abs(n)<=1e12,label(f)+'的数目太大了，请核对「'+shown(value)+'」')
   return n===0?0:n
  }
  case 'date':return readDay(value,day,leanOf(f))||bad('日期写成 2026-12-27 这样')
  case 'select':{
   const text=key(typeof value==='object'?JSON.stringify(value):value),starts=(f.options||[]).filter(x=>key(x).length>1&&text.startsWith(key(x)))
   // 「客户王先生」 for 客户: the choice with more said after it. Only when one single choice begins that way.
   const hit=(f.options||[]).find(x=>key(x)===text)??(starts.length===1?starts[0]:undefined)
   ok(hit!==undefined,label(f)+'只能选：'+(f.options||[]).join('、')+'。没有「'+shown(value)+'」');return hit
  }
  case 'check':{
   if(typeof value==='boolean')return value
   const t=key(typeof value==='object'?'?':value)
   return YES.includes(t)?true:NO.includes(t)?false:bad('这里只填 是 或 否')
  }
  case 'person':{const t=text(value,CAP.text,label(f));return personId(s,t)||t}
  case 'project':{const t=text(value,CAP.text,label(f));return projectId(s,t)||t}
  case 'phone':{
   const t=typeof value==='object'?'':flat(value).normalize('NFKC')
   if(t.length>60||!phoneOk(t)||/\d\.\d+e/i.test(t))bad('请写电话号码');return t
  }
  default:return text(value,CAP.text,label(f))
  }
 }
 const moneyText=v=>{const [a,b]=Math.abs(v).toFixed(2).split('.');return (v<0?'-':'')+a.replace(/\B(?=(?:\d{3})+$)/g,',')+'.'+b}
 function display(s,f,v){
  if(blank(v))return ''
  if(f?.type==='money'&&typeof v==='number')return moneyText(v)
  if(f?.type==='check')return v===true?'是':'否'
  if(f?.type==='person')return personName(s,String(v))
  if(f?.type==='project')return projectName(s,String(v))
  return typeof v==='object'?JSON.stringify(v):String(v)
 }
 const cell=(e,f)=>own(e.values,f.key)?e.values[f.key]:''
 const see=(s,e,f)=>display(s,f,cell(e,f))
 // ---- What is still to come in or go out ----
 // 「已结金额」「已收」「已付」 next to an amount is the part that is settled. One ledger may hold both directions (a column
 // that offers 应收 and 应付), or its name says which one it is. Adding the two directions up would mean nothing.
 const SETTLED=/^已(?:经)?(?:结|收|付|还)(?:清|到)?(?:的?(?:金额|款|钱))?$/,cents=v=>Math.round(v*100)/100
 // 「欠款」 alone may be either way: then it is only 「还差」. So is a name with both words in it, and 「已付」, which can be the customer's.
 const wayOf=t=>{const i=/应收|该收|要收|欠我|客户欠/.test(t),o=/应付|该付|要付|(?:我|我们|咱|咱们|公司)欠|欠供应商|供应商欠/.test(t);return i===o?'':i?'in':'out'}
 const SIDE={应收:'in',要收:'in',该收:'in',收:'in',收款:'in',应付:'out',要付:'out',该付:'out',付:'out',付款:'out'},sided=f=>f.type==='select'&&['in','out'].every(w=>f.options?.some(o=>SIDE[o]===w))
 // What was paid comes off the whole amount, never off a unit price or a deposit. Without a whole amount nothing is worked out.
 const WHOLE=/总价|合计|总额|总计|应收|应付|金额|货款/,PART=/单价|每|定金|订金|押金|运费|成本|进价|保修/
 function moneyOf(l){
  const m=(l?.fields||[]).filter(f=>f.type==='money'),paid=m.find(f=>SETTLED.test(f.name)),rest=m.filter(f=>f!==paid),side=(l?.fields||[]).find(sided)||null
  if(!paid||!rest.length)return {all:m[0]||null,paid:null,side}
  const all=rest.find(f=>WHOLE.test(f.name)&&!PART.test(f.name))||rest.find(f=>!PART.test(f.name));return all?{all,paid,side}:{all:rest[0],paid:null,side}
 }
 // 「已签收」 closes the order and not the bill.
 const SHIPPED=/在路上|签收|发货|出货|交货|到货|送达/
 // {whole, got, left, way:'in'|'out'|'', mixed} for one record; null when it says no amount.
 function owing(l,e){
  const {all,paid,side}=moneyOf(l),whole=all?cell(e,all):'';if(typeof whole!=='number')return null
  const got=paid&&typeof cell(e,paid)==='number'?cell(e,paid):0
  return {whole,got,left:cents(Math.max(0,whole-got)),way:side?SIDE[cell(e,side)]||'':wayOf(l.name)||wayOf(all.name)||(paid&&/^已(?:经)?收/.test(paid.name)?'in':''),mixed:!!side}
 }
 // The open records of a ledger together. null: this ledger has nothing to subtract or to keep apart, its plain sum is right.
 function owed(l,rows){
  const {paid,side}=moneyOf(l);if(!paid&&!side)return null
  const out={in:0,out:0,other:0,count:0}
  for(const e of rows){const done=isDone(l,e),o=e.archived||done&&!(paid&&SHIPPED.test(e.values[l.done.field]))?null:owing(l,e);if(!o||done&&!o.left)continue;out.count++;out[o.way||'other']=cents(out[o.way||'other']+o.left)}
  return out
 }
 const owedText=o=>[o.in?'还要收 '+moneyText(o.in)+' 元':'',o.out?'还要付 '+moneyText(o.out)+' 元':'',o.other?'还差 '+moneyText(o.other)+' 元':''].filter(Boolean).join('，')||'都结清了'
 // Does a stored value still suit its column? (Used before an undo puts an old value back.)
 const fits=(f,v)=>f.type==='number'||f.type==='money'?typeof v==='number':f.type==='check'?typeof v==='boolean':f.type==='date'?isDay(v):f.type==='select'?(f.options||[]).includes(v):typeof v==='string'
 // ---- Ledgers and entries ----
 function ledger(s,ref){
  if(typeof ref!=='string'||!ref.trim())return null
  const all=list(s,'ledgers'),byId=all.find(l=>l.id===ref);if(byId)return byId
  const want=key(ref),bare=want.replace(/台账$/,'')||want
  const exact=all.find(l=>key(l.name)===want)||all.find(l=>key(l.name)===bare)
  if(exact)return exact
  const part=all.filter(l=>key(l.name).includes(bare)||bare.includes(key(l.name)))
  return part.length===1?part[0]:null
 }
 function needLedger(s,ref){
  const l=ledger(s,ref);if(l)return l
  const all=list(s,'ledgers')
  ok(!blank(ref),'请说明是哪个台账')
  throw Error(all.length?'没有找到台账「'+shown(ref)+'」，现有：'+all.map(x=>x.name).join('、'):'还没有建台账')
 }
 const entry=(s,id)=>list(s,'entries').find(e=>e.id===id)||null
 function needEntry(s,id){const e=entry(s,id);ok(e,'这条台账记录找不到了，请刷新后查看');return e}
 // Lists show a column with its choices behind it, 「状态（未收/已收）」; written back like that it still means the column.
 // Any other bracket is part of the name: 「电话（备用）」 is not 「电话」, and 「报价（去年）」 is not this year's.
 const listed=(f,name)=>{
  const t=key(name),own=key(f.name);if(!t.startsWith(own))return false
  const m=/^\s*[（(](.*)[）)]\s*$/.exec(t.slice(own.length));if(!m)return false
  const all=(f.options||[]).map(key);return f.type==='money'&&/^(?:元|块|人民币|rmb|¥|￥)$/.test(m[1])||all.length>0&&(m[1]===all.join('/')||m[1].split(/[\/、,，]/).every(o=>all.includes(o.trim())))
 }
 const column=(l,name)=>blank(name)?undefined:l.fields.find(f=>f.key===name)||l.fields.find(f=>key(f.name)===key(name))||typeof name==='string'&&l.fields.find(f=>listed(f,name))||undefined
 function needColumn(l,name){ok(!blank(name),'请写清是台账「'+l.name+'」的哪一列');const f=column(l,name);ok(f,'台账「'+l.name+'」没有「'+shown(name)+'」这一列，现有：'+l.fields.map(x=>x.name).join('、'));return f}
 const isDone=(l,e)=>!!l?.done&&own(e.values,l.done.field)&&(l.done.values||[]).includes(e.values[l.done.field])
 // What people would call this record. A project or person alone is not enough (three payments of one project), so the next text is added.
 function naming(s,l,e){
  const words=l?l.fields.filter(f=>['text','project','person'].includes(f.type)&&see(s,e,f)):[],used=words.slice(0,words[0]&&words[0].type!=='text'?words.findIndex(f=>f.type==='text')+1||1:1)
  const pick=used.length?[used[0],...(used.length>1?[used.at(-1)]:[])]:(l?.fields||[]).filter(f=>see(s,e,f)).slice(0,1)
  // 「货款」 alone does not say whose: where money is owed the other side comes first.
  const party=l&&moneyOf(l).side?words.find(f=>/^(?:对方|客户|供应商|往来单位|单位)/.test(f.name)):null
  if(party&&!pick.includes(party))pick.unshift(party)
  return {title:pick.map(f=>cut(flat(see(s,e,f)),40)).join(' ')||(l?.name||'台账')+'记录',keys:pick.map(f=>f.key)}
 }
 const entryTitle=(s,e)=>e?naming(s,list(s,'ledgers').find(l=>l.id===e.ledger),e).title:''
 const withUnit=(f,t)=>f.type==='money'?t+' 元':t
 const facts=(s,l,e,skip=[])=>l.fields.filter(f=>!skip.includes(f.key)&&f.type!=='long'&&see(s,e,f)).slice(0,3).map(f=>f.name+' '+withUnit(f,cut(see(s,e,f),30))).join('、')
 // ---- Calendar ----
 // The 31st and 29 February fall on the last day of shorter months: 「每月31号交租」 must not vanish in February.
 function occurrences(e,from,to){
  if(!e||!isDay(e.on)||!isDay(from)||!isDay(to))return []
  const first=from>e.on?from:e.on,last=e.repeat&&isDay(e.until)&&e.until<to?e.until:to,skips=new Set(Array.isArray(e.skips)?e.skips:[]),out=[]
  const put=v=>{if(v>=first&&v<=last&&!skips.has(v))out.push(v)}
  const step={daily:1,weekly:7,biweekly:14}[e.repeat],jump={monthly:1,yearly:12}[e.repeat]
  if(first>last)return out
  if(step)for(let v=add(e.on,Math.ceil(days(e.on,first)/step)*step);v<=last;v=add(v,step))put(v)
  else if(jump){
   const apart=(+first.slice(0,4)- +e.on.slice(0,4))*12+(+first.slice(5,7)- +e.on.slice(5,7))
   for(let n=Math.max(0,Math.floor(apart/jump)*jump);;n+=jump){const v=months(e.on,n);if(v>last)break;put(v)}
  }else put(e.on)
  return out
 }
 const doneOn=(e,on)=>e.status==='done'||Array.isArray(e.dones)&&e.dones.includes(on)
 const clock=e=>e.start?e.start+(e.end?'-'+e.end:''):''
 const repeatText=e=>({daily:'每天',weekly:'每周'+week[dow(e.on)-1],biweekly:'每两周的周'+week[dow(e.on)-1],monthly:'每月'+ +e.on.slice(8)+'号',yearly:'每年'+dayText(e.on)})[e.repeat]||''
 // 「12月27日 15:00 和张总看场地」 or 「每周一 09:30 例会，从1月4日起」
 const whenText=(e,day,on='')=>(e.repeat&&!on?repeatText(e):dayText(on||e.on,day))+(clock(e)?' '+clock(e):'')
 function describe(e,day,on=''){
  return whenText(e,day,on)+' '+e.title+(e.repeat&&!on?'，从'+dayText(e.on,day)+'起'+(e.until?'到'+dayText(e.until,day)+'为止':''):'')
 }
 // Minutes taken on one day. No end: an hour. Past midnight: to the end of the day.
 const taken=e=>{const a=mins(e.start),b=e.end?mins(e.end):a+60;return [a,e.end&&b<=a?1440:b]}
 function conflicts(s,{on,start,end='',id=''}={}){
  if(!isDay(on)||!start||readClock(start)!==start||end&&readClock(end)!==end)return []
  const [a,b]=taken({start,end})
  return list(s,'events').filter(e=>{
   if(e.id===id||!e.start||e.status==='cancelled'||!occurrences(e,on,on).length)return false
   const [x,y]=taken(e);return a<y&&x<b
  })
 }
 const KINDS=['event','task','work','todo','entry']
 // Everything with a day, from every part of the workbench. `day` (today) only decides what is late.
 function agenda(s,from,to,day=localDay()){
  ok(isDay(from)&&isDay(to)&&from<=to,'日期范围不对')
  if(days(from,to)>800)to=add(from,800)
  const map=new Map(),within=d=>isDay(d)&&d>=from&&d<=to
  const put=(date,x)=>{if(!map.has(date))map.set(date,[]);map.get(date).push({ref:x.kind+':'+x.id,start:'',end:'',place:'',who:[],project:'',projectName:'',status:'',late:false,note:'',...x})}
  const place=id=>({project:id||'',projectName:id?projectName(s,id):''}),named=id=>id?[personName(s,id)]:[]
  for(const e of list(s,'events'))if(e.status!=='cancelled')for(const on of occurrences(e,from,to))
   put(on,{kind:'event',id:e.id,title:e.title,start:e.start||'',end:e.end||'',place:e.place||'',who:[...e.who||[]],...place(e.project),status:doneOn(e,on)?'done':e.status||'',note:e.note||''})
  const undated=new Set()
  for(const t of s?.tasks||[]){
   if(t.finished)continue
   if(!t.due)undated.add(t.id)
   const x={kind:'task',id:t.id,title:t.title,who:named(t.owner),...place(t.project),status:t.state}
   if(within(t.due))put(t.due,{...x,late:t.due<day,note:t.due===t.appt?'截止，也是约好的日子':'截止'})
   if(t.appt!==t.due&&within(t.appt))put(t.appt,{...x,note:'约好的日子'})
  }
  // A 派活单 made from a task is that task; it only stands for itself when the task has no date.
  for(const w of s?.dispatch?.work||[])if(['waiting','review','blocked'].includes(w.status)&&(!w.task||undated.has(w.task))&&within(w.due))
   put(w.due,{kind:'work',id:w.id,title:w.title,who:w.owner?named(w.owner):w.wait?.who?[w.wait.who]:[],...place(w.project),status:w.status==='review'?'待验收':w.status==='blocked'?'受阻':w.wait?'等对方':'等交回',late:w.due<day,note:'截止'})
  for(const j of s?.office?.jots||[])if(j.todo&&!j.closed&&within(j.due))put(j.due,{kind:'todo',id:j.id,title:j.title||cut(flat(j.body||''),60),...place(j.project),status:'待办',late:j.due<day,note:j.title&&j.body!==j.title?j.body||'':''})
  eachDue(s,(l,e,f,date)=>{
   const early=add(date,-f.remind),on=within(date)?date:within(early)?early:'';if(!on)return
   const pf=l.fields.find(x=>x.type==='project'&&cell(e,x)),wf=l.fields.find(x=>x.type==='person'&&cell(e,x)),df=l.done&&l.fields.find(x=>x.key===l.done.field)
   put(on,{kind:'entry',id:e.id,title:entryTitle(s,e),who:wf?[see(s,e,wf)]:[],...(pf?place(cell(e,pf)):{}),status:df?see(s,e,df):'',late:date<day,note:l.name+' · '+f.name+(on===date?'':' '+dayText(date,on)+'，提前 '+f.remind+' 天提醒')})
  })
  return [...map].sort((a,b)=>a[0]<b[0]?-1:1).map(([date,items])=>({date,items:items.sort((a,b)=>a.start.localeCompare(b.start)||KINDS.indexOf(a.kind)-KINDS.indexOf(b.kind))}))
 }
 // Calls fn(ledger, entry, field, date) for every live date somebody asked to be reminded of.
 function eachDue(s,fn){
  const watch=new Map()
  for(const l of list(s,'ledgers')){const f=l.fields.filter(x=>x.type==='date'&&Number.isInteger(x.remind));if(f.length)watch.set(l.id,[l,f])}
  if(!watch.size)return
  for(const e of list(s,'entries')){
   const w=e.archived?null:watch.get(e.ledger);if(!w||isDone(w[0],e))continue
   for(const f of w[1]){const date=cell(e,f);if(isDay(date))fn(w[0],e,f,date)}
  }
 }
 const gapText=n=>n<0?'已过 '+-n+' 天':n===0?'就是今天':'还有 '+n+' 天'
 // Reminders that are due. `ahead` looks further than each column's own 提前提醒, never less far. `once`: a record with two
 // dates is one matter, told by its more urgent date. `short` fits into one line and never loses the amount.
 function alerts(s,day,{ahead=0,once=false}={}){
  const far=Math.max(0,Math.min(3660,Math.floor(num(ahead)||0))),out=[]
  if(!isDay(day))day=localDay()
  const row=x=>out.push({...x,level:x.days<0?'late':x.days===0?'today':'soon'})
  eachDue(s,(l,e,f,date)=>{
   const n=days(day,date);if(n>Math.max(f.remind,far))return
   const title=entryTitle(s,e),o=owing(l,e),m=l.fields.find(x=>x.type==='money'&&cell(e,x)!=='')
   const way=o?.mixed?{in:'要收，',out:'要付，'}[o.way]||'':'',sum=o?way+(o.got?'还差 '+moneyText(o.left)+' 元，一共 '+moneyText(o.whole)+' 元':moneyText(o.whole)+' 元'):m?see(s,e,m)+' 元':''
   const tell=(t,sum)=>l.name+'「'+t+'」'+gapText(n)+'（'+f.name+' '+dayText(date,day)+(sum?'，'+sum:'')+'）'
   row({ref:'entry:'+e.id,kind:'entry',ledger:l.id,ledgerName:l.name,title,field:f.name,date,days:n,plain:tell(title),text:tell(title,sum),short:tell(cut(title,20),sum)})
  })
  for(const e of list(s,'events')){
   if(!Number.isInteger(e.remind)||e.status)continue
   const on=occurrences(e,day,add(day,Math.max(e.remind,far))).find(x=>!doneOn(e,x));if(!on)continue
   const n=days(day,on)
   row({ref:'event:'+e.id,kind:'event',ledger:'',ledgerName:'',title:e.title,field:'',date:on,days:n,text:'日程「'+e.title+'」'+gapText(n)+'（'+dayText(on,day)+(clock(e)?' '+clock(e):'')+'）',short:'日程「'+cut(e.title,20)+'」'+gapText(n)+'（'+dayText(on,day)+(clock(e)?' '+clock(e):'')+'）'})
  }
  out.sort((a,b)=>a.days-b.days||a.text.localeCompare(b.text))
  const seen=new Set();return once?out.filter(x=>!seen.has(x.ref)&&seen.add(x.ref)):out
 }
 // ---- Reading a ledger ----
 // Every record also has these three; a real column with the same name wins.
 const EXTRA=[{key:'note',name:'备注',type:'long'},{key:'created',name:'记录日期',type:'date'},{key:'updated',name:'更新日期',type:'date'}]
 const OPS={'=':'=','==':'=','是':'=','!=':'!=','<>':'!=','≠':'!=','>':'>','>=':'>=','≥':'>=','<':'<','<=':'<=','≤':'<=',has:'has',contains:'has','包含':'has',empty:'empty','为空':'empty',filled:'filled','不为空':'filled'}
 const collator=typeof Intl==='object'?new Intl.Collator('zh-CN',{numeric:true}):null
 const compare=(a,b)=>collator?collator.compare(a,b):a<b?-1:a>b?1:0
 const total=cents
 function reader(l,name){
  const real=column(l,name);if(real)return {f:real,get:e=>cell(e,real)}
  const x=EXTRA.find(x=>x.key===name||key(x.name)===key(name??''));if(x)return {f:x,get:e=>e[x.key]??''}
  return {f:needColumn(l,name)}
 }
 function condition(s,l,w,day){
  ok(plain(w)&&!blank(w.field),'筛选条件写法不对')
  const {f,get}=reader(l,w.field),op=at(OPS,w.op??'=')
  ok(op,'筛选方式不认识「'+shown(w.op)+'」，可以用：= != > >= < <= has empty filled')
  if(op==='empty')return e=>blank(get(e))
  if(op==='filled')return e=>!blank(get(e))
  if(op==='has'){const want=key(w.value??'');return e=>key(display(s,f,get(e))).includes(want)}
  if(Array.isArray(w.value)){
   ok(op==='='||op==='!=','几个值一起比，只能用 = 或 !=')
   const any=w.value.map(value=>condition(s,l,{field:w.field,op:'=',value},day));return op==='='?e=>any.some(t=>t(e)):e=>!any.some(t=>t(e))
  }
  // 「2026-12」 stands for the whole month.
  const month=f.type==='date'&&typeof w.value==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(w.value.trim())?w.value.trim():''
  if(op==='='||op==='!='){
   const want=month||normalize(s,f,w.value,day),text=typeof want==='string'?key(display(s,f,want)):''
   const same=e=>{const v=get(e);return month?String(v).startsWith(month):f.type==='check'?(v===true)===(want===true):v===want||!!text&&typeof v==='string'&&key(display(s,f,v))===text}
   return op==='='?same:e=>!same(e)
  }
  ok(['number','money','date'].includes(f.type),label(f)+'不能比大小，只有数字、金额和日期可以')
  let want=month?(op==='>='||op==='<'?month+'-01':months(month+'-01',0,31)):normalize(s,f,w.value,day)
  ok(want!=='',label(f)+'要和什么比，还没写')
  return e=>{const v=get(e);return !blank(v)&&typeof v===typeof want&&(op==='>'?v>want:op==='>='?v>=want:op==='<'?v<want:v<=want)}
 }
 function table(s,ref,{where=[],q='',sort=null,group='',sum,archived=false,limit=50,offset=0,day=''}={}){
  const l=needLedger(s,ref),tests=(Array.isArray(where)?where:[where]).filter(Boolean).map(w=>condition(s,l,w,day))
  const words=typeof q==='string'?tidy(q).normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean).slice(0,12):[]
  if(words.length)tests.push(e=>{const hay=key(l.fields.map(f=>see(s,e,f)+(f.type==='money'?' '+cell(e,f):'')).join('\n')+'\n'+(e.note||''));return words.every(w=>hay.includes(w))})
  let hits=list(s,'entries').filter(e=>e.ledger===l.id&&(archived==='all'||!!e.archived===!!archived)&&tests.every(t=>t(e)))
  // Without `sum`, every money column is added up: that is what people look for first.
  const sums=(blank(sum)?l.fields.filter(f=>f.type==='money'):(Array.isArray(sum)?sum:[sum]).map(x=>needColumn(l,x)))
  for(const f of sums)ok(['money','number'].includes(f.type),label(f)+'不能合计，只有数字和金额可以')
  const addUp=rows=>Object.fromEntries(sums.map(f=>[f.key,total(rows.reduce((n,e)=>{const v=cell(e,f);return typeof v==='number'?n+v:n},0))]))
  if(sort&&!blank(sort.field)){
   const {f,get}=reader(l,sort.field),turn=word(sort.dir||'asc').toLowerCase()==='desc'?-1:1
   const rank=v=>f.type==='select'?(f.options||[]).indexOf(v):v,plainOrder=['number','money','date','select','check'].includes(f.type)
   const rows=hits.map(e=>{const v=get(e);return {e,none:blank(v),v:plainOrder?rank(v):display(s,f,v)}})
   // Empty cells go last in both directions.
   rows.sort((a,b)=>a.none||b.none?a.none-b.none:turn*(plainOrder?(a.v<b.v?-1:a.v>b.v?1:0):compare(a.v,b.v)));hits=rows.map(x=>x.e)
  }
  let groups=[]
  if(!blank(group)){
   const {f,get}=reader(l,group),map=new Map()
   // Dates are grouped by month.
   for(const e of hits){const v=get(e),k=blank(v)?'未填':f.type==='date'?String(v).slice(0,7):display(s,f,v);if(!map.has(k))map.set(k,[]);map.get(k).push(e)}
   groups=[...map].map(([k,rows])=>({key:k,count:rows.length,sums:addUp(rows)}))
   const order=f.type==='select'?f.options||[]:null
   groups.sort((a,b)=>(a.key==='未填')-(b.key==='未填')||(order?order.indexOf(a.key)-order.indexOf(b.key):f.type==='date'?compare(a.key,b.key):b.count-a.count||compare(a.key,b.key)))
  }
  const whole=(v,min,max,other)=>Number.isFinite(num(v))&&!blank(v)?Math.max(min,Math.min(max,Math.floor(num(v)))):other
  const skip=whole(offset,0,CAP.entries,0),size=whole(limit,0,CAP.entries,50)
  const rows=hits.slice(skip,skip+size).map(e=>({id:e.id,title:naming(s,l,e).title,values:{...e.values},shown:Object.fromEntries(l.fields.map(f=>[f.key,see(s,e,f)])),note:e.note||'',updated:e.updated||'',archived:!!e.archived,done:isDone(l,e)}))
  return {ledger:l,fields:l.fields,rows,total:hits.length,sums:addUp(hits),groups,owed:owed(l,hits)}
 }
 // A short overview. Sums are keyed by column NAME here (there is no column list next to them) and cover unfinished entries.
 function summary(s,day){
  if(!isDay(day))day=localDay()
  const profile=Object.fromEntries(Object.keys(PROFILE).map(k=>[k,typeof s?.company?.profile?.[k]==='string'?s.company.profile[k]:'']))
  const late=new Map();eachDue(s,(l,e,f,date)=>{if(date<day){if(!late.has(l.id))late.set(l.id,new Set());late.get(l.id).add(e.id)}})
  const rows=new Map(list(s,'ledgers').map(l=>[l.id,{id:l.id,name:l.name,count:0,open:0,late:late.get(l.id)?.size||0,sums:Object.fromEntries(l.fields.filter(f=>f.type==='money').map(f=>[f.name,0]))}])),byId=new Map(list(s,'ledgers').map(l=>[l.id,l]))
  for(const e of list(s,'entries')){
   const r=rows.get(e.ledger),l=byId.get(e.ledger);if(!r||e.archived)continue
   r.count++;if(isDone(l,e))continue
   r.open++;for(const f of l.fields)if(f.type==='money'){const v=cell(e,f);if(typeof v==='number')r.sums[f.name]=total(r.sums[f.name]+v)}
  }
  for(const [id,r] of rows){const o=owed(byId.get(id),list(s,'entries').filter(e=>e.ledger===id));if(o)r.owed=o}
  const ahead=agenda(s,day,add(day,6),day)
  return {profile,missing:Object.keys(PROFILE).filter(k=>!profile[k].trim()),ledgers:[...rows.values()],today:ahead.find(x=>x.date===day)?.items||[],week:ahead.reduce((n,x)=>n+x.items.length,0),agents:list(s,'agents').length}
 }
 // One search over events and every ledger, newest first.
 function lookup(s,q,{limit=20,day=''}={}){
  const words=typeof q==='string'?tidy(q).normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean).slice(0,12):[],out=[];if(!words.length)return out
  const hit=t=>{const hay=key(t);return words.every(w=>hay.includes(w))},byId=new Map(list(s,'ledgers').map(l=>[l.id,l]))
  for(const e of list(s,'events'))if(out.length<limit&&hit([e.title,e.place,(e.who||[]).join(' '),e.note,projectName(s,e.project||'')].join('\n')))out.push({ref:'event:'+e.id,kind:'event',id:e.id,title:e.title,ledger:'',ledgerName:'',archived:e.status==='cancelled',text:describe(e,day)})
  for(const e of list(s,'entries')){
   if(out.length>=limit)break
   const l=byId.get(e.ledger);if(!l||!hit(l.name+'\n'+l.fields.map(f=>see(s,e,f)).join('\n')+'\n'+(e.note||'')))continue
   const n=naming(s,l,e);out.push({ref:'entry:'+e.id,kind:'entry',id:e.id,title:n.title,ledger:l.id,ledgerName:l.name,archived:!!e.archived,text:l.name+'「'+n.title+'」'+facts(s,l,e,n.keys)})
  }
  return out
 }
 // ---- Shaping what a command brings ----
 const repeatWords={'不重复':'','每天':'daily','每日':'daily','每周':'weekly','每星期':'weekly','每两周':'biweekly','每2周':'biweekly','隔周':'biweekly','每月':'monthly','每个月':'monthly','每年':'yearly'}
 function remindOf(v,where){
  if(blank(v)||v===false)return ''
  const n=v===true?0:num(v);ok(Number.isInteger(n)&&n>=0&&n<=365,where+'提前几天提醒，写 0 到 365 的整数');return n
 }
 // `loose` is for calendars that come from elsewhere: long text is cut, an unknown project is left out.
 function shapeEvent(s,raw,old,day,loose=false){
  const has=k=>raw[k]!==undefined,line=(k,max,name)=>has(k)?text(loose?cut(flat(raw[k]??''),max):raw[k],max,name):old?.[k]||''
  const title=line('title',CAP.text,'标题');ok(title,'请写日程的标题','title')
  ok(!blank(raw.on)||old&&!has('on'),'请写日程是哪一天','on')
  const on=has('on')?readDay(raw.on,day,'ahead'):old.on;ok(on,'日期看不懂「'+shown(raw.on)+'」，写成 2026-12-27 这样','on')
  const time=(k,name)=>{if(!has(k))return old?.[k]||'';const v=readClock(raw[k]);ok(v!==null,name+'看不懂「'+shown(raw[k])+'」，写成 15:00 这样',k);return v}
  const start=time('start','开始时间');let end=time('end','结束时间')
  // Only the start moved: the event keeps its length.
  if(old?.start&&old.end&&has('start')&&!has('end')&&start!==old.start){const n=start?mins(start)+(mins(old.end)-mins(old.start)+1440)%1440:1440;end=n<1440?String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'):''}
  ok(start||!end,'有结束时间，也要写开始时间','start')
  if(end===start)end=''
  ok(!end||end>start||loose||start>='18:00'&&end<='08:00','结束时间 '+end+' 比开始时间 '+start+' 早，请核对','end')
  let who=old?.who||[]
  if(has('who')){
   ok(blank(raw.who)||typeof raw.who==='string'||Array.isArray(raw.who),'参加的人写成名字就行','who')
   who=[...new Set((Array.isArray(raw.who)?raw.who:word(raw.who||'').split(/[、,，;；/]+/)).map(x=>text(loose?cut(flat(x??''),40):x,40,'名字')).filter(Boolean).map(x=>personName(s,x)))]
   ok(who.length<=50,'一条日程最多写 50 个人','who')
  }
  let project=old?.project||''
  if(has('project')){const t=text(raw.project,CAP.text,'项目');project=t?projectId(s,t):'';ok(project||!t||loose,'没有找到项目「'+shown(t)+'」','project')}
  let repeat=old?.repeat||''
  if(has('repeat')){const t=blank(raw.repeat)?'':flat(raw.repeat);repeat=REPEATS.includes(t)?t:at(repeatWords,t);ok(repeat!==undefined,'重复方式只能是：每天、每周、每两周、每月、每年，或者不重复','repeat')}
  let until=has('until')?(blank(raw.until)?'':readDay(raw.until,day,'ahead')):old?.until||''
  ok(!has('until')||blank(raw.until)||until,'截止日期看不懂「'+shown(raw.until)+'」','until')
  if(!repeat)until=''
  ok(!until||until>=on,'重复的截止日期在开始之前，请核对','until')
  const e={id:old?.id||'',title,on,start,end,place:line('place',CAP.text,'地点'),who,project,note:has('note')?para(loose?cut(raw.note??'',CAP.long):raw.note,CAP.long,'备注'):old?.note||'',repeat,until,remind:has('remind')?remindOf(raw.remind,'日程'):old?.remind??'',
   status:old?.status||'',skips:has('skips')?[...new Set((Array.isArray(raw.skips)?raw.skips:[]).filter(isDay))].sort().slice(0,1000):old?.skips||[],...(old?.dones?.length?{dones:old.dones}:{}),source:has('source')?text(raw.source,80,'来源'):old?.source||'',uid:has('uid')?cut(flat(raw.uid??''),300):old?.uid||'',created:old?.created||day,updated:day}
  // A new rhythm makes the old exceptions meaningless.
  if(old&&(on!==old.on||repeat!==old.repeat)){e.skips=e.skips.filter(d=>occurrences({...e,skips:[]},d,d).length);if(e.dones)e.dones=e.dones.filter(d=>occurrences(e,d,d).length);if(!e.dones?.length)delete e.dones}
  return e
 }
 const sameRecord=(a,b)=>JSON.stringify({...a,updated:''})===JSON.stringify({...b,updated:''})
 // What the boss should know about the time that was just taken.
 function clash(s,e,day){
  if(!e.start||e.status)return ''
  for(const on of e.repeat?occurrences(e,e.on>day?e.on:day,add(e.on>day?e.on:day,60)):e.on>=day?[e.on]:[]){
   const all=conflicts(s,{on,start:e.start,end:e.end,id:e.id});if(!all.length)continue
   return (e.repeat?dayText(on,day):'这个时间')+'和「'+all[0].title+'」（'+clock(all[0])+'）撞上了'+(all.length>1?'，另外还有 '+(all.length-1)+' 件':'')
  }
  return ''
 }
 function shapeField(raw,old){
  if(typeof raw==='string')raw={name:raw}
  ok(plain(raw),'列的写法不对，至少写列名')
  const has=k=>raw[k]!==undefined,name=has('name')||!old?text(raw.name,30,'列名'):old.name;ok(name,'请写列名')
  const type=has('type')&&!blank(raw.type)?raw.type:old?.type||'text'
  ok(TYPES.includes(type),'列「'+name+'」的类型不对，可以选：'+TYPES.map(t=>typeNames[t]+' '+t).join('、'))
  const f={key:old?.key||'',name,type}
  if(type==='select'){
   const from=has('options')?raw.options:old?.options
   f.options=[...new Map((Array.isArray(from)?from:word(from??'').split(/[、,，;；/\n]+/)).map(x=>text(x,30,'选项')).filter(Boolean).map(x=>[key(x),x])).values()]
   ok(f.options.length,'单选列「'+name+'」要写上有哪些选项');ok(f.options.length<=CAP.options,'单选列「'+name+'」最多 '+CAP.options+' 个选项')
  }
  const remind=has('remind')?raw.remind:old?.type==='date'?old.remind:''
  if(!blank(remind)&&remind!==false){ok(type==='date','只有日期列能提醒，列「'+name+'」是'+typeNames[type]);f.remind=remindOf(remind,'列「'+name+'」')}
  if(has('required')?raw.required===true:old?.required)f.required=true
  return f
 }
 function giveKey(l,f,raw){
  const used=x=>l.fields.some(y=>y.key===x)
  if(typeof raw?.key==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(raw.key)&&!(raw.key in {})&&!used(raw.key))f.key=raw.key
  // Counted on the ledger, never reused: a key of a removed column could come back with an undo and land under a new one.
  else{do l.seq=(l.seq||0)+1;while(used('f'+l.seq));f.key='f'+l.seq}
  return f
 }
 function shapeDone(s,l,done){
  if(blank(done)||done===false)return null
  ok(plain(done),'什么算了结，写成哪一列等于什么')
  const f=needColumn(l,done.field);ok(['select','check','text'].includes(f.type),'什么算了结，要看单选或勾选的列，列「'+f.name+'」是'+typeNames[f.type])
  const from=blank(done.values)?(f.type==='check'?[true]:[]):Array.isArray(done.values)?done.values:[done.values]
  const values=[...new Set(from.map(v=>normalize(s,f,v)).filter(v=>v!==''))]
  ok(values.length,'请写清列「'+f.name+'」是什么的时候算了结');return {field:f.key,values}
 }
 const iconOf=v=>typeof v==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v.length<=40&&!(v in {})?v:''
 function nameLedger(s,v,self=''){
  const name=text(v,30,'台账名称');ok(name,'请写台账名称','name')
  ok(!list(s,'ledgers').some(l=>l.id!==self&&key(l.name)===key(name)),'已经有台账「'+name+'」了，直接往里面记就行','name');return name
 }
 function newLedger(s,raw,id,day,pack=''){
  const l={id,name:nameLedger(s,raw.name),icon:iconOf(raw.icon),about:text(raw.about,300,'台账说明'),fields:[],done:null,pack,created:day}
  ok(Array.isArray(raw.fields)&&raw.fields.length,'台账至少要有一列，请写上要记哪些内容');ok(raw.fields.length<=CAP.fields,'一个台账最多 '+CAP.fields+' 列')
  for(const x of raw.fields){
   const f=shapeField(x);ok(!l.fields.some(y=>key(y.name)===key(f.name)),'列「'+f.name+'」写了两次');l.fields.push(giveKey(l,f,x))
  }
  l.done=shapeDone(s,l,raw.done);return l
 }
 // An existing value in the terms of a changed column. Throws when it cannot be carried over.
 function convert(s,from,to,v,day){return normalize(s,to,['person','project','check'].includes(from.type)?display(s,from,v):v,day)}
 function editLedger(s,l,c,day){
  const was=JSON.stringify(l),old=new Map(l.fields.map(f=>[f.key,f])),mine=list(s,'entries').filter(e=>e.ledger===l.id)
  if(c.name!==undefined)l.name=nameLedger(s,c.name,l.id)
  if(c.icon!==undefined)l.icon=iconOf(c.icon)
  if(c.about!==undefined)l.about=text(c.about,300,'台账说明')
  const drop=new Set((Array.isArray(c.remove)?c.remove:blank(c.remove)?[]:[c.remove]).map(x=>needColumn(l,x).key)),named=[]
  if(c.fields!==undefined){
   ok(Array.isArray(c.fields),'列的写法不对')
   for(const raw of c.fields){
    const x=typeof raw==='string'?{name:raw}:raw;ok(plain(x),'列的写法不对，至少写列名')
    const hit=l.fields.find(f=>f.key===x.key&&old.has(f.key))||l.fields.find(f=>old.has(f.key)&&!blank(x.name)&&key(old.get(f.key).name)===key(x.name))
    ok(!hit||!named.includes(hit.key),'列「'+(hit?.name||'')+'」写了两次')
    if(hit&&x.remove===true){drop.add(hit.key);named.push(hit.key);continue}
    const f=shapeField(x,hit&&old.get(hit.key))
    if(hit)l.fields[l.fields.indexOf(hit)]=f;else l.fields.push(giveKey(l,f,x))
    named.push(f.key)
   }
  }
  for(const k of drop){
   const f=l.fields.find(x=>x.key===k),n=mine.filter(e=>own(e.values,k)).length
   ok(!n,label(f)+'还有 '+n+' 条记录在用，不能删。不想要了可以先清空，或者改个名字');l.fields=l.fields.filter(x=>x!==f)
  }
  ok(l.fields.length,'台账至少要有一列');ok(l.fields.length<=CAP.fields,'一个台账最多 '+CAP.fields+' 列')
  const names=new Set();for(const f of l.fields){ok(!names.has(key(f.name)),'列「'+f.name+'」重名了，请换一个名字');names.add(key(f.name))}
  // The whole list was sent: its order is the new order. Only some columns: the others stay where they are.
  if(named.length&&l.fields.every(f=>named.includes(f.key)))l.fields.sort((a,b)=>named.indexOf(a.key)-named.indexOf(b.key))
  for(const f of l.fields){
   const before=old.get(f.key);if(!before||before.type===f.type&&f.type!=='select')continue
   const failed=[]
   for(const e of mine){
    if(!own(e.values,f.key))continue
    try{const v=convert(s,before,f,e.values[f.key],day);if(v!==e.values[f.key])e.values[f.key]=v}catch{failed.push(display(s,before,e.values[f.key]))}
   }
   const some=[...new Set(failed)].slice(0,3).join('、')
   ok(!failed.length,before.type===f.type?label(f)+'的选项「'+some+'」还有 '+failed.length+' 条记录在用，请保留这个选项':label(f)+'改不成'+typeNames[f.type]+'，有 '+failed.length+' 条记录对不上，例如「'+cut(some,60)+'」')
  }
  if(c.done!==undefined)l.done=shapeDone(s,l,c.done)
  else if(l.done){
   const f=l.fields.find(x=>x.key===l.done.field),values=f?l.done.values.filter(v=>fits(f,v)):[]
   l.done=values.length&&['select','check','text'].includes(f.type)?{field:f.key,values}:null
  }
  ok(JSON.stringify(l)!==was,'和原来一样，没有要改的')
  const now=JSON.parse(was),said=[]
  if(now.name!==l.name)said.push('改名为「'+l.name+'」')
  const added=l.fields.filter(f=>!old.has(f.key)),gone=[...old.values()].filter(f=>drop.has(f.key)),renamed=l.fields.filter(f=>old.has(f.key)&&old.get(f.key).name!==f.name)
  if(added.length)said.push('加了'+added.map(f=>'「'+f.name+'」').join('')+(added.length>1?' '+added.length+' 列':'一列'))
  if(renamed.length)said.push(renamed.map(f=>'「'+old.get(f.key).name+'」改叫「'+f.name+'」').join('，'))
  if(gone.length)said.push('去掉了'+gone.map(f=>'「'+f.name+'」').join(''))
  const told=said.join('，');return '台账「'+now.name+'」'+(told?(told[0]==='「'?'里，':'')+told:'已更新')
 }
 // {values by key ('' = clear), note} from a row that may use column names, or an error naming every unknown column at once.
 function readRow(s,l,raw,day){
  ok(plain(raw),'内容写法不对，要写明每一列是什么')
  const set={},unknown=[];let note
  for(const k of Object.keys(raw)){
   const f=column(l,k)
   if(f){ok(!own(set,f.key),label(f)+'写了两次');set[f.key]=normalize(s,f,raw[k],day)}
   else if(['note','备注'].includes(key(k)))note=para(raw[k],CAP.long,'备注')
   else if(!blank(raw[k]))unknown.push(shown(k))
  }
  ok(!unknown.length,'台账「'+l.name+'」没有这些列：'+unknown.slice(0,6).join('、')+'。现有：'+l.fields.map(f=>f.name).join('、'));return {set,note}
 }
 // Writes the row into the entry and returns the keys that really changed.
 function put(e,set){
  const changed=[]
  for(const [k,v] of Object.entries(set)){
   if(v===''){if(own(e.values,k)){delete e.values[k];changed.push(k)}}
   else if(!own(e.values,k)||e.values[k]!==v){e.values[k]=v;changed.push(k)}
  }
  return changed
 }
 const missing=(l,e)=>l.fields.filter(f=>f.required&&!own(e.values,f.key)).map(f=>f.name)
 function room(s,n){ok(list(s,'entries').length+n<=CAP.entries,'台账记录最多存 '+CAP.entries+' 条，已经满了')}
 const names=(v,label,max,len)=>{
  const all=[...new Set((Array.isArray(v)?v:blank(v)?[]:word(v).split(/[、,，;；\s]+/)).map(x=>text(x,len,label)).filter(Boolean))]
  ok(all.length<=max,label+'最多 '+max+' 个');return all
 }
 function shapeAgent(s,raw,old,id){
  const has=k=>raw[k]!==undefined,name=has('name')||!old?text(raw.name,20,'岗位名称'):old.name;ok(name,'请写岗位名称','name')
  ok(!list(s,'agents').some(a=>a.id!==(old?.id||id)&&key(a.name)===key(name)),'已经有岗位助手「'+name+'」了','name')
  return {id:old?.id||id,name,role:has('role')?text(raw.role,CAP.text,'职责'):old?.role||'',brief:has('brief')?para(raw.brief,4000,'交代的话'):old?.brief||'',skills:has('skills')?names(raw.skills,'做法',30,80):old?.skills||[],tools:has('tools')?names(raw.tools,'工具',40,60):old?.tools||[],pack:has('pack')?text(raw.pack,60,'行业包'):old?.pack||'',paused:has('paused')?raw.paused===true:old?.paused||false}
 }
 // ---- Commands. `s` is the copy change() works on, so an error halfway leaves nothing behind. ----
 function installPack(s,c,day,id,lessons){
  const p=plain(c.pack)?c.pack:{id:c.pack||c.id},from=k=>Array.isArray(c[k])?c[k]:Array.isArray(p[k])?p[k]:[]
  ok(recordId(p.id),'行业包的标识不对')
  const co=s.company,pack={id:p.id,rev:c.rev??p.rev??1,name:text(c.name??p.name??p.id,40,'行业包名称'),on:day},before=co.packs.find(x=>x.id===pack.id)
  ok(['number','string'].includes(typeof pack.rev)&&String(pack.rev).length<=20,'行业包的版本不对')
  const fresh=[],grown=[],agents=[],inPack=(what,x,fn)=>{try{return fn()}catch(e){throw Error('行业包里的'+what+'「'+shown(x?.name??x?.title??'')+'」有问题：'+(/^[\u4e00-\u9fff「]/.test(e.message)?e.message:'写法不对'))}}
  for(const [i,raw] of from('ledgers').entries())inPack('台账',raw,()=>{
   ok(plain(raw),'写法不对')
   const slug=raw.id||raw.slug,had=co.ledgers.find(l=>l.id===slug)||co.ledgers.find(l=>key(l.name)===key(raw.name??''))
   if(!had){
    ok(co.ledgers.length<CAP.ledgers,'台账最多 '+CAP.ledgers+' 个，先整理一下')
    const l=newLedger(s,raw,recordId(slug)?slug:id+'_l'+i,day,pack.id);co.ledgers.splice(fresh.length,0,l);fresh.push(l);return
   }
   // Already there (this pack's older version, another pack's, or the boss's own): only what is missing is added.
   ok(blank(raw.fields)||Array.isArray(raw.fields),'列的写法不对')
   const extra=(raw.fields||[]).filter(f=>!column(had,f?.key)&&!column(had,f?.name??f)).slice(0,Math.max(0,CAP.fields-had.fields.length))
   for(const f of extra)had.fields.push(giveKey(had,shapeField(f),f))
   if(extra.length&&!fresh.includes(had))grown.push('「'+had.name+'」补了 '+extra.length+' 列')
   if(!had.done&&raw.done&&column(had,raw.done.field))try{had.done=shapeDone(s,had,raw.done)}catch{} // his own column with other options: leave it
  })
  for(const [i,raw] of from('agents').entries())inPack('岗位助手',raw,()=>{
   ok(plain(raw),'写法不对');const slug=raw.id||raw.slug
   if(co.agents.some(a=>a.id===slug||key(a.name)===key(raw.name??'')))return
   ok(co.agents.length<CAP.agents,'岗位助手最多 '+CAP.agents+' 个')
   const a=shapeAgent(s,{...raw,pack:pack.id},null,recordId(slug)?slug:id+'_a'+i);co.agents.splice(agents.length,0,a);agents.push(a)
  })
  const learned=from('lessons').length&&lessons?lessons(from('lessons'),pack):0
  // The trade's phases. The boss's own list stays (phasesPack is empty then), and a newer version of one pack leaves alone
  // what another pack brought after it.
  const steps=from('phases').length?inPack('阶段',{name:from('phases')[0]},()=>shapePhases(from('phases'))):null
  const moved=!!steps&&(!co.phases||(before?co.phasesPack===pack.id:!!co.phasesPack))&&JSON.stringify(steps)!==JSON.stringify(co.phases)
  if(moved){co.phases=steps;co.phasesPack=pack.id}
  if(!before)co.packs.unshift(pack);else if(before.rev!==pack.rev||before.name!==pack.name)Object.assign(before,pack)
  const got=[fresh.length&&'台账 '+fresh.length+' 个',agents.length&&'岗位助手 '+agents.length+' 个',learned&&'经验 '+learned+' 条',moved&&'阶段 '+steps.length+' 个'].filter(Boolean)
  return {msg:got.length||grown.length||!before?(before?'已更新行业包':'已装入行业包')+'「'+pack.name+'」'+(got.length?'：'+got.join('、'):''):'行业包「'+pack.name+'」已经装好，没有要补的内容',settled:grown.length?'已有的台账保留原来的内容，'+grown.join('，'):''}
 }
 // hooks.lessons(list,pack) → how many were added; domain.mjs supplies it because lessons belong to practice.mjs.
 // Changes one record and says what is different now; nothing said means nothing changed.
 function editEntry(s,c,day){
  const e=needEntry(s,c.id),l=needLedger(s,e.ledger)
  ok(blank(c.ledger)||ledger(s,c.ledger)===l,'这条记录在台账「'+l.name+'」里，不能直接换到别的台账')
  ok(!e.archived,'这条记录已经归档，先恢复再改')
  const was=structuredClone(e),read=c.values===undefined?{set:{}}:readRow(s,l,c.values,day),note=c.note!==undefined?para(c.note,CAP.long,'备注'):read.note
  const lost=l.fields.filter(f=>f.required&&read.set[f.key]==='');ok(!lost.length,'必须填的不能清空：'+lost.map(f=>f.name).join('、'))
  const wasDone=isDone(l,e),changed=put(e,read.set),noted=note!==undefined&&note!==e.note;if(noted)e.note=note
  ok(Object.keys(e.values).length,'不能全部清空，不要了可以归档');if(changed.length||noted)e.updated=day
  const said=changed.map(k=>l.fields.find(f=>f.key===k)).map(f=>f.type==='long'?f.name+'已更新':see(s,e,f)===''?f.name+'已清空':f.name+' '+(see(s,was,f)===''?'':cut(see(s,was,f),20)+' → ')+withUnit(f,cut(see(s,e,f),30)))
  if(noted)said.push('备注已更新')
  return {l,e,said,turned:isDone(l,e)!==wasDone}
 }
 function apply(s,c,day,id,via='',hooks={}){
  fill(s)
  const co=s.company,by=c.by===undefined?(via&&via!=='老板登记'?cut(flat(via),40):''):text(c.by,40,'记录人')
  let msg='',settled='',pid=''
  // The step shows up in the project's own history while that project is open.
  const link=k=>{if(!pid&&k&&(s.projects||[]).some(p=>p.id===k&&!p.closed))pid=k}
  const linkEntry=(l,e)=>{for(const f of l.fields)if(f.type==='project')link(cell(e,f))}
  const notes=(...all)=>{settled=all.filter(Boolean).join('；')}
  switch(c.type){
  case 'c-profile':{
   const set=c.set;ok(plain(set)&&Object.keys(set).length,'请写要改的公司档案')
   const said=[]
   for(const k of Object.keys(set)){
    if(k==='phases'){
     // Written by the boss: from now on no pack changes it. Emptied: back to the usual ones, and the next pack may set it.
     const v=shapePhases(set.phases);if(JSON.stringify(v)===JSON.stringify(co.phases??null))continue
     delete co.phasesPack;if(v)co.phases=v;else delete co.phases
     said.push('阶段（'+phasesOf(s).join('、')+'）');continue
    }
    ok(own(PROFILE,k),'公司档案没有「'+shown(k)+'」这一项，可以填：'+[...Object.values(PROFILE).map(x=>x.name),'阶段'].join('、'))
    const v=para(set[k],PROFILE[k].max,PROFILE[k].name);if(v!==co.profile[k]){co.profile[k]=v;said.push(PROFILE[k].name)}
   }
   ok(said.length,'和原来一样，没有要改的');msg='公司档案已更新：'+said.join('、');break
  }
  case 'c-event':{
   const old=c.id?co.events.find(e=>e.id===c.id):!blank(c.uid)?co.events.find(e=>e.uid===c.uid&&(e.source||'')===(c.source||'')):null
   ok(!c.id||old,'这条日程找不到了，请刷新后查看')
   const e=shapeEvent(s,c,old,day)
   if(!old){
    ok(c.again===true||!co.events.some(x=>x.status!=='cancelled'&&key(x.title)===key(e.title)&&x.on===e.on&&x.start===e.start&&x.repeat===e.repeat),'这条日程已经记过了：'+describe(e,day))
    ok(co.events.length<CAP.events,'日程最多存 '+CAP.events+' 条，已经满了')
    e.id=id;co.events.unshift(e);msg='日程已记下：'+describe(e,day)
    notes(!e.repeat&&e.on<day&&'这一天已经过去，按补记处理',clash(s,e,day))
   }else{
    const moved=e.on!==old.on||e.start!==old.start||e.end!==old.end||e.repeat!==old.repeat,back=moved&&e.status?(e.status='',true):false
    ok(!sameRecord(e,old),'和原来一样，没有要改的')
    const was=whenText(old,day);co.events[co.events.indexOf(old)]=e;msg='日程已改：'+describe(e,day)
    notes(moved&&'原来是 '+was,back&&'已经恢复成待办的日程',moved&&clash(s,e,day))
   }
   link(e.project);break
  }
  case 'c-event-status':{
   const e=co.events.find(x=>x.id===c.id);ok(e,'这条日程找不到了，请刷新后查看')
   const to=at({'':'',open:'',done:'done',cancelled:'cancelled',canceled:'cancelled'},c.status);ok(to!==undefined,'日程只能标成办完、取消，或者恢复')
   let on=blank(c.on)?'':readDay(c.on,day,'near');ok(blank(c.on)||on,'日期看不懂「'+shown(c.on)+'」，写成 2026-12-27 这样')
   const plan={...e,skips:[]}
   // 「例会开完了」 is about today's one, never about the whole series.
   if(e.repeat&&to==='done'&&!on){ok(occurrences(plan,day,day).length,'这是重复的日程，请说明是哪一天的办完了');on=day}
   if(e.repeat&&on){
    ok(occurrences(plan,on,on).length,'这条日程是'+repeatText(e)+'，'+dayText(on,day)+'那天没有')
    ok(e.status!=='cancelled','这条日程整个都取消了，先恢复再处理某一天')
    const skipped=e.skips.includes(on),done=!!e.dones?.includes(on)
    ok(to==='cancelled'?!skipped:to==='done'?!done:skipped||done,to==='cancelled'?'这一次已经取消过了':to==='done'?'这一次已经标成办完了':'这一次本来就照常，不用恢复')
    e.skips=e.skips.filter(d=>d!==on);const dones=(e.dones||[]).filter(d=>d!==on)
    if(to==='cancelled')e.skips=[...e.skips,on].sort()
    if(to==='done')dones.push(on)
    if(dones.length)e.dones=dones.sort();else delete e.dones
    msg=(to==='cancelled'?'已取消这一次：':to==='done'?'这一次已办完：':'这一次已恢复：')+describe(e,day,on);if(to==='cancelled')settled='其他日子照常'
   }else{
    ok(!on||on===e.on,'这条日程在'+dayText(e.on,day)+'，不在'+dayText(on||e.on,day))
    ok(e.status!==to,to==='cancelled'?'这条日程已经取消过了':to==='done'?'这条日程已经标成办完了':'这条日程本来就照常，不用恢复')
    e.status=to;msg=(to==='cancelled'?e.repeat?'已取消整个重复日程：':'已取消日程：':to==='done'?'日程已办完：':'日程已恢复：')+describe(e,day)
    if(!to)settled=clash(s,e,day)
   }
   e.updated=day;link(e.project);break
  }
  case 'c-events':{
   const leave=blank(c.gone)?[]:c.gone,items=blank(c.items)&&leave.length?[]:c.items
   ok(Array.isArray(items)&&(items.length||leave.length)&&items.length<=CAP.rows,'一次导入 1 到 '+CAP.rows+' 条日程')
   ok(Array.isArray(leave)&&leave.length<=CAP.rows&&leave.every(x=>['string','number'].includes(typeof x)&&flat(x)),'要拿掉的日程写法不对，一次最多 '+CAP.rows+' 条')
   const source=blank(c.source)?undefined:text(c.source,80,'来源')||undefined;ok(!leave.length||source,'拿掉导入的日程时，请写清是哪个来源的')
   // `gone`: no longer in that calendar. Only this source, and only the exact uid: uid and uid#day are different events.
   // It wins over an item with the same uid, because an importer may also send it as cancelled.
   const out=new Set(leave.map(x=>cut(flat(x),280))),lost=co.events.filter(e=>source&&e.source===source&&out.has(e.uid))
   if(lost.length){const ids=new Set(lost.map(e=>e.id));co.events=co.events.filter(e=>!ids.has(e.id))}
   const fresh=[],bad=[],changed=new Set();let same=0
   const byUid=new Map(co.events.filter(e=>e.uid).map(e=>[(e.source||'')+'\n'+e.uid,e])),slot=e=>[key(e.title),e.on,e.start,e.repeat].join('\n'),bySlot=new Map(co.events.filter(e=>!e.uid).map(e=>[slot(e),e]))
   // Calendars reuse one uid for every single day of a rhythm they cannot express; the day then belongs to the identity.
   const dates=new Map();for(const x of items)if(plain(x)&&!blank(x.uid)){const k=flat(x.uid);if(!dates.has(k))dates.set(k,new Set());dates.get(k).add(flat(x.on??''))}
   for(const [i,raw] of items.entries()){
    try{
     ok(plain(raw),'写法不对')
     if(out.size&&!blank(raw.uid)&&out.has(cut(flat(raw.uid),280))&&(raw.source===undefined||raw.source===source)){same++;continue}
     const uid=blank(raw.uid)?'':cut(flat(raw.uid),280)+(dates.get(flat(raw.uid)).size>1?'#'+flat(raw.on??''):'')
     const x={...raw,uid,...(source!==undefined&&raw.source===undefined?{source}:{})},tag=uid&&(x.source||'')+'\n'+uid
     let old=tag?byUid.get(tag):null
     const e=shapeEvent(s,x,old,day,true)
     if(['done','cancelled'].includes(raw.status))e.status=raw.status
     if(!tag)old=bySlot.get(slot(e))
     if(!old){e.id=id+'_'+i;fresh.push(e);if(tag)byUid.set(tag,e);else bySlot.set(slot(e),e);continue}
     if(!tag){same++;continue}
     if(sameRecord(e,old)){same++;continue}
     // `created` and the id stay; an event added by this very batch is not counted twice.
     Object.assign(old,e);if(!e.dones)delete old.dones;if(!fresh.includes(old))changed.add(old)
    }catch(err){bad.push('第 '+(i+1)+' 条'+err.message)}
   }
   ok(fresh.length||changed.size||same||leave.length,'这些日程都没能导入：'+(bad[0]||''))
   ok(co.events.length+fresh.length<=CAP.events,'日程最多存 '+CAP.events+' 条，放不下这么多')
   co.events.unshift(...fresh)
   const did=[fresh.length&&'新增 '+fresh.length+' 条',changed.size&&'更新 '+changed.size+' 条',lost.length&&'拿掉 '+lost.length+' 条'].filter(Boolean)
   msg=did.length?'日程'+did.join('，'):'日程没有变化'+(same&&!out.size?'，'+same+' 条都和原来一样':'')
   notes(lost.length&&'日历里已经没有的：'+lost.slice(0,3).map(e=>cut(e.title,30)).join('、')+(lost.length>3?' 等':''),bad.length&&'有 '+bad.length+' 条没有导入：'+bad.slice(0,3).join('；'));break
  }
  case 'c-ledger':{
   if(c.id){const l=co.ledgers.find(x=>x.id===c.id);ok(l,'这个台账找不到了，请刷新后查看');msg=editLedger(s,l,c,day);break}
   ok(co.ledgers.length<CAP.ledgers,'台账最多 '+CAP.ledgers+' 个，先整理一下')
   const l=newLedger(s,c,id,day,blank(c.pack)?'':text(c.pack,60,'行业包'));co.ledgers.unshift(l)
   msg='已建好台账「'+l.name+'」，记这些内容：'+cut(l.fields.map(f=>f.name).join('、'),80);break
  }
  case 'c-ledger-remove':{
   const l=co.ledgers.find(x=>x.id===c.id);ok(l,'这个台账找不到了，请刷新后查看')
   const mine=co.entries.filter(e=>e.ledger===l.id),live=mine.filter(e=>!e.archived).length
   // `all`: the number of records in use the boss saw when he said yes to deleting them too.
   ok(!live||c.all===live,'台账「'+l.name+'」里还有 '+live+' 条在用的记录，先归档再删')
   co.ledgers=co.ledgers.filter(x=>x!==l);co.entries=co.entries.filter(e=>e.ledger!==l.id)
   msg='已删除台账「'+l.name+'」';if(mine.length)settled='里面的 '+mine.length+' 条记录一起删掉了，撤回可以找回来';break
  }
  case 'c-entry':{
   if(c.id){
    const {l,e,said,turned}=editEntry(s,c,day);ok(said.length,'和原来一样，没有要改的')
    msg='台账「'+l.name+'」已更新：'+naming(s,l,e).title+'，'+said.slice(0,3).join('、')+(said.length>3?' 等 '+said.length+' 处':'')
    if(turned)settled=isDone(l,e)?'这条已了结，不再提醒':'又算作没了结，到日子会继续提醒'
    linkEntry(l,e);break
   }
   const l=needLedger(s,c.ledger),read=readRow(s,l,c.values,day),e={id,ledger:l.id,values:{},note:c.note!==undefined?para(c.note,CAP.long,'备注'):read.note||'',archived:false,created:day,updated:day,by}
   put(e,read.set);ok(Object.keys(e.values).length,'至少填一项内容，再记到台账「'+l.name+'」')
   const lack=missing(l,e);ok(!lack.length,'台账「'+l.name+'」还缺必填的：'+lack.join('、'))
   room(s,1);const twin=co.entries.some(x=>x.ledger===l.id&&!x.archived&&JSON.stringify(Object.entries(x.values).sort())===JSON.stringify(Object.entries(e.values).sort()))
   co.entries.unshift(e);const n=naming(s,l,e),more=facts(s,l,e,n.keys)
   msg='已记到台账「'+l.name+'」：'+n.title+(more?'，'+more:'');if(twin)settled='里面已经有一条内容一样的，看看是不是记重了'
   linkEntry(l,e);break
  }
  // Many records changed in one step, each with its own values. What is the same as before is passed over.
  case 'c-entries-edit':{
   ok(Array.isArray(c.rows)&&c.rows.length&&c.rows.length<=CAP.rows,'一次改 1 到 '+CAP.rows+' 条');const done=[]
   for(const [i,r] of c.rows.entries())try{const x=editEntry(s,{id:r?.id,values:r?.values,note:r?.note},day);if(x.said.length)done.push(x)}catch(e){throw Error('第 '+(i+1)+' 条：'+e.message)}
   ok(done.length,'和原来一样，没有要改的');const names=[...new Set(done.map(x=>x.l.name))];msg='台账「'+names.join('」「')+'」已更新 '+done.length+' 条';break
  }
  case 'c-entries':{
   const l=needLedger(s,c.ledger);ok(Array.isArray(c.rows)&&c.rows.length&&c.rows.length<=CAP.rows,'一次写入 1 到 '+CAP.rows+' 行')
   const m=blank(c.match)?null:needColumn(l,c.match),tag=v=>key(String(v)),index=new Map(),row=new Map(),fresh=[],touched=new Set(),same=new Set(),bad=[];let empty=0
   if(m)for(const e of co.entries)if(e.ledger===l.id&&!e.archived&&own(e.values,m.key)){const k=tag(e.values[m.key]);if(!index.has(k))index.set(k,[]);index.get(k).push(e)}
   for(const [i,raw] of c.rows.entries()){
    try{
     const {set,note}=readRow(s,l,raw,day)
     // An empty spreadsheet cell says nothing about the record, so it never wipes what is there.
     for(const k of Object.keys(set))if(set[k]==='')delete set[k]
     if(!Object.keys(set).length){empty++;continue}
     const k=m&&own(set,m.key)?tag(set[m.key]):'',hits=k?index.get(k)||[]:[]
     ok(hits.length<2,'有 '+hits.length+' 条记录的「'+m?.name+'」都是「'+shown(raw[m?.key]??raw[m?.name]??k)+'」，分不清要改哪一条')
     if(hits.length){
      const e=hits[0]
      // Two rows of one sheet with the same customer are two records more often than not: never let the second replace the first.
      const was=row.get(e),clash=was&&Object.keys(set).find(k=>was.keys.has(k)&&JSON.stringify(e.values[k])!==JSON.stringify(set[k]))
      ok(!clash,'和第 '+was?.n+' 行的「'+m.name+'」都是「'+shown(raw[m.key]??raw[m.name]??'')+'」，「'+l.fields.find(f=>f.key===clash)?.name+'」却不一样，分不清是两条还是同一条。是两条的话，换一列来认，或者全部当新的加进去')
      for(const k of Object.keys(set))(row.has(e)?row:row.set(e,{n:i+1,keys:new Set()})).get(e).keys.add(k)
      const noted=!!note&&note!==e.note,changed=put(e,set);if(noted)e.note=note
      if(changed.length||noted){e.updated=day;if(!fresh.includes(e)){touched.add(e);same.delete(e)}}else if(!touched.has(e)&&!fresh.includes(e))same.add(e)
      continue
     }
     const e={id:id+'_'+i,ledger:l.id,values:{},note:note||'',archived:false,created:day,updated:day,by};put(e,set)
     const lack=missing(l,e);ok(!lack.length,'缺必填的：'+lack.join('、'))
     fresh.push(e);row.set(e,{n:i+1,keys:new Set(Object.keys(set))});if(k)index.set(k,[e])
    }catch(err){bad.push('第 '+(i+1)+' 行'+(/^这一列/.test(err.message)?'':'，')+err.message)}
   }
   ok(!bad.length,bad.slice(0,3).join('；')+(bad.length>3?'；另外还有 '+(bad.length-3)+' 行有问题':'')+'。这次一行都没有写入')
   ok(fresh.length||touched.size||same.size,'这些行都是空的，没有可以写入的内容');room(s,fresh.length);co.entries.unshift(...fresh)
   msg='台账「'+l.name+'」'+([fresh.length&&'新增 '+fresh.length+' 条',touched.size&&'更新 '+touched.size+' 条'].filter(Boolean).join('，')||'没有变化，'+same.size+' 条都和原来一样')
   notes((fresh.length||touched.size)&&same.size&&'另有 '+same.size+' 条没有变化',empty&&'跳过 '+empty+' 个空行');break
  }
  case 'c-entry-archive':{
   const ids=[...new Set(Array.isArray(c.ids)?c.ids:[c.id])];ok(ids.length&&ids.length<=CAP.rows,'一次处理 1 到 '+CAP.rows+' 条')
   const back=c.restore===true,all=ids.map(x=>needEntry(s,x)),todo=all.filter(e=>!!e.archived===back);ok(todo.length,back?'这些记录本来就在用':'已经归档过了')
   for(const e of todo){e.archived=!back;e.updated=day}
   const l=needLedger(s,todo[0].ledger),one=todo.every(e=>e.ledger===l.id)
   msg=(back?'已恢复':'已归档')+(one?'台账「'+l.name+'」的':'')+(todo.length===1?'「'+entryTitle(s,todo[0])+'」':' '+todo.length+' 条记录');if(todo.length===1)linkEntry(l,todo[0]);break
  }
  case 'c-agent':{
   const old=c.id?co.agents.find(a=>a.id===c.id):null;ok(!c.id||old,'这个岗位助手找不到了，请刷新后查看');ok(old||co.agents.length<CAP.agents,'岗位助手最多 '+CAP.agents+' 个')
   const a=shapeAgent(s,c,old,id)
   if(!old){co.agents.unshift(a);msg='岗位助手「'+a.name+'」已设好';break}
   ok(JSON.stringify(a)!==JSON.stringify(old),'和原来一样，没有要改的');co.agents[co.agents.indexOf(old)]=a
   msg='岗位助手「'+a.name+'」'+(a.paused!==old.paused?a.paused?'已停用':'已恢复使用':'已更新');break
  }
  case 'c-agent-remove':{
   const a=co.agents.find(x=>x.id===c.id);ok(a,'这个岗位助手找不到了，请刷新后查看');co.agents=co.agents.filter(x=>x!==a);msg='已删除岗位助手「'+a.name+'」';break
  }
  case 'c-pack':({msg,settled}=installPack(s,c,day,id,hooks.lessons));break
  default:throw Error('未知操作')
  }
  return {msg,pid,doc:'',who:'',settled,about:''}
 }
 // Entries written since that hold something the ledger, as it would come back, has no column or option for.
 function strands(s,rec,skip=new Set()){
  const n=list(s,'entries').filter(e=>e.ledger===rec.id&&!skip.has(e.id)&&!Object.entries(e.values||{}).every(([k,v])=>{const f=(rec.fields||[]).find(x=>x.key===k);return f&&fits(f,v)})).length
  return n?'这一步改的列里，后来又记了 '+n+' 条内容，撤回就看不到了，先撤回后面那几步':''
 }
 // Why putting `rec` back (undo) would leave it wrong today; '' when it is fine. Used by domain.mjs.
 function cannotReturn(s,pool,rec){
  if(pool==='ledgers'||pool==='agents')return list(s,pool).some(x=>x.id!==rec.id&&key(x.name)===key(rec.name))?'现在有另一个同名的「'+rec.name+'」，先给它改个名字再撤回':''
  if(pool==='events')return rec.uid&&list(s,'events').some(x=>x.uid===rec.uid&&x.id!==rec.id&&(x.source||'')===(rec.source||''))?'日历里又导入过「'+cut(rec.title,30)+'」，不用再撤回了':''
  if(pool!=='entries')return ''
  const l=list(s,'ledgers').find(x=>x.id===rec.ledger);if(!l)return ''
  return Object.keys(rec.values||{}).every(k=>{const f=l.fields.find(x=>x.key===k);return f&&fits(f,rec.values[k])})?'':'台账「'+l.name+'」的列后来改过，这一步撤不回去了'
 }
 return {TYPES,REPEATS,typeNames,PROFILE,PHASE,CAP,designFirm,ended,phasesOf,shapePhases,goodPhases,fill,init:fill,broken,cannotReturn,strands,apply,occurrences,agenda,conflicts,alerts,owing,owed,owedText,ledger,entry,entryTitle,column,isDone,display,normalize,table,summary,lookup,describe,repeatText,dayText,readDay,readClock,readNumber,moneyText}
})()
