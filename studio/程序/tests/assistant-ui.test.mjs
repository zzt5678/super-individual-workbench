// 助手的聊天页（assistant.js）、它接进来的导航与路由、第一次打开时的那张卡。
// The page code is loaded the way the build does it: one plain script, with only the globals it is given here.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {emptyState,demoData,assetKind} from '../src/domain.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {Practice} from '../src/practice.mjs'
import {Owner} from '../src/owner.mjs'
import {OwnerDay} from '../src/owner-day.mjs'
import {parseRoute,routeOf,deskTerms,actorName} from '../src/ui-core.mjs'
import {shift} from '../src/domain.mjs'
import {build} from '../build.mjs'
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const h=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const source=read('assistant.js')
const {ChatKit:K,BossChat,askButton}=new Function('h','b','ic','document','showcase','served','space','s',source+'\nreturn {ChatKit,BossChat,askButton}')(h,(label,act)=>'<button data-act="'+h(act)+'">'+h(label)+'</button>',()=>'',undefined,true,false,'demo',null)

// ---------- a document of its own, small enough to see everything that was built ----------
class Node{
 constructor(tag){this.tag=tag;this.kids=[];this.attrs={};this.className='';this.dataset={};this.style={}}
 append(...x){for(const k of x.flat(9))if(k!=null)this.kids.push(k)}
 setAttribute(k,v){this.attrs[k]=String(v)}
 get textContent(){return this.kids.map(k=>typeof k==='string'?k:k.textContent).join('')}
 set textContent(v){this.kids=[String(v)]}
 all(tag){return this.kids.flatMap(k=>typeof k==='string'?[]:[...(!tag||k.tag===tag?[k]:[]),...k.all(tag)])}
}
const doc={createElement:t=>new Node(t),createTextNode:t=>String(t)}
const render=(md,o={openRef:true})=>{const root=new Node('root');root.append(...K.render(doc,K.blocks(md),o));return root}
const tags=n=>n.all().map(x=>x.tag)

test('Markdown：标题、列表、表格、代码、引用、勾选都成型',()=>{
 const r=render('# 标题\n\n一段**加粗**和`代码`。\n\n1. 甲\n2. 乙\n   - 里层\n\n| 客户 | 金额 |\n| --- | ---: |\n| 王先生 | 1,200 |\n\n> 引用\n\n```\na < b\n```\n\n- [x] 办完\n- [ ] 没办')
 for(const t of ['strong','ol','ul','li','table','th','td','blockquote','pre','code'])assert(r.all(t).length,t)
 assert.equal(r.all('pre')[0].textContent,'a < b')
 assert.match(r.all('td')[1].className,/\bend\b/,'右对齐的数字列')
 assert.equal(r.all('ol')[0].all('ul').length,1,'嵌套的列表在里面')
 assert(!r.all('h1').length,'回答里的标题不和页面的大标题抢级别')
})

