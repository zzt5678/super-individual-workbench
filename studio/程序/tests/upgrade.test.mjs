import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {inspectFolder,auditState} from '../src/verify.mjs'
import {snapshot} from '../src/snapshot.mjs'
import {job,fresh,step,feedback,verify,ready} from './practice-fixtures.mjs'
import {app} from '../src/server.mjs'
import {fakeModel} from './fake-model.mjs'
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
