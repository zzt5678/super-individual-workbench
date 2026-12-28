// The tool loop: model → tools → model, until there is an answer. Knows nothing about the workbench.
// Rules that keep it dependable:
//  - every tool call gets exactly one result, in the order the model asked, whatever happens in between;
//  - nothing runs from a cut-off answer or from arguments that did not parse;
//  - reads and helpers may overlap, writes never do;
//  - it carries on until the job is done: words about what comes next are not an answer, and neither is a list with open
//    steps. How much looking a job needs is for the model to judge; it only hears when a result is the same as before.
//    Two things are ended here: the very same write over and over, and ten steps in a row that brought nothing new.
import {tokensOf} from './model.mjs'
import {sameStep,NOT_DONE} from './link.mjs'
// steps: how often it is told how many it has taken. end: only for work nobody watches (a job that runs at night by itself).
export const LIMITS={steps:28,end:0,reads:6,repeatWarn:3,repeatStop:5,stuckWarn:3,stuckStop:10,push:3,result:24000}
const SEEKS=new Set(['find','web_search','run_code','query_ledger','open_record','list_work','agenda'])
const note=text=>({role:'user',content:'<系统提示>\n'+text+'\n</系统提示>'})
// 「我先查一下」 and nothing after it, or a last line that ends in a colon. An offer (「需要的话我可以…」) is an answer, and so
// is what waits for a word from him (「你把进价告诉我，我马上算」, 「你回来说一声，我接着记」).
const HIS=/告诉我|[跟和]我说|说一声|报给我|发给我|发过?来(?!的)|(?<!交)给我(?!们)|[你您](?:先|再|来|自己)?(?:定|选|点头|确认|拍板|同意|决定|回复|补上|填好)(?:下来|好|了|一下|以后|之后|后)?(?!的|过)/
const announces=t=>{const v=t.trim(),last=v.split('\n').at(-1)
 return !/(要不要|需要的话|如果(您|你)?(需要|想|愿意)|可以的话|等(你|您|老板))/.test(last)&&!HIS.test(last)&&(last.length<160&&/(我(来|先|这就|马上|现在就?|正在|接着)|^正在(?!\S{1,3}的)|正在(为|帮|给)(您|你|老板)|让我|接下来我?|稍等)[^。！？\n]{0,30}(查|看|找|整理|统计|算|处理|安排|记|建|更新|写|做|改|搜|核对)[^。！？\n]{0,30}[。：:…]*$/.test(last)||v.length<400&&/[：:]$/.test(last))}
