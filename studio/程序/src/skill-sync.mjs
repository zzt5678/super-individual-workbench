// 「把技能装到我的 AI 里」: writes the skill pack to folders the boss's own AI reads.
// Targets: the data folder's 技能包 (always), Claude Code personal skills (~/.claude/skills) and the
// folder Codex reads for user skills (~/.agents/skills, per the public Codex skills docs).
// Rules: only folders that carry this workbench's marker file are updated or removed; a dry run lists
// what would change and the write must quote that list back (expect); no path may leave the target.
import {createHash} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readdirSync,readFileSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve,sep} from 'node:path'
import {Practice} from './practice.mjs'
import {ContextPack} from './context-pack.mjs'
import {fail} from './http.mjs'

export const MARK='.studio-workbench'
const SEG=/^[A-Za-z0-9_][A-Za-z0-9._-]{0,79}$/
const sha=b=>createHash('sha256').update(b).digest('hex')
const top=p=>p.includes('/')?p.slice(0,p.indexOf('/')):'.'
// A relative path inside a target: plain segments, no dot-dot, at most three deep.
export function safePath(p){
 const parts=typeof p==='string'?p.split('/'):[]
 return parts.length>=1&&parts.length<=4&&parts.every(x=>SEG.test(x)&&x!=='..'&&x!=='.')&&p!==MARK&&!parts.includes(MARK)
}
export function inside(dir,p){
 const root=resolve(dir),abs=resolve(root,p)
 return abs.startsWith(root+sep)?abs:''
}
// Pure. files: [{path, sha}] wanted; existing: [{folder, marked, files:[{path, sha}], link?}] found on disk
// (folder '.' holds root-level files). → {write:[{path,change}], remove:[path], keep:[path], blocked:[{folder,why}]}
export function plan(files,existing){
 const byFolder=new Map((existing||[]).map(e=>[e.folder,e])),want=new Set(files.map(f=>f.path))
 const write=[],keep=[],remove=[],blocked=[],seen=new Set()
 for(const f of files){
  const folder=top(f.path),e=byFolder.get(folder)
  if(!safePath(f.path)){if(!seen.has(f.path)){seen.add(f.path);blocked.push({folder:f.path,why:'名字不合规，没有写'})}continue}
  if(e&&(!e.marked||e.link)){
   if(!seen.has(folder)){seen.add(folder);blocked.push({folder,why:e.link?'这是一个链接，不跟进去写':'这个文件夹不是工作台装的，没有动它'})}
   continue
  }
  const old=e?.files.find(x=>x.path===f.path)
  if(old?.link){blocked.push({folder:f.path,why:'这是一个链接，不覆盖'});continue}
  if(old&&old.sha===f.sha)keep.push(f.path)
  else write.push({path:f.path,change:old?'update':'new'})
 }
 for(const e of existing||[]){
  if(!e.marked||e.link)continue
  for(const x of e.files)if(!want.has(x.path)&&!x.link)remove.push(x.path)
 }
 return {write,remove:remove.sort(),keep,blocked}
}
// What sits in the target now. Only folders that are wanted or carry the marker are looked at.
export function scan(dir,wantFolders,rootFiles=false){
 const out=[]
 if(!existsSync(dir))return out
 const list=(folder,base,depth)=>{
  const files=[]
  const walk=(abs,rel,d)=>{
   for(const name of readdirSync(abs)){
    if(files.length>2000)return
    const p=rel?rel+'/'+name:name,full=join(abs,name),st=lstatSync(full)
    if(name===MARK&&!rel)continue
    if(st.isSymbolicLink()){files.push({path:base+p,link:true});continue}
    if(st.isDirectory()){if(d<3)walk(full,p,d+1);continue}
    if(st.isFile())files.push({path:base+p,sha:sha(readFileSync(full))})
   }
  }
  walk(folder,'',depth)
  return files
 }
 for(const name of readdirSync(dir)){
  const full=join(dir,name),st=lstatSync(full)
  if(!st.isDirectory()&&!st.isSymbolicLink())continue
  const marked=!st.isSymbolicLink()&&existsSync(join(full,MARK))
  if(!marked&&!wantFolders.has(name))continue
  out.push({folder:name,marked,link:st.isSymbolicLink(),files:st.isSymbolicLink()?[]:list(full,name+'/',0)})
 }
 if(rootFiles){
  // The 技能包 folder itself: root files belong to us when the folder carries the marker or is new.
  const marked=existsSync(join(dir,MARK))||readdirSync(dir).length===0
  const files=readdirSync(dir).filter(n=>n!==MARK).map(n=>({n,st:lstatSync(join(dir,n))})).filter(x=>x.st.isFile()||x.st.isSymbolicLink()&&!x.st.isDirectory())
   .map(({n,st})=>st.isSymbolicLink()?{path:n,link:true}:{path:n,sha:sha(readFileSync(join(dir,n)))})
  out.push({folder:'.',marked,files})
 }
 return out
}
// Carries out a plan. Every path is checked again here; folders are created only below the target.
export function apply(dir,files,p,stamp){
 const root=resolve(dir),body=new Map(files.map(f=>[f.path,f.data]))
 mkdirSync(root,{recursive:true})
 const touched=new Set()
 for(const w of p.write){
  const abs=inside(root,w.path);if(!abs||!safePath(w.path))throw Error('路径越界：'+w.path)
  const parts=w.path.split('/');let cur=root
  for(const part of parts.slice(0,-1)){
   cur=join(cur,part)
   if(existsSync(cur)){if(lstatSync(cur).isSymbolicLink()||!lstatSync(cur).isDirectory())throw Error('路径上有链接或同名文件：'+w.path)}
   else mkdirSync(cur)
  }
  if(existsSync(abs)&&lstatSync(abs).isSymbolicLink())throw Error('不覆盖链接：'+w.path)
  writeFileSync(abs,body.get(w.path))
  touched.add(top(w.path))
 }
 for(const k of p.keep)touched.add(top(k))
 for(const r of p.remove){
  const abs=inside(root,r);if(!abs||!safePath(r))throw Error('路径越界：'+r)
  if(existsSync(abs)&&lstatSync(abs).isFile())unlinkSync(abs)
 }
 // Marker in every folder we own; folders we emptied lose the marker and are removed when nothing else is left.
 for(const folder of touched){
  const at=folder==='.'?root:join(root,folder)
  writeFileSync(join(at,MARK),JSON.stringify({by:'设计所工作台',note:'这个文件夹由设计所工作台的「装到我的 AI 里」写入。删掉这个文件后，工作台就不会再动这个文件夹。',at:stamp})+'\n')
 }
 // Empty sub-folders left by removals go; a folder we no longer want loses its marker and goes too.
 const prune=abs=>{
  if(!existsSync(abs)||lstatSync(abs).isSymbolicLink()||!lstatSync(abs).isDirectory())return false
  let empty=true
  for(const n of readdirSync(abs)){if(!prune(join(abs,n)))empty=false}
  if(empty)rmdirSync(abs)
  return empty
 }
 for(const folder of new Set(p.remove.map(top))){
  const at=folder==='.'?root:inside(root,folder);if(!at||!existsSync(at))continue
  for(const n of readdirSync(at))if(n!==MARK)prune(join(at,n))
  if(folder!=='.'&&!touched.has(folder)&&readdirSync(at).every(n=>n===MARK)){if(existsSync(join(at,MARK)))unlinkSync(join(at,MARK));rmdirSync(at)}
 }
}
// The files for one target. readFile(id) → Buffer for uploaded attachments (null when missing).
export function packFor(s,day,target,readFile){
 const raw=Practice.exportPack(s,day,{files:true})
 const out=[],missing=[]
 for(const f of raw){
  if(typeof f.text==='string')out.push({path:f.path,data:Buffer.from(f.text)})
  else{const b=readFile(f.fileId);if(b)out.push({path:f.path,data:Buffer.from(b)});else missing.push(f.path)}
 }
 if(target==='folder'){
  // Same extras as the downloaded pack (README and the rules file come from ContextPack).
  for(const [path,text] of ContextPack.exportPack(s,day))if(!path.includes('/')&&!out.some(f=>f.path===path))out.push({path,data:Buffer.from(String(text))})
  return {files:out,missing}
 }
 // Agent-skill folders only: the index and the firm's rules become one more skill, studio-index.
 const index=out.find(f=>f.path==='AGENTS.md')?.data.toString()||''
 const rules=ContextPack.exportPack(s,day).find(e=>e[0]==='studio-rules.md')?.[1]||''
 const desc='设计所的经验目录和所里的规矩。做设计所的任何工作（方案、效果图、建模、报价、验收、给客户回话）之前先读，按目录找到相符的 studio-* 技能。'
 const body=['---','name: studio-index','description: '+JSON.stringify(desc),'---','',index.replace(/\]\((studio-[a-z0-9-]+)\/SKILL\.md\)/g,'](../$1/SKILL.md)'),'',String(rules).replace(/^# /m,'## '),''].join('\n')
 return {files:[...out.filter(f=>f.path.includes('/')),{path:'studio-index/SKILL.md',data:Buffer.from(body)}],missing}
}
export function targets(dataDir,home){
 const claudeHome=join(home,'.claude'),codexHome=join(home,'.codex'),agentsHome=join(home,'.agents')
 return [
  {id:'folder',title:'工作台的「技能包」文件夹',dir:join(dataDir,'技能包'),available:true,why:'',
   howto:'这个文件夹在工作台的数据目录里，随时可以写。让你的 AI 读它：Claude Code 或 Codex 里说「先读 <这个文件夹>/AGENTS.md，再按里面的目录找技能」；网页版 AI 就把需要的 SKILL.md 和附带文件拖进对话。'},
  {id:'claude',title:'Claude Code',dir:join(claudeHome,'skills'),available:existsSync(claudeHome),why:existsSync(claudeHome)?'':'这台电脑上没找到 Claude Code（没有 ~/.claude 文件夹）',
   howto:'写到 Claude Code 的个人技能文件夹（~/.claude/skills），每条技能一个 studio- 开头的文件夹，另有 studio-index 是目录和所里的规矩。装好后新开一个 Claude Code 会话就能用。'},
  {id:'codex',title:'Codex',dir:join(agentsHome,'skills'),available:existsSync(codexHome)||existsSync(agentsHome),why:existsSync(codexHome)||existsSync(agentsHome)?'':'这台电脑上没找到 Codex（没有 ~/.codex 文件夹）',
   howto:'写到 Codex 读个人技能的文件夹（~/.agents/skills，按 Codex 公开文档），每条技能一个 studio- 开头的文件夹。装好后重新打开 Codex 就能用。'}
 ]
}
const digest=(target,p,files)=>sha(JSON.stringify([target,p,files.map(f=>[f.path,sha(f.data)])])).slice(0,24)
// ctx: {store, log?, home?}. home defaults to STUDIO_SKILL_HOME or the user's home folder (tests pass a fake one).
export function registerSkillSync(A,ctx){
 const {store,log}=ctx
 const home=()=>ctx.home||process.env.STUDIO_SKILL_HOME||homedir()
 const list=()=>targets(store.folder,home())
 const readFile=space=>id=>{const row=store.db.prepare('SELECT bytes FROM files WHERE id=? AND space=?').get(String(id||''),space);return row?Buffer.from(row.bytes):null}
 const view=t=>({id:t.id,title:t.title,dir:t.dir,available:t.available,why:t.why,howto:t.howto})
 A('GET','/api/v1/skills/sync',c=>c.send(200,{targets:list().map(view)}))
 A('POST','/api/v1/skills/sync',async c=>{
  const v=await c.json(4096)
  const t=list().find(x=>x.id===v?.target)
  if(!t)throw fail(400,'请选择要装到哪里')
  if(!t.available)throw fail(400,t.why||'这个位置现在用不了')
  const s=store.get(c.space,c.ownerDay())
  const {files,missing}=packFor(s,c.ownerDay(),t.id,readFile(c.space))
  const wanted=files.map(f=>({path:f.path,sha:sha(f.data)}))
  const p=plan(wanted,scan(t.dir,new Set(files.map(f=>top(f.path)).filter(x=>x!=='.')),t.id==='folder'))
  const expect=digest(t.id,p,files)
  const size=new Map(files.map(f=>[f.path,f.data.length]))
  const out={...view(t),write:p.write.map(w=>({...w,bytes:size.get(w.path)})),remove:p.remove,keep:p.keep,blocked:p.blocked,missing,expect,skills:new Set(files.map(f=>top(f.path)).filter(x=>x!=='.')).size}
  if(v.dryRun===true||v.expect===undefined)return c.send(200,{...out,dryRun:true})
  if(v.expect!==expect)throw fail(409,'要写的内容刚变过，请重新看一遍清单再确认')
  apply(t.dir,files,p,new Date().toISOString())
  log?.info?.('skill-sync',{target:t.id,write:p.write.length,remove:p.remove.length})
  c.send(200,{...out,done:true})
 },{space:true})
}
