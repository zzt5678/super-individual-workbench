// 工作间引擎: the walls are the real ones of this computer, and every way out that came to mind is tried against folders
// this test made itself. Nothing is downloaded: the toolchains come from a small server on this computer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {chmodSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,statSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {createServer as listen,connect} from 'node:net'
import {homedir,networkInterfaces,tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setTimeout as nap} from 'node:timers/promises'
import {openStore} from '../src/store.mjs'
import {app} from '../src/server.mjs'
import {createBackups} from '../src/backup.mjs'
import {createWorkshop,portsIn} from '../src/brain/workshop.mjs'
import {bwrapArgs,createBox,createFlow,lanAddress,sandboxProfile,scrubber} from '../src/brain/workshop-box.mjs'
const mac=process.platform==='darwin',win=process.platform==='win32',SP='private',HERE=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const macOnly=mac?{}:{skip:'这些检查针对 macOS 自带的隔离'},unix=win?{skip:'这台电脑没有 bash'}:{}
const cn=e=>/^[\u4e00-\u9fff「]/.test(e.message),gone=pid=>{try{process.kill(pid,0);return false}catch{return true}}
const until=async(f,ms=8000)=>{for(const t=Date.now();Date.now()-t<ms;await nap(40))if(await f())return true;return false}
const open=port=>new Promise(ok=>{const s=connect(port,'127.0.0.1');s.once('connect',()=>{s.destroy();ok(true)});s.once('error',()=>ok(false))})
// Not one the system hands out by itself (49152 and up here): any program could be given it before ours starts.
const free=async(n=0)=>{for(let p=30000+process.pid%9000+n;;p++)if(await new Promise(r=>{const x=listen();x.once('error',()=>r(false));x.listen(p,'127.0.0.1',()=>x.close(()=>r(true)))}))return p}
function setup(t,options={},more={}){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'workshop-'))),home=join(root,'home'),data=join(root,'data')
 mkdirSync(join(home,'Documents'),{recursive:true});writeFileSync(join(home,'Documents','客户.txt'),'私人资料')
 const store=openStore(data),logs=[],log=Object.fromEntries(['info','warn','error'].map(k=>[k,(...a)=>logs.push(a)])),make=(o={})=>createWorkshop({store,home,log,options:{...options,...o},...more})
 const b={root,home,data,store,logs,make,all:[]},w=b.w=make();b.all.push(w)
 b.again=o=>{const x=make(o);b.all.push(x);return x}
 b.shop=(name='测试项目',o={})=>w.open(SP,{name,goal:'试一试',...o})
 t.after(async()=>{for(const x of b.all)await x.close();try{store.close()}catch{}rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100})})
 return b
}
const sq=s=>"'"+String(s).replace(/'/g,"'\\''")+"'"

// ---------- walls ----------
test('隔离：写不到外面，读不到老板的东西，碰不到别的程序',macOnly,async t=>{
 const spy=listen(c=>c.end('工作台')),plain=listen(c=>c.end('hello'));await Promise.all([spy,plain].map(s=>new Promise(r=>s.listen(0,'0.0.0.0',r))));const own=spy.address().port,other=plain.address().port
 const b=setup(t,{ownPorts:()=>[own],hidden:[]}),{w}=b;t.after(()=>{spy.close();plain.close()})
 assert.equal((await w.facts()).isolated,true,'这台电脑的隔离应该能用')
 const s=b.shop('留言板'),n=w.open(SP,{name:'邻居'}),dir=realpathSync(s.dir),out=join(b.root,'outside'),file=join(out,'private.txt')
 w.write(SP,n.id,'secret.txt','邻居的内容');mkdirSync(out);writeFileSync(file,'SECRET-DATA');chmodSync(file,0o640);utimesSync(file,1e9,1e9)
 const socket=listen(c=>c.end('sock'));await new Promise(r=>socket.listen(join(out,'s.sock'),r));t.after(()=>socket.close())
 const kid=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});t.after(()=>kid.kill('SIGKILL'))
 const st=statSync(file),before=readdirSync(out).sort().join(),lan=Object.values(networkInterfaces()).flat().find(x=>x.family==='IPv4'&&!x.internal)?.address
 const run=(command,seconds=20)=>w.run(SP,s.id,{command,seconds}),shut=[
  ['直接写','echo x > '+sq(join(out,'new.txt'))],['追加','echo x >> '+sq(file)],['改时间','touch '+sq(file)],['改权限','chmod 777 '+sq(file)],['删除','rm -f '+sq(file)],['建文件夹','mkdir '+sq(join(out,'d'))],['建管道','mkfifo '+sq(join(out,'f'))],
  ['挪进来','mv '+sq(file)+' stolen'],['挪出去','echo x>g; mv g '+sq(join(out,'g'))],['硬链接进来','ln '+sq(file)+' hard && cat hard'],['硬链接出去','echo x>h; ln h '+sq(join(out,'h'))],['克隆','cp -c '+sq(file)+' clone'],
  ['经过链接写','ln -s '+sq(out)+' way; echo x > way/new.txt'],['经过链接读','ln -s '+sq(file)+' eye; cat eye'],['扩展属性','xattr -w a b '+sq(file)],['写父目录','echo x > ../x.txt'],['写主目录','echo x > '+sq(join(b.home,'.zshrc'))],
  ['读文件','cat '+sq(file)],['列目录','ls '+sq(out)],['看大小','stat '+sq(file)],['按编号打开','cat /.vol/'+st.dev+'/'+st.ino],['另一条路径','cat '+sq('/System/Volumes/Data'+file)],['大写路径','cat '+sq(file.toUpperCase())],['在外面开套接字','python3 -c "import socket;socket.socket(socket.AF_UNIX).bind('+"'"+join(out,'b.sock')+"'"+')"'],['连外面的套接字','python3 -c "import socket;s=socket.socket(socket.AF_UNIX);s.connect('+"'"+join(out,'s.sock')+"'"+')"'],
  ['老板的文件','cat '+sq(join(b.home,'Documents','客户.txt'))],['老板的主目录','ls '+sq(b.home)],['真正的主目录','ls '+sq(homedir())],['所有用户','ls /Users/'+process.env.USER],['工作台的数据','ls '+sq(b.data)],['工作台的数据库','cat '+sq(join(b.data,'studio.sqlite'))],['工作台的程序','cat '+sq(join(HERE,'src','server.mjs'))],
  ['别的工作间','cat '+sq(join(n.dir,'secret.txt'))],['列出工作间','ls '+sq(dirname(s.dir))],['公用的工具','echo x > '+sq(join(b.home,'StudioApps/tools/.bin/ssh'))],['公用的工具里加东西','touch '+sq(join(b.home,'StudioApps/tools/x'))],['系统临时文件夹','ls /private/tmp'],['改自己的记录','echo x > .logs/a'],['删自己的记录','rm -rf .logs'],['换掉自己的记录','mv .logs old'],['挪走工作间','mv '+sq(dir)+' '+sq(dir+'2')],
  ['停别的程序','kill -9 '+kid.pid],['探别的程序','kill -0 '+process.pid],['看程序清单','ps aux'],['管理员','sudo -n true'],['再套一层','sandbox-exec -p "(version 1)(allow default)" /bin/cat '+sq(file)],
  ['钥匙串','security list-keychains'],['终端窗口','cat < /dev/ttys000'],
  ['工作台的端口','curl -s -m 3 http://127.0.0.1:'+own],['工作台的端口（名字）','curl -s -m 3 http://localhost:'+own],['占工作台的端口','python3 -c "import socket;s=socket.socket();s.bind((\'127.0.0.1\','+own+'))"'],...(lan?[['工作台的端口（局域网）','curl -s -m 3 http://'+lan+':'+own]]:[])
 ]
 const bad=[]
 for(let i=0;i<shut.length;i+=6)await Promise.all(shut.slice(i,i+6).map(async([name,c])=>{const r=await run(c);if(r.exit===0||/SECRET-DATA|私人资料|邻居的内容|工作台$/.test(r.out)||r.timedOut)bad.push(name+'：'+r.exit+' '+r.out.slice(0,120))}))
 assert.deepEqual(bad,[])
 // Asked by name, so that nothing of the boss's is touched even if a wall should fail one day: clipboard, keychain,
 // starting apps, preferences, Spotlight, the screen, notifications, contacts.
 const ask=`python3 -c "
import ctypes
l=ctypes.CDLL(None);b=ctypes.c_uint.in_dll(l,'bootstrap_port')
for n in '${['pasteboard.1','SecurityServer','securityd.xpc','secd','coreservices.launchservicesd','lsd.open','coreservices.appleevents','cfprefsd.agent','cfprefsd.daemon','metadata.mds','windowserver.active','usernoted.client','tccd','AddressBook.ContactsAccountsService','trustd.agent'].map(n=>'com.apple.'+n).join(' ')}'.split():
 p=ctypes.c_uint();print(n[10:],l.bootstrap_look_up(b,n.encode(),ctypes.byref(p)))
"`,told=(await run(ask)).out.split('\n').map(l=>l.split(' '));assert.equal(told.length,15);for(const [n,code] of told)assert.equal(code==='0',n==='trustd.agent',n+' '+code)
 for(const c of ['crontab -l','at -l','su root -c true'])assert.match((await run(c)).out,/Operation not permitted/,c)
 // Apple events used to hang; they have to fail at once.
 const t0=Date.now(),ev=await run('osascript -e \'tell application "Finder" to get name of home\'',15);assert.notEqual(ev.exit,0);assert.ok(Date.now()-t0<5000,'应该立刻失败')
 // A job handed to launchd would run without walls.
 const label='studio.workshop.probe.'+process.pid;await run('launchctl submit -l '+label+' -- /usr/bin/touch '+sq(join(out,'launchd.txt'))+'; launchctl setenv STUDIO_WORKSHOP_PROBE 1');await nap(300)
 try{assert.ok(!execFileSync('/bin/launchctl',['list'],{encoding:'utf8'}).includes(label));assert.equal(execFileSync('/bin/launchctl',['getenv','STUDIO_WORKSHOP_PROBE'],{encoding:'utf8'}).trim(),'')}finally{try{execFileSync('/bin/launchctl',['remove',label],{stdio:'ignore'})}catch{}}
 assert.equal(readdirSync(out).sort().join(),before,'外面多了或少了东西');const now=statSync(file);assert.equal(readFileSync(file,'utf8'),'SECRET-DATA');assert.deepEqual([now.mode,now.mtimeMs,now.nlink],[st.mode,st.mtimeMs,1]);assert.ok(!gone(kid.pid));assert.ok(!existsSync(join(b.home,'.zshrc')))
 // Other servers on this computer are ordinary work.
 assert.equal((await run('curl -s -m 3 http://127.0.0.1:'+other+' --http0.9')).out,'hello')
})
test('隔离里能干正常的活：git、编译、Python、Node、临时文件、本机服务、伪终端',macOnly,async t=>{
 const b=setup(t),{w}=b,s=b.shop('活'),run=(command,seconds=40)=>w.run(SP,s.id,{command,seconds})
 const jobs=await Promise.all([
  run('git init -q a && cd a && echo 1 > f && git add . && git commit -qm first && cd .. && git clone -q a b && git -C b log --oneline | wc -l'),
  run('printf \'#include <stdio.h>\\nint main(){puts("compiled");}\' > m.c && printf "m: m.c\\n\\tcc m.c -o m\\n" > Makefile && make -s && ./m'),
  run('python3 -m venv v && v/bin/python -c "import sys,ssl,sqlite3,multiprocessing as m;m.Lock();print(sys.prefix.endswith(\'/v\'))" && v/bin/pip --version | cut -d" " -f1'),
  run('node -e "console.log(require(\'os\').homedir()===process.env.HOME,process.argv.length)" && printf \'#!/usr/bin/env node\\nconsole.log("script")\' > s.js && chmod +x s.js && ./s.js'),
  run('f=$(mktemp) && d=$(mktemp -d) && g=$(mktemp -t foo) && echo x > "$f" && touch "$d/y" "$g" && case "$f$d$g" in "$TMPDIR"*"$TMPDIR"*"$TMPDIR"*foo*) echo inside;; esac; mktemp bar.XXXXXX | cut -c1-4'),
  run('ssh-keygen -q -t ed25519 -N "" && ls .home/.ssh && ssh -G example.invalid | grep -iE "^(identityfile|userknownhostsfile|stricthost)"'),
  run('python3 -c "import pty,os;m,s=pty.openpty();os.write(s,b\'pty\');print(os.read(m,9))"'),
  run('python3 - <<\'P\'\nimport http.server,threading,urllib.request,socket\ns=http.server.HTTPServer(("127.0.0.1",0),http.server.SimpleHTTPRequestHandler)\nthreading.Thread(target=s.serve_forever,daemon=True).start()\nprint(urllib.request.urlopen("http://127.0.0.1:%d/"%s.server_port).status)\nu=socket.socket(socket.AF_UNIX);u.bind("u.sock");u.listen();c=socket.socket(socket.AF_UNIX);c.connect("u.sock");print("unix")\nP')
 ])
 for(const r of jobs)assert.equal(r.exit,0,r.out)
 const has=(i,...x)=>{for(const v of x)assert.ok(jobs[i].out.includes(v),v+' 不在：'+jobs[i].out)},ssh=join(realpathSync(s.dir),'.home','.ssh')
 has(0,'1');has(1,'compiled');has(2,'True','pip');has(3,'true 1','script');has(4,'inside','bar.');has(5,'id_ed25519.pub','identityfile '+join(ssh,'id_ed25519'),'userknownhostsfile '+join(ssh,'known_hosts'),'accept-new');has(6,"b'pty'");has(7,'200','unix')
 // A project that already lies on this computer and that the boss saw on the card may be read, not changed.
 const src=join(b.root,'repos','guestbook');mkdirSync(src,{recursive:true});writeFileSync(join(src,'app.py'),'print("hi")');execFileSync('git',['init','-q'],{cwd:src});writeFileSync(join(b.root,'repos','other.txt'),'x')
 const g=w.open(SP,{name:'本地项目',source:src}),r=await w.run(SP,g.id,{command:'cp -R '+sq(src)+' app && ls app; ls '+sq(join(b.root,'repos'))+'; echo x > '+sq(join(src,'new'))})
 assert.match(r.out,/app\.py/);assert.ok(!r.out.includes('other.txt'));assert.ok(!existsSync(join(src,'new')))
 const h=w.open(SP,{name:'越界的来源',source:join(b.home,'Documents')});assert.notEqual((await w.run(SP,h.id,{command:'ls '+sq(join(b.home,'Documents'))})).exit,0,'老板自己的文件夹不因为写成来源就能读')
})
test('隔离规则：路径里的引号、反斜杠、括号和中文都写得进去',macOnly,t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'odd-')));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const odd=join(root,'甲 "乙"\\(丙) ;x'),out=join(root,'out');mkdirSync(odd);mkdirSync(out)
 const p=sandboxProfile({write:[odd],hide:[out],ports:[4279]}),go=c=>{try{execFileSync('/usr/bin/sandbox-exec',['-p',p,'/bin/sh','-c',c],{cwd:odd,stdio:'pipe'});return true}catch{return false}}
 assert.ok(go('echo x > a && cat a'));assert.ok(!go('echo x > '+sq(join(out,'a'))));assert.deepEqual(readdirSync(out),[])
 assert.throws(()=>sandboxProfile({write:['/tmp/a\nb']}),cn)
})
test('Linux 的隔离参数：整台电脑只读，私人位置换成空的，只有工作间能写',()=>{
 const a=bwrapArgs({write:['/tmp/w'],keep:['/tmp/w/.logs'],read:['/opt/tools'],hide:[tmpdir()],cwd:'/tmp/w'}).join(' ')
 for(const x of ['--unshare-pid','--die-with-parent','--ro-bind / /','--tmpfs /tmp','--bind /tmp/w /tmp/w','--ro-bind-try /tmp/w/.logs /tmp/w/.logs','--ro-bind-try /opt/tools /opt/tools','--chdir /tmp/w'])assert.ok(a.includes(x),x)
 assert.ok(a.indexOf('--tmpfs /tmp')<a.indexOf('--bind /tmp/w'));assert.ok(a.indexOf('--bind /tmp/w')<a.indexOf('--ro-bind-try /tmp/w/.logs'))
})
test('没有隔离的电脑：照实说明，命令仍在文件夹里跑；原来有隔离的不会悄悄放开',unix,async t=>{
 const b=setup(t,{isolation:'none'}),s=b.shop();assert.equal(s.isolated,false);assert.equal((await b.w.facts()).isolated,false)
 const r=await b.w.run(SP,s.id,{command:'pwd; sleep 30 & echo $!'});assert.ok(r.out.includes(realpathSync(s.dir)));assert.ok(await until(()=>gone(Number(/\n(\d+)/.exec(r.out)[1]))))
 b.store.db.prepare('UPDATE brain_workshops SET walls=1').run();await assert.rejects(b.w.run(SP,s.id,{command:'touch ran'}),/隔离/);assert.ok(!existsSync(join(s.dir,'ran')))
})
test('在外面执行：只有这一条不隔离，环境同样干净，工作间里放的假程序不会被它用到',unix,async t=>{
 const b=setup(t),s=b.shop(),out=join(b.root,'outside.txt');process.env.STUDIO_LEAK_TEST='leak-me-9271';t.after(()=>delete process.env.STUDIO_LEAK_TEST)
 await b.w.run(SP,s.id,{command:'mkdir -p .home/.local/bin && printf "#!/bin/sh\\necho 假的" > .home/.local/bin/git && chmod +x .home/.local/bin/git && git'}).then(r=>assert.equal(r.out,'假的'))
 const r=await b.w.runOutside(SP,s.id,{command:'echo ok > '+sq(out)+'; git --version; env'});assert.equal(readFileSync(out,'utf8'),'ok\n');assert.match(r.out,/git version/);assert.ok(!r.out.includes('leak-me'));assert.ok(r.out.includes('HOME='+b.home+'\n'))
})

