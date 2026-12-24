import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {inspectFolder,auditState} from '../src/verify.mjs'
import {snapshot} from '../src/snapshot.mjs'
import {job,fresh,step,feedback,verify,ready} from './practice-fixtures.mjs'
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
