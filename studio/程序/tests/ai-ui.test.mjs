// The page side of the assistant's short jobs: offline pages say no, results are escaped drafts, there is nothing to set.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../src/ai-ui.js',import.meta.url),'utf8')
function load({served=true,showcase=false,fetch=async()=>{throw Error('no fetch')},Settings,document}={}){
 return new Function('served','showcase','fetch','Settings','localSeat','token','space','document',source+'\nreturn Assistant')(served,showcase,fetch,Settings,true,'','demo',document)
}
const reply=(status,v)=>({ok:status<300,status,json:async()=>v})
test('离线演示页和公开演示页没有服务端：available 为假，调用给出人话',async()=>{
 for(const opts of [{served:false},{served:true,showcase:true}]){
  const A=load(opts)
  assert.equal(A.available(),false);assert.equal(A.mode(),'')
  await assert.rejects(A.parse('明天交平面'),/没有连着工作台/)
 }
 assert.match(load().hint('review'),/^助手开通后/);assert.match(load().hint('unknown'),/^助手开通后/)
})
test('助手开通了就直接能用：不选方式、不再问一次；没开通时把服务端说的原因摆出来，按钮指到设置里的助手',async()=>{
 const calls=[],opened=[]
 let ready=true
 const fetch=async(url,init)=>{
  calls.push([url,init.method,init.headers,init.body&&JSON.parse(init.body)])
  if(url.endsWith('ai/status'))return reply(200,{available:ready,state:ready?'ready':'unset',mode:ready?'builtin':'off',by:'助手'})
  if(!ready)return reply(409,{error:'助手还没有激活。把激活码填进「设置 → 助手」，这一步就能自动做',code:'none'})
  return reply(200,{purpose:'parse',text:'出平面',data:{route:'task',owner:'u1',due:'2026-12-23',title:'出平面'},model:'助手'})
 }
 const A=load({fetch,Settings:{open:id=>opened.push(id),register(){throw Error('不该再有自己的设置分区')}}})
 await A.ready();assert.equal(A.available(),true);assert.equal(A.mode(),'builtin')
 const r=await A.parse('让橙鹿周三出平面')
 assert.equal(r.owner,'u1');assert.equal(r.draft,true);assert.equal(r.by,'助手')
 assert.deepEqual(calls.map(c=>c[0]),['/api/v1/ai/status','/api/v1/ai/run'])
 assert.equal(calls[1][2]['X-Studio-Local'],'owner-ui');assert.equal(calls[1][2]['X-Studio-Space'],'demo');assert.deepEqual(calls[1][3],{purpose:'parse',input:'让橙鹿周三出平面'})
 ready=false;await A.refresh();assert.equal(A.available(),false)
 await assert.rejects(A.ask('进度'),e=>e.code==='none'&&/设置 → 助手/.test(e.message))
 A.openSettings();assert.deepEqual(opened,['assistant'])
})
test('结果都标成草稿，插进页面的文字全部转义',()=>{
 const A=load()
 const evil='<img src=x onerror=alert(1)>'
 const html=A._render({data:{verdict:'return',checks:[{item:evil,status:'missing',note:evil}],reasons:[evil],draft:evil},hints:[{title:evil}],model:evil,images:2,ms:1500})
 assert(html.includes(A.DRAFT));assert(!html.includes('<img'));assert(html.includes('&lt;img'))
 assert.match(html,/建议退回/);assert.match(html,/看了 2 张图/)
 const ans=A._answer({answer:evil,refs:[{ref:'task:t1',title:evil}]})
 assert(ans.includes(A.DRAFT));assert(!ans.includes('<img'))
})
