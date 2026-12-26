import {validCall} from './agent-wire.mjs'
import {request} from 'node:https'
import {join} from 'node:path'
import {createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,sign,X509Certificate} from 'node:crypto'
import {writeFileSync,readFileSync,existsSync,lstatSync} from 'node:fs'
import {StringDecoder} from 'node:string_decoder'
import {MODEL,packet,validInput,accepted} from './protocol.mjs'

export const uid=()=>randomBytes(16).toString('hex')
const check=(ok,code='invalid')=>{if(!ok)throw Error(code)}
export function envelope(key,input){
 check(validInput(input))
 const v={key:createPublicKey(key).export({format:'der',type:'spki'}).toString('base64url'),nonce:uid(),ts:Date.now(),input}
 return {...v,signature:sign(null,packet(v),key).toString('base64url')}
}
export function conversationLink(folder,config){
 const {ip,port,cert,until}=config
 check(/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(ip)&&Number.isSafeInteger(port)&&port>1024&&port<65536&&Number.isSafeInteger(until)&&new X509Certificate(cert).checkIP(ip))
 const file=join(folder,'desk-device.pem')
 if(!existsSync(file)){
  const {privateKey}=generateKeyPairSync('ed25519')
  writeFileSync(file,privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'})
 }
 const s=lstatSync(file)
 check(s.isFile()&&s.nlink===1&&!(s.mode&0o077))
 const key=createPrivateKey(readFileSync(file))
 function send(input,delta,external){
  if(Date.now()>=until)throw Error('expired')
  const body=envelope(key,input)
  return new Promise((ok,no)=>{
   const signal=AbortSignal.any([external,AbortSignal.timeout(90000)])
   const fail=()=>no(Error(external.aborted?'cancel':'offline'))
   const req=request({hostname:ip,port,ca:cert,path:'/conversation',agent:false,rejectUnauthorized:true,method:'POST',
    headers:{'Content-Type':'application/json','Connection':'close'},minVersion:'TLSv1.2',signal},async r=>{
    try{
     check(r.statusCode===200,'binding')
     const decoder=new StringDecoder('utf8')
     let buffer='',bytes=0,out=null,chars=0
     for await(const chunk of r){
      bytes+=chunk.length;check(bytes<512000)
      buffer+=decoder.write(chunk)
      const lines=buffer.split('\n');buffer=lines.pop()
      for(const line of lines){
       const v=JSON.parse(line)
       if(v.error)throw Error(v.error)
       if(typeof v.text==='string'&&!out){
        chars+=v.text.length;check(chars<=12000)
        delta(v.text)
       }else{
        check(!out&&v.nonce===body.nonce&&v.model===MODEL&&v.until===until&&Number.isInteger(v.number)&&v.end)
        check(v.end.tool?(input.mode==='agent'?input.agent.active.includes(v.end.tool)&&validCall(v.end.tool,v.end.args):accepted(v.end.tool,v.end.args)):v.end.finished&&chars>0,'tool')
        out=v
       }
      }
     }
     check(!buffer&&!decoder.end()&&out,'truncated');ok(out)
    }catch(e){r.destroy();no(signal.aborted?Error('cancel'):e)}
   })
   req.on('error',fail);req.end(JSON.stringify(body))
  })
 }
 return {send,until,native:config.agentVersion===1}
}
