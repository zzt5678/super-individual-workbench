import {sha256Source} from '../pwa.mjs'
// One presence channel per authenticated desktop page. It carries only a focus
// request. Closing the page releases it immediately, with no browser polling.
function attach(){
 if(window!==window.top||!window.EventSource)return
 let channel,retry,delay=500,stopped=false
 const connect=()=>{
  if(stopped||channel)return
  channel=new EventSource('/__workbench_window')
  channel.onopen=()=>{delay=500}
  channel.onmessage=e=>{
   if(e.data!=='show')return
   window.focus()
   if(document.hidden){
    const title=document.title
    if(!title.startsWith('● ')){
     document.title='● '+title
     document.addEventListener('visibilitychange',()=>{if(document.title==='● '+title)document.title=title},{once:true})
    }
   }
  }
  channel.onerror=()=>{
   if(!channel||stopped)return
   channel.close();channel=null
   retry=setTimeout(connect,delay)
   delay=Math.min(30000,delay*2)
  }
 }
 addEventListener('pagehide',()=>{stopped=true;clearTimeout(retry);channel?.close();channel=null})
 addEventListener('pageshow',()=>{stopped=false;connect()})
 addEventListener('visibilitychange',()=>{if(!document.hidden)connect()})
 connect()
}
const body='('+attach.toString()+')()',hash=sha256Source(body)
export function attachWindow(html){
 // The home page has both an embedded offline policy and a response policy.
 // Both must include the hash of the additional desktop-only script.
 return html.replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*?script-src )/i,(_,prefix)=>prefix+hash+' ')
  .replace('</head>',()=>'<script>'+body+'</script></head>')
}
export function desktopWindows(){
 const pages=new Map()
 let lastOpen=-Infinity
 function register(req,res,valid){
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store'})
  res.write(': connected\n\n')
  pages.set(res,valid)
  res.once('close',()=>pages.delete(res))
 }
 function reuse(){
  for(const [r,valid] of [...pages].reverse()){
   if(r.destroyed||r.writableEnded||!valid()){
    pages.delete(r)
    if(!r.destroyed)r.end()
    continue
   }
   r.write('data: show\n\n')
   return true
  }
  // Finder may send a second reopen before Chrome finishes its first navigation.
  if(performance.now()-lastOpen<1500)return true
  lastOpen=performance.now()
  return false
 }
 function close(){for(const r of pages.keys())r.end();pages.clear()}
 return {register,reuse,close,count:()=>pages.size}
}
