// 设置里的「我的设备」：没有这项功能就不出现；名字只当文字；密码只进一次请求；手机只能看。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../src/settings.js',import.meta.url),'utf8')
const h=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const box=(o={})=>({id:'mc_1',name:'云服务器',host:'192.0.2.7',port:22,user:'root',note:'放官网',state:'ok',last:'',checked:'2026-12-26T01:00:00Z',working:'',info:{system:'Ubuntu 24.04',up:900000,memory:{total:4,free:2},disks:[{at:'/',total:40,free:20}],boxes:[{name:'a',up:true}],failed:[]},...o})
function page({items=[box()],missing=false,host='127.0.0.1',seat=true,sure=true,answer}={}){
 const posts=[],seen={notices:[],asked:[],sheets:[],boxes:[],closed:0},line={hidden:true,pre:{textContent:''},querySelector(){return this.pre}}
 const api=async(path,o={})=>{if(path!=='brain/devices')return {};if(missing)throw Object.assign(Error('没有'),{status:404});if(o.method!=='POST')return {items};posts.push(o.body);return answer?.(o.body)||{items,log:[{at:'2026-12-26T01:00:00Z',what:'<b>看</b>',command:'echo <i>',ok:false,brief:'退出码 1'}],cleaned:false}}
 const given={h,b:(l,a,cls='',i='',more='')=>'<button data-act="'+h(a)+'" '+more+'>'+h(l)+'</button>',ic:()=>'',head:t=>t,hint:t=>'<p>'+h(t)+'</p>',field:(l,n,v)=>'<label>'+h(l)+'<input name="'+n+'" value="'+h(v)+'"></label>',duo:(a,c)=>a+c,ensure:(ok,m)=>{if(!ok)throw Error(m)},
  api,served:true,showcase:false,space:'private',s:{company:{}},d:'2026-12-26',view:11,localSeat:seat,location:{hostname:host,search:'',href:'x'},history:{state:null,replaceState(){}},window:{addEventListener(){},scrollTo(){}},matchMedia:()=>({matches:false}),
  document:{addEventListener(){},getElementById:id=>id==='devLine'?line:null,querySelector:()=>null,documentElement:{style:{},dataset:{}}},setTimeout:()=>0,clearTimeout(){},errorText:e=>e.message,notice:t=>seen.notices.push(t),draw(){},closeDialog(){seen.closed++},askSure:async t=>{seen.asked.push(t);return sure},openSheet:(x,o)=>seen.sheets.push([x,o.title]),openBox:(...a)=>seen.boxes.push(a),stamp:t=>t}
 const {Settings,setData}=new Function(...Object.keys(given),source+'\nreturn {Settings,setData}')(...Object.values(given)),ctx={served:true,showcase:false,offline:false,localSeat:seat},sec=Settings.get('devices')
 return {Settings,setData,sec,posts,seen,line,html:()=>sec.render({},ctx),load:()=>sec.load(ctx),act:a=>Settings.act('set:devices:'+a,{dataset:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},removeAttribute(){}}),shown:()=>Settings.groups().map(g=>g.title)}
}
const acts=x=>[...x.matchAll(/data-act="set:devices:([A-Za-z]+)/g)].map(m=>m[1]),form=v=>({elements:Object.fromEntries(Object.entries({name:'',host:'',user:'',port:'22',note:'',password:'',...v}).map(([k,x])=>[k,{value:x}]))})
test('旧服务器上不出现；示例数据里也不出现；还没有设备时说清能做什么',async()=>{
 const p=page();await p.load();assert(p.shown().includes('我的设备'));const old=page({missing:true});await old.load();assert(!old.shown().includes('我的设备'));const none=page({items:[]});await none.load();assert.match(none.html(),/每半小时看它一眼/);assert.deepEqual(acts(none.html()),['add'])
})
test('状态、余量、同意的范围写得明白；网页代码只当文字',async()=>{
 const evil='<img src=x>',p=page({items:[box(),box({id:'mc_2',name:evil,note:evil,state:'warn',last:'磁盘快满了：只剩 1 GB',working:'装官网 '+evil,until:'2026-12-26T03:00:00Z'}),box({id:'mc_3',name:'门店电脑',state:'away',last:'连不上，多半是没开机',port:2222})]});await p.load();const x=p.html()
 for(const t of ['正常','要留意','连不上','磁盘还空 20 / 40 GB','内存还空 2 / 4 GB','1 个容器在跑','磁盘快满了','root@192.0.2.7:2222','你同意过助手在上面办'])assert(x.includes(t),t);assert(!x.includes('<img'));assert.equal(acts(x).filter(a=>a==='revoke').length,1);assert(acts(x).includes('checkAll'))
 const phone=page({host:'192.168.1.5',seat:true});await phone.load();assert.deepEqual(acts(phone.html()),['log']);await p.act('log:mc_1');assert(!/<b>看<|<i>/.test(p.seen.sheets[0][0]));assert.match(p.seen.sheets[0][0],/没成：/)
})
test('加设备：密码进了请求就从页面上清掉；没有钥匙时给出要贴的那一行；连上了说一声',async()=>{
 const p=page({items:[],answer:b=>b.password?{items:[box()],id:'mc_1'}:{items:[],need:'key',line:"echo 'ssh-ed25519 AAAA'",error:'那台设备还不认识这个工作台'}});await p.load();await p.act('add');assert.match(p.seen.boxes[0][1],/type="password"/);assert.equal(p.seen.boxes[0][2],'coSet:devices:')
 let f=form({name:'云服务器',host:'192.0.2.7',user:'root'});await assert.rejects(p.Settings.submit('devices','',f),/还不认识/);assert.equal(p.line.hidden,false);assert.match(p.line.pre.textContent,/ssh-ed25519/);assert.equal(p.seen.closed,0)
 f=form({name:'云服务器',host:'192.0.2.7',user:'root',password:'Test-only 9'});await p.Settings.submit('devices','',f);assert.equal(p.posts.at(-1).password,'Test-only 9');assert.equal(f.elements.password.value,'');assert.equal(p.seen.closed,1);assert.match(p.seen.notices.at(-1),/连上了「云服务器」/)
 await p.Settings.submit('devices','mc_1',form({name:'官网服务器'}));assert.deepEqual(p.posts.at(-1),{op:'edit',id:'mc_1',name:'官网服务器',note:''})
})
test('移除先问一句，够不着的照实说；收回同意',async()=>{
 const p=page();await p.load();await p.act('remove:mc_1');assert.match(p.seen.asked[0],/钥匙会拿掉/);assert.match(p.seen.notices.at(-1),/没有拿掉/);await p.act('revoke:mc_1');assert.equal(p.posts.at(-1).op,'revoke');const no=page({sure:false});await no.load();await no.act('remove:mc_1');assert.equal(no.posts.length,0);await assert.rejects(p.act('check:mc_没有'),/不在名单/)
})
