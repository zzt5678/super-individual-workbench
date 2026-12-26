// Platform leftovers, pure parts: state deltas, snapshot compaction, page script policy and manifest,
// upload rules, picture budget for AI, command-line model names, Node path for connection instructions,
// pictures an assistant may see, firm card for the staff page. Table-driven, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Delta} from '../src/delta.mjs'
import {compactState,COMPACT} from '../src/store.mjs'
import {manifest,scriptHashes,pageCSP,inlineScripts,sha256Source,hexRGB} from '../src/pwa.mjs'
import {UPLOAD,uploadProblem,allowedName,sniffImage,signatureOk,extOf} from '../src/attachments.mjs'
import {pictureBudget,cliModelOk,seesImages,replyPictures} from '../src/ai.mjs'
import {cliArgs} from '../src/transport.mjs'
import {pickNode,setupURL,visiblePictures,pictureAllowed,runTool} from '../src/gateway.mjs'
import {firmCard,attachments} from '../src/receipt-host.mjs'
import {brandInput} from '../src/server.mjs'
import {Dispatch} from '../src/dispatch.mjs'
import {demoData,change} from '../src/domain.mjs'

const d='2026-12-20'
const MB=1024*1024
const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3,4])
const jpg=Buffer.from([0xff,0xd8,0xff,0xe0,0,0x10,0x4a,0x46,0x49,0x46,0,1])

test('增量：只带变了的部分，套回去和整份一模一样',()=>{
 const base={rev:3,a:{x:1,y:[1,2]},list:[{id:'a',v:1},{id:'b',v:2},{id:'c',v:3}],gone:true,text:'旧'}
 const cases=[
  ['不变',base,undefined],
  ['改一个字段',{...base,rev:4},{o:{rev:{$:4}}}],
  ['删字段',(({gone,...r})=>r)(base),{o:{},x:['gone']}],
  ['嵌套对象',{...base,a:{x:2,y:[1,2]}},{o:{a:{o:{x:{$:2}}}}}],
  ['列表前面加一条',{...base,list:[{id:'n',v:0},...base.list]},null],
  ['列表改一条删一条',{...base,list:[{id:'a',v:1},{id:'b',v:9}]},null],
  ['列表换顺序就整段替换',{...base,list:[...base.list].reverse()},null],
  ['数组换成字符串',{...base,a:{x:1,y:'x'}},null],
  ['__proto__ 键不会污染原型',JSON.parse('{"rev":3,"__proto__":{"polluted":1}}'),null]
 ]
 for(const [name,next,want] of cases){
  const delta=Delta.diff(base,next)
  if(want!==null)assert.deepEqual(delta,want,name)
  const back=Delta.patch(base,delta)
  assert.equal(JSON.stringify(back),JSON.stringify(next),name)
  assert.equal({}.polluted,undefined,name)
 }
 const big={rev:1,tasks:Array.from({length:500},(_,i)=>({id:'t'+i,title:'事'+i,logs:[]}))}
 const one={...big,rev:2,tasks:big.tasks.map((t,i)=>i===7?{...t,title:'改过'}:t)}
 const delta=Delta.diff(big,one)
 assert(JSON.stringify(delta).length<JSON.stringify(one).length/20,'改一条只发一条')
 assert.deepEqual(Delta.patch(big,delta),one)
 for(const bad of [null,'x',{q:1},{a:{}}])assert.throws(()=>Delta.patch({list:{}},bad),/无法识别的增量/)
})

test('增量：真实命令前后的状态也能还原',()=>{
 let s=demoData(d)
 const commands=[{type:'staff',name:'新同事',role:'助理'},{type:'o-entry',body:'橙鹿后天发软装清单'},{type:'note',project:s.projects[0].id,source:'现场',body:'窗台要加宽'}]
 for(const [i,c] of commands.entries()){
  const next=change(s,c,d,'id'+i)
  const delta=Delta.diff(s,next)
  assert.deepEqual(Delta.patch(s,delta),next,c.type)
  assert(JSON.stringify(delta).length<JSON.stringify(next).length/3,c.type+' 增量明显更小')
  s=next
 }
})

