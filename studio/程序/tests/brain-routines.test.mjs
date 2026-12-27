// 定时任务: times in words, wall-clock slots over time-zone and daylight-saving changes, missed slots, overlapping
// ticks, edits while running. The clock is injected, every run is a stub and nothing leaves this computer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore} from '../src/store.mjs'
import {createBackups} from '../src/backup.mjs'
import {createRoutines,parseWhen,describe,nextAt,readWhen} from '../src/brain/routines.mjs'
const home=process.env.TZ
function zone(t,tz){process.env.TZ=tz;t.after(()=>{if(home===undefined)delete process.env.TZ;else process.env.TZ=home})}
const at=s=>{const [d,c='00:00']=s.split(' '),[y,m,dd]=d.split('-').map(Number),[h,mi,se=0]=c.split(':').map(Number);return new Date(y,m-1,dd,h,mi,se)}
const wall=ms=>{const d=new Date(ms),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())}
const gate=()=>{let open;const p=new Promise(r=>open=r);return {p,open}}
const flush=()=>new Promise(r=>setImmediate(r))
function setup(t,{start='2026-12-21 08:00',ready,run}={}){
 const folder=mkdtempSync(join(tmpdir(),'routines-')),store=openStore(folder)
 const box={clock:at(start),runs:[],store,folder}
 box.set=s=>{box.clock=typeof s==='string'?at(s):s}
 box.make=()=>createRoutines({store,now:()=>box.clock,...(ready?{ready}:{}),run:async v=>{box.runs.push(v.routine.name);return run?run(v,box):{turn:'tn_'+box.runs.length,thread:'rt_x'}}})
 box.r=box.make()
 t.after(()=>{box.r.close();store.close();rmSync(folder,{recursive:true,force:true})})
 return box
}
const brief={name:'早上的简报',prompt:'看一下今天',when:{at:'08:30',days:'daily'}}

