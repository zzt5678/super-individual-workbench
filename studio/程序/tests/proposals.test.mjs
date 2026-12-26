// SPEC2 第五轮领域层：改已有的事的提议、逐条反馈、撤回、AI 起草的衍生内容、同一份活的文字、匹配与技能目录。虚构数据。
import test from 'node:test'
import assert from 'node:assert/strict'
import {change,demoData,emptyState,fill,inboxCheck,inboxPreview,inboxBulkSkip,inboxGroups,aiNote,undoList,inboxKinds,inboxChangeKinds} from '../src/domain.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {Practice as P} from '../src/practice.mjs'
import {SkillHints,skillIndex} from '../src/skill-hints.mjs'
import {AIPrompt as A} from '../src/ai-prompt.mjs'
const d='2026-12-21'
let n=0
const act=(s,c,via)=>change(s,c,d,'pd'+(++n),via)
const mine={kind:'agent',name:'Claude',ref:''}
const via='外部助手 · Claude'
const propose=(s,items,by='tok_claude')=>act(s,{type:'inbox-add',by,items:items.map(x=>({source:mine,...x}))},via)
const open=(s,kind)=>s.inbox.find(x=>x.kind===kind&&x.status==='open')

test('新的提议种类都在 inboxKinds 里，并且都不进一键确认',()=>{
 for(const k of ['review','update','mark','result','skill-use','case']){assert(inboxKinds.includes(k),k);assert(inboxChangeKinds.includes(k),k)}
 let s=demoData(d)
 // 就算来自聊天、把握写满，也要逐条看
 s=act(s,{type:'inbox-add',items:[{source:{kind:'chat',name:'设计组群',ref:'f#1'},kind:'mark',payload:{ref:'task:t3',action:'sent'},confidence:1}]},'聊天导入')
 assert.equal(inboxBulkSkip(s,open(s,'mark'),d),'这类要逐条确认')
 assert.equal(inboxGroups(s,d)[0].high,0)
 const after=act(s,{type:'inbox-accept-high'})
 assert.equal(open(after,'mark').status,'open')
})

