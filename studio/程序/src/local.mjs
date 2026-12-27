// Standalone loopback edition launcher: start | stop | status | run.
// No login item, network tunnel, model or scheduler is installed. Data lives in the per-user data
// folder (see datadir.mjs), so moving or updating the program folder keeps the same data and key.
import {app,buildId,VERSION} from './server.mjs'
import {installKey,KEY_FILE} from './access.mjs'
import {createLogger} from './logger.mjs'
import {defaultDataDir,legacyDirs,migrateLegacy,startProblem} from './datadir.mjs'
import {fileURLToPath} from 'node:url'
import {readFileSync,mkdirSync,openSync,existsSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
const self=fileURLToPath(import.meta.url)
const root=fileURLToPath(new URL('../',import.meta.url))
export const instanceTag=(folder,port)=>createHash('sha256').update([resolve(folder),String(port)].join('\n')).digest('hex').slice(0,16)
// Classifies what answers on the port. A slow answer is never reported as "port taken".
export function classify(result,{tag,build}){
 if(result.refused)return 'none'
 if(result.timeout)return 'slow'
 const b=result.body||{}
 if(b.app!=='studio-owner'||b.mode!=='loopback')return 'busy'
 if(b.instance!==tag)return 'other'
 return b.build===build?'own':'stale'
}
export async function probe(addr,timeouts=[1500,4000,8000]){
 let last={timeout:true}
 for(const ms of timeouts){
  try{
   // Its own connection every time: one kept open would still reach the old server while that is closing.
   const r=await fetch(addr+'/__studio',{redirect:'error',headers:{Connection:'close'},signal:AbortSignal.timeout(ms)})
   return {body:await r.json().catch(()=>({}))}
  }catch(e){
   if(e.cause?.code==='ECONNREFUSED')return {refused:true}
   if(e.name==='TimeoutError'||e.name==='AbortError'){last={timeout:true};continue}
   return {body:{}}
  }
 }
 return last
}
async function main(){
 const mode=process.argv[2]||'start'
 const explicit=process.argv[3]&&process.argv[3]!=='-'
 const folder=explicit?resolve(process.argv[3]):defaultDataDir()
 const port=Number(process.argv[4]||4179)
 if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('本机端口不正确')
 const addr='http://127.0.0.1:'+port,tag=instanceTag(folder,port),build=buildId(root)
 const health=async timeouts=>classify(await probe(addr,timeouts),{tag,build})
 const keyOf=()=>readFileSync(join(folder,KEY_FILE),'utf8').trim()
 async function close(key){
  const r=await fetch(addr+'/__close',{method:'POST',redirect:'error',headers:{Connection:'close','Origin':addr,'X-Studio-Local':'owner-ui',Authorization:'Bearer '+key},signal:AbortSignal.timeout(8000)}).catch(()=>null)
  if(!r?.ok)return false
  for(let i=0;i<50;i++){await wait(100);if((await probe(addr,[800])).refused)return true}
  return false
 }
 // Earlier releases kept a per-start key next to the old data folder (.stop-<port>).
 async function closeLegacy(){
  for(const dir of [folder,...legacyDirs(root)]){
   const f=join(dir,'.stop-'+port)
   if(existsSync(f)&&await close(readFileSync(f,'utf8').trim()))return true
  }
  return false
 }
 if(mode==='run'){
  process.umask(0o077)
  mkdirSync(folder,{mode:0o700,recursive:true})
  const log=createLogger(folder)
  // A failed copy leaves migration-failed.json (shown in settings) and is tried again on the next start.
  if(process.argv[5]==='migrate')await migrateLegacy({target:folder,legacy:legacyDirs(root),log}).catch(()=>{})
  const key=installKey(folder)
  const server=app({folder,key,localSeat:true,instance:tag,build,staffPort:port===4179?4181:0,lanPort:port+3>65535?0:port+3,log})
  server.on('error',e=>{log.error('listen',e);console.error('本机端口不可用');process.exitCode=1})
  server.listen(port,'127.0.0.1',()=>console.log('服务已启动 '+addr+' 版本 '+VERSION))
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close())
  process.on('uncaughtException',e=>{log.error('uncaught',e);process.exitCode=1;server.close()})
  return
 }
 let h=await health()
 if(mode==='status'){console.log({own:'已运行 '+addr,stale:'旧版本正在运行 '+addr,other:'端口上运行着另一份工作台',busy:'端口被别的程序占用',slow:'工作台在运行但暂时没有响应',none:'当前未运行'}[h]);return}
 if(mode==='stop'){
  if(h==='none'){console.log('本工作台已关闭');return}
  if(h==='busy')throw Error('端口 '+port+' 上不是工作台，没有动它。')
  const ok=(h==='other'?false:existsSync(join(folder,KEY_FILE))&&await close(keyOf()))||await closeLegacy()
  if(!ok)throw Error(h==='slow'?'工作台没有响应，暂时关不掉。可以等一分钟再试，或者重启电脑。':'无法验证正在运行的工作台，没有关闭。如果是旧版本，请用旧文件夹里的「关闭本机服务」，或重启电脑。')
  console.log('本工作台已关闭，数据继续保留。');return
 }
 if(mode!=='start')throw Error('请选择 start、status 或 stop')
 if(h==='slow')throw Error('工作台已经在运行，但暂时没有响应。请等一分钟再双击；还不行就重启电脑。')
 if(h==='busy')throw Error('端口 '+port+' 被别的程序占用了。现有程序保持原样，请关掉它或重启电脑后再打开。')
 if(h==='stale'&&!await close(keyOf()))throw Error('旧版本的工作台还在运行，没能自动关闭。请重启电脑后再打开。')
 if(h==='other'&&!await closeLegacy())throw Error('检测到另一份工作台正在运行（可能是旧版本）。请先用旧文件夹里的「关闭本机服务」，或重启电脑后再打开。')
 if(h!=='own'){
  mkdirSync(join(folder,'logs'),{recursive:true,mode:0o700})
  const log=join(folder,'logs','launcher.log'),out=openSync(log,'a',0o600),from=statSync(log).size
  const env={PATH:process.env.PATH||''}
  for(const k of ['SystemRoot','windir','TEMP','TMP','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TZ',
   // The built-in assistant's model, when the operator sets it for this computer (docs/brain.md §7). Never logged.
   'STUDIO_CHAT_ENDPOINT','STUDIO_CHAT_MODEL','STUDIO_CHAT_KEY','STUDIO_CHAT_EXTRA','STUDIO_CHAT_VISION','STUDIO_LINK'])if(process.env[k])env[k]=process.env[k]
  const child=spawn(process.execPath,[self,'run',folder,String(port),explicit||process.env.STUDIO_DATA?'':'migrate'],{cwd:root,detached:true,stdio:['ignore',out,out],env,windowsHide:true})
  child.unref()
  let ready=false
  for(let i=0;i<150&&!ready;i++){
   await wait(200)
   // Two double-clicks at once: the second server cannot take the port and exits, while the first one is fine.
   if(child.exitCode!==null){
    for(let k=0;k<5&&!ready;k++){ready=await health([1500])==='own';if(!ready)await wait(300)}
    if(ready)break
    // What the server itself said last, in words the boss can use.
    const why=(()=>{try{return readFileSync(log).subarray(from).toString('utf8').split('\n').map(l=>l.trim()).findLast(l=>/^[\u4e00-\u9fff「]/.test(l))||''}catch{return ''}})()
    throw Error(why||'本机工作台启动失败。详情记在数据文件夹的 logs 里，请把「导出诊断包」或该文件夹发给维护人。')
   }
   ready=await health([1500])==='own'
  }
  if(!ready)throw Error('工作台启动得比平时慢，还没准备好。请稍等一会儿再双击一次。')
 }
 const r=await fetch(addr+'/__enter-code',{method:'POST',headers:{Authorization:'Bearer '+keyOf()},signal:AbortSignal.timeout(8000)})
 if(!r.ok)throw Error('无法生成打开链接，请重启电脑后再试。')
 console.log((await r.json()).url)
}
if(process.argv[1]&&resolve(process.argv[1])===self)main().catch(e=>{console.error(startProblem(e,process.argv[3]&&process.argv[3]!=='-'?resolve(process.argv[3]):defaultDataDir())||'不能完成此操作，请核实本机数据目录和端口。');process.exitCode=1})