test('只做一次、隔一阵、到哪天为止：说得出就认得出，也说得回去',()=>{
 const now=at('2026-12-21 08:00')   // 周一
 for(const [text,want,say] of [
  ['明天下午3点',{once:'2026-12-22 15:00'},/12月22日 15:00，只做一次/],
  ['12月30日 15:00',{once:'2026-12-30 15:00'},/12月30日 15:00，只做一次/],
  ['2小时后',{once:'2026-12-21 10:00'},/只做一次/],
  ['每30分钟',{every:30,unit:'minute',start:'2026-12-21'},/每 30 分钟/],
  ['工作日 9:00到18:00 每15分钟',{every:15,unit:'minute',start:'2026-12-21',from:'09:00',to:'18:00',days:'weekdays'},/工作日 09:00 到 18:00 每 15 分钟/],
  ['每天早上9点，到1月15日为止',{at:'09:00',days:'daily',until:'2027-01-15'},/到 2027-01-15 为止/]]){
  const got=parseWhen(text,now);assert.deepEqual(got,want,text);assert.match(describe(got),say);assert.deepEqual(readWhen(got,now),want)}
 // 说回去的那句话，再说一遍还是同一个时间。
 for(const text of ['明天下午3点','每两周的周五下午5点','工作日 9:00到18:00 每15分钟','每天早上9点，到1月15日为止','2027年3月5日上午9点']){const w=readWhen(text,now);assert.deepEqual(readWhen(describe(w),now),w,describe(w))}
 assert.match(describe({once:(new Date().getFullYear()+1)+'-12-25 15:00'}),/^\d{4}年12月25日/,'不是今年的写明哪一年')
 assert.throws(()=>readWhen({once:'2026-02-30 10:00'}),/哪天几点/);assert.throws(()=>readWhen({every:0,unit:'hour'}),/隔多久/);assert.throws(()=>readWhen({every:2,unit:'day'}),/要写几点/)
})
test('老板平常怎么说，就怎么认：今晚、明早、隔天、隔周、下个月1号、9点到6点',()=>{
 const now=at('2026-12-26 10:00'),once=d=>({once:d}),days=(a,d)=>({at:a,days:d}),within=(from,to,o={})=>({every:1,unit:'hour',start:'2026-12-26',from,to,...o})   // 周六上午
 for(const [text,want] of [
  ['今晚8点',once('2026-12-26 20:00')],['今晚上八点半',once('2026-12-26 20:30')],['今天深夜11点',once('2026-12-26 23:00')],['明早9点',once('2026-12-27 09:00')],['明晚八点',once('2026-12-27 20:00')],['明天中午',once('2026-12-27 12:00')],
  ['每晚8点',days('20:00','daily')],['每早八点',days('08:00','daily')],['每天中午',days('12:00','daily')],['每天早上9点左右',days('09:00','daily')],['工作日每天早上9点',days('09:00','weekdays')],['每逢周五下午三点',days('15:00',[5])],['周一—周五 9:00',days('09:00','weekdays')],['周六周日早上10点',days('10:00',[6,7])],['每周周五下午5点',days('17:00',[5])],
  ['下个月1号上午9点',once('2027-01-01 09:00')],['下月一号早上九点',once('2027-01-01 09:00')],['下个月底下午5点',once('2027-01-31 17:00')],['一周后上午9点',once('2027-01-02 09:00')],['12/30 下午3点',once('2026-12-30 15:00')],['1.5小时后',once('2026-12-26 11:30')],['周六上午9点',once('2027-01-02 09:00')],['周六上午11点',once('2026-12-26 11:00')],
  ['隔天早上8点',{every:2,unit:'day',at:'08:00',start:'2026-12-26'}],['每隔天早上8点',{every:2,unit:'day',at:'08:00',start:'2026-12-26'}],['隔日上午十点',{every:2,unit:'day',at:'10:00',start:'2026-12-26'}],
  ['每两周的周五下午5点',{every:14,unit:'day',at:'17:00',start:'2027-01-01'}],['隔周周六早上9点',{every:14,unit:'day',at:'09:00',start:'2027-01-02'}],['每3周的周一 09:00',{every:21,unit:'day',at:'09:00',start:'2026-12-28'}],
  ['工作日9点到6点每小时',within('09:00','18:00',{days:'weekdays'})],['下午2点到6点每小时',within('14:00','18:00')],['晚上10点到6点每小时',within('22:00','06:00')],['每天 22:00到06:00 每小时',within('22:00','06:00')],['每一个半小时',{every:90,unit:'minute',start:'2026-12-26'}],
  ['每天早上9点，到下个月1号为止',{at:'09:00',days:'daily',until:'2027-01-01'}]
 ])assert.deepEqual(parseWhen(text,now),want,text)
 // 没有30号的二月：是三月30号，不是三月2号。
 assert.deepEqual(parseWhen('30号下午3点',at('2027-01-31 10:00')),once('2027-03-30 15:00'));assert.equal(parseWhen('下个月30号上午9点',at('2027-01-31 10:00')),null)
 assert.throws(()=>readWhen('每天早上8点和下午5点',now),/一个定时任务只定一个钟点.*分成两个来加/)
 assert.equal(describe(parseWhen('隔周周五下午5点',now)),'每两周的周五 17:00')
 // 隔周的从说的那一周起，一次隔两周。
 const w=parseWhen('隔周周五下午5点',now),a=nextAt(w,now);assert.deepEqual([wall(a),wall(nextAt(w,a))],['2027-01-01 17:00','2027-01-15 17:00'])
})
test('时间说明：对象和中文写法互通，认不准的不猜',()=>{
 for(const [text,want,say] of [
  ['每天早上8点半',{at:'08:30',days:'daily'},'每天 08:30'],
  ['每周五下午5点',{at:'17:00',days:[5]},'每周五 17:00'],
  ['每月1号上午9点',{at:'09:00',month:[1]},'每月1号 09:00'],
  ['每个工作日 08:30',{at:'08:30',days:'weekdays'},'每个工作日 08:30'],
  ['周一到周五早上九点',{at:'09:00',days:'weekdays'},'每个工作日 09:00'],
  ['每周一三五下午5点',{at:'17:00',days:[1,3,5]},'每周一、三、五 17:00'],
  ['每周一、周三和周五 17：00',{at:'17:00',days:[1,3,5]},'每周一、三、五 17:00'],
  ['每星期天晚上八点一刻',{at:'20:15',days:[7]},'每周日 20:15'],
  ['周末上午10点',{at:'10:00',days:[6,7]},'每个周末 10:00'],
  ['每月1号和十五号上午九点',{at:'09:00',month:[1,15]},'每月1号、15号 09:00'],
  ['每月最后一天 18:00',{at:'18:00',month:[31]},'每月最后一天 18:00'],
  ['每天中午1点',{at:'13:00',days:'daily'},'每天 13:00'],
  ['每天凌晨12点半',{at:'00:30',days:'daily'},'每天 00:30'],
  ['每天晚上12点',{at:'23:59',days:'daily'},'每天 23:59'],
  ['每天八点零五分',{at:'08:05',days:'daily'},'每天 08:05']
 ]){assert.deepEqual(parseWhen(text),want,text);assert.equal(describe(want),say)}
 for(const text of ['每两周下午5点','隔周早上9点','下周一和周三早上9点','每天早晚8点','每周三天早上8点','每天早上','每年1月1号9点','每月最后一个工作日9点','每天早上8点和下午5点','每天25点','每天晚上2点','非工作日早上9点','每月32号9点','每天8:75','',null,undefined,'每'.repeat(5000)])assert.equal(parseWhen(text),null,String(text).slice(0,20))
 assert.deepEqual(readWhen({at:'8:05',days:[7,1,'2',2]}),{at:'08:05',days:[1,2,7]})
 assert.deepEqual(readWhen({at:'08:30',days:[1,2,3,4,5,6,7]}),{at:'08:30',days:'daily'})
 assert.deepEqual(readWhen({at:'08:30',days:'daily',month:[]}),{at:'08:30',days:'daily'})
 for(const bad of [null,{},{at:'25:00'},{at:'8点'},{at:'08:30',days:[]},{at:'08:30',days:[0]},{at:'08:30',days:[8]},{at:'08:30',days:'sometimes'},{at:'08:30',month:[32]},{at:'08:30',month:['x']},'每小时半'])assert.throws(()=>readWhen(bad),e=>/^[\u4e00-\u9fff]/.test(e.message)&&e.status===400,JSON.stringify(bad))
})

