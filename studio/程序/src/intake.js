let quoteDraft=null
const quoteRows=doc=>'<details open><summary>逐行核对原文 · '+h(doc.by)+'</summary>'+Object.keys(Quotes.fields).map(k=>{
 const part=doc.picked[k]
 return row(Quotes.fields[k]+(part?' · 第 '+part.line+' 行':''),part?part.text:'未找到，需查原件')
}).join('')+'</details>'
function shortArchive(){
 openBox(deskSay(ended('登记已交付的项目')),hint(deskSay(designs()?'只登记与复盘相关的旧案。可用项目代号，不需要先补齐面积、联系人或完整资源。':'只登记想回头总结的那些。写个名字或代号就行，不用先补齐联系人和文件。'))+
 duo(field(deskSay('项目名或代号'),'name','','text',65),field(ended('交付日期'),'closed','','date',10))+(designs()?select('类型','category',types)+
 field('设计风格（选填）','style','','text',80,false):'<input type="hidden" name="category" value="其他">')+area(ended('交付复盘摘记（选填）'),'summary','',1600,false),'skPast','保存并整理经验')
}
function startExtract(pid='',pre={},sample=false){
 if(!s.projects.length)return shortArchive()
 const demo=sample&&space==='demo'
 const text=demo?'问题：书柜移门打开后与落地灯底座相撞。\n修改：画出门扇全行程，把灯座移出开启范围，保留座位取书动线。\n结果：完工复验记录确认门可全开，读者能从坐位取书。\n反例：不同轨道与回转门要分别核对，不能沿用原案灯位。':pre.text||''
 openBox('从原文提取证据',hint('一段只整理一个问题。选取已获授权的会审纪要、退改意见或复验记录，去掉姓名、地址和价格。空行不计入行号。')+
 duo(select(designs()?'旧案归属':deskSay('属于哪个项目'),'project',listP(),demo?'p5':pid),select('任务类型','purpose',purposes,pre.purpose))+field('依据位置或原件编号','locator',demo?'虚构复验记录 · A-09':pre.locator||'','text',250)+
 area('粘贴原文，每行一条事实','text',text,12000)+
 hint('按「问题、修改、结果、反例」开头的行来提取。接了 AI 的，还可以让 AI 选原文行号。只有选中的行会随记录留下。')+
 (space==='demo'&&!demo&&!pre.text?b('载入虚构复验记录','skQuoteDemo','link','file-text'):'')+
 select('整理方式','provider',[['','本地摘录 · 不发送'],...models.map(m=>[m.id,'预览 AI 摘录 · '+m.title+' / '+m.host])],pre.provider),'skQuote','下一步',true)
}
function seeExtract(v){
 const model=byId(models,v.provider)
 quoteDraft={...v,preview:Quotes.prompt(v.text),rev:s.rev}
 openBox('核对一次性摘录请求',row('发送目标',model.title+' / '+model.host)+hint('会发送下方文字，可能产生费用。'+deskSay('系统只接收原文行号，结果不会直接写入项目。原件编号与项目名不会作为独立字段发送。'))+
 '<pre>'+h(quoteDraft.preview)+'</pre>'+b('返回编辑原文','skQuoteBack','link','arrow-left')+
 tick('confirm','已查看输入，确认有权发送且已脱敏','yes',false,true),'skQuoteGo','提取证据行',true)
}
function acceptExtract(v,result){
 const excerpt=Quotes.receipt(result)
 quoteDraft={project:v.project,locator:v.locator,purpose:v.purpose,excerpt}
 caseForm(v.project,{...result.values,locator:v.locator,purpose:v.purpose,excerpt})
}
async function submitQuote(v){
 ensure(quoteDraft&&quoteDraft.rev===s.rev,'数据已改变，请重新整理')
 saving=true
 const form=$('form'),btn=form.querySelector('button[type=submit]'),draft=quoteDraft
 btn.disabled=true;btn.textContent='正在选取证据…'
 try{
  const resp=await api('extract',{provider:draft.provider,rev:s.rev,confirm:!!v.confirm,preview:draft.preview,text:draft.text})
  if($('dlg').open&&form.isConnected)acceptExtract(draft,resp)
 }finally{saving=false;btn.disabled=false;btn.textContent='提取证据行'}
}
function starterList(id=''){
 const x=id?byId(repo().cases,id):null
 openBox('公司行业模板',hint('可用客户自己的依据校准。每份模板只给出可验证的方法，不具备公司自动调用资格。产品更新保留本公司另存的版本。')+
 (x?row('已选材料',p(x.project).name+' · '+x.problem):'')+
 Starters.filter(t=>!x||x.purpose===t.purpose).map(t=>b(t.purpose+'　/　'+t.title,'skViewPattern:'+t.id+':'+id,'hit','layers')).join('')+
 hint(''+deskSay('先核实一份对应类型的项目材料，再整理为候选。')+'通过试用与留出验证后，按具体模型决定是否启用。'))
}
function starterDetails(name,id){
 const t=byId(Starters,name),refs=repo().cases.filter(x=>x.approved&&x.purpose===t.purpose)
 const matches=refs.filter(x=>P.fit(t,x).ok),others=refs.filter(x=>!P.fit(t,x).ok)
 const chosen=matches.find(x=>x.id===id)?.id||matches[0]?.id||''
 openBox(t.title,row('行业模板 v'+t.rev,t.purpose+' · '+t.tool)+(P.fields[t.tool]?b('用示例试算','slSample:'+t.id,'plain','activity'):'')+row('适用条件',t.trigger)+row('怎么判断',t.method)+row('例外情况',t.guard)+row('验收',t.verify)+
 (refs.length?hint((matches.length?'找到 '+matches.length+' 条可能相关的原始记录。':'尚未发现同时满足两组线索的材料。')+' 线索只用于缩小范围。其他同类记录需手动指定并说明关联。')+select('选一条已核实的依据开始校准','ref',[['','请选择符合当前问题的依据'],...matches.map(x=>[x.id,P.fit(t,x).hits.join('、')+' · '+p(x.project).name+' · '+cut(x.problem,40)]),...others.map(x=>[x.id,'其他同类 · '+p(x.project).name+' · '+cut(x.problem,40)])],chosen):hint('缺少可用的'+t.purpose+'依据。先整理一次有结果的历史记录。')+b(designs()?'从旧案提炼':'从以前的事里整理','skMine','mainBtn','layers'))+
 toolsBar(b('返回模板','skPatterns:'+id,'link','arrow-left')),'skStartPattern:'+name,refs.length?'按本公司案例校准':'',true)
}
function quickCase(jobId,runId){
 const j=byId(s.jobs,jobId),r=byId(j.runs,runId)
 openBox('一句话反馈',row('对应运行',cut(j.packet.goal,130)+' · '+r.provider)+
 select('反馈人','who',[['','请选择实际反馈人'],...listU()])+
 duo(select('本次帮助','rating',['有效','要修改','无增益','有害','未采用'],'要修改'),select('实际采用程度','adherence',['未核对','按方法执行','部分采用','未采用']))+
 area('哪一条有用，或哪里还得改','fix','',900)+field('回访日期（选填）','follow','','date',10,false)+hint('现在只记下线索。负责人补充结果、来源和例外后再决定是否复用。到期提醒只在今日页显示，不联系客户。'),'skQuick:'+jobId+':'+runId,'记下这条反馈')
}
function dueReviews(){
 const todo=P.followups(s,d)
 if(!todo.length)return ''
 return bar((designs()?'需要回访的设计结果 · ':'需要回访的结果 · ')+todo.length,b('全部反馈','skTab:1','link','layers'))+
 todo.map(x=>b(fmt(x.follow)+' · '+p(x.project).name+' · '+cut(x.fix,46),'skCase:'+x.id,'hit','clipboard-check')).join('')
}
const reviewOptIn=()=>reviewSchedule?tick('scheduledFor','另允许定期发送给 '+modelLabel(reviewSchedule.modelKey)+' / '+reviewSchedule.host+'，可能产生费用',reviewSchedule.modelKey):''
function reviewSettings(){
 const configured=models.filter(m=>m.revision)
 openBox('AI 复盘设置',row('当前',reviewSchedule?'按工作站时间每日 '+reviewSchedule.hour+' 时后检查 · '+reviewSchedule.host+' / '+modelLabel(reviewSchedule.modelKey):reviewBlocked?'配置未通过校验，定期复盘已关闭':'当前空间未开启')+
 (repo().lastCheck?row('上次处理尝试',repo().lastCheck+' · 成败请看复盘结果'):'')+
 hint('仅在服务运行且配置明确授权时，检查“我的公司”中核实过、单独授权给指定模型的材料。每日最多一组 6 条。没有材料时不会调用。')+
 row('人工确认点','复盘可建议删除、补充或不改。需要负责人检查候选，做同题验证，再单独授权。不能自动发布。')+
 (configured.length?bar('配置样例 · 默认关闭')+hint('供工作站负责人核实。模型、服务地址或版本变化后，需重新核对配置和每条材料的授权。')+
 configured.map(m=>row(m.title+' / '+m.revision+' / '+m.host,JSON.stringify({model:m.id,modelKey:m.key,hour:21,approved:false},null,2))).join(''):hint('还没有可用的模型。先接上一个，并写明它的版本。'))+
 hint('这里只能看，不能改。要改请找维护人。'))
}
