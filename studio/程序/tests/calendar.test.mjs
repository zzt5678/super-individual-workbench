// No network other than the temporary loopback instance. All fixture data is synthetic.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {today,shift,in30,demoData} from '../src/domain.mjs'
import {Owner} from '../src/owner.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {app} from '../src/server.mjs'

function useZone(t,tz){
 const old=process.env.TZ
 process.env.TZ=tz
 t.after(()=>{if(old===undefined)delete process.env.TZ;else process.env.TZ=old})
}
const instant=new Date('2026-12-31T11:05:00Z'),east='Pacific/Kiritimati',west='Etc/GMT+12'
const dirs=[],made=d=>{dirs.push(d);return d}
after(()=>{for(const d of dirs)rmSync(d,{recursive:true,force:true})})
test('同一时刻按设备时区处理跨年，未知时区使用系统默认值',t=>{
 useZone(t,'UTC')
 assert.equal(today(instant),'2026-12-31')
 assert.equal(today(instant,east),'2027-01-01')
 assert.equal(today(instant,west),'2026-12-30')
 assert.equal(today(instant,'Invalid/Name'),'2026-12-31')
 assert.equal(today(instant,'2025-12-12'),'2026-12-31')
 process.env.TZ=east
 assert.equal(today(instant),'2027-01-01')
})
test('夏令时切换保留正确的逾期状态和最近 30 个自然日',t=>{
 useZone(t,'America/New_York')
 assert.equal(today(new Date('2026-03-08T04:59:59Z')),'2026-03-07')
 assert.equal(today(new Date('2026-03-08T05:00:00Z')),'2026-03-08')
 assert.equal(today(new Date('2026-03-09T04:00:00Z')),'2026-03-09')
 assert.equal(shift('2026-03-08',1),'2026-03-09')
 assert.equal(in30('2026-02-08','2026-03-09'),true)
 assert.equal(in30('2026-02-07','2026-03-09'),false)
 const s=demoData('2026-03-08')
 assert.equal(Owner.summary(s,'2026-03-08').delayed.some(x=>x.id==='t0'),false)
 assert.equal(Owner.summary(s,'2026-03-09').delayed.some(x=>x.id==='t0'),true)
})
test('主理人页面每次请求重新识别设备时区，浏览器不支持时正常降级',t=>{
 const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8')
 const logic=source.slice(source.indexOf('function deviceZoneHeaders'),source.indexOf('async function api('))
 const read=new Function('Intl',logic+'\nreturn deviceZoneHeaders')(Intl)
 useZone(t,'UTC')
 assert.equal(read()['X-Studio-Time-Zone'],'UTC')
 process.env.TZ='America/New_York'
 assert.equal(read()['X-Studio-Time-Zone'],'America/New_York')
 assert.deepEqual(new Function('Intl',logic+'\nreturn deviceZoneHeaders()')({}),{})
})
test('前台读写遵循设备日期，设备时区不能使已过期的回单重新有效',async t=>{
 useZone(t,'UTC')
 t.mock.timers.enable({apis:['Date'],now:instant.getTime()})
 const key=randomBytes(32).toString('hex')
 const server=app({folder:made(mkdtempSync(join(tmpdir(),'studio-calendar-'))),localSeat:true,key,maintenance:false,transport:async()=>{throw Error('no external transport')}})
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
 t.after(()=>new Promise(done=>server.close(done)))
 const url='http://127.0.0.1:'+server.address().port
 const request=async(path,zone,body)=>{
  const headers={Origin:url,Authorization:'Bearer '+key,'X-Studio-Space':'demo','Content-Type':'application/json'}
  if(zone)headers['X-Studio-Time-Zone']=zone
  const r=await fetch(url+'/api/v1/'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined})
  return {status:r.status,data:await r.json()}
 }
 assert.equal((await request('revision')).data.day,'2026-12-31')
 const first=(await request('state',east)).data
 assert.equal(first.day,'2027-01-01')
 assert.equal(first.state.tasks[0].due,first.day)
 assert.equal((await request('state',west)).data.state.tasks[0].due,'2026-12-30')
 assert.equal((await request('revision',west)).data.day,'2026-12-30')
 assert.equal((await request('state','Invalid/Name')).data.day,'2026-12-31')
 const r=await request('change',east,{rev:0,command:{type:'d-send',owner:'u0',kind:'feedback',title:'检查稿件',body:'确认调整结果',due:'2027-01-01'}})
 assert.equal(r.status,200)
 const item=r.data.state.dispatch.work[0]
 assert.equal(r.data.day,'2027-01-01')
 assert.equal(item.created,r.data.day)
 assert.equal(item.expires,'2027-01-08')
 const saved=(await request('state',west)).data.state
 assert.equal(saved.tasks[0].due,'2027-01-01')
 assert.equal(saved.dispatch.work[0].created,'2027-01-01')
 t.mock.timers.setTime(Date.parse('2027-01-09T01:00:00Z'))
 assert.equal((await request('revision',west)).data.day,item.expires)
 const late=await request('change',west,{rev:r.data.state.rev,command:{type:'d-reply',id:item.id,code:Dispatch.code(item),answers:{result:'已调整',next:'核实'}}})
 assert.equal(late.status,400)
 assert.match(late.data.error,/过期/)
 assert.equal((await request('revision')).data.rev,r.data.state.rev)
})
