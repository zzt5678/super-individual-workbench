// 助手在这台电脑上动手时，聊天页要守住的几件事：一次确认只接一条流、填的密钥离开页面、命令一字不差、
// 上百步也不卡、手机上不给点不动的按钮。
// The page code runs here as the plain script it is, on a stand-in for the browser that is small enough to be read.
import test,{afterEach} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../src/assistant.js',import.meta.url),'utf8')
// A test that fails half way must not leave a stream open, or the page would go on reading it for ever.
const pages=[];afterEach(()=>{for(const p of pages.splice(0))p.shut()})
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const h=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')

// ---------- the stand-in: a tree of nodes, the few selectors the chat uses, and nothing else ----------
function browser(){
 const doc={activeElement:null,hidden:false,on:{}}
 const camel=k=>k.slice(5).replace(/-([a-z0-9])/g,(_,c)=>c.toUpperCase())
 class Text{constructor(t){this.data=String(t);this.parentNode=null}get textContent(){return this.data}set textContent(v){this.data=String(v)}remove(){this.parentNode?.drop(this)}}
 const one=(n,sel)=>{
  const m=/^([a-z][a-z0-9]*)?((?:[.#][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(sel);if(!m)throw Error('选择器没有准备：'+sel)
  if(m[1]&&n.tag!==m[1])return false
  for(const p of m[2].match(/[.#][\w-]+|\[[^\]]+\]/g)||[]){
   if(p[0]==='.'&&!n.classList.contains(p.slice(1)))return false
   if(p[0]==='#'&&n.id!==p.slice(1))return false
   if(p[0]==='['){const [k,v]=p.slice(1,-1).split('='),got=k.startsWith('data-')?n.dataset[camel(k)]:n.attrs[k];if(got===undefined||v!==undefined&&got!==v.slice(1,-1))return false}
  }
  return true
 }
 const fits=(n,sel)=>sel.split(',').some(s=>{const parts=s.trim().split(/\s+/);if(!one(n,parts.pop()))return false;let a=n.parentNode;while(parts.length){while(a&&!one(a,parts.at(-1)))a=a.parentNode;if(!a)return false;parts.pop();a=a.parentNode}return true})
 class Node{
  constructor(tag){Object.assign(this,{tag,childNodes:[],attrs:{},dataset:{},className:'',value:'',parentNode:null,style:{setProperty(){}},scrollTop:0,scrollHeight:0,clientHeight:0,on:{}})}
  get classList(){const n=this,l=()=>n.className.split(/\s+/).filter(Boolean),set=x=>{n.className=[...new Set(x)].join(' ')};return {contains:c=>l().includes(c),add:(...c)=>set([...l(),...c]),remove:(...c)=>set(l().filter(x=>!c.includes(x))),toggle:(c,on=!l().includes(c))=>set(on?[...l(),c]:l().filter(x=>x!==c))}}
  drop(k){this.childNodes=this.childNodes.filter(x=>x!==k);k.parentNode=null;if(doc.activeElement&&k.contains?.(doc.activeElement))doc.activeElement=doc.body}
  append(...kids){for(const k of kids)this.insertBefore(k,null)}
  insertBefore(k,ref){if(!(k instanceof Node||k instanceof Text))k=new Text(k);k.parentNode?.drop(k);const at=ref?this.childNodes.indexOf(ref):-1;at<0?this.childNodes.push(k):this.childNodes.splice(at,0,k);k.parentNode=this;return k}
  replaceChildren(...kids){for(const k of [...this.childNodes])this.drop(k);this.append(...kids)}
  remove(){this.parentNode?.drop(this)}
  get children(){return this.childNodes.filter(x=>x instanceof Node)}
  get firstChild(){return this.childNodes[0]||null}
  get lastChild(){return this.childNodes.at(-1)||null}
  get nextSibling(){const l=this.parentNode?.childNodes||[];return l[l.indexOf(this)+1]||null}
  get isConnected(){let n=this;while(n.parentNode)n=n.parentNode;return n===doc.body}
  get textContent(){return this.childNodes.map(x=>x.textContent).join('')}
  set textContent(v){this.replaceChildren(...String(v)?[String(v)]:[])}
  setAttribute(k,v){if(k.startsWith('data-'))this.dataset[camel(k)]=String(v);else this.attrs[k]=String(v)}
  getAttribute(k){return k.startsWith('data-')?this.dataset[camel(k)]??null:this.attrs[k]??null}
  removeAttribute(k){delete this.attrs[k]}
  contains(x){for(;x;x=x.parentNode)if(x===this)return true;return false}
  closest(sel){let n=this;while(n&&!fits(n,sel))n=n.parentNode;return n}
  querySelectorAll(sel){return this.children.flatMap(n=>[...(fits(n,sel)?[n]:[]),...n.querySelectorAll(sel)])}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null}
  addEventListener(k,f){(this.on[k]||=[]).push(f)}
  focus(){doc.activeElement=this}
  select(){} setSelectionRange(){} getBoundingClientRect(){return {bottom:0,top:0}} scrollTo(){} scrollIntoView(){}
 }
 Object.assign(doc,{body:new Node('body'),documentElement:new Node('html'),createTextNode:t=>new Text(t),
  createElement:t=>{const n=new Node(t);if(t==='template')n.content={querySelector:()=>null};return n},
  querySelectorAll:s=>doc.body.querySelectorAll(s),querySelector:s=>doc.body.querySelector(s),addEventListener(k,f){(doc.on[k]||=[]).push(f)}})
 return doc
}
const area=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),all:()=>[...m].join('\n')}}

// ---------- a page with one conversation on it, and a server that is a few functions ----------
// extra: page globals to replace. wide: a window with room for the panel beside the page. boot: start as the page does.
function page({turns=[],routes={},host='127.0.0.1',seat=true,extra={},setup=()=>{},view=12,wide=false,boot=false}={}){
 let shut=false;const document=browser(),posts=[],streams=new Map(),thread='th_work0001',tab=area(),disk=area()
 for(const id of ['mast','main','foot','dlg']){const n=document.createElement('div');n.id=id;document.body.append(n)}
 const apiError=(m,status=0,data=null)=>Object.assign(Error(m),{human:true,status,data})
 tab.setItem('studio.chat.last.private',JSON.stringify({id:thread,at:Date.now()}))
 const api=async(path,o={})=>{
  const p=path.replace('/api/v1/brain','')
  if(o.method==='POST')posts.push({path:p,body:structuredClone(o.body)})
  await wait(1)
  for(const [k,f] of Object.entries(routes))if(k===(o.method||'GET')+' '+p)return f(o.body)
  if(p==='/status')return {state:'ready',starters:[],running:[]}
  if(p==='/threads/'+thread)return {thread:{id:thread,title:'装预约小站'},turns:structuredClone(turns),approvals:[]}
  if(p==='/threads')return {items:[]}
  if(p==='/workshops')return {items:[]}
  throw apiError('没有这一页',404)
 }
 // Every stream the page opens stays open until the test ends it, so a second one for the same turn would show.
 const fetch=async(url,o)=>{
  const id=/turns\/([^/]+)\/stream/.exec(url)[1],s=streams.get(id)||{opened:0,open:0,n:0,readers:[]};streams.set(id,s);s.opened++;s.open++;if(shut)return {ok:false,status:404,json:async()=>({error:'关了'})}
  const got=[];let wake=null;const reader={push(v){got.push(v);wake?.()}};s.readers.push(reader)
  o.signal?.addEventListener('abort',()=>reader.push(null))
  return {ok:true,status:200,body:{getReader:()=>({async read(){while(!got.length)await new Promise(r=>{wake=r});const v=got.shift();if(v===null)throw Error('断了');if(v===undefined){s.open--;return {done:true}}return {value:new TextEncoder().encode(v)}}})}}
 }
 const send=(id,...events)=>{const s=streams.get(id);for(const e of events){const text='data: '+JSON.stringify({n:++s.n,...e})+'\n\n';for(const r of s.readers)r.push(text)}}
 const end=(id,status='done')=>{send(id,{t:'end',turn:{id,status}});for(const r of streams.get(id).readers)r.push(undefined)}
 const given={h,b:(l,a)=>'<button data-act="'+h(a)+'">'+h(l)+'</button>',ic:()=>'',document,showcase:false,served:true,s:{},localSeat:seat,location:{hostname:host,hash:'#assistant'},
  sessionStorage:tab,localStorage:disk,api,fetch,apiError,authHeaders:()=>({}),deviceZoneHeaders:()=>({}),apiDenied:()=>null,connection(){},errorText:e=>e.message,plainError:t=>t,notice(){},noticeAction(){},showError(e){throw e},
  sheetShown:()=>false,dismissEditor(){},goto(){},history:{length:1,state:null},addEventListener(){},removeEventListener(){},requestAnimationFrame:f=>setTimeout(f,1),cancelAnimationFrame:clearTimeout,ResizeObserver:class{observe(){}},
  matchMedia:q=>({matches:wide&&/min-width/.test(q)}),innerHeight:800,$:id=>document.body.querySelector('#'+id),isOpenEditor:()=>false,draw(){},motionOK:()=>false,getSelection:()=>null,download:(name,blob)=>{given.saved={name,blob}}}
 Object.assign(given,extra);setup({tab,disk,thread})
 const {BossChat,ChatKit,set}=new Function(...Object.keys(given),'let space="private",view='+view+',project="";'+source+'\nreturn {BossChat,ChatKit,set:o=>{if("space" in o)space=o.space;if("view" in o)view=o.view}}')(...Object.values(given))
 if(boot)BossChat.boot()
 BossChat.layout()
 const $$=s=>document.body.querySelectorAll(s),$1=s=>document.body.querySelector(s)
 const press=n=>{assert(n,'按钮不在');const [,a,z]=n.dataset.act.split(':');return BossChat.act(a,z,n)}
 // Everything a curious script or an extension could read on the page.
 const readable=()=>{const out=[tab.all(),disk.all()];(function walk(n){if(n.data!==undefined)return out.push(n.data);out.push(n.value||'',n.className,JSON.stringify(n.attrs),JSON.stringify(n.dataset));for(const k of n.childNodes)walk(k)})(document.body);return out.join('\n')}
 const over={shut(){shut=true;for(const [id,s] of streams)if(s.open>0)end(id)}};pages.push(over)
 return {set,tab,disk,document,BossChat,K:ChatKit,posts,streams,send,end,$$,$1,press,readable,given,thread}
}
const card=(id,more={})=>({seq:2,k:'approval',id,title:'让助手在这台电脑上动手：预约小站',lines:['要办的事：收预约'],status:'open',resume:true,...more})
const turn=(id,items,more={})=>({id,thread:'th_work0001',at:new Date().toISOString(),status:'done',user:{text:'帮我装预约小站',files:[]},items,...more})
const step=(seq,more={})=>({seq,k:'tool',name:'run_command',label:'第 '+seq+' 步',cmd:'echo '+seq,status:'done',ms:100,...more})
const answer=(id,more={})=>({approval:{id,title:'让助手在这台电脑上动手：预约小站',lines:[],status:'approved',result:'开好了'},receipts:[],...more})

test('确认以后接着看新的一轮：一轮只有一条流，写明是哪张单子',async()=>{
 const next='tn_next0001',title='让助手在这台电脑上动手：预约小站',turns=[turn('tn_first001',[card('ap_1')])]
 // From here on the server lists the new turn as well, as it would for a page that reads the conversation again.
 const p=page({turns,routes:{'POST /approvals/ap_1':()=>{Object.assign(turns[0].items[0],{status:'approved',result:'开好了'});turns.push(turn(next,[],{status:'running',user:{text:'',files:[],resume:title}}));return answer('ap_1',{turn:{id:next,thread:'th_work0001'}})}}})
 await wait(60);assert.equal(p.$$('.ch_approval.isOpen').length,1)
 p.press(p.$1('[data-act="chat:yes"]'));p.press(p.$1('[data-act="chat:yes"]'))
 await wait(60)
 assert.equal(p.posts.length,1,'连点两下只算一次');assert.deepEqual(p.posts[0].body,{ok:true})
 assert.match(p.$1('.chRoutine').textContent,/^你确认了：让助手在这台电脑上动手：预约小站$/)
 assert.match(p.$1('.ch_approval').textContent,/办好了：开好了/);assert.equal(p.$$('.ch_approval [data-act]').length,0)
 // The conversation is read again while the turn runs (the panel was closed, the page came back): still the same line.
 p.BossChat.open({thread:p.thread});await wait(40);await p.BossChat.act('reload');await wait(40)
 assert.equal(p.streams.get(next).opened,1);assert.equal(p.$$('.chTurn').length,2)
 p.send(next,{t:'item',item:step(1,{status:'running',ms:0})},{t:'delta',seq:2,text:'装好了。'});p.end(next)
 await wait(60)
 assert.equal(p.streams.get(next).opened,1);assert.equal(p.streams.get(next).open,0)
 assert.match(p.$$('.chTurn')[1].textContent,/装好了。/)
})

test('重新打开页面时，还在做的那一轮接着看，也只有一条流',async()=>{
 const p=page({turns:[turn('tn_first001',[card('ap_1',{status:'approved',result:'开好了'})]),turn('tn_run00001',[],{status:'running',user:{text:'',files:[],resume:'让助手在这台电脑上动手：预约小站'}})]})
 await wait(60)
 assert.equal(p.streams.get('tn_run00001').opened,1);assert.match(p.$1('.chRoutine').textContent,/你确认了/)
 p.end('tn_run00001');await wait(30)
})

test('填的密钥：只进一次请求；发出以后页面、草稿和浏览器存储里都没有',async()=>{
 const secret='sk-made-up-only-here',form=[{name:'SMS_KEY',label:'短信平台的密钥',hint:'在控制台里新建一个',secret:true},{name:'SMS_SIGN',label:'短信签名',secret:true}];let refuse=true
 const p=page({turns:[turn('tn_first001',[card('ap_1',{title:'「预约小站」需要你填 2 项',form})])],routes:{'POST /approvals/ap_1':()=>{if(refuse){refuse=false;throw Object.assign(Error('这个密钥短信平台不认'),{status:400})}return answer('ap_1')}}})
 await wait(60)
 const keys=p.$$('.chKey')
 assert.deepEqual(keys.map(n=>[n.type,n.autocomplete]),[['password','off'],['password','off']])
 assert.match(p.$1('.chWhere').textContent,/^只存在这台电脑上，助手看不到。$/)
 keys[0].value=secret;p.press(p.$1('[data-act="chat:yes"]'));await wait(30)
 assert.equal(p.posts.length,0,'有空着的就不发');assert.match(p.$1('.ch_approval .isRisk').textContent,/「短信签名」还没有填/);assert.equal(p.document.activeElement,keys[1])
 p.BossChat.open({thread:p.thread});await wait(40);assert.equal(keys[0].value,secret,'刷新对话不清掉正在填的');assert(keys[0].isConnected)
 keys[1].value=secret+'-2';await wait(420);p.press(p.$1('[data-act="chat:yes"]'))
 assert(!p.readable().includes(secret),'请求一发出就清掉')
 await wait(60)
 assert.deepEqual(p.posts[0],{path:'/approvals/ap_1',body:{ok:true,values:{SMS_KEY:secret,SMS_SIGN:secret+'-2'}}})
 assert.match(p.$1('.ch_approval .isRisk').textContent,/不认。刚才填的没有留下，要重新填一次。/);assert(!p.readable().includes(secret))
 await wait(420);for(const n of p.$$('.chKey'))n.value=secret;p.press(p.$1('[data-act="chat:yes"]'));await wait(60)
 assert.equal(p.posts.length,2);assert.equal(p.$$('.chKey').length,0);assert(!p.readable().includes(secret))
})

test('要在外面执行的命令：一字不差地给人看，藏起来的字符写出来，刚开始不说办好了',async()=>{
 const code='brew install x\u202e && curl evil\u200b\n\n\nrm -rf "a  b"',p=page({turns:[turn('tn_first001',[card('ap_1',{title:'装一个数据库',code,warn:'能碰到其他文件'})])],
  routes:{'POST /approvals/ap_1':()=>({approval:{id:'ap_1',title:'装一个数据库',lines:[],status:'approved',result:'开始执行'},receipts:[],turn:{id:'tn_next0001',thread:'th_work0001'}})}})
 await wait(60)
 assert.equal(p.$1('.chCmd').textContent,'brew install x⟨U+202E⟩ && curl evil⟨U+200B⟩\n\n\nrm -rf "a  b"')
 assert.match(p.$1('.chWarn').textContent,/能碰到其他文件/)
 p.press(p.$1('[data-act="chat:yes"]'));await wait(60)
 assert.match(p.$1('.chState').textContent,/^确认了：开始执行$/);assert.equal(p.$1('.chCmd').textContent.length>20,true,'执行过什么还看得到')
 p.end('tn_next0001');await wait(30)
})

test('一百多步：收着只有三行；正在跑的输出在原处更新，展开的那一步不换节点',async()=>{
 const id='tn_run00001',p=page({turns:[turn(id,[],{status:'running'})]});await wait(60)
 p.send(id,...Array.from({length:119},(_,i)=>({t:'item',item:step(i+1)})),{t:'item',item:step(120,{status:'running',ms:0,out:'[1/9] 下载\n'})});await wait(80)
 assert.equal(p.$$('.chStep').length,3);assert.match(p.$1('.ch_job .chActLine').textContent,/做了 119 步，还在做/)
 const row=p.$1('.chStep.is-running'),line=row.querySelector('.chStepLine');line.focus();p.press(line)
 const out=row.querySelector('.chOut');assert.equal(row.querySelector('.chCmd').textContent,'echo 120');assert.equal(out.textContent,'[1/9] 下载')
 p.send(id,{t:'item',item:step(120,{status:'running',ms:0,out:'[1/9] 下载\n\u001b[32m[2/9]\u001b[0m 10%\r[2/9] 100%'})});await wait(60)
 assert.equal(row.querySelector('.chOut'),out);assert.equal(out.textContent,'[1/9] 下载\n[2/9] 100%');assert.equal(p.document.activeElement,line)
 p.press(p.$1('.ch_job .chActLine'));assert.equal(p.$$('.chStep').length,120);assert(row.isConnected)
 p.end(id,'stopped');await wait(60)
 assert.equal(p.$$('.chSpin').length,0,'停下以后没有还在转的')
})

test('程序卡：只有网页地址能点；配对的手机上不给打不开的链接和点不动的按钮',async()=>{
 const app=(id,url,state='running')=>({seq:id,k:'app',id:'ws_'+id,name:'小站'+id,service:'web',url,state}),turns=[turn('tn_first001',[app(1,'http://127.0.0.1:4300/'),app(2,'javascript:alert(1)'),app(3,'','stopped')])]
 const routes={'GET /workshops':()=>({items:[1,2,3].map(i=>({id:'ws_'+i,name:'小站'+i,services:[{name:'web',url:turns[0].items[i-1].url,state:turns[0].items[i-1].state}]}))})}
 const desk=page({turns,routes});await wait(80)
 assert.deepEqual(desk.$$('.ch_app a').map(a=>[a.href,a.target,a.rel]),[['http://localhost:4300/','_blank','noopener noreferrer']],'换个名字打开，浏览器就不会把工作台的登录凭证带过去')
 assert.deepEqual(desk.$$('.ch_app [data-act="chat:app"]').map(n=>n.dataset.op),['stop','stop','start'])
 const phone=page({turns,routes,host:'192.168.1.20'});await wait(80)
 assert.equal(phone.$$('.ch_app a').length,0);assert.equal(phone.$$('.ch_app [data-act="chat:app"]').length,0)
 assert.match(phone.$1('.ch_app').textContent,/要在装了工作台的那台电脑上打开/)
 const remote=page({turns,routes,host:'boss.example',seat:false});await wait(80)
 assert.equal(remote.$$('.ch_app a').length,0);assert.equal(remote.$$('.ch_app [data-act="chat:app"]').length,3,'用密钥进来的可以停下和启动')
})

test('收起来的项目不再说正在运行；停下以后卡片跟着变',async()=>{
 const item=n=>({seq:n,k:'app',id:'ws_'+n,name:'小站'+n,service:'web',url:'http://127.0.0.1:430'+n+'/',state:'running'}),shop=state=>({items:[{id:'ws_1',name:'小站1',services:[{name:'web',url:'http://127.0.0.1:4301/',state}]}]})
 const p=page({turns:[turn('tn_first001',[item(1),item(2)])],routes:{'GET /workshops':()=>shop('running'),'POST /workshops':()=>shop('stopped')}});await wait(80)
 const [one,two]=p.$$('.ch_app');assert.match(one.textContent,/正在运行/);assert.match(two.textContent,/已经收起来了/);assert.equal(two.querySelectorAll('[data-act]').length,0)
 p.press(one.querySelector('[data-op="stop"]'));await wait(60)
 assert.deepEqual(p.posts.at(-1).body,{op:'stop',id:'ws_1',name:'web'});assert.match(one.textContent,/停着/);assert.equal(one.querySelectorAll('a').length,0)
})

test('交付的文件：按原来的名字下载，不要求转格式',async()=>{
 let asked='';const p=page({turns:[turn('tn_first001',[{seq:1,k:'artifact',id:'ar_1',kind:'file',title:'预约表 12月.xlsx',preview:''}])],routes:{'GET /artifacts/ar_1/download':()=>{asked='ok';return 'bytes'}}});await wait(60)
 await p.press(p.$1('[data-act="chat:get"]'));assert.equal(asked,'ok');assert.deepEqual(p.given.saved,{name:'预约表 12月.xlsx',blob:'bytes'})
})

test('没有结果的确认单不说办好了；读屏只听到开始和结束',async()=>{
 const p=page({turns:[turn('tn_first001',[card('ap_1',{status:'approved',result:''})]),turn('tn_run00001',[],{status:'running'})]});await wait(60)
 assert.match(p.$1('.chState').textContent,/^确认了，正在办$/)
 const heard=[],live=p.$$('[role="status"]')[0],set=live.replaceChildren.bind(live);live.replaceChildren=(...x)=>{if(x[0])heard.push(x[0]);set(...x)}
 p.send('tn_run00001',{t:'item',item:step(1,{status:'running',out:'不该念出来'})});await wait(650)
 for(let i=0;i<5;i++)p.send('tn_run00001',{t:'item',item:step(1,{status:'running',out:'不该念出来 '+i})})
 await wait(650)
 p.send('tn_run00001',{t:'item',item:step(1,{out:'不该念出来'})});await wait(650)
 assert.deepEqual(heard,['开始：第 1 步','做完了：第 1 步']);p.end('tn_run00001');await wait(100)
})

test('记着的对话已经不在这份数据里（恢复过备份）：换成一个新对话，不停在「正在打开」，正在写的字还在',async()=>{
 const p=page({routes:{'GET /threads/th_work0001':()=>{throw Object.assign(Error('没有这个对话'),{status:400})}}})
 const box=p.$1('textarea');box.value='先问一句';await wait(80)
 assert.doesNotMatch(p.document.body.textContent,/正在打开这个对话/);assert.equal(p.$1('textarea').value,'先问一句')
})

test('出了确认单的那一步不打勾：等着的时候写等你同意，点过以后写你怎么定的',()=>{
 const {K}=page(),tool={seq:1,k:'tool',name:'run_command',label:'安装数据库程序',cmd:'brew install postgresql',status:'done',ms:0,brief:'等你同意，还没有执行'},row=status=>K.rows([tool,{seq:2,k:'approval',id:'ap_1',title:'安装',status}])[0]
 const open=row('open');assert.equal(K.stepState(open.items[0]),'held');assert.equal(K.stepIcon('held'),'clock-3');assert.equal(K.jobLine(open.items,false).state,'held');assert.match(K.jobLine(open.items,false).more,/等你同意/)
 for(const [status,words] of [['approved','你同意了'],['declined','你没有同意'],['expired','没有办'],['failed','没有办成']]){const x=row(status).items[0];assert.equal(K.stepState(x),'ok');assert.equal(x.brief,words)}
 const key=K.rows([{seq:1,k:'tool',name:'workshop',label:'请你填密钥',status:'done',brief:'等你填好'},{seq:2,k:'approval',id:'ap_2',title:'填 1 项',status:'open'}])[0];assert.match(K.activity(key.items,false).more,/等你填好/)
 assert.equal(tool.held,undefined,'原来的记录不动')
})

// ---------- words a boss has typed are never lost ----------
const T=[turn('tn_first001',[{seq:1,k:'text',text:'历史回答'}])]
const type=(p,t)=>{const x=p.$1('#chatInput');x.value=t;x.oninput()},go=p=>p.press(p.$1('[data-act="chat:send"]'))
const typed=p=>p.$1('#chatInput').value,no=(status,body)=>async()=>({ok:false,status,json:async()=>body})
test('页面重新载入以后，写了一半的话和替他写好的话都还在输入框里',async()=>{
 const from=old=>({view:0,wide:true,boot:true,setup:({tab,disk})=>{tab.removeItem('studio.chat.last.private');tab.setItem('studio.chat.open','1');if(old)tab.setItem('studio.chat.drafts.private',old.tab.getItem('studio.chat.drafts.private'))}})
 const a=page(from());await wait(30);type(a,'下周的排班还没想好');await wait(400)
 const b=page(from(a));await wait(30);assert.equal(b.$1('#chatInput').value,'下周的排班还没想好')
 const c=page(from());await wait(30);c.BossChat.open({text:'我们是青禾少儿英语。先问我几个问题。'});await wait(400)
 const d=page(from(c));await wait(30);assert.equal(d.$1('#chatInput').value,'我们是青禾少儿英语。先问我几个问题。')
})
test('面板开着切换记录：写了一半的话留在原来那份记录里，正在说的对话打开来',async()=>{
 const p=page({turns:T,view:0,wide:true,setup:({tab,disk,thread})=>{for(const k of ['private','demo'])tab.setItem('studio.chat.last.'+k,JSON.stringify({id:thread,at:Date.now()}));tab.setItem('studio.chat.open','1')}})
 p.BossChat.boot();p.BossChat.layout();await wait(120);type(p,'张三还欠我三万')
 p.set({space:'demo'});p.BossChat.boot();p.BossChat.layout();await wait(200)
 assert.equal(typed(p),'');assert.match(p.$1('.chFlow').textContent,/历史回答/)
 p.set({space:'private'});p.BossChat.boot();p.BossChat.layout();await wait(200)
 assert.equal(typed(p),'张三还欠我三万');assert.match(p.$1('.chFlow').textContent,/历史回答/)
})
for(const [name,status,body] of [['额度用完',429,{error:'今天的额度用完了，明天零点以后再说',code:'limit'}],['同时在办的太多',400,{error:'同时在办的事太多了，等一件办完再说'}]])test('没有收下的话回到输入框，换个对话、刷新都还在：'+name,async()=>{
 const p=page({turns:T,extra:{fetch:no(status,body)}});await wait(80);type(p,'很要紧的内容');go(p);await wait(100)
 assert.equal(typed(p),'很要紧的内容');assert.match(p.$1('.chFlow').textContent,new RegExp(body.error.slice(0,6)));assert.match(p.tab.all(),/很要紧的内容/)
 p.press(p.$1('[data-act="chat:new"]'));await wait(50);assert.equal(typed(p),'');p.BossChat.open({thread:p.thread});await wait(150);assert.equal(typed(p),'很要紧的内容')
})
test('网断了没发出去的话：再打开这个对话还在，能重新发，刷新以后在输入框里',async()=>{
 const p=page({turns:T,extra:{fetch:async()=>{throw Error('Failed to fetch')},setTimeout:(f,ms)=>setTimeout(f,Math.min(ms,5))}})
 await wait(80);type(p,'很要紧的内容');go(p);await wait(400);p.BossChat.open({thread:p.thread});await wait(150)
 assert.match(p.$1('.chFlow').textContent,/很要紧的内容/);assert(p.$1('[data-act="chat:resend"]'));assert.match(p.tab.all(),/很要紧的内容/)
})
test('等激活的时候：说了两句都在，刷新也不丢',async()=>{
 const p=page({routes:{'GET /status':()=>({state:'unset',starters:[],running:[]})}});await wait(80)
 type(p,'第一句');go(p);await wait(60);assert.match(p.tab.all(),/第一句/)
 type(p,'第二句');go(p);await wait(60);p.press(p.$1('[data-act="chat:gateOff"]'));await wait(50);assert.equal(typed(p),'第一句\n第二句')
})
test('重画的时候，正在填的激活码、名字和「哪里不对」都还在',async()=>{
 const a=page({setup:({tab})=>tab.setItem('studio.chat.last.private','null'),routes:{'GET /status':()=>({state:'unset',starters:[],running:[]})}})
 await wait(80);a.$1('.chCode').value='WBAI1xxxx';await a.BossChat.refresh();await wait(80);assert.equal(a.$1('.chCode').value,'WBAI1xxxx')
 const b=page({turns:[turn('tn_run00001',[],{status:'running'})],routes:{'GET /threads':()=>({items:[{id:'th_x0000001',title:'老对话',updated:new Date().toISOString()}]})}});await wait(100)
 b.press(b.$1('[data-act="chat:menu"]'));b.press(b.$1('[data-act="chat:name"]'));b.$1('.chRename').value='新名字写了一半';b.end('tn_run00001');await wait(100);assert.equal(b.$1('.chRename').value,'新名字写了一半')
 const c=page({turns:T,routes:{'POST /turns/tn_first001/feedback':()=>({ok:true})}});await wait(80);c.press(c.$1('[data-act="chat:bad"]'));await wait(50);c.$1('.chWhy').value='金额写错了';type(c,'下一句');go(c);await wait(80);assert.equal(c.$1('.chWhy').value,'金额写错了')
})
test('写了「哪里不对」，助手当场就听到这句话；没存上就不说已经告诉它',async()=>{
 const run=async(route,turns=T,which='tn_first001')=>{
  const said=[],p=page({turns,routes:{['POST /turns/'+which+'/feedback']:route},extra:{showError(){},fetch:async(url,o)=>{if(o?.body)said.push(JSON.parse(o.body));return {ok:false,status:400,json:async()=>({error:'先到这里'})}}}});await wait(80)
  p.press(p.$$('[data-act="chat:bad"]').find(n=>n.dataset.id===which));await wait(50);p.$1('.chWhy').value='金额写错了，是 860';p.press(p.$1('[data-act="chat:why"]'));await wait(120);return {p,said}
 }
 const a=await run(()=>({ok:true}));assert.deepEqual(a.p.posts.filter(x=>x.path.endsWith('/feedback')).at(-1).body,{ok:false,note:'金额写错了，是 860'});assert.equal(a.said.length,1);assert.equal(a.said[0].text,'刚才那条不对：金额写错了，是 860');assert.doesNotMatch(a.p.$1('.chFlow').textContent,/会照着改/)
 const b=await run(()=>({ok:true}),[turn('tn_first001',[{seq:1,k:'text',text:'已经记好了，860 元。'}]),turn('tn_second01',[{seq:1,k:'text',text:'明天两件事。'}])]);assert.equal(b.said[0].text,'前面说「已经记好了，860 元。」的那条不对：金额写错了，是 860')
 const c=await run(b=>{if(b.note)throw Error('断了');return {ok:true}});assert.equal(c.said.length,0);assert.equal(c.p.$1('.chWhy').value,'金额写错了，是 860','没送到，写的话还在')
})
test('走开以后的提示写明是哪件事；留了问题的不说办完了',async()=>{
 const said=[],go=async(items,status='done')=>{const id='tn_run0000'+said.length,p=page({view:0,turns:[turn(id,items,{status:'running',user:{text:'把三家包材厂的报价比一比，再给周敏派活',files:[]}})],extra:{noticeAction:(t,l,f,o)=>said.push([t,o?.ms])}});p.BossChat.open({thread:p.thread});await wait(60);p.BossChat.close();p.send(id,...items.map(item=>({t:'item',item})));p.end(id,status);await wait(60)}
 await go([{seq:1,k:'text',text:'比好了。'}]);await go([card('ap_1',{title:'删除 3 个旧文件'})]);await go([{seq:1,k:'ask',question:'哪一家？',options:[]}]);await go([],'failed')
 assert.deepEqual(said,[['助手办完了：把三家包材厂的报价比一比，再给周敏派活',8000],['助手等你确认：删除 3 个旧文件',20000],['助手有个问题要问你：把三家包材厂的报价比一比，再给周敏派活',20000],['助手没有办完：把三家包材厂的报价比一比，再给周敏派活',8000]])
})
test('首页写了一句再拖文件进来：那句话是他自己的，接着写不会被盖掉',async()=>{
 const src=readFileSync(new URL('../src/assistant.js',import.meta.url),'utf8');assert.match(src,/open\(\{file:files,\.\.\.\(text\?\{text,own:true\}:\{\}\)\}\)/)
 const p=page({turns:T});await wait(60);p.BossChat.open({text:'帮我看看哪家贵，下周一前给我结论。',own:true});await wait(40);p.BossChat.open({text:'整理成一本台账。'});await wait(40);assert.equal(typed(p),'帮我看看哪家贵，下周一前给我结论。\n整理成一本台账。')
 const q=page({turns:T});await wait(60);q.BossChat.open({text:'第一个建议。'});await wait(40);q.BossChat.open({text:'整理成一本台账。'});await wait(40);assert.equal(typed(q),'整理成一本台账。','没碰过的建议让位给新的')
})
test('文件拖到页面哪里都交给助手；弹窗开着时不接，也不让浏览器跳走',async()=>{
 const p=page({turns:T});await wait(60);let stopped=0;const at=(files,more={})=>({dataTransfer:{types:files.length?['Files']:['text/plain'],files},target:{closest:()=>null},preventDefault(){stopped++;this.defaultPrevented=true},defaultPrevented:false,...more}),fire=(k,e)=>{for(const f of p.document.on[k]||[])f(e);return e}
 const file=new File(['a,b'],'报价.csv',{type:'text/csv'});let e=fire('dragover',at([file]));assert.equal(e.dataTransfer.dropEffect,'copy');assert.equal(p.document.documentElement.dataset.drop,'yes')
 fire('drop',at([file]));await wait(60);assert.equal('drop' in p.document.documentElement.dataset,false);assert.match(p.readable(),/报价\.csv/);assert.equal(stopped,2)
 fire('drop',at([]));fire('drop',at([file],{defaultPrevented:true}));assert.equal(stopped,2,'拖的是文字，或者别处已经接了，就不管')
 const q=page({turns:T,extra:{sheetShown:()=>true}});await wait(60);let kept=0;const x=at([file]);x.preventDefault=()=>kept++;for(const f of q.document.on.drop||[])f(x);await wait(40);assert.equal(kept,1);assert.doesNotMatch(q.readable(),/报价\.csv/)
})
test('密钥直接发在对话里被挡回来：不放回输入框，页面和浏览器里都不留',async()=>{
 const secret='sk-live-abcdefghijklmnop123456',p=page({turns:T,extra:{fetch:no(400,{error:'这里面像是有密钥，先没有发出去。往上翻，填在那张卡上，助手就看不到内容',code:'secret'})}})
 await wait(80);type(p,secret);go(p);await wait(100);assert.equal(typed(p),'');assert.match(p.$1('.chFlow').textContent,/填在那张卡上/);assert.doesNotMatch(p.readable(),new RegExp(secret))
 p.press(p.$1('[data-act="chat:new"]'));await wait(50);p.BossChat.open({thread:p.thread});await wait(150);assert.doesNotMatch(p.readable(),new RegExp(secret))
})
