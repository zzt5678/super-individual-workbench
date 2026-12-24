// 「我的 AI」在页面上：AI 方式三选一、复制给 AI 再贴回来（解析不了时说清缺什么）、待处理、待确认里改已有事的卡片。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {demoData} from '../src/domain.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {Owner} from '../src/owner.mjs'
import {AIPrompt} from '../src/ai-prompt.mjs'
const d='2026-12-20'
const src=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const h=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
function load(extra={}){
 const store=new Map()
 const ctx={h,ic:()=>'',s:demoData(d),d,served:false,showcase:false,AIPrompt,Dispatch,Owner,console,setTimeout,
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))},
  document:{addEventListener(){},getElementById:()=>null,querySelector:()=>null},...extra}
 vm.createContext(ctx)
 vm.runInContext(src('my-ai.js')+'\n;globalThis.MyAI=MyAI',ctx)
 return ctx
}
test('AI 方式：单文件版默认「我的 AI」，可以改成不用 AI；内置 AI 开不了。所内版没有可用模型时按「我的 AI」运转',async()=>{
 const c=load()
 assert.equal(c.MyAI.mode(),'mine')
 assert.equal(await c.MyAI.setMode('off'),'off');assert.equal(c.MyAI.mode(),'off')
 await assert.rejects(c.MyAI.setMode('builtin'),/所里电脑上/)
 await assert.rejects(c.MyAI.setMode('x'),/不认识/)
 assert.equal(await c.MyAI.setMode('mine'),'mine')
 const html=c.MyAI.modeHTML()
 assert.match(html,/增值/);assert.match(html,/value="builtin"[^>]*disabled/);assert.match(html,/value="mine" data-my-mode checked/)
 for(const [mode,available,want] of [['builtin',false,'mine'],['builtin',true,'builtin'],['off',true,'off'],['mine',true,'mine'],['',true,'builtin'],['',false,'mine']]){
  const o=load({served:true,Assistant:{mode:()=>mode,available:()=>available}})
  assert.equal(o.MyAI.mode(),want,mode+'/'+available)
 }
})
test('复制给 AI 的内容：和内置 AI、待处理是同一份（AIPrompt.material + job），材料在数据块里，带输出格式；验收那件事找不到时说人话',()=>{
 const c=load()
 const ex=c.MyAI.jobText('extract',{text:'沈禾：我周四上午发你软装方案',source:{name:'设计组群',ref:'chat:b1#3'}})
 assert.match(ex.text,/<<<数据：聊天记录或资料 · 设计组群/);assert.match(ex.text,/我周四上午发你软装方案/);assert.match(ex.text,/JSON 数组/);assert.match(ex.text,/只回这一段 JSON/)
 assert.equal(ex.text,AIPrompt.job('extract',AIPrompt.material('extract',c.s,{text:'沈禾：我周四上午发你软装方案',source:{name:'设计组群',ref:'chat:b1#3'},me:[]},{day:d})))
 const rv=c.MyAI.jobText('review',{ref:'task:t2'})
 assert.match(rv.text,/复核餐厅平面图/);assert.match(rv.text,/"suggest"/)
 const br=c.MyAI.jobText('brief',{})
 assert.match(br.text,/首页待办/);assert(br.built.refs.size>0,'简报带编号对照，贴回来时用来核对 first')
 assert.match(c.MyAI.jobText('parse',{text:'让沈禾周三前出平面'}).text,/把一句话拆成几件事/)
 assert.match(c.MyAI.jobText('ask',{text:'餐边柜留多少'}).text,/老板的问题/)
 assert.throws(()=>c.MyAI.jobText('review',{ref:'task:没有'}),/没找到这件事/)
})
test('贴回来：用 AIPrompt.parseBack，容忍代码框和前后客套话；解析不了时说清缺什么',()=>{
 const c=load()
 const brief=c.MyAI.jobText('brief',{}),ref=[...brief.built.refs.keys()][0]
 const rows=[
  ['review','',false,/还没贴/],
  ['review','好的，这是结果：\n```json\n{"suggest":"return","checks":[],"notes":"餐边柜开门挡道","reason":"餐边柜往里收 10 公分再发我"}\n```\n希望有帮助',true,null],
  ['review','{"verdict":"maybe","draft":""}',false,/验收意见是空的/],
  ['review','{"suggest":"return","notes":"挡道"}',false,/没写要改什么/],
  ['review','我觉得还行，可以过',true,null],
  ['brief','{"text":"先看这个","first":"task:不存在"}',true,null],
  ['brief','{"first":"'+ref+'","reason":"交回最久"}',true,null],
  ['brief','{"first":"'+ref+'"}',false,/简报是空的/],
  ['extract','找到这些：[{"kind":"task","payload":{"body":"周四前发软装方案","owner":"沈禾"},"quote":"我周四上午发你","confidence":0.8},]',true,null],
  ['extract','都没问题',false,/没找到按格式写的结果/],
  ['extract','[{"kind":"task","payload":{}}]',false,/缺必要的内容/],
  ['ask','{"answer":"","refs":[]}',false,/回答是空的/],
  ['parse','{"title":"出平面","owner":"沈禾","due":"2026-12-23"}',true,null],
  ['parse','{"items":[{"owner":"沈禾"}]}',false,/没写要做什么/],
 ]
 for(const [kind,text,ok,why] of rows){
  const r=c.MyAI.parseBack(kind,text,kind==='brief'?brief:{})
  assert.equal(r.ok,ok,kind+' '+text.slice(0,30)+' → '+JSON.stringify(r.problems))
  if(why)assert.match(r.problems.join(' / '),why)
 }
 assert.match(c.MyAI.parseBack('brief','{"text":"先看这个","first":"task:不存在"}',brief).note,/不在材料里/)
 assert.equal(c.MyAI.parseBack('extract','[{"kind":"task","payload":{"body":"发方案"}}]').data.items.length,1)
 assert.equal(c.MyAI.parseBack('parse','{"title":"出平面","owner":"沈禾"}').data.items[0].ownerName,'沈禾')
})
test('离线整理聊天：一块一块贴回来，进待确认带来源；缺信息的那一块不入账',async()=>{
 const saved=[]
 let painted=0
 const c=load({save:async cmd=>{saved.push(cmd);c.s={...c.s,inbox:[...cmd.items.map((x,i)=>({...x,id:'n'+i,status:'open'})),...c.s.inbox]}},notice:()=>{}})
 const f=c.MyAI.extractFlow({parts:[{material:{text:'[2026-12-18 09:00] 沈禾：我周四上午发你软装方案',source:{name:'群',ref:'chat:b1#1'}},ref:'chat:b1#1',name:'设计组群'},{material:{text:'第二块'},ref:'chat:b1#2',name:'设计组群'}],reopen:()=>painted++})
 const area={value:'不是格式'}
 c.document.querySelector=sel=>sel.includes(f.id)?area:null
 await c.MyAI._act('back:'+f.id)
 assert.equal(saved.length,0);assert.match(f.problems[0],/没找到/);assert.equal(f.i,0)
 area.value='```json\n[{"kind":"waiting","payload":{"who":"沈禾","body":"周四上午发软装方案"},"quote":"我周四上午发你","confidence":0.9}]\n```'
 await c.MyAI._act('back:'+f.id)
 assert.equal(saved.length,1);assert.equal(saved[0].type,'inbox-add')
 assert.equal(saved[0].items[0].source.name,'设计组群 · 我的 AI 整理');assert.equal(saved[0].items[0].source.ref,'chat:b1#1')
 assert.equal(f.i,1);assert.match(f.msg,/放进待确认 1 条/);assert(painted>0)
 assert.match(c.MyAI.pasteHTML(f),/第 2 \/ 2 块/)
 await c.MyAI._act('skip:'+f.id)
 assert.match(c.MyAI.pasteHTML(f),/都贴回来了/)
})
test('验收意见贴回来：离线存成 AI 起草的意见（ai-note），署名「我的 AI（复制粘贴）」；两条路只在「我的 AI」下出现',async()=>{
 const saved=[]
 const c=load({save:async cmd=>{saved.push(cmd)},notice:()=>{},openSheet:()=>{}})
 const f=c.MyAI.review('task:t2')
 c.document.querySelector=sel=>sel.includes(f.id)?{value:'{"suggest":"return","notes":"开柜门挡道","reason":"餐边柜往里收一点"}'}:null
 await c.MyAI._act('back:'+f.id)
 const {at,...kept}=JSON.parse(JSON.stringify(saved[0]))
 assert.match(at,/^\d{4}-\d\d-\d\dT\d\d:\d\d/,'带上时间，署名和其他 AI 一样写到几点')
 assert.deepEqual(kept,{type:'ai-note',by:'我的 AI（复制粘贴）',kind:'review',key:'task:t2',text:'开柜门挡道',suggest:'return',reason:'餐边柜往里收一点'})
 // The built-in AI's old shape (reasons + draft) reads the same way: reasons are the opinion, draft is what to change.
 const g=c.MyAI.review('task:t2')
 c.document.querySelector=sel=>sel.includes(g.id)?{value:'{"verdict":"return","reasons":["开柜门挡道"],"draft":"餐边柜往里收一点"}'}:null
 await c.MyAI._act('back:'+g.id)
 assert.deepEqual([saved[1].text,saved[1].reason],['开柜门挡道','餐边柜往里收一点'])
 c.s={...c.s,aiNotes:[{kind:'review',key:'task:t2',text:'旧的',at:'2026-12-19T08:00:00Z',by:'我的 Claude'},{kind:'review',key:'task:t2',text:'新的',at:'2026-12-20T09:30:00Z',by:'我的 Claude'}]}
 assert.equal(c.MyAI.note('review','task:t2').text,'新的')
 assert.match(c.MyAI.byline(c.MyAI.note('review','task:t2')),/^我的 Claude 起草 · /)
 const evil='<img src=x>'
 const paths=c.MyAI.pathsHTML('review','task:'+evil)
 assert(paths.includes('复制给 AI，再把回答贴回来')&&!paths.includes('<img'))
 assert(!paths.includes('交给我的 AI'),'离线页没有待处理，只给复制粘贴')
 await c.MyAI.setMode('off')
 assert.equal(c.MyAI.pathsHTML('review','task:t2'),'')
})

