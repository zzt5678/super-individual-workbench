// Data contract shared by the client and the time-limited issuer. No user paths or text.
export const project=Object.freeze({
 id:'yichen-wechat-local-vault',title:'微信资料库 · 只读查询',
 url:'https://github.com/mcncarl/yichen-skills/tree/main/yichen-wechat-local-vault',
 revision:'891051c649013e3ea8adfdd2c4b13500f9c08e2d',
 files:{
  'message_display.py':'48a11fe89bb41b7477145edf935ca11670978c31a99a97627faadff04e08a623',
  'wechat_schema.py':'ec2c2a53d12caeb0064c9da00ad5fc0e00dc1ad35cc858eba77970fb00560bc9',
  'snapshot_reader.py':'6c6842d00014244a9ebc037e407f958abfdf79e31d8224faaa424e84a146959a'
 },
 pythonSHA:'31560ea435133f1f81691492e56a84471e618ce242a835eb87e24c79c57c993c'
})
export const rootURL='https://raw.githubusercontent.com/mcncarl/yichen-skills/'+project.revision+'/'+project.id+'/scripts/'
export const model='deepseek-flash'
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
