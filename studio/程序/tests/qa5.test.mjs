// 第五轮浏览器验收里发现的问题，逐条落成用例（真实服务、mine 模式、复制粘贴与我的 AI 两条路）。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import vm from 'node:vm'
import {runTool} from '../src/gateway.mjs'
import {demoData,change,inboxLabel,today} from '../src/domain.mjs'
import {Practice} from '../src/practice.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {Owner} from '../src/owner.mjs'
import {AIPrompt} from '../src/ai-prompt.mjs'
import {app} from '../src/server.mjs'
const d='2026-12-20'
const src=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const step=(s,c,day=d)=>change(s,c,day,'c'+Math.random().toString(36).slice(2,8))
const ctx=s=>({state:s,day:d,scopes:['read','propose'],token:{id:'tok_t',name:'测试助手',projects:[]}})

test('采用的行业模板是经验：get_skill 也列出附带文件，get_skill_file 取得到（Blender 脚本）',()=>{
 let s=step(demoData(d),{type:'sk-adopt',pattern:'model-audit'})
 const e=Practice.entries(s).find(x=>x.src==='lesson'&&x.title==='跨项目家具模型尺度复核')
 assert(e,'采用后是一条经验')
 s=step(s,{type:'sk-file-add',skill:e.id,path:'references/ref.md',text:'圆桌直径 1400 mm'})
 for(const id of [e.id,'lesson:'+e.id]){
  const r=runTool('get_skill',{id},ctx(s))
  assert(r.ok,r.text);const paths=r.data.files.map(f=>f.path)
  assert(paths.includes('scripts/scale_check.py')&&paths.includes('references/ref.md'),JSON.stringify(paths))
  assert.match(r.text,/附带的文件（用 get_skill_file 取）/)
 }
 const py=runTool('get_skill_file',{id:'lesson:'+e.id,path:'scripts/scale_check.py'},ctx(s))
 assert(py.ok,py.text);assert.match(py.data.text,/未在 Blender 里实测/)
 const ref=runTool('get_skill_file',{id:e.id,path:'references/ref.md'},ctx(s))
 assert.equal(ref.data.text,'圆桌直径 1400 mm')
 assert.equal(runTool('get_skill_file',{id:e.id,path:'scripts/none.py'},ctx(s)).ok,false)
})

test('提议后来做不成了（等验收时改负责人）：放弃时也说清是哪件事',()=>{
 let s=demoData(d)
 const t=s.tasks.find(x=>x.state==='待验收')
 const item={id:'x1',kind:'update',payload:{ref:'task:'+t.id,owner:'u3'},source:{kind:'agent',name:'测试助手'},status:'open'}
 const label=inboxLabel(s,item,d)
 assert.match(label,new RegExp('^改「'+t.title.slice(0,10)))
 assert.match(label,/（来自测试助手）$/)
 for(const [kind,word] of [['review','验收'],['mark','标记'],['result','交回成果']])
  assert.match(inboxLabel(s,{...item,kind,payload:{ref:'task:'+t.id,verdict:'bogus',action:'bogus'}},d),new RegExp('^'+word+'「'))
})

test('给一条经验补案例：说法先讲要记的事，再说为什么单独记',()=>{
 let s=step(demoData(d),{type:'sk-adopt',pattern:'model-audit'})
 const e=Practice.entries(s).find(x=>x.src==='lesson')
 const r=runTool('propose',{items:[{kind:'case',payload:{skill:e.id,problem:'沙发导入后大了十倍',approach:'先查单位',result:'找到是厘米当成了米'}}]},{...ctx(s),propose:items=>({ids:items.map((_,i)=>'n'+i),msg:''})})
 assert.equal(r.data.added.length,1,JSON.stringify(r.data.rejected))
 assert.match(r.data.added[0].what,/^记一条经验：沙发导入后大了十倍；「跨项目家具模型尺度复核」本身是一条经验/)
})

