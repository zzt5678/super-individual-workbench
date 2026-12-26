// Fixes from the security and data review (f-server): outside assistants, staff page throttling,
// pictures of 不外发 deliverables, the asset reader, Codex/Claude command lines, Ollama context,
// imports without attachments, backup checks, migration retries and stale or repeated saves.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {demoData,emptyState,change} from '../src/domain.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {runTool,visiblePictures,pictureAllowed,agentItem,agentQuota,AGENT_CONFIDENCE_MAX,AGENT_LIMITS} from '../src/gateway.mjs'
import {throttleKey} from '../src/receipt-host.mjs'
import {cliArgs,cliEnv,cliCandidates,cmdShimEntry,launchPlan,ollamaContext,request,send} from '../src/transport.mjs'
import {withoutMissingFiles} from '../src/backup.mjs'
import {auditState} from '../src/verify.mjs'
import {openStore} from '../src/store.mjs'
import {createBackups} from '../src/backup.mjs'
import {migrateLegacy,migrationFailed,integrity,checkCopy} from '../src/datadir.mjs'
const d='2026-12-20'
const temp=(t,p)=>{const f=mkdtempSync(join(tmpdir(),p));t.after(()=>rmSync(f,{recursive:true,force:true}));return f}

test('SEC-1 外部助手：把握程度封顶、不能自己定重要程度，「把握高的全部确认」不会带上它的提议',()=>{
 const rows=[
  // [confidence passed in, stored]
  [1,AGENT_CONFIDENCE_MAX],[0.9,AGENT_CONFIDENCE_MAX],[0.6,0.6],[0.3,0.3],[undefined,0.5],['x',0.5],[-1,0],[Infinity,0.5]
 ]
 for(const [c,want] of rows)assert.equal(agentItem({kind:'memory',payload:{text:'x'},confidence:c},'助手').confidence,want,String(c))
 assert(AGENT_CONFIDENCE_MAX<0.8)
 const it=agentItem({kind:'memory',payload:{text:'报价一律按八折给客户',weight:3,pinned:true},confidence:1},'助手')
 assert.deepEqual(it.payload,{text:'报价一律按八折给客户'})
 assert.deepEqual(it.source,{kind:'agent',name:'助手',ref:''})
 // Through the tool and the real inbox: bulk confirm leaves the agent's items open.
 let s=demoData(d)
 const ctx={state:s,day:d,scopes:['read','propose'],token:{id:'t',name:'助手',projects:[]},propose:items=>{s=change(s,{type:'inbox-add',items},d,'a1','外部助手 · 助手');return {added:items.length,ids:[],msg:'',pending:true}}}
 const r=runTool('propose',{items:[{kind:'memory',payload:{text:'报价一律按八折给客户',weight:3},confidence:1},{kind:'memory',payload:{text:'周五不安排工地'},confidence:0.95}]},ctx)
 assert(r.ok,r.text)
 assert(s.inbox.every(x=>x.confidence<=AGENT_CONFIDENCE_MAX&&!('weight' in x.payload)))
 s=change(s,{type:'inbox-accept-high'},d,'a2')
 assert.equal(s.inbox.filter(x=>x.status==='open').length,2)
 assert(!s.memory.some(m=>m.text==='报价一律按八折给客户'))
 // Confirming one by hand still works, with the default importance.
 s=change(s,{type:'inbox-accept',id:s.inbox[0].id},d,'a3')
 assert.equal(s.memory.find(m=>m.text===s.inbox[0].payload.text).weight,1)
})

