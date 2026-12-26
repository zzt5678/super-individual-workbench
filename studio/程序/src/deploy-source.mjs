// Resolve once, review the concrete revision, then install exactly those bytes. Never execute a README.
import {getHeapStatistics} from 'node:v8'
import {totalmem} from 'node:os'
import {statfsSync} from 'node:fs'
import {archiveBlobs} from './deploy-archive.mjs'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,lstatSync,realpathSync} from 'node:fs'
import {join,relative,isAbsolute,sep} from 'node:path'
import {watchPathProblem,readInside,cleanWatchPath} from './watch.mjs'
import {fail} from './http.mjs'
export const digest=b=>createHash('sha256').update(b).digest('hex')
export const catalog=JSON.parse(readFileSync(new URL('./catalog/projects.json',import.meta.url),'utf8'))
const mib=n=>(n/1048576).toFixed(1)
// Reserve memory for the running workbench and simultaneous decoded HTML,
// response and verification buffers. No fixed file-count or per-blob cutoff.
export function projectBudget(home){
 const heap=getHeapStatistics(),available=process.availableMemory?.()||totalmem()
 let disk=Infinity
 if(home)try{const f=statfsSync(home);disk=f.bavail*f.bsize}catch{}
 return Math.max(0,Math.floor(Math.min((heap.heap_size_limit-heap.used_heap_size)/5,available/5,disk/2)))
}
const sizeError=(need,budget)=>fail(413,'项目预计需要 '+mib(need)+' MiB，当前部署可用 '+mib(budget)+' MiB。可以释放空间或选择构建目录')
function assess(bytes,count,budget){
 const cost=bytes+count*1024
 if(!Number.isSafeInteger(cost)||cost>budget)throw sizeError(cost,budget)
}
const revision=/^[a-f0-9]{40}$/
const repo=/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/
const skip=/^(?:node_modules|__pycache__|venv|env|coverage|vendor|secrets?|credentials?|private|keys?|backups?|本机数据|备份.*)$/i
const allowed=/^(?:LICEN[CS]E(?:[-.][\w.-]+)?|[\w\p{L}\p{M}\p{N} ()@,+=~-][\w\p{L}\p{M}\p{N} ()@,.+=~-]*\.(?:html?|css|js|mjs|cjs|jsx|ts|tsx|vue|svelte|py|json|png|avif|webp|gif|jpg|jpeg|ico|svg|woff2?|ttf|wasm|webmanifest|txt|md|toml|yml|yaml))$/iu
const excluded=/(?:^|[._-])(?:secrets?|credentials?|passwords?|tokens?|apikeys?|api[-_]keys?|private|cookies?|id_rsa|id_ed25519|auth|backup|settings\.local|local|keystore|credentials?|npmrc|env)(?:[._-]|$)/i
const safePart=s=>s&&s.length<=120&&!s.startsWith('.')&&!/[. ]$/.test(s)&&!skip.test(s)&&!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)&&!/[\p{Cc}\p{Cf}\\:?"*<>|%]/u.test(s)
export function includePath(path){
 if(typeof path!=='string'||path.length>420)return false
 const parts=path.split('/')
 return parts.length<=12&&parts.every(safePart)&&allowed.test(parts.at(-1))&&!excluded.test(parts.at(-1))
}
// Public source modules (auth.js, tokens.mjs, local.mjs, etc.) are often required
// by the server. Local projects retain their separate private-file exclusions.
export const publicPath=name=>includePath(name)||typeof name==='string'&&/\.(?:[cm]?jsx?|tsx?|py)$/i.test(name)&&
 /(?:^|[._-])(?:auth|backup|tokens?|local)(?:[._-]|$)/i.test(name.split('/').at(-1))&&
 includePath(name.replace(/[^/]+$/,s=>s.replace(/(^|[._-])(?:auth|backup|tokens?|local)(?=[._-]|$)/ig,'$1module')))
function collector(valid=includePath,budget=projectBudget()){
 const names=new Set(),files=new Map()
 let total=0
 function add(name,bytes){
  const key=name.normalize('NFC').toLowerCase()
  if(!valid(name)||names.has(key))throw fail(400,'文件名不安全或存在大小写冲突，未部署')
  total+=bytes.length
  assess(total,names.size+1,budget)
  names.add(key)
  files.set(name,bytes)
 }
 function finish(){
  const fingerprint=digest(JSON.stringify([...files.keys()].sort().map(p=>[p,digest(files.get(p))])))
  return {files,fingerprint,total}
 }
 return {add,finish}
}
export function localProject(raw,{home,dataDir}){
 const input=cleanWatchPath(raw,home)
 if(!input||!isAbsolute(input)||/^[/\\]{2}/.test(input))throw fail(400,'请选择这台电脑上一个项目的完整目录')
 const {real,why}=watchPathProblem(input,{home,dataDir})
 if(why||lstatSync(input).isSymbolicLink())throw fail(400,'请选择单独的项目目录，不能选择用户目录、微信数据、工作台数据或快捷方式')
 const path=relative(realpathSync.native(home),real).split(sep)
 if(path.some(p=>p.startsWith('.')&&p!=='..')||path.length===1&&/^(?:desktop|downloads|documents|library|appdata|pictures|桌面|文档|下载)$/i.test(path[0]))throw fail(400,'请选择具体项目子目录')
 if(!['studio.deploy.json','package.json','index.html','requirements.txt','pyproject.toml','main.py','app.py','docs/index.html','dist/index.html','public/index.html','build/index.html','out/index.html'].some(name=>{
  try{const p=join(real,name);return lstatSync(p).isFile()&&realpathSync.native(p)===p}catch{return false}
 }))throw fail(400,'没有发现项目入口。请选含 index.html、package.json 或 Python 项目文件的目录')
 const budget=projectBudget(home),bin=collector(includePath,budget)
 let entries=0,skipped=0,bytes=0
 function walk(prefix){
  const dir=join(real,prefix.slice(0,-1))
  if(realpathSync.native(dir)!==dir||!lstatSync(dir).isDirectory())throw fail(409,'项目目录已变化，请重新检查')
  for(const name of readdirSync(dir).sort()){
   assess(bytes,++entries,budget)
   if(!safePart(name)){skipped++;continue}
   const rel=prefix+name,p=join(real,rel),st=lstatSync(p)
   if(st.isDirectory()&&rel.split('/').length<12){walk(rel+'/');continue}
   if(!st.isFile()||st.nlink!==1||!includePath(rel)){skipped++;continue}
   bytes+=st.size
   assess(bytes,entries,budget)
   const got=readInside(real,rel,st.size)
   if(got.links!==1||st.ino!==got.ino||st.size!==got.size)throw fail(409,'项目文件已变化，请重新检查')
   bin.add(rel,got.bytes)
  }
 }
 walk('')
 return {name:real.split(sep).at(-1),source:'local',location:real,skipped,...bin.finish()}
}
const malformed=()=>fail(400,'请使用 GitHub 仓库、分支、提交或项目子目录的完整 HTTPS 链接')
export function parseGitHub(raw){
 if(typeof raw!=='string'||raw.length>1000)throw malformed()
 // Parse the raw path before URL normalization: never turn traversal into a different target.
 const match=/^https:\/\/github\.com\/([^/?#]+\/[^/?#]+?)(?:\.git)?(?:\/(tree|commit)\/([^/?#]+)(?:\/([^?#]+?))?)?\/?$/i.exec(raw.trim())
 if(!match||!repo.test(match[1])||match[1].includes('..'))throw malformed()
 const [,name,kind,rawRef,scope]=match
 if(!rawRef)return {name,ref:'HEAD'}
 let ref,parts
 try{
  ref=decodeURIComponent(rawRef)
  parts=scope?scope.split('/').map(decodeURIComponent):[]
 }catch{throw malformed()}
 if(!/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.-]*$/u.test(ref)||ref.includes('..')||ref.endsWith('.')||
    kind==='commit'&&scope||!parts.every(s=>safePart(s)&&!s.includes('/')))throw malformed()
 return {name,ref,...(scope?{subdir:parts.join('/')}:{})}
}
export const pinnedAddress=src=>src.location+'/tree/'+src.commit+(src.subdir?'/'+src.subdir.split('/').map(encodeURIComponent).join('/'):'')
const remoteError=(message,retry=false)=>Object.assign(fail(400,message),{retry})
async function download(url,options,consume,json=false){
 const {fetcher=fetch,signal}=options
 const cancel=new AbortController(),combined=signal?AbortSignal.any([signal,cancel.signal]):cancel.signal
 let timer,response
 const reset=()=>{clearTimeout(timer);timer=setTimeout(()=>cancel.abort(),45000);timer.unref?.()}
 try{
  reset()
  response=await fetcher(url,{method:'GET',headers:{Accept:json?'application/vnd.github+json':'application/octet-stream','User-Agent':'StudioWorkbench/1.8'},redirect:'error',credentials:'omit',signal:combined})
  if(!response.ok){
   const status=response.status
   throw remoteError(status===404?'找不到公开项目或版本，请核对链接':status===403||status===429?'GitHub 正在限制请求，稍后可以重试或改用本机目录':'GitHub 下载未完成（HTTP '+status+'）',status>=500||status===408)
  }
  async function *chunks(){for await(const part of response.body){reset();yield part}}
  return await consume(chunks(),combined)
 }catch(e){
  signal?.throwIfAborted()
  if(e.status)throw e
  throw remoteError(cancel.signal.aborted?'GitHub 连接长时间没有传回数据，可以重试':'连接 GitHub 时中断，请重试或改选本机目录',true)
 }finally{clearTimeout(timer);cancel.abort();await response?.body?.cancel().catch(()=>{})}
}
async function grab(url,options,limit,json=false){
 return download(url,options,async body=>{
  let n=0
  const chunks=[]
  for await(const b of body){
   n+=b.length
   if(n>limit)throw json?sizeError(n,limit):fail(409,'文件长度与 GitHub 项目清单不一致，未写入')
   chunks.push(b)
  }
  const raw=Buffer.concat(chunks,n)
  if(!json)return raw
  try{return JSON.parse(raw.toString('utf8'))}catch{throw fail(409,'GitHub 返回的版本信息不完整，请重试')}
 },json)
}
async function metadata(url,opts,limit){
 try{return await grab(url,opts,limit,true)}catch(e){
  opts.signal?.throwIfAborted()
  if(!e.retry)throw e
  opts.step?.('GitHub 连接中断，重取本次版本信息')
  return grab(url,opts,limit,true)
 }
}
function checkGitBlob(f,data){
 if(!Buffer.isBuffer(data)||data.length!==f.size)return false
 return createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')===f.sha
}
export async function resolveGitHub(url,opts={}){
 const target=parseGitHub(url),{name,ref}=target
 const api='https://api.github.com/repos/'+name
 const meta=await metadata(api+'/commits/'+encodeURIComponent(ref),opts,opts.budget??projectBudget(opts.home))
 const commit=meta?.sha,tree=meta?.commit?.tree?.sha
 if(!revision.test(commit)||!revision.test(tree)||revision.test(ref)&&commit!==ref)throw fail(400,'项目版本无法确认，已停止')
 return {...target,api,commit,tree}
}
export async function githubProject(url,options={}){
 const controller=new AbortController(),step=options.step||(()=>{})
 const signal=options.signal?AbortSignal.any([options.signal,controller.signal]):controller.signal
 const opts={...options,signal}
 const budget=options.budget??projectBudget(options.home)
 step('解析 GitHub 版本')
 const {name:ownerRepo,subdir,api,commit,tree}=await resolveGitHub(url,{...opts,budget})
 const name=ownerRepo+(subdir?'/'+subdir:'')
 let root=tree
 if(subdir)step('定位子项目 '+subdir)
 for(const part of subdir?.split('/')||[]){
  const branch=await metadata(api+'/git/trees/'+root,opts,budget)
  if(branch?.truncated!==false||branch.sha!==root||!Array.isArray(branch.tree))throw fail(409,'GitHub 子目录清单不完整，未改为部署整个仓库')
  const child=branch.tree.find(x=>x.path===part&&x.type==='tree'&&x.mode==='040000')
  if(!child||!revision.test(child.sha))throw fail(404,'该版本没有指定的项目目录，请核对子目录和分支')
  root=child.sha
 }
 const listing=await metadata(api+'/git/trees/'+root+'?recursive=1',opts,budget)
 if(listing?.truncated!==false||listing.sha!==root||!Array.isArray(listing.tree))throw fail(400,'GitHub 返回的项目清单不完整，请改用该版本的本机目录')
 const all=listing.tree.filter(f=>f.type!=='tree')
 const selected=all.filter(f=>f.type==='blob'&&['100644','100755'].includes(f.mode)&&publicPath(f.path))
 const names=new Set()
 let size=0
 for(const f of selected){
  if(!Number.isSafeInteger(f.size)||f.size<0||!revision.test(f.sha))throw fail(409,'GitHub 文件大小或版本无效，未写入')
  const key=f.path.normalize('NFC').toLowerCase()
  if(names.has(key))throw fail(409,'项目内存在重名或大小写冲突的文件，请检查仓库')
  names.add(key)
  size+=f.size
 }
 assess(size,selected.length,budget)
 step(commit.slice(0,8)+' · 核对 '+selected.length+' 个文件，共 '+mib(size)+' MiB')
 const bin=collector(publicPath,budget)
 const summary={name,source:'github',location:'https://github.com/'+ownerRepo,subdir,commit,skipped:all.length-selected.length}
 const previous=options.reuse?.(name,commit)
 if(previous&&previous.files.size===selected.length&&selected.every(f=>checkGitBlob(f,previous.files.get(f.path)))){
  for(const f of selected)bin.add(f.path,previous.files.get(f.path))
  step('已安装同一版本，文件与 GitHub 清单一致，复用原数据目录')
  return {...summary,...bin.finish(),reuse:previous.x.id}
 }
 const received=new Set()
 const accept=(f,data)=>{
  if(!checkGitBlob(f,data))throw fail(409,'下载的项目与选定版本不一致，未写入')
  bin.add(f.path,data);received.add(f.path)
 }
 let queue=selected,index=0
 async function worker(){
  while(index<queue.length){
   signal.throwIfAborted()
   const f=queue[index++],path=((subdir?subdir+'/':'')+f.path).split('/').map(encodeURIComponent).join('/')
   const where='https://raw.githubusercontent.com/'+ownerRepo+'/'+commit+'/'+path
   let data
   try{data=await grab(where,opts,f.size)}catch(e){
    if(!e.retry)throw e
    data=await grab(where,opts,f.size)
   }
   accept(f,data)
  }
 }
 try{
  // A single archive typically replaces hundreds of round trips. When an
  // export omits individual blobs, fetch those against the same commit.
  const unpacked=all.reduce((s,f)=>s+(Number.isSafeInteger(f.size)&&f.size>0?f.size:0),0)
  if(!subdir&&selected.length>6&&unpacked<=budget){
   step('下载固定版本的压缩包，逐个校验源码')
   try{
    let last=Date.now()
    const onBlob=(f,data)=>{
     accept(f,data)
     if(Date.now()-last>=6000){last=Date.now();step('下载并校验中 · '+received.size+' / '+selected.length+' 个文件')}
    }
    queue=await download('https://codeload.github.com/'+name+'/tar.gz/'+commit,opts,
     (body,sig)=>archiveBlobs(body,{signal:sig,commit,selected,accept:onBlob,maxOutput:unpacked+8192*listing.tree.length+65536}))
   }catch(e){
    signal.throwIfAborted()
    if(e.status===409)throw e
    queue=selected.filter(f=>!received.has(f.path))
    step('压缩包未下完，按版本补取未收到的文件')
   }
  }
  if(queue.length)await Promise.all(Array.from({length:Math.min(6,queue.length)},worker))
  signal.throwIfAborted()
  if(received.size!==selected.length)throw fail(409,'项目未下载完整，未写入')
  step('源码版本与文件内容核验通过')
  return {...summary,...bin.finish()}
 }finally{controller.abort()}
}
export async function fromCatalog(id,opts){
 const entry=catalog.find(x=>x.id===id)
 if(!entry||!repo.test(entry.repo)||!revision.test(entry.commit))throw fail(400,'未找到内置项目')
 if(id!=='voice'){
  const src=await githubProject('https://github.com/'+entry.repo+'/tree/'+entry.commit,opts)
  return {...src,source:'catalog',name:entry.name}
 }
 const bin=collector()
 for(const [file,hash] of Object.entries(entry.files)){
  if(!includePath(file)||file.includes('/'))throw fail(400,'无法校验内置清单')
  const data=readFileSync(new URL('./catalog/voice/'+file,import.meta.url))
  if(digest(data)!==hash)throw fail(409,'内置项目的文件发生了变化，请使用完整安装包')
  bin.add(file,data)
 }
 const src=bin.finish()
 let html=src.files.get('index.html').toString().trimEnd()
 html=html.replace('<link rel="stylesheet" href="style.css">','<style>\n'+src.files.get('style.css').toString().trimEnd()+'\n</style>')
 html=html.replace(/<script src="([\w-]+\.js)"><\/script>/g,(_,name)=>'<script>\n'+src.files.get(name).toString().trimEnd()+'\n</script>')
 const page=Buffer.from(html+'\n')
 if(digest(page)!=='fa2c52fa5016133f164588531a6f9a74036279eb2b97402c8d7e85a8e12166aa')throw fail(409,'离线版校验未通过')
 bin.add('VoiceBridge.html',page)
 return {name:entry.name,source:'catalog',location:'bundled:voice-bridge',commit:entry.commit,voice:true,skipped:0,...bin.finish()}
}
