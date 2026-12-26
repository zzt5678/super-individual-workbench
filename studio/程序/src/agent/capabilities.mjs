import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {existsSync,lstatSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {createKernel,directory,fault,tag} from './kernel.mjs'
import {packageSpec} from './runtime.mjs'

const sha=b=>createHash('sha256').update(b).digest('hex')
const field=v=>{
 if(typeof v!=='string'||v.length>90||!/^[a-zA-Z0-9_.-]+$/.test(v)||v.startsWith('.'))throw fault('invalid')
 return v
}
const check=(ok,name='verify')=>{if(!ok)throw fault(name)}
function sampleName(id){return id==='sample-a'?'sample-a.pdf':id==='sample-b'?'sample-b.pdf':null}
function drawings(root){
 const pkg=packageSpec('drawings')
 let db
 function data(){
  if(db)return db
  const base=directory(realpathSync.native(root),'agent-state'),file=join(base,'documents.sqlite')
  if(existsSync(file)&&(!lstatSync(file).isFile()||lstatSync(file).nlink!==1))throw fault('storage')
  db=new DatabaseSync(file)
  db.exec("PRAGMA trusted_schema=OFF;PRAGMA busy_timeout=2000;PRAGMA secure_delete=ON;"+
   "CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,scope TEXT,name TEXT,digest TEXT,content BLOB,pages INTEGER,indexed INTEGER,words TEXT,at INTEGER,UNIQUE(scope,digest))")
  return db
 }
 const list=scope=>data().prepare('SELECT id,name,pages,indexed,at FROM documents WHERE scope=? ORDER BY at DESC').all(scope)
 async function index(svc,file,scope,pages){
  const r=await svc.call('index',{file,scope,pages})
  check(r.indexed===pages.filter(s=>s.trim()).length)
  return r.indexed
 }
 async function hydrate(svc,{signal}){
  for(const row of data().prepare('SELECT id,scope,words FROM documents').iterate()){
   if(signal.aborted)throw fault('cancelled')
   await index(svc,row.id,row.scope,JSON.parse(row.words))
  }
 }
 const samples=['sample-a','sample-b']
 async function verify(svc,{step}){
  step('pdf')
  for(const k of samples){
   const bytes=svc.read(sampleName(k)),pages=await svc.pdf(bytes)
   check(pages.length===(k==='sample-a'?2:1))
   await index(svc,k,'sample',pages)
  }
  const one=await svc.call('query',{q:'A-103',scope:'sample'}),two=await svc.call('query',{q:'B-202',scope:'sample'})
  check(one.total===1&&one.hits[0].page===2&&one.hits[0].file==='sample-a'&&one.hits[0].snippet.includes('Window Elevation'))
  check(two.total===1&&two.hits[0].page===1&&two.hits[0].file==='sample-b')
  check((await svc.call('query',{q:'NOT-IN-THIS-DRAWING',scope:'sample'})).total===0)
  check((await svc.call('query',{q:'A-103',scope:'owner'})).total===0)
  const proof=await svc.pdf(svc.read('sample-a.pdf'),2)
  check(proof.length>5000&&proof.readUInt32BE(16)>1000)
  step('page-match')
  return true
 }
 async function execute(svc,op,input={}){
  const scope=field(input.scope||'owner')
  if(op==='list')return {files:list(scope)}
  if(op==='put'){
   check(scope!=='sample','invalid')
   const {bytes,name}=input
   check(Buffer.isBuffer(bytes)&&typeof name==='string'&&name.length<=160&&!/[/\\\p{Cc}\p{Cf}]/u.test(name)&&/\.pdf$/i.test(name),'input')
   check(bytes.length&&bytes.length<=32*1024*1024,'limits')
   const d=data(),hash=sha(bytes)
   const prev=d.prepare('SELECT id,name,pages,indexed FROM documents WHERE scope=? AND digest=?').get(scope,hash)
   if(prev)return {...prev,duplicate:true}
   const pages=await svc.pdf(bytes)
   if(!pages.some(s=>s.trim()))throw fault('scanned')
   const words=JSON.stringify(pages)
   const limit=d.prepare('SELECT COUNT(*) n,COALESCE(SUM(length(content)),0) b,COALESCE(SUM(length(words)),0) t FROM documents').get()
   check(limit.n<160&&limit.b+bytes.length<=512*1024*1024&&limit.t+words.length<=1500000,'limits')
   const id=tag(),indexed=await index(svc,id,scope,pages)
   try{
    d.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?,?,?,?)').run(id,scope,name,hash,bytes,pages.length,indexed,words,Date.now())
   }catch{
    await svc.call('drop',{file:id}).catch(()=>{});throw fault('storage')
   }
   return {id,name,pages:pages.length,indexed,duplicate:false}
  }
  if(op==='find'){
   check(typeof input.q==='string'&&input.q.trim().length>0&&input.q.length<=120,'input')
   const names=new Map((scope==='sample'?samples.map(id=>({id,name:sampleName(id)})):list(scope)).map(x=>[x.id,x.name]))
   const {hits,total}=await svc.call('query',{q:input.q,scope})
   return {total,hits:hits.filter(h=>names.has(h.file)).map(({file,page,snippet,exact})=>({file,page,name:names.get(file),snippet,exact}))}
  }
  if(op==='page'){
   const {id,page}=input
   check(Number.isInteger(page)&&page>=1&&page<=300,'invalid')
   if(scope==='sample'&&samples.includes(id))return svc.pdf(svc.read(sampleName(id)),page)
   const row=data().prepare('SELECT content,digest,pages FROM documents WHERE id=? AND scope=?').get(field(id),scope)
   check(row&&row.pages>=page,'input')
   const bytes=Buffer.from(row.content)
   check(sha(bytes)===row.digest,'integrity')
   return svc.pdf(bytes,page)
  }
  if(op==='remove'){
   check(scope!=='sample'&&typeof input.id==='string','invalid')
   const id=field(input.id),d=data()
   check(d.prepare('SELECT id FROM documents WHERE id=? AND scope=?').get(id,scope),'input')
   await svc.call('drop',{file:id})
   d.prepare('DELETE FROM documents WHERE id=? AND scope=?').run(id,scope)
   return {removed:true}
  }
  throw fault('invalid')
 }
 return {...pkg,available:process.platform==='darwin'&&['arm64','x64'].includes(process.arch),name:'图纸检索',record:['put','find'],about:'按图号或文字搜索 PDF，打开对应页。',verify,hydrate,execute,close(){db?.close();db=null}}
}
function tasks(){
 const pkg=packageSpec('tasks')
 async function inspect(svc,bytes){
  check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=2*1024*1024,'limits')
  let text
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{
   try{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes)}catch{throw fault('format')}
  }
  check(!text.includes('\0'),'format')
  const result=await svc.call('inspect',{text})
  if(result.problem)throw fault(result.problem==='columns'?'columns':result.problem==='size'?'limits':'format')
  return result
 }
 const sample=svc=>svc.read('tasks.csv')
 return {...pkg,name:'任务清单检查',record:['check'],about:'检查重复编号、负责人缺失和无效截止日期。',
  async verify(svc,{step}){
   const r=await inspect(svc,sample(svc))
   check(r.rows===3&&r.affected===2&&r.counts.duplicate===1&&r.counts.owner===1&&r.counts.date===1&&r.examples[0].first===2)
   const ok=await inspect(svc,Buffer.from('id,owner,due\n101,"Demo, User",2024-02-29'))
   check(ok.passed===1&&ok.affected===0)
   step('row-match');return true
  },
  async execute(svc,op,input={}){
   if(op==='example')return inspect(svc,sample(svc))
   if(op==='check')return inspect(svc,input.bytes)
   throw fault('invalid')
  }}
}
export const createAgent=({root,now,extra=[]})=>createKernel({root,adapters:[drawings(root),tasks(),...extra],now})
