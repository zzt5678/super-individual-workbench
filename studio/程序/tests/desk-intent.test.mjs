import test from 'node:test'
import assert from 'node:assert/strict'
import {registrationIntent,checkedRegistration} from '../src/desk/intent.mjs'
const single=title=>({name:'workflow',steps:[{kind:'project',title}]})
const check=(text,job)=>checkedRegistration(text,registrationIntent(text),job)
test('项目登记优先于“名字”，查询列表不算完成新建',()=>{
 const q='业务这边把合同叫「展陈」，请登记为工作台里的新项目，名字沿用合同。'
 assert.equal(registrationIntent(q).term,'项目')
 assert.equal(check(q,{name:'projects'}).name,'clarifyPlan')
 assert.equal(check(q,single('误识别')).name,'clarifyPlan')
 assert.equal(check(q,single('展陈')).name,'workflow')
 for(const text of ['把工作台名字改为春和','我想知道如何登记工单','不要建立项目','只举例讲讲新建订单'])assert.equal(registrationIntent(text),null)
})
test('单条接口返回后，使用用户明确给出的多个日期，确认之前不落库',()=>{
 const t='本次的「秋季团购」登记为订单，并在这笔业务下安排两项任务：明天核对尺码，后天确认交期。'
 const q=check(t,single('秋季团购'))
 assert.ok(q.review)
 assert.equal(q.supplemented,2)
 assert.deepEqual(q.steps.slice(1).map(({title,project,due})=>[title,project,due]),[['核对尺码','秋季团购','明天'],['确认交期','秋季团购','后天']])
 const whole={name:'workflow',steps:q.steps}
 assert.equal(check(t,whole),whole)
 assert.equal(check(t,{...whole,steps:q.steps.slice(0,2)}).name,'clarifyPlan')
})
test('数量不符、日期错误、重复、负责人模糊和额外指令阻断部分建单',()=>{
 for(const line of ['明天清点库存','明天清点库存，后天清点库存','明天清点库存，后天联系供货商，后天备料','明天清点库存，周末回访','明天清点库存，后天让小白备料','明天清点库存，2026-02-30回访','明天清点库存，后天下午三点签收','明天清点库存，后天付款给商家']){
  const q='把「春禾」登记为工单，安排两件事，'+line
  assert.equal(check(q,single('春禾')).name,'clarifyPlan',line)
 }
})
test('旧接口只收独立的建档分句，不丢失限定、不得从任务里借项目名',()=>{
 const original='合同简称是「北山」。请把它录入为新项目，安排两项任务：明天准备相机，后天核对清单。'
 const intent=registrationIntent(original)
 assert.equal(intent.primary,'合同简称是「北山」。请把它录入为新项目')
 assert.equal(checkedRegistration(original,intent,single('北山')).steps.length,3)
 assert.equal(checkedRegistration(original,intent,single('相机')).name,'clarifyPlan')
 const full='请登记为新项目「云杉」，安排两项任务，明天复核，后天跟进'
 assert.equal(registrationIntent(full).primary,full)
})
