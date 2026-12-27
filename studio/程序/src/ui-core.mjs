// Pure helpers for the owner page: search terms, file kinds, page addresses, the activity log and error wording.
// No DOM access here; build.mjs strips the exports and the browser uses them as globals.

const searchStops=['上次','上回','之前','那次','那个','这个','那些','这些','怎么做','怎么弄','怎么','怎样','如何','什么','有没有','是不是','一下','帮我','找找','找一下','做法','方法','办法']
// Split a query into terms: spaces and punctuation separate words, filler words are dropped,
// and single characters are kept only when nothing longer is left.
export function searchTerms(q){
 const raw=String(q??'').toLowerCase().trim()
 if(!raw)return []
 const out=[]
 for(const part of raw.split(/[\s,，、;；。.!！?？:：]+/)){
  if(!part)continue
  let rest=part
  for(const w of searchStops)rest=rest.split(w).join(' ')
  for(let t of rest.split(/\s+/)){
   t=t.replace(/^[的了]+/,'').replace(/[的了吗呢吧啊么]+$/,'')
   if(t&&!out.includes(t))out.push(t)
  }
 }
 const long=out.filter(t=>[...t].length>1)
 return long.length?long:out.length?out:[raw]
}
// unsegmented text has no spaces: 「餐桌排布」 is one term that rarely appears as written. When no record holds a term as a whole,
// its two-character pieces are scored instead (CVA-2). Returns the share of pieces found, 0 when there are fewer than 2.
export function searchPieces(terms){
 const out=[]
 for(const t of terms){const cs=[...t];if(cs.length<=2){if(cs.length===2&&!out.includes(t))out.push(t);continue}for(let i=0;i<cs.length-1;i++){const g=cs[i]+cs[i+1];if(!out.includes(g))out.push(g)}}
 return out
}
export function searchNear(text,terms,min=0.5){
 const pieces=searchPieces(terms)
 if(pieces.length<2)return 0
 const v=String(text??'').toLowerCase()
 const n=pieces.filter(g=>v.includes(g)).length
 return n>=2&&n/pieces.length>=min?Math.round(n/pieces.length*100)/100:0
}
// How many terms appear in the text (case-insensitive).
export function searchScore(text,terms){
 const v=String(text??'').toLowerCase()
 return terms.reduce((n,t)=>n+(v.includes(t)?1:0),0)
}
// A short excerpt around the first hit, split into plain and marked parts for highlighting.
export function snippetParts(text,terms,width=56){
 const v=String(text??'').replace(/\s+/g,' ').trim()
 if(!v)return []
 const low=v.toLowerCase()
 const hits=terms.map(t=>low.indexOf(t)).filter(i=>i>=0)
 const first=hits.length?Math.min(...hits):0
 const start=v.length<=width?0:Math.max(0,Math.min(first-Math.floor(width/3),v.length-width))
 const piece=v.slice(start,start+width)
 const parts=[]
 if(start>0)parts.push({text:'…',mark:false})
 const lowPiece=piece.toLowerCase()
 let i=0
 while(i<piece.length){
  let at=-1,len=0
  for(const t of terms){const j=lowPiece.indexOf(t,i);if(j>=0&&(at<0||j<at||j===at&&t.length>len)){at=j;len=t.length}}
  if(at<0){parts.push({text:piece.slice(i),mark:false});break}
  if(at>i)parts.push({text:piece.slice(i,at),mark:false})
  parts.push({text:piece.slice(at,at+len),mark:true});i=at+len
 }
 if(start+width<v.length)parts.push({text:'…',mark:false})
 return parts
}

