// Changing somebody's workbook or Word file and handing back a new version: what has to change changes, everything else
// is the same byte for byte. The files are made here by hand, the way Excel and Word write them; names are invented.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Pack,readDocument,writeXlsx} from '../src/office.mjs'
import {editSheets,openBook,partsOf,readCells,workOut} from '../src/sheets.mjs'
import {editLetter} from '../src/letters.mjs'
import {quotation,rels,SHEET} from './quotation.mjs'
const {writeZip,XML,NS}=Pack,DAY='2026-12-27'
const R='xmlns:r="'+NS+'officeDocument/2006/relationships"'
const raw=(b,name)=>{const e=partsOf(b).zip.entries().find(e=>e.name===name);return e&&b.subarray(e.at+30+b.readUInt16LE(e.at+26)+b.readUInt16LE(e.at+28)).subarray(0,e.packed)}
const names=b=>partsOf(b).zip.entries().map(e=>e.name)
const same=(a,b,except)=>{for(const n of names(a))if(!except.includes(n))assert.ok(raw(b,n)?.equals(raw(a,n)),n+' 应该一个字节都没变')}
const cells=(b,sheet)=>Object.fromEntries(readCells(b,{sheet}).rows.flatMap(r=>r.cells.map(c=>[c.at,c])))
const val=(b,at,sheet)=>cells(b,sheet)[at]?.value
test('把报价里的一体灶换成分体灶：换名字、换价，小计、安装费、合计跟着变，别的部分一个字节都不动',()=>{
 const a=quotation(),r=editSheets(a,[{do:'replace',old:'一体灶',new:'分体灶',sheet:'报价'},{do:'set',row:'分体灶',column:'单价',value:'4,300'}],{day:DAY})
 same(a,r.bytes,['xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml'])
 const c=cells(r.bytes,'报价');assert.equal(c.B3.value,'分体灶');assert.equal(c.E3.value,4300);assert.equal(c.F3.value,4300);assert.equal(c.F3.formula,'=D3*E3');assert.equal(c.F7.value,17300);assert.equal(c.F8.value,865);assert.equal(c.F10.value,20526.45)
 assert.equal(c.F4.formula,'=D4*E4');assert.equal(c.A13.value,'备注：分体灶含上门测量');assert.equal(val(r.bytes,'B4','单价表'),4300,'别的表里引用它的也跟着变')
 // The note keeps its bold beginning, the title its merged field, the page its set-up.
 const x=partsOf(r.bytes).get('xl/worksheets/sheet1.xml');assert.match(x,/<c r="A13" s="2" t="inlineStr"><is><r><rPr><b\/><sz val="11"\/><\/rPr><t>备注：<\/t><\/r><r><rPr><sz val="11"\/><\/rPr><t>分体灶含上门测量<\/t><\/r><\/is><\/c>/)
 const was=SHEET;for(const part of [was.slice(0,was.indexOf('<sheetData>')),was.slice(was.indexOf('</sheetData>')),was.slice(was.indexOf('<row r="4"'),was.indexOf('<row r="7"'))])assert.ok(x.includes(part),'没动的行和设置要原样留着')
 const line=at=>r.changes.find(v=>v.at===at&&v.sheet==='报价');assert.deepEqual([line('E3').from,line('E3').to,line('E3').about],[8600,4300,'分体灶 · 单价']);assert.deepEqual([line('F10').from,line('F10').to,line('F10').formula,line('F10').about],[25628.4,20526.45,'=ROUND((F7+F8)*(1+F9),2)','合计 · 金额'])
 assert.deepEqual(r.unsure,[]);assert.equal(readDocument('报价 v2.xlsx',r.bytes).sheets.length,2)
})
test('加一行：样子和公式照旁边那行，合计把新行算进去，后面的公式、合并、打印范围、图片、批注、条件格式、序号都跟着下移',()=>{
 const a=quotation(),r=editSheets(a,[{do:'insert_row',after:'水槽',values:{品名:'净水器',数量:2,单价:1500}}],{day:DAY}),c=cells(r.bytes,'报价'),p=partsOf(r.bytes),x=p.get('xl/worksheets/sheet1.xml')
 assert.deepEqual([c.A7.value,c.B7.value,c.D7.value,c.E7.value,c.F7.value,c.F7.formula],[5,'净水器',2,1500,3000,'=D7*E7'])
 assert.equal(c.F8.formula,'=SUM(F3:F7)');assert.equal(c.F8.value,24600);assert.equal(c.F11.formula,'=ROUND((F8+F9)*(1+F10),2)');assert.equal(c.F11.value,29187.9);assert.equal(c.A12.value,'共 5 项');assert.equal(c.A14.value,'备注：一体灶含上门测量')
 assert.deepEqual(readCells(r.bytes,{sheet:'报价'}).merged,['A1:F1','A8:E8','A14:F14'])
 assert.match(x,/<row r="7"[^>]*>.*?<c r="E7" s="3"><v>1500<\/v>/);assert.match(x,/<conditionalFormatting sqref="F3:F7">.*?<formula>\$F\$10\*50000<\/formula>/);assert.match(x,/sqref="C9"/);assert.match(x,/<hyperlink ref="A14"/);assert.match(x,/<brk id="11"/);assert.match(x,/<dimension ref="A1:F14"\/>/)
 const w=p.get('xl/workbook.xml');assert.match(w,/报价!\$A\$1:\$F\$14</);assert.match(w,/报价!\$1:\$2</)
 assert.match(p.get('xl/drawings/drawing1.xml'),/<xdr:row>14<\/xdr:row>[^]*<xdr:row>19<\/xdr:row>/);assert.match(p.get('xl/comments1.xml'),/ref="E6"/)
 // What Excel counted on before would name cells that have moved.
 assert.equal(p.has('xl/calcChain.xml'),false);assert.doesNotMatch(p.get('[Content_Types].xml')+p.get('xl/_rels/workbook.xml.rels'),/calcChain/);same(a,r.bytes,['xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml','xl/workbook.xml','xl/drawings/drawing1.xml','xl/calcChain.xml','[Content_Types].xml','xl/_rels/workbook.xml.rels'])
 assert.match(r.did[0],/第 6 行后面加了 1 行，样子和公式照「水槽」那一行，序号接着排/)
 // In front of the first line: the sum still takes everything.
 const top=editSheets(a,[{do:'insert_row',after:2,values:{品名:'洗碗机',数量:1,单价:100}}]).bytes,t=cells(top,'报价');assert.equal(t.F8.formula,'=SUM(F3:F7)');assert.equal(t.F8.value,21700);assert.deepEqual([t.A3.value,t.A4.value,t.A7.value],[1,2,5]);assert.match(partsOf(top).get('xl/drawings/vmlDrawing1.vml'),/<x:Anchor>6, 15, 6, 2, 8, 15, 10, 4<\/x:Anchor><x:Row>6</);assert.match(partsOf(top).get('xl/comments1.xml'),/ref="E7"/)
})
test('照抄一行、删一行、删一段：公式不落空，引用没了的写成 #REF!',()=>{
 const a=quotation(),b=editSheets(a,[{do:'copy_row',row:'一体灶',after:'水槽',values:{品名:'一体灶（客卫）'}}]),c=cells(b.bytes,'报价');assert.deepEqual([c.B7.value,c.C7.value,c.E7.value,c.F7.value,c.F8.value],['一体灶（客卫）','900mm',8600,8600,30200])
 const d=editSheets(a,[{do:'delete_row',row:'油烟机'}]),e=cells(d.bytes,'报价');assert.equal(e.F6.formula,'=SUM(F3:F5)');assert.equal(e.F6.value,15200);assert.deepEqual([e.A3.value,e.A4.value,e.A5.value],[1,2,3]);assert.equal(e.E5.formula,'=VLOOKUP(B5,单价表!$A$2:$B$4,2,0)');assert.equal(e.F5.value,1200);assert.match(d.did[0],/删掉 1 行：第 4 行 2 \| 油烟机/)
 const g=editSheets(a,[{do:'delete_row',row:3,sheet:'报价'}]);assert.equal(cells(g.bytes,'单价表').B4.formula,'=#REF!');assert.equal(val(g.bytes,'B4','单价表'),'#REF!')
 const all=editSheets(a,[{do:'delete_row',row:'安装费',to:'税率'}]);assert.equal(cells(all.bytes,'报价').F8.formula,'=ROUND((F7+#REF!)*(1+#REF!),2)');assert.match(partsOf(all.bytes).get('xl/worksheets/sheet1.xml'),/<hyperlink ref="A11"/);assert.doesNotMatch(partsOf(all.bytes).get('xl/worksheets/sheet1.xml'),/dataValidation/)
})
test('写公式、按格子写、改格式；加一张新表，表之间能互相引用',()=>{
 const a=quotation(),r=editSheets(a,[{do:'set',sheet:'报价',cells:{F8:'=ROUNDUP(F7*0.05,-1)',F9:'9%',B3:'一体灶 A'}},{do:'add_sheet',name:'分期',columns:['期次','比例','应付','日期'],rows:[['首付','30%','=报价!F10*B2','2027-01-10'],['尾款','70%','=报价!F10-C2','2027-03-01']],types:['text','percent','money','date']}],{day:DAY}),c=cells(r.bytes,'报价'),d=cells(r.bytes,'分期')
 assert.equal(c.F8.value,1080);assert.equal(c.F9.value,'9%');assert.equal(c.F10.value,24721.2);assert.equal(d.C2.value,7416.36);assert.equal(d.C3.value,17304.84);assert.equal(d.B2.value,'30%');assert.equal(d.D2.value,'2027-01-10');assert.deepEqual(openBook(r.bytes).names(),['报价','单价表','分期'])
 const p=partsOf(r.bytes);assert.match(p.get('xl/styles.xml'),/<numFmt numFmtId="176"/);assert.match(p.get('xl/worksheets/sheet3.xml'),/state="frozen"/);assert.equal(readDocument('x.xlsx',r.bytes).sheets[2].rows[1][2],7416.36)
})
test('不会算的函数：不留旧数，写明是哪一格，让 Excel 打开时重算；没动到的保持原来的数',()=>{
 const sheet=SHEET.replace('<f>ROUND((F7+F8)*(1+F9),2)</f>','<f>NUMBERSTRING(F7,2)</f>').replace('<row r="13"','<row r="12"><c r="F12"><f>NUMBERSTRING(F9,2)</f><v>零</v></c></row><row r="13"'),r=editSheets(quotation({sheet}),[{cells:{E3:100}}])
 assert.deepEqual(r.unsure,[{sheet:'报价',at:'F10',why:'函数 NUMBERSTRING'}]);const x=partsOf(r.bytes);assert.match(x.get('xl/worksheets/sheet1.xml'),/<c r="F10" s="3"><f>NUMBERSTRING\(F7,2\)<\/f><\/c>/);assert.match(x.get('xl/worksheets/sheet1.xml'),/<f>NUMBERSTRING\(F9,2\)<\/f><v>零<\/v>/);assert.match(x.get('xl/workbook.xml'),/<calcPr calcId="191029" fullCalcOnLoad="1"\/>/)
})
test('说不清的不猜：对得上几行、没有这一列、不是表格，都说有哪些',()=>{
 const a=quotation(),no=(e,re)=>assert.throws(()=>editSheets(a,[e]),x=>{assert.match(x.message,/^[\u4e00-\u9fff「]/);assert.match(x.message,re);return true})
 no({row:'灶',column:'单价',value:1},/好几行：第 3 行（一体灶 900mm）、第 4 行/);no({row:'微波炉',column:'单价',value:1},/没有「微波炉」这一行/);no({row:'水槽',column:'折扣',value:1},/没有「折扣」这一列，第 2 行写的是：A 序号、B 品名/);no({cells:{E3:1},sheet:'明细'},/没有叫「明细」的表，有：报价、单价表/);no({cells:{E3:'=SUM(F3'}},/看不懂/);no({cells:{E3:'=WEBSERVICE("http://a.cn")'}},/往外面取数据/);no({do:'replace',old:'没有的字',new:'x'},/找不到/)
 assert.throws(()=>editSheets(Buffer.from('品名,单价\n灶,1'),[{cells:{A1:1}}]),/不是 .xlsx/)
})
test('自己做的表：等号开头的是真公式，算好数；列名也能写进公式；钱、百分比、日期有格式',()=>{
 const {sheets,unsure}=workOut([{name:'报价',columns:[{name:'品名',type:'text'},{name:'数量',type:'number'},{name:'单价',type:'money'},{name:'金额',type:'money'},{name:'占比',type:'percent'}],rows:[['灶',2,'1,200','=B2*C2','=D2/D4'],['水槽',1,800,'=[数量]*[单价]','=D3/D$4'],['合计','','','=SUM([金额])','=E2+E3']]},{name:'汇总',columns:[{name:'项'},{name:'数',type:'money'}],rows:[['总价','=报价!D4'],['大写','=NUMBERSTRING(B2,2)']]}])
 assert.deepEqual(sheets[0].rows.map(r=>r[3]),[2400,800,3200]);assert.deepEqual(sheets[0].rows.map(r=>r[4]),[.75,.25,1]);assert.deepEqual(sheets[0].formulas,{D2:'B2*C2',E2:'D2/D4',D3:'B3*C3',E3:'D3/D$4',D4:'SUM(D2:D3)',E4:'E2+E3'});assert.equal(sheets[1].rows[0][1],3200);assert.deepEqual(unsure,[{sheet:'汇总',at:'B3',why:'函数 NUMBERSTRING'}])
 const b=writeXlsx({sheets}),c=cells(b,'报价');assert.equal(c.D4.value,3200);assert.equal(c.D4.formula,'=SUM(D2:D3)');assert.equal(c.E2.value,'75%');assert.match(partsOf(b).get('xl/workbook.xml'),/fullCalcOnLoad/);assert.match(partsOf(b).get('xl/worksheets/sheet1.xml'),/state="frozen"/)
 const again=editSheets(b,[{sheet:'报价',row:'水槽',column:'单价',value:1800}]);assert.equal(val(again.bytes,'D4','报价'),4200);assert.equal(val(again.bytes,'B2','汇总'),4200)
 // Text a customer typed is never a formula.
 const plain=writeXlsx({sheets:[{name:'x',columns:['a'],rows:[['=1+1']]}]});assert.equal(cells(plain).A2.formula,undefined);assert.equal(cells(plain).A2.value,'=1+1')
})

