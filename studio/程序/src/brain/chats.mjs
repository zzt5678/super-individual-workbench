// Read-only search over imported chat records.
import {searchTerms,searchPieces} from '../ui-core.mjs'
import {relevance,around} from './session.mjs'
export function chatSearch(store){
 const has=()=>!!store.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_messages'").get()
 return {
  search(space,q,{limit=8}={}){
   if(!has())return []
   const terms=searchTerms(q).slice(0,8),pieces=searchPieces(terms).slice(0,16),keys=[...new Set([...terms,...pieces])].slice(0,18)
   if(!keys.length)return []
   const rows=store.db.prepare('SELECT m.batch,m.n,m.speaker,m.time,m.text,b.name FROM chat_messages m JOIN chat_batches b ON b.id=m.batch WHERE m.space=? AND m.dup=0 AND ('+keys.map(()=>'(instr(lower(m.text),?)>0 OR m.speaker=?)').join(' OR ')+') ORDER BY m.time DESC LIMIT 4000').all(space,...keys.flatMap(k=>[k,k]))
   return rows.map(r=>({ref:'chat:'+r.batch+':'+r.n,name:r.name,speaker:r.speaker,time:r.time,text:around(r.text,terms,pieces),score:relevance(r.text,terms,pieces)+(terms.includes(r.speaker.toLowerCase())?2:0)}))
    .filter(r=>r.score>1).sort((a,b)=>b.score-a.score||b.time.localeCompare(a.time)).slice(0,limit)
  },
  // One message with what was said around it.
  around(space,ref,{span=8}={}){
   const [,batch,n]=/^chat:([^:]+):(\d+)$/.exec(String(ref))||[];if(!batch||!has())return null
   const b=store.db.prepare('SELECT name FROM chat_batches WHERE id=? AND space=?').get(batch,space);if(!b)return null
   return {ref,name:b.name,messages:store.db.prepare('SELECT n,speaker,time,text FROM chat_messages WHERE batch=? AND n BETWEEN ? AND ? ORDER BY n').all(batch,Number(n)-span,Number(n)+span).map(m=>({speaker:m.speaker,time:m.time,text:m.text.slice(0,600)}))}
  }
 }
}
