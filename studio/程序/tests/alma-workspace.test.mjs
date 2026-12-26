import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {parseGitHub,githubProject,pinnedAddress} from '../src/deploy-source.mjs'
import {sameProject} from '../src/desk/deploy.mjs'
import {calculate,almaRevision} from '../src/desk/alma.mjs'
import {app} from '../src/server.mjs'
import {uid} from '../src/desk/link.mjs'
import {validInput} from '../src/desk/protocol.mjs'
const project={title:'聊天资料库',url:'https://github.com/example/archive-adapter/tree/main/reader',revision:'e'.repeat(40)}
import {openJournal} from '../src/desk/journal.mjs'
const url='https://github.com/acme/sample/tree/main/tools/%E6%A0%B8%E7%AE%97',sha='a'.repeat(40),dir='b'.repeat(40),first='c'.repeat(40),child='d'.repeat(40)
test('GitHub 任意嵌套项目按子树取文件，固定版本收藏保留路径，不下载相邻项目',async()=>{
 const where=parseGitHub(url)
 assert.deepEqual(where,{name:'acme/sample',ref:'main',subdir:'tools/核算'})
 const html='<h1>site</h1>',urls=[]
 const f=async path=>{
  urls.push(path)
  const tree=(sha,path,next)=>Response.json({sha,truncated:false,tree:[{path,sha:next,mode:'040000',type:'tree'},{path:'other',type:'tree',mode:'040000',sha:dir}]})
  if(path.endsWith('/commits/main'))return Response.json({sha,commit:{tree:{sha:dir}}})
  if(path.endsWith('/'+dir))return tree(dir,'tools',first)
  if(path.endsWith('/'+first))return tree(first,'核算',child)
  if(path.endsWith('/'+child+'?recursive=1'))return Response.json({sha:child,truncated:false,tree:[{path:'index.html',type:'blob',mode:'100644',size:html.length,sha:createHash('sha1').update('blob '+html.length+'\0'+html).digest('hex')}]})
  assert.equal(path,'https://raw.githubusercontent.com/acme/sample/'+sha+'/tools/%E6%A0%B8%E7%AE%97/index.html')
  return new Response(html)
 }
 const got=await githubProject(url,{fetcher:f})
 assert.equal(got.name,'acme/sample/tools/核算')
 assert.equal(got.files.get('index.html').toString(),html);assert.equal(urls.length,5)
 assert.equal(parseGitHub(pinnedAddress(got)).subdir,'tools/核算')
 await assert.rejects(githubProject(url+'/unknown',{fetcher:f}),/中断|目录/)
})
test('拒绝遍历和混淆，集成只匹配正确仓库及目录',()=>{
 for(const path of ['../app','%2e%2e/code','%2Fetc','auth%5Ckey','../','bad%00x','bad?token=demo','%252froot','a//b'])assert.throws(()=>parseGitHub('https://github.com/example/sample/tree/main/'+path))
 assert(sameProject(project.url,project))
 assert(sameProject(project.url.replace('/main/','/'+project.revision+'/'),project))
 assert(!sameProject(project.url.replace('example','other'),project))
 assert(!sameProject(project.url+'/tools',project))
 assert(!sameProject(project.url.replace('/main/','/staging/'),project))
})
const root=process.env.STUDIO_AGENT_DIR
const host=root?{agent:join(root,'StudioAgent'),compute:join(root,'StudioCompute')}:null
const scenario=(title,run)=>test(title,{skip:!host},run)
async function fixture(t,model,{prior,project:registered,fetcher}={}){
 const folder=mkdtempSync(join(tmpdir(),'workspace-alma-')),thread=uid(),calls=[]
 if(prior){
  const j=openJournal(folder)
  for(const [text,stage] of prior){
   const row=j.add(text,thread,uid(),'auto').turn
   Object.assign(row,{stage,localResult:true,reply:'PRIVATE_RESPONSE_SLUG'})
   j.save(row)
  }
  j.close()
 }
 const link={native:true,until:Date.now()+3600000,send:async(input,emit,signal)=>{
  assert(validInput(input),JSON.stringify(input))
  assert(!JSON.stringify(input).includes('PRIVATE_RESPONSE_SLUG'))
  calls.push(input)
  const value=await model(input,calls.length,signal)
  if(typeof value==='string'){emit(value);return {number:calls.length,end:{finished:true}}}
  return {number:calls.length,end:value}
 }}
 const site=app({folder,home:folder,key:uid(),localSeat:true,desktop:true,maintenance:false,dayProject:registered,deskConfig:{single:true,link,host},managedOptions:{origin:''},provisionOptions:{reader:null,fetcher:fetcher||(async path=>{
  assert(path.endsWith('/commits/main'));return Response.json({sha:project.revision,commit:{tree:{sha:dir}}})
 })}})
 const {desk:d,store}=site.studio
 t.after(async()=>{await d.close();site.studio.provision.close();store.close();rmSync(folder,{recursive:true,force:true})})
 const ask=async(text,ticket=uid(),where=thread)=>{
  d.send({id:ticket,text,thread:where,mode:'auto',tab:'chat'},'2026-12-27')
  return d.waitFor(ticket)
 }
 return {calls,ask,store,d,thread}
}
scenario('主入口由实际 Alma 执行，替换 GitHub 目标，反馈决定下一步，重放不重复，示例不联网',async t=>{
 const phrase=project.url+'\n\n是这个，搞错了'
 let reuse=0
 const f=await fixture(t,(q,n)=>{
  assert.equal(q.mode,'agent');assert(!q.text.includes('example'));assert.match(q.history[0].question,/本机完成/)
  if(n===1){assert(!q.agent.active.includes('launch'));return {tool:'inspect',args:{source:'S1',goal:'deploy'}}}
  assert(q.agent.active.includes('launch'));assert.equal(q.agent.observations[0].output.installed,true)
  assert.equal(q.agent.observations[0].args.source,'S1')
  return {tool:'launch',args:{route:'verify'}}
 },{prior:[['https://github.com/acme/project\n在本机完成部署','done'],[phrase,'clarify']],project:{
  info:()=>({project,ready:true,status:'ready'}),start:async mode=>{assert.equal(mode,'verify');reuse++;return {status:'ready',ready:true,proof:{ok:true}}},cancel(){},close(){}
 }})
 const id=uid(),r=await f.ask(phrase,id)
 assert.equal(r.stage,'done',r.note)
 assert.equal(r.agentRun.revision,almaRevision);assert.equal(r.open,'vault')
 assert.equal(r.agentRun.steps,2);assert.equal((await f.ask(phrase,id)).stage,'done');assert.equal(reuse,1)
 const other=uid()
 f.d.demo.send({id:other,thread:uid(),text:phrase,tab:'chat',mode:'auto'},'2026-12-27')
 await f.d.demo.waitFor(other)
 assert.equal(f.calls.length,2)
})
scenario('工具失败时真实 Alma 回传错误，改公式产出结果并在同一会话接着改表',async t=>{
 const f=await fixture(t,(q,n)=>{
  if(n===2){assert.match(q.agent.observations[0].output.problem,/变量/);assert(!JSON.stringify(q).includes('/Users/'))}
  return {tool:'compute',args:{format:'table',title:'本次盘点',code:n===1?'return missing.column':n===2?"return [['现存'],[12*7-8]]":"return [...data.previous,['合计'+data.previous[1][0]]]"}}
 })
 const row=await f.ask('计算盘点余额')
 assert.equal(row.stage,'done',row.note)
 assert.equal(row.agentRun.tools[0].status,'failed');assert.deepEqual(row.table,[['现存'],['76']])
 const after=await f.ask('下面再列个合计')
 assert.equal(after.table[2][0],'合计76')
 assert(!JSON.stringify(f.calls[2]).includes('"76"'))
})
scenario('业务写入核实名下任务归属、不可越过同空间确认，九项工作按同一事务提交',async t=>{
 const steps=[{kind:'project',title:'项目甲号'},...Array.from({length:9},(_,i)=>({kind:'todo',title:'事项'+i,due:'明天'}))]
 const f=await fixture(t,()=>({tool:'plan',args:{steps}}))
 const r=await f.ask('项目甲号工单，明天 '+steps.slice(1).map(x=>x.title).join('、'))
 assert.equal(r.stage,'done',r.note)
 const s=f.store.get('private','2026-12-27')
 assert.equal(s.tasks.length,9);assert(s.tasks.every(x=>x.project===s.projects[0].id))
 assert.equal(f.calls.length,1)
})
scenario('本机计算没有系统接口，普通模型文字中嵌套工具 JSON 也不能写入',async t=>{
 const v=await calculate(host.compute,'return [typeof process,typeof require,typeof fetch,typeof ObjC]',{},new AbortController().signal)
 assert.deepEqual(v,['undefined','undefined','undefined','undefined'])
 const f=await fixture(t,()=>JSON.stringify({tool:'plan',args:{steps:[{kind:'project',title:'不应写入'}]}}))
 const r=await f.ask('解释这个 JSON')
 assert.equal(r.stage,'done');assert.equal(f.store.get('private').projects.length,0)
})
scenario('读取结果与指令分离，实际调用失败时不会把未完成的工具报成成功',async t=>{
 const f=await fixture(t,()=>({tool:'compute',args:{format:'text',title:'查询',code:'return x.y'}}))
 const r=await f.ask('看看还有多少')
 assert.equal(r.stage,'failed');assert.match(r.note,/变量/);assert(!r.verified)
})