// ---------- Word ----------
const W='xmlns:w="'+NS+'wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"',run=(t,x='')=>'<w:r>'+(x?'<w:rPr>'+x+'</w:rPr>':'')+'<w:t xml:space="preserve">'+t+'</w:t></w:r>',para=(...r)=>'<w:p w14:paraId="0A1B2C3D"><w:pPr><w:spacing w:line="360"/></w:pPr>'+r.join('')+'</w:p>',td=(t,x='',look='')=>'<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>'+x+'</w:tcPr><w:p>'+(t?run(t,look):'')+'</w:p></w:tc>',tr=(...c)=>'<w:tr>'+c.join('')+'</w:tr>'
const BODY=para(run('橱柜采购',''),run('合同','<w:b/>'))+para(run('甲方：'),run('          ','<w:u w:val="single"/>'),run('（以下简称甲方）'))+para(run('乙方：________'))+para(run('签订日期：{{签'),run('订日期}}','<w:b/>'))+para(run('甲方向乙方采购一体灶一台，'),run('一体','<w:b/><w:color w:val="C00000"/>'),run('灶须为 900mm 规格。'))
 +'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>'+tr(td('区域'),td('品名','','<w:b/>'),td('金额'))+tr(td('厨房','<w:vMerge w:val="restart"/>'),td('一体灶'),td('8600'))+tr(td('','<w:vMerge/>'),td('油烟机'),td('6400'))+tr(td('合计','<w:gridSpan w:val="2"/>'),td('15000'))+'</w:tbl>'+para(run('联系人'))
 +'<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>'+tr(td('联系电话'),td(''))+'</w:tbl>'+para(run('本合同一式两份。'))+'<w:sectPr><w:headerReference '+R+' w:type="default" r:id="rId1"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>'
