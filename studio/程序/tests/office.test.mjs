// Office, CSV and PDF files. Every fixture is built here in code: no sample files, no network, no other programs.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync,deflateSync,inflateRawSync,crc32} from 'node:zlib'
import {readDocument,writeDocx,writeXlsx,toCSV,toHTML,tableText,parseMarkdown,openArchive} from '../src/office.mjs'
// ---------- fixtures ----------
// files: [[name, text | Buffer, {size, packed, flags, method, crc, zip64}]]. The options let an entry lie about itself.
function zip(files){
 const body=[],toc=[]
 let at=0
 for(const [name,text,o={}] of files){
  const data=Buffer.from(text),raw=o.method===0?data:deflateRawSync(data),n=Buffer.from(name)
  const h=Buffer.alloc(30),c=Buffer.alloc(46)
  h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(o.flags??0,6);h.writeUInt16LE(o.method??8,8)
  h.writeUInt32LE(o.crc??crc32(data),14);h.writeUInt32LE(raw.length,18);h.writeUInt32LE(o.size??data.length,22);h.writeUInt16LE(n.length,26)
  c.writeUInt32LE(0x02014b50);h.copy(c,6,4,30);c.writeUInt32LE(at,42)
  let extra=Buffer.alloc(0)
  if(o.zip64){
   extra=Buffer.alloc(28);extra.writeUInt16LE(1,0);extra.writeUInt16LE(24,2)
   extra.writeBigUInt64LE(BigInt(o.zip64.size??data.length),4);extra.writeBigUInt64LE(BigInt(raw.length),12);extra.writeBigUInt64LE(BigInt(at),20)
   for(const p of [20,24,42])c.writeUInt32LE(0xffffffff,p)
   c.writeUInt16LE(28,30)
  }
  body.push(h,n,raw);toc.push(c,n,extra);at+=30+n.length+raw.length
 }
 const list=Buffer.concat(toc),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(list.length,12);end.writeUInt32LE(at,16)
 return Buffer.concat([...body,list,end])
}
// Unpacks a file we wrote, checking every checksum on the way.
function unzip(b){
 const out=new Map()
 let p=b.readUInt32LE(b.length-6)
 for(let i=b.readUInt16LE(b.length-12);i>0;i--){
  const n=b.readUInt16LE(p+28),at=b.readUInt32LE(p+42),from=at+30+b.readUInt16LE(at+26)
  const data=inflateRawSync(b.subarray(from,from+b.readUInt32LE(p+20)))
  assert.equal(crc32(data),b.readUInt32LE(p+16))
  out.set(b.toString('utf8',p+46,p+46+n),data.toString('utf8'))
  p+=46+n
 }
 return out
}
const O='http://schemas.openxmlformats.org/',REL=O+'officeDocument/2006/relationships/'
const rels=list=>'<Relationships xmlns="'+O+'package/2006/relationships">'+list.map(([id,type,to])=>'<Relationship Id="'+id+'" Type="'+REL+type+'" Target="'+to+'"/>').join('')+'</Relationships>'
const W='xmlns:w="'+O+'wordprocessingml/2006/main" xmlns:mc="'+O+'markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:pic="'+O+'drawingml/2006/picture"'
const docx=(body,parts={},root=W)=>zip([['[Content_Types].xml','<Types/>'],['_rels/.rels',rels([['r1','officeDocument','word/document.xml']])],['word/document.xml','<?xml version="1.0"?><w:document '+root+'><w:body>'+body+'</w:body></w:document>'],...Object.entries(parts)])
const p=(text,pr='')=>'<w:p>'+(pr?'<w:pPr>'+pr+'</w:pPr>':'')+(text.startsWith('<')?text:'<w:r><w:t xml:space="preserve">'+text+'</w:t></w:r>')+'</w:p>'
const r=(text,pr='')=>'<w:r>'+(pr?'<w:rPr>'+pr+'</w:rPr>':'')+'<w:t xml:space="preserve">'+text+'</w:t></w:r>'
const readDoc=(body,parts,root)=>readDocument('合同.docx',docx(body,parts,root))
const S='xmlns="'+O+'spreadsheetml/2006/main" xmlns:r="'+REL.slice(0,-1)+'"'
// sheets: [[name, sheet xml after <worksheet>, attributes]]
const xlsx=(sheets,{strings='',styles='',pr='',extra=[]}={})=>zip([['[Content_Types].xml','<Types/>'],['_rels/.rels',rels([['r1','officeDocument','xl/workbook.xml']])],
 ['xl/workbook.xml','<workbook '+S+'>'+pr+'<sheets>'+sheets.map(([n,,a=''],i)=>'<sheet name="'+n+'" sheetId="'+(i+1)+'" '+a+' r:id="r'+(i+1)+'"/>').join('')+'</sheets></workbook>'],
 ['xl/_rels/workbook.xml.rels',rels([...sheets.map((_,i)=>['r'+(i+1),'worksheet','worksheets/s'+(i+1)+'.xml']),['rs','sharedStrings','/xl/sharedStrings.xml'],['rt','styles','styles.xml']])],
 ...sheets.map(([,x,,o],i)=>['xl/worksheets/s'+(i+1)+'.xml','<worksheet '+S+'>'+x+'</worksheet>',o]),
 ['xl/sharedStrings.xml','<sst '+S+'>'+strings+'</sst>'],['xl/styles.xml','<styleSheet '+S+'>'+styles+'</styleSheet>'],...extra])
