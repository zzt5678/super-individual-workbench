// Portable toolchains for workshops: node, uv (and python through it), pnpm, yarn. Shared by all workshops, installed
// into <tools>/, never needing an administrator. Only the addresses below are ever asked. Nothing is unpacked before
// its checksum is right, and it is unpacked behind the walls (workshop-box.mjs) into a new folder that is moved into
// place at the end, so a half finished one is never used.
import {createHash,randomBytes} from 'node:crypto'
import {copyFileSync,createWriteStream,existsSync,linkSync,lstatSync,mkdirSync,readFileSync,readdirSync,readlinkSync,renameSync,rmSync,symlinkSync,writeFileSync,chmodSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {environment,createFlow,real,within} from './workshop-box.mjs'
const NODE=['https://nodejs.org/dist/','https://npmmirror.com/mirrors/node/'],NPM=['https://registry.npmjs.org/','https://registry.npmmirror.com/'],UV='https://github.com/astral-sh/uv/releases/'
// uv checks python itself against the checksums it was built with, so the mirror cannot change what arrives.
const PYTHONS='https://registry.npmmirror.com/-/binary/python-build-standalone'
const HOSTS=/^(nodejs\.org|github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|registry\.npmjs\.org|([a-z]+\.)?npmmirror\.com)$/
const LABEL={'nodejs.org':'nodejs.org','github.com':'GitHub','registry.npmjs.org':'npmjs.org','npmmirror.com':'国内镜像 npmmirror.com','registry.npmmirror.com':'国内镜像 npmmirror.com'}
export const TOOLS=['node','uv','python','pnpm','yarn'],SAY={node:'Node',uv:'uv',python:'Python',pnpm:'pnpm',yarn:'Yarn'}
const ALIAS={npm:'node',npx:'node',nodejs:'node',python3:'python',py:'python'}
const osName={darwin:'darwin',linux:'linux',win32:'win'}[process.platform],cpu={arm64:'arm64',x64:'x64'}[process.arch]
const cn=t=>/^[\u4e00-\u9fff「]/.test(t)
class Unreachable extends Error{}
export function createKit({tools,box,shims,fetch:f=globalThis.fetch,home,limits={},log=null}){
 const L={idle:30000,small:20000,bytes:400*1024*1024,slow:60*1024,...limits},busy=new Map(),plat=osName+'-'+cpu
 // Follows redirects itself, so that no address outside the list is ever asked.
 async function open(url,{signal,peek=false}={}){
  for(let i=0;i<6;i++){
   const u=new URL(url);if(u.protocol!=='https:'||!HOSTS.test(u.host))throw Error('下载地址转去了不认识的网站（'+u.hostname+'），已经停下')
   const stop=new AbortController(),clock=setTimeout(()=>stop.abort(),L.small),all=signal?AbortSignal.any([signal,stop.signal]):stop.signal
   let r;try{r=await f(u.href,{redirect:'manual',signal:all})}catch(e){if(signal?.aborted)throw Error('已停止');if(cn(String(e?.message||'')))throw e;throw new Unreachable(u.hostname)}finally{clearTimeout(clock)}
   if(r.status>=300&&r.status<400&&r.headers.get('location')){const to=new URL(r.headers.get('location'),u).href;await r.body?.cancel?.().catch(()=>{});if(peek)return {to};url=to;continue}
   if(r.status===404){await r.body?.cancel?.().catch(()=>{});const e=Error('没有这个版本，换一个版本号，或者不写版本');e.missing=true;throw e}
   if(!r.ok){await r.body?.cancel?.().catch(()=>{});throw new Unreachable(u.hostname)}
   return r
  }
  throw new Unreachable(new URL(url).hostname)
 }
 const small=async(url,o={})=>{
  const r=await open(url,o),parts=[];let n=0
  try{for await(const b of r.body){n+=b.length;if(n>60*1024*1024)throw Error('下载到的清单太大，不对劲，已经停下');parts.push(b)}}catch(e){if(o.signal?.aborted)throw Error('已停止');if(cn(e.message))throw e;throw new Unreachable(new URL(url).hostname)}
  return Buffer.concat(parts.map(b=>Buffer.from(b))).toString('utf8')
 }
 // The first address that answers. `slow` lets a crawling official site lose against the mirror as well.
 async function first(list,get){
  let last
  for(const [i,x] of list.entries())try{return {from:x,value:await get(x,i<list.length-1)}}catch(e){if(!(e instanceof Unreachable))throw e;last=e;log?.info('workshop-source',{host:e.message})}
  throw last
 }
 // To disk with both checksums on the way; gives up when nothing arrives any more.
 async function save(url,file,{signal,say,slow}){
  const r=await open(url,{signal}),total=Number(r.headers.get('content-length'))||0,a=createHash('sha256'),b=createHash('sha512'),out=createWriteStream(file,{flags:'wx',mode:0o600}),host=new URL(url).hostname
  let n=0,told=0,failed=null,wake=null;const began=Date.now();for(const x of ['error','drain'])out.on(x,e=>{if(e)failed=e;wake?.()})
  const it=r.body[Symbol.asyncIterator]()
  try{
   for(;;){
    let clock;const v=await Promise.race([it.next(),new Promise((_,bad)=>clock=setTimeout(()=>bad(new Unreachable(host)),L.idle))]).finally(()=>clearTimeout(clock))
    if(signal?.aborted)throw Error('已停止');if(failed)throw failed;if(v.done)break
    const buf=Buffer.from(v.value);n+=buf.length;if(n>L.bytes)throw Error('下载的文件太大，不对劲，已经停下')
    a.update(buf);b.update(buf);if(!out.write(buf)&&!failed)await new Promise(k=>wake=k)
    const ms=Date.now()-began;if(slow&&ms>20000&&n/ms*1000<L.slow)throw new Unreachable(host)
    if(ms-told>1000){told=ms;say('已下载 '+(n/1048576).toFixed(1)+' MB'+(total?'，共 '+(total/1048576).toFixed(1)+' MB':'')+'\n')}
   }
   if(total&&n!==total)throw new Unreachable(host)
   await new Promise((ok,bad)=>{out.once('error',bad);out.end(ok)})
   return {sha256:a.digest('hex'),sha512:b.digest('base64'),bytes:n}
  }catch(e){
   await it.return?.().catch?.(()=>{});out.destroy();rmSync(file,{force:true})
   if(signal?.aborted)throw Error('已停止');if(e.code==='ENOSPC')throw Error('磁盘空间不够，清理一些空间再试');if(e instanceof Unreachable||cn(String(e.message)))throw e;throw new Unreachable(host)
  }
 }
 // One program behind the walls that may write to `write` only.
 async function inside({command,write,env={},signal,say=()=>{},seconds=600,bins=[]}){
  const flow=createFlow({onText:say}),dir=write[0],walls=box.isolated()?{write}:null
  mkdirSync(join(dir,'.tmp'),{recursive:true})
  const p=box.launch({command,cwd:real(dir),env:{...environment({dir:real(dir),home,tools,shims:shims(),bins}),...env},walls,flow}),stop=()=>p.stop(),clock=setTimeout(stop,seconds*1000)
  if(signal?.aborted)stop();signal?.addEventListener('abort',stop,{once:true})
  try{const r=await p.done;await p.stop();if(signal?.aborted)throw Error('已停止');return {...r,out:flow.text()}}finally{clearTimeout(clock);signal?.removeEventListener('abort',stop)}
 }
 const sh=s=>"'"+s.replace(/'/g,"'\\''")+"'"
 const fresh=()=>{const d=join(tools,'.new-'+randomBytes(6).toString('hex'));mkdirSync(d,{mode:0o700});return d}
 // Whatever a crash left half finished.
 function tidy(){try{for(const n of readdirSync(tools))if(/^\.new-[a-f0-9]{12}$/.test(n)&&![...busy.values()].length)rmSync(join(tools,n),{recursive:true,force:true})}catch{}}
 const version=v=>/^\d+(\.\d+){0,2}$/.test(v)?v:''
 // 「22」「v22.11.0」「>=18」「^20.1」: a range means the newest of its first number.
 function want(v){
  const t=String(v||'').trim().toLowerCase();if(!t||['latest','lts','lts/*','stable','最新'].includes(t))return ''
  const m=/^([\^~>=]*)\s*v?(\d+(?:\.\d+){0,2})(\.x|\.\*)?$/.exec(t);if(!m)throw Error('版本要写成 22 或者 22.11.0 这样')
  return m[1]&&m[1]!=='='?m[2].split('.')[0]:m[2]
 }
 const fits=(have,ask)=>have===ask||have.startsWith(ask+'.')
 const newer=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if((x[i]||0)!==(y[i]||0))return (y[i]||0)-(x[i]||0);return 0}
 // What is already on this computer, newest first.
 function installed(tool){
  const out=[]
  try{
   if(tool==='python')for(const n of readdirSync(join(tools,'python'))){const m=/^cpython-(\d+\.\d+\.\d+)-/.exec(n);if(m&&existsSync(join(tools,'python',n,'bin','python3')))out.push({tool,version:m[1],path:'python/'+n,bin:'bin'})}
   else for(const n of readdirSync(tools)){const m=new RegExp('^'+tool+'-(\\d+\\.\\d+\\.\\d+)$').exec(n);if(!m)continue;const bin=['.bin','bin'].find(d=>existsSync(join(tools,n,d)))||'';out.push({tool,version:m[1],path:n,bin})}
  }catch{}
  return out.sort((a,b)=>newer(a.version,b.version))
 }
 // We write next to what came out of the archive, and not behind walls. A link in it that leads elsewhere would take us
 // along, so an archive with one is not used at all, right checksum or not.
 function sealed(root){
  const bad=()=>{throw Error('下载的文件里有通向别处的链接，不对劲，没有使用')},top=real(root);let n=0
  if(!lstatSync(root).isDirectory())bad()
  const walk=d=>{for(const e of readdirSync(d,{withFileTypes:true})){
   if(++n>200000)bad();const p=join(d,e.name)
   if(e.isDirectory())walk(p);else if(e.isSymbolicLink()){if(!within(top,resolve(d,readlinkSync(p)))||!within(top,real(p)))bad()}else if(!e.isFile())bad()
  }}
  walk(top)
 }
 // Unpacks, tries it once, moves it into place.
 async function place({tool,ver,archive,check,run,bin='bin',signal,from,arrange=()=>{},bins=[]}){
  const dir=join(archive,'..'),open=join(dir,'open'),name=tool+'-'+ver,to=join(tools,name);mkdirSync(open)
  const x=await inside({command:'tar -xf '+sh(real(archive))+' -C '+sh(real(open)),write:[dir],signal})
  if(x.exit)throw Error('下载的文件打不开，再试一次；还不行就换一个版本')
  const top=readdirSync(open).filter(n=>!n.startsWith('.')),root=top.length===1&&!/\.exe$/.test(top[0])?join(open,top[0]):open
  sealed(root);arrange(root)
  if(run){const t=await inside({command:sh(join(real(root),run))+' '+check,write:[dir],signal,seconds:60,bins:[join(real(root),bin),...bins]}),got=/(\d+\.\d+\.\d+)/.exec(t.out)?.[1];if(t.exit||got!==ver)throw Error(SAY[tool]+' '+ver+' 在这台电脑上用不起来，换一个版本试试')}
  // Once more: the program has run in there meanwhile.
  sealed(root);rmSync(join(root,'.source.json'),{recursive:true,force:true});writeFileSync(join(root,'.source.json'),JSON.stringify({tool,version:ver,from}),{flag:'wx'})
  try{renameSync(root,to)}catch(e){if(!existsSync(to))throw e}
  return {tool,version:ver,path:name,bin:existsSync(join(to,bin))?bin:'',from}
 }
 const match=(sum,ok,what)=>{if(!ok||sum!==ok)throw Error(what+' 下载下来和官方的校验对不上，没有使用。换个网络再试一次')}
 const lost=(e,text)=>{throw e instanceof Unreachable?Error(text):e}
 // ---------- each tool ----------
 async function node({version:v,signal,say}){
  const ask=want(v)
  if(ask.split('.').length===3){const have=installed('node').find(x=>x.version===ask);if(have)return have}
  const key=osName==='darwin'?'osx-'+cpu+'-tar':osName==='win'?'win-'+cpu+'-zip':'linux-'+cpu
  let list;try{list=await first(NODE,async b=>JSON.parse(await small(b+'index.json',{signal})))}catch(e){
   const have=installed('node').find(x=>!ask||fits(x.version,ask));if(have&&e instanceof Unreachable)return have
   lost(e,'连不上下载 Node 的网站，nodejs.org 和国内镜像都试过了。检查网络后再试一次')
  }
  const hit=(Array.isArray(list.value)?list.value:[]).filter(x=>/^v\d+\.\d+\.\d+$/.test(x?.version)&&x.files?.includes(key)&&(ask?fits(x.version.slice(1),ask):x.lts)).map(x=>x.version.slice(1)).sort(newer)[0]
  if(!hit)throw Object.assign(Error('没有能在这台电脑上用的 Node '+(ask||'稳定版')+'，换一个版本'),{missing:true})
  const have=installed('node').find(x=>x.version===hit);if(have)return have
  const file='node-v'+hit+'-'+osName+'-'+cpu+(osName==='win'?'.zip':'.tar.gz'),dir=fresh()
  try{
   say('正在下载 Node '+hit+'\n')
   const sums=await first(NODE,b=>small(b+'v'+hit+'/SHASUMS256.txt',{signal})),ok=sums.value.split('\n').map(l=>l.trim().split(/\s+/)).find(x=>x[1]===file)?.[0]
   // When the official site did not answer just now, waiting for it again only costs time.
   const got=await first(list.from===NODE[0]?NODE:[...NODE].reverse(),(b,more)=>save(b+'v'+hit+'/'+file,join(dir,'a.pack'),{signal,say,slow:more&&b===NODE[0]}))
   match(got.value.sha256,/^[a-f0-9]{64}$/.test(ok||'')?ok:'','Node '+hit)
   const at=new URL(got.from).hostname,by=new URL(sums.from).hostname
   return await place({tool:'node',ver:hit,archive:join(dir,'a.pack'),run:osName==='win'?'node.exe':'bin/node',check:'--version',signal,from:LABEL[at]+(at===by?'':'，按 '+LABEL[by]+' 的校验核对过')})
  }catch(e){lost(e,'Node 没有下载完，网络断了或者太慢。再试一次')}finally{rmSync(dir,{recursive:true,force:true})}
 }
 async function uv({version:v,signal,say}){
  const ask=want(v),have=installed('uv');if(ask){const x=have.find(x=>fits(x.version,ask));if(x)return x;if(ask.split('.').length<3)throw Error('uv 的版本要写全，比如 0.9.18，或者不写版本')}
  const triple={'darwin-arm64':'aarch64-apple-darwin.tar.gz','darwin-x64':'x86_64-apple-darwin.tar.gz','linux-x64':'x86_64-unknown-linux-gnu.tar.gz','linux-arm64':'aarch64-unknown-linux-gnu.tar.gz','win-x64':'x86_64-pc-windows-msvc.zip','win-arm64':'aarch64-pc-windows-msvc.zip'}[plat]
  if(!triple)throw Error('uv 没有这种电脑能用的版本，用电脑自带的 python3')
  let ver=ask
  try{
   if(!ver){const r=await open(UV+'latest',{signal,peek:true});ver=version(/\/tag\/v?(\d+\.\d+\.\d+)$/.exec(r.to||'')?.[1]||'');if(!ver)throw new Unreachable('github.com')}
  }catch(e){if(e instanceof Unreachable&&have[0])return have[0];lost(e,'连不上 GitHub，uv 下载不了。检查网络后再试，或者先用电脑自带的 python3')}
  const old=have.find(x=>x.version===ver);if(old)return old
  const url=UV+'download/'+ver+'/uv-'+triple,dir=fresh()
  try{
   say('正在下载 uv '+ver+'\n')
   const ok=/^([a-f0-9]{64})\b/.exec((await small(url+'.sha256',{signal})).trim())?.[1],got=await save(url,join(dir,'a.pack'),{signal,say})
   match(got.sha256,ok,'uv '+ver)
   return await place({tool:'uv',ver,archive:join(dir,'a.pack'),run:osName==='win'?'uv.exe':'uv',check:'--version',bin:'',signal,from:LABEL['github.com']})
  }catch(e){lost(e,'uv 没有下载完，网络断了或者太慢。再试一次，或者先用电脑自带的 python3')}finally{rmSync(dir,{recursive:true,force:true})}
 }
 async function python({version:v,signal,say}){
  const ask=want(v)||'3.12',old=installed('python').find(x=>fits(x.version,ask));if(old)return old
  const u=installed('uv')[0]||await uv({signal,say}),to=join(tools,'python'),dir=fresh();mkdirSync(to,{recursive:true})
  try{
   say('正在安装 Python '+ask+'\n');let r
   for(const mirror of ['',PYTHONS]){
    r=await inside({command:sh(join(real(tools),u.path,osName==='win'?'uv.exe':'uv'))+' python install --no-bin '+ask,write:[dir,to],env:{UV_PYTHON_INSTALL_DIR:real(to),UV_PYTHON_PREFERENCE:'only-managed',...(mirror?{UV_PYTHON_INSTALL_MIRROR:mirror}:{})},signal,say,seconds:1200})
    const x=installed('python').find(x=>fits(x.version,ask));if(!r.exit&&x)return {...x,from:'uv'+(mirror?'，'+LABEL['npmmirror.com']:'')}
   }
   throw Error('Python '+ask+' 没有装上，多半是网络不通。检查网络后再试，或者先用电脑自带的 python3')
  }finally{rmSync(dir,{recursive:true,force:true})}
 }
 const packer=tool=>async({version:v,signal,say,hasNode})=>{
  if(!hasNode)throw Error('要先装 node，再装 '+SAY[tool])
  const ask=want(v),have=installed(tool);if(ask){const x=have.find(x=>fits(x.version,ask));if(x)return x}
  const tag=!ask?'latest':ask.split('.').length===3?ask:'latest-'+ask.split('.')[0]
  let info;try{info=await first(NPM,async b=>JSON.parse(await small(b+tool+'/'+tag,{signal})))}catch(e){if(e instanceof Unreachable&&have[0]&&!ask)return have[0];lost(e,'连不上下载 '+SAY[tool]+' 的网站，npmjs.org 和国内镜像都试过了。检查网络后再试一次')}
  const ver=version(String(info.value?.version||'')),sum=/sha512-([A-Za-z0-9+/=]{88})/.exec(info.value?.dist?.integrity||'')?.[1]
  if(!ver||ver.split('.').length!==3||ask&&!fits(ver,ask))throw Error('没有找到 '+SAY[tool]+' '+(ask||'')+'，写完整的版本号再试')
  const old=have.find(x=>x.version===ver);if(old)return old
  const dir=fresh(),near=info.from===NPM[0]?NPM:[...NPM].reverse()
  try{
   say('正在下载 '+SAY[tool]+' '+ver+'\n')
   const got=await first(near,b=>save(b+tool+'/-/'+tool+'-'+ver+'.tgz',join(dir,'a.pack'),{signal,say}))
   match(got.value.sha512,sum,SAY[tool]+' '+ver)
   // Since version 12 the package only holds stand-ins. The program is in a package of its own for each kind of computer, and
   // the stand-ins would fetch it on first use, into a folder that no workshop may write.
   const part='@pnpm/exe.'+(osName==='win'?'win32':osName)+'-'+cpu,core=osName==='win'?'pnpm.exe':'pnpm';let heart=''
   if(info.value.optionalDependencies?.[part]===ver){
    const meta=(await first(near,async b=>JSON.parse(await small(b+part+'/'+ver,{signal})))).value,body=await first(near,b=>save(b+part+'/-/'+part.split('/')[1]+'-'+ver+'.tgz',join(dir,'b.pack'),{signal,say}))
    match(body.value.sha512,/sha512-([A-Za-z0-9+/=]{88})/.exec(meta?.dist?.integrity||'')?.[1],SAY[tool]+' '+ver);const to=join(dir,'part');mkdirSync(to)
    const x=await inside({command:'tar -xf '+sh(real(join(dir,'b.pack')))+' -C '+sh(real(to)),write:[dir],signal});if(x.exit)throw Error('下载的文件打不开，再试一次；还不行就换一个版本')
    sealed(to);heart=join(to,'package',core);if(!existsSync(heart)||!lstatSync(heart).isFile())throw Error(SAY[tool]+' '+ver+' 里没有能用的程序，换一个版本')
   }
   const nodes=installed('node').slice(0,1).map(x=>join(real(tools),x.path,x.bin||''))
   return await place({tool,ver,archive:join(dir,'a.pack'),bin:'.bin',signal,from:LABEL[new URL(got.from).hostname],run:join('.bin',tool+(osName==='win'?'.cmd':'')),check:'--version',bins:nodes,arrange(root){
    // The package says which file is which program; a link to it is all that installing means here.
    const own=JSON.parse(readFileSync(join(root,'package.json'),'utf8')),bins=typeof own.bin==='string'?{[tool]:own.bin}:own.bin||{};rmSync(join(root,'.bin'),{recursive:true,force:true});mkdirSync(join(root,'.bin'))
    for(const [n,p] of Object.entries(bins)){const rel=String(p).replace(/^\.\//,'');if(!/^[a-z]+$/.test(n)||!/^[\w./-]+$/.test(rel)||rel.includes('..')||!existsSync(join(root,rel))||!lstatSync(join(root,rel)).isFile())continue
     if(heart){const at=join(root,osName==='win'?n+'.exe':rel);rmSync(at,{force:true});try{linkSync(heart,at)}catch{copyFileSync(heart,at)};if(osName==='win'){writeFileSync(join(root,'.bin',n+'.cmd'),'@"%~dp0..\\'+n+'.exe" %*\r\n');continue}}
     if(osName==='win')writeFileSync(join(root,'.bin',n+'.cmd'),'@node "%~dp0..\\'+rel.replaceAll('/','\\')+'" %*\r\n');else{chmodSync(join(root,rel),0o755);symlinkSync('../'+rel,join(root,'.bin',n))}}
    if(!readdirSync(join(root,'.bin')).length)throw Error(SAY[tool]+' '+ver+' 里没有能用的程序，换一个版本')
   }})
  }catch(e){lost(e,SAY[tool]+' 没有下载完，网络断了或者太慢。再试一次')}finally{rmSync(dir,{recursive:true,force:true})}
 }
 const make={node,uv,python,pnpm:packer('pnpm'),yarn:packer('yarn')}
 const known=t=>{const v=String(t||'').trim().toLowerCase(),x=ALIAS[v]||v;if(!TOOLS.includes(x))throw Error('现成能装的只有 '+TOOLS.join('、')+'。别的东西找它自己的免安装版本，下载到工作间里用');return x}
 // Two workshops that want the same thing at the same time wait for one download.
 async function provide({tool,version:v='',signal,onOutput=()=>{},hasNode=true}){
  if(!osName||!cpu)throw Error('这种电脑上没有现成的运行环境可以装，用电脑自带的')
  tool=known(tool);mkdirSync(tools,{recursive:true,mode:0o755});want(v)
  while(busy.has(tool))await busy.get(tool).catch(()=>{})
  if(signal?.aborted)throw Error('已停止')
  const job=(async()=>{const r=await make[tool]({version:v,signal,say:onOutput,hasNode});return {...r,from:r.from||'这台电脑上已经有了'}})()
  busy.set(tool,job);try{return await job}finally{busy.delete(tool)}
 }
 return {provide,installed,tidy,known}
}