const contract=()=>writeZip([['[Content_Types].xml',XML+'<Types xmlns="'+NS+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],['_rels/.rels',rels([['rId1','officeDocument','word/document.xml']])],['word/document.xml',XML+'<w:document '+W+'><w:body>'+BODY+'</w:body></w:document>'],['word/_rels/document.xml.rels',rels([['rId1','header','header1.xml'],['rId2','styles','styles.xml']])],['word/header1.xml',XML+'<w:hdr '+W+'>'+para(run('禾木设计 一体灶合同'))+'</w:hdr>'],['word/styles.xml',XML+'<w:styles '+W+'/>']])
// ---------- books of every day ----------
// A small workbook written out by hand: a number, a text, or F('A1*2',4) for a formula with the result it was saved with.
const F=(f,v,s)=>({f,v,s}),P=(v)=>({v,s:1})
const mini=(sheets,{names:defined='',calc='',more={}}={})=>{
 const at=(r,c)=>'ABCDEFGHIJ'[c]+(r+1),e=Pack.esc,cell=(x,r,c)=>{if(x===null||x===undefined)return '';const s=x?.s?' s="'+x.s+'"':'',v=typeof x==='object'?x.v:x,f=x?.f===undefined?'':'<f>'+e(x.f)+'</f>';return '<c r="'+at(r,c)+'"'+s+(typeof v==='string'?f?' t="str">'+f+'<v>'+e(v)+'</v>':' t="inlineStr"><is><t>'+e(v)+'</t></is>':'>'+f+(v===undefined?'<v></v>':'<v>'+v+'</v>'))+'</c>'}
 const l=Object.entries(sheets).map(([name,x])=>Array.isArray(x)?{name,rows:x}:{name,...x}),over=(p,t)=>'<Override PartName="/xl/'+p+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+t+'+xml"/>',M='xmlns="'+NS+'spreadsheetml/2006/main"'
 return writeZip([['[Content_Types].xml',XML+'<Types xmlns="'+NS+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+over('workbook.xml','sheet.main')+over('styles.xml','styles')+l.map((_,i)=>over('worksheets/sheet'+(i+1)+'.xml','worksheet')).join('')+'</Types>'],
  ['_rels/.rels',rels([['rId1','officeDocument','xl/workbook.xml']])],['xl/_rels/workbook.xml.rels',rels([...l.map((_,i)=>['rId'+(i+1),'worksheet','worksheets/sheet'+(i+1)+'.xml']),['rId99','styles','styles.xml']])],
  ['xl/workbook.xml',XML+'<workbook '+M+' '+R+'><sheets>'+l.map((s,i)=>'<sheet name="'+s.name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets>'+(defined&&'<definedNames>'+defined+'</definedNames>')+'<calcPr calcId="1"'+calc+'/></workbook>'],
  ['xl/styles.xml',XML+'<styleSheet '+M+'><fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="14"/></cellXfs></styleSheet>'],
  ...l.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',XML+'<worksheet '+M+' '+R+'><sheetData>'+s.rows.map((r,y)=>r.length?'<row r="'+(y+1)+'"'+(s.hidden?.includes(y+1)?' hidden="1"':'')+'>'+r.map((x,c)=>cell(x,y,c)).join('')+'</row>':'').join('')+'</sheetData>'+(s.tail||'')+'</worksheet>']),...Object.entries(more)])
}
const said=(b,sheet,...at)=>{const c=cells(b,sheet);return at.map(a=>c[a]?.value)},wrote=(b,sheet,...at)=>{const c=cells(b,sheet);return at.map(a=>c[a]?.formula)}
test('流水账的余额一行接一行：中间加一行、删一行，后面每一行的余额都接着算',()=>{
 const a=mini({流水:[['日期','摘要','收','支','余额'],['1-1','期初',null,null,1000],['1-2','收款',500,null,F('E2+C3-D3',1500)],['1-3','买料',null,200,F('E3+C4-D4',1300)],['1-4','收款',100,null,F('E4+C5-D5',1400)]]})
 const r=editSheets(a,[{do:'insert_row',after:3,values:{日期:'1-2',摘要:'补款',收:'1,000'}}]);assert.deepEqual(said(r.bytes,'','C4','E3','E4','E5','E6'),[1000,1500,2500,2300,2400]);assert.deepEqual(wrote(r.bytes,'','E4','E5'),['=E3+C4-D4','=E4+C5-D5'])
 const d=editSheets(a,[{do:'delete_row',row:3}]);assert.deepEqual(said(d.bytes,'','E3','E4'),[800,900]);assert.deepEqual(wrote(d.bytes,'','E3'),['=E2+C3-D3'])
})
test('写成字的数照数算：千分位、全角、万、折、带单位的都进合计；电话和编号还是字；真不是数的说出来',()=>{
 const a=mini({单:[['编号','品名','数量','单价','折扣','金额','电话'],['A-1','灶',2,3000,P(1),F('C2*D2*E2',6000),'13800000001'],['A-2','机',1,2000,P(0.5),F('C3*D3*E3',1000),'13800000002'],['合计',null,F('SUM(C2:C3)',3),null,null,F('SUM(F2:F3)',7000)]]}),add=v=>editSheets(a,[{do:'insert_row',after:'机',values:{编号:'1003',品名:'砖',...v}}])
 const r=add({数量:'１２㎡',单价:'1.2万',折扣:'9折',电话:'13800000003'});assert.deepEqual(said(r.bytes,'','A4','C4','D4','E4','F4','G4','C5','F5'),['1003',12,12000,'90%',129600,'13800000003',15,136600]);assert.match(partsOf(r.bytes).get('xl/styles.xml'),/formatCode="General(?:&quot;|&#34;)㎡/)
 assert.deepEqual(said(add({数量:'３',单价:'￥１，２００',折扣:'85%'}).bytes,'','F4','F5'),[3060,10060])
 const odd=editSheets(a,[{row:'灶',column:'数量',value:'约3台'}]);assert.match(odd.notes[0],/^C2「约3台」 填的是字，不是数，合计不会算它/)
 // The heading already says 万: 1.2 is meant, not 12000.
 const w=mini({款:[['项目','合同额（万元）'],['甲',12.5],['乙',8]]});assert.deepEqual(said(editSheets(w,[{row:'乙',column:'合同额（万元）',value:'9.5万'}]).bytes,'','B3'),[9.5])
})
test('占比除以下面的合计：新行也除以同一格；一格一格加起来的合计把新行加进去、删掉的去掉',()=>{
 const a=mini({表:[['项目','金额','占比'],['甲',300,F('B2/$B$5',0.3,1)],['乙',200,F('B3/$B$5',0.2,1)],['丙',500,F('B4/$B$5',0.5,1)],['合计',F('B2+B3+B4',1000)]]})
 const r=editSheets(a,[{do:'insert_row',after:'乙',values:{项目:'丁',金额:1000}}]);assert.deepEqual(wrote(r.bytes,'','C4','B6'),['=B4/$B$6','=B2+B3+B4+B5']);assert.deepEqual(said(r.bytes,'','C2','C4','B6'),['15%','50%',2000])
 const d=editSheets(a,[{do:'delete_row',row:'乙'}]);assert.deepEqual(wrote(d.bytes,'','B4'),['=B2+B3']);assert.deepEqual(said(d.bytes,'','B4'),[800])
})
test('整列的合计、按名字的合计、别的表里的合计，删一行以后不留旧数',()=>{
 const a=mini({应收:[['客户','金额'],['甲',100],['乙',200],['甲',300]],汇总:[['总数',F('SUM(应收!B:B)',600)],['甲',F('SUMIF(应收!A:A,"甲",应收!B:B)',400)],['按名字',F('SUM(金额列)',600)],['几行',F('COUNTA(应收!A:A)-1',3)]]},{names:'<definedName name="金额列">应收!$B$2:$B$4</definedName>'})
 assert.deepEqual(said(editSheets(a,[{do:'delete_row',row:4,sheet:'应收'}]).bytes,'汇总','B1','B2','B3','B4'),[300,100,300,2])
})
test('只有一项的小计、分块清单的第一项、清单里自己算的占比和行号，加行以后都对',()=>{
 const a=mini({清单:[['名称','数量','单价','金额'],['一、厨房'],['灶',2,100,F('B3*C3',200)],['小计',null,null,F('SUM(D3:D3)',200)],['二、卫生间'],['盆',1,50,F('B6*C6',50)],['小计',null,null,F('SUM(D6:D6)',50)],['合计',null,null,F('D4+D7',250)]]})
 const r=editSheets(a,[{do:'insert_row',after:'灶',values:{名称:'机',数量:1,单价:80}}]);assert.deepEqual(said(r.bytes,'','D4','D5','D9'),[80,280,330]);assert.deepEqual(wrote(r.bytes,'','D5','D9'),['=SUM(D3:D4)','=D5+D8'])
 const top=editSheets(a,[{do:'insert_row',before:'盆',values:{名称:'柜',数量:2,单价:10}}]);assert.deepEqual(said(top.bytes,'','D6','D8','D9'),[20,70,270])
 const b=mini({表:[['行','金额','占比'],[F('ROW()-1',1),10,F('B2/SUM(B$2:B$3)',0.25,1)],[F('ROW()-1',2),30,F('B3/SUM(B$2:B$3)',0.75,1)]]}),v=editSheets(b,[{do:'insert_row',after:3,values:{金额:60}}]);assert.deepEqual(said(v.bytes,'','A4','C2','C3','C4'),[3,'10%','30%','60%'])
})
test('没有存结果的公式先算出来再改、再读；占位的 0 不当成真数，真是 0 的不误报',()=>{
 for(const [calc,v] of [['',undefined],[' fullCalcOnLoad="1"',0]]){
  const a=mini({导出:[['品名','数量','单价','金额'],['灶',2,100,F('B2*C2',v)],['机',3,50.5,F('B3*C3',v)],['赠品',0,9,F('B4*C4',v)],['合计',null,null,F('SUM(D2:D4)',v)]]},{calc})
  const d=readDocument('导出.xlsx',a);assert.deepEqual(d.sheets[0].rows.map(r=>r[3]),['金额',200,151.5,0,351.5]);assert.equal(d.note,undefined);assert.equal(val(a,'D5'),351.5)
  const r=editSheets(a,[{row:'灶',column:'数量',value:5}]);assert.deepEqual(said(r.bytes,'','D2','D3','D5'),[500,151.5,651.5]);const c=r.changes.find(x=>x.at==='D5');assert.deepEqual([c.from,c.to],[351.5,651.5]);assert.equal(readDocument('导出.xlsx',r.bytes).note,undefined)
 }
})
test('公式照 Excel 的算法：筛选后的合计、排名、中位数、按星期、大写金额、几个客户',()=>{
 const a=mini({数:{rows:[['客户','金额','日期'],['甲',100,{v:46096,s:2}],['乙',300,{v:46112,s:2}],['甲',200,{v:46127,s:2}],['丙',null,{v:46157,s:2}]],hidden:[3,5],tail:'<autoFilter ref="A1:C5"><filterColumn colId="0"><filters><filter val="甲"/></filters></filterColumn></autoFilter>'}})
 const want={'SUBTOTAL(9,B2:B5)':300,'SUBTOTAL(109,B2:B5)':300,'SUM(B2:B5)':600,'MEDIAN(B2:B5)':200,'RANK(B4,B2:B4)':2,'MAXIFS(B2:B5,A2:A5,"甲")':200,'COUNTBLANK(B2:B5)':1,'SUMPRODUCT(1/COUNTIF(A2:A5,A2:A5))':3,'TEXTJOIN("、",TRUE,A2:A5)':'甲、乙、甲、丙','WEEKDAY(C2,2)':7,'DATEDIF(C2,C5,"m")':2,'MOD(4.35*100,3)':0,'SUBSTITUTE("a-b-c","-","",2)':'a-bc','LOOKUP(1,0/(A2:A5="甲"),B2:B5)':200,'TEXT(120500,"[DBNum2]")&"元整"':'壹拾贰万零伍佰元整','IFS(B2>200,"高",TRUE,"低")':'低'}
 const at=Object.keys(want).map((_,i)=>'E'+(i+1)),r=editSheets(a,[{cells:Object.fromEntries(at.map((k,i)=>[k,'='+Object.keys(want)[i]]))}]);assert.deepEqual(Object.fromEntries(at.map((k,i)=>[Object.keys(want)[i],val(r.bytes,k)])),want)
 // Excel shows #NAME? for the newer functions unless they carry their full name in the file.
 assert.match(partsOf(r.bytes).get('xl/worksheets/sheet1.xml'),/<f>_xlfn\.TEXTJOIN\(/);assert.match(partsOf(r.bytes).get('xl/worksheets/sheet1.xml'),/<f>_xlfn\.IFS\(/)
})
test('按名字找行：公式算出来的同名不算，货号也能找；换字连公式里的条件一起换，换数只换一样的数',()=>{
 const a=mini({货:[['货号','品名','类','金额'],[1001,'灶','灶具',300],[1002,'机','灶具',680],[1003,'盆','洁具',70],[],['灶具小计',null,null,F('SUMIF(C2:C4,"灶具",D2:D4)',980)],['最贵的',F('INDEX(B2:B4,MATCH(MAX(D2:D4),D2:D4,0))','机')]]})
 assert.deepEqual(said(editSheets(a,[{row:'机',column:'金额',value:500}]).bytes,'','D3','D6'),[500,800]);assert.deepEqual(said(editSheets(a,[{row:'1003',column:'金额',value:90}]).bytes,'','D4'),[90])
 const r=editSheets(a,[{do:'replace',old:'灶具',new:'炉具'}]);assert.deepEqual(said(r.bytes,'','C2','A6','D6'),['炉具','炉具小计',980]);assert.deepEqual(wrote(r.bytes,'','D6'),['=SUMIF(C2:C4,"炉具",D2:D4)'])
 assert.deepEqual(said(editSheets(a,[{do:'replace',old:'680',new:'700'}]).bytes,'','D3','D6'),[700,1000])
})
const doc=b=>partsOf(b).get('word/document.xml')
test('Word：换字保住原来的样子（字散在几截里也行），页眉也换；空和 {{占位}} 填上，下划线还在',()=>{
 const a=contract(),r=editLetter(a,[{old:'一体灶',new:'分体灶'},{do:'fill',values:{甲方:'禾木设计',乙方:'白鹭厨电',签订日期:'2026年12月27日',联系电话:'0571-0000'}}]),x=doc(r.bytes),t=readDocument('合同.docx',r.bytes).text
 same(a,r.bytes,['word/document.xml','word/header1.xml']);assert.match(partsOf(r.bytes).get('word/header1.xml'),/禾木设计 分体灶合同/)
 assert.match(x,/<w:rPr><w:b\/><w:color w:val="C00000"\/><\/w:rPr><w:t>分体灶<\/w:t><\/w:r><w:r><w:t xml:space="preserve">|<w:t>分体灶<\/w:t>/);assert.doesNotMatch(t,/一体/);assert.match(t,/甲方向乙方采购分体灶一台，\**分体灶\**须为 900mm/)
 assert.match(x,/<w:rPr><w:u w:val="single"\/><\/w:rPr><w:t>禾木设计<\/w:t>/);assert.match(t,/甲方：[^\n]*禾木设计[^\n]*（以下简称甲方）/);assert.match(t,/乙方：白鹭厨电/);assert.match(t,/签订日期：2026年12月27日/);assert.match(t,/联系电话 \| 0571-0000/)
 assert.ok(x.includes('<w:p w14:paraId="0A1B2C3D"><w:pPr><w:spacing w:line="360"/></w:pPr>'+run('本合同一式两份。')+'</w:p>'),'没动的段落原样留着');assert.ok(r.changes.some(c=>c.at==='第 3 段'&&/________/.test(c.from)&&/白鹭厨电/.test(c.to)));assert.deepEqual(r.left,[])
})
test('Word 表格：加一行照旁边的样子，跨行的合并不断；改一格、删一行；合计提醒一起改',()=>{
 const a=contract(),r=editLetter(a,[{do:'insert_row',after:'油烟机',values:{品名:'净水器',金额:'3000'}},{do:'set',row:'合计',column:'金额',value:'18000'}]),t=readDocument('x.docx',r.bytes).text,x=doc(r.bytes)
 assert.match(t,/油烟机 \| 6400 \|\n\|[^\n]*净水器 \| 3000/);assert.match(t,/18000/);assert.equal((x.match(/<w:vMerge\/>/g)||[]).length,2);assert.match(r.notes.join(),/合计是写死的字/);assert.equal((x.match(/<w:tr>/g)||[]).length,6)
 const d=doc(editLetter(a,[{do:'delete_row',row:'一体灶'}]).bytes);assert.match(d,/<w:vMerge w:val="restart"\/><\/w:tcPr><w:p>(?:<w:r>)?<w:r?.*?厨房/);assert.equal((d.match(/restart/g)||[]).length,1)
 const no=(e,re)=>assert.throws(()=>editLetter(a,[e]),v=>{assert.match(v.message,/^[\u4e00-\u9fff「W]/);assert.match(v.message,re);return true});no({old:'不存在的话',new:'x'},/找不到/);no({do:'fill',values:{丙方:'x'}},/没有找到要填的「丙方」。文里空着的有：甲方?.*乙方/);no({do:'set',row:'水槽',column:'金额',value:1},/没有「水槽」这一行/)
 const add=readDocument('x.docx',editLetter(a,[{do:'add_text',after:'本合同一式两份',value:'甲乙双方各执一份。\n自签字之日起生效。'}]).bytes).text;assert.match(add,/本合同一式两份。\n+甲乙双方各执一份。\n+自签字之日起生效。/)
})
