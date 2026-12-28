// Run on a computer that already uses the service, before and after an update of it:
//   node operator/chat/check.mjs                  the service the workbench uses
//   node operator/chat/check.mjs --port 24572     a second one at the same address, tried before it takes over
//   node operator/chat/check.mjs --who            this computer's line for the service's list of activation codes
// It asks as that computer does (its own key, its own conversation.local.json) and says in plain words what works. Nothing
// it prints holds an address, a key or a code. A few short questions and one long one go to the model, all made up.
import {readFileSync,existsSync,mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {deflateSync,crc32} from 'node:zlib'
import {createHash,createPrivateKey,createPublicKey} from 'node:crypto'
import {parseArgs} from 'node:util'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {conversationLink,uid} from '../../studio/程序/src/desk/link.mjs'
import {defaultDataDir} from '../../studio/程序/src/datadir.mjs'
import {started} from './service.mjs'

const WHY={invalid:'服务不认这种格式',busy:'服务说太忙',rate:'服务说太频繁',expired:'授权到期，或者来的地址不对',clock:'两台机器的时间差太多',binding:'服务不认这台电脑',duplicate:'服务说重复了',
 tool:'工具调用不合规矩',truncated:'回答不完整',context:'内容太长',request:'请求被退回',reasoning:'缺了以前的思考内容',quota:'厂商账户没钱了',network:'服务连不上厂商',timeout:'等太久',model:'厂商没有这个模型',provider:'厂商那边出错',offline:'连不上服务',cancel:'等了两分钟没回完'}
const say=e=>(WHY[e?.message]||'没料到的错')+'（'+String(e?.message||e).slice(0,60)+'）'
const need=(ok,why)=>{if(!ok)throw Object.assign(Error(why),{plain:true})}
// One plain red square, for a model that can see.
function red(n=64){
 const part=(type,data)=>{const b=Buffer.concat([Buffer.from(type),data]),o=Buffer.alloc(b.length+8);o.writeUInt32BE(data.length,0);b.copy(o,4);o.writeUInt32BE(crc32(b),b.length+4);return o}
 const head=Buffer.alloc(13);head.writeUInt32BE(n,0);head.writeUInt32BE(n,4);head.set([8,2],8)
 const row=Buffer.concat([Buffer.from([0]),Buffer.alloc(n*3,Buffer.from([220,20,20]))])
 return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),part('IHDR',head),part('IDAT',deflateSync(Buffer.concat(Array(n).fill(row)))),part('IEND',Buffer.alloc(0))]).toString('base64')
}
const STOCK={type:'function',function:{name:'stock',description:'查仓库里一样东西还剩多少',parameters:{type:'object',properties:{name:{type:'string'}},required:['name']}}}
export async function check({send,stranger=null,tell=console.log,long=150000,wait=120000}){
 let bad=0,facts=null,last='',refused='',waited=false
 const old=text=>({id:uid(),text,history:[],mode:'general',style:'简洁',status:'unknown',trial:0}),native=(messages,more={})=>({id:uid(),mode:'native',messages,tools:[],tool_choice:'none',...more}),user=content=>({role:'user',content})
 const ask=async(input,signal=AbortSignal.timeout(wait))=>{
  const out={text:'',reasoning:null,calls:[]}
  await send(input,l=>{
   if(typeof l==='string'){out.text+=l;return}
   out.text+=l.d?.content||'';const r=l.d?.reasoning_content;if(r!==undefined)out.reasoning=(out.reasoning||'')+r
   for(const [n,c] of (l.d?.tool_calls||[]).entries()){const k=c.index??n,x=out.calls[k]||={id:'',type:'function',function:{name:'',arguments:''}};x.id||=c.id||'';x.function.name+=c.function?.name||'';x.function.arguments+=c.function?.arguments||''}
  },signal)
  return out
 }
 const step=async(name,job)=>{const t=Date.now();try{const more=await job();tell('过    '+name+(more?'：'+more:'')+'  '+((Date.now()-t)/1000).toFixed(1)+' 秒');last='';return true}catch(e){bad++;last=e.message;waited||=e.message==='cancel';tell('没过  '+name+'：'+(e.plain?e.message:say(e)));return false}}
 await step('1.8 的格式照样答',async()=>{need((await ask(old('只回复一个字：好'))).text.trim(),'没有回答')})
 if(last==='offline'){tell('\n连不上服务：它没起来、端口没开、这台电脑没连上专用网络，或者启动命令第二格写的不是这台电脑的地址（那样服务记录里有 other_address）。后面的没有再试。');return {bad,native:false,facts}}
 const knows=await step('认得新格式，说得出自己的本事',async()=>{
  facts=(await send({id:uid(),mode:'facts'},()=>{},AbortSignal.timeout(wait))).end.facts;need(facts?.native,'没有说明自己')
  return '一次能装 '+facts.context+' 词元，最多写 '+facts.maxOutput+'，同时 '+facts.atOnce+' 件，'+(facts.vision?'能看图':'不看图')
 })
 refused=last
 if(knows){
  await step('新格式的问题',async()=>{need((await ask(native([user('只回复一个字：好')]))).text.trim(),'没有回答')})
  await step('用工具查一次，再接着答',async()=>{
   const talk=[user('糯米还剩几袋？用工具查，查到再告诉我。')],a=await ask(native(talk,{tools:[STOCK],tool_choice:'auto'})),calls=a.calls.filter(Boolean)
   need(calls.length&&calls.every(c=>c.id&&c.function.name==='stock'),'没有用工具')
   talk.push({role:'assistant',content:a.text||null,tool_calls:calls,...(a.reasoning!==null?{reasoning_content:a.reasoning}:{})},...calls.map(c=>({role:'tool',tool_call_id:c.id,content:'还剩 320 袋'})))
   need((await ask(native(talk,{tools:[STOCK],tool_choice:'auto'}))).text.includes('320'),'查到的数没用上')
  })
  await step('四件事同时问',async()=>{const r=await Promise.all([11,12,13,14].map(n=>ask(native([user('只回复这个数：'+n)])).then(a=>a.text.includes(n))));need(r.every(Boolean),'有的没答对')})
  await step('一次给 '+Math.round(long/10000)+' 万字',async()=>{
   const line='这一行是凑长度的，没有要紧的内容。',many=n=>line.repeat(Math.ceil(n/line.length))
   need((await ask(native([user(many(long/2)+'\n仓库的门牌号是 7319。\n'+many(long/2)+'\n\n上面写的仓库门牌号是多少？只回复数字。')]))).text.includes('7319'),'没找到中间那句话')
  })
  await step('说到一半停下，马上能再问',async()=>{
   const c=new AbortController();let begun=false
   const job=send(native([user('从一数到两百，用逗号隔开')]),l=>{if(!begun&&(l.d?.content||l.d?.reasoning_content)){begun=true;c.abort()}},AbortSignal.any([c.signal,AbortSignal.timeout(wait)])).then(()=>{},()=>{})
   await job;need(begun,'还没开始说就断了');need((await ask(native([user('只回复一个字：好')]))).text.trim(),'没有回答')
  })
  if(facts.vision)await step('看图',async()=>{need(/红|red/i.test((await ask(native([{role:'user',content:[{type:'text',text:'这张图是什么颜色？只回复颜色。'},{type:'image_url',image_url:{url:red()}}]}]))).text),'颜色没看对')})
 }
 if(stranger)await step('没有激活码的陌生电脑进不来',async()=>{
  let got='';try{await stranger({id:uid(),mode:'facts'},()=>{},AbortSignal.timeout(wait));got='让它进来了'}catch(e){if(!['binding','expired'].includes(e.message))got=knows?say(e):'前面没通，这一项没法判断'}
  need(!got,got)
 })
 const END={invalid:'现在答话的还是旧服务，或者前面有一层把新格式拦了。',binding:'服务不认这台电脑：名单里没有它、指纹写错了，或者这个激活码已经归了别的电脑。看服务记录里的 why。',
  clock:'两台机器的时间差了一分半钟以上，先把时间对准。',expired:'证书到期了。'}
 tell('\n'+(!bad?'全过了。':!knows&&END[refused]||waited&&'等了两分钟没有回完：多半是厂商那边太慢，或者服务连不上厂商。'||'有 '+bad+' 项没过。旧服务先别动，看服务记录里的 why。'))
 return {bad,native:knows,facts}
}
// Every folder on this computer that holds a device key: the double-click edition and the Mac app keep one each. A data
// folder of its own (STUDIO_DATA) goes first when it has a key; without one the workbench uses the usual place, and so does this.
export function keys(env=process.env,usual=defaultDataDir({env:{...env,STUDIO_DATA:''}})){
 const own=env.STUDIO_DATA&&defaultDataDir({env});if(own&&existsSync(join(own,'desk-device.pem')))return [{folder:own,print:printOf(own)}]
 const home=usual
 let near=[];try{near=readdirSync(dirname(home)).filter(n=>/^studio-?workbench/i.test(n)).map(n=>join(dirname(home),n))}catch{}
 const all=[...new Set([home,...near])].filter(d=>existsSync(join(d,'desk-device.pem'))).map(folder=>({folder,print:printOf(folder)}))
 return all.filter((k,i)=>all.findIndex(o=>o.print===k.print)===i)
}
const sha=v=>createHash('sha256').update(v).digest('hex')
const printOf=folder=>sha(createPublicKey(createPrivateKey(readFileSync(join(folder,'desk-device.pem')))).export({format:'der',type:'spki'}))
if(started(import.meta.url)){
 const stop=text=>{console.error(text);process.exit(2)}
 let o;try{o=parseArgs({options:{config:{type:'string'},data:{type:'string'},long:{type:'string'},port:{type:'string'},who:{type:'boolean'}}}).values}catch{stop('不认识这个写法。能用的有：--port 端口、--who、--data 文件夹、--config 文件、--long 字数。')}
 if(o.port&&!(Number(o.port)>1024&&Number(o.port)<65536))stop('--port 后面写一个 1025 到 65535 的端口。')
 const file=o.config||fileURLToPath(new URL('../../studio/程序/conversation.local.json',import.meta.url))
 // What the parser says about a broken file can hold a piece of it, so its words are not passed on.
 let config;try{config={...JSON.parse(readFileSync(file,'utf8')),...(o.port?{port:Number(o.port)}:{})}}catch{stop('conversation.local.json 没找到，或者格式坏了，读不出来。')}
 // A key made up on the spot would be a new computer, and might be the one the code gets tied to. With two keys on this
 // computer the wrong one would pass here while the workbench is turned away: then the person has to say which.
 let found;try{found=o.data?[{folder:o.data,print:printOf(o.data)}]:keys()}catch{stop('设备密钥读不出来。--data 后面写工作台数据文件夹的完整位置。')}
 if(!found.length)stop('这台电脑还没有设备密钥。先打开一次工作台，问助手一句话，再来核对。')
 if(found.length>1)stop('这台电脑上有两把不同的设备密钥，分不清工作台用的是哪一把：\n'+found.map(k=>'  '+k.folder).join('\n')+'\n用 Mac App 的，是名字带 Conversation 的那个文件夹；双击文件夹里图标打开的，是 StudioWorkbench。\n加上 --data "文件夹" 再运行一次。')
 const [{folder:data,print}]=found
 if(o.who){
  // Neither gives anything away: the SHA-256 of a long random code, and of a public key.
  if(!config.activation)console.error('这份配置里没有激活码，下面只有这台电脑的指纹，不能直接写进名单。')
  console.log([config.activation&&sha(config.activation),print].filter(Boolean).join(' '));process.exit(0)
 }
 const empty=mkdtempSync(join(tmpdir(),'stranger-')),{activation,...bare}=config   // the stranger comes without the code, so that it can never be the one tied to it
 let lines;try{lines=[conversationLink(data,config).send,conversationLink(empty,bare).send]}catch{rmSync(empty,{recursive:true,force:true});stop('conversation.local.json 里的地址、端口、证书或期限不对。')}
 try{const r=await check({send:lines[0],stranger:lines[1],long:Number(o.long)||undefined});process.exitCode=r.bad?1:0}
 finally{rmSync(empty,{recursive:true,force:true})}
}