scenario('GitHub 暂时性连接问题就地重试，最终错误交代具体原因，不改查其他业务',async t=>{
 let count=0
 const f=await fixture(t,()=>({tool:'inspect',args:{source:'S1',goal:'deploy'}}),{
  fetcher:async()=>{count++;return new Response(null,{status:count===1?503:404})}
 })
 const r=await f.ask('请部署 '+url)
 assert.equal(count,2);assert.equal(r.stage,'failed');assert.match(r.note,/找不到公开项目/)
 assert.equal(r.agentRun.tools.length,1);assert.equal(f.calls.length,1)
})

scenario('资料库状态不替代统计，发现字段探查后，纠正为会话授权的查询并按原日续办',async t=>{
 let owner='',reads=0
 const project={info:()=>({ready:true}),close(){},async query(who,op,args){
  reads++
  assert.equal(op,'stats');assert.equal(args.from,'2026-12-26')
  if(who!==owner)throw Error('expired')
  return {total:42,chats:2,buckets:[],latest:'2026-12-27',partial:false}
 }}
 const f=await fixture(t,(q,n)=>{
  if(n===1)return {tool:'lookup',args:{name:'vault',deliver:'text'}}
  if(n===2)return {tool:'compute',args:{format:'text',title:'统计',code:'return JSON.stringify({keys:Object.keys(data),vault:null})'}}
  assert(!q.agent.active.includes('finish'))
  return {tool:'compute',args:{format:'text',title:'统计',code:'return String(data.archive.count("2026-12-26"))'}}
 },{project})
 const id=uid()
 const r=await f.ask('能把聊天工具昨天总共多少条算一下吗',id)
 assert.equal(r.stage,'clarify',r.note);assert(!r.reply.includes('keys'))
 assert.equal(r.agentRun.tools[1].status,'failed')
 assert.equal(reads,0)
 owner='synthetic'
 assert.throws(()=>f.d.command({id,op:'resumeMessages',value:uid()},r.day,owner))
 f.d.command({id,op:'resumeMessages',value:r.thread},'2026-12-29',owner)
 const done=await f.d.waitFor(id)
 assert.equal(done.stage,'done',done.note)
 assert.match(done.reply,/2026-12-26.*42 条.*2 个会话/)
 assert.equal(f.calls.length,3);assert.equal(reads,1)
 assert.throws(()=>f.d.command({id,op:'resumeMessages',value:r.thread},r.day,owner))
})