test('快照瘦身：历史变更、已处理待确认和撤回记录都有上限，去重键保留',()=>{
 const limits={...COMPACT,changes:3,decided:2,seen:5,undoBytes:200}
 const s={changes:Array.from({length:6},(_,i)=>({id:'c'+i})),
  inbox:[{id:'o',status:'open'},...Array.from({length:5},(_,i)=>({id:'i'+i,status:'accepted',key:'k'+i,decidedAt:'2026-12-'+String(10+i)}))],
  inboxSeen:['old1','old2'],
  undo:[{key:'u0',before:'x'.repeat(150)},{key:'u1',before:'y'.repeat(150)},{key:'u2',before:'z'}]}
 const out=compactState(s,limits)
 assert.deepEqual(s.changes.map(c=>c.id),['c0','c1','c2'])
 assert.deepEqual(s.inbox.map(x=>x.id).sort(),['i3','i4','o'])
 assert.deepEqual(out.inbox.map(x=>x.id).sort(),['i0','i1','i2'])
 assert.deepEqual(s.inboxSeen,['k0','k1','k2','old1','old2'])
 assert.deepEqual(s.undo.map(u=>u.key),['u0'],'超出字节上限时只留最新一条')
 const small={changes:[{id:1}],inbox:[{id:'a',status:'open'}],undo:[{key:'a'}]}
 const copy=JSON.stringify(small)
 assert.deepEqual(compactState(small,limits).inbox,[]);assert.equal(JSON.stringify(small),copy,'没超限时什么都不动')
})

test('页面脚本策略：只放行页面自己的脚本，不允许内联注入；清单与图标走独立地址',()=>{
 const html='<html><head><script>let a=1</script><script src="/x.js"></script></head><body><script>\nb()\n</script></body></html>'
 assert.deepEqual(inlineScripts(html),['let a=1','\nb()\n'])
 const hashes=scriptHashes(html)
 assert.equal(hashes.length,2);assert(hashes.every(h=>/^'sha256-[A-Za-z0-9+/]+=*'$/.test(h)))
 assert.equal(sha256Source('let a=1'),"'sha256-"+createHash('sha256').update('let a=1').digest('base64')+"'")
 const cases=[
  [{served:true},[/manifest-src 'self'/,/connect-src 'self'/,/frame-ancestors 'none'/]],
  [{served:false,frames:false},[/manifest-src data:/,/connect-src 'none'/]],
 ]
 for(const [o,res] of cases){
  const csp=pageCSP(hashes,o)
  for(const re of res)assert.match(csp,re)
  assert.doesNotMatch(csp,/script-src[^;]*unsafe/)
  if(o.frames===false)assert.doesNotMatch(csp,/frame-ancestors/)
 }
 assert.match(pageCSP([]),/script-src 'none'/)
 const m=manifest({name:'示例设计'})
 assert.equal(m.name,'示例设计 · 工作台');assert.equal(m.short_name,'示例设计')
 assert.deepEqual(m.icons.map(i=>i.src),['/icon-180.png','/icon-512.png'])
 assert.equal(manifest().name,'设计所工作台')
 assert.deepEqual(hexRGB('#9c5b3c'),[156,91,60]);assert.equal(hexRGB('red'),null)
})

test('上传规则：所有入口同一张类型表和大小上限',()=>{
 const cases=[
  ['平面.png',png,null],
  ['平面.PNG',png,null],
  ['假图.png',Buffer.from('not a png'),/类型不一致/],
  ['假图.jpg',png,/类型不一致/],
  ['节点.dwg',Buffer.from('AC1032....'),null],
  ['脚本.exe',Buffer.from('MZ'),/不能存进来/],
  ['没有扩展名',Buffer.from('x'),/不能存进来/],
  ['空.pdf',Buffer.alloc(0),/空文件/],
  ['../../etc/passwd.txt',Buffer.from('x'),/不能存进来/],
  ['a'.repeat(171)+'.txt',Buffer.from('x'),/不能存进来/]
 ]
 for(const [name,bytes,want] of cases){
  const p=uploadProblem(name,bytes)
  if(want)assert.match(p,want,name);else assert.equal(p,'',name)
 }
 assert.match(uploadProblem('大.pdf',{length:9*MB,[0]:0x25},8*MB)||'',/超过|太大/)
 assert.equal(extOf('A.Tar.GZ'),'gz');assert.equal(allowedName('x.skp'),true);assert.equal(allowedName('x.html'),false)
 for(const [b,want] of [[png,'image/png'],[jpg,'image/jpeg'],[Buffer.from('RIFF0000WEBPVP8 '),'image/webp'],[Buffer.from('GIF89a'),'image/gif'],[Buffer.from('<svg'),'']])assert.equal(sniffImage(b),want)
 assert.equal(signatureOk('a.jpg',jpg),true);assert.equal(signatureOk('a.jpg',png),false)
 assert.equal(UPLOAD.reply.count,9);assert.equal(UPLOAD.reply.each,8*MB);assert.equal(UPLOAD.reply.total,24*MB)
})

