// 聊天记录文件夹 (SPEC3 1): settings checks, the read-only scan, reading only new messages, raw text, the three AI
// modes, and that a connection of 「连接我的 AI」 can never change which folders are read. Every folder is a private
// temporary folder that is removed afterwards; every name in the chat logs is made up. No outside model is called
// (the assistant's model is a fake one on 127.0.0.1).
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,symlinkSync,readdirSync,lstatSync,readFileSync,readlinkSync,truncateSync,utimesSync,copyFileSync,unlinkSync,realpathSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
process.env.STUDIO_WATCH_SETTLE='0'
const {app}=await import('../src/server.mjs')
const {watchPathProblem,cleanWatchPath,scanDir,chatAppDir,WATCH_ENTRIES}=await import('../src/watch.mjs')
const {parseJob}=await import('../src/queue.mjs')
const {AIPrompt}=await import('../src/ai-prompt.mjs')
const {sourceOf}=await import('../src/chat-import.mjs')
const {ChatParse}=await import('../src/chat-parse.mjs')
const temp=(t,name)=>{const dir=realpathSync(mkdtempSync(join(tmpdir(),name)));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
// Everything about a folder that reading must not change: names, kinds, sizes, times, content hashes, link targets.
function snap(dir){
 const out=[]
 ;(function walk(p,rel){
  for(const n of readdirSync(p).sort()){
   const f=join(p,n),r=rel?rel+'/'+n:n,s=lstatSync(f)
   if(s.isSymbolicLink())out.push([r,'link',readlinkSync(f),s.mtimeMs])
   else if(s.isDirectory()){out.push([r,'dir',s.mtimeMs,s.mode]);walk(f,r)}
   else out.push([r,s.size,s.mtimeMs,s.mode,createHash('sha256').update(readFileSync(f)).digest('hex')])
  }
 })(dir,'')
 return out
}
const line=(day,i,who,text)=>'['+day+' 09:'+String(i).padStart(2,'0')+'] '+who+': '+text
const log=(tag,n,from=0,day='2026-12-18')=>Array.from({length:n},(_,i)=>line(day,from+i,i%2?'老蓝':'橙鹿',tag+' 第 '+(from+i)+' 条：岩板样品和餐厅立面的事'))

test('加文件夹的检查：每一种不能读的都有人话原因，能读的存实际位置',t=>{
 const base=temp(t,'watch-check-'),home=join(base,'home'),data=join(home,'数据'),ok=join(home,'聊天导出')
 for(const d of [data,join(data,'收件夹'),ok,join(ok,'设计组'),join(home,'ChatApp Files','account'),join(home,'Library','Containers','com.example.chat'),join(home,'Library','Application Support','TeamChat'),join(home,'Documents','TeamClient导出'),join(base,'另一个')])mkdirSync(d,{recursive:true})
 writeFileSync(join(ok,'一个文件.txt'),'x')
 symlinkSync(ok,join(base,'链接'))
 const dirs=[{id:'w_1',path:ok,label:'聊天导出',on:true}]
 const five=Array.from({length:5},(_,i)=>({id:'w'+i,path:join(base,'x'+i),label:'x'+i}))
 const o={home,dataDir:data}
 const cases=[
  ['',{},/完整位置/],
  ['聊天导出',{},/从 \/ 开头/],
  ['~聊天导出',{},/从 \/ 开头/],
  [join(base,'没有这个'),{},/找不到/],
  [join(ok,'一个文件.txt'),{},/不是文件夹/],
  ['/',{},/整个磁盘/],
  [home,{},/整个用户文件夹/],
  [data,{},/工作台自己的数据/],
  [join(data,'收件夹'),{},/工作台自己的数据/],
  [base,{},/包含工作台自己的数据/],
  [join(home,'ChatApp Files','account'),{},/聊天软件自己的数据/],
  [join(home,'Library','Containers','com.example.chat'),{},/聊天软件自己的数据/],
  [join(home,'Library','Application Support','TeamChat'),{},/聊天软件自己的数据/],
  [ok,{dirs},/已经加过了/],
  [join(base,'链接'),{dirs},/已经加过了/],
  [join(ok,'设计组'),{dirs},/重叠/],
  [join(base,'另一个'),{dirs:five},/最多加 5 个/]
 ]
 for(const [p,extra,want] of cases){const r=watchPathProblem(p,{...o,...extra});assert.match(r.why,want,p);assert(!r.real,p)}
 assert.deepEqual(watchPathProblem(join(base,'链接'),o),{why:'',real:ok},'链接取实际位置')
 // What people paste: quotes from 「复制为路径」 or a terminal, file:// from a browser, ~ from instructions.
 for(const p of ['~/聊天导出','"'+ok+'"',"'"+ok+"'",'\u201c'+ok+'\u201d','file://'+encodeURI(ok),'  '+ok+'  '])assert.deepEqual(watchPathProblem(p,o),{why:'',real:realpathSync(ok)},p)
 for(const [raw,want] of [['"C:\\聊天"','C:\\聊天'],['file:///C:/x/y','C:/x/y'],['~','/h'],['~/a','/h/a'],['~x','~x'],['"/a','"/a'],['/a b/','/a b/']])assert.equal(cleanWatchPath(raw,'/h'),want,raw)
 assert.equal(watchPathProblem(join(home,'Documents','TeamClient导出'),o).why,'','用户自己起名的导出文件夹不算聊天软件的数据')
 for(const [p,want] of [['/Users/x/Library/Containers/com.example.chat/Data',true],['C:\\Users\\x\\Documents\\ChatApp Files\\account',true],['/Users/x/Library/Application Support/AppShell',true],['C:\\Users\\x\\AppData\\Roaming\\TeamChat',true],['/Users/x/Documents/团队客户端导出',false],['/Users/x/Documents/Collab 导出',false]])assert.equal(chatAppDir(p),want,p)
})

test('扫描：只读、递归，链接、点开头的、太深、太多、太大、不支持的类型、写入中的各有说法',t=>{
 const root=temp(t,'watch-scan-'),outside=temp(t,'watch-out-')
 writeFileSync(join(outside,'外面.txt'),'外面的文件')
 mkdirSync(join(root,'群聊','2026-12'),{recursive:true})
 writeFileSync(join(root,'群聊','2026-12','设计组.txt'),log('扫',3).join('\n'))
 writeFileSync(join(root,'.隐藏.txt'),'不读');mkdirSync(join(root,'.git'));writeFileSync(join(root,'.git','x.txt'),'不读')
 symlinkSync(join(outside,'外面.txt'),join(root,'链接.txt'));symlinkSync(outside,join(root,'链接文件夹'))
 let deep=root;for(let i=0;i<8;i++){deep=join(deep,'层'+i);mkdirSync(deep)}
 writeFileSync(join(deep,'很深.txt'),'太深了')
 writeFileSync(join(root,'大.txt'),'');truncateSync(join(root,'大.txt'),31*1024*1024)
 writeFileSync(join(root,'照片.jpg'),'jpg');writeFileSync(join(root,'msg.db'),'SQLite format 3');writeFileSync(join(root,'空.txt'),'')
 writeFileSync(join(root,'正在写.txt'),'写到一半')
 const before=snap(root)
 const r=scanDir(root,{settle:20,now:Date.now()+60000})
 assert.deepEqual(r.files.map(f=>f.rel).sort(),['正在写.txt','群聊/2026-12/设计组.txt'].sort())
 const why=rel=>r.skipped.find(s=>s.rel===rel)?.why||''
 assert.match(why('链接.txt'),/链接/);assert.match(why('链接文件夹'),/链接/)
 assert(!r.skipped.some(s=>s.rel.startsWith('.'))&&!r.files.some(f=>f.rel.startsWith('.')),'点开头的不看也不列')
 assert(r.skipped.some(s=>/太深/.test(s.why)),JSON.stringify(r.skipped));assert(!r.files.some(f=>/很深/.test(f.rel)))
 assert.match(why('大.txt'),/30 MB/);assert.match(why('照片.jpg'),/类型不支持/);assert.match(why('msg.db'),/类型不支持/);assert.match(why('空.txt'),/空文件/)
 // just written (time within settle seconds): waits for the next scan
 const now=scanDir(root,{settle:20,now:Date.now()})
 assert(now.settling.includes('正在写.txt')&&now.settling.includes('群聊/2026-12/设计组.txt'));assert(!now.files.length)
 const later=scanDir(root,{settle:20,now:Date.now()+21000})
 assert(later.files.some(f=>f.rel==='正在写.txt'))
 assert.deepEqual(snap(root),before,'扫描不改外部文件夹里的任何东西')
 // too many entries: stops at the limit and says so
 const many=temp(t,'watch-many-')
 for(let i=0;i<WATCH_ENTRIES+5;i++)writeFileSync(join(many,'m'+i+'.txt'),'x')
 const m=scanDir(many,{settle:0})
 assert.equal(m.truncated,true);assert(m.files.length<=WATCH_ENTRIES)
 // the folder itself replaced by a link: not read
 const gone=scanDir(join(root,'链接文件夹'),{settle:0})
 assert.match(gone.error,/不是一个文件夹/)
})

test('原文和活的编号：认不出格式的按行入库，来源、原文、不认识的称呼都写进材料',()=>{
 const raw=ChatParse.rawMessages('第一行\n\n  第二行  \r\n第三行')
 assert.deepEqual(raw.map(m=>[m.n,m.text,m.speaker,m.time]),[[1,'第一行','',''],[2,'第二行','',''],[3,'第三行','','']])
 for(const [id,want] of [['watch:12',{kind:'file',watch:12}],['watch:0',null],['watch:x',null],['watch:12/../1',null]])assert.deepEqual(parseJob(id),want,id)
 // 来源、原文、不认识的称呼都由 AIPrompt.material 写进材料（内置 AI、take_job、复制粘贴三条路同一份）
 const st={people:[{id:'p1',name:'蓝雀',role:'设计师',aliases:['雀哥']}],projects:[],tasks:[],memory:[],selfAliases:['白总']}
 const text=m=>{const v=AIPrompt.material('extract',st,m,{day:'2026-12-21'});return AIPrompt.job('extract',v)}
 const out=text({text:'第一行',source:sourceOf('设计组.txt','b1#1','群聊/设计组.txt'),raw:true,unknown:[{name:'老银',count:32},{name:'A设计-林',count:5},{name:'雀哥',count:9},{name:'白总',count:3}]})
 assert.match(out,/来源：群聊\/设计组\.txt/);assert.match(out,/群名、人名或日期/);assert.match(out,/格式没认出来/);assert.match(out,/老银（32 条）、A设计-林（5 条）/)
 assert.doesNotMatch(out,/雀哥（9 条）|白总（3 条）/,'已经认得出的称呼不再列')
 assert.match(text({text:'x',source:'群聊/a.txt'}),/来源：群聊\/a\.txt/,'source 写成文字也行')
 assert.doesNotMatch(text({text:'x',source:sourceOf('a.txt','b#1')}),/来源：/,'不是从文件夹来的不写来源')
})

// ---------- over HTTP ----------
async function boot(t,extra={}){
 const folder=temp(t,'watch-data-'),home=temp(t,'watch-home-'),key=randomBytes(30).toString('hex')
 const server=app({folder,key,home,maintenance:false,transport:async()=>{throw Error('provider forbidden')},...extra})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>new Promise(ok=>server.close(ok)))
 const base='http://127.0.0.1:'+server.address().port
 const admin=(path,body,space='private')=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,body:await r.json()}))
 const mint=async(name,scope='process')=>{const r=await admin('/api/v1/gateway/tokens',{name,scope,projects:[]});assert.equal(r.status,201,JSON.stringify(r.body));return r.body.token}
 const tool=(token,name,args={})=>fetch(base+'/api/v1/tools/'+name,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args)}).then(async r=>({status:r.status,body:await r.json()}))
 const as=(token,path,body)=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}).then(r=>r.status)
 const stats=id=>JSON.parse(server.studio.store.db.prepare('SELECT stats FROM chat_batches WHERE id=?').get(id).stats)
 return {server,base,folder,home,admin,mint,tool,as,stats}
}
const until=async(fn,ms=8000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('等不到');await new Promise(r=>setTimeout(r,50))}}

