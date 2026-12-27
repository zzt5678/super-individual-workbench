// 日程、台账、公司档案和设置页的界面。The real page files run here over a tiny stand-in for the page: records are changed
// by the real change(), and what the boss would see is read from the returned HTML.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Company} from '../src/company.mjs'
import {change,emptyState,fill,shift,isDate} from '../src/domain.mjs'
import {parseICS} from '../src/ics.mjs'
const d='2026-12-26' // a Saturday
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
const appHead=read('app.js').split('\n').filter(l=>/^const (?:h|ic|b|ib|hint|head|opts|field|area|select|duo|row)=/.test(l)).join('\n')
const foldLine=read('forms.js').split('\n').find(l=>l.startsWith('const formFold='))
const bad='<img src=x onerror=alert(1)>"\'&'
let n=0

// One page with its own records. `calls` lists what the page asked for; `fail(cmd)` may refuse a save.
function page(state=emptyState(),{files=['company-ui.js'],assistant=true}={}){
 const calls={save:[],notice:[],box:[],api:[],chat:[],draw:0,closed:0,download:[]},hooks={fail:null,api:null,sure:true}
 class FakeForm{constructor(f){this.f=f}*[Symbol.iterator](){for(const [k,x] of Object.entries(this.f.values))if(x!==false)yield [k,x===true?'1':x]}}
 const listeners={}
 const document={getElementById:id=>hooks.els?.[id]||null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener:(k,f)=>{(listeners[k]||=[]).push(f)},hidden:false}
 const history={state:null,pushState(st){this.state=st},replaceState(st){this.state=st}}
 const env={Company,shift,isDate,document,history,FormData:FakeForm,change,D:d,S:state,calls,hooks,nextId:()=>'t'+(++n),setInterval:undefined,location:{href:'http://127.0.0.1/',search:''},
  window:{scrollTo(){},addEventListener(){}},...(files.includes('settings.js')?{}:{setWhen:x=>String(x)}),matchMedia:()=>({matches:false}),localStorage:{getItem:()=>null,setItem(){}}}
 const body=`let s=S,d=D,view=14,space='private',served=true,showcase=false,localSeat=true,open=false,icons=new Proxy({},{get:(_,k)=>typeof k==='string'?'<svg></svg>':undefined,getOwnPropertyDescriptor:()=>({configurable:true,enumerable:true,value:''})})
${appHead}
${foldLine}
const $=id=>document.getElementById(id)
const ensure=(ok,text,name)=>{if(!ok){const e=Error(text);if(name)e.field=name;throw e}}
const errorText=e=>String(e?.message||e)
const draw=()=>{calls.draw++}
const morph=(el,html)=>{el.innerHTML=html}
const hydrate=()=>{}
const sheetShown=()=>open
const closeDialog=()=>{open=false;calls.closed++}
const openBox=(title,html,action='')=>{open=true;calls.box.push({title,html,action})}
const openSheet=(html,o={})=>{open=true;calls.box.push({title:o.title||'',html,action:''})}
const notice=t=>calls.notice.push(t)
const noticeAction=(t,label,fn)=>{calls.notice.push(t);calls.undo=fn;calls.undoLabel=label}
const askSure=async t=>{calls.sure=t;return hooks.sure}
const copyText=t=>{calls.copied=t}
const download=(name,blob)=>calls.download.push({name,blob})
const goto=x=>{view=x}
const navigate=()=>{}
${files.includes('settings.js')?'':'const stateReload=async()=>{}'}
const showError=e=>{calls.error=errorText(e)}
const reversibleForms=new Set()
const brand={name:'小店',version:'',logo:'',accent:'#9c5b3c'},requestAnimationFrame=()=>0,firmMark=()=>'<svg></svg>',brandShared=()=>true,accentReadable=()=>({ok:true})
const fmt=x=>String(x||'')
const api=async(path,o={})=>{calls.api.push([path,o.body]);if(!hooks.api)throw Error('这里没有接口');return hooks.api(path,o.body)}
const save=async cmd=>{calls.save.push(cmd);if(hooks.fail?.(cmd))throw Error('网络断了，再试一次');s=change(s,cmd,d,nextId());closeDialog();draw()}
${assistant?'const BossChat={open:x=>calls.chat.push(x)}':''}
${files.map(read).join('\n')}
return {CompanyUI:typeof CompanyUI==='undefined'?null:CompanyUI,Settings:typeof Settings==='undefined'?null:Settings,MemoryUI:typeof MemoryUI==='undefined'?null:MemoryUI,get s(){return s},set s(x){s=x},set view(x){view=x},get view(){return view},set space(x){space=x},set day(x){d=x},reversibleForms}`
 const ui=new Function(...Object.keys(env),body)(...Object.values(env))
 ui.calls=calls;ui.hooks=hooks;ui.history=history;ui.listeners=listeners
 ui.last=()=>calls.box.at(-1)
 // Fills in a form the way a browser would hand it over.
 ui.send=async(action,values)=>{
  const elements=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,{value:v===true||v===false?'1':v,checked:v===true}]))
  elements.namedItem=k=>elements[k]||null
  return ui.CompanyUI.submit(action.split(':')[0],{dataset:{form:action},elements,values})
 }
 return ui
}
const put=(s,...list)=>list.reduce((x,c)=>change(x,c,d,'p'+(++n)),s)
const owed={type:'c-ledger',name:'应收款',fields:[{name:'客户',required:true},{name:'金额',type:'money'},{name:'约定收款日',type:'date',remind:3},{name:'状态',type:'select',options:['未收','已收']}],done:{field:'状态',values:['已收']}}
const withRows=(rows,s=emptyState())=>{s=put(s,owed);return put(s,{type:'c-entries',ledger:s.company.ledgers[0].id,rows})}
const text=html=>html.replace(/<[^>]*>/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
// Nothing written by a person may become a tag or leave its attribute.
const safe=(html,where='')=>{assert.doesNotMatch(html,/<img|<script|<b>坏/i,where);for(const [tag] of html.matchAll(/<[a-z][^>]*>/gi))assert.doesNotMatch(tag.replace(/"[^"]*"/g,''),/onerror|["']|.</,where+' '+tag)}

test('日程重叠时并排：挨着的不算重叠，三件连着压时列数一致，过半夜的画到当天最后',()=>{
 const {lanes,hours}=page().CompanyUI._
 const at=(id,start,end='')=>({id,start,end}),show=list=>lanes(list).map(v=>[v.item.id,v.col,v.cols,v.from,v.to])
 assert.deepEqual(show([at('a','09:00','10:00'),at('b','10:00','11:00')]),[['a',0,1,540,600],['b',0,1,600,660]])
 assert.deepEqual(show([at('a','09:00','10:30'),at('b','10:00','12:00'),at('c','11:00','13:00')]),[['a',0,2,540,630],['b',1,2,600,720],['c',0,2,660,780]])
 assert.deepEqual(show([at('a','22:30','00:30')]),[['a',0,1,1350,1440]])
 assert.deepEqual(show([at('a','09:00','09:05')]),[['a',0,1,540,570]],'太短的也画得出来')
 assert.deepEqual(show([at('a','23:30')]),[['a',0,1,1410,1440]],'没写结束也不会画出当天')
 assert.deepEqual(show([at('a',''),at('b','乱写')]),[])
 assert.equal(lanes(Array.from({length:12},(_,i)=>at('x'+i,'09:00','10:00'))).at(-1).cols,12)
 assert.deepEqual(hours([]),[8,20]);assert.deepEqual(hours(lanes([at('a','06:30','07:00'),at('b','21:00','22:15')])),[6,23])
})

test('从 Excel 复制：引号里的换行和制表符是同一格，逗号表格也认，空行空列去掉',()=>{
 const {parseGrid}=page().CompanyUI._
 assert.deepEqual(parseGrid('客户\t备注\t\r\n春风\t"第一行\n第二行 ""引号"""\t\r\n\t\t\r\n'),[['客户','备注'],['春风','第一行\n第二行 "引号"']])
 assert.deepEqual(parseGrid('\ufeff客户,金额\n"张,李","1,200"'),[['客户','金额'],['张,李','1,200']])
 assert.deepEqual(parseGrid('客户，金额\n张三，5'),[['客户','金额'],['张三','5']])
 assert.deepEqual(parseGrid('尺寸\t数量\n5" 管\t3'),[['尺寸','数量'],['5" 管','3']],'格子中间的引号是内容')
 assert.deepEqual(parseGrid('a\t\t\tb'),[['a','','','b']],'中间的空列要留着，不然后面会错位')
 assert.deepEqual(parseGrid('甲\n乙\t丙'),[['甲',''],['乙','丙']])
 for(const x of ['','  \n \t ',null,undefined])assert.deepEqual(parseGrid(x),[])
})

test('认列：日期、金额、电话、数字各归各，编号和长数字不当数字',()=>{
 const {guessType:g,newColumn,finishing}=page().CompanyUI._
 assert.equal(g('到期日',['2026/3/5','2026年1月2日','']),'date')
 assert.equal(g('随便',['¥1,200','300元']),'money');assert.equal(g('金额',['1,200','300.5']),'money')
 assert.equal(g('数量',['12','3']),'number');assert.equal(g('编号',['12','3']),'text');assert.equal(g('货号码',['0012']),'text')
 assert.equal(g('卡',['6222020200112233445']),'text');assert.equal(g('联系',['13800138000','0571-88886666']),'phone')
 assert.equal(g('说明',['字'.repeat(61)]),'long');assert.equal(g('空',['','']),'text');assert.equal(g('混',['2026/3/5','下周']),'text');assert.equal(g('金额',['300','-','待定','1,200']),'money','横线和待定当没填');assert.equal(g('到期日',['2027/1/3','2027-1-9','明年']),'date');assert.equal(g('到期日',['2027/1/3','明年','再说']),'text');assert.equal(g('说法',['2027/1/3','2027-1-9','明年']),'text')
 const status=newColumn('+1','状态',['未收','已收','未收','']);assert.deepEqual(status,{key:'+1',name:'状态',type:'select',options:['未收','已收']})
 assert.deepEqual(newColumn('+1','状态',['未收','-','已收']).options,['未收','已收']);assert.equal(newColumn('+1','客户',['甲','乙','甲']).type,'text');assert.equal(newColumn('+1','状态',Array.from({length:20},(_,i)=>'第'+i)).type,'text')
 const due=()=>({key:'+0',name:'到期日期',type:'date'}),past=['2026/1/1','2026/2/1','2027/3/1']
 let list=[due(),{...status}];assert.deepEqual(finishing(list,()=>past),{field:'状态',values:['已收']});assert.equal(list[0].remind,7)
 list=[due()];assert.equal(finishing(list,()=>past),null);assert.equal(list[0].remind,undefined,'大多是过去的日子，又分不清办没办完，就不提醒')
 list=[due()];finishing(list,()=>['2027/1/1']);assert.equal(list[0].remind,7)
 list=[{key:'+0',name:'开票日期',type:'date'}];finishing(list,()=>['2027/1/1']);assert.equal(list[0].remind,undefined)
 list=[{key:'+1',name:'状态',type:'select',options:['未收','已付部分']}];assert.equal(finishing(list,()=>[]),null,'付了一部分不算办完')
})

test('对列：同名、带单位、备注都能对上，一列不会被占两次',()=>{
 const {matchColumn:m}=page().CompanyUI._,fields=[{key:'f1',name:'客户'},{key:'f2',name:'金额'},{key:'f3',name:'约定收款日'},{key:'note',name:'备注'}],none=new Set()
 assert.equal(m('客户',fields,none),'f1');assert.equal(m('金额（元）',fields,none),'f2');assert.equal(m('收款日',fields,none),'f3');assert.equal(m('备注',fields,none),'note')
 assert.equal(m('客户名称',fields,new Set(['f1'])),'');assert.equal(m('',fields,none),'');assert.equal(m('厂',fields,none),'')
})

test('导入前看清楚：看不懂的行说明原因，缺必填的不进，重名的不乱改，超过 24 列会提醒',()=>{
 const s=withRows([{客户:'春风',金额:100},{客户:'老周',金额:1},{客户:'老周',金额:2}]),ui=page(s),{plan,parseGrid}=ui.CompanyUI._,l=s.company.ledgers[0],k=name=>l.fields.find(f=>f.name===name).key
 const grid=parseGrid('客户\t金额\t收款\t备注\n春风\t200\t2027/1/5\t\n\t300\t\t\n新客\t一堆\t\t\n老周\t5\t\t\n\t\t\t只有备注')
 const p={id:l.id,grid,headed:true,map:[k('客户'),k('金额'),k('约定收款日'),'note'],match:k('客户')}
 const x=plan(p)
 assert.equal(x.total,5);assert.deepEqual(x.good,[{[k('客户')]:'春风',[k('金额')]:200,[k('约定收款日')]:'2027-01-05'}]);assert.deepEqual(x.lines,[0])
 assert.deepEqual(x.bad.map(v=>v.line),[3,4,5,6]);assert.match(x.bad[0].why,/「客户」是空的/);assert.match(x.bad[1].why,/金额/);assert.match(x.bad[2].why,/有 2 条「客户」一样的/);assert.match(x.bad[3].why,/「客户」是空的/)
 assert.equal(plan({...p,match:''}).bad.length,3,'全部当新的加时，重名不算问题')
 Object.assign(ui.CompanyUI._.ui,{paste:p});ui.CompanyUI.act('copyBad');assert.match(ui.calls.copied,/^客户\t金额\t收款\t备注\n\t300\t\t\n新客\t一堆/)
 const wide={id:'',grid:[Array.from({length:30},(_,i)=>'列'+i),Array(30).fill('x')],headed:true,map:Array(30).fill('+'),match:''}
 assert.equal(plan(wide).over,6);assert.equal(plan(wide).fresh.length,30)
 const twins=plan({id:'',grid:[['名称','名称',''],['a','b','c']],headed:true,map:['+','+','+'],match:''}).fresh.map(f=>f.name)
 assert.deepEqual(twins,['名称','名称 2','第 3 列'])
})

test('粘贴建台账：一路到记录都进去，顺序不变，状态和提醒按内容配好',async()=>{
 const ui=page(),{ui:mem}=ui.CompanyUI._
 await ui.CompanyUI.act('paste')
 assert.equal(ui.last().action,'coPaste:')
 await ui.send('coPaste:',{text:'客户\t欠款金额\t约定日期\t状态\n'+bad+'\t12,000\t2026/3/5\t未收\n老周\t3500\t2026/1/8\t已收\n张店\t800\t过完年\t未收\n小李\t待定\t-\t未收'})
 const map=ui.last();assert.equal(map.action,'coPasteGo:');safe(map.html);assert.match(text(map.html),/当作选项，「已收」算办完/);assert.match(text(map.html),/共 4 行，可以导入 4 行/);assert.match(text(map.html),/有 1 格写的不是日期或数字，原来的字会放进那一条的备注/)
 await assert.rejects(ui.send('coPasteGo:',{name:' '}),e=>e.field==='name'&&/起个名字/.test(e.message))
 await ui.send('coPasteGo:',{name:'客户欠款'})
 const l=ui.s.company.ledgers[0],k=x=>l.fields.find(f=>f.name===x).key
 assert.deepEqual(l.fields.map(f=>[f.name,f.type,f.remind]),[['客户','text',undefined],['欠款金额','money',undefined],['约定日期','date',7],['状态','select',undefined]])
 assert.deepEqual(l.done,{field:k('状态'),values:['已收']})
 assert.deepEqual(Company.table(ui.s,l.id,{day:d}).rows.map(r=>r.values[k('客户')]),[bad,'老周','张店','小李']);assert.equal(Company.table(ui.s,l.id,{day:d}).rows[2].note,'约定日期：过完年')
 assert.equal(ui.calls.notice.at(-1),'已导入 4 行');assert.equal(mem.paste,null)
 const html=ui.CompanyUI.ledgers();safe(html);assert.match(text(html),/过期 296 天/);assert.match(text(html),/合计 4 条 16,300\.00/);assert.match(text(html),/还没了结 3 条，欠款金额 12,800\.00/)
})

test('导入到一半断网：说清进了多少，再按一次只补没进去的，不重复建台账',async()=>{
 const ui=page(),rows=Array.from({length:1200},(_,i)=>'客户'+i+'\t'+(i+1)).join('\n')
 await ui.CompanyUI.act('paste');await ui.send('coPaste:',{text:'客户\t金额\n'+rows})
 let sent=0;ui.hooks.fail=c=>c.type==='c-entries'&&++sent===2
 await assert.rejects(ui.send('coPasteGo:',{name:'往来'}),/^Error: 后面 500 行已经导入，前面 700 行没有成功：网络断了/)
 const l=ui.s.company.ledgers[0]
 assert.equal(ui.last().action,'coPasteGo:'+l.id,'表格重新打开，接着导');assert.match(text(ui.last().html),/共 700 行，可以导入 700 行/)
 ui.hooks.fail=null;await ui.send('coPasteGo:'+l.id,{})
 assert.equal(ui.s.company.ledgers.length,1);assert.equal(l.fields.length,2)
 const names=Company.table(ui.s,l.id,{limit:20000,day:d}).rows.map(r=>r.values[l.fields[0].key])
 assert.deepEqual(names,Array.from({length:1200},(_,i)=>'客户'+i))
 // The very first step failing leaves nothing behind.
 const two=page();await two.CompanyUI.act('paste');await two.send('coPaste:',{text:'客户\t金额\n甲\t1'});two.hooks.fail=()=>true
 await assert.rejects(two.send('coPasteGo:',{name:'往来'}),/网络断了/);assert.equal(two.s.company.ledgers.length,0);assert(two.CompanyUI._.ui.paste.grid.length)
})

test('贴得太多、贴空的，都说得明白',async()=>{
 const ui=page();await ui.CompanyUI.act('paste')
 await assert.rejects(ui.send('coPaste:',{text:' \n '}),/没有看到内容/)
 await assert.rejects(ui.send('coPaste:',{text:Array(41).fill('a').join('\t')}),/超过 40 列/)
 await assert.rejects(ui.send('coPaste:',{text:Array(5002).fill('a').join('\n')}),/超过 5000 行/)
 await assert.rejects(ui.send('coPaste:',{text:'字'.repeat(3000001)}),/贴得太多/)
 assert.equal(ui.s.company.ledgers.length,0)
})

test('改列：去掉的列要点名，重名、没选项、没列都拦住，改名后办完规则还在',async()=>{
 const s=withRows([{客户:'春风',金额:100}]),ui=page(s),l=s.company.ledgers[0],{ledgerCommand,ui:mem}=ui.CompanyUI._
 await ui.CompanyUI.act('ledgerEdit',l.id)
 assert.match(ui.last().html,/还有记录，所以不能删除整本/)
 await assert.rejects(ui.CompanyUI.act('fieldDrop','0'),/「客户」这一列里还有内容，不能去掉/)
 await ui.CompanyUI.act('fieldDrop','2');mem.ledger.fields[2].name='收没收';mem.ledger.done.field='收没收'
 const c=ledgerCommand('应收款','',mem.ledger)
 assert.deepEqual(c.remove,[l.fields[2].key]);assert.deepEqual(c.done,{field:l.fields[3].key,values:['已收']})
 await ui.send('coLedger:'+l.id,{name:'应收款',about:''})
 assert.deepEqual(ui.s.company.ledgers[0].fields.map(f=>f.name),['客户','金额','收没收']);assert.deepEqual(ui.s.company.ledgers[0].done.values,['已收'])
 const f=(name,type='text',more={})=>({key:'',name,type,options:'',remind:'',required:false,...more})
 assert.throws(()=>ledgerCommand('','',{fields:[f('a')]}),/起个名字/);assert.throws(()=>ledgerCommand('甲','',{fields:[f(' ')]}),/至少要有一列/)
 assert.throws(()=>ledgerCommand('甲','',{fields:[f('a'),f('a')]}),/两列都叫「a」/);assert.throws(()=>ledgerCommand('甲','',{fields:[f('状态','select')]}),/还没写可以选什么/)
 assert.deepEqual(ledgerCommand('甲','',{fields:[f('状态','select',{options:'未收、已收，已收'})],done:{field:'状态',values:['已收','没有的']}}).done,{field:'状态',values:['已收']})
})

test('现成的样式都建得起来，列、提醒、办完规则没有写错的',async()=>{
 const {starts}=page().CompanyUI._
 assert(starts.length>=8)
 for(const [i,x] of starts.entries()){
  const ui=page();await ui.CompanyUI.act('start',String(i))
  await ui.send(ui.last().action,{name:x.name,about:x.about})
  const l=ui.s.company.ledgers[0];assert.equal(l.name,x.name);assert.deepEqual(l.fields.map(f=>f.name),x.fields.map(f=>f.name))
  if(x.done){assert.equal(l.fields.find(f=>f.key===l.done.field).name,x.done[0]);assert.deepEqual(l.done.values,x.done[1])}
  assert.match(ui.CompanyUI.ledgers(),/还没有内容/)
 }
})

test('一条记录：填错的停在那一格，没改就不写，清空的真清空，归档能撤回',async()=>{
 const s=withRows([{客户:'春风',金额:100,约定收款日:'2026-12-28',状态:'未收'}]),ui=page(s),l=s.company.ledgers[0],e=s.company.entries[0]
 await ui.CompanyUI.act('entry',e.id);assert.equal(ui.last().action,'coEntry:'+l.id+':'+e.id)
 const now={v0:'春风',v1:'100',v2:'2026-12-28',v3:'未收',note:''}
 await assert.rejects(ui.send(ui.last().action,{...now,v1:'很多'}),x=>x.field==='v1'&&/金额/.test(x.message))
 await ui.send(ui.last().action,now);assert.equal(ui.calls.save.length,0);assert.equal(ui.calls.notice.at(-1),'没有改动')
 await ui.send(ui.last().action,{...now,v1:'1.2万',v2:'',note:'先付一半'})
 const got=ui.s.company.entries[0];assert.equal(got.values[l.fields[1].key],12000);assert.equal(got.values[l.fields[2].key]??'','');assert.equal(got.note,'先付一半')
 await assert.rejects(ui.send('coEntry:'+l.id+':',{v0:'',v1:'',v2:'',v3:'',note:'只有备注'}),/至少填一项/)
 await ui.CompanyUI.act('entryOld',e.id);assert(ui.s.company.entries[0].archived);await ui.calls.undo();assert(!ui.s.company.entries[0].archived)
 await ui.CompanyUI.act('entryOld',e.id);await ui.CompanyUI.act('entry',e.id);assert.match(ui.last().html,/已经归档/)
 await assert.rejects(ui.CompanyUI.act('entry','没有这条'),/已经不在了/)
})

test('重复的日程：只改这一次，其他几次不动；整个系列一起改；没改就不写',async()=>{
 const s=put(emptyState(),{type:'c-event',title:'晨会',on:'2026-12-21',start:'09:00',end:'09:15',repeat:'daily'}),ui=page(s),id=s.company.events[0].id
 const v={scope:'one',title:'晨会',on:d,start:'09:00',end:'09:15',place:'',people:'',repeat:'daily',until:'',remind:'',project:'',note:''}
 await ui.CompanyUI.act('event',id,{dataset:{on:d}});assert.equal(ui.last().action,'coEvent:'+id+':'+d);assert.match(ui.last().html,/只改 12月26日 这一次/)
 await ui.send('coEvent:'+id+':'+d,v);assert.equal(ui.calls.save.length,0);assert.equal(ui.calls.notice.at(-1),'没有改动')
 await ui.send('coEvent:'+id+':'+d,{...v,start:'10:00',end:'10:30'})
 const day=x=>Company.agenda(ui.s,x,x,d).flatMap(g=>g.items).filter(x=>x.status!=='cancelled').map(x=>x.start)
 assert.deepEqual(day(d),['10:00']);assert.deepEqual(day(shift(d,1)),['09:00'])
 await ui.send('coEvent:'+id+':'+shift(d,1),{...v,scope:'all',on:'2026-12-21',start:'08:30',end:'08:45'})
 assert.deepEqual(day(shift(d,1)),['08:30']);assert.deepEqual(day(d),['10:00'],'单独改过的那一次不跟着变')
 await ui.CompanyUI.act('evDone',id,{dataset:{on:shift(d,1)}});assert.deepEqual(ui.s.company.events.find(x=>x.id===id).dones,[shift(d,1)])
 await ui.CompanyUI.act('evCancel',id,{dataset:{on:shift(d,2)}});assert.deepEqual(day(shift(d,2)),[]);await ui.calls.undo();assert.deepEqual(day(shift(d,2)),['08:30'])
 ui.hooks.sure=false;await ui.CompanyUI.act('evCancelAll',id);assert.deepEqual(day(shift(d,3)),['08:30'])
 ui.hooks.sure=true;await ui.CompanyUI.act('evCancelAll',id);assert.deepEqual(day(shift(d,3)),[]);assert.deepEqual(day(d),['10:00'])
})

test('加日程：空的、日期不对、时间倒着、截止太早都停在那一格；晚上跨过半夜可以',async()=>{
 const ui=page(),v={title:'见客户',on:d,start:'14:00',end:'15:00',place:'',people:'张三，李四、张三',repeat:'',until:'',remind:'1',project:'',note:''}
 for(const [more,name] of [[{title:' '},'title'],[{on:'2026-02-30'},'on'],[{start:''},'start'],[{end:'13:00'},'end'],[{repeat:'weekly',until:'2026-01-01'},'until']])await assert.rejects(ui.send('coEvent::',{...v,...more}),e=>e.field===name&&/^[\u4e00-\u9fff]/.test(e.message),name)
 assert.equal(ui.calls.save.length,0)
 await ui.send('coEvent::',v);const e=ui.s.company.events[0];assert.deepEqual(e.who,['张三','李四']);assert.equal(e.remind,1)
 await ui.send('coEvent::',{...v,title:'盘点',start:'22:30',end:'00:30'});assert.equal(ui.s.company.events.length,2)
})

test('接入的日历：订阅来的只能看，文件导入的可以改；链接不对先说清楚',async()=>{
 const s=put(emptyState(),{type:'c-event',title:'订阅的',on:d},{type:'c-event',title:'文件的',on:d}),of=t=>s.company.events.find(x=>x.title===t)
 of('订阅的').source='cal:web';of('文件的').source='cal:file'
 const ui=page(s);ui.hooks.api=()=>({items:[{id:'web',kind:'calendar',name:'手机'},{id:'file',kind:'file',name:'旧的'}]})
 await ui.CompanyUI.act('event',of('订阅的').id);assert.equal(ui.last().action,'');assert.match(ui.last().html,/请在原来的日历里改/)
 await ui.CompanyUI.act('event',of('文件的').id);assert.match(ui.last().action,/^coEvent:/)
 await ui.CompanyUI.act('ics');const ics=await ui.calls.download[0].blob.text();assert.match(ics,/SUMMARY:文件的/);assert.doesNotMatch(ics,/订阅的/);assert.match(ui.calls.notice.at(-1),/已导出 1 条日程，从别的日历接进来的没有重复导出/)
 const el=(url,name='')=>({form:{elements:{url:{value:url},name:{value:name}}}})
 for(const url of ['','不是链接','http://a.com/x.ics','ftp://a.com/x']){ui.hooks.els=el(url);await assert.rejects(ui.CompanyUI.act('subscribe'),e=>e.field==='url',url)}
 ui.hooks.els=el('webcal://p01.example.com/cal.ics','家里');await ui.CompanyUI.act('subscribe')
 assert.deepEqual(ui.calls.api.at(-1),['brain/sources',{op:'add-calendar',url:'https://p01.example.com/cal.ics',name:'家里'}])
 ui.hooks.api=()=>{throw Error('连不上这个日历，过一会儿会自动再试')};ui.hooks.els=el('https://a.example.com/x.ics')
 await assert.rejects(ui.CompanyUI.act('subscribe'),/过一会儿再接一次/)
})

test('导出 .ics 再读回来：标点、换行、重复、跳过的日子、跨半夜都不变，每行不超过 75 字节',()=>{
 const {icsText}=page().CompanyUI._
 const base={who:[],place:'',note:'',repeat:'',until:'',skips:[],status:''}
 const events=[
  {...base,id:'a',title:'谈合同；价格, 付款\\方式',on:d,start:'14:00',end:'15:30',place:'万象城，3 楼',who:['张三'],note:'第一行\n第二行'},
  {...base,id:'b',title:'长'.repeat(100)+'😀',on:'2026-12-31'},
  {...base,id:'c',title:'双周会',on:'2026-12-07',start:'09:00',end:'10:00',repeat:'biweekly',until:'2027-02-01',skips:['2026-12-21']},
  {...base,id:'e',title:'盘点',on:d,start:'22:30',end:'00:30'},
  {...base,id:'f',title:'没写结束',on:d,start:'23:30'}]
 const ics=icsText(events,'20261226T000000Z')
 for(const line of ics.split('\r\n'))assert(Buffer.byteLength(line)<=75,line)
 const got=parseICS(ics,{from:'2026-12-01',to:'2027-03-01',zone:'Asia/Shanghai'}),list=Array.isArray(got)?got:got.events,find=t=>list.find(x=>x.title.startsWith(t))
 assert.equal(list.length,5)
 const a=find('谈合同');assert.equal(a.title,events[0].title);assert.equal(a.on,d);assert.equal(a.start,'14:00');assert.equal(a.end,'15:30');assert.equal(a.place,'万象城，3 楼');assert.match(a.note,/和：张三\n第一行\n第二行/)
 const b=find('长');assert.equal(b.title,events[1].title);assert.equal(b.start,'')
 const c=find('双周会');assert.equal(c.repeat,'biweekly');assert.equal(c.until,'2027-02-01');assert.deepEqual(c.skips,['2026-12-21'])
 const e=find('盘点');assert.deepEqual([e.on,e.start,e.end],[d,'22:30','00:30'])
 const f=find('没写结束');assert.deepEqual([f.start,f.end],['23:30','00:30'])
})

test('导出表格：Excel 不会把内容当公式跑，负数还是数字，中文不乱码',()=>{
 const ui=page(withRows([{客户:'=HYPERLINK("http://x")',金额:-1234.5,状态:'未收'},{客户:'a,"b"',金额:0,约定收款日:d}])),{csvCell,csvText}=ui.CompanyUI._,l=ui.s.company.ledgers[0]
 assert.equal(csvCell('=1+1'),"'=1+1");assert.equal(csvCell('+86 138'),"'+86 138");assert.equal(csvCell('@x'),"'@x");assert.equal(csvCell('-12.5'),'-12.5');assert.equal(csvCell(null),'')
 const out=csvText(l,Company.table(ui.s,l.id,{day:d}).rows)
 assert(out.startsWith('\ufeff客户,金额,约定收款日,状态\r\n'));assert(out.includes('"\'=HYPERLINK(""http://x"")",-1234.5,,未收\r\n'));assert(out.includes('"a,""b""",0,2026-12-26,\r\n'))
})

test('名字里写代码也只当文字：日程、台账、首页、表单、档案都一样',async()=>{
 let s=put(emptyState(),{type:'c-event',title:bad,on:d,start:'09:00',place:bad,who:[bad.slice(0,20)],note:bad},{type:'c-event',title:'全天'+bad,on:shift(d,1)},{type:'c-event',title:'远'+bad,on:shift(d,3),remind:7},{type:'c-profile',set:{industry:bad,about:bad}})
 s=put(s,{type:'c-ledger',name:'甲'+bad.slice(0,20),about:bad,fields:[{name:'<b>坏',required:true},{name:'到期',type:'date',remind:7},{name:'状态',type:'select',options:['<b>坏','好"\'']}]})
 const l=s.company.ledgers[0],k=l.fields.map(f=>f.key);s=put(s,{type:'c-entry',ledger:l.id,values:{[k[0]]:bad,[k[1]]:shift(d,2),[k[2]]:'<b>坏'},note:bad})
 const ui=page(s,{files:['settings.js','company-ui.js']}),C=ui.CompanyUI;ui.hooks.els={form:{elements:{}}}
 for(const [name,html] of [['日程',C.calendar()],['总览',C.ledgers()],['首页日程',C.homeAgenda()],['首页提醒',C.homeAlerts()]]){safe(html,name);assert(text(html).includes('<img src=x onerror=alert(1)>'),name+'要能看到原文')}
 await C.act('ledger',l.id);safe(C.ledgers(),'台账');await C.act('sort',k[0]);safe(C.ledgers())
 for(const [a,z] of [['entry',ui.s.company.entries[0].id],['entryNew',l.id],['ledgerEdit',l.id],['event',ui.s.company.events[0].id],['day',d],['profile',''],['ledgerNew','']]){await C.act(a,z);safe(ui.last().html,a)}
 ui.view=11;ui.Settings.enter();ui.Settings.open('company');safe(ui.Settings.page(),'设置')
})

test('还没有内容、旧记录没有公司这部分：都打得开，并给出下一步',async()=>{
 const old=emptyState();delete old.company
 for(const s of [emptyState(),old]){
  const ui=page(s),cal=ui.CompanyUI.calendar(),led=ui.CompanyUI.ledgers()
  assert.match(cal,/还没有日程/);assert.match(cal,/data-act="co:new"/);assert.match(cal,/data-act="co:ask:calendar"/);assert.match(cal,/12月21日 到 12月27日/)
  assert.match(led,/还没有台账/);assert.match(led,/data-act="co:ledgerNew"/);assert.match(led,/data-act="co:library"/)
  assert.match(ui.CompanyUI.homeAgenda(),/今天和明天没有安排/);assert.equal(ui.CompanyUI.homeAlerts(),'')
  await ui.CompanyUI.act('ask','ledger');assert.match(ui.calls.chat[0].text,/建成台账/);assert(!ui.calls.chat[0].send,'只替老板写好，发不发由老板定')
 }
 // Without the assistant the page still works and offers nothing that would fail.
 const alone=page(emptyState(),{assistant:false});assert.doesNotMatch(alone.CompanyUI.calendar()+alone.CompanyUI.ledgers(),/co:ask/)
 await assert.rejects(alone.CompanyUI.act('没有这个'),/请刷新后再试/)
})

test('首页两块：先今天后明天，超过五项收起；快到期的带天数，办完的不再出现',()=>{
 let s=emptyState();for(let i=0;i<7;i++)s=put(s,{type:'c-event',title:'明天第'+i,on:shift(d,1),start:'1'+i+':00'})
 const ui=page(s),html=text(ui.CompanyUI.homeAgenda());assert.match(html,/明天 .*明天第0/);assert.match(html,/还有 2 项/)
 const two=page(withRows([{客户:'过期的',金额:1,约定收款日:shift(d,-2),状态:'未收'},{客户:'收过的',金额:1,约定收款日:shift(d,-2),状态:'已收'},{客户:'快到的',金额:1,约定收款日:shift(d,1),状态:'未收'},{客户:'还早的',金额:1,约定收款日:shift(d,60),状态:'未收'}]))
 const due=text(two.CompanyUI.homeAlerts());assert.match(due,/快到期 2 条/);assert.match(due,/过期 2 天 过期的/);assert.match(due,/明天到期 快到的/);assert.doesNotMatch(due,/收过的|还早的/)
})

test('台账页：排序三下回到原样，选项筛选，只看要处理的，归档的另外看',async()=>{
 const s=withRows([{客户:'甲',金额:300,约定收款日:shift(d,-1),状态:'未收'},{客户:'乙',金额:100,状态:'已收'},{客户:'丙',金额:200,状态:'未收'}]),ui=page(s),C=ui.CompanyUI,l=s.company.ledgers[0],k=x=>l.fields.find(f=>f.name===x).key
 await C.act('ledger',l.id);assert.equal(ui.history.state.ledger,l.id)
 const order=()=>[...C.ledgers().matchAll(/class="coRowOpen"[^>]*>([^<]*)</g)].map(m=>m[1]).join('')
 assert.equal(order(),'甲乙丙')
 await C.act('sort',k('金额'));assert.equal(order(),'乙丙甲');assert.match(C.ledgers(),/aria-sort="ascending"/)
 await C.act('sort',k('金额'));assert.equal(order(),'甲丙乙');await C.act('sort',k('金额'));assert.equal(order(),'甲乙丙')
 C._.ui.view.where[k('状态')]='未收';assert.equal(order(),'甲丙');assert.match(text(C.ledgers()),/合计 2 条 500\.00/)
 await C.act('clear');await C.act('onlyDue');assert.equal(order(),'甲');await C.act('clear')
 C._.ui.view.q='丙';assert.equal(order(),'丙');C._.ui.view.q='没有的';assert.match(C.ledgers(),/没有符合条件的记录/);await C.act('clear')
 await C.act('entryOld',s.company.entries.find(e=>e.values[k('客户')]==='乙').id);assert.equal(order(),'甲丙');await C.act('onlyOld');assert.equal(order(),'乙')
 await C.act('onlyOld');await C.act('csv',l.id);assert.equal(ui.calls.download[0].name,'应收款-'+d+'.csv')
 await C.act('ledgers');assert.equal(ui.history.state.ledger,undefined);assert.match(C.ledgers(),/class="coLeds"/)
})

test('公司档案：只写改过的，没改就不写',async()=>{
 const ui=page(put(emptyState(),{type:'c-profile',set:{industry:'火锅店'}})),v={industry:'火锅店',about:'',products:'',customers:'',goals:'',address:'',style:''}
 ui.hooks.els={form:{elements:{}}};await ui.CompanyUI.act('profile');await ui.send('coProfile',v);assert.equal(ui.calls.save.length,0);assert.equal(ui.calls.notice.at(-1),'没有改动')
 await ui.send('coProfile',{...v,goals:'再开一家店'});assert.deepEqual(ui.calls.save,[{type:'c-profile',set:{goals:'再开一家店'}}]);assert.equal(ui.s.company.profile.industry,'火锅店')
})

test('设置：登记过的每一项都找得到，没人认领的也在「其他」里',()=>{
 const ui=page(emptyState(),{files:['settings.js','memory-ui.js','company-ui.js']}),S=ui.Settings
 for(const id of ['log','start','agent','provision','managed','watch','import','connect','ai','later'])S.register({id,title:'甲'+id,render:()=>'<p>内容'+id+'</p>'})
 ui.view=11;S.enter()
 const all=S.sections().map(x=>x.id),seen=new Set(),groups=[...S.page().matchAll(/data-act="setGo:([a-z]+)" data-key="nav-/g)].map(m=>m[1])
 assert(groups.length>=8)
 for(const g of groups){
  S.open(g);const html=S.page();assert.match(html,/aria-current="true"/,g);assert.doesNotMatch(html,/暂时打不开[^<]*/,g)
  for(const m of html.matchAll(/id="set-([a-z0-9-]+)" data-key/g))seen.add(m[1])
  for(const m of html.matchAll(/data-key="idx-([a-z0-9-]+)"/g))seen.add(m[1])
 }
 assert.deepEqual(all.filter(id=>!seen.has(id)),[])
 S.open('later');assert.match(S.page(),/内容later/)
 S.open('没有这一项');assert.match(S.page(),/set-brand/)
 // One broken section must not take the page with it.
 S.register({id:'log',title:'坏了',render(){throw Error('坏了')}});const err=console.error;console.error=()=>{};try{S.open('log');assert.match(S.page(),/这一部分暂时打不开/)}finally{console.error=err}
})

test('设置里的规矩：加、改、删都留在这一页，内容只当文字',async()=>{
 const ui=page(put(emptyState(),{type:'memory-add',text:bad,tags:['报价'],weight:3}),{files:['settings.js','memory-ui.js']}),M=ui.MemoryUI
 ui.view=11;ui.hooks.els={'set-notes':{}}
 const html=M.section();safe(html);assert(text(html).includes(bad));assert.match(html,/oMemAdd/)
 const id=ui.s.memory[0].id
 await M.act('oMemW',id,'1');assert.equal(ui.s.memory[0].weight,1);assert.equal(ui.calls.box.length,0,'不弹出另一层')
 await M.submit(id,{text:'报价单一律发 PDF',tags:'报价',weight:'2'});assert.equal(ui.s.memory[0].text,'报价单一律发 PDF')
 await assert.rejects(M.submit('',{text:'  '}),/写下要记住的事/)
 await M.act('oMemDel',id);assert.equal(ui.s.memory.length,0);await ui.calls.undo();assert.equal(ui.s.memory.length,1)
})

test('五千条也不卡：表格先显示六十条，合计算全部',async()=>{
 let s=put(emptyState(),owed);const l=s.company.ledgers[0]
 for(let i=0;i<10;i++)s=put(s,{type:'c-entries',ledger:l.id,rows:Array.from({length:500},(_,j)=>({客户:'客户'+i+'-'+j,金额:1,约定收款日:shift(d,j-250),状态:'未收'}))})
 const ui=page(fill(s));await ui.CompanyUI.act('ledger',l.id)
 const t=performance.now(),html=ui.CompanyUI.ledgers(),ms=performance.now()-t
 assert.equal((html.match(/class="coRowOpen"/g)||[]).length,60);assert.match(text(html),/合计 5000 条 5,000\.00/);assert.match(text(html),/显示前 60 条，共 5000 条/)
 assert(ms<1500,'用了 '+Math.round(ms)+' 毫秒')
 await ui.CompanyUI.act('ledgers');const over=ui.CompanyUI.ledgers();assert.equal((over.match(/coAlert/g)||[]).length,5,'总览只列最急的五条');assert.match(text(over),/看全部 \d+ 条/)
})

test('页面上的字：没有所里、主理人这类只属于设计公司的说法，也不出现内部名字',()=>{
 for(const f of ['company-ui.js','settings.js','memory-ui.js']){
  const said=read(f).split('\n').filter(x=>!/^\s*\/\//.test(x)).join('\n')
  assert.doesNotMatch(said,/设计所|所里|主理人|请先/,f)
  for(const m of said.matchAll(/'([^'\n]*[\u4e00-\u9fff][^'\n]*)'/g))assert.doesNotMatch(m[1],/！|c-event|c-entry|ledger|token/i,f+'：'+m[1])
 }
})
