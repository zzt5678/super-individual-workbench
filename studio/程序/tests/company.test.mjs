// Company records: profile, calendar, ledgers, packs. Pure functions and change(); no network, no database.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Company as C} from '../src/company.mjs'
import {change,demoData,emptyState,fill,shift,undoList,brokenLink} from '../src/domain.mjs'
import {Delta} from '../src/delta.mjs'
import {auditState} from '../src/verify.mjs'
import {build} from '../build.mjs'
const d='2026-12-26' // a Saturday
let n=0
const act=(s,c,via,on=d)=>change(s,c,on,'k'+(++n),via)
const last=s=>s.changes[0]
const refuse=(s,c,re)=>{const before=JSON.stringify(s);assert.throws(()=>act(s,c),e=>{assert.match(e.message,re);assert.match(e.message,/^[\u4e00-\u9fff]/,'说明要以中文开头，服务器才会原样显示');return true});assert.equal(JSON.stringify(s),before,'失败的操作不留下任何改动')}
const undo=(s,key=last(s).id)=>act(s,{type:'undo',key})
// Every command can be taken back and leaves the company data exactly as it was.
function back(s,c,name=c.type){const next=act(s,c),was=fill(structuredClone(s)).company;assert.notDeepEqual(next.company,was,name+' 要真的有改动');const r=undo(next);assert.deepEqual(r.company,was,name+' 撤回后要和原来一样');assert.equal(brokenLink(r),'');assert.doesNotThrow(()=>auditState(next,new Set(['blob_x'])));return next}
const customers=[{name:'名称',required:true},{name:'电话',type:'phone'},{name:'意向金额',type:'money'},{name:'下次联系',type:'date',remind:1},{name:'阶段',type:'select',options:['新客户','在谈','成交']}]
const withLedger=(s=emptyState())=>act(s,{type:'c-ledger',name:'客户',fields:customers,done:{field:'阶段',values:['成交']}})
const F=(l,name)=>l.fields.find(f=>f.name===name).key

test('补齐公司资料：可以重复执行，不动别的记录，坏掉的部分补成空的',()=>{
 const old={schema:2,rev:3,projects:[{id:'p',name:'旧项目'}],people:[],tasks:[],assets:[],jobs:[],notes:[],changes:[]},before=structuredClone(old)
 const s=fill(old),first=JSON.stringify(s)
 assert.equal(JSON.stringify(fill(s)),first)
 for(const k of Object.keys(before))assert.deepEqual(s[k],before[k])
 assert.deepEqual(s.company,{schema:1,profile:{industry:'',about:'',products:'',customers:'',goals:'',address:'',style:''},events:[],ledgers:[],entries:[],agents:[],packs:[]})
 assert.deepEqual(emptyState().company,s.company)
 for(const bad of [null,'x',[],{events:'x',entries:[null,3,{id:'e',ledger:'l'}],ledgers:[{id:'l',name:'甲'}],profile:[]}]){
  const c=C.fill({company:bad}).company
  assert(Array.isArray(c.events)&&typeof c.profile.goals==='string')
  if(c.entries.length){assert.deepEqual(c.entries,[{id:'e',ledger:'l',values:{}}]);assert.deepEqual(c.ledgers[0].fields,[])}
 }
 const demo=demoData(d),copy=JSON.stringify(demo);assert.equal(JSON.stringify(fill(demo)),copy);assert.equal(JSON.stringify(demoData(d)),copy)
 // Reading a snapshot from before this version must not need fill() first.
 const bare={projects:[],people:[],tasks:[]}
 assert.deepEqual(C.agenda(bare,d,d),[]);assert.deepEqual(C.alerts(bare,d),[]);assert.deepEqual(C.summary(bare,d).ledgers,[]);assert.equal(C.ledger(bare,'x'),null);assert.deepEqual(C.lookup(bare,'x'),[])
 // A newer version's extra data stays.
 assert.equal(C.fill({company:{schema:1,later:{a:1}}}).company.later.a,1)
})

test('金额：万、千分位、货币符号、负数、大写和口语都认得，含糊的不猜',()=>{
 const f={key:'a',name:'金额',type:'money'},v=x=>C.normalize({},f,x,d)
 for(const [x,y] of [['¥1,200.5',1200.5],['￥1，200',1200],['1.2万',12000],['1.15万',11500],['1.2w',12000],['3万5',35000],['三万五',35000],['三万零五',30005],['一百二',120],['两万',20000],['12万8千',128000],['1亿2千万',120000000],['壹万贰仟元整',12000],['-300',-300],['−300',-300],['负三百',-300],['（300）',-300],['-¥80',-80],['¥-80',-80],['12元5角',12.5],['3块5',3.5],['1,200万元',12000000],['RMB 88',88],[' 100 元 ',100],[0,0],['0',0],[-0,0],[0.1+0.2,0.3],[1200.555,1200.56]])assert.equal(v(x),y,String(x))
 for(const x of ['3,5','1,200,5','12,00','约3万','300元/月','--5','1.2.3','abc','万','100-200',true,{},NaN,Infinity])assert.throws(()=>v(x),/^Error: 这一列「金额」看不懂/,String(x))
 for(const x of ['$300','300美元','€5'])assert.throws(()=>v(x),/按人民币记/)
 assert.throws(()=>v('99999999999999'),/太大/)
 for(const x of ['',null,undefined,'   '])assert.equal(v(x),'')
 const num={key:'n',name:'数量',type:'number'}
 assert.equal(C.normalize({},num,'1,500'),1500);assert.equal(C.normalize({},num,'15%'),15);assert.equal(C.normalize({},num,'0.125'),0.125)
 assert.throws(()=>C.normalize({},num,'20箱'),/只填数字/)
 assert.equal(C.display({},f,-1234567.5),'-1,234,567.50');assert.equal(C.display({},f,0),'0.00');assert.equal(C.display({},f,999),'999.00');assert.equal(C.display({},f,''),'')
})

test('日期：各种写法都认得；没写年份时，截止类往后看，记录类取最近的',()=>{
 const due={key:'a',name:'到期日',type:'date',remind:7},was={key:'b',name:'开票日期',type:'date'}
 const v=(x,f=was,day=d)=>C.normalize({},f,x,day)
 for(const x of ['2026-03-05','2026/3/5','2026.3.5','2026年3月5日','2026年3月5号','20260305','26年3月5日','26/3/5','2026-03-05T14:00:00Z','2026-3-5 14:00','2026年3月5日 周四','二〇二六年'])if(x!=='二〇二六年')assert.equal(v(x),'2026-03-05',x)
 assert.equal(v('1月5日'),'2027-01-05');assert.equal(v('12月20日'),'2026-12-20');assert.equal(v('12/27'),'2026-12-27');assert.equal(v('十二月廿七'),'2026-12-27')
 // 7月1日 on 26 December: an invoice was last summer, an expiry is next summer.
 assert.equal(v('7月1日'),'2026-07-01');assert.equal(v('7月1日',due),'2027-07-01')
 // Just past is overdue, not next year's; in January, December is last month.
 assert.equal(v('12月20日',due),'2026-12-20');assert.equal(v('12月28日',due,'2027-01-05'),'2026-12-28');assert.equal(v('12月28日',was,'2027-01-05'),'2026-12-28')
 for(const [x,y] of [['今天',d],['明天','2026-12-27'],['昨天','2026-12-25'],['大后天','2026-12-29'],['3天后','2026-12-29'],['两周后','2027-01-09'],['1个月前','2026-11-26'],['半年后','2027-06-26'],['月底','2026-12-31'],['下月底','2027-01-31'],['年底','2026-12-31'],['下周三','2026-12-30'],['明年3月5日','2027-03-05'],['下个月5号','2027-01-05'],[46382,'2026-12-26']])assert.equal(v(x),y,String(x))
 assert.equal(C.readDay('1个月后','2027-01-31'),'2027-02-28')
 for(const x of ['2026-02-30','2月30日','2027年2月29日','13月5日','12/5/6','随便','0','9999-01-01','0026-01-01',{},true])assert.throws(()=>v(x),/看不懂.*2026-12-27 这样/,String(x))
 assert.equal(v('2028年2月29日'),'2028-02-29')
})