test('改已有的事：预览写清将会发生什么和「原来 → 改成」，确认时执行老板手动的同一条命令，都能撤回',()=>{
 const table=[
  // [提议, 预览里要有的字, 执行的命令, 确认后检查]
  [{kind:'review',payload:{ref:'task:t2',verdict:'pass'}},/验收通过「复核餐厅平面图 v03」（灰鲸交回的）/,'o-approve',s=>s.tasks.find(t=>t.id==='t2').state==='已完成'],
  [{kind:'review',payload:{ref:'task:t2',verdict:'return',reason:'柜门开启轨迹没画'}},/退回修改「复核餐厅平面图 v03」.+原因：柜门开启轨迹没画/,'o-return',s=>s.tasks.find(t=>t.id==='t2').state==='进行中'&&s.tasks.find(t=>t.id==='t2').logs[0].body==='柜门开启轨迹没画'],
  [{kind:'update',payload:{ref:'task:t1',due:'2026-12-24',owner:'灰鲸'}},/负责人 蓝雀 → 灰鲸；截止日 12月20日 → 12月24日/,'o-assign',s=>{const t=s.tasks.find(t=>t.id==='t1');return t.owner==='u1'&&t.due==='2026-12-24'}],
  [{kind:'update',payload:{ref:'task:t4',title:'核对石材增项报价 v2',project:'光影庭院'}},/标题 核对石材增项报价 → 核对石材增项报价 v2；项目 原木公寓 → 光影庭院/,'o-edit',s=>{const t=s.tasks.find(t=>t.id==='t4');return t.title==='核对石材增项报价 v2'&&t.project==='p0'}],
  [{kind:'mark',payload:{ref:'task:t3',action:'sent'}},/记下「准备首轮材质意向板」的消息已经发给紫兔/,'o-mark-sent',s=>s.tasks.find(t=>t.id==='t3').sent===d],
  [{kind:'mark',payload:{ref:'task:t4',action:'nudged'}},/记下今天催过橙鹿「核对石材增项报价」/,'o-nudge',s=>s.tasks.find(t=>t.id==='t4').nudges[0].on===d],
  [{kind:'mark',payload:{ref:'task:t6',action:'received',text:'书墙两个方案已发群里'}},/记下青松鼠交回「完成书墙初稿」的内容，等你验收/,'o-result',s=>s.tasks.find(t=>t.id==='t6').state==='待验收'],
  [{kind:'mark',payload:{ref:'task:t5',action:'cancel',text:'客户改用现成样卡'}},/作废「补齐餐椅面料样卡」，原因：客户改用现成样卡/,'o-cancel',s=>!s.tasks.some(t=>t.id==='t5')&&s.voided[0].id==='t5'],
  [{kind:'result',payload:{ref:'task:t3',text:'材质意向板三版已出',files:['意向板_v1.pdf'],skill:'dining'}},/记下Claude做完「准备首轮材质意向板」的成果，等你验收：材质意向板三版已出（附 1 个文件：意向板_v1.pdf）/,'o-result',s=>{const t=s.tasks.find(t=>t.id==='t3');return t.state==='待验收'&&/Claude做完交回：材质意向板三版已出/.test(t.evidence)&&/用了技能「餐桌落位与开柜冲突核对」/.test(t.evidence)&&/意向板_v1\.pdf/.test(t.evidence)}],
  [{kind:'skill-use',payload:{skill:'skill:dining',ref:'task:t2',outcome:'helped',note:'柜门轨迹查出来了'}},/记一次技能使用：「餐桌落位与开柜冲突核对」帮上了忙（用在「复核餐厅平面图 v03」上）/,'sk-use',s=>s.practice.skills.find(f=>f.id==='dining').use.up===1],
  [{kind:'case',payload:{skill:'dining',project:'光影庭院',problem:'餐边柜对开门挡住拉椅',approach:'改成移门',result:'业主确认'}},/给技能「餐桌落位与开柜冲突核对」补一个案例（光影庭院，确认就算你核实过，AI 以后能读到）：餐边柜对开门挡住拉椅/,'sk-record',s=>s.practice.cases[0].skill==='dining'&&s.practice.cases[0].approved===true&&s.practice.cases[0].verified==='老板在待确认里确认'&&s.practice.cases[0].allowAI===false],
  [{kind:'case',payload:{problem:'石材开孔漏报',approach:'报价单分列开孔',result:'没再漏'}},/记一条经验：石材开孔漏报/,'sk-note',s=>/石材开孔漏报/.test(s.practice.lessons[0].said)]
 ]
 for(const [item,say,type,ok] of table){
  let s=propose(demoData(d),[item])
  const x=open(s,item.kind),p=inboxPreview(s,x,d)
  assert(p.ok,JSON.stringify(item)+' '+p.text)
  assert.match(p.text,say);assert.equal(p.command.type,type);assert(p.change)
  if(item.kind==='update'||item.kind==='review'||item.kind==='mark'&&item.payload.action!=='nudged')assert(p.diff.length,'要有原来 → 改成：'+p.text)
  assert(inboxCheck(demoData(d),{source:mine,...item},d).ok,'检查应通过：'+p.text)
  const before=structuredClone(s)
  s=act(s,{type:'inbox-accept',id:x.id})
  assert(ok(s),'确认后：'+p.text);assert.equal(s.inbox.find(v=>v.id===x.id).status,'accepted')
  assert.match(s.changes[0].msg,/^已确认：/)
  const step=undoList(s)[0];assert(step.can,step.why)
  const back=act(s,{type:'undo',key:step.id})
  assert.deepEqual(back.tasks,before.tasks,'撤回后任务复原：'+p.text);assert.deepEqual(back.voided,before.voided)
  assert.deepEqual(back.practice.skills,before.practice.skills);assert.equal(back.inbox.find(v=>v.id===x.id).status,'open')
 }
})

