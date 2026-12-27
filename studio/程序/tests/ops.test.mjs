// Ops paths and security boundaries: backups, restore, import, migration, attachments, journal,
// logs and diagnostics, same-network pairing, and the launcher. Loopback only, synthetic data only.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,existsSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {Agent,createServer,request} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFile,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {app} from '../src/server.mjs'
import {retain,parseBackup} from '../src/backup.mjs'
import {defaultDataDir,pickLegacy,migrateLegacy} from '../src/datadir.mjs'
import {staleLogs} from '../src/logger.mjs'
import {orphanIds} from '../src/attachments.mjs'
import {classify,instanceTag,probe} from '../src/local.mjs'
import {installKey} from '../src/access.mjs'
import {privateAddress,router} from '../src/http.mjs'
import {signatureOk} from '../src/receipt-host.mjs'
import {openStore,actorOk} from '../src/store.mjs'
import {inspectFolder} from '../src/verify.mjs'
import {raw} from './helpers.mjs'
// Every folder holds a whole database and its backups: all of them are removed when the file is done (DAT-11).
const made=[]
const dir=p=>{const d=mkdtempSync(join(tmpdir(),p));made.push(d);return d}
after(()=>{for(const d of made)rmSync(d,{recursive:true,force:true})})
const day=(y,m,d,h=9)=>new Date(y,m-1,d,h).getTime()

