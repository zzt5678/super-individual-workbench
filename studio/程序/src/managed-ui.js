// This section never accepts a provider key. The server owns the deployment address.
const ManagedUI=(()=>{
 const {profiles,refs,groups,actions,sample}=managedCatalog
 let state=null,scan=null,profile='studio',error='',busy='',note='',last=0,loading=null
 const seat=()=>served&&localSeat&&location.hostname==='127.0.0.1'
 const btn=(name,op,cls='plain',icon='')=>b(name,'set:managed:'+op,cls,icon,busy?'disabled':'')
 const cardLabels={setup:'部署卡',daily:'自动任务卡'}
 const statuses={ready:'已激活',pending:'处理中',ok:'已使用',denied:'已失效',expired:'已过期',used:'本期已用',failed:'调用未完成',upstream:'调用未完成',exhausted:'额度已用完'}
 const valid=c=>c&&c.expires>Date.now()&&c.remaining>0&&!['expired','denied','failed','upstream','exhausted'].includes(c.state)
 const expDate=ms=>{const t=new Date(ms);return isNaN(t)?'':t.getFullYear()+'年'+(t.getMonth()+1)+'月'+t.getDate()+'日'}
 const summary=c=>c?'尾号 '+c.suffix+' · '+(statuses[c.state]||'待核对')+' · 剩余 '+c.remaining+' 次 · '+expDate(c.expires)+'到期':'尚未激活'
 const dailyCopy='只发送待验收、进度受阻、等你决定、待确认、尚未发出这五类数量，每类最多记 99。不会发送姓名、任务内容和聊天记录。'
 function card(k){
  const c=state?.cards?.[k]
  const label=cardLabels[k]
  const replacement=c?'<summary>换一张'+label+'</summary>':''
  const field='<div class="msField"><label>'+label+'<input id="ms-'+k+'" type="password" maxlength="90" autocomplete="off" spellcheck="false" placeholder="粘贴发行方提供的'+label+'"></label>'+btn('激活'+label,'activate:'+k)+'</div>'
  return (c?setRow(label,summary(c),btn('刷新状态','status:'+k,'link')):'')+(c?'<details>'+replacement+field+'</details>':field)
 }
 function demo(){
  const facts={os:'mac',arch:'arm64',profile:'studio',tools:{node:true,git:true,code:true,python:true,jq:false,rg:false}}
  return {facts,node:'24',root:'~/StudioWorkspace-studio',source:'demo',plan:{actions:sample.actions.map(k=>actions[k]),tools:sample.tools,files:['开始使用.md','.gitignore','设计所.code-workspace','.ignore']}}
 }
 function planHTML(x){
  const {facts:f,plan:p}=x
  const count=Object.values(f.tools).filter(Boolean).length
  const os={mac:'macOS',windows:'Windows',linux:'Linux',other:'其他系统'}[f.os]
  const tools=Object.entries(refs).map(([id,t])=>'<li><div><a href="'+h(t.url)+'" target="_blank" rel="noreferrer noopener" title="打开 '+h(t.name)+' 开源主页">'+h(t.name)+'</a><small>'+h(t.guide)+'</small></div><span class="'+(f.tools[id]?'msOK':'msMiss')+'">'+ic(f.tools[id]?'circle-check':'circle-alert')+(f.tools[id]?'已找到':'未找到')+'</span></li>').join('')
  const issues=x.issue?'<p class="setInfo warnText" role="alert">'+h(x.issue)+'</p>':''
  const labels={demo:'示例方案',local:'本地方案',deepseek:'DeepSeek 建议',saved:'已保存的 DeepSeek 建议'}
  const plan='<div class="msPlan"><strong>'+h(labels[x.source])+' · '+h(profiles[f.profile])+'</strong><p class="msPath">'+h(x.root)+'</p>'+
   '<ol>'+p.actions.map(a=>'<li>'+h(a)+'</li>').join('')+'</ol>'+
   '<p class="hint">新文件 · '+h(p.files.join('、'))+'</p>'+
   (p.tools.length?hint('建议补齐 '+p.tools.map(t=>refs[t].name).join('、')+'。在工具清单中点名称查看开源项目，缺少这些工具也能创建目录。'):'')+'</div>'
  return '<div class="msSummary"><strong>'+count+' / '+Object.keys(refs).length+' 个工具已找到</strong><span>'+h(os+' · '+f.arch+' · Node.js '+x.node)+'</span></div>'+
   '<details class="msCheck"><summary>工具清单与开源项目</summary><ul>'+tools+'</ul>'+hint('按常用安装位置和 PATH 检查入口，除 Node.js 外不执行工具，不保证版本兼容。')+'</details>'+issues+plan
 }
 function section(){
  if(showcase||!served)return '<div class="msBox">'+hint('这是预览，未读取你的电脑，不会联网或创建文件。正式版可用一次性部署卡规划工作区，自动任务需要另外激活。')+planHTML(demo())+'</div>'
  if(!seat())return hint('请在工作台所在电脑上用启动器打开，再检查环境和管理授权。')
  if(!state)return setData.managed?.error?setFailed('managed')+btn('重新读取','load'):hint('正在读取本机设置…')
  const host=state.host,done=state.completed,c=state.cards.setup
  const options=Object.entries(profiles).map(([k,n])=>'<option value="'+k+'"'+(profile===k?' selected':'')+'>'+h(n)+'</option>').join('')
  return '<div class="msBox" aria-busy="'+!!busy+'">'+
   '<p>先检查工具，再核对将要创建的文件。检查不联网，不会安装软件或改动已有项目。</p>'+
   '<div class="msField"><label>这台电脑主要用来做什么<select id="msProfile"'+(busy?' disabled':'')+'>'+options+'</select></label>'+btn(scan?'重新检查':'检查这台电脑','check','plain','clipboard-check')+'</div>'+
   (scan?planHTML(scan):'')+
   (host?'<div class="msBlock"><h3>一次性部署</h3>'+hint('授权服务 '+host+'。只接受发行方的卡密，不要填 API 密钥。激活只绑定本机，不扣次数。')+card('setup')+'</div>':state.dayProject?setNote('本机的微信资料库已配置 24 小时部署授权，日常自动任务未开通。')+'<a class="plain" href="/projects/wechat">查看授权与执行记录</a>':setNote('本地版可以直接准备工作区。要用部署卡和自动任务卡，请使用发行方配置好授权地址的安装包。'))+
   (scan&&!scan.issue?'<div class="tools">'+btn('创建工作区','apply','mainBtn','folder-open')+(host&&valid(c)&&scan.source==='local'?btn('让 DeepSeek 规划 · 1 次','plan','plain','sparkles'):'')+'</div>':'')+
   (done?'<div class="msDone">'+ic('circle-check')+'<span>已创建 '+h(done.root)+'，共 '+done.dirs.length+' 个目录、'+done.files.length+' 个文件。</span></div>':'')+
   (host?'<div class="msBlock"><h3>每日待办排序 · '+(state.enabled?'已开启':'已关闭')+'</h3>'+hint('与部署卡和自备模型分开。工作台服务运行时，有待办时每天最多调用一次 DeepSeek，按 UTC 零点重置。只建议先后顺序，不更改任务。'+dailyCopy)+card('daily')+
   (state.daily?setNote(state.daily.period+' · '+state.daily.note+(state.daily.order?.length?' · '+state.daily.order.map(k=>groups[k]).join(' → '):'')):'')+
   (state.enabled?btn('暂停自动任务','pause','plain'):valid(state.cards.daily)?btn('开启每日排序','enable','plain'):'')+'</div>':'')+
   '<div id="msFeedback" tabindex="-1" role="'+(error?'alert':'status')+'" class="'+(error?'warnText':'')+'">'+h(busy||error||note)+'</div></div>'
 }
 async function load(){
  if(!seat())return
  if(!loading)loading=api('managed').then(r=>{state=r;last=Date.now();delete setData.managed}).finally(()=>{loading=null})
  return loading
 }
 async function act(raw){
  if(busy||!seat())return
  const [op,k]=raw.split(':')
  if(op==='load')return Settings.reload('managed')
  const host=state.host
  let path=op,body={},message=''
  if(op==='check'){profile=$('msProfile').value;body={profile};message='本机检查完成。未联网。'}
  if(op==='activate'){
   const input=$('ms-'+k),code=input.value.trim()
   if(!/^WB1-[SD]-[a-f0-9]{24}-[a-zA-Z0-9_-]{32}$/.test(code)){input.value='';input.focus();return notice('请输入发行方提供的卡密，请勿填写 API 密钥。')}
   if(!await askSure('将'+cardLabels[k]+'绑定到这台电脑？\n卡密和本机生成的公钥将发往 '+host+'。换机需要联系发行方。',{ok:'绑定本机'}))return
   input.value='';body={kind:k,code};message=cardLabels[k]+'已绑定。尚未调用模型。'
  }
  if(op==='status'){body={kind:k};message='已核对服务端授权。'}
  if(op==='plan'){
   const {os,arch,profile:scene,tools}=scan.facts
   const facts=os+' / '+arch+' · '+profiles[scene]+'\n'+Object.keys(tools).map(t=>refs[t].name+(tools[t]?' 有':' 无')).join('、')
   if(!await askSure('使用 1 次部署额度？\n下列信息经 '+host+' 发给 DeepSeek。\n'+facts+'\n不含路径、文件内容或聊天。发起调用后即计次，超时不自动重试。生成后还需你确认才会写入。',{ok:'生成方案'}))return
   body={token:scan.token};message='方案已生成。确认清单后再创建。'
  }
  if(op==='apply'){
   if(!await askSure('在本机创建新目录？\n'+scan.root+'\n'+scan.plan.dirs.join('、')+'\n'+scan.plan.files.join('、')+'\n不覆盖已有目录，不会执行脚本或安装软件。',{ok:'确认创建'}))return
   body={token:scan.token};message='工作区已准备好。'
  }
  if(op==='enable'||op==='pause'){
   if(op==='enable'&&!await askSure('开启每日待办排序？\n'+dailyCopy+'\n经 '+host+' 交给 DeepSeek。现在有待办会立即计 1 次，每个 UTC 日最多一次。失败后暂停。',{ok:'开启'}))return
   path='daily';body={on:op==='enable'};message=body.on?'已核对今日待办。':'已暂停后续调用，在途请求可能已计次。'
  }
  busy=op==='plan'?'正在生成方案…':'正在处理…';error='';note='';Settings.refresh('managed')
  try{
   const r=await api('managed/'+path,{method:'POST',body,timeout:44000})
   state=r;last=Date.now();note=message
   if(r.scan)scan=r.scan
   if(r.created)scan=null
   if(op==='enable')note=r.enabled?(r.daily?.note||'已开启。还没有待办，未调用模型。'):(r.daily?.note||'请刷新授权状态。')
   if(op==='status'&&k==='setup'&&scan&&!valid(r.cards.setup))scan=(await api('managed/check',{profile:scan.facts.profile})).scan
  }catch(e){error=errorText(e);try{await load()}catch{}}
  finally{busy='';Settings.refresh('managed');if(view===11){notice(error||note);if(op==='check'||op==='plan')$('set-managed')?.scrollIntoView({block:'start'})}}
 }
 function line(counts){
  if(!seat()||space!=='private')return ''
  if(!loading&&Date.now()-last>15*60000){
   last=Date.now();load().then(()=>{if(state?.daily&&view===0)draw()}).catch(()=>{})
  }
  const a=state?.daily
  const order=a?.period===new Date().toISOString().slice(0,10)?a.order?.filter(k=>counts[k]>0):null
  return order?.length?'<div class="msLine">'+ic('sparkles')+'<span>DeepSeek 建议先后顺序　'+h(order.map(k=>groups[k]).join(' → '))+'</span>'+btn('管理授权','go','link')+'</div>':''
 }
 document.addEventListener('change',e=>{if(e.target.id==='msProfile'){profile=e.target.value;scan=null;note='';error='';Settings.refresh('managed')}})
 Settings.register({id:'managed',order:15,title:'部署与授权',render:section,load,onAct:raw=>raw==='go'?Settings.open('managed'):act(raw)})
 async function inspect(profileId){
  if(!seat()||busy||!Object.hasOwn(profiles,profileId))return
  if(!state)await load()
  profile=profileId;scan=null;note=error=''
  Settings.refresh('managed')
  Settings.open('managed')
  if($('msProfile'))$('msProfile').value=profileId
  await act('check')
 }
 return {line,inspect}
})()
