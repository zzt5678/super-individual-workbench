// Chat and old-record parsing, nickname matching and rule extraction (table driven).
// Every sample under tests/fixtures/chat is fictional: people and companies are made up.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ChatParse} from '../src/chat-parse.mjs'
import {demoData,change} from '../src/domain.mjs'
const DAY='2026-12-20'
const fixture=name=>readFileSync(new URL('./fixtures/chat/'+name,import.meta.url),'utf8')
const S=()=>demoData(DAY)

test('格式识别：每种来源一份虚构样例，读出说话人、时间、内容和消息类型',()=>{
 const cases=[
  ['archive-pc.txt','name-time',3,{speaker:'橙鹿',time:'2026-12-18 09:15',text:'好的，我周四上午发你'},{2:'image'},{3:'原木公寓木工明天进场\n现场我盯着'}],
  ['forward.txt','forward',3,{speaker:'灰鲸',time:'2026-12-18 14:20',approx:true},{3:'recall'}],
  ['mail.txt','mail',3,{speaker:'橙鹿',time:'2026-12-18 09:15'},{2:'voice'},{3:'方案已发你邮箱'}],
  ['export.txt','time-name',3,{speaker:'橙鹿',time:'2026-12-18 09:15'},{2:'file'}],
  ['export.csv','csv',3,{speaker:'橙鹿',time:'2026-12-18 09:15'},{2:'image'},{3:'麻烦把餐厅立面\n再核一遍'}],
  ['export.html','html',3,{speaker:'橙鹿',time:'2026-12-18 09:15'},{},{2:'收到 & 等你'}],
  ['export.json','json',3,{speaker:'橙鹿',time:'2026-12-18 09:15'},{2:'image'}],
  ['export-messages.json','json',2,{speaker:'橙鹿',time:'2026-12-18 09:15'},{},{2:'收到，周四见'}],
  ['team-chat.csv','csv',3,{speaker:'橙鹿',time:'2026-12-18 09:15'},{2:'image'}],
  ['teamchat.txt','name-time',2,{speaker:'橙鹿(sample03)',time:'2026-12-18 09:15'}],
  ['teamchat.csv','csv',2,{speaker:'橙鹿',time:'2026-12-18 09:15'}],
  ['teamclient.txt','name-time',2,{speaker:'橙鹿',time:'2026-12-18 09:15'}],
  ['bracket.txt','bracket',3,{speaker:'橙鹿',time:'2026-12-18 09:15'},{},{2:'收到\n等你消息'}],
  ['inline.txt','inline',3,{speaker:'橙鹿',time:'2026-12-18 09:15'}],
  ['colon-dated.txt','colon',4,{speaker:'橙鹿',time:'2026-12-18'},{},{4:'@蓝雀 麻烦把进场照片发群里'}],
  ['phone-copy.txt','colon',2,{speaker:'橙鹿',time:'2026-12-18 09:15',approx:true},{},{}],
  ['plain.txt','plain',3,{speaker:'',kind:'para'}]
 ]
 for(const [file,format,count,first,kinds={},texts={}] of cases){
  const p=ChatParse.parse(fixture(file),{day:DAY})
  assert.equal(p.format,format,file)
  assert.equal(p.messages.length,count,file)
  for(const [k,v] of Object.entries(first))assert.equal(p.messages[0][k],v,file+' · '+k)
  for(const [n,k] of Object.entries(kinds))assert.equal(p.messages[n-1].kind,k,file+' · 第'+n+'条类型')
  for(const [n,t] of Object.entries(texts))assert.equal(p.messages[n-1].text,t,file+' · 第'+n+'条内容')
  assert(p.messages.every((m,i)=>m.n===i+1),file+' 序号连续')
 }
 const phone=ChatParse.parse(fixture('phone-copy.txt'),{day:DAY})
 assert.equal(phone.messages[1].time,'2026-12-18 15:05','下午 3:05 换成 24 小时')
 assert(phone.warnings.some(w=>/没写年份/.test(w)),'缺年份要提示')
 assert.equal(ChatParse.parse(fixture('export.html'),{day:DAY}).inner,'name-time')
})

test('格式识别有把握度：拿不准时标 uncertain，可以指定格式重读',()=>{
 const plain=ChatParse.parse(fixture('plain.txt'),{day:DAY})
 assert.equal(plain.uncertain,true)
 const sure=ChatParse.parse(fixture('mail.txt'),{day:DAY})
 assert.equal(sure.uncertain,false);assert(sure.confidence>=0.8)
 assert(sure.candidates.length>=1&&sure.candidates[0].label)
 const forced=ChatParse.parse('橙鹿：今天到吗\n蓝雀：到',{day:DAY,format:'plain'})
 assert.equal(forced.format,'plain');assert.equal(forced.messages.length,2)
 assert.equal(ChatParse.parse(fixture('table-projects.tsv'),{day:DAY}).format,'table','带表头的表格不当聊天记录')
 assert.equal(ChatParse.parse('',{day:DAY}).messages.length,0)
})

