import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {app} from '../src/server.mjs'
import {uid} from '../src/desk/link.mjs'
import {validInput} from '../src/desk/protocol.mjs'
const bin=process.env.STUDIO_AGENT_DIR
test('真实 Alma 不能用空项目查询结果代替建单，后续回合必须以入库回执为准',{skip:!bin},async t=>{
 const folder=mkdtempSync(join(tmpdir(),'agent-outcome-'))
 const calls=[]
 const host={agent:join(bin,'StudioAgent'),compute:join(bin,'StudioCompute')}
 const link={native:true,until:Date.now()+90000,async send(input){
  assert(validInput(input));calls.push(input)
  if(calls.length===1)return {number:1,end:{tool:'lookup',args:{name:'projects',deliver:'records'}}}
  assert.equal(input.agent.observations[0].output.count,0)
  assert.equal(input.agent.observations[0].args.deliver,'records')
  assert(!input.agent.active.includes('finish'));assert(input.agent.active.includes('plan'))
  return {number:2,end:{tool:'plan',args:{steps:[{kind:'project',title:'青江'},{kind:'todo',title:'核尺寸',due:'明天'}]}}}
 }}
 const server=app({key:uid(),folder,home:folder,localSeat:true,desktop:true,maintenance:false,deskConfig:{single:true,host,link},managedOptions:{origin:''},provisionOptions:{reader:null}})
 const {desk,store,provision}=server.studio
 t.after(async()=>{await desk.close();provision.close();store.close();rmSync(folder,{recursive:true,force:true})})
 const id=uid()
 desk.send({id,thread:uid(),text:'青江这个项目交给我，明天核尺寸，在工作台记好。',mode:'auto',tab:'chat'},'2026-12-27')
 const r=await desk.waitFor(id)
 assert.equal(r.stage,'done',r.note);assert.equal(r.verified,2)
 const state=store.get('private')
 assert.equal(state.tasks[0].project,state.projects[0].id)
 assert.deepEqual(r.agentRun.tools.map(t=>t.tool),['lookup','plan'])
})
