// 信息源: document folders (rules, scanning, ranking, keeping up with changes) and calendars (safe fetching, following
// what changes over there without touching what the boss wrote). Folders are private temporary ones, every name is
// made up, the network is a stub or a server on 127.0.0.1.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,symlinkSync,realpathSync,renameSync,readFileSync,truncateSync,chmodSync,utimesSync,statSync,readdirSync,existsSync,appendFileSync} from 'node:fs'
import {createServer} from 'node:http'
import http from 'node:http'
import {gzipSync} from 'node:zlib'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore} from '../src/store.mjs'
import {createBackups} from '../src/backup.mjs'
import {writeDocx,writeXlsx} from '../src/office.mjs'
import {Company} from '../src/company.mjs'
import {createHelper,createSources,folderProblem,publicAddress,calendarUrl,fetchCalendar,download,listFolder,readListed,fold,prepare,MAX_ICS} from '../src/brain/sources.mjs'
const temp=(t,name='src-')=>{const d=realpathSync(mkdtempSync(join(tmpdir(),name)));t.after(()=>{try{chmodSync(d,0o700)}catch{}rmSync(d,{recursive:true,force:true})});return d}
const plain=(name,b)=>({kind:'text',text:b.toString('utf8')})
const day='2026-12-26',clock=()=>new Date(2026,11,26,10,0,0)
function setup(t,o={}){
 const folder=temp(t,'src-data-'),store=openStore(folder),docs=temp(t,'src-docs-'),home=temp(t,'src-home-'),logs=[]
 const box={folder,store,docs,home,logs,time:clock().getTime()}
 const log=Object.fromEntries(['info','warn','error'].map(k=>[k,(...a)=>logs.push(JSON.stringify(a))]))
 box.make=(x={})=>createSources({store,home,log,now:()=>new Date(box.time),readDocument:plain,...o,...x})
 box.s=box.make()
 t.after(()=>{box.s.close();store.close()})
 return box
}
const put=(dir,rel,text)=>{const f=join(dir,...rel.split('/'));mkdirSync(join(f,'..'),{recursive:true});writeFileSync(f,text);return f}
const names=(b,q,o)=>b.s.search('private',q,o).map(x=>x.name)
// Later scans see a file as changed by its time or size; tests set the time so they never depend on speed.
const touch=(f,s)=>utimesSync(f,new Date(1.8e12+s*1000),new Date(1.8e12+s*1000))

test('选文件夹：系统的、整个用户的、工作台自己的、别的软件的都有原因',t=>{
 const base=temp(t),home=join(base,'home'),data=join(home,'数据')
 for(const d of [data,join(home,'资料','合同'),join(home,'Client Files'),join(home,'WXChat Files','a'),join(home,'.ssh'),join(home,'Library','Application Support','X')])mkdirSync(d,{recursive:true})
 const why=(p,folders=[])=>folderProblem(p,{home,dataDir:data,folders}).why
 for(const [p,re] of [['',/完整位置/],['资料',/完整的位置/],[join(home,'没有'),/找不到/],['/',/整个磁盘/],[home,/整个用户文件夹/],[base,/工作台自己的数据/],[data,/工作台自己的数据/],['/usr',/系统/],['/Applications',/系统/],[join(home,'WXChat Files'),/别的软件/],[join(home,'Library','Application Support','X'),/别的软件/],[join(home,'.ssh'),/隐藏/]]){assert.match(why(p),re,p);assert.doesNotMatch(why(p),/聊天记录/)}
 assert.match(folderProblem(base,{home}).why,/所有人的用户文件夹/)
 assert.equal(why(join(home,'Client Files')),'','普通的英文文件夹名可以用')
 const ok=join(home,'资料');assert.deepEqual(folderProblem('"'+ok+'"',{home,dataDir:data}),{why:'',real:ok})
 assert.match(why(ok,[{path:ok,name:'资料'}]),/已经加过/);assert.match(why(join(ok,'合同'),[{path:ok,name:'资料'}]),/重叠/);assert.match(why(ok,[{path:join(ok,'合同'),name:'合同'}]),/重叠/)
})
test('列文件：只看认识的类型，隐藏的、临时的、快捷方式、太大的不看，不动文件夹里的任何东西',async t=>{
 const d=temp(t),out=temp(t)
 for(const r of ['a.txt','客户/合同.docx','客户/报价.XLSX','.隐藏.txt','~$合同.docx','.git/x.md','node_modules/y/readme.md','WXChat Files/z.txt','照片.jpg','备份.zip','空.txt','A.pages/preview.pdf','老合同.doc','客户/旧表.xls'])put(d,r,r==='空.txt'?'':'x')
 put(out,'外面.txt','x');symlinkSync(join(out,'外面.txt'),join(d,'链接.txt'));symlinkSync(out,join(d,'链接夹'))
 put(d,'大.pdf','');truncateSync(join(d,'大.pdf'),31*1024*1024);writeFileSync(join(d,'换\n行.txt'),'x')
 const before=readdirSync(d).length,r=await listFolder(d)
 assert.deepEqual(r.files.map(f=>f.rel).sort(),['a.txt','客户/合同.docx','客户/报价.XLSX'].sort());assert.equal(r.skipped,1);assert.equal(r.old,2,'旧格式的数出来，好告诉老板');assert.deepEqual(r.pictures.map(f=>f.rel),['照片.jpg']);assert.deepEqual(r.named.map(f=>f.rel).sort(),['大.pdf','客户/旧表.xls','老合同.doc'].sort(),'读不了的也记下名字');assert.equal(readdirSync(d).length,before)
 await assert.rejects(readListed(d,{rel:'链接夹/外面.txt',size:1,mtime:0}),e=>e.later===true)
 const f=r.files.find(x=>x.rel==='a.txt');assert.equal(String(await readListed(d,f)),'x')
 appendFileSync(join(d,'a.txt'),'更多');await assert.rejects(readListed(d,f),e=>e.later===true,'列完以后又变了的不读')
 const again=(await listFolder(d)).files.find(x=>x.rel==='a.txt');writeFileSync(join(d,'a.txt'),'y更多');touch(join(d,'a.txt'),5);await assert.rejects(readListed(d,again),e=>e.later===true,'大小一样、时间变了也不读')
})

