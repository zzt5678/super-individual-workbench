// 「连接我的 AI」section: registers with Settings when present, stays silent otherwise, escapes text.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {demoData} from '../src/domain.mjs'
import {ContextPack} from '../src/context-pack.mjs'
const code=readFileSync(new URL('../src/connect-ui.js',import.meta.url),'utf8')
const h=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
function load(extra){
 const el={innerHTML:''}
 const ctx={h,ContextPack,s:demoData('2026-12-20'),d:'2026-12-20',served:true,showcase:false,setTimeout:(f)=>f(),console,
  document:{getElementById:id=>id==='gwConnect'?el:id==='gwName'?{value:'我的 Claude'}:id==='gwScope'?{value:'propose'}:id==='gwProject'?{value:'p0'}:null,addEventListener(){}},...extra}
 vm.createContext(ctx)
 vm.runInContext(code+'\n;globalThis.ConnectUI=ConnectUI',ctx)
 return {ctx,el}
}
test('没有设置模块时不报错；有时注册 id 为 connect 的分区',async()=>{
 assert.doesNotThrow(()=>load({}))
 const got=[]
 const {ctx}=load({Settings:{register:x=>got.push(x)}})
 assert.equal(got.length,1);assert.equal(got[0].id,'connect');assert.equal(got[0].title,'连接我的 AI')
 assert.doesNotThrow(()=>load({Settings:{register(){throw Error('boom')}}}))
 assert.doesNotThrow(()=>load({Settings:null}))
 assert.match(ctx.ConnectUI.section(),/^<div id="gwConnect"/)
})
test('列表与接入说明里的文字都经过转义，命令可以直接复制',async()=>{
 const evil='<img src=x onerror=alert(1)>'
 const calls=[]
 const api=async(path,body)=>(calls.push([path,body]),body)?{token:'swt_'+'a'.repeat(43),item:{id:'tok_1',name:evil,scope:'propose',projects:[],space:'demo'},items:[{id:'tok_1',name:evil,scope:'propose',projects:['p0'],space:'demo',lastUsedAt:'',disabled:false,calls:3}],recent:[{at:new Date().toISOString(),name:evil,tool:'get_today',size:120,ok:true}],setup:{url:'http://127.0.0.1:4179/mcp',node:"/Users/o'neil/node",launcher:'/Applications/设计所 工作台/程序/src/mcp-stdio.mjs'}}:{items:[],recent:[],setup:{}}
 const {ctx,el}=load({api})
 await ctx.ConnectUI.load()
 assert(el.innerHTML.includes('还没有连接'))
 const guides=ctx.ConnectUI.guides('swt_x',{url:'http://127.0.0.1:4179/mcp',node:"/Users/o'neil/node",launcher:'/A B/mcp-stdio.mjs'})
 assert.deepEqual(JSON.parse(JSON.stringify(guides.map(g=>g[0]))),['Claude Code','Claude 桌面版','Codex CLI','其他 AI 工具'])
 assert.equal(guides[0][2],"claude mcp add --transport http studio-workbench 'http://127.0.0.1:4179/mcp' --header 'Authorization: Bearer swt_x'")
 assert.equal(guides[2][2],"codex mcp add studio-workbench --env 'STUDIO_TOKEN=swt_x' -- '/Users/o'\\''neil/node' '/A B/mcp-stdio.mjs' --url 'http://127.0.0.1:4179/mcp'")
 const conf=JSON.parse(guides[1][2])
 assert.deepEqual(conf.mcpServers['studio-workbench'],{command:"/Users/o'neil/node",args:['/A B/mcp-stdio.mjs','--url','http://127.0.0.1:4179/mcp'],env:{STUDIO_TOKEN:'swt_x'}})
 await ctx.ConnectUI.act('create',{dataset:{}})
 assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))),['gateway/tokens',{name:'我的 Claude',scope:'propose',projects:['p0'],vision:false}])
 const html=el.innerHTML
 assert(!html.includes('<img')&&html.includes('&lt;img'),'名字被转义')
 assert(html.includes('只显示这一次')&&html.includes('swt_'+'a'.repeat(43)))
 assert(html.includes("&#39;/Users/o&#39;\\&#39;&#39;neil/node&#39;"),'路径里的单引号先按命令行规则处理，再转义')
 await ctx.ConnectUI.act('hide',{dataset:{}})
 const plain=ctx.ConnectUI.inner()
 assert(plain.includes('已连接的助手')&&!plain.includes('<img'))
 assert(!/token|JSON|台账|rev/i.test(plain.replace(/<[^>]+>/g,'')),'界面不出现技术词')
})
test('不是本机版时只给「复制给 AI」和经验包',()=>{
 const {ctx}=load({served:false})
 const html=ctx.ConnectUI.inner()
 assert(html.includes('复制给 AI')&&html.includes('下载经验包')&&!html.includes('创建连接'))
})

test('连接未读回时不报零；旧版本留下的专用连接说清已经不能用，只剩删除；最近的调用默认折叠',async()=>{
 const {ctx}=load({api:async()=>({items:[{name:'纯交接',scope:'handoff',space:'private',projects:[],id:'tok_test',calls:1}],recent:[{name:'纯交接',tool:'get_queue',ok:true}],setup:{}})})
 assert.match(ctx.ConnectUI.inner(),/正在读取连接/);assert.doesNotMatch(ctx.ConnectUI.inner(),/还没有连接/)
 await ctx.ConnectUI.load()
 const html=ctx.ConnectUI.inner()
 assert.match(html,/已经不能用/);assert.doesNotMatch(html,/data-gw="level"/)
 assert.match(html,/class="setSection gwQuick"/)
 assert.match(html,/<details><summary>最近的调用/)

 // Work that waits for the connected AI is one row with a way in; without a connection there is no such row.
 const my=n=>({connected:()=>n>0,count:()=>n,SAY:'处理工作台',queue:async()=>null})
 const has=load({MyAI:my(2)}).ctx.ConnectUI.inner();assert.match(has,/有 2 件事在等你的 AI/);assert.match(has,/data-my="list"/)
 assert.doesNotMatch(load({MyAI:my(0)}).ctx.ConnectUI.inner(),/在等你的 AI/)
})

test('已有的连接能改级别；改成直接办事要先说清楚，不同意就不改；专用连接不给改',async()=>{
 const calls=[],asked=[];let yes=false
 const items=[{id:'tok_1',name:'我的 Claude',scope:'propose',projects:[],space:'private',lastUsedAt:'',calls:0},{id:'tok_2',name:'纯交接',scope:'handoff',projects:[],space:'private',lastUsedAt:'',calls:0},{id:'tok_3',name:'单项目',scope:'read',projects:['p0'],space:'private',lastUsedAt:'',calls:0}]
 const {ctx}=load({askSure:async t=>{asked.push(t);return yes},api:async(p,b)=>{calls.push([p,b]);return {items,recent:[{name:'我的 Claude',tool:'query_ledger',title:'查台账',ok:true,at:new Date().toISOString()}],setup:{}}}})
 await ctx.ConnectUI.load();const html=ctx.ConnectUI.inner()
 assert.equal(html.match(/data-gw="level"/g).length,2);assert.equal(html.match(/<option value="direct"/g).length,1);assert.match(html,/查台账/)
 const el={value:'direct',dataset:{id:'tok_1'}},before=calls.length
 await ctx.ConnectUI.act('level',el);assert.equal(calls.length,before);assert.match(asked[0],/整个公司的数据/)
 yes=true;await ctx.ConnectUI.act('level',el);assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))),['gateway/tokens/tok_1/flags',{scope:'direct'}])
})
