import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {app} from '../src/server.mjs'
import {desktopWindows} from '../src/desk/window.mjs'
import {uid} from '../src/desk/link.mjs'

test('桌面重新打开复用同一会话，当前窗口关闭或失效后才新开，关闭服务不会被长连接卡住',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'desktop-presence-')),windows=desktopWindows()
 const server=app({folder,home:folder,key:uid(),localSeat:true,desktop:true,windows,maintenance:false})
 server.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(async()=>{if(server.listening){server.close();await once(server,'close')}rmSync(folder,{recursive:true,force:true})})
 const host='http://127.0.0.1:'+server.address().port,endpoint=host+'/__workbench_window'
 const start=await fetch(host+'/__enter?code='+server.studio.access.enterCode(),{redirect:'manual'})
 const cookie=start.headers.get('set-cookie').split(';')[0]
 const headers={cookie,Accept:'text/event-stream',Origin:host}
 assert.equal((await fetch(endpoint)).status,403)
 assert.equal((await fetch(endpoint,{headers:{cookie}})).status,403)
 assert.equal((await fetch(endpoint,{headers:{...headers,Origin:'https://example.invalid'}})).status,403)
 assert.equal(windows.count(),0)
 {
  const r=await fetch(host+'/',{headers:{cookie}})
  const html=await r.text()
  assert.match(html,/new EventSource\('\/__workbench_window'\)/)
  const {scriptHashes}=await import('../src/pwa.mjs')
  const hash=scriptHashes(html)[0]
  assert(r.headers.get('content-security-policy').includes(hash))
  assert(html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1].includes(hash))
 }
 const connect=async()=>{
  const r=await fetch(endpoint,{headers})
  assert.equal(r.status,200)
  const body=r.body.getReader()
  assert.match(Buffer.from((await body.read()).value).toString(),/connected/)
  return body
 }
 const active=await connect()
 assert.equal(windows.count(),1)
 assert(windows.reuse())
 assert.equal(Buffer.from((await active.read()).value).toString(),'data: show\n\n')
 await active.cancel()
 for(let i=0;i<80&&windows.count();i++)await delay(10)
 assert.equal(windows.count(),0)
 const second=await connect()
 const ended=await fetch(host+'/api/v1/session/end',{method:'POST',headers:{cookie,Origin:host,'X-Studio-Local':'owner-ui','Content-Type':'application/json'},body:'{}'})
 assert.equal(ended.status,200)
 assert.equal(windows.reuse(),false)
 assert.equal(windows.count(),0)
 assert.equal((await second.read()).done,true)
 assert.equal(windows.reuse(),true)
 // Many clicks while no page comes up: the oldest address gives way, the newest one works, nothing stops.
 const codes=Array.from({length:30},()=>server.studio.access.enterCode())
 assert.equal((await fetch(host+'/__enter?code='+codes[0],{redirect:'manual'})).status,403)
 const next=await fetch(host+'/__enter?code='+codes.at(-1),{redirect:'manual'})
 headers.cookie=next.headers.get('set-cookie').split(';')[0]
 const last=await connect()
 server.close();server.closeIdleConnections()
 assert.equal((await last.read()).done,true)
 assert.equal(windows.count(),0)
})

test('Mac 上打不开时，把原因交给菜单栏的程序说出来，不只说一句「未能启动」',{skip:process.platform==='win32'},t=>{
 const home=mkdtempSync(join(tmpdir(),'desktop-why-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 // Which folder it is depends on how this copy was set up; the record file is damaged in each of them.
 for(const n of ['StudioWorkbench-Conversation-1.6.2','StudioWorkbench-Personal-1.6','StudioWorkbench-Preview-1.6']){const d=join(home,'Library','Application Support',n);mkdirSync(d,{recursive:true});writeFileSync(join(d,'studio.sqlite'),Buffer.alloc(9000,7))}
 const r=spawnSync(process.execPath,[fileURLToPath(new URL('../src/desktop.mjs',import.meta.url))],{env:{...process.env,HOME:home},input:'',encoding:'utf8',timeout:20000})
 assert.equal(r.status,1,r.stderr);assert.match(r.stdout,/^why 记录文件坏了，读不出来[^\n]*先不要删[^\n]*\n$/)
 const app=readFileSync(new URL('../../../operator/agent/launcher.m',import.meta.url),'utf8')
 assert.match(app,/hasPrefix:@"why "\]\)\{self\.why=/);assert.match(app,/informativeText=self\.why\.length\?self\.why:/)
})
