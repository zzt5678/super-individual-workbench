import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,existsSync,readFileSync,readdirSync,writeFileSync,utimesSync,chmodSync,openSync,ftruncateSync,closeSync} from 'node:fs'
import {migrateLegacy} from '../src/datadir.mjs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {inspectFolder,auditState} from '../src/verify.mjs'
import {snapshot} from '../src/snapshot.mjs'
import {job,fresh,step,feedback,verify,ready} from './practice-fixtures.mjs'
import {app} from '../src/server.mjs'
import {fakeModel} from './fake-model.mjs'
import {openPages} from './page-fixture.mjs'
import {demoData} from '../src/domain.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {retain,createBackups} from '../src/backup.mjs'
import {openStore} from '../src/store.mjs'
// Temporary folders hold whole databases: removed when this file is done (DAT-11).
const keptDirs=[],keepDir=d=>{keptDirs.push(d);return d}
after(()=>{for(const d of keptDirs)rmSync(d,{recursive:true,force:true})})
test('模拟旧版客户升级，只对临时副本写入，新版空技能不会把演示经验放入私有空间',async()=>{
 const temp=keepDir(mkdtempSync(join(tmpdir(),'skill-migration-'))),dst=join(temp,'fresh')
 const db=new DatabaseSync(join(temp,'studio.sqlite'))
 const legacy=fresh();delete legacy.practice
 try{
  db.exec('CREATE TABLE snapshots(space TEXT PRIMARY KEY,rev INTEGER,data TEXT);CREATE TABLE files(id TEXT PRIMARY KEY,space TEXT,bytes BLOB)')
  for(const key of ['demo','private'])db.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(key,legacy.rev,JSON.stringify(legacy))
 }finally{db.close()}
 const before=inspectFolder(temp)
 assert.equal(before.private.skillsEdition,0)
 await snapshot(temp,dst)
 assert.deepEqual(inspectFolder(dst),before)
 const copy=new DatabaseSync(join(dst,'studio.sqlite'))
 try{
  const upgraded=step(legacy,{...job,skill:'none'},'migrated')
  copy.prepare('UPDATE snapshots SET data=?,rev=? WHERE space=?').run(JSON.stringify(upgraded),upgraded.rev,'private')
 }finally{copy.close()}
 assert.deepEqual(inspectFolder(temp),before)
 const result=inspectFolder(dst).private
 assert.equal(result.skillsEdition,1);assert.equal(result.skills,0)
 assert.equal(result.assets,before.private.assets);assert.equal(result.jobs,1)
})
test('副本检查能识别断开的运行、已核依据、技能版本和库内附件',()=>{
 let s=step(ready(),{...job,skill:'pair_v'},'j')
 s=step(s,{type:'outline',job:'j'},'r')
 s=step(s,{...feedback,job:'j',run:'r'},'f')
 s=step(s,{...verify,record:'f'})
 const report=auditState(s,new Set())
 assert.equal(report.jobs,1);assert.equal(report.runs,1)
 for(const edit of [x=>x.jobs[0].runs=[],x=>x.practice.cases.find(a=>a.id==='e0').approved=false,x=>x.jobs[0].packet.skill.version='missing',x=>x.projects[1].cover='blob_missing']){
  const copy=structuredClone(s);edit(copy)
  assert.throws(()=>auditState(copy,new Set()))
 }
})
// 1.6 kept what was said to the assistant in assistant.sqlite, and the drawings given to it in agent-state/documents.sqlite.
function edition16(dir){
 const db=new DatabaseSync(join(dir,'assistant.sqlite')),a='a'.repeat(32),b='b'.repeat(32),at=Date.UTC(2026,11,20,2)
 db.exec('CREATE TABLE turns(id TEXT PRIMARY KEY, thread TEXT NOT NULL, ts INTEGER NOT NULL, stage TEXT NOT NULL, target TEXT, body TEXT NOT NULL);CREATE TABLE info(key TEXT PRIMARY KEY,value TEXT NOT NULL)')
 const put=(n,thread,stage,more)=>{const r={id:String(n).repeat(32),thread,mode:'auto',stage,ts:at+n*60000,ended:at+n*60000+5000,events:[],reply:'',...more};db.prepare('INSERT INTO turns(id,thread,ts,stage,target,body) VALUES(?,?,?,?,?,?)').run(r.id,thread,r.ts,stage,'',JSON.stringify(r))}
 put(1,a,'done',{text:'锦绣花园的尾款还差多少',reply:'锦绣花园合同 18.6 万，已收 15 万，还差 3.6 万。'})
 put(2,a,'done',{text:'把没收的列成表',reply:'没收的款\n预览',table:[['客户','还差'],['锦绣花园','36000'],['王|姐','1200']]})
 put(3,a,'review',{text:'给王姐建个项目',reply:'请核对后再执行。',proposal:{name:'project'}})
 put(4,b,'failed',{text:'帮我看下合同',note:'没连上内置服务，请检查专用网络。'})
 db.prepare('INSERT INTO turns(id,thread,ts,stage,target,body) VALUES(?,?,?,?,?,?)').run('9'.repeat(32),b,at,'done','','{坏的')
 db.close()
 mkdirSync(join(dir,'agent-state'))
 const docs=new DatabaseSync(join(dir,'agent-state','documents.sqlite'))
 docs.exec('CREATE TABLE documents(id TEXT PRIMARY KEY,scope TEXT,name TEXT,digest TEXT,content BLOB,pages INTEGER,indexed INTEGER,words TEXT,at INTEGER,UNIQUE(scope,digest))')
 docs.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,?)').run('c'.repeat(24),'owner','锦绣花园 A-103 立面.pdf','d1',Buffer.from('%PDF-1.4 sample'),1,1,JSON.stringify(['图号 A-103 主卧衣柜立面']),at)
 docs.close()
 return {a,b}
}
test('1.6 的对话和图纸在升级后接着用：能打开、能搜到、助手记得，只搬一次，坏的一条不挡住别的',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'talks-16-'))),home=keepDir(mkdtempSync(join(tmpdir(),'talks-home-'))),key='u'.repeat(32),{a,b}=edition16(dir)
 const model=await fakeModel(['还差 3.6 万，上次说过。'])
 const open=async()=>{
  const server=app({folder:dir,key,localSeat:true,maintenance:false,home,brainOptions:{env:{STUDIO_CHAT_ENDPOINT:model.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1}}}})
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const base='http://127.0.0.1:'+server.address().port+'/api/v1/',head={Authorization:'Bearer '+key,'X-Studio-Space':'private','Content-Type':'application/json'}
  return {api:(p,body,method)=>fetch(base+p,{method:method||(body?'POST':'GET'),headers:head,body:body&&JSON.stringify(body)}),server,close:()=>new Promise(r=>{server.close(r);server.closeAllConnections()})}
 }
 let w=await open()
 try{
  const list=(await (await w.api('brain/threads')).json()).items
  assert.deepEqual(list.map(x=>x.title).sort(),['以前放进资料库的图纸','帮我看下合同','锦绣花园的尾款还差多少'].sort())
  assert.equal(list.find(x=>x.id===a).at.slice(0,10),'2026-12-20','还是当时的日子')
  const talk=await (await w.api('brain/threads/'+a)).json(),said=talk.turns.map(t=>t.items.map(i=>i.text||'').join('\n'))
  assert.equal(talk.turns.length,3)
  assert.match(said[0],/还差 3\.6 万/)
  assert.match(said[1],/\| 锦绣花园 \| 36000 \|\n\| 王 姐 \| 1200 \|/)
  assert.match(said[2],/没有确认，没有执行/)
  const lost=await (await w.api('brain/threads/'+b)).json()
  assert.equal(lost.turns[0].status,'failed');assert.match(lost.turns[0].error.text,/没连上内置服务/)
  const found=(await (await w.api('brain/threads?q='+encodeURIComponent('锦绣花园尾款'))).json()).items
  assert.equal(found[0].id,a,'搜得到')
  // Going on in the old conversation: the model is told what was said there.
  await w.api('brain/consent',{on:true})
  const sent=await w.api('brain/send',{id:'turn-new-0001',thread:a,text:'还差多少来着'});assert.equal(sent.status,200);await sent.text()
  assert.ok(model.seen.some(r=>r.body.messages.some(m=>m.role==='assistant'&&/已收 15 万/.test(m.content))),'助手看得到以前说过的')
  const drawings=await (await w.api('brain/threads/'+list.find(x=>x.title.includes('图纸')).id)).json()
  assert.equal(drawings.turns[0].user.files[0].name,'锦绣花园 A-103 立面.pdf')
  assert.ok(existsSync(join(dir,'assistant.sqlite')),'旧文件不动')
  await w.api('brain/threads/'+b,undefined,'DELETE')
  await w.close();w=await open()
  const again=(await (await w.api('brain/threads')).json()).items
  assert.deepEqual(again.map(x=>x.id).includes(b),false,'删掉的不会在下次启动时又冒出来')
  assert.equal(again.length,2)
 }finally{await w.close();await model.close()}
})
// fixtures/edition18.json: written by the parts of 1.8.0 itself (store, chat import, talks), with invented people and jobs.
function edition18(dir){
 const v=JSON.parse(readFileSync(new URL('./fixtures/edition18.json',import.meta.url),'utf8'))
 const {company,...demo}=demoData('2026-12-08')
 for(const [file,tables] of [['studio.sqlite',v.studio],['assistant.sqlite',v.assistant]]){
  const db=new DatabaseSync(join(dir,file))
  for(const [name,{sql,rows}] of Object.entries(tables)){
   db.exec(sql);if(name==='snapshots')for(const r of rows)if(r[0]==='demo')r[2]=JSON.stringify(demo)
   for(const r of rows)db.prepare('INSERT INTO "'+name+'" VALUES('+r.map(()=>'?').join(',')+')').run(...r.map(x=>x?.b64!==undefined?Buffer.from(x.b64,'base64'):x))
  }
  db.close()
 }
 return {tables:v.studio,state:JSON.parse(v.studio.snapshots.rows.find(r=>r[0]==='private')[2])}
}
test('1.8 导入过数据的老客户换成 2.0：每条记录、文件、导入、对话都在，能接着办；换之前自动整份另存，能一键换回',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'from-18-'))),key='u'.repeat(32),{tables,state}=edition18(dir),day='2026-12-28'
 const open=async()=>{const x=app({folder:dir,key,maintenance:false,home:dir,program:'2.0 一',brainOptions:{env:{STUDIO_LINK:'off'},options:{workshop:false}},localSeat:true});await new Promise(r=>x.listen(0,'127.0.0.1',r));return x}
 let server=await open()
 try{
  const store=server.studio.store,now=store.get('private',day),same=(a,b,at='')=>{if(a&&typeof a==='object'){assert(b&&typeof b==='object',at);for(const k of Object.keys(a))same(a[k],b[k],at+'.'+k)}else assert.equal(b,a,at)}
  same(state,now);auditState(now,new Set(tables.files.rows.map(r=>r[0])))
  for(const [name,{rows}] of Object.entries(tables))if(!['snapshots','settings','journal'].includes(name)){
   const width=rows[0]?.length||0,have=store.db.prepare('SELECT * FROM "'+name+'"').all().map(r=>JSON.stringify(Object.values(r).slice(0,width).map(v=>v instanceof Uint8Array?{b64:Buffer.from(v).toString('base64')}:v)))
   for(const r of rows)assert(have.includes(JSON.stringify(r)),name)
  }
  const page=openPages(now,{day});for(const t of now.tasks)assert(await page.act('taskInfo:'+t.id));for(const w of Dispatch.state(now).work)assert(await page.act('txDetail:'+w.id));for(const x of now.projects)assert(page.page(1,x.id));for(const i of [0,1,2,3,5,7,8,9,10,13,14])assert(page.page(i))
  const saved=readdirSync(join(dir,'backups'));assert.equal(saved.length,1);assert.match(saved[0],/-pre-upgrade-/)
  const go=c=>store.apply('private',c,{on:day}).state,work=q=>Dispatch.state(store.get('private',day)).work.find(q)
  const t=now.tasks.find(t=>t.state==='待接单'&&!t.sent&&!Dispatch.forTask(now,t.id)),w=work(w=>w.status==='review')
  go({type:'o-mark-sent',id:t.id});go({type:'o-result',id:t.id,body:'量好了',evidence:'见照片'});assert(go({type:'o-approve',id:t.id}).tasks.find(x=>x.id===t.id).finished);go({type:'d-accept',id:w.id})
  for(const x of now.inbox.filter(x=>x.status==='open'))go({type:'inbox-accept',id:x.id})
  const base='http://127.0.0.1:'+server.address().port,H={Authorization:'Bearer '+key,'X-Studio-Space':'private','Content-Type':'application/json'},get=async p=>(await fetch(base+p,{headers:H})).json()
  assert.equal((await get('/api/v1/chat/batches')).items.length,tables.chat_batches.rows.length);assert.match(JSON.stringify(await get('/api/v1/brain/threads')),/借景小院/)
  const back=await fetch(base+'/api/v1/ops/backups/restore',{method:'POST',headers:H,body:JSON.stringify({name:saved[0]})});assert.equal(back.status,200)
  const was=store.get('private',day);for(const k of ['people','projects','tasks','assets','memory','dispatch','inbox'])assert.deepEqual(was[k],now[k],k)
 }finally{await new Promise(r=>server.close(r))}
 server=await open();try{assert.equal(readdirSync(join(dir,'backups')).filter(n=>/pre-upgrade/.test(n)).length,1,'同一版再打开，不再另存')}finally{await new Promise(r=>server.close(r))}
})
test('「升级前」的备份不被每天的清理带走，最近三份一直留着',()=>{
 const at=n=>Date.UTC(2026,11,28)-n*864e5,items=[400,300,200,100].map(n=>({name:'u'+n,at:at(n),reason:'pre-upgrade'})).concat(Array.from({length:120},(_,i)=>({name:'d'+i,at:at(i),reason:'daily'})))
 const keep=retain(items,at(0));assert.deepEqual(items.filter(x=>x.reason==='pre-upgrade'&&keep.has(x.name)).map(x=>x.name),['u300','u200','u100']);assert(!keep.has('d90'))
})

