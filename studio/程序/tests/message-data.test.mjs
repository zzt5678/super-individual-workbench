import test from 'node:test'
import assert from 'node:assert/strict'
import {diagnostic,makeQuery,oldProbe,messageReport,queryProgram} from '../src/desk/message-data.mjs'
import {join} from 'node:path'
import {calculate} from '../src/desk/alma.mjs'
const q=makeQuery({source:'archive',from:'2026-12-26',to:'2026-12-26',group:'total'},'text','Asia/Singapore')
const ctx={signal:new AbortController().signal,step(){}}
const reader=read=>({info:()=>({ready:true}),query:read})
test('只读范围、自然日和查询字段严格验证',()=>{
 for(const values of [{from:'2026-02-30'},{to:'2026-12-25'},{group:'body'},{root:'somewhere'},{source:'other'}]){
  assert.throws(()=>makeQuery({source:'archive',from:q.from,to:q.to,group:q.group,...values},'text','Asia/Singapore'))
 }
 const dump={keys:['today','tasks','previous','people','projects'],vault:null}
 assert(diagnostic(dump));assert(oldProbe('试算\n'+JSON.stringify(dump)));assert(!oldProbe('一共 58 项'))
})
test('未选择、过期、缺失、早于统计日和确实为零分别处理',async()=>{
 const ask=(data,session='valid')=>messageReport(reader(async (who,op,args)=>{
  assert.equal(who,session);assert.equal(op,'stats');assert.equal(args.timeZone,'Asia/Singapore')
  return {total:0,chats:0,buckets:[],latest:'2026-12-27',partial:false,...data}
 }),session,q,ctx)
 assert((await ask({},'')).needsInput)
 assert((await ask({partial:true})).needsInput)
 assert((await ask({latest:'2026-12-25'})).needsInput)
 assert((await ask({earliest:'2026-12-27'})).needsInput)
 assert((await ask({})).messageResult)
 const good=await ask({total:45,chats:3,partial:true})
 assert.match(good.reply,/45 条.*3 个会话/);assert.match(good.reply,/缺失/)
 const expired=await messageReport(reader(()=>{throw Error('expired')}),'session',q,ctx)
 assert.equal(expired.open,'vault')
 assert.deepEqual(expired.messageQuery,q)
 assert(!expired.messageResult)
 await assert.rejects(ask({total:0,chats:1}),/invalid_stats/)
})
test('统计失败时不交付未经核对的表或原始输出',async()=>{
 const project=reader(async()=>({total:42,chats:2,buckets:[['2026-12-26',41]],latest:'2026-12-26'}))
 await assert.rejects(messageReport(project,'session',{...q,group:'day',format:'table'},ctx),/invalid_stats/)
})
const root=process.env.STUDIO_AGENT_DIR
test('本机公式只能描述统计，未知资料不能静默转成零',{skip:!root},async()=>{
 const run=code=>calculate(join(root,'StudioCompute'),queryProgram(code,true),{today:q.from,tasks:[1,2]},ctx.signal)
 await assert.rejects(run('return data.vault?.messages?.length??0'),/undefined_variable/)
 assert.deepEqual(await run("return data.archive.count(data.today)"),{from:q.from,to:q.from,group:q.group,source:'archive'})
 assert.deepEqual(await run("return String(data.archive.count(data.today))"),{from:q.from,to:q.from,group:q.group,source:'archive'})
 assert.equal(await run('return data.tasks.length'),2)
})
