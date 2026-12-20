// Read the same project ledger. Daily operations never send messages or authorize model use.
export const Owner=(()=>{
 const add=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
 const ok=(p,s)=>{if(!p)throw Error(s)}
 const get=(a,k)=>{const v=a.find(t=>t.id===k);ok(v,'这条记录已变化，请刷新后查看');return v}
 const txt=(x,n=1000,optional=false)=>{ok(typeof x==='string'&&(optional||x.trim())&&x.length<=n,'请写下具体内容，最多 '+n+' 字');return x.trim()}
 const date=x=>{ok(typeof x==='string'&&(!x||/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&add(x,0)===x),'请核对日期');return x}
 const rank=t=>t.state==='待验收'?0:t.state==='受阻'?1:t.owner==='self'?2:3
 const ordered=(a,b)=>rank(a)-rank(b)||(a.due||'9999').localeCompare(b.due||'9999')
 const memo=s=>s.office||{later:{},jots:[],decisions:[]}
 const validLater=(s,t)=>{const a=memo(s).later[t.id];return a&&a.step===t.logs.length?a:null}
 const callout=(t,d)=>t.state==='待验收'||t.state==='受阻'||(t.owner==='self'&&(!t.due||t.due<=d||t.appt===d))||!!(t.due&&t.due<d)
 function summary(s,d){
  const active=s.tasks.filter(t=>!t.finished),focus=[],held=[],routine=[]
  for(const t of active){
   const later=validLater(s,t)
   if(later&&later.until>d)held.push(t)
   else if(later||callout(t,d))focus.push(t)
   else routine.push(t)
  }
  const recent=s.tasks.filter(t=>t.finished&&t.finished>=add(d,-6)&&t.finished<=d)
  const next=active.filter(t=>t.appt&&t.appt>=d&&t.appt<=add(d,6)).sort((a,b)=>a.appt.localeCompare(b.appt))
  return {active,focus:focus.sort(ordered),held,routine:routine.sort(ordered),recent,next,
   assigned:active.filter(t=>t.owner!=='self'&&t.assigned===d),pending:active.filter(t=>t.state==='待验收'),delayed:active.filter(t=>t.due&&t.due<d),jots:memo(s).jots.filter(x=>!x.closed)}
 }
 function infer(s,text,d){
  const name=text.trim(),ps=s.projects.filter(p=>!p.closed&&name.includes(p.name)),us=s.people.filter(v=>!v.left&&[v.name,v.nick].some(n=>n&&n.length>=2&&name.includes(n)))
  const due=new Set()
  let invalid=false
  const rel={今天:0,今日:0,今晚:0,今早:0,明天:1,明早:1,明晚:1,明日:1,后天:2,大后天:3}
  for(const x of name.matchAll(/大后天|后天|今天|今日|今晚|今早|明天|明早|明晚|明日/g))due.add(add(d,rel[x[0]]))
  for(const x of name.matchAll(/(下|本|这)?(?:周|星期)([一二三四五六日天])/g)){
   const day=1+'一二三四五六日天'.indexOf(x[2].replace('天','日')),now=new Date(d+'T00:00:00Z').getUTCDay()||7
   const offset=(day-now)+(x[1]==='下'?7:!x[1]&&day<now?7:0)
   if(offset<0)invalid=true;else due.add(add(d,offset))
  }
  for(const x of name.matchAll(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]?/g)){
   const v=(x[1]||d.slice(0,4))+'-'+x[2].padStart(2,'0')+'-'+x[3].padStart(2,'0')
   try{date(v);if(v<d)invalid=true;else due.add(v)}catch{invalid=true}
  }
  const conflict=/(暂时?不|先别|暂缓|不要|取消|不必|已经|已完成|不用|别再|别让|改天|未确定|作废|等通知)/.test(name)
  const self=/提醒我|我来|我负责|我自己/.test(name)
  const owner=conflict||us.length>1||us.length&&self?'':self?'self':us[0]?.id||''
  const issue=conflict?'看起来像变更或说明，先记下来。':us.length>1||us.length&&self?'提到了多个人，请选一位负责人。':ps.length>1?'提到了多个项目，请选一个。':invalid||due.size>1?'日期不明确，请核对。':''
  return {project:ps.length===1?ps[0].id:'',owner,due:invalid||due.size!==1||conflict?'':[...due][0],issue}
 }
 function lessons(s,pid=''){
  const out=[]
  for(const t of s.tasks){
   if(!t.finished||pid&&t.project!==pid)continue
   const corrections=t.logs.filter(l=>l.action==='return'&&!l.undone)
   if(!corrections.length||!t.evidence)continue
   const change=corrections[0]
   out.push({id:t.id,project:t.project,title:t.title,reason:change.body,earlier:change.previous||'',result:t.evidence,on:t.finished,owner:t.owner})
  }
  return out.sort((a,b)=>b.on.localeCompare(a.on))
 }
 function apply(s,c,d,id){
  const panel=s.office||(s.office=memo(s))
  let msg='',pid='',doc='',who=''
  const note=(t,body,action,m={})=>{
   t.logs.unshift({on:d,body,state:t.state,due:t.due,appt:t.appt,owner:t.owner,evidence:t.evidence,action,...m})
   delete panel.later[t.id]
  }
  const project=k=>{const z=get(s.projects,k);ok(!z.closed,'项目已交付，请选择进行中的项目');return z}
  if(c.type==='o-project'){
   const name=txt(c.name,65)
   ok(!s.projects.some(x=>x.name===name),'已经有同名项目，直接打开即可')
   s.projects.unshift({id,name,owner:'self',refs:[],closed:'',created:d,updated:d,type:'其他',size:null,phase:'需求沟通',style:'',palette:'',brief:txt(c.brief||'',1200,true),next:'',art:s.projects.length%6})
   pid=id;msg='已建立「'+name+'」'
  }else if(c.type==='o-entry'){
   const body=txt(c.body,1200),owner=c.owner||'',due=date(c.due||'')
   if(c.project)pid=project(c.project).id
   if(owner){
    ok(pid,'选择一个项目，或改为只记下来')
    const person=owner==='self'?null:get(s.people,owner);ok(!person?.left,'请选在岗员工')
    const title=body.length>100?body.slice(0,99)+'…':body
    s.tasks.unshift({id,title,owner,project:pid,state:'待接单',assigned:d,description:body,finished:'',evidence:'',appt:'',due,
     logs:[{on:d,body,state:'待接单',owner,due,appt:'',action:'capture'}]})
    who=owner;doc=id;msg=person?'已记到'+person.name+'名下，消息尚未发送':'已加入我的待办'
   }else{
    if(pid)s.notes.unshift({id,project:pid,body,source:'随手记',created:d})
    panel.jots.unshift({id,project:pid,body,on:d,closed:''})
    msg=pid?'已记入项目动态':'已存入随手记'
   }
   if(c.jot){
    const source=get(panel.jots,c.jot);ok(!source.closed&&owner,'原记录已处理，或尚未指定负责人')
    source.closed=d;source.link=id
   }
  }else if(c.type==='o-tidy'){
   const entry=get(panel.jots,c.id);entry.closed=entry.closed?'':d;msg=entry.closed?'已收起，原记录保留':'已重新显示'
  }else{
   const t=get(s.tasks,c.id)
   doc=t.id;pid=t.project;who=t.owner;project(pid)
   if(c.type==='o-undo'){
    const old=panel.decisions.find(x=>x.id===c.key&&x.task===doc)
    ok(old&&!old.undone&&t.logs[0]?.decision===c.key,'这件事后来有了新进展，请打开查看')
    const restored=old.before
    ok(!restored.owner||restored.owner==='self'||!get(s.people,restored.owner).left,'原负责人已离岗，请重新安排')
    Object.assign(t,restored)
    const index=t.logs.findIndex(x=>x.decision===c.key)
    t.logs[index].undone=d;old.undone=d;note(t,'撤回上次处理，恢复原进度','undo');msg='已撤回，原进度已恢复'
   }else{
    ok(!t.finished,'此事已经办完')
    if(c.type==='o-later'){
     if(c.reset){delete panel.later[doc];msg='已放回今天'}
     else{panel.later[doc]={until:add(d,1),step:t.logs.length};msg='明天再看，原截止日不变'}
     pid=''
    }else{
     const prior={state:t.state,owner:t.owner,finished:t.finished,evidence:t.evidence,appt:t.appt,due:t.due,proof:t.proof||''}
     let body='',action=''
     if(c.type==='o-approve'){
      ok(t.state==='待验收'&&t.evidence,'还没有可核对的交付记录')
      action='accept';body='已核对交付，验收通过';msg='验收通过，已记入项目和员工记录'
      t.finished=d;t.state='已完成';t.appt=''
     }else if(c.type==='o-return'){
      ok(t.state==='待验收'&&t.evidence,'只可退回待验收的结果')
      action='return';body=txt(c.body,900);msg='已记下修改要求，未发送消息'
      t.state='进行中';t.evidence='';t.proof=''
     }else if(c.type==='o-result'){
      ok(t.state!=='待验收','已有待验收记录')
      action='submit'
      if(c.file){
       ok(typeof c.file==='string'&&/^blob_[a-zA-Z0-9_-]+$/.test(c.file),'附件尚未保存')
       const filename=txt(c.filename,250),kind=/\.(?:obj|blend|fbx|glb|skp|3dm)$/i.test(filename)?'模型':/\.(?:jpg|jpeg|webp|png)$/i.test(filename)?'效果图':/\.(?:dxf|dwg|pdf)$/i.test(filename)?'设计图':'材料'
       body=txt(c.body||'',1200,true)||'已提交 '+filename
       const previous=t.logs.find(l=>l.fileId&&!l.undone)?.fileId
       const prev=s.assets.find(a=>a.id===previous&&a.kind===kind&&!s.assets.some(r=>r.prev===a.id))
       const v=t.logs.filter(l=>l.fileId).length+1
       t.proof='file_'+id
       s.assets.unshift({id:t.proof,project:pid,art:project(pid).art,kind,colors:[],room:'交付记录',title:filename.slice(0,100),ver:String(v).padStart(2,'0'),body,avoid:'仅限本项目核对。',rights:'禁止复用',path:'',file:c.file,filename,created:d,prev:prev?.id||''})
      }else{body=txt(c.body,1200);t.proof=''}
      t.evidence=body;t.state='待验收';msg='交付已记录，等待验收'
     }else if(c.type==='o-decide'){
      ok(t.owner==='self'&&t.state!=='待验收','请先核实负责人')
      action='decide';body=txt(c.body,1200);t.evidence=body;t.state='已完成';t.finished=d;t.appt='';msg='已记下决定，这件事已办完'
     }else if(c.type==='o-update'){
      action='update';body=txt(c.body,1200);t.state=c.blocked?'受阻':'进行中';msg='进展已更新'
     }else throw Error('不支持此操作')
     note(t,body,action,{decision:id,previous:prior.evidence,previousFile:prior.proof,...(action==='submit'&&t.proof?{fileId:t.proof}:{})})
     panel.decisions.unshift({id,on:d,task:doc,action,before:prior,undone:''})
    }
   }
  }
  return {msg,pid,doc,who}
 }
 return {summary,infer,validLater,lessons,apply,memo}
})()
