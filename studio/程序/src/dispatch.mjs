// The boss chooses the recipient and shareable request. A receipt can never publish a skill.
import {Owner} from './owner.mjs'
import {Company} from './company.mjs'
export const Dispatch=(()=>{
 const day=(x,n)=>new Date(Date.parse(x+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
 const ok=(v,msg)=>{if(!v)throw Error(msg)}
 const str=(x,max,optional=false)=>{ok(typeof x==='string'&&x.length<=max&&(optional||x.trim()),'请检查输入，最多 '+max+' 字');return x.trim()}
 const get=(arr,id)=>{const x=arr.find(v=>v.id===id);ok(x,'找不到原记录，请刷新后查看');return x}
 const specs={
  feedback:{label:'核实反馈',icon:'notebook-pen',cue:'沟通后，把实际情况和准备怎么处理告诉我。',fields:[['result','实际情况','对方遇到了什么？核实后有什么不同？'],['next','处理结果或下一步','已经解决了什么，还有什么要跟进？'],['proof','依据或原话','例如回访日期、单号或脱敏原话。',true]]},
  improve:{label:'改进流程',icon:'refresh-cw',cue:'找出容易返工的一步，给一个下次能直接照做的办法。',fields:[['issue','哪里最费事','说一个实际遇到的例子。'],['result','你建议下次怎么做','具体到哪个环节、谁做什么、如何检查。'],['edge','哪些情况不要照搬','反例、限制，或需要补充的条件。',true]]},
  asset:{label:'整理资料',icon:'layers',cue:'请整理最终版本，说明能复用什么、文件在哪里。',fields:[['name','资料名称和版本','例如接待区长桌模型 v03'],['result','用途和限制','适用场景、可复用部分和需要重新核对的地方。'],['proof','文件位置或交付方式','共享盘位置、交付编号，或说明文件会单独发送。',true]]},
  task:{label:'交付工作',icon:'clipboard-check',cue:'完成后请把结果发我，遇到困难也可以直接说明。',fields:[['result','做完了什么','写下实际结果，例如约好的日期或交付版本。'],['proof','交付依据','文件名、编号或需要再核对的内容。',true]]}
 }
 const blocked=[['result','现在卡在哪里','说明原因和当前进展。'],['next','需要什么帮助','需要谁配合或老板决定什么。',true]]
 const empty=()=>({schema:1,work:[],notes:[],parked:[]})
 const state=s=>s.dispatch||empty()
 function init(s,d,demo=false){
  if(s.dispatch)return s
  const db=s.dispatch=empty()
  if(demo&&['p0','p2'].every(k=>s.projects.some(p=>p.id===k)))db.notes=[
   {id:'sample_view',project:'p0',kind:'feedback',title:'客户没看懂餐厅改了哪里',body:'请和客户核对新旧两版餐厅图，确认座位和通道的变化是否讲清楚，记下最容易看不懂的地方。',on:day(d,-1),suggest:'u0',priority:true},
   {id:'sample_revision',project:'p2',kind:'improve',title:'减少效果图反复改色',body:'回看最近一次材质改稿，找出重复修改的原因。试着列出接下来可以少改一轮的具体做法。',on:day(d,-3),suggest:'u4'}]
  return s
 }
 const live=x=>!!x&&!['done','closed'].includes(x.status)
 const lookup=(s,id)=>get(state(s).work,id)
 const forTask=(s,id)=>state(s).work.find(x=>x.task===id&&live(x))
 const person=(s,k)=>s.people.find(v=>v.id===k&&!v.left)
 // 等对方: something a colleague or an outside person promised in a chat (d-wait). Nobody has to send it first:
 // x.sent is the day they promised it, so 到期 and 该催了 count the same way as for work the boss handed out.
 const waitOf=x=>x?.wait&&typeof x.wait==='object'&&typeof x.wait.on==='string'&&x.wait.on?x.wait:null
 // An outside person (client, supplier) has no staff record: owner is empty and wait.who keeps the name as written.
 const outside=x=>!!waitOf(x)?.who&&!x.owner
 const whoOf=(s,x)=>outside(x)?x.wait.who:x?.owner==='self'?'老板自己':s.people.find(v=>v.id===x?.owner)?.name||''
 const stage=x=>({waiting:waitOf(x)&&x.sent?'等对方':'等回复',review:'待验收',blocked:'遇到困难',done:'已收好',closed:'已撤回'})[x.status]
 const cleanLine=t=>t.trim().replace(/[，。！？；、,.!?\s]+$/g,'')
 // Strip the person's own name and a leading date that already equals the deadline.
 function cleanRequest(s,t,v){
  const who=person(s,t.owner),names=who?Owner.callNames(who).own.concat(Owner.callNames(who).derived).sort((a,b)=>b.length-a.length):[]
  let req=cleanLine(v)
  // 「让橙鹿后天…」：开头的让 / 叫 / 请 / 找 跟着本人名字时一起去掉，免得写成「橙鹿，麻烦你让橙鹿…」。
 const lead=names.flatMap(n=>['','让','叫','找','请','帮我让','帮我叫'].map(p=>p+n)).find(x=>req.startsWith(x)&&req.length>x.length)
 if(lead)req=req.slice(lead.length).replace(/^[，,。 ：:、]+/,'')
  const base=t.assigned||t.created
  if(t.due&&base){
   const lead=Owner.when(req,base).hits.find(x=>x.index===0)
   if(lead&&lead.date===t.due&&req.length>lead.length+1&&!/^(?:上午|下午|晚上|中午|早上|傍晚|凌晨|[\d一二三四五六七八九十两]+\s*[点:：])/.test(req.slice(lead.length)))req=req.slice(lead.length).replace(/^[，、 ]+/,'')
  }
  return req||cleanLine(v)
 }
 // A message is said to the person: 「蓝雀尚未交」 in his own message reads 「你尚未交」.
 function toYou(s,t,text){
  const who=person(s,t.owner)
  if(!who)return text
  const c=Owner.callNames(who),names=[...c.own,...c.derived].filter(n=>n.length>=2).sort((a,b)=>b.length-a.length)
  let out=String(text)
  for(const n of names)out=out.split(n).join('你')
  return out.replace(/你你+/g,'你')
 }
 // A sentence that still names another day than the deadline must not get a second, conflicting date.
 const clash=(t,text)=>!!(t.due&&(t.assigned||t.created)&&Owner.when(text,t.assigned||t.created).hits.some(x=>x.date&&(x.kind==='due'||x.kind==='guess')&&x.date!==t.due))
 function message(s,t,d,follow=false){
  const name=get(s.people,t.owner).name,proj=get(s.projects,t.project).name
  const deadline=t.due?Number(t.due.slice(5,7))+'月'+Number(t.due.slice(8))+'日':''
  const latest=t.logs.find(x=>!x.undone),mod=latest?.action==='return'
  const subject=cleanLine(t.title)
  if(mod)return name+'，「'+proj+'」的'+subject+'麻烦再改一下。\n'+cleanLine(latest.body)+'。\n改好后把新版发我，谢谢。'
  if(follow){
   return name+'，'+(subject.includes(proj)?'':'「'+proj+'」的')+subject+'，目前进展怎么样？'+(t.state==='受阻'?'还差什么条件，需要我协调什么？':'有需要我配合的地方吗？')
  }
  // 受阻：不再把原来的要求「麻烦你」一遍，而是问卡在哪、要我协调什么（缺口 7）。
  if(t.state==='受阻'){
   const stuck=(t.logs||[]).filter(l=>l.state==='受阻'&&!l.undone&&l.body).reduce((a,l)=>!a||l.on>a.on?l:a,null)
   const why=stuck&&cleanLine(stuck.body)!==cleanLine(t.description||'')?toYou(s,t,cleanLine(stuck.body)):''
   const when=deadline?(t.due<d?'原定'+deadline+'，你估计什么时候能做完？':'能赶上'+deadline+'吗？'):''
   return name+'，'+(subject.includes(proj)?'':'「'+proj+'」的')+subject+'卡住了'+(why?'：'+why:'')+'。\n还差什么条件、需要我协调什么，直接跟我说。'+when
  }
  // 聊天里同事自己答应的事（待确认转来，正文以「你答应的：」开头）：提醒他答应过什么，不再「麻烦你」一遍原话。
  if(/^你答应的：/.test(t.description||'')){
   const when=deadline?(t.due<d?'原定'+deadline+'，现在进展怎么样？':t.due===d?'今天能发我吗？':'最晚'+deadline+'发我。'):'做完发我。'
   return name+'，你答应的「'+(subject.includes(proj)||!t.project?'':proj+'的')+subject+'」，'+when+'有困难及时跟我说。'
  }
  let req=cleanLine(t.description||t.title)
  const canonical=t.title===t.description||!!t.said&&t.said===t.description||t.title.endsWith('…')&&t.description.startsWith(t.title.slice(0,-1))
  const prefix=req.includes(proj)&&canonical?'':'「'+proj+'」'
  if(canonical)req=cleanRequest(s,t,req)
  const head=name+'，'+(prefix?prefix+'这边，':'')+(canonical?(req.startsWith('请')||req.startsWith('麻烦')?'':'麻烦你')+req:'麻烦你'+subject)
  const detail=canonical||cleanLine(t.title)===req?'':'\n'+toYou(s,t,req)+'。'
  const date=deadline&&!(canonical&&clash(t,req))?(t.due<d?(t.sent?'原定'+deadline+'，请告诉我现在进展和预计完成时间。':'原定'+deadline+'，已经晚了，请看看最快什么时候能交，告诉我一声。'):t.due===d?'请今天把结果发我。':'请最晚'+deadline+'把结果发我。'):'做完把结果发我。'
  return head+'。'+detail+'\n'+date+'有困难及时跟我说。'
 }
 function suggestion(s,x){
  const p=s.projects.find(p=>p.id===x.project)
  const options=s.people.filter(v=>!v.left)
  const wanted=x.suggest||p?.owner
  return person(s,wanted)?.id||person(s,p?.owner)?.id||(options.length===1?options[0].id:'')
 }
 function sources(s,d){
  const r=state(s),rows=[]
  for(const x of r.notes)rows.push({...x,key:'note_'+x.id,from:'工作反馈'})
  for(const x of s.practice?.cases||[]){
   if(x.approved||x.dismissed||x.handled)continue
   rows.push({key:'case_'+x.id,project:x.project,kind:x.rating?'improve':'feedback',title:cleanLine(x.problem).slice(0,65)||'核对这条经验',body:x.rating?'请核对这次修改的原因，记录有效做法、最终结果和下次要避免的问题。':'请核对实际情况、采用的做法和最终结果，附上依据。',from:x.rating?'员工反馈':'待核实的经验',context:x.fix,on:x.on,suggest:x.who,priority:x.rating==='有害'||!!(x.follow&&x.follow<=d),caseId:x.id})
  }
  for(const f of s.practice?.skills||[]){
   const v=f.versions[0]
   if(!f.paused&&v.status==='候选')rows.push({key:'method_'+v.id,kind:'improve',project:f.project,title:'试用「'+v.title+'」',from:'新做法待试用',context:v.method,body:'核对这条方法是否实用，写下增删意见和不适用的情况。\n'+v.method.slice(0,750),on:v.on,version:v.id})
  }
  for(const x of Owner.lessons(s)){
   const t=get(s.tasks,x.id),ref=t.logs.find(l=>l.action==='return'&&!l.undone)?.decision||x.id
   rows.push({key:'revision_'+ref,project:x.project,title:'复盘「'+x.title.slice(0,48)+'」的返工',from:'已改完的工作',kind:'improve',body:'这次修改涉及「'+x.title+'」。请结合前后两版，总结下次如何更早发现问题。',context:x.reason,on:x.on,suggest:x.owner})
  }
  for(const a of s.assets){
   if(a.rights!=='内部复用'||!a.path||a.preview||a.file||!['模型','设计图'].includes(a.kind)||s.assets.some(x=>x.prev===a.id))continue
   rows.push({key:'asset_'+a.id,project:a.project,title:'补齐「'+a.title.slice(0,45)+'」的资料',kind:'asset',from:'缺少预览或原件',body:'请确认「'+a.title+'」是否为可用的最终版，补一张预览或文件位置，写清复用时要检查什么。',on:a.created,asset:a.id})
  }
  return rows.map(x=>({...x,suggest:suggestion(s,x)})).sort((a,b)=>Number(!!b.priority)-Number(!!a.priority)||String(a.on).localeCompare(b.on))
 }
 function inbox(s,d){
  const r=state(s),avail=[],parked=[],linked=new Set(r.work.filter(x=>x.status!=='closed').map(x=>x.source))
  for(const x of sources(s,d))if(!linked.has(x.key))(r.parked.includes(x.key)?parked:avail).push(x)
  const review=r.work.filter(x=>['blocked','review'].includes(x.status))
  const waiting=r.work.filter(x=>x.status==='waiting').sort((a,b)=>a.due.localeCompare(b.due))
  const done=r.work.filter(x=>x.status==='done')
  return {avail,parked,review,waiting,done,closed:r.work.filter(x=>x.status==='closed'),late:waiting.filter(x=>x.due<d),unsent:waiting.filter(x=>!x.sent),sent:waiting.filter(x=>x.sent)}
 }
 const code=x=>'GD-'+x.id.replace(/[^a-zA-Z0-9]/g,'').slice(-9).toUpperCase()+'-'+x.round
 function fields(kind,problem){return problem?blocked:specs[kind].fields}
 function exposed(x){
  return {format:'studio.card/1',code:code(x),label:specs[x.kind].label,title:x.title,body:x.body,due:x.due,correct:x.correct||'',expires:x.expires,fields:fields(x.kind,false),blocked}
 }
 function broadcast(s,x,url=''){
  const personName=x.owner==='self'?'':outside(x)?x.wait.who+'，':get(s.people,x.owner).name+'，'
  const due=Number(x.due.slice(5,7))+'月'+Number(x.due.slice(8))+'日'
  const footer=url?'做完在这个页面里交给我，有困难也可以在里面说：\n'+url:'做完直接回我消息就行，有困难也直接说。'
  const short=x.kind==='task'&&(x.title===x.body||!!x.said&&x.said===x.body),subject=short?cleanRequest(s,x,x.body):x.title
  const conflict=short&&clash(x,subject)
  const promised=/^你答应的：/.test(x.body||'')
  const line=promised?personName+'你答应的「'+x.title+'」，最晚'+due+'交给我。':conflict?personName+(/^(请|麻烦)/.test(subject)?'':'麻烦你')+subject+'，做完交给我。':short?personName+(/^(请|麻烦)/.test(subject)?'':'麻烦你')+subject+'，最晚'+due+'交给我。':personName+'麻烦帮我看一下「'+x.title+'」，'+due+'前给我回个话。'
  // BOSS-11: reads like a person talking; the reply code is one quiet line at the end, no fill-in template.
  return [line,short||promised?'':x.body,x.correct?'这次请补充：'+x.correct:'',footer,...(url?[]:['（编号【'+code(x)+'】，回复时带上方便我对上）'])].filter(Boolean).join('\n')
 }
 // plain: the employee's own words without the form. The whole text is the 交回内容, other fields may stay empty.
 function response(kind,data){
  ok(data&&typeof data==='object'&&!Array.isArray(data),'请填写结果')
  const problem=data.blocked===true,answers={},loose=data.plain===true
  for(const [k,l,,optional]of fields(kind,problem)){
   ok(loose||optional||typeof data.answers?.[k]==='string'&&data.answers[k].trim(),'请填写「'+l+'」')
   answers[k]=str(data.answers?.[k]||'',20000,true)
  }
  ok(Object.values(answers).some(Boolean),'请贴上对方的回复内容')
  return loose?{blocked:problem,plain:true,answers}:{blocked:problem,answers}
 }
 const isPlain=v=>!!v?.trim()&&!/^[\s]*[\[{]|【\s*回单|GD-[A-Z0-9]+-/i.test(v)
 // owner=true: the boss records it himself, so expiry and old codes do not block.
 function plain(x,text,d,owner=false){
  ok(owner?x?.status==='waiting':canReceive(x,d),owner?'这件事已经交回或撤回，请打开核对':'该工作已经交回或过期，请重新核对')
  ok(owner||isPlain(text),'请保留编号以便核对')
  return {blocked:false,plain:true,answers:{result:str(text,20000)}}
 }
 // Half-width brackets, missing spaces, lower case and list numbers are common in chat replies.
 function normalize(text){
  return String(text).replace(/\r/g,'').replace(/[【\[［〔]\s*(?:回\s*单|编\s*号|交\s*回)?\s*[:：]?\s*(gd-[a-z0-9]+-\d+)\s*[】\]］〕]/ig,(m,c)=>'【回单 '+c.toUpperCase()+'】')
   .split('\n').map(l=>l.replace(/^\s*(?:\d{1,2}\s*[.、)）]|[-•·*])\s*/,'')).join('\n')
 }
 const codeIn=text=>[...String(text).matchAll(/GD-([A-Z0-9]+)-(\d+)/gi)].map(m=>({stem:'GD-'+m[1].toUpperCase(),round:Number(m[2])}))
 // Which assignment does a pasted reply belong to, and what can the boss do next.
 function match(s,text,d){
  const found=codeIn(text)
  if(!found.length)return {status:'plain',item:null,message:'',action:'d-record'}
  const {stem,round}=found[0],item=state(s).work.find(x=>code(x).replace(/-\d+$/,'')===stem)
  if(!item)return {status:'unknown',item:null,message:'没找到这个编号对应的事。选一下是哪件事，直接记下。',action:'d-record'}
  if(item.status==='waiting'&&item.round===round&&canReceive(item,d))return {status:'ok',item,message:'',action:'d-reply'}
  if(item.status==='waiting'&&item.round!==round)return {status:'old',item,message:'这是第 '+round+' 轮的编号，现在是第 '+item.round+' 轮。可以直接记下到这件事上。',action:'d-record'}
  if(item.status==='waiting')return {status:'expired',item,message:'这张派活单已过期。可以直接记下，不受过期限制。',action:'d-record'}
  if(item.status==='review'||item.status==='blocked')return {status:'received',item,message:'这件事已经交回过了，打开核对就行。',action:''}
  return {status:'closed',item,message:item.status==='done'?'这件事已经验收收好。要补充的话可以记一条随手记。':'这张派活单已撤回。要补充的话可以记一条随手记。',action:''}
 }
 function parseReply(text,x){
  const clean=normalize(str(text,10000))
  if(clean[0]==='{'){
   const data=JSON.parse(clean)
   ok(data.format==='studio.reply/2'&&data.code===code(x),'这份交回不属于这项工作，或已退回补充')
   return response(x.kind,data)
  }
  const match=clean.match(/【回单 ([A-Z0-9-]+)】/)
  ok(match,'没找到编号。可以选一下是哪件事，直接记下')
  ok(match[1]===code(x),match[1].replace(/-\d+$/,'')===code(x).replace(/-\d+$/,'')?'这是旧一轮的编号，可以直接记下到这件事上':'编号对不上这件事，可以选一下是哪件事，直接记下')
  const raw=clean.slice(match.index+match[0].length).trim(),blocked=raw.startsWith('遇到困难')
  const answers={},rows=fields(x.kind,blocked)
  let current=''
  for(const line of raw.split('\n')){
   const row=rows.find(([,k])=>new RegExp('^'+k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*(?:[（(]选填[)）])?\\s*[:：]').test(line.trim()))
   if(row){current=row[0];answers[current]=line.trim().replace(/^[^：:]+[：:]/,'').trim()}
   else if(current)answers[current]+='\n'+line
  }
  return response(x.kind,{answers,blocked})
 }
 const brief=(x,r=x.submission)=>fields(x.kind,r.blocked).map(([k,l])=>r.answers[k]?(r.plain&&k==='result'?'交回内容':l)+'：'+r.answers[k]:'').filter(Boolean).join('\n')
 const canReceive=(x,d)=>x?.status==='waiting'&&x.expires>=d
 // Every return reason of an assignment, oldest first. The current round's reason lives on x.correct until the next
 // round archives it, so reading only history misses the newest one (JRN-4).
 const backs=x=>[...new Set([...[...(x?.history||[])].reverse().map(y=>y.correct),x?.correct].map(v=>String(v||'').trim()).filter(Boolean))]
 function rotate(x,d){
  if(x.submission){x.history.unshift({submission:x.submission,round:x.round,owner:x.owner,correct:x.correct||''});x.submission=null}
  x.round++;x.status='waiting';x.expires=day(x.due>d?x.due:d,7);x.sent='';x.sentTime=''
 }
 const changeLog=(t,d,body,action,extra={})=>t.logs.unshift({on:d,state:t.state,due:t.due,appt:t.appt,owner:t.owner,evidence:t.evidence,body,action,...extra})
 const clock=v=>{ok(v===undefined||v===''||typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v),'时间格式应为 14:05');return v||''}
 const stamp=(x,d,action,note='')=>x.events.unshift({on:d,action,note,status:x.status,owner:x.owner,due:x.due})
 function send(s,c,d,id){
  const r=state(s),src=c.source?sources(s,d).find(x=>x.key===c.source):null,t=c.task?get(s.tasks,c.task):null
  ok(!c.source||src,'这条反馈已经处理过了')
  ok(!t||!t.finished&&t.state!=='待验收'&&t.owner!=='self'&&!src,'只可给员工未完成的工作发填写页')
  ok(!t||!forTask(s,t.id),'这件工作已经有填写页')
  ok(!src||!r.work.some(x=>x.source===src.key&&x.status!=='closed'),'已经分派了这条反馈')
  const owner=t?.owner||c.owner,project=src?src.project||'':t?.project||c.project||''
  if(project)get(s.projects,project)
  ok(person(s,owner),'请选择在岗员工')
  const kind=t?'task':src?.kind||c.kind
  ok(Object.hasOwn(specs,kind),'请选择工作类型')
  const due=str(c.due||day(d,1),10)
  ok(/^\d{4}-\d{2}-\d{2}$/.test(due)&&Number.isFinite(Date.parse(due))&&day(due,0)===due&&due>=d&&due<=day(d,365),'请核对截止日期，范围为今天起一年内')
  const x={id,owner,project,kind,sent:t?.sent||'',sentTime:t?.sent?t.sentTime||'':'',nudges:t?.sent?(t.nudges||[]).slice(0,20):[],...(t?.said?{said:t.said}:c.said?{said:str(c.said,20000)}:{}),source:src?.key||'',task:t?.id||'',caseId:src?.caseId||'',version:src?.version||'',sourceAsset:src?.asset||'',title:str(c.title,120),body:str(c.body,20000),due,created:d,assigned:d,round:1,status:'waiting',history:[],events:[],correct:'',expires:day(due,7)}
  if(c.jot){const jot=get(s.office?.jots||[],c.jot);ok(!jot.closed,'这条随手记已处理');jot.closed=d;jot.dispatch=x.id}
  stamp(x,d,'已准备填写页')
  r.work.unshift(x)
  return x
 }
 const isDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&day(v,0)===v
 // 等对方 from a confirmed proposal: no fill-in page, nothing to send; the promise day counts as 已发出.
 function wait(s,c,d,id){
  const owner=typeof c.owner==='string'?c.owner:''
  ok(!owner||person(s,owner),'请选择在岗员工，或写外部的人的名字')
  const who=owner?'':str(String(c.who||''),40)
  const project=typeof c.project==='string'?c.project:''
  if(project)get(s.projects,project)
  const on=c.on===undefined||c.on===''?d:c.on
  ok(isDay(on)&&on<=d&&on>=day(d,-3650),'请核对对方答应的日子')
  const due=c.due===undefined||c.due===''?day(d,1):c.due
  ok(isDay(due)&&due>=day(d,-3650)&&due<=day(d,365),'请核对约定的日期')
  const x={id,owner,project,kind:'task',sent:on,sentTime:'',nudges:[],wait:{on,...(who?{who}:{})},source:'',task:'',caseId:'',version:'',sourceAsset:'',title:str(c.title,120),body:str(c.body,20000),due,created:d,assigned:d,round:1,status:'waiting',history:[],events:[],correct:'',expires:day(due>d?due:d,7)}
  stamp(x,d,'记下等对方')
  state(s).work.unshift(x)
  return x
 }
 function record(s,c,d,id,x,via='老板登记',direct=false){
  if(direct)ok(x.status==='waiting'&&(person(s,x.owner)||outside(x)),'这件事已经交回、撤回或换了负责人，请刷新')
  else ok(canReceive(x,d)&&c.code===code(x)&&person(s,x.owner),'这件活已交回、已过期或换了负责人。可以选「直接记下」')
  const r=direct?response(x.kind,{plain:true,blocked:c.blocked===true,answers:{result:str(c.text,20000)}}):response(x.kind,c)
  if(direct)r.direct=true
  r.on=d;r.via=via;r.id=id;r.owner=x.owner
  // Several attachments: files:[{id,name,thumb?}] (thumb is a small preview picture made on the staff page).
  // An older single file/filename is still accepted. r.file/r.filename keep the first one for older readers.
  const list=Array.isArray(c.files)?c.files:c.file?[{id:c.file,name:c.filename}]:[]
  ok(list.length<=9,'一次最多交回 9 个附件')
  if(list.length){
   r.files=list.map(f=>{
    ok(f&&/^blob_[a-zA-Z0-9_-]+$/.test(f.id)&&(!f.thumb||/^blob_[a-zA-Z0-9_-]+$/.test(f.thumb)),'未收到附件')
    const name=str(f.name,170)
    ok(!/[\/\\:\u0000-\u001f]/.test(name)&&fileOk.test(name),'此附件名称或格式不支持')
    return {id:f.id,name,...(f.thumb?{thumb:f.thumb}:{})}
   })
   r.file=r.files[0].id;r.filename=r.files[0].name
  }
  x.submission=r;x.status=r.blocked?'blocked':'review'
  stamp(x,d,r.blocked?'员工遇到困难':'交回结果',via)
  if(x.task){
   const t=get(s.tasks,x.task)
   ok(t.owner===x.owner&&!t.finished&&t.state!=='待验收','原任务状态已变，请联系负责人')
   t.state=r.blocked?'受阻':'待验收';t.evidence=r.blocked?'':brief(x);t.proof=''
   changeLog(t,d,brief(x),'employee',{dispatch:x.id})
  }
  if(x.project)get(s.projects,x.project).updated=d
 }
 const fileOk=/\.(?:png|jpe?g|webp|pdf|dwg|dxf|blend|fbx|glb|obj|3dm|skp|zip|tif|txt)$/i
 // Attachments of one reply, newest format first: [{id,name,thumb?}].
 function files(r){
  if(!r)return []
  if(Array.isArray(r.files)&&r.files.length)return r.files.filter(f=>f&&typeof f.id==='string')
  return r.file?[{id:r.file,name:r.filename||''}]:[]
 }
 function accept(s,x,d,id){
  const r=x.submission,kept=[]
  ok(x.status==='review'&&r&&!r.blocked,'还没有可验收的结果')
  const full=brief(x)
  const project=x.project&&get(s.projects,x.project)
  const list=files(r)
  if(project&&(list.length||x.kind==='asset')){
   // One library entry per attachment; x.asset is the first one, x.assets all of them.
   const made=(list.length?list:[{id:'',name:''}]).map((f,i)=>{
    const name=f.name||'',kind=/\.(?:obj|blend|glb|fbx|skp|3dm)$/i.test(name)?'模型':/\.(?:dxf|dwg|pdf)$/i.test(name)?'设计图':/\.(?:png|webp|jpe?g)$/i.test(name)?'效果图':x.kind==='asset'&&Company.designFirm(s)?'风格笔记':'材料'
    const title=(list.length>1?(r.answers.name||x.title).slice(0,80)+' · '+(i+1):r.answers.name||name||x.title).slice(0,100)
    return {id:'receipt_'+id+(i?'_'+i:''),project:x.project,art:project.art,kind,colors:[],room:'员工交付',title,ver:'交回-'+code(x).slice(3),body:full.slice(0,1800),avoid:'再次使用前，先核对尺寸、数量和条件是否一样。',rights:'内部复用',path:'',file:f.id,filename:name,...(f.thumb?{preview:f.thumb,previewType:'image/jpeg'}:{}),created:d,prev:'',dispatch:x.id}
   })
   s.assets.unshift(...made);x.asset=made[0].id;if(made.length>1)x.assets=made.map(a=>a.id)
   kept.push(made.length>1?made.length+' 个交付文件已存进资料库，以后可以复用':'交付文件已存进资料库，以后可以复用')
  }
  if(x.task){
   const t=get(s.tasks,x.task)
   ok(!t.finished&&t.state==='待验收'&&t.owner===x.owner,'原工作状态已变')
   if(t.logs.some(l=>l.action==='return'&&!l.undone))kept.unshift('已留下 1 条「上次为什么改」，项目经验里能看到，也会出现在待分派的复盘里')
   t.state='已完成';t.finished=d;t.appt='';t.evidence=full;t.proof=x.asset||''
   changeLog(t,d,'已验收员工交回的活','accept',{dispatch:x.id,...(x.asset?{fileId:x.asset}:{})})
  }
  if(x.project)s.notes.unshift({id,project:x.project,body:x.title+'\n'+full,source:'已验收 · '+specs[x.kind].label,created:d,dispatch:x.id})
  if(x.caseId){
   const evidence=get(s.practice.cases,x.caseId)
   evidence.handled=x.id
   evidence.checks=[...(evidence.checks||[]),{id:x.id,on:d,who:x.owner,body:full}]
   kept.push('核实结果已补进这条经验')
  }
  x.status='done';x.finished=d;stamp(x,d,'老板已验收')
  return kept.join('；')
 }
 function apply(s,c,d,id,via,agreed=false){
  const db=state(s)
  let msg='',item=null,settled=''
  if(c.type==='d-note'){
   if(c.project)get(s.projects,c.project)
   const body=str(c.body,1000),kind=c.kind||'feedback'
   ok(['feedback','improve','asset'].includes(kind),'请检查反馈类型')
   db.notes.unshift({id,project:c.project||'',kind,body,title:body.split('\n')[0].slice(0,60),on:d,priority:!!c.priority})
   msg='已放进待分派'
  }else if(c.type==='d-park'){
   ok(sources(s,d).some(x=>x.key===c.source),'这条记录已更新')
   db.parked=db.parked.includes(c.source)?db.parked.filter(k=>k!==c.source):[...db.parked,c.source]
   msg=db.parked.includes(c.source)?'已收起，原记录保留':'已放回待分派'
  }else if(c.type==='d-send'){
   item=send(s,c,d,id);msg='任务单已准备好，尚未外发'
  }else if(c.type==='d-wait'){
   item=wait(s,c,d,id);msg='已记下：等'+whoOf(s,item)+'交「'+item.title+'」'
  }else{
   item=lookup(s,c.id)
   ok(live(item),'这项工作已经结束')
   if(c.type==='d-reply'){
    record(s,c,d,id,item,via);msg=item.status==='blocked'?'已记下困难':'已收回，等待验收'
    if(c.acceptNow===true&&(agreed||!via||via==='老板登记')){settled=accept(s,item,d,id);msg='交回的活已经验收，已保留处理结果'}
   }else if(c.type==='d-record'){
    ok(agreed||!via||via==='老板登记','只有老板本人可以直接记下')
    record(s,c,d,id,item,via,true);msg=item.status==='blocked'?'已记下困难':'已记下对方的回复，等你验收'
    if(c.acceptNow===true){settled=accept(s,item,d,id);msg='已记下并验收'}
   }else if(c.type==='d-mark-sent'){
    ok(item.status==='waiting','这张派活单现在不用发')
    if(c.undo===true){item.sent='';item.sentTime='';stamp(item,d,'改回还没发');msg='已改回还没发'}
    else{item.sent=d;item.sentTime=clock(c.time);stamp(item,d,'已发出');msg='已记下：消息已发出'}
   }else if(c.type==='d-nudge'){
    ok(item.status==='waiting'||item.status==='blocked','这件事已经交回，不用再催')
    item.nudges=[{on:d,time:clock(c.time)},...(item.nudges||[])].slice(0,20)
    if(!item.sent){item.sent=d;item.sentTime=clock(c.time)}
    stamp(item,d,'已催');msg='已记下：今天催过 '+item.nudges.filter(n=>n.on===d).length+' 次'
   }else if(c.type==='d-accept'){
    settled=accept(s,item,d,id);msg='已验收，结果和来源已保留'
   }else if(c.type==='d-back'){
    ok(item.status==='review'||item.status==='blocked','还没收到交回的内容')
    const body=str(c.body,800)
    if(item.task){
     const t=get(s.tasks,item.task),previous=t.evidence
     t.state='进行中';t.evidence='';t.proof=''
     changeLog(t,d,body,'return',{previous,decision:id})
    }
    rotate(item,d);item.correct=body;stamp(item,d,'退回补充',body);msg='已保留原稿，请转发新版要求'
   }else if(c.type==='d-reassign'){
    ok(c.owner!==item.owner&&person(s,c.owner),'请选择另一位在岗员工')
    delete item.wait
    if(item.task){
     const t=get(s.tasks,item.task)
     t.owner=c.owner;t.state='待接单';t.assigned=d;t.evidence='';t.proof=''
     changeLog(t,d,'更换负责人，旧填写页失效','reassign')
    }
    rotate(item,d);item.owner=c.owner;item.assigned=d;stamp(item,d,'换人处理');msg='旧填写页已失效'
   }else if(c.type==='d-edit'){
    // Due day, title or request of a piece of work not handed back yet. The code and the fill-in page stay the same.
    ok(item.status==='waiting','已经交回了，先验收或退回')
    const parts=[]
    if(c.due!==undefined){ok(typeof c.due==='string'&&/^\d{4}-\d\d-\d\d$/.test(c.due)&&day(c.due,0)===c.due,'请核对日期');if(c.due!==item.due){parts.push('约定日期改为'+Number(c.due.slice(5,7))+'月'+Number(c.due.slice(8))+'日');item.due=c.due;const until=day(c.due>d?c.due:d,7);if(until>item.expires)item.expires=until}}
    if(c.title!==undefined){const v=str(c.title,120);if(v!==item.title){parts.push('标题改为「'+v+'」');item.title=v}}
    if(c.body!==undefined){const v=str(c.body,20000);if(v!==item.body){parts.push('要求已改');item.body=v}}
    ok(parts.length,'日期、标题和要求都没有变')
    stamp(item,d,'改了安排',parts.join('，'));msg=parts.join('，')+(item.sent?'，记得告诉对方':'')
   }else if(c.type==='d-renew'){
    ok(item.status==='waiting','请先处理已经交回的内容')
    rotate(item,d);stamp(item,d,'重新生成填写页');msg='已生成新的填写页，旧链接失效'
   }else if(c.type==='d-close'){
    ok(item.status==='waiting','已经交回了，先核对结果或退回补充')
    const reason=str(c.reason||'',300,true)
    item.status='closed';item.closed=d;if(reason)item.reason=reason;stamp(item,d,'已撤回填写页',reason)
    msg=item.wait?'已不再等这件事，记录保留':item.task?'已撤回填写页，原工作保留':'已撤回填写页，原反馈保留'
   }else throw Error('未知分派操作')
  }
  return {msg,pid:item?.project||'',doc:item?.task||'',who:item?.owner||'',settled}
 }
 function sync(s,c,d,id){
  const r=state(s)
  for(const x of r.work.filter(live)){
   const t=x.task?s.tasks.find(v=>v.id===x.task):null
   if(x.task&&!t){x.status='closed';x.closed=d;stamp(x,d,'原工作已作废');continue}
   if(outside(x))continue
   const left=!person(s,x.owner)
   if(x.caseId&&c.record===x.caseId&&['sk-dismiss','sk-verify'].includes(c.type)&&x.status==='waiting'){
    x.status='closed';x.closed=d;stamp(x,d,'原反馈已经核实或收起');continue
   }
   const next=t?.owner||(left?s.people.find(p=>p.id===x.owner)?.transferTo:null)
   if(left||t&&next!==x.owner){
    if(person(s,next)){
     rotate(x,d);x.owner=next;x.assigned=d;stamp(x,d,'交接给新负责人')
     if(t&&!t.finished&&t.state==='待验收'){
      t.state='进行中';t.evidence='';t.proof='';changeLog(t,d,'已转交，等待新负责人核对','handoff')
     }
    }else{
     if(!t&&!x.source)r.notes.unshift({id:'reopen_'+x.id,kind:x.kind,project:x.project,title:x.title,body:x.body,on:d,priority:true})
     x.status='closed';x.closed=d;stamp(x,d,'负责人已变更，填写页失效')
    }
   }else if(t&&t.finished){
    if(x.status==='review'){x.status='done';x.finished=d;stamp(x,d,'原工作已验收')}
    else{x.status='closed';x.closed=d;stamp(x,d,'原工作已处理')}
   }else if(t&&c.id===t.id&&['o-update','o-result','progress','o-return','cancelDate','book'].includes(c.type)){
    x.status='closed';x.closed=d;stamp(x,d,'原工作已变更，旧填写页失效')
   }
  }
 }
 function ledger(s){
  const stage=k=>({waiting:'待接单',review:'待验收',blocked:'受阻',done:'已完成',closed:'已撤回'})[k]
  const extras=state(s).work.filter(x=>!x.task&&x.status!=='closed').map(x=>({
   id:x.id,order:x.id,project:x.project,owner:x.owner,...(outside(x)?{who:x.wait.who}:{}),...(waitOf(x)?{wait:true}:{}),sent:x.sent||'',title:x.title,description:x.body,state:stage(x.status),due:x.due,appt:'',assigned:x.assigned,finished:x.finished||'',
   evidence:x.submission?brief(x):'',logs:x.events.map(e=>({on:e.on,owner:e.owner||x.owner,due:e.due||x.due,state:stage(e.status||x.status),body:e.action}))
  }))
  return {...s,tasks:s.tasks.concat(extras)}
 }
 function overview(s,uid,d){
  const tasks=s.tasks.filter(t=>t.owner===uid),extra=state(s).work.filter(x=>x.owner===uid&&!x.task&&x.status!=='closed')
  const mixed=[...tasks.map(t=>({t,id:t.id,title:t.title,project:t.project,owner:uid,due:t.due,assigned:t.assigned,finished:t.finished,status:t.finished?'done':t.state==='待验收'?'review':t.state==='受阻'?'blocked':t.state==='待接单'?'ready':'active'})),...extra.map(x=>({...x,sub:true}))]
  const order=z=>z.status==='blocked'?0:z.status==='review'?1:z.due&&z.due<d?2:z.status==='ready'?3:4
  const open=mixed.filter(x=>!x.finished).sort((a,b)=>order(a)-order(b)||(a.due||'9999').localeCompare(b.due||'9999'))
  const recent=mixed.filter(x=>x.finished&&x.finished>=day(d,-29)&&x.finished<=d).sort((a,b)=>b.finished.localeCompare(a.finished))
  // On time is the day it was handed in: how long the boss took to look at it is not the employee's doing.
  const handed=x=>(x.t?x.t.logs?.find(l=>(l.action==='submit'||l.action==='employee'&&l.state==='待验收')&&!l.undone&&l.owner===x.owner)?.on:x.submission?.on)||x.finished
  const dated=recent.filter(x=>x.due),onTime=dated.filter(x=>handed(x)<=x.due)
  const urgent=open.filter(x=>x.status==='blocked'||x.due&&x.due<d)
  return {open,recent,dated,onTime,urgent,assigned:mixed.filter(x=>x.assigned===d),review:open.filter(x=>x.status==='review'),ready:open.filter(x=>x.status==='ready'||x.status==='waiting'),all:mixed}
 }
 const taskStage=t=>t.state==='待接单'?(t.owner==='self'?'待办':t.sent?'等回复':'还没发'):t.state
 // One search over tasks and assignments: by person, project, keyword or reply code.
 function find(s,q={},d){
  const text=typeof q.text==='string'?q.text.trim().slice(0,2000):'',codes=codeIn(text).map(c=>c.stem)
  const words=text.replace(/GD-[A-Z0-9]+-\d+/gi,' ').split(/[\s，,。、；;：:！!？?]+/).filter(w=>w.length>=2).slice(0,30)
  const m=text?Owner.mentions(s,text):{found:[],projects:[]},people=new Set(m.found.flatMap(x=>x.ids)),places=new Set(m.projects)
  const pname=k=>s.projects.find(p=>p.id===k)?.name||'',uname=k=>k==='self'?'老板自己':s.people.find(v=>v.id===k)?.name||''
  const rows=[]
  for(const t of s.tasks){
   if(t.finished||(!q.self&&t.owner==='self'))continue
   const w=forTask(s,t.id)
   rows.push({ref:'task:'+t.id,kind:'task',id:t.id,title:t.title,owner:t.owner,ownerName:uname(t.owner),project:t.project,projectName:pname(t.project),status:w?stage(w):taskStage(t),due:t.due||'',code:w?code(w):'',said:t.said||t.description||'',
    record:t.state==='待验收'?null:w?.status==='waiting'?{type:'d-record',id:w.id}:w?null:{type:'o-result',id:t.id},work:w?.id||''})
  }
  for(const x of state(s).work){
   if(x.task||!['waiting','review','blocked'].includes(x.status))continue
   rows.push({ref:'work:'+x.id,kind:'work',id:x.id,title:x.title,owner:x.owner,ownerName:whoOf(s,x),project:x.project,projectName:pname(x.project),status:x.status==='waiting'&&!x.sent?'还没发':stage(x),...(outside(x)?{outside:true}:{}),due:x.due,code:code(x),said:x.body,record:x.status==='waiting'?{type:'d-record',id:x.id}:null,work:x.id})
  }
  const out=[]
  for(const r of rows){
   if(q.owner&&r.owner!==q.owner||q.project&&r.project!==q.project)continue
   if(q.code&&r.code.replace(/-\d+$/,'')!==String(q.code).toUpperCase().replace(/-\d+$/,''))continue
   const hay=[r.title,r.said,r.ownerName,r.projectName,r.code].join(' ').toLowerCase()
   let score=codes.includes(r.code.replace(/-\d+$/,''))?100:0
   if(people.has(r.owner))score+=10
   if(places.has(r.project))score+=10
   for(const w of words)if(hay.includes(w.toLowerCase()))score+=3
   // fuzzy (pasted replies): unsegmented text has no spaces, so count title bigrams that appear in the pasted text.
   if(q.fuzzy&&text){const low=text.toLowerCase(),tt=String(r.title||'').toLowerCase().replace(/\s+/g,'');let hit=0;for(let i=0;i<tt.length-1;i++)if(low.includes(tt.slice(i,i+2)))hit++;if(hit>=2)score+=hit}
   if(text&&!score)continue
   out.push({...r,score})
  }
  return out.sort((a,b)=>b.score-a.score||(a.due||'9999').localeCompare(b.due||'9999'))
 }
 // 「欠我东西的都有谁」「谁该催了」: a question about what is still owed, with no name or project in it (JRN-3).
 const owedAsk=t=>/欠我|欠着|谁(?:还)?(?:没|没有)(?:交|回|发)|(?:还)?(?:没|没有)交回|该催|要催|催谁|等谁|在等谁|谁(?:还)?没回|还没回(?:我|复)?/.test(String(t||''))
 // ---- 谁欠我东西: the one list every count of 等交回 comes from (home subtitle, 派出去的活, 派活页, get_today, briefs). ----
 const OWED=['还没发','等回复','进行中','待接单','等对方']
 const gap=(a,b)=>a&&b?Math.max(0,Math.round((Date.parse(b)-Date.parse(a))/86400000)):0
 // From the later of sending (or the promise day) and the last nudge (JRN-11).
 function lastPoke(x){let on=typeof x?.sent==='string'?x.sent:'';for(const n of x?.nudges||[])if(typeof n?.on==='string'&&n.on>on)on=n.on;return on}
 // Returned for changes and not told yet: the change request still has to go out.
 const resendTask=t=>!!t&&t.owner!=='self'&&!t.finished&&t.logs?.[0]?.action==='return'&&!t.sent
 // Everything handed out (or promised) and not back yet, longest silence first.
 // poke: sent two or more days ago (or nudged that long ago) and still out → 该催了.
 function owed(s,d){
  return find(s,{},d).filter(r=>r.owner!=='self'&&OWED.includes(r.status)).map(r=>{
   const x=r.work?state(s).work.find(w=>w.id===r.work):s.tasks.find(t=>t.id===r.id)
   const sent=x?.sent||'',days=gap(sent,d),late=!!r.due&&r.due<d,quiet=sent?gap(lastPoke(x),d):0
   const nudges=x?.nudges||[],nudged=nudges.some(n=>n?.on===d),wait=r.status==='等对方'
   const resend=!r.work&&resendTask(x),unsent=resend||r.status==='还没发'
   // A task said in one sentence and already 进行中 with no message on record: nothing to send, nothing to chase.
   const silent=!r.work&&!unsent&&!sent&&x?.state!=='待接单'
   const poke=!!sent&&!unsent&&quiet>=2
   const started=wait?'对方答应 '+(days?days+' 天了':'是今天'):days?'发出 '+days+' 天':'今天发出，'
   const note=resend?'退回修改，还没告诉对方':unsent?'还没发出去':silent?r.status:started+(quiet>=2?(wait?'，':'没回，')+'该催了':quiet<days?(wait?'，':'没回，')+(quiet?quiet+' 天前':'今天')+'催过':wait?'':'还没回')
   return {...r,sent,days,quiet,nudged,nudges:nudges.length,late,wait,resend,unsent,silent,poke,note}
  }).sort((a,b)=>Number(b.late)-Number(a.late)||b.days-a.days||(a.due||'9999').localeCompare(b.due||'9999'))
 }
 // The 催一下 sentence. 等对方 reminds them what they promised: 「你答应的「X」，原定…，现在进展怎么样？」.
 function nudge(s,x,d){
  const name=x.owner==='self'?'':whoOf(s,x)?whoOf(s,x)+'，':''
  const md=v=>Number(v.slice(5,7))+'月'+Number(v.slice(8))+'日'
  if(waitOf(x)||/^你答应的：/.test(x.body||''))return name+'你答应的「'+x.title+'」，'+(x.due?'原定'+md(x.due)+(x.due<d?'':'给我')+'，':'')+'现在进展怎么样？'
  return name+'「'+x.title+'」现在怎么样了？'+(x.due&&x.due<d?'原定'+md(x.due)+'，':'')+'做完直接回我就行，有困难也跟我说。'
 }
 // What each number in home().counts means, for anyone who shows or forwards them (get_today, docs).
 const countNotes={title:'首页要看的事一共几件（等你验收 + 进度受阻 + 你来决定）',review:'等你验收',blocked:'进度受阻：卡住了，或派出去过了截止日还没交回',decide:'你来决定：老板自己的事、今天到期或没定日期的待办',
  waiting:'等交回：派出去或对方答应了、还没交回的事（不含上面已经列出的）',unsent:'等交回里还没把消息发出去的',promised:'等交回里对方自己答应的（等对方）',poke:'该催了：发出或答应两天以上、两天内没催过',
  late:'等交回里已经过了截止日的（和每条上的 late 同一口径）',avail:'待分派：工作反馈、待核实经验、要补的资料等，还没派给谁的',held:'点了「明天再看」暂时收起的事',inbox:'待你确认的提议'}
 // The only source for home numbers: title = review + blocked + decide, every number is a list length.
 // owed = what is still out and not already a card above; counts.waiting is its length (首页「N 条等交回」).
 function home(s,d){
  const sum=Owner.summary(s,d),box=inbox(s,d),sections={review:[],blocked:[],decide:[]}
  const pname=k=>s.projects.find(p=>p.id===k)?.name||''
  for(const t of sum.focus){
   const section=t.state==='待验收'?'review':t.owner!=='self'&&(t.state==='受阻'||t.due&&t.due<d)?'blocked':'decide'
   sections[section].push({ref:'task:'+t.id,kind:'task',id:t.id,title:t.title,owner:t.owner,project:t.project,projectName:pname(t.project),due:t.due||'',state:t.state,work:forTask(s,t.id)?.id||'',section})
  }
  for(const x of state(s).work){
   if(x.task)continue
   const section=x.status==='review'?'review':x.status==='blocked'||x.status==='waiting'&&x.due<d?'blocked':''
   if(section)sections[section].push({ref:'work:'+x.id,kind:'work',id:x.id,title:x.title,owner:x.owner,...(outside(x)?{who:x.wait.who}:{}),project:x.project,projectName:pname(x.project),due:x.due,state:stage(x),work:x.id,section})
  }
  for(const j of sum.mine)sections.decide.push({ref:'todo:'+j.id,kind:'todo',id:j.id,title:j.title||j.body,owner:'self',project:'',projectName:'',due:j.due||'',state:'待办',work:'',section:'decide'})
  const items=[...sections.review,...sections.blocked,...sections.decide]
  const shown=new Set(items.map(i=>i.ref))
  // The order of the 派出去的活 panel: still to send, then 该催了, then the longest since sent; 进行中 with nothing sent last.
  const out=owed(s,d).filter(r=>!shown.has(r.ref)).sort((a,b)=>Number(b.unsent)-Number(a.unsent)||Number(b.poke)-Number(a.poke)||Number(a.silent)-Number(b.silent)||String(a.sent).localeCompare(String(b.sent))||(a.due||'9999').localeCompare(b.due||'9999'))
  const open=(s.inbox||[]).filter(x=>x.status==='open').length
  return {items,sections,owed:out,counts:{title:items.length,review:sections.review.length,blocked:sections.blocked.length,decide:sections.decide.length,
   avail:box.avail.length,waiting:out.length,unsent:out.filter(r=>r.unsent).length,promised:out.filter(r=>r.wait).length,poke:out.filter(r=>r.poke).length,late:out.filter(r=>r.late).length,held:sum.held.length,inbox:open},
   badges:{dispatch:box.avail.length+box.review.length,inbox:open}}
 }
 return {countNotes,owedAsk,owed,nudge,lastPoke,resendTask,waitOf,outside,whoOf,backs,init,state,ledger,find,home,match,normalize,live,lookup,forTask,specs,stage,inbox,exposed,code,canReceive,fields,brief,parseReply,isPlain,plain,response,apply,sync,message,broadcast,overview,sources,files}
})()