const fileKinds={pdf:'pdf',dwg:'dwg',dxf:'dxf',doc:'doc',docx:'doc',rtf:'doc',pages:'doc',xls:'xls',xlsx:'xls',csv:'xls',numbers:'xls',ppt:'ppt',pptx:'ppt',key:'ppt',jpg:'img',jpeg:'img',png:'img',webp:'img',gif:'img',tif:'img',tiff:'img',heic:'img',psd:'img',blend:'model',fbx:'model',glb:'model',gltf:'model',obj:'model','3dm':'model',skp:'model',max:'model',rvt:'model',zip:'zip',rar:'zip','7z':'zip',txt:'txt',md:'txt'}
export const fileKindLabels={pdf:'PDF',dwg:'DWG',dxf:'DXF',doc:'文档',xls:'表格',ppt:'演示稿',img:'图片',model:'模型',zip:'压缩包',txt:'文字',other:'资料'}
// File type for the .fileTile placeholder, from a file name or path.
export function fileKind(name){
 const base=String(name??'').trim().split(/[\\/]/).pop()
 const dot=base.lastIndexOf('.')
 if(dot<1)return 'other'
 return fileKinds[base.slice(dot+1).toLowerCase()]||'other'
}

// Page addresses. Hash routes keep working from file:// and from the single served page.
const routeNames={0:'',1:'projects',2:'library',3:'employees',4:'report',5:'methods',6:'record',7:'schedule',8:'dispatch',9:'skills',10:'skill-history',11:'settings',12:'assistant',13:'calendar',14:'company'}
export function routeOf({view=0,project=''}={}){
 const name=routeNames[view]
 if(name==null)return ''
 if((view===1||view===6)&&project)return '#'+name+'/'+encodeURIComponent(project)
 return name?'#'+name:''
}
export function parseRoute(hash){
 const raw=String(hash??'').replace(/^#\/?/,'')
 if(!raw)return {view:0,project:''}
 const [name,id='']=raw.split('/')
 const view=Number(Object.keys(routeNames).find(k=>routeNames[k]===name)??-1)
 if(view<0)return {view:0,project:''}
 let project=''
 try{project=decodeURIComponent(id)}catch{project=''}
 if(!/^[A-Za-z0-9_.-]{1,80}$/.test(project))project=''
 if(view===6&&!project)return {view:1,project:''}
 return {view,project:view===1||view===6?project:''}
}

// The nouns this company uses, from GET /brain/status. Neutral words until they are known.
export function deskTerms(){
 const v=globalThis.deskPrefs||{}
 return {project:v.project||'项目',library:v.library||'资料库',staff:v.staff||'员工'}
}

// Messages from the records are written once for every trade: 「项目已经交付」. A page shows them in this company's own words.
// What people typed stands in 「」 and is left alone.
export function deskSay(text,terms=deskTerms()){
 const own={'项目':terms.project,'资料库':terms.library,'员工':terms.staff}
 return String(text??'').split(/(「[^」]*」)/).map((t,i)=>i%2?t:t.replace(/项目|资料库|员工/g,w=>own[w]||w)).join('')
}

// A line about something that was done: 「日程已记下：员工体检」. Its fixed part takes the company's own words. What somebody
// wrote follows the colon, and names stand in （） or 「」: they stay as they are, or 员工餐 becomes 老师餐. Two fixed pieces do
// stand behind a colon: the line of a proposal that was confirmed, and 「项目 甲 → 乙」 in a list of changes.
export function deskLine(text,terms=deskTerms()){
 return String(text??'').split(/(　)/).map(part=>{
  const lead=/^(?:(?:已确认|已放弃|已撤回|确认|放弃|撤回|上一步|办了一部分)：)*/.exec(part)[0],rest=part.slice(lead.length)
  const at=rest.replace(/「[^」]*」/g,q=>' '.repeat(q.length)).indexOf('：'),head=at<0?rest:rest.slice(0,at)
  return lead+head.replace(/「[^」]*」|（[^）]*）|[^「（]+/g,x=>/^[「（]/.test(x)?x:deskSay(x,terms))+rest.slice(head.length).replace(/([：；])项目 (?=[^；]* → )/g,(m,a)=>a+terms.project+' ')
 }).join('')
}

// The activity log in plain words.
const journalWords={
 'o-entry':'交代了一件事','o-approve':'验收通过','o-return':'退回修改','o-result':'记下交付','o-done':'记下决定','o-update':'更新了进展','o-later':'留到明天再看','o-cancel':'作废了一件事','o-restore':'恢复了一件事','o-assign':'改了负责人或日期','o-project':'新建项目','o-tidy':'整理了随手记','o-undo':'撤回了上一步','o-mark-sent':'标记消息已发出','o-nudge':'记了一次催促',
 project:'改了项目信息',task:'登记了一件事',progress:'更新了进展',book:'确认了约定',note:'补记项目动态',deliver:'归档了一个项目',reopen:'重新开展项目',asset:'登记了资料','asset-scope':'改了资料的复用范围',link:'引用了资料',unlink:'取消了资料引用',staff:'添加或修改了同事',alias:'改了同事的称呼',import:'导入了同事',job:'准备了一份任务',outline:'做了一次本地检查',answer:'存了一份草稿',adopt:'采纳了结果',
 'd-send':'派了活','d-wait':'记下等对方','d-reply':'交回了活','d-record':'直接记下了回复','d-accept':'验收了交回的活','d-back':'退回补充','d-close':'撤回了派活','d-mark-sent':'标记消息已发出','d-nudge':'记了一次催促','d-park':'收起了一条待分派',
 undo:'撤回了上一步','inbox-add':'放进待确认','inbox-accept':'确认了一条提议','inbox-accept-high':'确认了把握高的提议','inbox-reject':'放弃了一条提议','inbox-clear-decided':'清理了已处理的提议','memory-add':'记住了一条规矩','memory-edit':'改了一条长期记忆','memory-remove':'删掉了一条长期记忆',restore:'恢复了一份备份',
 'o-decide':'记下决定','o-restore':'恢复了一件事',past:'补登了一个过往项目',transfer:'转交了项目',
 'd-note':'给员工留了话','d-reassign':'换人重派','d-renew':'重新发了填写链接',
 'sk-quick':'记了一条经验','sk-record':'记下一次做法','sk-dismiss':'放下了一条经验提示','sk-import':'导入了经验','sk-verify':'核对了一条经验','sk-consent':'确认了经验的使用范围','sk-create':'新建了一条做法','sk-check':'检查了一条做法','sk-pause':'暂停了一条做法','sk-retire':'停用了一条做法','sk-grade':'给做法打了分','sk-deploy':'启用了一条做法','sk-disable':'关掉了一条做法','sk-note':'记了一条经验','sk-note-edit':'改了一条经验','sk-note-status':'改了经验的状态','sk-use':'用了一条做法','sk-adopt':'采纳了做法的结果',
 'ai-run':'跑了一次做法','ai-exam':'做了一次做法对照','ai-digest':'整理了经验','ai-extract':'读了聊天记录','import-export':'导入了一份导出文件',direct:'改了记录（系统内部）',
 'c-profile':'改了公司资料','c-event':'记了日程','c-entries-edit':'改了台账里的几条','c-event-status':'改了日程的状态','c-events':'导入了日程','c-ledger':'改了台账','c-ledger-remove':'删掉了一本台账','c-entry':'记了一条台账','c-entries':'批量记了台账','c-entry-archive':'收起或放回了台账记录','c-agent':'改了岗位助手','c-agent-remove':'去掉了一个岗位助手','c-pack':'装入了行业包'
}
// Types not listed above still say which part of the work they touched (never just 改了一条记录).
const journalKinds=[['o-','处理了一件工作'],['d-','处理了一次派活'],['sk-','整理了经验'],['inbox-','处理了待确认'],['memory-','改了长期记忆'],['ai-','做了一次 AI 处理'],['asset','改了资料'],['project','改了项目'],['c-','改了公司记录']]
export function actorName(actor){
 const a=String(actor??'')
 if(!a||a==='owner')return '你'
 if(a.startsWith('staff:'))return a.slice(6)||'员工'
 if(a.startsWith('ai:'))return '助手'
 if(a==='agent:内置助手')return '助手'
 if(a.startsWith('agent:'))return '外部助手'+(a.length>6?' · '+a.slice(6):'')
 if(a==='import')return '聊天导入'
 return '系统'
}
// A decided proposal says what it was: 「你确认了：给蓝雀派活：灯具清单，周五交（来自设计组群）」.
const decidedWords={'inbox-accept':'确认了：','inbox-reject':'放弃了：','inbox-accept-high':'确认了 '}
export function journalLine(item){
 const type=String(item?.type??'')
 const what=deskSay(journalWords[type]||journalKinds.find(([k])=>type.startsWith(k))?.[1]||'做了一项其他修改')
 const c=item?.command&&typeof item.command==='object'?item.command:{}
 if(decidedWords[type]&&typeof c.about==='string'&&c.about.trim()){
  const who=actorName(item?.actor),about=[...c.about.replace(/\s+/g,' ').trim()]
  return who+(/[A-Za-z0-9]$/.test(who)?' ':'')+decidedWords[type]+(about.length>90?about.slice(0,89).join('')+'…':about.join(''))
 }
 const pick=[c.title,c.name,c.body,c.text,c.reason].find(v=>typeof v==='string'&&v.trim())
 const detail=pick?pick.replace(/\s+/g,' ').trim():''
 const n=type==='inbox-add'&&Array.isArray(c.items)?' '+c.items.length+' 条':''
 // Importing an exported file is the boss's own step in settings, not the chat import (JRN-15).
 const who=item?.actor==='import'&&(type==='import-export'||item?.via==='export-file')?'你':actorName(item?.actor)
 return who+(/[A-Za-z0-9]$/.test(who)?' ':'')+what+n+(detail?'：'+([...detail].length>40?[...detail].slice(0,39).join('')+'…':detail):'')
}

// The paired phones line in 设置 · 手机访问. Turning the access off keeps every paired phone (the server only stops
// listening): after turning it on again they work without pairing anew, as long as the phone opens the same address.
export function phoneNote(enabled,devices){
 const live=(Array.isArray(devices)?devices:[]).filter(x=>x&&!x.disabled).length,all=Array.isArray(devices)?devices.length:0
 if(enabled)return all?'':'还没有手机连上。'
 if(!all)return '已关闭。还没有手机连上过。'
 return '已关闭。之前连过的 '+all+' 台手机'+(live?'再打开后仍然有效，不用重新配对'+(live<all?'（停用的 '+(all-live)+' 台除外）':''):'都已停用')+'。这台电脑换了网络地址时才要重新配对；不想让它们再连上，可以在下面删除。'
}

// Height covered by the on-screen keyboard (visualViewport), for the --kb variable.
export function kbHeight(inner,viewport,offset=0){
 const v=Math.round((+inner||0)-(+viewport||0)-(+offset||0))
 return v>0&&v<(+inner||0)?v:0
}

// Turn any error message into something an owner can act on. Raw English never reaches the page.
export function plainError(message,name=''){
 const m=String(message??'').trim()
 if(name==='AbortError'||name==='TimeoutError'||/signal timed out|timed? ?out|the operation was aborted/i.test(m))return '工作台没有及时回应，请稍后再试。'
 if(/failed to fetch|load failed|networkerror|network request failed|network connection was lost|internet connection appears to be offline|err_[a-z_]+/i.test(m))return '连不上工作台。请确认公司那台电脑开着、网络通畅，再试一次。'
 const cjk=(m.match(/[\u4e00-\u9fff]/g)||[]).length
 if(cjk>=2&&!/\b(?:undefined|null is|TypeError|ReferenceError|SyntaxError|Cannot read|is not a function|is not defined|Unexpected token)\b/.test(m))return m
 return '操作没有完成，请刷新页面后再试。'
}

// Unsaved form drafts: keep the newest few, drop anything older than a week.
export function pruneDrafts(map,now,max=12,ttl=7*86400000){
 const rows=Object.entries(map&&typeof map==='object'?map:{}).filter(([,v])=>v&&typeof v==='object'&&typeof v.at==='number'&&now-v.at<ttl&&v.fields&&typeof v.fields==='object')
 rows.sort((a,b)=>b[1].at-a[1].at)
 return Object.fromEntries(rows.slice(0,max))
}
