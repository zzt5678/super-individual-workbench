import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {snapshot} from '../src/snapshot.mjs'
import {demoData,emptyState} from '../src/domain.mjs'
import {DatabaseSync} from 'node:sqlite'
test('备份可重新打开，内部附件一致，重复备份不覆盖',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-copy-')),base=new DatabaseSync(join(dir,'studio.sqlite')),dest=join(dir,'new')
 try{
  base.exec('PRAGMA journal_mode=WAL; CREATE TABLE snapshots(space TEXT, rev INTEGER, data TEXT);CREATE TABLE files(space TEXT,id TEXT,bytes BLOB)')
  const s=demoData('2026-12-20');s.assets[0].preview='blob_test'
  const ins=base.prepare('INSERT INTO snapshots VALUES(?,0,?)')
  ins.run('demo',JSON.stringify(s));ins.run('private',JSON.stringify(emptyState()))
  base.prepare('INSERT INTO files VALUES(?,?,?)').run('demo','blob_test',Buffer.from('fixture'))
  assert.deepEqual(await snapshot(dir,dest),{spaces:2,files:1})
  await assert.rejects(snapshot(dir,dest))
  const next=new DatabaseSync(join(dest,'studio.sqlite'),{readOnly:true})
  try{assert.equal(Buffer.from(next.prepare('SELECT bytes FROM files').get().bytes).toString(),'fixture')}finally{next.close()}
 }finally{base.close()}
})
