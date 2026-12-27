// The jobs that use the assistant's own model (src/ai.mjs): sorting, opinions, brief, questions, splitting, drafting.
// One activation, one consent, one count; no model setting of their own. The "model" is a script on loopback.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createAI,BY} from '../src/ai.mjs'
import {openStore} from '../src/store.mjs'
import {service} from '../src/practice-api.mjs'
import {instructions} from '../src/domain.mjs'
import {fresh,step,job} from './practice-fixtures.mjs'
import {boot,scripted,temp} from './one-ai.mjs'
// Chooses the reply from the output contract in the system prompt.
const reply=body=>{
 const system=String(body.messages[0].content)
 if(system.includes('只返回一个 JSON 数组'))return '```json\n[{"kind":"task","payload":{"body":"周三前出平面","owner":"橙鹿"},"quote":"周三前出平面","speaker":"老板","confidence":0.9},{"kind":"memory","payload":{"text":"报价一律发 PDF"},"quote":"报价一律发 PDF"},{"kind":"task","payload":{}}]\n```'
 if(system.includes('"route"'))return '{"route":"task","owner":"橙鹿","project":"","due":"","title":"出平面","body":"出平面图"}'
 if(system.includes('"answer"'))return '{"answer":"还在做","refs":[]}'
 if(system.includes('"first"'))return '{"first":"","reason":"先看验收","next":[]}'
 if(system.includes('"verdict"'))return '{"verdict":"return","reasons":["少了一张立面"],"draft":"请补上餐厅立面"}'
 return '草稿正文'
}
test('助手一开通，六件活都用它的模型：拆一句话、整理聊天、验收意见、简报、提问、起草；没有第二处要设置的模型',async t=>{
 const fake=await scripted(t,reply),{api,store}=await boot(t,{endpoint:fake.endpoint})
 const st=(await api('GET','ai/status')).v
 assert.equal(st.available,true);assert.equal(st.state,'ready');assert.equal(st.mode,'builtin');assert.equal(st.by,'助手');assert.equal(st.why,undefined)
 for(const [m,p] of [['GET','ai/models'],['POST','ai/models'],['GET','ai/presets'],['POST','ai/routes'],['POST','ai/consent'],['POST','ai/limits'],['POST','ai/mode']])assert.equal((await api(m,p,m==='POST'?{}:undefined)).code,404,p)
 const before=(await api('GET','state')).v.state
 const parsed=await api('POST','ai/run',{purpose:'parse',input:'让橙鹿出平面图',ruleFirst:false})
 assert.equal(parsed.code,200,JSON.stringify(parsed.v));assert.equal(parsed.v.data.route,'task');assert(parsed.v.data.owner);assert.equal(parsed.v.draft,true);assert.equal(parsed.v.model,BY)
 const extracted=await api('POST','ai/run',{purpose:'extract',input:{text:'老板：橙鹿周三前出平面\n老板：报价一律发 PDF',source:{name:'设计组群',ref:'file1#1'}}})
 assert.equal(extracted.code,200);assert.equal(extracted.v.data.length,2);assert.match(extracted.v.text,/1 条信息不全/)
 assert.deepEqual(extracted.v.data[0].source,{kind:'ai',name:'助手',ref:'file1#1'})
 // It never writes business data: the snapshot is unchanged until the boss puts proposals into the inbox.
 assert.equal((await api('GET','state')).v.state.rev,before.rev)
 const queued=await api('POST','change',{rev:before.rev,command:{type:'inbox-add',items:extracted.v.data}})
 assert.equal(queued.code,200);assert.equal(queued.v.state.inbox.filter(x=>x.status==='open').length,before.inbox.filter(x=>x.status==='open').length+2)
 const ref='task:'+before.tasks[0].id,reviewed=await api('POST','ai/run',{purpose:'review',input:{ref}})
 assert.equal(reviewed.code,200);assert.match(fake.bodies.at(-1),/当初的交代与要求/)
 assert.equal((await api('POST','ai/run',{purpose:'review',input:{ref:'task:none'}})).code,400)
 const brief=await api('POST','ai/run',{purpose:'brief',input:{}}),day=(await api('GET','state')).v.day
 assert.equal(brief.code,200);assert.equal(brief.v.data.reason,'先看验收')
 // Opinions and the brief stay as notes, signed by the assistant.
 const notes=(await api('GET','state')).v.state.aiNotes
 const kept=Object.values(notes).flatMap(v=>Array.isArray(v)?v:typeof v==='object'?Object.values(v):[])
 assert(JSON.stringify(notes).includes(day)&&JSON.stringify(notes).includes(ref),'两条都留下了');assert(kept.length&&JSON.stringify(notes).includes('"by":"助手"'))
 const hits=fake.hits,a1=await api('POST','ai/run',{purpose:'ask',input:'书墙小宅进展如何'}),a2=await api('POST','ai/run',{purpose:'ask',input:'书墙小宅进展如何'})
 assert.equal(a1.v.data.answer,'还在做');assert.equal(a2.v.cached,true);assert.equal(fake.hits,hits+1)
 assert.equal((await api('POST','ai/run',{purpose:'draft',input:{kind:'message',text:'催一下橙鹿'}})).v.text,'草稿正文')
 // Saving still works while the model is thinking.
 fake.mode='slow'
 const pending=api('POST','ai/run',{purpose:'brief',input:{},fresh:true})
 await new Promise(r=>setTimeout(r,60))
 const cur=(await api('GET','state')).v.state,saved=await api('POST','change',{rev:cur.rev,command:{type:'staff',name:'模型思考时入职',role:'助理'}})
 assert.equal(saved.code,200);assert.equal((await pending).code,200)
 fake.mode='garbage'
 const bad=await api('POST','ai/run',{purpose:'extract',input:{text:'一段聊天'}})
 assert.equal(bad.code,502);assert.equal(bad.v.code,'format');assert.match(bad.v.error,/格式不对/)
 fake.mode='fail'
 const down=await api('POST','ai/run',{purpose:'ask',input:'换个问题'})
 assert.equal(down.code,502);assert.match(down.v.error,/^[\u4e00-\u9fff]/)
 // One count: what these jobs used is in the assistant's own day.
 const usage=(await api('GET','ai/usage')).v
 assert.equal(usage.today.ask.calls,2);assert.equal(usage.cachedToday,1);assert(usage.recent.some(r=>r.purpose==='draft'&&r.ok));assert(usage.recent.some(r=>r.purpose==='extract'&&r.code==='format'))
 const own=(await api('GET','brain/status')).v.usage
 assert.equal(own.calls,fake.hits-1,'成功的都算进助手当天的用量')
 assert(fake.seen.every(x=>x.auth==='Bearer k-test'&&x.body.model==='fake-1'),'都走助手的那一条')
})
test('没开通、没同意时说清楚去哪办；规则能认出来的照样不用助手；以前存的模型设置不读也不删',async t=>{
 const folder=temp(t,'one-ai-old-'),old=join(folder,'ai-config.json')
 writeFileSync(old,'{"version":1,"mode":"mine","models":[{"id":"m1","host":"old.example.com"}]}')
 const off=await boot(t,{folder}),st=(await off.api('GET','ai/status')).v
 assert.equal(st.available,false);assert.equal(st.state,'unset');assert.equal(st.mode,'off');assert.match(st.why,/设置 → 助手/)
 const none=await off.api('POST','ai/run',{purpose:'ask',input:'进度'})
 assert.equal(none.code,409);assert.equal(none.v.code,'none');assert.match(none.v.error,/还没有激活/)
 const rule=await off.api('POST','ai/run',{purpose:'parse',input:'让橙鹿明天交光影庭院的平面图给我'})
 assert.equal(rule.code,200);assert.equal(rule.v.data.route,'task')
 assert(existsSync(old));assert.match(readFileSync(old,'utf8'),/old\.example\.com/)
 await off.close()
 // An address outside this computer: nothing is sent before the one consent of the assistant. Never called here.
 const out=await boot(t,{endpoint:'https://model.example.invalid/v1/chat/completions'}),s2=(await out.api('GET','ai/status')).v
 assert.equal(s2.available,false);assert.equal(s2.state,'consent');assert.match(s2.why,/同意/)
 const ask=await out.api('POST','ai/run',{purpose:'ask',input:'进度'})
 assert.equal(ask.code,409);assert.equal(ask.v.code,'consent')
 assert.equal((await out.api('POST','brain/consent',{on:true})).code,200)
 assert.equal((await out.api('GET','ai/status')).v.available,true,'同意一次，这些活一起开')
})
test('图片：助手看得了图才发，看不了就说一声；到期先问一次有没有续上',async t=>{
 const store=openStore(temp(t,'one-ai-pics-'));t.after(()=>store.close())
 const sent=[],PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
 let vision=false,state='ready',renewed=0
 const brain={agent:{consented:()=>true,gate(){}},sessions:{addUsage(){}},model:{config:()=>({vision,model:'m'}),status:()=>({state,host:'127.0.0.1',local:true}),renew:async()=>{renewed++;state='ready'},chat:async v=>{sent.push(v.messages.at(-1).content);return {text:'{"answer":"好","refs":[]}',stop:'end',usage:{input:1,output:1,cached:0},model:'m'}}}}
 const ai=createAI({store,brain:()=>brain}),day='2026-12-20',pic={mime:'image/png',data:PNG}
 const blind=await ai.run('demo',{purpose:'ask',input:'图上是什么',images:[pic]},{day})
 assert.match(blind.notice,/看不了图/);assert.equal(typeof sent[0],'string')
 vision=true
 const saw=await ai.run('demo',{purpose:'ask',input:'图上是什么',images:[pic]},{day})
 assert.equal(saw.images,1);assert.equal(sent[1][1].type,'image_url');assert.match(sent[1][1].image_url.url,/^data:image\/png;base64,/)
 state='expired'
 assert.equal((await ai.run('demo',{purpose:'ask',input:'续上了吗'},{day})).data.answer,'好');assert.equal(renewed,1)
 // The operator's daily amount is the only refusal besides consent and activation.
 brain.agent.gate=()=>{throw Object.assign(Error('今天的用量到了，明天恢复'),{code:'limit'})}
 const over=await ai.run('demo',{purpose:'ask',input:'再问一句'},{day}).catch(e=>e)
 assert.equal(over.status,429);assert.equal(over.extra.code,'limit');assert.match(over.message,/明天恢复/)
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