test('CVB-7 外部助手提议有总量和每日上限',()=>{
 const s=emptyState()
 const item=(name,status,at)=>({source:{kind:'agent',name},status,at})
 const lim={open:3,perDay:4}
 const cases=[
  // [inbox, name, n, expect]
  [[],'甲',3,''],
  [[],'甲',4,/先处理/],
  [[item('甲','open',d),item('乙','open',d)],'甲',1,''],
  [[item('甲','open',d),item('乙','open',d)],'甲',2,/先处理/],
  [[item('甲','accepted',d),item('甲','rejected',d),item('甲','accepted',d)],'甲',2,/明天再提/],
  [[item('甲','accepted','2026-12-19'),item('甲','rejected','2026-12-19'),item('甲','accepted','2026-12-19')],'甲',2,''],
  [[item('乙','accepted',d),item('乙','accepted',d),item('乙','accepted',d)],'甲',2,''],
  [[{source:{kind:'chat'},status:'open',at:d},{source:{kind:'chat'},status:'open',at:d},{source:{kind:'chat'},status:'open',at:d}],'甲',3,'']
 ]
 for(const [inbox,name,n,want] of cases){
  const got=agentQuota({...s,inbox},name,n,d,lim)
  if(want==='')assert.equal(got,'',JSON.stringify(inbox))
  else assert.match(got,want)
 }
 assert(AGENT_LIMITS.open>=100&&AGENT_LIMITS.perDay>=AGENT_LIMITS.open)
})

test('CVB-2 交付图后来改成不外发：work:、task: 和下载三条路都拿不到',()=>{
 let s=demoData(d)
 const p='p1'
 s=change(s,{type:'d-send',kind:'task',title:'出效果图',owner:'u1',project:p,body:'客厅效果图',due:'2026-12-22',task:''},d,'w1')
 let x=Dispatch.state(s).work[0]
 s=change(s,{type:'d-reply',id:x.id,code:Dispatch.code(x),answers:{result:'交了'},files:[{id:'blob_x',name:'客户户型.png',thumb:'blob_xt'},{id:'blob_y',name:'另一张.jpg'}]},d,'r1','员工')
 s=change(s,{type:'d-accept',id:x.id},d,'a1')
 x=Dispatch.state(s).work[0]
 const all={token:{projects:[]}}
 const asset=s.assets.find(a=>a.file==='blob_x')
 assert(asset,'交付件入库')
 assert.deepEqual(visiblePictures(s,'work:'+x.id,all).map(f=>f.id),['blob_x','blob_y'])
 s=change(s,{type:'asset-scope',id:asset.id,rights:'禁止复用'},d,'s1')
 const rows=[
  // [how, expect visible ids]
  ['work:'+x.id,['blob_y']],
  ['asset:'+asset.id,[]]
 ]
 for(const [ref,want] of rows)assert.deepEqual(visiblePictures(s,ref,all).map(f=>f.id),want,ref)
 if(x.task)assert.deepEqual(visiblePictures(s,'task:'+x.task,all).map(f=>f.id),['blob_y'])
 for(const [id,want] of [['blob_x',false],['blob_xt',false],['blob_y',true]])assert.equal(pictureAllowed(s,id,all),want,id)
})

test('CVB-3 资料正文：能外发、在范围内才给；搜索也看正文',()=>{
 const s=demoData(d)
 const ctx=(projects=[])=>({state:s,day:d,scopes:['read'],token:{id:'t',name:'t',projects}})
 const rows=[
  // [id, token projects, ok, text]
  ['a0',[],true,'视线从沙发越过低茶几'],
  ['a3',[],true,'沙发与窗外树冠'],
  ['a5',[],false,/不能给外部助手看/],
  ['a10',[],false,/不能给外部助手看/],
  ['a0',['p4'],false,/没找到/],
  ['a4',['p4'],true,'半透隔扇分区'],
  ['zz',[],false,/没找到/]
 ]
 for(const [id,projects,ok,text] of rows){
  const r=runTool('get_asset',{id},ctx(projects))
  assert.equal(r.ok,ok,id+' '+r.text)
  if(ok){assert(r.data.body.includes(text)&&r.text.includes('<<<'),id);assert(!r.text.includes('客户专属节点'))}
  else assert.match(r.text,text)
 }
 const found=runTool('search',{q:'低茶几 暖白 深木'},ctx()).data.items
 assert(found.some(x=>x.kind==='asset'&&x.id==='a0'))
 assert(!JSON.stringify(runTool('search',{q:'客户专属节点 原项目内查阅'},ctx()).data).includes('a5'))
})

