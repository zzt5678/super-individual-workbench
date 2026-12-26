// 第六轮收尾 dfix2：独立复核者发现 D2、D4 没过，以及七个新问题。表格用例为主；人名、公司、项目全部虚构。
import test from 'node:test'
import assert from 'node:assert/strict'
const {change,demoData,emptyState,inboxPreview,inboxWhat,inboxBulkSkip,promiseTitle,INBOX_BROKEN}=await import('../src/domain.mjs')
const {Owner}=await import('../src/owner.mjs')
const {ChatParse}=await import('../src/chat-parse.mjs')
const d='2026-12-21'
let n=0
const act=(s,c,via)=>change(s,c,d,'dg'+(++n),via)
const mine={kind:'agent',name:'Claude',ref:''}
const propose=(s,items)=>act(s,{type:'inbox-add',by:'tok_c',items:items.map(x=>({source:mine,...x}))},'外部助手 · Claude')
const human=(t,where)=>{assert(/[\u4e00-\u9fa5]/.test(String(t)),where+'：'+t);assert.doesNotMatch(String(t),/Cannot|undefined|TypeError|reading '|null/,where)}
function crew(){
 let s=emptyState()
 for(const [name,role] of [['小棕','行政'],['银狐','深化'],['金海豹','深化设计师'],['青雨燕','软装']])s=act(s,{type:'staff',name,role})
 return s
}
const id=(s,name)=>s.people.find(p=>p.name===name).id

// ---------------- D2 ----------------
test('D2 往年项目表：没中标、英文写法、备注里的取消都不登记；状态和日期都空的只按年份登记、不进一键确认',()=>{
 const rows=[
  // [状态, 交付日期, 备注, 应该：stop / past / unsure / live]
  ['没中标','','','stop'],['没签','','','stop'],['未成交','','','stop'],['没谈成','','','stop'],['黄掉了','','','stop'],
  ['cancelled','','','stop'],['Cancelled','','','stop'],['ABORTED','','','stop'],['on hold','','','stop'],['On-Hold','','','stop'],
  ['paused','','','stop'],['Suspended','','','stop'],['terminated','','','stop'],
  ['','','甲方取消','stop'],['','','项目暂停，等通知','stop'],['','2024-06-01','客户放弃','stop'],
  // 反例：别误伤
  ['已交付','2024-05-20','取消了吊顶的做法','past'],['','2023-03-03','老洋房','past'],
  ['暂停后已恢复','','','live'],['进行中','','household 软装','live'],['in progress','','','live'],
  ['','','无','unsure'],['','','','unsure']
 ]
 const csv=['项目,年份,状态,交付日期,备注',...rows.map(([st,date,note],i)=>'案'+i+',2024,'+st+','+date+','+note)].join('\n')
 const t=ChatParse.table(csv);assert.equal(t.kind,'project')
 const items=ChatParse.tableItems(emptyState(),t,{batch:'cb_t',name:'往年项目'})
 let s=act(emptyState(),{type:'inbox-add',items},'聊天导入')
 rows.forEach(([st,date,note,want],i)=>{
  const name='案'+i,x=s.inbox.find(v=>v.payload.name===name),where=JSON.stringify([st,date,note])
  if(want==='stop'){assert(!x,where+' 不该提议');return}
  assert(x,where+' 要提议')
  const p=inboxPreview(s,x,d)
  if(want==='live'){assert.match(p.text,/^新建项目/,where);return}
  assert.match(p.text,/^登记已交付的旧项目/,where)
  if(want==='past'){assert.equal(inboxBulkSkip(s,x,d,0),'',where);assert(x.confidence>=0.7,where)}
  else{assert.equal(p.warn,'表格里没写状态，只按年份当作已交付，请核对',where);assert(x.confidence<0.6,where);assert.match(inboxBulkSkip(s,x,d,0),/没写状态/,where)}
 })
 assert.equal(ChatParse.tableStopped(t),rows.filter(r=>r[3]==='stop').length)
 // 「这一组全部确认」也不会把只有年份的那两行确认掉
 const group='chat|往年项目'
 const after=act(s,{type:'inbox-accept-high',group})
 const names=after.projects.map(p=>p.name)
 assert(names.includes('案16')&&names.includes('案17'));assert(!names.includes('案21')&&!names.includes('案22'))
 for(const w of ['household','threshold','withhold','暂停后已恢复','已复工'])assert.equal(Owner.stopped(w),false,w)
})

test('D2 旧数据：升级前进了待确认的「新建项目」（表格行写着中止类词）预览说清楚、确认不了；别的来源照旧',()=>{
 const doc={kind:'chat',name:'往年项目',doc:true}
 const old={...emptyState(),inbox:[
  ['o1','住宅样板戊','项目：住宅样板戊；年份：2025；状态：中止；备注：甲方取消','年份：2025；状态：中止；备注：甲方取消'],
  ['o2','西坡会所','项目：西坡会所；年份：2025；备注：甲方取消','年份：2025；备注：甲方取消'],
  ['o3','住宅样板丙','项目：住宅样板丙；状态：进行中；备注：取消了一层吊顶','状态：进行中；备注：取消了一层吊顶']
 ].map(([id,name,quote,brief],i)=>({id,at:d,source:{...doc,ref:'chat:cb_old#'+(i+1)},kind:'project',payload:{name,brief},quote,speaker:'',when:'',confidence:0.6,status:'open',decidedAt:'',result:null,key:'k'+id,via:'聊天导入',by:'聊天导入'}))}
 let s=old
 for(const [k,word] of [['o1','中止'],['o2','甲方取消']]){
  const x=s.inbox.find(v=>v.id===k),p=inboxPreview(s,x,d)
  assert.equal(p.ok,false);assert.equal(p.text,'表格里这一行写着「'+word+'」，项目没做下去，不能登记成进行中的项目；请放弃这条');human(inboxWhat(s,x,d),k)
  assert.throws(()=>act(s,{type:'inbox-accept',id:k}),/不能登记成进行中的项目/)
 }
 s=act(s,{type:'inbox-accept',id:'o3'});assert(s.projects.some(p=>p.name==='住宅样板丙'))
 // 我的 AI 提的新项目，说明里有「取消」两个字：不是表格行，照旧
 s=propose(s,[{kind:'project',payload:{name:'示例茶室',brief:'客户取消了原来的茶台方案，改成长桌'}}])
 assert.equal(inboxPreview(s,s.inbox.find(v=>v.payload.name==='示例茶室'),d).ok,true)
})

// ---------------- D4 ----------------
test('D4 标题开头的称呼只在对上负责人本人时才裁',()=>{
 let s=crew()
 const man=id(s,'小棕'),song=id(s,'金海豹')
 for(const [text,owner,want] of [
  ['金哥，把柜子深度改成450',man,'金哥，把柜子深度改成450'],
  ['金哥，把柜子深度改成450',song,'柜子深度改成450'],
  ['金海豹，周五前把平面图发我',song,'平面图'],
  ['给银狐开深化组工作站的账号',man,'给银狐开深化组工作站的账号'],
  ['小棕，给银狐开深化组工作站的账号',man,'给银狐开深化组工作站的账号']
 ])assert.equal(Owner.infer(s,text,d,{owner}).title,want,text+' → '+owner)
 // 等对方：开头是同事的称呼（不是在叫老板），留着；叫老板的照旧裁
 assert.match(promiseTitle('金哥，图纸明天发你',s),/^金哥，/)
 assert.equal(promiseTitle('白总，户型图今晚发你',s),'户型图')
 assert.equal(promiseTitle('老板，户型图今晚发你',s),'户型图')
 s=propose(s,[{kind:'task',payload:{body:'金哥，把柜子深度改成450',owner:'小棕'}},{kind:'task',payload:{body:'金哥，把柜子深度改成450',owner:'金海豹'}}])
 const texts=s.inbox.map(x=>inboxPreview(s,x,d).text)
 assert(texts.includes('给小棕派活：金哥，把柜子深度改成450'),texts.join('\n'))
 assert(texts.includes('给金海豹派活：柜子深度改成450'),texts.join('\n'))
})

// ---------------- 标题去尾巴不吃掉意思 ----------------
test('标题去掉日期和「发你」时不吃掉意思：剩下半截就回到原句',()=>{
 for(const [text,want] of [
  ['我尽量这周五之前给你',''],
  ['可以，我周四下午空出来','我周四下午空出来'],
  ['衣帽间和浅色木饰面的效果图周三一起发您','衣帽间和浅色木饰面的效果图'],
  ['老板，书墙小宅的材质意向板我明天下午发你','书墙小宅的材质意向板'],
  ['我明天去工地量尺','我明天去工地量尺'],
  ['好的，我周四上午发你','']
 ])assert.equal(promiseTitle(text),want,text)
 let s=crew();const ming=id(s,'银狐')
 for(const [text,want] of [
  ['你先自己跟雨燕说一下，别让她从我这听到','你先自己跟雨燕说一下，别让她从我这听到'],
  ['你不用去，金海豹和青工去，你在公司把客厅效果图做完','你不用去，金海豹和青工去，你在公司把客厅效果图做完'],
  ['银狐明天交软装清单，不要漏了窗帘','软装清单'],
  ['银狐明天把图纸发我，我来审','图纸']
 ])assert.equal(Owner.infer(s,text,d,{owner:ming}).title,want,text)
 s=propose(s,[{kind:'waiting',payload:{who:'小海鸥',body:'我尽量这周五之前给你'}},{kind:'waiting',payload:{who:'青雨燕',body:'衣帽间和浅色木饰面的效果图周三一起发您'}}])
 const texts=s.inbox.map(x=>inboxPreview(s,x,d).text)
 assert(texts.some(t=>t.startsWith('记下等小海鸥（外部）交：我尽量这周五之前给你')),texts.join('\n'))
 assert(texts.some(t=>t.startsWith('记下等青雨燕交：衣帽间和浅色木饰面的效果图')&&!/一起/.test(t)),texts.join('\n'))
})

// ---------------- 私聊里的派活 ----------------
const T='2026-12-18 09:00'
const rules=(s,rows,name='聊天')=>ChatParse.extract(s,rows.map(([speaker,text],i)=>({n:i+1,speaker,time:T,text,kind:ChatParse.kindOf(text,speaker)})),{batch:'cb_t',name,day:'2026-12-20',project:'auto'})
test('私聊：负责人默认是聊天对象；只是提到的名字、拍板的话、有空的话，把握都不到一键确认',()=>{
 const s=crew()
 const items=rules(s,[
  ['我','好，那就这么定，一月二号开始你去深化组，汇报'],['银狐','好的'],
  ['我','你先自己跟雨燕说一下，别让她从我这听到'],
  ['我','你不用去，金海豹和青工去，你在公司把客厅效果图做完'],
  ['我','衣帽间和浅色木饰面让青雨燕周三前发我'],
  ['我','你那天有空的话一起去，周四记得带卷尺']
 ],'银狐')
 const tasks=items.filter(x=>x.kind==='task')
 assert(tasks.length>=4,JSON.stringify(tasks.map(x=>[x.payload.body,x.payload.owner,x.confidence])))
 for(const x of tasks){
  if(/^你|，你/.test(x.payload.body))assert.equal(x.payload.owner,'银狐',x.payload.body)
  if(x.payload.owner!=='银狐'||/就这么定|有空的话/.test(x.payload.body))assert(x.confidence<=0.6,x.payload.body+' '+x.confidence)
 }
 // 一键确认（默认 0.8）一条也不会把它们确认成派活单
 const st=act(s,{type:'inbox-add',items},'聊天导入')
 const after=act(st,{type:'inbox-accept-high',min:0.8})
 assert(!after.dispatch?.work?.some(w=>/就这么定|雨燕说|有空的话|青雨燕周三/.test(w.body||w.title||'')),'没有被扫进去')
 // 反例：群里叫名字派活照旧有把握；私聊里对对方说的照旧给对方
 const group=rules(s,[['我','让小棕明天把工作站账号整理一下发我'],['金海豹','收到'],['青雨燕','好的']],'深化群')
 const g=group.find(x=>x.kind==='task');assert.equal(g.payload.owner,'小棕');assert(g.confidence>=0.8,String(g.confidence))
 const priv=rules(s,[['我','明天把客厅效果图发我'],['银狐','好的']],'银狐').find(x=>x.kind==='task')
 assert.equal(priv.payload.owner,'银狐');assert(priv.confidence>=0.8)
})

// ---------------- 没写截止日、作废、坏数据 ----------------
test('派活没写截止日：预览不显示日期，提示是先按明天记',()=>{
 let s=crew()
 s=propose(s,[{kind:'task',payload:{body:'把柜子深度改成450',owner:'小棕'}},{kind:'task',payload:{body:'把柜子深度改成460',owner:'小棕',due:'2026-12-24'}}])
 const a=s.inbox.find(x=>/450/.test(x.payload.body)),b=s.inbox.find(x=>/460/.test(x.payload.body))
 const pa=inboxPreview(s,a,d),pb=inboxPreview(s,b,d)
 assert.equal(pa.text,'给小棕派活：柜子深度改成450');assert.equal(pa.warn,'没写截止日，先按12月22日 周二记，请核对')
 assert.equal(inboxWhat(s,a,d),'给小棕派活：柜子深度改成450（没写截止日，先按12月22日 周二记，请核对）')
 assert.match(pb.text,/^给小棕派活：柜子深度改成460，12月24日 周四交$/);assert.equal(pb.warn,undefined)
 s=act(s,{type:'inbox-accept',id:a.id})
 const w=s.dispatch.work.find(v=>/450/.test(v.title));assert.equal(w.due,'2026-12-22');assert.equal('dueGuess' in w,false)
})

test('指向已作废的事：写事情的标题，不写内部编号；payload 不是对象的旧数据不能确认',()=>{
 let s=demoData(d)
 const t5=s.tasks.find(t=>t.id==='t5')
 s=act(s,{type:'o-cancel',id:'t5',reason:'不做了'})
 s=propose(s,[{kind:'update',payload:{ref:'task:t5',due:'2026-12-30'}}])
 const p=inboxPreview(s,s.inbox[0],d)
 assert.equal(p.ok,false);assert.match(p.text,new RegExp('「'+t5.title.slice(0,10)));assert.doesNotMatch(p.text,/t5|task:/)
 for(const payload of [null,[],'q',7]){
  const st={...emptyState(),inbox:[{id:'bad',at:d,source:{kind:'chat',name:'群',ref:''},kind:'waiting',payload,quote:'q',speaker:'老蓝',when:'',confidence:0.9,status:'open',decidedAt:'',result:null,key:'kb',via:'聊天导入',by:'聊天导入'}]}
  const pv=inboxPreview(st,st.inbox[0],d)
  assert.equal(pv.ok,false);assert.equal(pv.text,INBOX_BROKEN)
  assert.equal(inboxWhat(st,st.inbox[0],d),INBOX_BROKEN)
  assert.throws(()=>act(st,{type:'inbox-accept',id:'bad'}),/没能确认/,JSON.stringify(payload))
  const after=act(st,{type:'inbox-accept-high',min:0.5});assert.equal(after.dispatch?.waits?.length||0,0)
  assert.equal(after.inbox[0].status,'open')
 }
})

// ---------------- 规则候选的噪音 ----------------
test('寒暄和自我介绍不当「等对方」；私聊里供应商说「给你们看看」不当老板待办；反例照旧',()=>{
 const s=crew()
 const cases=[
  // [说明, 消息, 聊天名, 不该有的, 该有的]
  ['新对接人自我介绍',[['小海鸥','蓝总好，我是茶业样例这边新换的对接人，以后茶空间的事我来跟您对接'],['我','好的']],'样例甲对接群',x=>x.kind==='waiting',null],
  ['同事自我介绍',[['金海豹','对接甲好，我是金海豹，施工图这边我在跟'],['小海鸥','好的'],['我','嗯']],'样例甲对接群',x=>x.kind==='waiting',null],
  ['大家好也一样',[['小海鸥','大家好，我来对接后面的事'],['金海豹','欢迎']],'样例甲对接群',x=>x.kind==='waiting',null],
  ['自我介绍里说了日期，照旧记',[['小海鸥','您好，我是茶业样例的小海鸥，合同明天发您'],['我','好的']],'样例甲对接群',null,x=>x.kind==='waiting'],
  ['答应的事照旧',[['小海鸥','好的，我明天发你'],['我','嗯']],'样例甲对接群',null,x=>x.kind==='waiting'],
  ['私聊供应商：给你们看看',[['安装甲','三款都可以给你们看看']],'安装甲',x=>x.kind==='task'&&/^回复/.test(x.payload.body),null],
  ['私聊供应商：带给您看',[['安装甲','样品明天带给您看看']],'安装甲',x=>x.kind==='task'&&/^回复/.test(x.payload.body),null],
  ['私聊里请老板看照旧',[['安装甲','三款报价您看一下']],'安装甲',null,x=>x.kind==='task'&&/^回复安装甲/.test(x.payload.body)]
 ]
 for(const [name,rows,chat,bad,good] of cases){
  const items=rules(s,rows,chat)
  if(bad)assert(!items.some(bad),name+'：'+JSON.stringify(items.map(x=>[x.kind,x.payload])))
  if(good)assert(items.some(good),name+'：'+JSON.stringify(items.map(x=>[x.kind,x.payload])))
 }
})
