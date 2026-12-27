import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {inflateSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {build,iconPNG} from '../build.mjs'

const script=html=>{const i=html.indexOf('<script>'),j=html.lastIndexOf('</script>');return html.slice(i+8,j)}
const globals=['navigate','openSheet','closeSheet','notice','noticeAction','markCopied','shareText','pasteText','copyText','api','Settings','settingsPage','morph','draw','h','closeDialog','dismissEditor','searchTerms','parseRoute','plainError','brandWrite','firmName']
const defines=(code,name)=>new RegExp('^(?:async )?(?:function\\*? |const |let |var )'+name.replace(/\$/g,'\\$')+'\\b','m').test(code)||new RegExp('^(?:const|let) [^\\n]*\\b'+name+'=','m').test(code)

test('构建：所内版与单文件版都能从当前源码生成，脚本可编译，公共全局名都在',()=>{
 for(const served of [true,false]){
  const html=build(served)
  assert.match(html,/^<!doctype html>/)
  const code=script(html)
  assert.doesNotThrow(()=>new Function(code),served?'served':'offline')
  assert.doesNotMatch(code,/^export |^import /m)
  for(const name of globals)assert(defines(code,name),(served?'所内版':'单文件版')+' 缺少 '+name)
  assert.match(html,/<div id="toast" role="status" hidden><\/div><div id="toastNote" role="status" hidden><\/div>/)
  // MOB-2: the served page has its own manifest and icon addresses; the single file keeps them inline.
  if(served){
   assert.match(html,/manifest-src 'self'/)
   assert.match(html,/<link rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials">/)
   assert.match(html,/<link rel="apple-touch-icon" href="\/icon-180\.png">/)
  }else{
   assert.match(html,/manifest-src data:/)
   assert.match(html,/<link rel="manifest" href="data:application\/manifest\+json,/)
   assert.match(html,/<link rel="apple-touch-icon" href="data:image\/png;base64,/)
  }
  // SRV-12: no inline script runs unless its hash is listed.
  const csp=/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)[1]
  assert.doesNotMatch(csp,/unsafe-inline'[^;]*;\s*img|script-src[^;]*unsafe-inline/)
  assert.match(csp,/script-src 'sha256-[A-Za-z0-9+/=]+'/)
  assert.match(html,/connect-src '(?:self|none)'/)
  assert.equal(html.includes("connect-src 'self'"),served)
 }
})

test('构建：互动演示版（有演示配图时）',{skip:!existsSync(new URL('../../演示配图/p0.webp',import.meta.url))},()=>{
 const html=build(false,fileURLToPath(new URL('../../演示配图',import.meta.url)))
 const code=script(html)
 assert.doesNotThrow(()=>new Function(code))
 assert.match(code,/const served=false,showcase=true;/)
 assert.match(html,/互动演示/)
})

test('主屏幕图标是合法 PNG，尺寸正确，标志落在中间',()=>{
 const png=iconPNG(48)
 assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10])
 assert.equal(png.readUInt32BE(16),48)
 assert.equal(png.readUInt32BE(20),48)
 const idat=png.indexOf('IDAT'),len=png.readUInt32BE(idat-4)
 const raw=inflateSync(png.subarray(idat+4,idat+4+len))
 assert.equal(raw.length,48*(1+48*3))
 const px=(x,y)=>[...raw.subarray(y*(1+144)+1+x*3,y*(1+144)+4+x*3)]
 assert.deepEqual(px(0,0),[0x9f,0x45,0x26])
 assert.notDeepEqual(px(17,24),[0x9f,0x45,0x26])
})

test('构建：跨包约定的全局名都在、没有重名的顶层函数，ChatImport 与 ChatParse 已接入',()=>{
 const code=script(build(true))
 for(const name of ['InboxUI','SkillHints','ContextPack','Assistant','Practice','DailySkills','ConnectUI'])assert(defines(code,name),'缺少 '+name)
 for(const name of ['ChatImport','ChatParse'])assert(defines(code,name),'缺少 '+name)
 const seen=new Map()
 for(const m of code.matchAll(/^(?:async )?function\*? ?([\w$]+)/gm))seen.set(m[1],(seen.get(m[1])||0)+1)
 assert.deepEqual([...seen].filter(([,n])=>n>1),[])
 // Settings sections from the other packages take their reserved places.
 // One AI: no second model form.
 assert.doesNotMatch(code,/id:'ai',title:'AI'/)
 assert.match(code,/Settings\.register\(\{id:'connect',title:'连接我的 AI',order:30,/)
 assert.match(code,/Settings\.register\(\{id:'import',title:'导入聊天记录与资料',order:35,/)
})