test('读一个文件夹：各种文件都能搜到，改名、修改、删除都跟上，没变的不重读',async t=>{
 const read=[],b=setup(t,{readDocument:(n,x)=>{read.push(n);return plain(n,x)}})
 put(b.docs,'合同/银杏路房租合同.txt','甲方老银，每月租金 8000 元，押二付一。');put(b.docs,'说明.md','# 开店流程\n先开灯，再开空调。');put(b.docs,'客户.csv','姓名,电话\n蓝雀,000')
 const item=b.s.addFolder('private',{path:b.docs,name:'公司资料'})
 assert.equal(item.kind,'folder');assert.equal(item.busy,true);assert.equal(item.name,'公司资料');await b.s.idle()
 const [src]=b.s.list('private');assert.deepEqual([src.count,src.error,src.busy,src.where],[3,'',false,b.docs]);assert(src.at)
 const [hit]=b.s.search('private','租金');assert.equal(hit.name,'银杏路房租合同.txt');assert.equal(hit.path,'公司资料/合同/银杏路房租合同.txt');assert.match(hit.snippet,/每月租金 8000 元/)
 assert.deepEqual(names(b,'开空调'),['说明.md']);assert.deepEqual(b.s.search('demo','租金'),[],'另一个空间看不到');assert.equal(b.s.doc('demo',hit.id),null)
 read.length=0;await b.s.refresh('private',src.id);assert.deepEqual(read,[],'没变的不重读')
 const f=join(b.docs,'说明.md');writeFileSync(f,'# 关店流程\n先盘点，再关灯。');touch(f,1)
 renameSync(join(b.docs,'合同','银杏路房租合同.txt'),join(b.docs,'合同','老店房租合同.txt'));rmSync(join(b.docs,'客户.csv'))
 await b.s.refresh('private',src.id)
 assert.deepEqual(names(b,'开空调'),[]);assert.deepEqual(names(b,'先盘点'),['说明.md']);assert.deepEqual(names(b,'租金'),['老店房租合同.txt']);assert.deepEqual(names(b,'银杏路'),[]);assert.deepEqual(names(b,'蓝雀'),[]);assert.equal(b.s.list('private')[0].count,2)
 assert.deepEqual(read.sort(),['老店房租合同.txt','说明.md'].sort())
 await b.s.remove('private',src.id)
 assert.deepEqual(b.s.list('private'),[]);assert.deepEqual(names(b,'租金'),[]);assert.equal(b.store.db.prepare('SELECT COUNT(*) AS n FROM brain_doc_parts').get().n,0);assert(existsSync(join(b.docs,'说明.md')),'只是不再看，原文件不动')
})
test('Mac 存的拆开写法的中文、日文、韩文文件名，正常打字能搜到',async t=>{
 const b=setup(t),nfd='カフェ가격표 été.txt'.normalize('NFD');assert.notEqual(nfd,nfd.normalize('NFC'))
 writeFileSync(join(b.docs,nfd),'x');b.s.addFolder('private',{path:b.docs});await b.s.idle()
 for(const q of ['カフェ','가격표','été','ÉTÉ'])assert.deepEqual(names(b,q),['カフェ가격표 été.txt'],q)
 await b.s.refresh('private');assert.equal(b.s.list('private')[0].count,1)
})
test('排序：文件名对上的最前，其次原话，再次是沾边的；摘录围着命中的地方',async t=>{
 const b=setup(t),pad='今天的天气很好，大家正常上班。'.repeat(80)
 put(b.docs,'装修合同.txt','这里面是别的内容。');put(b.docs,'甲.txt',pad+'关于装修合同的付款方式：分三次付清。'+pad);put(b.docs,'乙.txt','合同另签。装修的事以后再说。');put(b.docs,'丙.txt','采购清单 INV-2026-001，税率 13%。应纳税');put(b.docs,'丁.txt',pad)
 b.s.addFolder('private',{path:b.docs});await b.s.idle()
 assert.deepEqual(names(b,'装修合同'),['装修合同.txt','甲.txt','乙.txt'])
 const hit=b.s.search('private','付款方式')[0];assert.equal(hit.name,'甲.txt');assert.match(hit.snippet,/^….*装修合同的付款方式：分三次付清.*…$/);assert(hit.snippet.length<220)
 assert(names(b,'上次装修合同的付款方式是怎么定的').slice(0,2).includes('甲.txt'),'整句问话也能找到')
 assert.equal(names(b,'我们的单子里写的税率是多少')[0],'丙.txt','少见的词比常见的词管用');assert.equal(names(b,'帮我看看装修合同里都写了什么')[0],'装修合同.txt')
 assert.deepEqual(names(b,'inv-2026'),['丙.txt']);assert.deepEqual(names(b,'ＩＮＶ'),['丙.txt'],'全角字母');assert.deepEqual(names(b,'税'),['丙.txt'],'一个字');assert.equal(names(b,'合同 分三次')[0],'甲.txt')
 for(const q of ['','   ','，。！','"','" OR *','NEAR(','租赁平方',null,undefined,'字'.repeat(5000)])assert(Array.isArray(b.s.search('private',q)),String(q).slice(0,9))
 assert.deepEqual(names(b,'租赁平方'),[]);assert.equal(b.s.search('private','装修合同',{limit:1}).length,1)
 const s=b.s.search('private','装修合同');assert(s[0].score>s[1].score&&s[1].score>s[2].score)
})
test('长文件分段读，摘录和分段对得上；表格带行',async t=>{
 const b=setup(t,{readDocument:(n,x)=>n.endsWith('.csv')?{kind:'table',text:'只有前几行',sheets:[{name:'一月',rows:[['客户','金额'],...Array.from({length:3000},(_,i)=>['客户'+i,i])]}]}:plain(n,x)})
 const long=Array.from({length:3000},(_,i)=>'第'+i+'行：普通内容而已').join('\n')+'\n最后写着暗号芝麻开门\n'
 put(b.docs,'长.txt',long);put(b.docs,'账.csv','x');put(b.docs,'巨.txt','字'.repeat(500000));b.s.addFolder('private',{path:b.docs});await b.s.idle()
 const [h]=b.s.search('private','芝麻开门'),d=b.s.doc('private',h.id,{part:h.part});assert(h.part>0);assert.match(d.text,/芝麻开门/)
 let all='';for(let i=0;i<d.parts;i++)all+=b.s.doc('private',h.id,{part:i}).text;assert.equal(all,long);assert.equal(b.s.doc('private',h.id,{part:999}).text,'');assert.equal(b.s.doc('private',h.id).part,0)
 const [c]=b.s.search('private','客户2999');assert.equal(c.name,'账.csv','表格按全部行来搜');assert.equal(b.s.doc('private',c.id).sheets[0].rows.length,3001)
 const g=b.s.doc('private',b.s.search('private','巨')[0].id);assert.equal(g.chars,400000);assert.match(g.note,/只读了前面/)
 assert.equal(b.s.doc('private','没有'),null)
})
test('真的 Word、Excel 和坏文件：在另一个线程里读，坏的说明原因，不拖累别的',async t=>{
 const b=setup(t,{readDocument:null})
 writeFileSync(join(b.docs,'会议纪要.docx'),writeDocx({title:'会议纪要',markdown:'# 决定\n\n下月起**周一**盘点。',firm:'样例公司'}))
 writeFileSync(join(b.docs,'报价.xlsx'),writeXlsx({sheets:[{name:'报价',columns:[{name:'品名',type:'text'},{name:'单价',type:'money'}],rows:[['岩板',320.5],['吊灯',99]]}]}))
 writeFileSync(join(b.docs,'坏的.docx'),Buffer.from('PK\u0003\u0004这不是压缩包'));put(b.docs,'笔记.txt','吊灯换成暖光')
 b.s.addFolder('private',{path:b.docs});await b.s.idle()
 const [src]=b.s.list('private');assert.equal(src.count,4);assert.equal(src.error,'');assert.match(src.note,/1 份文件没读出来/)
 assert.equal(names(b,'盘点')[0],'会议纪要.docx');assert.deepEqual(names(b,'吊灯').sort(),['报价.xlsx','笔记.txt'].sort())
 const bad=b.s.search('private','坏的')[0];assert.match(bad.snippet,/^[\u4e00-\u9fff]/)
 const x=b.s.doc('private',b.s.search('private','岩板')[0].id);assert(x.sheets[0].rows.some(r=>r.includes(320.5)),JSON.stringify(x.sheets))
})

