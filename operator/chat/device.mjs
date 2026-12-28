// Relay for computers known by their own key: one fingerprint registered beforehand, or a list of activation codes, each of
// which is tied to the first computer that uses it. Only request IDs, nonces and those ties live on disk. Model content is
// never logged.
import {DatabaseSync} from 'node:sqlite'
import {X509Certificate,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {isIPv4} from 'node:net'
import {passage,serve,native,halt,from,started} from './service.mjs'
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
 return {remember,close:()=>db.close(),db}
}
const HEX=/^[a-f0-9]{64}$/,sha=s=>createHash('sha256').update(s).digest('hex')
// The list holds no code, only its SHA-256, one a line. A second word on the line is the fingerprint of the computer it
// already belongs to; `#` starts a remark. A line taken out ends that computer's access at the next start.
export function activationList(text){
 const list=new Map()
 for(const [i,line] of String(text).split(/\r?\n/).entries()){
  const [code,device='',...more]=line.replace(/#.*/,'').trim().split(/\s+/);if(!code)continue
  if(!HEX.test(code)||device&&!HEX.test(device)||more.length||list.has(code))throw Error('activation list, line '+(i+1))
  list.set(code,device)
 }
 if(!list.size)throw Error('activation list is empty')
 return list
}
// admit: whether the computer with this key may ask. The code counts once: after that the key alone is asked for.
// known: a guess before the signature is checked, only to decide how much is listened to (service.mjs, KNOCK).
export function bindings(db,list,log=()=>{}){
 db.exec('CREATE TABLE IF NOT EXISTS bound(code TEXT PRIMARY KEY, device TEXT NOT NULL, at INTEGER NOT NULL)')
 const mine=db.prepare('SELECT code FROM bound WHERE device=?'),tie=db.prepare('INSERT OR IGNORE INTO bound(code,device,at) VALUES(?,?,?)')
 // What the list says about a computer goes before what was tied earlier, and stays when the list is tidied up later.
 const give=db.prepare('INSERT INTO bound(code,device,at) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET device=excluded.device,at=excluded.at WHERE device<>excluded.device')
 for(const [code,device] of list)if(device)give.run(code,device,Date.now())
 const ours=print=>mine.all(print).some(r=>list.has(r.code)),settled=new Set()
 const known=(code,print='')=>!!code&&list.has(sha(code))||!!print&&ours(print)
 const admit=(print,code,now)=>{
  const c=code?sha(code):''
  // A computer that is known already and brings a new code takes that one too, or somebody else could.
  const got=list.has(c)&&!settled.has(c)&&tie.run(c,print,now).changes>0;if(list.has(c))settled.add(c)
  if(got){log({status:'bound',who:print.slice(0,8)});return true}
  if(ours(print))return true
  log({status:'refused',why:!code?'no_code':!list.has(c)?'unknown_code':'code_in_use',who:print.slice(0,8)})
  return false
 }
 return {admit,known}
}
// Computers that still run 1.8 are served as well, unless the operator says that there are none left.
export const olds=async(env=process.env)=>env.STUDIO_CHAT_OLD?.trim()==='off'?null:(await import('./old18.mjs')).old18
export function deviceServer({addr,peer,port,device,activations='',certificate,key,secret,folder,log,old=null}){
 const tail=ip=>isIPv4(ip)&&from('tailnet',ip),list=device==='activation'?activationList(activations):null
 if(!tail(addr)||peer!=='tailnet'&&!tail(peer)||addr===peer||!Number.isSafeInteger(port)||port<1024||port>65535||!list&&!HEX.test(device))throw Error('invalid binding')
 if(!secret||/\s/.test(secret))throw Error('credential missing')
 const cert=new X509Certificate(certificate),until=Date.parse(cert.validTo)
 if(!cert.checkIP(addr)||!Number.isSafeInteger(until)||until<=Date.now())throw Error('certificate')
 const db=replayLedger(join(folder,'requests.sqlite'))
 const pass=passage({peer,...(list?bindings(db.db,list,log):{device}),until,remember:db.remember,provider:(i,emit,sig)=>native(secret,i,emit,sig),old:old?.(secret),log})
 const server=serve({key,cert:certificate},peer,pass)
 server.once('close',()=>db.close())
 return server
}
if(started(import.meta.url)){
 // <address> <computer's address, or tailnet> <port> <its key's fingerprint, or activation>
 process.umask(0o077)
 upstream();facts()   // a mistake in the settings stops the start, not the boss's first question
 const [addr,peer,p,device]=process.argv.slice(2)
 const load=name=>readFileSync(join(process.env.CREDENTIALS_DIRECTORY,name))
 const server=deviceServer({addr,peer,port:Number(p),device,certificate:load('public'),key:load('identity'),activations:device==='activation'?load('activations'):'',
  secret:load('provider').toString().trim(),folder:process.env.STATE_DIRECTORY,old:await olds(),
  log:({status,form,why,who,model,ms,count})=>console.log(JSON.stringify({status,form,why,who,model,ms,count}))})
 const stop=()=>halt(server)
 process.once('SIGTERM',stop);process.once('SIGINT',stop)
 server.listen(Number(p),addr)
}
