// Everything the assistant keeps in the workbench database: conversations, the exact messages sent to the model,
// confirmation cards, documents it made, files the boss sent, what it learned, and daily usage.
import {searchTerms,searchPieces} from '../ui-core.mjs'
import {ensure,today} from '../domain.mjs'
import {randomUUID} from 'node:crypto'
export const ID=/^[A-Za-z0-9_-]{8,64}$/
const J=JSON.stringify,P=(v,d)=>{try{return JSON.parse(v)??d}catch{return d}}
const iso=ms=>ms?new Date(ms).toISOString():''
// What the model hears about when something was: the day on this computer. In UTC the early morning is still yesterday.
const local=ms=>{const d=new Date(ms);return today(d)+'T'+d.toTimeString().slice(0,8)}
export const newId=p=>p+randomUUID().replace(/-/g,'').slice(0,20)
export const TABLES=[
 {name:'brain_threads',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_threads(id TEXT PRIMARY KEY,space TEXT NOT NULL,title TEXT NOT NULL DEFAULT '',named INTEGER NOT NULL DEFAULT 0,pinned INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,updated INTEGER NOT NULL,via TEXT NOT NULL DEFAULT '',summary TEXT NOT NULL DEFAULT '',upto INTEGER NOT NULL DEFAULT 0,shown TEXT NOT NULL DEFAULT '{}',pending TEXT NOT NULL DEFAULT '[]')",after:['CREATE INDEX IF NOT EXISTS brain_threads_space ON brain_threads(space,updated)']},
 {name:'brain_turns',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_turns(id TEXT PRIMARY KEY,thread TEXT NOT NULL,space TEXT NOT NULL,at INTEGER NOT NULL,ended INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,via TEXT NOT NULL DEFAULT '',user TEXT NOT NULL,items TEXT NOT NULL DEFAULT '[]',error TEXT NOT NULL DEFAULT '',usage TEXT NOT NULL DEFAULT '{}',learned TEXT NOT NULL DEFAULT '[]',feedback TEXT NOT NULL DEFAULT '')",after:['CREATE INDEX IF NOT EXISTS brain_turns_thread ON brain_turns(thread,at)','CREATE INDEX IF NOT EXISTS brain_turns_space ON brain_turns(space,at)']},
 {name:'brain_messages',kind:'content',sql:'CREATE TABLE IF NOT EXISTS brain_messages(seq INTEGER PRIMARY KEY AUTOINCREMENT,thread TEXT NOT NULL,space TEXT NOT NULL,turn TEXT NOT NULL,at INTEGER NOT NULL,data TEXT NOT NULL)',after:['CREATE INDEX IF NOT EXISTS brain_messages_thread ON brain_messages(thread,seq)']},
 {name:'brain_approvals',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_approvals(id TEXT PRIMARY KEY,space TEXT NOT NULL,thread TEXT NOT NULL,turn TEXT NOT NULL,name TEXT NOT NULL,args TEXT NOT NULL,title TEXT NOT NULL,lines TEXT NOT NULL,guard TEXT NOT NULL DEFAULT '',extra TEXT NOT NULL DEFAULT '{}',status TEXT NOT NULL,result TEXT NOT NULL DEFAULT '',at INTEGER NOT NULL,decided INTEGER NOT NULL DEFAULT 0)",after:['CREATE INDEX IF NOT EXISTS brain_approvals_thread ON brain_approvals(thread,status)']},
 {name:'brain_artifacts',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_artifacts(id TEXT PRIMARY KEY,space TEXT NOT NULL,thread TEXT NOT NULL,turn TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,dest TEXT NOT NULL DEFAULT '',data TEXT NOT NULL,at INTEGER NOT NULL)",after:['CREATE INDEX IF NOT EXISTS brain_artifacts_thread ON brain_artifacts(thread)']},
 {name:'brain_files',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_files(id TEXT PRIMARY KEY,space TEXT NOT NULL,thread TEXT NOT NULL DEFAULT '',name TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL,text TEXT NOT NULL,sheets TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',bytes BLOB,at INTEGER NOT NULL)",after:['CREATE INDEX IF NOT EXISTS brain_files_thread ON brain_files(thread)']},
 {name:'brain_notes',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_notes(id TEXT PRIMARY KEY,space TEXT NOT NULL,text TEXT NOT NULL,about TEXT NOT NULL DEFAULT '',quote TEXT NOT NULL DEFAULT '',turn TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'on',uses INTEGER NOT NULL DEFAULT 0,at INTEGER NOT NULL,updated INTEGER NOT NULL)",after:['CREATE INDEX IF NOT EXISTS brain_notes_space ON brain_notes(space,status)']},
 {name:'brain_usage',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS brain_usage(day TEXT NOT NULL,space TEXT NOT NULL,calls INTEGER NOT NULL DEFAULT 0,input INTEGER NOT NULL DEFAULT 0,output INTEGER NOT NULL DEFAULT 0,cached INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,space))'}
]
export const UNKNOWN='这一步被中断，不知道有没有做成。先查一下实际记录，再决定要不要重做，不要直接重做。'
const MAX_NOTES=300
// Shared scoring: whole words first, two-character pieces when nothing matches as a whole.
export function relevance(text,terms,pieces=searchPieces(terms)){
 const v=String(text||'').toLowerCase()
 let whole=0;for(const t of terms)if(t.length>1&&v.includes(t))whole+=Math.min(4,t.length)
 if(!pieces.length)return whole
 let n=0;for(const g of pieces)if(v.includes(g))n++
 return whole*2+(n>=2||pieces.length===1&&n?n/pieces.length*3:0)
}
export function openSessions(store,{now=Date.now}={}){
 for(const t of TABLES)store.table(t)
 const db=store.db,q=sql=>db.prepare(sql)
 const S={
  thread:q('SELECT * FROM brain_threads WHERE id=? AND space=?'),turn:q('SELECT * FROM brain_turns WHERE id=? AND space=?'),
  turns:q('SELECT * FROM brain_turns WHERE thread=? AND space=? ORDER BY at,rowid'),
  addMsg:q('INSERT INTO brain_messages(thread,space,turn,at,data) VALUES(?,?,?,?,?)'),
  msgs:q('SELECT seq,turn,data FROM brain_messages WHERE thread=? AND seq>? ORDER BY seq'),
  saveTurn:q('UPDATE brain_turns SET ended=?,status=?,items=?,error=?,usage=?,learned=? WHERE id=?'),
  touch:q('UPDATE brain_threads SET updated=? WHERE id=?')
 }
 // ---------- threads ----------
 const threadOut=r=>({id:r.id,title:r.title||'新对话',at:iso(r.created),updated:iso(r.updated),pinned:!!r.pinned,archived:!!r.archived,via:r.via})
 const rawThread=(space,id)=>S.thread.get(String(id||''),space)
 function ensureThread(space,id,{title='',via=''}={}){
  ensure(ID.test(id),'对话编号不对')
  const r=rawThread(space,id)
  if(r)return r
  ensure(!q('SELECT 1 FROM brain_threads WHERE id=?').get(id),'对话编号不对')
  const t=now()
  q('INSERT INTO brain_threads(id,space,title,created,updated,via) VALUES(?,?,?,?,?,?)').run(id,space,title.slice(0,60),t,t,via)
  return rawThread(space,id)
 }
 function listThreads(space,{q:text='',archived=false,limit=200}={}){
  const rows=q("SELECT t.*,(SELECT status FROM brain_turns WHERE thread=t.id AND status<>'quiet' ORDER BY at DESC,rowid DESC LIMIT 1) AS last,(SELECT MAX(MAX(at,ended)) FROM brain_turns WHERE thread=t.id AND status<>'quiet') AS seen FROM brain_threads t WHERE space=? AND archived=? AND EXISTS(SELECT 1 FROM brain_turns WHERE thread=t.id AND status<>'quiet') ORDER BY pinned DESC,seen DESC LIMIT ?").all(space,archived?1:0,text?2000:limit)
  let list=rows
  if(text.trim()){
   const terms=searchTerms(text),hit=new Map()
   for(const h of history(space,text,{limit:200}))hit.set(h.thread,Math.max(hit.get(h.thread)||0,h.score))
   list=rows.map(r=>[r,relevance(r.title,terms)*2+(hit.get(r.id)||0)]).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,limit).map(x=>x[0])
  }
  return list.map(r=>({...threadOut({...r,updated:r.seen||r.updated}),status:r.last||''}))
 }
 function editThread(space,id,v){
  const r=rawThread(space,id);ensure(r,'这个对话已经不在了')
  if(typeof v?.title==='string'){const t=v.title.replace(/\s+/g,' ').trim().slice(0,60);ensure(t,'给对话起个名字');q('UPDATE brain_threads SET title=?,named=1 WHERE id=?').run(t,id)}
  for(const k of ['pinned','archived'])if(typeof v?.[k]==='boolean')q('UPDATE brain_threads SET '+k+'=? WHERE id=?').run(v[k]?1:0,id)
  return threadOut(rawThread(space,id))
 }
 const autoTitle=(id,title)=>q("UPDATE brain_threads SET title=? WHERE id=? AND named=0").run(String(title).replace(/\s+/g,' ').trim().slice(0,30),id)
 function removeThread(space,id){
  ensure(rawThread(space,id),'这个对话已经不在了')
  store.tx(()=>{for(const [t,k] of [['brain_messages','thread'],['brain_turns','thread'],['brain_approvals','thread'],['brain_artifacts','thread'],['brain_files','thread'],['brain_threads','id']])q('DELETE FROM '+t+' WHERE '+k+'=?').run(id)})
 }
 const threadState=(id,set)=>{for(const [k,v] of Object.entries(set))q('UPDATE brain_threads SET '+({summary:'summary',upto:'upto',shown:'shown',pending:'pending'}[k])+'=? WHERE id=?').run(typeof v==='object'?J(v):v,id)}
 // Things that happened outside the conversation (a card confirmed, a step taken back) and the model has to hear about.
 function tell(space,thread,text,max=600){
  const r=rawThread(space,thread);if(!r)return
  threadState(thread,{pending:[...P(r.pending,[]),String(text).slice(0,max)].slice(-20)})
 }
 // ---------- turns ----------
 const turnOut=r=>({id:r.id,thread:r.thread,at:iso(r.at),ended:iso(r.ended),status:r.status,via:r.via,user:P(r.user,{text:'',files:[]}),items:P(r.items,[]),...(r.error?{error:P(r.error,null)}:{}),usage:P(r.usage,{}),learned:P(r.learned,[]),...(r.feedback?{feedback:P(r.feedback,null)}:{})})
 const turn=(space,id)=>{const r=S.turn.get(String(id||''),space);return r?turnOut(r):null}
 function addTurn(space,thread,{id,user,via=''}){
  ensure(ID.test(id),'消息编号不对')
  ensure(!q('SELECT 1 FROM brain_turns WHERE id=?').get(id),'消息编号不对')
  const t=now()
  q('INSERT INTO brain_turns(id,thread,space,at,status,via,user) VALUES(?,?,?,?,?,?,?)').run(id,thread,space,t,'running',via,J(user))
  S.touch.run(t,thread)
  return turn(space,id)
 }
 const saveTurn=t=>S.saveTurn.run(t.ended?Date.parse(t.ended):0,t.status,J(t.items),t.error?J(t.error):'',J(t.usage||{}),J(t.learned||[]),t.id)
 const feedback=(space,id,v)=>{ensure(turn(space,id),'这条回答已经不在了');q('UPDATE brain_turns SET feedback=? WHERE id=?').run(J(v),id)}
 function thread(space,id){
  const r=rawThread(space,id);ensure(r,'这个对话已经不在了')
  return {thread:threadOut(r),turns:S.turns.all(id,space).filter(t=>t.status!=='quiet').map(turnOut),approvals:approvals(space,id)}
 }
 // What the boss himself typed in this conversation. A timed job is left out: its text may have been written by the assistant.
 const bossTexts=(space,id)=>q("SELECT user FROM brain_turns WHERE thread=? AND space=? AND via='' ORDER BY at DESC,rowid DESC LIMIT 40").all(id,space).map(r=>P(r.user,{}).text||'').filter(Boolean)
 // ---------- model messages ----------
 const append=(space,thread,turnId,m)=>Number(S.addMsg.run(thread,space,turnId,now(),J(m)).lastInsertRowid)
 const rawMessages=(thread,after=0)=>S.msgs.all(thread,after).map(r=>({seq:r.seq,turn:r.turn,m:P(r.data,null)})).filter(r=>r.m)
 // Whatever a crash or a restored backup left behind, the model gets a valid history: exactly one result per call,
 // right after the message that asked for it, and no result without a call.
 function messages(thread,after=0){
  const list=rawMessages(thread,after),out=[]
  for(let i=0;i<list.length;i++){
   const x=list[i]
   if(x.m.role==='tool')continue
   out.push(x)
   const calls=x.m.tool_calls||[];if(!calls.length)continue
   const got=new Map();for(let j=i+1;j<list.length&&list[j].m.role==='tool';j++)if(!got.has(list[j].m.tool_call_id))got.set(list[j].m.tool_call_id,list[j])
   for(const c of calls)out.push(got.get(c.id)||{seq:x.seq,turn:x.turn,m:{role:'tool',tool_call_id:c.id,content:UNKNOWN}})
  }
  return out
 }
 // After a crash every tool call without a result is closed with 「不知道有没有做成」, so nothing is replayed blindly.
 // live: turns that really are running (after a restore the workbench keeps working).
 function repair(live=new Set()){
  const rows=q("SELECT id,thread,space,items,user FROM brain_turns WHERE status='running'").all().filter(r=>!live.has(r.id))
  for(const r of rows)store.tx(()=>{
   const list=rawMessages(r.thread),open=new Map()
   for(const x of list){for(const c of x.m.tool_calls||[])open.set(c.id,x.turn);if(x.m.role==='tool')open.delete(x.m.tool_call_id)}
   for(const [id,t] of open)append(r.space,r.thread,t,{role:'tool',tool_call_id:id,content:UNKNOWN})
   const items=P(r.items,[]).map(x=>x.status==='running'?{...x,status:'error',brief:'被中断'}:x)
   q("UPDATE brain_turns SET status='interrupted',ended=?,items=?,error=? WHERE id=?").run(now(),J(items),J({code:'interrupted',text:'工作台中途关闭了，这件事没有做完。可以说「继续」'}),r.id)
   // Closed before the question had gone to the model: then nothing in the conversation says what he wanted.
   const u=list.some(x=>x.turn===r.id&&x.m.role==='user')?{}:P(r.user,{}),said=(u.text?'他说的是：'+String(u.text).slice(0,20000)+'。':'')+(u.files?.length?'他发来了文件：'+u.files.map(f=>f.name+'（编号 '+f.id+'）').join('、')+'。':'')
   tell(r.space,r.thread,'上一轮做到一半，工作台关闭了。'+said+'已经写入的记录都在，没有回执的步骤要先核对。',600+said.length)
  })
  // Confirmed, but the workbench closed before the outcome was written: nobody is working on it any more.
  if(!live.size)for(const a of q("SELECT id,space,thread,title FROM brain_approvals WHERE status='approved' AND result=''").all())store.tx(()=>{
   claim(a.id,'approved','expired','工作台中途关闭了，不知道做成了没有。先看看实际情况，没做成再说一次')
   tell(a.space,a.thread,'确认单「'+a.title+'」：老板点了确认，做的时候工作台关闭了，不知道结果。先核对实际情况，没做成再重新出一张。')
  })
  return rows.length
 }
 // Search over what was said before.
 function history(space,text,{limit=8,except=''}={}){
  const terms=searchTerms(text),pieces=searchPieces(terms);if(!terms.length)return []
  const out=[]
  for(const r of q("SELECT t.id,t.thread,t.at,t.user,t.items,h.title FROM brain_turns t JOIN brain_threads h ON h.id=t.thread WHERE t.space=? AND t.status IN ('done','stopped') ORDER BY t.at DESC LIMIT 3000").iterate(space)){
   if(r.thread===except)continue
   for(const [who,body] of [['boss',P(r.user,{}).text||''],['assistant',P(r.items,[]).filter(x=>x.k==='text').map(x=>x.text).join('\n')]]){
    const score=relevance(body,terms,pieces)
    if(score>1)out.push({thread:r.thread,turn:r.id,title:r.title||'对话',at:local(r.at),who,text:around(body,terms,pieces),score})
   }
  }
  return out.sort((a,b)=>b.score-a.score||b.at.localeCompare(a.at)).slice(0,limit)
 }
 // ---------- confirmation cards ----------
 const apOut=r=>({id:r.id,thread:r.thread,turn:r.turn,title:r.title,lines:P(r.lines,[]),...P(r.extra,{}),status:r.status,result:r.result,at:iso(r.at)})
 function addApproval(space,v){
  const id=newId('ap_')
  q('INSERT INTO brain_approvals(id,space,thread,turn,name,args,title,lines,guard,extra,status,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,space,v.thread,v.turn,v.name,J(v.args),v.title,J(v.lines||[]),v.guard||'',J(v.extra||{}),'open',now())
  return id
 }
 const approval=(space,id)=>{const r=q('SELECT * FROM brain_approvals WHERE id=? AND space=?').get(String(id||''),space);return r?{...apOut(r),name:r.name,args:P(r.args,{}),guard:r.guard}:null}
 const approvals=(space,threadId,status='')=>q('SELECT * FROM brain_approvals WHERE thread=? AND space=?'+(status?' AND status=?':'')+' ORDER BY at').all(...[threadId,space,...(status?[status]:[])]).map(apOut)
 // Claimed before anything runs, so a double click cannot run it twice.
 const claim=(id,from,to,result='')=>q('UPDATE brain_approvals SET status=?,result=?,decided=? WHERE id=? AND status=?').run(to,result.slice(0,600),now(),id,from).changes===1
 // ---------- documents, tables, message drafts ----------
 function addArtifact(space,v){
  ensure(['doc','table','message','file'].includes(v.kind),'成果类型不对')
  const id=newId('ar_'),data=J(v.data);ensure(data.length<=8*1024*1024,'内容太大了，分成几份')
  q('INSERT INTO brain_artifacts(id,space,thread,turn,kind,title,dest,data,at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,space,v.thread,v.turn,v.kind,String(v.title||'未命名').slice(0,100),J(v.to||null),data,now())
  return artifact(space,id)
 }
 const artifact=(space,id)=>{const r=q('SELECT * FROM brain_artifacts WHERE id=? AND space=?').get(String(id||''),space);return r?{id:r.id,kind:r.kind,title:r.title,to:P(r.dest,null),data:P(r.data,null),at:iso(r.at),thread:r.thread}:null}
 // What the assistant wrote itself, newest first: the one of this conversation before one from elsewhere.
 const papers=(space,threadId='',limit=200)=>q("SELECT id,kind,title,at,thread FROM brain_artifacts WHERE space=? AND kind IN('doc','table') ORDER BY thread=? DESC,at DESC,rowid DESC LIMIT ?").all(space,threadId,limit).map(r=>({id:r.id,kind:r.kind,title:r.title,at:local(r.at),here:r.thread===threadId}))
 // ---------- files the boss sent ----------
 function addFile(space,v){
  const id=newId('fl_')
  q('INSERT INTO brain_files(id,space,name,kind,size,text,sheets,note,bytes,at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,space,v.name.slice(0,200),v.kind,v.bytes.length,v.text||'',v.sheets?J(v.sheets):'',v.note||'',v.bytes,now())
  // Files uploaded but never sent do not pile up.
  q("DELETE FROM brain_files WHERE thread='' AND at<?").run(now()-2*864e5)
  return id
 }
 const fileOut=r=>({id:r.id,name:r.name,kind:r.kind,size:r.size,chars:r.text.length,note:r.note})
 function file(space,id,{bytes=false}={}){
  const r=q('SELECT id,name,kind,size,text,sheets,note,thread'+(bytes?',bytes':'')+' FROM brain_files WHERE id=? AND space=?').get(String(id||''),space)
  return r?{...fileOut(r),thread:r.thread,text:r.text,sheets:r.sheets?P(r.sheets,null):null,...(bytes?{bytes:Buffer.from(r.bytes||[])}:{})}:null
 }
 const threadFiles=(space,threadId)=>q('SELECT id,name,kind,size,text,note FROM brain_files WHERE space=? AND thread=? ORDER BY at').all(space,threadId).map(fileOut)
 // What he sent in other conversations, by number or name, newest first. Only the kernel hands these out, to the built-in
 // assistant: an outside AI keeps to its own conversation. A copy lent out by a 做法 (skills.mjs) was not sent by him, and
 // may be older than what the 做法 holds now.
 const LENT="f.note<>'做法里带的文件'"
 const plainName=t=>String(t||'').normalize('NFKC').toLowerCase().replace(/[\s_（）()\-—·.]/g,'')
 function earlierFiles(space,threadId,name){
  const want=plainName(name);if(!want)return []
  const all=q("SELECT f.id,f.name,f.kind,f.size,f.at,f.thread,t.title talk FROM brain_files f JOIN brain_threads t ON t.id=f.thread WHERE f.space=? AND f.thread<>? AND f.thread NOT LIKE 'gw_%' AND "+LENT+" ORDER BY f.at DESC LIMIT 5000").all(space,threadId).map(r=>({id:r.id,name:r.name,kind:r.kind,size:r.size,on:local(r.at).slice(0,10),talk:r.talk||''}))
  const same=all.filter(f=>f.id===name||plainName(f.name)===want);return same.length?same:want.length>1?all.filter(f=>plainName(f.name).includes(want)||plainName(f.name.replace(/\.[^.]+$/,'')).length>3&&want.includes(plainName(f.name.replace(/\.[^.]+$/,'')))):[]
 }
 const searchFiles=(space,threadId,terms,limit=8)=>{const l=[...new Set(terms.map(t=>String(t)).filter(t=>t.length>1))].slice(0,6);return !l.length?[]:q("SELECT f.id,f.name,f.at,f.text,t.title talk FROM brain_files f JOIN brain_threads t ON t.id=f.thread WHERE f.space=? AND f.thread<>? AND f.thread NOT LIKE 'gw_%' AND "+LENT+" AND ("+l.map(()=>'instr(lower(f.name),?)>0 OR instr(lower(f.text),?)>0').join(' OR ')+") ORDER BY f.at DESC LIMIT ?").all(space,threadId,...l.flatMap(t=>[t.toLowerCase(),t.toLowerCase()]),limit).map(r=>({id:r.id,name:r.name,on:local(r.at).slice(0,10),talk:r.talk||'',text:r.text}))}
 const attach=(space,threadId,ids)=>{for(const id of ids)q("UPDATE brain_files SET thread=? WHERE id=? AND space=? AND (thread='' OR thread=?)").run(threadId,id,space,threadId)}
 // ---------- what the assistant learned by itself ----------
 const noteOut=r=>({id:r.id,text:r.text,about:r.about,quote:r.quote,uses:r.uses,at:iso(r.at),updated:iso(r.updated)})
 const notes=(space,limit=MAX_NOTES)=>q("SELECT * FROM brain_notes WHERE space=? AND status='on' ORDER BY updated DESC LIMIT ?").all(space,limit).map(noteOut)
 const grams=t=>{const s=String(t).replace(/[\s，。、；：！？,.;:!?「」]/g,'');return new Set(Array.from({length:Math.max(1,s.length-1)},(_,i)=>s.slice(i,i+2)))}
 const alike=(a,b)=>{const x=grams(a),y=grams(b);let n=0;for(const g of x)if(y.has(g))n++;return n/Math.max(1,Math.min(x.size,y.size))}
 // One word in the place of another (老李 for 老王, 周三 for 周四) is another fact, however alike the rest is. Words that were
 // only added or left out are the same one said again.
 const swapped=(a,b)=>{
  const [x,y]=[a,b].map(t=>[...String(t).replace(/[\s，。、；：！？,.;:!?「」]/g,'')]),n=y.length,row=Array.from({length:x.length+1},()=>new Uint16Array(n+1))
  for(let i=x.length-1;i>=0;i--)for(let j=n-1;j>=0;j--)row[i][j]=x[i]===y[j]?row[i+1][j+1]+1:Math.max(row[i+1][j],row[i][j+1])
  for(let i=0,j=0,out=0,into=0;;){
   if(i<x.length&&j<n&&x[i]===y[j]){if(out&&into)return true;out=into=0;i++;j++}
   else if(i<x.length&&(j>=n||row[i+1][j]>=row[i][j+1])){out++;i++}
   else if(j<n){into++;j++}
   else return !!(out&&into)
  }
 }
 function addNote(space,{text,about='',quote='',turn:from='',replace=''}){
  text=String(text||'').replace(/\s+/g,' ').trim().slice(0,300);ensure(text,'写点内容再保存')
  const all=notes(space),t=now()
  // The same thing said again refreshes the note instead of adding a second one.
  const old=all.find(n=>n.id===replace)||all.find(n=>alike(n.text,text)>0.82&&!swapped(n.text,text)&&/\d/.test(n.text)===/\d/.test(text)&&(n.text.match(/\d+/g)||[]).join()===(text.match(/\d+/g)||[]).join())
  if(old){q('UPDATE brain_notes SET text=?,about=?,quote=?,turn=?,updated=? WHERE id=?').run(text,String(about||old.about).slice(0,40),String(quote).slice(0,200),from,t,old.id);return {...old,text,updatedOld:true}}
  const id=newId('nt_')
  q('INSERT INTO brain_notes(id,space,text,about,quote,turn,at,updated) VALUES(?,?,?,?,?,?,?,?)').run(id,space,text,String(about).slice(0,40),String(quote).slice(0,200),from,t,t)
  // The least used, oldest ones make room.
  for(const r of q("SELECT id FROM brain_notes WHERE space=? AND status='on' ORDER BY uses>0 DESC,updated DESC LIMIT -1 OFFSET ?").all(space,MAX_NOTES))q("UPDATE brain_notes SET status='off' WHERE id=?").run(r.id)
  return {id,text,about}
 }
 const note=(space,id)=>{const r=q("SELECT * FROM brain_notes WHERE id=? AND space=? AND status='on'").get(String(id||''),space);return r?noteOut(r):null}
 function editNote(space,id,{text,about}){ensure(note(space,id),'这一条已经不在了');const v=String(text||'').trim().slice(0,300);ensure(v,'写点内容再保存');q('UPDATE brain_notes SET text=?,about=COALESCE(?,about),updated=? WHERE id=?').run(v,typeof about==='string'?about.slice(0,40):null,now(),id)}
 const removeNote=(space,id)=>{ensure(note(space,id),'这一条已经不在了');q("DELETE FROM brain_notes WHERE id=? AND space=?").run(id,space)}
 const usedNotes=ids=>{for(const id of ids)q('UPDATE brain_notes SET uses=uses+1 WHERE id=?').run(id)}
 // ---------- usage ----------
 const addUsage=(space,day,u)=>q('INSERT INTO brain_usage(day,space,calls,input,output,cached) VALUES(?,?,?,?,?,?) ON CONFLICT(day,space) DO UPDATE SET calls=calls+excluded.calls,input=input+excluded.input,output=output+excluded.output,cached=cached+excluded.cached').run(day,space,u.calls||0,u.input||0,u.output||0,u.cached||0)
 const usage=day=>{const r=q('SELECT COALESCE(SUM(calls),0) AS calls,COALESCE(SUM(input),0) AS input,COALESCE(SUM(output),0) AS output,COALESCE(SUM(cached),0) AS cached FROM brain_usage WHERE day=?').get(day);return {calls:Number(r.calls),input:Number(r.input),output:Number(r.output),cached:Number(r.cached)}}
 return {rawThread,ensureThread,listThreads,editThread,autoTitle,removeThread,threadState,tell,turn,addTurn,saveTurn,feedback,thread,bossTexts,append,messages,repair,history,
  addApproval,approval,approvals,claim,addArtifact,artifact,papers,addFile,file,threadFiles,earlierFiles,searchFiles,attach,notes,note,addNote,editNote,removeNote,usedNotes,addUsage,usage,
  touch:id=>S.touch.run(now(),id),parse:P}
}
// The passage around the first hit.
export function around(text,terms,pieces=searchPieces(terms),width=220){
 const v=String(text||'').replace(/\s+/g,' ').trim(),low=v.toLowerCase()
 const at=[...terms,...pieces].map(t=>low.indexOf(t)).find(i=>i>=0)??0
 const from=v.length<=width?0:Math.max(0,Math.min(at-Math.floor(width/3),v.length-width))
 return (from>0?'…':'')+v.slice(from,from+width)+(from+width<v.length?'…':'')
}
