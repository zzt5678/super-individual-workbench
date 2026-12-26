// Only enabled when the owner clicks a named local client. No keys, background login or CLI account probing.
import {statSync,realpathSync,accessSync,constants} from 'node:fs'
import {dirname,join} from 'node:path'
import {homedir} from 'node:os'
import {cliCandidates,send} from '../transport.mjs'
import {sensitive,textOk} from './protocol.mjs'
const titles={'cli-codex':'Codex','cli-claude':'Claude Code'}
export function personalClients({home=homedir(),env=process.env,transport=send}={}){
 const paths=new Map()
 for(const [kind,label] of Object.entries(titles)){
  const candidates=cliCandidates(kind,{PATH:'/usr/bin:/opt/homebrew/bin:/usr/local/bin'},{platform:process.platform,home})
  if(kind==='cli-codex')candidates.push('/Applications/Codex.app/Contents/Resources/codex')
  for(const file of candidates){
   try{
    const real=realpathSync.native(file),stat=statSync(real)
    const allowed=['/Applications/','/usr/bin/','/usr/local/','/opt/homebrew/',join(home,'.local')+'/',join(home,'.claude')+'/']
    if(!allowed.some(v=>real.startsWith(v))||!stat.isFile()||(stat.mode&0o022)||![0,process.getuid()].includes(stat.uid))continue
    accessSync(real,constants.X_OK)
    paths.set(kind,{path:real,label,dev:stat.dev,ino:stat.ino});break
   }catch{}
  }
 }
 return {list:()=>[...paths].map(([value,a])=>({value,label:a.label})),
  async ask(kind,handoff,signal){
   const entry=paths.get(kind)
   if(!entry||!textOk(handoff,18000)||sensitive(handoff))throw Error('invalid')
   const file=realpathSync.native(entry.path),st=statSync(file)
   if(st.ino!==entry.ino||st.dev!==entry.dev||file!==entry.path||(st.mode&0o022))throw Error('invalid')
   const runenv={HOME:home,PATH:[dirname(process.execPath),'/usr/bin','/bin','/opt/homebrew/bin','/usr/local/bin'].join(':'),LANG:env.LANG||'en_US.UTF-8',TMPDIR:env.TMPDIR||'/private/tmp'}
   const result=await transport({kind,cliPath:file,timeoutSec:120},{system:'只起草文字。不要访问文件、执行命令、改变设置或对外发送。',messages:[{role:'user',content:handoff}]},{env:runenv,signal,retryOnce:false})
   signal.throwIfAborted()
   if(result.truncated||!textOk(result.text,12000)||sensitive(result.text))throw Error('truncated')
   return result.text
  }}
}
