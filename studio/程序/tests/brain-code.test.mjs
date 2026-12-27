// A script that uses the workbench (run_code), and changing real files (edit_file), over the real store. The runtime
// around them is a small stand-in for agent.mjs; the last tests go through the real server with a scripted model.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {openStore} from '../src/store.mjs'
import {stepOf} from '../src/domain.mjs'
import {readDocument,writeDocx,writeXlsx} from '../src/office.mjs'
import {readCells} from '../src/sheets.mjs'
import {calculate} from '../src/brain/calc.mjs'
import {effectOf,runTool,toolList} from '../src/brain/tools.mjs'
import {app} from '../src/server.mjs'
import {fakeModel} from './fake-model.mjs'
import {quotation} from './quotation.mjs'
const DAY='2026-12-26'
function office(t,{space='demo',thread='th_1',group=true,extra={}}={}){
 const dir=mkdtempSync(join(tmpdir(),'code-')),store=openStore(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})})
 const arts=[],files=[]
 const ctx=(o={})=>{
  let c=null
  const v={space,thread,day:DAY,now:Date.parse(DAY+'T10:00:00+08:00'),zone:'Asia/Shanghai',approved:false,guard:'',bossText:'',get state(){return c||=store.get(space,DAY)},
   write(command,{ref='',text=''}={}){const r=store.apply(space,command,{on:DAY,actor:'agent:内置助手',via:'助手'}),ch=r.state.changes[0];c=r.state;return {id:ch.id,state:r.state,change:ch,receipt:{id:ch.id,text:text||ch.msg,ref:(typeof ref==='function'?ref(ch.id,r.state):ref)||'',undo:r.state.undo.some(u=>u.id===ch.id)}}},
   files:{list:()=>files.map(({sheets,text,blob,...f})=>f),get:id=>files.find(f=>f.id===id)||null},readDocument:async(n,b)=>readDocument(n,b),
   papers:{list:()=>arts.map(a=>({id:a.id,kind:a.kind,title:a.title})),get:id=>arts.find(a=>a.id===id)||null},
   artifact(v){const a={id:'art'+(arts.length+1),...v};arts.push(a);return {id:a.id,kind:a.kind,title:a.title}},
   fileArtifact(f){send(f.name,f.bytes);return {id:'fa'+files.length,kind:'file',title:f.name}},
   notes:{list:()=>[],search:()=>[]},history:()=>[],docs:{search:()=>[],get:()=>null},chats:{search:()=>[]},packs:{active:()=>({playbooks:[]})},calculate,delegate:async()=>({text:'x',receipts:[]}),...extra,...o}
  // What agent.mjs has to offer for one 撤回 of a whole script.
  if(group)v.group=({before,n,text})=>{
   const s=store.get(space,DAY);if(n<2||s.rev-before.rev!==n)return null
   const e=stepOf(before,s,{type:'script',on:DAY,id:s.changes[0].id,label:text.slice(0,300)});if(!e)return null
   const next={...s,rev:s.rev+1,undo:[e,...(before.undo||[])].slice(0,20)};store.commit(space,s,next,{actor:'agent:内置助手',via:'助手',command:{type:'script',n}});c=null
   return {id:e.id,text,ref:'',undo:true}
  }
  return v
 }
 const send=(name,bytes)=>{const d=readDocument(name,bytes);files.push({id:'f'+(files.length+1),name,kind:d.kind,text:d.text||'',sheets:d.sheets,blob:bytes})}
 const run=(name,args,o)=>runTool(name,args,ctx(o))
 const code=async(code,args={},o)=>{const r=await run('run_code',{code,...args},o);assert.ok(r.ok,'没成：'+r.error);assert.equal(r.fault,undefined,String(r.fault?.stack));return r}
 const bad=async(name,args,re,o)=>{const r=await run(name,args,o);assert.equal(r.ok,false,'本该拒绝：'+JSON.stringify(r.data));assert.equal(r.fault,undefined,String(r.fault?.stack));assert.match(r.error,/^[\u4e00-\u9fff「]/);assert.match(r.error,re);return r}
 return {store,ctx,run,code,bad,send,arts,files,get state(){return store.get(space,DAY)}}
}
const facts=s=>JSON.stringify([s.projects.map(({updated,...p})=>p),s.tasks,s.company,s.office?.jots||[],s.dispatch?.work||[]])
const OWED=`const l=await desk.ledger('应收款',{收付状态:'未收'})\n`
test('脚本里查：台账全部行带编号，搜、打开、工作、日程、文件一次用完',async t=>{
 const w=office(t);w.send('报价.xlsx',quotation())
 const r=await w.code(`const l=await desk.ledger('应收款',{where:[{field:'收付状态',op:'!=',value:'已收'}],sort:'金额',desc:true})
const one=await desk.open(l[0].ref),hits=await desk.find('原木公寓'),work=await desk.work({status:'open'}),days=await desk.agenda({from:'2026-12-20',to:'2027-01-10'})
const rows=await desk.file('报价.xlsx'),both=await desk.file('报价',{sheet:'*'}),cells=await desk.cells('报价.xlsx',{sheet:'报价'})
;({n:l.length,first:l[0].金额,ref:l[0].ref,one:!!one,hits:hits.length,work:work.length,days:days.length,sum:sum(l,'金额'),sheets:Object.keys(both),rows:Array.isArray(rows),f7:cells.find(c=>c.at==='F7')})`)
 const v=r.data.result;assert.equal(v.n,3);assert.equal(v.first,61760);assert.match(v.ref,/^entry:/);assert.equal(v.sum,104650);assert.ok(v.one&&v.hits&&v.work&&v.days&&v.rows);assert.deepEqual(v.sheets,['报价','单价表']);assert.equal(v.f7.value,21600);assert.equal(v.f7.formula,'=SUM(F3:F6)')
 assert.equal(r.effect,'read');assert.equal(r.receipts.length,0);assert.match(r.data.used.join('；'),/台账「应收款」3 条.*「报价.xlsx」/)
})
test('一段脚本里写很多处：每一步走原来的检查，一条回执，一次撤回全部收回',async t=>{
 const w=office(t),before=facts(w.state)
 const r=await w.code(OWED+`for(const x of l)await desk.tool('add_work',{items:[{title:'催'+x.项目+x.款项,due:'2026-12-30'}]})\nawait desk.save_entries({ledger:'应收款',rows:[{项目:'原木公寓',款项:'补差',金额:'1,200',收付状态:'未收'}]})\nl.length`,{what:'给没收的款各记一件催款'})
 assert.equal(r.effect,'write');assert.equal(r.data.result,2);assert.equal(r.receipts.length,1);assert.match(r.receipts[0].text,/^给没收的款各记一件催款，一共 3 处：/);assert.equal(r.receipts[0].undo,true);assert.equal(r.data.done.length,3);assert.notEqual(facts(w.state),before)
 assert.equal(w.state.undo.length,1);const u=await w.run('undo',{});assert.ok(u.ok,u.error);assert.equal(facts(w.state),before)
})
test('写三十处也是一步撤回；没有这个接口时每一步自己能撤',async t=>{
 const w=office(t),before=facts(w.state),many=`for(let i=1;i<=30;i++)await desk.tool('add_work',{items:[{title:'第'+i+'件事情'}]})\n'好'`
 const r=await w.code(many);assert.equal(r.receipts.length,1);assert.match(r.receipts[0].text,/一共 30 处/);assert.ok((await w.run('undo',{})).ok);assert.equal(facts(w.state),before)
 const v=office(t,{group:false}),q=await v.code(`await desk.tool('add_work',{items:[{title:'甲'}]});await desk.tool('add_work',{items:[{title:'乙'}]});1`);assert.equal(q.receipts.length,2);assert.ok(q.receipts.every(x=>x.undo));assert.ok((await v.run('undo',{})).ok);assert.ok((await v.run('undo',{})).ok)
})
test('半路出错：说明第几行、已经写了什么；一处没写就直接报错',async t=>{
 const w=office(t),r=await w.code(`await desk.tool('add_work',{items:[{title:'打电话'}]})\nconst x=await desk.ledger('没有的台账')\nx.length`)
 assert.match(r.data.not_finished,/没有的台账.*第 2 行.*前面写好的都还在，不要重做/);assert.match(r.data.done[0],/打电话/);assert.equal(r.receipts.length,1);assert.equal(r.bad,true)
 await w.bad('run_code',{code:`const a=1\nawait desk.open('task:zzz')`},/第 2 行/);await w.bad('run_code',{code:'desk.nothing()'},/没有 desk\.nothing，能用的有/)
 // A mistake that the script swallowed is still reported.
 const s=await w.code(`try{await desk.open('task:zzz')}catch{}\n'完'`);assert.match(s.data.failed[0],/^第 1 行/)
})
test('要老板点头的收进一张确认单：没点之前什么都没变，点了才照单办，内容变过就不办',async t=>{
 const w=office(t),before=facts(w.state),args={code:`for(const n of ['合同','证照'])await desk.tool('save_ledger',{action:'delete',name:n})\n'交上去了'`}
 const r=await w.run('run_code',args);assert.ok(r.ok,r.error);if(!r.approval)assert.fail(JSON.stringify(r));assert.match(r.approval.title,/2 件事要你点头/);assert.ok(r.approval.lines.some(l=>/合同/.test(l)));assert.match(r.data.waiting,/还没有办/);assert.equal(r.receipts.length,0);assert.equal(facts(w.state),before)
 const no=await w.run('run_code',{code:'1'},{approved:true,guard:'乱写'});assert.equal(no.ok,false)
 const yes=await w.run('run_code',args,{approved:true,guard:r.approval.guard});assert.ok(yes.ok,yes.error);assert.deepEqual(w.state.company.ledgers.map(l=>l.name).filter(n=>['合同','证照'].includes(n)),[]);assert.ok(yes.receipts.length)
 const v=office(t),c=await v.run('run_code',args);await v.run('save_entries',{ledger:'证照',rows:[{名称:'新证',到期日:'2027-05-01'}]})
 const half=await v.run('run_code',args,{approved:true,guard:c.approval.guard});assert.ok(half.ok);assert.ok(half.receipts.some(x=>/没有办/.test(x.text)));assert.ok(v.state.company.ledgers.some(l=>l.name==='证照'));assert.ok(!v.state.company.ledgers.some(l=>l.name==='合同'))
})
test('规矩不变：只能查的脚本写不了，不给用的工具用不了，岗位助手只能用给它的，外面的 AI 不能借它上网',async t=>{
 const w=office(t),looks={code:`const d=globalThis['desk'];await d.save('x',[{a:1}])`};assert.equal(effectOf('run_code',looks),'read');await w.bad('run_code',looks,/只能查，不能写/);assert.equal(w.arts.length,0)
 assert.equal(effectOf('run_code',{code:'const d=desk;d.save("x","y")'}),'write');assert.equal(effectOf('run_code',{code:'await desk.ledger("应收款")'}),'read')
 for(const n of ['ask','delegate','run_code','calculate','run_command','workshop','device'])await w.bad('run_code',{code:`await desk.tool('${n}',{})`},/脚本里不能用/)
 const agent={tools:['calculate','query_ledger']};assert.deepEqual(toolList({agent}).map(x=>x.function.name).sort(),['find','open_record','query_ledger','run_code']);await w.bad('run_code',{code:`await desk.tool('add_work',{items:[{title:'x'}]})`},/没有「add_work」这个工具/,{agent});await w.bad('run_code',{code:`await desk.save('x',[{a:1}])`},/没有「write_document」/,{agent})
 const f=office(t,{thread:'gw_abc'});for(const n of ['web_search','read_webpage'])await f.bad('run_code',{code:`await desk.tool('${n}',{})`},/脚本里不能用/);await f.bad('run_code',{code:`await desk.tool('routine',{action:'add',name:'x',prompt:'y',when:{at:'08:00'}})`},/老板点头/)
})
test('旧名字还能用；存表、存文字、存几张表；长结果不截成半截',async t=>{
 const w=office(t);assert.equal((await w.run('calculate',{code:'1+1'})).data.result,2)
 const r=await w.code(`const a=await desk.save('明细',[{品名:'灶',单价:100,数量:2,金额:'=C2*B2'},{品名:'合计',金额:'=SUM([金额])'}])\nawait desk.save('说明','# 标题\\n\\n正文')\nawait desk.save('两张',{厨房:[{品名:'灶',金额:5}],汇总:[{项:'合计',数:'=厨房!B2*2'}]})\na.saved`)
 assert.equal(r.artifacts.length,3);assert.equal(r.data.result,'明细');const [one,,two]=w.arts;assert.equal(one.data.sheets[0].rows[1][3],200);assert.equal(two.data.sheets[1].rows[0][1],10);const c=readCells(writeXlsx({sheets:two.data.sheets}),{sheet:'汇总'}).rows.at(-1).cells;assert.equal(c[1].formula,'=厨房!B2*2')
 const long=await w.run('run_code',{code:`Array.from({length:20000},(_,i)=>({i,t:'一二三四五六七八九十'}))`},{room:240000});assert.match(long.data.result.more,/还有 \d+ 条/);assert.ok(long.data.result.rows.length>500)
})
test('写表：公式算好、有错说出来；台账里等号开头的字还是字',async t=>{
 const w=office(t),r=await w.run('write_document',{title:'报价',columns:['品名','数量','单价','金额','占比'],rows:[['灶',2,1200,'=[数量]*[单价]','=D2/D4'],['水槽',1,800,'=[数量]*[单价]','=D3/D4'],['合计','','','=SUM([金额])','']],reader:'自己'})
 assert.ok(r.ok,r.error);const s=w.arts[0].data.sheets[0];assert.deepEqual(s.columns.map(c=>c.type),['text','number','money','money','percent']);assert.equal(s.rows[2][3],3200);assert.equal(r.data.worked_out[0].last_row[3],3200)
 const e=await w.run('write_document',{title:'错的',columns:['a','b'],rows:[[0,'=1/A2']],reader:'自己'});assert.match(e.data.wrong[0],/#DIV\/0!/)
 // A paper made here can be changed like a file, and read by its name.
 const v=await w.run('edit_file',{file:'报价',edits:[{row:'水槽',column:'数量',value:3}]});assert.ok(v.ok,v.error);assert.match(v.data.totals.join(),/合计.*3,?200.*→.*4,?800/);assert.equal(w.files[0].name,'报价 v2.xlsx')
 const back=await w.run('read_file',{file:'报价'});assert.ok(back.ok,back.error)
})
test('脚本读到的数不重不漏：中间的小计说出来，台账自己的「备注」「了结」两列不被盖掉',async t=>{
 const w=office(t);w.send('应付.xlsx',writeXlsx({sheets:[{name:'应付',columns:['编号','供应商','金额'],rows:[['001','甲',12000],['002','乙',8600],['小 计','',20600],['003','甲',3500],['小计','',3500],['合计','',24100]]}]}))
 const r=await w.code(`sum(data.filter(x=>x.供应商),'金额')`,{file:'应付.xlsx'});assert.equal(r.data.result,24100);assert.match(r.data.used[0],/有 2 行是小计或合计（小 计、小计），钱在别的行里已经算过.*「编号」/)
 assert.match((await w.code(`(await desk.file('应付.xlsx')).length`)).data.used[0],/有 2 行是小计或合计/)
 w.send('没有小计.xlsx',writeXlsx({sheets:[{name:'表',columns:['品名','金额'],rows:[['灶',1],['机',2],['合计',3]]}]}));assert.doesNotMatch((await w.code('data.length',{file:'没有小计.xlsx'})).data.used[0],/小计或合计/)
 assert.ok((await w.run('save_ledger',{name:'供货单',columns:[{name:'品名',type:'text'},{name:'备注',type:'text'},{name:'了结',type:'text'}]})).ok);assert.ok((await w.run('save_entries',{ledger:'供货单',rows:[{品名:'水槽',备注:'要带龙头',了结:'三月'}]})).ok)
 const l=(await w.code(`(await desk.ledger('供货单'))[0]`)).data.result;assert.deepEqual([l.品名,l.备注,l.了结],['水槽','要带龙头','三月'])
})
test('写表：款号、账号、天数、笔数不当成钱',async t=>{
 const w=office(t),r=await w.run('write_document',{title:'款式',reader:'自己',columns:['款号','收款账号','付款天数','费用笔数','单价','本月收入'],rows:[[1001,62220001,30,5,80.5,900]]});assert.ok(r.ok,r.error)
 assert.deepEqual(w.arts.at(-1).data.columns.map(c=>c.type),['number','number','number','number','money','money'])
})
test('把这份报价里的一体灶换成分体灶，合计跟着变，另存一份 v2；再改一次是 v3，原件不动',async t=>{
 const w=office(t),was=quotation();w.send('厨房报价.xlsx',was)
 const see=await w.run('read_file',{file:'厨房报价.xlsx',formulas:true});assert.ok(see.data.rows.some(l=>/^第 3 行 .*B 一体灶.*F 8600 ←=D3\*E3/.test(l)),see.data.rows.join('\n'))
 const r=await w.run('edit_file',{file:'厨房报价.xlsx',edits:[{do:'replace',old:'一体灶',new:'分体灶'},{row:'分体灶',column:'单价',value:4300}]});assert.ok(r.ok,r.error+' '+r.fault?.stack)
 assert.equal(r.data.file,'厨房报价 v2.xlsx');assert.equal(r.artifacts.length,1);assert.match(r.data.totals.join('；'),/F10（合计.*25628\.4.*→ 20526\.45/);assert.ok(w.files[0].blob.equals(was));assert.match(r.brief,/合计.*→/)
 const n=await w.run('edit_file',{file:'厨房报价 v2.xlsx',edits:{row:'水槽',column:'数量',value:2}});assert.equal(n.data.file,'厨房报价 v3.xlsx');await w.bad('edit_file',{file:'厨房报价',edits:[{row:'灶',column:'单价',value:1}]},/./)
 w.send('价目.csv',Buffer.from('品名,单价\n灶,1\n'));await w.bad('edit_file',{file:'价目.csv',edits:[{cells:{A1:1}}]},/不是 Excel/)
 // The same inside a script: every quotation of the conversation at once.
 const s=await w.code(`const r=await desk.edit('厨房报价.xlsx',{row:'一体灶',column:'单价',value:5000},{save_as:'厨房报价 老客户'})\nr.file`);assert.equal(s.data.result,'厨房报价 老客户.xlsx');assert.equal(s.effect,'write')
})
test('Word 也在原件上改：以前写的文档、资料文件夹里的原件；拿不到原件就说怎么办',async t=>{
 const docs={search:()=>[],get:id=>id==='d1'?{id:'d1',name:'合同.docx',kind:'doc',text:'甲方：____'}:id==='d2'?{id:'d2',name:'旧合同.docx',kind:'doc',text:'x'}:null},w=office(t,{extra:{docs,firm:'示例公司',skills:{original:async(space,id)=>id==='d1'?writeDocx({title:'合同',markdown:'甲方：____\n\n一体灶一台'}):null}}})
 const r=await w.run('edit_file',{file:'doc:d1',edits:[{do:'fill',values:{甲方:'禾木设计'}},{old:'一体灶',new:'分体灶'}]});assert.ok(r.ok,r.error+' '+r.fault?.stack);assert.equal(r.data.file,'合同 v2.docx');assert.match(w.files[0].text,/甲方：禾木设计[^]*分体灶一台/);assert.match(r.data.changed.join('；'),/____ → .*禾木设计/)
 await w.bad('edit_file',{file:'doc:d2',edits:[{old:'x',new:'y'}]},/拖进对话/)
 await w.run('write_document',{title:'通知',markdown:'# 通知\n\n周三开会',reader:'内部'});const n=await w.run('edit_file',{file:'通知',edits:[{old:'周三',new:'周四'}]});assert.ok(n.ok,n.error);assert.equal(n.data.file,'通知 v2.docx');assert.match(w.files[1].text,/周四开会/)
})
test('给外面的人的文件，改完先核对；被退回来的不算交出去',async t=>{
 const seen=[],w=office(t,{extra:{look:async v=>{seen.push(v);return {hold:'〔还没交〕',brief:'退回来改'}}}});w.send('报价.xlsx',quotation());const e={file:'报价.xlsx',edits:[{row:'水槽',column:'数量',value:2}]}
 const r=await w.run('edit_file',{...e,to:'禾香楼'});assert.equal(r.data,'〔还没交〕');assert.equal(r.artifacts.length,0);assert.equal(w.files.length,1);assert.match(seen[0].text,/水槽/);assert.equal(seen[0].to,'禾香楼')
 assert.equal((await w.run('edit_file',e)).artifacts.length,1);assert.equal(seen.length,1)
})
test('两万行的表：改一格、插一行都在几秒内',async t=>{
 const w=office(t),N=20000,rows=Array.from({length:N},(_,i)=>['货'+i,i%7+1,10]),formulas={};for(let i=0;i<N;i++){rows[i].push(rows[i][1]*10);formulas['D'+(i+2)]='B'+(i+2)+'*C'+(i+2)}rows.push(['合计','','',0]);formulas['D'+(N+2)]='SUM(D2:D'+(N+1)+')'
 w.send('大表.xlsx',writeXlsx({sheets:[{name:'大',columns:['品名','数量','单价','金额'],rows,formulas}]}));const t0=Date.now(),r=await w.run('edit_file',{file:'大表.xlsx',edits:[{row:'货500',column:'数量',value:9},{do:'insert_row',after:'货500',values:{品名:'新货',数量:1,单价:5}}]});assert.ok(r.ok,r.error);assert.ok(Date.now()-t0<20000,'用了 '+(Date.now()-t0)+' 毫秒');assert.match(r.data.changed.join('；'),/D502（货500 · 金额）：40 → 90/)
})
// ---------- through the server ----------
test('从对话走一遍：老板发报价，说一句话，下载到的 v2 合计是新的',async t=>{
 const calls=[{text:'',calls:[{name:'read_file',args:{file:'报价.xlsx',formulas:true}}]},{text:'',calls:[{name:'edit_file',args:{file:'报价.xlsx',edits:[{do:'replace',old:'一体灶',new:'分体灶'},{row:'分体灶',column:'单价',value:4300}]}}]},{text:'',calls:[{name:'edit_file',args:{file:'报价 v2.xlsx',edits:[{do:'replace',old:'分体灶',new:'分体灶台'}]}}]},'换好了，合计从 25628.4 变成 20526.45。']
 const fake=await fakeModel(calls),folder=mkdtempSync(join(tmpdir(),'code-api-')),key='k'.repeat(32),server=app({folder,key,maintenance:false,home:folder,brainOptions:{env:{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1}}}})
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>{server.close(r);server.closeIdleConnections()});await wait(20);await fake.close();rmSync(folder,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/brain',head={Authorization:'Bearer '+key,'X-Studio-Space':'private'}
 const f=await(await fetch(base+'/files',{method:'POST',headers:{...head,'X-File-Name':encodeURIComponent('报价.xlsx')},body:quotation()})).json();assert.ok(f.id,JSON.stringify(f))
 const r=await fetch(base+'/send',{method:'POST',headers:{...head,'Content-Type':'application/json'},body:JSON.stringify({id:'turn_000001',thread:'thread_0001',text:'把这份报价里的一体灶换成分体灶，4300 一台，合计跟着变，另存一份 v2',files:[f.id]})}),ev=(await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6))),turn=ev.at(-1).turn
 const made=turn.items.find(x=>x.k==='artifact');assert.equal(made?.title,'报价 v2.xlsx',JSON.stringify(turn.items))
 const all=turn.items.filter(x=>x.k==='artifact');assert.deepEqual(all.map(x=>!!x.old),[true,false],'同一次里改了两版，只留最后一版给老板')
 const got=Buffer.from(await(await fetch(base+'/artifacts/'+made.id+'/download',{headers:head})).arrayBuffer()),c=Object.fromEntries(readCells(got,{sheet:'报价'}).rows.flatMap(r=>r.cells.map(c=>[c.at,c.value])));assert.equal(c.B3,'分体灶');assert.equal(c.F10,20526.45)
 assert.match(JSON.stringify(fake.seen[2].body.messages.at(-1)),/25628\.4 → 20526\.45/)
})
test('从对话走一遍：旧名字叫的脚本写了十二件事，对话里一条回执，页面上点一次撤回全部收回',async t=>{
 const code="for(let i=1;i<=12;i++)await desk.tool('add_work',{items:[{title:'盘点货架 '+i}]});({done:12})"
 const fake=await fakeModel([{text:'',calls:[{name:'calculate',args:{code}}]},'十二件都记下了。']),folder=mkdtempSync(join(tmpdir(),'code-undo-')),key='k'.repeat(32),server=app({folder,key,maintenance:false,home:folder,brainOptions:{env:{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1}}}})
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>{server.close(r);server.closeIdleConnections()});await wait(20);await fake.close();rmSync(folder,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/brain',head={Authorization:'Bearer '+key,'X-Studio-Space':'private','Content-Type':'application/json'}
 const r=await fetch(base+'/send',{method:'POST',headers:head,body:JSON.stringify({id:'turn_000001',thread:'thread_0001',text:'把一到十二号货架的盘点都记成待办'})}),turn=(await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6))).at(-1).turn
 const notes=turn.items.filter(x=>x.k==='receipt');assert.equal(notes.length,1,JSON.stringify(turn.items));assert.equal(notes[0].undo,true)
 const count=()=>fetch(base.replace('/brain','/state'),{headers:head}).then(async r=>{const v=await r.json(),{changes,undo,...rest}=v.state||v;return (JSON.stringify(rest).match(/盘点货架 \d+/g)||[]).length})
 const had=await count(),u=await fetch(base+'/undo',{method:'POST',headers:head,body:JSON.stringify({id:notes[0].id})});assert.equal(u.status,200,await u.clone().text());assert.ok(had>=12,String(had));assert.equal(await count(),0)
})
test('查到的一批，按工具里的叫法取也取得到',async t=>{
 const w=office(t),r=await w.code(`const f=await desk.find('原木公寓'),l=await desk.ledger('应收款')\n;({same:f.hits.length===f.length&&f.length>0,rows:l.rows.length===l.length,plain:Object.keys(f).includes('hits')})`)
 assert.deepEqual(r.data.result,{same:true,rows:true,plain:false})
})
test('不写关键词、只说文件，就列出这次对话里有哪些文件',async t=>{
 const w=office(t),r=await w.code(`const l=await desk.find('',{in:['文件']})\n;({list:Array.isArray(l)})`);assert.ok(!r.failed,JSON.stringify(r));assert.equal(r.data.result.list,true)
 const p=await w.code(`const l=await desk.find('',{in:['项目']}),n=await desk.find('',{in:['待办'],limit:50})\n;({names:l.map(x=>x.title),kinds:[...new Set(l.map(x=>x.kind))],n:n.length})`);assert.ok(!p.failed,JSON.stringify(p));assert.deepEqual(p.data.result.kinds,['项目']);assert(p.data.result.names.some(n=>/原木公寓/.test(n)));assert(p.data.used.some(x=>/看有哪些项目/.test(x)))
})
test('不写名字就列出有哪些台账，不当成错',async t=>{
 const w=office(t),r=await w.code(`const l=await desk.ledger()\nl`);assert.ok(!r.failed,JSON.stringify(r));const text=JSON.stringify(r);assert.match(text,/应收款/);assert.match(text,/收付状态/)
})
