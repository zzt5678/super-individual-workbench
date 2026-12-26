// 设置 →「聊天记录文件夹」、待处理清单里的来源路径、待确认里改人 / 对号入座 / 改项目的卡片、同事页的组和上级。
// 数据全是虚构的。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {demoData} from '../src/domain.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {Owner} from '../src/owner.mjs'
import {AIPrompt} from '../src/ai-prompt.mjs'
import {build} from '../build.mjs'
const d='2026-12-20'
const src=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const h=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
const text=html=>html.replace(/<[^>]+>/g,' ')
function load(extra={}){
 const fields={setWatchPath:{value:''},setWatchLabel:{value:''}}
 const said=[]
 const ctx={h,console,setTimeout:()=>0,notice:t=>said.push(t),fields,said,
  document:{addEventListener(){},getElementById:id=>fields[id]||null},...extra}
 vm.createContext(ctx)
 vm.runInContext(src('watch-ui.js')+'\n;globalThis.WatchUI=WatchUI',ctx)
 return ctx
}
const err=(status,message)=>Object.assign(Error(message),{status})
const dir=(over={})=>({id:'wd1',path:'/虚构/导出/每日聊天',label:'每日聊天',on:true,lastScan:'2026-12-20T09:30:00',files:12,pending:3,skipped:[{rel:'图片/现场.jpg',why:'类型不支持'}],skippedCount:1,...over})
const online={served:true,showcase:false,offline:false,localSeat:true,space:'own'}

test('有设置模块时注册「聊天记录文件夹」一节，没有时不报错',()=>{
 assert.doesNotThrow(()=>load())
 const got=[]
 load({Settings:{register:x=>got.push(x)}})
 assert.equal(got.length,1);assert.equal(got[0].id,'watch');assert.equal(got[0].title,'聊天记录文件夹')
 assert(got[0].order>30&&got[0].order<40,'放在「连接我的 AI」和「数据与备份」之间')
 assert.doesNotThrow(()=>load({Settings:{register(){throw Error('boom')}}}))
})

test('离线单文件版、演示版、示例数据里不给设置，只说明需要所内服务版',async()=>{
 const c=load()
 for(const [ctx,re] of [[{offline:true},/需要所内服务版/],[{showcase:true},/演示页.*需要所内服务版/],[{...online,space:'demo'},/示例数据里不读/]]){
  const html=c.WatchUI.render(ctx)
  assert.match(text(html),re)
  assert(!html.includes('setWatchPath'),'没有填路径的框')
 }
 let called=0
 const c2=load({api:async()=>{called++;return {dirs:[]}}})
 await c2.WatchUI.load({served:false,offline:true});await c2.WatchUI.load({...online,space:'demo'})
 assert.equal(called,0,'不去问服务端')
})

test('不是老板本人：说清谁能设置；服务端出错：照实说',async()=>{
 const b=load({api:async()=>{throw err(403,'没有权限')}})
 await b.WatchUI.load(online)
 assert.match(b.WatchUI.render(online),/只能由老板本人/)
 const c=load({api:async()=>{throw err(500,'工作台内部出错，请稍后再试。')}})
 await c.WatchUI.load(online)
 assert.match(c.WatchUI.render(online),/role="alert">工作台内部出错/)
})

test('列表：上次读的时间、发现几个、几个在等整理、几个没读及原因；文字都经过转义，界面不出现技术词',async()=>{
 const evil='<img src=x onerror=alert(1)>'
 const c=load({api:async()=>({dirs:[dir({label:evil,path:'/虚构/'+evil,skipped:[{rel:evil+'.exe',why:'类型不支持'}],skippedCount:25}),dir({id:'wd2',label:'',path:'/虚构/群聊导出',on:false,pending:0,files:0,skipped:[],skippedCount:0,lastScan:'',error:'文件夹不见了，可能被移走或改名了'})]})})
 await c.WatchUI.load(online)
 const html=c.WatchUI.render(online)
 assert(!html.includes('<img')&&html.includes(h(evil)))
 const t=text(html)
 assert.match(t,/上次读：12月20日 09:30 · 发现 12 个文件 · 3 个有新内容在等整理 · 25 个没读/)
 assert.match(t,/还有 24 个没有列出来/)
 assert.match(t,/群聊导出/,'没起名字时用文件夹名');assert.match(t,/已暂停/);assert.match(t,/还没读过/)
 assert.match(html,/role="alert">文件夹不见了/)
 assert.match(t,/只读这个文件夹：不会改动、移动、改名或删除/)
 assert.match(t,/现在读一次/)
 const plain=t.replaceAll(h(evil),'')
 assert(!/token|JSON|台账|\brev\b|dryRun|watch/.test(plain),'界面不出现技术词：'+plain.match(/token|JSON|台账|\brev\b|dryRun|watch/)?.[0])
 // 5 个就满了，不再给加的框。
 const full=load({api:async()=>({dirs:[1,2,3,4,5].map(i=>dir({id:'wd'+i}))})})
 await full.WatchUI.load(online)
 const fh=full.WatchUI.render(online)
 assert(!fh.includes('setWatchPath'));assert.match(fh,/最多加 5 个文件夹/)
})

