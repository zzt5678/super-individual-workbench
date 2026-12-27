// Maintainer machine only. Builds the owner's self-contained Apple Silicon .app, without touching /Applications.
// Use the official node-v24.24.0-darwin-arm64 tree after verifying its distribution checksum.
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,renameSync,rmSync,existsSync,copyFileSync,chmodSync,realpathSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join,resolve,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash,X509Certificate} from 'node:crypto'
import {bundle,brainFrom} from '../manage.mjs'
import {iconPNG} from '../../studio/程序/src/pwa.mjs'
import {exact} from '../../studio/程序/src/desk/protocol.mjs'
const NODE_SHA='83f766c7d54f39f0f8f99bf6ae4364c1db505399c2fb270155d3d975d2789c37',LICENSE_SHA='0d3371e921ea91519c5fb046f169eb2fb3ac3a9cee53d06a7e87604425dc491b'
const NODE_DIR='node-v24.24.0-darwin-arm64'
const USAGE=`老板工作台 2.0：
  node operator/agent/build-mac.mjs <新的.app> <${NODE_DIR} 文件夹> --boss <conversation.json | 激活码文件 | offline>`
const digest=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const run=(bin,args)=>execFileSync(bin,args,{stdio:'inherit'})
// The public half of the device-signed line, with the rules desk/link.mjs applies when it connects.
const lineOk=cfg=>exact(cfg,['ip','port','cert','until','acceptance',...(cfg.agentVersion===1?['agentVersion']:[]),...(cfg.activation?['activation']:[])])&&(cfg.activation===undefined||/^[\x21-\x7e]{1,400}$/.test(cfg.activation))&&Number.isInteger(cfg.port)&&cfg.port>1024&&cfg.port<65536&&/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(cfg.ip)&&Number.isSafeInteger(cfg.until)&&typeof cfg.acceptance==='boolean'&&cfg.cert.trim()===new X509Certificate(cfg.cert).toString().trim()&&!!new X509Certificate(cfg.cert).checkIP(cfg.ip)
const putLine=(studio,cfg)=>writeFileSync(join(studio,'程序/conversation.local.json'),JSON.stringify(cfg)+'\n',{flag:'wx',mode:0o600})

// How the owner gets his model: {line} the signed line, {brain} an activation code, {} he enters a code himself later.
export async function bossModel(arg){
 if(arg==='offline')return {}
 let text;try{text=readFileSync(resolve(arg),'utf8').trim()}catch{throw Error('读不到「'+arg+'」。--boss 后面写专线配置 conversation.json、激活码文件，或者写 offline')}
 let v=null;if(text.startsWith('{'))try{v=JSON.parse(text)}catch{throw Error('「'+arg+'」的内容不完整，请重新拿一份配置')}
 if(v&&('cert' in v||'ip' in v)){
  let ok=false;try{ok=lineOk(v)}catch{}
  if(!ok)throw Error('「'+arg+'」不是能用的专线配置：缺少内容、多了内容，或者证书和地址对不上')
  // An assistant that is dead from the first start is worse than none: the owner cannot tell why.
  const day=t=>new Date(t).toLocaleDateString('zh-CN'),cert=new X509Certificate(v.cert).validTo
  if(v.until<=Date.now())throw Error('「'+arg+'」已经在 '+day(v.until)+' 到期，老板打开就用不了。请先拿一份新的配置')
  if(Date.parse(cert)<=Date.now())throw Error('「'+arg+'」里的证书已经在 '+day(cert)+' 过期，连不上服务。请先拿一份新的配置')
  return {line:v}
 }
 let brain;try{brain=await brainFrom(arg)}catch(e){throw Error('「'+arg+'」用不了：'+e.message)}
 if(brain.until&&brain.until<=Date.now())throw Error('「'+arg+'」已经在 '+new Date(brain.until).toLocaleDateString('zh-CN')+' 到期，请先重新发一份激活码')
 return {brain}
}
// The program folder inside the app. The seat file tells desktop.mjs that this is the owner's app, with or without a model.
export function bossProgram(studio,{line=null,brain=null}={}){
 bundle(studio,{desktop:true,brain})
 writeFileSync(join(studio,'程序/desktop-seat.local.json'),'{"app":"boss"}\n',{flag:'wx'})
 if(line)putLine(studio,line)
}
// Says what is missing before anything is read or written.
async function bossArguments(argv,env){
 const i=argv.indexOf('--boss'),[out,distribution,...extra]=argv.slice(0,i),[arg,...rest]=argv.slice(i+1)
 const no=text=>{throw Error(text+'\n\n'+USAGE)}
 if(!out)no('没有写新 App 放在哪里。第一项写一个还不存在的位置，以 .app 结尾')
 if(!out.endsWith('.app'))no('新 App 的位置要以 .app 结尾，现在写的是「'+out+'」')
 if(!distribution)no('没有写官方 Node 的文件夹。第二项写解压好的 '+NODE_DIR)
 if(!arg)no('没有写助手怎么开通。--boss 后面写专线配置 conversation.json、激活码文件，或者写 offline，让老板以后自己填激活码')
 if(extra.length||rest.length)no('多写了「'+[...extra,...rest].join(' ')+'」。路径里有空格时要用引号括起来')
 if(process.platform!=='darwin')throw Error('只能在 Mac 上打包')
 if(existsSync(resolve(out)))throw Error('「'+out+'」已经存在，换一个新的位置')
 const model=await bossModel(arg),test=env.STUDIO_TEST_BUILD==='1'
 // Without the licence text the app must not be passed on. The switch is for trying the build, never for a customer.
 if(test&&arg!=='offline')throw Error('STUDIO_TEST_BUILD 只能和 --boss offline 一起用。给客户的 App 要有官方 Node 的许可文件')
 const official=(name,sum,what)=>{
  let have='';try{have=digest(join(distribution,name))}catch{throw Error('「'+distribution+'」里没有 '+name+'。这里要写解压好的官方 '+NODE_DIR+' 文件夹')}
  if(have!==sum)throw Error('「'+join(distribution,name)+'」不是官方 24.24.0 里的'+what+'，请重新下载官方的 '+NODE_DIR+'.tar.gz')
 }
 official('bin/node',NODE_SHA,'程序')
 if(!test)official('LICENSE',LICENSE_SHA,'许可文件')
 return {out,distribution,model,test}
}