// A promise and hardly anything else, or words that break off at a colon. Several lines, or a long one, are an answer that
// happens to end in a promise.
const bare=t=>announces(t)&&(/[：:]$/.test(t.trim())||t.trim().length<=120&&t.trim().split('\n').filter(x=>x.trim()).length<2)
// True when the later words say again most of what the earlier ones said.
const flat=t=>t.replace(/[\s*#|>`-]+/g,'')
export const retold=(before,after,share=.6)=>{const b=flat(after),p=before.split(/[\n。！？；]+/).map(flat).filter(x=>x.length>5);return p.length?p.filter(x=>b.includes(x)).length>=p.length*share:!!flat(before)&&flat(before)===b}
export const cutText=(text,max=LIMITS.result)=>text.length<=max?text:text.slice(0,Math.floor(max*.75))+'\n…（中间省略 '+(text.length-max)+' 字，需要的话缩小范围再查）…\n'+text.slice(-Math.floor(max*.25))
// Arguments that did not parse are kept out of the history: some vendors refuse the whole conversation because of them.
const storable=m=>({...m,tool_calls:m.tool_calls?.map((c,i)=>{try{const v=JSON.parse(c.function.arguments||'{}');if(v&&typeof v==='object')return c}catch{}return {...c,function:{...c.function,arguments:'{}'}}})})
// deps:
//  chat({messages,tools,toolChoice,signal,onEvent}) → model answer
//  build() → messages to send now (system + history), append(message) → persist one message
//  exec(call) → {content,stop?,waits?,ok}, effect(call) → 'read'|'write'|'confirm'
//  again(call) → true for calls that are repeated on purpose (run the tests again after a change): only the same call
//  many times in a row counts there. limits.steps may be a function: a job on the computer takes more steps than a question.
//  look(call) → true for a job on the computer that only looks (list, show, print), though it is no reading tool
//  side(call) → true for work handed to a helper: several of them may run next to each other
//  steer() → texts the boss added meanwhile
//  before(step) → may make room in the history; tight(error) → true when the request was too long and room was made
//  review(text) → '', or what is still open: {note,again,light}. again: the answer on screen stays and is only replaced
//  when a different one comes; without it the words so far were a remark on the way and the work goes on. light: the
//  answer is whole as it stands, so a second look that breaks off (no line, no quota) takes nothing away from it
//  emit(event)
// 「不用改」 and the ways it is really said: 「核对过了，不用改。」, 「没有需要改的地方」, 「不用改，数字都对得上」. What names a
// change or a figure of its own is no 「不用改」.
const SAME=/^[「『"\s]*(?:(?:我)?(?:已经|都)?(?:重新)?(?:核对|检查|核实|查|看)[^。；\n\d]{0,12}[，,。：:\s]+)?(?:(?:都|全部?|数字|金额|内容|回答|上面的?)*(?:是)?(?:对的|没错|没有?问题|无误|对得上)[，,。；\s]*)?(?:所以)?(?:不用|不需要|无需|不必|没有(?:什么)?(?:需要|要))(?:再)?(?:做)?(?:修改|改动|改|更正|调整)(?:的(?:地方|内容)?)?了?[」』"。.!！\s]*(?:[，,；;。]?\s*(?![^\n]*(?:改成|改为|应该?是|应为|写错|算错|\d))[^\n]{0,60})?$/
export async function runLoop({chat,tools,build,append,exec,effect,again=()=>false,look=()=>false,side=()=>false,steer=()=>[],review=()=>'',before=()=>{},tight=()=>false,emit=()=>{},signal,limits={}}){
 const L={...LIMITS,...limits},reads=new Map(),writes=new Map(),same_=new Map(),usage={calls:0,input:0,output:0,cached:0}
 const every=()=>typeof L.steps==='function'?L.steps():L.steps
 let row={key:'',n:0},dry=0
 const met=new Set()   // what searches have shown so far
 const known=new Set();let stuck=0,thought=-9   // thought: the step after which it last stopped to think
 // pushed: how often it was sent on since the last tool call. first: the answer on screen while it is looked at once more.
 let pushed=0,cont=0,empty=0,room=0,texts=[],first=null,light=false,onward=false
 // How the second look ends. A few words about one figure do not take the place of a long answer: they stand below it.
 const settle=whole=>{
  if(SAME.test(whole)||!whole.trim()||bare(whole)){emit({type:'checked',text:first});return first}
  // onward: it was sent on to do what it had promised, so what it says now comes on top unless it is the same answer again.
  if(onward?!retold(first,whole):first.length>160&&whole.length<first.length/3){emit({type:'checked',text:first,more:whole});return first+'\n\n'+whole}
  emit({type:'checked',text:whole});return whole
 }
 const stands=(e,step)=>first!==null&&light&&e.code!=='cancelled'&&!signal?.aborted?{text:settle(''),usage,reason:'end',steps:step}:null
 const count=u=>{usage.calls++;usage.input+=u.input;usage.output+=u.output;usage.cached+=u.cached}
 const has=()=>typeof tools==='function'?tools():tools   // more of them may have been taken down since the last step
 const ask=async toolChoice=>{const r=await chat({messages:build(),tools:has(),toolChoice,signal,onEvent:emit});count(r.usage);return r}
 // Going round in circles, it stops once and writes down what it knows, what is not there and what comes next; then it does
 // that. Told only 「不要再查」, the model went on searching in the pattern of the steps before (0 of 20 tries got to work);
 // after a page of its own words it began at once (6 of 6). The words are for itself: he does not see them.
 const think=async()=>{
  const ask_=note('先停一停：这一步不查，也不调用工具，用文字理一遍，老板看不到这一段。\n一、已经查到的、办这件事用得上的数和规矩（照抄数字）\n二、确实没有记过的\n三、还有哪里没看过、会改变结果的，没有就写没有\n四、接下来一步一步做什么，直到把老板要的东西交出来，包括交之前怎么核对')
  let r;try{r=await chat({messages:[...build(),ask_],tools:has(),toolChoice:'none',signal,onEvent:()=>{}});count(r.usage)}catch(e){if(e.code==='cancelled'||signal?.aborted)throw e;return false}
  if(!r.text?.trim())return false
  append(ask_);append({...r.message,tool_calls:undefined,content:r.text});append(note('照你刚写的办：第三样有就先去看，看过的不再查，然后从第一步做起，核对过再交。没记过的，在成品或者回答里照实写明。老板只是问一句的，现在就直接回答他。'));return true
 }
 for(let step=1;;step++){
  const added=steer()
  // He adds something while his answer is being looked at once more: that answer stays, and the next words are new ones.
  if(added.length&&first!==null){first=null;append(note('先办老板补充的这件。前面核对出来有要改的，在回答里一起说清楚；没有就不用提，也不用回「不用改」。'));emit({type:'steered'})}
  for(const t of added)append({role:'user',content:'（老板补充）'+t})
  if(L.end&&step>L.end){
   append(note('这件事已经用了很多步，现在收尾：说清楚哪些已经办成、哪些还没办、下一步建议怎么做。不要再调用工具。'))
   const r=await ask('none')
   append({...r.message,tool_calls:undefined,content:r.text||'这件事步骤太多，先停在这里。'})
   return {text:r.text||'这件事步骤太多，先停在这里。',usage,reason:'steps',steps:step-1}
  }
  if(step>1&&(step-1)%every()===0)append(note('这件事已经办了 '+(step-1)+' 步。没办完就接着办。同一个办法试过几次都不行，就换一个；确实卡住了，把办成的先交给老板，照实说还差什么、为什么。'))
  await before(step)
  let r
  try{r=await ask('auto')}
  catch(e){
   if(e.code==='empty'&&empty++<1){emit({type:'reset'});append(note('刚才没有给出内容。请直接回答老板，或者调用需要的工具。'));continue}
   if(e.code==='context'&&room++<2&&await tight(e)){emit({type:'reset'});continue}
   const kept=stands(e,step);if(kept)return kept
   throw e
  }
  if(r.stop==='length'){
   // The whole budget went into thinking. An empty answer is never stored: some vendors refuse the conversation afterwards.
   if(!r.text.trim()&&!r.calls.length){
    if(texts.length)return {text:texts.join(''),usage,reason:'length',steps:step}
    if(cont++<1){emit({type:'reset'});append(note('刚才想得太久，没来得及回答。这次少想，直接给出回答或者调用工具。'));continue}
    const e=Object.assign(Error('这件事一次想不完，助手没能给出回答。拆成几件小事再说'),{code:'length'}),kept=stands(e,step);if(kept)return kept
    throw e
   }
   // A cut answer is never acted on.
   if(r.calls.length){
    emit({type:'drop'})
    append({...r.message,tool_calls:undefined,content:r.text||'（内容太长，被截断了）'})
    append(note('上一次的工具参数太长，被截断了，没有执行。请分成几次，每次少一些内容。'))
    if(cont++<3)continue
    throw Object.assign(Error('内容太长，助手没能一次办完。把事情拆开说会更稳'),{code:'length'})
   }
   append(r.message);texts.push(r.text)
   if(cont++<3){append(note('你的回答写到一半被截断了。从断开的地方接着写，不要重复前面的内容。'));emit({type:'continue'});continue}
   return {text:texts.join(''),usage,reason:'length',steps:step}
  }
  if(!r.calls.length){
   const whole=texts.join('')+r.text,on=(text,o={})=>{append(r.message);append(note(text));texts=[];emit({type:'step',text:r.text,...o})}
   const more=steer()
   // What the second look put right was held back so far; he sees it before his new words are dealt with.
   if(more.length){if(first!==null)settle(whole);texts=[];first=null;append(r.message);for(const t of more)append({role:'user',content:'（老板补充）'+t});emit({type:'steered'});continue}
   // A whole answer stays on the screen and is asked about once, out of sight. Told like a bare 「我先查一下」, the model wrote
   // the same answer again each time, and he saw it up to five times.
   if(first===null&&announces(whole)&&!bare(whole)){append(r.message);append(note('老板已经看到上面的回答。你最后说了接下来要做的事，但没有调用工具。现在就能做的，直接调用工具做，做完只说这一件的结果；要等老板回话才能做的，或者已经做完了，只回「不用改」三个字。不要把回答再写一遍。'));texts=[];light=onward=true;first=whole;emit({type:'check'});continue}
   if(first===null&&pushed<L.push&&bare(whole)){pushed++;on('你说了接下来要做，但没有调用工具，老板那边只会看到一句空话。现在直接调用工具做；已经做完了，就把结果说完整。');continue}
   if(first!==null&&pushed<L.push&&bare(whole)&&!SAME.test(whole)){pushed++;append(r.message);append(note('老板看不到这句话。要核对就现在调用工具；核对完了，不用改就只回「不用改」，要改就把完整的回答重新写一遍。'));texts=[];continue}
   // 「不用改」 speaks for the answer above it, which may still have something else to look at.
   const open=review(first!==null&&SAME.test(whole)?first:whole)
   if(open){
    if(open.again){append(r.message);append(note(open.note+'\n老板已经看到上面的回答。核对下来不用改，只回「不用改」三个字；要改，就把完整的回答重新写一遍，不要提这次核对。'));texts=[];light=!!open.light;onward=false;if(first===null)first=whole;emit({type:'check'});continue}
    on(open.note);continue
   }
   append(r.message)
   // Looked at once more and nothing to change: what stands on the screen is the answer.
   if(first!==null)return {text:settle(whole),usage,reason:'end',steps:step}
   return {text:whole,usage,reason:'end',steps:step}
  }
  append(storable(r.message));texts=[]
  cont=empty=pushed=room=0   // a slip fifty steps ago does not count against this one
  emit({type:'step',text:r.text})
  const done=new Array(r.calls.length).fill(null)
  let stop=false,waits=false,i=0
  const one=async k=>{
   const call=r.calls[k]
   if(call.bad)return {content:'参数不是完整的 JSON，没有执行。请重新调用，参数写成一个 JSON 对象；内容很长就分几次。',ok:false}
   const read=effect(call)==='read',looks=look(call)||read&&!again(call),seen=read?reads:writes,key=sameStep(call.name,call.args),n=again(call)?(row.key===key?row.n:0)+1:(seen.get(key)||0)+1
   const inRow=row.key===key?row.n+1:1
   row={key,n:again(call)?n:inRow};seen.set(key,n)
   // The same words can do something new every time (take back one more step, wait once more): only the same result counts.
   if(!read&&n>=L.repeatStop&&(same_.get(key)?.n||0)>=L.repeatStop-1)return {content:NOT_DONE+(n-1)+' 次，结果不会变，这次没有执行。请根据已有结果回答，或者换一种做法。',ok:false,idle:true,same:true}
   const x=await exec(call),print=call.name+' '+x.content
   if(!read){const was=same_.get(key);x.idle=!again(call)&&was?.out===x.content;same_.set(key,{out:x.content,n:was?.out===x.content?was.n+1:1})}
   if(looks){x.idle=known.has(print);known.add(print)}
   else if(!read&&!again(call)&&x.ok&&!x.idle){reads.clear();known.clear()}   // something was written, so looking again is not a repetition
   if(n>=L.repeatWarn&&x.idle)x.same=true
   // Looking on in other words for what is not there: one missing cost price was searched for thirty times, one price list
   // in twenty scripts. What counts is whether a result says anything that no result before it said, however it was asked.
   if(read&&x.ok&&SEEKS.has(call.name)){
    const plain=x.content.replace(/"used":\[[^\]]*\]/g,'').replace(/\\+"/g,'"').replace(/"(?=[[{])|(?<=[\]}])"/g,''),said=[...plain.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?|-?\d[\d.]*/g)].filter(m=>!m[2]&&(m[1]===undefined?m[0]!=='0':m[1].length>3)).map(m=>m[0]),fresh=said.filter(v=>!met.has(v)).length
    said.forEach(v=>met.add(v))
    const news=!/"none":"/.test(plain)&&(said.length?fresh>said.length*.15:/[1-9]/.test(plain))
    dry=news?0:dry+1
    if(dry>=4&&!x.same){x.idle=true;x.content+='\n（提醒：连着 '+dry+' 次查到的都是前面看过的，没查到的多半就是没有记过。真有没看过的地方就去看；都看过了，不用换词再查，用手上已有的把老板要的东西做出来，缺的那一样照实写明。）'}
   }else if(!read&&x.ok)dry=0
   if(x.same)x.content+='\n（同样的调用第 '+n+' 次，结果和前面一样，再做也不会变。手上已有的就拿来用，把老板要的东西办出来；真缺的那一样，在成品里写明。）'
   return x
  }
  try{
   while(i<r.calls.length){
    if(signal?.aborted)break
    // Something was asked: what is written after the question may hang on the answer.
    if(waits&&!r.calls[i].bad&&effect(r.calls[i])!=='read'){done[i]={content:'前面的问题还在等老板回答，这一步没有执行。和那个问题无关的，等他回答后接着办。',ok:false};i++;continue}
    let j=i;const kind=c=>c.bad?'':effect(c)==='read'?'read':side(c)?'side':'',k=kind(r.calls[i])
    while(k&&j<r.calls.length&&j-i<L.reads&&kind(r.calls[j])===k)j++
    if(j>i+1){const out=await Promise.all(r.calls.slice(i,j).map((_,k)=>one(i+k)));out.forEach((x,k)=>{done[i+k]=x;stop||=!!x.stop;waits||=!!x.waits});i=j}
    else{const x=done[i]=await one(i);stop||=!!x.stop;waits||=!!x.waits;i++}
   }
  }finally{
   // Whatever went wrong, the history stays valid: one result per call.
   r.calls.forEach((c,k)=>append({role:'tool',tool_call_id:c.id,content:cutText(done[k]?.content??'这一步被中断，没有结果。继续之前先核对实际记录，不要直接重做。',L.result)}))
  }
  stuck=done.every(x=>x?.idle)?stuck+1:0
  if(signal?.aborted)throw Object.assign(Error('已经停下'),{code:'cancelled'})
  if(stop)return {text:r.text,usage,reason:'stop',steps:step}
  // Another way of asking is told once. The very same call over and over is told every other time, and more plainly.
  const same=stuck>0&&done.every(x=>x?.same)
  if(stuck&&stuck<L.stuckStop&&step-thought>4&&(stuck>=L.stuckWarn||dry>=4)&&await think()){thought=step;continue}
  if(stuck===L.stuckWarn||same&&stuck>L.stuckWarn&&stuck<L.stuckStop&&(stuck-L.stuckWarn)%2===0)append(note('连着 '+stuck+' 步的结果都和前面一样。'+(same?'这一样查不到更多了，不要再查它。':'')+'想一想老板要的东西还差哪一部分没有动过，用手上已有的直接去做那一部分，或者换一个工具、换一种做法。'))
  else if(stuck>=L.stuckStop){
   append(note('还是在重复，没有新的结果。现在就回答老板：已经知道什么、哪一部分没有办成、下一步怎么办。'))
   const x=await ask('none'),text=x.text||'这件事我查来查去没有新的结果，先停在这里。';append({...x.message,tool_calls:undefined,content:text})
   return {text,usage,reason:'stuck',steps:step}
  }
 }
}
export {tokensOf}
