// Dedicated single-device relay. The owner is provisioned before first use.
// Only request IDs and nonces live on disk. Model content is never logged.
import {DatabaseSync} from 'node:sqlite'
import {X509Certificate} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {isIPv4} from 'node:net'
import {passage,serve,stream,halt} from './service.mjs'
import {facts,upstream} from '../provider.mjs'

export function replayLedger(file){
 const db=new DatabaseSync(file,{timeout:3000})
 db.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY, at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS seen_at ON seen(at)')
 const prune=db.prepare('DELETE FROM seen WHERE at<?'),put=db.prepare('INSERT OR IGNORE INTO seen(id,at) VALUES(?,?)')
 const remember=(nonce,id,now)=>{
  db.exec('BEGIN IMMEDIATE')
  try{
   // The signature clock tolerance is 90s in each direction, and a request may take five minutes to come in.
   prune.run(now-600000)
   const ok=!!put.run(nonce,now).changes&&!!put.run(id,now).changes
   db.exec(ok?'COMMIT':'ROLLBACK')
   return ok
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 return {remember,close:()=>db.close()}
}
export function deviceServer({addr,peer,port,device,certificate,key,secret,folder,log}){
 const tail=ip=>isIPv4(ip)&&/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)
 if(!tail(addr)||!tail(peer)||addr===peer||!Number.isSafeInteger(port)||port<1024||port>65535||!/^[a-f0-9]{64}$/.test(device))throw Error('invalid binding')
 if(!secret||/\s/.test(secret))throw Error('credential missing')
 const cert=new X509Certificate(certificate),until=Date.parse(cert.validTo)
 if(!cert.checkIP(addr)||!Number.isSafeInteger(until)||until<=Date.now())throw Error('certificate')
 const db=replayLedger(join(folder,'requests.sqlite'))
 const pass=passage({peer,device,until,remember:db.remember,provider:(i,emit,sig)=>stream(secret,i,emit,sig),log})
 const server=serve({key,cert:certificate},peer,pass)
 server.once('close',()=>db.close())
 return server
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 process.umask(0o077)
 upstream();facts()   // a mistake in the settings stops the start, not the boss's first question
 const [addr,peer,p,device]=process.argv.slice(2)
 const load=name=>readFileSync(join(process.env.CREDENTIALS_DIRECTORY,name))
 const server=deviceServer({addr,peer,port:Number(p),device,certificate:load('public'),key:load('identity'),
  secret:load('provider').toString().trim(),folder:process.env.STATE_DIRECTORY,
  log:({status,why,model,ms,count})=>console.log(JSON.stringify({status,why,model,ms,count}))})
 const stop=()=>halt(server)
 process.once('SIGTERM',stop);process.once('SIGINT',stop)
 server.listen(Number(p),addr)
}
