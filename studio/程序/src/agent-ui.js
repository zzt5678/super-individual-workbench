// Interactive entry for independent local services. Only explicit button actions can start or change anything.
const AgentUI=(()=>{
 let data=null,selected='drawings',scope='owner',draft='',q='',plan=null,message='',error='',busy='',report=null
 let shortcut='',files=[],result=null,picture=null,table=null,timer=null,epoch=0,fromEntry=null
 const seat=()=>served&&localSeat&&!showcase&&space==='private'&&location.hostname==='127.0.0.1'
 const refresh=()=>Settings.refresh('agent')
 const btn=(label,op,cls='plain',icon='',disabled=false)=>b(label,'set:agent:'+op,cls,icon,(busy||disabled)?'disabled':'')
 const post=(path,body={},opts={})=>api('agent/'+path,{method:'POST',body,timeout:50000,...opts})
 const active=()=>data?.tools.find(x=>x.id===selected)
 const states={new:'未启用',running:'正在检查',ready:'可用',stopped:'已暂停',interrupted:'待恢复'}
 const steps={inspect:'检查本机',install:'安装离线组件',configure:'生成本机配置',integrity:'核对文件',start:'启动服务',verify:'运行样例',pdf:'读取两份 PDF', 'page-match':'核实 A-103 位于第 2 页并打开原页','row-match':'核实三类异常和正常样本',load:'恢复已保存的资料',verified:'验收通过',fault:'检查失败',retained:'保留原服务',halted:'任务已停止',rules:'按规则修复',history:'复用成功经验',model:'模型建议','model-fallback':'模型未提供可用动作，改用本机方案'}
 const details={integrity:'文件校验未通过',exited:'服务退出',timeout:'响应超时',verify:'样例未通过',start:'启动失败',missing:'组件缺失',storage:'目录不可用或空间不足',replace:'从安装包恢复',retry:'重新启动',cancelled:'已停止',incompatible:'版本不兼容',unavailable:'当前系统不支持',internal:'未完成'}
 const problems={duplicate:'编号重复',date:'日期无效',owner:'缺负责人',missing:'缺编号',shape:'列数不一致'}
 const tip=(t,w=false)=>'<p class="agTip'+(w?' warnText':'')+'">'+h(t)+'</p>'
 const controls=html=>'<div class="agControls">'+html+'</div>'
 const title=(text,control='')=>'<div class="agTitle"><strong>'+h(text)+'</strong>'+control+'</div>'
 const scopeName=()=>s.projects.find(x=>x.id===scope)?.name||'个人资料'
 const focus=()=>{if(view===11)$('set-agent')?.scrollIntoView({block:'start'})}
 function hidePage(){if(picture?.url)URL.revokeObjectURL(picture.url);picture=null}
 function clear(){hidePage();files=[];table=result=plan=null;message=error=''}
 function leave(){
  epoch++;clearTimeout(timer);clear();data=report=null;shortcut=draft=q=busy='';scope='owner';fromEntry=null
 }
 const listFiles=async()=>{
  if(active()?.id==='drawings'&&active().status==='ready'){
   const expected=scope,rev=epoch
   const v=await post('drawings/list',{scope})
   if(expected===scope&&rev===epoch)files=v.files
  }
 }
 function schedule(){
  clearTimeout(timer)
  if(!data?.tools.some(x=>x.status==='running')||!seat()||view!==11)return
  timer=setTimeout(async()=>{
   try{await load()}catch{error='无法刷新任务结果，请点刷新状态。'}refresh()
  },700)
 }
 async function load(){
  if(!seat())return
  const rev=epoch,r=await api('agent')
  if(rev!==epoch||!seat())return
  data=r
  if(fromEntry){
   draft=fromEntry.body;scope=fromEntry.scope;fromEntry=null
   if(openVault(draft))return
   plan=await post('plan',{text:draft,model:''})
   if(rev!==epoch)return
   if(plan.id!=='ask')selected=plan.id
   q=plan.q
  }
  if(scope!=='owner'&&!s.projects.some(x=>x.id===scope))scope='owner'
  await listFiles();schedule()
 }
 function input(id,label,value,placeholder,len=120){
  return '<input aria-label="'+h(label)+'" id="ag-'+id+'" type="text" value="'+h(value)+'" maxlength="'+len+'" autocomplete="off" placeholder="'+h(placeholder)+'">'
 }
 function openVault(v){
  if(!data?.dayProject||!seat()||!/(微信资料库|微信.*(记录|会话|消息|检索|只读)|(查|看|检索).*微信|yichen-wechat-local-vault)/i.test(v))return false
  location.assign('/projects/wechat');return true
 }
 function choose(){
  return '<div class="agPrompt"><div class="agField">'+input('intent','要办的事',draft,'例如，帮我找图号 A-103，或检查任务清单',300)+btn('找工具','plan','plain','arrow-right')+'</div>'+
   (data.model?btn('让 '+data.model.name+' 判断','model','link','sparkles'):'')+'</div>'+
   (data.phrases.length?controls('<small>常用指令</small>'+data.phrases.map((x,i)=>btn(x.label,'use:'+i,'link')).join('')):'')+
   (plan?'<div class="agPlan">'+(plan.id==='ask'?tip('我能帮你搜索图纸、核对任务表。其他需要可以打开更多本机工具。'):
    tip((plan.via==='model'?'模型建议 · ':plan.via==='learned'?'按你的习惯 · ':'本机匹配 · ')+plan.steps.join(' → ')))+'</div>':'')+
   '<div class="agChoices" role="group" aria-label="选择工具">'+data.tools.map(t=>
    '<button type="button" class="agChoice" data-act="set:agent:pick:'+h(t.id)+'" aria-pressed="'+(t.id===selected)+'" '+(busy?'disabled':'')+'>'+ic(t.id==='drawings'?'file-image':'clipboard-check')+
    '<span>'+h(t.name)+'</span><small class="'+(t.status==='ready'?'msOK':'')+'">'+h(t.available?states[t.status]:'暂不支持')+'</small></button>').join('')+'</div>'
 }
 function startup(t){
  const j=t.run,running=t.status==='running',ready=t.status==='ready'
  const intro=t.id==='drawings'?'两份内置样张会先验证图号、页码和预览。启用后，只读取你选中的 PDF。':'用一份虚构清单校验重复编号、负责人和日期。启用后可以直接选择 CSV。'
  const action=t.status==='interrupted'?'恢复并验证':t.status==='stopped'?'重新启用':'一键启用'
  const progress=running?'<div class="agProgress" role="status">'+ic('activity')+h(steps[j?.steps.at(-1)?.key]||'正在准备…')+btn('停止','cancel','link')+'</div>':''
  const fail=j?.stage==='failed'&&!running?tip((details[j.cause]||'验收未完成')+(ready?'。旧服务仍可用。':'。请重试或从本机包恢复。'),true):''
  const proof=t.id==='drawings'?'A-103 已定位至样张第 2 页':'样例的 3 类异常均已检出'
  return '<div class="agIntro">'+
   (ready&&j?.stage==='done'?'<div class="agSuccess">'+ic('circle-check')+h('已通过验收 · '+proof)+'</div>':'')+
   (!ready&&!running?tip(t.available?intro+' 服务随工作台启动和关闭，可随时暂停。':'这个组件当前仅支持 Mac。'):'')+
   progress+fail+(j?.steps.some(x=>x.key==='model-fallback')?tip('模型未返回有效动作，已改用本机方案。已发出的请求可能计入用量。',true):'')+(!ready&&!running&&t.available?controls(btn(action,'enable','mainBtn','check')+(data.model?btn('启用并允许模型协助排错','assist','plain','sparkles'):'')+(data.repair?btn('允许部署卡排错','hosted','plain','sparkles'):'')+(j?.stage==='failed'?btn('从本地包恢复','repair','link'):'')+tip('无需联网或安装开发工具。')):'')+'</div>'
 }
 function filePicker(id,label,accept,multi=false){
  return '<label class="plain setFile agFile">'+ic('upload')+'<span>'+h(label)+'</span><input type="file" id="'+id+'" accept="'+accept+'" aria-label="'+h(label)+'" '+(multi?'multiple ':'')+(busy?'disabled':'')+'></label>'
 }
 function drawings(){
  const opts=[['owner','个人资料'],...s.projects.map(x=>[x.id,x.name])].map(([k,n])=>'<option value="'+h(k)+'"'+(scope===k?' selected':'')+'>'+h(n)+'</option>').join('')
  const library=files.length?'<details class="agLibrary"><summary>本机索引 · '+files.length+' 份文件</summary>'+files.map((x,i)=>'<div class="agFileRow"><span>'+h(x.name)+'<small>已识别 '+x.indexed+' / '+x.pages+' 页文字</small></span>'+btn('移除','remove:'+i,'link')+'</div>').join('')+'</details>':''
  const resultList=result?'<div class="agOutcome">'+title((result.sample?'样张验证':'检索结果')+' · '+result.total+' 页',btn('收起','reset','link'))+
   (result.hits.length?result.hits.map((x,i)=>'<article class="agHit"><div><b>'+h(x.name)+'</b><small>第 '+x.page+' 页</small><p>'+h(x.snippet)+'</p></div>'+btn('查看原页','view:'+i,'plain','file-image')+'</article>').join('')+(result.total>30?tip('只展示前 30 页，可以输入更具体的图号。'):''):tip('没有匹配到文字。请核对图号、资料范围或 PDF 是否包含文字层。'))+'</div>':''
  return '<div class="agWork">'+
   '<div class="agField"><label for="ag-scope">检索范围</label><select id="ag-scope" '+(busy?'disabled':'')+'>'+opts+'</select>'+filePicker('ag-pdf','添加 PDF','.pdf,application/pdf',true)+'</div>'+
   tip('只在本机保存所选 PDF 的副本和索引，每份最多 32 MB、300 页。扫描件暂不做 OCR。')+library+
   '<div class="agField">'+input('query','图号或关键词',q,'图号或关键词')+btn('查找','find','mainBtn','search')+'</div>'+
   controls(btn('用样张试搜 A-103','sample','link','file-text'))+resultList+
   (picture?'<div class="agPage">'+title(picture.label,btn('关闭预览','hide','link'))+'<img alt="'+h(picture.label)+'" src="'+h(picture.url)+'"></div>':'')+'</div>'
 }
 function tasks(){
  return '<div class="agWork">'+tip('表格需有编号、负责人、截止日期。CSV 最多 2 MB、1 万行。只在内存中检查，原件不动。')+
   controls(filePicker('ag-csv','检查 CSV','.csv,text/csv')+btn('试一份示例','example','link','file-text'))+
   (table?'<div class="agOutcome">'+title((table.sample?'示例':'检查结果')+' · '+table.rows+' 条任务',btn('收起','reset','link'))+
    '<div class="agStats"><b>'+table.passed+' 条通过</b><b>'+table.affected+' 条需核对</b></div>'+
    table.examples.map(x=>'<div class="agHit"><div><b>第 '+x.row+' 行 · '+h(x.id||'未填编号')+'</b><p>'+h(x.problems.map(k=>problems[k]+(k==='duplicate'?'（同第 '+x.first+' 行）':'')).join('、'))+'</p></div></div>').join('')+
    tip('行号包含表头，跳过空行。'+(table.affected>80?'只展示前 80 条。':''))+'</div>':'')+'</div>'
 }
 function teach(t){
  const known=data.phrases.map((x,i)=>x.name===t.id?setRow(x.label,t.name,btn('忘记','forget:'+i,'link')):'').join('')
  return '<details class="agLedger"><summary>记住我的叫法</summary>'+tip('保存一个简短的叫法，下次输入同样的话就能找到这个工具。仅在这台电脑上使用，不会自动运行。')+
   '<div class="agField">'+input('shortcut','常用指令',shortcut,t.id==='tasks'?'例如，周五查漏':'例如，查图小帮手',40)+btn('记住','teach','plain','bookmark')+'</div>'+known+'</details>'
 }
 function ledger(t){
  const j=t.run,last=(t.lastWork?.at||0)>(j?.at||0)?t.lastWork:j
  const items=j?'<ol class="agSteps">'+j.steps.map(x=>'<li>'+h((steps[x.key]||x.key)+(x.detail?' · '+(details[x.detail]||'待检查'):''))+'</li>').join('')+'</ol>':''
  const acts=t.status==='running'?'':controls((t.status==='ready'?btn('重新验收','check','plain')+btn('暂停服务','stop','plain'):'')+(t.installed?btn('从本机包修复','repair','link'):'')+(t.canRevert?btn('退回上一份安装','revert','link'):''))
  return '<details class="agLedger"><summary>运行记录与管理 · v'+h(t.version)+'</summary>'+tip('使用 '+t.dependency+'。服务仅与本机工作台通信。')+items+acts+
   (t.learning.length?tip('已验证的修复记录 '+t.learning.map(f=>(details[f.problem]||'异常')+' / '+details[f.action]+' 成功 '+f.success+' 次，失败 '+f.fail+' 次').join('。')):'')+
   controls(btn('查看本机统计','report','link','history')+btn('导出运行统计','export','link','download'))+
   (report?'<pre>'+h(report)+'</pre>'+tip('只保留运行结果、评价、环境和故障类别。不会自动上传。'):'')+'</details>'+
   (last&&last.stage==='done'&&t.status==='ready'?controls('<small>最近一次'+(last===t.lastWork?'处理':'启用')+'有用吗？</small>'+btn(last.rating===1?'已记为有用':'有用','rate:yes','link')+btn(last.rating===-1?'已记为待改进':'需要改进','rate:no','link')):'')
 }
 function render(_,c){
  if(!seat())return setNote(c.showcase||c.offline?'安装桌面版可以在自己的电脑上检索图纸、检查清单。':'请在本机「我的设计所」空间使用。')
  if(!data)return setNote(setData.agent?.error||'正在检查本机服务…')+btn('重新载入','refresh','link')
  const t=active()
  return '<div class="msBox agBox">'+(data.dayProject?'<div class="pvCatalog"><div class="pvIcon">'+ic('archive')+'</div><div><strong>微信资料库 · 只读查询</strong><small>本机部署与验收</small></div><a class="plain" href="/projects/wechat">打开资料库</a></div>':'')+choose()+startup(t)+
   '<div class="agFeedback" role="'+(error?'alert':'status')+'">'+(busy||error||message?tip(busy||error||message,!!error):'')+'</div>'+
   (t.status==='ready'?(selected==='drawings'?drawings():tasks())+teach(t):'')+ledger(t)+
   '<div class="pvFoot">'+btn('微信、开源项目及设置','more','link','box')+btn('刷新状态','refresh','link','refresh-cw')+'</div></div>'
 }

 function open(body='',pid=''){
  if(!seat())return
  if(body)fromEntry={body:body.slice(0,300),scope:pid||'owner'}
  Settings.open('agent')
 }
 async function perform(label,fn,scroll=''){
  if(busy||!seat())return
  const rev=epoch
  busy=label;message=error='';refresh()
  try{
   await fn()
   if(rev===epoch&&seat())await load()
  }catch(e){
   if(rev!==epoch)return
   error=errorText(e)
   try{await load()}catch{}
  }finally{
   if(rev===epoch){
    busy='';refresh()
    if(scroll)requestAnimationFrame(async()=>{
     if(view!==11)return
     const target=document.querySelector(error?'.agFeedback':scroll)
     if(scroll==='.agPage'&&!error)try{await target?.querySelector('img')?.decode()}catch{}
     if(view===11&&rev===epoch)target?.scrollIntoView({block:scroll==='.agPage'?'start':'nearest'})
    })
   }else{hidePage();table=result=null}
  }
 }
 async function act(raw){
  const [op,arg]=raw.split(':')
  if(op==='go')return open()
  if(busy||!seat())return
  if(op==='catalog'){
   const t=data?.tools.find(x=>x.id===arg)
   if(!t)return
   clear();selected=arg;refresh();Settings.open('agent')
   if(t.status!=='ready'&&t.status!=='running'&&t.available)return act('enable')
   return perform('',async()=>{})
  }
  if(op==='more')return Settings.open('provision')
  if(op==='hide'){hidePage();refresh();return}
  if(op==='reset'){hidePage();table=result=null;refresh();return}
  if(op==='pick'){clear();shortcut='';selected=arg;refresh();return perform('',async()=>{})}
  if(op==='use'){draft=data.phrases[+arg].label;return act('plan')}
  if(op==='teach'){
   if(shortcut.trim().length<2)return notice('请写一个至少两个字的叫法。')
   if(data.phrases.some(x=>x.name!==selected&&x.label===shortcut.trim()))return notice('这个叫法已用于其他工具。请换一个，或先忘记原来的叫法。')
   return perform('',async()=>{await post('teach',{id:selected,label:shortcut.trim()});shortcut='';message='已保存在本机，可从常用指令直接打开。'})
  }
  if(op==='forget'){const x=data.phrases[+arg];return perform('',async()=>{await post('forget',{id:x.name,label:x.label});message='已忘记这条指令。'})}
  if(op==='refresh')return perform('正在刷新…',async()=>{})
  if(op==='plan'||op==='model'){
   if(!draft.trim())return notice('先写下你想做的事。')
   if(openVault(draft))return
   const model=op==='model'?data.model:null
   if(model&&!await askSure('本次只将输入的这句话发给 '+model.name+'（'+model.host+'）选择工具。使用一次提问用量，可能产生费用。不会发送文件。',{ok:'交给模型判断'}))return
   return perform('正在匹配工具…',async()=>{
    const res=await post('plan',{text:draft.trim(),model:model?.stamp||''})
    clear();plan=res
    if(plan.id!=='ask'){selected=plan.id;q=plan.q}
   },'.agChoices')
  }
  if(['enable','repair','revert','check','assist','hosted'].includes(op)){
   if(op==='hosted'&&!await askSure('只在本次启用遇到可修复故障时，经 '+data.repair+' 让 DeepSeek 选择恢复方式。发送工具类型、系统、架构和错误类别。正常完成不扣额度，发出请求即使用一份部署额度，最多一次。',{ok:'同意并启用'}))return
   if(op==='assist'&&!await askSure('遇到可修复故障时，允许 '+data.model.name+'（'+data.model.host+'）最多判断一次。只发送工具类型、平台、架构和错误类别，计入提问用量。',{ok:'允许并启用'}))return
   return perform('正在启动检查…',async()=>{
    clear()
    await post('start',{id:selected,action:['assist','hosted'].includes(op)?'enable':op,model:op==='hosted'?'hosted':op==='assist'?data.model.stamp:''})
   },'.agChoices')
  }
  if(op==='cancel'||op==='stop')return perform('正在停止…',async()=>{await post(op,{id:selected});clear()})
  if(op==='find'||op==='sample'){
   if(op==='find'&&!q.trim())return notice('请先输入图号或关键词。')
   if(op==='find'&&!files.length)return notice('请先添加 PDF，或用样张试搜。')
   return perform('正在检索图纸…',async()=>{
    hidePage();const sample=op==='sample',target=sample?'sample':scope
    result={...await post('drawings/find',{scope:target,q:sample?'A-103':q.trim()}),scope:target,sample}
   },'.agOutcome')
  }
  if(op==='view'){
   const row=result.hits[+arg]
   return perform('正在从 PDF 生成原页预览…',async()=>{
    hidePage()
    const blob=await post('drawings/page',{scope:result.scope,id:row.file,page:row.page},{blob:true})
    picture={url:URL.createObjectURL(blob),label:row.name+' · 第 '+row.page+' 页'}
   },'.agPage')
  }
  if(op==='remove'){
   const row=files[+arg]
   if(!row||!await askSure('从「'+scopeName()+'」移除 '+row.name+' 的本机副本和索引？保留你选入时的原文件。',{ok:'移除副本',danger:true}))return
   return perform('正在移除副本…',async()=>{await post('drawings/remove',{scope,id:row.id});clear();message='已移除副本，原文件保留。'})
  }
  if(op==='example')return perform('正在检查示例…',async()=>{table={...await post('tasks/example'),sample:true}},'.agOutcome')
  if(op==='rate'){
   const t=active(),j=(t.lastWork?.at||0)>(t.run?.at||0)?t.lastWork:t.run
   return perform('',async()=>{await post('rate',{id:j.id,rating:arg==='yes'?1:-1});message='评价已保存在本机，没有上传。'})
  }
  if(op==='export')return perform('',async()=>{
   const rows=(await api('agent/report')).report
   download('本机助手-运行统计-'+today()+'.json',JSON.stringify({format:'studio-agent-feedback-1',rows},null,2))
   message='已导出两项工具的统计。只包含工具版本、系统类别、成功失败次数和评价，没有自动上传。'
  })
  if(op==='report')return perform('',async()=>{
   const rows=(await api('agent/report')).report.find(r=>r.id===selected)
   report=rows.results.map(x=>[({enable:'启用',repair:'修复',check:'验收',restore:'恢复',revert:'回退','task.check':'清单核对','task.find':'图纸查询','task.put':'添加图纸'})[x.action]||'运行',({done:'通过',failed:'未通过',cancelled:'已停止'})[x.stage]||'',x.n+' 次','有用 '+(x.positive||0),'需改进 '+(x.negative||0)].join(' · ')).join('\n')||'还没有记录'
  })
 }
 document.addEventListener('input',e=>{
  if(e.target.id==='ag-intent')draft=e.target.value
  if(e.target.id==='ag-query')q=e.target.value
  if(e.target.id==='ag-shortcut')shortcut=e.target.value
 })
 document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||e.isComposing||!['ag-intent','ag-query'].includes(e.target.id))return
  e.preventDefault();act(e.target.id==='ag-query'?'find':'plan')
 })
 document.addEventListener('change',async e=>{
  if(!seat()||busy)return
  const el=e.target
  if(el.id==='ag-scope'){scope=el.value;clear();return perform('读取资料列表…',async()=>{})}
  if(!['ag-pdf','ag-csv'].includes(el.id))return
  const chosen=Array.from(el.files||[]);el.value=''
  if(!chosen.length)return
  if(el.id==='ag-csv'){
   const file=chosen[0]
   if(file.size>2*1024*1024)return notice('CSV 不能超过 2 MB。')
   return perform('正在核对任务清单…',async()=>{table=null;table=await post('tasks/file',file)},'.agOutcome')
  }
  const target=scope,rev=epoch
  return perform('正在建立索引…',async()=>{
   hidePage();result=null
   let count=0,repeated=0,partial=0,failures=[]
   for(const [i,file] of chosen.entries()){
    if(rev!==epoch||!seat())break
    busy='正在添加第 '+(i+1)+' / '+chosen.length+' 份 PDF…';refresh()
    try{
     if(file.size>32*1024*1024)throw Error('单份文件超过 32 MB。')
     const x=await post('drawings/file',file,{headers:{'X-File-Name':encodeURIComponent(file.name),'X-Agent-Scope':encodeURIComponent(target)}})
     if(x.duplicate)repeated++;else{count++;partial+=x.pages-x.indexed}
    }catch(e){failures.push(file.name+' · '+errorText(e))}
   }
   const note='已添加 '+count+' 份，跳过重复 '+repeated+' 份。'+(partial?partial+' 页没有可检索的文字。':'')
   if(failures.length)error=note+'有 '+failures.length+' 份未加入。'+failures.slice(0,2).join('。')
   else message=note
  },'.agFeedback')
 })
 Settings.register({id:'agent',order:11,title:'本机助手',render,load,onAct:act})
 function cards(){
  if(!seat()||!data)return ''
  return data.tools.filter(t=>t.available).map(t=>'<div class="pvCatalog"><div class="pvIcon">'+ic(t.id==='drawings'?'file-image':'clipboard-check')+'</div><div><strong>'+h(t.name)+'</strong>'+tip(t.about+' 只在本机运行，随工作台关闭。')+'<small>'+h(t.dependency)+' · '+h(states[t.status])+'</small></div>'+btn(t.status==='ready'?'打开':t.status==='running'?'查看进度':'一键启用','catalog:'+t.id,'mainBtn',t.status==='ready'?'arrow-right':'check')+'</div>').join('')
 }
 return {open,leave,seat,cards}
})()