test('员工交回多附件：逐个校验，数量和总量有上限，预览图只收小 JPEG',()=>{
 const f=(name,bytes,thumb)=>({filename:name,base64:bytes.toString('base64'),...(thumb?{thumb:thumb.toString('base64')}:{})})
 const two=attachments({attachments:[f('a.png',png),f('b.jpg',jpg,jpg)]})
 assert.equal(two.length,2);assert.equal(two[1].thumb.bytes.length,jpg.length);assert.equal(two[0].thumb,null)
 assert.equal(attachments({attachment:f('a.png',png)}).length,1,'旧版单个附件照收')
 assert.deepEqual(attachments({}),[])
 const bad=[
  [{attachments:Array.from({length:10},()=>f('a.png',png))},/最多交回 9 个/],
  [{attachments:[f('a.exe',Buffer.from('MZ'))]},/不能存进来/],
  [{attachments:[f('a.png',Buffer.from('nope'))]},/类型不一致/],
  [{attachments:[f('a.png',png),f('b.png',png),f('c.png',png)]},null],
  [{attachments:[f('a.jpg',jpg,png)]},/预览图/],
  [{attachments:[{filename:'a.png',base64:'***'}]},/格式不正确/]
 ]
 for(const [data,re] of bad)if(re)assert.throws(()=>attachments(data),re);else assert.equal(attachments(data).length,3)
})

test('员工页抬头：只带所名、标志和主色，不合规的值丢掉',()=>{
 const cases=[
  [null,{name:'',logo:'',accent:''}],
  [{name:'示例设计',accent:'#336699',logo:'data:image/png;base64,AAAA'},{name:'示例设计',logo:'data:image/png;base64,AAAA',accent:'#336699'}],
  [{name:'x'.repeat(60),accent:'red',logo:'javascript:alert(1)',roster:['青松鼠']},{name:'x'.repeat(40),logo:'',accent:''}],
  [{logo:'data:image/svg+xml;base64,PHN2Zz4='},{name:'',logo:'',accent:''}]
 ]
 for(const [v,want] of cases)assert.deepEqual(firmCard(v),want)
})

test('所名设置的校验：长度、标志格式、看不清的颜色',()=>{
 assert.deepEqual(brandInput({name:' 示例设计 ',accent:'#9C5B3C'}),{name:'示例设计',logo:'',accent:'#9c5b3c'})
 assert.deepEqual(brandInput({name:'<b>坏</b>'}),{name:'b坏/b',logo:'',accent:''})
 const bad=[[null,/格式不对/],[{logo:'http://x/y.png'},/标志/],[{accent:'#ffffff'},/太浅/],[{accent:'blue'},/颜色格式/],[{logo:'data:image/png;base64,'+'A'.repeat(400001)},/标志/]]
 for(const [v,re] of bad)assert.throws(()=>brandInput(v),re)
})

test('AI 看图预算：最多 4 张、单张 5 MB、合计 12 MB，多出的说清楚',()=>{
 const img=n=>({mime:'image/png',size:n})
 const cases=[
  [[],0,''],
  [[img(MB),img(MB)],2,''],
  [Array.from({length:6},()=>img(MB)),4,/一共 6 张图，这次只看了前 4 张/],
  [[img(6*MB),img(MB)],1,/1 张图超过 5 MB/],
  [[img(5*MB),img(5*MB),img(5*MB)],2,/一共 3 张图，这次只看了前 2 张/]
 ]
 for(const [list,n,note] of cases){
  const r=pictureBudget(list)
  assert.equal(r.sent.length,n,JSON.stringify(list.map(x=>x.size)))
  if(note)assert.match(r.notice,note);else assert.equal(r.notice,'')
 }
 assert.equal(seesImages({kind:'openai',vision:true}),true)
 assert.equal(seesImages({kind:'openai',vision:false}),false)
 assert.equal(seesImages({kind:'cli-claude',vision:true}),false)
 assert.equal(seesImages({kind:'cli-codex'}),true)
})