test('每天谁来读：跟着 AI 方式说',()=>{
 const c=load()
 assert.match(c.WatchUI.whoReads('mine'),/处理工作台/)
 assert.match(c.WatchUI.whoReads('builtin'),/内置 AI 自动整理/)
 assert.match(c.WatchUI.whoReads('off'),/只按规则/)
 const m=load({MyAI:{mode:()=>'builtin'}})
 assert.match(m.WatchUI.render(online),/内置 AI 自动整理|正在读取/)
})

test('贴路径 → 检查（只检查不保存）→ 加上；被拒绝时显示服务端的人话原因',async()=>{
 const calls=[]
 let dirs=[]
 const api=async(path,opt)=>{
  calls.push([path,opt?.method||'GET',opt?.body&&JSON.parse(JSON.stringify(opt.body))])
  if(path==='watch'&&!opt)return {dirs}
  if(path==='watch'&&opt.body.path==='/'){throw err(400,'不能读整个硬盘，请选一个具体的文件夹')}
  if(path==='watch'&&opt.body.dryRun)return {dir:dir({id:'',lastScan:'',pending:0,files:7,skipped:[{rel:'备份.zip',why:'类型不支持'}],skippedCount:1})}
  if(path==='watch'){dirs=[dir()];return {dirs}}
  throw Error('没想到的请求 '+path)
 }
 const c=load({api})
 await c.WatchUI.load(online)
 assert.match(text(c.WatchUI.render(online)),/还没有加文件夹/)
 // 没填路径就检查：就地说清楚，不发请求。
 await c.WatchUI.act('check')
 assert.match(c.WatchUI.render(online),/先把文件夹的完整路径贴进来/);assert.equal(calls.length,1)
 c.fields.setWatchPath.value='  /  ';await c.WatchUI.act('check')
 assert.match(c.WatchUI.render(online),/role="alert">不能读整个硬盘/)
 assert(!c.WatchUI.render(online).includes('set:watch:add'),'检查没过不给加')
 c.fields.setWatchPath.value='/虚构/导出/每日聊天';c.fields.setWatchLabel.value='每日聊天';await c.WatchUI.act('check')
 assert.deepEqual(calls.at(-1),['watch','POST',{path:'/虚构/导出/每日聊天',label:'每日聊天',dryRun:true}])
 const checked=c.WatchUI.render(online)
 assert.match(text(checked),/会读 7 个文件，1 个不会读/);assert.match(text(checked),/备份\.zip\s+类型不支持/)
 assert(checked.includes('set:watch:add'))
 assert.equal(dirs.length,0,'检查不保存')
 await c.WatchUI.act('add')
 assert.deepEqual(calls.at(-1),['watch','POST',{path:'/虚构/导出/每日聊天',label:'每日聊天'}])
 const after=c.WatchUI.render(online)
 assert.match(text(after),/每日聊天/);assert(!after.includes('set:watch:add'),'加上以后表单清空')
 assert.match(c.said.at(-1),/加上了/)
})

