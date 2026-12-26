// Offline only. Compare validated aggregate counts, never interpolate text copied from a client.
import {readFileSync,lstatSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const expected=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=1e8
const ok=v=>{if(!v)throw Error('报告格式不符，已停止。请使用未修改的「导出运行统计」文件。')}
export function summarize(reports){
 const stats=new Map()
 for(const p of reports){
  ok(expected(p,['format','rows'])&&p.format==='studio-agent-feedback-1'&&Array.isArray(p.rows)&&p.rows.length<=2)
  for(const group of p.rows){
   ok(expected(group,['id','version','environment','results','fixes'])&&['tasks','drawings'].includes(group.id)&&
    typeof group.version==='string'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(group.version)&&typeof group.environment==='string'&&/^(darwin|win32|linux)-(x64|arm64)$/.test(group.environment))
   ok(Array.isArray(group.results)&&group.results.length<=256&&Array.isArray(group.fixes)&&group.fixes.length<=40)
   const key=[group.id,group.version,group.environment].join(' ')
   if(!stats.has(key))stats.set(key,{tool:group.id,version:group.version,system:group.environment,enabled:0,attempted:0,workDone:0,workFailed:0,poor:0,positive:0,failures:{},repairs:{}})
   const out=stats.get(key)
   for(const s of group.results){
    ok(expected(s,['action','stage','cause','n','positive','negative'])&&['enable','restore','check','repair','revert','task.check','task.put','task.find'].includes(s.action)&&
     ['done','failed','cancelled'].includes(s.stage)&&['','unavailable','busy','internal','cancelled','missing','integrity','start','timeout','exited','verify','storage','input','format','limits','encrypted','scanned','columns','stopped','incompatible','empty','invalid'].includes(s.cause))
    ok(count(s.n)&&count(s.positive??0)&&count(s.negative??0)&&(s.positive??0)+(s.negative??0)<=s.n)
    if(s.action==='enable'&&s.stage!=='cancelled'){out.attempted+=s.n;if(s.stage==='done')out.enabled+=s.n}
    if(s.action.startsWith('task.')){if(s.stage==='done')out.workDone+=s.n;else if(s.stage==='failed')out.workFailed+=s.n}
    if(s.stage==='failed'&&s.cause)out.failures[s.cause]=(out.failures[s.cause]||0)+s.n
    out.poor+=s.negative||0;out.positive+=s.positive||0
   }
   for(const r of group.fixes){
    ok(expected(r,['problem','action','success','fail'])&&['start','exited','timeout','verify','integrity','missing'].includes(r.problem)&&['retry','replace'].includes(r.action)&&count(r.success)&&count(r.fail))
    const name=r.problem+'/'+r.action,prev=out.repairs[name]||{passed:0,failed:0}
    out.repairs[name]={passed:prev.passed+r.success,failed:prev.failed+r.fail}
   }
  }
 }
 return [...stats.values()].map(x=>({...x,topFailure:Object.entries(x.failures).sort((a,b)=>b[1]-a[1])[0]?.[0]||null}))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const paths=process.argv.slice(2)
  ok(paths.length>0&&paths.length<=500&&new Set(paths.map(p=>resolve(p))).size===paths.length)
  const result=summarize(paths.map(p=>{
   const st=lstatSync(p);ok(st.isFile()&&st.size<=100000)
   return JSON.parse(readFileSync(p,'utf8'))
  }))
  console.log(JSON.stringify(result,null,2))
 }catch{console.error('请提供有效的本机助手统计。请为每台电脑选择一份最新报告，避免重复计数。');process.exitCode=1}
}
