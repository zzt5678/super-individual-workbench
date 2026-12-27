// 第五轮盲测（两位扮演「老板自己的 AI」的测试者）的摩擦清单，逐条落成用例：只凭工具描述和返回就能办对。
// Pure tool calls on demo data, plus one loopback server with a temporary folder for 待处理. No model is called.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,sep} from 'node:path'
import {randomBytes} from 'node:crypto'
import {runTool,instructionsFor,personArg,projectArg,tools} from '../src/gateway.mjs'
import {demoData,change,inboxCheck,today} from '../src/domain.mjs'
import {Practice} from '../src/practice.mjs'
import {materialize} from '../src/attachments.mjs'
import {clock,aiWords,INBOX_DIR,IMPORTED_DIR} from '../src/queue.mjs'
import {app} from '../src/server.mjs'
const d='2026-12-20'
const ctx=(over={})=>({state:demoData(d),day:d,scopes:['read','propose'],token:{id:'tok_t',name:'测试助手',projects:[]},propose:items=>({ids:items.map((_,i)=>'n'+i),msg:''}),...over})
const run=(name,args,over)=>runTool(name,args,ctx(over))
const step=(s,c,day=d)=>change(s,c,day,'c'+Math.random().toString(36).slice(2,8))

test('A-F3 list_work / list_assets：owner、project 写名字也认，认不出就报错并列出现有的',()=>{
 const s=demoData(d)
 const table=[['蓝雀','u3'],['u3','u3'],['老板自己','self'],['我','self'],['老板','self']]
 for(const [v,want] of table)assert.equal(personArg(s,v),want,v)
 assert.throws(()=>personArg(s,'访丙'),/没认出「访丙」是谁[\s\S]*蓝雀（u3）/)
 assert.equal(projectArg(s,'光影庭院'),'p0');assert.equal(projectArg(s,'p1'),'p1')
 assert.throws(()=>projectArg(s,'不存在的项目'),/没认出项目[\s\S]*光影庭院（p0）/)
 const byName=run('list_work',{owner:'蓝雀'}),byId=run('list_work',{owner:'u3'})
 assert(byName.ok&&byName.data.total>0);assert.deepEqual(byName.data.items,byId.data.items)
 const bad=run('list_work',{owner:'访丙'})
 assert.equal(bad.ok,false);assert.match(bad.text,/没认出「访丙」/)
 const self=run('list_work',{owner:'老板自己'})
 assert(self.data.items.length&&self.data.items.every(r=>r.owner==='老板自己'&&r.status==='待办'||r.owner==='老板自己'),JSON.stringify(self.data.items))
 assert(run('list_assets',{project:'光影庭院'}).data.items.every(a=>a.project==='p0'))
})

test('A-F4 propose 去重：换了原话、换了会话再提同一件事，或项目里已经记过，都放进 rejected 并说明',()=>{
 let s=demoData(d)
 const mine={kind:'agent',name:'测试助手',ref:''}
 s=step(s,{type:'inbox-add',by:'测试助手',items:[{kind:'update',payload:{ref:'task:t4',due:'2026-12-23'},quote:'第一次',source:mine}]})
 const openId=s.inbox.find(x=>x.kind==='update').id
 const cases=[
  [{kind:'update',payload:{ref:'task:t4',due:'2026-12-23'},quote:'换个会话又说了一次'},new RegExp('已经有一条相同的待确认（'+openId+'）')],
  [{kind:'memory',payload:{text:(s.memory[0]||{}).text}},/长期记忆里已经有这条/],
 ]
 s=step(s,{type:'note',project:'p0',body:'餐厅改成能坐八个人的长桌',source:'老板决定'})
 cases.push([{kind:'decision',payload:{body:'餐厅改成能坐八个人的长桌。',project:'光影庭院'}},/项目「光影庭院」里已经记过这条/])
 cases.push([{kind:'task',payload:{body:(s.tasks.find(t=>t.id==='t5').description||s.tasks.find(t=>t.id==='t5').title),owner:'橙鹿',project:'光影庭院'}},/已经有这件事了/])
 for(const [item,re] of cases){
  const r=inboxCheck(s,{...item,source:mine},d)
  assert.equal(r.ok,false,JSON.stringify(item));assert(r.problems.some(p=>re.test(p)),r.problems.join('；'))
 }
 // 改的内容不同就不算重复
 assert(inboxCheck(s,{kind:'update',payload:{ref:'task:t4',due:'2026-12-24'},source:mine},d).ok)
 const r=runTool('propose',{items:[{kind:'update',payload:{ref:'task:t4',due:'2026-12-23'}}]},ctx({state:s}))
 assert.deepEqual(r.data.added,[]);assert.match(r.data.rejected[0].problems.join(''),/已经有一条相同的待确认/)
})

