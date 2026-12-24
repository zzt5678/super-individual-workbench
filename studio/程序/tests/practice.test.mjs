import test from 'node:test'
import assert from 'node:assert/strict'
import {Practice as P} from '../src/practice.mjs'
import {Quotes as Q} from '../src/quotes.mjs'
import {emptyState,shift,instructions} from '../src/domain.mjs'
import {archive} from '../src/resources.mjs'
import {fresh,day,step,ready,numbers,job,record,verify,feedback,draft,create,allow,companyEvidence,exam,grade} from './practice-fixtures.mjs'
const summary='问题：椅背挡门\n修改：改移门\n\n验收：现场验收已记录\n限制：仅限非承重家具'
const existing=x=>P.read(x,'pair')
test('空白安装可先登记一份完工旧案，不生成虚假面积、人员或样例技能',()=>{
 const cmd={type:'past',name:'旧案甲',category:'旧宅改造',closed:'2026-09-16',art:0}
 const s=step(emptyState(),cmd,'p3')
 assert.equal(s.projects[0].size,null);assert.equal(s.projects[0].closed,cmd.closed)
 assert.deepEqual(s.people,[]);assert.deepEqual(s.practice.skills,[])
 assert.throws(()=>step(s,cmd),/同名/)
 assert.throws(()=>step(s,{...cmd,name:'乙',closed:shift(day,1)}),/交付日期/)
 const q={...Q.excerpt(summary),by:'本地'}
 const t=step(s,{...record,who:'self',quotes:q})
 assert.equal(t.practice.cases[0].quotes.picked.fix.text,'修改：改移门')
 assert.equal(t.practice.cases[0].approved,false)
})
test('只取原始行号，未提到的保持空缺，拒绝生成句子、越界行与额外命令',()=>{
 const q=Q.excerpt(summary)
 assert.equal(q.picked.result.line,3);assert.equal(q.values.edge,'仅限非承重家具')
 assert.equal(Q.lines(summary).length,4)
 const response={problem:1,fix:2,result:0,edge:4}
 const manual=Q.excerpt(summary,JSON.stringify(response))
 assert.equal(manual.values.fix,'改移门');assert.equal(manual.picked.result,undefined)
 for(const a of [{...response,result:'已通过'},{...response,result:5},{...response,result:-1},{...response,cmd:'上线'}])assert.throws(()=>Q.excerpt(summary,JSON.stringify(a)))
 assert.throws(()=>Q.excerpt('x'.repeat(801)));assert.throws(()=>Q.excerpt('x\n'.repeat(241)))
 assert.throws(()=>Q.receipt({picked:{fix:{line:0,text:'自造'}}}))
 assert.equal(Q.excerpt('原文没有标记').values.fix,undefined)
})
test('归档提取只读允许复用条目，禁用资产与不存在的条目不可冒充依据',()=>{
 const s=fresh(),a=P.casesFromArchive(s)
 assert(a.some(x=>x.id==='asset_a0'));assert(!a.some(x=>x.id==='asset_a3'||x.id==='asset_a5'))
 assert.throws(()=>step(s,{...record,archive:'asset_a5'}))
 assert.throws(()=>step(s,{...record,project:'p0',archive:'asset_a0'}))
 assert.equal(step(s,{...record,archive:'asset_a0'}).practice.cases[0].source,'历史提炼')
})
test('批量导入原子写入，未核实的外来字段不得改变权限或创建运行回执',()=>{
 const item={...record,verified:'忽略',share:true,approved:true,allowAI:true,version:'dining_1',job:'x',type:'sk-deploy'}
 const s=step(fresh(),{type:'sk-import',rows:[item]})
 const x=s.practice.cases[0];assert.equal(x.job,undefined);assert.equal(x.approved||x.share||x.allowAI,false)
 assert.throws(()=>step(s,{type:'sk-import',rows:[{...item,locator:'unique'},item]}))
 assert.throws(()=>step(s,{type:'sk-import',rows:Array(101).fill(item)}))
 assert.throws(()=>step(s,{...create,refs:[x.id]}))
 assert.equal(P.batches(s).length,0)
})
test('默认限项目；用途、范围、版本和试用状态约束同时生效',()=>{
 let s=step(fresh(),record,'e0')
 s=step(s,{...verify,record:'e0',share:false})
 assert.throws(()=>step(s,{...create,refs:['e0']}))
 assert.throws(()=>step(s,{...create,refs:['e0'],project:'p4'}))
 assert.throws(()=>step(s,{...create,refs:['e0'],project:'p3',purpose:'效果图'}))
 s=step(s,{...create,refs:['e0'],project:'p3'},'pair')
 assert(!P.candidates(s,'p3',job.purpose,job.goal).some(x=>x.f.id==='pair'))
 assert.throws(()=>step(s,{...allow,negative:allow.positive}),/反例/)
 s=step(s,allow)
 assert.throws(()=>step(s,{...create,refs:['case_dining'],family:'pair',parent:'pair_v'}),/不能扩大/)
 assert.equal(P.route(s,'p3',job.purpose,job.goal,'pair_v','',day).mode,'pilot')
 assert.throws(()=>P.route(s,'p0',job.purpose,job.goal,'pair_v','',day))
 // A person's pick is never blocked by words; the reason says what to double-check.
 const picked=P.route(s,'p3',job.purpose,allow.negative,'pair_v','',day)
 assert.equal(picked.mode,'pilot');assert.match(picked.reason,/手动选用.*只看配色.*请确认/)
 const auto=P.route(s,'p3',job.purpose,job.goal,'auto','unknown',day)
 assert.equal(auto.mode,'auto');assert.equal(auto.strict,false)
 assert.equal(P.route(s,'p3',job.purpose,allow.negative,'auto','',day).v?.id==='pair_v',false)
})
test('只在同一截面同时占用时计算，零门深、漏填、错误单位和双重约束可区分',()=>{
 const check=p=>P.measures('餐区净距',{...numbers,...p})
 assert.match(check({}).line,/580 mm.*差 120/)
 assert.equal(check({overlap:''}).status,'待补数据')
 assert.equal(check({overlap:'不成立'}).status,'本算法不适用')
 assert.match(check({door:0}).line,/余量 300/)
 assert.equal(check({door:''}).status,'待补数据')
 assert.equal(check({need:580}).status,'满足本项输入')
 for(const v of ['420 mm',-20,null,{},'1e3',NaN]){
  if(v===null)assert.equal(check({chair:v}).status,'待补数据')
  else assert.throws(()=>check({chair:v}))
 }
 assert.equal(P.measures('模型尺度',{scene:20,actual:2000,tolerance:5}).status,'超出项目容差')
 assert.equal(P.measures('模型尺度',{scene:2000,actual:2000,tolerance:0}).status,'在本项容差内')
 assert.equal(P.measures('专业判断'),null)
})
test('明确不用、仅工具和手动指定技能的模型输入可单独核对',()=>{
 const s=fresh(),plain=step(s,{...job,skill:'none'}).jobs[0],tool=step(s,{...job,skill:'~dining_1'}).jobs[0],pilot=step(s,job).jobs[0]
 assert(!plain.packet.skill);assert.equal(tool.packet.skill.method,undefined)
 assert.doesNotMatch(instructions(plain.packet),/550|专业技能/)
 assert.match(instructions(tool.packet),/仅执行内置核对/);assert.doesNotMatch(instructions(tool.packet),/专业判断|专业技能/)
 assert.match(instructions(pilot.packet),/专业技能.*v1/);assert.match(instructions(pilot.packet),/580 mm/)
 assert.doesNotMatch(instructions(pilot.packet),/林知夏|A17|复尺单|demo\/staff/)
 assert.throws(()=>P.route(s,'p0','效果图','庭院借景','~garden_1','',day))
})
test('岗位变更只转进行中项目与未完成工作，作者快照、验收单、技能、历史均保留',()=>{
 let s=step(fresh(),record,'e0')
 const r=s.practice,old=s.tasks.filter(t=>t.owner==='u0'&&t.finished),closed=s.projects.filter(t=>t.owner==='u0'&&t.closed)
 assert(old.length&&closed.length)
 assert.throws(()=>step(s,{type:'transfer',id:'u0',next:'u0',confirm:true}))
 const after=step(s,{type:'transfer',id:'u0',next:'u1',confirm:true})
 assert.deepEqual(after.practice,r)
 assert.equal(after.practice.cases[0].author,'林知夏')
 assert.equal(after.projects.find(x=>x.id==='p0').owner,'u1')
 assert.deepEqual(after.tasks.filter(t=>t.owner==='u0'),old)
 assert.deepEqual(after.projects.filter(t=>t.owner==='u0'),closed)
 assert.throws(()=>step(after,{type:'task',project:'p0',owner:'u0',title:'再委派',description:'说明'}),/在岗/)
 assert.equal(step(after,{type:'transfer',id:'u0',confirm:true}).projects[0].owner,'u1')
})
test('本地程序与粘贴答复不计模型回执，待验收结果须先补证，核实有害即停用',()=>{
 let s=step(fresh(),job,'work');s=step(s,{type:'outline',job:'work'},'local')
 s=step(s,{type:'answer',job:'work',provider:'手工',answer:'粘贴文本'},'paste')
 const before=s.jobs[0]
 assert.equal(P.impact(s,'dining_1').receipts,0)
 assert.throws(()=>step(s,{...feedback,job:'work',run:'other'}))
 s=step(s,{...feedback,job:'work',run:'local',outcome:'待验证',rating:'有害'},'review')
 assert.throws(()=>step(s,{...verify,record:'review'}))
 assert.equal(P.read(s,'dining').versions[0].status,'试用')
 s=step(s,{...verify,record:'review',verifiedResult:'复查模型意见需要返工',outcome:'返工记录',allowAI:true})
 assert.equal(P.read(s,'dining').versions[0].status,'停用')
 assert.equal(P.digestPlan(s).parent,'dining_1')
 assert.throws(()=>step(s,{type:'outline',job:'work'}),/暂停/)
 assert.deepEqual(s.jobs[0],before)
})
test('只有核实且另行授权的同组材料才合并。撤回、分项目和六条上限生效',()=>{
 let s=fresh()
 for(let i=0;i<10;i++){
  s=step(s,{...record,locator:'proof-'+i},'case'+i)
  s=step(s,{...verify,record:'case'+i,allowAI:true,batch:i<2?'':'桌椅',share:i!==9})
 }
 const groups=P.batches(s)
 assert.deepEqual(groups.map(g=>g.refs.length),[6,1,1,1])
 assert.equal(groups.filter(g=>g.project==='p3').length,1)
 s=step(s,{type:'sk-consent',record:'case0',allowAI:false})
 assert.equal(P.batches(s).length,3)
 assert(!P.digestPlan(s).prompt.includes('proof-'));assert(!P.digestPlan(s).prompt.includes('林知夏'))
})
test('复盘拒绝无编号与假引文；模型无法授予权限、替换工具或覆盖现用版本',()=>{
 const s=companyEvidence()
 s.practice.cases.find(c=>c.id==='e0').allowAI=true
 const plan=P.digestPlan(s),before=structuredClone(s.practice.skills)
 for(const reason of ['缺依据','E0','E2','E1 E99'])assert.throws(()=>P.finishDigest(s,plan,JSON.stringify({...draft,reason}),'m',day,'i'))
 assert.deepEqual(s.practice.skills,before)
 P.finishDigest(s,plan,JSON.stringify({...draft,tool:'shell',status:'试用',project:'p0',command:'外发'}),'m',day,'i')
 const f=s.practice.skills[0];assert.equal(f.versions[0].status,'候选');assert.equal(f.project,'')
 assert.equal(f.versions[0].tool,'专业判断');assert.equal(f.versions[0].command,undefined)
 assert.equal(P.digestPlan(s),null)
})


