// What a question costs, and how often the boss is asked: tools on the shelf, old lookups told in short, a 现场 that is not
// repeated, and the three ways of being asked. The model is a scripted loopback server.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore} from '../src/store.mjs'
import {createAgent} from '../src/brain/agent.mjs'
import {createModel,tokensOf} from '../src/brain/model.mjs'
import {createMemory} from '../src/brain/memory.mjs'
import {openSessions} from '../src/brain/session.mjs'
import {TOOLS,effectOf,toolList} from '../src/brain/tools.mjs'
import {MORE,SHELF,calledIn,shelfOf} from '../src/brain/shelf.mjs'
import {fakeModel} from './fake-model.mjs'
const DAY='2026-12-28',names=l=>l.map(d=>d.function.name),call=(name,args={})=>({calls:[{name,args}]})
// run: what a stubbed tool does; every other tool of the real list answers 「好」.
async function setup(t,steps,{run={},model:change=m=>m,limits}={}){
 const fake=await fakeModel(steps);t.after(()=>fake.close())
 const dir=mkdtempSync(join(tmpdir(),'thrift-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStore(dir);t.after(()=>store.close())
 const sessions=openSessions(store,{}),model=createModel({folder:dir,env:{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake',STUDIO_CHAT_CONTEXT:'1000000'},backoff:1}),log=[],errors=[]
 const tools={TOOLS,toolList,effectOf,checkArgs:()=>'',runTool:async(n,a,ctx)=>{log.push(n+(ctx.approved?'!':''));try{return {ok:true,...await (run[n]||(()=>({data:'好'})))(a,ctx)}}catch(e){return {ok:false,error:e.message}}}}
 const agent=createAgent({store,model:change(model),sessions,memory:createMemory({sessions,model}),tools,limits,log:{error:(k,e)=>errors.push(k+' '+(e?.stack||e)),warn(){}},firm:()=>'示例小店'})
 let n=0;const say=async(text,o={})=>{const r=agent.send('private',{id:'turn_'+String(++n).padStart(6,'0'),thread:o.thread||'thread_0001',text},{day:DAY,...o.opt}).run;await r.done;return r}
 t.after(()=>assert.deepEqual(errors,[]))
 return {fake,store,sessions,agent,say,log,trust:v=>store.setSetting('desk.prefs',{trust:v}),sent:i=>fake.seen.at(i).body}
}
// ---------- the shelf ----------
test('不常用的工具先只列一行：说到了、用过了、拿来了才整份带上，一件都不少',()=>{
 const defs=toolList(),all=names(defs),put=new Set(SHELF.flatMap(g=>g.names)),s=shelfOf({defs})
 for(const n of put)assert.ok(all.includes(n),n)
 const first=s.tools();assert.deepEqual(names(first),[...all.filter(n=>!put.has(n)),MORE]);assert.ok(tokensOf(first)<tokensOf(defs)*.62,'少了四成以上')
 assert.equal(s.tools(),first,'没有变就是同一份，厂商那边能命中缓存')
 const said=JSON.stringify(first.at(-1));for(const g of SHELF)assert.ok(said.includes(g.say))
 assert.equal(s.take({name:'find',args:{}}),null);assert.equal(s.take({name:MORE,args:{which:['没有这类']}}).ok,false)
 const got=s.take({name:MORE,args:{which:['文档','device']}});assert.match(got.content,/write_document、edit_file、device/)
 assert.deepEqual(names(s.tools()).slice(0,first.length),names(first),'新拿来的接在后面，前面不动');assert.ok(names(s.tools()).includes('write_document'))
 for(const n of put)s.saw(n);assert.deepEqual(names(s.tools()).filter(n=>n!==MORE).sort(),[...all].sort())
 // A post with a list of its own has that list and no shelf.
 assert.deepEqual(names(shelfOf({defs:toolList({agent:{tools:['routine']}}),whole:true}).tools()),names(toolList({agent:{tools:['routine']}})))
})
test('平常的话认得出要用哪几样；一句家常不会把整架子搬下来',()=>{
 const down=t=>[...shelfOf({defs:toolList(),texts:[t]}).down].join(' ')
 for(const [t,want] of [['给李总出一份报价','文档'],['把这份合同第三条改成三个月','文档'],['写个通知，明天放假','文档'],['做一张应收表发我','文档'],['把 Kutt 装到这台电脑上','电脑'],['帮我搭个客户登记页','电脑'],['看看那台服务器磁盘还剩多少','设备'],['每周五下午提醒我看应收','定时'],['盯着这个网页，有变化告诉我','定时'],['建一本材料台账','建台账'],['以后都按这个流程来','存做法']])assert.ok(down(t).split(' ').includes(want),t+' → '+down(t))
 for(const t of ['你好','今天有什么要紧的','谁手上活最多','橙鹿今天请假','让蓝雀周五前把主卧尺寸给我','谢谢','王总欠我多少钱'])assert.equal(down(t),'',t)
})
test('没摆出来的也叫得动：先拿再用、直接用都行，拿过的这个对话里一直在',async t=>{
 const x=await setup(t,[call(MORE,{which:['定时']}),call('routine',{action:'list'}),'好了。',call('device',{op:'list'}),'看过了。','嗯。'])
 const a=await x.say('老样子');assert.deepEqual(x.log,['routine']);assert.deepEqual(a.turn.items.map(i=>i.k),['tool','text'],'拿工具这一步老板看不到')
 const has=(i,n)=>names(x.sent(i).tools).includes(n);assert.equal(has(0,'routine'),false);assert.equal(has(1,'routine'),true)
 await x.say('那边呢');assert.equal(has(3,'routine'),true,'下一句还在');assert.equal(has(3,'device'),false);assert.equal(x.log.at(-1),'device');assert.equal(has(4,'device'),true)
 assert.deepEqual(calledIn([{tool_calls:[{function:{name:MORE,arguments:'{"which":["设备"]}'}},{function:{name:'find',arguments:'{}'}},{function:{name:MORE,arguments:'坏的'}}]}]),['device','find'])
})
// ---------- what goes along ----------
test('几句以前查到的只留个头，刚才那一句的还是整份；不到时候一个字都不动，前面能一直命中缓存',async t=>{
 const big='料'.repeat(9000),x=await setup(t,[...Array.from({length:6},(_,i)=>[call('find',{query:'第'+i+'样'}),'第 '+i+' 样看过了。']).flat()],{run:{find:()=>({data:big})},limits:{settleAt:12000}})
 for(let i=0;i<6;i++)await x.say('查第 '+i+' 样')
 const results=i=>x.sent(i).messages.filter(m=>m.role==='tool').map(m=>m.content.length>5000)
 assert.deepEqual(results(3),[true,true]);assert.deepEqual(results(5),[true,true,true],'还没攒够，全都在')
 assert.deepEqual(results(7),[false,false,true,true],'攒够了，最老的两份一起缩短');assert.deepEqual(results(9),[false,false,true,true,true]);assert.match(x.sent(7).messages.find(m=>m.role==='tool').content,/需要就重新查/)
 for(const [a,b] of [[1,2],[3,4],[7,8]]){const p=x.sent(a).messages,q=x.sent(b).messages;assert.deepEqual(q.slice(0,p.length),p,'第 '+b+' 次的开头和前一次一样')}
 const kept=x.sent(-1).messages.filter(m=>m.role==='assistant'&&m.content).map(m=>m.content);for(let i=0;i<5;i++)assert.ok(kept.some(c=>c.includes('第 '+i+' 样看过了')),'说过的话都在')
})
test('现场只写有变化的：专线整段带着对话时也一样，老办法带不全的才每次重写',async t=>{
 const line=keeps=>m=>({...m,config:()=>({...m.config(),link:true}),keeps:()=>keeps}),scenes=x=>x.fake.seen.map(v=>v.body.messages.at(-1).content)
 for(const keeps of [true,false]){
  const x=await setup(t,['好。','好。'],{model:line(keeps)});x.store.apply('private',{type:'import',rows:[{accountRef:'g/c1',name:'橙鹿',nick:'橙鹿',role:'设计',groups:['群']}]},{on:DAY})
  await x.say('在吗');await x.say('还在吗');const [a,b]=scenes(x);assert.match(a,/【员工】/);assert.equal(b.includes('【员工】'),!keeps)
 }
})
// ---------- how often he is asked ----------
const cards=r=>r.turn.items.filter(i=>i.k==='approval').map(i=>i.status),ask=(approval,done)=>async(a,ctx)=>{if(!ctx.approved)return {data:{waiting:1},stop:!!approval.resume,approval:{title:'这件事',lines:['一行'],guard:'g',...approval}};if(ctx.guard!=='g')throw Error('变了');return done?done(ctx):{data:'做了',brief:'做了'}}
const write=ctx=>{const w=ctx.write({type:'o-entry',owner:'self',body:'记一笔'},{ref:id=>'todo:'+id});return {data:'写了',receipts:[w.receipt]}}
test('授权模式：每次问我、常规的直接办、都直接办；要填的和删了找不回来的，哪一种都问',async t=>{
 const run={save_person:ask({},write),workshop:ask({resume:true}),run_command:ask({code:'docker ps',warn:'在外面',resume:true}),device:ask({code:'rm -rf /data',warn:'删了找不回来',must:true,resume:true}),save_ledger:ask({form:[{name:'k',label:'密钥'}],resume:true})}
 const tried={ask:{save_person:0,workshop:0,run_command:0,device:0,save_ledger:0},usual:{save_person:1,workshop:1,run_command:0,device:0,save_ledger:0},all:{save_person:1,workshop:1,run_command:1,device:0,save_ledger:0}}
 for(const [mode,want] of Object.entries(tried))for(const [name,direct] of Object.entries(want)){
  const x=await setup(t,[call(name,{}),'说完了。','说完了。'],{run});if(mode!=='ask')x.trust(mode)
  const r=await x.say('去办');assert.equal(x.log.includes(name+'!'),!!direct,mode+' '+name)
  assert.deepEqual(cards(r),direct?name==='run_command'?['approved']:[]:['open'],mode+' '+name)
  if(!direct)continue
  const told=x.sent(1).messages.at(-1).content;assert.match(told,/这一步已经办了/);assert.doesNotMatch(told,/等老板点确认/);assert.match(r.turn.items.find(i=>i.k==='tool').brief,/按你的设置直接办了/)
  if(name==='save_person'){assert.equal(r.turn.items.find(i=>i.k==='receipt').undo,true);x.agent.undo('private',r.turn.items.find(i=>i.k==='receipt').id,{day:DAY});assert.equal(x.store.get('private',DAY).office.jots.length,0)}
  if(name==='run_command'){const a=x.sessions.approvals('private','thread_0001','approved');assert.equal(a.length,1);assert.equal(a[0].code,'docker ps')}
 }
})
test('没有人看着的定时任务最多办常规的；外面的 AI 那边的对话哪种都问；情况变了还是回来问',async t=>{
 const run={save_person:ask({},write),run_command:ask({code:'ls',warn:'在外面'})}
 const x=await setup(t,[call('save_person'),call('run_command'),'好。'],{run});x.trust('all')
 const r=await x.say('到点了',{opt:{routine:{name:'晨报'}}});assert.ok(x.log.includes('save_person!'));assert.equal(x.log.includes('run_command!'),false);assert.deepEqual(cards(r),['open'])
 const y=await setup(t,[call('save_person'),'好。'],{run});y.trust('all');assert.deepEqual(cards(await y.say('办',{thread:'gw_abcdefgh'})),['open'])
 let n=0;const z=await setup(t,[call('save_person'),'好。'],{run:{save_person:async()=>({data:'',approval:{title:'第 '+ ++n+' 版',lines:[],guard:String(n)}})}});z.trust('all')
 const c=await z.say('办');assert.deepEqual(cards(c),['open']);assert.equal(c.turn.items.find(i=>i.k==='approval').title,'第 2 版')
})
test('一段脚本先办了一部分、剩下的要点头：直接办的时候两部分的回执都在；没办成的照实说',async t=>{
 let bad=false;const x=await setup(t,[call('run_code',{}),'好。',call('run_code',{}),'好。'],{run:{run_code:async(a,ctx)=>{if(!ctx.approved)return {...write(ctx),approval:{title:'剩下 3 件',lines:[],guard:'g'}};if(bad)throw Error('那个人已经离岗');return write(ctx)}}});x.trust('usual')
 const r=await x.say('办');assert.equal(r.turn.items.filter(i=>i.k==='receipt').length,2);assert.deepEqual(cards(r),[])
 bad=true;const y=await x.say('再办');assert.equal(y.turn.items.filter(i=>i.k==='receipt').length,1);assert.match(x.fake.seen.flatMap(v=>v.body.messages).filter(m=>m.role==='tool').at(-1).content,/「剩下 3 件」没办成：那个人已经离岗/)
})
