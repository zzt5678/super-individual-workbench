// 等对方: what a colleague or an outside person promised in a chat, and the one list behind every 等交回 number.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {change,demoData,inboxPreview,shift} from '../src/domain.mjs'
import {auditState} from '../src/verify.mjs'
import {Owner} from '../src/owner.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {runTool,openapi} from '../src/gateway.mjs'
import {AIPrompt} from '../src/ai-prompt.mjs'
const d='2026-12-21'
let n=0
const act=(s,c,day=d)=>change(s,c,day,'wt'+(++n))
const chat={kind:'chat',name:'12月群聊',ref:'cb_w#1'}
const item=(payload,over={})=>({source:chat,kind:'waiting',payload,quote:'原话',speaker:payload.who||'',confidence:0.9,...over})
// Puts one proposal in 待确认 and confirms it, as the boss would.
function accept(s,x,day=d){
 s=act(s,{type:'inbox-add',items:[x]},day)
 const id=s.inbox.find(v=>v.status==='open').id
 return act(s,{type:'inbox-accept',id},day)
}
const ctx=s=>({state:s,day:d,scopes:['read'],token:{id:'tok_w',name:'测试',projects:[]}})
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')

// [name, payload, chat message time, expect]
const cases=[
 ['同事答应、带项目：挂在他名下，聊天当天算答应的日子',{who:'橙鹿',body:'好的，光影庭院的软装方案我周四上午发你',project:'光影庭院',due:'2026-12-24'},'2026-12-17 10:00',
  {owner:'u2',who:'',project:'p0',title:'光影庭院的软装方案',on:'2026-12-17',due:'2026-12-24',poke:true,note:/^对方答应 4 天了，该催了$/}],
 ['同事答应、没项目、今天才说：不算该催了',{who:'灰鲸',body:'平面图第二版已经改好了，下午发群里'},'2026-12-21 09:00',
  {owner:'u1',who:'',project:'',title:'平面图第二版',on:d,due:shift(d,1),poke:false,note:/^对方答应 是今天$/}],
 ['客户答应：名字照原样存，不要求先加成同事',{who:'甲女士',body:'我明天把户型图发给你',due:'2026-12-22'},'2026-12-20 18:00',
  {owner:'',who:'甲女士',project:'',title:'户型图',on:'2026-12-20',due:'2026-12-22',poke:false,note:/^对方答应 1 天了$/}],
 ['供应商答应、去掉「等X：」：日期在答应之后',{who:'甲方建材',body:'等甲方建材：岩板样品周三寄到'},'2026-12-14 11:00',
  {owner:'',who:'甲方建材',project:'',on:'2026-12-14',poke:true,note:/该催了/}],
 ['没写时间的消息：按今天记',{who:'老红',body:'木作报价我晚点发你'},'',
  {owner:'',who:'老红',on:d,poke:false}]
]
test('等对方：确认后直接是「等对方」，不用再发，出现在派出去的活里（'+cases.length+' 条）',()=>{
 for(const [name,payload,when,want] of cases){
  const s=accept(demoData(d),item(payload,{when}))
  const x=D.state(s).work[0]
  assert.equal(x.status,'waiting',name);assert.equal(x.owner,want.owner,name);assert.equal(x.wait.who||'',want.who,name)
  assert.equal(x.sent,want.on,name+' · 答应的日子就是已发出的日子');assert.equal(x.wait.on,want.on,name)
  if(want.project!==undefined)assert.equal(x.project,want.project,name)
  if(want.title)assert.equal(x.title,want.title,name)
  if(want.due)assert.equal(x.due,want.due,name)
  assert.match(x.body,/^你答应的：/,name);assert.doesNotMatch(x.body,/^你答应的：等/,name)
  const row=D.find(s,{},d).find(r=>r.work===x.id)
  assert.equal(row.status,'等对方',name);assert.equal(row.ownerName,want.who||s.people.find(p=>p.id===want.owner).name,name)
  assert.equal(D.stage(x),'等对方',name)
  const owed=D.home(s,d).owed.find(r=>r.work===x.id)
  assert(owed,name+' · 在派出去的活里');assert.equal(owed.wait,true,name);assert.equal(owed.unsent,false,name+' · 不显示还没发')
  assert.equal(owed.poke,want.poke,name+' · 该催了');if(want.note)assert.match(owed.note,want.note,name)
  assert.equal(D.owed(s,d).some(r=>r.work===x.id&&r.status==='等对方'),true,name+' · 问一句「谁欠我」也有')
  assert.doesNotThrow(()=>auditState(s,new Set(['blob_example'])),name)
 }
})

