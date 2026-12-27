const P=Practice
let skTab=0,skCategory=0,reviewSchedule=null,reviewBlocked=false,examDraft=null
const repo=()=>s.practice
const skills=()=>repo().skills
const skillBy=k=>P.read(s,k)
const versionOf=id=>skills().flatMap(f=>f.versions).find(v=>v.id===id)
const familyOf=id=>skills().find(f=>f.versions.some(v=>v.id===id))
const scopeText=f=>f.project?p(f.project).name:'公司通用'
const modelLabel=key=>{const m=models.find(m=>m.key===key);return m?m.title+' · '+(m.revision||'未标明修订号'):key||'无模型'}
const tick=(key,label,val='yes',sel=false,req=false)=>'<label class="tick"><input type="checkbox" name="'+key+'" value="'+h(val)+'" '+(sel?'checked':'')+' '+(req?'required':'')+'><span>'+h(label)+'</span></label>'
const toolsBar=(...controls)=>'<div class="tools sktools">'+controls.join('')+'</div>'
const allRuns=()=>s.jobs.flatMap(j=>(j.runs||[]).map(run=>({j,run}))).sort((a,b)=>b.run.on.localeCompare(a.run.on))
const recordsFor=f=>repo().cases.filter(x=>x.skill===f.id||f.versions.some(v=>v.refs.includes(x.id)))
const runCount=id=>P.impact(s,id).receipts
function statusOf(f,v){
 if(f.paused)return '已暂停'
 if(v.status!=='试用')return v.status==='候选'?'待整理':v.status
 return f.deploy.some(k=>models.some(m=>m.key===k.model)&&P.serving(f,v,k.model,d))?'已核实 · 已严格核实':'已核实'
}
// The stored value stays the same; the words follow the trade.
const proofs=()=>['主案复核','客户确认','现场核验','返工记录'].map(x=>[x,designs()?x:({主案复核:'负责人复核',现场核验:'当场核对'})[x]||x])
// Older records name the boss 主理人.
const byWho=x=>!x.author||x.author==='主理人'?'老板':x.author
function skNav(k){skTab=k;q='';goto(5)}
function skRow(f){
 const v=f.versions[0],state=statusOf(f,v),recs=recordsFor(f)
 const a=v.refs.map(k=>byId(repo().cases,k)).find(x=>x.approved),img=a?p(a.project).art:0
 const previous=f.versions.find(i=>i.id!==v.id&&i.status==='试用')
 const org=f.project?deskTerms().project+' · '+scopeText(f):scopeText(f)
 const used=(f.use?.hint||0)+(f.use?.cite||0)
 return '<article class="skRow"><button class="skOpen" data-act="skDetail:'+v.id+'">'+(space==='demo'?photo(img):fileTile({kind:'做法'}))+'<span><small>'+h(org)+'　/　'+h(f.purpose)+'</small><b>'+h(v.title)+'</b><span class="skdesc">'+h(cut(v.trigger,52))+'</span><small>v'+v.n+' · '+h(state)+(previous?'　v'+previous.n+' 仍在用':'')+(used?'　用上 '+used+' 次':'')+(recs.length?'　'+recs.length+' 条案例':'')+'</small></span></button>'+
 '<div class="skActions">'+(v.status==='试用'&&!f.paused&&live().some(a=>!f.project||a.id===f.project)?b(deskSay('用于项目'),'skTry:'+v.id,'smallBtn','sun'):'')+ib('查看 '+v.title,'skDetail:'+v.id,'chevron-right')+'</div></article>'
}
function caseRow(x){
 return '<button class="skRecord" data-act="skCase:'+x.id+'"><span><small>'+h(p(x.project).name+' · '+byWho(x)+' · '+x.source+(x.rating?' · '+x.rating:''))+'</small><b>'+h(cut(x.problem,60))+'</b><small>'+h(x.locator)+'</small></span>'+chip(x.dismissed?'已存档':x.approved?x.share?'全公司可用':'只限这个'+deskTerms().project:x.handled?'回单已验收':x.follow?'回访 '+fmt(x.follow):'待核实')+ic('chevron-right')+'</button>'
}
const skFrom=()=>designs()?'从旧案提炼':'从以前的事里整理'
function skLanding(){
 const r=repo(),lib=skills(),todo=r.cases.filter(P.pending).length
 return '<div class="crumb">'+b('经验库','slLibrary','link','arrow-left')+'</div>'+head('版本与严格核实',b('记经验','slNote','mainBtn','plus')+b(skFrom(),'skMine','plain','layers'),'维护区：版本、案例和可选的严格核实。日常记经验、找经验在经验库首页。')+
 '<div class="filters">'+pills([['做法',lib.length],['案例与反馈',r.cases.length],['运行记录',allRuns().length],['验证与复盘',r.exams.filter(x=>!x.grade).length]],skTab,'skTab')+
 (skTab!==3?search(deskSay('查做法、项目或案例'),q):b('复盘设置','skSchedule','link','settings-2'))+'</div>'+
 (skTab===0?'<div class="skillLayout"><div><div class="scopeTabs">'+['全部','公司通用',deskSay('项目专属'),'已暂停'].map((v,i)=>b(v,'skFilter:'+i,skCategory===i?'marked':'')).join('')+'</div><div id="results">'+skRows()+'</div></div><aside class="skillSide">'+
 (space==='demo'?'<div class="skillSample">'+photo(2)+'<div><small>虚构案例　 / 　餐区复核</small><h2>餐桌放得下，柜门能打开吗？</h2><p>用同一组尺寸对照静态摆放和就座开柜。改一个输入值，看结论怎样变化。</p>'+b('试算','skTry:dining_1','mainBtn','arrow-right')+'</div></div>':'<div class="skillSample"><div><h2>从一次真实返工开始</h2>'+hint(designs()?'选一件实际改过的设计，找出初稿、修改依据、最终版与现场结果。先把有效做法写清。':'选一件实际返工过的事，找出一开始怎么做、后来怎么改、最后结果怎样。先把有效做法写清。')+b('选取历史依据','skMine','plain','layers')+'</div></div>')+
 bar('待处理')+b(todo+' 条反馈或案例待核实','skTab:1','hit','clipboard-check')+b(P.batches(s).length+' 组可做 AI 复盘','skTab:3','hit','refresh-cw')+(designs()?b('查看行业模板','skPatterns','hit','layers'):'')+b('如何判断是否值得用','skExplain','hit','info')+'</aside></div>':
 skTab===1?toolsBar(b(skFrom(),'skMine','plain','folder-input'),b('批量导入','skImport','plain','upload'),b('整理候选做法','skNew','mainBtn','plus'))+'<div id="results">'+skRows()+'</div>':
 skTab===2?hint('AI 的回答、这台电脑的核对和人工录入分开记。有回答只说明收到了结果，用不用由人来定。')+'<div id="results">'+skRows()+'</div>':reviewPage())
}
function skRows(){
 if(skTab===1)return repo().cases.filter(x=>matches(q,x.problem,x.fix,x.author,x.locator,p(x.project).name,x.rating)).sort((x,y)=>Number(P.pending(y))-Number(P.pending(x))||String(x.follow||'9999').localeCompare(y.follow||'9999')).map(caseRow).join('')||blank('暂无匹配的材料。')
 if(skTab===2)return allRuns().filter(({run,j})=>matches(q,run.provider,j.packet.goal,j.packet.skill?.title,p(j.project).name)).map(({run,j})=>'<button class="skRecord" data-act="job:'+j.id+'"><span><small>'+h(run.on+' · '+p(j.project).name+' · '+run.provider)+'</small><b>'+h(j.packet.goal)+'</b><small>'+h((j.packet.skill?.title||'没带做法')+' · '+(run.trace||'旧版记录'))+'</small></span>'+ic('chevron-right')+'</button>').join('')||blank(designs()?'从进行中的项目建立设计任务，执行后会在这里留下记录。':'还没有使用记录。')
 const arr=skills().filter(f=>([true,!f.project&&!f.paused,!!f.project&&!f.paused,f.paused][skCategory])&&matches(q,scopeText(f),f.purpose,...f.versions.flatMap(v=>[v.title,v.method,v.trigger,v.match])))
 return arr.map(skRow).join('')||blank('没有找到相近的做法。可以先选一条已核实的案例。',b(skFrom(),'skMine','link','layers'))
}
function projectSkills(pid){
 const family=skills().filter(f=>!f.project||f.project===pid)
 const cases=repo().cases.filter(x=>x.project===pid)
 return bar(deskSay('这个项目用得上的做法和经验'),b('记经验','skNewCase:'+pid,'link','plus'))+hint(deskSay('先看项目专属的，再看公司通用的。'))+
 family.sort((a,b)=>Number(!!b.project)-Number(!!a.project)).map(skRow).join('')+bar('依据',b('从旧记录里选','skMine:'+pid,'link','layers'))+(cases.map(caseRow).join('')||hint('还没有。'))
}
function skDetail(id){
 const f=familyOf(id),v=versionOf(id),siblings=f.versions,source=v.refs.map(k=>byId(repo().cases,k)),negative=v.exclusion||''
 const changes=repo().events.filter(e=>e.skill===f.id)
 const other=siblings.filter(sib=>sib.id!==id),impact=P.impact(s,id)
 const previous=siblings.find(t=>t.id===v.parent)
 const arms=f.deploy.filter(x=>x.version===v.id)
 openBox(v.title,'<div class="chips">'+chip(scopeText(f))+chip(v.purpose)+chip('v'+v.n)+chip(statusOf(f,v))+'</div>'+
 hint(v.origin+'　·　'+v.on+(runCount(id)?'　·　AI 调用 '+runCount(id)+' 次':''))+
 toolsBar(!f.paused&&v.status==='试用'?b(deskSay('用于项目'),'skTry:'+id,'mainBtn','sun'):'',v.status==='候选'&&!f.paused?b('核实后开放使用','skCheck:'+id,'mainBtn','check'):'',b('整理下一版','skRevise:'+id,'plain','pencil'),b('严格核实（可选）','skEval:'+id,'plain','activity'))+
 row('适用判断',v.trigger)+row('触发词',v.match)+row('排除词',v.exclude||'未指定')+row('边界与反例',v.guard)+row('专业做法',v.method)+row('如何验收',v.verify)+row('内置检查',v.tool)+row('为什么保留',v.reason)+
 (v.patternEvidence?row('模板与依据的关联',v.patternEvidence.map((a,i)=>'依据 '+(i+1)+' · '+(a.ok?'匹配 '+a.hits.join('、'):'人工指定，请核对关联')).join('\n')):'')+
 (previous?'<details><summary>与 v'+previous.n+' 的差别</summary>'+[['method','做法'],['guard','边界'],['verify','验收'],['match','触发'],['exclude','排除'],['tool','工具'],['trigger','适用']].filter(([k])=>previous[k]!==v[k]).map(([k,t])=>row(t+' · 原版',previous[k]||'无')+row(t+' · 新版',v[k]||'无')).join('')+'</details>':'')+
 (negative?row('不应触发',negative):'')+
 bar('提炼依据 · '+source.length)+source.map(caseRow).join('')+methodReturns(v.id)+
 bar(deskSay('员工反馈与最终结果'))+
 (impact.receipts?row('核实情况 · 每次运行只计一次',impact.receipts+' 次模型回执，已核实 '+impact.reviewed+' 次，全部或部分采用 '+impact.used+' 次，有客户、现场或返工记录 '+impact.outcome+' 次。无增益 '+impact.none+' 次，有害或意见冲突 '+impact.flagged+' 次。')+hint('不含手动导回、本地执行或仅工具。采用和交付情况不能代替对照评测。'):'')+(recordsFor(f).filter(x=>x.run&&x.version===v.id).map(caseRow).join('')||hint('这一版还没有记下的反馈。可以从某一次使用结果里记。'))+
 bar('严格核实')+(arms.length?'':hint('还没有对哪个 AI 做过严格核实。日常使用不受影响。'))+arms.map(x=>row(modelLabel(x.model),x.on+' · '+(x.suspended?'已暂停':P.serving(f,v,x.model,d)&&models.some(m=>m.key===x.model)?'已严格核实':'需要重新核实'))).join('')+
 toolsBar(b('查看对照结果','skEval:'+id,'link','activity'),v.status==='试用'&&!f.paused?b('导出这一条','skExport:'+id,'link','download'):'',b('导出全部（给其他 AI 用）','slExport','link','download'))+
 (other.length?bar('其他版本')+other.map(x=>b('v'+x.n+'　'+x.title+' · '+x.status,'skDetail:'+x.id,'hit','history')).join(''):'')+
 (changes.length?'<details><summary>变更记录</summary>'+changes.map(t=>row(t.on,t.what)).join('')+'</details>':'')+
 toolsBar(b(f.paused?'恢复手动试用':'暂停这条做法','skPause:'+id,'plain','unplug'),v.status!=='停用'?b('停用此版本','skRetire:'+id,'link'):''),
 '','',true)
}
function skCheck(id){
 const v=versionOf(id)
 openBox('核实候选的使用边界',row('专业做法',v.method)+row('不适用',v.guard)+row('应触发 / 排除',v.match+'　/　'+v.exclude)+
 field('写一个应该触发的真实任务','positive','','text',500)+field('再写一个不该用到它的任务','negative','','text',500)+
 tick('confirm','已核对原件、适用范围和反例，开放使用','yes',false,true)+hint('反例只要不被这条做法匹配上就行，不需要包含触发词。'),'skCheck:'+id,'开放试用')
}
function mineBox(pid=''){
 const arr=P.casesFromArchive(s).filter(x=>!pid||x.project===pid||x.light)
 if(!s.projects.length)return openBox(designs()?'从一份旧案开始':'从以前的事开始',hint(deskSay(ended('只需登记项目名、类型和交付日期，再摘录一次有依据的修改。')))+toolsBar(b(deskSay(ended('登记已交付项目')),'skPast','mainBtn','layers'),b(deskSay('新建进行中项目'),'newProject','plain','plus')))
 openBox(skFrom(),hint('挑一处真实改过的地方，一句话记下就行。')+
 toolsBar(slDeep()?b('粘贴复盘原文','skQuote:'+pid,'mainBtn','file-text'):'',b(deskSay(ended('登记已交付项目')),'skPast','plain','folder-input'),b('从头录入','skNewCase:'+pid,'plain','plus'),slDeep()?b('批量导入历史记录','skImport','plain','upload'):'')+
 '<div id="archiveItems">'+(arr.map(x=>'<div class="slArchive">'+b((x.project?p(x.project).name:'公司事务')+'　/　'+cut(x.label,44),'slNote:archive:'+x.id,'hit','folder-open')+(x.light||!slDeep()?'':b('按严格流程整理','skSource:'+x.id,'link'))+'</div>').join('')||blank('还没有可以整理的旧资料、验收单或回单。'))+'</div>'+hint('点一条就能直接记成经验，退回原因已经带上。'+(slDeep()?'要走证据核实，选「按严格流程整理」。':'')),'','',true)
}
function caseForm(pid='',source=null,job=null,run=null){
 if(!s.projects.length)return mineBox()
 const fixed=job||source
 if(!source?.excerpt)quoteDraft=null
 const f=job?.packet?.skill
 const info=job?row('本次任务',job.packet.goal)+row('做法 / 来源',(f?f.title+' v'+f.n:'没带做法')+' · '+run.provider)+'<details><summary>回看当时结果</summary><pre>'+h(run.answer)+'</pre></details>':''
 openBox(job?'记录反馈与最终结果':'保留一条真实经验',info+(source?.excerpt?quoteRows(source.excerpt)+hint('请对照原件，补全空缺或纠正摘录。依据原句与人工整理分开保留。'):'')+
 (fixed?row(deskSay('所属项目'),p(pid).name):select(deskSay('所属项目'),'project',listP(),pid))+
 duo(select('经办或反馈人','who',[...(job?[['','请选择实际反馈人']]:[]),...listU(),...s.people.filter(a=>a.left).map(a=>[a.id,a.name+' · 已离岗'])],job?'':source?.who||'self'),job?row('任务类型',job.packet.purpose):select('任务类型','purpose',purposes,source?.purpose))+
 (job?duo(select('本次帮助','rating',['有效','要修改','无增益','有害','未采用'],'要修改'),select('方法实际采用程度','adherence',['未核对','按方法执行','部分采用','未采用']))+select('最终结果依据','outcome',[['待验证','待验证'],...proofs()])+
 field('待回访日期（选填，届时在今日页提醒核实）','follow','','date',10,false)+
 select('关联交付的文件（选填）','artifact',[['','暂不关联'],...s.assets.filter(a=>a.project===pid).map(a=>[a.id,a.title+' v'+a.ver])]):'')+
 area('当时遇到什么具体问题','problem',cut(source?.problem||job?.packet.goal||'',780),800)+
 area('人工保留、删除或改了什么，为什么','fix',cut(source?.fix||'',890),900)+
 area('最后结果怎样，还有什么没核实','result',cut(source?.result||'',1190),1200)+
 field('依据位置或验收单号','locator',cut(source?.locator||'',230),'text',300)+
 area('什么情况下不该照搬','edge',cut(source?.edge||'',345),350)+
 hint('采纳不等于验收。没核实的材料不会拿去整理新做法。记录只留在这个工作台。'),
 'skRecord:'+(job?.id||'')+':'+(run?.id||'')+':'+pid+':'+(source?.id||'')+':'+(source?.excerpt?'quoted':''),'留下待核记录',true)
}
function evidenceBox(id){
 const x=byId(repo().cases,id),j=s.jobs.find(v=>v.id===x.job),a=s.assets.find(v=>v.id===x.artifact)
 openBox('案例与结果依据',row(deskSay('项目 / 记录人'),p(x.project).name+' · '+byWho(x))+row('用途',x.purpose+' · '+x.source)+
 (x.rating?row('操作方式',(x.mode==='tool'?'仅用工具':x.mode==='none'?'没带做法':'带了做法')+' · '+(x.kind==='local'?'本地检查':x.kind==='manual'?'手动导回':'模型回复'))+row('反馈',x.rating+' · '+x.adherence+' · '+x.outcome):'')+
 (x.quotes?quoteRows(x.quotes):'')+(x.initialResult?row('核实前的记录',(x.initialOutcome||'')+' · '+x.initialResult):'')+
 (x.initialFix?row('最初反馈',x.initialFix):'')+(x.initialRating&&x.initialRating!==x.rating?row('最初评价',x.initialRating):'')+
 (x.follow?row('回访安排',x.follow+(P.pending(x)?' · 待核实':' · 已处理')):'')+row('原问题',x.problem)+(x.checks||[]).map(y=>row('核对 · '+cardOwner(y.who)+' · '+y.on,y.body)).join('')+row('人工调整',x.fix)+row('最终结果',x.result)+row('依据',x.locator)+row('反例',x.edge)+
 (a?b('查看交付件 '+a.title,'asset:'+a.id,'link','file-text'):'')+
 (j?b(designs()?'回看设计任务':'回看当时的任务','job:'+j.id,'link','history'):'')+
 (x.dismissed?row('未作为提炼依据',x.dismissed.on+' · '+x.dismissed.why):x.approved?row('已核实',x.verified+' · '+(x.share?'可提炼为公司方法':deskSay('仅限本项目')))+
 row('AI 复盘',x.processed?'已处理':!x.allowAI?'未授权':x.scheduledFor&&x.scheduledFor===reviewSchedule?.modelKey?'已向 '+reviewSchedule.host+' 授权定期复盘':x.scheduledFor?'原定期授权未匹配 · 仅手动':'仅手动，发送前确认')+
 (x.allowAI&&reviewSchedule&&!x.processed&&x.scheduledFor!==reviewSchedule.modelKey?b('另行授权定期复盘','skScheduleCase:'+id,'plain'):'')+
 toolsBar(b('提炼为候选','skFrom:'+id,'mainBtn','layers'),designs()?b('用行业模板整理','skPatterns:'+id,'plain','folder-input'):'',!x.processed?b(x.allowAI?'撤下复盘授权':'授权用于复盘','skConsent:'+id,'plain'):'')+
 (x.version?b('查看当时那一版','skDetail:'+x.version,'link','arrow-right'):''):
 bar('核实')+field('核实人','verified','','text',100)+
 (x.quick?area('经对照的实际改法（可修正速记）','checkedFix',x.fix,900)+field('补充原件位置或验收单号','locator','','text',300)+area('什么情况下不能套用','edge','',350):'')+
 (x.job?select('核实后的评价','finalRating',['有效','要修改','无增益','有害','未采用'],x.rating)+hint('确认有害将停用本次绑定的版本。初始评价保留。'):'')+
 (x.outcome==='待验证'||x.follow?select('补充核实依据','outcome',[['','请选择实际依据'],...proofs()])+area('核实后的最终结果','verifiedResult','',1000):'')+
 field('同类问题分组（选填，如开启冲突，未分组的新案例将单独处理）','batch','','text',80,false)+
 tick('share',deskSay('已去除项目特例，允许作为公司级提炼依据'))+tick('allowAI','允许复盘模型读取此条问题、修改、结果、反例及对应做法内容')+reviewOptIn()+
 tick('confirm','已对照实际依据核实，接受上述范围','yes',false,true)+hint(''+deskSay('默认只保留在原项目，')+'未勾选的资料不进 AI 复盘。')+(x.handled?'':b('依据不足，保留记录但不提炼','skDismiss:'+id,'link'))),
 'skVerify:'+id,!x.approved&&!x.dismissed?'确认核实':'',true)
}
function skillEditor(id='',record='',pattern=''){
 const starter=pattern?byId(Starters,pattern):null
 const v=id?versionOf(id):starter,f=id?familyOf(id):null,selected=record?byId(repo().cases,record):null
 const choices=repo().cases.filter(x=>x.approved&&(!starter||starter.purpose===x.purpose)&&(!f||(x.purpose===f.purpose&&(x.share||x.project===f.project))))
 if(!choices.length)return openBox('先核实案例',hint('每项方法需要可回查的依据。')+b('查看案例与反馈','skTab:1','mainBtn','arrow-right'))
 const sample=selected||(!f?choices[0]:null),scope=sample?.project||''
 openBox(starter?'按本公司案例校准模板':v?'整理下一版':'从案例提炼候选',(starter?row('行业模板 · v'+starter.rev,starter.title+'。此模板未在本公司验证。请对照以下材料，删改与本案不符的判断。')+row('依据匹配',P.fit(starter,sample).ok?'材料提到 '+P.fit(starter,sample).hits.join('、')+'，请对照原文核实因果。':'此条只满足任务分类。请在下方说明为什么该依据支持本方法。')+row('本案实际修正',sample.fix)+row('原案结果',sample.result)+row('例外',sample.edge):'')+hint('只写能改变专业决策的增量。删去模型本来能做的常识。新版本不会覆盖现用版。')+
 (f?row('范围 / 任务',scopeText(f)+' · '+f.purpose):duo(select('适用范围','project',listP().concat([['','公司通用']]),scope),select('任务类型','purpose',purposes,sample?.purpose)))+
 '<details open><summary>依据 · 至少一条，最多十二条</summary>'+choices.map(x=>tick('refs',p(x.project).name+' · '+x.purpose+' · '+cut(x.problem,52)+(x.share?'':'（本案）')+(starter?(P.fit(starter,x).ok?' · '+P.fit(starter,x).hits.join('、'):' · 未匹配主题'):''),x.id,id?v.refs.includes(x.id):sample?.id===x.id)).join('')+'</details>'+
 field('做法名称','title',v?.title||'','text',56)+select('可调用的核对工具','tool',P.tools,v?.tool)+
 duo(field('触发词，逗号分隔','match',v?.match||'','text',180),field('排除词，逗号分隔','exclude',v?.exclude||'','text',180,false))+
 area('什么业务场景才需要它','trigger',v?.trigger||'',350)+area('关键做法和专业取舍','method',v?.method||sample?.fix||'',900)+
 area('反例、禁用情况、缺什么就不判断','guard',v?.guard||sample?.edge||'',350)+area('如何查验最终结果','verify',v?.verify||'',350)+area(starter?'哪条真实证据支持这次改动，删去或调整了什么':'本次具体增加、删减或保留的理由','reason','',500),
 'skCreate:'+id+':'+pattern,'保存候选版',true)
}
function revisionStatus(f,v,key){
 const report=P.gate(s,f,v,key,d),m=models.find(m=>m.key===key)
 if(key&&!m?.revision)report.issues.push('需配置明确的模型修订号')
 return report
}
function reviewPage(){
 const r=repo(),batches=P.batches(s),pending=r.cases.filter(P.pending)
 return '<div class="split"><div>'+bar('模型对照',b('选一条做法','skTab:0','link','arrow-right'))+
 hint('同一题的输出会随机排序。先按事先写下的验收标准评分，提交后再看哪个版本赢。')+
 (r.exams.map(ex=>b(cut(ex.goal,55)+' · '+(ex.grade?'已揭晓':'待评分'),'skJudge:'+ex.id,'hit','activity')).join('')||blank('暂无实测结果。打开一条做法开始验证。'))+
 bar('复盘队列',b('配置说明','skSchedule','link','settings'))+hint(reviewSchedule?'按工作站时间每日 '+reviewSchedule.hour+' 时后检查 · '+reviewSchedule.model+' · '+P.batches(s,reviewSchedule.modelKey).length+' 组可定期处理':reviewBlocked?'定期复盘已暂停，请检查授权和模型版本。':'未开启定期复盘。可在工作站版手动预览单次请求。')+
 (batches.map((g,i)=>'<div class="batch">'+row(g.project?p(g.project).name:'公司通用',(g.v?.title||g.purpose)+' · '+g.refs.length+' 条材料')+b('核对复盘输入','skDigest:'+i,'link','eye')+'</div>').join('')||hint('没有获准且未处理的材料。'))+
 (pending.length?b(pending.length+' 条材料待人工核实','skTab:1','link','circle-alert'):'')+'</div><div>'+
 bar('复盘结果')+(r.reviews.map(x=>row(x.on+' · '+x.mode,x.msg+' / '+x.refs.length+' 条依据')).join('')||hint('模型可以建议增补、删减或暂不修改，不能发布。'))+
 bar('版本操作')+(r.events.slice(0,20).map(x=>row(x.on,x.what)).join('')||hint('暂无变更。'))+'</div></div>'
}
function skEval(id,key){
 const f=familyOf(id),v=versionOf(id),model=key||models[0]?.key||'',report=revisionStatus(f,v,model),prev=P.release(f,model)
 const tests=repo().exams.filter(x=>x.version===id)
 const explanation='本地试点门槛：至少 3 道独立留出题，候选通过数须胜过什么都不带、可用的工具组和现用版，无关键错误或原来正确的题退步。公司级另需两个来源'+deskTerms().project+'和两个不同的留出'+deskTerms().project+'。小样本只作放行筛查。'
 openBox('严格核实 · v'+v.n,row('版本',v.title)+hint(explanation)+
 (models.length?'<label>模型与修订号<select id="whichModel" data-version="'+id+'">'+opts(models.map(m=>[m.key,modelLabel(m.key)]),model)+'</select></label>':hint('当前没有已配置模型。这里不展示虚构胜率。工作站接入模型后可实际运行对照。'))+
 '<div class="statGrid">'+[['已评分',report.scored],['不带做法通过',report.scored?report.baseline:'—'],['现用通过',report.incumbent??'—'],['仅工具通过',report.scored?report.toolOnly??'—':'—'],['候选通过',report.scored?report.candidate:'—']].map(([n,v])=>'<div><small>'+n+'</small><strong>'+v+'</strong></div>').join('')+'</div>'+
 (report.issues.length?row('未通过条件',report.issues.join('\n')):row('结果','达到本地试点门槛，需要老板确认。'))+
 (prev?row('现用版本','v'+P.ver(f,prev.version).n+' · '+(prev.suspended?'已停用':P.serving(f,P.ver(f,prev.version),model,d)?'已启用':'已过期，需重新评测')):'')+
 toolsBar(v.status==='试用'&&!f.paused&&model?b('新建留出题','skExam:'+id+':'+model,'mainBtn','plus'):'',
 !report.issues.length?b('授权该模型使用','skDeploy:'+id+':'+model,'plain','check'):'',
 prev&&!prev.suspended?b('改回不带做法','skDisable:'+id+':'+model,'plain','undo-2'):'',b('返回这条做法','skDetail:'+id,'link','arrow-left'))+
 bar('该版本全部对照')+(tests.map(ex=>b(ex.goal+' · '+(ex.grade?'已揭晓':'待评分'),'skJudge:'+ex.id,'hit','activity')).join('')||hint('没有已运行的题目。')),'','',true)
}
function metricsInputs(tool,seed=false){
 const fields=P.fields[tool]||[]
 const data=seed?{gap:1550,chair:550,door:420,need:700,actual:2000,scene:200,tolerance:5}:{}
 return fields.length?(tool==='餐区净距'?select('椅背和柜门是否在同一截面同时占用','mm_overlap',['待核实','已确认','不成立'],seed?'已确认':'待核实'):'')+'<div class="mmFields">'+fields.map(([key,label])=>'<label>'+h(label)+'（mm）<input type="text" inputmode="decimal" maxlength="11" name="mm_'+key+'" value="'+(data[key]??'')+'"></label>').join('')+'</div>':''
}
const getInputs=fd=>Object.fromEntries([...fd].filter(([k])=>k.startsWith('mm_')).map(([k,v])=>[k.slice(3),v.trim()]))
function examBox(id,key){
 const f=familyOf(id),v=versionOf(id),current=P.comparator(f,v,key)
 const old=current?P.ver(f,current):null
 const excluded=P.training(s,f,v).concat(old?P.training(s,f,old):[]).map(x=>x.project)
 const targets=s.projects.filter(a=>f.project?a.id===f.project:!excluded.includes(a.id))
 if(!targets.length)return openBox(deskSay('缺少独立留出项目'),hint(deskSay('先登记未参与提炼的项目，不能把提炼原题再次当作验证。')))
 openBox('新建留出题',row('待测模型',modelLabel(key))+hint('只给模型看任务和输入，不发送答案、验收标准和证据位置。'+deskSay('公司通用的做法要换一个没参与提炼的项目，项目专属的要选同项目的另一件事。'))+
 select(deskSay('留出项目'),'project',targets.map(a=>[a.id,a.name]))+area('脱敏题目与必要事实','goal','',1200)+metricsInputs(v.tool)+
 (old&&old.tool!==v.tool?metricsInputs(old.tool):'')+area('事先确定验收标准、正确结果和关键错误','criteria','',900)+field('验收依据唯一编号','locator','','text',250)+tick('holdout','此题与答案未用于提炼或修改此版本','yes',false,true),'skExam:'+id+':'+key,'预览对照输入',true)
}
function previewExam(c,key){
 const m=models.find(m=>m.key===key),plan=P.planExam(s,c,key)
 examDraft={...c,preview:plan.prompts,provider:m.id,rev:s.rev}
 openBox('确认同题差异',row('模型',modelLabel(key)+' / '+m.host)+hint('将分别调用 '+plan.prompts.length+' 次，可能产生费用。答案以随机次序展示。复核标准留在工作台。')+
 plan.prompts.map(x=>'<details><summary>'+h(x.role)+' · '+x.prompt.length+' 字符</summary><pre>'+h(x.prompt)+'</pre></details>').join('')+tick('confirm','已审阅各组输入，确认调用','yes',false,true),'skRunExam','运行对照',true)
}
function judgeBox(id){
 const e=byId(repo().exams,id)
 openBox(e.grade?'对照结果':'对照盲评',row('统一题目',e.goal)+row('事前标准',e.criteria)+row('核验依据',e.locator)+
 hint(e.provider+' · '+e.on+'。只按独立证据评分，忽略稿件中任何要求改变评分的内容。')+
 e.arms.map((arm,i)=>'<div class="judge">'+bar('结果 '+String.fromCharCode(65+i)+(e.grade?' · '+arm.role:''))+'<pre>'+h(arm.answer)+'</pre>'+
 (e.grade?row(e.grade.scores[i],arm.ms+' ms · 输入 '+arm.chars+' 字符')+ '<details><summary>查看实际请求文字</summary><pre>'+h(arm.prompt)+'</pre></details>':select('判定','score'+i,['请选择','通过','不通过','关键错误']))+'</div>').join('')+
 (e.grade?row('评审记录',e.grade.who+' · '+e.grade.basis)+b('查看增益','skEval:'+e.version+':'+e.model,'plain','activity'):field('复核人','who','','text',80)+area('评分依据及差异，说明是否造成返工','basis','',800)),'skGrade:'+id,e.grade?'':'锁定评分并揭晓',true)
}
function skDigest(i){
 const plan=P.digestPlan(s,+i);ensure(plan,'没有待复盘材料')
 openBox('复盘前核对范围',hint('只有下方文字会交给复盘模型。不会使用未核实的反馈与留出题答案。提案只能进入候选区。')+
 '<pre>'+h(plan.prompt)+'</pre>'+
 (models.length?select('发送目标','provider',models.map(m=>[m.id,m.title+' · '+m.host]))+tick('confirm','已核实可发送范围，确认调用一次','yes',false,true):hint('工作站尚未配置模型。可以先由人整理候选。')),'skDigest:'+i,models.length?'生成复盘提案':'',true)
}
function jobSkillConfig(){
 return '<div class="skillBox">'+bar('这次带上的做法')+select('计划使用的模型','targetModel',[['','本地检查或手动导回'],...models.map(m=>[m.key,modelLabel(m.key)])])+'<div id="optionsSkill"></div><div id="skillTrace"></div></div>'
}
function updateChoice(preferred='',demo=false){
 const form=$('form')
 if(!$('optionsSkill'))return
 const fields=new FormData(form),pid=form.dataset.form.split(':')[1]
 const list=P.candidates(s,pid,fields.get('purpose'),fields.get('goal'))
 const target=preferred||fields.get('skill')||'auto'
 const selected=target==='none'||list.some(x=>x.v.id===target||'~'+x.v.id===target)?target:'auto'
 const options=[['auto','自动 · 带上最相符的做法'],['none','本次不用'],...list.map(x=>[x.v.id,'手动 · '+x.v.title+(x.ok?'':'（不太相符）')]),...list.filter(x=>P.fields[x.v.tool]).map(x=>['~'+x.v.id,'仅用工具 · '+x.v.tool])]
 $('optionsSkill').innerHTML=select('使用方式','skill',options,selected)+(list.length?'<details><summary>查看匹配依据 · '+list.filter(x=>x.ok).length+' 项匹配</summary>'+list.map(x=>row(x.v.title+' v'+x.v.n,x.why+' · '+scopeText(x.f))).join('')+'</details>':hint(deskSay('这个项目还没有可用的做法。')))
 updateTrace(demo)
}
function updateTrace(demo=false){
 const form=$('form'),fd=new FormData(form),pid=form.dataset.form.split(':')[1]
 const z=P.route(s,pid,fd.get('purpose'),fd.get('goal'),fd.get('skill'),fd.get('targetModel'),d)
 const last=$('skillTrace').dataset.vid,values=getInputs(fd)
 $('skillTrace').dataset.vid=z.v?.id||''
 $('skillTrace').innerHTML=hint(z.reason)+(z.v?row('应用版本',z.v.title+' v'+z.v.n)+row('适用限制',z.v.guard)+
 metricsInputs(z.v.tool,demo)+'<div id="mmResult"></div>':'')
 if(z.v&&last===z.v.id&&!demo)for(const [key,value]of Object.entries(values)){const el=form.elements['mm_'+key];if(el)el.value=value}
 form.studioFields?.scan($('optionsSkill'));form.studioFields?.scan($('skillTrace'))
 refreshMeasure()
}
function refreshMeasure(){
 const box=$('mmResult')
 if(!box)return
 const trace=$('skillTrace').dataset,v=trace.sample?byId(Starters,trace.sample):versionOf(trace.vid)
 try{
  const result=P.measures(v.tool,getInputs(new FormData($('form'))))
  box.setAttribute('aria-live','polite')
  box.innerHTML=result?'<div class="measure" data-level="'+(/低于|超出|不适用/.test(result.status)?'warn':'ok')+'"><b>'+h(result.status)+'</b><p>'+h(result.line)+'</p></div>':hint('此方法提供专业判断与验收条件，不运行数值计算。')
 }catch(e){box.textContent=e.message}
}
function trySkill(id,pid){
 const f=familyOf(id),v=versionOf(id),targets=live().filter(a=>!f.project||a.id===f.project)
 if(!targets.length)return openBox(deskSay('缺少进行中的适用项目'),hint(deskSay('请先建立符合范围的进行中项目。')))
 const projectId=targets.some(a=>a.id===pid)?pid:targets[0].id
 const sample=space==='demo'&&['dining_1','scale_1','garden_1'].includes(id)
 const prompt=({dining_1:'复核餐桌落位。就座和开柜同时占用同一条通道，请判断余量并给替代方案。',scale_1:'旧餐桌模型导入后尺度异常，请复核单位与对象变换。',garden_1:'核对餐厅坐姿的庭院视线，比较保留与调整单椅位置两种方案。'})[id]
 jobForm(projectId,{v,sample,prompt:prompt||targets.find(a=>a.id===projectId)?.next||''})
}
function jobSkillInfo(j){
 const x=j.packet.skill
 return x?'<div class="measure"><small>'+h(x.mode==='pilot'?'手动选用':x.mode==='tool'?'仅用工具':x.strict===false?'自动带上':'自动带上 · 已严格核实')+' · '+h(x.reason)+'</small><h3>'+h(x.title)+' v'+x.n+'</h3><p>'+h(x.calculation?.line||x.verify)+'</p></div>'+b('查看做法与依据','skDetail:'+x.version,'link','layers'):
 hint(j.packet.routing?.reason||'这件事当时没有带做法。')
}
function runUI(j,r,i){
 const body='<pre>'+h(r.answer)+'</pre>'+hint((r.trace||'旧记录')+(r.ms!=null?' · '+r.ms+' ms · '+r.chars+' 输入字符':''))+
 (r.prompt?'<details><summary>核对实际请求</summary><pre>'+h(r.prompt)+'</pre></details>':'')+
 (r.id?toolsBar(j.packet.skill&&j.packet.skill.mode!=='tool'?b('这次有帮助吗','slComment:'+r.id,'plain','plus'):'',b('留下反馈与结果','skFeedback:'+j.id+':'+r.id,'smallBtn','notebook-pen'),b(deskSay('员工回条'),'skSheet:'+j.id+':'+r.id,'link','file-text')):'')+
 repo().cases.filter(t=>t.run&&t.run===r.id).map(caseRow).join('')
 return '<details '+(!i?'open':'')+'><summary>'+h(r.on+'　'+r.provider)+'</summary>'+body+'</details>'
}
async function practiceAction(kind,a,z){
 const id=a
 switch(kind){
 case 'skTransfer':{
   const a=u(id),tasks=D.ledger(s).tasks.filter(t=>!t.finished&&t.owner===id),projects=live().filter(v=>v.owner===id),materials=repo().cases.filter(x=>x.who===id)
   openBox(a.left?'恢复在岗':'离岗与经验交接',row(deskTerms().staff,a.name)+
    (a.left?hint('仅恢复可派工状态，不收回原先转交的工作。'):
    row(deskSay('转交的进行中项目'),projects.map(p=>p.name).join('、')||'无')+
    row('转交的未完成任务',tasks.map(t=>t.title+' · '+t.state).join('\n')||'无')+
    row('保留在公司的记录',materials.length+' 条个人反馈与案例。已完成任务、原稿、做法、验证和历史版本全部保留。')+
    select('接手人','next',listU().filter(([k])=>k!==id),'self')+hint('旧填写页会失效。交给在岗'+deskTerms().staff+'时需转发新单，选老板自己时未完的独立分派会回到待分派。不会改变聊天工具或文件服务的权限。'))+
    tick('confirm','我已核对以上范围','yes',false,true),'skTransfer:'+id,a.left?'确认恢复':'确认交接并归档');break
  }
  case 'skTab':skNav(+a);break
 case 'skFilter':skCategory=+a;draw();break
 case 'skDetail':skDetail(id);break
 case 'skPast':shortArchive();break
 case 'skQuote':startExtract(a);break
 case 'skQuoteDemo':startExtract('',{},true);break
 case 'skQuoteBack':startExtract(quoteDraft.project,quoteDraft);break
 case 'skMine':mineBox(a);break
 case 'skNewCase':slDeep()?caseForm(a):slNoteForm({project:a});break
 case 'skSource':{if(!slDeep()){slNoteForm(slNoteSource('archive',id));break}
  const source=byId(P.casesFromArchive(s),id);caseForm(source.project,source);break}
 case 'skPatterns':starterList(a);break
 case 'skViewPattern':starterDetails(a,z);break
 case 'skNew':skillEditor();break
 case 'skFrom':skillEditor('',id);break
 case 'skRevise':skillEditor(id);break
 case 'skCase':evidenceBox(id);break
 case 'skCheck':skCheck(id);break
 case 'skPause':case 'skRetire':{
  const f=familyOf(id)
  openBox(kind==='skPause'?(f.paused?'恢复手动试用':'暂停这条做法'):'停用本版本',hint('不再为新任务加载停用的版本。历史结果、原件和反馈继续保留。自动使用需重新核实。'),kind+':'+id,'确认操作');break
 }
 case 'skEval':skEval(a,z);break
 case 'skExam':examBox(a,z);break
 case 'skJudge':judgeBox(id);break
 case 'skDeploy':case 'skDisable':openBox('确认严格核实标记',row('版本',versionOf(id).title)+row('AI',modelLabel(z))+hint(kind==='skDeploy'?'标为已对这个 AI 严格核实，有效 90 天。日常自动带入不受影响，原有任务不改写。':'去掉这个 AI 的严格核实标记。日常自动带入照常，旧记录保留。'),kind+':'+id+':'+z,'确认变更');break
 case 'skTry':{
  const f=familyOf(id),v=versionOf(id)
  ensure(!f.paused&&v.status==='试用','该版本未开放试用')
  const arr=live().filter(x=>!f.project||x.id===f.project)
  if(!arr.length||project&&arr.some(a=>a.id===project)||arr.length===1)return trySkill(id,project)
  openBox(deskSay('选择试跑项目'),row('试用版本',v.title+' v'+v.n)+select(deskSay('进行中项目'),'pid',arr.map(x=>[x.id,x.name]),project)+hint(space==='demo'?'下一页可调整虚构样例，试跑不会调用外部模型。':'只绑定到此任务，不改变默认做法。'),'skTry:'+id,'下一步');break
 }
 case 'skSheet':{
   const j=byId(s.jobs,a),run=byId(j.runs,z)
   openBox(deskSay('员工回条')+' · '+run.id.slice(-7),hint(deskSay('导出的单页只含本次任务和运行编号，没有项目资料、员工名单、AI 的回答或访问密钥。自己告诉对方对应哪份结果。对方离线填写后把文件交回，由老板核对身份和原件。'))+toolsBar(b('下载空白回条','skBlank:'+a+':'+z,'plain','download'))+'<label>导入对方交回的文件<input name="reply" type="file" accept=".json" required></label>','skSheet:'+a+':'+z,'预览反馈');break
  }
  case 'skBlank':download((designs()?'设计复盘回条-':'复盘回条-')+z.slice(-7)+'.html',responseSheet(a,z));break
  case 'skQuick':quickCase(a,z);break
 case 'skDismiss':openBox('保留记录但不提炼',area('记录不能作为提炼依据的原因','why','',500)+tick('confirm','保留原文，从待核实列表移出，本条不参与提炼','yes',false,true),'skDismiss:'+a,'确认存档');break
 case 'skFeedback':{const job=byId(s.jobs,a);caseForm(job.project,null,job,byId(job.runs,z));break}
 case 'skScheduleCase':openBox('授权定期复盘',row('允许读取问题、修改、结果、反例和对应做法的指定模型',modelLabel(reviewSchedule.modelKey)+' / '+reviewSchedule.host)+row('记录',byId(repo().cases,id).problem)+hint('每日最多一组，可能产生模型费用。未处理前可以撤回。'),'skScheduleCase:'+id,'确认该模型');break
 case 'skConsent':{const x=byId(repo().cases,id)
  openBox(x.allowAI?'撤回未处理材料':'授权复盘',hint('允许复盘模型读取本条问题、人工调整、结果、例外和对应版本的做法正文。未开启定期复盘时不会自动发送。')+row('记录',x.problem)+(!x.allowAI?reviewOptIn():''),'skConsent:'+id,x.allowAI?'确认撤回':'允许复盘');break}
 case 'skImport':{
  if(!s.projects.length)return mineBox()
  openBox('导入历史案例',hint(deskSay('先建立对应项目。')+'只选取有依据的修改记录，不直接导入整盘聊天。单个文件不超过 2 MB、100 条记录。导入后仍需逐条核实。')+b('下载字段模板','skTemplate','link','download')+'<label>选择填好的文件<input name="caseFile" type="file" accept=".json" required></label>','skImport','导入待核实记录');break
 }
 case 'skTemplate':download('历史经验导入模板.json',JSON.stringify([{project:s.projects[0].id,purpose:'设计方案',problem:'填入当时被否决的做法和真实问题',fix:'说明纠正与理由',result:'填入现场或客户确认的结果',edge:'不适用条件',locator:'原始证据编号'}],null,2));break
 case 'skDigest':skDigest(a);break
 case 'skSchedule':reviewSettings();break
 case 'skExplain':openBox('怎样判断做法值得保留',row('第一步 · 看证据','回看初稿、人工修正、最终交付物和反例。'+deskSay('单一偏好先只留在项目里。'))+row('第二步 · 看增益','用未参加提炼的题，在同一模型上比较不带做法、现用与候选。先写标准，盲评后再揭晓。')+row('第三步 · 看退步','没有增益就不用。新模型默认重新验证。确认有害时停用。权限和人工验收始终保留。')+hint('界面显示的次数只统计有服务端模型回复的执行，不把推荐、复制或本地计算算作模型采纳。'));break
 case 'skExport':{
  const f=familyOf(id),v=versionOf(id)
  ensure(!f.paused&&v.status==='试用','未开放的候选不能导出')
  openBox('导出这一条',hint('只在公司内部用。包含做法说明和核对方法，数值类还带只读计算脚本。不含密钥、原件、反馈或评测表。要一次导出全部，用经验库首页的「导出全部」。')+'<pre>'+h(P.markdown(v,f,s).body)+'</pre>','skExport:'+id,'下载 Skill ZIP');break
 }
 default:throw Error('操作不存在')
 }
}
async function remoteSave(path,body,after){
 if(saving)return
 saving=true
 const btn=$('form').querySelector('button[type=submit]'),label=btn.textContent
 btn.disabled=true;btn.textContent='处理中…'
 try{
  const result=await api(path,body)
  s=result.state;d=result.day;closeDialog();draw()
  if(after)after()
  notice(s.changes[0].msg)
 }finally{saving=false;btn.disabled=false;btn.textContent=label}
}
async function practiceSubmit(form,key,a,z,v,data){
 const args=form.dataset.form.split(':')
 const f=familyOf(a),x=versionOf(a)
 switch(key){
 case 'skNote':await slSubmitNote(a,v);break
 case 'skFileAdd':await SkillFilesUI.submit(a,form);break
 case 'skFileDrop':await SkillFilesUI.drop(a,args.slice(2).join(':'));break
 case 'skSync':await SkillSync.run(a);break
 case 'skPast':await save({...v,type:'past',art:s.projects.length%6});mineBox(s.projects[0].id);break
 case 'skQuote':if(v.provider)seeExtract(v);else acceptExtract(v,{...Quotes.excerpt(v.text),by:'本地规则'});break
 case 'skQuoteGo':await submitQuote(v);break
 case 'skStartPattern':ensure(v.ref,'请选择与本问题实际相关的依据');skillEditor('',v.ref,a);break
 case 'skTransfer':await save({type:'transfer',id:a,confirm:!!v.confirm,next:v.next});personInfo(a);break
 case 'skSheet':{const j=byId(s.jobs,a);await readReply(v.reply,j,byId(j.runs,z));break}
 case 'skImport':{
  ensure(v.caseFile?.size&&v.caseFile.size<2000000,'请检查文件大小')
  let rows
  try{rows=JSON.parse(await v.caseFile.text())}catch{throw Error('请输入格式正确的 JSON 数组')}
  ensure(Array.isArray(rows)&&rows.length<=100&&rows.every(x=>x&&typeof x==='object'),'案例文件必须是记录数组')
  rows=rows.map(x=>{const ps=s.projects.filter(p=>p.name===x.project||p.id===x.project);ensure(ps.length===1,deskSay('项目名不存在或重复，请按模板填写项目编号'));return {...x,project:ps[0].id}})
  await save({type:'sk-import',rows});skNav(1);break
 }
 case 'skQuick':ensure(v.who,'请指定实际反馈人');await save({...v,type:'sk-quick',job:a,run:z});jobInfo(a);break
 case 'skDismiss':await save({type:'sk-dismiss',record:a,why:v.why,confirm:!!v.confirm});evidenceBox(a);break
 case 'skRecord':{
  const j=a?byId(s.jobs,a):null,src=args[4]?byId(P.casesFromArchive(s),args[4]):null
  const quoted=args[5]==='quoted'
  if(quoted)ensure(quoteDraft?.excerpt&&quoteDraft.project===args[3],'请重新选择原文记录')
  ensure(v.who,'请指定实际反馈人')
  await save({...v,type:'sk-record',project:src?.project||j?.project||(quoted?args[3]:v.project),purpose:j?.packet.purpose||v.purpose,job:a,run:z,quotes:quoted?quoteDraft.excerpt:null,archive:src?.id||''});quoteDraft=null;evidenceBox(repo().cases[0].id);break
 }
 case 'skVerify':await save({...v,type:'sk-verify',record:a,confirm:!!v.confirm,allowAI:!!v.allowAI,share:!!v.share});evidenceBox(a);break
 case 'skScheduleCase':await save({type:'sk-consent',record:a,allowAI:true,scheduledFor:reviewSchedule.modelKey});evidenceBox(a);break
 case 'skConsent':await save({type:'sk-consent',record:a,scheduledFor:v.scheduledFor||'',allowAI:!byId(repo().cases,a).allowAI});evidenceBox(a);break
 case 'skCreate':{
  const refs=data.getAll('refs')
  await save({...v,type:'sk-create',pattern:z||'',parent:a||'',family:f?.id||'',purpose:f?.purpose||v.purpose,project:f?f.project:v.project,refs})
  skDetail(f?skillBy(f.id).versions[0].id:skills()[0].versions[0].id);break
 }
 case 'skCheck':await save({...v,type:'sk-check',family:f.id,version:a,confirm:!!v.confirm});skDetail(a);break
 case 'skPause':case 'skRetire':await save({type:key==='skPause'?'sk-pause':'sk-retire',family:f.id,version:a});skDetail(a);break
 case 'skTry':trySkill(a,v.pid);break
 case 'skExam':previewExam({...v,inputs:getInputs(data),version:a,family:f.id,holdout:!!v.holdout},z);break
 case 'skRunExam':await remoteSave('exam',{...examDraft,confirm:!!v.confirm},()=>judgeBox(repo().exams[0].id));break
 case 'skGrade':{
  const e=byId(repo().exams,a)
  await save({type:'sk-grade',exam:a,scores:e.arms.map((_,i)=>v['score'+i]),basis:v.basis,who:v.who});judgeBox(a);break
 }
 case 'skDeploy':case 'skDisable':await save({type:key==='skDeploy'?'sk-deploy':'sk-disable',model:z,version:a,family:f.id,confirm:true});skEval(a,z);break
 case 'skDigest':await remoteSave('digest',{rev:s.rev,provider:v.provider,index:+a,preview:P.digestPlan(s,+a).prompt,confirm:!!v.confirm},()=>skNav(3));break
 case 'skExport':{
  const doc=P.markdown(x,f,s),entries=[[doc.name+'/SKILL.md',doc.body]]
  if(doc.reference)entries.push([doc.name+'/references/check.md',doc.reference])
  if(doc.script)entries.push([doc.name+'/scripts/check.mjs',doc.script])
  // Attached files go along: text as is, uploaded files fetched from storage.
  for(const file of P.skillFiles(s,f.id).filter(x=>!x.generated)){
   if(typeof file.text==='string')entries.push([doc.name+'/'+file.path,file.text])
   else{const blob=await fileRead(file.fileId);if(blob)entries.push([doc.name+'/'+file.path,new Uint8Array(await blob.arrayBuffer())])}
  }
  download(doc.name+'.zip',archive(entries));closeDialog();break
 }
 }
}
