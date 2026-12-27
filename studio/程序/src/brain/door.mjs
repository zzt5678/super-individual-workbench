// 台账口子: how a program the assistant built gets at records of the workbench. docs/brain.md §14.
//
// A small server of its own on 127.0.0.1. It never looks at a login: a program shows the key it was started with, and the
// key stands for exactly what the boss agreed to on a card – these ledgers, these columns, these rows, look or change.
// Tasks, events and projects are written through the assistant's own tools, so names, dates and hand-overs work the same.
// Every write is an ordinary command (store.apply). What it changed is kept here, step by step: a program that writes all
// day would otherwise push the boss's own last steps out of 撤回.
import {createServer} from 'node:http'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {Company} from '../company.mjs'
import {change,ensure,stepOf,today} from '../domain.mjs'
import {allWork,runTool} from './tools.mjs'
const J=JSON.stringify,P=(t,f)=>{try{return JSON.parse(t)??f}catch{return f}}
const list=v=>Array.isArray(v)?v:[]
const one=t=>String(t??'').replace(/\s+/g,' ').trim()
const cut=(t,n)=>{const v=[...one(t)];return v.length>n?v.slice(0,n-1).join('')+'…':v.join('')}
const key=t=>one(t).normalize('NFKC').toLowerCase().replace(/\s+/g,'')
const NOTE='备注',ROWS=20000,BODY=20*1024*1024
const OP={'=':'是','!=':'不是','>':'大于','>=':'不小于','<':'小于','<=':'不大于',has:'含有',empty:'没填',filled:'填了'}
const shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*864e5).toISOString().slice(0,10)
// Everything else a program may need. `more` is left out until it is asked for by name: a project's description often
// holds the contract price. Rows are written by the tool the assistant uses itself: put() says which call that is.
const same=(a,b)=>key(Array.isArray(a)?a.join('、'):a)===key(Array.isArray(b)?b.join('、'):b)
const VIEWS={
 项目:{columns:['名称','类别','面积','阶段','全部阶段','下一步','负责人','客户','已交付'],more:['说明','动态'],fixed:['全部阶段','已交付'],
  rows:s=>{const all=Company.phasesOf(s);return list(s.projects).map(p=>({id:p.id,名称:p.name,类别:p.type||'',面积:p.size??'',阶段:p.phase||'',全部阶段:all.includes(p.phase)||!p.phase?all:[...all,p.phase],下一步:p.next||'',负责人:named(s,p.owner),客户:p.client||'',已交付:p.closed||'',说明:p.brief||'',动态:list(s.notes).filter(n=>n.project===p.id).slice(0,30).map(n=>(n.on||'')+' '+n.body)}))},
  put(r,old){
   const v=args(r,{名称:'name',类别:'type',面积:'size',阶段:'phase',下一步:'next',负责人:'owner',客户:'client',说明:'about'});if(v.size!==undefined)v.size=Number(v.size)||undefined
   const calls=Object.keys(v).length?[['save_project',old?{action:'update',project:old.id,...v}:{action:'create',...v}]]:[]
   if(r.动态)calls.push(['save_project',{action:'note',project:old?old.id:r.名称,note:String(r.动态),source:'客户要求'}]);return calls
  }},
 任务:{columns:['标题','谁办','项目','截止日','状态','逾期','办完日期'],more:['说明'],fixed:['逾期','办完日期'],
  rows:(s,day)=>allWork(s,day).map(x=>({id:x.id,ref:x.ref,标题:x.title,谁办:x.who||'',项目:x.projectName||'',截止日:x.due||'',状态:x.state,逾期:!!x.late,办完日期:x.open?'':x.finished||'',说明:x.rec?.description||x.rec?.body||''})),
  put(r,old){
   const v=args(r,{标题:'title',谁办:'who',项目:'project',截止日:'due',说明:'detail'});if(!old)return [['add_work',{items:[{...v,again:true}]}]]
   const to=r.状态===undefined?'':STATE.find(([re])=>re.test(String(r.状态)))?.[1];ensure(r.状态===undefined||to,'状态能写：办完、交回、卡住、作废、重新打开')
   // With a new state, the words are what goes with it, not a new request.
   if(to){const {detail,...rest}=v;return [...(Object.keys(rest).length?[['update_work',{ref:old.ref,action:'edit',...rest}]]:[]),['update_work',{ref:old.ref,action:to,...(detail?{note:detail}:to==='received'||to==='blocked'?{note:String(r.状态)}:{})}]]}
   return [['update_work',{ref:old.ref,action:'edit',...v,...(v.due===''?{due:'不限'}:{})}]]
  },drop:old=>[['update_work',{ref:old.ref,action:'cancel'}]]},
 日程:{columns:['标题','日期','开始','结束','地点','和谁','项目'],more:['备注'],fixed:[],
  rows:(s,day)=>Company.agenda(s,shift(day,-31),shift(day,92),day).flatMap(d=>d.items.filter(i=>i.kind==='event').map(i=>({id:i.id+'@'+d.date,ref:'event:'+i.id,on:d.date,again:!!list(s.company?.events).find(e=>e.id===i.id)?.repeat,标题:i.title,日期:d.date,开始:i.start,结束:i.end,地点:i.place,和谁:list(i.who),项目:i.projectName||projectIn(s,i.title,i.place),备注:i.note||''}))),
  put(r,old){const v=args(r,{标题:'title',日期:'on',开始:'start',结束:'end',地点:'place',和谁:'who',项目:'project',备注:'note'});if(v.who!==undefined)v.who=(Array.isArray(v.who)?v.who:String(v.who).split(/[、,，]/)).map(one).filter(Boolean);return [['schedule',{items:[old?{action:'edit',ref:old.ref,...(old.again?{only_on:old.on}:{}),...v}:{...v,again:true}]}]]},
  drop:old=>[['schedule',{items:[{action:'cancel',ref:old.ref,...(old.again?{only_on:old.on}:{})}]}]]},
 员工:{columns:['姓名','岗位'],more:[],fixed:['姓名','岗位'],rows:s=>list(s.people).filter(p=>!p.left).map(p=>({id:p.id,姓名:p.name,岗位:p.role||p.job||''}))}
}
const STATE=[[/卡|受阻/,'blocked'],[/作废|取消/,'cancel'],[/重新|恢复/,'restore'],[/交回|待验收/,'received'],[/办完|完成|做完|通过/,'done']]
const args=(r,names)=>Object.fromEntries(Object.entries(names).filter(([k])=>r[k]!==undefined&&r[k]!==null).map(([k,n])=>[n,typeof r[k]==='string'?r[k].trim():Array.isArray(r[k])?r[k]:String(r[k])]))
const named=(s,id)=>!id?'':id==='self'?'老板':list(s.people).find(p=>p.id===id)?.name||''
// 「明天」 and 「本月底」 move with the day, the way they do in a ledger; 2026-12 is the whole month.
const DATES=new Set(['截止日','日期','办完日期']),dated=(v,day)=>/^\d{4}-\d{2}$/.test(String(v))?String(v):Company.readDay(v,day)||''
// One condition on a row that is already in plain words.
function passes(row,{field,op='=',value},day=''){
 if(day&&DATES.has(field)&&!['empty','filled','has'].includes(op)){
  const v=String(row[field]||''),t=x=>dated(x,day),m=x=>x.length===7;if(!v)return op==='!='
  if(op==='='||op==='!=')return (Array.isArray(value)?value:[value]).some(x=>t(x)&&v.startsWith(t(x)))===(op==='=')
  const x=t(value),a=m(x)?v.slice(0,7):v;return !!x&&(op==='>'?a>x:op==='>='?a>=x:op==='<'?a<x:a<=x)
 }
 const v=row[field],has=v!==''&&v!==undefined&&v!==null&&!(Array.isArray(v)&&!v.length),same=x=>key(v===true?'是':v===false?'否':v)===key(x===true?'是':x===false?'否':x)
 if(op==='empty')return !has;if(op==='filled')return has
 if(op==='=')return list(value).length?value.some(same):same(value)
 if(op==='!=')return !(list(value).length?value.some(same):same(value))
 if(op==='has')return key(v).includes(key(value))
 const [a,b]=typeof v==='number'?[v,Number(value)]:[String(v??''),String(value??'')];return has&&(op==='>'?a>b:op==='>='?a>=b:op==='<'?a<b:a<=b)
}
const ledgerOf=(s,id)=>list(s.company?.ledgers).find(l=>l.id===id)
const nameOf=(s,o)=>o.as||(o.view?'':ledgerOf(s,o.ledger)?.name)||o.name
// A ledger may have a real column called 备注; it comes before the note every record has besides its columns.
const side=l=>!Company.column(l,NOTE)
// A limit to one project or person is kept by its number, so that a new name does not lock anybody out.
// 「云栖苑1203」 as the place of an event says which project it is, also when nobody linked it. Two names in it say nothing.
const projectIn=(s,...words)=>{const text=key(words.join(' ')),hit=list(s.projects).filter(p=>key(p.name).length>1&&text.includes(key(p.name)));return hit.length===1?hit[0].name:''}
// The names the assistant's own tools use for the same columns.
const SAME={name:['名称','标题'],title:['标题','名称'],project:['项目'],phase:['阶段'],next:['下一步'],owner:['负责人','谁办'],who:['谁办','和谁'],due:['截止日'],date:['日期'],start:['开始'],end:['结束'],place:['地点'],status:['状态'],note:['备注']}
const LINKS={项目:{名称:'projects',负责人:'people'},任务:{项目:'projects',谁办:'people'},日程:{项目:'projects'}}
const linkOf=(s,o,field)=>o.view?LINKS[o.view]?.[field]:{project:'projects',person:'people'}[ledgerOf(s,o.ledger)?.fields.find(f=>f.key===field)?.type]
const bind=(s,o)=>({...o,where:o.where.map(c=>{const pool=['=','!='].includes(c.op)&&linkOf(s,o,c.field);if(!pool)return c;const ids=(Array.isArray(c.value)?c.value:[c.value]).map(v=>list(s[pool]).find(x=>x.id===v||key(x.name)===key(v))?.id||'');return ids.some(Boolean)?{...c,ids}:c})})
const live=(s,o)=>o.where.some(c=>c.ids)?{...o,where:o.where.map(c=>{if(!c.ids)return c;const pool=list(s[linkOf(s,o,c.field)]),now=(Array.isArray(c.value)?c.value:[c.value]).map((v,i)=>pool.find(x=>x.id===c.ids[i])?.name||v),{ids,...rest}=c;return {...rest,value:Array.isArray(c.value)?now:now[0]}})}:o
// What the assistant asks for, checked against what there is. Columns are kept by their inner key: a renamed one stays
// the same, one that is gone shuts the door instead of widening it.
export function resolve(state,wants,day){
 const out=[]
 for(const w of list(wants)){
  const name=one(w?.name);ensure(name,'写明要用哪本台账，或者 项目、任务、日程')
  const l=Company.ledger(state,name),view=!l||key(l.name)!==key(name)?Object.keys(VIEWS).find(k=>key(k)===key(name)):'';let x
  if(view){
   ensure(!w.write||VIEWS[view].put,'「'+view+'」只能看')
   const all=[...VIEWS[view].columns,...VIEWS[view].more],has=n=>{const c=all.find(c=>key(c)===key(n))||SAME[key(n)]?.find(c=>all.includes(c));ensure(c,'「'+view+'」没有「'+cut(n,20)+'」这一列，有：'+all.join('、'));return c}
   x={view,name:view,write:!!w.write,columns:list(w.columns).length?[...new Set(w.columns.map(has))]:null,where:list(w.where).map(c=>({field:has(c.field),op:c.op||'=',...(c.value===undefined?{}:{value:c.value})}))}
  }else{
   ensure(l,'没有找到台账「'+cut(name,30)+'」，现有：'+(list(state.company?.ledgers).map(l=>l.name).join('、')||'还没有建过')+'。另外还能看：'+Object.keys(VIEWS).join('、'))
   const has=n=>{const f=Company.column(l,n);if(!f&&key(n)===NOTE)return NOTE;ensure(f,'台账「'+l.name+'」没有「'+cut(n,20)+'」这一列，有：'+l.fields.map(f=>f.name).join('、'));return f.key}
   x={ledger:l.id,name:l.name,write:!!w.write,columns:list(w.columns).length?[...new Set(w.columns.map(has))]:null,where:list(w.where).map(c=>({field:has(c.field),op:c.op||'=',...(c.value===undefined?{}:{value:c.value})}))}
   ensure(!x.where.some(c=>c.field===NOTE),'不能按备注来限定，换一列')
  }
  const as=cut(w.as,30);if(as&&key(as)!==key(x.name))x.as=as
  ensure(!out.some(o=>key(nameOf(state,o))===key(nameOf(state,x))),'「'+nameOf(state,x)+'」写了两次，合成一项，或者用 as 给其中一项另起名字')
  x.where.forEach(c=>ensure(Object.hasOwn(OP,c.op)&&(['empty','filled'].includes(c.op)||c.value!==undefined&&c.value!==''),'限定「'+x.name+'」的条件没有写完整'))
  x.where.forEach(c=>ensure(!(x.view&&DATES.has(c.field))||['empty','filled','has'].includes(c.op)||(Array.isArray(c.value)?c.value:[c.value]).every(v=>dated(v,day)),'「'+cut(c.value,20)+'」看不出是哪一天，写成 2026-12-27 这样'))
  x=bind(state,x);rowsOf(state,x,day);out.push(x)   // a condition that cannot be read is told now, not when the program asks
 }
 ensure(out.length,'写明要用什么');return out
}
const seen=(l,o)=>l.fields.filter(f=>!o.columns||o.columns.includes(f.key))
function columnsOf(state,o){
 if(o.view)return (o.columns||VIEWS[o.view].columns).map(name=>({name,...(o.write&&VIEWS[o.view].fixed.includes(name)?{fixed:true}:{})}))
 const l=ledgerOf(state,o.ledger);return [...seen(l,o).map(f=>({name:f.name,type:{money:'金额',number:'数字',date:'日期',select:'选项',check:'是否',project:'项目',person:'员工'}[f.type]||'文字',...(f.options?.length?{options:f.options}:{}),...(f.required?{required:true}:{})})),...(side(l)&&(!o.columns||o.columns.includes(NOTE))?[{name:NOTE,type:'文字',side:true}]:[])]
}
const allRows=(state,raw,day)=>{const o=live(state,raw);return o.view?VIEWS[o.view].rows(state,day).filter(r=>o.where.every(c=>passes(r,c,day))):rowsOf(state,o,day)}
// The rows it may see. A missing ledger, or a column that a limit was built on, means nothing at all.
function rowsOf(state,raw,day){
 const o=live(state,raw)
 if(o.view){const pick=o.columns||VIEWS[o.view].columns;return allRows(state,o,day).map(r=>Object.fromEntries([['id',r.id],...pick.map(c=>[c,r[c]])]))}
 const l=ledgerOf(state,o.ledger);ensure(l,'这本台账已经删掉了');ensure(o.where.every(c=>l.fields.some(f=>f.key===c.field))&&(!o.columns||o.columns.some(k=>k===NOTE||l.fields.some(f=>f.key===k))),'「'+l.name+'」的列改过了，原来同意的范围对不上，要老板重新同意一次')
 const t=Company.table(state,l.id,{where:o.where,limit:ROWS,day}),fields=seen(l,o)
 return t.rows.map(r=>({id:'',...Object.fromEntries(fields.map(f=>[f.name,['money','number','check'].includes(f.type)?r.values[f.key]??(f.type==='check'?false:''):f.type==='date'?r.values[f.key]??'':r.shown[f.key]??''])),...(side(l)&&(!o.columns||o.columns.includes(NOTE))?{[NOTE]:r.note||''}:{}),id:r.id}))
}
const limits=(state,o)=>live(state,o).where.map(c=>(o.view?c.field:ledgerOf(state,o.ledger)?.fields.find(f=>f.key===c.field)?.name||'（没有了的一列）')+' '+(OP[c.op]||c.op)+(c.value===undefined?'':' '+list(Array.isArray(c.value)?c.value:[c.value]).map(v=>cut(v===true?'是':v,30)).join('、')))
// One line of the card and of the settings page.
export function tell(state,o,day){
 let n=0,gone='';try{n=rowsOf(state,o,day).length}catch(e){gone=e.message}
 const only=limits(state,o),l=o.view?null:ledgerOf(state,o.ledger)
 return '「'+(l?.name||o.name)+'」'+(o.as?'（在程序里叫「'+o.as+'」）':'')+'：'+(o.write?'能看，也能新记、改、收起来':'只看')+(o.columns?'，只有这几列：'+columnsOf0(state,o):'')+(only.length?'，只限'+only.join('、')+'的':'')+(gone?'。'+gone:'，现在有 '+n+' 条')
}
const columnsOf0=(state,o)=>{try{return columnsOf(state,o).map(c=>c.name).join('、')}catch{return '（对不上了）'}}
const HOW=[
 '程序运行时自带两个环境变量：WORKBENCH_URL 是地址，WORKBENCH_KEY 是钥匙。每次打开工作台都会换，所以每次都从环境变量里读，不写进代码、配置和网页。',
 '看：GET $WORKBENCH_URL/data/名字，请求头 Authorization: Bearer $WORKBENCH_KEY。名字里有中文，要做网址编码。返回 {"version","today","rows":[{"id":"…","列名":…}]}。',
 '改：POST 同一个地址，内容是 JSON：{"rows":[{"id":"…","列名":"新的内容"}]}，不带 id 就是新记一条。有一条不对，整次都不写，返回里的 error 说明原因。任务的「状态」写 办完、交回、卡住、作废、重新打开。',
 '收起来：DELETE 同一个地址，内容 {"rows":[{"id":"…"}]}。台账是归档，任务是作废，日程是取消，老板都能撤回。',
 '浏览器不能直接来取。网页向自己的服务器要，服务器再到这里取。要跟着台账变，网页每隔几秒问一次，version 没变就不用重画。'
]
export function createDoor({store,log=null,now=()=>new Date(),shop=()=>null}){
 // What he agreed to belongs to this computer: an old backup neither brings back what he withdrew nor loses it.
 store.table({name:'brain_doors',kind:'meta',sql:"CREATE TABLE IF NOT EXISTS brain_doors(shop TEXT PRIMARY KEY,space TEXT NOT NULL,opens TEXT NOT NULL,at INTEGER NOT NULL)"})
 store.table({name:'brain_door_writes',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_door_writes(id TEXT PRIMARY KEY,shop TEXT NOT NULL,space TEXT NOT NULL,at INTEGER NOT NULL,ledger TEXT NOT NULL,said TEXT NOT NULL,step TEXT NOT NULL,undone INTEGER NOT NULL DEFAULT 0)",after:['CREATE INDEX IF NOT EXISTS brain_door_writes_shop ON brain_door_writes(shop,at)']})
 const q=t=>store.db.prepare(t),ms=()=>+now(),day=()=>today(now())
 const keys=new Map(),byKey=new Map()   // workshop → key, sha256 of a key → workshop
 let server=null,starting=null,port=0,closed=false
 const print=k=>createHash('sha256').update(k).digest('hex')
 const entryOf=id=>{const r=q('SELECT * FROM brain_doors WHERE shop=?').get(String(id||''));return r?{space:r.space,opens:P(r.opens,[])}:null}
 const keyOf=id=>{if(!entryOf(id)?.opens.length)return '';let k=keys.get(id);if(!k){k=randomBytes(24).toString('hex');keys.set(id,k);byKey.set(print(k),id)}return k}
 const forget=id=>{const k=keys.get(id);if(k)byKey.delete(print(k));keys.delete(id)}
 // ---------- what is agreed ----------
 // Same thing again replaces what was agreed before; everything else stays.
 function grant(space,id,opens){
  const old=entryOf(id)?.opens||[],same=(a,b)=>a.as===b.as&&a.ledger===b.ledger&&a.view===b.view,next=[...old.filter(o=>!opens.some(n=>same(n,o))),...opens]
  q('INSERT INTO brain_doors(shop,space,opens,at) VALUES(?,?,?,?) ON CONFLICT(shop) DO UPDATE SET opens=excluded.opens,at=excluded.at').run(id,space,J(next),ms());log?.info('door-open',{shop:id,n:next.length})
 }
 // Already agreed to, at least as wide: no second card.
 const covers=(id,opens)=>{const have=entryOf(id)?.opens||[];return opens.every(n=>have.some(o=>o.as===n.as&&o.ledger===n.ledger&&o.view===n.view&&(o.write||!n.write)&&J(o.columns)===J(n.columns)&&J(o.where)===J(n.where)))}
 // What a new agreement takes the place of: whoever has that page open sees something else from then on.
 const replaced=(state,id,opens)=>(entryOf(id)?.opens||[]).filter(o=>opens.some(n=>n.as===o.as&&n.ledger===o.ledger&&n.view===o.view&&J(n.where)!==J(o.where))).map(o=>'原来同意的「'+nameOf(state,o)+'」'+(o.where.length?'（只限'+limits(state,o).join('、')+'）':'（没有限定）')+'会换成这一份，正在用它的网页会跟着变')
 function drop(id){q('DELETE FROM brain_doors WHERE shop=?').run(String(id));forget(id)}
 function opensOf(space,id){const d=entryOf(id),s=d&&d.space===space?store.get(space,day()):null;return s?d.opens.map(o=>({name:nameOf(s,o),write:!!o.write,text:tell(s,o,day())})):[]}
 // For the assistant: what is open, how to use it, and a row of each, so that the program can be written at once.
 function guide(space,id){
  const d=entryOf(id),s=store.get(space,day());if(!d?.opens.length)return null
  return {open:d.opens.map(o=>{let rows=[],problem='';try{rows=rowsOf(s,o,day())}catch(e){problem=e.message}const name=nameOf(s,o);return {name,path:'/data/'+encodeURIComponent(name),may:o.write?'看和改':'只看',...(problem?{problem}:{columns:columnsOf(s,o).map(({side:_,...c})=>c),rows:rows.length,...(rows.length?{example:rows[0]}:{})}),...(o.where.length?{only:limits(s,o).join('、')}:{})}}),how:HOW}
 }
 // ---------- reading and writing ----------
 const problem=(status,text)=>Object.assign(Error(text),{status})
 function pick(state,opens,raw){const n=key(raw),o=opens.find(o=>key(nameOf(state,o))===n)||opens.find(o=>o.ledger===raw)||(l=>l.length===1?l[0]:null)(opens.filter(o=>key(o.view||ledgerOf(state,o.ledger)?.name)===n));if(!o)throw problem(404,'没有开放「'+cut(raw,30)+'」。能用的有：'+opens.map(o=>nameOf(state,o)).join('、'));return o}
 // The number stays the same as long as the content does, whatever else changes in the workbench.
 const version=rows=>createHash('sha256').update(J(rows)).digest('hex').slice(0,16)
 // Turns what the program sent into steps, each one a function of a small context that writes one command.
 function steps(s,raw0,rows,drop){
  const o=live(s,raw0),d=day(),now2=new Map(allRows(s,o,d).map(r=>[r.id,r])),names=new Set(columnsOf(s,o).map(c=>key(c.name))),l=o.view?null:ledgerOf(s,o.ledger),out=[]
  const at=(r,i)=>{const old=now2.get(String(r.id));ensure(old,'第 '+(i+1)+' 条：没有这条记录，或者它不在同意的范围里');return old}
  const blank=v=>v===undefined||v===''||v===null
  if(drop){
   const olds=rows.map((r,i)=>at(typeof r==='string'?{id:r}:r,i));if(!o.view)return parts(olds.map(r=>r.id)).map(ids=>ctx=>ctx.write({type:'c-entry-archive',ids}))
   ensure(VIEWS[o.view].drop,'「'+o.view+'」不能这样收起来，交付归档要老板自己定');return olds.flatMap(old=>VIEWS[o.view].drop(old).map(c=>ctx=>tool(c,ctx)))
  }
  const fresh=[],edits=[],who='程序「'+cut(shopName(),20)+'」'
  for(const [i,r] of rows.entries()){
   const {id:raw,...v}=r,old=blank(raw)?null:at(r,i),odd=[],row={};let note
   for(const [k,x] of Object.entries(v)){
    const c=o.view?columnsOf(s,o).find(c=>key(c.name)===key(k)):Company.column(l,k)||(key(k)===NOTE?{name:NOTE,side:true}:null)
    if(!c||!names.has(key(c.name))){odd.push(cut(k,20));continue}
    // A page often sends the whole row back: what did not change is no wish.
    if(old&&o.view&&same(x??'',old[c.name]??''))continue
    ensure(!c.fixed,'第 '+(i+1)+' 条：「'+c.name+'」是工作台自己算的，不能写')
    if(c.side)note=x;else row[o.view?c.name:c.key]=x
   }
   ensure(!odd.length,'第 '+(i+1)+' 条：没有开放这几列：'+odd.slice(0,6).join('、')+'。能写的有：'+columnsOf(s,o).filter(c=>!c.fixed).map(c=>c.name).join('、'))
   // An end that was sent stays the end, also when only the start moves.
   if(o.view==='日程'&&old&&row.开始!==undefined&&row.结束===undefined&&Object.keys(v).some(k=>key(k)==='结束')&&old.结束)row.结束=old.结束
   if(old&&!Object.keys(row).length&&note===undefined){ensure(Object.keys(v).length,'第 '+(i+1)+' 条：没有写要改什么');continue}
   // What the boss limited it to is filled in for a new line that does not say it.
   if(!old)for(const c of o.where)if(c.op==='='&&!Array.isArray(c.value)&&row[c.field]===undefined)row[c.field]=c.value
   if(o.view)out.push(...VIEWS[o.view].put(row,old).map(c=>ctx=>tool(c,ctx)))
   else if(old)edits.push({id:old.id,...(Object.keys(row).length?{values:row}:{}),...(note!==undefined?{note}:{})})
   else fresh.push({values:row,note})
  }
  // Many at once are few steps: the list of changes stays readable and the workbench does not stand still.
  const still=f=>ctx=>{try{f(ctx)}catch(e){if(!/^和原来一样/.test(e.message))throw e}}
  if(edits.length===1)out.push(still(ctx=>ctx.write({type:'c-entry',...edits[0],by:who})));else for(const rows of parts(edits))out.push(still(ctx=>ctx.write({type:'c-entries-edit',rows,by:who})))
  if(fresh.length===1){const {values,note}=fresh[0];out.push(ctx=>ctx.write({type:'c-entry',ledger:l.id,values,...(note!==undefined?{note}:{}),by:who}))}
  // A ledger takes 500 lines at a time.
  else for(const p of parts(fresh))out.push(ctx=>ctx.write({type:'c-entries',ledger:l.id,rows:p.map(({values,note})=>({...values,...(note!==undefined?{[NOTE]:note}:{})})),by:who}))
  return out
 }
 async function tool([name,a],ctx){
  const r=await runTool(name,a,ctx);if(!r.ok)throw problem(400,ctx.wide?r.error:narrow(r.error))
  const twin=list(r.data?.items).find(x=>x?.already);if(twin)throw problem(409,'「'+cut(twin.title,30)+'」已经有一模一样的，没有写')
  if(r.approval)throw problem(409,'这一步要老板在工作台里点确认，程序办不了');const bad=r.data?.failed?.[0]?.why||r.data?.not_finished;if(bad)throw problem(400,bad)
 }
 // The assistant is told which other projects and people there are. A program hears of nothing it was not opened for.
 const narrow=t=>String(t||'').replace(/^((?:没有叫「|员工里没有「)[^」]*」[^。]*。)[\s\S]*$/,'$1').replace(/^(「[^」]*」)可能是[\s\S]*$/,'$1对得上好几个人，写全名').replace(/「([^」]*)」可能是[^，。]*，写全名/,'「$1」对得上好几个人，写全名')
 const parts=(l,n=500)=>Array.from({length:Math.ceil(l.length/n)},(_,i)=>l.slice(i*n,i*n+n))
 let shopName=()=>'程序',line=Promise.resolve()
 // One write after the other. Everything is tried on a copy first: either all of it is written or nothing.
 const write=(...a)=>{const p=line.then(()=>writeNow(...a));line=p.catch(()=>{});return p}
 async function writeNow(id,space,o,body,drop){
  if(!o.write)throw problem(403,'「'+o.name+'」只同意了看，没有同意改。要改得请老板重新同意')
  const rows=Array.isArray(body)?body:Array.isArray(body?.rows)?body.rows:body&&typeof body==='object'&&Object.keys(body).length?[body.values&&typeof body.values==='object'?{...body.values,...(body.id?{id:body.id}:{})}:body]:[]
  ensure(rows.length&&rows.every(r=>r&&(drop&&typeof r==='string'||typeof r==='object'&&!Array.isArray(r))),'没有写要记什么。内容写成 {"rows":[{"列名":"内容"}]}')
  const d=day(),name=shop()?.get(space,id)?.name||'程序',label='程序「'+cut(name,20)+'」',s=store.get(space,d);shopName=()=>name
  const wide=(entryOf(id)?.opens||[]).filter(x=>['项目','员工'].includes(x.view)&&!x.where.length).length>1
  const run=async(state,put,breathe)=>{const said=[],ctx={space,wide,day:d,now:now(),approved:false,terms:null,get state(){return state},write(c,{ref='',text=''}={}){state=put(state,c);const ch=state.changes[0];said.push(text||ch.msg);return {id:ch.id,state,change:ch,receipt:{id:ch.id,text:text||ch.msg,ref:'',undo:false}}}};for(const f of steps(s,o,rows,drop)){await f(ctx);if(breathe)await new Promise(setImmediate)}return {state,said}}
  let n=0;const seen=allRows(s,o,d),before=new Map(seen.map(r=>[r.id,J(r)])),trial=await run(s,(st,c)=>change(st,c,d,'trial'+n++,'程序',[],true),true)
  if(!trial.said.length)return {written:0,note:'和原来一样，没有要改的',version:version(rowsOf(s,o,d))}
  if(o.where.length&&!drop){
   const all=allRows(trial.state,{...o,where:[]},d),old=new Map(allRows(s,{...o,where:[]},d).map(r=>[r.id,J(r)])),inside=new Set(allRows(trial.state,o,d).map(r=>r.id))
   ensure(all.every(r=>old.get(r.id)===J(r)||inside.has(r.id)),'写完以后有记录不在同意的范围里（只限'+limits(s,o).join('、')+'的），这次没有写')
  }
  ensure(store.get(space,d).rev===s.rev,'工作台正在记别的，再试一次')
  const real=await run(s,(st,c)=>store.apply(space,c,{on:d,actor:'agent:'+cut(name,60),via:'程序',label,agreed:true}).state),key2='dw_'+randomUUID().replaceAll('-','').slice(0,16),said=cut(real.said.join('；'),300),step=stepOf(s,real.state,{type:'door',on:d,id:key2,label:said})
  if(step)q('INSERT INTO brain_door_writes(id,shop,space,at,ledger,said,step) VALUES(?,?,?,?,?,?,?)').run(key2,id,space,ms(),o.ledger||o.view,said,J(step))
  const all=rowsOf(real.state,o,d),hit=all.filter(r=>before.get(r.id)===undefined||rows.some(x=>String(x?.id??'')===r.id));return {written:drop?rows.length:Math.max(hit.length,1),rows:hit,version:version(all)}
 }
 // ---------- taking back ----------
 const plain=r=>({id:r.id,at:new Date(r.at).toISOString(),text:r.said,undone:!!r.undone})
 // `before`: the last one that is already on the page.
 const writes=(space,id,limit=100,before='')=>q('SELECT id,at,said,undone FROM brain_door_writes WHERE shop=? AND space=? AND rowid<COALESCE((SELECT rowid FROM brain_door_writes WHERE id=?),9223372036854775807) ORDER BY rowid DESC LIMIT ?').all(id,space,before,limit).map(plain)
 // Everything programs wrote that still stands, for the assistant's 撤回.
 const standing=(space,limit=200)=>q('SELECT id,shop,at,said,undone,step FROM brain_door_writes WHERE space=? AND undone=0 ORDER BY rowid DESC LIMIT ?').all(space,limit).map(r=>({...plain(r),shop:r.shop,program:shop()?.get(space,r.shop,{all:true})?.name||'程序',ids:P(r.step,{}).diffs?.flatMap(d=>[...list(d.added).map(v=>v.id),...list(d.changed).map(v=>v.rec?.id),...list(d.removed).map(v=>v.rec?.id)]).filter(Boolean)||[]}))
 function takeBack(space,id,write){
  const r=q('SELECT * FROM brain_door_writes WHERE id=? AND shop=? AND space=?').get(String(write||''),id,space);ensure(r,'这一笔找不到了');ensure(!r.undone,'这一笔已经撤回了')
  store.apply(space,{type:'undo',key:r.id},{on:day(),actor:'owner',via:'撤回程序写的',steps:[P(r.step,null)].filter(Boolean)})
  q('UPDATE brain_door_writes SET undone=1 WHERE id=?').run(r.id)
 }
 // ---------- the door itself ----------
 async function handle(req,res){
  const send=(status,v)=>{const b=Buffer.from(J(v));res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':b.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(b)}
  try{
   const h=req.headers;if(!/^(?:127\.0\.0\.1|localhost):\d+$/i.test(h.host||'')||Number(h.host.split(':')[1])!==port)throw problem(403,'只接受这台电脑上的程序')
   if(h.origin||h['sec-fetch-site'])throw problem(403,'网页不能直接来取。网页向自己的服务器要，由服务器带着钥匙来这里取')
   const k=/^Bearer\s+(\S+)$/i.exec(h.authorization||'')?.[1]||String(h['x-workbench-key']||''),id=k?byKey.get(print(k)):'',d=id&&entryOf(id)
   if(!d||!d.opens.length||!shop()?.get(d.space,id))throw problem(401,'钥匙不对，或者老板已经收回。请求头写 Authorization: Bearer 加上环境变量 WORKBENCH_KEY 的内容。刚同意或者刚重新打开过工作台，要把程序重新启动一次')
   const u=new URL(req.url,'http://x'),state=store.get(d.space,day());let path
   try{path=decodeURIComponent(u.pathname)}catch{throw problem(400,'地址里的名字没有编码好')}
   if(path==='/'||path==='/data'||path==='/data/')return req.method==='GET'?send(200,{today:day(),...guide(d.space,id)}):send(405,{error:'这里只能看'})
   const m=/^\/data\/(.+?)\/?$/.exec(path);if(!m)throw problem(404,'没有这个地址。看 / 有说明')
   const o=pick(state,d.opens,m[1])
   if(req.method==='GET'){
    let rows=rowsOf(state,o,day());const cols=new Map(columnsOf(state,o).map(c=>[key(c.name),c.name]))
    for(const [f,v] of u.searchParams){const c=cols.get(key(f));if(!c&&!['id'].includes(f))throw problem(400,'不能按「'+cut(f,20)+'」来筛，有：'+[...cols.values()].join('、'));rows=rows.filter(r=>passes(r,{field:c||'id',value:v}))}
    return send(200,{name:o.view||ledgerOf(state,o.ledger).name,today:day(),version:version(rows),total:rows.length,rows})
   }
   if(['POST','PUT','PATCH','DELETE'].includes(req.method)){
    const parts=[];let n=0;for await(const b of req){n+=b.length;if(n>BODY)throw problem(413,'一次写的内容超过 20 MB 了，分几次写');parts.push(b)}
    let body;try{body=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw problem(400,'内容不是完整的 JSON')}
    return send(200,await write(id,d.space,o,body,req.method==='DELETE'))
   }
   throw problem(405,'这里只有看、改、收起来')
  }catch(e){
   const said=e.status||/^[\u4e00-\u9fff「]/.test(e.message||'');if(!said)log?.error?.('door',e)
   if(!res.headersSent)send(e.status||(said?400:500),{error:said?e.message:'这一步出了内部错误，没有完成'});else res.end()
  }
 }
 // Opened the first time somebody needs it. The old number is tried first, for a program that kept it.
 function ready(){
  if(server?.listening)return Promise.resolve(port)
  return starting||=(async()=>{
   const s=createServer({requestTimeout:30000,headersTimeout:10000},handle);s.maxConnections=200
   const at=n=>new Promise((ok,no)=>{const bad=e=>{s.off('listening',good);no(e)},good=()=>{s.off('error',bad);ok()};s.once('error',bad);s.once('listening',good);s.listen(n,'127.0.0.1')})
   const old=Number(store.setting('brain.door.port',0))||0
   try{await at(old)}catch(e){if(!old)throw e;await at(0)}
   ensure(!closed,'工作台正在关闭');server=s;port=s.address().port;if(port!==old)store.setSetting('brain.door.port',port);s.unref();return port
  })().finally(()=>starting=null)
 }
 // What a program of this workshop is started with; nothing when nothing was agreed.
 async function env(id){const k=keyOf(id);if(!k||closed)return {};const p=await ready();return {WORKBENCH_URL:'http://127.0.0.1:'+p,WORKBENCH_KEY:k}}
 const secret=id=>{const k=keys.get(id);return k?{WORKBENCH_KEY:k}:{}}
 function close(){closed=true;server?.close();server?.closeAllConnections?.();server=null}
 return {start(){closed=false},resolve:(state,w)=>resolve(state,w,day()),tell:(state,o)=>tell(state,o,day()),grant,covers,replaced:(state,id,opens)=>replaced(state,id,opens),drop,opens:opensOf,guide,writes,standing,takeBack,env,secret,ready,close,get port(){return port}}
}
