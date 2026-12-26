// The calculator can request an aggregate, never open a file. Only the host
// can resolve a request against a selection owned by this browser session.
import {isDate,shift} from '../domain.mjs'
import {exact} from './protocol.mjs'

export function messageCapability(project,prior,day){
 if(!project?.info().ready)return '本机未提供微信消息源。缺少来源时请说明，不要把任务数或空数组当作消息数。'
 const recent=prior.slice().reverse().find(r=>!oldProbe(r.reply))
 const source=recent?.open==='vault'||recent?.messageQuery||recent?.messageResult
 return (source?'上一轮使用的是微信资料库，接着问消息时沿用该来源。':'')+
  '本机另提供微信只读统计。用户要微信消息数量时直接使用 compute，code 仅返回 data.wechat.count(起始日,截止日,分组)。起止日为 YYYY-MM-DD，含两端，昨天为 '+shift(day,-1)+'。分组用 total、day 或 hour 字符串。统计本机快照全部会话的收发记录，不区分收发方向，不能按联系人或内容筛选。由本机处理选取资料和结果交付。lookup 的 vault 只查安装状态，不能给出统计。无来源上下文先询问，不能以任务数量替代消息。不要探查字段，调试对象不作为交付物。'
}

// Evaluate user transformations with a strict root, so a nonexistent dataset
// cannot be silently converted to [] or zero by optional chaining / ??.
function evaluate(data,fn,enabled){
 let request
 if(enabled){
  const count=(from,to=from,group='total',...extra)=>{
   if(request||extra.length)throw new TypeError('range')
   request=Object.freeze({source:'wechat',from,to,group})
   return request
  }
  Object.defineProperty(data,'wechat',{value:Object.freeze({count})})
 }
 const input=new Proxy(data,{get(obj,key){
  if(typeof key==='string'&&!(key in obj))throw new ReferenceError('dataset')
  return obj[key]
 }})
 // Formatting, including String(count(...)), must not discard the query.
 const result=fn(input)
 return request??result
}
export function queryProgram(code,enabled){
 return 'return ('+evaluate.toString()+')(data,function(data){\n'+code+'\n},'+!!enabled+')'
}
export function diagnostic(value){
 if(typeof value==='string'){
  const s=value.trim()
  if(!/^[\[{]/.test(s))return false
  try{value=JSON.parse(s)}catch{return false}
 }
 if(!value||typeof value!=='object')return false
 const keys=Array.isArray(value)?value:value.keys
 return Array.isArray(keys)&&['today','people','projects','tasks'].every(k=>keys.includes(k))
}
export function oldProbe(reply){
 if(typeof reply!=='string'||!reply)return false
 const at=reply.indexOf('{')
 return at>=0&&diagnostic(reply.slice(at))
}
export function makeQuery(value,format,zone){
 if(!exact(value,['source','from','to','group'])||value.source!=='wechat'||
  !isDate(value.from)||!isDate(value.to)||value.from>value.to||!['day','hour','total'].includes(value.group)||
  !['text','table'].includes(format))throw Error('bad_query')
 let timeZone
 try{timeZone=new Intl.DateTimeFormat('en',{timeZone:typeof zone==='string'&&zone.length<81?zone:undefined}).resolvedOptions().timeZone}
 catch{timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone}
 if(!/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(timeZone))throw Error('bad_query')
 return {from:value.from,to:value.to,group:value.group,format,timeZone}
}
const count=n=>Number.isSafeInteger(n)&&n>=0
export async function messageReport(project,session,q,ctx){
 const {from,to,group,format,timeZone}=q
 const when=from===to?from:from+' 至 '+to
 const pending=reply=>({reply,localResult:true,needsInput:true,messageQuery:q,open:'vault'})
 if(!project?.info().ready)return {reply:'这台电脑还没有可用的微信资料库，暂时无法统计。',needsInput:true,localResult:true}
 ctx.signal.throwIfAborted()
 ctx.step('核对微信快照和统计日期')
 let v
 try{
  if(!session)throw Error('expired')
  v=await project.query(session,'stats',{from,to,group,timeZone},ctx.signal)
 }catch(e){
  ctx.signal.throwIfAborted()
  if(e.message==='expired')return pending('还没选微信快照，暂时无法统计 '+when+' 的消息。选择含 snapshot-manifest.json 的快照文件夹后，我会接着统计。')
  if(e.message==='busy')return pending('微信资料库正在使用中，稍后可继续统计。')
  if(e.message==='snapshot'||e.message==='integrity')return pending('微信快照校验未通过，没能统计 '+when+' 的消息。请重新选择完整的快照。')
  throw e
 }
 ctx.signal.throwIfAborted()
 if(!count(v.total)||!count(v.chats)||v.total>0&&(!v.chats||!isDate(v.latest))||v.chats>v.total||!Array.isArray(v.buckets)||
  v.buckets.some(b=>!Array.isArray(b)||b.length!==2||typeof b[0]!=='string'||!count(b[1]))||
  group!=='total'&&v.buckets.reduce((n,b)=>n+b[1],0)!==v.total)throw Error('invalid_stats')
 if(!v.total&&(!v.latest||v.latest<from))return pending((v.latest?'这份快照最新一条消息在 '+v.latest+'。':'这份快照里没有可核对的消息。')+'无法确认 '+when+' 的消息数，请选择更新的快照。')
 if(!v.total&&v.partial)return pending('快照有缺失，无法确认 '+when+' 的消息数。请换一份完整快照。')
 if(!v.total&&v.earliest&&v.earliest>to)return pending('快照最早一条消息在 '+v.earliest+'，无法确认 '+when+' 的消息数。请换一份覆盖该日期的快照。')
 const caveat=v.partial?'快照有缺失，仅统计可读取的记录。':v.latest<to?'快照最新一条消息在 '+v.latest+'，仅统计已有记录。':v.earliest&&v.earliest>from?'快照最早一条消息在 '+v.earliest+'，仅统计已有记录。':''
 const result={localResult:true,messageResult:true}
 const headline=when+(v.total?' 微信收发共 '+v.total+' 条消息，涉及 '+v.chats+' 个会话。':' 的微信快照中没有消息记录。')
 const lines=[headline,caveat].filter(Boolean)
 if(format==='table'||group!=='total'){
  const rows=new Map(v.buckets)
  const periods=[]
  if(group==='day'&&(Date.parse(to)-Date.parse(from))<=10000*86400000){
   let date=from
   while(date<=to){
    const available=!(v.partial||date<v.earliest||date>v.latest)
    periods.push([date,String(rows.get(date)??(available?0:'未覆盖'))])
    if(date===to)break
    date=shift(date,1)
   }
  }else for(const [label,n] of v.buckets)periods.push([label,String(n)])
  const table=group==='total'?[['日期','消息条数','会话数'],[when,String(v.total),String(v.chats)]]:
   [[group==='day'?'日期':'时段','消息条数'],...periods]
  if(format==='table'||table.length>10){
   result.table=table
   result.columns=table[0]
  }else for(const [label,n] of table.slice(1))lines.push(label+'　'+n+(n==='未覆盖'?'':' 条'))
 }
 result.reply=lines.join(result.table?' ':'\n')
 return result
}