const copies=dir=>{try{return readdirSync(join(dir,'backups')).filter(n=>/-pre-upgrade-/.test(n)).sort()}catch{return []}}
const starter=(dir,o={})=>app({folder:dir,key:'u'.repeat(32),maintenance:false,home:dir,program:'2.0 一',brainOptions:{env:{STUDIO_LINK:'off'},options:{workshop:false}},localSeat:true,...o})
const up=async(dir,o)=>{const x=starter(dir,o);await new Promise(r=>x.listen(0,'127.0.0.1',r));return x},down=x=>new Promise(r=>x.close(r))
// What 1.8 does to the folder while it is in use again: a record more, its own note about the last backup, a talk more.
function back18(dir,name,ts){
 const db=new DatabaseSync(join(dir,'studio.sqlite')),r=db.prepare("SELECT rev,data FROM snapshots WHERE space='private'").get(),v=JSON.parse(r.data);v.rev=r.rev+1;v.projects.unshift({...v.projects[0],id:'back_'+ts,name})
 db.prepare("UPDATE snapshots SET rev=?,data=? WHERE space='private'").run(v.rev,JSON.stringify(v));db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('backup.last',?)").run(JSON.stringify({name:'studio-20261228-090000-startup-aaaa.sqlite',at:'2026-12-28T01:00:00.000Z',ok:true}));db.close()
 const talks=new DatabaseSync(join(dir,'assistant.sqlite')),cols=talks.prepare('SELECT name FROM pragma_table_info(?)').all('turns').map(c=>c.name),last=talks.prepare('SELECT * FROM turns ORDER BY rowid DESC LIMIT 1').get(),body={...JSON.parse(last.body),id:'turn_'+ts,thread:'thread_'+ts,text:name+'的尾款收了没有',ts,ended:ts+1000}
 const row={...last,body:JSON.stringify(body)};for(const c of cols)if(c==='id')row[c]=body.id;else if(c==='thread')row[c]=body.thread;else if(c==='ts')row[c]=ts
 talks.prepare('INSERT INTO turns('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')').run(...cols.map(c=>row[c]));talks.close()
}
test('退回 1.8 用一阵再换回来：这段时间的记录另存一份「升级前」，和助手说的话也跟过来；同一版重开不多存',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'back-18-')));edition18(dir)
 await down(await up(dir));assert.equal(copies(dir).length,1);await down(await up(dir));assert.equal(copies(dir).length,1)
 await new Promise(r=>setTimeout(r,1100));back18(dir,'退回去时建的项目',Date.now())   // the names of the copies go by the second
 const x=await up(dir),talks=()=>x.studio.store.db.prepare("SELECT title FROM brain_threads WHERE space='private'").all().map(r=>r.title)
 try{
  assert.equal(copies(dir).length,2);const kept=new DatabaseSync(join(dir,'backups',copies(dir)[1]),{readOnly:true});assert.match(kept.prepare("SELECT data FROM snapshots WHERE space='private'").get().data,/退回去时建的项目/);kept.close()
  assert.equal(talks().filter(t=>/退回去时建的项目/.test(t)).length,1);const n=talks().length;x.studio.store.db.prepare("DELETE FROM brain_threads WHERE title LIKE '%退回去时建的项目%'").run();x.studio.store.db.prepare("DELETE FROM brain_turns WHERE id LIKE 'turn_%'").run();await down(x)
  const y=await up(dir);try{assert.equal(y.studio.store.db.prepare("SELECT COUNT(*) AS n FROM brain_threads WHERE space='private'").get().n,n-1,'搬过来又删掉的，不会再冒出来')}finally{await down(y)}
 }finally{if(x.listening)await down(x)}
 await down(await up(dir));assert.equal(copies(dir).length,2)
})
test('旧的还开着时点了新的：没开成不算换过版，也不反复另存；同一个号的新程序照样先另存；只导入过聊天的也另存',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'taken-'))),plug=(await import('node:net')).createServer();edition18(dir);await new Promise(r=>plug.listen(0,'127.0.0.1',r))
 for(let i=0;i<3;i++){const x=starter(dir),e=await new Promise(r=>{x.once('error',r);x.listen(plug.address().port,'127.0.0.1')});assert.equal(e.code,'EADDRINUSE');assert.equal(x.studio.store.setting('app.version',''),'');x.studio.store.close()}
 plug.close();assert.equal(copies(dir).length,1)
 await new Promise(r=>setTimeout(r,1100));back18(dir,'旧的里面接着干的',Date.now());await down(await up(dir));assert.equal(copies(dir).length,2)
 await new Promise(r=>setTimeout(r,1100));await down(await up(dir,{program:'2.0 二'}));assert.equal(copies(dir).length,3);await down(await up(dir,{program:'2.0 二'}));assert.equal(copies(dir).length,3)
 const chats=keepDir(mkdtempSync(join(tmpdir(),'chats-')));edition18(chats);const db=new DatabaseSync(join(chats,'studio.sqlite'));db.exec("UPDATE snapshots SET rev=0,data=json_set(data,'$.rev',0)");db.exec('DELETE FROM journal');db.close();await down(await up(chats));assert.equal(copies(chats).length,1)
 const none=keepDir(mkdtempSync(join(tmpdir(),'none-')));await down(await up(none));await down(await up(none,{program:'2.0 二'}));assert.equal(copies(none).length,0,'新装的没有东西可存')
 const talked=await up(none);talked.studio.store.db.exec("INSERT INTO brain_turns(id,thread,space,at,ended,status,user,items,error) VALUES('t1','h1','private',1,2,'done','{}','[]','')");await down(talked);await down(await up(none,{program:'2.0 三'}));assert.equal(copies(none).length,1,'只和助手说过话的，也先存一份')
})
test('另存到一半被关掉，留下的半份下次清走；正在写的不碰。存不下时先照常开，下次再存',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'half-')));edition18(dir);mkdirSync(join(dir,'backups'));const part=(n,h)=>{const f=join(dir,'backups',n);writeFileSync(f,'x');const at=new Date(Date.now()-h*36e5);utimesSync(f,at,at);return f}
 const old=[part('.studio-20261201-090000-pre-upgrade-abcd.sqlite.partial',5),part('.studio-20261201-090000-pre-upgrade-abcd.sqlite.partial-journal',5)],now=part('.studio-20261228-090000-startup-abcd.sqlite.partial',0)
 const usb=keepDir(mkdtempSync(join(tmpdir(),'usb-'))),far=join(usb,'.studio-20261201-090000-startup-abcd.sqlite.partial');writeFileSync(far,'x');utimesSync(far,new Date(Date.now()-18e6),new Date(Date.now()-18e6));const s0=openStore(dir);s0.setSetting('backup.extraDir',usb);s0.close()
 await down(await up(dir));assert(!old.some(existsSync));assert(existsSync(now));assert(!existsSync(far),'第二份备份的地方也清')
 const full=keepDir(mkdtempSync(join(tmpdir(),'full-')));edition18(full);writeFileSync(join(full,'backups'),'不是文件夹');const x=await up(full);assert.equal(x.studio.store.setting('app.version',''),'');await down(x);rmSync(join(full,'backups'));await down(await up(full));assert.equal(copies(full).length,1)
})
test('恢复一份刚好该清掉的备份：先做的那份「恢复前」不会把它清走',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'spare-'))),store=openStore(dir);let at=new Date(2026,11,27,9).getTime();const b=createBackups({store,now:()=>at});try{
  const first=await b.create('manual');at+=36e5;await b.create('manual');at=new Date(2026,11,28,9,30).getTime();const daily=b.create('daily');assert.equal((await b.restore(first.name)).restored,first.name,'每天那份正在存的时候点恢复，也不会把它清走');await daily;assert(b.list().some(x=>x.name===first.name))
 }finally{store.close()}
})

