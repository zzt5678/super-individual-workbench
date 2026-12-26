// Platform AI on the server: settings, consent, purpose calls, limits, cache, no write lock, keys never leak.
// The "model" is a local fake server or an injected fetch. Nothing is sent outside this computer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtempSync,readFileSync,readdirSync,statSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {app} from '../src/server.mjs'
import {createAI,KEYS_FILE,CONFIG_FILE} from '../src/ai.mjs'
import {openStore} from '../src/store.mjs'
import {service} from '../src/practice-api.mjs'
import {instructions} from '../src/domain.mjs'
import {fresh,step,job} from './practice-fixtures.mjs'
const temp=(t,name)=>{const dir=mkdtempSync(join(tmpdir(),name));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
// Answers like an OpenAI-compatible service, choosing the reply from the output contract in the system prompt.
async function fakeModel(t){
 const state={mode:'ok',hits:0,seen:[]}
 const server=createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c
  const v=JSON.parse(body||'{}'),system=v.messages?.[0]?.content||''
  state.hits++;state.seen.push({url:req.url,auth:req.headers.authorization,body:v})
  if(state.mode==='slow')await new Promise(r=>setTimeout(r,300))
  let text
  if(state.mode==='garbage')text='我觉得挺好的，没有格式'
  else if(system.includes('只返回一个 JSON 数组'))text='```json\n[{"kind":"task","payload":{"body":"周三前出平面","owner":"橙鹿"},"quote":"周三前出平面","speaker":"老板","confidence":0.9},{"kind":"memory","payload":{"text":"报价一律发 PDF"},"confidence":0.8},{"kind":"bad"}]\n```'
  else if(system.includes('"route"'))text='{"route":"task","owner":"橙鹿","project":"","due":"","title":"出平面","body":"出平面图"}'
  else if(system.includes('"answer"'))text='{"answer":"还在做","refs":[]}'
  else if(system.includes('"first"'))text='{"first":"","reason":"先看验收","next":[]}'
  else if(system.includes('这是一次连接测试'))text='好的'
  else text='草稿正文'
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(JSON.stringify({model:'fake-real',choices:[{message:{content:text},finish_reason:'stop'}]}))
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>new Promise(ok=>{server.closeAllConnections();server.close(ok)}))
 state.base='http://127.0.0.1:'+server.address().port
 return state
}
test('工作站：添加模型、测试连接、各用途调用、缓存、上限、不占写锁，密钥哪儿都搜不到',async t=>{
 const folder=temp(t,'studio-ai-'),key=randomBytes(32).toString('hex'),SECRET='sk-LEAKCHECK-'+randomBytes(12).toString('hex')
 const fake=await fakeModel(t)
 const server=app({folder,key,maintenance:false})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>new Promise(ok=>server.close(ok)))
 const root='http://127.0.0.1:'+server.address().port,seen=[]
 async function api(method,path,body,space='demo'){
  const r=await fetch(root+'/api/v1/'+path,{method,headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
  const text=await r.text();seen.push(text)
  return {code:r.status,v:JSON.parse(text)}
 }
 assert.equal((await api('GET','ai/status')).v.available,false)
 const none=await api('POST','ai/run',{purpose:'parse',input:'帮我看看',ruleFirst:false})
 assert.equal(none.code,400);assert.equal(none.v.code,'none');assert.match(none.v.error,/接上 AI 后/)
 const presets=(await api('GET','ai/presets')).v
 assert(['openai','custom','anthropic','ollama','cli-claude','cli-codex'].every(id=>presets.presets.some(p=>p.id===id)))
 assert.equal((await api('POST','ai/models',{preset:'custom',name:'外网',baseUrl:'http://example.com/v1',model:'x'})).code,400)
 assert.equal((await api('POST','ai/models',{preset:'custom',name:'没模型名',baseUrl:fake.base})).code,400)
 const added=await api('POST','ai/models',{preset:'custom',name:'假模型',baseUrl:fake.base+'/v1',model:'fake-1',key:SECRET,headers:{'X-Team':'studio-'+SECRET}})
 assert.equal(added.code,201);assert.equal(added.v.model.key,'••••'+SECRET.slice(-4));assert.equal(added.v.model.local,true)
 const id=added.v.model.id
 assert.equal((await api('GET','ai/status')).v.available,true)
 const ping=await api('POST','ai/models/'+id+'/test',{})
 assert.equal(ping.code,200);assert.equal(ping.v.reply,'好的')
 assert.equal(fake.seen.at(-1).auth,'Bearer '+SECRET);assert.equal(fake.seen.at(-1).url,'/v1/chat/completions')
 // Editing without a key keeps the stored one; a masked header value is kept too.
 await api('POST','ai/models/'+id,{name:'假模型二',headers:{'X-Team':'••••x'}})
 await api('POST','ai/models/'+id+'/test',{})
 assert.equal(fake.seen.at(-1).auth,'Bearer '+SECRET)
 const before=(await api('GET','state')).v.state
 const parsed=await api('POST','ai/run',{purpose:'parse',input:'让橙鹿出平面图',ruleFirst:false})
 assert.equal(parsed.code,200);assert.equal(parsed.v.data.route,'task');assert(parsed.v.data.owner);assert.equal(parsed.v.draft,true)
 const extracted=await api('POST','ai/run',{purpose:'extract',input:{text:'老板：橙鹿周三前出平面\n老板：报价一律发 PDF',source:{name:'设计组群',ref:'file1#1'}}})
 assert.equal(extracted.code,200);assert.equal(extracted.v.data.length,2);assert.match(extracted.v.text,/1 条信息不全/)
 assert.deepEqual(extracted.v.data[0].source,{kind:'ai',name:'内置 AI · 假模型二',ref:'file1#1'})
 // The AI never writes: the snapshot is unchanged until the owner puts proposals into the inbox.
 assert.equal((await api('GET','state')).v.state.rev,before.rev)
 const queued=await api('POST','change',{rev:before.rev,command:{type:'inbox-add',items:extracted.v.data}})
 assert.equal(queued.code,200);assert.equal(queued.v.state.inbox.filter(x=>x.status==='open').length,before.inbox.filter(x=>x.status==='open').length+2)
 const reviewed=await api('POST','ai/run',{purpose:'review',input:{ref:'task:'+before.tasks[0].id}})
 assert.equal(reviewed.code,200);assert.equal(reviewed.v.text,'草稿正文');assert.match(fake.seen.at(-1).body.messages[1].content,/当初的交代与要求/)
 assert.equal((await api('POST','ai/run',{purpose:'review',input:{ref:'task:none'}})).code,400)
 const hits=fake.hits
 const a1=await api('POST','ai/run',{purpose:'ask',input:'书墙小宅进展如何'})
 const a2=await api('POST','ai/run',{purpose:'ask',input:'书墙小宅进展如何'})
 assert.equal(a1.v.data.answer,'还在做');assert.equal(a2.v.cached,true);assert.equal(fake.hits,hits+1)
 // No space write lock while the model is thinking: saving still works.
 fake.mode='slow'
 const pending=api('POST','ai/run',{purpose:'brief',input:{},fresh:true})
 await new Promise(r=>setTimeout(r,60))
 const cur=(await api('GET','state')).v.state
 const saved=await api('POST','change',{rev:cur.rev,command:{type:'staff',name:'模型思考时入职',role:'助理'}})
 assert.equal(saved.code,200)
 assert.equal((await pending).code,200)
 fake.mode='garbage'
 const bad=await api('POST','ai/run',{purpose:'extract',input:{text:'一段聊天'}})
 assert.equal(bad.code,502);assert.equal(bad.v.code,'format');assert.match(bad.v.error,/格式不对/)
 fake.mode='ok'
 await api('POST','ai/limits',{limits:{draft:{calls:1,chars:100000}}})
 assert.equal((await api('POST','ai/run',{purpose:'draft',input:{kind:'message',text:'催一下橙鹿'}})).code,200)
 const over=await api('POST','ai/run',{purpose:'draft',input:{kind:'message',text:'再催一下'}})
 assert.equal(over.code,429);assert.equal(over.v.code,'limit')
 const usage=(await api('GET','ai/usage')).v
 assert.equal(usage.today.ask.calls,1);assert.equal(usage.cachedToday,1);assert.equal(usage.today.draft.limit.calls,1)
 assert(usage.recent.some(r=>r.purpose==='test'&&r.ok))
 const overview=(await api('GET','ai/models')).v
 assert.equal(overview.models[0].hasKey,true);assert(overview.purposes.every(p=>p.sends))
 // Routing: an unknown purpose or model is refused.
 assert.equal((await api('POST','ai/routes',{routes:{review:'nope'}})).code,404)
 assert.equal((await api('POST','ai/routes',{routes:{review:id}})).code,200)
 // ---- the key is nowhere except the owner-only key file ----
 const keyFile=join(folder,KEYS_FILE)
 assert.equal(statSync(keyFile).mode&0o777,0o600);assert.equal(statSync(join(folder,CONFIG_FILE)).mode&0o777,0o600)
 assert(readFileSync(keyFile,'utf8').includes(SECRET))
 assert(!readFileSync(join(folder,CONFIG_FILE),'utf8').includes(SECRET))
 await api('POST','ops/backups')
 const page=await (await fetch(root+'/api/v1/state',{headers:{Authorization:'Bearer '+key,'X-Studio-Space':'demo'}})).text()
 const diag=Buffer.from(await (await fetch(root+'/api/v1/ops/diagnostics',{headers:{Authorization:'Bearer '+key}})).arrayBuffer())
 const files=[]
 const walk=dir=>{for(const n of readdirSync(dir)){const p=join(dir,n);if(statSync(p).isDirectory())walk(p);else if(n!==KEYS_FILE)files.push(p)}}
 walk(folder)
 assert(files.some(f=>f.includes('backups')&&f.endsWith('.sqlite')),'backup exists')
 const secretBytes=Buffer.from(SECRET)
 for(const f of files)assert(!readFileSync(f).includes(secretBytes),'key found in '+f)
 for(const text of [...seen,page])assert(!text.includes(SECRET),'key found in a response')
 assert(!diag.includes(secretBytes))
 assert.equal((await api('DELETE','ai/models/'+id)).code,200)
 assert(!readFileSync(keyFile,'utf8').includes(SECRET))
})
test('同意门槛：发往外部地址前要同意一次，记下域名和时间；撤销后再问；本机模型不用问',async t=>{
 const folder=temp(t,'studio-ai-consent-'),store=openStore(folder)
 t.after(()=>store.close())
 const calls=[]
 const fetch=async(url,init)=>{calls.push(String(url));return new Response(JSON.stringify(String(url).includes('/models')?{object:'list',data:[{id:'studio-chat'}]}:{choices:[{message:{content:'{"answer":"好","refs":[]}'}}]}),{status:200,headers:{'Content-Type':'application/json'}})}
 const ai=createAI({store,fetch,now:()=>Date.parse('2026-12-20T09:30:00Z')})
 const m=ai.addModel({preset:'custom',baseUrl:'https://model.example.invalid',name:'在线模型',model:'studio-chat',key:'sk-test-consent'})
 assert.equal(m.host,'model.example.invalid');assert.equal(m.consented,false)
 const day='2026-12-20'
 for(const attempt of [()=>ai.run('demo',{purpose:'ask',input:'进度'},{day}),()=>ai.test(m.id,day),()=>ai.list({id:m.id})]){
  const e=await attempt().catch(e=>e)
  assert.equal(e.status,409);assert.equal(e.extra.code,'consent');assert.deepEqual(e.extra.needConsent,{host:'model.example.invalid',model:'在线模型'})
 }
 assert.equal(calls.length,0)
 assert.deepEqual(ai.consent({host:'model.example.invalid'}),[{host:'model.example.invalid',at:'2026-12-20T09:30:00.000Z'}])
 assert.equal((await ai.run('demo',{purpose:'ask',input:'进度'},{day})).data.answer,'好')
 assert.deepEqual(await ai.list({id:m.id}),{models:['studio-chat']})
 assert.deepEqual(calls,['https://model.example.invalid/chat/completions','https://model.example.invalid/models'])
 ai.consent({host:'model.example.invalid',allow:false})
 assert.equal((await ai.run('demo',{purpose:'ask',input:'另一问'},{day}).catch(e=>e)).status,409)
 assert.throws(()=>ai.consent({host:'evil.example.com'}),/没有用到这个地址/)
 // 新模型还没保存就点「获取模型列表」：带 pending 的同意可以先记下，本机地址和怪写法仍然不收
 for(const [host,ok] of [['model.example.invalid',true],['10.0.0.9',true],['127.0.0.1',false],['localhost',false],['a b.com',false],['x.com/evil',false]]){
  const r=(()=>{try{ai.consent({host,pending:true});return true}catch{return false}})()
  assert.equal(r,ok,host)
 }
 const before=calls.length
 assert.deepEqual(await ai.list({preset:'custom',baseUrl:'https://model.example.invalid/v1',key:'sk-x'}),{models:['studio-chat']})
 assert.equal(calls.length,before+1)
 const local=ai.addModel({preset:'ollama',model:'local-model'})
 assert.equal(local.local,true);assert.equal(local.consented,true)
 const cli=ai.addModel({preset:'cli-claude'})
 assert.equal(cli.host,'anthropic.com');assert.equal(cli.consented,false)
 assert(!JSON.stringify(ai.overview(day)).includes('sk-test-consent'))
 assert.equal(statSync(join(folder,KEYS_FILE)).mode&0o777,0o600)
})
test('严格链路：模型运行期间空间不上锁，结果在最新状态上合并；同一件事不能重复发送',async t=>{
 const state=step(fresh(),job,'job')
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec('CREATE TABLE snapshots(space TEXT PRIMARY KEY,rev INTEGER,data TEXT)')
 db.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('private',state.rev,JSON.stringify(state))
 const get=()=>JSON.parse(db.prepare('SELECT data FROM snapshots WHERE space=?').get('private').data)
 let release
 const engine=service({db,get,models:[{id:'A',url:'http://127.0.0.1:1/x',protocol:'chat',model:'m',revision:'r1'}],transport:()=>new Promise(ok=>{release=ok})})
 const c={provider:'A',job:'job',rev:state.rev,confirm:true,preview:instructions(state.jobs[0].packet)}
 const running=engine.work('private','run',c)
 await new Promise(r=>setImmediate(r))
 assert.equal(engine.lock.has('private'),false);assert.equal(engine.busy('private'),true)
 await assert.rejects(engine.work('private','run',c),/正在运行/)
 // Someone saves while the model is thinking.
 const other=step(get(),{type:'staff',name:'并发写入',role:'助理'},'w1')
 db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=?').run(other.rev,JSON.stringify(other),'private')
 release('合成答复')
 const out=await running
 assert(out.state.people.some(p=>p.name==='并发写入'));assert.equal(out.state.jobs[0].runs[0].answer,'合成答复')
 assert.equal(get().rev,other.rev+1);assert.equal(engine.busy('private'),false)
 // If the job itself changed meanwhile, nothing is overwritten.
 const again={...c,rev:get().rev}
 const second=engine.work('private','run',again)
 await new Promise(r=>setImmediate(r))
 const changed=get();changed.jobs[0].packet.rendered='别人重新生成了任务书';changed.rev++
 db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=?').run(changed.rev,JSON.stringify(changed),'private')
 release('迟到的答复')
 await assert.rejects(second,/数据已变/)
 assert.equal(get().jobs[0].runs.length,1)
})

test('把卡密误填到自备模型时不存储、不发起列表请求、也不改变原配置',async t=>{
 const folder=temp(t,'studio-mixed-card-'),store=openStore(folder)
 t.after(()=>store.close())
 let hits=0
 const ai=createAI({store,fetch:async()=>{hits++;throw Error('no provider')}})
 const key='WB1-S-'+'a'.repeat(24)+'-'+'b'.repeat(32)
 const v={preset:'custom',baseUrl:'https://model.example.invalid',name:'在线模型',model:'studio-chat',key}
 assert.throws(()=>ai.addModel(v),/部署与授权/)
 const m=ai.addModel({...v,key:'sk-local'})
 assert.throws(()=>ai.editModel(m.id,{key,name:'不应保存'}),/部署与授权/)
 await assert.rejects(ai.list({id:m.id,key}),/部署与授权/)
 await assert.rejects(ai.list(v),/部署与授权/)
 assert.equal(hits,0)
 assert(!readFileSync(ai.files.keys,'utf8').includes(key))
 assert(!readFileSync(ai.files.config,'utf8').includes('不应保存'))
})
