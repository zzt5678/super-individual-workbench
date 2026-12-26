'use strict'
// A private search process. It only sees the text of the pages the owner selected.
// It has no credentials or database handles. Transport is the parent's IPC pipe.
const MiniSearch=require('./minisearch.cjs')
const tidy=v=>String(v).normalize('NFKC').replace(/[‐‑‒–—−]/g,'-').toLowerCase().replace(/\s+/g,' ').trim()
function split(s){
 const pieces=tidy(s).match(/[\p{Script=Han}]+|[a-z\d]+(?:[._/-][a-z\d]+)*|[\p{L}\p{M}]+/gu)||[]
 const out=[]
 for(const t of pieces){
  if(/[\p{Script=Han}]/u.test(t)&&t.length>1){
   for(let i=0;i<t.length-1;i++)out.push(t.slice(i,i+2))
  }else out.push(t)
 }
 return out
}
const keyOf=(id,page)=>id+'#'+page
const docs=new Map()
let index=new MiniSearch({fields:['text'],storeFields:['file','page'],tokenize:split})
function query({q,scope,only},cap=30){
 const term=tidy(q)
 if(!term||term.length>120)throw Error('query')
 const relevant=r=>r.scope===scope&&(!only||r.file===only)
 const rank=new Map(index.search(term,{combineWith:'AND',prefix:false,filter:r=>relevant(docs.get(r.id))}).map(x=>[x.id,x.score]))
 const hits=[]
 for(const [id,r] of docs){
  if(!relevant(r))continue
  const at=r.text.indexOf(term)
  if(at<0&&!rank.has(id))continue
  const offset=at<0?0:at,start=offset<88?0:offset-46,end=offset+term.length+64
  hits.push({file:r.file,page:r.page,snippet:(start?'…':'')+r.raw.slice(start,end)+(end<r.raw.length?'…':''),exact:at>=0,rank:rank.get(id)||0})
 }
 return {total:hits.length,hits:hits.sort((a,b)=>Number(b.exact)-Number(a.exact)||b.rank-a.rank||a.page-b.page).slice(0,cap)}
}
function drop(file){
 for(const [id,r] of docs)if(r.file===file){index.discard(id);docs.delete(id)}
}
function handle(op,v){
 if(op==='index'){
  if(!Array.isArray(v.pages)||v.pages.length>300)throw Error()
  const batch=v.pages.map((s,i)=>{
   const raw=String(s).normalize('NFKC').replace(/\s+/g,' ').trim()
   return {id:keyOf(v.file,i+1),file:v.file,page:i+1,scope:v.scope,raw,text:tidy(raw)}
  }).filter(r=>r.text)
  drop(v.file)
  for(const row of batch){index.add(row);docs.set(row.id,row)}
  return {indexed:batch.length}
 }
 if(op==='query')return query(v)
 if(op==='drop'){drop(v.file);return {done:true}}
 if(op==='ping')return {service:'drawings',pages:docs.size}
 throw Error()
}
process.on('message',({id,op,v})=>{
 try{process.send({id,value:handle(op,v)})}catch{process.send({id,failed:true})}
})
process.on('disconnect',()=>process.exit(0))