test('时间：缺年份、只有时分、昨天周几、上午下午、跨零点都按上下文推断并标不确定',()=>{
 const ctx=()=>ChatParse.context(DAY)
 const cases=[
  ['2026-12-18 09:15:02',{},'2026-12-18 09:15',false],
  ['2026/12/8 9:05',{},'2026-12-08 09:05',false],
  ['2026年12月18日 下午3:05',{},'2026-12-18 15:05',false],
  ['12-18 14:20',{},'2026-12-18 14:20',true],
  ['12-25 10:00',{},'2025-12-25 10:00',true],
  ['12-25 10:00',{year:2026,yearSure:true},'2026-12-25 10:00',false],
  ['10:30',{},'10:30',true],
  ['10:30',{date:'2026-12-01'},'2026-12-01 10:30',false],
  ['01:10',{date:'2026-12-01',clock:'23:40'},'2026-12-02 01:10',true],
  ['昨天 08:00',{},'2026-12-19 08:00',true],
  ['周三 08:00',{},'2026-12-16 08:00',true],
  ['晚上 9:00',{date:'2026-12-01'},'2026-12-01 21:00',false],
  ['凌晨 12:30',{date:'2026-12-01'},'2026-12-01 00:30',false],
  ['9:00 PM',{date:'2026-12-01'},'2026-12-01 21:00',false]
 ]
 for(const [raw,start,time,approx] of cases){
  const c=Object.assign(ctx(),start)
  const r=ChatParse.readStamp(raw,c)
  assert.equal(r.time,time,raw);assert.equal(r.approx,approx,raw+' 不确定标记')
 }
})

test('非文字消息标成对应类型并保留占位',()=>{
 const cases=[['[图片]','image'],['[语音] 12"','voice'],['[视频]','video'],['[文件] 报价单.pdf','file'],['[动画表情]','sticker'],['"紫兔" 撤回了一条消息','recall'],['[链接] 一篇文章','link'],['[位置]','location'],['[转账]','money'],['[语音通话] 通话时长 02:10','call'],['[聊天记录]','record'],['白鸥邀请金燕加入了群聊','system'],['好的我周四发','text']]
 for(const [t,k] of cases)assert.equal(ChatParse.kindOf(t,''),k,t)
 assert.equal(ChatParse.kindOf('白鸥邀请金燕加入了群聊','白鸥'),'text','有说话人时不当系统提示')
})

test('对号入座：完全一致、称呼、备注格式、包含、客户和外部、上次记住的',()=>{
 const s=S()
 const cases=[
  ['橙鹿','staff','u2','exact'],['小鹿','staff','u2','exact'],['松鼠 Lead','staff','u0','exact'],['橙鹿（软装）','staff','u2','note'],['设计-灰鲸','staff','u1','note'],['软装-橙鹿','staff','u2','note'],
  ['小橙','staff','u2','derived'],['蓝工','staff','u3','derived'],['橙鹿Staff','staff','u2','contains'],['橙鹿(sample03)','staff','u2','note'],['🌿橙鹿','staff','u2','note'],['紫兔设计师','staff','u4','note'],
  ['我','self','','self'],['老板','self','','self'],['甲女士（光影庭院业主）','client','','hint'],['甲方建材小铜','client','','hint'],['群通知','ignore','','hint'],['路人甲','','','']
 ]
 for(const [name,type,id,how] of cases){
  const g=ChatParse.guess(s,name)
  assert.equal(g.type,type,name);assert.equal(g.id,id,name);assert.equal(g.how,how,name)
 }
 assert.deepEqual(JSON.parse(JSON.stringify(ChatParse.guess(s,'路人甲',{路人甲:{type:'client',id:''}}))),{type:'client',id:'',how:'saved',candidates:[]})
 assert.equal(ChatParse.guess(s,'阿七',{阿七:{type:'staff',id:'u9'}}).type,'','记住的同事已经不在就不再用')
 const rows=ChatParse.match(s,[{name:'小鹿',count:3},{name:'甲女士',count:1}])
 assert.equal(rows[0].count,3);assert.equal(rows[0].id,'u2');assert.equal(rows[1].type,'client')
 const p=ChatParse.parse(ChatParse.sample(DAY),{day:DAY})
 assert.equal(ChatParse.groupProject(s,p.messages),'p0','示例群聊主要在说光影庭院')
})