test('A-F12 / B-F12：owner 写「老板自己」能认出，回显说「加入老板自己的待办」',()=>{
 const r=run('propose',{items:[{kind:'task',payload:{body:'给书墙小宅出一段材质意向说明',owner:'老板自己',project:'书墙小宅'}}]})
 assert.equal(r.data.added.length,1,JSON.stringify(r.data.rejected));assert.match(r.data.added[0].what,/^加入老板自己的待办/)
 assert.equal(aiWords('加入我的待办：x'),'加入老板自己的待办：x')
})

test('A-F7 / B-F9 run_check：桌边到柜面已经不够就直接判不满足；输错按字段说；不认识的字段直说',()=>{
 const table=[
  [{tool:'餐区净距',inputs:{gap:750,need:900}},true,/低于项目要求：桌边到柜面只有 750 mm/],
  [{tool:'餐区净距',inputs:{gap:1550,need:700}},true,/待补数据：缺少就座时椅背至桌边的投影（chair）/],
  [{tool:'模型尺度',inputs:{actual:'1800mm',scene:1803}},false,/actual（实物或图纸的核准宽度）要写纯数字，单位毫米/],
  [{tool:'模型尺度',inputs:{actual:1800,scene:1803}},true,/项目允许的宽度偏差（tolerance）/],
  [{tool:'模型尺度',inputs:{actual:1800,scene:1803,tolerance:5,width:1}},false,/不认识 width：「模型尺度」只用 actual、scene、tolerance/]
 ]
 for(const [args,ok,re] of table){const r=run('run_check',args);assert.equal(r.ok,ok,JSON.stringify(args)+' '+r.text);assert.match(r.text,re)}
 assert.doesNotMatch(run('run_check',{tool:'模型尺度',inputs:{actual:'x',scene:1,tolerance:1}}).text,/柜门/)
})

test('A-F8 get_today：sections 也带 status（和 list_work 同一套词），late 的说明只有一种口径',()=>{
 const r=run('get_today',{},{day:'2026-12-22'})
 const rows=[...r.data.sections.review,...r.data.sections.blocked,...r.data.sections.decide]
 assert(rows.length&&rows.every(x=>typeof x.status==='string'&&x.status))
 const work=new Map(run('list_work',{limit:50},{day:'2026-12-22'}).data.items.map(x=>[x.ref,x.status]))
 for(const x of rows)if(work.has(x.ref))assert.equal(x.status,work.get(x.ref),x.ref)
 const late=[...rows,...r.data.owed].filter(x=>x.late).length
 assert.equal(r.data.counts.late,late);assert.match(r.data.countNotes.late,/sections 三类和 owed/)
 assert.match(tools.find(t=>t.name==='get_today').description,/countNotes\.late 同一口径/)
})

test('A-F11 draft_message：还没发过的逾期任务按首次交代写，并说明已经晚了',()=>{
 const r=run('draft_message',{ref:'task:t0'},{day:'2026-12-23'})
 assert.match(r.data.text,/麻烦你/);assert.match(r.data.text,/已经晚了/);assert.doesNotMatch(r.data.text,/现在进展和预计完成时间/)
})

