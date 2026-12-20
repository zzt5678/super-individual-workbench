// Standalone loopback edition. No user login item, network tunnel, model, or scheduler.
import {app} from './server.mjs'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
const self=fileURLToPath(import.meta.url)
const root=fileURLToPath(new URL('../',import.meta.url))
const folder=resolve(process.argv[3]||join(root,'../本机数据'))
const port=Number(process.argv[4]||4179)
if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('本机端口不正确')
const addr='http://127.0.0.1:'+port
const mode=process.argv[2]||'start'
const localFile=join(folder,'.stop-'+port)
async function health(){
 try{
  const r=await fetch(addr+'/__studio',{redirect:'error',signal:AbortSignal.timeout(1200)})
  const body=await r.json().catch(()=>({}))
  return body.app==='studio-owner'&&body.mode==='loopback'&&body.instance===tag?'own':'busy'
 }catch(e){return e.cause?.code==='ECONNREFUSED'?'none':'busy'}
}
import {createHash} from 'node:crypto'
const tag=createHash('sha256').update([root,folder,String(port)].join('\n')).digest('hex').slice(0,16)
async function main(){
 if(mode==='run'){
  process.umask(0o077)
  const key=randomBytes(32).toString('hex')
  mkdirSync(folder,{mode:0o700,recursive:true})
  const server=app({folder,key,localSeat:true,instance:tag,staffPort:port===4179?4181:0})
  server.on('error',()=>{console.error('本机端口不可用');process.exitCode=1})
  server.listen(port,'127.0.0.1',()=>{
   writeFileSync(localFile,key,{mode:0o600})
   console.log('服务已启动 '+addr)
  })
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close())
  return
 }
 const h=await health()
 if(mode==='status'){console.log(h==='own'?'已运行 '+addr:h==='busy'?'端口被占用':'当前未运行');return}
 if(h==='busy')throw Error('端口已被占用。现有服务保持原样。')
 if(mode==='stop'){
  if(h!=='own'){console.log('本工作台已关闭');return}
  const key=readFileSync(localFile,'utf8').trim()
  const r=await fetch(addr+'/__close',{method:'POST',redirect:'error',headers:{'Origin':addr,'X-Studio-Local':'owner-ui',Authorization:'Bearer '+key},signal:AbortSignal.timeout(3000)})
  if(!r.ok)throw Error('无法验证本机实例，服务未关闭')
  console.log('本工作台已关闭，数据继续保留。');return
 }
 if(mode!=='start')throw Error('请选择 start、status 或 stop')
 if(h!=='own'){
  const child=spawn(process.execPath,[self,'run',folder,String(port)],{cwd:root,detached:true,stdio:'ignore',env:{PATH:process.env.PATH||''}})
  child.unref()
  for(let i=0;i<40;i++){
   await wait(120)
   if(await health()==='own')break
   if(child.exitCode!==null)throw Error('本机工作台启动失败，请核对数据目录和端口。')
  }
  if(await health()!=='own')throw Error('本机服务未就绪，请核实端口。')
 }
 console.log(addr)
}
main().catch(e=>{console.error(/^[\u4e00-\u9fff]/.test(e.message)?e.message:'不能完成此操作，请核实本机数据目录和端口。');process.exitCode=1})
