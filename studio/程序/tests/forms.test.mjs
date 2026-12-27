import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setupFields,studioFieldCSS} from '../src/form-core.mjs'
import {ticketPage,replyPageCSS,ticketMark} from '../src/employee.mjs'
import {demoData,change} from '../src/domain.mjs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const source=read('src/app.js')
function codeBetween(begin,end){
 const start=source.indexOf(begin),stop=source.indexOf(end,start+1)
 assert(start>=0&&stop>start)
 return source.slice(start,stop)
}
function scriptOf(html){
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
 assert.equal(scripts.length,1)
 const code=scripts[0][1]
 assert.doesNotThrow(()=>new Function(code))
 return code
}

test('工作站、独立填单与复盘页使用同一份输入组件和视觉变量',()=>{
 const manager=read('index.html')
 const sheet=new Function('setupFields','studioFieldCSS','replyPageCSS','ticketMark','designs','proofs',read('src/response.js')+'\nreturn responseSheet')(setupFields,studioFieldCSS,replyPageCSS,ticketMark,()=>true,()=>[['客户确认','客户确认']])
 const offline=sheet('job_1','run-12345')
 const online=ticketPage()
 for(const html of [manager,offline,online]){
  assert(html.includes(studioFieldCSS))
  assert(scriptOf(html).includes(setupFields.toString()))
 }
 assert(manager.includes('const served=true,showcase=false;'))
 assert(!manager.includes('function previewReceipt('))
 assert(online.includes('id="ticketForm"')&&online.includes("connect-src 'self'"))
 assert(!online.includes('/api/v1/')&&!online.includes('demoData('))
 assert(offline.includes('id="replyForm"')&&offline.includes('studio.reply/1'))
 assert(offline.includes("default-src 'none'")&&!offline.includes('fetch('))
 assert.throws(()=>sheet('</script>','ok'),/记录编号无效/)
 assert.throws(()=>sheet('ok','a'.repeat(121)),/记录编号无效/)
})

test('离线员工页只带单项工作，含特殊文字的要求无法截断脚本',()=>{
 const excerpt='复核 </script><script>doSomething()</script> ＆ 尺寸\u2028第三版'
 const html=ticketPage({title:excerpt,body:'餐区现场',due:'2026-12-22',code:'sample',label:'核实',fields:[],blocked:[]})
 const code=scriptOf(html)
 assert(code.includes('复核')&&!html.includes(excerpt))
 assert(html.includes("connect-src 'none'")&&html.includes("form-action 'none'"))
 assert(!html.includes('/api/v1/')&&!html.includes('owner.space'))
 assert.deepEqual(JSON.parse(code.slice(code.lastIndexOf(')({')+2,-1)).title,excerpt)
})

test('正式项目只使用自选封面或项目名，示意封面只在演示空间出现',()=>{
 const input=codeBetween('function projectForm(a)','function projectPage()')
 const make=new Function('space','project','render',String.raw`
  const types=[],s={},phasesOf=()=>['待开始'],designs=()=>false,styleOf=()=>'',deskTerms=()=>({project:'项目'}),deskSay=String,listU=()=>[],h=String,field=()=>'',area=()=>'',duo=(a,b)=>a+b
  const select=(caption,name,values)=>name==='art'?'samples='+values.length:''
  const pictureField=t=>t,hint=t=>t,projectPhoto=()=>'<uploaded>',formSection=(_t,_icon,content)=>content,openBox=(_t,body)=>render(body)
  ${input}
  projectForm(project)
 `)
 const form=(space,p)=>{let html;make(space,p,v=>{html=v});return html}
 assert.match(form('demo',{art:3}),/samples=6/)
 const actual=form('private',{art:4})
 assert.doesNotMatch(actual,/samples=/)
 assert.match(actual,/name="art" value="4"/)
 for(const flag of ['demo','private']){
  const withCover=form(flag,{cover:'blob_example',art:2})
  assert(withCover.includes('<uploaded>')&&withCover.includes('保留原封面')&&!withCover.includes('samples='))
 }
})

