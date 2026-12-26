// Operator CLI. Use a dedicated non-root account; never package this folder for customers.
import {existsSync,readFileSync,mkdirSync,writeFileSync,lstatSync,chmodSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {ledger,issue,inventory,revoke,createRelay,requestAdvice} from './relay.mjs'
import {serviceOrigin} from '../studio/程序/src/managed-policy.mjs'
const root=fileURLToPath(new URL('../studio/',import.meta.url))
// Only release files from the reviewed checksum list. Never enumerate a customer's working folder.
export function bundle(out,origin,{desktop=false}={}){
 if(origin)serviceOrigin(origin)
 if(existsSync(out))throw Error('请使用不存在的新目录')
 const lines=readFileSync(new URL('./client.sha256',import.meta.url),'utf8').trimEnd().split(/\r?\n/)
 const all=lines.map(line=>{
  const rel=line.slice(66)
  if(!/^[a-f0-9]{64}  /.test(line)||!rel.split('/').every(n=>/^[a-zA-Z0-9_一-龥-][a-zA-Z0-9_一-龥. -]*$/.test(n)))throw Error('请检查分发清单')
  let from=root
  for(const part of rel.split('/')){
   from=join(from,part)
   if(lstatSync(from).isSymbolicLink())throw Error('分发路径不能含链接')
  }
  const data=rel.endsWith('.bat')?Buffer.from(readFileSync(from,'utf8').replace(/\r?\n/g,'\r\n')):readFileSync(from)
  if(createHash('sha256').update(data).digest('hex')!==line.slice(0,64))throw Error('文件与发布清单不一致：'+rel)
  return {rel,data}
 })
 mkdirSync(out,{mode:0o700})
 const list=[]
 for(const {rel,data} of all){
  if(desktop&&(!rel.startsWith('程序/')||rel.startsWith('程序/scripts/')))continue
  const to=join(out,rel)
  mkdirSync(dirname(to),{recursive:true})
  writeFileSync(to,data,{flag:'wx'})
  if(rel.endsWith('.command')||rel==='程序/src/agent/vendor/pdf-reader')chmodSync(to,0o755)
  list.push(rel)
 }
 if(origin)writeFileSync(join(out,'程序','managed-service.json'),JSON.stringify({origin})+'\n',{flag:'wx'})
 return list
}
const help=`node operator/manage.mjs pack <新目录> [HTTPS根地址]
node operator/manage.mjs issue setup [有效天数]
node operator/manage.mjs issue daily [有效天数] [总次数]
node operator/manage.mjs list
node operator/manage.mjs revoke <卡ID>
node operator/manage.mjs serve`
function main(){
 process.umask(0o077)
 const [op,a,b,c,...rest]=process.argv.slice(2)
 if(!op||op==='help'){console.log(help);return}
 if(op==='pack'&&a&&!c){
  const list=bundle(resolve(a),b)
  console.log('客户程序已生成，文件数 '+list.length+(b?'，已绑定 '+b:'，仅本地模式'))
  return
 }
 if(!['issue','list','revoke','serve'].includes(op)||rest.length)throw Error(help)
 const folder=resolve(process.env.STUDIO_OPERATOR_DIR||join(homedir(),'.studio-operator'))
 mkdirSync(folder,{recursive:true,mode:0o700})
 const db=ledger(join(folder,'cards.sqlite'))
 try{
  if(op==='issue'){
   if(!process.stdout.isTTY&&process.env.STUDIO_ISSUE_TO_PIPE!=='yes')throw Error('请在私有终端发卡，避免卡密进入日志')
   const card=issue(db,a,{days:b===undefined?undefined:Number(b),budget:c===undefined?undefined:Number(c)})
   console.log('卡号 '+card.id+'，截止 '+new Date(card.expires).toISOString()+'，总次数 '+card.budget)
   console.log('仅显示一次，请私下交付给该客户。\n'+card.code)
  }else if(op==='list')console.table(inventory(db).map(c=>({...c,expires:new Date(c.expires).toISOString()})))
  else if(op==='revoke'){if(!revoke(db,a))throw Error('没有这张卡');console.log('已停用')}
  else{
   const keyFile=process.env.STUDIO_MODEL_KEY_FILE||(process.env.CREDENTIALS_DIRECTORY&&join(process.env.CREDENTIALS_DIRECTORY,'provider'))
   const key=keyFile?readFileSync(keyFile,'utf8').trim():process.env.STUDIO_MODEL_API_KEY?.trim()
   if(key&&/\s/.test(key))throw Error('invalid credential')
   const port=Number(process.env.STUDIO_OPERATOR_PORT||4781)
   if(!Number.isInteger(port)||port<1024||port>65535)throw Error('端口无效')
   const {server}=createRelay({db,ready:()=>Boolean(key),provider:(kind,facts,signal)=>requestAdvice(key,kind,facts,{signal}),
    dailyCap:Number(process.env.STUDIO_DAILY_CAP||50),perMinute:Number(process.env.STUDIO_MINUTE_CAP||6),
    concurrency:Number(process.env.STUDIO_CONCURRENCY||2)})
   server.on('close',()=>db.close())
   server.listen(port,'127.0.0.1',()=>console.log('授权服务仅监听本机 '+port))
   for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close())
   return
  }
 }finally{if(op!=='serve')db.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{main()}catch(e){console.error(e.message==='terms'?'卡种、有效期或次数不正确':e.message);process.exitCode=1}
}