test('等对方的预览、催一下的话、收到了以后验收',()=>{
 let s=act(demoData(d),{type:'inbox-add',items:[item({who:'蓝雀',body:'灯具清单我周五前发你',due:'2026-12-18'},{when:'2026-12-15 09:00'}),item({who:'甲女士',body:'我明天把户型图发给你'},{when:'2026-12-20 18:00'})]})
 const [ext,mate]=s.inbox
 assert.match(inboxPreview(s,mate,d).text,/^记下等蓝雀交：灯具清单，/);assert.match(inboxPreview(s,mate,d).warn,/日期待核对/,'约定的日子已经过了要核对')
 assert.match(inboxPreview(s,ext,d).text,/^记下等甲女士（外部）交：户型图/)
 s=act(s,{type:'inbox-accept',id:mate.id});s=act(s,{type:'inbox-accept',id:ext.id})
 const [w2,w1]=D.state(s).work
 assert.equal(D.nudge(s,w1,d),'蓝雀，你答应的「灯具清单」，原定12月18日，现在进展怎么样？')
 assert.equal(D.nudge(s,w2,d),'甲女士，你答应的「户型图」，原定12月21日给我，现在进展怎么样？')
 // Overdue: on the home cards like any work past its date, with state 等对方, and not twice in 派出去的活.
 const hm=D.home(s,d)
 assert(hm.sections.blocked.some(i=>i.work===w1.id&&i.state==='等对方'))
 assert(!hm.owed.some(r=>r.work===w1.id));assert(hm.owed.some(r=>r.work===w2.id))
 // 催一下 counts like any other assignment; 收到了 is a direct record, then 验收.
 s=act(s,{type:'d-nudge',id:w2.id})
 assert.equal(D.home(s,d).owed.find(r=>r.work===w2.id).nudged,true)
 s=act(s,{type:'d-record',id:w2.id,text:'户型图收到了，CAD 一份'})
 assert.equal(D.lookup(s,w2.id).status,'review');assert(D.home(s,d).sections.review.some(i=>i.work===w2.id&&i.who==='甲女士'))
 s=act(s,{type:'d-accept',id:w2.id});assert.equal(D.lookup(s,w2.id).status,'done')
 // An outside person is never closed by the staff sync (no staff record), and cannot get a fill-in page.
 s=act(s,{type:'staff',name:'新同事',role:'助理'})
 assert.equal(D.lookup(s,w1.id).status,'waiting')
 assert.doesNotThrow(()=>auditState(s,new Set(['blob_example'])))
})

test('旧数据没有 wait 字段、或 wait 写坏了都不崩，照旧是派活',()=>{
 let s=act(demoData(d),{type:'d-send',kind:'task',owner:'u1',project:'',title:'核对立面',body:'核对立面',due:shift(d,2)})
 const id=D.state(s).work[0].id
 for(const wait of [undefined,null,'x',7,{}]){
  const t=structuredClone(s),x=D.state(t).work[0];if(wait===undefined)delete x.wait;else x.wait=wait
  assert.equal(D.find(t,{},d).find(r=>r.work===id).status,'还没发',String(wait))
  assert.equal(D.home(t,d).owed.find(r=>r.work===id).unsent,true,String(wait))
  assert.equal(D.nudge(t,x,d),'灰鲸，「核对立面」现在怎么样了？做完直接回我就行，有困难也跟我说。')
 }
})