test('现在读一次、暂停和继续、移除要点两次；按钮都带着文件夹编号',async()=>{
 const calls=[]
 let cur=[dir()]
 const api=async(path,opt)=>{
  calls.push(JSON.parse(JSON.stringify([path,opt?.method||'GET',opt?.body??null])))
  if(path==='watch/scan'){cur=[dir({pending:5})];return {dirs:cur}}
  if(path==='watch/wd1'){cur=[dir({on:opt.body.on})];return {dirs:cur}}
  if(path==='watch/wd1/remove'){cur=[];return {dirs:cur}}
  return {dirs:cur}
 }
 let asked=0
 const c=load({api,MyAI:{mode:()=>'mine',queue:()=>{asked++}}})
 await c.WatchUI.load(online)
 assert.match(c.WatchUI.render(online),/data-act="set:watch:toggle:wd1"/)
 await c.WatchUI.act('scan')
 assert.deepEqual(calls.at(-1).slice(0,2),['watch/scan','POST'])
 assert.match(c.said.at(-1),/5 个文件的新内容在等整理/);assert.equal(asked,1,'首页的待处理数跟着刷新')
 await c.WatchUI.act('toggle:wd1')
 assert.deepEqual(calls.at(-1),['watch/wd1','POST',{on:false}])
 assert.match(c.WatchUI.render(online),/已暂停/)
 await c.WatchUI.act('toggle:wd1')
 assert.deepEqual(calls.at(-1),['watch/wd1','POST',{on:true}])
 const n=calls.length
 await c.WatchUI.act('remove:wd1')
 assert.equal(calls.length,n,'第一次只提示');assert.match(c.WatchUI.render(online),/再点一次移除/)
 await c.WatchUI.act('remove:wd1')
 assert.deepEqual(calls.at(-1).slice(0,2),['watch/wd1/remove','POST'])
 assert.match(c.said.at(-1),/文件夹里的文件也没有动/)
 await assert.rejects(c.WatchUI.act('toggle:../../etc'),/找不到这个文件夹/)
})

// ---------- 待处理清单写来源路径 ----------
test('待处理清单：聊天记录文件夹的活写出来源路径，首页计数算上它们',async()=>{
 const evil='<b>x</b>'
 const q={jobs:[{id:'watch:7',kind:'file',title:'读「每日聊天/2026-12/项目群.txt」里的新内容',source:'每日聊天/2026-12/项目群'+evil+'.txt',size:20480},{id:'brief:2026-12-20',kind:'brief',title:'写今天的简报'}],counts:{total:2},hasProcessToken:true}
 const ctx={h,ic:()=>'',s:demoData(d),d,served:true,showcase:false,AIPrompt,Dispatch,Owner,console,setTimeout,
  Assistant:{mode:()=>'mine',available:()=>false},api:async()=>q,
  localStorage:{getItem:()=>null,setItem(){}},document:{addEventListener(){},getElementById:()=>null,querySelector:()=>null}}
 vm.createContext(ctx)
 vm.runInContext(src('my-ai.js')+'\n;globalThis.MyAI=MyAI',ctx)
 await ctx.MyAI.queue(true)
 assert.match(ctx.MyAI.homeLine(),/有 2 件事在等你的 AI/)
 const list=ctx.MyAI.listHTML()
 assert.match(list,/来源：每日聊天\/2026-12\/项目群&lt;b&gt;x&lt;\/b&gt;\.txt/)
 assert(!list.includes(evil))
 assert.match(list,/聊天记录文件夹/);assert.match(list,/20 KB/)
})

