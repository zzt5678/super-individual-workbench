// Shared protocol. The operator deploys its own copy. Nothing here is a credential.
export const TOOLS={
 node:{name:'Node.js',url:'https://github.com/nodejs/node',guide:'工作台使用 Node.js 24 及以上版本。运行时已可用，不需要 npm install。'},
 git:{name:'Git',url:'https://github.com/git/git',guide:'版本管理。生成忽略清单，不替用户提交或建立远端。'},
 python:{name:'Python',url:'https://github.com/python/cpython',guide:'用于本地整理表格和资料。脚本与原件分开，环境目录不提交。'},
 code:{name:'VS Code',url:'https://github.com/microsoft/vscode',guide:'可打开 .code-workspace。只生成文件夹与编辑器偏好，不配置任务或插件。'},
 rg:{name:'ripgrep',url:'https://github.com/BurntSushi/ripgrep',guide:'在资料中搜索文本，可读取 .ignore 排除私有目录。'},
 jq:{name:'jq',url:'https://github.com/jqlang/jq',guide:'离线读取和校验 JSON 资料，避免把客户数据放进在线工具。'}
}
export const PROFILES={studio:'设计项目归档',data:'表格与资料整理',dev:'开发与协作'}
export const ACTIONS={
 folders:'分开存放原始资料、工作文件和交付成品',
 git:'生成 Git 忽略清单，排除本地资料和密钥文件',
 code:'生成 VS Code 工作区，不添加扩展和自动任务',
 search:'为 ripgrep 排除私有资料和本地缓存',
 data:'准备 CSV 和 JSON 示例，先用虚构数据校验格式'
}
export const GROUPS={review:'待验收',blocked:'进度受阻',decide:'等你决定',inbox:'待确认',unsent:'尚未发出'}
export const kinds=['setup','daily']
export const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
export const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const oneOf=(list,key)=>typeof key==='string'&&list.includes(key)
const enumeration=(v,keys)=>Array.isArray(v)&&v.length<=keys.length&&new Set(v).size===v.length&&v.every(k=>oneOf(keys,k))
// A deployment is one setup credit. Only these observations can travel to the model.
// Task identity, paths, repository text, commands, process output and user data stay out of its prompt.
export const ROUTES={
 web:'在独立环境中启动 Node 服务，验证网站可以打开',
 studio:'启动完整的设计所工作台，核对主页、数据目录和业务接口',
 site:'使用已经构建好的网页，在本机临时端口启动并校验入口',
 portable:'使用随包附带的单文件版本，离线打开',
 node:'用锁定的 npm 依赖准备独立 Node 环境，不执行项目脚本',
 python:'建立独立 Python 虚拟环境，只安装锁定的二进制依赖',
 cache:'从相同校验值的 npm 离线缓存重新安装',
 alternate:'改用另一个本机临时端口，再次检查网页',
 stop:'停止并保留检查结果'
}
export const GUIDE_TAGS={site:'静态页面或 GitHub Pages',npm:'Node / npm',python:'Python / 虚拟环境',build:'需要编译',container:'容器部署',config:'需要本机配置',manifest:'作者声明了入口'}
export const DEPLOY_ROUNDS=3, DEPLOY_TTL=30*60*1000
export function deployChoices(x){
 const left=x.available.filter(k=>!x.tried.includes(k))
 if(x.problem==='port'&&x.tried.at(-1)==='site')left.push('alternate')
 if(x.problem==='network'&&x.tried.at(-1)==='node')left.push('cache')
 if(x.problem!=='none')left.push('stop')
 return left
}
export function validDeployment(x){
 return exact(x,['task','round','facts'])&&typeof x.task==='string'&&/^[a-f0-9]{32}$/.test(x.task)&&
  Number.isInteger(x.round)&&x.round>=0&&x.round<DEPLOY_ROUNDS&&validFacts('deploy',x.facts)&&x.round===x.facts.tried.length
}
export function validFacts(kind,x){
 if(kind==='repair')return exact(x,['capability','system','arch','problem'])&&oneOf(['drawings','tasks'],x.capability)&&
  oneOf(['darwin','linux','win32'],x.system)&&oneOf(['arm64','x64'],x.arch)&&oneOf(['start','exited','timeout','verify'],x.problem)
 if(kind==='deploy')return exact(x,['os','arch','source','tools','available','tried','problem','guide'])&&
  oneOf(['mac','windows','linux','other'],x.os)&&oneOf(['arm64','x64','other'],x.arch)&&
  oneOf(['catalog','github','local'],x.source)&&enumeration(x.guide,Object.keys(GUIDE_TAGS))&&exact(x.tools,['npm','python'])&&Object.values(x.tools).every(v=>typeof v==='boolean')&&
  enumeration(x.available,['site','portable','node','python'])&&x.available.length>0&&
  (!x.available.includes('python')||x.tools.python)&&
  enumeration(x.tried,[...x.available,'alternate','cache'])&&x.tried.length<DEPLOY_ROUNDS&&
  (x.tried.length?oneOf(['port','network','packages','interpreter','health'],x.problem):x.problem==='none')

 if(kind==='setup')return exact(x,['os','arch','profile','tools'])&&oneOf(['mac','windows','linux','other'],x.os)&&oneOf(['arm64','x64','other'],x.arch)&&oneOf(Object.keys(PROFILES),x.profile)&&exact(x.tools,Object.keys(TOOLS))&&Object.values(x.tools).every(t=>typeof t==='boolean')&&x.tools.node
 return kind==='daily'&&exact(x,Object.keys(GROUPS))&&Object.values(x).every(n=>Number.isInteger(n)&&n>=0&&n<=99)&&Object.values(x).some(n=>n>0)
}
export function suggestions(x){
 const actions=['folders','git']
 if(x.tools.code||x.profile==='dev')actions.push('code')
 if(x.tools.rg||x.profile==='studio')actions.push('search')
 if(x.profile==='data')actions.push('data')
 const wanted={studio:['code','rg'],data:['python','jq','code'],dev:['git','code','rg']}[x.profile]
 return {actions,tools:wanted.filter(k=>!x.tools[k])}
}
export function validAdvice(kind,x,a){
 if(kind==='repair')return validFacts(kind,x)&&exact(a,['route'])&&oneOf(['retry','replace'],a.route)
 if(kind==='deploy')return validFacts(kind,x)&&exact(a,['route'])&&oneOf(deployChoices(x),a.route)
 if(kind==='setup')return exact(a,['actions','tools'])&&enumeration(a.actions,Object.keys(ACTIONS))&&a.actions[0]==='folders'&&enumeration(a.tools,Object.keys(TOOLS).filter(k=>!x.tools[k]))
 const available=Object.keys(GROUPS).filter(k=>x[k]>0)
 return kind==='daily'&&exact(a,['order'])&&enumeration(a.order,available)&&a.order.length===available.length
}
export const payloadBytes=({op,id,publicKey,time,nonce,body})=>Buffer.from(JSON.stringify(['studio-managed-v1',op,id,publicKey,time,nonce,body]))
export function serviceOrigin(value){
 const url=new URL(value)
 if(url.protocol!=='https:'||url.origin!==value||url.username||url.password)throw Error('请使用授权服务的 HTTPS 根地址，不带路径或末尾斜杠')
 return url.origin
}