test('命令行模型名不能变成参数',()=>{
 const cases=[['gpt-5.5',true],['claude-opus-5-5',true],['local-model:32b',true],['org/model-1',true],['-c',false],['--dangerously-bypass',false],['a b',false],['x;rm -rf /',false],['',false],['a'.repeat(121),false]]
 for(const [v,ok] of cases)assert.equal(cliModelOk(v),ok,v)
 const args=cliArgs('cli-codex',{model:'--yolo',dir:'/tmp/x',out:'/tmp/x/o'})
 assert(!args.includes('--yolo'),'不合规的模型名直接丢掉')
 const good=cliArgs('cli-codex',{model:'gpt-5.5',dir:'/tmp/x',out:'/tmp/x/o'})
 assert(good.includes('gpt-5.5'))
})

test('接入说明里的 Node：先用数据目录里的，再找 PATH，最后用当前的并提示',()=>{
 const files=new Set(['/data/runtime/node-v24.24.0-darwin-arm64/bin/node','/opt/homebrew/bin/node','C:\\Data\\runtime\\node-v24.24.0-win-x64\\node.exe','C:\\Program Files\\nodejs\\node.exe'])
 const list=dir=>dir==='/data/runtime'?['node-v24.24.0-darwin-arm64','junk']:dir==='C:\\Data\\runtime'?['node-v24.24.0-win-x64']:[]
 const isFile=f=>files.has(f)
 const cases=[
  [{folder:'/data',pathEnv:'/opt/homebrew/bin:/usr/bin'},'/data/runtime/node-v24.24.0-darwin-arm64/bin/node','runtime'],
  [{folder:'/other',pathEnv:'/usr/bin:/opt/homebrew/bin/'},'/opt/homebrew/bin/node','path'],
  [{folder:'/other',pathEnv:'/usr/bin',execPath:'/Applications/ChatGPT.app/node'},'/Applications/ChatGPT.app/node','running'],
  [{folder:'C:\\Data',platform:'win32',pathEnv:'C:\\Windows'},'C:\\Data\\runtime\\node-v24.24.0-win-x64\\node.exe','runtime'],
  [{folder:'C:\\Else',platform:'win32',pathEnv:'C:\\Windows;C:\\Program Files\\nodejs\\'},'C:\\Program Files\\nodejs\\node.exe','path']
 ]
 for(const [o,node,source] of cases){
  const r=pickNode({platform:'darwin',execPath:'/x/node',list,isFile,...o})
  assert.equal(r.node,node);assert.equal(r.source,source)
  assert.equal(!!r.warn,source==='running')
 }
 const hosts=[['127.0.0.1:4179',1,'http://127.0.0.1:4179/mcp'],['localhost:5000',1,'http://localhost:5000/mcp'],['192.168.1.20:4180',4179,'http://127.0.0.1:4179/mcp'],['evil.example',4179,'http://127.0.0.1:4179/mcp'],['',0,'http://127.0.0.1:4179/mcp']]
 for(const [h,p,want] of hosts)assert.equal(setupURL(h,p),want,h)
})