test('单选、勾选、电话、人员和项目：认得就存成对应的记录，不认得的外人按原样留着',()=>{
 const s=demoData(d),v=(f,x)=>C.normalize(s,{key:'a',name:'这列',...f},x,d)
 const pick={type:'select',options:['未收','部分收到','VIP']}
 assert.equal(v(pick,' 未收 '),'未收');assert.equal(v(pick,'vip'),'VIP');assert.throws(()=>v(pick,'付了'),/只能选：未收、部分收到、VIP。没有「付了」/)
 for(const x of ['是','已','true',true,1,'√','已完成'])assert.equal(v({type:'check'},x),true,String(x))
 for(const x of ['否','未','没有',false,0,'未完成'])assert.equal(v({type:'check'},x),false,String(x))
 assert.throws(()=>v({type:'check'},'也许'),/是 或 否/)
 assert.equal(v({type:'phone'},13800138000),'13800138000');assert.equal(v({type:'phone'},'0571-8888 6666 转 8'),'0571-8888 6666 转 8');assert.throws(()=>v({type:'phone'},'没有电话'),/电话号码/);assert.throws(()=>v({type:'phone'},'1.38E+10'),/电话号码/)
 assert.equal(v({type:'person'},'橙鹿'),'u2');assert.equal(v({type:'person'},'小鹿'),'u2');assert.equal(v({type:'person'},'老板'),'self');assert.equal(v({type:'person'},'白鹭女士'),'白鹭女士')
 assert.equal(v({type:'project'},'光影庭院'),'p0');assert.equal(v({type:'project'},'p1'),'p1');assert.equal(v({type:'project'},'还没立项的'),'还没立项的')
 assert.equal(C.display(s,{type:'person'},'u2'),'橙鹿');assert.equal(C.display(s,{type:'project'},'p0'),'光影庭院');assert.equal(C.display(s,{type:'person'},'白鹭女士'),'白鹭女士')
 assert.equal(C.display(s,{type:'project'},'i0a1b2c3d-1111-4222-8333-444455556666'),'（已删除的项目）')
 s.people.push({id:'u9',name:'橙鹿',nick:'',role:'',groups:[]});assert.throws(()=>v({type:'person'},'橙鹿'),/2 位同事都叫/)
 s.people.at(-1).left=d;assert.equal(v({type:'person'},'橙鹿'),'u2','同名的人里优先认在岗的')
 assert.throws(()=>v({type:'text'},'长'.repeat(121)),/最多 120 字，现在有 121 字/);assert.equal(v({type:'text'},'甲\u202e乙\u0007\n丙'),'甲乙 丙')
 assert.equal(v({type:'long'},'一\r\n二'),'一\n二');assert.throws(()=>v({type:'long'},'长'.repeat(2001)),/2000/);assert.throws(()=>v({type:'text'},{a:1}),/写法不对/)
})

test('重复日程：31 号和 2 月 29 日落到短月的最后一天，截止、跳过都算数，和逐日推算一致',()=>{
 const o=(e,a,b)=>C.occurrences({repeat:'',until:'',skips:[],...e},a,b)
 assert.deepEqual(o({on:'2026-01-31',repeat:'monthly'},'2026-01-01','2026-06-30'),['2026-01-31','2026-02-28','2026-03-31','2026-04-30','2026-05-31','2026-06-30'])
 assert.deepEqual(o({on:'2024-02-29',repeat:'yearly'},'2024-01-01','2028-12-31'),['2024-02-29','2025-02-28','2026-02-28','2027-02-28','2028-02-29'])
 assert.deepEqual(o({on:'2026-12-07',repeat:'weekly',skips:['2026-12-21']},'2026-12-01','2026-12-31'),['2026-12-07','2026-12-14','2026-12-28'])
 assert.deepEqual(o({on:'2026-12-07',repeat:'biweekly',until:'2027-01-04'},'2026-12-10','2027-03-01'),['2026-12-21','2027-01-04'])
 assert.deepEqual(o({on:d},d,d),[d]);assert.deepEqual(o({on:d},shift(d,1),shift(d,9)),[]);assert.deepEqual(o({on:'x'},d,d),[]);assert.deepEqual(o({on:d,repeat:'weekly'},'2026-12-31','2026-12-01'),[])
 // The jump to the start of a far range must land on the same days as walking from the first one.
 for(const repeat of ['daily','weekly','biweekly','monthly','yearly'])for(const on of ['2020-02-29','2021-01-31','2022-12-30','2026-12-26']){
  const all=o({on,repeat},on,'2031-12-31')
  for(const [a,b] of [['2024-02-01','2024-03-31'],['2025-01-30','2025-02-28'],['2026-12-26','2027-02-28'],['2030-12-31','2031-01-31']])assert.deepEqual(o({on,repeat},a,b),all.filter(x=>x>=a&&x<=b),repeat+' '+on+' '+a)
 }
})

test('记日程：回执读得通，撞了时间会提醒，同一条不会记两遍，改时间保留时长',()=>{
 let s=act(emptyState(),{type:'c-event',title:'和张总看场地',on:'2026-12-27',start:'15:00'})
 assert.equal(last(s).msg,'日程已记下：12月27日 15:00 和张总看场地');assert.equal(s.company.events[0].id,last(s).id);assert.equal(last(s).settled,undefined)
 refuse(s,{type:'c-event',title:'和张总看场地',on:'2026-12-27',start:'15:00'},/已经记过了/)
 s=act(s,{type:'c-event',title:'见供应商',on:'明天',start:'下午3点半',end:'16:30',who:'张总、李工',place:'城南仓库'})
 assert.equal(last(s).settled,'这个时间和「和张总看场地」（15:00）撞上了');assert.deepEqual(s.company.events[0].who,['张总','李工'])
 const id=last(s).id
 s=act(s,{type:'c-event',id,start:'17:00'})
 assert.equal(s.company.events[0].end,'18:00');assert.equal(last(s).msg,'日程已改：12月27日 17:00-18:00 见供应商');assert.equal(last(s).settled,'原来是 12月27日 15:30-16:30');assert.equal(s.company.events[0].place,'城南仓库')
 assert.deepEqual(C.conflicts(s,{on:'2026-12-27',start:'17:30'}).map(e=>e.id),[id]);assert.deepEqual(C.conflicts(s,{on:'2026-12-27',start:'17:30',id}),[]);assert.deepEqual(C.conflicts(s,{on:'2026-12-27',start:'18:00'}),[]);assert.deepEqual(C.conflicts(s,{on:'2026-12-27'}),[])
 refuse(s,{type:'c-event',id,start:'17:00'},/没有要改的/);refuse(s,{type:'c-event',id:'nope',title:'x'},/找不到/)
 refuse(s,{type:'c-event',on:d},/标题/);refuse(s,{type:'c-event',title:'x'},/哪一天/);refuse(s,{type:'c-event',title:'x',on:'2月30日'},/看不懂/);refuse(s,{type:'c-event',title:'x',on:d,start:'25:00'},/开始时间看不懂/);refuse(s,{type:'c-event',title:'x',on:d,start:'3点'},/15:00 这样/)
 refuse(s,{type:'c-event',title:'x',on:d,end:'10:00'},/开始时间/);refuse(s,{type:'c-event',title:'x',on:d,start:'15:00',end:'05:00'},/早/);refuse(s,{type:'c-event',title:'x',on:d,repeat:'constructor'},/重复方式/);refuse(s,{type:'c-event',title:'x',on:d,repeat:'weekly',until:'2026-12-01'},/截止日期/);refuse(s,{type:'c-event',title:'x',on:d,project:'没有的项目'},/没有找到项目/);refuse(s,{type:'c-event',title:'x',on:d,remind:-1},/0 到 365/)
 assert.equal(act(s,{type:'c-event',title:'守夜',on:d,start:'22:00',end:'02:00'}).company.events[0].end,'02:00','跨过半夜的晚班可以记')
 assert.equal(last(act(s,{type:'c-event',title:'去年的事',on:'2025-05-01'})).settled,'这一天已经过去，按补记处理')
 assert.equal(last(act(s,{type:'c-event',title:'签约',on:'2027-01-05',remind:'2'})).msg,'日程已记下：2027年1月5日 签约')
 const r=act(s,{type:'c-event',title:'周例会',on:'2026-12-28',start:'09:30',repeat:'每周'})
 assert.equal(last(r).msg,'日程已记下：每周一 09:30 周例会，从12月28日起');assert.match(last(act(r,{type:'c-event',title:'面试',on:'2027-01-11',start:'09:45'})).settled,/周例会/);assert.match(last(act(act(s,{type:'c-event',title:'面试',on:'2027-01-11',start:'09:45'}),{type:'c-event',title:'周例会',on:'2026-12-28',start:'09:30',repeat:'weekly'})).settled,/^2027年1月11日和「面试」/)
 // A project event shows up in the project's history; a delivered project is not reopened by it.
 const p=act(demoData(d),{type:'c-event',title:'复尺',on:'2026-12-30',project:'光影庭院'});assert.equal(p.company.events[0].project,'p0');assert.equal(last(p).project,'p0');assert.equal(last(act(p,{type:'c-event',title:'回访',on:'2026-12-30',project:'p3'})).project,'')
})