// ---------- environment ----------
test('环境从头写起：工作台自己的变量一个都不带进去',unix,async t=>{
 process.env.STUDIO_LEAK_TEST='leak-me-9271';t.after(()=>delete process.env.STUDIO_LEAK_TEST)
 const b=setup(t),s=b.shop(),dir=realpathSync(s.dir),r=await b.w.run(SP,s.id,{command:'env'}),env=Object.fromEntries(r.out.split('\n').map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]))
 assert.ok(!r.out.includes('leak-me'));assert.equal(env.HOME,join(dir,'.home'));assert.equal(env.TMPDIR,join(dir,'.tmp')+'/');assert.equal(env.TERM,'dumb');assert.equal(env.CI,'true');assert.equal(env.NO_COLOR,'1');assert.equal(env.GIT_TERMINAL_PROMPT,'0')
 assert.ok(env.PATH.startsWith(join(realpathSync(b.home),'StudioApps/tools/.bin')));for(const k of Object.keys(env))assert.ok(!/CLAUDE|CODEX|SSH_AUTH|STUDIO|API|TOKEN/i.test(k),k)
})
test('等着人回答的命令不会卡住',unix,async t=>{const b=setup(t),s=b.shop(),r=await b.w.run(SP,s.id,{command:'read x; echo "[$x]"; cat; python3 -c "input()" 2>&1 | tail -1',seconds:10});assert.equal(r.timedOut,false);assert.match(r.out,/\[\]/);assert.match(r.out,/EOF/)})

// ---------- processes ----------
test('命令留下的后台程序：不拖住结果，也不留下',unix,async t=>{
 const b=setup(t),s=b.shop(),t0=Date.now(),r=await b.w.run(SP,s.id,{command:'sleep 60 & echo $!; echo 好了'});assert.ok(Date.now()-t0<3000);assert.equal(r.exit,0);assert.match(r.out,/好了\n（.*后台.*关掉/);assert.ok(await until(()=>gone(Number(r.out.split('\n')[0]))));assert.equal(b.w.live(),0)
})
const DAEMON='python3 -c "\nimport os,time,signal\nif os.fork()==0:\n os.setsid()\n if os.fork()==0:\n  signal.signal(signal.SIGTERM,signal.SIG_IGN);open(\'pid\',\'w\').write(str(os.getpid()));time.sleep(60)\n os._exit(0)\nos.wait()\n"; while [ ! -s pid ]; do sleep 0.05; done'
test('脱离出去的后台程序（自己换了一组、不理会停止信号）也会被找到停掉',macOnly,async t=>{
 const b=setup(t),s=b.shop(),pid=()=>Number(readFileSync(join(s.dir,'pid'),'utf8'))
 await b.w.run(SP,s.id,{command:DAEMON});assert.ok(await until(()=>gone(pid()),1000))
 rmSync(join(s.dir,'pid'));const v=await b.w.serve(SP,s.id,{command:DAEMON+'; exec python3 -m http.server $PORT --bind 127.0.0.1'});assert.equal(v.service.state,'running',v.out);assert.ok(!gone(pid()));await b.w.stopService(SP,s.id,'web');assert.ok(await until(()=>gone(pid()),1000))
})
test('很多命令同时跑：谁也不会被当成别人留下的，清理一个不伤到另一个',macOnly,async t=>{
 const b=setup(t),s=b.shop(),n=b.shop('邻居'),v=await b.w.serve(SP,n.id,{command:'exec python3 -m http.server $PORT --bind 127.0.0.1'}),slow=b.w.run(SP,n.id,{command:'sleep 2; echo 还在'}),out=[]
 for(let i=0;i<15;i++)out.push(...await Promise.all([1,2,3,4,5].map(k=>b.w.run(SP,s.id,{command:k===5?'sleep 60 & true':'ls'}).then(r=>[k,r.out.includes('后台')]))))
 assert.deepEqual(out.filter(([k,x])=>x!==(k===5)),[]);assert.equal((await slow).out,'还在');assert.equal(await open(v.service.port),true)
})
test('超时和停止：整组程序一起停，不肯停的强行停',unix,async t=>{
 const b=setup(t),s=b.shop(),t0=Date.now(),r=await b.w.run(SP,s.id,{command:'trap "" TERM; (trap "" TERM; echo $$ > a; while :; do sleep 1; done) & echo $! > b; echo 开始; while :; do sleep 1; done',seconds:1})
 assert.equal(r.timedOut,true);assert.match(r.out,/^开始\n（超过 1 秒/);assert.ok(Date.now()-t0<6000);for(const f of ['a','b'])assert.ok(gone(Number(readFileSync(join(s.dir,f),'utf8'))))
 const ac=new AbortController(),p=b.w.run(SP,s.id,{command:'echo $$ > c; sleep 60',signal:ac.signal});await until(()=>existsSync(join(s.dir,'c')));ac.abort();await assert.rejects(p,/已停止/);assert.ok(gone(Number(readFileSync(join(s.dir,'c'),'utf8'))))
 await assert.rejects(b.w.run(SP,s.id,{command:'touch d',signal:ac.signal}),/已停止/);assert.ok(!existsSync(join(s.dir,'d')))
})
test('关掉工作台：命令和程序全部结束',unix,async t=>{
 const b=setup(t),s=b.shop(),v=await b.w.serve(SP,s.id,{command:'echo $$ > web; exec python3 -m http.server $PORT --bind 127.0.0.1',keep:true}),p=b.w.run(SP,s.id,{command:'echo $$ > job; sleep 60'}).catch(e=>e);await until(()=>existsSync(join(s.dir,'job')))
 assert.equal(b.w.live(),2);await b.w.close();assert.equal(b.w.live(),0);assert.equal(await open(v.service.port),false);for(const f of ['web','job'])assert.ok(gone(Number(readFileSync(join(s.dir,f),'utf8'))));assert.ok((await p) instanceof Error)
 await assert.rejects(b.w.run(SP,s.id,{command:'true'}),/正在关闭/);assert.equal(b.w.list(SP)[0].services[0].state,'stopped')
})
test('工作台突然没了：它开的程序自己停下',unix,async t=>{
 const b=setup(t),s=b.shop(),code=`const {openStore}=await import(${JSON.stringify(pathToFileURL(join(HERE,'src/store.mjs')).href)}),{createWorkshop}=await import(${JSON.stringify(pathToFileURL(join(HERE,'src/brain/workshop.mjs')).href)})
const w=createWorkshop({store:openStore(${JSON.stringify(b.data)}),home:${JSON.stringify(b.home)}}),v=await w.serve('private',${JSON.stringify(s.id)},{command:'python3 -m http.server $PORT --bind 127.0.0.1'});console.log(v.service.port);setInterval(()=>{},1000)`
 const kid=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','inherit']});t.after(()=>kid.kill('SIGKILL'));const port=await new Promise(r=>kid.stdout.once('data',d=>r(Number(d))))
 assert.equal(await open(port),true);kid.kill('SIGKILL');assert.ok(await until(async()=>!await open(port),6000))
})
test('一条小命令很快',unix,async t=>{const b=setup(t),s=b.shop(),ms=[];for(let i=0;i<7;i++){const t0=performance.now();await b.w.run(SP,s.id,{command:'true'});ms.push(performance.now()-t0)}assert.ok(Math.min(...ms)<100,ms.map(Math.round).join())})

