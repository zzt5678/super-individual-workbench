// Fixes from the last review round (f-front): entry routing for short chat pastes, counting returns once, the nudge
// clock, brief sources that open a project, group confirming in 待确认, outside assistants' self-graded confidence,
// lesson advice in dispatch messages, a fill-in page for a task already sent, and the attachment path in OpenAPI.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {openPages} from './page-fixture.mjs'
import {build} from '../build.mjs'
import {change,demoData,inboxGroups,inboxPreview,shift} from '../src/domain.mjs'
import {Owner} from '../src/owner.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {ChatParse} from '../src/chat-parse.mjs'
import {SkillHints} from '../src/skill-hints.mjs'
import {openapi} from '../src/gateway.mjs'
const d='2026-12-20'
const h=(v='')=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
const b=(label,act,cls='')=>'<button type="button" class="'+h(cls)+'" data-act="'+h(act)+'">'+h(label)+'</button>'
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
function inbox(state,extra={}){
 const env={document:{addEventListener(){}},Owner,Dispatch,ChatParse,shift,inboxGroups,inboxPreview,h,b,ic:()=>'',fmt:x=>String(x||''),s:state,d,ensure:(v,m)=>{if(!v)throw Error(m)},...extra}
 return new Function(...Object.keys(env),read('inbox-ui.js')+';return {entryKind,splitEntry,briefRules,owedLate,lastPoke,repeatReturns,sourceAct,InboxUI}')(...Object.values(env))
}
const person=(s,name)=>s.people.find(p=>p.name===name).id

test('CVA-1 总入口：桌面聊天工具短聊天和 [时间] 名字: 内容 认成聊天；一条消息和普通多行交代仍是交代工作',()=>{
 const ui=inbox(demoData(d))
 for(const [text,kind] of [
  ['蓝雀 10:01\n吊顶下周三前改好\n灰鲸 10:03\n客户说餐桌要换成圆的','chat'],
  ['[2024-12-20 10:01] 蓝雀: 吊顶下周三前改好\n[2024-12-20 10:03] 灰鲸: 客户说餐桌要换成圆的','chat'],
  ['蓝雀 2026/12/18 9:15\n好的，我周四上午发你\n青松鼠 2026/12/18 9:20\n收到','chat'],
  ['蓝雀 10:01\n吊顶下周三前改好','work'],
  ['[2024-12-20 10:01] 蓝雀: 吊顶下周三前改好','work'],
  ['蓝雀：改吊顶','work'],
  ['蓝雀：改吊顶\n灰鲸：去量房','work'],
  ['让蓝雀周三前出软装清单\n灰鲸明天去量房','work'],
  ['蓝雀周五前把执照年检办了','work'],
  ['原木公寓的地板什么时候进场？','ask'],
 ])assert.equal(ui.entryKind(text),kind,text)
 // Without the parser (older pages), the line rules still decide.
 assert.equal(inbox(demoData(d),{ChatParse:undefined}).entryKind('蓝雀 10:01\n吊顶下周三前改好\n灰鲸 10:03\n客户说餐桌要换成圆的'),'work')
 assert.deepEqual(inbox(demoData(d)).splitEntry(demoData(d),'蓝雀 10:01\n吊顶下周三前改好\n灰鲸 10:03\n客户说餐桌要换成圆的',d),[],'聊天不再拆成带时间戳的任务')
})

test('JRN-10 退回一次只算一次：挂在任务上的填写页，退回同时写进任务记录，不重复计数',()=>{
 let s=demoData(d)
 const who=person(s,'蓝雀'),t=s.tasks.find(x=>x.owner===who&&!x.finished&&x.state!=='待验收'&&!Dispatch.forTask(s,x.id))
 assert(t,'演示数据里要有蓝雀一件没交回的事')
 s=change(s,{type:'d-send',task:t.id,title:t.title,body:t.description||t.title,due:shift(d,2)},d,'w1')
 const w=Dispatch.forTask(s,t.id)
 s=change(s,{type:'d-reply',id:w.id,code:Dispatch.code(w),answers:{result:'第一版做好了'}},d,'w2')
 s=change(s,{type:'d-back',id:w.id,body:'第二版把沙发墙的尺寸标上再发我'},d,'w3')
 const back=s.tasks.find(x=>x.id===t.id).logs.filter(l=>l.action==='return'&&!l.undone).length
 assert.equal(back,1,'任务记录里有这一次退回')
 assert.equal(inbox(s).repeatReturns(s,who,'沙发墙尺寸'),null,'只退回过一次，不提示「最近 2 次」')
})

