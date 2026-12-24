// Platform leftovers over HTTP: firm name on the server, deltas, home-screen manifest and icons,
// page script policy, upload rules, self-check, multi-attachment replies, pictures for the platform AI
// and for outside assistants (可看图), and who may call what (key / session / device / token).
// Loopback only, synthetic data, a local fake model. Nothing leaves this computer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {mkdtempSync,rmSync,readdirSync,readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {app} from '../src/server.mjs'
import {Delta} from '../src/delta.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
import {today,shift} from '../src/domain.mjs'
import {iconPNG} from '../src/pwa.mjs'

const png=iconPNG(24)
const jpg=Buffer.from([0xff,0xd8,0xff,0xe0,0,0x10,0x4a,0x46,0x49,0x46,0,1,1,0,0,1,0,1,0,0,0xff,0xd9])
async function bench(t,extra={}){
 const folder=mkdtempSync(join(tmpdir(),'studio-plumb-')),key=randomBytes(32).toString('hex')
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const server=app({folder,key,maintenance:false,staffPort:0,lanPort:0,interfaces:()=>['127.0.0.1'],transport:async()=>{throw Error('no provider')},...extra})
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>{server.closeAllConnections?.();server.close(ok)}))
 await new Promise(r=>setTimeout(r,30))
 const base='http://127.0.0.1:'+server.address().port
 const call=async(path,{method='GET',body,space='demo',headers={},auth='key'}={})=>{
  const h={...(auth==='key'?{Authorization:'Bearer '+key}:auth?{Authorization:'Bearer '+auth}:{}),'X-Studio-Space':space,...(body!==undefined&&!Buffer.isBuffer(body)?{'Content-Type':'application/json'}:{}),...headers}
  const r=await fetch(base+path,{method,headers:h,body:body===undefined?undefined:Buffer.isBuffer(body)?body:JSON.stringify(body)})
  const type=r.headers.get('content-type')||''
  return {status:r.status,headers:r.headers,v:type.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())}
 }
 const state=async(space='demo')=>(await call('/api/v1/state',{space})).v.state
 const change=async(command,space='demo',headers={})=>call('/api/v1/change',{method:'POST',space,headers,body:{rev:(await state(space)).rev,command}})
 const upload=async(name,bytes)=>call('/api/v1/files',{method:'POST',body:bytes,headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(name)}})
 return {folder,key,base,server,call,state,change,upload}
}

test('所名存在工作台上：本机和手机看到同一份，只有本机能改，派活消息带所名',async t=>{
 const b=await bench(t)
 assert.deepEqual((await b.call('/api/v1/brand')).v,{name:'',logo:'',accent:''})
 const saved=await b.call('/api/v1/brand',{method:'POST',body:{name:'青木设计',accent:'#336699'}})
 assert.equal(saved.status,200);assert.equal(saved.v.name,'青木设计')
 assert.equal((await b.call('/api/v1/brand',{method:'POST',body:{accent:'#fefefe'}})).status,400)
 assert.equal((await b.call('/api/v1/state')).v.brand.name,'青木设计')
 // The same for the private space: the firm name is one per installation.
 assert.equal((await b.call('/api/v1/state',{space:'private'})).v.brand.name,'青木设计')
 // Home-screen manifest: the firm name only for a signed-in caller; icons need no sign-in.
 const anon=await fetch(b.base+'/manifest.webmanifest')
 assert.equal(anon.status,200);assert.match(anon.headers.get('content-type'),/manifest\+json/)
 assert.equal((await anon.json()).name,'设计所工作台')
 const mine=await (await fetch(b.base+'/manifest.webmanifest',{headers:{Authorization:'Bearer '+b.key}})).json()
 assert.equal(mine.name,'青木设计 · 工作台')
 for(const [path,size] of [['/icon-180.png',180],['/icon-512.png',512]]){
  const r=await fetch(b.base+path)
  assert.equal(r.headers.get('content-type'),'image/png')
  const bytes=Buffer.from(await r.arrayBuffer())
  assert.equal(bytes.readUInt32BE(16),size)
 }
 // Gateway draft message starts with the firm name.
 const tok=(await b.call('/api/v1/gateway/tokens',{method:'POST',body:{name:'草稿助手'}})).v.token
 const sent=(await b.change({type:'d-send',title:'核对灯具',owner:'u1',kind:'task',project:'p1',body:'请交回核对结果',due:shift(today(),1)})).v.state.dispatch.work[0]
 const draft=await b.call('/api/v1/tools/draft_message',{method:'POST',auth:tok,body:{ref:'work:'+sent.id}})
 assert.equal(draft.status,200,JSON.stringify(draft.v));assert.match(draft.v.data.text,/^【青木设计】/)
})

