// Industry packs (docs/brain.md §8): what a trade knows, as plain data. A pack holds ledgers, assistant roles, lessons,
// methods and the words of the trade. It is installed through one undoable command and never touches records.
//
// The other half is harvest: what one company worked out goes back into a pack for the next one. That text comes from
// a real business, so everything here leans to the careful side: names, numbers, places and dates are taken out, what
// still looks personal is marked and left out by default, and the entries of the ledgers are never opened at all.
import {readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash,randomBytes} from 'node:crypto'
import {change,emptyState,today} from '../domain.mjs'
import {Company} from '../company.mjs'
import {Practice} from '../practice.mjs'
import {IndustryLessons} from '../starter.mjs'
import {fail} from '../http.mjs'
import {describe,readWhen} from './routines.mjs'
export const FORMAT='studio.pack/1',BASE='base'
export const LIMITS={bytes:400*1024,imported:20,persona:1200,ledgers:12,agents:10,lessons:80,playbooks:30,routines:12,starters:12,evals:40,questions:12}
const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const arr=v=>Array.isArray(v)?v:[]
const own=(o,k)=>obj(o)&&Object.prototype.hasOwnProperty.call(o,k)?o[k]:undefined
// Two names are the same when only width, case or spaces differ (the rule company.mjs uses).
const same=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'')
const bare=v=>String(v??'').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu,'')
const cut=(v,n)=>{const t=[...String(v??'')];return t.length>n?t.slice(0,n-1).join('')+'…':t.join('')}
const hash=(v,n=8)=>createHash('sha256').update(String(v)).digest('hex').slice(0,n)
const slugOk=v=>typeof v==='string'&&v.length<=40&&/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(v)
const uniq=list=>[...new Set(list)]
// Invisible characters can hide a name from every check below, so they go first.
const tidy=v=>String(v??'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'')
// ---------- reading a pack: only known keys, always the same shape ----------
const line=v=>typeof v==='string'?tidy(v).replace(/\s+/g,' ').trim():''
const para=v=>typeof v==='string'?tidy(v).trim():''
const lines=v=>arr(v).map(line).filter(Boolean)
const idOf=x=>line(own(x,'slug'))||line(own(x,'id'))
function fieldOf(x){
 const f={key:line(own(x,'key')),name:line(own(x,'name')),type:line(own(x,'type'))||'text'}
 if(f.type==='select')f.options=uniq(lines(own(x,'options')))
 if(own(x,'remind')!==undefined&&own(x,'remind')!=='')f.remind=own(x,'remind')
 if(own(x,'required')===true)f.required=true
 return f
}
// An unknown key is dropped here, so a file from elsewhere cannot carry anything the program does not expect.
export function readPack(raw){
 const p=obj(raw)?raw:{},v=own(p,'vocab'),vocab={}
 for(const k of ['project','library','staff'])if(line(own(v,k)))vocab[k]=line(own(v,k))
 if(lines(own(v,'phases')).length)vocab.phases=lines(own(v,'phases'))
 const each=(k,fn)=>arr(own(p,k)).filter(obj).map(fn)
 return {format:line(own(p,'format')),id:line(own(p,'id')),name:line(own(p,'name')),rev:own(p,'rev'),industries:uniq(lines(own(p,'industries'))),about:line(own(p,'about')),vocab,persona:para(own(p,'persona')),profileQuestions:lines(own(p,'profileQuestions')),
  ledgers:each('ledgers',x=>({slug:idOf(x),name:line(own(x,'name')),icon:line(own(x,'icon')),about:line(own(x,'about')),fields:arr(own(x,'fields')).map(fieldOf),...(obj(own(x,'done'))?{done:{field:line(own(x.done,'field')),values:arr(own(x.done,'values')).filter(y=>['string','boolean'].includes(typeof y))}}:{}),...(line(own(x,'from'))?{from:line(own(x,'from'))}:{})})),
  agents:each('agents',x=>({id:idOf(x),name:line(own(x,'name')),role:line(own(x,'role')),brief:para(own(x,'brief')),...(lines(own(x,'skills')).length?{skills:lines(own(x,'skills'))}:{}),...(lines(own(x,'tools')).length?{tools:lines(own(x,'tools'))}:{})})),
  routines:each('routines',x=>({name:line(own(x,'name')),when:own(x,'when'),prompt:para(own(x,'prompt'))})),
  lessons:each('lessons',x=>({id:idOf(x),rev:own(x,'rev')??1,kind:line(own(x,'kind')),title:line(own(x,'title')),text:para(own(x,'text')),when:line(own(x,'when')),do:lines(own(x,'do')),dont:lines(own(x,'dont')),checklist:lines(own(x,'checklist')),tags:lines(own(x,'tags')),...(line(own(x,'from'))?{from:line(own(x,'from'))}:{})})),
  playbooks:each('playbooks',x=>({id:idOf(x),name:line(own(x,'name')),when:line(own(x,'when')),steps:para(own(x,'steps'))})),
  starters:each('starters',x=>({label:line(own(x,'label')),ask:line(own(x,'ask'))})),
  evals:each('evals',x=>({ask:line(own(x,'ask')),expect:lines(own(x,'expect'))}))}
}
// Everything wrong with a pack, in words the person who made it can act on. [] means it can be installed.
export function validate(raw){
 const out=[],bad=t=>{if(out.length<40)out.push(t)}
 if(!obj(raw))return ['这不是行业包，内容格式不对']
 let size=0;try{size=Buffer.byteLength(JSON.stringify(raw)??'')}catch{return ['这不是行业包，内容格式不对']}
 if(size>LIMITS.bytes)return ['行业包太大了，最多 '+LIMITS.bytes/1024+' KB']
 if(own(raw,'format')!==FORMAT)return ['这不是行业包，开头缺少「'+FORMAT+'」']
 const p=readPack(raw)
 if(!slugOk(p.id))bad('标识只能用小写英文字母、数字和连字符，最多 40 个字')
 if(!p.name||p.name.length>30)bad('名称要写，最多 30 个字')
 if(!Number.isInteger(p.rev)||p.rev<1||p.rev>99999999)bad('版本要写成正整数')
 if(p.about.length>300)bad('介绍最多 300 个字')
 if(p.persona.length>LIMITS.persona)bad('行业介绍最多 '+LIMITS.persona+' 个字，现在 '+p.persona.length+' 个字')
 if(p.industries.length>80||p.industries.some(x=>x.length>20))bad('行业关键词最多 80 个，每个 20 字以内')
 for(const [k,v] of Object.entries(p.vocab))if(arr(v).some(x=>x.length>14)||arr(v).length>20||typeof v==='string'&&v.length>14)bad('称呼「'+cut(k,10)+'」太长了，14 个字以内')
 if(p.vocab.phases)try{Company.shapePhases(p.vocab.phases)}catch(e){bad(e.message)}
 const many=(k,label,max)=>{
  const list=own(raw,k)
  if(list!==undefined&&(!Array.isArray(list)||list.length!==p[k].length))bad(label+'的写法不对')
  if(p[k].length>max)bad(label+'最多 '+max+' 个，现在有 '+p[k].length+' 个')
 }
 for(const [k,l,n] of [['profileQuestions','了解公司的问题',LIMITS.questions],['ledgers','台账',LIMITS.ledgers],['agents','岗位助手',LIMITS.agents],['routines','定时任务',LIMITS.routines],['lessons','经验',LIMITS.lessons],['playbooks','做法',LIMITS.playbooks],['starters','开场的问题',LIMITS.starters],['evals','检验题',LIMITS.evals]])many(k,l,n)
 if(p.profileQuestions.some(x=>x.length>120))bad('了解公司的问题每条 120 字以内')
 const ids=(list,label)=>{const seen=new Set();for(const x of list){const id=x.slug??x.id,called='「'+cut(x.name||x.title||id||'没有名字',20)+'」';if(!slugOk(id))bad(label+called+'的标识不对，用小写英文字母、数字和连字符');else if(seen.has(id))bad(label+called+'的标识「'+id+'」用了两次');seen.add(id)}}
 ids(p.ledgers,'台账');ids(p.agents,'岗位助手');ids(p.lessons,'经验');ids(p.playbooks,'做法')
 const named=(list,label)=>{const seen=new Set();for(const x of list){const k=same(x.name);if(k&&seen.has(k))bad(label+'「'+cut(x.name,20)+'」写了两次');seen.add(k)}}
 named(p.ledgers,'台账');named(p.agents,'岗位助手');named(p.routines,'定时任务');named(p.playbooks,'做法')
 for(const x of p.playbooks){
  if(!x.name||x.name.length>40)bad('做法「'+cut(x.name||x.id,20)+'」的名称要写，最多 40 个字')
  if(!x.when||x.when.length>200)bad('做法「'+cut(x.name,20)+'」要写什么时候用，最多 200 个字')
  if(!x.steps||x.steps.length>6000)bad('做法「'+cut(x.name,20)+'」要写步骤，最多 6000 个字')
 }
 for(const x of p.routines){
  if(!x.name||x.name.length>40)bad('定时任务「'+cut(x.name,20)+'」的名称要写，最多 40 个字')
  if(!x.prompt||x.prompt.length>2000)bad('定时任务「'+cut(x.name,20)+'」要写做什么，最多 2000 个字')
  try{readWhen(x.when)}catch(e){bad('定时任务「'+cut(x.name,20)+'」：'+e.message)}
 }
 for(const x of p.starters)if(!x.label||x.label.length>16||!x.ask||x.ask.length>200)bad('开场的问题「'+cut(x.label||x.ask,20)+'」要写短标题（16 字以内）和问法（200 字以内）')
 for(const x of p.evals)if(!x.ask||x.ask.length>300||!x.expect.length||x.expect.some(e=>e.length>200))bad('检验题「'+cut(x.ask,20)+'」要写问法和期望的结果')
 for(const x of p.lessons)if(!x.text||x.text.length>600)bad('经验「'+cut(x.title||x.id,20)+'」要写一句话说明，最多 600 个字')
 // The rules for columns, roles and lessons live in the modules that store them. Installing into an empty company is
 // the honest check: whatever passes here also installs for a customer.
 if(!out.length&&(p.ledgers.length||p.agents.length||p.lessons.length)){
  const one=(what,part)=>{try{change(emptyState(),{type:'c-pack',pack:{id:p.id,rev:p.rev,name:p.name},...part},'2026-01-05','check')}catch(e){bad(/^行业包里的/.test(e.message)?e.message:what+'：'+e.message)}}
  for(const x of p.ledgers){one('台账「'+cut(x.name,20)+'」',{ledgers:[x]});if(uniq(x.fields.map(f=>f.key)).length!==x.fields.length||x.fields.some(f=>!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(f.key)))bad('台账「'+cut(x.name,20)+'」每一列都要有不重复的英文标识')}
  for(const x of p.agents)one('岗位助手「'+cut(x.name,20)+'」',{agents:[x]})
  for(const x of p.lessons)one('经验「'+cut(x.title,20)+'」',{lessons:[x]})
 }
 return out
}
// ---------- taking a company's own details out of a text ----------
// Business language, taken from the shipped packs themselves plus everyday words that begin like a surname. A pair of
// characters found here is an ordinary word; a name almost never is one.
const EVERYDAY='高兴高手高中高铁高速高档高低高级高价高温高压高层高峰高端 马路马虎马上 方便方向方面方块方案方法方式方形方圆 金属金牌金额金融金色 黄豆黄瓜黄油黄金黄色 白酒白糖白板白班白天白色 石头石膏石材石油 江湖江边 温馨温水温度 熊猫 牛肉牛奶牛排牛仔牛腩牛油 羊肉 龙头龙虾 毛巾毛坯毛料毛重毛利毛病毛笔 余款余地余量余额余下 任意任性任由任务任何任职 曾经曾有 程度程序 成本成品成交成功 许诺许久许多许可 谢绝谢谢 梁柱 雷雨雷同 钟点钟头 夏天夏装夏季 冬季冬天 康复 史上 万能万一万元 顾客顾虑顾问顾及 严重严格严禁 童装童鞋 文件文字文具文案 纪要纪录 段落段位段时 范围范本 陶瓷陶土 蓝色蓝牙 苗头苗条 章程 左右 符合符号 常见常规常用常客 江浙 叶菜叶子 季节季度季末 时间时候时段 周末周转周期周边周围周一周二周三周四周五周六周日 宋体 唐装 汤底汤料汤汁汤锅 花费花钱花时 单价单子单独单位单据 强调 平时平均平台平米 安全安排安装 全部全店全家 明细明天明白明确 解决解释 应该应收应付 计划计算计件 管理 查看查清 关门关火关店 于是 由于 对方 双方 地方 官网 办公室 办公桌 仓库 搬迁 改造 翻新 装修 新店 分店 开业 年会 年度 供货 供应 采购 销售 培训 招聘 活动 方案 设计 施工 报价 合同 项目 门店 店面 门头 样板间 样板房 展厅 春节 中秋 端午 国庆 元旦 礼盒 礼品 订单 客户 老客 新客 会员 员工 同事 师傅 老板 经理 店长 主管 会计 财务 出纳 司机 仓管 厨师 前厅 后厨 前台 客服 业务 业务员 供应商 厂家 厂商 房东 物业 业主 甲方 乙方 平台 快递 物流 小程序 小数点 小时候 老周期 小金额 小方桌 小龙虾 小白菜 小黄鱼 小毛病 小万 大小 尽快 尽量 房间 房租 房子 店铺 库存 商品 产品 品牌 品类 服务 质量 数量 价格 价钱 进口 出口 本地 外地 国内 国外 线上 线下 超市 菜市场 夜市 早市 晚市 午市 城市 上市 股市 楼市 花市 门市 集市 小区 老小区 新小区 高档小区 写字楼 商场 广场 花园 公园 大厦 大楼 公寓 村里 镇上 路上 街上 费工 费时 费力 任课 代课 陈列 陈皮 陈旧 陈醋 闭店 王子 李子 杨梅 黄鱼 巡店 看店 守店 到店 进店 离店 整店 每店 各店 单店 本店 小店 大店 老店 开店 换店 哪家 戴手套 戴口罩 戴帽 周排 渠道 官方 半路 线路 水路 电路 网路 道路 公路 思路 套路 一路 同路 顺路'
const CITY='北京 上海 天津 重庆 广州 深圳 杭州 南京 苏州 无锡 常州 宁波 温州 嘉兴 绍兴 金华 义乌 台州 合肥 福州 厦门 泉州 南昌 济南 青岛 烟台 潍坊 临沂 郑州 洛阳 武汉 宜昌 襄阳 长沙 株洲 佛山 东莞 中山 珠海 惠州 汕头 南宁 桂林 柳州 海口 三亚 成都 绵阳 贵阳 遵义 昆明 大理 拉萨 西安 咸阳 兰州 西宁 银川 乌鲁木齐 石家庄 唐山 保定 太原 大同 呼和浩特 包头 沈阳 大连 长春 吉林 哈尔滨 大庆 徐州 南通 扬州 香港 澳门 台北'.split(' ')
const PROVINCE='河北 山西 辽宁 吉林 黑龙江 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 海南 四川 贵州 云南 陕西 甘肃 青海 内蒙古 广西 西藏 宁夏 新疆'.split(' ')
const SURNAMES='王李张刘陈杨赵黄周吴徐孙胡朱高林何郭马罗梁宋郑谢韩唐冯董萧程曹袁邓许傅沈曾彭吕苏卢蒋蔡贾丁魏薛叶阎余潘杜戴夏钟汪田任姜范方石姚谭廖邹熊金陆郝孔白崔康毛邱秦江史顾侯邵孟龙万段雷钱汤尹黎易武乔贺赖龚庞樊兰殷施陶洪翟颜倪严牛温芦俞章鲁葛伍韦申尤毕聂焦柳邢岳梅莫庄辛祝涂祁舒耿牟卜詹苗凌费纪靳盛童欧甄曲阳裴席卫屈鲍覃霍翁隋植甘景薄柏宁柯阮桂闵柴冉辜吉饶刁瞿戚丘古滕晋苑邬臧畅宫苟褚廉简娄符奚穆党燕郎邸冀姬屠连郜晏栾郁蒙喻窦迟宇敖糜鄢卓仇艾蓝巩游翟肖付闫邸代戈'
const COMPOUND='欧阳|司马|上官|诸葛|夏侯|皇甫|尉迟|公孙|慕容|令狐|司徒|端木|南宫'
// Surnames that start many everyday words are only believed right after a word like 「跟」 or 「客户」.
const SHY=new Set([...'高金石白马龙牛毛万江方温叶余任程段雷康史章钱汤阳宁盛景古易席卫连党植畅晋宇简甘纪艾代付费曲武'])
// These four letters in front of a name word make an everyday word (小姐, 表哥), not a nickname.
const NOT_NICK=new Set([...'小大二三四五六七表堂的是位个老空帅师学让找跟给叫请问和与对向把那这位新老每哪同先后女男前本该某有没了在到来去帮替被比像'])
const FUNC=new Set([...'的了是不在有和要会能就都也还说来去给把被跟对这那每没个上下里出到再先后前时候只才又或与从为以及其等做用看算着过得地么吗呢吧啊几两多少'])
const HAN='[\\u4e00-\\u9fa5]',CN='零〇○一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億半几'
const esc=v=>v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const wide=v=>v.replace(/[０-９Ａ-Ｚａ-ｚ＠．－＋]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0))
// Marks are single private-use characters while the passes run, so no pass can mistake a replacement for source text.
const MARK={staff:['\ue001','员工'],out:['\ue002','对方'],project:['\ue003','某项目'],org:['\ue004','某公司'],firm:['\ue005','本公司'],place:['\ue006','某地'],money:['\ue007',' X 元'],date:['\ue008','某天'],number:['\ue009','某号码'],link:['\ue00a','某链接'],group:['\ue00b','某群'],boss:['\ue00c','老板'],year:['\ue00d','某年']}
const isMark=/[\ue001-\ue00d]/g
export function createWords(texts=[]){
 const pairs=new Set(),latin=new Set('Excel Word PDF WiFi Wifi APP App Office Windows Mac Android iPhone iPad USB LED LOGO Logo OK SKU GMV KPI VIP SPA BOM ERP POS CAD MVP PMF POC TS FOB CIF AI SaaS IT HR ID ABC Markdown CSV Photoshop Blender Chrome'.split(' ').map(x=>x.toLowerCase()))
 const feed=t=>{for(const run of String(t).match(/[\u4e00-\u9fa5]+/g)||[])for(let i=0;i<run.length-1;i++)pairs.add(run.slice(i,i+2));for(const w of String(t).match(/[A-Za-z]+/g)||[])latin.add(w.toLowerCase())}
 feed(EVERYDAY);for(const t of texts)feed(t)
 const plain=w=>{for(let i=0;i<w.length-1;i++)if(!pairs.has(w.slice(i,i+2)))return false;return true}
 // Made of everyday words put together, even when the pair across the seam is new: 门店 + 装修.
 const covered=w=>[...w].every((_,i)=>i>0&&pairs.has(w.slice(i-1,i+1))||i<w.length-1&&pairs.has(w.slice(i,i+2)))
 // What is left of a phrase once its everyday words are gone: 「禾香楼年度供货」 → 「禾香楼」.
 const rare=phrase=>{
  const out=[]
  for(const run of String(phrase).match(/[\u4e00-\u9fa5]+/g)||[]){
   let keep=''
   for(let i=0;i<run.length;){
    if(i<run.length-1&&pairs.has(run.slice(i,i+2))){let j=i+2;while(j<run.length&&pairs.has(run.slice(j-1,j+1)))j++;if(keep.length>1)out.push(keep);keep='';i=j}
    else keep+=run[i++]
   }
   if(keep.length>1)out.push(keep)
  }
  return out
 }
 return {plain,covered,rare,latin}
}
// Everybody and everything this company has a name for, except what stands in ledger entries: those are not read.
export function knownNames(s,{firm='',address=''}={}){
 const out=[],put=(name,as)=>{const t=line(name);if(t.length>1&&t.length<=80)out.push({name:t,as})}
 for(const p of arr(s.people)){put(p.name,'staff');put(p.nick,'staff');for(const a of arr(p.aliases))put(a,'staff');const ref=line(p.accountRef).split('/').pop();if(ref&&ref.length>3)put(ref,'number')}
 for(const a of arr(s.selfAliases))put(a,'boss')
 if(address&&!/^(?:老板|掌柜|店长|经理|老大)$/.test(address))put(address,'boss')
 for(const p of arr(s.projects)){put(p.name,'project');put(p.client,'out')}
 for(const m of arr(s.memory))if(m?.contact){put(m.contact.name,'out');for(const a of arr(m.contact.aliases))put(a,'out')}
 for(const w of arr(s.dispatch?.work))put(w?.wait?.who,'out')
 for(const x of arr(s.inbox)){put(x?.speaker,'out');for(const k of ['who','name','client','owner'])if(typeof x?.payload?.[k]==='string')put(x.payload[k],k==='name'&&x.kind==='project'?'project':'out')}
 for(const e of arr(s.company?.events)){for(const w of arr(e?.who))put(w,'out');put(e?.place,'place')}
 put(firm,'firm');put(s.company?.profile?.address,'place')
 for(const p of arr(s.people))for(const g of arr(p.groups))put(g,'group')
 // Words the program itself puts in these places are nobody's name.
 const nobody=new Set(['老板','员工','我','自己','客户','供应商','房东','self','outside','同事','业主','物业','待定'])
 return out.filter(x=>!nobody.has(x.name))
}
const TITLES='总(?![共数价额部量店结体账])|老板|经理|师傅|姐|哥|叔|姨|嫂|老师|女士|先生|小姐|太太|医生|大夫|主任|店长|会计|队长|科长|厂长|处长|院长|校长|局长|董事长|董(?!事)|教练|教授|律师|主管|工(?![人作程资厂时序具艺地期装伤种价单头友商况件业厨])'
// Units that make a number a count or a time, not an amount of money.
const COUNT='(?!\\s*(?:%|％|‰|折|成(?![本交品])|倍|天|日|号|月|年|周|个|次|人|件|单|位|桌|张|份|道|台|瓶|箱|斤|公斤|克|吨|升|米|平|公里|度|分钟|小时|点|分|秒|页|条|字|只|套|组|步|种|样|项|家|间|层|楼|岁|届|期|轮|遍|排|盒|袋|双|辆|头|块[地板砖布肉面牌区儿]))'
const PER='(?:平方米|平米|平方|平|斤|公斤|位|桌|人|件|份|单|小时|天|次|箱|盒|瓶|间|套|台|晚|节课|课时)'
const BEFORE_MONEY='(?:提成|底薪|工资|薪水|奖金|押金|定金|订金|尾款|货款|首付|房租|租金|会费|学费|运费|手工费|费用|预算|报价|单价|总价|成本|价格|均价|售价|卖价|进价|利润|流水|营业额|便宜|优惠|让利|罚款|罚|赔|垫|收|付|欠|押|扣|补|涨|降|减|满|送|花|卖|报|价|共|合计|总共|超过|不到|低于|高于)(?:了|他|她|您|是|到|至|约|大概|要|为|的|对方|客户|每人|每单|多|少)?\\s*'
// → {wash(text) → {text,marks,warns}, known}. `words` decides what is everyday language.
export function createWasher({names=[],words=createWords()}={}){
 const full=new Map(),soft=new Set()   // name → kind; soft = also an everyday word, so it is reported instead of removed
 // 「李 娜」 in the staff list is the same person as 「李娜」 in a sentence.
 const joined=v=>wide(line(v)).replace(/(?<=[\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g,'')
 const add=(name,as)=>{
  const t=wide(line(name));if(t.length<2)return
  // 「门店装修」 as a project or 「高峰」 as a colleague cannot be told from the ordinary word: left standing and reported.
  if(/^[\u4e00-\u9fa5]+$/.test(t)){
   const usual=words.plain(t),place=as==='project'||as==='place'
   if(usual&&as==='group')return
   if(usual&&t.length<4||place&&words.covered(t)){soft.add(t);return}
  }
  if(!full.has(t))full.set(t,as)
 }
 for(const {name,as} of names){
  add(name,as)
  const t=(as==='staff'||as==='out'||as==='boss'?joined:v=>wide(line(v)))(name),person=as==='staff'||as==='out'||as==='boss'
  add(t,as)
  const m=person&&new RegExp('^('+COMPOUND+'|['+SURNAMES+'])([\\u4e00-\\u9fa5]{1,2})$').exec(t)
  if(m){
   // How people are really called: 建国、老张、小张、张总、国哥 …
   const [,sur,given]=m,last=given.at(-1)
   for(const x of ['老','小','阿','大'])add(x+sur,as)
   // 「赵总」「马老板」 are a surname and a title, there is no given name to play with.
   if(/^(?:总|哥|姐|叔|姨|嫂|工|董|老板|经理|师傅|老师|女士|先生|小姐|太太|医生|主任|店长|会计|阿姨|大姐|大哥)$/.test(given))continue
   if(given.length===2)add(given,as)
   for(const x of ['小','阿'])add(x+last,as)
   for(const x of ['姐','哥','总','叔','姨'])add(last+x,as)
   if(!FUNC.has(last))add(last+last,as)
  }else if(!person||t.length>3){
   // A longer name is mostly quoted in part: 「福满楼（老街店）」, 「蓝湾 3 栋 王先生」. Only the unusual part counts.
   for(const part of t.split(/[\s·\-—_/|（）()【】\[\]「」,，、.:：#\d]+/))if(part.length>1&&part!==t){if(/^[\u4e00-\u9fa5]+$/.test(part)&&words.plain(part))continue;add(part,as)}
   for(const part of words.rare(t))if(part!==t)add(part,as)
  }
 }
 const list=[...full.keys()].sort((a,b)=>b.length-a.length)
 // Spaces and dots inside a name do not hide it: 「张 建 国」.
 const spread=n=>/[A-Za-z0-9]/.test(n)?'(?<![A-Za-z0-9])'+esc(n).replace(/\s+/g,'[\\s·._-]*')+'(?![A-Za-z0-9])':[...n].map(esc).join('[\\s·•.\\-_]*')
 const nameRe=list.length?new RegExp(list.map(n=>'('+spread(n)+')').join('|'),'gi'):null
 // Walks back from a word like 「有限公司」 or 「小区」 to where the proper name starts. Everyday words are not a name.
 const edge=/[^\u4e00-\u9fa5]|[的了和跟给在到去从由是与或把被让找问对向有为每个家这那某等及上下往帮替请叫约]/
 function stem(text,end){
  let i=end;while(i>0&&end-i<12&&!edge.test(text[i-1]))i--
  while(end-i>1&&words.plain(text.slice(i,i+2)))i+=end-i>2&&words.plain(text.slice(i+1,i+3))?1:2
  return end-i>=1&&i<end?i:-1
 }
 function named(text,re,mark,{one=false}={}){
  let out='',from=0
  for(const m of text.matchAll(re)){
   if(m.index<from)continue
   const i=stem(text,m.index)
   if(i<from||i<0||m.index-i<(one?1:2))continue
   out+=text.slice(from,i)+mark;from=m.index+m[0].length
  }
  return out+text.slice(from)
 }
 // Every run is bounded: open-ended ones next to each other take minutes on a text like 「百万百万…」.
 const NUM='(?:\\d[\\d,，]{0,14}(?:\\.\\d+)?|['+CN+']{1,10})',RANGE='(?:'+NUM+'\\s*[-~—–到至]\\s*)?'
 const rules=[
  [/[\w.+-]+\s*@\s*[\w-]+(?:\s*\.\s*[\w-]+)+/g,'number'],
  [/(?:https?:\/\/|www\.)[^\s\u4e00-\u9fa5，。；、）」]+/gi,'link'],
  [/(?:微信|薇信|v信|wx|vx|qq|旺旺|支付宝|抖音号|小红书号|账号|帐号|订单号|单号|证号|卡号|编号|尾号|后四位|房号|门牌号?|工号|密码|手机号?|电话)\s*(?:号|是|为|：|:)*\s*[A-Za-z0-9][A-Za-z0-9_\-]{3,}(?:[ -]+\d{2,})*/gi,'number'],
  [/@[\p{L}\p{N}_-]{2,20}/gu,'out'],
  [/(?<!\d)\d{6}(?:[\s-]*\d){11}[\s-]*[\dXx](?![\dA-Za-z])/g,'number'],
  [/(?:\+?\s*86[\s-]*)?(?<!\d)1[\s\-·.]*[3-9](?:[\s\-·.()（）]*\d){9}(?!\d)/g,'number'],
  [/(?<!\d)(?:\(?0\d{2,3}\)?[\s-]*\d{3,4}[\s-]*\d{4}|400[\s-]*\d{3,4}[\s-]*\d{3,4})(?!\d)/g,'number'],
  [/[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-HJ-NP-Z][\s·•-]*[A-HJ-NP-Z0-9]{4,5}[A-HJ-NP-Z0-9挂学警港澳](?![A-Za-z0-9])/gi,'number'],
  [/(?:[零〇○一二三四五六七八九幺壹贰叁肆伍陆柒捌玖]|\d)(?:[\s\-·.]*[零〇○一二三四五六七八九幺壹贰叁肆伍陆柒捌玖]){6,}/g,'number'],
  // Dates with a day in them. 「每月15号」 is a rule, not a date, and stays.
  [/(?:19|20)\d{2}\s*[年\-/.]\s*\d{1,2}\s*(?:月|[-/.])\s*\d{1,2}\s*[日号]?/g,'date'],
  [/(?:19|20)\d{2}\s*年\s*\d{1,2}\s*月(?:份)?|(?:19|20)\d{2}\s*[-/.]\s*(?:0?[1-9]|1[0-2])(?!\d)/g,'year'],
  [/(?:19|20)\d{2}\s*年|[一二][〇零○一二三四五六七八九]{3}年/g,'year'],
  [/(?<!\d)(?:0?[1-9]|1[0-2])\s*月\s*(?:[12]\d|3[01]|0?[1-9])\s*(?:[日号]|(?![\d个次天件人元块%]))/g,'date'],
  [/(?:十[一二]|[正一二三四五六七八九十冬腊])月(?:初|廿)?[一二三四五六七八九十廿]{1,3}(?:[日号]|(?![个次天件人元块]))/g,'date'],
  [/(?<!\d)(?:0?[1-9]|1[0-2])\s*\/\s*(?:1[3-9]|2\d|3[01])(?![\d/])/g,'date'],
  [/(?<!每个?月的?|每个?月[\d一二三十]{1,3}[日号]?[和、,，])(?<![\d.])(?:[12]\d|3[01]|0?[1-9])\s*[日号](?![桌线仓店楼机位柜门库料台炉锅工刀模车房包铺院厅窗钢字色码])/g,'date'],
  [/(?<!每个?月的?|每个?月[\d一二三十]{1,3}[日号]?[和、,，]|[一二三四五六七八九十百千零])(?:二十[一二三四五六七八九]?|三十一?|十[一二三四五六七八九]?|[一二三四五六七八九])[号](?![桌线仓店楼机位柜门库料台炉锅工刀模车房包铺院厅窗钢字色码])/g,'date'],
  // Money: with a sign, with a unit, in Chinese numerals, or right after a word that calls for an amount.
  [new RegExp('[¥￥$€]\\s*'+RANGE+NUM+'\\s*(?:万|千|[kKwW](?![A-Za-z]))?\\s*(?:元|块)?','g'),'money'],
  [new RegExp(RANGE+'(?:\\d[\\d,，]{0,14}(?:\\.\\d+)?\\s*(?:多|来|余)?\\s*(?:万|千|百|亿)?|(?=['+CN+']{0,9}[一二两三四五六七八九十几半壹贰叁肆伍陆柒捌玖拾])['+CN+']{1,10}(?:多|来|余)?(?:万|千|百)?)\\s*(?:元|圆|块(?:钱|[\\d一二三四五六七八九半]'+COUNT+')?(?![地板砖布肉面牌区儿])|美元|美金|港币|欧元|人民币|[毛角]钱?(?![利病坯巾料重落度]))','g'),'money'],
  [new RegExp(RANGE+'(?:\\d[\\d,，]{0,14}(?:\\.\\d+)?\\s*(?:多|来|余)?\\s*(?:[万亿千]|[kKwW](?![A-Za-z]))|(?=[一二两三四五六七八九十几半壹贰叁肆伍陆柒捌玖拾])['+CN+']{0,9}[一二两三四五六七八九十几半百壹贰叁肆伍陆柒捌玖拾佰](?:多|来)?[万亿千仟萬][零一二两三四五六七八九十百半]{0,8})'+COUNT,'g'),'money'],
  [new RegExp('('+BEFORE_MONEY+')'+RANGE+'(?:\\d[\\d,，]{0,14}(?:\\.\\d+)?|(?=[一二两三四五六七八九几])[一二两三四五六七八九几]{0,3}[十百][零一二两三四五六七八九十]{0,4}|十[一二三四五六七八九])(?![\\d.,'+CN+'])'+COUNT,'g'),'money'],
  [new RegExp('(?:\\d[\\d,，]{0,14}\\d(?:\\.\\d+)?\\s*(?=(?:\\/|每|一)\\s*'+PER+')|['+CN+']{0,9}[十百千]['+CN+']{0,9}[一二三四五六七八九](?=一'+PER+'))','g'),'money'],
  [new RegExp('((?:一|每)'+PER+'\\s*)(?:\\d{2,}(?:\\.\\d+)?|(?=[一二两三四五六七八九十])[一二两三四五六七八九十]{0,4}[十百千][零一二两三四五六七八九十百]{0,8})(?![\\d.,'+CN+'])'+COUNT,'g'),'money'],
  // Places: a road with a number, a building, a room.
  [/\d{1,4}\s*(?:栋|幢|座|号楼)\s*(?:[\d一二三四五六七八九十]{1,3}\s*单元)?\s*(?:\d{1,4}\s*(?:室|房|户|号)?)?|(?<!\d)\d{1,3}\s*-\s*\d{1,2}\s*-\s*\d{3,4}(?!\d)|(?<!\d)\d{3,4}\s*(?:室|房(?![租东]))/g,'place'],
  [/[A-Za-z]\s*[座栋幢]\s*\d{2,4}\s*(?:室|房|号)?|[一二三四五六七八九十]{1,3}\s*(?:号楼|栋|幢)(?:\s*[\d一二三四五六七八九十]{1,3}\s*单元)?(?:\s*\d{2,4}\s*(?:室|房|号)?)?/g,'place'],
  [new RegExp(HAN+'?(?<=[栋幢座])[\\d一二三四五六七八九十]{1,3}单元\\d*','g'),'place']
 ]
 const roads=/(?:路|街道|大街|街|大道|巷|弄|村|镇|乡)\s*[\d一二三四五六七八九十百]+\s*号(?:院|楼)?/g
 const regions=/(?:自治州|(?<![超菜夜早晚午城门花集上股楼])市(?![场面价民集值区级])|县(?!城))/g,province=new RegExp('(?:'+PROVINCE.join('|')+')(?:省|(?:壮族|回族|维吾尔)?自治区)','g')
 // What follows a place that was just taken out still belongs to the address: 「…西湖区」「…一百二十八号」.
 const tail=/\ue006(?:\s*(?:[\u4e00-\u9fa5]{2,3}(?:区|县|镇|乡|街道)|[\d零一二三四五六七八九十百]+\s*(?:号楼|号院|号|弄|栋|幢|楼|层|单元\s*\d*)))+/g
 const orgs=/(?:股份有限公司|有限责任公司|有限公司|分公司|集团|商贸|贸易行|贸易公司|商行|经营部|批发部|加工厂|食品厂|家具厂|服装厂|制衣厂|酒楼|大酒店|饭庄|装饰公司|装修公司|科技公司|设计公司|文化公司|物流公司|事务所|幼儿园|小学|中学|支行)/g
 const estates=/(?:小区|花园(?!式)|家园|新村|新城|名苑|花苑|华庭|豪庭|大厦|广场|公寓|别墅|商场|步行街|产业园|工业园|科技园|园区|写字楼)/g
 const softOrgs=/(?:公司|工作室|米业|粮油|食品|物流|建材|服饰|传媒|科技|装饰|酒店|餐厅|饭店|面馆|茶楼|超市|药房|诊所|医院|工厂|银行|物业|店(?![长员铺面里内外主家名庆]))/g
 const titled=new RegExp('(?:'+COMPOUND+'|['+SURNAMES+'])(?:'+HAN+'{1,2}(?=(?:老板|经理|师傅|老师|女士|先生|小姐|太太|医生|主任|店长)))?(?:'+TITLES+')','g')
 const nick=new RegExp('[老小]['+[...SURNAMES].filter(c=>!SHY.has(c)&&!'黄孙苗许'.includes(c)).join('')+'](?![\\u4e00-\\u9fa5]?(?:吃|型|学|组|区|费|票|件|步|炒|菜|鱼|虾|号|板|工))|阿(?![姨里胶拉尔司甘富联])'+HAN,'g')
 const shyNick=new RegExp('(?<![\\u4e00-\\u9fa5](?=[小老]))[老小]['+[...SHY].join('')+']|(?<=[找跟和给叫让问是由])[老小]['+[...SHY].join('')+']','g')
 const called=new RegExp('('+HAN+')(?:姐|哥|嫂)(?![妹弟们])','g')
 const cue='(?:客户|老板|供应商|厂家|厂商|同事|员工|师傅|老师|联系人|业主|房东|顾客|会员|学员|家长|技师|店员|司机|跟着|跟|和|与|给|让|叫|问|由|是|约|对|向|被|替|找|把|像|比如|例如|陪|催|派|转给|交给|答应|认识)'
 const after='(?=$|[\\s\\p{P}\\ue001-\\ue00d]|说|讲|问|要|嫌|觉|认为|那|家|的|来|去|谈|拿|订|下单|签|付|欠|拖|负责|确认|反馈|投诉|介绍|同意|答应|喜欢|不|这|们|在|每|是|和|跟|与|也|都|就|先|再|会|只|送|收|做|管|带|催|对账|验|看|换|退|找|把|给|让|催款|经常|总是|自己|本人|他|她)'
 const fullName=new RegExp('(?=['+[...SURNAMES].filter(c=>!SHY.has(c)).join('')+'])'+HAN+'{3}','g')
 const trust=/(?:客户|老板|供应商|厂家|厂商|同事|员工|师傅|老师|联系人|业主|房东|顾客|会员|学员|家长|技师|店员|司机|跟|找|叫)$/
 const maybe=new RegExp('(^|[\\s\\p{P}]|'+cue+')('+COMPOUND+'|['+SURNAMES+'])('+HAN+'{1,2}?)'+after,'gu')
 function wash(raw){
  let t=wide(tidy(raw)),marks=0;const warns=[],maybeNick=[]
  const put=(re,kind)=>{t=t.replace(re,(m,a)=>(typeof a==='string'&&kind==='money'&&m.startsWith(a)?a:'')+MARK[kind][0])}
  if(nameRe)t=t.replace(nameRe,(...g)=>{const i=g.slice(1,1+list.length).findIndex(x=>x!==undefined);return MARK[full.get(list[i])][0]})
  for(const [re,kind] of rules.slice(0,9))put(re,kind)
  t=named(t,roads,MARK.place[0])
  put(province,'place')
  t=named(t,regions,MARK.place[0]).replace(tail,MARK.place[0])
  t=named(t,orgs,MARK.org[0])
  t=named(t,estates,MARK.place[0]).replace(/[\ue001-\ue006][\u4e00-\u9fa5]{0,4}(?:有限责任公司|股份有限公司|有限公司|分公司|集团)/g,MARK.org[0])
  for(const [re,kind] of rules.slice(9))put(re,kind)
  // What is left of a long number: order numbers, bank cards, codes.
  put(/(?<![A-Za-z0-9])[A-Za-z]{0,6}[-_]?\d(?:[\s\-·.]?\d){6,}[A-Za-z0-9]*/g,'number')
  t=t.replace(titled,(m,...g)=>{
   const at=g.at(-2),str=g.at(-1),next=str[at+m.length]||''
   if(words.plain(m)||at>0&&words.plain(str.slice(at-1,at+1)))return m
   // 「钱总是不够」 is about money, 「王总是老客户」 is about a person.
   return SHY.has(m[0])&&m.endsWith('总')&&/[是要会觉得的之]/.test(next)?m:MARK.out[0]
  })
  t=t.replace(nick,(m,...g)=>{
   const next=g.at(-1)[g.at(-2)+m.length]||''
   if(words.plain(m))return m
   // 「小王子」 or 「老周转账」: cannot be told apart, so it stays and is reported.
   if(next&&words.plain(m[1]+next)){if(!words.plain(m[0]+m[1]+next))maybeNick.push(m);return m}
   return MARK.out[0]
  })
  t=t.replace(called,(m,c)=>NOT_NICK.has(c)?m:MARK.out[0])
  t=t.replace(/([\ue001\ue002\ue00c])\s*(?:老师|师傅|经理|女士|先生|小姐|主任|店长|会计)/g,'$1').replace(/\ue00d\s*\ue008/g,MARK.date[0])
  for(const [mark] of Object.values(MARK))t=t.replace(new RegExp(mark+'(?:[\\s、,，和与及]*'+mark+')+','g'),mark)
  marks=(t.match(isMark)||[]).length
  // ---- what could still be somebody ----
  const odd=[...maybeNick]
  // 老白, 小龙: the surname is also an everyday word, so these are only reported.
  for(const m of t.matchAll(shyNick)){const next=t[m.index+2]||'';if(!(next&&words.plain(m[0][1]+next))&&!(words.plain(m[0])&&next&&/[\u4e00-\u9fa5]/.test(next)&&!/[说讲问要的来去不会在和跟]/.test(next)))odd.push(m[0])}
  for(const w of soft)if(t.includes(w))warns.push('里面有「'+w+'」，和你名单里的一个名字一样')
  for(const m of t.matchAll(maybe)){
   const [,left,sur,given]=m,name=sur+given
   if([...given].some(c=>FUNC.has(c))||words.plain(name)||words.plain(name.slice(0,2))&&name.length<4||left&&words.plain(left.at(-1)+sur)||SHY.has(sur)&&!trust.test(left))continue
   odd.push(name)
  }
  // A surname with two unusual characters is a name wherever it stands: 「昨天孙晓梅又来催」.
  for(const m of t.matchAll(fullName)){
   const name=m[0],prev=t[m.index-1]||'',next=t[m.index+name.length]||''
   if([...name.slice(1)].some(c=>FUNC.has(c))||words.plain(name.slice(0,2))||words.plain(name.slice(1))||prev&&words.plain(prev+name[0])||next&&words.plain(name.at(-1)+next)||odd.some(x=>x.includes(name)||name.includes(x)))continue
   odd.push(name)
  }
  if(odd.length)warns.push('「'+uniq(odd).slice(0,3).join('」「')+'」像是人名')
  for(const m of t.matchAll(softOrgs)){const i=stem(t,m.index),who=i<0?'':t.slice(i,m.index);if(who.length>1&&who.length<6&&!words.plain(who.at(-1)+m[0][0])&&![...who].some(c=>FUNC.has(c))){warns.push('「'+t.slice(i,m.index)+m[0]+'」像是一家店或公司的名字');break}}
  const city=CITY.concat(PROVINCE).find(c=>new RegExp(c+'(?!火锅|拉面|烤鸭|凉皮|炒饭|小面|米粉|菜|风味|口味|特产|辣|青)').test(t));if(city)warns.push('提到了地名「'+city+'」')
  if(/\d(?:[\s\-·.]?\d){4,}/.test(t.replace(/\d{1,2}:\d{2}(?:\s*[-~到至]\s*\d{1,2}:\d{2})?/g,''))||/[零〇○一二三四五六七八九幺]{5,}/.test(t))warns.push('里面还有一串较长的数字')
  const latin=(t.match(/(?<![A-Za-z])[A-Z][a-z]{1,14}(?![A-Za-z])/g)||[]).find(w=>!words.latin.has(w.toLowerCase()));if(latin)warns.push('「'+latin+'」像是名字')
  const size=t.replace(isMark,'').replace(/[\s\p{P}]/gu,'').length
  if(marks>=4||marks>1&&size<marks*3)warns.push('去掉的内容比较多，读起来可能不通')
  for(const [mark,word] of Object.values(MARK))t=t.replaceAll(mark,word)
  t=t.replace(/(^|[^A-Za-z0-9]) X 元/g,(m,a)=>a+(a&&/[\u4e00-\u9fa5]/.test(a)?' ':'')+'X 元').replace(/X 元(?=[\u4e00-\u9fa5])/g,'X 元').replace(/[ \t]{2,}/g,' ').trim()
  return {text:t,marks,warns:uniq(warns)}
 }
 return {wash,known:[...list,...soft]}
}
// ---------- the store side ----------
export function createPacks({store,dir=fileURLToPath(new URL('../packs/',import.meta.url)),log=null}={}){
 let shipped=null,words=null
 // The files that come with the program. A broken one is reported and skipped; the others keep working.
 function files(){
  if(shipped)return shipped
  const found=new Map();let names=[]
  try{names=readdirSync(dir).filter(f=>f.endsWith('.json')).sort()}catch(e){log?.error?.('packs-folder',e)}
  for(const f of names){
   try{
    const raw=JSON.parse(readFileSync(join(dir,f),'utf8')),why=validate(raw)
    if(why.length)throw Error(why.slice(0,3).join('；'))
    const p=readPack(raw),had=found.get(p.id)
    if(!had||had.rev<p.rev)found.set(p.id,p)
   }catch(e){log?.error?.('pack-file',e,{file:f})}
  }
  return shipped=found
 }
 const texts=p=>JSON.stringify(p)
 const wordsOf=()=>words||=createWords([...[...files().values()].map(texts),JSON.stringify(IndustryLessons)])
 // Packs handed over as a file live in the settings, because the program folder is replaced by an update.
 const kept=()=>arr(store.setting('brain.packs',[])).filter(obj).map(readPack)
 function all(){
  const out=new Map(files())
  for(const p of kept())if(p.id&&p.id!==BASE&&(!out.has(p.id)||out.get(p.id).rev<p.rev))out.set(p.id,p)
  return out
 }
 const get=id=>{const p=typeof id==='string'?all().get(id):null;return p?structuredClone(p):null}
 const need=id=>{const p=get(id);if(!p)throw fail(404,'找不到这个行业包');return p}
 const state=(space,on)=>store.get(space,on||today())
 const installed=s=>new Map(arr(s.company?.packs).filter(x=>x?.id).map(x=>[x.id,x]))
 // Longer keywords say more, and in Chinese the word at the end names the business: 「餐饮设备制造厂」 is a factory.
 function match(text){
  const whole=same(typeof text==='string'?text.slice(0,300):'');if(!whole)return ''
  for(const part of whole.split(/[，。；、,.;!?！？\/]+/).filter(Boolean)){
   let best='',top=0
   // At a tie the pack the boss brought himself comes before a shipped one.
   for(const p of [...all().values()].sort((a,b)=>Number(files().get(a.id)===a)-Number(files().get(b.id)===b)))for(const w of p.industries){
    const k=same(w),at=part.lastIndexOf(k);if(!k||at<0)continue
    // Short Latin words must stand alone, or 「email」 would make a company an AI company.
    if(/^[a-z]+$/.test(k)&&(/[a-z]/.test(part[at-1]||'')||/[a-z]/.test(part[at+k.length]||'')))continue
    const score=k.length*2+(at+k.length)/part.length
    if(score>top){top=score;best=p.id}
   }
   if(best)return best
  }
  return ''
 }
 const prefs=()=>store.setting('desk.prefs',{})||{}
 const industryOf=s=>line(s.company?.profile?.industry)||line(prefs().industry)
 const counts=p=>({ledgers:p.ledgers.length,agents:p.agents.length,lessons:p.lessons.length,playbooks:p.playbooks.length,routines:p.routines.length})
 function list(space){
  const s=state(space),have=installed(s),fit=match(industryOf(s)),out=[]
  for(const p of all().values())out.push({id:p.id,name:p.name,about:p.about,industries:p.industries,rev:p.rev,installed:have.get(p.id)?.rev||0,counts:counts(p),suggested:p.id===fit&&!have.has(p.id),base:p.id===BASE,imported:!files().has(p.id)||files().get(p.id).rev!==p.rev,update:have.has(p.id)&&have.get(p.id).rev<p.rev})
  // Installed long ago from a file this computer no longer has: its ledgers still work, and the boss sees why the rest does not.
  for(const x of have.values())if(!all().has(x.id))out.push({id:x.id,name:x.name||x.id,about:'这个行业包的文件不在这台电脑上，已有的台账和经验照常能用。重新导入就能恢复它的做法。',industries:[],rev:x.rev,installed:x.rev,counts:{ledgers:0,agents:0,lessons:0,playbooks:0,routines:0},suggested:false,base:false,imported:true,update:false,missing:true})
  const rank=x=>x.base?0:x.installed?1:x.suggested?2:3
  return out.sort((a,b)=>rank(a)-rank(b))
 }
 // What the assistant works with. Asked several times per message, so it is kept until the records or settings change.
 const cache=new Map()
 function active(space){
  const pr=prefs(),key=store.rev(space)+'|'+hash(JSON.stringify([pr.industry,pr.staff,arr(store.setting('brain.packs',[])).map(p=>[p?.id,p?.rev])]))
  const hit=cache.get(space);if(hit?.key===key)return structuredClone(hit.value)
  const s=state(space),have=installed(s),every=all()
  // company.packs has the newest first; later installs win, so go through them oldest first.
  const ids=uniq([BASE,...[...have.keys()].reverse()]).filter(id=>every.has(id)),packs=ids.map(id=>every.get(id)),extra=packs.filter(p=>p.id!==BASE)
  // No pack yet, but the boss said what he does: use that trade's words for things right away.
  const guess=extra.length?null:every.get(match(industryOf(s)))
  const vocab=Object.assign({project:'项目',library:'资料库',staff:'员工'},...(guess?[...packs,guess]:packs).map(p=>p.vocab))
  const books=new Map();for(const p of packs)for(const b of p.playbooks)books.set(b.id,{...b,pack:p.id})
  // The page shows the first six: four from the trade, then the general ones.
  const trade=[...extra].reverse().flatMap(p=>p.starters),general=packs.filter(p=>p.id===BASE).flatMap(p=>p.starters),seen=new Set()
  const starters=[...trade.slice(0,4),...general.slice(0,2),...trade.slice(4),...general.slice(2)].filter(x=>!seen.has(x.label)&&seen.add(x.label))
  const value={ids,vocab,persona:packs.filter(p=>p.persona).map(p=>({name:p.name,text:p.persona})),starters,profileQuestions:uniq(packs.flatMap(p=>p.profileQuestions)),playbooks:[...books.values()],
   routines:packs.flatMap(p=>p.routines.map(r=>({...r,pack:p.id}))),evals:packs.flatMap(p=>p.evals.map(e=>({...e,pack:p.id})))}
  cache.set(space,{key,value});return structuredClone(value)
 }
 // ---------- installing ----------
 // What the boss turned down or removed later is remembered, so an upgrade does not bring it back behind his back. With
 // the version it came in: when he takes back an update, what only that update offered counts as never seen again.
 const seenKey='brain.packs.seen'
 const known=v=>Array.isArray(v)?Object.fromEntries(v.map(k=>[k,0])):obj(v)?v:{}
 const seenOf=(space,id,rev)=>new Set(Object.entries(known(own(own(store.setting(seenKey,{}),space),id))).filter(([,r])=>r<=rev).map(([k])=>k))
 function remember(space,p){
  const v=store.setting(seenKey,{})||{},mine=obj(v[space])?v[space]:{}
  mine[p.id]={...Object.fromEntries([...p.ledgers.flatMap(l=>['ledger:'+l.slug,...l.fields.map(f=>'field:'+l.slug+'.'+f.key)]),...p.agents.map(a=>'agent:'+a.id)].map(k=>[k,p.rev])),...known(mine[p.id])};v[space]=mine
  store.setSetting(seenKey,v)
 }
 // One pack against one company: every ledger, role and lesson with what would happen to it.
 function compare(s,p,space){
  const co=s.company||{},before=installed(s).get(p.id),seen=before&&space?seenOf(space,p.id,before.rev):new Set()
  const ledgers=p.ledgers.map(l=>{
   const had=arr(co.ledgers).find(x=>x.id===l.slug)||arr(co.ledgers).find(x=>same(x.name)===same(l.name))
   if(!had)return {pack:p.id,slug:l.slug,name:l.name,about:l.about,fields:l.fields.map(f=>f.name),action:'add',on:!seen.has('ledger:'+l.slug),...(seen.has('ledger:'+l.slug)?{why:'以前没有要，或者后来删掉了'}:{}),raw:l}
   // A ledger of the boss's own, or of another pack, is his: nothing is added to it.
   if(had.pack!==p.id)return {pack:p.id,slug:l.slug,name:l.name,about:l.about,fields:[],action:'keep',on:false,why:'已经有台账「'+had.name+'」，用你自己的'}
   const more=before&&before.rev<p.rev?l.fields.filter(f=>!seen.has('field:'+l.slug+'.'+f.key)&&!arr(had.fields).some(x=>x.key===f.key||same(x.name)===same(f.name))):[]
   if(more.length)return {pack:p.id,slug:l.slug,name:had.name,about:l.about,fields:more.map(f=>f.name),action:'grow',on:true,why:'补 '+more.length+' 列，原来的内容不动',raw:{...l,name:had.name,fields:more,done:undefined}}
   return {pack:p.id,slug:l.slug,name:had.name,about:l.about,fields:[],action:'keep',on:false,why:'已经有了'}
  })
  const agents=p.agents.map(a=>{
   const had=arr(co.agents).find(x=>x.id===a.id||same(x.name)===same(a.name)),gone=seen.has('agent:'+a.id)
   return {pack:p.id,id:a.id,name:a.name,role:a.role,action:had?'keep':'add',on:!had&&!gone,...(had?{why:'已经有「'+had.name+'」'}:gone?{why:'以前删掉了'}:{}),raw:a}
  })
  const mine=arr(s.practice?.lessons),slugs=new Set(mine.map(x=>x.slug).filter(Boolean)),said=new Set(mine.map(x=>bare(x.said)))
  const lessons=p.lessons.map(l=>{const had=slugs.has(l.id)||said.has(bare(l.text));return {pack:p.id,id:l.id,kind:l.kind,title:l.title,text:l.text,action:had?'keep':'add',on:!had,raw:l}})
  return {ledgers,agents,lessons}
 }
 // The general pack goes along with every trade pack: the trade's methods rely on its ledgers, and the page does not
 // list it, so this is also the way to its newer version and to a ledger that was left out the first time.
 const chain=p=>p.id!==BASE&&all().has(BASE)?[get(BASE),p]:[p]
 // `text` says the time in words, also when somebody's own pack has it written as a sentence.
 const jobs=p=>[...chain(p)].reverse().flatMap(x=>x.routines.map(r=>({...r,pack:x.id,text:describe(readWhen(r.when))})))
 const strip=x=>{const {raw,...rest}=x;return rest}
 // Installed before packs had phases, or the boss went back to the usual ones: the pack still has its phases to give.
 const owesPhases=(s,p)=>!!p.vocab.phases&&!s.company?.phases
 function preview(space,id,{pack=null}={}){
  const p=pack||need(id),s=state(space),parts=chain(p).map(x=>compare(s,x,space)),all3=k=>parts.flatMap(x=>x[k])
  const have=installed(s).get(p.id),fresh=all3('ledgers').some(x=>x.action!=='keep')||[...all3('agents'),...all3('lessons')].some(x=>x.on)
  return {id:p.id,name:p.name,about:p.about,rev:p.rev,installed:have?.rev||0,with:chain(p).filter(x=>x.id!==p.id&&!installed(s).has(x.id)).map(x=>({id:x.id,name:x.name})),
   ledgers:all3('ledgers').map(strip),agents:all3('agents').map(strip),lessons:all3('lessons').map(strip),
   playbooks:p.playbooks.map(b=>({id:b.id,name:b.name,when:b.when})),routines:jobs(p),persona:p.persona,vocab:p.vocab,
   // What the boss wrote himself stays, so then there is nothing to announce.
   phases:p.vocab.phases&&(!s.company?.phases||s.company.phasesPack)?p.vocab.phases:[],
   nothing:!fresh&&!!have&&have.rev>=p.rev&&!owesPhases(s,p)}
 }
 function install(space,id,{on=today(),actor='owner',ledgers}={}){
  const p=need(id);let s=state(space,on)
  const steps=chain(p),offered=new Set(steps.flatMap(x=>x.ledgers.map(l=>l.slug)))
  if(ledgers!==undefined&&!Array.isArray(ledgers))throw fail(400,'要装哪些台账，写法不对')
  const wrong=ledgers?.find(x=>!offered.has(x));if(wrong!==undefined)throw fail(400,'行业包里没有台账「'+cut(line(String(wrong)),30)+'」，请刷新后再选')
  const wish=x=>ledgers?ledgers.includes(x.slug)&&x.action!=='keep':x.on
  // Tried in memory first, both steps together, so a full ledger list cannot leave the general pack installed alone.
  const plan=[];let trial=s
  for(const [i,x] of steps.entries()){
   const c=compare(trial,x,space),want={ledgers:c.ledgers.filter(wish).map(l=>l.raw),agents:c.agents.filter(a=>a.on).map(a=>a.raw),lessons:c.lessons.filter(l=>l.on).map(l=>l.raw)}
   const have=installed(trial).get(x.id)
   if(have&&have.rev>=x.rev&&!want.ledgers.length&&!want.agents.length&&!want.lessons.length&&!owesPhases(trial,x))continue
   const command={type:'c-pack',pack:{id:x.id,rev:Math.max(x.rev,have?.rev||0),name:x.name},...want,...(x.vocab.phases?{phases:x.vocab.phases}:{})}
   trial=change(trial,command,on,'try'+i);plan.push([x,command])
  }
  const done=[],changes=[],said=[]
  for(const [x,command] of plan){
   // No label: the boss can take the whole pack back with one undo per step.
   s=store.apply(space,command,{on,actor,via:'行业包'}).state
   remember(space,x);done.push(x.id);changes.push(s.changes[0].id);said.push(s.changes[0].msg+(s.changes[0].settled?'。'+s.changes[0].settled:''))
  }
  return {state:s,installed:done,changes,text:said.join('；')||'行业包「'+p.name+'」已经装好，没有要补的内容',routines:jobs(p)}
 }
 // ---------- packs that arrive as a file ----------
 function importPack(json){
  let raw=json
  if(typeof raw==='string'){
   if(Buffer.byteLength(raw)>LIMITS.bytes*2)throw fail(400,'行业包太大了，最多 '+LIMITS.bytes/1024+' KB')
   try{raw=JSON.parse(raw.replace(/^\ufeff/,''))}catch{throw fail(400,'这个文件不是行业包，打不开')}
  }
  const why=validate(raw);if(why.length)throw fail(400,'行业包有问题：'+why.slice(0,3).join('；')+(why.length>3?'，另外还有 '+(why.length-3)+' 处':''))
  const p=readPack(raw)
  if(p.id===BASE)throw fail(400,'通用底子跟着程序一起更新，不能用文件替换')
  const ship=files().get(p.id),list=kept(),had=list.find(x=>x.id===p.id)
  if(ship&&ship.rev>=p.rev||had&&had.rev>p.rev)throw fail(409,'已经有「'+p.name+'」更新的版本了，不用再导入')
  const next=[p,...list.filter(x=>x.id!==p.id)]
  if(next.length>LIMITS.imported)throw fail(400,'导入的行业包最多 '+LIMITS.imported+' 个')
  store.setSetting('brain.packs',next)
  return structuredClone(p)
 }
 // ---------- harvest ----------
 const firmName=()=>line((store.setting('brand',{})||{}).name)
 // Most customers stand only in ledger entries. Their names are read for one purpose: to be taken out. Nothing of an entry
 // reaches the draft, `closed` still hands over the ledgers without them.
 const NAMING=/客户|客人|顾客|会员|学员|家长|对方|对手|甲方|乙方|业主|房东|供应商|厂家|厂商|单位|公司|店名|联系人|姓名|名字|员工|师傅|技师|老师|班组|司机|谁/
 function entryNames(space){
  const co=state(space).company||{},out=new Set()
  for(const l of arr(co.ledgers)){
   const first=arr(l.fields).find(f=>f.type==='text'),of=arr(l.fields).filter(f=>f.type==='text'&&(NAMING.test(f.name)||f===first&&NAMING.test(l.name)))
   if(of.length)for(const e of arr(co.entries))if(e.ledger===l.id)for(const f of of){const v=line(e.values?.[f.key]);if(v.length>1&&v.length<=30)out.add(v)}
  }
  return [...out].map(name=>({name,as:'out'}))
 }
 const washerFor=(s,space)=>createWasher({names:[...knownNames(s,{firm:firmName(),address:line(prefs().address)}),...entryNames(space)],words:wordsOf()})
 // The ledgers without their entries. Reading them is made impossible instead of merely avoided.
 function closed(space,day){
  const s=state(space,day),co=s.company||{},rest={}
  for(const k of Object.keys(co))if(k!=='entries')rest[k]=co[k]
  return {...s,company:rest}
 }
 const salt=()=>{let v=store.setting('brain.packs.salt','');if(!v){v=randomBytes(9).toString('hex');store.setSetting('brain.packs.salt',v)}return v}
 function timed(space){
  // The table belongs to routines.mjs and may not exist yet.
  try{return store.db.prepare('SELECT * FROM brain_routines WHERE space=? AND gone=0 ORDER BY created,rowid').all(space).map(r=>({...r,when:JSON.parse(r.spec)}))}catch{return []}
 }
 function harvest(space,{name='',industries,day=today()}={}){
  const s=closed(space,day),w=washerFor(s,space),every=all(),icons=new Set([...every.values()].flatMap(p=>p.ledgers.map(l=>l.icon)))
  const items=[],dropped=[],made=v=>{const r=w.wash(v);return r.text}
  const industry=uniq((Array.isArray(industries)?industries:line(industries)?line(industries).split(/[、,，;；\s]+/):industryOf(s)?[industryOf(s)]:[]).map(x=>cut(made(line(String(x))),20)).filter(Boolean)).slice(0,20)
  const title=cut(made(line(name)).replace(/^本公司的?/,'')||(industry[0]?industry[0]+'做法':'自己沉淀的做法'),30)
  const id='own-'+hash(salt()+'|'+space+'|'+title,10),key=(kind,text)=>id+'-'+kind+hash(text)
  // `day` only orders versions: exporting again on a later day replaces the earlier file.
  const pack={format:FORMAT,id,name:title,rev:+String(day).replaceAll('-','')||1,industries:industry,about:'从一家公司的实际做法里整理出来的，人名、客户、金额和日期已经去掉。',vocab:{},persona:'',profileQuestions:[],ledgers:[],agents:[],routines:[],lessons:[],playbooks:[],starters:[],evals:[]}
  for(const pid of [BASE,...[...installed(s).keys()].reverse()])Object.assign(pack.vocab,every.get(pid)?.vocab)
  // The phases this company really works with, also when the boss wrote them himself.
  const steps=arr(s.company?.phases).map(x=>made(x)),odd=arr(s.company?.phases).filter(x=>w.wash(x).warns.length)
  if(odd.length)dropped.push({kind:'ledger',title:'项目阶段',why:'「'+odd.slice(0,3).join('」「')+'」像是人名或店名，改掉再整理'});else if(Company.goodPhases(steps))pack.vocab.phases=steps
  const drop=(kind,t,why)=>dropped.push({kind,title:cut(made(t),40)||'没有标题',why})
  // Collects every text of one record, washed, with all warnings together.
  const washer=()=>{const warns=[];let marks=0;return {t:(v,max)=>{const r=w.wash(v);warns.push(...r.warns);marks+=r.marks;return max?cut(r.text,max):r.text},list(v,max){return uniq(arr(v).map(x=>this.t(x,max)).filter(Boolean))},warn:(...x)=>warns.push(...x),done:()=>({warn:uniq(warns).slice(0,4).join('；'),marks})}}
  const keep=(kind,part,record,label,text,c)=>{
   const {warn,marks}=c.done()
   if(pack[part].length>=LIMITS[part])return dropped.push({kind,title:cut(label,40),why:'一个行业包最多放 '+LIMITS[part]+' 个'})
   if(pack[part].some(x=>(x.slug??x.id??x.name)===(record.slug??record.id??record.name)||record.name&&same(x.name)===same(record.name)))return dropped.push({kind,title:cut(label,40),why:'和前面一条重复'})
   pack[part].push(record);items.push({kind,id:kind+':'+(record.slug??record.id??record.name),title:label,text,changed:marks,...(warn?{warn}:{})})
  }
  // ---- ledgers: only their shape ----
  for(const l of arr(s.company.ledgers)){
   const src=every.get(l.pack)?.ledgers.find(x=>x.slug===l.id),was=f=>src?.fields.find(x=>x.key===f.key)
   const news=src?l.fields.filter(f=>{const o=was(f);return !o||same(o.name)!==same(f.name)||o.type!==f.type||arr(f.options).some(x=>!arr(o.options).includes(x))}):l.fields
   if(src&&!news.length&&same(src.name)===same(l.name)){drop('ledger',l.name,'和行业包里的一样，没有新东西');continue}
   const c=washer(),fields=[],keys=new Map(),names=new Set()
   for(const [i,f] of l.fields.entries()){
    const known=was(f),untouched=known&&same(known.name)===same(f.name),n=untouched?f.name:c.t(f.name,30)
    if(!n||names.has(same(n)))continue
    names.add(same(n))
    // The boss may have typed a name into a column's key as well, so only keys that came with a pack are kept.
    const out={key:known?f.key:'c'+(i+1),name:n,type:f.type};keys.set(f.key,out.key)
    if(f.type==='select'){
     // An option that names a person or a supplier is content, not structure.
     const fine=arr(f.options).filter(o=>arr(known?.options).includes(o)||(r=>!r.marks&&!r.warns.length)(w.wash(o)))
     if(fine.length<arr(f.options).length)c.warn('列「'+n+'」去掉了 '+(arr(f.options).length-fine.length)+' 个像名字的选项')
     if(fine.length)out.options=fine;else out.type='text'
    }
    if(Number.isInteger(f.remind)&&out.type==='date')out.remind=f.remind
    if(f.required)out.required=true
    fields.push(out)
   }
   if(!fields.length){drop('ledger',l.name,'没有可以带走的列');continue}
   const label=c.t(l.name,30)||'台账',record={slug:key('t',label+fields.map(f=>f.name).join()),name:label,icon:icons.has(l.icon)?l.icon:'',about:c.t(l.about,300),fields}
   const f=fields.find(x=>x.key===keys.get(l.done?.field)),values=f?arr(l.done.values).filter(v=>typeof v==='boolean'||arr(f.options).includes(v)):[]
   if(values.length)record.done={field:f.key,values}
   if(src)record.from=l.pack+'/'+l.id
   keep('ledger','ledgers',record,label,(record.about?record.about+'\n':'')+'列：'+fields.map(x=>x.name+(x.options?'（'+x.options.join('、')+'）':'')+(x.remind!==undefined?'（提前 '+x.remind+' 天提醒）':'')).join('、'),c)
  }
  // ---- lessons the boss has confirmed, and approved methods ----
  const templates=new Map([...every.values()].flatMap(p=>p.lessons.map(x=>[x.id,p.id])))
  for(const x of arr(s.practice?.lessons)){
   const label=x.title||x.said
   if(x.status!=='已核实'){if(x.status==='试用')drop('lesson',label,'还没有标成「已核实」');continue}
   if(x.flag){drop('lesson',label,'有人反映这条会坏事，先核实');continue}
   const fromPack=['pack','template'].includes(x.source?.kind)
   if(fromPack&&!x.edited){drop('lesson',label,'来自现成的行业包，没有改动');continue}
   const c=washer()
   if(x.project)c.warn('原来只给一个项目用，看看是不是到处都适用')
   // A method written out in full travels as a playbook, which has room for it; its attached files stay at home.
   const at=/^全文见 (\S+)$/.exec(arr(x.do)[0]||'')?.[1],full=at&&arr(x.files).find(f=>f.path===at)?.text
   if(arr(x.files).some(f=>f.path!==at&&!/^references\/steps-\d+\.md$/.test(f.path)))dropped.push({kind:'lesson',title:cut(made(label),40)+'（带的文件）',why:'文件里多半有真实的客户和价格，不带走'})
   if(full){const n=c.t(x.title,40)||'一套做法',steps=c.t(full,6000),when=c.t(x.when,200)||n;keep('playbook','playbooks',{id:key('p',n+steps),name:n,when,steps},n,'什么时候用：'+when+'\n'+steps,c);continue}
   const steps={do:c.list(arr(x.do).filter(t=>!/^全文见 /.test(t)),300),dont:c.list(x.dont,300),checklist:c.list(x.checklist,200)},t=c.t(x.title,56)||'一条经验',when=c.t(x.when,350)
   // With structure in place, the sentence somebody once typed is not needed; it is where names are most likely.
   const text=steps.do.length?cut(t+'：'+steps.do.slice(0,3).join('；'),600):c.t(x.said,600)
   const record={id:key('l',t+text),rev:1,kind:Practice.lessonKinds.includes(x.kind)?x.kind:'通用做法',title:t,text,when,...steps,tags:arr(x.tags).filter(g=>(r=>!r.marks&&!r.warns.length)(w.wash(g))).slice(0,12)}
   if(fromPack&&templates.has(x.slug))record.from=templates.get(x.slug)+'/'+x.slug
   keep('lesson','lessons',record,t,[when&&'什么时候用：'+when,text,steps.do.length&&'怎么做：'+steps.do.join('；'),steps.dont.length&&'别这么做：'+steps.dont.join('；'),steps.checklist.length&&'核对：'+steps.checklist.join('；')].filter(Boolean).join('\n'),c)
   if(x.example)dropped.push({kind:'lesson',title:cut(t,40)+'（例子）',why:'例子里多半是真事，不带走'})
  }
  for(const e of Practice.entries(s)){
   if(e.src!=='skill')continue
   if(e.status!=='已核实'){drop('playbook',e.title,'还没有核实过');continue}
   const c=washer();if(e.project)c.warn('原来只给一个项目用，看看是不是到处都适用')
   const n=c.t(e.title,40),steps=[...c.list(e.do).map((t,i)=>(i+1)+'. '+t),...c.list(e.dont).map(t=>'- 不要：'+t),...c.list(e.checklist).map(t=>'- 做完核对：'+t)].join('\n')
   if(!steps)continue
   const when=c.t(e.when,200)||n;keep('playbook','playbooks',{id:key('p',n+steps),name:n,when,steps:cut(steps,6000)},n,'什么时候用：'+when+'\n'+steps,c)
  }
  // ---- roles and timed jobs ----
  for(const a of arr(s.company.agents)){
   const src=every.get(a.pack)?.agents.find(x=>x.id===a.id)
   if(src&&bare(src.brief)===bare(a.brief)&&bare(src.name)===bare(a.name)){drop('agent',a.name,'来自现成的行业包，没有改动');continue}
   const c=washer(),n=c.t(a.name,20)||'岗位助手',role=c.t(a.role,120),brief=c.t(a.brief,4000)
   keep('agent','agents',{id:key('a',n+brief),name:n,role,brief},n,[role,brief].filter(Boolean).join('\n'),c)
  }
  for(const r of timed(space)){
   const src=[...every.values()].flatMap(p=>p.routines).find(x=>x.name===r.name)
   if(src?bare(src.prompt)===bare(r.prompt):!!r.origin){drop('routine',r.name,'现成的，没有改动');continue}
   // A date that is over, a page or a folder of this one firm: nothing the next one could use.
   if(r.when?.once||r.when?.until||r.watch){drop('routine',r.name,r.watch?'盯着的是这家公司自己的东西':'有日子的，过了就没用');continue}
   const c=washer(),n=c.t(r.name,40),prompt=c.t(r.prompt,2000);if(!n||!prompt)continue
   keep('routine','routines',{name:n,when:r.when,prompt},n,prompt,c)
  }
  return {pack,items,dropped}
 }
 // The boss's picks become the file. What was edited on the page in between is washed again: he may have typed a name.
 function finishHarvest(space,{pack,keep}={}){
  if(!obj(pack))throw fail(400,'这份草稿不完整，请重新整理一遍')
  if(keep!==undefined&&!Array.isArray(keep))throw fail(400,'要留下哪几条，写法不对')
  const p=readPack(pack),w=washerFor(closed(space),space),fine=v=>w.wash(v).text
  // Without a choice, only what was not marked. A marked item needs the boss's own yes.
  const picked=new Set(keep??harvestKeys(p,w)),of=(kind,x)=>picked.has(kind+':'+(x.slug??x.id??x.name))
  const own1=new Map([...all().values()].flatMap(q=>q.ledgers.map(l=>[q.id+'/'+l.slug,l])))
  const out={...p,format:FORMAT,name:cut(fine(p.name)||'自己沉淀的做法',30),industries:p.industries.map(fine).filter(Boolean),about:fine(p.about),vocab:Object.fromEntries(Object.entries(p.vocab).map(([k,v])=>[k,Array.isArray(v)?v.map(fine):fine(v)])),persona:fine(p.persona),profileQuestions:p.profileQuestions.map(fine),
   ledgers:p.ledgers.filter(x=>of('ledger',x)).map(l=>{
    // Columns that came with a pack are known to be clean; washing them again could only damage them.
    const src=own1.get(l.from),known=f=>src?.fields.find(o=>o.key===f.key)
    const fields=l.fields.map(f=>known(f)?.name===f.name&&!arr(f.options).some(o=>!arr(known(f).options).includes(o))?f:{...f,name:cut(fine(f.name),30),...(f.options?{options:uniq(f.options.map(fine))}:{})})
    // An option that was changed just now can no longer say 「办完了」.
    const f=fields.find(x=>x.key===l.done?.field),values=f?.options?l.done.values.filter(v=>f.options.includes(v)):l.done?.values,{done,...rest}=l
    return {...rest,name:cut(fine(l.name),30),about:cut(fine(l.about),300),fields,...(f&&values?.length?{done:{field:done.field,values}}:{})}
   }),
   agents:p.agents.filter(x=>of('agent',x)).map(a=>({id:a.id,name:cut(fine(a.name),20),role:cut(fine(a.role),120),brief:fine(a.brief)})),
   routines:p.routines.filter(x=>of('routine',x)).map(r=>({name:cut(fine(r.name),40),when:r.when,prompt:fine(r.prompt)})),
   lessons:p.lessons.filter(x=>of('lesson',x)).map(l=>({...l,title:cut(fine(l.title),56),text:cut(fine(l.text),600),when:cut(fine(l.when),350),do:l.do.map(t=>cut(fine(t),300)),dont:l.dont.map(t=>cut(fine(t),300)),checklist:l.checklist.map(t=>cut(fine(t),200)),tags:l.tags.filter(t=>fine(t)===t)})),
   playbooks:p.playbooks.filter(x=>of('playbook',x)).map(b=>({...b,name:cut(fine(b.name),40),when:cut(fine(b.when),200),steps:fine(b.steps)})),
   starters:p.starters.map(x=>({label:cut(fine(x.label),16),ask:cut(fine(x.ask),200)})),evals:p.evals.map(x=>({ask:cut(fine(x.ask),300),expect:x.expect.map(e=>cut(fine(e),200))}))}
  if(!out.ledgers.length&&!out.lessons.length&&!out.playbooks.length&&!out.agents.length&&!out.routines.length)throw fail(400,'一条都没有留下，没有可以导出的内容')
  const why=validate(out);if(why.length)throw fail(400,'还不能导出：'+why.slice(0,3).join('；'))
  return out
 }
 function harvestKeys(p,w){
  const ok=(...v)=>v.flat(3).every(t=>typeof t!=='string'||!w.wash(t).warns.length)
  return [...p.ledgers.filter(l=>ok(l.name,l.about,l.fields.map(f=>[f.name,f.options||[]]))).map(l=>'ledger:'+l.slug),...p.agents.filter(a=>ok(a.name,a.role,a.brief)).map(a=>'agent:'+a.id),...p.routines.filter(r=>ok(r.name,r.prompt)).map(r=>'routine:'+r.name),
   ...p.lessons.filter(l=>ok(l.title,l.text,l.when,l.do,l.dont,l.checklist)).map(l=>'lesson:'+l.id),...p.playbooks.filter(b=>ok(b.name,b.when,b.steps)).map(b=>'playbook:'+b.id)]
 }
 // POST /packs
 function http(space,body,{day=today(),actor='owner'}={}){
  const v=obj(body)?body:{},op=own(v,'op')
  if(op==='preview'){
   if(v.pack===undefined)return {preview:preview(space,v.id)}
   const raw=typeof v.pack==='string'?(()=>{try{return JSON.parse(v.pack.replace(/^\ufeff/,''))}catch{throw fail(400,'这个文件不是行业包，打不开')}})():v.pack,problems=validate(raw)
   return problems.length?{preview:null,problems}:{preview:preview(space,'',{pack:readPack(raw)}),problems}
  }
  if(op==='install'){const {state:s,...r}=install(space,v.id,{on:day,actor,ledgers:v.ledgers});return {...r,rev:s.rev,items:list(space)}}
  if(op==='import'){const p=importPack(v.pack??v.text);return {id:p.id,name:p.name,rev:p.rev,items:list(space)}}
  if(op==='harvest')return harvest(space,{name:v.name,industries:v.industries,day})
  if(op==='finish'){const p=finishHarvest(space,{pack:v.pack,keep:v.keep});return {pack:p,file:'行业包-'+p.name.replace(/[\\/:*?"<>|\s]+/g,'-')+'.json'}}
  throw fail(400,'不支持此操作')
 }
 return {list,get,match,active,preview,install,harvest,finishHarvest,import:importPack,validate,http}
}
