// Maintainer only. Run after staging the customer files for a release, then review the resulting list.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../studio/',import.meta.url))
const paths=['打开设计所工作台.command','关闭本机服务.command','打开设计所工作台.bat','关闭本机服务.bat','使用说明.md','index.html','程序/index.html','程序/src','程序/scripts/node-runtime.zsh','程序/scripts/windows/studio.ps1','程序/assets','程序/icons','演示配图']
const names=execFileSync('git',['ls-files','-z','--',...paths],{cwd,encoding:'utf8'}).split('\0').filter(Boolean)
if(!names.includes('程序/index.html')||!names.includes('程序/src/server.mjs'))throw Error('请在完整的仓库中运行')
const lines=names.map(n=>{
 const raw=readFileSync(new URL('../studio/'+n,import.meta.url))
 const data=n.endsWith('.bat')?Buffer.from(raw.toString().replace(/\r?\n/g,'\r\n')):raw
 return createHash('sha256').update(data).digest('hex')+'  '+n
})
writeFileSync(new URL('./client.sha256',import.meta.url),lines.join('\n')+'\n')
console.log('请检查客户程序清单，共 '+names.length+' 项')