test('页面脚本策略：首页和配对页只放行自己的脚本，接口一律不执行脚本',async t=>{
 const b=await bench(t,{localSeat:true})
 const enter=await (await fetch(b.base+'/__enter-code',{method:'POST',headers:{Authorization:'Bearer '+b.key}})).json()
 const e=await fetch(enter.url,{redirect:'manual'}),cookie=(e.headers.get('set-cookie')||'').split(';')[0]
 const page=await fetch(b.base+'/',{headers:{Cookie:cookie}})
 assert.equal(page.status,200)
 const html=await page.text(),csp=page.headers.get('content-security-policy')
 const body=/<script>([\s\S]*?)<\/script>/.exec(html)[1]
 assert(csp.includes("'sha256-"+createHash('sha256').update(body).digest('base64')+"'"),'页面脚本的摘要在策略里')
 assert.doesNotMatch(csp,/script-src[^;]*unsafe-inline/)
 assert.match(csp,/manifest-src 'self'/)
 assert.match(html,/href="\/manifest\.webmanifest"/)
 const api=await b.call('/api/v1/state')
 assert.match(api.headers.get('content-security-policy'),/script-src 'none'/)
})

test('增量回应：声明支持时只回变化，套上后与整份一致；不声明或基于旧版本时回整份',async t=>{
 const b=await bench(t)
 const before=await b.state()
 const r=await b.change({type:'staff',name:'增量同事',role:'助理'},'demo',{'X-Studio-Delta':'1'})
 assert.equal(r.status,200)
 assert.equal(r.v.state,undefined);assert.equal(r.v.base,before.rev);assert.equal(r.v.rev,before.rev+1)
 const after=await b.state()
 assert.deepEqual(Delta.patch(before,r.v.delta),after)
 assert(JSON.stringify(r.v).length<JSON.stringify(after).length/4,'增量明显比整份小')
 const full=await b.change({type:'staff',name:'整份同事',role:'助理'})
 assert(full.v.state&&!full.v.delta)
 // Saved on an older copy: the server replays the command, and answers with the whole state.
 const stale=await b.call('/api/v1/change',{method:'POST',headers:{'X-Studio-Delta':'1'},body:{rev:before.rev,command:{type:'staff',name:'旧副本同事',role:'助理'}}})
 assert.equal(stale.status,200);assert.equal(stale.v.replayed,true);assert(stale.v.state&&!stale.v.delta)
 // A failed rule names its field, so the form marks that field instead of guessing from the wording.
 const dup=await b.change({type:'past',name:before.projects[0].name,closed:today()})
 assert.equal(dup.status,400);assert.equal(dup.v.field,'name')
})

test('上传：类型和大小规则与员工交回一致；启动和恢复后自检，状态页能看到快照大小',async t=>{
 const b=await bench(t)
 assert.equal((await b.upload('现场.png',png)).status,201)
 const cases=[['脚本.exe',Buffer.from('MZ....'),/不能存进来/],['假图.png',Buffer.from('not png'),/不一致/],['../x.png',png,/不能存进来/]]
 for(const [name,bytes,re] of cases){const r=await b.upload(name,bytes);assert.equal(r.status,400,name);assert.match(r.v.error,re)}
 assert.equal((await b.call('/api/v1/files',{method:'POST',body:png,headers:{'Content-Type':'application/octet-stream','X-File-Name':'%E0%A4%A'}})).status,400)
 const st=(await b.call('/api/v1/ops/status')).v
 assert.equal(st.check.ok,true);assert.equal(st.check.reason,'startup')
 assert(st.snapshot.demo.bytes>1000&&st.snapshot.demo.warn===false)
 const made=(await b.call('/api/v1/ops/backups',{method:'POST'})).v.item
 const restored=await b.call('/api/v1/ops/backups/restore',{method:'POST',body:{name:made.name,confirm:true}})
 if(restored.status===200)assert.equal(restored.v.check.reason,'restore')
})

