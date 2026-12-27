// Pictures and scans: places → rows and columns, the store of what was read, references, and the way through the real
// server with a scripted model. What needs macOS Vision or a browser is skipped where there is none.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {deflateSync,crc32} from 'node:zlib'
import {app} from '../src/server.mjs'
import {createEyes,findPicture,layout,pictureInfo,picturesOf,runner,sortOf,withEyes} from '../src/brain/eyes.mjs'
import {clearOld,findBrowser,formatsOf,makeFile,missingFrom,redraw,toPDF,withPage} from '../src/brain/pdf.mjs'
import {openArchive,readDocument,toHTML} from '../src/office.mjs'
import {fakeModel} from './fake-model.mjs'
const browser=findBrowser(),mac=runner().can.includes('image')
// A plain coloured picture, made here.
function png(w,h,[r,g,b]=[200,180,150]){
 const line=Buffer.alloc(1+w*3);for(let i=0;i<w;i++)line.set([r,g,b],1+i*3)
 const part=(t,d)=>{const n=Buffer.alloc(4),c=Buffer.alloc(4),x=Buffer.concat([Buffer.from(t),d]);n.writeUInt32BE(d.length);c.writeUInt32BE(crc32(x));return Buffer.concat([n,x,c])},head=Buffer.alloc(13);head.writeUInt32BE(w);head.writeUInt32BE(h,4);head.set([8,2,0,0,0],8)
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),part('IHDR',head),part('IDAT',deflateSync(Buffer.concat(Array(h).fill(line)))),part('IEND',Buffer.alloc(0))])
}
// [text, x, y, width, height] in points of a page → what a reader answers; deg turns the whole sheet.
function seen(w,h,list,deg=0){
 const a=deg*Math.PI/180,turn=(x,y)=>{const dx=x-w/2,dy=y-h/2;return [(w/2+dx*Math.cos(a)-dy*Math.sin(a))/w,(h/2+dx*Math.sin(a)+dy*Math.cos(a))/h]}
 return {w,h,b:list.map(([t,x,y,l,k,c=1])=>({t,c,q:[turn(x,y),turn(x+l,y),turn(x+l,y+k),turn(x,y+k)]}))}
}
const PRICE=[['南木家具 报价单',300,40,300,30],['名称',60,120,40,20],['规格',330,120,40,20],['数量',520,120,40,20],['金额',740,120,40,20],
 ['岩板餐桌',60,160,80,20],['1600×800',300,160,100,20],['2',535,160,10,20],['6,560.00',700,160,80,20],
 ['落地灯',60,200,60,20],['3',535,200,10,20],['1,284.00',700,200,80,20],['地毯',60,240,40,20],['2.4x3.4m',300,240,95,20],['1',535,240,10,20],['2,150.00',700,240,80,20]]
