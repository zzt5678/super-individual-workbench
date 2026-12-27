// 说给老板听的钱数都有出处：找得到来源的放过，找不到的请助手自己再核对一次。
import test from 'node:test'
import assert from 'node:assert/strict'
import {unsourced,amountsIn,numbersIn} from '../src/brain/figures.mjs'
const told=['{"rows":[{"客户":"禾香楼","金额":48600,"到期日":"2026-12-15"},{"客户":"福满小超市","金额":12350.5},{"客户":"老街小吃","金额":8600},{"客户":"湘里人家","金额":26800}]}','目标：过期的应收款压到五万以内，毛利率 32%']
const odd=(text,o={})=>unsourced(text,{told,...o})
test('钱数：各种写法都读得出，不是钱的不算',()=>{
 assert.deepEqual(numbersIn('五万以内，三万八，6.1万，1万2，48,600.00 元').filter(n=>n>=1000).sort((a,b)=>a-b),[12000,38000,48600,50000,61000])
 assert.deepEqual(amountsIn('约 6 万元，￥3,200，2026 年 1260 盒 12,350.50').map(x=>x.value),[60000,3200,12350.5])
 assert.deepEqual(amountsIn('2026-12-15 到期，电话 13800138000，打开 http://127.0.0.1:4310/a，[单子](ref:task:t12345)，3 万份，占 1,234%，2000 人'),[])
})
test('钱数：照抄的、加得出的、减得出的、按比例算得出的都放过',()=>{
 for(const t of ['禾香楼还欠 48,600.00 元','禾香楼欠 4.86 万，约 5 万元','两家一共 60,950.50 元：禾香楼 48,600 元，福满小超市 12,350.50 元',
  '合计 96,350.50 元\n\n| 客户 | 金额 |\n|---|---|\n| 禾香楼 | 48,600.00 元 |\n| 福满小超市 | 12,350.50 元 |\n| 老街小吃 | 8,600.00 元 |\n| 湘里人家 | 26,800.00 元 |',
  '目标是 5 万以内，禾香楼 48,600 元，离目标还差 1,400 元','禾香楼这单按三成算？按 32% 毛利，大约赚 15,552 元','过期的压到 50,000 元以内','湘里人家这笔 26,800 元，九折少收 2,680 元，九五折少收 1,340 元','禾香楼先付三成，就是 14,580 元','按 9.5 折收，禾香楼付 46,170 元','老街小吃加 5 个点是 9,030 元'])assert.deepEqual(odd(t),[],t)
 assert.deepEqual(odd('12 箱，每箱 230 元，一共 2,760 元'),[]);assert.deepEqual(odd('给他报 3,500 元',{said:'给老周报价三千五'}),[])
})
test('钱数：合计写错、金额抄错，都找得出来',()=>{
 assert.deepEqual(odd('合计：６０,750.50 元，过期的两笔，一共，60,750.50 元'),['６０,750.50 元'].map(x=>x.replace(/６０/,'60')))
 assert.deepEqual(odd('现在有 4 笔还没收，合计 60,750.50 元：\n\n| 客户 | 金额 |\n|---|---|\n| 禾香楼 | 48,600.00 元 |\n| 福满小超市 | 12,350.50 元 |\n| 老街小吃 | 8,600.00 元 |\n| 湘里人家 | 26,800.00 元 |'),['60,750.50 元'])
 assert.deepEqual(odd('禾香楼还欠 46,800 元'),['46,800 元']);assert.deepEqual(odd('湘里人家欠 2.86 万'),['2.86 万'])
 // Nothing was looked up: a figure may be common knowledge, only a sum is asked about.
 assert.deepEqual(odd('小规模纳税人一个月十万元以下、也就是 100,000 元以下免税',{totals:true}),[]);assert.deepEqual(odd('加起来一共 77,000 元',{totals:true}),['77,000 元'])
})
test('钱数：很长的回答和很大的资料也很快',()=>{
 const rows=Array.from({length:4000},(_,i)=>({金额:1000+i*37.31})),text=Array.from({length:120},(_,i)=>'| 客户'+i+' | '+(500000+i*991).toLocaleString('en-US')+'.13 元 |').join('\n'),t=performance.now()
 unsourced(text,{told:[JSON.stringify(rows)]});assert.ok(performance.now()-t<1500,(performance.now()-t)+' ms')
})
test('钱数：他用中文输入法打的全角数字和逗号也算出处；中文逗号隔开的两个数还是两个',()=>{
 const from=(t,said)=>unsourced(t,{said})
 assert.deepEqual(from('这一笔是 12,345 元，已经记上。','把１２，３４５元记进应收'),[]);assert.deepEqual(from('这一笔是 12,345 元。','把12，345元记进应收'),[])
 assert.deepEqual(from('一共 48,600 元。','编号12，345，应收48600元'),[]);assert.deepEqual(from('一共 12,355 元。','把１２，３４５元记进应收'),['12,355 元'])
})