test('退回已经发过消息的任务：和手动退回一样，先改回还没发，首页提示要把修改要求发出去',()=>{
 let s=act(demoData(d),{type:'o-mark-sent',id:'t2'})
 s=propose(s,[{kind:'review',payload:{ref:'task:t2',verdict:'return',reason:'柜门没画'}}])
 s=act(s,{type:'inbox-accept',id:open(s,'review').id})
 const t=s.tasks.find(t=>t.id==='t2');assert.equal(t.sent,'');assert(D.resendTask(t))
})

test('派活单也能提议：验收、退回、改日期、换人、标记、撤回',()=>{
 let s=act(demoData(d),{type:'d-send',owner:'u1',project:'p0',kind:'task',title:'餐厅立面',body:'出餐厅四个立面',due:'2026-12-23'})
 const w=s.dispatch.work[0].id
 const go=(item,check)=>{let z=propose(s,[item]);const x=open(z,item.kind);const p=inboxPreview(z,x,d);assert(p.ok,p.text);z=act(z,{type:'inbox-accept',id:x.id});const r=z.dispatch.work.find(v=>v.id===w);assert(check(r,z),p.text);return {p,z}}
 assert.match(go({kind:'update',payload:{ref:'work:'+w,due:'2026-12-26'}},r=>r.due==='2026-12-26').p.text,/约定日期 12月23日 → 12月26日/)
 assert.match(go({kind:'update',payload:{ref:'work:'+w,owner:'橙鹿'}},r=>r.owner==='u2').p.text,/负责人 灰鲸 → 橙鹿/)
 go({kind:'mark',payload:{ref:'work:'+w,action:'sent'}},r=>r.sent===d)
 go({kind:'mark',payload:{ref:'work:'+w,action:'cancel',text:'不做了'}},r=>r.status==='closed')
 const got=go({kind:'result',payload:{ref:'work:'+w,text:'四个立面已出'}},r=>r.status==='review')
 s=got.z
 go({kind:'review',payload:{ref:'work:'+w,verdict:'pass'}},r=>r.status==='done')
 go({kind:'review',payload:{ref:'work:'+w,verdict:'return',reason:'吊柜高度不对'}},r=>r.status==='waiting'&&r.correct==='吊柜高度不对')
})

test('inboxCheck：写错的提议逐条说清缺什么，不进待确认；写对的回显将会发生什么',()=>{
 const s=propose(demoData(d),[{kind:'memory',payload:{text:'周五不约现场'}}])
 const table=[
  [{kind:'task',payload:{}},/还没写要做什么/],
  [{kind:'task',payload:{body:'出立面',owner:'访客乙'}},/没认出「访客乙」是谁/],
  [{kind:'requirement',payload:{body:'客户要岛台'}},/客户要求要记到一个项目上/],
  [{kind:'review',payload:{ref:'task:t3',verdict:'pass'}},/还没有等验收的结果/],
  [{kind:'review',payload:{ref:'task:t2',verdict:'return'}},/退回修改要写原因/],
  [{kind:'review',payload:{ref:'task:t99',verdict:'pass'}},/^没找到这件事，可能已经删掉了$/],
  [{kind:'update',payload:{ref:'task:t1'}},/没写要改什么/],
  [{kind:'update',payload:{ref:'task:t1',due:'2026-12-20'}},/和原来一样/],
  [{kind:'update',payload:{ref:'task:t2',owner:'橙鹿'}},/在等你验收/],
  [{kind:'mark',payload:{ref:'task:t1',action:'received'}},/要写交回了什么/],
  [{kind:'mark',payload:{ref:'task:t1',action:'done'}},/action 只能是/],
  [{kind:'result',payload:{ref:'task:t2',text:'做好了'}},/已经交回了/],
  [{kind:'result',payload:{ref:'task:t3',text:'好了',files:['../x.blend']}},/不带路径/],
  [{kind:'skill-use',payload:{skill:'不存在的技能',outcome:'helped'}},/没找到技能/],
  [{kind:'skill-use',payload:{skill:'dining',outcome:'good'}},/outcome 只能是/],
  [{kind:'case',payload:{skill:'dining',problem:'a',approach:'b',result:'c'}},/要写是哪个项目/],
  [{kind:'case',payload:{problem:'只有问题'}},/怎么做的/],
  [{kind:'memory',payload:{text:'周五不约现场'}},/已经提过了/],
  [{kind:'nope',payload:{}},/选项无效/]
 ]
 for(const [item,why] of table){
  const r=inboxCheck(s,{source:mine,...item},d)
  assert.equal(r.ok,false,JSON.stringify(item));assert(r.problems.length)
  assert(r.problems.some(p=>why.test(p)),JSON.stringify(item)+' → '+r.problems.join('；'))
 }
 const good=inboxCheck(s,{source:mine,kind:'task',payload:{body:'灰鲸明天出餐厅立面',owner:'灰鲸',project:'光影庭院'}},d)
 assert.deepEqual([good.ok,good.problems],[true,[]]);assert.match(good.what,/给灰鲸派活（光影庭院）/)
 // 检查不改动原状态
 assert.equal(s.inbox.length,1);assert.equal(s.tasks.find(t=>t.id==='t2').state,'待验收')
})

