const logo='<svg aria-hidden="true" class="emblem" viewBox="0 0 42 38"><path fill="currentColor" d="M0 11 14 3v27L0 38zM17 8l14-8v27l-14 8zM34 3l8 4.5v26L34 29z"/></svg>'
// The owner's own firm name, mark and main colour (set in 设置 → 所名与外观). With the studio computer it is kept
// there (GET/POST /api/v1/brand) so every phone and browser shows the same; the offline page keeps it in this browser.
// This browser's copy is still written, so the sign-in page can show the name before the state arrives.
const brandKey='studio.brand.v1'
const brandBlank={name:'',logo:'',accent:''}
// The demo page keeps its trial settings in memory only, so a visitor's changes vanish on refresh.
let brandTrial=null
function brandClean(v){
 if(!v||typeof v!=='object')return {...brandBlank}
 return {name:typeof v.name==='string'?v.name.trim().slice(0,40):'',logo:/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(v.logo||'')&&v.logo.length<=400000?v.logo:'',accent:/^#[0-9a-f]{6}$/i.test(v.accent||'')?v.accent.toLowerCase():''}
}
function brandRead(){
 if(showcase)return brandClean(brandTrial)
 try{return brandClean(JSON.parse(localStorage.getItem(brandKey)||'null'))}
 catch{return {...brandBlank}}
}
let brand=brandRead()
const brandShared=()=>!showcase&&typeof served!=='undefined'&&served
async function brandWrite(next){
 const merged={...brand,...next}
 if(showcase)brandTrial=merged
 else if(brandShared())return brandFromServer(await api('brand',merged))
 else localStorage.setItem(brandKey,JSON.stringify(merged))
 brand=brandRead();applyBrand()
}
// The copy from the studio computer wins (sent with the state and after saving).
function brandFromServer(v){
 if(!v||typeof v!=='object')return
 const clean=brandClean(v)
 if(!(typeof deskUI==='function'&&deskUI()&&space==='demo'))try{localStorage.setItem(brandKey,JSON.stringify(clean))}catch{}
 brand=clean;applyBrand()
}
const firmName=()=>brand.name||'设计所工作台'
const firmMark=()=>brand.logo?'<img class="emblem firmLogo" src="'+h(brand.logo)+'" alt="">':logo
function brandNav(html){
 if(!brand.name&&!brand.logo)return html
 return html.replace(logo+'<span>设计所工作台</span>',firmMark()+'<span>'+h(firmName())+'</span>')
}
function applyBrand(){
 const root=document.documentElement
 let ok=false
 try{ok=!!brand.accent&&accentReadable(brand.accent).ok}catch{}
 if(ok)root.style.setProperty('--accent',brand.accent);else root.style.removeProperty('--accent')
 document.title=brand.name?brand.name+' · 工作台':'设计所工作台'+(showcase?' · 互动演示':'')
}
