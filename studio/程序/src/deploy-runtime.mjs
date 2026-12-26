// These recipes run only fixed tool invocations with an isolated working directory.
// Scripts and .env never become shell commands. Supported servers have a separate
// verified or sandboxed runtime, independent of dependency preparation.
import {readFileSync,existsSync,statSync,realpathSync,accessSync,constants,mkdirSync,lstatSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,dirname,delimiter} from 'node:path'
import {execFile} from 'node:child_process'
import {fail} from './http.mjs'
import {studioPlan} from './deploy-studio.mjs'

const win=process.platform==='win32'
const exists=(p,executable=false)=>{
 try{if(!statSync(p).isFile())return false;accessSync(p,executable?constants.X_OK:constants.R_OK);return true}catch{return false}
}
export function runtimes(home=homedir()){
 const bin=dirname(process.execPath)
 const npm=[join(home,'.local/share/selected-cli/npm/bin/npm-cli.js'),join(home,'.local/lib/node_modules/npm/bin/npm-cli.js'),join(bin,'../lib/node_modules/npm/bin/npm-cli.js'),join(bin,'node_modules/npm/bin/npm-cli.js'),
  ...(win?[join(process.env.ProgramFiles||'C:\\Program Files','nodejs/node_modules/npm/bin/npm-cli.js')]:['/opt/homebrew/lib/node_modules/npm/bin/npm-cli.js','/usr/local/lib/node_modules/npm/bin/npm-cli.js','/usr/share/nodejs/npm/bin/npm-cli.js'])]
 const python=win?['313','312','311','310'].map(v=>join(process.env.ProgramFiles||'C:\\Program Files','Python'+v,'python.exe')):
  [join(home,'.local/bin/python3'),'/opt/homebrew/bin/python3','/usr/local/bin/python3','/usr/bin/python3']
 const good=python.filter(p=>process.platform!=='darwin'||p!=='/usr/bin/python3'||exists('/Library/Developer/CommandLineTools/usr/bin/python3')||exists('/Applications/Xcode.app/Contents/Developer/usr/bin/python3'))
 const py=good.find(p=>exists(p,true)),cli=npm.find(p=>exists(p))
 return {python:py?realpathSync.native(py):'',npm:cli?realpathSync.native(cli):''}
}
const decode=(files,key)=>files.get(key)?.toString('utf8')||''
function json(files,key){
 try{return JSON.parse(decode(files,key))}catch{return null}
}
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
const npmName=/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i
const safeSpecs=deps=>deps===undefined||object(deps)&&Object.entries(deps).every(([k,v])=>npmName.test(k)&&typeof v==='string'&&v.length<=120&&/^[0-9a-z.*|<>=^~ +_-]+$/i.test(v))
const depsSafe=m=>['dependencies','optionalDependencies','peerDependencies','devDependencies'].every(k=>safeSpecs(m[k]))&&!m.workspaces&&!m.overrides&&!m.bundleDependencies&&!m.bundledDependencies
export function npmPlan(files,tool,selected=''){
 const pkg=json(files,'package.json')
 if(!object(pkg)||!depsSafe(pkg)||files.has('npm-shrinkwrap.json'))return {block:'Node 项目清单含未支持的依赖来源或工作区，请改用构建好的目录'}
 const direct=Object.keys({...pkg.dependencies,...pkg.optionalDependencies,...pkg.peerDependencies})
 const start=typeof pkg.scripts?.start==='string'?/^node\s+(?:\.\/)?([a-z0-9_./-]+\.[cm]?js)$/i.exec(pkg.scripts.start.trim())?.[1]:''
 const entry=[selected,start,pkg.main?.replace?.(/^\.\//,''),'server.mjs','server.js','server.cjs','index.js','index.mjs','app.js','app.mjs','src/index.js','src/server.js','src/server.mjs'].find(e=>typeof e==='string'&&/\.[cm]?js$/.test(e)&&files.has(e))
 if(!direct.length&&entry&&!files.has('package-lock.json'))return {entry,count:0}
 if(!tool)return {block:'没有找到 npm。可选用带 npm 的 Node.js 24 或预先构建的网页目录'}
 const lock=json(files,'package-lock.json')
 if(lock?.lockfileVersion!==3||!object(lock.packages)||!object(lock.packages[''])||!depsSafe(lock.packages['']))return {block:'需要 npm v3 格式的 package-lock.json 锁定依赖'}
 const entries=Object.entries(lock.packages).filter(([k])=>k!=='')
 for(const [path,v] of entries){
  if(!object(v)||!/^node_modules\//.test(path)||!path.slice(13).split('/node_modules/').every(n=>npmName.test(n))||
   v.link||v.inBundle||!depsSafe(v)||typeof v.version!=='string'||typeof v.resolved!=='string'||
   !/^https:\/\/registry\.npmjs\.org\/(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+\/-\/[a-z0-9._+-]+\.tgz$/i.test(v.resolved)||
   !/^sha512-[A-Za-z0-9+/]{86}==$/.test(v.integrity))return {block:'只能安装 npm 官方源且有完整 SHA-512 校验的锁定依赖'}
 }
 if(!entries.length&&entry&&!direct.length)return {entry,count:0}
 if(!entries.length||direct.some(k=>!lock.packages['node_modules/'+k]))return {block:'项目和锁文件不一致，请更新锁文件'}
 return {count:entries.length,entry:entry||''}
}
export function pythonPlan(files,tool,selected=''){
 if(!tool)return {block:'未发现可用的 Python 3，请先安装后重新检查'}
 const entry=selected||['main.py','app.py','server.py'].find(k=>files.has(k))||[...files.keys()].sort().find(k=>k.endsWith('.py'))
 if(!entry)return {block:'找不到可校验的 Python 源文件'}
 if(!files.has('requirements.txt')&&['pyproject.toml','setup.py','Pipfile','Pipfile.lock','poetry.lock','uv.lock'].some(k=>files.has(k)))return {block:'请提供带哈希的 requirements.txt 以确定 Python 依赖'}
 const lines=decode(files,'requirements.txt').replace(/\\\r?\n/g,' ').split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('#'))
 if(lines.length>200||lines.some(x=>x.length>32000||!/^[A-Za-z0-9][A-Za-z0-9._-]*==[A-Za-z0-9][A-Za-z0-9._+-]*(?:\s+--hash=sha256:[a-fA-F0-9]{64})+$/.test(x)))return {block:'Python 依赖需逐项固定版本并附 SHA-256，只接受二进制包'}
 return {count:lines.length,entry}
}
// Optional format for an author's own project. Select a specific entry and machine-derived JSON fields.
const fields={os:'操作系统',arch:'处理器架构',locale:'本机语言',timeZone:'本机时区',dataDir:'项目专用数据目录',projectDir:'安装后的代码目录',node:'Node 路径',python:'虚拟环境 Python 路径'}
function recipe(files){
 if(!files.has('studio.deploy.json'))return null
 const v=json(files,'studio.deploy.json')
 const bad=()=>fail(400,'studio.deploy.json 不符合本机部署格式，请核对入口、版本和配置字段')
 if(!object(v)||v.version!==1||!['site','node','python'].includes(v.kind)||typeof v.entry!=='string'||!files.has(v.entry)||
    Object.keys(v).some(k=>!['version','kind','entry','settings'].includes(k)))throw bad()
 if(v.kind==='site'&&!/(?:^|\/)index\.html$/.test(v.entry)||v.kind==='node'&&!/\.[cm]?js$/.test(v.entry)||v.kind==='python'&&!/\.py$/.test(v.entry))throw bad()
 const settings=v.settings??{}
 if(!object(settings)||Object.keys(settings).length>24||v.kind==='site'&&Object.keys(settings).length)throw bad()
 for(const [k,f] of Object.entries(settings)){
  if(!/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(k)||['constructor','prototype'].includes(k)||
   typeof f!=='string'||!Object.hasOwn(fields,f)||f==='python'&&v.kind!=='python')throw bad()
 }
 return {kind:v.kind,entry:v.entry,settings}
}
export function configure(root,settings){
 if(!settings||!Object.keys(settings).length)return
 const projectDir=join(root,'project'),dataDir=join(root,'data')
 if(realpathSync.native(root)!==root||realpathSync.native(projectDir)!==projectDir)throw fail(409,'配置位置已经改变')
 if(Object.values(settings).includes('dataDir'))mkdirSync(dataDir,{mode:0o700})
 const {timeZone,locale}=Intl.DateTimeFormat().resolvedOptions()
 const values={os:process.platform,arch:process.arch,locale,timeZone,dataDir,projectDir,node:process.execPath,python:join(root,'runtime','venv',win?'Scripts/python.exe':'bin/python')}
 const content=JSON.stringify(Object.fromEntries(Object.entries(settings).map(([k,f])=>[k,values[f]])),null,2)+'\n'
 const output=join(projectDir,'studio.local.json')
 writeFileSync(output,content,{flag:'wx',mode:0o600})
 if(!lstatSync(output).isFile()||realpathSync.native(output)!==output||readFileSync(output,'utf8')!==content)throw fail(409,'项目配置回读不一致，已停止')
}
// Repository prose is untrusted. Extract local indicators, not instructions, URLs, commands or raw text.
export function guideTags(files){
 const sample=[...files.keys()].filter(k=>/^(?:readme(?:[._-][\w-]+)?\.md|quickstart\.txt|docs\/(?:install|getting[-_]started)\.md)$/i.test(k)).sort().slice(0,5)
 const text=sample.map(k=>files.get(k).subarray(0,64000).toString('utf8')).join('\n')
 const tags=[]
 if(/\bgithub pages\b|静态(?:页面|站点|网站)|(?:open|打开).{0,30}\.html\b/i.test(text))tags.push('site')
 if(/\b(?:pnpm|npm|yarn)\s+(?:i|ci|run|install|start|dev)\b|\bnode\s+[\w./-]+\.js\b/i.test(text))tags.push('npm')
 if(/\bpython3?\s+(?:-m|[\w./-]+\.py)|\b(?:pip3?|uv pip) install\b|\bvenv\b/i.test(text))tags.push('python')
 if(/\b(?:npm run|yarn|pnpm)\s+build\b|编译后/i.test(text))tags.push('build')
 if(/\b(?:docker|podman)(?:-compose)?\s+(?:compose|run|up|build)\b/i.test(text))tags.push('container')
 if(/\.env\b|config\.(?:json|ya?ml)\b|环境变量/i.test(text))tags.push('config')
 if(files.has('studio.deploy.json'))tags.push('manifest')
 return tags
}
export function analyse(src,tools){
 const {files}=src,available=[],notes=[],plans={}
 const definition=recipe(files),guide=guideTags(files)
 if(guide.includes('container'))notes.push('说明提到容器部署，本次不启动容器或其他系统服务')
 if(guide.includes('config')&&!definition)notes.push('说明提到环境配置，尚未提供项目专用配置模板')
 if(guide.includes('build'))notes.push('说明提到编译步骤。只准备锁定依赖或使用已有成品，不运行构建脚本')
 const application=!definition&&studioPlan(files)
 if(application){
  plans.studio=application;available.push('studio')
  notes.push('识别到带数据库的设计所工作台 '+application.version+'。完整应用使用独立目录和本机端口')
 }
 const allow=k=>!definition||definition.kind===k
 const candidates=!allow('site')?[]:definition?[definition.entry.slice(0,-10).replace(/\/$/,'')]:['dist','build','out','','docs','public']
 for(const prefix of candidates){
  const entry=(prefix?prefix+'/':'')+'index.html'
  const html=decode(files,entry)
  if(!html.trim())continue
  if(/(?:src|href)\s*=\s*["'][^"']*\.(?:tsx?|jsx|vue|svelte)(?:\?|["'])|%PUBLIC_URL%|<%[^>]*%>/i.test(html)){notes.push('网页入口仍需编译，未当成可直接打开的成品');continue}
  if(!/<(?:!doctype\s+html|html|head|body|script|main|div|p|h1|title)\b/i.test(html))continue
  plans.site={entry,prefix:prefix?prefix+'/':''};available.push('site');break
 }
 if(src.voice){available.push('portable');plans.portable={entry:'VoiceBridge.html'}}
 const web=src.source==='github'&&process.platform==='darwin'&&exists('/usr/bin/sandbox-exec',true)&&!application
 const hasHttp=key=>/\.\s*listen\s*\(/.test(decode(files,key))&&/\b(?:http|https|createServer|express|fastify|koa|serve)\b/i.test(decode(files,key))
 const standalone=web&&!files.has('package.json')&&['server.mjs','server.js','server.cjs','app.mjs','app.js','index.mjs','index.js','src/server.mjs','src/server.js'].find(hasHttp)
 if(allow('node')&&(files.has('package.json')||standalone)){
  const plan=standalone?{entry:standalone,count:0}:npmPlan(files,tools.npm,definition?.entry)
  if(plan.block)notes.push(plan.block)
  else if(web&&plan.entry&&hasHttp(plan.entry)){
   plans.web=plan;available.unshift('web')
   notes.push('可在本机启动 Node 网页服务，使用独立数据目录和浏览器地址')
  }else{plans.node=plan;available.push('node')}
 }
 if(allow('python')&&(definition||['main.py','app.py','server.py','requirements.txt','pyproject.toml'].some(p=>files.has(p)))){
  const plan=pythonPlan(files,tools.python,definition?.entry)
  if(plan.block)notes.push(plan.block)
  else{plans.python=plan;available.push('python')}
 }
 if(!available.length)throw fail(400,notes.join('。')||'没找到可部署的网页或 Node、Python 入口。请选择具体子项目或构建产物')
 if(!definition&&plans.site?.prefix==='docs/'&&!guide.includes('site')&&(guide.includes('npm')||guide.includes('python')||guide.includes('container'))){
  available.splice(available.indexOf('site'),1);delete plans.site
  notes.push('docs 可能只是文档，没有把它当作应用程序')
  if(!available.length)throw fail(400,notes.join('。'))
 }
 const settings=definition?.settings||{}
 return {available,notes,plans,settings,guide,fields:Object.entries(settings).map(([k,v])=>k+' · '+fields[v])}
}
export const obstacle=(reason,message)=>Object.assign(fail(409,message),{reason})
function execute(bin,args,{cwd,env,signal,reason}){
 return new Promise((resolve,reject)=>{
  execFile(bin,args,{cwd,env,windowsHide:true,timeout:120000,maxBuffer:256*1024,signal,killSignal:'SIGKILL'},(err,stdout,stderr)=>{
   if(!err)return resolve()
   const network=/EAI_AGAIN|ECONN|ENOTFOUND|ETIMEDOUT|ENETUNREACH|CERT_|could not fetch|network is unreachable|connection (?:refused|error)/i.test(stderr)
   reject(obstacle(network?'network':reason,network?'无法连接依赖源，未切换到第三方镜像':reason==='interpreter'?'本机 Python 不能建立独立环境，请检查 venv 组件':reason==='health'?'入口语法或运行环境检查没有通过':'依赖安装未通过，请核对锁文件、系统架构和可用的二进制包'))
  })
 })
}
export async function prepareEnvironment({root,route,plan,tools,signal,run=execute,log}){
 const code=join(root,'project'),work=join(root,'runtime'),venv=join(work,'venv')
 const ensure=dir=>{if(!existsSync(dir))mkdirSync(dir,{mode:0o700});if(!lstatSync(dir).isDirectory()||realpathSync.native(dir)!==dir)throw fail(409,'环境目录已被替换，停止安装')}
 ensure(work)
 const env={HOME:work,USERPROFILE:work,TMPDIR:work,TMP:work,TEMP:work,LANG:'en_US.UTF-8',PYTHONNOUSERSITE:'1',
  PATH:[dirname(process.execPath),...(win?[join(process.env.SystemRoot||'C:\\Windows','System32')]:['/usr/bin','/bin'])].join(delimiter)}
 if(win)env.SystemRoot=process.env.SystemRoot||'C:\\Windows'
 const invoke=async(bin,args,reason,cwd=work)=>{
  signal.throwIfAborted()
  for(const d of [root,code,work])if(realpathSync.native(d)!==d)throw fail(409,'项目目录已被替换，停止安装')
  await run(bin,args,{cwd,env,reason,signal})
  signal.throwIfAborted()
 }
 if(route==='python'){
  log('创建项目独立的 Python 环境')
  await invoke(tools.python,['-I','-m','venv',...(plan.count?[]:['--without-pip']),venv],'interpreter')
  const py=join(venv,win?'Scripts/python.exe':'bin/python')
  if(plan.count){
   log('核对锁定版本和文件哈希，安装二进制包')
   env.PIP_CONFIG_FILE=win?'NUL':'/dev/null'
   await invoke(py,['-I','-m','pip','--isolated','--disable-pip-version-check','--no-input','install','--index-url','https://pypi.org/simple','--only-binary=:all:','--require-hashes','--no-deps','--no-compile','--no-cache-dir','-r',join(code,'requirements.txt')],'packages')
  }
  log('检查 Python 入口语法')
  await invoke(py,['-I','-S','-m','py_compile',join(code,plan.entry)],'health')
 }else{
  if(plan.count){
   log(route==='cache'?'从本次校验过的缓存补齐依赖':'按 package-lock 安装依赖，跳过安装脚本')
   const blank=join(work,'no-config')
   if(!existsSync(blank))writeFileSync(blank,'',{flag:'wx',mode:0o600})
   await invoke(process.execPath,[tools.npm,'ci','--ignore-scripts','--no-audit','--no-fund','--no-bin-links','--fetch-retries=0','--no-update-notifier','--registry=https://registry.npmjs.org/','--userconfig='+blank,'--cache='+join(work,'npm-cache'),...(route==='cache'?['--offline']:[])],'packages',code)
  }
  if(plan.entry){log('检查 Node 入口语法');await invoke(process.execPath,['--check',join(code,plan.entry)],'health')}
 }
 return {prepared:true,entry:plan.entry}
}
