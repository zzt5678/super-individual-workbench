// 多台设备：真的 SSH 连接（临时起一个只听本机、只认测试钥匙的 sshd），不碰系统设置和 ~/.ssh。
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn,spawnSync,execFileSync} from 'node:child_process'
import {connect,createServer} from 'node:net'
import {Readable} from 'node:stream'
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,symlinkSync,writeFileSync,chmodSync} from 'node:fs'
import {join} from 'node:path'
import {hostname,tmpdir,userInfo} from 'node:os'
import {setTimeout as nap} from 'node:timers/promises'
import {openStore} from '../src/store.mjs'
import {LOOK,PUT,complaint,createMachines,harm,harmAt,harmIn,parseLook,quote,stopAll,takeBack} from '../src/brain/machines.mjs'
const SP='private',SSHD=['/usr/sbin/sshd','/usr/local/sbin/sshd'].find(existsSync),me=userInfo().username,cn=e=>/^[\u4e00-\u9fff「]/.test(e.message)
const free=()=>new Promise(ok=>{const s=createServer().listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>ok(port))})})
const real=!SSHD||process.getuid?.()===0?{skip:'这台电脑上没有能用的 sshd'}:{}
async function far(t,root,{hostKey='host',port}={}){
 const d=join(root,'far');mkdirSync(d,{recursive:true});port||=await free();if(!existsSync(join(d,hostKey)))execFileSync('ssh-keygen',['-q','-t','ed25519','-N','','-f',join(d,hostKey)]);if(!existsSync(join(d,'auth')))writeFileSync(join(d,'auth'),'')
 writeFileSync(join(d,'conf'),`Port ${port}\nListenAddress 127.0.0.1\nHostKey "${join(d,hostKey)}"\nAuthorizedKeysFile "${join(d,'auth')}"\nPidFile none\nUsePAM no\nStrictModes no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n`)
 const p=spawn(SSHD,['-D','-e','-f',join(d,'conf')],{stdio:['ignore','ignore','pipe']});let said='';p.stderr.on('data',b=>said+=b);const gone=new Promise(ok=>p.once('close',ok)),stop=async()=>{p.kill();await gone};t.after(stop)
 for(let i=0;i<60&&!/listening on/i.test(said);i++)await nap(30);return {port,stop,auth:join(d,'auth')}
}
function setup(t,options={}){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'设备 a-'))),data=join(root,'数据 b');mkdirSync(data);const store=openStore(data),m=createMachines({store,options:{allowLocal:true,connect:2,...options}})
 t.after(()=>{m.close();try{store.close()}catch{}rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100})});return {root,data,store,m}
}
const bench=async(t,o)=>{const b=setup(t,o),f=await far(t,b.root);writeFileSync(f.auth,await b.m.publicKey()+'\n');const box=await b.m.add(SP,{name:'云服务器',host:'127.0.0.1',port:f.port,user:me,note:'放官网'});return {...b,f,box}}
test('没成的原因：挑写明原因的那一行，没有就只说退出码',()=>{
 assert.equal(complaint('cat: /etc/x: Permission denied\n---',1),'：cat: /etc/x: Permission denied');assert.equal(complaint('/usr/bin/python3\n---',1),'（退出码 1）');assert.equal(complaint('',127),'（退出码 127）');assert.equal(complaint('',null),'')
})
test('加一台设备、看状况、执行命令：结果、退出码、中文、超时都对，记录留得下',real,async t=>{
 const {m,box,data}=await bench(t);assert.equal(box.name,'云服务器');assert.match(box.state,/ok|warn/);assert.ok(box.info.system&&box.info.disks.length&&box.info.memory.total>0&&box.info.up>0,JSON.stringify(box.info));assert.equal(statSync(join(data,'machine-key')).mode&0o777,0o600)
 let r=await m.run(SP,box.id,{command:'echo "你好 $((1+1))"; echo 出错 >&2; exit 3',what:'试一下'});assert.equal(r.exit,3);assert.match(r.out,/你好 2/);assert.match(r.out,/出错/);assert.doesNotMatch(r.out,/studio-/)
 const live=[];r=await m.run(SP,box.id,{command:"printf '%s\\n' 'a'\"'\"'b' \"$(cat <<'X'\n两行\n第二行\nX\n)\"; [ -n \"$BASH_VERSION\" ] && echo bash",onOutput:x=>live.push(x)});assert.equal(r.out,"a'b\n两行\n第二行\nbash");assert.match(live.join(''),/第二行/)
 const t0=Date.now();r=await m.run(SP,box.id,{command:'sleep 77.31',seconds:1});assert.equal(r.timedOut,true);assert.ok(Date.now()-t0<6000);await nap(100);assert.throws(()=>execFileSync('pgrep',['-fx','sleep 77.31']),'那边的程序也停了')
 const ac=new AbortController(),p=m.run(SP,box.id,{command:'sleep 78.31',signal:ac.signal});setTimeout(()=>ac.abort(),500);await assert.rejects(p,/已停止/);await nap(100);assert.throws(()=>execFileSync('pgrep',['-fx','sleep 78.31']))
 const j=m.journal(SP,box.id);assert.ok(j.some(x=>x.what==='试一下'&&!x.ok&&/退出码 3/.test(x.brief)));assert.ok(j.some(x=>x.what==='加进名单'));assert.throws(()=>m.journal('demo',box.id),cn);assert.deepEqual(m.list('demo'),[])
})
test('文件传过去、取回来：中文名、二进制都一字不差，传一半不留半个文件',real,async t=>{
 const {m,box,root}=await bench(t),bytes=Buffer.from(Array.from({length:300000},(_,i)=>i*7%256)),at=join(root,"放 这里's/报价 单.bin")
 await m.send(SP,box.id,{stream:Readable.from([bytes.subarray(0,1000),bytes.subarray(1000)]),size:bytes.length,path:at});assert.ok(readFileSync(at).equals(bytes));const got=await m.fetch(SP,box.id,at);assert.ok(got.bytes.equals(bytes));assert.equal(got.name,'报价 单.bin')
 await assert.rejects(m.send(SP,box.id,{stream:Readable.from([bytes]),size:bytes.length+5,path:at+'2'}),/没有传完整/);assert.ok(!existsSync(at+'2')&&!existsSync(at+'2.part'));await assert.rejects(m.fetch(SP,box.id,at+'没有'),/没有「/);await assert.rejects(m.fetch(SP,box.id,at,{max:1000}),/超过/)
 for(const p of ['','/tmp/','a\nb'])await assert.rejects(m.send(SP,box.id,{stream:Readable.from(['x']),size:1,path:p}),cn)
})
test('连不上、不让进、身份变了：说得出是哪一种，身份变了绝不连',real,async t=>{
 const {m,box,root,f,data}=await bench(t);await f.stop();await assert.rejects(m.run(SP,box.id,{command:'true'}),e=>e.offline&&/没有开「远程登录」/.test(e.message));assert.equal(m.get(SP,box.id).state,'away')
 const g=await far(t,root,{hostKey:'other',port:f.port});await assert.rejects(m.run(SP,box.id,{command:'touch '+quote(join(root,'进来过'))}),/身份和第一次连接时不一样/);assert.ok(!existsSync(join(root,'进来过')));await g.stop()
 const h=await far(t,root,{port:f.port});await m.run(SP,box.id,{command:'true'});writeFileSync(h.auth,'');await assert.rejects(m.run(SP,box.id,{command:'true'}),/不让登录/)
 await assert.rejects(m.add(SP,{name:'另一台',host:'localhost',port:f.port,user:me}),e=>e.code==='key'&&/authorized_keys/.test(e.line)&&!/PRIVATE/.test(e.line));assert.equal(m.list(SP).length,1,'没加成的不留在名单里');assert.doesNotMatch(readFileSync(join(data,'machine-hosts'),'utf8').split('\n').filter(l=>!l.startsWith(box.id)).join(''),/\S/)
 await assert.rejects(m.add(SP,{name:'又一台',host:'127.0.0.1',port:f.port,user:me}),/已经在名单里/)
})
test('移除时把那边的钥匙也拿掉，别人的钥匙不动；磁盘满了写不全就一个字都不改',real,async t=>{
 // ~ over there is this account's real home, so the file is a stand-in named by HOME.
 const {m,box,root}=await bench(t),home=join(root,'home'),file=join(home,'.ssh/authorized_keys');mkdirSync(join(home,'.ssh'),{recursive:true});const pub=await m.publicKey(),all='ssh-ed25519 AAAA 别人\n'+pub+'\nssh-ed25519 BBBB 店长',go='export HOME='+quote(home)+'; ',take=takeBack(pub.split(' ')[1]);writeFileSync(file,all,{mode:0o600})
 const full='grep(){ if [ "$1" = -vF ] && [ -z "$N" ]; then N=1; command grep "$@" | head -c 9; return 2; fi; command grep "$@"; }; ';assert.notEqual((await m.run(SP,box.id,{command:go+full+take})).exit,0);assert.equal(readFileSync(file,'utf8'),all)
 assert.notEqual((await m.run(SP,box.id,{command:go+full.replace('return 2','return 0')+take})).exit,0);assert.equal(readFileSync(file,'utf8'),all);assert.ok(!existsSync(file+'.studio'))
 assert.equal((await m.run(SP,box.id,{command:go+take})).exit,0);assert.equal(readFileSync(file,'utf8').trim(),'ssh-ed25519 AAAA 别人\nssh-ed25519 BBBB 店长');assert.equal(statSync(file).mode&0o777,0o600);assert.equal((await m.run(SP,box.id,{command:go+take})).exit,0,'再来一次也没事')
 writeFileSync(file,pub+'\n');assert.equal((await m.run(SP,box.id,{command:go+take})).exit,0);assert.equal(readFileSync(file,'utf8'),'')
})
test('传到原来就有的文件上：权限照旧，链接还是链接；新的带密钥文件只有自己能看；写成文件夹会说',real,async t=>{
 const {m,box,root}=await bench(t),put=(path,text,o={})=>m.send(SP,box.id,{stream:Readable.from([text]),size:Buffer.byteLength(text),path,...o}),mode=f=>statSync(f).mode&0o777,f=n=>join(root,n)
 writeFileSync(f('run.sh'),'a');chmodSync(f('run.sh'),0o755);writeFileSync(f('conf'),'a');chmodSync(f('conf'),0o640);symlinkSync(f('conf'),f('link'));await put(f('run.sh'),'bb');await put(f('link'),'cc');assert.equal(mode(f('run.sh')),0o755);assert.equal(readFileSync(f('run.sh'),'utf8'),'bb');assert.equal(mode(f('conf')),0o640);assert.equal(readFileSync(f('conf'),'utf8'),'cc');assert.ok(lstatSync(f('link')).isSymbolicLink())
 await put(f('新 夹/.env'),'A=1');await put(f('b.txt'),'1');await put(f('c.txt'),'1',{secret:true});assert.equal(mode(f('新 夹/.env')),0o600);assert.equal(mode(f('c.txt')),0o600);assert.equal(mode(f('b.txt')),0o666&~process.umask());assert.equal(mode(f('新 夹')),0o777&~process.umask())
 mkdirSync(f('site'));await assert.rejects(put(f('site'),'x'),/是一个文件夹/);assert.deepEqual(readdirSync(f('site')),[])
})
// A NAS and many small systems have no bash, only the plainest sh. Debian's is dash.
const PLAIN=['/bin/dash','/usr/bin/dash'].find(existsSync)
test('没有 bash 的设备上，看状况、传文件、拿掉钥匙、停程序都办得成',PLAIN?{}:{skip:'这台电脑上没有 dash'},async t=>{
 const d=realpathSync(mkdtempSync(join(tmpdir(),'简 单-')));t.after(()=>rmSync(d,{recursive:true,force:true}));mkdirSync(join(d,'.ssh'));const f=n=>join(d,n),mode=n=>statSync(f(n)).mode&0o777,sh=(c,input='')=>spawnSync(PLAIN,['-c',c],{input,encoding:'utf8',env:{HOME:d,PATH:'/usr/bin:/bin:/usr/sbin:/sbin'}})
 writeFileSync(f('run.sh'),'a');chmodSync(f('run.sh'),0o755);symlinkSync(f('run.sh'),f('ln'));assert.equal(sh(PUT(quote(f('ln')),2,false),'bb').status,0);assert.equal(readFileSync(f('run.sh'),'utf8'),'bb');assert.equal(mode('run.sh'),0o755);assert.equal(sh(PUT(quote(f('新/k')),1,true),'x').status,0);assert.equal(mode('新/k'),0o600);assert.equal(sh(PUT(quote(f('.ssh')),1,false),'x').status,6);assert.equal(sh(PUT(quote(f('z')),5,false),'x').status,9);assert.ok(!existsSync(f('z.part')))
 writeFileSync(f('.ssh/authorized_keys'),'k A 甲\nk BODY 本机\n');assert.equal(sh(takeBack('BODY')).status,0);assert.equal(readFileSync(f('.ssh/authorized_keys'),'utf8'),'k A 甲\n')
 const v=parseLook(sh(LOOK).stdout);assert.equal(v.whole,true);assert.ok(v.system&&v.disks.length)
 const p=spawn('sleep',['49.17'],{detached:true,stdio:'ignore'}),gone=new Promise(ok=>p.once('close',ok));let said='';const k=spawn(PLAIN,['-c',stopAll(p.pid)]);k.stdout.on('data',b=>said+=b);await new Promise(ok=>k.once('close',ok));assert.equal(said.trim(),'gone');await gone
})
test('连接中途断了、超时后停不掉那边：照实说可能还在跑，不说成没成或者停了',real,async t=>{
 const {m,root,f}=await bench(t),pipes=new Set();let open=true;const line=createServer(c=>{if(!open)return c.destroy();const far=connect(f.port,'127.0.0.1');pipes.add(c);for(const [a,b] of [[c,far],[far,c]]){a.on('error',()=>{});a.on('close',()=>b.destroy());a.pipe(b)}});await new Promise(ok=>line.listen(0,'127.0.0.1',ok))
 const cut=()=>{open=false;for(const c of pipes)c.destroy();pipes.clear()},gone=n=>{try{execFileSync('pkill',['-fx','sleep '+n])}catch{}};t.after(()=>{cut();line.close();gone('47.11');gone('48.11')})
 const box=await m.add(SP,{name:'隔着路由',host:'127.0.0.1',port:line.address().port,user:me});setTimeout(cut,700)
 let r=await m.run(SP,box.id,{command:'echo 开始; sleep 47.11',what:'升级'});assert.equal(r.lost,true);assert.equal(r.exit,null);assert.match(r.out,/开始/);assert.match(m.journal(SP,box.id)[0].brief,/断了，那边可能还在跑/);assert.ok(execFileSync('pgrep',['-fx','sleep 47.11']))
 open=true;setTimeout(()=>open=false,700);r=await m.run(SP,box.id,{command:'sleep 48.11',seconds:1});assert.equal(r.timedOut,true);assert.equal(r.still,true);assert.match(r.out,/那边可能还在跑/);assert.match(m.journal(SP,box.id)[0].brief,/可能还在跑/)
 open=true;r=await m.run(SP,box.id,{command:'printf 没有换行 >&2; exit 255'});assert.equal(r.lost,false);assert.equal(r.exit,255);assert.equal(r.out,'没有换行')
})
test('做到一半工作台关了：重新打开还看得到做过什么',real,async t=>{
 const {m,box,store,data,root}=await bench(t);m.run(SP,box.id,{command:'echo x > '+quote(join(root,'改过'))+'; sleep 3.17',what:'改线上配置'}).catch(()=>{});for(let i=0;i<60&&!existsSync(join(root,'改过'));i++)await nap(50)
 assert.equal(m.journal(SP,box.id)[0].brief,'正在做');m.close();const again=createMachines({store,folder:data,options:{allowLocal:true}}),j=again.journal(SP,box.id)[0];again.close();assert.equal(j.what,'改线上配置');assert.equal(j.ok,false);assert.equal(j.open,true);assert.match(j.brief,/不知道那边做完没有/)
})
test('密码只用一次：交给 SSH 自己来问，不进命令行、不落盘、不进记录',async t=>{
 // A stand-in for ssh: refuses the key, takes the password through the askpass program, and writes down how it was called.
 const root=realpathSync(mkdtempSync(join(tmpdir(),'假-'))),fake=join(root,'ssh');t.after(()=>rmSync(root,{recursive:true,force:true}))
 writeFileSync(fake,`#!/bin/sh\necho "$@" | tr '\\n' ' ' >> '${root}/args'; echo >> '${root}/args'\nfor a; do c="$a"; done\nmark=$(printf '%s' "$c" | sed -n 's/^echo \\(studio-[a-f0-9]*-\\).*/\\1/p')\ncase "$*" in *PubkeyAuthentication=no*) [ "$("$SSH_ASKPASS" 'password:')" = 'Test-only 密码 9' ] || { echo 'Permission denied (password).' >&2; exit 255; }; touch '${root}/in';; *) [ -f '${root}/in' ] || { echo 'Permission denied (publickey).' >&2; exit 255; };; esac\necho "$mark"4242 >&2\ncase "$c" in *kern.boottime*) echo 'os=Linux'; echo 'system=Ubuntu 24.04'; echo 'disk=41152736|900000|/'; [ -f '${root}/half' ] || echo 'end=1';; esac\nexit 0\n`,{mode:0o755});chmodSync(fake,0o755)
 const {m,data}=setup(t,{ssh:fake});await assert.rejects(m.add(SP,{name:'店里',host:'192.0.2.9',user:'root'},{password:'错的密码'}),/账号或者密码不对/);const box=await m.add(SP,{name:'店里',host:'root@192.0.2.9'},{password:'Test-only 密码 9'})
 assert.equal(box.user,'root');assert.equal(box.state,'warn');assert.match(box.last,/磁盘快满了：只剩 0.9 GB/);assert.doesNotMatch(box.last,/没有回应/);writeFileSync(join(root,'half'),'');assert.match((await m.check(SP,box.id)).last,/看到一半就没有回应/);assert.doesNotMatch(readFileSync(join(root,'args'),'utf8'),/Test-only/);assert.doesNotMatch(JSON.stringify([m.list(SP),m.journal(SP,box.id)]),/Test-only/)
 for(const f of ['machine-answer.sh','machine-hosts','machine-key.pub'])if(existsSync(join(data,f)))assert.doesNotMatch(readFileSync(join(data,f),'utf8'),/Test-only/);const a=readFileSync(join(root,'args'),'utf8');for(const o of ['-F none','IdentityAgent=none','ForwardAgent=no','StrictHostKeyChecking=yes','StrictHostKeyChecking=accept-new'])assert.ok(a.includes(o),o)
})
test('地址和账号写成参数的样子也混不进命令行；这台电脑自己不用连',async t=>{
 const {m}=setup(t,{allowLocal:false}),bad=async(o,re)=>assert.rejects(m.add(SP,{name:'甲',host:'192.0.2.1',user:'root',...o}),e=>cn(e)&&(!re||re.test(e.message)),JSON.stringify(o))
 for(const host of ['-oProxyCommand=x','a b','a;b','$(x)','a/b','','x..y','[::1'])await bad({host});for(const user of ['-l','a b','','$(id)','a;b'])await bad({user});await bad({port:70000});await bad({name:''})
 for(const host of ['localhost','127.0.0.1','127.9.9.9','::1','0.0.0.0'])await bad({host},/就是装着工作台的这台电脑/)
 for(const host of [hostname(),hostname().replace(/\..*$/,'').toUpperCase()+'.local','2130706433','::ffff:127.0.0.1','0:0:0:0:0:0:0:1'])await bad({host},/就是装着工作台的这台电脑/)
 assert.deepEqual(m.described({name:'乙',host:'ssh://admin@nas.example.com:2222/'}),{name:'乙',host:'nas.example.com',port:2222,user:'admin',note:''})
})
test('同意只管一台设备、一个对话、一段时间，随时能收回',real,async t=>{
 let at=new Date('2026-12-26T10:00:00Z');const b=setup(t),m=createMachines({store:b.store,folder:b.data,now:()=>at,options:{allowLocal:true}}),f=await far(t,b.root);writeFileSync(f.auth,await m.publicKey()+'\n');const x=await m.add(SP,{name:'甲',host:'127.0.0.1',port:f.port,user:me})
 assert.equal(m.granted(SP,x.id,'t1'),null);m.grant(SP,x.id,'t1','装官网');assert.equal(m.granted(SP,x.id,'t1').goal,'装官网');assert.equal(m.granted(SP,x.id,'t2'),null);assert.equal(m.get(SP,'甲').working,'装官网');at=new Date(+at+2*3600000+1);assert.equal(m.granted(SP,x.id,'t1'),null)
 m.grant(SP,x.id,'t1','再来');m.revoke(SP,x.id);assert.equal(m.granted(SP,x.id,'t1'),null);assert.throws(()=>m.granted('demo',x.id,'t1'),cn);m.close()
})
test('要命的命令认得出来，平常的不误伤',()=>{
 const yes=['rm -rf /var/www','rm -r -f ~/site','rm -rf "$DIR"','cd /x && rm -fr ../y','rm -rf *','mkfs.ext4 /dev/sdb1','dd if=a of=/dev/sda','sudo reboot','systemctl stop sshd','passwd root','echo k >> ~/.ssh/authorized_keys','iptables -F','ufw enable','docker system prune -af','docker compose down -v','mysql -e "DROP DATABASE shop"','psql -c "delete from orders;"','crontab -r','find /data -name x -delete','diskutil eraseDisk JHFS+ x disk2',
  'ufw --force enable','sudo ufw --force enable','ufw --force reset','ufw default deny incoming','systemctl disable --now ssh','systemctl disable --now sshd','systemctl stop nginx ssh.service','service ssh restart','service sshd stop','/etc/init.d/ssh stop',
  'docker compose -f docker-compose.yml down -v','docker compose -p shop down --volumes','docker-compose -f prod.yml down -v','cd /var/www && rm -rf html','cd /opt/shop && sudo rm -rf data uploads','rm -rf ./*','find /data -mtime +30 -exec rm -rf {} +','ls /data/backup | xargs rm -rf','ls | xargs -I{} rm {}','dropdb shop','mysqladmin -f drop shop',"psql -c 'TRUNCATE orders'",'mysql -e "DELETE FROM shop.orders;"',"psql -c 'DELETE FROM \"orders\"'",'delete from `a`.`b`;','echo "0 3 * * * /opt/backup.sh" | crontab -','crontab /tmp/jobs','cat /dev/null > /opt/shop/orders.csv','> /opt/shop/data.db',': > app.db','cp /dev/null /opt/a.db','bash -c "rm -rf /srv/x"','rm data.db','/bin/rm -r /srv','rm -rf /tmp/../etc','echo x | sudo tee /etc/sudoers.d/x','sed -i s/a/b/ /etc/ssh/ssh_config','cp a /etc/netplan/01.yaml','apt-get purge -y mysql-server','rsync -a --delete a/ b/','rm -rf /var/www/dist','systemctl restart networking','docker volume rm shop_db','rm -rf node_modules data']
 const no=['apt-get install -y nginx','rm -rf node_modules dist','rm /tmp/a.txt','rm -rf /tmp/build','docker compose up -d','systemctl restart nginx','systemctl enable --now nginx','df -h','git pull','docker rm old','docker rm -f old','docker run --rm alpine true','echo "reboots: 3"','psql -c "delete from orders where id=3"','npm run format','cat /etc/passwd.bak | wc -l','npm run build &> build.log','make > out.log 2>&1','cat /etc/crontab','cat /etc/crontab /etc/hosts','crontab -l','(crontab -l; echo "0 3 * * * /opt/b.sh") | crontab -','docker compose logs --tail 20 web','docker compose down','docker compose -f x.yml down && docker compose up -d','rm -f /tmp/a.zip 2>/dev/null','rm -rf /tmp/x 2>&1','cat > /opt/app/conf.yml <<X\na: 1\nX','ufw allow 80/tcp','ufw --force allow 80','ufw status','systemctl status ssh','service ssh status','git rm old.txt','echo > /dev/null','ssh -V','ls -la /etc/ssh','cat /etc/ssh/ssh_config','npm run build >/tmp/a.log','systemctl stop shop','cp /etc/nginx/a /etc/nginx/b','rm -rf ./app/node_modules','systemctl restart openssh-exporter','curl -o /opt/a.tgz https://x/y']
 assert.deepEqual(yes.filter(c=>!harm(c)),[]);assert.deepEqual(no.filter(c=>harm(c)),[])
 assert.deepEqual(['~/.ssh/authorized_keys','/etc/ssh/sshd_config','/etc/sudoers.d/x','/etc/nginx/../ssh/sshd_config','/etc/fstab','/etc/shadow','/etc/crontab','/etc/netplan/1.yaml','/private/etc/ssh/x','/boot/grub/grub.cfg'].filter(p=>!harmAt(p)),[]);assert.deepEqual(['/srv/app/.env','/etc/nginx/nginx.conf','/etc/cron.d/backup','/etc/systemd/system/a.service','~/www/index.html','/opt/etc/a','/dev/null'].filter(p=>harmAt(p)),[])
 assert.ok(harmIn('/tmp/clean.sh','rm -rf /var/www'));assert.ok(harmIn('/etc/cron.d/x','0 3 * * * root rm -rf /srv/data'));assert.ok(harmIn('/tmp/a.py','#!/usr/bin/python3\nos.system("reboot")'));assert.equal(harmIn('/srv/app.js','db.run("DELETE FROM sessions;")'),'')
})
test('看状况：光盘、装机盘、挂上的镜像不算磁盘满；看不到容器会说；只看到一半不说正常',()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'看 '))),bin=join(root,'bin');mkdirSync(bin);const put=(n,s)=>writeFileSync(join(bin,n),'#!/bin/sh\n'+s+'\n',{mode:0o755})
 try{
  put('df','echo "Filesystem 1024-blocks Used Available Capacity Mounted on"; echo "/dev/vda1 41152736 1000000 30000000 5% /"; echo "/dev/sr0 10258432 10258432 0 100% /mnt/cdrom"; echo "/dev/loop3 5258432 5258432 0 100% /snap/x"; echo "/dev/disk9s1 5058432 5058432 0 100% /Volumes/装机 盘"; echo "/dev/vdb1 90000000 1000 80000000 1% /data"');put('mount','echo "/dev/disk9s1 on /Volumes/x (hfs, local, read-only)"')
  put('docker','echo "permission denied while trying to connect" >&2; exit 1');const look=()=>parseLook(execFileSync('/bin/sh',['-c',LOOK],{env:{PATH:bin+':/usr/bin:/bin:/usr/sbin:/sbin'},encoding:'utf8',stdio:['ignore','pipe','ignore']}))
  let v=look();assert.deepEqual(v.disks.map(d=>d.at),['/','/data']);assert.ok(!v.bad.some(b=>/磁盘/.test(b)));assert.match(v.unseen,/看不到容器/);assert.equal(v.whole,true);put('docker','echo "box=shop|Up 3 days"');v=look();assert.equal((put('df',''),look()).whole,false);assert.equal(v.unseen,undefined);assert.deepEqual(v.boxes.map(b=>b.name),['shop'])
 }finally{rmSync(root,{recursive:true,force:true})}
 assert.equal(parseLook('os=Linux\nload=0.1').whole,false);assert.equal(parseLook('os=Linux\nnodf=1\nend=1').whole,false,'磁盘那一段没有回答')
})
test('看状况的结果读得懂：快满、内存紧、容器反复重启、服务没起来',()=>{
 const v=parseLook('os=Linux\nsystem=Debian 12\nup=90000\ncpus=2\nload=9.10, 3.0, 1.0\nmem=2000000\nfree=40000\ndisk=50000000|1000000|/\ndisk=900000000|500000000|/mnt/资料 盘\nbox=shop|Up 3 days\nbox=db|Restarting (1) 4 seconds ago\nfailed=nginx.service\n乱七八糟')
 assert.equal(v.system,'Debian 12');assert.deepEqual(v.disks.map(d=>d.at),['/','/mnt/资料 盘']);assert.deepEqual(v.boxes.map(b=>b.up),[true,false]);assert.equal(v.bad.length,5,JSON.stringify(v.bad));assert.deepEqual(parseLook('').bad,[])
})
test('只是看的命令不单独问，哪怕里面有吓人的字；改之前先复制一份也不问；和动手的写在一起照样问',()=>{
 const yes=['mysql -e "DELETE FROM orders WHERE 1"','mysql -e "UPDATE orders SET price=0"','psql -c "ALTER TABLE orders DROP COLUMN phone"','mongosh shop --eval "db.orders.deleteMany({})"','unlink /data/a.db','git reset --hard origin/main','cd /srv/web && git checkout -- .','zfs destroy tank/data','btrfs subvolume delete /mnt/@old','diskutil apfs deleteVolume disk3s2','rclone sync /a remote:b','python3 -c "import shutil; shutil.rmtree(\'/data\')"','netplan apply','nmcli con down eth0','echo > /etc/nginx/nginx.conf','echo "" > /srv/a.db','chmod -R 777 /','sudo chown -R nobody /etc','telinit 6',
  'cat key.pub >> ~/.ssh/authorized_keys','cat x > /etc/fstab','grep -v a /etc/crontab > /tmp/c && mv /tmp/c /etc/crontab','grep -l x . | xargs rm','cat $(rm -rf /x)','sudo cat /etc/x; sudo reboot','find $DIR -mtime +30 -delete','find . -name "*.log" -exec rm {} \\;','iptables -L -n && iptables -F','sed -n -i p /etc/ssh/sshd_config','cp /etc/ssh/sshd_config.bak /etc/ssh/sshd_config','sfdisk /dev/sda < layout','parted -s /dev/sda mklabel gpt','grep "\\"" f; rm -rf "/x"','cat /dev/null > /srv/a.log','cat <<X | mysql\nDROP TABLE x;\nX']
 const no=['sudo cat /etc/ssh/sshd_config | head -50','sudo -n grep -n PermitRoot /etc/ssh/sshd_config','sed -n 1,40p /etc/ssh/sshd_config','grep -i reboot /var/log/syslog','grep -E "reboot|shutdown" /var/log/syslog | tail','last reboot | head -3','getent passwd root','ps aux | grep passwd','cat ~/.ssh/authorized_keys','iptables -L -n','sudo iptables -L INPUT -n -v --line-numbers','iptables-save > /root/fw.bak','firewall-cmd --zone=public --list-ports','sudo fdisk -l 2>/dev/null | head','parted -l','docker compose rm -f web','sqlite3 a.db "update orders set price=1 where id=3"','find / -name "*passwd*" 2>/dev/null','cp /etc/ssh/sshd_config /etc/ssh/sshd_config.bak','cp -p "/etc/fstab" "/etc/fstab.bak.$(date +%F)"','nmcli dev status','git checkout main','chown -R www-data:www-data /var/www/html','chmod -R 755 /srv/web','grep -r "drop table" src/']
 assert.deepEqual(yes.filter(c=>!harm(c)),[]);assert.deepEqual(no.filter(c=>harm(c)),[])
})
test('地址照老板复制来的样子也认得：整句 ssh 命令、全角符号、NAS 的网页地址、带下划线的名字',t=>{
 const {m}=setup(t,{allowLocal:false}),at=(host,o={})=>{const v=m.described({name:'店里',host,...o});return v.user+'@'+v.host+':'+v.port}
 for(const h of ['ssh root@203.0.113.5 -p 2222','ssh -p 2222 root@203.0.113.5','root＠203.0.113.5：2222','ssh://root@203.0.113.5:2222/'])assert.equal(at(h),'root@203.0.113.5:2222',h)
 for(const h of ['192。168。1。20','１９２．１６８．１．２０','http://192.168.1.20:5000/','https://192.168.1.20:5001/webman/index.cgi'])assert.equal(at(h,{user:'admin'}),'admin@192.168.1.20:22',h)
 assert.equal(at('[2408:4000::1]:2222',{user:'root'}),'root@2408:4000::1:2222');assert.equal(at('my_nas.local',{user:'admin'}),'admin@my_nas.local:22');assert.throws(()=>at('ssh -oProxyCommand=x root@203.0.113.5'),cn)
})
test('贴过去的那一行：原来的文件末尾没有换行，也不会和别人的钥匙粘在一起',async t=>{
 const {m,root}=setup(t),home=join(root,'家');mkdirSync(join(home,'.ssh'),{recursive:true});writeFileSync(join(home,'.ssh/authorized_keys'),'ssh-ed25519 AAAA 别人');const line=await m.inviting()
 for(const sh of ['/bin/sh',PLAIN].filter(Boolean))execFileSync(sh,['-c',line],{env:{HOME:home,PATH:'/usr/bin:/bin'}});const all=readFileSync(join(home,'.ssh/authorized_keys'),'utf8').split('\n').filter(Boolean),pub=await m.publicKey();assert.equal(all[0],'ssh-ed25519 AAAA 别人');assert.ok(all.slice(1).length&&all.slice(1).every(l=>l===pub))
})
test('同时连得太多就排队，不退回；排队时叫停马上停',real,async t=>{
 const {m,box}=await bench(t,{limits:{each:2}}),go=c=>m.run(SP,box.id,{command:c}),long=[go('sleep 1.2; echo 一'),go('sleep 1.2; echo 二')];for(let i=0;i<60&&m.live()<2;i++)await nap(20)
 const ac=new AbortController(),dropped=m.run(SP,box.id,{command:'echo 不该执行',signal:ac.signal}),t0=Date.now();setTimeout(()=>ac.abort(),100);await assert.rejects(dropped,/已停止/);assert.ok(Date.now()-t0<800)
 assert.deepEqual((await Promise.all([...long,...['三','四','五'].map(n=>go('echo '+n))])).map(r=>r.out),['一','二','三','四','五']);assert.equal(m.live(),0)
})
test('取文件：文件夹、没有权限、太慢，各说各的原因；传得太久也说清楚',real,async t=>{
 const {m,box,root}=await bench(t,{limits:{transfer:1}}),shut=join(root,'别人的.txt');writeFileSync(shut,'x');chmodSync(shut,0);await assert.rejects(m.fetch(SP,box.id,shut),/没有权限看/);await assert.rejects(m.fetch(SP,box.id,root),/是一个文件夹/)
 const slow=Readable.from((async function*(){for(let i=0;i<30;i++){yield Buffer.alloc(10);await nap(100)}})());await assert.rejects(m.send(SP,box.id,{stream:slow,size:300,path:join(root,'慢.bin')}),/传了很久还没有传完/);assert.ok(!existsSync(join(root,'慢.bin')))
})
// Stand-ins for ssh: one that gets in and hears nothing, one whose network is not there yet.
const stub=(t,body)=>{const d=realpathSync(mkdtempSync(join(tmpdir(),'假-')));t.after(()=>rmSync(d,{recursive:true,force:true}));writeFileSync(join(d,'ssh'),`#!/bin/sh\nfor a; do c="$a"; done\nmark=$(printf '%s' "$c" | sed -n 's/^echo \\(studio-[a-f0-9]*-\\).*/\\1/p')\nlook(){ echo os=Linux; echo system=Ubuntu; echo 'disk=41152736|30000000|/'; echo end=1; }\n${body.replaceAll('$D',d)}\n`,{mode:0o755});return d}
test('这次看的时候没有回答，就不再显示上一次的「正常」',async t=>{
 const d=stub(t,'echo "$mark"42 >&2\ncase "$c" in *kern.boottime*) [ -f "$D/deaf" ] || look;; esac'),{m}=setup(t,{ssh:join(d,'ssh')}),box=await m.add(SP,{name:'店里',host:'192.0.2.9',user:'root'});assert.equal(box.state,'ok')
 writeFileSync(join(d,'deaf'),'');await assert.rejects(m.check(SP,box.id),/连上了/);const v=(await m.checkAll(SP))[0];assert.equal(v.state,'warn');assert.match(v.last,/连上了，但/)
})
test('电脑刚睡醒还没有网：过一会儿再看一次，不让「连不上」挂半个小时',async t=>{
 const d=stub(t,'[ -f "$D/off" ] && { rm "$D/off"; echo "connect to host x: Network is unreachable" >&2; exit 255; }\necho "$mark"42 >&2\ncase "$c" in *kern.boottime*) look;; esac'),{m}=setup(t,{ssh:join(d,'ssh'),watch:1500,again:200}),box=await m.add(SP,{name:'店里',host:'192.0.2.9',user:'root'})
 writeFileSync(join(d,'off'),'');m.watch(SP);const state=()=>m.get(SP,box.id).state,until=async(s,n)=>{for(let i=0;i<n&&state()!==s;i++)await nap(20);return state()};assert.equal(await until('away',120),'away');assert.equal(await until('ok',50),'ok')
})
