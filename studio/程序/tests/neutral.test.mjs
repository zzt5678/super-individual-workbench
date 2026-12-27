// 不同行业看到的都是自己的话：the phases of a company's projects, what only a design firm is asked, and every page and
// dialog a food wholesaler can open.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore} from '../src/store.mjs'
import {createPacks,FORMAT} from '../src/brain/packs.mjs'
import {TOOLS,runTool} from '../src/brain/tools.mjs'
import {listTools,runTool as ask} from '../src/gateway.mjs'
import {ChatParse} from '../src/chat-parse.mjs'
import {deskLine,deskSay} from '../src/ui-core.mjs'
import {assetKind,change,demoData,designFirm,emptyState,inboxCheck,phasesOf} from '../src/domain.mjs'
import {Delta} from '../src/delta.mjs'
import {auditState} from '../src/verify.mjs'
import {openPages,readable} from './page-fixture.mjs'
const day='2026-03-05',usual=['待开始','进行中','等确认','收尾'],studio=['需求沟通','概念设计','设计深化','施工落地','软装进场','竣工验收']
const step=(s,c,id)=>change(s,c,day,id)
const said=(s,industry,id='say')=>step(s,{type:'c-profile',set:{industry}},id)
const project=(s,o={},id='pj')=>step(s,{type:'project',name:'春季补货',category:'其他',brief:'',owner:'self',next:'',art:0,...o},id)
const bare=(name,phase,o={})=>({id:name,name,type:'其他',phase,size:null,style:'',palette:'',brief:'',summary:'',owner:'self',next:'',refs:[],closed:'',created:day,updated:day,art:0,...o})
function setup(t){
 const folder=mkdtempSync(join(tmpdir(),'neutral-')),store=openStore(folder),packs=createPacks({store,log:{error(){},warn(){},info(){}}})
 t.after(()=>{store.close();rmSync(folder,{recursive:true,force:true})})
 return {store,packs,get:()=>store.get('private',day),act:command=>store.apply('private',command,{on:day,actor:'owner'}).state}
}
const florist=(rev,phases)=>({format:FORMAT,id:'florist',name:'花店',rev,industries:['花店'],about:'',vocab:phases?{phases}:{},persona:'做鲜花生意。',profileQuestions:[],agents:[],routines:[],playbooks:[],starters:[],evals:[],lessons:[],
 ledgers:[{slug:'florist-stock',name:'鲜花库存',icon:'',about:'',fields:[{key:'name',name:'品种',type:'text'}]}]})

