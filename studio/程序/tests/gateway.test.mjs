// Capability registry: pure checks of every tool, scopes, paging, size and the 不外发 rule.
import test from 'node:test'
import assert from 'node:assert/strict'
import {tools,listTools,describe,checkArgs,runTool,page,listResources,readResource,prompts,getPrompt,openapi,MAX_TEXT} from '../src/gateway.mjs'
import {headerValue,encodeHeader,createMcp,SUPPORTED} from '../src/mcp.mjs'
import {demoData,change} from '../src/domain.mjs'
const d='2026-12-20'
// Assets marked 禁止复用 in the demo: a5 茶室隔扇节点, a10 光影客厅概念稿, a12 餐厅平面图.
const hiddenText=['茶室隔扇节点','客户专属节点','光影客厅概念稿','本项目内部讨论版','"id":"a5"','"id":"a10"','"id":"a12"']
const ctx=(over={})=>({state:demoData(d),day:d,scopes:['read','propose'],token:{id:'tok_t',name:'测试助手',projects:[]},propose:()=>({added:0,ids:[],msg:'',pending:true}),...over})
const sample={get_today:{},list_projects:{state:'all'},get_project:{id:'p4'},list_people:{},list_work:{},search:{q:'茶室 隔扇 节点'},list_skills:{},get_skill:{id:'dining'},match_skills:{question:'餐桌和柜门会不会冲突'},list_assets:{},get_asset:{id:'a0'},get_memory:{},list_inbox:{status:'all'},get_context_pack:{scope:'project',id:'p4'},run_check:{tool:'模型尺度',inputs:{actual:2000,scene:200,tolerance:5}},draft_message:{ref:'task:t0'},get_attachment_image:{ref:'work:none'},propose:{items:[{kind:'memory',payload:{text:'报价单一律发 PDF'}}]},withdraw_proposal:{ids:['nope']},get_work:{ref:'task:t2'},get_work_pack:{ref:'task:t2'},get_skill_file:{id:'dining',path:'references/check.md'},get_asset_file:{id:'a1'},get_queue:{},take_job:{id:'brief:2026-12-20'},finish_job:{id:'brief:2026-12-20',result:{text:'x'}}}
const SCOPES=['read','propose','vision','files','process']
test('注册表：每个工具都有中文说明、入参结构和范围，顺序稳定',()=>{
 assert.deepEqual(tools.map(t=>t.name),Object.keys(sample))
 for(const t of tools){
  assert(/[\u4e00-\u9fff]/.test(t.description)&&t.title,t.name)
  assert.equal(t.inputSchema.type,'object',t.name)
  assert(SCOPES.includes(t.scope),t.name)
  const x=describe(t)
  assert.equal(x.annotations.readOnlyHint,['read','vision','files'].includes(t.scope),t.name)
  assert.equal(x.annotations.destructiveHint,false)
 }
 assert.deepEqual(listTools(['read']).map(t=>t.name).includes('propose'),false)
 // Scope matrix: what each kind of connection sees (SPEC2 3.2, 3.4).
 const by=sc=>listTools(sc).map(t=>t.name)
 const matrix=[
  [['read'],['get_work','get_work_pack','get_skill_file'],['propose','withdraw_proposal','get_queue','take_job','finish_job','get_asset_file','get_attachment_image']],
  [['read','propose'],['propose','withdraw_proposal'],['get_queue','take_job','finish_job','get_asset_file']],
  [['read','propose','process'],['get_queue','take_job','finish_job','propose'],['get_asset_file','get_attachment_image']],
  [['read','files'],['get_asset_file'],['propose','get_queue']],
  [['read','vision'],['get_attachment_image'],['get_asset_file','propose']]
 ]
 for(const [sc,yes,no] of matrix){for(const n of yes)assert(by(sc).includes(n),sc+' 应有 '+n);for(const n of no)assert(!by(sc).includes(n),sc+' 不应有 '+n)}
 assert.deepEqual(listTools(SCOPES).length,tools.length)
 // A model that never saw the docs can write every kind from the description alone: each kind has an example payload.
 // The description lists each kind's fields; the examples live once, in the payload's description (some clients cut
 // long tool descriptions, M5; blind test F8: not repeated twice).
 const propose=tools.find(t=>t.name==='propose'),pd=propose.inputSchema.properties.items.items.properties.payload.description
 for(const k of propose.inputSchema.properties.items.items.properties.kind.enum){assert(propose.description.includes(k+' {'),'说明里没有 '+k);assert(new RegExp('- '+k+'：[^\\n]*例：\\{').test(pd),'payload 说明里 '+k+' 没有例子')}
 assert(propose.description.length<1600,'propose 说明太长：'+propose.description.length)
 assert(!propose.description.includes('例：{'))
 for(const k of ['review','update','mark','result','skill-use','case'])assert(propose.inputSchema.properties.items.items.properties.kind.enum.includes(k))
})
test('每个工具都能跑通，结果有大小上限，不外发资料一条都不出现',()=>{
 for(const t of tools.filter(t=>['read','propose'].includes(t.scope))){
  const r=runTool(t.name,sample[t.name],ctx())
  assert(r.ok,t.name+'：'+r.text)
  assert(r.size>0&&r.size<=MAX_TEXT,t.name)
  const all=r.text+JSON.stringify(r.data)
  for(const x of hiddenText)assert(!all.includes(x),t.name+' 泄露 '+x)
 }
 const assets=runTool('list_assets',{limit:50},ctx()).data
 assert.equal(assets.total,demoData(d).assets.filter(a=>a.rights!=='禁止复用').length)
 assert(assets.items.every(a=>!('body' in a)&&!('path' in a)),'资料只给元数据')
})
test('今天的事与首页同一口径',async()=>{
 const {Dispatch}=await import('../src/dispatch.mjs')
 const s=demoData(d),home=Dispatch.home(s,d)
 const r=runTool('get_today',{},ctx({state:s})).data
 assert.deepEqual({...r.counts,late:home.counts.late},home.counts)
 const rows=[...r.sections.review,...r.sections.blocked,...r.sections.decide,...r.owed]
 assert.equal(r.counts.late,rows.filter(x=>x.late).length)
 for(const x of rows)assert.equal(x.late,!!(x.due&&x.due<d),x.ref)
 // Every number is explained in the description, and the boss has one name.
 const desc=tools.find(t=>t.name==='get_today').description
 for(const k of Object.keys(r.counts))assert(desc.includes(k+' '),'没有说明 counts.'+k)
 assert(!JSON.stringify(r).includes('我自己')&&!JSON.stringify(r).includes('老板本人'))
 assert.deepEqual(r.sections.review.map(x=>x.ref),home.sections.review.map(x=>x.ref))
})
test('范围、参数与错误：只读连接不能提议，错误不抛出',()=>{
 const cases=[
  ['propose',sample.propose,{scopes:['read']},'scope',/只能看/],
  ['nope',{},{},'unknown',/没有这个工具/],
  ['get_project',{},{},'args',/缺少参数 id/],
  ['get_project',{id:'p0',x:1},{},'args',/不认识的参数 x/],
  ['list_projects',{state:'old'},{},'args',/只能是/],
  ['list_projects',{limit:500},{},'args',/超出范围/],
  ['get_project',{id:5},{},'args',/类型不对/],
  ['get_project',{id:'p9'},{},'failed',/没找到这个项目/],
  ['get_skill',{id:'zzz'},{},'failed',/没找到这条做法/],
  ['run_check',{tool:'餐区净距',inputs:{gap:'abc'}},{},'failed',/gap（桌边至柜体闭合面的实测距离）要写纯数字/],
  ['draft_message',{ref:'task:t7'},{},'failed',/老板自己的事/],
  ['draft_message',{ref:'x'},{},'failed',/task:<id>/],
  ['get_project',{id:'p0'},{token:{id:'t',name:'x',projects:['p1']}},'failed',/没找到这个项目/],
  ['propose',{items:[{kind:'task',payload:{body:'x',project:'p0'}}]},{token:{id:'t',name:'x',projects:['p1']}},'failed',/限定项目/]
 ]
 for(const [name,args,over,code,re] of cases){
  const r=runTool(name,args,ctx(over))
  assert.equal(r.ok,false,name);assert.equal(r.code,code,name+' '+r.text);assert.match(r.text,re)
 }
 assert.equal(checkArgs({type:'object',properties:{}},[]),'参数要是一个对象')
})
test('限定项目的连接只看到自己的项目',()=>{
 const c=ctx({token:{id:'t',name:'x',projects:['p1']}})
 assert.deepEqual(runTool('list_projects',{state:'all'},c).data.items.map(p=>p.id),['p1'])
 assert(runTool('list_work',{},c).data.items.every(r=>r.projectId==='p1'))
 assert(runTool('list_assets',{},c).data.items.every(a=>a.project==='p1'))
 const today=runTool('get_today',{},c).data
 assert.equal(today.counts.title,today.sections.review.length+today.sections.blocked.length+today.sections.decide.length)
})
test('分页：limit 与 cursor',()=>{
 const items=Array.from({length:45},(_,i)=>i)
 const cases=[[{},20,'20'],[{limit:10},10,'10'],[{limit:50},45,null],[{cursor:'40'},5,null],[{cursor:'x'},20,'20'],[{limit:0},1,'1']]
 for(const [args,n,next] of cases){const r=page(items,args);assert.equal(r.items.length,n,JSON.stringify(args));assert.equal(r.next,next);assert.equal(r.total,45)}
})
test('提议只交给 inbox-add，业务数据不变',()=>{
 const s=demoData(d)
 let seen=null
 let next=null
 const r=runTool('propose',{items:[{kind:'task',payload:{body:'灰鲸明天交餐厅立面'},quote:'明天交立面',confidence:0.9}]},ctx({state:s,propose:items=>{seen=items;next=change(s,{type:'inbox-add',items},d,'x1','外部助手 · 测试助手');return {ids:next.inbox.map(x=>x.id),msg:next.changes[0].msg,pending:true}}}))
 assert(r.ok)
 assert.deepEqual(seen[0].source,{kind:'agent',name:'测试助手',ref:''})
 assert.deepEqual(r.data.added.map(x=>x.index),[0]);assert.equal(r.data.added[0].id,next.inbox[0].id);assert(r.data.added[0].what)
 assert.equal(next.inbox.length,1);assert.equal(next.inbox[0].status,'open');assert.equal(next.inbox[0].via,'外部助手 · 测试助手')
 for(const k of ['tasks','projects','assets','people','notes','memory'])assert.deepEqual(next[k],s[k],k)
 assert.throws(()=>change(next,{type:'inbox-accept',id:next.inbox[0].id},d,'x2','外部助手 · 测试助手'),/老板本人确认/)
})
test('资源与提示词',()=>{
 const s=demoData(d)
 const res=listResources(s,{token:{projects:[]}})
 assert(res.some(r=>r.uri==='studio://skill/dining')&&res.some(r=>r.uri==='studio://memory'))
 for(const r of res){const text=readResource(s,r.uri,{token:{projects:[]}});assert(typeof text==='string'&&text.length>10,r.uri);for(const x of hiddenText)assert(!text.includes(x))}
 assert.equal(readResource(s,'studio://skill/none',{token:{projects:[]}}),null)
 assert.equal(readResource(s,'file:///etc/passwd',{token:{projects:[]}}),null)
 assert.deepEqual(prompts.map(p=>p.name),['daily_brief','review_helper','dispatch_draft','daily_routine'])
 const routine=getPrompt(s,'daily_routine',{},{day:d,token:{projects:[]},scopes:['read','propose','process']}).messages[0].content.text
 for(const w of ['get_queue','take_job','finish_job','待确认'])assert(routine.includes(w),w)
 assert.match(getPrompt(s,'daily_routine',{},{day:d,token:{projects:[]},scopes:['read']}).messages[0].content.text,/可以替我整理/)
 for(const [name,args] of [['daily_brief',{}],['review_helper',{ref:'task:t2'}],['dispatch_draft',{request:'让橙鹿下周三前把面料样卡收齐',person:'橙鹿'}]]){
  const p=getPrompt(s,name,args,{day:d,token:{projects:[]}})
  assert.equal(p.messages[0].role,'user');assert(p.messages[0].content.text.includes('规矩'),name)
 }
 assert.throws(()=>getPrompt(s,'review_helper',{},{day:d,token:{}}),/请写要验收的事/)
 assert.equal(getPrompt(s,'nope',{},{day:d,token:{}}),null)
})
test('OpenAPI 描述从同一份注册表生成，只读连接看不到提议',()=>{
 const full=openapi('http://127.0.0.1:4179'),read=openapi('http://127.0.0.1:4179',['read'])
 assert.equal(full.openapi,'3.1.0')
 assert(full.paths['/api/v1/tools/propose']&&!read.paths['/api/v1/tools/propose'])
 assert.equal(Object.keys(full.paths).length,listTools(['read','propose']).length+1)
 assert(openapi('http://127.0.0.1:4179',['read','files']).paths['/api/v1/asset-files/{id}']&&!full.paths['/api/v1/asset-files/{id}'])
 assert(!full.paths['/api/v1/tools/get_attachment_image']&&openapi('http://127.0.0.1:4179',['read','vision']).paths['/api/v1/tools/get_attachment_image'])
 assert.deepEqual(full.paths['/api/v1/tools/get_project'].post.requestBody.content['application/json'].schema,tools.find(t=>t.name==='get_project').inputSchema)
})
test('MCP 头部取值编码与解码',()=>{
 const cases=[['get_today','get_today'],['studio://skill/dining','studio://skill/dining'],['Hello, 世界','=?base64?SGVsbG8sIOS4lueVjA==?='],[' padded ','=?base64?IHBhZGRlZCA=?='],['line1\nline2','=?base64?bGluZTEKbGluZTI=?='],['=?base64?literal?=','=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?=']]
 for(const [raw,enc] of cases){assert.equal(encodeHeader(raw),enc);assert.equal(headerValue(enc),raw)}
 assert.equal(headerValue(undefined),undefined)
})
test('MCP 消息处理：两代协议、错误码与通知',async()=>{
 const mcp=createMcp({serverInfo:{name:'t',version:'1'},tools:()=>[{name:'a'}],call:async(c,name)=>name==='a'?{ok:true,data:{x:1},text:'ok'}:{ok:false,code:'unknown',text:''},resources:()=>[],read:()=>null,prompts:()=>[],prompt:()=>null})
 const V='2026-07-28',meta={_meta:{'io.modelcontextprotocol/protocolVersion':V}}
 const H=(m,extra={})=>({'mcp-protocol-version':V,'mcp-method':m,...extra})
 const cases=[
  [{jsonrpc:'2.0',id:1,method:'tools/list',params:meta},H('tools/list'),200,r=>r.result.resultType==='complete'&&r.result.ttlMs>0&&r.result.cacheScope==='private'&&r.result._meta['io.modelcontextprotocol/serverInfo'].name==='t'],
  [{jsonrpc:'2.0',id:2,method:'tools/list',params:meta},{'mcp-method':'tools/list'},400,r=>r.error.code===-32020],
  [{jsonrpc:'2.0',id:3,method:'tools/list',params:meta},H('tools/call'),400,r=>r.error.code===-32020],
  [{jsonrpc:'2.0',id:4,method:'tools/call',params:{...meta,name:'a'}},H('tools/call'),400,r=>r.error.code===-32020],
  [{jsonrpc:'2.0',id:5,method:'tools/call',params:{...meta,name:'a'}},H('tools/call',{'mcp-name':'a'}),200,r=>r.result.structuredContent.x===1&&r.result.isError===false],
  [{jsonrpc:'2.0',id:6,method:'tools/call',params:{...meta,name:'b'}},H('tools/call',{'mcp-name':'b'}),200,r=>r.error.code===-32602],
  [{jsonrpc:'2.0',id:7,method:'tools/list',params:{_meta:{'io.modelcontextprotocol/protocolVersion':'1900-01-01'}}},{'mcp-protocol-version':'1900-01-01','mcp-method':'tools/list'},400,r=>r.error.code===-32022&&r.error.data.supported.includes(V)&&r.error.data.requested==='1900-01-01'],
  [{jsonrpc:'2.0',id:8,method:'nope/x',params:meta},H('nope/x'),404,r=>r.error.code===-32601],
  [{jsonrpc:'2.0',id:9,method:'resources/read',params:{...meta,uri:'studio://x'}},H('resources/read',{'mcp-name':'studio://x'}),200,r=>r.error.code===-32602],
  [{jsonrpc:'2.0',id:10,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'c',version:'1'}}},{},200,r=>r.result.protocolVersion==='2025-06-18'&&r.result.serverInfo.name==='t'],
  [{jsonrpc:'2.0',id:11,method:'initialize',params:{protocolVersion:'2099-01-01'}},{},200,r=>r.result.protocolVersion==='2025-11-25'],
  [{jsonrpc:'2.0',id:12,method:'ping'},{'mcp-protocol-version':'2025-11-25'},200,r=>JSON.stringify(r.result)==='{}'],
  [{jsonrpc:'2.0',id:13,method:'resources/read',params:{uri:'studio://x'}},{'mcp-protocol-version':'2025-11-25'},200,r=>r.error.code===-32002],
  [{jsonrpc:'2.0',id:14,method:'tools/list'},{'mcp-protocol-version':'2024-01-01'},400,r=>r.error.code===-32022],
  [{jsonrpc:'2.0',id:15,method:'nope'},{},200,r=>r.error.code===-32601],
  [{jsonrpc:'2.0',method:'notifications/initialized'},{},202,r=>r===null],
  // Batches (M1): received for 2025-03-26 / 2024-11-05 and requests without a version header; refused from 2025-06-18 on.
  [[{jsonrpc:'2.0',id:1,method:'ping'}],{},200,r=>Array.isArray(r)&&r.length===1&&r[0].id===1&&JSON.stringify(r[0].result)==='{}'],
  [[{jsonrpc:'2.0',id:1,method:'ping'},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'nope'}],{'mcp-protocol-version':'2025-03-26'},200,r=>r.length===2&&r[1].error.code===-32601],
  [[{jsonrpc:'2.0',method:'notifications/initialized'}],{'mcp-protocol-version':'2024-11-05'},202,r=>r===null],
  [[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26'}}],{},200,r=>r[0].error.code===-32600],
  [[],{},400,r=>r.error.code===-32600],
  [[{jsonrpc:'2.0',id:1,method:'ping'}],{'mcp-protocol-version':'2025-06-18'},400,r=>r.error.code===-32600],
  [[{jsonrpc:'2.0',id:1,method:'ping'}],{'mcp-protocol-version':'2025-11-25'},400,r=>r.error.code===-32600],
  // Invalid cursors (M2): -32602; lists in one page take no cursor at all.
  [{jsonrpc:'2.0',id:21,method:'tools/list',params:{cursor:'abc'}},{},200,r=>r.error.code===-32602],
  [{jsonrpc:'2.0',id:22,method:'prompts/list',params:{cursor:'1'}},{},200,r=>r.error.code===-32602],
  [{jsonrpc:'2.0',id:23,method:'resources/list',params:{cursor:'zzz'}},{},200,r=>r.error.code===-32602],
  [{jsonrpc:'2.0',id:24,method:'resources/list',params:{cursor:'100'}},{},200,r=>r.error.code===-32602],
  [{jsonrpc:'2.0',id:25,method:'resources/templates/list',params:{cursor:'x'}},{},200,r=>r.error.code===-32602],
  [{jsonrpc:'2.0',id:26,method:'resources/list',params:{}},{},200,r=>Array.isArray(r.result.resources)],
  [{jsonrpc:'1.0',id:1,method:'ping'},{},400,r=>r.error.code===-32600],
  [{jsonrpc:'2.0',id:1,result:{}},{},400,r=>r.error.code===-32600],
  [{jsonrpc:'2.0',id:16,method:'server/discover',params:meta},H('server/discover'),200,r=>r.result.supportedVersions.join()===SUPPORTED.join()&&r.result.capabilities.tools]
 ]
 for(const [msg,headers,status,check] of cases){
  const r=await mcp.handle({},msg,headers)
  assert.equal(r.status,status,JSON.stringify(msg));assert(check(r.body),JSON.stringify(r.body))
 }
 assert.equal((await mcp.http({},'{bad',{})).body.error.code,-32700)
})
