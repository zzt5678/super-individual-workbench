// Slides: the package, what stands where, pictures without distortion, and reading .pptx files back.
import test from 'node:test'
import assert from 'node:assert/strict'
import {openArchive,Pack,readDocument,toHTML,writeDocx} from '../src/office.mjs'
import {LAYOUTS,place,slidesHTML,slidesMarkdown,tidy,writePptx} from '../src/slides.mjs'
import {findBrowser,toPDF} from '../src/brain/pdf.mjs'
const pic=(w,h,n=0)=>({bytes:Buffer.from('图'+n),mime:'image/png',ext:'png',w,h}),pictures=new Map([['a',pic(1600,1067,1)],['b',pic(900,1600,2)],['c',pic(1600,1067,3)],['d',pic(3000,1000,4)]])
const SLIDES=[{layout:'cover',title:'云栖苑软装提案',subtitle:'安静、耐用的家',pictures:['a']},{title:'三件事',points:['收纳：玄关补一组','光线：只留一层纱帘']},{layout:'picture',title:'客厅',points:['浅色橡木'],pictures:[{file:'a',caption:'效果示意'}]},{layout:'grid',title:'意向',pictures:['a','b','c','d','a']},{layout:'table',title:'报价',table:{columns:['名称','金额'],rows:[['餐桌',6560],['椅子 <A&B>',4480],['合计',11040]]}},{layout:'closing',title:'谢谢'}]
const parts=b=>new Map(openArchive(b).files.map(f=>[f.name,f.data()]))
// Every tag closed in order: enough to catch a broken package without an XML library.
function wellFormed(name,xml){const open=[];for(const m of xml.replace(/<\?[^>]*\?>/g,'').matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi)){assert.ok(m[2],name+' 在 '+xml.slice(m.index,m.index+60));if(m[1])assert.equal(open.pop(),m[2],name);else if(!m[4])open.push(m[2])}assert.deepEqual(open,[],name)}
test('写出来的 pptx 是完整的：每个部件都有登记，关系都指得到，XML 都闭合',()=>{
 const p=parts(writePptx({title:'提案',slides:SLIDES,pictures,firm:'示例 & 设计所',accent:'#8c6a4f'})),types=p.get('[Content_Types].xml').toString()
 for(const [name,b] of p){if(!/\.(?:xml|rels)$/.test(name))continue;wellFormed(name,b.toString());if(!/\.rels$|Content_Types/.test(name))assert.ok(types.includes('PartName="/'+name+'"'),name+' 没有登记')}
 for(const [name,b] of p)if(name.endsWith('.rels'))for(const m of b.toString().matchAll(/Target="([^"]+)"/g)){const base=name.replace(/_rels\/[^/]+$/,''),to=new URL(m[1],'http://x/'+base).pathname.slice(1);assert.ok(p.has(decodeURI(to)),name+' 指向 '+to)}
 assert.equal([...p.keys()].filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).length,6);assert.equal([...p.keys()].filter(n=>n.startsWith('ppt/slideLayouts/slideLayout')).length,Object.keys(LAYOUTS).length)
 assert.equal([...p.keys()].filter(n=>n.startsWith('ppt/media/')).length,4,'同一张图只存一份');assert.match(p.get('ppt/theme/theme1.xml').toString(),/<a:accent1><a:srgbClr val="8C6A4F"/)
})
test('图片只裁不变形：露出来的那块和框一样的比例；都不出页',()=>{
 const {pages}=place({slides:SLIDES,pictures})
 for(const p of pages)for(const b of p.boxes){
  assert.ok(b.x>=-.001&&b.y>=-.001&&b.x+b.w<=13.34&&b.y+(b.h||0)<=7.51,p.layout+' 出页了');if(b.k!=='pic')continue
  const [l,t,r,d]=b.crop,shown=b.pic.w*(1-l-r)/(b.pic.h*(1-t-d));assert.ok(Math.abs(shown/(b.w/b.h)-1)<.02,p.layout+' 变形了');assert.ok((1-l-r)*(1-t-d)>.29)
 }
 const cover=pages[0].boxes.find(b=>b.k==='pic');assert.equal(cover.h,7.5,'封面的图占满整个高度')
 const whole=place({slides:[{layout:'picture',title:'平面图',pictures:[{file:'d',whole:true}]}],pictures}).pages[0].boxes.find(b=>b.k==='pic');assert.deepEqual(whole.crop,[0,0,0,0])
})
test('一页放不下就接着排下一页，一条一行都不丢',()=>{
 const points=Array.from({length:40},(_,i)=>'第'+(i+1)+'条，这一条写得稍微长一点，看看会不会挤在一起'),rows=Array.from({length:60},(_,i)=>['货品'+(i+1),i])
 const v=place({slides:[{title:'很多条',points},{title:'长表',table:{columns:['名称','数'],rows}},{title:'图多',pictures:Array(14).fill('a')}],pictures}),said=JSON.stringify(v.pages)
 assert.ok(v.pages.length>7);for(const p of points)assert.ok(said.includes(p.slice(0,8)),p);for(const [n] of rows)assert.ok(said.includes('"'+n+'"'),n);assert.match(said,/长表（续）/)
 assert.equal(v.pages.flatMap(p=>p.boxes).filter(b=>b.k==='pic').length,14)
})
const drawn=v=>v.pages.map(p=>p.boxes.filter(b=>b.k==='pic').length)
test('给了的图和表都会出现：版式里放不下的，接着另起一页',()=>{
 const table={columns:['名称','金额'],rows:[['沙发',8900]]},count=s=>drawn(place({slides:[s],pictures})).reduce((a,n)=>a+n,0),text=s=>JSON.stringify(place({slides:[s],pictures}).pages)
 assert.equal(count({layout:'cover',title:'封面',pictures:['a','b']}),2,'封面第二张图');assert.equal(count({layout:'table',title:'报价',table,pictures:['a']}),1,'表格页的图');assert.equal(count({layout:'closing',title:'谢谢',pictures:['b']}),1,'封底的二维码')
 const code=place({slides:[{layout:'closing',title:'谢谢',pictures:['b']}],pictures}).pages[0].boxes.find(b=>b.k==='pic');assert.deepEqual(code.crop,[0,0,0,0],'二维码不裁')
 for(const layout of ['picture','cover'])assert.match(text({layout,title:'客厅',pictures:['a'],table}),/沙发/,layout+' 页的表')
})
test('文字很长、列很多、格子很高：排成页以后一个字都不丢，金额不从中间断开',{skip:!findBrowser()&&'没有浏览器'},async()=>{
 const long='这一格把施工要求整段写进来，没有分段也没有分条，看看排不排得下。'.repeat(28)+'末尾一',point='老板把整段聊天贴进来，没有分段也没有分条，全部挤在一起。'.repeat(34)+'末尾二',caption='效果示意，最终以现场为准，颜色会有些差别，这里图注写得很长'
 const money=Array.from({length:12},(_,i)=>(1280000+i*1001).toLocaleString('en-US')+'.00'),slides=[
  {layout:'table',title:'要求',table:{columns:['项目','要求'],rows:[['墙面',long],['地面','平整']]}},{title:'说明',points:[point]},
  {layout:'table',title:'每月收款',table:{columns:['项目',...money.map((_,i)=>(i+1)+' 月')],rows:[['云栖苑',...money]]}},
  {layout:'cover',title:'封面写太多',points:Array.from({length:12},(_,i)=>'封面第 '+(i+1)+' 条，写得不短，占一整行还要多一些的样子')},
  {layout:'grid',title:'六张图',pictures:['a','b','a','b','a','a'].map((file,i)=>({file,caption:i%2?caption:'客厅'}))}]
 const {pdf,cut}=await toPDF(slidesHTML({slides,pictures}),{paper:false}),said=(await readDocument('a.pdf',pdf)).text,flat=said.replace(/\s/g,'');assert.equal(cut,0,'有字被框切掉')
 for(const x of ['末尾一','末尾二','平整','封面第12条'])assert.ok(flat.includes(x),x);for(const m of money)assert.ok(said.includes(m),m)
 assert.ok((flat.match(/整段写进来/g)||[]).length>=28);assert.ok((flat.match(/全部挤在一起/g)||[]).length>=34)
})
test('写法宽松：不写版式会自己看，图片写成编号就行，空的不要',()=>{
 assert.deepEqual(tidy([{title:'一'},{title:'二',points:['x']},{title:'三',pictures:['a','b']},{title:'四',table:{rows:[[1]]}},{},null,{title:'完'}]).map(s=>s.layout),['cover','points','grid','table','closing'])
 const md=slidesMarkdown(tidy(SLIDES));assert.match(md,/## 第 3 页　客厅/);assert.match(md,/!\[效果示意\]\(a\)/);assert.match(md,/\| 餐桌 \| 6,560 \|/)
 assert.match(slidesHTML({slides:SLIDES,pictures:new Map()}),/云栖苑软装提案/,'图不见了，其余照样出')
})
test('幻灯片读得回来：按页、有标题、有表格',async()=>{
 const d=await readDocument('提案.pptx',writePptx({slides:SLIDES,pictures}));assert.match(d.text,/【第 1 页】\n# 云栖苑软装提案/);assert.match(d.text,/餐桌 \| 6,560/);assert.match(d.text,/椅子 <A&B>/);assert.match(d.text,/【第 6 页】/);assert.doesNotMatch(d.text,/^\d$/m,'页码不算内容')
})
test('别人做的 pptx：按放映顺序读，带备注',async()=>{
 const {writeZip,relsXml,XML,NS}=Pack,A='xmlns:a="'+NS+'drawingml/2006/main" xmlns:r="'+NS+'officeDocument/2006/relationships" xmlns:p="'+NS+'presentationml/2006/main"',page=t=>XML+'<p:sld '+A+'><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>'+t+'</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
 const zip=writeZip([['[Content_Types].xml',XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],['ppt/presentation.xml',XML+'<p:presentation '+A+'><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>'],['ppt/_rels/presentation.xml.rels',relsXml([['rId1','slide','slides/slide1.xml'],['rId2','slide','slides/slide2.xml']])],['ppt/slides/slide1.xml',page('后讲')],['ppt/slides/slide2.xml',page('先讲')],['ppt/slides/_rels/slide2.xml.rels',relsXml([['rId1','notesSlide','../notesSlides/notesSlide1.xml']])],['ppt/notesSlides/notesSlide1.xml',XML+'<p:notes '+A+'><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="3" name="n"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>记得问预算</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>']])
 const {text}=await readDocument('外来.pptx',zip);assert.ok(text.indexOf('先讲')>=0&&text.indexOf('先讲')<text.indexOf('后讲'));assert.match(text,/备注[\s\S]*记得问预算/)
})
test('文档里的图片：Word 和网页都带上，同一张只存一份，缺的写明是哪张，网址不去拿',async()=>{
 const input={title:'说明',markdown:'客厅：\n\n![客厅](a)\n\n![主卧](b) ![又是客厅](a)\n\n| 小样 | 名称 |\n|---|---|\n| ![橡木](c) | 橡木 |\n\n缺的 ![旧照片](没有) 和 ![外面](https://example.com/x.png)',pictures},p=parts(writeDocx(input)),doc=p.get('word/document.xml').toString()
 wellFormed('document.xml',doc);wellFormed('types',p.get('[Content_Types].xml').toString());assert.equal((doc.match(/<w:drawing>/g)||[]).length,4);assert.equal([...p.keys()].filter(n=>n.startsWith('word/media/')).length,3);assert.match(doc,/〔图片：旧照片〕/)
 for(const m of doc.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g))assert.ok([1600/1067,900/1600].some(r=>Math.abs(m[1]/m[2]/r-1)<.01),'变形了')
 const html=toHTML(input);assert.equal((html.match(/<img /g)||[]).length,4);assert.doesNotMatch(html,/src="http/);assert.match(html,/<figcaption>客厅<\/figcaption>/);assert.match(html,/〔图片：旧照片〕/)
 assert.match((await readDocument('说明.docx',writeDocx(input))).text,/客厅/)
})
