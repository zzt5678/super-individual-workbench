import {spawn,execFile} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname} from 'node:path'
import {once} from 'node:events'
export const almaRevision='dfb77dd524bfcd25822ca55ab3db1e7a46baddca'
const helper=name=>fileURLToPath(new URL('../../../../../Helpers/'+name,import.meta.url))
export function installedHost(){
 const agent=helper('StudioAgent'),compute=helper('StudioCompute')
 return existsSync(agent)?{agent,compute:existsSync(compute)?compute:null}:null
}
const env={LANG:'zh_CN.UTF-8',PATH:'/usr/bin:/bin',GOMAXPROCS:'2'}
export const fault=message=>Object.assign(Error('agent'),{userText:message})

// One isolated pipe pair per desktop turn. The upstream GenerateText in
// StudioAgent owns PrepareStep, generation, execution, results and termination.
// These events adapt our existing signed model link and local business APIs.
export async function runAlma({host,goal,tools,active,signal,generate,execute,onStep}){
 signal.throwIfAborted()
 const child=spawn(host.agent,[],{cwd:dirname(host.agent),env,stdio:['pipe','pipe','ignore'],windowsHide:true})
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity})
 const exited=once(child,'close').catch(()=>[-1])
 const stop=()=>{if(child.exitCode===null&&!child.killed)child.kill('SIGTERM')}
 signal.addEventListener('abort',stop,{once:true})
 child.stdin.on('error',()=>{})
 const send=v=>{signal.throwIfAborted();child.stdin.write(JSON.stringify(v)+'\n')}
 let end,issued,steps=0
 try{
  send({goal,tools,active:active()})
  for await(const line of lines){
   signal.throwIfAborted()
   const e=JSON.parse(line)
   if(e.type==='model'){
    issued=await generate(e)
    send(issued)
   }else if(e.type==='execute'){
    if(e.tool!=='repair'&&e.tool!==issued?.tool)throw Error('tool')
    const result=await execute(e.tool,e.args,e.id)
    send({id:e.id,output:result.observation,stop:!!result.stop,active:active()})
   }else if(e.type==='step'){
    if(e.index!==steps++||e.calls!==e.outputs)throw Error('tool')
    onStep?.(e)
   }else if(e.type==='done'){
    if(e.upstream!==almaRevision||e.steps!==steps)throw Error('tool')
    end=e
    break
   }else throw Error('tool')
  }
  signal.throwIfAborted()
  if(!end)throw fault('执行服务中断。已完成的步骤保存在这次任务的过程里。')
  return end
 }finally{
  signal.removeEventListener('abort',stop)
  lines.close();child.stdin.end()
  if(!end)stop()
  await exited
 }
}

// JavaScriptCore is a separate, short-lived calculator. It receives plain data.
// No Node globals, host functions, model key, file handles or network APIs.
export async function calculate(bin,code,data,signal){
 if(!bin||typeof code!=='string'||!code.trim())throw Error('formula')
 return new Promise((resolve,reject)=>{
  const child=execFile(bin,[],{signal,timeout:6000,killSignal:'SIGKILL',env,cwd:dirname(bin),maxBuffer:550000,encoding:'utf8'},(err,stdout)=>{
   if(err)return reject(Error(({3:'syntax',4:'undefined_variable',5:'bad_type',6:'missing_result',7:'reduce_output'})[err.code]||'formula'))
   try{resolve(JSON.parse(stdout))}catch{reject(Error('formula'))}
  })
  child.stdin.on('error',()=>{})
  child.stdin.end(JSON.stringify({code,data}))
 })
}