test('读的时候文件在变、信息源被移除、同时再点一次：都不留半截',async t=>{
 let hook=()=>{};const b=setup(t,{readDocument:(n,x)=>{hook(n);return plain(n,x)}})
 put(b.docs,'1小.txt','小');const second=put(b.docs,'2大.txt','原来的内容'.repeat(5))
 hook=n=>{if(n==='1小.txt')writeFileSync(second,'改过的新内容'.repeat(9))}
 const src=b.s.addFolder('private',{path:b.docs});await b.s.idle();hook=()=>{}
 assert.deepEqual(names(b,'原来'),[]);assert.equal(b.s.list('private')[0].count,1)
 b.time+=61000;await b.s.tick();assert.deepEqual(names(b,'新内容'),['2大.txt'],'正在变的文件一分钟后就再看')
 for(let i=0;i<30;i++)put(b.docs,'多'+i+'.txt','内容'+i)
 let n=0;hook=()=>{if(++n===5)void b.s.remove('private',src.id)}
 const a=b.s.refresh('private',src.id),c=b.s.refresh('private',src.id);await Promise.all([a,c]);await b.s.idle()
 assert(n<30);assert.equal(b.store.db.prepare('SELECT COUNT(*) AS n FROM brain_docs').get().n,0);assert.equal(b.store.db.prepare('SELECT COUNT(*) AS n FROM brain_doc_parts').get().n,0);assert.deepEqual(names(b,'内容'),[])
})
test('文件夹不见了或打不开：说原因，之前读过的还能搜到；回来以后接着用',async t=>{
 const b=setup(t);put(b.docs,'资料/价目表.txt','岩板 320');const locked=join(b.docs,'财务');put(b.docs,'财务/工资.txt','保密内容')
 const src=b.s.addFolder('private',{path:b.docs});await b.s.idle();assert.equal(b.s.list('private')[0].count,2)
 if(process.platform!=='win32'&&process.getuid?.()!==0){chmodSync(locked,0);await b.s.refresh('private');chmodSync(locked,0o700);assert.deepEqual(names(b,'保密内容'),['工资.txt'],'看不了的地方不当成删除');assert.match(b.s.list('private')[0].note,/跳过/)}
 renameSync(b.docs,b.docs+'-x');await b.s.refresh('private',src.id);assert.match(b.s.list('private')[0].error,/不见了/);assert.deepEqual(names(b,'岩板'),['价目表.txt'])
 symlinkSync(b.docs+'-x',b.docs);await b.s.refresh('private',src.id);assert.match(b.s.list('private')[0].error,/不是原来/);rmSync(b.docs)
 renameSync(b.docs+'-x',b.docs);await b.s.refresh('private',src.id);assert.equal(b.s.list('private')[0].error,'')
 // A folder above it swapped for a link to somewhere else.
 const top=temp(t),other=temp(t);put(top,'甲/资料/a.txt','甲的内容');put(other,'资料/b.txt','别处的内容')
 const two=b.s.addFolder('private',{path:join(top,'甲','资料')});await b.s.idle();renameSync(join(top,'甲'),join(top,'乙'));symlinkSync(other,join(top,'甲'));await b.s.refresh('private',two.id)
 assert.match(b.s.list('private')[1].error,/不是原来/);assert(!names(b,'别处的内容').includes('b.txt'))
})
test('很长的路径和很多文件：不出错，页面一直有回应',async t=>{
 const b=setup(t);let deep=b.docs
 for(let i=0;i<20;i++){deep=join(deep,'很长的文件夹名字'.repeat(4)+i);try{mkdirSync(deep);writeFileSync(join(deep,'深.txt'),'第'+i+'层')}catch{break}}
 for(let i=0;i<400;i++)put(b.docs,'批/'+i+'.txt','内容'+i+' '+'一段普通的文字。'.repeat(100))
 put(b.docs,'大.txt','很长的一份资料，'.repeat(50000))
 let worst=0,last=performance.now(),on=true;const beat=()=>{const n=performance.now();worst=Math.max(worst,n-last);last=n;if(on)setImmediate(beat)};setImmediate(beat)
 b.s.addFolder('private',{path:b.docs});await b.s.idle();on=false
 assert(b.s.list('private')[0].count>400);assert.equal(b.s.list('private')[0].error,'');assert.equal(names(b,'内容399')[0],'399.txt')
 t.diagnostic('最长一次占用 '+Math.round(worst)+' 毫秒');assert(worst<400,'最长一次占用 '+Math.round(worst)+' 毫秒')
})
test('恢复备份、索引文件损坏或丢失：搜索自己修好',async t=>{
 const b=setup(t);put(b.docs,'a.txt','芝麻开门');const src=b.s.addFolder('private',{path:b.docs});await b.s.idle()
 const backups=createBackups({store:b.store}),kept=await backups.create('manual')
 put(b.docs,'b.txt','西瓜开门');await b.s.refresh('private',src.id);assert.equal(names(b,'开门').length,2)
 await backups.restore(kept.name);assert.deepEqual(names(b,'开门'),['a.txt'],'恢复后马上对得上');await b.s.idle()
 b.s.close();writeFileSync(join(b.folder,'brain-index.sqlite'),'坏掉的文件'.repeat(1000));for(const x of ['-wal','-shm'])rmSync(join(b.folder,'brain-index.sqlite'+x),{force:true})
 b.s=b.make();names(b,'开门');await b.s.idle();assert.deepEqual(names(b,'开门'),['a.txt'])
})