test('外部助手看图：只给自己项目里交回的图片和可外发资料的图片',()=>{
 let s=demoData(d)
 const p=s.projects[0].id,other=s.projects[1].id
 s=change(s,{type:'d-send',kind:'task',title:'拍现场',owner:'u1',project:p,body:'拍几张现场照片',due:'2026-12-22'},d,'w1')
 const x=Dispatch.state(s).work[0]
 s=change(s,{type:'d-reply',id:x.id,code:Dispatch.code(x),answers:{result:'拍好了'},files:[{id:'blob_p1',name:'现场1.jpg',thumb:'blob_t1'},{id:'blob_d1',name:'清单.pdf'},{id:'blob_p2',name:'现场2.png'}]},d,'r1',  '员工')
 const secret=s.assets.find(a=>a.rights==='禁止复用'),open=s.assets.find(a=>a.rights!=='禁止复用'&&(a.file||a.preview))
 const all={token:{projects:[]}},mine={token:{projects:[p]}},theirs={token:{projects:[other]}}
 assert.deepEqual(visiblePictures(s,'work:'+x.id,all).map(f=>f.id),['blob_p1','blob_p2'],'PDF 不算图片')
 assert.deepEqual(visiblePictures(s,'work:'+x.id,mine).map(f=>f.id),['blob_p1','blob_p2'])
 assert.deepEqual(visiblePictures(s,'work:'+x.id,theirs),[],'别的项目的连接看不到')
 if(secret){secret.preview='blob_secret';assert.deepEqual(visiblePictures(s,'asset:'+secret.id,all),[],'不外发资料不给看')}
 assert.equal(pictureAllowed(s,'blob_p1',mine),true)
 assert.equal(pictureAllowed(s,'blob_p1',theirs),false)
 assert.equal(pictureAllowed(s,'blob_secret',all),false)
 assert.equal(pictureAllowed(s,'blob_d1',all),false)
 if(open)assert.ok(visiblePictures(s,'asset:'+open.id,{token:{projects:[]}}).length<=1)
 // The tool: scope 'vision' only; pictures come back as image data; audit gets the file ids.
 const read=id=>id==='blob_p1'?jpg:id==='blob_p2'?png:null
 const ctx=extra=>({state:s,day:d,scopes:['read','propose'],token:{id:'t',name:'t',projects:[]},readFile:read,...extra})
 const denied=runTool('get_attachment_image',{ref:'work:'+x.id},ctx())
 assert.equal(denied.ok,false);assert.equal(denied.code,'scope');assert.match(denied.text,/可看图/)
 const r=runTool('get_attachment_image',{ref:'work:'+x.id},ctx({scopes:['read','vision']}))
 assert.equal(r.ok,true,r.text);assert.equal(r.images.length,2);assert.deepEqual(r.files,['blob_p1','blob_p2'])
 assert.equal(r.images[0].mime,'image/jpeg');assert.equal(r.images[0].data,jpg.toString('base64'))
 assert(r.data.items.every(i=>i.url==='/api/v1/attachments/'+i.id))
 const one=runTool('get_attachment_image',{ref:'work:'+x.id,index:1},ctx({scopes:['read','vision']}))
 assert.deepEqual(one.files,['blob_p2'])
 const none=runTool('get_attachment_image',{ref:'work:'+x.id},ctx({scopes:['read','vision'],token:{id:'t',name:'t',projects:[other]}}))
 assert.equal(none.ok,false);assert.match(none.text,/没有能看的图片/)
 // AI review: picture attachments of the reply, newest reply first.
 assert.deepEqual(replyPictures(s,'work:'+x.id),['blob_p1','blob_p2'])
 assert.deepEqual(replyPictures(s,'work:none'),[])
})

test('经验类命令记下来源；规则出错时带上对应的填写项',async()=>{
 const {Practice}=await import('../src/practice.mjs')
 const {ensure}=await import('../src/domain.mjs')
 let s=demoData(d)
 s=change(s,{type:'sk-note',text:'吊顶放样前先核对灯位'},d,'n1','外部助手 · 甲')
 const x=Practice.entries(s).find(e=>e.id==='n1')||s.practice.lessons.find(l=>l.id==='n1')
 assert.equal((s.practice.lessons.find(l=>l.id==='n1')||{}).via,'外部助手 · 甲')
 assert.equal(s.changes[0].via,'外部助手 · 甲')
 assert(x)
 s=change(s,{type:'sk-note',text:'报价单统一发 PDF'},d,'n2','老板登记')
 assert.equal(s.practice.lessons.find(l=>l.id==='n2').via,undefined,'老板自己记的不标来源')
 const cases=[[()=>ensure(false,'日期无效','due'),'due'],[()=>ensure(false,'请补充'),undefined],[()=>change(s,{type:'past',name:s.projects[0].name,closed:d},d,'p'),'name']]
 for(const [fn,field] of cases){try{fn();assert.fail('应当出错')}catch(e){assert.equal(e.field,field,e.message)}}
})
