// Daily use is separate from the version editor. All labels come from the selected space.
let slScope='all',slQuery=''
const slSnapshot=()=>DailySkills.snapshot(s,d,models)
const slDate=on=>on===d?'今天':on===shift(d,-1)?'昨天':on.slice(0,4)===d.slice(0,4)?fmt(on):on
const slKey=v=>v.id==='finish-study'?'finish':v.tool==='餐区净距'?'table':v.tool==='模型尺度'||v.purpose==='Blender 建模'?'model':v.purpose==='效果图'?'view':'plan'
const slRunLabel=x=>({provider:'AI 调用',local:'本地检查',manual:'手动导回',tool:'仅用工具'})[x.kind]
function slOutcome(x){
 if(x.contested)return '反馈需核对'
 if(x.adoption)return '结果已采纳'
 if(x.used)return '已核实采用'
 if(x.kind==='provider')return 'AI 已回复'
 if(x.kind==='manual')return '已录入外部回复'
 if(x.kind==='tool')return '仅核对数值'
 const calc=x.skill.calculation
 const gap=calc?.line?.match(/(差|余量) ([0-9.]+) mm/)
 return gap?'净距'+(gap[1]==='差'?'还差 ':'余量 ')+gap[2]+' mm':calc?.status||'已生成检查清单'
}
const slCardCopy=v=>space==='demo'&&v.origin==='演示样例'?({
 dining_1:'就座时打开柜门，过道还剩多宽？按现场尺寸核对。',
 scale_1:'把旧家具模型放进新场景时，先核对单位和尺寸偏差。',
 garden_1:'坐下来还能看到院子里的主树吗？对比两种座椅摆位。'
})[v.id]||v.trigger:v.trigger
const slHasCalc=v=>!!P.fields[v.tool]
const slFamilyItem=id=>slSnapshot().byFamily.get(familyOf(id).id)
const slTargets=f=>live().filter(a=>!f.project||f.project===a.id)
const slEnabled=(f,v)=>!f.paused&&v.status==='试用'&&(!f.project||!p(f.project).closed)
const slKinds={all:'全部',company:'公司通用',project:'项目专属'}
function slDrawing(v){
 const key=slKey(v)
 const chair='<g stroke-width="1.55"><rect x="-10" y="-10" width="20" height="20" rx="6" fill="var(--sl-paper)"/><path d="M-11 0v-6q0-6 6-6h10q6 0 6 6v6" stroke-width="2.4" /></g>'
 const table='<g class="slGuides"><path d="M44 15v115M156 15v115M20 72h168M22 43h152M22 101h152M20 15V130"/><path d="M39 19h122M45 13l-4 11m117-11-4 11" stroke-dasharray="none"/></g>'+
 '<rect x="44" y="43" width="112" height="58" rx="17" fill="var(--sl-paper)" stroke-width="1.7"/>'+
 [68,100,132].map(x=>'<g transform="translate('+x+' 36)">'+chair+'</g><g transform="translate('+x+' 108) rotate(180)">'+chair+'</g>').join('')+
 '<path d="M174 21h13v102h-13zM174 72h13"/><g class="slSweep"><path d="M174 21v51h-51A51 51 0 0 1 174 21Z" fill="var(--sl-accent)" fill-opacity=".13" stroke="var(--sl-accent)" stroke-dasharray="3 3"/><path d="M174 72h-51" stroke="var(--sl-accent)" stroke-width="2.5"/></g><circle cx="100" cy="72" r="9"/><path d="M96 74q-1-8 6-6-1 7-6 6zM101 76l-2-6"/>'
 const model='<g class="slGuides"><path d="M12 56l173 83M13 86l149-73M17 109L185 26M55 134l131-65M13 23l173 84M37 12l152 72M101 5v137M39 31v68M161 33v72"/></g><path d="M38 88l63 31 61-31-61-30z" fill="currentColor" fill-opacity=".13" stroke="none" transform="translate(5 9)"/>'+
 '<g stroke-width="1.55" stroke-linejoin="round"><path d="M41 55v34l7 4V59m104 0v34l7-4V55M96 82v35l5 3 6-3V82" fill="var(--sl-paper)"/><path d="M38 53v7l63 31 61-31v-7l-61 31z" fill="var(--sl-paper)"/><path d="M38 53l63-31 61 31-61 31z" fill="var(--sl-paper)"/><path d="M100 84v7M101 120V91M51 53l50-24 48 24-48 24z" opacity=".55" stroke-width="1"/><g stroke="var(--sl-accent)" class="slMeasure"><path d="M164 66l14 7M109 96l14 7M117 101l56-29M115 95l1 10M172 67l1 10"/></g></g>'
 const view='<g class="slGuides"><path d="M17 18h168M15 116h172M32 7v123M169 7v126M15 79h172M101 7v127"/></g><path d="M32 18h137v98H32zM40 25h121v84H40zM82 25v84M133 25v84M24 116h155" stroke-width="1.55" fill="none"/>'+
 '<path d="M39 89Q62 72 80 78T112 77T161 70M110 110q3-24 2-59m0 26-11-19m11 13 12-16m-12 7-6-12" opacity=".8"/><path d="M93 57q-4-11 6-14 2-14 17-9 9-1 11 10 10 6 4 14-6 8-21 5-15 3-17-6z" fill="currentColor" fill-opacity=".1"/><path d="M21 113v-10q0-14 17-14h25q14 0 14 15v10M27 102h44M34 114v8M65 114v8" fill="var(--sl-paper)" stroke-width="1.9"/><path d="M39 77l73-28M39 77l98-4" class="slMeasure" stroke="var(--sl-accent)" stroke-dasharray="4 3"/><circle cx="39" cy="77" r="3" fill="var(--sl-accent)" stroke="none"/>'
 const plan='<path class="slGuides" d="M18 37h165M18 102h165M59 12v119M143 12v119M101 7v130"/><path d="M38 25h124v94H38V25Zm4 4h116v86H42Zm48 0v44H42m66-44v43h50M82 115V93h-9M45 54h42M136 31v39" stroke-width="1.8"/><path d="M111 114v-22a22 22 0 0 1 22 22" stroke="var(--sl-accent)"/>'
 const finish='<path d="M41 28h118v88H41zM37 25h126M37 120h126M97 28v88"/><path d="M48 35h42v51H48z" fill="currentColor" fill-opacity=".25"/><path d="M104 35h47v51h-47z" fill="currentColor" fill-opacity=".1"/><path class="slGuides" d="M46 28v-15M154 28v-15M32 86h136M39 43h124"/><path d="M50 92h33M50 97h23M106 92h32M106 97h22M48 20h103m-105-4 5 8m98-8 4 8"/><path d="M115 46l-6 7m19-7-17 19m14-7-12 13" stroke="var(--sl-accent)"/>'
 return '<svg aria-hidden="true" class="slDrawing" viewBox="0 0 200 144" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">'+({table,model,view,plan,finish})[key]+'</svg>'
}
function slConnection(z){
 if(!z.modelCount)return '未接入 AI'
 if(z.deployed)return z.deployed+' 项可自动匹配'
 return '自动匹配未启用'
}
function slHome(){
 const z=slSnapshot(),x=z.highlight,item=x?z.byFamily.get(x.skill.family):z.favorite
 const v=x?versionOf(x.skill.version):item?.v||Starters[0]
 const today=z.today,activity=[today.model?'AI 调用 '+today.model+' 次':'',today.local?'本地检查 '+today.local+' 次':''].filter(Boolean)
 const summary=activity.join(' · ')||(today.manual?'手动导回 '+today.manual+' 次':z.deployed?z.deployed+' 项可自动匹配':z.ready.length?z.ready.length+' 项可试用':z.items.length?z.items.length+' 项已收录':'从旧案积累经验')
 const status=x?slDate(x.run.on)+' · '+x.project.name+' · '+slRunLabel(x):!item?'行业示例':(space==='demo'&&v.origin==='演示样例'?'演示':item.state)+' · '+item.scope
 const test=!x&&item?.canUse&&slHasCalc(v)
 const action=x?'slResult:'+x.run.id:!item?'slSample:'+v.id:test?'oCalc:'+v.id:'slDetail:'+v.id
 const cta=x?slOutcome(x)+' · 查看':!item?'用示例试算':test?'试算一下':'查看做法'
 const title=x?x.skill.title:v.title
 return '<section class="slSpot" aria-label="技能库动态">'+
 '<button class="slSpotHead" data-act="slLibrary"><span class="slHeading">'+ic('sparkles')+'技能库</span><span class="slToday">'+h(summary)+'</span><span class="slMore">全部技能'+ic('arrow-right')+'</span></button>'+
 '<button class="slSpotBody slTone-'+slKey(v)+'" data-act="'+h(action)+'"><span class="slSpotText"><small>'+h(status)+'</small><strong>'+h(title)+'</strong><span>'+h(cta)+ic('chevron-right')+'</span></span>'+slDrawing(v)+'</button></section>'
}
function slActivityLine(entry){
 const {run,skill,project}=entry
 return '<button class="slHistoryLine" data-act="slResult:'+h(run.id)+'"><span class="slLogMark slTone-'+slKey(skill)+'">'+ic(({local:'clipboard-check',manual:'notebook-pen',provider:'sparkles',tool:'box'})[entry.kind])+'</span><span class="slWork"><small>'+h(slDate(run.on)+' · '+project.name+' · '+slRunLabel(entry))+'</small><strong>'+h(skill.title)+'</strong><span>'+h(cut(entry.j.packet.goal,62))+'</span></span><span class="slResponse">'+h(slOutcome(entry))+ic('chevron-right')+'</span></button>'
}
function slInfo(z){
 const state=reviewSchedule?'已配置定期复盘，只处理获准的案例。':reviewBlocked?'复盘模型配置已变化，已暂停定期复盘。':'定期复盘未开启。'
 return '<details class="slInfo"><summary>'+ic('info')+'技能什么时候会用上？</summary>'+
 hint((z.modelCount?'当前接入 '+z.modelCount+' 个模型。':'这里未接入外部模型。可以本地试算，或把任务书复制给自己的 AI。')+'已验证的技能只在项目、任务和模型都匹配时自动带入。新版本需重新验证。'+state)+
 hint('本地试算不写入记录。保存本地检查、手动导回和仅用工具会单独标记。收到模型答复才计作一次 AI 调用，项目采纳结果不等于这项技能一定有效。')+
 toolsBar(b('管理版本与验证','skTab:0','link','settings-2'),b('查看案例与反馈','skTab:1','link','notebook-pen'))+'</details>'
}
function slCard(item){
 const {f,v,scope,state,canUse}=item
 const last=item.activity.find(x=>x.kind!=='tool'),pending=item.feedback.filter(P.pending)
 const source=v.refs.map(k=>repo().cases.find(x=>x.id===k)).find(x=>x?.approved)
 const intro=last?slDate(last.run.on)+' · '+last.project.name+' · '+slRunLabel(last):source?'来自 '+p(source.project).name:f.purpose
 const cta=canUse&&slHasCalc(v)?b('试算','oCalc:'+v.id,'slInline','arrow-right'):canUse&&slTargets(f).length?b('用于项目','slApply:'+v.id,'slInline','arrow-right'):b('查看详情','slDetail:'+v.id,'slInline','chevron-right')
 return '<article class="slCard slTone-'+slKey(v)+'"><button class="slOpen" data-act="slDetail:'+h(v.id)+'"><span class="slArt">'+slDrawing(v)+'<span class="slStatus">'+h(state)+'</span></span><span class="slBody"><small>'+h(scope+' · '+v.purpose)+'</small><strong>'+h(v.title)+'</strong><span>'+h(slCardCopy(v))+'</span></span></button>'+
 '<div class="slFoot"><small>'+h(pending.length?pending.length+' 条反馈待核实':intro)+'</small>'+cta+'</div></article>'
}
function slEmpty(){
 return '<div class="slBegin"><div><h2>把一次有效的改法留下来</h2>'+hint('从已交付项目、返工记录或客户确认过的结果开始。')+'</div>'+b('从旧案提炼','skMine','mainBtn','folder-input')+'</div>'+
 bar('行业模板')+hint('这些是参考示例。核对公司自己的案例后，再提炼为技能。')+
 '<div class="slSamples">'+Starters.map(t=>'<button class="slSample slTone-'+slKey(t)+'" data-act="skViewPattern:'+h(t.id)+'"><span>'+slDrawing(t)+'</span><span><small>'+h(t.purpose)+'</small><b>'+h(t.title)+'</b></span>'+ic('chevron-right')+'</button>').join('')+'</div>'
}
function slLibraryBody(z){
 const filtered=z.items.filter(x=>(slScope==='all'||(slScope==='project')===!!x.f.project)&&matches(slQuery,x.scope,x.f.purpose,x.v.title,x.v.trigger,slCardCopy(x.v),x.v.method,x.v.match,x.v.tool,x.state))
 if(!filtered.length)return blank('没有找到相符的技能。',b('查看全部','slReset','plain'))
 return '<div class="slGrid">'+filtered.map(slCard).join('')+'</div>'
}
function slFilters(z){
 return '<div class="slPills">'+Object.entries(slKinds).map(([k,text])=>'<button data-act="slFilter:'+k+'" aria-pressed="'+(slScope===k)+'">'+text+'<span>'+z.items.filter(x=>k==='all'||(k==='project')===!!x.f.project).length+'</span></button>').join('')+'</div>'
}
function slLibrary(){
 const z=slSnapshot()
 const headText=space==='demo'?'演示数据 · '+slConnection(z):slConnection(z)
 return '<div class="slHead">'+head('技能库',b('使用记录','slHistory','plain','history')+(z.items.length?b('从旧案提炼','skMine','plain','folder-input'):''),headText)+'</div>'+
 (z.items.length?'<div class="slFilters"><div id="slViews">'+slFilters(z)+'</div><div class="crewSearch">'+ic('search')+'<input type="search" id="slQuery" aria-label="搜索技能或项目" placeholder="搜索技能或项目" value="'+h(slQuery)+'"></div></div><div id="slItems">'+slLibraryBody(z)+'</div>':slEmpty())+
 (z.activity.length?bar('最近使用',b('全部记录','slHistory','subAction','arrow-right'))+z.activity.slice(0,3).map(slActivityLine).join(''):'')+
 '<div class="slTools">'+slInfo(z)+b('维护技能','skTab:0','subAction','settings-2')+'</div>'
}
function slUpdate(reset=false){
 const z=slSnapshot()
 if(reset){slScope='all';slQuery='';$('slQuery').value=''}
 $('slViews').innerHTML=slFilters(z)
 $('slItems').innerHTML=slLibraryBody(z)
}
document.addEventListener('input',ev=>{
 if(ev.target.id==='slQuery'){slQuery=ev.target.value;$('slItems').innerHTML=slLibraryBody(slSnapshot())}
})