test('重复日程取消一次、办完一次、整个取消；其他日子照常',()=>{
 let s=act(emptyState(),{type:'c-event',title:'周例会',on:'2026-12-07',start:'09:30',repeat:'weekly'});const id=last(s).id,on=x=>C.agenda(x,'2026-12-01','2026-12-31',d).map(v=>v.date)
 s=act(s,{type:'c-event-status',id,status:'cancelled',on:'2026-12-28'})
 assert.equal(last(s).msg,'已取消这一次：12月28日 09:30 周例会');assert.equal(last(s).settled,'其他日子照常');assert.deepEqual(on(s),['2026-12-07','2026-12-14','2026-12-21']);assert.deepEqual(s.company.events[0].skips,['2026-12-28']);assert.equal(s.company.events[0].status,'')
 refuse(s,{type:'c-event-status',id,status:'cancelled',on:'2026-12-28'},/已经取消过/);refuse(s,{type:'c-event-status',id,status:'cancelled',on:'2026-12-29'},/这条日程是每周一，12月29日那天没有/)
 refuse(s,{type:'c-event-status',id,status:'done'},/哪一天/);refuse(s,{type:'c-event-status',id,status:'toString'},/只能/);refuse(s,{type:'c-event-status',id},/只能/)
 s=act(s,{type:'c-event-status',id,status:'done',on:'2026-12-21'});assert.deepEqual(C.agenda(s,'2026-12-14','2026-12-21',d).map(v=>v.items[0].status),['','done'])
 const kept=act(s,{type:'c-event',id,title:'周一例会'});assert.deepEqual(kept.company.events[0].skips,['2026-12-28']);assert.deepEqual(act(s,{type:'c-event',id,on:'2026-12-08'}).company.events[0].skips,[],'换到周二以后，原来跳过的周一不再有意义')
 s=act(s,{type:'c-event-status',id,status:'',on:'2026-12-28'});assert.equal(on(s).length,4)
 assert.equal(last(act(s,{type:'c-event-status',id,status:'done'},'',  '2026-12-28')).msg,'这一次已办完：12月28日 09:30 周例会','只说开完了，指的是今天这一次')
 s=act(s,{type:'c-event-status',id,status:'cancelled'});assert.match(last(s).msg,/^已取消整个重复日程：每周一/);assert.deepEqual(on(s),[]);assert.deepEqual(C.conflicts(s,{on:'2026-12-14',start:'09:30'}),[])
 const one=act(emptyState(),{type:'c-event',title:'体检',on:'2026-12-30'}),k=last(one).id;assert.match(last(act(one,{type:'c-event-status',id:k,status:'done'})).msg,/^日程已办完/);refuse(one,{type:'c-event-status',id:k,status:'cancelled',on:'2026-12-31'},/不在/)
 // Moving a cancelled event brings it back: nobody reschedules something that is off.
 const off=act(one,{type:'c-event-status',id:k,status:'cancelled'}),moved=act(off,{type:'c-event',id:k,on:'2026-12-31'});assert.equal(moved.company.events[0].status,'');assert.match(last(moved).settled,/恢复/)
})

test('导入日历：按编号更新，坏的单独说明，没有变化就说没有变化，本地标记不被冲掉',()=>{
 const items=[{uid:'a',title:'体检',on:'2027-01-08',start:'09:00',end:'10:00'},{uid:'b',title:'长'.repeat(300),on:'2027-01-09',start:'22:00',end:'01:00',place:'甲'},{uid:'c',on:'2027-01-08'}]
 let s=act(emptyState(),{type:'c-events',source:'日历',items})
 assert.equal(last(s).msg,'日程新增 2 条');assert.match(last(s).settled,/有 1 条没有导入：第 3 条请写日程的标题/);assert.equal(s.company.events[1].title.length,120);assert.deepEqual(s.company.events.map(e=>e.id),[last(s).id+'_0',last(s).id+'_1'])
 const a=s.company.events[0].id;s=act(s,{type:'c-event-status',id:a,status:'done'});s=act(s,{type:'c-event',id:a,remind:2})
 s=act(s,{type:'c-events',source:'日历',items:[{...items[0],start:'10:30',end:'11:00'},items[1]]})
 assert.equal(last(s).msg,'日程更新 1 条');assert.equal(s.company.events.length,2);assert.deepEqual([s.company.events[0].id,s.company.events[0].start,s.company.events[0].status,s.company.events[0].remind],[a,'10:30','done',2])
 const again=act(s,{type:'c-events',source:'日历',items:[{...items[0],start:'10:30',end:'11:00'}]});assert.match(last(again).msg,/没有变化/);assert.deepEqual(again.company,s.company)
 assert.equal(act(s,{type:'c-events',source:'另一个日历',items:[items[0]]}).company.events.length,3,'两个日历里编号一样的是两件事')
 // One uid on several days (a rhythm that had to be written out): every day is kept, and stays the same next time.
 const odd=[{uid:'r',title:'瑜伽',on:'2027-01-11'},{uid:'r',title:'瑜伽',on:'2027-01-13'}],y=act(emptyState(),{type:'c-events',items:odd});assert.equal(y.company.events.length,2);assert.match(last(act(y,{type:'c-events',items:odd})).msg,/没有变化/)
 const plainItems=[{title:'集市',on:'2027-02-01'},{title:'集市',on:'2027-02-01'}];assert.equal(act(emptyState(),{type:'c-events',items:plainItems}).company.events.length,1)
 refuse(s,{type:'c-events',items:[]},/1 到 500/);refuse(s,{type:'c-events',items:[{on:d},null]},/都没能导入/);refuse(s,{type:'c-events',items:Array(501).fill(items[0])},/500/)
})

test('日历里删掉的日程：只拿掉同一个来源、编号完全一样的，老板自己记的不动，一步撤回',()=>{
 let s=act(emptyState(),{type:'c-event',title:'自己记的',on:'2026-12-30',uid:'a'});s=act(s,{type:'c-events',source:'cal:2',items:[{uid:'a',title:'别的日历',on:'2026-12-30'}]})
 s=act(s,{type:'c-events',source:'cal:1',items:[{uid:'a',title:'体检',on:'2026-12-30',start:'09:00'},{uid:'a#2026-12-31',title:'体检改期',on:'2026-12-31'},{uid:'b',title:'例会',on:'2026-12-28',repeat:'weekly'}]})
 const titles=x=>x.company.events.map(e=>e.title).sort()
 const next=act(s,{type:'c-events',source:'cal:1',items:[{uid:'c',title:'新来的',on:'2026-12-29'},{uid:'b',title:'例会',on:'2026-12-28',start:'10:00',repeat:'weekly'}],gone:['a','没有的']})
 assert.equal(last(next).msg,'日程新增 1 条，更新 1 条，拿掉 1 条');assert.equal(last(next).settled,'日历里已经没有的：体检');assert.deepEqual(titles(next),['体检改期','例会','别的日历','新来的','自己记的'].sort());assert.equal(next.undo.length,s.undo.length+1);assert.deepEqual(undo(next).company,s.company)
 // The calendar importer sends the same uid as cancelled and as gone; it is removed and reported once.
 const both=act(s,{type:'c-events',source:'cal:1',items:[{uid:'a',status:'cancelled'},{uid:'b',status:'cancelled'}],gone:['a','b']},'信息源');assert.equal(last(both).msg,'日程拿掉 2 条');assert.deepEqual(titles(both),['体检改期','别的日历','自己记的'].sort())
 assert.equal(last(act(s,{type:'c-events',source:'cal:1',gone:['b']})).msg,'日程拿掉 1 条');const none=act(s,{type:'c-events',source:'cal:1',gone:['没有的']});assert.equal(last(none).msg,'日程没有变化');assert.deepEqual(none.company,s.company)
 for(const source of [undefined,'',' '])refuse(s,{type:'c-events',source,gone:['a']},/哪个来源/)
 for(const gone of ['a',[''],[null],[{a:1}],Array(501).fill('a')])refuse(s,{type:'c-events',source:'cal:1',gone},/写法不对/);refuse(s,{type:'c-events',source:'cal:1',items:[],gone:[]},/1 到 500/)
 // Imported again since: taking the removal back would make it appear twice.
 const again=act(next,{type:'c-events',source:'cal:1',items:[{uid:'a',title:'体检',on:'2026-12-30'}]});assert.throws(()=>undo(again,last(next).id),/又导入过「体检」/)
 // Room is made before the limit is checked, so a full calendar can still be exchanged for a new one.
 let full=emptyState();for(let b=0;b<4;b++)full=act(full,{type:'c-events',source:'cal:1',items:Array.from({length:500},(_,i)=>({uid:b+'-'+i,title:'满',on:'2027-01-01'}))});refuse(full,{type:'c-events',source:'cal:1',items:[{uid:'n',title:'多一条',on:'2027-01-01'}]},/最多存 2000/);assert.equal(act(full,{type:'c-events',source:'cal:1',items:[{uid:'n',title:'多一条',on:'2027-01-01'}],gone:['0-0']}).company.events.length,2000)
})