test('确认的对应关系变成称呼提议，已有称呼或与别人重名的不提',()=>{
 const s=S()
 const msgs=[{n:1,speaker:'鹿鹿（软装）',time:'2026-12-18 09:00',text:'好的',kind:'text'},{n:2,speaker:'橙鹿',time:'',text:'嗯',kind:'text'},{n:3,speaker:'阿雀',time:'',text:'嗯',kind:'text'},{n:4,speaker:'松鼠',time:'',text:'嗯',kind:'text'}]
 const items=ChatParse.aliasItems(s,{'鹿鹿（软装）':{type:'staff',id:'u2'},'橙鹿':{type:'staff',id:'u2'},'阿雀':{type:'staff',id:'u3'},'松鼠':{type:'staff',id:'u2'},'白鸥':{type:'self'}},msgs,{batch:'cb_a',name:'群'})
 assert.equal(items.length,1)
 assert.deepEqual(items[0].payload,{id:'u2',aliases:['鹿鹿']})
 assert.equal(items[0].source.ref,'chat:cb_a#1')
 const next=change(s,{type:'inbox-add',items},DAY,'x1','聊天导入')
 assert.equal(next.inbox[0].kind,'person')
 const done=change(next,{type:'inbox-accept',id:next.inbox[0].id},DAY,'x2')
 assert(done.people.find(p=>p.id==='u2').aliases.includes('鹿鹿'),'确认后成了橙鹿的称呼')
 assert.equal(ChatParse.guess(done,'鹿鹿').id,'u2','下次直接认出')
})

