// Create a complete new database copy. Existing destinations are never opened for writing.
import {verifyCopy} from './verify.mjs'
import {backup,DatabaseSync} from 'node:sqlite'
import {join,resolve} from 'node:path'
import {mkdirSync,openSync,closeSync,statSync,chmodSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
export async function snapshot(source,newFolder){
 const from=join(source,'studio.sqlite')
 if(!statSync(from).isFile())throw Error('未找到工作站数据库')
 const read=new DatabaseSync(from,{readOnly:true})
 try{
  const rows=read.prepare('SELECT space,rev,data FROM snapshots ORDER BY space').all()
  if(rows.length!==2||rows.some(r=>JSON.parse(r.data).schema!==2||JSON.parse(r.data).rev!==r.rev))throw Error('记录校验失败')
  mkdirSync(newFolder,{mode:0o700})
  const destination=join(newFolder,'studio.sqlite')
  closeSync(openSync(destination,'wx',0o600))
  await backup(read,destination)
  chmodSync(destination,0o600)
  const {spaces,files}=verifyCopy(destination)
  return {spaces,files}
 }finally{read.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [source,dest]=process.argv.slice(2)
 if(!source||!dest)throw Error('使用 node src/snapshot.mjs 数据目录 全新副本目录')
 const r=await snapshot(resolve(source),resolve(dest));console.log('已校验副本 · '+r.spaces+' 个空间 · '+r.files+' 份数据库附件。不含仅登记路径的原件。')
}