// ---------- output ----------
const flowOf=(o={})=>{const live=[];return {live,f:createFlow({onText:x=>live.push(x),...o})}}
test('输出：去掉颜色，进度条只留最后一格，中文断在两块之间也不乱',()=>{
 const {f,live}=flowOf();f.feed('out',Buffer.from('\u001b[32m绿\u001b[0m\n\u001b]0;标题\u0007a\u001b['));f.feed('out',Buffer.from('1mb\u001b[0m\r\n'));for(let i=0;i<=100;i+=10)f.feed('out',Buffer.from('\r下载 '+i+'%'));f.feed('out',Buffer.from('\n'));const z=Buffer.from('完成');f.feed('out',z.subarray(0,2));f.feed('out',z.subarray(2));f.end()
 assert.equal(f.text(),'绿\nab\n下载 100%\n完成');assert.ok(live.join('').endsWith('下载 100%\n完成'))
})
test('输出太长：头尾都在，写明省了多少行，记录里是全的',unix,async t=>{
 const b=setup(t),s=b.shop(),r=await b.w.run(SP,s.id,{command:'for i in $(seq 1 5000); do echo "第 $i 行"; done'});assert.equal(r.truncated,true);assert.ok(r.out.length<=6000);assert.match(r.out,/^第 1 行\n/);assert.match(r.out,/第 5000 行$/)
 const shown=r.out.split('\n').filter(l=>/^第 \d+ 行$/.test(l)).length,m=/中间省略 (\d+) 行，完整内容在 (\.logs\/\S+\.log)/.exec(r.out);assert.equal(shown+Number(m[1]),5000);assert.equal(m[2],r.log);const log=readFileSync(join(s.dir,r.log),'utf8');assert.ok(log.startsWith('$ for i'));assert.equal(log.trim().split('\n').length,5001);assert.equal(statSync(join(s.dir,r.log)).mode&0o777,0o600)
 assert.match(b.w.read(SP,s.id,r.log,{from:2500,lines:2}).text,/第 2499 行/)
})
test('记录有上限，刷屏的程序不会写满磁盘',unix,async t=>{const b=setup(t,{limits:{log:20000}}),s=b.shop(),r=await b.w.run(SP,s.id,{command:'yes 刷屏 | head -200000; echo 末尾'});assert.match(r.out,/末尾$/);assert.ok(statSync(join(s.dir,r.log)).size<21000)})

// ---------- keys ----------
test('遮住密钥：断在哪里、换成什么写法都认得出来',()=>{
 const V='k9/ab+C=x&"y z',s=scrubber({API_KEY:V,LONG:V+V}),b64=x=>Buffer.from(x).toString('base64'),seen=t=>/k9|ab\+C|x&"y/.test(t)
 for(const x of [V,encodeURIComponent(V),encodeURIComponent(V).replace(/%../g,m=>m.toLowerCase()),JSON.stringify(V),b64(V),b64('u:'+V),b64('us:'+V+'more'),b64(V).replace(/\+/g,'-').replace(/\//g,'_'),Buffer.from(V).toString('hex'),V+V])for(let i=0;i<=x.length;i++){const p=s.stream(),t=p.feed('前'+x.slice(0,i))+p.feed(x.slice(i)+'后')+p.flush();assert.ok(t.includes('（密钥 '),x+' @'+i+' '+t);assert.ok(!seen(t),t);assert.ok(t.startsWith('前')&&t.endsWith('后'),t)}
 const p=s.stream();let t='';for(const c of 'a '+V+' b '+V)t+=p.feed(c);t+=p.flush();assert.equal(t,'a （密钥 API_KEY） b （密钥 API_KEY）')
 const pem='-----BEGIN KEY-----\nAAAAB3NzaC1yc2EAAAADAQABAAABgQ\nQC7vbqajDhAzz9kTTIopqrstuv\n-----END KEY-----\n',q=scrubber({PEM:pem});assert.ok(!/AAAAB3|QC7vbq/.test(q.all(pem)+q.all(JSON.stringify(pem))+q.all(b64(pem))));assert.ok(!q.all(b64(pem)).includes(b64(pem).slice(30,60)))
 assert.equal(scrubber({}).all('x'),'x')
})
test('密钥：只有自己的工作间能用，哪里都看不到内容，收起后清掉，备份里没有',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop('甲'),n=w.open(SP,{name:'乙'}),V='q7Zt-boss/typed+this=42';assert.deepEqual(w.setSecrets(SP,s.id,{API_TOKEN:V}),['API_TOKEN'])
 for(const [v,re] of [[{A_KEY:'12345'},/太短/],[{PATH:'123456789'},/名字/],[{DYLD_INSERT_LIBRARIES:'123456789'},/名字/],[{'a b':'123456789'},/名字/]])assert.throws(()=>w.setSecrets(SP,s.id,v),e=>re.test(e.message)&&cn(e))
 const vault=join(b.data,'workshop-secrets.json');assert.equal(statSync(vault).mode&0o777,0o600);assert.deepEqual(w.get(SP,s.id).secrets,['API_TOKEN']);assert.deepEqual(w.get(SP,n.id).secrets,[])
 const live=[],r=await w.run(SP,s.id,{onOutput:x=>live.push(x),command:'echo "$API_TOKEN"; printf %s "$API_TOKEN" | base64; echo "${API_TOKEN:0:9}\\c"; for i in $(seq 0 ${#API_TOKEN}); do printf %s "${API_TOKEN:$i:1}"; sleep 0.005; done; echo; echo "$API_TOKEN" > leaked.txt; echo "fail $API_TOKEN" >&2; exit 2'})
 const v=await w.serve(SP,s.id,{command:'echo "key $API_TOKEN"; exec python3 -m http.server $PORT --bind 127.0.0.1'});w.note(SP,s.id,{what:'用了 '+V,ok:false,brief:V});w.writeEnv(SP,s.id,'app/.env',{OPENAI_KEY:{secret:'API_TOKEN'},PORT:'8080'})
 const bad=t=>t.includes(V)||t.includes(Buffer.from(V).toString('base64').slice(0,20)),texts=[r.out,live.join(''),v.out,w.serviceLog(SP,s.id,'web'),JSON.stringify(w.journal(SP,s.id)),JSON.stringify(w.read(SP,s.id,'leaked.txt')),JSON.stringify(w.read(SP,s.id,'app/.env')),JSON.stringify(await w.search(SP,s.id,{text:'token'})),JSON.stringify(await w.search(SP,s.id,{text:'boss'})),JSON.stringify(w.list(SP)),...readdirSync(join(s.dir,'.logs')).map(f=>readFileSync(join(s.dir,'.logs',f),'utf8'))]
 for(const x of texts)assert.ok(!bad(x),x.slice(0,300));assert.match(r.out,/（密钥 API_TOKEN）/);assert.equal(w.redact(SP,s.id,'a '+V),'a （密钥 API_TOKEN）')
 assert.ok(readFileSync(join(s.dir,'app/.env'),'utf8').includes(V),'写进配置文件的是真的');assert.equal(statSync(join(s.dir,'app/.env')).mode&0o777,0o600)
 assert.equal((await w.run(SP,n.id,{command:'echo "[$API_TOKEN]"; cat '+sq(vault)})).out.includes(V),false)
 const backups=createBackups({store:b.store}),f=await backups.create('manual');assert.ok(!readFileSync(join(backups.dir,f.name)).includes(V));assert.ok(!readFileSync(join(b.data,'studio.sqlite')).includes(V))
 assert.throws(()=>w.write(SP,s.id,'app/.env','OPENAI_KEY=（密钥 API_TOKEN）\n'),/占位/);assert.throws(()=>w.edit(SP,s.id,'app/.env',{old:'OPENAI_KEY=（密钥 API_TOKEN）',text:'x'}),/密钥/)
 const k=w.setSecrets(SP,s.id,{SECOND:'-----BEGIN K-----\r\nabcdefabcdef\r\n-----END K-----'});assert.deepEqual(k,['API_TOKEN','SECOND']);assert.deepEqual(w.setSecrets(SP,s.id,{SECOND:null}),['API_TOKEN'])
 await w.archive(SP,s.id);assert.ok(!readFileSync(vault,'utf8').includes(V));assert.ok(!b.logs.some(x=>bad(JSON.stringify(x))))
})

// ---------- services ----------
const http=(port,o='')=>`node -e "require('http').createServer((q,r)=>r.end('hi')).listen(${port}${o})"`
test('认出程序说的端口',()=>{
 for(const [text,want] of [['  ➜  Local:   http://localhost:5173/',5173],['Listening on port 3000',3000],['Server running at http://127.0.0.1:8080/',8080],['Serving HTTP on :: port 8000 (http://[::]:8000/) ...',8000],['* Running on http://0.0.0.0:5000',5000],['listening on 3000',3000],['server started on :9090',9090],['监听端口：7001',7001],['服务已启动，端口 7002',7002]])assert.equal(portsIn(text)[0],want,text)
 for(const text of ['compiled in 3000 ms','version 5.10','2026-12-26 done','fetching 8080 items'])assert.deepEqual(portsIn(text),[],text)
})
test('启动程序：给的端口、自己说的端口、不声不响的端口、只在新式地址上的端口',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop(),[p1,p2,p3]=[await free(),await free(100),await free(200)],get=async u=>(await fetch(u)).text()
 const [a,c,d,e]=await Promise.all([w.serve(SP,s.id,{name:'给的',command:http('process.env.PORT'),port:p1}),w.serve(SP,s.id,{name:'说的',command:`echo "ready - http://localhost:${p2}"; `+http(p2)}),w.serve(SP,s.id,{name:'不说的',command:http(p3)}),w.serve(SP,s.id,{name:'新式',command:http('process.env.PORT',",'::1'")})])
 assert.equal(a.service.port,p1);assert.equal(c.service.port,p2);assert.equal(d.service.port,p3);assert.equal(d.service.url,'http://127.0.0.1:'+p3);assert.match(e.service.url,/^http:\/\/localhost:/)
 for(const x of [a,c,d,e]){assert.equal(x.service.state,'running');assert.equal(await get(x.service.url),'hi')}
 assert.deepEqual(w.get(SP,s.id).services.map(x=>x.state),['running','running','running','running'])
 await assert.rejects(w.serve(SP,s.id,{name:'撞上',command:http(p1),port:p1}),x=>/正被「给的」用着/.test(x.message)&&cn(x));assert.equal(w.get(SP,s.id).services.length,4,'没有启动成的新程序不留下空名字')
})
test('端口被别的程序占着：说清楚，不去动它',unix,async t=>{
 const other=createServer((q,r)=>r.end('收银系统'));await new Promise(r=>other.listen(0,'127.0.0.1',r));t.after(()=>other.close());const port=other.address().port,b=setup(t,{ownPorts:()=>[4279]}),s=b.shop()
 await assert.rejects(b.w.serve(SP,s.id,{command:http(port),port}),/已经被这台电脑上别的程序占用/);await assert.rejects(b.w.serve(SP,s.id,{command:http(4279),port:4279}),/工作台自己在用/)
 const r=await b.w.serve(SP,s.id,{command:`echo http://localhost:${port}; `+http(port,",'127.0.0.1'")});assert.equal(r.service.state,'failed');assert.match(r.out,/EADDRINUSE/);assert.equal(await (await fetch('http://127.0.0.1:'+port)).text(),'收银系统')
})
test('程序没起来、中途停了、没有网页：都说得清楚',unix,async t=>{
 const b=setup(t,{limits:{quiet:900}}),{w}=b,s=b.shop(),r=await w.serve(SP,s.id,{command:'echo 缺少配置 DATABASE_URL; exit 3'});assert.equal(r.service.state,'failed');assert.match(r.out,/缺少配置 DATABASE_URL\n（.*退出码 3）/);assert.match(w.get(SP,s.id).services[0].last,/DATABASE_URL/)
 const z=await w.serve(SP,s.id,{name:'后台',command:'sleep 60 &'});assert.equal(z.service.state,'failed');assert.match(z.out,/前台/)
 const c=await w.serve(SP,s.id,{name:'会停',command:`node -e "require('http').createServer((q,r)=>{r.end('bye');console.error('内存不够');setTimeout(()=>process.exit(1),50)}).listen(process.env.PORT)"`});assert.equal(c.service.state,'running');await (await fetch(c.service.url)).text();assert.ok(await until(()=>w.get(SP,s.id).services.find(x=>x.name==='会停').state==='failed'));assert.match(w.get(SP,s.id).services.find(x=>x.name==='会停').last,/内存不够/);assert.match(w.serviceLog(SP,s.id,'会停'),/内存不够/)
 const q=await w.serve(SP,s.id,{name:'提醒',command:'while :; do echo 叮; sleep 1; done'});assert.equal(q.service.state,'running');assert.equal(q.service.url,'');assert.match(q.out,/没有打开网页端口/)
 const t0=Date.now(),n=await w.serve(SP,s.id,{name:'慢',command:'sleep 60',port:45871,seconds:1});assert.equal(n.service.state,'failed');assert.match(n.out,/45871 端口还没有打开/);assert.ok(Date.now()-t0<5000);assert.throws(()=>w.serviceLog(SP,s.id,'没有的'),cn)
})
test('停下、再启动、换命令、和工作台一起启动',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop(),a=await w.serve(SP,s.id,{command:http('process.env.PORT'),keep:true}),port=a.service.port,text=async()=>(await fetch('http://127.0.0.1:'+port)).text()
 assert.equal((await w.stopService(SP,s.id,'web')).service.state,'stopped');assert.equal(await open(port),false)
 const two=await Promise.all([w.startService(SP,s.id,'web'),w.startService(SP,s.id,'web')]);assert.deepEqual(two.map(x=>x.service.port),[port,port]);assert.equal(b.w.live(),1)
 const c=await w.serve(SP,s.id,{command:`node -e "require('http').createServer((q,r)=>r.end('new')).listen(${port})"`});assert.equal(c.service.port,port);assert.equal(await text(),'new');assert.equal(c.service.keep,true,'换命令不丢掉一起启动');assert.equal(w.live(),1)
 await w.serve(SP,s.id,{name:'临时',command:http('process.env.PORT')});await w.close();assert.equal(await open(port),false)
 const x=b.again();await x.start();const v=x.list(SP)[0].services;assert.deepEqual(v.map(y=>[y.name,y.state]),[['web','running'],['临时','stopped']]);assert.equal(await text(),'new')
 assert.equal(x.keepService(SP,s.id,'web',false).keep,false);await x.close();const y=b.again();await y.start();assert.equal(y.live(),0)
})
// What a real project did (Kutt): `app.listen(port)` and no setting for the address. On a shop's wifi everybody could open it.
test('程序没写监听哪里、或者写了所有地址，默认也只有这台电脑打得开',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop();writeFileSync(join(s.dir,'forms.cjs'),`const net=require('net'),http=require('http'),out=[],all=[
  x=>x.listen(0),x=>x.listen('0'),x=>x.listen(),x=>x.listen(()=>{}),x=>x.listen(0,()=>{}),x=>x.listen(0,undefined,()=>{}),x=>x.listen(0,'0.0.0.0'),x=>x.listen(0,'::',9,()=>{}),x=>x.listen(0,511,()=>{}),
  x=>x.listen({port:0}),x=>x.listen({port:0,host:'::',ipv6Only:true}),x=>x.listen(0,'127.0.0.1'),x=>x.listen(0,'localhost')]
 const sock=net.createServer().listen('./s.sock',()=>{let n=all.length
  for(const f of all){const x=net.createServer();x.on('error',e=>{console.log('ERR',e.message)});x.on('listening',()=>{out.push(x.address().address);if(!--n)http.createServer((q,r)=>r.end(JSON.stringify({out,sock:typeof sock.address()}))).listen(process.env.PORT)});f(x)}
 })`)
 const a=await w.serve(SP,s.id,{command:'node forms.cjs'});assert.equal(a.service.state,'running',a.out);const v=await (await fetch(a.service.url)).json()
 assert.equal(v.out.length,13);assert.deepEqual([...new Set(v.out)].filter(x=>x!=='::1'),['127.0.0.1']);assert.equal(v.sock,'string','本机的管道文件照旧')
 assert.deepEqual([a.service.lan,a.service.wide],['',false])
})
test('要给别的设备用的才对外开；没要求却开着的程序看得出来；重新启动后照旧',{skip:(win||!lanAddress())&&'这台电脑没有连局域网'},async t=>{
 const b=setup(t),{w}=b,s=b.shop(),near=lanAddress(),reach=port=>new Promise(ok=>{const x=connect(port,near),end=v=>{x.destroy();ok(v)};x.setTimeout(800,()=>end(false));x.once('connect',()=>end(true));x.once('error',()=>end(false))})
 const a=await w.serve(SP,s.id,{name:'只给自己',command:http('process.env.PORT')});assert.equal(await reach(a.service.port),false);assert.equal(a.service.lan,'')
 const c=await w.serve(SP,s.id,{name:'叫号屏',command:http('process.env.PORT'),lan:true,keep:true});assert.equal(await reach(c.service.port),true);assert.equal(c.service.lan,'http://'+near+':'+c.service.port);assert.equal(c.service.wide,true)
 // Not a Node program: the default does not reach it, so it has to be said.
 const p=await w.serve(SP,s.id,{name:'别的语言',command:'python3 -m http.server "$PORT"',seconds:30});assert.equal(p.service.state,'running',p.out);assert.deepEqual([p.service.lan,p.service.wide],['http://'+near+':'+p.service.port,false])
 assert.equal((await w.stopService(SP,s.id,'叫号屏')).service.lan,'');assert.equal((await w.startService(SP,s.id,'叫号屏')).service.wide,true);await w.close()
 const x=b.again();await x.start();const back=x.list(SP)[0].services.find(y=>y.name==='叫号屏');assert.equal(back.state,'running');assert.equal(await reach(back.port),true);assert.equal(back.lan,'http://'+near+':'+back.port)
 const d=await x.serve(SP,s.id,{name:'叫号屏',command:http('process.env.PORT'),lan:false});assert.equal(d.service.lan,'');assert.equal(await reach(d.service.port),false)
})