test('只有老板能设：网关令牌改不了、看不了、也不能让工作台去扫；没有改设置的工具',async t=>{
 const {admin,mint,as,tool,base}=await boot(t)
 const ext=temp(t,'watch-ext-')
 const T=await mint('Claude','process')
 const r=await admin('/api/v1/watch',{path:ext});assert.equal(r.status,201,JSON.stringify(r.body))
 const id=r.body.dir.id
 for(const [path,body] of [['/api/v1/watch'],['/api/v1/watch',{path:ext}],['/api/v1/watch',{path:ext,dryRun:true}],['/api/v1/watch/scan',{}],['/api/v1/watch/'+id,{on:false}],['/api/v1/watch/'+id+'/remove',{}]])assert.equal(await as(T,path,body),403,path)
 const list=await fetch(base+'/api/v1/tools',{headers:{Authorization:'Bearer '+T}}).then(r=>r.json())
 assert(JSON.stringify(list).includes('take_job'),'能列出工具');assert.doesNotMatch(JSON.stringify(list),/"name":"[^"]*watch/,'没有改聊天记录文件夹的工具')
 assert.equal((await tool(T,'get_queue')).status,200)
 assert.equal((await admin('/api/v1/watch')).body.dirs.length,1,'设置没有被改动')
})

test('读进来：只读新增的消息，部分重叠只留新的；改名不算新内容；格式没认出来按原文；外部文件夹前后一模一样',async t=>{
 const {admin,mint,tool,stats,base}=await boot(t)
 const ext=temp(t,'watch-ext-'),outside=temp(t,'watch-out-')
 mkdirSync(join(ext,'群聊','2026-12'),{recursive:true})
 const A=join(ext,'群聊','2026-12','设计组.txt')
 writeFileSync(A,log('设计组',10).join('\n'))
 mkdirSync(join(ext,'笔记'));writeFileSync(join(ext,'笔记','杂记.md'),['周三去现场量尺寸','岩板样品下周到工作室','餐厅吊灯要暖一点','柜门和餐桌别打架'].join('\n'))
 // things that must be passed over, and left alone
 writeFileSync(join(outside,'外面.txt'),line('2026-12-18',1,'外人','不该读到'));symlinkSync(join(outside,'外面.txt'),join(ext,'链接.txt'));symlinkSync(outside,join(ext,'链接文件夹'))
 writeFileSync(join(ext,'.隐藏.txt'),line('2026-12-18',2,'外人','不该读到'))
 let deep=ext;for(let i=0;i<7;i++){deep=join(deep,'d'+i);mkdirSync(deep)}
 writeFileSync(join(deep,'深.txt'),line('2026-12-18',3,'外人','不该读到'))
 writeFileSync(join(ext,'大.txt'),'');truncateSync(join(ext,'大.txt'),31*1024*1024)
 writeFileSync(join(ext,'照片.jpg'),'jpg')
 const T=await mint('Claude','process')
 // 检查: nothing saved
 const dry=await admin('/api/v1/watch',{path:ext,dryRun:true,label:'聊天'})
 assert.equal(dry.status,200,JSON.stringify(dry.body));assert.equal(dry.body.dir.files,2);assert(dry.body.dir.skippedCount>=4,JSON.stringify(dry.body.dir.skipped))
 assert.equal((await admin('/api/v1/watch')).body.dirs.length,0,'检查不保存')
 const bad=await admin('/api/v1/watch',{path:'聊天'});assert.equal(bad.status,400);assert.equal(bad.body.field,'path')
 let before=snap(ext)
 const add=await admin('/api/v1/watch',{path:ext,label:'聊天'})
 assert.equal(add.status,201);assert.equal(add.body.dir.files,2);assert.equal(add.body.dir.pending,2);assert.equal(add.body.dir.label,'聊天')
 assert(add.body.dir.skipped.some(s=>s.rel==='链接.txt'&&/链接/.test(s.why)))
 // the boss's AI: two jobs with where they came from
 const q=(await tool(T,'get_queue')).body.data
 const jobs=q.jobs.filter(j=>j.id.startsWith('watch:'))
 assert.deepEqual(jobs.map(j=>j.source).sort(),['聊天/笔记/杂记.md','聊天/群聊/2026-12/设计组.txt'])
 assert(jobs.every(j=>j.kind==='file'&&/^读「聊天\//.test(j.title)&&/里的新内容$/.test(j.title)),JSON.stringify(jobs))
 const jobA=jobs.find(j=>/设计组/.test(j.source)),jobR=jobs.find(j=>/杂记/.test(j.source))
 const took=(await tool(T,'take_job',{id:jobA.id})).body
 assert(took.data.imported?.batch,JSON.stringify(took))
 assert.equal(stats(took.data.imported.batch).fresh,10)
 assert.match(took.text,/来源：聊天\/群聊\/2026-12\/设计组\.txt/);assert.match(took.text,/群名、人名或日期/)
 assert.match(took.text,/还不认识的称呼：[^\n]*老蓝（5 条）/)
 const fin=await tool(T,'finish_job',{id:took.data.id,result:{items:[]}})
 assert.equal(fin.status,200,JSON.stringify(fin.body))
 const tookR=(await tool(T,'take_job',{id:jobR.id})).body
 assert.equal(tookR.data.imported.raw,true);assert.match(tookR.text,/格式没认出来/);assert.match(tookR.text,/周三去现场量尺寸/)
 assert.doesNotMatch(tookR.text,/规则先找到的候选/,'规则不为原文出候选')
 assert.equal((await tool(T,'finish_job',{id:tookR.data.id,result:{items:[]}})).status,200)
 assert(!(await tool(T,'get_queue')).body.data.jobs.some(j=>j.id.startsWith('watch:')),'读过以后不再出现')
 assert.deepEqual(snap(ext),before,'扫描、读进来、领活、交回以后，外部文件夹原样不动')
 // 部分重叠：每种情况下只有以前没见过的消息进新批次
 async function round(){
  await admin('/api/v1/watch/scan',{})
  const js=(await tool(T,'get_queue')).body.data.jobs.filter(j=>j.id.startsWith('watch:'))
  const out=[]
  for(const j of js){
   const r=(await tool(T,'take_job',{id:j.id})).body
   out.push({source:j.source,fresh:r.data.imported?stats(r.data.imported.batch).fresh:0,text:r.data.text,done:r.data.done})
   if(r.data.imported)await tool(T,'finish_job',{id:r.data.id,result:{items:[]}})
  }
  return out
 }
 const all=log('设计组',10)
 const later=Date.now()/1000+5
 const cases=[
  ['整份相同（导出工具重新写了一遍）',()=>{writeFileSync(A,all.join('\n'));utimesSync(A,later,later)},[]],
  ['末尾多 5 条',()=>{all.push(...log('设计组',5,10));writeFileSync(A,all.join('\n'))},[5]],
  ['中间插入 2 条',()=>{all.splice(4,0,...log('插入',2,40));writeFileSync(A,all.join('\n'))},[2]],
  ['同一段话换了文件名',()=>{copyFileSync(A,join(ext,'群聊','2026-12','设计组-副本.txt'));unlinkSync(A)},[0]]
 ]
 for(const [name,change,want] of cases){
  change();before=snap(ext)
  const got=await round()
  assert.deepEqual(got.map(g=>g.fresh),want,name+' '+JSON.stringify(got.map(g=>[g.source,g.fresh])))
  if(name.includes('换了文件名'))assert.match(got[0].text,/没有新内容/)
  assert.deepEqual(snap(ext),before,name+'：外部文件夹原样不动')
 }
 // the page sees the folder state
 const st=(await admin('/api/v1/watch')).body.dirs[0]
 assert.equal(st.pending,0);assert(st.lastScan);assert(st.skippedCount>=4)
 // turned off: no jobs; removed: gone from the list
 writeFileSync(join(ext,'新的.txt'),log('关掉',3,0,'2026-12-19').join('\n'))
 assert.equal((await admin('/api/v1/watch/'+st.id,{on:false})).body.dir.on,false)
 await admin('/api/v1/watch/scan',{})
 assert(!(await tool(T,'get_queue')).body.data.jobs.some(j=>j.id.startsWith('watch:')),'关掉的文件夹不出活')
 assert.equal((await admin('/api/v1/watch/'+st.id+'/remove',{})).body.dirs.length,0)
 assert.equal(base.length>0,true)
})

test('没开通助手，也没接自己的 AI：有新内容自动按规则读进来；格式没认出来的一直等着 AI',async t=>{
 const {admin,server}=await boot(t)
 const ext=temp(t,'watch-off-')
 writeFileSync(join(ext,'群.txt'),[line('2026-12-18',1,'我','@橙鹿 周四前把餐厅软装方案发我'),line('2026-12-18',2,'橙鹿','好的，我周四上午发你')].join('\n'))
 writeFileSync(join(ext,'杂.md'),['周三去现场量尺寸','岩板样品下周到工作室'].join('\n'))
 const before=snap(ext)
 assert.equal((await admin('/api/v1/watch',{path:ext})).status,201)
 await until(async()=>(await admin('/api/v1/watch')).body.dirs[0].pending===0)
 const db=server.studio.store.db
 const batches=db.prepare("SELECT status,meta,stats FROM chat_batches WHERE space='private'").all()
 assert.equal(batches.length,2)
 const chat=batches.find(b=>!JSON.parse(b.meta).raw),raw=batches.find(b=>JSON.parse(b.meta).raw)
 assert.equal(chat.status,'done');assert(JSON.parse(chat.stats).added>0,'规则放进了待确认')
 assert.equal(raw.status,'waiting')
 const q=(await admin('/api/v1/queue')).body
 const left=q.jobs.find(j=>j.kind==='extract')
 assert.match(left.title,/格式没认出来，要 AI 来整理/);assert.match(left.source,/\/杂\.md$/)
 assert(!q.jobs.some(j=>j.id.startsWith('watch:')))
 assert.deepEqual(snap(ext),before)
})

test('助手开通了：有新内容自动读进来，由助手整理（假模型在本机）',async t=>{
 const hits=[]
 const fake=createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;hits.push(body);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({model:'fake',choices:[{message:{content:'[{"kind":"memory","payload":{"text":"岩板样品下周到"},"quote":"岩板样品下周到工作室","confidence":0.6}]'},finish_reason:'stop'}]}))})
 await new Promise(ok=>fake.listen(0,'127.0.0.1',ok))
 t.after(()=>new Promise(ok=>{fake.closeAllConnections();fake.close(ok)}))
 const {admin,server}=await boot(t,{brainOptions:{env:{STUDIO_CHAT_ENDPOINT:'http://127.0.0.1:'+fake.address().port+'/v1/chat/completions',STUDIO_CHAT_MODEL:'fake-1',STUDIO_CHAT_KEY:'k'},options:{model:{backoff:1,retries:0},workshop:false}}})
 const ext=temp(t,'watch-ai-')
 writeFileSync(join(ext,'杂.md'),['周三去现场量尺寸','岩板样品下周到工作室'].join('\n'))
 writeFileSync(join(ext,'群.txt'),log('内置',4).join('\n'))
 const before=snap(ext)
 assert.equal((await admin('/api/v1/watch',{path:ext})).status,201)
 const db=server.studio.store.db
 await until(()=>db.prepare("SELECT COUNT(*) AS n FROM chat_batches WHERE space='private' AND status='done'").get().n===2)
 assert(hits.length>=2,'两个文件都交给了助手')
 assert(hits.some(h=>h.includes('周三去现场量尺寸')))
 const q=(await admin('/api/v1/queue')).body
 assert(!q.jobs.some(j=>j.id.startsWith('watch:')||j.kind==='extract'),JSON.stringify(q.jobs))
 assert.deepEqual(snap(ext),before)
})

