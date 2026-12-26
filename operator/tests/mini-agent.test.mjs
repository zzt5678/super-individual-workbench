import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createPublicKey,generateKeyPairSync} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {envelope,uid} from '../../studio/程序/src/desk/link.mjs'
import {providerInput,validInput} from '../../studio/程序/src/desk/protocol.mjs'
import {passage,stream} from '../chat/service.mjs'
import {replayLedger} from '../chat/device.mjs'
const q=()=>({id:uid(),mode:'agent',text:'工作台本地试验',style:'简洁',status:'unknown',trial:0,history:[],
 agent:{active:['inspect','ask'],context:'当前任务来自本机',observations:[]}})
const fresh=()=>generateKeyPairSync('ed25519').privateKey
test('长期连接先核对预置公钥及专网来源，拒绝其他设备，重启不重放，正常连用不沿用试用次数',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'mini-accept-')),path=join(dir,'test.sqlite')
 const key=fresh(),peer='100.80.50.5',until=Date.now()+1000000
 const device=createHash('sha256').update(createPublicKey(key).export({format:'der',type:'spki'})).digest('hex')
 let db=replayLedger(path),calls=0
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
 const server=()=>passage({peer,until,device,remember:db.remember,provider:async()=>{calls++;return {finished:true}}})
 let p=server()
 const run=(k,e,ip=peer)=>p.run(ip,e||envelope(k,q()),()=>{},new AbortController().signal)
 await assert.rejects(run(fresh()),/binding/)
 await assert.rejects(run(key,null,'100.80.50.4'),/expired/)
 const first=envelope(key,q())
 await run(key,first)
 await assert.rejects(run(key,first),/duplicate/)
 db.close();db=replayLedger(path);p=server()
 await assert.rejects(run(key,first),/duplicate/)
 await assert.rejects(run(fresh()),/binding/)
 for(let i=0;i<9;i++)await run(key)
 assert.equal(calls,10)
})
test('长期接口携带真正的可用工具、配对的 tool_result 和固定模型，不接受任意服务地址',async()=>{
 const input=q()
 input.agent.active=['launch','ask']
 input.agent.observations=[{id:'call_1',tool:'inspect',args:{source:'S1',goal:'deploy'},output:{ok:true,choices:['verify']}}]
 const body=providerInput(input)
 assert.deepEqual(body.messages.slice(-2).map(x=>x.role),['assistant','tool'])
 assert.equal(body.messages.at(-2).tool_calls[0].id,body.messages.at(-1).tool_call_id)
 assert(body.tools.some(x=>x.function.name==='launch')&&!body.tools.some(x=>x.function.name==='inspect'))
 assert(!validInput({...input,endpoint:'bad'}))
 assert(!validInput({...input,agent:{...input.agent,active:['random']}}))
 const data={choices:[{delta:{tool_calls:[{index:0,type:'function',function:{name:'launch',arguments:'{"route":"verify"}'}}]},finish_reason:'tool_calls'}]}
 const output=await stream('mock',input,()=>{},new AbortController().signal,async()=>new Response('data: '+JSON.stringify(data)+'\n\ndata: [DONE]\n\n'))
 assert.deepEqual(output,{tool:'launch',args:{route:'verify'}})
})
