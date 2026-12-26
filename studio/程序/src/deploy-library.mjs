// Bookmarks are per installation. Only a checked public revision or an explicit local folder can be remembered.
import {join,isAbsolute} from 'node:path'
import {randomBytes} from 'node:crypto'
import {existsSync,lstatSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {parseGitHub,pinnedAddress} from './deploy-source.mjs'
import {fail} from './http.mjs'
const invalid=()=>fail(409,'常用项目的记录无法识别，请先检查安装目录')
export function projectLibrary(folder){
 const path=join(folder,'projects.local.json')
 let items=[],broken=false
 if(existsSync(path)){
  try{
   if(!lstatSync(path).isFile())throw invalid()
   const raw=JSON.parse(readFileSync(path,'utf8'))
   if(!Array.isArray(raw)||raw.length>100)throw invalid()
   for(const x of raw){
    if(typeof x.name!=='string'||typeof x.address!=='string'||!/^p[a-f0-9]{24}$/.test(x.id))throw invalid()
    if(x.source==='github'){
     if(!/^[a-f0-9]{40}$/.test(parseGitHub(x.address).ref))throw invalid()
    }else if(x.source!=='local'||!isAbsolute(x.address))throw invalid()
   }
   items=raw
  }catch{broken=true}
 }
 function save(next){
  if(broken)throw invalid()
  const temp=path+'.'+randomBytes(8).toString('hex')
  writeFileSync(temp,JSON.stringify(next),{flag:'wx',mode:0o600})
  renameSync(temp,path);items=next
 }
 const address=src=>src.source==='local'?src.location:pinnedAddress(src)
 const find=src=>items.find(i=>i.source===src.source&&i.address===address(src))
 function add(src){
  if(!['github','local'].includes(src.source))throw fail(400,'请选择已经检查过的公开项目或本机目录')
  if(find(src))return
  if(items.length>=100)throw fail(409,'常用项目已满，请先移除不再使用的项目')
  save([{id:'p'+randomBytes(12).toString('hex'),name:src.name,source:src.source,address:address(src)},...items])
 }
 function get(id){
  const found=items.find(x=>x.id===id)
  if(!found)throw fail(404,'该项目已移出常用列表，请刷新状态')
  return {source:found.source,value:found.address}
 }
 const list=()=>items.map(({id,name,source,address})=>({id,name,source,address}))
 function remove(id){get(id);save(items.filter(x=>x.id!==id))}
 return {list,add,remove,get,find}
}
