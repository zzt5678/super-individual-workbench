// 工作间: one folder on the boss's computer in which the assistant installs projects, runs commands and keeps programs
// running. The operating system holds every command inside that folder (workshop-box.mjs); portable toolchains come
// from workshop-tools-kit.mjs. What belongs here: which workshops exist, their files, keys, services and history.
//
// <home>/StudioApps/work/<slug>/   the folder. Inside: .home and .tmp for the programs, .logs which only we write.
// The database keeps the slug, never a path, so a restored backup cannot point a workshop at some other folder.
// Keys lie in workshop-secrets.json in the data folder (0600, in no backup). The assistant only learns their names.
import {chmodSync,closeSync,constants,createReadStream,existsSync,fchmodSync,lstatSync,mkdirSync,openSync,readFileSync,readSync,readdirSync,realpathSync,renameSync,rmSync,statSync,unlinkSync,writeFileSync,writeSync} from 'node:fs'
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir,release} from 'node:os'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {setTimeout as nap} from 'node:timers/promises'
import {ensure} from '../domain.mjs'
import {createBox,createFlow,environment,scrubber,stage,openInside,holdFolder,reserved,real,within,answers,nearby,lanAddress,portTaken,freePort,listening,portsOf,quiet,systemBins,hasDeveloper} from './workshop-box.mjs'
import {createKit,SAY} from './workshop-tools-kit.mjs'
const HERE=resolve(dirname(fileURLToPath(import.meta.url)),'../..')   // the program folder of the workbench
const PARTS=['.home','.tmp','.logs'],HEAVY=new Set(['node_modules','.git','.venv','venv','__pycache__','.next','.cache','.pnpm-store','.gradle','target'])
const LIMITS={out:6000,seconds:3600,log:20*1024*1024,logs:200,journal:200,parallel:8,workshops:60,services:12,read:8*1024*1024,page:20000,write:4*1024*1024,bring:512*1024*1024,bringAll:250*1024*1024,items:400,hits:60,quiet:15000,grace:2000,room:1024**3,ate:512*1024**2}
const P=(t,d)=>{try{return JSON.parse(t)??d}catch{return d}},J=JSON.stringify
const iso=ms=>ms?new Date(ms).toISOString():''
// Also without the characters that are invisible or turn the reading direction: 「发票exe.pdf」 has to be what it says.
const one=t=>String(t??'').replace(/[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'').replace(/[\u0000-\u001f\u007f-\u009f]+/g,' ').replace(/\s+/g,' ').trim()
const cut=(t,n)=>{const v=[...one(t)];return v.length>n?v.slice(0,n-1).join('')+'…':v.join('')}
const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(n<10240?1:0)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(1)+' GB'
const lastLine=t=>cut(String(t||'').trimEnd().split('\n').at(-1),120)
const pad=n=>String(n).padStart(2,'0')
// Where a program says it can be reached, the clearest statement first. Every gap has a limit: with thousands of blanks
// in it an open one would keep the workbench busy for a second each time it looks.
const SAYS=[/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|\[?::\]?):(\d{2,5})\b/gi,/(?:listening|running|started|serving|ready|available|server|监听|启动|运行)[^\n]{0,60}?(?:\bport\b|端口|:)\s{0,4}[:=：]?\s{0,4}(\d{2,5})\b/gi,/\bport\s{0,4}[:=]?\s{0,4}(\d{4,5})\b/gi,/端口\s{0,4}[:：]?\s{0,4}(\d{2,5})/g,/\blisten(?:ing)?\s{1,4}(?:on|at)\s{1,4}(?:\S{0,200}:)?(\d{4,5})\b/gi]
export const portsIn=text=>{const out=[];for(const re of SAYS)for(const m of text.matchAll(re)){const n=Number(m[1]);if(n>0&&n<65536&&!out.includes(n))out.push(n)}return out}
// A line of a dotenv file that every common reader takes the same way.
const dotenv=v=>/^[A-Za-z0-9_./:@%+,=~-]*$/.test(v)?v:!/['\n\r]/.test(v)?"'"+v+"'":'"'+v.replace(/[\\"$]/g,'\\$&').replace(/\r/g,'\\r').replace(/\n/g,'\\n')+'"'
export function createWorkshop({store,folder=store.folder,home=homedir(),log=null,now=()=>new Date(),options={}}){
 const L={...LIMITS,...options.limits},base=resolve(options.base||join(home,'StudioApps','work')),tools=resolve(options.tools||join(home,'StudioApps','tools')),shelf=join(dirname(base),'Archived')
 // What comes back to the model at once grows with what it can take.
 const roomy=()=>options.room?.()||0,outRoom=()=>Math.max(L.out,Math.floor(roomy()/18)),pageRoom=()=>Math.max(L.page,Math.floor(roomy()*.2))
 store.table({name:'brain_workshops',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_workshops(id TEXT PRIMARY KEY,space TEXT NOT NULL,name TEXT NOT NULL,slug TEXT NOT NULL,goal TEXT NOT NULL DEFAULT '',source TEXT NOT NULL DEFAULT '',walls INTEGER NOT NULL DEFAULT 1,tools TEXT NOT NULL DEFAULT '[]',services TEXT NOT NULL DEFAULT '[]',archived INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,updated INTEGER NOT NULL)",after:['CREATE INDEX IF NOT EXISTS brain_workshops_space ON brain_workshops(space,archived,updated)']})
 store.table({name:'brain_workshop_steps',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_workshop_steps(id INTEGER PRIMARY KEY,shop TEXT NOT NULL,at INTEGER NOT NULL,what TEXT NOT NULL,ok INTEGER NOT NULL,brief TEXT NOT NULL DEFAULT '')",after:['CREATE INDEX IF NOT EXISTS brain_workshop_steps_shop ON brain_workshop_steps(shop,id)']})
 const db=store.db,ms=()=>+now(),st=s=>db.prepare(s)
 const live=new Map(),turns=new Map()   // 'ws_…/web' → the running service; the same key → the last thing done to it
 const leaving=new Set()   // workshops being put away: nothing new starts in them
 let shims=null,closed=false,known=null,knownAt=0,asking=null
 const box=createBox({home:real(home),tools,hide:[folder,HERE,base,shelf,...options.hidden||[]],read:options.readable||[],ports:()=>[...new Set((options.ownPorts?.()||[]).map(Number).filter(n=>n>0&&n<65536))],mode:options.isolation||'auto',grace:L.grace,room:L.room,ate:L.ate,id:real(folder),log})
 const kit=createKit({tools,box,shims:()=>ready(),fetch:options.fetch||globalThis.fetch,home:real(home),limits:options.limits,log})
 const ready=()=>shims||=stage(tools,box)
 // ---------- keys ----------
 const vault=join(folder,'workshop-secrets.json')
 const secretsAll=()=>{try{return JSON.parse(readFileSync(vault,'utf8'))||{}}catch{return {}}}
 const secretsOf=id=>{const v=secretsAll()[id];return v&&typeof v==='object'?v:{}}
 function saveSecrets(all){const tmp=vault+'.'+randomBytes(5).toString('hex');try{writeFileSync(tmp,J(all),{mode:0o600,flag:'wx'});renameSync(tmp,vault)}finally{rmSync(tmp,{force:true})}}
 // The key to the 台账口子 is hidden like the ones the boss typed in, only that it is never stored (door.mjs).
 const lent=id=>options.door?.secret(id)||{},cleaner=id=>scrubber({...secretsOf(id),...lent(id)})
 function setSecrets(space,id,values){
  const r=mine(space,id),all=secretsAll(),had={...all[r.id]}
  for(const [name,raw] of Object.entries(values||{})){
   ensure(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)&&!reserved(name),'「'+cut(name,30)+'」不能当密钥的名字，换一个项目里用的名字')
   if(raw===null){delete had[name];continue}
   ensure(typeof raw==='string'&&!raw.includes('\0'),'「'+name+'」的内容读不出来，重新粘贴一次')
   // A key of several lines (an ssh key) needs its last line break.
   const v=raw.trim().includes('\n')?raw.trim().replace(/\r\n/g,'\n')+'\n':raw.trim()
   ensure(v.length>=6,'「'+name+'」太短了，不到 6 个字符，在输出里没法遮住。换一个长一点的密钥');ensure(v.length<=20000,'「'+name+'」太长了，检查是不是粘贴错了')
   had[name]=v
  }
  all[r.id]=had;if(!Object.keys(had).length)delete all[r.id]
  saveSecrets(all);touch(r.id);return Object.keys(had)
 }
 const redact=(space,id,text)=>cleaner(mine(space,id,true).id).all(text)
 // ---------- which workshops there are ----------
 const row=id=>st('SELECT * FROM brain_workshops WHERE id=?').get(String(id||''))
 const slugOk=s=>/^[a-z0-9][a-z0-9-]{0,47}$/.test(s)
 const dirOf=r=>slugOk(r.slug)?join(base,r.slug):''
 // A folder of the same name on another computer is not this workshop.
 // A program may lock its own folder (chmod 000). It is still ours, so it is opened again.
 const there=r=>{const d=dirOf(r),is=()=>readFileSync(join(d,'.logs','.id'),'utf8')===r.id;try{if(!d||!lstatSync(d).isDirectory())return false;try{return is()}catch(e){if(e.code!=='EACCES'&&e.code!=='EPERM')return false;chmodSync(d,0o700);return is()}}catch{return false}}
 function mine(space,id,gone=false){
  const r=row(id);ensure(r&&r.space===space&&(gone||!r.archived),'这个工作间已经不在了，重新开一个');if(!gone)ensure(!leaving.has(r.id),'「'+r.name+'」正在收起，要用的话重新开一个工作间')
  if(!gone)ensure(there(r),'「'+r.name+'」的文件夹不在这台电脑上了，重新开一个工作间再做')
  return r
 }
 const root=r=>realpathSync.native(dirOf(r))
 const toolsOf=r=>P(r.tools,[]).filter(t=>/^[a-z]+(-[\w.]+|\/[\w.+-]+)$/.test(t?.path||'')&&!t.path.includes('..')&&['','bin','.bin'].includes(t.bin||'')&&existsSync(join(tools,t.path)))
 const services=r=>P(r.services,[])
 const key=(id,name)=>id+'/'+name
 const urlOf=s=>s.port?'http://'+(s.host==='localhost'?'localhost':'127.0.0.1')+':'+s.port:''
 function service(r,s){
  const on=live.get(key(r.id,s.name)),x=on||s
  return {name:s.name,command:s.command,dir:s.dir||'',port:x.port||0,url:urlOf(x),state:on?'running':s.state==='failed'?'failed':'stopped',keep:!!s.keep,wide:!!s.wide,lan:on?.open&&lanAddress()?'http://'+lanAddress()+':'+on.port:'',since:on?iso(on.at):'',...(!on&&s.last?{last:s.last}:{})}
 }
 function pub(r){
  const missing=!there(r)
  return {id:r.id,name:r.name,goal:r.goal,source:r.source,dir:dirOf(r),isolated:!!r.walls,at:iso(r.created),updated:iso(r.updated),services:services(r).map(s=>service(r,s)),secrets:Object.keys(secretsOf(r.id)),tools:toolsOf(r).map(t=>t.tool+' '+t.version),...(missing?{missing:true}:{})}
 }
 const list=space=>st('SELECT * FROM brain_workshops WHERE space=? AND archived=0 ORDER BY updated DESC,rowid DESC').all(space).map(pub)
 // all: also what was put away, by its number: what such a program wrote can still be taken back.
 function get(space,ref,{all:every=false}={}){
  const t=one(ref);if(!t)return null
  if(every){const r=st('SELECT * FROM brain_workshops WHERE space=? AND id=?').get(space,t);return r?{...pub(r),archived:!!r.archived}:null}
  const all=st('SELECT * FROM brain_workshops WHERE space=? AND archived=0 ORDER BY updated DESC,rowid DESC').all(space),low=t.toLowerCase()
  let hit=all.find(r=>r.id===t)||all.find(r=>r.name===t)||all.find(r=>r.name.toLowerCase()===low)
  if(!hit){const some=all.filter(r=>r.name.toLowerCase().includes(low));if(some.length===1)hit=some[0]}
  return hit?pub(hit):null
 }
 const touch=id=>st('UPDATE brain_workshops SET updated=? WHERE id=?').run(ms(),id)
 const save=(id,list)=>st('UPDATE brain_workshops SET services=?,updated=? WHERE id=?').run(J(list),ms(),id)
 function setService(id,name,change){const r=row(id);if(!r)return;save(id,services(r).map(s=>s.name===name?{...s,...change}:s))}
 // ---------- history ----------
 function step(id,{what,ok=true,brief=''}){
  if(closed&&!store.db.isOpen)return
  const c=cleaner(id);st('INSERT INTO brain_workshop_steps(shop,at,what,ok,brief) VALUES(?,?,?,?,?)').run(id,ms(),cut(c.all(what),120)||'做了一步',ok?1:0,cut(c.all(brief),200))
  st('DELETE FROM brain_workshop_steps WHERE shop=? AND id NOT IN(SELECT id FROM brain_workshop_steps WHERE shop=? ORDER BY id DESC LIMIT ?)').run(id,id,L.journal);touch(id)
 }
 const note=(space,id,v)=>step(mine(space,id,true).id,v||{})
 // The newest `limit` steps, told in the order they happened.
 const journal=(space,id,limit=30)=>st('SELECT at,what,ok,brief FROM brain_workshop_steps WHERE shop=? ORDER BY id DESC LIMIT ?').all(mine(space,id,true).id,Math.max(1,Math.min(L.journal,Number(limit)||30))).reverse().map(r=>({at:iso(r.at),what:r.what,ok:!!r.ok,brief:r.brief}))
 // ---------- open and archive ----------
 const slugFor=(name,source)=>{
  const plain=t=>String(t||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40).replace(/-+$/,'')
  let s=plain(name);if(s.length<2)s=plain(String(source||'').replace(/[?#].*$/,'').replace(/\.git\/?$/,'').split(/[\\/]/).filter(Boolean).at(-1))
  if(s.length<2)s='work-'+randomBytes(3).toString('hex')
  return /^(con|prn|aux|nul|com\d|lpt\d)$/.test(s)?s+'-1':s
 }
 function open(space,{name,goal='',source=''}={}){
  ensure(!closed,'工作台正在关闭，重新打开后再试')
  name=cut(name,40);ensure(name,'给工作间起个名字，比如项目的名字')
  const all=st('SELECT name FROM brain_workshops WHERE space=? AND archived=0').all(space)
  ensure(!all.some(r=>r.name===name),'已经有一个叫「'+name+'」的工作间，接着用那一个，或者换个名字');ensure(all.length<L.workshops,'工作间太多了，先收起几个不用的')
  const want=slugFor(name,source);let slug='',dir=''
  try{
   mkdirSync(base,{recursive:true,mode:0o700})
   for(let i=1;!slug;i++){const s=i===1?want:want+'-'+i;dir=join(base,s);try{mkdirSync(dir,{mode:0o700});slug=s}catch(e){if(e.code!=='EEXIST'||i>500)throw e}}
   for(const p of [...PARTS,'.home/.ssh'])mkdirSync(join(dir,p),{mode:0o700})
   // git needs a name to commit with, and may not fetch passwords from the boss's keychain.
   writeFileSync(join(dir,'.home','.gitconfig'),'[user]\n\tname = 工作台助手\n\temail = assistant@localhost\n[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n[credential]\n\thelper =\n')
   ready()
  }catch(e){throw Error(e.code==='ENOSPC'?'磁盘空间不够，清理一些空间再试':'文件夹建不了，检查「'+base+'」能不能写入')}
  const id='ws_'+randomUUID().replaceAll('-','').slice(0,16),t=ms()
  writeFileSync(join(dir,'.logs','.id'),id,{mode:0o600})
  st('INSERT INTO brain_workshops(id,space,name,slug,goal,source,walls,created,updated) VALUES(?,?,?,?,?,?,?,?,?)').run(id,space,name,slug,cut(goal,400),cut(source,500),box.isolated()?1:0,t,t)
  step(id,{what:'开了工作间',brief:cut(goal,120)});log?.info('workshop-open',{id,slug})
  return pub(row(id))
 }
 async function archive(space,id){
  const r=mine(space,id,true);ensure(!r.archived,'这个工作间已经收起来了')
  ensure(!leaving.has(r.id),'「'+r.name+'」正在收起，等一下就好');leaving.add(r.id)
  try{return await putAway(r)}finally{leaving.delete(r.id)}
 }
 async function putAway(r){
  // A service that was just being started finishes its turn first, then it is stopped with the others.
  for(const mine=()=>[...box.running].filter(p=>p.shop===r.id),busy=()=>[...turns].filter(([k])=>k.startsWith(r.id+'/')).map(([,p])=>p);mine().length||busy().length;){await Promise.all(mine().map(p=>p.stop()));await Promise.race([Promise.allSettled(busy()),nap(50)])}
  await box.settled()
  let to=''
  if(there(r)){
   const d=now(),stamp=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())
   try{mkdirSync(shelf,{recursive:true,mode:0o700});to=join(shelf,r.slug+'-'+stamp);if(existsSync(to))to+='-'+randomBytes(2).toString('hex');chmodSync(dirOf(r),0o700);renameSync(dirOf(r),to)}
   catch(e){log?.warn('workshop-archive',{msg:e.code||e.message});throw Error('文件夹挪不动，关掉正在用它的程序再试一次')}
  }
  // Only now: a workshop that could not be put away still works.
  options.door?.drop(r.id)
  const all=secretsAll();if(all[r.id]){delete all[r.id];saveSecrets(all)}
  st('UPDATE brain_workshops SET archived=1,services=?,updated=? WHERE id=?').run('[]',ms(),r.id)
  return {to}
 }
 // ---------- commands ----------
 // Opened with walls means it stays behind walls: when they are not available any more, nothing runs.
 function walls(r,dir){
  if(box.isolated())return {write:[dir],keep:[join(dir,'.logs')],read:localSource(r)}
  ensure(!r.walls,'这台电脑现在开不了隔离，为了安全没有执行。重启工作台后再试')
  return null
 }
 // A project that lies on this computer: the boss saw the place on the card, so it may be read. Never his own folders;
 // those files come in through `bring`.
 function localSource(r){
  const s=/^file:\/\//.test(r.source)?(()=>{try{return fileURLToPath(r.source)}catch{return ''}})():r.source
  if(!s||!isAbsolute(s)||!existsSync(s))return []
  const p=real(s),shut=['/Users','/Volumes','/home','/root',home,folder,HERE,base,shelf,...options.hidden||[]].map(real)
  return p.split(sep).filter(Boolean).length>2&&!shut.some(x=>within(x,p)||within(p,x))?[p]:[]
 }
 const bins=r=>toolsOf(r).map(t=>join(real(tools),t.path,t.bin||'')).reverse()
 function place(dir,sub){
  const p=inside(dir,sub||'.');ensure(existsSync(p)&&statSync(p).isDirectory(),'没有「'+cut(sub,60)+'」这个文件夹，先看看有哪些文件夹');return p
 }
 function logFile(dir,name){
  try{return openInside(dir,join(dir,'.logs',name),constants.O_WRONLY|constants.O_CREAT|constants.O_APPEND|constants.O_EXCL,0o600).fd}catch(e){log?.warn('workshop-log',{msg:e.code||e.message});throw Error('工作间的记录写不进去，检查磁盘空间，或者收起这个工作间重新开一个')}
 }
 function tidyLogs(dir){try{const all=readdirSync(join(dir,'.logs')).filter(n=>/^\d{8}-\d{6}-[a-f0-9]{4}\.log$/.test(n)).sort();for(const n of all.slice(0,Math.max(0,all.length-L.logs)))unlinkSync(join(dir,'.logs',n))}catch{}}
 const FULL='（磁盘快满了，已经停掉。先看看是什么占了这么多空间，清理后再做）'
 async function execute(space,id,{command,dir:sub='',seconds=120,signal,onOutput,what=''},outside){
  ensure(!closed,'工作台正在关闭，重新打开后再试')
  const r=mine(space,id);command=String(command??'').trim();ensure(command,'没有写要执行的命令');ensure(command.length<=100000&&!command.includes('\0'),'命令太长了，写成脚本文件再执行')
  if(signal?.aborted)throw Error('已停止')
  ensure([...box.running].filter(p=>!p.service).length<L.parallel,'同时在跑的命令太多了，等前面的结束再试')
  const dir=root(r),cwd=outside?dir:place(dir,sub),gift=outside?{}:await options.door?.env(r.id)||{},keys={...secretsOf(r.id),...gift},scrub=scrubber(keys),limit=Math.max(1,Math.min(L.seconds,Number(seconds)||120)),d=now()
  const name=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+'-'+randomBytes(5).toString('hex')+'.log'
  const wall=outside?null:walls(r,dir),flow=createFlow({scrub,fd:logFile(dir,name),name:'.logs/'+name,max:outRoom(),cap:L.log,onText:onOutput})
  flow.title('$ '+command);const env=environment({dir,home:real(home),tools,shims:ready(),bins:bins(r),secrets:keys,outside})
  const p=box.launch({command,cwd,env,walls:wall,flow});p.shop=r.id
  let late=false,stopped=false
  const stop=()=>{stopped=true;p.stop()},clock=setTimeout(()=>{late=true;p.stop()},limit*1000);signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop()
  let v;try{v=await p.done}finally{clearTimeout(clock);signal?.removeEventListener('abort',stop);tidyLogs(dir)}
  let out=flow.text().trimEnd();const said=lastLine(out)
  if(p.full)out+=(out?'\n':'')+FULL
  else if(late)out+=(out?'\n':'')+'（超过 '+limit+' 秒，已经停掉）'
  else if(v.left)out+=(out?'\n':'')+'（命令结束时还有程序留在后台，已经一起关掉。要一直开着的程序用启动服务的方式开）'
  if(!closed)step(r.id,{what:(outside?'在外面执行：':'')+(what||command),ok:!late&&!stopped&&!p.full&&v.exit===0,brief:stopped?'被停下':p.full?'磁盘快满了，停掉':late?'超时停掉':v.exit?'退出码 '+v.exit+(said?'：'+said:''):said})
  if(stopped||closed&&v.exit)throw Error('已停止')
  return {exit:v.exit,ms:v.ms,out,log:'.logs/'+name,timedOut:late,truncated:flow.truncated}
 }
 const run=(space,id,o={})=>execute(space,id,o,false),runOutside=(space,id,o={})=>execute(space,id,{...o,dir:''},true)
 // ---------- services ----------
 // One thing at a time per service, so a double click never starts it twice.
 const inTurn=(k,f)=>{const p=(turns.get(k)||Promise.resolve()).catch(()=>{}).then(f);turns.set(k,p);p.catch(()=>{}).finally(()=>{if(turns.get(k)===p)turns.delete(k)});return p}
 // Two names never share a file, also where capital letters make no difference.
 const logName=name=>'service-'+(/^[a-z0-9_-]+$/.test(name)?name:createHash('sha256').update(name).digest('hex').slice(0,20)+'.x')+'.log'
 let clearing=null
 const shopsPort=port=>[...live.values()].find(s=>s.port===port)
 async function launchService(r,s,{seconds=60,signal,onOutput}={}){
  await clearing   // the same program of the last run may still be saving, and it holds the port
  const dir=root(r),cwd=place(dir,s.dir),own=(options.ownPorts?.()||[]).map(Number),k=key(r.id,s.name),before=await listening()
  let port=s.want||0
  if(port){
   ensure(!own.includes(port),'端口 '+port+' 是工作台自己在用，换一个端口');const o=shopsPort(port)
   ensure(!o,'端口 '+port+' 正被'+(o?.shop===r.id?'':'「'+(row(o?.shop)?.name||'')+'」的')+'「'+o?.name+'」用着，先停下它，或者换一个端口')
   ensure(!await portTaken(port),'端口 '+port+' 已经被这台电脑上别的程序占用。换一个端口启动，不要去关别人的程序')
  }else port=s.port&&!own.includes(s.port)&&!shopsPort(s.port)&&!await portTaken(s.port)?s.port:await freePort(own)
  const keys={...secretsOf(r.id),...await options.door?.env(r.id)},wall=walls(r,dir),file=logName(s.name),path=join(dir,'.logs',file)
  try{renameSync(path,path.replace(/\.log$/,'.old.log'))}catch{}
  if(signal?.aborted)throw Error('已停止')
  ensure(!closed,'工作台正在关闭，重新打开后再试');ensure(!leaving.has(r.id),'「'+r.name+'」正在收起，要用的话重新开一个工作间')
  const flow=createFlow({scrub:scrubber(keys),fd:logFile(dir,file),name:'.logs/'+file,max:outRoom(),cap:L.log,onText:onOutput}),began=Date.now()
  const p=box.launch({command:s.command,cwd,env:environment({dir,home:real(home),tools,shims:ready(),bins:bins(r),secrets:keys,port,lan:!!s.wide}),walls:wall,flow});p.shop=r.id;p.service=s.name
  let gone=null,stopped=false,at=null,asked=0,extra=[],host='';p.done.then(v=>gone=v,e=>gone={exit:null,error:e});const stop=()=>stopped=true;signal?.addEventListener('abort',stop,{once:true})
  // The port it was given counts most, then what it says, then what the system sees it listening on.
  const wait=Math.max(1,Math.min(600,Number(seconds)||60))*1000
  try{
   while(!gone&&!stopped&&!closed&&Date.now()-began<wait){
    const ms=Date.now()-began
    if(ms-asked>1000){asked=ms;extra=await portsOf(p.pid)}
    for(const n of [...new Set([port,...(ms>(s.want?1500:0)?[...portsIn(flow.recent()),...extra]:extra.filter(x=>x===port))])]){if(before.has(n)||own.includes(n)||shopsPort(n))continue;host=await answers(n);if(host){at=n;break}}
    if(at||!s.want&&ms>L.quiet&&!extra.length&&!portsIn(flow.recent()).some(n=>!before.has(n)))break
    await nap(ms<2000?60:200)
   }
   // Some programs open the door and fall over right behind it.
   if(at)for(let i=0;i<6&&!gone;i++)await nap(50)
  }finally{signal?.removeEventListener('abort',stop)}
  // Remembered before we stop it ourselves: only then did the program end on its own.
  const fell=gone,over=stopped||closed||!at&&!!s.want;if(!fell&&over)await p.stop()
  const out=()=>flow.text().trimEnd()
  if(stopped||closed){setService(r.id,s.name,{state:'stopped',last:''});throw Error('已停止')}
  if(fell||over){
   const why=fell?.error?fell.error.message:fell?fell.exit===0?'程序自己结束了，没有一直开着。要让它在前台运行，去掉放到后台的参数':'程序启动后就停了，退出码 '+(fell.exit??'未知'):'等了 '+Math.round(wait/1000)+' 秒，'+s.want+' 端口还没有打开，已经停下'
   const last=flow.last(12);setService(r.id,s.name,{state:'failed',last:cut(last||why,600),port:s.port||0})
   return {service:service(row(r.id),services(row(r.id)).find(x=>x.name===s.name)),out:(out()+'\n（'+why+'）').trim()}
  }
  const on={name:s.name,shop:r.id,port:at||0,host:host==='localhost'?'localhost':'',at:ms(),p,open:false};live.set(k,on)
  setService(r.id,s.name,{state:'running',port:on.port,host:on.host,last:''})
  p.done.catch(()=>{}).then(v=>{
   if(live.get(k)===on)live.delete(k)
   if(on.quit||closed)return
   const last=p.full?FULL:flow.last(12);log?.warn('workshop-service',{id:r.id,exit:v?.exit});if(!row(r.id))return
   setService(r.id,s.name,{state:'failed',last:cut(last||'自己停了，没有留下说明',600)});step(r.id,{what:'「'+s.name+'」自己停了',ok:false,brief:lastLine(last)})
  })
  if(at)on.open=!!await nearby(at)
  // Slow starters open their door later; the address is filled in when they do.
  if(!at)(async()=>{for(let i=0;i<120&&live.get(k)===on;i++){await nap(5000,undefined,{ref:false});if(live.get(k)!==on)return;for(const n of await portsOf(p.pid)){const h=await answers(n);if(h&&!own.includes(n)){on.port=n;on.host=h==='localhost'?h:'';on.open=!!await nearby(n);setService(r.id,s.name,{port:n,host:on.host});return}}}})().catch(()=>{})
  return {service:service(row(r.id),services(row(r.id)).find(x=>x.name===s.name)),out:(out()+(at?'':'\n（程序在运行，目前没有打开网页端口）')).trim()}
 }
 const nameOk=v=>{const n=cut(v||'web',30);ensure(/^[\p{L}\p{N}][\p{L}\p{N} ._…-]*$/u.test(n),'程序的名字只用文字和数字，比如 web');return n}
 async function halt(r,name){const on=live.get(key(r.id,name));if(!on)return null;on.quit=true;await on.p.stop();live.delete(key(r.id,name));return on}
 async function serve(space,id,{name='web',command,dir='',port=0,keep=false,lan,seconds=60,signal,onOutput}={}){
  ensure(!closed,'工作台正在关闭，重新打开后再试')
  const r=mine(space,id);name=nameOk(name);command=String(command??'').trim();ensure(command,'没有写启动命令');ensure(command.length<=20000&&!command.includes('\0'),'启动命令太长了，写成脚本文件再启动')
  port=Number(port)||0;ensure(Number.isInteger(port)&&port>=0&&port<65536,'端口要在 1 到 65535 之间')
  return inTurn(key(r.id,name),async()=>{
   ensure(services(row(r.id)).some(s=>s.name===name)||services(row(r.id)).length<L.services,'这个工作间里的程序太多了，先停掉用不着的')
   await halt(r,name)
   const old=services(row(r.id)).find(s=>s.name===name),s={name,command,dir:relative(root(r),place(root(r),dir)),want:port,port:port||(old?.command===command?old.port:0)||0,keep:!!keep||!!old?.keep,wide:lan===undefined?!!old?.wide:!!lan,state:'stopped',last:''}
   save(r.id,[...services(row(r.id)).filter(x=>x.name!==name),s])
   let v;try{v=await launchService(row(r.id),s,{seconds,signal,onOutput})}catch(e){
    // Refused before anything ran: a new program leaves no trace, an old one keeps its command.
    if(!closed){save(r.id,services(row(r.id)).flatMap(x=>x.name===name?old?[{...old,state:'stopped'}]:[]:[x]));step(r.id,{what:'启动「'+name+'」',ok:false,brief:e.message})}
    throw e
   }
   step(r.id,{what:'启动「'+name+'」',ok:v.service.state==='running',brief:v.service.state==='running'?v.service.url||'在运行':lastLine(v.out)});return v
  })
 }
 const find=(r,name)=>{const s=services(r).find(x=>x.name===String(name||''));ensure(s,'这个工作间里没有叫「'+cut(name,30)+'」的程序');return s}
 async function startService(space,id,name,{signal}={}){
  ensure(!closed,'工作台正在关闭，重新打开后再试');const r=mine(space,id);find(r,name)
  return inTurn(key(r.id,name),async()=>{
   const fresh=mine(space,id),s=find(fresh,name);if(live.has(key(r.id,name)))return {service:service(fresh,s),out:''}
   try{const v=await launchService(fresh,s,{signal});step(r.id,{what:'启动「'+name+'」',ok:v.service.state==='running',brief:v.service.url});return v}
   catch(e){if(!closed&&!signal?.aborted)setService(r.id,name,{state:'failed',last:cut(e.message,300)});throw e}
  })
 }
 async function stopService(space,id,name){
  const r=mine(space,id,true);find(r,name)
  return inTurn(key(r.id,name),async()=>{const on=await halt(r,name);setService(r.id,name,{state:'stopped',last:''});if(on)step(r.id,{what:'停下「'+name+'」'});const v=row(r.id);return {service:service(v,find(v,name)),out:''}})
 }
 function keepService(space,id,name,on){const r=mine(space,id);find(r,name);setService(r.id,name,{keep:!!on});const v=row(r.id);return service(v,find(v,name))}
 function serviceLog(space,id,name,{lines=80}={}){
  const r=mine(space,id),s=find(r,name),dir=root(r),n=Math.max(1,Math.min(2000,Number(lines)||80)),scrub=cleaner(r.id);let text=''
  for(const f of [logName(s.name),logName(s.name).replace(/\.log$/,'.old.log')])if(text.split('\n').length<=n)try{const {fd,size:all}=openInside(dir,join(dir,'.logs',f));try{const b=Buffer.alloc(Math.min(all,512*1024)),got=readSync(fd,b,0,b.length,all-b.length);text=b.subarray(0,got).toString('utf8').trimEnd()+(text?'\n'+text:'')}finally{closeSync(fd)}}catch{}
  return scrub.all(text).split('\n').slice(-n).join('\n').slice(-60000)
 }
 // ---------- files ----------
 // The real place of a path: links are followed first, and it has to end up inside.
 function inside(dir,path){
  const t=String(path??'').trim();ensure(t&&!t.includes('\0'),'写明是哪个文件')
  let p=isAbsolute(t)?resolve(t):resolve(dir,t.replace(/^~(?=\/|$)/,'.home'));const out='只能用工作间里面的文件，「'+cut(t,80)+'」在外面'
  if(isAbsolute(t)&&!within(dir,p)&&within(resolve(base,basename(dir)),p))p=join(dir,relative(resolve(base,basename(dir)),p))
  ensure(within(dir,p),out)
  let head=p;const rest=[]
  for(;;){
   let s=null;try{s=lstatSync(head)}catch{}
   if(s){let r='';try{r=realpathSync.native(head)}catch{throw Error('「'+cut(t,80)+'」是一个断掉的链接，删掉它再写')}p=join(r,...rest);break}
   rest.unshift(basename(head));head=dirname(head)
  }
  ensure(within(dir,p),out);return p
 }
 const rel=(dir,p)=>relative(dir,p).split(sep).join('/')
 const wrong=(e,path)=>/^[\u4e00-\u9fff「]/.test(String(e?.message))?e:Error({ENOENT:'没有「'+cut(path,80)+'」这个文件，先列出文件看看',EISDIR:'「'+cut(path,80)+'」是文件夹，不是文件',ENOTDIR:'「'+cut(path,80)+'」的上一级不是文件夹',ELOOP:'「'+cut(path,80)+'」中间有链接，直接用真正的位置',EACCES:'「'+cut(path,80)+'」没有权限，换一个文件',ENOSPC:'磁盘空间不够，清理一些空间再试'}[e?.code]||'「'+cut(path,80)+'」打不开，换一个试试')
 function load(dir,path,max=L.read){
  const p=inside(dir,path)
  try{
   if(existsSync(p)&&statSync(p).isDirectory())throw Error('「'+cut(path,80)+'」是文件夹，用列出文件的方式看')
   const f=openInside(dir,p);try{
    ensure(f.size<=max,'「'+cut(path,80)+'」有 '+size(f.size)+'，太大了，用命令只取需要的部分')
    const b=Buffer.alloc(f.size);let n=0;while(n<b.length){const k=readSync(f.fd,b,n,b.length-n,n);if(!k)break;n+=k}
    return {p,bytes:b.subarray(0,n),mode:f.mode}
   }finally{closeSync(f.fd)}
  }catch(e){throw wrong(e,path)}
 }
 // Spreadsheet exports from Chinese software are often not UTF-8.
 function decode(b){
  if(b[0]===0xff&&b[1]===0xfe)return {text:new TextDecoder('utf-16le').decode(b),kind:'UTF-16'}
  if(b.subarray(0,8192).includes(0))return null
  try{return {text:new TextDecoder('utf-8',{fatal:true}).decode(b),kind:''}}catch{}
  try{return {text:new TextDecoder('gb18030',{fatal:true}).decode(b),kind:'GBK'}}catch{return null}
 }
 const textOf=(dir,path,max)=>{const f=load(dir,path,max),d=decode(f.bytes);if(!d)throw Error('「'+cut(path,80)+'」不是文字文件（'+size(f.bytes.length)+'），读不出内容。需要的话用命令处理它');return {...f,...d,bom:f.bytes.subarray(0,3).toString('hex')==='efbbbf'?'\ufeff':''}}
 // What lies in folder d, read from the folder itself: its name may lead somewhere else a moment later.
 function names(dir,d,sizes=0){
  const h=holdFolder(dir,d)
  try{
   const list=readdirSync(h.at(),{withFileTypes:true}).sort((a,b)=>b.isDirectory()-a.isDirectory()||a.name.localeCompare(b.name))
   for(const e of list.slice(0,sizes))if(e.isFile())try{e.size=lstatSync(h.at(e.name)).size}catch{}
   return list
  }finally{h.close()}
 }
 const hidden=(dir,d,n)=>d===dir&&PARTS.includes(n)
 function tree(space,id,{dir:sub='',depth=2}={}){
  const r=mine(space,id),dir=root(r),top=place(dir,sub),max=Math.max(1,Math.min(6,Number(depth)||2)),files=[];let more=0
  const walk=(d,level)=>{for(const e of names(dir,d,L.items)){
   if(hidden(dir,d,e.name))continue
   if(files.length>=L.items){more++;continue}
   const p=join(d,e.name),at=rel(dir,p)
   if(e.isDirectory()){const heavy=HEAVY.has(e.name);files.push(at+'/'+(heavy?'（没有展开）':''));if(!heavy&&level<max)try{walk(p,level+1)}catch{}}
   else if(e.isSymbolicLink())files.push(at+'（链接）')
   else files.push(at+'  '+size(e.size||0))
  }}
  try{walk(top,1)}catch(e){throw wrong(e,sub||'工作间')}const c=cleaner(r.id)
  return {dir:rel(dir,top),files:files.map(c.all),...(more?{more:'还有 '+more+' 项没有列，指定一个子文件夹再看'}:{})}
 }
 function read(space,id,path,{from=1,lines=200}={}){
  const r=mine(space,id),dir=root(r),f=textOf(dir,path),all=f.text.replace(/\r\n/g,'\n').split('\n');if(all.length>1&&all.at(-1)==='')all.pop()
  const a=Math.max(1,Math.min(all.length,Math.floor(Number(from)||1)));let b=Math.min(all.length,a-1+Math.max(1,Math.min(50000,Math.floor(Number(lines)||(pageRoom()>L.page?2000:200))))),text=all.slice(a-1,b).join('\n')
  if(text.length>pageRoom()){text=text.slice(0,pageRoom());const n=text.split('\n').length;if(n>1){text=text.slice(0,text.lastIndexOf('\n'));b=a+n-2}else b=a}
  // Cleaned together with the lines around it, so that a key folded over several lines cannot be read line by line.
  const lead=Math.max(0,a-1-60);text=cleaner(r.id).all(all.slice(lead,b+60).join('\n')).split('\n').slice(a-1-lead,b-lead).join('\n').slice(0,pageRoom())
  return {path:rel(dir,f.p),text,from:a,to:b,total:all.length,...(f.kind?{encoding:f.kind}:{}),...(b<all.length?{more:'后面还有 '+(all.length-b)+' 行'}:{})}
 }
 async function search(space,id,{text,dir:sub=''}={}){
  let one=false;try{one=!!sub&&statSync(inside(root(mine(space,id)),sub)).isFile()}catch{}
  const r=mine(space,id),dir=root(r),top=one?inside(dir,sub):place(dir,sub),want=String(text??'').trim().toLowerCase();ensure(want,'写明要找什么文字')
  const hits=[],left=new Set(),c=cleaner(r.id),until=Date.now()+4000;let rest=Date.now()+20,more=false
  const walk=async d=>{for(const e of names(dir,d)){
   if(hidden(dir,d,e.name)||one&&join(d,e.name)!==top)continue
   if(e.isDirectory()&&HEAVY.has(e.name)){if(!e.name.startsWith('.'))left.add(rel(dir,join(d,e.name)));continue}
   if(more||hits.length>=L.hits||Date.now()>until){more=true;return}
   const p=join(d,e.name);if(e.isDirectory()){try{await walk(p)}catch{}continue}
   if(!e.isFile())continue
   // The workbench answers other requests in between. By the clock: covering the keys in one file can take a while.
   if(Date.now()>rest){await new Promise(setImmediate);rest=Date.now()+20}
   let t;try{const f=load(dir,p,1024*1024);t=decode(f.bytes)?.text}catch{}if(!t)continue
   if(!t.toLowerCase().includes(want))continue
   const shown=c.all(t).split('\n')   // the whole text at once: a key may be spread over lines
   for(const [i,l] of t.split('\n').entries())if(l.toLowerCase().includes(want)){if(hits.length>=L.hits){more=true;break}const at=l.toLowerCase().indexOf(want),s=shown[i]??'';hits.push({path:rel(dir,p),line:i+1,text:cut(s.length>240?s.slice(Math.max(0,at-80)):s,240)})}
  }}
  try{await walk(one?dirname(top):top)}catch(e){throw wrong(e,sub||'工作间')}
  // Where it did not look: a name the project uses but never defines comes from one of these.
  return {hits,...(left.size?{not_searched:[...left].slice(0,4).join('、')+' 里没有找，那是装进来的组件。项目里只有用到、没有写明来历的名字，来自那里：path 写成那个组件的文件夹再找'}:{}),...(more?{more:'还有更多，换一个更具体的词，或者指定子文件夹'}:hits.length?{}:{more:'没有找到'})}
 }
 const spot=t=>/（密钥 ([A-Za-z0-9_]+)）/.exec(t)?.[1]
 // Written next to the target and moved over it, so nobody ever sees half a file.
 function put(dir,path,data,{mode}={}){
  const p=inside(dir,path);ensure(p!==dir,'写明是哪个文件');ensure(!within(join(dir,'.logs'),p),'「.logs」里是记录，不能改')
  let h=null
  try{
   h=holdFolder(dir,dirname(p),{make:true});const to=h.at(basename(p)),tmp=h.at('.'+randomBytes(8).toString('hex')+'.part')
   let old=null;try{old=lstatSync(to)}catch{}
   if(old?.isDirectory())throw Error('「'+cut(path,80)+'」是文件夹，不能当文件写')
   if(old?.isFile())mode??=old.mode&0o777
   // Permissions go to the open file. By name they would go to whatever a program puts there meanwhile.
   const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW||0),0o600)
   try{try{let n=0;while(n<data.length)n+=writeSync(fd,data,n);fchmodSync(fd,mode??0o644)}finally{closeSync(fd)}renameSync(tmp,to)}catch(e){try{unlinkSync(tmp)}catch{}throw e}
  }catch(e){throw wrong(e,path)}finally{h?.close()}
  return rel(dir,p)
 }
 function write(space,id,path,text,{append=false}={}){
  const r=mine(space,id),dir=root(r);text=String(text??'');const old=append?textOf(dir,path,L.write):{text:'',bom:''},data=Buffer.from(old.bom+old.text+text),k=spot(text)
  ensure(!old.kind,'「'+cut(path,80)+'」不是 UTF-8 编码（'+old.kind+'），先用命令转换编码再接着写')
  ensure(data.length<=L.write,'内容太大了，用命令来生成这个文件')
  ensure(!k||!Object.hasOwn(secretsOf(r.id),k),'内容里有「'+k+'」的占位，这样写会把真正的密钥弄丢。只改别的行用 edit，要填密钥用 env')
  const fresh=!existsSync(inside(dir,path)),at=put(dir,path,data,fresh&&text.startsWith('#!')?{mode:0o755}:{})
  step(r.id,{what:(append?'接着写了 ':'写了 ')+at,brief:size(data.length)});return {path:at,size:data.length}
 }
 // Two lines are close when most of their letter pairs agree.
 const pairs=t=>{const s=t.replace(/\s+/g,' ').trim(),m=new Set();for(let i=0;i<s.length-1;i++)m.add(s.slice(i,i+2));return m}
 function nearest(all,line){const a=pairs(line);let best=0,at=-1;for(const [i,l] of all.entries()){if(!l.trim())continue;const b=pairs(l);let n=0;for(const x of a)if(b.has(x))n++;const v=2*n/Math.max(1,a.size+b.size);if(v>best){best=v;at=i}}return best>.35?at:-1}
 function edit(space,id,path,{old,text='',all=false}={}){
  const r=mine(space,id),dir=root(r),f=textOf(dir,path,L.write),c=cleaner(r.id);old=String(old??'');text=String(text??'');ensure(old,'写明要换掉的原文')
  ensure(!f.kind,'「'+cut(path,80)+'」不是 UTF-8 编码（'+f.kind+'），先用命令转换编码再改')
  const k=spot(old)||spot(text);ensure(!k||!Object.hasOwn(secretsOf(r.id),k),'「'+k+'」那一行是密钥，不能这样改。只改别的行，要换密钥用 env')
  if(!f.text.includes(old)&&f.text.includes('\r\n')){old=old.replace(/\r?\n/g,'\r\n');text=text.replace(/\r?\n/g,'\r\n')}
  const parts=f.text.split(old),n=parts.length-1,lines=f.text.split('\n')
  if(!n){
   const line=old.split('\n').find(l=>l.trim())||old,i=nearest(lines,line)
   throw Error('没有找到要换掉的原文，一个字都不能差'+(i<0?'。先把文件读出来再改':'。最接近的是第 '+(i+1)+' 行：'+cut(c.all(lines[i]),160)))
  }
  if(n>1&&!all){const at=[];let i=-1;while(at.length<5&&(i=f.text.indexOf(old,i+1))>=0)at.push(f.text.slice(0,i).split('\n').length);throw Error('这段原文出现了 '+n+' 次（第 '+at.join('、')+(n>5?' 等':'')+' 行）。把 old 写长一点，只对上要改的那一处，或者用 all 全部换掉')}
  const at=put(dir,path,Buffer.from(f.bom+parts.join(text)));step(r.id,{what:'改了 '+at,brief:n>1?n+' 处':''});return {path:at,count:n}
 }
 // {random:n} asks for n characters nobody has to know. They are kept with the keys, so they are hidden wherever they
 // would be printed, and asking again gives the same ones: a new value would lock people out of what the old one closed.
 function writeEnv(space,id,path,values){
  const r=mine(space,id),dir=root(r),p=inside(dir,path),want=new Map(),made={};let keys=secretsOf(r.id);values={...values}
  for(const [k,v] of Object.entries(values))if(v&&typeof v==='object'&&v.random!==undefined){
   const n=Number(v.random),old=keys[k];ensure(Number.isInteger(n)&&n>=16&&n<=256,'随机字符要 16 到 256 位，「'+cut(k,30)+'」换一个长度')
   ensure(old===undefined||/^[0-9a-f]+$/.test(old),'「'+cut(k,30)+'」老板已经填过，在 key 里写它的名字')
   if(old?.length!==n)made[k]=randomBytes(Math.ceil(n/2)).toString('hex').slice(0,n)
   values[k]={secret:k}
  }
  if(Object.keys(made).length){setSecrets(space,id,made);keys=secretsOf(r.id)}
  for(const [k,v] of Object.entries(values||{})){
   ensure(/^[A-Za-z_][A-Za-z0-9_.]{0,80}$/.test(k),'「'+cut(k,30)+'」不能当配置项的名字')
   const secret=v&&typeof v==='object'?String(v.secret||''):'';if(secret)ensure(Object.hasOwn(keys,secret),'还没有填「'+cut(secret,40)+'」，先向老板要')
   const val=secret?keys[secret].trimEnd():String(v??'');ensure(!val.includes('\0')&&val.length<=20000,'「'+k+'」的内容太长或者读不出来');want.set(k,val)
  }
  ensure(want.size,'写明要设置哪几项')
  const old=existsSync(p)?textOf(dir,path,L.write).text:'',done=new Set(),out=[]
  for(const l of old?old.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n'):[]){
   const m=/^\s*(export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=/.exec(l);if(!m||!want.has(m[2])){out.push(l);continue}
   if(!done.has(m[2])){done.add(m[2]);out.push((m[1]?'export ':'')+m[2]+'='+dotenv(want.get(m[2])))}
  }
  for(const [k,v] of want)if(!done.has(k))out.push(k+'='+dotenv(v))
  const at=put(dir,path,Buffer.from(out.join('\n')+'\n'),{mode:0o600});step(r.id,{what:'写了配置 '+at,brief:[...want.keys()].join('、')});return {path:at,keys:[...want.keys()]}
 }
 function bring(space,id,{name,bytes}={}){
  const r=mine(space,id),dir=root(r),b=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes||[]);ensure(b.length<=L.bring,'这个文件太大了，直接放进工作间的文件夹')
  const clean=one(String(name||'').split(/[\\/]/).at(-1)).replace(/[<>:"|?*]/g,'_').replace(/^\.+/,'').slice(0,120)||'文件',dot=clean.lastIndexOf('.'),stem=dot>0?clean.slice(0,dot):clean,ext=dot>0?clean.slice(dot):''
  let file=clean;for(let i=2;existsSync(join(dir,'in',file));i++)file=stem+'-'+i+ext
  const at=put(dir,'in/'+file,b);step(r.id,{what:'放进文件 '+file,brief:size(b.length)});return at
 }
 // An archive comes in unpacked, into a folder with its name. Names in it are taken apart and put together again, so
 // none of them leads out of that folder; what is left after cleaning keeps its place and its order.
 function bringAll(space,id,{name,files=[]}={}){
  const r=mine(space,id),dir=root(r),tidy=t=>{
   // 「.env.example」 keeps its dot, or a project does not find its settings; a long name keeps its ending.
   const v=one(t).replace(/[<>:"|?*]/g,'_').replace(/[. ]+$/,''),dot=v.lastIndexOf('.'),ext=dot>0&&v.length-dot<=12?v.slice(dot):'';return v.length>120?v.slice(0,120-ext.length)+ext:v}
  ensure(files.length,'压缩包是空的')
  ensure(files.reduce((n,f)=>n+f.size,0)<=L.bringAll,'压缩包解开有 '+size(files.reduce((n,f)=>n+f.size,0))+'，太大了，直接把它放进工作间的文件夹')
  const stem=tidy(String(name||'').split(/[\\/]/).at(-1).replace(/\.zip$/i,'')).replace(/^\.+/,'')||'压缩包';let top=stem;for(let i=2;existsSync(join(dir,'in',top));i++)top=stem+'-'+i
  // One folder that holds everything is not repeated inside another one.
  const parts=files.map(f=>({f,path:f.name.split('/').map(tidy).filter(Boolean)})).filter(x=>x.path.length),wrap=parts.length&&parts.every(x=>x.path.length>1&&x.path[0]===parts[0].path[0])?1:0,used=new Set(),out=[]
  for(const {f,path} of parts){
   const p=path.slice(wrap),dot=p.at(-1).lastIndexOf('.'),last=p.at(-1);let file=p.join('/')
   for(let i=2;used.has(file.toLowerCase());i++)file=[...p.slice(0,-1),dot>0?last.slice(0,dot)+'-'+i+last.slice(dot):last+'-'+i].join('/')
   used.add(file.toLowerCase());out.push(put(dir,'in/'+top+'/'+file,f.data()))
  }
  step(r.id,{what:'放进压缩包 '+cut(name,60),brief:out.length+' 个文件'});return {dir:'in/'+top,files:out}
 }
 function handle(space,id,path){
  const r=mine(space,id),dir=root(r),p=inside(dir,path)
  try{if(existsSync(p)&&statSync(p).isDirectory())throw Error('「'+cut(path,80)+'」是文件夹，先打包成一个 zip 文件再交');const f=openInside(dir,p);return {r,f,name:one(basename(p)).replace(/[\\/:]/g,'_')||'文件',path:rel(dir,p)}}catch(e){throw wrong(e,path)}
 }
 function deliver(space,id,path){const {r,f,name,path:at}=handle(space,id,path);closeSync(f.fd);ensure(f.size,'「'+name+'」是空的，先检查内容');step(r.id,{what:'交出 '+name,brief:size(f.size)});return {name,size:f.size,path:at}}
 function openFile(space,id,path){const {f,name}=handle(space,id,path);return {stream:createReadStream(null,{fd:f.fd,start:0}),name,size:f.size}}
 // ---------- toolchains ----------
 // The version the project itself asks for, so that no wrong one is downloaded first: a file made for saying it, then
 // the image it is built in, then its own list of parts. An open range (「>=18」) says nothing about which one is best.
 function named(dir,tool){
  let subs=[];try{subs=names(dir,dir).filter(e=>e.isDirectory()&&!e.name.startsWith('.')&&!HEAVY.has(e.name)).slice(0,20).map(e=>e.name+'/')}catch{}
  const text=f=>{try{return existsSync(join(dir,f))?textOf(dir,f,L.write).text:''}catch{return ''}},parsed=f=>{const v=P(text(f),null);return v&&typeof v==='object'?v:{}}
  const exact=t=>/^\s*[v^~=]*\s*(\d+)(?:\.\d+|\.[x*])*\s*$/.exec(String(t||''))?.[1]
  for(const d of ['',...subs]){
   if(tool==='pnpm'||tool==='yarn'){const v=new RegExp('^'+tool+'@(\\d+\\.\\d+\\.\\d+)').exec(String(parsed(d+'package.json').packageManager||''))?.[1];if(v)return {version:v,by:'package.json'};continue}
   if(tool!=='node'&&tool!=='python')return null
   for(const f of tool==='node'?['.nvmrc','.node-version']:['.python-version']){const v=/^\s*v?(\d+(?:\.\d+){0,2})\s*$/m.exec(text(d+f))?.[1];if(v&&(tool==='node'||v.includes('.')))return {version:v,by:f}}
   const v=new RegExp('^\\s*FROM\\s+(?:--\\S+\\s+)*(?:[\\w.:-]+/)*'+tool+':(\\d+(?:\\.\\d+){0,2})','im').exec(text(d+'Dockerfile'))?.[1];if(v&&(tool==='node'||v.includes('.')))return {version:v,by:'Dockerfile'}
   if(tool==='node'){const j=parsed(d+'package.json'),e=exact(j.volta?.node)||exact(j.engines?.node);if(e)return {version:e,by:'package.json'}}
  }
  return null
 }
 async function provide(space,id,{tool,version='',signal,onOutput=()=>{}}={}){
  ensure(!closed,'工作台正在关闭，重新打开后再试');const r=mine(space,id),name=kit.known(tool)
  try{
   const get=v=>kit.provide({tool:name,version:v,signal,onOutput,hasNode:!!(toolsOf(r).some(t=>t.tool==='node')||box.own)})
   // What the project names may be too old for this computer; then the usual one has to do.
   let by=version?null:named(root(r),name),x;try{x=await get(version||by?.version||'')}catch(e){if(!by||!e.missing)throw e;by=null;x=await get('')}
   const v=row(r.id)
   st('UPDATE brain_workshops SET tools=? WHERE id=?').run(J([...P(v.tools,[]).filter(t=>t.tool!==x.tool),{tool:x.tool,version:x.version,path:x.path,bin:x.bin}]),r.id)
   step(r.id,{what:'装了 '+SAY[x.tool]+' '+x.version,brief:x.from});return {tool:x.tool,version:x.version,from:x.from,...(by?{by:by.by}:{})}
  }catch(e){if(!closed)step(r.id,{what:'装 '+SAY[name],ok:false,brief:e.message});throw e}
 }
 // ---------- what this computer has ----------
 async function look(){
  const has={git:'',python3:'',node:'',npm:'',uv:'',docker:''},ver=t=>/(\d+\.\d+(?:\.\d+)?)/.exec(t)?.[1]||'',dirs=[...systemBins(),'/Applications/Docker.app/Contents/Resources/bin']
  const at=n=>dirs.map(d=>join(d,n+(process.platform==='win32'?'.exe':''))).find(p=>existsSync(p)),env={PATH:dirs.join(process.platform==='win32'?';':':')}
  const ask=async(k,file,args=['--version'])=>{if(file)has[k]=ver(await quiet(file,args,6000,env))}
  // Without Apple's command line tools the programs in /usr/bin only open a window that offers to install them.
  const dev=hasDeveloper(),shared=t=>kit.installed(t)[0]?.version||''
  const os=process.platform==='darwin'?'macOS '+ver(await quiet('/usr/bin/sw_vers',['-productVersion'])):process.platform==='win32'?'Windows '+release():'Linux '+ver(release())
  await Promise.all([dev&&ask('git',at('git')),dev&&ask('python3',at('python3')||at('python')),dev&&ask('make',at('make')),ask('node',at('node')),ask('npm',at('npm')),ask('uv',at('uv')),ask('docker',at('docker')),ask('ffmpeg',at('ffmpeg'),['-version']),ask('go',at('go'),['version']),ask('php',at('php'))])
  has.node||=process.versions.node;if(!has.npm&&box.npm)has.npm=ver(readFileSync(join(box.npm,'package.json'),'utf8').match(/"version"\s*:\s*"([^"]+)"/)?.[1]||'')
  has.uv||=shared('uv')
  return {os:os+' '+process.arch,isolated:box.isolated(),has}
 }
 async function facts(){
  if(known&&Date.now()-knownAt<60000)return known
  asking||=look().then(v=>{known=v;knownAt=Date.now();return v}).finally(()=>asking=null);return asking
 }
 // ---------- with the workbench ----------
 async function start(){
  closed=false;kit.tidy()
  if(st('SELECT 1 FROM brain_workshops WHERE walls=1 LIMIT 1').get()){clearing=box.purge();const n=await clearing;clearing=null;if(n)log?.warn('workshop-purge',{n})}
  const jobs=[]
  for(const r of st('SELECT * FROM brain_workshops WHERE archived=0').all()){
   // Whatever ran before ended with the workbench.
   const all=services(r).map(s=>s.state==='running'&&!live.has(key(r.id,s.name))?{...s,state:'stopped'}:s);if(J(all)!==r.services)st('UPDATE brain_workshops SET services=? WHERE id=?').run(J(all),r.id)
   if(there(r))for(const s of all)if(s.keep&&!live.has(key(r.id,s.name)))jobs.push([r,s.name])
  }
  const next=async()=>{for(let j;!closed&&(j=jobs.shift());)await startService(j[0].space,j[0].id,j[1]).catch(e=>log?.warn('workshop-start',{id:j[0].id,msg:String(e?.message||'').slice(0,160)}))}
  await Promise.all([next(),next(),next()])
 }
 async function close(){
  closed=true
  for(const [k,on] of live){on.quit=true;const i=k.indexOf('/');try{setService(k.slice(0,i),k.slice(i+1),{state:'stopped'})}catch{}}
  await box.close();live.clear();await Promise.allSettled([...turns.values()])
 }
 return {base,home,facts,list,get,open,archive,run,runOutside,serve,startService,stopService,keepService,serviceLog,tree,read,search,write,edit,writeEnv,bring,bringAll,deliver,openFile,provide,setSecrets,redact,journal,note,
  live:()=>box.running.size+turns.size,start,close}   // a program that is just being prepared counts as well
}