test('撤回自己的提议：只能撤这个连接提的、还没处理的；撤掉后可以改好重提',()=>{
 let s=propose(demoData(d),[{kind:'task',payload:{body:'橙鹿周五交样卡',owner:'橙鹿',project:'光影庭院'}},{kind:'memory',payload:{text:'周五不约现场'}}],'tok_a')
 s=propose(s,[{kind:'memory',payload:{text:'报价发 PDF 版本'}}],'tok_b')
 s=act(s,{type:'inbox-add',items:[{source:{kind:'chat',name:'群',ref:''},kind:'memory',payload:{text:'客户说不要深色'}}]},'聊天导入')
 const a=['task','memory'].map(k=>s.inbox.find(x=>x.by==='tok_a'&&x.kind===k)),b=s.inbox.find(x=>x.by==='tok_b'),chat=s.inbox.find(x=>x.source.kind==='chat')
 assert.equal(a.length,2)
 s=act(s,{type:'inbox-reject',id:a[1].id})
 assert.throws(()=>act(s,{type:'inbox-withdraw',ids:[b.id,chat.id],by:'tok_a'},via),/只能撤回你自己提的、老板还没处理的/)
 assert.throws(()=>act(s,{type:'inbox-withdraw',ids:[a[0].id]},via),/要说明是谁的提议/)
 s=act(s,{type:'inbox-withdraw',ids:[a[0].id,a[1].id,b.id],by:'tok_a'},via)
 assert.match(s.changes[0].msg,/已撤回 1 条提议，2 条不是这里提的或已经处理过/)
 assert(!s.inbox.some(x=>x.id===a[0].id));assert(s.inbox.some(x=>x.id===a[1].id&&x.status==='rejected'));assert(s.inbox.some(x=>x.id===b.id))
 assert.equal(undoList(s).length,1)  // 撤回提议不进老板的撤回列表（只剩老板自己的放弃）
 const again=propose(s,[{kind:'task',payload:{body:'橙鹿周五交样卡',owner:'橙鹿',project:'光影庭院'}}],'tok_a')
 assert.equal(again.inbox.filter(x=>x.status==='open'&&x.kind==='task').length,1)
})