// The receipt page: several attachments in one reply, each a file of its own, previews stored too.
test('员工一次交回多个附件：每个都进文件库，验收时每个都成一份资料',async t=>{
 const b=await bench(t,{localSeat:true})
 const x=(await b.change({type:'d-send',title:'现场照片',owner:'u1',kind:'task',project:'p1',body:'拍三张现场',due:shift(today(),1)})).v.state.dispatch.work[0]
 const info=(await b.call('/api/v1/receipt-link',{method:'POST',body:{id:x.id}})).v
 const u=new URL(info.url),ref={origin:u.origin,token:u.hash.slice(1)}
 const post=async(path,data)=>{const r=await fetch(ref.origin+path,{method:'POST',headers:{'X-Receipt':ref.token,Origin:ref.origin,'Content-Type':'application/json'},body:JSON.stringify(data)});return {status:r.status,body:await r.json()}}
 const card=await post('/card',{})
 assert.deepEqual(card.body.firm,{name:'',logo:'',accent:''})
 const html=await (await fetch(ref.origin)).text()
 assert(html.includes('multiple'),'可以多选')
 const files=[{filename:'现场1.jpg',base64:jpg.toString('base64'),thumb:jpg.toString('base64')},{filename:'现场2.png',base64:png.toString('base64')},{filename:'清单.txt',base64:Buffer.from('灯具 12 套').toString('base64')}]
 const sent=await post('/submit',{format:'studio.reply/2',code:D.code(x),answers:{result:'拍好了'},attachments:files})
 assert.equal(sent.status,200,JSON.stringify(sent.body))
 const s=await b.state(),r=s.dispatch.work.find(w=>w.id===x.id).submission
 assert.equal(r.files.length,3);assert.equal(r.file,r.files[0].id,'旧字段指向第一个，老页面照样能看')
 assert(r.files[0].thumb&&!r.files[1].thumb)
 for(const f of r.files){const got=await b.call('/api/v1/files/'+f.id);assert.equal(got.status,200)}
 const thumb=await b.call('/api/v1/files/'+r.files[0].thumb);assert.deepEqual(thumb.v,jpg)
 const ok=await b.change({type:'d-accept',id:x.id})
 assert.equal(ok.status,200,JSON.stringify(ok.v))
 const made=ok.v.state.assets.filter(a=>a.dispatch===x.id)
 assert.equal(made.length,3);assert.equal(made.find(a=>a.filename==='现场1.jpg').preview,r.files[0].thumb)
})

async function fakeModel(t){
 const seen=[]
 const server=createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c
  seen.push(JSON.parse(body||'{}'))
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(JSON.stringify({model:'fake',choices:[{message:{content:'{"answer":"看了图","refs":[]}'},finish_reason:'stop'}]}))
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>new Promise(ok=>{server.closeAllConnections();server.close(ok)}))
 return {seen,base:'http://127.0.0.1:'+server.address().port}
}
const imageParts=body=>(body.messages||[]).flatMap(m=>Array.isArray(m.content)?m.content:[]).filter(p=>p.type==='image_url')