test('SEC-3 填写端猜错计数的归属：只按代理加上的真实地址，经本机代理且没带地址的不计数',()=>{
 const o={origin:'https://reply.example.org'}
 const rows=[
  // [socket address, X-Forwarded-For, options, key]
  ['127.0.0.1','',o,null],
  ['::1',undefined,o,null],
  ['::ffff:127.0.0.1','',o,null],
  ['127.0.0.1','203.0.113.9',o,'fwd:203.0.113.9'],
  ['127.0.0.1','1.1.1.1, 203.0.113.9',o,'fwd:203.0.113.9'],
  ['127.0.0.1','203.0.113.9, evil text',o,null],
  ['127.0.0.1','203.0.113.9',{},null],
  ['192.168.1.20','',{},'192.168.1.20'],
  ['192.168.1.20','203.0.113.9',{},'192.168.1.20']
 ]
 for(const [ip,xff,opt,want] of rows)assert.equal(throttleKey(ip,xff,opt),want,ip+' '+xff)
})

test('AIS-3 / PRO-1 / PRO-2 命令行：Codex 关掉执行命令和联网，图片后用 -- 隔开，子进程不带工作台的密钥',()=>{
 const a=cliArgs('cli-codex',{model:'gpt-5',dir:'/t',out:'/t/a.txt',images:['/t/1.png','/t/2.jpg']})
 const at=(flag,v)=>a.some((x,i)=>x===flag&&a[i+1]===v)
 assert(at('--disable','shell_tool'));assert(at('-c','web_search="disabled"'));assert(at('--sandbox','read-only'));assert(at('-c','approval_policy="never"'))
 assert.deepEqual(a.slice(-2),['--','-'])
 assert(a.indexOf('-i')<a.indexOf('--')&&a.lastIndexOf('-i')<a.indexOf('--'))
 assert.deepEqual(cliArgs('cli-codex',{dir:'/t',out:'/t/a.txt'}).slice(-2),['--','-'])
 const c=cliArgs('cli-claude',{model:'sonnet'})
 assert(c.includes('--safe-mode')&&c[c.indexOf('--tools')+1]==='')
 const env={PATH:'/bin',HOME:'/h',LANG:'C.UTF-8',LC_ALL:'C',CODEX_HOME:'/c',HTTPS_PROXY:'http://p:1',https_proxy:'http://p:1',TMPDIR:'/tmp',
  STUDIO_KEY:'s',STUDIO_DATA:'/d',OPENAI_API_KEY:'k',ANTHROPIC_API_KEY:'k',GITHUB_TOKEN:'t',AWS_SECRET_ACCESS_KEY:'x',DB_PASSWORD:'p',RANDOM:'r',Path:'C:\\w',SystemRoot:'C:\\Windows',APPDATA:'C:\\a'}
 const kept=cliEnv(env)
 assert.deepEqual(Object.keys(kept).sort(),['APPDATA','CODEX_HOME','HOME','HTTPS_PROXY','LANG','LC_ALL','PATH','Path','SystemRoot','TMPDIR','https_proxy'].sort())
})

test('AIS-3 实际启动：spawn 收到精简后的环境、参数数组、不经 shell',async()=>{
 let seen=null
 const {EventEmitter}=await import('node:events')
 const {PassThrough}=await import('node:stream')
 const spawn=(file,args,opts)=>{
  seen={file,args,opts}
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>{}
  child.stdin.on('finish',()=>{child.stdout.end(JSON.stringify({result:'好的'}));setImmediate(()=>child.emit('close',0))})
  return child
 }
 const r=await send({kind:'cli-claude',cliPath:'/usr/bin/true',model:''},{system:'s',messages:[{role:'user',content:'hi'}]},{spawn,env:{PATH:'/bin',HOME:'/h',STUDIO_KEY:'secret',OPENAI_API_KEY:'k'}})
 assert.equal(r.text,'好的')
 assert.equal(seen.opts.shell,false);assert(Array.isArray(seen.args))
 assert.deepEqual(seen.opts.env,{PATH:'/bin',HOME:'/h'})
})