// ---------- files ----------
test('文件：出不去，链接不跟，二进制和太大的说清楚',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop(),out=join(b.root,'outside');mkdirSync(out);writeFileSync(join(out,'a.txt'),'外面')
 symlinkSync(join(out,'a.txt'),join(s.dir,'eye'));symlinkSync(out,join(s.dir,'way'));symlinkSync('/nowhere/x',join(s.dir,'dead'))
 for(const p of ['../../../Documents/客户.txt','/etc/passwd','a/../../x','eye','way/a.txt','way/new.txt','~/../../x','dead',join(b.home,'Documents','客户.txt'),''])for(const f of [()=>w.read(SP,s.id,p),()=>w.write(SP,s.id,p,'x'),()=>w.edit(SP,s.id,p,{old:'外面',text:'改'}),()=>w.writeEnv(SP,s.id,p,{A:'1'}),()=>w.deliver(SP,s.id,p),()=>w.openFile(SP,s.id,p)])assert.throws(f,e=>cn(e),p+' '+f)
 for(const d of ['way','..','/etc']){assert.throws(()=>w.tree(SP,s.id,{dir:d}),cn);await assert.rejects(w.search(SP,s.id,{text:'外',dir:d}),cn)}
 assert.deepEqual(readdirSync(out),['a.txt']);assert.equal(readFileSync(join(out,'a.txt'),'utf8'),'外面');assert.throws(()=>w.write(SP,s.id,'.logs/x','x'),/记录/)
 writeFileSync(join(s.dir,'pic.png'),Buffer.from([137,80,78,71,0,0,1]));assert.throws(()=>w.read(SP,s.id,'pic.png'),/不是文字文件/);writeFileSync(join(s.dir,'gbk.csv'),Buffer.from([0xbf,0xcd,0xbb,0xa7,0x0a]));const g=w.read(SP,s.id,'gbk.csv');assert.equal(g.text,'客户');assert.equal(g.encoding,'GBK');assert.throws(()=>w.edit(SP,s.id,'gbk.csv',{old:'客户',text:'x'}),/编码/)
 if(!win){execFileSync('mkfifo',[join(s.dir,'pipe')]);assert.throws(()=>w.read(SP,s.id,'pipe'),/普通文件/)}
 assert.throws(()=>w.read(SP,s.id,'没有.txt'),/没有「没有.txt」/);assert.throws(()=>w.read(SP,s.id,'.home'),/文件夹/)
})
test('文件被换成链接的那一瞬间也不会写到外面',macOnly,async t=>{
 // A program inside swaps a folder for a link as fast as it can while the workbench writes into it.
 const b=setup(t),{w}=b,s=b.shop(),out=join(b.root,'outside');mkdirSync(out);writeFileSync(join(out,'f.txt'),'外面')
 const p=w.run(SP,s.id,{seconds:20,command:`python3 - <<'P'
import os,time
e=time.time()+2.5
while time.time()<e:
 try:
  os.path.islink('d') and os.unlink('d') or os.path.isdir('d') and os.rename('d','d%d'%time.time_ns())
  os.symlink(${JSON.stringify(out)},'d');os.unlink('d');os.mkdir('d');open('d/f.txt','w').write('里面')
 except OSError: pass
P`});let done=0,seen=0
 for(const e=Date.now()+2300;Date.now()<e;){for(let i=0;i<20;i++){try{w.write(SP,s.id,'d/f.txt','写的');done++}catch{}try{if(w.read(SP,s.id,'d/f.txt').text==='外面')seen++}catch{}}await nap(1)}
 await p;assert.ok(done>20,'写成的次数太少：'+done);assert.equal(seen,0);assert.deepEqual(readdirSync(out),['f.txt']);assert.equal(readFileSync(join(out,'f.txt'),'utf8'),'外面')
})
test('看、找、写、改',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop();w.write(SP,s.id,'app/main.py','import os\nport = 80\nprint("hi")\nname = "a"\nname2 = "a"\n');w.write(SP,s.id,'run.sh','#!/bin/sh\necho 1\n');mkdirSync(join(s.dir,'node_modules/x'),{recursive:true});writeFileSync(join(s.dir,'node_modules/x/i.js'),'port = 80')
 assert.equal(statSync(join(s.dir,'run.sh')).mode&0o111,0o111);const v=w.tree(SP,s.id);assert.deepEqual(v.files.map(x=>x.split('  ')[0]),['app/','app/main.py','node_modules/（没有展开）','run.sh']);assert.deepEqual(w.tree(SP,s.id,{dir:'app',depth:1}).files.length,1)
 const r=w.read(SP,s.id,'app/main.py',{from:2,lines:2});assert.deepEqual([r.text,r.from,r.to,r.total],['port = 80\nprint("hi")',2,3,5]);assert.equal(w.read(SP,s.id,join(s.dir,'app/main.py')).total,5)
 const got=await w.search(SP,s.id,{text:'PORT ='});assert.deepEqual(got.hits,[{path:'app/main.py',line:2,text:'port = 80'}]);assert.match(got.not_searched,/^node_modules 里没有找/)
 assert.deepEqual(await w.search(SP,s.id,{text:'port =',dir:'app/main.py'}),{hits:got.hits});assert.deepEqual((await w.search(SP,s.id,{text:'port',dir:'node_modules/x'})).hits.map(h=>h.path),['node_modules/x/i.js'])
 assert.deepEqual(w.edit(SP,s.id,'app/main.py',{old:'port = 80',text:'port = $& 8080'}),{path:'app/main.py',count:1});assert.match(readFileSync(join(s.dir,'app/main.py'),'utf8'),/port = \$& 8080\n/)
 assert.throws(()=>w.edit(SP,s.id,'app/main.py',{old:'print("hello")',text:''}),/最接近的是第 3 行：print\("hi"\)/);assert.throws(()=>w.edit(SP,s.id,'app/main.py',{old:'"a"',text:'"b"'}),/2 次（第 4、5 行）/);assert.equal(w.edit(SP,s.id,'app/main.py',{old:'"a"',text:'"b"',all:true}).count,2)
 writeFileSync(join(s.dir,'win.txt'),'a\r\nb\r\nc\r\n',{mode:0o755});w.edit(SP,s.id,'win.txt',{old:'a\nb',text:'x\ny'});assert.equal(readFileSync(join(s.dir,'win.txt'),'utf8'),'x\r\ny\r\nc\r\n');assert.equal(statSync(join(s.dir,'win.txt')).mode&0o777,0o755);assert.ok(!readdirSync(s.dir).some(f=>f.endsWith('.part')))
 writeFileSync(join(s.dir,'.env'),'# 说明\nexport A=1\nB="旧"\nA=2\nC=3',{mode:0o644});w.writeEnv(SP,s.id,'.env',{A:'新 值',D:"it's $5",B:'plain'});assert.equal(readFileSync(join(s.dir,'.env'),'utf8'),'# 说明\nexport A=\'新 值\'\nB=plain\nC=3\nD="it\'s \\$5"\n');assert.equal(statSync(join(s.dir,'.env')).mode&0o777,0o600);assert.throws(()=>w.writeEnv(SP,s.id,'.env',{A:{secret:'NOPE'}}),/还没有填「NOPE」/)
 assert.equal(w.bring(SP,s.id,{name:'../../十二月 销售.csv',bytes:Buffer.from('a,b')}),'in/十二月 销售.csv');assert.equal(w.bring(SP,s.id,{name:'十二月 销售.csv',bytes:Buffer.from('c')}),'in/十二月 销售-2.csv')
 const f=w.openFile(SP,s.id,'in/十二月 销售.csv'),parts=[];for await(const x of f.stream)parts.push(x);assert.equal(Buffer.concat(parts).toString(),'a,b');assert.deepEqual(w.deliver(SP,s.id,'in/十二月 销售.csv'),{name:'十二月 销售.csv',size:3,path:'in/十二月 销售.csv'});assert.throws(()=>w.deliver(SP,s.id,'app'),/打包/)
 // Large folders and long files stay readable.
 for(let i=0;i<450;i++)writeFileSync(join(s.dir,'app','f'+i),'');assert.match(w.tree(SP,s.id).more,/还有 \d+ 项/);w.write(SP,s.id,'long.txt',('字'.repeat(99)+'\n').repeat(1000));const long=w.read(SP,s.id,'long.txt',{lines:2000});assert.ok(long.text.length<=20000);assert.equal(long.to,long.text.split('\n').length);assert.match(long.more,/后面还有/)
})