test('下一次：跨周、跨月、31 号落在小月、年底',t=>{
 zone(t,'Asia/Shanghai')
 const next=(when,from)=>wall(nextAt(when,at(from)))
 assert.equal(next({at:'08:30',days:'daily'},'2026-12-21 08:29'),'2026-12-21 08:30')
 assert.equal(next({at:'08:30',days:'daily'},'2026-12-21 08:30'),'2026-12-22 08:30','正好到点时算下一次')
 assert.equal(next({at:'08:30',days:'weekdays'},'2026-12-25 09:00'),'2026-12-28 08:30')
 assert.equal(next({at:'17:00',days:[5]},'2026-12-25 17:00'),'2027-01-01 17:00')
 assert.equal(next({at:'09:00',month:[1]},'2026-12-26 00:00'),'2027-01-01 09:00')
 assert.equal(next({at:'09:00',month:[31]},'2027-02-01 00:00'),'2027-02-28 09:00')
 assert.equal(next({at:'09:00',month:[30,31]},'2027-04-30 09:00'),'2027-05-30 09:00','四月 30 和 31 号并成一次')
 assert.equal(next({at:'09:00',month:[29]},'2028-02-01 00:00'),'2028-02-29 09:00')
})

test('夏令时：跳过的钟点顺延，重复的钟点只算一次，平日的钟点不漂移',t=>{
 zone(t,'America/New_York')
 // 2027-03-14 02:00 → 03:00
 assert.equal(wall(nextAt({at:'02:30',days:'daily'},at('2027-03-14 00:00'))),'2027-03-14 03:30')
 assert.equal(wall(nextAt({at:'08:30',days:'daily'},at('2027-03-13 08:30'))),'2027-03-14 08:30')
 assert.equal(nextAt({at:'08:30',days:'daily'},at('2027-03-13 08:30'))-at('2027-03-13 08:30'),23*36e5)
 // 2027-11-07 02:00 → 01:00
 const first=nextAt({at:'01:30',days:'daily'},at('2027-11-07 00:00'))
 assert.equal(new Date(first).toISOString(),'2027-11-07T05:30:00.000Z')
 assert.equal(wall(nextAt({at:'01:30',days:'daily'},first)),'2027-11-08 01:30')
})
test('夏令时那天真的跑：跳过的钟点跑一次，重复的钟点不跑第二次',async t=>{
 zone(t,'America/New_York')
 const b=setup(t,{start:'2027-03-13 12:00'})
 b.r.save('private',{...brief,when:{at:'02:30',days:'daily'}})
 b.set('2027-03-14 01:59');assert.equal(await b.r.tick(),0)
 b.set('2027-03-14 03:30');assert.equal(await b.r.tick(),1);assert.equal(await b.r.tick(),0)
 b.r.save('private',{name:'重复钟点',prompt:'x',when:{at:'01:30',days:'daily'}})
 b.set(new Date('2027-11-07T05:30:10Z'));await b.r.tick()
 b.set(new Date('2027-11-07T06:30:10Z'));assert.equal(wall(b.clock),'2027-11-07 01:30');await b.r.tick()
 assert.equal(b.runs.filter(x=>x==='重复钟点').length,1)
})