test('JRN-11 催过以后重新计时：最后一次催办后满两天才再算「该催了」',()=>{
 const ui=inbox(demoData(d))
 for(const [x,want] of [
  [{},''],
  [{sent:'2026-12-17'},'2026-12-17'],
  [{sent:'2026-12-17',nudges:[{on:'2026-12-20'},{on:'2026-12-18'}]},'2026-12-20'],
  [{sent:'2026-12-19',nudges:[{on:'2026-12-18'}]},'2026-12-19'],
  [{sent:'2026-12-17',nudges:[{on:''},null]},'2026-12-17'],
 ])assert.equal(ui.lastPoke(x),want,JSON.stringify(x))
 let s=demoData(d)
 s=change(s,{type:'d-send',kind:'task',owner:person(s,'橙鹿'),project:'',title:'出软装清单',body:'出软装清单',due:shift(d,3)},shift(d,-3),'w-late')
 const id=Dispatch.state(s).work[0].id,hit=st=>inbox(st).owedLate(st,d).some(r=>r.work===id||r.id===id)
 s=change(s,{type:'d-mark-sent',id},shift(d,-3),'w-sent')
 assert(hit(s),'三天没回，该催了')
 const nudged=change(s,{type:'d-nudge',id},d,'w-nudge')
 assert(!hit(nudged),'今天催过，不再算该催了')
 assert.notEqual(inbox(nudged).briefRules(nudged,d).first?.ref,'work:'+id,'今天催过的不当「先办」')
 assert(inbox(nudged).owedLate(nudged,shift(d,2)).some(r=>r.work===id),'催过两天后又算')
})

test('简报来源：项目引用能打开项目，不存在的项目不给入口',()=>{
 const s=demoData(d),ui=inbox(s),p=s.projects[0]
 for(const [ref,want] of [['project:'+p.id,'project:'+p.id],['project:nope',''],['project:',''],['memory:nope','']])assert.equal(ui.sourceAct(s,ref),want,ref)
})

test('CVB-4 外部助手自报的把握程度封顶，不进「把握高的全部确认」',()=>{
 const base=demoData(d)
 for(const [kind,conf,want] of [['agent',0.95,0.7],['agent',0.7,0.7],['agent',0.3,0.3],['chat',0.95,0.95],['ai',0.9,0.7],['rule',0.6,0.6]]){
  const s=change(base,{type:'inbox-add',items:[{source:{kind,name:'测试'},kind:'memory',payload:{text:'周一上午不排现场 '+kind+conf},confidence:conf}]},d,'i1')
  assert.equal(s.inbox[0].confidence,want,kind+' '+conf)
 }
 // An item stored before the cap (older data) is still left out of the global confirm.
 // (Tasks here: long-term memory is confirmed one by one anyway, AIS-1.)
 const task=(kind,name,body)=>({source:{kind,name},kind:'task',payload:{body,owner:'青松鼠',project:'光影庭院'},confidence:0.9})
 let s=change(base,{type:'inbox-add',items:[task('chat','群','把光影庭院复尺照片发我'),task('agent','克劳德','把光影庭院灯具清单发我')]},d,'i2')
 s.inbox.find(x=>x.source.kind==='agent').confidence=0.9
 const g=inboxGroups(s,d)
 assert.equal(g.find(x=>x.kind==='agent').high,0);assert.equal(g.find(x=>x.kind==='agent').ready,0)
 s=change(s,{type:'inbox-accept-high'},d,'i3')
 assert.equal(s.inbox.find(x=>x.source.kind==='chat').status,'accepted')
 assert.equal(s.inbox.find(x=>x.source.kind==='agent').status,'open')
 // Nor through 「这一组全部确认」: the group is left for one-by-one looking.
 s=change(s,{type:'inbox-accept-high',group:'agent|克劳德'},d,'i4')
 assert.equal(s.inbox.find(x=>x.source.kind==='agent').status,'open')
})

