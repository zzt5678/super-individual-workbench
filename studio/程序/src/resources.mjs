// Local, explainable suggestions. Never attach or transmit an asset based on a score.
export function suggestions(s,id){
 const project=s.projects.find(v=>v.id===id)
 const related=project.style+' '+project.brief+' '+project.palette+' '+project.next
 return s.assets.filter(r=>r.project!==id&&r.rights==='内部复用'&&!project.refs.includes(r.id)&&!s.assets.some(k=>k.prev===r.id)).map(r=>{
  const a=s.projects.find(v=>v.id===r.project),why=[]
  if(!a?.closed)return null
  let score=0
  if(project.style===a.style){score+=6;why.push(a.style)}
  if(related.includes(r.room)){score+=5;why.push(r.room)}
  const terms=['胡桃木','天花','庭院','木梁','亚麻','用餐','通道','落地窗','白橡','阅读','餐桌','木作','侧窗','拉椅','书墙','隔扇','书房','餐厅','茶室','客厅','苔绿','复尺','暖白']
  const words=terms.filter(t=>related.includes(t)&&(r.title+' '+r.body).includes(t)&&!why.includes(t)).slice(0,2)
  why.push(...words);score+=words.length
  return {asset:r,score,why:why.join(' · ')}
 }).filter(v=>v?.score).sort((a,b)=>b.score-a.score).slice(0,4)
}
// Store-only ZIP. The file names are generated locally and the caller supplies byte arrays.
export function archive(entries){
 const buf=[],toc=[]
 const crcTable=Array.from({length:256},(_,num)=>{for(let i=0;i<8;i++)num=(num>>>1)^((num&1)?0xedb88320:0);return num>>>0})
 function header(fields){const arr=new Uint8Array(fields.reduce((z,f)=>z+f[0],0)),dv=new DataView(arr.buffer);let off=0
  for(const [w,n] of fields){if(w===2)dv.setUint16(off,n,true);else dv.setUint32(off,n,true);off+=w}
  return arr
 }
 let offset=0
 for(const [name,data] of entries){
  if(!/^(?:[a-zA-Z0-9_-]+\/){0,2}[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(name))throw Error('包内名称无效')
  const bytes=typeof data==='string'?new TextEncoder().encode(data):data
  if(bytes.length+offset>200*1024*1024||entries.length>1000)throw Error('打包上限 200 MB，请单独下载原件。')
  let crc=-1
  for(const v of bytes)crc=crcTable[(crc^v)&255]^(crc>>>8)
  const file=new TextEncoder().encode(name),base=[[2,20],[2,2048],[2,0],[2,0],[2,33],[4,(crc^-1)>>>0],[4,bytes.length],[4,bytes.length],[2,file.length],[2,0]]
  const local=header([[4,0x04034b50],...base])
  const desc=header([[4,0x02014b50],[2,20],...base,[2,0],[2,0],[2,0],[4,0],[4,offset]])
  buf.push(local,file,bytes);toc.push(desc,file);offset+=local.length+file.length+bytes.length
 }
 const end=header([[4,0x06054b50],[2,0],[2,0],[2,entries.length],[2,entries.length],[4,toc.reduce((n,i)=>n+i.length,0)],[4,offset],[2,0]])
 return new Blob([...buf,...toc,end],{type:'application/zip'})
}
