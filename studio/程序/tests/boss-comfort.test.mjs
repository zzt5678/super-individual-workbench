// Small things a boss trips over: being told something that is not so, a file that nobody takes, a to-do that cannot wait.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import vm from 'node:vm'
import {demoData,emptyState,change} from '../src/domain.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {Owner} from '../src/owner.mjs'
import {OwnerDay} from '../src/owner-day.mjs'
import {openStore} from '../src/store.mjs'
import {createPacks} from '../src/brain/packs.mjs'
import {contextBlock,sections} from '../src/brain/prompt.mjs'
let n=0;const act=(s,c,d)=>change(s,c,d,'t'+ ++n)
test('按时看的是交回那天，不是老板验收那天',()=>{
 let s=act(emptyState(),{type:'staff',name:'周敏',role:'采购'},'2026-12-10');const who=s.people[0].id
 s=act(s,{type:'o-project',name:'春节礼盒'},'2026-12-10');const project=s.projects[0].id
 const job=(due,back,seen)=>{
  s=act(s,{type:'o-entry',owner:who,project,title:'比价',body:'三家比价',due},'2026-12-10');const id=s.tasks[0].id
  s=act(s,{type:'o-mark-sent',id},'2026-12-10');s=act(s,{type:'o-result',id,body:'做完了'},back);s=act(s,{type:'o-approve',id},seen)
 }
 job('2026-12-20','2026-12-18','2026-12-23');let v=Dispatch.overview(s,who,'2026-12-24');assert.equal(v.dated.length,1);assert.equal(v.onTime.length,1,'18 号交回、23 号才验收，算按时')
 job('2026-12-20','2026-12-22','2026-12-23');v=Dispatch.overview(s,who,'2026-12-24');assert.equal(v.dated.length,2);assert.equal(v.onTime.length,1,'22 号才交，算晚')
 // Sent back once: the day of the last hand-in counts.
 s=act(s,{type:'d-send',owner:who,kind:'task',title:'打样',body:'寄样盒',due:'2026-12-20'},'2026-12-10');const id=s.dispatch.work[0].id
 assert.equal(Dispatch.overview(s,who,'2026-12-24').onTime.length,1);assert(id)
 // Handed in on the page the task was sent with.
 s=act(s,{type:'o-entry',owner:who,project,title:'量尺寸',body:'量三个柜子',due:'2026-12-20'},'2026-12-10');const task=s.tasks[0].id;s=act(s,{type:'d-send',owner:who,kind:'task',title:'量尺寸',body:'量三个柜子',due:'2026-12-20',task},'2026-12-10')
 s=act(s,{type:'d-record',id:s.dispatch.work[0].id,text:'量好了'},'2026-12-18');s=act(s,{type:'d-accept',id:s.dispatch.work.find(w=>w.task===task).id},'2026-12-23');v=Dispatch.overview(s,who,'2026-12-24');assert.equal(v.dated.length,3);assert.equal(v.onTime.length,2)
})
test('自己的待办能挪日期：原来那条收起，写的话不变，不算办完',()=>{
 const d='2026-12-26';let s=act(emptyState(),{type:'o-entry',owner:'self',body:'给房东回电话',due:d},d);const id=Owner.summary(s,d).todos[0].id
 const src=readFileSync(new URL('../src/owner-day.js',import.meta.url),'utf8'),ctx={Owner,d,s,notice(){}};vm.createContext(ctx);vm.runInContext(src.slice(src.indexOf(' function moved('),src.indexOf(' function dateBox('))+';globalThis.moved=moved',ctx)
 s=act(s,ctx.moved(id,'2026-12-27'),d);const l=Owner.summary(s,d).todos;assert.equal(l.length,1);assert.equal(l[0].body,'给房东回电话');assert.equal(l[0].due,'2026-12-27');assert.equal(s.changes[0].msg,'改到 12月27日')
 const x=OwnerDay.collect(s,d);assert.equal(x.doneToday.length,0);assert.equal(x.resolved.length,0);assert.equal(ctx.moved('没有这条','2026-12-27'),null)
})
test('装了行业包，公司还是空的：首页照样给示例，助手知道该问什么',t=>{
 const dir=mkdtempSync(join(tmpdir(),'comfort-')),store=openStore(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})})
 const d='2026-12-26',packs=createPacks({store});packs.install('private','food',{actor:'owner',on:d});let s=store.get('private',d);assert(s.practice.lessons.length>5)
 assert.equal(OwnerDay.collect(s,d).empty,true)
 const asks=packs.active('private').profileQuestions,out=()=>contextBlock({state:s,day:d,now:new Date('2026-12-26T02:00:00Z'),zone:'Asia/Shanghai',terms:{},asks}).text;assert.match(out(),/还不了解这家公司/);assert.match(out(),/谁验货/)
 s=act(s,{type:'c-profile',set:{about:'开火锅店，两家'}},d);assert.doesNotMatch(out(),/还不了解这家公司/)
 s=act(s,{type:'c-event',title:'盘点',on:d},d);assert.equal(OwnerDay.collect(s,d).empty,false)
})
test('公司自己的做法和资料，一开工就看得见名字；自己的排在行业包前面',()=>{
 const d='2026-12-26';let s=act(emptyState(),{type:'o-project',name:'春节礼盒'},d);assert.equal(Object.keys(sections({state:s,day:d})).some(k=>/做法|资料/.test(k)),false)
 s=act(s,{type:'sk-note',title:'大客户团购报价',text:'先查欠款再报价',when:'客户一次订几百盒',do:['先查欠款']},d)
 s=act(s,{type:'asset',project:s.projects[0].id,kind:'材料',title:'春节礼盒价目',room:'',ver:'01',body:'168 元一盒',avoid:'只管今年',rights:'内部复用',path:'',file:''},d)
 const v=sections({state:s,day:d}),of=w=>v[Object.keys(v).find(k=>k.includes(w))]
 assert.match(of('公司自己的做法'),/^- 大客户团购报价：客户一次订几百盒$/m);assert.equal(of('公司的资料'),'春节礼盒价目');assert.doesNotMatch(JSON.stringify(v),/168/,'只列名字，内容要用时再读')
 for(let i=0;i<30;i++)s=act(s,{type:'asset',project:s.projects[0].id,kind:'材料',title:'第'+i+'份',room:'',ver:'01',body:'x',avoid:'x',rights:'内部复用',path:'',file:''},d)
 const old=s.assets[0].id;s=act(s,{type:'asset',project:s.projects[0].id,kind:'材料',title:'最新价目',room:'',ver:'02',body:'x',avoid:'x',rights:'内部复用',path:'',file:'',prev:old},d);const names=sections({state:s,day:d})[Object.keys(v).find(k=>k.includes('公司的资料'))]
 assert.match(names,/^最新价目、第28份/,'新的在前，被新版本换掉的不再列');assert.match(names,/等 31 份$/)
 for(let i=0;i<40;i++)s=act(s,{type:'sk-note',title:'做法'+i,text:'第'+i+'条做法怎么做',when:'',do:['做'+i]},d)
 assert.match(sections({state:s,day:d})[Object.keys(v).find(k=>k.includes('做法'))],/另外还有 11 条/)
})
test('没有一键复制的浏览器（手机走店里的网）也能复制，复制完焦点还回去',async()=>{
 const src=readFileSync(new URL('../src/shell.js',import.meta.url),'utf8'),cut=src.slice(src.indexOf('function plainCopy('),src.indexOf('async function copyText('))
 const run=async({clip,works,stolen=false})=>{
  const log=[],box={append(x){log.push('放进'+box.name);box.held=x},name:'弹窗'},body={append(){log.push('放进页面')}},back={focus(){log.push('还回焦点')}}
  const field={setAttribute(){},focus(){if(!stolen)ctx.document.activeElement=field},select(){log.push('选中')},setSelectionRange(a,b){log.push(a+'-'+b)},remove(){log.push('拿走')}}
  const ctx={navigator:{clipboard:clip},document:{createElement:()=>field,activeElement:back,body,querySelectorAll:()=>[box],execCommand:c=>{log.push(c);return works}}};vm.createContext(ctx);vm.runInContext(cut+';globalThis.go=toClipboard',ctx)
  return {ok:await ctx.go('价格 168'),log,field}
 }
 let r=await run({clip:undefined,works:true});assert.equal(r.ok,true);assert.equal(r.field.value,'价格 168');assert.deepEqual(r.log,['放进弹窗','选中','0-6','copy','拿走','还回焦点'])
 r=await run({clip:undefined,works:true,stolen:true});assert.equal(r.ok,false,'焦点被别处抢走，复制的就不是这一段');assert.ok(!r.log.includes('copy'));assert.match(readFileSync(new URL('../src/assistant.js',import.meta.url),'utf8'),/'dialog,#toast,#toastNote,\.copyAside'/)
 r=await run({clip:{writeText:async()=>{throw Error('denied')}},works:false});assert.equal(r.ok,false,'真复制不了就照实说');r=await run({clip:{writeText:async()=>{}},works:false});assert.equal(r.ok,true);assert.deepEqual(r.log,[])
})