test('CVB-4 往年资料按组确认：只确认这一组里信息齐全的，别的组和缺信息的留下',()=>{
 const rows=[...Array.from({length:5},(_,i)=>({source:{kind:'chat',name:'往年项目清单',doc:true},kind:'project',payload:{name:'往年项目'+i,brief:'面积 '+(100+i),done:true,closed:'2024'},confidence:0.7})),
  // D3: a row that would become a project in progress is never confirmed with the group.
  {source:{kind:'chat',name:'往年项目清单',doc:true},kind:'project',payload:{name:'还在做的项目',brief:'面积 90'},confidence:0.7},
  {source:{kind:'chat',name:'往年项目清单',doc:true},kind:'requirement',payload:{body:'客户想要开放厨房'},confidence:0.6},
  {source:{kind:'chat',name:'工作群'},kind:'memory',payload:{text:'周一上午不排现场'},confidence:0.6}]
 let s=change(demoData(d),{type:'inbox-add',items:rows},d,'g1')
 const groups=inboxGroups(s,d),list=groups.find(g=>g.name==='往年项目清单')
 assert.equal(list.items.length,7);assert.equal(list.high,0);assert.equal(list.ready,5)
 for(const [group,err] of [['nope|x',/处理完/],[list.key,null]]){
  if(err){assert.throws(()=>change(s,{type:'inbox-accept-high',group},d,'g2'),err);continue}
  s=change(s,{type:'inbox-accept-high',group},d,'g2')
 }
 assert.match(s.changes[0].msg,/已确认 5 条/)
 for(let i=0;i<5;i++)assert(s.projects.some(p=>p.name==='往年项目'+i),'往年项目'+i)
 assert.equal(s.inbox.filter(x=>x.status==='open').length,3,'缺项目的一条、进行中的新项目和别的组留下')
 assert(!s.projects.some(p=>p.name==='还在做的项目'))
 // The page: every group of two or more (not outside assistants) gets its own button.
 const html=inbox(s).InboxUI.render(change(demoData(d),{type:'inbox-add',items:rows},d,'g3'))
 assert.match(html,/这一组全部确认 · 5/);assert.match(html,/2 条还缺信息或要逐条看过/)
})

test('JRN-9 派活消息里写老板记下的经验，不写上次退回的原话；没有经验时原话去掉称呼和版次',()=>{
 let s=demoData(d)
 const who=person(s,'蓝雀'),t=s.tasks.find(x=>x.owner===who&&!x.finished)
 Object.assign(t,{title:'客厅平面改两版',finished:shift(d,-1),evidence:'两版客厅平面',state:'已完成'})
 t.logs.unshift({action:'return',on:shift(d,-3),body:'小蓝，第二版把沙发墙的尺寸标上再发我。',state:'进行中'})
 const text='小蓝周五前把住宅样例乙客厅平面出一版给我'
 const before=SkillHints.forWork(s,{text},d).find(x=>x.title==='上次这类活被退回过')
 assert(before,'没有经验时提示上次退回')
 assert.deepEqual(before.checklist,['每一版把沙发墙的尺寸标上再发我。'],'称呼去掉，版次换成每一版')
 s=change(s,{type:'sk-note',text:'客厅平面沙发墙尺寸',title:'客厅平面要标沙发墙',do:['出客厅平面时，每一版都要标沙发墙总长和净高'],checklist:['小蓝，第二版把沙发墙的尺寸标上再发我。'],source:{kind:'return',ref:'task:'+t.id,name:'退回原因'}},d,'k1')
 const hints=SkillHints.forWork(s,{text},d),lines=hints.flatMap(x=>x.checklist)
 assert(lines.includes('出客厅平面时，每一版都要标沙发墙总长和净高'),JSON.stringify(hints))
 assert(!lines.some(l=>/第二版/.test(l)),'原话不再出现')
 assert(!hints.some(x=>x.title==='上次这类活被退回过'),'记成经验的退回不再单独提示')
})

