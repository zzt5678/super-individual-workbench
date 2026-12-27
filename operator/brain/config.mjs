// The operator's settings: which model everybody gets, and where the provider key comes from.
import {readFileSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {whole} from './ledger.mjs'
export const CODE_PREFIX='WBAI1.',CONFIG='config.json',KEY='provider.key',LEDGER='relay.sqlite'
export const home=(env=process.env)=>resolve(env.STUDIO_BRAIN_DIR||join(homedir(),'.studio-brain'))
export const TEMPLATE={
 version:1,
 public:'https://ai.example.com/v1/chat/completions',
 label:'内置助手',
 model:'workbench',
 upstream:{endpoint:'https://在这里填厂商的接口地址/chat/completions',model:'在这里填模型ID',tokenParam:'max_tokens',toolChoiceNone:true,extra:{}},
 // What the models of today take and write. A smaller model behind it: write its own numbers here, the workbench asks for them.
 context:1000000,maxOutput:384000,vision:false,
 listen:{host:'127.0.0.1',port:4790},
 zone:'Asia/Shanghai',
 limits:{daily:0,monthly:0,perMinute:300,concurrency:8,active:200,bodyMB:64,cachedWeight:1},
 seconds:{connect:10,first:900,idle:900,total:7200,beat:10}
}
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
// Set by the relay on every request; an extra field may add to a request but never take these over.
const RESERVED=['model','messages','tools','tool_choice','stream','stream_options']
export function privateHost(host){
 const h=String(host).toLowerCase().replace(/^\[|\]$/g,'')
 if(h==='localhost'||h==='::1'||/^f[cd][0-9a-f]{2}:/.test(h)||/\.(local|internal)$/.test(h))return true
 const m=/^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h)
 if(!m)return false
 const [a,b]=[+m[1],+m[2]]
 return a===127||a===10||a===192&&b===168||a===172&&b>=16&&b<=31||a===100&&b>=64&&b<=127
}
function address(v,what){
 if(typeof v!=='string'||/[^\x21-\x7e]/.test(v))throw Error(what+'还没有填好（config.json）')
 let u;try{u=new URL(v)}catch{throw Error(what+'不是完整的网址（config.json）')}
 if(u.username||u.password||u.search||u.hash||u.pathname==='/')throw Error(what+'要写到 /chat/completions 为止，不带账号、问号和 #')
 if(u.protocol!=='https:'&&!(u.protocol==='http:'&&privateHost(u.hostname)))throw Error(what+'必须是 https:// 开头，只有本机和内网可以用 http://')
 return u.href
}
export function check(raw){
 if(!plain(raw))throw Error('config.json 不是一份完整的配置')
 const d=TEMPLATE,up={...d.upstream,...raw.upstream},limits={...d.limits,...raw.limits},seconds={...d.seconds,...raw.seconds},listen={...d.listen,...raw.listen},v={...d,...raw}
 const id=(x,what)=>{if(typeof x!=='string'||!/^[\x21-\x7e]{1,120}$/.test(x))throw Error(what+'还没有填好（config.json）');return x}
 if(!plain(up.extra))throw Error('upstream.extra 要写成 {…}')
 const taken=Object.keys(up.extra).find(k=>RESERVED.includes(k))
 if(taken)throw Error('upstream.extra 里不能写 '+taken+'，这一项由网关决定')
 if(!['max_tokens','max_completion_tokens'].includes(up.tokenParam))throw Error('upstream.tokenParam 只能是 max_tokens 或 max_completion_tokens')
 if(typeof up.toolChoiceNone!=='boolean')throw Error('upstream.toolChoiceNone 只能是 true 或 false')
 if(typeof v.label!=='string'||!v.label.trim()||v.label.length>40)throw Error('label 要写 1 到 40 个字')
 try{new Intl.DateTimeFormat('en',{timeZone:v.zone})}catch{throw Error('zone 要写时区名称，例如 Asia/Shanghai')}
 if(typeof listen.host!=='string'||!/^[0-9a-zA-Z.:-]{1,100}$/.test(listen.host))throw Error('listen.host 不对')
 if(typeof limits.cachedWeight!=='number'||!(limits.cachedWeight>=0&&limits.cachedWeight<=1))throw Error('limits.cachedWeight 要写 0 到 1 之间的数')
 for(const [k,[min,max]] of Object.entries({daily:[0,1e12],monthly:[0,1e13],perMinute:[1,6000],concurrency:[1,100],active:[1,10000],bodyMB:[1,64]}))whole(limits[k],min,max,'limits.'+k+' 要写 '+min+' 到 '+max+' 之间的整数')
 for(const k of Object.keys(d.seconds))if(typeof seconds[k]!=='number'||!(seconds[k]>0&&seconds[k]<=7200))throw Error('seconds.'+k+' 要写大于 0 的秒数')
 return {version:1,public:address(v.public,'对外网址 public '),label:v.label.trim(),model:id(v.model,'model '),
  upstream:{endpoint:address(up.endpoint,'厂商接口地址 upstream.endpoint '),model:id(up.model,'厂商模型 upstream.model '),tokenParam:up.tokenParam,toolChoiceNone:up.toolChoiceNone,extra:structuredClone(up.extra)},
  context:whole(v.context,8000,4000000,'context 要写 8000 到 4000000 之间的整数'),maxOutput:whole(v.maxOutput,256,400000,'maxOutput 要写 256 到 400000 之间的整数'),vision:v.vision===true,
  listen:{host:listen.host,port:whole(listen.port,0,65535,'listen.port 不对')},zone:v.zone,limits,seconds}
}
export function load(dir=home()){
 let text
 try{text=readFileSync(join(dir,CONFIG),'utf8')}catch(e){throw Error(e.code==='ENOENT'?'还没有配置。运行 node operator/brain/manage.mjs init':'读不了 '+join(dir,CONFIG))}
 let raw;try{raw=JSON.parse(text)}catch{throw Error('config.json 的格式不对，多半是少了引号或逗号')}
 return check(raw)
}
export const placeholder=config=>{const h=new URL(config.public).hostname;return h==='example.com'||h.endsWith('.example.com')}
// Environment, an explicit file, a systemd credential, then provider.key next to config.json. A key file other
// accounts of the server can read is refused: that is how keys end up in backups and support bundles.
export function providerKey(dir=home(),env=process.env){
 const usable=v=>{const k=String(v).trim();if(!/^[\x21-\x7e]{8,4000}$/.test(k))throw Error('厂商密钥的内容不对，应该是一整串字母和数字');return k}
 if(env.STUDIO_BRAIN_KEY)return usable(env.STUDIO_BRAIN_KEY)
 const credential=env.CREDENTIALS_DIRECTORY&&join(env.CREDENTIALS_DIRECTORY,'provider')
 for(const [file,strict] of [[env.STUDIO_BRAIN_KEY_FILE,true],[credential,false],[join(dir,KEY),true]]){
  if(!file)continue
  let mode;try{mode=statSync(file).mode}catch(e){if(file===env.STUDIO_BRAIN_KEY_FILE)throw Error('找不到密钥文件 '+file);continue}
  if(strict&&process.platform!=='win32'&&mode&0o077)throw Error('密钥文件 '+file+' 别的账号也能读。先运行 chmod 600 '+file)
  return usable(readFileSync(file,'utf8'))
 }
 throw Error('没有找到厂商密钥。把它单独存成 '+join(dir,KEY)+'，再运行 chmod 600')
}