const oldTalks=(dir,f)=>{const db=new DatabaseSync(join(dir,'assistant.sqlite'));try{return f(db)}finally{db.close()}}
const say18=(dir,id,stage,ts,more)=>oldTalks(dir,db=>{const r={id,thread:'th_'+id,stage,ts,ended:ts+1000,reply:'',text:id,...more};db.prepare('INSERT INTO turns(id,thread,ts,stage,target,body) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET stage=excluded.stage,body=excluded.body').run(id,r.thread,ts,stage,'',JSON.stringify(r))})
const told=(x,id)=>{const t=x.studio.store.db.prepare('SELECT status,items,error FROM brain_turns WHERE id=?').get(id),m=x.studio.store.db.prepare("SELECT data FROM brain_messages WHERE turn=? AND json_extract(data,'$.role')='assistant'").all(id).map(r=>JSON.parse(r.data).content);return t&&{status:t.status,text:JSON.parse(t.items).map(i=>i.text).join(''),error:t.error,m}}
test('在 1.8 里问到一半、等确认的那句：回去办完了，再打开 2.0 看到的是办完的样子，助手也不会以为没办',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'later-'))),at=Date.now()-6e4;edition18(dir)
 say18(dir,'ask','review',at,{text:'给王姐建个项目，叫云栖小院',reply:'请核对后再执行。'});say18(dir,'run','running',at+1,{text:'云栖小院的尾款还差多少'});say18(dir,'gone','running',at+2,{text:'这句会删掉'})
 let x=await up(dir);assert.match(told(x,'ask').text,/没有确认，没有执行/);assert.equal(told(x,'run').status,'interrupted');x.studio.store.db.exec("DELETE FROM brain_turns WHERE id='gone';DELETE FROM brain_messages WHERE turn='gone'");await down(x)
 say18(dir,'ask','done',at,{text:'给王姐建个项目，叫云栖小院',reply:'项目「云栖小院」已建好。'});say18(dir,'run','done',at+1,{text:'云栖小院的尾款还差多少',reply:'还差 3.6 万。'});say18(dir,'gone','done',at+2,{text:'这句会删掉',reply:'答了'})
 x=await up(dir);try{
  assert.deepEqual(told(x,'ask'),{status:'done',text:'项目「云栖小院」已建好。',error:'',m:['项目「云栖小院」已建好。']});assert.deepEqual(told(x,'run'),{status:'done',text:'还差 3.6 万。',error:'',m:['还差 3.6 万。']});assert.equal(told(x,'gone'),undefined,'删掉的不会回来')
 }finally{await down(x)}
})
test('电脑时间走快过：以后在 1.8 里说的照样带过来，删掉的不会一开就回来；上一版只记了时间的也接得上',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'clock-'))),now=Date.now();edition18(dir);say18(dir,'ahead','done',now+288e5,{reply:'好'})
 let x=await up(dir);assert(told(x,'ahead'));x.studio.store.db.exec("DELETE FROM brain_turns WHERE id='ahead';DELETE FROM brain_threads WHERE id='th_ahead'")
 const was=x.studio.store.setting('earlier.talks.private');x.studio.store.setSetting('earlier.talks.private',{...was,at:new Date(now+288e5).toISOString()});await down(x)
 say18(dir,'after','done',now,{reply:'好'});x=await up(dir);try{assert.equal(told(x,'ahead'),undefined);assert(told(x,'after'))}finally{await down(x)}
 // The release before this one kept no list of what it had brought.
 const db=new DatabaseSync(join(dir,'studio.sqlite'));db.exec('DROP TABLE brain_earlier');db.prepare("UPDATE settings SET value=? WHERE key='earlier.talks.private'").run(JSON.stringify({n:3,at:new Date(now+1e3).toISOString()}));db.close()
 say18(dir,'newer','done',now+5e3,{reply:'好'});x=await up(dir);try{assert(told(x,'newer'));assert(told(x,'after'))}finally{await down(x)}
})
test('换回「升级前」那份以后，这段时间和助手说的话马上还在，再开一次也在；存不下的那次，下回补存',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'again-')));edition18(dir);await down(await up(dir));await new Promise(r=>setTimeout(r,1100));back18(dir,'退回去时建的项目',Date.now())
 let x=await up(dir);const titles=()=>x.studio.store.db.prepare("SELECT title FROM brain_threads WHERE space='private'").all().filter(r=>/退回去时建的项目/.test(r.title)).length
 try{
  const r=await fetch('http://127.0.0.1:'+x.address().port+'/api/v1/ops/backups/restore',{method:'POST',headers:{Authorization:'Bearer '+'u'.repeat(32),'X-Studio-Space':'private','Content-Type':'application/json'},body:JSON.stringify({name:copies(dir)[1]})});assert.equal(r.status,200);assert.equal(titles(),1)
 }finally{await down(x)}
 x=await up(dir);assert.equal(titles(),1);await down(x)
 if(process.platform==='win32'||process.getuid?.()===0)return
 await new Promise(r=>setTimeout(r,1100));back18(dir,'又退回去一次',Date.now());const n=copies(dir).length;chmodSync(join(dir,'backups'),0o500)
 try{x=await up(dir)}finally{chmodSync(join(dir,'backups'),0o700)}
 await createBackups({store:x.studio.store}).create('startup');await down(x);assert.equal(copies(dir).length,n);await down(await up(dir));assert.equal(copies(dir).length,n+1)
})
test('回到 1.8 只是删掉一份导入、又导了一份：条数一样，也算有新东西，照样先存',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'swap-')));edition18(dir);await down(await up(dir));await new Promise(r=>setTimeout(r,1100))
 const db=new DatabaseSync(join(dir,'studio.sqlite')),last=db.prepare('SELECT * FROM chat_batches ORDER BY at DESC LIMIT 1').get(),row={...last,id:'cb_new',name:'退回时导入的群',at:Date.now()};db.prepare('DELETE FROM chat_batches WHERE id=?').run(last.id)
 db.prepare('INSERT INTO chat_batches('+Object.keys(row).join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('backup.last',?)").run(JSON.stringify({name:'x',at:'2026-12-28T01:00:00.000Z',ok:true}));db.close()
 await down(await up(dir));assert.equal(copies(dir).length,2)
})
test('App 里只聊过天、导入过聊天：旁边多出一个空的旧文件夹，也不会把 App 里的换掉',async()=>{
 const root=keepDir(mkdtempSync(join(tmpdir(),'beside-'))),target=join(root,'app'),legacy=join(root,'folder');mkdirSync(target);mkdirSync(legacy)
 openStore(legacy).close();edition18(target);const db=new DatabaseSync(join(target,'studio.sqlite'));db.exec("UPDATE snapshots SET rev=0,data=json_set(data,'$.rev',0);DELETE FROM journal");const n=db.prepare('SELECT COUNT(*) AS n FROM chat_batches').get().n;db.close();assert(n>0)
 assert.equal((await migrateLegacy({target,legacy:[legacy]})).reason,'exists');const same=new DatabaseSync(join(target,'studio.sqlite'),{readOnly:true});assert.equal(same.prepare('SELECT COUNT(*) AS n FROM chat_batches').get().n,n);same.close()
 // Nothing at all in it: then the old records are brought over as before.
 const empty=join(root,'empty');mkdirSync(empty);openStore(empty).close();assert.equal((await migrateLegacy({target:empty,legacy:[target]})).migrated,true)
})

