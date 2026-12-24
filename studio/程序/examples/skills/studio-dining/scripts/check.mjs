// Standalone copy of the local measurement checker. No files or network.
const fields={"餐区净距":[["gap","桌边至柜体闭合面的实测距离"],["chair","就座时椅背至桌边的投影"],["door","柜门开启占用深度"],["need","项目约定的最小剩余净距"]]}
const must=(ok,why)=>{if(!ok)throw Error(why)}
const pick=(v,arr)=>{must(arr.includes(v),'选项无效');return v}
const measures=(tool,args={})=>{
  const names=fields[tool]
  if(!names)return null
  const data={},missing=[]
  for(const [key,label]of names){
   let v=args?.[key]
   if(v==null||String(v).trim()===''){missing.push(label+'（'+key+'）');continue}
   must((typeof v==='number'||typeof v==='string')&&/^\d{1,7}(\.\d{1,3})?$/.test(String(v))&&(+v>0||['door','tolerance'].includes(key)),key+'（'+label+'）要写纯数字，单位毫米，例如 '+(key==='tolerance'||key==='door'?'5':'1800')+(['door','tolerance'].includes(key)?'，可以是 0':'，要大于 0')+'；现在写的是 '+JSON.stringify(v).slice(0,30))
   data[key]=Number(v)
  }
  // 桌边到柜面本身就不够：椅背和柜门只会再占掉一些，不用等别的数据就能下结论。
  if(tool==='餐区净距'&&data.gap!==undefined&&data.need!==undefined&&data.gap<data.need){
   data.overlap=pick(args?.overlap||'待核实',['已确认','不成立','待核实'])
   return {tool,data,missing:[],status:'低于项目要求',line:'桌边到柜面只有 '+data.gap+' mm，已经小于项目要求的 '+data.need+' mm（差 '+(+(data.need-data.gap).toFixed(3))+' mm），再算椅背和柜门只会更不够。需要改布局或和客户重新约定净距。'}
  }
  if(tool==='餐区净距'){
   data.overlap=pick(args?.overlap||'待核实',['已确认','不成立','待核实'])
   if(data.overlap==='不成立')return {tool,data,missing,status:'本算法不适用',line:'并非同一截面同时占用，不能直接扣减两个投影。请分状态核实门扇轨迹与通行空间。'}
   if(data.overlap!=='已确认')missing.push('是否同一截面且同时占用的确认')
  }
  if(missing.length)return {tool,data,missing,status:'待补数据',line:'缺少'+missing.join('、')+'，不能给出是否满足的结论。'}
  if(tool==='餐区净距'){
   const {gap,chair,door,need}=data,free=+(gap-chair-door).toFixed(3),margin=+(free-need).toFixed(3)
   return {tool,data,missing,status:margin<0?'低于项目要求':'满足本项输入',line:'同一直线且同时占用时，'+gap+' − '+chair+' − '+door+' = '+free+' mm。项目要求 '+need+' mm，'+(margin<0?'差 '+(-margin):'余量 '+margin)+' mm。仅作平面筛查，须复核开启轨迹与使用场景。'}
  }
  const {actual,scene,tolerance}=data,delta=+Math.abs(actual-scene).toFixed(3)
  return {tool,data,missing,status:delta>tolerance?'超出项目容差':'在本项容差内',line:'核准 '+actual+' mm，导入后 '+scene+' mm，差值 '+delta+' mm。项目容差 '+tolerance+' mm。核对单位、对象变换和另外两轴后再决定是否重导。'}
 }
try {
 const input=JSON.parse(process.argv[2] || "{}")
 must(input && typeof input==="object" && !Array.isArray(input),"需要一个 JSON 对象")
 const result=measures("餐区净距",input)
 console.log(JSON.stringify(result,null,2))
} catch { console.error("输入无效，请按 references/check.md 核实毫米值与条件。"); process.exitCode=2 }