// 「全部工作」「今日简报」「项目摘要」读的是 D.ledger：外部的人没有同事记录，名字要从 who 取，状态写「等对方」。
test('全部工作与简报：等对方的行带 wait、who、sent，状态写「等对方」，外部的人按原名显示不报错',()=>{
 let s=accept(demoData(d),item({who:'甲女士',body:'户型图我明天发给你们'},{when:'2026-12-20 18:00'}))
 s=accept(s,item({who:'橙鹿',body:'平面图第二版已经改好了，下午发群里'},{when:'2026-12-21 09:00'}))
 s=act(s,{type:'d-send',kind:'task',owner:'u1',project:'',title:'核对立面',body:'核对立面',due:shift(d,2)})
 const plain=D.state(s).work[0].id
 s=act(s,{type:'d-mark-sent',id:plain})
 const rows=D.ledger(s).tasks.filter(t=>t.order),ext=rows.find(t=>t.who==='甲女士'),mate=rows.find(t=>t.wait&&!t.who),sent=rows.find(t=>t.id===plain)
 assert.equal(ext.owner,'');assert.equal(ext.wait,true);assert.equal(ext.sent,'2026-12-20')
 assert.equal(mate.owner,'u2');assert.equal(mate.wait,true)
 assert.equal(sent.wait,undefined)
 const line=(f,name)=>read(f).split('\n').find(l=>l.startsWith('const '+name+'=')).replace('const '+name+'=','')
 const onlyStatus=new Function('return '+line('crew.js','onlyStatus'))()
 const mainStatus=new Function('d','return '+line('manager.js','mainStatus'))(d)
 const people=s.people,u=id=>id==='self'?{name:'我'}:people.find(p=>p.id===id)||(()=>{throw Error('未找到关联记录')})()
 const taskWho=new Function('u','return '+line('app.js','taskWho'))(u)
 // [row, 全部工作的状态, 简报的状态, 名字]
 for(const [t,only,main,name] of [[ext,'等对方','等对方','甲女士'],[mate,'等对方','等对方','橙鹿'],[sent,'等交回','等交回','灰鲸']]){
  assert.equal(onlyStatus(t),only,t.title);assert.equal(mainStatus(t),main,t.title);assert.equal(taskWho(t),name,t.title)
 }
 assert.match(read('app.js'),/canCopy=D\.canReceive\(x,d\)&&!D\.waitOf\(x\)/,'等对方不出「复制派活」')
})

test('网关与说明：get_today / list_work / search / draft_message / OpenAPI 都认「等对方」',()=>{
 const s=accept(accept(demoData(d),item({who:'橙鹿',body:'软装方案我周四上午发你',due:'2026-12-24'},{when:'2026-12-18 09:00'})),item({who:'老红',body:'木作报价我晚点发你'},{when:'2026-12-21 09:00'}))
 const today=runTool('get_today',{},ctx(s))
 assert(today.ok);assert.equal(today.data.counts.promised,2)
 assert.deepEqual(today.data.owed.filter(r=>r.status==='等对方').map(r=>r.owner).sort(),['橙鹿','老红'].sort())
 assert(today.data.owed.find(r=>r.owner==='老红').outside)
 assert.match(today.text,/等交回 \d+ 条（其中等对方 2 条）/)
 const work=runTool('list_work',{},ctx(s)).data.items
 assert.equal(work.filter(r=>r.status==='等对方').length,2)
 assert.match(runTool('search',{q:'木作报价'},ctx(s)).text,/老红 · 等对方/)
 const ref='work:'+D.state(s).work.find(x=>x.wait?.who==='老红').id
 assert.match(runTool('draft_message',{ref},ctx(s)).data.text,/^老红，你答应的「木作报价」/,'等对方没有要发的单子，只起草催一下')
 const api=JSON.stringify(openapi('http://127.0.0.1:1'))
 assert.match(api,/等对方/)
})

