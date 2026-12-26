import test from 'node:test'
import assert from 'node:assert/strict'
import {change,demoData,shift} from '../src/domain.mjs'
import {Dispatch as D} from '../src/dispatch.mjs'
const d='2026-12-20'
let n=0
const act=(s,c,day=d,via)=>change(s,c,day,'r'+(++n)+'x',via)
const first=s=>D.state(s).work[0]
const order=(s,kind='improve',over={})=>act(s,{type:'d-send',owner:'u4',kind,project:'p2',title:'减少反复改色',body:'回看最近一次改稿',due:shift(d,1),...over})
test('不带编号的原话整段收为交回内容，验收和稍后验收都不被拦',()=>{
 for(const kind of ['feedback','improve','asset','task']){
  const s=order(demoData(d),kind),x=first(s)
  const plain=D.plain(x,'老板，跟客户对过了，他确认了第二稿',d)
  const later=act(s,{type:'d-reply',id:x.id,code:D.code(x),...plain})
  assert.equal(first(later).status,'review',kind)
  assert.match(D.brief(first(later)),/^交回内容：老板，跟客户对过了/)
  const done=act(later,{type:'d-accept',id:x.id})
  assert.equal(first(done).status,'done',kind)
 }
})
test('旧编号、过期、残缺格式都有明确出路：老板直接记下不受过期限制',()=>{
 let s=order(demoData(d)),x=first(s),old=D.code(x)
 s=act(s,{type:'d-renew',id:x.id});x=first(s)
 const m=D.match(s,'【回单 '+old+'】\n做完了',d)
 assert.equal(m.status,'old');assert.match(m.message,/第 1 轮.*第 2 轮.*直接记下/);assert.equal(m.action,'d-record')
 assert.throws(()=>D.parseReply('【回单 '+old+'】\n问题：x',x),/旧一轮/)
 const late=shift(d,30)
 assert.equal(D.match(s,'GD-'+D.code(x).split('-')[1]+'-2 这个做完了',late).status,'expired')
 const rec=act(s,{type:'d-record',id:x.id,text:'这个做完了，色板已经发群里'},late)
 assert.equal(first(rec).status,'review');assert.equal(first(rec).submission.direct,true)
 assert.throws(()=>act(s,{type:'d-record',id:x.id,text:'x'},d,'填写页提交'),/老板本人/)
 assert.equal(D.match(s,'随便一句话',d).status,'plain')
 assert.equal(D.match(s,'GD-NOPE99-1',d).status,'unknown')
 const both=act(s,{type:'d-record',id:x.id,text:'改好了',acceptNow:true},late)
 assert.equal(first(both).status,'done')
})
test('回单解析容忍半角括号、少空格、小写编号、序号和冒号前空格',()=>{
 const s=order(demoData(d),'task'),x=first(s),code=D.code(x)
 for(const text of ['[回单 '+code+']\n做完了什么：清单已发','【回单'+code+'】\n做完了什么 ：清单已发','【回单 '+code.toLowerCase()+'】\n1. 做完了什么:清单已发','［回单 '+code+'］\n- 做完了什么（选填）：清单已发'])
  assert.equal(D.parseReply(text,x).answers.result,'清单已发',text)
})
test('收回单统一查找：任务和派活单都能按人、项目、关键词、编号找到',()=>{
 let s=order(demoData(d),'task',{project:''})
 const w=first(s)
 const byPerson=D.find(s,{owner:'u1'},d)
 assert(byPerson.some(r=>r.kind==='task'&&r.id==='t2'));assert(byPerson.every(r=>r.owner==='u1'))
 assert(D.find(s,{project:'p1'},d).every(r=>r.project==='p1'))
 const hit=D.find(s,{text:'灰鲸说平面图改好了'},d)
 assert.equal(hit[0].owner,'u1')
 assert.equal(D.find(s,{text:'回复 '+D.code(w)},d)[0].id,w.id)
 const r=D.find(s,{text:'材质意向板'},d)[0]
 assert.equal(r.id,'t3');assert.deepEqual(r.record,{type:'o-result',id:'t3'})
 assert.deepEqual(D.find(s,{},d).find(x=>x.id===w.id).record,{type:'d-record',id:w.id})
 assert.equal(D.find(s,{},d).find(x=>x.id===w.id).status,'还没发')
})
test('粘贴原话没有编号也没有空格：fuzzy 按标题字对认出是哪件事，普通搜索不受影响',()=>{
 const s=demoData(d)
 for(const [text,id] of [['石材增项报价核过了，总价比上次多了3200','t4'],['书墙初稿画完了，发群里了','t6'],['意向板做好了','t3']]){
  assert.equal(D.find(s,{text,fuzzy:true},d)[0]?.id,id,text)
 }
 assert.equal(D.find(s,{text:'石材增项报价核过了，总价比上次多了3200'},d).length,0)
 assert.equal(D.find(s,{text:'今天天气不错',fuzzy:true},d).length,0)
})
test('首页唯一计数：标题数等于各分区卡片之和，独立派活单的待验收、受阻、逾期都算进去',()=>{
 const check=(s,day=d)=>{const h=D.home(s,day);assert.equal(h.counts.title,h.sections.review.length+h.sections.blocked.length+h.sections.decide.length);assert.equal(h.items.length,h.counts.title);return h}
 let s=demoData(d)
 let h=check(s)
 assert.deepEqual(h.items.map(x=>x.id),['t2','t1','t7'])
 s=act(s,{type:'d-send',source:'note_sample_view',owner:'u0',title:'客户没看懂',body:'核对新旧两版',due:shift(d,1)})
 check(s);h=check(s,shift(d,3));assert(h.sections.blocked.some(x=>x.kind==='work'))
 const x=first(s)
 s=act(s,{type:'d-reply',id:x.id,code:D.code(x),answers:{result:'讲清楚了',next:'客户确认'}})
 h=check(s);assert(h.sections.review.some(r=>r.id===x.id))
 assert.equal(h.counts.avail,D.inbox(s,d).avail.length);assert.equal(h.badges.dispatch,D.inbox(s,d).avail.length+D.inbox(s,d).review.length)
 s=act(s,{type:'inbox-add',items:[{source:{kind:'ai',name:'平台 AI'},kind:'memory',payload:{text:'周一不排现场'}}]},d,'平台 AI')
 assert.equal(check(s).counts.inbox,1)
})
