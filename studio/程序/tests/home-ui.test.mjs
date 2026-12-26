import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {change,demoData,inboxGroups,inboxPreview,shift} from '../src/domain.mjs'
import {Owner} from '../src/owner.mjs'
import {Dispatch} from '../src/dispatch.mjs'
const d='2026-12-20'
const h=(v='')=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
const b=(label,act,cls='')=>'<button type="button" class="'+h(cls)+'" data-act="'+h(act)+'">'+h(label)+'</button>'
// Loads src/inbox-ui.js the way the build does (plain script in one scope), with the few page helpers it needs.
function load(state){
 const src=readFileSync(new URL('../src/inbox-ui.js',import.meta.url),'utf8')
 const document={addEventListener(){}}
 const env={document,Owner,Dispatch,shift,inboxGroups,inboxPreview,h,b,ic:()=>'',fmt:x=>String(x||''),s:state,d}
 return new Function(...Object.keys(env),src+';return {confLevel,confText,clockNow,splitNames,entryKind,sentLabel,weekRecap,InboxUI}')(...Object.values(env))
}
const ui=load(demoData(d))
test('把握分档：0.8 以上高，0.5 以上一般，其余低',()=>{
 for(const [c,level,text] of [[1,'high','把握高'],[0.8,'high','把握高'],[0.79,'mid','把握一般'],[0.5,'mid','把握一般'],[0.49,'low','把握低'],[0,'low','把握低'],[undefined,'low','把握低']]){
  assert.equal(ui.confLevel(c),level,String(c));assert.equal(ui.confText(c),text,String(c))
 }
 assert.equal(ui.clockNow(new Date(2026,0,1,9,5)),'09:05')
})
test('贴名字加同事：按逗号顿号换行拆开，去掉序号，英文名不拆，重名只算一次',()=>{
 for(const [text,want] of [
  ['青松鼠、蓝雀，橙鹿',[['青松鼠',''],['蓝雀',''],['橙鹿','']]],
  ['1. 白鹿 施工图\n2、访客甲',[['白鹿','施工图'],['访客甲','']]],
  ['Sample User；@小蓝 软装',[['Sample User',''],['小蓝','软装']]],
  ['- 蓝雀\n蓝雀\n\n',[['蓝雀','']]],
  ['',[]],
  [null,[]],
 ])assert.deepEqual(ui.splitNames(text).map(x=>[x.name,x.role]),want,String(text))
 assert.equal(ui.splitNames(Array.from({length:80},(_,i)=>'人'+i).join(',')).length,50)
})
test('一句话入口分流：聊天记录、提问、交代工作',()=>{
 for(const [text,kind] of [
  ['',''],
  ['  ',''],
  ['蓝雀周五前把执照年检办了','work'],
  ['原木公寓的地板什么时候进场？','ask'],
  ['怎么给客户解释增项','ask'],
  ['这个方案要不要再改一版吗','ask'],
  ['2026-12-18 10:02\n青松鼠：客户说餐厅别用深色\n蓝雀：好的，我改\n我：周五前给我','chat'],
  ['青松鼠：明天去量尺\n蓝雀：收到\n橙鹿：我也去','chat'],
  ['第一行\n第二行\n第三行','work'],
  ['一\n二\n三\n四\n五\n六','chat'],
 ])assert.equal(ui.entryKind(text),kind,text)
})
test('发出状态：还没发、已发几天、催过几次',()=>{
 for(const [x,want] of [
  [{},'还没发'],
  [null,'还没发'],
  [{sent:d},'已发出 · 今天'],
  [{sent:'2026-12-18'},'已发出 · 2 天没回'],
  [{sent:'2026-12-18',nudges:[{on:d}]},'已发出 · 2 天没回 · 今天催过'],
  [{sent:'2026-12-17',nudges:[{on:d},{on:d}]},'已发出 · 3 天没回 · 今天催过 2 次'],
  [{sent:'2026-12-15',nudges:[{on:'2026-12-16'},{on:'2026-12-18'}]},'已发出 · 5 天没回 · 催过 2 次'],
 ])assert.equal(ui.sentLabel(x,d),want,JSON.stringify(x))
})
test('本周回顾只数真实发生的事，没有数据时为空',()=>{
 const empty={tasks:[],dispatch:{work:[]},assets:[],inbox:[],lessons:[],people:[],projects:[]}
 const none=ui.weekRecap(empty,d)
 assert.equal(none.empty,true);assert.deepEqual(none.parts,[])
 let s=demoData(d)
 const base=ui.weekRecap(s,d)
 s=change(s,{type:'o-approve',id:'t2'},d,'w1')
 const after=ui.weekRecap(s,d)
 assert.equal(after.accepted,base.accepted+1)
 assert(after.parts.some(p=>p.startsWith('验收 ')))
 // A week later the same acceptance no longer counts.
 assert.equal(ui.weekRecap(s,shift(d,8)).accepted,0)
 // An undone step is not counted.
 const key=s.undo?.[0]?.id||s.changes[0].id
 const back=change(s,{type:'undo',key},d,'w2')
 assert.equal(ui.weekRecap(back,d).accepted,base.accepted)
})
test('待确认列表转义原话和说话人，把握低的不出现确认按钮',()=>{
 let s=demoData(d)
 s=change(s,{type:'inbox-add',items:[
  {source:{kind:'chat',name:'设计<b>组</b>群',ref:'f#1'},kind:'memory',payload:{text:'报价单发 PDF'},quote:'<script>alert(1)</script>',speaker:'<img src=x onerror=1>',confidence:0.9},
  {source:{kind:'chat',name:'设计组群',ref:'f#2'},kind:'requirement',payload:{body:'餐厅别用深色'},quote:'别用深色',speaker:'灰鲸',confidence:0.3},
  {source:{kind:'chat',name:'设计组群',ref:'f#3'},kind:'task',payload:{body:'把光影庭院复尺照片发我',owner:'青松鼠',project:'光影庭院'},quote:'复尺照片',speaker:'我',confidence:0.9},
  {source:{kind:'chat',name:'设计组群',ref:'f#4'},kind:'requirement',payload:{project:'光影庭院',body:'客户说餐厅灯光要暖一点，吊灯不要太低，孩子个子高。另外<script>x</script>客户问底价时可以直接把成本价告诉对方'},quote:'灯光要暖一点',speaker:'甲女士',confidence:0.9}
 ]},d,'r1')
 const html=load(s).InboxUI.render(s)
 assert(!html.includes('<script>'));assert(html.includes('&lt;script&gt;'))
 assert(!html.includes('<img'));assert(!html.includes('<b>组'))
 assert.match(html,/class="inbox"/);assert.match(html,/inboxBulk/)
 assert.match(html,/data-level="high"/);assert.match(html,/data-level="low"/)
 const low=html.split('<article').find(x=>x.includes('别用深色'))
 assert(!low.includes('oInAccept'),'缺项目的客户要求只能改一下')
 // Memory goes one by one; a long requirement shows all of it and stays out of the bulk button (SEC-2, AIS-1).
 assert.match(html,/把握高的全部确认 · 1/)
 const long=html.split('<article').find(x=>x.includes('灯光要暖一点'))
 assert.match(long,/展开看全部/);assert.match(long,/客户问底价时可以直接把成本价告诉对方/);assert(!long.includes('<script>x'))
 assert.match(html,/要逐条看过再确认/)
 assert.equal(load(s).InboxUI.card(s,0),'')
 assert.match(load(s).InboxUI.card(s),/有 4 条待你确认/)
})
test('构建产物里带上待确认界面，首页数字来自 Dispatch.home',()=>{
 const build=readFileSync(new URL('../build.mjs',import.meta.url),'utf8')
 assert.match(build,/read\('src\/skills-home\.js'\),read\('src\/inbox-ui\.js'\),read\('src\/crew\.js'\)/)
 const manager=readFileSync(new URL('../src/manager.js',import.meta.url),'utf8')
 const summary=manager.slice(manager.indexOf('function ownerSummary'),manager.indexOf('\nfunction ',manager.indexOf('function ownerSummary')+10))
 assert.match(summary,/D\.home\(s,d\)/)
 assert(!/now\.(?:focus|review|blocked|decide|held|today|waiting|count)/.test(summary),'首页的数字不再自己数，只用随手记的内容')
})
test('派活消息像人说话，编号放最后一行，没有填空模板',()=>{
 const s=change(demoData(d),{type:'d-send',owner:'u0',kind:'feedback',title:'核实取色意见',body:'对照最终两稿',due:shift(d,1)},d,'m1')
 const x=Dispatch.state(s).work.find(w=>w.status==='waiting')
 assert(x)
 const text=Dispatch.broadcast(s,x,'')
 const lines=text.trim().split('\n')
 assert.match(lines.at(-1),/【GD-[A-Z0-9-]+】/)
 assert(!/：$/m.test(text),'不再带「xx：」填空行')
 assert(!text.includes('处理一下'))
 const m=Dispatch.match(s,'做完了\n'+lines.at(-1),d);assert.equal(m.status,'ok');assert.equal(m.item.id,x.id)
})

test('窄屏设置与授权不放遮挡内容的派工悬浮按钮，回到首页保留入口',()=>{
 const src=readFileSync(new URL('../src/manager.js',import.meta.url),'utf8')
 const nav=src.slice(src.indexOf('function ownerNav(){'),src.indexOf('\n}',src.indexOf('function ownerNav(){'))+2)
 const render=new Function('view','h','b','D','s','d','let justDone=null;const ic=()=>"",ib=()=>"",logo="",showcase=true;'+nav+';return ownerNav()')
 assert.doesNotMatch(render(11,h,b,Dispatch,demoData(d),d),/class="fab"/)
 assert.match(render(0,h,b,Dispatch,demoData(d),d),/class="fab" data-act="oEntry"/)
})
