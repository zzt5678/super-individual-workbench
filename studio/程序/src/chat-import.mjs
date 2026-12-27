// Chat and old-record import on the server: batches, raw text storage, rule proposals and the batched model job.
// Raw messages live in their own tables (business content: they go into backups and come back with a restore),
// never in the snapshot. Proposals only ever enter the inbox through `inbox-add`; nothing here changes business data.
import {randomBytes,randomUUID} from 'node:crypto'
import {ChatParse} from './chat-parse.mjs'
import {fail} from './http.mjs'
import {ensure,today,inboxKinds,knownName} from './domain.mjs'
import {AIPrompt} from './ai-prompt.mjs'
const SOURCES=['chat','table','prose','raw']
const TYPES=['staff','self','client','ignore']
const MAX_TEXT=32*1024*1024
const PART_CHARS=12000
// A model on this computer usually has a small context: smaller parts keep the rules and the data inside it.
const LOCAL_PART_CHARS=4000
// Text whose format was not recognised (SPEC3 1.3): smaller parts, the AI has to work out who said what.
const RAW_PART_CHARS=6000
// Where a part came from, for AIPrompt.material: {kind, name, ref} as before, plus the folder path of a file from a
// 聊天记录文件夹. Read as text (String(source)) it is that path, or the import's name.
export function sourceOf(name,ref,path=''){
 const v={kind:'chat',name:String(name||''),ref:String(ref||''),...(path?{path:String(path)}:{})}
 Object.defineProperty(v,'toString',{value(){return this.path||this.name},enumerable:false})
 return v
}
// ai: createAI's result (server.mjs passes the one it made); without it only the rules and the boss's own AI sort.
export function registerChatImport(routes,{store,logger=null,engine=null,ai=null,now=()=>Date.now(),wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const db=store.db
 store.table({name:'chat_batches',kind:'content',sql:"CREATE TABLE IF NOT EXISTS chat_batches(id TEXT PRIMARY KEY,space TEXT NOT NULL,name TEXT NOT NULL,at INTEGER NOT NULL,day TEXT NOT NULL,source TEXT NOT NULL,format TEXT NOT NULL,count INTEGER NOT NULL,range TEXT NOT NULL,speakers TEXT NOT NULL,status TEXT NOT NULL,stats TEXT NOT NULL,meta TEXT NOT NULL,error TEXT NOT NULL DEFAULT '')",after:['CREATE INDEX IF NOT EXISTS chat_batches_space ON chat_batches(space,at)']})
 store.table({name:'chat_messages',kind:'content',sql:'CREATE TABLE IF NOT EXISTS chat_messages(batch TEXT NOT NULL,n INTEGER NOT NULL,space TEXT NOT NULL,hash TEXT NOT NULL,dup INTEGER NOT NULL DEFAULT 0,speaker TEXT NOT NULL,time TEXT NOT NULL,approx INTEGER NOT NULL DEFAULT 0,kind TEXT NOT NULL,text TEXT NOT NULL,PRIMARY KEY(batch,n))',after:['CREATE INDEX IF NOT EXISTS chat_messages_hash ON chat_messages(space,hash)']})
 store.table({name:'chat_parts',kind:'content',sql:"CREATE TABLE IF NOT EXISTS chat_parts(batch TEXT NOT NULL,i INTEGER NOT NULL,from_n INTEGER NOT NULL,to_n INTEGER NOT NULL,chars INTEGER NOT NULL,status TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',items INTEGER NOT NULL DEFAULT 0,rules TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(batch,i))"})
 store.table({name:'chat_names',kind:'content',sql:'CREATE TABLE IF NOT EXISTS chat_names(space TEXT NOT NULL,name TEXT NOT NULL,type TEXT NOT NULL,ref TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(space,name))'})
 // A job cannot survive a restart in the middle of a model call: it waits for the owner to press 继续.
 db.prepare("UPDATE chat_parts SET status='queued' WHERE status='running'").run()
 db.prepare("UPDATE chat_batches SET status='paused',error='工作台重启过，点「继续」接着整理' WHERE status='running'").run()
 const J=v=>JSON.stringify(v)
 const P=(v,d)=>{try{return JSON.parse(v)}catch{return d}}
 const row=(space,id)=>db.prepare('SELECT * FROM chat_batches WHERE id=? AND space=?').get(String(id||''),space)
 const partsOf=id=>db.prepare('SELECT i,from_n,to_n,chars,status,error,items FROM chat_parts WHERE batch=? ORDER BY i').all(id).map(p=>({i:p.i,from:p.from_n,to:p.to_n,chars:p.chars,status:p.status,error:p.error,items:p.items}))
 function pub(b){
  const parts=partsOf(b.id),n=k=>parts.filter(p=>p.status===k).length
  return {id:b.id,name:b.name,at:new Date(b.at).toISOString(),day:b.day,source:b.source,format:b.format,label:ChatParse.formats[b.format]||ChatParse.kindLabel(b.format)||'',count:b.count,range:P(b.range,{}),speakers:P(b.speakers,[]),status:b.status,stats:P(b.stats,{}),error:b.error||'',
   ai:parts.length?{parts:parts.length,done:n('done'),failed:n('failed'),queued:n('queued')+n('running'),skipped:n('skipped')}:null,mask:!!P(b.meta,{}).mask,mine:!!P(b.meta,{}).mine||b.status==='waiting',...(P(b.meta,{}).raw?{raw:true}:{}),...(P(b.meta,{}).path?{path:P(b.meta,{}).path}:{})}
 }
 function aiInfo(){
  try{const a=ai.status();return {available:!!a.available,state:a.state,host:a.host,local:!!a.local,...(a.why?{why:a.why}:{})}}
  catch{return {available:false,state:'unset',host:'',local:false}}
 }
 const gate=space=>{if(!ai)throw fail(409,'助手还没有激活，现在可以先按规则放进待确认',{code:'none'});ai.gate(space);return aiInfo()}
 const busy=space=>engine?.lock?.has?.(space)
 // Proposals go in 200 at a time; the inbox skips anything it has already seen (same key).
 async function addItems(space,items,day,{actor='import',label='聊天导入',by=''}={}){
  let added=0,skipped=0,failed=0
  for(let i=0;i<items.length;i+=200){
   const chunk=items.slice(i,i+200)
   for(let k=0;k<20&&busy(space);k++)await wait(500)
   try{
    const before=store.get(space,day).inbox?.length||0
    const r=store.apply(space,{type:'inbox-add',items:chunk,...(by?{by}:{})},{on:day,actor,via:label,label})
    const n=(r.state.inbox?.length||0)-before
    added+=n;skipped+=chunk.length-n
   }catch(e){failed+=chunk.length;logger?.warn('chat-inbox',{msg:String(e?.message||'').slice(0,160)})}
  }
  return {added,skipped,failed}
 }
 function names(space){
  return Object.fromEntries(db.prepare('SELECT name,type,ref FROM chat_names WHERE space=?').all(space).map(r=>[r.name,{type:r.type,id:r.ref}]))
 }
 function cleanMap(v){
  const out=Object.create(null)
  if(!v||typeof v!=='object'||Array.isArray(v))return out
  for(const [k,x] of Object.entries(v).slice(0,2000)){
   if(typeof k!=='string'||!k.trim()||k.length>80||!x||!TYPES.includes(x.type))continue
   out[k]={type:x.type,id:x.type==='staff'&&typeof x.id==='string'?x.id.slice(0,60):''}
  }
  return out
 }
 const str=(v,n)=>typeof v==='string'?v.trim().slice(0,n):''
 // Parses the raw text again on the server (same functions as the page), stores it and queues the work.
 async function create(ctx){
  const v=await ctx.json(MAX_TEXT+65536)
  const r=await importText(ctx.space,ctx.day,v)
  ctx.send(201,r)
 }
 // Who sorts the parts: 'builtin' (the assistant, now), 'mine' (an AI the boss connected, via 待处理) or '' (rules only).
 const routeOf=(v,src)=>src==='table'?'':v.ai?.on===true?'builtin':v.ai?.mine===true?'mine':''
 // One import: raw text in, batch out. Used by the page (create) and by 待处理 for files in the 收件夹.
 async function importText(space,day,v,{route:forced,messageKeys=null}={}){
  ensure(v&&typeof v==='object','请求内容格式不对')
  const src=SOURCES.includes(v.source)?v.source:'chat'
  const text=typeof v.text==='string'?v.text:''
  ensure(text.trim(),'没有可导入的内容')
  ensure(text.length<=MAX_TEXT,'内容太多了，请分几次导入')
  const s=store.get(space,day)
  let messages,format,table=null,warnings=[]
  if(src==='table'){
   table=ChatParse.table(text,str(v.tableKind,20))
   ensure(table&&table.rows.length,'没认出表格。请从表格里整块复制（带表头），或另存为 CSV 再选')
   messages=ChatParse.tableMessages(table);format=table.kind
  }else if(src==='prose'){
   messages=ChatParse.proseMessages(text);format='plain'
  }else if(src==='raw'){
   messages=ChatParse.rawMessages(text);format='raw'
  }else{
   const p=ChatParse.parse(text,{day,format:str(v.format,20)||undefined})
   messages=p.messages;format=p.format;warnings=p.warnings
  }
  ensure(messages.length,'没有认出任何内容')
  // A file dropped into the 收件夹 comes without the 对号入座 step: the names the boss matched before stand in for it,
  // so the boss is still recognised (and staff nicknames still map) when it is sorted later.
  const given=v.map&&typeof v.map==='object'&&Object.keys(v.map).length
  const map=cleanMap(given?v.map:typeof v.file==='string'?names(space):{})
  const totalRead=messages.length
  if(src==='chat'){
   messages=ChatParse.includeSpeakers(messages,map)
   if(!messages.length)throw fail(400,'已经忽略了全部说话人，请保留至少一位再继续',{code:'ignored'})
  }
  // Only the personal adapter can supply stable per-conversation identifiers. Never trust IDs from a request body.
  if(messageKeys!==null)ensure(forced===''&&src==='chat'&&Array.isArray(messageKeys)&&messageKeys.length===totalRead&&messageKeys.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)),'消息标识与本页不一致')
  const hashes=messageKeys===null?ChatParse.hashes(messages):messages.map(m=>messageKeys[m.n-1])
  const seen=new Set()
  for(let i=0;i<hashes.length;i+=500){
   const part=hashes.slice(i,i+500)
   for(const r of db.prepare('SELECT DISTINCT hash FROM chat_messages WHERE space=? AND hash IN ('+part.map(()=>'?').join(',')+')').all(space,...part))seen.add(r.hash)
  }
  const dup=new Set(),inBatch=new Set()
  messages.forEach((m,i)=>{if(seen.has(hashes[i])||inBatch.has(hashes[i]))dup.add(m.n);inBatch.add(hashes[i])})
  const fresh=messages.filter(m=>!dup.has(m.n))
  // Everything was imported before: say so, and do not leave an empty batch with the same name behind.
  if(!fresh.length)throw fail(409,'这些内容以前都导入过了（共 '+messages.length+' 条），没有新内容，这次没有再建导入记录',{code:'duplicate',duplicates:dup.size})
  const how=src==='table'?'':forced!==undefined?forced:routeOf(v,src)
  // Raw text has no rule findings: with no AI at all its parts still wait in 待处理 (「格式没认出来，要 AI 来整理」).
  const wantAI=how==='builtin',mine=how==='mine'||src==='raw'&&!wantAI
  const route=wantAI?gate(space):null
  if(busy(space))throw fail(409,'模型正在处理当前版本，请稍后再导入')
  const id='cb_'+randomBytes(6).toString('hex')
  const name=str(v.name,60)||(src==='table'?(table?.label||'表格'):src==='prose'?'往年资料':'聊天记录')
  const project=v.project===''?'':str(v.project,60)||'auto'
  const me=Object.entries(map).filter(([,x])=>x.type==='self').map(([k])=>k).slice(0,20)
  let items
  if(src==='table')items=ChatParse.tableItems(s,table,{batch:id,name}).filter(x=>!dup.has(ChatParse.parseRef(x.source.ref)?.n))
  else if(src==='prose')items=ChatParse.proseItems(s,fresh,{batch:id,name})
  else if(src==='raw')items=[]
  else items=[...ChatParse.aliasItems(s,map,fresh,{batch:id,name}),...ChatParse.extract(s,messages,{batch:id,name,day,map,project,skip:dup})]
  // Old projects that stopped (中止、取消…) are not proposed: the workbench has no 「已结束但没交付」 (D2).
  const stopped=src==='table'?ChatParse.tableStopped(table):0
  const stopNote=stopped?'有 '+stopped+' 行状态是中止（或取消、暂停、流标这类），没有登记':''
  if(stopNote)warnings=[...warnings,stopNote]
  const counts=new Map()
  for(const m of messages)if(m.speaker)counts.set(m.speaker,(counts.get(m.speaker)||0)+1)
  const speakers=[...counts].map(([n,c])=>({name:n,count:c})).sort((a,b)=>b.count-a.count).slice(0,200)
  const days=messages.map(m=>String(m.time).slice(0,10)).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)).sort()
  const stats={messages:messages.length,ignored:totalRead-messages.length,fresh:fresh.length,duplicate:dup.size,rules:items.length,byKind:ChatParse.summary(items),added:0,skipped:0,aiItems:0,warnings}
  const parts=wantAI||mine?ChatParse.parts(fresh,route?.local?LOCAL_PART_CHARS:src==='raw'?RAW_PART_CHARS:PART_CHARS):[]
  const path=typeof v.path==='string'?v.path.slice(0,300):''
  const meta={map,me,project,mask:wantAI&&v.ai?.mask===true,names:speakers.map(x=>x.name).slice(0,200),tableKind:table?.kind||'',...(mine?{mine:true}:{}),...(how==='mine'&&v.ai?.mine===true?{own:true}:{}),...(typeof v.file==='string'?{file:v.file.slice(0,170)}:{}),...(src==='raw'?{raw:true}:{}),...(path?{path}:{})}
  // A file read again every day (聊天记录文件夹): only the messages never seen before are stored, so a log that
  // grows day by day does not pile up copies of itself. Dedupe still works: the old ones are stored in earlier batches.
  const keep=v.freshOnly===true?fresh:messages
  store.tx(()=>{
   db.prepare('INSERT INTO chat_batches(id,space,name,at,day,source,format,count,range,speakers,status,stats,meta,error) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,space,name,Date.now(),day,src,format,messages.length,J({from:days[0]||'',to:days.at(-1)||''}),J(speakers),wantAI?'running':mine?'waiting':'done',J(stats),J(meta),'')
   const ins=db.prepare('INSERT INTO chat_messages(batch,n,space,hash,dup,speaker,time,approx,kind,text) VALUES(?,?,?,?,?,?,?,?,?,?)')
   const hashOf=new Map(messages.map((m,i)=>[m.n,hashes[i]]))
   keep.forEach(m=>ins.run(id,m.n,space,hashOf.get(m.n),dup.has(m.n)?1:0,String(m.speaker||'').slice(0,80),String(m.time||'').slice(0,20),m.approx?1:0,m.kind||'text',String(m.text||'')))
   const pin=db.prepare('INSERT INTO chat_parts(batch,i,from_n,to_n,chars,status,error,items,rules,at) VALUES(?,?,?,?,?,?,?,?,?,?)')
   for(const p of parts)pin.run(id,p.i,p.from,p.to,p.chars,'queued','',0,J(items.filter(x=>{const n=ChatParse.parseRef(x.source.ref)?.n;return n>=p.from&&n<=p.to})),Date.now())
   if(v.remember!==false){
    const put=db.prepare('INSERT INTO chat_names(space,name,type,ref,at) VALUES(?,?,?,?,?) ON CONFLICT(space,name) DO UPDATE SET type=excluded.type,ref=excluded.ref,at=excluded.at')
    for(const [k,x] of Object.entries(map))put.run(space,k,x.type,x.id||'',Date.now())
   }
  })
  let res={added:0,skipped:0,failed:0}
  if(!wantAI&&!mine){
   res=await addItems(space,items,day)
   stats.added=res.added;stats.skipped=res.skipped
   db.prepare('UPDATE chat_batches SET stats=? WHERE id=?').run(J(stats),id)
  }else if(wantAI)kick(space,id)
  logger?.info('chat-import',{space,source:src,format,messages:messages.length,dup:dup.size,rules:items.length,ai:wantAI,mine,parts:parts.length})
  return {batch:pub(row(space,id)),duplicates:dup.size,fresh:fresh.length,rules:{count:items.length,byKind:stats.byKind},added:res.added,skipped:res.skipped,...(stopNote?{stopped,note:stopNote}:{}),...(mine?{mine:true,parts:parts.length}:{})}
 }
 // ---------- the boss's own AI (待处理): one part at a time, handed out by queue.mjs ----------
 // Parts that wait for it: queued parts of batches in status 'waiting'.
 function waitingParts(space){
  return db.prepare("SELECT b.id AS batch,b.name AS name,b.meta AS meta,p.i AS i,p.chars AS chars,p.from_n AS from_n,p.to_n AS to_n,(SELECT COUNT(*) FROM chat_parts q WHERE q.batch=b.id) AS total FROM chat_parts p JOIN chat_batches b ON b.id=p.batch WHERE b.space=? AND b.status='waiting' AND p.status='queued' ORDER BY b.at,p.i").all(space).map(({meta,...p})=>{const m=P(meta,{});return {...p,...(m.raw?{raw:true}:{}),...(m.path?{path:m.path}:{})}})
 }
 // Who spoke in this import (new messages only) but cannot be matched to anyone the workbench knows (SPEC3 1.3):
 // not a saved name, not the boss, not a colleague by name or alias. → [{name, count}], most messages first.
 function unknownNames(space,id,s){
  // Raw text has no speakers: count them from the usual separators when most lines have one (D6).
  const meta=P(row(space,id)?.meta,{}),raw=!!meta.raw
  const rows=raw?ChatParse.rawSpeakers(db.prepare("SELECT text FROM chat_messages WHERE batch=? AND space=? AND dup=0 ORDER BY n LIMIT 20000").all(id,space).map(r=>r.text)).map(x=>({speaker:x.name,n:x.count}))
   :db.prepare("SELECT speaker,COUNT(*) AS n FROM chat_messages WHERE batch=? AND space=? AND dup=0 AND speaker<>'' AND kind<>'system' GROUP BY speaker ORDER BY n DESC LIMIT 400").all(id,space)
  if(!rows.length||!s)return []
  // Known = a saved pairing or a rule guess (ChatParse.match; a client guessed only from 「先生」「建材」 in the name still counts
  // as unknown: the AI should propose who he is), or Domain.knownName (the boss's selfAliases, a colleague's
  // name or alias, a known outside contact).
  let found
  try{found=ChatParse.match(s,rows.map(r=>({name:r.speaker,count:Number(r.n)})),names(space))}catch{return []}
  return found.filter(x=>meta.map?.[x.name]?.type!=='ignore'&&(!x.type||x.type==='client'&&x.how==='hint')&&!knownName(s,x.name)).slice(0,30).map(x=>({name:String(x.name).slice(0,40),count:x.count}))
 }
 // Also enforce the saved selection on jobs queued before this version.
 function partRows(id,part,meta){
  const rows=db.prepare('SELECT n,speaker,time,approx,kind,text FROM chat_messages WHERE batch=? AND n BETWEEN ? AND ? AND dup=0 ORDER BY n').all(id,part.from_n,part.to_n).map(m=>({...m,approx:!!m.approx}))
  return ChatParse.includeSpeakers(rows,meta.map)
 }
 // The material of one part: the transcript and the batch's own notes (who is the boss, which project).
 function partMaterial(space,id,i){
  const b=row(space,id);ensure(b,'这次导入已经删除了')
  const part=db.prepare('SELECT * FROM chat_parts WHERE batch=? AND i=?').get(id,i);ensure(part,'没有这一块')
  const meta=P(b.meta,{})
  const msgs=partRows(id,part,meta)
  const total=db.prepare('SELECT COUNT(*) AS n FROM chat_parts WHERE batch=?').get(id).n
  return {batch:b.id,name:b.name,source:b.source,i:part.i,total,status:part.status,day:b.day,me:meta.me||[],project:meta.project??'auto',map:meta.map||{},text:ChatParse.transcript(msgs).slice(0,40000),ref:ChatParse.refOf(id,part.from_n),messages:msgs,rules:P(part.rules,[]),raw:!!meta.raw,path:meta.path||''}
 }
 // Results of one part from the boss's own AI. ai: proposal items as the AI wrote them; check(item) → problems.
 // Returns per-item feedback; the part is marked done (a part already done is reported, not added again).
 async function finishPart(space,id,i,ai,{by='我的 AI',check=null,day=today()}={}){
  const m=partMaterial(space,id,i)
  if(!['queued','running'].includes(m.status))return {already:true,added:[],rejected:[],msg:'这一块已经处理过了'}
  const list=Array.isArray(ai)?ai.slice(0,200):[]
  const rejected=[],keep=[]
  list.forEach((x,index)=>{
   let r
   try{r=AIPrompt.proposals([x],{source:{kind:'chat',name:m.name,ref:m.ref}})}catch{r={items:[]}}
   if(!r.items.length){rejected.push({index,problems:[!x||typeof x!=='object'?'这一条不是一个对象':!inboxKinds.includes(x.kind)?'kind 只能是 '+inboxKinds.join('、'):'payload 缺主要内容（task/waiting/decision/requirement 写 body，lesson 写 problem，person/project 写 name，asset 写 title，memory 写 text）']});return}
   keep.push({index,item:r.items[0]})
  })
  // The rule findings of this part were handed to the AI as 候选 with the material (take_job): it kept what it
  // wanted by writing it into its own items. What it left out is not added behind its back (blind test F1).
  const merged=ChatParse.merge(m.rules,keep.map(k=>k.item),m.messages,{batch:id,name:m.name}).slice(0,keep.length)
  const dropped=Math.max(0,(m.rules||[]).length-merged.filter(x=>(m.rules||[]).some(r=>r.key&&r.key===x.key)).length)
  const label=String(by).slice(0,30)
  const final=[]
  merged.forEach((x,k)=>{
   const fromAI=k<keep.length
   // A model cannot vouch for itself: what the boss's AI wrote or changed stays below 「把握高的全部确认」.
   const item=fromAI?{...x,confidence:Math.min(Number(x.confidence)||0.5,0.7),source:{...x.source,name:String(m.name+' · '+label+' 整理').slice(0,60)}}:x
   if(fromAI&&check){const problems=check(item);if(problems.length){rejected.push({index:keep[k].index,problems});return}}
   // How it came: a rule finding taken as it was, a rule finding the AI changed, or the AI's own (D7).
   const rule=fromAI?(m.rules||[]).find(r=>r.key&&r.key===x.key):null
   const how=!fromAI?'rule':!rule?'own':sameAsRule(rule,keep[k].item)?'kept':'edited'
   final.push({item,index:fromAI?keep[k].index:null,how})
  })
  const before=new Set((store.get(space,day).inbox||[]).map(x=>x.id))
  // What the AI wrote goes in under its name; rule findings it did not touch go in as plain import findings.
  const mineRes=await addItems(space,final.filter(f=>f.index!==null).map(f=>f.item),m.day,{actor:'agent:'+label,label:'我的 AI · '+label,by:label})
  const ruleRes=await addItems(space,final.filter(f=>f.index===null).map(f=>f.item),m.day)
  const res={added:mineRes.added+ruleRes.added,skipped:mineRes.skipped+ruleRes.skipped,failed:mineRes.failed+ruleRes.failed}
  const now=store.get(space,day).inbox||[]
  const added=[]
  for(const f of final){
   if(f.index===null)continue
   const x=now.find(v=>v.key===f.item.key&&!before.has(v.id))
   if(x)added.push({index:f.index,id:x.id,what:'',from:{kept:'规则候选，原样采用',edited:'规则候选，你改过',own:'你自己找到的'}[f.how]||''})
   else rejected.push({index:f.index,problems:['和待确认里已有的一条重复，没有再放']})
  }
  setPart(id,i,{status:'done',items:res.added,error:''})
  bump(id,res,keep.length)
  const left=db.prepare("SELECT COUNT(*) AS n FROM chat_parts WHERE batch=? AND status IN ('queued','running')").get(id).n
  if(!left)setBatch(id,{status:'done',error:''})
  rejected.sort((a,b)=>a.index-b.index)
  // Said apart, one line each: what went in (rule findings as they were / changed by the AI / its own), what did not, what it left out.
  const n=h=>added.filter(a=>final.find(f=>f.index===a.index)?.how===h).length
  const lines=['这一块整理完了。','放进待确认 '+added.length+' 条'+(added.length?'：原样采用规则候选 '+n('kept')+' 条，改过的规则候选 '+n('edited')+' 条，你自己找到的 '+n('own')+' 条。':'。')]
  if(ruleRes.added)lines.push('规则另外放进去 '+ruleRes.added+' 条。')
  if(rejected.length)lines.push('没放进去 '+rejected.length+' 条（原因见下面或 rejected）。')
  if(dropped)lines.push('规则候选里你没收的 '+dropped+' 条，不会放进待确认。')
  if(left)lines.push('这次导入还剩 '+left+' 块。')
  return {added,rejected,left,dropped,msg:lines.join('\n')}
 }
 // A rule finding the AI handed back unchanged: same kind, and every field it wrote says what the rule said.
 function sameAsRule(rule,ai){
  if(!rule||!ai||rule.kind!==ai.kind)return false
  const norm=v=>typeof v==='string'?v.replace(/\s+/g,'').trim():JSON.stringify(v)
  const p=ai.payload||{},r=rule.payload||{}
  return Object.entries(p).every(([k,v])=>v===''||v==null||Array.isArray(v)&&!v.length||norm(v)===norm(r[k]))
 }
 // ---------- the model job: one part at a time, results straight into the inbox ----------
 const running=new Map()
 // Parts that lay waiting because no assistant was there (or it could not work just then) go on by themselves once it can.
 // Not the ones the boss gave to his own AI, nor what somebody has taken from 待处理. Out of quota: tried again after ten minutes.
 function pickUp(space){
  if(!ai?.ready?.())return 0
  try{ai.gate(space)}catch{return 0}
  let n=0
  for(const b of db.prepare("SELECT id,status,meta FROM chat_batches WHERE space=? AND status IN ('waiting','paused') ORDER BY at").all(space)){
   const m=P(b.meta,{}),go=b.status==='waiting'?!m.own:m.hold>0&&now()-m.hold>=600000
   if(!go||running.has(b.id)||taken(space,b.id))continue
   if(!db.prepare("SELECT 1 FROM chat_parts WHERE batch=? AND status='queued' LIMIT 1").get(b.id))continue
   const {mine:_,hold:__,...meta}=m
   setBatch(b.id,{status:'running',error:'',meta:J(meta)});kick(space,b.id);n++
  }
  return n
 }
 // A part of this import somebody has on lease from 待处理 (queue.mjs keeps the leases; the table may not be there yet).
 const taken=(space,id)=>{try{return !!db.prepare('SELECT 1 FROM queue_leases WHERE space=? AND substr(id,1,?)=? AND until>? LIMIT 1').get(space,('extract:'+id+'#').length,'extract:'+id+'#',now())}catch{return false}}
 function kick(space,id){
  if(running.has(id))return running.get(id)
  const job=loop(space,id).catch(e=>logger?.warn('chat-job',{msg:String(e?.message||'').slice(0,200)})).finally(()=>running.delete(id))
  running.set(id,job)
  return job
 }
 const setPart=(id,i,fields)=>{const k=Object.keys(fields);db.prepare('UPDATE chat_parts SET '+k.map(x=>x+'=?').join(',')+',at=? WHERE batch=? AND i=?').run(...k.map(x=>fields[x]),Date.now(),id,i)}
 const setBatch=(id,fields)=>{const k=Object.keys(fields);db.prepare('UPDATE chat_batches SET '+k.map(x=>x+'=?').join(',')+' WHERE id=?').run(...k.map(x=>fields[x]),id)}
 function bump(id,add,aiItems){
  const b=db.prepare('SELECT stats FROM chat_batches WHERE id=?').get(id);if(!b)return
  const st=P(b.stats,{});st.added=(st.added||0)+add.added;st.skipped=(st.skipped||0)+add.skipped;st.aiItems=(st.aiItems||0)+(aiItems||0)
  setBatch(id,{stats:J(st)})
 }
 async function loop(space,id){
  for(;;){
   const b=row(space,id)
   if(!b||b.status!=='running')return
   const part=db.prepare("SELECT * FROM chat_parts WHERE batch=? AND status='queued' ORDER BY i LIMIT 1").get(id)
   if(!part){
    const failed=db.prepare("SELECT COUNT(*) AS n FROM chat_parts WHERE batch=? AND status='failed'").get(id).n
    setBatch(id,{status:failed?'failed':'done',error:failed?failed+' 批没整理成，可以重试，或剩下的只按规则处理':''})
    return
   }
   setPart(id,part.i,{status:'running',error:''})
   const meta=P(b.meta,{}),rules=P(part.rules,[])
   const msgs=partRows(id,part,meta)
   if(!msgs.length){setPart(id,part.i,{status:'skipped',items:0});continue}
   let out
   try{
    const unknown=meta.raw?[]:unknownNames(space,id,store.get(space,b.day))
    out=await ai.run(space,{purpose:'extract',input:{text:ChatParse.transcript(msgs).slice(0,40000),source:sourceOf(b.name,ChatParse.refOf(id,part.from_n),meta.path),me:meta.me||[],...(meta.raw?{raw:true}:{}),...(unknown.length?{unknown}:{})},mask:!!meta.mask,names:meta.mask?meta.names||[]:[]},{day:b.day})
   }catch(e){
    const code=e?.extra?.code||e?.code||''
    if(!row(space,id))return
    // Nothing is wrong with this part: the assistant cannot work just now. The rest waits and goes on by itself (pickUp).
    if(['consent','none','limit','quota'].includes(code)){
     setPart(id,part.i,{status:'queued',error:''})
     setBatch(id,{status:'paused',error:String(e.message||'').slice(0,200),meta:J({...meta,hold:code==='quota'?now():1})})
     return
    }
    setPart(id,part.i,{status:'failed',error:String(e?.message||'这一批没有整理成').slice(0,200)})
    continue
   }
   if(!row(space,id))return
   const merged=ChatParse.merge(rules,Array.isArray(out?.data)?out.data:[],msgs,{batch:id,name:b.name})
   const res=await addItems(space,merged,b.day,{actor:'ai:聊天导入',label:'助手 · 聊天导入'})
   setPart(id,part.i,{status:'done',items:res.added})
   bump(id,res,(out?.data||[]).length)
  }
 }
 async function rulesOnly(space,id){
  const b=row(space,id);ensure(b,'找不到这次导入，请刷新')
  const left=db.prepare("SELECT i,rules FROM chat_parts WHERE batch=? AND status IN ('queued','failed') ORDER BY i").all(id)
  setBatch(id,{status:'paused'})
  let total={added:0,skipped:0}
  for(const p of left){
   const res=await addItems(space,P(p.rules,[]),b.day)
   total.added+=res.added;total.skipped+=res.skipped
   setPart(id,p.i,{status:'skipped',items:res.added,error:''})
  }
  bump(id,total,0)
  setBatch(id,{status:'done',error:''})
  return total
 }
 // Deleting a batch removes its raw text, its proposals that were never confirmed (open or turned down,
 // quote and all) and the model answers cached for it. Confirmed records, the journal and older backups stay.
 // The proposals' keys are remembered so importing the same text again does not bring them back.
 function remove(space,id,via){
  const b=row(space,id);ensure(b,'找不到这次导入，请刷新')
  setBatch(id,{status:'deleting'})
  const prefix='chat:'+id+'#',mine=x=>String(x?.source?.ref||'').startsWith(prefix)
  let rejected=0
  for(let attempt=0;attempt<3;attempt++){
   const on=today(),cur=store.get(space,on)
   const gone=(cur.inbox||[]).filter(x=>mine(x)&&x.status!=='accepted')
   const open=gone.filter(x=>x.status==='open').length
   if(!gone.length)break
   const ids=new Set(gone.map(x=>x.id))
   const next=structuredClone(cur)
   next.inbox=next.inbox.filter(x=>!ids.has(x.id))
   next.inboxSeen=[...new Set([...gone.map(x=>x.key).filter(Boolean),...(next.inboxSeen||[])])].slice(0,5000)
   // Undo records keep before-copies of proposals; drop the ones from this import.
   next.undo=(next.undo||[]).map(e=>({...e,diffs:(e.diffs||[]).map(d=>d.pool!=='inbox'||!d.changed?d:{...d,changed:d.changed.filter(v=>!ids.has(v.rec?.id)),removed:d.removed.filter(v=>!ids.has(v.rec?.id)),added:d.added.filter(v=>!ids.has(v.id))}).filter(d=>d.changed?.length||d.removed?.length||d.added?.length||d.was!==undefined)})).filter(e=>e.diffs.length)
   next.rev=cur.rev+1
   next.changes=[{id:'i'+randomUUID(),on,msg:'删除了导入「'+b.name+'」，去掉了 '+gone.length+' 条没确认的提议'},...(next.changes||[])]
   try{store.commit(space,cur,next,{actor:'owner',via,command:{type:'chat-batch-delete',batch:id,rejected:open,removed:gone.length}});rejected=open;break}
   catch(e){if(attempt===2)throw e}
  }
  store.tx(()=>{
   for(const t of ['chat_messages','chat_parts'])db.prepare('DELETE FROM '+t+' WHERE batch=?').run(id)
   db.prepare('DELETE FROM chat_batches WHERE id=?').run(id)
   try{db.prepare("DELETE FROM ai_cache WHERE space=? AND substr(ref,1,?)=?").run(space,prefix.length,prefix)}catch{}
  })
  logger?.info('chat-delete',{space,rejected})
  return {deleted:id,rejected}
 }
 function source(space,ref,around){
  const r=ChatParse.parseRef(ref)
  if(!r)throw fail(404,'找不到这段原文')
  const b=row(space,r.batch)
  if(!b)throw fail(404,'这段原文所在的导入已经删除了')
  const k=Math.max(1,Math.min(30,Number(around)||5))
  const messages=db.prepare('SELECT n,speaker,time,approx,kind,text,dup FROM chat_messages WHERE batch=? AND n BETWEEN ? AND ? ORDER BY n').all(b.id,r.n-k,r.n+k).map(m=>({n:m.n,speaker:m.speaker,time:m.time,kind:m.kind,text:m.text,...(m.approx?{approx:true}:{}),...(m.dup?{dup:true}:{})}))
  return {batch:{id:b.id,name:b.name,source:b.source,format:b.format,at:new Date(b.at).toISOString(),count:b.count},focus:r.n,messages}
 }
 // ---------- routes (business scope: the owner's page) ----------
 const B=(m,p,h)=>routes.add(m,p,{need:'business',space:true},h)
 B('GET','/api/v1/chat/batches',ctx=>{pickUp(ctx.space);ctx.send(200,{items:db.prepare('SELECT * FROM chat_batches WHERE space=? ORDER BY at DESC LIMIT 200').all(ctx.space).map(pub),ai:aiInfo(),names:names(ctx.space)})})
 B('POST','/api/v1/chat/batches',create)
 B('POST','/api/v1/chat/check',async ctx=>{
  const v=await ctx.json(8*1024*1024)
  const list=Array.isArray(v?.hashes)?v.hashes.filter(x=>typeof x==='string'&&/^[0-9a-f]{16}$/.test(x)).slice(0,250000):[]
  let duplicates=0;const where=new Set(),found=new Set()
  for(let i=0;i<list.length;i+=500){
   const part=list.slice(i,i+500)
   const rows=db.prepare('SELECT m.hash AS hash,b.name AS name FROM chat_messages m JOIN chat_batches b ON b.id=m.batch WHERE m.space=? AND m.hash IN ('+part.map(()=>'?').join(',')+')').all(ctx.space,...part)
   const hit=new Set(rows.map(r=>r.hash));duplicates+=part.filter(h=>hit.has(h)).length
   for(const h of hit)found.add(h)
   for(const r of rows)if(where.size<3)where.add(r.name)
  }
  ctx.send(200,{duplicates,batches:[...where],found:[...found]})
 })
 B('GET','/api/v1/chat/batches/:id',ctx=>{const b=row(ctx.space,ctx.params.id);if(!b)throw fail(404,'找不到这次导入，请刷新');ctx.send(200,{batch:pub(b),parts:partsOf(b.id),running:running.has(b.id)})})
 B('POST','/api/v1/chat/batches/:id/pause',ctx=>{
  const b=row(ctx.space,ctx.params.id);ensure(b,'找不到这次导入，请刷新')
  if(b.status==='running')setBatch(b.id,{status:'paused',error:''})
  ctx.send(200,{batch:pub(row(ctx.space,b.id))})
 })
 B('POST','/api/v1/chat/batches/:id/resume',async ctx=>{
  const v=await ctx.json(4096).catch(()=>null)
  const b=row(ctx.space,ctx.params.id);ensure(b,'找不到这次导入，请刷新')
  ensure(partsOf(b.id).length,'这次导入只用了规则，没有要继续的')
  gate(ctx.space)
  if(v&&Number.isInteger(v.part))db.prepare("UPDATE chat_parts SET status='queued',error='' WHERE batch=? AND i=? AND status='failed'").run(b.id,v.part)
  else if(v?.failed)db.prepare("UPDATE chat_parts SET status='queued',error='' WHERE batch=? AND status='failed'").run(b.id)
  ensure(db.prepare("SELECT COUNT(*) AS n FROM chat_parts WHERE batch=? AND status='queued'").get(b.id).n,'没有要继续整理的部分了')
  const {hold:_,own:__,mine:___,...meta}=P(b.meta,{})
  setBatch(b.id,{status:'running',error:'',meta:J(meta)})
  kick(ctx.space,b.id)
  ctx.send(200,{batch:pub(row(ctx.space,b.id))})
 })
 // Hand the parts that are still to do to the boss's own AI (待处理) instead of the assistant.
 B('POST','/api/v1/chat/batches/:id/mine',ctx=>{
  const b=row(ctx.space,ctx.params.id);ensure(b,'找不到这次导入，请刷新')
  ensure(partsOf(b.id).length,'这次导入只用了规则，没有要整理的部分')
  ensure(b.status!=='running','助手正在整理，先点「暂停」')
  db.prepare("UPDATE chat_parts SET status='queued',error='' WHERE batch=? AND status IN ('failed','running')").run(b.id)
  ensure(db.prepare("SELECT COUNT(*) AS n FROM chat_parts WHERE batch=? AND status='queued'").get(b.id).n,'没有要整理的部分了')
  setBatch(b.id,{status:'waiting',error:'',meta:J({...P(b.meta,{}),mine:true,own:true})})
  ctx.send(200,{batch:pub(row(ctx.space,b.id))})
 })
 B('POST','/api/v1/chat/batches/:id/rules',async ctx=>{
  const total=await rulesOnly(ctx.space,ctx.params.id)
  ctx.send(200,{batch:pub(row(ctx.space,ctx.params.id)),...total})
 })
 B('DELETE','/api/v1/chat/batches/:id',ctx=>ctx.send(200,remove(ctx.space,ctx.params.id,ctx.identity?.label||'')))
 B('GET','/api/v1/chat/source',ctx=>ctx.send(200,source(ctx.space,ctx.url.searchParams.get('ref'),ctx.url.searchParams.get('around'))))
 B('GET','/api/v1/chat/names',ctx=>ctx.send(200,{names:names(ctx.space)}))
 return {kick,pickUp,running,pub,row,remove,source,rulesOnly,aiInfo,importText,waitingParts,partMaterial,finishPart,unknownNames}
}