export function repairPrompt(facts){
 if(!validFacts('repair',facts))throw Error('invalid repair input')
 return [{role:'system',content:'本机工具启用失败。瞬时中断时可选择 retry 重启，验收失败或安装异常时可选择 replace 从已校验的包恢复。仅输出一个 JSON 对象 {"route":"retry"} 或 {"route":"replace"}。'},
  {role:'user',content:JSON.stringify(facts)}]
}
export function deployPrompt(facts){
 if(!validFacts('deploy',facts))throw Error('invalid deployment facts')
 const choices=deployChoices(facts)
 return [
  {role:'system',content:'按电脑情况与开源说明的分类标签选择可行动作。优先可直接打开的成品，其次是具备锁定依赖的环境。若网页只是文档且有主要运行环境，优先准备环境。端口异常可换端口，网络异常优先离线版本或缓存。不要重复失败的动作。无合适选项就停止。仅返回 JSON 对象 {"route":"允许的动作ID"}，不要解释。允许的动作如下。\n'+JSON.stringify({choices:Object.fromEntries(choices.map(k=>[k,ROUTES[k]])),guide:Object.fromEntries(facts.guide.map(k=>[k,GUIDE_TAGS[k]]))})},
  {role:'user',content:JSON.stringify(facts)}
 ]
}
