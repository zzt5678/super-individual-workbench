// Maintainer machine only. Build a self-contained, Apple Silicon local test .app, without touching /Applications.
// Use the official node-v24.24.0-darwin-arm64 tree after verifying its distribution checksum.
import {readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync,chmodSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {bundle} from '../manage.mjs'
import {bindReader} from '../../studio/程序/src/deploy-reader.mjs'
import {iconPNG} from '../../studio/程序/src/pwa.mjs'

import {project,exact} from '../../studio/程序/src/projects/yichen/recipe.mjs'
import {X509Certificate} from 'node:crypto'
const [out,distribution,option,...args]=process.argv.slice(2)
const day=option==='--day'
const desk=option==='--chat'||option==='--chat-linked'
const linked=option==='--chat-linked'
const source=day||desk?null:option
const rest=day?args.slice(2):desk?args.slice(1):args
if(desk&&args.length!==1)throw Error('chat build requires public configuration or the word offline')
if(day&&args.length!==2)throw Error('--day requires public config and official archive')
if(process.platform!=='darwin'||!out?.endsWith('.app')||!distribution||rest.length)throw Error('node operator/agent/build-mac.mjs <new.app> <node-v24.24.0-darwin-arm64> [trusted personal reader directory]')
const base=resolve(out),contents=join(base,'Contents'),assets=join(contents,'Resources'),helpers=join(contents,'Helpers'),mac=join(contents,'MacOS')
const exe=join(mac,'StudioHost'),node=join(helpers,'node')
const checked=(p,h)=>{if(createHash('sha256').update(readFileSync(p)).digest('hex')!==h)throw Error('official runtime checksum mismatch')}
checked(join(distribution,'bin/node'),'83f766c7d54f39f0f8f99bf6ae4364c1db505399c2fb270155d3d975d2789c37')
checked(join(distribution,'LICENSE'),'0d3371e921ea91519c5fb046f169eb2fb3ac3a9cee53d06a7e87604425dc491b')
if(existsSync(base))throw Error('请指定新的输出路径')
const run=(bin,args)=>execFileSync(bin,args,{stdio:'inherit'})
for(const p of [assets,mac,helpers])mkdirSync(p,{recursive:true,mode:0o755})
if(!linked){copyFileSync(join(distribution,'bin/node'),node);chmodSync(node,0o755)}
copyFileSync(join(distribution,'LICENSE'),join(assets,'NODE-LICENSE.txt'))
const studio=join(assets,'studio')
bundle(studio,null,{desktop:desk})
if(desk){
 // Build upstream Alma's provider-neutral execution layer. No second app, account
 // store or network daemon. Verify the reviewed upstream source before linking.
 const adapter=fileURLToPath(new URL('./alma/',import.meta.url))
 for(const row of readFileSync(join(adapter,'alma.sha256'),'utf8').trim().split('\n')){
  const [hash,name]=row.split('  ')
  checked(join(adapter,'upstream',name),hash)
 }
 const agent=join(helpers,'StudioAgent'),compute=join(helpers,'StudioCompute')
 execFileSync(process.env.STUDIO_GO||'go',['build','-buildvcs=false','-trimpath','-ldflags=-s -w','-p','3','-o',agent,'.'],
  {cwd:adapter,stdio:'inherit',env:{...process.env,GOWORK:'off',GOTOOLCHAIN:'local',GOPROXY:'off',GOMAXPROCS:'3'}})
 run('/usr/bin/clang',['-fobjc-arc','-Os','-arch','arm64','-mmacosx-version-min=13.5','-framework','Foundation','-framework','JavaScriptCore',fileURLToPath(new URL('Compute.m',import.meta.url)),'-o',compute])
 for(const item of [agent,compute]){
  run('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',item])
  run('/usr/bin/codesign',['--verify','--strict',item])
 }
 copyFileSync(join(adapter,'upstream/LICENSE'),join(assets,'ALMA-LICENSE.txt'))
 const cfg=args[0]==='offline'?{}:JSON.parse(readFileSync(args[0],'utf8'))
 if(args[0]!=='offline'){
  if(!exact(cfg,['ip','port','cert','until','acceptance',...(cfg.agentVersion===1?['agentVersion']:[])])||!Number.isInteger(cfg.port)||!Number.isSafeInteger(cfg.until)||typeof cfg.acceptance!=='boolean'||cfg.cert.trim()!==new X509Certificate(cfg.cert).toString().trim()||!new X509Certificate(cfg.cert).checkIP(cfg.ip))throw Error('invalid public chat configuration')
 }
 writeFileSync(join(studio,'程序/conversation.local.json'),JSON.stringify(cfg)+'\n',{flag:'wx',mode:0o600})
}
if(day){
 const v=JSON.parse(readFileSync(args[0],'utf8'))
 if(!exact(v,['ip','port','cert'])||!Number.isInteger(v.port)||!v.cert.startsWith('-----BEGIN CERTIFICATE-----')||v.cert.trim()!==new X509Certificate(v.cert).toString().trim()||!new X509Certificate(v.cert).checkIP(v.ip))throw Error('invalid public enrollment configuration')
 checked(args[1],project.pythonSHA)
 writeFileSync(join(studio,'程序/day-project.local.json'),JSON.stringify(v)+'\n',{flag:'wx',mode:0o600})
 copyFileSync(args[1],join(studio,'程序/python-arm64.tar.gz'))
}
if(source)writeFileSync(join(studio,'程序/reader-binding.local.json'),JSON.stringify(bindReader(resolve(source)))+'\n',{flag:'wx',mode:0o600})
run('/usr/bin/clang',[...(desk?['-DSTUDIO_CHAT=1']:[]),...(linked?['-DSTUDIO_LINKED=1']:[]),'-fobjc-arc','-Os','-arch','arm64','-mmacosx-version-min=13.5','-framework','Cocoa',fileURLToPath(new URL('launcher.m',import.meta.url)),'-o',exe])
const identifier=desk?'local.studio.workbench.chat162':day?'local.studio.workbench.mini161':'local.studio.workbench.preview16'+(source?'.personal':'')
const iconset=join(assets,'Studio.icns')
const size32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
const chunks=[['icp4',16],['icp5',32],['icp6',64],['ic07',128],['ic08',256],['ic09',512],['ic10',1024]].map(([type,size])=>{
 const png=iconPNG(size)
 return Buffer.concat([Buffer.from(type),size32(png.length+8),png])
})
writeFileSync(iconset,Buffer.concat([Buffer.from('icns'),size32(chunks.reduce((s,c)=>s+c.length,8)),...chunks]))
const strings={CFBundleDisplayName:'设计所工作台',CFBundleIconFile:'Studio.icns',CFBundleName:'设计所工作台',CFBundleShortVersionString:'1.6.0',CFBundleVersion:'160',CFBundleIdentifier:identifier,CFBundleExecutable:'StudioHost',CFBundleDevelopmentRegion:'zh-Hans',CFBundlePackageType:'APPL',LSMinimumSystemVersion:'13.5'}
if(desk)Object.assign(strings,{CFBundleName:'老板工作台',CFBundleDisplayName:'老板工作台',CFBundleVersion:'180.6',CFBundleShortVersionString:'1.8.0'})
if(day)Object.assign(strings,{CFBundleName:'工作台 · 新机试用',CFBundleDisplayName:'工作台 · 新机试用',CFBundleVersion:'161',CFBundleShortVersionString:'1.6.1'})
writeFileSync(join(contents,'Info.plist'),'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n'+Object.entries(strings).map(([k,v])=>'<key>'+k+'</key><string>'+v+'</string>').join('\n')+'\n<key>LSUIElement</key><true/><key>NSHighResolutionCapable</key><true/><key>LSMultipleInstancesProhibited</key><true/></dict></plist>\n')
run('/usr/bin/plutil',['-lint',join(contents,'Info.plist')])
run('/usr/bin/codesign',['--verify',linked?join(distribution,'bin/node'):node])
run('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',base])
run('/usr/bin/codesign',['--verify','--deep','--strict',base])
console.log('Local preview built. '+(day?'Personal deployment trial, ad hoc signature.':source?'Personal only.':'Generic local build; no Apple notarization.'))
