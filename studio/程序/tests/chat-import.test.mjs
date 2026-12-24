// Chat import on the server: batches, raw text outside the snapshot, cross-batch dedupe, the batched model job
// (pause, resume, retry, rules only, restart), 「看原文」, deleting a batch and backups. The model is a local fake.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {app} from '../src/server.mjs'
import {ChatParse} from '../src/chat-parse.mjs'
const temp=(t,name)=>{const dir=mkdtempSync(join(tmpdir(),name));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
const until=async(fn,ms=8000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('等太久了');await new Promise(r=>setTimeout(r,40))}}
async function fakeModel(t){
 const state={mode:'ok',hits:0,bodies:[]}
 const server=createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c
  const v=JSON.parse(body||'{}'),user=v.messages?.at(-1)?.content||''
  state.hits++;state.bodies.push(user)
  if(state.mode==='fail'){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'bad request'}}));return}
  if(state.mode==='slow')await new Promise(r=>setTimeout(r,250))
  // Answers from the transcript it was sent: a promise line becomes a waiting item, a 定了 line a decision.
  const items=[]
  for(const line of user.split('\n')){
   const m=/^\[[^\]]*\] ([^：]+)：(.+)$/.exec(line)
   if(!m)continue
   if(/周四上午发你/.test(m[2]))items.push({kind:'waiting',payload:{who:m[1],body:'周四上午发软装方案'},quote:m[2],speaker:m[1],confidence:0.9})
   if(/定了/.test(m[2]))items.push({kind:'decision',payload:{body:'餐厅吊灯 2700K，离桌面 75 公分'},quote:m[2],speaker:m[1],confidence:0.85})
  }
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(JSON.stringify({model:'fake',choices:[{message:{content:JSON.stringify(items)},finish_reason:'stop'}]}))
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>new Promise(ok=>{server.closeAllConnections();server.close(ok)}))
 state.base='http://127.0.0.1:'+server.address().port
 return state
}
async function boot(t,folder,key){
 const server=app({folder,key,maintenance:false})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const root='http://127.0.0.1:'+server.address().port
 async function api(method,path,body,space='demo'){
  const r=await fetch(root+'/api/v1/'+path,{method,headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
  return {code:r.status,v:await r.json()}
 }
 // DAT-9: always closed when the test ends, even after a failed assertion; closing twice is harmless.
 const close=()=>new Promise(ok=>{if(!server.listening)return ok();server.closeAllConnections();server.close(()=>ok())})
 t.after(close)
 return {server,api,close}
}
const DAY=new Date().toISOString().slice(0,10)
const mapFor=text=>{
 const p=ChatParse.parse(text,{day:DAY})
 return Object.fromEntries(p.speakers.map(x=>[x.name,x.name==='我'?{type:'self'}:/女士/.test(x.name)?{type:'client'}:{type:'staff',id:{林知夏:'u0',陈屿:'u1',沈禾:'u2',周然:'u3',许宁:'u4'}[x.name]}]))
}

test('只用规则：导入、原文不进快照、重复导入不重复、看原文、记住对应、删除批次',async t=>{
 const folder=temp(t,'studio-chat-'),key=randomBytes(32).toString('hex')
 const {server,api,close}=await boot(t,folder,key)
 t.after(close)
 const empty=await api('GET','chat/batches')
 assert.equal(empty.code,200);assert.deepEqual(empty.v.items,[]);assert.equal(empty.v.ai.available,false)
 const text=ChatParse.sample(DAY),map=mapFor(text)
 const before=(await api('GET','state')).v.state
 const r=await api('POST','chat/batches',{name:'光影庭院项目群',source:'chat',text,map,project:'auto'})
 assert.equal(r.code,201,JSON.stringify(r.v))
 const id=r.v.batch.id
 assert.match(id,/^cb_[0-9a-f]{12}$/)
 assert.equal(r.v.batch.status,'done');assert.equal(r.v.batch.format,'name-time');assert.equal(r.v.duplicates,0)
 assert(r.v.added>=8&&r.v.added===r.v.rules.count,JSON.stringify(r.v.rules))
 const s1=(await api('GET','state')).v.state
 const mine=s1.inbox.filter(x=>x.source.ref.startsWith('chat:'+id+'#'))
 assert.equal(mine.length,r.v.added)
 assert(mine.every(x=>x.source.kind==='chat'&&x.source.name==='光影庭院项目群'&&x.via==='聊天导入'&&x.quote.length<=200))
 assert(mine.some(x=>x.kind==='person'&&x.payload.name==='苏棠'))
 // Raw text never enters the snapshot.
 assert(!JSON.stringify(s1).includes('孩子个子高')||mine.some(x=>x.quote.includes('孩子个子高')),'只有原话摘录在快照里')
 assert(!JSON.stringify(s1).includes('[图片]'))
 const journal=(await api('GET','journal?limit=5')).v.items
 assert(journal.some(j=>j.actor==='import'&&j.type==='inbox-add'))
 // Same text again: every message is a duplicate. Say so and do not leave an empty batch behind.
 const again=await api('POST','chat/batches',{name:'再导一次',source:'chat',text,map})
 assert.equal(again.code,409);assert.equal(again.v.code,'duplicate');assert.match(again.v.error,/都导入过了/)
 assert.equal((await api('GET','chat/batches')).v.items.length,1)
 // Overlapping export: only the new lines produce proposals.
 const more=text+'\n沈禾  18:30\n明天我把灯具清单发你'
 const overlap=await api('POST','chat/batches',{name:'有重叠的导出',source:'chat',text:more,map})
 assert.equal(overlap.v.duplicates,overlap.v.batch.count-1)
 assert.equal(overlap.v.added,1)
 const check=await api('POST','chat/check',{hashes:ChatParse.hashes(ChatParse.parse(more,{day:DAY}).messages)})
 assert.equal(check.v.duplicates,overlap.v.batch.count);assert(check.v.batches.includes('光影庭院项目群'))
 // 看原文: the message with a few around it.
 const ref=mine.find(x=>x.kind==='decision').source.ref
 const src=await api('GET','chat/source?ref='+encodeURIComponent(ref)+'&around=2')
 assert.equal(src.code,200);assert.equal(src.v.focus,ChatParse.parseRef(ref).n)
 assert.equal(src.v.messages.length,5);assert(src.v.messages.some(m=>m.n===src.v.focus&&m.text.includes('定了')))
 assert.equal((await api('GET','chat/source?ref=chat:cb_nope#1')).code,404)
 assert.equal((await api('GET','chat/source?ref=bad')).code,404)
 // Names were remembered for next time.
 const names=(await api('GET','chat/names')).v.names
 assert.deepEqual(names['沈禾'],{type:'staff',id:'u2'});assert.equal(names['我'].type,'self')
 // Confirm one proposal, then delete the batch: the confirmed record stays, the open ones go.
 const pick=mine.find(x=>x.kind==='memory')
 const ok=await api('POST','change',{rev:s1.rev,command:{type:'inbox-accept',id:pick.id}})
 assert.equal(ok.code,200)
 const memCount=ok.v.state.memory.length
 const del=await api('DELETE','chat/batches/'+id)
 assert.equal(del.code,200);assert.equal(del.v.rejected,mine.length-1)
 const s2=(await api('GET','state')).v.state
 // AIS-4: proposals that were never confirmed leave the inbox entirely (quote and speaker with them),
 // also from undo records; their keys are remembered so the same text does not bring them back.
 assert.deepEqual(s2.inbox.filter(x=>x.source.ref.startsWith('chat:'+id+'#')).map(x=>x.id),[pick.id])
 for(const x of mine.filter(x=>x.id!==pick.id&&x.quote.length>8&&x.quote!==pick.quote))assert(!JSON.stringify({inbox:s2.inbox,undo:s2.undo}).includes(x.quote),'原话还在：'+x.quote)
 assert(mine.filter(x=>x.id!==pick.id).every(x=>s2.inboxSeen.includes(x.key)))
 assert.equal(s2.inbox.find(x=>x.id===pick.id).status,'accepted');assert.equal(s2.memory.length,memCount)
 assert.equal((await api('GET','chat/source?ref='+encodeURIComponent(ref))).code,404)
 assert.equal((await api('GET','chat/batches')).v.items.length,1)
 assert(s2.rev>before.rev)
 // The private space is separate.
 assert.deepEqual((await api('GET','chat/batches',undefined,'private')).v.items,[])
 // Old records: a table and a document.
 const table=await api('POST','chat/batches',{source:'table',text:'项目名称\t客户\t电话\n山间茶舍\t吕女士\t13900000000\n'})
 assert.equal(table.code,201);assert.equal(table.v.batch.format,'project');assert.equal(table.v.added,1)
 const s3=(await api('GET','state')).v.state
 const proj=s3.inbox.find(x=>x.source.ref==='chat:'+table.v.batch.id+'#1')
 assert.deepEqual(proj.payload,{name:'山间茶舍',brief:'客户：吕女士'})
 const prose=await api('POST','chat/batches',{source:'prose',name:'往年总结',text:'以后所有立面图都要标插座和开关位置。\n\n今年返工最多的是餐厅立面，原因是漏标插座。'})
 assert.equal(prose.code,201);assert.equal(prose.v.added,2)
 assert.equal((await api('POST','chat/batches',{source:'table',text:'不是表格'})).code,400)
 assert.equal((await api('POST','chat/batches',{source:'chat',text:'   '})).code,400)
 // Backups carry the raw text tables.
 const item=await server.studio.backups.create('manual')
 const copy=new DatabaseSync(join(folder,'backups',item.name),{readOnly:true})
 try{assert(copy.prepare('SELECT COUNT(*) AS n FROM chat_messages').get().n>0);assert(copy.prepare('SELECT COUNT(*) AS n FROM chat_batches').get().n>=3)}finally{copy.close()}
})

test('让 AI 再整理：分批、合并去重、姓名换代号、失败重试、暂停继续、剩下只按规则、重启后接着来',async t=>{
 const folder=temp(t,'studio-chat-ai-'),key=randomBytes(32).toString('hex'),fake=await fakeModel(t)
 let {api,close,server}=await boot(t,folder,key)
 const text=ChatParse.sample(DAY),map=mapFor(text)
 // Without a model the AI option is refused before anything is stored.
 const none=await api('POST','chat/batches',{source:'chat',text,map,ai:{on:true}})
 assert.equal(none.code,400);assert.equal(none.v.code,'none')
 assert.equal((await api('GET','chat/batches')).v.items.length,0)
 // A remote model needs one consent first.
 const remote=await api('POST','ai/models',{preset:'custom',name:'外网模型',baseUrl:'https://models.example.com/v1',model:'x',key:'sk-test-remote'})
 assert.equal(remote.code,201)
 const ask=await api('POST','chat/batches',{source:'chat',text,map,ai:{on:true}})
 assert.equal(ask.code,409);assert.equal(ask.v.code,'consent');assert.equal(ask.v.needConsent.host,'models.example.com')
 assert.equal((await api('GET','chat/batches')).v.items.length,0)
 await api('DELETE','ai/models/'+remote.v.model.id)
 await api('POST','ai/models',{preset:'custom',name:'假模型',baseUrl:fake.base+'/v1',model:'fake-1',key:'sk-test-local'})
 const info=(await api('GET','chat/batches')).v.ai
 assert.equal(info.available,true);assert.equal(info.model,'假模型');assert.equal(info.local,true)
 const r=await api('POST','chat/batches',{name:'光影庭院项目群',source:'chat',text,map,ai:{on:true,mask:true}})
 assert.equal(r.code,201,JSON.stringify(r.v))
 const id=r.v.batch.id
 assert.equal(r.v.added,0,'规则结果等模型那一批一起放')
 const done=await until(async()=>{const b=(await api('GET','chat/batches/'+id)).v;return b.batch.status==='done'&&b})
 assert.equal(done.batch.ai.parts,1);assert.equal(done.batch.ai.done,1)
 // Masked: staff names were replaced by codes before sending, and restored afterwards.
 const sent=fake.bodies.at(-1)
 assert(!sent.includes('沈禾')&&!sent.includes('周然')&&sent.includes('【人'),'发出去的是代号')
 const s=(await api('GET','state')).v.state
 const mine=s.inbox.filter(x=>x.source.ref.startsWith('chat:'+id+'#'))
 const waiting=mine.filter(x=>x.kind==='waiting'&&/周四/.test(x.quote))
 assert.equal(waiting.length,1,'规则和模型找到的同一件事只留一条')
 assert.equal(waiting[0].payload.body,'周四上午发软装方案','以模型为准')
 assert.equal(waiting[0].payload.who,'沈禾','代号换回了名字')
 assert.equal(waiting[0].quote,'好的，我周四上午发你','保留规则的原话')
 assert.match(waiting[0].source.name,/AI 整理/);assert.equal(waiting[0].via,'内置 AI · 聊天导入')
 assert.equal(mine.filter(x=>x.kind==='decision').length,1)
 assert(mine.some(x=>x.kind==='requirement'),'规则独有的也放进去了')
 assert.equal(done.batch.stats.added,mine.length)
 // AIS-4: deleting the import also drops the model answers cached for it.
 const prefix='chat:'+id+'#',cached=()=>server.studio.store.db.prepare('SELECT COUNT(*) AS n FROM ai_cache WHERE substr(ref,1,?)=?').get(prefix.length,prefix).n
 assert(cached()>0,'提取结果记了来源')
 assert.equal((await api('DELETE','chat/batches/'+id)).code,200)
 assert.equal(cached(),0)
 // A failing model: the part fails, can be retried, or the rest done by rules only.
 fake.mode='fail'
 const big=Array.from({length:120},(_,i)=>'沈禾  '+String(8+Math.floor(i/60)).padStart(2,'0')+':'+String(i%60).padStart(2,'0')+'\n第 '+i+' 条：'+'现场照片我晚点发你，'.repeat(12)).join('\n')
 const r2=await api('POST','chat/batches',{name:'大文件',source:'chat',text:big,map:{沈禾:{type:'staff',id:'u2'}},ai:{on:true}})
 assert.equal(r2.code,201)
 const failed=await until(async()=>{const b=(await api('GET','chat/batches/'+r2.v.batch.id)).v;return b.batch.status==='failed'&&b})
 assert(failed.batch.ai.parts>=2,'大文件分成几批');assert.equal(failed.batch.ai.failed,failed.batch.ai.parts)
 assert(failed.parts.every(p=>p.error))
 fake.mode='ok'
 const retry=await api('POST','chat/batches/'+r2.v.batch.id+'/resume',{part:0})
 assert.equal(retry.code,200)
 const one=await until(async()=>{const b=(await api('GET','chat/batches/'+r2.v.batch.id)).v;return b.batch.status!=='running'&&b})
 assert.equal(one.parts[0].status,'done');assert.equal(one.batch.ai.failed,failed.batch.ai.parts-1)
 const rest=await api('POST','chat/batches/'+r2.v.batch.id+'/rules',{})
 assert.equal(rest.code,200);assert.equal(rest.v.batch.status,'done');assert(rest.v.added>0)
 assert(rest.v.batch.ai.skipped===failed.batch.ai.parts-1)
 // Pause and resume.
 fake.mode='slow'
 const big2=big.replaceAll('现场照片','软装清单')
 const r3=await api('POST','chat/batches',{name:'暂停测试',source:'chat',text:big2,map:{沈禾:{type:'staff',id:'u2'}},ai:{on:true}})
 const paused=await api('POST','chat/batches/'+r3.v.batch.id+'/pause',{})
 assert.equal(paused.v.batch.status,'paused')
 await new Promise(r=>setTimeout(r,400))
 const still=(await api('GET','chat/batches/'+r3.v.batch.id)).v
 assert.equal(still.batch.status,'paused');assert(still.batch.ai.queued>=1,'暂停后不再往下跑')
 // Restart while paused/running: the job waits for 继续 and nothing is lost.
 await api('POST','chat/batches/'+r3.v.batch.id+'/resume',{})
 await close()
 ;({api,close}=await boot(t,folder,key))
 t.after(close)
 const after=(await api('GET','chat/batches/'+r3.v.batch.id)).v
 assert(['paused','done'].includes(after.batch.status))
 if(after.batch.status==='paused'){
  assert.match(after.batch.error,/重启|继续/)
  fake.mode='ok'
  assert.equal((await api('POST','chat/batches/'+r3.v.batch.id+'/resume',{})).code,200)
 }
 const fin=await until(async()=>{const b=(await api('GET','chat/batches/'+r3.v.batch.id)).v;return b.batch.status==='done'&&b},15000)
 assert.equal(fin.batch.ai.done+fin.batch.ai.skipped,fin.batch.ai.parts)
 // A rules-only batch has nothing to resume.
 const plain=await api('POST','chat/batches',{source:'prose',text:'以后报价单一律发 PDF，不发图片。'})
 assert.equal((await api('POST','chat/batches/'+plain.v.batch.id+'/resume',{})).code,400)
 assert.equal((await api('GET','chat/batches/cb_none')).code,404)
 const usage=(await api('GET','ai/usage')).v
 assert(usage.today.extract.calls>=3,'每批都记进 AI 用量')
})

test('忽略说话人时服务端不存这部分原文，也不会把它交给模型或排队中的助手',async t=>{
 const {server,api}=await boot(t,temp(t,'studio-ignore-'),randomBytes(32).toString('hex'))
 const fake=await fakeModel(t)
 await api('POST','ai/models',{preset:'custom',name:'测试模型',baseUrl:fake.base+'/v1',model:'fake',key:'local'})
 const map={我:{type:'self'},周然:{type:'ignore'},陈屿:{type:'staff',id:'u1'}}
 const text='我：陈屿，明天把光影庭院的图发给我\n周然：这行绝对不应出现\n陈屿：好的，我周四上午发你'
 const start=(s,ai)=>api('POST','chat/batches',{text:s,format:'colon',map,project:'',remember:false,ai})
 const r=await start(text,{on:true})
 assert.equal(r.code,201);assert.equal(r.v.batch.stats.ignored,1)
 const id=r.v.batch.id
 await until(async()=> (await api('GET','chat/batches/'+id)).v.batch.status==='done')
 assert.equal(fake.hits,1)
 assert(!fake.bodies.join('').includes('这行绝对不应出现'))
 assert.deepEqual(server.studio.store.db.prepare('SELECT n FROM chat_messages WHERE batch=? ORDER BY n').all(id).map(x=>x.n),[1,3])
 const b=await start(text.replace('明天','下周一').replace('周四','周五'),{mine:true})
 const job=await server.studio.queue.take('demo',DAY,'extract:'+b.v.batch.id+'#0')
 assert(!job.text.includes('这行绝对不应出现'))
 const empty=await start('周然：本批只有这条消息',{mine:true})
 assert.equal(empty.code,400);assert.equal(empty.v.code,'ignored')
 assert.equal((await api('GET','chat/batches')).v.items.length,2)
})
