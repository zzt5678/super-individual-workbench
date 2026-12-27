// 台账口子 (docs/brain.md §14): programs of the workshop reading and writing the workbench through a small door of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs'
import {request} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore} from '../src/store.mjs'
import {createDoor} from '../src/brain/door.mjs'
const DAY='2026-12-27',now=()=>new Date(2026,11,27,10)
async function bench(t){
 const folder=mkdtempSync(join(tmpdir(),'door-')),store=openStore(folder),shops=new Map([['ws_a','王先生进度页'],['ws_b','扫码登记']])
 const door=createDoor({store,now,shop:()=>({get:(space,id)=>space==='private'&&shops.has(id)?{id,name:shops.get(id)}:null})})
 t.after(()=>{door.close();store.close();rmSync(folder,{recursive:true,force:true})})
 const put=(c,o={})=>store.apply('private',c,{on:DAY,actor:'owner',...o}).state,state=()=>store.get('private',DAY)
 put({type:'staff',name:'陈静',role:'设计师'})
 for(const name of ['云栖苑','东湖'])put({type:'project',name,category:'家装',phase:'',size:100,style:'',palette:'',brief:name+'合同价 468,000',next:'贴砖',owner:'self',art:0,client:name==='云栖苑'?'王先生':'李女士'})
 put({type:'c-ledger',name:'材料下单',fields:[{name:'品名',type:'text',required:true},{name:'项目',type:'project'},{name:'金额',type:'money'},{name:'到货日',type:'date'},{name:'状态',type:'select',options:['已下单','已到货']}]})
 const p=n=>state().projects.find(p=>p.name===n).id,l=()=>state().company.ledgers.find(l=>l.name==='材料下单')
 put({type:'c-entries',ledger:l().id,rows:[{品名:'地砖',项目:'云栖苑',金额:10080,状态:'已下单',备注:'供应商老赵给的底价'},{品名:'沙发',项目:'云栖苑',金额:18600,状态:'已下单'},{品名:'水槽',项目:'东湖',金额:900,状态:'已下单'}]})
 const open=(id,wants)=>{const o=door.resolve(state(),wants);door.grant('private',id,o);return o}
 const ask=async(id,path,{method='GET',body,head={},key}={})=>{const e=await door.env(id),r=await fetch(e.WORKBENCH_URL+encodeURI(path),{method,headers:{Authorization:'Bearer '+(key??e.WORKBENCH_KEY),...(body===undefined?{}:{'Content-Type':'application/json'}),...head},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()}}
 return {folder,store,door,shops,put,state,open,ask,p,l,entries:()=>state().company.entries.filter(e=>!e.archived)}
}
test('同意了哪几列、哪几条，程序就只看得到这些；台账一改，再问一次就跟着变',async t=>{
 const x=await bench(t),o=x.open('ws_a',[{name:'材料下单',columns:['品名','到货日','状态'],where:[{field:'项目',value:'云栖苑'}]},{name:'项目',columns:['名称','阶段','下一步'],where:[{field:'名称',value:'云栖苑'}]}])
 assert.match(x.door.tell(x.state(),o[0]),/「材料下单」：只看，只有这几列：品名、到货日、状态，只限项目 是 .*的，现在有 2 条/)
 const a=await x.ask('ws_a','/data/材料下单');assert.equal(a.status,200);assert.deepEqual(a.rows.map(r=>r.品名).sort(),['地砖','沙发']);assert.deepEqual(Object.keys(a.rows[0]).sort(),['id','到货日','品名','状态'].sort())
 assert.doesNotMatch(JSON.stringify(a),/10080|底价|水槽|东湖/)
 const again=await x.ask('ws_a','/data/材料下单');assert.equal(again.version,a.version)
 x.put({type:'c-entry',id:a.rows.find(r=>r.品名==='地砖').id,values:{状态:'已到货',到货日:'2026-12-26'}})
 const b=await x.ask('ws_a','/data/材料下单');assert.notEqual(b.version,a.version);assert.equal(b.rows.find(r=>r.品名==='地砖').到货日,'2026-12-26')
 assert.deepEqual((await x.ask('ws_a','/data/材料下单?状态=已到货')).rows.map(r=>r.品名),['地砖'])
 const p=await x.ask('ws_a','/data/项目');assert.equal(p.total,1);assert.equal(p.rows[0].下一步,'贴砖');assert.doesNotMatch(JSON.stringify(p),/468/)
 assert.equal((await x.ask('ws_a','/data/任务')).status,404);assert.equal((await x.ask('ws_a','/data/材料下单',{method:'POST',body:{品名:'门'}})).status,403)
 // What was opened, in words the assistant can build from.
 const g=x.door.guide('private','ws_a');assert.equal(g.open[0].may,'只看');assert.equal(g.open[0].example.id.length>3,true);assert.match(g.how.join(''),/WORKBENCH_KEY/);assert.doesNotMatch(JSON.stringify(g),new RegExp((await x.door.env('ws_a')).WORKBENCH_KEY))
})
test('项目说明常写着合同价：点名要才给，也写在确认单上',async t=>{
 const x=await bench(t),[o]=x.open('ws_a',[{name:'项目',columns:['名称','说明']}]);assert.match(x.door.tell(x.state(),o),/名称、说明/);assert.match(JSON.stringify(await x.ask('ws_a','/data/项目')),/468,000/)
 x.open('ws_b',[{name:'项目'}]);const all=await x.ask('ws_b','/data/项目');assert.equal('说明' in all.rows[0]||'动态' in all.rows[0],false)
 assert.throws(()=>x.door.resolve(x.state(),[{name:'工资单'}]),/没有找到台账「工资单」，现有：材料下单/);assert.throws(()=>x.door.resolve(x.state(),[{name:'材料下单',columns:['颜色']}]),/没有「颜色」/)
 assert.deepEqual(x.door.resolve(x.state(),[{name:'项目',where:[{field:'name',value:'云栖苑'}]}])[0].where.map(c=>c.field),['名称'],'说成 name 也认得')
})
test('程序能新记、改、收起来，每一笔都能单独撤回，也不挤掉老板自己的撤回',async t=>{
 const x=await bench(t);x.open('ws_b',[{name:'材料下单',write:true}]);const mine=x.state().undo.length
 const a=await x.ask('ws_b','/data/材料下单',{method:'POST',body:{rows:[{品名:'灯带',项目:'东湖',金额:320,备注:'扫码记的'}]}})
 assert.equal(a.written,1,JSON.stringify(a));assert.equal(a.rows[0].品名,'灯带');const id=a.rows[0].id
 const e=x.entries().find(e=>e.id===id);assert.equal(e.by,'程序「扫码登记」');assert.equal(x.state().changes[0].via,'程序「扫码登记」');assert.equal(x.state().undo.length,mine)
 const b=await x.ask('ws_b','/data/材料下单',{method:'POST',body:{rows:[{id,金额:350,状态:'已到货'}]}});assert.equal(b.rows[0].金额,350)
 const c=await x.ask('ws_b','/data/材料下单',{method:'DELETE',body:{rows:[{id}]}});assert.equal(c.status,200,JSON.stringify(c));assert.equal(x.entries().some(e=>e.id===id),false)
 // Newest first; an older one waits until the later ones are taken back.
 const w=x.door.writes('private','ws_b');assert.equal(w.length,3);assert.throws(()=>x.door.takeBack('private','ws_b',w[2].id),/后来/)
 x.door.takeBack('private','ws_b',w[0].id);assert.equal(x.entries().find(e=>e.id===id).values[x.l().fields[2].key],350)
 x.door.takeBack('private','ws_b',w[1].id);assert.equal(x.entries().find(e=>e.id===id).values[x.l().fields[2].key],320)
 x.door.takeBack('private','ws_b',w[2].id);assert.equal(x.entries().some(e=>e.id===id),false);assert.equal(x.door.writes('private','ws_b').every(w=>w.undone),true)
 assert.throws(()=>x.door.takeBack('private','ws_b',w[2].id),/已经撤回/);assert.throws(()=>x.door.takeBack('private','ws_a',w[2].id),/找不到/)
})
test('任务、日程、项目也能写：和助手记的一样认人、认日子',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'任务',write:true},{name:'日程',write:true},{name:'项目',write:true}])
 const a=await x.ask('ws_a','/data/任务',{method:'POST',body:{rows:[{标题:'王先生选了浅灰色柜门，跟工厂确认',谁办:'陈静',项目:'云栖苑',截止日:'明天'},{标题:'给王先生回电话'}]}});assert.equal(a.status,200,JSON.stringify(a))
 const l=(await x.ask('ws_a','/data/任务')).rows,one=l.find(r=>/柜门/.test(r.标题));assert.equal(one.谁办,'陈静');assert.equal(one.截止日,'2026-12-28');assert.equal(one.项目,'云栖苑');assert.equal(l.length,2)
 // The whole row sent back with one thing changed.
 const b=await x.ask('ws_a','/data/任务',{method:'POST',body:{rows:[{...one,状态:'办完'}]}});assert.equal(b.status,200,JSON.stringify(b));assert.equal((await x.ask('ws_a','/data/任务')).rows.find(r=>r.id===one.id).办完日期,DAY)
 const c=await x.ask('ws_a','/data/日程',{method:'POST',body:{标题:'王先生来看样板',日期:'2026-12-30',开始:'14:30',和谁:'王先生、陈静',项目:'云栖苑'}});assert.equal(c.status,200,JSON.stringify(c))
 const ev=(await x.ask('ws_a','/data/日程')).rows[0];assert.deepEqual([ev.日期,ev.开始,ev.和谁],['2026-12-30','14:30',['王先生','陈静']])
 assert.equal((await x.ask('ws_a','/data/日程',{method:'POST',body:{rows:[{id:ev.id,开始:'15:00'}]}})).rows[0].开始,'15:00')
 assert.equal((await x.ask('ws_a','/data/日程',{method:'DELETE',body:{rows:[{id:ev.id}]}})).status,200);assert.equal((await x.ask('ws_a','/data/日程')).rows.length,0)
 const d=await x.ask('ws_a','/data/项目',{method:'POST',body:{rows:[{id:x.p('云栖苑'),下一步:'铺木地板'}]}});assert.equal(d.status,200,JSON.stringify(d));assert.equal(x.state().projects.find(p=>p.name==='云栖苑').next,'铺木地板');assert.match(x.state().projects.find(p=>p.name==='云栖苑').brief,/468/)
 const w=x.door.writes('private','ws_a');x.door.takeBack('private','ws_a',w[0].id);assert.equal(x.state().projects.find(p=>p.name==='云栖苑').next,'贴砖')
 assert.match((await x.ask('ws_a','/data/任务',{method:'POST',body:{rows:[{标题:'量尺寸',谁办:'张三丰'}]}})).error,/张三丰/)
})
test('有一条不对，整次都不写',async t=>{
 const x=await bench(t);x.open('ws_b',[{name:'材料下单',write:true},{name:'任务',write:true}]);const n=x.entries().length,rev=x.state().rev
 for(const [path,rows,why] of [['材料下单',[{品名:'门',金额:100},{品名:'窗',金额:'很贵'}],/金额/],['材料下单',[{品名:'门'},{id:'没有这条',金额:1}],/第 2 条/],['材料下单',[{品名:'门',颜色:'红'}],/没有开放这几列：颜色/],['任务',[{标题:'甲'},{标题:'乙',谁办:'查无此人'}],/查无此人/]]){
  const r=await x.ask('ws_b','/data/'+path,{method:'POST',body:{rows}});assert.equal(r.status,400,JSON.stringify(r));assert.match(r.error,why)}
 assert.equal(x.entries().length,n);assert.equal(x.state().rev,rev);assert.equal(x.door.writes('private','ws_b').length,0)
 assert.match((await x.ask('ws_b','/data/材料下单',{method:'POST',body:{rows:[]}})).error,/没有写要记什么/)
 // Many at once, and many calls at once: no cap, and none gets lost.
 const many=await x.ask('ws_b','/data/材料下单',{method:'POST',body:{rows:Array.from({length:700},(_,i)=>({品名:'螺丝'+i,金额:i}))}});assert.equal(many.written,700,JSON.stringify(many).slice(0,200))
 const all=await Promise.all(Array.from({length:80},(_,i)=>x.ask('ws_b','/data/材料下单',{method:'POST',body:{品名:'并发'+i}})));assert.equal(all.filter(r=>r.written===1).length,80);assert.equal(x.entries().length,n+780)
})
test('限定了范围的：新记的自动归进去，写到外面去的不收',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'材料下单',write:true,columns:['品名','状态'],where:[{field:'项目',value:'云栖苑'}]}])
 const a=await x.ask('ws_a','/data/材料下单',{method:'POST',body:{品名:'木地板'}});assert.equal(a.status,200,JSON.stringify(a));assert.equal(x.entries().find(e=>e.id===a.rows[0].id).values[x.l().fields[1].key],x.p('云栖苑'))
 assert.match((await x.ask('ws_a','/data/材料下单',{method:'POST',body:{品名:'门',项目:'东湖'}})).error,/没有开放这几列：项目/)
 const other=x.entries().find(e=>Object.values(e.values).includes('水槽')).id;assert.match((await x.ask('ws_a','/data/材料下单',{method:'POST',body:{rows:[{id:other,状态:'已到货'}]}})).error,/不在同意的范围里/)
 x.open('ws_b',[{name:'材料下单',write:true,where:[{field:'状态',value:'已下单'}]}]);const id=(await x.ask('ws_b','/data/材料下单')).rows[0].id
 assert.match((await x.ask('ws_b','/data/材料下单',{method:'POST',body:{rows:[{id,状态:'已到货'}]}})).error,/不在同意的范围里/)
 // The column the limit rests on is gone: shut, not wide open.
 const f=x.l();for(const e of x.state().company.entries)if(e.values[f.fields[1].key])x.put({type:'c-entry',id:e.id,values:{项目:''}});x.put({type:'c-ledger',id:f.id,fields:[{name:'项目',remove:true}]});const r=await x.ask('ws_a','/data/材料下单');assert.equal(r.status,400,JSON.stringify(r).slice(0,200));assert.match(r.error,/重新同意/)
})
test('只认钥匙：网页、别的主机名、错钥匙都进不来；收回当场失效；钥匙不落盘',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'材料下单'}]);const e=await x.door.env('ws_a'),port=Number(new URL(e.WORKBENCH_URL).port)
 assert.equal((await x.ask('ws_a','/',{})).status,200);assert.equal((await x.ask('ws_a','/data/材料下单',{key:'x'.repeat(48)})).status,401)
 for(const head of [{Origin:'http://127.0.0.1:'+port},{Origin:'null'},{'Sec-Fetch-Site':'cross-site'},{Host:'evil.example:'+port}]){
  const s=await new Promise((ok,no)=>{const r=request({host:'127.0.0.1',port,path:'/data/'+encodeURIComponent('材料下单'),headers:{Authorization:'Bearer '+e.WORKBENCH_KEY,...head}},v=>{v.resume();ok(v.statusCode)});r.on('error',no);r.end()});assert.equal(s,403,JSON.stringify(head))}
 assert.equal((await fetch(e.WORKBENCH_URL+'/data/'+encodeURIComponent('材料下单'),{headers:{'x-workbench-key':e.WORKBENCH_KEY}})).status,200)
 x.store.db.exec('PRAGMA wal_checkpoint');for(const f of readdirSync(x.folder,{recursive:true})){const p=join(x.folder,String(f));if(statSync(p).isFile())assert.equal(readFileSync(p).includes(e.WORKBENCH_KEY),false,String(f))}
 assert.deepEqual(await x.door.env('ws_b'),{})   // nothing agreed, nothing handed out
 x.door.drop('ws_a');const r=await fetch(e.WORKBENCH_URL+'/',{headers:{Authorization:'Bearer '+e.WORKBENCH_KEY}});assert.equal(r.status,401);assert.match((await r.json()).error,/收回/)
 x.open('ws_a',[{name:'材料下单'}]);assert.notEqual((await x.door.env('ws_a')).WORKBENCH_KEY,e.WORKBENCH_KEY)
})
test('真有「备注」这一列的台账：写进这一列，不是写到旁边',async t=>{
 const x=await bench(t);x.put({type:'c-ledger',name:'预约登记',fields:[{name:'客人',type:'text',required:true},{name:'备注',type:'long'}]});x.open('ws_a',[{name:'预约登记',write:true}])
 const a=await x.ask('ws_a','/data/预约登记',{method:'POST',body:{客人:'周女士',备注:'靠窗的位子'}});assert.equal(a.status,200,JSON.stringify(a));assert.equal(a.rows[0].备注,'靠窗的位子')
 const l=x.state().company.ledgers.find(l=>l.name==='预约登记'),e=x.entries().find(e=>e.ledger===l.id);assert.equal(e.values[l.fields[1].key],'靠窗的位子');assert.equal(e.note,'')
})
test('同一本台账给两个客户各开一份；换掉原来同意的会先说清楚',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'材料下单',as:'王先生',where:[{field:'项目',value:'云栖苑'}]},{name:'材料下单',as:'李女士',where:[{field:'项目',value:'东湖'}]}])
 assert.equal((await x.ask('ws_a','/data/王先生')).total,2);assert.equal((await x.ask('ws_a','/data/李女士')).total,1)
 assert.throws(()=>x.door.resolve(x.state(),[{name:'材料下单'},{name:'材料下单',where:[{field:'项目',value:'东湖'}]}]),/另起名字/)
 x.open('ws_b',[{name:'材料下单',where:[{field:'项目',value:'云栖苑'}]}]);const next=x.door.resolve(x.state(),[{name:'材料下单',where:[{field:'项目',value:'东湖'}]}]);assert.match(x.door.replaced(x.state(),'ws_b',next).join(),/云栖苑.*会换成/)
})
test('程序能把活标成办完、交回、卡住，没有项目的派活也行；记的是程序，撤得回来',async t=>{
 const x=await bench(t);x.open('ws_b',[{name:'任务',write:true}])
 await x.ask('ws_b','/data/任务',{method:'POST',body:{标题:'量窗帘尺寸',谁办:'陈静'}});const one=async()=>(await x.ask('ws_b','/data/任务')).rows.find(r=>r.标题==='量窗帘尺寸'),id=(await one()).id,first=(await one()).状态
 for(const 状态 of ['卡住','交回','办完']){const r=await x.ask('ws_b','/data/任务',{method:'POST',body:{rows:[{id,状态}]}});assert.equal(r.status,200,状态+JSON.stringify(r))}
 assert.equal((await one()).办完日期,DAY);assert.equal(x.state().changes[0].via,'程序「扫码登记」')
 for(const w of x.door.writes('private','ws_b').slice(0,3))x.door.takeBack('private','ws_b',w.id);assert.equal((await one()).状态,first)
})
test('同名的两件都记得进；一模一样的日程，地点不同也算两条；改开始时间不动结束',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'任务',write:true},{name:'日程',write:true}])
 for(let i=0;i<2;i++){const r=await x.ask('ws_a','/data/任务',{method:'POST',body:{标题:'送样板',谁办:'陈静'}});assert.equal(r.status,200,JSON.stringify(r))}assert.equal((await x.ask('ws_a','/data/任务')).total,2)
 for(const 地点 of ['云栖苑','东湖']){const r=await x.ask('ws_a','/data/日程',{method:'POST',body:{标题:'量房',日期:'2026-12-30',开始:'10:00',结束:'11:00',地点}});assert.equal(r.status,200,JSON.stringify(r))}
 const l=(await x.ask('ws_a','/data/日程')).rows;assert.equal(l.length,2);const r=await x.ask('ws_a','/data/日程',{method:'POST',body:{rows:[{...l[0],开始:'10:30'}]}});assert.deepEqual([r.rows[0].开始,r.rows[0].结束],['10:30','11:00'])
})
test('看不到的项目和人，出错时也不说出来；范围里的日子跟着今天走，项目改名还认得',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'任务',write:true}])
 for(const row of [{标题:'甲',谁办:'查无此人'},{标题:'甲',项目:'没有这个'}]){const r=await x.ask('ws_a','/data/任务',{method:'POST',body:row});assert.equal(r.status,400);assert.doesNotMatch(r.error,/陈静|云栖苑|东湖|new_|outside/,r.error)}
 for(const [标题,截止日] of [['今天的','今天'],['明天的','明天']])await x.ask('ws_a','/data/任务',{method:'POST',body:{标题,截止日,项目:'云栖苑'}})
 x.open('ws_b',[{name:'任务',where:[{field:'截止日',value:'今天'}]}]);assert.deepEqual((await x.ask('ws_b','/data/任务')).rows.map(r=>r.标题),['今天的'])
 assert.throws(()=>x.door.resolve(x.state(),[{name:'任务',where:[{field:'截止日',value:'过阵子'}]}]),/看不出是哪一天/)
 x.open('ws_b',[{name:'任务',where:[{field:'项目',value:'云栖苑'}]}]);const p=x.state().projects.find(p=>p.name==='云栖苑');x.open('ws_a',[{name:'项目',write:true}]);const n=await x.ask('ws_a','/data/项目',{method:'POST',body:{rows:[{id:p.id,名称:'云栖苑一期'}]}});assert.equal(n.status,200,JSON.stringify(n));assert.equal((await x.ask('ws_b','/data/任务')).total,2)
})
test('一次改很多条是一步，撤回也是一步；很早写的也撤得回来',async t=>{
 const x=await bench(t);x.open('ws_b',[{name:'材料下单',write:true}]);const add=await x.ask('ws_b','/data/材料下单',{method:'POST',body:{rows:Array.from({length:600},(_,i)=>({品名:'瓷砖'+i,金额:i}))}});assert.equal(add.written,600)
 const n=x.state().changes.length,ids=add.rows.map(r=>r.id),r=await x.ask('ws_b','/data/材料下单',{method:'POST',body:{rows:ids.map((id,i)=>({id,金额:i+1000}))}});assert.equal(r.status,200,JSON.stringify(r).slice(0,200));assert.ok(x.state().changes.length-n<=2||x.state().changes.length===n)
 const w=x.door.writes('private','ws_b');assert.equal(w.length,2);x.door.takeBack('private','ws_b',w[0].id);assert.equal((await x.ask('ws_b','/data/材料下单')).rows.find(r=>r.id===ids[7]).金额,add.rows[7].金额)
 for(let i=0;i<120;i++)await x.ask('ws_b','/data/材料下单',{method:'POST',body:{品名:'单'+i}})
 const page=x.door.writes('private','ws_b'),older=x.door.writes('private','ws_b',100,page.at(-1).id);assert.equal(page.length,100);assert.equal(older.length,22);x.door.takeBack('private','ws_b',older[2].id)
})
test('老板同意过什么跟着这台电脑走：恢复旧备份，收回的不会又打开',async t=>{
 const x=await bench(t);const kind=n=>[...x.store.tables.values?.()||x.store.tables].find(v=>v.name===n)?.kind;assert.equal(kind('brain_doors'),'meta');assert.equal(kind('brain_door_writes'),'content')
})
// The real workshop engine: a program inside the walls gets the address and the key, and its output never shows the key.
test('真的工作间里：程序拿得到地址和钥匙，读得到、写得进；输出里看不到钥匙，带着钥匙的文件交不出来',process.platform==='darwin'?{}:{skip:'这一项针对 macOS 自带的隔离'},async t=>{
 const {createWorkshop}=await import('../src/brain/workshop.mjs'),x=await bench(t),home=mkdtempSync(join(tmpdir(),'door-home-'));let w
 const door=createDoor({store:x.store,now,shop:()=>w});w=createWorkshop({store:x.store,home,log:null,options:{door}});t.after(async()=>{door.close();await w.close();rmSync(home,{recursive:true,force:true})})
 const s=w.open('private',{name:'进度页',goal:'试一试'}),curl='curl -s -H "Authorization: Bearer $WORKBENCH_KEY" ',at=encodeURIComponent('材料下单')
 assert.match((await w.run('private',s.id,{command:'echo "[$WORKBENCH_URL]"'})).out,/^\[\]/)   // nothing agreed yet
 door.grant('private',s.id,door.resolve(x.state(),[{name:'材料下单',write:true}]))
 const r=await w.run('private',s.id,{command:curl+'"$WORKBENCH_URL/data/'+at+'"; '+curl+'-X POST -d \'{"品名":"踢脚线"}\' "$WORKBENCH_URL/data/'+at+'"; echo; echo "钥匙是 $WORKBENCH_KEY"; echo "$WORKBENCH_KEY" > key.txt'})
 assert.match(r.out,/地砖/);assert.match(r.out,/"written":1/);assert.match(r.out,/钥匙是 （密钥 WORKBENCH_KEY）/);assert.doesNotMatch(r.out,new RegExp((await door.env(s.id)).WORKBENCH_KEY));assert.equal(x.entries().some(e=>Object.values(e.values).includes('踢脚线')),true)
 const file=readFileSync(join(s.dir,'key.txt'),'utf8');assert.notEqual(w.redact('private',s.id,file),file)   // that is what stops a file from being handed over (agent.mjs)
 await w.archive('private',s.id);assert.deepEqual(await door.env(s.id),{})
})
test('日程没关联项目，地点或标题里写着就算它的；提到两个项目的不猜',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'日程',write:true}])
 for(const [标题,地点] of [['软装进场','云栖苑'],['云栖苑和东湖一起验收',''],['部门例会','公司']])await x.ask('ws_a','/data/日程',{method:'POST',body:{标题,日期:'2026-12-30',开始:'09:00',结束:'10:00',地点}})
 x.open('ws_b',[{name:'日程',where:[{field:'项目',value:'云栖苑'}]}]);assert.deepEqual((await x.ask('ws_b','/data/日程')).rows.map(r=>r.标题),['软装进场'])
})
test('台账在程序里另起了名字，照原名来取也给',async t=>{
 const x=await bench(t);x.open('ws_a',[{name:'项目',as:'projects'}]);assert.equal((await x.ask('ws_a','/data/projects')).status,200);const r=await x.ask('ws_a','/data/项目');assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.total,2)
})
