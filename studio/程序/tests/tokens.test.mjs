import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {studioFieldCSS,tokenContrast,accentShades,accentReadable} from '../src/form-core.mjs'
import {replyPageCSS,ticketInWeChat,ticketBudget} from '../src/employee.mjs'

const dir=new URL('../src/',import.meta.url)
const cssFiles=Object.fromEntries(readdirSync(dir).filter(f=>f.endsWith('.css')).map(f=>[f,readFileSync(new URL(f,dir),'utf8')]))
const sources={...cssFiles,studioFieldCSS,replyPageCSS}
const rootBlock=studioFieldCSS.slice(studioFieldCSS.indexOf(':root{'),studioFieldCSS.indexOf('}',studioFieldCSS.indexOf(':root{')))
const tokens=Object.fromEntries([...rootBlock.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(m=>[m[1],m[2].toLowerCase()]))
const strip=css=>css.replace(/\/\*[\s\S]*?\*\//g,'')

// Walk a stylesheet and report every rule prelude together with the at-rules around it.
function rules(css){
 const out=[],stack=[];let buf=''
 for(const ch of strip(css)){
  if(ch==='{'){stack.push(buf.trim());buf=''}
  else if(ch==='}'){const prelude=stack.pop();if(prelude!=null&&!prelude.startsWith('@'))out.push({prelude,parents:stack.slice(),body:buf});buf=''}
  else if(ch===';'&&!stack.length)buf=''
  else buf+=ch
 }
 return out
}

test('颜色对比：正文 4.5、粗大字与图形 3（WCAG AA）',()=>{
 const text=[
  ['ink','bg'],['ink','paper'],['ink-2','bg'],['ink-2','wash'],['dim','bg'],['dim','paper'],['dim','wash'],['dim','wash-2'],
  ['on-accent','accent'],['accent','bg'],['accent','paper'],['accent-strong','accent-wash'],['accent-strong','accent-tint'],
  ['ok','ok-wash'],['ok','bg'],['warn','warn-wash'],['danger','danger-wash'],['info','info-wash'],['plum','plum-wash'],
  ['on-ink','ink'],['ink-2','wash-2'],['accent','accent-wash']
 ]
 const graphic=[['edge','bg'],['edge','paper'],['edge','wash'],['warn-fill','bg'],['meter-off','wash'],['focus','bg'],['focus','paper'],['ok','wash'],['accent','wash-2']]
 for(const [fg,bg]of text){assert(tokens[fg]&&tokens[bg],fg+'/'+bg);assert(tokenContrast(tokens[fg],tokens[bg])>=4.5,fg+' on '+bg+' = '+tokenContrast(tokens[fg],tokens[bg]))}
 for(const [fg,bg]of graphic)assert(tokenContrast(tokens[fg],tokens[bg])>=3,fg+' on '+bg+' = '+tokenContrast(tokens[fg],tokens[bg]))
})

test('对比度函数按表格给出结果，格式错误会报错',()=>{
 for(const [a,b,want]of [['#000000','#ffffff',21],['#ffffff','#ffffff',1],['#777777','#ffffff',4.48],['#9f4526','#ffffff',6.26],['#FFFFFF','#000000',21]])
  assert.equal(tokenContrast(a,b),want,a+' '+b)
 for(const bad of ['#ffff','red','','#12345g'])assert.throws(()=>tokenContrast(bad,'#ffffff'),/颜色格式/)
})

test('整套强调色由 --accent 推出，回退值与推算一致',()=>{
 const s=accentShades(tokens.accent,tokens.paper)
 for(const k of ['strong','wash','tint','line','focus'])assert.equal(s[k],tokens[k==='focus'?'focus':'accent-'+k],k)
 assert.match(studioFieldCSS,/@supports \(color:color-mix\(in oklab,red,blue\)\)/)
 for(const k of ['accent-strong','accent-wash','accent-tint','accent-line','focus','accent-ring'])
  assert.match(studioFieldCSS,new RegExp('--'+k+':color-mix\\([^)]*var\\(--accent\\)'),k)
 const cases=[['#9f4526',true],['#3a6ea5',true],['#2f6b4f',true],['#e0a030',false],['#c8c8c8',false],['#1f1f1f',true]]
 for(const [accent,ok]of cases)assert.equal(accentReadable(accent).ok,ok,accent)
 assert.deepEqual(Object.keys(accentReadable('#9f4526').checks).sort(),['focus','onAccent','onPage','strongOnWash'])
})

test('样式只有一处 :root，强调色原值只写在变量里',()=>{
 for(const [name,css]of Object.entries(sources)){
  if(name==='studioFieldCSS')continue
  assert.doesNotMatch(strip(css),/:root\s*\{/,name+' 不应再声明 :root')
 }
 const accent=tokens.accent
 for(const [name,css]of Object.entries(sources)){
  const body=name==='studioFieldCSS'?css.replace(rootBlock,''):css
  for(const old of [accent,'#984b24','#a04724','#a95336','#b6795a'])assert(!strip(body).toLowerCase().includes(old),name+' 含 '+old)
 }
})

test('断点只用具名的几档；字号不小于 12px；字重只有四档；悬停只在可悬停设备上',()=>{
 const allowed=new Set(['(max-width:380px)','(max-width:720px)','(min-width:721px)','(max-width:1080px)','(min-width:721px) and (max-width:1080px)','(min-width:1081px)','(min-width:1680px)','(min-width:721px) and (max-height:820px)','(max-height:440px)'])
 for(const [name,css]of Object.entries(sources)){
  const clean=strip(css)
  for(const m of clean.matchAll(/@media\s*([^{]+)\{/g)){
   const parts=m[1].replace(/\s+/g,' ').trim().split(/ and (?=\((?:max|min)-(?:width|height))/).filter(q=>/(?:max|min)-(?:width|height)/.test(q))
   if(!parts.length)continue
   const q=m[1].replace(/\(prefers-reduced-motion:[a-z-]+\) and /,'').trim()
   assert(allowed.has(q),name+' 用了未登记的断点 '+q)
  }
  for(const m of clean.matchAll(/font(?:-size)?:\s*([^;}]+)/g)){
   const px=m[1].match(/(?<![\w.-])(\d+(?:\.\d+)?)px/)
   if(px)assert(+px[1]>=12,name+' 字号 '+m[0])
  }
  for(const m of clean.matchAll(/font-weight:\s*([^;}!]+)/g))assert.match(m[1].trim(),/^(?:400|500|600|700|var\(--w-(?:regular|medium|strong|bold)\)|inherit)$/,name+' '+m[0])
  for(const m of clean.matchAll(/font:\s*(\d{3})\s/g))assert(['400','500','600','700'].includes(m[1]),name+' '+m[0])
  for(const r of rules(css))if(/:hover/.test(r.prelude))assert(r.parents.some(p=>/\(hover:\s*hover\)/.test(p)),name+' 未放进 (hover:hover)：'+r.prelude.slice(0,80))
 }
})

test('动效：时长与缓动都走变量；入场动画只在根元素带 data-enter 时播放；减少动效时全部关闭',()=>{
 for(const [name,css]of Object.entries(sources)){
  const clean=strip(css)
  for(const m of clean.matchAll(/(?:transition|animation)(?:-duration|-delay)?:\s*([^;}]+)/g)){
   if(/none/.test(m[1]))continue
   assert.doesNotMatch(m[1],/(?<![\w-])\.?\d+m?s\b/,name+' 写死时长：'+m[0])
   assert.doesNotMatch(m[1],/cubic-bezier|(?<![\w-])ease(?:-in|-out|-in-out)?(?![\w-])/,name+' 写死缓动：'+m[0])
  }
 }
 const ui=strip(cssFiles['ui.css'])
 assert.match(ui,/:root\[data-enter\] \.enter\{/)
 assert.match(ui,/@media\s*\(prefers-reduced-motion:\s*reduce\)/)
 for(const v of ['--t-quick','--t-base','--t-enter','--ease-out','--ease-in'])assert(rootBlock.includes(v+':'),v)
})

test('电话端：输入框 16px、触控目标 44px、底部弹层带关闭状态与键盘高度',()=>{
 const kit=strip(cssFiles['kit.css']),forms=strip(cssFiles['forms.css'])
 assert.match(kit,/@media\s*\(pointer:coarse\)\{[\s\S]*min-height:44px/)
 assert.match(kit,/font-size:max\(16px,1em\)/)
 assert.match(forms,/#dlg\.closing\{animation:formSheetOut/)
 assert.match(forms,/var\(--kb\)/)
 assert.match(kit,/@media print\{[\s\S]*body:has\(#dlg\[open\]\)>\*:not\(#dlg\)\{display:none!important\}/)
 assert.match(kit,/body:has\(\.fab:not\(\[hidden\]\)\) #foot\{padding-bottom:84px\}/)
 assert.match(kit,/\.ciSource mark\{background:var\(--accent-tint\)/)
 assert.match(kit,/^\.dlgActions\{display:flex/m)
})

test('员工页：识别微信内置浏览器',()=>{
 const cases=[
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.47(0x18002f2c) NetType/WIFI Language/zh_CN',true],
  ['Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/116 Mobile Safari/537.36 XWEB/1160065 MMWEBSDK/20231202 MicroMessenger/8.0.47.2560(0x28002F30)',true],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36 wxwork/4.1.20',true],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',false],
  ['Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',false],
  ['',false],[undefined,false]
 ]
 for(const [ua,want]of cases)assert.equal(ticketInWeChat(ua),want,String(ua).slice(-30))
})

test('员工页：多个附件逐个处理，照片逐张压缩，单个与总量上限明确',()=>{
 const MB=1024*1024,img=(size,name='a.jpg',type='image/jpeg')=>({name,size,type}),doc=(size,name='b.pdf')=>({name,size,type:'application/pdf'})
 const cases=[
  [[],'send',{ok:true,plan:'none'}],
  [[img(300*1024)],'send',{ok:true,plan:'list',items:'keep'}],
  [[img(3*MB)],'send',{ok:true,plan:'list',items:'shrink'}],
  [[img(2*MB,'IMG_1.HEIC','image/heic')],'send',{ok:true,plan:'list',items:'shrink'}],
  [[img(MB),img(3*MB),img(MB)],'send',{ok:true,plan:'list',items:'keep,shrink,keep'}],
  [Array.from({length:9},()=>img(3*MB)),'send',{ok:true,plan:'list'}],
  [Array.from({length:10},()=>img(MB)),'send',{ok:false}],
  [[img(31*MB)],'send',{ok:false}],
  [[doc(7*MB)],'send',{ok:true,plan:'list',items:'file'}],
  [[doc(9*MB)],'send',{ok:false}],
  [[doc(5*MB)],'file',{ok:false}],
  [[doc(3*MB)],'file',{ok:true,plan:'list'}],
  [[doc(MB),img(MB),doc(2*MB,'plan.dwg')],'send',{ok:true,plan:'list',items:'file,keep,file'}],
  [[doc(8*MB),doc(8*MB),doc(8*MB),doc(MB)],'send',{ok:false}],
  [[doc(MB,'notes.exe')],'send',{ok:false}],
  [[img(0)],'send',{ok:false}],
  [[img(10,'x'.repeat(171)+'.jpg')],'send',{ok:false}]
 ]
 for(const [files,mode,want]of cases){
  const got=ticketBudget(files,mode)
  for(const k of Object.keys(want))assert.equal(k==='items'?got.items.join(','):got[k],want[k],JSON.stringify([files.length,files[0]?.name.slice(-8),files[0]?.size,mode,k]))
  if(!got.ok)assert(got.msg&&!/[!！]{2}|JSON|token/i.test(got.msg),got.msg)
 }
 assert.equal(ticketBudget([doc(MB)],'file').limit,4*MB)
 assert.equal(ticketBudget([doc(MB)],'send').limit,24*MB)
 assert.equal(ticketBudget([doc(MB)],'send').each,8*MB)
 // Offline reply file stays well below the 11.5 M-character import limit even at the cap.
 assert(Math.ceil(4*MB/3)*4<11500000/2)
})

test('所有无回退值的 CSS 变量均已声明或由脚本按元素写入',()=>{
 const all=Object.values(sources).map(strip).join('\n')
 const defined=new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]),)
 for(const k of ['--p','--h','--bar','--row','--kb'])defined.add(k)
 for(const [name,css]of Object.entries(sources)){
  for(const m of strip(css).matchAll(/var\(\s*(--[\w-]+)\s*\)/g))assert(defined.has(m[1]),name+' 引用了未定义的变量 '+m[1])
 }
})