// ---------- phases ----------
test('没说做什么的公司用中性的阶段，新项目从第一个开始',()=>{
 const s=emptyState();assert.deepEqual(phasesOf(s),usual);assert.equal(designFirm(s),false)
 for(const c of [{type:'project',name:'春季补货',category:'其他',brief:'',owner:'self',next:'',art:0},{type:'o-project',name:'春季补货'}])assert.equal(step(s,c,c.type).projects[0].phase,'待开始')
 // The caller gets its own copy: nothing on a page can change the company's list by accident.
 phasesOf(s).push('x');assert.deepEqual(phasesOf(s),usual)
})
test('装入行业包就有这一行的阶段，每个行业包都带着自己的',t=>{
 for(const id of ['decor','factory','food','retail','school','service','startup','trade']){
  const {packs,get,act}=setup(t);packs.install('private',id,{on:day});const s=get()
  assert.equal(s.company.phasesPack,id);assert.deepEqual(phasesOf(s),packs.get(id).vocab.phases);assert.ok(phasesOf(s).length>=2&&phasesOf(s).length<=12)
  assert.equal(designFirm(s),id==='decor',id);assert.equal(act({type:'o-project',name:'头一单'}).projects[0].phase,phasesOf(s)[0]);assert.doesNotThrow(()=>auditState(get(),new Set()))
 }
 const {packs,get}=setup(t);packs.install('private','base',{on:day});assert.deepEqual(phasesOf(get()),usual)
})
test('撤回装包，阶段一起回去；后来又改过就先不让撤',t=>{
 const {packs,get,act}=setup(t);packs.install('private','trade',{on:day});const made=get().undo[0].id;assert.equal(phasesOf(get())[0],'报价')
 act({type:'undo',key:made});assert.deepEqual(phasesOf(get()),usual);assert.equal(get().company.phasesPack,undefined)
 packs.install('private','trade',{on:day});const again=get().undo[0].id;act({type:'c-profile',set:{phases:'接单、装车、收款'}})
 assert.throws(()=>act({type:'undo',key:again}),/阶段后来又改过/);assert.deepEqual(phasesOf(get()),['接单','装车','收款'])
})
test('老板自己改的阶段：能撤回，换行业包和升级都不动它，清空就回到平常的',t=>{
 const {packs,get,act}=setup(t);packs.import(florist(1,['接单','包花','送出']));packs.install('private','florist',{on:day});assert.deepEqual(phasesOf(get()),['接单','包花','送出'])
 // An upgrade of the pack brings its new phases as long as the boss has not touched them.
 packs.import(florist(2,['接单','包花','送出','回访']));packs.install('private','florist',{on:day});assert.deepEqual(phasesOf(get()),['接单','包花','送出','回访'])
 let s=act({type:'c-profile',set:{phases:'接单、配花、送出、收款'}});assert.match(s.changes[0].msg,/阶段（接单、配花、送出、收款）/);assert.equal(s.company.phasesPack,undefined)
 packs.import(florist(3,['下单','扎花','送达']));packs.install('private','florist',{on:day});packs.install('private','retail',{on:day});assert.deepEqual(phasesOf(get()),['接单','配花','送出','收款'])
 s=act({type:'c-profile',set:{phases:'甲、乙'}});act({type:'undo',key:s.undo[0].id});assert.deepEqual(phasesOf(get()),['接单','配花','送出','收款'])
 act({type:'c-profile',set:{phases:''}});assert.equal(get().company.phases,undefined);assert.deepEqual(phasesOf(get()),usual)
})
test('阶段写得不对会说清楚：2 到 12 个，不重名，不太长，「已交付」不用写',()=>{
 const set=v=>()=>said(emptyState(),'粮油批发')&&step(emptyState(),{type:'c-profile',set:{phases:v}},'p')
 assert.throws(set('接单'),/2 到 12 个/);assert.throws(set(Array.from({length:13},(_,i)=>'第'+i+'步')),/2 到 12 个/);assert.throws(set('接单、收款、已交付'),/已交付/)
 assert.throws(set('接单、'+'长'.repeat(20)),/阶段名称/);assert.throws(set('Ready、ready'),/名字一样/)
 assert.deepEqual(phasesOf(step(emptyState(),{type:'c-profile',set:{phases:' 接单 → 装车，送达\n收款、收款 '}},'p')),['接单','装车','送达','收款'])
})
test('一直做设计的公司还是原来六个阶段；改做别的行业以后，旧设计阶段不会把它当成设计公司',()=>{
 for(const p of [bare('茶室','设计深化'),bare('书房','需求沟通',{size:80,style:'自然'})]){const s={...emptyState(),projects:[p]};assert.equal(designFirm(s),true);assert.deepEqual(phasesOf(s),studio)}
 // Everybody's first phase used to be 需求沟通: it says nothing about the trade.
 assert.equal(designFirm({...emptyState(),projects:[bare('补货','需求沟通')]}),false)
 const shop=said({...emptyState(),projects:[bare('补货','施工落地')]},'粮油批发');assert.equal(designFirm(shop),false);assert.deepEqual(phasesOf(shop),usual)
 assert.equal(designFirm(demoData(day)),true)
 for(const v of ['室内设计','装修公司','全屋定制','家装'])assert.equal(designFirm(said(emptyState(),v)),true,v)
 for(const v of ['粮油批发','服装设计','装修材料批发','平面设计','软件开发','五金加工'])assert.equal(designFirm(said(emptyState(),v)),false,v)
})
test('项目可以一直留在原来的阶段，改成别的才要选公司现有的',()=>{
 let s=said({...emptyState(),projects:[bare('补货','施工落地')]},'粮油批发');const edit=o=>({type:'project',id:'补货',name:'补货',category:'其他',brief:'',owner:'self',next:'周五送',art:0,...o})
 s=step(s,edit({phase:'施工落地'}),'a');assert.equal(s.projects[0].phase,'施工落地');assert.equal(s.projects[0].next,'周五送')
 assert.throws(()=>step(s,edit({phase:'软装进场'}),'b'),/阶段只能选：待开始、进行中、等确认、收尾/)
 s=step(s,edit({phase:'进行中'}),'c');assert.throws(()=>step(s,edit({phase:'施工落地'}),'d'),/阶段只能选/)
 // Its page still offers the old one.
 const ui=openPages(said({...emptyState(),projects:[bare('补货','施工落地')]},'粮油批发'),{day});return ui.act('editProject:补货').then(html=>assert.match(html,/<option[^>]*>施工落地<\/option>/))
})
test('旧资料库没有公司资料也照常用：读得出、写得进、差量和核对都对得上',()=>{
 const old=structuredClone({...emptyState(),projects:[bare('老店补货','需求沟通')]});delete old.company
 assert.deepEqual(phasesOf(old),usual);assert.equal(designFirm(old),false);assert.deepEqual(phasesOf(undefined),usual)
 const a=project(old,{},'x1');assert.equal(a.projects[0].phase,'待开始');assert.equal(a.projects.at(-1).phase,'需求沟通')
 const b=step(a,{type:'c-profile',set:{phases:'接单、收款'}},'x2');assert.deepEqual(phasesOf(Delta.patch(structuredClone(a),Delta.diff(a,b))),['接单','收款'])
 assert.doesNotThrow(()=>auditState(b,new Set()))
 // A list that got damaged on disk counts as none.
 assert.deepEqual(phasesOf({...b,company:{...b.company,phases:['只有一个']}}),usual)
})
test('面积、风格没问到就原样留着，不会被清空',()=>{
 let s=project(said(emptyState(),'室内设计'),{phase:'概念设计',size:88,style:'自然',palette:'白橡木'});const id=s.projects[0].id
 s=step(s,{type:'project',id,name:'春季补货',category:'其他',brief:'',owner:'self',next:'出图',art:0},'n');assert.deepEqual([s.projects[0].size,s.projects[0].style,s.projects[0].palette,s.projects[0].phase],[88,'自然','白橡木','概念设计'])
 s=step(s,{type:'project',id,name:'春季补货',category:'其他',brief:'',owner:'self',next:'',art:0,size:null,style:'',palette:''},'m');assert.deepEqual([s.projects[0].size,s.projects[0].style],[null,''])
})
test('资料分类的叫法跟着行业走，存的还是同一个',()=>{
 const shop=said(emptyState(),'粮油批发'),firm=said(emptyState(),'室内设计');assert.equal(assetKind(firm,'风格笔记'),'风格笔记');assert.equal(assetKind(shop,'风格笔记'),'笔记')
 assert.doesNotMatch(['风格笔记','材料','文档','图片','模型'].map(k=>assetKind(shop,k)).join(' '),/风格|设计/)
})
test('助手的工具清单不带设计公司的说法，记住这件事能改阶段',()=>{
 assert.equal(TOOLS.length,33)
 const text=JSON.stringify(TOOLS.map(x=>[x.title,x.description,x.parameters]));assert.doesNotMatch(text,/需求沟通|概念设计|设计深化|施工落地|软装|㎡|主理人|所内/)
 assert.ok(TOOLS.some(x=>x.parameters.properties?.profile?.properties?.phases))
})

