// 第六轮收尾 dfix：一个真实模型当了一天「老板的 AI」后发现的 D1–D7。表格用例为主；人名、公司、项目全部虚构。
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,realpathSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
process.env.STUDIO_WATCH_SETTLE='0'
const {change,demoData,emptyState,inboxCheck,inboxPreview,inboxWhat,inboxPlayed,inboxBulkSkip,inboxGroups,promiseTitle,onInboxTrouble,INBOX_BROKEN,INBOX_CHECK_BROKEN,shift}=await import('../src/domain.mjs')
const {Owner}=await import('../src/owner.mjs')
const {Dispatch}=await import('../src/dispatch.mjs')
const {ChatParse}=await import('../src/chat-parse.mjs')
const {AIPrompt}=await import('../src/ai-prompt.mjs')
const {app}=await import('../src/server.mjs')
const d='2026-12-21'
let n=0
const act=(s,c,via)=>change(s,c,d,'df'+(++n),via)
const mine={kind:'agent',name:'Claude',ref:''}
const propose=(s,items)=>act(s,{type:'inbox-add',by:'tok_c',items:items.map(x=>({source:mine,...x}))},'外部助手 · Claude')
// The proposals below speak of 设计深化: a design firm, as it was before phases followed the trade.
const studio=(s=emptyState())=>({...s,company:{...s.company,profile:{...s.company?.profile,industry:'室内设计'}}})
const lastOpen=(s,kind)=>s.inbox.find(x=>x.kind===kind&&x.status==='open')
// What the boss or the AI may read: plain unsegmented text, never a program error.
const human=(t,where)=>{assert(/[\u4e00-\u9fa5]/.test(String(t)),where+'：'+t);assert.doesNotMatch(String(t),/Cannot|undefined|TypeError|ReferenceError|is not a function|reading '|null/,where)}

// ---------------- D1 ----------------
test('D1(a) 改项目：目标项目还在待确认里，预览、检查、list_inbox 的说法都是「改项目「X」：…（要先确认新增的「X」，这条才能确认）」',()=>{
 let s=propose(studio(),[{kind:'project',payload:{name:'茶室样例甲',brief:'茶空间'}}])
 const item={kind:'project-update',payload:{project:'茶室样例甲',set:{phase:'设计深化',client:'小海鸥'}}}
 const c=inboxCheck(s,{source:mine,...item},d)
 assert.equal(c.ok,true,c.problems.join());assert.match(c.what,/^改项目「茶室样例甲」：阶段 需求沟通 → 设计深化；客户 没写 → 小海鸥$/)
 assert.equal(c.warn,'要先确认新增的「茶室样例甲」，这条才能确认')
 s=propose(s,[item])
 const x=lastOpen(s,'project-update'),p=inboxPreview(s,x,d)
 assert.equal(p.ok,false);assert.deepEqual(p.waitFor,['茶室样例甲']);human(p.text,'预览')
 const want='改项目「茶室样例甲」：阶段 需求沟通 → 设计深化；客户 没写 → 小海鸥（要先确认新增的「茶室样例甲」，这条才能确认）'
 assert.equal(inboxWhat(s,x,d),want)
 assert.equal(c.what+'（'+c.warn+'）',want,'提议时和 list_inbox 一样')
 assert.throws(()=>act(s,{type:'inbox-accept',id:x.id}),/^Error: 没能确认：要先确认新增的「茶室样例甲」，这条才能确认$/)
 // 先确认新项目，再确认这条
 s=act(s,{type:'inbox-accept',id:lastOpen(s,'project').id})
 assert.equal(inboxPreview(s,x,d).ok,true)
 s=act(s,{type:'inbox-accept',id:x.id})
 const pr=s.projects.find(v=>v.name==='茶室样例甲');assert.equal(pr.phase,'设计深化');assert.equal(pr.client,'小海鸥')
})

// One state with everything an 「改已有的事」 proposal can point at in its three bad situations.
function world(){
 let s=propose(demoData(d),[
  {kind:'project',payload:{name:'新项目甲',brief:'还没确认'}},
  {kind:'person',payload:{name:'金燕',role:'助理设计'}},
  {kind:'task',payload:{body:'整理现场照片',owner:'我'}},
  {kind:'lesson',payload:{problem:'踢脚线高度漏标',fix:'立面统一标踢脚'}}
 ])
 // 已删的：一个项目从库里没了（旧提议还指着它）、一位同事离岗、一件事作废、一条技能删了。
 s=act(s,{type:'transfer',id:'u4',next:'self',confirm:true})
 s=act(s,{type:'o-cancel',id:'t5',reason:'不做了'})
 return s
}
const pendingTask=s=>s.inbox.find(x=>x.kind==='task'&&x.status==='open').id
test('D1(b) 改已有的事的每一种 × 目标还没确认 / 不存在 / 已删：预览、检查、确认都是人话，等的写清等谁',()=>{
 const base=world()
 const gone=st=>{const s=structuredClone(st);s.projects=s.projects.filter(p=>p.name!=='书墙小宅');s.practice.skills=s.practice.skills.filter(f=>f.id!=='dining');return s}
 const rows=[
  // [种类, 情况, payload, 预览要说的, 等的名字（还没确认时）]
  ['project-update','还没确认',{project:'新项目甲',set:{phase:'概念设计'}},/要先确认新增的「新项目甲」/,'新项目甲'],
  ['project-update','不存在',{project:'没有的项目',set:{phase:'概念设计'}},/没认出项目「没有的项目」/],
  ['project-update','已删',{project:'书墙小宅',set:{phase:'设计深化'}},/没认出项目「书墙小宅」/,null,gone],
  ['project-update','已交付',{project:'借景小院',set:{phase:'设计深化'}},/已经交付了/],
  ['person-update','还没确认',{who:'金燕',set:{team:'二组'}},/要先确认新增的「金燕」/,'金燕'],
  ['person-update','不存在',{who:'没这人',set:{team:'二组'}},/没认出「没这人」是谁/],
  ['person-update','已删',{who:'紫兔',set:{team:'二组'}},/「紫兔」已经离岗了/],
  ['alias','还没确认',{name:'燕燕',is:'金燕'},/要先确认新增的「金燕」/,'金燕'],
  ['alias','不存在',{name:'老紫',is:'访客丁'},/没认出「访客丁」是谁/],
  ['alias','已删',{name:'兔兔',is:'紫兔'},/「紫兔」已经离岗了/],
  ['update','还没确认',{ref:'task:t0',project:'新项目甲'},/要先确认新增的「新项目甲」/,'新项目甲'],
  ['update','不存在',{ref:'task:nope',due:'2026-12-30'},/没找到这件事/],
  ['update','已删',{ref:'task:t5',due:'2026-12-30'},/已经作废了/],
  ['review','还没确认',s=>({ref:'task:'+pendingTask(s),verdict:'pass'}),/还在待确认里/],
  ['review','不存在',{ref:'work:nope',verdict:'pass'},/没找到这件事/],
  ['review','已删',{ref:'task:t5',verdict:'pass'},/已经作废了/],
  ['mark','还没确认',s=>({ref:pendingTask(s),action:'nudged'}),/还在待确认里/],
  ['mark','不存在',{ref:'task:nope',action:'nudged'},/没找到这件事/],
  ['mark','已删',{ref:'task:t5',action:'cancel'},/已经作废了/],
  ['result','还没确认',s=>({ref:'task:'+pendingTask(s),text:'照片整理好了'}),/还在待确认里/],
  ['result','不存在',{ref:'task:nope',text:'做好了'},/没找到这件事/],
  ['result','已删',{ref:'task:t5',text:'做好了'},/已经作废了/],
  ['skill-use','还没确认',{skill:'踢脚线高度漏标',outcome:'helped'},/技能「踢脚线高度漏标」还在待确认里/],
  ['skill-use','不存在',{skill:'没有的技能',outcome:'helped'},/没找到技能「没有的技能」/],
  ['skill-use','已删',{skill:'skill:dining',outcome:'helped'},/没找到技能/,null,gone],
  ['case','还没确认',{problem:'吊顶标高错',approach:'复尺',result:'改好',project:'新项目甲'},/要先确认新增的「新项目甲」/,'新项目甲'],
  ['case','不存在',{skill:'没有的技能',problem:'吊顶标高错',approach:'复尺',result:'改好'},/没找到技能/],
  ['case','已删',{problem:'吊顶标高错',approach:'复尺',result:'改好',project:'书墙小宅'},/没认出项目「书墙小宅」/,null,gone]
 ]
 const kinds=new Set(rows.map(r=>r[0]))
 for(const k of ['review','update','mark','result','skill-use','case','person-update','alias','project-update'])assert(kinds.has(k),'表里要有 '+k)
 for(const [kind,when,pay,say,wait,shape] of rows){
  const name=kind+' · '+when
  let s=base
  const payload=typeof pay==='function'?pay(s):pay
  // 提议时（inboxCheck）
  const c=inboxCheck(shape?shape(s):s,{source:mine,kind,payload},d)
  if(wait){assert.equal(c.ok,true,name+' '+c.problems.join());assert.match(c.warn,say,name);human(c.what,name)}
  else{assert.equal(c.ok,false,name);c.problems.forEach(p=>human(p,name));assert.match(c.problems.join(),say,name)}
  // 已经在待确认里（例如升级前存下的，或目标后来才被删）：预览、list_inbox 的说法、页面分组、确认
  s=propose(s,[{kind,payload}])
  if(shape)s=shape(s)
  const x=s.inbox.find(v=>v.kind===kind&&v.status==='open'&&JSON.stringify(v.payload)===JSON.stringify(payload))
  assert(x,name+' 放进去了')
  const p=inboxPreview(s,x,d)
  assert.equal(p.ok,false,name);human(p.text,name);assert.match(p.text,say,name)
  const w=inboxWhat(s,x,d);human(w,name)
  if(wait)assert.match(w,new RegExp('（要先确认新增的「'+wait+'」，这条才能确认）$'),name+'：'+w)
  for(const g of inboxGroups(s,d))for(const it of g.items)human(it.preview.text,name+' 分组')
  let err=''
  try{act(s,{type:'inbox-accept',id:x.id})}catch(e){err=e.message}
  assert.match(err,/^没能确认：/,name);human(err,name)
 }
})

test('D1(c) 预览和检查里的程序异常：老板和 AI 只看到一句人话，异常记进日志',()=>{
 const seen=[]
 onInboxTrouble((e,x)=>seen.push([e.constructor.name,x.kind]))
 try{
  let s=propose(demoData(d),[{kind:'project-update',payload:{project:'书墙小宅',set:{phase:'设计深化'}}}])
  const bad=structuredClone(s);bad.projects=[null,...bad.projects]
  const x=lastOpen(bad,'project-update')
  const p=inboxPreview(bad,x,d)
  assert.equal(p.ok,false);assert.equal(p.text,INBOX_BROKEN)
  assert.equal(inboxWhat(bad,x,d),INBOX_BROKEN)
  const c=inboxCheck(bad,{source:mine,kind:'project-update',payload:{project:'书墙小宅',set:{phase:'施工落地'}}},d)
  assert.deepEqual(c.problems,[INBOX_CHECK_BROKEN])
  assert.throws(()=>act(bad,{type:'inbox-accept',id:x.id}),e=>e.message==='没能确认：'+INBOX_BROKEN)
  assert(seen.length>=3&&seen.every(([k,kind])=>k==='TypeError'&&kind==='project-update'),JSON.stringify(seen))
  for(const t of [INBOX_BROKEN,INBOX_CHECK_BROKEN])human(t,'兜底')
 }finally{onInboxTrouble(null)}
})

test('D1(e) 升级前存进库里的改项目提议（目标当时还在待确认）：升级后能正常显示，确认新项目后能确认',()=>{
 // 和旧版本存下的一模一样：两条 open 的提议，第二条指着第一条要新建的项目。
 const old={...studio(),rev:9,inbox:[
  {id:'old_1',at:d,source:{kind:'agent',name:'Claude',ref:''},kind:'project-update',payload:{project:'茶室样例甲',set:{phase:'设计深化',client:'小海鸥'}},quote:'',speaker:'',when:'',confidence:0.7,status:'open',decidedAt:'',result:null,key:'k1',via:'外部助手 · Claude',by:'tok_c'},
  {id:'old_0',at:d,source:{kind:'agent',name:'Claude',ref:''},kind:'project',payload:{name:'茶室样例甲',brief:'茶空间'},quote:'',speaker:'',when:'',confidence:0.7,status:'open',decidedAt:'',result:null,key:'k0',via:'外部助手 · Claude',by:'tok_c'}
 ]}
 let s=old
 const x=s.inbox[0]
 assert.equal(inboxWhat(s,x,d),'改项目「茶室样例甲」：阶段 需求沟通 → 设计深化；客户 没写 → 小海鸥（要先确认新增的「茶室样例甲」，这条才能确认）')
 s=act(s,{type:'inbox-accept',id:'old_0'})
 s=act(s,{type:'inbox-accept',id:'old_1'})
 assert.equal(s.projects[0].phase,'设计深化');assert.equal(s.inbox.find(v=>v.id==='old_1').status,'accepted')
})

// ---------------- D2 ----------------
test('D2 往年项目表：中止、取消这类的行不变成进行中的项目，导入结果说明几行没登记；已交付照旧，进行中照旧',()=>{
 const rows=[
  // [状态, 交付日期, 应该：'stop' 不提 / 'past' 登记已交付 / 'live' 新建进行中]
  ['中止','','stop'],['项目中止','','stop'],['已取消','','stop'],['取消','2025-03-01','stop'],['终止','','stop'],['暂停','','stop'],['暂缓','','stop'],
  ['停工','','stop'],['未签','','stop'],['没签','','stop'],['流标','','stop'],['未中标','','stop'],['搁置','','stop'],['甲方放弃','','stop'],
  ['已交付','2024-05-20','past'],['已完工','2023-12-15','past'],['竣工','2025-11-02','past'],['','2024-08-08','past'],
  ['进行中','','live'],['施工中','','live'],
  // 没写状态、只有年份：照旧按往年已交付登记（F2），不是中止
  ['','','past']
 ]
 const csv=['项目,年份,客户,状态,交付日期,备注',...rows.map(([st,date],i)=>'旧项目'+i+',2025,客户'+i+'（虚构）,'+st+','+date+',无')].join('\n')
 const t=ChatParse.table(csv)
 assert.equal(t.kind,'project')
 const items=ChatParse.tableItems(emptyState(),t,{batch:'cb_t',name:'往年项目'})
 const s=emptyState()
 rows.forEach(([st,date,want],i)=>{
  const x=items.find(v=>v.payload.name==='旧项目'+i)
  if(want==='stop'){assert(!x,'「'+st+'」不该提议：'+JSON.stringify(x));return}
  assert(x,'「'+st+'」要提议')
  const p=inboxPreview(s,{...x,id:'x'},d)
  if(want==='past')assert.match(p.text,/^登记已完成的旧项目「旧项目\d+」/,st)
  else assert.match(p.text,/^新建项目「旧项目\d+」/,st)
 })
 assert.equal(ChatParse.tableStopped(t),rows.filter(r=>r[2]==='stop').length)
 assert.equal(ChatParse.tableStopped(ChatParse.table('姓名,岗位\n访甲,设计师\n访乙,中止')),0,'不是项目表不算')
})

// ---------------- D3 ----------------
test('D3 表格读出的提议：只有登记已交付的旧项目能一键确认，新建进行中的项目等都要逐条看',()=>{
 const doc={kind:'chat',name:'往年项目',ref:'chat:cb_t#1',doc:true}
 const s=act(emptyState(),{type:'inbox-add',items:[
  {source:doc,kind:'project',payload:{name:'旧案甲',brief:'',done:true,closed:'2024'},confidence:0.7},
  {source:{...doc,ref:'chat:cb_t#2'},kind:'project',payload:{name:'在做乙',brief:''},confidence:0.9},
  {source:{...doc,ref:'chat:cb_t#3'},kind:'asset',payload:{title:'资料丙',project:'旧案甲'},confidence:0.9}
 ]},'聊天导入')
 const by=name=>s.inbox.find(x=>x.payload.name===name||x.payload.title===name)
 assert.equal(inboxBulkSkip(s,by('旧案甲'),d,0.5),'')
 assert.match(inboxBulkSkip(s,by('在做乙'),d,0.5),/表格里读出的/)
 assert.match(inboxBulkSkip(s,by('资料丙'),d,0.5),/表格里读出的/)
 const after=act(s,{type:'inbox-accept-high',min:0.5})
 assert.deepEqual(after.projects.map(p=>p.name),['旧案甲'])
 // 表格规则给新建项目的把握低于外部 AI 的上限
 const items=ChatParse.tableItems(emptyState(),ChatParse.table('项目,状态\n在做乙,进行中\n旧案甲,已交付'),{batch:'cb_t'})
 assert(items.find(x=>x.payload.name==='在做乙').confidence<=0.6)
})

// ---------------- D4 ----------------
test('D4 标题开头的称呼：只裁对负责人本人的称呼，「向总包…」「给<别人>…」不裁',()=>{
 for(const [text,want] of [
  ['向总包要消防原始资料，周五前','向总包要消防原始资料，周五前'],
  ['向总包要消防原始资料','向总包要消防原始资料'],
  ['白总，户型图今晚发你','户型图'],
  ['蓝总 户型图今晚发你','户型图'],
  ['老板，书墙小宅的材质意向板我明天下午发你','书墙小宅的材质意向板'],
  ['好的，我周四上午发你',''],
  ['好的明天上午给你',''],
  ['红哥，样板明天到','样板明天到'],
  ['总包那边的图纸我明天发你','总包那边的图纸']
 ])assert.equal(promiseTitle(text),want,text)
 let s=act(emptyState(),{type:'staff',name:'小棕',role:'行政'});s=act(s,{type:'staff',name:'银狐',role:'深化'})
 const man=s.people.find(p=>p.name==='小棕').id,ming=s.people.find(p=>p.name==='银狐').id
 for(const [text,owner,want] of [
  ['给银狐开深化组工作站的账号',man,'给银狐开深化组工作站的账号'],
  ['跟银狐核对工作站账号',man,'跟银狐核对工作站账号'],
  ['小棕，给银狐开深化组工作站的账号',man,'给银狐开深化组工作站的账号'],
  ['银狐，周五前把平面图发我',ming,'平面图'],
  ['银狐，周五前把平面图发我','','平面图'],
  ['向总包要消防原始资料','self','向总包要消防原始资料']
 ])assert.equal(Owner.infer(s,text,d,{owner}).title,want,text)
 s=propose(s,[{kind:'task',payload:{body:'给银狐开深化组工作站的账号',owner:'小棕'}},{kind:'waiting',payload:{who:'总包',body:'向总包要消防原始资料'}},{kind:'task',payload:{body:'向总包要消防原始资料',owner:'我'}}])
 const texts=s.inbox.map(x=>inboxPreview(s,x,d).text)
 assert(texts.some(t=>/^给小棕派活：给银狐开深化组工作站的账号/.test(t)),texts.join('\n'))
 assert(texts.some(t=>/^记下等总包（外部）交：向总包要消防原始资料/.test(t)),texts.join('\n'))
 assert(texts.some(t=>/^加入我的待办：向总包要消防原始资料/.test(t)),texts.join('\n'))
})

// ---------------- D5 ----------------
const T='2026-12-18 09:00'
const rules=(s,rows,map={})=>ChatParse.extract(s,rows.map(([speaker,text,time],i)=>({n:i+1,speaker,time:time||T,text,kind:ChatParse.kindOf(text,speaker)})),{batch:'cb_t',name:'测试群',day:'2026-12-20',map,project:'auto'})
test('D5 规则候选的噪音：四个实例不再出现，反例照旧找得出',()=>{
 const s=act(demoData(d),{type:'self-alias',add:['蓝总']})
 const cases=[
  // [说明, 消息, 不该有的, 该有的]
  ['欢迎欢迎不是新同事',[['老蓝','对接甲好，欢迎欢迎']],x=>x.kind==='person',null],
  ['欢迎新同事照旧',[['我','欢迎新同事金燕，负责助理设计']],null,x=>x.kind==='person'&&x.payload.name==='金燕'],
  ['群里对客户说「您先看看」不是老板的待办',[['小海豚','第二个好看'],['小紫','这个是做好的扶手样式参考，您先看看'],['我','好的']],x=>x.kind==='task'&&/^回复/.test(x.payload.body),null],
  ['群里叫老板看一下照旧',[['小海豚','好的'],['紫兔','老板，书墙小宅的提案封面您确认一下'],['我','嗯']],null,x=>x.kind==='task'&&/^回复紫兔/.test(x.payload.body)],
  ['私聊里「您看一下」照旧',[['紫兔','书墙小宅的提案封面您看一下']],null,x=>x.kind==='task'&&/^回复紫兔/.test(x.payload.body)],
  ['问句不是规矩、不是要记住的节点',[['银狐','蓝总，周四去甲宅量房我需要去吗']],x=>x.kind==='memory'||x.kind==='decision',null],
  ['问号结尾也一样',[['我','以后都统一用 PDF 发报价？']],x=>x.kind==='memory',null],
  ['陈述的节点照旧',[['蓝雀','周四去光影庭院量房']],null,x=>x.kind==='project'||x.kind==='memory'],
  ['老板定的规矩照旧',[['我','以后报价单一律发 PDF']],null,x=>x.kind==='memory'],
  ['老板自己的聊天名（selfAliases）答应的事不是等对方',[['蓝总','好的，我明天发你']],x=>x.kind==='waiting',null]
 ]
 for(const [name,rows,bad,good] of cases){
  const items=rules(s,rows)
  if(bad)assert(!items.some(bad),name+'：'+JSON.stringify(items.map(x=>[x.kind,x.payload])))
  if(good)assert(items.some(good),name+'：'+JSON.stringify(items.map(x=>[x.kind,x.payload])))
 }
 // 已经在待确认里的「等对方」（读聊天时还不认识这些称呼）：老板自己的不标外部，同事的认出是谁，真的外部照旧。
 let st=act(s,{type:'alias',id:'u3',add:['老蓝']})
 st=act(st,{type:'inbox-add',items:[['蓝总','好的我明天发你'],['老蓝','岩板样品我周四带去工地'],['小海豚','合同我周五寄过来']].map(([who,body],i)=>({source:{kind:'chat',name:'群',ref:'chat:cb_t#'+(i+1)},kind:'waiting',payload:{who,body},quote:body,speaker:who,confidence:0.6}))},'聊天导入')
 const say=who=>{const x=st.inbox.find(v=>v.payload.who===who);return inboxPreview(st,x,d)}
 assert.equal(say('蓝总').ok,false);assert.match(say('蓝总').text,/「蓝总」是老板自己/);assert.doesNotMatch(say('蓝总').text,/外部/)
 assert.match(say('老蓝').text,/^记下等蓝雀交：岩板样品/);assert.doesNotMatch(say('老蓝').text,/外部/)
 assert.match(say('小海豚').text,/^记下等小海豚（外部）交/)
 // 等的人自己还在待确认里（新同事）：不标外部，写清要先确认他
 let nx=propose(st,[{kind:'person',payload:{name:'金海豹',role:'深化设计师'}},{kind:'waiting',payload:{who:'金海豹',body:'可以，我周四下午把顶面图发你'}}])
 const w=lastOpen(nx,'waiting')
 assert.match(inboxWhat(nx,w,d),/^记下等金海豹交：.*（要先确认新增的「金海豹」，这条才能确认）$/)
 nx=act(nx,{type:'inbox-accept',id:lastOpen(nx,'person').id})
 assert.match(inboxPreview(nx,w,d).text,/^记下等金海豹交：/)
})

// ---------------- D6 ----------------
test('D6 原文：标题行不算消息；粗略数出称呼才列；还不知道老板叫什么时写明怎么办',()=>{
 const text=['### 导出：栖木设计内部群（6人）  导出工具 v0.3  共 62 条','=====','[12-18 09:01] 老蓝 > 早，今天大家把手上的事在群里报一下','[12-18 09:03] A栖木-林 > 方案组：甲宅平面v2今天发客户','[12-18 09:05] 银狐Tang > 甲宅客厅效果图建模中','[12-18 09:08] 老蓝 > 好','[12-18 09:09] 银狐Tang > 收到','[12-18 09:10] A栖木-林 > 好的'].join('\n')
 const msgs=ChatParse.rawMessages(text)
 assert.equal(msgs.length,6);assert(!msgs.some(m=>/导出|=====/.test(m.text)))
 assert.deepEqual(ChatParse.rawSpeakers(msgs.map(m=>m.text)).map(x=>x.name).sort(),['A栖木-林','银狐Tang','老蓝'].sort())
 assert.deepEqual(ChatParse.rawSpeakers(['今天天气不错','明天去工地','后天交图']),[],'数不出就不列')
 assert.deepEqual(ChatParse.rawSpeakers(['会议纪要','备注：明天去工地','时间：下午三点','地点：工地']),[],'「备注：」「时间：」不是称呼')
 const s=emptyState()
 const m=AIPrompt.job('extract',AIPrompt.material('extract',s,{text,raw:true},{day:d}))
 assert.match(m,/还不知道老板在聊天里叫什么。.*alias 提议（is 写 self）.*看不出来就不提/);assert.doesNotMatch(m,/显示为：未知/)
 const known=AIPrompt.job('extract',AIPrompt.material('extract',{...s,selfAliases:['老蓝']},{text},{day:d}))
 assert.match(known,/老板本人在聊天里可能显示为：老蓝/)
})

// ---------------- 服务端：D1(d)、D2、D3、D6、D7 走一遍 ----------------
const temp=(t,name)=>{const dir=realpathSync(mkdtempSync(join(tmpdir(),name)));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
async function boot(t){
 const folder=temp(t,'dfix-data-'),home=temp(t,'dfix-home-'),key=randomBytes(30).toString('hex')
 const server=app({folder,key,home,maintenance:false,transport:async()=>{throw Error('provider forbidden')}})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>server.close(ok)))
 const base='http://127.0.0.1:'+server.address().port
 const admin=(path,body)=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':'private',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,body:await r.json()}))
 const mint=async(name,scope='process')=>(await admin('/api/v1/gateway/tokens',{name,scope,projects:[]})).body.token
 const tool=(token,name,args={})=>fetch(base+'/api/v1/tools/'+name,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args)}).then(async r=>({status:r.status,body:await r.json()}))
 const mcp=(token,method,params)=>fetch(base+'/mcp',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}).then(r=>r.json())
 return {admin,mint,tool,mcp,folder}
}
test('服务端：表格交给我的 AI（列出规则放进去的、中止的不登记）；改项目四处说法一致；交回回执分开说；材料正文只出现一次',async t=>{
 const {admin,mint,tool,mcp}=await boot(t)
 assert.equal((await admin('/api/v1/change',{rev:(await admin('/api/v1/state')).body.state.rev,command:{type:'c-profile',set:{industry:'室内设计'}}})).status,200)
 const T=await mint('Claude','process')                          // connected first: without an AI of his own the rules read the folder
 const ext=temp(t,'dfix-ext-')
 writeFileSync(join(ext,'往年项目.csv'),'项目,年份,客户,状态,交付日期,备注\n旧房样板甲,2023,己先生（虚构）,已交付,2023-09-30,老洋房\n住宅样板戊,2025,开发商甲（虚构）,中止,,甲方取消\n办公样板甲,2026,客户戊（虚构）,进行中,,在做\n')
 mkdirSync(join(ext,'群'));writeFileSync(join(ext,'群','对接群.txt'),['[2026-12-17 10:03] 老蓝: 对接甲好，欢迎欢迎','[2026-12-17 10:05] 小海鸥: 茶室样例甲下周进入深化，我是业主方对接人','[2026-12-17 10:06] 老蓝: 好的，深化方案下周三前发你'].join('\n'))
 assert.equal((await admin('/api/v1/watch',{path:ext,label:'聊天'})).status,201)
 const jobs=(await tool(T,'get_queue')).body.data.jobs.filter(j=>j.id.startsWith('watch:'))
 // D2 + D3：表格由规则处理完，返回列出放进去的每一条，提示 AI 看一眼
 const csv=(await tool(T,'take_job',{id:jobs.find(j=>/往年项目/.test(j.source)).id})).body
 assert.equal(csv.data.done,true)
 assert.match(csv.text,/有 1 行状态是中止（或取消、暂停、流标这类），没有登记/)
 assert.match(csv.text,/规则直接放进待确认的 2 条/);assert.match(csv.text,/看一眼，有不对的告诉老板/)
 assert.equal(csv.data.placed.length,2);assert(csv.data.placed.every(x=>/^\S+$/.test(x.id)&&x.what),JSON.stringify(csv.data.placed))
 assert(csv.data.placed.some(x=>/^登记已交付的旧项目「旧房样板甲」/.test(x.what)));assert(csv.data.placed.some(x=>/^新建项目「办公样板甲」/.test(x.what)))
 assert.doesNotMatch(JSON.stringify(csv),/住宅样板戊/)
 let st=(await admin('/api/v1/state')).body.state
 const groups=inboxGroups(st,d)
 const south=groups.flatMap(g=>g.items).find(x=>x.payload.name==='办公样板甲')
 assert.match(inboxBulkSkip(st,south,d,0.5),/表格里读出的/)
 // D1(d) + D7：整理聊天
 const took=(await mcp(T,'tools/call',{name:'take_job',arguments:{id:jobs.find(j=>/对接群/.test(j.source)).id}})).result
 const body=took.content[0].text
 assert(body.length>2000);assert.equal(JSON.stringify(took.structuredContent).includes(body.slice(0,400)),false,'材料正文只在 text 里出现一次')
 assert.equal(took.structuredContent.id,took.structuredContent.id||'x');assert.match(took.structuredContent.id,/^extract:/)
 const rulesThere=/规则先找到的候选/.test(body)
 const items=[{kind:'project',payload:{name:'茶室样例甲',brief:'茶空间'},quote:'茶室样例甲下周进入深化',confidence:0.7},
  {kind:'project-update',payload:{project:'茶室样例甲',set:{phase:'设计深化',client:'小海鸥'}},quote:'茶室样例甲下周进入深化',confidence:0.7}]
 const fin=await tool(T,'finish_job',{id:took.structuredContent.id,result:{items}})
 assert.equal(fin.status,200,JSON.stringify(fin.body))
 const want='改项目「茶室样例甲」：阶段 需求沟通 → 设计深化；客户 没写 → 小海鸥（要先确认新增的「茶室样例甲」，这条才能确认）'
 const upd=fin.body.data.added.find(a=>a.index===1)
 assert.equal(upd.what,want,'finish_job')
 assert.match(fin.body.text,/^这一块整理完了。\n放进待确认 2 条：原样采用规则候选 \d+ 条，改过的规则候选 \d+ 条，你自己找到的 \d+ 条。/m)
 if(rulesThere)assert.match(fin.body.text,/\n规则候选里你没收的 \d+ 条，不会放进待确认。/)
 const listed=(await tool(T,'list_inbox')).body.data.items.find(x=>x.id===upd.id)
 assert.equal(listed.what,want,'list_inbox')
 // propose：再提一条同样等新项目的
 const pro=(await tool(T,'propose',{items:[{kind:'project-update',payload:{project:'茶室样例甲',set:{type:'商业'}}}]})).body.data
 assert.equal(pro.added[0].what,'改项目「茶室样例甲」：类型 其他 → 商业（要先确认新增的「茶室样例甲」，这条才能确认）','propose')
 assert.equal((await tool(T,'list_inbox')).body.data.items.find(x=>x.id===pro.added[0].id).what,pro.added[0].what)
 // 页面卡片
 st=(await admin('/api/v1/state')).body.state
 const html=card(st,upd.id)
 assert.match(html,new RegExp('<div class="inboxWhat">'+want.replace(/[()（）]/g,'.')+'</div>'))
 assert.doesNotMatch(html,/Cannot|undefined/)
 // 老板先确认新项目，再确认改项目
 assert.equal((await admin('/api/v1/change',{command:{type:'inbox-accept',id:st.inbox.find(x=>x.kind==='project'&&x.payload.name==='茶室样例甲').id}})).status,200)
 const ok=await admin('/api/v1/change',{command:{type:'inbox-accept',id:upd.id}})
 assert.equal(ok.status,200,JSON.stringify(ok.body))
})
// The 待确认 card of one item, rendered by the page script with the real domain functions.
function card(state,id){
 const h=(v='')=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
 const b=(label,act,cls='')=>'<button type="button" class="'+h(cls)+'" data-act="'+h(act)+'">'+h(label)+'</button>'
 const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
 const env={document:{addEventListener(){}},Owner,Dispatch,ChatParse,shift,inboxGroups,inboxPreview,inboxWhat,inboxPlayed,h,b,ic:()=>'',fmt:x=>String(x||''),s:state,d,ensure:(v,m)=>{if(!v)throw Error(m)}}
 const ui=new Function(...Object.keys(env),read('inbox-ui.js')+';return {InboxUI}')(...Object.values(env))
 const all=ui.InboxUI.render(state)
 const at=all.indexOf('data-id="'+id+'"');assert(at>0,'卡片在页面上')
 return all.slice(all.lastIndexOf('<article',at),all.indexOf('</article>',at))
}