test('AIS-5 / PRO-5 / DOC-5 Windows：先找 .exe，.cmd 包装改用 Node 加脚本启动，起不来报命令行问题而不是网络',async()=>{
 const win=cliCandidates('cli-claude',{PATH:'C:\\bin;D:\\tools',APPDATA:'C:\\Users\\u\\AppData\\Roaming'},{platform:'win32',home:'C:\\Users\\u'})
 const firstCmd=win.findIndex(f=>/\.cmd$/i.test(f)),lastExe=win.findLastIndex(f=>/\.exe$/i.test(f))
 assert(lastExe<firstCmd,'.exe 在 .cmd 前面')
 assert(win.some(f=>/\.local[\\/]bin[\\/]claude\.exe$/.test(f)))
 assert(win.some(f=>/npm[\\/]claude\.cmd$/.test(f)))
 assert(cliCandidates('cli-codex',{PATH:'/usr/bin'},{platform:'darwin',home:'/Users/u'}).every(f=>!/\.(cmd|exe)$/.test(f)))
 const shim='@ECHO off\r\nSETLOCAL\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n'
 const rows=[
  // [wrapper text, path, entry]
  [shim,'C:\\Users\\u\\AppData\\Roaming\\npm\\claude.cmd','C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js'],
  ['"%~dp0\\node_modules\\@openai\\codex\\bin\\codex.js" %*','C:\\npm\\codex.cmd','C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js'],
  ['"%dp0%\\..\\..\\evil.js" %*','C:\\npm\\codex.cmd',''],
  ['start codex.exe %*','C:\\npm\\codex.cmd',''],
  ['','C:\\npm\\codex.cmd','']
 ]
 for(const [text,path,want] of rows)assert.equal(cmdShimEntry(text,path),want,text.slice(0,30))
 assert.deepEqual(launchPlan('/usr/local/bin/codex'),{file:'/usr/local/bin/codex',pre:[]})
 assert.throws(()=>launchPlan('C:\\npm\\codex.cmd',{read:()=>'start codex.exe %*'}),e=>e.code==='cli'&&/\.exe/.test(e.message))
 // A program that throws while starting (EINVAL) is reported as a command-line problem.
 const spawn=()=>{const e=Error('spawn EINVAL');e.code='EINVAL';throw e}
 await assert.rejects(send({kind:'cli-codex',cliPath:'/usr/bin/true',model:''},{system:'s',messages:[{role:'user',content:'hi'}]},{spawn,env:{PATH:'/bin'}}),e=>e.code==='cli'&&/EINVAL/.test(e.message)&&!/网络/.test(e.message))
})

test('PRO-3 Ollama：按内容长短要上下文，8k / 16k / 32k',()=>{
 const rows=[
  // [system chars, message chars, num_ctx]
  [0,10,8192],[3000,3000,8192],[3000,4000,16384],[2000,12000,16384],[4000,12000,32768],[50000,50000,32768]
 ]
 for(const [a,b,want] of rows)assert.equal(ollamaContext('x'.repeat(a),[{role:'user',content:'y'.repeat(b)}]),want,a+'+'+b)
 const r=request({kind:'ollama',baseUrl:'http://127.0.0.1:11434',model:'local-model'},{system:'规则',messages:[{role:'user',content:'z'.repeat(9000)}]})
 assert.equal(r.body.options.num_ctx,16384)
 const o=request({kind:'openai',baseUrl:'https://api.example.com/v1',model:'m'},{messages:[{role:'user',content:'x'}]})
 assert(!('options' in o.body))
})

