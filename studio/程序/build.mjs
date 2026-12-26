import fs from 'node:fs'
import {TOOLS,PROFILES,GROUPS,suggestions,ACTIONS} from './src/managed-policy.mjs'
import {samples} from './src/samples.mjs'
import {studioFieldCSS} from './src/form-core.mjs'
import {replyPageCSS} from './src/employee.mjs'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {iconPNG,manifest as appManifest,scriptHashes,pageCSP} from './src/pwa.mjs'
// Paths are relative to this file, so tests can import build() from any working directory.
const here=dirname(fileURLToPath(import.meta.url))
const at=path=>join(here,path)
const read=path=>fs.readFileSync(at(path),'utf8')
const icons={}
for(const f of fs.readdirSync(at('icons')).filter(f=>f.endsWith('.svg'))){
 const icon=read('icons/'+f).split('<svg')[1].split('</svg>')[0]
 if(/<script|onload=|href=|foreignObject/i.test(icon))throw Error(f)
 icons[f.slice(0,-4)]='<svg aria-hidden="true" '+icon+'</svg>'
}
const js=[read('src/brand.js'),read('src/owner.mjs').replace(/^export /gm,''),read('src/dispatch.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/form-core.mjs').replace(/^export /gm,''),read('src/employee.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),'const icons='+JSON.stringify(icons),'const sampleFiles='+JSON.stringify(samples),read('src/starter.mjs').replace(/^export /gm,''),read('src/quotes.mjs').replace(/^export /gm,''),read('src/practice.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/domain.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/context-pack.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/resources.mjs').replace(/^export /gm,''),read('src/ui-core.mjs').replace(/^export /gm,''),read('src/media.js'),read('src/shell.js'),read('src/settings.js'),'const managedCatalog='+JSON.stringify({refs:TOOLS,profiles:PROFILES,groups:GROUPS,actions:ACTIONS,sample:suggestions({profile:'studio',tools:{code:true,rg:false}})}),read('src/managed-ui.js'),read('src/provision-ui.js'),read('src/agent-ui.js'),read('src/response.js'),read('src/intake.js'),read('src/skill-ui.js'),read('src/daily-skills.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/skill-hints.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/chat-parse.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/ai-prompt.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/my-ai.js'),read('src/skills-home.js'),read('src/inbox-ui.js'),read('src/crew.js'),read('src/board.js'),read('src/manager.js'),read('src/forms.js'),read('src/connect-ui.js'),read('src/ai-ui.js'),read('src/memory-ui.js'),read('src/chat-ui.js'),read('src/onboarding.js'),read('src/owner-day.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/owner-day.js'),read('src/side-desk.js'),read('src/app.js')].join('\n')
// Modules added later go here, one per line, so parallel work does not collide on the list above.
const bundle=[js,
 read('src/delta.mjs').replace(/^export /gm,''),
 read('src/watch-ui.js'),

].join('\n')
new Function(bundle)

// Home-screen icon and the script policy live in src/pwa.mjs (shared with the server).
export {iconPNG}
let homeIcon=''
const icon=()=>homeIcon||(homeIcon='data:image/png;base64,'+iconPNG(180).toString('base64'))
// Installable page. Served: /manifest.webmanifest and /icon-*.png from the server (CSP manifest-src 'self').
// Single-file copies: a data: manifest with the icon inline (manifest-src data:).
const manifest=publicDemo=>'data:application/manifest+json,'+encodeURIComponent(JSON.stringify(appManifest({publicDemo,start:'./',icons:[{src:icon(),sizes:'180x180',type:'image/png',purpose:'any'}]})))

// Compile the existing text-only assistant once. It mounts on first use in a shadow
// root, so the dashboard does not need an iframe, CDN, dynamic evaluation or weaker CSP.
function assistantPanel(){
 const page=read('src/desk/home.html').split('<body>')[1].split('<script>')[0]
  .replace('</header>','<button type="button" class="icon" id="dockClose" aria-label="关闭助手" data-i="x"></button></header>')
 const css=read('src/desk/desk.css').replaceAll(':root',':host').replace(/\bbody\b/g,'#dockBody')+'\n'+read('src/desk/side.css')
 const html='<style>'+css+'</style><div id="dockBody">'+page+'</div>'
 return 'function makeSidePanel(dockHost,glyphs){\n dockHost.root.innerHTML='+JSON.stringify(html)+';\n'+read('src/desk/desk.js')+'\n}\n'
}
export function build(served,showcaseDir='',{ownerPreview=false}={}){
 const publicDemo=!!showcaseDir
 const code=publicDemo?read('src/showcase.js')+'\n'+bundle:served?assistantPanel()+bundle:bundle
 new Function(code)
 // Offline copies embed the light WebP set when it is next to the program (about 0.7 MB instead of 10 MB of PNG).
 const webpDir=publicDemo?showcaseDir:!served&&['p0','p1','cases'].every(n=>fs.existsSync(join(here,'../演示配图',n+'.webp')))?join(here,'../演示配图'):''
 const imgs=['p0','p1','cases'].map(n=>webpDir?'data:image/webp;base64,'+fs.readFileSync(join(webpDir,n+'.webp')).toString('base64'):served?'/assets/'+n+'.png':'data:image/png;base64,'+fs.readFileSync(at('assets/'+n+'.png')).toString('base64'))
 const css=read('src/ui.css')+'\n'+read('src/skill-ui.css')+'\n'+read('src/manager.css')+'\n'+read('src/crew.css')+'\n'+read('src/skills-home.css')+'\n'+studioFieldCSS+'\n'+read('src/forms.css')+'\n'+read('src/kit.css')+'\n'+read('src/managed.css')+'\n'+read('src/provision.css')+'\n'+read('src/agent.css')+'\n'+read('src/onboarding.css')+'\n'+read('src/owner-day.css')+'\n'+(publicDemo?replyPageCSS.slice(replyPageCSS.indexOf('.ticketRoot'))+'\n'+read('src/showcase.css'):'')
 // Picture rules go in a second style block at the end of the body, so the large data never delays the first paint.
 const pics=imgs.map((url,i)=>(i===2?'.p2,.p3,.p4,.p5':'.p'+i)+'{background-image:url("'+url+'")}').join('\n')
 const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"><meta name="theme-color" content="#fbfaf7"><meta name="color-scheme" content="only light">'+
 '<meta http-equiv="Content-Security-Policy" content="__CSP__">'+
 '<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="apple-mobile-web-app-title" content="工作台"><meta name="format-detection" content="telephone=no">'+
 (served?'<link rel="apple-touch-icon" href="/icon-180.png"><link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">':'<link rel="apple-touch-icon" href="'+icon()+'"><link rel="manifest" href="'+manifest(publicDemo)+'">')+
 '<title>设计所工作台'+(publicDemo?' · 互动演示':'')+'</title>'+(publicDemo?'<meta name="robots" content="noindex,nofollow,noarchive"><link rel="icon" href="data:,"></link>':'<link rel="icon" href="'+(served?'/icon-180.png':icon())+'">')+'<style>'+css+'</style></head><body>'+(publicDemo?'<div class="showcaseBanner"><b>互动演示</b><span>虚构数据 · 刷新重置 · 请勿填写真实资料</span></div>':'')+'<header id="mast"></header><main id="main"></main><footer id="foot"></footer><dialog id="dlg"></dialog><div id="toast" role="status" hidden></div><div id="toastNote" role="status" hidden></div><style id="pics">'+pics+'</style><script>\n"use strict";const served='+served+',showcase='+publicDemo+';\n'+code+'\n</script><!-- '+read('icons/LICENSE').replaceAll('--','—')+' --></body></html>'
 // SRV-12: only this page's own inline script may run (hash source), in the served and the single-file copies alike.
 const result=html.replace('__CSP__',pageCSP(scriptHashes(html),{served,frames:false}))
 return ownerPreview&&publicDemo?result.replace('<head>','<head><meta name="studio-day-preview" content="sample">'):result
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='--showcase'||process.argv[2]==='--owner-preview'){
  const [, , ,assets,target]=process.argv
  if(!assets||!target)throw Error('需要三张演示图片及输出路径')
  fs.writeFileSync(target,build(false,resolve(assets),{ownerPreview:process.argv[2]==='--owner-preview'}))
 }else{
  fs.writeFileSync('index.html',build(true))
  fs.writeFileSync(process.argv[2]||'offline.html',build(false))
 }
}
