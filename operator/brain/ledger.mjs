// Customers, limits and token counts of the model relay. Nothing a customer or the model wrote ever gets here.
import {createHash,randomBytes} from 'node:crypto'
import {chmodSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
export const DAY=86400000
export const digest=token=>createHash('sha256').update(token).digest('hex')
export const newToken=()=>'wbk_'+randomBytes(32).toString('base64url')
// Quotas follow the calendar of the customers, not of the server: a day ends at their midnight.
export function calendar(zone){
 const f=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
 return ms=>f.format(new Date(ms))
}
const need=(ok,text)=>{if(!ok)throw Error(text)}
export const whole=(v,min,max,text)=>{need(Number.isSafeInteger(v)&&v>=min&&v<=max,text);return v}
const LIMITS={daily:['daily',0,1e12,'每日用量要写 0 到 1 万亿之间的整数，0 表示不限'],monthly:['monthly',0,1e13,'每月用量要写整数，0 表示不限'],perMinute:['per_minute',1,6000,'每分钟次数要写 1 到 6000 之间的整数'],concurrency:['concurrency',1,100,'同时进行的次数要写 1 到 100 之间的整数']}
export function openLedger(path){
 const db=new DatabaseSync(path,{timeout:5000})
 if(path!==':memory:'){chmodSync(path,0o600);db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')}
 db.exec(`CREATE TABLE IF NOT EXISTS customers(
 id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, label TEXT NOT NULL DEFAULT '', digest TEXT NOT NULL UNIQUE,
 created INTEGER NOT NULL, until INTEGER NOT NULL, daily INTEGER NOT NULL, monthly INTEGER NOT NULL,
 per_minute INTEGER NOT NULL, concurrency INTEGER NOT NULL, paused INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS usage(
 customer TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
 input INTEGER NOT NULL DEFAULT 0, cached INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0,
 counted INTEGER NOT NULL DEFAULT 0, estimated INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(customer,day)) WITHOUT ROWID;`)
 const q={
  byDigest:db.prepare('SELECT * FROM customers WHERE digest=?'),byId:db.prepare('SELECT * FROM customers WHERE id=?'),byName:db.prepare('SELECT * FROM customers WHERE name=?'),
  all:db.prepare('SELECT * FROM customers ORDER BY created,id'),
  sum:db.prepare('SELECT COALESCE(SUM(counted),0) AS n FROM usage WHERE customer=? AND day>=? AND day<=?'),
  add:db.prepare(`INSERT INTO usage(customer,day,calls,failed,input,cached,output,counted,estimated) VALUES(?,?,1,?,?,?,?,?,?)
   ON CONFLICT(customer,day) DO UPDATE SET calls=calls+1,failed=failed+excluded.failed,input=input+excluded.input,cached=cached+excluded.cached,output=output+excluded.output,counted=counted+excluded.counted,estimated=estimated+excluded.estimated`),
  seen:db.prepare('UPDATE customers SET last=? WHERE id=?')
 }
 const tidy=(v,max,text)=>{const s=String(v??'').replace(/[\p{Cc}\s]+/gu,' ').trim();need(s&&s.length<=max,text);return s}
 const find=ref=>{const c=q.byId.get(String(ref||''))||q.byName.get(String(ref||''));need(c,'没有这位客户：'+(ref||'（没写客户号）')+'。用 customer list 看一下');return c}
 const set=(id,column,value)=>db.prepare('UPDATE customers SET '+column+'=? WHERE id=?').run(value,id)
 function limits(v){return Object.entries(LIMITS).filter(([k])=>v[k]!==undefined).map(([k,[column,min,max,text]])=>[column,whole(v[k],min,max,text)])}
 return {
  db,find,list:()=>q.all.all(),
  byToken:token=>q.byDigest.get(digest(token))||null,
  add({name,label='',until,daily,monthly=0,perMinute,concurrency},now=Date.now()){
   name=tidy(name,60,'客户名称要写 1 到 60 个字')
   need(!q.byName.get(name),'已经有叫「'+name+'」的客户了，换个名字，或者用 customer rotate 给他换激活码')
   need(until>now,'到期日要在今天以后')
   const row=Object.fromEntries(limits({daily,monthly,perMinute,concurrency})),id='c_'+randomBytes(5).toString('hex'),token=newToken()
   db.prepare('INSERT INTO customers(id,name,label,digest,created,until,daily,monthly,per_minute,concurrency) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,name,label?tidy(label,40,'显示名称最多 40 个字'):'',digest(token),now,until,row.daily,row.monthly,row.per_minute,row.concurrency)
   return {customer:find(id),token}
  },
  renew(ref,until){const c=find(ref);need(Number.isSafeInteger(until)&&until>0,'到期日不对');set(c.id,'until',until);return find(c.id)},
  limit(ref,v){const c=find(ref),list=limits(v);need(list.length,'写明要改哪一项：--daily --monthly --rpm --concurrency');for(const [k,n] of list)set(c.id,k,n);return find(c.id)},
  pause(ref,on){const c=find(ref);set(c.id,'paused',on?1:0);return find(c.id)},
  // The previous token stops working at once: a code is replaced because it leaked or was lost.
  rotate(ref){const c=find(ref),token=newToken();set(c.id,'digest',digest(token));return {customer:find(c.id),token}},
  // Token counts stay (they are needed to settle with the provider); the name does not.
  remove(ref){const c=find(ref);db.prepare('DELETE FROM customers WHERE id=?').run(c.id);return c},
  used:(id,from,to=from)=>Number(q.sum.get(id,from,to).n),
  record(id,day,{failed=0,input=0,cached=0,output=0,counted=0,estimated=0},now=Date.now()){q.add.run(id,day,failed,input,cached,output,counted,estimated);q.seen.run(now,id)},
  month:month=>db.prepare(`SELECT u.customer AS id,COALESCE(c.name,'（已删除）') AS name,COUNT(*) AS days,SUM(calls) AS calls,SUM(failed) AS failed,SUM(input) AS input,SUM(cached) AS cached,SUM(output) AS output,SUM(counted) AS counted,SUM(estimated) AS estimated
   FROM usage u LEFT JOIN customers c ON c.id=u.customer WHERE u.day>=? AND u.day<=? GROUP BY u.customer ORDER BY counted DESC,u.customer`).all(month+'-01',month+'-31'),
  days:(id,month)=>db.prepare('SELECT day,calls,failed,input,cached,output,counted,estimated FROM usage WHERE customer=? AND day>=? AND day<=? ORDER BY day').all(id,month+'-01',month+'-31'),
  close:()=>db.close()
 }
}