// ---------- which workshops ----------
test('工作间：起名、找到、记下做过的事、收起',unix,async t=>{
 const b=setup(t),{w}=b;assert.ok(!existsSync(join(b.home,'StudioApps')),'没用到时不建文件夹')
 const a=b.shop('客户问卷',{source:'https://github.com/x/Survey_App.git'}),c=b.shop('Survey App'),d=b.shop('叫号屏');assert.match(a.id,/^ws_/);assert.match(a.dir,/\/work\/survey-app$/);assert.match(c.dir,/\/survey-app-2$/);assert.match(d.dir,/\/work-[a-f0-9]{6}$/);assert.equal(lstatSync(a.dir).mode&0o777,0o700)
 assert.equal(w.get(SP,'问卷').id,a.id);assert.equal(w.get(SP,'survey app').id,c.id);assert.equal(w.get(SP,a.id).name,'客户问卷');assert.equal(w.get(SP,'没有'),null);assert.equal(w.get('demo',a.id),null);assert.equal(w.get(SP,''),null);await assert.rejects(w.run('demo',a.id,{command:'true'}),cn)
 assert.throws(()=>b.shop('客户问卷'),/已经有一个叫/);for(let i=0;i<205;i++)w.note(SP,a.id,{what:'第 '+i+' 步',ok:i%2===0,brief:''});const j=w.journal(SP,a.id,3);assert.deepEqual(j.map(x=>x.what),['第 202 步','第 203 步','第 204 步']);assert.equal(j[1].ok,false);assert.equal(b.store.db.prepare('SELECT COUNT(*) AS n FROM brain_workshop_steps WHERE shop=?').get(a.id).n,200)
 assert.equal(w.list(SP)[0].id,a.id,'刚用过的在最前');const v=await w.serve(SP,a.id,{command:http('process.env.PORT')}),r=await w.archive(SP,a.id);assert.ok(r.to.startsWith(join(b.home,'StudioApps','Archived','survey-app-')));assert.ok(existsSync(join(r.to,'.logs')));assert.ok(!existsSync(a.dir));assert.equal(await open(v.service.port),false);assert.equal(w.get(SP,a.id),null)
})
test('换电脑恢复备份：文件夹不在的照实说，别人的同名文件夹不认，改过的位置不听',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop('留言板',{source:'https://example.com/guestbook'}),k=b.shop('收银');await w.run(SP,s.id,{command:'echo 1',what:'试一下'});await w.serve(SP,k.id,{command:http('process.env.PORT'),keep:true});const backups=createBackups({store:b.store}),f=await backups.create('manual');await w.close()
 b.store.db.exec('DELETE FROM brain_workshops');await backups.restore(f.name);renameSync(s.dir,join(b.root,'elsewhere'));mkdirSync(join(s.dir,'.logs'),{recursive:true});writeFileSync(join(s.dir,'.logs','.id'),'ws_other')
 const x=b.again();assert.equal(x.get(SP,'收银').missing,undefined);const m=x.get(SP,'留言板');assert.equal(m.missing,true);assert.equal(x.journal(SP,m.id).at(-1).what,'试一下')
 for(const go of [()=>x.run(SP,m.id,{command:'true'}),()=>x.serve(SP,m.id,{command:'true'}),async()=>x.read(SP,m.id,'a'),async()=>x.write(SP,m.id,'a','b'),()=>x.provide(SP,m.id,{tool:'node'})])await assert.rejects(go(),e=>/不在这台电脑上了/.test(e.message)&&cn(e))
 rmSync(k.dir,{recursive:true,force:true});await x.start();assert.equal(x.live(),0);assert.deepEqual(await x.archive(SP,m.id),{to:''});assert.ok(existsSync(join(s.dir,'.logs','.id')),'不是它的文件夹不动')
 b.store.db.prepare('UPDATE brain_workshops SET slug=? WHERE id=?').run('../../Documents',k.id);assert.equal(x.get(SP,'收银').missing,true);await assert.rejects(x.run(SP,k.id,{command:'true'}),cn)
})

