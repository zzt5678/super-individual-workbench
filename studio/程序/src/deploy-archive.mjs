// Read a pinned git archive as a stream. Archive paths are never extracted or used
// as filenames. Only requested, regular git blobs can enter the installation map.
import {createGunzip} from 'node:zlib'
import {Readable} from 'node:stream'
import {fail} from './http.mjs'

const bad=()=>fail(409,'GitHub 压缩包与项目清单不一致，未写入')
const field=b=>b.subarray(0,b.indexOf(0)<0?b.length:b.indexOf(0)).toString()
const octal=b=>{
 const v=field(b).trim()
 if(!/^[0-7]+$/.test(v))throw bad()
 return parseInt(v,8)
}
function paxPath(b){
 let path=''
 for(let i=0;i<b.length;){
  const j=b.indexOf(32,i)
  if(j<=i)throw bad()
  const len=Number(b.toString('ascii',i,j))
  if(!Number.isSafeInteger(len)||len<=j+1-i||i+len>b.length||b[i+len-1]!==10)throw bad()
  const s=b.toString('utf8',j+1,i+len-1)
  if(s.startsWith('path='))path=s.slice(5)
  i+=len
 }
 return path
}
export async function archiveBlobs(body,{signal,commit,selected,maxOutput,accept}){
 const wanted=new Map(selected.map(x=>[x.path,x]))
 const input=Readable.from(body,{objectMode:false,signal}),stream=createGunzip({signal})
 input.on('error',e=>stream.destroy(e))
 input.pipe(stream)
 const iter=stream[Symbol.asyncIterator]()
 let chunk=Buffer.alloc(0),total=0
 async function take(size,keep=true){
  const dest=keep?Buffer.allocUnsafe(size):null
  for(let at=0;at<size;){
   if(!chunk.length){
    const {value,done}=await iter.next()
    if(done)throw bad()
    if((total+=value.length)>maxOutput)throw bad()
    chunk=value
   }
   const n=Math.min(size-at,chunk.length)
   if(keep)chunk.copy(dest,at,0,n)
   chunk=chunk.subarray(n);at+=n
  }
  return dest
 }
 try{
  let root='',longPath=''
  while(true){
   const h=await take(512)
   if(!h.some(Boolean))break
   let sum=0
   for(let i=0;i<512;i++)sum+=i>=148&&i<156?32:h[i]
   if(sum!==octal(h.subarray(148,156)))throw bad()
   const size=octal(h.subarray(124,136)),type=String.fromCharCode(h[156]||48)
   if(['x','g','L'].includes(type)){
    // PAX/GNU long paths are metadata. No links or alternate sizes are followed.
    if(size>65536)throw bad()
    const v=await take(size)
    if(type!=='g')longPath=type==='L'?field(v):paxPath(v)
   }else{
    const prefix=field(h.subarray(345,500))
    const path=longPath||(prefix?prefix+'/':'')+field(h.subarray(0,100))
    longPath=''
    if(!root){
     root=path.split('/')[0]+'/'
     if(!root.endsWith('-'+commit+'/'))throw bad()
    }
    if(!path.startsWith(root))throw bad()
    const name=path.slice(root.length),item=wanted.get(name)
    if(item&&type==='0'&&size===item.size){
     const data=await take(size)
     accept(item,data)
     wanted.delete(name)
    }else await take(size,false)
   }
   await take((512-size%512)%512,false)
  }
  return [...wanted.values()]
 }finally{input.destroy();stream.destroy()}
}
