import test from 'node:test'
import assert from 'node:assert/strict'
import {searchPieces,searchNear,searchTerms,searchScore,snippetParts,fileKind,fileKindLabels,routeOf,parseRoute,actorName,journalLine,phoneNote,kbHeight,plainError,pruneDrafts} from '../src/ui-core.mjs'

test('搜索拆词：去掉口头语和语气词，多词分开，单字只在没有更长的词时保留',()=>{
 const cases=[
  ['',[]],
  ['   ',[]],
  ['餐厅',['餐厅']],
  ['餐厅 移门',['餐厅','移门']],
  ['餐厅，移门；吊灯',['餐厅','移门','吊灯']],
  ['上次那个餐厅怎么做的',['餐厅']],
  ['光影庭院的吊灯',['光影庭院的吊灯']],
  ['吊灯吗',['吊灯']],
  ['灯 餐厅',['餐厅']],
  ['灯',['灯']],
  ['那个',['那个']],
  ['PDF 平面图',['pdf','平面图']],
  ['餐厅 餐厅',['餐厅']],
  ['餐厅的做法',['餐厅']],
  ['餐桌排布',['餐桌排布']]
 ]
 for(const [q,want]of cases)assert.deepEqual(searchTerms(q),want,q)
})
test('没有整词命中时按两字片段找最接近的（CVA-2）',()=>{
 const rows=[
  ['餐桌排布','六人位餐桌与座椅排布',0.67],
  ['六人餐桌','六人位餐桌与座椅排布',0.67],
  ['长桌座位','请确认长桌两侧各 3 个座位的排布',0.67],
  ['餐厅灯光','灯光集中在桌面，避免直射光',0],
  ['餐桌排布','整理一下发票',0],
  ['餐厅','六人位餐桌',0],
  ['排布','六人位餐桌与座椅排布',0]
 ]
 for(const [q,text,want] of rows)assert.equal(searchNear(text,searchTerms(q)),want,q+' / '+text)
 assert.deepEqual(searchPieces(['餐桌排布','pdf']),['餐桌','桌排','排布','pd','df'])
})

test('搜索计分与摘录高亮',()=>{
 assert.equal(searchScore('光影庭院 餐厅移门',['餐厅','移门']),2)
 assert.equal(searchScore('光影庭院',['餐厅','移门']),0)
 assert.equal(searchScore(null,['x']),0)
 assert.equal(searchScore('ABC',['abc']),1)
 const cases=[
  ['',['a'],[]],
  ['餐厅移门改成推拉',['移门'],[{text:'餐厅',mark:false},{text:'移门',mark:true},{text:'改成推拉',mark:false}]],
  ['移门',['移门'],[{text:'移门',mark:true}]],
  ['a  b',['z'],[{text:'a b',mark:false}]],
  ['Cafe 餐厅',['cafe','餐厅'],[{text:'Cafe',mark:true},{text:' ',mark:false},{text:'餐厅',mark:true}]]
 ]
 for(const [text,terms,want]of cases)assert.deepEqual(snippetParts(text,terms),want,text)
 const long='一'.repeat(100)+'吊灯'+'二'.repeat(100)
 const parts=snippetParts(long,['吊灯'],30)
 assert.equal(parts[0].text,'…')
 assert.equal(parts.at(-1).text,'…')
 assert(parts.some(p=>p.mark&&p.text==='吊灯'))
 assert(parts.reduce((n,p)=>n+(p.text==='…'?0:p.text.length),0)===30)
})

test('文件类型：按扩展名分出图纸、文档、表格、模型等，读不出就叫资料',()=>{
 const cases=[['平面图.PDF','pdf'],['a/b/立面.dwg','dwg'],['C:\\图纸\\x.dxf','dxf'],['报价.xlsx','xls'],['说明.docx','doc'],['汇报.key','ppt'],['照片.HEIC','img'],['模型.3dm','model'],['场景.skp','model'],['资料.7z','zip'],['备注.md','txt'],['README','other'],['.hidden','other'],['x.exe','other'],['',  'other'],[null,'other']]
 for(const [name,want]of cases)assert.equal(fileKind(name),want,String(name))
 for(const k of ['pdf','dwg','dxf','doc','xls','ppt','img','model','zip','txt','other'])assert(fileKindLabels[k],k)
})