test('建台账和改台账：改名不丢数据，加列不影响已有的列，在用的列和选项不能删',()=>{
 let s=withLedger();const l=s.company.ledgers[0],id=l.id
 assert.equal(id,last(s).id);assert.equal(new Set(l.fields.map(f=>f.key)).size,5);assert.deepEqual(l.done,{field:F(l,'阶段'),values:['成交']})
 s=act(s,{type:'c-entry',ledger:'客户',values:{名称:'王姐美容院',电话:'13800138000',意向金额:'1.2万',阶段:'在谈'}})
 const money=F(l,'意向金额'),entry=()=>s.company.entries[0]
 assert.equal(entry().values[money],12000)
 s=act(s,{type:'c-ledger',id,fields:[{key:money,name:'成交金额'},{name:'来源'}]})
 const now=s.company.ledgers[0];assert.deepEqual(now.fields.map(f=>f.name),['名称','电话','成交金额','下次联系','阶段','来源']);assert.equal(now.fields[2].type,'money');assert.equal(entry().values[money],12000);assert.equal(C.table(s,'客户').rows[0].shown[money],'12,000.00');assert.match(last(s).msg,/「意向金额」改叫「成交金额」/)
 refuse(s,{type:'c-ledger',id,remove:['成交金额']},/还有 1 条记录在用/)
 refuse(s,{type:'c-ledger',id,fields:[{name:'阶段',options:['新客户','成交']}]},/选项「在谈」还有 1 条/)
 refuse(s,{type:'c-ledger',id,fields:[{name:'名称',type:'number'}]},/改不成数字.*王姐美容院/)
 refuse(s,{type:'c-ledger',id,fields:[{key:money,name:'电话'}]},/重名/);refuse(s,{type:'c-ledger',id,fields:[{name:'来源'},{name:'来源'}]},/写了两次/);refuse(s,{type:'c-ledger',id,name:'客户'},/没有要改的/)
 // Whole list in a new order; the kept values follow their columns.
 s=act(s,{type:'c-ledger',id,fields:[...now.fields].reverse().map(f=>({...f}))});assert.deepEqual(s.company.ledgers[0].fields.map(f=>f.name),['来源','阶段','下次联系','成交金额','电话','名称'])
 // A type change carries the values over when every one of them can be read.
 s=act(s,{type:'c-ledger',id,fields:[{name:'成交金额',type:'text'}]});assert.equal(entry().values[money],'12000');s=undo(s);assert.equal(entry().values[money],12000)
 s=act(s,{type:'c-ledger',id,remove:['来源'],done:null,about:'谈着的客户'});assert.equal(s.company.ledgers[0].done,null)
 // The key of a removed column is not given to the next one.
 const gone=now.fields.at(-1).key;s=act(s,{type:'c-ledger',id,fields:[{name:'介绍人',type:'person'}]});assert.notEqual(F(s.company.ledgers[0],'介绍人'),gone)
 refuse(s,{type:'c-ledger',name:' 客 户 ',fields:['a']},/已经有台账/);refuse(s,{type:'c-ledger',name:'空的',fields:[]},/至少要有一列/);refuse(s,{type:'c-ledger',name:'a',fields:[{name:'状态',type:'select'}]},/哪些选项/);refuse(s,{type:'c-ledger',name:'a',fields:[{name:'x',type:'constructor'}]},/类型不对/);refuse(s,{type:'c-ledger',name:'a',fields:[{name:'x',remind:3}]},/只有日期列能提醒/);refuse(s,{type:'c-ledger',name:'a',fields:['x'],done:{field:'y',values:['z']}},/没有「y」这一列/);refuse(s,{type:'c-ledger',name:'a',fields:Array.from({length:25},(_,i)=>'列'+i)},/最多 24 列/)
 const odd=act(s,{type:'c-ledger',name:'怪名字',icon:'<img>',fields:[{key:'__proto__',name:'甲'},{key:'constructor',name:'乙'},{key:'ok_key',name:'丙'}]}).company.ledgers[0];assert.deepEqual(odd.fields.map(f=>f.key),['f1','f2','ok_key']);assert.equal(odd.icon,'')
 let many=emptyState();for(let i=0;i<30;i++)many=act(many,{type:'c-ledger',name:'台账'+i,fields:['a']});refuse(many,{type:'c-ledger',name:'再来',fields:['a']},/最多 30 个/)
})

test('删台账：有在用记录不让删；归档的一起删，撤回全部回来',()=>{
 let s=act(withLedger(),{type:'c-entry',ledger:'客户',values:{名称:'甲'}});const id=s.company.ledgers[0].id,e=s.company.entries[0].id
 refuse(s,{type:'c-ledger-remove',id},/还有 1 条在用/)
 s=act(s,{type:'c-entry-archive',id:e});assert.equal(last(s).msg,'已归档台账「客户」的「甲」');refuse(s,{type:'c-entry',id:e,values:{名称:'乙'}},/先恢复/);refuse(s,{type:'c-entry-archive',id:e},/已经归档过/)
 const gone=act(s,{type:'c-ledger-remove',id});assert.equal(gone.company.entries.length,0);assert.match(last(gone).settled,/撤回可以找回来/)
 const r=undo(gone);assert.deepEqual(r.company,s.company)
 const taken=act(gone,{type:'c-ledger',name:'客户',fields:['甲']});assert.throws(()=>undo(taken,last(gone).id),/同名/)
 assert.equal(act(s,{type:'c-entry-archive',id:e,restore:true}).company.entries[0].archived,false)
})

