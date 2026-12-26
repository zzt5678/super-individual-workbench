import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {mkdtempSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {app} from '../src/server.mjs'
import {uid} from '../src/desk/link.mjs'
import {parseLocal,confirmNeeded} from '../src/desk/actions.mjs'
import {gitTask,deploymentAction} from '../src/desk/deploy.mjs'
import {githubProject,publicPath,includePath} from '../src/deploy-source.mjs'
import {analyse} from '../src/deploy-runtime.mjs'

const url='https://github.com/office/project',sha='a'.repeat(40),tree='b'.repeat(40)
const task=url+' \n\n在本机完成这个项目的部署应用'
const blob=(path,b)=>({type:'blob',mode:'100644',path,size:b.length,sha:createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')})
function tar(paths){
 const blocks=[]
 for(const [path,b] of paths){
  const header=Buffer.alloc(512)
  header.write('project-'+sha+'/'+path)
  header.write(b.length.toString(8).padStart(11,'0'),124)
  header.fill(32,148,156);header[156]=48
  const sum=header.reduce((a,v)=>a+v,0)
  header.write(sum.toString(8).padStart(6,'0')+'\0 ',148)
  blocks.push(header,b,Buffer.alloc((512-b.length%512)%512))
 }
 blocks.push(Buffer.alloc(1024))
 return gzipSync(Buffer.concat(blocks),{level:1})
}
function source(files,{archive,missing=false}={}){
 const calls=[]
 const fetcher=async(path,options)=>{
  assert(!options.headers.Authorization)
  calls.push(path)
  if(missing)return new Response(null,{status:404})
  if(path.endsWith('commits/HEAD'))return Response.json({sha,commit:{tree:{sha:tree}}})
  if(path.includes('/git/trees/'))return Response.json({sha:tree,truncated:false,tree:[...files].map(([p,b])=>blob(p,b))})
  if(path.startsWith('https://codeload.github.com/'))return new Response(archive===null?null:archive||tar(files),{status:archive===null?503:200})
  const name=decodeURIComponent(path.split('/'+sha+'/')[1])
  assert.ok(files.has(name))
  return new Response(files.get(name))
 }
 return {calls,fetcher}
}
test('公开源码保留服务器入口与鉴权模块，本机的私密文件过滤不变',()=>{
 for(const n of ['src/local.mjs','src/auth.js','src/tokens.mjs','src/backup.mjs']){
  assert(publicPath(n));assert(!includePath(n))
 }
 for(const n of ['../local.mjs','.env','tokens.json','credentials/local.mjs','src/local.secret.js','src/passwords.js','src/.local.mjs'])assert(!publicPath(n))
})
test('一个公开压缩包处理大于 240 项、大于 4 MiB 的单文件、总计大于 20 MiB 的仓库',async()=>{
 const files=new Map([['index.html',Buffer.alloc(7400000,97)]])
 for(let i=0;i<289;i++)files.set('程序/asset'+i+'.js',Buffer.alloc(65000,98))
 const f=source(files)
 const result=await githubProject(url,{...f,budget:64*1024*1024})
 assert.equal(result.files.size,290);assert(result.total>20*1024*1024)
 assert.equal(f.calls.length,3)
 assert.equal(f.calls[2],'https://codeload.github.com/office/project/tar.gz/'+sha)
 assert.deepEqual(result.files.get('程序/asset288.js'),files.get('程序/asset288.js'))
})
test('压缩包丢项按同一提交补齐，断线重取，内容错配不写入',async()=>{
 const files=new Map(Array.from({length:8},(_,i)=>['doc'+i+'.txt',Buffer.from('abc')]))
 for(const archive of [tar([...files].slice(1)),null]){
  const f=source(files,{archive})
  assert.equal((await githubProject(url,f)).files.size,8)
  assert.equal(f.calls.length,archive?4:11)
 }
 const wrong=new Map(files);wrong.set('doc1.txt',Buffer.from('abd'))
 await assert.rejects(githubProject(url,source(files,{archive:tar(wrong)})),/不一致/)
})
test('明确本机部署无需两轮确认，单发链接、询问、否定、多个项目不自动安装',()=>{
 const job=parseLocal(task)
 assert(job.execute);assert.equal(confirmNeeded(job,true),false)
 for(const text of [url,'如何部署 '+url,'只分析不要运行 '+url,'部署失败 '+url,'别部署 '+url,url+' '+url,'https://github.com/office/project?token=demo', '看看 '+url+'/tree/deploy'])assert(!gitTask(text)?.execute)
 assert.equal(gitTask('直接部署吧',task).execute,true)
 assert(!gitTask('部署吧','昨天的汇总'))
})
test('GitHub 汇报具体原因并区分没有启动的准备工作',async()=>{
 const run=async({missing=false,files})=>{
  const root=mkdtempSync(join(tmpdir(),'assistant-deploy-'))
  const local=app({key:uid(),folder:root,home:root,desktop:true,localSeat:true,maintenance:false,managedOptions:{origin:''},deskConfig:{single:true},provisionOptions:{reader:null,...source(files,{missing})}})
  try{
   const d=local.studio.desk,id=uid()
   d.send({id,thread:uid(),text:task,tab:'chat',mode:'auto'},'2026-12-26')
   const r=await d.waitFor(id)
   if(missing)assert(!existsSync(join(root,'StudioApps')))
   return r
  }finally{await local.studio.desk.close();local.studio.provision.close();local.studio.store.close();rmSync(root,{recursive:true,force:true})}
 }
 const miss=await run({missing:true,files:new Map()})
 assert.equal(miss.stage,'failed');assert.match(miss.note,/找不到公开项目/)
 const result=await run({files:new Map([['package.json',Buffer.from('{"main":"main.js"}')],['main.js',Buffer.from('console.log("Hello")')]])})
 assert.equal(result.stage,'clarify');assert.match(result.reply,/尚未启动/);assert(!result.deployment)
})
test('普通 Node 服务优先于静态介绍页，项目清单中的 shell 语句不会成为入口',()=>{
 const files=new Map([['package.json',Buffer.from('{"scripts":{"start":"node src/http.js"}}')],['src/http.js',Buffer.from('import http from "node:http";http.createServer(handler).listen(3000)')],['index.html',Buffer.from('<p>demo</p>')]])
 const a=analyse({source:'github',files},{})
 if(process.platform==='darwin'){assert.equal(a.plans.web.entry,'src/http.js');assert.equal(a.available[0],'web')}
 assert.equal(analyse({files,source:'local'},{}).plans.web,undefined)
 files.set('package.json',Buffer.from('{"scripts":{"start":"node src/http.js && something"}}'))
 assert.equal(analyse({source:'github',files},{}).plans.web,undefined)
})
test('部署决策只传候选项，在线失败时仍在本机执行，执行失败显示原始可用原因',async()=>{
 let count=0
 const local=deploymentAction({
  link:{until:Date.now()+30000,send:async input=>{count++;assert(!input.text.includes('office'));assert.deepEqual(input.history,[]);throw Error('offline')}},
  provision:{
   check:async()=>({name:'office/project',commit:sha,token:'a',notes:[],choices:[{id:'studio',label:'完整应用'},{id:'site',label:'纯网页'}]}),
   start:(_v,_day,ctx)=>{assert.equal(ctx.route,'studio');return {job:{stage:'failed',result:'业务接口校验异常'}}},
   wait:async()=>{}
  }
 })
 await assert.rejects(local(parseLocal(task),{signal:new AbortController().signal,thread:uid(),step:()=>{}}),e=>e.userText==='业务接口校验异常')
 assert.equal(count,1)
})
