// How the assistant works through a job (docs/brain.md §4): it carries on until it is done, asks what is missing in one
// go, hands parts to helpers that work side by side, and finds what the boss sent in another conversation.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {app} from '../src/server.mjs'
import {contextBlock,systemPrompt} from '../src/brain/prompt.mjs'
import {fakeModel} from './fake-model.mjs'
const KEY='k'.repeat(32),of=(t,k)=>t.items.filter(x=>x.k===k),words=t=>of(t,'text').map(x=>x.text).filter(Boolean).join('|'),results=b=>b.messages.filter(m=>m.role==='tool').map(m=>m.content)
async function boot(t,answer){
 const fake=await fakeModel([b=>b.tools?answer(b):'{}']),folder=mkdtempSync(join(tmpdir(),'ways-'))
 const server=app({folder,key:KEY,maintenance:false,home:folder,brainOptions:{env:{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1,retries:0},workshop:false}}});await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/',head={Authorization:'Bearer '+KEY,'X-Studio-Space':'private','Content-Type':'application/json'}
 t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections()});await fake.close();await wait(20);rmSync(folder,{recursive:true,force:true})})
 await fetch(base+'brain/consent',{method:'POST',headers:head,body:'{"on":true}'})
 let n=0;const store=server.studio.store
 const send=async(name,bytes)=>(await (await fetch(base+'brain/files',{method:'POST',headers:{...head,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(name)},body:bytes})).json())
 const say=async(text,{thread='thread_0001',files=[]}={})=>{const r=await fetch(base+'brain/send',{method:'POST',headers:head,body:JSON.stringify({id:'turn_'+String(++n).padStart(6,'0'),thread,text,files})});return (await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6))).at(-1).turn}
 return {say,send,fake,store,put:c=>store.apply('private',c,{actor:'owner'}).state}
}
test('步骤没办完就说完了：接着办，办完只留完整的回答；忘了打勾的不重说一遍',async t=>{
 const steps=[{calls:[{name:'plan',args:{items:[{text:'记待办',status:'done'},{text:'排日程'}]}}]},'待办记好了。',b=>{assert.match(b.messages.at(-1).content,/没打勾的：排日程/);return {calls:[{name:'add_work',args:{items:[{title:'周一量房'}]}},{name:'plan',args:{items:[{text:'记待办',status:'done'},{text:'排日程',status:'done'}]}}]}},'待办和日程都记好了。']
 const x=await boot(t,b=>{const s=steps.length>1?steps.shift():steps[0];return typeof s==='function'?s(b):s}),r=await x.say('记个待办，再排上量房')
 assert.equal(words(r),'待办和日程都记好了。');assert.equal(of(r,'receipt').length,1);assert(r.items.findIndex(i=>i.k==='receipt')<r.items.findIndex(i=>i.k==='text'&&i.text),'回答在办完的事下面')
 const l=[{calls:[{name:'plan',args:{items:[{text:'看一眼'}]}}]},'今天没有要紧的事。','不用改'],y=await boot(t,()=>l.length>1?l.shift():l[0]),s=await y.say('今天有什么事')
 assert.equal(words(s),'今天没有要紧的事。');assert.equal(y.fake.seen.filter(v=>v.body.tools).length,3)
})
test('几个问题一次问完，一张卡；排在前面的先办掉',async t=>{
 const x=await boot(t,()=>({calls:[{name:'add_work',args:{items:[{title:'给方老板回电话'}]}},{name:'ask',args:{questions:[{question:'管理费按多少算？',options:[{label:'8%'},{label:'10%'}]},{question:'拆旧算不算在内？',options:[{label:'算'},{label:'不算'}]}]}}]})),r=await x.say('给半日咖啡报个价')
 const q=of(r,'ask');assert.equal(q.length,1);assert.equal(q[0].question,'管理费按多少算？');assert.deepEqual(q[0].more.map(v=>[v.question,v.options.map(o=>o.label)]),[['拆旧算不算在内？',['算','不算']]]);assert.equal(of(r,'receipt').length,1);assert.equal(r.status,'done')
})
test('临时帮手：不用事先设岗位，几个同时干；各自办的事都有回执，老板看得到谁在干什么',async t=>{
 let now=0,peak=0
 const x=await boot(t,b=>{
  const main=/内置助手，替/.test(b.messages[0].content),done=results(b)
  if(main)return done.length?(assert.equal(done.length,2),assert.match(done[0],/甲家：单价 280/),assert.match(done[1],/乙家：单价 260/),'乙家便宜 20。'):{calls:['甲','乙'].map(n=>({name:'delegate',args:{title:'看'+n+'家',task:'看'+n+'家的报价，记一条待办'}}))}
  const who=/看甲家/.test(b.messages.at(-1).content)||b.messages.some(m=>/看甲家/.test(m.content||''))?'甲':'乙'
  assert.match(b.messages[0].content,/内置助手的帮手/);assert.equal(b.tools.some(d=>['ask','plan','delegate'].includes(d.function.name)),false);assert(b.tools.some(d=>d.function.name==='add_work'))
  if(done.length)return {text:who+'家：单价 '+(who==='甲'?280:260),slow:3}
  now++;peak=Math.max(peak,now);setTimeout(()=>now--,40);return {text:'',calls:[{name:'add_work',args:{items:[{title:who+'家待回复'}]}}],slow:10}
 })
 const r=await x.say('比一下甲乙两家');assert.equal(words(r),'乙家便宜 20。');const h=of(r,'agent');assert.deepEqual(h.map(i=>[i.name,i.task,i.status]),[['帮手','看甲家','done'],['帮手','看乙家','done']]);assert.equal(of(r,'receipt').length,2);assert.equal(peak,2,'两个一起在干')
})
test('以前对话里发过的文件：说名字就能打开，也搜得到里面的内容；同名的取最新一份',async t=>{
 const x=await boot(t,b=>{const said=b.messages.findLast(m=>m.role==='user').content,done=results(b);if(!/翻出来/.test(said))return '收到。';return done.length<2?{calls:[{name:'read_file',args:{file:'甲家报价.csv'}},{name:'find',args:{query:'岩板'}}]}:'找到了。'})
 const old=await x.send('甲家报价.csv',Buffer.from('品名,单价\n岩板,300\n'));await x.say('先存着',{files:[old.id]});await wait(5)
 const fresh=await x.send('甲家报价.csv',Buffer.from('品名,单价\n岩板,280\n'));await x.say('新的一份',{thread:'thread_0002',files:[fresh.id]})
 await x.say('把甲家的报价翻出来',{thread:'thread_0003'});const [file,found]=results(x.fake.seen.filter(v=>v.body.tools).at(-1).body)
 assert.match(file,/280/);assert.doesNotMatch(file,/300/);assert.match(file,/那次对话里发的/);assert.match(file,/同名的有几份/);assert.match(found,/甲家报价\.csv/)
})
test('没有出处的钱数：照写，但告诉它核对；不挡着',async t=>{
 const l=[{calls:[{name:'save_ledger',args:{name:'应收款',columns:[{name:'客户',type:'text'},{name:'金额',type:'money'}]}}]},{calls:[{name:'save_entries',args:{ledger:'应收款',rows:[{客户:'禾香楼',金额:48650}]}}]},b=>{assert.match(results(b).at(-1),/已经照写了[\s\S]*48,?650/);return '记好了，金额是估的。'}]
 const x=await boot(t,b=>{const s=l.length>1?l.shift():l[0];return typeof s==='function'?s(b):s}),r=await x.say('记一笔禾香楼的应收款');assert.equal(words(r),'记好了，金额是估的。');assert.equal(x.store.get('private').company.entries.length,1)
})
test('现场：窗口大就多给，项目带上客户；提示词里不劝它停',()=>{
 const state={people:[],projects:Array.from({length:60},(_,i)=>({id:'p'+i,name:'项目'+i,client:'客户'+i,owner:'self'})),company:{},office:{jots:[]},assets:[],tasks:[],memory:[],inbox:[]},base={state,day:'2026-12-26',now:new Date('2026-12-26T02:00:00Z'),zone:'Asia/Shanghai',terms:{}}
 assert.match(contextBlock(base).text,/项目0（客户 客户0）[\s\S]*等 60 个/);assert.match(contextBlock({...base,wide:10}).text,/项目59（客户 客户59）/)
 const p=systemPrompt({firm:'小店'});assert.match(p,/办完为止/);assert.doesNotMatch(p,/undefined|\$\{/);assert.match(systemPrompt({firm:'小店',agent:{helper:true}}),/帮手/)
})
