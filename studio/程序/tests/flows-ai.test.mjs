// The AI-in-daily-flows pieces that need no model: entry split, the rule brief, nudges, quiet projects, repeated
// returns, shareable hints, evidence lists, the local answer, memory relevance, the review wording and trust.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {change,demoData,inboxGroups,inboxPreview,shift} from '../src/domain.mjs'
import {Owner} from '../src/owner.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {AIPrompt as A} from '../src/ai-prompt.mjs'
const d='2026-12-20'
const h=(v='')=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
const b=(label,act,cls='')=>'<button type="button" class="'+h(cls)+'" data-act="'+h(act)+'">'+h(label)+'</button>'
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
function inbox(state){
 const env={document:{addEventListener(){}},Owner,Dispatch,shift,inboxGroups,inboxPreview,h,b,ic:()=>'',fmt:x=>String(x||''),s:state,d}
 return new Function(...Object.keys(env),read('inbox-ui.js')+';return {splitEntry,briefRules,owedLate,quietProjects,repeatReturns,shareableHint,careLines,sourceAct,sourceList,localAnswer,weekRecap,alike}')(...Object.values(env))
}
const person=(s,name)=>s.people.find(p=>p.name===name).id
test('一句话里交给不同的人：按人拆成几条，各自带日期；只有一个人或认不出人时不拆',()=>{
 const s=demoData(d),ui=inbox(s)
 const two=ui.splitEntry(s,'灰鲸周五前改完立面，橙鹿下周三出效果图',d)
 assert.equal(two.length,2)
 assert.deepEqual(two.map(x=>x.owner),[person(s,'灰鲸'),person(s,'橙鹿')])
 assert.equal(two[0].due,'2026-12-25');assert.equal(two[1].due,'2026-12-23')
 assert.equal(ui.splitEntry(s,'灰鲸周五前改完立面 橙鹿明天量房',d).length,2,'空格隔开也能拆')
 for(const text of ['灰鲸周五前改完立面，顺便把剖面也看一下','原木公寓的地板什么时候进场？','','某某明天量房，另一个人后天出图'])assert.deepEqual(ui.splitEntry(s,text,d),[],text)
})
test('规则版今日简报：等验收、卡住、今天到期、发出没回、待确认，先办哪件有理由',()=>{
 const s=demoData(d),r=inbox(s).briefRules(s,d)
 assert(!r.empty)
 assert.equal(r.first.why,'交回来了，等你验收')
 assert.match(r.first.act,/^(taskInfo|txDetail|oList):/)
 assert(r.groups.some(g=>g.key==='review'))
 assert.match(r.text,/^12月20日 周日 · 今日简报\n先办：/)
 assert.match(r.short,/^今天：.*件等你验收/)
 for(const g of r.groups)for(const i of g.items)assert(i.act&&i.title,g.key)
 const empty={...demoData(d),tasks:[],work:[],inbox:[],dispatch:undefined}
 const e=inbox(empty).briefRules(empty,d)
 assert(e.empty);assert.equal(e.short,'今天没有等你处理的事')
})
test('该催了：发出两天以上没回的才算，今天催过的标出来',()=>{
 let s=demoData(d)
 s=change(s,{type:'d-send',kind:'task',owner:person(s,'橙鹿'),project:'',title:'出软装清单',body:'出软装清单',due:shift(d,3)},shift(d,-3),'w-late')
 const id=Dispatch.state(s).work[0].id
 s=change(s,{type:'d-mark-sent',id,channel:'copy'},shift(d,-3),'w-late-sent')
 const late=inbox(s).owedLate(s,d)
 const row=late.find(r=>r.work===id||r.id===id)
 assert(row,'三天前发出的要出现');assert.equal(row.days,3)
 assert(!inbox(s).owedLate(s,shift(d,-2)).some(r=>r.work===id||r.id===id),'只发出一天的不算')
 assert(inbox(s).briefRules(s,d).groups.find(g=>g.key==='owed')?.items.length>=1)
})
test('项目很久没动静：两周没有任何记录的进行中项目被标出来，已结束的不算',()=>{
 const s=demoData(d),ui=inbox(s)
 const far=shift(d,30),quiet=ui.quietProjects(s,far)
 assert(quiet.length>=1);assert(quiet.every(p=>p.days>=14&&p.name))
 assert.deepEqual(ui.quietProjects(s,d).filter(p=>p.days<14),[])
 const closed={...s,projects:s.projects.map(p=>({...p,closed:true}))}
 assert.deepEqual(inbox(closed).quietProjects(closed,far),[])
})
test('同一个人两次以上因为类似问题被退回：派活时给出提示；只退一次或问题不像时不提示',()=>{
 const s=structuredClone(demoData(d)),who=person(s,'蓝雀')
 const mine=s.tasks.filter(t=>t.owner===who)
 assert(mine.length>=1)
 const ui=inbox(s)
 assert.equal(ui.repeatReturns(s,who,'出图'),null)
 mine[0].logs.push({action:'return',on:shift(d,-6),body:'立面标高没对齐，门洞尺寸没标'})
 assert.equal(ui.repeatReturns(s,who,'出图'),null,'一次不算')
 ;(mine[1]||mine[0]).logs.push({action:'return',on:shift(d,-2),body:'门洞尺寸没标，立面标高也没对齐'})
 const r=ui.repeatReturns(s,who,'出立面图')
 assert(r);assert.equal(r.count,2);assert.match(r.reason,/门洞尺寸/)
 assert.equal(ui.repeatReturns(s,'self','x'),null)
 const other=structuredClone(demoData(d)),t=other.tasks.find(t=>t.owner===who)
 t.logs.push({action:'return',on:shift(d,-6),body:'立面标高没对齐'},{action:'return',on:shift(d,-2),body:'报价单格式换成 PDF'})
 assert.equal(inbox(other).repeatReturns(other,who,''),null,'问题不像不提示')
})
test('这次要注意：标了不外发的经验不进消息，最多四行，重复的只写一次',()=>{
 const ui=inbox(demoData(d))
 for(const [x,ok] of [[{title:'a'},true],[{title:'a',share:false},false],[{title:'a',rights:'禁止复用'},false],[{title:'a',scope:'不外发'},false],[null,false]])assert.equal(ui.shareableHint(x),ok,JSON.stringify(x))
 assert.equal(ui.careLines([]),'')
 assert.equal(ui.careLines([{title:'门洞要标尺寸'},{title:'内部报价',share:false}]),'这次要注意：\n· 门洞要标尺寸')
 const many=ui.careLines([{title:'x',checklist:['一','二','三']},{title:'y',checklist:['二','四']},{title:'z',checklist:['五','六']}])
 assert.equal(many.split('\n').length,5);assert(!/三/.test(many),'每条经验最多两行')
})
test('来源列表：每条能点开的都给出去处，找不到的只显示不跳转，文字都转义',()=>{
 const s=demoData(d),ui=inbox(s),t=s.tasks[0]
 assert.equal(ui.sourceAct(s,'task:'+t.id),'taskInfo:'+t.id)
 assert.equal(ui.sourceAct(s,'return:'+t.id),'taskInfo:'+t.id)
 assert.equal(ui.sourceAct(s,'task:nope'),'')
 assert.equal(ui.sourceAct(s,'memory:nope'),'')
 assert.equal(ui.sourceAct(s,''),'')
 const evil='<img src=x onerror=alert(1)>'
 const html=ui.sourceList(s,[{ref:'task:'+t.id,kind:'task',title:evil},{ref:'hint:x',kind:'hint',title:evil,sub:evil}],['task:'+t.id])
 assert(!html.includes('<img'));assert(html.includes('data-act="taskInfo:'+t.id+'"'));assert.match(html,/回答用到了/)
 assert.equal((html.match(/<button/g)||[]).length,1)
})
test('没接 AI 时问一句：按记录找出相关的事、项目动态和长期记忆',()=>{
 let s=demoData(d)
 s=change(s,{type:'memory-add',text:'报价单一律发 PDF',weight:2},d,'m1')
 const ui=inbox(s)
 const hits=ui.localAnswer(s,'复核餐厅平面图怎么样了',d)
 assert(hits.some(x=>x.kind==='task'&&/餐厅平面图/.test(x.title)))
 assert(ui.localAnswer(s,'报价单发什么格式',d).some(x=>x.kind==='memory'))
 assert.deepEqual(ui.localAnswer(s,'',d),[])
})
test('这周回顾：AI 起草被采用、聊天确认、经验用上，没有就不出现',()=>{
 let s=demoData(d)
 const ui=inbox(s)
 assert(!ui.weekRecap(s,d).parts.some(p=>/AI 起草|聊天记录|经验用上/.test(p)))
 s=change(s,{type:'inbox-add',items:[{source:{kind:'ai',name:'平台 AI'},kind:'memory',payload:{text:'周五不约现场'},quote:'周五不约现场',confidence:0.9},{source:{kind:'chat',name:'聊天工具'},kind:'memory',payload:{text:'客户要 PDF'},quote:'客户要 PDF',confidence:0.9}]},d,'i1')
 for(const x of s.inbox.filter(x=>x.status==='open'))s=change(s,{type:'inbox-accept',id:x.id},d,'acc'+x.id)
 const r=inbox(s).weekRecap(s,d)
 assert.equal(r.ai,1);assert.equal(r.chat,1)
 assert(r.parts.includes('AI 起草被采用 1 次'));assert(r.parts.includes('从聊天记录确认 1 件事'))
})
test('长期记忆按相关性挑：相关的和重要的优先，字数放不下就跳过，换个问题挑的不同',()=>{
 let s={...demoData(d),memory:[]}
 for(const [text,weight,tags] of [['报价单一律发 PDF',1,['报价']],['退回时先肯定再提修改',3,[]],['软装清单要写品牌和型号',1,['软装']],['周五不约现场',1,[]]])s=change(s,{type:'memory-add',text,weight,tags},d,'m'+text.length+weight)
 const soft=A.memoryPick(s,{text:'橙鹿出软装清单'}).map(x=>x.text)
 assert(soft.includes('软装清单要写品牌和型号'));assert(soft.includes('退回时先肯定再提修改'),'必须遵守的总带上')
 assert(!soft.includes('周五不约现场'),'不相关的不带')
 const quote=A.memoryPick(s,{text:'报价单'}).map(x=>x.text)
 assert(quote.includes('报价单一律发 PDF'));assert(!quote.includes('软装清单要写品牌和型号'))
 const tight=A.memoryPick(s,{text:'软装清单',chars:12})
 assert(tight.reduce((n,x)=>n+x.text.length,0)<=12)
 assert.equal(A.memoryPick(s,{}).length,4,'没有问题时按权重全给')
 assert(A.relevance({text:'软装清单'},'橙鹿出软装清单')>A.relevance({text:'周五不约现场'},'橙鹿出软装清单'))
})
test('提示词带版本和全部来源：验收时列出要求、交回内容、记忆，每条都有编号',()=>{
 let s=demoData(d)
 s=change(s,{type:'memory-add',text:'平面图要标拉椅空间',weight:2},d,'mm')
 const t=s.tasks.find(t=>t.state==='待验收')
 const r=A.build('review',s,{ref:'task:'+t.id},{day:d,SkillHints:null})
 assert.equal(r.version,A.version)
 assert(r.sources.some(x=>x.kind==='asked'));assert(r.sources.some(x=>x.kind==='memory'))
 for(const x of r.sources)assert(x.ref&&x.kind,JSON.stringify(x))
 const ask=A.build('ask',s,'餐厅平面图怎么样了',{day:d,SkillHints:null})
 assert(ask.sources.some(x=>x.kind==='task'))
})
test('一句话拆成几件事：模型给的每件都对上人，认不出的标出来',()=>{
 const s=demoData(d)
 const out=A.parseOutput('parse',JSON.stringify({items:[{title:'改立面',body:'灰鲸周五前改完立面',owner:'灰鲸',due:'2026-12-25'},{title:'出效果图',body:'某某出效果图',owner:'某某'}]}),s,{day:d})
 const items=out.data.items
 assert.equal(items.length,2)
 assert.equal(items[0].owner,person(s,'灰鲸'));assert.equal(items[0].due,'2026-12-25')
 assert(!items[1].owner);assert.match(items[1].unsure,/没认出「某某」/)
})
// ---- page side ----
function aiUI(store={}){
 const localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)}}
 return new Function('served','showcase','fetch','confirm','Settings','localSeat','token','space','document','localStorage',read('ai-ui.js')+'\nreturn Assistant')(true,false,async()=>{throw Error('no fetch')},()=>true,undefined,true,'','demo',undefined,localStorage)
}
test('发给员工的退回说明用老板的口吻：去掉「AI 认为」「审图」之类的话',()=>{
 const A2=aiUI()
 for(const [from,to] of [['AI 认为立面标高没对齐','立面标高没对齐'],['经 AI 审核，门洞没标尺寸','门洞没标尺寸'],['模型发现：材料表缺两项','材料表缺两项'],['AI 审图结果：没问题','核对结果：没问题'],['请把门洞尺寸补上','请把门洞尺寸补上']])assert.equal(A2.bossVoice(from),to,from)
 const html=A2._render({data:{verdict:'return',checks:[],reasons:['x'],draft:'AI 认为门洞没标'},hints:[],model:'m',images:0})
 assert(!/AI 审图/.test(html));assert.match(html,/发出时是你的名义/);assert.match(html,/这次说得不对/)
})
test('同一类用途一个月内说错两次就降低信任：不再给结论，只给依据和草稿',()=>{
 const store={},A2=aiUI(store)
 assert.deepEqual(A2.trust('review'),{wrong:0,low:false})
 A2.markWrong('review','图没看');assert.equal(A2.trust('review').low,false)
 A2.markWrong('review','标准不对');assert.equal(A2.trust('review').low,true)
 assert.equal(A2.trust('ask').low,false,'只影响这一类')
 const html=A2._render({ref:'task:t1',data:{verdict:'pass',checks:[],reasons:['都齐了'],draft:''},hints:[],model:'m',images:0})
 assert.match(html,/只列对照，不给结论/);assert(!html.includes('都齐了'),'低信任时不给理由')
 const old={'studio.aiWrong.v1':JSON.stringify([{at:Date.now()-40*864e5,purpose:'review'},{at:Date.now()-40*864e5,purpose:'review'}])}
 assert.equal(aiUI(old).trust('review').low,false,'一个月前的不算')
})
// ---- memory page ----
function memUI(state){
 const env={s:state,h,b,ic:()=>'',hint:t=>'<p class="hint">'+h(t)+'</p>',ensure:(ok,t)=>{if(!ok)throw Error(t)},openBox(){},save:async()=>{},noticeAction(){},hydrate(){},field:()=>'',area:()=>'',select:()=>'',document:{addEventListener(){}}}
 return new Function(...Object.keys(env),read('memory-ui.js')+';return MemoryUI')(...Object.values(env))
}
test('长期记忆页：按权重排，来源写清楚，文字全部转义',()=>{
 let s=demoData(d)
 const evil='<img src=x onerror=alert(1)>'
 s=change(s,{type:'memory-add',text:evil,weight:1,tags:['<b>x']},d,'m1')
 s=change(s,{type:'memory-add',text:'退回时先肯定再提修改',weight:3},d,'m2')
 const M=memUI(s),html=M.render()
 assert(!html.includes('<img'));assert(!html.includes('<b>x'));assert(html.includes('&lt;img'))
 assert(html.indexOf('退回时先肯定')<html.indexOf('&lt;img'),'必须遵守的排在前面')
 assert.match(html,/必须遵守/);assert.match(html,/你自己记的/)
 assert.equal(M.sourceLabel({source:{kind:'rule',name:'验收助手反馈'}}),'规则提醒 · 验收助手反馈')
 assert.match(memUI({...demoData(d),memory:[]}).render(),/还没有长期记忆/)
})
test('构建产物里带上长期记忆页，排在平台 AI 页面之后',()=>{
 const build=readFileSync(new URL('../build.mjs',import.meta.url),'utf8')
 assert.match(build,/read\('src\/ai-ui\.js'\),read\('src\/memory-ui\.js'\)/)
})
test('删掉内置 AI 的模型后，首页简报不再显示之前缓存的 AI 段落，回到规则版；写下的简报意见按 AI 方式显示',()=>{
 const src=read('manager.js'),part=src.slice(src.indexOf('const briefKey'),src.indexOf('const refAct'))
 const store=new Map(),localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}
 const s=demoData(d),rule=inbox(s).briefRules(s,d),ref=Dispatch.home(s,d).items[0].ref
 store.set('studio.brief.demo',JSON.stringify({aiDay:d,ai:{first:ref,title:'先看这件',reason:'交回最久'}}))
 const briefAI=(on,mode='',st=s,MyAI)=>new Function('localStorage','space','d','s','D','aiOn','showcase','Assistant','view','project','draw','myMode','MyAI',part+';return briefAI')(localStorage,'demo',d,st,Dispatch,()=>on,false,{},0,'',()=>{},()=>mode,MyAI)
 assert.equal(briefAI(true)(rule)?.first,ref,'有模型时照常显示')
 assert.equal(briefAI(false)(rule),null,'没有可用模型时不显示缓存')
 // A brief written by the owner's AI (state.aiNotes) shows in any way but 不用 AI, with who wrote it.
 const note={kind:'brief',key:d,text:'先把交回最久的看了',first:ref,by:'我的 Claude',at:d+'T08:00:00.000Z'}
 const My={note:(k,key)=>k==='brief'&&key===d?note:null,byline:n=>n.by+' 起草'}
 assert.equal(briefAI(false,'mine',s,My)(rule)?.by,'我的 Claude')
 assert.equal(briefAI(false,'mine',s,My)(rule)?.reason,'先把交回最久的看了')
 assert.equal(briefAI(true,'off',s,My)(rule),null,'不用 AI 时一律不显示')
 assert.equal(briefAI(false,'mine',s,{...My,note:()=>({...note,first:'task:不存在'})})(rule),null,'指向的事已经不在了就不显示')
})