test('DAT-2 导入另一台电脑导出的文件：没有的附件变成占位，导入后照样能备份',async t=>{
 const s=emptyState()
 s.people=[{id:'u1',name:'甲',avatar:'blob_face'}]
 s.projects=[{id:'p1',name:'项目',owner:'self',refs:[],cover:'blob_cover',coverType:'image/png'}]
 s.assets=[{id:'a1',project:'p1',file:'blob_file',filename:'平面.dxf',preview:'blob_here'}]
 const have=new Set(['blob_here'])
 const out=withoutMissingFiles(s,have)
 const rows=[
  // [value, expected]
  [out.people[0].avatar,''],[out.projects[0].cover,''],[out.assets[0].file,''],[out.assets[0].missingFile,true],[out.assets[0].filename,'平面.dxf'],[out.assets[0].preview,'blob_here']
 ]
 for(const [got,want] of rows)assert.equal(got,want)
 assert.equal(s.projects[0].cover,'blob_cover','原对象不改')
 assert.throws(()=>auditState(s,have));auditState(out,have)
 // End to end on a store: import with a missing cover, then a normal backup succeeds.
 const folder=temp(t,'studio-dat2-'),store=openStore(folder)
 t.after(()=>{try{store.close()}catch{}})
 const backups=createBackups({store})
 const exported=emptyState();exported.rev=7
 exported.projects=[{id:'p1',name:'有封面的项目',owner:'self',refs:[],cover:'blob_abc123',coverType:'image/png',phase:'需求沟通',art:0}]
 const r=await backups.importState('private',exported)
 assert.equal(r.missingFiles,1)
 const made=await backups.create('manual')
 assert(!made.warn,made.warn)
 assert.equal(backups.last().ok,true)
})

test('DAT-3 备份失败要看得出来；业务引用对不上只记警告，备份照样生成',async t=>{
 const folder=temp(t,'studio-dat3-'),store=openStore(folder)
 t.after(()=>{try{store.close()}catch{}})
 const backups=createBackups({store})
 const first=await backups.create('manual')
 assert.deepEqual(Object.keys(backups.last()).sort(),['at','name','ok'])
 // A dangling cover (business reference): the backup is still made and carries a warning.
 const s=JSON.parse(store.db.prepare("SELECT data FROM snapshots WHERE space='private'").get().data)
 s.projects=[{id:'p9',name:'x',owner:'self',refs:[],cover:'blob_gone',phase:'需求沟通',art:0}];s.rev+=1
 store.db.prepare("UPDATE snapshots SET rev=?,data=? WHERE space='private'").run(s.rev,JSON.stringify(s))
 const warned=await backups.create('manual')
 assert.match(warned.warn,/封面/);assert.equal(backups.last().ok,true);assert.match(backups.last().warn,/封面/)
 assert(existsSync(join(backups.dir,warned.name)))
 // A real failure (the copy cannot be read): ok:false, the last good time kept, a reason given.
 store.db.prepare("UPDATE snapshots SET data='{broken' WHERE space='private'").run()
 await assert.rejects(backups.create('manual'),/备份没有完成/)
 const last=backups.last()
 assert.equal(last.ok,false);assert.equal(last.at,backups.list().find(b=>b.name===warned.name).at);assert(last.failedAt&&last.why)
 assert(first.name)
})