test('记台账：按列名写就行，缺必填、列名不对、值不对都说清楚；改一条只动给出的列',()=>{
 let s=withLedger();const l=()=>s.company.ledgers[0]
 s=act(s,{type:'c-entry',ledger:'客户台账',values:{名称:'王姐美容院',意向金额:'1.2万',下次联系:'1月5日',备注:'朋友介绍'}})
 const e=s.company.entries[0];assert.equal(e.id,last(s).id);assert.equal(e.note,'朋友介绍');assert.equal(last(s).msg,'已记到台账「客户」：王姐美容院，意向金额 12,000.00 元、下次联系 2027-01-05');assert.equal(C.entryTitle(s,e),'王姐美容院')
 s=act(s,{type:'c-entry',id:e.id,values:{阶段:'在谈'}});assert.match(last(s).msg,/王姐美容院，阶段 在谈/)
 s=act(s,{type:'c-entry',id:e.id,values:{阶段:'成交',意向金额:'1.5万',备注:''}});assert.equal(last(s).msg,'台账「客户」已更新：王姐美容院，阶段 在谈 → 成交、意向金额 12,000.00 → 15,000.00 元、备注已更新');assert.equal(last(s).settled,'这条已了结，不再提醒');assert.equal(s.company.entries[0].values[F(l(),'下次联系')],'2027-01-05')
 s=act(s,{type:'c-entry',id:e.id,values:{下次联系:''}});assert.equal(Object.hasOwn(s.company.entries[0].values,F(l(),'下次联系')),false);assert.match(last(s).msg,/下次联系已清空/)
 refuse(s,{type:'c-entry',ledger:'客户',values:{电话:'13800138000'}},/还缺必填的：名称/);refuse(s,{type:'c-entry',id:e.id,values:{名称:''}},/不能清空：名称/);refuse(s,{type:'c-entry',ledger:'客户',values:{名字:'x',金额:3}},/没有这些列：名字、金额。现有：名称、电话/);refuse(s,{type:'c-entry',ledger:'客户',values:{}},/至少填一项/);refuse(s,{type:'c-entry',ledger:'客户'},/写法不对/);refuse(s,{type:'c-entry',ledger:'没有',values:{a:1}},/没有找到台账「没有」，现有：客户/);refuse(emptyState(),{type:'c-entry',ledger:'x',values:{}},/还没有建台账/);refuse(s,{type:'c-entry',id:e.id,values:{阶段:'成交'}},/没有要改的/);refuse(s,{type:'c-entry',ledger:'客户',values:JSON.parse('{"__proto__":"x","名称":"y"}')},/没有这些列/)
 assert.match(last(act(act(s,{type:'c-entry',ledger:'客户',values:{名称:'乙'}}),{type:'c-entry',ledger:'客户',values:{名称:'乙'}})).settled,/记重了/)
 assert.equal(act(s,{type:'c-entry',ledger:'客户',values:{名称:'乙'}},'小鹿').company.entries[0].by,'小鹿');assert.equal(act(s,{type:'c-entry',ledger:'客户',values:{名称:'<b>乙</b>'}}).company.entries[0].values[F(l(),'名称')],'<b>乙</b>','原样保存，由页面负责转义')
 // A project alone is not a name: three payments of one project must be told apart.
 const demo=demoData(d);assert.equal(C.entryTitle(demo,C.entry(demo,'en4')),'光影庭院 第二笔设计费');assert.equal(last(act(demo,{type:'c-entry',ledger:'应收款',values:{项目:'光影庭院',款项:'尾款',金额:1000}})).project,'p0')
})

test('批量记台账：对上的更新、对不上的新增、报准数字；一行有错就整批不写',()=>{
 let s=act(emptyState(),{type:'c-ledger',name:'应收款',fields:[{name:'单号'},{name:'客户'},{name:'金额',type:'money'}]})
 s=act(s,{type:'c-entries',ledger:'应收款',rows:[{单号:'A1',客户:'甲',金额:100},{单号:'A2',客户:'乙',金额:'2万'}]});assert.equal(last(s).msg,'台账「应收款」新增 2 条');const ids=s.company.entries.map(e=>e.id);assert.deepEqual(ids,[last(s).id+'_0',last(s).id+'_1'])
 s=act(s,{type:'c-entries',ledger:'应收款',match:'单号',rows:[{单号:'a1',金额:150},{单号:'A2',金额:30000,客户:''},{单号:'A3',金额:1},{单号:'A4'},{单号:'A3',客户:'丙'},{单号:'A5',金额:5}]})
 assert.equal(last(s).msg,'台账「应收款」新增 3 条，更新 2 条');const t=C.table(s,'应收款',{sort:{field:'单号'}}),k=n=>t.fields.find(f=>f.name===n).key
 assert.equal(t.total,5);assert.deepEqual(t.rows.map(r=>r.values[k('金额')]??null),[150,30000,1,null,5]);assert.equal(t.rows[1].values[k('客户')],'乙','表格里的空格子不会把原来的内容冲掉');assert.equal(t.rows[2].values[k('客户')],'丙');assert.equal(t.rows[0].id,ids[0])
 const same=act(s,{type:'c-entries',ledger:'应收款',match:'单号',rows:[{单号:'A5',金额:5},{}]});assert.equal(last(same).msg,'台账「应收款」没有变化，1 条都和原来一样')
 refuse(s,{type:'c-entries',ledger:'应收款',rows:[{单号:'B1',金额:'x'},{单号:'B2'},{乱列:1},{金额:'y'},{金额:'z'}]},/第 1 行这一列「金额」看不懂「x」.*第 3 行，台账「应收款」没有这些列：乱列.*第 4 行.*另外还有 1 行有问题。这次一行都没有写入/)
 refuse(s,{type:'c-entries',ledger:'应收款',rows:[]},/1 到 500/);refuse(s,{type:'c-entries',ledger:'应收款',rows:Array(501).fill({单号:'x'})},/1 到 500/);refuse(s,{type:'c-entries',ledger:'应收款',rows:[{}]},/都是空的/);refuse(s,{type:'c-entries',ledger:'应收款',match:'编号',rows:[{单号:1}]},/没有「编号」这一列/)
 const twice=act(s,{type:'c-entry',ledger:'应收款',values:{单号:'A1'}});refuse(twice,{type:'c-entries',ledger:'应收款',match:'单号',rows:[{单号:'A1',金额:1}]},/有 2 条记录的「单号」都是「A1」/)
 const big=act(s,{type:'c-entries',ledger:'应收款',rows:Array.from({length:500},(_,i)=>({单号:'N'+i,金额:i}))});assert.equal(big.company.entries.length,505);assert.deepEqual(undo(big).company,s.company)
 const all=act(big,{type:'c-entry-archive',ids:big.company.entries.map(e=>e.id).slice(0,500)});assert.equal(last(all).msg,'已归档台账「应收款」的 500 条记录')
})

test('提醒和日程表：过期、今天、快到了分得清，了结和归档的不再提醒',()=>{
 const s=demoData(d),a=C.alerts(s,d)
 assert.deepEqual(a.map(x=>[x.ref,x.level,x.days]),[['entry:en3','late',-6],['entry:en4','soon',2],['entry:en7','soon',18]]);assert.equal(a[0].text,'应收款「原木公寓 深化阶段款」已过 6 天（约定回款日 12月20日，22,890.00 元）');assert.equal(a[0].field,'约定回款日');assert.equal(a[0].ledgerName,'应收款')
 assert.equal(C.alerts(s,shift(d,2)).find(x=>x.ref==='entry:en4').level,'today');assert(C.alerts(s,shift(d,2)).some(x=>x.ref==='event:ev2'),'日程提前一天提醒')
 assert(C.alerts(s,d,{ahead:30}).some(x=>x.ref==='entry:en5'));assert(!C.alerts(s,d,{ahead:-5}).some(x=>x.ref==='entry:en5'))
 let x=act(s,{type:'c-entry',id:'en3',values:{收付状态:'已收'}});assert(!C.alerts(x,d).some(v=>v.ref==='entry:en3'));x=act(x,{type:'c-entry-archive',id:'en4'});assert(!C.alerts(x,d).some(v=>v.ref==='entry:en4'))
 const g=C.agenda(s,d,shift(d,6),d);assert.deepEqual(g.map(v=>v.date),['2026-12-26','2026-12-27','2026-12-28','2026-12-29'])
 const today=g[0].items,event=today.find(v=>v.ref==='event:ev1');assert.deepEqual(event,{ref:'event:ev1',start:'15:00',end:'16:00',place:'原木公寓现场',who:['蓝雀'],project:'p1',projectName:'原木公寓',status:'',late:false,note:'顺便看看地板基层干透了没有。',kind:'event',id:'ev1',title:'去现场看木作收口'})
 assert(today.some(v=>v.ref==='task:t0'&&v.who[0]==='青松鼠'));assert(today.some(v=>v.ref==='task:t7'&&v.who[0]==='老板'));assert(today.every((v,i)=>!i||today[i-1].start<=v.start));assert(g[2].items.some(v=>v.ref==='entry:en4'&&v.status==='未收'&&v.projectName==='光影庭院'))
 assert.equal(C.agenda(s,shift(d,-1),shift(d,-1),d)[0].items.find(v=>v.ref==='task:t1').late,true)
 // Beyond the range but the reminder starts inside it.
 assert(C.agenda(s,shift(d,9),shift(d,9),d)[0].items.some(v=>v.ref==='entry:en5'&&/1月7日，提前 3 天提醒/.test(v.note)))
 let w=act(s,{type:'o-entry',owner:'self',body:'给物业打电话',due:shift(d,1)});w=act(w,{type:'d-wait',who:'门窗厂',title:'等门窗报价',body:'等门窗报价',due:shift(d,1)});const tomorrow=C.agenda(w,shift(d,1),shift(d,1),d)[0].items
 assert(tomorrow.some(v=>v.kind==='todo'&&v.title==='给物业打电话'));assert(tomorrow.some(v=>v.kind==='work'&&v.who[0]==='门窗厂'&&v.status==='等对方'))
 // A form sent for a task is the same piece of work, so it is listed once.
 const sent=act(s,{type:'d-send',kind:'task',task:'t4',title:'核对石材增项报价',body:'核对',due:shift(d,1)});assert.equal(C.agenda(sent,shift(d,1),shift(d,1),d)[0].items.filter(v=>v.title==='核对石材增项报价').length,1)
 assert.throws(()=>C.agenda(s,'x',d),/日期范围/);assert(C.agenda(act(emptyState(),{type:'c-event',title:'打卡',on:'2020-01-01',repeat:'daily'}),'2020-01-01','2199-12-31',d).length<=801)
})