test('B-F2 match_skills：换个说法、只说单位和 OBJ 也能找到；带 purpose 没对上时列出这一类并标 low',()=>{
 const table=[
  ['客户给了一个旧项目的沙发 OBJ，不知道单位是米还是厘米，放进场景前要注意什么',{},'scale'],
  ['OBJ 单位不明',{purpose:'Blender 建模'},'scale'],
  ['旧沙发模型导入新项目，尺寸对不上',{},'scale'],
  ['验收餐厅平面图要看什么',{},'dining'],
  ['餐桌和餐边柜留多少、开柜门挡不挡道',{},'dining']
 ]
 for(const [q,o,want] of table){const r=run('match_skills',{question:q,...o});assert(r.data.items.some(x=>x.kind==='skill'&&x.id===want),q+' → '+JSON.stringify(r.data.items))}
 const low=run('match_skills',{question:'今天天气不错',purpose:'Blender 建模'})
 assert(low.data.items.length&&low.data.items.every(x=>x.low===true&&x.kind==='skill'))
 const none=run('match_skills',{question:'今天天气不错'})
 assert.equal(none.data.items.length,0);assert.match(none.text,/list_skills/)
})

test('B-F1 案例：老板在待确认里确认就算核实，AI 马上读得到；作者记连接名，复盘授权仍然关着',()=>{
 let s=demoData(d)
 s=step(s,{type:'inbox-add',by:'老板的Claude',items:[{kind:'case',payload:{skill:'scale',problem:'OBJ 没写单位，按米读进来大了一千倍',approach:'先查导出单位再缩放副本',result:'一次对上',project:'弧线公寓'},source:{kind:'agent',name:'老板的Claude',ref:''}}]})
 const x=s.inbox.find(v=>v.kind==='case')
 s=step(s,{type:'inbox-accept',id:x.id})
 const c=s.practice.cases.find(v=>v.problem.startsWith('OBJ 没写单位'))
 assert.equal(c.approved,true);assert.equal(c.allowAI,false);assert.equal(c.author,'老板的Claude');assert.equal(c.skill,'scale')
 const sk=runTool('get_skill',{id:'scale'},ctx({state:s}))
 assert.match(sk.text,/OBJ 没写单位/);assert.match(sk.text,/老板的Claude整理/)
 assert(runTool('match_skills',{question:'OBJ 没写单位，读进来大了一千倍'},ctx({state:s})).data.items.some(i=>i.id==='scale'))
})

