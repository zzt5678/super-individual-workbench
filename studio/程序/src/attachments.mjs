import {join,sep} from 'node:path'
import {lstatSync,realpathSync,readFileSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
// Attachment housekeeping. A file is an orphan when no state of its space mentions its id
// (current data, history and undo records included) and it is older than the grace period.
export const GRACE_MS=7*864e5
export function orphanIds(rows,data,cutoff){
 return rows.filter(r=>(r.created??0)<cutoff&&!data.includes(r.id)).map(r=>r.id)
}
export function sweep(store,{now=Date.now(),grace=GRACE_MS,log}={}){
 let removed=0,bytes=0
 store.tx(()=>{
  for(const {space,data} of store.db.prepare('SELECT space,data FROM snapshots').all()){
   const rows=store.db.prepare('SELECT id,created,COALESCE(size,length(bytes)) AS size FROM files WHERE space=?').all(space)
   for(const id of orphanIds(rows,data,now-grace)){
    bytes+=Number(rows.find(r=>r.id===id).size||0)
    store.db.prepare('DELETE FROM files WHERE id=? AND space=?').run(id,space);removed++
   }
  }
 })
 if(removed)log?.info('sweep',{removed,bytes})
 return {removed,bytes}
}
export const inUse=(store,space,id)=>store.db.prepare('SELECT data FROM snapshots WHERE space=?').get(space).data.includes(id)
// ---------- upload rules (one list for every way in: owner uploads, the staff page, AI images, the gateway) ----------
const MB=1024*1024
export const FILE_EXTS=['png','jpg','jpeg','webp','pdf','dwg','dxf','blend','fbx','glb','obj','3dm','skp','zip','tif','txt','md','csv','json','docx','xlsx']
export const UPLOAD={
 exts:FILE_EXTS,
 maxBytes:100*MB,                                       // owner upload, one file
 reply:{count:9,each:8*MB,total:24*MB,thumb:96*1024},   // staff page: files per reply, per file, all files, one preview picture
 image:5*MB,                                            // largest picture sent to a model or handed to an assistant
 images:4,                                              // pictures per model call
 imagesBytes:12*MB                                      // all pictures of one model call
}
export const extOf=name=>{const m=/\.([A-Za-z0-9]{1,5})$/.exec(String(name||''));return m?m[1].toLowerCase():''}
export const allowedName=name=>typeof name==='string'&&name.length>0&&name.length<=170&&!/[\/\\:\u0000-\u001f]/.test(name)&&FILE_EXTS.includes(extOf(name))
// File signatures for the formats whose content we can recognise. Others rely on the extension list.
const magic={pdf:[[0x25,0x50,0x44,0x46]],png:[[0x89,0x50,0x4e,0x47]],jpg:[[0xff,0xd8,0xff]],jpeg:[[0xff,0xd8,0xff]],gif:[[0x47,0x49,0x46,0x38]],webp:[[0x52,0x49,0x46,0x46]],zip:[[0x50,0x4b,0x03,0x04],[0x50,0x4b,0x05,0x06]],docx:[[0x50,0x4b,0x03,0x04]],xlsx:[[0x50,0x4b,0x03,0x04]],pptx:[[0x50,0x4b,0x03,0x04]],tif:[[0x49,0x49,0x2a,0x00],[0x4d,0x4d,0x00,0x2a]],glb:[[0x67,0x6c,0x54,0x46]]}
export function signatureOk(name,bytes){
 const ext=extOf(name),sigs=magic[ext]
 if(!sigs)return true
 const head=sigs.some(sig=>sig.every((b,i)=>bytes[i]===b))
 return ext==='webp'?head&&Buffer.from(bytes.subarray(8,12)).toString('latin1')==='WEBP':head
}
// '' when the file may be stored, otherwise the reason in plain words.
export function uploadProblem(name,bytes,max=UPLOAD.maxBytes){
 if(!bytes?.length)return '空文件'
 if(bytes.length>max)return '文件超过 '+Math.round(max/MB)+' MB，请另发，并写明文件名'
 if(!allowedName(name))return '这种文件不能存进来（支持 '+FILE_EXTS.join('、')+'）'
 if(!signatureOk(name,bytes))return '附件内容和文件类型不一致，请重新导出后再交'
 return ''
}
// Picture type from the first bytes (never from the name), for model calls and the gateway.
export const sniffImage=b=>b[0]===0xff&&b[1]===0xd8?'image/jpeg':b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47?'image/png':b.length>11&&Buffer.from(b.subarray(0,4)).toString('latin1')==='RIFF'&&Buffer.from(b.subarray(8,12)).toString('latin1')==='WEBP'?'image/webp':Buffer.from(b.subarray(0,3)).toString('latin1')==='GIF'?'image/gif':''
// ---------- 成果目录: where the boss's own AI leaves finished work for one task or work item ----------
// <data folder>/成果/<safe name of the ref>/. Only plain files directly inside that folder are taken, never links,
// sub-folders or anything that resolves outside it, and only with the same type and size rules as uploads.
export const OUT_DIR='成果',EXPORT_DIR='取出的文件'
export const refDirName=ref=>{const m=/^(task|work):([A-Za-z0-9_-]{1,80})$/.exec(String(ref||''));return m?m[1]+'-'+m[2]:''}
export function outputDir(folder,ref,{create=false}={}){
 const name=refDirName(ref)
 if(!folder||!name)return ''
 const dir=join(folder,OUT_DIR,name)
 if(create)mkdirSync(dir,{recursive:true,mode:0o700})
 return dir
}
// Why this file name cannot be taken from the folder ('' when it can). Pure apart from reading the folder.
export function outputProblem(folder,ref,name){
 const dir=outputDir(folder,ref)
 if(!dir)return '这件事的编号不对'
 if(typeof name!=='string'||!name||name.length>170||/^\./.test(name)||/[\/\\:\u0000-\u001f]/.test(name)||name==='..')return '文件名「'+String(name).slice(0,40)+'」不行：只写文件名，不带文件夹'
 if(!allowedName(name))return '「'+name+'」这种文件不能收（支持 '+FILE_EXTS.join('、')+'）'
 const file=join(dir,name)
 let st
 try{st=lstatSync(file)}catch{return '成果目录里没有「'+name+'」'}
 if(st.isSymbolicLink()||!st.isFile())return '「'+name+'」不是普通文件'
 try{
  const real=realpathSync(file),root=realpathSync(dir),base=realpathSync(join(folder,OUT_DIR))
  if(!real.startsWith(root+sep)||!root.startsWith(base+sep))return '「'+name+'」不在成果目录里'
 }catch{return '读不到「'+name+'」'}
 if(st.size<=0)return '「'+name+'」是空文件'
 if(st.size>UPLOAD.maxBytes)return '「'+name+'」超过 '+Math.round(UPLOAD.maxBytes/MB)+' MB'
 return ''
}
// Files named by a 「成果」 proposal, stored as attachments of this space. Throws with the first problem.
export function collectOutputs(store,space,folder,ref,names){
 const list=Array.isArray(names)?names:[]
 if(list.length>UPLOAD.reply.count)throw Error('一次最多交 '+UPLOAD.reply.count+' 个文件')
 const out=[]
 for(const name of list){
  const problem=outputProblem(folder,ref,name)
  if(problem)throw Error(problem)
  const bytes=readFileSync(join(outputDir(folder,ref),name))
  const bad=uploadProblem(name,bytes)
  if(bad)throw Error('「'+name+'」：'+bad)
  const sha=createHash('sha256').update(bytes).digest('hex')
  const same=store.db.prepare('SELECT id FROM files WHERE space=? AND sha=?').get(space,sha)
  let id=same?.id
  if(id)store.db.prepare('UPDATE files SET created=? WHERE id=?').run(Date.now(),id)
  else{id='blob_'+randomUUID();store.db.prepare('INSERT INTO files(id,space,bytes,created,sha,size) VALUES (?,?,?,?,?,?)').run(id,space,bytes,Date.now(),sha,bytes.length)}
  out.push({id,name,size:bytes.length})
 }
 return out
}
// Writes an attachment out to <data folder>/取出的文件/<sub>/<name> so software on this computer (Blender …) can open it.
// sub may be a list of folder names (a skill keeps its scripts/ and references/ folders, so its links still work).
export function materialize(folder,sub,name,bytes){
 const safe=v=>String(v||'').replace(/[\/\\:\u0000-\u001f]/g,'_').replace(/^\.+/,'_').slice(0,120)||'file'
 const dir=join(folder,EXPORT_DIR,...[].concat(sub).slice(0,4).map(safe))
 mkdirSync(dir,{recursive:true,mode:0o700})
 const file=join(dir,safe(name))
 let same=false
 try{const st=lstatSync(file);same=st.isFile()&&!st.isSymbolicLink()&&st.size===bytes.length}catch{}
 if(!same){try{rmSync(file,{force:true})}catch{};writeFileSync(file,bytes,{mode:0o600})}
 return file
}
