// What is still open: the settled part is off, in and out stay apart, one record is told once, the amount is never cut.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Company as C} from '../src/company.mjs'
import {change,emptyState} from '../src/domain.mjs'
import {readFileSync} from 'node:fs'
import {urgent} from '../src/brain/prompt.mjs'
const d='2026-12-26',shift=(v,n)=>{const x=new Date(v+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
const book=JSON.parse(readFileSync(new URL('../src/packs/base.json',import.meta.url),'utf8')).ledgers.find(l=>l.name==='应收应付')
let n=0;const act=(s,c)=>change(s,c,d,'t'+ ++n)
function firm(){
 let s=act(emptyState(),{type:'c-ledger',name:book.name,fields:book.fields,done:book.done})
 for(const values of [
  {who:'禾香楼餐饮管理有限公司城东第一分店',about:'货款',side:'应收',amount:128000,due:shift(d,-16),status:'未结'},
  {who:'福满小超市',about:'货款',side:'应收',amount:30000,paid:20000,due:shift(d,-3),promise:shift(d,-1),status:'结了一部分'},
  {who:'东北米业',about:'货款',side:'应付',amount:48000,due:shift(d,2),status:'未结'},
  {who:'老街小吃',about:'货款',side:'应收',amount:9000,due:shift(d,-90),status:'收不回来'},
 ]){const l=s.company.ledgers[0],name='对方';const {who,about,...v}=values;s=act(s,{type:'c-entry',ledger:l.id,values:{[name]:who,事由:about,...v}})}
 return s
}
test('还差多少：减去已经结过的，收和付分开，了结的不算',()=>{
 const s=firm(),l=s.company.ledgers[0],o=C.owed(l,s.company.entries)
 assert.deepEqual(o,{in:138000,out:48000,other:0,count:3});assert.equal(C.owedText(o),'还要收 138,000.00 元，还要付 48,000.00 元')
 assert.deepEqual(C.summary(s,d).ledgers[0].owed,o);assert.deepEqual(C.table(s,l.id,{day:d}).owed,o)
 const part=s.company.entries.find(e=>e.values.paid);assert.deepEqual(C.owing(l,part),{whole:30000,got:20000,left:10000,way:'in',mixed:true})
 assert.equal(C.owing(l,{values:{...part.values,paid:35000}}).left,0,'多付了不会变成负数')
})
test('没有「已结」也不分收付的台账照旧只有合计',()=>{
 let s=act(emptyState(),{type:'c-ledger',name:'应收款',fields:[{name:'客户',type:'text'},{name:'金额',type:'money'}]});s=act(s,{type:'c-entry',ledger:'应收款',values:{客户:'甲',金额:5}})
 const l=s.company.ledgers[0];assert.equal(C.owed(l,s.company.entries),null);assert.equal('owed' in C.summary(s,d).ledgers[0],false);assert.equal(C.owing(l,s.company.entries[0]).way,'in')
 s=act(emptyState(),{type:'c-ledger',name:'班组结算',fields:[{name:'班组',type:'text'},{name:'结算总价',type:'money'},{name:'已付',type:'money'}]});s=act(s,{type:'c-entry',ledger:'班组结算',values:{班组:'水电',结算总价:9000,已付:4000}})
 assert.equal(C.owedText(C.owed(s.company.ledgers[0],s.company.entries)),'还差 5,000.00 元')
})
const table=(name,fields,rows,done)=>{let s=act(emptyState(),{type:'c-ledger',name,fields:fields.map(f=>typeof f==='string'?{name:f,type:'money'}:f),...(done?{done}:{})});for(const values of rows)s=act(s,{type:'c-entry',ledger:name,values});const l=s.company.ledgers[0];return C.owedText(C.owed(l,s.company.entries)||{none:1})}
test('发了货、签收了，钱没收齐的照样算；取消的和真结清的不算',()=>{
 const trade=JSON.parse(readFileSync(new URL('../src/packs/trade.json',import.meta.url),'utf8')).ledgers.find(l=>l.name==='订单与出货'),must=Object.fromEntries(trade.fields.filter(f=>f.required).map(f=>[f.name,f.type==='date'?d:'甲']))
 const v=(n,金额,已收,状态)=>({...must,[trade.fields[0].name]:n,金额,...(已收===null?{}:{已收}),状态});assert.equal(table(trade.name,trade.fields,[v('A1',10000,10000,'待发货'),v('A2',50000,15000,'已签收'),v('A3',80000,20000,'在路上'),v('A4',7000,0,'已取消'),v('A5',7000,7000,'已签收')],trade.done),'还要收 95,000.00 元')
 const s=firm(),l=s.company.ledgers[0],paid=act(s,{type:'c-entry',ledger:l.id,values:{对方:'结清的',事由:'货款',side:'应收',amount:500,status:'已结清'}});assert.equal(C.owed(l,paid.company.entries).in,138000)
})
test('钱是收还是付：我们欠的不算成要收，看不出来就只说还差',()=>{
 const who={name:'对方',type:'text'},r=(对方,金额,已付)=>({对方,金额,已付})
 assert.equal(table('供应商欠款',[who,'金额','已付'],[r('甲',48000,8000)]),'还要付 40,000.00 元');assert.equal(table('我们欠款',[who,'金额','已付'],[r('甲',48000,8000)]),'还要付 40,000.00 元');assert.equal(table('欠款',[who,'金额','已付'],[r('甲',48000,8000)]),'还差 40,000.00 元');assert.equal(table('客户欠款',[who,'金额','已付'],[r('甲',48000,8000)]),'还要收 40,000.00 元')
 assert.equal(table('应收应付',[who,{name:'方向',type:'select',options:['收','付']},'金额'],[{对方:'甲',方向:'收',金额:100},{对方:'乙',方向:'付',金额:900}]),'还要收 100.00 元，还要付 900.00 元')
})
test('减去结过的钱，用的是总额，不是单价；没有总额就不算',()=>{
 const who={name:'对方',type:'text'};assert.equal(table('采购',[who,'单价','总价','已付'],[{对方:'甲',单价:5,总价:5000,已付:1000}]),'还差 4,000.00 元')
 const s=act(act(emptyState(),{type:'c-ledger',name:'物料到货',fields:[who,{name:'单价',type:'money'},{name:'已付',type:'money'}]}),{type:'c-entry',ledger:'物料到货',values:{对方:'甲',单价:5,已付:1000}}),l=s.company.ledgers[0];assert.equal(C.owed(l,s.company.entries),null)
})
test('助手开工看到的提醒：金额完整，是还差的数，同一笔只说一次',()=>{
 const s=firm(),a=C.alerts(s,d,{once:true}),t=urgent({state:s,day:d})
 assert.equal(C.alerts(s,d).length,4);assert.equal(a.length,3);assert.equal(new Set(a.map(x=>x.ref)).size,3)
 assert.match(t,/台账提醒 3 条/);assert.match(t,/应收应付「禾香楼[^「]*」已过 16 天（约定日期 12月10日，要收，128,000\.00 元）/);assert.match(t,/福满小超市 货款」已过 3 天（约定日期 12月23日，要收，还差 10,000\.00 元，一共 30,000\.00 元）/);assert.match(t,/东北米业 货款」还有 2 天（.*要付，48,000\.00 元）/)
 assert.doesNotMatch(t,/老街小吃/);assert.equal(t.match(/福满/g).length,1)
})
