// 行业包: the shipped content, installing through the real store, files from elsewhere, and taking a company's own
// details out before anything leaves it. Everything runs against the real Company and Practice rules, offline.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {openStore} from '../src/store.mjs'
import {IndustryLessons} from '../src/starter.mjs'
import {createRoutines,readWhen} from '../src/brain/routines.mjs'
import {TOOLS,runTool} from '../src/brain/tools.mjs'
import {createPacks,createWasher,createWords,knownNames,validate,FORMAT} from '../src/brain/packs.mjs'
const DIR=fileURLToPath(new URL('../src/packs/',import.meta.url)),day='2026-03-05'
const raw=Object.fromEntries(readdirSync(DIR).filter(f=>f.endsWith('.json')).map(f=>[f.slice(0,-5),JSON.parse(readFileSync(join(DIR,f),'utf8'))]))
const shipped=Object.values(raw),trades=shipped.filter(p=>p.id!=='base')
function setup(t,o={}){
 const folder=mkdtempSync(join(tmpdir(),'packs-')),store=openStore(folder),logs=[]
 const packs=createPacks({store,log:{error:(k,e,x)=>logs.push([k,e.message,x]),warn(){},info(){}},...o})
 t.after(()=>{store.close();rmSync(folder,{recursive:true,force:true})})
 const act=(command,space='private')=>store.apply(space,command,{on:day,actor:'owner'}).state
 return {store,packs,act,logs,folder,get:(space='private')=>store.get(space,day)}
}
const said=fn=>{try{fn()}catch(e){return e}throw Error('应当报错')}
const refuse=(fn,re)=>{const e=said(fn);assert.match(e.message,re);assert.match(e.message,/^[\u4e00-\u9fff「]/)}
const mini=(over={})=>({format:FORMAT,id:'florist',name:'花店',rev:1,industries:['花店'],about:'',vocab:{},persona:'做鲜花生意。',profileQuestions:[],agents:[],routines:[],playbooks:[],starters:[],evals:[],lessons:[],
 ledgers:[{slug:'florist-stock',name:'鲜花库存',icon:'',about:'',fields:[{key:'name',name:'品种',type:'text'},{key:'state',name:'状态',type:'select',options:['新鲜','已损耗']}],done:{field:'state',values:['已损耗']}}],...over})

