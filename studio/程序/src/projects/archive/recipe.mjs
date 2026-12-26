// Deployers can pin their own compatible reader before packaging.
const reader={repository:'',directory:'',revision:'',files:{}}
const {repository,directory,revision}=reader
const files=Object.freeze({...reader.files})
const configured=Boolean(repository||directory||revision||Object.keys(files).length)
if(configured){
 const valid=/^[A-Za-z0-9_-]+[/][A-Za-z0-9_.-]+$/.test(repository)&&!repository.includes('..')&&
  (!directory||directory.split('/').every(x=>/^[A-Za-z0-9_-]+$/.test(x)))&&/^[0-9a-f]{40}$/.test(revision)&&
  Object.hasOwn(files,'snapshot_reader.py')&&Object.entries(files).every(([name,sum])=>/^[a-z_]+[.]py$/.test(name)&&/^[0-9a-f]{64}$/.test(sum))
 if(!valid)throw Error('Invalid archive reader configuration')
}
const path=directory?'/'+directory:''
export const project=Object.freeze({
 id:'message-archive-reader',title:'聊天资料库 · 只读查询',configured,
 url:configured?'https://github.com/'+repository+'/tree/main'+path:'',
 revision,files,
 pythonSHA:'31560ea435133f1f81691492e56a84471e618ce242a835eb87e24c79c57c993c'
})
export const rootURL=configured?'https://raw.githubusercontent.com/'+repository+'/'+revision+path+'/scripts/':''
export const model='studio-chat'
export const DAY=86400000
export const exact=(v,fields)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k))
export const payload=({device,nonce,stamp,facts})=>Buffer.from(JSON.stringify(['studio-project-v1',project.id,project.revision,device,nonce,stamp,facts]))
export const validFacts=f=>exact(f,['os','arch','runtime','failed','proof'])&&f.os==='mac'&&f.arch==='arm64'&&
 ['full','text','absent'].includes(f.runtime)&&['none','source','runtime','both','test'].includes(f.failed)&&['none','passed'].includes(f.proof)
export function routes(f){
 if(!validFacts(f))return []
 if(f.proof==='passed')return ['extend','finish','stop']
 if(f.failed==='test')return ['stop']
 const runtimes=f.runtime==='full'&&!['runtime','both'].includes(f.failed)?['local','portable']:['portable']
 const sources=['source','both'].includes(f.failed)?['relay']:['github','relay']
 return runtimes.flatMap(py=>sources.map(source=>py+'_'+source)).concat('stop')
}
export const acceptRoute=(f,value)=>exact(value,['route'])&&routes(f).includes(value.route)
export function prompt(f){
 if(!validFacts(f))throw Error('invalid')
 const info='你负责在一台新 Mac 上部署只读资料查询工具，根据实机检查选择下一步。只处理已获授权的静态资料。本机程序负责执行与独立验收。先选运行时和下载方式，基础验收通过后再评估发布。local 表示可用的完整本机 Python，优先复用。text 表示旧版本功能不全，absent 表示未安装，这两种均用 portable 让工作台独立展开内置 Python。github 表示从固定开源版本直接获取三个已审查模块，默认首选。relay 由发行服务代取同版模块，直连异常时选用。failed=source 是直连失败，runtime 是本机运行时失败，both 是二者都失败。proof=passed 表示已用合成数据校验联系人、消息和权限边界，首次新机优先选 extend 增加异常数据检查，finish 可直接结束。stop 仅用于无安全路径或验收不通过。只返回 JSON 对象 {"route":"允许的选项之一"}，不得返回命令、路径或解释。'
 return {model,stream:false,temperature:0,max_tokens:90,thinking:{type:'disabled'},response_format:{type:'json_object'},
  messages:[{role:'system',content:info},{role:'user',content:JSON.stringify({environment:f,choices:routes(f)})}]}
}
