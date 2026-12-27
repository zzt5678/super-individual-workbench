// A scripted OpenAI-compatible chat server on loopback, for the assistant's tests. No real model is called.
import {createServer} from 'node:http'
import {setTimeout as wait} from 'node:timers/promises'
// Each step is one answer: a string, {text,calls,finish,reasoning}, or a function (body) → step. Steps are used in order.
export async function fakeModel(steps){
 const seen=[]
 const server=createServer(async(req,res)=>{
  const parts=[];for await(const b of req)parts.push(b)
  const body=JSON.parse(Buffer.concat(parts).toString('utf8'));seen.push({body,auth:req.headers.authorization||''})
  let s=steps.length>1?steps.shift():steps[0]
  if(typeof s==='function')s=await s(body)
  if(typeof s==='string')s={text:s}
  if(s.status){res.writeHead(s.status,{'Content-Type':'application/json',...(s.headers||{})});return res.end(JSON.stringify(s.body||{error:{message:'x'}}))}
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const send=v=>res.write('data: '+JSON.stringify(v)+'\n\n'),d=delta=>send({model:'fake',choices:[{index:0,delta}]})
  res.write(': keep-alive\n\n')
  if(s.reasoning)d({reasoning_content:s.reasoning})
  for(const piece of (s.text||'').match(/[\s\S]{1,5}/g)||[]){d({content:piece});if(s.slow)await wait(s.slow)}
  if(s.cut){await wait(20);res.destroy();return}
  ;(s.calls||[]).forEach((c,i)=>{const a=typeof c.args==='string'?c.args:JSON.stringify(c.args||{});d({tool_calls:[{index:i,id:c.id||'c'+seen.length+'_'+i,type:'function',function:{name:c.name,arguments:''}}]});for(const p of a.match(/[\s\S]{1,7}/g)||[])d({tool_calls:[{index:i,function:{arguments:p}}]})})
  send({choices:[{index:0,delta:{},finish_reason:s.finish||(s.calls?'tool_calls':'stop')}]})
  send({choices:[],usage:{prompt_tokens:100,completion_tokens:20,prompt_cache_hit_tokens:60}})
  res.end('data: [DONE]\n\n')
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const endpoint='http://127.0.0.1:'+server.address().port+'/v1/chat/completions'
 return {endpoint,seen,close:()=>new Promise(r=>{server.close(r);server.closeAllConnections()})}
}