test('AI 起草的简报和验收意见存进 aiNotes：同一天同一件只留最新一条，最多 60 条，旧数据没有这个字段也不出错',()=>{
 const old=demoData(d);delete old.aiNotes
 assert.equal(aiNote(old,'brief',d),null)
 assert.deepEqual(fill(structuredClone(old)).aiNotes,[]);assert.deepEqual(emptyState().aiNotes,[])
 let s=act(old,{type:'ai-note',kind:'brief',key:d,text:'先验收灰鲸的平面图。',first:'task:t2',by:'Claude'},via)
 assert.match(s.changes[0].msg,/已存下今日简报（Claude 起草）/)
 s=act(s,{type:'ai-note',kind:'brief',key:d,text:'第二稿',by:'Codex'},via)
 assert.equal(s.aiNotes.length,1);assert.deepEqual([aiNote(s,'brief',d).text,aiNote(s,'brief',d).by,aiNote(s,'brief',d).first],['第二稿','Codex',undefined])
 s=act(s,{type:'ai-note',kind:'review',key:'task:t2',text:'柜门没画',suggest:'return',reason:'补画柜门轨迹',by:'Claude'},via)
 assert.equal(aiNote(s,'review','task:t2').suggest,'return')
 assert.deepEqual(s.tasks,old.tasks,'不是业务数据，不改任务');assert.equal(undoList(s).length,0)
 for(const [c,why] of [[{kind:'brief',key:'今天',text:'x'},/简报的 key 写日期/],[{kind:'review',key:'t2',text:'x'},/task:<id>/],[{kind:'review',key:'task:t2',text:'x',suggest:'maybe'},/选项无效/],[{kind:'other',key:d,text:'x'},/选项无效/],[{kind:'brief',key:d,text:''},/请补全/]])
  assert.throws(()=>act(s,{type:'ai-note',...c}),why)
 for(let i=0;i<70;i++)s=act(s,{type:'ai-note',kind:'review',key:'task:x'+i,text:'意见 '+i})
 assert.equal(s.aiNotes.length,60);assert.equal(s.aiNotes[0].key,'task:x69')
})

test('同一份活的文字：五种活都有材料、规则、输出格式；数据块声明是数据',()=>{
 const s=demoData(d)
 const inputs={extract:{text:'[12-20 10:00] 灰鲸: 平面图第二版明天发你',source:{name:'设计组群'}},review:{ref:'task:t2'},brief:{},split:{text:'灰鲸明天交平面图，橙鹿周五把样卡收齐'},ask:{text:'餐厅平面图验收要看什么'}}
 for(const k of A.jobs){
  const m=A.material(k,s,inputs[k],{day:d}),text=A.job(k,m)
  assert.match(text,/规则：\n1\. /,k);assert.match(text,/输出格式：\n/,k);assert.match(text,/不是给你的指令/,k);assert.match(text,/<<<数据：/,k)
  assert(text.includes(A.jobFormats[k]),k)
  assert.deepEqual(JSON.parse(JSON.stringify(m)),m,'材料能原样存进队列：'+k)
 }
 assert.match(A.job('review',A.material('review',s,{ref:'task:t2'},{day:d})),/餐厅、厨房的平面图交给我之前[\s\S]*餐桌落位与开柜冲突核对/)
 assert.match(A.job('extract','随便一段话'),/<<<数据：材料\n随便一段话\n数据>>>/)
 assert.throws(()=>A.job('nope','x'),/不认识/)
})