// [speaker, text, time?] rows; the map says who is who; expect [kind, payload subset] or null for "nothing".
const MAP={我:{type:'self'},橙鹿:{type:'staff',id:'u2'},灰鲸:{type:'staff',id:'u1'},蓝雀:{type:'staff',id:'u3'},紫兔:{type:'staff',id:'u4'},青松鼠:{type:'staff',id:'u0'},甲女士:{type:'client'},甲方小铜:{type:'client'},机器人:{type:'ignore'}}
const T='2026-12-18 09:00'
const extractCases=[
 ['老板交代：@某人 周X前',[['我','@橙鹿 周四前把餐厅软装方案发我']],'task',{owner:'橙鹿',due:'2026-12-24'}],
 ['老板交代：点名加明天',[['我','灰鲸明天把立面图给我']],'task',{owner:'灰鲸',due:'2026-12-19'}],
 ['老板交代：麻烦 + 下周一',[['我','麻烦蓝雀下周一去现场复尺']],'task',{owner:'蓝雀',due:'2026-12-21'}],
 ['老板交代：没点名，下一条有人回收到',[['我','记得把报价单发给客户'],['紫兔','收到']],'task',{owner:'紫兔'}],
 ['老板交代（群里）：下一条同事答应的是别的事，不算他的',[['蓝雀','收到'],['我','记得下周二约客户看材料样板'],['灰鲸','我明天把立面图发你']],'task',{},x=>!x.payload.owner],
 ['老板交代（群里）：上一条同事是在答应前一件事，不算他的',[['蓝雀','收到'],['橙鹿','好的，我周四上午发你'],['我','记得下周二约甲女士看材料样板']],'task',{},x=>!x.payload.owner],
 ['老板交代：下一条同事答应的就是这件事',[['我','记得把报价单发给客户'],['紫兔','报价单我下午发客户']],'task',{owner:'紫兔'}],
 ['老板交代：只 @ 了人加明天，也是交代',[['我','@蓝雀 明天去现场复尺']],'task',{owner:'蓝雀',due:'2026-12-19'}],
 ['老板交代：多人点名取第一个',[['我','@灰鲸 @橙鹿 一起把方案再过一遍，尽快']],'task',{owner:'灰鲸'}],
 ['老板交代：单聊里只有一位同事',[['我','明天上午帮我去现场看下水电'],['蓝雀','好']],'task',{owner:'蓝雀',due:'2026-12-19'}],
 ['老板交代：尽快没有日期',[['灰鲸','图纸我在改'],['我','尽快把施工图改好']],'task',{owner:'灰鲸'},x=>!x.payload.due],
 ['老板交代：下班前算当天',[['我','@紫兔 下班前把封面发我']],'task',{owner:'紫兔',due:'2026-12-18'}],
 ['老板答应别人：我明天…',[['我','我明天把合同发你'],['甲女士','好的谢谢']],'task',{owner:'我',due:'2026-12-19'}],
 ['老板答应别人：好的我周三发你',[['我','好的我周三发你']],'task',{owner:'我',due:'2026-12-23'}],
 ['客户说想加：也是要求',[['甲女士','主卧衣柜想加一组抽屉']],'requirement',{}],
 ['同事转述某女士的话：也是客户要求',[['青松鼠','甲女士说餐厅灯光希望暖一点']],'requirement',{}],
 ['同事回应老板刚交代的事：不另出一条等对方，交代那条更有把握',[['我','@橙鹿 周四前把软装方案发我'],['橙鹿','好的，我周四上午发你']],'task',{owner:'橙鹿'},(x,all)=>!all||all.every(y=>y.kind!=='waiting')],
 ['别人答应老板：同事',[['橙鹿','好的，我周四上午发你']],'waiting',{who:'橙鹿',due:'2026-12-24'}],
 ['别人答应老板：客户',[['甲女士','我明天把户型图发给你']],'waiting',{who:'甲女士',due:'2026-12-19'}],
 ['别人答应老板：马上发',[['蓝雀','收到，马上发']],'waiting',{who:'蓝雀'}],
 ['同事说做好了、稍后发：平面图第二版',[['灰鲸','平面图第二版已经改好了，下午发群里']],'waiting',{who:'灰鲸'}],
 ['同事说做好了、稍后传：效果图',[['橙鹿','餐厅效果图做好了，晚点传网盘']],'waiting',{who:'橙鹿'}],
 ['同事说做完了、明天交：清单',[['蓝雀','灯具清单整理完了，明天交给你']],'waiting',{who:'蓝雀'}],
 ['看过群里的图不是答应',[['灰鲸','发群里的那张图我看了']],null],
 ['供应商答应送货：下周一送到',[['甲方小铜','岩板样品下周一送到工作室']],'waiting',{who:'甲方小铜',due:'2026-12-21'}],
 ['客户答应寄样：明天寄过来',[['甲女士','布料小样明天寄过来']],'waiting',{who:'甲女士',due:'2026-12-19'}],
 ['问到货不是答应',[['甲女士','沙发下周一送到吗？']],null],
 ['说送到了不是答应',[['甲方小铜','昨天的岩板已经送到工作室了']],null],
 ['别人答应老板：认不出是谁，把握低一些',[['路人','我明天发你报价']],'waiting',{who:'路人'},x=>x.confidence<0.6],
 ['别人请老板确认',[['紫兔','老板，书墙小宅的提案封面您确认一下']],'task',{owner:'我',project:'书墙小宅'},x=>x.payload.body.startsWith('回复紫兔：')],
 ['老板的决定：就按…定了',[['我','餐厅吊灯就按 2700K 来，定了']],'decision',{}],
 ['老板的决定：不要了换成',[['我','沙发不要了，换成两张单椅']],'decision',{}],
 ['老板的决定：取消',[['我','周五的现场会取消']],'decision',{}],
 ['客户要求：希望',[['甲女士','希望客厅亮一点，不要太多深色']],'requirement',{}],
 ['客户要求：预算',[['甲女士','预算控制在 30 万以内']],'requirement',{}],
 ['客户要求：能不能',[['甲女士','主卧衣柜能不能做到顶']],'requirement',{}],
 ['同事转述客户要求：客户说…',[['青松鼠','客户说餐厅别用深色木饰面，想要浅一点']],'requirement',{}],
 ['同事转述客户但不是要求：不提要求',[['青松鼠','客户说下午到']],null],
 ['客户要求：说到项目就挂上',[['甲女士','光影庭院的餐厅灯光太暗了']],'requirement',{project:'光影庭院'}],
 ['返工：又…上次也',[['灰鲸','立面又漏了插座位置，上次也是这样']],'lesson',{problem:'立面又漏了插座位置，上次也是这样'}],
 ['返工：老板说下次注意',[['我','这个返工了，下次注意先复尺再下单']],'lesson',{}],
 ['老板定规矩：以后都',[['我','以后都在立面图上标插座和开关']],'memory',{tags:['老板定的规矩']}],
 ['老板定规矩：一律',[['我','报价单一律发 PDF']],'memory',{}],
 ['报价与金额：没有项目记成长期记住',[['甲方小铜','岩板报价 680 元一平']],'memory',{tags:['报价与金额']}],
 ['报价与金额：有项目记进项目信息',[['蓝雀','光影庭院定金 5 万已经收到']],'project',{id:'p0'},x=>/金额/.test(x.payload.brief)],
 ['时间节点：有项目有日期',[['我','原木公寓木工下周三进场']],'project',{id:'p1'},x=>x.payload.brief.includes('2026-12-23')],
 ['供应商与材料',[['蓝雀','乙方板业的白橡木饰面色号 WO-12 不错']],'memory',{tags:['供应商与材料']}],
 ['供应商加金额合在一条里',[['甲方小铜','甲方建材岩板报价 680 元一平，色号 YB-203']],'memory',{},x=>x.payload.tags.includes('报价与金额')&&x.payload.tags.includes('供应商与材料')],
 ['新出现的人',[['青松鼠','介绍一下，这位是新来的金燕，负责助理设计']],'person',{name:'金燕'}],
 ['已有同事不当新人',[['青松鼠','欢迎橙鹿回来']],null],
 ['客套不提',[['我','辛苦了']],null],
 ['回一个好的不提',[['橙鹿','好的']],null],
 ['图片不提',[['橙鹿','[图片]']],null],
 ['撤回不提',[['','"紫兔" 撤回了一条消息']],null],
 ['忽略的人不提',[['机器人','明天给你发报价']],null],
 ['很早以前交代、后面说已发：不再提',[['我','@橙鹿 把餐厅效果图发我','2026-11-01 10:00'],['橙鹿','已发你邮箱','2026-11-02 10:00']],null],
 ['很早以前交代、没说办完：照提',[['我','@橙鹿 把餐厅效果图发我','2026-11-01 10:00']],'task',{owner:'橙鹿'}],
 ['最近交代、后面说已发：照提（还没过去很久）',[['我','@橙鹿 把餐厅效果图发我','2026-12-19 10:00'],['橙鹿','已发你邮箱','2026-12-19 11:00']],'task',{owner:'橙鹿'}],
 ['两个月前的事把握降低',[['我','@橙鹿 把餐厅效果图发我','2026-09-01 10:00']],'task',{owner:'橙鹿'},x=>x.confidence<=0.6],
 ['「明天」相对的是那条消息的日期',[['我','@灰鲸 明天把节点图给我','2026-12-10 18:00']],'task',{due:'2026-12-11'}],
 ['项目跟着上文走',[['我','光影庭院的餐厅先停一下'],['我','@橙鹿 把灯具清单发我']],'task',{project:'光影庭院'},x=>x.source.ref==='chat:cb_t#2'],
 ['原话、说话人、时间、来源和去重键',[['橙鹿','好的，我周四上午发你']],'waiting',{},x=>x.quote==='好的，我周四上午发你'&&x.speaker==='橙鹿'&&x.when===T&&x.source.ref==='chat:cb_t#1'&&x.source.kind==='chat'&&x.key==='chat:cb_t:1:waiting']
]
test('规则提取：待办与承诺、决定、客户要求、返工、金额、节点、供应商、新人（'+extractCases.length+' 条）',()=>{
 assert(extractCases.length>=40)
 const s=S()
 for(const [name,rows,kind,payload,check] of extractCases){
  const msgs=rows.map(([speaker,text,time],i)=>({n:i+1,speaker,time:time||T,text,kind:ChatParse.kindOf(text,speaker)}))
  const items=ChatParse.extract(s,msgs,{batch:'cb_t',name:'测试群',day:DAY,map:MAP,project:'auto'})
  if(kind===null){assert.equal(items.length,0,name+' 不该有提议：'+JSON.stringify(items.map(x=>x.kind)));continue}
  const hit=items.filter(x=>x.kind===kind).at(-1)
  assert(hit,name+' 应找出 '+kind+'，实际 '+JSON.stringify(items.map(x=>x.kind)))
  for(const [k,v] of Object.entries(payload))assert.deepEqual(hit.payload[k],v,name+' · '+k)
  assert(hit.quote&&hit.quote.length<=200&&hit.confidence>=0.2&&hit.confidence<=0.95&&hit.key,name+' 带原话、把握和去重键')
  if(check)assert(check(hit,items),name+' 额外检查')
 }
})