test('旧文件夹搬进 App：和助手说过的话、示例里的话、画过的图一起搬，不只搬公司记录；上一版搬漏了的，再打开就补上，只补一次',async()=>{
 const root=keepDir(mkdtempSync(join(tmpdir(),'whole-'))),legacy=join(root,'folder'),target=join(root,'app');mkdirSync(legacy);edition18(legacy);const n=oldTalks(legacy,db=>db.prepare('SELECT COUNT(*) AS n FROM turns').get().n);assert(n>0)
 assert.equal((await migrateLegacy({target,legacy:[legacy]})).migrated,true)
 const names=dir=>readdirSync(dir,{recursive:true}).filter(f=>/(?:assistant|assistant-demo|documents)\.sqlite$/.test(f)).sort();assert.deepEqual(names(target),names(legacy));assert.equal(oldTalks(target,db=>db.prepare('SELECT COUNT(*) AS n FROM turns').get().n),n)
 let x=await up(target);const talks=()=>x.studio.store.db.prepare("SELECT COUNT(*) AS n FROM brain_threads WHERE space='private'").get().n,had=talks();assert(had>0);await down(x)
 // The release before this one moved the records only.
 const late=join(root,'late');mkdirSync(late);assert.equal((await migrateLegacy({target:late,legacy:[legacy]})).migrated,true);for(const f of names(late))rmSync(join(late,f))
 x=await up(late);assert.equal(talks(),0);await down(x);assert.equal((await migrateLegacy({target:late,legacy:[legacy]})).reason,'exists');x=await up(late);assert.equal(talks(),had);await down(x)
 say18(legacy,'afterwards','done',Date.now(),{reply:'好'});assert.equal((await migrateLegacy({target:late,legacy:[legacy]})).reason,'exists');x=await up(late);assert.equal(told(x,'afterwards'),undefined,'搬完以后，两边各记各的');await down(x)
})
test('换回一份 2.0 的备份：备份以后在 1.8 里问的那一句也还在，不管那份备份里有没有记「哪些已经带过来」',async()=>{
 for(const kind of ['从没在 1.8 里说过话','上一版存的']){
  const dir=keepDir(mkdtempSync(join(tmpdir(),'silent-')));edition18(dir);if(kind[0]==='从')oldTalks(dir,db=>db.exec('DELETE FROM turns'))
  let x=await up(dir);if(kind[0]==='上')x.studio.store.db.exec('DROP TABLE brain_earlier');const copy=(await createBackups({store:x.studio.store}).create('manual')).name;await down(x)
  say18(dir,'only','done',Date.now(),{text:'尾款收了没有',reply:'收了'});x=await up(dir);assert(told(x,'only'),kind);const before=x.studio.store.db.prepare('SELECT COUNT(*) AS n FROM brain_turns').get().n
  const r=await fetch('http://127.0.0.1:'+x.address().port+'/api/v1/ops/backups/restore',{method:'POST',headers:{Authorization:'Bearer '+'u'.repeat(32),'X-Studio-Space':'private','Content-Type':'application/json'},body:JSON.stringify({name:copy})});assert.equal(r.status,200);assert(told(x,'only'),kind+'：换回以后');await down(x);x=await up(dir)
  try{assert(told(x,'only'),kind+'：再打开');assert.equal(x.studio.store.db.prepare('SELECT COUNT(*) AS n FROM brain_turns').get().n,before,'没有重复的');x.studio.store.db.exec("DELETE FROM brain_turns WHERE id='only';DELETE FROM brain_threads WHERE id='th_only'")}finally{await down(x)}
  x=await up(dir);try{assert.equal(told(x,'only'),undefined,'以后删掉的不会回来')}finally{await down(x)}
 }
})
test('换回一份还没带过图纸的旧备份：以前放进来的图纸还在；「不用先问我」不跟着备份走',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'drawn-')));edition16(dir);let x=await up(dir)
 const db=()=>x.studio.store.db,drawn=()=>db().prepare("SELECT COUNT(*) AS n FROM brain_files WHERE thread='earlier_drawings'").get().n
 try{
  assert.equal(drawn(),1);for(const t of ['brain_files','brain_turns','brain_messages'])db().exec("DELETE FROM "+t+" WHERE thread='earlier_drawings'")
  db().exec("DELETE FROM brain_threads WHERE id='earlier_drawings';DELETE FROM settings WHERE key='earlier.drawings'");x.studio.store.setSetting('desk.prefs',{address:'陈姐',trust:'all'})
  const copy=(await createBackups({store:x.studio.store}).create('manual')).name;db().exec("DELETE FROM settings WHERE key='desk.prefs'");await down(x);x=await up(dir);assert.equal(drawn(),1)
  const r=await fetch('http://127.0.0.1:'+x.address().port+'/api/v1/ops/backups/restore',{method:'POST',headers:{Authorization:'Bearer '+'u'.repeat(32),'X-Studio-Space':'private','Content-Type':'application/json'},body:JSON.stringify({name:copy})});assert.equal(r.status,200)
  assert.equal(drawn(),1);assert.deepEqual(x.studio.store.setting('desk.prefs'),{address:'陈姐'})
 }finally{await down(x)}
})
test('下载备份一段一段地发，不整个读进内存；下到一半关掉也不影响工作台',async()=>{
 const dir=keepDir(mkdtempSync(join(tmpdir(),'down-')));edition18(dir);const x=await up(dir),url='http://127.0.0.1:'+x.address().port+'/api/v1/ops/backups/',headers={Authorization:'Bearer '+'u'.repeat(32),'X-Studio-Space':'private'},name=copies(dir)[0]
 try{
  const r=await fetch(url+name,{headers}),body=Buffer.from(await r.arrayBuffer());assert.equal(r.status,200);assert.equal(r.headers.get('content-length'),String(body.length));assert(body.equals(readFileSync(join(dir,'backups',name))))
  // Larger than what readFileSync takes. A file with a hole: nothing is written to the disk.
  const size=2362232012,big='studio-20261220-090000-manual-abcd.sqlite',fd=openSync(join(dir,'backups',big),'w');ftruncateSync(fd,size);closeSync(fd)
  const c=new AbortController(),b=await fetch(url+big,{headers,signal:c.signal});assert.equal(b.status,200);assert.equal(Number(b.headers.get('content-length')),size);await b.body.getReader().read();c.abort()
  assert.equal((await fetch(url+name,{headers})).status,200)
 }finally{await down(x)}
})
