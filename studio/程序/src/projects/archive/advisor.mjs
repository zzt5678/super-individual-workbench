import {request} from 'node:https'
import {join} from 'node:path'
import {createPrivateKey,createPublicKey,randomBytes,generateKeyPairSync,sign,X509Certificate} from 'node:crypto'
import {writeFileSync,readFileSync,existsSync,lstatSync} from 'node:fs'
import {acceptRoute,model,DAY,payload,validFacts,project} from './recipe.mjs'
const code=v=>{throw Error(v)}
const device=folder=>{
 const f=join(folder,'device.pem')
 if(!existsSync(f)){
  const pair=generateKeyPairSync('ed25519')
  writeFileSync(f,pair.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'})
 }
 const s=lstatSync(f)
 if(!s.isFile()||s.nlink!==1||s.mode&0o077)code('device')
 return createPrivateKey(readFileSync(f))
}
export function signed(key,facts){
 if(!validFacts(facts))code('invalid')
 const device=createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url')
 const data={device,nonce:randomBytes(16).toString('hex'),stamp:Date.now(),facts}
 return {...data,signature:sign(null,payload(data),key).toString('base64url')}
}
export function localAdvisor(folder,config){
 const {ip,port,cert}=config
 if(!/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(ip)||!Number.isSafeInteger(port)||port<1025||port>65535||!new X509Certificate(cert).checkIP(ip))code('invalid')
 const key=device(folder)
 function call(path,q,external,max){
  return new Promise((resolve,reject)=>{
   const fail=()=>reject(Error('offline'))
   const signal=AbortSignal.any([external,AbortSignal.timeout(42000)])
   const req=request({hostname:ip,port,path,method:q?'POST':'GET',ca:cert,rejectUnauthorized:true,agent:false,minVersion:'TLSv1.2',signal,
    headers:{'Content-Type':'application/json','Connection':'close'}},r=>{
     const data=[];let n=0
     r.on('data',b=>{n+=b.length;if(n>max){r.destroy();fail()}else data.push(b)})
     r.on('error',fail)
     r.on('end',()=>{
      const buffer=Buffer.concat(data)
      if(r.statusCode===200)return resolve(buffer)
      let issue
      try{issue=JSON.parse(buffer)}catch{}
      const problem=['device','clock','closed','rate','busy','model','source','integrity'].includes(issue?.error)?issue.error:'offline'
      reject(Object.assign(Error(problem),{until:issue?.until,calls:issue?.calls}))
     })
    })
   req.on('error',fail)
   req.end(q?JSON.stringify(q):undefined)
  })
 }
 return {
  async choose(f,signal){
   const q=signed(key,f)
   const out=JSON.parse((await call('/plan',q,signal,4096)).toString('utf8'))
   if(out.nonce!==q.nonce||out.model!==model||!Number.isSafeInteger(out.number)||out.number<1||!Number.isSafeInteger(out.until)||out.until<=Date.now()||out.until>Date.now()+DAY+90000||!acceptRoute(f,{route:out.route}))code('model')
   return {route:out.route,model,until:out.until,number:out.number}
  },
  module(name,signal){
   if(!Object.hasOwn(project.files,name))code('invalid')
   return call('/module/'+name,null,signal,65536)
  }
 }
}
