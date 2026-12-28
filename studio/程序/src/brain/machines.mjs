// The boss's other machines (a cloud server, a NAS, the computer at the till), reached with the system's own ssh.
// There is one key for this workbench. It is made here, stays in the data folder and is shown to nobody; a password is used
// once, to put the public half of that key on the machine, and is not kept.
// Nothing is walled in over there: a command can do whatever the account can. So work on a machine needs a card (see
// machine-tools.mjs), and all that happened is written down.
import {spawn} from 'node:child_process'
import {chmodSync,existsSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {isIP} from 'node:net'
import {lookup} from 'node:dns/promises'
import {hostname,networkInterfaces} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {createFlow} from './workshop-box.mjs'
export {harm,harmAt,harmIn} from './harm.mjs'
const LIMITS={parallel:16,each:5,out:6000,seconds:1800,transfer:4*3600,steps:200,grant:2*3600000,file:4*1024**3}
const ensure=(v,t)=>{if(!v)throw Error(t)}
const one=t=>String(t??'').replace(/[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'').replace(/[\u0000-\u001f\u007f-\u009f]+/g,' ').replace(/\s+/g,' ').trim()
const cut=(t,n)=>{const v=[...one(t)];return v.length>n?v.slice(0,n-1).join('')+'…':v.join('')}
const P=(t,d)=>{try{return JSON.parse(t)??d}catch{return d}}
// Of a command that failed: the line that says why. Without one the number is more honest than whatever came last.
const WHY=/error|denied|no such|not found|fail|can(?:not|'t)|refused|unable|invalid|illegal|unknown|unrecognized|missing|no space|fatal|not permitted|read-only|usage:|无法|找不到|没有那个|拒绝/i
export const complaint=(out,exit)=>{const l=String(out||'').split('\n').map(x=>x.trim()).filter(x=>x&&WHY.test(x)).at(-1);return l?'：'+cut(l,200):Number.isInteger(exit)?'（退出码 '+exit+'）':''}
const iso=ms=>ms?new Date(ms).toISOString():''
export const quote=t=>"'"+String(t).replace(/'/g,"'\\''")+"'"
// What ssh says, for somebody who has never seen it.
const TROUBLE=[
 [/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed|differs from the key/i,'changed','这台设备的身份和第一次连接时不一样了，没有连。重装过系统或者换了机器会这样：确认是自己换的，就把它移除再重新加一次；不是的话先别连，可能有人冒充'],
 [/Permission denied|Too many authentication failures|No more authentication methods/i,'denied','那台设备不让登录：账号或者密码不对，或者它还不认识这个工作台'],
 [/Connection refused/i,'refused','那台设备在，但是没有开「远程登录」（SSH）。Mac 在 设置 → 通用 → 共享 里打开「远程登录」，群晖在 控制面板 → 终端机 里打开，云服务器检查安全组有没有放行这个端口'],
 [/Could not resolve hostname|nodename nor servname|Name or service not known/i,'name','找不到这个地址，检查一下有没有写错'],
 [/timed out|No route to host|Host is down|Network is unreachable|Connection reset|closed by remote host|Connection closed/i,'away','连不上，多半是没开机、没联网，或者和这台电脑不在同一个网络'],
 [/not supported|unknown option|bad configuration option/i,'old','这台电脑上的 SSH 程序太旧，升级系统后再试']
]
// Read-only, and the same for every machine: what a Linux box, a Mac or a NAS can tell without installing anything.
// A disc, an install stick and a mounted image are always full; only `/` counts whatever it is. Network drives are left out,
// also because `df` can wait for a dead one for ever. The last line says that nothing was cut off.
export const LOOK=String.raw`
T=; command -v timeout >/dev/null 2>&1 && T="timeout 6"
echo "os=$(uname -s 2>/dev/null)"; echo "host=$(hostname 2>/dev/null)"
if [ -r /etc/os-release ]; then echo "system=$(. /etc/os-release; echo "$PRETTY_NAME")"; elif command -v sw_vers >/dev/null 2>&1; then echo "system=macOS $(sw_vers -productVersion)"; elif [ -r /etc.defaults/VERSION ]; then echo "system=Synology DSM $(. /etc.defaults/VERSION; echo "$productversion")"; fi
if [ -r /proc/uptime ]; then echo "up=$(cut -d. -f1 /proc/uptime)"; else b=$(sysctl -n kern.boottime 2>/dev/null | sed 's/^{ sec = \([0-9]*\).*/\1/'); [ -n "$b" ] && echo "up=$(( $(date +%s) - b ))"; fi
echo "cpus=$(getconf _NPROCESSORS_ONLN 2>/dev/null)"; echo "load=$(uptime 2>/dev/null | sed 's/.*load average[s]*: *//')"
if [ -r /proc/meminfo ]; then awk '/^MemTotal:/{print "mem="$2} /^MemAvailable:/{print "free="$2}' /proc/meminfo; else m=$(sysctl -n hw.memsize 2>/dev/null); [ -n "$m" ] && echo "mem=$((m/1024))"; fi
ro=$( { awk '$4 ~ /(^|,)ro(,|$)/ {print $1}' /proc/mounts 2>/dev/null; mount 2>/dev/null | awk '/read-only/ {print $1}'; } | sort -u | tr '\n' ' ')
{ $T df -Pkl 2>/dev/null || $T df -Pk 2>/dev/null; } | awk -v ro=" $ro" 'NR>1 && $1 ~ /^\/dev\// && ($6=="/" || ($1 !~ /^\/dev\/(sr|loop|cdrom)/ && !index(ro," " $1 " "))) && $6 !~ /^\/(boot|snap|System\/Volumes\/(VM|Preboot|Update|xarts|iSCPreboot|Hardware)|private\/var\/vm)/ {m=$6; for(i=7;i<=NF;i++) m=m" "$i; print "disk="$2"|"$4"|"m} END{if(NR<2) print "nodf=1"}'
if command -v docker >/dev/null 2>&1; then if b=$($T docker ps -a --format 'box={{.Names}}|{{.Status}}' 2>/dev/null); then echo "$b" | head -20; else echo "nobox=1"; fi; fi
if command -v systemctl >/dev/null 2>&1; then $T systemctl --failed --no-legend --plain 2>/dev/null | awk '{print "failed="$1}' | head -10; fi
echo "end=1"
`
// Everybody else's keys are in that file too. The shorter copy takes its place only when it is known to be complete.
export const takeBack=body=>{const k=quote(body);return 'f=~/.ssh/authorized_keys; [ -e "$f" ] || exit 0; [ -L "$f" ] && f=$(readlink -f "$f"); n="$f.studio"; cp -p "$f" "$n" && { grep -vF '+k+' "$f" > "$n"; [ $? -le 1 ]; } && grep -vF '+k+' "$f" | cmp -s - "$n" && mv -f "$n" "$f" || { rm -f "$n"; exit 1; }; ! grep -qF '+k+' "$f"'}
// Ends a whole group of processes over there and says whether it is gone. `kill -s` with `--` is what every sh understands.
export const stopAll=p=>'export LC_ALL=C; gone(){ kill -s 0 -- -'+p+' 2>&1 | grep -qi "no such process"; }; for s in TERM KILL; do kill -s $s -- -'+p+' 2>/dev/null || sudo -n kill -s $s -- -'+p+' 2>/dev/null; for i in 1 2 3 4; do gone && { echo gone; exit 0; }; sleep 0.3 2>/dev/null || sleep 1; done; done; echo still'
export const PUT=(to,size,secret)=>'u=$(umask); umask 077; t='+to+'; [ -L "$t" ] && l=$(readlink -f "$t" 2>/dev/null) && [ -n "$l" ] && t=$l; [ -d "$t" ] && exit 6; d=$(dirname "$t"); [ -d "$d" ] || (umask $u; mkdir -p "$d") || exit 9; p="$t.part"; '+
 'own(){ stat -c %u:%g "$1" 2>/dev/null || stat -f %u:%g "$1"; }; mode(){ stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }; '+
 'cat > "$p" && [ "$(wc -c < "$p" | tr -d " ")" = "'+size+'" ] || { rm -f "$p"; exit 9; }; '+
 'if [ -e "$t" ]; then o=$(own "$t"); m=$(mode "$t"); [ "$(own "$p")" = "$o" ] || chown "$o" "$p" 2>/dev/null || { [ -w "$t" ] && cat "$p" > "$t" && rm -f "$p" && exit 0; }; chmod "$m" "$p"; '+(secret?'':'else chmod $(printf %o $((0666 & ~0$u))) "$p"; ')+'fi; mv -f "$p" "$t" || { rm -f "$p"; exit 9; }'
const gb=kb=>Math.round(kb/1048576*10)/10
export function parseLook(text){
 const v={},many={disk:[],box:[],failed:[]};for(const l of String(text).split('\n')){const m=/^(\w+)=(.*)$/.exec(l.trim());if(!m||!m[2])continue;if(many[m[1]])many[m[1]].push(m[2]);else v[m[1]]=m[2].slice(0,200)}
 const n=x=>Number(x)||0,seen=new Set(),disks=many.disk.map(d=>{const [t,f,...at]=d.split('|');return {at:at.join('|').slice(0,80),total:gb(n(t)),free:gb(n(f)),key:t+'|'+f}}).filter(d=>d.total>=1&&!seen.has(d.key)&&seen.add(d.key)).map(({key,...d})=>d).slice(0,8)
 const info={os:v.os||'',system:cut(v.system||v.os,60),up:n(v.up),cpus:n(v.cpus),load:parseFloat(String(v.load||'').replace(',','.'))||0,memory:{total:gb(n(v.mem)),free:v.free?gb(n(v.free)):null},disks,boxes:many.box.map(b=>{const [name,...s]=b.split('|');return {name:name.slice(0,60),status:s.join('|').slice(0,60),up:/^Up\b/.test(s.join('|'))}}),failed:many.failed.map(f=>f.slice(0,60)),...(v.nobox?{unseen:'看不到容器：这个账号没有 Docker 的权限，或者 Docker 没有打开'}:{})}
 const bad=[];for(const d of disks)if(d.free/d.total<.05||d.free<2&&d.total>10)bad.push('磁盘快满了：'+(d.at==='/'||/^\/System\/Volumes\/Data$/.test(d.at)?'':d.at+' ')+'只剩 '+d.free+' GB')
 if(info.memory.free!==null&&info.memory.total&&info.memory.free/info.memory.total<.04)bad.push('内存快用完了，只剩 '+info.memory.free+' GB')
 if(info.cpus&&info.load>info.cpus*3)bad.push('忙不过来，正在排队的活是它能同时干的 '+Math.round(info.load/info.cpus)+' 倍')
 for(const b of info.boxes)if(/^Restarting|unhealthy/i.test(b.status))bad.push('「'+b.name+'」一直在出错重启')
 for(const f of info.failed.slice(0,3))bad.push('「'+f.replace(/\.service$/,'')+'」没有正常运行')
 return {...info,bad,whole:!!v.end&&!v.nodf}
}
export function createMachines({store,folder=store.folder,log=null,now=()=>new Date(),options={}}){
 const L={...LIMITS,...options.limits},SSH=options.ssh||'ssh',GEN=options.keygen||'ssh-keygen',key=join(folder,'machine-key'),hosts=join(folder,'machine-hosts'),answer=join(folder,'machine-answer.sh')
 store.table({name:'brain_machines',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_machines(id TEXT PRIMARY KEY,space TEXT NOT NULL,name TEXT NOT NULL,host TEXT NOT NULL,port INTEGER NOT NULL DEFAULT 22,user TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',state TEXT NOT NULL DEFAULT '',last TEXT NOT NULL DEFAULT '',info TEXT NOT NULL DEFAULT '{}',seen INTEGER NOT NULL DEFAULT 0,checked INTEGER NOT NULL DEFAULT 0,added INTEGER NOT NULL)"})
 store.table({name:'brain_machine_steps',kind:'content',sql:"CREATE TABLE IF NOT EXISTS brain_machine_steps(id INTEGER PRIMARY KEY,machine TEXT NOT NULL,at INTEGER NOT NULL,what TEXT NOT NULL,command TEXT NOT NULL DEFAULT '',ok INTEGER NOT NULL,brief TEXT NOT NULL DEFAULT '')",after:['CREATE INDEX IF NOT EXISTS brain_machine_steps_machine ON brain_machine_steps(machine,id)']})
 const db=store.db,st=s=>db.prepare(s),ms=()=>+now(),running=new Set(),waiting=[],grants=new Map(),busy=new Set();let closed=false,making=null
 const row=id=>st('SELECT * FROM brain_machines WHERE id=?').get(id)
 // ok: 1 done, 0 failed, -1 no word yet.
 const step=(id,{what,command='',ok=true,brief=''})=>{if(closed||!row(id))return 0;const n=Number(st('INSERT INTO brain_machine_steps(machine,at,what,command,ok,brief) VALUES(?,?,?,?,?,?)').run(id,ms(),cut(what,200),String(command).slice(0,4000),ok===null?-1:ok?1:0,cut(brief,300)).lastInsertRowid);st('DELETE FROM brain_machine_steps WHERE machine=? AND id<=(SELECT id FROM brain_machine_steps WHERE machine=? ORDER BY id DESC LIMIT 1 OFFSET ?)').run(id,id,L.steps);return n}
 // Written down before it starts: when the workbench is closed in the middle, what was begun over there still shows.
 const begin=(id,v)=>{const n=step(id,{...v,ok:null,brief:'做到一半工作台关了，不知道那边做完没有'});busy.add(n);return ({ok,brief=''})=>{busy.delete(n);if(!closed)st('UPDATE brain_machine_steps SET ok=?,brief=? WHERE id=?').run(ok?1:0,cut(brief,300),n)}}
 const view=r=>r&&({id:r.id,name:r.name,host:r.host,port:r.port,user:r.user,note:r.note,state:r.state,last:r.last,info:P(r.info,{}),seen:iso(r.seen),checked:iso(r.checked),...(g=>({working:g?.goal||'',until:g?iso(g.until):''}))([...grants].filter(([k,g])=>k.startsWith(r.id+'/')&&g.until>ms()).map(x=>x[1]).sort((a,b)=>b.until-a.until)[0])})
 const list=space=>st('SELECT * FROM brain_machines WHERE space=? ORDER BY added,id').all(space).map(view)
 const get=(space,name)=>{const t=one(name),all=list(space);return all.find(m=>m.id===t)||all.find(m=>m.name===t)||all.find(m=>m.host===t)||all.find(m=>m.name.toLowerCase()===t.toLowerCase())||null}
 const mine=(space,id)=>{const r=row(id);ensure(r&&r.space===space,'这台设备已经不在名单里了');return r}
 const set=(id,o)=>{const k=Object.keys(o);if(!closed)st('UPDATE brain_machines SET '+k.map(x=>x+'=?').join(',')+' WHERE id=?').run(...k.map(x=>o[x]),id)}
 const journal=(space,id,limit=50)=>{const r=mine(space,id);return st('SELECT id,at,what,command,ok,brief FROM brain_machine_steps WHERE machine=? ORDER BY id DESC LIMIT ?').all(r.id,Math.max(1,Math.min(L.steps,Number(limit)||50))).map(({id:n,...j})=>({...j,at:iso(j.at),ok:j.ok===1,...(j.ok<0?{open:true,brief:busy.has(n)?'正在做':j.brief}:{})}))}
 // ---------- the key ----------
 async function ready(){
  if(existsSync(key)&&existsSync(key+'.pub'))return
  making||=new Promise((ok,no)=>{
   rmSync(key,{force:true});rmSync(key+'.pub',{force:true})
   const p=spawn(GEN,['-q','-t','ed25519','-N','','-C','studio-workbench-'+randomBytes(3).toString('hex'),'-f',key],{stdio:'ignore',windowsHide:true})
   p.once('error',()=>no(Error('这台电脑上没有 SSH 程序，装上「OpenSSH 客户端」再试')));p.once('close',c=>{if(c||!existsSync(key))return no(Error('没能在这台电脑上生成钥匙，检查磁盘空间后再试'));try{chmodSync(key,0o600)}catch{}ok()})
  }).finally(()=>making=null)
  await making
 }
 const publicKey=async()=>{await ready();return readFileSync(key+'.pub','utf8').trim()}
 // The line for somebody who puts the key there by hand.
 // It begins on a line of its own: many of these files do not end with one, and two keys on one line are one key.
 const inviting=async()=>'mkdir -p ~/.ssh && printf "\\n%s\\n" '+quote(await publicKey())+' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys'
 // ---------- one connection ----------
 function args(r,{first=false,password=false}={}){
  const o=(k,v)=>['-o',k+'='+v]
  return ['-F','none','-T','-p',String(r.port),...(password?[...o('PubkeyAuthentication','no'),...o('PreferredAuthentications','password,keyboard-interactive'),...o('NumberOfPasswordPrompts','1')]:['-i',key,...o('BatchMode','yes'),...o('PasswordAuthentication','no')]),
   ...o('IdentitiesOnly','yes'),...o('IdentityAgent','none'),...o('ForwardAgent','no'),...o('ClearAllForwardings','yes'),...o('PermitLocalCommand','no'),...o('ConnectTimeout',String(options.connect||8)),...o('ServerAliveInterval','15'),...o('ServerAliveCountMax','3'),
   // Who a machine is hangs on its entry here and not on its address, so a new address from the router changes nothing.
   ...o('UserKnownHostsFile','"'+hosts+'"'),...o('GlobalKnownHostsFile','/dev/null'),...o('HostKeyAlias',r.id),...o('CheckHostIP','no'),...o('UpdateHostKeys','no'),...o('StrictHostKeyChecking',first?'accept-new':'yes'),...o('LogLevel','ERROR'),'-l',r.user,'--',r.host]
 }
 // bash where there is one. A command that comes in without a login has a short PATH: Homebrew, Docker on a NAS.
 // How it ended is said by the machine itself: ssh gives 255 for a line that broke as well as for a command that failed so.
 const wrap=(command,mark)=>'echo '+mark+'$$ >&2; PATH="$PATH:/usr/local/bin:/usr/local/sbin:/opt/homebrew/bin:/usr/sbin:/sbin"; export PATH; if command -v bash >/dev/null 2>&1; then bash -c '+quote(command)+'; else sh -c '+quote(command)+'; fi; r=$?; echo '+mark+'end$r >&2; exit $r'
 function launch(r,{command,input=null,output=null,password='',first=false}){
  const mark='studio-'+randomBytes(6).toString('hex')+'-',env={PATH:process.env.PATH,HOME:process.env.HOME,LANG:'C',...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE}:{})}
  if(password){
   ensure(process.platform!=='win32','在 Windows 上还不能代填密码，按提示在那台设备上贴一行命令')
   writeFileSync(answer,'#!/bin/sh\nprintf \'%s\\n\' "$STUDIO_ANSWER"\n',{mode:0o700});chmodSync(answer,0o700);Object.assign(env,{SSH_ASKPASS:answer,SSH_ASKPASS_REQUIRE:'force',DISPLAY:process.env.DISPLAY||':0',STUDIO_ANSWER:password})
  }
  const p=spawn(SSH,[...args(r,{first,password:!!password}),wrap(command,mark)],{env,stdio:['pipe','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'})
  const flow=createFlow({max:Math.max(L.out,Math.floor((options.room?.()||0)/18)),onText:output?.text}),errors=[],sign=Buffer.from(mark+'end');let far='',early='',over=false,ended=false,held=Buffer.alloc(0)
  // The line about the end is for the workbench. A piece that may be the beginning of it waits for the rest.
  const heard=b=>{
   if(ended)return flow.feed('err',b);held=Buffer.concat([held,b]);const i=held.indexOf(sign)
   if(i>=0){const nl=held.indexOf(10,i);if(nl<0)return;ended=true;const rest=held.subarray(nl+1);if(i)flow.feed('err',held.subarray(0,i));held=Buffer.alloc(0);if(rest.length)flow.feed('err',rest);return}
   let k=Math.min(held.length,sign.length-1);while(k&&!held.subarray(held.length-k).equals(sign.subarray(0,k)))k--
   if(held.length>k)flow.feed('err',held.subarray(0,held.length-k));held=held.subarray(held.length-k)
  }
  p.stdin.on('error',()=>{});if(input)input.pipe(p.stdin);else p.stdin.end()
  p.stdout.on('data',b=>output?.bytes?output.bytes(b):flow.feed('out',b))
  p.stderr.on('data',b=>{
   if(far)return heard(b);if(over)return flow.feed('err',b)
   // Its number over there comes first. It is what can still be stopped when the line is cut.
   early+=b.toString('utf8');const m=new RegExp(mark+'(\\d+)\\r?\\n').exec(early);if(!m&&early.length<8000)return
   if(m){far=m[1];errors.push(early.slice(0,m.index));early=early.slice(m.index+m[0].length)}else over=true
   if(early)(far?heard:x=>flow.feed('err',x))(Buffer.from(early));early=''
  })
  const done=new Promise(ok=>{let fault=null;p.once('error',e=>{fault=e;ok({exit:null,fault})});p.once('close',exit=>{running.delete(it);for(const w of waiting.splice(0))w();if(early)errors.push(early);if(held.length&&!ended)flow.feed('err',held);ok({exit,fault,said:errors.join(''),began:!!far,ended})})}),it={id:r.id,done,flow,
   stop(){try{p.kill('SIGTERM')}catch{}setTimeout(()=>{try{p.kill('SIGKILL')}catch{}},1500).unref();return far}}
  running.add(it);return it
 }
 const reason=(v,flow)=>{const t=(v.said||'')+'\n'+flow.text();const hit=TROUBLE.find(([re])=>re.test(t));return hit?{code:hit[1],text:hit[2]}:{code:'unknown',text:'没有连上：'+(cut(t.trim().split('\n').at(-1),160)||'没有留下原因')}}
 // Cutting the line does not end what runs over there. → whether it is known to be gone.
 async function end(r,far){const it=launch(r,{command:stopAll(far)}),clock=setTimeout(()=>it.stop(),12000);try{const v=await it.done;return v.exit===0&&/^gone$/m.test(it.flow.text())}catch{return false}finally{clearTimeout(clock)}}
 // → {exit,out,ms,timedOut,lost,still}. `lost`: the line broke in the middle. `still`: stopped here, but maybe not over there.
 // Throws in plain words when the machine could not be reached at all.
 async function connect(r,{command,input,seconds=60,signal,onOutput,password,first,bytes}={}){
  ensure(!closed,'工作台正在关闭，重新打开后再试');ensure(!password||!/[\r\n\0]/.test(password),'密码里有换行，重新填一次');if(signal?.aborted)throw Error('已停止');await ready()
  // The next one waits its turn: a machine drops callers when about ten knock at the same moment.
  while(running.size>=L.parallel||[...running].filter(x=>x.id===r.id).length>=L.each){await new Promise(ok=>{waiting.push(ok);signal?.addEventListener('abort',ok,{once:true})});if(signal?.aborted)throw Error('已停止');ensure(!closed,'工作台正在关闭，重新打开后再试')}
  const began=Date.now(),it=launch(r,{command,input,password,first,output:{text:onOutput,bytes}});let late=false,stopped=false,far=''
  const stop=()=>{stopped=true;far=it.stop()},clock=setTimeout(()=>{late=true;far=it.stop()},Math.max(1,seconds)*1000);signal?.addEventListener('abort',stop,{once:true})
  let v;try{v=await it.done}finally{clearTimeout(clock);signal?.removeEventListener('abort',stop)}
  if(v.fault)throw Error(v.fault.code==='ENOENT'?'这台电脑上没有 SSH 程序，装上「OpenSSH 客户端」再试':'没能启动 SSH 程序')
  const still=(late||stopped)&&!!far&&!v.ended&&!(closed?false:await end(r,far))
  if(stopped)throw Error(still?'已停止。不过那边可能还在跑，没能连过去停掉它':'已停止')
  if(!v.began&&!late||v.exit===255&&!v.began){const why=reason(v,it.flow);set(r.id,{state:'away',last:why.text,checked:ms()});throw Object.assign(Error(why.text),{code:why.code,offline:true})}
  if(late&&!v.began){set(r.id,{state:'away',last:'连不上，等了很久没有回应',checked:ms()});throw Object.assign(Error('连不上，等了很久没有回应'),{code:'away',offline:true})}
  const lost=!late&&v.exit===255&&!v.ended;if(!lost)set(r.id,{seen:ms()});return {exit:lost?null:v.exit,out:it.flow.text().trimEnd(),ms:Date.now()-began,timedOut:late,still,lost,truncated:it.flow.truncated}
 }
 // ---------- the list ----------
 // One spelling for an address: 2130706433, 0x7f.1 and ::ffff:127.0.0.1 are all this computer.
 const plain=h=>{let t=String(h).replace(/%.*$/,'');try{t=new URL('http://'+(t.includes(':')?'['+t+']':t)).hostname.replace(/^\[|\]$/g,'')}catch{}const m=/^::ffff:([0-9a-f]+):([0-9a-f]+)$/i.exec(t);if(m){const [a,b]=[m[1],m[2]].map(x=>parseInt(x,16));t=[a>>8,a&255,b>>8,b&255].join('.')}return t.toLowerCase().replace(/\.$/,'')}
 const short=h=>h.toLowerCase().replace(/\.(?:local|lan|home)$/,'')
 const LOCAL=h=>{const t=plain(h);return /^(?:localhost|.*\.localhost)$/.test(t)||t==='::1'||t==='::'||/^127\./.test(t)||t==='0.0.0.0'||short(t)===short(hostname())||Object.values(networkInterfaces()).flat().some(i=>i&&plain(i.address)===t)}
 const HERE='这就是装着工作台的这台电脑，不用连接，直接让助手在工作间里办'
 // A name may lead back here as well. One that cannot be looked up is left to ssh, which says so.
 const elsewhere=async h=>{if(options.allowLocal||isIP(h))return;let clock;const all=await Promise.race([lookup(h,{all:true}).catch(()=>[]),new Promise(ok=>clock=setTimeout(ok,4000,[]))]);clearTimeout(clock);ensure(!all.some(a=>LOCAL(a.address)),HERE)}
 function described({name,host,port=22,user,note=''}){
  // As he types or copies it: full-width signs, the whole 「ssh root@… -p 2222」 of a tutorial, the page of a NAS.
  name=cut(name,30);let h=one(host).normalize('NFKC').replace(/[。｡]/g,'.').replace(/^ssh:\/\//i,'').replace(/\/+$/,'');let u=one(user).normalize('NFKC');port=Number(port)||22
  h=h.replace(/^ssh\s+/i,'').replace(/(?:^|\s+)-p\s*(\d+)(?=\s|$)/,(m,n)=>{port=Number(n);return ''}).trim()
  // The port in the address of a page is the one of the page.
  const web=/^https?:\/\/([^/?#]+)/i.exec(h);if(web)h=web[1].replace(/:\d+$/,'')
  const at=/^([^@\s]+)@(.+)$/.exec(h);if(at){u||=at[1];h=at[2]}const p=/^([^:]+|\[[^\]]+\]):(\d+)$/.exec(h);if(p){h=p[1];port=Number(p[2])}
  const six=/^\[([^\]]+)\]$/.exec(h);if(six)h=six[1]
  ensure(name,'给这台设备起个名字，比如「门店收银电脑」');ensure(h,'写明这台设备的地址，比如 192.168.1.20，或者服务器的公网地址')
  ensure(isIP(h)||/^(?=.{1,253}$)[A-Za-z0-9](?:[\w-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[\w-]*[A-Za-z0-9])?)*$/.test(h),'地址写得不对，应该像 192.168.1.20 或者 server.example.com')
  ensure(Number.isInteger(port)&&port>0&&port<65536,'端口要在 1 到 65535 之间，不知道就不写');ensure(/^[A-Za-z0-9_][A-Za-z0-9_.@\\-]{0,63}$/.test(u),'写明用哪个账号登录，云服务器一般是 root 或者 ubuntu')
  ensure(options.allowLocal||!LOCAL(h),HERE)
  return {name,host:h,port,user:u,note:cut(note,200)}
 }
 const install=async()=>{const pub=await publicKey(),body=pub.split(' ')[1];return 'umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && { grep -qF '+quote(body)+' ~/.ssh/authorized_keys || printf \'\\n%s\\n\' '+quote(pub)+' >> ~/.ssh/authorized_keys; } && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys'}
 async function add(space,o,{password='',signal}={}){
  const v=described(o),all=list(space),twin=all.find(m=>m.host===v.host&&m.port===v.port&&m.user===v.user);ensure(!twin,'这台设备已经在名单里，叫「'+twin?.name+'」');ensure(!all.some(m=>m.name===v.name),'已经有一台叫「'+v.name+'」的设备，换个名字');await elsewhere(v.host)
  const id='mc_'+randomBytes(8).toString('hex'),r={id,space,...v};st('INSERT INTO brain_machines(id,space,name,host,port,user,note,state,added) VALUES(?,?,?,?,?,?,?,?,?)').run(id,space,v.name,v.host,v.port,v.user,v.note,'new',ms())
  try{
   // It may know this workbench already: added before, or the line was put there by hand.
   let known=false;try{await connect(r,{command:'true',seconds:20,signal,first:true});known=true}catch(e){if(e.code!=='denied')throw e}
   if(!known){
    if(!password)throw Object.assign(Error('那台设备还不认识这个工作台。填一次登录密码，或者在那台设备上贴下面这一行，再点一次'),{code:'key',line:await inviting()})
    const x=await connect(r,{command:await install(),password,seconds:30,signal,first:true});ensure(x.exit===0,'登录上了，但是没能把钥匙放过去：'+cut(x.out.split('\n').at(-1),120))
    try{await connect(r,{command:'true',seconds:20,signal})}catch(e){throw e.code==='denied'?Error('密码是对的，但那台设备不允许用钥匙登录。要在它的 SSH 设置里打开「公钥认证」'):e}
   }
   const m=await check(space,id,{signal});step(id,{what:'加进名单',brief:m.info.system||''});return m
  }catch(e){forget(id);throw e}
 }
 function forget(id){
  st('DELETE FROM brain_machine_steps WHERE machine=?').run(id);st('DELETE FROM brain_machines WHERE id=?').run(id);for(const k of [...grants.keys()])if(k.startsWith(id+'/'))grants.delete(k)
  try{const keep=readFileSync(hosts,'utf8').split('\n').filter(l=>!l.startsWith(id+' '));writeFileSync(hosts,keep.join('\n'),{mode:0o600})}catch{}
 }
 function edit(space,id,{name,note}){const r=mine(space,id),o={};if(name!==undefined){o.name=cut(name,30);ensure(o.name,'名字不能空着');ensure(!list(space).some(m=>m.id!==r.id&&m.name===o.name),'已经有一台叫「'+o.name+'」的设备')}if(note!==undefined)o.note=cut(note,200);if(Object.keys(o).length)set(r.id,o);return view(row(r.id))}
 // The key over there is taken away as well when the machine answers; if not, that is said.
 async function remove(space,id,{signal}={}){
  const r=mine(space,id);let cleaned=false
  try{const x=await connect(r,{command:takeBack((await publicKey()).split(' ')[1]),seconds:20,signal});cleaned=x.exit===0}catch{}
  forget(r.id);return {name:r.name,cleaned}
 }
 async function check(space,id,{signal}={}){
  const r=mine(space,id),x=await connect(r,{command:LOOK,seconds:25,signal});const {whole,...info}=parseLook(x.out)
  // What the last look said is no longer true then.
  if(!info.os){const why=x.timedOut||x.lost?'连上了，但是没有等到回答，过一会儿再看':'连上了，但看不出它是什么系统。现在能管的是 Linux、Mac、群晖这类设备，Windows 还不行';set(r.id,{state:'warn',last:why,checked:ms()});throw Error(why)}
  // Half an answer is not "all fine".
  if(!whole)info.bad.push('看到一半就没有回应了，磁盘和容器可能没有看全')
  set(r.id,{state:info.bad.length?'warn':'ok',last:info.bad.join('；'),info:JSON.stringify(info),checked:ms(),seen:ms()});return view(row(r.id))
 }
 // All of them side by side; one that does not answer holds up nobody.
 async function checkAll(space,{signal}={}){const all=list(space),out=[];for(let i=0;i<all.length;i+=4)out.push(...await Promise.all(all.slice(i,i+4).map(m=>check(space,m.id,{signal}).catch(()=>view(row(m.id))))));return out.filter(Boolean)}
 // ---------- work ----------
 // The boss agreed to one job, in one conversation, on one machine. It ends by itself, and with the workbench.
 const grant=(space,id,thread,goal)=>{const r=mine(space,id);grants.set(r.id+'/'+thread,{until:ms()+L.grant,goal:cut(goal,120)});step(r.id,{what:'老板同意动手：'+cut(goal,150)})}
 const granted=(space,id,thread)=>{const g=grants.get(mine(space,id).id+'/'+thread);return g&&g.until>ms()?g:null}
 const revoke=(space,id)=>{const r=mine(space,id);let n=0;for(const k of [...grants.keys()])if(k.startsWith(r.id+'/')){grants.delete(k);n++}if(n)step(r.id,{what:'老板收回了同意'});return view(row(r.id))}
 async function run(space,id,{command,seconds=120,signal,onOutput,what=''}){
  const r=mine(space,id);command=String(command??'').trim();ensure(command,'没有写要执行的命令');ensure(command.length<=60000&&!command.includes('\0'),'命令太长了，写成脚本文件传过去再执行')
  seconds=Math.min(L.seconds,seconds);const wrote=begin(r.id,{what:what||command,command});let v;try{v=await connect(r,{command,seconds,signal,onOutput})}catch(e){wrote({ok:false,brief:e.message});throw e}
  if(v.timedOut)v.out+=(v.out?'\n':'')+'（超过 '+seconds+' 秒，'+(v.still?'这边不等了，那边可能还在跑':'已经停掉')+'）'
  wrote({ok:v.exit===0&&!v.timedOut,brief:v.lost?'连接中途断了，那边可能还在跑':v.timedOut?(v.still?'超时，那边可能还在跑':'超时停掉'):v.exit?complaint(v.out,v.exit).replace(/^：/,'').replace(/^（(.*)）$/,'$1'):v.out.split('\n').at(-1)});return v
 }
 const place=p=>{const t=String(p??'').trim();ensure(t&&t.length<=500&&!/[\0\n\r]/.test(t),'写明放在那台设备的哪个位置');ensure(!t.endsWith('/'),'位置要写到文件名为止');return /^~\//.test(t)?'"$HOME"/'+quote(t.slice(2)):quote(t)}
 // Written next to its place and moved there whole: a broken line leaves no half file behind. What was there before gives the
 // new one its owner and mode; a file with a key in it is for the account alone.
 const PRIVATE=/(?:^|\/)\.(?:env|netrc|pgpass|my\.cnf)[^/]*$|\.(?:pem|key|p12|pfx)$|(?:^|\/)\.ssh\/|(?:^|\/)id_\w+$/i
 async function send(space,id,{stream,size=0,path,signal,name='',secret=false}){
  const r=mine(space,id),to=place(path);ensure(size<=L.file,'这个文件超过 '+Math.round(L.file/1024**3)+' GB，太大了')
  const wrote=begin(r.id,{what:'传过去：'+(name||path)});let v;try{v=await connect(r,{command:PUT(to,size,secret||PRIVATE.test(path)),input:stream,seconds:L.transfer,signal})}catch(e){wrote({ok:false,brief:e.message});throw e}finally{stream?.destroy?.()}
  wrote({ok:v.exit===0,brief:v.lost?'连接中途断了：'+path:String(path)});ensure(!v.lost,'连接中途断了，不确定传到没有。先看看那边有没有这个文件，再决定要不要重传');ensure(!v.timedOut,'传了很久还没有传完，停下来了。网络太慢的话，先压缩一下再传');ensure(v.exit!==6,'那个位置是一个文件夹，把位置写到文件名为止');ensure(v.exit===0,v.exit===9?'没有传完整，那边没有留下半个文件。看看磁盘够不够、这个账号能不能写那个位置：'+cut(v.out.split('\n').at(-1),120):'没有传过去：'+cut(v.out.split('\n').at(-1),160));return {path:String(path),size}
 }
 async function fetch(space,id,path,{max=20*1024*1024,signal}={}){
  const r=mine(space,id),at=place(path),parts=[];let got=0
  const v=await connect(r,{command:'f='+at+'; [ -d "$f" ] && exit 6; [ -f "$f" ] || { echo "没有这个文件" >&2; exit 8; }; [ -r "$f" ] || exit 5; [ "$(wc -c < "$f" | tr -d " ")" -le '+max+' ] || { echo "太大" >&2; exit 7; }; cat "$f"',seconds:L.transfer,signal,bytes:b=>{got+=b.length;if(got<=max+1024)parts.push(b)}})
  step(r.id,{what:'取回来：'+path,ok:v.exit===0});ensure(v.exit!==8,'那台设备上没有「'+cut(path,120)+'」这个文件');ensure(v.exit!==6,'「'+cut(path,120)+'」是一个文件夹，先在那边打成一个压缩包，再取那个包');ensure(v.exit!==5,'登录用的这个账号没有权限看「'+cut(path,120)+'」');ensure(!v.timedOut&&!v.lost,'连接断了或者太慢，没有取完整，再取一次');ensure(v.exit!==7&&got<=max,'这个文件超过 '+Math.round(max/1048576)+' MB，放不进对话');ensure(v.exit===0,'没有取回来：'+cut(v.out.split('\n').at(-1),160))
  return {name:cut(String(path).split('/').at(-1),120),size:got,bytes:Buffer.concat(parts)}
 }
 // Now and then a look at all of them while the workbench is open, so that a full disk is noticed before he is told by a customer.
 let eye=null
 function watch(space){const every=options.watch??30*60000;if(!every||eye)return
  // A computer that just woke up has no network yet. What seems to be away is looked for once more, a minute later.
  const again=v=>{const gone=v.filter(m=>m.state==='away');if(gone.length&&!closed)setTimeout(()=>{if(!closed)for(const m of gone)check(space,m.id).catch(()=>{})},options.again??60000).unref?.()}
  const look=()=>{if(!closed&&!running.size&&list(space).length)checkAll(space).then(again).catch(e=>log?.warn('machines-watch',{msg:String(e?.message||'').slice(0,120)}))};eye=setInterval(look,every);eye.unref?.();setTimeout(look,Math.min(every,20000)).unref?.()}
 function close(){closed=true;clearInterval(eye);for(const p of running)p.stop();grants.clear()}
 return {list,get,add,edit,remove,check,checkAll,run,send,fetch,grant,granted,revoke,journal,publicKey,inviting,described,watch,close,live:()=>running.size}
}
