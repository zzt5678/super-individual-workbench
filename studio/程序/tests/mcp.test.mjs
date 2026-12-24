// End-to-end: a minimal MCP client over Streamable HTTP and over the stdio launcher, the REST mirror,
// token scopes, disabling, rate limit, audit, and "propose only reaches 待确认". Loopback only,
// demo data only, private temporary folders that are removed afterwards.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {fileURLToPath} from 'node:url'
import {app} from '../src/server.mjs'
import {enter} from './helpers.mjs'
const launcher=fileURLToPath(new URL('../src/mcp-stdio.mjs',import.meta.url))
const V='2026-07-28',PV='io.modelcontextprotocol/protocolVersion'
const hidden=['茶室隔扇节点','客户专属节点','光影客厅概念稿','本项目内部讨论版']
async function boot(t,extra={}){
 const folder=mkdtempSync(join(tmpdir(),'gw-http-')),key=randomBytes(30).toString('hex')
 const server=app({folder,key,maintenance:false,transport:async()=>{throw Error('provider forbidden')},...extra})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>server.close(()=>{rmSync(folder,{recursive:true,force:true});ok()})))
 const base='http://127.0.0.1:'+server.address().port
 const admin=(path,body,space='demo')=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,body:await r.json()}))
 const mint=async(name,scope='read',projects=[],space='demo')=>{const r=await admin('/api/v1/gateway/tokens',{name,scope,projects},space);assert.equal(r.status,201,JSON.stringify(r.body));return r.body}
 return {server,base,key,folder,admin,mint}
}
// Minimal MCP client: modern requests carry _meta and the mirrored headers; legacy ones do not.
function client(base,token){
 let id=0
 async function send(method,params={},{modern=true,headers={},version=V}={}){
  const msg={jsonrpc:'2.0',id:++id,method,params:modern?{...params,_meta:{[PV]:version,'io.modelcontextprotocol/clientInfo':{name:'test-client',version:'1'},'io.modelcontextprotocol/clientCapabilities':{}}}:params}
  const h={'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+token,...(modern?{'MCP-Protocol-Version':version,'Mcp-Method':method}:{}),...headers}
  if(modern&&(params.name||params.uri))h['Mcp-Name']=params.name||params.uri
  const r=await fetch(base+'/mcp',{method:'POST',headers:h,body:JSON.stringify(msg)})
  return {status:r.status,type:r.headers.get('content-type')||'',body:r.status===202?null:await r.json()}
 }
 const note=(method)=>fetch(base+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({jsonrpc:'2.0',method})}).then(r=>r.status)
 return {send,note}
}
test('MCP over HTTP：发现、列工具、调工具、读资源、取提示词、错误码，两代客户端都能用',async t=>{
 const {base,mint,admin}=await boot(t)
 const {token}=await mint('Claude','propose')
 const c=client(base,token)
 const disc=await c.send('server/discover')
 assert.equal(disc.status,200);assert.match(disc.type,/application\/json/)
 assert(disc.body.result.supportedVersions.includes(V)&&disc.body.result.resultType==='complete')
 const list=await c.send('tools/list')
 const names=list.body.result.tools.map(x=>x.name)
 for(const n of ['get_today','get_project','search','list_skills','get_skill','match_skills','list_assets','get_memory','list_inbox','get_context_pack','run_check','propose','draft_message'])assert(names.includes(n),n)
 const today=await c.send('tools/call',{name:'get_today',arguments:{}})
 assert.equal(today.body.result.isError,false)
 assert(today.body.result.structuredContent.counts.title>=1)
 assert(today.body.result.content[0].text.includes('<<<数据'))
 const check=await c.send('tools/call',{name:'run_check',arguments:{tool:'餐区净距',inputs:{gap:1550,chair:550,door:420,need:700,overlap:'已确认'}}})
 assert.equal(check.body.result.structuredContent.status,'低于项目要求')
 const res=await c.send('resources/list')
 const uri=res.body.result.resources.find(r=>r.uri.startsWith('studio://skill/')).uri
 const read=await c.send('resources/read',{uri})
 assert.match(read.body.result.contents[0].text,/^---\nname: studio-/)
 const pl=await c.send('prompts/list')
 assert.deepEqual(pl.body.result.prompts.map(p=>p.name),['daily_brief','review_helper','dispatch_draft','daily_routine'])
 const pg=await c.send('prompts/get',{name:'review_helper',arguments:{ref:'task:t2'}})
 assert(pg.body.result.messages[0].content.text.includes('验收背景'))
 // error codes
 assert.equal((await c.send('tools/list',{},{headers:{'Mcp-Method':'tools/call'}})).body.error.code,-32020)
 const unsupported=await c.send('tools/list',{},{version:'1900-01-01'})
 assert.equal(unsupported.status,400);assert.equal(unsupported.body.error.code,-32022)
 const unknown=await c.send('foo/bar')
 assert.equal(unknown.status,404);assert.equal(unknown.body.error.code,-32601)
 assert.equal((await c.send('tools/call',{name:'nope',arguments:{}})).body.error.code,-32602)
 assert.equal((await c.send('resources/read',{uri:'studio://skill/none'})).body.error.code,-32602)
 const bad=await c.send('tools/call',{name:'get_project',arguments:{id:'p9'}})
 assert.equal(bad.body.result.isError,true);assert.match(bad.body.result.content[0].text,/没找到这个项目/)
 assert.equal((await fetch(base+'/mcp',{headers:{Authorization:'Bearer '+token}})).status,405)
 // legacy (2025-11-25) client: initialize handshake, notification, then plain requests
 const init=await c.send('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'old',version:'1'}},{modern:false})
 assert.equal(init.body.result.protocolVersion,'2025-11-25');assert(init.body.result.capabilities.tools)
 assert.equal(await c.note('notifications/initialized'),202)
 assert.equal((await c.send('ping',{},{modern:false,headers:{'MCP-Protocol-Version':'2025-11-25'}})).body.result&&true,true)
 const old=await c.send('tools/call',{name:'list_projects',arguments:{}},{modern:false,headers:{'MCP-Protocol-Version':'2025-11-25'}})
 assert(old.body.result.structuredContent.items.length>0&&!('resultType' in old.body.result))
 assert.equal((await c.send('resources/read',{uri:'studio://nope'},{modern:false})).body.error.code,-32002)
 // every substantive call is audited
 const audit=(await admin('/api/v1/gateway/audit?limit=200')).body.items
 for(const tool of ['get_today','run_check','resource','prompt:review_helper','list_projects'])assert(audit.some(a=>a.tool===tool&&a.name==='Claude'),tool)
 assert(audit.find(a=>a.tool==='get_project').ok===false)
})
test('令牌范围：只读不能提议；令牌碰不到业务写入、运维、设置；停用和删除立即生效',async t=>{
 const {base,mint,admin,key}=await boot(t)
 const ro=(await mint('只读助手','read')).token
 const rw=await mint('提议助手','propose')
 const c=client(base,ro)
 assert(!(await c.send('tools/list')).body.result.tools.some(x=>x.name==='propose'))
 const denied=await c.send('tools/call',{name:'propose',arguments:{items:[{kind:'memory',payload:{text:'x'}}]}})
 assert.equal(denied.body.result.isError,true);assert.match(denied.body.result.content[0].text,/只能看/)
 const rest=await fetch(base+'/api/v1/tools/propose',{method:'POST',headers:{Authorization:'Bearer '+ro,'Content-Type':'application/json'},body:JSON.stringify({items:[{kind:'memory',payload:{text:'x'}}]})})
 assert.equal(rest.status,403)
 for(const tok of [ro,rw.token]){
  const H={Authorization:'Bearer '+tok,'X-Studio-Space':'demo','Content-Type':'application/json'}
  const cases=[['GET','/api/v1/state'],['POST','/api/v1/change',{rev:0,command:{type:'memory-add',text:'x'}}],['GET','/api/v1/ops/status'],['GET','/api/v1/ops/backups'],['GET','/api/v1/gateway/tokens'],['POST','/api/v1/gateway/tokens',{name:'x'}],['GET','/api/v1/journal'],['POST','/api/v1/ops/lan',{enabled:true}]]
  for(const [m,p,b] of cases){const r=await fetch(base+p,{method:m,headers:H,body:b?JSON.stringify(b):undefined});assert.equal(r.status,403,m+' '+p)}
 }
 // the REST mirror and the OpenAPI description
 const list=await fetch(base+'/api/v1/tools',{headers:{Authorization:'Bearer '+ro}}).then(r=>r.json())
 assert(list.tools.length>10&&!list.tools.some(x=>x.name==='propose'))
 const api=await fetch(base+'/api/v1/openapi.json',{headers:{Authorization:'Bearer '+rw.token}}).then(r=>r.json())
 assert(api.paths['/api/v1/tools/propose']&&api.servers[0].url===base)
 const proj=await fetch(base+'/api/v1/tools/get_project',{method:'POST',headers:{Authorization:'Bearer '+ro,'Content-Type':'application/json'},body:JSON.stringify({id:'p0'})})
 assert.equal(proj.status,200);assert.equal((await proj.json()).data.project.name,'光影庭院')
 assert.equal((await fetch(base+'/api/v1/tools/nope',{method:'POST',headers:{Authorization:'Bearer '+ro,'Content-Type':'application/json'},body:'{}'})).status,404)
 assert.equal((await fetch(base+'/api/v1/tools/get_project',{method:'POST',headers:{Authorization:'Bearer '+ro,'Content-Type':'application/json'},body:'{}'})).status,400)
 // the owner's installation key does not act as an assistant
 assert.equal((await fetch(base+'/mcp',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:'{}'})).status,403)
 // disable, enable, remove
 assert.equal((await admin('/api/v1/gateway/tokens/'+rw.item.id+'/disable',{})).status,200)
 assert.equal((await client(base,rw.token).send('tools/list')).status,401)
 await admin('/api/v1/gateway/tokens/'+rw.item.id+'/enable',{})
 assert.equal((await client(base,rw.token).send('tools/list')).status,200)
 const after=await admin('/api/v1/gateway/tokens/'+rw.item.id+'/remove',{})
 assert(!after.body.items.some(x=>x.id===rw.item.id))
 assert.equal((await client(base,rw.token).send('tools/list')).status,401)
 assert(!JSON.stringify(after.body).includes(ro)&&!JSON.stringify(after.body).includes(rw.token),'列表里不回传令牌原文')
})
test('提议只进待确认：业务数据不变，命令日志记下助手名；限定项目的令牌只看得到自己的项目',async t=>{
 const {base,mint,admin,key}=await boot(t)
 const rw=await mint('Codex','propose')
 const before=await fetch(base+'/api/v1/state',{headers:{Authorization:'Bearer '+key,'X-Studio-Space':'demo'}})
 const prior=(await before.json()).state
 const c=client(base,rw.token)
 const r=await c.send('tools/call',{name:'propose',arguments:{items:[{kind:'task',payload:{body:'陈屿明天把餐厅立面发我',owner:'陈屿',project:'p0'},quote:'明天给立面',confidence:0.9},{kind:'memory',payload:{text:'报价单一律发 PDF'}}]}})
 assert.equal(r.body.result.isError,false,r.body.result.content[0].text);assert.equal(r.body.result.structuredContent.added.length,2);assert.deepEqual(r.body.result.structuredContent.rejected,[])
 const now=(await (await fetch(base+'/api/v1/state',{headers:{Authorization:'Bearer '+key,'X-Studio-Space':'demo'}})).json()).state
 for(const k of ['tasks','projects','assets','people','memory'])assert.deepEqual(now[k],prior[k],k)
 assert.equal(now.inbox.filter(x=>x.status==='open').length,2)
 assert(now.inbox.every(x=>x.source.kind==='agent'&&x.source.name==='Codex'&&x.via==='外部助手 · Codex'))
 const journal=(await admin('/api/v1/journal?limit=5')).body.items
 assert.equal(journal[0].type,'inbox-add');assert.equal(journal[0].actor,'agent:Codex');assert.equal(journal[0].via,'助手:Codex')
 // A token limited to one project
 const one=(await mint('只看原木','read',['p1'])).token
 const oc=client(base,one)
 const projects=(await oc.send('tools/call',{name:'list_projects',arguments:{state:'all'}})).body.result.structuredContent.items
 assert.deepEqual(projects.map(p=>p.id),['p1'])
 assert.equal((await oc.send('tools/call',{name:'get_project',arguments:{id:'p0'}})).body.result.isError,true)
 // No tool, resource or prompt ever returns an asset marked 不外发
 const all=client(base,rw.token)
 const tl=(await all.send('tools/list')).body.result.tools
 const args={get_project:{id:'p4'},search:{q:'茶室隔扇节点 客户专属'},get_skill:{id:'dining'},match_skills:{question:'茶室隔扇节点'},get_context_pack:{scope:'project',id:'p4'},run_check:{tool:'模型尺度',inputs:{actual:1,scene:1,tolerance:0}},draft_message:{ref:'task:t0'},list_assets:{limit:50}}
 for(const x of tl.filter(x=>x.name!=='propose')){
  const out=JSON.stringify((await all.send('tools/call',{name:x.name,arguments:args[x.name]||{}})).body)
  for(const h of hidden)assert(!out.includes(h),x.name+' 泄露 '+h)
 }
 for(const r of (await all.send('resources/list')).body.result.resources){const out=JSON.stringify((await all.send('resources/read',{uri:r.uri})).body);for(const h of hidden)assert(!out.includes(h),r.uri)}
})
test('限流：每分钟超过上限返回 429 并带 Retry-After',async t=>{
 const {base,mint}=await boot(t)
 const {token}=await mint('急性子')
 let last
 for(let i=0;i<61;i++)last=await fetch(base+'/api/v1/tools',{headers:{Authorization:'Bearer '+token}})
 assert.equal(last.status,429);assert(Number(last.headers.get('retry-after'))>0)
 assert.match((await last.json()).error,/调用太频繁/)
})
test('本机版：令牌不需要页面专用头，浏览器会话可以管理连接，别的网站带令牌也进不来',async t=>{
 const {base,key}=await boot(t,{localSeat:true})
 const pass=await enter(base,key)
 const H={Cookie:pass.cookie,'X-Studio-Local':'owner-ui','X-Studio-Space':'demo','Content-Type':'application/json',Origin:base}
 const made=await fetch(base+'/api/v1/gateway/tokens',{method:'POST',headers:H,body:JSON.stringify({name:'桌面版',scope:'read'})})
 assert.equal(made.status,201)
 const {token,setup}=await made.json()
 assert.equal(setup.url,base+'/mcp');assert.match(setup.launcher,/mcp-stdio\.mjs$/)
 assert.equal((await client(base,token).send('tools/list')).status,200)
 assert.equal((await fetch(base+'/api/v1/state',{headers:{Authorization:'Bearer '+token,'X-Studio-Space':'demo'}})).status,403)
 // A page on another site cannot use a token-bearing request either: Origin is checked first.
 assert.equal((await fetch(base+'/mcp',{method:'POST',headers:{Authorization:'Bearer '+token,Origin:'https://evil.example','Content-Type':'application/json'},body:'{}'})).status,403)
})
// stdio: spawn the launcher like an assistant would and talk newline-delimited JSON-RPC.
function stdio(env,args=[]){
 const child=spawn(process.execPath,[launcher,...args],{env:{PATH:process.env.PATH,...env},stdio:['pipe','pipe','pipe']})
 let buf='',err='';const waiting=new Map()
 child.stdout.on('data',b=>{buf+=b;let i;while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i);buf=buf.slice(i+1);if(!line.trim())continue;const m=JSON.parse(line);waiting.get(m.id)?.(m);waiting.delete(m.id)}})
 child.stderr.on('data',b=>{err+=b})
 let id=0
 const send=(method,params,modern=true)=>new Promise(ok=>{const n=++id;waiting.set(n,ok);child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:n,method,params:modern?{...params,_meta:{[PV]:V}}:params})+'\n')})
 const note=method=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',method})+'\n')
 const close=()=>new Promise(ok=>{child.on('close',ok);child.stdin.end()})
 return {send,note,close,stderr:()=>err}
}
test('MCP over stdio：启动器转发到正在运行的工作台，令牌可从文件读，工作台没启动时给出明确错误',async t=>{
 const {base,mint,folder}=await boot(t)
 const {token}=await mint('Codex CLI','propose')
 const io=stdio({STUDIO_TOKEN:token,STUDIO_URL:base+'/mcp'})
 t.after(()=>io.close())
 const disc=await io.send('server/discover',{})
 assert(disc.result.supportedVersions.includes(V))
 const tl=await io.send('tools/list',{})
 assert(tl.result.tools.some(x=>x.name==='get_today'))
 const call=await io.send('tools/call',{name:'get_skill',arguments:{id:'dining'}})
 assert.match(call.result.content[0].text,/餐桌落位与开柜冲突核对/)
 const name=await io.send('tools/call',{name:'search',arguments:{q:'光影庭院 餐厅'}})
 assert.equal(name.result.isError,false)
 const read=await io.send('resources/read',{uri:'studio://skill/dining'})
 assert(read.result.contents[0].text.includes('studio-dining'))
 const pg=await io.send('prompts/get',{name:'daily_brief',arguments:{}})
 assert(pg.result.messages[0].content.text.includes('今天的事'))
 assert.equal((await io.send('foo/bar',{})).error.code,-32601)
 // legacy handshake through the launcher
 const legacy=stdio({STUDIO_TOKEN:token,STUDIO_URL:base+'/mcp'})
 t.after(()=>legacy.close())
 const init=await legacy.send('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'old',version:'1'}},false)
 assert.equal(init.result.protocolVersion,'2025-06-18')
 legacy.note('notifications/initialized')
 assert((await legacy.send('tools/list',{},false)).result.tools.length>10)
 assert.equal((await legacy.send('ping',{},false)).result&&true,true)
 // token from a file
 const file=join(folder,'token.txt');writeFileSync(file,token+'\n',{mode:0o600})
 const viaFile=stdio({STUDIO_URL:base+'/mcp'},['--token-file',file])
 t.after(()=>viaFile.close())
 assert((await viaFile.send('tools/list',{})).result.tools.length>10)
 // wrong token, no token, workbench not running
 const wrong=stdio({STUDIO_TOKEN:'swt_'+'A'.repeat(43),STUDIO_URL:base+'/mcp'})
 const w=await wrong.send('tools/list',{});await wrong.close()
 assert.equal(w.error.code,-32001);assert.match(w.error.message,/不认这个令牌/)
 const none=stdio({STUDIO_URL:base+'/mcp'})
 const n=await none.send('tools/list',{});await none.close()
 assert.match(n.error.message,/没有令牌/);assert.match(none.stderr(),/没有令牌/)
 const closed=createServer();await new Promise(ok=>closed.listen(0,'127.0.0.1',ok));const port=closed.address().port;await new Promise(ok=>closed.close(ok))
 const down=stdio({STUDIO_TOKEN:token,STUDIO_URL:'http://127.0.0.1:'+port+'/mcp'})
 const dn=await down.send('tools/list',{});await down.close()
 assert.equal(dn.error.code,-32000);assert.match(dn.error.message,/工作台没有启动/);assert.match(down.stderr(),/没有启动/)
 const remote=stdio({STUDIO_TOKEN:token,STUDIO_URL:'http://example.com/mcp'})
 const rm=await remote.send('tools/list',{});await remote.close()
 assert.match(rm.error.message,/只能是本机地址/)
})
