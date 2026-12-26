// Per-installation receipts live outside business data. Only generated IDs can name installation directories.
import {join} from 'node:path'
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,writeFileSync,accessSync,constants} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {digest,includePath,publicPath,projectBudget} from './deploy-source.mjs'
import {readInside} from './watch.mjs'
import {fail} from './http.mjs'
const validId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
const conflict=()=>fail(409,'安装目录、标记或权限已变化。已停止，原文件保留')
const dir=p=>{
 if(!lstatSync(p).isDirectory()||realpathSync.native(p)!==p)throw conflict()
 return p
}
const make=p=>{mkdirSync(p,{mode:0o700});return dir(p)}
const put=(path,buf)=>writeFileSync(path,buf,{flag:'wx',mode:0o600})
const identity=p=>{const st=lstatSync(dir(p));return st.dev+'-'+st.ino}
export function installs({folder,home}){
 const file=join(folder,'deployments.local.json')
 const pathFor=(id,archived=false)=>{
  if(!validId(id))throw conflict()
  return join(realpathSync.native(home),'StudioApps',(archived?'Archived-':'App-')+id)
 }
 let items=[],broken=false
 if(existsSync(file)){
  try{
   if(!lstatSync(file).isFile())throw conflict()
   const data=JSON.parse(readFileSync(file,'utf8'))
   if(!Array.isArray(data)||!data.every(x=>validId(x?.id)))throw conflict()
   items=data
   for(const x of items)if(x.stage==='creating')x.stage='interrupted'
  }catch{broken=true}
 }
 function save(){
  if(broken)throw fail(409,'本机安装记录无法校验，未覆盖原文件')
  const tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp'
  put(tmp,JSON.stringify(items))
  renameSync(tmp,file)
 }
 function target(id){
  if(broken)throw fail(409,'请先恢复本机安装记录')
  const root=pathFor(id),parent=join(realpathSync.native(home),'StudioApps')
  if(existsSync(parent))dir(parent)
  try{accessSync(existsSync(parent)?parent:realpathSync.native(home),constants.W_OK)}catch{throw fail(409,'当前用户目录不能写入，请核对位置或权限')}
  try{lstatSync(root);throw conflict()}catch(e){if(e.code!=='ENOENT')throw conflict()}
  return root
 }
 function locate(id){
  const x=items.find(i=>i.id===id&&!i.archived)
  if(!x)throw fail(404,'找不到这次安装记录')
  const root=pathFor(id)
  if(identity(root)!==x.identity||readInside(root,'.studio-id').bytes.toString()!==id)throw conflict()
  return {x,root}
 }
 function begin(id,src){
  const root=target(id),parent=join(realpathSync.native(home),'StudioApps')
  if(!existsSync(parent))make(parent)
  dir(parent);make(root)
  put(join(root,'.studio-id'),id)
  const x={id,identity:identity(root),name:src.name,source:src.source,commit:src.commit||'',voice:!!src.voice,stage:'creating',at:Date.now(),hashes:{}}
  items.unshift(x);save()
  const project=make(join(root,'project'))
  for(const [rel,bytes] of src.files){
   if(!(x.source==='github'?publicPath:includePath)(rel))throw conflict()
   let p=dir(project)
   const parts=rel.split('/')
   for(const part of parts.slice(0,-1)){
    p=join(p,part)
    if(!existsSync(p))make(p)
    dir(p)
   }
   put(join(p,parts.at(-1)),bytes)
   x.hashes[rel]=digest(bytes)
  }
  save()
  verified(id)
  return root
 }
 function verified(id){
  const {x,root}=locate(id)
  const project=dir(join(root,'project'))
  const files=new Map()
  let remaining=projectBudget()
  for(const [rel,hash] of Object.entries(x.hashes)){
   if(!(x.source==='github'?publicPath:includePath)(rel))throw conflict()
   const b=readInside(project,rel,remaining)
   remaining-=b.size
   if(b.links!==1||digest(b.bytes)!==hash)throw fail(409,'已安装文件有改动，请重新检查项目。原文件已保留')
   files.set(rel,b.bytes)
  }
  if(!files.size)throw conflict()
  return {files,voice:x.voice,root,x}
 }
 function finish(id,changes){
  const item=items.find(x=>x.id===id)
  if(item){Object.assign(item,changes);save()}
 }
 function archive(id){
  const {x,root}=locate(id),dest=pathFor(id,true)
  try{lstatSync(dest);throw conflict()}catch(e){if(e.code!=='ENOENT')throw conflict()}
  renameSync(root,dest)
  x.archived=true
  try{save()}catch(e){x.archived=false;if(!existsSync(root))renameSync(dest,root);throw e}
  return dest
 }
 function list(){
  return items.map(({id,name,at,stage,route,entry,commit,archived,voice})=>({id,name,at,stage,route,entry,commit,voice,archived:!!archived,root:pathFor(id,archived)}))
 }
 return {target,begin,finish,archive,verified,list}
}
