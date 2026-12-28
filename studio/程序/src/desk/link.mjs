import {request} from 'node:https'
import {join} from 'node:path'
import {createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,sign,X509Certificate} from 'node:crypto'
import {writeFileSync,readFileSync,existsSync,lstatSync,chmodSync} from 'node:fs'
import {StringDecoder} from 'node:string_decoder'
import {MODEL,packet,validNative,isNative} from './protocol.mjs'
import {validOld,accepted,validCall} from './agent-wire.mjs'

export const uid=()=>randomBytes(16).toString('hex')
const check=(ok,code='invalid')=>{if(!ok)throw Error(code)}
// However long an answer takes, it is waited for. Only a line on which nothing at all arrives for this long is dead.
const SILENT=15*60000,ENDLESS=256*1024*1024
// A native answer says every ten seconds that it is alive. Once it has begun, a minute and a half without a word means the line is gone.
const LOST=90000
// Reaching the service at all: on a private network an answer comes at once, or the other side is not there.
const REACH=10000
export function envelope(key,input){
 check(isNative(input)?validNative(input):validOld(input))
 const v={key:createPublicKey(key).export({format:'der',type:'spki'}).toString('base64url'),nonce:uid(),ts:Date.now(),input}
 return {...v,signature:sign(null,packet(v),key).toString('base64url')}
}
export function conversationLink(folder,config,{reach=REACH,silent=SILENT}={}){
 const {ip,port,cert,until}=config
 check(/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(ip)&&Number.isSafeInteger(port)&&port>1024&&port<65536&&Number.isSafeInteger(until)&&new X509Certificate(cert).checkIP(ip))
 const file=join(folder,'desk-device.pem')
 if(!existsSync(file)){
  const {privateKey}=generateKeyPairSync('ed25519')
  writeFileSync(file,privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'})
 }
 // Copied from another disk the key may be readable for everybody. That is put right here instead of being refused.
 let s=lstatSync(file);if(process.platform!=='win32'&&s.isFile()&&s.nlink===1&&s.mode&0o077){chmodSync(file,0o600);s=lstatSync(file)}
 check(s.isFile()&&s.nlink===1&&(process.platform==='win32'||!(s.mode&0o077)))   // Windows has no such bits; the user's own folder protects it there
 const key=createPrivateKey(readFileSync(file))
 // delta gets the text of an answer piece by piece; for a native request it gets the lines themselves ({facts}, {d,f,u}).
 function send(input,delta,external){
  const whole=isNative(input)
  if(Date.now()>=until)throw Error('expired')
  const body=envelope(key,input),all=Buffer.from(JSON.stringify(body))
  return new Promise((ok,no)=>{
   const idle=new AbortController(),signal=AbortSignal.any([external,idle.signal]);let timer=null,begun=false
   const beat=()=>{clearTimeout(timer);timer=setTimeout(()=>idle.abort(),begun?LOST:silent);timer.unref?.()},over=()=>{clearTimeout(timer);clearTimeout(near)},near=setTimeout(()=>idle.abort(),reach);beat()
   const fail=()=>{over();no(Error(external.aborted?'cancel':'offline'))}
   const req=request({hostname:ip,port,ca:cert,path:'/conversation',agent:false,rejectUnauthorized:true,method:'POST',
    headers:{'Content-Type':'application/json','Content-Length':all.length,'Connection':'close',...(config.activation?{'X-Studio-Activation':config.activation}:{})},minVersion:'TLSv1.2',signal},async r=>{
    try{
     // In front of an older service a new shape can also fail as a plain refused request. Whatever stands in front of a
     // service has words of its own for 「it is not running」 and 「too big」; neither is the fault of this computer.
     check(r.statusCode===200,r.statusCode>=500||r.statusCode===408?'offline':r.statusCode===413?'context':whole&&[400,404,405,415,422].includes(r.statusCode)?'invalid':'binding')
     const decoder=new StringDecoder('utf8')
     let buffer='',bytes=0,out=null,chars=0
     for await(const chunk of r){
      beat();bytes+=chunk.length;check(bytes<ENDLESS)
      buffer+=decoder.write(chunk)
      const lines=buffer.split('\n');buffer=lines.pop()
      for(const line of lines){
       const v=JSON.parse(line)
       if(v.error)throw Error(v.error)
       if(whole&&!v.end){
        check(!out);if(!begun){begun=true;beat()}
        if(!v.beat){if(v.d||v.f)chars++;delta(v)}
       }else if(typeof v.text==='string'&&!out){
        chars+=v.text.length
        delta(v.text)
       }else{
        check(!out&&v.nonce===body.nonce&&v.model===MODEL&&v.until===until&&Number.isInteger(v.number)&&v.end,whole?'truncated':'invalid')
        if(whole)check(v.end.finished&&(input.mode==='facts'?!!v.end.facts:chars>0),'truncated')
        else check(v.end.tool?(input.mode==='agent'?input.agent.active.includes(v.end.tool)&&validCall(v.end.tool,v.end.args):accepted(v.end.tool,v.end.args)):v.end.finished&&chars>0,'tool')
        out=v
       }
      }
     }
     check(!buffer&&!decoder.end()&&out,'truncated');ok(out)
    }catch(e){r.destroy();no(external.aborted?Error('cancel'):idle.signal.aborted?Error('offline'):e)}finally{over()}
   })
   req.on('socket',s=>s.once('secureConnect',()=>clearTimeout(near)))
   req.on('error',fail)
   // Every piece the line takes is a sign of life too: many pictures on a slow line may need longer than that.
   let sent=0;const more=e=>{if(e)return;if(sent)beat();const part=all.subarray(sent,sent+=65536);if(sent<all.length)req.write(part,more);else req.end(part)};more()
  })
 }
 return {send,until,native:config.agentVersion===1}
}
