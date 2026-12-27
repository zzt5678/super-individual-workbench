// Identities for the owner server. Three kinds today, one more planned:
//  key     – Authorization: Bearer <installation key>      scopes: business, admin
//  session – HttpOnly cookie from the launcher's one-time link (this computer only)   business, admin
//  device  – HttpOnly cookie from a pairing code (phone on the same network)         business
//  token   – reserved for assistant access tokens; add a resolver with access.resolver()
// Only hashes of cookies and codes are stored. Nothing here is ever logged.
import {createHash,randomBytes,randomInt,randomUUID,timingSafeEqual} from 'node:crypto'
import {ensure} from './domain.mjs'
import {readFileSync,writeFileSync,chmodSync} from 'node:fs'
import {join} from 'node:path'
export const SCOPES={key:['business','admin'],session:['business','admin'],device:['business']}
export const SESSION_COOKIE='sw_session',DEVICE_COOKIE='sw_device'
export const SESSION_DAYS=30,DEVICE_DAYS=400
const hash=v=>createHash('sha256').update(String(v)).digest('hex')
export const tables=[
 {name:'sessions',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,created INTEGER NOT NULL,expires INTEGER NOT NULL,last INTEGER NOT NULL)'},
 {name:'devices',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,hash TEXT NOT NULL UNIQUE,name TEXT NOT NULL,created INTEGER NOT NULL,last_seen INTEGER NOT NULL,last_ip TEXT NOT NULL DEFAULT \'\',disabled INTEGER NOT NULL DEFAULT 0)'}
]
export function safeEqual(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)}
export function deviceName(v,ua=''){
 const text=typeof v==='string'?v.replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,40):''
 if(text)return text
 return /iPhone/.test(ua)?'iPhone':/iPad/.test(ua)?'iPad':/Android/.test(ua)?'安卓手机':'手机'
}
export function createAccess({store,key,now=()=>Date.now()}){
 for(const t of tables)store.table(t)
 const db=store.db
 const enter=new Map()            // one-time launcher codes (hash -> expiry), memory only
 let pair=null                     // {hash, expires, tries}
 const extra=[]                   // future resolvers: (req, ctx) => identity | null
 function enterCode(){
  for(const [h,exp] of enter)if(exp<now())enter.delete(h)
  // Clicking the icon many times must not stop the workbench: the oldest unused code gives way.
  while(enter.size>=20)enter.delete(enter.keys().next().value)
  const code=randomBytes(24).toString('base64url')
  enter.set(hash(code),now()+120000)
  return code
 }
 function redeemEnter(code){
  if(typeof code!=='string'||code.length>64)return null
  const h=hash(code),exp=enter.get(h)
  enter.delete(h)
  if(!exp||exp<now())return null
  const token=randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO sessions(hash,created,expires,last) VALUES(?,?,?,?)').run(hash(token),now(),now()+SESSION_DAYS*864e5,now())
  db.prepare('DELETE FROM sessions WHERE expires<?').run(now())
  return token
 }
 function session(token){
  if(!token||token.length>64)return null
  const row=db.prepare('SELECT hash,expires,last FROM sessions WHERE hash=?').get(hash(token))
  if(!row||row.expires<now())return null
  if(now()-row.last>36e5)db.prepare('UPDATE sessions SET last=?,expires=? WHERE hash=?').run(now(),now()+SESSION_DAYS*864e5,row.hash)
  return {kind:'session',id:row.hash.slice(0,12),label:'本机',scopes:SCOPES.session}
 }
 const endSession=token=>{if(token)db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(token))}
 function pairCode(){
  const code=String(randomInt(0,1e8)).padStart(8,'0')
  pair={hash:hash(code),expires:now()+600000,tries:0}
  return {code,expiresAt:new Date(pair.expires).toISOString()}
 }
 // Wrong codes count against the current code; after 5 the code is void and a new one is needed.
 function redeemPair(code,name,ip){
  if(!pair||pair.expires<now()){pair=null;return {error:'配对码已过期，请在电脑上重新生成'}}
  if(typeof code!=='string'||!/^\d{8}$/.test(code.replace(/\s/g,''))||!safeEqual(hash(code.replace(/\s/g,'')),pair.hash)){
   pair.tries++
   if(pair.tries>=5){pair=null;return {error:'输错次数太多，这个配对码已作废，请在电脑上重新生成'}}
   return {error:'配对码不对，请核对电脑上显示的 8 位数字'}
  }
  pair=null
  const token=randomBytes(32).toString('base64url'),id='dev_'+randomUUID().slice(0,8)
  db.prepare('INSERT INTO devices(id,hash,name,created,last_seen,last_ip) VALUES(?,?,?,?,?,?)').run(id,hash(token),name,now(),now(),String(ip||'').slice(0,60))
  return {token,id}
 }
 function device(token,ip){
  if(!token||token.length>64)return null
  const row=db.prepare('SELECT id,name,disabled,last_seen FROM devices WHERE hash=?').get(hash(token))
  if(!row||row.disabled)return null
  if(now()-row.last_seen>6e4)db.prepare('UPDATE devices SET last_seen=?,last_ip=? WHERE id=?').run(now(),String(ip||'').slice(0,60),row.id)
  return {kind:'device',id:row.id,label:'设备:'+row.name,scopes:SCOPES.device}
 }
 const listDevices=()=>db.prepare('SELECT id,name,created,last_seen,last_ip,disabled FROM devices ORDER BY created DESC').all().map(d=>({id:d.id,name:d.name,createdAt:new Date(d.created).toISOString(),lastSeenAt:new Date(d.last_seen).toISOString(),lastIp:d.last_ip,disabled:!!d.disabled}))
 function setDevice(id,{disabled}){
  const r=db.prepare('UPDATE devices SET disabled=? WHERE id=?').run(disabled?1:0,id)
  ensure(r.changes,'找不到这台设备')
 }
 function removeDevice(id){ensure(db.prepare('DELETE FROM devices WHERE id=?').run(id).changes,'找不到这台设备')}
 const bearerOk=req=>!!key&&safeEqual(req.headers.authorization||'','Bearer '+key)
 const pairing=()=>!!pair&&pair.expires>now()
 return {enterCode,redeemEnter,session,endSession,pairCode,redeemPair,pairing,device,listDevices,setDevice,removeDevice,bearerOk,
  resolver:fn=>extra.push(fn),resolvers:extra}
}
// Installation key: created once, kept in the data folder with owner-only permissions.
export const KEY_FILE='install.key'
export function installKey(folder){
 const file=join(folder,KEY_FILE)
 try{const k=readFileSync(file,'utf8').trim();if(/^[a-f0-9]{64}$/.test(k)){try{chmodSync(file,0o600)}catch{};return k}}catch{}
 const k=randomBytes(32).toString('hex')
 try{writeFileSync(file,k,{mode:0o600,flag:'wx'})}catch{const again=readFileSync(file,'utf8').trim();if(/^[a-f0-9]{64}$/.test(again))return again;writeFileSync(file,k,{mode:0o600})}
 return k
}