test('备份保留：近 24 小时全留，14 天每天一份，8 周每周一份',()=>{
 const now=day(2026,12,20,12)
 const daily=Array.from({length:100},(_,i)=>({name:'d'+i,at:now-i*864e5-36e5*3}))
 const keep=retain(daily,now)
 for(let i=0;i<14;i++)assert(keep.has('d'+i),'day '+i)
 assert.equal([...keep].filter(n=>+n.slice(1)>=14).length<=8,true)
 assert(!keep.has('d99'))
 const weeks=new Set([...keep].map(n=>{const d=new Date(daily[+n.slice(1)].at);d.setDate(d.getDate()-(d.getDay()+6)%7);return d.toDateString()}))
 assert(weeks.size>=8)
 const cases=[
  [[{name:'a',at:now-1e3},{name:'b',at:now-2e3},{name:'c',at:now-3e3}],['a','b','c']],
  [[{name:'old',at:now-200*864e5}],['old']],
  [[{name:'x',at:now-30*864e5},{name:'y',at:now-30*864e5-1e3}],['x']],
  [[],[]]
 ]
 for(const [items,want] of cases)assert.deepEqual([...retain(items,now)].sort(),want.sort())
 const burst=Array.from({length:30},(_,i)=>({name:'r'+i,at:now-i*6e4}))
 assert.equal(retain(burst,now).size,12)
})
test('备份文件名解析只认本程序的格式',()=>{
 const cases=[
  ['studio-20261220-091500-startup-ab12.sqlite','startup'],
  ['studio-20261220-091500-pre-migrate.sqlite','pre-migrate'],
  ['studio-20261220-091500-daily-abcd.sqlite','daily'],
  ['studio-20261220-091500-pre-restore-0f0f.sqlite','pre-restore'],
  ['studio-20261220-091500-daily-xyz1.sqlite',null],
  ['studio-20261220-091500-evil.sqlite',null],
  ['../studio-20261220-091500-manual-ab12.sqlite',null],
  ['studio.sqlite',null]
 ]
 for(const [name,reason] of cases)assert.equal(parseBackup(name)?.reason??null,reason,name)
 assert.equal(new Date(parseBackup(cases[0][0]).at).getHours(),9)
})
test('默认数据位置按系统区分，环境变量可覆盖，迁移取最近写过的旧库',()=>{
 const cases=[
  [{platform:'darwin',env:{},home:'/Users/a'},'/Users/a/Library/Application Support/StudioWorkbench'],
  [{platform:'win32',env:{APPDATA:'C:\\Users\\a\\AppData\\Roaming'},home:'C:\\Users\\a'},'C:\\Users\\a\\AppData\\Roaming\\StudioWorkbench'],
  [{platform:'win32',env:{},home:'C:\\Users\\a'},'C:\\Users\\a\\AppData\\Roaming\\StudioWorkbench'],
  [{platform:'linux',env:{},home:'/home/a'},'/home/a/.local/share/studio-workbench'],
  [{platform:'linux',env:{XDG_DATA_HOME:'/data'},home:'/home/a'},'/data/studio-workbench'],
  [{platform:'darwin',env:{STUDIO_DATA:'/srv/studio'},home:'/Users/a'},'/srv/studio']
 ]
 for(const [input,want] of cases)assert.equal(defaultDataDir(input),want)
 assert.equal(pickLegacy([],()=>0),'')
})
test('日志只清理超过保留天数的本程序日志',()=>{
 const now=new Date(2026,11,20,10)
 assert.deepEqual(staleLogs(['studio-2026-12-01.log','studio-2026-12-05-1.log','studio-2026-12-06.log','studio-2026-12-20.log','other.log'],now,14),['studio-2026-12-01.log','studio-2026-12-05-1.log'])
})
test('孤儿附件：过了保护期且没有任何记录提到才算',()=>{
 const rows=[{id:'blob_a',created:0},{id:'blob_b',created:0},{id:'blob_c',created:900},{id:'blob_d',created:null}]
 assert.deepEqual(orphanIds(rows,'{"file":"blob_b"}',500),['blob_a','blob_d'])
 assert.deepEqual(orphanIds(rows,'blob_a blob_b blob_d',1000),['blob_c'])
})
test('启动器把慢响应和端口被占分开',()=>{
 const ids={tag:'t1',build:'b1'}
 const cases=[
  [{refused:true},'none'],[{timeout:true},'slow'],[{body:{}},'busy'],[{body:{app:'other'}},'busy'],
  [{body:{app:'studio-owner',mode:'loopback',instance:'old'}},'other'],
  [{body:{app:'studio-owner',mode:'loopback',instance:'t1',build:'b0'}},'stale'],
  [{body:{app:'studio-owner',mode:'loopback',instance:'t1',build:'b1'}},'own']
 ]
 for(const [r,want] of cases)assert.equal(classify(r,ids),want)
})
test('网络地址、附件文件头、路由表与操作者',()=>{
 for(const [ip,want] of [['192.168.1.5',true],['10.0.0.2',true],['172.20.1.1',true],['172.32.0.1',false],['8.8.8.8',false],['::ffff:192.168.0.9',true],['fe80::1',true],['2001:db8::1',false],['127.0.0.1',true]])assert.equal(privateAddress(ip),want,ip)
 const pdf=Buffer.from('%PDF-1.7'),png=Buffer.from([0x89,0x50,0x4e,0x47,0,0]),text=Buffer.from('hello')
 for(const [name,bytes,want] of [['a.pdf',pdf,true],['a.pdf',text,false],['a.PNG',png,true],['a.jpg',png,false],['a.txt',text,true],['a.webp',Buffer.from('RIFF0000WEBP'),true],['a.webp',Buffer.from('RIFF0000WAVE'),false]])assert.equal(signatureOk(name,bytes),want,name)
 const r=router()
 r.add('GET','/api/v1/x/:id/y',{},()=>{})
 assert.deepEqual(r.match('GET','/api/v1/x/abc/y').params,{id:'abc'})
 assert.equal(r.match('POST','/api/v1/x/abc/y').known,true)
 assert.equal(r.match('GET','/api/v1/x/../y').known,false)
 assert.throws(()=>r.add('GET','/api/v1/x/:id/y',{},()=>{}))
 for(const [a,want] of [['owner',true],['import',true],['staff:青松鼠',true],['ai:provider',true],['agent:我的 Claude',true],['agent:',false],['ai:',false],['root',false]])assert.equal(actorOk(a),want,a)
})