test('页面地址：各页有自己的地址，项目详情带编号，坏地址回首页',()=>{
 const pages=[[0,'',''],[1,'','#projects'],[1,'p0','#projects/p0'],[2,'','#library'],[3,'','#employees'],[4,'','#report'],[5,'','#methods'],[6,'p1','#record/p1'],[7,'','#schedule'],[8,'','#dispatch'],[9,'','#skills'],[10,'','#skill-history'],[11,'','#settings']]
 for(const [view,project,hash]of pages){
  assert.equal(routeOf({view,project}),hash,view+' '+project)
  assert.deepEqual(parseRoute(hash),{view,project},hash)
 }
 const bad=[['#nowhere',{view:0,project:''}],['#record',{view:1,project:''}],['#projects/<script>',{view:1,project:''}],['#projects/%E0%A4%A',{view:1,project:''}],['#/settings',{view:11,project:''}],['#library/p0',{view:2,project:''}],[undefined,{view:0,project:''}],['#projects/'+'x'.repeat(81),{view:1,project:''}]]
 for(const [hash,want]of bad)assert.deepEqual(parseRoute(hash),want,String(hash))
 assert.equal(routeOf({view:99}),'')
 assert.equal(routeOf(),'')
})

test('操作记录写成人话：谁、做了什么、对象',()=>{
 const actors=[['owner','你'],['','你'],[undefined,'你'],['staff:林知夏','林知夏'],['staff:','员工'],['ai:inbox','内置 AI'],['agent:','外部助手'],['agent:codex','外部助手 · codex'],['import','聊天导入'],['weird','系统']]
 for(const [a,want]of actors)assert.equal(actorName(a),want,String(a))
 const lines=[
  [{type:'o-entry',actor:'owner',command:{body:'沈禾后天发软装清单'}},'你交代了一件事：沈禾后天发软装清单'],
  [{type:'d-reply',actor:'staff:陈屿'},'陈屿交回了活'],
  [{type:'inbox-add',actor:'ai:x',command:{items:[1,2,3]}},'内置 AI 放进待确认 3 条'],
  [{type:'sk-version',actor:'owner'},'你整理了经验'],
  [{type:'mystery'},'你做了一项其他修改'],
  [{type:'o-brandnew'},'你处理了一件工作'],
  [{type:'d-reassign',actor:'owner'},'你换人重派'],
  [{type:'sk-note',actor:'owner',command:{text:'吊顶先放样'}},'你记了一条经验：吊顶先放样'],
  [{type:'ai-run',actor:'ai:openai'},'内置 AI 跑了一次做法'],
  [{type:'o-entry',command:{body:'字'.repeat(50)}},'你交代了一件事：'+'字'.repeat(39)+'…'],
  [{type:'project',command:{name:'  光影\n庭院 '}},'你改了项目信息：光影 庭院'],
  [null,'你做了一项其他修改'],
  [{type:'restore',actor:'owner'},'你恢复了一份备份'],
  [{type:'import-export',actor:'import',via:'export-file',command:{type:'import-export'}},'你导入了一份导出文件'],
  [{type:'inbox-add',actor:'import',command:{items:[{}]}},'聊天导入放进待确认 1 条'],
  [{type:'inbox-add',actor:'agent:我的 Claude',command:{items:[{}]}},'外部助手 · 我的 Claude 放进待确认 1 条'],
  [{type:'inbox-add',actor:'ai:parse',command:{items:[{},{}]}},'内置 AI 放进待确认 2 条'],
  [{type:'inbox-accept',actor:'owner',command:{id:'x',about:'给周然派活：灯具清单，周五交（来自12月群聊）'}},'你确认了：给周然派活：灯具清单，周五交（来自12月群聊）'],
  [{type:'inbox-reject',actor:'owner',command:{id:'x',reason:'重复',about:'记住：报价单一律发 PDF（来自设计组群）'}},'你放弃了：记住：报价单一律发 PDF（来自设计组群）'],
  [{type:'inbox-accept-high',actor:'owner',command:{about:'3 条：新增同事：苏棠（来自往年资料）；记住：周一不排现场（来自设计组群） 等'}},'你确认了 3 条：新增同事：苏棠（来自往年资料）；记住：周一不排现场（来自设计组群） 等'],
  [{type:'inbox-accept',actor:'owner',command:{id:'x'}},'你确认了一条提议']
 ]
 for(const [item,want]of lines)assert.equal(journalLine(item),want,JSON.stringify(item))
})

