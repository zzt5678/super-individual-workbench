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
export function validFacts(kind,x){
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
