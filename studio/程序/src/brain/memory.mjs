// Memory: what is recalled before the model answers, and what is kept after it did.
// Recall is plain text matching (words, then two-character pieces), so it works offline and costs nothing.
// Learning defaults to keeping nothing, and a note only survives when its quote is really in the boss's own words:
// a record, a web page or a chat log can therefore never write itself into memory.
import {searchTerms,searchPieces} from '../ui-core.mjs'
import {Practice} from '../practice.mjs'
import {SkillHints} from '../skill-hints.mjs'
import {relevance} from './session.mjs'
import {LEARN} from './prompt.mjs'
import {keyish} from './link.mjs'
import {digits} from './figures.mjs'
import {roomOf} from './model.mjs'
import {REFLECT} from './skills.mjs'
import {randomUUID} from 'node:crypto'
const SMALL=3000
const flat=t=>digits(t).replace(/[\s，。、；：！？,.;:!?「」“”"'（）()]/g,'')
// Words of someone whose helper got it wrong. A turn without them and without long work costs no extra call.
const WRONG=/不对|错了|搞错|弄错|写错|算错|不是这[样个]|不是这个意思|重做|重写|重新(?:做|写|算|来|出|报)|改成|应该(?:是|用|写|按|先|把|算)|漏了|忘了|少了|少算|多算|不要(?:这样|再)|别(?:这样|再|用|写)|以后(?:都|要|别|不|先)|下次|先.{1,12}再/
const LONG=8
export function createMemory({sessions,model,log,skills=null,state=null}){
 // How much the model in use can take; without a model line the small measure holds.
 const room=()=>{try{return roomOf(model?.config?.())}catch{return 24000}}
 // A young company has little on record: then all of it is given once per conversation, because word matching would miss
 // that 「这笔八千怎么付」 falls under 「超过五千要老板批」. Past SMALL characters only the best matches go along.
 // A model with a large window gets everything up to 8000 characters, some hundred notes; beyond that the 40 best matches.
 // People and projects mentioned by name count more than ordinary words.
 function recall(space,state,text,{limit:asked,packs={playbooks:[]},day}={}){
  const wide=asked?1:room()/24000,limit=asked||Math.round(8*Math.min(5,wide)),most=asked?SMALL:Math.max(SMALL,Math.min(8000,Math.floor(room()*.15)))
  const terms=searchTerms(text).slice(0,24),pieces=searchPieces(terms),own=sessions.notes(space),soft=(state.memory||[]).filter(m=>m.weight!==3)
  const all=[...own,...soft].reduce((n,x)=>n+x.text.length,0)<=most
  const named=[...new Set([...(state.people||[]).map(p=>p.name),...(state.projects||[]).map(p=>p.name),...own.map(n=>n.about).filter(a=>a!=='老板'&&a!=='公司'),...soft.flatMap(m=>m.contact?[m.contact.name,...(m.contact.aliases||[])]:[])])].filter(n=>n&&text.includes(n))
  const score=(body,about='')=>relevance(body,terms,pieces)+named.reduce((n,x)=>n+(body.includes(x)||about===x?4:0),0)
  const out=[]
  for(const m of soft){const n=score(m.text+' '+(m.tags||[]).join(' '));if(all||n>0.9)out.push({id:'memory:'+m.id,ref:'memory:'+m.id,text:m.text,score:n+1})}
  for(const n of own){const v=score(n.text,n.about);if(all||v>0.9||n.about==='老板'&&v>0.4||n.about==='公司'&&pieces.some(p=>n.text.includes(p)))out.push({id:'note:'+n.id,note:n.id,text:n.text,score:v})}
  try{for(const x of Practice.findLessons(state,{text,limit:wide>4?8:4},day))if(x.ok&&x.e?.title)out.push({id:x.e.ref,ref:x.e.ref,kind:'经验',text:x.e.title+(x.e.when?'：'+x.e.when:''),score:2+Math.min(3,x.score||0)})}catch(e){log?.warn?.('brain-recall',{msg:String(e?.message||'').slice(0,120)})}
  // What similar work was sent back for, so that handing it out again can say it up front.
  try{for(const x of SkillHints.forWork(state,{text},day))if(x.id.startsWith('return:'))out.push({id:x.id,kind:'经验',text:x.title+'：'+x.why+'，要求是「'+x.checklist.join('；')+'」',score:2.5})}catch{}
  const best=out.sort((a,b)=>b.score-a.score).slice(0,all?Math.max(80,own.length+soft.length+12):limit)
  sessions.usedNotes(best.filter(x=>x.note&&x.score>0.9).map(x=>x.note))
  return best
 }
 // Cheap test first: most messages (「谁还没交」) hold nothing to keep, and then no model call is made.
 const worth=text=>{const t=flat(text);return t.length>=14&&!/^(谁|哪|多少|几|什么|怎么|有没有|查|看看|列|统计|算)/.test(t)||/以后|记住|记得|每次|都要|不要|别再|从来|一直|习惯|喜欢|讨厌|不喜欢|规矩|原则|老规矩|一般|通常|我们(公司|店|厂|家|这)/.test(t)}
 async function learn(space,{texts,reply,first,turn,signal,onUsage}){
  const said=texts.join('\n').slice(0,20000)
  // A few words that hold nothing to remember are their own title; the model is not asked about them.
  if(!worth(said)){const t=said.replace(/\s+/g,' ').trim();if(!first||t.length<=16)return {notes:[],title:first?t:''}}
  const known=sessions.notes(space),terms=searchTerms(said),near=known.reduce((n,x)=>n+x.text.length,0)<=SMALL?known.slice(0,80):known.map(n=>[n,relevance(n.text,terms)]).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,12).map(x=>x[0])
  const r=await model.chat({signal,maxTokens:4000,messages:[{role:'system',content:LEARN},{role:'user',content:'老板说：\n<<<\n'+said+'\n>>>\n\n助手的回答（只供理解，不要从这里记）：\n<<<\n'+String(reply||'').slice(0,1200)+'\n>>>\n\n已有的相关记忆：\n'+(near.map(n=>n.id+'｜'+n.text).join('\n')||'无')}]})
  onUsage?.(r.usage)
  const v=parse(r.text);if(!v)return {notes:[],title:''}
  const body=flat(said),kept=[]
  for(const n of Array.isArray(v.notes)?v.notes.slice(0,5):[]){
   const quote=flat(n?.quote)
   if(typeof n?.text!=='string'||n.text.trim().length<4||quote.length<4||!body.includes(quote)||!sameNumbers(n.text,said)||keyish(n.text)||keyish(n.quote))continue
   try{const x=sessions.addNote(space,{text:n.text,about:typeof n.about==='string'?n.about:'',quote:String(n.quote),turn,replace:near.some(k=>k.id===n.replace)?n.replace:''});kept.push({id:x.id,text:x.text})}catch{}
  }
  return {notes:kept,title:typeof v.title==='string'?v.title.replace(/[「」"“”\n]/g,'').trim().slice(0,20):''}
 }
 // After the answer: did this turn teach something about how such work is done here? At most one proposal, and he decides.
 // Looked at only when he corrected something, or when long work ended well and no 做法 covered it.
 async function reflect(space,{turn,texts=[],signal,onUsage}){
  if(!skills||!state)return null
  const talk=sessions.thread(space,turn.thread).turns.filter(t=>t.id!==turn.id),said=texts.join('\n'),tools=turn.items.filter(x=>x.k==='tool'&&x.status==='ok')
  if(tools.some(x=>x.name==='save_skill'))return null
  const near=[...talk.slice(-4),turn],bad=talk.at(-1)?.feedback,s=state(space),used=skills.read(space,s,near)
  const corrected=(WRONG.test(said)||bad?.ok===false&&said.length>3)&&near.slice(0,-1).some(t=>t.items.some(x=>x.k==='tool'))||texts.slice(1).some(t=>WRONG.test(t))
  const long=tools.length>=LONG&&turn.items.some(x=>x.k==='receipt'||x.k==='artifact')&&!skills.read(space,s,[turn]).length
  if(!corrected&&!long)return null
  const cut=(t,n)=>{const v=String(t??'').trim();return v.length>n?v.slice(0,n)+'…':v},big=Math.min(4,room()/24000)
  const story=near.map(t=>'老板：'+cut(t.id===turn.id?said:t.user?.text,1500)+(t.feedback?.ok===false?'\n（老板标了「不对」'+(t.feedback.note?'：'+cut(t.feedback.note,300):'')+'）':'')+'\n助手做了：'+(t.items.filter(x=>x.k==='tool').slice(0,40).map(x=>cut(x.label||x.name,60)+(x.brief?'（'+cut(x.brief,60)+'）':'')).join('；')||'没有动手')+'\n助手回答：'+cut(t.items.filter(x=>x.k==='text').at(-1)?.text,700)).join('\n---\n')
  const r=await model.chat({signal,maxTokens:6000,messages:[{role:'system',content:REFLECT},{role:'user',content:(corrected?'这次老板纠正过助手。':'这次做了很多步，办成了，没有照任何现成的做法。')+'\n\n经过：\n<<<\n'+cut(story,Math.floor(9000*big))+'\n>>>\n\n用过的做法：\n'+(used.map((u,i)=>'【M'+(i+1)+'】'+u.title+'\n'+cut(u.text,Math.floor(8000*big))).join('\n\n')||'没有')+'\n\n已经有的做法：'+(skills.titles(space,s).slice(0,80).join('、')||'没有')+'\n\n老板说过不用的：'+(skills.refused(space).join('；')||'没有')}]})
  onUsage?.(r.usage)
  const v=skills.proposal(space,state(space),parse(r.text),{used,said:near.map(t=>t.id===turn.id?said:(t.user?.text||'')+' '+(t.feedback?.note||'')).join('\n')})
  return v?{k:'offer',id:'of_'+randomUUID().replace(/-/g,'').slice(0,16),status:'open',...v}:null
 }
 return {recall,learn,worth,reflect}
}
// 5000, 5,000, 五千 and 5千 are one amount. Every number in a note has to be one the boss said.
const DIGIT={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9},UNIT={十:10,百:100,千:1000,万:1e4,亿:1e8}
function amount(t){
 const m=t.replace(/[,，\s]/g,'').match(/^([\d.]+)?(.*)$/);let total=0,part=0,n=m[1]===undefined?null:Number(m[1])
 for(const c of m[2]){
  if(c in DIGIT)n=DIGIT[c]
  else{const u=UNIT[c];if(u>=1e4){total=(total+part+(n??0)||1)*u;part=0}else part+=(n??1)*u;n=null}
 }
 return total+part+(n??0)
}
const numbers=t=>String(t).match(/\d[\d,]*(?:\.\d+)?\s*[十百千万亿]*|[零〇一二两三四五六七八九十百千万亿]{2,}/g)||[]
export function sameNumbers(text,said){text=digits(text);said=digits(said);const have=new Set([...numbers(said),...(said.match(/[零〇一二两三四五六七八九十]/g)||[])].map(amount));return numbers(text).every(x=>said.includes(x.trim())||have.has(amount(x)))}
export function parse(text){
 const t=String(text||''),a=t.indexOf('{'),b=t.lastIndexOf('}')
 if(a<0||b<=a)return null
 try{const v=JSON.parse(t.slice(a,b+1));return v&&typeof v==='object'&&!Array.isArray(v)?v:null}catch{return null}
}
