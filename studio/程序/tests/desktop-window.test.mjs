import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {app} from '../src/server.mjs'
import {desktopWindows} from '../src/desk/window.mjs'
import {uid} from '../src/desk/link.mjs'

test('桌面重新打开复用同一会话，当前窗口关闭或失效后才新开，关闭服务不会被长连接卡住',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'desktop-presence-')),windows=desktopWindows()
 const server=app({folder,home:folder,key:uid(),localSeat:true,desktop:true,windows,maintenance:false,deskConfig:{single:true},managedOptions:{origin:''},provisionOptions:{reader:null}})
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
 for(const path of ['/','/assistant']){
  const r=await fetch(host+path,{headers:{cookie}})
  const html=await r.text()
  assert.match(html,/new EventSource\('\/__workbench_window'\)/)
  const {scriptHashes}=await import('../src/pwa.mjs')
  const hash=scriptHashes(html)[0]
  assert(r.headers.get('content-security-policy').includes(hash))
  if(path==='/')assert(html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1].includes(hash))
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
 const next=await fetch(host+'/__enter?code='+server.studio.access.enterCode(),{redirect:'manual'})
 headers.cookie=next.headers.get('set-cookie').split(';')[0]
 const last=await connect()
 server.close();server.closeIdleConnections()
 assert.equal((await last.read()).done,true)
 assert.equal(windows.count(),0)
})
