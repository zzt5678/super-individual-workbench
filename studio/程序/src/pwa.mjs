// Home-screen install (PWA) and the page's script policy (MOB-2, SRV-12). No dependencies.
// · iconPNG(): the folded-plate mark as a PNG, drawn here so no image library is needed.
// · manifest(): the web app manifest. Served pages link /manifest.webmanifest (CSP manifest-src 'self');
//   the single-file offline page keeps a data: manifest.
// · scriptHashes()/pageCSP(): CSP 'sha256-…' sources for the inline scripts of a page, so an injected
//   inline script or event handler never runs. The offline page carries the same policy in a meta tag.
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'
function crc32(buf){let c,crc=~0;for(const b of buf){c=(crc^b)&255;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;crc=(crc>>>8)^c}return ~crc>>>0}
function chunk(type,data){const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));return Buffer.concat([len,body,crc])}
export function iconPNG(size=180,bg=[0x9f,0x45,0x26],fg=[0xff,0xfe,0xfa]){
 const plates=[[[0,11],[14,3],[14,30],[0,38]],[[17,8],[31,0],[31,27],[17,35]],[[34,3],[42,7.5],[42,33.5],[34,29]]]
 const inside=(x,y,poly)=>{let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [xi,yi]=poly[i],[xj,yj]=poly[j];if(yi>y!==yj>y&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)c=!c}return c}
 const scale=size*.58/42,ox=(size-42*scale)/2,oy=(size-38*scale)/2
 const rows=[]
 for(let y=0;y<size;y++){
  const row=Buffer.alloc(1+size*3)
  for(let x=0;x<size;x++){
   let hit=0
   for(let sy=0;sy<4;sy++)for(let sx=0;sx<4;sx++){const px=(x+(sx+.5)/4-ox)/scale,py=(y+(sy+.5)/4-oy)/scale;if(plates.some(p=>inside(px,py,p)))hit++}
   const t=hit/16
   for(let k=0;k<3;k++)row[1+x*3+k]=Math.round(bg[k]*(1-t)+fg[k]*t)
  }
  rows.push(row)
 }
 const head=Buffer.alloc(13);head.writeUInt32BE(size,0);head.writeUInt32BE(size,4);head[8]=8;head[9]=2
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(Buffer.concat(rows))),chunk('IEND',Buffer.alloc(0))])
}
export const hexRGB=hex=>/^#[0-9a-f]{6}$/i.test(hex||'')?[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)):null
// name: the firm name when the owner set one (served pages only; the offline page stays generic).
export function manifest({name='',publicDemo=false,icons=null,start='/'}={}){
 const title=name?name+' · 工作台':publicDemo?'设计所工作台 · 互动演示':'设计所工作台'
 return {name:title,short_name:name?name.slice(0,12):'工作台',display:'standalone',start_url:start,scope:'/',background_color:'#fbfaf7',theme_color:'#fbfaf7',lang:'zh-CN',
  icons:icons||[{src:'/icon-180.png',sizes:'180x180',type:'image/png',purpose:'any'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'}]}
}
// Every inline <script>…</script> body of a page (scripts with a src attribute are skipped).
export function inlineScripts(html){
 const out=[]
 const re=/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi
 let m
 while((m=re.exec(html)))if(!/\ssrc\s*=/i.test(m[1]||''))out.push(m[2])
 return out
}
export const sha256Source=text=>"'sha256-"+createHash('sha256').update(text,'utf8').digest('base64')+"'"
export function scriptHashes(html){return [...new Set(inlineScripts(html).map(sha256Source))]}
// The one policy for owner pages. No 'unsafe-inline' for scripts: only the listed hashes run.
export function pageCSP(hashes,{served=true,frames=true}={}){
 return "default-src 'none'; style-src 'unsafe-inline'; script-src "+(hashes.length?hashes.join(' '):"'none'")+"; img-src 'self' data: blob:; manifest-src "+(served?"'self'":'data:')+"; connect-src "+(served?"'self'":"'none'")+"; object-src 'none'; "+(frames?"frame-ancestors 'none'; ":'')+"base-uri 'none'; form-action 'none'"
}
