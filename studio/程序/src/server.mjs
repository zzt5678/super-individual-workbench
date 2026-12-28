import {attachWindow} from './desk/window.mjs'
// Owner server. Routes are declared in one table (see docs/ops-api.md); identities and scopes live
// in access.mjs; every write goes through store.mjs and is journaled.
import {createReceiver} from './receipt-host.mjs'
import {service} from './practice-api.mjs'
import {openStore,SPACES} from './store.mjs'
import {createAccess,installKey,SESSION_COOKIE,DEVICE_COOKIE,SESSION_DAYS,DEVICE_DAYS,deviceName} from './access.mjs'
import {beforeUpgrade,settled,createBackups} from './backup.mjs'
import {createLogger} from './logger.mjs'
import {defaultDataDir,legacyDirs,migrateLegacy,migrationInfo,migrationFailed,bringEarlier,diskTrouble,rescue,rescued,soundRecords} from './datadir.mjs'
import {sweep,inUse} from './attachments.mjs'
import {auditDatabase} from './verify.mjs'
import {archive} from './resources.mjs'
import {router,respond,readJSON,readBody,saveBody,cookies,cookie,etagOf,fail,privateAddress,loopback} from './http.mjs'
import {Dispatch} from './dispatch.mjs'
import {createServer} from 'node:http'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync,readdirSync,statSync,rmSync,existsSync,createReadStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {networkInterfaces,homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {today,ensure,byId,clean,instructions,onInboxTrouble} from './domain.mjs'
import {callProvider} from './transport.mjs'
import {register as registerAI} from './ai.mjs'
import {registerGateway} from './gateway.mjs'
import {registerSkillSync} from './skill-sync.mjs'
import {registerChatImport} from './chat-import.mjs'
import {createQueue,registerQueue} from './queue.mjs'
import {createWatch,registerWatch,WATCH_EVERY} from './watch.mjs'
import {iconPNG,manifest,scriptHashes,pageCSP,sha256Source,hexRGB} from './pwa.mjs'
import {Delta} from './delta.mjs'
import {uploadProblem,UPLOAD,collectOutputs} from './attachments.mjs'
import {accentReadable} from './form-core.mjs'
import {createBrain} from './brain/api.mjs'
export const VERSION='2.0'
const root=fileURLToPath(new URL('../',import.meta.url))
const maxBlob=UPLOAD.maxBytes
// API answers and pages without scripts: nothing may run (SRV-12). Pages with scripts get their own hash policy.
const CSP="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
const pairCSP=()=>pageCSP([sha256Source(pairScript)],{served:true})
// The firm's name, mark and main colour (VIS-10), kept on the server so every device sees the same.
export function brandInput(v){
 ensure(v&&typeof v==='object'&&!Array.isArray(v),'请求内容格式不对')
 const name=typeof v.name==='string'?v.name.replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,40):''
 const logo=typeof v.logo==='string'?v.logo:''
 ensure(!logo||/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(logo)&&logo.length<=400000,'标志请用 300 KB 以内的 PNG、JPG、WebP 或 SVG')
 const accent=typeof v.accent==='string'?v.accent.toLowerCase():''
 ensure(!accent||/^#[0-9a-f]{6}$/.test(accent),'颜色格式不对')
 ensure(!accent||accentReadable(accent).ok,'这个颜色太浅，文字会看不清，换深一点的颜色')
 return {name,logo,accent}
}
// This computer's private IPv4 addresses, for same-network access.
export function lanAddresses(){
 return Object.values(networkInterfaces()).flat().filter(a=>a&&a.family==='IPv4'&&!a.internal&&privateAddress(a.address)).map(a=>a.address)
}
// Identifies this program folder and version, so the launcher can tell an outdated process apart.
export function buildId(dir=root){
 const m=f=>{try{return statSync(join(dir,f)).mtimeMs}catch{return 0}}
 return createHash('sha256').update([resolve(dir),VERSION,m('src/server.mjs'),m('index.html')].join('\n')).digest('hex').slice(0,16)
}
// What the program is made of, wherever it lies: moved to another folder it is still the same edition.
let made=''
function edition(){
 if(!made)try{const all=createHash('sha256');for(const f of ['index.html',...readdirSync(join(root,'src'),{recursive:true}).filter(f=>/\.m?js$/.test(f)).sort().map(f=>join('src',f))])all.update(f+'\n').update(readFileSync(join(root,f)));made=VERSION+' '+all.digest('hex').slice(0,16)}catch{made=VERSION}
 return made
}
const esc=v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
function plainPage(title,body,script=''){
 return '<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><style>body{font:16px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#fff;color:#1a1b1c;margin:0}main{max-width:420px;margin:12vh auto;padding:0 24px}h1{font-size:22px;font-weight:600}label{display:block;margin:18px 0 6px}input{width:100%;box-sizing:border-box;font-size:20px;padding:10px;border:1px solid #85888c;border-radius:6px}button{margin-top:20px;width:100%;padding:12px;font:inherit;font-size:17px;font-weight:500;border:0;border-radius:6px;background:#1f2123;color:#fff}#msg{min-height:1.6em}</style></head><body><main><h1>'+esc(title)+'</h1>'+body+'</main>'+(script?'<script>'+script+'</script>':'')+'</body></html>'
}
const pairScript="document.getElementById('f').onsubmit=async e=>{e.preventDefault();const v=new FormData(e.target),m=document.getElementById('msg');m.textContent='正在连接…';try{const r=await fetch('/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:v.get('code'),name:v.get('name')})}),j=await r.json();if(r.ok){m.textContent='连好了，正在打开工作台…';location.replace('/')}else m.textContent=j.error}catch{m.textContent='连不上电脑，请确认手机和电脑连的是同一个网络'}}"
const pairBody='<p>在电脑上打开工作台的设置，到「手机访问」点「生成数字」，把显示的 8 位数字填在下面。连好以后这台手机就不用再填了。</p><form id="f"><label for="c">配对码</label><input id="c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required><label for="n">这台手机叫什么（可不填）</label><input id="n" name="name" maxlength="40" placeholder="比如：老板的手机"><button>连接</button><p id="msg" role="status"></p></form>'
export function app({folder,key,publicOrigin='',models=[],transport=callProvider,review=null,localSeat=false,instance='',build='',program=edition(),staffPort=null,staffOrigin='',lanPort=null,interfaces=lanAddresses,log=null,maintenance=true,home=undefined,desktop=false,windows=null,brainOptions=undefined}){
 // An update keeps the owner signed in: the app with one window (desktop.mjs) has always used this cookie.
 // How the owner gets in: the Mac app sits in the menu bar, the folder edition is a file to double-click.
 const howIn=windows?'请点屏幕顶上菜单栏里的「老板工作台」，再点「打开工作台」':'请双击「打开老板工作台」'
 const channel=windows?'_chat162':desktop?'_preview16':''
 const sessionCookie=SESSION_COOKIE+channel,deviceCookie=DEVICE_COOKIE+channel
 ensure(key?.length>=24,'请提供至少 24 个字符的随机访问密钥')
 // Models are allowed here too (SPEC 3.3: the platform AI is configured in settings; the first send to a remote host asks once).
 if(localSeat)ensure(!publicOrigin&&!review&&!staffOrigin,'本机简洁版不允许配置远程访问或定期调用，请使用有密钥的工作站模式')
 if(publicOrigin)ensure(publicOrigin.startsWith('https://')&&new URL(publicOrigin).origin===publicOrigin,'远程地址须是 HTTPS 源，不带路径')
 ensure(Array.isArray(models)&&models.every(m=>m&&typeof m.id==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(m.id)&&['chat','ollama'].includes(m.protocol)&&typeof m.model==='string'&&m.model.length<=80)&&new Set(models.map(m=>m.id)).size===models.length,'模型配置无效')
 for(const m of models)ensure(!m.revision||typeof m.revision==='string'&&m.revision.trim()&&m.revision.length<=80,'请校正模型修订号')
 ensure(!staffOrigin||staffOrigin!==publicOrigin,'员工填写入口需与管理地址分开')
 const logger=log||createLogger(folder)
 // A proposal whose preview or check hit a program error: the boss and the AI get one plain sentence, the log the
 // error (once per kind and message, so a list read over and over does not flood it).
 const inboxSeenFaults=new Set()
 onInboxTrouble((e,x)=>{const k=(x?.kind||'')+'|'+String(e?.message||'').slice(0,120);if(inboxSeenFaults.has(k)||inboxSeenFaults.size>200)return;inboxSeenFaults.add(k);logger.error('inbox-preview',e,{kind:x?.kind||'',id:x?.id||''})})
 // Both spaces are read once here: a file that opens but cannot be read is as bad as one that does not open.
 const openRecords=whole=>{const st=openStore(folder);try{for(const k of SPACES)st.get(k);if(whole)soundRecords(st.db);return st}catch(e){st.close();throw e}}
 const store=(()=>{
  rescue(folder,null,logger)
  try{return openRecords(true)}catch(e){
   // Only a part is unreadable and there is no backup to fill it from: he goes on with what there is.
   try{if(!rescue(folder,e,logger))throw e}catch(none){if(!e.partly)throw none}
   return openRecords(false)
  }
 })(),db=store.db,get=store.get
 const aside=beforeUpgrade({store,version:program,log:logger})
 const access=createAccess({store,key})
 const engine=service({db,get,models,transport,review})
 const field=staffPort!==null?createReceiver({store,engine,port:staffPort,origin:staffOrigin,log:logger}):null
 const backups=createBackups({store,log:logger,onRestore:d=>field?.revokeAll(d)})
 const routes=router()
 let lanServer=null
 const lanOn=()=>!!lanServer?.listening
 // ---------- static content ----------
 let page=null
 function indexPage(variant){
  const file=join(root,'index.html'),m=statSync(file).mtimeMs
  if(!page||page.m!==m){
   const original=readFileSync(file,'utf8'),html=windows?attachWindow(original):original,served=Buffer.from(html),local=Buffer.from(html.replace('<head>','<head><meta name="studio-seat" content="local">'+(windows?'<meta name="studio-app" content="mac">':'')))
   page={m,served,local,tags:{served:etagOf(served),local:etagOf(local)},csp:pageCSP(scriptHashes(html),{served:true})}
  }
  return {buf:page[variant],tag:page.tags[variant],csp:page.csp}
 }
 // Home-screen icons, drawn once per colour (the firm's main colour when it is set).
 const iconCache=new Map()
 function homeIcon(size){
  const accent=brand().accent||'',key=size+accent
  if(!iconCache.has(key)){if(iconCache.size>8)iconCache.clear();const buf=iconPNG(size,hexRGB(accent)||undefined);iconCache.set(key,{buf,tag:etagOf(buf)})}
  return iconCache.get(key)
 }
 const brand=()=>{const v=store.setting('brand',null);return v&&typeof v==='object'?{name:v.name||'',logo:v.logo||'',accent:v.accent||''}:{name:'',logo:'',accent:''}}
 // State self-check (verify.mjs): at start, after a restore or import. The result shows in ops/status.
 let health={ok:null,at:'',reason:''}
 function selfCheck(reason){
  try{auditDatabase(db);health={ok:true,at:new Date().toISOString(),reason}}
  catch(e){health={ok:false,at:new Date().toISOString(),reason,error:String(e?.message||'').slice(0,200)};logger.warn('self-check',{reason,msg:health.error})}
  return health
 }
 const assetFiles=new Set(['p0.png','p1.png','cases.png']),assetCache=new Map()
 function asset(name){
  const file=join(root,'assets',name),m=statSync(file).mtimeMs,hit=assetCache.get(name)
  if(hit?.m===m)return hit
  const buf=readFileSync(file),v={m,buf,tag:etagOf(buf)};assetCache.set(name,v);return v
 }
 // ---------- identities ----------
 function identify(req,via){
  if(via==='loop'&&access.bearerOk(req))return {kind:'key',id:'key',label:'密钥',scopes:['business','admin']}
  if(!localSeat||/^Bearer swt_/.test(req.headers.authorization||''))return access.resolvers.reduce((x,fn)=>x||fn(req,{via}),null)
  const c=cookies(req)
  if(via==='loop'&&c[sessionCookie]){const s=access.session(c[sessionCookie]);if(s)return s}
  if(via==='lan'&&c[deviceCookie]){const d=access.device(c[deviceCookie],req.socket.remoteAddress);if(d)return d}
  for(const fn of access.resolvers){const x=fn(req,{via});if(x)return x}
  return null
 }
 // ---------- business routes ----------
 const R=(m,p,o,h)=>routes.add(m,p,o,h)
 R('GET','/api/v1/revision',{space:true},ctx=>ctx.send(200,{rev:store.rev(ctx.space),day:ctx.day}))
 R('GET','/api/v1/state',{space:true},ctx=>{
  const s=get(ctx.space,ctx.day)
  ctx.send(200,{state:s,day:ctx.day,receiver:field?.info()||null,models:engine.info,review:ctx.space==='private'?engine.scheduled:null,reviewBlocked:ctx.space==='private'&&!!review&&!engine.scheduled,brand:brand(),rescued:localSeat?rescued(store.folder):null},{etag:true})
 })
 R('GET','/api/v1/brand',{},ctx=>ctx.send(200,brand()))
 R('POST','/api/v1/receipt-link',{space:true},async ctx=>{
  ensure(field,'本实例未配置独立填写服务')
  const c=await ctx.json(512)
  ctx.send(200,field.link(ctx.space,c?.id))
 })
 R('GET','/api/v1/files/:id',{space:true},ctx=>{
  const id=ctx.params.id
  if(!/^blob_[a-z0-9_-]+$/i.test(id))return ctx.send(404,{error:'原件不存在'})
  const f=db.prepare('SELECT bytes FROM files WHERE id=? AND space=?').get(id,ctx.space)
  if(!f)return ctx.send(404,{error:'原件不存在'})
  // Attachment ids never change content, so the id itself is a strong validator.
  ctx.send(200,Buffer.from(f.bytes),{mime:'application/octet-stream',etag:'"'+id+'"',cache:'private, max-age=31536000, immutable',headers:{'Content-Disposition':'attachment'}})
 })
 R('POST','/api/v1/files',{space:true},async ctx=>{
  const bytes=await ctx.body(maxBlob);ensure(bytes.length,'空文件')
  // Same type and size rules as every other way in (attachments.mjs). The page sends the file name.
  let name=''
  try{name=decodeURIComponent(String(ctx.req.headers['x-file-name']||''))}catch{throw fail(400,'文件名格式不对')}
  if(name){const problem=uploadProblem(name,bytes);if(problem)throw fail(400,problem)}
  const sha=createHash('sha256').update(bytes).digest('hex')
  const same=db.prepare('SELECT id FROM files WHERE space=? AND sha=?').get(ctx.space,sha)
  if(same){db.prepare('UPDATE files SET created=? WHERE id=?').run(Date.now(),same.id);return ctx.send(201,{id:same.id,reused:true})}
  const id='blob_'+randomUUID()
  db.prepare('INSERT INTO files(id,space,bytes,created,sha,size) VALUES (?,?,?,?,?,?)').run(id,ctx.space,bytes,Date.now(),sha,bytes.length)
  ctx.send(201,{id})
 })
 R('DELETE','/api/v1/files/:id',{space:true},ctx=>{
  const id=ctx.params.id
  ensure(db.prepare('SELECT 1 FROM files WHERE id=? AND space=?').get(id,ctx.space),'原件不存在')
  if(inUse(store,ctx.space,id))throw fail(409,'这份文件还在使用中，请先在资料或工作里把它移除')
  db.prepare('DELETE FROM files WHERE id=? AND space=?').run(id,ctx.space)
  logger.info('file-delete',{space:ctx.space})
  ctx.send(200,{deleted:id})
 })
 for(const kind of ['run','exam','digest','extract'])R('POST','/api/v1/'+kind,{space:true},async ctx=>{
  const cmd=await ctx.json()
  const now=new Date(),before=store.rev(ctx.space)
  const out=await engine.work(ctx.space,kind,cmd,false,ctx.ownerDay(now),today(now))
  if(kind!=='extract')store.claim(ctx.space,before,{actor:'ai:'+String(cmd.provider).slice(0,60),via:ctx.identity.label,command:{type:'ai-'+kind,provider:cmd.provider,job:cmd.job||'',family:cmd.family||''}})
  ctx.send(200,out)
 })
 R('POST','/api/v1/draft',{space:true},async ctx=>{
  const input=await ctx.json()
  const current=get(ctx.space,ctx.ownerDay())
  // Drafts write nothing, so a stale page revision is harmless: the draft uses the latest job.
  const job=byId(current.jobs,input.job),model=byId(models,input.provider)
  ensure(!job.packet.skill,'专业技能请通过带调用记录的 run 接口执行')
  ensure(input.confirm===true&&job.status!=='已采纳'&&!byId(current.projects,job.project).closed,'需要确认发送范围且项目在进行中')
  let answer
  try{answer=clean(await transport(model,instructions(job.packet)),32000)}
  catch(e){logger.warn('draft-provider',{provider:model.id,msg:String(e?.message||'').slice(0,200)});return ctx.send(502,{error:'模型未返回可用文本。任务与资料已保留，可改用手动方式。'})}
  ctx.send(200,{answer,provider:model.id+' / '+model.model})
 })
 // Commands are replayed on the latest state when the client revision is behind (see store.apply).
 R('POST','/api/v1/change',{space:true},async ctx=>{
  const input=await ctx.json()
  ensure(input&&typeof input.command==='object'&&input.command&&typeof input.command.type==='string','请求内容格式不对')
  const c=input.command,scope=ctx.space,now=new Date(),on=ctx.ownerDay(now)
  if(c.scheduledFor)ensure(scope==='private'&&engine.scheduled&&engine.scheduled.modelKey===c.scheduledFor,'定期复盘目标已变，请重新核实')
  if(c.type==='sk-deploy')ensure(engine.info.some(m=>m.key===c.model&&m.revision),'仅允许为配置有明确修订号的模型启用')
  if(engine.lock.has(scope))return ctx.send(409,{error:'模型正在处理当前版本，请稍后再保存'})
  for(const file of [c.file,c.preview,c.cover,c.avatar,...(Array.isArray(c.files)?c.files:[]).map(f=>f?.file)].filter(Boolean))ensure(db.prepare('SELECT 1 FROM files WHERE space=? AND id=?').get(scope,file),'附件不属于本空间')
  // A 「成果」 proposal from the boss's own AI names files in its 成果目录: they are stored as attachments now, and
  // their ids go into the command (patch.blobs) so the domain records them as the files of this 交回. A page never
  // supplies blobs itself.
  if(c.type==='inbox-accept'&&c.patch&&typeof c.patch==='object'&&!Array.isArray(c.patch)){delete c.patch.blobs;delete c.patch.attached}
  if(c.type==='inbox-add'&&Array.isArray(c.items))for(const x of c.items)if(x?.payload&&typeof x.payload==='object'){delete x.payload.blobs;delete x.payload.attached}
  if(c.type==='inbox-accept'){
   const x=(get(scope,on).inbox||[]).find(v=>v.id===c.id)
   if(x&&x.kind==='result'&&x.status==='open'&&Array.isArray(x.payload?.files)&&x.payload.files.length){
    let blobs
    try{blobs=collectOutputs(store,scope,store.folder,String(x.payload.ref||''),x.payload.files).map(f=>({id:f.id,name:f.name}))}
    catch(e){throw fail(400,'没能确认：'+e.message+'。请让 AI 把文件放回成果目录，或者放弃这条后让它重新提')}
    c.patch={...(c.patch&&typeof c.patch==='object'&&!Array.isArray(c.patch)?c.patch:{}),blobs}
   }
  }
  try{
   const r=store.apply(scope,c,{rev:input.rev,cid:input.cid,on,actor:'owner',via:ctx.identity.label,prepare:current=>{
    // An owner changing time zones cannot extend the lifetime of a reply link.
    if(c.type==='d-reply')ensure(Dispatch.canReceive(Dispatch.lookup(current,c.id),today(now)),'回单已交回或已过期，请刷新')
   }})
   // SRV-4: a page that says it can apply deltas gets only what changed since the revision it sent.
   if(ctx.req.headers['x-studio-delta']==='1'&&!r.replayed)return ctx.send(200,{day:on,rev:r.state.rev,replayed:false,base:r.base.rev,delta:Delta.diff(r.base,r.state)??{o:{}}})
   ctx.send(200,{state:r.state,day:on,rev:r.state.rev,replayed:r.replayed,...(r.duplicate?{duplicate:true}:{})})
  }catch(e){
   if(!e.conflict)throw e
   ctx.send(409,{error:'这条记录刚被改过，没能保存：'+(/^[\u4e00-\u9fff]/.test(e.message)?e.message:'内容已变化')+'。你填的内容还在，核对后再保存即可。',state:get(scope,on),day:on})
  }
 })
 R('GET','/api/v1/journal',{space:true},ctx=>ctx.send(200,{items:store.journal(ctx.space,{limit:ctx.url.searchParams.get('limit'),before:ctx.url.searchParams.get('before')})}))
 // Chat sorting, review opinions, the brief and the other short jobs run on the assistant's own model. It is made further
 // down (it needs the queue and the gateway's tokens around it), so both are asked for late.
 const helped=(space='private')=>gateway.tokens.list().some(t=>['process','direct'].includes(t.scope)&&!t.disabled&&t.space===space)
 const ai=registerAI(routes,{store,logger,engine,brain:()=>brain,helped})
 const chat=registerChatImport(routes,{store,logger,engine,ai})
 // 待处理 (SPEC2 3.2): what an AI the boss connected may take (gateway tools), and what the page shows of it.
 // 聊天记录文件夹 (SPEC3 1): folders outside the workbench, read only, scanned at start, every 10 minutes and on demand.
 const watch=createWatch({store,log:logger,...(home?{home}:{})})
 const queue=createQueue({store,chat,ai,watch,helped,log:logger})
 const watchRound=()=>{try{watch.scan()}catch(e){logger.warn('watch-scan',{msg:String(e?.message||'').slice(0,160)})}try{for(const s of SPACES)chat.pickUp(s)}catch(e){logger.warn('chat-pickup',{msg:String(e?.message||'').slice(0,160)})}return queue.autoWatch('private',today()).catch(()=>0)}
 R('POST','/api/v1/session/end',{},ctx=>{
  const c=cookies(ctx.req)
  if(ctx.identity.kind==='session')access.endSession(c[sessionCookie])
  ctx.res.setHeader('Set-Cookie',cookie(sessionCookie,'',{maxAge:0}))
  ctx.send(200,{ended:true})
 })
 // ---------- ops routes (admin scope: this computer or the installation key) ----------
 const A=(m,p,h,o={})=>routes.add(m,p,{need:'admin',...o},h)
 const lanStatus=()=>{
  const port=lanServer?.address()?.port||lanPort,addrs=lanOn()?interfaces():[]
  return {available:localSeat&&lanPort!==null,enabled:lanOn(),port:lanOn()?port:null,urls:addrs.map(a=>'http://'+a+':'+port),pairUrl:addrs[0]?'http://'+addrs[0]+':'+port+'/pair':'',pairing:access.pairing(),receipt:field?.info()||null}
 }
 // Programs an earlier release put on this computer (设置 → 本机工具, gone since). They are the owner's: only where they are is told.
 const oldApps=()=>{
  try{
   const list=JSON.parse(readFileSync(join(store.folder,'deployments.local.json'),'utf8'))
   return (Array.isArray(list)?list:[]).filter(x=>x&&!x.archived&&/^[\w-]{1,60}$/.test(x.id||'')).map(x=>({name:String(x.name||'没有名字').slice(0,60),dir:join(home||homedir(),'StudioApps','App-'+x.id)})).filter(x=>existsSync(x.dir))
  }catch{return []}
 }
 A('GET','/api/v1/ops/status',ctx=>ctx.send(200,{version:VERSION,oldApps:oldApps(),mode:localSeat?'local':'workstation',dataDir:store.folder,lastBackup:backups.last(),backupDir:backups.dir,extraBackupDir:backups.extraDir()||'',lan:lanStatus(),devices:access.listDevices().filter(d=>!d.disabled).length,migration:migrationInfo(store.folder),migrationFailed:migrationFailed(store.folder),check:health,snapshot:Object.fromEntries(SPACES.map(k=>[k,{...store.size(k),archived:store.archivedCount(k)}]))}))
 A('POST','/api/v1/brand',async ctx=>{
  const v=brandInput(await ctx.json(600000))
  store.setSetting('brand',v.name||v.logo||v.accent?v:null)
  logger.info('brand',{name:!!v.name,logo:!!v.logo,accent:!!v.accent})
  ctx.send(200,brand())
 })
 A('GET','/api/v1/ops/backups',ctx=>ctx.send(200,{items:backups.list(),last:backups.last(),dir:backups.dir,extraDir:backups.extraDir()||'',policy:backups.policy,check:health,migrationFailed:migrationFailed(store.folder),migration:migrationInfo(store.folder)}))
 A('POST','/api/v1/ops/backups',async ctx=>ctx.send(201,{item:await backups.create('manual')}))
 A('POST','/api/v1/ops/backups/restore',async ctx=>{
  const v=await ctx.json(4096)
  ensure(typeof v?.name==='string','请选择要恢复的备份')
  for(const s of SPACES)ensure(!engine.lock.has(s),'模型正在处理，请稍后再恢复')
  const r=await backups.restore(v.name)
  bringEarlier({store,log:logger})
  // Turns and conversations now belong to another day; the assistant must not go on with the old ones.
  await brain.restored()
  ctx.send(200,{...r,check:selfCheck('restore')})
 })
 A('POST','/api/v1/ops/backups/upload',async ctx=>{
  const tmp=join(store.folder,'.upload-'+randomUUID()+'.partial')
  try{await saveBody(ctx.req,tmp,8*1024*1024*1024)}catch(e){rmSync(tmp,{force:true});throw e}
  ctx.send(201,{item:backups.adopt(tmp)})
 })
 A('GET','/api/v1/ops/backups/:name',ctx=>{
  const file=backups.locate(ctx.params.name)
  // Piece by piece: with the drawings of a few years in it a backup is larger than what can be read in one go.
  ctx.res.writeHead(200,{'Content-Type':'application/vnd.sqlite3','Content-Disposition':'attachment; filename="'+ctx.params.name+'"','Content-Length':statSync(file).size})
  return pipeline(createReadStream(file),ctx.res).catch(()=>{})
 })
 A('POST','/api/v1/ops/backups/settings',async ctx=>{
  const v=await ctx.json(4096)
  ctx.send(200,{extraDir:backups.setExtraDir(v?.extraDir||'')})
 })
 A('POST','/api/v1/ops/import',async ctx=>{
  for(const s of SPACES)ensure(!engine.lock.has(s),'模型正在处理，请稍后再导入')
  const r=await backups.importState(ctx.space,await ctx.json(64*1024*1024))
  ctx.send(200,{...r,check:selfCheck('import')})
 },{space:true})
 A('POST','/api/v1/ops/files/sweep',ctx=>ctx.send(200,sweep(store,{log:logger})))
 A('GET','/api/v1/ops/lan',ctx=>ctx.send(200,lanStatus()))
 A('POST','/api/v1/ops/lan',async ctx=>{
  const v=await ctx.json(1024)
  ensure(typeof v?.enabled==='boolean','请求内容格式不对')
  await setLan(v.enabled)
  ctx.send(200,lanStatus())
 })
 A('POST','/api/v1/ops/devices/pair',ctx=>{
  ensure(lanOn(),'请先打开「同一网络的手机访问」')
  ctx.send(200,{...access.pairCode(),...lanStatus()})
 })
 A('GET','/api/v1/ops/devices',ctx=>ctx.send(200,{items:access.listDevices()}))
 A('POST','/api/v1/ops/devices/:id/disable',ctx=>{access.setDevice(ctx.params.id,{disabled:true});ctx.send(200,{items:access.listDevices()})})
 A('POST','/api/v1/ops/devices/:id/enable',ctx=>{access.setDevice(ctx.params.id,{disabled:false});ctx.send(200,{items:access.listDevices()})})
 A('POST','/api/v1/ops/devices/:id/remove',ctx=>{access.removeDevice(ctx.params.id);ctx.send(200,{items:access.listDevices()})})
 A('GET','/api/v1/ops/diagnostics',async ctx=>{
  const zip=await diagnostics()
  ctx.send(200,zip,{mime:'application/zip',headers:{'Content-Disposition':'attachment; filename="studio-diagnostics.zip"'}})
 })
 async function diagnostics(){
  const tables=Object.fromEntries(store.tables.map(t=>[t.name,db.prepare('SELECT COUNT(*) AS n FROM '+t.name).get().n]))
  let check
  try{check=auditDatabase(db)}catch(e){check={error:e.message}}
  let dbBytes=0
  for(const f of ['studio.sqlite','studio.sqlite-wal'])try{dbBytes+=statSync(join(store.folder,f)).size}catch{}
  const info={version:VERSION,node:process.version,platform:process.platform,arch:process.arch,mode:localSeat?'local':'workstation',at:new Date().toISOString(),uptimeSec:Math.round(process.uptime()),dbBytes,tables,check,
   lastBackup:backups.last(),backups:backups.list().slice(0,60).map(b=>({name:b.name,size:b.size,where:b.where})),extraBackupDir:!!backups.extraDir(),
   lan:{available:localSeat&&lanPort!==null,enabled:lanOn()},devices:access.listDevices().map(d=>({disabled:d.disabled,lastSeenAt:d.lastSeenAt})),receiver:field?.info()||null,models:engine.info.length,migrated:!!migrationInfo(store.folder),migrationFailed:!!migrationFailed(store.folder),selfCheck:health,snapshot:Object.fromEntries(SPACES.map(k=>[k,store.size(k)]))}
  const entries=[['info.json',JSON.stringify(info,null,1)],...logger.files().map(n=>['logs/'+n,new Uint8Array(logger.read(n))])]
  return Buffer.from(await archive(entries).arrayBuffer())
 }
 async function setLan(enabled){
  ensure(localSeat&&lanPort!==null,'这个版本不支持同一网络访问')
  if(enabled&&!lanOn()){
   const addrs=interfaces()
   ensure(addrs.length,'这台电脑现在没有连上局域网，连上 Wi-Fi 或网线后再打开')
   const s=createServer(handler('lan'))
   await new Promise((ok,bad)=>{s.once('error',()=>bad(Error('手机访问用的端口被占用，请重启电脑后再试')));s.listen(lanPort,'0.0.0.0',ok)})
   lanServer=s
   await field?.setLan(interfaces)
  }else if(!enabled&&lanServer){
   const s=lanServer;lanServer=null
   await new Promise(r=>{s.close(()=>r());s.closeAllConnections()})
   await field?.setLan(null)
  }
  store.setSetting('lan.enabled',!!enabled)
  logger.info('lan',{enabled:!!enabled})
 }
 // The built-in assistant is part of every workbench: no launcher, account or extra component decides whether it exists.
 const brain=createBrain({routes,store,root,log:logger,engine,brand,home,version:VERSION,local:()=>localSeat,ports:()=>[server.address()?.port,staffPort,lanPort].filter(Boolean),...brainOptions})
 bringEarlier({store,log:logger})
 const gateway=registerGateway(routes,{store,access,engine,log:logger,queue,brain:brain.agent})
 registerQueue(routes,{queue,tokens:gateway.tokens})
 registerWatch(routes,{watch,mode:queue.watchMode,after:()=>{queue.autoWatch('private',today()).catch(()=>{})}})
 registerSkillSync(A,{store,log:logger})
 // ---------- request handling ----------
 function handler(via){
  return async(req,res)=>{
   const started=Date.now()
   res.setHeader('Cache-Control','no-store')
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Referrer-Policy','no-referrer')
   res.setHeader('Content-Security-Policy',CSP)
   const send=(status,data,opts)=>respond(req,res,status,data,opts)
   const html=(status,text)=>send(status,text,{mime:'text/html; charset=utf-8'})
   let path='',ident=null,space=''
   try{
    const url=new URL(req.url,'http://placeholder'),method=req.method,host=req.headers.host||'',origin=req.headers.origin
    path=url.pathname
    let self
    if(via==='loop'){
     const port=server.address()?.port
     // Closing already: a connection kept open still ends up here. Let go of it, so the next request finds the new server.
     if(!port){res.setHeader('Connection','close');return send(503,{error:'工作台正在关闭。等几秒，'+howIn+'重新进入'})}
     const origins=['http://127.0.0.1:'+port,'http://localhost:'+port,...(publicOrigin?[publicOrigin]:[])]
     if(!origins.some(o=>new URL(o).host===host)||(origin&&!origins.includes(origin)))return send(403,{error:'请使用设置的访问地址'})
     if(localSeat&&(!loopback(req.socket.remoteAddress)||host!=='127.0.0.1:'+port||origin&&origin!=='http://127.0.0.1:'+port))return send(403,{error:'仅允许本机连接'})
     self=publicOrigin&&host===new URL(publicOrigin).host?publicOrigin:'http://'+host
    }else{
     // Same-network listener: the Host must be one of this computer's own private addresses
     // (blocks DNS rebinding) and the peer must be on a private network.
     const port=lanServer?.address()?.port
     if(!port||!privateAddress(req.socket.remoteAddress)||!interfaces().map(a=>a+':'+port).includes(host)||origin&&origin!=='http://'+host)return send(403,{error:'请用电脑上显示的地址访问'})
     self='http://'+host
    }
    const site=req.headers['sec-fetch-site']
    const navOk=!site||['none','same-origin'].includes(site)
    if(localSeat&&via==='loop'){
     if(path==='/__workbench_window'&&windows&&method==='GET'){
      if(site&&site!=='same-origin'||req.headers.accept!=='text/event-stream'||identify(req,via)?.kind!=='session')return send(403,{error:'请从本机工作台进入'})
      return windows.register(req,res,()=>identify(req,via)?.kind==='session')
     }
     if(path==='/__studio'&&method==='GET')return send(200,{app:'studio-owner',mode:'loopback',version:VERSION,instance,build})
     if(path==='/__close'&&method==='POST'){
      if(!access.bearerOk(req))return send(403,{error:'只能通过本机停止命令关闭'})
      send(200,{ending:true});server.close();server.closeIdleConnections();return
     }
     if(path==='/__enter-code'&&method==='POST'){
      if(!access.bearerOk(req)||origin||site)return send(403,{error:'只能由本机启动器申请'})
      return send(200,{url:'http://127.0.0.1:'+server.address().port+'/__enter?code='+access.enterCode()})
     }
     if(path==='/__enter'&&method==='GET'){
      const token=navOk&&access.redeemEnter(url.searchParams.get('code'))
      if(!token)return html(403,plainPage('这个打开链接已经用过了','<p>为了安全，每次打开用的链接只能用一次。'+howIn+'重新进入。</p>'))
      res.setHeader('Set-Cookie',cookie(sessionCookie,token,{maxAge:SESSION_DAYS*86400}))
      res.writeHead(303,{Location:'/'});return res.end()
     }
    }
    if(path==='/pair'&&localSeat){
     if(!lanOn())return html(404,plainPage('还没有打开手机访问','<p>请先在电脑上的工作台设置里打开「同一网络的手机访问」。</p>'))
     if(method==='GET'){res.setHeader('Content-Security-Policy',pairCSP());return html(200,plainPage('把这台手机连到工作台',pairBody,pairScript))}
     if(method==='POST'){
      if(via!=='lan'||origin!==self||site&&site!=='same-origin'||!(req.headers['content-type']||'').startsWith('application/json'))return send(403,{error:'请在手机上打开电脑显示的地址'})
      const v=await readJSON(req,2048)
      const r=access.redeemPair(v?.code,deviceName(v?.name,req.headers['user-agent']||''),req.socket.remoteAddress)
      if(r.error)return send(400,{error:r.error})
      logger.info('device-paired',{id:r.id})
      res.setHeader('Set-Cookie',cookie(deviceCookie,r.token,{maxAge:DEVICE_DAYS*86400}))
      return send(200,{paired:true,id:r.id})
     }
    }
    if(method==='GET'&&path==='/'){
     if(localSeat&&!identify(req,via)){
      if(via==='lan'){res.writeHead(303,{Location:'/pair'});return res.end()}
      return html(401,plainPage(windows?'请从菜单栏的「打开工作台」进入':'请从「打开老板工作台」进入','<p>为了保护公司的资料，工作台只接受从启动图标打开的页面。'+howIn+'，它会自动带你进来。</p>'))
     }
     const p=indexPage(localSeat?'local':'served')
     res.setHeader('Content-Security-Policy',p.csp)
     return send(200,p.buf,{mime:'text/html; charset=utf-8',etag:p.tag,cache:'no-cache'})
    }
    // Add to home screen (MOB-2): the manifest and icons have their own addresses. The firm name only
    // goes to a signed-in browser or paired phone (the manifest is fetched with credentials).
    if(method==='GET'&&path==='/manifest.webmanifest'){
     const who=identify(req,via)
     return send(200,JSON.stringify(manifest({name:who?brand().name:''})),{mime:'application/manifest+json; charset=utf-8',cache:'no-cache'})
    }
    if(method==='GET'&&(path==='/icon-180.png'||path==='/icon-512.png')){
     const i=homeIcon(path==='/icon-180.png'?180:512)
     return send(200,i.buf,{mime:'image/png',etag:i.tag,cache:'private, max-age=86400'})
    }
    if(method==='GET'&&path.startsWith('/assets/')&&assetFiles.has(path.slice(8))){
     const a=asset(path.slice(8))
     return send(200,a.buf,{mime:'image/png',etag:a.tag,cache:'private, max-age=86400'})
    }
    ident=identify(req,via)
    // A connection of 「连接我的 AI」 talks to /mcp and /api/v1/tools directly (Claude Code over HTTP): say what is wrong with it.
    const aiDoor=path==='/mcp'||path.startsWith('/api/v1/tools')||/^bearer\s+swt_/i.test(String(req.headers.authorization||''))
    if(!ident)return aiDoor&&req.headers.authorization?send(401,{error:'这个连接的令牌不对，或者连接已经停用、删除了：请在工作台「连接我的 AI」里重新创建一个连接，把新的令牌填进去'},{headers:{'WWW-Authenticate':'Bearer realm="studio"'}}):send(401,{error:localSeat?'请双击「打开老板工作台」重新进入':'请使用老板的访问密钥'})
    if(ident.kind!=='key'&&ident.kind!=='token'&&localSeat){
     // Cookie identities: the page's own header, same-origin fetch metadata and an exact Origin on writes.
     if(req.headers['x-studio-local']!=='owner-ui'||site&&site!=='same-origin'||method!=='GET'&&method!=='HEAD'&&origin!==self)return send(403,{error:'请从工作台页面进入'})
    }
    const {route,params,known}=routes.match(method,path)
    if(!route)return send(known?405:404,{error:'接口不存在'})
    if(!ident.scopes.includes(route.need))return send(403,{error:ident.kind==='token'?(path.startsWith('/api/v1/watch')?'聊天记录文件夹只能由老板本人在工作台「设置」里改，连接的 AI 不能改，也不能让工作台去读别的文件夹':'这是「连接我的 AI」的连接，权限不够做这个操作；只有老板本人在工作台里能做'):'这台设备不能做这个操作，请在电脑上操作'})
    if(route.space){space=req.headers['x-studio-space'];if(!SPACES.includes(space))return send(400,{error:'空间无效'})}
    // Use the authenticated owner's device zone for calendar dates, never a client-supplied timestamp.
    const ownerDay=(now=new Date())=>today(now,req.headers['x-studio-time-zone'])
    await route.handler({req,res,url,params,identity:ident,space,via,ownerDay,day:ownerDay(),send,json:limit=>readJSON(req,limit),body:limit=>readBody(req,limit)})
   }catch(e){
    if(res.headersSent){res.destroy();return}
    const business=e.status||e instanceof SyntaxError||/^[\u4e00-\u9fff「]/.test(e.message||'')
    if(business)send(e.status||400,{error:e instanceof SyntaxError?'请求内容格式不对':e.message,...(typeof e.field==='string'&&/^[A-Za-z_]{1,40}$/.test(e.field)?{field:e.field}:{}),...(e.extra||{})})
    else if(diskTrouble(e,store.folder)==='full')send(507,{error:'这台电脑的磁盘满了，这次没有存上。清出一些空间再试一次，已有的记录都还在。'})
    else if(diskTrouble(e,store.folder)==='closed')send(507,{error:'放记录的文件夹现在写不进去，这次没有存上：'+store.folder+'。请看看它的权限，或者重启电脑再试。'})
    else if(/SQLITE_BUSY|database is locked/i.test(String(e.message)+(e.code||'')))send(503,{error:'数据库正忙，请几秒后再试'})
    else{
     const ref=logger.error('request',e,{method:req.method,path,space})
     send(500,{error:'工作台内部出错，已记下（编号 '+ref+'）。可以在设置里导出诊断包发给维护人。',ref})
    }
   }finally{
    const ms=Date.now()-started
    if(req.method!=='GET'||res.statusCode>=400||ms>800)logger.info('req',{m:req.method,p:path.slice(0,120),s:res.statusCode,ms,space,who:ident?.kind||'',via})
   }
  }
 }
 const server=createServer(handler('loop'))
 {
  const close=server.close.bind(server)
  // A connection that is asked again and again (a page, the launcher) would stay open for ever, and we with it.
  server.close=cb=>{windows?.close();brain.hangup();server.prependListener('request',(_,res)=>res.setHeader('Connection','close'));return close(cb)}
 }
 // ---------- background work ----------
 const timers=[]
 server.on('listening',()=>{
  if(aside!==null)settled({store,version:program})
  logger.info('start',{version:VERSION,port:server.address().port,mode:localSeat?'local':'workstation'})
  selfCheck('startup')
  if(field)field.start()
  if(store.setting('watch.dirs',null)){const t=setTimeout(watchRound,0);t.unref();timers.push(t)}
  {const t=setInterval(watchRound,WATCH_EVERY);t.unref();timers.push(t)}
  if(localSeat&&lanPort!==null&&store.setting('lan.enabled'))setLan(true).catch(e=>{store.setSetting('lan.enabled',false);logger.warn('lan-start',{msg:e.message})})
  if(maintenance){
   const daily=reason=>backups.create(reason).then(()=>sweep(store,{log:logger})).catch(()=>{})
   daily('startup')
   const t=setInterval(()=>{if(backups.ageMs()>=24*36e5)daily('daily')},36e5);t.unref();timers.push(t)
  }
  // Opt-in application feature. No external job, host scheduler or background agent is installed.
  if(engine.scheduled){
   const check=()=>{
    const before=store.rev('private')
    engine.due().then(ran=>{if(ran)store.claim('private',before,{actor:'ai:定期复盘',via:'schedule',command:{type:'ai-digest',scheduled:true}})}).catch(e=>logger.warn('review',{msg:String(e?.message||'').slice(0,200)}))
   }
   const t=setInterval(check,60000);t.unref();timers.push(t);check()
  }
 })
 if(maintenance)server.on('listening',()=>brain.start())
 server.on('close',()=>{
  const quiet=brain.close()
  for(const t of timers)clearInterval(t)
  if(lanServer){lanServer.close();lanServer.closeAllConnections();lanServer=null}
  field?.close()
  const done=()=>{try{store.close()}catch{}}
  const p=[backups.pending(),quiet].filter(Boolean)
  p.length?Promise.allSettled(p).then(done):done()
 })
 server.studio={store,access,backups,setLan,lanStatus,routes,logger,selfCheck,health:()=>health,watch,queue,brain}
 return server
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const folder=defaultDataDir()
 const log=createLogger(folder)
 if(!process.env.STUDIO_DATA)await migrateLegacy({target:folder,legacy:legacyDirs(root),log})
 const key=process.env.STUDIO_KEY||installKey(folder)
 const models=process.env.STUDIO_MODELS?JSON.parse(readFileSync(process.env.STUDIO_MODELS,'utf8')):[]
 const review=process.env.STUDIO_REVIEW_FILE?JSON.parse(readFileSync(process.env.STUDIO_REVIEW_FILE,'utf8')):null
 const server=app({folder,key,models,publicOrigin:process.env.STUDIO_ORIGIN,review,staffPort:Number(process.env.STUDIO_STAFF_PORT||0),staffOrigin:process.env.STUDIO_STAFF_ORIGIN||'',log})
 server.listen(Number(process.env.PORT||4179),'127.0.0.1',()=>{
  console.log('老板工作台  http://127.0.0.1:'+server.address().port)
  console.log('数据位置 '+folder)
  if(!process.env.STUDIO_KEY)console.log('访问密钥保存在数据位置的 install.key（只给老板本人，重启不会变）')
 })
}