function slHistoryBody(z){
 const events=z.activity.filter(x=>matches(slQuery,x.project.name,x.skill.title,x.j.packet.goal,slRunLabel(x),slOutcome(x)))
 if(!events.length)return blank(slQuery?'没有找到相符的记录。':'还没有使用记录。把技能用于项目后，保存的检查和回复会出现在这里。',slQuery?b('清空搜索','slClear','plain'):b('浏览技能','slLibrary','plain','layers'))
 return events.map(slActivityLine).join('')
}
function slHistory(){
 const z=slSnapshot(),m=z.month
 const records=[m.model?'AI 调用 '+m.model+' 次，涉及 '+m.projects+' 个项目，采纳 '+m.adopted+' 份结果':'',m.local?'本地检查 '+m.local+' 次':'',m.manual?'手动导回 '+m.manual+' 次':'',m.tool?'仅用工具 '+m.tool+' 次':''].filter(Boolean)
 const counts=records.length?'近 30 天 · '+records.join(' · '):'近 30 天还没有技能使用记录。'
 return '<div class="crumb">'+b('技能库','slLibrary','link','arrow-left')+'</div><div class="slHead">'+head('使用记录',z.activity.length?'<div class="crewSearch">'+ic('search')+'<input id="slLogSearch" type="search" aria-label="搜索使用记录" placeholder="查项目、技能或结果" value="'+h(slQuery)+'"></div>':'',counts)+'</div>'+
 '<div id="slLog">'+slHistoryBody(z)+'</div>'+slInfo(z)
}
document.addEventListener('input',ev=>{if(ev.target.id==='slLogSearch'){slQuery=ev.target.value;$('slLog').innerHTML=slHistoryBody(slSnapshot())}})
function slDetail(id){
 const item=slFamilyItem(id),f=item.f,v=versionOf(id),usable=slEnabled(f,v),targets=slTargets(f)
 const records=item.activity.filter(x=>x.skill.version===id&&x.kind!=='tool')
 const source=v.refs.map(k=>repo().cases.find(x=>x.id===k&&x.approved)).filter(Boolean)
 const feedback=item.feedback.filter(x=>x.version===id)
 const status=item.v===v?item.state:statusOf(f,v)
 const text=usable?(slHasCalc(v)?b('试算一下','oCalc:'+id,'plain','activity'):'')+(targets.length?b('用于项目','slApply:'+id,'mainBtn','arrow-right'):''):''
 const pending=D.inbox(s,d).avail.find(y=>y.version===id||y.caseId&&feedback.some(x=>x.id===y.caseId))
 const nearby=item.enabled.includes(v)?models.filter(m=>P.serving(f,v,m.key,d)).map(m=>m.title):[]
 const sources=source.map(x=>'<details class="slEvidence"><summary>'+h(p(x.project).name+' · '+cut(x.problem,50))+'</summary>'+row('当时的问题',x.problem)+row('做了什么',x.fix)+row('最后结果',x.result)+row('依据',x.locator)+'</details>').join('')
 openBox(v.title,'<div class="chips">'+chip(item.scope)+chip(v.purpose)+chip(status)+'</div>'+
 (nearby.length?hint('任务匹配时，可自动带入 '+nearby.join('、')+'。'):usable?hint(targets.length?'需要时可以手动选用，只对这次任务生效。':'暂时没有适用的进行中项目。'):'')+
 (text?toolsBar(text):'')+row('适合什么情况',v.trigger)+row('具体怎么做',v.method)+row('什么情况别套用',v.guard)+row('怎样验收',v.verify)+
 (records.length?bar('最近使用')+records.slice(0,3).map(slActivityLine).join(''):'')+
 (pending||feedback.length?bar('员工反馈',pending?b('派人核实','txAssign:'+pending.key,'plain','users-round'):'')+feedback.slice(0,3).map(x=>b((x.author||'主理人')+' · '+cut(x.fix,44),'skCase:'+x.id,'hit','notebook-pen')).join(''):'')+
 methodReturns(id)+(sources?bar('来自哪些案例')+sources:'')+
 b('查看版本与验证记录','skDetail:'+id,'link','history'),'','',true)
}
function slResult(runId){
 const x=slSnapshot().activity.find(v=>v.run.id===runId)
 ensure(x,'没有找到这次使用记录')
 const {j,skill,run,project:proj,kind,adoption,feedback}=x
 const desc=kind==='provider'?'工作台发送了这版技能说明并收到模型答复。':kind==='manual'?'由人录入，无法确认外部 AI 是否实际用了这项技能。':kind==='local'?'由本机生成，没有调用外部模型。':'只用了内置工具，未发送专业做法。'
 const current=j.runs[0]?.id===run.id&&j.status==='待审核'&&!proj.closed
 const checked=skill.calculation
 openBox(skill.title,'<div class="chips">'+chip(slDate(run.on))+chip(proj.name)+chip(slRunLabel(x))+'</div>'+
 row('要解决的问题',j.packet.goal)+
 (checked?row(checked.status,checked.line):'')+
 (adoption?row('项目采纳的结果',adoption.body):'')+
 (kind==='local'&&checked?'<details><summary>完整检查清单</summary><pre>'+h(run.answer)+'</pre></details>':bar('当时的结果')+'<pre>'+h(run.answer)+'</pre>')+
 hint(desc+(kind==='provider'?' '+run.provider:''))+
 (current||kind!=='tool'?toolsBar(current?b('复核这份结果','adopt:'+j.id,'mainBtn','check'):'',kind!=='tool'?b('记一句反馈','slComment:'+run.id,'plain','notebook-pen'):''):'')+
 (feedback.length?bar('反馈与核实')+feedback.map(x=>b((x.author||'主理人')+' · '+cut(x.fix,55),'skCase:'+x.id,'hit','clipboard-check')).join(''):'')+
 '<details><summary>当时用的'+(kind==='tool'?'工具':'技能')+' · v'+h(skill.n)+'</summary><pre>'+h(P.text(skill))+'</pre>'+(run.prompt?'<details><summary>发送给模型的原文</summary><pre>'+h(run.prompt)+'</pre></details>':'')+'</details>'+
 toolsBar(b('查看项目','project:'+j.project,'link','folder-open'),b('完整任务','oFullJob:'+j.id,'link','file-text'),b('查看技能','slDetail:'+skill.version,'link','layers')),'','',true)
}
function slApply(id,measurements=null){
 const f=familyOf(id),v=versionOf(id),targets=slTargets(f)
 ensure(slEnabled(f,v)&&targets.length,'该技能暂时没有可以使用的项目。')
 const demo=space==='demo'&&v.origin==='演示样例'
 const example=demo?({dining_1:'复核餐桌落位，比较就座、开柜时的拉椅空间，列出调整方案。',scale_1:'旧家具模型导入后尺度异常，复核单位与三轴尺寸。',garden_1:'从餐厅坐姿复核庭院视线，比较两种座椅摆位。'})[id]:''
 const selected=targets.find(a=>a.id===project)||targets[0]
 const goal=example||v.match.split(/[,，、;；\n]/)[0]+' · '+v.trigger
 const pre=targets.length===1?row('用于项目',selected.name)+'<input type="hidden" name="target" value="'+h(selected.id)+'">':select('用于项目','target',targets.map(a=>[a.id,a.name]),selected.id)
 openBox(v.title,pre+area('要解决什么问题','goal',goal,1200)+
 (slHasCalc(v)?'<div id="skillTrace" data-vid="'+h(id)+'">'+hint(demo?'下面是虚构样例尺寸，可以改动。':'使用本项目实测值。没测过的留空。')+metricsInputs(v.tool,demo)+'<div id="mmResult"></div></div>':'')+
 hint('只在这个项目里准备一份任务书。会带上所选技能和允许复用的项目参考，由你决定是否发给 AI。'),
 'slApply:'+id,'生成项目任务书',true)
 if(slHasCalc(v)){
  if(measurements)for(const [k,value] of Object.entries(measurements)){
   const field=$('form').elements['mm_'+k]
   if(field)field.value=value
  }
  refreshMeasure()
 }
}
async function slSave(id,form){
 const f=familyOf(id),v=versionOf(id),values=new FormData(form),target=values.get('target')
 ensure(slEnabled(f,v)&&slTargets(f).some(x=>x.id===target),'请核对技能状态和项目范围')
 const goal=values.get('goal').trim()
 const check=P.match(v,v.purpose,goal)
 ensure(check.ok,'本次需求不符合这项技能的使用条件。'+check.why+'。')
 await save({type:'job',project:target,goal,purpose:v.purpose,skill:id,inputs:getInputs(values)})
 return plainJob(s.jobs[0].id)
}
function slPage(target){
 slQuery='';slScope='all';goto(target)
}
async function slAction(kind,a,z){
 switch(kind){
 case 'slLibrary':return slPage(9)
 case 'slHistory':return slPage(10)
 case 'slSample':return slSample(a)
 case 'slComment':return slComment(a)
 case 'slFilter':slScope=a;return slUpdate()
 case 'slReset':return slUpdate(true)
 case 'slClear':slQuery='';$('slLogSearch').value='';$('slLog').innerHTML=slHistoryBody(slSnapshot());return
 case 'slDetail':return slDetail(a)
 case 'slApply':return slApply(a)
 case 'slUseCalc':return slApply(a,getInputs(new FormData($('form'))))
 case 'slResult':return slResult(a)
 case 'slLocal':{
  await save({type:'outline',job:a})
  const job=byId(s.jobs,a)
  return slResult(job.runs[0].id)
 }
 default:throw Error('请刷新后再试')
 }
}