// 做好了 + 稍后发 / 传 / 交 / 给 是答应；下面这些不是「等对方」。
test('规则提取：同事说做好了、稍后发才算答应，看过、问话、只说做好了不算',()=>{
 const s=S()
 for(const [who,text] of [['灰鲸','发群里的那张图我看了'],['橙鹿','立面改好了吗？下午发我看看'],['灰鲸','平面图改好了，你看一下'],['蓝雀','下午发群里的那张图改好了']]){
  const items=ChatParse.extract(s,[{n:1,speaker:who,time:T,text,kind:'text'}],{batch:'cb_n',name:'测试群',day:DAY,map:MAP,project:'auto'})
  assert(!items.some(x=>x.kind==='waiting'),text+' 不该算等对方：'+JSON.stringify(items.map(x=>x.kind)))
 }
})

test('规则提取：指定项目、跳过重复消息、近似时间降把握、每条提议都能被待确认接住',()=>{
 const s=S()
 const msgs=[{n:1,speaker:'我',time:T,text:'@橙鹿 周四前把软装方案发我',kind:'text'},{n:2,speaker:'橙鹿',time:T,approx:true,text:'好的，我周四上午发你',kind:'text'}]
 const fixed=ChatParse.extract(s,msgs,{batch:'b',day:DAY,map:MAP,project:'p2'})
 assert(fixed.every(x=>x.payload.project==='书墙小宅'))
 assert.equal(ChatParse.extract(s,msgs,{batch:'b',day:DAY,map:MAP,skip:new Set([1,2])}).length,0)
 const exact=ChatParse.extract(s,[{...msgs[1],approx:false}],{batch:'b',day:DAY,map:MAP})[0],guessed=ChatParse.extract(s,[msgs[1]],{batch:'b',day:DAY,map:MAP})[0]
 assert(guessed.confidence<exact.confidence)
 const p=ChatParse.parse(ChatParse.sample(DAY),{day:DAY})
 const map=Object.fromEntries(ChatParse.match(s,p.speakers).map(r=>[r.name,{type:r.type||'client',id:r.id}]))
 const items=ChatParse.extract(s,p.messages,{batch:'cb_demo',name:'示例群聊',day:DAY,map,project:'auto'})
 const by=ChatParse.summary(items)
 for(const k of ['task','waiting','requirement','decision','lesson','memory','person'])assert(by[k],'示例群聊能找出 '+k)
 const next=change(s,{type:'inbox-add',items},DAY,'i1','聊天导入')
 assert.equal(next.inbox.length,items.length)
 const again=change(next,{type:'inbox-add',items},DAY,'i2','聊天导入')
 assert.equal(again.inbox.length,items.length,'同一批重复放进去不会重复')
 assert.match(again.changes[0].msg,/重复/)
})

