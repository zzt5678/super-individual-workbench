// One AI for the whole workbench: work that arrives by itself (watched folders, the 收件夹, imports that had to wait) is
// done by the assistant as soon as it is active, and what an older version left behind is asked about or shown, not run.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,readFileSync,realpathSync,utimesSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import vm from 'node:vm'
import {boot,scripted,temp,until} from './one-ai.mjs'
const sorted=t=>scripted(t,(body,user)=>JSON.stringify([...user.matchAll(/([^\s：]+)：(周[一二三四五]给你[^\n]*)/g)].map(m=>({kind:'waiting',payload:{who:m[1],body:m[2]},quote:m[2],speaker:m[1],confidence:0.9}))))
const chat=(who,what)=>'[2026-12-18 09:00] '+who+'：'+what+'\n[2026-12-18 09:01] 我：好'
const old=file=>{const t=(Date.now()-60000)/1000;utimesSync(file,t,t)}
const open=async api=>(await api('GET','state',undefined,'private')).v.state.inbox.filter(x=>x.status==='open')
test('助手开通后自己把活干了：没助手时按规则先放着的、收件夹里的文件；老板给了自己 AI 的那批不动',async t=>{
 const folder=temp(t,'one-ai-pick-'),key=randomBytes(32).toString('hex'),fake=await sorted(t)
 const off=await boot(t,{folder,key})
 // Two imports: one the boss gave to his own AI, one in a layout only a model can read.
 const mine=await off.api('POST','chat/batches',{name:'给我的 AI',source:'chat',text:chat('金燕','周二给你五金样品'),ai:{mine:true}},'private')
 assert.equal(mine.v.batch.status,'waiting')
 const drop=join(folder,'收件夹');mkdirSync(drop,{recursive:true})
 const file=join(drop,'木作群.txt');writeFileSync(file,chat('绿竹','周四给你木作报价'));old(file)
 await off.api('GET','queue',undefined,'private')
 assert(existsSync(file),'没有助手时留在收件夹里');assert.equal(fake.hits,0)
 await off.close()
 const on=await boot(t,{folder,key,endpoint:fake.endpoint})
 await on.api('GET','queue',undefined,'private')
 await until(async()=>(await open(on.api)).some(x=>/木作报价/.test(x.payload.body||'')))
 assert(!existsSync(file),'读过的文件移走了');assert(fake.bodies.some(b=>b.includes('木作报价')))
 await until(async()=>(await on.api('GET','chat/batches',undefined,'private')).v.items.every(b=>b.status!=='running'))
 assert(!fake.bodies.some(b=>b.includes('五金样品')),'那一批是老板交给自己 AI 的')
 assert.equal((await on.api('GET','chat/batches',undefined,'private')).v.items.find(b=>b.name==='给我的 AI').status,'waiting')
 // The boss can still hand it over: 继续 sends it to the assistant.
 assert.equal((await on.api('POST','chat/batches/'+mine.v.batch.id+'/resume',{},'private')).code,200)
 await until(async()=>(await open(on.api)).some(x=>/五金样品/.test(x.payload.body||'')))
})
test('整理到一半用不了助手：剩下的停住说明原因，能用了自己接着来，不算失败',async t=>{
 const folder=temp(t,'one-ai-hold-'),key=randomBytes(32).toString('hex'),fake=await sorted(t)
 const a=await boot(t,{folder,key,endpoint:fake.endpoint})
 fake.mode='slow'
 const big=Array.from({length:120},(_,i)=>'[2026-12-18 '+String(8+Math.floor(i/60)).padStart(2,'0')+':'+String(i%60).padStart(2,'0')+'] 橙鹿：第 '+i+' 条，'+'现场照片我整理一下，'.repeat(12)).join('\n')
 const r=await a.api('POST','chat/batches',{name:'大文件',source:'chat',text:big,ai:{on:true}},'private')
 assert.equal(r.code,201,JSON.stringify(r.v));assert(r.v.batch.ai.parts>1)
 // The assistant is switched off while the second piece still waits.
 const db=a.store.db;db.prepare("UPDATE chat_batches SET status='paused',meta=json_set(meta,'$.hold',1) WHERE id=?").run(r.v.batch.id)
 await until(()=>fake.hits>0);await new Promise(ok=>setTimeout(ok,500))
 fake.mode='ok'
 const done=await until(async()=>{const b=(await a.api('GET','chat/batches',undefined,'private')).v.items.find(x=>x.id===r.v.batch.id);return b.status==='done'&&b})
 assert.equal(done.ai.failed,0);assert.equal(done.ai.done,done.ai.parts)
})
test('旧版本附加的聊天记录文件夹：不声不响地停下不行，也不擅自交出去；先问一次，点头后助手接着整理，移出名单就不再提',async t=>{
 const folder=temp(t,'one-ai-watch-'),key=randomBytes(32).toString('hex'),fake=await sorted(t),ext=temp(t,'one-ai-ext-'),ext2=temp(t,'one-ai-ext2-')
 for(const [d,who] of [[ext,'绿竹'],[ext2,'金燕']]){writeFileSync(join(d,'群.txt'),chat(who,'周四给你报价单'));old(join(d,'群.txt'))}
 const x=await boot(t,{folder,key,endpoint:fake.endpoint})
 const at=(id,p,label)=>({id,path:realpathSync(p),label,on:true,localOnly:true,identity:'old'})
 x.store.setSetting('watch.dirs',[at('w_old1',ext,'项目群'),at('w_old2',ext2,'供应商')])
 const list=async()=>(await x.api('GET','watch',undefined,'private')).v.dirs
 assert.deepEqual((await list()).map(v=>[v.id,v.ask]),[['w_old1',true],['w_old2',true]])
 await x.api('POST','watch/scan',{},'private');await x.api('GET','queue',undefined,'private')
 await new Promise(ok=>setTimeout(ok,150))
 assert.equal(fake.hits,0,'没点头之前一个字都不发');assert.equal((await open(x.api)).length,0)
 assert.equal((await x.api('POST','watch/w_old1',{allow:true},'private')).code,200)
 assert.equal((await x.api('POST','watch/w_old2/remove',{},'private')).code,200)
 assert.deepEqual((await list()).map(v=>[v.id,v.ask]),[['w_old1',undefined]])
 await x.api('POST','watch/scan',{},'private');await x.api('GET','queue',undefined,'private')
 await until(async()=>(await open(x.api)).some(v=>/报价单/.test(v.payload.body||'')))
 assert(fake.bodies.every(b=>!b.includes('金燕')),'移出名单的没有读');assert.match(readFileSync(join(ext,'群.txt'),'utf8'),/报价单/)
})
test('旧版本装的程序：不再由工作台打开，但说得出在哪；本机助手和授权的接口都没有了',async t=>{
 const folder=temp(t,'one-ai-old-'),x=await boot(t,{folder})
 assert.deepEqual((await x.api('GET','ops/status')).v.oldApps,[])
 const dir=join(folder,'StudioApps','App-cli1');mkdirSync(dir,{recursive:true})
 writeFileSync(join(folder,'deployments.local.json'),JSON.stringify([{id:'cli1',name:'客户登记'},{id:'gone',name:'删掉的'}]))
 assert.deepEqual((await x.api('GET','ops/status')).v.oldApps,[{name:'客户登记',dir}])
 for(const [m,p] of [['GET','desk/status'],['GET','agent/status'],['GET','provision'],['GET','managed/status'],['GET','projects']])assert.equal((await x.api(m,p)).code,404,p)
 for(const p of ['/assistant','/desk'])assert.equal((await fetch(x.root+p,{headers:{Authorization:'Bearer '+x.key}})).status,404,p)
})
test('信息源页：旧文件夹问一句「让助手整理吗」，两个按钮各办一件事；页面一打开就先问清助手能不能用',async()=>{
 const src=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8'),calls=[],said=[],online={served:true,showcase:false,offline:false,localSeat:true,space:'own'}
 let dirs=[{id:'w1',path:'/虚构/群聊',label:'项目群',on:true,ask:true},{id:'w2',path:'/虚构/旧的',label:'旧的',on:true,ask:true}]
 const api=async(path,o)=>{if(o?.body)calls.push([path,o.body]);if(path==='watch/w1')dirs=dirs.map(x=>x.id==='w1'?{...x,ask:undefined}:x);if(path==='watch/w2/remove')dirs=dirs.filter(x=>x.id!=='w2');return {dirs}}
 const h=v=>String(v??'').replace(/[&<>"]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[x])
 const c={h,console,setTimeout:()=>0,notice:t=>said.push(t),api,document:{addEventListener(){},getElementById:()=>null}}
 vm.runInNewContext(src('watch-ui.js')+'\n;globalThis.UI=WatchUI',c)
 await c.UI.load(online)
 const html=c.UI.render(online);assert.match(html,/让助手整理「项目群」吗？/);assert.match(html,/set:watch:allow:w1"[^>]*>(?:<svg.*?<\/svg>)?(?:<span>)?可以/);assert.match(html,/set:watch:remove:w2"/);assert.match(html,/会发给助手用的模型/)
 await c.UI.act('allow:w1');await c.UI.act('remove:w2')
 assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['watch/w1',{allow:true}],['watch/w2/remove',{}]],'不用了：点一次就移出')
 assert.match(said[0],/助手会接着整理/);assert.doesNotMatch(c.UI.render(online),/吗？/)
 assert.match(src('app.js'),/await loadSpace\(\);if\(served&&typeof Assistant!=='undefined'\)Assistant\.refresh\(\)/)
})
