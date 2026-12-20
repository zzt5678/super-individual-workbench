import {createReceiver} from './receipt-host.mjs'
import {Dispatch} from './dispatch.mjs'
import {Practice} from './practice.mjs'
import {service} from './practice-api.mjs'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {readFileSync,mkdirSync,chmodSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {demoData,emptyState,today,isDate,ensure,change,byId,clean,instructions} from './domain.mjs'
import {callProvider} from './transport.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const maxBlob=100*1024*1024
async function body(req,limit=2000000){
 const bufs=[];let total=0
 for await(const b of req){total+=b.length;ensure(total<=limit,'内容超过限制');bufs.push(b)}
 return Buffer.concat(bufs)
}
export function app({folder,key,publicOrigin='',models=[],transport=callProvider,review=null,localSeat=false,instance='',staffPort=null,staffOrigin=''}){
 ensure(key?.length>=24,'请提供至少 24 个字符的随机访问密钥')
 if(localSeat)ensure(!publicOrigin&&!models.length&&!review&&!staffOrigin,'本机简洁版不允许配置远程访问或模型，请使用有密钥的工作站模式')
 if(publicOrigin)ensure(publicOrigin.startsWith('https://')&&new URL(publicOrigin).origin===publicOrigin,'远程地址须是 HTTPS 源，不带路径')
 ensure(Array.isArray(models)&&models.every(m=>m&&typeof m.id==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(m.id)&&['chat','ollama'].includes(m.protocol)&&typeof m.model==='string'&&m.model.length<=80)&&new Set(models.map(m=>m.id)).size===models.length,'模型配置无效')
 for(const m of models)ensure(!m.revision||typeof m.revision==='string'&&m.revision.trim()&&m.revision.length<=80,'请校正模型修订号')
 mkdirSync(folder,{recursive:true,mode:0o700})
 const db=new DatabaseSync(join(folder,'studio.sqlite'))
 chmodSync(join(folder,'studio.sqlite'),0o600)
 db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS snapshots(space TEXT PRIMARY KEY,rev INTEGER,data TEXT); CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,space TEXT,bytes BLOB)')
 for(const [k,v] of [['demo',demoData(today())],['private',emptyState()]])db.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,0,?)').run(k,JSON.stringify(v))
 const get=(k,on=today())=>{
  const {data,rev}=db.prepare('SELECT data,rev FROM snapshots WHERE space=?').get(k)
  const value=JSON.parse(data)
  // Only the untouched, exact demo fixture is relative to the viewer's calendar.
  // Never rebase an edited ledger, imported records or a private workspace.
  if(k==='demo'&&rev===0){
   const original=value.tasks?.[0]?.assigned
   if(original!==on&&isDate(original)&&data===JSON.stringify(demoData(original)))return demoData(on)
  }
  return Dispatch.init(Practice.init(value,on,k==='demo'),on,k==='demo')
 }
 const engine=service({db,get,models,transport,review})
 ensure(!staffOrigin||staffOrigin!==publicOrigin,'员工填写入口需与管理地址分开')
 const field=staffPort!==null?createReceiver({db,get,engine,port:staffPort,origin:staffOrigin}):null
 const assetFiles=new Set(['p0.png','p1.png','cases.png','studio-team.png'])
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  function send(status,data,mime='application/json; charset=utf-8'){res.writeHead(status,{'Content-Type':mime});res.end(Buffer.isBuffer(data)?data:JSON.stringify(data))}
  try{
   const path=req.url,method=req.method,host=req.headers.host,port=server.address().port
   const origins=['http://127.0.0.1:'+port,'http://localhost:'+port,...(publicOrigin?[publicOrigin]:[])]
   if(!origins.some(o=>new URL(o).host===host)||(req.headers.origin&&!origins.includes(req.headers.origin)))return send(403,{error:'请使用设置的访问地址'})
   if(localSeat){
    const local='http://127.0.0.1:'+port
    if(req.socket.remoteAddress!=='127.0.0.1'||req.socket.localAddress!=='127.0.0.1'||host!=='127.0.0.1:'+port||(req.headers.origin&&req.headers.origin!==local))return send(403,{error:'仅允许本机连接'})
    if(path==='/__studio'&&method==='GET')return send(200,{app:'studio-owner',mode:'loopback',version:'1.2',instance})
   }
   if(method==='GET'&&path==='/'){
    const html=readFileSync(join(root,'index.html'),'utf8')
    return send(200,Buffer.from(localSeat?html.replace('<head>','<head><meta name="studio-seat" content="local">'):html),'text/html; charset=utf-8')
   }
   if(method==='GET'&&path.startsWith('/assets/')&&assetFiles.has(path.slice(8)))return send(200,readFileSync(join(root,path.slice(1))),'image/png')
   const actual=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+key)
   if(localSeat){
    if(req.headers['x-studio-local']!=='owner-ui'||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')||method==='POST'&&req.headers.origin!=='http://127.0.0.1:'+port)return send(403,{error:'请从工作台页面进入'})
    if(method==='POST'&&path==='/__close'){
     if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return send(403,{error:'只能通过本机停止命令关闭'})
     send(200,{ending:true});server.close();return
    }
   }else if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return send(401,{error:'请使用主理人访问密钥'})
   const scope=req.headers['x-studio-space']
   if(!['demo','private'].includes(scope))return send(400,{error:'空间无效'})
   // Use the authenticated owner's device zone for calendar dates, never a client-supplied timestamp.
   const ownerDay=(now=new Date())=>today(now,req.headers['x-studio-time-zone'])
   const day=ownerDay()
   if(method==='GET'&&path==='/api/v1/revision')return send(200,{rev:db.prepare('SELECT rev FROM snapshots WHERE space=?').get(scope).rev,day})
   const s=get(scope,day)
   if(method==='POST'&&path==='/api/v1/receipt-link'){ensure(field,'本实例未配置独立填写服务');const c=JSON.parse((await body(req,512)).toString());return send(200,field.link(scope,c.id))}
   if(method==='GET'&&path==='/api/v1/state')return send(200,{state:s,day,receiver:field?.info()||null,models:engine.info,review:scope==='private'?engine.scheduled:null,reviewBlocked:scope==='private'&&!!review&&!engine.scheduled})
   if(method==='GET'&&/^\/api\/v1\/files\/blob_[a-z0-9_-]+$/i.test(path)){
    const key=path.split('/').at(-1)
    const f=db.prepare('SELECT bytes FROM files WHERE id=? AND space=?').get(key,scope)
    if(!f)return send(404,{error:'原件不存在'})
    res.setHeader('Content-Disposition','attachment');return send(200,Buffer.from(f.bytes),'application/octet-stream')
   }
   if(method==='POST'&&path==='/api/v1/files'){
    const bytes=await body(req,maxBlob);ensure(bytes.length,'空文件')
    const id='blob_'+randomUUID()
    db.prepare('INSERT INTO files VALUES (?,?,?)').run(id,scope,bytes)
    return send(201,{id})
   }
   if(method==='POST'&&['/api/v1/run','/api/v1/exam','/api/v1/digest','/api/v1/extract'].includes(path)){
    const cmd=JSON.parse((await body(req)).toString())
    const now=new Date()
    return send(200,await engine.work(scope,path.split('/').at(-1),cmd,false,ownerDay(now),today(now)))
   }
   if(method==='POST'&&['/api/v1/change','/api/v1/draft'].includes(path)){
    const input=JSON.parse((await body(req)).toString())
    const now=new Date(),on=ownerDay(now),current=get(scope,on)
    if(input.rev!==current.rev)return send(409,{error:'其他设备已更新，当前操作未写入。请先复制输入，再刷新。'})
    if(path.endsWith('/draft')){
      const job=byId(current.jobs,input.job),model=byId(models,input.provider)
      ensure(!job.packet.skill,'专业技能请通过带调用记录的 run 接口执行')
      ensure(input.confirm===true&&job.status!=='已采纳'&&!byId(current.projects,job.project).closed,'需要确认发送范围且项目在进行中')
      let answer
      try{answer=clean(await transport(model,instructions(job.packet)),32000)}
      catch{return send(502,{error:'模型未返回可用文本。任务与资料已保留，可改用手动方式。'})}
      return send(200,{answer,provider:model.id+' / '+model.model})
    }
    const c=input.command
    if(c.scheduledFor)ensure(scope==='private'&&engine.scheduled&&engine.scheduled.modelKey===c.scheduledFor,'定期复盘目标已变，请重新核实')
    if(c.type==='sk-deploy')ensure(engine.info.some(m=>m.key===c.model&&m.revision),'仅允许为配置有明确修订号的模型启用')
    if(engine.lock.has(scope))return send(409,{error:'模型正在处理当前版本，请稍后再保存'})
    for(const file of [c.file,c.preview,c.cover,c.avatar].filter(Boolean))ensure(db.prepare('SELECT 1 FROM files WHERE space=? AND id=?').get(scope,file),'附件不属于本空间')
    // An owner changing time zones cannot extend the lifetime of a reply link.
    if(c.type==='d-reply')ensure(Dispatch.canReceive(Dispatch.lookup(current,c.id),today(now)),'回单已交回或已过期，请刷新')
    const next=change(current,c,on,'i'+randomUUID())
    const result=db.prepare('UPDATE snapshots SET rev=?,data=? WHERE space=? AND rev=?').run(next.rev,JSON.stringify(next),scope,current.rev)
    if(!result.changes)return send(409,{error:'写入冲突，请刷新后重试'})
    return send(200,{state:next,day:on})
   }
   send(404,{error:'接口不存在'})
  }catch(e){send(400,{error:/^[\u4e00-\u9fff]/.test(e.message)?e.message:'输入无效，未完成请求'})}
 })
 // Opt-in application feature. No external job, host scheduler or background agent is installed.
 let reviewTick
 if(engine.scheduled)server.on('listening',()=>{
  const check=()=>engine.due().catch(()=>console.warn('复盘未完成，请查看工作台记录。'))
  reviewTick=setInterval(check,60000);reviewTick.unref();check()
 })
 if(field)server.once('listening',field.start)
 server.on('close',()=>{clearInterval(reviewTick);field?.close();db.close()})
 return server
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const key=process.env.STUDIO_KEY||randomBytes(24).toString('base64url')
 const folder=process.env.STUDIO_DATA||join(root,'../studio-skills-data')
 const models=process.env.STUDIO_MODELS?JSON.parse(readFileSync(process.env.STUDIO_MODELS,'utf8')):[]
 const review=process.env.STUDIO_REVIEW_FILE?JSON.parse(readFileSync(process.env.STUDIO_REVIEW_FILE,'utf8')):null
 const server=app({folder,key,models,publicOrigin:process.env.STUDIO_ORIGIN,review,staffPort:Number(process.env.STUDIO_STAFF_PORT||0),staffOrigin:process.env.STUDIO_STAFF_ORIGIN||''})
 server.listen(Number(process.env.PORT||4179),'127.0.0.1',()=>{
   console.log('设计所工作台  http://127.0.0.1:'+server.address().port)
   if(!process.env.STUDIO_KEY)console.log('本次访问密钥（只在本人设备输入，关闭服务后失效） '+key)
 })
}