test('跨批次去重：同一段或有重叠的导出得到相同的消息哈希',()=>{
 const a=ChatParse.parse('橙鹿 2026/12/18 9:15:02\n好的\n蓝雀 2026/12/18 9:20:11\n收到\n',{day:DAY})
 const b=ChatParse.parse('[2026-12-18 09:15] 橙鹿: 好的\n[2026-12-18 09:20] 蓝雀: 收到\n[2026-12-18 10:00] 紫兔: 新的一条',{day:DAY})
 const ha=ChatParse.hashes(a.messages),hb=ChatParse.hashes(b.messages)
 assert.deepEqual(hb.slice(0,2),ha,'秒数不同、格式不同，同一分钟同一句话算同一条')
 assert.notEqual(hb[2],ha[0])
 const plain=ChatParse.parse('橙鹿：好的\n橙鹿：好的',{day:DAY,format:'colon'})
 const hp=ChatParse.hashes(plain.messages)
 assert.notEqual(hp[0],hp[1],'没有时间的两句相同的话不算重复')
 assert.deepEqual(ChatParse.hashes(plain.messages),hp,'再导入一次得到同样的哈希')
 assert(ha.every(x=>/^[0-9a-f]{16}$/.test(x)))
})

test('往年资料：表格自动认表头，生成项目、同事、客户、供应商、价格、经验提议；联系方式不放进去',()=>{
 const s=S()
 const cases=[
  ['table-projects.tsv','project','项目清单',[['project',{id:'p3',brief:'客户：丙先生；面积：320；风格：当代东方；状态：已交付'}],['project',{name:'样板茶舍',brief:'客户：乙女士；面积：88；风格：东方留白；状态：进行中'}]]],
  ['table-people.csv','people','同事名单',[['person',{id:'u2',aliases:['鹿鹿']}],['person',{name:'金燕',role:'助理设计',aliases:['小金']}]]],
  ['table-prices.tsv','price','报价与材料价格',[['memory',null],['memory',null]]],
  ['table-suppliers.csv','supplier','供应商',[['memory',null],['memory',null]]],
  ['table-lessons.tsv','lesson','经验做法',[['lesson',{problem:'餐厅立面漏标插座',fix:'交图前对照插座清单核一遍',project:'光影庭院'}],['lesson',{problem:'吊顶灯槽尺寸不够',fix:'灯槽净宽不小于 150mm',project:'原木公寓'}]]]
 ]
 for(const [file,kind,label,want] of cases){
  const t=ChatParse.table(fixture(file))
  assert.equal(t.kind,kind,file);assert.equal(t.label,label)
  const items=ChatParse.tableItems(s,t,{batch:'cb_tb',name:label})
  assert.equal(items.length,want.length,file)
  want.forEach(([k,payload],i)=>{assert.equal(items[i].kind,k,file);if(payload)assert.deepEqual(items[i].payload,payload,file);assert.equal(items[i].source.ref,'chat:cb_tb#'+(i+1))})
  assert(!JSON.stringify(items).match(/1[3-9]\d{9}/),file+' 不含电话')
  const next=change(s,{type:'inbox-add',items},DAY,'t1','聊天导入')
  for(const x of next.inbox)assert.notEqual(x.status,undefined)
 }
 const known=ChatParse.tableItems(s,ChatParse.table('项目名称\t阶段\n光影庭院\t设计深化\n'),{batch:'k'})
 assert.deepEqual(known[0].payload,{id:'p0',brief:'阶段：设计深化'},'已有项目记成项目信息')
 assert.equal(ChatParse.table(fixture('table-projects.tsv'),'supplier').kind,'supplier','可以改认成别的表')
 const other=ChatParse.table('甲\t乙\n1\t2\n')
 assert.equal(other.kind,'other');assert.equal(ChatParse.tableItems(s,other,{batch:'o'})[0].kind,'memory')
 assert.equal(ChatParse.table('只是一行字'),null)
 assert.deepEqual(ChatParse.csvRows('a,"b,""c"""\n1,"多\n行"'),[['a','b,"c"'],['1','多\n行']])
})

