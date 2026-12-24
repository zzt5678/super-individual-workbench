// 上手引导（onboarding.js）的纯函数、演示页导览的文案，以及 examples/ 里的行业经验模板。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {emptyState,demoData} from '../src/domain.mjs'
import {Practice} from '../src/practice.mjs'
import {build} from '../build.mjs'
const d='2026-12-20'
const source=readFileSync(new URL('../src/onboarding.js',import.meta.url),'utf8')
// Loads the file the way the build does (one plain script), with no page around it.
function load(){
 const document={addEventListener(){}}
 return new Function('document','localStorage',source+'\nreturn Onboarding')(document,undefined)
}
const O=load()
const own={space:'private',showcase:false}
const withPeople=(...names)=>({...emptyState(),people:names.map((name,i)=>({id:'u'+i,name,role:'主案',left:false}))})

test('空库：只有什么都还没有时才算空；离岗的人、已处理的待确认不算',()=>{
 for(const [label,st,want] of [
  ['全新空间',emptyState(),true],
  ['没有快照',null,false],
  ['有项目',{...emptyState(),projects:[{id:'p1'}]},false],
  ['有在岗同事',withPeople('周然'),false],
  ['只有离岗同事',{...emptyState(),people:[{id:'u1',name:'周然',left:'2026-12-01'}]},true],
  ['有事项',{...emptyState(),tasks:[{id:'t1'}]},false],
  ['有资料',{...emptyState(),assets:[{id:'a1'}]},false],
  ['有派活',{...emptyState(),dispatch:{work:[{id:'w1'}]}},false],
  ['有随手记',{...emptyState(),office:{jots:[{id:'j1'}]}},false],
  ['有待确认',{...emptyState(),inbox:[{id:'i1',status:'open'}]},false],
  ['待确认都处理过',{...emptyState(),inbox:[{id:'i1',status:'rejected'}]},true],
  ['有经验',{...emptyState(),practice:{lessons:[{id:'l1'}]}},false],
  ['示例数据',demoData(d),false],
 ])assert.equal(O.isEmpty(st),want,label)
})

test('什么时候出现四步引导：只在我的设计所；空库或走到一半时出现，走完或跳过就不再出现',()=>{
 const empty=emptyState(),full=withPeople('周然')
 for(const [label,st,flags,ctx,want] of [
  ['空库第一次打开',empty,null,own,true],
  ['示例数据不出现',empty,null,{space:'demo',showcase:false},false],
  ['演示页不出现',empty,null,{space:'private',showcase:true},false],
  ['已有记录、没开始过',full,null,own,false],
  ['走到一半（已加了同事）',full,{started:true,step:2},own,true],
  ['走完了',empty,{started:true,finished:true},own,false],
  ['跳过了',empty,{started:true,skipped:true},own,false],
  ['存的进度坏了按没开始算',empty,'乱码',own,true],
 ])assert.equal(O.eligible(st,flags,ctx),want,label)
})

test('进度清洗：步号只认 0–3，已完成的步去重，未知字段丢掉',()=>{
 assert.deepEqual(O.clean({started:true,step:9,done:[0,0,2,7,'x'],extra:1,finished:'yes'}),{started:true,step:0,done:[0,2],finished:false,skipped:false,nextHidden:false})
 assert.deepEqual(O.clean({step:3,done:[3]}),{started:false,step:3,done:[3],finished:false,skipped:false,nextHidden:false})
 assert.deepEqual(O.clean(undefined),{started:false,step:0,done:[],finished:false,skipped:false,nextHidden:false})
})

test('四步的内容：有聊天导入时第三步是放聊天记录，没有时是交代第一件事；第四步按页面在哪里说清楚',()=>{
 for(const [ctx,third,ai] of [
  [{chat:true,ai:'here'},'chat',/处理工作台.*内置 AI/],
  [{chat:false,ai:'here'},'first',/自己订阅的 AI/],
  [{chat:false,ai:'offline'},'first',/单文件版本.*复制给 AI/],
  [{chat:true,ai:'remote'},'chat',/所里那台电脑上设置/],
 ]){
  const steps=O.plan(ctx)
  assert.deepEqual(steps.map(x=>x.id),['firm','mates',third,'ai'])
  assert.match(steps[3].after,ai)
  for(const x of steps){assert(x.title&&x.after,'每一步都写明之后能做什么');assert.doesNotMatch(x.title+x.after,/台账|工作站|JSON|token|回环|未接入|!|！/)}
 }
})