test('查台账：筛选、搜索、排序、分组、合计、分页',()=>{
 const s=demoData(d),t=(o,l='应收款')=>C.table(s,l,{day:d,...o}),ids=x=>x.rows.map(r=>r.id)
 assert.equal(t({}).total,4);assert.deepEqual(t({}).sums,{amount:130250});assert.deepEqual(t({where:[{field:'收付状态',op:'!=',value:'已收'}]}).sums,{amount:104650})
 assert.deepEqual(ids(t({where:[{field:'金额',op:'>=',value:'2.5万'}]})),['en4','en6']);assert.deepEqual(ids(t({where:[{field:'due',op:'<',value:'今天'}]})),['en3','en6']);assert.deepEqual(ids(t({where:{field:'约定回款日',op:'=',value:'2026-12'}})),['en3','en4']);assert.deepEqual(ids(t({where:[{field:'约定回款日',op:'>',value:'2026-12'}]})),['en5'])
 assert.deepEqual(ids(t({where:[{field:'项目',value:'光影庭院'}]})),['en4']);assert.deepEqual(ids(t({where:[{field:'项目',op:'has',value:'小院'}]})),['en6']);assert.deepEqual(ids(t({where:[{field:'收付状态',value:['未收','部分收到']}]})),['en3','en4','en5']);assert.deepEqual(ids(t({where:[{field:'备注',op:'filled'}]})),['en3','en5'])
 assert.deepEqual(ids(t({q:'光影 设计费'})),['en4']);assert.deepEqual(ids(t({q:'61760'})),['en4']);assert.deepEqual(ids(t({q:'没有的'})),[])
 assert.deepEqual(ids(t({sort:{field:'金额',dir:'desc'}})),['en4','en6','en3','en5']);assert.deepEqual(ids(t({sort:{field:'收付状态'},limit:2,offset:1})),['en4','en5']);assert.equal(t({limit:0}).rows.length,0);assert.equal(t({limit:0}).total,4)
 assert.deepEqual(t({group:'收付状态'}).groups,[{key:'未收',count:2,sums:{amount:84650}},{key:'部分收到',count:1,sums:{amount:20000}},{key:'已收',count:1,sums:{amount:25600}}]);assert.deepEqual(t({group:'约定回款日',sum:'金额'}).groups.map(g=>g.key),['2026-11','2026-12','2027-01'])
 assert.throws(()=>t({where:[{field:'乱',value:1}]}),/没有「乱」这一列，现有：/);assert.throws(()=>t({where:[{field:'金额',op:'constructor',value:1}]}),/不认识/);assert.throws(()=>t({where:[{field:'款项',op:'>',value:'a'}]}),/不能比大小/);assert.throws(()=>t({where:[{field:'收付状态',value:'付了'}]}),/只能选/);assert.throws(()=>t({sum:['款项']}),/不能合计/);assert.throws(()=>t({},'没有'),/没有找到台账/)
 const old=act(s,{type:'c-entry-archive',id:'en6'});assert.equal(C.table(old,'应收款').total,3);assert.deepEqual(C.table(old,'应收款',{archived:true}).rows.map(r=>r.id),['en6']);assert.equal(C.table(old,'应收款',{archived:'all'}).total,4)
 assert.equal(C.ledger(s,'应收').id,'lg_due');assert.equal(C.ledger(s,'lg_due').name,'应收款');assert.equal(C.ledger(s,'应收款台账').id,'lg_due');assert.equal(C.ledger(s,''),null);assert.equal(C.ledger(act(s,{type:'c-ledger',name:'应收票据',fields:['a']}),'应收'),null,'两个都像就不猜')
 // Empty cells sort last in both directions.
 let e=act(emptyState(),{type:'c-ledger',name:'甲',fields:['名',{name:'数',type:'number'}]});e=act(e,{type:'c-entries',ledger:'甲',rows:[{名:'空'},{名:'二',数:2},{名:'一',数:1}]});for(const dir of ['asc','desc'])assert.equal(C.table(e,'甲',{sort:{field:'数',dir}}).rows.at(-1).title,'空')
 const m=C.summary(s,d);assert.deepEqual(m.missing,['address']);assert.deepEqual(m.ledgers.find(l=>l.id==='lg_due'),{id:'lg_due',name:'应收款',count:4,open:3,late:1,sums:{金额:104650}});assert(m.today.some(x=>x.ref==='event:ev1'));assert(m.week>=m.today.length);assert.equal(m.agents,0)
 assert(C.lookup(s,'光影',{day:d}).some(x=>x.ref==='entry:en4'));assert(C.lookup(s,'例会').some(x=>x.ref==='event:ev0'));assert.deepEqual(C.lookup(s,''),[]);assert.equal(C.lookup(s,'庭院',{limit:1}).length,1)
})

test('公司档案和岗位助手：只改给出的，写错的说清楚；撤回只看这一步动过的几项',()=>{
 let s=act(emptyState(),{type:'c-profile',set:{industry:'餐饮',address:'示例路 1 号'}});assert.equal(last(s).msg,'公司档案已更新：行业、地址');const first=last(s).id
 s=act(s,{type:'c-profile',set:{goals:'再开一家店'}});refuse(s,{type:'c-profile',set:{goals:'再开一家店'}},/没有要改的/);refuse(s,{type:'c-profile',set:{phone:'1'}},/没有「phone」这一项/);refuse(s,{type:'c-profile',set:JSON.parse('{"__proto__":"x"}')},/没有/);refuse(s,{type:'c-profile'},/请写/);refuse(s,{type:'c-profile',set:{industry:'长'.repeat(61)}},/行业最多 60 字/)
 const r=undo(s,first);assert.deepEqual([r.company.profile.industry,r.company.profile.address,r.company.profile.goals],['','','再开一家店'])
 s=act(s,{type:'c-profile',set:{industry:'茶饮'}});assert.throws(()=>undo(s,first),/后来又改过/)
 s=act(s,{type:'c-agent',name:'财务',role:'管应收应付',brief:'先看应收款',tools:['query_ledger'],skills:'对账、催款'});const id=last(s).id;assert.deepEqual(s.company.agents[0],{id,name:'财务',role:'管应收应付',brief:'先看应收款',skills:['对账','催款'],tools:['query_ledger'],pack:'',paused:false})
 s=act(s,{type:'c-agent',id,paused:true});assert.equal(last(s).msg,'岗位助手「财务」已停用');assert.equal(s.company.agents[0].role,'管应收应付');refuse(s,{type:'c-agent',name:'财 务'},/已经有/);refuse(s,{type:'c-agent',id,paused:true},/没有要改的/);s=act(s,{type:'c-agent-remove',id});assert.equal(s.company.agents.length,0);refuse(s,{type:'c-agent-remove',id},/找不到/)
})