const TABLE=[['名称','规格','数量','金额'],['岩板餐桌','1600×800','2','6,560.00'],['落地灯','','3','1,284.00'],['地毯','2.4x3.4m','1','2,150.00']]
test('拍歪的报价单也还原成表格：空着的格还是空着',()=>{
 for(const deg of [0,2.2,-4]){const v=layout(seen(1000,700,PRICE,deg));assert.deepEqual(v.tables,[TABLE],'转了 '+deg+' 度');assert.match(v.text,/^南木家具 报价单\n名称 \| 规格/);assert.equal(sortOf({w:1000,h:700},v),'报价单或价目表')}
})
// The same sheet seen from the side: what is further away is smaller.
const aside=(v,k)=>({...v,b:v.b.map(p=>({...p,q:p.q.map(([x,y])=>{const z=1+k*(x-.5);return [.5+(x-.5)/z,.5+(y-.5)/z]})}))})
test('从侧面拍的报价单，金额不会串到别的货上',()=>{
 const rows=[['名称','规格','数量','单价','金额'],...['岩板餐桌','实木餐椅','布艺沙发','落地灯','羊毛地毯','遮光窗帘','床头柜','玄关柜'].map((n,i)=>[n,'规格'+(i+1),String(i+1),(100+i*7)+'.00',((100+i*7)*(i+1))+'.00'])],at=[60,300,520,640,800]
 const list=rows.flatMap((r,y)=>r.map((t,x)=>[t,at[x],100+y*44,[...t].reduce((n,c)=>n+(c>'~'?20:11),0),22]))
 for(const k of [.45,-.45,.3])assert.deepEqual(layout(aside(seen(1000,700,list),k)).tables,[rows],'侧着 '+k)
})
test('表格上面写着客户和日期、中间按房间分段，列照样对得上',()=>{
 const top=[['客户：林女士',60,80,130,20],['日期：2026-12-20',400,80,190,20]],v=layout(seen(1000,700,[...top,...PRICE]));assert.deepEqual(v.tables,[TABLE]);assert.match(v.text,/客户：林女士  日期：2026-12-20\n名称 \| 规格 \| 数量 \| 金额/)
 const rooms=[['名称',60,60,40,20],['数量',520,60,40,20],['金额',740,60,40,20],['客厅',60,100,40,20],['沙发',60,140,40,20],['1',535,140,10,20],['8,900.00',700,140,80,20],['主卧',60,180,40,20],['床',60,220,20,20],['1',535,220,10,20],['6,200.00',700,220,80,20],['床头柜',60,260,60,20],['2',535,260,10,20],['1,160.00',700,260,80,20]]
 assert.deepEqual(layout(seen(1000,700,rooms)).tables,[[['名称','数量','金额'],['客厅','',''],['沙发','1','8,900.00'],['主卧','',''],['床','1','6,200.00'],['床头柜','2','1,160.00']]])
})
test('两列隔得很远、有几格没认出来：行不会错开',()=>{
 const l=[];for(let i=0;i<26;i++){if(i>3)l.push(['货品'+i,150,100+i*56,190,60]);l.push([(1000+i)+'.00',1770,100+i*56,200,60])}
 const v=layout(seen(3000,4000,l));for(let i=4;i<26;i++)assert.ok(v.text.split('\n').includes('货品'+i+' | '+(1000+i)+'.00'),'货品'+i)
})
test('聊天里说到报价还是聊天截图；手机顶上的时间和电量不影响左右',async()=>{
 const chat=seen(780,1688,[['9:41',40,30,60,24],['5G 87%',660,30,90,24],['林女士',340,90,100,28],['上午 9:32',330,150,120,22],['上次那个沙发报价多少',128,200,330,30],['来着',128,250,66,30],['2.8 米的 8,900，单价含运费',290,340,360,30],['能便宜点吗',128,430,170,30],['8,500 最低了，周五前定可以',280,520,370,30],['送两个抱枕',280,570,170,30],['行',128,660,33,30]])
 const d=await createEyes({reader:{can:['image'],run:async()=>JSON.stringify([chat])}}).fill({kind:'image',text:''},png(5,4));assert.match(d.note,/聊天截图/)
 assert.equal(d.text.split('\n').slice(2).join('\n'),'上午 9:32\n（左）上次那个沙发报价多少\n（左）来着\n（右）2.8 米的 8,900，单价含运费\n（左）能便宜点吗\n（右）8,500 最低了，周五前定可以\n（右）送两个抱枕\n（左）行')
})
test('看不清的字单独说出来；聊天截图分得出左右两边',async()=>{
 assert.deepEqual(layout(seen(1000,700,[...PRICE.slice(0,4),['模糊',60,400,40,20,.2]])).unsure,['模糊'])
 const chat=seen(600,1200,[['林女士',250,40,100,24],['上午 9:32',240,120,120,20],['灰色那款偏',60,200,300,26],['暗',60,236,26,26],['好的，换一块',340,320,220,26],['周五能来吗',60,420,180,26]])
 const eyes=createEyes({reader:{can:['image'],run:async()=>JSON.stringify([chat])}}),d=await eyes.fill({kind:'image',text:''},png(4,4))
 assert.match(d.note,/聊天截图/);assert.equal(d.text,'林女士\n上午 9:32\n（左）灰色那款偏\n（左）暗\n（右）好的，换一块\n（左）周五能来吗')
})
test('同一张图只读一次；读不出时说实话，不编内容',async()=>{
 let n=0;const eyes=createEyes({reader:{can:['image'],run:async()=>{n++;return JSON.stringify([seen(1600,1200,[])])}}}),pic=png(8,8),blank={kind:'image',text:'',note:'x'}
 const [a,b]=await Promise.all([eyes.fill(blank,pic),eyes.fill(blank,pic)]);assert.equal(n,1);assert.deepEqual(a,b);assert.match(a.note,/没有读到字，像是现场照片或效果图/);assert.equal(a.text,'')
 const bad=createEyes({reader:{can:['image'],run:async()=>{throw Error('boom /private/x')}}}),e=await bad.fill(blank,pic);assert.match(e.note,/^这次没有读出图上的字，再试一次/);assert.doesNotMatch(e.note,/boom/)
 assert.match((await createEyes({reader:runner('linux')}).fill(blank,pic)).note,/没有现成的识字功能/)
 assert.match((await createEyes({reader:{can:['image'],run:async()=>'LANGUAGE'}}).fill(blank,pic)).note,/光学字符识别/)
 assert.deepEqual(readdirSync(tmpdir()).filter(f=>f.startsWith('workbench-eyes-')&&f.includes('never')),[])
})
test('扫描的 PDF：只读是图片的那几页，和有字的页按顺序合在一起；加了保护但能看的整份读',async()=>{
 const asked=[],reader={can:['pages','count'],run:async([what,,more])=>{asked.push(what+':'+more);return what==='count'?'2':JSON.stringify(more.split(',').map(p=>seen(1000,700,[['第'+p+'页的字',60,60,200,30]])))}},eyes=createEyes({reader})
 const d=await eyes.fill({kind:'pdf',text:'旧',scans:[2],texts:['甲方：南木','','乙方'],note:'第 2 页是图片'},Buffer.from('a'));assert.equal(d.text,'【第 1 页】\n甲方：南木\n\n【第 2 页】\n第2页的字\n\n【第 3 页】\n乙方');assert.match(d.note,/^第 2 页是扫描的/);assert.equal(d.scans,undefined)
 const p=await eyes.fill({kind:'pdf',text:'',scans:[0],note:'加了保护'},Buffer.from('b'));assert.match(p.text,/第1页的字[\s\S]*第2页的字/);assert.match(p.note,/加了保护，是照着画面读的/);assert.deepEqual(asked,['pages:2','count:undefined','pages:1,2'])
 const shut={kind:'pdf',text:'',scans:[0],note:'加了保护'};assert.equal((await createEyes({reader:{can:['pages','count'],run:async()=>'0'}}).fill(shut,Buffer.from('c'))).note,'加了保护')
})
test('长扫描件里有一页出错：其余的照读，说清是哪一页，再试只读那一页；加了保护的多少页都读完',async()=>{
 const asked=[];let bad=2;const one=n=>seen(1000,700,[['第'+n+'页的字',60,60,200,30]]),reader={can:['pages','count'],run:async([what,,more])=>{if(what==='count')return '260';asked.push(more);if(more.split(',').includes('10')&&bad-->0)throw Error('x');return JSON.stringify(more.split(',').map(one))}}
 const eyes=createEyes({reader}),doc=()=>({kind:'pdf',text:'',scans:Array.from({length:20},(_,i)=>i+1),texts:Array(20).fill(''),note:'x'}),has=(d,n)=>d.text.includes('第'+n+'页的字')
 const a=await eyes.fill(doc(),Buffer.from('long'));for(const n of [1,9,11,20])assert.ok(has(a,n),'第 '+n+' 页');assert.ok(!has(a,10));assert.match(a.text,/【第 10 页】\n（这一页这次没有读出来）/);assert.match(a.note,/第 10 页这次没有读出来，再试一次/)
 asked.length=0;const b=await eyes.fill(doc(),Buffer.from('long'));assert.deepEqual(asked,['10']);assert.ok(has(b,10)&&has(b,1));assert.doesNotMatch(b.note,/没有读出来/);await eyes.fill(doc(),Buffer.from('long'));assert.equal(asked.length,1)
 const shut=await eyes.fill({kind:'pdf',text:'',scans:[0],note:'加了保护'},Buffer.from('shut'));assert.ok(has(shut,260),'最后一页也读到')
 // What was said about the whole file and a line that a scanning app printed on the page both stay.
 const app=await eyes.fill({kind:'pdf',text:'x',scans:[2],texts:['甲方','扫描全能王 创建'],note:'页数太多，只读了前 2 页。第 2 页是图片，上面的字读不出来。'},Buffer.from('app'));assert.match(app.text,/【第 2 页】\n扫描全能王 创建\n第2页的字/);assert.match(app.note,/页数太多，只读了前 2 页/);assert.doesNotMatch(app.note,/读不出来/)
})
test('上次突然断电留下的临时文件，下次启动时清掉；正在用的不动',async()=>{
 const gone=spawnSync(process.execPath,['-e','']).pid,old=join(tmpdir(),'workbench-page-'+gone+'-AAAAAA'),mine=join(tmpdir(),'workbench-eyes-'+process.pid+'-AAAAAA');for(const d of [old,mine]){mkdirSync(d,{recursive:true});writeFileSync(join(d,'in.pdf'),'x')}
 try{await clearOld();assert.equal(existsSync(old),false);assert.equal(existsSync(mine),true)}finally{for(const d of [old,mine])rmSync(d,{recursive:true,force:true})}
})
test('图片的大小和方向从文件开头就知道',()=>{
 assert.deepEqual(pictureInfo(png(30,20)),{mime:'image/png',ext:'png',w:30,h:20,turn:1})
 // A photo of a phone held upright: stored lying down, with a mark that says so.
 const exif=Buffer.concat([Buffer.from('Exif\0\0II*\0','latin1'),Buffer.from([8,0,0,0,1,0,0x12,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0])]),len=Buffer.alloc(2);len.writeUInt16BE(exif.length+2)
 const jpg=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe1]),len,exif,Buffer.from([0xff,0xc0,0,17,8,0,100,0,200,3,1,0x22,0,2,0x11,1,3,0x11,1]),Buffer.alloc(20)])
 assert.deepEqual(pictureInfo(jpg),{mime:'image/jpeg',ext:'jpg',w:100,h:200,turn:6});assert.equal(pictureInfo(Buffer.from('不是图片，只是一段普通的文字内容')),null)
})
const STATE={projects:[{id:'p1',name:'云栖苑',cover:'blob_cover'}],assets:[{id:'a1',title:'客厅实景',filename:'客厅.jpg',file:'blob_a1',project:'p1'},{id:'a2',title:'别家效果图',filename:'x.png',file:'blob_a2',rights:'禁止复用'},{id:'a3',title:'合同',filename:'合同.pdf',file:'blob_a3'}],dispatch:{work:[]}}
test('图片写编号、文件名或标题都能找到；找不到就列出有哪些；禁止复用的不放',()=>{
 const files=[{id:'fl_1',name:'主卧.png',kind:'image'},{id:'fl_2',name:'现场照片.zip',kind:'archive'},{id:'fl_3',name:'报价.xlsx',kind:'table'}],at=t=>findPicture(t,{files,state:STATE})
 for(const t of ['fl_1','file:fl_1','主卧.png','主卧'])assert.equal(at(t).ref,'file:fl_1',t)
 assert.equal(at('现场照片.zip/一楼/门厅.jpg').ref,'file:fl_2/一楼/门厅.jpg');assert.equal(at('客厅实景').ref,'blob:blob_a1');assert.equal(at('asset:a1').ref,'blob:blob_a1');assert.equal(at('project:p1').ref,'blob:blob_cover')
 assert.match(at('别家效果图').why,/禁止复用/);assert.match(at('书房').why,/没有找到图片「书房」，能用的有：主卧\.png（fl_1）/);assert.equal(picturesOf(STATE).length,3);assert.match(findPicture('x',{}).why,/还没有发过图片/)
})
test('不带说明时是原来的读法；带说明就补上图里的字，并存回那份文件',async()=>{
 const kept=[],eyes={fill:async d=>({...d,text:'图上的字'})},read=(n,b)=>({kind:'image',text:'',size:b.length}),f=withEyes({eyes,read,load:async o=>o.blob==='blob_1'?Buffer.alloc(7):null,keep:(o,d)=>kept.push([o.file,d.text])})
 assert.deepEqual(await f('a.png',Buffer.alloc(3)),{kind:'image',text:'',size:3});assert.equal((await f('a.png',null,{space:'private',blob:'blob_1'})).size,7);await f('a.png',Buffer.alloc(3),{space:'private',file:'fl_1'});assert.deepEqual(kept,[['fl_1','图上的字']])
 await assert.rejects(f('a.png',null,{space:'private',blob:'blob_2'}),/原件找不到了/)
})
// ---------- papers ----------
test('没有浏览器时给网页版和打印办法；浏览器出错也一样，不会什么都拿不到',async()=>{
 const eyes=createEyes({reader:runner('linux'),browser:()=>''}),a={kind:'doc',title:'方案说明',data:{markdown:'# 一\n正文'}}
 for(const none of [()=>'',()=>'/bin/这里没有浏览器']){const r=await makeFile(a,'pdf',{eyes,browser:none});assert.equal(r.ext,'html');assert.match(String(r.bytes),/<aside>[^<]*存储为 PDF/);assert.match(String(r.bytes),/正文/)}
 assert.deepEqual(formatsOf(a),['docx','pdf','md','html']);assert.deepEqual(formatsOf({kind:'table',data:{as:'pdf'}}),['pdf','xlsx','csv']);assert.equal(formatsOf({kind:'doc',data:{slides:[{}]}})[0],'pptx')
 assert.equal(findBrowser({platform:'win32',env:{PROGRAMFILES:'C:/P'},exists:p=>/msedge/.test(p)}).endsWith('msedge.exe'),true);assert.equal(findBrowser({platform:'linux',exists:()=>false}),'')
 assert.deepEqual(missingFrom('合计 1,280 元，押金 500 元','合计 1280 元'),['500'])
})
test('真的做成 PDF：抬头、页码、金额都在，读回来不缺字；宽表横过来；用完不留临时文件',{skip:!browser&&'没有浏览器'},async t=>{
 // A folder of its own: other tests print at the same time, and their leftovers are not this one's.
 const mine=mkdtempSync(join(tmpdir(),'eyes-')),old=process.env.TMPDIR;process.env.TMPDIR=mine;t.after(()=>{if(old===undefined)delete process.env.TMPDIR;else process.env.TMPDIR=old;rmSync(mine,{recursive:true,force:true})})
 const left=()=>readdirSync(mine).filter(f=>f.startsWith('workbench-page-')).length,was=left(),eyes=createEyes({reader:runner('linux')})
 const md='## 一、范围\n客厅与主卧的软装。\n\n| 名称 | 金额 |\n|---|---|\n| 岩板餐桌 | 6,560 |',r=await makeFile({kind:'doc',title:'软装说明',data:{markdown:md}},'pdf',{eyes,firm:'示例设计所'})
 assert.equal(r.ext,'pdf');const back=await readDocument('a.pdf',r.bytes);assert.match(back.text,/示例设计所/);assert.match(back.text,/第 ?1 ?页/);assert.deepEqual(missingFrom(md,back.text),[])
 const cols=Array.from({length:12},(_,i)=>({name:'第'+(i+1)+'列',type:'money'})),wide=await makeFile({kind:'table',title:'大表',data:{columns:cols,rows:[cols.map((_,i)=>1000+i)]}},'pdf',{eyes}),box=/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(wide.bytes.toString('latin1'))
 assert.ok(Number(box[1])>Number(box[2]),'横着的 A4');assert.match((await readDocument('t.pdf',wide.bytes)).text,/1,011\.00/);assert.ok(left()<=was)
})
test('列很多的表打成 PDF：金额、日期、电话不会从中间断开；一般的报价单还是竖着',{skip:!browser&&'没有浏览器'},async()=>{
 const eyes=createEyes({reader:runner('linux')}),cols=['序号','项目名称','客户','地址','联系人','电话','开工日期','完工日期','合同金额','已收','未收','负责人'],row=i=>[i,'云栖苑 '+i+' 幢','林女士','示例市示例区示例路 '+i+' 号云栖苑','林女士','000-0000-000'+i,'2026-01-1'+i,'2026-12-2'+i,'1,280,00'+i+'.00','640,000.00','640,00'+i+'.00','老周'],table=(c,rows)=>'| '+c.join(' | ')+' |\n|'+c.map(()=>'---|').join('')+'\n'+rows.map(r=>'| '+r.join(' | ')+' |').join('\n'),across=b=>{const m=/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(b.toString('latin1'));return Number(m[1])>Number(m[2])}
 const r=await makeFile({kind:'doc',title:'项目一览',data:{markdown:table(cols,[1,2,3,4].map(row))}},'pdf',{eyes}),{text}=await readDocument('a.pdf',r.bytes);assert.ok(across(r.bytes));for(const i of [1,2,3,4])for(const x of ['1,280,00'+i+'.00','2026-12-2'+i,'000-0000-000'+i])assert.ok(text.includes(x),x)
 const q=await makeFile({kind:'doc',title:'报价',data:{markdown:table(['序号','名称','规格','品牌','数量','单位','单价','金额','备注'],[[1,'岩板餐桌','1600×800×750 mm','南木家具',2,'张','3,280.00','6,560.00','含运输与安装，不含上楼费']])}},'pdf',{eyes});assert.ok(!across(q.bytes));assert.match((await readDocument('q.pdf',q.bytes)).text,/3,280\.00[\s\S]*6,560\.00/)
})
test('打印用的浏览器连不出去：页面里的网址拿不到东西',{skip:!browser&&'没有浏览器'},async()=>{
 const {createServer}=await import('node:http');let hits=0;const s=createServer((q,r)=>{hits++;r.end('x')});await new Promise(r=>s.listen(0,'127.0.0.1',r))
 try{const u='http://127.0.0.1:'+s.address().port+'/a.png';const {pdf}=await toPDF('<!DOCTYPE html><img src="'+u+'"><p>正文</p>');assert.ok(pdf.length>500);assert.equal(hits,0)}finally{await new Promise(r=>s.close(r))}
})
test('躺着的照片画正、缩小，Word 能显示',{skip:!browser&&'没有浏览器'},async()=>{const v=pictureInfo(await redraw(png(300,200),'image/png',{max:150}));assert.deepEqual([v.ext,v.w,v.h],['jpg',150,100])})
test('苹果电脑自带的识字：打印出来的报价单拍成图，读回来还是表格',{skip:!(mac&&browser)&&'要苹果电脑和浏览器'},async()=>{
 const eyes=createEyes(),{pdf}=await toPDF(toHTML({title:'南木家具 报价单',markdown:'| 名称 | 数量 | 金额 |\n|---|---|---|\n| 岩板餐桌 | 2 | 6,560.00 |\n| 实木餐椅 | 8 | 4,480.00 |\n| 布艺沙发 | 1 | 8,900.00 |'})),[page]=await eyes.pictures(pdf,[1]);assert.ok(pictureInfo(page.bytes).h>1500)
 const d=await eyes.fill(readDocument('照片.png',page.bytes),page.bytes);assert.match(d.text,/岩板餐桌 \| 2 \| 6,560\.00/);assert.match(d.note,/像是报价单或价目表/);assert.equal(d.sheets[0].rows.length,4)
 const s=await eyes.fill({kind:'pdf',text:'',scans:[1],texts:['']},pdf);assert.match(s.text,/布艺沙发/);assert.match(s.note,/扫描件/)
})
// Pages drawn by the browser and read by the Mac's own reader, as they come from a phone, a scanner or a chat.
const eyed={skip:!(mac&&browser)&&'要苹果电脑和浏览器'},draw=(html,w,h,{scale=1,clear=false}={})=>withPage(async page=>{
 await page.send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:scale,mobile:false});if(clear)await page.send('Emulation.setDefaultBackgroundColorOverride',{color:{r:0,g:0,b:0,a:0}})
 await page.open('<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;font:24px/1.4 PingFang SC,sans-serif}table{border-collapse:collapse}td{padding:10px 14px}</style>'+html);return Buffer.from((await page.send('Page.captureScreenshot',{format:'png'})).data,'base64')
}),GOODS=['岩板餐桌','实木餐椅','布艺沙发','落地灯','羊毛地毯','遮光窗帘'].map((n,i)=>[n,String(i+1),(1280+i*37)+'.00']),grid=(rows,css='')=>'<table style="'+css+'">'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c).join('')).join('')+'</table>',readBack=async b=>(await createEyes().fill({kind:'image',text:''},b))
test('横着、倒着拍的单子，读回来行列还是对的',eyed,async()=>{
 for(const turn of [90,180]){const d=await readBack(await draw('<div style="position:absolute;left:100px;top:100px;width:800px;height:800px;transform:rotate('+turn+'deg)">'+grid([['名称','数量','金额'],...GOODS],'width:800px')+'</div>',1000,1000)),lines=d.text.split('\n');for(const g of GOODS)assert.ok(lines.includes(g.join(' | ')),turn+' 度：'+g+'\n'+d.text)}
})
test('列与列隔得很开、下面留白很多的单子：整列都读得到',eyed,async()=>{
 const rows=Array.from({length:24},(_,i)=>[GOODS[i%6][0]+(i+1),String(i+1),(1000+i*37)+'.00']),d=await readBack(await draw(grid([['名称','数量','金额'],...rows],'width:1350px;margin:75px;font-size:20px'),1500,2000)),lines=d.text.split('\n')
 assert.ok(rows.filter(r=>lines.includes(r.join(' | '))).length>=20,d.text)
})
test('很长的小票、很小的字、没有底色的图，都读得出来',eyed,async()=>{
 const slip=Array.from({length:70},(_,i)=>'货品'+(i+1)+'　'+(i*7+13)+'.50'),d=await readBack(await draw('<div style="padding:20px;line-height:1.5">'+slip.join('<br>')+'</div>',420,2560,{scale:2})),said=d.text.replace(/\s/g,'');assert.ok(slip.filter((_,i)=>said.includes((i*7+13)+'.50')).length>=68,d.text)
 const small=await readBack(await draw(grid(GOODS.map((g,i)=>[i+1,g[0],1200+i*85+'×'+(600+i*35),...g.slice(1)]),'font-size:10px;margin:12px'),420,330));for(const g of GOODS)assert.ok(small.text.includes(g[2]),g[2]+'\n'+small.text)
 for(const color of ['#000','#fff'])assert.match((await readBack(await draw('<p style="font-size:60px;margin:40px;color:'+color+'">一层平面图 1:100</p>',900,300,{clear:true}))).text,/一层平面图/)
})
// ---------- through the server ----------
const KEY='k'.repeat(32)
async function boot(t,steps,eyes){
 const fake=await fakeModel([body=>!body.tools?.length?'{}':(s=>typeof s==='function'?s():s)(steps.shift())]),folder=mkdtempSync(join(tmpdir(),'brain-eyes-')),server=app({folder:join(folder,'data'),key:KEY,maintenance:false,home:folder,brainOptions:{env:{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1},eyes}}})
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>{server.close(r);server.closeIdleConnections()});await fake.close();rmSync(folder,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/brain',head={Authorization:'Bearer '+KEY,'X-Studio-Space':'private'};let n=0
 const send=async(name,bytes)=>{const r=await fetch(base+'/files',{method:'POST',headers:{...head,'x-file-name':encodeURIComponent(name)},body:bytes});return {status:r.status,...await r.json()}}
 const say=async(text,files=[])=>{const r=await fetch(base+'/send',{method:'POST',headers:{...head,'Content-Type':'application/json'},body:JSON.stringify({id:'turn_'+String(++n).padStart(6,'0'),thread:'thread_0001',text,files})});const ev=(await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));return ev.at(-1).turn}
 const get=async path=>{const r=await fetch(base+path,{headers:head});return {status:r.status,type:r.headers.get('content-type')||'',name:decodeURIComponent(r.headers.get('content-disposition')||''),bytes:Buffer.from(await r.arrayBuffer())}}
 const post=async(path,body,raw,name='')=>{const r=await fetch(base.replace('/brain','')+path,{method:'POST',headers:{...head,...(raw?{'x-file-name':encodeURIComponent(name)}:{'Content-Type':'application/json'})},body:raw||JSON.stringify(body)});return {status:r.status,...await r.json()}}
 return {fake,send,say,get,post,folder,state:async()=>JSON.parse(String((await get('/../state')).bytes))}
}
const holds=(zip,pic)=>openArchive(zip).files.some(f=>/media\//.test(f.name)&&f.data().equals(pic))
const results=x=>x.fake.seen.findLast(s=>s.body.messages.some(m=>m.role==='tool')).body.messages.filter(m=>m.role==='tool').map(m=>String(m.content)).join('\n')
test('发一张报价单照片，助手读得到表格；做成幻灯片和 PDF，图在里面，改一处也行',async t=>{
 let id='',reads=0;const pic=png(300,200),reader={can:['image'],run:async()=>{reads++;return JSON.stringify([seen(1000,700,PRICE)])}},call=(name,args)=>()=>({calls:[{name,args:typeof args==='function'?args():args}]})
 const x=await boot(t,[
  call('read_file',()=>({file:id})),'看到了，三样东西。',
  call('write_document',()=>({title:'软装提案',reader:'自己',slides:[{layout:'cover',title:'云栖苑软装提案',pictures:[id]},{title:'客厅',points:['材质：浅色橡木','沙发 2.8 米'],pictures:[{file:'报价.png',caption:'参考'}]}]})),'做好了。',
  call('write_document',{title:'软装提案',reader:'自己',edits:[{old:'- 沙发 2.8 米',new:'沙发 3.2 米'}]}),'改好了。',
  call('write_document',{title:'说明',reader:'自己',markdown:'## 客厅\n\n![客厅](没有这张.png)'}),'没找到图。',
  call('write_document',{title:'说明',reader:'自己',markdown:'## 客厅\n\n![客厅](报价.png)',format:'pdf'}),'好了。',
 ],{reader,browser:()=>''})
 const up=await x.send('报价.png',pic);id=up.id;assert.equal(up.status,201);assert.equal(up.kind,'image');assert.match(up.preview,/南木家具/);assert.equal(reads,1)
 await x.say('这张单子上是什么',[id]);assert.match(results(x),/岩板餐桌/);assert.match(results(x),/报价单或价目表/);assert.equal(reads,1,'读过的不再读')
 const made=async text=>(await x.say(text)).items.find(i=>i.k==='artifact'||i.artifact||i.kind==='doc')
 const a=await made('做个提案'),aid=a.id||a.artifact;assert.match(results(x),/幻灯片「软装提案」已经做好/)
 const deck=await x.get('/artifacts/'+aid+'/download');assert.equal(deck.status,200);assert.match(deck.name,/软装提案\.pptx$/);const back=await readDocument('x.pptx',deck.bytes);assert.match(back.text,/浅色橡木/);assert.ok(holds(deck.bytes,pic),'原图在里面')
 const web=await x.get('/artifacts/'+aid+'/download?as=pdf');assert.match(web.type,/text\/html/);assert.match(web.name,/\.html$/);assert.match(String(web.bytes),/存储为 PDF/)
 const b=await made('沙发改成 3.2 米');assert.match((await readDocument('x.pptx',(await x.get('/artifacts/'+(b.id||b.artifact)+'/download')).bytes)).text,/3\.2 米/)
 await x.say('写个说明');assert.match(results(x),/没有找到图片「没有这张\.png」，能用的有：报价\.png/)
 const c=await made('用我发的那张');const word=await x.get('/artifacts/'+(c.id||c.artifact)+'/download?as=docx');assert.ok(holds(word.bytes,pic));assert.equal((await x.get('/artifacts/'+(c.id||c.artifact)+'/download?as=xlsx')).status,400)
})
// The smallest scan there is: one page that shows one picture and no words.
function scanned(){const l=[['','<</Type/Catalog/Pages 2 0 R>>'],['','<</Type/Pages/Kids[3 0 R]/Count 1>>'],['','<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>'],['','<</Length 26>>\nstream\nq 100 0 0 100 0 0 cm /I Do Q\nendstream'],['','<</Subtype/Image/Filter/DCTDecode/Length 4>>\nstream\nxxxx\nendstream']];return Buffer.from('%PDF-1.4\n'+l.map((x,i)=>(i+1)+' 0 obj\n'+x[1]+'\nendobj\n').join('')+'trailer\n<</Root 1 0 R/Size 6>>\n%%EOF')}
test('文件夹里的扫描件和资料里的图片，要用时当场去认；资料里的图能放进文档',async t=>{
 const asked=[],reader={can:['image','pages'],run:async([what])=>{asked.push(what);return JSON.stringify([seen(1000,700,[[what==='pages'?'验收单 已签字':'样板间 三号',60,60,300,30]])])}};let ref=''
 const call=(name,args)=>()=>({calls:[{name,args:typeof args==='function'?args():args}]}),x=await boot(t,[call('read_file',{file:'验收单.pdf'}),'好',call('read_file',{}),'好',call('read_file',()=>({file:ref})),'好',call('write_document',()=>({title:'资料图',reader:'自己',markdown:'![样板间]('+ref+')'})),'好'],{reader,browser:()=>''})
 const dir=join(x.folder,'客户资料');mkdirSync(dir);writeFileSync(join(dir,'验收单.pdf'),scanned())
 const add=await x.post('/brain/sources',{op:'add-folder',path:dir});assert.equal(add.status,200,JSON.stringify(add));for(let i=0;i<100&&!(await x.post('/brain/sources',{op:'refresh'})).items[0].count;i++)await new Promise(r=>setTimeout(r,50))
 await x.say('验收单签了没有');assert.match(results(x),/已签字/);assert.match(results(x),/扫描件/)
 const pic=png(40,30),made=await x.post('/change',{command:{type:'project',name:'云栖苑',category:'家装',phase:'',size:100,style:'',palette:'',brief:'软装',next:'选样',owner:'self',art:0,client:'',address:'',due:''}}),up=await x.post('/files',null,pic,'样板间.png'),st=(await x.state()).state;assert.equal(made.status,200,JSON.stringify(made).slice(0,300));const p=await x.post('/change',{command:{type:'asset',project:st.projects[0]?.id,kind:'材料',title:'样板间实景',room:'',ver:'01',body:'x',avoid:'x',rights:'内部复用',path:'',file:up.id,filename:'样板间.png'}})
 assert.equal(p.status,200,JSON.stringify(p).slice(0,300));await x.say('有哪些图');ref=/"ref":"(asset:[^"]+)"/.exec(results(x))[1]
 await x.say('看看这张');assert.match(results(x),/样板间 三号/);const a=(await x.say('放进文档')).items.find(i=>i.k==='artifact');assert.ok(holds((await x.get('/artifacts/'+a.id+'/download')).bytes,pic));assert.deepEqual(asked,['pages','image'])
})