test('操作记录覆盖所有命令种类，不落到笼统说法',()=>{
 const types=['past','project','deliver','reopen','transfer','task','progress','book','note','asset','link','unlink','job','outline','answer','adopt','staff','import','alias','asset-scope','undo',
  'inbox-add','inbox-accept','inbox-accept-high','inbox-reject','inbox-clear-decided','memory-add','memory-edit','memory-remove',
  'sk-quick','sk-record','sk-dismiss','sk-import','sk-verify','sk-consent','sk-create','sk-check','sk-pause','sk-retire','sk-grade','sk-deploy','sk-disable','sk-note','sk-note-edit','sk-note-status','sk-use','sk-adopt',
  'o-approve','o-assign','o-cancel','o-decide','o-entry','o-later','o-mark-sent','o-nudge','o-project','o-restore','o-result','o-return','o-tidy','o-undo','o-update',
  'd-accept','d-back','d-close','d-mark-sent','d-note','d-nudge','d-park','d-reassign','d-record','d-renew','d-reply','d-send','d-wait',
  'ai-run','ai-exam','ai-digest','ai-extract','restore','import-export','direct']
 for(const type of types){const line=journalLine({type,actor:'owner'});assert.doesNotMatch(line,/改了一条记录|其他修改/,type)}
})

test('键盘高度只在合理范围内生效',()=>{
 const cases=[[800,500,0,300],[800,800,0,0],[800,820,0,0],[800,500,20,280],[800,0,0,0],['800','499.6',0,300],[undefined,undefined,0,0]]
 for(const [inner,vv,off,want]of cases)assert.equal(kbHeight(inner,vv,off),want,[inner,vv,off].join(','))
})

test('错误说明：网络、超时、程序错误都换成能照做的话，中文提示原样保留',()=>{
 const net='连不上工作台。请确认所里那台电脑开着、网络通畅，再试一次。',slow='工作台没有及时回应，请稍后再试。',other='操作没有完成，请刷新页面后再试。'
 const cases=[
  ['Failed to fetch','',net],['Load failed','',net],['NetworkError when attempting to fetch resource.','',net],['The Internet connection appears to be offline.','',net],['net::ERR_CONNECTION_REFUSED','',net],
  ['The operation was aborted.','AbortError',slow],['signal timed out','TimeoutError',slow],['','AbortError',slow],
  ["Cannot read properties of undefined (reading 'x')",'TypeError',other],['x is not defined','',other],['Unexpected token < in JSON','',other],['','',other],[undefined,'',other],
  ['这条记录刚被别人改过','','这条记录刚被别人改过'],['请填写标题','','请填写标题'],['好','',other],['读取失败 TypeError: Cannot read properties','',other]
 ]
 for(const [m,name,want]of cases)assert.equal(plainError(m,name),want,String(m))
})

test('未保存草稿：只留一周内最新的几份，格式不对的丢掉',()=>{
 const day=86400000,now=100*day
 const map={a:{at:now-1,fields:{x:'1'}},b:{at:now-8*day,fields:{}},c:{at:now-2,fields:{}},d:{at:'x',fields:{}},e:null,f:{at:now-3},g:{at:now-4,fields:{}}}
 assert.deepEqual(Object.keys(pruneDrafts(map,now)),['a','c','g'])
 assert.deepEqual(Object.keys(pruneDrafts(map,now,2)),['a','c'])
 assert.deepEqual(pruneDrafts(null,now),{})
 assert.deepEqual(pruneDrafts('bad',now),{})
})

test('手机访问关掉后照实说之前连过几台、再打开后是否仍然有效',()=>{
 const on={id:'a'},off={id:'b',disabled:true}
 for(const [enabled,list,want] of [
  [true,[],'还没有手机连上。'],
  [true,[on],''],
  [false,[],'已关闭。还没有手机连上过。'],
  [false,[on],'已关闭。之前连过的 1 台手机再打开后仍然有效，不用重新配对。这台电脑换了网络地址时才要重新配对；不想让它们再连上，可以在下面删除。'],
  [false,[on,off],'已关闭。之前连过的 2 台手机再打开后仍然有效，不用重新配对（停用的 1 台除外）。这台电脑换了网络地址时才要重新配对；不想让它们再连上，可以在下面删除。'],
  [false,[off],'已关闭。之前连过的 1 台手机都已停用。这台电脑换了网络地址时才要重新配对；不想让它们再连上，可以在下面删除。'],
  [false,null,'已关闭。还没有手机连上过。']
 ])assert.equal(phoneNote(enabled,list),want,JSON.stringify([enabled,list]))
})