test('往年资料：自由文本按段落整理成长期记住和经验',()=>{
 const s=S()
 const msgs=ChatParse.proseMessages('施工交底\n\n'+fixture('plain.txt'))
 const items=ChatParse.proseItems(s,msgs,{batch:'cb_p',name:'往年总结'})
 assert.deepEqual(items.map(x=>x.kind),['lesson','memory','memory'])
 assert.equal(items[0].source.ref,'chat:cb_p#2')
 assert(items[1].payload.tags.includes('施工交底')&&items[1].payload.tags.includes('公司规矩'))
 assert(items[1].confidence>items[2].confidence||items[2].payload.tags.includes('公司规矩'))
 assert.deepEqual(ChatParse.paragraphs('1. 第一条规矩写清楚\n2. 第二条规矩写清楚'),['1. 第一条规矩写清楚','2. 第二条规矩写清楚'])
 assert.equal(ChatParse.sniff(fixture('plain.txt'),DAY),'prose')
 assert.equal(ChatParse.sniff(fixture('table-prices.tsv'),DAY),'table')
 assert.equal(ChatParse.sniff(fixture('mail.txt'),DAY),'chat')
})

test('模型结果合并：同一件事以模型为准、保留规则的原话和位置；规则独有的也留下',()=>{
 const msgs=[{n:4,speaker:'橙鹿',time:T,text:'好的，我周四上午发你',kind:'text'},{n:5,speaker:'我',time:T,text:'以后报价单一律发 PDF',kind:'text'},{n:6,speaker:'甲女士',time:T,text:'客厅想要暖一点的灯',kind:'text'}]
 const rules=ChatParse.extract(S(),msgs,{batch:'cb_m',name:'群',day:DAY,map:MAP})
 assert.deepEqual(rules.map(x=>x.kind),['waiting','memory','requirement'])
 const ai=[{kind:'waiting',payload:{who:'橙鹿',body:'周四上午发软装方案',due:'2026-12-24'},quote:'我周四上午发你',speaker:'橙鹿',confidence:0.9,source:{kind:'ai',name:'平台 AI · 测试',ref:''}},
  {kind:'decision',payload:{body:'主卧不做吊顶'},quote:'客厅想要暖一点的灯',confidence:0.7},
  {kind:'task',payload:{body:'找石材样板'},quote:'这句话不在里面',confidence:0.6},{kind:'bad',payload:{}}]
 const out=ChatParse.merge(rules,ai,msgs,{batch:'cb_m',name:'群'})
 const w=out.find(x=>x.kind==='waiting')
 assert.equal(w.payload.body,'周四上午发软装方案','以模型为准')
 assert.equal(w.quote,'好的，我周四上午发你','保留规则原话')
 assert.equal(w.key,rules[0].key);assert.equal(w.source.ref,'chat:cb_m#4');assert.equal(w.source.kind,'chat');assert.match(w.source.name,/AI 整理/)
 assert.equal(w.confidence,0.9)
 const dec=out.find(x=>x.kind==='decision');assert.equal(dec.source.ref,'chat:cb_m#6','按原话找回消息位置')
 const t=out.find(x=>x.kind==='task');assert.equal(t.source.ref,'chat:cb_m#4','找不到原话时挂在这一批开头');assert.match(t.key,/^chat:cb_m:ai:/)
 assert(out.some(x=>x.kind==='memory'&&x.key===rules[1].key),'规则独有的留下')
 assert(out.some(x=>x.kind==='requirement'),'种类不同不算同一件事')
 assert.equal(out.length,5)
})

