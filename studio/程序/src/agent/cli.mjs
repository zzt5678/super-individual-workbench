// Local command-line host for use outside the desktop workbench. No network or model credentials needed.
import {readFileSync,mkdirSync,realpathSync,lstatSync,writeFileSync} from 'node:fs'
import {resolve,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createAgent} from './capabilities.mjs'
import {fault,safeError} from './kernel.mjs'
import {questionPlan} from './planning.mjs'
const help=[
 'node cli.mjs <本机数据目录> verify [drawings|tasks]',
 'node cli.mjs <本机数据目录> plan <一句话>',
 'node cli.mjs <本机数据目录> import <一个PDF>',
 'node cli.mjs <本机数据目录> find <图号或关键词>',
 'node cli.mjs <本机数据目录> page <结果ID> <页码> <新PNG文件>',
 'node cli.mjs <本机数据目录> check <一个CSV>',
 'node cli.mjs <本机数据目录> report'
].join('\n')
const file=(p,max)=>{
 const st=lstatSync(p)
 if(!st.isFile()||st.size>max||st.size<1)throw fault('input')
 return readFileSync(p)
}
export async function main(argv){
 const [folder,op,arg,num,out]=argv
 if(!folder||!op)return help
 if(!['plan','report','verify','import','find','page','check'].includes(op))throw fault('invalid')
 const root=resolve(folder)
 mkdirSync(root,{recursive:true,mode:0o700})
 if(!lstatSync(root).isDirectory())throw fault('invalid')
 const agent=createAgent({root:realpathSync.native(root)})
 try{
  if(op==='report')return {format:'studio-agent-feedback-1',rows:agent.report()}
  if(op==='plan')return questionPlan(arg,agent.recognize(arg)||undefined)
  const launch=async id=>{
   const result=await agent.launch(id).wait
   if(result.stage!=='done')throw fault(result.cause)
   return {id,status:'verified',checks:result.steps.map(x=>x.key)}
  }
  if(op==='verify'){
   const checks=[]
   for(const id of arg?[arg]:agent.summary().filter(t=>t.available).map(t=>t.id))checks.push(await launch(id))
   return checks
  }
  if(!arg)throw fault('input')
  if(op==='check'){
   await launch('tasks')
   return await agent.execute('tasks','check',{bytes:file(arg,2*1024*1024)})
  }
  await launch('drawings')
  if(op==='import')return await agent.execute('drawings','put',{name:basename(arg),bytes:file(arg,32*1024*1024)})
  if(op==='page'){
   if(!out||!out.toLowerCase().endsWith('.png'))throw fault('input')
   const bytes=await agent.execute('drawings','page',{id:arg,page:Number(num)})
   writeFileSync(out,bytes,{mode:0o600,flag:'wx'})
   return {bytes:bytes.length}
  }
  return await agent.execute('drawings','find',{q:arg})
 }finally{await agent.close()}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 process.umask(0o077)
 main(process.argv.slice(2)).then(result=>console.log(typeof result==='string'?result:JSON.stringify(result,null,2))).catch(e=>{
  console.error(safeError(e).message);process.exitCode=1
 })
}
