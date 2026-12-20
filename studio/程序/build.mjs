import fs from 'node:fs'
import {samples} from './src/samples.mjs'
import {studioFieldCSS} from './src/form-core.mjs'
import {replyPageCSS} from './src/employee.mjs'
import {join} from 'node:path'
const read=path=>fs.readFileSync(path,'utf8')
const icons={}
for(const f of fs.readdirSync('icons').filter(f=>f.endsWith('.svg'))){
 const icon=read('icons/'+f).split('<svg')[1].split('</svg>')[0]
 if(/<script|onload=|href=|foreignObject/i.test(icon))throw Error(f)
 icons[f.slice(0,-4)]='<svg aria-hidden="true" '+icon+'</svg>'
}
const js=[read('src/brand.js'),read('src/owner.mjs').replace(/^export /gm,''),read('src/dispatch.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/form-core.mjs').replace(/^export /gm,''),read('src/employee.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),'const icons='+JSON.stringify(icons),'const sampleFiles='+JSON.stringify(samples),read('src/starter.mjs').replace(/^export /gm,''),read('src/quotes.mjs').replace(/^export /gm,''),read('src/practice.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/domain.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/resources.mjs').replace(/^export /gm,''),read('src/media.js'),read('src/response.js'),read('src/intake.js'),read('src/skill-ui.js'),read('src/daily-skills.mjs').replace(/^import .+$/gm,'').replace(/^export /gm,''),read('src/skills-home.js'),read('src/crew.js'),read('src/board.js'),read('src/manager.js'),read('src/forms.js'),read('src/app.js')].join('\n')
new Function(js)
function build(served,showcaseDir=''){
 const publicDemo=!!showcaseDir
 const code=publicDemo?read('src/showcase.js')+'\n'+js:js
 new Function(code)
 const imgs=['p0','p1','cases','studio-team'].map(n=>publicDemo?'data:image/webp;base64,'+fs.readFileSync(join(showcaseDir,n+'.webp')).toString('base64'):served?'/assets/'+n+'.png':'data:image/png;base64,'+fs.readFileSync('assets/'+n+'.png').toString('base64'))
 const css=read('src/ui.css')+'\n'+read('src/skill-ui.css')+'\n'+read('src/manager.css')+'\n'+read('src/crew.css')+'\n'+read('src/skills-home.css')+'\n'+studioFieldCSS+'\n'+read('src/forms.css')+'\n'+(publicDemo?replyPageCSS.slice(replyPageCSS.indexOf('.ticketRoot'))+'\n'+read('src/showcase.css'):'')+'\n'+imgs.map((url,i)=>(i===3?'.portrait.demoFace':i===2?'.p2,.p3,.p4,.p5':'.p'+i)+'{background-image:url("'+url+'")}').join('\n')
 return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#faf9f6">'+
 '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src \'self\' data: blob:; connect-src '+(served?"'self'":"'none'")+'; object-src \'none\'; base-uri \'none\'; form-action \'none\'">'+
 '<title>设计所工作台'+(publicDemo?' · 互动演示':'')+'</title>'+(publicDemo?'<meta name="robots" content="noindex,nofollow,noarchive"><link rel="icon" href="data:,"></link>':'')+'<style>'+css+'</style></head><body>'+(publicDemo?'<div class="showcaseBanner"><b>互动演示</b><span>虚构数据 · 刷新重置 · 请勿填写真实资料</span></div>':'')+'<header id="mast"></header><main id="main"></main><footer id="foot"></footer><dialog id="dlg"></dialog><div id="toast" role="status" hidden></div><script>\n"use strict";const served='+served+',showcase='+publicDemo+';\n'+code+'\n</script><!-- '+read('icons/LICENSE').replaceAll('--','—')+' --></body></html>'
}
if(process.argv[2]==='--showcase'){
 const [, , ,assets,target]=process.argv
 if(!assets||!target)throw Error('需要四张演示图片及输出路径')
 fs.writeFileSync(target,build(false,assets))
}else{
 fs.writeFileSync('index.html',build(true))
 fs.writeFileSync(process.argv[2]||'offline.html',build(false))
}
