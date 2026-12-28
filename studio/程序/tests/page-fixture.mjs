// Runs the real page bundle (built in memory, never written) against a stand-in document, so a test can read what every
// page and dialog says for a given company. No network, no storage, no timers left behind.
import vm from 'node:vm'
import {build} from '../build.mjs'
let code=''
class Quiet{observe(){}unobserve(){}disconnect(){}}
const bundle=()=>{
 if(code)return code
 const html=build(true),js=html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>')),at=js.lastIndexOf('\nboot()')
 if(at<0)throw Error('the bundle no longer ends with boot()')
 code=js.slice(0,at)+`
;openBox=(title,content,action='',submit='')=>{__out.push('<h2>'+h(title)+'</h2>'+content+'<button>'+h(submit)+'</button>')}
openSheet=(html,o={})=>{__out.push('<h2>'+h(o.title||'')+'</h2>'+html)}
morph=(node,html)=>{node.innerHTML=html}
notice=t=>{__out.push('<p>'+h(t)+'</p>')}
globalThis.__page={
 load(state,o){s=state;d=o.day;space=o.space;models=[];q='';slQuery='';globalThis.deskPrefs=o.terms;localSeat=true},
 page(i,id='',tab=0,classic=false){
  view=i;project=id;detailTab=tab
  const list=[DayView.page,projectsPage,libraryPage,teamView,reportPage,skLanding,projectsPage,todayPage,queuePage,slLibrary,slHistory,()=>'',()=>'',CompanyUI.calendar,CompanyUI.ledgers]
  return DayView.mast()+(id?classic?projectPage():ownerProjectPage():list[i]())
 },
 act:(a,node=null)=>action(a,node),
 say:deskSay,designs,example:fieldExample
}`
 return code
}
// Every element is the same quiet stand-in: it takes what the page gives it and answers with nothing.
function element(id=''){
 const el={id,innerHTML:'',textContent:'',value:'',hidden:false,open:false,dataset:{},style:{setProperty(){}},children:[],options:[],classList:{add(){},remove(){},toggle(){},contains:()=>false},contains:()=>false,
  addEventListener(){},removeEventListener(){},append(){},prepend(){},before(){},after(){},remove(){},focus(){},blur(){},click(){},select(){},dispatchEvent(){},setAttribute(){},removeAttribute(){},getAttribute:()=>null,querySelector:()=>null,querySelectorAll:()=>[],closest:()=>null,matches:()=>false,insertAdjacentHTML(){},replaceChildren(){},showModal(){},close(){},scrollIntoView(){},getBoundingClientRect:()=>({left:0,right:0,top:0,bottom:0})}
 el.elements=new Proxy({},{get:(t,k)=>typeof k==='string'?k==='namedItem'?()=>null:(t[k]??=element(k)):undefined})
 return el
}
export function openPages(state,o={}){
 const out=[],els=new Map(),get=id=>{if(!els.has(id))els.set(id,element(id));return els.get(id)}
 const store={getItem:()=>null,setItem(){},removeItem(){}},quiet=()=>0
 const document={getElementById:get,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>element(),createElementNS:()=>element(),addEventListener(){},body:element('body'),documentElement:element('html'),head:element('head'),activeElement:null,title:''}
 const env={__out:out,document,console,localStorage:store,sessionStorage:store,location:{hash:'',search:'',href:'http://127.0.0.1/',pathname:'/',origin:'http://127.0.0.1'},history:{state:null,replaceState(){},pushState(){}},navigator:{userAgent:'',platform:'MacIntel'},matchMedia:()=>({matches:false,addEventListener(){}}),
  addEventListener(){},removeEventListener(){},setTimeout:quiet,clearTimeout:quiet,setInterval:quiet,clearInterval:quiet,requestAnimationFrame:quiet,queueMicrotask:quiet,scrollTo(){},CSS:{escape:String},getComputedStyle:()=>({getPropertyValue:()=>''}),innerHeight:800,innerWidth:1200,crypto:globalThis.crypto,URL,URLSearchParams,TextEncoder,TextDecoder,Blob,FormData:class{constructor(){return new Map()}},Intl,Event:class{},CustomEvent:class{},AbortController,AbortSignal,MutationObserver:Quiet,ResizeObserver:Quiet,IntersectionObserver:Quiet,fetch:()=>{throw Error('no network in a page test')}}
 env.window=env;env.globalThis=env
 vm.runInNewContext(bundle(),env)
 const p=env.__page
 p.load(structuredClone(state),{day:o.day,space:o.space||'private',terms:o.terms||{project:'项目',library:'资料库',staff:'员工'}})
 // env: the page's own functions, for a test that stands in for the clipboard or the save.
 return {env,page:(...a)=>String(p.page(...a)),designs:()=>p.designs(),example:key=>p.example(key),
  // What a tap opens: the dialog, or the page when it only went there.
  act:async a=>{out.length=0;get('main').innerHTML='';await p.act(a);return out.join('\n')||get('main').innerHTML}}
}
// The words a person reads: text and the attributes that show or are read aloud, without the tags.
export const readable=html=>[...String(html).matchAll(/(?:placeholder|aria-label|title|alt)="([^"]*)"/g)].map(m=>m[1]).concat(String(html).replace(/<(?:svg|style)[\s\S]*?<\/(?:svg|style)>/g,m=>(m.match(/<text[^>]*>([^<]*)/)||[])[1]||'').replace(/<[^>]*>/g,'\n').split('\n')).map(t=>t.trim()).filter(Boolean)