test('装行业包：台账、岗位助手、经验一次装好；再装不重复，升级只补缺的，一步撤回',()=>{
 const pack={type:'c-pack',id:'beauty',name:'美业门店',rev:1,ledgers:[{slug:'cards',name:'会员卡',fields:[{key:'who',name:'会员',type:'text',required:true},{key:'left',name:'余额',type:'money'}]},{slug:'contract',name:'合同',fields:[{key:'kind',name:'合同类型',type:'text'},{name:'客户'}]}],agents:[{slug:'front',name:'前台',role:'接待'}],lessons:[{id:'first_visit',text:'新客第一次来先做皮肤检测，再推荐项目。',kind:'通用做法',do:['先问过敏史']},{id:'second',text:'充值前把规则念一遍。'}]}
 const base=demoData(d),s=act(base,pack);assert.equal(last(s).msg,'已装入行业包「美业门店」：台账 1 个、岗位助手 1 个、经验 2 条');assert.equal(last(s).settled,'已有的台账保留原来的内容，「合同」补了 1 列')
 assert.deepEqual(s.company.ledgers.map(l=>l.name),['会员卡','合同','应收款','证照']);assert.equal(s.company.ledgers[0].id,'cards');assert.equal(s.company.ledgers[0].pack,'beauty');assert.equal(C.ledger(s,'合同').id,'lg_contract');assert.deepEqual(s.company.packs,[{id:'beauty',rev:1,name:'美业门店',on:d}]);assert.deepEqual(s.practice.lessons.slice(0,2).map(x=>[x.slug,x.source.kind,x.status]),[['second','pack','试用'],['first-visit','pack','试用']]);assert.equal(s.tasks.length,base.tasks.length)
 const again=act(s,pack);assert.match(last(again).msg,/没有要补的内容/);assert.deepEqual(again.company,s.company);assert.equal(again.practice.lessons.length,s.practice.lessons.length)
 // The boss renamed a ledger and switched a lesson off: an upgrade respects both.
 let mine=act(s,{type:'c-ledger',id:'cards',name:'储值卡'});mine=act(mine,{type:'sk-note-status',id:mine.practice.lessons[1].id,status:'停用'});const up=act(mine,{...pack,rev:2,ledgers:[{slug:'cards',name:'会员卡',fields:[...pack.ledgers[0].fields,{key:'until',name:'有效期',type:'date',remind:15}]}]})
 assert.equal(up.company.ledgers.filter(l=>l.pack==='beauty').length,1);assert.equal(up.company.ledgers[0].name,'储值卡');assert.equal(up.company.ledgers[0].fields.length,3);assert.equal(up.company.packs[0].rev,2);assert.equal(up.practice.lessons.length,s.practice.lessons.length)
 const r=undo(s);assert.deepEqual(r.company,base.company);assert.equal(r.practice.lessons.length,base.practice.lessons.length)
 const used=act(s,{type:'c-entry',ledger:'会员卡',values:{会员:'甲'}});assert.throws(()=>undo(used,last(s).id),/后来又记了内容/)
 refuse(base,{type:'c-pack',id:'../x'},/标识/);refuse(base,{...pack,ledgers:[{name:'坏',fields:[]}]},/行业包里的台账「坏」有问题/);refuse(base,{...pack,lessons:[{id:'x',text:'甲',kind:'没有的'}]},/行业包里的经验「甲」有问题/)
})

test('每个命令都能撤回到原样，外部身份写入不占撤回记录',()=>{
 let s=withLedger(demoData(d));const id=s.company.ledgers[0].id
 s=back(s,{type:'c-event',title:'甲',on:'2026-12-30',start:'10:00'});const ev=s.company.events[0].id
 s=back(s,{type:'c-event',id:ev,on:'2026-12-31',note:'改'});back(s,{type:'c-event-status',id:ev,status:'done'});back(s,{type:'c-event-status',id:'ev0',status:'cancelled',on:'2026-12-28'});back(s,{type:'c-event-status',id:'ev0',status:'done',on:'2026-12-21'})
 s=back(s,{type:'c-events',items:[{uid:'a',title:'乙',on:'2027-01-01'},{uid:'b',title:'丙',on:'2027-01-02'}]});back(s,{type:'c-events',items:[{uid:'a',title:'乙改',on:'2027-01-01'},{uid:'c',title:'丁',on:'2027-01-02'}]})
 back(s,{type:'c-ledger',name:'新台账',fields:['a']});back(s,{type:'c-ledger',id,name:'客户表',fields:[{name:'来源'}],remove:['电话']})
 s=back(s,{type:'c-entry',ledger:id,values:{名称:'甲'}});const en=s.company.entries[0].id;back(s,{type:'c-entry',id:en,values:{阶段:'在谈'},note:'x'});back(s,{type:'c-entries',ledger:id,match:'名称',rows:[{名称:'甲',阶段:'成交'},{名称:'乙'}]});back(s,{type:'c-entry-archive',ids:[en,'en0','en3']})
 const spare=act(s,{type:'c-ledger',name:'空',fields:['a']});back(spare,{type:'c-ledger-remove',id:spare.company.ledgers[0].id})
 s=back(s,{type:'c-agent',name:'财务'});back(s,{type:'c-agent',id:s.company.agents[0].id,role:'对账'});back(s,{type:'c-agent-remove',id:s.company.agents[0].id});back(s,{type:'c-profile',set:{address:'示例路',industry:'餐饮'}})
 back(s,{type:'c-pack',id:'base',name:'通用',rev:1,ledgers:[{slug:'assets',name:'设备',fields:['名称']}],agents:[{slug:'hr',name:'人事'}]})
 const steps=s.undo.length,ext=act(s,{type:'c-event',title:'外部',on:'2027-01-03'},'外部助手');assert.equal(ext.undo.length,steps);assert.equal(last(ext).via,'外部助手')
})

test('撤回会先看后来有没有人动过：台账里又记了东西、列改过、项目还有日程在用',()=>{
 let s=withLedger();const made=last(s).id,id=s.company.ledgers[0].id
 s=act(s,{type:'c-entry',ledger:id,values:{名称:'甲',电话:'13800138000'}});const e=last(s).id
 assert.equal(undoList(s).find(x=>x.id===made).can,false);assert.throws(()=>undo(s,made),/后来又记了内容/)
 s=act(s,{type:'c-entry',id:e,values:{电话:''}});const cleared=last(s).id
 s=act(s,{type:'c-ledger',id,remove:['电话']});assert.throws(()=>undo(s,cleared),/列后来改过/)
 let p=act(emptyState(),{type:'o-project',name:'新店装修'});const step=last(p).id;p=act(p,{type:'c-event',title:'量房',on:'2026-12-30',project:'新店装修'});assert.throws(()=>undo(p,step),/后来又用上了/)
 // A project or colleague that is gone does not make the data unreadable or the backup fail.
 const lost=structuredClone(demoData(d));lost.company.entries[0].values.project='i0a1b2c3d-1111-4222-8333-444455556666';lost.company.events[1].project='gone';assert.equal(brokenLink(lost),'');assert.doesNotThrow(()=>auditState(lost,new Set()));assert.doesNotThrow(()=>{C.agenda(lost,d,shift(d,7),d);C.summary(lost,d);C.table(lost,'合同')})
 lost.company.entries[0].ledger='nowhere';assert.match(brokenLink(lost),/所属台账/);assert.throws(()=>auditState(lost,new Set()),/所属台账/)
 const twin=demoData(d);twin.company.events.push(structuredClone(twin.company.events[0]));assert.throws(()=>auditState(twin,new Set()),/重复/)
 const report=auditState(demoData(d),new Set());assert.deepEqual([report.events,report.ledgers,report.entries],[5,3,9]);const before=emptyState();delete before.company;assert.equal(auditState({...before,practice:undefined},new Set()).entries,0)
})

