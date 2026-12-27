// Files that travel with a skill, the export pack, 「装到我的 AI 里」 and the sample Blender script.
// Synthetic data only. Every folder written here is a fake one under the test's temporary directory:
// nothing is written to the real ~/.claude or ~/.agents.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,readdirSync,rmSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {execFileSync,spawnSync} from 'node:child_process'
import {Practice as P} from '../src/practice.mjs'
import {SkillFileSamples,Starters} from '../src/starter.mjs'
import {plan,scan,apply,safePath,inside,packFor,MARK,targets} from '../src/skill-sync.mjs'
import {app} from '../src/server.mjs'
import {fresh,day,step} from './practice-fixtures.mjs'
const made=[]
const dir=p=>{const d=mkdtempSync(join(tmpdir(),p));made.push(d);return d}
after(()=>{for(const d of made)rmSync(d,{recursive:true,force:true})})

test('附带文件：路径规则按表格核对',()=>{
 const table=[
  ['scripts/scale_check.py',true],['references/rule-2026.md',true],['assets/sofa.glb',true],
  ['scripts/check.mjs',false],['references/check.md',false],['other/a.py',false],['scripts/../x.py',false],
  ['scripts/a/b.py',false],['scripts/尺寸.py',false],['scripts/a b.py',false],['/scripts/a.py',false],['scripts/.hidden',false],['scripts/noext',false]
 ]
 for(const [path,ok] of table){
  let passed=true;try{P.filePath(path)}catch{passed=false}
  assert.equal(passed,ok,path)
 }
 for(const [path,text] of [['scripts/a.py',true],['references/a.md',true],['assets/a.glb',false],['assets/a.png',false],['assets/a.svg',true]])assert.equal(P.isTextFile(path),text,path)
})

