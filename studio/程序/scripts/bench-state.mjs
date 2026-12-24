// Load test for one workspace with many tasks (SRV-4). Synthetic data in a temporary folder, removed at
// the end. Usage: node scripts/bench-state.mjs [tasks=10000]
// Prints: snapshot size (raw and gzip), read time, one saved command (full answer vs delta), self-check time.
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {openStore} from '../src/store.mjs'
import {demoData,today} from '../src/domain.mjs'
import {Delta} from '../src/delta.mjs'
import {auditDatabase} from '../src/verify.mjs'

const n=Number(process.argv[2])||10000
const folder=mkdtempSync(join(tmpdir(),'studio-bench-'))
const ms=t=>Math.round((performance.now()-t)*10)/10
const kb=b=>Math.round(b/1024)+' KB'
try{
 const store=openStore(folder)
 const d=today(),base=demoData(d)
 const people=base.people.map(p=>p.id),projects=base.projects.map(p=>p.id)
 // Tasks shaped like real ones: a title, a short description and two log lines; one in five finished.
 const tasks=Array.from({length:n},(_,i)=>{
  const done=i%5===0
  return {id:'bench'+i,project:projects[i%projects.length],title:'第 '+i+' 件：核对灯具与吊顶标高',description:'按现场复尺结果核对，交回带尺寸的照片和清单。',owner:people[i%people.length],state:done?'已完成':'进行中',assigned:d,due:d,appt:'',finished:done?d:'',evidence:done?'已交回清单和照片':'',proof:'',parent:'',sent:'',logs:[{on:d,owner:people[i%people.length],state:'待接单',body:'交代',action:'entry'},{on:d,owner:people[i%people.length],state:'进行中',body:'开始做',action:'update'}]}
 })
 const seeded={...base,rev:1,tasks:[...base.tasks,...tasks]}
 store.db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=?').run(1,JSON.stringify(seeded),'private')
 let t=performance.now()
 const s=store.get('private',d)
 const readMs=ms(t)
 const raw=JSON.stringify(s)
 t=performance.now()
 const r=store.apply('private',{type:'staff',name:'压测同事',role:'助理'},{on:d})
 const applyMs=ms(t)
 t=performance.now()
 const delta=Delta.diff(r.base,r.state)
 const diffMs=ms(t)
 const full=JSON.stringify({state:r.state,day:d,rev:r.state.rev}),small=JSON.stringify({day:d,rev:r.state.rev,base:r.base.rev,delta})
 t=performance.now()
 const patched=Delta.patch(r.base,delta)
 const patchMs=ms(t)
 if(JSON.stringify(patched)!==JSON.stringify(r.state))throw Error('增量还原不一致')
 t=performance.now()
 auditDatabase(store.db)
 const checkMs=ms(t)
 const size=store.size('private')
 console.log(JSON.stringify({tasks:n,snapshot:kb(raw.length),snapshotGzip:kb(gzipSync(raw).length),overWarning:size.warn,readMs,applyMs,diffMs,patchMs,checkMs,
  answerFull:kb(full.length),answerFullGzip:kb(gzipSync(full).length),answerDelta:Math.round(small.length)+' B',answerDeltaGzip:gzipSync(small).length+' B'},null,1))
 store.db.close()
}finally{rmSync(folder,{recursive:true,force:true})}
