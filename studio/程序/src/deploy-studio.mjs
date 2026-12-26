// The local Studio launcher runs as a separate app. The entry and entire runtime
// must match a reviewed distribution, irrespective of its repo name or commit.
import {spawn} from 'node:child_process'
import {existsSync,lstatSync,mkdirSync,readdirSync,realpathSync,statSync,openSync,closeSync} from 'node:fs'
import {createServer} from 'node:net'
import {join,dirname,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {readInside} from './watch.mjs'
import {digest} from './deploy-source.mjs'
import {fail} from './http.mjs'

// Fingerprint: sorted [relative path, SHA256(file)] pairs for index.html + all src/.
// Public Studio 1.4, initially reviewed at b0ff3b2f. Documentation can change independently.
const releases=new Map([['a4d87a4433155f412fd534827098da3bf31c7f4bf3dadb74615039bac05e5092','1.4']])
const changed=()=>fail(409,'应用程序文件已变化。已保留原目录和数据，请重新检查该版本')
export function studioPlan(files){
 for(const entry of files.keys()){
  if(!/(?:^|\/)src\/local\.mjs$/.test(entry))continue
  const prefix=entry.slice(0,-'src/local.mjs'.length)
  if(!files.has(prefix+'index.html')||!files.has(prefix+'src/server.mjs')||!files.has(prefix+'src/access.mjs'))continue
  const paths=[...files.keys()].filter(p=>p===prefix+'index.html'||p.startsWith(prefix+'src/')).sort()
  const version=releases.get(digest(JSON.stringify(paths.map(p=>[p.slice(prefix.length),digest(files.get(p))]))))
  if(version)return {entry,prefix,version}
 }
 return null
}
function checked(src){
 const plan=studioPlan(src.files)
 if(!plan||src.x.entry&&plan.entry!==src.x.entry)throw changed()
 const project=join(src.root,'project'),dir=resolve(project,plan.prefix),path=join(project,plan.entry)
 const data=join(src.root,'data'),home=join(src.root,'home')
 // A copied tree cannot add an extra module, configuration or redirect data via links.
 for(const p of [dir,dirname(path)])if(realpathSync.native(p)!==p)throw changed()
 for(const name of readdirSync(dirname(path)))if(!src.files.has(plan.prefix+'src/'+name))throw changed()
 if(existsSync(join(dir,'managed-service.json')))throw changed()
 for(const p of [data,home]){
  if(!existsSync(p))mkdirSync(p,{mode:0o700})
  if(!lstatSync(p).isDirectory()||realpathSync.native(p)!==p)throw changed()
 }
 const m=f=>statSync(join(dir,f)).mtimeMs
 const build=digest([dir,plan.version,m('src/server.mjs'),m('src/managed.mjs'),0,m('index.html')].join('\n')).slice(0,16)
 return {plan,dir,data,home,path,build}
}
export function freePort(){
 const probe=createServer()
 return new Promise((resolve,reject)=>{
  probe.once('error',()=>reject(fail(409,'未找到空闲的本机端口')))
  probe.listen(0,'127.0.0.1',()=>{
   const port=probe.address().port
   probe.close(()=>resolve(port))
  })
 })
}
export async function localStudio(src,{signal,stop=false,openOwner}={}){
 const {plan,dir,data,home,path,build}=checked(src)
 const {port:previous}=src.x
 if(previous!=null&&(!Number.isInteger(previous)||previous<1024||previous>65535))throw changed()
 let port=previous||await freePort(),child,spawnError
 const base=()=>'http://127.0.0.1:'+port
 const get=(suffix,opts={})=>fetch(base()+suffix,{...opts,headers:{...opts.headers,Connection:'close'},redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(5000),...(signal?[signal]:[])])})
 async function state(){
  try{
   const body=await (await get('/__studio')).json()
   const tag=digest([data,String(port)].join('\n')).slice(0,16)
   return body.app==='studio-owner'&&body.mode==='loopback'&&body.instance===tag&&body.build===build&&body.version===plan.version?'own':'busy'
  }catch(e){
   signal?.throwIfAborted()
   if(e.cause?.code==='ECONNREFUSED')return 'empty'
   throw fail(409,'本机应用的状态接口暂时没有响应，原进程没有改动')
  }
 }
 const auth=()=>{
  const file=readInside(data,'install.key',128),key=file.bytes.toString().trim()
  if(file.links!==1||!/^[a-f0-9]{64}$/.test(key))throw changed()
  return {Authorization:'Bearer '+key,'X-Studio-Space':'private'}
 }
 async function close(){
  if(await state()!=='own')return
  const end=await get('/__close',{method:'POST',headers:auth()})
  if(!end.ok)throw fail(409,'应用尚未正常退出，文件保留在原位置')
  await end.body.cancel()
  for(let i=0;i<50;i++){await wait(100);if(await state()==='empty')return}
  throw fail(409,'应用仍在退出中，请稍后再试')
 }
 if(stop){if(previous)await close();return {}}
 let status=await state()
 if(status==='busy'){
  if(previous)throw fail(409,'原应用端口正在被其他程序使用，未关闭其他进程。请释放端口后重新打开')
  port=await freePort();status=await state()
 }
 if(status==='busy')throw fail(409,'本机端口不可用，请重试')
 try{
  signal?.throwIfAborted()
  if(status==='empty'){
   const log=join(src.root,'launch.log')
   if(existsSync(log)&&(!lstatSync(log).isFile()||lstatSync(log).nlink!==1))throw changed()
   const out=openSync(log,'a',0o600)
   try{
    child=spawn(process.execPath,[path,'run',data,String(port)],{cwd:dir,detached:true,windowsHide:true,
     env:{PATH:'/usr/bin:/bin:/usr/sbin:/sbin',HOME:home,LANG:'zh_CN.UTF-8'},stdio:['ignore',out,out]})
    child.once('error',()=>{spawnError=true});child.unref()
   }finally{closeSync(out)}
   for(let i=0;i<150&&status==='empty';i++){
    await wait(200,undefined,{signal})
    if(spawnError||child.exitCode!==null)break
    status=await state()
   }
   if(status!=='own')throw fail(409,'应用启动未通过检查，详情见该应用目录下的 launch.log')
  }
  const headers=auth()
  const response=await get('/',{headers}),page=await response.text()
  if(!response.ok||!page.includes('name="studio-seat"')||!page.includes('</html>'))throw fail(409,'已启动，但应用主页没有通过回读')
  const ops=await (await get('/api/v1/ops/status',{headers})).json()
  const live=await (await get('/api/v1/revision',{headers})).json()
  if(ops.dataDir!==data||ops.mode!=='local'||ops.version!==plan.version||!Number.isInteger(live.rev))throw fail(409,'未核实应用数据目录或业务接口，未标记为部署完成')
  if(openOwner){
   const entry=await (await get('/__enter-code',{method:'POST',headers})).json()
   if(typeof entry.url!=='string'||!entry.url.startsWith(base()+'/__enter?code=')||!/^[\w-]{32}$/.test(entry.url.slice((base()+'/__enter?code=').length)))throw changed()
   await openOwner(entry.url)
  }
  return {url:base()+'/',port,version:plan.version,fresh:!!child,close}
 }catch(e){
  if(child&&child.exitCode===null&&!spawnError)child.kill('SIGTERM')
  if(e.status)throw e
  signal?.throwIfAborted()
  throw fail(409,'应用已启动检查，但未能核实本机入口和数据库，请重新打开')
 }
}
