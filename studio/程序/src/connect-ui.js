// 「连接我的 AI」settings section. Registers itself with the global Settings (id 'connect') when the
// settings module is present; otherwise it stays silent. Uses api(), h(), copyText(), download(),
// archive() and the current state s / day d from the page. Every dynamic text goes through h().
const ConnectUI=(()=>{
 let data=null,fresh=null,error='',busy=false,picked=''
 const TOOL_LABELS={get_today:'看今天的事',list_projects:'看项目列表',get_project:'看项目详情',list_people:'看同事',list_work:'看任务与派活',search:'搜索',list_skills:'看做法列表',get_skill:'读一条做法',match_skills:'按问题找做法',list_assets:'看资料',get_memory:'看长期记忆',list_inbox:'看待确认',get_context_pack:'取背景材料',get_attachment_image:'看交回的图片',attachment:'下载一张图片',run_check:'数值核对',draft_message:'起草消息',propose:'提议',resource:'读一条做法','prompt:daily_brief':'今日简报','prompt:review_helper':'验收助手','prompt:dispatch_draft':'派活起草',
  get_queue:'看待处理',take_job:'领一件活',finish_job:'交回一件活',withdraw_proposal:'撤回提议',get_work:'看一件事',get_work_pack:'取干活材料',get_skill_file:'取技能附带的文件',get_asset_file:'取资料文件','prompt:daily_routine':'处理工作台'}
 const esc=v=>typeof h==='function'?h(v):String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
 const online=()=>typeof served!=='undefined'&&served&&!(typeof showcase!=='undefined'&&showcase)
 const root=()=>document.getElementById('gwConnect')
 const q=v=>"'"+String(v).replace(/'/g,"'\\''")+"'"
 const when=iso=>{if(!iso)return '还没用过';const t=new Date(iso),n=new Date(),hm=String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0');return t.toDateString()===n.toDateString()?'今天 '+hm:(t.getMonth()+1)+'月'+t.getDate()+'日 '+hm}
 const scopes=[['read','只能看','能查所里的事、读做法和经验，不能改任何东西'],['propose','可以提建议','建议先进「待确认」，你点头才生效；可以提议改已有的事、交回做完的成果'],['process','可以替我整理','再多一步：能领「待处理」里的活，读你导入的聊天原文和收件夹里的文件，整理成待确认']]
 const scopeName=v=>v==='handoff'?'只接我交的事':(scopes.find(x=>x[0]===v)||scopes[0])[1]
 const SAY=()=>typeof MyAI!=='undefined'&&MyAI?.SAY||'处理工作台'
 let where=null
 const spaceName=v=>v==='private'?'工作台数据':'演示数据'
 const projName=id=>(typeof s!=='undefined'&&s?.projects?.find(p=>p.id===id)?.name)||id
 // Quoting per shell: POSIX single quotes; Windows cmd double quotes; PowerShell single quotes ('' inside).
 const qc=v=>'"'+String(v).replace(/"/g,'""')+'"',qp=v=>"'"+String(v).replace(/'/g,"''")+"'"
 function guides(token,setup){
  const url=setup.url,node=setup.node,launcher=setup.launcher,win=setup.platform==='win32'
  const desktop=JSON.stringify({mcpServers:{'studio-workbench':{command:node,args:[launcher,'--url',url],env:{STUDIO_TOKEN:token}}}},null,2)
  const claude=Q=>'claude mcp add --transport http studio-workbench '+Q(url)+' --header '+Q('Authorization: Bearer '+token)
  const codex=Q=>'codex mcp add studio-workbench --env '+Q('STUDIO_TOKEN='+token)+' -- '+Q(node)+' '+Q(launcher)+' --url '+Q(url)
  const rows=win?[
   ['Claude Code（PowerShell）','在 PowerShell 里运行下面这一行，然后重新打开 Claude Code，输入 /mcp 能看到「studio-workbench」就连好了。',claude(qp)],
   ['Claude Code（命令提示符）','用「命令提示符」时运行这一行。',claude(qc)],
   ['Claude 桌面版','点窗口左上角的菜单 →「文件」→「设置…」→「开发者」→「编辑配置」，把下面的内容合并进 claude_desktop_config.json（已有 mcpServers 时只加里面这一项），保存后完全退出 Claude 再打开。',desktop],
   ['Codex CLI（PowerShell）','在 PowerShell 里运行下面这一行，然后重新打开 Codex，输入 /mcp 能看到「studio-workbench」就连好了。',codex(qp)],
   ['Codex CLI（命令提示符）','用「命令提示符」时运行这一行。',codex(qc)]
  ]:[
   ['Claude Code','在终端里运行下面这一行，然后重新打开 Claude Code，输入 /mcp 能看到「studio-workbench」就连好了。',claude(q)],
   ['Claude 桌面版','点屏幕顶部菜单栏的 Claude →「设置…」→「开发者」→「编辑配置」，把下面的内容合并进 claude_desktop_config.json（已有 mcpServers 时只加里面这一项），保存后完全退出 Claude 再打开。',desktop],
   ['Codex CLI','在终端里运行下面这一行，然后重新打开 Codex，输入 /mcp 能看到「studio-workbench」就连好了。',codex(q)]
  ]
  return [...rows,['其他 AI 工具','只适用于装在这台电脑上、能导入接口说明（OpenAPI）的工具：导入下面这个地址，认证方式选 Bearer，填上面的接入码（取说明时也要带上）。云端的 ChatGPT、豆包这类连不到这台电脑，请用下面的「复制给 AI」。',url.replace(/\/mcp$/,'/api/v1/openapi.json')]]
 }
 const copyBtn=(text,label='复制')=>'<button type="button" class="plain" data-gw="copy" data-text="'+esc(text)+'">'+esc(label)+'</button>'
 function freshBlock(){
  if(!fresh)return ''
  return '<div class="setSection gwFresh" role="status"><h3>「'+esc(fresh.item.name)+'」的接入码</h3><p>只显示这一次，请现在复制保存。关掉以后就看不到了，忘了可以删掉重建。</p>'+
   '<div class="setRow"><code class="keyMask" style="word-break:break-all;user-select:all">'+esc(fresh.token)+'</code>'+copyBtn(fresh.token,'复制接入码')+'</div>'+
   '<p><small>接入码只在这台电脑上有效：助手要装在这台电脑上。从手机或所里其他电脑用「手机访问」的地址连，会被拒绝，这是有意这样设的。</small></p>'+
   (data?.setup?.nodeWarn?'<p class="gwError">'+esc(data.setup.nodeWarn)+'</p>':'')+
   '<details open><summary>接入说明</summary>'+guides(fresh.token,data?.setup||{}).map(([name,how,code])=>'<div class="gwGuide"><b>'+esc(name)+'</b><p>'+esc(how)+'</p><pre style="white-space:pre-wrap;word-break:break-all;user-select:all">'+esc(code)+'</pre>'+copyBtn(code)+'</div>').join('')+
   '<p><small>接上以后，在助手里直接说「看看我今天要处理什么」「'+esc((typeof s!=='undefined'&&(s?.projects||[]).find(p=>!p.closed&&p.name)?.name)||'某某项目')+'现在什么情况」就行。'+(fresh.item.scope==='process'?'每天对它说「'+esc(SAY())+'」，它会把待处理里的活一件件领走、做完交回，最后告诉你有哪些等你确认。':'')+'它'+(fresh.item.scope==='read'||!fresh.item.scope?'只能看，不能改任何东西':'提的建议都会出现在你的「待确认」里，你点确认才会生效')+'。'+(fresh.item.vision?'打开了「可看图」：它能看员工交回的图片和可外发资料里的图片，每次看了哪张都会记在下面。':'')+(fresh.item.files?'打开了「可取文件」：它能拿到资料原件在这台电脑上的位置，用 Blender 等本机软件直接打开；标为不外发的拿不到。':'')+'</small></p></details>'+
   '<button type="button" class="ghostBtn" data-gw="hide">我已保存好</button></div>'
 }
 function createForm(){
  const projects=(typeof s!=='undefined'&&s?.projects||[]).filter(p=>!p.closed)
  return '<div class="setSection"><h3>新建一个助手连接</h3>'+
   '<div class="setRow"><div><b>叫什么</b><small>比如「我的 Claude」「Codex」</small></div><input id="gwName" maxlength="30" placeholder="我的 Claude"></div>'+
   '<fieldset class="gwScopes"><legend>能做什么</legend>'+scopes.map(([v,label,sub],i)=>'<label class="aiMode"><input type="radio" name="gwScope" value="'+v+'"'+(i===1?' checked':'')+'><span><b>'+esc(label)+'</b><small>'+esc(sub)+'</small></span></label>').join('')+'</fieldset>'+
   '<div class="setRow"><div><b>可看图</b><small>让它看员工交回的图片和资料里的图片。标为不外发的资料不会给它看</small></div><label class="tick"><input type="checkbox" id="gwVision"> 可看图</label></div>'+
   '<div class="setRow"><div><b>可取文件</b><small>让它拿到资料原件（模型、图纸等）在这台电脑上的位置，用本机软件打开。默认关；标为不外发的拿不到</small></div><label class="tick"><input type="checkbox" id="gwFiles"> 可取文件</label></div>'+
   '<div class="setRow"><div><b>能看哪些项目</b><small>不选就是全部项目</small></div><select id="gwProject"><option value="">全部项目</option>'+projects.map(p=>'<option value="'+esc(p.id)+'"'+(picked===p.id?' selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></div>'+
   '<button type="button" class="mainBtn" data-gw="create"'+(busy?' disabled':'')+'>创建连接</button></div>'
 }
 function listBlock(){
  if(!data&&typeof deskUI==='function'&&deskUI())return error?'':'<p role="status">正在读取连接…</p>'
  const items=data?.items||[]
  if(!items.length)return '<div class="setSection"><h3>已连接的助手</h3><p>还没有连接。建好后，助手每次来查什么都会记在这里。</p></div>'
  return '<div class="setSection"><h3>已连接的助手</h3>'+items.map(t=>'<div class="setRow"><div><b>'+esc(t.name)+'</b> <span class="tag '+(t.disabled?'outline':t.scope==='read'?'ok':'accent')+'">'+esc(t.disabled?'已停用':scopeName(t.scope))+'</span>'+(t.vision&&!t.disabled?' <span class="tag outline">可看图</span>':'')+(t.files&&!t.disabled?' <span class="tag outline">可取文件</span>':'')+'<small>'+esc(spaceName(t.space)+' · '+(t.scope==='handoff'?'仅指定任务':t.projects.length?'只看 '+t.projects.map(projName).join('、'):'全部项目')+' · 最近使用 '+when(t.lastUsedAt)+' · 共 '+t.calls+' 次')+'</small></div>'+
   '<span>'+(t.disabled?'<button type="button" class="plain" data-gw="enable" data-id="'+esc(t.id)+'">恢复</button>':'<button type="button" class="plain" data-gw="disable" data-id="'+esc(t.id)+'">停用</button>')+'<button type="button" class="ghostBtn" data-gw="remove" data-id="'+esc(t.id)+'">删除</button></span></div>').join('')+'</div>'
 }
 function recentBlock(){
  const rows=data?.recent||[]
  if(!rows.length)return ''
  return '<div class="setSection"><h3>最近的调用</h3><ul class="gwRecent">'+rows.slice(0,15).map(r=>'<li><span>'+esc(when(r.at))+'</span> <b>'+esc(r.name)+'</b> '+esc(TOOL_LABELS[r.tool]||r.tool)+(r.files?.length?' <small>'+esc('看了 '+r.files.length+' 张图')+'</small>':'')+(r.ok?'':' <span class="tag warn">没成功</span>')+' <small>'+esc(r.size?'返回 '+r.size+' 字':'')+'</small></li>').join('')+'</ul></div>'
 }
 // 收件夹：老板把导出的聊天文件、往年表格拖进去，取「待处理」或打开导入页时会扫一遍（没有后台监视）。
 function inboxBlock(){
  const dir=where?.inbox||(where?.dataDir?where.dataDir.replace(/[\/\\]+$/,'')+(where.dataDir.includes('\\')?'\\':'/')+'收件夹':'')
  return '<div class="setSection"><h3>收件夹</h3><p>把聊天导出的文字文件、往年的表格拖进这个文件夹（文本、表格、网页格式都行，单个 30 MB 以内），你的 AI 下次「'+esc(SAY())+'」时会把它们整理成待确认。导入后文件会挪到里面的「已导入」。工作台不读取、不解密聊天软件自己的数据库。</p>'+
   (dir?'<div class="setRow"><code class="gwPath">'+esc(dir)+'</code>'+copyBtn(dir,'复制位置')+'</div>':'<p class="hint">在数据文件夹里，名字叫「收件夹」。数据文件夹的位置在设置的「高级」里能看到。</p>')+'</div>'
 }
 // 把技能装到我的 AI 里：SkillSync（技能库）先列清单、点确认才写。
 function skillBlock(){
  return '<div class="setSection"><h3>把技能装到我的 AI 里</h3><p>把所里的技能（做法、脚本、参考文件）写成你的 AI 能直接读的文件夹。做建模、算尺寸这类专业活时，它就照着所里的做法来。每次写之前会列出要写哪些文件，你点确认才写。</p>'+
   '<div class="tools"><button type="button" class="mainBtn" data-gw="skills">装到我的 AI 里</button></div></div>'
 }
 function packBlock(){
  return '<div class="setSection"><h3>不用设置也能用</h3><p>把今天的情况整理成一段文字，贴给任何聊天 AI（豆包、Kimi、ChatGPT 都行）。标为不外发的资料不会带上。</p>'+
   '<div class="setRow"><div><b>今天的背景</b><small>所里的规矩、今天要处理的事和相关做法</small></div><button type="button" class="plain" data-gw="pack">复制给 AI</button></div>'+
   '<div class="setRow"><div><b>整库经验包</b><small>每条做法一份说明，可以装进支持「技能」的 AI 助手</small></div><button type="button" class="plain" data-gw="export">下载经验包</button></div></div>'
 }
 function inner(){
  const intro='<p>让你自己订阅的 AI（Claude、ChatGPT 等）来查所里的事、用所里的技能，替你整理和起草。它最多提建议，真正的改动都要你在「待确认」里点头。</p>'
  if(!online())return intro+'<p>连接助手需要用「打开设计所工作台」启动的本机版。下面两项现在就能用；要 AI 出手的地方也都能「复制给 AI，再把回答贴回来」。</p>'+packBlock()
  if(typeof deskUI==='function'&&deskUI())return (error?'<p class="gwError" role="alert">'+esc(error)+'</p>':'')+
   '<div class="setSection gwQuick"><button type="button" class="mainBtn" data-act="day:connect">新增助手</button><p>只接你交给它的事。</p></div>'+listBlock()+(data?.recent?.length?'<details><summary>最近的调用</summary>'+recentBlock()+'</details>':'')+
   '<details'+(fresh?' open':'')+'><summary>更多权限和导入工具</summary>'+freshBlock()+createForm()+skillBlock()+inboxBlock()+packBlock()+'</details>'
  return intro+(error?'<p class="gwError" role="alert">'+esc(error)+'</p>':'')+freshBlock()+createForm()+listBlock()+skillBlock()+inboxBlock()+recentBlock()+packBlock()+
   '<p><small>可以如实告诉别人的三句话：资料和经验存在工作台里，换模型不会丢；数值核对是固定算法，任何模型结果都一样；做法类经验换了模型要抽查一两次。</small></p>'
 }
 const section=()=>'<div id="gwConnect" class="gwConnect" data-keep="gw-connect">'+inner()+'</div>'
 function paint(){const el=root();if(el)el.innerHTML=inner()}
 async function load(){
  if(!online()||typeof api!=='function')return paint()
  try{data=await api('gateway/tokens');error=''}catch(e){error=e.message||'没读到连接列表'}
  if(!where&&typeof localSeat!=='undefined'&&localSeat)try{const v=await api('ops/status');where={dataDir:v?.dataDir||'',inbox:v?.inboxDir||data?.setup?.inbox||''}}catch{where={inbox:data?.setup?.inbox||''}}
  paint()
 }
 async function act(kind,el){
  if(kind==='copy'){const t=el.dataset.text||'';if(typeof copyText==='function')return copyText(t,el);await navigator.clipboard?.writeText(t);el.dataset.copied='已复制';setTimeout(()=>delete el.dataset.copied,1500);return}
  if(kind==='hide'){fresh=null;return paint()}
  if(kind==='pack'){
   try{const text=ContextPack.build(s,d,{scope:'today'});if(typeof copyText==='function')await copyText(text,el);else await navigator.clipboard.writeText(text)}catch(e){error=e.message;paint()}
   return
  }
  if(kind==='skills')return SkillSync.open()
  if(kind==='export'){
   try{const files=ContextPack.exportPack(s,d);download('设计所经验包-'+d+'.zip',archive(files))}catch(e){error=e.message;paint()}
   return
  }
  if(busy)return
  busy=true;error=''
  try{
   if(kind==='create'){
    const name=(document.getElementById('gwName')?.value||'').trim(),project=document.getElementById('gwProject')?.value||''
    const scope=document.querySelector?.('input[name=gwScope]:checked')?.value||document.getElementById('gwScope')?.value||'read'
    picked=project
    if(!name)throw Error('先给这个助手起个名字')
    const vision=!!document.getElementById('gwVision')?.checked,files=!!document.getElementById('gwFiles')?.checked
    // 可以替我整理 reads the imported chat originals: said plainly and confirmed before the connection exists.
    if(scope==='process'&&!await askSure('「'+name+'」可以替你整理：\n它会读到你导入的聊天原文和收件夹里的文件，用来整理成待确认、写简报和验收意见。这些内容会经它发给它背后的 AI 服务。\n它仍然不能直接改任何记录，整理出来的都要你点确认。',{ok:'明白，建这个连接'}))return
    if(files&&!await askSure('打开「可取文件」：\n「'+name+'」能拿到资料原件在这台电脑上的位置并读取它们（标为不外发的除外）。',{ok:'打开'}))return
    const r=await api('gateway/tokens',{name,scope,projects:project?[project]:[],vision,...(files?{files:true}:{})})
    fresh={token:r.token,item:r.item};data=r
   }else if(['disable','enable'].includes(kind))data=await api('gateway/tokens/'+encodeURIComponent(el.dataset.id)+'/'+kind,{})
   else if(kind==='remove'){
    if(!await askSure('删除这个接入码？\n删除后，用它的助手马上就连不上了。',{ok:'删除',danger:true}))return
    data=await api('gateway/tokens/'+encodeURIComponent(el.dataset.id)+'/remove',{})
    if(fresh&&fresh.item.id===el.dataset.id)fresh=null
   }
  }catch(e){error=e.message||'没有完成，请再试一次'}
  finally{busy=false;paint()}
 }
 if(typeof document!=='undefined')document.addEventListener('click',e=>{
  const el=e.target.closest?.('#gwConnect [data-gw]')
  if(el){e.preventDefault();act(el.dataset.gw,el)}
 })
 return {section,inner,load,guides,act}
})()
// The settings module may be defined after this file in the bundle, so registration also waits a tick.
;(()=>{
 let done=false
 const reg=()=>{
  if(done)return
  try{
   if(typeof Settings==='undefined'||!Settings||typeof Settings.register!=='function')return
   Settings.register({id:'connect',title:'连接我的 AI',order:30,
    render:()=>{setTimeout(ConnectUI.load,0);return ConnectUI.section()},
    })
   done=true
  }catch{}
 }
 reg()
 if(!done)setTimeout(reg,0)
})()
