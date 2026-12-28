// Mounts the built-in assistant: /api/v1/brain/*. Contract: docs/brain.md §6.
import {fail} from '../http.mjs'
import {ensure,today} from '../domain.mjs'
import {createModel,BrainError,roomOf} from './model.mjs'
import {openSessions,newId} from './session.mjs'
import {createMemory} from './memory.mjs'
import {createAgent} from './agent.mjs'
import {createPacks} from './packs.mjs'
import {createRoutines,createWatcher,briefing,orders} from './routines.mjs'
import {createSkills} from './skills.mjs'
import {createSources,createHelper,readListed} from './sources.mjs'
import {chatSearch} from './chats.mjs'
import * as registry from './tools.mjs'
import {calculate} from './calc.mjs'
import {fetchPage} from './web.mjs'
import {readDocument,openArchive,writeXlsx,toCSV} from '../office.mjs'
import {createEyes,withEyes} from './eyes.mjs'
import {formatsOf,makeFile} from './pdf.mjs'
import {createWorkshop} from './workshop.mjs'
import {createMachines} from './machines.mjs'
import {createDoor} from './door.mjs'
import {join} from 'node:path'
import {execFile} from 'node:child_process'
const DOWNLOAD={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv; charset=utf-8',md:'text/markdown; charset=utf-8'}
const MAX_FILE=30*1024*1024
// Drawings, models and layered pictures: nothing in them can be read here, but the assistant can rename, sort and pack them.
const WORK_FILE=/\.(?:dwg|dxf|dwt|skp|3dm|3ds|max|rvt|rfa|pln|psd|ai|indd|blend|fbx|glb|gltf|obj|stl|stp|step|igs|ies|ppt|mp4|mov|mp3|m4a|wav)$/i
// The morning brief is the one routine that is on from the start; consent text says so. The rest wait for the boss.
export const ROUTINES=[
 {name:'早上的简报',when:{at:'08:30',days:'weekdays'},prompt:'看一下今天：日程、到期和逾期的事、等老板验收的、该催的、台账提醒、员工手上的活。写一份简报：最要紧的一到三件放最前面，说清楚为什么要紧、建议怎么办；其余一句话带过。不超过两百字。'},
 {name:'收工前看一眼',when:{at:'18:00',days:'weekdays'},prompt:'看一下今天的事：办完了什么，今天到期还没交的有谁，明天有什么安排需要今晚先准备。只说需要老板动手的，不超过一百二十字。都正常就回答：无事。',paused:true},
 {name:'每周小结',when:{at:'17:30',days:[5]},prompt:'小结这一周：办完了哪些要紧事，哪些拖了、拖在谁那里、原因是什么，每个人手上还有多少活，台账里下周到期的事项，下周最该盯的三件事。用数字说话，数字都要查出来的。',paused:true}
]
export function createBrain({routes,store,root,log,engine=null,brand=()=>({name:''}),home,env=process.env,fetch:f,now=()=>new Date(),version='',ports=()=>[],local=()=>false,options={}}){
 const sessions=openSessions(store,{now:()=>now().getTime()})
 const model=createModel({folder:store.folder,root,env,...(f?{fetch:f}:{}),now:()=>now().getTime(),...options.model})
 const skills=createSkills({store,sessions,readDocument,log,now,plays:space=>packs.active(space).playbooks})
 const memory=createMemory({sessions,model,log,skills,state:space=>store.get(space,today(now()))})
 const packs=createPacks({store,dir:join(root,'src','packs'),log})
 // Pictures and scans are read on this computer; the originals come from where the reference points (findPicture in eyes.mjs).
 const eyes=createEyes({log,...options.eyes})
 const sources=createSources({store,log,...(home?{home}:{}),readDocument,eyes,...options.sources})
 const stored=async(space,o)=>{
  if(o.blob)return store.db.prepare('SELECT bytes FROM files WHERE id=? AND space=?').get(o.blob,space)?.bytes
  if(o.doc){const d=store.db.prepare('SELECT d.rel,d.size,d.mtime,s.loc FROM brain_docs d JOIN brain_sources s ON s.id=d.source WHERE d.id=? AND d.space=?').get(o.doc,space);return d?readListed(d.loc,d).catch(()=>null):null}
  const [id,...inner]=String(o.file).split('/'),f=sessions.file(space,id,{bytes:true});return !inner.length?f?.bytes:f?openArchive(f.bytes).files.find(x=>x.name===inner.join('/'))?.data():null
 }
 const keepWords=(space,id,d)=>{try{store.db.prepare('UPDATE brain_files SET text=?,sheets=?,note=? WHERE id=? AND space=?').run((d.text||'').slice(0,2000000),d.sheets?JSON.stringify(d.sheets):'',d.note||'',id,space)}catch(e){log?.warn?.('brain-eyes',{what:'keep',msg:String(e.message).slice(0,120)})}}
 const seeing=withEyes({eyes,read:readDocument,load:o=>stored(o.space,o),keep:(o,d)=>keepWords(o.space,o.file,d)})
 const firm=space=>brand(space)?.name||(space==='demo'?'示例公司':'')
 const watcher=createWatcher({store,now,fetchPage:options.services?.fetchPage||fetchPage,refresh:(space,id)=>sources.refresh(space,id)})
 const routines=createRoutines({store,log,now,watcher,ready:()=>{try{agent.gate();return true}catch{return false}},run:async({space,routine,change=''})=>{
  // What was seen and what the last run noted is material: it goes with the scene, not with the boss's words.
  const thread='rt_'+String(routine.id).replace(/[^A-Za-z0-9_-]/g,'').padEnd(8,'0').slice(0,40),notes=briefing(routine,change)
  if(notes.length){sessions.ensureThread(space,thread,{title:routine.name.slice(0,24),via:'routine'});for(const n of notes)sessions.tell(space,thread,n,8000)}
  const {run,turn}=agent.send(space,{id:newId('tn_'),thread,text:orders(routine),agent:routine.agent||''},{day:today(now()),via:'routine',routine})
  await run.done
  if(run.turn.status==='failed')throw Error(run.turn.error?.text||'没有办完')
  return {turn:turn.id,thread:turn.thread}
 },...options.routines})
 const chats=chatSearch(store)
 const door=options.workshop===false?null:createDoor({store,log,now,shop:()=>workshop})
 const workshop=options.workshop===false?null:typeof options.workshop?.run==='function'?options.workshop:createWorkshop({store,...(home?{home}:{}),log,now,options:{ownPorts:ports,hidden:[root],door,room:()=>roomOf(model.config()),...options.workshop}})
 const machines=options.machines===false?null:typeof options.machines?.run==='function'?options.machines:createMachines({store,log,now,options:{room:()=>roomOf(model.config()),...options.machines}})
 const agent=createAgent({store,model,sessions,memory,tools:options.tools||{...registry,runTool:(name,args,ctx)=>registry.runTool(name,args,skills.equip(ctx))},packs,routines,services:{docs:sources,chats,calculate,fetchPage,workshop,machines,door,openArchive,readDocument:seeing,readText:async(name,bytes)=>(await readDocument(name,bytes)).text||'',...options.services},log,now,firm,locked:s=>!!engine?.lock?.has(s),limits:options.limits})
 const usageOut=()=>{const c=model.config();return {...sessions.usage(today(now())),limit:c?.dailyTokens||0}}
 function status(space){
  const m=model.status(),state=m.state==='ready'&&!agent.consented()?'consent':m.state,pk=agent.activePacks(space),p=store.setting('desk.prefs',{})||{}
  const list=(()=>{try{return routines.list(space)}catch{return []}})()
  // The line's own name carries a fingerprint, so that consent belongs to one server; the boss reads plain words.
  return {state,label:m.label||'内置助手',host:/^发行方专线 /.test(m.host)?'工作台发行方的模型服务':m.host,local:!!m.local,consent:agent.consented(),until:m.until||0,...(m.problem?{problem:m.problem}:{}),usage:usageOut(),
   notes:sessions.notes(space).length,routines:list.filter(r=>!r.paused).length,packs:pk.ids||[],running:agent.running(space),
   terms:agent.termsOf(space),starters:(pk.starters||[]).slice(0,6),firm:firm(space),version,prefs:{address:p.address||'',style:p.style||'简洁',size:p.size||'标准',staff:p.staff||'',trust:p.trust||'ask'},news:news(space)}
 }
 // What the timed jobs wrote in the last day, newest first.
 const news=space=>store.db.prepare("SELECT t.id,t.thread,t.at,t.items,h.title FROM brain_turns t JOIN brain_threads h ON h.id=t.thread WHERE t.space=? AND t.via='routine' AND t.status='done' AND t.at>? ORDER BY t.at DESC LIMIT 5").all(space,now().getTime()-864e5)
  .map(r=>({turn:r.id,thread:r.thread,name:r.title,at:new Date(r.at).toISOString(),text:sessions.parse(r.items,[]).filter(x=>x.k==='text').map(x=>x.text).join('\n').slice(0,1200)}))
 const wrap=h=>async ctx=>{
  try{return await h(ctx)}
  catch(e){
   if(ctx.res.headersSent)throw e
   if(e instanceof BrainError)throw fail(['unset','expired','consent'].includes(e.code)?409:e.code==='limit'||e.code==='quota'?429:502,e.message,{code:e.code})
   throw e
  }
 }
 const R=(method,path,handler,o={})=>routes.add(method,'/api/v1/brain'+path,{need:'business',space:true,...o},wrap(handler))
 const A=(method,path,handler)=>R(method,path,handler,{need:'admin'})
 const zoneOf=ctx=>String(ctx.req.headers['x-studio-time-zone']||'').slice(0,80)
 // ---------- status, activation, preferences ----------
 let reader=null
 R('GET','/status',async ctx=>{if(model.status().state==='expired')await model.renew();ctx.send(200,status(ctx.space))})
 R('POST','/consent',async ctx=>{const v=await ctx.json(1024);ensure(typeof v?.on==='boolean','请求内容格式不对');agent.consent(v.on);if(v.on)seed();log?.info('brain-consent',{on:v.on});ctx.send(200,status(ctx.space))},{need:'admin'})
 A('POST','/activate',async ctx=>{const v=await ctx.json(8192);model.activate(v?.code);if(model.status().local)seed();log?.info('brain-activate',{host:model.status().host});ctx.send(200,status(ctx.space))})
 A('POST','/deactivate',ctx=>{model.deactivate();agent.consent(false);log?.info('brain-deactivate');ctx.send(200,status(ctx.space))})
 // Pressed right after a renewal: ask the operator for the new date before saying 「过期」.
 A('POST','/test',async ctx=>{if(model.status().state==='expired')await model.renew();agent.gate();const r=await model.test();ctx.send(200,{ok:r.ok,ms:r.ms,...(r.ok?{}:{error:r.error,code:r.code})})})
 A('POST','/prefs',async ctx=>{
  const v=await ctx.json(2048),next={...(store.setting('desk.prefs',{})||{})}
  if(typeof v?.address==='string'){ensure(v.address.trim().length<=14&&!/[<>\p{Cc}]/u.test(v.address),'称呼写短一点，14 个字以内');next.address=v.address.trim()}
  if(typeof v?.staff==='string'){ensure(v.staff.trim().length<=14&&!/[<>\p{Cc}]/u.test(v.staff),'团队称呼写短一点，14 个字以内');next.staff=v.staff.trim()||'员工'}
  if(v?.style!==undefined){ensure(['简洁','详细'].includes(v.style),'选项无效');next.style=v.style}
  // How often he is asked before something is done: every time, only for what reaches beyond the workbench, or hardly ever.
  if(v?.trust!==undefined){ensure(['ask','usual','all'].includes(v.trust),'选项无效');if(v.trust!==(next.trust||'ask'))log?.info('brain-trust',{to:v.trust});next.trust=v.trust}
  if(v?.size!==undefined){ensure(['标准','大号','特大'].includes(v.size),'选项无效');next.size=v.size}
  store.setSetting('desk.prefs',next);ctx.send(200,status(ctx.space))
 })
 const seed=()=>{try{routines.seed('private',ROUTINES)}catch(e){log?.warn('brain-seed',{msg:String(e.message||'').slice(0,120)})}}
 // ---------- conversations ----------
 R('GET','/threads',ctx=>ctx.send(200,{items:sessions.listThreads(ctx.space,{q:(ctx.url.searchParams.get('q')||'').slice(0,100),archived:ctx.url.searchParams.get('archived')==='1'})}))
 R('GET','/threads/:id',ctx=>{
  const v=sessions.thread(ctx.space,ctx.params.id)
  v.turns=v.turns.map(t=>{const r=agent.runs.get(t.id);return r?{...r.turn,...(t.feedback?{feedback:t.feedback}:{})}:t})
  ctx.send(200,v)
 })
 R('POST','/threads/:id',async ctx=>ctx.send(200,{thread:sessions.editThread(ctx.space,ctx.params.id,await ctx.json(4096))}))
 R('DELETE','/threads/:id',ctx=>{ensure(!agent.running(ctx.space).includes(ctx.params.id),'这个对话里还有事在办，先停下再删');sessions.removeThread(ctx.space,ctx.params.id);ctx.send(200,{ok:true})})
 const open=new Set()
 // One stream format for a new turn and for picking one up again.
 function stream(ctx,run,after){
  const {req,res}=ctx
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'})
  let off=()=>{},over=false
  const finish=()=>{if(over)return;over=true;open.delete(finish);clearInterval(beat);off();res.end()}
  const write=e=>{if(over)return;res.write('data: '+JSON.stringify(e)+'\n\n');if(e.t==='end')queueMicrotask(finish)}
  const beat=setInterval(()=>res.write(': ping\n\n'),15000)
  // The page going away does not stop the work; only 「停止」 does.
  req.on('close',finish);res.on('close',finish)
  open.add(finish)
  if(run)off=agent.watch(run.id,after,write)||off
  return {write,finish}
 }
 R('POST','/send',async ctx=>{
  const v=await ctx.json(16*1024*1024)
  const r=agent.send(ctx.space,v,{day:ctx.day,zone:zoneOf(ctx)})
  const s=stream(ctx,r.run,0)
  if(!r.run)s.write({n:1,t:'end',turn:r.turn})
 })
 R('GET','/turns/:id/stream',ctx=>{
  const turn=sessions.turn(ctx.space,ctx.params.id);if(!turn)throw fail(404,'这条消息已经不在了')
  const run=agent.runs.get(turn.id),after=Math.max(0,Number(ctx.url.searchParams.get('after'))||0),s=stream(ctx,run,after)
  if(!run)s.write({n:after+1,t:'end',turn})
  else if(run.ended&&run.n<=after)s.write({n:after+1,t:'end',turn:run.turn})
 })
 R('POST','/turns/:id/stop',ctx=>ctx.send(200,agent.stop(ctx.space,ctx.params.id)))
 R('POST','/turns/:id/steer',async ctx=>ctx.send(200,agent.steer(ctx.space,ctx.params.id,(await ctx.json(16*1024*1024))?.text)))
 R('POST','/turns/:id/feedback',async ctx=>{const v=await ctx.json(4096);ensure(typeof v?.ok==='boolean','请求内容格式不对');sessions.feedback(ctx.space,ctx.params.id,{ok:v.ok,note:String(v.note||'').slice(0,600),at:now().toISOString()});ctx.send(200,{ok:true})})
 R('POST','/approvals/:id',async ctx=>{const v=await ctx.json(262144);ensure(typeof v?.ok==='boolean','请求内容格式不对');const r=await agent.decide(ctx.space,ctx.params.id,v.ok,{day:ctx.day,zone:zoneOf(ctx),values:v.values&&typeof v.values==='object'?v.values:null});ctx.send(200,{approval:{id:r.approval.id,title:r.approval.title,lines:r.approval.lines,status:r.approval.status,result:r.approval.result||''},receipts:r.receipts,...(r.turn?{turn:r.turn}:{})})})
 // 存下 or 不用 for the one improvement proposed under an answer.
 R('POST','/turns/:id/offer',async ctx=>{const v=await ctx.json(2048);ensure(typeof v?.ok==='boolean'&&typeof v.offer==='string','请求内容格式不对');const turn=agent.turnOf(ctx.space,ctx.params.id);ensure(turn,'这条回答已经不在了');const r=skills.settle(ctx.space,turn,v.offer,v.ok,{day:ctx.day})
  // The receipt knows what it belongs to: taking it back opens the question again.
  for(const x of turn.items)if(x.k==='receipt'&&r.receipts.some(y=>y.id===x.id))x.offer=v.offer
  if(r.receipts.length)sessions.saveTurn(turn);ctx.send(200,{item:r.item,receipts:r.receipts,items:turn.items})})
 R('POST','/undo',async ctx=>{const v=await ctx.json(1024);ctx.send(200,agent.undo(ctx.space,v?.id,{day:ctx.day}))})
 // ---------- files and documents ----------
 R('POST','/files',async ctx=>{
  let name='';try{name=decodeURIComponent(String(ctx.req.headers['x-file-name']||'')).replace(/[\u0000-\u001f/\\]/g,'').trim()}catch{throw fail(400,'文件名格式不对')}
  ensure(name,'这个文件没有名字，改个名字再传')
  let bytes=await ctx.body(MAX_FILE);ensure(bytes.length,'这是一个空文件')
  // iPhone photos become ordinary ones: neither Word, nor a browser on Windows, nor a model can show them otherwise.
  if(/\.hei[cf]$/i.test(name)){const j=await eyes.toJPEG(bytes).catch(()=>null);if(j){bytes=j;name=name.replace(/\.hei[cf]$/i,'.jpg')}}
  // What cannot be read (a password, an old format, a broken page) is still a file he can have renamed, sorted and packed.
  // A big workbook takes seconds to read; the rest of the workbench must not wait for it.
  const shut={kind:'file',text:'',note:'这种文件的内容在这里看不到，可以放进工作间改名、整理、打包。'}
  let d=WORK_FILE.test(name)?shut:await (bytes.length<65536?Promise.resolve().then(()=>readDocument(name,bytes)):(reader||=createHelper()).run({kind:'read',name,bytes:new Uint8Array(bytes)},90000)).catch(e=>/\.pptx$/i.test(name)?shut:{...shut,note:String(e?.message||'这个文件读不出来').replace(/。$/,'')+'。原件收下了，可以改名、整理、打包。'})
  // The words on a picture are there in a moment. A long scan goes on by itself, and whoever reads it meanwhile waits for it.
  const words=eyes.wants(d)?eyes.fill(d,bytes):null,soon=words&&await Promise.race([words,new Promise(r=>setTimeout(r,20000).unref())]);if(soon)d=soon;else if(words)d={...d,note:'图上的字还在认，要用的时候再读一次就有了'}
  const id=sessions.addFile(ctx.space,{name,kind:d.kind,text:(d.text||'').slice(0,2000000),sheets:d.sheets,note:d.note||'',bytes})
  if(words&&!soon)words.then(v=>keepWords(ctx.space,id,v))
  ctx.send(201,{id,name,kind:d.kind,size:bytes.length,chars:(d.text||'').length,preview:(d.text||'').slice(0,300),...(d.note?{note:d.note}:{})})
 })
 R('GET','/artifacts/:id',ctx=>{const a=sessions.artifact(ctx.space,ctx.params.id);if(!a)throw fail(404,'这份内容已经不在了');ctx.send(200,a)})
 R('GET','/artifacts/:id/download',async ctx=>{
  const a=sessions.artifact(ctx.space,ctx.params.id);if(!a)throw fail(404,'这份内容已经不在了')
  if(a.kind==='file'){
   const f=sessions.file(ctx.space,a.data.file,{bytes:true});if(!f)throw fail(404,'这个文件已经不在了')
   return ctx.send(200,f.bytes,{mime:'application/octet-stream',headers:{'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(f.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,120))}})
  }
  const as=ctx.url.searchParams.get('as')||formatsOf(a)[0]
  ensure(formatsOf(a).includes(as),'不支持这种格式')
  const made=DOWNLOAD[as]?null:await makeFile(a,as,{eyes,load:ref=>{const i=ref.indexOf(':');return stored(ctx.space,{[ref.slice(0,i)]:ref.slice(i+1)})},firm:firm(ctx.space),brand:brand(ctx.space)||{},log,...(options.eyes?.browser?{browser:options.eyes.browser}:{})})
  const md=a.kind==='message'?String(a.data.text||''):String(a.data.markdown||''),out=made?made.bytes:as==='md'?'# '+a.title+'\n\n'+md:as==='csv'?toCSV(a.data.columns?a.data:a.data.sheets?.[0]||a.data):writeXlsx({sheets:a.data.sheets||[{name:a.title,columns:a.data.columns,rows:a.data.rows}]})
  const file=a.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,80)+'.'+(made?.ext||as)
  ctx.send(200,Buffer.isBuffer(out)?out:Buffer.from(out),{mime:made?.mime||DOWNLOAD[as],headers:{'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file)}})
 })
 // ---------- memory ----------
 const noteList=space=>({items:sessions.notes(space)})
 R('GET','/notes',ctx=>ctx.send(200,noteList(ctx.space)))
 R('POST','/notes',async ctx=>{
  const v=await ctx.json(8192),sp=ctx.space
  if(v?.op==='add')sessions.addNote(sp,{text:v.text,about:v.about||''})
  else if(v?.op==='edit')sessions.editNote(sp,v.id,v)
  else if(v?.op==='remove')sessions.removeNote(sp,v.id)
  else if(v?.op==='promote'){const n=sessions.note(sp,v.id);ensure(n,'这一条已经不在了');store.apply(sp,{type:'memory-add',text:n.text,tags:n.about?[n.about.slice(0,20)]:[],weight:2,source:{kind:'ai',name:'内置助手'}},{on:ctx.day,actor:'owner',via:'助手'});sessions.removeNote(sp,v.id)}
  else throw fail(400,'不支持此操作')
  ctx.send(200,noteList(sp))
 })
 // ---------- routines, packs, sources: each module checks its own input ----------
 R('GET','/routines',async ctx=>ctx.send(200,{items:await routines.list(ctx.space)}))
 A('POST','/routines',async ctx=>ctx.send(200,await routines.http(ctx.space,await ctx.json(32768))))
 R('GET','/packs',async ctx=>ctx.send(200,{items:await packs.list(ctx.space)}))
 A('POST','/packs',async ctx=>ctx.send(200,await packs.http(ctx.space,await ctx.json(4*1024*1024),{day:ctx.day,actor:'owner'})))
 R('GET','/sources',async ctx=>ctx.send(200,{items:await sources.list(ctx.space)}))
 A('POST','/sources',async ctx=>ctx.send(200,await sources.http(ctx.space,await ctx.json(6*1024*1024))))
 // ---------- what the assistant installed on this computer ----------
 const shop=async space=>{const f=workshop?await workshop.facts():{};return {facts:{os:f.os||'',isolated:!!f.isolated},items:workshop?workshop.list(space).map(w=>{const opens=door.opens(space,w.id),wrote=opens.length||door.writes(space,w.id,1).length;return wrote?{...w,opens,wrote:door.writes(space,w.id,1).length>0}:w}):[],
  // Put away, but what it wrote still stands and can be taken back.
  gone:workshop?[...new Map(door.standing(space).map(x=>[x.shop,x.program]))].filter(([id])=>!workshop.get(space,id)).map(([id,name])=>({id,name})):[]}}
 R('GET','/workshops',async ctx=>{if(!workshop)throw fail(404,'这个版本没有这项功能');ctx.send(200,await shop(ctx.space))})
 A('POST','/workshops',async ctx=>{
  if(!workshop)throw fail(404,'这个版本没有这项功能')
  const v=await ctx.json(4096),sp=ctx.space,w=workshop.get(sp,String(v?.id||''),{all:['writes','takeback'].includes(v?.op)}),name=String(v?.name||'');ensure(w&&w.id===v.id,'这个项目已经不在了，刷新一下')
  let log='',writes=null
  if(v.op==='start'){const ac=new AbortController(),end=()=>ac.abort();open.add(end);try{await workshop.startService(sp,w.id,name,{signal:ac.signal})}finally{open.delete(end)}}
  else if(v.op==='stop')await workshop.stopService(sp,w.id,name)
  else if(v.op==='keep')workshop.keepService(sp,w.id,name,v.on===true)
  else if(v.op==='archive')await workshop.archive(sp,w.id)
  else if(v.op==='shut')door.drop(w.id)
  else if(v.op==='writes')writes=door.writes(sp,w.id,100,String(v.before||''))
  else if(v.op==='takeback'){door.takeBack(sp,w.id,v.write);writes=door.writes(sp,w.id)}
  else if(v.op==='log')log=workshop.serviceLog(sp,w.id,name,{lines:200})
  else if(v.op==='reveal'){ensure(local(),'要在装工作台的那台电脑上打开');ensure(!w.missing,'这个文件夹已经不在了');execFile({darwin:'/usr/bin/open',win32:'explorer.exe'}[process.platform]||'xdg-open',[w.dir],()=>{})}
  else throw fail(400,'不支持此操作')
  ctx.send(200,{...await shop(sp),...(v.op==='log'?{log}:{}),...(writes?{writes}:{})})
 })
 // ---------- the boss's other machines ----------
 const mayAdd=ctx=>{ensure(ctx.space!=='demo','现在看的是示例数据，不连真的设备。先切到自己的工作台');ensure(local(),'要在装工作台的那台电脑上加设备')}
 const fleet=space=>({items:machines.list(space)})
 R('GET','/devices',async ctx=>{if(!machines)throw fail(404,'这个版本没有这项功能');ctx.send(200,fleet(ctx.space))})
 A('POST','/devices',async ctx=>{
  if(!machines)throw fail(404,'这个版本没有这项功能')
  const v=await ctx.json(16384),sp=ctx.space,op=String(v?.op||''),m=['add','line','checkAll'].includes(op)?null:machines.list(sp).find(x=>x.id===v?.id),ac=new AbortController(),end=()=>ac.abort(),signal=ac.signal;let more={}
  ensure(m||['add','line','checkAll'].includes(op),'这台设备已经不在名单里了，刷新一下')
  open.add(end)
  try{
   if(op==='line'){mayAdd(ctx);more={line:await machines.inviting()}}
   else if(op==='add'){mayAdd(ctx);const p=typeof v.password==='string'?v.password:'';ensure(p.length<=1000&&!/[\r\n\0]/.test(p),'密码里有换行，重新填一次')
    try{more={id:(await machines.add(sp,v,{password:p,signal})).id}}catch(e){if(e.code==='key')more={line:e.line,need:'key',error:'那台设备还不认识这个工作台。填一次登录密码，或者在它上面执行下面这一行，再点一次'};else throw e}}
   else if(op==='check')await machines.check(sp,m.id,{signal}).catch(e=>{if(!e.offline)throw e})
   else if(op==='checkAll')await machines.checkAll(sp,{signal})
   else if(op==='edit')machines.edit(sp,m.id,{name:v.name,note:v.note})
   else if(op==='revoke')machines.revoke(sp,m.id)
   else if(op==='remove')more={cleaned:(await machines.remove(sp,m.id,{signal})).cleaned}
   else if(op==='log')more={log:machines.journal(sp,m.id,60)}
   else throw fail(400,'不支持此操作')
  }finally{open.delete(end)}
  ctx.send(200,{...fleet(sp),...more})
 })
 function start(){
  machines?.watch?.('private')
  try{const n=sessions.repair();if(n)log?.info('brain-repair',{turns:n})}catch(e){log?.error('brain-repair',e)}
  if(agent.consented()&&model.status().state==='ready')seed()
  if(model.status().state==='expired')model.renew().catch(()=>{})
  routines.start();sources.start();door?.start()
  workshop?.start().catch(e=>log?.warn('workshop-start',{msg:String(e?.message||'').slice(0,160)}))
 }
 // A restored backup may hold a turn that was running when it was taken.
 const restored=()=>{routines.restored();store.setSetting('brain.packs.seen',null);return sessions.repair(new Set([...agent.runs.values()].filter(r=>!r.ended).map(r=>r.id)))}
 // Open pages, and waiting for a program to come up, would keep the listener from closing.
 const hangup=()=>{for(const f of [...open])f()}
 // Returns nothing when no turn is running, so the server can shut the database at once. The workshop hears of it in any
 // case: whatever it was about to start would keep running after us.
 function close(){hangup();routines.close();sources.close();reader?.stop();eyes.close();door?.close();const wait=[[...agent.runs.values()].some(r=>!r.ended)&&agent.close(),workshop?.live()?workshop.close():void workshop?.close(),void machines?.close()].filter(Boolean);return wait.length?Promise.allSettled(wait):null}
 return {start,restored,close,hangup,status,agent,sessions,model,memory,skills,packs,routines,sources,chats,workshop,machines,door,eyes}
}
