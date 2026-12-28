// The assistant through the real server: routes, streaming, files, memory, shutdown. The model is a scripted loopback server.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {app} from '../src/server.mjs'
import {encodeActivation} from '../src/brain/model.mjs'
import {fakeModel} from './fake-model.mjs'
const KEY='k'.repeat(32)
async function boot(t,steps,{env}={}){
 const fake=await fakeModel(steps),folder=mkdtempSync(join(tmpdir(),'brain-api-'))
 const server=app({folder,key:KEY,maintenance:false,home:folder,brainOptions:{env:env??{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1}}}})
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const base='http://127.0.0.1:'+server.address().port,head=(space='private')=>({Authorization:'Bearer '+KEY,'X-Studio-Space':space})
 let closed=false
 const close=async()=>{if(closed)return;closed=true;await new Promise(r=>{server.close(r);server.closeIdleConnections()});await wait(20)}
 t.after(async()=>{await close();await fake.close();rmSync(folder,{recursive:true,force:true})})
 const api=async(path,body,{space,method,raw,headers}={})=>{
  const r=await fetch(base+'/api/v1/brain'+path,{method:method||(body===undefined?'GET':'POST'),headers:{...head(space),...(raw?{}:body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:raw??(body===undefined?undefined:JSON.stringify(body))})
  const type=r.headers.get('content-type')||''
  return {status:r.status,type,headers:r.headers,data:type.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())}
 }
 // Reads a stream to its end and returns the events.
 const events=async r=>{const text=await r.text();return text.split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)))}
 let n=0
 const open=(text,o={})=>fetch(base+'/api/v1/brain/send',{method:'POST',headers:{...head(o.space),'Content-Type':'application/json'},body:JSON.stringify({id:o.id||'turn_'+String(++n).padStart(6,'0'),thread:o.thread||'thread_0001',text,...o.input})})
 const say=async(text,o)=>{const r=await open(text,o);if(r.status!==200)return {status:r.status,...await r.json()};const ev=await events(r);return {status:200,ev,turn:ev.at(-1).turn}}
 return {fake,folder,server,base,head,api,events,open,say,close}
}
const said=t=>t.items.filter(x=>x.k==='text').map(x=>x.text).join('')
test('没有密钥的请求一律进不来；空间要写对',async t=>{
 const x=await boot(t,['好'])
 assert.equal((await fetch(x.base+'/api/v1/brain/status')).status,401)
 assert.equal((await x.api('/status',undefined,{space:'other'})).status,400)
})
test('从零开始：没激活说清楚，激活后先问同意，同意后能聊；密钥不出现在任何返回里',async t=>{
 const x=await boot(t,['你好，我在。'],{env:{STUDIO_LINK:'off'}})
 assert.equal((await x.api('/status')).data.state,'unset')
 const no=await x.say('在吗');assert.equal(no.status,409);assert.equal(no.code,'unset');assert.match(no.error,/激活/)
 const code=encodeActivation({endpoint:'https://ai.example.com/v1/chat/completions',model:'m',key:'secret-value-1',label:'小助'})
 const on=await x.api('/activate',{code});assert.equal(on.status,200);assert.equal(on.data.state,'consent');assert.equal(on.data.host,'ai.example.com');assert.equal(JSON.stringify(on.data).includes('secret-value-1'),false)
 assert.equal((await x.say('在吗')).code,'consent')
 const yes=await x.api('/consent',{on:true});assert.equal(yes.data.state,'ready');assert.ok(yes.data.terms.project);assert.ok(Array.isArray(yes.data.starters))
 assert.equal((await x.api('/activate',{code:'WBAI1.乱写'})).status,400)
 assert.equal((await x.api('/deactivate',{})).data.state,'unset')
 for(const f of readdirSync(join(x.folder,'logs'))){assert.equal(readFileSync(join(x.folder,'logs',f),'utf8').includes('secret-value-1'),false)}
})
test('一轮对话走完整条流；同一条重发接上旧的；历史能翻到',async t=>{
 const x=await boot(t,['今天没有急事。'])
 const a=await x.say('今天有什么要紧的');assert.equal(said(a.turn),'今天没有急事。')
 assert.deepEqual(a.ev.map(e=>e.n),a.ev.map((_,i)=>i+1));assert.equal(a.ev[0].t,'turn');assert.ok(a.ev.some(e=>e.t==='delta'));assert.equal(a.ev.findIndex(e=>e.t==='turn'&&e.turn.status==='done')<a.ev.length-1,true)
 const used=x.fake.seen.length,b=await x.say('今天有什么要紧的',{id:'turn_000001'});assert.equal(b.turn.id,a.turn.id);assert.equal(x.fake.seen.length,used)
 const late=await x.events(await fetch(x.base+'/api/v1/brain/turns/turn_000001/stream?after=3',{headers:x.head()}));assert.equal(late.at(-1).t,'end');assert.ok(late[0].n===4)
 const list=(await x.api('/threads')).data.items;assert.equal(list.length,1)
 assert.equal((await x.api('/threads/thread_0001')).data.turns.length,1);assert.equal((await x.api('/threads',undefined,{space:'demo'})).data.items.length,0)
 assert.equal((await x.api('/threads/thread_0001',{title:'早会'})).data.thread.title,'早会')
 assert.equal((await x.api('/threads/thread_0001',undefined,{method:'DELETE'})).status,200);assert.equal((await x.api('/threads')).data.items.length,0)
})
test('发文件：读出文字给模型看，读不了的说清楚',async t=>{
 const x=await boot(t,['看到了，一共两行。'])
 const f=await x.api('/files',undefined,{method:'POST',raw:Buffer.from('客户,金额\n甲公司,1200\n','utf8'),headers:{'X-File-Name':encodeURIComponent('客户表.csv')}})
 assert.equal(f.status,201);assert.equal(f.data.kind,'table');assert.match(f.data.preview,/甲公司/)
 const r=await x.say('看看这份表',{input:{files:[f.data.id]}});assert.equal(r.turn.user.files[0].name,'客户表.csv')
 assert.match(JSON.stringify(x.fake.seen[0].body.messages.at(-1)),/甲公司/)
 assert.equal((await x.api('/files',undefined,{method:'POST',raw:Buffer.alloc(0),headers:{'X-File-Name':'a.txt'}})).status,400)
 for(const [name,raw] of [['客厅立面 改.pdf',Buffer.from('不是真的 PDF')],['老报价.xls',Buffer.concat([Buffer.from('d0cf11e0a1b11ae1','hex'),Buffer.alloc(600)])],['图纸.rar',Buffer.from('526172211a0700','hex')]]){
  const r=await x.api('/files',undefined,{method:'POST',raw,headers:{'X-File-Name':encodeURIComponent(name)}});assert.equal(r.status,201,name);assert.match(r.note||r.data?.note,/原件收下了/,name)
 }
 assert.equal((await x.say('看看',{input:{files:['file_missing0']}})).status,400)
})
test('记忆、偏好可以看可以改',async t=>{
 const x=await boot(t,['好'])
 assert.equal((await x.api('/status')).data.prefs.trust,'ask');assert.equal((await x.api('/prefs',{trust:'usual'})).data.prefs.trust,'usual');assert.equal((await x.api('/prefs',{trust:'yes'})).status,400);assert.equal((await x.api('/prefs',{style:'详细'})).data.prefs.trust,'usual','改别的不会动它')
 assert.equal((await x.api('/notes',{op:'add',text:'报价一律含税',about:'公司'})).data.items.length,1)
 const id=(await x.api('/notes')).data.items[0].id
 assert.equal((await x.api('/notes',{op:'edit',id,text:'报价一律含税，单列税额'})).data.items[0].text,'报价一律含税，单列税额')
 assert.equal((await x.api('/notes',{op:'promote',id})).data.items.length,0);assert.match(JSON.stringify(x.server.studio.store.get('private','2026-12-26').memory),/单列税额/)
 assert.equal((await x.api('/notes',{op:'别的'})).status,400)
 const p=await x.api('/prefs',{address:'张总',style:'详细'});assert.equal(p.data.prefs.address,'张总')
 await x.say('在吗');assert.match(x.fake.seen[0].body.messages[0].content,/张总/)
 assert.equal((await x.api('/prefs',{address:'<b>'})).status,400)
})
test('页面断开不影响办事；停止才会停；关闭工作台不会卡住也不会丢记录',async t=>{
 const x=await boot(t,[{text:'这是一段要慢慢说完的回答，断开也要说完。',slow:8},{text:'这一段很长，按停之前说不完。'.repeat(40),slow:8}])   // the second takes seconds, so a busy computer cannot finish it before it is stopped
 const ac=new AbortController(),r=await fetch(x.base+'/api/v1/brain/send',{method:'POST',signal:ac.signal,headers:{...x.head(),'Content-Type':'application/json'},body:JSON.stringify({id:'turn_gone01',thread:'thread_0001',text:'慢慢说'})})
 await r.body.getReader().read();ac.abort();await wait(400)
 assert.equal((await x.api('/threads/thread_0001')).data.turns[0].status,'done')
 const s=await x.open('再说一次',{id:'turn_stop01',thread:'thread_0002'});await wait(30);await x.api('/turns/turn_stop01/stop',{});const ev=await x.events(s);assert.equal(ev.at(-1).turn.status,'stopped')
 x.open('第三次',{id:'turn_shut01',thread:'thread_0003'}).then(r=>r.text()).catch(()=>{});await wait(40)
 const t0=Date.now();await x.close();assert.ok(Date.now()-t0<3000)
})