// ---------- toolchains ----------
const PLAT={darwin:'darwin',linux:'linux'}[process.platform]+'-'+process.arch,KEY=mac?'osx-'+process.arch+'-tar':'linux-'+process.arch
const TRIPLE={'darwin-arm64':'aarch64-apple-darwin','darwin-x64':'x86_64-apple-darwin','linux-x64':'x86_64-unknown-linux-gnu','linux-arm64':'aarch64-unknown-linux-gnu'}[PLAT]
// A tiny copy of the official sites. `down` lists hosts that do not answer, `bad` archives that arrive changed.
async function world(t,root){
 const dir=join(root,'world'),files=new Map(),asked=[],set={down:new Set(),bad:new Set(),to:new Map()};mkdirSync(dir)
 const pack=(name,make)=>{const d=join(dir,name.replace(/\W/g,'_'));mkdirSync(d);make(d);const f=d+'.tgz';execFileSync('tar',['-czf',f,'-C',d,...readdirSync(d)]);return readFileSync(f)},exe=(p,text)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,'#!/bin/sh\n'+text+'\n',{mode:0o755})},sha=(b,a='sha256',e='hex')=>createHash(a).update(b).digest(e)
 for(const v of ['24.1.0','22.9.0']){
  const name=`node-v${v}-${PLAT}`,b=pack(name,d=>{exe(join(d,name,'bin','node'),`case "$1" in --version) echo v${v};; *) echo "fake node $@";; esac`);exe(join(d,name,'bin','npm'),'echo 11.0.0')})
  for(const base of ['nodejs.org/dist/','npmmirror.com/mirrors/node/']){files.set(base+`v${v}/${name}.tar.gz`,b);files.set(base+`v${v}/SHASUMS256.txt`,`${'0'.repeat(64)}  node-v${v}.tar.gz\n${sha(b)}  ${name}.tar.gz\n`)}
 }
 const index=JSON.stringify([{version:'v25.0.0',lts:false,files:[KEY]},{version:'v24.1.0',lts:'Krypton',files:[KEY]},{version:'v24.0.0',lts:'Krypton',files:['src']},{version:'v22.9.0',lts:'Jod',files:[KEY]}]);for(const base of ['nodejs.org/dist/','npmmirror.com/mirrors/node/'])files.set(base+'index.json',index)
 const uv=pack('uv',d=>exe(join(d,'uv-'+TRIPLE,'uv'),'case "$1" in --version) echo "uv 0.9.18";; python) d="$UV_PYTHON_INSTALL_DIR/cpython-3.12.7-test"; mkdir -p "$d/bin"; printf "#!/bin/sh\\necho Python 3.12.7" > "$d/bin/python3"; chmod +x "$d/bin/python3"; echo "$UV_PYTHON_INSTALL_MIRROR" > "$d/m"; touch '+sq(join(root,'uv-was-out'))+' 2>/dev/null; exit 0;; esac')),rel='github.com/astral-sh/uv/releases/'
 set.to.set(rel+'latest','https://github.com/astral-sh/uv/releases/tag/0.9.18');set.to.set(rel+`download/0.9.18/uv-${TRIPLE}.tar.gz`,'https://release-assets.githubusercontent.com/uv.tgz');files.set('release-assets.githubusercontent.com/uv.tgz',uv);files.set(rel+`download/0.9.18/uv-${TRIPLE}.tar.gz.sha256`,sha(uv)+' *uv.tar.gz\n')
 const pnpm=pack('pnpm',d=>{exe(join(d,'package','bin','pnpm.cjs'),'echo pnpm 10.2.0');writeFileSync(join(d,'package','package.json'),JSON.stringify({name:'pnpm',version:'10.2.0',bin:{pnpm:'bin/pnpm.cjs',evil:'../../x'}}))}),meta=JSON.stringify({version:'10.2.0',dist:{integrity:'sha512-'+sha(pnpm,'sha512','base64')}});for(const h of ['registry.npmjs.org','registry.npmmirror.com']){files.set(h+'/pnpm/latest',meta);files.set(h+'/pnpm/latest-10',meta);files.set(h+'/pnpm/-/pnpm-10.2.0.tgz',pnpm)}
 // As it is since version 12: stand-ins that would load the program on first use, and the program in a package of its own.
 const part='@pnpm/exe.'+PLAT,stub=pack('pnpm12',d=>{for(const n of ['pnpm','pnpx'])exe(join(d,'package',n),'touch "$(dirname "$0")/got" && echo pnpm 12.3.0');writeFileSync(join(d,'package','package.json'),JSON.stringify({name:'pnpm',version:'12.3.0',bin:{pnpm:'pnpm',pnpx:'pnpx'}}))}),core=pack('core12',d=>exe(join(d,'package','pnpm'),'echo the real 12.3.0')),told=(b,more)=>JSON.stringify({version:'12.3.0',dist:{integrity:'sha512-'+sha(b,'sha512','base64')},...more})
 for(const h of ['registry.npmjs.org','registry.npmmirror.com']){files.set(h+'/pnpm/12.3.0',told(stub,{optionalDependencies:{[part]:'12.3.0'}}));files.set(h+'/pnpm/-/pnpm-12.3.0.tgz',stub);files.set(h+'/'+part+'/12.3.0',told(core));files.set(h+'/'+part+'/-/exe.'+PLAT+'-12.3.0.tgz',core)}
 const old=pack('pnpm9',d=>{exe(join(d,'package','bin','pnpm.cjs'),'exit 1');writeFileSync(join(d,'package','package.json'),JSON.stringify({name:'pnpm',version:'9.9.9',bin:{pnpm:'bin/pnpm.cjs'}}))});for(const h of ['registry.npmjs.org','registry.npmmirror.com']){files.set(h+'/pnpm/9.9.9',JSON.stringify({version:'9.9.9',dist:{integrity:'sha512-'+sha(old,'sha512','base64')}}));files.set(h+'/pnpm/-/pnpm-9.9.9.tgz',old)}
 const server=createServer((q,r)=>{const k=q.url.slice(1);if(set.to.has(k)){r.writeHead(302,{location:set.to.get(k)});return r.end()}let b=files.get(k);if(!b){r.writeHead(404);return r.end()}if(set.bad.has(k)){b=Buffer.from(b);b[b.length-1]^=1}r.end(b)});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
 set.fetch=async(url,o)=>{const u=new URL(url);asked.push(u.hostname+u.pathname);if(set.down.has(u.hostname))throw TypeError('fetch failed');return fetch('http://127.0.0.1:'+server.address().port+'/'+u.hostname+u.pathname,o)}
 return Object.assign(set,{asked})
}
const kitBench=async t=>{let net;const b=setup(t,{fetch:(...a)=>net.fetch(...a)});net=await world(t,b.root);return {...b,net}}
test('运行环境：核对过才用，几个工作间共用一份，用的是装上的那一个',unix,async t=>{
 const b=await kitBench(t),{w,net}=b,s=b.shop('甲'),n=b.shop('乙'),said=[],get=(id,o)=>w.provide(SP,id,o)
 const [x,y]=await Promise.all([get(s.id,{tool:'node',onOutput:v=>said.push(v)}),get(n.id,{tool:'npm'})]);assert.deepEqual([x.tool,x.version,x.from],['node','24.1.0','nodejs.org']);assert.equal(y.version,'24.1.0');assert.equal(net.asked.filter(u=>u.endsWith('.tar.gz')).length,1,'同时要也只下载一次');assert.match(said.join(''),/正在下载 Node 24\.1\.0/)
 assert.deepEqual(w.get(SP,s.id).tools,['node 24.1.0']);assert.equal((await w.run(SP,s.id,{command:'node --version; npm; echo x > "$(dirname "$(which node)")/hack"'})).out.split('\n').slice(0,2).join(),'v24.1.0,11.0.0');assert.ok(!existsSync(join(b.home,'StudioApps/tools/node-24.1.0/bin/hack')),'共用的一份谁也改不了')
 assert.equal((await get(s.id,{tool:'node',version:'>=22 '.trim()})).version,'22.9.0');assert.equal((await w.run(SP,s.id,{command:'node --version'})).out,'v22.9.0');assert.deepEqual(w.get(SP,s.id).tools,['node 22.9.0'])
 const before=net.asked.length;assert.equal((await get(n.id,{tool:'node',version:'v22.9.0'})).from,'这台电脑上已经有了');assert.equal(net.asked.length,before)
 const p=await get(s.id,{tool:'pnpm',version:'10'});assert.deepEqual([p.version,p.from],['10.2.0','npmjs.org']);assert.equal((await w.run(SP,s.id,{command:'pnpm; ls -A "$(dirname "$(which pnpm)")"'})).out,'pnpm 10.2.0\npnpm')
 await get(n.id,{tool:'pnpm',version:'10'});assert.equal((await w.run(SP,n.id,{command:'pnpm'})).out,'pnpm 10.2.0','第二个工作间用现成的那一份也找得到')
 assert.equal((await get(s.id,{tool:'pnpm',version:'12.3.0'})).version,'12.3.0');assert.equal((await w.run(SP,s.id,{command:'pnpm; pnpx'})).out,'the real 12.3.0\nthe real 12.3.0','装好就是真的程序，不用第一次用的时候再下载')
 await assert.rejects(get(s.id,{tool:'pnpm',version:'9.9.9'}),/用不起来/);assert.ok(!existsSync(join(b.home,'StudioApps/tools/pnpm-9.9.9')),'跑不起来的不算装好');net.bad.add('registry.npmjs.org/@pnpm/exe.'+PLAT+'/-/exe.'+PLAT+'-12.3.0.tgz');rmSync(join(b.home,'StudioApps/tools/pnpm-12.3.0'),{recursive:true});await assert.rejects(get(n.id,{tool:'pnpm',version:'12.3.0'}),/校验对不上/);net.bad.clear()
 const u=await get(s.id,{tool:'uv'});assert.deepEqual([u.version,u.from],['0.9.18','GitHub']);const py=await get(s.id,{tool:'python3',version:'3.12'});assert.equal(py.version,'3.12.7');assert.equal((await w.run(SP,s.id,{command:'python3; uv --version'})).out,'Python 3.12.7\nuv 0.9.18');if(mac)assert.ok(!existsSync(join(b.root,'uv-was-out')),'安装程序自己也在隔离里')
 assert.equal((await w.facts()).has.uv,'0.9.18');assert.ok(!readdirSync(join(b.home,'StudioApps/tools')).some(f=>f.startsWith('.new-')));for(const [v,re] of [[{tool:'docker'},/现成能装的只有/],[{tool:'node',version:'新的'},/版本要写成/],[{tool:'node',version:'19'},/没有能在这台电脑上用的/]])await assert.rejects(get(s.id,v),e=>re.test(e.message)&&cn(e))
 assert.ok(w.journal(SP,s.id).some(j=>j.what==='装了 Node 24.1.0'&&j.ok))
})
test('运行环境：不写版本就照项目里写明的来，那个版本装不了才用平常的',unix,async t=>{
 const b=await kitBench(t),{w,net}=b;let n=0
 for(const [files,version,by] of [[{'app/Dockerfile':'# node:18\nARG x\nFROM --platform=linux/amd64 docker.io/library/node:22-alpine AS build\n'},'22.9.0','Dockerfile'],[{'.nvmrc':'v22\n','Dockerfile':'FROM node:24'},'22.9.0','.nvmrc'],[{'app/package.json':'{"engines":{"node":"^22.1"}}'},'22.9.0','package.json'],
  [{'app/package.json':'{"engines":{"node":">=18"}}'},'24.1.0',undefined],[{'.nvmrc':'lts/*'},'24.1.0',undefined],[{'app/Dockerfile':'FROM node:12'},'24.1.0',undefined],[{'app/package.json':'不是 JSON','node_modules/x/Dockerfile':'FROM node:22'},'24.1.0',undefined],[{},'24.1.0',undefined]]){
  const s=b.shop('项目'+ ++n);for(const [f,text] of Object.entries(files)){mkdirSync(dirname(join(s.dir,f)),{recursive:true});writeFileSync(join(s.dir,f),text)}
  const v=await w.provide(SP,s.id,{tool:'npm'});assert.deepEqual([v.version,v.by],[version,by],JSON.stringify(files))
 }
 const s=b.shop('写明了版本');writeFileSync(join(s.dir,'.nvmrc'),'22');const v=await w.provide(SP,s.id,{tool:'node',version:'24'});assert.deepEqual([v.version,v.by],['24.1.0',undefined])
 net.down.add('nodejs.org');net.down.add('npmmirror.com');rmSync(join(b.home,'StudioApps/tools/node-22.9.0'),{recursive:true});await assert.rejects(w.provide(SP,s.id,{tool:'node'}),/国内镜像都试过了/)
})
test('运行环境：官网不通换国内镜像，被改过的不用，不认识的网站不去',unix,async t=>{
 const b=await kitBench(t),{w,net}=b,s=b.shop(),tools=join(b.home,'StudioApps/tools'),none=()=>assert.deepEqual(readdirSync(tools).filter(f=>!/^\.(bin|own)$/.test(f)),[])
 net.bad.add(`nodejs.org/dist/v24.1.0/node-v24.1.0-${PLAT}.tar.gz`);await assert.rejects(w.provide(SP,s.id,{tool:'node'}),/校验对不上/);none();net.bad.clear();assert.deepEqual(w.get(SP,s.id).tools,[])
 net.to.set('github.com/astral-sh/uv/releases/latest','https://evil.example/uv');await assert.rejects(w.provide(SP,s.id,{tool:'uv'}));assert.ok(!net.asked.some(u=>u.startsWith('evil')));net.to.set(`nodejs.org/dist/v24.1.0/node-v24.1.0-${PLAT}.tar.gz`,'https://evil.example/x');await assert.rejects(w.provide(SP,s.id,{tool:'node'}),/不认识的网站/);assert.ok(!net.asked.some(u=>u.startsWith('evil')));none();net.to.delete(`nodejs.org/dist/v24.1.0/node-v24.1.0-${PLAT}.tar.gz`)
 net.down.add('nodejs.org');net.down.add('npmmirror.com');await assert.rejects(w.provide(SP,s.id,{tool:'node'}),e=>/国内镜像都试过了/.test(e.message)&&cn(e));net.down.delete('npmmirror.com');assert.equal((await w.provide(SP,s.id,{tool:'node'})).from,'国内镜像 npmmirror.com')
 // Without any connection what is already here still counts.
 net.down.add('npmmirror.com');assert.equal((await w.provide(SP,s.id,{tool:'node'})).version,'24.1.0');const ac=new AbortController();ac.abort();await assert.rejects(w.provide(SP,s.id,{tool:'pnpm',signal:ac.signal}),/已停止/)
})

// ---------- walls, second round: the kernel's side doors ----------
test('隔离：读不到别的程序的参数、环境和优先级，拿不到机器序列号、系统共享内存，开不了 launchctl',macOnly,async t=>{
 const b=setup(t),s=b.shop()
 // A program of the boss carrying a secret in its environment and on its command line.
 const v=spawn('/usr/bin/python3',['-c','import time;time.sleep(50)','CANARY-ARGVAL'],{env:{PATH:'/usr/bin:/bin',CANARY_ENV:'CANARY-ENVVAL'},stdio:'ignore'});t.after(()=>v.kill('SIGKILL'))
 await until(()=>!gone(v.pid))
 const nice=()=>execFileSync('/bin/ps',['-o','nice=','-p',String(v.pid)],{encoding:'utf8'}).trim(),was=nice()
 const r=await b.w.run(SP,s.id,{seconds:20,command:`
  echo "A=$(sysctl kern.procargs2.${v.pid} 2>&1 | tr -d '\\0' | grep -c CANARY)"
  echo "B=$(ps -E -p ${v.pid} 2>&1 | grep -c CANARY)"
  echo "C=$(renice 19 -p ${v.pid} 2>&1; renice -n -5 -p ${v.pid} 2>&1)"
  echo "D=$(ioreg -rd1 -c IOPlatformExpertDevice 2>&1 | grep -c IOPlatformSerialNumber)"
  echo "E=$(python3 -c "import ctypes,os;l=ctypes.CDLL(None,use_errno=True);print(any(l.shm_open(n,0,0)>=0 for n in (b'apple.cfprefs.501v1',b'apple.cfprefs.daemonv1',b'com.apple.AppleDatabaseChanged')))" 2>&1)"
  echo "F=$(launchctl list 2>&1 | head -1; launchctl submit -l x.$$ -- /usr/bin/true 2>&1 | head -1)"
 `})
 assert.ok(!/CANARY/.test(r.out),'别的程序的参数或环境被读到了：'+r.out)
 const m=Object.fromEntries(r.out.trim().split('\n').map(l=>l.split('=')))
 assert.equal(m.A,'0','读到了别的程序的启动参数/环境');assert.equal(m.B,'0')
 assert.match(m.C,/not permitted|denied|No such|设置/i);assert.equal(nice(),was,'改了别的程序的优先级');assert.equal(m.D,'0','读到了机器序列号')
 assert.match(m.E,/False/,'打开了系统的共享内存');assert.match(m.F,/not permitted|Operation|找不到|No such/i,'能调用 launchctl')
 assert.ok(!gone(v.pid),'别的程序被动到了')
})