test('B-F5 / B-F10 技能状态两处一致，get_skill 带使用记录',()=>{
 let s=demoData(d)
 s=step(s,{type:'sk-use',how:'up',refs:['skill:scale'],note:'一次就对了',who:'老板的Claude',project:'p5'})
 const sk=runTool('get_skill',{id:'scale'},ctx({state:s}))
 const entry=Practice.entries(s).find(e=>e.family==='scale')
 assert.equal(sk.data.status,entry.status);assert.equal(sk.data.status,'已核实')
 assert.equal(sk.data.use.helped,1);assert.match(sk.data.use.notes[0].text,/一次就对了/)
 assert.match(sk.text,/## 用过的情况\n帮上了 1 次/)
 // 正文只出现一次：可读部分有了，数据块里不再重复
 assert.equal(sk.text.split('## 专业判断').length,2)
})

test('B-F4 成果被拒时，同一件事的 skill-use 一起先不放；文字成果 md、csv 也能交',()=>{
 const folder=mkdtempSync(join(tmpdir(),'b5-out-'))
 try{
  const c=ctx({outputProblem:(ref,name)=>/\.(md|txt|csv)$/.test(name)?'':'「'+name+'」这种文件不能收'})
  const r=runTool('propose',{items:[{kind:'result',payload:{ref:'task:t3',text:'做好了',files:['说明.docx']}},{kind:'skill-use',payload:{skill:'scale',ref:'task:t3',outcome:'helped'}},{kind:'memory',payload:{text:'渲染一律出两版光比'}}]},c)
  assert.deepEqual(r.data.added.map(x=>x.index),[2])
  assert.match(r.data.rejected.find(x=>x.index===1).problems[0],/同一批里的成果（第 1 条）没放进去/)
  const pack=runTool('get_work_pack',{ref:'task:t3'},ctx({outDir:()=>join(folder,'成果','task-t3')}))
  assert.match(pack.text,/能收的文件类型：[^\n]*md[^\n]*csv/)
 }finally{rmSync(folder,{recursive:true,force:true})}
})

test('B-F6 / B-F7 材料包：目录里有案例，带上别的项目可借鉴的资料；只是同项目的技能不算「最相关」',()=>{
 const r=runTool('get_work_pack',{ref:'task:t2'},ctx())
 assert.match(r.text,/- case:case_\w+ \| 经验 · /)
 assert.doesNotMatch(r.text,/可能最相关的技能：[^\n]*（skill:garden）/,'庭院借景技能只因同一个项目不进最相关')
 const t3=runTool('get_work_pack',{ref:'task:t3'},ctx())
 assert.match(t3.text,/## 其他项目里可以借鉴的资料/)
})

test('B-F3 get_work：任务自己交回的文件列在 files 和 history 里，带资料 id',()=>{
 let s=demoData(d)
 s=step(s,{type:'o-result',id:'t3',body:'做完了',file:'blob_abc123',filename:'旧餐桌尺度复核.txt'})
 const r=runTool('get_work',{ref:'task:t3'},ctx({state:s,scopes:['read','files']}))
 const f=r.data.files.find(x=>x.name==='旧餐桌尺度复核.txt')
 assert(f&&f.asset&&f.canFetch===true&&f.current===true,JSON.stringify(r.data.files))
 assert.deepEqual(r.data.history.at(-1).files,['旧餐桌尺度复核.txt'])
 assert.throws(()=>change(demoData(d),{type:'o-result',id:'t3',body:'x',files:[{id:'blob_a',name:'a.pdf'}]},d,'c1'),/不认 files/)
 assert.throws(()=>change(demoData(d),{type:'asset',project:'p0',kind:'模型',title:'旧餐桌模型',room:'餐厅',ver:'01',body:'x',avoid:'x',rights:'内部复用',file:'blob_abc'},d,'c2'),/filename/)
})

test('B-F13 get_skill_file：整个技能包按原来的文件夹放好，相对链接打得开',()=>{
 const folder=mkdtempSync(join(tmpdir(),'b5-skill-'))
 try{
  const r=runTool('get_skill_file',{id:'scale',path:'scripts/check.mjs'},ctx({materialize:(sub,name,bytes)=>materialize(folder,sub,name,bytes)}))
  assert(r.ok,r.text)
  assert(r.data.localPath.endsWith(join('skill-scale','scripts','check.mjs')),r.data.localPath)
  for(const p of ['SKILL.md','references/check.md','scripts/scale_check.py','scripts/check.mjs'])assert(existsSync(join(r.data.packDir,...p.split('/'))),p)
 }finally{rmSync(folder,{recursive:true,force:true})}
})

test('B-F11 instructions 按连接的范围写，不提这个连接用不了的工具',()=>{
 const read=instructionsFor(['read']),prop=instructionsFor(['read','propose']),proc=instructionsFor(['read','propose','process','files'])
 assert.doesNotMatch(read,/get_queue →/);assert.match(read,/只能看/)
 assert.doesNotMatch(prop,/get_queue →/);assert.match(prop,/可以替我整理/);assert.match(prop,/withdraw_proposal/)
 assert.match(proc,/get_queue 看待处理 → take_job/);assert.doesNotMatch(proc,/可取文件/)
})

test('B-F15 导出包：description 标点、不适用条件和案例；规矩两处一样多',()=>{
 const s=demoData(d)
 const files=Practice.exportPack(s,d)
 const md=files.find(f=>/\/SKILL\.md$/.test(f.path)&&/跨项目模型导入尺度复核/.test(f.text)).text
 const desc=/description: (".*")/.exec(md)[1]
 assert.doesNotMatch(JSON.parse(desc),/。。/);assert.match(JSON.parse(desc),/不适用：/)
 assert.match(md,/## 依据的案例（公司里核实过的）/)
 const agents=files.find(f=>f.path==='AGENTS.md').text
 const rulesAgents=(agents.split('## 公司的规矩与偏好')[1]||'').split('\n').filter(l=>l.startsWith('- ')).length
 const facts=(s.memory||[]).filter(m=>Practice.isFact(m)).length
 assert.equal(rulesAgents,(s.memory||[]).length-facts)
})

test('A-F10 交回时间按老板的时区写成「几点前」',()=>{
 assert.equal(clock('2026-12-21T13:36:11Z','Asia/Singapore'),'21:36')
 assert.equal(clock('2026-12-21T13:36:11Z','UTC'),'13:36')
 assert.match(clock('2026-12-21T13:36:11Z','坏的/时区'),/^\d\d:\d\d$/)
})

async function boot(t){
 const folder=mkdtempSync(join(tmpdir(),'b5-q-')),key=randomBytes(30).toString('hex')
 const server=app({folder,key,maintenance:false,brainOptions:{env:{STUDIO_LINK:'off'}},transport:async()=>{throw Error('provider forbidden')}})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>server.close(()=>{rmSync(folder,{recursive:true,force:true});ok()})))
 const base='http://127.0.0.1:'+server.address().port
 const admin=(path,body,space='demo')=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,body:await r.json()}))
 const mint=async(name,scope='read',space='demo')=>{const r=await admin('/api/v1/gateway/tokens',{name,scope,projects:[]},space);assert.equal(r.status,201,JSON.stringify(r.body));return r.body.token}
 const tool=(token,name,args={},headers={})=>fetch(base+'/api/v1/tools/'+name,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},body:JSON.stringify(args)}).then(async r=>({status:r.status,body:await r.json()}))
 return {server,folder,admin,mint,tool}
}
test('待处理：验收建议顺手成提议，简报能更新、领不到时说清原因，撤回两次、重复交回都说现状，收件夹一开始就在',async t=>{
 const {folder,admin,mint,tool}=await boot(t)
 const day=today()
 assert(existsSync(join(folder,INBOX_DIR,IMPORTED_DIR)),'启动就建好收件夹')
 const A=await mint('老板的Claude','process')
 // A-F2: suggest=return → a review proposal in 待确认, with the same reason
 const took=(await tool(A,'take_job',{id:'review:task:t2'},{'X-Studio-Time-Zone':'Asia/Singapore'})).body
 assert.match(took.text,/请在 \d\d:\d\d 前交回/);assert.match(took.text,/项目「光影庭院」的客户要求和老板定的事/);assert.match(took.text,/## 交回的附件/)
 const fin=(await tool(A,'finish_job',{id:'review:task:t2',result:{notes:'拉椅空间没标',suggest:'return',reason:'请标出两侧拉椅空间'}})).body.data
 assert.equal(fin.added.length,1);assert.match(fin.added[0].what,/退回修改「复核餐厅平面图 v03」/)
 let st=(await admin('/api/v1/state')).body.state
 const rv=st.inbox.find(x=>x.id===fin.added[0].id)
 assert.equal(rv.kind,'review');assert.equal(rv.payload.reason,'请标出两侧拉椅空间');assert.equal(rv.source.kind,'agent');assert(rv.confidence<0.8)
 // A-F9: withdraw twice
 assert.equal((await tool(A,'withdraw_proposal',{ids:[rv.id]})).body.data.withdrawn.length,1)
 assert.match((await tool(A,'withdraw_proposal',{ids:[rv.id]})).body.data.refused[0].why,/已经撤回过了/)
 // A-F9: a duplicate hand-back reports where each item stands now
 const dup=(await tool(A,'finish_job',{id:'review:task:t2',result:{notes:'再交一次'}}))
 assert.equal(dup.status,200);assert.equal(dup.body.data.duplicate,true)
 assert.match(dup.body.text,/当时交回的各条现在：\n- [^：]+：已撤回或已清理/)
 // A-F5: brief — wrong day, written, unchanged, then the home lists change and an update job appears
 assert.match((await tool(A,'take_job',{id:'brief:2020-01-01'})).body.error,/只能写今天/)
 await tool(A,'take_job',{id:'brief:'+day})
 assert.equal((await tool(A,'finish_job',{id:'brief:'+day,result:{text:'先看灰鲸的平面图'}})).status,200)
 assert(!(await tool(A,'get_queue')).body.data.jobs.some(j=>j.kind==='brief'))
 assert.match((await tool(A,'take_job',{id:'brief:'+day})).body.error,/已经写过了，首页的事没有变/)
 const rev=(await admin('/api/v1/state')).body.state.rev
 assert.equal((await admin('/api/v1/change',{rev,command:{type:'o-approve',id:'t2'}})).status,200)
 const again=(await tool(A,'get_queue')).body.data.jobs.find(j=>j.kind==='brief')
 assert(again&&/更新今天的简报/.test(again.title),JSON.stringify(again))
})