test('存不下 AI 的意见时照实说，并把这次的回答摆出来，不说「记下了」',async()=>{
 const c=load({save:async()=>{throw new Error('不认识的命令')},notice:()=>{},openSheet:()=>{}})
 const cases=[
  ['review',()=>c.MyAI.review('task:t2'),'{"suggest":"return","notes":"开柜门挡道","reason":"餐边柜往里收一点"}',/餐边柜往里收一点/],
  ['brief',()=>c.MyAI.brief(),'{"first":"task:t2","reason":"先看平面图"}',/先看平面图/],
 ]
 for(const [name,open,answer,shows] of cases){
  const f=open()
  c.document.querySelector=sel=>sel.includes(f.id)?{value:answer}:null
  await c.MyAI._act('back:'+f.id)
  assert.match(f.msg,/没能存下/,name)
  assert.doesNotMatch(f.msg,/记下/,name)
  assert.match(f.html||'',shows,name)
 }
})
test('待处理：首页一行只在「我的 AI」且有活时出现；清单转义，文件类（收件夹、聊天记录文件夹）也能复制粘贴',async()=>{
 const evil='<b>x</b>'
 const q={jobs:[{id:'review:task:t2',kind:'review',title:evil,size:300,taken:{by:'我的 Claude',until:'2026-12-20T08:15:00Z'}},{id:'file:群聊.txt',kind:'file',title:'群聊.txt'}],counts:{total:2},lastRun:{at:'2026-12-20T08:00:00Z',by:'我的 Claude'},hasProcessToken:false}
 const calls=[]
 const c=load({served:true,Assistant:{mode:()=>'mine',available:()=>false},api:async p=>{calls.push(p);return q},draw:()=>{}})
 assert.equal(c.MyAI.homeLine(),'')
 await c.MyAI.queue(true)
 const line=c.MyAI.homeLine()
 assert.match(line,/有 2 件事在等你的 AI/);assert.match(line,/处理工作台/)
 const list=c.MyAI.listHTML()
 assert(!list.includes(evil)&&list.includes(h(evil)))
 assert.match(list,/处理中 · 我的 Claude/);assert.match(list,/去建一个/)
 assert.equal((list.match(/data-my="take:/g)||[]).length,2)
 assert.match(c.MyAI.status('review','task:t2'),/处理中/)
 const off=load({served:true,Assistant:{mode:()=>'off',available:()=>false},api:async()=>q})
 await off.MyAI.queue(true);assert.equal(off.MyAI.homeLine(),'')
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
  [x('update',{ref:'task:t2',due:'2026-12-25',owner:'u2'}),/^改「复核餐厅平面图 v03」/,[['截止日','12月20日','12月25日'],['负责人','陈屿','沈禾']]],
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
test('构建：我的 AI 与提示词都进了单文件，设置里的 AI 分区在，界面不再写「平台 AI」',async()=>{
 const {build}=await import('../build.mjs')
 for(const served of [true,false]){
  const html=build(served)
  for(const name of ['MyAI','AIPrompt'])assert.match(html,new RegExp('^const '+name+'=','m'),name)
 }
 for(const f of ['ai-ui.js','my-ai.js','manager.js','inbox-ui.js','connect-ui.js','chat-ui.js','memory-ui.js','onboarding.js','settings.js'])assert.doesNotMatch(src(f),/平台 AI/,f)
})
test('排了队的活：先领（服务端给同一份正文），贴回的原文交给 queue/finish，由服务端用同一个 parseBack 读',async()=>{
 const calls=[]
 const q={jobs:[{id:'review:task:t2',kind:'review',title:'x'}],counts:{total:1}}
 const c=load({served:true,Assistant:{mode:()=>'mine',available:()=>false},api:async(p,b)=>{calls.push([p,b]);return p==='queue'?q:p==='queue/take'?{text:'服务端给的正文'}:p==='queue/finish'?{added:[],rejected:[]}:{}},openSheet:()=>{},notice:()=>{},draw:()=>{}})
 await c.MyAI.queue(true)
 const f=c.MyAI.review('task:t2')
 const answer='好的\n```json\n{"suggest":"pass","notes":"齐了"}\n```'
 c.document.querySelector=sel=>sel.includes(f.id)?{value:answer}:null
 await c.MyAI._act('back:'+f.id)
 assert.equal(f.parts[0].text,'服务端给的正文')
 assert.deepEqual(JSON.parse(JSON.stringify(calls.find(x=>x[0]==='queue/take')[1])),{id:'review:task:t2'})
 assert.deepEqual(JSON.parse(JSON.stringify(calls.find(x=>x[0]==='queue/finish')[1])),{id:'review:task:t2',result:answer,by:'paste'})
 assert.match(f.msg,/已记下验收意见/)
})

test('聊天记录文件夹的活复制粘贴：领的时候读进来，贴回的交给它第一块的编号；没有新内容就不用复制',async()=>{
 const calls=[]
 const q={jobs:[{id:'watch:5',kind:'file',title:'读「所里聊天/设计组.txt」里的新内容',source:'所里聊天/设计组.txt'}],counts:{total:1}}
 let took={id:'extract:b1#0',kind:'extract',text:'读了 2 条。下面是它的第一块。正文',imported:{batch:'b1',parts:2}}
 const c=load({served:true,Assistant:{mode:()=>'mine',available:()=>false},api:async(p,b)=>{calls.push([p,b]);return p==='queue'?q:p==='queue/take'?took:p==='queue/finish'?{added:[{index:0}],rejected:[{index:1,problems:['payload 缺主要内容（task 写 body）']}]}:p==='state'?{}:{}},openSheet:()=>{},notice:()=>{},draw:()=>{}})
 await c.MyAI.queue(true)
 assert.match(c.MyAI.listHTML(),/data-my="take:watch:5"/)
 const f=await c.MyAI._act('take:watch:5')
 await new Promise(r=>setTimeout(r,0))
 assert.equal(f.parts[0].jobId,'extract:b1#0');assert.match(f.parts[0].label,/共 2 块/);assert.equal(f.parts[0].text,took.text)
 c.document.querySelector=sel=>sel.includes(f.id)?{value:'[]'}:null
 await c.MyAI._act('back:'+f.id)
 assert.deepEqual(JSON.parse(JSON.stringify(calls.find(x=>x[0]==='queue/finish')[1])),{id:'extract:b1#0',result:'[]',by:'paste'})
 assert.match(f.msg,/收下 1 条/);assert.match(f.html,/AI 没写具体是什么事/);assert(!f.html.includes('payload'))
 took={id:'watch:6',kind:'file',done:true,msg:'「设计组.txt」里没有新内容'}
 const g=await c.MyAI._act('take:watch:6')
 await new Promise(r=>setTimeout(r,0))
 assert.equal(g.i,g.parts.length);assert.match(g.msg,/没有新内容，不用再复制给 AI/)
 const n=calls.filter(x=>x[0]==='queue/finish').length
 await c.MyAI._act('back:'+g.id)
 assert.equal(calls.filter(x=>x[0]==='queue/finish').length,n,'没领到块就不交回')
})