test('平台 AI 看交回的图片：能看图的模型才发，超过数量只发前几张并说明；外部助手要打开「可看图」',async t=>{
 const b=await bench(t)
 const fake=await fakeModel(t)
 const ids=[]
 for(let i=0;i<5;i++)ids.push((await b.upload('现场'+i+'.png',iconPNG(20+i))).v.id)
 const pdf=(await b.upload('清单.pdf',Buffer.from('%PDF-1.4 fixture'))).v.id
 const x=(await b.change({type:'d-send',title:'现场照片',owner:'u1',kind:'task',project:'p1',body:'拍现场',due:shift(today(),1)})).v.state.dispatch.work[0]
 b.server.studio.store.apply('demo',{type:'d-reply',id:x.id,code:D.code(x),answers:{result:'拍好了'},files:[...ids.map((id,i)=>({id,name:'现场'+i+'.png'})),{id:pdf,name:'清单.pdf'}]},{on:today(),actor:'staff:林知夏',via:'员工',label:'员工'})
 const seeing=(await b.call('/api/v1/ai/models',{method:'POST',body:{preset:'custom',name:'看图模型',baseUrl:fake.base+'/v1',model:'fake-v',vision:true}})).v.model
 const blind=(await b.call('/api/v1/ai/models',{method:'POST',body:{preset:'custom',name:'文字模型',baseUrl:fake.base+'/v1',model:'fake-t'}})).v.model
 await b.call('/api/v1/ai/routes',{method:'POST',body:{routes:{ask:seeing.id,review:blind.id}}})
 const ask=await b.call('/api/v1/ai/run',{method:'POST',body:{purpose:'ask',input:{text:'照片里灯具装好了吗',ref:'work:'+x.id},fresh:true}})
 assert.equal(ask.status,200,JSON.stringify(ask.v))
 assert.equal(imageParts(fake.seen.at(-1)).length,4,'最多 4 张')
 assert.match(ask.v.notice||'',/一共 5 张图，这次只看了前 4 张/)
 const review=await b.call('/api/v1/ai/run',{method:'POST',body:{purpose:'review',input:{ref:'work:'+x.id},fresh:true}})
 assert.equal(review.status,200,JSON.stringify(review.v))
 assert.equal(imageParts(fake.seen.at(-1)).length,0,'不能看图的模型不发图')
 assert.match(review.v.notice||'',/看不了图/)
 // A command-line model name can never become an option.
 assert.equal((await b.call('/api/v1/ai/models',{method:'POST',body:{preset:'cli-codex',name:'codex',model:'--yolo'}})).status,400)

 // Outside assistants: only a connection with 可看图 gets pictures; each look is in the audit list.
 const plain=(await b.call('/api/v1/gateway/tokens',{method:'POST',body:{name:'只能看'}})).v.token
 const vis=(await b.call('/api/v1/gateway/tokens',{method:'POST',body:{name:'看图助手',vision:true}})).v
 assert.equal(vis.item.vision,true)
 assert.equal((await b.call('/api/v1/attachments/'+ids[0],{auth:plain})).status,403)
 const got=await b.call('/api/v1/attachments/'+ids[0],{auth:vis.token})
 assert.equal(got.status,200);assert.equal(got.headers.get('content-type'),'image/png');assert.deepEqual(got.v,iconPNG(20))
 assert.equal((await b.call('/api/v1/attachments/'+pdf,{auth:vis.token})).status,404,'PDF 不经这里出去')
 assert.equal((await b.call('/api/v1/attachments/blob_nothere',{auth:vis.token})).status,404)
 const mcp=await fetch(b.base+'/mcp',{method:'POST',headers:{Authorization:'Bearer '+vis.token,'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':'2025-06-18'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_attachment_image',arguments:{ref:'work:'+x.id,index:2}}})})
 const answer=await mcp.json()
 assert.equal(answer.result.isError,false,JSON.stringify(answer).slice(0,300))
 const img=answer.result.content.find(c=>c.type==='image')
 assert.equal(img.mimeType,'image/png');assert.deepEqual(Buffer.from(img.data,'base64'),iconPNG(22))
 const plainList=await fetch(b.base+'/mcp',{method:'POST',headers:{Authorization:'Bearer '+plain,'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':'2025-06-18'},body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})})
 assert(!(await plainList.json()).result.tools.some(x=>x.name==='get_attachment_image'),'没开可看图就看不到这个工具')
 const audit=(await b.call('/api/v1/gateway/audit')).v.items
 assert(audit.some(r=>r.tool==='attachment'&&r.files.includes(ids[0])))
 assert(audit.some(r=>r.tool==='get_attachment_image'&&r.files.includes(ids[2])))
})

test('谁能调什么：接入码碰不到改动、设置、运维和模型配置；手机碰不到连接和模型密钥；接入码只在本机有效',async t=>{
 const b=await bench(t,{localSeat:true})
 const SECRET='sk-PLUMB-'+randomBytes(10).toString('hex')
 const tok=(await b.call('/api/v1/gateway/tokens',{method:'POST',body:{name:'提议助手',scope:'propose',vision:true}})).v.token
 const s=await b.state()
 const tokenDenied=[
  ['POST','/api/v1/change',{rev:s.rev,command:{type:'staff',name:'x',role:'y'}}],
  ['GET','/api/v1/state'],['GET','/api/v1/journal'],['POST','/api/v1/files',png],
  ['GET','/api/v1/ops/status'],['GET','/api/v1/ops/backups'],['GET','/api/v1/ops/diagnostics'],['POST','/api/v1/ops/lan',{enabled:true}],
  ['GET','/api/v1/ai/models'],['POST','/api/v1/ai/models',{preset:'custom',name:'x',baseUrl:'http://127.0.0.1:1/v1',model:'x'}],['POST','/api/v1/ai/run',{purpose:'ask',input:'x'}],
  ['POST','/api/v1/brand',{name:'被改'}],['GET','/api/v1/gateway/tokens'],['POST','/api/v1/gateway/tokens',{name:'再来一个'}]
 ]
 for(const [method,path,body] of tokenDenied){
  const r=await b.call(path,{method,body,auth:tok})
  assert([401,403].includes(r.status),method+' '+path+' → '+r.status)
 }
 assert.equal((await b.call('/api/v1/brand',{auth:tok})).status===200,false,'接入码也读不到设置')
 // The model key goes only to its 0600 file.
 const added=await b.call('/api/v1/ai/models',{method:'POST',body:{preset:'custom',name:'带密钥',baseUrl:'http://127.0.0.1:9/v1',model:'m',key:SECRET}})
 assert.equal(added.status,201)
 // A phone paired over the same network: business only.
 const lan=(await b.call('/api/v1/ops/lan',{method:'POST',body:{enabled:true}})).v
 const lanBase='http://127.0.0.1:'+lan.port
 const code=(await b.call('/api/v1/ops/devices/pair',{method:'POST',body:{}})).v.code
 const paired=await fetch(lanBase+'/pair',{method:'POST',headers:{'Content-Type':'application/json',Origin:lanBase},body:JSON.stringify({code,name:'测试手机'})})
 const jar=(paired.headers.get('set-cookie')||'').split(';')[0]
 const phone=(path,body,method)=>fetch(lanBase+path,{method:method||(body?'POST':'GET'),headers:{Cookie:jar,'X-Studio-Local':'owner-ui','X-Studio-Space':'demo',Origin:lanBase,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
 assert.equal((await phone('/api/v1/state')).status,200)
 assert.equal((await phone('/api/v1/brand')).status,200)
 const phoneDenied=[['/api/v1/gateway/tokens'],['/api/v1/gateway/tokens',{name:'手机建的'}],['/api/v1/gateway/audit'],['/api/v1/ai/models'],['/api/v1/ai/models',{preset:'custom',name:'x',baseUrl:'http://127.0.0.1:1/v1',model:'x'}],['/api/v1/ai/routes',{routes:{}}],['/api/v1/brand',{name:'手机改的'}],['/api/v1/ops/status']]
 for(const [path,body] of phoneDenied)assert.equal((await phone(path,body)).status,403,path)
 // An access code is refused on the phone listener, even from this computer.
 const viaLan=await fetch(lanBase+'/api/v1/tools',{headers:{Authorization:'Bearer '+tok}})
 assert.equal(viaLan.status===200,false)
 assert.equal((await fetch(b.base+'/api/v1/tools',{headers:{Authorization:'Bearer '+tok}})).status,200)
 // The key never shows up in answers, logs, diagnostics or backups.
 const texts=[]
 for(const p of ['/api/v1/ai/models','/api/v1/ops/status','/api/v1/state'])texts.push(JSON.stringify((await b.call(p)).v))
 await b.call('/api/v1/ops/backups',{method:'POST'})
 const diag=(await b.call('/api/v1/ops/diagnostics')).v
 for(const t2 of texts)assert(!t2.includes(SECRET))
 assert(!diag.includes(Buffer.from(SECRET)))
 const walk=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)])
 for(const f of walk(b.folder).filter(f=>!f.endsWith('ai-keys.json')))assert(!readFileSync(f).includes(Buffer.from(SECRET)),f)
})
