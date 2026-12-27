// No browser, real customers, paid providers or production databases used.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {runInNewContext} from 'node:vm'
import {setupFields,studioFieldCSS} from '../src/form-core.mjs'
import {ticketMark,replyPageCSS} from '../src/employee.mjs'
import {Practice as P} from '../src/practice.mjs'
import {Starters} from '../src/starter.mjs'
import {shift,instructions,knowledge} from '../src/domain.mjs'
import {fresh,day,step,job,verify,numbers,create,companyEvidence} from './practice-fixtures.mjs'
const quick={type:'sk-quick',job:'j',run:'r',who:'u3',fix:'柜门与餐椅并非同时使用',rating:'要修改',adherence:'部分采用',follow:shift(day,3)}
const result=()=>step(step(fresh(),job,'j'),{type:'outline',job:'j'},'r')
test('一句话反馈不产生知识，日期到达后提醒，补证后保留前后评价和原话',()=>{
 const s=step(result(),quick,'q')
 assert.equal(P.followups(s,day).length,0);assert.equal(P.followups(s,quick.follow).length,1)
 assert.equal(P.digestPlan(s),null)
 const c={...verify,allowAI:true,record:'q',outcome:'现场核验',verifiedResult:'错位开柜后椅背不在扫掠范围'}
 assert.throws(()=>step(s,c))
 const t=step(s,{...c,checkedFix:'改为画两种状态',edge:'不确定时复尺',locator:'图 F12',finalRating:'无增益'},'confirm',quick.follow)
 const x=t.practice.cases[0]
 assert.equal(x.initialFix,quick.fix);assert.equal(x.initialRating,quick.rating)
 assert.equal(x.initialOutcome,'待验证');assert.equal(x.rating,'无增益')
 assert.equal(P.followups(t,quick.follow).length,0)
 assert.match(P.digestPlan(t).prompt,/错位开柜/);assert(!P.digestPlan(t).prompt.includes('图 F12'))
})
test('不实或待定材料可保留但不培养技能；非法回访日不写入',()=>{
 assert.throws(()=>step(result(),{...quick,follow:'2026-02-29'}))
 const s=step(result(),quick,'q')
 const t=step(s,{type:'sk-dismiss',record:'q',confirm:true,why:'没有对应验收依据'})
 assert.equal(P.followups(t,quick.follow).length,0)
 assert.equal(P.digestPlan(t),null)
 assert.throws(()=>step(t,{...verify,record:'q'}))
 assert.equal(t.practice.cases[0].fix,quick.fix)
 assert.throws(()=>step(t,{type:'sk-consent',record:'q',allowAI:true}))
})
test('模板需要相符的所内依据才可生成独立候选，不能继承行业模板权限',()=>{
 assert.throws(()=>step(companyEvidence(),{...create,pattern:'model-audit'}))
 const s=step(companyEvidence(),{...create,pattern:'dining'})
 const v=s.practice.skills[0].versions[0]
 assert.equal(v.status,'候选');assert.equal(v.pattern,'dining');assert.equal(v.patternRev,1)
 assert.equal(s.practice.skills[0].deploy.length,0)
 assert.throws(()=>step(fresh(),{...create,pattern:'dining',refs:[]}))
})
test('任务保存请求全文，修改模板后旧请求不漂移；兼容既有任务书结尾',()=>{
 const s=step(fresh(),{...job,inputs:{...numbers,door:''}}),j=s.jobs[0]
 assert.equal(j.packet.runtime,P.runtime)
 const content=instructions(j.packet)
 assert.match(content,/1550/);assert.match(content,/不能给出是否满足/)
 j.packet.skill.method='未来改动'
 assert.equal(instructions(j.packet),content)
 assert.match(instructions(knowledge(s,'p0',job.purpose,job.goal,[])),/四部分回复/)
})
test('便携说明与当前生成器逐字一致。两套只读脚本与内置检查对同一输入给出相同结果',()=>{
 for(const t of Starters){
  const doc=P.markdown({...t,n:t.rev},{id:t.id,project:'',files:P.templateFiles(t,'2026-01-01')})
  const file=name=>new URL('../examples/skills/'+doc.name+'/'+name,import.meta.url)
  assert.equal(readFileSync(file('SKILL.md'),'utf8'),doc.body)
  for(const f of P.templateFiles(t,'2026-01-01'))assert.equal(readFileSync(file(f.path),'utf8'),f.text,'附带文件与模板一致 '+f.path)
  if(!doc.script)continue
  assert.equal(readFileSync(file('references/check.md'),'utf8'),doc.reference)
  assert.equal(readFileSync(file('scripts/check.mjs'),'utf8'),doc.script)
  for(const args of [t.tool==='餐区净距'?numbers:{actual:1800,scene:1801,tolerance:2},{}]){
   const answer=JSON.parse(execFileSync(process.execPath,[fileURLToPath(file('scripts/check.mjs')),JSON.stringify(args)],{encoding:'utf8'}))
   assert.deepEqual(answer,P.measures(t.tool,args))
  }
 }
})
test('离线回条只有不透明编号，核对所属任务和运行，拒绝混用、恶意选项及过长文本',async()=>{
 const ctx={designs:()=>true,proofs:()=>['主案复核','客户确认','现场核验','返工记录'].map(x=>[x,x]),setupFields,studioFieldCSS,ticketMark,replyPageCSS,ensure:(p,msg)=>{if(!p)throw Error(msg)},input:{},quickCase:()=>{},notice:()=>{}}
 const source=readFileSync(new URL('../src/response.js',import.meta.url),'utf8')
 runInNewContext(source+';this.make=responseSheet;this.read=readReply',ctx)
 const html=ctx.make('j-abcdef','r-fedcba')
 assert.match(html,/studio.reply\/1/);assert(html.includes("default-src 'none'")&&html.includes("form-action 'none'"))
 // DOM namespaces are identifiers, not network endpoints. Exclude only this exact constructor.
 const inspected=html.replace("document.createElementNS('http://www.w3.org/2000/svg','svg')",'svgElement')
 assert.doesNotMatch(inspected,/fetch\(|https?:|XMLHttpRequest|WebSocket|青松鼠|光影|Bearer|localStorage/)
 assert.throws(()=>ctx.make('j-abcdef','<script>'))
 const data={format:'studio.reply/1',job:'j-abcdef',run:'r-fedcba',problem:'',edge:'',result:'',locator:'',adherence:'未核对',rating:'无增益',outcome:'待验证',fix:'没能识别门扇方向'}
 const read=extra=>ctx.read({size:320,text:async()=>JSON.stringify({...data,...extra})},{id:data.job},{id:data.run})
 await assert.rejects(read({run:'wrong'}),/不属于/)
 await assert.rejects(read({rating:'自动采用'}),/回条选项/)
 await assert.rejects(read({fix:'c'.repeat(901)}),/过长/)
 let opened=false
 ctx.quickCase=()=>{opened=true}
 const elements=Object.fromEntries(['rating','adherence','fix'].map(k=>[k,{value:''}]))
 ctx.$=()=>({elements})
 await read({})
 assert(opened);assert.equal(elements.fix.value,data.fix)
})
test('同是效果图，借景案例不作为材质依据推荐，成对证据显示命中词',()=>{
 const s=fresh(),garden=s.practice.cases.find(x=>x.id==='case_garden'),finish=s.practice.cases.find(x=>x.id==='case_finish')
 const material=Starters.find(x=>x.id==='finish-study')
 assert.equal(P.fit(material,garden).ok,false)
 assert.equal(P.fit(material,finish).ok,true)
 assert.equal(P.fit(material,finish).hits.length,2)
 assert.equal(P.fit(Starters.find(x=>x.id==='sightline'),garden).ok,true)
})