// 复核：改已有的事的卡片，标题那句和「原来 → 改成」对照表说的是同一件事（都按领域层预览），没有重复的句子、没有内部编号。
test('待确认卡片：目标已存在 / 还在待确认里 / 已作废 / 找不到 × 改项目、改同事、改一件事，标题和对照表一致',()=>{
 let s=world()
 const pend=pendingTask(s)
 const unh=t=>t.replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
 const rows=[
  // [种类, 情况, payload, 标题要说的, 对照表（null：不画）]
  ['project-update','已存在',{project:'原木公寓',set:{phase:'竣工验收'}},/^改项目「原木公寓」：阶段 施工落地 → 竣工验收$/,[['阶段','施工落地','竣工验收']]],
  ['project-update','还在待确认里',{project:'新项目甲',set:{phase:'设计深化'}},/^改项目「新项目甲」：阶段 需求沟通 → 设计深化（要先确认新增的「新项目甲」，这条才能确认）$/,[['阶段','需求沟通','设计深化']]],
  ['project-update','已作废',{project:'书墙小宅',set:{phase:'设计深化'}},/^还缺信息：没认出项目「书墙小宅」/,null,true],
  ['project-update','找不到',{project:'没有的项目',set:{phase:'设计深化'}},/^还缺信息：没认出项目「没有的项目」/,null],
  ['person-update','已存在',{who:'灰鲸',set:{team:'二组'}},/^改同事「灰鲸」：组 没分组 → 二组$/,[['组','没分组','二组']]],
  ['person-update','还在待确认里',{who:'金燕',set:{team:'二组'}},/^改同事「金燕」：组 没分组 → 二组（要先确认新增的「金燕」，这条才能确认）$/,[['组','没分组','二组']]],
  ['person-update','已作废',{who:'紫兔',set:{team:'二组'}},/^还缺信息：「紫兔」已经离岗了/,null],
  ['person-update','找不到',{who:'没这人',set:{team:'二组'}},/^还缺信息：没认出「没这人」是谁/,null],
  ['update','已存在',{ref:'task:t3',due:'2026-12-25'},/^改「准备首轮材质意向板」：截止日 12月23日 → 12月25日$/,[['截止日','12月23日','12月25日']]],
  ['update','还在待确认里',{ref:'task:'+pend,due:'2026-12-25'},/^还缺信息：「整理现场照片」还在待确认里，老板确认后才能改/,null],
  ['update','还在待确认里（改到的项目）',{ref:'task:t3',project:'新项目甲'},/^改「准备首轮材质意向板」：项目 .+ → 新项目甲（要先确认新增的「新项目甲」，这条才能确认）$/,'any'],
  ['update','已作废',{ref:'task:t5',due:'2026-12-30'},/^还缺信息：「.+」已经作废了$/,null],
  ['update','找不到',{ref:'task:nope',due:'2026-12-30'},/^还缺信息：没找到这件事，可能已经删掉了$/,null]
 ]
 s=propose(s,rows.map(([kind,,payload])=>({kind,payload})))
 const gone=structuredClone(s);gone.projects=gone.projects.filter(p=>p.name!=='书墙小宅')
 const ids=s.inbox.map(x=>x.id)
 for(const [kind,when,payload,say,want,drop] of rows){
  const name=kind+' · '+when,st=drop?gone:s
  const x=st.inbox.find(v=>v.kind===kind&&v.status==='open'&&JSON.stringify(v.payload)===JSON.stringify(payload))
  assert(x,name)
  const html=card(st,x.id)
  const title=unh(/<div class="inboxWhat">([\s\S]*?)<\/div>/.exec(html)[1])
  assert.match(title,say,name+'：'+title)
  const table=[...html.matchAll(/<div><dt>([\s\S]*?)<\/dt><dd>(?:<s>([\s\S]*?)<\/s>[\s\S]*?)?<b>([\s\S]*?)<\/b><\/dd><\/div>/g)].map(m=>[unh(m[1]),unh(m[2]||''),unh(m[3])])
  if(want===null)assert.equal(html.includes('inboxDiff'),false,name+' 不画对照表')
  else{
   assert(table.length,name+' 有对照表')
   if(want!=='any')assert.deepEqual(table,want,name)
   // 对照表的每一行都在标题那句里，说法一样
   for(const [label,from,to] of table)assert(title.includes(label+' '+from+' → '+to),name+'：「'+label+' '+from+' → '+to+'」不在「'+title+'」里')
  }
  // 没有重复的句子：标题之外最多一句，且不和标题说同一件事
  const issues=[...html.matchAll(/<p class="entryIssue">([\s\S]*?)<\/p>/g)].map(m=>unh(m[1]))
  assert.equal(issues.length,0,name+' 多出来的句子：'+issues.join(' / '))
  assert.doesNotMatch(html,/找不到这件事|找不到这个项目|没认出是谁（/,name+' 页面自己另说一句')
  // 没有内部编号
  const shown=unh(html.replace(/<div class="inboxActions">[\s\S]*$/,'').replace(/ data-[a-z]+="[^"]*"/g,''))
  assert.doesNotMatch(shown,/task:|work:|\bt\d\b|\bu\d\b|\bnope\b/,name+'：'+shown)
  for(const id of ids)assert(!shown.includes(id),name+' 露出了编号 '+id)
  assert.doesNotMatch(shown,/Cannot|undefined|null/,name)
 }
})