test('同一份数据下，首页副标题、派出去的活、派活页、Dispatch.home、get_today、今日简报的数字相等',()=>{
 let s=demoData(d)
 // A one-sentence task to a colleague, already sent; a fill-in page not sent; a promise from a colleague and a client.
 s=act(s,{type:'o-entry',owner:'u3',project:'p1',body:'蓝雀把原木公寓的踢脚线样板拿给我',due:shift(d,3)})
 const t=s.tasks[0].id;s=act(s,{type:'o-mark-sent',id:t},shift(d,-3))
 s=act(s,{type:'d-send',kind:'task',owner:'u1',project:'',title:'核对立面',body:'核对立面',due:shift(d,2)})
 s=accept(s,item({who:'橙鹿',body:'软装方案我周四上午发你',due:'2026-12-24'},{when:'2026-12-17 09:00'}))
 s=accept(s,item({who:'甲女士',body:'我明天把户型图发给你',due:'2026-12-22'},{when:'2026-12-20 18:00'}))
 const hm=D.home(s,d),c=hm.counts
 assert(c.waiting>=4,'造的几条都在')
 // 首页「跟进」 (owner-day.js) and 派出去的活 (manager.js) are built from hm.owed / hm.counts only.
 const manager=read('manager.js')
 const owedRows=new Function('s','d','D','assignment','byId',manager.slice(manager.indexOf('function owedRows'),manager.indexOf('function owedRow(r)'))+';return owedRows')(s,d,D,id=>D.lookup(s,id),(arr,id)=>arr.find(v=>v.id===id))
 assert.equal(owedRows(hm).length,c.waiting)
 assert.equal(owedRows(hm).filter(r=>r.unsent).length,c.unsent)
 assert.match(read('owner-day.js'),/c\.waiting\?button\('oList:owed','<span>等交回<\/span><b>'\+c\.waiting\+'<\/b>'\+\(c\.unsent\?/,'首页「等交回」用 counts.waiting / counts.unsent')
 // 派活页 (board.js bagOfWork): 等交回 = the same rows, 等你处理 = 首页「等你验收」+「进度受阻」.
 const board=read('board.js')
 const bag=new Function('s','d','D','u',board.slice(board.indexOf('function bagOfWork'),board.indexOf('const assignment'))+';return bagOfWork')(s,d,D,id=>id==='self'?{name:'我'}:s.people.find(p=>p.id===id))()
 assert.equal(bag.waiting.length,c.waiting)
 assert.equal(bag.reviewN,c.review);assert.equal(bag.stuckN,c.blocked);assert.equal(bag.review.length,c.review+c.blocked)
 // get_today
 const today=runTool('get_today',{},ctx(s)).data
 // late in get_today counts the rows it lists with late (past their due day), the same as each row's late (SPEC2 2-7).
 assert.deepEqual({...today.counts,late:c.late},c);assert.equal(today.owed.length,c.waiting)
 assert.equal(today.counts.late,[...today.sections.review,...today.sections.blocked,...today.sections.decide,...today.owed].filter(r=>r.late).length)
 // 今日简报: the rule brief and the material the assistant gets.
 const env={document:{addEventListener(){}},Owner,Dispatch:D,shift,h:String,b:String,ic:()=>'',fmt:String,s,d}
 const ui=new Function(...Object.keys(env),read('inbox-ui.js')+';return {briefRules,owedLate}')(...Object.values(env))
 const brief=ui.briefRules(s,d)
 assert.equal(brief.waiting,c.waiting);assert.match(brief.text,new RegExp('等交回 '+c.waiting+' 条'))
 assert.equal(ui.owedLate(s,d).length,c.poke)
 const ai=AIPrompt.briefData(s,d)
 assert.equal(ai.waiting,c.waiting);assert.equal(ai.owed.split('\n').filter(Boolean).length,Math.min(10,c.poke))
})

test('离线单文件版也带着「等对方」',async()=>{
 const {build}=await import('../build.mjs')
 const html=build(false)
 assert(html.includes("'d-wait'")&&html.includes('等对方'))
})

test('对方答应的事：话里说了哪天就记哪天；没说过日子的，催的时候不说「原定」',()=>{
 const d='2026-12-28',take=(who,quote)=>{let s=change(demoData(d),{type:'inbox-add',items:[{kind:'waiting',payload:{who,body:quote},source:{kind:'chat',name:'群',ref:'chat:w#1'},confidence:0.8,quote,speaker:who,when:d+' 09:00'}]},d,'w1');s=change(s,{type:'inbox-accept',id:s.inbox[0].id},d,'w2');return {s,x:D.state(s).work[0]}}
 const a=take('马总','1月8号前把合同寄过来');assert.equal(a.x.due,'2027-01-08');assert.match(D.nudge(a.s,a.x,d),/原定1月8日给我/)
 const b=take('马总','把合同寄过来');assert.equal(b.x.guess,true);assert.doesNotMatch(D.nudge(b.s,b.x,d),/原定/);assert.doesNotMatch(D.nudge(b.s,b.x,'2027-01-02'),/原定/)
})