test('附带文件：加、改、删都是命令；文字文件存在记录里，原件存文件编号；上限与类型有提示',()=>{
 let s=step(fresh(),{type:'sk-note',text:'Blender 导入旧模型先核对单位'},'L1')
 s=step(s,{type:'sk-file-add',skill:'L1',path:'references/units.md',text:'# 单位\n先看场景单位。',note:'单位核对'})
 s=step(s,{type:'sk-file-add',skill:'lesson:L1',path:'assets/sofa.glb',file:'blob_abc',bytes:2048})
 let files=P.skillFiles(s,'L1')
 assert.deepEqual(files.map(f=>f.path),['assets/sofa.glb','references/units.md'])
 assert.equal(files[0].fileId,'blob_abc');assert.equal(files[0].bytes,2048);assert.equal(files[0].text,undefined)
 assert.equal(files[1].text,'# 单位\n先看场景单位。');assert.equal(files[1].bytes,new TextEncoder().encode('# 单位\n先看场景单位。').length);assert.equal(files[1].note,'单位核对')
 // Same path again replaces it.
 s=step(s,{type:'sk-file-add',skill:'L1',path:'references/units.md',text:'第二版'})
 assert.equal(P.skillFiles(s,'L1').find(f=>f.path==='references/units.md').text,'第二版')
 assert.equal(P.skillFiles(s,'L1').length,2)
 const refuse=[
  [{type:'sk-file-add',skill:'L1',path:'assets/a.glb',text:'不是文字'},/按原件上传/],
  [{type:'sk-file-add',skill:'L1',path:'scripts/a.py',text:'x'.repeat(P.FILES.inline+1)},/KB 以内/],
  [{type:'sk-file-add',skill:'L1',path:'assets/a.glb',file:'blob_x',bytes:P.FILES.max+1},/30 MB/],
  [{type:'sk-file-add',skill:'L1',path:'assets/a.glb',file:'../etc',bytes:10},/选一个文件/],
  [{type:'sk-file-add',skill:'nope',path:'scripts/a.py',text:'x'},/找不到这条做法/],
  [{type:'sk-file-add',skill:'L1',path:'scripts/check.mjs',text:'x'},/自动生成/],
  [{type:'sk-file-remove',skill:'L1',path:'scripts/none.py'},/已经不在/]
 ]
 for(const [c,re] of refuse)assert.throws(()=>step(s,c),re,JSON.stringify(c).slice(0,80))
 let full=s
 for(let i=0;i<P.FILES.count-2;i++)full=step(full,{type:'sk-file-add',skill:'L1',path:'scripts/f'+i+'.py',text:'print('+i+')'})
 assert.throws(()=>step(full,{type:'sk-file-add',skill:'L1',path:'scripts/one_more.py',text:'x'}),/最多带 200 个/)
 s=step(s,{type:'sk-file-remove',skill:'L1',path:'assets/sofa.glb'})
 assert.deepEqual(P.skillFiles(s,'L1').map(f=>f.path),['references/units.md'])
 assert.match(s.changes[0].msg,/已删掉附带文件 assets\/sofa\.glb/)
})
test('文件写在存、改经验的同一条命令里：规则和单独加一样，有一个不对就整条不存',()=>{
 let s=step(fresh(),{type:'sk-note',text:'给客户报价先问清数量',files:[{path:'references/a.md',text:'甲',note:'说明'},{path:'assets/b.xlsx',file:'blob_abc',bytes:9}]},'L2')
 assert.deepEqual(P.skillFiles(s,'L2').map(f=>[f.path,f.bytes]),[['assets/b.xlsx',9],['references/a.md',3]])
 const was=JSON.stringify(s.practice.lessons)
 for(const [c,re] of [[{files:[{path:'references/c.md',text:'好'},{path:'other/a.py',text:'x'}]},/文件名只能用/],[{drop:['references/none.md']},/已经不在/],[{files:['x']},/写得不对/]])assert.throws(()=>step(s,{type:'sk-note-edit',id:'L2',...c}),re)
 assert.throws(()=>step(s,{type:'sk-note',text:'另一条',files:[{path:'assets/a.glb',file:'../etc',bytes:1}]}),/选一个文件/);assert.equal(JSON.stringify(s.practice.lessons),was)
 const n=step(s,{type:'sk-note-edit',id:'L2',title:'报价',drop:['assets/b.xlsx'],files:[{path:'references/a.md',text:'乙'}]});assert.deepEqual(P.skillFiles(n,'L2').map(f=>f.text),['乙'])
 assert.equal(JSON.stringify(step(n,{type:'undo',key:n.undo[0].id}).practice.lessons),was,'一次撤回，文件和文字一起回来')
})

