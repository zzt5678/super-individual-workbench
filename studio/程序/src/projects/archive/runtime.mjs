import {fileURLToPath} from 'node:url'
import {createHash,randomBytes} from 'node:crypto'
import {existsSync,lstatSync,realpathSync,readFileSync,writeFileSync,readdirSync,readlinkSync,renameSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {execFile} from 'node:child_process'
import {directory} from '../../agent/kernel.mjs'
import {rootURL,project} from './recipe.mjs'

const bridge=fileURLToPath(new URL('./bridge.py',import.meta.url))
const archive=fileURLToPath(new URL('../../../python-arm64.tar.gz',import.meta.url))
const host=fileURLToPath(new URL('../../../../../../MacOS/StudioHost',import.meta.url))
const digest=b=>createHash('sha256').update(b).digest('hex')
const abort=()=>{throw Error('cancelled')}
const invalid=()=>{throw Error('integrity')}
const env={PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'}
export function invoke(bin,args,{cwd,body,signal,timeout=20000,problem='runtime'}={}){
 if(signal?.aborted)abort()
 return new Promise((resolve,reject)=>{
  const child=execFile(bin,args,{cwd,env:{...env,HOME:cwd,TMPDIR:cwd},timeout,signal,encoding:'utf8',maxBuffer:1024*1024,killSignal:'SIGKILL'},
   (error,value)=>error?reject(Error(signal?.aborted?'cancelled':problem)):resolve(value))
  child.stdin?.on('error',()=>{})
  child.stdin?.end(body||'')
 })
}
function trustedFile(path,expected){
 const st=lstatSync(path)
 if(!st.isFile()||st.nlink!==1||realpathSync.native(path)!==path||digest(readFileSync(path))!==expected)invalid()
}
const runtimeDigest='40b03287d97a4b4d01f9ea97bb0030edd6b077f86896014cede93ddf20a88bb4'
const getPython=dir=>join(dir,'python/bin/python3.14')
const pythonTest='import sys, sqlite3, json; print("full" if sys.version_info>=(3,14) and __import__("compression.zstd") else "text")'
export async function inspect(root,signal){
 let runtime='absent',native=''
 if(process.platform!=='darwin'||process.arch!=='arm64')throw Error('platform')
 const paths=['/opt/homebrew/bin/python3','/Library/Frameworks/Python.framework/Versions/Current/bin/python3']
 // Never trigger the Apple developer tools installer just to probe for Python.
 try{const dev=(await invoke('/usr/bin/xcode-select',['-p'],{cwd:root,signal,timeout:2500})).trim()
  if(dev.startsWith('/')&&existsSync(join(dev,'usr/bin/python3')))paths.push(join(dev,'usr/bin/python3'))
 }catch{}
 for(const candidate of paths){
  if(signal.aborted)abort()
  try{
   if(!existsSync(candidate))continue
   const py=realpathSync.native(candidate),st=lstatSync(py)
   if(!st.isFile()||st.mode&0o022||![0,process.getuid()].includes(st.uid)||!/^\/(?:Applications\/Xcode[^/]*\.app\/Contents\/|Library\/(?:Developer|Frameworks)\/|opt\/homebrew\/)/.test(py))continue
   const tier=(await invoke(py,['-ISB','-c',pythonTest],{cwd:root,timeout:4500,signal})).trim()
   if(tier==='full'){native=py;runtime=tier;break}
   if(tier==='text')runtime=tier
  }catch{}
 }
 return {runtime,native}
}
export async function download(name,signal){
 if(!Object.hasOwn(project.files,name))invalid()
 const r=await fetch(rootURL+name,{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),redirect:'error',headers:{Accept:'text/plain'}})
 if(!r.ok){await r.body?.cancel();throw Error('source')}
 const parts=[];let size=0
 for await(const chunk of r.body){size+=chunk.length;if(size>65536)invalid();parts.push(chunk)}
 return Buffer.concat(parts)
}
export async function stage(files,dir,signal){
 if(!project.configured)invalid()
 const mods=directory(dir,'modules')
 for(const [name,expected] of Object.entries(project.files)){
  if(signal.aborted)abort()
  let buf
  try{buf=await files(name,signal)}catch(e){
   if(e.message==='integrity')invalid()
   throw Error(signal.aborted?'cancelled':'source')
  }
  if(!Buffer.isBuffer(buf)||digest(buf)!==expected)invalid()
  writeFileSync(join(mods,name),buf,{flag:'wx',mode:0o600})
 }
}
// The archive is immutable application data. Extract only the standard runtime, never run pip or a setup script.
export async function prepare(dir,route,native,signal,tar=archive){
 if(route==='local'&&!native)throw Error('runtime')
 if(route==='portable'){
  trustedFile(tar,project.pythonSHA)
  await invoke('/usr/bin/tar',['-xzf',tar,'-C',dir,'python/bin/python3.14','python/lib'],{cwd:dir,signal,timeout:45000})
  trustedFile(getPython(dir),runtimeDigest)
 }
 const python=route==='portable'?getPython(dir):native
 if((await invoke(python,['-ISB','-c',pythonTest],{cwd:dir,signal})).trim()!=='full')throw Error('runtime')
 return python
}
function checkModules(dir){
 if(!project.configured)invalid()
 const base=join(dir,'modules')
 const found=readdirSync(base)
 if(found.length!==Object.keys(project.files).length||found.some(n=>!Object.hasOwn(project.files,n)))invalid()
 for(const [name,hash] of Object.entries(project.files))trustedFile(join(base,name),hash)
}
export function fingerprint(bin,dir){
 if(bin!==getPython(dir))return digest(readFileSync(bin))
 const py=join(dir,'python')
 trustedFile(bin,runtimeDigest)
 const sha=createHash('sha256')
 const walk=(base,part='')=>{
  for(const name of readdirSync(base).sort()){
   const next=part+'/'+name,f=join(base,name),s=lstatSync(f)
   sha.update(next).update('\0')
   if(s.isDirectory())walk(f,next)
   else if(s.isFile())sha.update(digest(readFileSync(f)))
   else if(s.isSymbolicLink())sha.update('symlink:'+readlinkSync(f))
   else invalid()
  }
 }
 walk(py)
 return sha.digest('hex')
}
export async function runReader(active,input,signal){
 const {dir,python}=active
 checkModules(dir)
 if(active.runtimeDigest!==fingerprint(python,dir))invalid()
 const raw=await invoke(python,['-ISB',bridge],{cwd:dir,body:JSON.stringify(input),signal,timeout:input.op==='select'?90000:50000,problem:input.root?'snapshot':'test'})
 const r=JSON.parse(raw)
 if(!r||r.failed)throw Error(input.root?'snapshot':'test')
 return r
}
export async function verify(active,suite,signal){
 const r=await runReader(active,{op:suite},signal)
 if(r.ok!==true||r.suite!==suite||r.contacts!==1||r.history!==2||r.cross!==0||r.keyword!==1)throw Error('test')
 return r
}
export function save(folder,name,data){
 const pending=join(folder,'.new-'+randomBytes(10).toString('hex'))
 writeFileSync(pending,JSON.stringify(data)+'\n',{mode:0o600,flag:'wx'})
 renameSync(pending,join(folder,name))
}
export function workspace(folder){
 const root=directory(directory(realpathSync.native(folder),'agent-state'),'archive')
 const runDir=id=>join(root,id)
 const fresh=()=>{
  const id=randomBytes(12).toString('hex')
  mkdirSync(runDir(id),{mode:0o700})
  return {id,dir:runDir(id)}
 }
 function reload(){
  if(!existsSync(join(root,'current.json')))return null
  const saved=JSON.parse(readFileSync(join(root,'current.json'),'utf8'))
  if(saved.revision!==project.revision||!/^[a-f0-9]{24}$/.test(saved.id))invalid()
  const dir=runDir(saved.id)
  if(!lstatSync(dir).isDirectory()||realpathSync.native(dir)!==dir)invalid()
  if(saved.python!==getPython(dir)&&!/^\/(?:Applications\/Xcode[^/]*\.app\/Contents\/|Library\/(?:Developer|Frameworks)\/|opt\/homebrew\/)/.test(saved.python))invalid()
  checkModules(dir)
  if(realpathSync.native(saved.python)!==saved.python||fingerprint(saved.python,dir)!==saved.runtimeDigest)invalid()
  return {...saved,dir}
 }
 function commit(v){
  save(root,'current.json',{id:v.id,python:v.python,runtimeDigest:v.runtimeDigest,revision:project.revision})
 }
 return {root,fresh,reload,commit}
}
export function pickFolder(signal){
 return new Promise((ok,bad)=>{
  execFile(host,['--select-snapshot'],{timeout:180000,signal,maxBuffer:16384},(err,result)=>{
   if(err)return bad(Error('picker'))
   const raw=result.replace(/\n$/,'')
   if(!raw)return ok('')
   if(!raw.startsWith('/')||raw==='/'||/[\p{Cc}]/u.test(raw)||resolve(raw)!==raw||/\/Library\/(?:Containers|Group Containers)\//.test(raw))return bad(Error('snapshot'))
   ok(raw)
  })
 })
}
