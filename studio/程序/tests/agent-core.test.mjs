import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,readFileSync,readdirSync,writeFileSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createKernel,fault} from '../src/agent/kernel.mjs'
import {createAgent} from '../src/agent/capabilities.mjs'
import {questionPlan,modelRequest} from '../src/agent/planning.mjs'
import {main} from '../src/agent/cli.mjs'
const root=t=>{const p=mkdtempSync(join(tmpdir(),'agent-validation-'));t.after(()=>rmSync(p,{force:true,recursive:true}));return p}
const sample=n=>readFileSync(new URL('../src/agent/samples/'+n,import.meta.url))
const mac=process.platform==='darwin'
const fixture=(v={})=>{
 let version=0
 return {id:'trial',version:'1',name:'Independent',check:async()=>{},install:async()=>'revision-'+(++version),
  open:async ref=>({ref,alive:()=>true,close:async()=>{}}),verify:async()=>true,execute:async s=>s.ref,...v}
}
test('独立内核可注册其他行业工具，验证失败留用原服务，成功后可回退',async t=>{
 let ok=true
 const a=createKernel({root:root(t),adapters:[fixture({verify:async()=>ok})]})
 t.after(()=>a.close())
 assert.equal((await a.launch('trial').wait).stage,'done')
 ok=false
 const failure=await a.launch('trial',{action:'repair'}).wait
 assert.equal(failure.stage,'failed');assert.equal(failure.cause,'verify')
 assert.equal(failure.steps.at(-1).key,'retained')
 assert.equal(await a.execute('trial'),'revision-1')
 ok=true
 assert.equal((await a.launch('trial',{action:'repair'}).wait).stage,'done')
 assert.notEqual(await a.execute('trial'),'revision-1')
 assert.equal((await a.launch('trial',{action:'revert'}).wait).stage,'done')
 assert.equal(await a.execute('trial'),'revision-1')
})
test('只按已验证的修复结果调整，隔离不同版本。模型无权注入命令或输出未知动作',async t=>{
 const base=root(t)
 let fail=2,calls=0
 const spec=fixture({verify:async()=>{if(fail-->0)throw fault('timeout');return true}})
 const advisor=async facts=>{calls++;assert.deepEqual(Object.keys(facts).sort(),['arch','capability','options','problem','system']);return 'unapproved'}
 const a=createKernel({root:base,adapters:[spec]})
 const first=await a.launch('trial',{advisor}).wait
 assert.equal(first.stage,'done')
 assert.equal(calls,1)
 assert.deepEqual(first.steps.filter(x=>x.key==='rules').map(x=>x.detail),['retry','replace'])
 const stats=a.report()[0].fixes
 assert.equal(stats.find(x=>x.action==='retry').fail,1);assert.equal(stats.find(x=>x.action==='replace').success,1)
 await a.close()
 fail=1
 const b=createKernel({root:base,adapters:[spec]})
 const again=await b.launch('trial').wait
 assert(again.steps.some(x=>x.key==='history'&&x.detail==='replace'))
 await b.close()
 const c=createKernel({root:base,adapters:[{...spec,version:'2'}]})
 assert.equal(c.report()[0].fixes.length,0)
 await c.close()
})
test('取消部署、中断后关闭、禁止并行写入和目录替换',async t=>{
 let unlock
 const a=createKernel({root:root(t),adapters:[fixture({verify:async()=>new Promise(r=>unlock=r)})]})
 const {wait}=a.launch('trial')
 assert.throws(()=>a.launch('trial'),{agentCode:'busy'})
 await new Promise(r=>setImmediate(r))
 a.cancel('trial');unlock(true)
 assert.equal((await wait).stage,'cancelled')
 assert.equal(a.summary()[0].status,'new')
 await a.close()
 const dir=root(t);symlinkSync(root(t),join(dir,'agent-state'),'dir')
 assert.throws(()=>createAgent({root:dir}),{agentCode:'storage'})
})
test('真实独立清单服务，带引号和闰日、缺列、异常行、学习叫法与遗忘，报告不含客户字段',async t=>{
 const base=root(t),a=createAgent({root:base})
 const check=s=>a.execute('tasks','check',{bytes:Buffer.from(s)})
 await assert.rejects(check('x'),{agentCode:'stopped'})
 assert.equal((await a.launch('tasks').wait).stage,'done')
 const out=await check('编号,负责人,截止日期\nx1,"赵,敏",2024-02-29\nx1,,2025-02-29\nx3,Sample-Person,2026/11/05')
 assert.equal(out.affected,1);assert.equal(out.counts.duplicate,1);assert.equal(out.counts.owner,1);assert.equal(out.counts.date,1)
 const last=a.summary().find(x=>x.id==='tasks').lastWork
 a.rate(last.id,1);assert(a.report().find(x=>x.id==='tasks').results.some(r=>r.positive===1))
 await assert.rejects(check('序号,日期\n1,未知'),{agentCode:'columns'})
 await assert.rejects(check('编号,负责人,截止日期\nA,张,\0'),{agentCode:'format'})
 a.teach('tasks','  周五查漏  ');assert.equal(a.recognize('周五查漏'),'tasks')
 assert.equal(questionPlan('周五查漏',a.recognize('周五查漏')).id,'tasks')
 assert.throws(()=>a.teach('tasks','<raw>'))
 const report=JSON.stringify(a.report());assert(!report.includes('Sample-Person')&&!report.includes('周五查漏')&&!report.includes('赵'))
 await a.close()
 const b=createAgent({root:base})
 await b.restore();assert.equal(b.summary().find(x=>x.id==='tasks').status,'ready')
 assert.equal(b.recognize('周五查漏'),'tasks')
 b.forget('tasks','周五查漏');assert(!b.recognize('周五查漏'))
 await b.stop('tasks');await b.close()
 const c=createAgent({root:base});await c.restore()
 assert.equal(c.summary().find(x=>x.id==='tasks').status,'stopped')
 await c.close()
})
test('已安装代码有改动时不能执行，自动恢复经过校验的版本',async t=>{
 const dir=root(t),a=createAgent({root:dir})
 t.after(()=>a.close())
 assert.equal((await a.launch('tasks').wait).stage,'done')
 await a.stop('tasks')
 const parent=join(dir,'agent-state','tasks')
 const before=readdirSync(parent)[0]
 writeFileSync(join(parent,before,'tasks.cjs'),'throw Error("UNTRUSTED")')
 const job=await a.launch('tasks').wait
 assert.equal(job.stage,'done');assert(job.steps.some(s=>s.key==='fault'&&s.detail==='integrity'))
 assert(job.steps.some(s=>s.key==='rules'&&s.detail==='replace'))
 assert.equal((await a.execute('tasks','example')).affected,2)
 const back=await a.launch('tasks',{action:'revert'}).wait
 assert.equal(back.stage,'failed');assert.equal(back.cause,'integrity')
 assert.equal((await a.execute('tasks','example')).rows,3)
})
test('真实 PDF 从导入到准确预览，项目隔离、重复导入、服务重启、移除、原件未动',{skip:!mac},async t=>{
 const dir=root(t)
 const a=createAgent({root:dir});t.after(()=>a.close())
 const v=await a.launch('drawings').wait
 assert.equal(v.stage,'done');assert(v.steps.some(s=>s.key==='page-match'))
 const file=sample('sample-a.pdf')
 const req={scope:'p01',name:'现场图纸.pdf',bytes:file}
 const put=await a.execute('drawings','put',req)
 assert.equal(put.pages,2);assert.equal(put.indexed,2)
 assert((await a.execute('drawings','put',req)).duplicate)
 assert.equal((await a.execute('drawings','find',{q:'A-103',scope:'p02'})).total,0)
 const find=await a.execute('drawings','find',{q:'Ａ－１０３',scope:'p01'})
 assert.equal(find.hits[0].page,2);assert.equal(find.hits[0].name,req.name)
 await assert.rejects(a.execute('drawings','page',{id:put.id,page:2,scope:'p02'}))
 const buf=await a.execute('drawings','page',{id:put.id,page:2,scope:'p01'})
 assert.equal(buf.readUInt32BE(16),1740);assert.equal(buf.readUInt32BE(20),1230)
 await assert.rejects(a.execute('drawings','put',{...req,name:'../bad.pdf'}))
 await assert.rejects(a.execute('drawings','put',{...req,bytes:Buffer.from('not pdf')}),{agentCode:'format'})
 const safe=JSON.stringify([a.report(),a.summary()])
 assert(!safe.includes(req.name)&&!safe.includes('A-103')&&!safe.includes(put.id))
 await a.close()
 const b=createAgent({root:dir});t.after(()=>b.close())
 await b.restore()
 assert.equal((await b.execute('drawings','find',{q:'Window Elevation',scope:'p01'})).total,1)
 await b.execute('drawings','remove',{scope:'p01',id:put.id})
 assert.equal((await b.execute('drawings','find',{q:'window',scope:'p01'})).total,0)
 assert.deepEqual(sample('sample-a.pdf'),file)
})
test('独立 CLI 可脱离工作台使用。意图提取、受限模型和不确定请求',async t=>{
 const dir=root(t)
 assert.equal((await main([dir,'plan','我要找图纸 A-103'])).q,'A-103')
 assert.equal(questionPlan('给我核对任务清单').id,'tasks')
 assert.equal(questionPlan('安装别的东西').id,'ask')
 const m=modelRequest('intent','处理我的清单')
 assert(m.accept({route:'tasks'}));assert(!m.accept({route:'tasks',shell:'extra'}));assert(!m.accept({route:'custom'}))
 assert.throws(()=>modelRequest('repair',{capability:'custom'}))
 assert.equal((await main([dir,'verify','tasks']))[0].status,'verified')
 const path=join(dir,'input.csv');writeFileSync(path,sample('tasks.csv'))
 assert.equal((await main([dir,'check',path])).affected,2)
})
test('离线改进报告只接受枚举和计数，含文件内容或任意字段时拒绝',async t=>{
 const {summarize}=await import('../../../operator/agent/feedback.mjs')
 const a=createAgent({root:root(t)});t.after(()=>a.close())
 await a.launch('tasks').wait
 await a.execute('tasks','check',{bytes:sample('tasks.csv')})
 a.rate(a.summary().find(x=>x.id==='tasks').lastWork.id,-1)
 const p={format:'studio-agent-feedback-1',rows:a.report()},s=summarize([p]).find(x=>x.tool==='tasks')
 assert.equal(s.workDone,1);assert.equal(s.poor,1);assert.equal(s.enabled,1);assert.equal(s.topFailure,null)
 assert.throws(()=>summarize([{...p,source:'private'}]))
 p.rows[0].environment='unknown-value'
 assert.throws(()=>summarize([p]))
})
test('同一核心独立服务内容团队，不加载工作台界面或设计项目',async t=>{
 const {reviewWithKernel}=await import('../../../operator/agent/other-work.mjs')
 const example=JSON.parse(readFileSync(new URL('../../../operator/agent/draft.json',import.meta.url)))
 const dir=root(t),r=await reviewWithKernel(dir,example)
 assert.deepEqual(r.missing,['材质']);assert.equal(r.passed,false)
 assert.equal((await reviewWithKernel(dir,{...example,text:example.text+'材质为木。'})).passed,true)
 assert(!readdirSync(dir).includes('studio.sqlite'))
})