function slSample(id){
 const v=byId(Starters,id)
 ensure(slHasCalc(v),'这份模板没有数值试算')
 openBox(v.title,hint('行业示例 · 使用虚构尺寸，可直接修改。试算不会保存，也不会发给模型。')+
 '<div id="skillTrace" data-sample="'+h(id)+'">'+metricsInputs(v.tool,true)+'<div id="mmResult" aria-live="polite"></div></div>'+
 row('使用条件',v.guard)+toolsBar(b('看行业模板','skViewPattern:'+v.id,'link','book-open'),b('从旧案提炼','skMine','plain','folder-input')))
 refreshMeasure()
}
function slComment(runId){
 const x=slSnapshot().activity.find(y=>y.run.id===runId)
 ensure(x&&x.kind!=='tool','没有找到这次技能记录')
 openBox('记一句反馈',row(x.project.name,x.skill.title+' · '+slDate(x.run.on))+
 select('这条技能有帮助吗','rating',[['','选择实际感受'],'有效','要修改','无增益','有害','未采用'])+
 area('哪里有用，或哪里需要改','fix','',900)+
 '<details><summary>反馈人和采用情况</summary>'+select('反馈人','who',listU(),'self')+
 select('实际采用','adherence',['未核对','按方法执行','部分采用','未采用'])+'</details>'+
 hint('默认记为主理人的反馈，可以改成员工。保存后可在工作分派中请人核实，不会自动改写技能。'),
 'slComment:'+runId,'保存反馈')
 $('form').elements.rating.required=true
}
async function slSaveComment(runId,v){
 const x=slSnapshot().activity.find(y=>y.run.id===runId)
 ensure(x&&x.kind!=='tool'&&v.rating&&v.who,'请核对工作和反馈人')
 await save({type:'sk-quick',job:x.j.id,run:runId,rating:v.rating,fix:v.fix,who:v.who,adherence:v.adherence})
 const id=repo().cases.find(c=>c.run===runId&&P.pending(c))?.id
 ownerToast('反馈已记录，可以交给员工核实',id?b('派活','txAssign:case_'+id):'')
}
