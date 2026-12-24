// The only allowed local setup actions. No URLs, shell commands or paths from the model.
import {accessSync,constants,existsSync,lstatSync,mkdirSync,realpathSync,statSync,writeFileSync} from 'node:fs'
import {join,isAbsolute,delimiter} from 'node:path'
import {homedir} from 'node:os'
import {TOOLS,PROFILES,ACTIONS,suggestions,validAdvice} from './managed-policy.mjs'
import {fail} from './http.mjs'

const profiles={
 studio:['01-原始资料','02-设计过程','03-交付成果'],
 data:['01-原始资料','02-整理脚本','03-导出结果'],
 dev:['01-原始资料','02-源代码','03-构建产物']
}
const rootName=profile=>'StudioWorkspace-'+profile
export function checkTools({home=homedir(),profile='studio',platform=process.platform,arch=process.arch,env=process.env}={}){
 if(!Object.hasOwn(PROFILES,profile)||typeof profile!=='string')throw fail(400,'请选择一个工作场景')
 const mac=platform==='darwin',win=platform==='win32'
 const os=mac?'mac':win?'windows':platform==='linux'?'linux':'other'
 // Check for files, without executing PATH entries or prompting macOS to install developer tools.
 const dirs=[...String(env.PATH||'').split(delimiter),...(win?[]:['/usr/local/bin','/usr/bin','/opt/homebrew/bin',join(home,'.local/bin')])]
 const bins=[...new Set(dirs.filter(d=>isAbsolute(d)&&!/^[/\\]{2}/.test(d)))].slice(0,64)
 const found=(name,extra=[])=>[...extra,...bins.map(d=>join(d,name+(win?'.exe':'')))].some(p=>{
  try{
   if(!isAbsolute(p)||/^[/\\]{2}/.test(p))return false
   if(mac&&['/usr/bin/git','/usr/bin/python3'].includes(p)&&!existsSync('/Library/Developer/CommandLineTools/usr/bin/'+name)&&!existsSync('/Applications/Xcode.app/Contents/Developer/usr/bin/'+name))return false
   if(!statSync(p).isFile())return false
   accessSync(p,win?constants.F_OK:constants.X_OK)
   return true
  }catch{return false}
 })
 const tools={node:Number(process.versions.node.split('.')[0])>=24,
  git:found('git',win?[join(env.ProgramFiles||'','Git','cmd','git.exe')]:[]),
  python:found('python3')||found('python'),
  code:found('code',mac?['/Applications/Visual Studio Code.app/Contents/MacOS/Electron',join(home,'Applications/Visual Studio Code.app/Contents/MacOS/Electron')]:win?[join(env.LOCALAPPDATA||'','Programs','Microsoft VS Code','Code.exe'),join(env.ProgramFiles||'','Microsoft VS Code','Code.exe')]:[]),
  rg:found('rg'),jq:found('jq')}
 const facts={os,arch:['arm64','x64'].includes(arch)?arch:'other',profile,tools}
 const root=join(home,rootName(profile))
 let issue=''
 try{accessSync(home,constants.W_OK);if(!statSync(home).isDirectory())throw Error()}catch{issue='当前用户目录不可写，请检查权限。'}
 try{lstatSync(root);issue='这里已经有同名文件夹或文件。为保护原件，工作台不会覆盖它。'}catch(e){if(e.code!=='ENOENT')issue='无法检查目标目录，请检查权限。'}
 return {facts,root,issue,node:process.versions.node,refs:TOOLS}
}
export function workspacePlan(scan,advice=suggestions(scan.facts)){
 const {facts,root}=scan
 if(!validAdvice('setup',facts,advice))throw fail(400,'配置建议不符合当前检查结果，请重新检查')
 const dirs=profiles[facts.profile]
 const files={'开始使用.md':['# '+PROFILES[facts.profile],'','按顺序使用这三个目录，原始资料另做备份。',...dirs.map(x=>'- '+x+'/'),'','## 工具与开源项目','',...Object.entries(TOOLS).map(([k,t])=>'- ['+t.name+']('+t.url+') '+(facts.tools[k]?'已找到':'未检测到')+'。'+t.guide),'','这里只检查工具是否存在。未安装软件，也没有修改系统设置。',''].join('\n')}
 const ignore=['.env','.env.*','*.pem','*.key','.venv/','node_modules/','__pycache__/','.DS_Store',dirs[0]+'/',dirs[2]+'/',''].join('\n')
 if(advice.actions.includes('git'))files['.gitignore']=ignore
 if(advice.actions.includes('search'))files['.ignore']=ignore
 if(advice.actions.includes('code'))files['设计所.code-workspace']=JSON.stringify({folders:[{path:'.'}],settings:{'files.encoding':'utf8','files.insertFinalNewline':true,'search.exclude':{'**/01-原始资料/**':true,'**/.env*':true}}},null,2)+'\n'
 if(advice.actions.includes('data')){
  files[dirs[1]+'/示例.csv']='项目,阶段,状态\n示例项目,设计,待确认\n'
  files[dirs[1]+'/示例.json']='[{"项目":"示例项目","阶段":"设计","状态":"待确认"}]\n'
 }
 return {root,dirs,files,actions:advice.actions.map(k=>ACTIONS[k]),tools:advice.tools}
}
export function prepareWorkspace(scan,advice){
 if(scan.issue)throw fail(409,scan.issue)
 const {root,dirs,files}=workspacePlan(scan,advice)
 // A new root is required even when a previous setup was interrupted. Never replace an existing file.
 try{mkdirSync(root,{mode:0o700})}catch{throw fail(409,'未创建工作区。请检查目录是否已存在或没有写入权限')}
 try{
  const base=realpathSync.native(root)
  const check=part=>{
   const p=part?join(root,part):root
   if(!lstatSync(p).isDirectory()||realpathSync.native(p)!==(part?join(base,part):base))throw Error()
  }
  for(const dir of dirs){check();mkdirSync(join(root,dir),{mode:0o700})}
  for(const [name,content] of Object.entries(files)){
   check();if(name.includes('/'))check(name.split('/')[0])
   writeFileSync(join(root,name),content,{flag:'wx',mode:0o600})
  }
  for(const dir of dirs)check(dir)
  for(const [name,content] of Object.entries(files)){
   const st=lstatSync(join(root,name))
   if(!st.isFile()||st.size!==Buffer.byteLength(content))throw Error()
  }
 }catch{throw fail(409,'工作区只完成了一部分，已停止写入。请检查新目录，已有文件全部保留')}
 return {root,dirs,files:Object.keys(files)}
}