export async function build(argv,env=process.env){
 if(argv.some(x=>/^--chat(?:-linked)?$/.test(x)))throw Error('这份源码不再打包 1.8 的助手。给老板的 App 把 --chat 换成 --boss；确实要 1.8，请用 1.8 的源码\n\n'+USAGE)
 if(!argv.includes('--boss'))throw Error('没有写 --boss。这份源码只打给老板的 App\n\n'+USAGE)
 const boss=await bossArguments(argv,env),final=resolve(boss.out)
 // Built next to its place and moved there when it is complete, so a build that stops leaves nothing behind.
 mkdirSync(dirname(final),{recursive:true})
 const work=mkdtempSync(join(dirname(final),'.打包-'))
 try{
  assemble(join(work,basename(final)),boss)
  renameSync(join(work,basename(final)),final)
 }catch(e){
  if(/文件与发布清单不一致/.test(e.message))e.message+='。先重建网页、暂存新文件，再运行 node operator/freeze.mjs，然后重新打包'
  throw e
 }finally{rmSync(work,{recursive:true,force:true})}
 console.log('打好了：'+final+'\n助手：'+(boss.model.line?'已放入专线配置，有效期到 '+new Date(boss.model.line.until).toLocaleDateString('zh-CN')+'，只给这一位老板':boss.model.brain?'已放入激活码，只给这一位老板':'没有放，老板要在「设置 → 助手」里填激活码')
  +(boss.test?'\n这是试打的包，缺少 Node 的许可文件，不能发给任何人。':'\n只有本机临时签名，没有做苹果公证。'))
}
function assemble(base,{distribution,model,test}){
 const contents=join(base,'Contents'),assets=join(contents,'Resources'),helpers=join(contents,'Helpers'),mac=join(contents,'MacOS')
 const exe=join(mac,'StudioHost'),node=join(helpers,'node')
 for(const p of [assets,mac,helpers])mkdirSync(p,{recursive:true,mode:0o755})
 copyFileSync(join(distribution,'bin/node'),node);chmodSync(node,0o755)
 if(test)writeFileSync(join(assets,'NODE-LICENSE.txt'),'这是试打的包，没有附上 Node 的许可文件，不能发给任何人。\n')
 else copyFileSync(join(distribution,'LICENSE'),join(assets,'NODE-LICENSE.txt'))
 const studio=join(assets,'studio')
 bossProgram(studio,model)
 run('/usr/bin/clang',['-fobjc-arc','-Os','-arch','arm64','-mmacosx-version-min=13.5','-framework','Cocoa',fileURLToPath(new URL('launcher.m',import.meta.url)),'-o',exe])
 // The owner's app keeps the identifier of 1.8, so macOS treats it as the next version and never runs both.
 const identifier='local.studio.workbench.chat162'
 const iconset=join(assets,'Studio.icns')
 const size32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
 const chunks=[['icp4',16],['icp5',32],['icp6',64],['ic07',128],['ic08',256],['ic09',512],['ic10',1024]].map(([type,size])=>{
  const png=iconPNG(size)
  return Buffer.concat([Buffer.from(type),size32(png.length+8),png])
 })
 writeFileSync(iconset,Buffer.concat([Buffer.from('icns'),size32(chunks.reduce((s,c)=>s+c.length,8)),...chunks]))
 const strings={CFBundleDisplayName:'老板工作台',CFBundleIconFile:'Studio.icns',CFBundleName:'老板工作台',CFBundleShortVersionString:'2.0.0',CFBundleVersion:'200',CFBundleIdentifier:identifier,CFBundleExecutable:'StudioHost',CFBundleDevelopmentRegion:'zh',CFBundlePackageType:'APPL',LSMinimumSystemVersion:'13.5'}
 if(test)Object.assign(strings,{CFBundleName:'老板工作台（试打）',CFBundleDisplayName:'老板工作台（试打）'})
 writeFileSync(join(contents,'Info.plist'),'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n'+Object.entries(strings).map(([k,v])=>'<key>'+k+'</key><string>'+v+'</string>').join('\n')+'\n<key>LSUIElement</key><true/><key>NSHighResolutionCapable</key><true/><key>LSMultipleInstancesProhibited</key><true/></dict></plist>\n')
 run('/usr/bin/plutil',['-lint',join(contents,'Info.plist')])
 run('/usr/bin/codesign',['--verify',node])
 run('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',base])
 run('/usr/bin/codesign',['--verify','--deep','--strict',base])
}
const main=(()=>{try{return realpathSync(process.argv[1])===fileURLToPath(import.meta.url)}catch{return false}})()
if(main)await build(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