test('接下来试试：三件事按记录判断做没做过；走完引导才出现，三件都做过或收起后消失',()=>{
 const tpl={id:'l1',status:'试用',source:{kind:'template',ref:'dining@1'}},mine={id:'l2',status:'试用',source:{kind:'boss'}},off={...mine,id:'l3',status:'停用'}
 for(const [label,st,want] of [
  ['什么都没做',emptyState(),[false,false,false]],
  ['交代过（任务）',{...emptyState(),tasks:[{id:'t1'}]},[true,false,false]],
  ['交代过（派活）',{...emptyState(),dispatch:{work:[{id:'w1'}]}},[true,false,false]],
  ['只记了随手记也算',{...emptyState(),office:{jots:[{id:'j1'}]}},[true,false,false]],
  ['采用了模板',{...emptyState(),practice:{lessons:[tpl]}},[false,false,true]],
  ['自己记了经验',{...emptyState(),practice:{lessons:[mine]}},[false,true,false]],
  ['停用的经验不算',{...emptyState(),practice:{lessons:[off]}},[false,false,false]],
 ])assert.deepEqual(O.nextItems(st).map(x=>x.done),want,label)
 assert.deepEqual(O.nextItems(emptyState()).map(x=>x.act),['oEntry','slNote','nav:9'])
 const all={...emptyState(),tasks:[{id:'t1'}],practice:{lessons:[tpl,mine]}}
 for(const [label,st,flags,ctx,want] of [
  ['刚走完',emptyState(),{finished:true},own,true],
  ['没走完',emptyState(),{started:true},own,false],
  ['跳过了引导',emptyState(),{skipped:true},own,false],
  ['收起了',emptyState(),{finished:true,nextHidden:true},own,false],
  ['三件都做过',all,{finished:true},own,false],
  ['示例数据',emptyState(),{finished:true},{space:'demo'},false],
 ])assert.equal(O.nextVisible(st,flags,ctx),want,label)
})

test('构建：Onboarding 在所内版与单文件版里，导览步骤只进演示版；演示版文案不讲实现细节',()=>{
 const script=html=>{const i=html.indexOf('<script>'),j=html.lastIndexOf('</script>');return html.slice(i+8,j)}
 for(const served of [true,false]){
  const code=script(build(served))
  assert.match(code,/^const Onboarding=/m)
  assert.doesNotMatch(code,/^function showcaseTour\(/m)
  assert.match(code,/Settings\.register\(\{id:'start',title:'上手引导',order:15,/)
 }
 const demoDir=fileURLToPath(new URL('../../演示配图',import.meta.url))
 if(existsSync(demoDir+'/p0.webp')){
  const code=script(build(false,demoDir))
  for(const name of ['showcaseTour','showcaseFirstRun','showcaseGuide'])assert.match(code,new RegExp('^function '+name+'\\(','m'))
 }
 const show=readFileSync(new URL('../src/showcase.js',import.meta.url),'utf8')
 const copy=[...show.slice(0,show.indexOf('function previewReceipt')).matchAll(/'([^'\n]*[\u4e00-\u9fff][^'\n]*)'/g)].map(m=>m[1]).join('\n')
 assert.match(copy,/谁还欠我东西/);assert.match(copy,/待确认/)
 assert.doesNotMatch(copy,/台账|工作站|空间|JSON|localStorage|token|标签页|虚构数据/)
})

// FLY-12：行业经验模板。产品里的那份在 src/starter.mjs（IndustryLessons），examples/ 里是同一份的样例文件（lessons.test.mjs 核对两者一致）。
test('行业经验模板：至少 12 条，结构与经验一致，能被经验的整形函数原样接收，不含真实公司与法规条文编号',()=>{
 const list=JSON.parse(readFileSync(new URL('../examples/行业经验模板.json',import.meta.url),'utf8'))
 assert(Array.isArray(list)&&list.length>=12,'至少 12 条')
 const ids=new Set(),titles=new Set()
 const need=['量房','报价','材料','验收','交付','客户']
 for(const t of list){
  assert.match(t.id,/^[a-z][a-z0-9-]{2,39}$/,t.id)
  assert(!ids.has(t.id),'id 重复 '+t.id);ids.add(t.id)
  assert(!titles.has(t.title),'标题重复 '+t.title);titles.add(t.title)
  assert(Practice.lessonKinds.includes(t.kind),t.id+' 的 kind 不在经验类型里')
  assert(t.title.length<=56&&t.when.length<=350&&t.text.length<=600,t.id+' 超长')
  for(const k of ['do','dont','checklist']){
   assert(Array.isArray(t[k])&&t[k].length>=1&&t[k].length<=(k==='checklist'?20:12),t.id+' '+k)
   for(const line of t[k])assert(typeof line==='string'&&line.length>=2&&line.length<=(k==='checklist'?200:300),t.id+' '+k+'：'+line)
  }
  const shaped=Practice.shape(t)
  for(const k of ['kind','title','when','do','dont','checklist'])assert.deepEqual(shaped[k],t[k],t.id+' 经过整形后 '+k+' 变了')
  const all=JSON.stringify(t)
  assert.doesNotMatch(all,/GB\s?\d|JGJ|第[一二三四五六七八九十\d]+条|有限公司|集团|！|!/,t.id+' 含法规编号、公司名或感叹号')
 }
 for(const w of need)assert(list.some(t=>(t.title+t.when+(t.tags||[]).join('')).includes(w)),'缺少「'+w+'」相关的模板')
})