test('到点做一次，结果和下一次都看得到；失败写原因，下一次照旧',async t=>{
 zone(t,'Asia/Shanghai')
 let fail=null
 const b=setup(t,{run:()=>{if(fail)throw fail;return {turn:'tn_1',thread:'rt_1'}}})
 const r=b.r.save('private',{...brief,agent:'a1'})
 assert.equal(r.text,'每天 08:30');assert.equal(wall(Date.parse(r.next)),'2026-12-21 08:30');assert.equal(r.last,null)
 assert.equal(await b.r.tick(),0)
 b.set('2026-12-21 08:30:05');assert.equal(await b.r.tick(),1);assert.equal(await b.r.tick(),0)
 let v=b.r.get(r.id)
 assert.deepEqual([v.last.ok,v.last.turn,v.last.thread,v.error,v.running],[true,'tn_1','rt_1','',false])
 assert.equal(wall(Date.parse(v.next)),'2026-12-22 08:30')
 fail=Error('今天的用量已经到上限')
 b.set('2026-12-22 08:31');await b.r.tick();v=b.r.get(r.id)
 assert.equal(v.last.ok,false);assert.equal(v.error,'今天的用量已经到上限');assert.equal(wall(Date.parse(v.next)),'2026-12-22 08:41','十分钟后再试')
 assert.equal(await b.r.tick(),0,'失败也不马上反复重试')
 fail=Error('connect ECONNREFUSED 10.0.0.1');b.set('2026-12-23 08:31');await b.r.tick()
 assert.match(b.r.get(r.id).error,/^这次没有办成/);assert.doesNotMatch(JSON.stringify(b.r.list('private')),/ECONN/)
 fail=null;b.set('2026-12-24 08:31');await b.r.tick();assert.equal(b.r.get(r.id).error,'')
})

