// 本机工具。只保存表单草稿到当前页面内存，聊天内容不进 localStorage、模型、网址或日志。
const ProvisionUI=(()=>{
 const seat=()=>served&&localSeat&&space==='private'&&location.hostname==='127.0.0.1'
 const labels={reader:'本机聊天记录',catalog:'内置项目',github:'GitHub 项目',local:'本机目录',archive:'导出文件夹',tasks:'任务与设置'}
 let data=null,preview=null,selected='',busy='',error='',note='',poll=null,requestNo=0
 let person='',contacts=null,target='',from='',to='',page=null,saved=null,meta=null,wipeTimer=null
 const draft={github:'',local:'',archive:'',tasks:''}
 let query=''
 const tasks=[
  ['查找图纸','按图号或关键词定位到 PDF 的具体页面。','assistant:drawings',/图纸|图号|pdf|立面图/i],
  ['核对任务表','检查重复编号、负责人和截止日期。','assistant:tasks',/编号|任务清单|核对|csv|任务表/i],
  ['准备开发环境','检查 Git、编辑器、Python 等工具，创建开发与协作目录。','profile:dev',/开发|写代码|编程|python|git|node|工具|环境|代码/i],
  ['整理设计档案','按原始资料、设计过程、交付成果分开建目录。','profile:studio',/归档|档案|设计|资料|交付|工程|目录/],
  ['准备表格工作区','建立数据整理目录和 CSV、JSON 示例。','profile:data',/数据|表格|清洗|报表|excel|csv|json/i],
  ['接入本机聊天记录','按会话和日期查看现有记录。','tab:reader',/聊天工具|聊天|消息|记录/],
  ['部署语音桥','检查本机条件并准备离线版本。','check:voice',/语音|麦克风|远程|通话/i],
  ['接入开源项目','粘贴 GitHub 地址，或选择已有源码。','tab:github',/git|开源|仓库|源码|部署|安装/i],
  ['设置模型','选择自己的模型或本机 Ollama。','settings:ai',/模型|接口|ollama|ai|密钥/i],
  ['核对备份','查看最近备份，设置备份位置。','settings:data',/备份|恢复|迁移/],
  ['设置手机访问','查看同一网络的连接与配对。','settings:phone',/手机|配对|局域网|扫码/],
  ['修改所名和主色','调整工作台名称和外观。','settings:brand',/名称|改名|所名|颜色|主色|外观|品牌/]
 ]
 const id='provision',refresh=()=>Settings.refresh(id)
 const when=raw=>{const dt=new Date(raw),p=n=>String(n).padStart(2,'0');return dt.getFullYear()+'-'+p(dt.getMonth()+1)+'-'+p(dt.getDate())+' '+p(dt.getHours())+':'+p(dt.getMinutes())}
 const btn=(label,op,cls='plain',icon='',disabled=false)=>b(label,'set:provision:'+op,cls,icon,busy||disabled?'disabled':'')
 const msg=(text,warn=false)=>'<p class="pvNote'+(warn?' warnText':'')+'">'+h(text)+'</p>'
 const scopeText=()=>meta?'快照时间 '+when(meta.at)+'（本机时间）':'读取现有快照。查询时不会启动或刷新聊天工具。'
 const pathText=v=>'<div class="pvPath">'+h(v)+'</div>'
 const input=(field,label,value,placeholder='',type='text',extra='')=>'<label>'+h(label)+'<input id="pv-'+field+'" type="'+type+'" value="'+h(value)+'" placeholder="'+h(placeholder)+'" autocomplete="off" spellcheck="false" '+extra+'></label>'
 const post=(action,body={},timeout=50000)=>api('provision/'+action,{method:'POST',body,timeout})
 const anchor=()=>{if(view===11)document.getElementById('set-provision')?.scrollIntoView({block:'start'})}
 function clearChat(){
  clearTimeout(wipeTimer);person='';contacts=null;target='';page=null;saved=null;meta=null
 }
 function leave(){
  clearTimeout(poll);clearChat();requestNo++;error=note=busy=''
 }
 function wipeLater(){
  clearTimeout(wipeTimer)
  wipeTimer=setTimeout(()=>{clearChat();if(seat()&&view===11)refresh()},300000)
 }
 function monitor(){
  clearTimeout(poll)
  if(!data?.busy||view!==11||!seat())return
  poll=setTimeout(async()=>{
   try{
    const was=data?.job?.stage==='running'
    await load()
    if(was&&!data.busy){Settings.reload('managed');Settings.reload('watch')}
   }catch{error='暂时无法读取执行进度，请刷新状态。'}
   refresh()
  },950)
 }
 async function load(){
  if(!seat()){data=preview=null;clearChat();return}
  const r=await api('provision')
  if(!seat())return
  data=r
  if(!selected)selected=data.reader?'reader':'catalog'
  if(!from||!to)from=to=today()
  monitor()
 }
 function readerView(){
  if(data.dayProject)return msg('聊天资料库支持已配置的只读组件，也可粘贴聊天内容或导入文件。')+'<div class="tools"><a class="mainBtn" href="/projects/archive">打开聊天资料库</a>'+btn('粘贴聊天或选文件','paste','plain','clipboard-list')+'</div>'
  if(!data.reader)return msg('此副本没有绑定本机聊天记录查询工具。已有明文记录时可使用导入或文件夹同步。')+'<div class="tools">'+btn('粘贴聊天或选文件','paste','plain','clipboard-list')+btn('设置文件夹同步','tab:archive','link','folder-open')+'</div>'
  const chosen=contacts?.results.find(x=>x.id===target)
  const results=contacts&&!chosen?'<div class="pvResults">'+(contacts.results.length?contacts.results.map(x=>'<button type="button" class="pvResult" data-act="set:provision:pick:'+h(x.id)+'"><span class="pvKind">'+(x.group?'群聊':'个人')+'</span><span>'+h(x.label)+(x.note?' · '+h(x.note):'')+'</span>'+ic('chevron-right')+'</button>').join(''):msg('没有匹配的会话。请试试备注名、群名或更短的关键词。'))+(contacts.more?msg('只列出前 20 个匹配项，可以输入更完整的名称。'):'')+'</div>':''
  const dates=chosen?'<div class="pvSelection"><b>'+h(chosen.label)+'</b>'+btn('换会话','back','link')+'</div><div class="msField pvDates">'+input('from','从',from,'','date','max="'+h(today())+'"')+input('to','到',to,'','date','max="'+h(today())+'"')+btn('读取文字消息','read','mainBtn','search')+'</div>':''
  const batch=page?'<div class="pvReceipt"><div class="pvTitle"><strong>'+h(page.label)+' · '+page.messages.length+' 条</strong><small>'+h(page.from)+' 至 '+h(page.to)+'</small></div>'+
   (page.messages.length?'<ol class="pvMessages" tabindex="0" aria-label="只在本机显示的消息">'+page.messages.map(m=>'<li><small>'+h(m.sender)+'　'+h(m.time)+'</small><div>'+h(m.content)+'</div></li>').join('')+'</ol>':msg('这段日期内没有可读的文字消息。请核对时间和快照日期。'))+
   (saved?msg('已整理，新增 '+saved.fresh+' 条，跳过重复 '+saved.duplicates+' 条，待确认 '+saved.added+' 项。'):msg('只预览，不会自动存入工作台。整理后保存在本机数据和备份中，可到导入记录里管理。'))+
   '<div class="tools">'+(page.messages.length&&!saved?btn('整理这页到工作台','save','mainBtn','check'):'')+(page.more?btn('更早的 200 条','next','plain','history'):'')+btn('清除预览','clear','link')+'</div></div>':''
  return '<div class="pvTitle"><strong>查本机聊天记录</strong>'+btn('检查快照','status','link','refresh-cw')+'</div>'+
   msg(scopeText()+' · 只看选中的会话和日期，原文不交给模型。')+
   (!chosen?'<div class="msField">'+input('name','联系人或群聊',person,'输入昵称、备注或群名','search','maxlength="80"')+btn('找会话','search','mainBtn','search')+'</div>':'')+results+dates+batch+
   '<div class="tools">'+btn('已有文件或复制的聊天','paste','link','clipboard-list')+btn('其他来源','tab:archive','link')+'</div>'
 }
 function choose(){
  if(selected==='tasks'){
   const hits=query?tasks.filter(x=>x[3].test(query)):tasks.slice(0,3)
   return '<div class="msField">'+input('value','想在这台电脑上做什么？',draft.tasks,'例如，帮我准备 Python 开发环境','search','maxlength="180"')+btn('查找任务','match','mainBtn','search')+'</div>'+
    msg(query?(hits.length?'选择一项开始。写入或修改设置前会先让你核对。':'暂时没有对应的操作。可换个说法，或从内置项目开始。'):'常用任务。描述只在本机匹配，不会发给模型。')+
    hits.map(([name,detail,op])=>setRow(name,detail,btn(op.startsWith('profile:')?'检查本机':'打开',op,'link','arrow-right'))).join('')
  }
  if(selected==='reader')return readerView()
  if(selected==='catalog')return (data.dayProject?'<div class="pvCatalog"><div class="pvIcon">'+ic('archive')+'</div><div><strong>聊天资料库 · 只读查询</strong><small>本机部署与验收</small></div><a class="plain" href="/projects/archive">打开项目</a></div>':'')+(typeof AgentUI!=='undefined'?AgentUI.cards():'')+data.catalog.map(x=>'<div class="pvCatalog"><div class="pvIcon">'+ic('box')+'</div><div><strong>'+h(x.name)+'</strong>'+msg(x.about)+'<small>'+(x.id==='voice'?'随程序提供':h(x.repo))+' · '+h(x.commit.slice(0,8))+'</small></div>'+btn('检查本机','check:'+x.id,'mainBtn','scan-line',data.busy)+'</div>').join('')+
   (data.favorites.length?'<div class="pvTitle"><strong>我的常用项目</strong><small>仅保存在这台电脑上</small></div>'+data.favorites.map(f=>'<div class="pvItem"><strong>'+h(f.name)+'</strong>'+pathText(f.address)+'<div class="tools">'+btn('重新检查','saved:'+f.id,'plain','scan-line',data.busy)+btn('移出常用','unbookmark:'+f.id,'link')+'</div></div>').join(''):'')
  const details={
   github:['公开仓库地址','https://github.com/作者/项目','按提交号核对文件。静态网站、已适配的应用和支持的 Node 网页服务可在本机启动，其他项目会列明准备结果。'],
   local:['项目文件夹','粘贴本机项目的完整路径','检查入口和依赖，只在新目录中准备。跳过隐藏文件、链接和常见凭据文件。'],
   archive:['独立的导出文件夹','留空自动创建专用文件夹','只用本机规则读取 TXT、CSV、JSON 或 HTML 聊天导出。工作台运行时每 10 分钟检查新增消息。']
  }[selected]
  return msg(details[2])+'<div class="msField">'+input('value',details[0],draft[selected],details[1],'text','maxlength="1000"')+btn(selected==='github'?'获取并检查':'检查本机','check','mainBtn','scan-line',data.busy)+'</div>'
 }
 function review(){
  const x=preview
  const head='<div class="pvTitle"><strong>'+h(x.name)+'</strong>'+btn('重新选择','reset','link')+'</div>'
  if(x.kind==='archive')return head+pathText(x.path)+msg((x.create?'将创建专用空目录。':'已发现 '+x.count+' 个候选文件，抽查识别 '+x.sample+' 条消息，写入中 '+x.settling+' 个，跳过 '+x.skipped+' 个。')+' 仅本机读取并去重，工作台运行期间每 10 分钟检查一次。')+btn('接入并整理','start:local','mainBtn','check')
  const env={mac:'macOS',windows:'Windows',linux:'Linux',other:'其他系统'}[x.facts.os]+' · '+x.facts.arch+' · Node '+x.node
  const available=x.choices.map(c=>'<li>'+h(c.label)+(c.entry?' <code>'+h(c.entry)+'</code>':'')+(c.count?' · '+c.count+' 项依赖':'')+'</li>').join('')
  const network=x.choices.some(c=>c.count)
  const detail=(x.source==='catalog'?'':x.favorite?msg('已加入常用，下次可从「内置项目」重新检查。'):btn('加入常用项目','bookmark:'+x.token,'link','bookmark'))+'<details><summary>来源与检查明细</summary>'+pathText(x.location)+msg((x.commit?'提交 '+x.commit+' · ':'')+'内容校验 '+x.revision+' · 跳过 '+x.skipped+' 项')+x.notes.map(t=>msg(t)).join('')+'</details>'
  return head+msg(env+' · 已核对 '+x.count+' 个文件')+(x.guide.length?msg('从项目说明识别到 '+x.guide.join('、')):'')+'<div class="pvReceipt"><strong>将写入新目录</strong>'+pathText(x.root)+'<ol class="pvSteps">'+available+'</ol>'+(x.fields.length?msg('生成 studio.local.json，写入 '+x.fields.join('、')):'')+
   msg('按条件选择一种方式。'+(network?'可能访问 npm 或 PyPI 下载锁定依赖。':'')+'不会覆盖原件。'+(x.voice?'麦克风授权和系统音频设备由你控制。':''))+'</div>'+detail+
   '<div class="tools">'+btn('本机自动部署','start:local','mainBtn','check',data.busy)+(x.model?btn('交给 '+x.model.name,'start:own','plain','sparkles',data.busy):'')+(x.hosted?btn('在线模型部署 · 1 份','start:hosted','plain','sparkles',data.busy):'')+'</div>'+
   msg(x.model||x.hosted?'模型只收到系统、架构、工具状态、项目分类、可选动作和错误类别。最多规划一次、修复两次。':'本机规则可直接执行，不消耗额度。使用自己的模型时，在「AI」中设置并同意后重新检查。')
 }
 function progress(){
  const j=data?.job
  if(!j||preview||selected==='reader'&&j.stage!=='running')return ''
  const working=j.stage==='running',ok=j.stage==='done'
  const app=data.apps.find(x=>x.id===j.id)
  if(app?.archived||j.folder&&!data.folders.some(x=>x.id===j.folder))return ''
  const current=app?.stage==='site'&&!app.url?'项目已停止，上次部署检查通过。':j.result
  return '<div class="pvReceipt" role="status"><div class="pvTitle"><strong>'+ic(working?'activity':ok?'circle-check':'circle-alert')+h(j.name)+'</strong><small>'+h(when(j.at))+'</small></div>'+
   msg(current||j.logs.at(-1)?.message||'准备中…',!working&&!ok)+
   (j.logs.length?'<details><summary>执行记录 · '+j.logs.length+' 步</summary><ol class="pvSteps">'+j.logs.map(x=>'<li>'+h(x.message)+'</li>').join('')+'</ol></details>':'')+
   (working?btn('停止本次任务','cancel:'+j.id,'plain'):'')+'</div>'
 }
 function historyView(){
  const apps=data.apps.filter(x=>!x.archived),folders=data.folders
  const row=x=>{
   const label=x.url?'本机运行中':({app:'已安装',web:'已停止',site:'已停止',portable:'离线版可用',prepared:'环境已准备',failed:'未完成',cancelled:'已停止',creating:'正在准备',interrupted:'上次被中断'})[x.stage]||'检查目录'
   const open=x.stage==='app'?btn('打开应用','open:'+x.id,'primary','arrow-up-right'):x.url?'<a href="'+h(x.url)+'" class="pvOpen" target="_blank" rel="noreferrer noopener">打开项目'+ic('arrow-up-right')+'</a>':''
   const control=x.stage==='app'||x.url?btn('停止','stop:'+x.id,'plain'):['site','web'].includes(x.stage)?btn('启动','restart:'+x.id,'plain','refresh-cw'):''
   return '<div class="pvItem"><div class="pvTitle"><strong>'+h(x.name)+'</strong><small>'+h(label)+'</small></div>'+
    pathText(x.root+(x.stage==='portable'?'/project/VoiceBridge.html':''))+
    (x.stage==='prepared'?msg('入口和依赖准备完成，未运行项目脚本。'):'')+
    '<div class="tools">'+open+control+btn('复制位置','copy:'+x.id,'link','copy')+btn('撤回','archive:'+x.id,'link')+'</div></div>'
  }
  return apps.map(row).join('')+folders.map(x=>'<div class="pvItem"><div class="pvTitle"><strong>聊天工具文件夹 · '+(x.on?'同步中':'已暂停')+'</strong><small>仅本机规则</small></div>'+pathText(x.path)+msg(x.error||x.problem||('累计新增 '+(x.fresh||0)+' 条 · 进入待确认 '+(x.added||0)+' 项 · 等待 '+(x.pending+x.settling)+' 个 · 跳过 '+((x.unread||0)+(x.skippedCount||0))+' 个'),!!(x.error||x.problem))+
   '<div class="tools">'+(x.on?btn('现在读取','sync:'+x.id,'plain','refresh-cw')+btn('暂停','pause:'+x.id,'link'):btn('恢复','resume:'+x.id,'plain'))+btn('停止接入','detach:'+x.id,'link')+'</div></div>').join('')
 }
 function render(s,c){
  if(c.showcase||c.offline)return setNote('在本机版中按这台电脑的环境部署项目、接入已有的聊天查询工具。体验页不会访问本机文件。')
  if(!seat())return setNote('请在安装工作台的电脑上进入「我的设计所」使用。')+(localSeat&&space==='demo'?b('进入我的设计所','swap','plain'):'')
  if(!data)return setNote(error||setData.provision?.error||'正在读取本机工具…')+btn('刷新','load','link')
  const tabs=['reader','catalog','github','local','tasks']
  if(selected==='archive')tabs.push('archive')
  return '<div class="msBox pvBox"><div class="pvTabs" role="group" aria-label="本机任务">'+tabs.map(k=>b(labels[k],'set:provision:tab:'+k,'pvTab','',('aria-pressed="'+(selected===k)+'" '+(busy?'disabled':'')))).join('')+'</div>'+
   '<div class="pvPanel">'+(preview?review():choose())+'<div class="pvFeedback" role="'+(error?'alert':'status')+'">'+(busy?msg(busy):error?msg(error,true):note?msg(note):'')+'</div></div>'+
   progress()+historyView()+'<div class="pvFoot">'+btn('检查开发环境','settings:managed','link','monitor')+btn('模型设置','settings:ai','link','settings-2')+btn('刷新状态','load','link','refresh-cw')+'</div></div>'
 }

 async function act(raw){
  const [op,arg]=raw.split(':')
  if(op==='go')return Settings.open(id)
  if(!seat()||busy)return
  if(op==='settings')return Settings.open(arg)
  if(op==='assistant')return AgentUI.open(arg==='tasks'?'核对任务清单':'查找图纸')
  if(op==='paste')return ChatImport.open()
  if(op==='profile')return ManagedUI.inspect(arg)
  if(op==='match'){query=draft.tasks.trim();error=note='';refresh();return}
  error=note=''
  if(op==='tab'||op==='reset'){
   if(selected==='reader'&&arg!=='reader'){clearChat();if(data.reader)post('reader/forget').catch(()=>{})}
   if(op==='tab')selected=arg
   preview=null;refresh();return
  }
  if(op==='back'){target='';page=saved=null;refresh();return}
  if(op==='pick'){target=arg;page=saved=null;wipeLater();refresh();return}
  const app=data?.apps.find(x=>x.id===arg)
  if(op==='copy'&&app)return copyText(app.root+(app.stage==='portable'?'/project/VoiceBridge.html':''))
  if(op==='archive'&&(!app||!await askSure('停止并撤回「'+app.name+'」？本次安装将移到同级的 Archived 目录，里面的修改保留。原项目不受影响。',{ok:'撤回并保留文件'})))return
  if(op==='detach'&&!await askSure('停止读取这个文件夹？已经整理的记录和文件夹里的原件都会保留。',{ok:'停止接入'}))return
  if(op==='start'&&arg!=='local'){
   const text=arg==='own'?'使用 '+preview.model.name+'（'+preview.model.host+'），计入提问用量，服务商可能收费。':'使用 1 份部署卡额度，30 分钟内最多 3 次决策。'
   if(!await askSure(text+'\n只发送上方检查的环境分类和可行操作。按预览自动执行，出错时最多尝试两次修复。',{ok:'同意并部署'}))return
  }
  const wait={check:selected==='github'?'正在核对仓库版本与项目文件…':'正在检查这台电脑…',search:'正在查找会话…',read:'正在读取所选时间内的文字消息…',save:'正在本机整理…'}
  const r=++requestNo
  busy=wait[op]||'正在处理…';refresh()
  const current=()=>r===requestNo&&seat()&&view===11
  try{
   if(op==='load'){await load();return}
   if(op==='check'||op==='saved'){
    const value=op==='saved'||selected==='catalog'||selected==='tasks'?arg:draft[selected].trim()
    const res=await post('check',{source:op==='saved'?'saved':selected==='tasks'?'catalog':selected,value},110000)
    if(current())preview=res.preview
   }else if(op==='start'){
    await post('start',{token:preview.token,mode:arg})
    if(current()){
     preview=null;await load()
     Settings.reload('managed');Settings.reload('watch')
    }
   }else if(['read','next','clear','status','search','save'].includes(op)){
    if(op==='clear')clearChat()
    if(op==='search'){page=saved=null;target='';contacts=null}
    const payload=op==='read'?{contact:target,from,to}:op==='next'?{next:page.id}:op==='search'?{name:person.trim()}:op==='save'?{id:page.id}:{}
    const path=op==='next'?'read':op==='clear'?'forget':op
    const res=await post('reader/'+path,payload,75000)
    if(!current())return
    if(op==='status'){meta=res;if(page&&meta.at!==page.at){page=null;contacts=null;target='';note='快照已更新，请重新选会话。'}}
    if(op==='search'){
     contacts=res;meta=res
     if(from===to&&from===today()&&when(meta.at).slice(0,10)<today())from=to=when(meta.at).slice(0,10)
    }
    if(op==='read'||op==='next'){page=res.page;saved=null}
    if(op==='save'){
     saved=res;Settings.reload('import')
     try{const updated=await api('state');if(current())s=updated.state}catch{note='请刷新首页查看新增的待确认项。'}
    }
    if(op!=='clear')wipeLater()
   }else{
    const out=await post('control',{id:arg,action:op})
    if(!current())return
    if(op==='open'&&/^http:\/\/127\.0\.0\.1:\d+\/$/.test(out.url))window.open(out.url,'_blank','noopener,noreferrer')
    if(op==='bookmark'&&preview)preview.favorite=true
    if(op==='unbookmark')note='已移出常用。原项目和已安装文件都保留。'
    if(out.archived)note='已撤回，文件保留在 '+out.archived
    await load();Settings.reload('watch')
   }
  }catch(e){
   if(current()){
    error=errorText(e)
    if(op==='start'){preview=null;try{await load()}catch{}}
    if(['read','next'].includes(op))page=null
   }
  }finally{
   if(r===requestNo){
    busy='';refresh()
    if(['start','check','saved','read','next'].includes(op))requestAnimationFrame(anchor)
   }
  }
 }
 document.addEventListener('input',e=>{
  const el=e.target
  if(el.id==='pv-name')person=el.value
  if(el.id==='pv-value')draft[selected]=el.value
  if(el.id==='pv-from')from=el.value
  if(el.id==='pv-to')to=el.value
 })
 document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||e.isComposing||busy)return
  if(e.target.id==='pv-name'||e.target.id==='pv-value'){e.preventDefault();act(e.target.id==='pv-name'?'search':selected==='tasks'?'match':'check')}
 })
 Settings.register({id,order:12,title:'本机工具与部署',render,load,onAct:act})
 const shortcut=()=>seat()&&space==='private'?b('本机助手','set:agent:go','subAction','sparkles'):''
 return {shortcut,leave}
})()