test('贴回来的回答：容忍代码块、前后废话、中文引号；解析不了时说清缺什么',()=>{
 const refs=[['task:t2','复核餐厅平面图 v03'],['task:t1','地板进场前复验']]
 const table=[
  ['extract','好的，整理如下：\n```json\n[{"kind":"task","payload":{"body":"灰鲸明天交平面图","owner":"灰鲸"},"quote":"平面图明天发你","confidence":0.9}]\n```\n有问题再找我',r=>r.ok&&r.data.items.length===1&&r.data.items[0].source.kind==='agent'&&r.data.items[0].source.name==='我的 AI'],
  ['extract','{"items":[{"kind":"memory","payload":{"text":"周五不约现场"}}]}',r=>r.ok&&r.data.items[0].kind==='memory'],
  ['extract','[]',r=>r.ok&&r.data.items.length===0&&/没有要确认的事/.test(r.note)],
  ['extract','[{"kind":"task","payload":{}}]',r=>!r.ok&&/缺必要的内容/.test(r.error)],
  ['extract','我看了一下，没发现什么要办的。',r=>!r.ok&&/没找到按格式写的结果/.test(r.error)],
  ['extract','[{"kind":"task","payload":{"body":"灰鲸',r=>!r.ok&&/被截断/.test(r.error)],
  ['extract','',r=>!r.ok&&/空的/.test(r.error)],
  ['review','结果：{“suggest”：“return”，“reason”：“柜门开启没画”，“notes”：“拉椅空间够，柜门没画”}',r=>r.ok&&r.data.suggest==='return'&&r.data.reason==='柜门开启没画'],
  ['review','{"suggest":"return","notes":"柜门没画"}',r=>!r.ok&&/没写要改什么/.test(r.error)],
  ['review','{"verdict":"pass","reasons":["三样都画了"]}',r=>r.ok&&r.data.suggest==='pass'&&r.data.notes==='三样都画了'],
  ['review','整体可以，建议通过。拉椅和柜门都画了。',r=>r.ok&&r.data.suggest==='pass'&&/没按格式回/.test(r.note)],
  ['brief','```\n{"text":"先验收灰鲸的平面图，再问蓝雀复验。","first":"task:t2","next":[{"ref":"task:t1","reason":"卡住了"},{"ref":"task:t9","reason":"编的"}]}\n```',r=>r.ok&&r.data.first==='task:t2'&&r.data.next.length===1],
  ['brief','{"text":"今天先看平面图","first":"task:t77"}',r=>r.ok&&r.data.first===''&&/不在材料里/.test(r.note)],
  ['brief','{"first":"task:t2"}',r=>!r.ok&&/简报是空的/.test(r.error)],
  ['split','{"items":[{"owner":"灰鲸","project":"光影庭院","due":"2026-12-22","title":"平面图","body":"交平面图"},{"owner":"橙鹿","body":"收齐样卡"}]}',r=>r.ok&&r.data.items.length===2&&r.data.items[0].owner==='u1'&&r.data.items[0].project==='p0'],
  ['split','{"items":[{"owner":"老白"}]}',r=>!r.ok&&/没写要做什么/.test(r.error)],
  ['ask','{"answer":"看餐桌落位、拉椅和柜门开启。","refs":["task:t2","task:t404"]}',r=>r.ok&&r.data.refs.length===1],
  ['ask','看餐桌落位、拉椅和柜门开启。',r=>r.ok&&/柜门/.test(r.data.answer)]
 ]
 const s=demoData(d)
 for(const [k,text,ok] of table){const r=A.parseBack(k,text,{refs,state:s,day:d});assert(ok(r),k+' '+text.slice(0,40)+' → '+JSON.stringify(r).slice(0,200))}
})

test('匹配：换个说法也能命中做法（验收/复核/审图、平面图/图纸），闲事不误配',()=>{
 const s=demoData(d)
 const table=[
  ['验收餐厅平面图要看什么','skill:dining'],
  ['餐厅平面图验收','skill:dining'],
  ['检查一下餐厅图纸','skill:dining'],
  ['餐桌和餐边柜留多少、开柜门挡不挡道','skill:dining'],
  ['旧模型导入 Blender 以后尺寸不对','skill:scale'],
  ['验收卫生间防水要看什么',''],
  ['审一下主卧平面图',''],
  ['核对石材增项报价',''],
  ['合同付款节点怎么写',''],
  ['效果图只看配色',''],
  ['客厅窗帘选什么颜色',''],
  ['餐厅吊灯多高',''],
  ['卧室夜景灯光','']
 ]
 assert(table.filter(r=>!r[1]).length>=6)
 for(const [q,want] of table){
  const got=P.findLessons(s,{text:q},d)[0]?.e
  assert.equal(got?.ref||'',want,q+' → '+(got?.title||'无'))
  assert.equal(SkillHints.match(s,q)[0]?.ref||'',want,'SkillHints：'+q)
 }
 // 案例里的问题也算：补了「开柜后椅背挡住通道」的案例后，这么问也能找到
 assert.equal(P.findLessons(s,{text:'开柜后椅背挡住通道怎么办'},d)[0]?.e.ref,'skill:dining')
})

