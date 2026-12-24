// Structured, size-capped daily logs in <data>/logs. Never log request bodies, cookies, codes or keys.
import {appendFileSync,mkdirSync,readdirSync,statSync,renameSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
const pad=n=>String(n).padStart(2,'0')
export const logDay=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
const pattern=/^studio-(\d{4}-\d{2}-\d{2})(?:-1)?\.log$/
// Which log files to delete: everything older than keepDays (by the date in the name).
export function staleLogs(names,now,keepDays=14){
 const limit=logDay(new Date(now.getTime()-keepDays*864e5))
 return names.filter(n=>pattern.test(n)&&pattern.exec(n)[1]<limit)
}
export function createLogger(folder,{now=()=>new Date(),maxBytes=5*1024*1024,keepDays=14,echo=false}={}){
 const dir=join(folder,'logs')
 let ready=false,pruned=''
 function write(level,event,fields={}){
  try{
   if(!ready){mkdirSync(dir,{recursive:true,mode:0o700});ready=true}
   const at=now(),file=join(dir,'studio-'+logDay(at)+'.log')
   if(pruned!==logDay(at)){pruned=logDay(at);prune()}
   let size=0
   try{size=statSync(file).size}catch{}
   if(size>=maxBytes){renameSync(file,join(dir,'studio-'+logDay(at)+'-1.log'))}
   appendFileSync(file,JSON.stringify({t:at.toISOString(),level,event,...fields})+'\n',{mode:0o600})
   if(echo)console[level==='error'?'error':'log'](level,event,fields.msg||'')
  }catch{}
 }
 function prune(){
  try{for(const n of staleLogs(readdirSync(dir),now(),keepDays))rmSync(join(dir,n),{force:true})}catch{}
 }
 return {
  dir,
  info:(event,fields)=>write('info',event,fields),
  warn:(event,fields)=>write('warn',event,fields),
  // Returns a short reference the owner can quote; the stack only goes to the log.
  error(event,err,fields={}){
   const ref='E-'+randomBytes(3).toString('hex').toUpperCase()
   write('error',event,{ref,...fields,msg:String(err?.message||err).slice(0,500),code:err?.code||'',stack:String(err?.stack||'').split('\n').slice(0,12).join('\n')})
   return ref
  },
  files(){try{return readdirSync(dir).filter(n=>pattern.test(n)).sort()}catch{return []}},
  read:name=>readFileSync(join(dir,name))
 }
}