test('刚开机网还没通，早上的没办成：隔十分钟再试，办成就不再试，最多三次；每隔几分钟的等下一次',async t=>{
 zone(t,'Asia/Shanghai')
 let down=true;const b=setup(t,{run:()=>{if(down)throw Error('网络好像断了');return {turn:'tn_1',thread:'rt_1'}}}),r=b.r.save('private',brief)
 b.set('2026-12-21 08:30');await b.r.tick();b.set('2026-12-21 08:35');assert.equal(await b.r.tick(),0);assert.equal(wall(Date.parse(b.r.get(r.id).next)),'2026-12-21 08:40')
 down=false;b.set('2026-12-21 08:40');assert.equal(await b.r.tick(),1);const v=b.r.get(r.id);assert.deepEqual([v.last.ok,v.error,wall(Date.parse(v.next))],[true,'','2026-12-22 08:30']);b.set('2026-12-21 09:00');assert.equal(await b.r.tick(),0)
 down=true;for(const c of ['08:30','08:41','08:52','09:03','09:30']){b.set('2026-12-22 '+c);await b.r.tick()}assert.equal(b.runs.length,2+3);assert.equal(wall(Date.parse(b.r.get(r.id).next)),'2026-12-23 08:30')
 // 手动点的那次没办成，不算。
 down=false;b.set('2026-12-23 08:30');await b.r.tick();down=true;b.set('2026-12-23 09:00');await assert.rejects(b.r.runNow('private',r.id));b.set('2026-12-23 09:20');assert.equal(await b.r.tick(),0)
 // 没办成以后改了时间，就按新的时间。
 b.set('2026-12-24 08:30');await b.r.tick();b.r.save('private',{id:r.id,when:'每天早上10点'});b.set('2026-12-24 08:45');assert.equal(await b.r.tick(),0)
 const q=b.r.save('private',{name:'每半小时',prompt:'x',when:'每30分钟'}),n=()=>b.runs.filter(x=>x==='每半小时').length;b.set('2026-12-24 09:00');await b.r.tick();b.set('2026-12-24 09:12');await b.r.tick();assert.equal(n(),1);assert.ok(q.id)
})
test('只做一次的没办成，时钟又拨回去了：不等到拨回去之前的时间才再试',async t=>{
 zone(t,'Asia/Shanghai')
 let down=true;const b=setup(t,{run:()=>{if(down)throw Error('网断了');return {}}});b.r.save('private',{name:'甲',prompt:'乙',when:{once:'2026-12-21 09:00'}})
 b.set('2027-06-01 09:00');await b.r.tick();down=false;b.set('2026-12-21 09:30');assert.equal(await b.r.tick(),1);assert.match(b.r.list('private')[0].over,/已经做完/)
})
test('先看能不能存、不真的存：外面的 AI 加任务前用；到日子的、不再盯却没说时间的，都说清楚',t=>{
 zone(t,'Asia/Shanghai')
 const b=setup(t),r=b.r.save('private',{name:'盯应收',prompt:'看',watch:{kind:'ledger',to:'l_1',name:'应收'}}),was=JSON.stringify(b.r.list('private'))
 const c=b.r.check('private',{name:'催款',prompt:'看尾款',when:'每晚8点',stop:'收齐。'});assert.equal(c.text,'每天 20:00；等到收齐就结束');assert.match(b.r.check('private',{id:r.id,stop:'收到'}).text,/^盯着台账「应收」，有变化才说。.*等到收到就结束$/)
 for(const [v,re] of [[{name:'x',prompt:'y',when:'随便'},/没看懂时间/],[{id:r.id,when:'明天早上9点'},/隔一阵看一次/],[{name:'盯应收',prompt:'y',when:'每天9点'},/已经有一个/],[{id:'没有'},/已经不在/],[{id:r.id,watch:null},/不再盯着以后什么时候做/],[{name:'x',prompt:'y',when:{at:'09:00',days:'daily',until:'2026-12-20'}},/一次也轮不到/],[{name:'x',prompt:'y',when:{once:'2026-12-20 09:00'}},/已经过了/]])for(const f of ['check','save'])assert.throws(()=>b.r[f]('private',v),e=>re.test(e.message)&&/^[\u4e00-\u9fff「]/.test(e.message),JSON.stringify(v))   // 数字开头的一句会被当成程序出错
 assert.equal(JSON.stringify(b.r.list('private')),was,'什么都没有改');assert.equal(b.r.save('private',{id:r.id,watch:null,when:'每天9点'}).text,'每天 09:00')
 // 隔周的换个周几，是改时间；只是再说一遍，不从头数。
 const w=b.r.save('private',{name:'对账',prompt:'x',when:'隔周周五下午5点'});b.set('2026-12-26 09:00');assert.equal(b.r.save('private',{id:w.id,when:'隔周周五下午5点'}).when.start,w.when.start);assert.equal(b.r.save('private',{id:w.id,when:'隔周周三下午5点'}).when.start,'2026-12-30')
})
test('电脑睡过了点：同一天六小时内补一次，过了就等下一次',async t=>{
 zone(t,'Asia/Shanghai')
 const b=setup(t,{start:'2026-12-20 12:00'})
 b.r.save('private',brief)
 b.set('2026-12-21 14:29');assert.equal(await b.r.tick(),1,'差一分钟到六小时，补')
 b.set('2026-12-22 14:31');assert.equal(await b.r.tick(),0,'超过六小时，不补')
 b.set('2026-12-25 09:00');assert.equal(await b.r.tick(),1,'睡了三天只补当天这一次');assert.equal(await b.r.tick(),0)
 b.r.save('private',{name:'夜里的',prompt:'x',when:{at:'23:50',days:'daily'}})
 b.set('2026-12-26 00:10');await b.r.tick();assert(!b.runs.includes('夜里的'),'过了零点不补昨天的')
})
test('新建、改时间、恢复之前已经过去的钟点不补',async t=>{
 zone(t,'Asia/Shanghai')
 const b=setup(t,{start:'2026-12-21 10:00'})
 const r=b.r.save('private',brief)
 assert.equal(await b.r.tick(),0);assert.equal(wall(Date.parse(r.next)),'2026-12-22 08:30')
 b.set('2026-12-22 08:00');b.r.pause('private',r.id,true)
 assert.equal(b.r.get(r.id).next,'')
 b.set('2026-12-22 09:00');assert.equal(await b.r.tick(),0);b.r.pause('private',r.id,false);assert.equal(await b.r.tick(),0,'暂停期间过去的不补')
 b.set('2026-12-23 09:00');b.r.save('private',{id:r.id,prompt:'换个说法'});assert.equal(await b.r.tick(),1,'只改内容，错过的那次还补')
 b.set('2026-12-24 07:00');b.r.save('private',{id:r.id,when:'每天早上7点半'});b.set('2026-12-24 07:30');assert.equal(await b.r.tick(),1)
 b.set('2026-12-24 12:00');b.r.save('private',{id:r.id,when:'每天上午11点'});assert.equal(await b.r.tick(),0,'改到已经过去的钟点，从明天开始')
})