// ---------- calendars ----------
const vevent=(uid,title,start,more='')=>'BEGIN:VEVENT\r\nUID:'+uid+'\r\nSUMMARY:'+title+'\r\nDTSTART;TZID=Asia/Shanghai:'+start+'\r\n'+more+'END:VEVENT\r\n'
const vcal=(...e)=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:门店日历\r\n'+e.join('')+'END:VCALENDAR\r\n'
const zone=t=>{const old=process.env.TZ;process.env.TZ='Asia/Shanghai';t.after(()=>{if(old===undefined)delete process.env.TZ;else process.env.TZ=old})}
const LINK='https://calendar.example.com/ical/secret-token-123/basic.ics',PUBLIC=async()=>[{address:'93.184.216.34',family:4}]
const events=b=>b.store.get('private',day).company.events
const shown=b=>Company.agenda(b.store.get('private',day),'2026-12-01','2027-06-30',day).flatMap(d=>d.items.filter(x=>x.kind==='event').map(x=>d.date+' '+x.start+' '+x.title))

test('地址：内网、本机、带密码的都拒绝，公网的才行',()=>{
 for(const ip of ['127.0.0.1','10.1.2.3','172.16.0.1','172.31.255.255','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','224.0.0.1','255.255.255.255','198.18.0.5','::1','::','fe80::1','fe80::1%en0','fc00::1','fd12::1','::ffff:10.0.0.1','::ffff:127.0.0.1','64:ff9b::a00:1','2002:a00:1::','2001:db8::1','ff02::1','','x','1.2.3',null])assert.equal(publicAddress(ip),false,String(ip))
 for(const ip of ['93.184.216.34','172.32.0.1','100.128.0.1','2606:4700::1111','64:ff9b::5db8:d822','::ffff:93.184.216.34'])assert.equal(publicAddress(ip),true,ip)
 assert.equal(publicAddress('198.18.0.5',{named:true}),true,'电脑上的网络代理常用这一段代答域名')
 for(const [u,re] of [['',/贴进来/],['随便写的',/不像日历链接/],['http://a.example.com/x.ics',/https/],['file:///etc/passwd',/https/],['ftp://a.example.com/',/https/],['https://user:pw@a.example.com/x',/密码/],['https://user@a.example.com/x',/密码/],['https://localhost/x',/内网/],['https://localhost./x',/内网/],['https://nas/x',/内网/],['https://nas.local/x',/内网/],['https://127.0.0.1/x',/内网/],['https://2130706433/x',/内网/],['https://0x7f.1/x',/内网/],['https://[::1]/x',/内网/],['https://[::ffff:192.168.0.1]/x',/内网/],['https://a.example.com/'+'x'.repeat(3000),/太长/]])assert.throws(()=>calendarUrl(u),e=>re.test(e.message)&&e.status===400,u)
 assert.equal(calendarUrl(' webcal://p01.example.com/published/2/abc#x ').href,'https://p01.example.com/published/2/abc');assert.equal(calendarUrl('WEBCALS://a.example.com/x').protocol,'https:')
})
test('读取：域名查到内网就停，转过去的每一站都重新检查，说明里不带链接',async()=>{
 const seen=[],go=(o={},url=LINK)=>fetchCalendar(url,{lookup:PUBLIC,fetcher:async(u,x)=>{seen.push([u.href,x.addresses[0].address]);return {status:200,headers:{},body:Buffer.from('ok')}},...o})
 assert.equal(String(await go()),'ok');assert.deepEqual(seen,[[LINK,'93.184.216.34']],'连的就是检查过的那个地址')
 const no=async(o,re,url)=>{const e=await go(o,url).then(()=>null,x=>x);assert(e,'应该拒绝');assert.match(e.message,re);assert.match(e.message,/^[\u4e00-\u9fff]/);assert.doesNotMatch(e.message,/secret|example|10\.0/)}
 for(const a of [[{address:'10.0.0.8',family:4}],[{address:'93.184.216.34',family:4},{address:'127.0.0.1',family:4}],{address:'::1',family:6},'192.168.0.2'])await no({lookup:async()=>a},/内网/)
 await no({lookup:async()=>[]},/找不到/);await no({lookup:async()=>{throw Object.assign(Error('getaddrinfo ENOTFOUND calendar.example.com'),{code:'ENOTFOUND'})}},/找不到这个网址/)
 const to=(location,status=302)=>async()=>({status,headers:{location},body:Buffer.alloc(0)})
 for(const l of ['http://calendar.example.com/x','https://127.0.0.1/x','https://u:p@calendar.example.com/','file:///etc/passwd'])await no({fetcher:to(l)},/不能读的地方/)
 await no({fetcher:to(LINK)},/转来转去/);await no({fetcher:to('')},/转来转去/)
 let hop=0;await no({lookup:async()=>hop++?[{address:'10.0.0.1',family:4}]:PUBLIC(),fetcher:to('https://other.example.com/')},/内网/)
 const hops=[];assert.equal(String(await go({fetcher:async u=>{hops.push(u.href);return hops.length===1?{status:301,headers:new Headers({location:'/new.ics'})}:{status:200,headers:{'content-encoding':'gzip'},body:gzipSync('压缩的')}}})),'压缩的');assert.equal(hops[1],'https://calendar.example.com/new.ics')
 for(const [s,re] of [[401,/过期/],[403,/过期/],[404,/失效/],[500,/打不开/]])await no({fetcher:async()=>({status:s,headers:{},body:Buffer.alloc(0)})},re)
 await no({fetcher:async()=>({status:200,headers:{'content-encoding':'gzip'},body:gzipSync(Buffer.alloc(MAX_ICS+10))})},/5 MB/);await no({fetcher:async()=>({status:200,headers:{},body:Buffer.alloc(MAX_ICS+1)})},/5 MB/)
 await no({fetcher:()=>new Promise(()=>{}),wait:30},/太久/);await no({lookup:()=>new Promise(()=>{}),wait:30},/太久/)
 await no({fetcher:async()=>{throw Object.assign(Error('self signed '+LINK),{code:'DEPTH_ZERO_SELF_SIGNED_CERT'})}},/证书/)
})
test('真的连接：只连给定的地址，名字放在 Host 里，收到太多就断',async t=>{
 const got=[],srv=createServer((q,r)=>{got.push([q.headers.host,q.url,q.headers['user-agent']]);if(q.url==='/big'){const x=Buffer.alloc(1e6);let n=0;const go=()=>{while(n++<20)if(!r.write(x))return r.once('drain',go);r.end()};r.on('error',()=>{});go()}else r.end('你好')})
 await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));t.after(()=>{srv.closeAllConnections();srv.close()})
 const port=srv.address().port,request=(o,cb)=>http.request({...o,port},cb),addresses=[{address:'127.0.0.1',family:4}]
 const r=await download(new URL('https://cal.example.com/a?b=1'),{addresses,request});assert.equal(String(r.body),'你好');assert.deepEqual(got[0].slice(0,2),['cal.example.com','/a?b=1']);assert.doesNotMatch(got[0][2],/node|workbench/i)
 await assert.rejects(download(new URL('https://cal.example.com/big'),{addresses,request}),/5 MB/)
 const dead=createServer();await new Promise(ok=>dead.listen(0,'127.0.0.1',ok));const p2=dead.address().port;await new Promise(ok=>dead.close(ok))
 let k=0;assert.equal(String((await download(new URL('https://cal.example.com/'),{addresses:[...addresses,...addresses],request:(o,cb)=>http.request({...o,port:k++?port:p2},cb)})).body),'你好','第一个地址连不上换第二个')
})

