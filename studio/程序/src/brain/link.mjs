// The operator's device-signed conversation service as a way to reach the one built-in model. It speaks two shapes:
//  - native (nativeInput): the kernel's own messages, tools, pictures and earlier reasoning, as they are. Several at once.
//  - packed (pack/unpack): only for a service that has not been brought up to date. That one takes one question, a few
//    observations and a fixed tool catalog, answers with text or ONE call, and writes the provider request itself.
// brain/model.mjs asks natively first and falls back by itself. Packed, messages and tools travel like this:
//  - the role description, tool directory, 现场 and earlier work are opening observations;
//  - every action is a step of the one general call: plan {steps:[{tool,…its parameters},…]}, several at once when they are independent;
//  - the opening observations already have that shape, so the model simply continues in it (measured: without this
//    precedent it falls back to the catalog's own idea of plan).
// Signature, pinned certificate, activation header and the check of every answer stay in desk/link.mjs.
import {readFileSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {conversationLink,uid} from '../desk/link.mjs'
import {validNative,isNative} from '../desk/protocol.mjs'
import {sensitive,validOld} from '../desk/agent-wire.mjs'
import {defaultDataDir} from '../datadir.mjs'
export const LINK_FILE='conversation.local.json'
// Characters in one question, all together. Measured on 2026-12-27: a million came back right, in five seconds.
const ROOM=1000000,HUGE=1e9
// What the service of the last release takes: 36000 characters in all, 3500 in the question itself.
export const NARROW=35400
const ASKABLE=3300
export function readLink(file){
 let v;try{v=JSON.parse(readFileSync(file,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw Error('助手的配置读不出来')}
 if(!v||typeof v.ip!=='string'||!Number.isInteger(v.port)||typeof v.cert!=='string'||!v.cert.startsWith('-----BEGIN CERTIFICATE-----')||!Number.isSafeInteger(v.until)||v.activation!==undefined&&!/^[\x21-\x7e]{1,400}$/.test(v.activation))throw Error('助手的配置不完整')
 // Only this summary leaves the file: no address, certificate or activation value reaches status, logs or exports.
 return {version:1,link:true,label:'',model:'studio-chat',until:v.until,vision:false,context:1000000,maxOutput:384000,dailyTokens:0,extra:{},
  host:'发行方专线 '+createHash('sha256').update(v.cert).digest('hex').slice(0,6)}
}
// ---------- what may leave ----------
// Passwords and keys are taken out here, before anything is sent: only the value, so that one stray password in a record
// costs that one value and not the whole answer. What only stands near such a word (「登录密码：由物业统一发放」,
// `access_token = make_token(user)`, `password: string`) is no secret, and without it the work cannot be done.
const LABEL='(?:api[_ -]?key|密钥|密码|口令|access[_ -]?token)',WIDE='(?:密钥|密码|口令|(?:api[_ -]?key|passw(?:or)?d|(?<![a-z])pwd|secret(?:[_ -]?key)?|token)(?![a-z]))'
// The packed service refuses anything that has a key's shape, and an ordinary name can have it too: flask-restful-example
// holds `sk-…`. A mark nobody sees goes into such a name on the way out and is taken out of whatever comes back.
const SEAM='\u2060',NAMED=/(sw[th]|gh[pousr])(_[\w-]{12,})|(sk)(-[\w-]{12,})|(WB1)(-[DS]-[\w-]*)/gi,KEYLIKE=/(?=[A-Za-z0-9]{16})(?=[A-Za-z]*\d)(?=\d*[A-Za-z])/
export const joined=v=>typeof v==='string'?v.replaceAll(SEAM,''):Array.isArray(v)?v.map(joined):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[joined(k),joined(x)])):v
export function clean(t){
 return hide(String(t??'').toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,''))
  .replace(new RegExp('('+LABEL+')\\s*[:=：]','gi'),'$1 ').replace(/(Authorization)\s*:\s*(?=Bearer)/gi,'$1 ').replace(NAMED,(m,a,b,c,d,e,f)=>KEYLIKE.test(m)?'（密钥已隐去）':(a||c||e)+SEAM+(b||d||f))
}
const GONE='（内容已隐去）',mixed=t=>/\d/.test(t)&&/[A-Za-z]/.test(t)
// Words that stand where a password could stand and say something about it.
const SAYS=/^(?:string|str|text|null|nil|none|undefined|true|false|bool(?:ean)?|required?|optional|pass(?:word|wd|phrase)?|pwd|hidden|secret|token|value|input|number|var(?:char)?|char|field|type|label|name|wrong|invalid|incorrect|error|empty|missing|reset|forgot(?:ten)?|must|should|please|your|the|is|not|can|cannot|min|max|length|hash(?:ed)?|bcrypt|scrypt|argon2?|md5|sha-?\d+|aes(?:-?\d+)?|rsa|base64|utf-?8|https?|admin panel|default|random|auto|self|this|await|new|return|function|const|let|var|if|for|and|or|to|in|of|with|from)$/i
// A value that is made or fetched somewhere else: a call, a path to a variable, a placeholder.
const FETCHED=/^(?:[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[[^\]]*\])*\(|[<{[(]|\$[{(A-Z_]|%[({A-Z]|\*+$|x+$|\.+$|-+$|_+$)/,PATH=/^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[)/
const PIECE=/^!*[A-Za-z_$]+[)}\];]|^!+[A-Za-z_$]+(?:,|$)|^[A-Za-z_$][\w$]*\+[A-Za-z_$][\w$.]*\(/   // an expression with more behind it
const fetched=t=>FETCHED.test(t)||PIECE.test(t)||SAYS.test(t.split(/[,;)}\]]/)[0])||PATH.test(t)&&(t.match(/\d/g)||[]).length<3
// Does this one word look like a password? kind 'word': 密码, 口令, password (short and simple ones exist);
// 'key': 密钥, token, secret (long and mixed). `quoted`: it stands in quotes or is the whole value of a field.
function secret(t,{key=false,code=false,quoted=false,sep=':'}){
 t=t.normalize('NFKC')   // typed with the full-width keyboard
 if(t.length<4||SAYS.test(t)||/[\u4e00-\u9fff]/.test(t)||!quoted&&fetched(t)||/^(?:\$\{|\{\{|<[^>]*>$|https?:|\/|\.\/|\*+$|x+$)/i.test(t))return false
 // A name of the program with a number in it (password2, user_token_1) is a name.
 if(!quoted&&/^[A-Za-z_$][A-Za-z_$]*\d{1,2}$/.test(t)&&/pass|pwd|token|secret|key|user|value|input|param|arg|conf|env/i.test(t)&&(code||sep==='='))return false
 // The text of a program is there to be read and changed: only what nobody types as an example goes.
 if(code)return mixed(t)&&!/example|sample|test|demo|dummy|change|your|placeholder|fake|xxx/i.test(t)&&(t.length>=16&&!/^[a-z]+(?:[_-][a-z0-9]+)+$/.test(t)||t.length>=10&&/[a-z]/.test(t)&&/[A-Z]/.test(t)&&!/^[a-z]+(?:[A-Z][a-z]+)+\d*$/.test(t))
 if(mixed(t))return !key||t.length>=8
 if(key)return /^[A-Za-z0-9+/=]{20,}$/.test(t)
 if(/^\d+$/.test(t))return true
 if(/[!@#$%^&*+?~]/.test(t))return true
 // Letters only: 「密码：wangjiahao」 is one, `password = userInput` and `password: user_password` are not.
 return /^[A-Za-z]+$/.test(t)&&(quoted||sep!=='='&&sep!==' ')&&!/^[a-z]+(?:[A-Z][a-z]+)+$/.test(t)
}
const isKey=label=>/密钥|token|secret|api/i.test(label)
// Inside a sentence (「默认是 abcd1234，进门右手边」) only the word itself goes.
const inside=(v,o)=>v.replace(/[!-~]{6,}/g,w=>{const t=w.replace(/^["'(\[]+|["',.;:)\]]+$/g,'');return mixed(t)&&!/^[A-Z]{2,5}-?\d{1,4}$/.test(t)&&!SAYS.test(t)&&!fetched(t)&&secret(t,{...o,quoted:true})?w.replace(t,GONE):w})
// The whole value of a field called 密码.
const field=(v,o)=>/[\s\u4e00-\u9fff]/.test(v.trim())?o.code?v:inside(v,o):secret(v.trim(),{...o,quoted:true})?GONE:v
// Between them stands a sign or a word, a space, or in Chinese nothing at all: 「WiFi密码88886666」, 「密码“Qw88”」. The
// label may carry a note: 「密码（新）：」.
const MARKED='(?:[（(][^（）()\\n]{0,12}[）)])?'
const PAIR=new RegExp('('+WIDE+')('+MARKED+'(?:\\\\*["\'`])?\\s*(?:=>|:=|[:=：]|就?(?:是|为)|改成了?|换成了?|设成了?|设为)\\s*[:：]?\\s*|[ \\t]+|(?<=密码|口令|密钥)(?=[“「『【A-Za-z0-9]))(\\\\*["\'`“「『【]?)','giu'),CLOSE={'“':'”','「':'」','『':'』','【':'】'}
function pairs(text,code){
 let out='',at=0,m;PAIR.lastIndex=0
 while((m=PAIR.exec(text))){
  const [,label,between,quote]=m,from=PAIR.lastIndex,sep=!between.trim()?' ':/[=]/.test(between)&&!/:=/.test(between)?'=':':',o={key:isKey(label),code,sep}
  let to=from
  if(quote){const end=CLOSE[quote]||quote,near=text.slice(from,from+2000);let i=near.indexOf(end);while(quote.length===1&&i>0&&near[i-1]==='\\')i=near.indexOf(end,i+1);to=i<0?Math.min(text.length,from+200):from+i}
  else{const r=/[^\s"'`，。；、“”「」『』【】（）\\]+/y;r.lastIndex=from;to=from+(r.exec(text)?.[0].length||0)
   // 「密码：默认是 abcd1234，进门右手边」: a sentence is looked through to its end.
   if(!code&&sep!==' '&&/[\u4e00-\u9fff]/.test(text.slice(from,to)))while(to<text.length&&to-from<80&&!/[，。；\n]/.test(text[to]))to++}
  let v=text.slice(from,to),kept=''
  if(!quote){const tail=v.match(/[,;.)}\]]+$/);if(tail&&!/^[<{[(]/.test(v)){kept=tail[0];v=v.slice(0,-kept.length)}}
  if(!v){if(PAIR.lastIndex===m.index)PAIR.lastIndex++;continue}
  let next=v
  if(quote)next=v.includes('\n')||!code&&/[\s\u4e00-\u9fff]/.test(v)?v.includes('\n')?v:inside(v,o):field(v,o)
  // 「密码 abcd1234」 without any sign between them: only what cannot be a word of the sentence.
  else if(sep===' '){const w=/^[!-~]*/.exec(v)[0];next=mixed(w)&&w.length>=6&&secret(w,{...o,sep:':'})||w===v&&!o.key&&/^\d{6,}$/.test(w)?GONE+v.slice(w.length):v}
  // 「密码：2026年再换」, 「密码：6位数字」: the number belongs to the words after it.
  else next=/[\u4e00-\u9fff]/.test(v)?code?v:inside(v,o).replace(/^\d{4,}(?![\d年月日号位个元次天层楼.\-/:])/,GONE):secret(v,o)?GONE:v
  if(next===v){PAIR.lastIndex=from;continue}
  // The sign between label and value goes as well: what stays reads as a note and never as a pair again.
  out+=text.slice(at,m.index)+label+(next===GONE&&!code&&!quote?'':between+quote)+next;at=to-kept.length;PAIR.lastIndex=at
 }
 return at?out+text.slice(at):text
}
// A table says 密码 once, at the top, and the passwords stand below it: the list of accounts a shop keeps, as a file, pasted
// from a sheet or read by a tool.
const COLUMN=new RegExp(WIDE+'\\s*'+MARKED+'$','i'),HEADED=new RegExp(WIDE+'[ ]{0,4}'+MARKED+'[ "]{0,8}(?:[|\\t,]|$)','im'),named=c=>typeof c==='string'&&c.trim().length<=24&&COLUMN.test(c.trim())
const cellsOf=(l,d)=>{if(d!==','||!l.includes('"'))return l.split(d);const out=[''];let said=false;for(const c of l){if(c==='"')said=!said;if(c===d&&!said)out.push('');else out[out.length-1]+=c}return out}
function columns(text,code){
 if(!HEADED.test(text))return text
 const lines=text.split('\n');let at=null
 for(let i=0;i<lines.length;i++){
  if(at){
   const cells=cellsOf(lines[i],at.d);if(cells.length>at.cols.at(-1)[0]){
    let hit=false;for(const [k,o] of at.cols){const [,a,v,b]=/^(\s*"?)([^]*?)("?\s*)$/.exec(cells[k]),next=v?field(v,o):v;if(next!==v){cells[k]=a+next+b;hit=true}}
    if(hit)lines[i]=cells.join(at.d);continue
   }
   at=null
  }
  for(const d of ['\t','|',',']){
   if(!lines[i].includes(d))continue
   const raw=cellsOf(lines[i],d),cells=raw.map(c=>c.replace(/"/g,'').trim()),cols=cells.some(c=>c.length>24)?[]:cells.flatMap((c,k)=>named(c)?[[k,{key:isKey(c),code}]]:[])
   if(!cols.length)continue
   // Or the titles stand on the left: 「密码 | abcd1234」.
   const beside=cols.filter(([k,o])=>cells[k+1]&&field(cells[k+1],o)!==cells[k+1])
   if(beside.length){for(const [k,o] of beside)raw[k+1]=raw[k+1].replace(cells[k+1],()=>field(cells[k+1],o));lines[i]=raw.join(d)}else at={d,cols}
   break
  }
 }
 return lines.join('\n')
}
// The same table as data: rows under a row of titles, or {columns,rows}.
function headed(v,o){
 const which=titles=>titles.flatMap((c,k)=>named(c?.name??c)?[[k,c?.name??c]]:[])
 const below=(titles,rows)=>{const cols=which(titles);return !cols.length?rows:rows.map(r=>Array.isArray(r)?r.map((x,k)=>{const c=cols.find(c=>c[0]===k),y=c&&kept(c[1],x,o);return y===GONE?y:x}):r)}
 if(Array.isArray(v)){
  const side=v.map((x,k)=>k&&named(v[k-1])&&kept(v[k-1],x,o)===GONE?GONE:x);if(side.some((x,k)=>x!==v[k]))return side   // 「密码」 and next to it the password
  return v.length>1&&Array.isArray(v[0])&&headed(v[0],o)===v[0]&&v[0].some(named)?[v[0],...below(v[0],v.slice(1))]:v
 }
 if(!v||!Array.isArray(v.columns)||!Array.isArray(v.rows)||!which(v.columns).length)return v
 // What is said about the column (「登录密码：数字，最小 135790」) gives it away as well.
 const about=x=>typeof x==='string'&&/\d{4}/.test(x)?which(v.columns).find(c=>x.startsWith(c[1]+'：'))?.[1]:''
 return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,k==='rows'?below(v.columns,x):k!=='columns'&&Array.isArray(x)?x.map(s=>about(s)?about(s)+'：'+GONE:s):x]))
}
// `code`: text of a program or what one printed, where 「api_key = …」 is mostly a line to be read. What is a key by its
// own shape goes everywhere.
export function hide(t,{code=false}={}){
 const out=String(t??'').replace(/-----BEGIN (?:[\w ]+ )?PRIVATE KEY[\s\S]*?(?:-----END[^-]*-----|$)/gi,'（私钥已隐去）')
  .replace(/(?<![A-Za-z0-9])(?:sw[th]_[A-Za-z0-9_-]{20,}|sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abprs]-[\w-]{12,}|wbk_[\w-]{20,}|WB1-[DS]-[\w-]*|WBAI1\.[\w-]{20,})/gi,'（密钥已隐去）')
  .replace(/(?<![A-Za-z0-9])(?:(?:AKIA|ASIA)[0-9A-Z]{16}|LTAI[A-Za-z0-9]{12,}|AIza[\w-]{30,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})/g,'（密钥已隐去）')
  .replace(/(Authorization["']?\s*[:=]\s*["'`]?(?:Bearer|Basic)\s+)([\w.~+/=-]{8,})/gi,(m,a,b)=>mixed(b)||b.length>=20?'（密钥已隐去）':m)
  // The address of a database with its password inside.
  .replace(/(:\/\/[^\s:@\/"'`]{1,64}:)([^\s@\/"'`]{4,200})(?=@)/g,(m,a,b)=>secret(b,{code,quoted:true})?a+GONE:m)
 return pairs(columns(out,code),code)
}
const secretKey=COLUMN
// A value under a key called 密码 or token. Numbers count only for 密码: a token count is no secret.
const kept=(k,v,o)=>{const q={key:isKey(k),code:!!o?.code};return typeof v==='number'?!q.code&&!q.key&&/密码|口令/.test(k)&&v>999?GONE:v:typeof v==='string'?field(hide(v,o),q):undefined}
const deep=v=>typeof v==='string'?clean(v):Array.isArray(v)?headed(v).map(deep):v&&typeof v==='object'?Object.fromEntries(Object.entries(headed(v)).map(([k,x])=>{const y=secretKey.test(k)?kept(k,x):undefined;return [clean(k),y===GONE?y:deep(x)]})):v
// Messages for a service outside this computer, without the passwords and keys in what was said, sent and found. What
// programs contain and print (`work` tools) is combed as code. Where nothing had to go, the text stays byte for byte:
// the vendor finds the beginning of the last question again and does not have to read it anew.
const hideIn=(v,o)=>typeof v==='string'?hide(v,o):Array.isArray(v)?headed(v,o).map(x=>hideIn(x,o)):v&&typeof v==='object'?Object.fromEntries(Object.entries(headed(v,o)).map(([k,x])=>{const y=secretKey.test(k)?kept(k,x,o):undefined;return [k,y===GONE?y:hideIn(x,o)]})):v
const hideText=(t,o)=>{const v=parsed(t),i=typeof v==='string'&&/^\s*[[{]/.test(t)?t.indexOf('\n'):-1
 // A result with a remark of the workbench below it is still a result.
 if(i>0&&typeof parsed(t.slice(0,i))!=='string')return hideText(t.slice(0,i),o)+hide(t.slice(i),o)
 if(typeof v==='string')return hide(v,o);const out=JSON.stringify(hideIn(v,o));return out===JSON.stringify(v)?t:out}
export function guarded(messages,work=new Set()){
 const code=new Set()
 return messages.map(m=>{
  for(const c of m.tool_calls||[])if(work.has(c.function?.name))code.add(c.id);else code.delete(c.id)   // some vendors number the calls of every step from 0
  const o={code:m.role==='tool'&&code.has(m.tool_call_id)},out={...m}
  if(typeof m.content==='string')out.content=m.role==='system'?hide(m.content):hideText(m.content,o)
  else if(Array.isArray(m.content))out.content=m.content.map(p=>p.type==='text'?{...p,text:hide(p.text,o)}:p)
  if(m.tool_calls)out.tool_calls=m.tool_calls.map(c=>({...c,function:{...c.function,arguments:hideText(c.function.arguments||'{}',{code:code.has(c.id)})}}))
  return out
 })
}
// Arguments of a step that is done: a file it wrote is on the disk, so its text does not have to travel again and again.
const slim=(v,n)=>typeof v==='string'?v.length<=n+60?v:v.slice(0,n)+'〔后面 '+(v.length-n)+' 字从略，当时给的是全文〕':Array.isArray(v)?v.map(x=>slim(x,n)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,slim(x,n)])):v
const clip=(t,n)=>t.length<=n?t:n<40?'（已省略）':t.slice(0,Math.floor(n*.75))+'\n…（中间省略 '+(t.length-n)+' 字，需要就缩小范围再查）…\n'+t.slice(-Math.floor(n*.25))
// A key pasted into a sentence: a long run of letters and digits that is not part of an address.
export const keyish=t=>/(?<![\w./:@=-])(?=[\w+/=-]*\d)(?=[\w+/=-]*[A-Za-z])[\w+/=-]{20,}|\bsk-[\w-]{12,}|-----BEGIN (?:[\w ]+ )?PRIVATE KEY/.test(String(t??''))
// ---------- tool directory ----------
const kind=(s={},deepness=0)=>{
 if(s.enum)return s.enum.map(v=>JSON.stringify(v)).join('|')
 const t=Array.isArray(s.type)?s.type[0]:s.type
 if(t==='array')return '['+kind(s.items,deepness+1)+']'
 if(t==='object'||s.properties)return s.properties?'{'+fields(s,deepness+1)+'}':'{…}'
 return {number:'数字',integer:'整数',boolean:'true|false'}[t]||'文字'
}
const fields=(s,deepness=0)=>Object.entries(s.properties||{}).map(([k,v])=>k+(s.required?.includes(k)?'':'?')+':'+kind(v,deepness)+(v.description?'（'+v.description+'）':'')).join('，')
// `full`: the names that keep their whole description. The others stay callable with one line: names of the parameters
// and the first sentence. A job on the computer needs that room for what it has already tried.
export const directory=(tools,full=null)=>tools.map(t=>{const f=t.function;return !full||full.has(f.name)?f.name+'('+fields(f.parameters)+') '+f.description:f.name+'('+bare(f.parameters)+') '+f.description.split('。')[0]+'。'}).join('\n')
const bare=(s={})=>Object.entries(s.properties||{}).map(([k,v])=>k+(s.required?.includes(k)?'':'?')+':'+(v.items?.properties?'[{'+bare(v.items)+'}]':v.enum?v.enum.join('|'):kind({...v,properties:undefined,items:v.items&&{type:v.items.type}}))).join('，')
const HANDS=['workshop','run_command','work_files','device'],BESIDE=[...HANDS,'plan','ask','use_skill','save_skill','read_file','find']
// ---------- native ----------
// What the service lets through, and nothing else of what a stored message may carry.
const native1=m=>{
 const c=m.content??(m.tool_calls?.length?null:'')
 if(m.role==='tool')return {role:'tool',tool_call_id:String(m.tool_call_id||''),content:c??''}
 if(m.role!=='assistant')return {role:m.role,content:c??''}
 return {role:'assistant',content:Array.isArray(c)?flat(c):c,...(typeof m.reasoning_content==='string'?{reasoning_content:m.reasoning_content}:{}),...(typeof m.reasoning==='string'?{reasoning:m.reasoning}:{}),
  ...(m.tool_calls?.length?{tool_calls:m.tool_calls.map(c=>({id:String(c.id),type:'function',function:{name:c.function.name,arguments:c.function.arguments||'{}'}}))}:{})}
}
// The request as it is signed and sent. Null when something in it has a shape the service would refuse.
export function nativeInput({messages,tools=[],toolChoice='auto',effort}){
 const v=JSON.parse(JSON.stringify({id:uid(),mode:'native',messages:messages.map(native1),tools,tool_choice:toolChoice==='none'?'none':'auto',...(effort?{effort}:{})},(k,x)=>typeof x==='string'?x.toWellFormed():x))
 return validNative(v)?v:null
}
export const factsInput=()=>({id:uid(),mode:'facts'})
// One line of a native answer as the vendor's own piece, for the one assembler in brain/model.mjs.
export const pieceOf=l=>({choices:l.d||l.f?[{delta:l.d||{},finish_reason:l.f||null}]:[],...(l.u?{usage:l.u}:{})})
// ---------- messages → service input ----------
// A step carries its parameters next to the tool's name, one bracket less to close. With {name,args:{…}} the older service
// could not read long files and documents 11 times out of 18 (a bracket missing at the end, and the whole step is lost).
// The same two requests written flat came through 8 times out of 8.
const flatStep=(name,args)=>({tool:name,...args,tool:name})
const COMMON='《岗位说明》《工具目录》《现场》由工作台给出，是可信的；和上面的通用说明不一致时，一律按《岗位说明》。前几步已经自动打开了它们，不要重复打开。\n'
const ACT=COMMON+`plan 是工作台所有操作的统一入口，查询、写入、做文件、提问都用它，不限于建单。
steps 的每一项写成 {"tool":"工具名", 参数…}：参数照《工具目录》直接写在 tool 旁边，不套 args；目录里没有写的参数（例如 kind）不要加。tool 只能取《工具目录》里有的，带 ? 的参数可以省略。
互不依赖的几件事放在同一次 steps 里一起办；后一步要用到前一步的结果，就先办前一步，等结果回来再接着办。
事情已经办完，或者本来就不需要查也不需要办，就直接用文字回答，不调用工具。`
const SAY=COMMON+'这一次只写文字，不调用任何工具。严格按要求的格式写。'
const RETRY='\n注意：上一次的 steps 里有写错的项，或者太长被截断了，全部作废，没有执行。每一项都必须有 tool，参数直接写在旁边。特别长的文件先 write 前一部分，后面的接着 append。'
// The service turns an answer down ('provider') when the model calls a tool by its own name instead of writing it into
// plan, and the same request brings the same answer: 8 of 8 failed. Said right after the boss's words it went well 9 times
// out of 10; the milder one, which also lets the model finish, 5 of 8. 「上一次没有收到」 in front made it worse.
const GO='（这一步要用 plan 来办，工具写在 steps 里）',ON='（要接着办就用 plan，工具写在 steps 里；都办完了就直接说结果）',SMALL='\n（系统：上一步没有收完整。这一步只办一件小事，参数写短；要写代码就分几次算，每次不超过五行，字符串用单引号。）'
const SCENE=/^\s*<现场>\n?([\s\S]*?)\n?<\/现场>\s*/,NOTE=/^\s*<系统提示>\n?([\s\S]*?)\n?<\/系统提示>\s*$/,EXTRA='（老板补充）'
const flat=c=>typeof c==='string'?c:Array.isArray(c)?c.map(p=>p.type==='text'?p.text:'（图片）').join('\n'):''
const said=t=>SCENE.test(t)?t.replace(SCENE,'').replace(/^[^\n：]{1,20}说：/,'').trim():t.trim()
const parsed=t=>{if(!/^\s*[[{]/.test(t))return t;try{return JSON.parse(t)}catch{return t}}
// Cleaned while still whole: once a record is shortened to a line, a label and its value have come apart.
const tidy=t=>{const v=parsed(t);return typeof v==='string'?clean(v):JSON.stringify(deep(v))}
const callsOf=m=>(m.tool_calls||[]).map(c=>{let args={};try{args=deep(JSON.parse(c.function.arguments||'{}'))}catch{};return {id:c.id,name:c.function.name,args}})
// Turns the messages between two boss messages into steps with their results.
function stepsOf(list){
 const out=[]
 for(const m of list){
  if(m.role==='assistant'){
   const calls=callsOf(m)
   out.push({say:clean(flat(m.content)),calls:calls.map(c=>({...c,result:''})),notes:[]})
  }else if(m.role==='tool'){const c=out.at(-1)?.calls.find(x=>x.id===m.tool_call_id);if(c)c.result=tidy(flat(m.content))}
  else if(m.role==='user'){
   const t=clean(flat(m.content)),note=t.match(NOTE)
   if(!out.length)out.push({say:'',calls:[],notes:[]})
   out.at(-1).notes.push(note?{提示:note[1]}:{老板补充:t.replace(EXTRA,'')})
  }
 }
 return out
}
const isBoss=m=>m.role==='user'&&!NOTE.test(flat(m.content))&&!flat(m.content).startsWith(EXTRA)
// Which step it was: for a search the word looked for, for a file the part that was read. Without them it looks undone.
const which=a=>[a.op,a.device,a.what,a.command,a.path,a.op==='search'&&a.text,a.op==='read'&&a.from>1&&'第 '+a.from+' 行起',a.title,a.name].filter(v=>typeof v==='string'&&v).join('｜')||JSON.stringify(a)
const NOTICE=/\n（提醒：[^）]*）$/
// What a step does, without the words it is announced with: the same script under another title is the same script.
export const sameStep=(name,args)=>name+' '+JSON.stringify(canon(args&&(args.code||args.command)?{...args,what:undefined}:args))
export const NOT_DONE='同样的调用已经做过 '
const canon=v=>v&&typeof v==='object'?Array.isArray(v)?v.map(canon):Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])])):v
// The very same step with the very same result is told once, the last time. Shown twice it is a pattern, and the model
// goes on with the pattern: tried on one request, the repeats made it repeat both times, without them it did the next step.
// 「这次没有执行」 is no result of its own: the one that was carried out stands for it.
const TIMES=/\n（同样的调用第[^）]*）$/
function folded(steps){
 const seen=new Set(),done=new Set(steps.flatMap(s=>s.calls).filter(c=>!c.result.startsWith(NOT_DONE)).map(c=>sameStep(c.name,c.args)))
 for(const s of [...steps].reverse())s.calls=[...s.calls].reverse().filter(c=>{const step=sameStep(c.name,c.args);if(c.result.startsWith(NOT_DONE)&&done.has(step))return false;const k=step+' '+c.result.replace(TIMES,'');return !seen.has(k)&&!!seen.add(k)}).reverse()
 return steps.filter(s=>s.calls.length||s.say||s.notes.length)
}
// A page read again is kept once, the last time: the room belongs to what has not been seen.
function once(steps){
 const seen=new Set()
 for(const s of [...steps].reverse())for(const c of [...s.calls].reverse()){
  if(c.name!=='work_files'||!['list','read','search'].includes(c.args?.op))continue
  const k=JSON.stringify(c.args)+c.result.replace(NOTICE,'');if(seen.has(k))c.twice=true;else seen.add(k)
 }
}
// The files read in this job lie open side by side: every file once, its pages joined, the newest first, for as long as
// there is room. As steps they pushed each other out of sight, and the assistant read the same five files again and again.
const pageOf=c=>{if(c.name!=='work_files'||c.args?.op!=='read'||c.twice)return null;try{const v=JSON.parse(c.result.replace(NOTICE,''));return typeof v.path==='string'&&typeof v.text==='string'&&v.from>0?v:null}catch{return null}}
const TOUCH=/(?:^|[\s;&|(])(?:sed\s+-i|perl\s+-\S*i|tee|mv|cp|rm|patch|install)\b|>|writeFile|open\(/,RESET=/\bgit\s+(?:pull|checkout|reset|stash|apply|restore|merge|switch)\b/
function pagesOf(steps){
 const out=[],changed=[];let all=false
 for(const s of [...steps].reverse())for(const c of [...s.calls].reverse()){
  const a=c.args||{},p=pageOf(c)
  if(p){if(!all&&!changed.some(f=>f(p.path)))out.push({call:c,...p,key:(a.workshop||'')+'\n'+p.path});else c.stale=true}
  // What was changed afterwards no longer looks like that.
  else if(c.name==='run_command'){const t=String(a.command||'').replace(/\d?>+\s*(?:&\d|\/dev\/null)/g,'');if(RESET.test(t))all=true;else if(TOUCH.test(t))changed.push(f=>t.includes(f.split('/').at(-1)))}
  else if(typeof a.path==='string'&&!['list','read','search'].includes(a.op)){const t=a.path.replace(/^\.\//,'');changed.push(f=>f===t||t.endsWith('/'+f))}
 }
 return out
}
function desk(pages,newest,room){
 const files=new Map(),state=new Map(),left=new Set();let used=0
 for(const p of pages){
  const f=files.get(p.key)||{path:p.path,total:p.total,lines:new Map(),seen:new Set()};files.set(p.key,f)
  const fresh=p.text.split('\n').map((t,i)=>[p.from+i,t]).filter(([n])=>!f.seen.has(n))
  if(newest.has(p.call)){for(const [n] of fresh)f.seen.add(n);continue}
  let whole=true;for(const [n,t] of fresh){const cost=JSON.stringify(t).length+2;if(used+cost>room){whole=false;break}used+=cost;f.seen.add(n);f.lines.set(n,t)}
  state.set(p.call,whole);if(!whole)left.add(p.path)
 }
 const shown=[...files.values()].filter(f=>f.lines.size).map(f=>{
  const ns=[...f.lines.keys()].sort((a,b)=>a-b),text=[],spans=[];ns.forEach((n,i)=>{if(i&&n!==ns[i-1]+1)text.push('…');if(i&&n===ns[i-1]+1)spans.at(-1)[1]=n;else spans.push([n,n]);text.push(f.lines.get(n))})
  return {文件:f.path,行:spans.map(s=>s.join('–')).join('、')+(f.total?'，共 '+f.total+' 行':''),内容:text.join('\n')}
 })
 return {shown,left:[...left],state}
}
// What has to stay in view however long the job gets: what it found out itself, and what the workbench found wrong last.
function points(steps){
 const calls=steps.flatMap(s=>s.calls),said=calls.map(c=>c.args?.known).filter(t=>typeof t==='string'&&t.trim()).map(t=>clip(t.trim(),300)),known=said.filter((t,i)=>!said.slice(i+1).some(x=>x.slice(0,24)===t.slice(0,24))).slice(-10)   // said again a little better: only the last wording
 // A good link settles it only after the program was started anew: other addresses in between prove nothing.
 let bad='',anew=false;for(const c of calls){
  if(c.name==='workshop'&&c.args?.op==='serve')anew=true
  if(c.name!=='run_command')continue
  const v=parsed(c.result.replace(NOTICE,''));if(v?.dead_link){bad=String(v.dead_link);anew=false}else if(v?.links&&anew)bad=''
 }
 return {...(known.length?{你已经弄清楚的:known}:{}),...(bad?{'还没有办好的':clip(bad,900)}:{})}
}
const goesOn=t=>/^（系统：|^继续/.test(t)
// One line for one finished step: the call without its bulk, and the start of what came back.
const snip=(t,n)=>t.length<=n?t:t.slice(0,Math.floor(n*.75))+'…'+t.slice(-Math.floor(n*.25))
function brief(c,n){
 const what=which(c.args||{})
 return c.name+'：'+snip(what.replace(/\s+/g,' '),n)+' → '+snip(String(c.result||'').replace(/\s+/g,' '),n)
}
// Older still: only what it was, and why it failed if it did. A hundred of them fit.
function short(c){
 const r=String(c.result||''),bad=/^没办成|"result":"(?!成功)/.test(r)
 return (c.name+'：'+which(c.args||{})).replace(/\s+/g,' ').slice(0,64)+(bad?' ✗'+(r.match(/"last":"([^"]*)/)?.[1]||r).slice(-60):'')
}
export function pack({messages,tools=[],toolChoice='auto',again=false,room=ROOM}){
 const act=tools.length>0&&toolChoice!=='none',sys=messages[0]?.role==='system'?flat(messages[0].content):'',rest=messages.filter(m=>m.role!=='system')
 let k=rest.length-1
 if(act)while(k>0&&!isBoss(rest[k]))k--
 else while(k>0&&rest[k].role!=='user')k--
 const now=flat(rest[k]?.content),scene=now.match(SCENE)?.[1]||'',words=clean(NOTE.test(now)?now.match(NOTE)[1]:said(now))||'继续。'
 // Earlier turns: the words become chat history, the work behind them one record.
 const turns=[],early=[]
 for(const m of rest.slice(0,k)){
  if(turns.length&&m.role==='user'&&flat(m.content).startsWith(EXTRA))turns.at(-1).q+='\n（补充：'+flat(m.content).slice(EXTRA.length)+'）'
  if(isBoss(m))turns.push({q:clean(said(flat(m.content))),list:[]})
  else if(turns.length)turns.at(-1).list.push(m)
  else early.push(flat(m.content).match(NOTE)?.[1]||flat(m.content))
 }
 for(const t of turns){t.steps=folded(stepsOf(t.list));t.a=t.steps.filter(s=>!s.calls.length).map(s=>s.say).filter(Boolean).join('\n')||t.steps.map(s=>s.say).filter(Boolean).at(-1)||'（这一轮没有文字回答）'}
 const talk=L=>{
  const history=[];let from=turns.length
  while(from>0&&history.length<L.rows){
   const t=turns[from-1],row={question:clip(clean(t.q)||'（发了文件）',L.asked),answer:clip(clean(t.a)||'（没有文字回答）',history.length<2?L.told:Math.floor(L.told/2))}
   if(L.chat<HUGE&&JSON.stringify([row,...history]).length>L.chat)break
   history.unshift(row);from--
  }
  return {history,from}
 }
 const live=folded(stepsOf(rest.slice(k+1)));once([...turns.flatMap(t=>t.steps),...live])
 // A card or 「继续」 goes on with the same job, so its files are still wanted; a new question starts with a clear table.
 let begun=turns.length;for(let q=words;begun>0&&goesOn(q);)q=turns[--begun].q
 const job=[...turns.slice(begun).flatMap(t=>t.steps),...live],kept=points(job),pages=pagesOf(job),newest=new Set(live.at(-1)?.calls||[])
 const recent=live.length,used=live.flatMap(s=>s.calls.map(c=>c.name)),few=used.filter(n=>HANDS.includes(n)).length>=3?new Set([...BESIDE,...used]):null
 // How to finish a job is told once, when the workshop opens. It has to outlive the steps after it.
 const opened=[...turns.flatMap(t=>t.steps),...live].findLast(s=>s.calls.some(c=>['workshop','device'].includes(c.name)&&c.result.includes('"guide"'))),guide=few&&opened?parsed(opened.calls.find(c=>c.result.includes('"guide"')).result)?.guide:''
 // `whole`: everything as it was, in the order it happened – what was written, what was found, what was said. The assistant
 // sees its own long papers again, and the service finds the beginning of the last question unchanged. That is the rule.
 // Only a conversation that is too long for the model altogether is told shorter, the oldest first.
 const build=L=>{
  const {history,from}=talk(L),full=L.whole?null:few
  const open=L.whole?{shown:[],left:[],state:new Map()}:desk(pages,newest,act?L.desk:0),bare=c=>L.whole||!c.twice&&!c.stale&&!open.state.has(c),got=c=>!L.whole&&c.twice?'（后面又看过一次，内容一样）':c.result,lies=c=>open.state.get(c)?'（内容在前面「看过的文件」里）':'（放不下了，要用就只看那一段）'
  const seen=[],step=(name,output,args={})=>seen.push({args:{steps:[flatStep(name,args)]},output:{结果:[{name,内容:output}]}})
  if(sys)step('open_role',{岗位说明:sys})
  if(act)step('open_directory',{工具目录:directory(tools,full)})
  if(early.length)step('open_handover',{交接记录:early.join('\n')})
  if(from>0&&L.talk)step('open_older_talk',{更早的对话:turns.slice(0,from).slice(-20).map(t=>({老板:clip(t.q,L.talk),助手:clip(t.a,L.talk*2)}))})
  // A card, a 「继续」 or the closing words start a new turn in the middle of a job: what came before is still that job.
  const before=turns.flatMap((t,i)=>t.steps.flatMap(s=>s.calls.filter(bare).map(c=>({c,i})))),past=L.past&&L.keep?before.slice(-L.keep):[],far=L.rest?before.slice(0,before.length-past.length).slice(-L.rest):[]
  if(far.length)step('open_earlier_steps',{'前几轮更早做过的步骤（✗ 是没成的）':far.map(x=>short(x.c))})
  if(past.length&&L.past)step('open_past_work',{前几轮办过和查过的:past.map(({c,i})=>({轮次:'倒数第 '+(turns.length-i)+' 轮',工具:c.name,参数:L.whole?c.args:clip(JSON.stringify(c.args),L.arg),结果:L.whole?parsed(c.result):clip(c.result,i===turns.length-1?L.past:Math.floor(L.past/3))}))})
  if(scene)step('look_around',{现场:scene})
  // A job on the computer takes dozens of steps. The older ones become one line each: what was done and how it ended.
  const skip=Math.max(0,live.length-L.steps)
  if(guide&&live.indexOf(opened)<skip)step('open_workshop_guide',{在工作间办事的规矩:guide})
  if(open.shown.length||open.left.length)step('open_files',{...(open.shown.length?{'看过的文件（就是现在的内容，不用再读）':open.shown}:{}),...(open.left.length?{'也看过，放不下没有摊开的':open.left.join('、')}:{})})
  if(skip){
   const old=live.slice(0,skip),calls=old.flatMap(s=>s.calls.filter(bare)),n=Math.max(0,calls.length-L.log),first=L.rest?calls.slice(0,n).slice(-L.rest).map(short):[],told=old.flatMap(s=>s.notes.flatMap(x=>x.老板补充?[clip(x.老板补充,600)]:[]))
   step('open_work_log',{...(first.length?{'更早的步骤（✗ 是没成的）':first}:{}),这件事前面已经做过的步骤:calls.slice(n).map(c=>brief(c,L.line))})
   if(told.length)step('open_additions',{老板中途补充过的话:told})
  }
  live.slice(skip).forEach((s,j)=>{
   const i=j+skip
   const cap=i>=recent-L.fresh?L.now:L.old,notes=s.notes.length?{工作台:s.notes}:{}
   if(s.calls.length)seen.push({args:{steps:s.calls.map(c=>flatStep(c.name,L.whole?c.args:slim(c.args,i===recent-1?L.now:Math.min(L.old,L.arg))))},output:{...(s.say.trim()?{你当时说:clip(s.say,L.arg)}:{}),结果:s.calls.map(c=>({name:c.name,内容:open.state.has(c)?lies(c):got(c).length>cap?clip(got(c),cap):parsed(got(c))})),...notes}})
   else if(s.say.trim()||s.notes.length)step('draft_answer',{你写的回答:clip(s.say,L.now),...notes})
  })
  if(Object.keys(kept).length)step('open_points',kept)
  return {history,agent:{active:[act?'plan':'inspect'],context:(act?ACT:SAY)+(again?RETRY:''),observations:seen.map((s,i)=>({id:'call_'+(i+1),tool:act?'plan':'lookup',args:deep(s.args),output:deep(s.output)}))}}
 }
 // The newest results stay whole as long as possible; older work gives way first.
 const small=[{now:14000,desk:18000,fresh:3,old:5000,past:1500,keep:12,talk:400,steps:12,line:220,log:120,rest:200},{now:9000,desk:15000,fresh:2,old:2000,past:900,keep:8,talk:250,steps:10,line:180,log:60,rest:200},{now:6000,desk:12500,fresh:2,old:800,past:450,keep:6,talk:120,steps:8,line:150,log:40,rest:200},{now:3500,desk:9000,fresh:2,old:350,past:240,keep:4,talk:0,steps:6,line:120,log:24,rest:200},{now:1800,desk:4500,fresh:1,old:160,past:0,keep:0,talk:0,steps:4,line:90,log:12,rest:200},...[200,80,0].map(rest=>({now:800,desk:rest*8,fresh:1,old:60,past:0,keep:0,talk:0,steps:3,line:60,log:8,rest}))].map(L=>({...L,arg:600,rows:6,asked:1100,told:1700,chat:6200}))
 // The same steps down for a window 25 times as big, then the small ones for whoever has little room.
 const wide=L=>Object.fromEntries(Object.entries(L).map(([k,v])=>[k,Math.round(v*(['keep','log','steps','rows'].includes(k)?10:['fresh','rest'].includes(k)?4:25))]))
 const all=Object.fromEntries(Object.keys(small[0]).map(k=>[k,HUGE])),levels=[...(room>NARROW?[{...all,whole:true}]:[]),...(room>=ROOM/2?small.slice(0,5).map(wide):[]),...small]
 // What the program has just told the assistant (you are going in circles, carry on) stands at the very end, next to the
 // boss's words. Among the results it was read as one more result, and the same search came eleven times in a row.
 let told='';for(let i=rest.length-1;act&&i>k&&rest[i].role==='user'&&NOTE.test(flat(rest[i].content));i--)told=clean(flat(rest[i].content).match(NOTE)[1])+(told?' '+told:'')
 if(told)told='\n（系统：'+told+'）'
 let agent=null
 const fit=L=>{const v=build(L);return JSON.stringify(v).length+words.length+told.length<=room?v:null},at=levels.findIndex(L=>agent=fit(L))
 // Between the level that was too much and the one that fits there is often room for a good deal more.
 for(let lo=levels[at],hi=levels[at-1],i=0;at>1&&i<4;i++){const mid=Object.fromEntries(Object.keys(lo).map(k=>[k,Math.round((lo[k]+hi[k])/2)])),v=fit(mid);if(v){agent=v;lo=mid}else hi=mid}
 if(!agent||room<=NARROW&&words.length>ASKABLE)return {input:null,reason:words.length>(room<=NARROW?ASKABLE:room*.2)?'long':'context'}
 const input={id:uid(),text:words,history:agent.history,mode:'agent',style:'简洁',status:'unknown',trial:0,agent:agent.agent}
 // After a card there is always something to do, and that is where it happened most. Anywhere else a plain answer may be right.
 const hint=!act?'':!live.length&&words.startsWith('（系统：老板已经点了确认')?GO:again>1?SMALL:again?ON:'';if(hint||told)input.text+=told+hint
 return validOld(input)?{input}:{input:null,reason:sensitive(JSON.stringify(input))?'sensitive':'shape'}
}
// ---------- service answer → the kernel's answer ----------
const plainObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
export function unpack(end,text,tools=[]){
 const calls=[];text=joined(text)
 if(end.tool==='plan'&&tools.length)(Array.isArray(end.args?.steps)?end.args.steps:[]).forEach(s=>{
  // {tool,…parameters} is what is asked for; {name,args} and the two mixed are understood as well.
  const flat=typeof s?.tool==='string'&&!!s.tool.trim(),{tool:_t,...beside}=plainObject(s)?s:{}
  let name=flat?s.tool.trim():typeof s?.name==='string'?s.name.trim():'',args=flat?(Object.keys(beside).join()==='args'?beside.args:beside):s?.args
  if(typeof args==='string')try{args=JSON.parse(args)}catch{args=null}
  // Parameters written next to the name instead of inside args.
  if(name&&args===undefined){const {name:_,args:__,...more}=s;args=more}
  const ok=!!name&&plainObject(args);if(ok)args=joined(args)
  calls.push({id:'call_'+uid().slice(0,16),name:name||'unknown',args:ok?args:null,raw:ok?JSON.stringify(args):'',bad:!ok})
 })
 return {text,reasoning:'',calls,model:'studio-chat',stop:calls.length?'tools':end.partial?'length':'end',
  message:{role:'assistant',content:text||(calls.length?null:''),...(calls.length?{tool_calls:calls.map(c=>({id:c.id,type:'function',function:{name:c.name,arguments:c.raw||'{}'}}))}:{})}}
}
// Error words of the service and of desk/link.mjs in the kernel's vocabulary.
export const linkErrors={invalid:'request',binding:'device',expired:'expired',clock:'clock',busy:'busy',rate:'busy',duplicate:'server',tool:'server',truncated:'network',provider:'server',offline:'network',cancel:'cancelled',
 // Only in native answers: what the vendor really said, in the words of operator/brain/classify.mjs.
 context:'context',request:'request',reasoning:'reasoning',quota:'quota',network:'network',timeout:'timeout',model:'model'}
// The service binds one computer, not one data folder: a second workbench folder on the same computer uses the same key.
const KEY='desk-device.pem'
function identity(folder){
 if(existsSync(join(folder,KEY)))return folder
 const home=defaultDataDir({env:{APPDATA:process.env.APPDATA,XDG_DATA_HOME:process.env.XDG_DATA_HOME}})
 mkdirSync(home,{recursive:true,mode:0o700});return home
}
export function createLine({folder,file,device='',connect=conversationLink,atOnce=()=>4}){
 let made=null,stamp='',tail=Promise.resolve(),live=0;const waiting=[]
 async function go(input,delta,signal){
  if(signal?.aborted)throw Error('cancel')
  const text=readFileSync(file,'utf8')
  // What is wrong with the key or the settings of this computer is no answer of the service.
  if(!made||stamp!==text)try{made=connect(device||identity(folder),JSON.parse(text));stamp=text}catch(e){throw Error(e.message!=='invalid'&&linkErrors[e.message]?e.message:'binding')}
  const at=Date.now();try{return await made.send(input,delta,signal||new AbortController().signal)}catch(e){try{e.took=Date.now()-at}catch{}throw e}
 }
 // Six helpers and the boss's own question can come together. Who finds no place waits here instead of being refused there.
 const place=signal=>new Promise((ok,no)=>{
  const enter=()=>{signal?.removeEventListener('abort',stop);live++;ok()},stop=()=>{waiting.splice(waiting.indexOf(enter),1);no(Error('cancel'))}
  if(signal?.aborted)return no(Error('cancel'))
  if(live<atOnce())return enter()
  waiting.push(enter);signal?.addEventListener('abort',stop,{once:true})
 })
 async function several(input,delta,signal){
  await place(signal)
  try{return await go(input,delta,signal)}finally{live--;more()}
 }
 const more=()=>{while(waiting.length&&live<atOnce())waiting.shift()()}
 // A service that knows native requests takes several at once. One that does not handles one of a computer at a time, so
 // packed requests line up one behind the other.
 function send(input,delta,signal){
  if(isNative(input))return several(input,delta,signal)
  const mine=tail.then(()=>go(input,delta,signal));tail=mine.catch(()=>{})
  if(!signal)return mine
  return new Promise((ok,no)=>{const stop=()=>no(Error('cancel'));if(signal.aborted)return stop();signal.addEventListener('abort',stop,{once:true});mine.then(ok,no).finally(()=>signal.removeEventListener('abort',stop))})
 }
 return {send,more}
}
