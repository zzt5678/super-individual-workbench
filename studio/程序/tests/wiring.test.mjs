// The four parts of round five wired together (SPEC2 3): proposals checked by the domain's inboxCheck, withdrawn
// through inbox-withdraw, 成果 files stored by the server and recorded by the domain (patch.blobs), the shared job
// text (AIPrompt.material + job) and reader (parseBack) on the queue, AI notes in the snapshot, skill files and the
// skill catalogue in the work pack, and the import choosing rules or 「我的 AI」. Loopback only, demo data, private
// temporary folders removed afterwards. No model is ever called.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {app} from '../src/server.mjs'
import {today,shift} from '../src/domain.mjs'
import {AIPrompt} from '../src/ai-prompt.mjs'
import {skillIndex,SkillHints} from '../src/skill-hints.mjs'
async function boot(t){
 const folder=mkdtempSync(join(tmpdir(),'integ-')),key=randomBytes(30).toString('hex')
 const server=app({folder,key,maintenance:false,transport:async()=>{throw Error('provider forbidden')}})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>server.close(()=>{rmSync(folder,{recursive:true,force:true});ok()})))
 const base='http://127.0.0.1:'+server.address().port
 const admin=(path,body,space='demo')=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,body:await r.json()}))
 const mint=async(name,scope='read',extra={},space='demo')=>{const r=await admin('/api/v1/gateway/tokens',{name,scope,projects:[],...extra},space);assert.equal(r.status,201,JSON.stringify(r.body));return r.body.token}
 const tool=(token,name,args={})=>fetch(base+'/api/v1/tools/'+name,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args)}).then(async r=>({status:r.status,body:await r.json()}))
 const state=async(space='demo')=>(await admin('/api/v1/state',undefined,space)).body.state
 const change=async(command,space='demo')=>{const s=await state(space);return admin('/api/v1/change',{rev:s.rev,command},space)}
 return {folder,admin,mint,tool,state,change}
}
test('成果：放进成果目录、提 result、老板确认后文件由服务端收进来记在这次交回上；页面带来的 blobs 不算数',async t=>{
 const {mint,tool,state,change}=await boot(t)
 const A=await mint('Claude','process',{files:true})
 const pack=(await tool(A,'get_work_pack',{ref:'task:t3'})).body.data
 assert(pack.outDir.endsWith(join('成果','task-t3')),pack.outDir)
 // The catalogue is skillIndex's, one line per skill: 编号 | 标题 | 用 | 不用.
 const st0=await state(),idx=skillIndex(st0,{project:st0.tasks.find(x=>x.id==='t3').project})
 assert(idx.lines.length>0&&idx.lines.every(l=>pack.text.includes(l)),'材料包里的技能目录就是 skillIndex')
 assert.equal(pack.catalog,idx.total)
 writeFileSync(join(pack.outDir,'意向板.txt'),'木梁、亚麻、暖灰')
 writeFileSync(join(pack.outDir,'第二份.txt'),'x')
 const r=(await tool(A,'propose',{items:[
  {kind:'result',payload:{ref:'task:t3',text:'首轮意向板做好了',files:['意向板.txt'],skill:'scale'}},
  {kind:'result',payload:{ref:'task:t3',text:'两份',files:['意向板.txt','第二份.txt']}},
  {kind:'result',payload:{ref:'task:t3',text:'没有的文件',files:['不存在.txt']}}
 ]})).body.data
 assert.equal(r.added.length,1,JSON.stringify(r))
 assert.match(r.added[0].what,/附 1 个文件：意向板\.txt/)
 assert.match(r.rejected.find(x=>x.index===1).problems.join(),/一次只能附 1 个文件/)
 assert(r.rejected.some(x=>x.index===2))
 const s0=await state()
 assert.equal(s0.inbox.find(x=>x.id===r.added[0].id).by,'Claude','提议记下是哪个连接提的')
 const ok=await change({type:'inbox-accept',id:r.added[0].id,patch:{blobs:[{id:'blob_forged',name:'x.txt'}]}})
 assert.equal(ok.status,200,JSON.stringify(ok.body))
 const s=ok.body.state,task=s.tasks.find(x=>x.id==='t3'),asset=s.assets.find(a=>a.id===task.proof)
 assert.equal(task.state,'待验收');assert.match(task.evidence,/Claude做完交回：首轮意向板做好了/)
 assert.equal(asset.filename,'意向板.txt');assert.notEqual(asset.file,'blob_forged')
 assert.deepEqual(s.inbox.find(x=>x.id===r.added[0].id).payload.blobs,[{id:asset.file,name:'意向板.txt'}])
})
test('撤回走 inbox-withdraw：别的连接撤不了，撤掉的从待确认里消失，改好可以再提',async t=>{
 const {mint,tool,state}=await boot(t)
 const A=await mint('Claude','propose'),B=await mint('Codex','propose')
 // The demo deadline moves with the clock. Always propose two genuine changes.
 const due=(await state()).tasks.find(t=>t.id==='t4').due
 const r=(await tool(A,'propose',{items:[{kind:'update',payload:{ref:'task:t4',due:shift(due,1)}},{kind:'mark',payload:{ref:'task:t0',action:'sent'}}]})).body.data
 assert.equal(r.added.length,2,JSON.stringify(r))
 const [u,m]=r.added.map(x=>x.id)
 assert.deepEqual((await tool(B,'withdraw_proposal',{ids:[u]})).body.data.withdrawn,[])
 const w=(await tool(A,'withdraw_proposal',{ids:[u]})).body.data
 assert.deepEqual(w.withdrawn,[u])
 const s=await state()
 assert(!s.inbox.some(x=>x.id===u)&&s.inbox.some(x=>x.id===m&&x.status==='open'))
 assert.match(s.changes[0].msg,/已撤回 1 条提议/)
 assert.equal((await tool(A,'propose',{items:[{kind:'update',payload:{ref:'task:t4',due:shift(due,2)}}]})).body.data.added.length,1)
})
test('待处理用同一份活的文字和读法：领到的就是 AIPrompt.job，交回文字也用 parseBack 读；意见存进 aiNotes 带时间',async t=>{
 const {mint,tool,state,admin}=await boot(t)
 const A=await mint('Claude','process')
 const took=(await tool(A,'take_job',{id:'review:task:t2'})).body
 assert(took.text.includes(AIPrompt.job('review',AIPrompt.material('review',await state(),{ref:'task:t2'},{day:today(),SkillHints}))),'领到的正文就是 AIPrompt.job')
 assert.match(took.text,/finish_job/)
 const bad=await tool(A,'finish_job',{id:'review:task:t2',result:'{"suggest":"return","notes":"没标拉椅净距"}'})
 assert.equal(bad.status,400);assert.match(bad.body.error,/没写要改什么/)
 const fin=await tool(A,'finish_job',{id:'review:task:t2',result:'好的：\n```json\n{"suggest":"return","notes":"没标拉椅净距","reason":"请补上拉椅后的净距再发我"}\n```'})
 assert.equal(fin.status,200,JSON.stringify(fin.body))
 const note=(await state()).aiNotes.find(n=>n.kind==='review'&&n.key==='task:t2')
 assert.deepEqual([note.text,note.suggest,note.reason,note.by],['没标拉椅净距','return','请补上拉椅后的净距再发我','Claude'])
 assert.match(note.at,/^\d{4}-\d\d-\d\dT/,'起草时间精确到分钟')
 // The page's copy-and-paste road: same jobs, by 「我的 AI（复制粘贴）」.
 const day=today()
 assert.equal((await admin('/api/v1/queue/take',{id:'brief:'+day})).status,200)
 const pb=await admin('/api/v1/queue/finish',{id:'brief:'+day,result:'今天先看灯具清单，再回客户。',by:'paste'})
 assert.equal(pb.status,200,JSON.stringify(pb.body))
 assert.equal((await state()).aiNotes.find(n=>n.kind==='brief').by,'我的 AI（复制粘贴）')
})
test('技能附带文件经网关取到（Practice.skillFiles），编号带 skill: 前缀也认',async t=>{
 const {mint,tool}=await boot(t)
 const A=await mint('Claude','read')
 const sk=(await tool(A,'get_skill',{id:'skill:scale'})).body.data
 assert(sk.files.some(f=>f.path==='scripts/scale_check.py'),JSON.stringify(sk.files))
 const f=(await tool(A,'get_skill_file',{id:'scale',path:'scripts/scale_check.py'})).body.data
 assert.match(f.text,/未在 Blender 里实测/)
 assert.equal(readFileSync(f.localPath,'utf8'),f.text)
})
test('导入：「只按规则」不排队，「交给我的 AI」进待处理',async t=>{
 const {admin}=await boot(t)
 assert.equal((await admin('/api/v1/ai/mode',{mode:'mine'})).status,200)
 const text='[2026-12-20 09:00] 沈禾：我周四上午发你软装方案'
 const rules=await admin('/api/v1/chat/batches',{name:'群一',source:'chat',text,ai:{on:false,mine:false}})
 assert.equal(rules.status,201,JSON.stringify(rules.body));assert.notEqual(rules.body.batch.status,'waiting')
 const mine=await admin('/api/v1/chat/batches',{name:'群二',source:'chat',text:text.replace('周四','周五'),ai:{on:false,mine:true}})
 assert.equal(mine.body.batch.status,'waiting')
 const q=(await admin('/api/v1/queue')).body
 assert(q.jobs.some(j=>j.id.startsWith('extract:'+mine.body.batch.id+'#')))
 assert(!q.jobs.some(j=>j.id.startsWith('extract:'+rules.body.batch.id+'#')))
})
