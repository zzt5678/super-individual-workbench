// Lessons: one-step capture, matching, hints, usage loop, candidates and the portable pack. Synthetic data only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Practice as P} from '../src/practice.mjs'
import {SkillHints} from '../src/skill-hints.mjs'
import {DailySkills} from '../src/daily-skills.mjs'
import {change,emptyState,inboxPreview,undoList} from '../src/domain.mjs'
import {archive} from '../src/resources.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {fresh,day,step,job} from './practice-fixtures.mjs'
const shift=(x,n)=>new Date(Date.parse(x+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
const notes=[
 ['L1',{text:'客户嫌贵时先问他对比的是哪家、哪种做法，再逐项讲清差在哪',tags:['嫌贵','砍价','比价']}],
 ['L2',{text:'报价单一律发 PDF，增项单独列，写明有效期 15 天',tags:['报价单','增项']}],
 ['L3',{text:'某某板材厂的颗粒板色差大，下单前要实物签样',tags:['板材','色差','签样']}],
 ['L4',{text:'水电交底前把插座点位图打印给工长签字',tags:['水电交底','插座点位']}],
 ['L5',{text:'合同里写清楚尾款在竣工验收后 7 天内付',tags:['尾款','付款节点']}],
 ['L6',{text:'瓷砖进场先开箱核对批次号和色号，不同批次不要混铺',tags:['瓷砖','批次']}],
 ['L7',{text:'软装清单交付前先问客户预算上限，再分必须买和可以晚点买',tags:['软装清单','预算上限']}],
 ['L8',{text:'效果图出图前锁定机位和光源，只改一个变量',tags:['效果图','改色']}],
 ['L9',{text:'隐蔽工程验收要拍照留档，每面墙都拍',tags:['隐蔽工程','拍照']}],
 ['L10',{text:'客户问能不能便宜点，先说清楚我们包含的服务，不直接降价',tags:['便宜点','降价']}]
]
const library=()=>{let s=fresh();for(const [id,c] of notes)s=step(s,{type:'sk-note',...c},id);return s}
const top=(s,text,project='p0')=>P.findLessons(s,{text,project},day)[0]?.e
const titleOf=(s,ref)=>P.entries(s).find(e=>e.ref===ref)?.title

test('二十多条中文问法按字二元组、标签与别名命中，闲事不误配',()=>{
 const s=library()
 const table=[
  ['椅子拉开会不会顶到餐边柜的门','skill:dining'],
  ['餐桌的落位要复核一下','skill:dining'],
  ['这次不只看配色，还要核餐区净距','skill:dining'],
  ['坐下来还能不能看到院子里的树','skill:garden'],
  ['旧模型导入后尺寸不对','skill:scale'],
  ['客户说太贵了怎么办','lesson:L1'],
  ['客户想砍价','lesson:L1'],
  ['客户觉得报价高','lesson:L1'],
  ['报价单怎么发','lesson:L2'],
  ['板材有色差','lesson:L3'],
  ['明天水电交底','lesson:L4'],
  ['合同尾款怎么写','lesson:L5'],
  ['瓷砖到了先看什么','lesson:L6'],
  ['软装清单给客户','lesson:L7'],
  ['效果图又要改色','lesson:L8'],
  ['隐蔽工程验收','lesson:L9'],
  ['客户问能不能便宜点','lesson:L10'],
  ['帮我订一下周五的会议室',''],
  ['整理一下发票',''],
  ['给橙鹿派活画立面图',''],
  ['卧室窗帘颜色',''],
  ['门口的地垫换一下',''],
  ['餐厅只看配色和灯光','']
 ]
 assert(table.length>=20)
 for(const [q,want] of table){
  const got=top(s,q)
  assert.equal(got?.ref||'',want,q+' → '+(got?got.title:'无')+'，应为 '+(want?titleOf(s,want):'无'))
 }
})
test('问法尾巴（要注意什么、怎么办）不稀释匹配：没打标签的一句话经验也能被问到',()=>{
 let s=fresh();s=step(s,{type:'sk-note',text:'报价单一律发 PDF，不发可改的表格'},'Q1')
 for(const [q,hit] of [['发报价单要注意什么',true],['给客户发报价单要注意什么',true],['报价单怎么发',true],['报价单需要注意哪些什么？',true],['要注意什么',false],['帮我订一下周五的会议室',false]]){
  assert.equal(P.findLessons(s,{text:q},day).some(x=>x.e.ref==='lesson:Q1'),hit,q)
 }
})
test('排除词：命中即不自动带上，但「不只」这类否定不算；人工点选从不被关键词拦下',()=>{
 const s=fresh()
 assert.equal(P.match(P.read(s,'dining').versions[0],'设计方案','餐区只看配色').ok,false)
 assert.equal(P.match(P.read(s,'dining').versions[0],'设计方案','不只看配色，也核餐区净距').ok,true)
 const r=P.route(s,'p0','设计方案','餐区只看配色','dining_1','',day)
 assert.equal(r.mode,'pilot');assert.match(r.reason,/手动选用/)
 const job2=step(s,{type:'job',project:'p0',purpose:'设计方案',goal:'客户要的东西我自己写的话',skill:'dining_1'},'own')
 assert.equal(job2.jobs[0].packet.skill.version,'dining_1');assert.equal(job2.jobs[0].packet.goal,'客户要的东西我自己写的话')
 assert.equal(P.route(s,'p0','效果图','餐桌落位复核','auto','',day).v.id,'dining_1')
})
test('一步记经验：一句话就存，马上能被找到；结构以后补；重复的提示；旧数据自动兼容',()=>{
 let s=fresh()
 s=step(s,{type:'sk-note',text:'报价单一律发 PDF'},'n1')
 const x=s.practice.lessons[0]
 assert.deepEqual([x.kind,x.title,x.status,x.do,x.dont,x.checklist],['报价','报价单一律发 PDF','试用',[],[],[]])
 assert.match(s.changes[0].msg,/自动提醒/)
 assert.equal(top(s,'报价单用什么格式发')?.id,'n1')
 assert.throws(()=>step(s,{type:'sk-note',text:'报价单一律发PDF。'}),/已经记过/)
 assert.throws(()=>step(s,{type:'sk-note',text:'  '}))
 s=step(s,{type:'sk-note-edit',id:'n1',when:'给客户发报价时',do:'导出 PDF\n- 文件名带日期',checklist:['金额大写','有效期'],tags:'报价，PDF'})
 assert.deepEqual(s.practice.lessons[0].do,['导出 PDF','文件名带日期']);assert.deepEqual(s.practice.lessons[0].tags,['报价','PDF'])
 assert.throws(()=>step(s,{type:'sk-note-edit',id:'n1',kind:'随便'}),/选项无效/)
 assert.throws(()=>step(s,{type:'sk-note-edit',id:'n1',slug:'不合法'}),/英文短名/)
 const old=fresh();delete old.practice.lessons
 assert.equal(P.entries(old).length,3)
 assert.equal(step(old,{type:'sk-note',text:'旧库也能记'},'n2').practice.lessons.length,1)
 const blank=step(emptyState(),{type:'sk-note',text:'空库也能记，不挂项目'},'n3')
 assert.equal(blank.practice.lessons[0].project,'')
})
test('类型放开：按一句话猜类型，表驱动',()=>{
 const table=[['客户问能不能便宜点怎么回','话术'],['报价里增项要单列','报价'],['合同里写清违约条款','合同条款'],['某厂家的板材色差大','供应商与材料'],['水电交底前要核对点位','节点检查'],['过道至少留 900mm','数值核对'],['每周一早上开个短会','通用做法']]
 for(const [t,k] of table)assert.equal(P.guessKind(t),k,t)
 assert.deepEqual(P.lessonKinds,['数值核对','话术','报价','供应商与材料','节点检查','合同条款','通用做法'])
 const e=P.entries(fresh()).find(x=>x.ref==='skill:dining')
 for(const k of ['kind','title','when','do','dont','checklist','example','tags'])assert(k in e,k)
 assert.equal(e.kind,'数值核对');assert.equal(e.status,'已核实')
})
test('默认版本里经验会被自动带上：任务书附上相符的经验并计一次「被带上」，选「不用」时不带',()=>{
 let s=step(fresh(),{type:'sk-note',text:'餐厅复尺时先量柜门开启扇的实际宽度',tags:['餐桌落位','柜门']},'n1')
 s=step(s,{...job,skill:'auto',goal:'复核餐桌落位，比较开柜冲突'},'j1')
 const packet=s.jobs[0].packet
 assert.equal(packet.skill.mode,'auto');assert.equal(packet.skill.strict,false)
 assert.equal(packet.lessons[0].id,'n1');assert.match(packet.rendered,/公司的经验.*\n.*餐厅复尺时先量柜门/)
 assert.equal(s.practice.lessons[0].use.hint,1);assert.equal(P.read(s,'dining').use.hint,1)
 const none=step(s,{...job,skill:'none',goal:'复核餐桌落位，比较开柜冲突'},'j2')
 assert(!none.jobs[0].packet.lessons&&!none.jobs[0].packet.skill)
})
test('使用闭环：有用、没用、反而坏事都记数，权重影响排序；用法记录不进变更日志',()=>{
 let s=step(step(fresh(),{type:'sk-note',text:'报价发 PDF 前先核对增项',tags:['报价']},'a'),{type:'sk-note',text:'报价单写明有效期',tags:['报价']},'b')
 const order=()=>P.findLessons(s,{text:'报价'},day).map(x=>x.e.id)
 const before=order()
 const loser=before[0],winner=before[1]
 for(let i=0;i<3;i++)s=step(s,{type:'sk-use',ref:'lesson:'+winner,how:'up'})
 s=step(s,{type:'sk-use',ref:'lesson:'+loser,how:'down',note:'这次用不上'})
 assert.deepEqual(order(),[winner,loser])
 const events=s.practice.events.length
 s=step(s,{type:'sk-use',refs:['skill:dining','return:t1'],how:'harm',note:'净距算错'})
 assert.equal(s.practice.events.length,events)
 assert.equal(P.read(s,'dining').use.down,1);assert.equal(P.read(s,'dining').flag.note,'净距算错')
 assert.throws(()=>step(s,{type:'sk-use',ref:'lesson:none',how:'up'}),/找不到/)
 assert.throws(()=>step(s,{type:'sk-use',ref:'lesson:a',how:'like'}),/选项无效/)
 assert.equal(s.practice.lessons.find(x=>x.id===loser).use.notes[0].text,'这次用不上')
})
test('状态：试用中与已核实都参与匹配，停用后不再提醒；严格核实收进可选，不挡日常',()=>{
 let s=step(fresh(),{type:'sk-note',text:'瓷砖进场先核对批次号',tags:['瓷砖']},'n')
 s=step(s,{type:'sk-note-status',id:'n',status:'已核实'})
 assert.equal(top(s,'瓷砖到了')?.status,'已核实')
 assert.throws(()=>step(s,{type:'sk-note-status',id:'n',status:'已核实'}),/没有变/)
 s=step(s,{type:'sk-note-status',id:'n',status:'停用'})
 assert.equal(top(s,'瓷砖到了'),undefined)
 assert.equal(P.exportPack(s).filter(f=>f.path.endsWith('SKILL.md')).length,3)
})
test('派活与验收提示：最多三条，说明为什么命中；验收先列上一轮退回的地方',()=>{
 let s=library()
 const hints=SkillHints.forWork(s,{text:'让蓝雀明天把软装清单发给客户',project:'p1'},day)
 assert(hints.length>=1&&hints.length<=3)
 assert.deepEqual(Object.keys(hints[0]).sort(),['checklist','id','title','why'])
 assert.equal(hints[0].id,'lesson:L7');assert.match(hints[0].why,/软装清单/)
 assert.deepEqual(SkillHints.forWork(s,{text:'',project:''},day),[])
 assert.deepEqual(SkillHints.forWork(s,{text:'订会议室',project:''},day),[])
 // A task that was sent back twice: review shows both reasons first.
 const t=s.tasks.find(x=>x.state==='待验收')
 assert(t,'演示数据里需要一件待验收的活')
 s=step(s,{type:'o-return',id:t.id,body:'立面缺尺寸标注'},'r1')
 s=step(s,{type:'o-result',id:t.id,body:'补了一版'},'r2')
 s=step(s,{type:'o-return',id:t.id,body:'材料表没写品牌'},'r3')
 s=step(s,{type:'o-result',id:t.id,body:'又补了一版'},'r4')
 const review=SkillHints.forReview(s,t.id,day)
 assert.equal(review[0].title,'上一轮退回的地方');assert.deepEqual(review[0].checklist,['立面缺尺寸标注','材料表没写品牌'])
 assert(review.length<=3)
 assert.deepEqual(SkillHints.forReview(s,'nope',day),[])
 s=step(s,{type:'o-approve',id:t.id},'r5')
 const again=SkillHints.forWork(s,{text:t.title,project:t.project},day)
 assert(again.some(x=>x.id==='return:'+t.id&&x.title==='上次这类活被退回过'),'同类活再派时提示上次退回原因')
})
test('经验候选：从退回、决定、公司事务回单生成，进待确认不直接入库；确认后成为经验，可撤回；不重复提议',()=>{
 let s=fresh()
 const t=s.tasks.find(x=>x.state==='待验收')
 s=step(s,{type:'o-return',id:t.id,body:'色板没贴实物照片'},'x1')
 const list=P.proposals(s,day)
 const item=list.find(x=>x.source.ref==='task:'+t.id)
 assert(item);assert.equal(item.kind,'lesson');assert.equal(item.source.kind,'rule');assert.match(item.payload.text,/色板没贴实物照片/)
 assert.equal(s.practice.lessons.length,0)
 s=step(s,{type:'inbox-add',items:list})
 assert.equal(P.proposals(s,day).length,0)
 const open=s.inbox.find(x=>x.source.ref==='task:'+t.id)
 assert.match(inboxPreview(s,open,day).text,/^记一条经验/)
 s=step(s,{type:'inbox-accept',id:open.id},'acc')
 const lesson=s.practice.lessons[0]
 assert.match(lesson.said,/色板没贴实物照片/);assert.equal(lesson.source.ref,'task:'+t.id);assert.equal(lesson.project,t.project)
 const undo=undoList(s)[0];assert.equal(undo.can,true)
 s=step(s,{type:'undo',key:undo.id})
 assert.equal(s.practice.lessons.length,0);assert.equal(s.inbox.find(x=>x.id===open.id).status,'open')
 // Company errand receipts have no project but still become candidates.
 s.dispatch.work.unshift({id:'w9',owner:'u1',project:'',kind:'improve',task:'',status:'done',title:'快递寄样流程',history:[],submission:{answers:{issue:'寄错地址两次',result:'寄样前在群里确认收件人电话'}}})
 const company=P.proposals(s,day).find(x=>x.source.ref==='receipt:w9')
 assert(company);assert.equal(company.payload.project,'');assert.deepEqual(company.payload.do,['寄样前在群里确认收件人电话'])
 assert(P.casesFromArchive(s).some(x=>x.id==='company_w9'&&x.light))
})
test('从旧案提炼会带上系统已有的退回理由',()=>{
 let s=fresh()
 const t=s.tasks.find(x=>x.state==='待验收')
 s=step(s,{type:'o-return',id:t.id,body:'门槛石颜色不对'},'y1')
 s=step(s,{type:'o-result',id:t.id,body:'换了一块'},'y2')
 s=step(s,{type:'o-approve',id:t.id},'y3')
 const a=P.casesFromArchive(s).find(x=>x.id==='task_'+t.id)
 assert.match(a.fix,/退回修改：门槛石颜色不对/);assert.match(a.label,/退回后验收/)
})
test('行业模板一键采用成自己的经验，可改；重复采用提示',()=>{
 let s=step(emptyState(),{type:'sk-adopt',pattern:'dining'},'t1')
 const x=s.practice.lessons[0]
 assert.equal(x.kind,'数值核对');assert.equal(x.tool,'餐区净距');assert(x.do.length>1&&x.checklist.length>=1)
 assert.equal(x.source.ref,'dining@1')
 assert.throws(()=>step(s,{type:'sk-adopt',pattern:'dining'}),/已经在你的库里/)
 s=step(s,{type:'sk-note-edit',id:'t1',title:'我们所的开柜复核'})
 assert.equal(s.practice.lessons[0].title,'我们所的开柜复核')
 assert.equal(top(s,'椅子拉开会不会顶到餐边柜的门','')?.id,'t1')
})
test('行业常用做法（行业经验模板）：采用后原样成为本公司经验，来源记为行业模板，重复采用提示；与 examples 里的样例一致',async()=>{
 const {IndustryLessons}=await import('../src/starter.mjs')
 const {readFileSync}=await import('node:fs')
 const file=JSON.parse(readFileSync(new URL('../examples/行业经验模板.json',import.meta.url),'utf8'))
 assert.deepEqual(IndustryLessons.map(({rev,...x})=>x),file)
 assert(IndustryLessons.every(x=>x.rev===1))
 for(const t of IndustryLessons){
  const s=step(emptyState(),{type:'sk-adopt',pattern:t.id},'t1')
  const x=s.practice.lessons[0]
  for(const k of ['kind','title','when','do','dont','checklist'])assert.deepEqual(x[k],t[k],t.id+' '+k)
  assert.equal(x.source.kind,'template');assert.equal(x.source.ref,t.id+'@1');assert.equal(x.said,t.text)
  assert.throws(()=>step(s,{type:'sk-adopt',pattern:t.id}),/已经在你的库里/)
 }
 assert.throws(()=>step(emptyState(),{type:'sk-adopt',pattern:'no-such'}),/不存在/)
})
test('公司的家底：经验条数、被用上次数、资料份数、最近新增与久未用上',()=>{
 let s=library()
 s=step(s,{type:'sk-use',ref:'lesson:L1',how:'up'})
 s=step(s,{type:'sk-use',refs:['lesson:L2','skill:dining'],how:'cite'})
 const o=DailySkills.overview(s,day)
 assert.equal(o.count,13);assert.equal(o.used,2);assert.equal(o.useful,1);assert.equal(o.assets,s.assets.length)
 assert.equal(o.recent.length,4);assert.equal(o.month,13);assert.equal(o.stale.length,0)
 const later=DailySkills.overview(s,shift(day,120))
 assert(later.stale.some(e=>e.id==='L3'));assert(!later.stale.some(e=>e.id==='L1'||e.id==='L2'))
})
test('整库导出：每条经验一份 SKILL.md，外加 AGENTS.md 目录；名字合规且不重复，不带案例与内部编号',async()=>{
 let s={...library(),memory:[]}
 s=step(s,{type:'memory-add',text:'报价单一律发 PDF'})
 const files=P.exportPack(s)
 assert.equal(files[0].path,'AGENTS.md')
 const skills=files.filter(f=>f.path.endsWith('/SKILL.md'))
 assert.equal(skills.length,13)
 const names=skills.map(f=>f.path.split('/')[0])
 assert.equal(new Set(names).size,names.length)
 for(const f of skills){
  const name=f.path.split('/')[0]
  assert.match(name,/^[a-z0-9]+(?:-[a-z0-9]+)*$/);assert(name.length<=64)
  assert(f.text.startsWith('---\nname: '+name+'\ndescription: "'))
  assert.doesNotMatch(f.text,/case_|青松鼠|A17/)
 }
 assert(names.includes('studio-dining'))
 assert.match(files[0].text,/共 13 条经验/);assert.match(files[0].text,/公司的规矩与偏好\n\n- 报价单一律发 PDF/)
 for(const name of names)assert(files[0].text.includes(name+'/SKILL.md'))
 assert(files.some(f=>f.path==='studio-dining/scripts/check.mjs'))
 const garden=skills.find(f=>f.path.startsWith('studio-garden/'))
 assert.match(garden.text,/仅限项目「光影庭院」/);assert.doesNotMatch(garden.text,/项目 p0/)
 assert((await archive(files.map(f=>[f.path,f.text])).arrayBuffer()).byteLength>1000)
 // AGENTS.md, three SKILL.md, two numeric tools × (check.md + check.mjs), and the sample Blender script.
 assert.equal(P.exportPack(fresh()).length,1+3+4+1)
 assert(P.exportPack(fresh()).some(f=>f.path==='studio-scale/scripts/scale_check.py'))
})
test('日常说法带上人名、项目名、日期也能命中经验，闲事照样不误配（CVB-6）',()=>{
 let s=fresh()
 s=step(s,{type:'sk-note',text:'卫生间防水必须闭水试验48小时再贴砖，进场交底时提醒工长'},'W1')
 s=step(s,{type:'sk-note',text:'客户嫌报价贵时，先拆分项说明主材差价，不要直接打折'},'W2')
 const person=s.people.find(p=>!p.left)?.name||'',place=s.projects.find(p=>!p.closed)?.name||''
 const table=[
  [place+'卫生间要贴砖了','lesson:W1'],
  [person+'下周三前把'+place+'卫生间贴砖的交底准备好','lesson:W1'],
  ['客户说报价太贵了怎么回','lesson:W2'],
  ['明天卫生间贴砖','lesson:W1'],
  ['帮我订一下周五的会议室',''],
  [person+'明天去'+place,''],
  ['给'+person+'派活画立面图','']
 ]
 for(const [q,want] of table){
  const got=P.findLessons(s,{text:q},day)[0]?.e
  assert.equal(got?.ref||'',want,q+' → '+(got?.title||'无'))
 }
})
test('没挂项目的活退回过，改好验收以后也会提醒；这条写成经验以后不再说两遍',()=>{
 let s=fresh();const who='u0'
 s=step(s,{type:'d-send',owner:who,kind:'feedback',title:'做一份打印机报价单',body:'三家比价',due:shift(day,2)},'w1')
 const id=s.dispatch.work[0].id,code=()=>D.code(s.dispatch.work.find(x=>x.id===id)),hit=()=>SkillHints.forWork(s,{text:'做一份复印机报价单'},day).find(x=>x.id==='return:'+id)
 s=step(s,{type:'d-reply',id,code:code(),answers:{result:'做好了',next:'等看'}},'w2');s=step(s,{type:'d-back',id,body:'要写明有效期'},'w3');assert.equal(hit(),undefined,'还没改好不算')
 s=step(s,{type:'d-reply',id,code:code(),answers:{result:'补上了',next:'等看'}},'w4');s=step(s,{type:'d-accept',id},'w5')
 assert.deepEqual(hit()?.checklist,['要写明有效期'])
 s=step(s,{type:'sk-note',text:'报价单要写明有效期',source:{kind:'work',ref:'work:'+id}},'w6');assert.equal(hit(),undefined)
})
