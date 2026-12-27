// The scripts of the assistant: the model writes JavaScript, a throwaway process runs it on the data it was given and
// nothing else. The layers, outermost first:
//  1. macOS: sandbox-exec refuses network, file writes, new processes and the home folder, and the kernel ends the
//     process above a memory limit. Other systems have neither.
//  2. node --permission: no files, no child processes, no workers, no addons, an empty environment. It does not cover
//     the network before Node 25, so the next two have to.
//  3. The process empties its own globals and breaks its network modules before it looks at the code.
//  4. The code runs in a separate vm context that holds no object of the process, and nobody can compile text to code.
// A script may be given a `desk`. Its functions do nothing in there: a call goes out as one line of text, the workbench
// does it with all its own checks and sends the answer back as one line of text (code-tool.mjs).
import {spawn,spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,realpathSync} from 'node:fs'
import {tmpdir,homedir} from 'node:os'
import {join,dirname} from 'node:path'
const MAX_IN=4e7,MAX_OUT=2e5,MAX_LINE=6e7,WAIT=5000,MAX_WAIT=1800000,HEAP=640,LIMIT=960,AT_ONCE=6
// ---------- inside the context ----------
// Written as a function so it is syntax-checked with this file; only its text is used.
function helpers(){
 const show=v=>typeof v==='string'?'「'+v.slice(0,30)+'」':v===null||v===undefined?'空的':typeof v==='object'?'一组数据':String(v)
 // Numbers are handled as whole numbers with a decimal scale, so 0.1+0.2 is 0.3 and cents never drift.
 const dec=v=>{
  const n=num(v),t=String(n),[m,e='0']=t.toLowerCase().split('e'),[a,b='']=m.split('.')
  let i=BigInt(a+b),s=b.length-Number(e)
  if(s<0){i*=10n**BigInt(-s);s=0}
  return [i,s]
 }
 const num=v=>{
  if(typeof v==='bigint')return Number(v)
  if(typeof v==='number'){if(Number.isFinite(v))return v;throw Error('这里算出来的不是一个数，检查有没有除以 0 或者空的内容')}
  if(typeof v==='string'){const n=money(v);if(n!==null)return n}
  throw Error('要一个数字，拿到的是'+show(v))
 }
 const out=([i,s])=>{const neg=i<0n,t=(neg?-i:i).toString().padStart(s+1,'0');return Number((neg?'-':'')+(s?t.slice(0,-s)+'.'+t.slice(-s):t))}
 const pair=(a,b)=>{const [x,p]=dec(a),[y,q]=dec(b),s=Math.max(p,q);return [x*10n**BigInt(s-p),y*10n**BigInt(s-q),s]}
 const halfUp=(i,d)=>{const neg=i<0n!==d<0n,a=i<0n?-i:i,b=d<0n?-d:d,q=(a*2n+b)/(b*2n);return neg?-q:q}
 const round=(v,n=2)=>{const [i,s]=dec(v);if(s<=n)return out([i,s]);const q=halfUp(i,10n**BigInt(s-n));return n<0?Number(q*10n**BigInt(-n)):out([q,n])}
 // 「¥1,200.5」「1.2万」「(300)」 and full-width digits; null when it is not an amount.
 const money=v=>{
  if(typeof v==='number')return Number.isFinite(v)?v:null
  let t=String(v??'').normalize('NFKC').replace(/[\s,，]/g,'').replace(/^(?:人民币|rmb|cny)/i,'').replace(/(?:人民币|rmb|cny)$/i,'').replace(/[¥￥$]/g,'').replace(/(?:元整|元|块钱|块)$/,'')
  if(!t)return null
  let sign=1;if(/^\(.*\)$/.test(t)){sign=-1;t=t.slice(1,-1)}
  const m=/^([+-]?)(\d+(?:\.\d+)?|\.\d+)(%|千|k|万|w|亿)?$/i.exec(t);if(!m)return null
  const unit={'%':[1,2],千:[1000,0],k:[1000,0],万:[10000,0],w:[10000,0],亿:[1e8,0]}[(m[3]||'').toLowerCase()]||[1,0]
  const [i,s]=(()=>{const [a,b='']=m[2].split('.');return [BigInt((a||'0')+b),b.length]})()
  return out([i*BigInt(unit[0])*BigInt(m[1]==='-'?-sign:sign),s+unit[1]])
 }
 const pick=k=>typeof k==='function'?k:k===undefined?x=>x:x=>x?.[k]
 const list=(l,name)=>{if(l&&typeof l==='object'&&!Array.isArray(l)&&typeof l[Symbol.iterator]!=='function')l=Object.values(l);if(!l||typeof l[Symbol.iterator]!=='function'||typeof l==='string')throw Error(name+' 要的是一列数据，拿到的是'+show(l));return [...l]}
 const blank=v=>v===undefined||v===null||typeof v==='string'&&!v.trim()
 const total=(l,k,name)=>{
  let i=0n,s=0,n=0;const f=pick(k)
  list(l,name).forEach((x,at)=>{const v=f(x,at);if(blank(v))return;let d;try{d=dec(v)}catch{throw Error('第 '+(at+1)+' 个不是数字：'+show(v))}
   if(d[1]>s){i*=10n**BigInt(d[1]-s);s=d[1]}
   i+=d[0]*10n**BigInt(s-d[1]);n++})
  return {sum:[i,s],n}
 }
 const sum=(l,k)=>out(total(l,k,'sum').sum)
 const div=(a,b,n=6)=>{const [x,y]=pair(a,b);if(y===0n)throw Error('不能除以 0');return out([halfUp(x*10n**BigInt(n),y),n])}
 const avg=(l,k,n=6)=>{const t=total(l,k,'avg');if(!t.n)return null;const [i,s]=t.sum;return out([halfUp(i*10n**BigInt(n),BigInt(t.n)*10n**BigInt(s)),n])}
 const add=(...v)=>sum(v),sub=(a,b)=>{const [x,y,s]=pair(a,b);return out([x-y,s])},mul=(...v)=>out(v.map(dec).reduce((a,b)=>[a[0]*b[0],a[1]+b[1]]))
 const groupBy=(l,k)=>{const f=pick(k),r={};for(const x of list(l,'groupBy')){const g=String(f(x)??'')||'没填';if(!Object.hasOwn(r,g))Object.defineProperty(r,g,{value:[],enumerable:true,writable:true,configurable:true});r[g].push(x)}return r}
 const sumBy=(l,k,v)=>{const g=groupBy(l,k),r={};for(const x of Object.keys(g))Object.defineProperty(r,x,{value:sum(g[x],v),enumerable:true,writable:true,configurable:true});return r}
 const toCents=v=>{const [i,s]=dec(v),n=Number(halfUp(i*100n,10n**BigInt(s)));if(!Number.isSafeInteger(n))throw Error('金额太大了，算不准');return n}
 const fromCents=v=>out([BigInt(Math.round(num(v))),2])
 // Shares that add up to the total to the cent; the largest remainders get the odd cents.
 const split=(all,by)=>{
  const w=typeof by==='number'?Array.from({length:by},()=>1):list(by,'split'),c=toCents(all),ws=w.map(dec),s=ws.reduce((m,x)=>Math.max(m,x[1]),0),wi=ws.map(([i,p])=>i*10n**BigInt(s-p)),t=wi.reduce((a,b)=>a+b,0n)
  if(!w.length||t<=0n||wi.some(x=>x<0n))throw Error('分摊要给份数，或者一列不小于 0 的比例')
  const neg=c<0,abs=BigInt(Math.abs(c)),base=wi.map(x=>abs*x/t),rest=wi.map((x,at)=>[abs*x%t,at]).sort((a,b)=>a[0]<b[0]?1:a[0]>b[0]?-1:a[1]-b[1])
  let left=Number(abs-base.reduce((a,b)=>a+b,0n));for(const [,at] of rest){if(left--<=0)break;base[at]++}
  return base.map(x=>out([neg?-x:x,2]))
 }
 const day=v=>{
  if(v instanceof Date&&!Number.isNaN(+v))return Date.UTC(v.getFullYear(),v.getMonth(),v.getDate())
  const m=/^\s*(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(String(v??'')),t=m&&Date.UTC(+m[1],m[2]-1,+m[3])
  if(!m||new Date(t).getUTCDate()!==+m[3])throw Error('这不是一个日期：'+show(v)+'，写成 2026-12-24 这样')
  return t
 }
 const daysBetween=(a,b)=>Math.round((day(b)-day(a))/864e5)
 const addDays=(a,n)=>new Date(day(a)+num(n)*864e5).toISOString().slice(0,10)
 return {sum,avg,groupBy,sumBy,round,parseMoney:money,add,sub,mul,div,toCents,fromCents,split,daysBetween,addDays}
}
// Everything below happens with functions captured before the code ran, so the code cannot change how its own result is read.
function frame(data,make,limits){
 const g=globalThis,{stringify,parse}=JSON,{defineProperty,getOwnPropertyDescriptor}=Object,S=String,push=Array.prototype.push,call=Function.prototype.call.bind(Function.prototype.call),slice=String.prototype.slice,precise=Number.prototype.toPrecision,E=Error,P=Promise,then=Promise.prototype.then,{get:mapGet,set:mapSet,delete:mapDelete}=Map.prototype
 const lib=make(),logs=[],given=parse(data),waiting=new Map();let asked=[],count=0
 // Memory outside the counted heap, and machinery no sum needs.
 for(const k of ['ArrayBuffer','SharedArrayBuffer','DataView','Atomics','WebAssembly','Proxy','WeakRef','FinalizationRegistry','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float16Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array','Iterator','escape','unescape'])delete g[k]
 const put=(k,v)=>defineProperty(g,k,{value:v,writable:true,enumerable:false,configurable:true})
 // Dates are dates: the process runs on UTC, so '2027-02-06' has the same weekday and the same text whichever way it is
 // made, and 「now」 is moved to the clock of this computer. In local time a script was one day off, on one side or the other.
 const R=g.Date,D=function Date(...a){return new.target?a.length?new R(...a):new R(R.now()+given.off):S(new R(R.now()+given.off))}
 D.prototype=R.prototype;D.parse=R.parse;D.UTC=R.UTC;D.now=()=>R.now()+given.off;defineProperty(R.prototype,'constructor',{value:D,writable:true,enumerable:false,configurable:true});put('Date',D)
 for(const k in lib)put(k,lib[k])
 // JSON has no bigint, and turns NaN into null without a word. The 15th digit is where 0.1+0.2 stops being 0.3.
 const plain=(k,v)=>v instanceof P?'（这里少写了 await）':typeof v==='bigint'?(v>=-9007199254740991n&&v<=9007199254740991n?+S(v):S(v)):typeof v==='number'&&(v!==v||v===Infinity||v===-Infinity)?'算不出来（'+S(v)+'）':typeof v==='number'&&v%1?+call(precise,v,15):v
 const text=v=>{if(typeof v==='string')return v;let t;try{t=stringify(v,plain)}catch{}return t===undefined?S(v):t}
 const log=(...a)=>{if(logs.length<limits.logs){let t='';for(let i=0;i<a.length;i++)t+=(i?' ':'')+text(a[i]);call(push,logs,call(slice,t,0,limits.line))}}
 put('console',{log,info:log,warn:log,error:log,table:log});put('data',given.data);put('today',given.day)
 // The line of the script a call or an error comes from.
 const lineOf=e=>{try{const p=/calc\.js:(\d+)/.exec(S(e.stack));return p?+p[1]:0}catch{return 0}}
 // One call of the workbench. It waits in `asked` until the process has handed it over; answer() settles it.
 const ask=(name,args)=>{
  const line=lineOf(E()),id=++count,p=new P((ok,bad)=>{let t;try{t=stringify({call:id,name,line,args},plain)}catch{return bad(E('写给 desk.'+name+' 的内容里有循环引用或者不能写出来的东西'))}call(mapSet,waiting,id,[ok,bad,line]);call(push,asked,t)})
  call(then,p,undefined,()=>{})   // a call nobody waits for is reported by the workbench, it must not end the process
  return p
 }
 if(given.desk){const desk={};// The list itself also answers to the name the same tool gives it elsewhere: (await desk.find('…')).hits.
  const also={find:'hits',work:'items',agenda:'days',ledger:'rows'};for(const k of given.desk)defineProperty(desk,k,{value:async(...a)=>{const v=await ask(k,a);if(also[k]&&v&&typeof v==='object'&&typeof v.length==='number'&&v[also[k]]===undefined)defineProperty(v,also[k],{value:v});return v},enumerable:true});put('desk',desk)}
 return {
  // Calls made since the last look, one line of text each.
  take(){const l=asked;asked=[];return l.join('\n')},
  answer(t){
   const m=parse(t),w=call(mapGet,waiting,m.call);if(!w)return
   call(mapDelete,waiting,m.call)
   if(!m.error)return w[0](m.value)
   const e=E(m.error);defineProperty(e,'stack',{value:m.error+'\n at calc.js:'+w[2]});w[1](e)
  },
  // A promise as the value of the script is waited for, also where the script forgot to write await.
  watch(b){if(b.value instanceof P){b.wait=b.value;b.value=undefined}if(b.wait)call(then,b.wait,v=>{b.value=v;b.ok=1},e=>{b.error=e;b.ok=1});else b.ok=1},
  done(v){
   let t
   try{t=stringify(v,plain)}catch(e){return stringify({error:'结果里有循环引用或者不能写出来的内容，只返回需要的数字和文字'})}
   if(t!==undefined&&t.length>limits.out)return stringify({error:'结果太长了（'+t.length+' 个字符），先汇总或者只取需要的几行'})
   return '{"ok":true,"logs":'+stringify(logs)+(t===undefined?'':',"value":'+t)+'}'
  },
  fail(e){
   let m='',n=0
   try{m=S(e instanceof E?e.message:text(e));n=lineOf(e);const no=/^desk\.(\w+) is not a function/.exec(m);if(no&&given.desk)m='没有 desk.'+no[1]+'，能用的有：'+given.desk.join('、')}catch{}
   return stringify({error:call(slice,m||'原因不明',0,400),line:n,logs})
  }
 }
}
// ---------- the process itself ----------
function child(){
 'use strict'
 const vm=require('node:vm'),B=Buffer,soon=setImmediate,out=process.stdout,exit=process.exit.bind(process),keep=new Set(['Object','Function','Array','Number','parseFloat','parseInt','Infinity','NaN','undefined','Boolean','String','Symbol','Date','Promise','RegExp','Error','AggregateError','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError','globalThis','JSON','Math','Map','Set','WeakMap','WeakSet','BigInt','Reflect'])
 // One line is one message: first the job, then the answers to the calls of the script.
 let chunks=[],hear=null
 process.stdin.on('data',b=>{
  for(let i;(i=b.indexOf(10))>=0;b=b.subarray(i+1)){const t=B.concat([...chunks,b.subarray(0,i)]).toString('utf8');chunks=[];if(hear)hear(t);else start(t)}
  if(b.length)chunks.push(b)
 }).on('end',()=>exit(0))
 // What failed in a part of the script that nobody waited for, for example inside forEach(async …).
 const stray=new Map();process.on('unhandledRejection',(e,p)=>stray.set(p,e));process.on('rejectionHandled',p=>stray.delete(p))
 const start=job=>{
  const no=()=>{throw Error('这里不能用')}
  for(const name of ['net','tls','dgram','dns','dns/promises','http','https','http2','child_process','worker_threads','inspector','cluster','module','fs','fs/promises','repl','quic'])try{const m=require('node:'+name);for(const k of Object.getOwnPropertyNames(m))if(typeof m[k]==='function'){if(k==='Socket'||k==='Server'||k==='Resolver')for(const f of ['connect','listen','resolve','resolve4','resolve6'])try{m[k].prototype[f]=no}catch{}else try{m[k]=no}catch{}}}catch{}
  for(const k of ['binding','_linkedBinding','dlopen','getBuiltinModule','kill','reallyExit','mainModule','openStdin','loadEnvFile','execve','chdir','abort','env','report'])try{Object.defineProperty(process,k,{value:undefined,configurable:false})}catch{}
  for(const k of Object.getOwnPropertyNames(globalThis))if(!keep.has(k))try{delete globalThis[k]}catch{}
  const {code,given,make,frame,limits,wait}=JSON.parse(job)
  const world=vm.createContext(vm.constants.DONT_CONTEXTIFY,{codeGeneration:{strings:false,wasm:false},microtaskMode:'afterEvaluate'})
  const inside=(src,o)=>vm.runInContext(src,world,o),part=(src,names)=>vm.compileFunction(src,names,{parsingContext:world})
  // Only text crosses the border in either direction, never an object. 'c' is a call, 'r' the result.
  let over=false
  const say=t=>{if(over)return;over=true;out.write('r'+(typeof t==='string'?t.replace(/\n/g,' '):'{"error":"结果读不出来"}')+'\n',()=>exit(0))}
  const io=inside('('+frame+')('+JSON.stringify(given)+','+make+','+JSON.stringify(limits)+')')
  const read=part('return "error" in b?io.fail(b.error):io.done(b.value)',['io','b']),take=part('return io.take()',['io']),answer=part('io.answer(t)',['io','t']),watch=part('io.watch(b)',['io','b'])
  const opt={filename:'calc.js',timeout:wait}
  // A plain expression or statements first; then a function body (「return …」); then the same with await, where the
  // value of the last expression has to be asked for. It may span several lines or share one, so the start is
  // looked for upwards, after a line or a semicolon; what can only go on with the part before is no start.
  const body=code.replace(/(?:\s*\n\s*\/\/[^\n]*)+\s*$/,'').trimEnd().replace(/;+$/,''),forms=function*(){
   yield code;yield '(function(){'+code+'\n})()'
   for(let at=body.length,n=0;at>0&&n<400;n++){at=Math.max(body.lastIndexOf('\n',at-1),body.lastIndexOf(';',at-1));const tail=body.slice(at+1);if(tail.trim()&&!/^\s*[+*/%?.,&|)\]}:=<>-]/.test(tail))yield '(async function(){'+body.slice(0,at+1)+'return ('+tail.replace(/^\s*;+/,'')+'\n)})()'}
   yield '(async function(){'+code+'\n})()'
  }
  let script,first,last
  for(const src of forms())try{script=new vm.Script(src,opt);break}catch(e){first||=e;last=e}
  // With await or return in it, only the last form says what is really wrong.
  const wrong=/\b(?:await|return)\b/.test(code)?last:first,box=inside('({})');let open=0
  // One stretch of the script: up to the next answer it waits for. Reading the result can call into the code again (a
  // toJSON that never ends); the clock of the parent covers that.
  const go=run=>{
   try{run()}catch(e){if(e&&e.code==='ERR_SCRIPT_EXECUTION_TIMEOUT')return say('{"error":"timeout"}');box.error=e;box.ok=1}
   const calls=take(io);if(typeof calls==='string'&&calls)for(const t of calls.split('\n')){open++;out.write('c'+t+'\n')}
   // Calls nobody waited for are finished before the end is told.
   if(!open)soon(()=>{
    if(open||over)return
    if(!box.ok)box.error=inside('Error("等不到结果，直接算出来，不要用等待")')
    else if(!('error' in box)&&stray.size)box.error=[...stray.values()][0]
    let t;try{t=read(io,box)}catch{t='{"error":"结果读不出来"}'}
    say(t)
   })
  }
  hear=t=>{open--;go(()=>{answer(io,t);inside('0',{timeout:wait})})}
  if(!script){box.error=inside('SyntaxError('+JSON.stringify('写法有错：'+String(wrong.message)+(m=>m?'（第 '+m[1]+' 行）':'')(/calc\.js:(\d+)/.exec(String(wrong.stack))))+')');box.ok=1;go(()=>{})}
  else go(()=>{box.value=script.runInContext(world,opt);watch(io,box);inside('0',{timeout:wait})})
 }
}
const CHILD='('+child+')()'
// ---------- the parent ----------
const quote=p=>'"'+p.replace(/["\\]/g,'\\$&')+'"'
let shell
// sandbox-exec is refused inside another sandbox, so what works here is tried once before it is relied on.
// taskpolicy sets a memory limit in the kernel: running out of heap makes node abort, and macOS then writes a crash
// report into the boss's home folder every time; a process over the limit is simply ended.
export function outer(){
 if(shell)return shell
 const node=process.execPath,plain={cmd:[node],network:'process',heap:HEAP}
 if(process.platform!=='darwin')return shell=plain
 const real=(()=>{try{return realpathSync(node)}catch{return node}})(),home=(()=>{try{return realpathSync(homedir())}catch{return '/Users'}})()
 const rules='(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write-data (literal "/dev/null"))(deny process-fork)(deny file-read-data (subpath '+quote(home)+'))(allow file-read-data (literal '+quote(real)+')(subpath '+quote(join(dirname(dirname(real)),'lib'))+'))'   // Node itself; in the app its folder also holds the settings
 const box=['/usr/bin/sandbox-exec','-p',rules],cap=['/usr/sbin/taskpolicy','-m',String(LIMIT)]
 for(const [cmd,network,heap] of [[[...box,...cap,real],'system',2048],[[...box,real],'system',HEAP],[[...cap,real],'process',2048]])try{
  if(spawnSync(cmd[0],[...cmd.slice(1),'--permission','--max-old-space-size='+heap,'-e','0'],{timeout:8000,stdio:'ignore',env:{},cwd:'/'}).status===0)return shell={cmd,network,heap}
 }catch{}
 return shell=plain
}
// What stands between the code and the network here: the system, or only the process itself.
export const isolation=()=>({network:outer().network,files:'node'})
let busy=0;const queue=[]
const enter=signal=>new Promise((ok,bad)=>{
 if(busy<AT_ONCE){busy++;return ok()}
 const w=()=>{signal?.removeEventListener('abort',stop);busy++;ok()},stop=()=>{const i=queue.indexOf(w);if(i>=0)queue.splice(i,1);bad(Error('已停止'))}
 queue.push(w);signal?.addEventListener('abort',stop,{once:true})
})
const leave=()=>{busy--;queue.shift()?.()}
// An array of records (or of rows under a header row) is also a table the boss can download.
export function asTable(v){
 if(!Array.isArray(v)||!v.length)return null
 if(v.every(x=>x&&typeof x==='object'&&!Array.isArray(x))){
  const keys=[...new Set(v.flatMap(Object.keys))]
  return keys.length?{columns:keys.map(name=>({name})),rows:v.map(x=>keys.map(k=>cell(x[k])))}:null
 }
 if(v.length>1&&v.every(Array.isArray)&&v[0].length&&v[0].every(x=>typeof x==='string'&&x))return {columns:v[0].map(name=>({name})),rows:v.slice(1).map(r=>v[0].map((_,i)=>cell(r[i])))}
 return null
}
const cell=v=>v===undefined||v===null?'':typeof v==='object'?JSON.stringify(v):v
// desk: {names, call(name,args) → value}: what the script may ask of the workbench, and who does it. Without it this is
// plain arithmetic. timeoutMs counts from the last answer, so a script that keeps working may take as long as it needs.
export async function calculate({code,data=null,day='',timeoutMs=WAIT,signal,desk=null,maxOut=MAX_OUT}={}){
 code=String(code??'')
 if(!code.trim())throw Error('没有写要怎么算')
 if(code.length>200000)throw Error('写得太长了，把数据放进 data，这里只写怎么做')
 // Loading modules cannot work here anyway; refusing it early also keeps error objects of the process out of reach.
 if(/(?<![\w$])import\s*[(./<-]/.test(code))throw Error('这里不能加载别的东西，直接用 data 里的数据和现成的函数来算')
 let given;try{given=JSON.stringify({data:data===undefined?null:data,day:String(day||''),off:-new Date().getTimezoneOffset()*6e4,...(desk?{desk:desk.names}:{})})}catch{throw Error('数据里有不能传的内容，只传数字、文字和列表')}
 if(given.length>MAX_IN)throw Error('数据太多了，先筛一遍，或者分几次算')
 if(signal?.aborted)throw Error('已停止')
 const wait=Math.max(200,Math.min(MAX_WAIT,Number(timeoutMs)||WAIT))
 await enter(signal)
 let dir=''
 try{
  dir=mkdtempSync(join(tmpdir(),'calc-'))
  const job=JSON.stringify({code,given,make:String(helpers),frame:String(frame),limits:{logs:60,line:600,out:maxOut},wait})
  const r=await run(job,dir,{wait,signal,desk})
  if(r.error==='timeout')throw Error('算了 '+Math.round(wait/1000)+' 秒还没有算完，检查有没有停不下来的循环，或者先把数据缩小')
  if(r.error)throw Error('没算出来：'+r.error+(r.line?'（第 '+r.line+' 行）':'')+(r.logs?.length?'。之前打印过：'+r.logs.join('；').slice(0,300):''))
  const table=asTable(r.value)
  return {value:r.value,logs:Array.isArray(r.logs)?r.logs:[],...(table?{table}:{})}
 }finally{leave();if(dir)try{rmSync(dir,{recursive:true,force:true})}catch{}}
}
const run=(job,cwd,{wait,signal,desk})=>new Promise((ok,bad)=>{
 const o=outer(),args=[...o.cmd.slice(1),'--permission','--max-old-space-size='+o.heap,'--max-semi-space-size=8','--disallow-code-generation-from-strings','--no-addons','--no-warnings','--no-global-search-paths','--no-deprecation','--input-type=commonjs','-e',CHILD]
 let kid;try{kid=spawn(o.cmd[0],args,{cwd,env:{TZ:'UTC'},stdio:['pipe','pipe','ignore'],windowsHide:true})}catch{return bad(Error('现在算不了，工作台没能打开计算用的小程序'))}
 let parts=[],n=0,over=false,late=false,settled=false,result=null,open=0,clock
 const end=(f,v)=>{if(settled)return;settled=true;clearTimeout(clock);signal?.removeEventListener('abort',stop);f(v)}
 const kill=()=>{try{kid.kill('SIGKILL')}catch{}}
 const stop=()=>{kill();end(bad,Error('已停止'))}
 // The clock runs only while the script itself is working, not while it waits for the workbench.
 const arm=()=>{clearTimeout(clock);if(!open&&!settled)clock=setTimeout(()=>{late=true;kill()},wait+3000)}
 arm();signal?.addEventListener('abort',stop,{once:true})
 const hear=async line=>{
  const kind=line[0];if(kind==='r'){try{result=JSON.parse(line.slice(1))}catch{};return}
  let m;try{m=kind==='c'&&JSON.parse(line.slice(1))}catch{}
  if(!m||!desk||settled)return
  open++;arm();let a
  try{const v=await desk.call(String(m.name),Array.isArray(m.args)?m.args:[],Number(m.line)||0);a=JSON.stringify({call:m.call,value:v===undefined?null:v})}catch(e){a=JSON.stringify({call:m.call,error:String(e?.message||'')||'这一步没有办成'})}
  open--;arm();if(!settled)kid.stdin.write(a+'\n')
 }
 kid.on('error',()=>end(bad,Error('现在算不了，工作台没能打开计算用的小程序')))
 kid.stdin.on('error',()=>{})
 kid.stdout.on('data',b=>{
  for(let i;(i=b.indexOf(10))>=0;b=b.subarray(i+1)){const t=Buffer.concat([...parts,b.subarray(0,i)]).toString('utf8');parts=[];n=0;hear(t)}
  if(!b.length)return
  parts.push(b);n+=b.length;if(n>MAX_LINE){over=true;kill()}
 })
 kid.on('close',(status,sig)=>{
  if(over)return end(ok,{error:'结果太长了，先汇总或者只取需要的几行'})
  if(late)return end(ok,{error:'timeout'})
  if(sig||status>=128)return end(ok,{error:'数据太大，内存不够用。先筛掉不需要的，或者分几次算'})
  end(ok,result&&typeof result==='object'?result:{error:'计算中途停了，没有结果'})
 })
 kid.stdin.write(job+'\n')
})
