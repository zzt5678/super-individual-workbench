// Install the exact reviewed artifacts from a local distribution. No online registry or command from model input.
import {fork,spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {basename,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,mkdirSync,realpathSync,lstatSync,chmodSync} from 'node:fs'
import {fault,directory,tag} from './kernel.mjs'

const base=dirname(fileURLToPath(import.meta.url))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const catalog=JSON.parse(readFileSync(join(base,'lock.json'),'utf8'))
const cleanEnv=()=>({LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8',PATH:process.platform==='win32'?join(process.env.SystemRoot||'C:\\Windows','System32'):'/usr/bin:/bin',...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot||'C:\\Windows'}:{})})
function readFile(path,expected){
 let data
 try{
  const s=lstatSync(path)
  if(!s.isFile()||s.nlink!==1||realpathSync.native(path)!==path||s.size>8*1024*1024)throw fault('integrity')
  data=readFileSync(path)
 }catch(e){if(e.agentCode)throw e;throw fault('missing')}
 if(hash(data)!==expected)throw fault('integrity')
 return data
}
const checkedDir=p=>{try{if(!lstatSync(p).isDirectory()||realpathSync.native(p)!==p)throw fault('integrity');return p}catch(e){throw e.agentCode?e:fault('missing')}}
function child(entry,folder,timeout=15000){
 const proc=fork(entry,[],{
  cwd:folder,env:cleanEnv(),serialization:'advanced',windowsHide:true,stdio:['ignore','ignore','ignore','ipc'],
  execArgv:['--permission','--allow-fs-read='+folder,'--max-old-space-size=192','--disable-proto=throw','--disallow-code-generation-from-strings']
 })
 const awaiting=new Map()
 let seq=0,dead=false,finish
 const exited=new Promise(resolve=>{finish=resolve})
 function kill(code){
  if(dead)return
  dead=true
  for(const req of awaiting.values()){clearTimeout(req.timer);req.reject(fault(code))}
  awaiting.clear()
  if(proc.exitCode===null&&!proc.killed)proc.kill('SIGKILL')
 }
 const close=()=>{kill('exited');return exited}
 proc.on('error',()=>{kill('start');finish()})
 proc.on('exit',()=>{kill('exited');finish()})
 proc.on('disconnect',()=>kill('exited'))
 proc.on('message',res=>{
  const task=awaiting.get(res?.id)
  if(!task)return
  awaiting.delete(res.id);clearTimeout(task.timer)
  if(res.failed)task.reject(fault('verify'))
  else task.resolve(res.value)
 })
 const call=(op,v={})=>new Promise((resolve,reject)=>{
  if(dead||!proc.connected)return reject(fault('exited'))
  const id=++seq,timer=setTimeout(()=>kill('timeout'),timeout)
  awaiting.set(id,{resolve,reject,timer})
  try{proc.send({id,op,v},e=>{if(e)kill('start')})}catch{kill('start')}
 })
 return {call,alive:()=>!dead&&proc.connected,close}
}
export function packageSpec(id){
 const release=catalog[id]
 if(!release)throw fault('invalid')
 const paths=Object.entries(release.files)
 if(paths.some(([p,h])=>!/^(?:services|samples|vendor)\/[a-z0-9][a-z0-9.-]+$/.test(p)||!/^[a-f0-9]{64}$/.test(h))||new Set(paths.map(([p])=>basename(p))).size!==paths.length)throw fault('integrity')
 const stamp=hash(JSON.stringify(release))
 const config=()=>Buffer.from(JSON.stringify({id,version:release.version,platform:process.platform,architecture:process.arch,release:stamp,transport:'ipc'}))
 function getDir(root,ref){
  if(!/^[a-f0-9]{24}$/.test(ref))throw fault('invalid')
  return checkedDir(join(checkedDir(join(root,id)),ref))
 }
 const read=(dir,name)=>{
  const item=paths.find(([f])=>basename(f)===name)
  if(!item)throw fault('invalid')
  return readFile(join(dir,name),item[1])
 }
 return {
  id,version:release.version,source:release.upstream,dependency:release.dependency,
  async inspect(){if(Number(process.versions.node.split('.')[0])<24)throw fault('unavailable')},
  async install({root,signal,step}){
   const parent=directory(root,id),ref=tag(),dir=join(parent,ref)
   try{
    mkdirSync(dir,{mode:0o700});checkedDir(dir)
    for(const [src,sha] of paths){
     if(signal.aborted)throw fault('cancelled')
     const content=readFile(join(base,src),sha)
     const target=join(dir,basename(src))
     checkedDir(dir);writeFileSync(target,content,{mode:0o600,flag:'wx'})
     if(src==='vendor/pdf-reader'){readFile(target,sha);chmodSync(target,0o700)}
    }
    step('configure')
    writeFileSync(join(checkedDir(dir),'runtime.json'),config(),{mode:0o600,flag:'wx'})
   }catch(e){throw e.agentCode?e:fault('storage')}
   return ref
  },
  async check(ref,{root}){
   const dir=getDir(root,ref)
   for(const [src] of paths)read(dir,basename(src))
   readFile(join(dir,'runtime.json'),hash(config()))
  },
  async open(ref,{root,signal}){
   const dir=getDir(root,ref),entry=join(dir,id+'.cjs')
   const service=child(entry,dir)
   const cancel=()=>{service.close().catch(()=>{})}
   signal.addEventListener('abort',cancel,{once:true})
   try{
    if((await service.call('ping'))?.service!==id)throw fault('verify')
    return {...service,read:name=>read(dir,name),pdf:async(bytes,action=0)=>{
     checkedDir(dir);read(dir,'pdf-reader')
     return runPdf(join(dir,'pdf-reader'),bytes,action)
    }}
   }catch(e){await service.close();throw e}
   finally{signal.removeEventListener('abort',cancel)}
  }
 }
}
export function runPdf(executable,bytes,page=0){
 if(!Number.isInteger(page)||page<0||page>300)throw fault('invalid')
 if(!Buffer.isBuffer(bytes)||bytes.length>32*1024*1024)throw fault('limits')
 if(bytes.toString('ascii',0,5)!=='%PDF-')throw fault('format')
 return new Promise((resolve,reject)=>{
  const proc=spawn(executable,[page?String(page):'text'],{cwd:dirname(executable),env:cleanEnv(),windowsHide:true,stdio:['pipe','pipe','ignore']})
  const parts=[];let len=0,issue=''
  const end=why=>{issue=why;proc.kill('SIGKILL')}
  const timer=setTimeout(()=>end('timeout'),27000)
  proc.on('error',()=>{clearTimeout(timer);reject(fault('start'))})
  proc.stdout.on('data',b=>{len+=b.length;if(len>12*1024*1024)end('limits');else parts.push(b)})
  proc.stdin.on('error',()=>{})
  proc.once('close',code=>{
   clearTimeout(timer)
   if(issue||code!==0)return reject(fault(issue||({11:'encrypted',13:'limits',14:'input'})[code]||'format'))
   const buf=Buffer.concat(parts)
   if(page)return buf.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?resolve(buf):reject(fault('format'))
   try{
    const pages=JSON.parse(buf.toString())
    if(!Array.isArray(pages)||!pages.length||pages.length>300||pages.some(v=>typeof v!=='string'))throw Error()
    resolve(pages)
   }catch{reject(fault('format'))}
  })
  proc.stdin.end(bytes)
 })
}
