// Command line for the person who runs the relay: customers, limits, usage, and one real test call.
import {chmodSync,existsSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {openLedger,calendar,DAY} from './ledger.mjs'
import {CODE_PREFIX,CONFIG,KEY,LEDGER,TEMPLATE,home,load,placeholder,providerKey} from './config.mjs'
import {createRelay} from './relay.mjs'
import {table,thousands} from './table.mjs'
const REPO=fileURLToPath(new URL('../../',import.meta.url))
const HELP=`模型网关管理（数据目录 STUDIO_BRAIN_DIR，默认 ~/.studio-brain）

  init                                  建好数据目录和配置文件
  check [--loop]                        用厂商接口真实问一句，看快慢和工具调用是否可用（会产生少量费用）
  customer add <名称> [--days 365] [--daily 0] [--monthly 0] [--rpm 300] [--concurrency 8] [--label 显示名] [--file 路径]
  customer list
  customer renew <客户> [--days 365 | --until 2027-12-31]
  customer limit <客户> [--daily N] [--monthly N] [--rpm N] [--concurrency N]
  customer pause <客户> / resume <客户>
  customer rotate <客户> [--file 路径]     换新激活码，旧的立刻失效
  customer remove <客户> --yes
  usage [客户] [--month 2026-12]

  <客户> 写客户号（c_ 开头）或完整名称。用量可以写 200万。0 表示不限。
  启动网关：node operator/brain/relay.mjs`
const OPTIONS={days:'string',until:'string',daily:'string',monthly:'string',rpm:'string',concurrency:'string',label:'string',file:'string',month:'string',yes:'boolean',loop:'boolean'}
const USES={init:[],check:['loop'],usage:['month'],'customer add':['days','daily','monthly','rpm','concurrency','label','file'],'customer list':[],'customer renew':['days','until'],'customer limit':['daily','monthly','rpm','concurrency'],'customer pause':[],'customer resume':[],'customer rotate':['file'],'customer remove':['yes']}
function number(v,name){
 if(v===undefined)return undefined
 const m=/^(\d+(?:\.\d+)?)(万|亿)?$/.exec(String(v).replace(/[,，_\s]/g,'')),n=m?Math.round(Number(m[1])*(m[2]==='万'?1e4:m[2]==='亿'?1e8:1)):NaN
 if(!Number.isSafeInteger(n)||!m[2]&&m[1].includes('.'))throw Error('--'+name+' 要写整数，例如 2000000 或 200万')
 return n
}
export const activation=(config,customer,token)=>CODE_PREFIX+Buffer.from(JSON.stringify({e:config.public,m:config.model,k:token,n:customer.label||config.label,u:customer.until})).toString('base64url')
// For a build prepared for one customer. No `until` here: the relay already decides that, and a date baked into the
// customer's files would still say 「到期」 after a renewal.
export const bundled=(config,customer,token)=>({version:1,endpoint:config.public,model:config.model,key:token,label:customer.label||config.label,vision:config.vision,context:config.context,maxOutput:config.maxOutput})
// ---------- check ----------
const TOOL={type:'function',function:{name:'get_weather',description:'查某个城市现在的天气',parameters:{type:'object',properties:{city:{type:'string',description:'城市名'}},required:['city'],additionalProperties:false}}}
async function ask(base,token,messages){
 const t0=Date.now(),r=await fetch(base+'/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({messages,tools:[TOOL],tool_choice:'auto',max_tokens:4000,stream:true})})
 const out={status:r.status,first:0,ms:0,text:'',reasoning:'',calls:[],usage:null,finish:'',error:null,events:0}
 let rest=''
 const dec=new TextDecoder(),line=l=>{
  if(!l.startsWith('data:')||l.includes('[DONE]'))return
  let v;try{v=JSON.parse(l.slice(5))}catch{return}
  if(v.error){out.error=v.error;return}
  out.events++;out.first||=Date.now()-t0
  if(v.usage)out.usage=v.usage
  const c=v.choices?.[0],d=c?.delta||c?.message||{}
  out.text+=d.content||'';out.reasoning+=d.reasoning_content||d.reasoning||''
  for(const x of d.tool_calls||[]){const q=out.calls[x.index??0]||={id:'',name:'',args:''};if(x.id)q.id=x.id;if(x.function?.name)q.name=x.function.name;q.args+=x.function?.arguments||''}
  if(c?.finish_reason)out.finish=c.finish_reason
 }
 if(!/event-stream/.test(r.headers.get('content-type')||'')){const v=JSON.parse(await r.text());if(v.error)out.error=v.error;else line('data:'+JSON.stringify(v))}
 else{for await(const b of r.body){rest+=dec.decode(b,{stream:true});const p=rest.split('\n');rest=p.pop();p.forEach(l=>line(l.trim()))}line(rest.trim())}
 out.ms=Date.now()-t0
 return out
}
// Goes through a private copy of the relay, so the settings that will be used for customers are what gets tested.
export async function checkUpstream(config,key,{loop=false}={}){
 const db=openLedger(':memory:'),{token}=db.add({name:'自检',until:Date.now()+DAY,daily:0,perMinute:60,concurrency:2}),said=[]
 let why=''
 const server=createRelay({db,config:{...config,seconds:{...config.seconds,beat:7200}},key,onUpstream:v=>said.push(v),log:v=>{if(v.ev==='call')why=v.why||''}})
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)})
 const base='http://127.0.0.1:'+server.address().port,lines=[]
 const provider=()=>{const x=said.at(-1);if(!x)return why.startsWith('connect')?'连不上 '+new URL(config.upstream.endpoint).host+'（'+why+'）。先核对 upstream.endpoint 写得对不对，再看这台电脑能不能访问它':why&&'原因：'+why;const e=x.body?.error??x.body;return '厂商原话（状态 '+x.status+'）：'+(typeof e==='string'?e:JSON.stringify(e)||'').split(key).join('〔密钥〕').replace(/\s+/g,' ').slice(0,600)}
 try{
  const first=[{role:'user',content:'上海现在天气怎么样？用工具查。'}],a=await ask(base,token,first)
  if(a.error)return {ok:false,lines:['没有通过：'+a.error.message,...(provider()?[provider()]:[])]}
  let args=null;try{args=JSON.parse(a.calls[0]?.args||'')}catch{}
  const tool=a.calls[0]?.name==='get_weather'&&typeof args?.city==='string'
  lines.push('第一段内容 '+a.first+' 毫秒，全部完成 '+a.ms+' 毫秒，共 '+a.events+' 段'+(a.events<3?'（几乎没有分段，厂商可能没有真正流式返回）':''))
  lines.push('工具调用：'+(tool?'可用，参数完整':'没有按要求调用工具，这个模型或这组参数不适合做助手'))
  lines.push('用量统计：'+(a.usage?'有，输入 '+a.usage.prompt_tokens+' 输出 '+a.usage.completion_tokens:'厂商没有返回，会按字数估算'))
  lines.push('思考内容：'+(a.reasoning?'有 '+a.reasoning.length+' 字':'没有'))
  if(!loop||!tool)return {ok:tool,lines}
  // The second round is where wrong thinking settings show up: the earlier reasoning goes back with the tool result.
  const b=await ask(base,token,[...first,{role:'assistant',content:a.text||null,...(a.reasoning?{reasoning_content:a.reasoning}:{}),tool_calls:a.calls.map(c=>({id:c.id,type:'function',function:{name:c.name,arguments:c.args}}))},...a.calls.map(c=>({role:'tool',tool_call_id:c.id,content:'{"天气":"小雨","气温":9}'}))])
  const good=!b.error&&/9/.test(b.text)
  lines.push('工具结果回传：'+(good?'可用，'+b.ms+' 毫秒':b.error?'失败，'+b.error.message:'回答里没有用上工具结果'))
  if(b.error&&provider())lines.push(provider())
  return {ok:good,lines}
 }finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));db.close()}
}
// ---------- commands ----------
export async function main(argv,{env=process.env,out=console.log,tty=process.stdout.isTTY,now=Date.now}={}){
 if(!argv.length||['help','--help','-h'].includes(argv[0]))return out(HELP)
 let parsed
 try{parsed=parseArgs({args:argv,allowPositionals:true,options:Object.fromEntries(Object.entries(OPTIONS).map(([k,type])=>[k,{type}]))})}
 catch(e){throw Error('有一项参数不对：'+(/'(--?[^' ]+)/.exec(e.message)?.[1]||'')+'\n\n'+HELP)}
 const {values:v,positionals:p}=parsed,name=p[0]==='customer'?p.slice(0,2).join(' '):p[0],rest=p.slice(p[0]==='customer'?2:1),dir=home(env)
 if(!Object.hasOwn(USES,name))throw Error('没有这个命令\n\n'+HELP)
 const odd=Object.keys(v).find(k=>!USES[name].includes(k))
 if(odd)throw Error(name+' 不用 --'+odd)
 if(rest.length>1)throw Error('多写了内容：'+rest.slice(1).join(' ')+'。名称里有空格时用引号括起来')
 if(name==='init'){
  mkdirSync(dir,{recursive:true,mode:0o700})
  const file=join(dir,CONFIG)
  if(existsSync(file))throw Error('已经有配置了，没有改动：'+file)
  writeFileSync(file,JSON.stringify(TEMPLATE,null,1)+'\n',{mode:0o600,flag:'wx'})
  openLedger(join(dir,LEDGER)).close()
  return out('已建好 '+file+'\n接下来三步：\n1. 改 config.json 里的 public（客户访问的网址）、upstream.endpoint 和 upstream.model\n2. 把厂商密钥单独存成 '+join(dir,KEY)+'，再运行 chmod 600\n3. 运行 check 确认能用，再启动 relay.mjs')
 }
 const config=load(dir)
 if(name==='check'){
  out('正在向 '+new URL(config.upstream.endpoint).host+' 的 '+config.upstream.model+' 提一个小问题')
  const r=await checkUpstream(config,providerKey(dir,env),{loop:v.loop})
  out(r.lines.join('\n'));if(!r.ok)throw Error('这次检查没有通过')
  return
 }
 const day=calendar(config.zone),t=now(),db=openLedger(join(dir,LEDGER))
 const until=(from)=>{
  if(v.until!==undefined){
   if(v.days!==undefined)throw Error('--days 和 --until 只写一个')
   // Valid through the end of that day in the customers' zone.
   const noon=Date.parse(v.until+'T12:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(v.until)||Number.isNaN(noon))throw Error('--until 要写成 2027-12-31')
   let end=noon-36*36e5;while(day(end)<=v.until)end+=36e5
   while(day(end-6e4)>v.until)end-=6e4
   return end-1
  }
  const n=number(v.days,'days')??365;if(n<1||n>3660)throw Error('--days 要写 1 到 3660');return from+n*DAY
 }
 const caps=()=>({daily:number(v.daily,'daily'),monthly:number(v.monthly,'monthly'),perMinute:number(v.rpm,'rpm'),concurrency:number(v.concurrency,'concurrency')})
 const show=c=>c.name+'（'+c.id+'），'+(c.paused?'已停用，':'')+'到期 '+day(c.until)+'，每日 '+(c.daily?thousands(c.daily):'不限')+'，每月 '+(c.monthly?thousands(c.monthly):'不限')+'，每分钟 '+c.per_minute+' 次，同时 '+c.concurrency+' 个'
 const target=()=>{if(!rest[0])throw Error('写上客户号或名称，例如 customer '+name.slice(9)+' c_1a2b3c4d5e');return rest[0]}
 function hand(make){
  if(placeholder(config))throw Error('config.json 里的 public 还是示例网址，激活码会指向一个不存在的地址')
  if(v.file&&existsSync(resolve(v.file)))throw Error('文件已经存在，没有覆盖：'+resolve(v.file))
  if(v.file&&!v.file.endsWith('.local.json')&&resolve(v.file).startsWith(REPO)&&existsSync(join(REPO,'.git')))throw Error('这个位置在代码仓库里，文件里又有客户的令牌。文件名要以 .local.json 结尾，才不会被一起提交')
  if(!v.file&&!tty&&env.STUDIO_ISSUE_TO_PIPE!=='yes')throw Error('激活码只在终端里显示，避免写进日志。确实需要的话设 STUDIO_ISSUE_TO_PIPE=yes')
  const file=v.file&&resolve(v.file)
  // The place is taken before the ledger changes: a folder that is not there must not cost a customer his code.
  if(file)try{writeFileSync(file,'',{mode:0o600,flag:'wx'})}catch(e){throw Error('这个位置写不进去，没有做任何改动：'+file+'（'+(e.code==='ENOENT'?'文件夹不存在':e.code)+'）')}
  let made;try{made=make()}catch(e){if(file)rmSync(file,{force:true});throw e}
  const {customer,token}=made
  out(show(customer))
  if(!file)return out('激活码只显示这一次，私下发给客户，让他填进工作台「设置 → 助手」：\n'+activation(config,customer,token))
  writeFileSync(file,JSON.stringify(bundled(config,customer,token),null,1)+'\n');chmodSync(file,0o600)
  out('已写好 '+file+'。文件名改成 brain-model.local.json，放进给这位客户的「程序」文件夹。里面有他的令牌，别放进给别人的包')
 }
 try{
  if(name==='customer add'){
   if(!rest[0])throw Error('写上客户名称，例如 customer add 青禾商行')
   const c=caps(),d=config.limits
   return hand(()=>db.add({name:rest[0],label:v.label,until:until(t),daily:c.daily??d.daily,monthly:c.monthly??d.monthly,perMinute:c.perMinute??d.perMinute,concurrency:c.concurrency??d.concurrency},t))
  }
  if(name==='customer rotate'){const id=target();db.find(id);hand(()=>db.rotate(id));return out('旧激活码已经失效')}
  if(name==='customer list'){
   const list=db.list(),today=day(t)
   if(!list.length)return out('还没有客户。用 customer add 名称 开通第一位')
   return out(table(list,[['客户号',c=>c.id],['名称',c=>c.name],['状态',c=>c.paused?'停用':c.until<=t?'到期':'正常'],['到期',c=>day(c.until)],['今日用量',c=>thousands(db.used(c.id,today)),true],['每日上限',c=>c.daily?thousands(c.daily):'不限',true],['本月用量',c=>thousands(db.used(c.id,today.slice(0,8)+'01',today)),true],['最近使用',c=>c.last?day(c.last):'未用过']]))
  }
  if(name==='customer renew'){
   const c=db.find(target()),end=until(Math.max(c.until,t))
   if(end<=t)throw Error('这个日期已经过去了，没有改动。想让他先停下来，用 customer pause')
   const next=db.renew(c.id,end)
   out('已续期：'+show(next))
   return out('不用给客户换激活码，他的工作台会自己来核对新的到期日。他那里已经显示到期的，过一分钟刷新页面就好')
  }
  if(name==='customer limit')return out('已改：'+show(db.limit(target(),caps())))
  if(name==='customer pause'||name==='customer resume')return out((name.endsWith('pause')?'已停用：':'已恢复：')+show(db.pause(target(),name.endsWith('pause'))))
  if(name==='customer remove'){
   const c=db.find(target())
   if(!v.yes)throw Error('删除后「'+c.name+'」的激活码立刻失效，名称和额度都不留，只剩匿名的用量数字。确定就加上 --yes；只是暂停用 customer pause')
   db.remove(c.id);return out('已删除 '+c.name+'（'+c.id+'）')
  }
  const month=v.month??day(t).slice(0,7)
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('--month 要写成 2026-12')
  const cols=[['次数',r=>thousands(r.calls),true],['没成功',r=>thousands(r.failed),true],['输入',r=>thousands(r.input),true],['其中缓存',r=>thousands(r.cached),true],['输出',r=>thousands(r.output),true],['计入额度',r=>thousands(r.counted),true],['估算的次数',r=>thousands(r.estimated),true]]
  if(rest[0]){
   const c=db.find(rest[0]),rows=db.days(c.id,month)
   return out(c.name+' '+month+'\n'+(rows.length?table(rows,[['日期',r=>r.day],...cols]):'这个月没有用过'))
  }
  const rows=db.month(month)
  if(!rows.length)return out(month+' 还没有用量')
  const sum=rows.reduce((a,r)=>{for(const k of ['calls','failed','input','cached','output','counted','estimated'])a[k]=(a[k]||0)+r[k];return a},{id:'',name:'合计',days:''})
  out(month+'\n'+table([...rows,sum],[['客户号',r=>r.id],['名称',r=>r.name],['用了几天',r=>r.days,true],...cols]))
 }finally{db.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 process.umask(0o077)
 main(process.argv.slice(2)).catch(e=>{console.error(/[\u4e00-\u9fff]/.test(e.message)?e.message:'没有完成：'+(e.code||e.message));process.exitCode=1})
}
