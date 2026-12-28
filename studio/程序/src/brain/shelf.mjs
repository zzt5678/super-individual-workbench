// Every request carries the description of every tool the model has, at every step again. With all 33 of them that was
// 15,600 tokens before the first word of the conversation. What most questions never need therefore stays on a shelf: the
// model reads one line about it and takes it down when it wants it (more_tools), and mostly it is down already, because the
// words of the conversation or what was used in it say so. What is down stays down for the whole conversation: the beginning
// of the request remains the same, and the vendor reads it from its cache.
// This only decides what is described. A tool that is called without having been taken down runs all the same.
export const MORE='more_tools'
export const SHELF=[
 {id:'文档',names:['write_document','edit_file'],say:'写文档、合同、报价说明、清单，做表格、幻灯片、PDF；在他发来的 Excel、Word 上直接改',
  when:/文档|文件|报价|报个价|预算|决算|合同|协议|方案|提案|清单|明细|通知|公告|周报|月报|日报|简报|报告|报表|总结|说明|纪要|表格|(?:做|建|出|列|写|拉|填|改|发)[^，。；\n]{0,8}(?:表|单|稿|函|信|图|册)|导出|打印|模板|幻灯|演示|手册|标书|排版|下载|起草|草拟|整理(?:成|一[份张版])|写(?:一[份个篇张]|个|份|篇|好|成)|pdf|word|excel|ppt|xlsx?|docx?|pptx?|csv|markdown/i},
 {id:'电脑',names:['workshop','run_command','work_files'],say:'在这台电脑上动手：装软件、部署开源项目、跑脚本、做一个能用的网页或小工具、让它一直开着',
  when:/电脑|软件|程序|安装|装(?:一[个套下]|上|好|个)|部署|搭(?:一个|个|建|起)|开源|github|gitlab|docker|仓库地址|脚本|代码|命令|运行环境|网站|网页|页面|系统|小工具|大屏|看板|登记页|小程序|接口|\bapi\b|数据库|服务器|启动|重启|端口|域名|本地跑|跑(?:一下|起来|通)|爬|抓取|自动化|模型|报错|https?:\/\/(?:www\.)?git/i},
 {id:'设备',names:['device'],say:'管老板别的设备：云服务器、门店电脑、NAS，看状况、装东西、传文件',
  when:/服务器|主机|\bnas\b|群晖|威联通|\bssh\b|远程|云上|阿里云|腾讯云|华为云|机房|另一台|别的(?:电脑|设备)|那台|门店(?:的)?电脑|磁盘|硬盘|容器|\b\d{1,3}(?:\.\d{1,3}){3}\b/i},
 {id:'定时',names:['routine'],say:'到时候自动做一件事，或者盯着网页、台账、文件夹，有变化才动手',
  when:/每(?:天|日|晚|早|周|星期|礼拜|月|季|年|隔|小时|半|个?工作日|[\d一二两三四五六七八九十]+\s*(?:天|周|个?月|小时|分钟))|定时|定期|自动|到时候|到点|盯|监[控测]|留意着?|(?:小时|分钟)[后以]|一有|有(?:变化|更新|新的)|简报|停掉|别再(?:发|提醒)/},
 {id:'建台账',names:['save_ledger'],say:'新建一本台账，给台账加列、改列',
  when:/台账|账本|登记|加[^，。；\n]{0,6}列|改[^，。；\n]{0,6}列|列名|字段|建[^，。；\n]{0,8}(?:表|账|库|档)|长期(?:记|跟)|一直记|管起来|记起来/},
 {id:'存做法',names:['save_skill'],say:'把一套以后还要照着做的办法存下来，或者改、停用已有的做法、装老板发来的技能包',
  when:/以后(?:都|就|也|再|遇到|碰到)|都这么|照(?:这|着|此|老)|做法|办法|流程|步骤|套路|技能|经验|规范|标准|固定|sop|模板|存(?:成|下|起)|沉淀|下次(?:也|还|就|再)/i}
]
const LINES=SHELF.map(g=>g.id+'：'+g.say).join('\n')
const DEF={type:'function',function:{name:MORE,description:'下面这几类工具没有摆出来，要用就先拿来，一次可以拿几类。拿来以后直接调用，不用再拿第二次。\n'+LINES+'\n例：{"which":["文档"]}',parameters:{type:'object',properties:{which:{type:'array',items:{type:'string',enum:SHELF.map(g=>g.id)}}},required:['which']}}}
const names=new Map(SHELF.flatMap(g=>g.names.map(n=>[n,g.id])))
// defs: everything this assistant may use. texts: what the boss said in this conversation. used: names of tools called in it.
// whole: a 岗位助手 with a list of its own has exactly that list.
export function shelfOf({defs,texts=[],used=[],files=false,whole=false}){
 const has=g=>g.names.some(n=>defs.some(d=>d.function.name===n)),mine=SHELF.filter(has),down=new Set()
 const read=t=>{const v=String(t||'').slice(0,40000);for(const g of mine)if(!down.has(g.id)&&g.when.test(v))down.add(g.id)}
 const saw=name=>{if(names.has(name))down.add(names.get(name))}
 texts.forEach(read);used.forEach(saw);if(files)down.add('文档')
 let made=null,of=-1
 const tools=()=>{
  if(whole||!mine.length)return defs
  if(of!==down.size){of=down.size;made=[...defs.filter(d=>!names.has(d.function.name)),...(mine.length?[DEF]:[]),...mine.filter(g=>down.has(g.id)).flatMap(g=>defs.filter(d=>g.names.includes(d.function.name)))]}
  return made
 }
 // The answer to more_tools; null for every other call.
 const take=c=>{
  if(c.name!==MORE)return null
  const want=[].concat(c.args?.which??[]).map(x=>String(x).trim()),got=mine.filter(g=>want.some(w=>w===g.id||g.names.includes(w)));got.forEach(g=>down.add(g.id))
  return got.length?{content:'拿来了，现在直接调用：'+got.flatMap(g=>g.names).join('、'),ok:true,receipts:0}:{content:'没有这一类。能拿的有：'+mine.map(g=>g.id).join('、'),ok:false,receipts:0}
 }
 return {tools,take,saw,read,down}
}
// What earlier turns called: read from the stored messages, more_tools with what it brought.
export const calledIn=messages=>messages.flatMap(m=>(m.tool_calls||[]).flatMap(c=>{const n=c.function?.name;if(n!==MORE)return [n];try{return [].concat(JSON.parse(c.function.arguments).which??[]).flatMap(w=>SHELF.find(g=>g.id===w)?.names||[])}catch{return []}}))
