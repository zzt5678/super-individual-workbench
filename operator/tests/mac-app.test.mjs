// The owner's Mac app (build-mac.mjs --boss): what is inside, and what happens when it is opened. It is started the way
// the launcher starts it: the app's own node runs the app's own desktop.mjs and they talk over stdin and stdout. The
// home folder is a temporary one, no browser opens, nothing leaves this computer and no real model is asked.
// The parts that need the app need the official Node 24.24.0: run the test with it, or name its folder in STUDIO_NODE_DIST.
import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawn,spawnSync} from 'node:child_process'
import {createHash,generateKeyPairSync} from 'node:crypto'
import {chmodSync,constants,cpSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs'
import {connect} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setTimeout as nap} from 'node:timers/promises'
import {bossModel,bossProgram} from '../agent/build-mac.mjs'
import {encodeActivation} from '../../studio/程序/src/brain/model.mjs'
import {createAccess} from '../../studio/程序/src/access.mjs'
import {openStore} from '../../studio/程序/src/store.mjs'
import {fakeModel} from '../../studio/程序/tests/fake-model.mjs'
const BUILD=fileURLToPath(new URL('../agent/build-mac.mjs',import.meta.url)),SEAT='desktop-seat.local.json',LINE='conversation.local.json',CODE='brain-model.local.json'
const NODE_SHA='83f766c7d54f39f0f8f99bf6ae4364c1db505399c2fb270155d3d975d2789c37',FOLDER='StudioWorkbench-Conversation-1.6.2'
const mac=process.platform==='darwin'&&spawnSync('/usr/bin/xcode-select',['-p'],{stdio:'ignore'}).status===0
const official=mac?[process.env.STUDIO_NODE_DIST&&join(process.env.STUDIO_NODE_DIST,'bin/node'),process.execPath].find(p=>p&&existsSync(p)&&createHash('sha256').update(readFileSync(p)).digest('hex')===NODE_SHA):''
const onMac=mac?{}:{skip:'只在装了 clang 的 Mac 上检查'},withApp=!mac?onMac:official?{}:{skip:'要有官方 Node 24.24.0：用它运行测试，或者用 STUDIO_NODE_DIST 指明它的文件夹'}
// Made for tests; its private key was never kept. The address is never asked.
const CERT=JSON.parse('"'+readFileSync(new URL('../../studio/程序/tests/brain-link.test.mjs',import.meta.url),'utf8').match(/const CERT='([^']+)'/)[1]+'"')
const line=(more={})=>({ip:'100.100.1.1',port:24000,cert:CERT,until:Date.now()+30*864e5,acceptance:false,agentVersion:1,activation:'activation-for-test',...more})
let root='',app='',dist=''
const inside=(...p)=>join('Contents/Resources/studio/程序',...p),data=home=>join(home,'Library','Application Support',FOLDER)
const file=(name,v)=>{const p=join(root,name);writeFileSync(p,typeof v==='string'?v:JSON.stringify(v),{mode:0o600});return p}
const make=(args,env={})=>{const r=spawnSync(process.execPath,[BUILD,...args],{encoding:'utf8',env:{...process.env,STUDIO_TEST_BUILD:'',...env}});return {code:r.status,out:r.stdout,err:r.stderr}}
const home=()=>{const h=mkdtempSync(join(root,'home-'));mkdirSync(join(h,'tmp'));return h}
before(()=>{
 if(!mac)return
 root=realpathSync(mkdtempSync(join(tmpdir(),'boss-app-')))
 if(!official)return
 dist=join(root,'node');mkdirSync(join(dist,'bin'),{recursive:true});symlinkSync(official,join(dist,'bin/node'))
 app=join(root,'老板工作台.app')
 const r=make([app,dist,'--boss','offline'],{STUDIO_TEST_BUILD:'1'})
 assert.equal(r.code,0,r.err)
})
after(()=>{if(root)rmSync(root,{recursive:true,force:true})})
// The same app with another model inside, laid out by the function the build uses.
function variant(name,model){
 const to=join(root,name);cpSync(app,to,{recursive:true,mode:constants.COPYFILE_FICLONE,filter:p=>!p.endsWith('/Resources/studio')})
 bossProgram(join(to,'Contents/Resources/studio'),model);return to
}
const surroundings=home=>({HOME:home,TMPDIR:join(home,'tmp')+'/',LANG:'en_US.UTF-8',PATH:'/usr/bin:/bin:/usr/sbin:/sbin'})
// fixed: exactly the launcher's command, with its fixed port. Otherwise any free port, so that an open workbench is no obstacle.
function launch(t,where,home,{fixed=false}={}){
 const web=join(where,inside()),main=join(web,'src/desktop.mjs')
 const kid=spawn(join(where,'Contents/Helpers/node'),fixed?[main]:['--input-type=module','-e','const m=await import('+JSON.stringify(pathToFileURL(main).href)+');await m.bringRecords();m.desktop({port:0})'],{cwd:web,env:surroundings(home),stdio:['pipe','pipe','pipe']})
 const lines=[];let err='';createInterface({input:kid.stdout}).on('line',l=>lines.push(l));kid.stderr.on('data',b=>err+=b)
 const done=new Promise(r=>kid.once('exit',r));t.after(()=>{kid.kill('SIGKILL')})
 const x={kid,done,say:v=>kid.stdin.write(v+'\n'),async line(){for(const at=Date.now();!lines.length;await nap(20))if(Date.now()-at>20000||kid.exitCode!==null)throw Error('没有回应：'+err.slice(0,400));return lines.shift()},
  async stop(){x.say('stop');assert.equal(await Promise.race([done,nap(15000,'没有停下',{ref:false})]),0)},
  async enter(){
   const url=await x.line();assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/__enter\?code=[\w-]{32}$/)
   const r=await fetch(url,{redirect:'manual'});assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/')
   x.origin=new URL(url).origin;x.cookie=r.headers.get('set-cookie').split(';')[0];return url
  },
  api:async(path,body)=>{const r=await fetch(x.origin+'/api/v1/'+path,{method:body?'POST':'GET',headers:{cookie:x.cookie,Origin:x.origin,'X-Studio-Local':'owner-ui','X-Studio-Space':'private',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const t=await r.text();assert.equal(r.status,200,path+' '+t.slice(0,300));return r.headers.get('content-type')?.includes('json')?JSON.parse(t):t}}
 return x
}

// ---------- the command ----------
test('少写或写错一项时用中文说清楚，什么都不留下',onMac,()=>{
 const out=join(root,'空.app'),some=join(root,'empty');mkdirSync(some,{recursive:true})
 for(const [args,say,env] of [
  [['--boss'],/没有写新 App 放在哪里/],[[out.slice(0,-4),some,'--boss','offline'],/要以 \.app 结尾/],[[out,'--boss','offline'],/没有写官方 Node 的文件夹/],[[out,some,'--boss'],/没有写助手怎么开通/],
  [[out,some,'--boss','offline','x'],/多写了「x」/],[[out,some,'--boss','offline'],/里没有 bin\/node/],[[out,some,'--boss',join(root,'没有.json')],/^读不到「/],
  [[out,some,'--boss',file('坏.json','{"ip":')],/内容不完整/],[[out,some,'--boss',file('缺.json',{ip:'100.100.1.1',port:24000})],/不是能用的专线配置/],[[out,some,'--boss',file('码.txt','WBAI1.abc')],/激活码不完整/],
  [[out,some,'--boss',file('旧.json',line({until:Date.now()-864e5}))],/到期，老板打开就用不了/],[[out,some,'--boss',file('零.json',line({until:0}))],/到期，老板打开就用不了/],[[out,some,'--chat','offline'],/不再打包 1\.8 的助手[\s\S]*--boss/],
  [[out,some,'--boss',file('真.json',line())],/STUDIO_TEST_BUILD 只能和 --boss offline 一起用/,{STUDIO_TEST_BUILD:'1'}]
 ]){const r=make(args,env);assert.equal(r.code,1,String(say));assert.match(r.err,say);assert.doesNotMatch(r.err,/\n +at |activation-for-test|CERTIFICATE/);assert.equal(existsSync(out),false)}
})
test('三种开通方式：专线配置按老规则核对，激活码和网关写出的设置都认，离线什么都不带',onMac,async()=>{
 assert.deepEqual(await bossModel('offline'),{})
 const good=line();assert.deepEqual(await bossModel(file('a.json',good)),{line:good});assert.ok((await bossModel(file('b.json',line({agentVersion:undefined,activation:undefined})))).line)
 for(const bad of [line({extra:1}),line({ip:'100.100.1.2'}),line({port:'24000'}),line({port:99999}),line({port:80}),line({until:'x'}),line({acceptance:undefined}),line({activation:'a b'}),line({cert:CERT+'x'}),line({agentVersion:2})])await assert.rejects(bossModel(file('c.json',bad)),/不是能用的专线配置/)
 const v={endpoint:'https://ai.example.invalid/v1/chat/completions',model:'workbench',key:'made-up-key'}
 for(const text of [JSON.stringify({...v,until:Date.now()-864e5})])await assert.rejects(bossModel(file('e.txt',text)),/到期，请先重新发/)
 for(const text of [encodeActivation({...v,until:1}),JSON.stringify(v)]){const {brain}=await bossModel(file('d.txt',text));assert.equal(brain.endpoint,v.endpoint);assert.equal(brain.key,v.key);assert.equal(brain.until,0)}
})
// ---------- the app ----------
test('App 自带官方 Node 和 2.0 的文件，没有 1.8 的部件，签名完整；缺许可文件时只有试打开关能过',withApp,()=>{
 assert.deepEqual(readdirSync(join(app,'Contents/Helpers')),['node']);assert.deepEqual(readdirSync(join(app,'Contents/Resources')).sort(),['NODE-LICENSE.txt','Studio.icns','studio'])
 assert.deepEqual(readdirSync(join(app,inside())).filter(n=>n.includes('.local.')),[SEAT])
 const plist=JSON.parse(execFileSync('/usr/bin/plutil',['-convert','json','-o','-',join(app,'Contents/Info.plist')],{encoding:'utf8'}))
 assert.equal(plist.CFBundleShortVersionString,'2.0.0');assert.equal(plist.CFBundleIdentifier,'local.studio.workbench.chat162');assert.equal(plist.LSMultipleInstancesProhibited,true);assert.match(plist.CFBundleName,/试打/)
 execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app]);assert.match(readFileSync(join(app,'Contents/Resources/NODE-LICENSE.txt'),'utf8'),/不能发给任何人/)
 const r=make([join(root,'b.app'),dist,'--boss','offline']);assert.equal(r.code,1);assert.match(r.err,/里没有 LICENSE/)
 assert.match(make([app,dist,'--boss','offline']).err,/已经存在/)
 assert.deepEqual(readdirSync(root).filter(n=>n.startsWith('.打包-')),[],'没打成的不留下半个 App')
 // The program folder as it goes out with a model: private files, only for this owner.
 for(const [name,model,want] of [['line.app',{line:line()},LINE],['code.app',{brain:{version:1,endpoint:'https://ai.example.invalid/v1/chat/completions',model:'m',key:'k'}},CODE]]){
  const to=variant(name,model);assert.deepEqual(readdirSync(join(to,inside())).filter(n=>n.includes('.local.')).sort(),[want,SEAT].sort());assert.equal(statSync(join(to,inside(want))).mode&0o777,0o600)
 }
})
test('离线版打开就是 2.0 的工作台；填激活码后能用，重开还在；再点一次图标只叫出原来的页面',withApp,async t=>{
 const h=home(),fake=await fakeModel(['在的，李总。']);t.after(fake.close)
 let x=launch(t,app,h);await x.enter();assert.match(x.cookie,/^sw_session_chat162=/)
 const page=await(await fetch(x.origin+'/',{headers:{cookie:x.cookie}})).text()
 assert.match(page,/<meta name="studio-seat" content="local">/);assert.doesNotMatch(page,/<meta name="studio-conversation"/);assert.equal((await fetch(x.origin+'/assistant',{headers:{cookie:x.cookie,'X-Studio-Local':'owner-ui'}})).status,404)
 let s=await x.api('brain/status');assert.equal(s.state,'unset');assert.equal(s.problem,undefined);assert.equal(s.version,'2.0')
 s=await x.api('brain/activate',{code:encodeActivation({endpoint:fake.endpoint,model:'fake',key:'k'})});if(s.state==='consent')s=await x.api('brain/consent',{on:true})
 assert.equal(s.state,'ready');assert.match(await x.api('brain/send',{id:'tn_0123456789abcdef',thread:'th_0123456789abcdef',text:'在吗'}),/在的，李总。/);assert.equal(fake.seen.length>0,true)
 // One window: with a page open the launcher is told to bring it forward, no second address is handed out.
 const live=await fetch(x.origin+'/__workbench_window',{headers:{cookie:x.cookie,Accept:'text/event-stream',Origin:x.origin}}),reader=live.body.getReader();await reader.read()
 x.say('open');assert.equal(await x.line(),'focus');assert.match(Buffer.from((await reader.read()).value).toString(),/data: show/)
 await x.stop()
 x=launch(t,app,h);await x.enter();assert.equal((await x.api('brain/status')).state,'ready');await x.stop()
 assert.deepEqual(readdirSync(join(h,'Library/Application Support')),[FOLDER]);execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app])
})
test('带专线或激活码的 App 打开后助手已经在，只差老板同意',withApp,async t=>{
 for(const [name,model] of [['l.app',{line:line()}],['c.app',{brain:{version:1,endpoint:'https://ai.example.invalid/v1/chat/completions',model:'m',key:'k'}}]]){
  const x=launch(t,variant(name,model),home());await x.enter()
  const s=await x.api('brain/status');assert.equal(s.state,'consent',name);assert.equal(s.problem,undefined);assert.doesNotMatch(JSON.stringify(s),/100\.100\.1\.1|activation-for-test|CERTIFICATE/);await x.stop()
 }
})
test('用过 1.8 的老板：记录、登录和设备密钥都接着用',withApp,async t=>{
 const h=home(),dir=data(h),day='2026-12-20';mkdirSync(dir,{recursive:true,mode:0o700})
 const store=openStore(dir),access=createAccess({store,key:'k'.repeat(24)}),token=access.redeemEnter(access.enterCode())
 store.apply('private',{type:'staff',name:'周敏',role:'店长'},{on:day,actor:'owner',via:'页面'});store.setSetting('brand',{name:'青禾商行'})
 // 1.8 knew no company file.
 for(const r of store.db.prepare('SELECT space,data FROM snapshots').all()){const v=JSON.parse(r.data);delete v.company;store.db.prepare('UPDATE snapshots SET data=? WHERE space=?').run(JSON.stringify(v),r.space)}
 store.close()
 const pem=join(dir,'desk-device.pem');writeFileSync(pem,generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600});const before=readFileSync(pem,'utf8')
 const where=variant('old.app',{line:line()}),x=launch(t,where,h);await x.enter()
 assert.equal((await fetch(x.origin+'/',{headers:{cookie:'sw_session_chat162='+token}})).status,200,'1.8 里登录过的页面不用重新进入')
 const s=await x.api('state');assert.ok((s.state||s).people.some(p=>p.name==='周敏'));assert.equal((await x.api('brain/status')).firm,'青禾商行');await x.stop()
 // Which key the assistant signs with, asked without a connection.
 const ask=`const {createModel}=await import(${JSON.stringify(pathToFileURL(join(where,inside('src/brain/model.mjs'))).href)});let used='';const m=createModel({folder:process.argv[1],root:process.argv[2],retries:1,connect:dir=>{used=dir;return {send:async()=>{throw Error('offline')}}}});await m.chat({messages:[{role:'user',content:'在吗'}]}).catch(()=>{});console.log(used)`
 assert.equal(execFileSync(join(where,'Contents/Helpers/node'),['--input-type=module','-e',ask,dir,join(where,inside())],{encoding:'utf8',env:surroundings(h)}).trim(),dir)
 assert.equal(readFileSync(pem,'utf8'),before);assert.deepEqual(readdirSync(join(h,'Library/Application Support')),[FOLDER])
})
test('以前用文件夹版的老板：第一次打开就有原来的记录、公司名和设置，旧的一份不动；之后各记各的',withApp,async t=>{
 const h=home(),old=join(h,'Library','Application Support','StudioWorkbench');mkdirSync(old,{recursive:true,mode:0o700})
 const store=openStore(old);store.apply('private',{type:'staff',name:'周敏',role:'店长'},{on:'2026-12-20',actor:'owner',via:'页面'});store.setSetting('brand',{name:'青禾商行'});store.close()
 let x=launch(t,app,h);await x.enter();let s=await x.api('state');assert.ok((s.state||s).people.some(p=>p.name==='周敏'));assert.equal((await x.api('brain/status')).firm,'青禾商行')
 assert.match((await x.api('ops/backups')).migration.from,/StudioWorkbench$/)
 const r=await fetch(x.origin+'/');assert.equal(r.status,401);assert.match(await r.text(),/菜单栏里的「老板工作台」/)
 await x.stop()
 const later=openStore(old);later.apply('private',{type:'staff',name:'后来的',role:'店员'},{on:'2026-12-21',actor:'owner',via:'页面'});later.close()
 x=launch(t,app,h);await x.enter();s=await x.api('state');assert.equal((s.state||s).people.some(p=>p.name==='后来的'),false);await x.stop()
})
test('工作间和计算用 App 自带的 Node：能运行，看不到 App 里的配置；npm 没有带，放进来就能用',withApp,async t=>{
 const where=variant('work.app',{line:line()}),run=()=>{
  const h=home(),code=`const at=f=>import(new URL(f,${JSON.stringify(pathToFileURL(join(where,inside('src'))+'/').href)}).href)
   const {openStore}=await at('store.mjs'),{createWorkshop}=await at('brain/workshop.mjs'),{calculate}=await at('brain/calc.mjs')
   const store=openStore(process.argv[1]),w=createWorkshop({store}),s=w.open('private',{name:'试一试'}),own='"$HOME/../../../tools/.own/',go=async c=>{const r=await w.run('private',s.id,{command:c,seconds:30});return [r.exit,r.out.trim()]}
   const out={facts:await w.facts(),node:await go(own+'node" -p "process.version"'),script:await go('echo "console.log(6*7)" > a.js && '+own+'node" a.js'),npm:await go(own+'npm" --version'),peek:await go('cat '+JSON.stringify(process.argv[2])),sum:(await calculate({code:'data.reduce((a,b)=>a+b,0)',data:[1,2,3]})).value}
   await w.close();store.close();console.log(JSON.stringify(out))`
  return JSON.parse(execFileSync(join(where,'Contents/Helpers/node'),['--input-type=module','-e',code,data(h),join(where,inside(LINE))],{encoding:'utf8',env:surroundings(h),cwd:join(where,inside())}).trim().split('\n').at(-1))
 }
 const a=run();if(!a.facts.isolated)return t.skip('这里已经在另一层隔离里，工作间的隔离用不了')
 assert.deepEqual(a.node,[0,'v24.24.0']);assert.deepEqual(a.script,[0,'42']);assert.equal(a.sum,6)
 assert.notEqual(a.peek[0],0);assert.doesNotMatch(a.peek[1],/activation-for-test|CERTIFICATE/);assert.notEqual(a.npm[0],0)
 // A stand-in where a full Node keeps its npm.
 const npm=join(where,'Contents/lib/node_modules/npm/bin');mkdirSync(npm,{recursive:true});writeFileSync(join(npm,'npm-cli.js'),'#!/usr/bin/env node\nconsole.log("npm on "+process.version)\n');chmodSync(join(npm,'npm-cli.js'),0o755);writeFileSync(join(npm,'../package.json'),'{"version":"0.0.1"}')
 assert.deepEqual(run().npm,[0,'npm on v24.24.0'])
})
test('启动器的原命令：固定端口，也能从带链接的路径启动',withApp,async t=>{
 const taken=await new Promise(ok=>{const s=connect(16229,'127.0.0.1');s.once('connect',()=>{s.destroy();ok(true)});s.once('error',()=>ok(false))})
 if(taken)return t.skip('这台电脑上的老板工作台正开着，不打扰它')
 const way=join(root,'way');symlinkSync(root,way)
 const x=launch(t,join(way,'老板工作台.app'),home(),{fixed:true});assert.equal(new URL(await x.enter()).port,'16229');await x.stop()
})