test('每个命令每一格都塞进乱七八糟的内容：要么用中文说清楚，要么写成一份完好、能撤回的数据',()=>{
 const base=demoData(d),was=JSON.stringify(base.company)
 const junk=[null,'',' ',0,-1,1e308,true,[],[null],[[]],{},{a:1},'__proto__','constructor','长'.repeat(1e5),'\u202e\u0000<script>alert(1)</script>','2026-02-30',[{id:'__proto__'}],JSON.parse('{"__proto__":{"polluted":1}}'),JSON.parse('{"toString":null,"valueOf":null}')]
 const commands=[{type:'c-profile',set:{about:'a'}},{type:'c-event',title:'t',on:d,start:'10:00',end:'11:00',place:'p',who:['a'],project:'p0',note:'n',repeat:'weekly',until:'2027-02-01',remind:1},{type:'c-event',id:'ev1',title:'t2',on:d},{type:'c-event-status',id:'ev0',status:'cancelled',on:'2026-12-28'},{type:'c-events',source:'s',label:'l',items:[{uid:'u',title:'t',on:d}],gone:['v']},{type:'c-ledger',name:'n',icon:'i',about:'a',fields:[{name:'a',type:'select',options:['x'],required:true}],done:{field:'a',values:['x']}},{type:'c-ledger',id:'lg_due',name:'n2',fields:[{name:'款项',type:'long'}],remove:[],done:null},{type:'c-ledger-remove',id:'lg_paper'},{type:'c-entry',ledger:'应收款',values:{金额:1},note:'n'},{type:'c-entry',id:'en3',values:{金额:1},note:'n'},{type:'c-entries',ledger:'应收款',match:'款项',rows:[{款项:'a'}]},{type:'c-entry-archive',ids:['en3'],id:'en4',restore:false},{type:'c-agent',name:'a',role:'r',brief:'b',tools:['t'],skills:['s'],paused:false},{type:'c-agent-remove',id:'x'},{type:'c-pack',id:'p',name:'n',rev:1,ledgers:[{slug:'l',name:'新',fields:['a']}],agents:[{slug:'a',name:'b'}],lessons:[{id:'l',text:'t'}]},{type:'c-pack',id:'p',name:'n',rev:1,ledgers:[{slug:'l',name:'应收款',fields:['a']}]}]
 let accepted=0
 const run=c=>{let next
  try{next=act(base,c)}catch(e){assert.match(e.message,/^[\u4e00-\u9fff「]/,c.type+'：'+e.message);assert.doesNotMatch(e.message,/Cannot |is not a function|is not iterable|undefined|Invalid /,c.type+'：'+e.message);assert(e.message.length<700,c.type);return}
  accepted++;assert.equal(brokenLink(next),'');assert.doesNotThrow(()=>auditState(next,new Set()),c.type);assert.equal(JSON.stringify(fill(JSON.parse(JSON.stringify(next)))),JSON.stringify(next),c.type)
  C.agenda(next,d,shift(d,31),d);C.alerts(next,d);C.summary(next,d);C.lookup(next,'a');for(const l of next.company.ledgers)C.table(next,l.id)
  assert.doesNotMatch(last(next).msg+(last(next).settled||''),/undefined|NaN|\[object/);// A command that changed nothing leaves no step to take back.
  if(next.undo[0]?.id===last(next).id)next=undo(next)
  assert.equal(JSON.stringify(next.company),was,c.type)
 }
 for(const c of commands)for(const k of Object.keys(c).filter(k=>k!=='type'))for(const j of junk){
  run({...c,[k]:j});const inner=Array.isArray(c[k])?c[k][0]:c[k]
  if(inner&&typeof inner==='object')for(const kk of Object.keys(inner)){const x={...inner,[kk]:j};run({...c,[k]:Array.isArray(c[k])?[x]:x})}
 }
 assert(accepted>200);assert.equal({}.polluted,undefined);assert.equal(JSON.stringify(base.company),was)
})

test('有等外部的人回话的事，撤回前的关联检查照样起作用',()=>{
 const s=act(demoData(d),{type:'d-wait',who:'门窗厂',title:'等门窗报价',body:'等门窗报价',due:shift(d,1)});assert.equal(brokenLink(s),'')
 const bad=structuredClone(s);bad.dispatch.work[0].wait.who='';assert.match(brokenLink(bad),/派活关联/)
})

test('改一条台账只传一条的变化量；旧快照第一次写入时把公司资料整个带上',()=>{
 let s=withLedger();s=act(s,{type:'c-entries',ledger:'客户',rows:Array.from({length:400},(_,i)=>({名称:'客户'+i,意向金额:i}))})
 const pass=(a,c)=>{const b=act(a,c),x=Delta.diff(a,b);assert.deepEqual(Delta.patch(a,x),b);return {b,company:x.o.company,size:JSON.stringify(x.o.company).length}}
 const whole=JSON.stringify(s.company).length,id=s.company.entries[200].id
 const edit=pass(s,{type:'c-entry',id,values:{阶段:'在谈'}});assert.deepEqual(Object.keys(edit.company.o),['entries']);assert.equal(edit.company.o.entries.a.p.length,1);assert(edit.size<500&&whole>40000,edit.size+' / '+whole)
 const add=pass(s,{type:'c-entry',ledger:'客户',values:{名称:'新来的'}});assert.equal(add.company.o.entries.a.h.length,1);assert(add.size<400)
 assert(pass(s,{type:'c-event',title:'甲',on:d}).size<500);assert(pass(s,{type:'c-profile',set:{goals:'一'}}).size<100);assert(pass(s,{type:'c-entry-archive',ids:[id]}).size<400);assert(pass(add.b,{type:'undo',key:last(add.b).id}).size<200)
 const old=structuredClone(emptyState());delete old.company;const x=pass(old,{type:'c-event',title:'甲',on:d});assert(x.company.$.events.length===1)
})

test('页面和服务器用同一份代码：打包后排在业务规则前面，离线版结果和服务器一致',()=>{
 const html=build(true),i=html.indexOf('const Company=(()=>{'),j=html.indexOf('function emptyState(){');assert(i>0&&j>i)
 // The same files in the same order as the page, without the parts that need a browser.
 const src=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8').replace(/^import .+$/gm,'').replace(/^export /gm,'')
 const page=new Function('"use strict";'+['owner.mjs','dispatch.mjs','form-core.mjs','employee.mjs','starter.mjs','quotes.mjs','practice.mjs','company.mjs','domain.mjs'].map(src).join('\n')+'\nreturn {Company,change,demoData}')()
 assert.equal(JSON.stringify(page.demoData(d)),JSON.stringify(demoData(d)))
 const c={type:'c-entry',ledger:'应收款',values:{项目:'光影庭院',款项:'尾款',金额:'1.2万'}};assert.equal(JSON.stringify(page.change(page.demoData(d),c,d,'same')),JSON.stringify(change(demoData(d),c,d,'same')))
 assert.doesNotMatch(readFileSync(new URL('../src/company.mjs',import.meta.url),'utf8'),/^import /m)
})

test('示例公司：人和项目都对得上，换哪一天打开都说得通',()=>{
 for(const day of ['2026-12-26','2027-01-01','2027-03-01','2028-02-29','2026-12-28']){
  const s=demoData(day),c=s.company,people=new Set(s.people.map(p=>p.name)),projects=new Set(s.projects.map(p=>p.id));assert.doesNotThrow(()=>auditState(s,new Set()))
  for(const e of c.events){assert(e.who.every(x=>people.has(x)));assert(!e.project||projects.has(e.project));assert(C.occurrences(e,e.on,e.on).length)}
  assert(C.agenda(s,day,day,day)[0].items.some(x=>x.kind==='event'&&x.start));assert(c.events.some(e=>e.repeat==='weekly'&&e.on<day));const a=C.alerts(s,day);assert(a.some(x=>x.level==='late')&&a.some(x=>x.level==='soon'))
  for(const e of c.entries){const l=C.ledger(s,e.ledger);for(const [k,v] of Object.entries(e.values)){const f=l.fields.find(x=>x.key===k);assert.equal(C.normalize(s,f,v,day),v)}}
 }
})
test('选项后面多说了几个字也认得；分不清是哪一个的，还是请他选',()=>{
 let s=act(emptyState(),{type:'c-ledger',name:'变更',fields:[{name:'事',type:'text',required:true},{name:'谁提的',type:'select',options:['客户','设计','现场']},{name:'进度',type:'select',options:['已退','已退款']}]})
 const id=s.company.ledgers[0].id,by=k=>s.company.ledgers[0].fields.find(f=>f.name===k).key
 s=act(s,{type:'c-entry',ledger:id,values:{事:'换地板',谁提的:'客户王先生',进度:'已退款'}});assert.equal(s.company.entries[0].values[by('谁提的')],'客户');assert.equal(s.company.entries[0].values[by('进度')],'已退款')
 refuse(s,{type:'c-entry',ledger:id,values:{事:'换灯',谁提的:'王先生'}},/只能选：客户、设计、现场/);refuse(s,{type:'c-entry',ledger:id,values:{事:'换灯',进度:'已退款一半'}},/只能选/)
})
