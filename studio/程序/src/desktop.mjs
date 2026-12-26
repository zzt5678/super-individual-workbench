import {desktopWindows} from './desk/window.mjs'
// Signed-for-local-testing Mac host. The status-bar app owns this process and every agent worker.
import {createInterface} from 'node:readline'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {createProject} from './projects/archive/project.mjs'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {app} from './server.mjs'
import {previousComponent,readConfig} from './desk/entry.mjs'
import {installKey} from './access.mjs'
import {createLogger} from './logger.mjs'

export function desktop({home=homedir(),port=0,quiet=false,reuseTab=false}={}){
 process.umask(0o077)
 const deskConfig=readConfig()
 const dayFile=new URL('../day-project.local.json',import.meta.url)
 const day=existsSync(dayFile)
 const personal=existsSync(new URL('../reader-binding.local.json',import.meta.url))
 const folder=join(home,'Library','Application Support',deskConfig?'StudioWorkbench-Conversation-1.6.2':day?'StudioWorkbench-MiniTest-1.6.1':personal?'StudioWorkbench-Personal-1.6':'StudioWorkbench-Preview-1.6')
 mkdirSync(folder,{recursive:true,mode:0o700})
 const log=createLogger(folder)
 const dayProject=deskConfig?previousComponent(folder,home):day?createProject({folder,config:JSON.parse(readFileSync(dayFile,'utf8'))}):null
 const openOwner=url=>{
  if(quiet||quitting||!/^http:\/\/127\.0\.0\.1:\d+\/__enter\?code=[\w-]{32}$/.test(url))throw Error('closed')
  process.stdout.write(url+'\n')
 }
 const windows=deskConfig&&!quiet?desktopWindows():null
 const server=app({folder,dayProject,deskConfig,windows,provisionOptions:quiet?{}:{openOwner},key:installKey(folder),localSeat:true,personal,desktop:true,maintenance:true,log,staffPort:0,lanPort:null})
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
  if(!deskConfig&&!retried&&port&&e.code==='EADDRINUSE'){retried=true;server.listen(0,'127.0.0.1');return}
  close();process.exitCode=1
 })
 server.listen(port,'127.0.0.1')
 return {server,close}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 try{desktop({reuseTab:process.argv.includes('--reuse-tab'),port:readConfig()?16229:existsSync(new URL('../day-project.local.json',import.meta.url))?16219:existsSync(new URL('../reader-binding.local.json',import.meta.url))?16179:16189})}
 catch{process.exitCode=1}
}
