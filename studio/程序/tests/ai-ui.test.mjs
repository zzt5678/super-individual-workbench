// The page side of the platform AI: offline pages say no, results are escaped drafts, consent is asked once.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../src/ai-ui.js',import.meta.url),'utf8')
function load({served=true,showcase=false,fetch=async()=>{throw Error('no fetch')},confirm=()=>true,Settings,document}={}){
 return new Function('served','showcase','fetch','askSure','Settings','localSeat','token','space','document',source+'\nreturn Assistant')(served,showcase,fetch,async t=>confirm(t),Settings,true,'','demo',document)
}
const reply=(status,v)=>({ok:status<300,status,json:async()=>v})
test('离线演示页和公开演示页没有服务端：available 为假，调用给出人话',async()=>{
 for(const opts of [{served:false},{served:true,showcase:true}]){
  const A=load(opts)
  assert.equal(A.available(),false)
  await assert.rejects(A.parse('明天交平面'),/没有连着工作台/)
 }
 assert.match(load().hint('review'),/^接上 AI 后/)
 assert.match(load().hint('unknown'),/^接上 AI 后/)
})
test('第一次发往外部地址先问一次，同意后记下再发；不同意就什么都不发',async()=>{
 const calls=[]
 let consented=false
 const fetch=async(url,init)=>{
  calls.push([url,init.method,init.headers,init.body&&JSON.parse(init.body)])
  if(url.endsWith('ai/consent')){consented=true;return reply(200,{consents:[]})}
  if(!consented)return reply(409,{error:'第一次把内容发到 model.example.invalid 之前，需要你在电脑上同意一次',code:'consent',needConsent:{host:'model.example.invalid',model:'在线模型'}})
  return reply(200,{purpose:'parse',text:'出平面',data:{route:'task',owner:'u1',due:'2026-12-23',title:'出平面'},model:'在线模型 · studio-chat'})
 }
 let asked=''
 const A=load({fetch,confirm:t=>{asked=t;return true}})
 const r=await A.parse('让橙鹿周三出平面')
 assert.equal(r.owner,'u1');assert.equal(r.draft,true);assert.match(asked,/model\.example\.invalid/)
 assert.deepEqual(calls.map(c=>c[0]),['/api/v1/ai/run','/api/v1/ai/consent','/api/v1/ai/run'])
 assert.deepEqual(calls[1][3],{host:'model.example.invalid',allow:true})
 assert.equal(calls[0][2]['X-Studio-Local'],'owner-ui');assert.equal(calls[0][2]['X-Studio-Space'],'demo')
 consented=false;calls.length=0
 const B=load({fetch,confirm:()=>false})
 await assert.rejects(B.parse('x'),/已取消，没有发送任何内容/)
 assert.equal(calls.length,1)
})
test('长聊天记录分批提取，带进度，可以中途停下',async()=>{
 const sent=[]
 const fetch=async(url,init)=>{const v=JSON.parse(init.body);sent.push(v);return reply(200,{text:'找到 1 条可以确认的事，1 条信息不全没采用',data:[{kind:'task',payload:{body:'批'+sent.length},source:{kind:'ai',name:'平台 AI',ref:v.input.source.ref}}]})}
 const A=load({fetch})
 const text=Array.from({length:30},(_,i)=>'第'+i+'行 '+'字'.repeat(80)).join('\n')
 const progress=[]
 const items=await A.extract(text,{chunk:1000,source:{name:'设计组群',ref:'f1'},mask:true,onProgress:p=>progress.push(p.done+'/'+p.total)})
 assert(sent.length>1);assert.equal(items.length,sent.length);assert.equal(items.dropped,sent.length)
 assert.equal(sent[0].input.source.ref,'f1#1');assert.equal(sent[0].mask,true)
 assert(sent.every(v=>v.input.text.length<=1000))
 assert.equal(progress.at(-1),sent.length+'/'+sent.length)
 const stop=new AbortController();stop.abort()
 assert.deepEqual([...await A.extract(text,{chunk:1000,signal:stop.signal})],[])
 assert.deepEqual(A.chunks('a\nb\nc',3),['a\nb','c'])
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
test('有 Settings 时注册「AI」分区；没有时不报错',async()=>{
 const page={addEventListener(){},querySelectorAll:()=>[],body:null}
 assert.doesNotThrow(()=>load({Settings:undefined,document:page}))
 const got=[]
 load({Settings:{register:x=>got.push(x)},document:page})
 await new Promise(r=>setTimeout(r,5))
 assert.equal(got.length,1);assert.equal(got[0].id,'ai');assert.equal(got[0].title,'AI')
 assert.equal(got[0].order,20)
 // Inside the settings page the block keeps its filled content across redraws and has no second heading.
 assert.match(got[0].render(),/data-ai-settings data-keep="ai-settings"/);assert.doesNotMatch(got[0].render(),/<h2>|<section/)
})
