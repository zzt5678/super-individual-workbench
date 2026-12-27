// A running workbench whose assistant answers from a script on loopback. Shared by the tests of the jobs that use the
// assistant's model (chat sorting, opinions, brief, questions, splitting, drafting). Not a test file itself.
import {createServer} from 'node:http'
import {rmSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {app} from '../src/server.mjs'
import {fakeModel} from './fake-model.mjs'
export const temp=(t,name)=>{const dir=mkdtempSync(join(tmpdir(),name));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
export const until=async(fn,ms=8000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('等太久了');await new Promise(r=>setTimeout(r,40))}}
// answer(body, user text) → what the model says. state.mode can be changed while it runs; state.hits counts the calls.
export async function scripted(t,answer){
 const state={mode:'ok',hits:0,bodies:[]}
 const fake=await fakeModel([async body=>{
  const c=body.messages.at(-1).content,user=typeof c==='string'?c:c.map(p=>p.text||'').join('')
  state.hits++;state.bodies.push(user)
  if(state.mode==='fail')return {status:400,body:{error:{message:'bad request'}}}
  if(state.mode==='slow')await new Promise(r=>setTimeout(r,250))
  if(state.mode==='garbage')return '我觉得挺好的，没有格式'
  return answer(body,user)
 }])
 t.after(()=>fake.close())
 return Object.assign(state,{endpoint:fake.endpoint,seen:fake.seen})
}
// endpoint '' : the assistant is not active. An address outside this computer needs the boss's consent first.
export async function boot(t,{folder=temp(t,'one-ai-'),key=randomBytes(32).toString('hex'),endpoint='',vision=false,...opts}={}){
 const env=endpoint?{STUDIO_CHAT_ENDPOINT:endpoint,STUDIO_CHAT_MODEL:'fake-1',STUDIO_CHAT_KEY:'k-test',...(vision?{STUDIO_CHAT_VISION:'1'}:{})}:{STUDIO_LINK:'off'}
 const server=app({folder,key,maintenance:false,home:folder,brainOptions:{env,options:{model:{backoff:1,retries:0},workshop:false}},...opts})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const root='http://127.0.0.1:'+server.address().port,seen=[]
 async function api(method,path,body,space='demo'){
  const r=await fetch(root+'/api/v1/'+path,{method,headers:{Authorization:'Bearer '+key,'X-Studio-Space':space,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
  const text=await r.text();seen.push(text)
  let v;try{v=JSON.parse(text)}catch{v=text}
  return {code:r.status,v}
 }
 // Closed when the test ends, even after a failed assertion; closing twice is harmless.
 const close=()=>new Promise(ok=>{if(!server.listening)return ok();server.closeAllConnections();server.close(()=>ok())})
 t.after(close)
 return {server,api,close,root,key,folder,seen,store:server.studio.store}
}