// ---------- page pieces ----------
const h=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
function loadMyAI(extra={}){
 const store=new Map()
 const c={h,ic:()=>'',icon:()=>'',s:demoData(d),d,served:false,showcase:false,AIPrompt,Dispatch,Owner,console,setTimeout,
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))},
  document:{addEventListener(){},getElementById:()=>null,querySelector:()=>null},...extra}
 vm.createContext(c)
 vm.runInContext(src('my-ai.js')+'\n;globalThis.MyAI=MyAI',c)
 return c
}
test('复制粘贴记下的验收意见带上时间：署名和其他 AI 一样是「… 起草 · 今天 07:48」',async()=>{
 const saved=[]
 const c=loadMyAI({save:async cmd=>{saved.push(cmd)}})
 const f=c.MyAI.review('task:t2')
 assert(f)
 await f.apply({notes:'可以过',suggest:'pass'},f.parts[0],f)
 const note=saved.find(x=>x.type==='ai-note')
 assert(note,'记成 ai-note');assert.match(note.at,/^\d{4}-\d\d-\d\dT\d\d:\d\d/)
 assert.match(c.MyAI.when(note.at),/^今天 \d\d:\d\d$/)
})

test('待处理清单：整理的块按字、收件夹文件按 KB，简报和验收不写「3 字」',()=>{
 const code=src('my-ai.js')
 assert.doesNotMatch(code,/typeof j\.size==='number'\?' 字'/,'不再给所有数字加「字」')
 const sizeText=new Function(code.match(/ const sizeText=j=>\{[\s\S]*?\n  return ''\}/)[0].replace(' const sizeText=','return '))()
 const table=[[{kind:'extract',size:812},'812 字'],[{kind:'file',size:2048},'2 KB'],[{id:'file:a.txt',size:3*1048576},'3.0 MB'],[{kind:'brief',size:3},''],[{kind:'review',size:1},''],[{kind:'extract',size:0},'']]
 for(const [j,want] of table)assert.equal(sizeText(j),want,JSON.stringify(j))
})

test('导入第三步：等我的 AI 整理时状态是中文；交给我的 AI 不再说「规则先放进待确认」，离线页照旧先放规则',()=>{
 const code=src('chat-ui.js')
 assert.match(code,/waiting:'等你的 AI 来整理'/)
 assert.doesNotMatch(code,/规则先放进待确认，剩下的放进/)
 assert.match(code,/mine&&online\(\)\?'选「只按规则放进待确认」就直接放进去/)
 assert.match(code,/else if\(r\.batch\.status==='waiting'\)poll\(5000\)/)
})

test('待确认卡片：用的技能写名字（经验也认），老板写「老板自己」，标题里没有多余空格',()=>{
 const code=src('inbox-ui.js')
 assert.match(code,/Practice\.entries\(state\)\.find\(x=>x\.id===bare\)/)
 assert.doesNotMatch(code,/\['self','我自己'\]/)
 assert.doesNotMatch(code,/out\.what='改一下 '|'记下 '\+name|'作废 '\+name/)
})

// ---------- server: 复制给 AI 领到的内容不提 finish_job ----------
test('复制粘贴领活：内容里没有活的编号和 finish_job，结尾说「整段贴回工作台」；我的 AI 领的照旧',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'qa5-')),key=randomBytes(30).toString('hex')
 const server=app({folder,key,maintenance:false,transport:async()=>{throw Error('provider forbidden')}})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>server.close(()=>{rmSync(folder,{recursive:true,force:true});ok()})))
 const base='http://127.0.0.1:'+server.address().port
 const admin=(path,body)=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':'demo',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,body:await r.json()}))
 const day=today()
 // My AI (a connection) takes the brief: the queue wording, with the job id and finish_job.
 const tok=(await admin('/api/v1/gateway/tokens',{name:'老板的Claude',scope:'process',projects:[]})).body.token
 const mine=await fetch(base+'/api/v1/tools/take_job',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify({id:'brief:'+day})}).then(r=>r.json())
 assert(!mine.error,mine.error);assert.match(mine.text,/finish_job/);assert.match(mine.text,/活的编号：brief:/)
 // 复制给 AI on the page takes the review: no job id, no finish_job, ends with how to paste it back.
 const paste=await admin('/api/v1/queue/take',{id:'review:task:t2'})
 assert.equal(paste.status,200,JSON.stringify(paste.body))
 assert.doesNotMatch(paste.body.text,/finish_job|活的编号|前交回/)
 assert.match(paste.body.text,/整段贴回工作台/)
})
