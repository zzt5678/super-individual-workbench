// 设置里的「助手装的程序」：没有这项功能就不出现；名字里的网页代码只当文字；收起来先说清楚文件夹去了哪里；
// 配对的手机只能看。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../src/settings.js',import.meta.url),'utf8')
const h=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const tick=()=>new Promise(r=>setTimeout(r,5))
const shop=()=>[{id:'ws_booking1',name:'预约小站',goal:'收预约',dir:'/Users/chen/StudioApps/work/booking',services:[{name:'web',url:'http://127.0.0.1:4300/',state:'running',keep:true},{name:'提醒 <b>短信</b>:"每小时"',url:'',state:'failed',keep:false}]}]

function page({items=shop(),missing=false,host='127.0.0.1',seat=true,sure=true,isolated=true}={}){
 const posts=[],seen={notices:[],asked:[],chat:[],chatApps:0,sheets:[]};let list=items,fail=null,hold=null
 const api=async(path,o={})=>{
  if(path!=='brain/workshops')return {}
  if(missing)throw Object.assign(Error('这个版本没有这项功能'),{status:404})
  if(o.method==='POST'){
   posts.push(o.body);if(hold)await hold;if(fail)throw fail
   const w=list.find(x=>x.id===o.body.id),x=w.services.find(y=>y.name===o.body.name)
   if(o.body.op==='stop')x.state='stopped';if(o.body.op==='start')x.state='running';if(o.body.op==='keep')x.keep=o.body.on;if(o.body.op==='archive')list=list.filter(y=>y!==w)
   return {items:structuredClone(list),...(o.body.op==='log'?{log:'<script>alert(1)</script>'}:{})}
  }
  return {facts:{os:'macOS',isolated},items:structuredClone(list)}
 }
 const given={h,b:(l,a,cls='',i='',more='')=>'<button data-act="'+h(a)+'" class="'+cls+'" '+more+'>'+h(l)+'</button>',ic:()=>'',head:t=>'<h1>'+t+'</h1>',hint:t=>'<p>'+h(t)+'</p>',ensure:(ok,m)=>{if(!ok)throw Error(m)},
  api,served:true,showcase:false,space:'private',s:{company:{}},d:'2026-12-26',view:11,localSeat:seat,location:{hostname:host,search:'',href:'x'},history:{state:null,replaceState(){}},
  window:{addEventListener(){},scrollTo(){}},matchMedia:()=>({matches:false}),document:{addEventListener(){},getElementById:()=>null,querySelector:()=>null,documentElement:{style:{},dataset:{}}},setTimeout:()=>0,clearTimeout(){},
  errorText:e=>e.message,notice:t=>seen.notices.push(t),draw(){},askSure:async(...a)=>{seen.asked.push(a);return sure},openSheet:(html,o)=>seen.sheets.push([html,o.title]),BossChat:{open:o=>seen.chat.push(o),apps:()=>seen.chatApps++}}
 const {Settings,setData}=new Function(...Object.keys(given),source+'\nreturn {Settings,setData}')(...Object.values(given))
 const ctx={served:true,showcase:false,offline:false,localSeat:seat},sec=Settings.get('apps')
 return {Settings,setData,sec,posts,seen,html:()=>sec.render({},ctx),load:()=>sec.load(ctx),act:a=>Settings.act('set:apps:'+a,{dataset:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},removeAttribute(){}}),fail:e=>{fail=e},hold:p=>{hold=p},shown:()=>Settings.groups().map(g=>g.title)}
}
const acts=html=>[...html.matchAll(/data-act="set:apps:([a-z]+)/g)].map(m=>m[1])

test('在定时任务和我的设备之间；服务器没有这项功能时整组不出现，也不报错',async()=>{
 const p=page();await p.load();const g=p.shown(),at=g.indexOf('助手装的程序')
 assert.deepEqual(g.slice(at-1,at+2),['定时任务','助手装的程序','我的设备'])
 const old=page({missing:true});await old.load();assert(!old.shown().includes('助手装的程序'));assert(!old.setData.apps.error)
})

test('列出名字、用处、状态和按钮；名字里的网页代码只当文字',async()=>{
 const p=page();await p.load();const html=p.html()
 for(const x of ['预约小站','收预约','正在运行','自己停了','网页','打开文件夹','收起来','看记录','和工作台一起启动'])assert(html.includes(x),x)
 assert.match(html,/<a class="link" href="http:\/\/127\.0\.0\.1:4300\/" target="_blank" rel="noopener noreferrer"/)
 assert(!html.includes('<b>短信</b>'));assert(html.includes('&lt;b&gt;短信&lt;/b&gt;'))
 const bad=shop(),evil='<img src=x onerror=alert(1)>';Object.assign(bad[0],{name:evil,goal:evil});bad[0].services[0].url='javascript:alert(1)';const q=page({items:bad});await q.load();assert(!/<a /.test(q.html()));assert(!q.html().includes('javascript:'));assert(!q.html().includes('<img'));assert.equal(q.html().split('&lt;img').length>=3,true)
 const open=page({isolated:false});await open.load();assert.match(open.html(),/没有办法把它们和别的文件隔开/)
})

test('停下、启动、和工作台一起启动：带冒号和引号的名字原样送到；聊天里的卡片一起变',async()=>{
 const p=page(),name=shop()[0].services[1].name;await p.load();const key='ws_booking1:'+encodeURIComponent(name)
 await p.act('start:'+key);assert.deepEqual(p.posts.at(-1),{id:'ws_booking1',op:'start',name});assert.equal(p.seen.notices.at(-1),'启动了');assert.equal(p.seen.chatApps,1)
 await p.act('stop:ws_booking1:web');assert.equal(p.seen.notices.at(-1),'停下了');assert.match(p.html(),/停着/)
 await p.act('keep:ws_booking1:web');assert.deepEqual(p.posts.at(-1),{id:'ws_booking1',op:'keep',name:'web',on:false})
 await p.act('log:ws_booking1:web');assert(!p.seen.sheets[0][0].includes('<script>'));assert.equal(p.seen.sheets[0][1],'预约小站 · 网页的记录')
})

test('启动要等一会儿：按钮写着正在启动，不收第二次；没成也不会一直卡着',async()=>{
 const p=page();await p.load();const key='ws_booking1:'+encodeURIComponent(shop()[0].services[1].name);let go;p.hold(new Promise(r=>{go=r}))
 const first=p.act('start:'+key);await tick();assert.match(p.html(),/disabled[^>]*>正在启动</)
 await assert.rejects(p.act('stop:ws_booking1:web'),/上一个还没弄完/)
 p.fail(Error('没有启动起来：缺少密钥'));go();await assert.rejects(first,/缺少密钥/)
 assert(!p.html().includes('正在启动'));assert.equal(p.posts.length,1)
})

test('收起来：先说清楚会停下、密钥会清掉、文件夹去了哪里；不同意就什么都不做',async()=>{
 const no=page({sure:false});await no.load();await no.act('archive:ws_booking1')
 const text=no.seen.asked[0][0];for(const x of ['「预约小站」','会停下','密钥会从这台电脑上清掉','文件夹不会删','/Users/chen/StudioApps/Archived'])assert(text.includes(x),x)
 assert.equal(no.posts.length,0)
 const yes=page();await yes.load();await yes.act('archive:ws_booking1');assert.deepEqual(yes.posts,[{id:'ws_booking1',op:'archive'}]);assert(!yes.html().includes('预约小站'))
 assert.match(yes.html(),/还没有。/,'收完就是空的样子')
})

test('空着的时候：一句话和两个例子，点了只放进输入框，不替老板发出去',async()=>{
 const p=page({items:[]});await p.load();const html=p.html()
 assert.deepEqual(acts(html),['ask','ask']);assert(html.includes('帮我把这个开源项目装起来：'))
 await p.act('ask:0');assert.deepEqual(p.seen.chat,[{text:'帮我把这个开源项目装起来：',fresh:true}]);assert(!p.seen.chat[0].send)
})

test('配对的手机：看得到，没有点了会被拒绝的按钮；用密钥进来的能停能启动，不能开文件夹',async()=>{
 const phone=page({host:'192.168.1.20'});await phone.load();const a=phone.html()
 assert.deepEqual(acts(a),[]);assert(!/<a /.test(a));assert.match(a,/要在装了工作台的那台电脑上操作/);assert.match(a,/正在运行/)
 const key=page({host:'boss.example',seat:false});await key.load();const k=acts(key.html())
 assert(k.includes('stop')&&k.includes('start')&&k.includes('log'));assert(!k.includes('reveal')&&!k.includes('archive'));assert(!/<a /.test(key.html()))
})

test('文件夹不在了：照实说，只剩收起来',async()=>{
 const items=shop();items[0].missing=true;const p=page({items});await p.load()
 assert.match(p.html(),/文件夹已经不在这台电脑上了/);assert.deepEqual(acts(p.html()),['archive'])
})