test('两次巡检重叠、同一个任务手动再点，都不会同时做两遍',async t=>{
 zone(t,'Asia/Shanghai')
 const g=gate(),b=setup(t,{run:async()=>{await g.p;return {turn:'t',thread:'h'}}})
 const r=b.r.save('private',brief)
 b.set('2026-12-21 08:30')
 const a=b.r.tick(),c=b.r.tick();await flush()
 assert.equal(b.runs.length,1);assert.equal(b.r.get(r.id).running,true)
 await assert.rejects(b.r.runNow('private',r.id),/正在做/)
 await assert.rejects(b.r.http('private',{op:'run',id:r.id}),/正在做/)
 g.open();await Promise.all([a,c]);assert.equal(b.runs.length,1);assert.equal(b.r.get(r.id).running,false)
 await b.r.runNow('private',r.id);assert.equal(b.runs.length,2)
})
test('一到点有很多任务：最多两件一起做，全部做完',async t=>{
 zone(t,'Asia/Shanghai')
 let now=0,most=0
 const b=setup(t,{run:async()=>{now++;most=Math.max(most,now);await new Promise(r=>setTimeout(r,5));now--;return {}}})
 for(let i=0;i<7;i++)b.r.save('private',{...brief,name:'任务'+i})
 b.set('2026-12-21 08:30');assert.equal(await b.r.tick(),7);assert.equal(most,2)
})
test('做的时候被改、被删、被暂停：改动留着，结果不把旧内容写回去',async t=>{
 zone(t,'Asia/Shanghai')
 let g=gate()
 const seen=[],b=setup(t,{run:async v=>{seen.push(v.routine.prompt);await g.p;return {turn:'t',thread:'h'}}})
 const r=b.r.save('private',brief)
 b.set('2026-12-21 08:30');let p=b.r.tick();await flush()
 b.r.save('private',{id:r.id,name:'晨报',prompt:'新的内容',when:{at:'08:35',days:'daily'}})
 b.set('2026-12-21 08:35');assert.equal(await b.r.tick(),0,'上一遍还没完，先不开始')
 g.open();await p
 let v=b.r.get(r.id);assert.deepEqual([v.name,v.prompt,v.when.at,v.last.ok],['晨报','新的内容','08:35',true])
 // The first worker goes on to the new slot by itself, or the next tick does; either way exactly once.
 await b.r.tick();assert.deepEqual(seen,['看一下今天','新的内容'])
 g=gate();b.set('2026-12-22 08:35');p=b.r.tick();await flush();b.r.remove('private',r.id);g.open();await p
 assert.equal(b.r.get(r.id),null);assert.deepEqual(b.r.list('private'),[])
})