test('从空工作台走两天：新同事和交给他的活同一批交回都放进去；对号入座以后，第二天只读新增的，白总认得出、不再列为不认识',async t=>{
 const {admin,mint,tool,stats}=await boot(t)
 const ext=temp(t,'watch-ext-')
 mkdirSync(join(ext,'群聊'))
 const A=join(ext,'群聊','设计一组.txt')
 writeFileSync(A,[line('2026-12-18',1,'白总','小青，展厅甲的餐厅立面周五前改好发我'),line('2026-12-18',2,'小青','好的白总，我周五上午发你')].join('\n'))
 const before=snap(ext)
 const T=await mint('Claude','process')
 assert.equal((await admin('/api/v1/watch',{path:ext,label:'聊天'})).status,201)
 const took=(await tool(T,'take_job',{id:(await tool(T,'get_queue')).body.data.jobs.find(j=>j.id.startsWith('watch:')).id})).body
 assert.match(took.text,/还不认识的称呼：[^\n]*白总（1 条）/)
 const items=[{kind:'alias',payload:{name:'白总',is:'self'}},{kind:'person',payload:{name:'小青',role:'设计师',team:'设计一组',lead:'self'}},{kind:'project',payload:{name:'展厅甲'}},
  {kind:'task',payload:{body:'改好餐厅立面',owner:'小青',project:'展厅甲',due:'2026-12-25'}},{kind:'person-update',payload:{who:'没有这个人',set:{team:'二组'}}}].map(x=>({...x,quote:'小青，展厅甲的餐厅立面周五前改好发我',confidence:0.7}))
 const fin=(await tool(T,'finish_job',{id:took.data.id,result:{items}})).body.data
 assert.deepEqual(fin.added.map(a=>a.index),[0,1,2,3],JSON.stringify(fin));assert.deepEqual(fin.rejected.map(r=>r.index),[4])
 // F7: what it will do first, then what it waits for.
 assert.match(fin.added[3].what,/^给小青派活（展厅甲）：改好餐厅立面.*（要先确认新增的「展厅甲」「小青」，这条才能确认）$/)
 const open=async()=>(await admin('/api/v1/state')).body.state.inbox.filter(x=>x.status==='open')
 for(const kind of ['alias','person','project','task']){const x=(await open()).find(v=>v.kind===kind);const r=await admin('/api/v1/change',{command:{type:'inbox-accept',id:x.id}});assert.equal(r.status,200,kind+' '+JSON.stringify(r.body))}
 const people=(await tool(T,'list_people')).body.data
 assert.deepEqual(people.selfAliases,['白总']);assert.equal(people.items[0].team,'设计一组');assert.match(people.teams,/设计一组（1 人）：小青/)
 // 第二天：末尾多 3 行，另有一个新文件
 writeFileSync(A,['',line('2026-12-21',1,'白总','小青你明天把排版图发我'),line('2026-12-21',2,'小青','收到'),line('2026-12-21',3,'小蓝','白总好，我是新来的小蓝')].join('\n'),{flag:'a'})
 writeFileSync(join(ext,'群聊','客户群.txt'),line('2026-12-21',4,'橙鹿','灯光暖一点'))
 const day2=snap(ext)
 await admin('/api/v1/watch/scan',{})
 const jobs=(await tool(T,'get_queue')).body.data.jobs.filter(j=>j.id.startsWith('watch:'))
 assert.equal(jobs.length,2)
 const r=(await tool(T,'take_job',{id:jobs.find(j=>/设计一组/.test(j.source)).id})).body
 assert.equal(stats(r.data.imported.batch).fresh,3)
 assert.match(r.text,/老板本人在聊天里可能显示为：白总/);assert.match(r.text,/还不认识的称呼：小蓝（1 条）\n/)
 assert.match(r.text,/"kind":"task","payload":\{[^\n]*"owner":"小青"/,'白总交代的话按老板交代的活找出来')
 assert.deepEqual(snap(ext),day2,'外部文件夹原样不动');assert.notDeepEqual(before,day2)
})

test('不认识的称呼：只凭「先生」「建材」猜成客户的也算还不认识，要 AI 提议他是谁；老板自己不算',async t=>{
 const {admin,mint,tool}=await boot(t)
 const ext=temp(t,'watch-who-')
 writeFileSync(join(ext,'客户群.txt'),[line('2026-12-18',1,'丁先生','厨房台面颜色要浅一点'),line('2026-12-18',2,'我','好的明天出图'),line('2026-12-18',3,'老蓝','我来改台面')].join('\n'))
 const T=await mint('Claude','process')
 assert.equal((await admin('/api/v1/watch',{path:ext,label:'客户'})).status,201)
 const job=(await tool(T,'get_queue')).body.data.jobs.find(j=>j.id.startsWith('watch:'))
 const took=(await tool(T,'take_job',{id:job.id})).body
 assert.match(took.text,/还不认识的称呼：[^\n]*丁先生（1 条）/);assert.match(took.text,/还不认识的称呼：[^\n]*老蓝（1 条）/)
 assert.doesNotMatch(took.text,/还不认识的称呼：[^\n]*我（/)
})

test('没有连接自己的 AI、也没选过怎么整理：文件夹里的新内容按规则放进待确认，不会一直等；连上能整理的以后交给它',async t=>{
 const {admin,mint}=await boot(t)
 const ext=temp(t,'watch-alone-'),f=join(ext,'群.txt')
 await admin('/api/v1/change',{command:{type:'staff',name:'小蓝',role:'店长'}})
 writeFileSync(f,line('2026-12-18',1,'我','小蓝，周五前把报价单发给我'))
 assert.equal((await admin('/api/v1/watch',{path:ext,label:'群'})).body.mode,'off')
 const until=async fn=>{for(let i=0;i<60;i++){if(await fn())return true;await new Promise(r=>setTimeout(r,50))}return false}
 assert(await until(async()=>(await admin('/api/v1/watch')).body.dirs[0].pending===0),'按规则读完，不再等')
 assert((await admin('/api/v1/state')).body.state.inbox.some(x=>x.status==='open'&&/报价单/.test(JSON.stringify(x.payload))))
 await mint('Claude','process')
 assert.equal((await admin('/api/v1/watch')).body.mode,'mine')
})
