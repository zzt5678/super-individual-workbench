import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,symlinkSync,utimesSync,appendFileSync,lstatSync,readdirSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {request} from 'node:http'
import {app} from '../src/server.mjs'
import {obstacle} from '../src/deploy-runtime.mjs'
import {createRelay,issue,ledger,inventory} from '../../../operator/relay.mjs'

const key='P'.repeat(42),day='2024-09-19'
const base=t=>{const dir=mkdtempSync(join(tmpdir(),'studio-provision-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
const fixture=(t,params={})=>{
 const home=base(t),folder=base(t)
 const server=app({home,folder,localSeat:true,maintenance:false,key,managedOptions:{origin:''},...params})
 const {provision:p,store,watch,queue}=server.studio
 if(p)t.after(()=>{p.close();store.close()})
 else t.after(()=>store.close())
 return {p,home,folder,server,store,watch,queue}
}
const run=async(p,preview,mode='local')=>{
 const v=p.start({token:preview.token,mode},day)
 assert.equal(v.job.stage,'running')
 await p.wait()
 return p.summary()
}
const fetchLocal=(url,path='')=>new Promise((resolve,reject)=>{
 const u=new URL(url)
 const r=request({hostname:'127.0.0.1',port:u.port,path:path||u.pathname,headers:{Host:u.host},agent:false},res=>{
  const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>resolve({headers:res.headers,status:res.statusCode,body:Buffer.concat(chunks).toString()}))
 });r.on('error',reject);r.end()
})
const files=(root,map)=>{mkdirSync(root,{recursive:true});for(const [name,data] of Object.entries(map))writeFileSync(join(root,name),data)}
const voice={source:'catalog',value:'voice'}

test('内置项目从预览到启动、真实 HTTP 回读、停止、重新打开、保留改动撤回',async t=>{
 const {p,home}=fixture(t)
 const preview=await p.check(voice)
 assert(!existsSync(join(home,'StudioApps')))
 await assert.rejects(p.check({...voice,cmd:'unexpected'}))
 assert.throws(()=>p.start({token:preview.token,mode:'local'}))
 const live=await p.check(voice)
 assert.throws(()=>p.start({token:live.token,mode:'own'}))
 const out=await run(p,live)
 assert.equal(out.job.stage,'done',out.job.result)
 const x=out.apps[0],page=await fetchLocal(x.url)
 assert.equal(page.status,200);assert(page.body.includes('远端语音桥'));assert(page.headers['content-security-policy'])
 assert.equal((await fetchLocal(x.url,'/')).status,404)
 assert.equal((await fetchLocal(x.url,new URL(x.url).pathname+'../LICENSE')).status,404)
 assert.throws(()=>p.start({token:live.token,mode:'local'}))
 await p.control({action:'stop',id:x.id})
 await assert.rejects(fetchLocal(x.url))
 await p.control({action:'restart',id:x.id})
 assert.match(p.summary().apps[0].url,/^http:\/\/localhost:\d+\//)
 const orig=join(x.root,'project','index.html')
 appendFileSync(orig,'<p>local change</p>')
 await p.control({action:'stop',id:x.id})
 await assert.rejects(p.control({action:'restart',id:x.id}),/有改动/)
 const {archived}=await p.control({action:'archive',id:x.id})
 assert(!existsSync(orig));assert(readFileSync(join(archived,'project','index.html'),'utf8').endsWith('local change</p>'))
 await assert.rejects(p.control({action:'archive',id:x.id}))
})
test('本机项目检查后内容变化、不安全链接、重复启动、用户目录覆盖和执行脚本被拦截',async t=>{
 const {p,home}=fixture(t)
 const value=join(home,'test'),source='local',outside=base(t)
 files(value,{'index.html':'<p>hello</p>','.env':'fake','secret.txt':'fake'})
 symlinkSync(outside,join(value,'link'),'dir')
 await assert.rejects(p.check({source,value:home}))
 const a=await p.check({source,value});assert.equal(a.count,1)
 appendFileSync(join(value,'index.html'),' changed')
 const first=await run(p,a)
 assert.equal(first.job.stage,'failed');assert.equal(first.apps.length,0)
 symlinkSync(outside,join(home,'StudioApps'),'dir')
 await assert.rejects(p.check({source,value}))
 assert.deepEqual(readdirSync(outside),[])
})
test('没有端口时自动回退到已校验离线文件，不更改系统或执行下载脚本',async t=>{
 const {p}=fixture(t,{provisionOptions:{serve:async()=>{throw obstacle('port','端口不可用')}}})
 const x=await run(p,await p.check(voice))
 assert.equal(x.job.stage,'done');assert.equal(x.apps[0].route,'portable')
 assert(existsSync(join(x.apps[0].root,'project','VoiceBridge.html')))
})
test('安装目录不存在时原子建立，Node 入口只检查语法，项目代码从未执行',async t=>{
 const {p,home}=fixture(t)
 const value=join(home,'demo')
 const trap=join(home,'executed')
 files(value,{'package.json':'{"main":"server.js","scripts":{"postinstall":"unexpected"}}','server.js':'require("node:fs").writeFileSync('+JSON.stringify(trap)+',"x")'})
 const x=await run(p,await p.check({source:'local',value}))
 assert.equal(x.job.stage,'done',x.job.result)
 assert.equal(x.apps[0].stage,'prepared');assert(!existsSync(trap))
})
test('本机聊天记录导出页只用本地规则、首次读取和追加去重、待处理不可领、暂停和撤回均保留消息与原件',async t=>{
 const {p,home,store,watch,queue}=fixture(t)
 const value=join(home,'导出'),file=join(value,'a.txt')
 const lines=readFileSync(new URL('./fixtures/chat/archive-pc.txt',import.meta.url))
 files(value,{'a.txt':lines,'b.db':'not readable','c.log':'hidden'})
 utimesSync(file,new Date(0),new Date(0))
 const q=await p.check({source:'archive',value},day)
 assert.equal(q.count,1);assert.equal(q.sample,3);assert.equal(q.skipped,2)
 const result=await run(p,q)
 assert.equal(result.job.stage,'done',result.job.result)
 const f=result.folders[0]
 assert.equal(f.fresh,3)
 const count=()=>store.db.prepare('SELECT COUNT(*) n FROM chat_messages').get().n
 assert.equal(count(),3);assert.equal(store.db.prepare('SELECT COUNT(*) n FROM chat_parts').get().n,0)
 const cmd=action=>p.control({action,id:f.id},day)
 await cmd('pause')
 appendFileSync(file,'\n小银 2026/12/18 21:06:07\n新增内容\n')
 utimesSync(file,new Date(1000),new Date(1000))
 await p.tick(day);assert.equal(count(),3)
 await cmd('resume')
 assert.equal(count(),4);assert.equal(p.summary().folders[0].duplicates,3)
 const txt=readFileSync(file)
 writeFileSync(file,Buffer.concat([txt,Buffer.from('\n小银 2026/12/18 21:07:01\n新消息\n')]))
 utimesSync(file,new Date(2000),new Date(2000));watch.scan()
 assert.equal(watch.pending('private').length,0)
 const id=watch.pending('private',true)[0].id
 assert.throws(()=>watch.open(id),/授权/)
 await assert.rejects(queue.take('private',day,'watch:'+id))
 await cmd('sync');assert.equal(count(),5)
 const original=readFileSync(file)
 await cmd('detach');assert.equal(p.summary().folders.length,0);assert.equal(count(),5)
 assert.deepEqual(readFileSync(file),original)
})
test('文件夹被替换、整机目录或聊天软件数据库目录不会被读取',async t=>{
 const {p,home}=fixture(t)
 for(const v of ['ChatApp Files','Desktop','com.example.chat']){
  const value=join(home,v)
  mkdirSync(value)
  await assert.rejects(p.check({source:'archive',value}))
 }
 const result=await run(p,await p.check({source:'archive',value:''}))
 const f=result.folders[0]
 assert(lstatSync(f.path).isDirectory())
 renameSync(f.path,f.path+'-old');mkdirSync(f.path)
 await p.control({action:'sync',id:f.id})
 assert.match(p.summary().folders[0].error,/更换/)
})
test('真实签名与模拟模型：部署卡仅扣一次，结构化故障发起第二轮，真实文件、路径、标识、日志都不出机',async t=>{
 const db=ledger(':memory:'),seen=[]
 t.after(()=>db.close())
 const card=issue(db,'setup')
 const {handle}=createRelay({db,provider:async(kind,facts)=>{
  assert.equal(kind,'deploy');seen.push(facts)
  return {route:facts.problem==='none'?'site':'portable'}
 }})
 const origin='https://example.invalid',fetcher=async(url,{body})=>{
  assert.equal(url,origin+'/v1/assist')
  return Response.json(await handle(JSON.parse(body)))
 }
 const {p,server,home}=fixture(t,{managedOptions:{origin,fetcher},provisionOptions:{serve:async()=>{throw obstacle('port','模拟本机诊断')}}})
 const route=server.studio.routes.match('POST','/api/v1/managed/activate').route
 await route.handler({req:{method:'POST'},via:'loop',identity:{kind:'key'},json:async()=>({kind:'setup',code:card.code}),send:()=>{}})
 const a=await p.check(voice)
 assert.equal(a.hosted,true)
 const x=await run(p,a,'hosted')
 assert.equal(x.job.stage,'done',x.job.result);assert.equal(x.apps[0].route,'portable')
 assert.equal(inventory(db)[0].used,1)
 assert.equal(seen.length,2);assert.equal(seen[1].problem,'port')
 for(const s of [home,a.name,'bridge.js','模拟本机诊断',card.code,a.token,x.job.id])assert(!JSON.stringify(seen).includes(s))
 assert(!p.summary().hosted)
})
test('聊天工具个人接口和部署接口仅限本机主理人私有空间，普通远程工作站不注册',async t=>{
 const {server}=fixture(t)
 for(const [method,path] of [['GET','/api/v1/provision'],['POST','/api/v1/provision/reader/search'],['POST','/api/v1/provision/start']]){
  const {route}=server.studio.routes.match(method,path)
  assert.equal(route.need,'admin');assert(route.space)
  for(const params of [{via:'lan'},{space:'demo'},{identity:{kind:'token'}},{identity:{kind:'device'}}]){
   await assert.rejects(route.handler({via:'loop',space:'private',identity:{kind:'session'},...params}),{status:403})
  }
 }
 const other=fixture(t,{localSeat:false})
 assert(!other.server.studio.routes.match('GET','/api/v1/provision').route)
})

test('同一秒同文跨群不丢，同一会话重读只补差额，正文与会话标识不进入 AI 队列与安装清单',async t=>{
 const reader={async query(a){
  if(a[0]==='status')return {status:'VERIFIED_SNAPSHOT_AVAILABLE',snapshot_captured_at:'2024-09-19T02:00:00Z'}
  if(a[0]==='contacts')return {contacts:['test-one','test-two'].map(username=>({username,display_name:'示例群',is_group:true}))}
  if(a[0]==='history'){
   const messages=[1,2].map(local_id=>({local_id,time:day+' 10:12:14',sender:'虚构成员',content:'收到',local_type:1}))
   return {username:a[1],count:2,messages}
  }
  throw Error()
 }}
 const {p,store}=fixture(t,{provisionOptions:{reader}})
 const query=(op,x)=>p.reader.run(op,x,day)
 const {results}=await query('search',{name:'示例群'})
 for(const i of [0,1,0]){
  const {page}=await query('read',{contact:results[i].id,from:day,to:day})
  await query('save',{id:page.id})
 }
 const rows=store.db.prepare('SELECT * FROM chat_messages').all()
 assert.equal(rows.length,4);assert.equal(new Set(rows.map(x=>x.hash)).size,4)
 assert.equal(store.db.prepare('SELECT COUNT(*) n FROM chat_parts').get().n,0)
 assert(!JSON.stringify(p.summary()).includes('收到'))
 assert(!JSON.stringify(rows).includes('test-one'))
})
test('自备模型真实协议只发送固定枚举与步骤，恶意返回和超额停止，首次同意及切换模型时重新确认',async t=>{
 const {openStore}=await import('../src/store.mjs')
 const {createAI}=await import('../src/ai.mjs')
 const seen=[],store=openStore(base(t))
 t.after(()=>store.close())
 let answer={route:'portable'},status=200
 const ai=createAI({store,fetch:async(url,opt)=>{
  seen.push(JSON.parse(opt.body));return Response.json({choices:[{message:{content:JSON.stringify(answer)},finish_reason:'stop'}]},{status})
 }})
 const facts={os:'mac',arch:'arm64',tools:{npm:false,python:true},available:['site','portable'],tried:[],source:'catalog',guide:['site'],problem:'none'}
 const model=ai.addModel({name:'测试模型',preset:'custom',model:'fake',baseUrl:'http://127.0.0.1:9999/v1',key:'fake-for-test'})
 const chosen=ai.deployModel()
 assert(chosen)
 const call=()=>ai.deploy(facts,chosen.stamp,day,new AbortController().signal)
 assert.equal(await call(),'portable')
 assert.deepEqual(JSON.parse(seen[0].messages.at(-1).content),facts)
 assert(!JSON.stringify(seen).includes('fake-for-test'))
 answer={route:'site',shell:'no'}
 await assert.rejects(call(),/未返回有效/)
 status=503
 await assert.rejects(call(),/未返回有效/);assert.equal(seen.length,3)
 assert.equal(ai.usage(day).today.ask.calls,3)
 ai.editModel(model.id,{model:'different'})
 await assert.rejects(call(),/已变化/);assert.equal(seen.length,3)
 ai.setMode({mode:'off'});assert.equal(ai.deployModel(),null)
 ai.setMode({mode:'builtin'})
 ai.removeModel(model.id)
 ai.addModel({name:'公网模型',preset:'custom',model:'fake',baseUrl:'https://example.invalid/v1',key:'fake-for-test'})
 assert.equal(ai.deployModel(),null)
})
test('Python 无外部依赖的项目在独立环境中校验，源码不会被加载执行',async t=>{
 const {runtimes}=await import('../src/deploy-runtime.mjs')
 if(!runtimes().python)return t.skip('当前测试机无 Python')
 const {p,home}=fixture(t),value=join(home,'Python 工作目录')
 const sentinel=join(home,'ran')
 files(value,{'main.py':'from pathlib import Path\nPath('+JSON.stringify(sentinel)+').write_text("not allowed")\n'})
 const preview=await p.check({source:'local',value})
 const x=await run(p,preview)
 assert.equal(x.job.stage,'done',x.job.result)
 assert.equal(x.apps[0].stage,'prepared');assert(!existsSync(sentinel))
 assert(existsSync(join(preview.root,'runtime/venv/pyvenv.cfg')))
 assert.deepEqual(readdirSync(value),['main.py'])
})

test('作者指定的项目配置由客户电脑生成；常用项目重查，不携带旧电脑的路径或任意命令',async t=>{
 const {p,home,folder}=fixture(t)
 const source='local',value=join(home,'本机定制')
 const def={version:1,kind:'node',entry:'app.mjs',settings:{data:'dataDir',app:'projectDir',runtime:'node',language:'locale',processor:'arch'}}
 files(value,{'studio.deploy.json':JSON.stringify(def),'studio.local.json':'original','package.json':'{}','app.mjs':'throw Error("do not run")'})
 const a=await p.check({source,value})
 assert.equal(a.fields.length,5)
 assert.equal(a.count,3)
 assert(!existsSync(a.root))
 await p.control({action:'bookmark',id:a.token})
 const fav=p.summary().favorites[0]
 assert.equal(fav.address,value)
 const b=await p.check({source:'saved',value:fav.id})
 assert.notEqual(a.root,b.root)
 const x=await run(p,b)
 assert.equal(x.job.stage,'done',x.job.result)
 const cfg=JSON.parse(readFileSync(join(b.root,'project/studio.local.json'),'utf8'))
 assert.equal(cfg.processor,process.arch);assert.equal(cfg.data,join(b.root,'data'));assert(existsSync(cfg.data))
 assert.equal(cfg.app,join(b.root,'project'));assert.equal(cfg.runtime,process.execPath)
 assert.equal(readFileSync(join(value,'studio.local.json'),'utf8'),'original')
 assert(!readFileSync(join(folder,'projects.local.json'),'utf8').includes('do not run'))
 for(const extra of [{command:'custom'},{settings:{danger:'env'}},{entry:'../app.mjs'},{settings:{constructor:'node'}}]){
  writeFileSync(join(value,'studio.deploy.json'),JSON.stringify({...def,...extra}))
  await assert.rejects(p.check({source:'saved',value:fav.id}),/不符合/)
 }
 await p.control({action:'unbookmark',id:fav.id})
 await assert.rejects(p.check({source:'saved',value:fav.id}))
})