test('时钟往回拨：同一格不做第二遍，拨回以后照常走',async t=>{
 zone(t,'Asia/Shanghai')
 const b=setup(t,{start:'2027-06-01 08:00'})        // the clock is half a year ahead
 const r=b.r.save('private',brief)
 b.set('2027-06-01 08:30');assert.equal(await b.r.tick(),1)
 b.set('2027-06-01 08:29');await b.r.tick();b.set('2027-06-01 08:31');await b.r.tick();assert.equal(b.runs.length,1,'差几分钟的校准不重复')
 b.set('2026-12-21 08:00');assert.equal(await b.r.tick(),0)
 assert.equal(wall(Date.parse(b.r.get(r.id).next)),'2026-12-21 08:30','校准后不用等到明年六月')
 b.set('2026-12-21 08:30');assert.equal(await b.r.tick(),1)
})
test('换时区：按新地方的钟点走，当天已经做过的不再做',async t=>{
 zone(t,'Asia/Shanghai')
 const b=setup(t),r=b.r.save('private',brief)
 b.set('2026-12-21 08:30');assert.equal(await b.r.tick(),1)
 const instant=b.clock.getTime()
 process.env.TZ='America/New_York'
 b.set(new Date(instant+36e5));assert.equal(wall(b.clock),'2026-12-20 20:30');assert.equal(await b.r.tick(),0)
 assert.equal(wall(Date.parse(b.r.get(r.id).next)),'2026-12-22 08:30','21 号那次在上海已经做过')
 b.set('2026-12-21 08:30');assert.equal(await b.r.tick(),0)
 b.set('2026-12-22 08:30');assert.equal(await b.r.tick(),1)
})

test('没开通时不做也不算用掉；开通后还来得及就补',async t=>{
 zone(t,'Asia/Shanghai')
 let on=false
 const b=setup(t,{ready:()=>on}),r=b.r.save('private',brief)
 b.set('2026-12-21 08:30');assert.equal(await b.r.tick(),0)
 await assert.rejects(b.r.runNow('private',r.id),/还没有开通/)
 on=true;b.set('2026-12-21 09:00');assert.equal(await b.r.tick(),1)
 const c=setup(t,{ready:()=>{throw Error('x')}});c.r.save('private',brief);c.set('2026-12-21 08:30');assert.equal(await c.r.tick(),0)
})
test('程序中途退出：说明没做完，不自动重做；重开后不重复当天的',async t=>{
 zone(t,'Asia/Shanghai')
 const b=setup(t,{run:()=>new Promise(()=>{})}),r=b.r.save('private',brief)
 b.set('2026-12-21 08:30');void b.r.tick();await flush();b.r.close()
 b.r=b.make();b.r.start()
 const v=b.r.get(r.id);assert.equal(v.running,false);assert.equal(v.last.ok,false);assert.match(v.error,/做到一半/)
 b.set('2026-12-21 08:40');assert.equal(await b.r.tick(),0);assert.equal(b.runs.length,1)
})
test('恢复早上的备份，不把今天做过的再做一遍',async t=>{
 zone(t,'Asia/Shanghai')
 const b=setup(t),r=b.r.save('private',brief)
 const backups=createBackups({store:b.store}),kept=await backups.create('manual')
 b.set('2026-12-21 08:30');assert.equal(await b.r.tick(),1)
 await backups.restore(kept.name)
 assert.equal(b.r.get(r.id).last,null,'备份里还没有做过');b.set('2026-12-21 09:00');assert.equal(await b.r.tick(),0)
 b.set('2026-12-22 08:30');assert.equal(await b.r.tick(),1)
 // Closed and opened again after the restore: what was done is known from the record, not only from memory.
 const c=setup(t),q=c.r.save('private',brief),bc=createBackups({store:c.store}),old=await bc.create('manual')
 c.set('2026-12-21 08:30');assert.equal(await c.r.tick(),1);await bc.restore(old.name);c.r.restored();c.r.close();c.r=c.make();c.r.start();assert.ok(c.r.get(q.id))
 c.set('2026-12-21 10:00');assert.equal(await c.r.tick(),0)
})

