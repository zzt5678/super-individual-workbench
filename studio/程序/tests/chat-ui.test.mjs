// 导入向导（前端）：设置分区注册、三步流程（离线演示全在浏览器里跑 / 所内版交给工作台）、看原文、转义与用词。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {demoData,change} from '../src/domain.mjs'
import {ChatParse} from '../src/chat-parse.mjs'
const code=readFileSync(new URL('../src/chat-ui.js',import.meta.url),'utf8')
const h=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
const DAY='2026-12-20'
function load(extra={}){
 const root={innerHTML:''},sheets=[],saved=[],calls=[]
 let n=0
 const ctx={h,ChatParse,s:demoData(DAY),d:DAY,served:false,showcase:false,space:'demo',console,setTimeout:(f)=>{f();return 0},clearTimeout(){},confirm:()=>true,askSure:async()=>true,setData:{},
  document:{getElementById:id=>id==='ciRoot'&&sheets.length?root:null,addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null},
  openSheet(html,o){sheets.push({html,title:o?.title});root.innerHTML=html.replace(/^<div id="ciRoot">|<\/div>$/g,'');return {}},
  closeSheet(){},notice(){},
  async save(c,after){saved.push(c);ctx.s=change(ctx.s,c,DAY,'t'+(++n));after?.(ctx.s.changes[0])},
  ...extra}
 if(extra.api)ctx.api=async(path,opts)=>{calls.push([path,opts]);return extra.api(path,opts,ctx)}
 vm.createContext(ctx)
 vm.runInContext(code+'\n;globalThis.ChatImport=ChatImport',ctx)
 return {ctx,root,sheets,saved,calls,CI:ctx.ChatImport}
}
const text=html=>html.replace(/<[^>]+>/g,' ')
test('设置分区：有 Settings 时注册「导入聊天记录与资料」（order 35），没有时不报错',()=>{
 assert.doesNotThrow(()=>load())
 const got=[]
 load({Settings:{register:x=>got.push(x)}})
 assert.equal(got.length,1);assert.equal(got[0].id,'import');assert.equal(got[0].title,'导入聊天记录与资料');assert.equal(got[0].order,35)
 assert(got[0].order>20&&got[0].order<40,'在平台 AI 与数据备份之间')
 assert.doesNotThrow(()=>load({Settings:{register(){throw Error('boom')}}}))
 const {CI}=load()
 assert.equal(CI.available(),true)
})
test('离线演示：粘贴 → 对号入座 → 规则提取，结果进待确认，原文存在浏览器里，可以看原文',async()=>{
 const {CI,root,saved,ctx,sheets}=load()
 CI.open(ChatParse.sample(DAY))
 assert.match(root.innerHTML,/aria-current="step"><span>粘贴或选文件/)
 await CI._run('next1')
 const W=CI._state()
 assert.equal(W.step,2)
 assert.equal(W.rows.find(r=>r.name==='橙鹿').id,'u2');assert.equal(W.rows.find(r=>r.name==='我').type,'self')
 assert.equal(W.project,'p0','群聊自动认出主要在说光影庭院')
 assert.match(root.innerHTML,/这些人分别是谁/);assert.match(root.innerHTML,/按消息内容自动分配/)
 await CI._run('next2')
 assert.equal(CI._state().step,3)
 assert.match(text(root.innerHTML),/规则.*找出 \d+ 条/)
 assert.match(root.innerHTML,/这是演示页，只按规则整理/)
 assert.match(root.innerHTML,/助手开通后/)
 await CI._run('start:rules')
 assert(saved.length>=1&&saved.every(c=>c.type==='inbox-add'))
 const added=ctx.s.inbox.filter(x=>x.source.kind==='chat')
 assert(added.length>=8)
 assert.match(text(root.innerHTML),/新增待确认 \d+ 条/)
 const list=await CI.batches()
 assert.equal(list.length,1);assert.equal(list[0].name,CI._state().name);assert.equal(list[0].hashes,undefined)
 // Importing the same text again: everything is a duplicate.
 CI.open(ChatParse.sample(DAY));await CI._run('next1');await CI._run('next2')
 assert.equal(CI._state().dup,CI._state().parsed.messages.length)
 assert.match(text(root.innerHTML),/以前导入过/)
 assert.equal(CI._state().preview.length,0)
 // 看原文
 const ref=added.find(x=>x.kind==='decision').source.ref
 const v=await CI.showSource(ref)
 assert.equal(v.focus,ChatParse.parseRef(ref).n)
 assert.match(sheets.at(-1).html,/aria-current="true"/);assert.match(sheets.at(-1).html,/<mark>/)
 assert.match(CI.sourceButton(ref),/data-ci-src="chat:cb_/);assert.equal(CI.sourceButton('task:1'),'')
 // Deleting the batch rejects its open proposals.
 const r=await CI.remove(list[0].id)
 assert.equal(r.rejected,added.length)
 assert.equal(ctx.s.inbox.filter(x=>x.status==='open'&&x.source.kind==='chat').length,0)
 assert.equal((await CI.batches()).length,0)
})
test('往年资料：订单、班级这类表也认得，说明、例子和表名都用公司自己的叫法',async()=>{
 for(const word of ['订单','班级']){
  const {CI,root,ctx}=load({designs:()=>false,deskSay:v=>String(v).replaceAll('项目',word)})
  CI.open('');await CI._run('mode:data');assert.match(root.innerHTML,new RegExp(word+'清单'));assert.doesNotMatch(root.innerHTML,/项目|材料价格/)
  // The example on the page is a table it can read.
  const shown=/placeholder="比如从表格复制：\n([^"]*)"/.exec(root.innerHTML)[1];CI.open(shown);await CI._run('next1')
  assert.equal(CI._state().table.kind,'project');assert.match(root.innerHTML,new RegExp('认成了 <b>'+word+'清单</b>'));assert.doesNotMatch(root.innerHTML,/项目清单/)
  await CI._run('next2');await CI._run('start:rules');assert.equal(ctx.s.inbox[0].kind,'project');assert.equal(ctx.s.inbox[0].payload.name,shown.split('\n')[1].split('\t')[0])
 }
})
test('往年资料：表格认成项目清单，自由文本按段落；格式拿不准时让老板选',async()=>{
 const {CI,root,ctx}=load()
 CI.open('项目名称\t客户\t电话\n样板茶舍\t乙女士\tTEST-02\n')
 assert.equal(CI._state().mode,'data','粘贴表格自动切到往年资料')
 await CI._run('next1')
 assert.match(root.innerHTML,/项目清单/);assert.match(root.innerHTML,/联系方式不会放进去/)
 await CI._run('next2');await CI._run('start:rules')
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.s.inbox[0].payload)),{name:'样板茶舍',brief:'客户：乙女士'})
 CI.open('');await CI._run('mode:data')
 CI._state().text='以后所有立面图都要标插座和开关位置。\n\n今年返工最多的是餐厅立面。'
 await CI._run('next1')
 assert.equal(CI._state().source,'prose');assert.match(root.innerHTML,/按段落分成/)
 CI.open('今天开会\n下午见\n好的')
 await CI._run('next1')
 assert.equal(CI._state().choosing,true);assert.match(root.innerHTML,/拿不太准是哪种格式/)
 await CI._run('fmt:colon')
 CI.open('');await CI._run('next1')
 assert.match(CI._state().error,/先粘贴一段内容/)
})
test('所内版：助手开通了就写清内容发到哪、多少字、分几批，可选姓名换代号；出了问题把原因摆出来',async()=>{
 let refuse=true,posted=null
 const api=async(path,opts,ctx)=>{
  if(path==='chat/batches'&&opts.method==='GET')return {items:[],ai:{available:true,state:'ready',host:'工作台发行方的模型服务',local:false},names:{}}
  if(path==='chat/check')return {duplicates:0,found:[],batches:[]}
  if(path==='chat/batches'&&opts.method==='POST'){
   if(refuse){const e=Error('助手的使用期到了。联系给你开通的人续期，工作台里的记录都还在');e.status=409;throw e}
   posted=opts.body
   return {batch:{id:'cb_1',name:opts.body.name,status:'running',stats:{added:0},ai:{parts:1,done:0,failed:0,queued:1,skipped:0}},duplicates:0,added:0,skipped:0,rules:{count:5}}
  }
  if(path==='chat/batches/cb_1')return {batch:{id:'cb_1',name:'群',status:'done',stats:{added:7},ai:{parts:1,done:1,failed:0,queued:0,skipped:0}},parts:[{i:0,from:1,to:13,status:'done',items:7}]}
  if(path==='state')return {state:ctx.s,day:DAY}
  throw Error('没想到的请求 '+path)
 }
 const {CI,root,calls}=load({served:true,api})
 CI.open(ChatParse.sample(DAY))
 await new Promise(r=>setImmediate(r))
 await CI._run('next1');await CI._run('next2')
 const html=root.innerHTML
 assert.match(html,/内容会发到 工作台发行方的模型服务 处理/);assert.match(html,/预计分 1 批/);assert.match(html,/再让助手整理一遍/)
 assert.match(html,/项目名、电话、门牌号换成代号再发/);assert.match(html,/也只进「待确认」/)
 CI._state().mask=true
 await CI._run('start:ai')
 assert.match(root.innerHTML,/使用期到了/);assert.equal(posted,null)
 refuse=false;await CI._run('start:ai')
 assert.equal(posted.ai.on,true);assert.equal(posted.ai.mask,true);assert.equal(posted.source,'chat');assert.equal(posted.format,'name-time')
 assert.deepEqual(JSON.parse(JSON.stringify(posted.map['橙鹿'])),{type:'staff',id:'u2'})
 assert(posted.text.includes('周四前发我'),'原文交给工作台在那边保存与整理')
 for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))
 assert(calls.some(([p])=>p==='chat/batches/cb_1'),'会去看进度')
 assert.match(text(root.innerHTML),/已整理 1 \/ 1 批/)
 assert(!/JSON|token|台账|\brev\b/i.test(text(html)),'界面不出现技术词')
})
test('转义：说话人、文件名、批次名里的尖括号都不会变成标签',async()=>{
 const evil='<img src=x onerror=alert(1)>'
 const {CI,root,ctx}=load({Settings:{register(){}}})
 CI.open(evil+' 2026/12/18 9:15\n好的我周四发你\n'+evil+' 2026/12/18 9:16\n'+evil)
 await CI._run('next1')
 assert(!root.innerHTML.includes('<img'),'对号入座')
 await CI._run('next2')
 CI._state().name=evil
 await CI._run('start:rules')
 assert(!root.innerHTML.includes('<img'),'结果')
 ctx.setData.import={items:[{id:'cb_x',name:evil,count:2,range:{from:'2026-12-18',to:'2026-12-18'},status:'done',stats:{added:1},error:evil}]}
 const sec=CI._section()
 assert(!sec.includes('<img')&&sec.includes('&lt;img'))
 assert.match(sec,/data-act="set:import:del:cb_x"/);assert.match(sec,/data-act="set:import:open"/)
})