test('JRN-8 已经发出去的事补一个填写页：沿用发出日期和催办记录，不再显示「还没发」',()=>{
 let s=demoData(d)
 const who=person(s,'蓝雀'),t=s.tasks.find(x=>x.owner===who&&!x.finished&&x.state!=='待验收'&&!Dispatch.forTask(s,x.id))
 s=change(s,{type:'o-mark-sent',id:t.id,time:'09:00'},shift(d,-2),'m1')
 s=change(s,{type:'o-nudge',id:t.id,time:'10:00'},shift(d,-1),'m2')
 s=change(s,{type:'d-send',task:t.id,title:t.title,body:t.title,due:shift(d,2)},d,'m3')
 const w=Dispatch.forTask(s,t.id)
 assert.equal(w.sent,shift(d,-2));assert.equal(w.sentTime,'09:00');assert.equal(w.nudges.length,1)
 const row=Dispatch.find(s,{},d).find(r=>r.id===t.id)
 assert.equal(row.status,'等回复')
 // A task never sent still starts as 还没发.
 let u=demoData(d)
 const t2=u.tasks.find(x=>x.owner===who&&!x.finished&&x.state!=='待验收'&&!Dispatch.forTask(u,x.id)&&!x.sent)
 u=change(u,{type:'d-send',task:t2.id,title:t2.title,body:t2.title,due:shift(d,2)},d,'m4')
 assert.equal(Dispatch.forTask(u,t2.id).sent,'')
})

test('PRO-4 可看图的连接：接口说明里有取图片原件的地址',()=>{
 const url='http://127.0.0.1:4179'
 for(const [scopes,has] of [[['read'],false],[['read','propose'],false],[['read','vision'],true]]){
  const doc=openapi(url,scopes),p=doc.paths['/api/v1/attachments/{id}']
  assert.equal(!!p,has,scopes.join(','))
  if(p){assert.equal(p.get.operationId,'getAttachment');assert.equal(p.get.parameters[0].in,'path')}
  const ids=Object.values(doc.paths).flatMap(x=>Object.values(x).map(o=>o.operationId))
  assert.equal(new Set(ids).size,ids.length,'operationId 不重复')
 }
})

