import {desktopWindows} from './desk/window.mjs'
// Signed-for-local-testing Mac host. The status-bar app owns this process.
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {existsSync,mkdirSync,realpathSync} from 'node:fs'
import {app} from './server.mjs'
import {installKey} from './access.mjs'
import {createLogger} from './logger.mjs'
import {defaultDataDir,migrateLegacy,startProblem} from './datadir.mjs'

// build-mac.mjs --boss leaves this file in the program folder. The app may come without any model, and the owner's records
// must be in the same place before and after he enters an activation code. An app that already holds a service file is known by that file.
export const FOLDER='StudioWorkbench-Conversation-1.6.2'
const SEAT=new URL('../desktop-seat.local.json',import.meta.url),LINE=new URL('../conversation.local.json',import.meta.url)
export const ownersApp=()=>existsSync(SEAT)||existsSync(LINE)
// Copies set up before 2.0 for one person carry this file; their records stay where they always were.
const personal=()=>existsSync(new URL('../reader-binding.local.json',import.meta.url))

// An owner who used the folder edition («打开老板工作台») until now finds his records, firm name and settings in the app too.
// Copied once, when the app has none of its own; the old folder is left alone. If it fails, the app opens empty, says so
// under 数据与备份 and tries again next time.
export async function bringRecords({home=homedir()}={}){
 if(!ownersApp())return null
 const target=join(home,'Library','Application Support',FOLDER)
 mkdirSync(target,{recursive:true,mode:0o700})
 try{return await migrateLegacy({target,legacy:[defaultDataDir({platform:'darwin',env:{},home})],log:createLogger(target)})}catch{return null}
}
// The menu bar app shows this sentence instead of a bare 「未能启动」 (launcher.m).
const why=text=>{if(text)process.stdout.write('why '+text.replace(/\s+/g,' ')+'\n')}
const folderOf=home=>join(home,'Library','Application Support',ownersApp()?FOLDER:personal()?'StudioWorkbench-Personal-1.6':'StudioWorkbench-Preview-1.6')
export function desktop({home=homedir(),port=0,quiet=false,reuseTab=false}={}){
 process.umask(0o077)
 // The owner's app keeps the folder, port and single window that installed copies already use. The page and the
 // assistant are the same as everywhere else; brain/model.mjs finds the service file or the activation code itself.
 const linked=ownersApp()
 const folder=folderOf(home)
 mkdirSync(folder,{recursive:true,mode:0o700})
 const log=createLogger(folder)
 const windows=linked&&!quiet?desktopWindows():null
 const server=app({folder,windows,key:installKey(folder),localSeat:true,desktop:true,maintenance:true,log,staffPort:0,lanPort:null})
 let line=null,quitting=false
 const close=()=>{
  if(quitting)return
  quitting=true;line?.close();if(line)process.stdin.destroy()
  server.close();server.closeIdleConnections()
 }
 const issue=()=>{
  if(quitting||quiet)return
  if(windows?.reuse()){process.stdout.write('focus\n');return}
  process.stdout.write('http://127.0.0.1:'+server.address().port+'/__enter?code='+server.studio.access.enterCode()+'\n')
 }
 server.once('listening',()=>{
  if(quiet)return
  line=createInterface({input:process.stdin,terminal:false})
  line.on('line',v=>{if(v==='open')issue();else if(v==='stop')close()})
  line.on('close',close)
  process.once('SIGTERM',close);process.once('SIGINT',close)
  if(windows&&reuseTab)process.stdout.write('ready\n')
  else if(windows)setTimeout(issue,400).unref()
  else issue()
 })
 let retried=false
 server.on('error',e=>{
  if(!linked&&!retried&&port&&e.code==='EADDRINUSE'){retried=true;server.listen(0,'127.0.0.1');return}
  close();process.exitCode=1
  if(!quiet&&e.code==='EADDRINUSE')why('另一个「老板工作台」正开着，或者它用的端口被别的程序占了。先退出屏幕顶上菜单栏里的那个，再打开这一个；还不行就重启电脑。')
 })
 server.listen(port,'127.0.0.1')
 return {server,close}
}
// The app may be reached through a link, e.g. an Applications folder on another disk.
const main=(()=>{try{return realpathSync(process.argv[1])===fileURLToPath(import.meta.url)}catch{return false}})()
if(main){
 try{process.umask(0o077);await bringRecords();desktop({reuseTab:process.argv.includes('--reuse-tab'),port:ownersApp()?16229:personal()?16179:16189})}
 catch(e){why(startProblem(e,folderOf(homedir())));process.exitCode=1}
}
