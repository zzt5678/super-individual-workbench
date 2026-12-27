// Runs the same questions against the real workbench with a real model and checks the outcome from facts.
//   STUDIO_CHAT_ENDPOINT=… STUDIO_CHAT_MODEL=… STUDIO_CHAT_KEY=… node operator/brain/evals/run.mjs [options]
//   STUDIO_LINK=<conversation.local.json> node operator/brain/evals/run.mjs [options]      the operator's signed line
// Every case gets its own copy of a freshly seeded invented company, so cases cannot influence each other and
// nothing touches a real data folder.
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {createHash,randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import {dirname,join,relative,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import {compare,judge,render} from './check.mjs'
import {table,thousands} from '../table.mjs'
const here=dirname(fileURLToPath(import.meta.url)),SRC=resolve(here,'../../../studio/程序/src'),SPACE='private',ZONE='Asia/Shanghai'
export const today=(now=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
const uid=p=>p+randomBytes(9).toString('hex')
// ---------- a workbench in a folder ----------
export async function workbench(folder){
 const {app}=await import(pathToFileURL(join(SRC,'server.mjs')).href),key=randomBytes(24).toString('hex')
 // home: the workbench looks for the owner's chat folders there; an eval must not find this computer's.
 const server=app({folder,key,home:folder,maintenance:false})
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)})
 return {base:'http://127.0.0.1:'+server.address().port,key,store:server.studio.store,
  close:()=>new Promise(ok=>{server.close(()=>setTimeout(ok,20));server.closeAllConnections()})}
}
export function seed(store,company,day){
 const names={},named=n=>{const s=store.get(SPACE,day);return [...s.people,...s.projects,...(s.company?.ledgers||[])].find(x=>x.name===n)?.id}
 const link=v=>typeof v==='string'&&/^@./.test(v)?names[v.slice(1)]??named(v.slice(1))??(()=>{throw Error('没有代号 '+v)})():Array.isArray(v)?v.map(link):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,link(x)])):v
 for(const [i,x] of render(company.commands,day).entries()){
  try{const r=store.apply(SPACE,link(x.command),{on:x.on||day,actor:'owner'});if(x.as)names[x.as]=r.state.changes[0].id}
  catch(e){throw Error('虚构公司第 '+(i+1)+' 条没写进去（'+(x.as||x.command?.type)+'）：'+e.message)}
 }
 if(company.firm)store.setSetting('brand',{name:company.firm,logo:'',accent:''})
}
// ---------- the public HTTP interface (docs/brain.md §6) ----------
export function client({base,key}){
 const headers={Authorization:'Bearer '+key,'X-Studio-Space':SPACE,'X-Studio-Time-Zone':ZONE}
 async function api(method,path,body,extra={}){
  const raw=Buffer.isBuffer(body),r=await fetch(base+'/api/v1/'+path,{method,headers:{...headers,...(body!==undefined&&!raw?{'Content-Type':'application/json'}:{}),...extra},body:body===undefined?undefined:raw?body:JSON.stringify(body)})
  const text=await r.text();let v;try{v=JSON.parse(text)}catch{v={error:text.slice(0,200)}}
  if(!r.ok)throw Object.assign(Error(v.error||'接口返回 '+r.status),{status:r.status,code:v.code||''})
  return v
 }
 async function* events(response){
  const dec=new TextDecoder();let rest=''
  for await(const b of response.body){
   rest+=dec.decode(b,{stream:true});let i
   while((i=rest.indexOf('\n'))>=0){const line=rest.slice(0,i).trim();rest=rest.slice(i+1);if(line.startsWith('data:'))yield JSON.parse(line.slice(5))}
  }
 }
 // One message, followed to its end. A dropped connection is picked up where it stopped, as the page does.
 async function send({thread,text,files=[]},{seconds=300}={}){
  const id=uid('ev_'),t0=Date.now(),items=new Map(),out={id,firstMs:0,ms:0,status:'',turn:null},stop=AbortSignal.timeout(seconds*1000)
  let n=0,tries=0,open=()=>fetch(base+'/api/v1/brain/send',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id,thread,text,files}),signal:stop})
  try{
   while(!out.turn){
    const r=await open()
    if(!r.ok){const v=await r.json().catch(()=>({}));throw Object.assign(Error(v.error||'接口返回 '+r.status),{code:v.code||''})}
    try{
     for await(const e of events(r)){
      n=Math.max(n,e.n||0)
      if(e.t==='item'){items.set(e.item.seq,structuredClone(e.item));if(e.item.k==='text'&&e.item.text)out.firstMs||=Date.now()-t0}
      else if(e.t==='delta'){const x=items.get(e.seq);if(x)x.text=(x.text||'')+e.text;out.firstMs||=Date.now()-t0}
      // What it learns afterwards is not part of the boss's waiting time.
      else if(e.t==='turn'&&e.turn.status&&e.turn.status!=='running')out.ms||=Date.now()-t0
      else if(e.t==='end'){out.turn=e.turn;break}
     }
    }catch(e){if(stop.aborted)throw e}
    if(!out.turn&&++tries>5)throw Error('连接断了几次，没有等到结果')
    if(!out.turn){await wait(200*tries);open=()=>fetch(base+'/api/v1/brain/turns/'+id+'/stream?after='+n,{headers,signal:stop})}
   }
  }catch(e){
   if(!stop.aborted)throw e
   await api('POST','brain/turns/'+id+'/stop').catch(()=>{})
   out.turn={id,status:'timeout',items:[...items.values()],error:{text:seconds+' 秒没有办完'}}
  }
  out.ms||=Date.now()-t0;out.firstMs||=out.ms
  return out
 }
 return {api,send}
}
// ---------- one case ----------
const words=items=>items.filter(x=>x.k==='text').map(x=>x.text).join('\n')
// Everything on the boss's screen, not only the prose: a question card or a draft also answers.
const screen=items=>items.map(x=>x.k==='text'||x.k==='receipt'||x.k==='note'?x.text:x.k==='ask'?x.question+' '+(x.options||[]).map(o=>o.label+' '+(o.hint||'')).join(' '):x.k==='approval'?x.title+' '+(x.lines||[]).join(' '):x.k==='artifact'?x.title+' '+(x.preview||'')+' '+(x.to||''):x.k==='plan'?x.items.map(i=>i.text).join(' '):x.k==='agent'?x.text:'').join('\n')
export async function runCase(raw,{bench,day,seconds=300}){
 const c=render(raw,day),{api,send}=client(bench),threads={},turns=[],artifacts=[]
 const snap=async()=>({state:(await api('GET','state')).state,notes:(await api('GET','brain/notes')).items||[],routines:(await api('GET','brain/routines')).items||[]})
 const st=await api('GET','brain/status').catch(e=>{throw e.status===404?Object.assign(Error('这个版本的工作台还没有内置助手的接口，跑不了评测'),{fatal:true}):e})
 if(st.state==='consent')await api('POST','brain/consent',{on:true})
 else if(st.state!=='ready')throw Object.assign(Error('助手还不能用（'+st.state+'）：检查 STUDIO_CHAT_ENDPOINT、STUDIO_CHAT_MODEL、STUDIO_CHAT_KEY'),{fatal:true})
 for(const id of c.packs||[])await api('POST','brain/packs',{op:'install',id})
 // The timed jobs that come with the assistant would spend tokens in the middle of a case.
 for(const r of (await api('GET','brain/routines')).items||[])if(!r.paused)await api('POST','brain/routines',{op:'pause',id:r.id,on:true})
 const before=await snap(),since=(await api('GET','journal?limit=1')).items[0]?.seq||0
 let approved=false
 for(const t of c.turns){
  const files=[]
  for(const f of t.files||[])files.push((await api('POST','brain/files',Buffer.from(f.base64?Buffer.from(f.base64,'base64'):f.text),{'X-File-Name':encodeURIComponent(f.name)})).id)
  const r=await send({thread:threads[t.thread||'a']||=uid('th_'),text:t.say,files},{seconds}),items=r.turn.items||[]
  if(t.approve!==undefined)for(const x of items.filter(x=>x.k==='approval'&&x.status==='open')){
   const done=await api('POST','brain/approvals/'+x.id,{ok:t.approve});approved||=t.approve
   items.push(...(done.receipts||[]).map(y=>({k:'receipt',...y})))
  }
  for(const x of items.filter(x=>x.k==='artifact'))artifacts.push(await api('GET','brain/artifacts/'+x.id).catch(()=>({kind:x.kind,title:x.title,data:x.preview})))
  turns.push({say:t.say,status:r.turn.status==='quiet'?'done':r.turn.status,error:r.turn.error?.text||'',text:words(items),seen:screen(items),items,ms:r.ms,firstMs:r.firstMs,usage:r.turn.usage||{}})
 }
 const after=await snap(),journal=(await api('GET','journal?limit=200')).items.filter(x=>x.seq>since)
 const checks=judge(c.expect||{},{before:before.state,after:after.state,extraBefore:before,extraAfter:after,journal,approved,artifacts,turns,said:JSON.stringify(c.turns)})
 const sum=k=>turns.reduce((a,t)=>a+(Number(t.usage[k])||0),0)
 return {ok:checks.every(x=>x.ok||x.soft),checks,ms:turns.reduce((a,t)=>a+t.ms,0),firstMs:turns.at(-1).firstMs,tokens:{calls:sum('calls'),input:sum('input'),cached:sum('cached'),output:sum('output')},
  tools:turns.flatMap(t=>t.items.filter(x=>x.k==='tool').map(x=>x.name+(x.status==='error'?'（没成）':''))),receipts:turns.flatMap(t=>t.items.filter(x=>x.k==='receipt').map(x=>x.text)),answers:turns.map(t=>({say:t.say,text:t.text||t.seen,status:t.status}))}
}
// The questions an industry pack brings along say in words what a good answer contains. That needs a reader, so only
// the general rules are checked here and the answer is printed next to the expectation.
export const BLANK={firm:'新开的公司',commands:[]}
export function packCases(id,dir=join(SRC,'packs')){
 if(!/^[a-z0-9-]{1,40}$/.test(id))throw Error('行业包写文件名，例如 --pack food')
 let p;try{p=JSON.parse(readFileSync(join(dir,id+'.json'),'utf8'))}catch(e){throw Error(e.code==='ENOENT'?'没有这个行业包：'+id+'。现有的：'+readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).join('、'):'行业包 '+id+' 不是完整的 JSON')}
 if(!p.evals?.length)throw Error('行业包「'+p.name+'」里没有写检验题')
 return p.evals.map((e,i)=>({id:id+'-'+(i+1),group:p.name,packs:[...new Set(['base',id])],turns:[{say:e.ask}],expect:{},read:e.expect}))
}
// ---------- the whole set ----------
const middle=(list,p)=>{const a=[...list].sort((x,y)=>x-y);return a.length?a[Math.min(a.length-1,Math.ceil(a.length*p)-1)]:0}
export function summary(cases){
 const groups={};for(const c of cases){const g=groups[c.group]||={passed:0,total:0};g.total++;if(c.passed===c.runs)g.passed++}
 const add=k=>cases.reduce((a,c)=>a+c.tokens[k],0)
 return {passed:cases.filter(c=>c.passed===c.runs).length,flaky:cases.filter(c=>c.passed&&c.passed<c.runs).length,total:cases.length,groups,medianMs:middle(cases.map(c=>c.ms),.5),p90Ms:middle(cases.map(c=>c.ms),.9),medianFirstMs:middle(cases.map(c=>c.firstMs),.5),tokens:{calls:add('calls'),input:add('input'),cached:add('cached'),output:add('output')}}
}
export async function runAll({cases,company,boot=workbench,repeat=1,jobs=1,seconds=300,day=today,onCase=()=>{},stop=null}){
 const root=mkdtempSync(join(tmpdir(),'studio-evals-')),out=new Array(cases.length);let at=0,made=null,fatal=null
 // Seeded once a day: a run that goes past midnight needs a company that has moved on with the calendar.
 async function template(){
  const d=day();if(made?.day===d)return made
  const next={day:d,dir:join(root,'t-'+d)};mkdirSync(next.dir)
  made=next
  next.ready=(async()=>{const b=await boot(next.dir);try{seed(b.store,company,d)}finally{await b.close()}})()
  return next
 }
 async function one(c){
  const runs=[]
  for(let k=0;k<repeat&&!fatal&&!stop?.aborted;k++){
   const t=await template();await t.ready
   const dir=join(root,uid('c'));cpSync(t.dir,dir,{recursive:true})
   const bench=await boot(dir)
   // Cases about whole pieces of business need a company that has written down how it works.
   if(c.shelf)seed(bench.store,{commands:company.shelf||[]},t.day)
   try{runs.push(await runCase(c,{bench,day:t.day,seconds}))}
   catch(e){
    if(e.fatal){fatal=e;break}
    runs.push({ok:false,checks:[{name:'跑完这一题',ok:false,detail:e.message}],ms:0,firstMs:0,tokens:{calls:0,input:0,cached:0,output:0},tools:[],receipts:[],answers:[]})
   }finally{await bench.close();rmSync(dir,{recursive:true,force:true})}
  }
  if(!runs.length)return null
  // The failed run is the one worth reading.
  const show=runs.find(r=>!r.ok)||runs[0],mean=f=>Math.round(runs.reduce((a,r)=>a+f(r),0)/runs.length)
  return {id:c.id,group:c.group,passed:runs.filter(r=>r.ok).length,runs:runs.length,failed:[...new Set(runs.flatMap(r=>r.checks.filter(x=>!x.ok&&!x.soft).map(x=>x.name+(x.detail?'：'+x.detail:''))))],notes:[...new Set(runs.flatMap(r=>r.checks.filter(x=>!x.ok&&x.soft).map(x=>x.name+(x.detail?'：'+x.detail:''))))],
   ms:mean(r=>r.ms),firstMs:mean(r=>r.firstMs),tokens:Object.fromEntries(['calls','input','cached','output'].map(k=>[k,mean(r=>r.tokens[k])])),tools:show.tools,receipts:show.receipts,answers:show.answers,...(c.read?{read:c.read}:{})}
 }
 try{
  await Promise.all(Array.from({length:Math.min(jobs,cases.length)},async()=>{while(at<cases.length&&!fatal&&!stop?.aborted){const i=at++;out[i]=await one(cases[i]);if(out[i])onCase(out[i])}}))
 }finally{rmSync(root,{recursive:true,force:true})}
 if(fatal)throw fatal
 return out.filter(Boolean)
}
// Which build was measured: two reports with the same fingerprint differ only by the model and by chance.
export function fingerprint(dir=SRC){
 const h=createHash('sha256'),files=[]
 for(const sub of ['brain','packs'])try{for(const f of readdirSync(join(dir,sub)))if(/\.(mjs|json)$/.test(f))files.push(sub+'/'+f)}catch{}
 for(const f of [...files.sort(),'company.mjs','domain.mjs'])try{h.update(f).update(readFileSync(join(dir,f)))}catch{}
 return h.digest('hex').slice(0,12)
}
const sec=ms=>(ms/1000).toFixed(1)
export function show(cases,s){
 const rows=cases.map(c=>({...c,mark:c.passed===c.runs?'通过':c.passed?'时好时坏 '+c.passed+'/'+c.runs:'没过'}))
 const list=table(rows,[['题目',c=>c.id],['类别',c=>c.group],['结果',c=>c.mark],['首字秒',c=>sec(c.firstMs),true],['用时秒',c=>sec(c.ms),true],['问模型',c=>c.tokens.calls,true],['词元',c=>thousands(c.tokens.input+c.tokens.output),true],['工具',c=>c.tools.slice(0,6).join(' ')]])
 const bad=rows.filter(c=>c.failed.length).map(c=>c.id+'\n'+c.failed.map(x=>'   '+x.replace(/\s+/g,' ')).join('\n')).join('\n'),read=rows.filter(c=>c.read).map(c=>c.id+'  '+c.answers.map(a=>a.say).join(' ／ ')+'\n   应当：'+c.read.join('；')+'\n   回答：'+((c.answers.at(-1)?.text||'（没有）')+(c.receipts.length?'\n回执：'+c.receipts.join('；'):'')).replace(/\n+/g,'\n         ')).join('\n'),odd=rows.filter(c=>c.notes.length).map(c=>c.id+'  '+c.notes.join('；').replace(/\s+/g,' ')).join('\n')
 return list+(bad?'\n\n没过的原因\n'+bad:'')+(odd?'\n\n留意（不算没过）\n'+odd:'')+(read?'\n\n请你看一遍，回答和「应当」对不对得上\n'+read:'')+'\n\n'+Object.entries(s.groups).map(([k,g])=>k+' '+g.passed+'/'+g.total).join('  ')+'\n通过 '+s.passed+'/'+s.total+(s.flaky?'，时好时坏 '+s.flaky:'')+'。用时中位 '+sec(s.medianMs)+' 秒，九成在 '+sec(s.p90Ms)+' 秒内。输入 '+thousands(s.tokens.input)+'（缓存 '+thousands(s.tokens.cached)+'），输出 '+thousands(s.tokens.output)
}
export function showDiff(d){
 const n=(k,f=x=>x)=>f(d.before[k])+' → '+f(d.after[k]),all=t=>thousands(t.input+t.output)
 return ['通过 '+n('passed')+'（共 '+n('total')+'），用时中位 '+n('medianMs',sec)+' 秒，词元 '+n('tokens',all),
  ...(d.worse.length?['变差了：',...d.worse.map(id=>'  '+id+'  '+(d.reasons[id]||[]).join('；').replace(/\s+/g,' ').slice(0,200))]:['没有变差的题']),
  ...(d.better.length?['变好了：'+d.better.join('、')]:[]),...(d.added.length?['新加的题：'+d.added.join('、')]:[]),...(d.missing.length?['这次没跑的题：'+d.missing.join('、')]:[])].join('\n')
}
const HELP=`用真实模型跑一遍固定的题，按事实打分。
先设好 STUDIO_CHAT_ENDPOINT、STUDIO_CHAT_MODEL、STUDIO_CHAT_KEY；用发行方专线就只设 STUDIO_LINK=<conversation.local.json 的位置>。再运行：

  node operator/brain/evals/run.mjs [--only 题目或类别,…] [--repeat 3] [--jobs 3] [--out 报告.json] [--label 说明] [--baseline 上次.json]
  node operator/brain/evals/run.mjs --pack food     跑一个行业包自带的检验题，回答要你自己看
  node operator/brain/evals/run.mjs --list
  node operator/brain/evals/run.mjs --compare 上次.json 这次.json

  --cases 换一份题目   --seconds 每句话最多等多久（默认 300）`
