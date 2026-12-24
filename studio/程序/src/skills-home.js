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
// ---- 经验: one library for lessons and the older skills. Two entrances only: 记经验 and 找经验. ----
let slKind='all',slNoteDraft=null
const slEntries=()=>P.entries(s).filter(e=>e.status!=='停用'&&e.status!=='待整理')
const slRefKey=e=>e.ref.replace(':','~')
const slRefOf=k=>String(k||'').replace('~',':')
const slOpenAct=e=>e.src==='lesson'?'slLesson:'+e.id:'slDetail:'+e.id
const slScopeOf=e=>e.project?(s.projects.find(a=>a.id===e.project)?.name||'原项目'):'所里通用'
const slUses=e=>(e.use.hint||0)+(e.use.cite||0)
const slLook=e=>e.src==='skill'?versionOf(e.id):{id:'',tool:e.tool,purpose:e.kind==='数值核对'?'设计方案':''}
const slAssistant=()=>typeof Assistant!=='undefined'&&Assistant&&typeof Assistant.draftSkill==='function'
const slLines=v=>(v||[]).join('\n')
function slConnection(z){
 const o=DailySkills.overview(s,d)
 return o.count?o.count+' 条经验 · 被用上 '+o.used+' 次':'所里的做法和规矩，员工和 AI 都照着做'
}
function slHome(){
 const o=DailySkills.overview(s,d),list=slEntries().sort((a,b)=>String(b.use.last||'').localeCompare(String(a.use.last||''))||slUses(b)-slUses(a))
 const e=list[0],v=e?slLook(e):Starters[0]
 const summary=o.count?o.count+' 条经验'+(o.used?' · 被用上 '+o.used+' 次':'')+(o.month?' · 本月新增 '+o.month:''):'记下第一条经验'
 const status=e?(e.use.last?'最近用上 · '+slDate(e.use.last):e.status)+' · '+slScopeOf(e):'可以先采用行业模板'
 const action=e?slOpenAct(e):'slNote'
 return '<section class="slSpot" aria-label="技能库">'+
 '<button class="slSpotHead" data-act="slLibrary"><span class="slHeading">'+ic('sparkles')+'技能库</span><span class="slToday">'+h(summary)+'</span><span class="slMore">所里的家底'+ic('arrow-right')+'</span></button>'+
 '<button class="slSpotBody slTone-'+slKey(v)+'" data-act="'+h(action)+'"><span class="slSpotText"><small>'+h(status)+'</small><strong>'+h(e?e.title:'把一句做法记下来')+'</strong><span>'+h(e?'看看怎么做':'记经验')+ic('chevron-right')+'</span></span>'+slDrawing(v)+'</button></section>'
}
function slOverview(o){
 const stat=(n,label)=>'<div class="slStat"><b>'+h(n)+'</b><small>'+h(label)+'</small></div>'
 return '<section class="slAssets" aria-label="所里的家底">'+stat(o.count,'条经验')+stat(o.used,'次被用上')+stat(o.useful,'次觉得有用')+stat(o.assets,'份资料')+'</section>'+
 (o.recent.length?'<div class="slRecent"><small>最近新增</small>'+o.recent.map(e=>b(e.title,slOpenAct(e),'slRecentItem')).join('')+'</div>':'')
}
function slInfo(){
 return '<details class="slInfo slStrict"><summary>'+ic('info')+'严格核实（可选）</summary>'+
 hint('日常不用管这一块。记下的经验马上就能用，相似的事会自动提醒。')+
 hint('想让某条做法在某个 AI 上经过留出题对照、只对这个 AI 放行，可以在这里做。换了 AI 不影响日常使用，只是「已严格核实」的标记要重新做。')+
 toolsBar(b('版本与严格核实','skTab:0','link','settings-2'),b('案例与反馈','skTab:1','link','notebook-pen'),b('使用记录','slHistory','link','history'))+'</details>'
}
function slCard(e){
 const v=slLook(e),uses=slUses(e)
 const foot=uses||e.use.up?'用上 '+uses+' 次'+(e.use.up?' · 有用 '+e.use.up:''):e.status==='试用中'?'新记的，用起来看看':'还没用上'
 const cta=e.src==='skill'&&slHasCalc(v)&&!e.project?b('试算','oCalc:'+e.id,'slInline','arrow-right'):b('看看','' +slOpenAct(e),'slInline','chevron-right')
 return '<article class="slCard slTone-'+slKey(v)+'"><button class="slOpen" data-act="'+h(slOpenAct(e))+'"><span class="slArt">'+slDrawing(v)+'<span class="slStatus">'+h(e.status+(e.strict.length?' · 严格核实':''))+'</span></span><span class="slBody"><small>'+h(e.kind+' · '+slScopeOf(e))+'</small><strong>'+h(e.title)+'</strong><span>'+h(e.src==='skill'?slCardCopy(v)||e.when:e.when||(e.said!==e.title?e.said:e.do[0]!==e.said?e.do[0]:'细节可以以后再补'))+'</span></span></button>'+
 '<div class="slFoot"><small>'+h(foot)+'</small>'+cta+'</div></article>'
}
function slTemplates(){
 const have=new Set(P.lessonsOf(s).filter(x=>x.status!=='停用'&&x.source?.kind==='template').map(x=>x.source.ref.split('@')[0]))
 return bar('行业模板')+hint('采用后就是你自己的经验，可以按你们的做法改。')+
 '<div class="slSamples">'+Starters.map(t=>'<div class="slSample slTone-'+slKey(t)+'"><span>'+slDrawing(t)+'</span><span><small>'+h(t.purpose)+'</small><b>'+h(t.title)+'</b></span>'+(have.has(t.id)?'<small class="slHave">已在库里</small>':b('采用','slAdopt:'+t.id,'plain','plus'))+ib('看看 '+t.title,'skViewPattern:'+t.id,'chevron-right')+'</div>').join('')+'</div>'+
 (IndustryLessons.length?'<details class="slMoreTpl"><summary>再看 '+IndustryLessons.length+' 条设计所常用做法（量房、报价、变更、验收、交付等）</summary><div class="slSamples">'+IndustryLessons.map(t=>'<div class="slSample slTone-plan"><span>'+slDrawing(t)+'</span><span><small>'+h(t.kind)+'</small><b>'+h(t.title)+'</b></span>'+(have.has(t.id)?'<small class="slHave">已在库里</small>':b('采用','slAdopt:'+t.id,'plain','plus'))+ib('看看 '+t.title,'slTpl:'+t.id,'chevron-right')+'</div>').join('')+'</div></details>':'')
}
// One of the ready-made industry lessons, before it is adopted.
function slTplView(id){
 const t=byId(IndustryLessons,id)
 const have=P.lessonsOf(s).some(x=>x.status!=='停用'&&x.source?.kind==='template'&&x.source.ref.split('@')[0]===t.id)
 const list=(name,arr)=>arr.length?bar(name)+'<ul>'+arr.map(x=>'<li>'+h(x)+'</li>').join('')+'</ul>':''
 openBox(t.title,row('行业模板 · '+t.kind,t.text)+row('什么时候用',t.when)+list('怎么做',t.do)+list('别这么做',t.dont)+list('核对清单',t.checklist)+
  hint('采用后就是你自己的经验，可以按你们的做法改。')+(have?'':toolsBar(b('采用','slAdopt:'+t.id,'mainBtn','plus'))),'','',true)
}
function slEmpty(){
 return '<div class="slBegin"><div><h2>把一句做法记下来</h2>'+hint('比如「报价单一律发 PDF，增项单独列」。记下就能用，派活、验收时相似的事会自动提醒。')+'</div>'+b('记经验','slNote','mainBtn','plus')+'</div>'+slTemplates()
}
function slFilters(z){
 const list=slEntries(),kinds=[['all','全部',list.length],...P.lessonKinds.map(k=>[k,k,list.filter(e=>e.kind===k).length]).filter(([,,n])=>n)]
 return '<div class="slPills">'+kinds.map(([k,text,n])=>'<button data-act="slKind:'+h(k)+'" aria-pressed="'+(slKind===k)+'">'+h(text)+'<span>'+n+'</span></button>').join('')+'</div>'
}
function slLibraryBody(z){
 const q=slQuery.trim()
 const list=q?P.findLessons(s,{text:q,project:'',limit:30,all:true}).filter(x=>x.ok||x.score>=0.15||matches(q,x.e.title,x.e.when,x.e.said,x.e.tags.join(' '))).map(x=>x.e):slEntries().sort((a,b)=>String(b.on).localeCompare(String(a.on)))
 const shown=list.filter(e=>slKind==='all'||e.kind===slKind)
 if(!shown.length)return blank(q?'没有找到相近的经验。':'这一类还没有经验。',q?b('把它记成一条经验','slNote:search','plain','plus'):b('查看全部','slReset','plain'))
 return '<div class="slGrid">'+shown.map(slCard).join('')+'</div>'
}
function slLibrary(){
 const z=slSnapshot(),o=DailySkills.overview(s,d),found=P.proposals(s,d).length
 const search='<div class="crewSearch slFind">'+ic('search')+'<input type="search" id="slQuery" aria-label="找经验" placeholder="找经验：说说你要做的事" value="'+h(slQuery)+'"></div>'
 return '<div class="slHead">'+head('技能库',b('记经验','slNote','mainBtn','plus'),'所里的做法和规矩，员工和 AI 都照着做')+'</div>'+
 (o.count?slOverview(o)+
 (found||o.stale.length||o.flagged.length?'<div class="slNudges">'+(found?b('最近的工作里有 '+found+' 条可以整理成经验','slPropose','hit','refresh-cw'):'')+(o.flagged.length?b(o.flagged.length+' 条有人说反而坏事，看一眼','slFlagged','hit','circle-alert'):'')+(o.stale.length?b(o.stale.length+' 条很久没用上，看看要不要清理','slStale','hit','history'):'')+'</div>':'')+
 '<div class="slFilters"><div id="slViews">'+slFilters(z)+'</div>'+search+'</div><div id="slItems">'+slLibraryBody(z)+'</div>'+slTemplates():
 (found?'<div class="slNudges">'+b('最近的工作里有 '+found+' 条可以整理成经验','slPropose','hit','refresh-cw')+'</div>':'')+slEmpty())+
 (z.activity.length?bar('最近用在哪',b('全部记录','slHistory','subAction','arrow-right'))+z.activity.slice(0,3).map(slActivityLine).join(''):'')+
 '<div class="slTools">'+(typeof MemoryUI!=='undefined'?MemoryUI.entry():'')+b('导出全部（给其他 AI 用）','slExport','subAction','download')+b('装到我的 AI 里','slSync','subAction','hard-drive')+b('从旧案提炼','skMine','subAction','folder-input')+'</div>'+slInfo()
}
function slUpdate(reset=false){
 const z=slSnapshot()
 if(reset){slKind='all';slQuery='';if($('slQuery'))$('slQuery').value=''}
 if($('slViews'))$('slViews').innerHTML=slFilters(z)
 if($('slItems'))$('slItems').innerHTML=slLibraryBody(z)
}
document.addEventListener('input',ev=>{
 if(ev.target.id==='slQuery'&&$('slItems')){slQuery=ev.target.value;$('slItems').innerHTML=slLibraryBody(slSnapshot())}
})
// One text box is enough. Details are folded and optional; an AI draft is offered only when one is connected.
function slNoteSource(kind,ref){
 if(kind==='search')return {text:slQuery.trim()}
 if(kind==='return'){
  const x=Owner.lessons(s).find(y=>y.id===ref)||{},t=s.tasks.find(y=>y.id===ref)
  ensure(t,'没有找到这件活')
  const reasons=t.logs.filter(l=>l.action==='return'&&!l.undone).map(l=>l.body).reverse()
  return {text:'「'+t.title+'」'+(reasons.length>1?'退回了 '+reasons.length+' 轮：':'被退回过：')+reasons.join('；'),project:t.project,checklist:reasons.slice(-3),from:'退回原因 · '+t.title,source:{kind:'return',ref:'task:'+t.id,name:'退回原因'},said:x.result}
 }
 if(kind==='work'){
  const w=D.state(s).work.find(y=>y.id===ref);ensure(w&&w.submission,'没有找到这张回单')
  const a=w.submission.answers
  return {text:cut([a.issue,a.result].filter(Boolean).join('：')||w.title,590),project:w.project||'',from:'回单 · '+w.title,source:{kind:'receipt',ref:'receipt:'+w.id,name:'回单'},dont:a.edge?[a.edge]:[]}
 }
 if(kind==='archive'){
  const x=P.casesFromArchive(s).find(y=>y.id===ref);ensure(x,'没有找到这条记录')
  return {text:cut([x.problem,x.fix].filter(Boolean).join('：')||x.label,590),project:x.project||'',from:x.label,source:{kind:'archive',ref:x.id,name:'旧案'},dont:x.edge?[x.edge]:[]}
 }
 return {}
}
function slNoteForm(pre={}){
 slNoteDraft={source:pre.source||null,id:pre.id||''}
 const open=!!(pre.id||pre.when||pre.do?.length||pre.dont?.length||pre.checklist?.length)
 openBox(pre.id?'改一改这条经验':'记一条经验',(pre.from?row('来自',pre.from):'')+
 area('一句话写下这条经验','text',pre.text||'',600)+
 (slAssistant()?'<div class="tools">'+b('让 AI 帮我理一理','slDraft','plain','sparkles')+'</div><div id="slDraftNote" aria-live="polite"></div>':'')+
 duo(select('类型','kind',[['','让系统判断'],...P.lessonKinds],pre.kind||''),select('用在哪','project',[['','所里通用'],...listP()],pre.project||''))+
 '<details class="slMoreFields"'+(open?' open':'')+'><summary>补充细节（可以以后再补）</summary>'+
 field('标题','title',pre.title||'','text',56,false)+area('什么时候用','when',pre.when||'',350,false)+
 area('怎么做（一行一条）','do',slLines(pre.do),1800,false)+area('别这么做（一行一条）','dont',slLines(pre.dont),1800,false)+
 area('核对清单（一行一条）','checklist',slLines(pre.checklist),2000,false)+area('例子','example',pre.example||'',900,false)+
 field('别人可能怎么说（标签，逗号分开）','tags',(pre.tags||[]).join('，'),'text',200,false)+'</details>'+
 '<input type="hidden" name="drafted" value="">'+
 hint('存下就能用。以后派活、验收、问 AI 时，相似的事会自动提醒。'),
 'skNote:'+(pre.id||''),pre.id?'保存':'记下')
}
async function slDraftNote(){
 const form=$('form'),box=$('slDraftNote'),text=form?.elements.text?.value.trim()
 if(!form||!box)return
 if(!text){box.innerHTML=hint('先写一句话，再让 AI 帮你理。');return}
 box.innerHTML=hint('正在整理…')
 try{
  const x=await Assistant.draftSkill(text)
  ensure(x&&typeof x==='object','AI 没有给出可用的草稿')
  const set=(k,v)=>{const el=form.elements[k];if(el&&v!=null&&v!=='')el.value=Array.isArray(v)?v.join(k==='tags'?'，':'\n'):String(v)}
  set('title',x.title);set('when',x.when);set('do',x.do);set('dont',x.dont);set('checklist',x.checklist);set('example',x.example);set('tags',x.tags)
  if(x.kind&&P.lessonKinds.includes(x.kind))form.elements.kind.value=x.kind
  form.elements.drafted.value='yes'
  form.querySelector('.slMoreFields').open=true
  box.innerHTML='<div class="aiDraftBox"><span class="aiDraft">草稿</span>AI 起草，存之前请看一眼</div>'
 }catch(e){box.innerHTML=hint(e?.message||'这次没整理出来，可以自己补，也可以先存下。')}
}
async function slSubmitNote(id,v){
 const cmd={text:v.text,kind:v.kind||'',project:v.project||'',title:v.title||'',when:v.when||'',do:v.do||'',dont:v.dont||'',checklist:v.checklist||'',example:v.example||'',tags:v.tags||'',...(v.drafted?{drafted:true}:{})}
 if(id)await save({...cmd,type:'sk-note-edit',id},()=>slLessonDetail(id))
 else await save({...cmd,type:'sk-note',...(slNoteDraft?.source?{source:slNoteDraft.source}:{})},()=>{slQuery='';slNoteDraft=null})
}
function slLessonDetail(id){
 const x=P.lessonsOf(s).find(y=>y.id===id);ensure(x,'这条经验已不在库里')
 const e=P.entries(s).find(y=>y.ref==='lesson:'+id),u=e.use,k=slRefKey(e)
 const list=(label,arr)=>arr.length?'<div class="kv"><small>'+h(label)+'</small><ul class="slList">'+arr.map(t=>'<li>'+h(t)+'</li>').join('')+'</ul></div>':''
 const notes=(u.notes||[]).filter(n=>n.text).slice(0,3)
 openBox(e.title,'<div class="chips">'+chip(e.kind)+chip(slScopeOf(e))+chip(e.status)+(x.drafted?'<span class="aiDraft">AI 起草</span>':'')+'</div>'+
 (x.flag?hint('有人说这条反而坏事'+(x.flag.note?'：'+x.flag.note:'')+'。看一下要不要改。'):'')+
 (x.title&&x.title!==x.said?row('原话',x.said):'')+(e.when?row('什么时候用',e.when):'')+list('怎么做',e.do)+list('别这么做',e.dont)+list('核对清单',e.checklist)+(e.example?row('例子',e.example):'')+(e.tags.length?row('别人可能这样说',e.tags.join('、')):'')+
 row('用得怎么样','被用上 '+slUses(e)+' 次 · 有用 '+(u.up||0)+' · 没用 '+(u.down||0)+(u.last?' · 最近 '+slDate(u.last):''))+
 notes.map(n=>row(slDate(n.on)+' · '+({up:'有用',down:'没用',harm:'反而坏事'})[n.how],n.text)).join('')+
 SkillFilesUI.block(id)+
 (x.source?.name?hint('来自：'+x.source.name+' · '+slDate(x.on)):hint('记于 '+slDate(x.on)))+
 toolsBar(b('有用','slVote:up:'+k,'plain','check'),b('没用','slVote:down:'+k,'plain','x'),b('改一改','slEdit:'+id,'plain','pencil'))+
 toolsBar(x.status==='试用'?b('标为已核实','slStatus:已核实:'+id,'link','check'):x.status==='已核实'?b('改回试用中','slStatus:试用:'+id,'link','undo-2'):'',x.status==='停用'?b('恢复使用','slStatus:试用:'+id,'link','undo-2'):b('停用','slStatus:停用:'+id,'link','unplug')),'','',true)
}
function slStale(){
 const o=DailySkills.overview(s,d)
 openBox('很久没用上的经验',hint('这些经验记下 90 天以上，一次也没被用上。停用后不再提醒，随时可以恢复。')+
 (o.stale.map(e=>'<div class="slStaleRow"><span><b>'+h(e.title)+'</b><small>'+h(e.kind+' · 记于 '+slDate(e.on))+'</small></span>'+b('停用','slStatus:停用:'+e.id,'plain','unplug')+'</div>').join('')||hint('没有了。')))
}
function slFlagged(){
 const o=DailySkills.overview(s,d)
 openBox('有人说反而坏事',hint('点进去看是谁说的、说了什么，改一改或停用。')+o.flagged.map(e=>b(e.title,slOpenAct(e),'hit','circle-alert')).join(''))
}
async function slPropose(){
 const items=P.proposals(s,d)
 if(!items.length)return notice('最近的工作里没有新的经验可以整理')
 await save({type:'inbox-add',items:items.slice(0,200)})
}
async function slExportAll(){
 // Same pack as 连接我的 AI (ContextPack adds the shared README and rules file when it is built in).
 const files=typeof ContextPack!=='undefined'&&typeof ContextPack.exportPack==='function'?ContextPack.exportPack(s,d):P.exportPack(s).map(f=>[f.path,f.text])
 // Uploaded attachments (models, pictures) are not text, so they are fetched here and added.
 const lost=await SkillFilesUI.withFiles(files)
 download('设计所经验包-'+d+'.zip',archive(files))
 const n=files.filter(f=>f[0].endsWith('SKILL.md')).length
 notice('已开始下载：'+(n?n+' 条经验和一份目录':'目录')+(lost.length?'。有 '+lost.length+' 个附带文件在这台设备上找不到，没有带上':''))
}
function slDetail(id){
 const item=slFamilyItem(id),f=item.f,v=versionOf(id),usable=slEnabled(f,v),targets=slTargets(f)
 const records=item.activity.filter(x=>x.skill.version===id&&x.kind!=='tool')
 const source=v.refs.map(k=>repo().cases.find(x=>x.id===k&&x.approved)).filter(Boolean)
 const feedback=item.feedback.filter(x=>x.version===id)
 const status=item.v===v?item.state:statusOf(f,v)
 const e=P.entries(s).find(x=>x.family===f.id),u=e?.use||{}
 const text=usable?(slHasCalc(v)?b('试算一下','oCalc:'+id,'plain','activity'):'')+(targets.length?b('用于项目','slApply:'+id,'mainBtn','arrow-right'):''):''
 const pending=D.inbox(s,d).avail.find(y=>y.version===id||y.caseId&&feedback.some(x=>x.id===y.caseId))
 const nearby=item.enabled.includes(v)?models.filter(m=>P.serving(f,v,m.key,d)).map(m=>m.title):[]
 const sources=source.map(x=>'<details class="slEvidence"><summary>'+h(p(x.project).name+' · '+cut(x.problem,50))+'</summary>'+row('当时的问题',x.problem)+row('做了什么',x.fix)+row('最后结果',x.result)+row('依据',x.locator)+'</details>').join('')
 openBox(v.title,'<div class="chips">'+chip(item.scope)+chip(e?.kind||v.purpose)+chip(status)+'</div>'+
 (f.flag?hint('有人说这条反而坏事'+(f.flag.note?'：'+f.flag.note:'')+'。'):'')+
 (usable?hint('相似的事会自动带上这条做法，也可以手动用到项目。'):'')+
 (text?toolsBar(text):'')+row('什么时候用',v.trigger)+row('怎么做',v.method)+row('别这么做',v.guard)+row('核对清单',v.verify)+
 (e?row('用得怎么样','被用上 '+slUses(e)+' 次 · 有用 '+(u.up||0)+' · 没用 '+(u.down||0)):'')+
 (e?toolsBar(b('有用','slVote:up:'+slRefKey(e),'plain','check'),b('没用','slVote:down:'+slRefKey(e),'plain','x')):'')+
 (records.length?bar('最近用在哪')+records.slice(0,3).map(slActivityLine).join(''):'')+
 (pending||feedback.length?bar('员工反馈',pending?b('派人核实','txAssign:'+pending.key,'plain','users-round'):'')+feedback.slice(0,3).map(x=>b((x.author||'主理人')+' · '+cut(x.fix,44),'skCase:'+x.id,'hit','notebook-pen')).join(''):'')+
 methodReturns(id)+SkillFilesUI.block(f.id)+(sources?bar('来自哪些案例')+sources:'')+
 '<details class="slStrict"><summary>严格核实（可选）</summary>'+hint(nearby.length?'已对 '+nearby.join('、')+' 严格核实。换了 AI 仍会照常带上，只是这个标记要重新做。':'还没有对哪个 AI 做过严格核实。日常使用不受影响。')+b('版本与严格核实','skDetail:'+id,'link','history')+'</details>','','',true)
}
// The question box starts from what the boss actually asked, never from generated text.
function slApply(id,measurements=null){
 const f=familyOf(id),v=versionOf(id),targets=slTargets(f)
 ensure(slEnabled(f,v)&&targets.length,'这条做法暂时没有可以用的项目。')
 const demo=space==='demo'&&v.origin==='演示样例'
 const selected=targets.find(a=>a.id===project)||targets[0]
 const goal=slQuery.trim()||(selected.next||'')
 const pre=targets.length===1?row('用于项目',selected.name)+'<input type="hidden" name="target" value="'+h(selected.id)+'">':select('用于项目','target',targets.map(a=>[a.id,a.name]),selected.id)
 openBox(v.title,pre+area('要解决什么问题','goal',goal,1200)+
 (slHasCalc(v)?'<div id="skillTrace" data-vid="'+h(id)+'">'+hint(demo?'下面是虚构样例尺寸，可以改动。':'使用本项目实测值。没测过的留空。')+metricsInputs(v.tool,demo)+'<div id="mmResult"></div></div>':'')+
 hint('只在这个项目里准备一份任务书，会带上这条做法和允许复用的项目参考，由你决定是否发给 AI。'),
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
 ensure(slEnabled(f,v)&&slTargets(f).some(x=>x.id===target),'请核对这条做法的状态和项目范围')
 const goal=values.get('goal').trim()
 ensure(goal,'写一句这次要解决的问题')
 await save({type:'job',project:target,goal,purpose:v.purpose,skill:id,inputs:getInputs(values)})
 return plainJob(s.jobs[0].id)
}
function slPage(target){
 slQuery='';slScope='all';slKind='all';goto(target)
}
async function slAction(kind,a,z){
 switch(kind){
 case 'slLibrary':return slPage(9)
 case 'slHistory':return slPage(10)
 case 'slSample':return slSample(a)
 case 'slComment':return slComment(a)
 case 'slFilter':slScope=a;return slUpdate()
 case 'slKind':slKind=a;return slUpdate()
 case 'slReset':return slUpdate(true)
 case 'slClear':slQuery='';$('slLogSearch').value='';$('slLog').innerHTML=slHistoryBody(slSnapshot());return
 case 'slDetail':return slDetail(a)
 case 'slLesson':return slLessonDetail(a)
 case 'slNote':return slNoteForm(a?slNoteSource(a,z):{})
 case 'slEdit':{const x=P.lessonsOf(s).find(y=>y.id===a);ensure(x,'这条经验已不在库里');return slNoteForm({...x,text:x.said})}
 case 'slDraft':return slDraftNote()
 case 'slVote':{
  const ref=slRefOf(z)
  await save({type:'sk-use',ref,how:a})
  return ref.startsWith('lesson:')?slLessonDetail(ref.slice(7)):slDetail(P.entries(s).find(e=>e.ref===ref)?.id)
 }
 case 'slStatus':{
  await save({type:'sk-note-status',id:z,status:a})
  return slLessonDetail(z)
 }
 case 'slAdopt':{if($('dlg')?.open)closeDialog();return save({type:'sk-adopt',pattern:a})}
 case 'slTpl':return slTplView(a)
 case 'slPropose':return slPropose()
 case 'slStale':return slStale()
 case 'slFlagged':return slFlagged()
 case 'slExport':return slExportAll()
 case 'slSync':return SkillSync.open()
 case 'slSyncPlan':return SkillSync.preview(a)
 case 'slFileAdd':return SkillFilesUI.addForm(a)
 case 'slFileView':return SkillFilesUI.view(a,z)
 case 'slFileGet':return SkillFilesUI.get(a,z)
 case 'slFileDrop':return SkillFilesUI.dropForm(a,z)
 case 'slFileBack':return SkillFilesUI.reopen(a)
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
function slActivityLine(entry){
 const {run,skill,project}=entry
 return '<button class="slHistoryLine" data-act="slResult:'+h(run.id)+'"><span class="slLogMark slTone-'+slKey(skill)+'">'+ic(({local:'clipboard-check',manual:'notebook-pen',provider:'sparkles',tool:'box'})[entry.kind])+'</span><span class="slWork"><small>'+h(slDate(run.on)+' · '+project.name+' · '+slRunLabel(entry))+'</small><strong>'+h(skill.title)+'</strong><span>'+h(cut(entry.j.packet.goal,62))+'</span></span><span class="slResponse">'+h(slOutcome(entry))+ic('chevron-right')+'</span></button>'
}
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
 (current||kind!=='tool'?toolsBar(current?b('复核这份结果','adopt:'+j.id,'mainBtn','check'):'',kind!=='tool'?b('这次有帮助吗','slComment:'+run.id,'plain','notebook-pen'):''):'')+
 (feedback.length?bar('反馈与核实')+feedback.map(x=>b((x.author||'主理人')+' · '+cut(x.fix,55),'skCase:'+x.id,'hit','clipboard-check')).join(''):'')+
 '<details><summary>当时用的'+(kind==='tool'?'工具':'技能')+' · v'+h(skill.n)+'</summary><pre>'+h(P.text(skill))+'</pre>'+(run.prompt?'<details><summary>发送给模型的原文</summary><pre>'+h(run.prompt)+'</pre></details>':'')+'</details>'+
 toolsBar(b('查看项目','project:'+j.project,'link','folder-open'),b('完整任务','oFullJob:'+j.id,'link','file-text'),b('查看技能','slDetail:'+skill.version,'link','layers')),'','',true)
}
function slSample(id){
 const v=byId(Starters,id)
 ensure(slHasCalc(v),'这份模板没有数值试算')
 openBox(v.title,hint('行业示例 · 使用虚构尺寸，可直接修改。试算不会保存，也不会发给模型。')+
 '<div id="skillTrace" data-sample="'+h(id)+'">'+metricsInputs(v.tool,true)+'<div id="mmResult" aria-live="polite"></div></div>'+
 row('使用条件',v.guard)+toolsBar(b('看行业模板','skViewPattern:'+v.id,'link','book-open'),b('从旧案提炼','skMine','plain','folder-input')))
 refreshMeasure()
}
// One tap plus an optional sentence. It counts at once and never becomes a work item.
function slComment(runId){
 const x=slSnapshot().activity.find(y=>y.run.id===runId)
 ensure(x&&x.kind!=='tool','没有找到这次用的做法')
 openBox('这次有帮助吗',row(x.project.name,x.skill.title+' · '+slDate(x.run.on))+
 select('这次有帮助吗','how',[['','选一个'],['up','有用'],['down','没用'],['harm','反而坏事']])+
 area('想说一句的话（选填）','fix','',300,false)+
 hint('记下就算数，会影响这条做法以后的排序。不会变成要派出去的活。'),
 'slComment:'+runId,'记下')
 $('form').elements.how.required=true
}
async function slSaveComment(runId,v){
 const x=slSnapshot().activity.find(y=>y.run.id===runId)
 ensure(x&&x.kind!=='tool'&&['up','down','harm'].includes(v.how),'选一下这次有没有帮助')
 await save({type:'sk-use',ref:'skill:'+x.skill.family,how:v.how,note:v.fix||'',project:x.j.project})
}
// ---- Files that travel with a skill (scripts/*, references/*, assets/*): list, add, preview, remove ----
const SkillFilesUI=(()=>{
 const dirs=[['scripts','scripts · 脚本（Blender、计算等）'],['references','references · 参考说明、规范摘录'],['assets','assets · 模板、素材、样板图']]
 const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?Math.round(n/1024)+' KB':n+' 字节'
 const own=id=>{const f=skills().find(x=>x.id===id),l=P.lessonsOf(s).find(x=>x.id===id);return (f||l)?.files||[]}
 const pic=path=>/\.(?:png|jpe?g|webp)$/i.test(path)
 // The 附带文件 block on a skill's page. id: skill family id or lesson id.
 function block(id){
  const list=P.skillFiles(s,id),mine=own(id).length
  return bar('附带文件',b('加一个文件','slFileAdd:'+id,'link','plus'))+
   (list.length?'<ul class="slFiles">'+list.map(f=>'<li>'+b(f.path,'slFileView:'+id+':'+f.path,'hit',/^scripts\//.test(f.path)?'file-text':pic(f.path)?'file-image':'file-box')+'<small>'+h(size(f.bytes||0)+(f.generated?' · 工作台自动生成':f.note?' · '+cut(f.note,40):''))+'</small></li>').join('')+'</ul>':'')+
   hint(mine?'这些文件会跟着这条技能一起导出，也会装进你的 AI。':'可以放 Blender 脚本、参考说明、模板文件。导出和装到你的 AI 里时会一起带上。')
 }
 function addForm(id){
  openBox('加一个附带文件',select('放在哪里','dir',dirs,'scripts')+
   '<label>选文件<input type="file" name="upload" required data-max-each="'+(P.FILES.max||5*1048576)+'"></label>'+
   field('文件名（留空就用原名，只能用英文字母、数字、下划线和连字符）','name','','text',70,false)+
   field('一句话说明（可以不写）','note','','text',200,false)+
   hint('单个文件 5 MB 以内，每条技能最多 '+P.FILES.count+' 个。脚本和说明文件会原样存下，运行前请先读一遍。'),
   'skFileAdd:'+id,'加上')
 }
 const tidy=name=>{const m=/^(.*?)(\.[A-Za-z0-9]{1,8})?$/.exec(String(name||'')),base=(m[1]||'').replace(/[^A-Za-z0-9_-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,60)||'file';return base+(m[2]||'')}
 async function submit(id,form){
  const data=new FormData(form),file=data.get('upload'),dir=String(data.get('dir')||'scripts')
  ensure(file&&file.size,'请先选一个文件')
  ensure(file.size<=P.FILES.max,'单个文件不能超过 5 MB')
  const path=dir+'/'+(String(data.get('name')||'').trim()||tidy(file.name))
  P.filePath(path)
  const note=String(data.get('note')||'').trim()
  if(P.isTextFile(path)&&file.size<=P.FILES.inline)await save({type:'sk-file-add',skill:id,path,text:await file.text(),note})
  else{const blobId=await storeFile(new Blob([file],{type:file.type||'application/octet-stream'}));await save({type:'sk-file-add',skill:id,path,file:blobId,bytes:file.size,note})}
  return reopen(id)
 }
 const reopen=id=>{const f=skills().find(x=>x.id===id);if(f){const v=f.versions.find(v=>v.status==='试用')||f.versions[0];return slDetail(v.id)}return slLessonDetail(id)}
 async function view(id,path){
  const f=P.skillFiles(s,id).find(x=>x.path===path);ensure(f,'这个文件已经不在了')
  let body
  if(typeof f.text==='string')body='<pre class="slFilePre">'+h(f.text.length>20000?f.text.slice(0,20000)+'\n…（只显示前 20000 个字）':f.text)+'</pre>'
  else if(pic(path)){const blob=await fileRead(f.fileId);ensure(blob,'这份文件在这台设备上找不到了');body='<img class="slFileImg" alt="'+h(path)+'" src="'+h(URL.createObjectURL(blob))+'">'}
  else body=hint('这种文件不能在这里预览，下载后用对应的软件打开。')
  openBox(path,(f.note?hint(f.note):'')+row('大小',size(f.bytes||0))+body+
   toolsBar(b('下载','slFileGet:'+id+':'+path,'plain','download'),f.generated?'':b('删掉','slFileDrop:'+id+':'+path,'link','trash-2'),b('回到技能','slFileBack:'+id,'link','arrow-left')),'','',true)
 }
 async function get(id,path){
  const f=P.skillFiles(s,id).find(x=>x.path===path);ensure(f,'这个文件已经不在了')
  if(typeof f.text==='string')return download(path.split('/').pop(),f.text)
  const blob=await fileRead(f.fileId);ensure(blob,'这份文件在这台设备上找不到了');download(path.split('/').pop(),blob)
 }
 function dropForm(id,path){openBox('删掉这个附带文件',row('文件',path)+hint('删掉后，以后导出和装到你的 AI 里时不再带上它。已经装好的旧文件下次「装到我的 AI 里」时会一并删掉。'),'skFileDrop:'+id+':'+path,'删掉')}
 async function drop(id,path){await save({type:'sk-file-remove',skill:id,path});return reopen(id)}
 // Binary attachments for the downloaded pack: fetched one by one; a missing one is left out and named.
 async function withFiles(files){
  const extra=P.exportPack(s,d,{files:true}).filter(f=>f.fileId),lost=[]
  for(const f of extra){try{const blob=await fileRead(f.fileId);if(blob)files.push([f.path,new Uint8Array(await blob.arrayBuffer())]);else lost.push(f.path)}catch{lost.push(f.path)}}
  return lost
 }
 return {block,addForm,submit,view,get,dropForm,drop,reopen,withFiles}
})()
// ---- 「装到我的 AI 里」: writes the pack to the folders the boss's own AI reads (server copy only) ----
const SkillSync=(()=>{
 let last=null
 const n=(arr)=>arr?.length||0
 const offline=()=>hint('单文件版不能直接写进电脑上的文件夹。用「导出全部」下载经验包，解压后：Claude Code 放到 ~/.claude/skills/，Codex 放到 ~/.agents/skills/（每个 studio- 开头的文件夹是一条技能）；网页版 AI 就把需要的 SKILL.md 拖进对话。')
 async function open(){
  if(!served||showcase)return openBox('装到我的 AI 里',offline()+toolsBar(b('导出全部','slExport','mainBtn','download')),'','',true)
  const r=await api('skills/sync')
  openBox('装到我的 AI 里',hint('把技能库（连同脚本和参考文件）写到你的 AI 会去读的文件夹。写之前先给你看清单，你点确认才写。只动工作台自己装的文件夹，别的一概不碰。')+
   r.targets.map(t=>'<div class="slSyncTarget"><div><b>'+h(t.title)+'</b><small>'+h(t.available?t.dir:t.why)+'</small></div>'+(t.available?b('先看要写什么','slSyncPlan:'+t.id,'plain','eye'):'')+'</div><details class="slSyncHow"><summary>怎么让 AI 用上</summary>'+hint(t.howto)+'</details>').join('')+
   hint('技能改了以后再来点一次，会更新；删掉的技能，对应文件夹也会删掉。'),'','',true)
 }
 async function preview(target){
  const r=await api('skills/sync',{target,dryRun:true});last=r
  const list=(title,arr,fmt=x=>x)=>arr.length?'<details class="slSyncList"'+(arr.length<=8?' open':'')+'><summary>'+h(title+' · '+arr.length)+'</summary><ul>'+arr.slice(0,200).map(x=>'<li>'+h(fmt(x))+'</li>').join('')+'</ul></details>':''
  const nothing=!n(r.write)&&!n(r.remove)
  openBox('装到 '+r.title,row('写到',r.dir)+row('技能',r.skills+' 条')+
   list('新写或更新',r.write,w=>w.path+(w.change==='update'?'（更新）':''))+list('删掉（工作台以前装的，现在不要了）',r.remove)+
   (n(r.keep)?hint(n(r.keep)+' 个文件没变，不动。'):'')+
   list('没有动（不是工作台装的，或者是链接）',r.blocked,x=>x.folder+'：'+x.why)+
   list('取不到原件，这次没带上',r.missing)+
   (nothing?hint('都是最新的，不用再写。'):''),nothing?'':'skSync:'+target,nothing?'':'确认写入',true)
 }
 async function run(target){
  ensure(last&&last.id===target,'请先看一遍清单')
  const r=await api('skills/sync',{target,expect:last.expect});last=null
  closeDialog()
  notice('已装到 '+r.title+'：写了 '+n(r.write)+' 个文件'+(n(r.remove)?'，删了 '+n(r.remove)+' 个':'')+'。新开一个会话就能用。')
 }
 return {open,preview,run}
})()
