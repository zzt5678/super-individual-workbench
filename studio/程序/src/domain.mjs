import {Dispatch} from './dispatch.mjs'
import {Owner} from './owner.mjs'
import {Practice} from './practice.mjs'
// Domain contract v2. The same reducer is used in the offline and server editions.
export const kinds=['模型','设计图','效果图','风格笔记','材料']
export const purposes=['设计方案','效果图','Blender 建模']
export const phases=['需求沟通','概念设计','设计深化','施工落地','软装进场','竣工验收']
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
export function ensure(ok,text){if(!ok)throw Error(text)}
export function clean(v,n=200,optional=false){
 ensure(typeof v==='string'&&v.length<=n&&(optional||v.trim()),'请补全内容，单项上限 '+n+' 字');return v.trim()
}
export function choose(v,items){ensure(items.includes(v),'选项无效');return v}
export function byId(items,id){const item=items.find(v=>v.id===id);ensure(item,'未找到关联记录');return item}
export function emptyState(){return {schema:2,rev:0,projects:[],people:[],tasks:[],assets:[],jobs:[],notes:[],changes:[]}}
export function demoData(d){
 const s=emptyState(),date=n=>shift(d,n)
 s.people=[
 ['林知夏','知夏 Lin','主案设计师'],['陈屿','陈屿·深化','深化设计师'],['沈禾','小禾','软装设计师'],['周然','阿然','工程管家'],['许宁','Ning','视觉设计师']
 ].map(([name,nick,role],i)=>({id:'u'+i,name,nick,role,wx:'demo/staff'+i,groups:['设计所 · 全员'],added:date(-54)}))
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
 addTask(1,3,'地板进场前复验','受阻',-3,-1,'现场基层还没干，周然尚未交复验结果。')
 addTask(0,1,'复核餐厅平面图 v03','待验收',-2,0,'请对照现场记录检查拉椅空间。','陈屿交了第 3 版平面图，请确认长桌两侧各 3 个座位的排布。')
 addTask(2,4,'准备首轮材质意向板','进行中',0,2,'参考弧线公寓，突出木梁和亚麻。')
 addTask(1,2,'核对石材增项报价','进行中',0,1,'分列开孔和磨边费用，保留报价版本。')
 addTask(0,2,'补齐餐椅面料样卡','待接单',0,null,'核对供应商样卡，收齐后请主案确认。')
 addTask(2,0,'完成书墙初稿','进行中',-3,1,'整理可选方案，排除遮挡自然光的做法。')
 addTask(0,-1,'原木梁是否保留','进行中',-1,0,'业主想保留原梁。先看现场结构评估，再决定是否进入下一版。')
 const jobs=['确定材料方向','现场测量归档','完成方案复核','核对供应商清单','整理拍摄参考','核准节点变更','记录业主偏好','核实面料交期','整理现场签证','提交空间意向','复核灯位','完成立面排版','确认柜门分缝','整理会议决定','确认暖通点位','校验照明分区','校对软装报价']
 jobs.forEach((title,i)=>{let end=-(1+i*3%27);addTask(i%2,[0,1,2,3,4,0,2,3,1,0,4,1,3,0,1,4,2][i],title,'已完成',end-2,end+(i%6===1?-1:0),'内部派工记录。','虚构验收记录 R-'+(100+i)+' · 经主理人核对。',end)})
 add(0,'餐厅平面图','设计图','餐厅','03','禁止复用','六人位餐桌与座椅排布。','演示平面仅用于沟通排布，不含现场尺寸或开柜轨迹。','', 'dining.dxf')
 const pending=s.tasks.find(x=>x.id==='t2')
 pending.proof=s.assets.at(-1).id;pending.logs[0].fileId=pending.proof
 return Dispatch.init(Practice.init(s,d,true),d,true)
}
export function groupSamples(d){
 const m=(i,nick,days)=>({id:'staff'+i,nick,seen:days===null?'':shift(d,-days)})
 return {scope:'demo',groups:[
  {id:'a',name:'全案设计组',date:shift(d,-1),complete:true,members:[m(0,'知夏 Lin',1),m(1,'陈屿·深化',1),m(2,'小禾',3),m(5,'小北',null),m(6,'林深',5)]},
  {id:'b',name:'现场执行组',date:d,complete:true,members:[m(3,'阿然',0),m(1,'陈屿·深化',0),m(6,'林深',6),m(7,'林深',2),m(8,'门窗供应商',8)]},
  {id:'c',name:'软装协作组',date:shift(d,-3),complete:false,members:[m(2,'小禾',3),m(4,'Ning',4),m(9,'安安',15)]},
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
   const wx=input.scope+'/'+m.id, prior=map.get(wx)
   const row=prior||{wx,nick:m.nick,seen:'',existing:s.people.find(p=>p.wx===wx)?.id||'',groups:[]}
   if(!row.groups.includes(g.name))row.groups.push(g.name)
   if(m.seen>row.seen){row.seen=m.seen;row.nick=m.nick}
   map.set(wx,row)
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
export function change(state,c,d,id,via='老板登记'){
 ensure(isDate(d)&&typeof id==='string'&&/^[a-zA-Z0-9_-]+$/.test(id),'操作标识无效')
 const s=structuredClone(state),p=pid=>byId(s.projects,pid),u=uid=>byId(s.people,uid)
 const live=pid=>{const item=p(pid);ensure(!item.closed,'项目已经交付，请先重新打开');return item}
 const owner=uid=>{if(uid==='self')return uid;const a=u(uid);ensure(!a.left,'请选择在岗成员');return a.id}
 let msg='',pid='',doc='',who=''
 const time=v=>{ensure(!v||isDate(v),'日期无效');return v||''}
 const art=v=>{ensure(Number.isInteger(v)&&v>=0&&v<=5,'封面索引错误');return v}
 Practice.init(s,d);Dispatch.init(s,d)
 if(c.type.startsWith('d-'))({msg,pid,doc,who}=Dispatch.apply(s,c,d,id,via))
 else if(c.type.startsWith('o-'))({msg,pid,doc,who}=Owner.apply(s,c,d,id))
 else if(c.type.startsWith('sk-'))msg=Practice.apply(s,c,d,id)
 else switch(c.type){
 case 'past':{
  const name=clean(c.name,65),closed=time(c.closed)
  ensure(closed&&closed<=d,'请提供实际交付日期')
  ensure(!s.projects.some(a=>a.name===name),'已有同名项目，请选择现有记录')
  s.projects.unshift({id,name,closed,created:d,updated:d,refs:[],type:clean(c.category,35),phase:'已交付',size:null,style:clean(c.style||'',80,true)||'风格待整理',palette:'',brief:'',summary:clean(c.summary||'',1600,true),owner:'self',next:'',art:art(c.art)})
  pid=id;msg='已登记旧案，可以整理经验';break
 }
 case 'project':{
  const a=c.id?live(c.id):{id,refs:[],closed:'',created:d}
  ensure(c.size===null||Number.isFinite(c.size)&&c.size>0&&c.size<100000,'请确认项目面积')
  Object.assign(a,{name:clean(c.name,65),type:clean(c.category,35),phase:choose(c.phase,phases),size:c.size,style:clean(c.style,80,true),palette:clean(c.palette,240,true),brief:clean(c.brief,1200,true),owner:owner(c.owner),next:clean(c.next,180,true),art:art(c.art)})
  if(c.cover){ensure(/^blob_[a-zA-Z0-9_-]+$/.test(c.cover),'封面标识有误');a.cover=c.cover;a.coverType=choose(c.coverType,['image/png','image/jpeg','image/webp'])}
  if(!c.id)s.projects.unshift(a)
  pid=a.id;msg=c.id?'更新项目':'创建项目';break
 }
 case 'deliver':{
  const a=live(c.project)
  ensure(!s.tasks.some(t=>t.project===a.id&&!t.finished),'尚有未完成事项，请先处理')
  a.summary=clean(c.summary,1600);a.closed=d;pid=a.id;msg='已交付并归档';break
 }
 case 'reopen':{
  const a=p(c.project);ensure(a.closed,'此项目仍在进行');if(a.owner!=='self'&&u(a.owner).left)a.owner='self';a.closed='';if(!phases.includes(a.phase))a.phase='需求沟通';pid=a.id;msg='重新开展项目';break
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
  const a=c.id?u(c.id):{id,added:d,nick:'',groups:[],wx:''}
  a.name=clean(c.name,80);a.role=clean(c.role,50)
  if(c.clearAvatar){a.avatar='';a.avatarType=''}
  if(c.avatar){ensure(/^blob_[a-zA-Z0-9_-]+$/.test(c.avatar),'头像标识有误');a.avatar=c.avatar;a.avatarType=choose(c.avatarType,['image/png','image/jpeg','image/webp'])}
  if(!c.id)s.people.push(a);msg=c.id?'已更新姓名和岗位':'已添加成员';who=a.id;break
 }
 case 'import':{
  ensure(Array.isArray(c.rows)&&c.rows.length&&c.rows.length<=1500,'请选择要导入的成员')
  let added=0,joined=0
  for(const [i,r] of c.rows.entries()){
   ensure(/^[a-zA-Z0-9_.@-]{1,100}\/[a-zA-Z0-9_.@-]{1,100}$/.test(r.wx)&&Array.isArray(r.groups)&&r.groups.length,'成员标识或群组有误')
   let a=s.people.find(v=>v.wx===r.wx)
   if(!a){
    a={id:id+'_'+i,added:d,nick:clean(r.nick,80),name:clean(r.name||r.nick,80),role:clean(r.role||'未设岗位',50),groups:[],wx:r.wx}
    s.people.push(a);added++
   }else joined++
   a.groups=[...new Set([...a.groups,...r.groups.map(g=>clean(g,80))])]
  }
  msg='新增 '+added+' 人，已有 '+joined+' 人保留原名';break
 }
 case 'task':{
  const a=live(c.project)
  const task={id,project:a.id,title:clean(c.title,140),owner:owner(c.owner),state:'待接单',description:clean(c.description,1500),assigned:d,finished:'',evidence:'',due:time(c.due),appt:time(c.appt)}
  task.logs=[{on:d,body:task.description,state:task.state,owner:task.owner,due:task.due,appt:task.appt}]
  s.tasks.unshift(task);pid=a.id;doc=id;who=task.owner;msg='派工已登记，未外发';break
 }
 case 'book':{
  const t=byId(s.tasks,c.id);live(t.project)
  ensure(/联系|预约|约时间|确认.*时间|确认.*日期/.test(t.title)&&!t.parent&&!t.appt&&!t.finished&&t.state!=='待验收'&&c.confirm===true,'请核实当前联系状态')
  const title=clean(c.next,140),note=clean(c.note,1200),appt=time(c.nextAppt),due=time(c.nextDue)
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
  const note=clean(c.note,1600),dest=choose(c.state,statuses)
  ensure(!t.finished||dest==='进行中','已完成事项只可重新打开')
  if(dest==='已完成'){
   ensure(t.state==='待验收'&&t.evidence&&c.confirm===true,'请先附交付依据，再由主理人确认')
   t.finished=d;t.appt='';msg='已验收'
  }else{
   if(dest==='待验收')t.evidence=clean(c.evidence,1200)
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
  if(previous)ensure(previous.project===a.id&&previous.kind===kind&&!s.assets.some(v=>v.prev===previous.id),'请基于同项目同类型的最新版本登记')
  const ver=clean(c.ver,25),title=clean(c.title,100)
  ensure(!s.assets.some(v=>v.project===a.id&&v.title===title&&v.ver===ver),'此项目已有同名同版资料')
  ensure(!previous||previous.ver!==ver,'新版请改版本号')
  if(['模型','设计图','效果图'].includes(kind))ensure(path||file,'请附原件或登记路径')
  if(c.preview){ensure(/^blob_[a-zA-Z0-9_-]+$/.test(c.preview),'预览标识有误');choose(c.previewType,['image/png','image/jpeg','image/webp'])}
  const colors=clean(c.colors||'',160,true).split(/[ ,，、]+/).filter(Boolean)
  ensure(colors.length<=8&&colors.every(color=>/^#[0-9a-f]{6}$/i.test(color)),'最多 8 个六位色号，如 #D3BEA9，空格分开')
  s.assets.unshift({id,project:a.id,kind,colors,preview:c.preview||'',previewType:c.previewType||'',room:clean(c.room,60),art:a.art,title,ver,body:clean(c.body,1800),avoid:clean(c.avoid,1000),rights:choose(c.rights,modes),path,file,filename:clean(c.filename||'',250,true),created:d,prev:c.prev||''})
  pid=a.id;msg=previous?'已登记新版，旧引用不变':'已登记设计资源';break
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
 if(!c.type.startsWith('d-'))Dispatch.sync(s,c,d,id)
 if(pid)p(pid).updated=d
 s.rev++
 s.changes.unshift({id,on:d,msg,project:pid,task:doc,owner:who})
 return s
}