// ---------- 待确认：改人 / 对号入座 / 改项目 ----------
function loadInbox(s){
 const ctx={h,ic:()=>'',s,d,Dispatch,Owner,document:{addEventListener(){}},console}
 vm.createContext(ctx)
 vm.runInContext(src('inbox-ui.js')+'\n;globalThis.inboxChange=inboxChange;globalThis.inboxDiffRows=inboxDiffRows;globalThis.inboxNewKinds=inboxNewKinds;globalThis.inboxChangeHTML=inboxChangeHTML',ctx)
 return ctx
}
test('改人、对号入座、改项目的卡片：原来 → 改成；认不出的照实说；都不进一键确认',()=>{
 const s=demoData(d)
 s.people[1].team='深化组';s.people[1].lead='u0'
 s.selfAliases=['老大']
 const c=loadInbox(s)
 const x=(kind,payload)=>({kind,payload,source:{kind:'agent',name:'我的 Claude'}})
 const rows=r=>JSON.parse(JSON.stringify(r.rows.map(v=>[v.label,v.from,v.to])))
 const table=[
  [x('person-update',{who:'灰鲸',set:{team:'二组',lead:'self'}}),/改灰鲸的资料/,[['组','深化组','二组'],['上级','青松鼠','老板自己']],''],
  [x('person-update',{who:'小鹿',set:{addAliases:['鹿鹿'],role:'软装主管'}}),/改橙鹿的资料/,[['岗位','软装设计师','软装主管'],['平时怎么叫','还没记','鹿鹿']],''],
  [x('person-update',{who:'u3',set:{left:true,transferTo:'u0'}}),/蓝雀离岗/,[['状态','在岗','离岗，手上的事交给青松鼠']],''],
  [x('person-update',{who:'老蓝',set:{team:'工程组'}}),/改老蓝的资料/,[['组','没分组','工程组']],'没认出是谁'],
  [x('person-update',{who:'u1',set:{}}),/改灰鲸的资料/,[],'没写要改什么'],
  [x('alias',{name:'A设计-林',is:'u0'}),/对号入座：聊天里的「A设计-林」是青松鼠/,[['「A设计-林」是谁','还不认识','青松鼠']],''],
  [x('alias',{name:'老大',is:'self'}),/是老板自己/,[['「老大」是谁','老板自己','老板自己']],''],
  [x('alias',{name:'阿雀',is:'u4'}),/是紫兔/,[['「阿雀」是谁','蓝雀','紫兔']],''],
  [x('alias',{name:'老蓝',is:'不存在的人'}),/老蓝/,[['「老蓝」是谁','还不认识','不存在的人']],'没认出是谁'],
  [x('project-update',{project:'原木公寓',set:{phase:'竣工验收',client:'丁先生（虚构）'}}),/改项目「原木公寓」/,[['进行到','施工落地','竣工验收'],['客户','没记','丁先生（虚构）']],''],
  [x('project-update',{project:'p2',set:{closed:true}}),/把项目「书墙小宅」记成已交付/,[['状态','进行中','已交付']],''],
  [x('project-update',{project:'没有这个项目',set:{phase:'施工'}}),/改项目这个项目/,[['进行到','没写','施工']],'找不到这个项目'],
 ]
 for(const [item,what,want,missing] of table){
  const r=c.inboxChange(s,item)
  assert.match(r.what,what,item.kind+' '+JSON.stringify(item.payload))
  assert.deepEqual(rows(r),want,JSON.stringify(item.payload))
  if(missing)assert.match(r.missing,new RegExp(missing));else assert.equal(r.missing,'')
 }
 for(const k of ['person-update','alias','project-update'])assert(c.inboxNewKinds.has(k),k+' 要逐条确认')
 // 规则包给了 diff 就用它的（SPEC3 第 5 节约定），没给就用页面自己读出来的。
 const mine=c.inboxChange(s,x('alias',{name:'老蓝',is:'u3'}))
 const used=c.inboxDiffRows({ok:true,change:true,diff:[['称呼「老蓝」','还不认识','蓝雀'],'坏的一行']},mine)
 assert.deepEqual(rows(used),[['称呼「老蓝」','还不认识','蓝雀']])
 assert.equal(c.inboxDiffRows({ok:false,text:'还缺信息'},mine),mine)
 const evil='<img src=x onerror=alert(1)>'
 const html=c.inboxChangeHTML(c.inboxChange(s,x('person-update',{who:'灰鲸',set:{team:evil}})))
 assert(!html.includes('<img')&&html.includes(h(evil)))
})

// ---------- 同事页：组和上级 ----------
test('同事页能按组看，资料里有组和上级；「改组和上级」走 staff 命令，名字和岗位不变',async()=>{
 // 构建产物里的页面脚本能拼起来（顶层不重名），并且带着这些入口。
 const page=build(true)
 for(const k of ['txByTeam','oOrgEdit','oOrgSave','set:watch:','聊天记录文件夹'])assert(page.includes(k),k)
 assert.match(src('crew.js'),/b\('改组和上级','oOrgEdit:'/)
 assert.match(src('manager.js'),/save\(\{type:'staff',id:a,name:p\.name,role:p\.role\|\|'未设岗位',team:/)
 const {change}=await import('../src/domain.mjs')
 const st={people:[{id:'p1',name:'蓝雀',role:'主案设计师',aliases:['雀哥']},{id:'p2',name:'灰鲸',role:'设计总监'}],projects:[],tasks:[],changes:[],inbox:[],memory:[]}
 const one=x=>x.people.find(p=>p.id==='p1')
 let r=change(st,{type:'staff',id:'p1',name:'蓝雀',role:'主案设计师',team:'设计一组',lead:'p2'},'2026-12-21','c1')
 const s1=r.state||r
 assert.deepEqual([one(s1).name,one(s1).role,one(s1).team,one(s1).lead,one(s1).aliases],['蓝雀','主案设计师','设计一组','p2',['雀哥']])
 r=change(s1,{type:'staff',id:'p1',name:'蓝雀',role:'主案设计师',team:'',lead:''},'2026-12-21','c2')
 const s2=r.state||r
 assert.equal(one(s2).team,undefined);assert.equal(one(s2).lead,undefined)
})