// ---------- what ships ----------
test('九个行业包都能装，标识和名称不冲突',()=>{
 assert.deepEqual(Object.keys(raw).sort(),['base','decor','factory','food','retail','school','service','startup','trade'])
 const ids=new Set(),names=new Set()
 for(const [file,p] of Object.entries(raw)){
  assert.equal(p.id,file);assert.deepEqual(validate(p),[],file)
  assert.ok([...p.persona].length>=300&&[...p.persona].length<=1200,file+' 行业介绍 '+[...p.persona].length)
  // The first customer is a design studio, so that pack goes deeper than the others.
  const deep=file==='decor',n=[['ledgers',2,deep?6:5],['agents',1,3],['lessons',6,12],['playbooks',2,deep?9:5],['starters',4,6],['evals',6,10]]
  for(const [k,lo,hi] of n)assert.ok(p[k].length>=lo&&p[k].length<=hi,file+' '+k+' '+p[k].length)
  assert.ok(p.routines.length>=1);assert.ok(p.industries.length>=(file==='base'?0:5))
  for(const [k,list] of [['ledger',p.ledgers],['agent',p.agents],['lesson',p.lessons],['playbook',p.playbooks]])for(const x of list){
   const id=k+':'+(x.slug||x.id),name=k+':'+(x.name||x.title);assert.ok(!ids.has(id),'重复标识 '+id);if(name!=='ledger:供应商与账期')assert.ok(!names.has(name),'重复名称 '+name);ids.add(id);names.add(name)
  }
  for(const l of p.lessons){assert.ok(l.do.length>=2&&l.when,file+' '+l.id);assert.ok(l.dont.length+l.checklist.length>=1,file+' '+l.id)}
  for(const l of p.ledgers)assert.ok(l.fields.length>=4&&l.fields.some(f=>f.type!=='text'),l.name)
  for(const r of p.routines)readWhen(r.when)
 }
 // A shop that is both a restaurant and a store keeps one list of suppliers; the second pack uses the first one's.
 const suppliers=[raw.food,raw.retail].map(p=>p.ledgers.find(l=>l.name==='供应商与账期').fields.map(f=>f.name));for(const n of ['供应商','供什么','联系人','电话','怎么结','下次结账日','当前欠款','状态'])assert.ok(suppliers.every(x=>x.includes(n)),n)
 // Every dated duty of a trade reaches the boss through a reminder.
 for(const p of shipped)assert.ok(p.ledgers.some(l=>l.fields.some(f=>Number.isInteger(f.remind))),p.id+' 没有到期提醒')
})
test('包里提到的台账和工具都真的存在',()=>{
 const known=new Set(TOOLS.map(x=>x.name))
 for(const p of shipped){
  const ledgers=new Set([...raw.base.ledgers,...p.ledgers].map(l=>l.name)),text=JSON.stringify([p.playbooks,p.agents,p.routines,p.persona])
  assert.doesNotMatch(text,/\{\{|T_[a-z]/,p.id)
  // Next to a word for looking up or writing down, a quoted name is a ledger's.
  for(const m of text.matchAll(/(?:登进|登记到|`query_ledger` [查看]|记进)「([^」]{2,14})」/g))assert.ok(ledgers.has(m[1]),p.id+' 没有台账「'+m[1]+'」')
  for(const m of text.matchAll(/`([a-z_]+)`/g))assert.ok(known.has(m[1]),p.id+' 用了不存在的工具 '+m[1])
 }
 // Every method names at least one tool, and only the model reads those names.
 for(const p of shipped)for(const b of p.playbooks)assert.match(b.steps,/`[a-z_]+`/,b.name)
 for(const p of shipped)assert.doesNotMatch(JSON.stringify([p.about,p.starters,p.profileQuestions,p.lessons,p.routines,p.ledgers,p.playbooks.map(b=>[b.name,b.when])]),/`|[a-z]+_[a-z]+/,p.id)
})
test('包里的话：不像广告，不写死法规，没有真名和号码',()=>{
 for(const p of shipped){
  const text=JSON.stringify(p)
  assert.doesNotMatch(text,/设计所|所里|主理人|[！!]|\p{Extended_Pictographic}/u,p.id)
  assert.doesNotMatch(text,/1[3-9]\d{9}|\d{7,}|@[a-z]+\.|https?:/i,p.id)
  // Rates that differ by place or year must not stand here as facts.
  assert.doesNotMatch(text,/(?:增值税|个税|所得税|社保|公积金|税率|违约金)[^。；"]{0,12}\d+(?:\.\d+)?\s*%/,p.id)
  assert.match(text,/核实|会计|律师|当地/,p.id+' 没有提醒去核实')
 }
})

// ---------- choosing ----------
test('按行业描述选包：词尾说了算，认不出就不选',t=>{
 const {packs}=setup(t)
 for(const [text,id] of [['火锅店','food'],['开了两家奶茶店','food'],['社区便利店','retail'],['母婴用品店','retail'],['理发店','service'],['汽车美容','service'],['五金加工厂','factory'],['服装厂','factory'],['餐饮设备制造厂','factory'],['外贸公司，做家居用品','trade'],['淘宝店','trade'],['少儿美术培训','school'],['美容培训学校','school'],['家装公司','decor'],['室内设计工作室','decor'],['装修材料批发','trade'],['初创公司，做软件','startup'],['ＳａａＳ 创业','startup']])assert.equal(packs.match(text),id,text)
 for(const v of ['','  ','不知道','email 群发',null,undefined,7,{},['餐饮'],'？'.repeat(5000)])assert.equal(packs.match(v),'',String(v).slice(0,20))
})
test('没装包时：通用底子一直在，说过行业就先用那一行的叫法',t=>{
 const {packs,act}=setup(t),a=packs.active('private')
 assert.deepEqual(a.ids,['base']);assert.equal(a.vocab.project,'项目');assert.equal(a.persona.length,1);assert.ok(a.starters.length>=4);assert.ok(a.playbooks.every(p=>p.pack==='base'&&p.name&&p.when&&p.steps))
 act({type:'c-profile',set:{industry:'社区火锅店'}})
 const b=packs.active('private');assert.deepEqual(b.ids,['base']);assert.equal(b.vocab.project,raw.food.vocab.project)
 const list=packs.list('private');assert.equal(list[0].id,'base');assert.deepEqual(list.filter(x=>x.suggested).map(x=>x.id),['food'])
 assert.deepEqual(Object.keys(list[1]).filter(k=>['id','name','about','industries','rev','installed','counts','suggested'].includes(k)).length,8);assert.equal(list[1].installed,0)
 // What is handed out is a copy: a caller cannot change the packs for everybody.
 b.playbooks[0].name='坏了';packs.get('food').name='坏了';assert.notEqual(packs.active('private').playbooks[0].name,'坏了');assert.equal(packs.get('food').name,'餐饮')
 assert.equal(packs.get('没有'),null);assert.equal(packs.get('__proto__'),null);assert.equal(packs.get({}),null)
})

// ---------- installing ----------
test('每个包都能装进真的工作台：台账、岗位、经验到位，不生成事项，也不自己开定时任务',t=>{
 for(const p of trades){
  const {store,packs,act,get}=setup(t),routines=createRoutines({store,run:async()=>({})})
  act({type:'c-profile',set:{industry:p.industries[0]}})
  const before=get(),seen=packs.preview('private',p.id)
  assert.equal(seen.ledgers.length,p.ledgers.length+raw.base.ledgers.length);assert.ok(seen.ledgers.every(x=>x.action==='add'&&x.on&&!x.raw));assert.deepEqual(seen.with.map(x=>x.id),['base'])
  assert.equal(get().rev,before.rev,'预览不能写东西')
  const r=packs.install('private',p.id,{on:day,actor:'owner'})
  assert.deepEqual(r.installed,['base',p.id]);assert.equal(r.state.company.ledgers.length,p.ledgers.length+raw.base.ledgers.length)
  assert.equal(r.state.company.agents.length,p.agents.length+raw.base.agents.length);assert.equal(r.state.practice.lessons.length,p.lessons.length+raw.base.lessons.length)
  assert.equal(r.state.company.entries.length,0);assert.equal(r.state.tasks.length,before.tasks.length);assert.equal((r.state.inbox||[]).length,(before.inbox||[]).length)
  assert.deepEqual(routines.list('private'),[]);assert.deepEqual(r.routines.map(x=>x.name),[...p.routines,...raw.base.routines].map(x=>x.name))
  assert.match(r.text,new RegExp('「'+p.name+'」'))
  // Suggested jobs are accepted by the real scheduler, and stay off until the boss turns them on.
  routines.seed('private',r.routines);assert.ok(routines.list('private').length===r.routines.length&&routines.list('private').every(x=>x.paused))
  const a=packs.active('private');assert.deepEqual(a.ids,['base',p.id]);assert.equal(a.vocab.project,p.vocab.project||raw.base.vocab.project);assert.equal(a.persona.length,2);assert.equal(a.starters[0].label,p.starters[0].label);assert.ok(a.playbooks.length===p.playbooks.length+raw.base.playbooks.length)
  assert.deepEqual(packs.list('private').filter(x=>x.installed).map(x=>x.id).sort(),['base',p.id].sort());assert.ok(!packs.list('private').some(x=>x.suggested))
  routines.close()
 }
})
test('装好以后，助手用真的工具能打开每套做法、查每本台账，也能照着列名记一条',async t=>{
 for(const p of trades){
  const {store,packs,act}=setup(t);packs.install('private',p.id,{on:day})
  const owner=act({type:'staff',name:'何苗',role:'店员'}).people.find(x=>x.name==='何苗').id;act({type:'project',name:'河西分店',category:'其他',size:null,style:'',palette:'',brief:'',owner,next:'',art:1})
  const ctx={space:'private',day,now:new Date(2026,2,5,10),zone:'Asia/Shanghai',thread:'th',turn:'tn',call:'c1',agent:null,firm:'',approved:false,bossText:'',get state(){return store.get('private',day)},packs:{active:()=>packs.active('private')},
   write(command,{ref,text}={}){const r=store.apply('private',command,{on:day,actor:'agent:内置助手',via:'助手'}),c=r.state.changes[0];return {id:c.id,state:r.state,change:c,receipt:{id:c.id,text:text||c.msg,ref:typeof ref==='function'?ref(c.id,r.state):ref||'',undo:true}}}}
  for(const b of packs.active('private').playbooks){const r=await runTool('use_skill',{name:b.id},ctx);assert.equal(r.ok,true,b.name+' '+r.error);assert.match(all(r.data),new RegExp(b.name.slice(0,4)))}
  for(const l of [...raw.base.ledgers,...p.ledgers]){
   const values=Object.fromEntries(l.fields.filter((f,i)=>i===0||f.required||f.type==='select'||f.type==='date'||f.type==='money').map(f=>[f.name,f.type==='select'?f.options[0]:f.type==='date'?'2026-03-20':['money','number'].includes(f.type)?12:f.type==='check'?true:f.type==='project'?'河西分店':f.type==='person'?'何苗':'甲']).filter(x=>x[1]!==undefined))
   const w=await runTool('save_entries',{ledger:l.name,rows:[values]},ctx);assert.equal(w.ok,true,l.name+' '+w.error);assert.equal(w.receipts.length,1,l.name)
   const r=await runTool('query_ledger',{ledger:l.name},ctx);assert.equal(r.ok,true,l.name+' '+r.error)
  }
  assert.equal(store.get('private',day).company.entries.length,p.ledgers.length+raw.base.ledgers.length)
  // A checklist that a method sends the assistant to is found under the words the method uses.
  for(const m of all(p.playbooks).matchAll(/找「([^」]+)」的经验/g)){const r=await runTool('use_skill',{name:m[1]},ctx);assert.equal(r.ok,true,m[1]+' '+r.error);assert.ok(p.lessons.some(l=>l.title.startsWith(m[1])&&all(r.data).includes(l.do[0])),m[1])}
 }
})
test('再装一次什么都不变，两步都能撤回，撤回后还能再装',t=>{
 const {store,packs,act,get}=setup(t),one=packs.install('private','food',{on:day})
 const again=packs.install('private','food',{on:day});assert.equal(again.state.rev,one.state.rev);assert.deepEqual(again.installed,[]);assert.match(again.text,/已经装好/);assert.equal(packs.preview('private','food').nothing,true)
 for(const id of [...one.changes].reverse())act({type:'undo',key:id})
 const s=get();assert.equal(s.company.ledgers.length,0);assert.equal(s.company.packs.length,0);assert.equal(s.practice?.lessons?.length||0,0)
 assert.deepEqual(packs.install('private','food',{on:day}).installed,['base','food'])
 // 演示 and 我的 do not mix.
 assert.ok(!store.get('demo',day).company?.packs?.length);assert.deepEqual(packs.active('demo').ids,['base'])
})
test('老板自己的同名台账一列都不动，也能只挑几本装',t=>{
 const {packs,act,get}=setup(t),name=raw.food.ledgers[0].name
 act({type:'c-ledger',name:' '+name.split('').join(' '),fields:['我自己的列']})
 const p=packs.preview('private','food'),mine=p.ledgers.find(x=>x.slug===raw.food.ledgers[0].slug);assert.equal(mine.action,'keep');assert.match(mine.why,/用你自己的/)
 const want=raw.food.ledgers[1].slug,r=packs.install('private','food',{on:day,ledgers:[want,raw.food.ledgers[0].slug]})
 assert.deepEqual(r.state.company.ledgers.map(l=>l.id).filter(id=>!/^cmd|^c_/.test(id)).includes(want),true);assert.equal(r.state.company.ledgers.length,2)
 const own=r.state.company.ledgers.find(l=>l.id!==want);assert.deepEqual(own.fields.map(f=>f.name),['我自己的列']);assert.ok(!own.done)
 // What he left out stays out on the next install, and can be added on purpose later.
 assert.equal(packs.install('private','food',{on:day}).state.company.ledgers.length,2)
 assert.equal(packs.install('private','food',{on:day,ledgers:['contracts']}).state.company.ledgers.length,3)
 const later=packs.preview('private','food'),left=later.ledgers.find(x=>x.slug==='customers');assert.equal(later.nothing,false);assert.deepEqual(later.with,[]);assert.equal(left.action,'add');assert.equal(left.on,false)
 refuse(()=>packs.install('private','food',{ledgers:['没有这本']}),/没有台账「没有这本」/);refuse(()=>packs.install('private','food',{ledgers:'contracts'}),/写法不对/);refuse(()=>packs.install('private','nope'),/找不到/);refuse(()=>packs.preview('private','__proto__'),/找不到/)
 assert.equal(get().company.ledgers.length,3)
})
test('别人的行业包把时间写成一句话：单子上看得见什么时候做，勾了也开得起来',t=>{
 const {store,packs}=setup(t),routines=createRoutines({store,run:async()=>({})});t.after(()=>routines.close())
 packs.import(mini({routines:[{name:'补货',when:'每周一和周四早上8点',prompt:'看库存。'},{name:'盘点',when:{every:14,unit:'day',at:'17:00',start:'2026-03-06'},prompt:'盘一遍。'},{name:'看花市',when:{every:30,unit:'minute',from:'09:00',to:'18:00',days:'weekdays'},prompt:'看价。'}]}))
 const jobs=packs.preview('private','florist').routines.filter(r=>r.pack==='florist');assert.deepEqual(jobs.map(r=>r.text),['每周一、四 08:00','每两周的周五 17:00','工作日 09:00 到 18:00 每 30 分钟'])
 for(const r of packs.install('private','florist',{on:day}).routines)assert.ok(routines.save('private',{name:r.name,when:r.when,prompt:r.prompt}).next,r.name)
})
test('装修与设计从第一版换到第二版：老板改过、删掉、加上的都不动，只多出新的台账和做法；撤回后还能再换',t=>{
 const dir=mkdtempSync(join(tmpdir(),'packs-rev-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const fresh=['decor-quote','decor-redesign','decor-drawings','decor-furnishing','decor-progress'],now=raw.decor,old=structuredClone(now);assert.equal(now.rev,2)
 old.rev=1;old.ledgers=old.ledgers.filter(l=>l.slug!=='decor-quote-lines');old.playbooks=old.playbooks.filter(b=>!fresh.includes(b.id))
 const put=p=>writeFileSync(join(dir,p.id+'.json'),JSON.stringify(p));put(raw.base);put(old)
 const {store,packs,act,get}=setup(t,{dir}),co=()=>get().company,by=id=>co().ledgers.find(l=>l.id===id),names=()=>co().ledgers.map(l=>l.name)
 packs.install('private','decor',{on:day});assert.equal(co().packs.find(p=>p.id==='decor').rev,1);assert.ok(!by('decor-quote-lines'))
 // 老板用了一阵：记了收款，台账改了名、改了列、加了列、删了列，删了一本台账和一个助手，改了一条经验，停用了一条。
 const L=by('decor-milestones'),node=L.fields.find(f=>f.type==='text'),cut1=L.fields.at(-1)
 act({type:'project',name:'云栖苑',category:'家装',phase:co().phases[0],size:120,style:'',palette:'',brief:'',next:'',owner:'self',art:0});act({type:'c-entry',ledger:L.id,values:{项目:'云栖苑',[node.key]:'木作完成，应收 20,000'}});act({type:'c-ledger',id:L.id,name:'收款进度',remove:[cut1.key],fields:[...L.fields.filter(f=>f.key!==cut1.key).map(f=>f.key===node.key?{...f,name:'哪一笔'}:f),{name:'开票没有',type:'check'}]})
 const gone=co().ledgers.find(l=>l.pack==='decor'&&l.id!==L.id&&!co().entries.some(e=>e.ledger===l.id)),agent=co().agents.find(a=>a.pack==='decor');act({type:'c-ledger-remove',id:gone.id});act({type:'c-agent-remove',id:agent.id})
 const theirs=()=>get().practice.lessons.filter(x=>x.source?.ref==='decor'),[one,two]=theirs();act({type:'sk-note-edit',id:one.id,title:'我们自己的说法'});act({type:'sk-note-status',id:two.id,status:'停用'})
 assert.ok(!by(L.id).fields.some(f=>f.key===cut1.key));const was=JSON.stringify(co()),count=theirs().length
 put(now);const next=createPacks({store,dir}),item=next.list('private').find(x=>x.id==='decor');assert.deepEqual([item.installed,item.rev,item.update],[1,2,true])
 const pv=next.preview('private','decor');assert.deepEqual(pv.ledgers.filter(x=>x.on).map(x=>[x.name,x.action]),[['报价明细','add']]);assert.equal(pv.ledgers.find(x=>x.slug===gone.id).on,false);assert.equal(pv.agents.some(a=>a.on),false);assert.equal(pv.lessons.some(l=>l.on),false)
 const check=r=>{
  assert.deepEqual(r.installed,['decor']);assert.deepEqual(names().filter(n=>!JSON.parse(was).ledgers.some(l=>l.name===n)),['报价明细'])
  assert.deepEqual(by(L.id),JSON.parse(was).ledgers.find(l=>l.id===L.id),'改过的台账一点没动，删掉的列也没有回来');assert.equal(JSON.stringify(co().entries),JSON.stringify(JSON.parse(was).entries));assert.ok(!co().agents.some(a=>a.id===agent.id))
  assert.equal(theirs().length,count);assert.equal(theirs().find(x=>x.id===one.id).title,'我们自己的说法');assert.equal(theirs().find(x=>x.id===two.id).status,'停用')
  const books=next.active('private').playbooks.map(b=>b.id);for(const b of fresh)assert.ok(books.includes(b),b);assert.equal(next.list('private').find(x=>x.id==='decor').update,false);assert.deepEqual(next.install('private','decor',{on:day}).installed,[])
 }
 const r=next.install('private','decor',{on:day});check(r)
 for(const id of [...r.changes].reverse())act({type:'undo',key:id});assert.equal(JSON.stringify(co()),was,'撤回就回到第一版')
 assert.deepEqual(next.preview('private','decor').ledgers.filter(x=>x.on).map(x=>x.name),['报价明细'],'撤回以后再换，新台账还在单子上');check(next.install('private','decor',{on:day}))
 // 换过以后删掉的，再出新版也不回来；新版真的多了列，只补那一列。
 act({type:'c-ledger-remove',id:'decor-quote-lines'});const third=structuredClone(now);third.rev=3;third.ledgers.find(l=>l.slug===L.id).fields.push({key:'invoice_no',name:'发票号码',type:'text'});put(third)
 const last=createPacks({store,dir}),p3=last.preview('private','decor');assert.deepEqual(p3.ledgers.filter(x=>x.on).map(x=>[x.name,x.action,x.fields]),[['收款进度','grow',['发票号码']]]);last.install('private','decor',{on:day});assert.ok(!by('decor-quote-lines'));assert.deepEqual(by(L.id).fields.map(f=>f.name).filter(n=>n===cut1.name||n==='发票号码'),['发票号码'])
 // 以前的程序记的是不带版本的名单，照样认得。
 store.setSetting('brain.packs.seen',{private:{decor:['ledger:decor-quote-lines','agent:'+agent.id]}});assert.equal(last.preview('private','decor').ledgers.find(x=>x.slug==='decor-quote-lines').on,false)
})
test('升级只补没有的：新列、新经验、新做法；记录、改过的和删掉的都尊重',t=>{
 const {packs,act,get}=setup(t);packs.import(mini({agents:[{id:'florist-buyer',name:'采购',role:'进货',brief:'盯鲜花进货。'}],lessons:[{id:'florist-water',rev:1,kind:'通用做法',title:'换水',text:'每天早上换水剪根',when:'开门前',do:['换水'],dont:[],checklist:[],tags:[]}]}))
 packs.install('private','florist',{on:day});let s=get();assert.ok(s.company.packs.some(x=>x.id==='base'))
 act({type:'c-entry',ledger:'鲜花库存',values:{品种:'百合',状态:'新鲜'}})
 act({type:'c-ledger',id:'florist-stock',name:'花材',fields:[{key:'name',name:'花名'}]})
 const agent=get().company.agents.find(a=>a.id==='florist-buyer');act({type:'c-agent-remove',id:agent.id})
 const lesson=get().practice.lessons.find(x=>x.slug==='florist-water');act({type:'sk-note-edit',id:lesson.id,title:'换水剪根',do:['早晚各一次']})
 const next=mini({rev:2,agents:[{id:'florist-buyer',name:'采购',role:'进货',brief:'盯鲜花进货。'},{id:'florist-tie',name:'花艺',role:'包花',brief:'想花束搭配。'}],playbooks:[{id:'florist-day',name:'情人节备货',when:'节前两周',steps:'1. 看去年卖了多少。'}],
  lessons:[{id:'florist-water',rev:2,kind:'通用做法',title:'换水',text:'每天换水',when:'',do:['换水'],dont:[],checklist:[],tags:[]},{id:'florist-price',rev:1,kind:'报价',title:'节日涨价',text:'节前先定好价',when:'',do:['提前一周定价'],dont:[],checklist:[],tags:[]}]})
 next.ledgers[0].fields.push({key:'on',name:'到货日',type:'date',remind:3});next.ledgers.push({slug:'florist-order',name:'花束预订',icon:'',about:'',fields:[{key:'who',name:'客人',type:'text'}]})
 packs.import(next);assert.equal(packs.list('private').find(x=>x.id==='florist').update,true)
 const pv=packs.preview('private','florist');assert.equal(pv.ledgers.find(x=>x.slug==='florist-stock').action,'grow');assert.equal(pv.agents.find(a=>a.id==='florist-buyer').on,false)
 const r=packs.install('private','florist',{on:day});s=r.state
 const stock=s.company.ledgers.find(l=>l.id==='florist-stock');assert.equal(stock.name,'花材');assert.deepEqual(stock.fields.map(f=>f.name),['花名','状态','到货日']);assert.equal(s.company.entries.length,1)
 assert.ok(s.company.ledgers.some(l=>l.id==='florist-order'));assert.ok(!s.company.agents.some(a=>a.id==='florist-buyer'),'删掉的岗位不会自己回来');assert.ok(s.company.agents.some(a=>a.id==='florist-tie'))
 assert.equal(s.practice.lessons.find(x=>x.slug==='florist-water').title,'换水剪根');assert.ok(s.practice.lessons.some(x=>x.slug==='florist-price'))
 assert.equal(packs.list('private').find(x=>x.id==='florist').installed,2);assert.ok(packs.active('private').playbooks.some(x=>x.id==='florist-day'))
 // An older file does not turn the clock back.
 refuse(()=>packs.import(mini()),/更新的版本/)
})
test('通用底子出了新版，跟着行业包一起补上',t=>{
 const dir=mkdtempSync(join(tmpdir(),'packs-dir-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 writeFileSync(join(dir,'base.json'),JSON.stringify(raw.base));writeFileSync(join(dir,'florist.json'),JSON.stringify(mini()))
 const {store,packs}=setup(t,{dir});packs.install('private','florist',{on:day});assert.equal(packs.preview('private','florist').nothing,true)
 const base=structuredClone(raw.base);base.rev++;base.lessons.push({...base.lessons[0],id:'base-new',title:'新的一条',text:'这是新版才有的一条'});writeFileSync(join(dir,'base.json'),JSON.stringify(base))
 const newer=createPacks({store,dir});assert.equal(newer.preview('private','florist').nothing,false);const r=newer.install('private','florist',{on:day});assert.deepEqual(r.installed,['base']);assert.ok(r.state.practice.lessons.some(x=>x.slug==='base-new'))
})
test('台账快满时整个不装，不会只装一半',t=>{
 const {packs,act,get}=setup(t);for(let i=0;i<24;i++)act({type:'c-ledger',name:'台账'+i,fields:['a']})
 const rev=get().rev;refuse(()=>packs.install('private','food',{on:day}),/台账最多/);assert.equal(get().rev,rev)
 assert.equal(packs.install('private','food',{on:day,ledgers:[raw.food.ledgers[0].slug]}).state.company.ledgers.length,25)
})
test('坏掉的包文件不影响别的包',t=>{
 const dir=mkdtempSync(join(tmpdir(),'packs-dir-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 writeFileSync(join(dir,'a.json'),'{坏的');writeFileSync(join(dir,'b.json'),JSON.stringify(mini({rev:0})));writeFileSync(join(dir,'c.json'),JSON.stringify(mini()));writeFileSync(join(dir,'d.json'),JSON.stringify(raw.base))
 const {packs,logs}=setup(t,{dir});assert.deepEqual(packs.list('private').map(x=>x.id),['base','florist']);assert.equal(logs.length,2)
 const none=setup(t,{dir:join(dir,'没有')});assert.deepEqual(none.packs.list('private'),[]);assert.equal(none.packs.active('private').vocab.project,'项目');assert.equal(none.packs.match('餐饮'),'')
})

// ---------- packs from a file ----------
test('导入：只认得的内容留下，坏的说清楚哪里坏',t=>{
 const {store,packs}=setup(t),good=mini({extra:'<script>',constructor:'x'});good.ledgers[0].entries=[{客户:'张三'}];good.ledgers[0].fields[0].evil=1
 const p=packs.import('\ufeff'+JSON.stringify(good).replace('{','{"__proto__":{"admin":true},'))
 assert.equal(p.id,'florist');const text=JSON.stringify(store.setting('brain.packs'));for(const w of ['script','张三','evil','admin','entries'])assert.ok(!text.includes(w),w);assert.equal({}.admin,undefined)
 assert.equal(packs.match('街角花店'),'florist');assert.equal(packs.list('private').find(x=>x.id==='florist').imported,true)
 for(const [v,re] of [[null,/不是行业包/],['不是 JSON',/打不开/],['[]',/不是行业包/],[[],/不是行业包/],[{},/不是行业包/],[mini({format:'x'}),/开头缺少/],[mini({id:'../x'}),/标识/],[mini({id:'Base'}),/标识/],[mini({name:''}),/名称/],[mini({rev:'1'}),/版本/],[mini({persona:'字'.repeat(1201)}),/1200/],[mini({ledgers:{}}),/台账的写法/],[mini({ledgers:[mini().ledgers[0],mini().ledgers[0]]}),/用了两次/],
  [mini({ledgers:[{slug:'a',name:'甲',fields:[{key:'a',name:'x',type:'script'}]}]}),/甲/],[mini({ledgers:[{slug:'a',name:'甲',fields:[{key:'a',name:'x',type:'select'}]}]}),/选项/],[mini({ledgers:[{slug:'a',name:'甲',fields:[{key:'a',name:'x',type:'text'},{key:'a',name:'y',type:'text'}]}]}),/不重复/],[mini({routines:[{name:'x',when:{at:'25:00'},prompt:'y'}]}),/时间/],[mini({lessons:[{id:'a',kind:'没有这类',title:'t',text:'x'}]}),/经验「t」/],[mini({agents:[{id:'a',name:'',role:'',brief:'x'}]}),/岗位助手/],[mini({starters:[{label:'',ask:''}]}),/开场/],[mini({evals:[{ask:'x',expect:[]}]}),/检验题/]])refuse(()=>packs.import(v),re)
 refuse(()=>packs.import({...raw.base,rev:9999}),/通用底子/);refuse(()=>packs.import(raw.food),/更新的版本/);refuse(()=>packs.import('x'.repeat(2e6)),/太大/);refuse(()=>packs.import(mini({about:'x'.repeat(5e5)})),/太大/)
 const loop={};loop.loop=loop;refuse(()=>packs.import(loop),/不是行业包/)
 for(let i=2;i<=20;i++)packs.import(mini({id:'florist-'+i}));refuse(()=>packs.import(mini({id:'florist-21'})),/最多 20/)
})
test('装过的包文件不见了，已有的东西照常，名字还认得出',t=>{
 const {store,packs}=setup(t);packs.import(mini());packs.install('private','florist',{on:day});store.setSetting('brain.packs',[])
 const x=packs.list('private').find(x=>x.id==='florist');assert.equal(x.missing,true);assert.equal(x.name,'花店');assert.deepEqual(packs.active('private').ids,['base'])
 for(const bad of [null,'x',[null,1,{}],{a:1}]){store.setSetting('brain.packs',bad);packs.list('private');packs.active('private')}
})

// ---------- taking names out ----------
const words=createWords([...shipped.map(p=>JSON.stringify(p)),JSON.stringify(IndustryLessons)])
const company={people:[{name:'李 娜'},{name:'Mary Chen'},{name:'张建国',nick:'大国',aliases:['国子'],groups:['蓝湾对接群']},{name:'王芳'},{name:'高峰'},{name:'Tony'}],projects:[{name:'蓝湾小区3栋 陈宅',client:'陈立伟'},{name:'禾香楼年度供货'},{name:'门店装修'}],memory:[{contact:{name:'福满楼',aliases:['老福']}}],company:{events:[{who:['赵总'],place:'鼎盛大厦'}],profile:{address:'建设路128号'}},selfAliases:['马老板']}
const washer=createWasher({names:knownNames(company,{firm:'青禾食品商行',address:'周哥'}),words})
test('去名字：全名、小名、拆开写的、藏了看不见字符的都去掉',()=>{
 for(const [text,gone] of [['让张建国每天闭店前看一遍冰箱','张建国'],['建国说要先过秤','建国'],['老张负责验货','老张'],['国哥复核','国哥'],['张 建 国 来签字','建'],['张\u200b建国来签字','建国'],['国子不在就停','国子'],['大国定的','大国'],['tony 说可以','tony'],['给禾香楼送货要早','禾香楼'],['陈立伟这种客户先收定金','陈立伟'],['立伟喜欢砍价','立伟'],['蓝湾那边要先打电话','蓝湾'],['福满楼月底结','福满楼'],['老福喜欢砍价','老福'],['青禾的规矩是先款后货','青禾'],['周哥定的规矩','周哥'],['马老板定的规矩','马老板'],['赵总要求开发票','赵总'],['去建设路一百二十八号','建设路'],['王总要求周五前付款','王总'],['李女士不喜欢香菜','李女士'],['强哥会催','强哥'],['老李家的单先做','老李'],['欧阳经理拍板','欧阳'],['李娜说先收钱','李娜'],['娜姐负责','娜姐'],['MaryChen 要样品','mary'],['mary  chen 要样品','chen'],['@小李 记得收钱','小李']]){
  const r=washer.wash(text);assert.ok(!r.text.toLowerCase().includes(gone),text+' → '+r.text)
 }
 // The nickname of a colleague called 高峰 cannot be told from 「高峰时段」: left in place and reported.
 const peak=washer.wash('高峰时段要多一个人');assert.equal(peak.text,'高峰时段要多一个人');assert.match(peak.warns.join(),/高峰/)
 const job=washer.wash('门店装修要提前报备');assert.equal(job.text,'门店装修要提前报备');assert.match(job.warns.join(),/门店装修/)
})
test('去号码：空格、全角、中文数字写的电话也去掉',()=>{
 for(const text of ['电话 138 0013 8000 找他','打 138-0013-8000','+86 13800138000','１３８００１３８０００','一三八零零一三八零零零','幺三八 零零幺三 八零零零','座机 0571-8888 6666','400-820-8820','身份证 330102199001011234','身份证 33010219900101123X','卡号6222 0212 3456 7890 123','车牌浙A·12345','浙a12345 的车','邮箱 a.b@qq.com','微信 wang_123456','订单号 SO20261226001','订单AB-2026122601','银行卡尾号 8888','看 https://example.com/a?b=1 这个链接']){
  const r=washer.wash(text);assert.doesNotMatch(r.text,/\d{3}|[零幺]|[a-z]{3,}/i,text+' → '+r.text);assert.match(r.text,/某号码|某链接/)
 }
 assert.match(washer.wash('库位 88123').warns.join(),/数字/)
})
test('去金额和日期：中文数字也算；比例、次数和每月规矩留着',()=>{
 for(const text of ['定金收三万八再开工','欠了两千五百块','便宜两百就签','一单赚12.5元','报价 38000 以内','¥1,200.50 起','1.2万起订','押金收5000','三五百块的事','十来万的单子要老板批','满三百减五十','工资六千五','尾款叁万元整','每斤3块5','一斤三块五','2500一桌','2,500/桌','八十八一位','一平米八十八','起步价四千'])assert.match(washer.wash(text).text,/X 元/,text)
 for(const text of ['定金收三万八再开工','欠了两千五百块','尾款叁万元整','每斤3块5','一斤三块五'])assert.doesNotMatch(washer.wash(text).text,/[三叁]|[两]千|五百|5|五/,text)
 for(const text of ['2026年3月5日开工','2026-03-05 开工','3月5号前交','腊月二十八放假','二〇二六年三月五日开工','15号之前付','2025年签的合同'])assert.match(washer.wash(text).text,/某[天年]/,text)
 for(const text of ['每月15号对账','每个月1号和15号对账','1号桌先上菜','毛利率低于60%就调价','打八折最多三天','提前7天提醒','超过两次就换人','千万不要口头答应','万一停电先关总闸','试用期过了三个月再看','分成三块地板','一共八个人','来了三十一位客人','每桌十二个人','每人三十件','小龙虾先吐沙'])assert.equal(washer.wash(text).text,text)
 assert.equal(createWasher({words}).wash('小王子蛋糕要冷藏').text,'小王子蛋糕要冷藏')
})
test('去地址和公司名：市区路号连在一起去掉，拿不准的标出来',()=>{
 for(const [text,re] of [['杭州市西湖区文三路138号3栋2单元501',/^某地$/],['送到翠苑小区',/翠苑/],['跟鼎盛商贸有限公司对账',/鼎盛|商贸/],['找福满酒楼拿货',/福满/],['每周三去恒通商贸拉货',/恒通/],['浙江省义乌市的客户',/浙江|义乌/],['李沟村12号',/李沟/],['A座502 要先打电话',/A座|502/],['送到三号楼二单元',/三号|二单元/]]){const r=washer.wash(text);re.source==='^某地$'?assert.match(r.text,re):assert.doesNotMatch(r.text,re,text)}
 for(const text of ['在杭州的店要早点','东北米业的米最好','张记面馆的汤底','隔壁恒信店在打折','让万科物业开门','联系 Kevin 拿样'])assert.ok(washer.wash(text).warns.length,text)
})
test('没登记过的人名会被标出来，不靠前面有没有提示词',()=>{
 for(const text of ['跟刘志强谈账期要带对账单','周立波说可以','客户郑小军嫌贵','孙晓梅付款慢，先收一半','昨天孙晓梅又来催','这批货是刘志强订的','上次郑小军说布料色差大'])assert.match(washer.wash(text).warns.join(),/像是人名/,text)
})
test('再怪的长文字也不会卡住',()=>{
 const from=performance.now()
 for(const x of ['百万','十一','一','1 ','1,','1.','- ','公司','市','路','a@','a.','A1-','张','小王','每桌','某','区县','¥1','三块','月','二〇','收','「','\u200b',' '])washer.wash(x.repeat(4000/x.length))
 assert.ok(performance.now()-from<4000,'用了 '+Math.round(performance.now()-from)+' 毫秒')
})
test('普通的经验不会被改坏：拿掉本行词汇后，几乎每一句都原样通过',()=>{
 let all=0;const hurt=[]
 for(const p of shipped){
  const other=createWasher({words:createWords([...shipped.filter(x=>x!==p).map(x=>JSON.stringify(x)),JSON.stringify(IndustryLessons)])})
  for(const t of p.lessons.flatMap(l=>[l.title,l.text,l.when,...l.do,...l.dont,...l.checklist])){all++;const r=other.wash(t);if(r.text!==t||r.warns.length)hurt.push(t+' → '+r.text+' '+r.warns)}
 }
 assert.ok(all>1000);assert.ok(hurt.length<=all*.01,hurt.join('\n'))
})

// ---------- harvest ----------
function shop(t){
 const x=setup(t),{act,store,packs}=x
 store.setSetting('brand',{name:'青禾食品商行'});act({type:'c-profile',set:{industry:'粮油批发',address:'建设路128号'}})
 const owner=act({type:'staff',name:'张建国',role:'仓管',aliases:['国子']}).people.find(p=>p.name==='张建国').id
 act({type:'project',name:'禾香楼年度供货',category:'其他',phase:'进行中',size:null,style:'',palette:'',brief:'',owner,next:'',art:1,client:'陈立伟'})
 act({type:'memory-add',text:'外部联系人 福满楼',tags:['外部联系人'],contact:{name:'福满楼',aliases:['老福']},source:{kind:'boss',name:''}})
 packs.install('private','trade',{on:day})
 act({type:'c-ledger',name:'送货路线',about:'张建国每天按这个送，禾香楼排第一',fields:[{name:'线路'},{name:'司机',type:'select',options:['张建国','外请']},{name:'装车状态',type:'select',options:['待装','已装车']},{name:'出车日',type:'date',remind:1},{name:'福满楼专用价',type:'money'}],done:{field:'装车状态',values:['已装车']}})
 act({type:'c-entry',ledger:'送货路线',values:{线路:'城东线，找钟离婉儿签收，电话 13912345678',司机:'张建国',装车状态:'待装'}})
 const note=(text,o={},status='已核实')=>{const s=act({type:'sk-note',text,...o}),id=s.practice.lessons[0].id;if(status!=='试用')act({type:'sk-note-status',id,status});return id}
 note('张建国说给禾香楼送米要在八点前，电话 138 0013 8000，欠过三万八',{title:'张建国的送米规矩',when:'给禾香楼送货',do:['出车前给国子看一眼磅单','到门口先打 138 0013 8000','欠款超过三万八先停货'],dont:['不要把老福的价格告诉别人'],checklist:['磅单拍照'],tags:['送货','禾香楼'],example:'上回禾香楼的陈立伟少付两千'})
 note('米袋受潮的一律单独码放',{title:'受潮米单独放',do:['离地二十厘米以上','每周翻一次垛'],checklist:['垛与垛留出一人宽']})
 note('昨天孙晓梅又嫌米碎',{title:'挑剔客户先看样',do:['先送小样给孙晓梅看']})
 note('还没试过的办法',{},'试用');note('以前的老办法',{},'停用')
 act({type:'c-agent',name:'配货员',role:'排线路',brief:'按「送货路线」排车，禾香楼先送，司机是张建国。'})
 return x
}
const all=v=>JSON.stringify(v)
const SECRET=/张建国|建国|国子|禾香楼|陈立伟|立伟|福满楼|老福|青禾|建设路|13800138000|138 ?0013|三万八|两千|钟离婉儿|13912345678|城东线/
test('沉淀：名字、号码、金额都不在草稿里，像名字的标出来，默认不带走',t=>{
 const {packs,get,store}=shop(t),rev=get().rev,r=packs.harvest('private',{name:'青禾的配送做法',day})
 assert.equal(get().rev,rev,'整理草稿不改公司的数据');assert.doesNotMatch(all(r),SECRET);assert.deepEqual(validate(r.pack),[]);assert.doesNotMatch(r.pack.name,/青禾/);assert.equal(r.pack.rev,20260305);assert.deepEqual(r.pack.industries,['粮油批发'])
 const by=k=>r.items.filter(x=>x.kind===k);assert.deepEqual(by('ledger').map(x=>x.title),['送货路线']);assert.equal(by('agent').length,1);assert.equal(by('lesson').length,3)
 const l=r.pack.ledgers[0];assert.ok(!l.fields.some(f=>f.options?.includes('张建国')));assert.ok(l.fields.every(f=>/^c\d+$/.test(f.key)));assert.deepEqual(l.done.values,['已装车']);assert.equal(l.fields.find(f=>f.name==='出车日').remind,1);assert.match(by('ledger')[0].warn,/选项/)
 const milk=r.items.find(x=>/受潮/.test(x.title));assert.ok(!milk.warn);assert.equal(milk.changed,0);assert.match(milk.text,/离地二十厘米以上/)
 assert.match(r.items.find(x=>/挑剔/.test(x.title)).warn,/孙晓梅/)
 assert.ok(!r.items.some(x=>/没试过|老办法/.test(all(x))));assert.ok(r.dropped.some(x=>/已核实/.test(x.why)));assert.ok(r.dropped.some(x=>/例子/.test(x.title)));assert.ok(r.dropped.filter(x=>/没有改动|没有新东西/.test(x.why)).length>=15)
 // Nothing picked by hand: only what carries no mark goes into the file.
 const f=packs.finishHarvest('private',{pack:JSON.parse(all(r.pack))});assert.doesNotMatch(all(f),SECRET);assert.doesNotMatch(all(f),/孙晓梅/);assert.ok(f.lessons.some(x=>/受潮/.test(x.title)));assert.deepEqual(validate(f),[])
 // The same company makes the same pack id again, and another name of the company cannot be read out of it.
 assert.equal(packs.harvest('private',{name:'青禾的配送做法',day:'2026-04-01'}).pack.id,r.pack.id);assert.match(r.pack.id,/^own-[0-9a-f]{10}$/)
 // And another shop can use it.
 const other=setup(t);other.packs.import(all(f));const s=other.packs.install('private',f.id,{on:day}).state;assert.ok(s.practice.lessons.some(x=>/受潮/.test(x.title)));assert.equal(s.company.entries.length,0)
 assert.ok(store.setting('brain.packs.salt'))
})
test('沉淀：台账记录里的内容不会出现在草稿里，客户名只读来去掉',t=>{
 const {packs,act}=shop(t)
 // A customer who exists only in a ledger entry, and a lesson that mentions him.
 const s0=act({type:'sk-note',text:'钟离婉儿签收要看身份证',title:'签收先看证件',do:['钟离婉儿的货先核对证件']});act({type:'sk-note-status',id:s0.practice.lessons[0].id,status:'已核实'})
 const r=packs.harvest('private',{day});assert.ok(r.items.length>=4);assert.ok(!all(r.pack.ledgers).includes('城东线'))
 const x=r.items.find(x=>/签收先看证件/.test(x.title));assert.ok(x)
 // A name standing in the middle of a sentence cannot be known from the column: it is marked, and marked lines are not ticked.
 assert.ok(x.warn||!x.text.includes('钟离婉儿'),'只在记录里出现过的客户名没有标出来');assert.doesNotMatch(all(packs.finishHarvest('private',{pack:r.pack})),/钟离婉儿|13912345678/)
})
test('沉淀：老板挑过、改过之后还会再洗一遍，坏草稿说清楚',t=>{
 const {packs}=shop(t),r=packs.harvest('private',{day}),marked=r.items.find(x=>/挑剔/.test(x.title)),plain=r.items.find(x=>/受潮/.test(x.title))
 const pack=structuredClone(r.pack);pack.lessons.find(x=>/受潮/.test(x.title)).do.push('张建国 13800138000 会来看')
 const f=packs.finishHarvest('private',{pack,keep:[plain.id,marked.id]});assert.equal(f.lessons.length,2);assert.equal(f.ledgers.length,0);assert.doesNotMatch(all(f),SECRET);assert.match(all(f),/孙晓梅/,'老板亲自点了留下的就留下')
 refuse(()=>packs.finishHarvest('private',{pack,keep:[]}),/一条都没有留下/);refuse(()=>packs.finishHarvest('private',{pack,keep:'x'}),/写法不对/);refuse(()=>packs.finishHarvest('private',{}),/不完整/);refuse(()=>packs.finishHarvest('private'),/不完整/)
 refuse(()=>packs.finishHarvest('private',{pack:{...pack,id:'../../x'},keep:[plain.id]}),/还不能导出/)
 const empty=setup(t).packs.harvest('private',{day});assert.deepEqual(empty.items,[]);assert.deepEqual(validate(empty.pack),[])
 for(const odd of [{name:7,industries:{},day},{name:'<b>'.repeat(200),industries:[null,3,'张建国'],day}])assert.deepEqual(validate(packs.harvest('private',odd).pack),[])
})
test('沉淀：自己加的定时任务带走，程序和行业包自带的不带',t=>{
 const {store,packs}=shop(t),routines=createRoutines({store,run:async()=>({})});t.after(()=>routines.close())
 routines.save('private',{name:'下午看送货',when:{at:'15:00',days:'daily'},prompt:'看「送货路线」还有哪些没装车，提醒张建国。'});routines.seed('private',raw.trade.routines.map(r=>({...r,pack:'trade'})))
 const r=packs.harvest('private',{day}),mine=r.items.filter(x=>x.kind==='routine');assert.deepEqual(mine.map(x=>x.title),['下午看送货']);assert.doesNotMatch(all(r),SECRET);assert.deepEqual(r.pack.routines[0].when,{at:'15:00',days:'daily'})
})
test('网页接口：五种操作都通，写错的说人话',t=>{
 const {packs}=shop(t),ctx={day,actor:'owner'}
 const p=packs.http('private',{op:'preview',id:'food'},ctx);assert.ok(p.preview.ledgers.length);const i=packs.http('private',{op:'install',id:'food',ledgers:[raw.food.ledgers[0].slug]},ctx);assert.deepEqual(i.installed,['food']);assert.ok(!('state' in i));assert.ok(i.items.find(x=>x.id==='food').installed)
 const h=packs.http('private',{op:'harvest',name:'配送/做法'},ctx),f=packs.http('private',{op:'finish',pack:h.pack,keep:h.items.filter(x=>!x.warn).map(x=>x.id)},ctx);assert.match(f.file,/^行业包-[^/\\]+\.json$/)
 assert.equal(packs.http('private',{op:'preview',pack:JSON.stringify(mini())},ctx).preview.name,'花店');assert.ok(packs.http('private',{op:'preview',pack:mini({rev:-1})},ctx).problems.length);assert.equal(packs.http('private',{op:'import',pack:JSON.stringify(mini())},ctx).id,'florist')
 for(const v of [null,undefined,'x',[],{},{op:'__proto__'},{op:'remove'}])refuse(()=>packs.http('private',v,ctx),/不支持/)
 refuse(()=>packs.http('private',{op:'preview',pack:'{'},ctx),/打不开/);assert.equal(said(()=>packs.http('private',{op:'install',id:'x'},ctx)).status,404)
})