async function bench(t,extra={}){
 const folder=dir('studio-ops-'),key=randomBytes(32).toString('hex')
 let server,base
 const start=async()=>{
  server=app({folder,key,maintenance:false,transport:async()=>{throw Error('no provider')},...extra})
  await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)})
  base='http://127.0.0.1:'+server.address().port
 }
 const stop=()=>new Promise(ok=>server.close(ok))
 await start();t.after(stop)
 const call=async(path,{method='GET',body,space='demo',headers={}}={})=>{
  const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,...(body&&!Buffer.isBuffer(body)?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:Buffer.isBuffer(body)||typeof body==='string'?body:JSON.stringify(body)})
  const type=r.headers.get('content-type')||''
  return {status:r.status,headers:r.headers,v:r.status===304?null:type.startsWith('application/json')?await r.json():Buffer.from(await r.arrayBuffer())}
 }
 const state=async space=>(await call('/api/v1/state',{space})).v.state
 const change=async(command,space='demo')=>call('/api/v1/change',{method:'POST',space,body:{rev:(await state(space)).rev,command}})
 return {folder,key,call,state,change,base:()=>base,server:()=>server,restart:async()=>{await stop();await start()}}
}

test('立即备份、恢复（先自动留一份当前的）、下载与上传备份、另设备份文件夹',async t=>{
 const b=await bench(t)
 const extra=dir('studio-extra-')
 assert.equal((await b.call('/api/v1/ops/backups/settings',{method:'POST',body:{extraDir:'relative/path'}})).status,400)
 assert.equal((await b.call('/api/v1/ops/backups/settings',{method:'POST',body:{extraDir:extra}})).v.extraDir,extra)
 const made=(await b.call('/api/v1/ops/backups',{method:'POST'})).v.item
 assert.equal(made.reason,'manual');assert.equal(made.mirrored,true)
 assert(existsSync(join(extra,made.name)))
 assert.equal((await b.call('/api/v1/ops/backups')).v.last.extraOk,true)
 // The other folder is gone (an unplugged disk): the backup here is good, and the page can say the second copy is missing.
 const lost=join(dir('studio-lost-'),'网盘');await b.call('/api/v1/ops/backups/settings',{method:'POST',body:{extraDir:lost}});rmSync(lost,{recursive:true,force:true});writeFileSync(lost,'x')
 assert.equal((await b.call('/api/v1/ops/backups',{method:'POST'})).v.item.mirrored,false)
 const seen=(await b.call('/api/v1/ops/backups')).v.last;assert.equal(seen.ok,true);assert.equal(seen.extraOk,false)
 await b.call('/api/v1/ops/backups/settings',{method:'POST',body:{extraDir:extra}})
 assert(!readdirSync(join(b.folder,'backups')).some(n=>n.includes('partial')||n.endsWith('-wal')||n.endsWith('-shm')))
 const before=await b.state()
 assert.equal((await b.change({type:'staff',name:'恢复后应消失',role:'助理'})).status,200)
 const changed=await b.state()
 const r=await b.call('/api/v1/ops/backups/restore',{method:'POST',body:{name:made.name}})
 assert.equal(r.status,200);assert.match(r.v.safety,/pre-restore/)
 const after=await b.state()
 assert(!after.people.some(p=>p.name==='恢复后应消失'))
 assert(after.rev>changed.rev)
 assert.deepEqual({...after,rev:0},{...before,rev:0})
 const log=(await b.call('/api/v1/journal?limit=3')).v.items
 assert.equal(log[0].type,'restore');assert.equal(log[0].command.backup,made.name)
 // The safety copy still has the change that the restore removed.
 const list=(await b.call('/api/v1/ops/backups')).v
 assert(list.items.some(x=>x.name===r.v.safety));assert.deepEqual(list.policy,{days:14,weeks:8})
 assert.equal((await b.call('/api/v1/ops/backups/restore',{method:'POST',body:{name:'../studio.sqlite'}})).status,400)
 const file=(await b.call('/api/v1/ops/backups/'+made.name)).v
 assert.equal(file.subarray(0,15).toString(),'SQLite format 3')
 const up=await b.call('/api/v1/ops/backups/upload',{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'}})
 assert.equal(up.status,201);assert.equal(up.v.item.reason,'uploaded')
 assert.equal((await b.call('/api/v1/ops/backups/upload',{method:'POST',body:Buffer.from('not a database'),headers:{'Content-Type':'application/octet-stream'}})).status,400)
 assert.equal(Object.keys(inspectFolder(b.folder)).length,2)
})
test('导入之前导出的文件：先留备份，缺的原件如实计数，格式不对不写入',async t=>{
 const b=await bench(t)
 const exported=await b.state('demo')
 exported.assets[0].preview='blob_elsewhere'
 assert.equal((await b.call('/api/v1/ops/import',{method:'POST',space:'private',body:{schema:1}})).status,400)
 const r=await b.call('/api/v1/ops/import',{method:'POST',space:'private',body:exported})
 assert.equal(r.status,200);assert.equal(r.v.missingFiles,1);assert.match(r.v.safety,/pre-import/)
 const s=await b.state('private')
 assert.equal(s.projects.length,exported.projects.length);assert.equal(s.rev,r.v.rev)
 assert.equal((await b.call('/api/v1/journal?limit=1',{space:'private'})).v.items[0].actor,'import')
})
test('附件：重复上传复用、在用的不能删、孤儿过保护期才回收',async t=>{
 const b=await bench(t)
 const up=async text=>(await b.call('/api/v1/files',{method:'POST',body:Buffer.from(text),headers:{'Content-Type':'application/octet-stream'}})).v
 const a=await up('same-bytes'),again=await up('same-bytes'),lone=await up('orphan-bytes')
 assert.equal(again.id,a.id);assert.equal(again.reused,true)
 assert.equal((await b.change({type:'o-result',id:'t1',file:a.id,filename:'x.pdf',body:''})).status,200)
 assert.equal((await b.call('/api/v1/files/'+a.id,{method:'DELETE'})).status,409)
 const cached=await b.call('/api/v1/files/'+a.id)
 assert.equal(cached.headers.get('etag'),'"'+a.id+'"');assert.match(cached.headers.get('cache-control'),/immutable/)
 assert.equal((await b.call('/api/v1/files/'+a.id,{headers:{'If-None-Match':'"'+a.id+'"'}})).status,304)
 // Inside the grace period nothing is collected.
 assert.equal((await b.call('/api/v1/ops/files/sweep',{method:'POST'})).v.removed,0)
 b.server().studio.store.db.prepare('UPDATE files SET created=0').run()
 const swept=(await b.call('/api/v1/ops/files/sweep',{method:'POST'})).v
 assert.equal(swept.removed,1);assert.equal(swept.bytes,'orphan-bytes'.length)
 assert.equal((await b.call('/api/v1/files/'+lone.id)).status,404)
 assert.equal((await b.call('/api/v1/files/'+a.id)).status,200)
 const other=await up('delete-me')
 assert.equal((await b.call('/api/v1/files/'+other.id,{method:'DELETE'})).status,200)
 assert.equal((await b.call('/api/v1/files/'+other.id)).status,404)
})
test('状态与页面支持 ETag/304 和压缩，内部错误给编号并把堆栈写进日志，诊断包不含正文与密钥',async t=>{
 const b=await bench(t)
 const first=await b.call('/api/v1/state',{headers:{'Accept-Encoding':'gzip'}})
 assert.equal(first.headers.get('content-encoding'),'gzip')
 const tag=first.headers.get('etag');assert(tag)
 assert.equal((await b.call('/api/v1/state',{headers:{'If-None-Match':tag}})).status,304)
 const page=await fetch(b.base()+'/',{headers:{'Accept-Encoding':'gzip'}})
 assert.equal(page.headers.get('content-encoding'),'gzip');assert.equal(page.headers.get('cache-control'),'no-cache')
 assert.equal((await fetch(b.base()+'/',{headers:{'If-None-Match':page.headers.get('etag')}})).status,304)
 const img=await fetch(b.base()+'/assets/p0.png')
 assert.equal((await fetch(b.base()+'/assets/p0.png',{headers:{'If-None-Match':img.headers.get('etag')}})).status,304)
 // Extension point: a new route is one line; an unexpected exception becomes a 500 with a reference.
 b.server().studio.routes.add('GET','/api/v1/boom',{},()=>{throw TypeError('fixture failure')})
 const boom=await b.call('/api/v1/boom')
 assert.equal(boom.status,500);assert.match(boom.v.error,/编号 E-/);assert(!boom.v.error.includes('fixture'))
 const logs=readdirSync(join(b.folder,'logs')).map(n=>readFileSync(join(b.folder,'logs',n),'utf8')).join('')
 assert(logs.includes(boom.v.ref)&&logs.includes('fixture failure')&&logs.includes('TypeError'))
 assert.equal((await b.call('/api/v1/change',{method:'POST',body:'{"rev":'})).status,400)
 const zip=await b.call('/api/v1/ops/diagnostics')
 assert.equal(zip.status,200);assert.equal(zip.v.subarray(0,2).toString(),'PK')
 const text=zip.v.toString('latin1')
 assert(text.includes('info.json')&&text.includes('logs/studio-'))
 assert(!text.includes(b.key));assert(!zip.v.toString('utf8').includes('青松鼠'))
})
test('同一网络手机访问：默认关闭，配对码绑定设备，可逐台停用，重启后仍有效',async t=>{
 const key=randomBytes(32).toString('hex'),folder=dir('studio-lan-')
 let server,lan
 const start=async()=>{
  server=app({folder,key,localSeat:true,maintenance:false,staffPort:0,lanPort:0,interfaces:()=>['127.0.0.1'],transport:async()=>{throw Error('no provider')}})
  await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)})
  await new Promise(r=>setTimeout(r,30))
 }
 const stop=()=>new Promise(ok=>server.close(ok))
 await start();t.after(stop)
 const base=()=>'http://127.0.0.1:'+server.address().port
 const admin=(path,body)=>fetch(base()+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,v:await r.json()}))
 assert.equal((await admin('/api/v1/ops/lan')).v.enabled,false)
 assert.equal((await fetch(base()+'/pair')).status,404)
 assert.equal((await admin('/api/v1/ops/devices/pair',{})).status,400)
 const on=(await admin('/api/v1/ops/lan',{enabled:true})).v
 assert.equal(on.enabled,true);assert.equal(on.receipt.lan,true)
 lan='http://127.0.0.1:'+on.port
 const page=await fetch(lan+'/',{redirect:'manual'})
 assert.equal(page.status,303);assert.equal(page.headers.get('location'),'/pair')
 assert((await (await fetch(lan+'/pair')).text()).includes('配对码'))
 // The installation key is never accepted from the network side.
 assert.equal((await fetch(lan+'/api/v1/state',{headers:{Authorization:'Bearer '+key,'X-Studio-Space':'demo'}})).status,401)
 assert.equal(await raw(on.port,'/pair',{Host:'evil.example:'+on.port}),403)
 const pair=(code,name='测试手机',origin=lan)=>fetch(lan+'/pair',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({code,name})})
 let code=(await admin('/api/v1/ops/devices/pair',{})).v.code
 assert.match(code,/^\d{8}$/)
 assert.equal((await pair(code,'x','https://example.invalid')).status,403)
 for(let i=0;i<4;i++)assert.equal((await pair('00000000')).status,400)
 const last=await (await pair('00000000')).json()
 assert.match(last.error,/作废/)
 assert.equal((await pair(code)).status,400)
 code=(await admin('/api/v1/ops/devices/pair',{})).v.code
 const ok=await pair(code)
 assert.equal(ok.status,200)
 const set=ok.headers.get('set-cookie');assert.match(set,/HttpOnly/);assert.match(set,/SameSite=Strict/)
 assert.equal((await pair(code)).status,400)
 const jar=set.split(';')[0]
 const phone=(path,body)=>fetch(lan+path,{method:body?'POST':'GET',headers:{Cookie:jar,'X-Studio-Local':'owner-ui','X-Studio-Space':'demo',Origin:lan,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
 const s=(await (await phone('/api/v1/state')).json()).state
 assert.equal((await phone('/api/v1/change',{rev:s.rev,command:{type:'staff',name:'手机上加的人',role:'助理'}})).status,200)
 const entry=(await (await phone('/api/v1/journal?limit=1')).json()).items[0]
 assert.equal(entry.actor,'owner');assert.equal(entry.via,'设备:测试手机')
 assert.equal((await phone('/api/v1/ops/backups')).status,403)
 assert.equal((await phone('/api/v1/ops/lan',{enabled:false})).status,403)
 const devices=(await admin('/api/v1/ops/devices')).v.items
 assert.equal(devices.length,1);assert.equal(devices[0].name,'测试手机')
 assert.equal((await admin('/api/v1/ops/devices/'+devices[0].id+'/disable',{})).status,200)
 assert.equal((await phone('/api/v1/state')).status,401)
 assert.equal((await admin('/api/v1/ops/devices/'+devices[0].id+'/enable',{})).status,200)
 assert.equal((await phone('/api/v1/state')).status,200)
 // Turning the access off and on again keeps the paired phone: it works again without a new code (设置里照这样写).
 assert.equal((await admin('/api/v1/ops/lan',{enabled:false})).v.enabled,false)
 assert.equal((await admin('/api/v1/ops/devices')).v.items.length,1,'关掉后设备还在')
 const back=(await admin('/api/v1/ops/lan',{enabled:true})).v
 lan='http://127.0.0.1:'+back.port
 assert.equal((await fetch(lan+'/api/v1/state',{headers:{Cookie:jar,'X-Studio-Local':'owner-ui','X-Studio-Space':'demo'}})).status,200,'再打开后不用重新配对')
 // Restart: the setting, the device and the key survive.
 await stop();await start()
 const again=(await admin('/api/v1/ops/lan')).v
 assert.equal(again.enabled,true)
 lan='http://127.0.0.1:'+again.port
 const phone2=path=>fetch(lan+path,{headers:{Cookie:jar,'X-Studio-Local':'owner-ui','X-Studio-Space':'demo'}})
 assert.equal((await phone2('/api/v1/state')).status,200)
 assert.equal((await admin('/api/v1/ops/devices/'+devices[0].id+'/remove',{})).status,200)
 assert.equal((await phone2('/api/v1/state')).status,401)
 assert.equal((await admin('/api/v1/ops/lan',{enabled:false})).v.enabled,false)
 await assert.rejects(fetch(lan+'/pair'))
})
test('员工回单进入命令日志，链接只存摘要，伪造的 PDF 被拒',async t=>{
 const b=await bench(t,{staffPort:0})
 const s=await b.state()
 const sent=(await b.change({type:'d-send',title:'核对灯具',owner:'u1',kind:'task',project:'p1',body:'请交回核对结果',due:s.tasks[0].due})).v.state.dispatch.work[0]
 const link=(await b.call('/api/v1/receipt-link',{method:'POST',body:{id:sent.id}})).v
 const u=new URL(link.url),token=u.hash.slice(1)
 const db=b.server().studio.store.db
 assert(!JSON.stringify(db.prepare('SELECT * FROM reply_tokens').all()).includes(token))
 const second=new URL((await b.call('/api/v1/receipt-link',{method:'POST',body:{id:sent.id}})).v.url).hash.slice(1)
 assert.notEqual(second,token)
 const {Dispatch:D}=await import('../src/dispatch.mjs')
 const submit=(extra)=>fetch(u.origin+'/submit',{method:'POST',headers:{'X-Receipt':token,Origin:u.origin,'Content-Type':'application/json'},body:JSON.stringify({format:'studio.reply/2',code:D.code(sent),answers:{result:'已核对'},...extra})})
 const fake=await submit({attachment:{filename:'核对.pdf',base64:Buffer.from('not a pdf').toString('base64')}})
 assert.equal(fake.status,400);assert.match((await fake.json()).error,/不一致/)
 assert.equal((await submit({})).status,200)
 const entry=(await b.call('/api/v1/journal?limit=1')).v.items[0]
 assert.equal(entry.type,'d-reply');assert.equal(entry.actor,'staff:灰鲸');assert.equal(entry.via,'receipt')
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reply_tokens').get().n,0)
})
test('从旧的程序旁目录迁移：只复制不删除，留迁移标记和迁移前备份',async()=>{
 const legacy=dir('studio-legacy-'),target=join(dir('studio-new-'),'StudioWorkbench')
 const old=openStore(legacy),s=old.get('demo'),{change}=await import('../src/domain.mjs')
 old.commit('demo',s,change(s,{type:'staff',name:'旧库里的人',role:'助理'},'2026-12-20','ifixture'),{actor:'owner',command:{type:'staff'}})
 old.close()
 const r=await migrateLegacy({target,legacy:[legacy,join(legacy,'missing')]})
 assert.equal(r.migrated,true);assert.equal(r.from,legacy)
 assert(existsSync(join(legacy,'studio.sqlite'))&&existsSync(join(legacy,'已迁移到新位置.txt')))
 assert(JSON.parse(readFileSync(join(target,'migration.json'),'utf8')).from===legacy)
 assert(parseBackup(r.safety.split('/').at(-1))?.reason==='pre-migrate')
 const moved=openStore(target)
 try{assert(moved.get('demo').people.some(p=>p.name==='旧库里的人'))}finally{moved.close()}
 assert.equal((await migrateLegacy({target,legacy:[legacy]})).reason,'exists')
})
test('启动时自动备份并在关闭时等待备份完成',async t=>{
 const folder=dir('studio-auto-')
 const server=app({folder,key:randomBytes(32).toString('hex'),transport:async()=>{throw Error('no provider')}})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 for(let i=0;i<50&&!(existsSync(join(folder,'backups'))&&readdirSync(join(folder,'backups')).some(n=>parseBackup(n)?.reason==='startup'));i++)await new Promise(r=>setTimeout(r,20))
 await new Promise(ok=>server.close(ok))
 assert(readdirSync(join(folder,'backups')).some(n=>parseBackup(n)?.reason==='startup'))
})
test('启动器 start → status → stop，程序文件夹无关、关闭后端口释放',()=>{
 const folder=dir('studio-launch-'),port=String(41000+Math.floor(Math.random()*2000))
 const local=fileURLToPath(new URL('../src/local.mjs',import.meta.url))
 const run=mode=>spawnSync(process.execPath,[local,mode,folder,port],{encoding:'utf8',timeout:40000})
 try{
  const started=run('start')
  assert.equal(started.status,0,started.stderr)
  assert.match(started.stdout.trim().split('\n').at(-1),new RegExp('^http://127\\.0\\.0\\.1:'+port+'/__enter\\?code='))
  assert.match(run('status').stdout,/已运行/)
  assert(existsSync(join(folder,'install.key')))
  const again=run('start');assert.equal(again.status,0,again.stderr)
 }finally{
  const stopped=run('stop')
  // If stop itself fails, close the detached server with the install key so nothing is left running.
  if(stopped.status!==0&&existsSync(join(folder,'install.key'))){
   const addr='http://127.0.0.1:'+port,key=readFileSync(join(folder,'install.key'),'utf8').trim()
   spawnSync(process.execPath,['-e','fetch(process.argv[1]+"/__close",{method:"POST",headers:{Origin:process.argv[1],"X-Studio-Local":"owner-ui",Authorization:"Bearer "+process.argv[2]}}).catch(()=>{})',addr,key],{timeout:10000})
  }
  assert.equal(stopped.status,0,stopped.stderr)
 }
 assert.match(run('status').stdout,/未运行/)
})
test('关闭时还有人在同一条连接上不停地问：照样关得掉；启动器不占着旧的连接',async t=>{
 const key=randomBytes(32).toString('hex'),folder=dir('studio-hang-'),server=app({folder,home:folder,key,localSeat:true,maintenance:false,lanPort:null,brainOptions:{env:{STUDIO_LINK:'off'}}});await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const port=server.address().port,at='http://127.0.0.1:'+port,agent=new Agent({keepAlive:true,maxSockets:1});let over=false;server.once('close',()=>over=true);t.after(()=>{server.close();server.closeAllConnections();agent.destroy()})
 const ask=(path,method='GET')=>new Promise(ok=>{const r=request({host:'127.0.0.1',port,path,method,agent,headers:{Origin:at,'X-Studio-Local':'owner-ui',Authorization:'Bearer '+key}},x=>{x.resume();x.once('end',()=>ok(x.statusCode))});r.once('error',()=>ok(0));r.end()})
 assert.equal(await ask('/__studio'),200);assert.equal(await ask('/__close','POST'),200)
 for(const t0=Date.now();!over&&Date.now()-t0<3000;)if(!await ask('/__studio'))await new Promise(r=>setTimeout(r,20))
 assert.equal(over,true)
 // An older version keeps every connection open. The launcher asks it, closes it and has to see the new one after that.
 const asked=[],old=createServer((q,r)=>{asked.push(q.headers.connection);r.end('{}')});await new Promise(ok=>old.listen(0,'127.0.0.1',ok));t.after(()=>old.closeAllConnections())
 await probe('http://127.0.0.1:'+old.address().port);assert.equal(await new Promise(ok=>{old.close(()=>ok(true));setTimeout(()=>ok(false),1500).unref()}),true)
 assert.deepEqual([...new Set(asked)],['close'])
})
test('换了新版程序、旧版还开着：双击一次就关掉旧的、打开新的，记录还在',async t=>{
 const folder=dir('studio-update-'),port=43000+Math.floor(Math.random()*2000),local=fileURLToPath(new URL('../src/local.mjs',import.meta.url))
 const run=mode=>new Promise(ok=>execFile(process.execPath,[local,mode,folder,String(port)],{timeout:40000},(e,stdout,stderr)=>ok({code:e?.code??0,stdout,stderr})))
 const old=app({folder,key:installKey(folder),localSeat:true,instance:instanceTag(folder,port),build:'old',staffPort:0,lanPort:null,home:dir('studio-home-')})
 let closed=false;old.once('close',()=>{closed=true})
 await new Promise((ok,bad)=>{old.once('error',bad);old.listen(port,'127.0.0.1',ok)})
 t.after(async()=>{if(!closed){old.close();old.closeAllConnections()}assert.equal((await run('stop')).code,0)})
 const {store}=old.studio,s=store.get('private'),{change}=await import('../src/domain.mjs')
 store.commit('private',s,change(s,{type:'staff',name:'更新前的人',role:'助理'},'2026-12-20','ifixture'),{actor:'owner',command:{type:'staff'}})
 const t0=Date.now(),r=await run('start')
 assert.equal(r.code,0,r.stderr);assert.match(r.stdout,/__enter\?code=/);assert(Date.now()-t0<15000);assert(closed)
 assert.match((await run('status')).stdout,/^已运行/)
 const now=openStore(folder);try{assert(now.get('private').people.some(p=>p.name==='更新前的人'))}finally{now.close()}
})
test('命令日志里确认、放弃提议时记下是什么、从哪来',async t=>{
 const b=await bench(t)
 const src={kind:'chat',name:'12月群聊',ref:'cb_1#1'}
 assert.equal((await b.change({type:'inbox-add',items:[{source:src,kind:'task',payload:{body:'蓝雀周五前把灯具清单发我',owner:'蓝雀',when:'周五前'},quote:'周五前发我',speaker:'我',confidence:0.7},{source:src,kind:'memory',payload:{text:'报价单一律发 PDF'},quote:'报价单一律发 PDF',speaker:'我',confidence:0.7}]})).status,200)
 const s=await b.state(),[mem,task]=s.inbox
 assert.equal((await b.change({type:'inbox-accept',id:task.id})).status,200)
 assert.equal((await b.change({type:'inbox-reject',id:mem.id})).status,200)
 const [rej,acc]=(await b.call('/api/v1/journal?limit=2')).v.items
 assert.match(acc.command.about,/^给蓝雀派活：灯具清单.*（来自12月群聊）$/);assert.equal(acc.command.id,task.id)
 assert.equal(rej.command.about,'记住：报价单一律发 PDF（来自12月群聊）')
})
