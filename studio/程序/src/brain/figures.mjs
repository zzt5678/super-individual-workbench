// Amounts have a source. A model that lists four records can still add them up in its head and write a wrong total, and a
// boss who is told one wrong sum does not trust the next right one. This file only finds such amounts: a figure in an
// answer that stands nowhere in what the model was given and does not follow from the figures around it. What to do about
// it is the model's: it is asked once to look again (agent.mjs). Nothing here changes a word of an answer.
import {Company} from '../company.mjs'
const HAN='[零〇一二两三四五六七八九十百千万亿]'
const UNIT={千:1e3,万:1e4,亿:1e8}
const NUMBER=new RegExp('(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?\\s{0,2}(?:([千万亿])(\\d(?![\\d.,]))?)?','g')
// Full-width digits, and a 「，」 that groups them (１２，３４５ and 12，345). Any other 「，」 and 「：」 stays apart from the 「,」
// inside a figure.
export const digits=t=>String(t??'').replace(/[０-９．]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/(?<![\d,，.])[1-9]\d{0,2}(?:，\d{3})+(?!\d|，\d)/g,m=>m.replaceAll('，',','))
const round=n=>Math.round(n*100)/100
// Every number of a text, written in digits (48,600.00 / 6.1万 / 1万2) or in words (五万, 三万八).
export function numbersIn(text){
 const t=digits(text),out=[]
 for(const m of t.matchAll(NUMBER)){
  const base=Number(m[1].replace(/,/g,'')+(m[2]||''));if(!Number.isFinite(base))continue
  out.push(m[3]?round(base*UNIT[m[3]]+(m[4]?Number(m[4])*UNIT[m[3]]/10:0)):base);if(m[3])out.push(base)
 }
 for(const m of t.matchAll(new RegExp(HAN+'{2,}(?:点'+HAN+'+)?','g'))){const n=Company.readNumber(m[0],true);if(Number.isFinite(n))out.push(n)}
 return out
}
// The amounts a reader would take for money: with a sign or unit of money, grouped digits, or cents. From 1000 up.
const AMOUNT=new RegExp('(?<![\\w.,/:#-])([¥￥]\\s?)?(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?(?:\\s{0,2}([千万亿])(\\d(?![\\d.,]))?)?(\\s{0,2}(?:多|来)?\\s{0,2}(?:元|块))?(?![\\d%])','g')
const plain=t=>digits(t).replace(/\]\([^)]*\)/g,']').replace(/https?:\/\/\S+/g,' ')
export function amountsIn(text){
 const t=plain(text),out=[]
 for(const m of t.matchAll(AMOUNT)){
  const [raw,sign,whole,cents='',unit,tail,money]=m,after=t.slice(m.index+raw.length,m.index+raw.length+4),before=t.slice(Math.max(0,m.index-5),m.index)
  if(!(sign||money||whole.includes(',')||cents.length===3||unit&&!/^\s*(?:份|人|个|件|盒|箱|次|字|步|台|辆|斤|吨|米|公里|平|条|家|户|粉|阅|词)/.test(after)))continue
  const value=round(Number(whole.replace(/,/g,'')+cents)*(unit?UNIT[unit]:1)+(tail?Number(tail)*UNIT[unit]/10:0));if(value<1000)continue
  // 「约 6 万」 and 「6.1 万」 stand for a more exact number; 60,950.50 stands for itself.
  const about=/(?:约|大概|差不多|将近|接近|近|不到|超过|多于|少于|至少|最多|上下)\s*[¥￥]?\s*$/.test(before)||/^\s*(?:多|左右|上下|出头|以内|以上|以下)/.test(after)||/[多来]/.test(money||'')
  out.push({text:raw.trim(),at:m.index,value,slack:Math.max(.006,about?value*.1:0,unit?UNIT[unit]/2/10**(tail?1:Math.max(0,cents.length-1)):0)})
 }
 return out
}
const TOTAL=/(?:合计|共计|总计|总共|一共|总额|加起来|加在一起|合起来|累计)[^。；\n|]{0,16}$/
// 30%, 8.5折, 九五折, 三成, 5 个点: what an amount may have been multiplied with.
const TEN='一二三四五六七八九',RATES=[[/(\d+(?:\.\d+)?)\s?(?:%|个点)/g,100],[/(\d(?:\.\d+)?)\s?[折成]/g,10],[/(\d{2})\s?折/g,100],[new RegExp('(['+TEN+']{1,2})\\s?[折成]','g'),0]]
const factors=t=>RATES.flatMap(([re,by])=>[...plain(t).matchAll(re)].map(m=>by?Number(m[1])/by:Number('0.'+[...m[1]].map(c=>TEN.indexOf(c)+1).join('')))).flatMap(p=>[p,1-p,1+p]).filter(p=>p>0)
const columns=t=>{
 const out=[];let open=null
 for(const line of plain(t).split('\n')){
  if(!/^\s*\|/.test(line)){open=null;continue}
  const cells=line.trim().replace(/^\||\|$/g,'').split('|');if(!open)out.push(...(open=cells.map(()=>[])))
  cells.forEach((c,i)=>{const n=numbersIn(c);if(open[i]&&n.length===1)open[i].push(n[0])})
 }
 return out.filter(c=>c.length>1)
}
// text: what was written. told: everything the model had in front of it. said: the boss's own words.
// totals: only sums count, for an answer that did not look anything up (there a figure may be common knowledge).
export function unsourced(text,{told=[],said='',totals=false}={}){
 const list=amountsIn(text);if(!list.length)return []
 const t=plain(text),known=[...new Set([...told,said].flatMap(numbersIn))].sort((a,b)=>a-b),rates=factors(text+' '+said)
 const near=(v,s)=>{let lo=0,hi=known.length;while(lo<hi){const k=(lo+hi)>>1;if(known[k]<v-s)lo=k+1;else hi=k}return lo<known.length&&known[lo]<=v+s}
 const cols=columns(text),mine=numbersIn(t),others=numbersIn(said),odd=[]
 for(const x of list){
  if(totals&&!TOTAL.test(t.slice(Math.max(0,x.at-24),x.at))||odd.some(o=>o.value===x.value))continue
  const hit=v=>Math.abs(v-x.value)<=x.slack,same=v=>Math.abs(v-x.value)<.006
  if(near(x.value,x.slack))continue
  // It follows from what stands around it: a run of a column, a few amounts together, two figures, a share of a known one.
  if(cols.some(c=>c.some((_,i)=>{let sum=0;for(let j=i;j<c.length&&!same(c[j]);j++)if(j>=i&&hit(sum+=c[j])&&j>i)return true;return false})))continue
  const parts=amountsIn(text).filter(y=>!same(y.value)).map(y=>y.value).slice(0,12)
  let found=false;for(let set=3;set<1<<parts.length&&!found;set++){let sum=0;for(let i=0;i<parts.length;i++)if(set>>i&1)sum+=parts[i];found=(set&(set-1))!==0&&hit(sum)}
  if(found)continue
  const pool=[...new Set([...mine,...others])].filter(v=>v>0&&!same(v)).slice(0,60)
  if(pool.some(a=>pool.some(b=>hit(a+b)||hit(a-b)||hit(a*b)||hit(a/b))))continue
  if(rates.some(p=>known.some(v=>Math.abs(v*p-x.value)<=Math.max(x.slack,.5))))continue
  odd.push(x)
 }
 return odd.map(x=>x.text)
}
