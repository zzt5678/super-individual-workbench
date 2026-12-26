// Example of an independently installed capability, outside the design workbench.
// Content teams can check a draft against a local delivery brief. No network, evaluation or publication.
import {mkdirSync,readFileSync,lstatSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createKernel,fault} from '../../studio/程序/src/agent/kernel.mjs'

export function reviewDraft(input){
 if(!input||typeof input.text!=='string'||input.text.length>50000||!Array.isArray(input.required)||!input.required.length||input.required.length>30||
    input.required.some(w=>typeof w!=='string'||!w.trim()||w.length>100)||!Number.isInteger(input.maxChars)||input.maxChars<1||input.maxChars>50000)throw fault('input')
 const text=input.text.normalize('NFKC').trim(),length=Array.from(text).length
 const missing=input.required.filter(w=>!text.includes(w.normalize('NFKC').trim()))
 return {length,over:Math.max(0,length-input.maxChars),missing,passed:!missing.length&&length<=input.maxChars}
}
export const contentReview={
 id:'copy-review',name:'文案交付核对',about:'交付前核对必备信息和篇幅。',version:'1.0.0',record:['review'],
 async install(){return 'embedded-1'},
 async check(version){if(version!=='embedded-1')throw fault('integrity')},
 async open(){
  let ready=true
  return {review:reviewDraft,alive:()=>ready,close:async()=>{ready=false}}
 },
 async verify(s){
  const spec={required:['尺寸','材质'],maxChars:50}
  const pass=s.review({...spec,text:'尺寸与材质已确定'})
  const missed=s.review({...spec,text:'只写了材质'})
  const long=s.review({...spec,maxChars:1,text:'尺寸与材质'})
  return pass.passed&&!missed.passed&&missed.missing[0]==='尺寸'&&long.over>0
 },
 async execute(s,op,values){
  if(op!=='review')throw fault('invalid')
  return s.review(values)
 }
}
export async function reviewWithKernel(root,values){
 const agent=createKernel({root,adapters:[contentReview]})
 try{
  const job=await agent.launch(contentReview.id).wait
  if(job.stage!=='done')throw fault(job.cause)
  return await agent.execute(contentReview.id,'review',values)
 }finally{await agent.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 process.umask(0o077)
 try{
  const [out,file]=process.argv.slice(2)
  if(!out||!file||!lstatSync(file).isFile()||lstatSync(file).size>250000)throw Error()
  mkdirSync(out,{recursive:true,mode:0o700})
  const result=await reviewWithKernel(out,JSON.parse(readFileSync(file,'utf8')))
  console.log(JSON.stringify(result,null,2))
 }catch{console.error('请指定本机数据目录和一份合法的文案核对 JSON。');process.exitCode=1}
}
