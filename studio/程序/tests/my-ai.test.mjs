// 老板自己接入的 AI 在页面上：待处理的清单、谁起草的署名、待确认里改已有事的卡片。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {demoData} from '../src/domain.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {Owner} from '../src/owner.mjs'
const d='2026-12-20'
const src=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const h=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
test('没有等着处理的事时，用公司自己的叫法说员工',()=>{
 const c=load({deskSay:t=>String(t).replaceAll('员工','老师')});assert.match(c.MyAI.listHTML(),/老师交回了东西/);assert.match(load().MyAI.listHTML(),/员工交回了东西/)
})
function load(extra={}){
 const store=new Map()
 const ctx={h,ic:()=>'',s:demoData(d),d,served:false,showcase:false,Dispatch,Owner,console,setTimeout,
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))},
  document:{addEventListener(){},getElementById:()=>null,querySelector:()=>null},...extra}
 vm.createContext(ctx)
 vm.runInContext(src('my-ai.js')+'\n;globalThis.MyAI=MyAI',ctx)
 return ctx
}
const queued=(q,extra={})=>load({served:true,api:async()=>q,...extra})
test('待处理：清单写清是什么、谁在处理、从哪来；文字转义；没有能领活的连接时指去建一个',async()=>{
 const evil='<b>x</b>',calls=[]
 const q={jobs:[{id:'review:task:t2',kind:'review',title:evil,size:300,taken:{by:'我的 Claude',until:'2026-12-20T08:15:00Z'}},{id:'file:群聊.txt',kind:'file',title:'群聊.txt',size:2048},{id:'watch:5',kind:'file',title:'读新内容',source:'所里聊天/设计组.txt'}],counts:{total:3},lastRun:{at:'2026-12-20T08:00:00Z',by:'我的 Claude'},hasProcessToken:false}
 const c=load({served:true,api:async p=>{calls.push(p);return q}})
 assert.equal(c.MyAI.connected(),null,'没读过清单时不下结论');assert.equal(c.MyAI.count(),0)
 await c.MyAI.queue(true);await c.MyAI.queue()
 assert.deepEqual(calls,['queue'],'刚读过就不再读')
 assert.equal(c.MyAI.connected(),false);assert.equal(c.MyAI.count(),3)
 const list=c.MyAI.listHTML()
 assert(!list.includes(evil)&&list.includes(h(evil)))
 assert.match(list,/处理中 · 我的 Claude/);assert.match(list,/去建一个/);assert.match(list,/上次处理：我的 Claude/);assert.match(list,/来源：所里聊天\/设计组\.txt/);assert.match(list,/聊天记录文件夹/);assert.match(list,/「处理工作台」/)
 // The list is for looking: the connected AI takes and hands back by itself, nothing is pasted here.
 assert.doesNotMatch(list,/data-my="(?:take|back|copy)/);assert.doesNotMatch(list,/贴回|粘贴/)
 const on=queued({...q,hasProcessToken:true});await on.MyAI.queue(true)
 assert.equal(on.MyAI.connected(),true);assert.doesNotMatch(on.MyAI.listHTML(),/去建一个/)
 const off=load();assert.equal(await off.MyAI.queue(true),null);assert.equal(off.MyAI.connected(),null,'离线页没有待处理')
})
test('去建一个：打开「接入我自己的 AI」；复制的就是那一句话',async()=>{
 const opened=[],copied=[],c=load({Settings:{open:id=>opened.push(id)},closeDialog(){},copyText:t=>copied.push(t)})
 await c.MyAI._act('connect');await c.MyAI._act('say')
 assert.deepEqual(opened,['connect']);assert.deepEqual(copied,['处理工作台'])
})
test('起草的署名：谁写的、什么时候；同一件事有几条时用最新的一条',()=>{
 const c=load()
 c.s={...c.s,aiNotes:[{kind:'review',key:'task:t2',text:'旧的',at:'2026-12-19T08:00:00Z',by:'我的 Claude'},{kind:'review',key:'task:t2',text:'新的',at:'2026-12-20T09:30:00Z',by:'助手'}]}
 assert.equal(c.MyAI.note('review','task:t2').text,'新的');assert.equal(c.MyAI.note('review','task:没有'),null)
 assert.match(c.MyAI.byline(c.MyAI.note('review','task:t2')),/^助手 起草 · /)
 assert.match(c.MyAI.when(new Date().toISOString()),/^今天 \d\d:\d\d$/)
})
function loadInbox(s){
 const ctx={h,ic:()=>'',s,d,Dispatch,Owner,document:{addEventListener(){}},console}
 vm.createContext(ctx)
 vm.runInContext(src('inbox-ui.js')+'\n;globalThis.inboxChange=inboxChange;globalThis.inboxChangeHTML=inboxChangeHTML;globalThis.inboxNewKinds=inboxNewKinds',ctx)
 return ctx
}
test('待确认里改已有事的卡片：将会发生什么、原来 → 改成、成果文件；找不到的事照实说',()=>{
 const s=demoData(d),c=loadInbox(s)
 const x=(kind,payload)=>({kind,payload,source:{kind:'agent',name:'我的 Claude'}})
 const rows=[
  [x('review',{ref:'task:t2',verdict:'return',reason:'餐边柜开门挡道'}),/退回修改「复核餐厅平面图 v03」/,[['状态','待验收','退回修改'],['退回原因','','餐边柜开门挡道']]],
  [x('review',{ref:'task:t2',verdict:'pass'}),/验收通过/,[['状态','待验收','验收通过']]],
  [x('update',{ref:'task:t2',due:'2026-12-25',owner:'u2'}),/^改「复核餐厅平面图 v03」/,[['截止日','12月20日','12月25日'],['负责人','灰鲸','橙鹿']]],
  [x('mark',{ref:'task:t2',action:'cancel'}),/作废/,[['状态','待验收','作废（可以在「已作废」里恢复）']]],
  [x('mark',{ref:'task:t2',action:'received',text:'已改好'}),/对方交回的内容/,null],
  [x('result',{ref:'t2',text:'按 90 公分重排了餐边柜',files:['平面图-v04.pdf','../偷看.txt']}),/我的 AI 做完了/,[['状态','待验收','交回，等你验收'],['成果说明','','按 90 公分重排了餐边柜']]],
  [x('skill-use',{skill:'dining',outcome:'partly',note:'开门尺寸要再核'}),/餐桌落位与开柜冲突核对/,[['效果','','帮上一部分'],['备注','','开门尺寸要再核']]],
  [x('case',{problem:'柜门挡道',approach:'留 90',result:'客户满意'}),/记一条经验/,null],
 ]
 for(const [item,what,want] of rows){
  const r=c.inboxChange(s,item)
  assert.match(r.what,what,item.kind)
  if(want)assert.deepEqual(JSON.parse(JSON.stringify(r.rows.map(v=>[v.label,v.from,v.to]))),want,item.kind)
  assert.equal(r.missing,'',item.kind)
 }
 const res=c.inboxChange(s,x('result',{ref:'t2',text:'x',files:['平面图-v04.pdf']}))
 assert.deepEqual([...res.files],['平面图-v04.pdf'])
 assert.match(c.inboxChange(s,x('review',{ref:'task:没有',verdict:'pass'})).missing,/找不到这件事/)
 assert.match(c.inboxChange(s,x('update',{ref:'task:t2'})).missing,/没写要改什么/)
 const evil='<img src=x>'
 const html=c.inboxChangeHTML(c.inboxChange(s,x('result',{ref:'task:t2',text:evil,files:[evil]})))
 assert(!html.includes('<img')&&html.includes('&lt;img'))
 for(const k of ['review','update','mark','result','skill-use','case'])assert(c.inboxNewKinds.has(k))
 assert(!c.inboxNewKinds.has('task'))
})
test('构建：清单在页面里，提示词只在服务端；设置里没有第二个要填的模型，界面不再写「内置 AI」「平台 AI」',async()=>{
 const {build}=await import('../build.mjs')
 for(const served of [true,false]){
  const html=build(served)
  assert.match(html,/^const MyAI=/m);assert.doesNotMatch(html,/^const AIPrompt=/m)
  for(const word of ['内置 AI','平台 AI','本机助手','本机工具','部署与授权','起草用的模型'])assert(!html.includes(word),word)
 }
})