test('订阅日历：进日程、更新、对方删掉的不再出现，老板自己记的不动，链接不外露',async t=>{
 zone(t);let text=vcal(vevent('a','谈房租','20261228T100000'),vevent('b','店长例会','20261207T093000','RRULE:FREQ=WEEKLY\r\n'),vevent('c','供应商来访','20270105T140000'))
 const b=setup(t,{lookup:PUBLIC,fetcher:async()=>({status:200,headers:{},body:Buffer.from(text)})})
 b.store.apply('private',{type:'c-event',title:'老板自己的事',on:'2026-12-29',start:'09:00'},{on:day})
 const item=await b.s.addCalendar('private',{url:LINK.replace('https','webcal')})
 assert.deepEqual([item.kind,item.name,item.where,item.count,item.error],['calendar','门店日历','calendar.example.com',3,''])
 assert.doesNotMatch(JSON.stringify(b.s.list('private'))+JSON.stringify(b.store.journal('private'))+b.logs.join('')+JSON.stringify(b.store.db.prepare('SELECT * FROM brain_sources').all()),/secret-token/)
 if(process.platform!=='win32')assert.equal(statSync(join(b.folder,'brain-calendars.json')).mode&0o777,0o600)
 assert.equal(events(b).filter(e=>e.source==='cal:'+item.id).length,3);assert(shown(b).includes('2026-12-28 10:00 谈房租'));assert.equal(b.store.journal('private')[0].actor,'agent:信息源')
 await assert.rejects(b.s.addCalendar('private',{url:LINK}),/已经接进来/)
 const rev=b.store.rev('private');b.time+=31*60000;await b.s.tick();assert.equal(b.store.rev('private'),rev,'没有变化就不留记录')
 // Over there: one moved, one removed, one new.
 text=vcal(vevent('a','谈房租（改期）','20261230T150000'),vevent('b','店长例会','20261207T093000','RRULE:FREQ=WEEKLY\r\n'),vevent('d','年会','20270120T180000'))
 const steps=b.store.rev('private');b.time+=31*60000;await b.s.tick();assert.equal(b.store.rev('private'),steps+1,'改的、加的、拿掉的是一步，撤回一次就够')
 assert.equal(events(b).filter(e=>e.source==='cal:'+item.id).length,3,'拿掉的是真的不在了，不是藏起来')
 let s=shown(b);assert(s.includes('2026-12-30 15:00 谈房租（改期）')&&s.includes('2027-01-20 18:00 年会')&&s.includes('2026-12-29 09:00 老板自己的事'));assert(!s.some(x=>/供应商|28 10:00/.test(x)))
 // It comes back over there.
 text=vcal(vevent('a','谈房租（改期）','20261230T150000'),vevent('c','供应商来访','20270106T140000'));await b.s.refresh('private',item.id)
 s=shown(b);assert(s.includes('2027-01-06 14:00 供应商来访'));assert(!s.some(x=>/例会|年会/.test(x)))
 b.store.apply('private',{type:'c-event-status',id:events(b).find(e=>e.uid==='c').id,status:'cancelled'},{on:day})
 await b.s.remove('private',item.id);assert.deepEqual(events(b).map(e=>e.title),['老板自己的事'],'在这边取消过的也一起拿掉');assert.deepEqual(shown(b),['2026-12-29 09:00 老板自己的事']);assert.doesNotMatch(readFileSync(join(b.folder,'brain-calendars.json'),'utf8'),/secret/)
})
test('老板在这边改过的留着；撤回的导入不会自己回来；过去的日程留作记录',async t=>{
 zone(t);const W='RRULE:FREQ=WEEKLY\r\n';let text=vcal(vevent('b','例会','20261207T093000',W),vevent('c','来访','20270105T140000'))
 const b=setup(t,{lookup:PUBLIC,fetcher:async()=>({status:200,headers:{},body:Buffer.from(text)})}),{id}=await b.s.addCalendar('private',{url:LINK,name:'店里'}),of=u=>events(b).find(e=>e.uid===u)
 b.store.apply('private',{type:'c-event-status',id:of('b').id,status:'cancelled',on:'2026-12-28'},{on:day});b.store.apply('private',{type:'c-event',id:of('c').id,note:'带样品'},{on:day})
 text=vcal(vevent('b','例会（线上）','20261207T093000',W+'EXDATE;TZID=Asia/Shanghai:20270104T093000\r\n'),vevent('c','来访','20270105T140000'));await b.s.refresh('private',id)
 assert.deepEqual(of('b').skips,['2026-12-28','2027-01-04'],'两边取消的都算');assert.equal(of('b').title,'例会（线上）');assert.equal(of('c').note,'带样品')
 // Undo of an import: the automatic round leaves it alone, 「更新」 brings it back.
 text=vcal(vevent('b','例会（线上）','20261207T093000',W+'EXDATE;TZID=Asia/Shanghai:20270104T093000\r\n'),vevent('c','来访','20270105T140000'),vevent('z','加的','20270110T100000'));b.time+=31*60000;await b.s.tick()
 b.store.apply('private',{type:'undo',key:b.store.get('private',day).changes[0].id},{on:day});assert.equal(of('z'),undefined)
 b.time+=31*60000;await b.s.tick();assert.equal(of('z'),undefined);await b.s.refresh('private',id);assert.equal(of('z')?.title,'加的')
 // Two months on, the old visit is outside the range that is read: it stays as a record.
 b.time=new Date(2027,2,10,10).getTime();text=vcal(vevent('b','例会（线上）','20261207T093000',W));await b.s.refresh('private',id)
 assert.equal(of('c').status,'','过去的留着')
})
test('对方出错时什么都不删：登录页、半截文件、断网；以后自己恢复',async t=>{
 zone(t);const good=vcal(vevent('a','谈房租','20261228T100000'));let r={status:200,headers:{},body:Buffer.from(good)}
 const b=setup(t,{lookup:PUBLIC,fetcher:async()=>{if(r instanceof Error)throw r;return r}}),{id}=await b.s.addCalendar('private',{url:LINK})
 for(const [v,re] of [[{status:200,headers:{},body:Buffer.from('<html>请登录</html>')},/不是日历/],[{status:200,headers:{},body:Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')},/没有收完整/],[{status:503,headers:{},body:Buffer.alloc(0)},/打不开/],[Error('socket hang up '+LINK),/连不上/]]){
  r=v;await assert.rejects(b.s.refresh('private',id),re);assert.match(b.s.list('private')[0].error,re);assert.equal(shown(b).length,1);assert.doesNotMatch(b.logs.join(''),/secret/)
 }
 r={status:200,headers:{},body:Buffer.from(vcal())};await b.s.refresh('private',id);assert.equal(b.s.list('private')[0].error,'');assert.equal(shown(b).length,0,'真的清空了才清空')
 rmSync(join(b.folder,'brain-calendars.json'));await assert.rejects(b.s.refresh('private',id),/重新贴一次/)
 for(const [v,re] of [[{status:200,headers:{},body:Buffer.from('<html>')},/不是日历/],[{status:404,headers:{},body:Buffer.alloc(0)},/失效/]]){r=v;await assert.rejects(b.s.addCalendar('private',{url:'https://b.example.com/x'}),e=>re.test(e.message)&&e.status===400)}
 assert.equal(b.s.list('private').length,1,'加不成的不留下')
})
test('导入日历文件：同名再导入是更新；坏文件不留痕；很大的日历在另一个线程里读并且只留最近的',async t=>{
 zone(t);const b=setup(t)
 const {items}=await b.s.http('private',{op:'add-calendar',text:vcal(vevent('a','旧安排','20261228T100000'),vevent('b','不变','20261229T100000')),name:'排班'})
 assert.deepEqual([items[0].kind,items[0].name,items[0].count],['file','排班',2])
 await b.s.addCalendar('private',{text:vcal(vevent('b','不变','20261229T100000'),vevent('c','新安排','20261230T100000')),name:'排班'})
 assert.equal(b.s.list('private').length,1);assert.deepEqual(shown(b).map(x=>x.slice(17)),['不变','新安排'])
 for(const [text,re] of [['x',/不是日历/],[vcal(),/没有最近/],['x'.repeat(MAX_ICS+1),/5 MB/]])await assert.rejects(b.s.addCalendar('private',{text,name:'坏'}),e=>re.test(e.message)&&e.status===400)
 await assert.rejects(b.s.addCalendar('private',{}),/贴进来/);assert.equal(b.s.list('private').length,1)
 const many=vcal(...Array.from({length:2500},(_,i)=>vevent('m'+i,'安排'+i,'2027'+String(1+i%6).padStart(2,'0')+String(1+i%28).padStart(2,'0')+'T'+String(8+i%12).padStart(2,'0')+'0000','DESCRIPTION:'+'说明'.repeat(20)+'\r\n')))
 const big=await b.s.addCalendar('private',{text:many,name:'大日历'});assert.equal(big.count,1000);assert.match(big.note,/2500 条里只登记了离今天最近的 1000 条/);assert(events(b).length<2000)
 await b.s.remove('private',big.id);assert.deepEqual(shown(b).map(x=>x.slice(17)),['不变','新安排'])
})
test('接口：操作齐全，错误是人话，删除只删自己的空间',async t=>{
 const b=setup(t);put(b.docs,'a.txt','芝麻');const {items}=await b.s.http('private',{op:'add-folder',path:b.docs,name:'资料'});assert.equal(items.length,1);await b.s.idle()
 assert.equal((await b.s.http('private',{op:'refresh'})).items[0].count,1);assert.deepEqual((await b.s.http('demo')).items,[])
 await assert.rejects(b.s.http('demo',{op:'remove',id:items[0].id}),e=>e.status===404);await assert.rejects(b.s.http('private',{op:'x'}),/不支持/);await assert.rejects(b.s.http('private',{op:'add-folder',path:b.docs}),/已经加过/);await assert.rejects(b.s.http('private',{op:'add-folder'}),/完整位置/)
 assert.deepEqual((await b.s.http('private',{op:'remove',id:items[0].id})).items,[])
 assert.equal(fold('ＡbC　İ').length,5);assert.deepEqual(prepare(null),{kind:'text',chars:0,note:'',parts:[],sheets:null})
})
// ---------- pictures, scans, names ----------
// A reader that answers at once: what it "sees" stands in the bytes of the file.
const looker=(o={})=>{const e={seen:[],can:()=>true,close(){},async fill(d,b){const t=b.toString('utf8');e.seen.push(t);if(o.bad?.())return {...d,note:o.bad()};return d.kind==='image'?{...d,text:t.replace(/^图：/,''),note:t==='图：'?'这张图（8×8）上没有读到字，像是现场照片或效果图':'图片（8×8），像是报价单'}:{kind:'pdf',text:d.texts.map((x,i)=>x||'第'+(i+1)+'页扫描出来的字').join('\n'),note:'第 2 页是扫描的'}},...o.more};return e}
test('文件夹里的照片和扫描件：先按名字找得到，字认出来以后按内容也搜得到；没变的不再认',async t=>{
 const eyes=looker(),b=setup(t,{eyes,readDocument:(n,x)=>/\.pdf$/.test(n)?{kind:'pdf',text:'甲方：南木',scans:[2],texts:['甲方：南木',''],note:'第 2 页是图片'}:plain(n,x)})
 put(b.docs,'报价/岩板报价.jpg','图：岩板 每平方 320 元');put(b.docs,'现场/IMG_01.PNG','图：');put(b.docs,'合同扫描.pdf','x');put(b.docs,'说明.txt','普通文字')
 const src=b.s.addFolder('private',{path:b.docs});await b.s.idle()
 const [hit]=b.s.search('private','岩板 320');assert.equal(hit.name,'岩板报价.jpg');assert.match(hit.snippet,/每平方 320 元/)
 assert.deepEqual(names(b,'扫描出来'),['合同扫描.pdf']);assert.deepEqual(names(b,'南木'),['合同扫描.pdf'],'原来就有字的那几页还在')
 const [img]=b.s.search('private','IMG_01');assert.match(img.snippet,/没有读到字/);assert.equal(b.s.doc('private',img.id).note,'这张图（8×8）上没有读到字，像是现场照片或效果图')
 assert.equal(b.s.list('private')[0].count,4);assert.equal(b.s.list('private')[0].note,undefined)
 const n=eyes.seen.length;await b.s.refresh('private',src.id);await b.s.idle();assert.equal(eyes.seen.length,n,'没变的不重认')
 const f=join(b.docs,'报价','岩板报价.jpg');writeFileSync(f,'图：岩板 每平方 280 元');touch(f,3);await b.s.refresh('private',src.id);await b.s.idle();assert.deepEqual(names(b,'280'),['岩板报价.jpg']);assert.deepEqual(names(b,'320'),[])
 rmSync(f);await b.s.refresh('private',src.id);await b.s.idle();assert.deepEqual(names(b,'岩板报价'),[])
})
test('照片还没轮到认，先问到它就先认它；新文件和别的日历不用等照片认完',async t=>{
 let open;const gate=new Promise(r=>open=r),eyes=looker(),slow=eyes.fill;eyes.fill=async(d,b)=>{if(!String(b).includes('要的'))await gate;return slow(d,b)}
 const b=setup(t,{eyes});for(let i=0;i<5;i++)touch(put(b.docs,'新'+i+'.jpg','图：别的'+i),i);const f=put(b.docs,'旧的报价.jpg','图：要的那张 岩板 320 元');touch(f,-900)
 b.s.addFolder('private',{path:b.docs});while(b.s.list('private')[0].busy)await new Promise(r=>setTimeout(r,2))
 assert.match(b.s.list('private')[0].note,/^还有 6 张图片或扫描件上的字在认/)
 const [hit]=b.s.search('private','旧的报价');assert.match(hit.snippet,/还在认/);assert.match((await b.s.doc('private',hit.id)).text,/岩板 320 元/);assert.match(b.s.doc('private',hit.id).text,/岩板 320 元/)
 put(b.docs,'刚写的.txt','马上就能搜到');await b.s.refresh('private');assert.deepEqual(names(b,'马上就能'),['刚写的.txt'])
 open();await b.s.idle();assert.deepEqual(names(b,'别的4'),['新4.jpg']);assert.equal(b.s.list('private')[0].note,undefined)
})
test('图认不出来：说原因，不一直重试；点「更新」再试一次；没有识字功能的电脑照样按名字找',async t=>{
 let bad='这次没有读出图上的字，再试一次，或者把要用的内容说一下';const eyes=looker({bad:()=>bad}),b=setup(t,{eyes});for(let i=0;i<9;i++)put(b.docs,'图'+i+'.jpg','图：内容'+i)
 const src=b.s.addFolder('private',{path:b.docs});await b.s.idle();assert.equal(eyes.seen.length,5,'一连五张都不行就先停');assert.match(b.s.list('private')[0].note,/^4 张图片或扫描件上的字没有认/)
 await b.s.tick();await b.s.idle();assert.equal(eyes.seen.length,5);bad='';await b.s.refresh('private',src.id);await b.s.idle();for(let i=0;i<9;i++)assert.equal(names(b,'内容'+i)[0],'图'+i+'.jpg');assert.equal(b.s.list('private')[0].note,undefined)
 const c=setup(t,{eyes:{can:()=>false,close(){},fill:async d=>d}});put(c.docs,'门头.jpg','x');c.s.addFolder('private',{path:c.docs});await c.s.idle();assert.match(c.s.search('private','门头')[0].snippet,/只能按文件名找/);assert.equal(c.s.list('private')[0].note,undefined)
})
test('读不了的旧格式、太大的文件也按名字找得到，并说明怎么办；幻灯片和带宏的表格照读',async t=>{
 const b=setup(t);put(b.docs,'老合同.doc','x');put(b.docs,'图册.pdf','');truncateSync(join(b.docs,'图册.pdf'),31*1024*1024);put(b.docs,'云栖方案.pptx','第一页 云栖苑 软装');put(b.docs,'进销存.xlsm','岩板 12 件')
 b.s.addFolder('private',{path:b.docs});await b.s.idle()
 assert.match(b.s.search('private','老合同')[0].snippet,/另存为 docx/);assert.match(b.s.search('private','图册')[0].snippet,/超过 30 MB/);assert.deepEqual(names(b,'软装'),['云栖方案.pptx']);assert.deepEqual(names(b,'岩板'),['进销存.xlsm'])
 assert.match(b.s.list('private')[0].note,/1 份是旧格式.*1 份超过 30 MB/)
})
test('正在读一个大文件夹时加日历，日历马上就好，不排在文件夹后面',async t=>{
 let open;const gate=new Promise(r=>open=r),b=setup(t,{lookup:PUBLIC,readDocument:async(n,x)=>{await gate;return plain(n,x)},fetcher:async()=>({status:200,headers:{},body:Buffer.from(vcal(vevent('a','盘点','20261228T090000')))})})
 put(b.docs,'a.txt','x');b.s.addFolder('private',{path:b.docs})
 const cal=await Promise.race([b.s.addCalendar('private',{url:LINK}),new Promise(r=>setTimeout(r,2000,null))]);open();assert.ok(cal,'日历等在文件夹后面了');assert.equal(cal.count,1);await b.s.idle()
})
test('同时读两个文件：各是各的内容，不会串；前一个坏了不影响后一个',async t=>{
 const h=createHelper();t.after(()=>h.stop())
 const job=(name,text)=>h.run({kind:'read',name,bytes:new Uint8Array(Buffer.from(text))},20000),r=await Promise.allSettled([job('甲.txt','甲方'.repeat(100000)),job('坏.docx','PK\u0003\u0004坏的'),job('乙.txt','乙方')])
 assert.equal(r[0].value.text.length,200000);assert.equal(r[1].status,'rejected');assert.equal(r[2].value.text,'乙方')
 h.rest();assert.equal((await job('丙.txt','丙方')).text,'丙方')
})
test('苹果电脑上 iCloud 云盘、OneDrive 里的文件夹可以选；别的软件存数据的位置还是不行',t=>{
 const home=temp(t),dir=(...x)=>{const d=join(home,'Library',...x);mkdirSync(d,{recursive:true});return d}
 for(const x of [['Mobile Documents','com~apple~CloudDocs','公司资料'],['CloudStorage','OneDrive-个人','合同'],['CloudStorage','Dropbox','报价']])assert.equal(folderProblem(dir(...x),{home}).why,'',x.join('/'))
 for(const x of [['Mail','V10'],['CloudStorage'],['Mobile Documents'],['Containers','x','Data'],['Mobile Documents','com~apple~CloudDocs','WXChat Files']])assert.match(folderProblem(dir(...x),{home}).why,/别的软件|别的程序/,x.join('/'))
})
