import test from 'node:test'
import assert from 'node:assert/strict'
import {Owner as O} from '../src/owner.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {change,demoData} from '../src/domain.mjs'
// Base day 2026-12-20 is a Sunday. Weeks start on Monday.
const d='2026-12-20'
// [text, due, issue pattern ('' = no issue), note pattern ('' = no note)]
const table=[
 ['今天交','2026-12-20','',''],
 ['明天交','2026-12-21','',''],
 ['后天交','2026-12-22','',''],
 ['大后天交','2026-12-23','',''],
 ['周三交','2026-12-23','',''],
 ['星期五前给我','2026-12-25','',''],
 ['礼拜三交','2026-12-23','',''],
 ['周日交','2026-12-20','',''],
 ['下周三交','2026-12-23','',''],
 ['下下周三交','2026-12-30','',''],
 ['本周五交','','已经过去',''],
 ['上周三客户提的意见','','','已经过去'],
 ['每周一更新进度','','','固定安排'],
 ['25号交','2026-12-25','',''],
 ['5号交','2027-01-05','',''],
 ['12月24日复尺','2026-12-24','',''],
 ['1月5日交','2027-01-05','',''],
 ['十二月二十五日交','2026-12-25','',''],
 ['下个月5号交','2027-01-05','',''],
 ['12/25交','2026-12-25','',''],
 ['12.28交','2026-12-28','',''],
 ['月底前交','2026-12-31','',''],
 ['下月底交','2027-01-31','',''],
 ['月初交','2027-01-05','','先按'],
 ['周末前交','2026-12-26','',''],
 ['下周交','2026-12-25','','没说周几'],
 ['三天后交','2026-12-23','',''],
 ['两周内交','2027-01-03','','按'],
 ['今天下班前发我','2026-12-20','',''],
 ['下班前发我','2026-12-20','',''],
 ['明天下午三点开会','2026-12-21','',''],
 ['说明天花板做法','','',''],
 ['明天或后天来','','几个日期',''],
 ['2月30日交','','不是有效日期',''],
 ['尽快发我','','','没有具体日期'],
 ['5号楼的图纸','','',''],
 ['年底前结清','2026-12-31','',''],
 ['明年3月1日开工','2027-03-01','',''],
 ['12月10日的会议纪要','','','已经过去'],
 ['今天下午看现场','2026-12-20','',''],
 ['2027年1月8日交','2027-01-08','',''],
 ['13月5日交','','不是有效日期',''],
 ['截止日另行通知','','没认出日期','']
]
test('日期识别表：以 2026-12-20 周日为基准',()=>{
 assert(table.length>=30)
 for(const [text,due,issue,note] of table){
  const r=O.when(text,d)
  assert.equal(r.due,due,text+' 的截止日')
  if(issue)assert.match(r.issue,new RegExp(issue),text+' 的提示');else assert.equal(r.issue,'',text+' 不应有提示')
  if(note)assert.match(r.note,new RegExp(note),text+' 的说明');else assert.equal(r.note,'',text+' 不应有说明')
 }
})
test('回显带星期，跨年带年份，近三天带相对说法',()=>{
 assert.equal(O.when('下下周三',d).echo,'12月30日 周三')
 assert.equal(O.when('1月5日',d).echo,'2027年1月5日 周二')
 assert.equal(O.when('明天',d).echo,'12月21日 周一（明天）')
 assert.equal(O.when('随便记一句',d).echo,'')
})
const s=demoData(d)
s.people.find(p=>p.id==='u3').aliases=['雀哥']
// [sentence, owner, project, due, issue pattern, title]
const sentences=[
 ['橙鹿下下周三交书墙小宅软装清单','u2','p2','2026-12-30','','软装清单'],
 ['上周三客户提的意见让橙鹿整理到书墙小宅','u2','p2','','',null],
 ['请橙鹿向客户说明天花板方案','u2','','','',null],
 // F10: names, projects and dates in the middle of the sentence are part of what is meant and stay in the title.
 ['灰鲸每周一更新光影庭院进度','u1','p0','','','更新光影庭院进度'],
 ['灰鲸接手光影庭院的现状照片整理（原来橙鹿在做）','','p0','','几位同事','接手光影庭院的现状照片整理（原来橙鹿在做）'],
 ['周四下午三点在所里接待戊先生','','','2026-12-24','','周四下午三点在所里接待戊先生'],
 ['灰鲸列离职交接清单（书墙小宅图纸交接给橙鹿）','','p2','','几位同事','列离职交接清单（书墙小宅图纸交接给橙鹿）'],
 ['松鼠月底前把报价单发客户','u0','','2026-12-31','','报价单发客户'],
 ['小蓝下周三去原木公寓看地板','u3','p1','2026-12-23','','去原木公寓看地板'],
 ['让雀哥和橙鹿一起后天去书墙小宅量尺','','p2','2026-12-22','几位同事',null],
 ['蓝雀周五前把公司营业执照年检办了','u3','','2026-12-25','','公司营业执照年检'],
 ['灰鲸明天把光影庭院的餐厅图给我','u1','p0','2026-12-21','','餐厅图'],
 ['橙鹿明天交软装清单，不要漏了窗帘','u2','','2026-12-21','','软装清单'],
 ['橙鹿明天把已经确认的图纸发我','u2','','2026-12-21','',null],
 ['橙鹿明天把图纸发我，我来审','u2','','2026-12-21','','图纸'],
 ['小白明天交图','','','2026-12-21','没认出「小白」',null],
 ['紫兔明天不用来','','','','变更或说明',null]
]
test('一句话识别：称呼、别名、最长匹配、标题不带人名和相对日期',()=>{
 for(const [text,owner,project,due,issue,title] of sentences){
  const r=O.infer(s,text,d)
  assert.equal(r.owner,owner,text+' 的负责人');assert.equal(r.project,project,text+' 的项目');assert.equal(r.due,due,text+' 的日期')
  if(issue)assert.match(r.issue,new RegExp(issue),text);else assert.equal(r.issue,'',text+' 不应有提示')
  if(title!==null)assert.equal(r.title,title,text+' 的标题')
  assert.equal(r.said,text)
 }
 assert.deepEqual(O.infer(s,'紫兔明天不用来',d).suggest,{owner:'u4',due:'2026-12-21'})
 assert.match(O.infer(s,'橙鹿下下周三交书墙小宅软装清单',d).summary,/橙鹿 · 书墙小宅 · 12月30日 周三/)
})
test('同姓称呼有歧义时提示选人，项目名里的人名不算被提到',()=>{
 const t=structuredClone(s)
 t.people.push({id:'u9',name:'蓝狐',nick:'',role:'助理',groups:[],accountRef:'',added:d})
 const r=O.infer(t,'小蓝明天交图',d)
 assert.equal(r.owner,'');assert.match(r.issue,/小蓝.*蓝雀.*蓝狐|小蓝.*蓝狐.*蓝雀/)
 t.projects.unshift({...t.projects[0],id:'pz',name:'橙鹿自宅',closed:''})
 const z=O.infer(t,'灰鲸明天去橙鹿自宅量尺',d)
 assert.equal(z.owner,'u1');assert.equal(z.project,'pz')
 t.projects.unshift({...t.projects[2],id:'p2b',name:'书墙小宅二期',closed:''})
 assert.equal(O.infer(t,'橙鹿明天交书墙小宅二期效果图',d).project,'p2b')
})
test('建任务用稳定标题，原话另存；消息里的日期与截止日不打架',()=>{
 const body='橙鹿下下周三交书墙小宅软装清单',r=O.infer(s,body,d)
 const n=change(s,{type:'o-entry',body,owner:r.owner,project:r.project,due:r.due},d,'w1')
 const t=n.tasks[0]
 assert.equal(t.title,'软装清单');assert.equal(t.said,body);assert.equal(t.description,body)
 const m=D.message(n,t,d)
 assert.match(m,/下下周三交书墙小宅软装清单（下下周三是12月30日）/);assert.doesNotMatch(m,/最晚/,'原话说了是哪天，后面只注明是几号，不再另写一个截止日')
 const clash=change(s,{type:'o-entry',body:'橙鹿下下周三交书墙小宅软装清单',owner:'u2',project:'p2',due:'2026-12-23'},d,'w2')
 const text=D.message(clash,clash.tasks[0],d)
 assert.match(text,/下下周三/);assert.match(text,/最晚12月23日把结果发我，交的日子以这个为准/,'老板定的日子一定说到，两个日子不一样时说清楚照哪个')
})
test('句首「让 / 叫 / 找 + 本人名字」不重复进消息',()=>{
 for(const [body,bad] of [['让橙鹿后天把书墙小宅的木地板样板拿来给我看',/让橙鹿/],['叫橙鹿明天交书墙小宅软装清单',/叫橙鹿/],['找橙鹿明天核对书墙小宅的灯具',/找橙鹿/],['橙鹿明天交书墙小宅软装清单',/橙鹿，.*橙鹿/]]){
  const r=O.infer(s,body,d),n=change(s,{type:'o-entry',body,owner:r.owner,project:r.project,due:r.due},d,'w1')
  const m=D.message(n,n.tasks[0],d)
  assert.match(m,/^橙鹿，/,body);assert.doesNotMatch(m,bad,body)
 }
})
test('同事自己答应的事：消息提醒他答应过什么，不把原话再「麻烦你」一遍',()=>{
 const body='你答应的：好的，我周五前把书墙小宅的软装清单发你'
 for(const [due,want] of [['2026-12-18',/原定12月18日，现在进展怎么样/],['2026-12-20',/今天能发我吗/],['2026-12-25',/最晚12月25日发我/]]){
  const n=change(s,{type:'o-entry',body,owner:'u2',project:'p2',due,title:'书墙小宅的软装清单'},d,'w1')
  const m=D.message(n,n.tasks[0],d)
  assert.match(m,/^橙鹿，你答应的「书墙小宅的软装清单」/);assert.match(m,want);assert.doesNotMatch(m,/麻烦你|你答应的：/)
 }
})

test('不是日子的数字和说法不当成日子；说的是合同、会员的期限，不是要交的日子',()=>{
 const w=v=>O.when(v,'2026-12-28')
 for(const v of ['一周三次给张阿姨换药','每周一次盘点冷库','近7天内的退货单整理一下','入职3天内的新人把合同签了','买两盒5号电池','把8.8折的海报贴出去','11月5日那单的发票补开一下','六个月内到期的合同列出来','近三个月内的退货','一个半月内把房子装完']){assert.equal(w(v).due+w(v).latest,'',v);assert.equal(w(v).issue,'',v)}
 assert.deepEqual(['把下周日程发我','下周日去展会','周三次卧量尺寸','15号店庆的海报','1月5日的会议材料','3个工作日内交','每周五下班前把库存表发我'].map(v=>w(v).due),['2027-01-08','2027-01-10','2026-12-30','2027-01-15','2027-01-05','2026-12-31',''])
 assert.deepEqual(['把仓库理一下','每周一次给会员打电话','灯具表做一下','门窗表核对一下'].map(v=>O.infer(demoData('2026-12-28'),'橙鹿 '+v,'2026-12-28',{owner:'u2'}).title),['仓库理一下','每周一次给会员打电话','灯具表做一下','门窗表核对'])
})
