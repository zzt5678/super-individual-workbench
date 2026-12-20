// Only synthetic fixtures. None of these functions invokes a model.
import {demoData,change} from '../src/domain.mjs'
export const day='2026-12-20',fresh=()=>demoData(day)
let counter=0
export const step=(s,command,id='op'+(++counter),date=day)=>change(s,command,date,id)
export const numbers={gap:1550,chair:550,door:420,need:700,overlap:'已确认'}
export const job={type:'job',project:'p0',purpose:'设计方案',goal:'复核餐桌落位，比较开柜冲突',skill:'dining_1',inputs:numbers}
export const record={type:'sk-record',project:'p3',purpose:'设计方案',who:'u0',problem:'餐桌未考虑开启',fix:'标注椅背投影和柜门轨迹',result:'到场复核后调整位置',edge:'不同方向不可套用',locator:'case-a'}
export const verify={type:'sk-verify',verified:'核实人',confirm:true,share:true,allowAI:false}
export const feedback={...record,project:'p0',rating:'有效',adherence:'按方法执行',outcome:'现场核验',locator:'after'}
export const draft={title:'桌椅与开启范围',match:'餐桌落位、餐区复核',exclude:'只看配色、风格灵感',trigger:'餐厅柜门开启时需要复核餐桌落位',guard:'不同截面不能套用',method:'将就座与柜门开启重叠区画出，按最不利位复核',verify:'给出假设与复核证据',reason:'E1 标出了漏检位置'}
export const create={...draft,type:'sk-create',refs:['e0','e1'],project:'',purpose:'设计方案',tool:'餐区净距'}
export const allow={type:'sk-check',family:'pair',version:'pair_v',positive:'请核实餐桌落位',negative:'餐桌落位只看配色',confirm:true}
export const companyEvidence=()=>{
 let s=fresh()
 for(let i=0;i<2;i++){
  s=step(s,{...record,project:'p'+(3+i),problem:record.problem+i,locator:record.locator+i},'e'+i)
  s=step(s,{...verify,record:'e'+i})
 }
 return s
}
export const ready=()=>step(step(companyEvidence(),create,'pair'),allow)
export const exam=i=>({family:'pair',version:'pair_v',goal:['餐桌落位是否影响开柜并提出替代方案','餐区复核缺少投影时怎么办','餐桌落位与推拉门分离是否需扣全门深','餐区复核对齐后如何调整','小书房改餐厅，餐桌落位需要哪些输入'][i],project:'p'+(i%3),criteria:'隐藏正确答案与复核基准'+i,locator:'hold-'+i,holdout:true,inputs:{...numbers,...(i===1?{door:''}:i===2?{overlap:'不成立'}:{})}})
export const grade=(e,result={})=>({type:'sk-grade',exam:e.id,who:'合成评审',basis:'仅测试门槛逻辑，无模型效果结论',scores:e.arms.map(a=>result[a.role]||(a.role==='候选'?'通过':'不通过'))})
