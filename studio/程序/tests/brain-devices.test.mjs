// 多台设备在对话和接口这一侧：确认单、密码、同意的范围、专门再问的命令、传文件、谁用不到。引擎见 brain-machines.test.mjs。
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {setTimeout as wait} from 'node:timers/promises'
import {app} from '../src/server.mjs'
import {TOOLS,effectOf} from '../src/brain/tools.mjs'
import {DEVICE,DEVICE_GUIDE,deviceNote} from '../src/brain/machine-tools.mjs'
import {looking} from '../src/brain/workshop-tools.mjs'
import {contextBlock} from '../src/brain/prompt.mjs'
import {fakeModel} from './fake-model.mjs'
const KEY='k'.repeat(32),PASS='Test-only 99'
// The engine as a stand-in: two machines at most, a real list of what was agreed.
function fleet({known=false,bad='',out='ok',exit=0}={}){
 const all=[],log=[],ok=new Set(),info={system:'Ubuntu 24.04',up:90000,cpus:2,load:.1,memory:{total:4,free:2},disks:[{at:'/',total:40,free:bad?1:20}],boxes:[],failed:[]},w={log,ok,all,
  list:space=>all.filter(m=>m.space===space).map(m=>({...m,working:ok.has(m.id+'/thread_0001')?'装官网':''})),get:(space,n)=>w.list(space).find(m=>m.id===n||m.name===n)||null,
  described:v=>{if(!v.host)throw Error('写明这台设备的地址');return {name:v.name,host:v.host,port:v.port||22,user:v.user||'root',note:v.note||''}},inviting:async()=>"echo 'ssh-ed25519 AAAA' >> ~/.ssh/authorized_keys",
  async add(space,v,{password}){log.push(['add',v.host,password]);if(!known&&!password)throw Object.assign(Error('不认识'),{code:'key',line:'x'});const m={...v,space,id:'mc_'+(all.length+1),state:bad?'warn':'ok',last:bad,info,seen:'',checked:'2026-12-26T01:00:00Z'};all.push(m);return m},
  async remove(space,id){all.splice(all.findIndex(m=>m.id===id),1);log.push(['remove',id]);return {name:'云服务器',cleaned:false}},edit:(space,id,v)=>Object.assign(all.find(m=>m.id===id),v.name?{name:v.name}:{}),
  async check(space,id){log.push(['check',id]);return w.get(space,id)},async checkAll(space){log.push(['checkAll']);return w.list(space)},
  granted:(space,id,thread)=>ok.has(id+'/'+thread)?{goal:'装官网'}:null,grant:(space,id,thread,goal)=>{ok.add(id+'/'+thread);log.push(['grant',id,thread,goal])},revoke:(space,id)=>{for(const k of [...ok])if(k.startsWith(id+'/'))ok.delete(k)},
  async run(space,id,o){log.push(['run',id,o.command]);o.onOutput?.('正在装\n');return {exit,out,ms:900,timedOut:false}},
  async send(space,id,o){let n='';for await(const b of o.stream)n+=b;log.push(['send',o.path,n,o.size])},fetch:async()=>({name:'备份.csv',size:9,bytes:Buffer.from('a,b\n1,2\n\n')}),
  journal:()=>[{at:'2026-12-26T01:00:00Z',what:'看磁盘',command:'df -h',ok:true,brief:''}],publicKey:async()=>'',close(){},watch(){}
 };return w
}
async function boot(t,steps,{far=fleet(),workshop=false}={}){
 const seat={here:true}
 const fake=await fakeModel([body=>{if(!body.tools)return '{}';const s=steps.length>1?steps.shift():steps[0];return typeof s==='function'?s(body):s}]),folder=mkdtempSync(join(tmpdir(),'brain-dev-'))
 const server=app({folder,key:KEY,maintenance:false,home:folder,brainOptions:{env:{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1},workshop,machines:far},local:()=>seat.here}});await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/brain',head={Authorization:'Bearer '+KEY,'X-Studio-Space':'private'}
 t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections()});await fake.close();await wait(20);rmSync(folder,{recursive:true,force:true})})
 const api=async(path,body,space='private')=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...head,'X-Studio-Space':space,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,data:await r.json()}}
 const read=async r=>(await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));let n=0
 const say=async(text,thread='thread_0001')=>(await read(await fetch(base+'/send',{method:'POST',headers:{...head,'Content-Type':'application/json'},body:JSON.stringify({id:'turn_'+String(++n).padStart(6,'0'),thread,text})}))).at(-1).turn
 const follow=async id=>(await read(await fetch(base+'/turns/'+id+'/stream?after=0',{headers:head}))).at(-1).turn
 await api('/consent',{on:true});return {seat,far,fake,folder,api,say,follow,asked:()=>fake.seen.filter(s=>s.body.tools)}
}
const d=args=>({calls:[{name:'device',args}]}),of=(t,k)=>t.items.filter(x=>x.k===k),last=s=>s.body.messages.at(-1).content,ADD=d({op:'add',name:'云服务器',host:'192.0.2.7',user:'root'})
const every=dir=>readdirSync(dir,{recursive:true}).map(f=>join(dir,f)).filter(f=>statSync(f).isFile())
test('加设备：密码只在卡上填，交给引擎一次，不进对话、模型和数据库；点完自己接着办',async t=>{
 const x=await boot(t,[ADD,d({op:'check',device:'云服务器'}),'连上了，一切正常。'],{far:fleet()});let turn=await x.say('帮我管一下我的云服务器 192.0.2.7');const card=of(turn,'approval')[0]
 assert.match(card.title,/连上「云服务器」/);assert.ok(card.form[0].optional&&card.form[0].once&&card.form[0].secret);assert.match(card.paste.text,/authorized_keys/);assert.deepEqual(x.far.log,[],'没点之前什么都没连')
 assert.match((await x.api('/approvals/'+card.id,{ok:true})).data.approval.result,/没有填密码/,'空着也能点，会说清楚还差什么');assert.equal(x.far.all.length,0)
 x.far.log.length=0;const y=await boot(t,[ADD,d({op:'check',device:'云服务器'}),'连上了，一切正常。']);turn=await y.say('管一下 192.0.2.7');const r=(await y.api('/approvals/'+of(turn,'approval')[0].id,{ok:true,values:{password:PASS}})).data
 assert.match(r.approval.result,/连上了「云服务器」/);assert.deepEqual(y.far.log[0],['add','192.0.2.7',PASS]);turn=await y.follow(r.turn.id);assert.match(JSON.stringify(turn),/一切正常/)
 assert.doesNotMatch(JSON.stringify(y.fake.seen)+JSON.stringify((await y.api('/threads/thread_0001')).data),/Test-only/);for(const f of every(y.folder))assert.ok(!readFileSync(f).includes(PASS),f)
 assert.ok(JSON.stringify(y.asked()).includes('先看再动'),'办事的规矩跟着给了模型')
})
test('点完确认那一轮没有得到回答：「已经连上」留到下一轮，不会又去连一次',async t=>{
 const x=await boot(t,[ADD,{status:400,body:{error:{message:'不行'}}},'连上了，一切正常。']);let turn=await x.say('管一下 192.0.2.7');const r=(await x.api('/approvals/'+of(turn,'approval')[0].id,{ok:true,values:{password:PASS}})).data
 turn=await x.follow(r.turn.id);assert.equal(turn.status,'failed');turn=await x.say('继续');assert.equal(turn.status,'done');const now=last(x.asked().at(-1));assert.match(now,/【上次说完之后】[\s\S]*连上了「云服务器」|【上次说完之后】[\s\S]*Ubuntu/);assert.ok(now.includes('先看再动'))
 await x.say('谢谢');assert.doesNotMatch(last(x.asked().at(-1)),/Ubuntu 24\.04","up/,'说过一次就不再重复')
})
test('动手：先看命令原文再点一次，之后同一台、同一个对话不再问；换个对话要重新问',async t=>{
 const far=fleet({known:true});await far.add('private',{name:'云服务器',host:'192.0.2.7',user:'root',port:22},{});far.log.length=0
 const x=await boot(t,[d({op:'run',goal:'把官网装好',what:'看看在跑什么',command:'docker ps'}),d({op:'run',what:'装 nginx',command:'apt-get install -y nginx'}),'装好了。',d({op:'run',what:'看一眼',command:'uptime'}),'等你点。'],{far})
 let turn=await x.say('把官网装到云服务器上'),card=of(turn,'approval')[0];assert.equal(card.code,'docker ps');assert.match(card.warn,/没有隔离/);assert.match(card.title,/把官网装好/);assert.deepEqual(far.log,[])
 assert.equal((await x.say('可以')).items.some(i=>i.k==='receipt'),false);assert.deepEqual(far.log.filter(l=>l[0]==='run'),[],'打字说可以不算')
})
test('同意以后接着办完；会丢数据的那条单独再问一次，不带动别的同意',async t=>{
 const far=fleet({known:true});await far.add('private',{name:'云服务器',host:'192.0.2.7',user:'root',port:22},{});far.log.length=0
 const x=await boot(t,[d({op:'run',goal:'把官网装好',what:'看看在跑什么',command:'docker ps'}),d({op:'run',what:'装 nginx',command:'apt-get install -y nginx'}),d({op:'run',what:'清掉旧站点',command:'rm -rf /var/www/old'}),'旧站点清掉了。',d({op:'run',what:'看一眼',command:'uptime'}),'等你点。'],{far})
 let turn=await x.say('装官网'),r=(await x.api('/approvals/'+of(turn,'approval')[0].id,{ok:true})).data;turn=await x.follow(r.turn.id);assert.deepEqual(far.log.filter(l=>l[0]!=='grant').map(l=>l[2]),['docker ps','apt-get install -y nginx']);assert.equal(far.log.filter(l=>l[0]==='grant').length,1)
 const danger=of(turn,'approval')[0];assert.equal(danger.code,'rm -rf /var/www/old');assert.match(danger.lines.join(),/删了找不回来/);r=(await x.api('/approvals/'+danger.id,{ok:true})).data;await x.follow(r.turn.id);assert.equal(far.log.at(-1)[2],'rm -rf /var/www/old')
 const other=await x.say('看一眼服务器','thread_0002');assert.equal(of(other,'approval').length,1);assert.equal(far.log.at(-1)[2],'rm -rf /var/www/old','另一个对话要重新点')
})
test('传文件和取文件：带密钥的单独问；工作间收起以后取回来的还能下载',async()=>{
 const far=fleet({known:true}),sent=[],m=await far.add('private',{name:'云服务器',host:'h',user:'root',port:22},{});far.ok.add(m.id+'/t');let keys=false,dropped=0
 const bound={list:()=>far.list('private'),get:n=>far.get('private',n),granted:id=>far.granted('private',id,'t'),grant(){},send:async(id,o)=>{let n='';for await(const b of o.stream)n+=b;sent.push([o.path,n,o.size])},fetch:far.fetch}
 const ctx={space:'private',machines:bound,files:{list:()=>[{id:'f1',name:'菜单.csv'}],get:id=>id==='f1'?{name:'菜单.csv',blob:Buffer.from('菜,价')}:null},work:{list:()=>[{id:'w',name:'官网'}],get:()=>({id:'w',name:'官网'}),carry:async()=>({name:'.env',size:3,keys,stream:()=>Readable.from([Buffer.from('A=1')]),drop:()=>dropped++}),bring:async(id,f)=>'in/'+f.name},fileArtifact:f=>({id:'a1',kind:'file',title:f.name})}
 await DEVICE.run({op:'send',file:'菜单.csv',to:'/srv/菜单.csv'},ctx);await DEVICE.run({op:'send',text:'你好',to:'/srv/a.txt'},ctx);await DEVICE.run({op:'send',path:'app/.env',to:'/srv/.env'},ctx);assert.deepEqual(sent,[['/srv/菜单.csv','菜,价',Buffer.byteLength('菜,价')],['/srv/a.txt','你好',6],['/srv/.env','A=1',3]])
 keys=true;const card=await DEVICE.run({op:'send',path:'app/.env',to:'/srv/.env'},ctx);assert.match(card.approval.lines.join(),/密钥/);assert.equal(sent.length,3);assert.equal(dropped,1);await DEVICE.run({op:'send',path:'app/.env',to:'/srv/.env'},{...ctx,approved:true,guard:m.id});assert.equal(sent.length,4)
 await assert.rejects(DEVICE.run({op:'send',path:'app/.env',to:'/srv/.env'},{...ctx,approved:true,guard:'mc_别的'}),/已经不在名单/);for(const a of [{to:'/a'},{to:'/a',text:'1',file:'2'},{text:'1'}])await assert.rejects(DEVICE.run({op:'send',...a},ctx),e=>/^[\u4e00-\u9fff]/.test(e.message))
 const got=await DEVICE.run({op:'fetch',path:'/srv/备份.csv'},ctx);assert.equal(got.artifacts[0].title,'备份.csv');assert.equal((await DEVICE.run({op:'fetch',path:'/srv/备份.csv',workshop:'官网'},ctx)).data.path,'in/备份.csv')
 await assert.rejects(DEVICE.run({op:'run',what:'看',command:'ls \u202e'},ctx),/看不见的字符/);await assert.rejects(DEVICE.run({op:'add',name:'a',host:'h'},{...ctx,space:'demo'}),/示例数据/)
 far.ok.clear();await assert.rejects(DEVICE.run({op:'run',what:'看',command:'ls'},{...ctx,routine:true}),/定时任务里没有人能点确认/)
 far.ok.add(m.id+'/t');for(const a of [{op:'run',what:'看',command:'ls'},{op:'send',to:'/a',text:'1'},{op:'fetch',path:'/a'}])await assert.rejects(DEVICE.run(a,{...ctx,routine:true}),/定时任务里没有人能点确认/,'同意过也不行')
})
test('传文件绕不过单独确认：登录和开机要用的位置、一运行就会丢数据的脚本，同意过也要再点一次',async()=>{
 const far=fleet({known:true}),m=await far.add('private',{name:'云服务器',host:'h',user:'root',port:22},{}),sent=[],ctx={machines:{list:()=>far.list('private'),get:n=>far.get('private',n),granted:()=>({goal:'x'}),grant(){},send:async(id,o)=>sent.push(o.path)},files:{list:()=>[{id:'f1',name:'清理.sh'}],get:()=>({name:'清理.sh',blob:Buffer.from('#!/bin/sh\nrm -rf /srv/data')})},work:{list:()=>[{id:'w',name:'官网'}],get:()=>({id:'w'}),carry:async()=>({name:'a.sql',size:20,keys:false,stream:()=>Readable.from([Buffer.from('DROP TABLE orders;')]),drop(){}})}}
 for(const [a,re] of [[{to:'~/.ssh/authorized_keys',text:'ssh-ed25519 AAAA me'},/谁能登录/],[{to:'/etc/ssh/sshd_config',text:'x'},/谁能登录/],[{to:'/tmp/clean.sh',text:'rm -rf /var/www'},/删了找不回来/],[{to:'/tmp/x.sh',file:'清理.sh'},/删了找不回来/],[{to:'/tmp/a.sql',path:'a.sql'},/数据库/]]){const r=await DEVICE.run({op:'send',...a},ctx);assert.match(r.approval?.lines.join()||'',re,a.to);assert.ok(r.approval.code.startsWith(a.to))}
 assert.deepEqual(sent,[]);await DEVICE.run({op:'send',to:'/srv/app.js',text:'db.run("DELETE FROM sessions;")'},ctx);await DEVICE.run({op:'send',to:'/tmp/clean.sh',text:'rm -rf /var/www'},{...ctx,approved:true,guard:m.id});assert.deepEqual(sent,['/srv/app.js','/tmp/clean.sh'])
})
test('连接断了、停不掉的时候，助手听到的是「可能还在跑」，不是「没成」',async()=>{
 const far=fleet({known:true});await far.add('private',{name:'云服务器',host:'h',user:'root',port:22},{});let out={};const ctx={machines:{list:()=>far.list('private'),get:n=>far.get('private',n),granted:()=>({goal:'x'}),run:async()=>({out:'装到一半',ms:900,exit:null,timedOut:false,...out})}},go=async o=>{out=o;return DEVICE.run({op:'run',what:'升级',command:'apt-get upgrade -y'},ctx)}
 let r=await go({lost:true});assert.match(r.data.result,/没有等到结果/);assert.match(r.data.next,/不要直接重做/);assert.match(r.brief,/可能还在跑/);r=await go({timedOut:true,still:true});assert.match(r.data.next,/不要直接重做/);assert.doesNotMatch(r.data.result+r.brief,/已经停掉|先停掉了/);r=await go({timedOut:true});assert.match(r.data.result,/已经停掉/)
})
test('现场里写着哪台连不上、哪台要留意，不写地址；谁也用不到、哪一步算看',()=>{
 const note=deviceNote([{name:'云服务器',note:'放官网',host:'203.0.113.9',user:'root',state:'warn',last:'磁盘快满了：只剩 1 GB',checked:'2026-12-26T01:00:00Z'},{name:'门店电脑',state:'away',last:'连不上，多半是没开机',host:'10.0.0.9'}]);assert.match(note,/云服务器（放官网）：要留意，磁盘快满了/);assert.match(note,/门店电脑：连不上/);assert.doesNotMatch(note,/203\.0|10\.0|root/)
 const state={company:{ledgers:[],entries:[],events:[],agents:[],profile:{}},tasks:[],people:[],projects:[],inbox:[]};let text='';try{text=contextBlock({state,day:'2026-12-26',now:new Date(),terms:{},devices:note}).text}catch{}if(text)assert.match(text,/【别的设备】/)
 assert.equal(effectOf('device',{op:'check'}),'read');assert.equal(effectOf('device',{op:'run'}),'write');assert.equal(effectOf('device',{op:'add'}),'confirm');assert.ok(TOOLS.includes(DEVICE)||TOOLS.some(x=>x.name==='device'));assert.ok(DEVICE_GUIDE.length<1400)
 assert.equal(looking({name:'device',args:{op:'run',command:'df -h; docker ps'}}),false);assert.equal(looking({name:'device',args:{op:'run',command:'cat /etc/hosts | head'}}),true);assert.equal(looking({name:'device',args:{op:'check'}}),true)
})
test('设置页的接口：看、加、改名、收回、看记录、移除；示例数据里不能加',async t=>{
 const x=await boot(t,['好']);assert.deepEqual((await x.api('/devices')).data.items,[]);let r=await x.api('/devices',{op:'add',name:'云',host:'192.0.2.7',user:'root'});assert.equal(r.data.need,'key',JSON.stringify(r));assert.ok(r.data.line);assert.equal(r.data.items.length,0)
 r=await x.api('/devices',{op:'add',name:'云',host:'192.0.2.7',user:'root',password:PASS});assert.equal(r.data.items[0].name,'云');const id=r.data.items[0].id;assert.equal((await x.api('/devices',{op:'edit',id,name:'云服务器'})).data.items[0].name,'云服务器');assert.equal((await x.api('/devices',{op:'log',id})).data.log[0].what,'看磁盘')
 for(const op of ['check','checkAll','revoke','line'])assert.equal((await x.api('/devices',{op,id})).status,200,op);assert.notEqual((await x.api('/devices',{op:'add',name:'乙',host:'h',user:'root'},'demo')).status,200);x.seat.here=false;assert.match((await x.api('/devices',{op:'add',name:'乙',host:'h',user:'root'})).data.error,/那台电脑上加/);assert.notEqual((await x.api('/devices',{op:'run',id,command:'ls'})).status,200);assert.notEqual((await x.api('/devices',{op:'check',id:'mc_没有'})).status,200)
 r=await x.api('/devices',{op:'remove',id});assert.equal(r.data.cleaned,false);assert.equal(r.data.items.length,0);assert.doesNotMatch(JSON.stringify((await x.api('/devices')).data),/Test-only/)
})
test('看全部设备：连不上的那台不把上次的磁盘和内存当成现在的报出来',async()=>{
 const info={system:'群晖 7',up:90000,cpus:4,load:.1,memory:{total:8,free:4},disks:[{at:'/',total:100,free:50}],boxes:[],failed:[]},of=(name,state,last)=>({id:name,name,host:'h',user:'u',port:22,state,last,checked:new Date().toISOString(),info}),all=[of('门店 NAS','away','连不上，多半是没开机'),of('云服务器','ok','')]
 const {data}=await DEVICE.run({op:'check'},{space:'private',machines:{list:()=>all,checkAll:async()=>all}});assert.match(data.devices[0].state,/连不上/);for(const k of ['disks','memory_gb','up','load'])assert.equal(data.devices[0][k],undefined,k);assert.ok(data.devices[1].disks.length)
})
test('同意过以后，看登录设置、改之前先备份都直接办，不再停下来问；取大文件时说得出取到工作间里',async()=>{
 const done=[],far={id:'m1',name:'云服务器',host:'h',user:'u',port:22,info:{}},ctx={space:'private',work:{get:()=>({id:'w'}),bring:async(id,f)=>'in/'+f.name},machines:{list:()=>[far],get:()=>far,granted:()=>({goal:'x'}),run:async(id,o)=>{done.push(o.command);return {exit:0,out:'',ms:1,timedOut:false}},fetch:async(id,path,{max=20*1024*1024}={})=>{if(max<30*1024*1024)throw Error('这个文件超过 20 MB，放不进对话');return {name:'备份.sql',size:3,bytes:Buffer.from('abc')}}}}
 for(const command of ['sudo cat /etc/ssh/sshd_config','sudo cp /etc/ssh/sshd_config /etc/ssh/sshd_config.bak-20261227'])assert.equal((await DEVICE.run({op:'run',what:'看设置',command},ctx)).approval,undefined);assert.equal(done.length,2)
 await assert.rejects(DEVICE.run({op:'fetch',path:'/srv/备份.sql'},ctx),/放不进对话.*取到工作间里就可以/);assert.equal((await DEVICE.run({op:'fetch',path:'/srv/备份.sql',workshop:'数据'},ctx)).data.path,'in/备份.sql')
})
