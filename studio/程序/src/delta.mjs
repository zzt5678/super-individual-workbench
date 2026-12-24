// State deltas for POST /api/v1/change (SRV-4). Shared by the server (to build the answer) and the page
// (to apply it). Pure functions, no imports.
//   {$:value}                       replace the whole value
//   {o:{key:delta}, x:[removedKeys]} plain object: only the keys that changed
//   {a:{h:[...], p:[...], d:[ids]}}  array of {id} records: new items in front (h), changed items (p),
//                                    removed ids (d); used only when the order otherwise stays the same
// A delta only applies to the exact revision it was computed from; the page checks `base` first.
export const Delta=(()=>{
 const json=v=>JSON.stringify(v)
 const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
 const keyed=arr=>Array.isArray(arr)&&arr.every(x=>plain(x)&&typeof x.id==='string')&&new Set(arr.map(x=>x.id)).size===arr.length
 const put=(o,k,v)=>Object.defineProperty(o,k,{value:v,enumerable:true,writable:true,configurable:true})
 function diff(a,b){
  if(a===b)return undefined
  const ja=json(a),jb=json(b)
  if(ja===jb)return undefined
  if(plain(a)&&plain(b)){
   const o={},x=[]
   for(const k of Object.keys(b)){const d=diff(a[k],b[k]);if(d!==undefined)put(o,k,d)}
   for(const k of Object.keys(a))if(!Object.hasOwn(b,k))x.push(k)
   return x.length?{o,x}:{o}
  }
  if(keyed(a)&&keyed(b)){
   const before=new Set(a.map(v=>v.id)),after=new Set(b.map(v=>v.id))
   let n=0
   while(n<b.length&&!before.has(b[n].id))n++
   const rest=b.slice(n),kept=a.filter(v=>after.has(v.id))
   if(rest.length===kept.length&&rest.every((v,i)=>v.id===kept[i].id)){
    const out={}
    if(n)out.h=b.slice(0,n)
    const changed=rest.filter((v,i)=>json(v)!==json(kept[i]))
    if(changed.length)out.p=changed
    const gone=a.filter(v=>!after.has(v.id)).map(v=>v.id)
    if(gone.length)out.d=gone
    const d={a:out}
    if(json(d).length<jb.length)return d
   }
  }
  return {$:b}
 }
 function patch(a,d){
  if(d===undefined)return a
  if(!plain(d))throw Error('无法识别的增量')
  if(Object.hasOwn(d,'$'))return d.$
  if(d.o){
   const out={}
   for(const k of Object.keys(a||{}))put(out,k,a[k])
   for(const k of Object.keys(d.o))put(out,k,patch(a?.[k],d.o[k]))
   for(const k of d.x||[])delete out[k]
   return out
  }
  if(d.a){
   if(!Array.isArray(a))throw Error('无法识别的增量')
   const gone=new Set(d.a.d||[]),changed=new Map((d.a.p||[]).map(v=>[v.id,v]))
   return [...(d.a.h||[]),...a.filter(v=>!gone.has(v.id)).map(v=>changed.get(v.id)||v)]
  }
  throw Error('无法识别的增量')
 }
 return {diff,patch}
})()