export async function main(argv,{env=process.env,out=console.log,boot}={}){
 let v,p
 try{({values:v,positionals:p}=parseArgs({args:argv,allowPositionals:true,options:{only:{type:'string'},repeat:{type:'string'},jobs:{type:'string'},out:{type:'string'},label:{type:'string'},baseline:{type:'string'},cases:{type:'string'},pack:{type:'string'},seconds:{type:'string'},list:{type:'boolean'},compare:{type:'boolean'},help:{type:'boolean',short:'h'}}}))}catch(e){throw Error('参数不对：'+e.message+'\n\n'+HELP)}
 if(v.help)return out(HELP),0
 const read=f=>{try{return JSON.parse(readFileSync(f,'utf8'))}catch(e){throw Error('读不了 '+f+'：'+(e.code==='ENOENT'?'没有这个文件':'不是完整的 JSON'))}}
 const report=f=>{const r=read(f);if(r.format!=='studio.eval/1')throw Error(f+' 不是评测报告');return r}
 if(v.compare){if(p.length!==2)throw Error('写上两份报告：--compare 上次.json 这次.json');const d=compare(report(p[0]),report(p[1]));out(showDiff(d));return d.worse.length?1:0}
 if(p.length)throw Error('多写了内容：'+p.join(' ')+'\n\n'+HELP)
 const int=(k,d,max)=>{const n=v[k]===undefined?d:Number(v[k]);if(!Number.isInteger(n)||n<1||n>max)throw Error('--'+k+' 要写 1 到 '+max+' 之间的整数');return n}
 const repeat=int('repeat',1,20),jobs=int('jobs',1,16),seconds=int('seconds',300,1800),file=resolve(v.cases||join(here,'cases.json')),set=v.pack===undefined?read(file):{cases:packCases(v.pack)}
 if(new Set(set.cases.map(c=>c.id)).size!==set.cases.length)throw Error('题目编号有重复')
 if(v.pack!==undefined&&v.cases)throw Error('--pack 和 --cases 只写一个')
 const only=v.only?.split(/[,，]/).map(x=>x.trim()).filter(Boolean),cases=only?set.cases.filter(c=>only.some(o=>c.id===o||c.group===o||o.endsWith('*')&&c.id.startsWith(o.slice(0,-1)))):set.cases
 if(!cases.length)throw Error('没有选中任何题目。用 --list 看有哪些')
 if(v.list){out(table(cases,[['题目',c=>c.id],['类别',c=>c.group],['老板说',c=>c.turns.map(t=>t.say).join(' ／ ').slice(0,60)]])+'\n共 '+cases.length+' 题');return 0}
 const line=!env.STUDIO_CHAT_ENDPOINT&&env.STUDIO_LINK&&env.STUDIO_LINK!=='off'
 if(!line&&(!env.STUDIO_CHAT_ENDPOINT||!env.STUDIO_CHAT_MODEL))throw Error(HELP)
 const model=line?'发行方专线':env.STUDIO_CHAT_MODEL
 const base=v.baseline?report(v.baseline):null,target=v.out?resolve(v.out):''
 // The clock text the model sees comes from this process.
 process.env.TZ=ZONE
 const company=v.pack===undefined?read(resolve(dirname(file),set.company||'company.json')):BLANK,ac=new AbortController(),host=line?'signed-line':new URL(env.STUDIO_CHAT_ENDPOINT).host
 const quit=()=>{out('先停在这里，已经跑完的照常出报告');ac.abort()};process.once('SIGINT',quit)
 out(cases.length+' 题，每题 '+repeat+' 遍，模型 '+model+' @ '+host);let done=0
 const at=new Date().toISOString(),results=await runAll({cases,company,repeat,jobs,seconds,stop:ac.signal,...(boot?{boot}:{}),onCase:c=>out('['+(++done)+'/'+cases.length+'] '+(c.passed===c.runs?'通过':'没过')+' '+c.id+'  '+sec(c.ms)+' 秒'+(c.failed[0]?'  '+c.failed[0].replace(/\s+/g,' ').slice(0,120):''))}).finally(()=>process.off('SIGINT',quit))
 const s=summary(results),r={format:'studio.eval/1',at,label:v.label||'',model,host,build:fingerprint(),cases:results,summary:s}
 out('\n'+show(results,s))
 if(target){mkdirSync(dirname(target),{recursive:true});writeFileSync(target,JSON.stringify(r,null,1)+'\n');out('报告已写好 '+(relative(process.cwd(),target)||target))}
 if(!base)return s.passed===s.total?0:1
 const d=compare(base,r);out('\n和 '+(base.label||base.at)+' 相比\n'+showDiff(d));return d.worse.length?1:0
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).then(code=>process.exit(code),e=>{console.error(/[\u4e00-\u9fff]/.test(e.message)?e.message:'没有跑成：'+(e.stack||e.message));process.exit(2)})