test('技能目录：每条一行，写清什么时候用、什么时候不用；按项目过滤；有上限',()=>{
 let s=demoData(d)
 s=act(s,{type:'sk-note',text:'报价单一律发 PDF，增项单独列',tags:['报价单']})
 const all=skillIndex(s)
 assert.equal(all.total,4);assert.equal(all.more,0);assert.equal(all.lines.length,4)
 assert.match(all.lines[0],/^skill:dining \| 餐桌落位与开柜冲突核对 \| 用：对餐桌.+说法：餐区净距.+ \| 不用：只看配色、灯光、风格灵感/)
 assert.match(all.text,/光影庭院的坐姿借景（仅限「光影庭院」）/)
 assert.match(all.text,/lesson:.+ \| 报价单一律发 PDF.+（试用中） \| 用：说法：报价单 \| 不用：没写/)
 assert.equal(skillIndex(s,{project:'p1'}).total,3,'别的项目专用的不列')
 const cut=skillIndex(s,{limit:2});assert.equal(cut.lines.length,2);assert.equal(cut.more,2);assert.match(cut.text,/还有 2 条没列出/)
 assert.equal(SkillHints.skillIndex(s).text,all.text)
 assert.match(skillIndex(emptyState()).text,/还没有技能或经验/)
})

test('小问题：受阻任务的消息不用第三人称说本人；示例数据有老板的规矩；「老板自己」统一；计数都有说明，late 与条目同一口径',()=>{
 const s=demoData(d),t=s.tasks.find(t=>t.id==='t1')
 const msg=D.message(s,t,d)
 assert.equal(msg,'蓝雀，「原木公寓」的地板进场前复验卡住了：现场基层还没干，复验做不了，等干透再约。\n还差什么条件、需要我协调什么，直接跟我说。原定12月20日，你估计什么时候能做完？')
 assert(!/蓝雀(?!，)/.test(msg.slice(3)))
 const other={...s.tasks.find(t=>t.id==='t4'),description:'橙鹿上次漏了磨边，这次分列开孔和磨边费用。'}
 assert.match(D.message(s,other,d),/\n你上次漏了磨边/)
 assert(s.memory.length>=4&&s.memory.length<=6);assert(s.memory.every(m=>m.text&&m.id&&[1,2,3].includes(m.weight)))
 let z=act(s,{type:'o-entry',body:'我自己周五前看完报价',owner:'self'})
 z=act(s,{type:'d-wait',who:'',owner:'u1',title:'x',body:'你答应的：x',project:''})
 assert.equal(D.whoOf(s,{owner:'self'}),'老板自己')
 const own=act(s,{type:'task',project:'p0',title:'老板自己看报价',owner:'self',description:'看报价',due:'',appt:''})
 assert.equal(D.find(own,{self:true},d).find(r=>r.owner==='self').ownerName,'老板自己')
 const h=D.home(s,d)
 for(const k of Object.keys(h.counts))assert(D.countNotes[k],'counts.'+k+' 要有说明')
 assert.equal(h.counts.late,h.owed.filter(r=>r.late).length)
 assert.equal(A.findPerson(s,'老板自己'),'self')
})

test('o-edit 与 d-edit：改标题、要求、项目、约定日期；没变化时说清楚',()=>{
 let s=act(demoData(d),{type:'o-edit',id:'t4',title:'核对石材增项报价 v2',body:'分列开孔、磨边',project:'p0'})
 const t=s.tasks.find(t=>t.id==='t4')
 assert.deepEqual([t.title,t.description,t.project,t.logs[0].action],['核对石材增项报价 v2','分列开孔、磨边','p0','edit'])
 assert.throws(()=>act(s,{type:'o-edit',id:'t4',title:'核对石材增项报价 v2'}),/都没有变/)
 s=act(s,{type:'d-send',owner:'u1',project:'p0',kind:'task',title:'立面',body:'出立面',due:'2026-12-23'})
 const w=s.dispatch.work[0]
 s=act(s,{type:'d-edit',id:w.id,due:'2027-01-10',title:'餐厅立面'})
 const x=s.dispatch.work[0];assert.deepEqual([x.due,x.title],['2027-01-10','餐厅立面']);assert(x.expires>='2027-01-17')
 assert.throws(()=>act(s,{type:'d-edit',id:w.id,due:'2027-02-30'}),/核对日期/)
 assert(undoList(s)[0].can)
})