test('预置任务：只加没见过的名字，删过的、改过名的不再回来；行业包带来的先停着',t=>{
 const b=setup(t)
 const items=[brief,{name:'每周小结',prompt:'小结',when:{at:'17:30',days:[5]},paused:true},{name:'盘点提醒',prompt:'盘点',when:'每月最后一天 18:00',pack:'retail'},{name:'坏的',prompt:'x',when:'随便哪天'},null,{name:''}]
 assert.deepEqual(b.r.seed('private',items).map(x=>[x.name,x.paused]),[['早上的简报',false],['每周小结',true],['盘点提醒',true]])
 assert.deepEqual(b.r.seed('private',items),[])
 const [a,c]=b.r.list('private')
 b.r.remove('private',a.id);b.r.save('private',{id:c.id,name:'周报'})
 assert.deepEqual(b.r.seed('private',items),[]);assert.deepEqual(b.r.list('private').map(x=>x.name),['周报','盘点提醒'])
 b.r.save('private',brief);assert.equal(b.r.list('private').length,3,'老板自己可以再加回来')
 assert.deepEqual(b.r.seed('private',items),[]);assert.equal(b.r.list('demo').length,0)
})
test('输入检查：空的、太长的、重名的、别的空间的',async t=>{
 const b=setup(t),r=b.r.save('private',brief)
 const no=(v,re)=>assert.throws(()=>b.r.save('private',v),e=>re.test(e.message)&&/^[\u4e00-\u9fff]/.test(e.message)&&e.status>=400&&e.status<500)
 no(null,/格式/);no({},/名称/);no({name:'x'},/要做的事/);no({name:'x',prompt:'y'},/时间/);no({name:'字'.repeat(41),prompt:'y',when:brief.when},/太长/);no({name:'x',prompt:'y'.repeat(4001),when:brief.when},/太长/);no(brief,/已经有一个/)
 assert.throws(()=>b.r.save('demo',{id:r.id,name:'改别人的'}),e=>e.status===404)
 assert.throws(()=>b.r.remove('demo',r.id),e=>e.status===404)
 for(let i=1;i<80;i++)b.r.save('private',{...brief,name:'n'+i})   // 盯二十个网页、三十本台账也行
 const {items}=await b.r.http('private',{op:'pause',id:r.id,on:true});assert.equal(items[0].paused,true)
 assert.equal((await b.r.http('private',{op:'pause',id:r.id,on:false})).items[0].paused,false)
 assert.equal((await b.r.http('private',{op:'save',id:r.id,name:'换名'})).items[0].name,'换名')
 const ran=await b.r.http('private',{op:'run',id:r.id});assert.equal(ran.items[0].running,true,'马上返回，列表里显示正在做')
 await flush();assert.equal((await b.r.http('private',{op:'remove',id:r.id})).items.length,79)
 await assert.rejects(b.r.http('private',{op:'x'}),/不支持/)
})
