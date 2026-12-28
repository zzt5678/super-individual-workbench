import {Dispatch} from './dispatch.mjs'
import {Owner} from './owner.mjs'
import {Practice} from './practice.mjs'
import {Company} from './company.mjs'
// Domain contract v2. The same reducer is used in the offline and server editions.
export const kinds=['模型','设计图','效果图','风格笔记','材料']
export const purposes=['设计方案','效果图','Blender 建模']
// The phases a project of this company can be in, and whether it designs rooms (company.mjs has the rules).
export const phasesOf=Company.phasesOf,designFirm=Company.designFirm,endedWord=Company.ended
// The kinds a file is stored under come from design work. Everybody else reads them in everyday words; what is stored stays.
const plainKinds={'设计图':'文档','效果图':'图片','风格笔记':'笔记','材料':'资料'}
export const assetKind=(s,kind)=>designFirm(s)?kind:plainKinds[kind]||kind
export const statuses=['待接单','进行中','待验收','已完成','受阻']
export const modes=['内部复用','仅供参考','禁止复用']
export const shift=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
// A day is a calendar label. Date arithmetic above stays independent of DST.
export function today(now=new Date(),zone){
 if(typeof zone==='string'&&zone.length<=80&&/^[A-Za-z][A-Za-z0-9_.+\/-]*$/.test(zone)){
  try{
   const parts=new Intl.DateTimeFormat('en-US',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
   const byType=Object.fromEntries(parts.map(({type,value})=>[type,value]))
   return [byType.year.padStart(4,'0'),byType.month,byType.day].join('-')
  }catch(e){if(!(e instanceof RangeError))throw e}
 }
 return [String(now.getFullYear()).padStart(4,'0'),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
}
export const isDate=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&shift(d,0)===d
export const in30=(date,day)=>isDate(date)&&date>=shift(day,-29)&&date<=day
// field (optional): the form field the message is about, so the page marks that field (FE-17).
export function ensure(ok,text,field){if(!ok){const e=Error(text);if(field)e.field=field;throw e}}
export function clean(v,n=200,optional=false){
 ensure(typeof v==='string'&&v.length<=n&&(optional||v.trim()),'请补全内容，单项上限 '+n+' 字');return v.trim()
}
export function choose(v,items){ensure(items.includes(v),'选项无效');return v}
export function byId(items,id){const item=items.find(v=>v.id===id);ensure(item,'未找到关联记录');return item}
export function emptyState(){return Company.fill({schema:2,rev:0,projects:[],people:[],tasks:[],assets:[],jobs:[],notes:[],changes:[],inbox:[],inboxSeen:[],memory:[],voided:[],undo:[],aiNotes:[],selfAliases:[]})}
// Older snapshots lack the fields below. Filling them is idempotent and never touches business records.
export function fill(s){
 for(const k of ['inbox','inboxSeen','memory','voided','undo','aiNotes','selfAliases'])if(!Array.isArray(s[k]))s[k]=[]
 for(const v of s.people||[])if(v.aliases!==undefined&&!Array.isArray(v.aliases))v.aliases=[]
 return Company.fill(s)
}
// Shown labels for the stored reuse values. 内部复用 is the default for work kept in the office.
export const scopeLabels={'内部复用':'公司内可复用','仅供参考':'仅供参考','禁止复用':'不外发（仅限本项目）'}
export const inboxKinds=['task','waiting','decision','requirement','lesson','person','project','asset','memory','review','update','mark','result','skill-use','case','person-update','alias','project-update']
// Kinds that change something that already exists (an AI suggesting 验收 / 退回 / 改日期 / 改组 …). Never confirmed in bulk.
export const inboxChangeKinds=['review','update','mark','result','skill-use','case','person-update','alias','project-update']
export const inboxSources=['chat','ai','agent','rule']
export function demoData(d){
 const s=emptyState(),date=n=>shift(d,n)
 s.people=[
 ['青松鼠','松鼠 Lead','主案设计师'],['灰鲸','灰鲸·深化','深化设计师'],['橙鹿','小鹿','软装设计师'],['蓝雀','阿雀','工程管家'],['紫兔','Art05','视觉设计师']
 ].map(([name,nick,role],i)=>({id:'u'+i,name,nick,role,accountRef:'demo/staff'+i,groups:['设计所 · 全员'],added:date(-54)}))
 s.projects=[
 ['光影庭院','设计深化','庭院住宅',386,'当代东方',0,'保留庭院视线，把用餐和阅读放在同一个空间。餐桌需容纳六人，落位先复尺。','胡桃木、石灰墙面、自然光','餐厅复尺与图纸会审'],
 ['原木公寓','施工落地','平层住宅',218,'温暖极简',1,'餐厨联通，减少吊顶压低感。定制木作与机电先核对尺寸。','烟熏橡木、米色石材、漫射光','木作收口与地板复验'],
 ['书墙小宅','概念设计','旧宅改造',156,'自然中古',2,'两人常住，保留旧梁。沿窗布置餐桌与阅读位置，避免深色压暗北侧空间。','旧木梁、亚麻、长桌','首轮空间提案'],
 ['借景小院','已交付','庭院住宅',320,'当代东方',3,'借景入室，以低家具保留庭院焦点。深色格栅集中在一面墙。','深木、米白织物、庭院借景','',-45],
 ['柔光茶室','已交付','茶室改造',92,'东方留白',4,'用半透隔扇处理私密和采光。保留侧窗坐席，弱化顶部照明。','白橡、和纸、柔光','',-98],
 ['弧线公寓','已交付','平层住宅',246,'自然中古',5,'复古色彩只放在一件主要家具上，保持背景低饱和。','苔绿、黄铜、胡桃木','',-182]
 ].map(([name,phase,type,size,style,art,brief,palette,next,end],i)=>({id:'p'+i,name,phase,type,size,style,art,brief,palette,next,owner:'u'+[0,3,0,0,1,2][i],closed:end?date(end):'',refs:[],created:date(end?end-100:-[41,88,9][i]),updated:date(end||0)}))
 const add=(i,title,kind,room,ver,rights,body,avoid,path='',file='',cover=null)=>{
  s.assets.push({id:'a'+s.assets.length,project:'p'+i,title,kind,room,ver,rights,body,avoid,path,file,art:cover??i,created:s.projects[i].closed||date(-1),prev:''})
 }
 add(3,'庭院借景与低靠背','风格笔记','客厅','02',modes[0],'视线从沙发越过低茶几，到庭院主树。大面积用暖白，深木只做一面，赭色单椅作为焦点。','窗外没有完整景深时，不宜照搬通透构图。')
 add(3,'双柱胡桃木长桌','模型','餐厅','03',modes[0],'2000 × 900 × 750 mm，坐标单位为米，Z 轴向上。以桌心对齐，另核对拉椅空间。','导入 Blender 后先校验尺度。示例为简化几何，不含贴图。','', 'table.obj',2)
 add(3,'餐桌与椅位平面','设计图','餐厅','04',modes[0],'六人位餐桌和椅位关系，图形单位为毫米。可参考桌椅布局。','示意图不含现场尺寸，不可作为施工图。','', 'dining.dxf',2)
 add(3,'庭院客厅定稿','效果图','客厅','05',modes[1],'沙发与窗外树冠形成前后两层。午后侧光压低室内亮度。','仅供所内查看。不能带出原图。')
 add(4,'借柔光分隔空间','风格笔记','茶室','01',modes[0],'半透隔扇分区，保留坐席后侧的光。先定光线方向，再排灯。','对隔音和夜间隐私有明确要求时，另设封闭隔断。')
 add(4,'茶室隔扇节点','设计图','茶室','07',modes[2],'客户专属节点，只能在原项目内查阅。','不得跨项目使用。','示例目录 / 柔光茶室 / 节点_v07.dwg')
 add(4,'白橡与亚麻样板','材料','茶室','03',modes[0],'白橡细直纹与自然色亚麻搭配，保留布料肌理。','色号请以同批次实物样为准。')
 add(5,'中古色彩的主次','风格笔记','客厅','03',modes[0],'大面积低饱和暖白，苔绿只留给沙发，铜制灯具小面积点缀。','已有多件彩色家具时，先降低背景对比。')
 add(5,'客厅软装定稿','效果图','客厅','06',modes[0],'圆几与弧形沙发相互呼应，落地灯向阅读侧倾斜。','需实测阳光和屏幕反光。')
 add(5,'弧形沙发组合','模型','客厅','02',modes[0],'Blender 资产路径示例。应核对单位、依赖、贴图和授权。','当前样例未附 .blend 原件。','示例目录 / 公馆 / sofa_v02.blend')
 add(0,'光影客厅概念稿','效果图','客厅','02',modes[2],'本项目内部讨论版，等复尺后校正。','审批前不跨项目使用。')
 add(1,'餐厅吊灯高度','风格笔记','餐厅','01',modes[0],'灯光集中在桌面，避免视线高度出现直射光。','需要实际试灯。')
 for(const item of s.assets)if(['风格笔记','材料'].includes(item.kind))item.colors={
  p3:['#eee5d3','#b6a087','#52372c','#a25430','#424732'],p4:['#f2e7d7','#d7b78e','#b48c64','#865735','#645940'],p5:['#e8dbc6','#a7815b','#604132','#545733','#bf853d'],p1:['#e8dfd0','#caaf90','#967552','#48382c']
 }[item.project]
 function addTask(p,u,title,state,offset,deadline,body,proof='',finish=null){
  const id='t'+s.tasks.length,assigned=date(offset),due=deadline===null?'':date(deadline),owner=u===-1?'self':'u'+u
  const logs=[{on:assigned,body,state:'待接单',owner,due}]
  if(state!=='待接单')logs.push({on:finish===null?d:date(finish),body:proof||body,state,owner,due})
  s.tasks.push({id,project:'p'+p,owner,title,state,assigned,due,description:body,evidence:proof,finished:finish===null?'':date(finish),logs,appt:''})
 }
 addTask(0,0,'确认餐厅复尺时间','待接单',0,0,'业主只提议周三，施工方还没确认。请先核实并留下下一步。')
 addTask(1,3,'地板进场前复验','受阻',-3,-1,'到现场复验基层含水率和平整度，拍照发群里，合格了再让地板进场。')
 // What the blocked step says (the newest log): why it is stuck, in the colleague's own words.
 s.tasks.at(-1).logs.at(-1).body='现场基层还没干，复验做不了，等干透再约。'
 addTask(0,1,'复核餐厅平面图 v03','待验收',-2,0,'请对照现场记录检查拉椅空间。','灰鲸交了第 3 版平面图，请确认长桌两侧各 3 个座位的排布。')
 addTask(2,4,'准备首轮材质意向板','进行中',0,2,'参考弧线公寓，突出木梁和亚麻。')
 addTask(1,2,'核对石材增项报价','进行中',0,1,'分列开孔和磨边费用，保留报价版本。')
 addTask(0,2,'补齐餐椅面料样卡','待接单',0,null,'核对供应商样卡，收齐后请主案确认。')
 addTask(2,0,'完成书墙初稿','进行中',-3,1,'整理可选方案，排除遮挡自然光的做法。')
 addTask(0,-1,'原木梁是否保留','进行中',-1,0,'业主想保留原梁。先看现场结构评估，再决定是否进入下一版。')
 const jobs=['确定材料方向','现场测量归档','完成方案复核','核对供应商清单','整理拍摄参考','核准节点变更','记录业主偏好','核实面料交期','整理现场签证','提交空间意向','复核灯位','完成立面排版','确认柜门分缝','整理会议决定','确认暖通点位','校验照明分区','校对软装报价']
 jobs.forEach((title,i)=>{let end=-(1+i*3%27);addTask(i%2,[0,1,2,3,4,0,2,3,1,0,4,1,3,0,1,4,2][i],title,'已完成',end-2,end+(i%6===1?-1:0),'内部派工记录。','虚构验收记录 R-'+(100+i)+' · 经主理人核对。',end)})
 add(0,'餐厅平面图','设计图','餐厅','03','禁止复用','六人位餐桌与座椅排布。','演示平面仅用于沟通排布，不含现场尺寸或开柜轨迹。','', 'dining.dxf')
 // The boss's standing rules (fictional), so the demo shows what 「老板的规矩」 does for the AI and the staff.
 s.memory=[
  ['餐厅、厨房的平面图交给我之前，先对照复尺单核对餐桌落位、拉椅和柜门开启，三样都画出来。',['验收','平面图','餐厅'],3],
  ['报价单一律发 PDF，不发可以改的表格；增项单独列，写清开孔、磨边这类小项。',['报价','增项'],2],
  ['客户第一次见面不报总价，只给区间和怎么计价。',['报价','客户'],2],
  ['派活要写清截止日和交给谁看；口头交代的事，当天补一句消息。',['派活'],2],
  ['效果图改色时一次只改一个变量，机位和光源先锁定。',['效果图','改色'],1],
  ['现场照片按「日期_项目_位置」命名，每周五前归到项目资料里。',['现场','资料'],1]
 ].map(([text,tags,weight],i)=>({id:'m'+i,text,tags,weight,source:{kind:'boss',name:'示例'},at:date(-30+i*4)}))
 const pending=s.tasks.find(x=>x.id==='t2')
 pending.proof=s.assets.at(-1).id;pending.logs[0].fileId=pending.proof
 s.company=demoCompany(d)
 return Dispatch.init(Practice.init(s,d,true),d,true)
}
// The same fictional firm seen from the office side: its calendar, contracts, money still to come in and papers that expire.
function demoCompany(d){
 const date=n=>shift(d,n),monday=date(-((new Date(d+'T00:00:00Z').getUTCDay()+6)%7)-28)
 const event=(id,title,on,over={})=>({id,title,on,start:'',end:'',place:'',who:[],project:'',note:'',repeat:'',until:'',remind:'',status:'',skips:[],source:'',uid:'',created:date(-6),updated:date(-6),...over})
 const ledger=(id,name,icon,about,fields,done=null)=>({id,name,icon,about,fields,done,pack:'',created:date(-60)})
 const entry=(id,ledger,values,ago,note='')=>({id,ledger,values,note,archived:false,created:date(-ago),updated:date(-ago),by:''})
 return {schema:1,
  profile:{industry:'室内设计与装修',about:'十人以内的小公司，做住宅和小型商业空间，从设计一直管到施工和软装进场。',products:'全案设计、施工图深化、软装搭配',customers:'多数是老客户介绍来的业主，重视采光和收纳，预算说得比较清楚。',goals:'手上的两个住宅项目按期交付，尾款收齐；下个季度再接两个新项目。',address:'',style:'先说结论，再说原因；报价和日期必须写清楚。'},
  events:[
   event('ev0','周一例会，过一遍各项目进度',monday,{start:'09:30',end:'10:15',place:'公司会议室',who:['青松鼠','灰鲸','橙鹿','蓝雀','紫兔'],repeat:'weekly'}),
   event('ev1','去现场看木作收口',d,{start:'15:00',end:'16:00',place:'原木公寓现场',who:['蓝雀'],project:'p1',note:'顺便看看地板基层干透了没有。'}),
   event('ev2','首轮空间提案',date(3),{start:'10:00',end:'11:30',place:'公司会议室',who:['青松鼠','紫兔'],project:'p2',note:'带上材质意向板。',remind:1}),
   event('ev3','发工资',date(-40).slice(0,8)+'10',{repeat:'monthly',remind:2}),
   event('ev4','石材样板确认',date(-2),{start:'14:00',end:'15:00',place:'石材厂',who:['橙鹿'],project:'p1',status:'done'})
  ],
  ledgers:[
   ledger('lg_contract','合同','file-text','签过的合同，金额和日期以原件为准。',[{key:'project',name:'项目',type:'project',required:true},{key:'party',name:'客户',type:'text'},{key:'amount',name:'合同金额',type:'money'},{key:'signed',name:'签订日期',type:'date'},{key:'state',name:'状态',type:'select',options:['履行中','已完结']}],{field:'state',values:['已完结']}),
   ledger('lg_due','应收款','clipboard-list','客户还没付的钱，收到就改状态。',[{key:'project',name:'项目',type:'project',required:true},{key:'item',name:'款项',type:'text',required:true},{key:'amount',name:'金额',type:'money',required:true},{key:'due',name:'约定回款日',type:'date',remind:3},{key:'state',name:'收付状态',type:'select',options:['未收','部分收到','已收']}],{field:'state',values:['已收']}),
   ledger('lg_paper','证照','bookmark','会过期的证件、保险和租约。',[{key:'name',name:'名称',type:'text',required:true},{key:'until',name:'到期日',type:'date',remind:30},{key:'keeper',name:'保管人',type:'person'}])
  ],
  entries:[
   entry('en0','lg_contract',{project:'p0',party:'白鹭女士',amount:154400,signed:date(-38),state:'履行中'},38),
   entry('en1','lg_contract',{project:'p1',party:'雪豹先生',amount:76300,signed:date(-85),state:'履行中'},85),
   entry('en2','lg_contract',{project:'p3',party:'云雀女士',amount:128000,signed:date(-140),state:'已完结'},45),
   entry('en3','lg_due',{project:'p1',item:'深化阶段款',amount:22890,due:date(-6),state:'未收'},36,'业主说月底前转，还没到账。'),
   entry('en4','lg_due',{project:'p0',item:'第二笔设计费',amount:61760,due:date(2),state:'未收'},38),
   entry('en5','lg_due',{project:'p2',item:'定金',amount:20000,due:date(12),state:'部分收到'},9,'已到 10000 元。'),
   entry('en6','lg_due',{project:'p3',item:'尾款',amount:25600,due:date(-45),state:'已收'},45),
   entry('en7','lg_paper',{name:'公司车保险',until:date(18),keeper:'u3'},60),
   entry('en8','lg_paper',{name:'办公室租约',until:date(160),keeper:'self'},60)
  ],
  agents:[],packs:[]}
}
export function groupSamples(d){
 const m=(i,nick,days)=>({id:'staff'+i,nick,seen:days===null?'':shift(d,-days)})
 return {scope:'demo',groups:[
  {id:'a',name:'全案设计组',date:shift(d,-1),complete:true,members:[m(0,'松鼠 Lead',1),m(1,'灰鲸·深化',1),m(2,'小鹿',3),m(5,'小苔',null),m(6,'青鹭',5)]},
  {id:'b',name:'现场执行组',date:d,complete:true,members:[m(3,'阿雀',0),m(1,'灰鲸·深化',0),m(6,'青鹭',6),m(7,'青鹭',2),m(8,'门窗供应商',8)]},
  {id:'c',name:'软装协作组',date:shift(d,-3),complete:false,members:[m(2,'小鹿',3),m(4,'Art05',4),m(9,'点点',15)]},
  {id:'d',name:'旧项目组',date:shift(d,-35),complete:true,members:[m(11,'旧成员',35)]}
 ]}
}
export function recentGroups(input,d){
 const good=v=>typeof v==='string'&&/^[a-zA-Z0-9_.@-]{1,100}$/.test(v)
 ensure(input&&good(input.scope)&&Array.isArray(input.groups)&&input.groups.length<=200,'群文件格式错误')
 const ids=new Set()
 return input.groups.filter(g=>{
  ensure(g&&good(g.id)&&!ids.has(g.id)&&isDate(g.date)&&Array.isArray(g.members)&&typeof g.complete==='boolean','请核对群标识、日期和名单类型')
  ids.add(g.id);clean(g.name,80)
  for(const m of g.members){ensure(m&&good(m.id)&&(!m.seen||isDate(m.seen)&&m.seen<=d),'成员缺少稳定标识或日期错误');clean(m.nick,80)}
  return in30(g.date,d)
 })
}
export function candidates(s,input,selected,d){
 const map=new Map()
 for(const g of recentGroups(input,d).filter(g=>selected.includes(g.id))){
  for(const m of g.members){
   if(!g.complete&&!in30(m.seen,d))continue
   const accountRef=input.scope+'/'+m.id, prior=map.get(accountRef)
   const row=prior||{accountRef,nick:m.nick,seen:'',existing:s.people.find(p=>p.accountRef===accountRef)?.id||'',groups:[]}
   if(!row.groups.includes(g.name))row.groups.push(g.name)
   if(m.seen>row.seen){row.seen=m.seen;row.nick=m.nick}
   map.set(accountRef,row)
  }
 }
 return [...map.values()]
}
export function stats(s,id,d){
 const all=s.tasks.filter(t=>t.owner===id),open=all.filter(t=>!t.finished),done=all.filter(t=>in30(t.finished,d)),dated=done.filter(t=>t.due)
 return {all,open,done,dated,ontime:dated.filter(t=>t.finished<=t.due),today:all.filter(t=>t.assigned===d),month:all.filter(t=>in30(t.assigned,d)),late:open.filter(t=>t.due&&t.due<d),review:open.filter(t=>t.state==='待验收'),blocked:open.filter(t=>t.state==='受阻')}
}
export function knowledge(s,pid,purpose,goal,selection){
 const p=byId(s.projects,pid);choose(purpose,purposes);clean(goal,1200)
 const allowed=s.assets.filter(a=>(p.refs.includes(a.id)||a.project===p.id)&&a.rights==='内部复用')
 const ids=selection??p.refs.filter(id=>allowed.some(a=>a.id===id))
 ensure(Array.isArray(ids)&&new Set(ids).size===ids.length,'资料选择无效')
 const sources=ids.map(id=>byId(allowed,id)).map(a=>({id:a.id,colors:a.colors||[],version:a.ver,type:a.kind,room:a.room,title:a.title,principle:a.body,avoid:a.avoid}))
 return {contract:'studio.brief/1',purpose,goal,project:{id:p.id,type:p.type,area:p.size,style:p.style,brief:p.brief,palette:p.palette},sources,
 rules:['只使用列出的参考资料，缺少的依据标待确认。','不沿用旧项目尺寸，不声称看过未提供的图纸、模型或现场。','只返回文本草案与依据编号，成图、建模和验收由独立环节执行。']}
}
export function instructions(packet){return Practice.compose(packet)}
export function localOutline(packet){
 const mode=packet.purpose
 return [mode+' · 准备清单',packet.goal,'项目条件　'+packet.project.brief,
  mode==='Blender 建模'?'先确认单位、轴向、尺寸基准与缺失贴图。将旧模型导入副本，按实测空间复核碰撞与通道。':mode==='效果图'?'先定视角、取景范围与自然光方向，再校核主次材质和色彩。输出两种光比供对比。':'先确认功能动线与面积限制，再按以下设计依据做两种布局。标注不可直接复用的条件。',
  ...packet.sources.map(a=>'['+a.id+' v'+a.version+'] '+a.principle+'\n限制　'+a.avoid),
  ...(packet.skill?[Practice.text(packet.skill)]:[]),'待确认　最新测量、预算和使用授权。未读取文件原件，未生成图纸或模型。'].join('\n\n')
}
// Aliases are how the boss actually calls someone: 小蓝, 雀哥, 松鼠.
function aliasList(s,list,self){
 ensure(Array.isArray(list)&&list.length<=12,'称呼最多 12 个')
 const out=[]
 for(const raw of list){
  const v=clean(raw,20)
  ensure(v.length>=2,'称呼至少两个字')
  const other=s.people.find(p=>p.id!==self&&!p.left&&(p.name===v||(p.aliases||[]).includes(v)))
  ensure(!other,'「'+v+'」已经是'+(other?.name||'')+'的称呼')
  ensure(!(s.selfAliases||[]).includes(v),'「'+v+'」已经是老板自己的称呼')
  if(!out.includes(v))out.push(v)
 }
 return out
}
export const AI_CAP=0.7
const fnv=text=>{let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(36)}
// Pending proposals (待确认). AI, imports and rules only add here; the boss turns one into a normal command.
function inboxItem(x,d,id,via){
 ensure(x&&typeof x==='object'&&!Array.isArray(x),'待确认格式不对')
 const src=x.source&&typeof x.source==='object'?x.source:{}
 const source={kind:choose(src.kind,inboxSources),name:clean(src.name||'',60,true),ref:clean(src.ref||'',200,true),...(src.doc===true?{doc:true}:{})}
 const kind=choose(x.kind,inboxKinds)
 ensure(x.payload&&typeof x.payload==='object'&&!Array.isArray(x.payload)&&JSON.stringify(x.payload).length<=6000,'提议内容缺失或过长')
 const quote=typeof x.quote==='string'?x.quote.trim().slice(0,200):''
 let confidence=x.confidence===undefined?0.5:Number(x.confidence)
 ensure(Number.isFinite(confidence)&&confidence>=0&&confidence<=1,'把握程度应在 0 到 1 之间')
 // A model or an outside assistant cannot vouch for itself (AIS-1, JRN-12, CVB-4): its own number never reaches 把握高.
 // Outside assistants also never join one-tap confirming (inboxBulkSkip), whatever an old snapshot says.
 if(source.kind==='ai'||source.kind==='agent')confidence=Math.min(confidence,AI_CAP)
 const when=clean(x.when||'',25,true),speaker=clean(x.speaker||'',60,true)
 const key=clean(x.key||'',120,true)||fnv(kind+'|'+source.ref+'|'+JSON.stringify(x.payload)+'|'+quote)
 // by: who proposed it (the gateway passes the connection, never a value the AI typed). Only that proposer can withdraw it.
 const by=String((typeof x.by==='string'&&x.by.trim())||via||'老板登记').trim().slice(0,60)
 return {id,at:d,source,kind,payload:structuredClone(x.payload),quote,speaker,when,confidence,status:'open',decidedAt:'',result:null,key,via:String(via||'老板登记').slice(0,60),by}
}
// How the boss is written when he means himself. state.selfAliases adds the names he shows up as in chats.
const SELF_WORDS=['self','我','我自己','老板','老板自己','老板本人','本人']
function personOf(s,v,label='负责人'){
 if(!v)return ''
 ensure(typeof v==='string'&&v.length<=60,label+'写法不对')
 if(SELF_WORDS.includes(v.trim())||(s.selfAliases||[]).includes(v.trim()))return 'self'
 const direct=s.people.find(p=>p.id===v&&!p.left)
 if(direct)return direct.id
 const ids=[...new Set(Owner.mentions(s,v).found.flatMap(x=>x.ids))]
 // A colleague who left is named as such, not as someone unknown (D1 b).
 const gone=!ids.length&&s.people.find(p=>p.left&&(p.id===v.trim()||Owner.callNames(p).own.includes(v.trim())))
 ensure(!gone,'「'+v+'」已经离岗了，请改一下'+label)
 ensure(ids.length===1,ids.length?'「'+v+'」对应了几位同事，请改一下'+label:'没认出「'+v+'」是谁，请改一下'+label)
 return ids[0]
}
// Who a name in a chat is: 'self' (the boss), a person id, 'outside' (a client or supplier the boss confirmed), or ''
// when nobody or more than one person answers to it. Pure; rule parsing and the 「不认识的称呼」 count both use it.
// Names, nicknames and aliases count before derived forms (小蓝, 雀哥); colleagues who left are still known.
export function knownName(s,name){
 const n=typeof name==='string'?name.trim():''
 if(!n||n.length>60||!s)return ''
 if(SELF_WORDS.includes(n)||(Array.isArray(s.selfAliases)?s.selfAliases:[]).includes(n))return 'self'
 const people=Array.isArray(s.people)?s.people:[]
 const one=(list,key)=>{const hit=list.filter(p=>Owner.callNames(p)[key].includes(n));return hit.length===1?hit[0].id:hit.length?'?':''}
 for(const list of [people.filter(p=>!p.left),people.filter(p=>p.left)])for(const key of ['own','derived']){const v=one(list,key);if(v==='?')return '';if(v)return v}
 if((Array.isArray(s.memory)?s.memory:[]).some(m=>m?.contact&&(m.contact.name===n||(m.contact.aliases||[]).includes(n))))return 'outside'
 return ''
}
// A colleague's 上级: another colleague or the boss ('self'); '' clears it. The chain may not loop back to `me`.
function leadOf(s,v,me){
 if(v===''||v===null)return ''
 const id=personOf(s,v,'上级')
 ensure(id!==me,'上级不能是自己')
 for(let k=id,n=0;k&&k!=='self'&&n<60;n++){ensure(k!==me,'上级绕回到自己了，请换一位');k=s.people.find(p=>p.id===k)?.lead||''}
 return id
}
const teamOf=v=>clean(String(v??''),30,true)
function projectOf(s,v){
 if(!v)return ''
 ensure(typeof v==='string'&&v.length<=80,'项目写法不对')
 const direct=s.projects.find(p=>p.id===v||p.name===v)
 if(direct)return direct.id
 const ids=Owner.mentions(s,v).projects
 ensure(ids.length===1,'没认出项目「'+v+'」，请选一个')
 return ids[0]
}
const bodyOf=p=>typeof p.body==='string'&&p.body.trim()?p.body:typeof p.text==='string'?p.text:''
const dueFrom=(p,d)=>{
 if(p.due){ensure(isDate(p.due),'日期无效','due');return p.due}
 return typeof p.when==='string'&&p.when?Owner.when(p.when,d).due:''
}
// What a colleague promised, as a task title: 「老板，书墙小宅的材质意向板我明天下午发你」 → 「书墙小宅的材质意向板」.
// Owner.infer reads the boss's own wording (「X 明天把Y给我」) and mangles a first-person promise.
// s (optional): with it, a colleague's name at the start (「金哥，…」 when 金哥 is 金海豹) is someone being talked to, not the
// boss the promise was made to, and stays (dfix2). When what is left would mean less than the sentence (「我尽量这」), ''.
export function promiseTitle(text,s=null){
 let t=String(text||'').split('\n')[0].trim()
 // A greeting is cut only when it is one: 「白总，」 yes, 「向总包要…」 no (向总 is not someone being addressed, D4).
 let head=t
 for(let i=0;i<6;i++){
  const m=/^(?:(?:好的?|好嘞|收到|嗯+|行|可以|没问题|ok)[，,。.!！~～\s]*|(老板|领导|[\u4e00-\u9fa5]{1,2}(?:总|哥|姐))(?:[，,。.!！~～\s]+|$))/i.exec(t)
  if(!m||!m[0])break
  if(m[1]&&s&&!/^(?:老板|领导)$/.test(m[1])){const k=knownName(s,m[1]);if(k&&k!=='self')break}
  t=t.slice(m[0].length)
 }
 head=t
 // 「我下周三前把灯具清单发你」：句首的「我 + 时间 + 把」也去掉，只留东西本身。
 t=t.replace(/^我?(?:今天|明天|后天|今晚|明早|下?周[一二三四五六日天末]|下?星期[一二三四五六日天]|月底)?(?:上午|下午|晚上|中午)?(?:之?前)?(?:就|先)?(?:把|将)(?=.{2})/,'')
 t=t.replace(/[，,]?\s*我?(?:尽量)?(?:这|本)?(?:今天|明天|后天|今晚|明早|下?周[一二三四五六日天]|下?星期[一二三四五六日天])?(?:上午|下午|晚上|中午)?(?:之?前)?(?:马上|这就|稍后|晚点|回头|尽快|一会儿?)?(?:一起|一并|统一|都|再|也)?(?:就)?(?:发你们?|给你们?|发给你们?|交给你们?|发您|给您|发给您|做好|弄好|改好|出来|发过来|传给你们?|带过去|带去[^，。]*|送到[^，。]*|送过来|送去[^，。]*|寄到[^，。]*|寄过来|寄出|到货)[。.!！~～]*$/,'')
 // 「平面图第二版已经改好了，下午发群里」：做好了、稍后发的，只留东西本身。
 t=t.replace(/\s*(?:已经|都|基本)?(?:改好|做好|弄好|画好|出好|整理好|写好|做完|改完|画完|整理完)了[，,].*$/,'')
 t=t.replace(/[，,\s]*我$/,'').trim()
 // 「我尽量这」「我周四下午空」「…周三一起」: cut too far, the caller shows the sentence as it was said (dfix2).
 if(t!==head&&t.length>=2&&(/^我(?!们|司|方)/.test(t)||/[这那把将给跟和与在从向对的地得着尽量一起都再也就先还又]$/.test(t)))return head.slice(0,68)
 return t.length>=2?t.slice(0,68):''
}
// ---- Proposals that change something that already exists (SPEC2 3.3). Each one becomes the very command the boss
// would run by hand; c.say is the one-line preview, c.diff the 「原来 → 改成」 rows, c.before runs first in the same step.
const md=v=>v?Number(v.slice(5,7))+'月'+Number(v.slice(8))+'日':'没定'
const clip=(v,n)=>{const t=String(v||'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t}
const whoName=(s,k)=>k==='self'?'老板自己':s.people.find(p=>p.id===k)?.name||''
// task:t1 / work:w1 / t1 → the record a proposal is about.
export function inboxRef(s,ref){
 ensure(typeof ref==='string'&&ref.trim()&&ref.length<=90,'还没写是哪件事（ref 写成 task:<id> 或 work:<id>）')
 const v=ref.trim(),i=v.indexOf(':'),kind=i>0?v.slice(0,i):'',id=i>0?v.slice(i+1):v
 // The id of a proposal that is itself still in 待确认: it has no task or work id until the boss confirms it (D1 b).
 const open=(s.inbox||[]).find(x=>x.id===id&&x.status==='open')
 ensure(!open,'「'+clip(open?.payload?.title||open?.payload?.body||open?.payload?.name||'这件事',30)+'」还在待确认里，老板确认后才能改；等确认了再提')
 if(kind==='work'){
  const x=(s.dispatch?.work||[]).find(w=>w.id===id)
  ensure(x,'没找到这件事，可能已经删掉了')
  return {kind:'work',ref:'work:'+x.id,x,title:x.title,who:Dispatch.whoOf(s,x),owner:x.owner,project:x.project||''}
 }
 ensure(!kind||kind==='task','ref 要写成 task:<id> 或 work:<id>')
 const t=s.tasks.find(x=>x.id===id)
 const dead=!t&&(s.voided||[]).find(x=>x.id===id)
 // The boss reads this too: the title of what was voided, not its id (dfix2).
 ensure(!dead,'「'+clip(dead?.title||dead?.body||'这件事',30)+'」已经作废了')
 ensure(t,'没找到这件事，可能已经删掉了')
 return {kind:'task',ref:'task:'+t.id,t,w:Dispatch.forTask(s,t.id)||null,title:t.title,who:whoName(s,t.owner),owner:t.owner,project:t.project}
}
// 'skill:dining' / 'lesson:x' / a bare id / an exact title → {ref, title, family?}.
function skillOf(s,v){
 ensure(typeof v==='string'&&v.trim()&&v.length<=120,'还没写是哪条技能（skill）')
 const k=v.trim(),skills=s.practice?.skills||[],lessons=s.practice?.lessons||[]
 const live=f=>(f.versions||[]).find(x=>x.status==='试用')||f.versions?.[0]
 const fam=k.startsWith('skill:')?skills.find(f=>f.id===k.slice(6)):k.startsWith('lesson:')?null:skills.find(f=>f.id===k)||skills.find(f=>live(f)?.title===k)
 if(fam)return {ref:'skill:'+fam.id,title:live(fam)?.title||fam.id,family:fam}
 const les=k.startsWith('lesson:')?lessons.find(x=>x.id===k.slice(7)):k.startsWith('skill:')?null:lessons.find(x=>x.id===k)||lessons.find(x=>x.title===k)
 // An 经验 the AI proposed earlier that the boss has not confirmed yet (D1 b).
 const bare=k.replace(/^(?:skill|lesson):/,'')
 const open=!les&&(s.inbox||[]).find(x=>x.status==='open'&&x.kind==='lesson'&&(x.id===bare||[x.payload?.title,x.payload?.problem,x.payload?.text].some(t=>typeof t==='string'&&t.trim()===bare)))
 ensure(!open,'技能「'+clip(bare,30)+'」还在待确认里（'+(open?.id||'')+'），老板确认后再提')
 ensure(les,'没找到技能「'+clip(k,30)+'」，先看一下技能目录里的 id')
 return {ref:'lesson:'+les.id,title:les.title||clip(les.said,30)}
}
const resultNames=v=>{
 if(v===undefined||v===null)return []
 ensure(Array.isArray(v)&&v.length<=9,'一次最多交回 9 个文件')
 return v.map(n=>{ensure(typeof n==='string'&&n.trim()&&n.length<=170&&!/[\/\\:\u0000-\u001f]/.test(n)&&!/^\.+$/.test(n.trim()),'文件名只写成果目录里的文件名，不带路径');return n.trim()})
}
function changeCommand(s,x,p,d){
 const from=x.source?.name||({ai:'助手',agent:'我的 AI'})[x.source?.kind]||'AI'
 const text=k=>typeof p[k]==='string'?p[k].trim():''
 switch(x.kind){
  case 'review':{
   const r=inboxRef(s,p.ref),verdict=p.verdict,reason=text('reason')
   ensure(verdict==='pass'||verdict==='return','verdict 只能是 pass（验收通过）或 return（退回修改）')
   if(verdict==='return')ensure(reason,'退回修改要写原因（reason）')
   const by=r.who?'（'+r.who+'交回的）':''
   if(r.kind==='task'){
    ensure(!r.t.finished,'这件事已经办完了')
    ensure(r.t.state==='待验收'&&r.t.evidence,'这件事现在是「'+r.t.state+'」，还没有等验收的结果')
    if(verdict==='pass')return {type:'o-approve',id:r.t.id,say:'验收通过「'+clip(r.title,30)+'」'+by,diff:[['状态','待验收','已完成']]}
    return {type:'o-return',id:r.t.id,body:clean(reason,900),...(r.t.sent?{before:[{type:'o-mark-sent',id:r.t.id,undo:true}]}:{}),say:'退回修改「'+clip(r.title,30)+'」'+by+'，原因：'+clip(reason,40),full:reason,diff:[['状态','待验收','进行中（退回修改）']]}
   }
   ensure(r.x.status==='review'||verdict==='return'&&r.x.status==='blocked','这张派活单还没交回，不能验收或退回')
   if(verdict==='pass'){ensure(r.x.status==='review','对方说遇到了困难，还没有可以验收的结果');return {type:'d-accept',id:r.x.id,say:'验收通过「'+clip(r.title,30)+'」'+by,diff:[['状态','待验收','已收好']]}}
   return {type:'d-back',id:r.x.id,body:clean(reason,800),say:'退回修改「'+clip(r.title,30)+'」'+by+'，原因：'+clip(reason,40),full:reason,diff:[['状态',Dispatch.stage(r.x),'等对方改']]}
  }
  case 'update':{
   const r=inboxRef(s,p.ref),want={}
   if(text('due')){ensure(isDate(p.due),'日期要写成 2026-12-24 这样','due');want.due=p.due}
   if(text('owner'))want.owner=personOf(s,p.owner)
   if(text('title'))want.title=clean(p.title,140)
   if(text('body'))want.body=clean(p.body,20000)
   if(text('project'))want.project=projectOf(s,p.project)
   ensure(Object.keys(want).length,'没写要改什么（可以改 due、owner、title、body、project）')
   const pn=k=>s.projects.find(v=>v.id===k)?.name||'不挂项目'
   const diff=[]
   if(r.kind==='task'){
    const t=r.t
    ensure(!t.finished,'这件事已经办完了')
    const assign={},edit={}
    if(want.owner&&want.owner!==t.owner){assign.owner=want.owner;diff.push(['负责人',whoName(s,t.owner),whoName(s,want.owner)])}
    if(want.due&&want.due!==t.due){assign.due=want.due;diff.push(['截止日',md(t.due),md(want.due)])}
    if(want.title&&want.title!==t.title){edit.title=want.title;diff.push(['标题',clip(t.title,30),clip(want.title,30)])}
    if(want.body&&want.body!==(t.description||'')){edit.body=want.body;diff.push(['要求',clip(t.description,30)||'没写',clip(want.body,30)])}
    if(want.project&&want.project!==t.project){edit.project=want.project;diff.push(['项目',pn(t.project),pn(want.project)])}
    ensure(diff.length,'和原来一样，没有要改的')
    if(Object.keys(assign).length)ensure(t.state!=='待验收','这件事在等你验收，先验收或退回，再改负责人和日期')
    const say='改「'+clip(t.title,30)+'」：'+diff.map(([k,a,b])=>k+' '+a+' → '+b).join('；')
    const ed=Object.keys(edit).length?{type:'o-edit',id:t.id,...edit}:null,as=Object.keys(assign).length?{type:'o-assign',id:t.id,...assign}:null
    return as?{...as,...(ed?{before:[ed]}:{}),say,diff,full:edit.body||''}:{...ed,say,diff,full:edit.body||''}
   }
   const w=r.x
   ensure(w.status==='waiting','这张派活单已经交回或结束了，不能再改')
   ensure(!want.project||want.project===w.project,'派活单不能换项目，请撤回后重新派')
   const edit={}
   if(want.owner&&want.owner!==w.owner){ensure(want.owner!=='self','派活单不能改成老板自己，请撤回后记成自己的待办');diff.push(['负责人',r.who||'没定',whoName(s,want.owner)])}
   if(want.due&&want.due!==w.due){edit.due=want.due;diff.push(['约定日期',md(w.due),md(want.due)])}
   if(want.title&&want.title!==w.title){edit.title=want.title;diff.push(['标题',clip(w.title,30),clip(want.title,30)])}
   if(want.body&&want.body!==(w.body||'')){edit.body=want.body;diff.push(['要求',clip(w.body,30)||'没写',clip(want.body,30)])}
   ensure(diff.length,'和原来一样，没有要改的')
   const say='改「'+clip(w.title,30)+'」：'+diff.map(([k,a,b])=>k+' '+a+' → '+b).join('；')
   const ed=Object.keys(edit).length?{type:'d-edit',id:w.id,...edit}:null
   if(want.owner&&want.owner!==w.owner)return {type:'d-reassign',id:w.id,owner:want.owner,...(ed?{before:[ed]}:{}),say,diff,full:edit.body||''}
   return {...ed,say,diff,full:edit.body||''}
  }
  case 'mark':{
   const r=inboxRef(s,p.ref),a=p.action,said=text('text')
   ensure(['sent','nudged','received','cancel'].includes(a),'action 只能是 sent（已发出）、nudged（已催）、received（记下对方交回的内容）、cancel（作废）')
   if(a==='received')ensure(said,'记下对方交回的内容，要写交回了什么（text）')
   const name='「'+clip(r.title,30)+'」'
   if(r.kind==='task'){
    const t=r.t,w=r.w&&r.w.status==='waiting'?r.w:null
    ensure(!t.finished,'这件事已经办完了')
    if(a==='sent'){ensure(t.owner!=='self','老板自己的事不用发消息');if(w)return {type:'d-mark-sent',id:w.id,say:'记下'+name+'的消息已经发给'+r.who,diff:[['消息','还没发','已发出']]};ensure(!t.sent,'已经记过发出了');return {type:'o-mark-sent',id:t.id,say:'记下'+name+'的消息已经发给'+r.who,diff:[['消息','还没发','已发出']]}}
    if(a==='nudged'){ensure(t.owner!=='self','老板自己的事不用催');return {type:r.w?'d-nudge':'o-nudge',id:r.w?r.w.id:t.id,say:'记下今天催过'+r.who+name}}
    if(a==='received'){
     ensure(t.state!=='待验收','这件事已经交回了，在等你验收')
     const c=w?{type:'d-record',id:w.id,text:clean(said,20000)}:{type:'o-result',id:t.id,body:clean(said,20000)}
     return {...c,say:'记下'+(r.who||'对方')+'交回'+name+'的内容，等你验收：'+clip(said,40),full:said,diff:[['状态',t.state,'待验收']]}
    }
    return {type:'o-cancel',id:t.id,reason:clean(said,300,true),say:'作废'+name+(said?'，原因：'+clip(said,30):'')+'（可以在「已作废」里恢复）',diff:[['状态',t.state,'已作废']]}
   }
   const w=r.x
   ensure(Dispatch.live(w),'这张派活单已经结束了')
   if(a==='sent'){ensure(w.status==='waiting'&&!w.sent,w.sent?'已经记过发出了':'这张派活单现在不用发');return {type:'d-mark-sent',id:w.id,say:'记下'+name+'的消息已经发给'+r.who,diff:[['消息','还没发','已发出']]}}
   if(a==='nudged')return {type:'d-nudge',id:w.id,say:'记下今天催过'+r.who+name}
   if(a==='received'){ensure(w.status==='waiting','这件事已经交回了，在等你验收');return {type:'d-record',id:w.id,text:clean(said,4000),say:'记下'+(r.who||'对方')+'交回'+name+'的内容，等你验收：'+clip(said,40),full:said,diff:[['状态',Dispatch.stage(w),'待验收']]}}
   ensure(w.status==='waiting','已经交回了，先验收或退回')
   return {type:'d-close',id:w.id,reason:clean(said,300,true),say:(Dispatch.waitOf(w)?'不再等'+name:'撤回'+name+'这张派活单')+(said?'，原因：'+clip(said,30):''),diff:[['状态',Dispatch.stage(w),'已撤回']]}
  }
  case 'result':{
   const r=inboxRef(s,p.ref),said=text('text')||text('body')
   ensure(said,'写一句做完了什么（text）')
   const names=resultNames(p.files)
   const blobs=Array.isArray(p.blobs)?p.blobs.filter(b=>b&&typeof b.id==='string'&&/^blob_[a-zA-Z0-9_-]+$/.test(b.id)&&typeof b.name==='string'&&b.name.trim()).slice(0,9).map(b=>({id:b.id,name:b.name.trim().slice(0,170)})):[]
   const sk=p.skill?skillOf(s,p.skill):null
   const body=[from+'做完交回：'+said,sk?'用了技能「'+sk.title+'」':'',names.length&&!blobs.length?'文件在成果目录里：'+names.join('、'):''].filter(Boolean).join('\n')
   const files=blobs.length?blobs:names.map(n=>({name:n}))
   const say='记下'+from+'做完'+'「'+clip(r.title,30)+'」的成果，等你验收：'+clip(said,40)+(files.length?'（附 '+files.length+' 个文件：'+clip(files.map(f=>f.name).join('、'),40)+'）':'')
   if(r.kind==='task'){
    const t=r.t,w=r.w&&r.w.status==='waiting'?r.w:null
    ensure(!t.finished,'这件事已经办完了')
    ensure(t.state!=='待验收','这件事已经交回了，在等你验收')
    if(w)return {type:'d-record',id:w.id,text:clean(clip(body,4000),4000),...(blobs.length?{files:blobs}:{}),say,full:said,diff:[['状态',t.state,'待验收']]}
    ensure((blobs.length||names.length)<=1,'这件事一次只能附 1 个文件，多个文件请打包成一个 zip')
    return {type:'o-result',id:t.id,body:clip(body,20000),...(blobs[0]?{file:blobs[0].id,filename:blobs[0].name}:{}),say,full:said,diff:[['状态',t.state,'待验收']]}
   }
   ensure(r.x.status==='waiting','这件事已经交回了，在等你验收')
   return {type:'d-record',id:r.x.id,text:clean(clip(body,4000),4000),...(blobs.length?{files:blobs}:{}),say,full:said,diff:[['状态',Dispatch.stage(r.x),'待验收']]}
  }
  case 'skill-use':{
   const how={helped:'up',partly:'cite',wrong:'down'}[p.outcome]
   ensure(how,'outcome 只能是 helped（帮上了）、partly（部分有用）、wrong（这次不对）')
   const sk=skillOf(s,p.skill),on=text('ref')?inboxRef(s,p.ref):null,note=text('note')
   const said={up:'帮上了忙',cite:'部分有用',down:'这次不对'}[how]
   return {type:'sk-use',how,refs:[sk.ref],note:clean(clip([how==='cite'?'部分有用':'',note].filter(Boolean).join('：'),300),300,true),who:clip(from,40),project:on?.project||'',
    say:'记一次做法使用：「'+clip(sk.title,30)+'」'+said+(on?'（用在「'+clip(on.title,20)+'」上）':'')+(note?'：'+clip(note,30):''),full:note}
  }
  case 'case':{
   const problem=text('problem'),approach=text('approach')||text('fix'),result=text('result')
   ensure(problem,'写一下遇到的问题（problem）');ensure(approach,'写一下怎么做的（approach）');ensure(result,'写一下结果怎样（result）')
   const sk=p.skill?skillOf(s,p.skill):null,project=projectOf(s,text('project'))
   if(sk?.family){
    const pid=project||sk.family.project
    ensure(pid,'给做法补案例要写是哪个项目（project）')
    // The boss confirming it in 待确认 is the check: the case is kept as 已核实 and AI can read it from now on.
    return {type:'sk-record',skill:sk.family.id,project:pid,purpose:sk.family.purpose||(sk.family.versions||[])[0]?.purpose,who:'self',problem:clean(problem,800),fix:clean(approach,900),result:clean(result,1200),edge:clean(text('edge')||'待补：哪些情况不适用',350),locator:clean(from+'整理 · '+d,300),
     confirmed:true,author:clean(from,40),share:!sk.family.project,
     say:'给做法「'+clip(sk.title,24)+'」补一个案例（'+(s.projects.find(v=>v.id===pid)?.name||'')+'，确认就算你核实过，AI 以后能读到）：'+clip(problem,36),full:problem+'\n做法：'+approach+'\n结果：'+result}
   }
   const said=problem+'。做法：'+approach+'。结果：'+result
   return {type:'sk-note',text:clean(clip(said,600),600),project,do:[clip(approach,200)],source:{kind:x.source?.kind||'agent',ref:clip(x.source?.ref||x.id,120),name:clip(from,60)},
    say:'记一条经验'+(project?'（'+(s.projects.find(v=>v.id===project)?.name||'')+'）':'')+'：'+clip(problem,36)+(sk?'；「'+clip(sk.title,20)+'」本身是一条经验，案例挂不上去，就单独记一条':''),full:said}
  }
  case 'person-update':{
   const who=text('who')||text('id')||text('name')
   ensure(who,'还没写是谁（who 写同事的名字或 id）')
   const id=personOf(s,who,'同事')
   ensure(id!=='self','老板自己的称呼请用 alias 提议（is 写 self）')
   const a=s.people.find(v=>v.id===id)
   const set=p.set&&typeof p.set==='object'&&!Array.isArray(p.set)?p.set:{}
   const str=k=>typeof set[k]==='string'?set[k].trim():undefined
   const diff=[],staff={}
   if(str('name')){const v=clean(str('name'),80);if(v!==a.name){ensure(!s.people.some(o=>o.id!==a.id&&!o.left&&o.name===v),'已经有一位叫「'+v+'」的同事');staff.name=v;diff.push(['名字',a.name,v])}}
   if(str('role')){const v=clean(str('role'),50);if(v!==(a.role||'')){staff.role=v;diff.push(['岗位',a.role||'没写',v])}}
   if(str('team')!==undefined){const v=teamOf(str('team'));if(v!==(a.team||'')){staff.team=v;diff.push(['组',a.team||'没分组',v||'没分组'])}}
   if(set.lead!==undefined&&set.lead!==null){ensure(typeof set.lead==='string','lead 写上级的名字或 id，老板自己写 self');const v=leadOf(s,set.lead.trim(),a.id);if(v!==(a.lead||'')){staff.lead=v;diff.push(['上级',whoName(s,a.lead)||'没写',whoName(s,v)||'没写'])}}
   if(set.addAliases!==undefined){
    ensure(Array.isArray(set.addAliases)&&set.addAliases.length<=12&&set.addAliases.every(v=>typeof v==='string'),'addAliases 写成称呼的列表')
    const own=Owner.callNames(a).own,old=Array.isArray(a.aliases)?a.aliases:[]
    const add=[...new Set(set.addAliases.map(v=>v.trim()).filter(v=>v&&!own.includes(v)))]
    if(add.length){staff.aliases=aliasList(s,[...old,...add],a.id);diff.push(['称呼',old.join('、')||'没有',staff.aliases.join('、')])}
   }
   let leave=null
   if(set.left===true){
    const open=s.projects.filter(v=>!v.closed&&v.owner===a.id).length+s.tasks.filter(t=>!t.finished&&t.owner===a.id).length
    const next=typeof set.transferTo==='string'&&set.transferTo.trim()?personOf(s,set.transferTo.trim(),'接手人'):''
    ensure(next||!open,a.name+'手上还有 '+open+' 件没做完的事或项目，要写交接给谁（transferTo）')
    ensure(next!==a.id,'接手人不能是要离岗的人自己')
    leave={type:'transfer',id:a.id,next:next||'self',confirm:true}
    diff.push(['状态','在岗','离岗'+(open?'（手上 '+open+' 件交给'+whoName(s,next)+'）':'')])
   }
   ensure(diff.length,'和原来一样，没有要改的')
   const ed=Object.keys(staff).length?{type:'staff',id:a.id,name:a.name,role:a.role||'未设岗位',...staff}:null
   const say='改同事「'+a.name+'」：'+diff.map(([k,o,n])=>k+' '+o+' → '+n).join('；')
   return leave?{...leave,...(ed?{before:[ed]}:{}),say,diff}:{...ed,say,diff}
  }
  case 'alias':{
   const name=text('name')||text('alias')
   ensure(name,'还没写聊天里的称呼（name）')
   ensure(name.length>=2&&name.length<=20,'称呼要 2 到 20 个字')
   const is=text('is')||text('who')
   ensure(is,'还没写这是谁（is 写同事的名字或 id，老板自己写 self）')
   const to=personOf(s,is,'同事'),self=s.selfAliases||[]
   const other=s.people.find(o=>!o.left&&o.id!==to&&Owner.callNames(o).own.includes(name))
   if(to==='self'){
    ensure(!self.includes(name)&&!SELF_WORDS.includes(name),'已经是这样了：「'+name+'」就是老板自己')
    ensure(!other,'称呼「'+name+'」已经归了'+(other?.name||'')+'，要改先把它从'+(other?.name||'')+'那里去掉')
    return {type:'self-alias',add:[name],say:'以后聊天里的「'+name+'」就是老板自己',diff:[['老板自己的称呼',self.join('、')||'没有',[...self,name].join('、')]]}
   }
   const a=s.people.find(v=>v.id===to)
   ensure(!Owner.callNames(a).own.includes(name),'已经是这样了：「'+name+'」就是'+a.name)
   ensure(!self.includes(name),'称呼「'+name+'」已经归了老板自己')
   ensure(!other,'称呼「'+name+'」已经归了'+(other?.name||'')+'，要改先把它从'+(other?.name||'')+'那里去掉')
   const old=Array.isArray(a.aliases)?a.aliases:[]
   return {type:'alias',id:a.id,add:[name],say:'以后聊天里的「'+name+'」就是'+a.name,diff:[[a.name+'的称呼',old.join('、')||'没有',[...old,name].join('、')]]}
  }
  case 'project-update':{
   const which=text('project')||text('id')||text('name')
   ensure(which,'还没写是哪个项目（project 写项目名或 id）')
   // projectOf first: on an empty list find() never calls it, and a 新建 still in 待确认 must say so (D1).
   const pid=projectOf(s,which),a=s.projects.find(v=>v.id===pid)
   ensure(a,'没认出项目「'+which+'」，请选一个')
   ensure(!a.closed,'「'+a.name+'」'+endedWord(s,'已经交付了')+'，要改请老板先在项目页重新打开')
   const set=p.set&&typeof p.set==='object'&&!Array.isArray(p.set)?p.set:{}
   const str=k=>typeof set[k]==='string'?set[k].trim():undefined
   const diff=[],edit={}
   if(str('name')){const v=clean(str('name'),65);if(v!==a.name){ensure(!s.projects.some(o=>o.id!==a.id&&o.name===v),'已经有叫「'+v+'」的项目');edit.name=v;diff.push(['名称',a.name,v])}}
   if(str('phase')){const v=str('phase');const all=phasesOf(s);ensure(all.includes(v)||v===a.phase,'阶段只能选：'+all.join('、'));if(v!==a.phase){edit.phase=v;diff.push(['阶段',a.phase||'没写',v])}}
   if(str('client')!==undefined){const v=clean(str('client'),60,true);if(v!==(a.client||'')){edit.client=v;diff.push(['客户',a.client||'没写',v||'没写'])}}
   if(str('type')){const v=clean(str('type'),35);if(v!==(a.type||'')){edit.category=v;diff.push(['类型',a.type||'没写',v])}}
   if(str('brief')){const v=clean(str('brief'),20000);if(v!==(a.brief||'')){edit.brief=v;diff.push(['说明',clip(a.brief,30)||'没写',clip(v,30)])}}
   const close=set.closed===true
   if(close)diff.push(['状态','进行中',endedWord(s,'已交付')])
   ensure(diff.length,'和原来一样，没有要改的')
   const ed=Object.keys(edit).length?{type:'project',id:a.id,name:a.name,category:a.type||'其他',phase:a.phase||phasesOf(s)[0],size:a.size??null,style:a.style||'',palette:a.palette||'',brief:a.brief||'',owner:a.owner||'self',next:a.next||'',art:Number.isInteger(a.art)?a.art:0,...edit}:null
   const say='改项目「'+a.name+'」：'+diff.map(([k,o,n])=>k+' '+o+' → '+n).join('；')
   if(close){
    const summary=clean(clip(str('summary')||edit.brief||a.brief||'按'+from+'的提议标记交付',1600),1600)
    return {type:'deliver',project:a.id,summary,...(ed?{before:[ed]}:{}),say,diff,full:edit.brief||''}
   }
   return {...ed,say,diff,full:edit.brief||''}
  }
 }
 throw Error('不支持这类提议')
}
// Map each kind onto an existing command. No business rule is duplicated here.
export function inboxCommand(s,x,d,patch){
 // Stored data that is not a proposal any more (payload null, a list, a string) is never confirmed into anything (dfix2).
 ensure(x&&x.payload&&typeof x.payload==='object'&&!Array.isArray(x.payload),INBOX_BROKEN)
 const p={...x.payload,...(patch&&typeof patch==='object'&&!Array.isArray(patch)?patch:{})}
 if(inboxChangeKinds.includes(x.kind))return changeCommand(s,x,p,d)
 const body=bodyOf(p)||x.quote
 const from=[x.source.name,x.speaker].filter(Boolean).join(' · ')||'待确认'
 switch(x.kind){
  case 'waiting':{
   // 别人答应我的事 → 等对方 (d-wait): nothing to send, the chat message's day is the day they promised it.
   // A colleague is kept under his name; a client or supplier is kept by the name as written, no staff record needed.
   ensure(body,'还没写等什么')
   let owner=p.owner?personOf(s,p.owner):(()=>{try{return personOf(s,p.who)}catch{return ''}})()
   // A name the workbench knows another way (a colleague's alias, the boss's own chat name) is that person, not 外部.
   if(!owner&&typeof p.who==='string'){const k=knownName(s,p.who);if(k==='self'||k&&s.people.some(q=>q.id===k&&!q.left))owner=k}
   // A new colleague who is himself still in 待确认 is not 外部 either: the item waits for him (inboxWhat says so).
   if(!owner&&!p.owner&&typeof p.who==='string'&&(s.inbox||[]).some(v=>v.status==='open'&&v.kind==='person'&&!v.payload?.id&&v.payload?.outside!==true&&String(v.payload?.name||'').trim()===p.who.trim()))ensure(false,'没认出「'+p.who.trim()+'」是谁，请改一下负责人')
   // The boss himself (a selfAliases name the rules did not know yet when they read the chat) is never 「外部」 (D5).
   ensure(owner!=='self','「'+clip(String(p.owner||p.who||''),20)+'」是老板自己，这不是等别人交的事；要记成老板自己的待办，请改成 task')
   const who=owner?'':clean(String(p.who||x.speaker||'对方').slice(0,40),40)
   const project=projectOf(s,p.project),due=dueFrom(p,d)
   const what=who?body.replace(new RegExp('^等'+who.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[：:，,\\s]*'),''):body
   const title=p.title||promiseTitle(what,s)||what.split('\n')[0].slice(0,68)
   const said=/^你答应/.test(what)?what:'你答应的：'+what
   const at=String(x.when||'').slice(0,10),on=isDate(at)&&at<=d?at:d,w=Owner.when(what,on),named=due||(w.due>=d&&!w.issue&&w.hits.some(h=>h.kind==='due'||h.kind==='guess')&&Date.parse(w.due)-Date.parse(d)<=365*864e5?w.due:'')
   return {type:'d-wait',...(owner?{owner}:{who}),project,title:clean(title,120),body:clean(said,20000),on,...(named?{due:named}:{})}
  }
  case 'task':{
   ensure(body,'还没写要做什么')
   const owner=personOf(s,p.owner)
   const project=projectOf(s,p.project),due=dueFrom(p,d)
   const title=p.title||''
   const said=body,on=String(x.when||'').slice(0,10),heard=owner&&owner!=='self'&&isDate(on)&&on<d?{heard:on}:{}   // 「明天给我」 counts from the day it was said
   // No 截止日 in the proposal: the work order still needs one (tomorrow), but the preview says it was not in the chat (dfix2).
   const guess=due?'':Owner.infer(s,body,heard.heard||d,{owner}).latest
   if(owner&&owner!=='self'&&!project)return {type:'d-send',kind:'task',owner,project:'',title:clean(title||Owner.infer(s,body,d,{owner}).title||body.split('\n')[0].slice(0,68),120),body:clean(said,20000),due:due||(guess>=d?guess:shift(d,1)),...(due?due<d?{late:true}:{}:{dueGuess:true}),...heard}
   return {type:'o-entry',owner,project,due:owner?due:'',body:said,...(title?{title:clean(title,120)}:{}),...heard}
  }
  case 'decision':{
   ensure(body,'还没写定了什么');const project=projectOf(s,p.project)
   return project?{type:'note',project,body,source:'老板决定'}:{type:'memory-add',text:body,tags:['决定'],source:{kind:x.source.doc?'doc':x.source.kind,name:from}}
  }
  case 'requirement':{
   ensure(body,'还没写客户要求');const project=projectOf(s,p.project)
   ensure(project,'客户要求要记到一个项目上，请选项目')
   return {type:'note',project,body,source:'客户要求'}
  }
  case 'lesson':{
   const src=p.source&&typeof p.source==='object'?p.source:{kind:'inbox',ref:x.source.ref||x.id,name:from}
   // What the boss wrote in 改一下 wins over the proposal's own sentence (JRN-5). Once he rewrote it,
   // the title, kind and checklist guessed from the old sentence no longer fit and are dropped.
   const own=patch&&typeof patch==='object'&&!Array.isArray(patch)?patch:{},o=x.payload||{}
   const was={problem:o.problem||o.text||'',fix:o.fix||'',text:o.text||o.problem||''}
   const wrote=Object.keys(was).some(k=>typeof own[k]==='string'&&own[k].trim()&&own[k].trim()!==String(was[k]).trim())
   const q=wrote?own:p
   const said=wrote?own.problem||own.text||was.problem||body:p.text||p.problem||body
   const fix=wrote?(own.fix===undefined?o.fix:own.fix):p.fix
   return {type:'sk-note',text:clean(String(said),600),project:projectOf(s,p.project),...(q.kind?{kind:q.kind}:{}),...(q.title?{title:q.title}:{}),...(q.when?{when:q.when}:{}),do:q.do||(fix?[fix]:[]),dont:p.dont||(p.edge?[p.edge]:[]),checklist:q.checklist||[],...(q.tags?{tags:q.tags}:{}),source:src}
  }
  case 'person':{
   const aliases=(Array.isArray(p.aliases)?p.aliases:p.alias?[p.alias]:[]).filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim())
   const known=p.id&&s.people.find(v=>v.id===p.id)
   // A staff list that names a known colleague's job fills in the job too (it used to keep only the nicknames).
   const role=typeof p.role==='string'?p.role.trim():''
   // A client or supplier has no staff record: kept as a 外部联系人 in long-term memory, so chats can recognise the name.
   if(p.outside===true){
    const name=clean(String(p.name||'').trim(),40),said=bodyOf(p)
    const text=clip('外部联系人 '+name+(role?'（'+role+'）':'')+(aliases.length?'，聊天里也叫'+aliases.join('、'):'')+(said?'：'+said:''),500)
    return {type:'memory-add',text,tags:['外部联系人'],contact:{name,aliases:aliases.slice(0,8),...(role?{role:clip(role,30)}:{})},source:{kind:x.source.doc?'doc':x.source.kind,name:from}}
   }
   const extra={...(typeof p.team==='string'?{team:teamOf(p.team)}:{}),...(typeof p.lead==='string'&&p.lead.trim()?{lead:leadOf(s,p.lead.trim(),known?.id||'')}:{})}
   const more=known&&(role&&role!==known.role||extra.team!==undefined&&extra.team!==(known.team||'')||extra.lead&&extra.lead!==(known.lead||''))
   if(more)return {type:'staff',id:known.id,name:known.name,role:clean(role||known.role||'未设岗位',50),aliases:[...new Set([...(known.aliases||[]),...aliases])],...extra}
   if(known)return {type:'alias',id:known.id,add:aliases}
   return {type:'staff',name:clean(p.name||'',80),role:clean(role,50,true)||'未设岗位',aliases,...extra}
  }
  case 'project':{
   const known=p.id&&s.projects.find(v=>v.id===p.id)
   if(known)return {type:'note',project:known.id,body:clean(p.brief||body,3000),source:'项目信息'}
   // A finished project from an old list goes in as 已交付, not as a new one in 需求沟通 (CVB-5).
   if(p.done===true||p.closed){
    // A date, or only a year (2024) when that is all the list says; nothing known stays unknown, never today (F2).
    const closed=isDate(p.closed)&&p.closed<=d||/^\d{4}$/.test(p.closed)&&p.closed<=d.slice(0,4)?p.closed:''
    return {type:'past',name:p.name,closed,category:clean(String(p.category||'').slice(0,35),35,true)||'其他',summary:clean(String(p.brief||'').slice(0,1600),1600,true),art:s.projects.length%6}
   }
   // Saved before dfix2: a row of an old list whose 状态 (or, with none, 备注) says it stopped — 中止、甲方取消 — never
   // becomes a project in progress, whichever version proposed it.
   const why=x.source?.doc&&stoppedRow(x.quote||p.brief)
   ensure(!why,'表格里这一行写着「'+why+'」，项目没做下去，不能登记成进行中的项目；请放弃这条')
   return {type:'o-project',name:p.name,brief:p.brief||''}
  }
  case 'asset':return {type:'asset',project:projectOf(s,p.project),kind:kinds.includes(p.kind)?p.kind:designFirm(s)?'风格笔记':'材料',title:p.title||'',room:p.room||(designFirm(s)?'未分空间':''),ver:p.ver||'01',body:p.body||x.quote||'',avoid:p.avoid||'再次使用前，先核对尺寸、数量和条件是否一样。',rights:modes.includes(p.rights)?p.rights:'内部复用',path:p.path||'',file:'',filename:''}
  case 'memory':return {type:'memory-add',text:p.text||body,tags:p.tags||[],weight:p.weight,source:{kind:x.source.doc?'doc':x.source.kind,name:from}}
 }
 throw Error('不支持这类提议')
}
// 「项目：住宅样板戊；状态：中止；备注：甲方取消」 (a table row as stored in a proposal) → the stop word it says, or ''.
function stoppedRow(text){
 const cells=String(text||'').split('；').map(c=>{const i=c.indexOf('：');return i>0?[c.slice(0,i).trim(),c.slice(i+1).trim()]:null}).filter(Boolean)
 const status=cells.find(([k,v])=>/^(?:状态|阶段|进度|项目状态)$/.test(k)&&v)
 const said=status?[status]:cells.filter(([k,v])=>/备注|说明|情况|原因|status|note/i.test(k)&&v)
 const hit=said.find(([,v])=>Owner.stopped(v))
 return hit?clip(hit[1],20):''
}
// What will happen if the boss confirms, in one plain sentence.
// A project the proposal names but the library does not have yet: 改一下 can create it in the same step (JRN-2).
function freshProject(s,patch){
 const v=patch&&typeof patch==='object'&&typeof patch.newProject==='string'?patch.newProject.trim():''
 if(!v)return ''
 ensure(v.length<=65,'项目名最多 65 个字')
 ensure(!s.projects.some(p=>p.name===v),'已经有「'+v+'」这个项目，直接选它')
 return v
}
// The project a proposal names (payload.project) when no project in the library matches it.
export function inboxNewProject(s,x){
 const v=typeof x?.payload?.project==='string'?x.payload.project.trim():''
 if(!v||v.length>65||s.projects.some(p=>p.id===v||p.name===v))return ''
 try{return Owner.mentions(s,v).projects.length?'':v}catch{return v}
}
const PREVIEW_MAX=40
// A program error (not one of the plain-words checks) never reaches the boss or the AI as it is (D1 c): one sentence
// instead, and the error itself goes to the log the server hooks in with onInboxTrouble.
export const INBOX_BROKEN='这条现在看不了，请放弃后让 AI 重提'
export const INBOX_CHECK_BROKEN='这条现在检查不了（工作台出了内部问题，已记下）；请换个写法再提，或告诉老板'
let inboxTroubleHook=null
export function onInboxTrouble(fn){inboxTroubleHook=typeof fn==='function'?fn:null}
export function inboxFault(e){return !(e instanceof Error)||e.constructor!==Error||!/[\u4e00-\u9fa5]/.test(String(e.message||''))}
export function inboxWords(e,x,said=INBOX_BROKEN){
 if(!inboxFault(e))return String(e.message)
 try{inboxTroubleHook?.(e,{kind:x?.kind||'',id:x?.id||''})}catch{}
 return said
}
// 「（要先确认新增的「茶室样例甲」，这条才能确认）」: the same words in finish_job, propose, list_inbox and the card (D1 d).
export const inboxWaitNote=names=>'要先确认新增的「'+names.join('」「')+'」，这条才能确认'
export function inboxPreview(s,x,d,patch){
 try{return previewOf(s,x,d,patch)}catch(e){return {ok:false,broken:true,text:inboxWords(e,x)}}
}
function previewOf(s,x,d,patch){
 if(!x?.payload||typeof x.payload!=='object'||Array.isArray(x.payload))return {ok:false,broken:true,text:INBOX_BROKEN}
 let c,st=s,fresh=''
 try{
  fresh=freshProject(s,patch)
  if(fresh){st={...s,projects:[{id:'__new',name:fresh,closed:'',refs:[]},...s.projects]};patch={...patch,project:'__new'};delete patch.newProject}
  c=inboxCommand(st,x,d,patch)
 }catch(e){
  if(inboxFault(e))return {ok:false,broken:true,text:inboxWords(e,x)}
  const wait=waitingOn(s,x,e),whole=/^表格里这一行/.test(e.message)
  return {ok:false,text:(whole?'':'还缺信息：')+(wait.length?inboxWaitNote(wait):e.message),...(wait.length?{waitFor:wait}:{})}
 }
 if(inboxChangeKinds.includes(x.kind)){
  const full=String(c.full||''),warn=c.type==='o-assign'&&c.due&&c.due<d||c.type==='d-edit'&&c.due&&c.due<d?'日期待核对：'+Owner.echo(c.due,d).replace(/（.+）/,'')+'已经过去':''
  return {ok:true,text:c.say,command:c,change:true,diff:c.diff||[],...(full.length>PREVIEW_MAX?{cut:true,full,size:full.length}:{}),...(warn?{warn}:{})}
 }
 const pn=k=>st.projects.find(p=>p.id===k)?.name||'',un=k=>k==='self'?'老板自己':s.people.find(p=>p.id===k)?.name||''
 const due=c.due?'，'+Owner.echo(c.due,d).replace(/（.+）/,'')+'交':''
 let cut=false
 const short=t=>{const v=String(t||'');if(v.length>PREVIEW_MAX){cut=true;return v.slice(0,PREVIEW_MAX-1)+'…'}return v}
 // Everything that will be stored, so the card can show what the one-line preview leaves out (SEC-2).
 const main=c.type==='d-send'||c.type==='d-wait'?c.body:c.type==='memory-add'||c.type==='sk-note'?c.text:c.type==='o-entry'||c.type==='note'?c.body:''
 const text=(fresh?'新建项目「'+fresh+'」，':'')+inboxLine(c,short,pn,un,due,t=>endedWord(s,t))
 if((c.type==='d-send'||c.type==='d-wait')&&String(main).length>PREVIEW_MAX)cut=true
 const warn=c.type==='past'&&x.payload?.unsure?endedWord(s,'表格里没写状态，只按年份当作已交付，请核对'):c.dueGuess?'没写截止日，先按'+Owner.echo(c.due,d).replace(/（.+）/,'')+'记，请核对':c.due&&isDate(c.due)&&c.due<d?'日期待核对：'+Owner.echo(c.due,d).replace(/（.+）/,'')+'已经过去':''
 return {ok:true,text,command:c,...(cut?{cut:true,full:String(main||''),size:String(main||'').length}:{}),...(warn?{warn}:{}),...(fresh?{newProject:fresh}:{})}
}
function inboxLine(c,cut,pn,un,due,ended){
 return c.type==='d-wait'?'记下等'+(c.who?c.who+'（外部）':un(c.owner))+(c.project?'（'+pn(c.project)+'）':'')+'交：'+cut(c.title)+(c.due?due.replace(/交$/,''):'')
  :c.type==='d-send'?'给'+un(c.owner)+'派活：'+cut(c.title)+(c.dueGuess?'':due)
  :c.type==='o-entry'?(c.owner==='self'?'加入我的待办：':c.owner?'给'+un(c.owner)+'派活（'+pn(c.project)+'）：':'记进随手记：')+cut(c.owner&&c.owner!=='self'&&c.title||c.body)+(c.owner?due:'')
  :c.type==='note'?'记进「'+pn(c.project)+'」的'+(c.source==='客户要求'?'客户要求':c.source==='老板决定'?'项目决定':'项目信息')+'：'+cut(c.body)
  :c.type==='memory-add'?c.contact?'记下外部联系人「'+c.contact.name+'」'+(c.contact.role?'（'+c.contact.role+'）':'')+(c.contact.aliases?.length?'，聊天里也叫「'+c.contact.aliases.join('」「')+'」':'')+'，以后聊天里认得出':'记住：'+cut(c.text)
  :c.type==='sk-note'?'记一条经验'+(c.project?'（'+pn(c.project)+'）':'')+'：'+cut(c.text)
  :c.type==='alias'?'以后写「'+c.add.join('」「')+'」就认出'+un(c.id)
  :c.type==='staff'?(c.id?'把'+un(c.id)+'的岗位记为「'+c.role+'」'+(c.aliases.length?'，平时叫「'+c.aliases.join('」「')+'」':''):'新增同事：'+c.name+(c.role&&c.role!=='未设岗位'?'（'+c.role+'）':'')+(c.aliases?.length?'，也叫「'+c.aliases.join('」「')+'」':''))+(c.team?'，在「'+c.team+'」':'')+(c.lead?'，上级是'+un(c.lead):'')
  :c.type==='o-project'?'新建项目「'+cut(c.name)+'」'
  :c.type==='past'?ended('登记已交付的旧项目')+'「'+cut(c.name)+'」（'+(!c.closed?ended('交付日期没写'):c.closed+(/^\d{4}$/.test(c.closed)?' 年':' ')+ended('交付'))+'）'
  :c.type==='asset'?'登记资料「'+cut(c.title)+'」到「'+pn(c.project)+'」':''
}
// Kinds that change what the AI is told from now on, or who someone is, are confirmed one by one (AIS-1).
const oneByOne=new Set(['memory','person','lesson',...inboxChangeKinds])
// Why a proposal stays out of 「把握高的全部确认」, or '' when it can go with the rest.
export function inboxBulkSkip(s,x,d,min=0.8){
 if(x.status!=='open')return '已经处理过了'
 if(x.source&&x.source.kind==='agent')return '我的 AI 提的要逐条确认'
 if(!(x.confidence>=min))return '把握不够高'
 if(oneByOne.has(x.kind))return '这类要逐条确认'
 // From a spreadsheet or old documents, read by rules: only 「登记已交付的旧项目」 may go with the rest. A row
 // that becomes a project in progress, a note or an asset is looked at one by one (D3).
 if(x.source?.doc&&!(x.kind==='project'&&x.payload?.done===true&&!x.payload?.id))return endedWord(s,'表格里读出的，除了已交付的旧项目，都要逐条确认')
 const p=x.preview||inboxPreview(s,x,d)
 if(!p.ok)return p.text
 if(p.cut)return '内容较长，展开看完再确认'
 if(p.warn)return p.warn
 return ''
}
// Is a proposal complete enough to put in front of the boss? The gateway calls it for every item of propose and
// finish_job: an item with problems is not added, and the assistant is told what is missing in plain words.
// what: the 「将会发生什么」 sentence the boss will see. Change kinds are tried on a copy, so a proposal to 验收 work
// that is not back yet, or to mark a message sent twice, is caught here and not when the boss clicks 确认.
// The state as it would be once the open 新增同事 / 新项目 proposals (and `pending`, earlier items of the same
// submission) were confirmed. From an empty workbench the AI proposes 「新同事小青」 and 「交给小青的活」 together;
// the second one only makes sense after the first. Pure; proposals that do not run are left out.
const PENDING_KINDS=['person','project']
function pendingState(s,pending,d,self=''){
 // Oldest first (the inbox keeps the newest on top), and again while something new goes through: a new colleague
 // whose 上级 is another new colleague runs after him whatever the order they were proposed in (F4).
 let list=[...(s.inbox||[]).filter(v=>v.status==='open').reverse(),...pending].filter(v=>PENDING_KINDS.includes(v?.kind)&&(!self||String(v.payload?.name||'').trim()!==self))
 if(!list.length)return null
 const st=fill(structuredClone(s));Practice.init(st,d);Dispatch.init(st,d)
 let n=0,i=0
 for(let round=0;round<4&&list.length;round++){
  const left=[]
  for(const v of list){i++;try{const x=v.key?v:inboxItem(v,d,'pend'+i,'检查');runProposal(st,inboxCommand(st,x,d),d,'pend'+i,'老板登记');n++}catch{left.push(v)}}
  if(left.length===list.length)break
  list=left
 }
 return n?st:null
}
// Who or what an item waits for: the names of open 新增同事 / 新项目 proposals it mentions, that the workbench does not
// know yet (a project or colleague that already exists is used as it is, F3). Never the item's own name.
function waitsFor(s,x,pending=[]){
 const own=x.kind==='person'||x.kind==='project'?String(x.payload?.name||'').trim():''
 const names=[...(s.inbox||[]).filter(v=>v.status==='open'),...pending].filter(v=>v!==x&&PENDING_KINDS.includes(v?.kind)&&!v.payload?.id&&v.payload?.outside!==true).map(v=>String(v.payload?.name||'').trim()).filter(n=>n&&n!==own&&!s.projects.some(p=>p.name===n)&&!s.people.some(p=>!p.left&&p.name===n))
 const text=JSON.stringify(x.payload||{})
 return [...new Set(names.filter(n=>text.includes('"'+n+'"')))]
}
// The names an item waits for, only when what failed is exactly one of them (「没认出「灰兔」」 is not about 「示例住宅」, F4).
function waitingOn(s,x,e,pending=[]){
 const miss=/没认出(?:项目)?「([^」]+)」/.exec(String(e?.message||''))?.[1]
 if(!miss)return []
 const wait=waitsFor(s,x,pending)
 return wait.includes(miss)?wait:[]
}
// What an open item will do, in one sentence, also when it waits for a new colleague or project that is still in
// 待确认: 「给灰兔派活（示例住宅）：…（要先确认「示例住宅」那条…）」 rather than only what is missing (F7). Pure.
export function inboxWhat(s,x,d,cache={}){
 try{
  const p=inboxPreview(s,x,d)
  if(p.ok)return p.text+(p.warn?'（'+p.warn+'）':'')
  if(!p.waitFor)return p.text
  const self=x.kind==='person'?String(x.payload?.name||'').trim():''
  const key='st:'+self
  if(!(key in cache))cache[key]=pendingState(s,[],d,self)
  const p2=cache[key]?inboxPreview(cache[key],x,d):null
  return p2?.ok?p2.text+'（'+inboxWaitNote(p.waitFor)+'）':p.text
 }catch(e){return inboxWords(e,x)}
}
// The preview of an item that waits for a new colleague or project still in 待确认, worked out on the state where
// those were confirmed: its text and its 「原来 → 改成」 rows (diff) are what the card shows, so the page never works
// out a second, different answer from the records as they are now. null when it does not wait or still does not run.
export function inboxPlayed(s,x,d,cache={}){
 try{
  const p=inboxPreview(s,x,d)
  if(p.ok||!p.waitFor)return null
  const self=x.kind==='person'?String(x.payload?.name||'').trim():''
  const key='st:'+self
  if(!(key in cache))cache[key]=pendingState(s,[],d,self)
  const p2=cache[key]?inboxPreview(cache[key],x,d):null
  return p2?.ok?{...p2,waitFor:p.waitFor}:null
 }catch{return null}
}
export function inboxCheck(s,raw,d,opts={}){
 try{return checkOf(s,raw,d,opts)}catch(e){return {ok:false,what:'',problems:[inboxWords(e,raw,INBOX_CHECK_BROKEN)]}}
}
function checkOf(s,raw,d,{pending=[]}={}){
 let x
 try{x=inboxItem(raw,d,'check','检查')}catch(e){return {ok:false,what:'',problems:[inboxWords(e,raw,INBOX_CHECK_BROKEN)]}}
 const problems=[]
 let p=inboxPreview(s,x,d),trial=s
 // A 上级 or 负责人 who is a new colleague proposed in this batch (or still in 待确认) is fine: the item waits for him (F4).
 if(!p.ok&&x.kind!=='project'){
  const wait=waitsFor(s,x,pending),self=x.kind==='person'?String(x.payload?.name||'').trim():''
  const st=wait.length?pendingState(s,pending,d,self):null
  const p2=st?inboxPreview(st,x,d):null
  if(p2?.ok){p={...p2,warn:inboxWaitNote(wait)};trial=st}
  else if(p2&&!p2.ok)p=p2
 }
 if(!p.ok)problems.push(p.broken?INBOX_CHECK_BROKEN:p.text.replace(/^还缺信息：/,''))
 else if(inboxChangeKinds.includes(x.kind)){
  // A change to a colleague who is himself still in 待确认 is tried on the state where he was confirmed.
  try{const st=fill(structuredClone(trial));Practice.init(st,d);Dispatch.init(st,d);runProposal(st,p.command,d,'check','老板登记')}
  catch(e){problems.push(inboxWords(e,x,INBOX_CHECK_BROKEN))}
 }
 const open=(s.inbox||[]).some(v=>v.key===x.key&&v.status==='open'),seen=!open&&((s.inboxSeen||[]).includes(x.key)||(s.inbox||[]).some(v=>v.key===x.key))
 if(open)problems.push('这条已经提过了，还在待确认里')
 else if(seen)problems.push('这条以前提过，老板已经处理了')
 else if(p.ok){const same=inboxSame(s,x,p.command,d);if(same)problems.push(same)}
 return {ok:!problems.length,kind:x.kind,what:p.ok?p.text:'',problems,...(p.ok&&p.warn?{warn:p.warn}:{})}
}
// The same thing proposed again in other words (another quote, another session): an open proposal that would run the
// very same command, or a record that already says it. '' when it is new. Pure.
const cmdSig=c=>{if(!c)return '';const {say,diff,full,warn,before,...m}=c;const norm=v=>typeof v==='string'?v.replace(/\s+/g,' ').trim():v;return JSON.stringify(Object.keys(m).sort().map(k=>[k,norm(m[k])]))}
const sameText=(a,b)=>String(a||'').replace(/[\s。.，,！!]+/g,'')===String(b||'').replace(/[\s。.，,！!]+/g,'')
export function inboxSame(s,x,c,d){
 if(!c)return ''
 const sig=cmdSig(c)
 for(const v of s.inbox||[]){
  if(v.status!=='open'||v.kind!==x.kind)continue
  let o=null;try{o=inboxCommand(s,v,d)}catch{continue}
  if(cmdSig(o)===sig)return '已经有一条相同的待确认（'+v.id+'），不用再提'
 }
 if(c.type==='note'&&(s.notes||[]).some(n=>n.project===c.project&&sameText(n.body,c.body)))return '项目「'+(s.projects.find(p=>p.id===c.project)?.name||'')+'」里已经记过这条'
 if(c.type==='memory-add'&&(s.memory||[]).some(m=>sameText(m.text,c.text)))return '长期记忆里已经有这条'
 if(c.type==='memory-add'&&c.contact&&knownName(s,c.contact.name))return '「'+c.contact.name+'」工作台已经认识了'+(knownName(s,c.contact.name)==='outside'?'（外部联系人）':'（'+whoName(s,knownName(s,c.contact.name))+'）')
 if(c.type==='staff'&&!c.id){
  const k=s.people.find(p=>!p.left&&Owner.callNames(p).own.includes(c.name))
  if(k)return k.name===c.name?'已经有这位同事了（'+k.id+'），要改用 person-update':'「'+c.name+'」已经是'+k.name+'的称呼，不是新同事；认错了用 alias 改'
  if((s.selfAliases||[]).includes(c.name))return '「'+c.name+'」是老板自己的称呼'
 }
 // The same project proposed twice (a project list and an AI reading the chats): one 新建 is enough (F3).
 if(c.type==='o-project'||c.type==='past'){
  const nm=clean(String(c.name||''),65)
  if(s.projects.some(p=>p.name===nm))return '已经有项目「'+nm+'」了，要改用 project-update'
  const o=(s.inbox||[]).find(v=>v.status==='open'&&v.kind==='project'&&!v.payload?.id&&clean(String(v.payload?.name||''),65)===nm&&v.key!==x.key)
  if(o)return '已经有一条新建项目「'+nm+'」的待确认（'+o.id+'），不用再提；要补充阶段、客户等，等老板确认后用 project-update'
 }
 if(c.type==='o-entry'||c.type==='d-send'){
  const t=(s.tasks||[]).find(t=>!t.finished&&(t.owner||'')===(c.owner||'')&&(sameText(t.description,c.body)||c.title&&sameText(t.title,c.title)))
  if(t)return '已经有这件事了（task:'+t.id+'），要改用 update'
 }
 return ''
}
export function inboxCount(s){return (s.inbox||[]).filter(x=>x.status==='open').length}
const sourceNames={chat:'聊天记录',ai:'助手',agent:'我的 AI',rule:'规则提醒'}
// One proposal in a log line: what it does and where it came from, e.g. 「给蓝雀派活：灯具清单，周五交（来自设计组群）」.
export function inboxLabel(s,x,d,patch){
 let what=''
 try{const p=inboxPreview(s,x,d,patch);what=p.ok?p.text:''}catch{}
 // A proposal about an existing thing (review, update, mark, result) that cannot run any more: name the thing.
 if(!what&&typeof x.payload?.ref==='string'){try{const r=inboxRef(s,x.payload.ref);what=({review:'验收',update:'改',mark:'标记',result:'交回成果'}[x.kind]||'')+'「'+r.title+'」'}catch{}}
 if(!what){const v=x.payload||{};what=[v.title,v.body,v.text,v.problem,v.name].find(t=>typeof t==='string'&&t.trim())||x.quote||''}
 what=String(what).replace(/\s+/g,' ').trim();if(what.length>44)what=what.slice(0,43)+'…'
 const from=x.source?.doc?'往年资料':x.source?.name||sourceNames[x.source?.kind]||''
 return what+(from?'（来自'+String(from).slice(0,30)+'）':'')
}
export function inboxGroups(s,d){
 const groups=new Map()
 for(const x of (s.inbox||[]).filter(x=>x.status==='open')){
  const k=x.source.kind+'|'+x.source.name
  if(!groups.has(k))groups.set(k,{key:k,kind:x.source.kind,name:x.source.name,label:(()=>{const l=x.source.doc?'往年资料':sourceNames[x.source.kind];return l+(x.source.name&&x.source.name!==l?' · '+x.source.name:'')})(),items:[]})
  groups.get(k).items.push({...x,preview:inboxPreview(s,x,d)})
 }
 // high: counted for the global 「把握高的全部确认」. ready: what 「这一组全部确认」 would confirm (any confidence,
 // but still not outside assistants, one-by-one kinds, long or date-to-check items).
 return [...groups.values()].map(g=>({...g,items:g.items.sort((a,b)=>b.confidence-a.confidence),high:g.items.filter(x=>!inboxBulkSkip(s,x,d)).length,ready:g.items.filter(x=>!inboxBulkSkip(s,x,d,0)).length}))
}
// A 外部联系人 (client, supplier) kept with a memory line: the name and aliases chats call them by.
function contactOf(v){
 ensure(v&&typeof v==='object'&&!Array.isArray(v),'外部联系人格式不对')
 const aliases=v.aliases===undefined?[]:v.aliases
 ensure(Array.isArray(aliases)&&aliases.length<=8,'外部联系人的称呼最多 8 个')
 return {name:clean(v.name,40),aliases:[...new Set(aliases.map(a=>clean(a,20)))],...(v.role?{role:clean(v.role,30)}:{})}
}
function memoryInput(c,old={}){
 const text=c.text===undefined?old.text:clean(c.text,500)
 const contact=c.contact===undefined?old.contact:contactOf(c.contact)
 const tags=c.tags===undefined?old.tags||[]:c.tags
 ensure(Array.isArray(tags)&&tags.length<=8,'标签最多 8 个')
 const weight=c.weight===undefined||c.weight===null?old.weight||1:c.weight
 ensure([1,2,3].includes(weight),'重要程度只能是 1、2、3')
 return {text,tags:[...new Set(tags.map(t=>clean(t,20)))],weight,...(contact?{contact}:{})}
}
// One confirmed proposal: the steps it needs first (c.before), then the command itself. Preview-only fields stay out.
function runProposal(s,cmd,d,cid,via){
 const {before=[],say,diff,full,dueGuess,...main}=cmd
 before.forEach((b,i)=>{runCommand(s,b,d,cid+'_b'+i,via);if(!b.type.startsWith('d-'))Dispatch.sync(s,b,d,cid+'_b'+i)})
 const r=runCommand(s,main.type==='d-send'&&dueGuess?{...main,guess:true}:main,d,cid,via)
 if(say!==undefined&&!main.type.startsWith('d-'))Dispatch.sync(s,main,d,cid)
 return r
}
function pendingCommand(s,c,d,id,via,boss){
 let msg='',pid='',doc='',who='',about=''
 const item=k=>{const x=s.inbox.find(v=>v.id===k);ensure(x,'这条待确认已经变化，请刷新');return x}
 const accept=(x,patch,cid)=>{
  ensure(x.status==='open','这条已经处理过了')
  // 新建项目 whose name is already taken (two sources proposed the same project): put aside as a duplicate, not an error (F3).
  const dupName=x.kind==='project'&&!x.payload?.id&&typeof x.payload?.name==='string'&&s.projects.find(v=>v.name===clean(x.payload.name,65))
  if(dupName&&!(patch&&typeof patch==='object'&&Object.keys(patch).length)){x.status='rejected';x.decidedAt=d;x.result={duplicate:true,msg:'已经有项目「'+dupName.name+'」，这条重复了，自动放弃'};return {msg:x.result.msg,pid:dupName.id}}
  let r,cmd
  try{
   // 新建项目 and the proposal itself run in this one command: either both happen or neither (JRN-2).
   const fresh=freshProject(s,patch)
   if(fresh){runCommand(s,{type:'o-project',name:fresh,brief:''},d,cid+'_p',via);patch={...patch,project:s.projects[0].id};delete patch.newProject}
   cmd=inboxCommand(s,x,d,patch);r=runProposal(s,cmd,d,cid,via)
  }catch(e){
   if(inboxFault(e))throw Error('没能确认：'+inboxWords(e,x))
   const wait=waitingOn(s,x,e)
   throw Error('没能确认：'+(wait.length?inboxWaitNote(wait):e.message))
  }
  if(patch&&typeof patch==='object')x.payload={...x.payload,...patch}
  x.status='accepted';x.decidedAt=d;x.result={type:cmd.type,msg:r.msg,doc:r.doc||'',project:r.pid||''}
  // Other open proposals to create the very same project are duplicates now (F3).
  if(x.kind==='project'&&(cmd.type==='o-project'||cmd.type==='past')){const nm=s.projects.find(v=>v.id===r.pid)?.name;if(nm)for(const v of s.inbox)if(v!==x&&v.status==='open'&&v.kind==='project'&&!v.payload?.id&&clean(String(v.payload?.name||''),65)===nm){v.status='rejected';v.decidedAt=d;v.result={duplicate:true,msg:'和已确认的项目「'+nm+'」重复，自动放弃'}}}
  return r
 }
 switch(c.type){
  case 'inbox-add':{
   ensure(Array.isArray(c.items)&&c.items.length&&c.items.length<=200,'一次放入 1 到 200 条')
   const seen=new Set([...s.inboxSeen,...s.inbox.map(x=>x.key)])
   let added=0,skipped=0
   const by=typeof c.by==='string'&&c.by.trim()?c.by.trim().slice(0,60):''
   c.items.forEach((raw,i)=>{const x=inboxItem(by&&raw&&typeof raw==='object'?{...raw,by}:raw,d,id+'_'+i,via);if(seen.has(x.key)){skipped++;return}seen.add(x.key);s.inbox.unshift(x);added++})
   msg=added?'有 '+added+' 条待你确认'+(skipped?'，'+skipped+' 条重复已跳过':''):'都是重复的，没有新增';break
  }
  case 'inbox-accept':{
   boss();const x=item(c.id);about=inboxLabel(s,x,d,c.patch);const r=accept(x,c.patch,id)
   ;({pid,doc,who}=r);msg=x.result?.duplicate?x.result.msg:'已确认：'+about;break
  }
  case 'inbox-accept-high':{
   boss()
   const min=c.min===undefined?0.8:Number(c.min)
   ensure(Number.isFinite(min)&&min>=0.5&&min<=1,'把握程度门槛应在 0.5 到 1 之间')
   // group: 「这一组全部确认」 for one source (kind|name, as inboxGroups gives it), e.g. 30 rows of a pasted project list.
   // Only items whose preview is complete are taken; the rest stay for the boss. Without a group, agents are left out.
   const group=c.group===undefined?'':String(c.group).slice(0,200)
   // Either way inboxBulkSkip decides: outside assistants, one-by-one kinds, long or date-to-check items stay (AIS-1, CVB-4).
   const inGroup=v=>v.source.kind+'|'+v.source.name===group
   if(group)ensure(s.inbox.some(v=>v.status==='open'&&inGroup(v)),'这一组已经处理完了，请刷新')
   let cur=s,done=0,failed=0
   const sure=s.inbox.filter(v=>v.status==='open'&&(group?inGroup(v):v.confidence>=min))
   const ids=sure.filter(v=>!inboxBulkSkip(s,v,d,group?0:min)).map(v=>v.id)
   const alone=sure.length-ids.length,names=[]
   for(const x of ids){
    const next=structuredClone(cur),label=names.length<2?inboxLabel(cur,cur.inbox.find(y=>y.id===x),d):''
    try{pendingOne(next,x,d,id+'_'+done,via);cur=next;done++;if(label)names.push(label)}
    catch(e){const v=cur.inbox.find(y=>y.id===x);v.error=inboxWords(e,v);failed++}
   }
   if(cur!==s){for(const k of Object.keys(s))delete s[k];Object.assign(s,cur)}
   about=done?done+' 条：'+names.join('；')+(done>names.length?' 等':''):''
   msg='已确认 '+done+' 条'+(done?'（'+names.join('；')+(done>names.length?' 等':'')+'）':'')+(failed?'，'+failed+' 条还缺信息，留在待确认里':'')+(alone?'，'+alone+' 条要你逐条看过再确认':'');break
  }
  case 'inbox-reject':{
   boss();const x=item(c.id);ensure(x.status==='open','这条已经处理过了')
   about=inboxLabel(s,x,d);x.status='rejected';x.decidedAt=d;x.reason=clean(c.reason||'',300,true);msg='已放弃：'+about;break
  }
  case 'inbox-withdraw':{
   // An assistant takes back its own proposals the boss has not looked at yet. They leave no trace in 待确认,
   // so a corrected version can be proposed again. by is the proposer as the gateway knows it (the connection).
   const by=typeof c.by==='string'?c.by.trim():''
   ensure(by,'要说明是谁的提议')
   ensure(Array.isArray(c.ids)&&c.ids.length&&c.ids.length<=200,'一次撤回 1 到 200 条')
   const ids=new Set(c.ids.filter(v=>typeof v==='string'))
   const mine=s.inbox.filter(x=>ids.has(x.id)&&x.status==='open'&&(x.by||x.via)===by)
   ensure(mine.length,'没有可以撤回的提议：只能撤回你自己提的、老板还没处理的')
   const gone=new Set(mine.map(x=>x.id))
   s.inbox=s.inbox.filter(x=>!gone.has(x.id))
   const rest=ids.size-mine.length
   about=mine.length===1?inboxLabel(s,mine[0],d):mine.length+' 条'
   msg='已撤回 '+mine.length+' 条提议'+(rest?'，'+rest+' 条不是这里提的或已经处理过，没有动':'');break
  }
  case 'inbox-clear-decided':{
   boss();const old=s.inbox.filter(x=>x.status!=='open')
   s.inboxSeen=[...old.map(x=>x.key),...s.inboxSeen].slice(0,5000)
   s.inbox=s.inbox.filter(x=>x.status==='open');msg=old.length?'已清理 '+old.length+' 条处理过的记录':'没有要清理的记录';break
  }
  case 'memory-add':{
   boss();const v=memoryInput(c)
   ensure(!s.memory.some(m=>m.text===v.text),'已经记过这条')
   ensure(!v.contact||!s.memory.some(m=>m.contact?.name===v.contact.name),'已经记过外部联系人「'+v.contact?.name+'」')
   const src=c.source&&typeof c.source==='object'?{kind:clean(c.source.kind||'',20,true),name:clean(c.source.name||'',60,true)}:{kind:'boss',name:''}
   s.memory.unshift({id,...v,source:src,at:d});msg='已记住，助手和你接入的 AI 都会参考这条';break
  }
  case 'memory-edit':{
   boss();const m=byId(s.memory,c.id);Object.assign(m,memoryInput(c,m),{edited:d})
   ensure(!s.memory.some(x=>x!==m&&x.text===m.text),'已经记过这条');msg='已更新这条记忆';break
  }
  case 'memory-remove':{
   boss();const m=byId(s.memory,c.id);s.memory=s.memory.filter(x=>x!==m);msg='已删除这条记忆，可以撤回';break
  }
  default:throw Error('未知操作')
 }
 return {msg,pid,doc,who,...(about?{about}:{})}
 function pendingOne(state,key,day,cid,v){
  const x=state.inbox.find(y=>y.id===key)
  const cmd=inboxCommand(state,x,day)
  const r=runProposal(state,cmd,day,cid,v)
  x.status='accepted';x.decidedAt=day;x.result={type:cmd.type,msg:r.msg,doc:r.doc||'',project:r.pid||''};delete x.error
 }
}
// ---- AI drafts that are not business data (SPEC2 3.2): the day's brief and a review opinion. Any assistant may write
// them; the page shows who drafted it and when. One note per kind+key, newest first, 60 kept.
const AI_NOTES=60
function aiNoteCommand(s,c,d,id,via){
 const kind=choose(c.kind,['brief','review'])
 const key=clean(String(c.key??''),90)
 if(kind==='brief')ensure(isDate(key),'简报的 key 写日期，例如 '+d)
 else ensure(/^(?:task|work):[a-zA-Z0-9_-]+$/.test(key),'验收意见的 key 写成 task:<id> 或 work:<id>')
 const text=clean(c.text,20000)
 const first=c.first===undefined||c.first===null||c.first===''?'':clean(String(c.first),90)
 const suggest=c.suggest===undefined||c.suggest===null||c.suggest===''?'':choose(c.suggest,['pass','return'])
 const reason=clean(typeof c.reason==='string'?c.reason:'',600,true)
 const by=clean(typeof c.by==='string'&&c.by.trim()?c.by:String(via||'老板登记'),60)
 const at=typeof c.at==='string'&&/^\d{4}-\d\d-\d\dT[\d:.]+Z?$/.test(c.at)&&c.at.length<=30?c.at:d
 s.aiNotes=[{id,kind,key,text,...(first?{first}:{}),...(suggest?{suggest}:{}),...(reason?{reason}:{}),by,at,on:d},...s.aiNotes.filter(n=>!(n.kind===kind&&n.key===key))].slice(0,AI_NOTES)
 return kind==='brief'?'已存下今日简报（'+by+' 起草）':'已存下验收意见（'+by+' 起草）'
}
// Latest AI draft of one kind for one key ('brief', '2026-12-21' or 'review', 'task:t2'); null when there is none.
export function aiNote(s,kind,key){return (Array.isArray(s?.aiNotes)?s.aiNotes:[]).find(n=>n&&n.kind===kind&&n.key===key)||null}
// Undo: every owner command keeps what it changed. A step can be undone while the records it touched are untouched since.
const UNDO_KEEP=20
// Writing, changing or switching off one lesson can be taken back; the other sk- steps have their own history.
const lessonSteps=new Set(['sk-note','sk-note-edit','sk-note-status'])
const noUndo=new Set(['o-later','o-mark-sent','o-nudge','d-mark-sent','d-nudge','d-park','job','answer','outline','adopt','inbox-add','inbox-clear-decided','inbox-withdraw','ai-note'])
const undoPools={skills:s=>s.practice?.skills,tasks:s=>s.tasks,voided:s=>s.voided,assets:s=>s.assets,notes:s=>s.notes,projects:s=>s.projects,people:s=>s.people,work:s=>s.dispatch?.work,dnotes:s=>s.dispatch?.notes,jots:s=>s.office?.jots,cases:s=>s.practice?.cases,lessons:s=>s.practice?.lessons,inbox:s=>s.inbox,memory:s=>s.memory,events:s=>s.company?.events,ledgers:s=>s.company?.ledgers,entries:s=>s.company?.entries,agents:s=>s.company?.agents,packs:s=>s.company?.packs}
const phaseList=s=>({list:s.company?.phases||null,pack:s.company?.phasesPack||''})
const recordText=(k,r)=>JSON.stringify(k==='projects'?{...r,updated:''}:r)
const recordSig=(k,r)=>fnv(recordText(k,r))
// What a step changed, as an entry that can be taken back later; null when it changed nothing. The boss's own steps are
// kept in the state; those of a program are kept by whoever let it write (brain/door.mjs) and handed in with `steps`.
export function stepOf(before,s,{type,on,id,label,task='',work=''}){
 const diffs=[]
 for(const [k,get] of Object.entries(undoPools)){
  const a=get(before)||[],b=get(s)||[]
  const am=new Map(a.map((r,i)=>[r.id,[r,i]])),bm=new Map(b.map(r=>[r.id,r]))
  const changed=[],removed=[],added=[]
  for(const [rid,[r,i]] of am){
   const now=bm.get(rid)
   if(!now)removed.push({rec:structuredClone(r),index:i})
   else{const after=recordText(k,now);if(recordText(k,r)!==after)changed.push({rec:structuredClone(r),sig:fnv(after)})}
  }
  for(const [rid,r] of bm)if(!am.has(rid))added.push({id:rid,sig:recordSig(k,r)})
  if(changed.length||removed.length||added.length)diffs.push({pool:k,changed,removed,added})
 }
 // The boss's own chat names are a plain list, kept whole.
 const sa=before.selfAliases||[],sb=s.selfAliases||[]
 if(JSON.stringify(sa)!==JSON.stringify(sb))diffs.push({pool:'selfAliases',was:[...sa],now:[...sb],changed:[],removed:[],added:[]})
 // The company profile is one object: only the lines this step changed are kept, so later edits of other lines do not block it.
 const pa=before.company?.profile||{},pb=s.company?.profile||{},lines=Object.keys(pb).filter(k=>(pa[k]||'')!==(pb[k]||'')),only=p=>Object.fromEntries(lines.map(k=>[k,p[k]||'']))
 if(lines.length)diffs.push({pool:'profile',was:only(pa),now:only(pb),changed:[],removed:[],added:[]})
 // The list of phases as a whole, with whose it is; no list at all is a value too.
 if(JSON.stringify(phaseList(before))!==JSON.stringify(phaseList(s)))diffs.push({pool:'phases',was:phaseList(before),now:phaseList(s),changed:[],removed:[],added:[]})
 return diffs.length?{id,on,type,label,task,work,diffs}:null
}
function keepUndo(before,s,c,d,id,label,task){
 const e=stepOf(before,s,{type:c.type,on:d,id,label,task:task||'',work:c.type.startsWith('d-')?(c.id||s.dispatch?.work[0]?.id||''):''})
 if(e)s.undo=[e,...s.undo].slice(0,UNDO_KEEP)
}
function undoBlocker(s,e){
 // Colleagues this step puts back in post (undoing 离岗): their old tasks may go back to them.
 const back=new Set(e.diffs.filter(y=>y.pool==='people').flatMap(y=>y.changed.map(v=>v.rec)).filter(r=>!r.left).map(r=>r.id))
 for(const x of e.diffs){
  if(x.pool==='selfAliases'){if(JSON.stringify(s.selfAliases||[])!==JSON.stringify(x.now))return '这件事后来有了新进展，请打开查看';continue}
  if(x.pool==='profile'){if(Object.keys(x.now).some(k=>(s.company?.profile?.[k]||'')!==x.now[k]))return '这几项公司档案后来又改过，请打开查看';continue}
  if(x.pool==='phases'){if(JSON.stringify(phaseList(s))!==JSON.stringify(x.now))return '阶段后来又改过，请打开公司档案查看';continue}
  const arr=undoPools[x.pool](s)||[],touched=[...x.changed.map(v=>[v.rec.id,v.sig]),...x.added.map(v=>[v.id,v.sig])]
  // An imported table touches hundreds of records in a list of thousands: look those up by id instead of searching.
  const index=touched.length>20?new Map(arr.map(v=>[v.id,v])):null
  for(const r of touched){
   const cur=index?index.get(r[0]):arr.find(v=>v.id===r[0])
   if(!cur||recordSig(x.pool,cur)!==r[1])return '这件事后来有了新进展，请打开查看'
  }
  for(const r of x.removed)if(arr.some(v=>v.id===r.rec.id))return '这件事后来有了新进展，请打开查看'
  if(x.pool==='tasks'||x.pool==='voided')for(const r of [...x.changed,...x.removed].map(v=>v.rec))
   if(r.owner&&r.owner!=='self'&&!back.has(r.owner)&&s.people.find(p=>p.id===r.owner)?.left)return '原负责人已离岗，请重新安排'
  if(x.pool==='assets')for(const a of x.added)
   if(s.projects.some(p=>p.refs?.includes(a.id))||s.assets.some(v=>v.prev===a.id)||s.jobs.some(j=>j.packet?.sources?.some(v=>v.id===a.id)))return '这份资料已被引用，先取消引用再撤回'
  // A ledger that has been written in since, a name that is taken again, a column that is no longer there.
  if(x.pool==='ledgers')for(const a of x.added){const own=new Set((e.diffs.find(y=>y.pool==='entries')?.added||[]).map(v=>v.id));if((s.company?.entries||[]).some(r=>r.ledger===a.id&&!own.has(r.id)))return '这个台账里后来又记了内容，先撤回后面那几步'}
  // A column or an option this step brought in, which later entries use: taking it back would hide what they hold.
  if(x.pool==='ledgers'){const own=e.diffs.find(y=>y.pool==='entries'),same=new Set(own?[...own.changed.map(v=>v.rec.id),...own.added.map(v=>v.id)]:[]);for(const r of x.changed){const why=Company.strands(s,r.rec,same);if(why)return why}}
  // An imported event that came in again since would appear twice.
  if(x.pool==='events')for(const r of x.removed){const why=Company.cannotReturn(s,x.pool,r.rec);if(why)return why}
  if(['ledgers','agents','entries'].includes(x.pool)){
   // Records restored together with their ledger are checked against the ledger as it was, which is how it comes back.
   const home=e.diffs.find(y=>y.pool==='ledgers'),back=new Set(home?[...home.changed,...home.removed].map(v=>v.rec.id):[])
   for(const r of [...x.changed,...x.removed].map(v=>v.rec)){const why=x.pool==='entries'&&back.has(r.ledger)?'':Company.cannotReturn(s,x.pool,r);if(why)return why}
  }
  // A project or colleague added by this step that later records point at cannot simply disappear (DAT-1).
  if(x.pool==='projects'||x.pool==='people'){
   const own=new Set(e.diffs.flatMap(y=>y.added.map(v=>y.pool+':'+v.id)))
   for(const a of x.added)if(usedBy(s,x.pool,a.id,own))return (x.pool==='projects'?'这个项目':'这位同事')+'后来又用上了，先撤回后面那几步'
  }
 }
 return ''
}
// Does any record outside this undo step point at project / person `id`? `own` lists records added by the same step.
function usedBy(s,pool,id,own){
 const mine=(k,r)=>own.has(k+':'+r.id)
 const list=(k,arr,test)=>(arr||[]).some(r=>!mine(k,r)&&test(r))
 if(pool==='projects')return list('tasks',s.tasks,r=>r.project===id)||list('voided',s.voided,r=>r.project===id)||list('assets',s.assets,r=>r.project===id)||list('notes',s.notes,r=>r.project===id)||(s.jobs||[]).some(r=>r.project===id)
  ||list('work',s.dispatch?.work,r=>r.project===id)||list('dnotes',s.dispatch?.notes,r=>r.project===id)||list('jots',s.office?.jots,r=>r.project===id)||list('cases',s.practice?.cases,r=>r.project===id)||list('lessons',s.practice?.lessons,r=>r.project===id)||(s.practice?.skills||[]).some(f=>f.project===id)||(s.practice?.exams||[]).some(r=>r.project===id)
  ||list('events',s.company?.events,r=>r.project===id)||list('entries',s.company?.entries,r=>Object.values(r.values||{}).includes(id))
 return list('tasks',s.tasks,r=>r.owner===id)||list('voided',s.voided,r=>r.owner===id)||list('projects',s.projects,r=>r.owner===id)||list('work',s.dispatch?.work,r=>r.owner===id||r.submission?.owner===id||(r.history||[]).some(h=>h.submission?.owner===id))
  ||list('cases',s.practice?.cases,r=>r.who===id)||list('people',s.people,r=>r.transferTo===id||r.lead===id)||list('entries',s.company?.entries,r=>Object.values(r.values||{}).includes(id))
}
// Links that must hold after any undo; the same rules the backup check applies (verify.mjs auditState), without files.
export function brokenLink(s){
 const P=new Set(s.projects.map(p=>p.id)),U=new Set(s.people.map(p=>p.id)),A=new Map(s.assets.map(a=>[a.id,a]))
 const who=k=>k==='self'||U.has(k)
 if(s.projects.some(p=>!who(p.owner)||!(p.refs||[]).every(r=>A.has(r))))return '项目负责人或资料引用缺失'
 if(s.assets.some(a=>!P.has(a.project)||a.prev&&!A.has(a.prev)))return '资料所属项目缺失'
 if(s.tasks.some(t=>!P.has(t.project)||!who(t.owner)||t.proof&&A.get(t.proof)?.project!==t.project))return '待办关联缺失'
 if((s.jobs||[]).some(j=>!P.has(j.project)||!(j.packet?.sources||[]).every(v=>A.has(v.id))))return '设计任务引用缺失'
 if((s.practice?.cases||[]).some(c=>!P.has(c.project)||!who(c.who)))return '经验来源缺失'
 if((s.practice?.skills||[]).some(f=>f.project&&!P.has(f.project)))return '技能适用项目缺失'
 // 等对方 may wait for somebody outside the company: no staff record, the name is in wait.who (same rule as verify.mjs).
 const outside=x=>!x.owner&&typeof x.wait?.who==='string'&&!!x.wait.who.trim()
 if((s.dispatch?.work||[]).some(x=>!U.has(x.owner)&&!outside(x)||x.project&&!P.has(x.project)||x.task&&!s.tasks.some(t=>t.id===x.task)))return '派活关联缺失'
 return Company.broken(s)
}
export function undoList(s,filter={}){
 return (s.undo||[]).filter(e=>(!filter.task||e.task===filter.task||e.diffs.some(x=>['tasks','voided'].includes(x.pool)&&[...x.changed.map(v=>v.rec.id),...x.removed.map(v=>v.rec.id),...x.added.map(v=>v.id)].includes(filter.task)))&&(!filter.work||e.work===filter.work))
  .map(e=>{const why=undoBlocker(s,e);return {id:e.id,on:e.on,type:e.type,label:e.label,task:e.task,work:e.work,can:!why,why}})
}
function undoStep(s,c,d,steps=[]){
 const key=c.key
 ensure(typeof key==='string'&&key,'请选择要撤回的操作')
 const i=s.undo.findIndex(e=>e.id===key)
 const e=s.undo[i]||steps.find(e=>e.id===key)
 ensure(e,'这一步已经撤回过，或者时间太久，没法撤回了')
 if(c.type==='o-undo')ensure(undoList({undo:[e]},{task:c.id}).length,'这一步不属于这件事')
 const why=undoBlocker(s,e);ensure(!why,why)
 const before=brokenLink(s),files=[]
 for(const x of e.diffs){
  if(x.pool==='selfAliases'){s.selfAliases=[...x.was];continue}
  if(x.pool==='profile'){Object.assign(s.company.profile,x.was);continue}
  if(x.pool==='phases'){
   delete s.company.phases;delete s.company.phasesPack
   if(x.was.list){s.company.phases=[...x.was.list];if(x.was.pack)s.company.phasesPack=x.was.pack}
   continue
  }
  const arr=undoPools[x.pool](s)
  for(const v of x.added){
   const at=arr.findIndex(r=>r.id===v.id)
   if(x.pool==='assets'&&arr[at]?.file)files.push(arr[at].file)
   arr.splice(at,1)
  }
  for(const v of x.changed)arr[arr.findIndex(r=>r.id===v.rec.id)]=structuredClone(v.rec)
  for(const v of [...x.removed].sort((a,b)=>a.index-b.index))arr.splice(Math.min(v.index,arr.length),0,structuredClone(v.rec))
 }
 // Backstop: an undo never leaves records pointing at nothing (that would make every later backup fail).
 const after=before?'':brokenLink(s)
 ensure(!after,'撤回后会有记录对不上（'+after+'），先撤回后面那几步')
 if(i>=0)s.undo.splice(i,1)
 const t=e.task&&s.tasks.find(x=>x.id===e.task)
 return {msg:'已撤回「'+e.label+'」',pid:t?.project||'',doc:t?.id||'',who:t?.owner||'',settled:'',files}
}
// agreed: the boss allowed this program to write tasks; only the server sets it, never a command.
export function change(state,c,d,id,via='老板登记',steps=[],agreed=false){
 ensure(isDate(d)&&typeof id==='string'&&/^[a-zA-Z0-9_-]+$/.test(id),'操作标识无效')
 ensure(c&&typeof c==='object'&&typeof c.type==='string','未知操作')
 const s=fill(structuredClone(state))
 Practice.init(s,d);Dispatch.init(s,d)
 let undone=null
 if(c.type==='undo'||c.type==='o-undo'){ensure(!via||via==='老板登记','这一步需要老板本人确认');undone=undoStep(s,c,d,steps)}
 const {msg,pid,doc,who,settled,files,about}=undone||runCommand(s,c,d,id,via,agreed)
 if(!c.type.startsWith('d-'))Dispatch.sync(s,c,d,id)
 if(pid)byId(s.projects,pid).updated=d
 if(!undone&&(!via||via==='老板登记')&&!noUndo.has(c.type)&&(!c.type.startsWith('sk-')||lessonSteps.has(c.type)))keepUndo(state,s,c,d,id,msg,doc)
 s.rev++
 s.changes.unshift({id,on:d,msg,project:pid,task:doc,owner:who,...(settled?{settled}:{}),...(about?{about}:{}),...(files?.length?{files}:{}),...(via&&via!=='老板登记'?{via:String(via).slice(0,60)}:{})})
 return s
}
// Know-how that comes with an industry pack. A lesson the company already has (same slug, also when the boss switched it
// off) or already wrote in the same words is left alone.
const packLessons=(s,d,id,via)=>(items,pack)=>{
 let n=0
 for(const [i,x] of items.entries()){
  ensure(x&&typeof x==='object'&&!Array.isArray(x),'行业包里的经验写法不对')
  const line=v=>typeof v==='string'?v:'',slug=(line(x.slug)||line(x.id)).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40).replace(/-+$/,'')
  if(slug&&s.practice.lessons.some(v=>v.slug===slug))continue
  const c={type:'sk-note',text:x.text,source:{kind:'pack',ref:pack.id,name:pack.name}}
  for(const k of ['title','kind','when','do','dont','checklist','example','tags','ptype'])if(x[k]!==undefined)c[k]=x[k]
  if(slug)c.slug=slug
  try{Practice.apply(s,c,d,id+'_s'+i,via);n++}
  catch(e){ensure(e.message==='已经记过这条经验','行业包里的经验「'+(line(x.title)||line(x.text)).slice(0,30)+'」有问题：'+(/^[\u4e00-\u9fff「]/.test(e.message)?e.message:'写法不对'))}
 }
 return n
}
function runCommand(s,c,d,id,via,agreed=false){
 const p=pid=>byId(s.projects,pid),u=uid=>byId(s.people,uid)
 const live=pid=>{const item=p(pid);ensure(!item.closed,'项目已经交付，请先重新打开');return item}
 const owner=uid=>{if(uid==='self')return uid;const a=u(uid);ensure(!a.left,'请选择在岗成员');return a.id}
 let msg='',pid='',doc='',who='',settled='',about=''
 const time=v=>{ensure(!v||isDate(v),'日期无效');return v||''}
 const art=v=>{ensure(Number.isInteger(v)&&v>=0&&v<=5,'封面索引错误');return v}
 const boss=()=>ensure(!via||via==='老板登记','这一步需要老板本人确认')
 if(c.type.startsWith('d-'))({msg,pid,doc,who,settled}=Dispatch.apply(s,c,d,id,via,agreed))
 else if(c.type.startsWith('o-'))({msg,pid,doc,who,settled}=Owner.apply(s,c,d,id,{phase:phasesOf(s)[0]}))
 else if(c.type.startsWith('inbox-')||c.type.startsWith('memory-'))({msg,pid,doc,who,about}=pendingCommand(s,c,d,id,via,boss))
 else if(c.type==='ai-note')msg=aiNoteCommand(s,c,d,id,via)
 else if(c.type.startsWith('sk-'))msg=Practice.apply(s,c,d,id,via)
 else if(c.type.startsWith('c-'))({msg,pid,doc,who,settled,about}=Company.apply(s,c,d,id,via,{lessons:packLessons(s,d,id,via)}))
 else switch(c.type){
 case 'past':{
  // closed: the day, or only the year (2024), or '' when the old list does not say (kept as 交付日期不详, not as today).
  const name=clean(c.name,65),year=/^\d{4}$/.test(c.closed??'')?c.closed:'',closed=year||time(c.closed)
  ensure(!c.closed||closed&&closed<=(year?d.slice(0,4):d),'请提供实际交付日期')
  ensure(!s.projects.some(a=>a.name===name),'已有同名项目，请选择现有记录','name')
  s.projects.unshift({id,name,closed:closed||d,...(closed?{}:{closedUnknown:true}),created:d,updated:d,refs:[],type:clean(c.category,35),phase:'已交付',size:null,style:clean(c.style||'',80,true),palette:'',brief:'',summary:clean(c.summary||'',1600,true),owner:'self',next:'',art:art(c.art)})
  pid=id;msg='已登记「'+name+'」，可以整理经验';break
 }
 case 'project':{
  const a=c.id?live(c.id):{id,refs:[],closed:'',created:d},all=phasesOf(s)
  // A page that does not ask for area, style and materials (only design firms have them) leaves them out: they stay as they are.
  const keep=(k,none)=>c[k]===undefined?a[k]??none:c[k],size=keep('size',null)
  ensure(size===null||Number.isFinite(size)&&size>0&&size<100000,'面积要写大于 0 的数字','size')
  // The phase it is in stays valid after the company's list has changed.
  const phase=c.phase||a.phase||all[0];ensure(all.includes(phase)||phase===a.phase,'阶段只能选：'+all.join('、'),'phase')
  Object.assign(a,{name:clean(c.name,65),type:clean(c.category,35),phase,size,style:clean(keep('style',''),80,true),palette:clean(keep('palette',''),240,true),brief:clean(c.brief,20000,true),owner:owner(c.owner),next:clean(c.next,180,true),art:art(c.art)})
  if(c.client!==undefined){const v=clean(String(c.client??''),60,true);if(v)a.client=v;else delete a.client}
  if(c.cover){ensure(/^blob_[a-zA-Z0-9_-]+$/.test(c.cover),'封面标识有误');a.cover=c.cover;a.coverType=choose(c.coverType,['image/png','image/jpeg','image/webp'])}
  if(!c.id)s.projects.unshift(a)
  pid=a.id;msg=c.id?'已更新「'+a.name+'」':'已创建「'+a.name+'」';break
 }
 case 'deliver':{
  const a=live(c.project)
  ensure(!s.tasks.some(t=>t.project===a.id&&!t.finished),'尚有未完成事项，请先处理')
  a.summary=clean(c.summary,1600);a.closed=d;pid=a.id;msg=endedWord(s,'已交付并归档');break
 }
 case 'reopen':{
  const a=p(c.project);ensure(a.closed,'此项目仍在进行');if(a.owner!=='self'&&u(a.owner).left)a.owner='self';a.closed='';delete a.closedUnknown;if(!a.phase||a.phase==='已交付')a.phase=phasesOf(s)[0];pid=a.id;msg='已重新开展「'+a.name+'」';break
 }
 case 'transfer':{
  const a=u(c.id);ensure(c.confirm===true,'请确认交接清单')
  if(a.left){a.left='';msg='成员已恢复在岗，历史分配不自动改变';break}
  const next=owner(c.next);ensure(next!==a.id,'请指定其他接手人')
  const projects=s.projects.filter(p=>!p.closed&&p.owner===a.id),tasks=s.tasks.filter(t=>!t.finished&&t.owner===a.id)
  for(const p of projects){p.owner=next;p.updated=d}
  for(const t of tasks){
   t.owner=next;t.assigned=d
   t.logs.unshift({on:d,state:t.state,due:t.due,appt:t.appt,owner:next,body:'成员归档后转派，原经办 '+a.name+'。保持原期限、状态和交付凭据。'})
  }
  a.left=d;a.transferTo=next
  who=a.id;msg='已归档 '+a.name+'，转交 '+projects.length+' 个进行中项目、'+tasks.length+' 件未完工作';break
 }
 case 'staff':{
  const a=c.id?u(c.id):{id,added:d,nick:'',groups:[],accountRef:''}
  const was=JSON.stringify([a.name,a.role,a.team||'',a.lead||'',a.aliases||[],a.avatar||''])
  a.name=clean(c.name,80);a.role=clean(c.role||'未设岗位',50)
  if(c.aliases!==undefined)a.aliases=aliasList(s,c.aliases,a.id)
  // 组 and 上级 are optional: undefined keeps what is there, '' clears it.
  if(c.team!==undefined){const v=teamOf(c.team);if(v)a.team=v;else delete a.team}
  if(c.lead!==undefined){ensure(c.lead===''||typeof c.lead==='string','上级写法不对');const v=leadOf(s,c.lead,c.id?a.id:'');if(v)a.lead=v;else delete a.lead}
  if(c.clearAvatar){a.avatar='';a.avatarType=''}
  if(c.avatar){ensure(/^blob_[a-zA-Z0-9_-]+$/.test(c.avatar),'头像标识有误');a.avatar=c.avatar;a.avatarType=choose(c.avatarType,['image/png','image/jpeg','image/webp'])}
  // Say what changed: the same command saves 姓名和岗位, 组和上级 and 称呼.
  const now=[a.name,a.role,a.team||'',a.lead||'',a.aliases||[],a.avatar||''],old=JSON.parse(was)
  const said=['姓名','岗位','组','上级','称呼','头像'].filter((k,i)=>JSON.stringify(now[i])!==JSON.stringify(old[i]))
  if(!c.id)s.people.push(a);msg=c.id?(said.length?'已更新'+a.name+'的'+said.join('、'):'没有改动'):'已添加同事「'+a.name+'」';who=a.id;break
 }
 case 'alias':{
  const a=u(c.id),now=Array.isArray(a.aliases)?a.aliases:[]
  const next=c.aliases!==undefined?c.aliases:[...now,...(Array.isArray(c.add)?c.add:[])].filter(x=>!(Array.isArray(c.remove)?c.remove:[]).includes(x))
  a.aliases=aliasList(s,next,a.id);who=a.id
  msg=a.aliases.length?'以后写「'+a.aliases.join('」「')+'」也能认出'+a.name:'已清空'+a.name+'的称呼';break
 }
 case 'self-alias':{
  // How the boss shows up in chats (「白总」「Leo」): add / remove, or aliases to replace the whole list.
  const now=Array.isArray(s.selfAliases)?s.selfAliases:[]
  const next=Array.isArray(c.aliases)?c.aliases:[...now,...(Array.isArray(c.add)?c.add:[])].filter(x=>!(Array.isArray(c.remove)?c.remove:[]).includes(x))
  ensure(next.length<=20,'老板自己的称呼最多 20 个')
  const out=[]
  for(const raw of next){
   const v=clean(raw,20);ensure(v.length>=2,'称呼至少两个字')
   const other=s.people.find(p=>!p.left&&Owner.callNames(p).own.includes(v))
   ensure(!other,'「'+v+'」已经是'+(other?.name||'')+'的称呼')
   if(!out.includes(v))out.push(v)
  }
  s.selfAliases=out
  msg=out.length?'以后聊天里的「'+out.join('」「')+'」就是你自己':'已清空你在聊天里的称呼';break
 }
 case 'asset-scope':{
  const a=byId(s.assets,c.id),to=choose(c.rights,modes)
  ensure(a.rights!==to,'复用范围没有变')
  if(to==='禁止复用')ensure(!s.projects.some(x=>x.id!==a.project&&x.refs.includes(a.id)),'还有其他项目在引用这份资料，先取消引用')
  a.scopeLog=[{on:d,from:a.rights,to},...(a.scopeLog||[])].slice(0,20)
  a.rights=to;pid=a.project;msg='复用范围已改为'+scopeLabels[to].replace(/（(.*)）/,'，$1');break
 }
 case 'import':{
  ensure(Array.isArray(c.rows)&&c.rows.length&&c.rows.length<=1500,'请选择要导入的成员')
  let added=0,joined=0
  for(const [i,r] of c.rows.entries()){
   ensure(/^[a-zA-Z0-9_.@-]{1,100}\/[a-zA-Z0-9_.@-]{1,100}$/.test(r.accountRef)&&Array.isArray(r.groups)&&r.groups.length,'成员标识或群组有误')
   let a=s.people.find(v=>v.accountRef===r.accountRef)
   if(!a){
    a={id:id+'_'+i,added:d,nick:clean(r.nick,80),name:clean(r.name||r.nick,80),role:clean(r.role||'未设岗位',50),groups:[],accountRef:r.accountRef}
    s.people.push(a);added++
   }else joined++
   a.groups=[...new Set([...a.groups,...r.groups.map(g=>clean(g,80))])]
  }
  msg='新增 '+added+' 人，已有 '+joined+' 人保留原名';break
 }
 case 'task':{
  const a=live(c.project)
  const task={id,project:a.id,title:clean(c.title,140),owner:owner(c.owner),state:'待接单',description:clean(c.description,20000),assigned:d,heard:d,finished:'',evidence:'',due:time(c.due),appt:time(c.appt)}
  task.logs=[{on:d,body:task.description,state:task.state,owner:task.owner,due:task.due,appt:task.appt}]
  s.tasks.unshift(task);pid=a.id;doc=id;who=task.owner;msg='派工已登记，未外发';break
 }
 case 'book':{
  const t=byId(s.tasks,c.id);live(t.project)
  ensure(/联系|预约|约时间|确认.*时间|确认.*日期/.test(t.title)&&!t.parent&&!t.appt&&!t.finished&&t.state!=='待验收'&&c.confirm===true,'请核实当前联系状态')
  const title=clean(c.next,140),note=clean(c.note,20000),appt=time(c.nextAppt),due=time(c.nextDue)
  ensure(appt&&appt>=d&&(!due||due<=appt),'请核对约定和提醒日期')
  t.state='已完成';t.evidence=note;t.finished=d
  t.logs.unshift({on:d,body:note,state:t.state,owner:t.owner,due:t.due,appt:'',evidence:note})
  pid=t.project;doc=t.id;who=t.owner
  s.tasks.unshift({id:id+'_next',parent:t.id,project:pid,title,owner:t.owner,state:'待接单',assigned:d,finished:'',evidence:'',due,appt,description:note,logs:[{on:d,body:note,owner:t.owner,state:'待接单',due,appt}]})
  msg='联系已完成，到场任务已保留';break
 }
 case 'progress':{
  const t=byId(s.tasks,c.id);live(t.project);pid=t.project;doc=t.id
  if(t.finished&&t.owner!=='self'&&u(t.owner).left)t.owner='self'
  const dest=choose(c.state,statuses),note=clean(c.note||'',1600,true)||(t.finished?'重新打开':'更新安排')
  ensure(!t.finished||dest==='进行中','已完成事项只可重新打开')
  if(dest==='已完成'){
   ensure(t.state==='待验收'&&t.evidence&&c.confirm===true,'请先附交付依据，再由老板确认')
   t.finished=d;t.appt='';msg='已验收'
  }else{
   if(dest==='待验收')t.evidence=clean(c.evidence,20000)
   else if(t.state==='待验收'||t.finished)t.evidence=''
   const newOwner=owner(c.owner||t.owner)
   if(t.owner!==newOwner){t.assigned=d;t.owner=newOwner}
   t.finished='';t.appt=time(c.appt);t.due=time(c.due)
   msg=t.appt?'更新约定和跟进':'更新事项'
  }
  who=t.owner;t.state=dest
  t.logs.unshift({on:d,body:note,state:dest,owner:t.owner,due:t.due,appt:t.appt,evidence:t.evidence})
  if(dest==='已完成'&&c.next){
   const title=clean(c.next,140),due=time(c.nextDue),appt=time(c.nextAppt),nid=id+'_next'
   s.tasks.unshift({id:nid,parent:t.id,project:pid,title,owner:t.owner,state:'待接单',assigned:d,finished:'',evidence:'',due,appt,description:note,logs:[{on:d,body:note,owner:t.owner,state:'待接单',due,appt}]})
   msg='已办结原事项，下一步仍保留'
  }
  break
 }
 case 'note':{
  const a=live(c.project)
  s.notes.unshift({id,project:a.id,body:clean(c.body,3000),source:clean(c.source,50),created:d})
  pid=a.id;msg='已补记项目动态';break
 }
 case 'asset':{
  const a=p(c.project),previous=c.prev?byId(s.assets,c.prev):null
  const path=clean(c.path||'',500,true),kind=choose(c.kind,kinds)
  const file=clean(c.file||'',180,true)
  ensure(!file||/^blob_[a-zA-Z0-9_-]+$/.test(file),'附件标识不正确')
  // A stored file needs its name (with the extension): without it the file has no type and no 本机软件 can open it.
  ensure(!file||typeof c.filename==='string'&&/\.[A-Za-z0-9]{1,5}$/.test(c.filename.trim()),'附了文件就要写 filename（带扩展名的文件名，如 旧餐桌.obj）','filename')
  if(previous)ensure(previous.project===a.id&&previous.kind===kind&&!s.assets.some(v=>v.prev===previous.id),'请基于同项目同类型的最新版本登记')
  const ver=clean(c.ver,25),title=clean(c.title,100)
  ensure(!s.assets.some(v=>v.project===a.id&&v.title===title&&v.ver===ver),'此项目已有同名同版资料')
  ensure(!previous||previous.ver!==ver,'新版请改版本号')
  if(['模型','设计图','效果图'].includes(kind))ensure(path||file,'请附原件或登记路径')
  if(c.preview){ensure(/^blob_[a-zA-Z0-9_-]+$/.test(c.preview),'预览标识有误');choose(c.previewType,['image/png','image/jpeg','image/webp'])}
  const colors=clean(c.colors||'',160,true).split(/[ ,，、]+/).filter(Boolean)
  ensure(colors.length<=8&&colors.every(color=>/^#[0-9a-f]{6}$/i.test(color)),'最多 8 个六位色号，如 #D3BEA9，空格分开')
  s.assets.unshift({id,project:a.id,kind,colors,preview:c.preview||'',previewType:c.previewType||'',room:clean(c.room||'',60,true),art:a.art,title,ver,body:clean(c.body,1800),avoid:clean(c.avoid,1000),rights:choose(c.rights,modes),path,file,filename:clean(c.filename||'',250,true),created:d,prev:c.prev||''})
  pid=a.id;msg=previous?'已登记新版「'+title+'」v'+ver+'，旧引用不变':'已登记资料「'+title+'」';break
 }
 case 'link':{
  const a=live(c.project),r=byId(s.assets,c.asset)
  ensure(a.id!==r.project&&r.rights!=='禁止复用','该资源不可跨项目引用')
  ensure(!a.refs.includes(r.id),'已经引用该版本')
  a.refs.push(r.id);pid=a.id;msg='已引用「'+r.title+'」v'+r.ver;break
 }
 case 'unlink':{
  const a=live(c.project)
  ensure(a.refs.includes(c.asset),'引用不存在')
  a.refs=a.refs.filter(v=>v!==c.asset);pid=a.id;msg='已取消引用，原件保留';break
 }
 case 'job':{
  const a=live(c.project),packet=knowledge(s,a.id,c.purpose,c.goal,c.selection)
  Practice.prepare(s,packet,c,d)
  s.jobs.unshift({id,project:a.id,packet,created:d,answer:'',provider:'',status:'待处理'})
  pid=a.id;msg='已保存设计任务与引用快照';break
 }
 case 'answer':{
  const job=byId(s.jobs,c.job);live(job.project)
  ensure(job.status!=='已采纳','已采纳版本已锁定，请新建任务')
  job.runs=job.runs||[]
  job.answer=clean(c.answer,32000);job.provider=clean(c.provider,100)
  job.runs.unshift({id,on:d,answer:job.answer,provider:job.provider,kind:'manual',skill:job.packet.skill?.version||'',trace:'手动导回，无法证明外部模型是否使用'})
  job.status='待审核';pid=job.project;msg='已保存草稿，等待人工审核';break
 }
 case 'outline':{
  const job=byId(s.jobs,c.job);live(job.project)
  ensure(job.status!=='已采纳','已采纳任务保持原样')
  Practice.canRun(s,job.packet,job.packet.skill?.model||'',d)
  const x=job.packet.skill
  job.runs=job.runs||[]
  job.answer=localOutline(job.packet);job.provider='本地程序 · 未调用模型'
  job.runs.unshift({id,on:d,answer:job.answer,provider:job.provider,kind:'local',skill:x?.version||'',trace:x?.calculation?'执行内置核对 · '+x.calculation.status:x?'载入专业判断 · 未经模型推理':'常规检查清单'})
  job.status='待审核';pid=job.project;msg='已执行本地检查并留下记录';break
 }
 case 'adopt':{
  const job=byId(s.jobs,c.job);live(job.project)
  ensure(job.status==='待审核'&&job.answer&&c.confirm===true,'需确认待审核的结果')
  job.status='已采纳';pid=job.project
  s.notes.unshift({id,project:pid,source:'设计任务 · 已复核',created:d,body:clean(c.note,2000),job:job.id})
  msg='采纳意见已记入项目';break
 }
 default:throw Error('未知操作')
 }
 return {msg,pid,doc,who,settled,...(about?{about}:{})}
}
