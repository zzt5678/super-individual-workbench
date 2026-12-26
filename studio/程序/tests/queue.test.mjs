// 待处理 (SPEC2 3.2) and the tool layer of 3.3 / 3.4: job ids, the 收件夹 rules, leases, handing back once,
// per-item feedback, withdrawing, the 成果目录 and the 可取文件 switch. Loopback only, demo data, private
// temporary folders that are removed afterwards. No model is ever called.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,symlinkSync,existsSync,readdirSync,truncateSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {app} from '../src/server.mjs'
import {openStore} from '../src/store.mjs'
import {inboxNameProblem,scanInbox,parseJob,resultOf,proposalCheck,moveImported,INBOX_DIR,IMPORTED_DIR} from '../src/queue.mjs'
import {runTool,withdrawable,skillFiles,matchAdded} from '../src/gateway.mjs'
import {outputProblem,outputDir,collectOutputs,refDirName,OUT_DIR} from '../src/attachments.mjs'
import {demoData,today} from '../src/domain.mjs'
import {ChatParse} from '../src/chat-parse.mjs'
const d='2026-12-20'
const temp=(t,name)=>{const dir=mkdtempSync(join(tmpdir(),name));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
const ctx=(over={})=>({state:demoData(d),day:d,scopes:['read','propose'],token:{id:'tok_t',name:'测试助手',projects:[]},propose:()=>({ids:[],msg:''}),...over})

test('收件夹文件名：只收常见文字格式，不收隐藏文件、带路径的名字和别的类型',()=>{
 const cases=[['聊天记录.txt',''],['往年项目.csv',''],['导出.html',''],['a.htm',''],['群聊.json',''],['笔记.MD',''],
  ['.隐藏.txt','隐藏'],['../etc.txt','符号'],['a/b.txt','符号'],['a\\b.txt','符号'],['c:x.txt','符号'],['msg.db','只导入'],['表.xlsx','只导入'],['无后缀','只导入'],['',''+'太长'],['x'.repeat(121)+'.txt','太长']]
 for(const [name,want] of cases){const r=inboxNameProblem(name);if(want)assert.match(r,new RegExp(want),name);else assert.equal(r,'',name)}
})
test('活的编号：四种格式，其它一律不认',()=>{
 const cases=[['extract:cb_0123456789ab#0',{kind:'extract',batch:'cb_0123456789ab',part:0}],['review:task:t2',{kind:'review',ref:'task:t2'}],['review:work:w_1-a',{kind:'review',ref:'work:w_1-a'}],['brief:2026-12-21',{kind:'brief',day:'2026-12-21'}],['file:聊天.txt',{kind:'file',name:'聊天.txt'}],
  ['file:../x.txt',null],['file:.x.txt',null],['extract:cb_x#0',null],['review:todo:x',null],['brief:21号',null],['nope',null],['',null]]
 for(const [id,want] of cases)assert.deepEqual(parseJob(id),want,id)
})
test('交回内容的整理：三种活各自的写法、内置 AI 的写法和带围栏的文字都认，缺东西说清楚',()=>{
 const ok=[
  ['extract',{items:[{kind:'task'}]},r=>r.items.length===1],
  ['extract',[{kind:'memory'}],r=>r.items.length===1],
  ['extract','好的，结果如下：\n```json\n{"items":[]}\n```\n',r=>r.items.length===0],
  ['review',{notes:'尺寸齐了',suggest:'pass'},r=>r.notes==='尺寸齐了'&&r.suggest==='pass'],
  ['review',{verdict:'return',checks:[{item:'拉椅空间',status:'missing',note:'没标'}],reasons:['拉椅空间没标']},r=>r.suggest==='return'&&/拉椅空间/.test(r.notes)&&r.reason==='拉椅空间没标'],
  ['review','看过了，交回的平面图齐全。',r=>r.notes==='看过了，交回的平面图齐全。'&&r.suggest===''],
  ['brief',{text:'先看灰鲸的平面图',first:'task:t2'},r=>r.first==='task:t2'],
  ['brief','```\n{"first":"task:t2","reason":"今天到期"}\n```',r=>r.text==='今天到期'&&r.first==='task:t2']
 ]
 for(const [kind,v,check] of ok)assert(check(resultOf(kind,v)),kind+' '+JSON.stringify(v))
 const bad=[['extract','随便写写',/items/],['extract',{list:[]},/items/],['review',{notes:''},/notes 是空的/],['review',{notes:'x',suggest:'maybe'},/suggest 只能是/],['review',{notes:'x',suggest:'return'},/退回原因/],['brief',{first:'task:t2'},/text 是空的/],['brief',[],/result 要写成/]]
 for(const [kind,v,re] of bad)assert.throws(()=>resultOf(kind,v),re,kind+' '+JSON.stringify(v))
})
test('提议逐条反馈：缺信息的不入账，说清缺什么；入账的写明会发生什么',()=>{
 const s=demoData(d)
 let sent=null
 const c=ctx({state:s,propose:items=>{sent=items;return {ids:items.map((_,i)=>'x'+i),msg:''}}})
 // The three Fable tried on purpose: no content, a person who does not exist, a client requirement without a project.
 const bad=runTool('propose',{items:[{kind:'task',payload:{owner:'灰鲸'}},{kind:'task',payload:{body:'画立面',owner:'访客丙'}},{kind:'requirement',payload:{body:'吊灯不要太低'}}]},c)
 assert(bad.ok);assert.equal(sent,null,'一条都不合格时不碰待确认')
 assert.deepEqual(bad.data.added,[]);assert.deepEqual(bad.data.rejected.map(x=>x.index),[0,1,2])
 for(const x of bad.data.rejected)assert(x.problems.length&&x.problems.every(p=>typeof p==='string'&&p.length>2))
 assert.match(bad.text,/一条都没有放进/)
 const odd=runTool('propose',{items:[{kind:'nonsense',payload:{x:1}}]},c)
 assert.deepEqual(odd.data.rejected.map(x=>x.index),[0],'不认识的 kind 也逐条说明')
 const two=runTool('propose',{items:[{kind:'requirement',payload:{body:'吊灯不要太低'}},{kind:'task',payload:{body:'把餐厅立面的插座补上',owner:'灰鲸',project:'光影庭院'}}]},c)
 assert.deepEqual(two.data.added.map(x=>[x.index,x.id]),[[1,'x0']]);assert.match(two.data.added[0].what,/灰鲸/)
 assert.deepEqual(two.data.rejected.map(x=>x.index),[0])
 assert.equal(sent.length,1)
 // A duplicate (no id back from the inbox) is reported, not silently dropped.
 const dup=runTool('propose',{items:[{kind:'memory',payload:{text:'报价单一律发 PDF'}}]},ctx({state:s,propose:()=>({ids:[null],msg:''})}))
 assert.match(dup.data.rejected[0].problems[0],/重复/)
 // New kinds are checked too: a review without a ref never reaches the boss.
 const review=runTool('propose',{items:[{kind:'review',payload:{verdict:'pass'}}]},ctx({state:s,propose:()=>{throw Error('不该调用')}}))
 assert.deepEqual(review.data.rejected.map(x=>x.index),[0])
})
test('入账的提议按顺序对回 id（重复的为空）',()=>{
 const items=[{kind:'memory',payload:{text:'a'},quote:''},{kind:'memory',payload:{text:'b'},quote:''},{kind:'task',payload:{body:'c'},quote:'q'}]
 const after={inbox:[{id:'n3',kind:'task',payload:{body:'c'},quote:'q'},{id:'n1',kind:'memory',payload:{text:'a'},quote:''},{id:'old',kind:'memory',payload:{text:'b'},quote:''}]}
 assert.deepEqual(matchAdded(new Set(['old']),after,items),['n1',null,'n3'])
})
test('撤回：只能撤自己这个连接提的、还没处理的',()=>{
 // by is the connection that proposed it (inbox-add {by}), the same field inbox-withdraw checks.
 const s={inbox:[
  {id:'a',status:'open',source:{kind:'agent',name:'Codex'},via:'外部助手 · Codex',by:'Codex'},
  {id:'b',status:'open',source:{kind:'agent',name:'Claude'},via:'外部助手 · Claude',by:'Claude'},
  {id:'c',status:'accepted',source:{kind:'agent',name:'Codex'},via:'外部助手 · Codex',by:'Codex'},
  {id:'e',status:'rejected',source:{kind:'agent',name:'Codex'},via:'外部助手 · Codex',by:'Codex'},
  {id:'f',status:'open',source:{kind:'chat',name:'群 · Codex 整理'},via:'我的 AI · Codex',by:'Codex'},
  {id:'g',status:'open',source:{kind:'chat',name:'群'},via:'聊天导入',by:'聊天导入'},
  {id:'h',status:'open',source:{kind:'agent',name:'Codex'},via:'外部助手 · Codex',by:'别人'}
 ]}
 const r=withdrawable(s,['a','b','c','e','f','g','h','zz'],'Codex')
 assert.deepEqual(r.mine,['a','f'])
 assert.deepEqual(Object.fromEntries(r.refused.map(x=>[x.id,x.why])),{b:'不是这个连接提的，撤不了',c:'老板已经确认了，撤不了',e:'已经处理过了',g:'不是这个连接提的，撤不了',h:'不是这个连接提的，撤不了',zz:'没有这条提议'})
})
test('成果目录：只收目录里的普通文件，逃不出去',t=>{
 const folder=temp(t,'out-'),outside=temp(t,'outside-')
 const dir=outputDir(folder,'task:t2',{create:true})
 assert.equal(dir,join(folder,OUT_DIR,'task-t2'))
 assert.equal(refDirName('work:w_1'),'work-w_1');assert.equal(refDirName('task:../x'),'');assert.equal(refDirName('todo:x'),'');assert.equal(outputDir(folder,'x'),'')
 writeFileSync(join(dir,'平面图.pdf'),'%PDF-1.4 test')
 writeFileSync(join(dir,'假的.pdf'),'not a pdf')
 writeFileSync(join(dir,'空.txt'),'')
 writeFileSync(join(dir,'.隐藏.pdf'),'%PDF')
 writeFileSync(join(dir,'脚本.sh'),'echo')
 mkdirSync(join(dir,'子目录.pdf'))
 writeFileSync(join(outside,'秘密.txt'),'secret')
 symlinkSync(join(outside,'秘密.txt'),join(dir,'链接.txt'))
 const cases=[['平面图.pdf',''],['../task-t2/平面图.pdf','只写文件名'],['/etc/passwd','只写文件名'],['..','只写文件名'],['.隐藏.pdf','只写文件名'],['脚本.sh','不能收'],['没有.pdf','没有'],['链接.txt','不是普通文件'],['子目录.pdf','不是普通文件'],['空.txt','空文件'],[42,'只写文件名']]
 for(const [name,want] of cases){const r=outputProblem(folder,'task:t2',name);if(want)assert.match(r,new RegExp(want),String(name));else assert.equal(r,'',String(name))}
 assert.match(outputProblem(folder,'bad','平面图.pdf'),/编号不对/)
 // The whole 成果 folder of one item pointing elsewhere is refused as well.
 mkdirSync(join(outside,'x'));writeFileSync(join(outside,'x','a.pdf'),'%PDF-1.4')
 symlinkSync(join(outside,'x'),join(folder,OUT_DIR,'task-t9'))
 assert.match(outputProblem(folder,'task:t9','a.pdf'),/不在成果目录里/)
 // Stored as attachments of the space (content checked, same file stored once).
 const store=openStore(join(folder,'db'))
 t.after(()=>store.close())
 const got=collectOutputs(store,'demo',folder,'task:t2',['平面图.pdf'])
 assert.equal(got.length,1);assert.match(got[0].id,/^blob_/);assert.equal(got[0].name,'平面图.pdf')
 assert.equal(collectOutputs(store,'demo',folder,'task:t2',['平面图.pdf'])[0].id,got[0].id)
 assert.throws(()=>collectOutputs(store,'demo',folder,'task:t2',['假的.pdf']),/不一致/)
 assert.throws(()=>collectOutputs(store,'demo',folder,'task:t2',['链接.txt']),/不是普通文件/)
 assert.throws(()=>collectOutputs(store,'demo',folder,'task:t2',Array(10).fill('平面图.pdf')),/最多/)
})
test('收件夹扫描：普通文件进队列，链接、隐藏、超大、不认识的类型列为跳过；导入后移走不覆盖',t=>{
 const folder=temp(t,'inbox-'),outside=temp(t,'outside-'),dir=join(folder,INBOX_DIR)
 assert.deepEqual(scanInbox(folder).files,[])
 mkdirSync(dir)
 writeFileSync(join(dir,'群聊.txt'),'我  09:12\n明天交图')
 writeFileSync(join(dir,'.DS_Store'),'x')
 writeFileSync(join(dir,'archive.db'),'SQLite format 3')
 writeFileSync(join(dir,'空.txt'),'')
 writeFileSync(join(dir,'大.txt'),'');truncateSync(join(dir,'大.txt'),31*1024*1024)
 writeFileSync(join(outside,'x.txt'),'x');symlinkSync(join(outside,'x.txt'),join(dir,'链接.txt'))
 mkdirSync(join(dir,IMPORTED_DIR))
 const r=scanInbox(folder)
 assert.deepEqual(r.files.map(f=>f.name),['群聊.txt'])
 assert.deepEqual(Object.fromEntries(r.skipped.map(x=>[x.name,x.why])),{'archive.db':'只导入 txt、csv、html、htm、json、jsonl、ndjson、log、md 文件；表格请另存为 CSV','大.txt':'超过 30 MB，请分几个文件','空.txt':'空文件','链接.txt':'不是普通文件'})
 assert.equal(moveImported(folder,'群聊.txt'),'群聊.txt')
 writeFileSync(join(dir,'群聊.txt'),'again')
 assert.equal(moveImported(folder,'群聊.txt'),'群聊 (2).txt')
 assert.deepEqual(readdirSync(join(dir,IMPORTED_DIR)).sort(),['群聊 (2).txt','群聊.txt'])
})
test('技能附带文件与取资料文件：路径只能是包里列出的，不外发的取不到，要打开「可取文件」',()=>{
 const s=demoData(d)
 const dining=s.practice.skills.find(f=>f.id==='dining')
 assert(skillFiles(s,dining).some(f=>f.path==='references/check.md'))
 // Practice.skillFiles gives the skill's own files and the generated check files; paths are checked again here.
 const own={...dining,files:[{path:'../etc/passwd',text:'x',bytes:1},{path:'scripts/a.py',text:'print(1)',bytes:8},{path:'scripts/../../x',text:'x',bytes:1},{path:'other/x',text:'x',bytes:1},{path:'assets/m.blend',file:'blob_abc',bytes:9}]}
 const s2={...s,practice:{...s.practice,skills:s.practice.skills.map(f=>f.id==='dining'?own:f)}}
 const paths=skillFiles(s2,own).map(f=>f.path)
 for(const p of ['scripts/a.py','assets/m.blend','references/check.md'])assert(paths.includes(p),p)
 for(const p of ['../etc/passwd','scripts/../../x','other/x'])assert(!paths.includes(p),p)
 assert.equal(skillFiles(s2,own).find(f=>f.path==='assets/m.blend').file,'blob_abc')
 const written=[]
 const c=ctx({state:s,materialize:(sub,name,bytes)=>{written.push([sub,name,bytes.length]);return '/tmp/x/'+sub+'/'+name},readBlob:id=>id==='blob_t'?Buffer.from('v 0 0 0\n'):id==='blob_h'?Buffer.from('secret'):null})
 const f=runTool('get_skill_file',{id:'dining',path:'references/check.md'},c)
 assert(f.ok,f.text);assert(f.data.text.length>10&&f.data.localPath.endsWith('check.md'))
 for(const [args,re] of [[{id:'dining',path:'../../etc/passwd'},/没有附带/],[{id:'dining',path:'scripts/none.py'},/没有附带/],[{id:'nope',path:'references/check.md'},/没找到这条技能/]])assert.match(runTool('get_skill_file',args,c).text,re)
 const get=runTool('get_skill',{id:'dining'},c)
 assert(get.data.files.some(x=>x.path==='scripts/check.mjs'&&x.bytes>0))
 // 可取文件
 Object.assign(s.assets.find(a=>a.id==='a1'),{file:'blob_t',filename:'table.obj'})
 Object.assign(s.assets.find(a=>a.id==='a12'),{file:'blob_h',filename:'dining.dxf'})
 const fc=ctx({...c,state:s,scopes:['read','files']})
 assert.match(runTool('get_asset_file',{id:'a1'},ctx({...c,state:s})).text,/可取文件/)
 const a=runTool('get_asset_file',{id:'a1'},fc)
 assert(a.ok,a.text);assert.equal(a.data.name,'table.obj');assert.equal(a.data.text,'v 0 0 0\n');assert.equal(a.data.url,'/api/v1/asset-files/a1');assert.deepEqual(a.files,['blob_t'])
 const cases=[['a12',/不能给外部助手/],['a5',/不能给外部助手/],['a0',/只有文字说明/],['zz',/没找到/],['a2',/没有存进工作台/]]
 for(const [id,re] of cases)assert.match(runTool('get_asset_file',{id},fc).text,re,id)
 assert.match(runTool('get_asset_file',{id:'a9'},fc).text,/没有存进工作台/)
 assert.match(runTool('get_asset_file',{id:'a1'},{...fc,token:{id:'t',name:'x',projects:['p9']}}).text,/没找到/)
 assert(!written.some(w=>w[0]==='asset-a12'))
})
test('干活材料包：要求、退回原因、全部技能目录、成果目录和怎么交回；限定项目的连接拿不到别的项目',()=>{
 const s=demoData(d)
 const c=ctx({state:s,outDir:ref=>'/数据/成果/'+ref.replace(':','-'),scopes:['read','propose']})
 const r=runTool('get_work_pack',{ref:'task:t2'},c)
 assert(r.ok,r.text)
 for(const w of ['复核餐厅平面图','请对照现场记录检查拉椅空间','skill:dining','skill:scale','skill:garden','/数据/成果/task-t2','"kind":"result"','skill-use'])assert(r.text.includes(w),w)
 assert.equal(r.data.outDir,'/数据/成果/task-t2')
 assert.equal(runTool('get_context_pack',{scope:'work',id:'task:t2'},c).data.text,r.text)
 const limited=ctx({state:s,token:{id:'t',name:'x',projects:['p1']}})
 assert.equal(runTool('get_work_pack',{ref:'task:t2'},limited).ok,false)
 assert.equal(runTool('get_work',{ref:'task:t2'},limited).ok,false)
 const w=runTool('get_work',{ref:'task:t2'},c).data
 assert.equal(w.title,'复核餐厅平面图 v03');assert(w.skills.some(x=>x.id==='dining'))
 for(const x of ['茶室隔扇节点','光影客厅概念稿'])assert(!r.text.includes(x))
})
test('收不了文件时（离线、没有数据目录）成果提议直接说明，不假装收下',()=>{
 const r=runTool('propose',{items:[{kind:'result',payload:{ref:'task:t2',text:'做好了',files:['a.pdf']}}]},ctx({propose:()=>{throw Error('不该调用')}}))
 assert.match(r.data.rejected[0].problems.join(''),/发给老板|不认识/)
 const r2=runTool('propose',{items:[{kind:'result',payload:{ref:'task:t2',text:'做好了',files:['../a.pdf']}}]},ctx({outputProblem:(ref,n)=>outputProblem('/nonexistent',ref,n),propose:()=>{throw Error('不该调用')}}))
 assert.match(r2.data.rejected[0].problems.join(''),/只写文件名/)
})
test('提议的检查：缺省时退回现有校验，认不出的种类照实说',()=>{
 const s=demoData(d)
 const cases=[[{kind:'task',payload:{}},false],[{kind:'task',payload:{body:'画立面',owner:'灰鲸'}},true],[{kind:'memory',payload:{text:'报价一律发 PDF'}},true],[{kind:'nonsense',payload:{}},false],[{kind:'task',payload:null},false]]
 for(const [item,ok] of cases){const r=proposalCheck(s,{...item,source:{kind:'agent',name:'x',ref:''}},d);assert.equal(r.ok,ok,JSON.stringify(item));if(!ok)assert(r.problems.length);else assert(r.what)}
})

// ---------- over HTTP: the queue end to end ----------
async function boot(t){
 const folder=mkdtempSync(join(tmpdir(),'queue-')),key=randomBytes(30).toString('hex')
 const server=app({folder,key,maintenance:false,transport:async()=>{throw Error('provider forbidden')}})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>server.close(()=>{rmSync(folder,{recursive:true,force:true});ok()})))
 const base='http://127.0.0.1:'+server.address().port
 const admin=(path,body,space='demo')=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,body:await r.json()}))
 const mint=async(name,scope='read',space='demo',extra={})=>{const r=await admin('/api/v1/gateway/tokens',{name,scope,projects:[],...extra},space);assert.equal(r.status,201,JSON.stringify(r.body));return r.body.token}
 const tool=(token,name,args={})=>fetch(base+'/api/v1/tools/'+name,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args)}).then(async r=>({status:r.status,body:await r.json()}))
 return {server,base,key,folder,admin,mint,tool}
}
test('待处理：验收意见与简报（我的 AI 方式）、租约、交两次不重复、范围、页面复制粘贴',async t=>{
 const {folder,admin,mint,tool,server}=await boot(t)
 const day=today()
 const st=await admin('/api/v1/ai/status')
 assert.equal(st.body.mode,'mine','没有内置模型时按「我的 AI」运转')
 const A=await mint('Claude','process'),B=await mint('Codex','process'),P=await mint('只提议','propose')
 // scope: a propose-only connection cannot take jobs
 assert.equal((await tool(P,'get_queue')).status,403)
 assert.match((await tool(P,'get_queue')).body.error,/可以替我整理/)
 const q=(await tool(A,'get_queue')).body.data
 const ids=q.jobs.map(j=>j.id)
 assert(ids.includes('brief:'+day),JSON.stringify(ids));assert(ids.includes('review:task:t2'))
 assert(!ids.some(i=>i.startsWith('file:')),'演示空间不导入收件夹')
 const took=(await tool(A,'take_job',{id:'review:task:t2'})).body
 assert.match(took.text,/待处理 · 写验收意见/);assert.match(took.text,/finish_job/);assert(took.data.lease.until)
 assert.match(took.text,/<<<数据/)
 // another connection cannot take or hand back a job under lease
 const other=await tool(B,'take_job',{id:'review:task:t2'})
 assert.equal(other.status,409);assert.match(other.body.error,/Claude」正在处理/)
 assert.match((await tool(B,'finish_job',{id:'review:task:t2',result:{notes:'x'}})).body.error,/正在处理/)
 // a broken result says what is missing and leaves the job open
 assert.match((await tool(A,'finish_job',{id:'review:task:t2',result:{notes:'x',suggest:'return'}})).body.error,/退回原因/)
 const done=await tool(A,'finish_job',{id:'review:task:t2',result:{notes:'平面图三版齐了，拉椅空间没标尺寸',suggest:'return',reason:'请标出两侧拉椅空间'}})
 assert.equal(done.status,200,JSON.stringify(done.body));assert.equal(done.body.data.note.suggest,'return')
 const again=await tool(A,'finish_job',{id:'review:task:t2',result:{notes:'再交一次'}})
 assert.equal(again.body.data.duplicate,true)
 assert(!(await tool(A,'get_queue')).body.data.jobs.some(j=>j.id==='review:task:t2'),'交回后不再出现')
 // an expired lease goes back to the queue
 await tool(A,'take_job',{id:'brief:'+day})
 server.studio.store.db.prepare('UPDATE queue_leases SET until=0').run()
 const late=await tool(B,'take_job',{id:'brief:'+day})
 assert.equal(late.status,200,JSON.stringify(late.body));assert.match(late.body.text,/写今日简报/)
 // the page: list with the last run, then hand back a pasted answer (fenced JSON) for the brief
 const page=await admin('/api/v1/queue')
 assert.equal(page.body.hasProcessToken,true);assert.equal(page.body.lastRun.by,'Claude');assert(page.body.counts.total>=0)
 assert.equal((await admin('/api/v1/queue/finish',{id:'brief:'+day,result:'```json\n{"text":"先看灰鲸的平面图","first":"task:t2"}\n```'})).status,409,'Codex 还拿着租约')
 server.studio.store.db.prepare('UPDATE queue_leases SET until=0').run()
 const pasted=await admin('/api/v1/queue/finish',{id:'brief:'+day,result:'```json\n{"text":"先看灰鲸的平面图","first":"task:nope"}\n```'})
 assert.equal(pasted.status,200,JSON.stringify(pasted.body));assert.match(pasted.body.warn,/first/)
 // modes: off takes the drafts away from the queue, builtin without a model runs as mine
 assert.equal((await admin('/api/v1/ai/mode',{mode:'nope'})).status,400)
 assert.equal((await admin('/api/v1/ai/mode',{mode:'off'})).body.mode,'off')
 assert(!(await tool(A,'get_queue')).body.data.jobs.some(j=>j.kind==='review'||j.kind==='brief'))
 const run=await admin('/api/v1/ai/run',{purpose:'brief',input:{}})
 assert.equal(run.status,409);assert.equal(run.body.code,'mode')
 // chosen 我的 AI: an import without any AI choice waits for it; 先不用 AI keeps the rules-only import
 const plain=await admin('/api/v1/chat/batches',{name:'规则',source:'chat',text:'[2026-12-01 09:00] 橙鹿：好的，我周四上午发你'})
 assert.equal(plain.body.batch.status,'done')
 await admin('/api/v1/ai/mode',{mode:'mine'})
 const waits=await admin('/api/v1/chat/batches',{name:'等我的 AI',source:'chat',text:'[2026-12-02 09:00] 蓝雀：岩板报价 680 一平'})
 assert.equal(waits.body.batch.status,'waiting');assert.equal(waits.body.mine,true)
 const opt=await admin('/api/v1/chat/batches',{name:'只要规则',source:'chat',text:'[2026-12-03 09:00] 蓝雀：明天进场',ai:{mine:false}})
 assert.equal(opt.body.batch.status,'done')
 // a waiting import can still be finished by the rules alone
 assert.equal((await admin('/api/v1/chat/batches/'+waits.body.batch.id+'/rules',{})).body.batch.status,'done')
 assert.equal((await admin('/api/v1/ai/mode',{mode:'builtin'})).body.mode,'mine')
 // a connection limited to one project only gets review jobs of that project
 const L=(await admin('/api/v1/gateway/tokens',{name:'限定',scope:'process',projects:['p1']})).body.token
 assert((await tool(L,'get_queue')).body.data.jobs.every(j=>j.kind==='review'))
 assert.equal((await tool(L,'take_job',{id:'brief:'+day})).status,403)
 assert.equal((await tool(L,'take_job',{id:'review:task:t2'})).status,409,'别的项目的验收意见领不到')
 assert.equal((await tool(L,'finish_job',{id:'review:task:t0',result:{notes:'x'}})).status,409,'不等验收的事交不了')
 assert.equal((await tool(A,'take_job',{id:'file:../../x.txt'})).status,400)
 void folder
})
test('待处理：导入交给我的 AI，按块领、逐条反馈、交两次不重复；收件夹的文件领走时导入并移走',async t=>{
 const {folder,admin,mint,tool}=await boot(t)
 const day=today()
 const text=ChatParse.sample(day)
 const imp=await admin('/api/v1/chat/batches',{name:'设计组群',source:'chat',text,ai:{mine:true}})
 assert.equal(imp.status,201,JSON.stringify(imp.body));assert.equal(imp.body.batch.status,'waiting');assert(imp.body.parts>=1)
 assert.equal(imp.body.added,0,'规则提议跟着这一块一起进待确认')
 const A=await mint('Claude','process')
 const job=(await tool(A,'get_queue')).body.data.jobs.find(j=>j.kind==='extract')
 assert(job,'导入的块在待处理里')
 const took=(await tool(A,'take_job',{id:job.id})).body
 assert.match(took.text,/聊天记录或资料/);assert.match(took.text,/橙鹿/);assert.match(took.text,/"items"/)
 const fin=await tool(A,'finish_job',{id:job.id,result:{items:[
  {kind:'waiting',payload:{who:'橙鹿',body:'光影庭院餐厅的软装方案',project:'光影庭院'},quote:'好的，我周四上午发你',speaker:'橙鹿',confidence:0.9},
  {kind:'task',payload:{owner:'蓝雀'},quote:'麻烦明天把进场照片发群里'},
  {kind:'oops',payload:{}}
 ]}})
 assert.equal(fin.status,200,JSON.stringify(fin.body))
 assert.deepEqual(fin.body.data.rejected.map(x=>x.index).sort(),[1,2]);assert(fin.body.data.rejected.every(x=>x.problems.length))
 const state=(await admin('/api/v1/state')).body.state
 const mine=state.inbox.filter(x=>x.status==='open'&&x.via==='我的 AI · Claude')
 assert(mine.length>=1&&mine.every(x=>x.source.kind==='chat'&&x.source.ref.startsWith('chat:'+imp.body.batch.id+'#')&&/Claude 整理/.test(x.source.name)))
 // 规则找到的候选随材料一起给了 AI（take_job），它没收的不会被塞进待确认（盲测 F1）。
 assert.match(took.text,/规则先找到的候选/)
 assert(!state.inbox.some(x=>x.status==='open'&&x.via==='聊天导入'),'AI 没收的规则候选不进待确认')
 assert.match(fin.body.text,/规则候选里你没收的 \d+ 条，不会放进待确认/)
 assert(mine.every(x=>x.confidence<0.8),'我的 AI 的提议不进「把握高的全部确认」')
 assert.equal((await tool(A,'finish_job',{id:job.id,result:{items:[]}})).body.data.duplicate,true)
 const b=(await admin('/api/v1/chat/batches/'+imp.body.batch.id)).body.batch
 if(imp.body.parts===1)assert.equal(b.status,'done')
 // 收件夹: only the 正式 space; a file is imported when taken and moved to 已导入
 const dir=join(folder,INBOX_DIR);mkdirSync(dir,{recursive:true})
 writeFileSync(join(dir,'项目群.txt'),text.replace(/周四/g,'周五'))
 writeFileSync(join(dir,'.隐藏.txt'),'x')
 const Pv=await mint('正式','process','private')
 const files=(await tool(Pv,'get_queue')).body.data.jobs.filter(j=>j.kind==='file')
 assert.deepEqual(files.map(j=>j.id),['file:项目群.txt'])
 const got=(await tool(Pv,'take_job',{id:'file:项目群.txt'})).body
 assert.equal(got.data.kind,'extract',JSON.stringify(got.data).slice(0,300));assert.match(got.text,/已导入「项目群.txt」/)
 assert(!existsSync(join(dir,'项目群.txt'))&&existsSync(join(dir,IMPORTED_DIR,'项目群.txt')))
 assert.equal((await tool(Pv,'take_job',{id:'file:项目群.txt'})).status,404)
 const folderInfo=await admin('/api/v1/inbox-folder',undefined,'private')
 assert.equal(folderInfo.body.folder,dir)
})
test('撤回与 HTTP 上的可取文件开关',async t=>{
 const {admin,mint,tool,base}=await boot(t)
 const A=await mint('Claude','propose'),B=await mint('Codex','propose')
 const r=(await tool(A,'propose',{items:[{kind:'memory',payload:{text:'报价单一律发 PDF'}},{kind:'memory',payload:{text:'周五下午不开会'}}]})).body.data
 assert.equal(r.added.length,2)
 const [first,second]=r.added.map(x=>x.id)
 const no=(await tool(B,'withdraw_proposal',{ids:[first]})).body.data
 assert.deepEqual(no.withdrawn,[]);assert.match(no.refused[0].why,/不是这个连接/)
 const yes=(await tool(A,'withdraw_proposal',{ids:[first,'nope']})).body.data
 assert.deepEqual(yes.withdrawn,[first]);assert.equal(yes.refused[0].id,'nope')
 const open=(await admin('/api/v1/state')).body.state.inbox.filter(x=>x.status==='open').map(x=>x.id)
 assert(!open.includes(first)&&open.includes(second))
 // the same proposal sent again is not brought back by the withdrawn one's key, nor duplicated
 const again=(await tool(A,'propose',{items:[{kind:'memory',payload:{text:'周五下午不开会'}}]})).body.data
 assert.equal(again.added.length,0);assert.match(again.rejected[0].problems[0],/提过了/)
 // 可取文件: off by default, switched on per connection
 const R=await mint('看资料','read')
 const off=await fetch(base+'/api/v1/asset-files/a1',{headers:{Authorization:'Bearer '+R}})
 assert.equal(off.status,403)
 const list=(await admin('/api/v1/gateway/tokens')).body.items
 const id=list.find(x=>x.name==='看资料').id
 assert.equal(list.find(x=>x.name==='看资料').files,false)
 const flags=await admin('/api/v1/gateway/tokens/'+id+'/flags',{files:true})
 assert.equal(flags.body.items.find(x=>x.id===id).files,true)
 assert.equal((await admin('/api/v1/gateway/tokens/'+id+'/flags',{scope:'admin'})).status,400)
 assert.equal((await fetch(base+'/api/v1/asset-files/a12',{headers:{Authorization:'Bearer '+R}})).status,404,'不外发的取不到')
 assert.equal((await fetch(base+'/api/v1/asset-files/a0',{headers:{Authorization:'Bearer '+R}})).status,404,'没有文件的资料')
 const tools=(await fetch(base+'/api/v1/tools',{headers:{Authorization:'Bearer '+R}}).then(r=>r.json())).tools.map(x=>x.name)
 assert(tools.includes('get_asset_file')&&!tools.includes('propose'))
 const audit=(await admin('/api/v1/gateway/audit?limit=50')).body.items
 assert(audit.some(a=>a.tool==='asset-file'&&!a.ok))
})