test('JRN-1 新装第一次打开进自己的所；只有明确选过示例才进示例',()=>{
 const app=read('app.js')
 assert.match(app,/space=localStorage\.getItem\('owner\.space'\)==='demo'\?'demo':'private'/)
 assert.match(read('onboarding.js'),/先看看示例[^']*','swap'/)
})

test('弹层里的勾选行（导入聊天记录「记住这些对应」「换成代号再发」）整行可点，至少 44px 高',()=>{
 const css=readFileSync(new URL('../src/forms.css',import.meta.url),'utf8')
 assert.match(css,/#dlg label\.check\{[^}]*min-height:44px/)
 const ui=readFileSync(new URL('../src/chat-ui.js',import.meta.url),'utf8')
 for(const id of ['ciRemember','ciMask'])assert.match(ui,new RegExp('<label class="check"><input type="checkbox" id="'+id+'"'),id)
})

test('手机上待确认每条的四个按钮各占一行字，不折成两行',()=>{
 const css=readFileSync(new URL('../src/kit.css',import.meta.url),'utf8')
 const phone=css.slice(css.indexOf('@media(max-width:720px){\n .inboxItem'))
 assert.match(phone,/\.inboxActions>\*\{flex:1 1 auto;white-space:nowrap;padding-inline:8px\}/)
})

test('交互与文案细节：称呼增删、搜索键盘导航、筛选清空、设置导航高亮与反馈带对象名',()=>{
 const app=read('app.js'),mgr=read('manager.js'),crew=read('crew.js'),board=read('board.js'),set=read('settings.js')
 // 不假设启动图标在桌面、不在设置里写 localStorage、不混用「演示数据/文字台账」
 assert.doesNotMatch(app+mgr+set,/桌面上的「打开老板工作台」|localStorage 里|文字台账|切换工作空间/)
 // 全局搜索支持上下键与回车直达，空闲按 / 直达搜索框，筛选空状态可一键清空
 assert.match(app,/e\.key==='ArrowDown'\|\|e\.key==='ArrowUp'/)
 assert.match(app,/e\.key==='\x2f'&&s&&!sheetShown\(\)/)
 assert.match(app,/clearProj/);assert.match(board,/txClearSearch/)
 // 同事称呼可管理并支持一键去掉，一句话交代支持直接展开选项目或负责人
 assert.match(mgr,/oAliasDel:/);assert.match(mgr,/oEntryPicks/);assert.match(crew,/管理称呼/)
 // 设置页导航带 aria-current 同步，授权到期日固定中文年月日
 assert.match(set,/aria-current="true"/);assert.doesNotMatch(set,/toLocaleDateString/)
 // 领域层反馈带具体名称，方便在「最近操作」与提示条里看清改了哪项
 let s=demoData(d)
 s=change(s,{type:'staff',name:'金燕',role:'助理设计'},d,'ux1')
 assert.equal(s.changes[0].msg,'已添加同事「金燕」')
 s=change(s,{type:'project',id:'p0',name:'光影庭院',category:'庭院住宅',phase:'设计深化',size:240,style:'自然现代',palette:'',brief:'',owner:'u0',next:'',art:0},d,'ux2')
 assert.equal(s.changes[0].msg,'已更新「光影庭院」')
})

// ---------- the round after the old assistant was taken out ----------
// A page script run with only the globals it is given; `from` … `to` is the piece of the file that is wanted.
const piece=(file,from,to,env)=>{const t=read(file),a=t.indexOf(from),z=t.indexOf(to,a);assert(a>=0&&z>a,file+' '+from);return new Function(...Object.keys(env),t.slice(a,z)+'\nreturn '+/(?:function|const|let) (\w+)/.exec(from)[1])(...Object.values(env))}

test('工作简报按最新的一条记录算：示例里已经办完的不再算「未完成」；受阻的事写的是真正的原因',async()=>{
 const s=demoData(d),p=openPages(s,{day:d,space:'demo'});await p.act('dayNow');const html=p.page(4),open=+/(\d+) 件未完成/.exec(html)[1]
 assert.equal(open,s.tasks.filter(t=>!t.finished).length)
 const last=piece('app.js','const lastLog=','\n',{}),t={logs:[{on:'2026-12-01',body:'早的'},{on:'2026-12-09',body:'晚的'},{on:'2026-12-10',body:'撤回的',undone:true}]}
 assert.equal(last(t).body,'晚的');assert.equal(last({logs:[...t.logs].reverse()}).body,'晚的','记录从新到旧、从旧到新都一样');assert.equal(last(t,'2026-12-05').body,'早的')
 assert.equal(last({logs:[]})?.body,undefined)
})
test('员工页每件工作的状态只说一次',()=>{
 const p=openPages(demoData(d),{day:d,space:'demo'}),html=p.page(3)
 const rows=html.split('class="workLine').slice(1);assert(rows.length>1)
 for(const row of rows)assert((row.slice(0,900).match(/还没发/g)||[]).length<=1,row.slice(0,300))
 assert.doesNotMatch(html,/heroScene|lineArt|<picture/)
})
test('资料的复用范围：点已经选着的那个，不报错也不多记一笔',async()=>{
 const text=read('manager.js'),line=text.slice(text.indexOf("case 'oScope':"),text.indexOf("\n",text.indexOf("case 'oScope':"))),saved=[]
 const run=new Function('kind','a','z','byId','s','save','assetInfo','return (async()=>{switch(kind){'+line+'}})()'),go=z=>run('oScope','a1',z,(l,id)=>l.find(x=>x.id===id),{assets:[{id:'a1',rights:'仅限本项目'}]},async c=>saved.push(c.rights),()=>'open')
 assert.equal(await go('仅限本项目'),'open');assert.deepEqual(saved,[]);await go('禁止复用');assert.deepEqual(saved,['禁止复用'])
})
test('「交代工作」贴得下一整段聊天；别的格子放不下时说清楚少了多少字，不悄悄截掉',async()=>{
 assert.match(await openPages(demoData(d),{day:d,space:'demo'}).act('oEntry'),/name="body" maxlength="60000"/)
 const said=[],cut=piece('app.js','function cutPaste','\ndocument.addEventListener',{notice:t=>said.push(t)}),paste=(target,text)=>cut({target,clipboardData:{getData:()=>text}})
 paste({maxLength:1200,value:'已有十个字的一句话啊',selectionStart:10,selectionEnd:10},'字'.repeat(1500));assert.deepEqual(said,['这一格最多 1200 字，最后 310 字没有放进来'])
 paste({maxLength:1200,value:'字'.repeat(1200),selectionStart:0,selectionEnd:1200},'换\r\n成新的');paste({maxLength:-1,value:''},'字'.repeat(9999));paste({},'x');assert.equal(said.length,1)
})
test('从外面点进来：要开通助手就打开设置里的「助手」；记录换成备份的事每个浏览器只说一次',()=>{
 const calls=[],at={href:'http://127.0.0.1/?assistant=settings#',search:''}
 piece('app.js','function openAsked','\nasync function submitForm',{location:at,history:{replaceState(){}},BossChat:{open:()=>calls.push('chat')},Settings:{open:x=>calls.push(x)}})();assert.deepEqual(calls,['assistant'])
 const text=read('app.js'),from=text.indexOf('let rescuedInfo=null'),to=text.indexOf('\n// Links from outside',from),mem={},boxes=[]
 const make=info=>new Function('localStorage','openBox','viewActions','hint','b','setWhen',text.slice(from,to).replace('rescuedInfo=null','rescuedInfo='+JSON.stringify(info))+';return sayRescued')({getItem:k=>mem[k]??null,setItem:(k,v)=>{mem[k]=v}},(t,html)=>boxes.push(t+html),()=>{},t=>t,l=>l,v=>v)
 make(null)();assert.equal(boxes.length,0)
 const info={at:'2026-12-20T01:00:00Z',from:'2026-12-19T01:00:00Z',backup:'x',aside:'studio.sqlite.damaged-1'};make(info)();make(info)()
 assert.equal(boxes.length,1);assert.match(boxes[0],/已经换成备份.*2026-12-19T01:00:00Z 的备份.*studio\.sqlite\.damaged-1/)
 make({...info,at:'2026-12-21T01:00:00Z',aside:''})();assert.match(boxes[1],/^记录文件不见了/);assert.doesNotMatch(boxes[1],/坏的文件/)
 make({...info,at:'2026-12-22T01:00:00Z',lost:['操作日志']})();assert.match(boxes[2],/操作日志里有几处读不出来，那几处停在备份那一刻.*其余的.*是最新的/);make({...info,at:'2026-12-23T01:00:00Z',lost:[]})();assert.match(boxes[3],/没有少东西/)
 make({...info,at:'2026-12-24T01:00:00Z',backup:'',from:'',lost:['附件原件']})();assert.match(boxes[4],/^记录文件坏了一处，已经修好.*没有找到备份.*附件原件里有几处读不出来，那几处没有了/)
})

// ---------- docs/ui-contracts.md §0 ----------
const sheets=readdirSync(new URL('../src/',import.meta.url)).filter(f=>f.endsWith('.css')).map(f=>[f,read(f)]),rules=css=>[...css.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m=>[m[1].trim(),m[2]])
test('白底、黑字、细线：渐变只画下拉箭头和收起的一截，圆头只给开关和小点，页面不垫米色',()=>{
 for(const [f,css] of sheets)for(const [sel,body] of rules(css)){
  if(/gradient\(/.test(body))assert(/mask-image:/.test(body)||/select/.test(sel)&&/45deg/.test(body),f+' '+sel+' 用了渐变')
  if(/border-radius:var\(--r-pill\)/.test(body))assert(!/\bbutton\b|Btn|Chip|chDown/.test(sel),f+' '+sel+' 是胶囊按钮')
  if(/#gwConnect .setSection$|personHero$/.test(sel))assert(!/background/.test(body),f+' '+sel+' 垫了底色')
 }
 assert.doesNotMatch(sheets.map(x=>x[1]).join(''),/heroScene|lineArt|\.(?:copyWe|lineCopy) svg[^{]*\{color:var\(--ok\)/)
 assert.match(build(true),/<meta name="theme-color" content="#ffffff">/);assert.doesNotMatch(read('server.mjs')+build(true).replace(/<svg[\s\S]*?<\/svg>/g,''),/#faf9f6|#fbfaf7|#2f3b33/i)
})
test('平板的菜单条放得下全部入口：公司名会缩，数字不占位；手机页脚的「设置」不折成两行',()=>{
 const css=read('owner-day.css').replace(/\s+/g,''),ui=read('ui.css').replace(/\s+/g,'')
 const tablet=css.slice(css.indexOf('@media(max-width:1080px)'));assert.match(tablet,/\.dyCap\.brand\{[^}]*max-width:132px[^}]*min-width:21px/);assert.match(tablet,/\.dyCap\.navbtn\.pip\{position:static/)
 assert.match(css,/@media\(pointer:coarse\)\{\.dyCap\{gap:12px\}/)
 assert.match(css.slice(css.indexOf('@media(max-width:720px)')),/\.dyCap\.navbtn\.pip\{position:absolute/,'手机上数字还在图标角上')
 assert.match(ui,/#foot>button\{flex:none;white-space:nowrap\}/)
})
