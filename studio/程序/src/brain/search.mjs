// Looks things up on the open web without a key or an account: asks ordinary public result pages, merges what they say,
// opens the best few pages and returns the passages around the words that were asked for. An address set by the operator
// (STUDIO_SEARCH_URL) goes first. Result pages are no promised interface: each parser is small and gives nothing rather
// than nonsense, an engine that asks for a captcha is left alone for a while, and nobody tries to get past one.
import {decode,entity,fetchPage,fetchRaw,readable} from './web.mjs'
import {hide} from './link.mjs'
const DAY=864e5,MIN=60000
const one=t=>String(t??'').replace(/\s+/g,' ').trim()
const cut=(t,n)=>{const v=[...one(t)];return v.length>n?v.slice(0,n-1).join('')+'…':v.join('')}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const hostOf=u=>{try{return new URL(u).hostname.toLowerCase().replace(/^www\./,'')}catch{return ''}}
const under=(host,site)=>host===site||host.endsWith('.'+site)
// ---------- links seen in a conversation ----------
// The same address in one spelling: scheme, 「www.」, the part after # and a closing slash do not make another page.
// Everything else counts letter for letter, so nothing can be added to a link that was seen.
export function linkKey(raw){
 let t=one(raw).replace(/^["'「<（(]+|["'」>）)。，,；;！!]+$/g,'');if(!/^https?:\/\//i.test(t))t='https://'+t
 try{const u=new URL(t);return u.hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'')+(u.port?':'+u.port:'')+(u.pathname+u.search).replace(/\/+$/,'')}catch{return ''}
}
const seen=new Map(),TALKS=200,LINKS=20000
const talkOf=ctx=>(ctx?.space||'')+'\n'+(ctx?.thread||'')
// What a search found and where the pages lead that were read here. Kept while the program runs; after a restart one
// search brings a link back.
export function remember(ctx,urls){
 const k=talkOf(ctx),set=seen.get(k)||new Set();seen.delete(k);seen.set(k,set)
 for(const u of urls){const v=linkKey(u);if(v){set.delete(v);set.add(v)}}
 for(const v of set){if(set.size<=LINKS)break;set.delete(v)}
 if(seen.size>TALKS)seen.delete(seen.keys().next().value)
}
export const wasSeen=(ctx,url)=>{const v=linkKey(url);return !!v&&!!seen.get(talkOf(ctx))?.has(v)}
// Addresses written out in the text of a page, for remember().
export const addressesIn=t=>[...String(t??'').matchAll(/https?:\/\/[A-Za-z0-9\-._~:/?#@!$&'()*+,;=%[\]]{4,2000}/g)].map(m=>m[0].replace(/[.,;:!?)\]'"]+$/,''))
// ---------- words ----------
// What a query asks for: Chinese, Japanese and Korean in two-character pieces, words and numbers of other scripts whole.
export function piecesOf(q){
 const out=new Set(),t=String(q??'').normalize('NFKC').toLowerCase().replace(/\bsite:\S+/g,' ')
 for(const w of t.match(/[㐀-鿿぀-ヿ가-힯]+|(?:(?![㐀-鿿぀-ヿ가-힯])[\p{L}\p{N}])(?:(?![㐀-鿿぀-ヿ가-힯])[\p{L}\p{N}\p{M}.+#-])*/gu)||[]){
  if(!/[㐀-鿿぀-ヿ가-힯]/.test(w)){const v=w.replace(/[.-]+$/,'');if(v.length>1)out.add(v)}
  else if(w.length<3)out.add(w)
  else for(let i=0;i<w.length-1;i++)out.add(w.slice(i,i+2))
 }
 return [...out]
}
// 「24」 is not in 「2024」, but it is in 「v24」.
const has=(low,p)=>{
 if(!/^\d{1,3}$/.test(p))return low.includes(p)
 for(let i=low.indexOf(p);i>=0;i=low.indexOf(p,i+1))if(!/\d/.test(low[i-1]||'')&&!/\d/.test(low[i+p.length]||''))return true
 return false
}
// The share of the pieces that a text holds, 0 to 1.
export function covers(text,pieces){const low=String(text??'').normalize('NFKC').toLowerCase();return pieces.length?pieces.filter(p=>has(low,p)).length/pieces.length:0}
// Menus arrive as long runs of very short lines. Without them the article of a page fits into less room.
export function withoutMenus(text,pieces=[]){
 const out=[];let run=[]
 const flush=()=>{if(run.filter(l=>l.trim()).length<8)out.push(...run);run=[]}
 for(const l of String(text??'').split('\n')){
  const v=l.trim(),low=v.normalize('NFKC').toLowerCase()
  if(!v||[...v].length<=12&&!/[\d|:：。；]/.test(v)&&!pieces.some(p=>has(low,p)))run.push(l);else{flush();out.push(l)}
 }
 flush();return out.join('\n').replace(/\n{3,}/g,'\n\n').trim()
}
// The parts of a page that speak about the words, in the order of the page, with 「…」 where something was left out.
export function passages(text,pieces,size){
 text=String(text??'').trim();if(text.length<=size)return text
 // Long paragraphs are split at the ends of sentences, so one of them does not use up all the room.
 const parts=text.split('\n').filter(l=>l.trim()).flatMap(l=>l.length>400?l.match(/[\s\S]{1,300}?(?:[。！？；.!?;](?=\s|[^\d\w])|$)|[\s\S]{1,300}/g):[l])
 const low=parts.map(l=>l.normalize('NFKC').toLowerCase()),n=new Map(pieces.map(p=>[p,low.filter(l=>has(l,p)).length]))
 // A piece that stands in every line says little. The figure or the date is often in the line next to the words.
 const own=low.map(l=>pieces.reduce((s,p)=>s+(has(l,p)?1/Math.log2(1+n.get(p)):0),0)),score=own.map((s,i)=>s+.35*Math.max(own[i-1]||0,own[i+1]||0)+(s&&/\d/.test(low[i])?.2:0))
 const keep=new Set();let left=size
 for(const [i] of score.map((s,i)=>[i,s]).sort((a,b)=>b[1]-a[1]||a[0]-b[0])){if(!score[i]&&keep.size)break;if(parts[i].length+2>left){if(left<80)break;continue}keep.add(i);left-=parts[i].length+2}
 if(!keep.size)return text.slice(0,size-1)+'…'
 let last=-1,out=''
 for(const i of [...keep].sort((a,b)=>a-b)){out+=(last<0?(i?'…\n':''):i===last+1?'\n':'\n…\n')+parts[i];last=i}
 return out+(last<parts.length-1?'\n…':'')
}
// ---------- dates ----------
const local=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
export function dayOf(t,now=Date.now()){
 t=one(t);if(!t)return ''
 let m
 if(m=/^(\d{10})(\d{3})?$/.exec(t))return local(+m[1]*1000)
 if(m=/((?:19|20)\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(t))return +m[2]>=1&&+m[2]<=12&&+m[3]>=1&&+m[3]<=31?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):''
 if(/^(?:刚刚|今天|\d{1,3}\s*(?:秒|分钟|小时)前)/.test(t))return local(now)
 if(/^昨天/.test(t))return local(now-DAY)
 if(/^前天/.test(t))return local(now-2*DAY)
 if(m=/^(\d{1,3})\s*(天|周|个月)前/.exec(t))return local(now-m[1]*({天:1,周:7,个月:30})[m[2]]*DAY)
 return ''
}
// ---------- the engines ----------
const flat=html=>one(readable(html).text)
// Titles are found first; what stands between one and the next belongs to the first.
const blocks=(html,re)=>{const all=[...html.matchAll(re)];return all.map((m,i)=>({m,rest:html.slice(m.index+m[0].length,Math.min(all[i+1]?.index??html.length,m.index+30000))}))}
const TAIL=/^(?:其他人还搜了|相关搜索|大家还搜了|滑动加载更多)/
export const ENGINES=[
 // Every result is a small JSON record inside the page.
 {id:'toutiao',host:'so.toutiao.com',gap:0,
  url:(q,days)=>'https://so.toutiao.com/search?dvpf=pc&keyword='+encodeURIComponent(q)+(days&&days<=366?'&filter_vendor=site&filter_period='+(days<=1?'day':days<=7?'week':days<=31?'month':'year'):''),   // it knows nothing longer than a year
  parse(html,now){
   const out=[]
   for(const m of html.matchAll(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)){
    let d;try{d=JSON.parse(m[1])?.data}catch{continue}
    const v=d?.display,url=v?.info?.url||d?.url||d?.source_url;if(!v||typeof url!=='string')continue
    out.push({title:v.title?.text||d.title,url,site:v.info?.site_name||d.source||d.media_name,date:dayOf(d.datetime||d.publish_time,now),excerpt:v.summary?.text||d.abstract})
   }
   return out
  }},
 // These two answer well but ask for a captcha after a few questions in a row, so they are asked now and then.
 {id:'quark',host:'quark.sm.cn',gap:20000,url:q=>'https://quark.sm.cn/s?q='+encodeURIComponent(q),
  parse(html,now){
   return blocks(html,/<a\s[^>]*?href="(https?:[^"]+)"[^>]*>(?:(?!<\/a>)[\s\S]){0,600}?class="[^"]*qk-title-text(?:\s[^"]*)?"[^>]*>([\s\S]{1,600}?)<\/div>/g).map(({m,rest})=>{
    let lines=readable(rest).text.split('\n').map(one).filter(Boolean);const end=lines.findIndex(l=>TAIL.test(l));if(end>=0)lines=lines.slice(0,end)
    // An advertisement may stand between two results; its mark is no source of the one above it.
    lines=lines.filter(l=>l!=='广告')
    // 「国家标准馆 · 2026-05-25」: where it comes from and when, in a line of its own.
    let site='',date='';const at=lines.findLastIndex(l=>l.length<50&&/(?:\d{4}-\d{1,2}-\d{1,2}|\d+(?:天|小时|分钟|个月)前|昨天|前天)$/.test(l))
    if(at>=0){const x=/^(.*?)\s*·?\s*(\d{4}-\d{1,2}-\d{1,2}|\d+(?:天|小时|分钟|个月)前|昨天|前天)$/.exec(lines[at]);site=x[1];date=dayOf(x[2],now);lines.splice(at,1)}
    else if(lines.length>1&&lines.at(-1).length<25)site=lines.pop()
    return {title:flat(m[2]),url:entity(m[1]),site,date,excerpt:lines.filter(l=>l.length>15).join(' ')||lines.join(' ')}
   })
  }},
 {id:'so',host:'m.so.com',gap:30000,url:q=>'https://m.so.com/s?q='+encodeURIComponent(q),
  parse(html,now){
   return blocks(html,/<a\s[^>]*?href="(https?:[^"]+)"[^>]*>\s*<h3[^>]*class="[^"]*res-title[^"]*"[^>]*>([\s\S]{1,600}?)<\/h3>/g).map(({m,rest})=>{
    let url=entity(m[1]);try{const u=new URL(url);if(u.pathname==='/jump')url=u.searchParams.get('u')||''}catch{}
    const text=/class="[^"]*(?:summary|res-desc|g-main)[^"]*"[^>]*>([\s\S]{1,3000}?)<\/(?:div|p)>/.exec(rest)?.[1]||''
    return {title:flat(m[2]),url,site:flat(/<cite[^>]*>([\s\S]{1,300}?)<\/cite>/.exec(rest)?.[1]||''),date:dayOf(/<time[^>]*>([^<]{2,40})/.exec(rest)?.[1],now),excerpt:flat(text)}
   })
  }}
]
// Pages of the engines themselves (more results, their video player) are no source for anything.
const OWN=/(?:^|\.)(?:sm\.cn|quark\.cn)$|^(?:m\.|www\.)?so\.com$|^(?:so|sou)\.toutiao\.com$/
const CAPTCHA=/captcha|punish|antispider|_____tmd_____|安全验证|人机验证|访问验证/i
const state=new Map(),kept=new Map(),KEEP=10*MIN
const stateOf=id=>state.get(id)||state.set(id,{rest:0,times:0,next:0}).get(id)
export const forget=()=>{state.clear();kept.clear();seen.clear()}   // for the tests
// One question to one engine. Never throws: {items} or {trouble:'captcha'|'offline'|'other'}.
async function ask(e,q,{days,now,wait,...net}){
 const s=stateOf(e.id),k=e.id+'\n'+q+'\n'+(days||''),old=kept.get(k);if(old&&now()-old.at<KEEP)return {items:old.items}
 if(s.rest>now())return {trouble:s.why}
 s.next=now()+e.gap
 const pause=(why,ms)=>{s.why=why;s.rest=Math.max(s.rest,now()+ms);return {trouble:why}}
 try{
  const r=await fetchRaw(e.url(q,days),{...net,wait}),html=decode(r.body,r.type)
  // A record with a broken address is one record less, not a page less.
  const items=e.parse(html,now()).map((x,i)=>({...x,rank:i})).filter(x=>x.title&&/^https?:\/\//.test(x.url)&&hostOf(x.url)&&!OWN.test(hostOf(x.url)))
  // A page with results is no gate, also when the question or a result is about captchas.
  if(hostOf(r.url.href)!==hostOf('https://'+e.host)||!items.length&&html.length<20000&&CAPTCHA.test(html)){s.times++;return pause('captcha',Math.min(360,30*2**(s.times-1))*MIN)}
  if(items.length){s.times=0;kept.set(k,{at:now(),items});if(kept.size>100)kept.delete(kept.keys().next().value)}
  return {items}
 }catch(x){
  if(net.signal?.aborted)throw x
  if(x.status===429||x.status===403){s.times++;return pause('captcha',Math.max((x.after||0)*1000,10*MIN))}
  return x.offline?{trouble:'offline'}:pause('other',MIN)
 }
}
// The operator's own service. Plain GET with q, site and days; SearXNG's field names are understood as well.
async function askOperator(address,q,{site,days,signal,now,call=globalThis.fetch,wait}){
 const u=new URL(address);u.searchParams.set('q',q);if(site)u.searchParams.set('site',site);if(days)u.searchParams.set('days',String(days))
 const r=await call(u,{headers:{Accept:'application/json'},signal:AbortSignal.any([AbortSignal.timeout(wait),...(signal?[signal]:[])])});if(!r.ok)throw Error('')
 return (await r.json()).results.map((x,i)=>({title:x.title,url:x.url,site:x.site,date:dayOf(x.date??x.publishedDate,now()),excerpt:x.excerpt??x.content??x.snippet,rank:i,trusted:true})).filter(x=>x.title&&/^https?:\/\//.test(x.url)&&hostOf(x.url))
}
// ---------- one search ----------
export const siteOf=t=>{const v=one(t).toLowerCase().replace(/^site:/,'');if(!v)return '';const h=hostOf(/^https?:/.test(v)?v:'https://'+v);if(!h.includes('.'))throw Error('只在哪个网站里搜，要写它的网址，例如 gov.cn');return h}
export async function webSearch({queries,site='',days=0},{wide=1,open=fetchPage,env=process.env,now=Date.now,signal,wait=9000,openWait=12000,call,...net}={}){
 // Passwords and keys never leave this computer. A query that is nothing else is not asked at all.
 const asked=[...new Set(queries.map(q=>one(hide(q).replace(/（(?:内容|密钥|私钥)已隐去）/g,' ')).slice(0,200)).filter(Boolean))]
 if(!asked.length)throw Error('没有写要搜什么')
 site=siteOf(site)
 const o={days,now,wait,signal,...net},found=[],troubles=[];let heard=false
 const operator=String(env.STUDIO_SEARCH_URL||'').trim(),full=q=>q+(site?' site:'+site:'')
 const take=(q,id,r)=>{if(r.trouble)return void troubles.push(r.trouble);if(id!=='operator')heard=true;for(const x of r.items)found.push({...x,q,by:id})}
 const stop=()=>{if(signal?.aborted)throw Error('已停止')}
 if(operator)await Promise.all(asked.map(async q=>{try{take(q,'operator',{items:await askOperator(operator,q,{site,days,signal,now,call,wait})})}catch{stop();troubles.push('other')}}))
 const missing=asked.filter(q=>!found.some(x=>x.q===q))
 // The steady engine gets every question. The others take turns, one question each, with a pause before the next one.
 const [steady,...shy]=ENGINES,free=()=>shy.filter(e=>{const s=stateOf(e.id);return s.rest<=now()&&s.next<=now()})
 await Promise.all(missing.flatMap((q,i)=>{
  const second=free()[0];if(second)stateOf(second.id).next=now()+second.gap
  return [sleep(i*250).then(()=>ask(steady,full(q),o)).then(r=>take(q,steady.id,r)),...(second?[ask(second,full(q),o).then(r=>take(q,second.id,r))]:[])]
 }))
 stop()
 const good=q=>{const p=piecesOf(q);return found.filter(x=>x.q===q&&(x.trusted||covers(x.title+' '+x.excerpt,p)>=.6)).length}
 // Too little came back: whoever has not been asked this question yet and is not resting.
 for(const q of missing.filter(q=>good(q)<3))for(const e of shy){if(good(q)>=3)break;if(stateOf(e.id).rest<=now()&&!found.some(x=>x.q===q&&x.by===e.id))take(q,e.id,await ask(e,full(q),o))}
 stop()
 // Public engines know 「site:」 only for some sites. Then the name of the site is just one more word, and if it still has
 // nothing, what other places say is better than nothing, as long as it is said.
 const inside=x=>under(hostOf(x.url),site)
 if(site&&!found.some(inside))await Promise.all(asked.map((q,i)=>sleep(i*250).then(()=>ask(steady,q+' '+site,o)).then(r=>take(q,steady.id,r))))
 stop()
 const elsewhere=!!site&&!found.some(inside)
 // The same page from several places counts more; what shares no word with the question is thrown away.
 const merged=new Map(),oldest=days?local(now()-days*DAY):''
 for(const x of found){
  if(site&&!elsewhere&&!inside(x))continue
  if(oldest&&x.date&&x.date<oldest)continue
  // A question of one letter has nothing to compare with: then the order of the engine counts.
  const p=piecesOf(x.q),fit=p.length?Math.max(x.trusted?.6:0,covers(x.title+' '+(x.excerpt||''),p)):.6;if(!fit)continue
  const k=linkKey(x.url),m=merged.get(k),points=(.25+fit)/(4+x.rank)
  if(m){m.points+=points;m.fit=Math.max(m.fit,fit);m.date||=x.date;m.site||=x.site;if((x.excerpt||'').length>(m.excerpt||'').length)m.excerpt=x.excerpt}
  else merged.set(k,{...x,fit,points})
 }
 let list=[...merged.values()].sort((a,b)=>b.points-a.points)
 const strong=list.filter(x=>x.fit>=.3),weak=!list.some(x=>x.fit>=.6);if(strong.length>=3)list=strong
 // One site does not fill the list: its third page and those after it move back.
 if(!site||elsewhere){const n=new Map();list=list.map(x=>{const h=hostOf(x.url),c=(n.get(h)||0)+1;n.set(h,c);return [x,c>2?x.points*.4:x.points]}).sort((a,b)=>b[1]-a[1]).map(([x])=>x)}
 list=list.slice(0,wide>2?16:10)
 if(!list.length){
  if(!heard&&!found.length&&troubles.length){
   if(troubles.every(t=>t==='offline'))throw Error('网络好像断了，没有搜成。看看网络通不通，再试一次')
   if(troubles.includes('captcha'))throw Error('搜索网站现在要人工验证，暂时搜不了，过半小时再试。知道网址的话，直接打开那一页也行')
   throw Error('搜索网站没有回应，没有搜成，过一会儿再试。知道网址的话，直接打开那一页也行')
  }
  return {results:[],asked,fewer:troubles.length>0}
 }
 // Open the best few at once and keep the passages about the question, so one search often answers it. Several more
 // than are wanted are opened, because many sites are slow, want a login or only work in a browser; what is not there in
 // time stays a short excerpt.
 const want=wide>2?5:3,size=wide>2?8000:3000,words=x=>piecesOf(asked.join(' ')).filter((p,i,l)=>l.length<40||piecesOf(x.q).includes(p)),tried=[],titles=new Set()
 for(const x of list){const t=one(x.title).replace(/[….]+$/,'').slice(0,18);if(titles.has(t)||x.fit<.3&&tried.length>=want)continue;titles.add(t);tried.push(x);if(tried.length>=want+4)break}
 // A login page or a gate has none of what the excerpt promised: it does not take the place of the excerpt.
 const speaks=(p,x)=>{const w=words(x);return p?.text?.length>=100&&(!w.length||covers(p.text,w)>=Math.max(.01,covers(x.title+' '+(x.excerpt||''),w)*.5))}
 // As soon as enough of them are there, the slow ones get a moment more and are then left out.
 const pages=tried.map(()=>null);let useful=0
 await new Promise(ok=>{
  let left=tried.length,soon=null;const done=()=>{clearTimeout(last);clearTimeout(soon);ok()},last=setTimeout(done,openWait);if(!left)return done()
  tried.forEach((x,i)=>Promise.resolve().then(()=>open(x.url)).then(p=>{pages[i]=p;if(speaks(p,x)&&++useful===want)soon=setTimeout(done,1200)},()=>{}).then(()=>{if(!--left)done()}))
 })
 stop()
 const links=[];let used=0
 for(const [i,p] of [...pages].entries()){
  if(!p?.text)continue
  const x=tried[i],w=words(x);links.push(p.url)
  if(oldest&&p.date&&p.date<oldest&&!x.date){x.old=true;continue}
  x.date||=p.date||''
  if(used>=want||!speaks(p,x))continue
  x.text=passages(withoutMenus(p.text,w),w,size)
  // Prices of the day are often filled in by a script: the search page has seen them, the page read here has not.
  x.more=(String(x.excerpt||'').match(/\d[\d,.]*\d/g)||[]).some(n=>!x.text.includes(n))
  links.push(...addressesIn(x.text));used++
 }
 list=list.filter(x=>!x.old)
 return {asked,weak,elsewhere,links,fewer:troubles.includes('captcha'),results:list.map(x=>({title:cut(x.title,120),url:x.url,site:cut(x.site||hostOf(x.url),40),date:x.date||'',...(x.text?{text:x.text}:{}),...(!x.text||x.more?{excerpt:cut(x.excerpt,320)}:{})}))}
}
