// Packs the program for a customer or for the Mac app. Never package this folder itself.
import {existsSync,readFileSync,mkdirSync,writeFileSync,lstatSync,chmodSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../studio/',import.meta.url))
// Only release files from the reviewed checksum list. Never enumerate a customer's working folder.
// brain: one customer's settings for the built-in assistant (see brainFrom). The package then works on first start,
// without typing an activation code in.
export function bundle(out,{desktop=false,brain=null}={}){
 if(existsSync(out))throw Error('请使用不存在的新目录')
 const lines=readFileSync(new URL('./client.sha256',import.meta.url),'utf8').trimEnd().split(/\r?\n/)
 const all=lines.map(line=>{
  const rel=line.slice(66)
  if(!/^[a-f0-9]{64}  /.test(line)||!rel.split('/').every(n=>/^[a-zA-Z0-9_一-龥-][a-zA-Z0-9_一-龥. -]*$/.test(n)))throw Error('请检查分发清单')
  let from=root
  for(const part of rel.split('/')){
   from=join(from,part)
   if(lstatSync(from).isSymbolicLink())throw Error('分发路径不能含链接')
  }
  const data=rel.endsWith('.bat')?Buffer.from(readFileSync(from,'utf8').replace(/\r?\n/g,'\r\n')):readFileSync(from)
  if(createHash('sha256').update(data).digest('hex')!==line.slice(0,64))throw Error('文件与发布清单不一致：'+rel)
  return {rel,data}
 })
 mkdirSync(out,{mode:0o700})
 const list=[]
 for(const {rel,data} of all){
  if(desktop&&(!rel.startsWith('程序/')||rel.startsWith('程序/scripts/')))continue
  const to=join(out,rel)
  mkdirSync(dirname(to),{recursive:true})
  writeFileSync(to,data,{flag:'wx'})
  if(rel.endsWith('.command'))chmodSync(to,0o755)
  list.push(rel)
 }
 if(brain)writeFileSync(join(out,'程序','brain-model.local.json'),JSON.stringify(brain)+'\n',{flag:'wx',mode:0o600})
 return list
}
export async function brainFrom(file){
 const {decodeActivation,check}=await import('../studio/程序/src/brain/model.mjs'),text=readFileSync(resolve(file),'utf8').trim()
 // Either the settings file the relay's own tool writes, or the code pasted into a file. The relay enforces the date
 // itself, so a renewal there reaches a package that is already out.
 return text.startsWith('{')?check(JSON.parse(text)):{...decodeActivation(text),until:0}
}
const help='node operator/manage.mjs pack <新目录> [--code 激活码文件]'
async function main(){
 process.umask(0o077)
 const [op,a,...args]=process.argv.slice(2)
 if(!op||op==='help'){console.log(help);return}
 // The code comes from a file so it never lands in the shell history.
 const i=args.indexOf('--code'),file=i<0?'':args.splice(i,2)[1]
 if(op!=='pack'||!a||args.length||i>=0&&!file)throw Error(help)
 const list=bundle(resolve(a),{brain:file?await brainFrom(file):null})
 console.log('客户程序已生成，文件数 '+list.length+(file?'。已放入内置助手的激活信息，这份包只给这一位客户':''))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(e=>{console.error(e.message);process.exitCode=1})
}