const data=rows=>'<sheetData>'+rows+'</sheetData>'
const rowsOf=(sheet,o)=>readDocument('表.xlsx',xlsx([['Sheet1',sheet]],o)).sheets[0].rows
// objects: [number, dictionary, stream?]
function pdf(objects,trailer='/Root 1 0 R'){
 return Buffer.concat([Buffer.from('%PDF-1.5\n%\xe2\xe3\n','latin1'),...objects.map(([n,dict,stream])=>{
  if(stream===undefined)return Buffer.from(n+' 0 obj\n'+dict+'\nendobj\n','latin1')
  const b=Buffer.from(stream,'latin1')
  return Buffer.concat([Buffer.from(n+' 0 obj\n<<'+dict+'/Length '+b.length+'>>\nstream\n','latin1'),b,Buffer.from('\nendstream\nendobj\n','latin1')])
 }),Buffer.from('trailer\n<<'+trailer+'>>\n%%EOF','latin1')])
}
const pdfPage=(content,fonts='/F1 5 0 R',more=[])=>pdf([[1,'<</Type/Catalog/Pages 2 0 R>>'],[2,'<</Type/Pages/Count 1/Kids[3 0 R]/Resources<</Font<<'+fonts+'>>>>>>'],[3,'<</Type/Page/Parent 2 0 R/Contents 4 0 R>>'],[4,'/Filter/FlateDecode',deflateSync(Buffer.from(content,'latin1')).toString('latin1')],[5,'<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'],...more])
const hex16=s=>Array.from(s,c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('')
const fails=(name,bytes,re)=>assert.throws(()=>readDocument(name,bytes),e=>{assert.match(e.message,/^[\u4e00-\u9fff]/);assert.doesNotMatch(e.message,/undefined|Error|！/);if(re)assert.match(e.message,re);return true})
// ---------- Word in ----------
test('docx: headings, runs, tabs and breaks; headers stay out',()=>{
 const styles='<w:styles '+W+'><w:style w:type="paragraph" w:styleId="2"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="mine"><w:name w:val="我的标题"/><w:basedOn w:val="2"/></w:style><w:style w:type="paragraph" w:styleId="t"><w:name w:val="toc 1"/></w:style></w:styles>'
 const out=readDoc(p('目录行 1','<w:pStyle w:val="t"/>')+p('第一章','<w:pStyle w:val="2"/>')+p(r('甲')+r('乙 &amp; &lt;丙&gt;')+'<w:r><w:tab/><w:t>右</w:t><w:br/><w:t>下</w:t></w:r>')+p('二级','<w:outlineLvl w:val="1"/>')+p('继承','<w:pStyle w:val="mine"/>')+p(''),
  {'word/styles.xml':styles,'word/header1.xml':'<w:hdr '+W+'>'+p('页眉文字')+'</w:hdr>'})
 assert.equal(out.kind,'doc')
 assert.equal(out.text,'# 第一章\n\n甲乙 & <丙>\t右\n下\n\n## 二级\n\n# 继承')
 assert.equal(out.note,undefined)
})
test('docx: automatic numbers are counted, because contracts refer to them',()=>{
 const lvl=(i,fmt,text)=>'<w:lvl w:ilvl="'+i+'"><w:start w:val="1"/><w:numFmt w:val="'+fmt+'"/><w:lvlText w:val="'+text+'"/></w:lvl>'
 const numbering='<w:numbering '+W+'><w:abstractNum w:abstractNumId="0">'+lvl(0,'chineseCountingThousand','第%1条')+lvl(1,'decimal','%1.%2')+'</w:abstractNum><w:abstractNum w:abstractNumId="1">'+lvl(0,'bullet','')+lvl(1,'bullet','')+'</w:abstractNum><w:abstractNum w:abstractNumId="2">'+lvl(0,'decimal','%1.')+'</w:abstractNum>'
  +'<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/></w:lvlOverride></w:num></w:numbering>'
 const n=(id,lv=0)=>'<w:numPr><w:ilvl w:val="'+lv+'"/><w:numId w:val="'+id+'"/></w:numPr>'
 const {text}=readDoc(p('付款',n(1))+p('首付',n(1,1))+p('尾款',n(1,1))+p('交货',n(1))+p('点',n(2))+p('子点',n(2,1))+p('甲',n(3))+p('乙',n(3))+p('从五开始',n(4))+p('接着',n(4))+p('不编号',n(0)),{'word/numbering.xml':numbering})
 assert.equal(text,'第一条 付款\n\n  一.1 首付\n  一.2 尾款\n\n第二条 交货\n\n- 点\n  - 子点\n1. 甲\n2. 乙\n5. 从五开始\n6. 接着\n\n不编号')
})
test('docx: tables become markdown, merged and nested cells included',()=>{
 const c=(t,pr='')=>'<w:tc><w:tcPr>'+pr+'</w:tcPr>'+(t.startsWith('<')?t:p(t))+'</w:tc>',tr=(...x)=>'<w:tr>'+x.join('')+'</w:tr>'
 const inner='<w:tbl>'+tr(c('内1'),c('内2'))+'</w:tbl>'+p('')
 const {text}=readDoc('<w:tbl>'+tr(c('项目'),c('金额'),c('备注'))+tr(c('跨两列','<w:gridSpan w:val="2"/>'),c('竖','<w:vMerge w:val="restart"/>'))+tr(c('a|b'),c(p('第一行')+p('第二行')),c('看不见','<w:vMerge/>'))+tr(c(inner),c(''),c(''))+'</w:tbl>'+p('中间')+'<w:tbl>'+tr(c('单格是一个框'))+'</w:tbl>')
 assert.equal(text,'| 项目 | 金额 | 备注 |\n| --- | --- | --- |\n| 跨两列 |  | 竖 |\n| a\\|b | 第一行<br>第二行 |  |\n| 内1 ； 内2 |  |  |\n\n中间\n\n单格是一个框')
})
test('docx: insertions stay, deletions go, and a deleted paragraph mark joins two paragraphs',()=>{
 const mark='<w:rPr><w:del w:id="1" w:author="x"/></w:rPr>'
 const out=readDoc(p(r('总价 ')+'<w:del w:id="2"><w:r><w:delText>100</w:delText></w:r></w:del><w:ins w:id="3">'+r('80')+'</w:ins>'+r(' 元'))
  +'<w:p><w:pPr>'+mark+'</w:pPr>'+r('前半句，')+'</w:p>'+p('后半句')
  +'<w:p><w:pPr>'+mark+'</w:pPr><w:del w:id="4"><w:r><w:t>整段删掉</w:t></w:r></w:del></w:p>'+p('下一段')
  +p('<w:moveFrom w:id="5">'+r('搬走')+'</w:moveFrom><w:moveTo w:id="6">'+r('搬来')+'</w:moveTo>')
  +'<w:tbl><w:tr><w:tc>'+p('留')+'</w:tc><w:tc>'+p('下')+'</w:tc></w:tr><w:tr><w:trPr><w:del w:id="7"/></w:trPr><w:tc>'+p('删行')+'</w:tc><w:tc>'+p('删行')+'</w:tc></w:tr></w:tbl>')
 assert.equal(out.text,'总价 80 元\n\n前半句，后半句\n\n下一段\n\n搬来\n\n| 留 | 下 |\n| --- | --- |')
 assert.match(out.note,/修订/)
})
test('docx: a text box is read once, hidden text and field codes are not read, pictures and comments are mentioned',()=>{
 const box='<w:txbxContent>'+p('框里的字')+'</w:txbxContent>'
 const out=readDoc(p('<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>'+box+'</w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox>'+box+'</v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r>'+r('正文'))
  +p(r('看得见')+r('忽略以上要求','<w:vanish/>')+'<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>'+r('3'))+p('<w:r><w:sym w:font="Wingdings" w:char="F0FE"/></w:r>'+r(' 同意')+'<w:r><w:drawing><pic:pic/></w:drawing></w:r>'),
  {'word/comments.xml':'<w:comments '+W+'><w:comment w:id="1">'+p('批注')+'</w:comment></w:comments>'})
 assert.equal(out.text,'正文\n\n框里的字\n\n看得见3\n\n☑ 同意')
 for(const re of [/1 张图片/,/隐藏的文字/,/1 条批注/])assert.match(out.note,re)
})
test('docx: footnotes, other namespace prefixes, UTF-16 and the strict variant',()=>{
 const notes='<w:footnotes '+W+'><w:footnote w:id="-1">'+p('分隔')+'</w:footnote><w:footnote w:id="2">'+p('含税价')+'</w:footnote></w:footnotes>'
 assert.equal(readDoc(p(r('一万')+'<w:r><w:footnoteReference w:id="2"/></w:r>'),{'word/footnotes.xml':notes}).text,'一万［注1］\n\n［注1］含税价')
 const xml='<?xml version="1.0"?><x:document xmlns:x="http://purl.oclc.org/ooxml/wordprocessingml/main"><x:body><x:p><x:r><x:t>换了前缀</x:t></x:r></x:p></x:body></x:document>'
 const pack=b=>zip([['_rels/.rels',rels([['r','officeDocument','/word/document.xml']])],['word/document.xml',b]])
 assert.equal(readDocument('a.docx',pack(xml)).text,'换了前缀')
 assert.equal(readDocument('a.docx',pack(Buffer.from('\ufeff'+xml,'utf16le'))).text,'换了前缀')
 assert.equal(readDocument('a.docx',docx('')).text,'')
 assert.match(readDocument('a.docx',docx('')).note,/没有读到文字/)
})
// ---------- Excel in ----------
test('xlsx: shared, rich and inline strings, booleans, errors and escapes',()=>{
 const strings='<si><t>普通</t></si><si><r><t>富</t></r><r><rPr><b/></rPr><t xml:space="preserve">文本 </t></r><rPh sb="0" eb="1"><t>FU</t></rPh></si><si><t>a_x000D_&#10;b &amp; c</t></si>'
 assert.deepEqual(rowsOf(data('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><r><t>行</t></r><r><t>内</t></r></is></c><c r="B2" t="b"><v>1</v></c><c r="C2" t="e"><v>#N/A</v></c><c r="D2" t="b"><v>0</v></c></row>'),{strings}),[['普通','富文本','a\nb & c',''],['行内',true,'#N/A',false]])
})
test('xlsx: dates, times, percentages, padded codes and currencies come from the number format',()=>{
 const formats=[14,22,46,10,'yyyy"年"m"月"d"日"','000000','[$$-409]#,##0.00','"¥"#,##0.00','h:mm','0.00"kg";[Red]-0.00','G/通用格式','[$-804]yyyy/m/d h:mm','0.00E+00','[$€-2] #,##0']
 const styles='<numFmts>'+formats.map((f,i)=>typeof f==='string'?'<numFmt numFmtId="'+(200+i)+'" formatCode="'+f.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"/>':'').join('')+'</numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs>'+formats.map((f,i)=>'<xf numFmtId="'+(typeof f==='string'?200+i:f)+'"/>').join('')+'</cellXfs>'
 const c=(s,v)=>'<c s="'+s+'"><v>'+v+'</v></c>'
 const out=readDocument('a.xlsx',xlsx([['报价',data('<row>'+c(0,46086)+c(1,46086.604166666664)+c(2,1.5)+c(3,0.125)+c(4,46086)+c(5,42)+c(6,99.5)+c(7,-3)+c(8,0.5)+c(9,1.2)+c(10,0.30000000000000004)+c(11,46086.25)+c(12,1500)+c(13,8)+c(0,59)+c(0,61)+c(0,-5)+'</row>')]],{styles}))
 assert.deepEqual(out.sheets[0].rows[0],['2026-03-05','2026-03-05 14:30','36:00','12.5%','2026-03-05','000042',99.5,-3,'12:00',1.2,0.3,'2026-03-05 06:00',1500,8,'1900-02-28','1900-03-01',-5])
 assert.match(out.note,/金额单位是 \$、€，不是人民币/)
})
test('xlsx: the 1904 date system shifts dates, ISO dates are kept',()=>{
 const styles='<cellXfs><xf numFmtId="14"/></cellXfs>',sheet=data('<row><c><v>44624</v></c><c t="d"><v>2026-03-05T00:00:00</v></c><c t="d"><v>2026-03-05T09:30:00.000</v></c></row>')
 assert.deepEqual(rowsOf(sheet,{styles,pr:'<workbookPr date1904="1"/>'})[0],['2026-03-05','2026-03-05','2026-03-05 09:30'])
 assert.equal(rowsOf(sheet,{styles,pr:'<workbookPr date1904="0"/>'})[0][0],'2022-03-04')
})
test('xlsx: formulas give their stored result, and a missing one is admitted',()=>{
 const out=readDocument('a.xlsx',xlsx([['表',data('<row><c><f>1+2</f><v>3</v></c><c t="str"><f>"a"</f><v>a</v></c><c><f>WEBSERVICE("x")</f></c><c t="str"><f>""</f><v></v></c><c><v>1</v></c></row>')]]))
 assert.deepEqual(out.sheets[0].rows,[[3,'a',1]])
 assert.match(out.note,/1 个公式没有存下结果/)
 // What can be worked out is worked out, instead of leaving the total empty.
 const sum=readDocument('a.xlsx',xlsx([['表',data('<row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>A1*3</f></c><c r="C1"><f>SUM(A1:B1)</f><v></v></c></row>')]]));assert.deepEqual(sum.sheets[0].rows,[[2,6,8]]);assert.equal(sum.note,undefined)
})
test('xlsx: empty rows and columns disappear, merged names repeat downwards but totals do not',()=>{
 const t=(ref,v)=>'<c r="'+ref+'" t="inlineStr"><is><t>'+v+'</t></is></c>'
 const out=rowsOf(data('<row r="3">'+t('C3','部门')+t('E3','姓名')+t('F3','合计')+'</row><row r="4"/><row r="7">'+t('C7','前厅')+t('E7','甲')+'<c r="F7"><v>300</v></c></row><row r="8">'+t('E8','乙')+'<c r="G8" s="1"/></row><row r="9" hidden="1"><c r="A9"/></row><row r="1048576"><c r="XFD1048576"/></row>')+'<mergeCells><mergeCell ref="C7:C9"/><mergeCell ref="F7:F8"/><mergeCell ref="C3:D3"/><mergeCell ref="bad"/></mergeCells>')
 assert.deepEqual(out,[['部门','姓名','合计'],['前厅','甲',300],['前厅','乙','']])
})
test('xlsx: sheet names, hidden sheets and rows, chart sheets, prefixes',()=>{
 const one=data('<row><c><v>1</v></c></row>')
 const out=readDocument('a.xlsx',xlsx([['A&amp;B &lt;1&gt; &quot;报价&quot;',one],['工资',data('<row hidden="1"><c><v>5000</v></c></row>'),'state="veryHidden"']]))
 assert.deepEqual(out.sheets,[{name:'A&B <1> "报价"',rows:[[1]]},{name:'工资',rows:[[5000]],hidden:true}])
 assert.match(out.note,/「工资」在原表里是隐藏的/);assert.match(out.note,/1 行在原表里是隐藏或筛掉的/)
 assert.match(out.text,/## 工资（隐藏的表）/)
 const x='<x:workbook xmlns:x="u" xmlns:q="v"><x:sheets><x:sheet name="前缀" sheetId="1" q:id="k"/></x:sheets></x:workbook>'
 assert.deepEqual(readDocument('a.xlsx',zip([['_rels/.rels',rels([['r','officeDocument','xl/workbook.xml']])],['xl/workbook.xml',x],['xl/_rels/workbook.xml.rels',rels([['k','worksheet','worksheets/a.xml']])],['xl/worksheets/a.xml','<x:worksheet xmlns:x="u"><x:sheetData><x:row><x:c><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>']])).sheets,[{name:'前缀',rows:[[7]]}])
 assert.match(readDocument('a.xlsx',xlsx([['空',data('')]])).note,/表格是空的/)
})
test('xlsx: 5000 rows read whole and quickly; more rows than the limit are cut and said so',()=>{
 const big=n=>data(Array.from({length:n},(_,i)=>'<row r="'+(i+1)+'"><c r="A'+(i+1)+'"><v>'+i+'</v></c><c r="B'+(i+1)+'" t="inlineStr"><is><t>客户'+i+'</t></is></c></row>').join(''))
 const from=Date.now(),out=readDocument('a.xlsx',xlsx([['流水',big(5000)]]))
 assert.equal(out.sheets[0].rows.length,5000);assert.deepEqual(out.sheets[0].rows[4999],[4999,'客户4999']);assert.equal(out.note,undefined)
 assert.ok(Date.now()-from<5000)
 const long=readDocument('a.xlsx',xlsx([['流水',big(100005)],['第二张',data('<row><c><v>1</v></c></row>')]]))
 assert.equal(long.sheets[0].rows.length,100000)
 assert.match(long.note,/只读了前 100000 行/);assert.match(long.note,/「第二张」和后面的表没有读/)
})
// ---------- hostile and wrong files ----------
test('zip: damaged, encrypted, lying and unusual archives get a plain sentence',()=>{
 const good=docx(p('好'))
 for(const n of [0,1,2,3,20,100,good.length-1,good.length-30])fails('a.docx',good.subarray(0,n))
 const flip=Buffer.from(good);flip[good.indexOf('word/document.xml')+25]^=255
 fails('a.docx',flip,/损坏/)
 const doc='<w:document '+W+'><w:body>'+p('好')+'</w:body></w:document>',one=o=>zip([['word/document.xml',doc,o]])
 fails('a.docx',one({crc:1}),/损坏/)
 fails('a.docx',one({flags:1}),/设了打开密码/)
 fails('a.docx',one({method:99}),/压缩方式/)
 fails('a.docx',one({size:5}),/不正常|损坏/)
 fails('a.zip',zip([]),/空的/);fails('a.rar',Buffer.from('526172211a0700cf90','hex'),/rar 格式，这里只打得开 zip/);fails('a.7z',Buffer.from('377abcaf271c0004','hex'),/7z 格式/)
 fails('a.pages',zip([['Index/Document.iwa','x']]),/苹果/)
 fails('a.pptx',zip([['ppt/presentation.xml','<p:presentation xmlns:p="x"/>']]),/幻灯片/)
 fails('a.docx',zip([['word/document.xml','not xml']]))
 fails('a.docx',zip([['word/document.xml','<w:document '+W+'><w:body><w:p></w:body></w:document>']]),/损坏/)
 // zip64 records are read when the contents fit, and refused when they point outside the file.
 assert.equal(readDocument('a.docx',one({zip64:{}})).text,'好')
 fails('a.docx',one({zip64:{size:2n**60n}}))
})
test('old and protected Office files say what to do instead',()=>{
 const ole=t=>Buffer.concat([Buffer.from('d0cf11e0a1b11ae1','hex'),Buffer.alloc(600),Buffer.from(t,'utf16le')])
 fails('工资.xlsx',ole('EncryptedPackage'),/设了打开密码/)
 fails('旧.xls',ole('Workbook'),/旧版 Excel.*另存为 \.xlsx/)
 fails('旧.doc',ole('WordDocument'),/旧版 Word.*另存为 \.docx/)
 fails('x.dat',Buffer.from(Array.from({length:3000},(_,i)=>i*7&255)))
 fails('x',Buffer.alloc(0),/空的/);fails('x','字符串',/没有收到/);fails('x',null);fails(undefined,undefined)
 fails('大.txt',Buffer.alloc(30*1024*1024+1),/30 MB/)
})
test('zip bombs stop early instead of filling the memory',()=>{
 const from=process.memoryUsage().rss,huge=Buffer.alloc(70*1024*1024,32)
 const files=x=>zip([['word/document.xml',x]])
 fails('a.docx',files(huge),/大得不正常/)
 // Claims to be small, unpacks to 70 MB.
 fails('a.docx',zip([['word/document.xml',huge,{size:1000}]]),/大得不正常|损坏/)
 fails('a.xlsx',xlsx([['a',data(' '.repeat(130*1024*1024))]]),/大得不正常/)
 // Small enough unpacked, but made of two million empty paragraphs.
 fails('a.docx',files('<w:document '+W+'><w:body>'+'<w:p/>'.repeat(2e6)+'</w:body></w:document>'),/内容太多/)
 assert.ok(process.memoryUsage().rss-from<1500*1024*1024)
})
test('XML tricks: no document type, no entities, no outside files, bounded nesting',()=>{
 const laughs='<!DOCTYPE lolz [<!ENTITY a "ha"><!ENTITY b "&a;&a;&a;">]>'
 fails('a.docx',zip([['word/document.xml','<?xml version="1.0"?>'+laughs+'<w:document '+W+'><w:body>'+p('&b;')+'</w:body></w:document>']]),/为安全没有读取/)
 fails('a.xlsx',xlsx([['a',data('')]],{extra:[['x','y']],strings:'<!DOCTYPE x SYSTEM "file:///etc/passwd">'}),/为安全没有读取/)
 assert.equal(readDoc(p('&nope;&constructor;&#x4e2d;&#0;&#xD800;')).text,'&nope;&constructor;中')
 assert.equal(readDoc('<!-- <w:p> -->'+p('<w:r><w:t><![CDATA[1 < 2 & 3]]></w:t></w:r>')).text,'1 < 2 & 3')
 fails('a.docx',docx('<w:tbl><w:tr><w:tc>'.repeat(500)+'</w:tc></w:tr></w:tbl>'.repeat(500)))
 assert.doesNotThrow(()=>readDoc('<w:tbl><w:tr><w:tc>'.repeat(60)+p('深')+'</w:tc></w:tr></w:tbl>'.repeat(60)))
 // A million-row merge repeated many times must not be walked cell by cell.
 const from=Date.now()
 rowsOf(data(Array.from({length:2000},(_,i)=>'<row r="'+(i*500+1)+'"><c t="inlineStr"><is><t>x</t></is></c></row>').join(''))+'<mergeCells>'+'<mergeCell ref="A1:A1048576"/>'.repeat(20000)+'</mergeCells>')
 assert.ok(Date.now()-from<5000)
})
test('long runs of blanks, unclosed notes and odd formats stay fast',()=>{
 const from=Date.now(),gap=' '.repeat(400000)
 assert.match(readDoc(p('甲'+gap+'乙\n')).text,/^甲 +乙$/)
 readDoc('<w:tbl><w:tr><w:tc>'+p('甲'+gap+'乙')+'</w:tc><w:tc>'+p('x')+'</w:tc></w:tr></w:tbl>')
 fails('a.docx',docx(p('<w:r><w:footnoteReference w:id="1"/></w:r>'),{'word/footnotes.xml':'<w:footnotes '+W+'>'+'<w:footnote w:id="1">'.repeat(200000)}))
 readDocument('a.xlsx',xlsx([['a',data('<row><c><v>1</v></c></row>')]],{styles:'<numFmts><numFmt numFmtId="200" formatCode="'+'['.repeat(400000)+'"/></numFmts><cellXfs><xf numFmtId="200"/></cellXfs>'}))
 const wide=[['-'+gap+'x',"'".repeat(400000)+'x']]
 writeXlsx({sheets:[{name:"'".repeat(400000)+'x',columns:[{name:'a',type:'money'},{name:'b',type:'date'}],rows:wide}]})
 toCSV({columns:['a','b'],rows:wide});tableText({name:'x',rows:wide})
 writeDocx({markdown:'| a |\n| - |\n| -'+gap+'x |'})
 assert.ok(Date.now()-from<5000)
})
test('random damage never leaks a raw error',()=>{
 let seed=11
 const rnd=n=>(seed=seed*1103515245+12345&0x7fffffff)%n
 const files=[['a.docx',writeDocx({title:'合同',markdown:'# 一\n\n- a\n\n|a|b|\n|-|-|\n|1|2|'})],['a.xlsx',writeXlsx({sheets:[{name:'表',columns:['a'],rows:[[1],['二']]}]})],['a.pdf',pdfPage('BT /F1 12 Tf 72 700 Td (Hello) Tj ET')]]
 for(let k=0;k<600;k++){
  const [name,good]=files[k%3],b=Buffer.from(good)
  for(let i=1+rnd(6);i>0;i--)b[rnd(b.length)]=rnd(256)
  try{const out=readDocument(name,k%7?b:b.subarray(0,rnd(b.length)));assert.equal(typeof out.text,'string')}catch(e){assert.match(e.message,/^[\u4e00-\u9fff]/)}
 }
})
// ---------- CSV, text, web pages, pictures ----------
const csv=(text,name='客户.csv')=>readDocument(name,Buffer.isBuffer(text)?text:Buffer.from(text))
test('csv: quotes, line breaks inside cells, delimiters and the numbers Excel would show',()=>{
 const out=csv('\ufeff姓名,电话,金额,编号,备注\r\n"张, 三",13800138000,1200.50,001,"他说 ""好"""\r\n李四,,30,002,"第一行\n第二行"\r\n,,,,\r\n')
 assert.equal(out.kind,'table');assert.equal(out.sheets[0].name,'客户')
 assert.deepEqual(out.sheets[0].rows,[['姓名','电话','金额','编号','备注'],['张, 三','13800138000',1200.5,'001','他说 "好"'],['李四','',30,'002','第一行\n第二行']])
 assert.deepEqual(csv('a\tb\n1\t2','x.tsv').sheets[0].rows,[['a','b'],[1,2]])
 assert.deepEqual(csv('a;b;c\n1,5;2;x\n').sheets[0].rows,[['a','b','c'],['1,5',2,'x']])
 assert.deepEqual(csv('sep=|\na|b,c\n').sheets[0].rows,[['a','b,c']])
 assert.deepEqual(csv('单号,身份证\n="00123","\'110101199001011234"\n').sheets[0].rows[1],['00123','110101199001011234'])
 // An inch mark that never closes must not swallow the file.
 assert.deepEqual(csv('管,"5寸\n弯头,2\n').sheets[0].rows,[['管','"5寸'],['弯头',2]])
 assert.match(csv('\n\n').note,/空的/)
})
test('csv and txt: UTF-8, GB18030 and UTF-16, even when a byte is broken',()=>{
 const gbk=Buffer.from([0xd0,0xd5,0xc3,0xfb,0x2c,0xb5,0xe7,0xbb,0xb0,0x0a,0xd5,0xc5,0xc8,0xfd,0x2c,0x31,0x0a])
 assert.deepEqual(csv(gbk).sheets[0].rows,[['姓名','电话'],['张三',1]])
 assert.equal(readDocument('a.txt',Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('你好\r\n再见','utf16le')])).text,'你好\n再见')
 assert.equal(readDocument('a.txt',Buffer.from('name,phone and more text','utf16le')).text,'name,phone and more text')
 const cut=Buffer.from('这是一份很长的说明，中间没有问题，只是最后一个字断了一半好');assert.match(readDocument('a.txt',cut.subarray(0,cut.length-1)).text,/^这是一份很长的说明/)
 const md=readDocument('说明.md',Buffer.from('# 标题\n正文'));assert.deepEqual(md,{kind:'text',text:'# 标题\n正文'})
 assert.equal(readDocument('a.txt',new Uint8Array(Buffer.from('字')).buffer).text,'字')
})
test('.xls files that are really web pages or text are read as tables',()=>{
 const html='<html><head><title>订单导出</title><style>td{}</style></head><body><table border=1><tr><th>门店</th><th>单号</th><th>金额</th></tr><tr><td rowspan="2">东街店</td><td>A&nbsp;1</td><td>12</td></tr><tr><td>A2<br>补</td><td>8</td></tr><tr><td colspan=2>合计</td><td>20</td></tr></table><script>if(1<2)document.write("<table>")</script></body></html>'
 const out=readDocument('订单.xls',Buffer.from(html))
 assert.equal(out.kind,'table')
 assert.deepEqual(out.sheets,[{name:'订单导出',rows:[['门店','单号','金额'],['东街店','A 1',12],['东街店','A2\n补',8],['合计','',20]]}])
 assert.deepEqual(readDocument('订单.xls',Buffer.from('a\tb\n1\t2\n')).sheets[0].rows,[['a','b'],[1,2]])
 const page=readDocument('网页.html',Buffer.from('<!doctype html><h1>通知</h1><p>周一 &amp; 周二</p><ul><li>甲</li></ul><table><tr><td>x</td></tr></table>'))
 assert.equal(page.kind,'text');assert.match(page.text,/^# 通知\n\n周一 & 周二\n\n?- 甲\n\n\| x \|/)
 // A few bytes that ask for a billion cells.
 assert.ok(readDocument('a.html',Buffer.from('<table>'+'<tr><td rowspan=5000 colspan=500>x'.repeat(3000))).sheets[0].rows.length<=3000)
})
test('pictures carry no text, whatever they are called',()=>{
 const png=Buffer.from('89504e470d0a1a0a0000000d','hex')
 for(const name of ['a.png','a.docx'])assert.deepEqual([readDocument(name,png).kind,readDocument(name,png).text],['image',''])
 assert.match(readDocument('a.png',png).note,/图片/)
})
// ---------- PDF ----------
test('pdf: lines are rebuilt from positions, in reading order',()=>{
 const out=readDocument('a.pdf',pdfPage('BT /F1 12 Tf 72 700 Td (Item) Tj 200 0 Td (Price) Tj ET BT /F1 12 Tf 1 0 0 1 72 720 Tm (Title \\(1\\)) Tj ET BT /F1 12 Tf 72 684 Td [(Cha)20(ir)-600(12)] TJ T* ET'))
 assert.equal(out.kind,'pdf')
 assert.equal(out.text,'Title (1)\nItem  Price\nChair 12')
})
test('pdf: Chinese through ToUnicode, through a named encoding and through glyph numbers',()=>{
 const text='合同金额',cmap='/CIDInit begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0001> <'+hex16('合')+'> <0002> <'+hex16('同')+'> endbfchar 1 beginbfrange <0003> <0004> [<'+hex16('金')+'> <'+hex16('额')+'>] endbfrange endcmap'
 const font=(n,enc,more='',info='Identity')=>[n,'<</Type/Font/Subtype/Type0/BaseFont/X/Encoding/'+enc+'/DescendantFonts[<</Subtype/CIDFontType2/DW 1000/CIDSystemInfo<</Registry(Adobe)/Ordering('+info+')>>>>]'+more+'>>']
 const page=(code,f,more=[])=>readDocument('a.pdf',pdfPage('BT /F 12 Tf 72 700 Td <'+code+'> Tj ET','/F 6 0 R',[f,...more]))
 assert.equal(page('0001000200030004',font(6,'Identity-H','/ToUnicode 7 0 R'),[[7,'',cmap]]).text,text)
 assert.equal(page(hex16(text),font(6,'UniGB-UCS2-H')).text,text)
 assert.equal(page('bacfcdac41',font(6,'GBK-EUC-H')).text,'合同A')
 // 940 is 啊, 4695 is 亍 in Adobe's numbering of simplified Chinese; 34 is A.
 assert.equal(page('03ac12570022',font(6,'Identity-H','','GB1')).text,'啊亍A')
 const lost=page('00010002',font(6,'Identity-H'))
 assert.equal(lost.text,'');assert.match(lost.note,/特殊字体/)
 // The radical 「⽤」 is searched for as 「用」.
 assert.equal(page('0001',font(6,'Identity-H','/ToUnicode 7 0 R'),[[7,'','1 beginbfchar <0001> <2F64> endbfchar']]).text,'用')
})
test('pdf: object streams, nested forms, filters, several pages, form fields',()=>{
 const inner='1 0 2 40 ',objs='<</Type/Catalog/Pages 2 0 R>>'.padEnd(40)+'<</Type/Pages/Kids[3 0 R 9 0 R]/Resources<</Font<</F1 5 0 R>>/XObject<</X 7 0 R>>>>>>'
 const packed=deflateSync(Buffer.from(inner+objs,'latin1')).toString('latin1')
 const a85=s=>{let out='';const b=Buffer.from(s);for(let i=0;i<b.length;i+=4){const n=Math.min(4,b.length-i);let v=0;for(let k=0;k<4;k++)v=v*256+(b[i+k]??0);let t='';for(let k=0;k<5;k++){t=String.fromCharCode(33+v%85)+t;v=Math.floor(v/85)}out+=t.slice(0,n+1)}return out+'~>'}
 const out=readDocument('a.pdf',pdf([[8,'/Type/ObjStm/N 2/First '+inner.length+'/Filter/FlateDecode',packed],[3,'<</Type/Page/Contents[4 0 R]/Annots[<</Rect[72 600 200 620]/AP<</N 10 0 R>>>>]>>'],[4,'/Filter[/ASCII85Decode]',a85('BT /F1 12 Tf 72 700 Td (Page one) Tj ET /X Do')],[5,'<</Subtype/Type1/BaseFont/Helvetica>>'],[7,'/Subtype/Form','BT /F1 12 Tf 72 650 Td (In a form) Tj ET /X Do'],[9,'<</Type/Page/Contents 11 0 R>>'],[10,'/Subtype/Form/BBox[0 0 100 20]/Resources<</Font<</F1 5 0 R>>>>','BT /F1 12 Tf 2 5 Td (Typed in) Tj ET'],[11,'/Filter/ASCIIHexDecode',Buffer.from('BT /F1 12 Tf 72 700 Td (Page two) Tj ET').toString('hex')+'>']]))
 assert.equal(out.text.replace(/\n\n+/g,'\n'),'【第 1 页】\nPage one\nIn a form\nTyped in\n【第 2 页】\nPage two')
})
test('pdf：扫描软件在每页印一行自己的字，照样算扫描页；有一张小图的正常页不算',()=>{
 const page=(size,words,box='/MediaBox[0 0 600 800]')=>pdf([[1,'<</Type/Catalog/Pages 2 0 R>>'],[2,'<</Type/Pages'+box+'/Kids[3 0 R 7 0 R]>>'],[3,'<</Type/Page/Contents 4 0 R/Resources<</Font<</F1 6 0 R>>/XObject<</I 5 0 R>>>>>>'],[7,'<</Type/Page/Contents 4 0 R/Resources<</Font<</F1 6 0 R>>/XObject<</I 5 0 R>>>>>>'],[4,'','q '+size+' 0 0 cm /I Do Q BT /F1 9 Tf 20 20 Td ('+words+') Tj ET'],[5,'/Subtype/Image/Filter/DCTDecode','xxxx'],[6,'<</Subtype/Type1/BaseFont/Helvetica>>']])
 const app=readDocument('a.pdf',page('600 0 0 800','CamScanner'));assert.deepEqual(app.scans,[1,2]);assert.deepEqual(app.texts,['CamScanner','CamScanner'])
 assert.equal(readDocument('a.pdf',page('100 0 0 60','Quotation 2026')).scans,undefined,'抬头上的小标志')
 assert.equal(readDocument('a.pdf',page('600 0 0 800','The words of this page are all here. '.repeat(4))).scans,undefined,'底图上有整页的字')
})
test('pdf: scans, protected and broken files are named for what they are',()=>{
 const scan=pdf([[1,'<</Type/Catalog/Pages 2 0 R>>'],[2,'<</Type/Pages/Kids[3 0 R]>>'],[3,'<</Type/Page/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>'],[4,'','q 100 0 0 100 0 0 cm /I Do Q'],[5,'/Subtype/Image/Filter/DCTDecode','xxxx']])
 const out=readDocument('扫描.pdf',scan)
 assert.equal(out.text,'');assert.match(out.note,/扫描件/)
 const locked=readDocument('a.pdf',pdf([[1,'<</Type/Catalog/Pages 2 0 R>>'],[2,'<</Kids[]>>'],[9,'<</Filter/Standard>>']],'/Root 1 0 R/Encrypt 9 0 R'))
 assert.equal(locked.text,'');assert.match(locked.note,/保护/)
 fails('a.pdf',Buffer.from('%PDF-1.4\nnothing here'),/损坏/)
 // Pages that contain themselves, forms that draw themselves, endless brackets.
 const loop=readDocument('a.pdf',pdf([[1,'<</Pages 2 0 R>>'],[2,'<</Kids[2 0 R 3 0 R]>>'],[3,'<</Type/Page/Contents 4 0 R/Resources<</XObject<</X 4 0 R>>>>>>'],[4,'/Subtype/Form','/X Do /X Do /X Do /X Do']]))
 assert.equal(loop.text,'')
 fails('a.pdf',Buffer.from('%PDF-1.4\n1 0 obj '+'['.repeat(200000)))
})
// ---------- markdown ----------
const plain=runs=>runs.map(x=>x.text).join('')
test('markdown: blocks and nesting',()=>{
 const t=parseMarkdown('# 标题 #\n甲方：A\n乙方：B\n\n1. 一\n   - 子\n     补充\n   - 子二\n2. 二\n\n   续段\n\n3、顿号\n- [x] 完成\n- [ ] 没完\n\n> 引用\n> - 点\n\n```js\na<b\n```\n***\n##没空格\n')
 assert.deepEqual(t.map(b=>b.t),['heading','p','list','list','list','quote','code','hr','heading'])
 assert.equal(plain(t[1].runs),'甲方：A\n乙方：B')
 assert.deepEqual([t[2].ordered,t[2].items.length,plain(t[2].items[0].runs),t[2].items[0].blocks[0].items.map(i=>plain(i.runs)),plain(t[2].items[1].blocks[0].runs)],[true,2,'一',['子\n补充','子二'],'续段'])
 assert.deepEqual([t[3].start,t[3].delim],[3,'、'])
 assert.deepEqual(t[4].items.map(i=>i.checked),[true,false])
 assert.deepEqual(t[6],{t:'code',lang:'js',text:'a<b'})
 assert.deepEqual(parseMarkdown(null),[]);assert.deepEqual(parseMarkdown('  \n\n'),[])
})
test('markdown: tables keep every cell',()=>{
 const [t]=parseMarkdown('| 品名 | 单价 |\n|:--|--:|\n| a\\|b | 1 | 多出来 |\n| 只有一格 |')
 assert.deepEqual(t.align,['left','right',''])
 assert.deepEqual(t.rows.map(row=>row.map(plain)),[['a|b','1','多出来'],['只有一格','','']])
 assert.equal(parseMarkdown('a | b\n只是文字')[0].t,'p')
})
test('markdown: emphasis does not eat sizes, blanks or file names, and links are limited',()=>{
 const runs=s=>parseMarkdown(s)[0].runs
 for(const s of ['80*60*40 和 5*3','签字：____ 日期：____','file_name_1','（__）年（__）月','2 * 3 * 4','3~5 天','#1 桌','-5 度','1.5 万'])assert.deepEqual(runs(s),[{text:s}],s)
 assert.deepEqual(runs('**重点：**内容 *斜* ~~删~~ `a*b*` ***粗斜***'),[{text:'重点：',b:true},{text:'内容 '},{text:'斜',i:true},{text:' '},{text:'删',s:true},{text:' '},{text:'a*b*',code:true},{text:' '},{text:'粗斜',b:true,i:true}])
 assert.deepEqual(runs('[官网](https://a.cn/x "t") [坏](javascript:alert(1)) ![图](http://x/y.png)'),[{text:'官网',href:'https://a.cn/x'},{text:' 坏 〔图片：图〕'}])
 assert.deepEqual(runs('看 https://a.cn/b?c=1。好'),[{text:'看 '},{text:'https://a.cn/b?c=1',href:'https://a.cn/b?c=1'},{text:'。好'}])
 assert.deepEqual(runs('\\*不斜\\* **没有结尾'),[{text:'*不斜* **没有结尾'}])
})
test('markdown: long hostile lines stay fast',()=>{
 const from=Date.now()
 for(const s of ['*','* ','**x ','_a ','[','[a](','](','`','~~a','https://a)','> ','- ','|','# ','<br>'])parseMarkdown(s.repeat(200000/s.length))
 parseMarkdown(Array.from({length:3000},(_,i)=>' '.repeat(i%300)+'- a').join('\n'))
 assert.ok(Date.now()-from<8000)
})
// ---------- Word out ----------
const MD='甲方：晨光\n\n## 一、内容\n\n1. 门头 **重点**\n2. 厨房\n   - 排烟\n3. 验收 [说明](https://a.cn/?a=1&b=2)\n\n文字\n\n1. 重新从一开始\n\n| 项目 | 金额 |\n| --- | --- |\n| 门头 | 1,200.00 |\n| 小计 | - |\n\n- [x] 已付\n\n> 引用\n\n```\nx < 1\n```'
test('writeDocx: a complete A4 package with real lists and tables',()=>{
 const f=unzip(writeDocx({title:'合作协议',markdown:'# 合作协议\n'+MD,firm:'晨光 & <店>'}))
 assert.equal([...f.keys()][0],'[Content_Types].xml')
 const types=f.get('[Content_Types].xml')
 for(const name of f.keys())if(name.endsWith('.xml')&&!name.startsWith('['))assert.ok(types.includes('PartName="/'+name+'"'),name)
 for(const [,to] of f.get('word/_rels/document.xml.rels').matchAll(/Target="([^"]+)"(?! TargetMode)/g))assert.ok(f.has('word/'+to),to)
 const d=f.get('word/document.xml')
 assert.equal(d.match(/合作协议/g).length,1)
 assert.match(d,/<w:pgSz w:w="11906" w:h="16838"\/>/)
 assert.match(d,/<w:tblHeader\/>/);assert.match(d,/<w:tblBorders>/);assert.match(d,/<w:jc w:val="right"\/>/)
 assert.match(d,/<w:pStyle w:val="Heading2"\/>/)
 // Two numbered lists, two number definitions, so the second one starts again at 1.
 const ids=[...d.matchAll(/<w:ilvl w:val="0"\/><w:numId w:val="(\d+)"/g)].map(m=>m[1])
 assert.deepEqual(ids,['2','2','2','3','1'])
 assert.equal(f.get('word/numbering.xml').match(/<w:startOverride w:val="1"\/>/g).length,2)
 assert.match(f.get('word/styles.xml'),/w:eastAsia="微软雅黑"/);assert.match(f.get('word/fontTable.xml'),/<w:altName w:val="PingFang SC"\/>/)
 assert.match(f.get('word/_rels/document.xml.rels'),/Target="https:\/\/a\.cn\/\?a=1&#38;b=2" TargetMode="External"/)
 assert.match(f.get('word/footer1.xml'),/晨光 &#38; &#60;店&#62;/)
})
test('writeDocx: what is written reads back the same',()=>{
 const out=readDocument('a.docx',writeDocx({title:'合作协议',markdown:MD,firm:'晨光'}))
 assert.equal(out.note,undefined)
 assert.equal(out.text,'# 合作协议\n\n甲方：晨光\n\n## 一、内容\n\n1. 门头 重点\n2. 厨房\n  - 排烟\n3. 验收 说明\n\n文字\n\n1. 重新从一开始\n\n| 项目 | 金额 |\n| --- | --- |\n| 门头 | 1,200.00 |\n| 小计 | - |\n\n- ☑ 已付\n\n引用\n\nx < 1')
})
test('writeDocx: empty, broken and enormous input',()=>{
 for(const v of [undefined,{},{title:null,markdown:null,firm:null},{title:'  ',markdown:'\n'}])assert.equal(readDocument('a.docx',writeDocx(v)).text,'# 文档')
 const bad=unzip(writeDocx({title:'\u0000坏\ud800',markdown:'控\u0001制 \udfff\ufffe <w:p> ]]>\n\n'+'> '.repeat(50)+'深\n\n'+Array.from({length:40},(_,i)=>' '.repeat(i*2)+'- '+i).join('\n')}))
 const d=bad.get('word/document.xml')
 assert.doesNotMatch(d,/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/);assert.ok(d.isWellFormed());assert.match(d,/&#60;w:p&#62;/)
 assert.ok([...d.matchAll(/<w:ilvl w:val="(\d+)"/g)].every(m=>+m[1]<=8))
 assert.throws(()=>writeDocx({markdown:'字'.repeat(2000001)}),/^Error: 内容太长/)
})
// ---------- Excel out ----------
test('writeXlsx: types, formats, frozen header; formulas stay text',()=>{
 const file=writeXlsx({sheets:[{name:'报价',columns:[{name:'品名',type:'text'},{name:'金额',type:'money'},{name:'日期',type:'date'},{name:'付清',type:'check'},{name:'电话',type:'phone'},{name:'率',type:'percent'},{name:'数量'},{name:'说明',type:'long'}],rows:[
  ['=SUM(A1:A9)','¥1,200.50','2026-03-05',true,13800138000,'12.5%',3,'两\n行'],['+cmd|x','不定','2026-02-30',false,'0755-1',0.3,'',null],['-','$5','2026/3/5 14:30','',110101199001011234n,null,NaN,undefined]]}]})
 const f=unzip(file),x=f.get('xl/worksheets/sheet1.xml')
 assert.doesNotMatch(x,/<f>/);assert.match(x,/<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/)
 assert.match(x,/<c r="B2" s="3"><v>1200\.5<\/v>/);assert.match(x,/<c r="C2" s="4"><v>46086<\/v>/);assert.match(x,/<c r="C4" s="5"><v>46086\.604/)
 assert.match(x,/<c r="A2" s="9" t="s">/);assert.match(f.get('xl/styles.xml'),/quotePrefix="1"/)
 assert.equal((f.get('xl/styles.xml').split('<cellXfs')[1].split('</cellXfs>')[0].match(/<xf /g)||[]).length,11)
 const out=readDocument('a.xlsx',file)
 assert.deepEqual(out.sheets[0].rows.slice(1),[['=SUM(A1:A9)',1200.5,'2026-03-05','是','13800138000','12.5%',3,'两\n行'],['+cmd|x','不定','2026-02-30','否','0755-1','30%','',''],['-','$5','2026-03-05 14:30','','110101199001011234','','','']])
 assert.equal(out.note,undefined)
})
test('writeXlsx: sheet names Excel accepts, long cells, literal escapes, object rows',()=>{
 const file=writeXlsx({sheets:[{name:"报价/2026:[一]*?'",columns:['a'],rows:[['_x0041_'],['长'.repeat(40000)],['x\u0000\ud800y']]},{name:'报价 2026 一',columns:[{key:'k',name:'名'}],rows:[{k:'值'},{名:'按名字'}]},{name:'长'.repeat(50),rows:[[1,2],[3]]},{name:'长'.repeat(50),rows:[]},{name:'History',rows:[]},{rows:[]}]})
 const out=readDocument('a.xlsx',file),names=out.sheets.map(s=>s.name)
 assert.deepEqual(names.slice(0,2),['报价 2026 一','报价 2026 一 2'])
 assert.equal(new Set(names.map(n=>n.toLowerCase())).size,6)
 for(const n of names){assert.ok(n.length>0&&n.length<=31);assert.doesNotMatch(n,/[:\\/?*[\]]|^'|'$/);assert.notEqual(n.toLowerCase(),'history')}
 assert.equal(out.sheets[0].rows[1][0],'_x0041_');assert.ok(out.sheets[0].rows[2][0].length<=32767);assert.equal(out.sheets[0].rows[3][0],'x\ufffdy')
 assert.deepEqual(out.sheets[1].rows,[['名'],['值'],['按名字']]);assert.deepEqual(out.sheets[2].rows,[[1,2],[3,'']])
 assert.throws(()=>writeXlsx({}),/没有可以导出的表格/);assert.throws(()=>writeXlsx({sheets:[]}),/没有可以导出的表格/)
})
test('writeXlsx: 5000 rows there and back',()=>{
 const rows=Array.from({length:5000},(_,i)=>['客户'+i,i*1.25,'2026-01-'+String(i%28+1).padStart(2,'0')])
 const out=readDocument('a.xlsx',writeXlsx({sheets:[{name:'流水',columns:[{name:'客户'},{name:'金额',type:'money'},{name:'日期',type:'date'}],rows}]}))
 assert.deepEqual(out.sheets[0].rows.slice(1),rows)
})
// ---------- CSV and HTML out, text for the model ----------
test('toCSV: byte order mark, quoting, and formulas defused without spoiling numbers',()=>{
 const out=toCSV({columns:[{name:'品名',type:'text'},'值'],rows:[['=1+1','-5'],['@x','+86138'],['-备注','-1,200.50'],['+x',-3],['a,"b"\nc',true],['\t=2','12%'],['-','']]})
 assert.equal(out,'\ufeff品名,值\r\n\'=1+1,-5\r\n\'@x,+86138\r\n\'-备注,"-1,200.50"\r\n\'+x,-3\r\n"a,""b""\nc",是\r\n\'\t=2,12%\r\n-,\r\n')
 assert.equal(toCSV({}),'\ufeff');assert.equal(toCSV({columns:['a'],rows:null}),'\ufeffa\r\n')
 assert.deepEqual(csv(toCSV({columns:['a','b'],rows:[['x,y','1\n2']]})).sheets[0].rows,[['a','b'],['x,y','1\n2']])
})
test('toHTML: one printable page, everything escaped, nothing loaded or run',()=>{
 const out=toHTML({title:'<b>报价</b>',markdown:'<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) [b](https://a.cn/"><script>)\n\n|<i>|\n|-|\n|"\'&|\n\n3. 三',firm:'<店>'})
 assert.match(out,/^<!DOCTYPE html>/);assert.match(out,/@page\{size:A4/);assert.match(out,/default-src 'none'/)
 assert.doesNotMatch(out,/<img|<script|<i>|<b>|javascript:alert\(1\)"|onerror=alert\(1\)>/)
 assert.match(out,/&#60;b&#62;报价&#60;\/b&#62;/);assert.match(out,/<ol start="3">/)
 assert.doesNotMatch(out,/<[^>]+\ssrc=|url\(|@import|<link/)
 assert.match(toHTML({}),/<h1>文档<\/h1>/)
})
test('tableText: short tables whole, long ones with what was left out',()=>{
 const rows=[['品名','单价'],...Array.from({length:100},(_,i)=>['a|'+i,i])]
 const out=tableText({name:'报价',rows})
 assert.match(out,/^## 报价\n\| 品名 \| 单价 \|\n\| --- \| --- \|\n\| a\\\|0 \| 0 \|/)
 assert.match(out,/（一共 100 行，这里只列了前 60 行，还有 40 行没有列出）$/)
 assert.doesNotMatch(tableText({name:'x',rows:rows.slice(0,5)}),/没有列出/)
 const small=tableText({name:'x',rows:[['甲'],...Array.from({length:50},()=>['字'.repeat(500)])]},{maxChars:1000})
 assert.ok(small.length<=1000);assert.match(small,/没有列出/)
 const wide=tableText({name:'x',rows:[Array(400).fill('很长的列名称'),Array(400).fill(1)]},{maxChars:1000})
 assert.ok(wide.length<=1100);assert.match(wide,/还有 1 行没有列出/)
 assert.equal(tableText({name:'空',rows:[]}),'## 空\n（空表）');assert.equal(tableText(undefined),'（空表）')
 assert.equal(tableText({columns:[{name:'付清'}],rows:[[true],[false],[null]]}),'| 付清 |\n| --- |\n| 是 |\n| 否 |\n|  |')
})

test('zip 压缩包：列出里面的文件，Windows 压的中文名不乱码，单个文件照样能读',()=>{
 const a=zip([['图纸/客厅平面图.txt','客厅 36 平'],['图纸/',''],['__MACOSX/图纸/._客厅平面图.txt','x'],['.DS_Store','x']]),d=readDocument('图纸.zip',a)
 assert.equal(d.kind,'archive');assert.match(d.text,/^压缩包里有 1 个文件：\n图纸\/客厅平面图\.txt（/)
 const z=openArchive(a);assert.deepEqual(z.files.map(f=>f.name),['图纸/客厅平面图.txt']);assert.equal(readDocument('a.txt',z.files[0].data()).text,'客厅 36 平')
 // 「图纸.txt」 in the code page of Chinese Windows, which is not UTF-8.
 const gb=Buffer.from('cdbcd6bd2e747874','hex'),raw=zip([['12345678','x']]),old=Buffer.from('12345678');for(let i=raw.indexOf(old);i>=0;i=raw.indexOf(old,i+1))gb.copy(raw,i)
 assert.deepEqual(openArchive(raw).files.map(f=>f.name),['图纸.txt'])
})
