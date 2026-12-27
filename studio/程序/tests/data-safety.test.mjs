// 记录不能不声不响地变少、变错或带出去：撤回、导入表格、口头日期、删大台账、整理行业包、换电脑。
import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {change,emptyState,undoList} from '../src/domain.mjs'
import {Owner} from '../src/owner.mjs'
import {Company} from '../src/company.mjs'
import {openStore} from '../src/store.mjs'
import {createBackups} from '../src/backup.mjs'
import {createPacks} from '../src/brain/packs.mjs'
import {runTool} from '../src/brain/tools.mjs'
import {app} from '../src/server.mjs'
import {diskTrouble,startProblem} from '../src/datadir.mjs'
const day='2026-12-26'
test('撤回加列、加选项：后来记过内容就不让撤，内容不会不见',()=>{
 let n=0;const act=(s,c)=>change(s,c,day,'x'+(++n)),cols=(...f)=>({type:'c-ledger',id:'x1',fields:f})
 let s=act(emptyState(),{type:'c-ledger',name:'应收款',fields:[{name:'客户'},{name:'状态',type:'select',options:['未收','已收']}]})
 s=act(s,cols({name:'金额',type:'money'}));const col='x'+n;s=act(s,{type:'c-entry',ledger:'x1',values:{客户:'禾香楼',金额:8800}})
 assert.equal(undoList(s).find(u=>u.id===col).can,false);assert.throws(()=>act(s,{type:'undo',key:col}),/后来又记了 1 条/)
 s=act(s,cols({key:'f2',name:'状态',type:'select',options:['未收','已收','部分收到']}));const opt='x'+n;s=act(s,{type:'c-entry',ledger:'x1',values:{客户:'老周',状态:'部分收到'}})
 assert.throws(()=>act(s,{type:'undo',key:opt}),/后来又记了 1 条/)
})
test('按一列认已有记录：同一张表里两行客户一样、金额不一样，不会合成一条',()=>{
 const s=change(emptyState(),{type:'c-ledger',name:'应收款',fields:[{name:'客户'},{name:'金额',type:'money'}]},day,'l1')
 assert.throws(()=>change(s,{type:'c-entries',ledger:'l1',match:'客户',rows:[{客户:'老周',金额:1000},{客户:'老周',金额:2500}]},day,'e1'),/分不清/)
})
test('说了几月底就是几月底',()=>{
 for(const [t,v] of [['马总3月底前付尾款','2026-03-31'],['2月底结账','2026-02-28'],['明年3月底续约','2027-03-31'],['明年年底到期','2027-12-31']])assert.equal(Owner.when(t,'2026-01-20').due,v,t)
 assert.equal(Company.readDay('3月底','2026-01-20','ahead'),'2026-03-31')
})
const shop=t=>{const dir=mkdtempSync(join(tmpdir(),'data-safety-')),store=openStore(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});return {store,act:c=>store.apply('private',c,{on:day}).state,get:()=>store.get('private',day)}}
test('删掉一本大台账再撤回，记录都回到原来的样子',async t=>{
 const {store,act,get}=shop(t);act({type:'c-ledger',name:'应收款',fields:[{name:'客户'},{name:'金额',type:'money'},{name:'说明'}]});const id=get().company.ledgers[0].id
 for(let i=0;i<1200;i+=400)act({type:'c-entries',ledger:id,rows:Array.from({length:400},(_,k)=>({客户:'客户'+(i+k),金额:i+k+1,说明:'第'+(i+k)+'批货，老街口仓库发出，签收人马师傅，回单在前台'}))})
 const ctx=(o={})=>{let c;return {space:'private',day,now:0,zone:'',approved:false,guard:'',bossText:'',get state(){return c||=get()},write(k){const r=store.apply('private',k,{on:day,via:'助手'});c=r.state;const ch=r.state.changes[0];return {id:ch.id,state:r.state,change:ch,receipt:{id:ch.id,text:ch.msg,ref:'',undo:true}}},...o}}
 const args={name:'应收款',action:'delete'},card=await runTool('save_ledger',args,ctx());assert.ok((await runTool('save_ledger',args,ctx({approved:true,guard:card.approval.guard}))).ok)
 for(let u;(u=undoList(get())[0])?.can&&!get().company.entries.some(e=>!e.archived);)act({type:'undo',key:u.id})
 assert.equal(get().company.entries.filter(e=>!e.archived).length,1200)
})
test('整理行业包：只在台账记录里出现过的客户名也不会带出去',t=>{
 const {store,act}=shop(t),packs=createPacks({store}),names=['旺福记','满堂红','聚福楼','小辣椒饭馆','天天鲜']
 act({type:'c-ledger',name:'应收款',fields:[{name:'客户'},{name:'金额',type:'money'}]});for(const n of names)act({type:'c-entry',ledger:'应收款',values:{客户:n,金额:100}})
 for(const [i,n] of names.entries()){const s=act({type:'sk-note',text:n+'结账要催',title:'结账规矩'+'甲乙丙丁戊'[i],do:['给'+n+'送货要先收款再卸货']});act({type:'sk-note-status',id:s.practice.lessons[0].id,status:'已核实'})}
 act({type:'c-profile',set:{phases:['接单','送旺福记','收款']}})
 const f=JSON.stringify(packs.finishHarvest('private',{pack:packs.harvest('private',{name:'送货做法',industries:['粮油'],day}).pack}));assert.deepEqual(names.filter(n=>f.includes(n)),[])
})
test('换电脑后从备份恢复：公司名、称呼和自己导入的行业包一起回来；这台已经设过的不动',async t=>{
 const a=shop(t),b=shop(t),c=shop(t);a.store.setSetting('brand',{name:'禾香五金',logo:'data:image/png;base64,AAAA',accent:'#2f6f5e'});a.store.setSetting('desk.prefs',{address:'王总'});a.act({type:'staff',name:'周敏',role:'店长'})
 const ba=createBackups({store:a.store}),file=join(ba.dir,(await ba.create('manual')).name)
 c.store.setSetting('brand',{name:'这台的名字',logo:'',accent:''})
 for(const [x,name] of [[b,'禾香五金'],[c,'这台的名字']]){
  const m=createBackups({store:x.store}),own=(await m.create('manual')).name.replace(/-manual-.*/,'-uploaded-abcd.sqlite');copyFileSync(file,join(m.dir,own));await m.restore(own)
  assert.equal(x.store.setting('brand',null).name,name);assert.equal(x.store.setting('brand',null).accent,'#2f6f5e','首次卡片没填的，从备份补上');assert.ok(x.store.setting('brand',null).logo);assert.equal(x.store.setting('desk.prefs',null).address,'王总');assert.ok(x.get().people.some(p=>p.name==='周敏'))
 }
})
const KEY='k'.repeat(32),head={Authorization:'Bearer '+KEY,'X-Studio-Space':'private','Content-Type':'application/json'}
async function opened(t,folder){
 const server=app({folder,home:folder,key:KEY,localSeat:true,maintenance:false});server.listen(0,'127.0.0.1');await once(server,'listening')
 let on=true;const close=async()=>{if(!on)return;on=false;server.close();server.closeAllConnections();await once(server,'close')};t.after(close)
 return {server,close,api:async(path,body)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/v1/'+path,{method:body?'POST':'GET',headers:head,body:body&&JSON.stringify(body)});return {status:r.status,body:await r.json()}}}
}
for(const [how,harm] of [['整个文件都坏了',()=>Buffer.alloc(9000,7)],['文件中间坏了一截',b=>{const c=Buffer.from(b);c.fill(0xa5,4096);return c}],['只剩半个文件头',b=>b.subarray(0,60)]])test('记录文件坏了（'+how+'）：换成最近一份好的备份接着开，坏的留着，老板看得到换成了哪天的',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'data-damaged-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStore(dir),file=join(dir,'studio.sqlite'),staff=name=>store.apply('private',{type:'staff',name,role:'店长'},{on:day})
 staff('周敏');const b=createBackups({store}),name=(await b.create('daily')).name;staff('后来的');store.close()
 for(const x of ['-wal','-shm'])rmSync(file+x,{force:true})
 const bad=harm(readFileSync(file));writeFileSync(file,bad)
 writeFileSync(join(b.dir,'studio-20991231-235959-daily.sqlite'),'这份备份也是坏的')
 let w=await opened(t,dir),r=await w.api('state')
 assert.deepEqual(r.body.state.people.map(p=>p.name),['周敏'])
 assert.equal(r.body.rescued.backup,name);assert.match(r.body.rescued.from,/^20\d\d-/)
 assert.deepEqual(readFileSync(join(dir,r.body.rescued.aside)),bad,'坏的文件原样留着')
 assert.equal((await w.api('change',{command:{type:'staff',name:'补上的',role:'店员'}})).status,200)
 await w.close();w=await opened(t,dir)
 assert.deepEqual((await w.api('state')).body.state.people.map(p=>p.name).sort(),['补上的','周敏'].sort(),'下次打开不会又换回备份')
 assert.equal(readdirSync(dir).filter(n=>/\.damaged-\d{8}-\d{6}$/.test(n)).length,1)
})
test('记录文件只坏了一处：坏的那部分用备份，其余的一条不少；公司记录退回去以后照样能存',async t=>{
 // The damaged page: the first one of a table, or, without a table, the one with the newest change in the company record.
 const go=async(table,{keep=true}={})=>{
  const dir=mkdtempSync(join(tmpdir(),'data-part-')),file=join(dir,'studio.sqlite');t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let w=await opened(t,dir);const note=(id,text)=>w.server.studio.store.db.prepare('INSERT INTO brain_notes(id,space,text,at,updated) VALUES(?,?,?,?,?)').run(id,'private',text,1,1)
  await w.api('change',{command:{type:'staff',name:'周敏',role:'店长'}});note('n1','先记的');if(keep)await w.server.studio.backups.create('manual')
  await w.api('change',{command:{type:'staff',name:'后来的',role:'店员'}});note('n2','备份以后记的')
  for(let i=0;i<12;i++)assert.equal((await w.api('change',{command:{type:'o-entry',body:'流水'+i+'号'+'长'.repeat(600)}})).status,200)
  const last=(await w.api('state')).body.state.changes[0].id;await w.close()
  const db=new DatabaseSync(file);db.exec('PRAGMA wal_checkpoint(TRUNCATE)');const root=table&&db.prepare('SELECT rootpage AS p FROM sqlite_master WHERE name=?').get(table).p;db.close()
  const b=readFileSync(file),page=root?root-1:Math.floor([last,last.slice(0,18),last.slice(18)].map(x=>b.lastIndexOf(x)).find(n=>n>=0)/4096);b.fill(0xa5,page*4096,page*4096+4096);writeFileSync(file,b)
  w=await opened(t,dir);const {state,rescued}=(await w.api('state')).body,saved=await w.api('change',{command:{type:'staff',name:'再加的',role:'店员'}})
  const notes=()=>w.server.studio.store.db.prepare('SELECT id FROM brain_notes ORDER BY id').all().map(r=>r.id)
  return {people:state.people.map(p=>p.name).sort(),entries:state.changes.length,lost:rescued?.lost,saved:saved.status,notes}
 }
 let r=await go('brain_notes');assert.deepEqual(r.people,['周敏','后来的'].sort());assert.deepEqual(r.lost,['助手记住的事']);assert.deepEqual(r.notes(),['n1']);assert.equal(r.saved,200)
 r=await go('');assert.deepEqual(r.people,['周敏']);assert.deepEqual(r.lost,['公司的记录']);assert.deepEqual(r.notes(),['n1','n2']);assert.equal(r.saved,200,'日志比记录新，下一次保存不能被挡住')
 r=await go('brain_notes',{keep:false});assert.deepEqual(r.people,['周敏','后来的'].sort(),'没有备份也照样打开，读得出来的都在');assert.deepEqual(r.lost,['助手记住的事']);assert.equal(r.saved,200)
 r=await go('journal',{keep:false});assert.deepEqual(r.people,['周敏','后来的'].sort());assert.equal(r.saved,200,'日志坏了也不能让每次保存都失败')
})
test('记录文件不见了、备份还在：不是一个空的工作台，接着用备份；第一次打开没有备份就是空的',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'data-gone-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let w=await opened(t,dir);assert.equal((await w.api('state')).body.rescued,null)
 await w.api('change',{command:{type:'staff',name:'周敏',role:'店长'}});await w.server.studio.backups.create('manual');await w.close()
 for(const x of ['','-wal','-shm'])rmSync(join(dir,'studio.sqlite'+x),{force:true})
 w=await opened(t,dir);const r=(await w.api('state')).body
 assert.deepEqual(r.state.people.map(p=>p.name),['周敏']);assert.equal(r.rescued.aside,'')
})
test('记录文件坏了又没有备份：说清楚文件在哪、先别删，什么都不改',t=>{
 const dir=mkdtempSync(join(tmpdir(),'data-damaged-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'studio.sqlite');writeFileSync(file,Buffer.alloc(9000,7))
 assert.throws(()=>app({folder:dir,home:dir,key:KEY,localSeat:true,maintenance:false}),e=>{assert.match(startProblem(e,dir),/^记录文件坏了.*先不要删/);assert.ok(e.message.includes(dir));return true})
 assert.deepEqual(readFileSync(file),Buffer.alloc(9000,7));assert.equal(existsSync(join(dir,'damaged.json')),false)
})
test('磁盘满了、文件夹不让写：说原因和怎么办，不说「内部出错」',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'data-full-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const w=await opened(t,dir),real=w.server.studio.store.apply,fail=o=>{w.server.studio.store.apply=()=>{throw Object.assign(Error('low level text'),o)}},one={command:{type:'staff',name:'周敏',role:'店长'}}
 for(const [o,say] of [[{code:'ERR_SQLITE_ERROR',errcode:13},/磁盘满了.*没有存上.*清出一些空间/],[{code:'ENOSPC'},/磁盘满了/],[{code:'ERR_SQLITE_ERROR',errcode:8},/写不进去.*没有存上.*权限/],[{code:'EACCES',path:join(dir,'files','x')},/写不进去/]]){
  fail(o);const r=await w.api('change',one);assert.equal(r.status,507);assert.match(r.body.error,say)
 }
 fail({code:'EACCES',path:'/somewhere/else'});assert.equal((await w.api('change',one)).status,500,'别的文件夹的事不说成这个')
 w.server.studio.store.apply=real;assert.equal((await w.api('change',one)).status,200)
 assert.match(startProblem(Object.assign(Error('x'),{code:'ENOSPC'}),dir),/^这台电脑的磁盘满了，工作台打不开/)
 assert.match(startProblem(Object.assign(Error('x'),{code:'ENOENT',path:join(dir,'install.key')}),dir),/不让写入/)
 assert.equal(startProblem(Error('something odd'),dir),'');assert.equal(diskTrouble(Error('x'),dir),'')
})