test('Markdown：网页标签只当文字，脚本、图片、外部链接样式都进不来',()=>{
 const evil='<img src=x onerror=alert(1)><script>alert(2)</script>\n\n[点这里](javascript:alert(3)) [数据](data:text/html,x) [电话](tel:110) ![图](https://t.example/x.png)\n\n<b>粗</b> [a](https://ok.example/a "t\\" onclick=x")'
 const r=render(evil)
 for(const bad of ['script','img','iframe','b'])assert.equal(r.all(bad).length,0,bad)
 assert.match(r.textContent,/<img src=x onerror=alert\(1\)>/)
 for(const a of r.all('a')){
  assert.match(a.href||a.attrs.href,/^https?:\/\//)
  assert.match(a.rel||a.attrs.rel,/noopener/)
  assert.equal(a.target||a.attrs.target,'_blank')
 }
 assert(!r.all().some(n=>Object.keys(n.attrs).some(k=>/^on/i.test(k))))
})

test('链接：只认网页地址和记录；名字冒充别的网站时把真地址写出来',()=>{
 for(const [url,want] of [['https://a.example/x','https'],['http://a.example','http'],['ref:task:t1','ref'],['ref:event:e-1','ref'],['doc:ar_42e8','ref'],['project:p1','ref'],['tel:110',null],['vbscript:x',null],['javascript:alert(1)',null],[' JavaScript:alert(1)',null],['data:text/html,1',null],['//evil.example',null],['ref:task:',null],['ref:task:<x>',null],['file:///etc/passwd',null]]){
  const t=K.target(url)
  assert.equal(!!t,!!want,url)
 }
 assert.match(render('[bank.example](https://evil.example/login)').textContent,/evil\.example/)
 assert.doesNotMatch(render('[看这里](https://ok.example/)').textContent,/ok\.example/)
 const rec=render('[核对尺寸](ref:task:t1)')
 assert(rec.all().some(n=>/^chat:ref/.test(n.dataset.act||n.attrs['data-act']||'')),'记录链接走页面自己的打开方式')
 assert.equal(render('[核对尺寸](ref:task:t1)',{openRef:false}).textContent,'核对尺寸')
})

test('Markdown：又长又乱的内容不会卡住',()=>{
 for(const [bit,times] of [['[',60000],['*a ',30000],['`',50001],['> ',20000],['| a ',20000],['((((',20000],['- ',30000],['https://',12000],['_x_ ',20000]]){
  const t=performance.now();K.blocks(bit.repeat(times));const ms=performance.now()-t
  assert(ms<700,JSON.stringify(bit)+' '+Math.round(ms)+' ms')
 }
})

test('边写边出：前面写定的一段不再变，两截拼起来和整段一样',()=>{
 const md='先说结论。\n\n## 每个人\n\n| 人 | 活 |\n| --- | --- |\n| 小林 | 报价 |\n| 小陈 | 送货 |\n\n1. 甲\n2. 乙\n   - 丙\n\n```\nx\n\ny\n```\n\n最后一句，**加粗**。'
 const whole=JSON.stringify(K.blocks(md))
 for(let i=1;i<=md.length;i++){
  const cut=K.stableCut(md.slice(0,i))
  assert(cut<=i)
  if(cut)assert.equal(JSON.stringify([...K.blocks(md.slice(0,cut)),...K.blocks(md.slice(cut))]),whole,'断在 '+cut)
 }
 assert.doesNotThrow(()=>{for(let i=0;i<=md.length;i++)K.blocks(K.mend(md.slice(0,i)))})
 assert.doesNotMatch(render(K.mend('这是**还没写完')).textContent,/\*\*/)
})

test('复制回答：没有 Markdown 记号，表格能贴进 Excel',()=>{
 const t=K.plain(K.blocks('**重点**：[王先生](ref:person:u1) 见 [网站](https://a.example/x)\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |\n\n- 一\n- 二'))
 assert.doesNotMatch(t,/\*\*|\]\(|\|/)
 assert.match(t,/甲\t乙\n1\t2/);assert.match(t,/https:\/\/a\.example\/x/);assert.doesNotMatch(t,/ref:/)
})

test('事件流：半条消息等齐了再读，重连重复的事件不算两次',()=>{
 const feed=K.reader()
 assert.deepEqual(feed('data: {"n":1,"t":"de'),[])
 assert.deepEqual(feed('lta","seq":1,"text":"你"}\n\n: ping\n\ndata: {"n":2'),[{n:1,t:'delta',seq:1,text:'你'}])
 assert.deepEqual(feed(',"t":"delta","seq":1,"text":"好"}\r\n\r\ndata: 坏的\n\n'),[{n:2,t:'delta',seq:1,text:'好'}])
 const turn={id:'tn_1',items:[],n:0}
 for(const e of [{n:1,t:'item',item:{seq:1,k:'text',text:''}},{n:2,t:'delta',seq:1,text:'你'},{n:3,t:'delta',seq:1,text:'好'}])assert(K.apply(turn,e))
 assert.equal(K.apply(turn,{n:3,t:'delta',seq:1,text:'好'}),false)
 assert.equal(turn.items[0].text,'你好')
 K.apply(turn,{n:4,t:'turn',turn:{status:'done'}});assert.equal(turn.status,'done');assert(!turn.over,'整理记忆时还没有结束')
 K.apply(turn,{n:5,t:'end',turn:{status:'done',items:turn.items,learned:[{id:'n1',text:'不要深色'}]}})
 assert(turn.over);assert.equal(turn.learned.length,1)
 for(const bad of [null,1,{},{n:9,t:'别的'}])assert.equal(K.apply(turn,bad),false)
})

test('确认后先画上的回执，和随后从服务器来的是同一条',()=>{
 const turn={items:[{seq:3,k:'approval',id:'ap1',status:'approved'},{seq:3.01,k:'receipt',id:'rc1',text:'改了',mine:true}],n:0}
 K.apply(turn,{n:1,t:'item',item:{seq:4,k:'receipt',id:'rc1',text:'改了',undo:true}})
 assert.equal(turn.items.filter(x=>x.k==='receipt').length,1)
 turn.items.find(x=>x.k==='receipt').undone=true
 K.apply(turn,{n:2,t:'end',turn:{status:'done',items:[{seq:4,k:'receipt',id:'rc1',text:'改了',undo:true}]}})
 assert.equal(turn.items[0].undone,true,'已经撤回的不会变回去')
})

test('查记录的步骤收成一行，回执收成一张卡',()=>{
 const tool=(seq,label,status='ok',ms=400)=>({seq,k:'tool',id:'c'+seq,label,status,ms})
 const list=[tool(1,'看了日程'),tool(2,'找记录'),{seq:3,k:'text',text:'好了'},{seq:4,k:'receipt',id:'a',text:'一'},tool(5,'改了任务'),{seq:6,k:'receipt',id:'b',text:'二'},{seq:7,k:'text',text:'  '},{seq:8,k:'ask',question:'哪个',options:[]}]
 assert.deepEqual(K.rows(list).map(r=>r.k+(r.items?r.items.length:'')),['act2','text','act1','receipts2','ask'])
 assert.equal(new Set(K.rows(list).map(r=>r.key)).size,5)
 assert.deepEqual(K.activity([tool(1,'看了日程'),tool(2,'找记录','running')],true),{state:'running',text:'找记录',more:'第 2 步'})
 assert.equal(K.activity([tool(1,'看了日程'),tool(2,'打开网页','error',1200)],false).more,'1 步没成 · 1.6 秒')
 assert.equal(K.activity([tool(1,'打开网页','error')],false).state,'error')
 // It tried again and it worked: the failure is not told on the folded line.
 const code=(seq,status)=>({...tool(seq,'算一算',status),name:'run_code'});assert.equal(K.activity([code(1,'error'),code(2,'done')],false).more,'');assert.match(K.activity([code(1,'done'),code(2,'error')],false).more,/^1 步没成/)
 const long=K.blocks('| 项目 | 变更后 | 增加 |\n|---|---:|---:|\n| 客厅 | 地板材料 14,040 + 铺装 1,620 + 自流平 1,008 | 5,256 |')[0];assert.deepEqual(long.align,['','','end'],'一整句话的列不靠右，免得压住旁边')
 assert.equal(K.activity([tool(1,'记日程','error')],false).more,'没成','没记上的事不说成「没查成」')
 assert.equal(K.secs(59600),'1 分 0 秒');assert.equal(K.secs(100),'')
})

test('对话按日子分组，置顶在最前',()=>{
 const now=new Date(2026,11,26,15),at=(m,d,y=2026)=>new Date(y,m-1,d,10).toISOString()
 const g=K.groups([{id:'a',updated:at(12,26)},{id:'b',updated:at(12,25)},{id:'c',updated:at(12,21)},{id:'d',updated:at(11,2)},{id:'e',updated:at(3,1,2025)},{id:'f',updated:at(1,1),pinned:true}],now)
 assert.deepEqual(g.map(x=>x.name+x.items.map(i=>i.id).join('')),['置顶f','今天a','昨天b','最近 7 天c','11 月d','2025 年e'])
})

test('文件：什么种类都收，只有空的和太大的发不了，各有一句人话',()=>{
 for(const [size,want] of [[10,/^$/],[0,/空文件/],[31*1024*1024,/30 MB/]])assert.match(K.fileProblem(size),want)
 assert.equal(K.MAX_FILES,200,'和服务端一次收的一样多')
 for(let i=0;i<200;i++)assert.match(K.newId('tn_'),/^[A-Za-z0-9_-]{8,64}$/)
})

test('哪张单子对应哪条记录；「问助手」的名字只按文字显示',()=>{
 for(const [act,want] of [['taskInfo:t1','task:t1'],['txDetail:w1','work:w1'],['day:todo:j1','todo:j1'],['co:event:e1','event:e1'],['co:entry:n1','entry:n1'],['asset:a1','asset:a1'],['slLesson:l1','lesson:l1'],['person:u1:2','person:u1'],['txBack:w1',''],['co:calendar',''],['oEntry',''],['',''],['constructor:x',''],['taskInfo:<x>','']])assert.equal(BossChat.refOf(act),want,act)
 const html=askButton('project:p1','"><img src=x>')
 assert.doesNotMatch(html,/<img/);assert.match(html,/data-act="chat:about"/);assert.match(html,/data-ref="project:p1"/)
 assert.match(BossChat.home(),/交代一件事/);assert.match(BossChat.home(),/data-act="chat:homeSend"/)
 assert.equal(BossChat.visible(),false)
})

test('页面地址和称呼：助手、日程、公司资产各有地址；没装行业包时用普通说法',()=>{
 for(const [view,hash] of [[12,'#assistant'],[13,'#calendar'],[14,'#company'],[2,'#library']]){assert.equal(routeOf({view,project:''}),hash);assert.equal(parseRoute(hash).view,view)}
 const was=globalThis.deskPrefs
 try{
  delete globalThis.deskPrefs;assert.deepEqual(deskTerms(),{project:'项目',library:'资料库',staff:'员工'})
  globalThis.deskPrefs={project:'工单'};assert.deepEqual(deskTerms(),{project:'工单',library:'资料库',staff:'员工'})
 }finally{if(was===undefined)delete globalThis.deskPrefs;else globalThis.deskPrefs=was}
 assert.equal(actorName('agent:内置助手'),'助手')
})

// Only the first lines of action() are run: whatever is not answered there ends in the marker at the switch.
function router(calls){
 const app=read('app.js'),from=app.indexOf('async function action(act,node)'),to=app.indexOf(' switch(kind){',from)
 const say=name=>(...a)=>{calls.push([name,...a.filter(x=>typeof x==='string')].join(' '))}
 const ctx={saving:false,showcase:false,moreRows:say('moreRows'),restoreEditor:say('restore'),sheetBack:say('back'),Settings:{act:say('Settings')},BossChat:{act:say('BossChat')},CompanyUI:{act:say('CompanyUI')},DayView:{act:say('DayView')},
  navigate:say('navigate'),showcaseGuide:say('x'),spaceSheet:say('space'),memoryInfo:say('memory'),inboxInfo:say('inbox'),previewReceipt:say('x'),showcaseReset:say('x'),Onboarding:{act:say('Onboarding')},slAction:say('sl'),txAction:say('tx'),managerAction:say('manager'),practiceAction:say('sk'),s:{jobs:[]},byId:()=>null,P:{},d:''}
 return new Function(...Object.keys(ctx),app.slice(from,to)+' return "switch"}\nreturn action')(...Object.values(ctx))
}
test('按钮分派：chat、co、setAll 先认全名，不会落进按前缀分的那些',async()=>{
 const calls=[],go=router(calls)
 for(const [act,want] of [['chat:open','BossChat open'],['co:event:e1','CompanyUI event e1'],['co:calendar','CompanyUI calendar'],['setAll:x','Settings setAll:x'],['set:ai:on','Settings set:ai:on'],['obBegin','Onboarding obBegin'],['oEntry','manager oEntry'],['oSettings','navigate settings'],['oSpace','space'],['skTab:0','sk skTab 0'],['txQueue','tx txQueue'],['slLibrary','sl slLibrary'],['day:help','DayView help']]){
  calls.length=0;await go(act,null);assert.equal(calls[0]?.trim(),want,act)
 }
 calls.length=0;assert.equal(await go('copyText'),'switch');assert.deepEqual(calls,[])
 assert.match(read('app.js'),/if\(key\.startsWith\('co'\)\)return CompanyUI\.submit\(form\.dataset\.form,form\)/)
})

function day(state,o={}){
 const ctx={globalThis:{deskPrefs:o.terms},brand:{name:'老街面馆'},d:'2026-12-20',s:state,space:'private',view:0,project:'',showcase:false,D:Dispatch,Practice,Owner,OwnerDay,shift,BossChat:{icon:'<svg></svg>',visible:()=>false,home:()=>'<section class="chHome"></section>'},
  CompanyUI:{homeAgenda:()=>'<section>日程块</section>',homeAlerts:()=>''},b:(label,act)=>'<button data-act="'+h(act)+'">'+h(label)+'</button>',ib:()=>'',ic:()=>'',h,logo:'',firmMark:()=>'',memberPhoto:()=>'',fmt:v=>v,wday:()=>'周日',ended:t=>t,justDoneStrip:()=>'',quietProjects:()=>[],undoList:()=>[],slOpenAct:e=>'slDetail:'+e.id,assetKind,businessPhoto:()=>'',...o.ctx}
 return new Function(...Object.keys(ctx),read('owner-day.js')+';return DayView')(...Object.values(ctx))
}
test('主菜单：七个去处加助手；手机底部只留五个，其余在「更多」里',()=>{
 const html=day(emptyState(),{terms:{project:'工单'}}).mast()
 const wide=[...html.matchAll(/class="navbtn[^"]*"[^>]*data-act="([^"]+)"/g)].map(m=>m[1])
 assert.deepEqual(wide,['nav:0','co:calendar','day:help','txQueue','nav:1','nav:3','co:ledgers','nav:9','day:menu'])
 assert.match(html,/>工单<\/span>/);assert.match(html,/>员工<\/span>/)
 const phone=[...html.matchAll(/class="(navbtn[^"]*)"/g)].filter(m=>!m[1].includes('dyWide'))
 assert.equal(phone.length,5)
 assert.match(html,/class="dyHelp"[^>]*data-act="day:help"[^>]*data-chat-door/)
 for(const [view,act] of [[2,'co:ledgers'],[14,'co:ledgers'],[13,'co:calendar'],[10,'nav:9']]){
  const at=day(emptyState(),{ctx:{view}}).mast()
  assert.match(at,new RegExp('class="navbtn chosen[^"]*" data-act="'+act+'"[^>]*aria-current="page"'),view+' → '+act)
 }
})
test('首页：日期和助手的输入框在最上面，左边是要处理的事，右边是日程和员工',()=>{
 const html=day(demoData('2026-12-20')).page()
 const order=['<h1>','chHome','待我处理','日程块','员工状态'].map(x=>html.indexOf(x))
 assert(order.every(x=>x>0));assert.deepEqual(order,[...order].sort((a,b)=>a-b))
 assert.doesNotThrow(()=>day(emptyState(),{ctx:{BossChat:undefined,CompanyUI:undefined}}).page())
})

test('第一次打开：行业从行业包来，通用包不用选；第一句话已经写好',()=>{
 const O=new Function('document','localStorage',read('onboarding.js')+'\nreturn Onboarding')({addEventListener(){}},undefined)
 assert.deepEqual(O.trades([{id:'g',name:'通用',base:true},{id:'food',name:'餐饮'},null,{id:'x'}]).map(x=>x.id),['food'])
 assert.deepEqual(O.trades(undefined),[])
 assert.equal(O.brings({ledgers:3,lessons:0,playbooks:2,routines:1}),'3 本台账、2 套做法、1 件定时的事')
 assert.equal(O.brings(null),'')
 assert.match(O.firstWords('老街面馆','餐饮'),/^我们是老街面馆，做餐饮的。/);assert.doesNotMatch(O.firstWords('',''),/undefined|，做的/)
 const own={space:'private',showcase:false},set={...emptyState(),company:{...emptyState().company,profile:{industry:'餐饮'}}}
 assert.equal(O.eligible(emptyState(),null,own),true);assert.equal(O.eligible(set,null,own),false,'换一台电脑打开，不再问一遍')
 assert.equal(O.eligible(set,{started:true},own),true,'填到一半刷新，回到这张卡')
})

test('整页脚本：新的部分都在里面，没有内联事件和动态执行',()=>{
 const html=build(true),code=html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>'))
 assert.doesNotThrow(()=>new Function(code))
 for(const name of ['ChatKit','BossChat','Onboarding','DayView'])assert.match(code,new RegExp('^const '+name+'=','m'))
 assert.doesNotMatch(source,/\beval\(|new Function|outerHTML|document\.write|\(\?<[=!]/)
 // HTML text is only ever made from the icon set and from the two builders that escape with h().
 assert.deepEqual([...source.matchAll(/innerHTML=([\w.]+)/g)].map(m=>m[1]).sort(),['askButton','chips_','shapes'])
 assert.deepEqual([...source.matchAll(/insertAdjacentHTML\('beforeend',(\w+)\)/g)].map(m=>m[1]),['line'])
 assert.equal(source.split('insertAdjacentHTML').length,2)
 for(const f of ['assistant.js','owner-day.js','onboarding.js'])assert.doesNotMatch(read(f),/设计所|所里|主理人|！/,f)
})

// ---------- the box he writes in: nothing he said or attached may get lost ----------
// The real chat on nodes that only remember what they were given. The server is `answer`, and its streams stay open until told.
function chatBox(answer=()=>null){
 class N{
  constructor(tag){Object.assign(this,{tag,k:[],parentNode:null,dataset:{},style:{setProperty(){}},attrs:{},className:'',value:'',hidden:false,on:{}});this.classList={add(){},remove(){},toggle(){},contains:()=>false};this.content={querySelector:()=>null}}
  put(x,at){if(typeof x==='string')x={textContent:x};x.parentNode?.drop?.(x);this.k.splice(at,0,x);x.parentNode=this}
  drop(x){this.k=this.k.filter(y=>y!==x)}
  append(...x){for(const y of x)this.put(y,this.k.length)} insertBefore(x,ref){const at=this.k.indexOf(ref);this.put(x,at<0?this.k.length:at)} replaceChildren(...x){this.k=[];this.append(...x)} remove(){this.parentNode?.drop(this)}
  get children(){return this.k.filter(x=>x instanceof N)} get firstChild(){return this.k[0]||null} get lastChild(){return this.k.at(-1)||null} get nextSibling(){const l=this.parentNode?.k||[];return l[l.indexOf(this)+1]||null}
  get textContent(){return this.k.map(x=>x.textContent).join('')} set textContent(v){this.k=[{textContent:String(v)}]}
  walk(){return this.children.flatMap(x=>[x,...x.walk()])} contains(x){return x===this||this.walk().includes(x)}
  querySelector(){return null} querySelectorAll(){return []} closest(){return null} setAttribute(k,v){this.attrs[k]=v} getAttribute(k){return this.attrs[k]??null} removeAttribute(){} addEventListener(k,f){this.on[k]=f}
  focus(){} select(){} setSelectionRange(){} getBoundingClientRect(){return {top:0,bottom:0,width:1,height:0}}
 }
 const area=()=>{const m={};return {getItem:k=>m[k]??null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>{delete m[k]}}},tab=area(),root=new N('body'),sent=[],streams=[],said=[],ups=[]
 const document={body:root,documentElement:new N('html'),activeElement:null,hidden:false,createElement:t=>new N(t),createTextNode:t=>({textContent:String(t)}),querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},main=new N('main')
 const fail=(m,status,data)=>Object.assign(Error(m),{human:true,status,data})
 const server=(path,body)=>{sent.push({path,body});return answer(path,body)}
 const api=async(p,o={})=>{p=p.replace('/api/v1/brain','');const r=o.method==='POST'?server(p,o.body):answer(p);if(r instanceof Error)throw r;return r||(p==='/status'?{state:'ready',starters:[],running:[]}:p==='/threads'?{items:[]}:{ok:true})}
 const fetch=async(url,o)=>{
  const body=o.body?JSON.parse(o.body):null,no=body&&server('/send',body);if(no instanceof Error)return {ok:false,status:no.status,json:async()=>({error:no.message,...no.data})}
  const got=[];let wake=null;const push=v=>{got.push(v);wake?.()},id=body?.id||/turns\/([^/]+)/.exec(url)[1];let n=0
  o.signal?.addEventListener('abort',()=>push(null))
  streams.push({id,say(...l){for(const e of l)push('data: '+JSON.stringify({n:++n,...e})+'\n\n')},done(text='好的'){this.say({t:'item',item:{seq:1,k:'text',text}},{t:'turn',turn:{id,status:'done'}},{t:'end',turn:{id,status:'done',items:[{seq:1,k:'text',text}]}})}})
  return {ok:true,status:200,body:{getReader:()=>({async read(){while(!got.length)await new Promise(r=>{wake=r});const v=got.shift();return v===null?{done:true}:{value:new TextEncoder().encode(v)}}})}}
 }
 class XMLHttpRequest{constructor(){this.upload={};this.status=201}open(){}setRequestHeader(k,v){if(k==='X-File-Name')this.name=decodeURIComponent(v)}send(){ups.push(this);const x={id:'fl_'+ups.length,kind:/\.txt$/.test(this.name)?'text':'file',note:/\.txt$/.test(this.name)?'':'这里还读不了。原件收下了'};this.responseText=JSON.stringify(x);if(!this.name.startsWith('慢'))setTimeout(()=>this.onload())}abort(){}}
 const env={h,b:()=>'',ic:()=>'',document,showcase:false,served:true,s:{},localSeat:true,location:{hostname:'127.0.0.1',hash:''},sessionStorage:tab,localStorage:area(),api,fetch,XMLHttpRequest,URL:{createObjectURL:()=>'',revokeObjectURL(){}},apiError:fail,authHeaders:()=>({}),deviceZoneHeaders:()=>({}),apiDenied:()=>null,connection(){},
  errorText:e=>e.message,plainError:t=>t,notice:t=>said.push(t),noticeAction(){},showError:e=>said.push(e.message),sheetShown:()=>false,dismissEditor(){},goto(){},history:{length:1,state:null},addEventListener(){},removeEventListener(){},requestAnimationFrame:f=>setTimeout(f,1),cancelAnimationFrame:clearTimeout,
  ResizeObserver:class{observe(){}},matchMedia:()=>({matches:false}),innerHeight:800,$:()=>main,isOpenEditor:()=>false,draw(){},motionOK:()=>false,space:'private',view:12,project:''}
 const chat=new Function(...Object.keys(env),source+'\nreturn BossChat')(...Object.values(env));chat.open({fresh:true})
 const all=()=>root.walk(),input=all().find(x=>x.id==='chatInput'),wait=(ms=30)=>new Promise(r=>setTimeout(r,ms)),find=c=>all().filter(x=>x.className.split(' ').includes(c))
 return {chat,sent,streams,said,ups,input,wait,find,fail,type(t){input.value=t;input.oninput()},enter(){input.onkeydown({key:'Enter',preventDefault(){}})},
  drop(...names){return find('chat').length,all().find(x=>x.id==='chat').on.drop({preventDefault(){},dataTransfer:{types:['Files'],files:names.map(n=>({name:n,size:9,type:''})),items:[]}})},
  dropItems(items){return all().find(x=>x.id==='chat').on.drop({preventDefault(){},dataTransfer:{types:['Files'],files:[],items:items.map(e=>({webkitGetAsEntry:()=>e}))}})}}
}
test('另一台设备上这个对话还在办：没发出去的话和正在打的都在输入框里',async()=>{
 let busy=true;const x=chatBox((p,body)=>p==='/send'&&busy&&body.text==='第一句'?Object.assign(x.fail('上一件事还在办',409),{data:{code:'running'}}):p.startsWith('/threads/')?{thread:{id:p.slice(9),title:'对话'},turns:[{id:'tn_phone00001',at:new Date().toISOString(),status:'running',user:{text:'手机上说的',files:[]},items:[]}]}:null)
 x.type('第一句');x.enter();x.type('又打了半句');await x.wait()
 assert.equal(x.input.value,'第一句\n又打了半句');assert.deepEqual(x.said,['这个对话里还有一件事在办'])
 for(const s of x.streams)s.done();await x.wait()
})
test('补充的一句没送到：回到输入框，排在正在打的前面；那件事刚好办完，就在原来的对话里接着问',async()=>{
 let mode=500;const x=chatBox(p=>p.endsWith('/steer')?x.fail(mode===500?'没有正常回应':'这件事已经办完了',mode):null)
 x.type('做份报价');x.enter();await x.wait();const first=x.sent[0].body.thread
 x.type('要含税价');x.enter();x.type('还有');await x.wait();assert.equal(x.input.value,'要含税价\n还有')
 mode=400;x.type('工期写 45 天');x.enter();x.streams[0].done();x.chat.open({fresh:true});await x.wait(600)
 const last=x.sent.filter(y=>y.path==='/send').at(-1).body;assert.equal(last.text,'工期写 45 天');assert.equal(last.thread,first)
 for(const s of x.streams)s.done();await x.wait()
})
test('助手正忙时发文件：不用守着，手上这件办完自己就发出去；说了先不发就不发',async()=>{
 const x=chatBox(),sends=()=>x.sent.filter(y=>y.path==='/send').map(y=>y.body)
 x.type('先算第一笔');x.enter();await x.wait()
 x.drop('旧合同.doc','说明.txt');await x.wait();assert.deepEqual(x.said,[])
 assert.match(x.find('chFiles')[0].textContent,/旧合同\.doc.*这里还读不了。原件收下了/)
 x.type('看看这两个');x.enter();await x.wait();assert.equal(sends().length,1);assert.match(x.find('chTip')[0].textContent,/手上这件办完，这些就接着发出去/)
 x.streams[0].done();await x.wait()
 assert.equal(sends().length,2);assert.equal(sends()[1].text,'看看这两个');assert.deepEqual(sends()[1].files,['fl_1','fl_2']);assert.equal(sends()[1].thread,sends()[0].thread);assert.equal(x.input.value,'')
 x.drop('慢慢传.zip');x.type('还有这个');x.enter();await x.wait();assert.deepEqual(x.said,['文件还在传，传完再发']);x.ups.at(-1).onload();await x.wait()
 x.enter();x.chat.act('notYet');x.streams[1].done();await x.wait();assert.equal(sends().length,2);assert.equal(x.input.value,'还有这个')
})
test('拖进来一个文件夹：里面的文件都加上，一层套一层也算',async()=>{
 const file=n=>({name:n,isDirectory:false,file:ok=>ok({name:n,size:5,type:''})}),dir=(n,l)=>({name:n,isDirectory:true,createReader:()=>{let left=[l.slice(0,1),l.slice(1),[]];return {readEntries:ok=>ok(left.shift()||[])}}})
 const x=chatBox();x.dropItems([dir('报价资料',[file('一层.txt'),dir('平面',[file('客厅.dwg'),file('.DS_Store')])]),file('说明.txt')]);await x.wait()
 assert.deepEqual(x.ups.map(u=>u.name).sort(),['一层.txt','客厅.dwg','说明.txt'].sort())
 x.dropItems([dir('空的',[])]);await x.wait();assert.deepEqual(x.said,['这个文件夹是空的'])
})
