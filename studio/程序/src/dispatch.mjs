// The boss chooses the recipient and shareable request. A receipt can never publish a skill.
import {Owner} from './owner.mjs'
export const Dispatch=(()=>{
 const day=(x,n)=>new Date(Date.parse(x+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
 const ok=(v,msg)=>{if(!v)throw Error(msg)}
 const str=(x,max,optional=false)=>{ok(typeof x==='string'&&x.length<=max&&(optional||x.trim()),'请检查输入，最多 '+max+' 字');return x.trim()}
 const get=(arr,id)=>{const x=arr.find(v=>v.id===id);ok(x,'找不到原记录，请刷新后查看');return x}
 const specs={
  feedback:{label:'核实反馈',icon:'notebook-pen',cue:'沟通后，把实际情况和准备怎么处理告诉我。',fields:[['result','实际情况','对方遇到了什么？核实后有什么不同？'],['next','处理结果或下一步','已经解决了什么，还有什么要跟进？'],['proof','依据或原话','例如回访日期、单号或脱敏原话。',true]]},
  improve:{label:'改进流程',icon:'refresh-cw',cue:'找出容易返工的一步，给一个下次能直接照做的办法。',fields:[['issue','哪里最费事','说一个实际遇到的例子。'],['result','你建议下次怎么做','具体到哪个环节、谁做什么、如何检查。'],['edge','哪些情况不要照搬','反例、限制，或需要补充的条件。',true]]},
  asset:{label:'整理资料',icon:'layers',cue:'请整理最终版本，说明能复用什么、文件在哪里。',fields:[['name','资料名称和版本','例如接待区长桌模型 v03'],['result','用途和限制','适用场景、可复用部分和需要重新核对的地方。'],['proof','文件位置或交付方式','共享盘位置、交付编号，或说明文件会另发微信。',true]]},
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
 const stage=x=>({waiting:'等回复',review:'待验收',blocked:'遇到困难',done:'已收好',closed:'已撤回'})[x.status]
 const cleanLine=t=>t.trim().replace(/[，。！？；、,.!?\s]+$/g,'')
 function cleanRequest(s,t,v){
  const names=[person(s,t.owner)?.name,person(s,t.owner)?.nick].filter(Boolean)
  let req=cleanLine(v)
  for(const n of names)if(req.startsWith(n)&&req.length>n.length){req=req.slice(n.length).replace(/^[，,。 ：:、]+/,'');break}
  const matched=req.match(/^(今天|明天|后天)(?=(?:请|帮|把|将|确认|核对|安排|整理|发|跟进|做|去|完成|提交|更新|交|联系|来|回|到|给|找|检查|，|、| ))/)
  if(t.due&&matched&&t.assigned&&day(t.assigned,['今天','明天','后天'].indexOf(matched[1]))===t.due){
   req=req.slice(2).replace(/^[，、 ]+/,'')
  }
  return req||cleanLine(v)
 }
 function message(s,t,d,follow=false){
  const name=get(s.people,t.owner).name,proj=get(s.projects,t.project).name
  const deadline=t.due?Number(t.due.slice(5,7))+'月'+Number(t.due.slice(8))+'日':''
  const latest=t.logs.find(x=>!x.undone),mod=latest?.action==='return'
  const subject=cleanLine(t.title)
  if(mod)return name+'，「'+proj+'」的'+subject+'麻烦再改一下。\n'+cleanLine(latest.body)+'。\n改好后把新版发我，谢谢。'
  if(follow){
   return name+'，'+(subject.includes(proj)?'':'「'+proj+'」的')+subject+'，目前进展怎么样？'+(t.state==='受阻'?'还差什么条件，需要我协调什么？':'有需要我配合的地方吗？')
  }
  let req=cleanLine(t.description||t.title)
  const canonical=t.title===t.description||t.title.endsWith('…')&&t.description.startsWith(t.title.slice(0,-1))
  const prefix=req.includes(proj)&&canonical?'':'「'+proj+'」'
  if(canonical)req=cleanRequest(s,t,req)
  const head=name+'，'+(prefix?prefix+'这个项目，':'')+(canonical?(req.startsWith('请')||req.startsWith('麻烦')?'':'麻烦你')+req:'麻烦你'+subject)
  const detail=canonical||cleanLine(t.title)===req?'':'\n'+req+'。'
  const date=deadline?(t.due<d?'原定'+deadline+'，请告诉我现在进展和预计完成时间。':t.due===d?'请今天把结果发我。':'请最晚'+deadline+'把结果发我。'):'做完把结果发我。'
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
  return {avail,parked,review,waiting,done,closed:r.work.filter(x=>x.status==='closed'),late:waiting.filter(x=>x.due<d)}
 }
 const code=x=>'GD-'+x.id.replace(/[^a-zA-Z0-9]/g,'').slice(-9).toUpperCase()+'-'+x.round
 function fields(kind,problem){return problem?blocked:specs[kind].fields}
 function exposed(x){
  return {format:'studio.card/1',code:code(x),label:specs[x.kind].label,title:x.title,body:x.body,due:x.due,correct:x.correct||'',expires:x.expires,fields:fields(x.kind,false),blocked}
 }
 function broadcast(s,x,url=''){
  const personName=x.owner==='self'?'':get(s.people,x.owner).name+'，'
  const due=Number(x.due.slice(5,7))+'月'+Number(x.due.slice(8))+'日'
  const footer=url?'请打开填写页交回，遇到困难直接在里面说。\n'+url:'可以用配套的填写页，也可以直接在微信按下面几项回我。'
  const short=x.kind==='task'&&x.title===x.body,subject=short?cleanRequest(s,x,x.body):x.title
  const line=short?personName+(/^(请|麻烦)/.test(subject)?'':'麻烦你')+subject+'，最晚'+due+'交给我。':personName+'麻烦帮我处理一下「'+x.title+'」，最晚'+due+'回复。'
  return [line,x.title===x.body?'':x.body,x.correct?'这次请补充：'+x.correct:'',footer,...(url?[]:['【回单 '+code(x)+'】',...fields(x.kind,false).map(a=>a[1]+(a[3]?'（选填）':'')+'：')])].filter(Boolean).join('\n')
 }
 function response(kind,data){
  ok(data&&typeof data==='object'&&!Array.isArray(data),'请填写结果')
  const problem=data.blocked===true,answers={}
  for(const [k,l,,optional]of fields(kind,problem)){
   ok(optional||typeof data.answers?.[k]==='string'&&data.answers[k].trim(),'请填写「'+l+'」')
   answers[k]=str(data.answers?.[k]||'',1200,!!optional)
  }
  return {blocked:problem,answers}
 }
 const isPlain=v=>!!v?.trim()&&!/^[\s]*[\[{]|【\s*回单|GD-[A-Z0-9]+-/i.test(v)
 function plain(x,text,d){
  ok(canReceive(x,d),'该工作已经交回或过期，请重新核对')
  ok(isPlain(text),'请保留回单编号以便核对')
  return {blocked:false,plain:true,answers:{result:str(text,1200)}}
 }
 function parseReply(text,x){
  const clean=str(text,10000).replace(/\r/g,'')
  if(clean[0]==='{'){
   const data=JSON.parse(clean)
   ok(data.format==='studio.reply/2'&&data.code===code(x),'回单不属于这项工作，或已退回补充')
   return response(x.kind,data)
  }
  const match=clean.match(/【回单 ([A-Z0-9-]+)】/)
  ok(match&&match[1]===code(x),'请粘贴含本次回单编号的回复，或选择手动记录')
  const raw=clean.slice(match.index+match[0].length).trim(),blocked=raw.startsWith('遇到困难')
  const answers={},rows=fields(x.kind,blocked)
  let current=''
  for(const line of raw.split('\n')){
   const row=rows.find(([,k])=>[k+'：',k+':',k+'（选填）：',k+'（选填）:'].some(prefix=>line.trim().startsWith(prefix)))
   if(row){current=row[0];answers[current]=line.trim().replace(/^[^：:]+[：:]/,'').trim()}
   else if(current)answers[current]+='\n'+line
  }
  return response(x.kind,{answers,blocked})
 }
 const brief=(x,r=x.submission)=>fields(x.kind,r.blocked).map(([k,l])=>r.answers[k]?l+'：'+r.answers[k]:'').filter(Boolean).join('\n')
 const canReceive=(x,d)=>x?.status==='waiting'&&x.expires>=d
 function rotate(x,d){
  if(x.submission){x.history.unshift({submission:x.submission,round:x.round,owner:x.owner,correct:x.correct||''});x.submission=null}
  x.round++;x.status='waiting';x.expires=day(x.due>d?x.due:d,7)
 }
 const changeLog=(t,d,body,action,extra={})=>t.logs.unshift({on:d,state:t.state,due:t.due,appt:t.appt,owner:t.owner,evidence:t.evidence,body,action,...extra})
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
  const x={id,owner,project,kind,source:src?.key||'',task:t?.id||'',caseId:src?.caseId||'',version:src?.version||'',sourceAsset:src?.asset||'',title:str(c.title,120),body:str(c.body,1500),due,created:d,assigned:d,round:1,status:'waiting',history:[],events:[],correct:'',expires:day(due,7)}
  if(c.jot){const jot=get(s.office?.jots||[],c.jot);ok(!jot.closed,'这条随手记已处理');jot.closed=d;jot.dispatch=x.id}
  stamp(x,d,'已准备填写页')
  r.work.unshift(x)
  return x
 }
 function record(s,c,d,id,x,via='老板登记'){
  ok(canReceive(x,d)&&c.code===code(x)&&person(s,x.owner),'回单已交回、已过期或换了负责人，请刷新')
  const r=response(x.kind,c)
  r.on=d;r.via=via;r.id=id;r.owner=x.owner
  if(c.file){
   ok(/^blob_[a-zA-Z0-9_-]+$/.test(c.file),'未收到附件')
   r.file=c.file;r.filename=str(c.filename,170);ok(!/[\/\\:\u0000-\u001f]/.test(r.filename)&&/\.(?:pdf|jpe?g|webp|png|txt|dxf|dwg|obj|blend|glb|fbx|skp)$/i.test(r.filename),'此附件名称或格式不支持')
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
 function accept(s,x,d,id){
  const r=x.submission
  ok(x.status==='review'&&r&&!r.blocked,'还没有可验收的结果')
  const full=brief(x)
  const project=x.project&&get(s.projects,x.project)
  const file=r.file||'',name=r.filename||''
  if(project&&(file||x.kind==='asset')){
   const kind=/\.(?:obj|blend|glb|fbx|skp)$/i.test(name)?'模型':/\.(?:dxf|dwg|pdf)$/i.test(name)?'设计图':/\.(?:png|webp|jpe?g)$/i.test(name)?'效果图':x.kind==='asset'?'风格笔记':'材料'
   const a={id:'receipt_'+id,project:x.project,art:project.art,kind,colors:[],room:'员工交付',title:(r.answers.name||name||x.title).slice(0,100),ver:'回单-'+code(x).slice(3),body:full.slice(0,1800),avoid:'仅限本项目使用，跨项目引用需另行核实。',rights:'禁止复用',path:'',file,filename:name,created:d,prev:'',dispatch:x.id}
   s.assets.unshift(a);x.asset=a.id
  }
  if(x.task){
   const t=get(s.tasks,x.task)
   ok(!t.finished&&t.state==='待验收'&&t.owner===x.owner,'原工作状态已变')
   t.state='已完成';t.finished=d;t.appt='';t.evidence=full;t.proof=x.asset||''
   changeLog(t,d,'已验收员工回单','accept',{dispatch:x.id,...(x.asset?{fileId:x.asset}:{})})
  }
  if(x.project)s.notes.unshift({id,project:x.project,body:x.title+'\n'+full,source:'已验收 · '+specs[x.kind].label,created:d,dispatch:x.id})
  if(x.caseId){
   const evidence=get(s.practice.cases,x.caseId)
   evidence.handled=x.id
   evidence.checks=[...(evidence.checks||[]),{id:x.id,on:d,who:x.owner,body:full}]
  }
  x.status='done';x.finished=d;stamp(x,d,'老板已验收')
 }
 function apply(s,c,d,id,via){
  const db=state(s)
  let msg='',item=null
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
  }else{
   item=lookup(s,c.id)
   ok(live(item),'这项工作已经结束')
   if(c.type==='d-reply'){
    record(s,c,d,id,item,via);msg=item.status==='blocked'?'已记下困难':'已收回，等待验收'
    if(c.acceptNow===true&&(!via||via==='老板登记')){accept(s,item,d,id);msg='回单已经验收，已保留处理结果'}
   }else if(c.type==='d-accept'){
    accept(s,item,d,id);msg='已验收，结果和来源已保留'
   }else if(c.type==='d-back'){
    ok(item.status==='review'||item.status==='blocked','还没收到回单')
    const body=str(c.body,800)
    if(item.task){
     const t=get(s.tasks,item.task),previous=t.evidence
     t.state='进行中';t.evidence='';t.proof=''
     changeLog(t,d,body,'return',{previous,decision:id})
    }
    rotate(item,d);item.correct=body;stamp(item,d,'退回补充',body);msg='已保留原稿，请转发新版要求'
   }else if(c.type==='d-reassign'){
    ok(c.owner!==item.owner&&person(s,c.owner),'请选择另一位在岗员工')
    if(item.task){
     const t=get(s.tasks,item.task)
     t.owner=c.owner;t.state='待接单';t.assigned=d;t.evidence='';t.proof=''
     changeLog(t,d,'更换负责人，旧填写页失效','reassign')
    }
    rotate(item,d);item.owner=c.owner;item.assigned=d;stamp(item,d,'换人处理');msg='旧填写页已失效'
   }else if(c.type==='d-renew'){
    ok(item.status==='waiting','请先处理现有回单')
    rotate(item,d);stamp(item,d,'重新生成填写页');msg='已生成新的填写页，旧链接失效'
   }else if(c.type==='d-close'){
    ok(item.status==='waiting','已有回单，先核对结果或退回补充')
    item.status='closed';item.closed=d;stamp(item,d,'已撤回填写页')
    msg=item.task?'已撤回填写页，原工作保留':'已撤回填写页，原反馈保留'
   }else throw Error('未知分派操作')
  }
  return {msg,pid:item?.project||'',doc:item?.task||'',who:item?.owner||''}
 }
 function sync(s,c,d,id){
  const r=state(s)
  for(const x of r.work.filter(live)){
   const t=x.task?s.tasks.find(v=>v.id===x.task):null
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
   }else if(t&&c.id===t.id&&['o-update','o-result','progress','o-return','o-undo','cancelDate','book'].includes(c.type)){
    x.status='closed';x.closed=d;stamp(x,d,'原工作已变更，旧填写页失效')
   }
  }
 }
 function ledger(s){
  const stage=k=>({waiting:'待接单',review:'待验收',blocked:'受阻',done:'已完成',closed:'已撤回'})[k]
  const extras=state(s).work.filter(x=>!x.task&&x.status!=='closed').map(x=>({
   id:x.id,order:x.id,project:x.project,owner:x.owner,title:x.title,description:x.body,state:stage(x.status),due:x.due,appt:'',assigned:x.assigned,finished:x.finished||'',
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
  const dated=recent.filter(x=>x.due),onTime=dated.filter(x=>x.finished<=x.due)
  const urgent=open.filter(x=>x.status==='blocked'||x.due&&x.due<d)
  return {open,recent,dated,onTime,urgent,assigned:mixed.filter(x=>x.assigned===d),review:open.filter(x=>x.status==='review'),ready:open.filter(x=>x.status==='ready'||x.status==='waiting'),all:mixed}
 }
 return {init,state,ledger,live,lookup,forTask,specs,stage,inbox,exposed,code,canReceive,fields,brief,parseReply,isPlain,plain,response,apply,sync,message,broadcast,overview,sources}
})()
