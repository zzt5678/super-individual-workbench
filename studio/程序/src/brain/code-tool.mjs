// run_code and edit_file: a script that uses the workbench, and changing a real Excel or Word file. docs/brain.md 「脚本」「改文件」.
//
// The script runs in the closed process of calc.mjs. What it asks of the workbench (`desk`) comes back here and goes
// through runTool like any other call: the same checks, receipts, cards and refusals. Three things are different:
//  - rows arrive whole, because a program reads them and not a model with a small window;
//  - what needs the boss's nod is collected and becomes one card. The script is told so and goes on. When he agrees,
//    exactly these calls are carried out; the script itself never runs twice;
//  - all it wrote is one step of 撤回, if whoever runs the tools offers ctx.group (agent.mjs).
import {randomUUID} from 'node:crypto'
import {Company} from '../company.mjs'
import {writeDocx,writeXlsx} from '../office.mjs'
import {editSheets,partsOf,readCells,workOut} from '../sheets.mjs'
import {editLetter} from '../letters.mjs'
import {asTable} from './calc.mjs'
import {isHeld,outward} from './handover.mjs'
// Conversations and 岗位助手 from before still say calculate, by its name or by its title.
const OLD={calculate:'run_code',计算:'run_code'}
export const nowCalled=n=>typeof n==='string'&&Object.hasOwn(OLD,n)?OLD[n]:n
const ROOM=24000*1000,WAIT=60000,DESK_WAIT=180000,OUT=2e7
// These stop the talk, need an answer of their own on the card, or are scripts themselves.
const SPEAKS=['ask','plan','delegate','run_code'],INSIDE=new Set(['web_search','read_webpage'])
const LOOKS=['ledger','file','cells','find','open','work','agenda'],WRITES=['save','edit','tool']
const list=v=>Array.isArray(v)?v:[]
// A script that only names the looking parts of `desk` is looking; anything else may write.
const onlyLooks=code=>[...String(code??'').matchAll(/\bdesk\b(?!["'」])(?:\s*\.\s*(\w+))?/g)].every(m=>LOOKS.includes(m[1]))
// The parts of tools.mjs that are needed here; handed over, because tools.mjs imports this file.
export function codeTools({T,N,B,E,L,O,WHERE,READER,cut,one,key,row,need,fitList,ledger,openFile,unpacked,pickSheet,readSheet,asRecords,profile,runTool,toolList,effectOf,isDay,alone}){
 const ALONE=new Set([...SPEAKS,...alone])
 // ---------- what `desk` can do ----------
 // A ledger may have columns called 备注 or 了结 itself: what is written in them counts.
 const plainRows=(l,rows,{ref=true}={})=>rows.map(r=>{const v={...(ref?{ref:'entry:'+r.id}:{}),...Object.fromEntries(l.fields.map(f=>[f.name,['money','number','check','date'].includes(f.type)?r.values[f.key]??(f.type==='money'||f.type==='number'?null:''):r.shown[f.key]??'']))};if(!v.备注)v.备注=r.note;if(!Object.hasOwn(v,'了结'))v.了结=r.done;return v})
 const OPTIONS=new Set(['where','filter','query','sort','desc','limit','archived'])
 // {状态:'未收'} is short for one condition per column.
 const asked=o=>{if(Array.isArray(o))return {where:o};o=o&&typeof o==='object'?o:{};const own=Object.keys(o).some(k=>OPTIONS.has(k)),w=own?o.where??o.filter:o;return {...(own?o:{}),where:Array.isArray(w)?w:Object.entries(w||{}).map(([field,value])=>({field,value}))}}
 // Subtotals between the rows are the same money once more: a script that adds up a column has to hear of them.
 const SUMS=/(?:小计|合计|总计|共计)[:：]?$/
 function within(t){
  const at=r=>r.cells.findIndex(c=>typeof c==='string'&&[...c.replace(/\s/g,'')].length<=14&&SUMS.test(c.replace(/\s/g,''))),hits=t.rows.filter((r,i)=>at(r)>=0&&r.cells.some(c=>/^[-+¥￥]?[\d,，.]+$/.test(String(c).normalize('NFKC').trim()))&&(i<t.rows.length-1||!/^(合计|总计|小计)[:：]?$/.test(String(r.cells[at(r)]).trim())))
  return hits.length?['这里面有 '+hits.length+' 行是小计或合计（'+[...new Set(hits.map(r=>cut(one(r.cells[at(r)]),14)))].slice(0,6).join('、')+'），钱在别的行里已经算过，加总、分组、数行数之前先按「'+t.columns[at(hits[0])]+'」这一列把它们去掉']:[]
 }
 async function wholeText(ctx,f){
  if(f.from!=='doc'||!(f.parts>1))return String(f.text||'')
  const out=[];for(let i=0;i<f.parts;i++)out.push((await ctx.docs.get(f.id,{part:i}))?.text||'');return out.join('\n')
 }
 // Counts what is written on the way, for the one step that takes all of it back.
 const counted=(base,o,x={})=>Object.create(base,{room:{value:ROOM},approved:{value:false},guard:{value:''},write:{value(...v){const r=base.write(...v);o.writes++;if(!r.receipt?.undo)o.fixed=true;return r}},...x})
 function run(ctx,look){
  // The call itself, not this script: receipts of a step are handed on from here, all of them together.
  const base=Object.getPrototypeOf(ctx),o={receipts:[],artifacts:[],writes:0,later:[],failed:[],held:[],used:[],done:[]},allowed=new Set(toolList({agent:ctx.agent}).map(t=>t.function.name)),foreign=String(ctx.thread||'').startsWith('gw_')
  const step=counted(base,o)
  async function tool(name,args={}){
   name=nowCalled(String(name||''));const effect=effectOf(name,args)
   if(ALONE.has(name)||foreign&&INSIDE.has(name))throw Error('脚本里不能用「'+name+'」，脚本做完以后单独调用')
   if(!allowed.has(name))throw Error('没有「'+cut(name,40)+'」这个工具，能用的有：'+[...allowed].filter(k=>!ALONE.has(k)).join('、'))
   if(foreign&&name==='routine'&&effect!=='read')throw Error('定时任务要老板点头，不能在脚本里加，单独调用 routine')
   if(look&&effect!=='read')throw Error('这段脚本只能查，不能写。要写就直接写 desk.tool("'+name+'",{…})')
   const r=await runTool(name,args,step)
   o.receipts.push(...list(r.receipts));o.artifacts.push(...list(r.artifacts))
   for(const x of list(r.receipts))o.done.push(x.text+(x.ref?'（'+x.ref+'）':''));for(const x of list(r.artifacts))o.done.push('做好「'+x.title+'」')
   if(!r.ok)throw Error(r.error)
   if(isHeld(r.data))o.held.push(r.data)
   if(r.approval&&Object.keys(r.approval).some(k=>!['title','lines','guard'].includes(k)))throw Error('「'+cut(r.approval.title,40)+'」要老板单独填一张卡，不能在脚本里办，脚本做完以后单独调用 '+name)
   if(r.approval){o.later.push({name,args:structuredClone(args),guard:r.approval.guard||'',title:r.approval.title,lines:list(r.approval.lines)});return {waiting:'要老板点确认才办，已经放进确认单',title:r.approval.title}}
   return r.data
  }
  // A table as rows of objects; {name:[…]} or {sheets:[…]} is a workbook.
  const sheet=(name,v)=>{const t=v&&!Array.isArray(v)&&typeof v==='object'?{columns:list(v.columns).map(c=>c?.name??c),rows:list(v.rows)}:null,objects=l=>l.length&&l.every(x=>x&&typeof x==='object'&&!Array.isArray(x)),keys=l=>[...new Set(l.flatMap(Object.keys))];if(t){const names=t.columns.length?t.columns:keys(t.rows);return {name,columns:names,rows:objects(t.rows)?t.rows.map(r=>names.map(k=>r[k]??'')):t.rows}}const l=list(v);if(objects(l)){const names=keys(l);return {name,columns:names,rows:l.map(r=>names.map(k=>r[k]??''))}}need(l.length&&l.every(Array.isArray),'「'+cut(name,30)+'」要存的内容写成一列对象、第一行是列名的二维列表，或者一段文字');return {name,columns:l[0].map(String),rows:l.slice(1)}}
  const DESK={
   // Without a name: which ledgers there are.
   async ledger(name,q){if(name===undefined||name===null||name==='')return (ctx.state.company?.ledgers||[]).filter(l=>!l.archived).map(l=>({ledger:l.name,columns:l.fields.map(f=>f.name),rows:(ctx.state.company.entries||[]).filter(e=>e.ledger===l.id&&!e.archived).length}))
    const a=asked(q),l=ledger(ctx.state,name),t=Company.table(ctx.state,l.id,{where:a.where,q:a.query||'',sort:a.sort?{field:a.sort,dir:a.desc?'desc':'asc'}:null,archived:a.archived?'all':false,limit:a.limit||1e6,day:ctx.day});o.used.push('台账「'+l.name+'」'+t.total+' 条');return plainRows(l,t.rows)},
   async file(ref,q){
    const a=typeof q==='string'?{sheet:q}:q||{},f=await openFile(ctx,a.inside?String(ref)+'/'+a.inside:ref),all=list(f.sheets);if(!all.length||a.text||f.kind!=='table'&&a.sheet===undefined&&String(f.text||'').trim()){const t=await wholeText(ctx,f);o.used.push('「'+f.name+'」'+t.length+' 字');need(t.trim(),'「'+cut(f.name,40)+'」里没有读到文字'+(f.note?'。'+f.note:''));return t}
    const read=sh=>{const t=readSheet(sh);o.used.push('「'+f.name+'」'+(all.length>1?'的'+sh.name:'')+' '+t.rows.length+' 行。'+[...profile(t),...within(t)].join('；'));return asRecords(t)};return a.sheet==='*'?Object.fromEntries(all.map(s=>[s.name,read(s)])):read(pickSheet(f,a.sheet))
   },
   async cells(ref,q){const a=typeof q==='string'?{sheet:q}:q||{},f=await source(ctx,ref),v=readCells(f.bytes,{sheet:a.sheet});o.used.push('「'+f.name+'」的'+v.name);return v.rows.flatMap(r=>r.cells.map(c=>({...c,row:r.n})))},
   // No words, only 文件: which files there are.
   async find(q,a){if(!String(q??'').trim()&&[].concat(a?.in||[]).join()==='文件'){const l=list(await ctx.files?.list?.());o.used.push('这次对话里的文件 '+l.length+' 份');return l.map(f=>({ref:'file:'+f.id,kind:'文件',title:f.name,size:f.size}))}
    const hits=list((await tool('find',{...a,...(String(q??'').trim()?{query:q}:{}),...(a?.limit?{}:{limit:200})})).hits);o.used.push((String(q??'').trim()?'搜「'+cut(String(q),20)+'」':'看有哪些'+[].concat(a?.in||[]).join('、')+' ')+(hits.length?hits.length+' 条':'没有'));return hits},
   async open(ref){const v=await tool('open_record',{ref});const who=v?.name||v?.title||v?.ledger||[v?.project,v?.kind].filter(Boolean).join('的');if(who)o.used.push('看「'+cut(String(who),20)+'」');return v},
   async work(a){return list((await tool('list_work',a||{})).items)},
   async agenda(a){return list((await tool('agenda',a||{})).days)},
   async save(name,v,a){
    const title=String(name??''),rest={reader:'自己',...a};let r;if(typeof v==='string')r=await tool('write_document',{...rest,title,markdown:v})
    else{const book=v&&!Array.isArray(v)&&typeof v==='object'?Array.isArray(v.sheets)?v.sheets.map(s=>sheet(s.name,s)):Array.isArray(v.rows)?[sheet(title,v)]:Object.entries(v).map(([k,x])=>sheet(k,x)):[sheet(title,v)];r=await tool('write_document',book.length>1?{...rest,title,sheets:book}:{...rest,title,columns:book[0].columns,rows:book[0].rows})}
    const made=o.artifacts.at(-1);return isHeld(r)?{held:r}:{saved:made?.title||title,ref:made?'doc:'+made.id:''}
   },
   async edit(ref,edits,a){return tool('edit_file',{...a,file:ref,edits:Array.isArray(edits)?edits:[edits]})},
   tool
  }
  const names=[...LOOKS,...WRITES,...[...allowed].filter(k=>!ALONE.has(k)&&!Object.hasOwn(DESK,k))]
  // Looking may go on side by side; writing waits for what was asked before it and is done one by one.
  let last=Promise.resolve(),going=new Set()
  const call=(name,args,line)=>{
   const quiet=LOOKS.includes(name)||(name==='tool'?effectOf(args[0],args[1]):Object.hasOwn(DESK,name)?'write':effectOf(name,args[0]))==='read'
   const go=async()=>{if(ctx.signal?.aborted)throw Error('已停止');try{return await(Object.hasOwn(DESK,name)?DESK[name](...args.map(x=>x===null?undefined:x)):tool(name,args[0]||{}))}catch(e){const said=/^[\u3400-\u9fff「『“（]/.test(e?.message||'')&&!(e instanceof TypeError||e instanceof ReferenceError);if(!said)o.fault=e;const why=said?e.message:'这一步出了内部错误，没有完成';o.failed.push('第 '+line+' 行 '+(name==='tool'?String(args[0]):'desk.'+name)+'：'+cut(why,300));throw Error(why)}}
   const p=(quiet?last:Promise.allSettled([last,...going])).then(go,go);if(quiet){going.add(p);p.finally(()=>going.delete(p)).catch(()=>{})}else last=p.catch(()=>{});return p
  }
  return {o,desk:{names,call}}
 }
 // Receipts of one script: one line that takes all of it back, when that is possible.
 function together(ctx,o,before,what){
  const own=o.receipts.filter(x=>!String(x.id).startsWith('own_')),rest=o.receipts.filter(x=>String(x.id).startsWith('own_'));if(own.length<2)return o.receipts
  const said=own.map(x=>x.text),text=(what||'一段脚本')+'，一共 '+own.length+' 处：'+said.slice(0,12).map(t=>cut(t,60)).join('；')+(own.length>12?'；还有 '+(own.length-12)+' 处':'')
  const g=(()=>{try{return o.fixed?null:ctx.group?.({before,n:o.writes,text})}catch{return null}})();return g?[g,...rest]:o.receipts
 }
 const later=o=>{const l=o.later;if(!l.length)return null;return {title:l.length===1?l[0].title:l.length+' 件事要你点头：'+cut(l.map(x=>x.title).join('、'),60),lines:l.length===1?l[0].lines:l.flatMap((x,i)=>[(i+1)+'. '+x.title,...(n=>x.lines.length>n?[...x.lines.slice(0,n),'……这一件还有 '+(x.lines.length-n)+' 行没有列']:x.lines)(Math.max(3,Math.floor(60/l.length)))]),guard:JSON.stringify({later:l})}}
 // The card was confirmed. What each call would do is looked at once more: all of them have to say what he read. Then
 // they are done in their order. One may change what the next is about, so its own words are compared again, not the
 // records behind them.
 async function carryOut(ctx){
  let l=[];try{l=JSON.parse(ctx.guard).later}catch{};need(l?.length,'这张确认单已经用不了了，重新出一张')
  const base=Object.getPrototypeOf(ctx),before=ctx.state,o={receipts:[],artifacts:[],writes:0},bad=[],ask=x=>runTool(x.name,x.args,counted(base,o)),same=(x,r)=>r.approval&&r.approval.title===x.title&&JSON.stringify(list(r.approval.lines))===JSON.stringify(x.lines)
  const fresh=[];for(const x of l){const r=await ask(x);o.receipts.push(...list(r.receipts));o.artifacts.push(...list(r.artifacts));fresh.push(r.ok&&!r.approval?'done':same(x,r)&&r.approval.guard===x.guard?r.approval.guard:'');if(!fresh.at(-1))bad.push('「'+x.title+'」没有办：'+(r.ok?'确认单里说的内容已经变了，重新看一遍再定':r.error))}
  for(const [i,x] of l.entries()){
   if(!fresh[i]||fresh[i]==='done')continue
   let guard=fresh[i];if(i){const r=await ask(x);if(!same(x,r)){if(r.ok&&!r.approval){o.receipts.push(...list(r.receipts));o.artifacts.push(...list(r.artifacts))}else bad.push('「'+x.title+'」没有办：'+(r.ok?'前面几件办完以后情况变了':r.error));continue}guard=r.approval.guard}
   const r=await runTool(x.name,x.args,counted(base,o,{approved:{value:true},guard:{value:guard}}));o.receipts.push(...list(r.receipts));o.artifacts.push(...list(r.artifacts));if(!r.ok)bad.push('「'+x.title+'」没有办成：'+r.error);else if(r.data?.not_finished)bad.push('「'+x.title+'」只办了一部分：'+r.data.not_finished)
  }
  need(o.receipts.length||o.artifacts.length||!bad.length,bad.join('；'))
  return {data:row({done:o.receipts.map(x=>x.text),not_done:bad}),brief:bad.length?'办了一部分':'都办好了',receipts:[...together(ctx,o,before,'确认单里的'),...bad.map(t=>({id:'own_'+randomUUID(),text:t,undo:false}))],artifacts:o.artifacts}
 }
 // ---------- files as they were sent ----------
 async function source(ctx,raw,inside=''){
  let f=await openFile(ctx,raw);if(inside)f=await unpacked(ctx,f,inside);if(f.inner||f.blob)return {name:f.name.split(/ 里的 |\//).at(-1),bytes:f.inner||f.blob,ref:f.ref}
  const v=f.from==='file'&&ctx.papers?.get?.(f.id),d=v?.data||f.item?.data
  if(d&&(f.kind==='table'))return {name:f.name+'.xlsx',ref:f.ref,bytes:writeXlsx({sheets:d.sheets||[{name:f.name,columns:d.columns,rows:d.rows}]})}
  if(d&&f.kind==='doc')return {name:f.name+'.docx',ref:f.ref,bytes:writeDocx({title:f.name,markdown:String(d.markdown||''),firm:ctx.firm})}
  const b=f.from==='doc'&&await ctx.skills?.original?.(ctx.space,f.id);if(b)return {name:f.name,bytes:b,ref:f.ref}
  throw Error('「'+cut(f.name,40)+'」只有读出来的文字，拿不到原文件。请老板把它拖进对话，就能在原样上改')
 }
 // 「报价.xlsx」 → 「报价 v2.xlsx」, 「报价 v2.xlsx」 → 「报价 v3.xlsx」; never the name of a file that is already there.
 function nextName(name,taken,want){
  const ext=/\.[A-Za-z0-9]{1,5}$/.exec(name)?.[0]||'',clean=t=>one(t).replace(/[\\/:*?"<>|]/g,' ').trim().slice(0,90),has=n=>taken.some(x=>key(x)===key(n)),base=name.slice(0,name.length-ext.length);if(want){const w=clean(want).replace(/\.(?:xls[xm]?|docx?|et|wps)$/i,'');if(w&&!has(w+ext))return w+ext;return nextName((w||base)+ext,taken)}
  const m=/^(.*?)[\s_-]*[vV](\d{1,3})$/.exec(base);for(let k=m?+m[2]+1:2;;k++){const n=clean(m?m[1]:base)+' v'+k+ext;if(!has(n))return n}
 }
 const said=c=>(c.sheet?c.sheet+' ':'')+c.at+(c.about?'（'+c.about+'）':'')+'：'+(c.fresh?'':(c.from===''?'空':cut(c.from,60))+' → ')+(c.to===''?'空':cut(c.to,60))+(c.formula?'，公式 '+cut(c.formula,80):'')
 const EDIT=O({do:E('怎么改，不写就是 set（Excel）或 replace（Word）',['set','replace','fill','insert_row','copy_row','delete_row','add_sheet','add_text']),sheet:T('哪张表，不写就是第一张'),table:T('Word 里的第几张表格，或者表里的词'),cells:{type:'object',description:'按格子改，例 {"F7":4200,"F8":"=SUM(F3:F7)"}',additionalProperties:true},row:T('哪一行：行号，或者那一行里的名字'),column:T('哪一列：列名或字母'),value:{description:'改成什么，等号开头是公式'},after:T('加在哪一行（或哪一段）后面：行号或名字'),to:T('删到哪一行'),count:N('几行',{minimum:1}),values:{type:'object',description:'新行按列名写 {"品名":"水槽","单价":900}；fill 按要填的项写 {"甲方":"…"}',additionalProperties:true},rows:L(L({description:'一格'}),'一次加几行，或新表的内容，每行从第一列写起'),old:T('原来的字，一字不差'),new:T('换成什么'),name:T('新表的名字'),columns:L(T(),'新表的列名'),format:T('数字格式：money、percent、date、text，或 Excel 的格式代码')})
 const EDIT_FILE={name:'edit_file',title:'改文件',effect:'write',
  description:'在老板发来的 Excel、Word（或以前做的文件）上直接改，另存新的一份；样子、公式、图片、打印设置都留着，用到改动的合计自动重算，返回哪几格从多少变成多少。改报价单、合同、表格都用它，不要重做一份。先用 read_file 看清楚（Excel 加 formulas）。几处一次写完，按顺序改，前面加减过行的，后面用名字说是哪一行。例：{"file":"报价.xlsx","edits":[{"do":"replace","old":"一体灶","new":"分体灶"},{"row":"分体灶","column":"单价","value":4300}]}。',
  parameters:O({file:T('哪个文件，编号或名字',{maxLength:300}),edits:L(EDIT,'要改的，按顺序',{minItems:1}),save_as:T('新文件叫什么，不写就在原名后面加 v2',{maxLength:90}),reader:READER,to:T('给外面的谁',{maxLength:60})},['file','edits']),
  label:a=>'改「'+cut(a.file,30)+'」',
  async run(a,ctx){
   const f=await source(ctx,a.file),word=(()=>{try{return partsOf(f.bytes).zip.names().some(n=>/^word\//.test(n))}catch{return /\.docx?$/i.test(f.name)}})()
   if(!word&&!/\.xls[xm]$/i.test(f.name)&&f.bytes.readUInt32LE?.(0)!==0x04034b50)throw Error('「'+cut(f.name,40)+'」不是 Excel（.xlsx）或 Word（.docx）文件，改不了原件。旧格式先用 WPS 另存为新格式再发来')
   const v=word?editLetter(f.bytes,a.edits):editSheets(f.bytes,a.edits,{day:ctx.day}),name=nextName(f.name,[...list(await ctx.files?.list?.()).map(x=>x.name),f.name],a.save_as)
   const lines=v.changes.map(said),sum=v.changes.filter(c=>/合计|总计|总价|小计|总额/.test((c.about||'').replace(/\s/g,''))&&!c.fresh),read=await ctx.readDocument?.(name,v.bytes),to=one(a.to)
   const make=()=>ctx.fileArtifact({name,size:v.bytes.length,bytes:v.bytes,read}),seen=a.reader==='外面'||to?await outward(ctx,{title:name,text:String(read?.text||'').slice(0,60000),to,tool:'edit_file',make}):{note:{},mark:{}};if(seen.held)return seen.held
   const {items,more}=fitList(lines,15000,'都已经改好了'),art=make()
   return {data:row({saved:'「'+name+'」已经做好，老板可以下载。原来的文件没有动',file:name,did:v.did,changed:items,more,totals:sum.map(said).slice(0,12),not_worked_out:v.unsure.length?v.unsure.slice(0,20).map(x=>x.sheet+' '+x.at+'（'+x.why+'）').join('、')+'：这几格的公式这里算不了，旧的数已经去掉，用 Excel 或 WPS 打开会自动算。告诉老板':'',still_empty:list(v.left).length?'还空着没填：'+v.left.join('、'):'',notes:v.notes,...seen.note}),brief:'改了 '+(lines.length||v.did.length)+' 处'+(sum.length?'，'+sum.slice(-1).map(c=>cut(c.about,16)+' '+cut(c.from||'空',16)+' → '+cut(c.to,16)):''),artifacts:[{...art,from:f.name,...seen.mark}]}
  }}
 // For read_file {formulas:true}: every filled cell with its address, one line per row of the sheet.
 async function cellView(ctx,a){
  const f=await source(ctx,a.file,a.inside),v=readCells(f.bytes,{sheet:a.sheet}),rows=v.rows.filter(r=>r.n>=(a.from_row||1)).slice(0,a.rows||1e6),{items}=fitList(rows.map(r=>'第 '+r.n+' 行'+(r.hidden?'（隐藏）':'')+' | '+r.cells.map(c=>c.at.replace(/\d+$/,'')+' '+cut(c.value,200)+(c.formula?' ←'+c.formula:'')).join(' | ')),19000,''),left=rows.length-items.length
  return {data:row({ref:f.ref,name:f.name,sheet:v.name,sheets:v.sheets.length>1?v.sheets:'',how:'行号和列的字母就是 Excel 里的位置，← 后面是公式',merged:v.merged.slice(0,60).join('、'),rows:items,more:left>0?'后面还有 '+left+' 行，from_row 写 '+rows[items.length].n+' 接着读':''}),brief:cut(f.name,40)+'，'+items.length+' 行'}
 }
 // ---------- tables with formulas ----------
 const MONEY=/金额|价|费|款|钱|元|成本|收入|支出|合计|小计/,SHARE=/率$|占比|比例|百分比|折扣率/,COUNT=/(?:号|号码|编码|代码|账户|数|数量|[天日次期年月])$/,TYPES=['money','number','percent','date','text']
 function typed(names,cells,formats={}){
  return names.map((n,i)=>{const own=Object.entries(formats||{}).find(([k])=>key(k)===key(n))?.[1];if(TYPES.includes(own))return own
   const v=cells.map(r=>r[i]).filter(x=>x!==''),nums=v.length&&v.every(x=>typeof x==='number')
   return nums?MONEY.test(n)&&!SHARE.test(n)&&!COUNT.test(n)?'money':SHARE.test(n)&&v.every(x=>Math.abs(x)<=1)&&v.some(x=>!Number.isInteger(x))?'percent':'number':v.length&&v.every(isDay)?'date':v.length&&v.every(x=>typeof x==='string'&&/^\s*-?\d+(?:\.\d+)?\s*%\s*$/.test(x)||SHARE.test(n)&&typeof x==='number'&&Math.abs(x)<=1)?'percent':'text'})
 }
 // {columns,rows} or several of them. A value that begins with = is a formula; its result is worked out here, so the
 // page, the CSV and the check of the figures see numbers.
 function madeTable(a,title){
  const raw=a.sheets?.length?a.sheets:[{name:title,columns:a.columns,rows:a.rows}],isFormula=c=>typeof c==='string'&&/^\s*[=＝]\s*[^\s=]/.test(c)
  const sheets=raw.map((s,k)=>{
   const at=raw.length>1?'「'+cut(s.name||'第 '+(k+1)+' 张',20)+'」':'';need(s.rows?.length,at+'表格没有写内容（rows）');const width=Math.max(...s.rows.map(r=>r.length));need(!s.columns?.length||width<=s.columns.length,at+'有一行写了 '+width+' 格，列名只有 '+list(s.columns).length+' 个，对不上')
   const names=list(s.columns).length?s.columns:Array.from({length:width},(_,i)=>'第'+(i+1)+'列');return {name:s.name||'表'+(k+1),names,rows:s.rows.map(r=>names.map((_,i)=>{const c=r[i];return c===null||c===undefined?'':typeof c==='object'?JSON.stringify(c):c}))}
  })
  const live=sheets.some(s=>s.rows.some(r=>r.some(isFormula)));let done=sheets.map(s=>({name:s.name,columns:typed(s.names,s.rows,a.formats).map((type,i)=>({name:s.names[i],type})),rows:s.rows})),unsure=[]
  if(live){
   // What a column of formulas holds is known only when they are worked out; its format may count in another one.
   const first=workOut(done,{day:a.day}),types=first.sheets.map((s,k)=>typed(sheets[k].names,s.rows,a.formats));done=done.map((s,k)=>({...s,columns:s.columns.map((c,i)=>({...c,type:types[k][i]}))}));const v=workOut(done,{day:a.day});done=v.sheets;unsure=v.unsure
  }
  const count=done.reduce((n,s)=>n+s.rows.length,0),bad=done.flatMap(s=>s.rows.flatMap((r,y)=>r.map((c,x)=>typeof c==='string'&&/^#(?:REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!)$/.test(c)?s.name+' 第 '+(y+1)+' 行「'+s.columns[x].name+'」'+c:'').filter(Boolean)))
  return {data:live||done.length>1?{sheets:done}:{columns:done[0].columns,rows:done[0].rows},sheets:done,preview:done[0].columns.map(c=>c.name).join(' | '),brief:(done.length>1?done.length+' 张表，':'')+count+' 行',note:{rows:count,...(done.length>1?{sheets:done.map(s=>s.name)}:{}),...(live?{worked_out:done.map(s=>({sheet:s.name,last_row:s.rows.at(-1)}))}:{}),...(bad.length?{wrong:bad.slice(0,20),wrong_note:'这几格的公式算出来是错的，改好再交'}:{}),...(unsure.length?{not_worked_out:unsure.slice(0,20).map(x=>x.sheet+' '+x.at+'（'+x.why+'）').join('、')+'：这里算不了，用 Excel 或 WPS 打开会自动算'}:{})}}
 }
 // ---------- the script ----------
 const RUN_CODE={name:'run_code',title:'计算和批量处理',effect:'write',effects:a=>onlyLooks(a?.code)?'read':'write',
  description:'写一段 JavaScript 一次办完：算比例、毛利、分摊、对账；合并几份表；把几十条记录查出来、算好、写回去、存成表格。要查很多条、改很多条时写一段脚本，不要一条条调用；只是搜一个词、看一条记录，直接用 find、open_record。数字在台账或表格里就引用，不要抄。data 是 ledger、file、files 引用的数据，一行一个对象，键是列名（给了几份时 data[0]、data[1]）。最后一行写出结果，要交表就写 save_as。例：{"ledger":"应收款","code":"sumBy(data.filter(r=>r[\'状态\']!==\'已收\'),\'客户\',\'金额\')"}。单纯的台账合计用 query_ledger。',
  parameters:O({code:T('JavaScript，最后一行是结果。函数：sum(列表,"列名") avg groupBy sumBy(列表,"分组列","金额列") round(数,2) parseMoney("1.2万") add sub mul div(a,b,4) split(总额,份数或比例) daysBetween addDays，today 是今天。用工作台写 await desk.…：desk.ledger("应收款",{"状态":"未收"}) 全部行，每行带 ref；desk.file("报价.xlsx",{sheet:"厨房"}) 表格的行或文档的字；desk.cells(文件) 每格的位置、数和公式；desk.find("词")、desk.open(ref)、desk.work({who:"小林"})、desk.agenda({from:"2026-03-01"})；desk.save("名字",行、文字或 {表名:行}) 存成文件；desk.edit(文件,[…]) 同 edit_file；desk.tool("save_entries",{…}) 用别的工具，参数一样。要老板点头的自动进一张确认单。例：for(const r of await desk.ledger("应收款",{"状态":"未收"}))if(daysBetween(r.到期日,today)>30)await desk.tool("add_work",{items:[{title:"催"+r.客户}]})',{maxLength:200000}),what:T('给老板看的一句话：在做什么',{maxLength:60}),data:{description:'老板口头给的几个数，数字、列表或对象都行'},ledger:T('引用哪个台账'),where:WHERE,file:T('引用哪个文件（编号或名字）'),files:L(T(),'几份文件一起用时按顺序写编号或名字'),sheet:T('文件里的哪张表'),save_as:T('把算出来的表存成可以下载的表格，这里写标题；要存汇总就让最后一行是 {表:[…],汇总:{…}}',{maxLength:80})},['code']),
  label:a=>a.what?cut(a.what,40):/\bdesk\s*\./.test(a.code||'')?'查一批、算一批':'计算'+(a.ledger?'「'+cut(a.ledger,16)+'」里的数':a.files?.length>1?' '+a.files.length+' 份表格里的数':a.file||a.files?.length?'表格里的数':''),
  async run(a,ctx){
   if(ctx.approved)return carryOut(ctx)
   const s=ctx.state,given={},look=onlyLooks(a.code),{o,desk}=run(ctx,look),used=o.used
   if(a.data!==undefined)given.data=a.data
   // Names instead of ids for people and projects, plain numbers for amounts.
   if(a.ledger){const l=ledger(s,a.ledger),t=Company.table(s,l.id,{where:list(a.where),limit:1e6,day:ctx.day});given.ledger=plainRows(l,t.rows);used.push('台账「'+l.name+'」'+t.total+' 条')}
   const several=[...new Set([...(a.files||[]),...(a.file&&a.files?.length?[a.file]:[])])],names=several.length?several:a.file?[a.file]:[],read=[]
   for(const name of names){const f=await openFile(ctx,name),sh=pickSheet(f,names.length>1?undefined:a.sheet),t=readSheet(sh);read.push(asRecords(t));used.push((names.length>1?'第 '+read.length+' 份 ':'')+'「'+f.name+'」'+(list(f.sheets).length>1?'的'+sh.name:'')+' '+t.rows.length+' 行。'+[...profile(t),...within(t)].join('；'))}
   if(read.length)given.file=read.length>1?read:read[0]
   const keys=Object.keys(given),uses=/\bdesk\b/.test(a.code);let r,broke=null
   try{r=await ctx.calculate({code:a.code,data:keys.length>1?given:keys.length?given[keys[0]]:null,day:ctx.day,timeoutMs:uses?DESK_WAIT:WAIT,maxOut:OUT,...(uses?{desk}:{})})}catch(e){if(!o.receipts.length&&!o.artifacts.length&&!o.later.length)throw e;broke=e}
   const receipts=together(ctx,o,s,a.what),approval=later(o),done=o.done.length>60?[...o.done.slice(0,60),'还有 '+(o.done.length-60)+' 处']:o.done
   const story={done,waiting:o.later.length?'这 '+o.later.length+' 件要老板点确认，现在还没有办：'+o.later.map(x=>x.title).join('、'):'',failed:o.failed.slice(0,20),to_fix:o.held,undo_note:receipts.filter(x=>x.undo).length>1&&receipts.length>20?'写的步骤多，只有最后 20 步能撤回':''}
   if(broke)return {data:row({not_finished:broke.message+'。前面写好的都还在，不要重做，只补没办成的',...story,used}),brief:'办了一部分：'+cut(broke.message.replace(/（第 \d+ 行）.*$/,''),80),receipts,artifacts:o.artifacts,...(approval?{approval}:{}),bad:true}
   const made=[],empty=r.value===undefined,whole=r.value&&typeof r.value==='object'&&!Array.isArray(r.value)
   // The table may come together with its summary: {表:[…],汇总:…}. The longest list in there is the table.
   const part=a.save_as&&!r.table&&whole?Object.entries(r.value).map(([k,v])=>[k,asTable(v)]).filter(x=>x[1]).sort((x,y)=>y[1].rows.length-x[1].rows.length)[0]:null,table=r.table||part?.[1]
   if(a.save_as&&table)made.push(ctx.artifact({kind:'table',title:cut(a.save_as,60),data:{columns:table.columns,rows:table.rows}}))
   // A saved table is not handed back whole: what the model needs is its shape, and sums to compare with the summary.
   const seen=made.length&&{rows:table.rows.length,columns:profile({columns:table.columns.map(c=>c.name),rows:table.rows.map(cells=>({cells}))}),first:table.rows.slice(0,3)}
   const value=seen?(part?{...r.value,[part[0]]:seen}:seen):Array.isArray(r.value)?(x=>x.more?{rows:x.items,more:x.more}:r.value)(fitList(r.value,15000,'先汇总，或者用 save_as 存成表格')):r.value,wrote=o.receipts.length+o.artifacts.length
   return {data:row({result:empty?'':value===false||value===0||value===null?String(value):value,printed:r.logs,...story,used,saved:made.length?'已经存成表格「'+made[0].title+'」，老板可以下载。告诉他之前核对一遍：明细合计等于各组之和，也等于原表合计减去重复和退款':a.save_as?'结果不是表格，没有存。要存就让最后一行是一列对象':'',note:empty&&!wrote&&!approval?'没有结果：最后一行要写出要的数，不要只写 const':''}),
    brief:wrote?'办了 '+wrote+' 处'+(o.failed.length?'，'+o.failed.length+' 处没成':''):approval?'等你确认':empty?'没有结果':typeof value==='object'||/^\s*[[{]/.test(String(value))?used.length?cut(used.map(u=>u.split('。')[0]).join('，'),60):'算好了':cut(String(value),60),receipts,artifacts:[...o.artifacts,...made],...(approval?{approval}:{})}
  }}
 return {RUN_CODE,EDIT_FILE,cellView,madeTable}
}