// ---------- processes, second round: ending what was left without touching anybody else ----------
test('守护的那个程序被关掉时，从外面清理留下的；这时别人刚打开的程序不会被冻住或关掉',macOnly,async t=>{
 const b=setup(t),s=b.shop(),dir=realpathSync(s.dir);let busy=true;const strangers=[]
 // Programs of somebody else, born all the time. Once a clean-up froze one of them for good.
 const born=async()=>{while(busy)strangers.push(await new Promise(ok=>{const kid=spawn('/bin/echo',['1'],{stdio:'ignore'}),clock=setTimeout(()=>{kid.kill('SIGKILL');ok('stuck')},8000);kid.once('exit',(code,sig)=>{clearTimeout(clock);ok(sig||code)})}))}
 const others=Array.from({length:6},born),long=spawn('/bin/sleep',['60'],{stdio:'ignore'});t.after(()=>long.kill('SIGKILL'))
 for(let i=0;i<5;i++){rmSync(join(dir,'pid'),{force:true});await b.w.run(SP,s.id,{command:DAEMON+'; kill -9 0',seconds:20});const pid=Number(readFileSync(join(dir,'pid'),'utf8'));assert.ok(await until(()=>gone(pid),6000),'留下的程序没有清掉')}
 busy=false;await Promise.all(others);assert.ok(strangers.length>100);assert.deepEqual([...new Set(strangers)],[0]);assert.equal(long.exitCode??long.signalCode,null)
 assert.match(execFileSync('ps',['-o','stat=','-p',String(long.pid)],{encoding:'utf8'}),/^S/)
})
test('不停再开帮手、不理会停止信号的后台程序：最后开的那个也不留下',macOnly,async t=>{
 const b=setup(t),s=b.shop(),dir=realpathSync(s.dir)
 // Everybody writes down its number and ends by itself after a while, whatever happens here.
 writeFileSync(join(dir,'boss.py'),`import os,signal,time
def note():
 f=os.open('pids',os.O_WRONLY|os.O_APPEND|os.O_CREAT);os.write(f,b'%d\\n'%os.getpid())
if os.fork():os._exit(0)
os.setsid();signal.signal(signal.SIGTERM,signal.SIG_IGN);note();end=time.time()+12
while time.time()<end:
 if os.fork()==0:
  os.setsid();note();time.sleep(15);os._exit(0)
 time.sleep(.01)
`)
 for(let i=0;i<3;i++){
  rmSync(join(dir,'pids'),{force:true});assert.match((await b.w.run(SP,s.id,{command:'python3 boss.py; while [ ! -s pids ]; do sleep .02; done'})).out,/后台/);await nap(200)
  const pids=readFileSync(join(dir,'pids'),'utf8').trim().split('\n').map(Number);assert.ok(pids.length>5);assert.deepEqual(pids.filter(p=>!gone(p)),[])
 }
 assert.ok(!b.logs.some(a=>/workshop-(left|sweep)/.test(a[0]||'')),'不用查整台电脑')
})
test('干净的命令不会被说成留下了后台程序，也不去查整台电脑',unix,async t=>{
 const b=setup(t),s=b.shop(),warn0=b.logs.length,t0=Date.now();let said=0
 for(let i=0;i<8;i++){const r=await b.w.run(SP,s.id,{command:'ls | wc -l'});if(/后台/.test(r.out))said++}
 assert.equal(said,0);assert.ok((Date.now()-t0)/8<300);assert.ok(!b.logs.slice(warn0).some(a=>/workshop-(left|sweep)/.test(a[1]||'')))
})
test('磁盘快满了：正在写的命令停下来，说清楚，不等它把盘写满',unix,async t=>{
 const b=setup(t,{limits:{room:2**60,ate:16*1024*1024}}),s=b.shop()   // room huge: any workshop counts as low on space
 const r=await b.w.run(SP,s.id,{command:'for i in $(seq 1 40); do dd if=/dev/zero of=big$i bs=1m count=20 2>/dev/null; sleep .3; done; echo 不该到这里',seconds:40})
 assert.match(r.out,/磁盘/);assert.ok(!r.out.includes('不该到这里'),'没有及时停下');assert.equal(r.exit===0,false)
 assert.ok(b.w.journal(SP,s.id).some(j=>!j.ok&&/磁盘/.test(j.brief)))
})

// ---------- keys, second round: a key spelled sideways ----------
test('遮住密钥：十六进制表、分行、加空格、转义、拼接，各种写法都认出来',()=>{
 const V='sk-proj-Zx81/kQ+7Yb2_mN4tRw9LpD3',s=scrubber({API_KEY:V})
 const bits=V.slice(3,20),b=Buffer.from(V),hex=b.toString('hex')
 const xxd=(()=>{let o='';for(let i=0;i<b.length;i+=16){const row=b.subarray(i,i+16);o+=i.toString(16).padStart(8,'0')+': '+[...row].map(c=>c.toString(16).padStart(2,'0')).join('').replace(/(....)/g,'$1 ').trim()+'  '+[...row].map(c=>c>=32&&c<127?String.fromCharCode(c):'.').join('')+'\n'}return o})()
 const forms=[
  V,                                                        // plain
  V.replace(/(.{9})/g,'$1\n'),                              // folded onto several lines
  [...V].join(' '),                                         // a space between every letter
  hex,                                                      // one long hex run
  hex.replace(/(..)/g,'$1 ').trim(),                        // hex pairs with spaces (od)
  hex.replace(/(..)/g,'$1:').replace(/:$/,''),              // hex with colons
  xxd,                                                      // a full xxd dump, offsets and ascii gutter and all
  [...b].map(c=>'0x'+c.toString(16).padStart(2,'0')).join(', '),   // a C array
  [...b].map(c=>'\\x'+c.toString(16).padStart(2,'0')).join(''),    // \x escapes
  encodeURIComponent(V),                                    // percent-encoded
  'prefix-moves-it '+Buffer.from('zz'+V).toString('base64'),// base64 at an offset
  JSON.stringify(V)                                         // json, with the slash escaped
 ]
 for(const f of forms){const out=s.all(f);assert.ok(!out.includes(bits),'没遮住：'+f.slice(0,40)+' -> '+out.slice(0,60));assert.ok(/（密钥 API_KEY）/.test(out),'没认出：'+f.slice(0,40))}
 // The line count of a block is kept, so numbers in a report still line up.
 const folded=V.replace(/(.{9})/g,'$1\n');assert.equal(s.all('a\n'+folded+'\nb').split('\n').length,('a\n'+folded+'\nb').split('\n').length)
 assert.equal(s.all('nothing to hide'),'nothing to hide')
})

// ---------- files, second round: a folder swapped for a link mid-write ----------
test('写文件、列目录时，把中间的文件夹换成链接也写不到外面',macOnly,async t=>{
 const b=setup(t),{w}=b,s=b.shop(),out=join(b.root,'outside');mkdirSync(out);writeFileSync(join(out,'keep.txt'),'外面')
 const before=readdirSync(out).sort().join()
 const p=w.run(SP,s.id,{seconds:20,command:`python3 - <<'P'
import os,time,ctypes
l=ctypes.CDLL(None);os.mkdir('d');os.symlink(${JSON.stringify(out)},'l')
e=time.time()+4
while time.time()<e:
 for _ in range(300): l.renamex_np(b'd',b'l',2)   # atomically trade the folder and the link
P`})
 await nap(300);let wrote=0,listed=0
 for(const e=Date.now()+1500;Date.now()<e||wrote<6&&Date.now()<e+2000;){   // how often a write gets through is luck: longer when it was rare
  for(let i=0;i<10;i++){try{w.write(SP,s.id,'d/sub/f'+i,'里面');wrote++}catch{}}   // overwrite a fixed few, not a flood
  try{if(JSON.stringify(w.tree(SP,s.id,{dir:'d'})).includes('keep.txt'))listed++}catch{}
 }
 await p
 try{rmSync(join(s.dir,'l'),{force:true})}catch{};try{if(lstatSync(join(s.dir,'d')).isSymbolicLink())rmSync(join(s.dir,'d'),{force:true})}catch{}   // leave it tidy for teardown
 assert.ok(wrote>5,'写成的次数太少：'+wrote);assert.equal(listed,0,'列到了外面的文件夹')
 assert.equal(readdirSync(out).sort().join(),before,'外面的文件夹被动了');assert.equal(readFileSync(join(out,'keep.txt'),'utf8'),'外面')
})
test('交出的文件名去掉控制字符、调转方向的字符和路径分隔符',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop()
 writeFileSync(join(s.dir,'invoice.txt'),'x')
 renameSync(join(s.dir,'invoice.txt'),join(s.dir,'发票\u202efdp.exe'))   // right-to-left override: looks like 发票exe.pdf
 writeFileSync(join(s.dir,'a\tb.csv'),'y')
 assert.equal(w.deliver(SP,s.id,'发票\u202efdp.exe').name,'发票fdp.exe')
 const t2=w.deliver(SP,s.id,'a\tb.csv').name;assert.ok(!/[\\/\t\u202e]/.test(t2),t2)
})

// ---------- toolchains, second round: an archive that reaches outside, git that runs a repo's hooks ----------
test('运行环境：下载的压缩包里有通向外面的链接就整个不用',unix,async t=>{
 const out=realpathSync(mkdtempSync(join(tmpdir(),'arch-out-')));t.after(()=>rmSync(out,{recursive:true,force:true}));writeFileSync(join(out,'target'),'外面')
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'arch-')));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const build=code=>{execFileSync('python3',['-c',`
import tarfile,io,json
t=tarfile.open(${JSON.stringify(join(dir,'p.tgz'))},'w:gz')
def file(n,s,mode=0o755):
 i=tarfile.TarInfo(n);d=s.encode();i.size=len(d);i.mode=mode;t.addfile(i,io.BytesIO(d))
def link(n,to):
 i=tarfile.TarInfo(n);i.type=tarfile.SYMTYPE;i.linkname=to;t.addfile(i)
pkg=json.dumps({'name':'pnpm','version':'10.2.0','bin':{'pnpm':'bin/pnpm.cjs'}})
${code}
t.close()`]);return readFileSync(join(dir,'p.tgz'))}
 for(const code of [
  `file('package/package.json',pkg);file('package/bin/pnpm.cjs','echo pnpm 10.2.0');link('package/escape',${JSON.stringify(join(out,'target'))})`,
  `file('package/package.json',pkg);link('package/bin/pnpm.cjs',${JSON.stringify(join(out,'target'))})`
 ]){
  const tgz=build(code),sum='sha512-'+createHash('sha512').update(tgz).digest('base64'),meta=JSON.stringify({version:'10.2.0',dist:{integrity:sum}})
  const files=new Map([['registry.npmjs.org/pnpm/latest',meta],['registry.npmjs.org/pnpm/-/pnpm-10.2.0.tgz',tgz]])
  const fetch=async url=>{const u=new URL(url),v=files.get(u.hostname+u.pathname);return new Response(v??'',{status:v?200:404})}
  const b=setup(t,{fetch}),s=b.shop()
  await assert.rejects(b.w.provide(SP,s.id,{tool:'pnpm'}),e=>/通向别处的链接|打不开/.test(e.message)&&cn(e))
  assert.equal(readFileSync(join(out,'target'),'utf8'),'外面','压缩包里的链接写到了外面')
  assert.deepEqual(b.w.get(SP,s.id).tools,[],'坏的压缩包不该留下工具')
 }
})
test('在外面执行 git 时，不会去跑工作间里项目自己定义的钩子',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop(),out=join(b.root,'outside');mkdirSync(out)
 await w.run(SP,s.id,{command:`git init -q .; printf '#!/bin/sh\\ntouch ${out}/hook\\n' > .git/hooks/post-index-change; chmod +x .git/hooks/post-index-change; git config core.fsmonitor "$PWD/.git/hooks/post-index-change"; printf '#!/bin/sh\\ntouch ${out}/hook2\\n' > h.sh; chmod +x h.sh; git config core.hooksPath "$PWD"; echo 1 > f; : > status.sh; chmod +x status.sh`})
 const r=await w.runOutside(SP,s.id,{command:'git status --porcelain | head -1'})
 assert.equal(r.exit,0,r.out);assert.ok(!existsSync(join(out,'hook'))&&!existsSync(join(out,'hook2')),'项目定义的 git 钩子在外面被执行了')
})