test('示例技能「跨项目模型导入尺度复核」带 Blender 脚本；采用模板时脚本一起带上；正文写明未实测',()=>{
 let s=fresh()
 const files=P.skillFiles(s,'scale')
 const py=files.find(f=>f.path==='scripts/scale_check.py')
 assert(py&&py.text===SkillFileSamples.scaleCheck)
 assert.match(py.note,/未在 Blender 里实测/)
 assert(files.some(f=>f.path==='scripts/check.mjs'&&f.generated))
 assert.match(SkillFileSamples.scaleCheck,/^# scale_check\.py[\s\S]*未在 Blender 里实测/)
 assert.doesNotMatch(SkillFileSamples.scaleCheck,/urllib|requests|socket|open\(|\.write\(|os\.remove|subprocess/,'脚本不联网、不写文件')
 const doc=P.markdown(s.practice.skills.find(f=>f.id==='scale').versions[0],s.practice.skills.find(f=>f.id==='scale'),s)
 assert.match(doc.body,/## 附带文件\n\n- \[scripts\/scale_check\.py\]\(scripts\/scale_check\.py\)（\d+ KB）：.*未在 Blender 里实测/)
 s=step(s,{type:'sk-adopt',pattern:'model-audit'},'T1')
 assert.deepEqual(P.skillFiles(s,'T1').filter(f=>!f.generated).map(f=>f.path),['scripts/scale_check.py'])
 assert.equal(Starters.find(t=>t.id==='model-audit').files[0].from,'scaleCheck')
})

test('导出包带上附带文件；原件只在要求时列出；AGENTS.md 目录写明每条附带了什么',()=>{
 let s=fresh()
 s=step(s,{type:'sk-file-add',skill:'dining',path:'references/clearance.md',text:'通道净距参考'})
 s=step(s,{type:'sk-file-add',skill:'dining',path:'assets/plan.png',file:'blob_plan',bytes:4096})
 const text=P.exportPack(s,day),all=P.exportPack(s,day,{files:true})
 assert(text.some(f=>f.path==='studio-dining/references/clearance.md'&&f.text==='通道净距参考'))
 assert(!text.some(f=>f.path==='studio-dining/assets/plan.png'))
 assert.deepEqual(all.filter(f=>f.fileId),[{path:'studio-dining/assets/plan.png',fileId:'blob_plan',bytes:4096}])
 assert(text.every(f=>typeof f.text==='string'),'不要原件时，全部是文字')
 const index=text[0].text
 assert.match(index,/studio-dining\/SKILL\.md\)　附带 assets\/plan\.png、references\/clearance\.md/)
 assert.match(index,/scripts\/ 是脚本，references\/ 是参考说明，assets\/ 是模板或素材/)
 const skill=text.find(f=>f.path==='studio-dining/SKILL.md').text
 assert.match(skill,/## 附带文件[\s\S]*assets\/plan\.png[\s\S]*references\/clearance\.md/)
 // The pack still fits the zip writer's path rule.
 for(const f of all)assert.match(f.path,/^(?:[a-zA-Z0-9_-]+\/){0,2}[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/,f.path)
})

test('装到我的 AI 里：plan 按表格给出写、删、不动、跳过',()=>{
 const want=[{path:'studio-a/SKILL.md',sha:'1'},{path:'studio-a/scripts/x.py',sha:'2'},{path:'studio-b/SKILL.md',sha:'3'},{path:'mine/SKILL.md',sha:'4'},{path:'../evil/SKILL.md',sha:'5'}]
 const existing=[
  {folder:'studio-a',marked:true,files:[{path:'studio-a/SKILL.md',sha:'1'},{path:'studio-a/scripts/x.py',sha:'old'},{path:'studio-a/old.md',sha:'9'}]},
  {folder:'studio-gone',marked:true,files:[{path:'studio-gone/SKILL.md',sha:'7'}]},
  {folder:'mine',marked:false,files:[{path:'mine/SKILL.md',sha:'8'}]},
  {folder:'studio-link',marked:true,link:true,files:[]}
 ]
 const p=plan(want,existing)
 assert.deepEqual(p.write,[{path:'studio-a/scripts/x.py',change:'update'},{path:'studio-b/SKILL.md',change:'new'}])
 assert.deepEqual(p.keep,['studio-a/SKILL.md'])
 assert.deepEqual(p.remove,['studio-a/old.md','studio-gone/SKILL.md'])
 assert.deepEqual(p.blocked.map(b=>b.folder),['mine','../evil/SKILL.md'])
 assert.deepEqual(plan([],[]),{write:[],remove:[],keep:[],blocked:[]})
 for(const [path,ok] of [['studio-a/SKILL.md',true],['a/b/c/d.md',true],['a/b/c/d/e.md',false],['../x',false],['a/../b',false],['./a',false],[MARK,false],['a/'+MARK,false],['a//b',false],['',false]])assert.equal(safePath(path),ok,path)
 assert.equal(inside('/t/skills','../x'),'');assert.equal(inside('/t/skills','a/b'),'/t/skills/a/b')
})

test('装到我的 AI 里：只动带标记的文件夹；第二次只更新改过的；删掉的技能文件夹一并删掉；链接不跟',()=>{
 const root=dir('studio-sync-'),target=join(root,'skills')
 mkdirSync(join(target,'studio-dining'),{recursive:true})
 writeFileSync(join(target,'studio-dining','SKILL.md'),'别人写的')               // same name, no marker: never touched
 mkdirSync(join(target,'my-own'));writeFileSync(join(target,'my-own','SKILL.md'),'我自己的技能')
 const outside=join(root,'outside');mkdirSync(outside)
 symlinkSync(outside,join(target,'studio-scale'))                                 // a link where a skill would go
 let s=fresh()
 const read=()=>null
 const run=(state)=>{
  const {files}=packFor(state,day,'claude',read)
  const p=plan(files.map(f=>({path:f.path,sha:require256(f.data)})),scan(target,new Set(files.map(f=>f.path.split('/')[0])),false))
  apply(target,files,p,'t')
  return p
 }
 const p1=run(s)
 assert.deepEqual(p1.blocked.map(b=>b.folder).sort(),['studio-dining','studio-scale'])
 assert.equal(readFileSync(join(target,'studio-dining','SKILL.md'),'utf8'),'别人写的')
 assert.equal(readFileSync(join(target,'my-own','SKILL.md'),'utf8'),'我自己的技能')
 assert.deepEqual(readdirSync(outside),[],'不跟着链接写')
 assert(existsSync(join(target,'studio-garden',MARK)))
 assert(existsSync(join(target,'studio-index','SKILL.md')))
 assert.match(readFileSync(join(target,'studio-index','SKILL.md'),'utf8'),/^---\nname: studio-index\n/)
 // Second run: nothing changed, nothing written.
 const p2=run(s)
 assert.equal(p2.write.length,0);assert(p2.keep.length>0)
 // A new lesson with a file, then the garden skill paused: one folder added, one removed.
 s=step(s,{type:'sk-note',text:'导入模型先在副本里核对三轴',slug:'model-copy'},'L9')
 s=step(s,{type:'sk-file-add',skill:'L9',path:'scripts/axes.py',text:'print("axes")'})
 s=step(s,{type:'sk-pause',family:'garden'})
 const p3=run(s)
 assert(p3.write.some(w=>w.path==='studio-model-copy/scripts/axes.py'))
 assert(p3.remove.some(r=>r.startsWith('studio-garden/')))
 assert(!existsSync(join(target,'studio-garden')),'不要了的技能文件夹整个删掉')
 assert(existsSync(join(target,'my-own','SKILL.md')))
 assert.equal(readFileSync(join(target,'studio-model-copy','scripts','axes.py'),'utf8'),'print("axes")')
 // A folder whose marker the boss deleted is left alone from then on.
 rmSync(join(target,'studio-model-copy',MARK))
 s=step(s,{type:'sk-file-remove',skill:'L9',path:'scripts/axes.py'})
 const p4=run(s)
 assert(p4.blocked.some(b=>b.folder==='studio-model-copy'))
 assert(existsSync(join(target,'studio-model-copy','scripts','axes.py')))
})

const require256=b=>createHash('sha256').update(b).digest('hex')

test('装到我的 AI 里：接口先给清单，确认时要带清单编号；目标只写到假的家目录下',async()=>{
 const folder=dir('studio-sync-srv-'),home=dir('studio-sync-home-')
 mkdirSync(join(home,'.claude'))
 const prev=process.env.STUDIO_SKILL_HOME
 process.env.STUDIO_SKILL_HOME=home
 const key=randomBytes(32).toString('hex')
 const server=app({folder,key,maintenance:false,transport:async()=>{throw Error('no provider')}})
 try{
  await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)})
  const base='http://127.0.0.1:'+server.address().port
  const call=(method,body)=>fetch(base+'/api/v1/skills/sync',{method,headers:{Authorization:'Bearer '+key,'X-Studio-Space':'demo','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}).then(async r=>({status:r.status,v:await r.json()}))
  const list=await call('GET')
  assert.equal(list.status,200)
  const byId=Object.fromEntries(list.v.targets.map(t=>[t.id,t]))
  assert.equal(byId.folder.dir,join(folder,'技能包'));assert.equal(byId.folder.available,true)
  assert.equal(byId.claude.dir,join(home,'.claude','skills'));assert.equal(byId.claude.available,true)
  assert.equal(byId.codex.dir,join(home,'.agents','skills'));assert.equal(byId.codex.available,false);assert.match(byId.codex.why,/没找到 Codex/)
  assert.equal((await call('POST',{target:'codex'})).status,400)
  assert.equal((await call('POST',{target:'nowhere'})).status,400)
  const dry=await call('POST',{target:'claude',dryRun:true})
  assert.equal(dry.status,200);assert.equal(dry.v.dryRun,true)
  assert(dry.v.write.some(w=>w.path==='studio-scale/scripts/scale_check.py'))
  assert(!existsSync(join(home,'.claude','skills')),'只看清单时什么都不写')
  assert.equal((await call('POST',{target:'claude',expect:'wrong'})).status,409)
  const done=await call('POST',{target:'claude',expect:dry.v.expect})
  assert.equal(done.status,200);assert.equal(done.v.done,true)
  assert.equal(readFileSync(join(home,'.claude','skills','studio-scale','scripts','scale_check.py'),'utf8'),SkillFileSamples.scaleCheck)
  const again=await call('POST',{target:'claude'})
  assert.equal(again.v.write.length,0)
  const folderDry=await call('POST',{target:'folder'})
  assert(folderDry.v.write.some(w=>w.path==='AGENTS.md'))
  const folderDone=await call('POST',{target:'folder',expect:folderDry.v.expect})
  assert.equal(folderDone.status,200)
  assert(existsSync(join(folder,'技能包','AGENTS.md')));assert(existsSync(join(folder,'技能包',MARK)))
  // Without the installation key (no admin identity) the route is closed.
  assert.notEqual((await fetch(base+'/api/v1/skills/sync',{headers:{'X-Studio-Space':'demo'}})).status,200)
 }finally{
  await new Promise(ok=>server.close(ok))
  if(prev===undefined)delete process.env.STUDIO_SKILL_HOME;else process.env.STUDIO_SKILL_HOME=prev
 }
})

test('三个目标的位置：数据目录、Claude Code 个人技能、Codex 个人技能（~/.agents/skills）',()=>{
 const t=targets('/data','/home/a')
 assert.deepEqual(t.map(x=>[x.id,x.dir]),[['folder','/data/技能包'],['claude','/home/a/.claude/skills'],['codex','/home/a/.agents/skills']])
 for(const x of t)assert(x.howto.length>20)
})

// Python is only used to compile the script and to compare its pure verdict() with the workbench check.
const python=spawnSync('python3',['--version']).status===0
test('Blender 脚本：语法检查通过，不在 Blender 里时的判断部分与「模型尺度」核对逐条一致',{skip:!python&&'这台电脑没有 python3'},()=>{
 const work=dir('studio-py-'),file=join(work,'scale_check.py')
 writeFileSync(file,SkillFileSamples.scaleCheck)
 execFileSync('python3',['-I','-m','py_compile',file],{env:{...process.env,PYTHONPYCACHEPREFIX:join(work,'cache')}})
 const cases=[
  {actual:2000,scene:200,tolerance:5},{actual:'1800',scene:'1801',tolerance:'2'},{actual:'1800',scene:'1803',tolerance:'2'},
  {actual:'1200.5',scene:'1200',tolerance:'0.5'},{actual:'2000',scene:'2000',tolerance:'0'},{actual:'2000'},{},{scene:'10',tolerance:'1'}
 ]
 const code=['import importlib.util,json,sys','sp=importlib.util.spec_from_file_location("m",sys.argv[1]);m=importlib.util.module_from_spec(sp);sp.loader.exec_module(m)','print(json.dumps([m.verdict(c.get("actual"),c.get("scene"),c.get("tolerance")) for c in json.loads(sys.argv[2])],ensure_ascii=False))'].join('\n')
 const got=JSON.parse(execFileSync('python3',['-I','-B','-c',code,file,JSON.stringify(cases)],{encoding:'utf8'}))
 cases.forEach((c,i)=>assert.deepEqual(got[i],P.measures('模型尺度',c),JSON.stringify(c)))
 const bad=spawnSync('python3',['-I','-B','-c',code,file,JSON.stringify([{actual:'12.3456',scene:'1',tolerance:'1'}])],{encoding:'utf8'})
 assert.notEqual(bad.status,0)
 assert.throws(()=>P.measures('模型尺度',{actual:'12.3456',scene:'1',tolerance:'1'}))
})

// The page code for 附带文件 and 「装到我的 AI 里」, loaded the way the build does, with the few page helpers it needs.
function loadPage(state,extra={}){
 const src=readFileSync(new URL('../src/skills-home.js',import.meta.url),'utf8')
 const h=(v='')=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
 const boxes=[]
 const env={s:state,d:day,P,h,ic:()=>'',b:(label,act)=>'<button data-act="'+h(act)+'">'+h(label)+'</button>',hint:t=>'<p class="hint">'+h(t)+'</p>',row:(l,v)=>'<div>'+h(l)+h(v)+'</div>',bar:(t,a='')=>'<h2>'+h(t)+'</h2>'+a,
  toolsBar:(...x)=>x.join(''),cut:(v,n=38)=>v.length>n?v.slice(0,n)+'…':v,skills:()=>state.practice.skills,openBox:(title,body,action,submit)=>boxes.push({title,body,action,submit}),
  ensure:(ok,t)=>{if(!ok)throw Error(t)},served:true,showcase:false,space:'private',models:[],DailySkills:{},document:{addEventListener(){}},...extra}
 const api=new Function(...Object.keys(env),src+';return {SkillFilesUI,SkillSync}')(...Object.values(env))
 return {...api,boxes}
}
test('页面：附带文件清单和装到我的 AI 里的清单都经过转义；离线版只给说明不写文件夹',async()=>{
 let s=fresh()
 s=step(s,{type:'sk-file-add',skill:'dining',path:'references/evil.md',text:'x',note:'<img src=x onerror=alert(1)>'})
 const page=loadPage(s)
 const html=page.SkillFilesUI.block('dining')
 assert.match(html,/references\/evil\.md/);assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);assert.doesNotMatch(html,/<img/)
 assert.match(html,/scripts\/check\.mjs[\s\S]*工作台自动生成/)
 const plan={id:'claude',title:'Claude Code',dir:'/h/.claude/skills',skills:3,write:[{path:'studio-a/<b>.md',change:'new'}],remove:['studio-old/SKILL.md'],keep:[],blocked:[{folder:'<script>',why:'这个文件夹不是工作台装的，没有动它'}],missing:[],expect:'abc'}
 const sync=loadPage(s,{api:async(path,body)=>{assert.equal(path,'skills/sync');assert.equal(body.dryRun,true);return plan}})
 await sync.SkillSync.preview('claude')
 const box=sync.boxes.at(-1)
 assert.equal(box.action,'skSync:claude');assert.equal(box.submit,'确认写入')
 assert.match(box.body,/studio-a\/&lt;b&gt;\.md/);assert.match(box.body,/&lt;script&gt;/);assert.doesNotMatch(box.body,/<script>|<b>\.md/)
 assert.match(box.body,/删掉（工作台以前装的，现在不要了） · 1/)
 const offline=loadPage(s,{served:false})
 await offline.SkillSync.open()
 assert.match(offline.boxes.at(-1).body,/~\/\.claude\/skills\/[\s\S]*~\/\.agents\/skills\//)
})