test('是不是设计公司看最后做的是什么：教设计的、租机械的、给汽车做装潢的都不是',()=>{
 for(const v of ['室内设计培训学校','装修培训','汽车装饰','汽车美容装潢','室内儿童乐园','室内滑雪场','建筑机械租赁','建筑劳务','园林苗木','面料设计','动漫设计','婚礼布置装饰'])assert.equal(designFirm(said(emptyState(),v)),false,v)
 for(const v of ['服装店设计','餐饮空间设计','学校装修','健身房设计','汽车4S店装修','软装设计与培训','园林景观工程','建筑装饰工程','全案设计'])assert.equal(designFirm(said(emptyState(),v)),true,v)
})
test('办好了的那句话只换固定的字，老板写的字一个不改',()=>{
 const shop={project:'订单',library:'资料库',staff:'店员'},school={project:'班级',library:'教学资料',staff:'老师'}
 for(const [text,terms,want] of [
  ['日程已记下：12月27日 员工体检',school,'日程已记下：12月27日 员工体检'],['新增员工：何苗',shop,'新增店员：何苗'],['记进「员工餐项目」：员工餐的项目款先付',shop,'记进「员工餐项目」：员工餐的项目款先付'],
  ['已确认：改项目「甲」：阶段 备货 → 发货',shop,'已确认：改订单「甲」：阶段 备货 → 发货'],['改「装车」：截止日 1月1日 → 1月2日；项目 甲 → 乙',shop,'改「装车」：截止日 1月1日 → 1月2日；订单 甲 → 乙'],
  ['给小林派活（员工手册）：印项目表',shop,'给小林派活（员工手册）：印项目表'],['验收通过：员工体检　交付文件已存进资料库，以后可以复用',school,'验收通过：员工体检　交付文件已存进教学资料，以后可以复用'],['没有叫「甲」的项目。现有：员工餐',shop,'没有叫「甲」的订单。现有：员工餐']
 ])assert.equal(deskLine(text,terms),want)
})
test('助手的回执照老板的原话写，不会把「员工餐」写成「老师餐」',async t=>{
 const {store,packs,get}=setup(t);packs.install('private','school',{on:day});const v=packs.get('school').vocab,terms={project:v.project,library:v.library,staff:v.staff}
 const run=(name,args)=>runTool(name,args,{space:'private',day,now:Date.parse(day+'T10:00:00+08:00'),zone:'Asia/Shanghai',approved:false,guard:'',bossText:'',terms,get state(){return get()},packs:{active:()=>packs.active('private')},
  write(command,{text=''}={}){const r=store.apply('private',command,{on:day,actor:'agent:内置助手',via:'助手'}),ch=r.state.changes[0];return {id:ch.id,state:r.state,change:ch,receipt:{id:ch.id,text:text||ch.msg}}}})
 assert.ok((await run('save_project',{action:'create',name:'周六素描班',phase:'招生'})).ok);assert.equal(get().projects[0].phase,'招生')
 const note=await run('save_project',{action:'note',project:'周六素描班',note:'员工餐的项目款先付'});assert.equal(note.receipts[0].text,'记进「周六素描班」：员工餐的项目款先付')
 const no=await run('save_project',{action:'update',project:'周六素描班',phase:'设计深化'});assert.equal(no.ok,false);assert.match(no.error,/现在用的是：筹备、招生、上课中、结课、续班/)
 assert.match((await run('save_project',{action:'update',project:'没有的班',phase:'招生'})).brief,/没有叫「没有的班」的班级/)
})
test('你的 AI 拿到的例子用的是这家公司的阶段，照着写就能通过',t=>{
 const {packs,get,act}=setup(t);act({type:'c-profile',set:{industry:'食品批发'}});packs.install('private','trade',{on:day});act({type:'o-project',name:'街口火锅店补货'})
 const text=JSON.stringify(listTools(['read','propose','process'],phasesOf(get())));assert.doesNotMatch(text,/设计深化|助理设计|〔/)
 const pro=listTools(['propose'],phasesOf(get())).find(x=>x.name==='propose'),said=pro.inputSchema.properties.items.items.properties.payload.description,example=JSON.parse(/- project-update：.*?例：(\{.*\})/.exec(said)[1])
 assert.equal(example.set.phase,phasesOf(get())[1]);const s=get(),x={source:{kind:'agent',name:'我的 AI'},kind:'project-update'}
 assert.ok(inboxCheck(s,{...x,payload:{...example,project:'街口火锅店补货'}},day).ok)
 assert.match(inboxCheck(s,{...x,payload:{project:'街口火锅店补货',set:{phase:'设计深化'}}},day).problems.join(),/^阶段只能选：报价、/)
 const old={...s,projects:[bare('老店补货','备货',{style:'风格待整理'})]},seen=ask('list_projects',{},{state:old,day,scopes:['read'],token:{id:'t',name:'测试',projects:[]}});assert.ok(seen.ok,seen.text);assert.doesNotMatch(JSON.stringify(seen),/待整理/)
 // A phase whose name has quotes in it still leaves the example readable.
 assert.match(listTools(['propose'],['接单','“急”"单"']).find(x=>x.name==='propose').inputSchema.properties.items.items.properties.payload.description,/例：\{"project"[^\n]*\\"单\\"/)
})
test('导入表格：订单、班级、工单、商品、老师的表都认得，页面上举的例子也认得',()=>{
 const sheet=(...rows)=>ChatParse.table(rows.map(r=>r.join('\t')).join('\n')),items=x=>ChatParse.tableItems(emptyState(),x)
 for(const word of ['项目','订单','班级','工单','服务单']){
  const x=sheet([deskSay('项目名称',{project:word}),'客户','日期'],['春节备货','丙先生','2026-12-18']);assert.equal(x.kind,'project',word);assert.deepEqual([items(x)[0].kind,items(x)[0].payload.name],['project','春节备货'])
 }
 const done=items(sheet(['订单','客户','状态','交付日期'],['春节备货','丙先生','已完成','2026-02-10'],['街口补货','赵总','备货','']));assert.deepEqual(done.map(x=>[x.payload.done,x.payload.closed]),[[true,'2026-02-10'],[undefined,undefined]])
 const goods=sheet(['商品','单价','规格'],['牛油','68','5斤']);assert.equal(goods.kind,'price');assert.equal(items(goods)[0].payload.text,'价格：牛油（单价：68；规格：5斤）')
 assert.equal(items(sheet(['材料名称','单价'],['岩板','680']))[0].payload.text,'材料价格：岩板（单价：680）')
 assert.equal(sheet(['老师','岗位'],['金老师','素描']).kind,'people')
 // A list of students names their class in a column; it is not a list of classes.
 assert.notEqual(sheet(['学员','班级','备注'],['小明','素描班','']).kind,'project')
})
test('改复用范围后的提示用公司自己的叫法',()=>{
 const made=step(project(emptyState()),{type:'asset',project:'pj',kind:'材料',title:'价格表',room:'',ver:'1',body:'三月起用',avoid:'价格会变',rights:'内部复用',path:'',colors:''},'as')
 const s=step(made,{type:'asset-scope',id:made.assets[0].id,rights:'禁止复用'},'sc');assert.equal(deskLine(s.changes[0].msg,{project:'订单',library:'资料库',staff:'店员'}),'复用范围已改为不外发，仅限本订单')
})

// ---------- pages ----------
const words=/设计|风格|户型|施工|软装|主理人|主案|所里|所内|业主|甲方|㎡|m²|效果图|Blender|面积|平面图|技能|旧案|需求沟通|待整理|待核(?!实|对)|增项|现场|JSON|修订号|源码包|docs\//
// 食品批发: orders, people, files, a lesson, work sent out, one order done, and one left over from before with an old phase.
function wholesaler(t){
 const {store,packs,act}=setup(t);act({type:'c-profile',set:{industry:'食品批发'}});packs.install('private','trade',{on:day})
 let s=act({type:'staff',name:'小林',role:'仓管'});const who=s.people[0].id
 s=act({type:'o-project',name:'街口火锅店周五补货'});const open=s.projects[0].id
 s=act({type:'project',id:open,name:'街口火锅店周五补货',category:'其他',phase:'备货',brief:'早上八点前送到',owner:who,next:'装车',art:0,client:'街口火锅店'})
 act({type:'o-project',name:'南门面馆开业备货'})
 act({type:'o-entry',body:'牛油 12 箱装车',title:'牛油 12 箱装车',owner:who,project:open,due:'2026-03-06'})
 s=act({type:'o-entry',body:'核对送货单',title:'核对送货单',owner:who,project:open});act({type:'o-result',id:s.tasks[0].id,body:'已核对'})
 act({type:'note',project:open,body:'客户要早上八点前到',source:'客户要求'})
 for(const [title,kind] of [['春季价格表','材料'],['装车说明','风格笔记']])s=act({type:'asset',project:open,title,kind,body:'三月起用',rights:'内部复用',ver:'1',room:'',avoid:'价格变了要重新确认',colors:'',path:'',art:0})
 act({type:'sk-note',text:'装车前两个人对一遍单子',title:'装车对单'})
 act({type:'d-send',owner:who,project:open,kind:'feedback',title:'问清楚送货时间',body:'问老板几点收货',due:'2026-03-07'})
 s=act({type:'past',name:'春节前备货',category:'其他',closed:'2026-02-10',summary:'提前两周备货',art:0})
 return {s,open,done:s.projects[0].id,asset:s.assets[0].id,vocab:packs.get('trade').vocab}
}
const clean=(html,where)=>{const all=readable(html),bad=all.filter(v=>words.test(v));assert.deepEqual(bad,[],where);return all}
test('做完的项目：设计公司说交付，别的行业说完成，页面、助手、老板自己的 AI 一个说法',async t=>{
 const {s,open,done,vocab}=wholesaler(t),ui=openPages(s,{day,terms:vocab}),words=async(u,o,c)=>[u.page(1),u.page(1,c),u.page(6,c,0,true),await u.act('summary:'+c),await u.act('oDeliver:'+o)].flatMap(readable).filter(v=>/交付|完成/.test(v)).join('\n')
 const shop=await words(ui,open,done);assert.match(shop,/已完成/);assert.match(shop,/完成日期/);assert.doesNotMatch(shop,/已交付|确认交付|交付日期|交付回顾/)
 const demo=demoData(day),studio=openPages(demo,{day,space:'demo'}),its=await words(studio,demo.projects.find(p=>!p.closed).id,demo.projects.find(p=>p.closed).id)
 assert.match(its,/已交付/);assert.match(its,/交付日期/)
 const over=(state,id)=>step({...state,tasks:[]},{type:'deliver',project:id,summary:'都送到了'},'end').changes[0].msg
 assert.match(over(s,open),/已完成并归档/);assert.match(over(demo,demo.projects.find(p=>!p.closed).id),/已交付并归档/)
 assert.throws(()=>step(s,{type:'c-profile',set:{phases:'接单、送货、已完成'}},'ph'),/已完成」会在结束以后自动标上/)
})
test('今天的公司资产、从搜索里打开的待确认改动，也用公司自己的叫法',async t=>{
 const {s,vocab}=wholesaler(t),today=(state,o)=>readable(openPages(state,{day,...o}).page(0)).join('\n')
 assert.match(today(s,{terms:vocab}),/已完成/);assert.doesNotMatch(today(s,{terms:vocab}),/已交付/);assert.match(today(demoData(day),{space:'demo'}),/已交付/)
 const sent=step(s,{type:'inbox-add',by:'tok_c',items:[{source:{kind:'agent',name:'Claude',ref:''},kind:'project-update',payload:{project:'街口火锅店周五补货',set:{closed:true}}}]},'in')
 const found=readable(await openPages(sent,{day,terms:vocab}).act('srchInbox:'+sent.inbox[0].id)).join('\n');assert.match(found,/改订单「街口火锅店周五补货」：状态 进行中 → 已完成/)
})
test('今天有日程、有快到期的：简报里写着，首页不说没有约定，详细日程去的是日历',async()=>{
 let s=step(emptyState(),{type:'c-event',title:'教务会',on:day,start:'21:00',end:'21:40',place:'二楼'},'ev')
 s=step(s,{type:'c-ledger',name:'合同',fields:[{name:'合同名称',type:'text'},{name:'到期日',type:'date',remind:30},{name:'租金',type:'money'}]},'lg');const l=s.company.ledgers.find(l=>l.name==='合同')
 s=step(s,{type:'c-entry',ledger:l.id,values:{合同名称:'校区租约',到期日:'2026-03-09',租金:'36000'}},'en')
 const ui=openPages(s,{day}),brief=await ui.act('day:brief'),home=ui.page(0)
 assert.match(brief,/21:00-21:40 \/ 教务会 \/ 二楼/);assert.match(brief,/快到期[^]*校区租约/);assert.doesNotMatch(brief,/36/)
 assert.doesNotMatch(home,/近期约定/);assert.match(home,/data-act="co:calendar"[^>]*>(?:(?!<\/button>)[^])*详细日程/)
})
test('一个人都没有的第一天：员工页打得开',()=>{
 assert.ok(readable(openPages(emptyState(),{day}).page(3)).includes('先把团队放在这里'))
})
test('食品批发公司的订单页：卡片、详情、表单、摘要、搜索里没有设计行业的话',async t=>{
 const {s,open,done,asset,vocab}=wholesaler(t),ui=openPages(s,{day,terms:vocab});assert.equal(ui.designs(),false)
 const list=clean(ui.page(1),'列表');for(const v of ['全部订单','新建订单','搜索订单、客户、负责人','街口火锅店','备货','小林'])assert.ok(list.some(x=>x.includes(v)),'列表里应有 '+v)
 assert.doesNotMatch(ui.page(1),/#house|data-icon="house"|待定风格/)
 for(const [id,tab,classic] of [[open,0],[done,0],...[0,1,2,3,4].map(i=>[open,i,true]),[done,0,true]])clean(ui.page(classic?6:1,id,tab,classic),'详情 '+tab)
 const one=readable(ui.page(1,open));for(const v of ['街口火锅店','装车','早上八点前送到'])assert.ok(one.includes(v),'详情里应有 '+v)
 const form=clean(await ui.act('editProject:'+open),'编辑');for(const v of ['编辑订单','订单名称','客户（选填）','负责人','下一步（选填）','签收','售后'])assert.ok(form.includes(v),'表单里应有 '+v)
 assert.doesNotMatch(await ui.act('editProject:'+open),/name="(?:size|style|palette)"/)
 for(const a of ['newProject','summary:'+open,'oDeliver:'+open,'reopen:'+done,'assetNew','asset:'+asset,'link:'+asset,'oEntry:'+open,'search'])clean(await ui.act(a),a)
 assert.ok(readable(await ui.act('newProject')).includes('新建订单'))
 // Nothing still says 项目: this company has orders.
 for(const html of [ui.page(1),ui.page(1,open),ui.page(3),ui.page(8),ui.page(9),await ui.act('assetNew'),await ui.act('newProject')])assert.deepEqual(readable(html).filter(v=>/项目/.test(v)),[])
})
test('输入框里的例子不提开店和装修；三维模型这一类只给设计公司选',async t=>{
 const {s,vocab}=wholesaler(t),ui=openPages(s,{day,terms:vocab}),studio=openPages(demoData(day),{day,space:'demo'})
 for(const word of ['班级','服务单'])for(const key of ['oProject.name','project.name'])assert.doesNotMatch(openPages(s,{day,terms:{...vocab,project:word}}).example(key),/开业|补货/)
 assert.equal(ui.example('project.name'),'例如，周五客户补货');assert.doesNotMatch(await ui.act('assetNew'),/>模型</);assert.doesNotMatch(await ui.act('oFullAsset:'),/>模型</);assert.match(await studio.act('assetNew'),/>模型</)
})
test('设计公司的项目页照旧：面积、风格、六个阶段都在',async()=>{
 const s=demoData(day),ui=openPages(s,{day,space:'demo',terms:{project:'项目',library:'设计库',staff:'员工'}}),id=s.projects.find(p=>!p.closed).id;assert.equal(ui.designs(),true)
 const text=readable(ui.page(1)).join('\n')+readable(ui.page(1,id)).join('\n');assert.match(text,/㎡|m²/);assert.match(text,/设计深化|概念设计/)
 assert.match(await ui.act('editProject:'+id),/name="size"/)
})
test('没写面积和风格的地方留空，不写「待核」「待整理」',()=>{
 for(const industry of ['室内设计','食品批发']){const s=project(said(emptyState(),industry)),ui=openPages(s,{day});for(const html of [ui.page(1),ui.page(1,s.projects[0].id),ui.page(6,s.projects[0].id,0,true)])assert.deepEqual(readable(html).filter(v=>/待整理|待核(?!实|对)|undefined|null|NaN/.test(v)),[],industry)}
})
test('经验这一页只有一个名字',t=>{
 const {s,vocab}=wholesaler(t),ui=openPages(s,{day,terms:vocab}),html=ui.page(9),all=readable(html)
 assert.ok(all.includes('经验库'));assert.match(html,/>经验库<\/h[12]>/);assert.deepEqual(all.filter(v=>/技能库|做法库/.test(v)),[])
 const demo=openPages(demoData(day),{day,space:'demo'}).page(9);assert.match(demo,/>经验库<\/h[12]>/)
})
test('食品批发公司点开每一个能点的地方，都没有设计行业的话',async t=>{
 const {s,open,done,vocab}=wholesaler(t),ui=openPages(s,{day,terms:vocab}),seen=new Set(),todo=[],bad=new Map(),plain=v=>v.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&')
 const read=(html,where)=>{
  for(const v of readable(html))if(words.test(v))bad.set(v,where)
  for(const m of html.matchAll(/data-act="([^"]+)"/g)){const a=plain(m[1]);if(!seen.has(a)&&!/\d{4}-\d\d-\d\d/.test(a)){seen.add(a);todo.push(a)}}
 }
 for(let i=0;i<=14;i++)read(ui.page(i),'页面 '+i)
 for(const id of [open,done])for(let i=0;i<5;i++)for(const classic of [false,true])read(ui.page(classic?6:1,id,i,classic),'订单 '+i)
 let opened=0
 // A tap that would save, copy or download cannot do so here and says so; everything else shows what the boss would see.
 for(let n=0;todo.length&&n<900;n++){const a=todo.shift();let html='';try{html=await ui.act(a)}catch{continue}if(html)opened++;read(html,a)}
 assert.deepEqual([...bad],[]);assert.ok(opened>150,'只点开了 '+opened+' 处')
})