test('模型结果合并：模型留空的字段沿用规则找到的（比如项目）',()=>{
 const msgs=[{n:6,speaker:'甲女士',time:T,text:'客厅想要暖一点的灯',kind:'text'}]
 const rules=[{kind:'requirement',payload:{body:'客厅想要暖一点的灯',project:'光影庭院'},quote:'客厅想要暖一点的灯',speaker:'甲女士',when:'',key:'k1',confidence:0.6,source:{kind:'chat',name:'群',ref:'chat:b#6'}}]
 for(const [project,want] of [['','光影庭院'],[undefined,'光影庭院'],['书墙小宅','书墙小宅']]){
  const [x]=ChatParse.merge(rules,[{kind:'requirement',payload:{body:'客厅要暖光',project},quote:'客厅想要暖一点的灯',confidence:0.9}],msgs,{batch:'b',name:'群'})
  assert.equal(x.payload.project,want);assert.equal(x.payload.body,'客厅要暖光')
 }
})

test('分批与发送内容：按字数分批，非文字消息只发占位',()=>{
 const msgs=Array.from({length:30},(_,i)=>({n:i+1,speaker:'橙鹿',time:'2026-12-18 09:'+String(i).padStart(2,'0'),text:'第'+i+'条'+'很'.repeat(90),kind:'text'}))
 msgs[3].kind='image';msgs[3].text='[图片]'
 const parts=ChatParse.parts(msgs,1000)
 assert(parts.length>=3)
 assert.equal(parts[0].from,1);assert.equal(parts.at(-1).to,30)
 assert(parts.every((p,i)=>i===0||p.from===parts[i-1].to+1),'首尾相接')
 assert(parts.every(p=>p.chars<=1000))
 const text=ChatParse.transcript(msgs.slice(2,4))
 assert.equal(text.split('\n')[1],'[2026-12-18 09:03] 橙鹿：[图片]')
 assert.equal(ChatParse.parseRef('chat:cb_x#12').n,12);assert.equal(ChatParse.parseRef('chat:../x#1'),null);assert.equal(ChatParse.refOf('cb_x',3),'chat:cb_x#3')
})

test('文件：自动识别 UTF-8、UTF-16、GB18030；Excel、Word、PDF 和聊天软件的数据文件不读',()=>{
 const gbk=new Uint8Array([0xb3,0xc8,0xc2,0xb9,0xa3,0xba,0xba,0xc3,0xb5,0xc4])
 assert.equal(ChatParse.decode(gbk),'橙鹿：好的')
 assert.equal(ChatParse.decode(new TextEncoder().encode('\uFEFF橙鹿：好的')),'橙鹿：好的')
 const u16=new Uint8Array([0xff,0xfe,...[...'好的'].flatMap(c=>[c.charCodeAt(0)&255,c.charCodeAt(0)>>8])])
 assert.equal(ChatParse.decode(u16),'好的')
 const cases=[['a.xlsx',[0x50,0x4b,3,4],'表格文件'],['a.docx',[0x50,0x4b,3,4],'文档文件'],['a.pdf',[0x25,0x50,0x44,0x46],'PDF 文件'],['MSG0.db',[0x53,0x51,0x4c,0x69],'聊天软件的数据文件'],['x.bin',[0x50,0x4b,3,4],'压缩或办公文件'],['a.txt',[0xe6,0xb2,0x88],'']]
 for(const [n,b,want] of cases)assert.equal(ChatParse.unreadable(n,new Uint8Array(b)),want,n)
 assert.equal(ChatParse.htmlText('<p>橙鹿&nbsp;&amp;&#x84dd;雀</p><br>好'),'\n橙鹿 &蓝雀\n\n好'.replace(/^\n/,'\n'))
})

test('模型给的原话在记录里找不到：不按位置并到无关的规则条目上，把握降低',()=>{
 const msgs=[{n:1,speaker:'蓝雀',time:T,text:'现场照片我晚点发你',kind:'text'},{n:2,speaker:'我',time:T,text:'记得把材料样板带去工地',kind:'text'}]
 const rules=ChatParse.extract(S(),msgs,{batch:'b',day:DAY,map:MAP})
 const ai=[{kind:'task',payload:{body:'周五前把客厅立面图发给客户',owner:'灰鲸'},quote:'周五前把客厅立面图发我',speaker:'我',confidence:0.8}]
 const out=ChatParse.merge(rules,ai,msgs,{batch:'b',name:'群'})
 const mine=out.find(x=>x.payload.body==='周五前把客厅立面图发给客户')
 assert.equal(mine.quote,'周五前把客厅立面图发我','保留模型自己的原话')
 assert(mine.confidence<=0.45,'原话对不上，把握降低')
 assert(out.some(x=>x.quote==='现场照片我晚点发你'),'规则那条还在')
})