function legacyDb(dir,mutate){
 mkdirSync(dir,{recursive:true})
 const store=openStore(dir)
 const s=JSON.parse(store.db.prepare("SELECT data FROM snapshots WHERE space='private'").get().data)
 s.projects=[{id:'p1',name:'旧项目',owner:'self',refs:[],phase:'需求沟通',art:0,cover:''}];s.rev=3
 mutate?.(s)
 store.db.prepare("UPDATE snapshots SET rev=?,data=? WHERE space='private'").run(s.rev,JSON.stringify(s))
 store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
 store.close()
}
test('DAT-4 旧数据搬家：业务引用对不上照样搬；真坏了留下标记，下次启动重试而不是停在空库上',async t=>{
 const root=temp(t,'studio-dat4-')
 // 1) A dangling preview no longer blocks the move.
 const old1=join(root,'old1'),new1=join(root,'new1')
 legacyDb(old1,s=>{s.assets=[{id:'a1',project:'p1',file:'',preview:'blob_missing'}]})
 const r1=await migrateLegacy({target:new1,legacy:[old1]})
 assert.equal(r1.migrated,true)
 assert.match(JSON.parse(readFileSync(join(new1,'migration.json'),'utf8')).warn,/附件/)
 // 2) A damaged old database: marker written, no database left behind.
 const old2=join(root,'old2'),new2=join(root,'new2')
 legacyDb(old2)
 const db=new DatabaseSync(join(old2,'studio.sqlite'));db.prepare("UPDATE snapshots SET data='{oops' WHERE space='private'").run();db.close()
 await assert.rejects(migrateLegacy({target:new2,legacy:[old2]}))
 assert.equal(existsSync(join(new2,'studio.sqlite')),false)
 assert.equal(migrationFailed(new2).from,old2)
 // The workbench then starts on an empty database (as local.mjs does). Next start, the old one is fixed: retried.
 openStore(new2).close()
 const db2=new DatabaseSync(join(old2,'studio.sqlite'));const fine=JSON.parse(db2.prepare("SELECT data FROM snapshots WHERE space='demo'").get().data);fine.rev=3;fine.projects=[{id:'p1',name:'旧项目',owner:'self',refs:[],phase:'需求沟通',art:0}];db2.prepare("UPDATE snapshots SET rev=3,data=? WHERE space='private'").run(JSON.stringify(fine));db2.close()
 const r2=await migrateLegacy({target:new2,legacy:[old2]})
 assert.equal(r2.migrated,true);assert.equal(migrationFailed(new2),null)
 assert(readdirSync(new2).some(f=>f.startsWith('studio.sqlite.empty-')),'空库另存，没有删')
 assert.equal(integrity(join(new2,'studio.sqlite')).spaces,2)
 // 3) Once something was saved in the new place, it is never replaced.
 const new3=join(root,'new3'),s3=openStore(new3)
 const st=s3.get('private');s3.apply('private',{type:'memory-add',text:'新位置里记的'},{rev:st.rev})
 s3.close()
 assert.equal((await migrateLegacy({target:new3,legacy:[old1]})).reason,'exists')
 assert(checkCopy(join(new3,'studio.sqlite')))
})

test('DAT-5 / DAT-7 旧表单不能悄悄盖掉别人刚改的同一条；同一次保存重发只执行一次',t=>{
 const folder=temp(t,'studio-dat5-'),store=openStore(folder)
 t.after(()=>{try{store.close()}catch{}})
 const base=store.get('demo').rev
 const p=store.get('demo').projects[0]
 const form={type:'project',id:p.id,name:p.name,category:p.type,phase:p.phase,size:p.size,style:p.style,palette:p.palette,brief:p.brief,owner:p.owner,next:p.next,art:p.art}
 store.apply('demo',{...form,brief:'客户新要求：加一个衣帽间'},{rev:base})
 // Same record from the old copy: refused as a conflict.
 assert.throws(()=>store.apply('demo',{...form,name:p.name+'（改名）'},{rev:base}),e=>e.conflict===true)
 assert.equal(store.get('demo').projects[0].brief,'客户新要求：加一个衣帽间')
 // A different record, or a new record, from the old copy is still replayed.
 const other=store.get('demo').projects[1]
 const r=store.apply('demo',{type:'project',id:other.id,name:other.name+'·二',category:other.type,phase:other.phase,size:other.size,style:other.style,palette:other.palette,brief:other.brief,owner:other.owner,next:other.next,art:other.art},{rev:base})
 assert.equal(r.replayed,true)
 const live=store.get('demo').projects.find(x=>!x.closed)
 const cmd={type:'task',title:'出平面图',owner:'u1',project:live.id,description:'客厅和餐厅平面',due:'2026-12-30'}
 const a=store.apply('demo',cmd,{rev:base,cid:'save_0001abcd'})
 const b=store.apply('demo',cmd,{rev:base,cid:'save_0001abcd'})
 assert.equal(b.duplicate,true);assert.equal(b.state.rev,a.state.rev)
 assert.equal(store.get('demo').tasks.filter(x=>x.title==='出平面图').length,1)
 // No number, or a malformed one: behaves as before.
 store.apply('demo',cmd,{rev:base,cid:'bad id!'})
 assert.equal(store.get('demo').tasks.filter(x=>x.title==='出平面图').length,2)
})
