// The walls, the processes and the output of a workshop (workshop.mjs).
//  - Walls: the operating system keeps a command inside one folder. macOS: sandbox-exec with a profile that allows a
//    short list and denies the rest; Linux: bwrap. A command can never get out of them, whoever wrote it.
//  - Processes: every command has a process group of its own and ends as a whole, also what it left in the background.
//  - Output: readable text without colours and progress bars, with every key replaced before it is kept or shown.
// Known limits on macOS: shared memory that another program made under a guessable name can be opened, whether a hidden
// file exists can be found out, and launchd answers questions about its jobs to a program that speaks its protocol.
import {spawn,spawnSync,execFile} from 'node:child_process'
import {closeSync,constants,existsSync,fstatSync,mkdirSync,openSync,readFileSync,readlinkSync,realpathSync,renameSync,rmSync,statSync,statfsSync,symlinkSync,writeFileSync,writeSync} from 'node:fs'
import {connect,createServer} from 'node:net'
import {connect as secure} from 'node:tls'
import {networkInterfaces,tmpdir,userInfo} from 'node:os'
import {dirname,join,relative,sep} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {StringDecoder} from 'node:string_decoder'
import {setTimeout as nap} from 'node:timers/promises'
const mac=process.platform==='darwin',win=process.platform==='win32'
export const real=p=>{try{return realpathSync.native(p)}catch{return p}}
export const within=(dir,p)=>p===dir||p.startsWith(dir.endsWith(sep)?dir:dir+sep)
const parents=p=>{const out=[];while(dirname(p)!==p){p=dirname(p);out.push(p)}return out}
const uniq=a=>[...new Set(a)]
// ---------- walls ----------
const q=p=>'"'+p.replace(/["\\]/g,'\\$&')+'"'
const each=(kind,list)=>list.map(p=>'('+kind+' '+q(p)+')').join(' ')
// Where other people's things are. Temp folders count: programs park documents and sockets there.
// So do the data of installed programs: the databases of Homebrew lie in its var folder.
const PRIVATE=['/Users','/Volumes','/Network','/private/tmp','/private/var/tmp','/private/var/folders','/private/var/mail','/private/var/spool','/private/var/log','/Library/Application Support','/Library/Logs','/opt/homebrew/var','/usr/local/var','/cores']
// What an ordinary command line program asks the system for: names of users, network addresses, certificates, fonts.
// Everything else (clipboard, keychain, other apps, preferences, Spotlight, screen, notifications) is not on the list.
const SERVICES=['com.apple.system.opendirectoryd.libinfo','com.apple.system.opendirectoryd.membership','com.apple.system.logger','com.apple.trustd','com.apple.trustd.agent','com.apple.SystemConfiguration.configd','com.apple.SystemConfiguration.DNSConfiguration','com.apple.networkd','com.apple.dnssd.service','com.apple.fonts','com.apple.FontObjectsServer']
// write: folders a command may change; keep: places inside them it may only read; read: more folders or files it may
// read; hide: folders nobody may look into. Later rules win, so the order below matters.
// marks: names nobody else may ask for. They do nothing for the program, but the kernel tells us from outside who may
// ask for one, so a process can be recognised as ours however it renames, regroups or detaches itself (SWEEP below).
export function sandboxProfile({write=[],keep=[],read=[],hide=[],ports=[],marks=[]}){
 // A control character has no safe spelling in a profile.
 for(const p of [...write,...keep,...read,...hide])if(/[\u0000-\u001f\u007f]/.test(p))throw Error('文件夹的名字里有看不见的符号，换一个名字再试')
 const shut=uniq([...PRIVATE,...hide]).filter(p=>p!=='/').flatMap(p=>[p,'/System/Volumes/Data'+p]),open=uniq([...write,...read])
 return `(version 1)
(deny default (with no-report))
(allow process-fork process-exec*)
(deny process-info* nvram* iokit-get-properties (with no-report))
(allow iokit-get-properties (iokit-property "IOPlatformUUID") (iokit-property "local-mac-address"))
(allow signal process-info* mach-task-name system-sched (target same-sandbox))
(deny process-info-listpids (with no-report))
(allow sysctl-read system-info system-socket dynamic-code-generation pseudo-tty)
(deny sysctl-read (with no-report) (sysctl-name-prefix "kern.proc"))
(allow ipc-posix-sem ipc-posix-shm* ipc-sysv*)
(deny ipc-posix-shm* (with no-report) (ipc-posix-name-prefix "apple.") (ipc-posix-name-prefix "com.apple."))
(allow ipc-posix-shm-read* (ipc-posix-name "apple.shm.notification_center"))
(allow file-read* file-map-executable)
(deny file-read* file-map-executable process-exec* (with no-report) ${each('subpath',shut)})
(allow file-read-metadata ${each('literal',uniq(open.flatMap(parents)))})
(allow file-read* file-map-executable process-exec* ${each('subpath',open)})
(deny process-exec* (with no-report) (literal "/bin/launchctl"))
(allow file-write* file-link file-clone file-ioctl ${each('subpath',write)})
(deny file-write* file-link (with no-report) ${each('subpath',keep)})
(deny file-write-unlink file-write-flags file-write-acl (with no-report) ${each('literal',write)})
(allow file-write-data file-ioctl ${each('literal',['/dev/null','/dev/zero','/dev/tty','/dev/ptmx','/dev/dtracehelper'])} (regex #"^/dev/fd/"))
(deny file-read* file-write* (with no-report) (regex #"^/dev/ttys"))
(allow file-read* file-write* file-ioctl (require-all (regex #"^/dev/ttys[0-9]+") (extension "com.apple.sandbox.pty")))
(allow network-bind network-inbound network-outbound)
(deny network-outbound (with no-report) (remote unix-socket))
(allow network-outbound (literal "/private/var/run/mDNSResponder") ${write.map(p=>'(remote unix-socket (subpath '+q(p)+'))').join(' ')})
${ports.map(n=>`(deny network-outbound (with no-report) (remote ip "*:${Number(n)}"))\n(deny network-bind (with no-report) (local ip "*:${Number(n)}"))`).join('\n')}
(allow mach-lookup ${each('global-name',[...SERVICES,...marks])})
`
}
// Linux: the whole computer read-only, private places replaced by empty ones, a process list of its own. The network is
// shared, so the ports of the workbench stay reachable there (they still ask for the boss's session).
export function bwrapArgs({write=[],keep=[],read=[],hide=[],cwd='/'}){
 const empty=uniq(['/home','/root','/tmp','/var/tmp','/run','/media','/mnt',...hide]).filter(p=>p!=='/'&&existsSync(p))
 return ['--die-with-parent','--unshare-pid','--unshare-ipc','--unshare-uts','--ro-bind','/','/','--dev','/dev','--proc','/proc',...empty.flatMap(p=>statSync(p).isDirectory()?['--tmpfs',p]:['--ro-bind','/dev/null',p]),
  '--ro-bind-try','/run/systemd/resolve','/run/systemd/resolve',...read.flatMap(p=>['--ro-bind-try',p,p]),...write.flatMap(p=>['--bind',p,p]),...keep.flatMap(p=>['--ro-bind-try',p,p]),'--chdir',cwd]
}
// ---------- keys never leave ----------
const mark=name=>'（密钥 '+name+'）'
// The forms a value takes in ordinary output: itself, in JSON, in an address, in hex, inside base64 at any of the three
// positions. Long ones are covered piece by piece, so a shortened print is caught as well.
function forms(value){
 const out=new Set(),add=(s,min=6)=>{s=String(s);if(s.length<min)return;if(s.length<=128){out.add(s);return}for(let i=0;i<s.length;i+=64){const p=s.slice(i,i+64);if(p.length>=8)out.add(p)}}
 const lines=value.split(/\r?\n/).map(l=>l.trim()).filter(l=>l.length>=(value.includes('\n')?12:1)&&!/^-----/.test(l))
 for(const v of lines){
  add(v);add(JSON.stringify(v).slice(1,-1));add(v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'))
  try{const u=encodeURIComponent(v),s=u.replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());for(const x of [u,s])for(const y of [x,x.replace(/%[0-9A-F]{2}/g,m=>m.toLowerCase()),x.replace(/%20/g,'+')])add(y)}catch{}
 }
 for(const v of uniq([value,value.trim(),...lines])){
  const b=Buffer.from(v),hex=b.toString('hex');add(hex);add(hex.toUpperCase())
  for(let r=0;r<3;r++){
   // Only the characters that depend on nothing but the value itself.
   const t=Buffer.concat([Buffer.alloc(r),b,Buffer.alloc((3-(r+b.length)%3)%3)]).toString('base64').slice(Math.ceil(8*r/6),Math.floor(8*(r+b.length)/6))
   add(t);add(t.replace(/\+/g,'-').replace(/\//g,'_'))
  }
 }
 return out
}
// What the literal search misses: a key that was folded over several lines, spaced out, escaped, or printed as a hex
// table or wrapped base64. The text is read the way a person would put it back together, and every character
// remembers where it came from. What is replaced keeps its line breaks, so line numbers stay right.
const ESCAPE=/%(?:25)*([0-9a-f]{2})|\\x([0-9a-f]{2})|\\u00([0-9a-f]{2})|&#x0*([0-9a-f]{2});|&#0*(\d{2,3});|&(amp|lt|gt|quot|apos);|\\([/"'\\])|[\s\u200b-\u200d\ufeff]+/gi,NAMED={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}
const TABLE=/^(\s*[0-9a-f]{6,16}:?\s+|\s*)((?:(?:[0-9a-f]{8}|[0-9a-f]{4}|[0-9a-f]{2})[ \t]+)*(?:[0-9a-f]{8}|[0-9a-f]{4}|[0-9a-f]{2}))(?=\s{2,}|\s*$)/i
const HEXGAP=/0x|\\x|\\u00|&#x|[\s:,;%'"-]+/gi
function plainView(t){
 let flat='',last=0;const from=[],to=[],put=(c,a,b)=>{flat+=c;for(let i=0;i<c.length;i++){from.push(a);to.push(b)}},run=(a,b)=>{flat+=t.slice(a,b);for(let i=a;i<b;i++){from.push(i);to.push(i+1)}}
 for(const m of t.matchAll(ESCAPE)){run(last,m.index);last=m.index+m[0].length;const h=m[1]||m[2]||m[3]||m[4],c=h?String.fromCharCode(parseInt(h,16)):m[5]?String.fromCharCode(Number(m[5])):m[6]?NAMED[m[6].toLowerCase()]:m[7]||'';put(c,m.index,last)}
 run(last,t.length);return {flat,from,to}
}
function hexView(t){
 let flat='',at=0;const from=[],to=[]
 for(const line of t.split('\n')){
  const table=TABLE.exec(line),dump=table&&(table[1].trim()||/\s/.test(table[2])),a=dump?table[1].length:0,b=dump?a+table[2].length:line.length;let last=a
  const run=(x,y)=>{flat+=line.slice(x,y);for(let i=x;i<y;i++){from.push(dump?at:at+i);to.push(dump?at+line.length:at+i+1)}}
  for(const m of line.matchAll(HEXGAP)){if(m.index<a||m.index>=b)continue;run(last,m.index);last=m.index+m[0].length}
  run(last,b);at+=line.length+1
 }
 return {flat:flat.toLowerCase(),from,to}
}
function needles(secrets){
 const plain=new Map(),hex=new Map(),b64=new Map(),add=(map,s,name,min)=>{for(let i=0;i<s.length;i+=64){const p=s.length>128?s.slice(i,i+64):s;if(p.length>=min&&!map.has(p))map.set(p,name);if(s.length<=128)break}}
 for(const [name,raw] of Object.entries(secrets))for(const v of uniq([String(raw).trim(),...String(raw).split(/\r?\n/).map(l=>l.trim()).filter(l=>l.length>=12&&!/^-----/.test(l))])){
  const b=Buffer.from(v);add(plain,v.replace(/\s+/g,''),name,8);add(hex,b.toString('hex'),name,16)
  // The default of hexdump swaps the two bytes of every pair.
  for(const o of [0,1]){const c=Buffer.from(b.subarray(o,o+((b.length-o)&~1)));if(c.length>7)add(hex,c.swap16().toString('hex'),name,16)}
  for(let r=0;r<3;r++)add(b64,Buffer.concat([Buffer.alloc(r),b,Buffer.alloc((3-(r+b.length)%3)%3)]).toString('base64').slice(Math.ceil(8*r/6),Math.floor(8*(r+b.length)/6)),name,10)
 }
 return {plain,hex,b64}
}
export function scrubber(secrets={}){
 const map=new Map()
 for(const [name,value] of Object.entries(secrets))for(const f of forms(String(value)))if(!map.has(f))map.set(f,name)
 const list=[...map.keys()].sort((a,b)=>b.length-a.length),longest=list[0]?.length||0,first=new Set(list.map(s=>s[0]))
 const re=list.length?new RegExp(list.map(s=>s.replace(/[.*+?^${}()|[\]\\/-]/g,'\\$&')).join('|'),'g'):null
 const near=t=>t.replace(re,m=>mark(map.get(m))).replace(/(（密钥 [A-Za-z0-9_]+）)\1+/g,'$1')
 let deep=null
 function all(t){
  t=String(t??'');if(!re)return t
  t=near(t);if(t.length<8||t.length>2e6)return t
  deep||=needles(secrets);const hits=[],look=(v,map)=>{for(const [s,name] of map)for(let i=v.flat.indexOf(s);i>=0;i=v.flat.indexOf(s,i+s.length))hits.push([v.from[i],v.to[i+s.length-1],name])}
  const v=plainView(t);look(v,deep.plain);v.flat=v.flat.replace(/-/g,'+').replace(/_/g,'/');look(v,deep.b64);look(hexView(t),deep.hex)
  if(!hits.length)return t
  hits.sort((a,b)=>a[0]-b[0]||b[1]-a[1]);let out='',at=0
  for(let i=0;i<hits.length;){let [a,b,name]=hits[i++];while(i<hits.length&&(hits[i][0]<=b||!t.slice(b,hits[i][0]).trim()))b=Math.max(b,hits[i++][1]);out+=t.slice(at,a)+mark(name)+'\n'.repeat(newlines(t.slice(a,b)));at=b}
  return out+t.slice(at)
 }
 // Text arrives in pieces: whatever could still become a key is held back until the next piece decides.
 function stream(){
  let hold=''
  const cutAt=buf=>{
   let cut=buf.length
   for(let i=Math.max(0,buf.length-longest+1);i<buf.length;i++)if(first.has(buf[i])){const end=buf.slice(i);if(list.some(p=>p.length>end.length&&p.startsWith(end))){cut=i;break}}
   for(const m of buf.matchAll(re))if(m.index<cut&&m.index+m[0].length>cut){cut=m.index;break}
   return cut
  }
  return {feed(t){if(!re)return t;const buf=hold+t,cut=cutAt(buf);hold=buf.slice(cut);return near(buf.slice(0,cut))},flush(){const t=re?near(hold):hold;hold='';return t}}
 }
 return {all,stream,names:Object.keys(secrets)}
}
// ---------- output ----------
const ANSI=/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[PX^_][^\u001b]*\u001b\\|[ -/]*[0-OQ-WYZ\\`-~])/g
const HALF=/\u001b(?:\[[0-?]*[ -/]*|\][^\u0007\u001b]{0,4000}\u001b?|[PX^_][^\u001b]{0,4000}\u001b?|[ -/]*)?$/
const CONTROL=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const newlines=t=>{let n=0;for(let i=t.indexOf('\n');i>=0;i=t.indexOf('\n',i+1))n++;return n}
// Collects both streams of one command. `max` is what the caller gets back, `cap` what the log keeps.
export function createFlow({scrub=scrubber(),fd=null,name='',max=6000,cap=20*1024*1024,onText=()=>{}}={}){
 // One filter for both streams: a key printed half here and half there still stands together in what we keep.
 const pipes={},HEAD=1500,clean=scrub.stream()
 let line='',shown=0,bar=false,cr=false,barAt=0,all='',head='',tail='',chars=0,lines=0,logged=0,full=false,ended=false
 const say=t=>{if(t)try{onText(t)}catch{}}
 function keep(t){
  if(fd!==null&&!full){const b=Buffer.from(t);try{if(logged+b.length>cap){full=true;writeSync(fd,'\n（内容太长，后面的没有再记）\n')}else{writeSync(fd,b);logged+=b.length}}catch{full=true}}
  chars+=t.length;lines+=newlines(t)
  if(chars<=max)all+=t;else all=''
  if(head.length<HEAD)head+=t.slice(0,HEAD-head.length)
  tail+=t;if(tail.length>max*4)tail=tail.slice(-max)
 }
 function push(t){
  // Ordinary text goes through in one piece. Line by line, a flood would keep the workbench from answering anybody.
  if(!bar&&!cr&&!t.includes('\r')){
   const i=t.lastIndexOf('\n')
   if(i>=0){const whole=line+t.slice(0,i+1);say(whole.slice(shown));keep(whole);line='';shown=0;t=t.slice(i+1)}
   if(!t)return
   line+=t;say(line.slice(shown));shown=line.length
   if(line.length>8000){keep(line);line='';shown=0}
   return
  }
  for(const p of t.split(/(\n|\r)/)){
   if(!p)continue
   if(p==='\n'){say((bar?line:line.slice(shown))+'\n');keep(line+'\n');line='';shown=0;bar=cr=false;continue}
   if(p==='\r'){cr=true;continue}
   // A progress bar rewrites its line: only the last state counts, and the page sees it about once a second.
   if(cr){if(shown)say('\n');line='';shown=0;bar=true;cr=false}
   line+=p
   if(line.length>8000){keep(line);say(bar?line:line.slice(shown));line='';shown=0}
  }
  if(!line)return
  if(!bar){say(line.slice(shown));shown=line.length}else if(Date.now()-barAt>1000){barAt=Date.now();say(line+'\n')}
 }
 function feed(which,chunk){
  if(ended)return
  const p=pipes[which]||={dec:new StringDecoder('utf8'),esc:''}
  let t=p.esc+p.dec.write(chunk);p.esc=HALF.exec(t)?.[0]||'';if(p.esc)t=t.slice(0,-p.esc.length)
  push(clean.feed(t.replace(ANSI,'').replace(CONTROL,'')))
 }
 function end(){
  if(ended)return
  for(const p of Object.values(pipes))push(clean.feed(p.dec.end().replace(CONTROL,'')))
  push(clean.flush())
  if(line){if(bar)say(line);keep(line);line=''}
  ended=true;if(fd!==null)try{closeSync(fd)}catch{}
 }
 const now=()=>tail+line
 function text(){
  if(chars+line.length<=max)return scrub.all(all+line)
  // Whole lines on both sides of the gap when there are any near it.
  let a=head,b=now().slice(-(max-HEAD-100));const i=a.lastIndexOf('\n'),j=b.indexOf('\n')
  if(i>HEAD/2)a=a.slice(0,i);if(j>=0&&j<1000)b=b.slice(j+1)
  const gone=Math.max(1,lines-newlines(a)-newlines(b)-1)
  return scrub.all(a+'\n……中间省略 '+gone+' 行'+(name?'，完整内容在 '+name:'')+'……\n'+b)
 }
 return {feed,end,text,
  // Only for the log: what was started.
  title(t){if(fd!==null)try{writeSync(fd,scrub.all(t)+'\n')}catch{}},last:(n=40)=>scrub.all(now()).trimEnd().split('\n').slice(-n).join('\n').slice(-3000),recent:()=>now().slice(-20000),get truncated(){return chars+line.length>max}}
}
// ---------- files of a workshop, opened by the workbench itself ----------
// A program inside may swap a folder for a link between our check and our opening, and we are not behind the walls.
// macOS refuses any link on the way (O_NOFOLLOW_ANY); Linux tells afterwards where the open file really is.
const NOLINK=mac?0x20000000:constants.O_NOFOLLOW||0
export function openInside(root,path,flags=constants.O_RDONLY,mode=0o644){
 if(!within(root,path))throw Error('只能用工作间里面的文件')
 const fd=openSync(path,flags|NOLINK|(constants.O_NONBLOCK||0),mode)
 try{
  const s=fstatSync(fd);if(!s.isFile())throw Error('这不是普通文件，换一个')
  if(process.platform==='linux'&&!within(root,readlinkSync('/proc/self/fd/'+fd)))throw Error('这个位置通向工作间外面，不能用')
  return {fd,size:s.size,mode:s.mode}
 }catch(e){closeSync(fd);throw e}
}
// Making, renaming and listing have no such flag. Newer macOS refuses links for any path that starts with /.nofollow.
// Elsewhere we step into the folder itself, one folder at a time, make sure it is the one we opened, and use names
// relative to it: whatever is put in its place meanwhile, we stay where we are. (/.vol/<number> looks like the same
// thing, but macOS turns it back into a name first.) at('x') is the path of x in the folder. Nothing may wait between
// here and close(), because the second way moves the whole workbench for that moment.
const FIRM='/.nofollow',firm=mac&&existsSync(FIRM+'/private/var')
export function holdFolder(root,dir,{make=false,step=!firm&&!win}={}){
 if(!within(root,dir))throw Error('只能用工作间里面的文件')
 const parts=relative(root,dir).split(sep).filter(Boolean),fresh=p=>{try{mkdirSync(p,{mode:0o755})}catch(e){if(e.code!=='EEXIST')throw e}}
 if(!step){
  const top=(win?'':FIRM)+root,here=[top,...parts].join(sep);if(make)parts.reduce((p,n)=>{p+=sep+n;if(!existsSync(p))fresh(p);return p},top)
  if(!statSync(here).isDirectory())throw Object.assign(Error('not a folder'),{code:'ENOTDIR'})
  return {at:n=>n?here+sep+n:here,close(){}}
 }
 let back='/';try{back=process.cwd()}catch{}
 const leave=()=>{try{process.chdir(back)}catch{process.chdir('/')}}
 const enter=p=>{const fd=openSync(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{process.chdir(p);const a=fstatSync(fd,{bigint:true}),b=statSync('.',{bigint:true});if(a.ino!==b.ino||a.dev!==b.dev)throw Object.assign(Error('swapped'),{code:'ELOOP'})}finally{closeSync(fd)}}
 try{
  enter(root)
  for(const n of parts)try{enter('./'+n)}catch(e){if(!make||e.code!=='ENOENT')throw e;fresh('./'+n);enter('./'+n)}
  return {at:n=>n?'./'+n:'.',close:leave}
 }catch(e){leave();throw e}
}
// ---------- ports ----------
const quiet=(file,args,ms=5000,env={})=>new Promise(ok=>{try{execFile(file,args,{env:{PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LANG:'C',...(win?{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH}:{}),...env},maxBuffer:16*1024*1024,timeout:ms,windowsHide:true},(e,out)=>ok(String(out||'')))}catch{ok('')}})
const reach=(host,port)=>new Promise(ok=>{const s=connect({host,port}),end=v=>{s.destroy();ok(v)};s.setTimeout(800,()=>end(false));s.once('connect',()=>end(true));s.once('error',()=>end(false))})
// Which name of this computer the port answers to. Some programs only listen on the newer kind of address.
export const answers=async port=>await reach('127.0.0.1',port)?'127.0.0.1':await reach('::1',port)?'localhost':''
const canListen=(port,host)=>new Promise(ok=>{const s=createServer();s.once('error',e=>ok(e.code!=='EADDRINUSE'&&e.code!=='EACCES'?null:false));s.listen({port,host,exclusive:true},()=>{const p=s.address().port;s.close(()=>ok(p))})})
export const portTaken=async port=>!!await answers(port)||await canListen(port,'127.0.0.1')===false||await canListen(port,'::')===false
export async function freePort(avoid=[]){for(let i=0;i<50;i++){const p=await canListen(0,'127.0.0.1');if(p&&!avoid.includes(p))return p}throw Error('这台电脑上找不到空着的端口，重启电脑再试')}
// Every port somebody listens on right now, to tell a program's own port from one it only mentions.
export async function listening(){
 if(process.platform==='linux'){const out=new Set();for(const f of ['/proc/net/tcp','/proc/net/tcp6'])try{for(const l of readFileSync(f,'utf8').split('\n').slice(1)){const c=l.trim().split(/\s+/);if(c[3]==='0A')out.add(parseInt(c[1].split(':')[1],16))}}catch{}return out}
 const t=await quiet(win?'netstat.exe':'netstat',win?['-an','-p','tcp']:['-an','-p','tcp'])
 return new Set(t.split('\n').filter(l=>/LISTEN/.test(l)).map(l=>Number(/[.:](\d+)\s/.exec((l.trim().split(/\s+/)[win?1:3]||'')+' ')?.[1])).filter(Boolean))
}
// The ports a process group listens on, for programs that never say it.
export const portsOf=async pid=>win?[]:uniq((await quiet('lsof',['-nP','-a','-g',String(pid),'-iTCP','-sTCP:LISTEN','-Fn'])).split('\n').map(l=>Number(/^n.*:(\d+)$/.exec(l)?.[1])).filter(Boolean))
// ---------- processes ----------
// Starts next to the command, inside the same walls, and only listens to the workbench. Two things need it: a program
// that detached itself from the group can only be told apart from the boss's own programs from in here (the walls let a
// signal through to nobody else), and when the workbench dies without a word its line goes dead and the group ends too.
// It first makes sure it can NOT reach the workbench: without walls it would never touch a single process.
// When it ends the others it leaves itself out, so that it can look once more.
const KEEPER=`( trap "" TERM HUP INT; exec 0<&3 1>&3 2>/dev/null 3>&-; me=
while read -r s p; do
 if kill -0 $PPID; then echo x; continue; fi
 [ $s = KILL ] && me=$(exec /bin/sh -c 'echo $PPID')
 o=; for i in $p; do [ "$i" = "$me" ] || kill -$s $i && o="$o $i"; done; echo "=$o"
done
kill -TERM -$$; /bin/sleep 2; kill -KILL -$$ ) &
exec 3>&-
[ -n "$2" ] && ulimit -u "$2" 2>/dev/null
exec /bin/bash -c "$1"`
// The keeper lives among the programs it watches, so one of them can kill it. Only then, and after a workbench that died,
// is the whole computer looked over from outside: the kernel tells for every process whether it may ask for one of our
// marks. Programs without walls may ask for anything, so whoever may also ask for the name nobody gets is not ours.
// These are other people's programs too, so: only processes on the list are looked at, never a number that might be
// given out next (a stranger born between two questions looked like ours); nobody is frozen; and a process is ended only
// when three answers in a row agree, twice, a moment apart. One that keeps changing its number may slip through. It is
// still behind its walls. Part of macOS: osascript only serves to call functions of the system library.
const NOBODY='studio.workshop.nobody',SWEEP=`ObjC.import('Foundation')
ObjC.bindFunction('sandbox_check',['int',['int','char *','int','char *','int','int','int','int','char *']])
ObjC.bindFunction('proc_listallpids',['int',['void *','int']]);ObjC.bindFunction('kill',['int',['int','int']]);ObjC.bindFunction('usleep',['int',['unsigned int']])
function run([wait,...names]){
 // 'a!b' means: may ask for a, but not for b. For so many milliseconds it only looks, and is done as soon as nobody is left.
 const marks=names.map(n=>n.split('!')),size=262144,buf=$.NSMutableData.dataWithLength(size),AB='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',val={};for(let i=0;i<64;i++)val[AB[i]]=i
 // The name is passed twice: the function takes it from the fourth place on one kind of processor, from the stack on the other.
 const may=(p,n)=>$.sandbox_check(p,'mach-lookup',0x40000002,n,0,0,0,0,n),ours=p=>p>1&&marks.some(([m,not])=>may(p,m)===0&&may(p,'${NOBODY}')===1&&!(not&&may(p,not)===0)&&may(p,m)===0)
 const pids=()=>{const n=$.proc_listallpids(buf.mutableBytes,size),s=ObjC.unwrap(buf.subdataWithRange($.NSMakeRange(0,Math.max(0,n)*4)).base64EncodedStringWithOptions(0)),b=[],out=[];for(let i=0;i+3<s.length;i+=4){const x=val[s[i]]<<18|val[s[i+1]]<<12|(val[s[i+2]]||0)<<6|(val[s[i+3]]||0);b.push(x>>16&255,x>>8&255,x&255)}for(let i=0;i<n;i++)out.push(b[i*4]|b[i*4+1]<<8|b[i*4+2]<<16|b[i*4+3]<<24);return out}
 const from=Date.now()+Number(wait),until=from+4000,ended=new Set();let before=[],now
 for(;;){
  now=pids().filter(ours);if(!now.length||Date.now()>until)break
  const look=Date.now()<from;if(!look)for(const p of now)if(before.includes(p)){$.kill(p,9);ended.add(p)}
  before=now;$.usleep(look?50000:5000)
 }
 return ended.size+' '+now.length
}`
const me=win?-1:process.getuid()
// E: on its way out (Mac). On a busy computer that takes a moment, and an 「ls」 was told it had left a program behind.
async function processes(){
 const t=await quiet('ps',['-axo','pid=,pgid=,uid=,stat='])
 return t.split('\n').map(l=>l.trim().split(/\s+/)).filter(x=>x.length>3).map(([pid,group,uid,stat])=>({pid:+pid,group:+group,uid:+uid,dead:stat[0]==='Z'||mac&&stat.includes('E')})).filter(r=>!r.dead&&r.pid>1)
}
const freeOn=p=>{try{const s=statfsSync(p);return s.bavail*s.bsize}catch{return Infinity}}
// id: which workbench this is, so that after a crash the next start finds what the last one left. room, ate: when
// less than `room` is free and `ate` of it went while a program ran, that program is stopped, before the workbench itself
// cannot save any more. It goes by the whole disk: whoever filled it, everything running in here gives way.
export function createBox({home,tools,hide=[],read=[],ports=()=>[],mode='auto',grace=2000,room=1024**3,ate=512*1024**2,id=home,log=null}){
 const running=new Set(),bwrap=['/usr/bin/bwrap','/usr/local/bin/bwrap'].find(p=>existsSync(p)),mark='studio.workshop.'+createHash('sha256').update(String(id)).digest('hex').slice(0,24),session=mark+'.'+randomBytes(8).toString('hex')
 let works=false,triedAt=-Infinity,most=0,next=null,last=Promise.resolve(),clock=null
 const shut=()=>uniq([home,...hide].flatMap(p=>[p,real(p)]))
 // What a command needs to read besides its folder: the shared tools and the program that runs this very workbench.
 const own=real(process.execPath),npm=join(dirname(dirname(own)),'lib','node_modules','npm'),base=()=>uniq([real(tools),own,...(existsSync(join(npm,'bin','npm-cli.js'))?[npm]:[]),...read.map(real)])
 const wrap=(walls,cwd,marks=[])=>{
  const w={write:walls.write.map(real),keep:(walls.keep||[]).map(real),read:uniq([...base(),...(walls.read||[]).map(real)]),hide:shut()}
  return mac?['/usr/bin/sandbox-exec','-p',sandboxProfile({...w,ports:ports(),marks})]:[bwrap,...bwrapArgs({...w,cwd})]
 }
 // Tried for real, because sandbox-exec is refused inside another sandbox. A failure is only remembered for a while.
 function isolated(){
  if(works)return true
  if(mode==='none'||!(mac||process.platform==='linux'&&bwrap)||Date.now()-triedAt<30000)return false
  triedAt=Date.now()
  try{const c=wrap({write:[]},'/');const r=spawnSync(c[0],[...c.slice(1),'/bin/sh','-c','ulimit -u; exit 7'],{timeout:8000,stdio:['ignore','pipe','ignore'],env:{},cwd:'/',encoding:'utf8'});works=r.status===7
   // A quarter of the programs this user may run stays free, so a runaway command does not lock him out of his own computer.
   most=Math.floor(Number(r.stdout)*.75)||0}catch{}
  if(!works)log?.warn('workshop-walls',{msg:'isolation is not available here'})
  return works
 }
 // Ends whatever still carries one of these marks and tells how many there were. Requests made while one is under way
 // share the next round.
 function sweep(m,wait=0){
  if(!mac)return Promise.resolve(0)
  if(!next){const marks=new Set(),round={marks,wait:0,job:last.then(async()=>{next=null;const v=/^(\d+) (\d+)\s*$/.exec(await quiet('osascript',['-l','JavaScript','-e',SWEEP,String(round.wait),...marks],round.wait+9000));if(!v||+v[2])log?.warn('workshop-sweep',{msg:v?'some programs would not end':'the check did not run'});return v?+v[1]:0})};next=round;last=round.job.catch(()=>0)}
  next.marks.add(m);next.wait=Math.max(next.wait,wait);return next.job.catch(()=>0)
 }
 const send=(p,sig)=>{try{win?p.exited||spawnSync('taskkill',['/pid',String(p.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:10000}):process.kill(-p.pid,sig)}catch{}}
 // Everything of this command that still runs: its group, and with walls also what left the group.
 async function rest(p,all=null){
  if(win)return {group:p.exited?0:1,far:[]}
  all||=await processes();const near=all.filter(r=>r.group===p.pid).map(r=>r.pid),group=near.length-(p.line&&!p.lost?1:0)
  let far=p.walls&&p.line?await p.ask('0',all.filter(r=>r.uid===me&&r.group!==p.pid&&r.pid!==process.pid).map(r=>r.pid)):[]
  // The system says yes for anybody who died a moment ago, before it asks the walls. Who still lives now was ours.
  if(far.length){const still=new Set((await processes()).map(r=>r.pid));far=far.filter(n=>still.has(n))}
  return {group:Math.max(0,group),near,far}
 }
 const end=p=>p.ending||=(async()=>{
  send(p,'SIGTERM');let r=await rest(p);if(r.far.length)await p.ask('TERM',r.far)
  for(const until=Date.now()+grace;(r.group||r.far.length)&&Date.now()<until;r=await rest(p))await nap(40)
  // One that keeps starting helpers has started another while we looked. So the keeper ends them all but itself and we
  // look again; after that there is nobody left who could start one.
  for(let i=0;i<20&&p.walls&&p.line&&!p.lost&&(r.group||r.far.length);i++){await p.ask('KILL',[...r.near,...r.far]);r=await rest(p)}
  // Without the keeper and without members the number could already belong to somebody else.
  if(r.group||p.line&&!p.lost)send(p,'SIGKILL')
  p.line?.destroy();if(p.lost&&p.mark)p.left+=await sweep(p.mark)
 })()
 function watch(){clock||=setInterval(()=>{if(!running.size){clearInterval(clock);clock=null;return}for(const p of running)if(p.walls&&!p.ending){const n=freeOn(p.cwd);if(n<room&&p.space-n>ate){p.full=true;p.stop()}}},1000);clock.unref()}
 // walls: {write,keep,read} or null for a command the boss allowed to run outside.
 function launch({command,cwd,env,walls=null,flow}){
  const keeper=mac||!win&&!walls,own=walls&&mac?mark+'.'+randomBytes(8).toString('hex'):'',wrapped=walls?wrap(walls,cwd,[mark,session,own]):[]
  const cmd=win?['powershell.exe','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command','[Console]::OutputEncoding=[Text.Encoding]::UTF8;'+command]:[...wrapped,'/bin/bash','-c',...(keeper?[KEEPER,'workshop',command,walls&&most?String(most):'']:[command])]
  const p={pid:0,walls,flow,cwd,mark:own,space:walls?freeOn(cwd):0,full:false,at:Date.now(),exited:false,lost:false,line:null,ending:null,left:0},began=Date.now()
  p.done=new Promise((ok,bad)=>{
   let kid;try{kid=spawn(cmd[0],cmd.slice(1),{cwd,env,detached:!win,windowsHide:true,stdio:['ignore','pipe','pipe',...(keeper?['pipe']:[])]})}catch(e){flow.end();return bad(Error('命令没能启动，稍等一下再试（'+(e.code||e.message)+'）'))}
   p.pid=kid.pid;running.add(p);if(walls)watch()
   const closed=new Promise(r=>kid.once('close',r)),over=(f,v)=>{running.delete(p);p.over=true;f(v)}
   kid.once('error',e=>{if(kid.pid)return;flow.end();over(bad,Error(e.code==='ENOENT'?'要用的文件夹或程序不在了，看看工作间还在不在':'命令没能启动，稍等一下再试（'+(e.code||e.message)+'）'))})
   kid.stdout.on('data',b=>flow.feed('out',b));kid.stderr.on('data',b=>flow.feed('err',b))
   if(keeper){
    const line=p.line=kid.stdio[3];let text='',waiting=null,queue=Promise.resolve()
    const lose=()=>{p.lost=true;waiting?.([])}
    line.on('error',lose);line.on('close',lose);line.on('data',b=>{text+=b;const i=text.indexOf('\n');if(i<0)return;const l=text.slice(0,i);text=text.slice(i+1);waiting?.(l[0]==='='?l.slice(1).trim().split(' ').filter(Boolean).map(Number):[])})
    // One question at a time; a keeper that was killed or does not answer means: nothing more to find out.
    p.ask=(sig,pids)=>queue=queue.then(()=>new Promise(r=>{
     if(p.lost||line.destroyed||!pids.length)return r([])
     // One that was frozen will not answer the next question either.
     const clock=setTimeout(()=>{p.lost=true;waiting?.([])},1500);waiting=v=>{clearTimeout(clock);waiting=null;r(v)}
     line.write(sig+' '+pids.join(' ')+'\n')
    }))
   }else p.ask=async()=>[]
   kid.once('exit',async(code,sig)=>{
    p.exited=true;const ms=Date.now()-began
    try{
     // The command is over, so whatever it left behind ends as well. Something that has to stay is a service.
     if(!p.ending){
      let r=await rest(p);if(r.group+r.far.length){await nap(40);r=await rest(p)}   // what is just closing down was not left behind
      p.left=r.group+r.far.length
      // The keeper has found what detached itself (r.far). If somebody killed or froze it (p.lost), end() looks from outside.
      if(p.left||p.lost){const before=p.left;await end(p);if(p.left>before)log?.warn('workshop-left',{n:p.left-before})}
      else{if(p.line)send(p,'SIGKILL');p.line?.destroy()}
     }else await p.ending
     await Promise.race([closed,nap(500)])
    }catch(e){log?.warn('workshop-end',{msg:String(e?.message||'').slice(0,160)})}
    kid.stdout.destroy();kid.stderr.destroy();flow.end()
    over(ok,{exit:sig?128+({SIGHUP:1,SIGINT:2,SIGQUIT:3,SIGILL:4,SIGTRAP:5,SIGABRT:6,SIGBUS:10,SIGFPE:8,SIGKILL:9,SIGSEGV:11,SIGPIPE:13,SIGALRM:14,SIGTERM:15}[sig]||0):code,ms,left:p.left})
   })
  })
  p.done.catch(()=>{})
  p.stop=async()=>{if(!p.over){if(p.pid)await end(p);await p.done.catch(()=>{})}}
  return p
 }
 return {isolated,launch,running,own,npm:existsSync(join(npm,'bin','npm-cli.js'))?npm:'',
  // What an earlier run of this workbench left when it died. Whatever this run has started meanwhile stays. The earlier
  // one may also just be closing (the boss quits and opens again): its programs get the time to stop that it gives them.
  purge:async()=>mac&&isolated()?sweep(mark+'!'+session,grace+500):0,
  settled:()=>last,async close(){await Promise.all([...running].map(p=>p.stop())).catch(()=>{});await last}}
}
// ---------- the surroundings of a command ----------
// Small stand-ins for system programs that insist on places outside the workshop.
const SSH=`#!/bin/sh
# ssh looks for its files in the real home folder, whatever HOME says. This one keeps to the workshop's own.
d="$HOME/.ssh"; [ -d "$d" ] || { mkdir -p "$d" && chmod 700 "$d"; }; [ -f "$d/config" ] || : > "$d/config"
case "$*" in *UserKnownHostsFile*) ;; *) set -- -o "UserKnownHostsFile=\\"$d/known_hosts\\"" "$@" ;; esac
case "$*" in *StrictHostKeyChecking*) ;; *) set -- -o StrictHostKeyChecking=accept-new "$@" ;; esac
for k in "$d/id_rsa" "$d/id_ecdsa" "$d/id_ed25519"; do [ -f "$k" ] && set -- -i "$k" "$@"; done
exec /usr/bin/ssh -F "$d/config" "$@"
`,COPY=name=>`#!/bin/sh
exec /usr/bin/${name} -S "$(dirname "$0")/ssh" "$@"
`,KEYGEN=`#!/bin/sh
# Without -f the key would go to the real home folder.
d="$HOME/.ssh"; [ -d "$d" ] || { mkdir -p "$d" && chmod 700 "$d"; }
t=ed25519; p=; for a in "$@"; do [ "$p" = -t ] && t=$a; p=$a; done
case " $* " in *" -f"*) ;; *" -R "*|*" -F "*|*" -H "*) set -- -f "$d/known_hosts" "$@" ;; *) set -- -f "$d/id_$t" "$@" ;; esac
exec /usr/bin/ssh-keygen "$@"
`,MKTEMP=`#!/bin/sh
# The system's mktemp ignores TMPDIR when it chooses the place itself.
o= n= d="\${TMPDIR:-/tmp}"
while getopts dqup:t: k 2>/dev/null; do case $k in t) n=$OPTARG ;; p) d=$OPTARG ;; d|q|u) o="$o -$k" ;; *) exec /usr/bin/mktemp "$@" ;; esac; done
[ -z "$n" ] && [ $# -ge $OPTIND ] && exec /usr/bin/mktemp "$@"
exec /usr/bin/mktemp $o "\${d%/}/\${n:-tmp}.XXXXXXXXXX"
`,DIFF=`#!/bin/sh
# The system's diff copies whatever comes through a pipe to /tmp. This one puts it into the workshop's own folder first.
t= n=0
for a in "$@"; do shift; n=$((n+1))
 if [ "$a" = - ] || [ -p "$a" ]; then [ -n "$t" ] || { t=$(/usr/bin/mktemp -d "\${TMPDIR%/}/diff.XXXXXXXXXX") || exit 2; trap 'rm -rf "$t"' EXIT; }; cat -- "$a" > "$t/$n"; a=$t/$n; fi
 set -- "$@" "$a"
done
[ -n "$t" ] || exec /usr/bin/diff "$@"
/usr/bin/diff "$@"
`
// Many servers open their door to the whole network when nobody names an address, and some cannot be told otherwise. A
// Node program that was not meant for other devices gets the address of this computer instead. This is a default and
// no wall: what still gets past it is found by trying (nearby).
const LOCAL=`'use strict'
const net=require('net'),listen=net.Server.prototype.listen
const near=h=>typeof h==='string'&&(h==='localhost'||h==='::1'||/^127\\./.test(h))?h:'127.0.0.1'
net.Server.prototype.listen=function(...a){
 const x=a[0]
 if(x&&typeof x==='object'){if(x.port!==undefined&&x.port!==null&&!x.path){const host=near(x.host);a[0]=Object.assign({},x,{host},host==='127.0.0.1'?{ipv6Only:false}:{})}}
 else if(typeof x!=='string'||/^\\s*\\d+\\s*$/.test(x)){
  if(typeof x==='function'||!a.length)a.unshift(0);else if(x===undefined||x===null)a[0]=0
  if(a[1]===undefined||a[1]===null||typeof a[1]==='string')a[1]=near(a[1]);else a.splice(1,0,'127.0.0.1')
 }
 return listen.apply(this,a)
}
`
export function stage(tools,box){
 mkdirSync(tools,{recursive:true,mode:0o755});tools=real(tools)
 const bin=join(tools,'.bin'),own=join(tools,'.own');for(const d of [bin,own])mkdirSync(d,{recursive:true,mode:0o755})
 const put=(file,make)=>{const tmp=file+'.'+randomBytes(5).toString('hex');try{make(tmp);renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}}
 const text=(name,t,mode=0o755)=>{const f=join(bin,name);let old='';try{old=readFileSync(f,'utf8')}catch{}if(old!==t)put(f,tmp=>writeFileSync(tmp,t,{mode,flag:'wx'}));return f}
 const local=text('local.cjs',LOCAL,0o644)
 const link=(name,to)=>{const f=join(own,name);let old='';try{old=readlinkSync(f)}catch{}if(old!==to)put(f,tmp=>symlinkSync(to,tmp))}
 if(!win){text('ssh',SSH);text('scp',COPY('scp'));text('sftp',COPY('sftp'));text('ssh-keygen',KEYGEN);if(mac){text('mktemp',MKTEMP);text('diff',DIFF)}link('node',box.own);if(box.npm){link('npm',join(box.npm,'bin','npm-cli.js'));link('npx',join(box.npm,'bin','npx-cli.js'))}}
 return {bin,own,local}
}
// The command line tools of macOS. The programs in /usr/bin only look these up, slowly and with a cache elsewhere.
const developer=()=>{
 if(!mac)return null
 let dir='';try{dir=readlinkSync('/var/db/xcode_select_link')}catch{}
 for(const d of uniq([dir,'/Library/Developer/CommandLineTools','/Applications/Xcode.app/Contents/Developer'].filter(Boolean)))if(existsSync(join(d,'usr','bin','git'))){
  const sdk=[join(d,'SDKs/MacOSX.sdk'),join(d,'Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk')].find(p=>existsSync(p))
  return {dir:d,bins:[join(d,'usr/bin'),join(d,'Toolchains/XcodeDefault.xctoolchain/usr/bin')].filter(p=>existsSync(p)),sdk}
 }
 return null
}
export const systemBins=()=>win?(process.env.PATH||'').split(';'):[...(developer()?.bins||[]),'/usr/bin','/bin','/usr/sbin','/sbin',...['/opt/homebrew/bin','/usr/local/bin'].filter(p=>existsSync(p))]
export const hasDeveloper=()=>!mac||!!developer()
// Built from scratch: nothing of the workbench's own environment gets in, and nobody is asked a question.
// port: of a program that keeps running; lan: other devices are meant to open it.
export function environment({dir,home,tools,shims,bins=[],secrets={},outside=false,port=0,lan=false}){
 const user=(()=>{try{return userInfo().username}catch{return 'user'}})(),dev=developer(),h=outside?home:join(dir,'.home'),tmp=outside?real(tmpdir()):join(dir,'.tmp')
 const path=outside?[...bins,...systemBins(),'/Applications/Docker.app/Contents/Resources/bin',shims?.own]:[...(win?[]:[shims?.bin]),...bins,...['.local/bin','.npm-global/bin','.pnpm','.cargo/bin','go/bin'].map(p=>join(h,p)),...systemBins(),shims?.own]
 const env={HOME:h,USER:user,LOGNAME:user,SHELL:'/bin/bash',TMPDIR:tmp+sep,PATH:path.filter(Boolean).join(win?';':':'),LANG:'en_US.UTF-8',TERM:'dumb',NO_COLOR:'1',CI:'true',
  DEBIAN_FRONTEND:'noninteractive',BROWSER:'none',PAGER:'cat',GIT_PAGER:'cat',EDITOR:'true',GIT_EDITOR:'true',GIT_TERMINAL_PROMPT:'0',DO_NOT_TRACK:'1',NEXT_TELEMETRY_DISABLED:'1',COREPACK_ENABLE_DOWNLOAD_PROMPT:'0',PYTHONUNBUFFERED:'1',PYTHONIOENCODING:'utf-8',
  PIP_NO_INPUT:'1',PIP_DISABLE_PIP_VERSION_CHECK:'1',PIP_PROGRESS_BAR:'off',npm_config_yes:'true',npm_config_fund:'false',npm_config_audit:'false',npm_config_update_notifier:'false',npm_config_progress:'false',UV_NO_PROGRESS:'1',
  ...(dev?.sdk?{SDKROOT:dev.sdk,DEVELOPER_DIR:dev.dir}:{}),
  // Outside, git would start whatever the repository in the workshop names as its helper. He only read "git status".
  ...(outside?{GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:'core.fsmonitor',GIT_CONFIG_VALUE_0:'false',GIT_CONFIG_KEY_1:'core.hooksPath',GIT_CONFIG_VALUE_1:win?'NUL':'/dev/null'}:{}),
  // Programs that ask the account instead of HOME, and caches that would land next to it.
  ...(outside?{}:{GIT_CONFIG_NOSYSTEM:'1',GIT_CEILING_DIRECTORIES:dirname(dir),TMPPREFIX:join(tmp,'zsh'),CFFIXED_USER_HOME:h,CLANG_MODULE_CACHE_PATH:join(h,'.cache/clang'),MAVEN_OPTS:'-Duser.home='+h,GRADLE_USER_HOME:join(h,'.gradle'),npm_config_prefix:join(h,'.npm-global'),PNPM_HOME:join(h,'.pnpm'),XDG_CACHE_HOME:join(h,'.cache'),XDG_CONFIG_HOME:join(h,'.config'),XDG_DATA_HOME:join(h,'.local/share'),XDG_STATE_HOME:join(h,'.local/state'),UV_PYTHON_INSTALL_DIR:join(h,'.python'),UV_CACHE_DIR:join(h,'.cache/uv')}),
  // The system's own way to be told about changed files would also name what lies in the boss's home folder, so it is shut.
  // Development servers (vite, nodemon, webpack) look for changes themselves instead.
  ...(!outside&&mac?{CHOKIDAR_USEPOLLING:'1',CHOKIDAR_INTERVAL:'1000',WATCHPACK_POLLING:'1000'}:{}),
  ...(port?{PORT:String(port),HOST:lan?'0.0.0.0':'127.0.0.1'}:{}),
  ...(port&&!lan&&shims?.local?{NODE_OPTIONS:'--require "'+shims.local.replace(/["\\]/g,'\\$&')+'"'}:{})}
 if(win)for(const k of ['SystemRoot','SystemDrive','ComSpec','PATHEXT','ProgramFiles','ProgramData','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE'])if(process.env[k])env[k]=process.env[k]
 if(win)Object.assign(env,{USERPROFILE:h,APPDATA:join(h,'AppData','Roaming'),LOCALAPPDATA:join(h,'AppData','Local'),TEMP:tmp,TMP:tmp})
 return {...env,...secrets}
}
// Can the other devices in the shop open it? Tried for real, because what a program says about its own address is often
// wrong. The address of this computer in its network, or '' when nothing answers there.
export const lanAddress=()=>Object.values(networkInterfaces()).flat().find(a=>a&&a.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address||''
export function nearby(port){
 const host=lanAddress();if(!port||!host)return Promise.resolve('')
 return new Promise(ok=>{const s=connect({host,port}),end=v=>{s.destroy();ok(v?'http://'+host+':'+port:'')};s.setTimeout(600,()=>end(false));s.once('connect',()=>end(true));s.once('error',()=>end(false))})
}
// Does an address on this computer answer the way it is written? With https only a finished handshake counts, whoever
// signed the certificate.
export function opens(href){
 let u;try{u=new URL(href)}catch{return Promise.resolve(false)}
 const tls=u.protocol==='https:',to={host:u.hostname.replace(/^\[|\]$/g,''),port:Number(u.port)||(tls?443:80)}
 return new Promise(ok=>{const s=tls?secure({...to,rejectUnauthorized:false}):connect(to),end=v=>{s.destroy();ok(v)};s.setTimeout(1500,()=>end(false));s.once(tls?'secureConnect':'connect',()=>end(true));s.once('error',()=>end(false))})
}
const TAKEN=/^(DYLD_|LD_|BASH_|npm_config_)|^(ENV|IFS|PS4|SHELLOPTS|NODE_OPTIONS|PYTHONPATH|PYTHONSTARTUP|PERL5OPT|RUBYOPT|GIT_CONFIG_\w+|WORKBENCH_(?:URL|KEY))$/i
// A key may not replace a setting the walls or the clean-up rely on.
export const reserved=name=>TAKEN.test(name)||Object.hasOwn(environment({dir:'/x',home:'/x',tools:'/x',port:1}),name)
export {quiet}