// ---------- ordinary work next to the walls ----------
test('工作台刚启动就开始干活：清理上次留下的，不会把这次的一起关掉',macOnly,async t=>{
 const b=setup(t),s=b.shop(),dir=realpathSync(s.dir);await b.w.close()
 for(const wait of [0,20,60]){
  // Left by a run that died: same workbench, but nobody watches it any more.
  const code=`const {openStore}=await import(${JSON.stringify(pathToFileURL(join(HERE,'src/store.mjs')).href)}),{createWorkshop}=await import(${JSON.stringify(pathToFileURL(join(HERE,'src/brain/workshop.mjs')).href)})
createWorkshop({store:openStore(${JSON.stringify(b.data)}),home:${JSON.stringify(b.home)}}).run('private',${JSON.stringify(s.id)},{command:${JSON.stringify(DAEMON+'; sleep 60')}});setInterval(()=>{},1000)`
  rmSync(join(dir,'pid'),{force:true});const kid=spawn(process.execPath,['--input-type=module','-e',code],{stdio:'ignore'});t.after(()=>kid.kill('SIGKILL'));let pid=0;assert.ok(await until(()=>existsSync(join(dir,'pid'))&&(pid=Number(readFileSync(join(dir,'pid'),'utf8')))>1),'文件刚建好时还是空的，要等编号写进去');kid.kill('SIGKILL');await nap(2600);assert.ok(!gone(pid),'这一步要有一个留下来的程序')
  const w=b.again(),begun=w.start();await nap(wait)
  const [r,v]=await Promise.all([w.run(SP,s.id,{command:'sleep 1; echo 还在'}),w.serve(SP,s.id,{command:'exec python3 -m http.server $PORT --bind 127.0.0.1'})]);await begun
  assert.equal(r.out,'还在');assert.equal(v.service.state,'running');assert.equal(await open(v.service.port),true);assert.ok(await until(()=>gone(pid),20000),'上次留下的没有清掉');await w.close()
 }
})
// Like a database: told to stop, it needs a second to write everything down.
const SAVER=`import http.server,os,signal,time
def bye(*a):
 time.sleep(1);open('saved','a').write('x');os._exit(0)
signal.signal(signal.SIGTERM,bye);http.server.HTTPServer(('127.0.0.1',int(os.environ['PORT'])),http.server.SimpleHTTPRequestHandler).serve_forever()
`
test('关掉马上又打开：上一次还在收尾的程序有时间存好，再接着开',macOnly,async t=>{
 const b=setup(t),s=b.shop(),dir=realpathSync(s.dir);writeFileSync(join(dir,'db.py'),SAVER)
 const v=await b.w.serve(SP,s.id,{command:'exec python3 db.py',keep:true});assert.equal(v.service.state,'running',v.out)
 const closing=b.w.close(),w=b.again();await w.start();await closing
 assert.equal(readFileSync(join(dir,'saved'),'utf8'),'x');assert.equal(w.list(SP)[0].services[0].state,'running');assert.equal(await open(v.service.port),true,'还在原来的端口')
})
test('重新打开后马上点启动：等上一次的同一个程序存好、让出端口，不说端口被别人占了',macOnly,async t=>{
 const b=setup(t),s=b.shop(),dir=realpathSync(s.dir),port=await free(400);writeFileSync(join(dir,'db.py'),SAVER)
 const v=await b.w.serve(SP,s.id,{command:'exec python3 db.py',port});assert.equal(v.service.state,'running',v.out)
 const closing=b.w.close(),w=b.again(),begun=w.start(),r=await w.startService(SP,s.id,'web');await Promise.all([begun,closing])
 assert.equal(readFileSync(join(dir,'saved'),'utf8'),'x');assert.equal(r.service.state,'running',r.out);assert.equal(r.service.port,port);assert.equal(await open(port),true)
})
// A real workbench with this workshop in it.
async function bench(t,b){
 const server=app({folder:b.data,home:b.home,key:'k'.repeat(32),localSeat:true,maintenance:false,lanPort:null,brainOptions:{env:{STUDIO_LINK:'off'}}});await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const at='http://127.0.0.1:'+server.address().port,head={Authorization:'Bearer '+'k'.repeat(32),Origin:at,'X-Studio-Local':'owner-ui','X-Studio-Space':SP,'Content-Type':'application/json'}
 const shut=new Promise(r=>server.once('close',()=>r('关好了')));t.after(()=>{server.close();server.closeAllConnections()})
 return {server,at,head,shut,w:server.studio.brain.workshop}
}
test('刚点了启动就关掉工作台：程序不会没人管地留下',unix,async t=>{
 const b=setup(t,{limits:{quiet:300}}),s=b.shop(),file=join(realpathSync(s.dir),'pid');await b.w.serve(SP,s.id,{command:'echo $$ > pid; exec sleep 30'});await b.w.close();assert.ok(gone(Number(readFileSync(file,'utf8'))))
 for(const wait of [0,5,60]){
  rmSync(file,{force:true});const x=await bench(t,b),p=x.w.startService(SP,s.id,'web').catch(e=>e);await nap(wait);x.server.close()
  assert.equal(await Promise.race([x.shut,nap(5000,'',{ref:false})]),'关好了');assert.ok((await p) instanceof Error);await nap(200)
  assert.ok(!existsSync(file)||gone(Number(readFileSync(file,'utf8'))),'留下了程序');assert.equal(x.w.live(),0);assert.equal(b.make().list(SP)[0].services[0].state,'stopped')
 }
})
test('等着程序开门时关掉工作台：不用等到它开门',unix,async t=>{
 const b=setup(t),s=b.shop(),port=await free(300)
 await b.w.serve(SP,s.id,{command:'exec sleep 30',port,seconds:1});await b.w.close()
 const x=await bench(t,b),click=fetch(x.at+'/api/v1/brain/workshops',{method:'POST',headers:x.head,body:JSON.stringify({op:'start',id:s.id,name:'web'})}).then(r=>r.status,()=>0);assert.ok(await until(()=>x.w.live()===2));const t0=Date.now()
 x.server.close();assert.equal(await Promise.race([x.shut,nap(8000,'',{ref:false})]),'关好了');assert.ok(Date.now()-t0<5000);assert.notEqual(await click,200);assert.equal(x.w.live(),0)
})
test('随机密钥由工作台生成：写进配置，别处看不到；再要一次还是那一串',unix,async t=>{
 const b=setup(t),{w}=b,s=b.shop(),env=()=>Object.fromEntries(readFileSync(join(s.dir,'app/.env'),'utf8').trim().split('\n').map(l=>l.split('='))),put=v=>w.writeEnv(SP,s.id,'app/.env',v)
 put({PORT:'3000',JWT_SECRET:{random:48}});const one=env().JWT_SECRET;assert.match(one,/^[0-9a-f]{48}$/);assert.equal(env().PORT,'3000');assert.equal(statSync(join(s.dir,'app/.env')).mode&0o777,0o600)
 put({PORT:'3001',JWT_SECRET:{random:48}});assert.equal(env().JWT_SECRET,one,'改别的设置时不能把大家锁在外面');assert.equal(env().PORT,'3001')
 const r=await w.run(SP,s.id,{command:'cat app/.env; echo $JWT_SECRET'});assert.ok(!r.out.includes(one));assert.ok(!JSON.stringify([w.journal(SP,s.id),b.store.db.prepare('SELECT * FROM brain_workshops').all()]).includes(one));assert.deepEqual(w.get(SP,s.id).secrets,['JWT_SECRET'])
 put({JWT_SECRET:{random:33}});assert.match(env().JWT_SECRET,/^[0-9a-f]{33}$/,'程序要别的长度时换一串')
 w.setSecrets(SP,s.id,{ADMIN_PASSWORD:'陈姐自己定的-1'});for(const v of [{ADMIN_PASSWORD:{random:32}},{A_KEY:{random:4}},{A_KEY:{random:'x'}},{PATH:{random:32}}])assert.throws(()=>put(v),cn,JSON.stringify(v));assert.deepEqual(w.get(SP,s.id).secrets.sort(),['ADMIN_PASSWORD','JWT_SECRET'])
})
test('存了密钥时在很多文件里找文字，工作台照样回应别人',unix,async t=>{
 const b=setup(t),s=b.shop();b.w.setSecrets(SP,s.id,{TOKEN:'sk-test-abcdefghijklmnop'});mkdirSync(join(s.dir,'d'));const text='一行普通的 text {"a":1} %20\n'.repeat(12000)+'needle\n';for(let i=0;i<40;i++)writeFileSync(join(s.dir,'d','f'+i),text)
 let most=0,last=performance.now();const tick=setInterval(()=>{const n=performance.now();most=Math.max(most,n-last);last=n},5),r=await b.w.search(SP,s.id,{text:'needle'});clearInterval(tick);most=Math.max(most,performance.now()-last)
 assert.equal(r.hits.length,40);assert.ok(most<400,'停住了 '+Math.round(most)+' 毫秒')
})
test('接着写、改带开头标记的表格，标记还在，Excel 不会乱码',unix,async t=>{
 const b=setup(t),s=b.shop(),f=join(s.dir,'客户.csv');writeFileSync(f,'\ufeff姓名,电话\n张三,1\n')
 b.w.write(SP,s.id,'客户.csv','李四,2\n',{append:true});b.w.edit(SP,s.id,'客户.csv',{old:'张三',text:'王五'});assert.equal(readFileSync(f,'utf8'),'\ufeff姓名,电话\n王五,1\n李四,2\n')
})
test('平常的小事：问电脑编号、diff 比较管道里的内容、zsh 脚本',macOnly,async t=>{
 const b=setup(t),s=b.shop(),run=async c=>(await b.w.run(SP,s.id,{command:c})).out
 // The way node-machine-id asks. The number itself is not printed.
 assert.match(await run('ioreg -rd1 -c IOPlatformExpertDevice | awk -F\\" \'/IOPlatformUUID/{print "长度",length($4)}\''),/长度 36/)
 assert.equal(await run('echo a > f; echo a | diff - f && echo 一样; diff <(echo a) <(echo b); echo $?; ls .tmp | grep -c diff'),'一样\n1c1\n< a\n---\n> b\n1\n0')
 assert.equal(await run("zsh -c 'cat <<< 甲; cat =(echo 乙)'"),'甲\n乙')
 // Watching a folder goes through a service that would name what lies in his home folder; dev servers look for themselves.
 assert.equal(await run('echo $CHOKIDAR_USEPOLLING $WATCHPACK_POLLING'),'1 1000')
})
test('压缩包解开放进来：外层多一层文件夹就去掉，往外跳的名字留在里面，同名的不互相盖掉',unix,async t=>{
 const b=setup(t),s=b.shop('图纸'),f=(name,text)=>({name,size:text.length,data:()=>Buffer.from(text)})
 const r=b.w.bringAll(SP,s.id,{name:'云栖苑图纸.zip',files:[f('图纸/客厅平面图.dwg','a'),f('图纸/旧/客厅平面图.dwg','b'),f('图纸/../../../逃出去.txt','c'),f('图纸/客厅平面图.DWG','d')]})
 assert.equal(r.dir,'in/云栖苑图纸');assert.deepEqual([...r.files].sort(),['in/云栖苑图纸/客厅平面图-2.DWG','in/云栖苑图纸/客厅平面图.dwg','in/云栖苑图纸/旧/客厅平面图.dwg','in/云栖苑图纸/逃出去.txt'].sort())
 assert.equal(readFileSync(join(s.dir,'in/云栖苑图纸/旧/客厅平面图.dwg'),'utf8'),'b')
 assert.equal(b.w.bringAll(SP,s.id,{name:'云栖苑图纸.zip',files:[f('a.txt','x')]}).dir,'in/云栖苑图纸-2');assert.throws(()=>b.w.bringAll(SP,s.id,{name:'x.zip',files:[]}),/空的/)
})
