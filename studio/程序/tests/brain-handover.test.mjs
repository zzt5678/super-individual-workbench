// 交出前核对 (docs/brain.md §15): what goes to people outside is read once more before the boss gets it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {app} from '../src/server.mjs'
import {answerOf,cellNumber,costs,strangers,sumsOf,totalOf} from '../src/brain/handover.mjs'
import {fakeModel} from './fake-model.mjs'
const KEY='k'.repeat(32),call=(name,args)=>({calls:[{name,args}]}),of=(t,k)=>t.items.filter(x=>x.k===k),words=t=>of(t,'text').map(x=>x.text).join('')
const isLook=b=>!b.tools&&/最后一道关/.test(b.messages[0]?.content||'')
// steps: the talk with tools; looks: what the second reader answers.
async function boot(t,steps,looks=[]){
 const asked=[],fake=await fakeModel([b=>{if(isLook(b)){asked.push(b);const x=looks.length>1?looks.shift():looks[0];return typeof x==='string'?x:JSON.stringify(x||{problems:[]})}if(!b.tools)return '{}';const s=steps.length>1?steps.shift():steps[0];return typeof s==='function'?s(b):s}]),folder=mkdtempSync(join(tmpdir(),'hand-'))
 const server=app({folder,key:KEY,maintenance:false,home:folder,brainOptions:{env:{STUDIO_CHAT_ENDPOINT:fake.endpoint,STUDIO_CHAT_MODEL:'fake'},options:{model:{backoff:1,retries:0},workshop:false}}});await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/',head={Authorization:'Bearer '+KEY,'X-Studio-Space':'private','Content-Type':'application/json'}
 t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections()});await fake.close();await wait(20);rmSync(folder,{recursive:true,force:true})})
 await fetch(base+'brain/consent',{method:'POST',headers:head,body:'{"on":true}'})
 const store=server.studio.store,put=c=>store.apply('private',c,{actor:'owner'}).state
 for(const [name,client] of [['半日咖啡','方老板'],['拾光咖啡馆','周姐']])put({type:'project',name,category:'商业',phase:'',size:98,style:'',palette:'',brief:'',next:'',owner:'self',art:0,client})
 put({type:'staff',name:'陈静',role:'设计师'})
 let n=0;const say=async text=>{const r=await fetch(base+'brain/send',{method:'POST',headers:head,body:JSON.stringify({id:'turn_'+String(++n).padStart(6,'0'),thread:'thread_0001',text})});return (await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6))).at(-1).turn}
 return {say,asked,fake,store,put}
}
const PAPER='# 报价单\n\n| 项目 | 数量 | 单价 | 金额 |\n|---|---|---|---|\n| 装修 | 98 | 1,000 | 98,000 |\n| 家具 | 98 | 200 | 19,600 |\n| 合计 | | | 117,600 |\n'
const doc=(text,o={})=>call('write_document',{title:'半日咖啡报价单',markdown:text,...o}),bad={problems:[{where:'拾光咖啡馆的单价',why:'这是别的客户的成交价',fix:'删掉这一句'}]}
test('给外面的文件先核对；挑出的毛病交回去改好再给老板，卡片上有标记',async t=>{
 const x=await boot(t,[doc(PAPER+'\n单价参照拾光咖啡馆。',{reader:'外面',to:'方老板'}),b=>{const l=b.messages.at(-1).content;assert.match(l,/还没有交给老板/);assert.match(l,/别的客户的成交价[\s\S]*删掉这一句/);return doc(PAPER,{reader:'外面',to:'方老板'})},'报价单好了。'],[bad,{problems:[]}])
 const r=await x.say('给方老板出一份半日咖啡的报价单，98 平');assert.equal(words(r),'报价单好了。');const a=of(r,'artifact');assert.equal(a.length,1);assert.equal(a[0].checked,true);assert.doesNotMatch(a[0].preview,/拾光/)
 // A fresh reading: the paper, his words, what the program saw. Not the writer's talk.
 assert.equal(x.asked.length,2);const q=x.asked[0].messages;assert.equal(q.length,2);assert.match(q[1].content,/给谁看：方老板[\s\S]*98 平[\s\S]*出现了别的客户或项目的名字：拾光咖啡馆[\s\S]*单价参照拾光/);assert.match(q[1].content,/「金额」：2 行加起来是 117,600/);assert.match(x.asked[1].messages[1].content,/上一遍已经指出过[\s\S]*别的客户的成交价/)
})
test('写的人不同意就不改：同一份再交一次就给，疑问让他告诉老板；最多看两遍',async t=>{
 const same=doc(PAPER,{reader:'外面'}),x=await boot(t,[same,same,b=>{assert.match(b.messages.at(-1).content,/doubts/);return '好了。'}],[bad])
 const r=await x.say('出一份半日咖啡的报价单');assert.equal(of(r,'artifact').length,1);assert.equal(x.asked.length,1)
 const y=await boot(t,[doc(PAPER+'甲',{}),doc(PAPER+'乙',{}),b=>{assert.match(b.messages.at(-1).content,/doubts/);return '好了。'}],[bad]);const s=await y.say('出一份半日咖啡的报价单');assert.equal(of(s,'artifact').length,1);assert.equal(y.asked.length,2)
})
test('自己看的、公司内部的不核对；短消息没有可疑处也不耽误',async t=>{
 const x=await boot(t,[doc(PAPER,{reader:'自己'}),doc(PAPER+'拾光咖啡馆',{reader:'内部'}),call('draft_message',{to:'方老板',text:'方老板，明天下午三点我们过去量尺寸。'}),call('draft_message',{to:'陈静',text:'照拾光咖啡馆的做法来。'}),'好了。'])
 const r=await x.say('准备一下半日咖啡的东西');assert.equal(of(r,'artifact').length,4);assert.equal(x.asked.length,0);assert.equal(of(r,'artifact').some(a=>a.checked),false)
 const y=await boot(t,[call('draft_message',{to:'方老板',text:'方老板，价格和拾光咖啡馆一样。'}),call('draft_message',{to:'方老板',text:'方老板，报价明天给你。'}),'好了。'],[bad,{problems:[]}]);const s=await y.say('给方老板回个话');assert.equal(y.asked.length,2);assert.equal(of(s,'artifact').length,1);assert.equal(of(s,'artifact')[0].checked,true)
})
test('核对的那一步失败了不耽误交活；程序看见的别家名字还是会提醒一次',async t=>{
 const x=await boot(t,[doc(PAPER,{}),'好了。'],['我看不出问题']);const r=await x.say('出一份半日咖啡的报价单');assert.equal(of(r,'artifact').length,1);assert.equal(!!of(r,'artifact')[0].checked,false)
 const y=await boot(t,[doc(PAPER+'参照拾光咖啡馆',{}),b=>{assert.match(b.messages.at(-1).content,/别的客户或项目的名字：拾光咖啡馆/);return doc(PAPER,{})},'好了。'],['不是 JSON']);assert.equal(of(await y.say('出一份半日咖啡的报价单'),'artifact').length,1)
})
test('程序自己查的几样：合计、单价乘数量、别家的名字、内部的成本价',()=>{
 for(const [t,n] of [['−10,080',-10080],['+1,620 元',1620],['**12,448**',12448],['¥ 98.5',98.5],['36 平 × 390',null],['2026-01-05',null],['',null]])assert.equal(cellNumber(t),n,t)
 const l=sumsOf('| 项 | 数量 | 单价 | 金额 |\n|--|--|--|--|\n| 减地砖 | 36 | 280 | −10,080 |\n| 加木地板 | 36 | 390 | 14,000 |\n| 合计 | | | 3,960 |').join('\n');assert.match(l,/加起来是 3,920（正的 14,000，负的 -10,080）；表里写的是 合计 3,960/);assert.match(l,/36 × 390 = 14,040，表里写的是 14,000/)
 const s={projects:[{id:'a',name:'云栖苑1203',client:'王先生'},{id:'b',name:'东湖别墅',client:'李女士'}],company:{ledgers:[{id:'l',name:'材料下单',fields:[{key:'p',name:'项目',type:'project'},{key:'v',name:'供应商',type:'text'},{key:'m',name:'进价',type:'money'}]},{id:'c',name:'客户',fields:[{key:'n',name:'客户',type:'text'}]}],entries:[{id:'1',ledger:'l',values:{p:'a',v:'宏瓷',m:10080}},{id:'2',ledger:'c',values:{n:'南门面包店'}}]}}
 assert.deepEqual(strangers(s,{text:'王先生您好，参照东湖别墅和南门面包店',about:'给王先生的变更单'}).sort(),['东湖别墅','南门面包店'].sort());assert.deepEqual(strangers(s,{text:'云栖苑1203，宏瓷的砖',about:'给王先生的变更单'}),[])
 assert.match(costs(s,'地砖 10,080 元').join(),/台账「材料下单」的「进价」/);assert.deepEqual(costs(s,'地砖 9,000 元'),[])
 assert.equal(totalOf('{"lines":[["木地板",14040],["退砖",-9072]],"total":4968,"problems":[]}'),null);assert.equal(totalOf('{"lines":[],"total":null}'),null);assert.match(totalOf('{"lines":[["木地板",14040],["退砖","−9,072"],["退沙发",-13020]],"total":"12,448"}').why,/是 8,052，文件写的是 12,448/)
 assert.equal(answerOf('不是'),null);assert.deepEqual(answerOf('```json\n{"problems":[{"where":"a","why":""},{"why":"错了"}]}\n```'),[{where:'',why:'错了',fix:''}])
})
test('只改几处：写标题和要换的原文就行；没交出去的那份也读得到；旧的一版让位',async t=>{
 const edit=(old,neu)=>call('write_document',{title:'半日咖啡报价单',edits:[{old,new:neu}],reader:'外面'})
 const x=await boot(t,[doc(PAPER+'\n参照拾光咖啡馆。',{reader:'外面'}),call('read_file',{file:'半日咖啡报价单'}),b=>{assert.match(b.messages.at(-1).content,/参照拾光咖啡馆/);assert.match(b.messages.at(-1).content,/还没有交出去/);return edit('参照拾光','x')},'报价单在下面。',
  // Another day, another sentence: the finished one is found by its title and changed in one place.
  call('find',{query:'报价单'}),b=>{assert.match(b.messages.at(-1).content,/你写过的文档/);return edit('98,000','96,000')},b=>edit('没有这句','y'),b=>{assert.match(b.messages.at(-1).content,/在文里找不到/);return '改好了。'}],[bad,{problems:[]}])
 const a=await x.say('出一份半日咖啡的报价单');assert.equal(of(a,'artifact').length,1);assert.match(of(a,'artifact')[0].preview,/x咖啡馆/)
 const b=await x.say('报价单里装修改成 96,000');const l=of(b,'artifact');assert.equal(l.length,1);assert.match(l[0].preview,/96,000/);assert.match(l[0].preview,/19,600/)
 const y=await boot(t,[doc(PAPER,{reader:'自己'}),edit('19,600','19,700'),'好了。']),c=await y.say('写给我自己看');const both=of(c,'artifact');assert.equal(both.length,2);assert.deepEqual(both.map(x=>!!x.old),[true,false])
})
test('退回来的文件不会丢：忘了再交、模型断了、中途停下，都原样给老板，疑问写在卡片上',async t=>{
 const leak=doc(PAPER+'参照拾光咖啡馆',{reader:'外面'})
 // He wants to finish without handing it in again: told once, then it goes out as it is.
 const x=await boot(t,[leak,'报价单写好了。',b=>{assert.match(b.messages.at(-1).content,/「半日咖啡报价单」还没有交给老板/);return '就这样。'}],[bad]);const a=of(await x.say('出一份半日咖啡的报价单'),'artifact')
 assert.equal(a.length,1);assert.match(a[0].doubts.join(),/别的客户的成交价/);assert.equal(a[0].checked,true)
 // The title alone hands it over unchanged.
 const y=await boot(t,[leak,call('write_document',{title:'半日咖啡报价单'}),'好了。'],[bad]);const b=of(await y.say('出一份半日咖啡的报价单'),'artifact');assert.equal(b.length,1);assert.match(b[0].preview,/装修/);assert.equal(b[0].doubts,undefined);assert.equal(y.asked.length,1)
 const z=await boot(t,[leak,{status:500}],[bad]);const r=await z.say('出一份半日咖啡的报价单');assert.equal(r.status,'failed');assert.equal(of(r,'artifact').length,1);assert.ok(of(r,'artifact')[0].doubts.length)
})
test('一次写几份，各核对各的：前一份的毛病不算在后一份头上，也没有份数上限',async t=>{
 const one=(n,text)=>({name:'write_document',args:{title:'文件'+n,markdown:'# '+n+'\n'+text,reader:'外面'}})
 const x=await boot(t,[{calls:[one('甲','参照拾光咖啡馆'),one('乙','拾光咖啡馆周姐是 520 元一平')]},{calls:[one('甲','干净'),one('乙','干净')]},'好了。'],[bad,bad,{problems:[]}]);const a=of(await x.say('给方老板出两份'),'artifact')
 assert.deepEqual(a.map(v=>v.title),['文件甲','文件乙']);assert.ok(a.every(v=>v.checked&&/干净/.test(v.preview)));assert.equal(x.asked.length,4);assert.doesNotMatch(x.asked[1].messages[1].content,/上一遍已经指出过/)
 const many=[...'一二三四五六七八'],y=await boot(t,[{calls:many.map(n=>one(n,'参照拾光咖啡馆'))},{calls:many.map(n=>one(n,'干净'))},'好了。'],[...many.map(()=>bad),{problems:[]}]);const b=of(await y.say('给方老板出八份'),'artifact');assert.equal(b.length,8);assert.ok(b.every(v=>/干净/.test(v.preview)))
})
test('核对的人看得到老板说过的全部条件、正在看的项目；没核对成就用程序查到的',async t=>{
 const x=await boot(t,['知道了。','好。','好。','好。','好。',doc(PAPER,{}),'好了。']);await x.say('半日咖啡给方老板报 80000，含税，质保三年');for(const w of ['付款分三次','抬头写我们公司','日期写今天','字大一点'])await x.say(w);await x.say('现在出报价单')
 assert.match(x.asked[0].messages[1].content,/老板的原话[\s\S]*含税，质保三年[\s\S]*付款分三次[\s\S]*现在出报价单/);assert.doesNotMatch(x.asked[0].messages[1].content,/这一步被中断/)
 // Nobody could look: a total that does not add up and an amount from nowhere are still pointed out once.
 const y=await boot(t,[doc(PAPER.replace('117,600','137,650'),{}),b=>{assert.match(b.messages.at(-1).content,/加起来是 117,600；表里写的是 合计 137,650/);assert.match(b.messages.at(-1).content,/137,650[\s\S]*出处|出处[\s\S]*137,650/);return doc(PAPER,{})},'好了。'],['不是 JSON']);const r=of(await y.say('半日咖啡，装修 98000，家具 19600，出报价单'),'artifact');assert.equal(r.length,1);assert.equal(!!r[0].checked,false)
})
test('程序查的几样不冤枉人：差额是普通一行，新旧单价不乘，二期不是一期，陈总不是陈静',async t=>{
 assert.deepEqual(sumsOf('| 项 | 金额 |\n|--|--|\n| 橱柜 | 20,000 |\n| 地砖升级补差额 | 3,920 |\n| 灯具 | 5,000 |\n| 合计 | 28,920 |'),['第 1 张表「金额」：3 行加起来是 28,920；表里写的是 合计 28,920'])
 assert.equal(sumsOf('| 项 | 数量 | 原单价 | 新单价 | 金额 |\n|--|--|--|--|--|\n| 地板 | 36 平 | 280 | 390 | 14,040 |').length,0);assert.equal(sumsOf('| 项 | 面积 | 数量 | 单价 | 金额 |\n|--|--|--|--|--|\n| 窗帘 | 2.4 | 3 | 900 | 2,700 |').length,0)
 const s={projects:[{id:'a',name:'东湖别墅',client:'李女士'},{id:'b',name:'东湖别墅二期',client:'张总'},{id:'c',name:'云栖苑1203',client:''}],company:{ledgers:[{id:'l',name:'订单',fields:[{key:'n',name:'客户',type:'text'},{key:'p',name:'产品名称',type:'text'}]}],entries:[{id:'1',ledger:'l',values:{n:'禾香楼',p:'橡木地板'}}]}}
 assert.deepEqual(strangers(s,{text:'和李女士家一样',about:'给东湖别墅二期报价'}),['李女士']);assert.deepEqual(strangers(s,{text:'橡木地板，和禾香楼的成交价一样',about:'给方老板报橡木地板的价'}),['禾香楼']);assert.deepEqual(strangers(s,{text:'云栖苑1203 变更单',about:'云栖苑王先生要改地板'}),[])
 const x=await boot(t,[call('draft_message',{to:'陈总',text:'陈总，拾光咖啡馆那边是 520 一平。'}),'好了。'],[{problems:[]}]);x.put({type:'project',name:'晨光书店',category:'商业',phase:'',size:60,style:'',palette:'',brief:'',next:'',owner:'self',art:0,client:'陈总'});const a=of(await x.say('给陈总回个话'),'artifact');assert.equal(a[0].title,'给陈总的消息');assert.equal(x.asked.length,1)
})
test('表里的数是全角打的，合计照样核对',()=>{
 for(const [t,n] of [['１，２００',1200],['－３００',-300],['￥１，２００．５０',1200.5]])assert.equal(cellNumber(t),n,t)
 assert.match(sumsOf('| 项目 | 金额 |\n|---|---|\n| 柜子 | １，２００ |\n| 台面 | ８００ |\n| 合计 | ２，１００ |').join(),/加起来是 2,000/)
})