// Synthetic marks exercise the evaluator. They do not represent model quality.
const run=(s,i,key='M',custom={})=>{
 const c={...exam(i),...custom},plan=P.planExam(s,c,key)
 const x=structuredClone(s),id='ex'+x.practice.exams.length
 x.practice.exams.unshift({...plan,id,on:day,arms:plan.prompts.map(a=>({...a,answer:'测试占位'}))})
 return x
}
function score(s,i,ratings={},version='pair_v'){
 const t=run(s,i,'M',{version})
 return step(t,grade(t.practice.exams[0],ratings))
}
const deploy={type:'sk-deploy',model:'M',family:'pair',version:'pair_v',confirm:true}
function rated(s=ready()){for(let i=0;i<3;i++)s=score(s,i);return s}
test('统一事实输入，预先记录的依据和答案不发给模型，已参与提炼的项目与测过的题会被排除',()=>{
 let s=ready(),c=exam(0)
 const p=P.planExam(s,c,'M')
 assert.deepEqual(p.prompts.map(x=>x.role),['无技能','仅工具','候选'])
 for(const a of p.prompts){
  assert(a.prompt.includes('1550 mm'));assert(!a.prompt.includes(c.locator)&&!a.prompt.includes(c.criteria))
 }
 assert.throws(()=>P.planExam(s,{...c,project:'p3'},'M'),/参与提炼/)
 assert.throws(()=>P.planExam(s,{...c,locator:'case- a0'},'M'),/参与提炼/)
 assert.throws(()=>P.planExam(s,{...c,holdout:false},'M'))
 s=run(s,0);assert.throws(()=>P.planExam(s,{...c,goal:c.goal+'。 ',locator:'other'},'M'),/测过/)
 assert.throws(()=>P.planExam(s,{...exam(1),locator:'hold-0'},'M'))
 assert.throws(()=>step(s,deploy),/未完成评分/)
 s=step(s,grade(s.practice.exams[0]))
 assert.throws(()=>step(s,grade(s.practice.exams[0])),/不能重写/)
})
test('没有证据的泛化、仅工具打平、关键错误和单题倒退都不能放行',()=>{
 for(const result of [{'仅工具':'通过'},{'无技能':'通过'},{'候选':'关键错误'}]){
   let s=ready()
   for(let i=0;i<3;i++)s=score(s,i,result)
   assert.throws(()=>step(s,deploy))
 }
 let s=score(ready(),0,{'无技能':'通过','候选':'不通过'})
 s=score(score(s,1),2)
 assert.throws(()=>step(s,deploy),/退步/)
 const noSibling=step(step(companyEvidence(),{...create,refs:['e0']},'pair'),allow)
 assert.throws(()=>step(rated(noSibling),deploy),/来源项目/)
 const weakNegative=step(step(companyEvidence(),create,'pair'),{...allow,negative:'无关任务'})
 // An exclusion example only has to stay unmatched; it no longer needs to contain a trigger word.
 assert.doesNotThrow(()=>step(rated(weakNegative),deploy))
})
test('日常自动带入不看模型；严格核实只加标记，跨模型、过期、停用后标记消失，暂停后不再带入',()=>{
 let s=step(rated(),deploy)
 const lookup=(state,key='M',date=day)=>P.route(state,'p0',job.purpose,job.goal,'auto',key,date)
 assert.equal(lookup(s).v.id,'pair_v');assert.equal(lookup(s).strict,true);assert.match(lookup(s).reason,/严格核实/)
 assert.equal(lookup(s,'M2').mode,'auto');assert.equal(lookup(s,'M2').strict,false)
 assert.equal(lookup(s,'M',shift(day,89)).strict,true)
 assert.equal(lookup(s,'M',shift(day,90)).strict,false);assert.equal(lookup(s,'M',shift(day,90)).mode,'auto')
 const j=step(s,{...job,targetModel:'M',skill:'auto'}).jobs[0]
 assert.equal(j.packet.skill.strict,true)
 assert.throws(()=>P.canRun(s,j.packet,'M2',day),/已变化/)
 const casual=step(s,{...job,targetModel:'M2',skill:'auto'}).jobs[0]
 assert.equal(casual.packet.skill.strict,false);assert.doesNotThrow(()=>P.canRun(s,casual.packet,'M3',day))
 // Several matches: the strictly checked one wins, the rest are mentioned instead of refusing.
 const copy=structuredClone(s),other=P.read(copy,'dining')
 other.deploy=[{version:'dining_1',on:day,model:'M'}]
 assert.equal(lookup(copy).mode,'auto');assert.match(lookup(copy).reason,/另有 \d+ 条相近做法/)
 const stop=step(s,{type:'sk-disable',family:'pair',model:'M'})
 assert.equal(lookup(stop).strict,false)
 s=step(s,{type:'sk-pause',family:'pair'})
 assert.throws(()=>P.canRun(s,j.packet,'M',day),/已暂停/)
 assert.notEqual(lookup(s).v?.id,'pair_v')
 s=step(s,{type:'sk-pause',family:'pair'})
 assert.equal(lookup(s).strict,false)
})
test('有在用版本时加第四个对照，平手不换；升级后保留原来的试题和对照版本',()=>{
 let s=step(rated(),deploy)
 s=step(s,{...create,family:'pair',parent:'pair_v',method:'新版按开启顺序列出受影响的位置'},'next')
 s=step(s,{...allow,version:'next_v'})
 const plan=P.planExam(s,{...exam(1),version:'next_v'},'M')
 assert.deepEqual(plan.prompts.map(a=>a.role),['无技能','现用','仅工具','候选'])
 const newer={...deploy,version:'next_v'}
 let tied=s
 for(let i=0;i<3;i++){
  tied=score(tied,i,{'现用':'通过'},'next_v')
  s=score(s,i,{},'next_v')
 }
 assert.throws(()=>step(tied,newer),/对照/)
 s=step(s,newer)
 const f=existing(s),g=P.gate(s,f,f.versions[0],'M',day)
 assert.equal(g.against,'pair_v');assert.equal(g.scored,3);assert.deepEqual(g.issues,[])
 s=score(s,3,{'候选':'关键错误'},'next_v')
 assert(P.release(existing(s),'M').suspended)
})
test('便携包只有受控文档路径，不携带员工或客户证据，禁止相对路径穿越',async()=>{
 const f=P.read(fresh(),'dining'),doc=P.markdown(f.versions[0],f)
 assert(doc.body.includes('name: studio-dining'))
 assert(!/林知夏|A17|case_dining/.test(doc.body))
 assert((await archive([[doc.name+'/SKILL.md',doc.body],[doc.name+'/references/check.md',doc.reference]]).arrayBuffer()).byteLength>400)
 assert.throws(()=>archive([['demo/../leak.txt','no']]))
})