test('公开演示新开页与重置不读取业务存储，试填和附件只在本标签页有效',async()=>{
 const part=codeBetween('async function api(','function blobDb(')+codeBetween('async function storeFile(','function download(')+codeBetween('async function loadSpace(','function login()')
 let forbidden=0
 const blocked=()=>{forbidden++;throw Error('该测试不能访问外部服务或存储')}
 const instance=()=>new Function('blocked','demoData','change',`
  const showcase=true,served=false,sessionFiles=new Map(),idgen=()=>"abc012",today=()=>"2026-12-20"
  const db=new Proxy({},{get:blocked}),localStorage=db,indexedDB=db,fetch=blocked,blobDb=blocked,stored=blocked
  const ensure=x=>{if(!x)throw Error('invalid')},nothing=()=>{},deskSay=String,deskLine=String,teamReset=nothing,clearResume=nothing,draw=nothing,notice=nothing,clearURLs=nothing,closeDialog=nothing,sheetShown=()=>false,plainError=String,parseRoute=()=>({view:0,project:''}),location={hash:''}
  let saveCount=0,link="up",signalText=""
  const $=()=>({querySelector:()=>null})
  let saving=false,s,d,space,models,receiver,reviewSchedule,reviewBlocked,dbOk,reportDate,receiptDraft,quoteDraft,importData,pickFor,filterProject,filterStyle,project,view,expandedInbox,slScope,slQuery,skTab,skCategory,pTab,aTab,teamTab,detailTab,q,signal
  ${part}
  return {reset:()=>loadSpace(false),state:()=>s,api,save,storeFile,fileRead}
 `)(blocked,demoData,change)
 const a=instance(),b=instance()
 await a.reset();const count=a.state().people.length
 await a.save({type:'staff',name:'访客样例',role:'项目经理'})
 const f={name:'示意.pdf',size:20},id=await a.storeFile(f)
 assert.equal(await a.fileRead(id),f)
 assert.equal(a.state().people.length,count+1)
 await b.reset();assert.equal(b.state().people.length,count)
 assert.equal(await b.fileRead(id),undefined)
 await assert.rejects(a.api('state'),/只在本页/)
 await a.reset();assert.equal(a.state().people.length,count)
 assert.equal(await a.fileRead(id),undefined)
 assert.equal(forbidden,0)
})

test('客户展示的三组虚构回单可交回、验收或说明困难，标清演示来源',async()=>{
 const {Dispatch:D}=await import('../src/dispatch.mjs')
 const samples=new Function(read('src/showcase.js')+'\nreturn demoExamples')()
 const day='2026-12-20'
 const items=D.inbox(demoData(day),day).avail
 assert.equal(items.length,3)
 assert.deepEqual(Object.keys(samples).sort(),items.map(n=>n.key).sort())
 for(const item of items){
  for(const blocked of [true,false]){
   const seed=demoData(day)
   const state=change(seed,{type:'d-send',owner:item.suggest,kind:item.kind,title:item.title,project:item.project,body:item.body,due:'2026-12-21',source:item.key},day,'send1')
   const x=state.dispatch.work[0]
   assert.equal(x.round,1)
   const data={answers:samples[x.source][blocked?'blocked':'normal'],blocked}
   const payload=D.response(x.kind,data)
   const r=change(state,{type:'d-reply',id:x.id,code:D.code(x),...payload},day,'reply1','模拟员工填写')
   const ticket=r.dispatch.work[0]
   assert.equal(ticket.status,blocked?'blocked':'review')
   assert.equal(ticket.submission.via,'模拟员工填写')
   assert.deepEqual(ticket.submission.answers,data.answers)
   if(!blocked){
    const reviewed=change(r,{type:'d-accept',id:x.id},day,'accepted1')
    assert.equal(D.inbox(reviewed,day).done.length,1)
   }
  }
 }
})


test('填写示例跟着行业走：设计公司用茶室，别的公司用自己的叫法',()=>{
 const src=read('src/forms.js')
 const header=src.slice(src.indexOf('const fieldExamples='),src.indexOf('\n}',src.indexOf('const fieldExamples='))+2)
 const fn=src.slice(src.indexOf('function fieldExample('),src.indexOf('function decorateField('))
 const sample=new Function('designs','deskTerms','deskSay',header+'\n'+fn+'\nreturn fieldExample')
 const get=(project,design=false)=>sample(()=>design,()=>({project}),v=>v.replaceAll('项目',project))
 assert.match(get('工单')('oProject.name'),/到店检查/)
 assert.match(get('订单')('oProject.name'),/客户补货/)
 assert.match(get('项目')('oProject.name'),/开业/)
 assert.match(get('项目',true)('oProject.name'),/茶室/)
 assert.match(get('订单')('slApply.goal'),/当前订单/)
 // Nothing about rooms, drawings or building work in what everybody else is shown, whatever the field.
 const keys=[...header.matchAll(/'([A-Za-z]+\.[A-Za-z]+)':/g)].map(m=>m[1]).filter(k=>!/\.(?:size|style|palette|colors)$/.test(k))
 assert(keys.length>40)
 for(const key of keys)assert.doesNotMatch(get('订单')(key)||'',/设计|风格|餐区|柜|木|软装|效果图|平面|尺寸|客餐厅|客厅|主案|项目/,key)
})
