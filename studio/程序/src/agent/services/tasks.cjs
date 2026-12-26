'use strict'
// A separate workload on the same deployment contract. No workbook macros, file paths or execution.
const Papa=require('./papaparse.cjs')
const fields={
 id:['编号','任务编号','交付编号','id','taskid','序号','单号'],
 owner:['负责人','责任人','跟进人','执行人','owner','assignee'],
 due:['截止日期','截止时间','截止','交付日期','到期日','due','duedate','deadline']
}
const clean=s=>String(s||'').trim().normalize('NFKC')
const label=s=>clean(s).replace(/[\s_-]+/g,'').toLowerCase()
function validDate(raw){
 const m=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw)
 if(!m)return false
 const y=+m[1],month=+m[2],day=+m[3]
 const d=new Date(Date.UTC(y,month-1,day))
 return d.getUTCFullYear()===y&&d.getUTCMonth()+1===month&&d.getUTCDate()===day
}
function inspect(text){
 if(typeof text!=='string'||!text||text.length>2*1024*1024)return {problem:'size'}
 const r=Papa.parse(text.replace(/^\uFEFF/,''),{dynamicTyping:false,skipEmptyLines:'greedy',delimitersToGuess:[',','\t',';'],preview:10002})
 if(r.errors.length||r.data.length<2)return {problem:'format'}
 if(r.meta.truncated||r.data.length>10001)return {problem:'size'}
 const [heading,...rows]=r.data
 const headers=heading.map(label)
 const map={}
 for(const [k,aliases] of Object.entries(fields)){
  const at=headers.flatMap((h,i)=>aliases.includes(h)?[i]:[])
  if(at.length!==1)return {problem:'columns',field:k}
  map[k]=at[0]
 }
 const counts={shape:0,missing:0,duplicate:0,owner:0,date:0},examples=[],ids=new Map()
 let affected=0
 for(const [i,cols] of rows.entries()){
  const row=i+2,id=clean(cols[map.id]),owner=clean(cols[map.owner]),date=clean(cols[map.due]),problems=[]
  if(cols.length!==heading.length)problems.push('shape')
  if(!id)problems.push('missing')
  const first=ids.get(id)
  if(first)problems.push('duplicate')
  else if(id)ids.set(id,row)
  if(!owner)problems.push('owner')
  if(!validDate(date))problems.push('date')
  if(problems.length){
   affected++
   for(const k of problems)counts[k]++
   if(examples.length<80)examples.push({row,id:id.slice(0,60),problems,first})
  }
 }
 return {rows:rows.length,affected,passed:rows.length-affected,counts,examples}
}
process.on('message',({id,op,v})=>{
 try{
  if(op==='ping')return process.send({id,value:{service:'tasks'}})
  if(op!=='inspect')throw Error()
  process.send({id,value:inspect(v.text)})
 }catch{process.send({id,failed:true})}
})
process.on('disconnect',()=>process.exit(0))