test('跳过的人不进规则、原文或默认批次名，空批次可以返回',async()=>{
 const {CI,root}=load({showcase:true})
 const input='灰鲸：不应保留的样例文字\n我：蓝雀，明天把光影庭院的图发给我\n蓝雀：我周四上午发你\n橙鹿：我周五再发一份给你'
 CI.open(input)
 await CI._run('fmt:colon')
 const w=CI._state()
 w.rows.find(r=>r.name==='灰鲸').type='ignore'
 w.project=''
 await CI._run('next2')
 assert.equal(w.freshMessages.length,3)
 assert(!w.name.includes('灰鲸'))
 assert(!w.preview.some(x=>x.payload.project))
 assert.match(text(root.innerHTML),/已排除 1 条/)
 await CI._run('start:rules')
 const raw=await CI._local.messages(CI._state().result.batch.id)
 assert.deepEqual(Array.from(raw,m=>m.n),[2,3,4])
 CI.open(input);await CI._run('fmt:colon')
 for(const r of CI._state().rows)r.type='ignore'
 await CI._run('next2')
 assert.equal(CI._state().step,2)
 assert.match(CI._state().error,/至少一位/)
})
test('没有助手、只接了自己的 AI：可以交给它；投递失败时显示错误并允许重试；两样都没有就只按规则，并指去开通',async()=>{
 let failed=true
 const posted=[]
 const api=async(p,opt)=>{
  if(p==='chat/batches'&&opt.method==='GET')return {items:[],ai:{available:false,state:'unset'},names:{}}
  if(p==='chat/batches'&&opt.method==='POST'){
   if(failed)throw Error('本机暂时忙')
   posted.push(opt.body)
   return {batch:{id:'cb_123456',name:'示例',status:'waiting',stats:{added:0}}}
  }
  return {}
 }
 const at3=async extra=>{
  const x=load({served:true,api,...extra})
  x.CI.open(ChatParse.sample(DAY));await new Promise(r=>setImmediate(r))
  await x.CI._run('next1');await x.CI._run('next2')
  return x
 }
 const MyAI={SAY:'处理工作台',connected:()=>true,queue:async()=>({jobs:[{id:'extract:cb_123456#0',title:'一块'}]})}
 const {CI,root}=await at3({MyAI})
 assert.match(root.innerHTML,/start:queue/);assert.doesNotMatch(root.innerHTML,/start:ai|粘贴回|贴回来/)
 await CI._run('start:queue')
 assert.match(root.innerHTML,/本机暂时忙/);assert.equal(CI._state().busy,false)
 failed=false
 await CI._run('start:queue')
 assert.equal(posted[0].ai.mine,true);assert.match(root.innerHTML,/有 1 块放进了「待处理」/)
 const opened=[],alone=await at3({MyAI:{...MyAI,connected:()=>false},Assistant:{openSettings:()=>opened.push('assistant')}})
 assert.doesNotMatch(alone.root.innerHTML,/start:queue|start:ai/);assert.match(alone.root.innerHTML,/start:rules/);assert.match(alone.root.innerHTML,/去开通助手/)
 await alone.CI._run('aiSettings');assert.deepEqual(opened,['assistant'])
})
test('上一次窗口的迟到响应不会改写本次选择',async()=>{
 const deferred=[]
 const {CI}=load({served:true,api:()=>new Promise(r=>deferred.push(r))})
 CI.open('第一批');CI.open(ChatParse.sample(DAY));await CI._run('next1')
 const row=CI._state().rows.find(x=>x.name==='橙鹿')
 Object.assign(row,{manual:true,type:'ignore'})
 deferred[0]({names:{橙鹿:{type:'self'}}})
 deferred[1]({names:{橙鹿:{type:'staff',id:'u2'}}})
 await new Promise(r=>setImmediate(r))
 assert.equal(CI._state().rows.find(x=>x.name==='橙鹿').type,'ignore')
})
test('浏览器删除原文时在同一笔 IndexedDB 事务里删除批次和消息',async()=>{
 const operations=[]
 const db={transaction(stores,mode){
  const tx={objectStore:n=>({delete:key=>operations.push([n,key]),put:()=>operations.push([n,'put'])})}
  queueMicrotask(()=>tx.oncomplete())
  return tx
 }}
 const indexedDB={open(){const q={result:db};queueMicrotask(()=>q.onsuccess());return q}}
 const {CI}=load({indexedDB})
 await CI._local.put({id:'cb_a'},[])
 await CI._local.remove('cb_a')
 assert.deepEqual(operations,[['batches','put'],['messages','put'],['batches','cb_a'],['messages','cb_a']])
})
