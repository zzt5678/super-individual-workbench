// Owner preferences are ordinary settings, not a model prompt. Brand and preference changes commit together.
import {accentReadable} from '../form-core.mjs'
export const colors={'赤陶':'#9c5b3c','墨绿':'#326352','深蓝':'#304f73','青绿':'#2f6f5e','紫色':'#6b4f8a','金棕':'#7a5c2e','玫红':'#983f55','炭灰':'#393d40','蓝色':'#365e93','红色':'#a63834','橙色':'#a44b19','绿色':'#387345'}
export const fields={name:'名称',industry:'行业',accent:'主色',address:'称呼',staff:'团队称谓',size:'字号',style:'回复',home:'启动页'}
export const preferences={name:'',industry:'',address:'',staff:'员工',size:'标准',style:'简洁',home:'工作台',accent:''}
const aliases=[['墨绿',/墨绿|森林绿|深绿/],['深蓝',/深蓝|藏蓝|海军蓝|靛蓝/],['青绿',/青绿|湖绿/],['赤陶',/赤陶|陶土/],['金棕',/棕色|咖啡色/],['玫红',/玫红|酒红/],['紫色',/紫色|紫罗兰/],['炭灰',/深灰|黑色|炭灰|灰色/],['橙色',/橙色/],['蓝色',/蓝色|天蓝/],['绿色',/绿色/],['红色',/红色/]]
// Keep the assistant and the business view on the same vocabulary.
export function vocabulary({industry='',staff='员工'}={}){
 const project=/汽修|维修|车行|家政|保洁|售后|上门服务/.test(industry)?'工单':
  /店|餐饮|零售|花艺|超市|商贸|餐厅|烘焙|美容|工厂|电商|咖啡|批发|制造|服装|贸易/.test(industry)?'订单':'项目'
 return {staff,project,library:/设计|建筑|装修/.test(industry)?'设计库':'资料库'}
}
export const colorName=value=>Object.keys(colors).find(k=>colors[k]===value)||value||'默认'
const enums={size:['标准','大号','特大'],style:['简洁','详细'],home:['对话','工作台']}
export function validate(patch){
 if(!patch||Array.isArray(patch)||typeof patch!=='object'||Object.keys(patch).length===0)throw Error('empty')
 for(const [k,v] of Object.entries(patch)){
  if(!Object.hasOwn(fields,k)||typeof v!=='string'||v!==v.trim()||v.length>(k==='name'?40:k==='industry'?24:14)||/[\p{Cc}\p{Cf}<>]/u.test(v))throw Error('bad-setting')
  if(k==='accent'&&v&&(!/^#[a-f0-9]{6}$/.test(v)||!accentReadable(v).ok))throw Error('color')
  if(enums[k]&&!enums[k].includes(v))throw Error('bad-setting')
  if(k==='staff'&&!v)throw Error('bad-setting')
 }
 return patch
}
export function profileManager(store,brandInput){
 function read(){
  const raw=store.setting('desk.prefs',{}),brand=store.setting('brand',{})
  // 1.6.2/3 persisted the old chat default even on an unrelated edit. Start on
  // the business page; only a fresh explicit preference may expand the side panel.
  const home=store.setting('desk.openOnStart',false)?'对话':'工作台'
  return {...preferences,...raw,home,name:brand.name||'',accent:brand.accent||''}
 }
 function apply(patch,id,expected=null){
  validate(patch)
  return store.tx(()=>{
   const before=read()
   if(expected&&Object.keys(expected).some(k=>before[k]!==expected[k]))throw Error('stale')
   const next={...before,...patch}
   const keys=Object.keys(patch).filter(k=>before[k]!==next[k])
   if(!keys.length)return {keys:[],profile:before}
   const {name,accent,...prefs}=next
   if(keys.some(k=>k==='name'||k==='accent'))store.setSetting('brand',brandInput({...store.setting('brand',{}),name,accent}))
   if(keys.includes('home'))store.setSetting('desk.openOnStart',prefs.home==='对话')
   store.setSetting('desk.prefs',prefs)
   const profile=read()
   if(keys.some(k=>profile[k]!==next[k]))throw Error('write')
   const pick=p=>Object.fromEntries(keys.map(k=>[k,p[k]]))
   const last={id,before:pick(before),after:pick(profile)}
   store.setSetting('desk.undo',id?last:null)
   return {keys,profile,undo:id}
  })
 }
 function undo(id){
  const recent=store.setting('desk.undo')
  if(!recent||!recent.id||(id&&recent.id!==id))throw Error('stale')
  return apply(recent.before,null,recent.after)
 }
 return {read,apply,undo,last:()=>store.setting('desk.undo')?.id||''}
}
export const describe=(patch)=>Object.entries(patch).map(([k,v])=>fields[k]+' · '+(k==='accent'?colorName(v):v||'默认')).join('\n')
export const noWrite=s=>/(先别|别改|别动|别设|别开|不要|不必|不用|禁止|不想|不需要|能否|能不能|可不可以|假设|能帮我吗|我想知道|怎么|如何|为什么|建议|推荐|如果|示例|举例|测试代号|写一段|帮我写|请写|[?？])/.test(s)
const strip=t=>t.replace(/^(?:请你|麻烦你|麻烦|请|帮我|再帮我|顺便|然后|另外|并且|并|再|把|先|我想|我希望|我的|我们的|给我|给我们|就|以后|现在|那|还是|直接|改口|不对|换一下|算了|让|一下|用一下|\s)+/,'').replace(/[吧呢啊哦。！!]+$/,'').trim()
const bare=t=>strip(t).replace(/^[“‘「『"'「【]+|[”’」』"'】]+$/g,'').trim()
const split=text=>text.trim().replace(/[。.!！]+$/,'').replace(/(?:并且?|然后|同时|再把|顺便)(?=(?:把|将|名字|主色|颜色|字体|界面|字号|店名|行业|名称|公司|我|回复|员工|团队))|(?<=[\u4e00-\u9fa5])\s*，?\s*(?=叫做|名叫|名称是)/g,'，').split(/[,，、;；。\n]+/).map(x=>x.trim()).filter(Boolean)
export function parseProfile(text,{previous={},current=preferences,pending=''}={}){
 if(text.length>180||noWrite(text))return null
 const result={},parts=split(text)
 for(const line of parts){
  const t=strip(line)
  if(!t||/^(?:帮我)?(?:工作台)?(?:都)?设置?好$|^(?:给我)?配置好(?:工作台)?$|^(?:初始化|配好)(?:工作台)?$/.test(t))continue
  let m
  if(/^(?:恢复|还原|重置)(?:默认)?(?:主色|颜色|主题色)(?:为默认|默认)?$/.test(t)){result.accent='';continue}
  if(/^(?:取消称呼|别名清空|清空称呼)$/.test(t)){result.address='';continue}
  if((m=t.match(/^(?:我们是做|我们做的是|我们是|我们做|我是做|是做|我是开|我们开了|我开了|我们开|我开|行业(?:是|改为|改成|设置成|设为|选|换成|用)|业务是|经营的是)(?:一家|个|家|的)?(.{1,24}?)(?:行业|的)?$/))){
   const val=bare(m[1])
   if(!val||/[\s?？]|(?:要|需要|想|做什么|怎么|请|给我|发给|帮忙|今天|设置|帮我|个问题)/.test(val))return null
   const pair=val.match(/^(.+?)(?:叫|叫做)(.+)$/)
   if(pair){result.industry=pair[1];result.name=bare(pair[2])}
   else if(!/(店|馆|厂|公司|所|中心|室|餐饮|设计|零售|电商|汽修|摄影|工程|服务|教育|物流|医疗|美容|销售|装修|贸易|制造|批发|维修|美业|建材|服装|建筑|咨询|铺|工作坊|咖啡|行业)$/.test(val)&&!/^行业/.test(t))return null
   else result.industry=val
   continue
  }
  if((m=t.match(/^(?:叫我|称呼我为|称呼我|喊我|叫我做|称呼(?:设置为|改成|换成|改为|是))(.{1,14})$/))){result.address=bare(m[1]);continue}
  if((m=t.match(/^(?:将)?(?:员工|同事|团队成员|员工称呼|团队称谓|员工称谓)(?:都)?(?:叫做|叫|称为|改称|改为|改叫|换成|改成|称呼为)(.{1,14})$/))){result.staff=bare(m[1]);continue}
  if((m=t.match(/^(?:将)?(?:(?:这家店|门店|店铺|公司|工作台|工作室|店|本店|设计所|团队|工作台的|所里|店里|我们|我们店)(?:的)?(?:名字|名称)?|店名|所名|名字|名称|公司名|商号|招牌|店铺名|工作台名)(?:就)?(?:改名为|改名叫|改叫|改成|改为|改到|换成|换为|设置为|设为|设成|设置成|就叫|叫做|叫|是|用|取名|定为|[:：])\s*(.+)$/))||
    (m=t.match(/^(?:店名|所名|公司名|名称|改名为|改名叫|叫做|名叫|名字就叫|叫)(.+)$/))){
   const name=bare(m[1])
   if(!name||/叫我|改成|主色|颜色|改为|换成|一下|怎么|需要|请|设为/.test(name)||/^叫/.test(t)&&!result.industry&&!pending&&!/(店|所|餐厅|中心|工作室|坊|公司|铺)$/.test(name))return null
   result.name=name;continue
  }
  const shade=t.match(/#[a-f0-9]{6}\b/i)?.[0]?.toLowerCase()||colors[aliases.find(([,r])=>r.test(t))?.[0]]
  if(shade&&/^(?:(?:将|工作台|页面|主题|主题色|主色调|主色|界面|的|颜色|色调|配色|风格|按钮|换|改|设置|设|成|为|用|调|到|以|选|是|要|深|浅|那就|就|[:：]|\s)*)(?:[#a-f0-9]{7}|[蓝绿棕红橙紫黑灰色陶酒赤森海藏深墨青天军湖靛金炭玫土咖啡林]{1,6})(?:色|系|调|一点|为主色)?$/i.test(t)){
   result.accent=shade;continue
  }
  if(/^(?:(?:界面|工作台|页面|的|字|体|号|调|放|改成|换成|设为|用|设置成|再|看不清|让|显示|大字模式|恢复|到|变|更|想要|开|启)*)(?:大一点|大点|放大|大一号|大一档|调大|大号|大字|大字模式|小一点|小点|小一号|小一档|缩小|调小|标准|默认|正常|特大|大些|小些)$/.test(t)&&/字体|字号|字|一号|调大|调小|特大|大一点|小一点|大点|小点/.test(t)){
   result.size=/特大/.test(t)?'特大':/标准|默认|正常/.test(t)?'标准':/小|缩小/.test(t)?current.size==='特大'?'大号':'标准':current.size==='大号'&&/大一点|大点|大一/.test(t)?'特大':'大号'
   continue
  }
  if(/^(?:(?:回答|说话|说|回复|输出|内容|结果|语气|风格|用|写|要|请|改成|换成|尽量|都|更|点|一些|的|给我|就|只|直接)*)(?:简短|简洁|简单|精简|详细|具体|简明|短|讲重点|说重点|给结论|精炼)(?:模式|一些|一点|点|些|点儿|一点儿|就行|为主)?$/.test(t)){
   result.style=/详细|具体/.test(t)?'详细':'简洁';continue
  }
  if(/(?:启动|默认打开|打开时|首页|一进来|启动页|打开先)/.test(t)&&/对话|聊天|助手|工作台|今天|业务/.test(t)){
   result.home=/对话|助手|聊天/.test(t)?'对话':'工作台';continue
  }
  if((m=t.match(/^(?:改成|改为|换成|那就叫|换个名字叫)(.{1,40})$/))&&Object.keys(previous).length===1&&previous.name){result.name=bare(m[1]);continue}
  if(pending==='name'&&parts.length===1&&t.length<=40&&!/(查询|帮|看|发给|我想|什么|回答|查看|取消|不要|开|用)/.test(t)){result.name=bare(t);continue}
  return null
 }
 return Object.keys(result).length?result:null
}
