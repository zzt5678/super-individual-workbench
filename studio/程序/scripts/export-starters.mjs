import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Practice as P} from '../src/practice.mjs'
import {Starters} from '../src/starter.mjs'
const dest=fileURLToPath(new URL('../examples/skills',import.meta.url))
for(const t of Starters){
 P.checkVersion(t)
 const files=P.templateFiles(t,'2026-01-01'),doc=P.markdown({...t,n:t.rev},{id:t.id,project:'',files}),folder=join(dest,doc.name)
 mkdirSync(folder,{recursive:true})
 writeFileSync(join(folder,'SKILL.md'),doc.body)
 if(doc.reference){
  mkdirSync(join(folder,'references'),{recursive:true})
  writeFileSync(join(folder,'references','check.md'),doc.reference)
 }
 if(doc.script){
  mkdirSync(join(folder,'scripts'),{recursive:true})
  writeFileSync(join(folder,'scripts','check.mjs'),doc.script)
 }
 for(const f of files){mkdirSync(join(folder,f.path,'..'),{recursive:true});writeFileSync(join(folder,f.path),f.text)}
 console.log(doc.name)
}
