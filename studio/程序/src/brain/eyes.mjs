// Reads the words on pictures and scanned pages, on the boss's own computer: macOS brings Vision, Windows brings
// Windows.Media.Ocr. Nothing is sent anywhere and nothing is installed. What comes back are pieces of text with their
// places; the rows and columns of a photographed price list are rebuilt from those here.
// Also in this file: which picture a reference means, and turning a picture into one that Word and PowerPoint can show.
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sniffImage} from '../attachments.mjs'
import {Dispatch} from '../dispatch.mjs'
import {clearOld,findBrowser,privateFolder,redraw} from './pdf.mjs'
const LANGUAGES=['zh-Hans','en-US']
// ---------- the two readers ----------
// count: how many pages a protected PDF shows without a password · image: words of one picture · pages: words of PDF pages · png: PDF pages as pictures · jpeg: a picture made upright and smaller.
const MAC=`ObjC.import('Foundation');ObjC.import('AppKit');ObjC.import('Vision');ObjC.import('Quartz');ObjC.import('ImageIO');ObjC.import('CoreGraphics')
const R=v=>Math.round(v*100000)/100000,url=p=>$.NSURL.fileURLWithPath(p),wide=cg=>Number($.CGImageGetWidth(cg)),high=cg=>Number($.CGImageGetHeight(cg))
// Once over one picture: pieces with their corners in its own pixels.
function pass(cg){
 if(wide(cg)<3||high(cg)<3)return []
 const r=$.VNRecognizeTextRequest.alloc.init;r.recognitionLevel=0;r.recognitionLanguages=ObjC.wrap(${JSON.stringify(LANGUAGES)});r.usesLanguageCorrection=true
 if(!$.VNImageRequestHandler.alloc.initWithCGImageOptions(cg,$.NSDictionary.dictionary).performRequestsError(ObjC.wrap([r]),Ref()))throw Error('ocr')
 const out=[],n=r.results.count,w=wide(cg),h=high(cg),p=q=>[q.x*w,(1-q.y)*h]
 for(let i=0;i<n;i++){const o=r.results.objectAtIndex(i),c=o.topCandidates(1).objectAtIndex(0);out.push({t:ObjC.unwrap(c.string),c:R(c.confidence),q:[p(o.topLeft),p(o.topRight),p(o.bottomRight),p(o.bottomLeft)]})}
 return out
}
// Where there are words, without reading them: quick and hardly ever wrong.
function places(cg){
 const r=$.VNDetectTextRectanglesRequest.alloc.init,w=wide(cg),h=high(cg),out=[];if(w<3||h<3||!$.VNImageRequestHandler.alloc.initWithCGImageOptions(cg,$.NSDictionary.dictionary).performRequestsError(ObjC.wrap([r]),Ref()))return out
 for(let i=0;i<r.results.count;i++){const b=r.results.objectAtIndex(i).boundingBox;out.push([b.origin.x*w,(1-b.origin.y-b.size.height)*h,(b.origin.x+b.size.width)*w,(1-b.origin.y)*h])}
 return out
}
// A part of a picture (x and y from the top left), k times as large, turned by quarters, on paper of that brightness.
function draw(cg,x,y,w,h,k,turn,paper){
 const W=wide(cg),H=high(cg),side=turn%2,cw=Math.max(1,Math.round((side?h:w)*k)),ch=Math.max(1,Math.round((side?w:h)*k)),c=$.CGBitmapContextCreate($(),cw,ch,8,0,$.CGColorSpaceCreateDeviceRGB(),5)
 $.CGContextSetRGBFillColor(c,paper,paper,paper,1);$.CGContextFillRect(c,$.CGRectMake(0,0,cw,ch));$.CGContextSetInterpolationQuality(c,3)
 if(turn){$.CGContextTranslateCTM(c,cw/2,ch/2);$.CGContextRotateCTM(c,turn*Math.PI/2);$.CGContextTranslateCTM(c,-(side?ch:cw)/2,-(side?cw:ch)/2)}
 $.CGContextDrawImage(c,$.CGRectMake(-x*k,-(H-y-h)*k,W*k,H*k),cg);return $.CGBitmapContextCreateImage(c)
}
// How far apart two centre lines lie where both run, and how long they run together.
const mid=(p,i,j)=>[(p.q[i][0]+p.q[j][0])/2,(p.q[i][1]+p.q[j][1])/2],tallness=p=>Math.hypot(p.q[3][0]-p.q[0][0],p.q[3][1]-p.q[0][1])
function shared(p,o){
 const [a,b]=[mid(p,0,3),mid(p,1,2)],[c,d]=[mid(o,0,3),mid(o,1,2)],from=Math.max(a[0],c[0]),to=Math.min(b[0],d[0]);if(to<=from)return 0
 const x=(from+to)/2,y=([m,n])=>m[1]+(n[1]-m[1])*(x-m[0])/(n[0]-m[0]||1);return Math.abs(y([a,b])-y([c,d]))<(tallness(p)+tallness(o))*.3?to-from:0
}
const long=p=>Math.max(1,mid(p,1,2)[0]-mid(p,0,3)[0]),middle=l=>[...l].sort((a,b)=>a-b)[l.length>>1]||0
const box=p=>{const X=p.q.map(q=>q[0]),Y=p.q.map(q=>q[1]);return [Math.min(...X),Math.min(...Y),Math.max(...X),Math.max(...Y)]},level=p=>Math.abs(p.q[1][0]-p.q[0][0])>=Math.abs(p.q[1][1]-p.q[0][1])
const size=b=>(b[2]-b[0])*(b[3]-b[1]),over=(a,b)=>Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]))
// Of a sheet with much white between its columns the reader loses whole columns, and takes figures below each other for one
// word. What was not read where there are words is read again in smaller parts: neighbouring columns, one column, strips.
function complete(cg,l,k,paper){
 const W=wide(cg),H=high(cg),all=places(cg),read=(b,p)=>level(p)&&p.b[3]-p.b[1]<(b[3]-b[1])*2.4?over(b,p.b):0,left=()=>all.filter(b=>l.reduce((n,p)=>n+read(b,p),0)<size(b)*.6)
 for(const p of l)p.b=box(p)
 let gone=left(),dull=0;if(!gone.length)return l
 const much=gone.length>all.length*.1
 const type=middle(all.map(b=>b[3]-b[1])),m=type*1.5,top=Math.max(0,Math.min(...all.map(b=>b[1]))-m),end=Math.min(H,Math.max(...all.map(b=>b[3]))+m),cols=[]
 for(const [a,,b] of [...all].sort((a,b)=>a[0]-b[0])){const c=cols[cols.length-1];if(c&&a<c[1]+W*.03)c[1]=Math.max(c[1],b);else cols.push([a,b])}
 const cut=([a,b],high)=>{const x=Math.max(0,a-m),w=Math.min(W,b+m)-x,h=Math.min(end-top,high(w)),n=Math.max(1,Math.ceil((end-top-h)/(h*.85))+1);return Array.from({length:n},(_,i)=>[x,n>1?top+i*(end-top-h)/(n-1):top,w,h])}
 const g=Math.max(2,Math.ceil(cols.length/4)),beside=[];for(let i=0;i+1<cols.length;i+=g-1)beside.push([cols[i][0],Math.max(...cols.slice(i,i+g).map(c=>c[1]))])
 for(const [turn,parts] of [beside.flatMap(c=>cut(c,w=>Math.max(type*12,w*.5))),cols.length>1?cols.flatMap(c=>cut(c,()=>type*22)):[],...[3,4,6].map(n=>cut([0,W],()=>H/n*1.15))].entries()){
  // Single figures do not show among the places: where much was lost the columns are gone through both ways.
  const every=much&&turn<(cols.length>6?1:2);if(!every&&(!gone.length||dull>1))break
  const found=[]
  for(const [x,y,w,h] of parts){
   if(!every&&!gone.some(g=>g[0]<x+w&&g[2]>x&&g[1]<y+h&&g[3]>y))continue
   for(const p of pass(draw(cg,x,y,w,h,k,0,paper))){
    p.q=p.q.map(([u,v])=>[u/k+x,v/k+y]);p.b=box(p);const e=type*.3+tallness(p)*.2;if(!level(p)||y>top&&p.b[1]<y+e||y+h<end-1&&p.b[3]>y+h-e||found.some(o=>shared(p,o)>long(p)*.4))continue
    found.push(p)
   }
  }
  // Two lines that were read as one high piece, or a column as one word, give way to what is in them.
  const inside=o=>found.filter(p=>over(p.b,o.b)>size(p.b)*.6);l=l.filter(o=>{const f=inside(o);return level(o)?f.length<2||!f.some(p=>tallness(p)<tallness(o)*.7):!f.length&&!found.some(p=>over(p.b,o.b)>size(o.b)*.3)})
  const fresh=found.filter(p=>!l.some(o=>level(o)&&(shared(p,o)>long(p)*.4||over(p.b,o.b)>size(p.b)*.5)));dull=fresh.length?0:dull+1;l.push(...fresh);gone=left()
 }
 return l
}
// get(max): the picture, at most max long; most: how long it is in full.
function look(get,most){
 const first=get(Math.min(most,4000)),alpha=$.CGImageGetAlphaInfo(first),see=alpha>0&&alpha<5,on=paper=>see?draw(first,0,0,wide(first),high(first),1,0,paper):first
 let paper=1,cg=on(1),l=pass(cg),turn=0
 // A picture without a background of its own is laid on white paper, and on dark paper when its words are white.
 if(see&&!l.length)l=pass(cg=on(paper=.35))
 // A sheet photographed lying on its side or upside down: the words themselves say so, but single figures get lost that way.
 const way=[0,0,0,0];for(const p of l){const x=p.q[1][0]-p.q[0][0],y=p.q[1][1]-p.q[0][1],n=Math.hypot(x,y);if(n>tallness(p)*1.5)way[(Math.round(Math.atan2(y,x)/Math.PI*2)+4)%4]+=n}
 const best=way.indexOf(Math.max(...way)),count=l=>l.reduce((n,p)=>n+p.t.length,0)
 if(best&&way[best]>way[0]*1.5){const c=draw(cg,0,0,wide(cg),high(cg),1,best,paper),m=pass(c);if(count(m)>=count(l)*.8){cg=c;l=m;turn=best}}
 const W=wide(cg),H=high(cg),k0=most/Math.max(W,H),type=middle(l.map(tallness))||middle(places(cg).map(b=>b[3]-b[1]))
 // Small type is read a second time, from the full picture or enlarged. Larger and very long ones go piece by piece.
 const need=Math.max(type?30/type:Math.max(W,H)<700?3:1,Math.max(W/H,H/W)>2.5?Math.max(1.4,k0):1)
 let full=cg,s=1,k=1
 if(need>1.35){
  if(k0>1.02){const f=Math.min(k0,need);full=get(Math.round(Math.max(W,H)*f));if(see||turn)full=draw(full,0,0,wide(full),high(full),1,turn,paper);s=wide(full)/W}
  k=Math.min(3,Math.max(1,need/s));for(const p of l)p.q=p.q.map(([x,y])=>[x*s,y*s])
  const z=s*k,w=wide(full),h=high(full),most=Math.ceil(3000/k),cuts=(n,side)=>{const T=Math.min(most,Math.max(most>>2,Math.ceil(side*1.5))),lap=Math.min(Math.ceil(T/4),Math.ceil(240/k));if(n<=T*1.2)return [[0,n]];const m=Math.ceil((n-lap)/(T-lap)),step=(n-T)/(m-1);return Array.from({length:m},(_,i)=>[Math.round(i*step),T])}
  const more=[],xs=cuts(w,h),ys=cuts(h,w),lose=8+type*z*.35
  for(const [y,b] of ys)for(const [x,a] of xs){
   for(const p of pass(draw(full,x,y,a,b,k,0,paper))){
    const X=p.q.map(q=>q[0]),Y=p.q.map(q=>q[1]),e=lose+tallness(p)*.2
    // What is cut at a seam stands whole in the next piece, or in the first reading.
    if(x>0&&Math.min(...X)<e||x+a<w-1&&Math.max(...X)>a*k-e||y>0&&Math.min(...Y)<e||y+b<h-1&&Math.max(...Y)>b*k-e)continue
    p.q=p.q.map(([u,v])=>[u/k+x,v/k+y]);if(!more.some(o=>shared(p,o)>long(p)*.4))more.push(p)
   }
  }
  for(const p of l){
   const on=more.filter(o=>shared(p,o)>0),n=on.reduce((n,o)=>n+shared(p,o),0)/long(p)
   if(n<.3&&more.reduce((n,o)=>n+over(box(o),box(p)),0)<size(box(p))*.2||xs.length>1&&n>=.3&&n<.7){for(const o of on)if(shared(o,p)>long(o)*.6)more.splice(more.indexOf(o),1);more.push(p)}
  }
  l=more
 }
 l=complete(full,l,Math.max(1,Math.min(k,4500/wide(full))),paper)
 const f=Math.max(1,k0);return {w:Math.round(W*f),h:Math.round(H*f),turn,b:l.map(p=>({t:p.t,c:p.c,q:p.q.map(([x,y])=>[R(x/wide(full)),R(y/high(full))])}))}
}
function upright(path){
 const s=$.CGImageSourceCreateWithURL(url(path),$()),v=ObjC.deepUnwrap(ObjC.castRefToObject($.CGImageSourceCopyPropertiesAtIndex(s,0,$())))
 return [max=>{const o=$.NSMutableDictionary.dictionary;o.setObjectForKey(true,'kCGImageSourceCreateThumbnailFromImageAlways');o.setObjectForKey(true,'kCGImageSourceCreateThumbnailWithTransform');o.setObjectForKey(max,'kCGImageSourceThumbnailMaxPixelSize');return $.CGImageSourceCreateThumbnailAtIndex(s,0,o)},Math.max(v.PixelWidth,v.PixelHeight)]
}
function save(cg,path,png){
 const p=$.NSMutableDictionary.dictionary;p.setObjectForKey(0.88,$.NSImageCompressionFactor)
 $.NSBitmapImageRep.alloc.initWithCGImage(cg).representationUsingTypeProperties(png?$.NSBitmapImageFileTypePNG:$.NSBitmapImageFileTypeJPEG,p).writeToFileAtomically(path,true)
}
// Fine enough for small print, whatever the paper: an A4 page as well as a large plan or a long receipt.
function sheet(doc,n){
 const page=doc.pageAtIndex(n),b=page.boundsForBox($.kPDFDisplayBoxCropBox),turn=Math.abs(page.rotation%180)===90,w=turn?b.size.height:b.size.width,h=turn?b.size.width:b.size.height,long=Math.max(w,h)
 return [max=>$.NSBitmapImageRep.imageRepWithData(page.thumbnailOfSizeForBox($.NSMakeSize(Math.round(w*max/long),Math.round(h*max/long)),$.kPDFDisplayBoxCropBox).TIFFRepresentation).CGImage,Math.round(Math.min(12000,Math.max(2600,long*3.1,1500*long/Math.min(w,h))))]
}
function run(a){
 const what=a[0],path=a[1],more=a[2],out=a[3]
 if(what==='image')return JSON.stringify([look(...upright(path))])
 if(what==='jpeg'){save(upright(path)[0](Number(more)),out,false);return '[]'}
 const doc=$.PDFDocument.alloc.initWithURL(url(path))
 if(what==='count')return String(doc.isNil()||doc.isLocked?0:Number(doc.pageCount))
 const pages=more.split(',').map(Number)
 if(what==='pages')return JSON.stringify(pages.map(n=>look(...sheet(doc,n-1))))
 for(const n of pages)save(sheet(doc,n-1)[0](1600),out+'/'+n+'.png',true)
 return '[]'
}`
// NOT TESTED on a real Windows yet. Written for the PowerShell 5.1 that every Windows 10 and 11 has. It answers in the
// same form, but word by word; joined() puts neighbours together.
const WIN=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Globalization.Language,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
$all=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1}
$op=@($all|Where-Object{$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
$act=@($all|Where-Object{$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'})[0]
function Get-Now($o,$t){$k=$op.MakeGenericMethod($t).Invoke($null,@($o));$k.Wait();$k.Result}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'zh-Hans-CN'))
if($null -eq $engine){[Console]::Out.Write('LANGUAGE');exit 0}
function Read-Stream($s){
 $d=Get-Now ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
 $k=[Math]::Min(1.0,[Math]::Min(4000,[int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension)/[Math]::Max($d.PixelWidth,$d.PixelHeight))
 $f=New-Object Windows.Graphics.Imaging.BitmapTransform;$f.ScaledWidth=[uint32][Math]::Round($d.PixelWidth*$k);$f.ScaledHeight=[uint32][Math]::Round($d.PixelHeight*$k)
 $b=Get-Now ($d.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,$f,[Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,[Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
 $r=Get-Now ($engine.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult]);$w=[double]$b.PixelWidth;$h=[double]$b.PixelHeight
 $words=@(foreach($l in $r.Lines){foreach($x in $l.Words){$q=$x.BoundingRect;$a=$q.X/$w;$c=($q.X+$q.Width)/$w;$t=$q.Y/$h;$u=($q.Y+$q.Height)/$h;@{t=$x.Text;c=1;word=$true;q=@(@($a,$t),@($c,$t),@($c,$u),@($a,$u))}}})
 @{w=$w;h=$h;b=$words}
}
$file=Get-Now ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:WB_PATH)) ([Windows.Storage.StorageFile])
$out=@()
if($env:WB_WHAT -eq 'image'){$s=Get-Now ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream]);$out+=Read-Stream $s}
else{
 $doc=Get-Now ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
 foreach($n in $env:WB_MORE.Split(',')){
  $p=$doc.GetPage([uint32]([int]$n-1));$o=New-Object Windows.Data.Pdf.PdfPageRenderOptions;$k=2600/[Math]::Max($p.Size.Width,$p.Size.Height);$o.DestinationWidth=[uint32]($p.Size.Width*$k);$o.DestinationHeight=[uint32]($p.Size.Height*$k)
  $s=New-Object Windows.Storage.Streams.InMemoryRandomAccessStream;$act.Invoke($null,@($p.RenderToStreamAsync($s,$o))).Wait();$out+=Read-Stream $s;$p.Dispose()
 }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($out) -Depth 8 -Compress))`
const sh=(file,args,o)=>new Promise((ok,bad)=>execFile(file,args,{maxBuffer:96*1024*1024,windowsHide:true,...o},(e,out)=>e?bad(e):ok(String(out))))
export function runner(platform=process.platform){
 if(platform==='darwin')return {can:['image','pages','count','png','jpeg'],run:([what,path,more='',out=''],o)=>sh('/usr/bin/osascript',['-l','JavaScript','-e',MAC,what,path,String(more),out],o)}
 if(platform==='win32')return {can:['image','pages'],run:([what,path,more=''],o)=>sh(join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',Buffer.from(WIN,'utf16le').toString('base64')],{...o,env:{...process.env,WB_WHAT:what,WB_PATH:path,WB_MORE:String(more)}})}
 return {can:[],run:async()=>'[]'}
}
// ---------- places → rows and columns ----------
const CJK=/[\u3000-\u9fff\uff00-\uffef]/
const middle=l=>{const v=[...l].sort((a,b)=>a-b);return v[v.length>>1]??0}
// A photo is rarely straight, and taken from one side its lines run together. Both are found as the view in which most
// pieces lie on common lines: s is the tilt in the middle of the picture, k how fast the lines meet (0: never).
function viewOf(ps,w,h){
 const long=ps.filter(p=>p.len>p.h*5),turns=long.map(p=>p.turn),still=middle((long.length?long:ps).map(p=>Math.abs(p.turn)))<.4
 // A screenshot is never turned. Of a sheet that is off by a degree or two the reader says it were straight.
 if(ps.length<4||still&&h/w>1.7)return [0,0]
 const l=ps.length>400?ps.filter((_,i)=>i%Math.ceil(ps.length/400)===0):ps,bin=(middle(l.map(p=>p.h))||1)*.1,fall=wide=>Array.from({length:9},(_,i)=>Math.exp(-((i/wide)**2))),near=fall(3),sharp=fall(1.6)
 const pairs=(deg,n,near)=>{
  const s=Math.tan(deg*Math.PI/180),k=n*2/w,c=new Map();let v=0;for(const p of l){const y=Math.round((p.cy-s*p.cx)/(1-k*p.cx)/bin);c.set(y,(c.get(y)||0)+1)}
  for(const [y,a] of c){v+=a*(a-1)/2;for(let i=1;i<9;i++)v+=a*(c.get(y+i)||0)*near[i]}
  return v
 }
 // Long pieces know their own direction, though not exactly; the small slopes the reader rounds to none.
 const sure=long.filter(p=>Math.abs(p.turn)>1),off=(deg,n)=>{const s=Math.tan(deg*Math.PI/180),k=n*2/w;return sure.length?sure.reduce((a,p)=>a+Math.min(8,Math.abs(Math.atan((s-k*p.cy)/(1-k*p.cx))*180/Math.PI-p.turn)),0)/sure.length:Math.abs(deg)*.6}
 const worth=(d,n)=>pairs(d,n,near)*(1-off(d,n)*.03)*(1-Math.abs(n)*.06),exact=(d,n)=>pairs(d,n,sharp);let best=[0,0],top=worth(0,0)
 const seek=(worth,d0,dd,n0,dn,r,q)=>{for(let i=-r;i<=r;i++)for(let j=-q;j<=q;j++){const d=d0+i*dd,n=n0+j*dn;if(Math.abs(n)>.6)continue;const v=worth(d,n);if(v>top+1e-9){top=v;best=[d,n]}}}
 seek(worth,still||!long.length?0:middle(turns),.25,0,.025,still?14:long.length?28:40,still?6:24);if(best[0]||best[1])for(const f of [1,.4]){top=exact(...best);seek(exact,best[0],.0625*f,best[1],best[1]?.01*f:0,8,best[1]?8:0)}
 if(still&&pairs(...best,near)<pairs(0,0,near)+3+(best[1]?l.length*.2:0))return [0,0]
 return [Math.tan(best[0]*Math.PI/180),best[1]*2/w]
}
function rowsOf({w,h,b}){
 const ps=b.filter(x=>String(x.t||'').trim()).map(x=>{const q=x.q.map(([a,c])=>[a*w-w/2,c*h-h/2]),mid=f=>q.reduce((n,p)=>n+p[f],0)/4;return {t:x.t.trim(),c:x.c,word:x.word,cx:mid(0),cy:mid(1),turn:Math.atan2(q[1][1]-q[0][1],q[1][0]-q[0][0])*180/Math.PI,len:Math.hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]),h:Math.hypot(q[3][0]-q[0][0],q[3][1]-q[0][1])}})
 if(!ps.length)return []
 const [s,k]=viewOf(ps,w,h),cos=1/Math.hypot(1,s)
 for(const p of ps){const z=1-k*p.cx,g=cos/z;p.x=(p.cx+p.cy*s)*g+w/2;p.y=(p.cy-p.cx*s)*g+h/2;p.x0=p.x-p.len/z/2;p.x1=p.x+p.len/z/2;p.h/=z}
 ps.sort((p,q)=>p.y-q.y)
 const rows=[]
 for(const p of ps){
  const r=rows.findLast(r=>Math.abs(r.y-p.y)<Math.min(r.h,p.h)*.55)
  if(r){r.y=(r.y*r.p.length+p.y)/(r.p.length+1);r.h=Math.max(r.h,p.h);r.p.push(p)}else rows.push({y:p.y,h:p.h,p:[p]})
 }
 rows.sort((p,q)=>p.y-q.y);rows.photo=!!(s||k)
 for(const r of rows){r.p.sort((p,q)=>p.x0-q.x0);if(r.p.some(p=>p.word))r.p=joined(r.p)}
 return rows
}
function joined(l){
 const out=[]
 for(const p of l){const q=out.at(-1);if(q&&p.x0-q.x1<Math.max(p.h,q.h)*.9){q.t+=(CJK.test(q.t.at(-1))||CJK.test(p.t[0])?'':' ')+p.t;q.x1=p.x1;q.x=(q.x0+q.x1)/2;q.c=Math.min(q.c,p.c)}else out.push({...p})}
 return out
}
// Columns are the strips that next to no row crosses.
// Photographed from above or below, the columns run together as well: the view with the widest clear strips is taken.
function squared(rows){
 const y0=(rows[0].y+rows.at(-1).y)/2,half=(rows.at(-1).y-rows[0].y)/2||1,most=Math.max(...rows.map(r=>r.p.length)),full=rows.filter(r=>r.p.length>most*.5),mean=full.reduce((a,r)=>a+(r.p[0].x0+r.p.at(-1).x1)/2,0)/full.length
 const to=(r,s,l)=>{const v=(r.y-y0)/half,f=x=>mean+(x-mean-s*v)/(1-l*v);return {...r,p:r.p.map(p=>({...p,x0:f(p.x0),x1:f(p.x1),x:f(p.x)}))}}
 const span=full.reduce((a,r)=>Math.max(a,r.p.at(-1).x1-r.p[0].x0),0)||1;let best=null,top=-1
 for(let i=-10;i<=10;i++)for(let j=-10;j<=10;j++){const l=full.map(r=>to(r,i*.012*span,j*.03)),v=stripsOf(l).clear-Math.abs(i)*.0004-Math.abs(j)*.0004;if(v>top){top=v;best=[i*.012*span,j*.03]}}
 return rows.map(r=>to(r,...best))
}
function stripsOf(rows){
 const lo=Math.min(...rows.map(r=>r.p[0].x0)),hi=Math.max(...rows.map(r=>r.p.at(-1).x1)),n=500,step=(hi-lo)/n||1,over=new Array(n).fill(0),h=middle(rows.map(r=>r.h)),few=Math.floor(rows.length*.08)
 for(const r of rows){const hit=new Set();for(const p of r.p)for(let i=Math.max(0,Math.floor((p.x0-lo)/step));i<=Math.min(n-1,Math.floor((p.x1-lo)/step));i++)hit.add(i);for(const i of hit)over[i]++}
 return {lo,n,step,over,h,few,clear:over.reduce((a,v)=>a+(v<=few),0)/n}
}
function cutsOf(rows){
 const {lo,n,step,over,h,few}=stripsOf(rows),cuts=[]
 for(let i=0;i<n;i++)if(over[i]<=few){let k=i;while(k+1<n&&over[k+1]<=few)k++;if(i>0&&k<n-1&&(k-i+1)*step>h*.35)cuts.push(lo+(i+k+1)/2*step);i=k}
 return cuts
}
// A cell that is empty on the paper stays empty here.
function cellsOf(rows,cuts){
 const out=rows.map(r=>{const cells=Array.from({length:cuts.length+1},()=>[]);for(const p of r.p)cells[cuts.filter(c=>c<p.x).length].push(p.t);return cells.map(c=>c.join(' '))})
 // A heading in the middle of a wide column does not touch the short figures below it: two strips that no row fills both of are one.
 for(let k=0;k+1<out[0].length;)if(out.some(c=>c[k]&&c[k+1]))k++;else for(const c of out)c.splice(k,2,c[k]||c[k+1])
 return out
}
// 「客户：… 日期：…」 right above a table, or a remark below it, lies across its columns. The table is the part in which the
// columns are clearest; a line left out comes back when it fits them.
function tableIn(rows,photo){
 if(photo)rows=squared(rows)
 let best=null;const n=rows.length
 for(let a=0;a<=Math.min(5,n-3);a++)for(let b=n;b>=Math.max(a+3,n-3);b--){const cuts=cutsOf(rows.slice(a,b));if(!best||cuts.length>best.cuts.length)best={a,b,cuts}}
 const fits=r=>r.p.every(p=>!best.cuts.some(c=>c>p.x0&&c<p.x1));let {a,b}=best
 while(a>0&&fits(rows[a-1]))a--;while(b<n&&fits(rows[b]))b++
 return {a,b,cells:cellsOf(rows.slice(a,b),best.cuts)}
}
// → {text, tables:[rows], unsure:[pieces read with doubt], rows}
export function layout(seen){
 const rows=rowsOf(seen),out=[],tables=[],unsure=rows.flatMap(r=>r.p).filter(p=>p.c<.45).map(p=>p.t),line=r=>r.p.map(p=>p.t).join('  ')
 for(let i=0;i<rows.length;){
  // A table goes on over a line with one short piece in it: the name of a room, or the second line of a cell.
  let k=i,many=0,end=i;const short=r=>r.p[0].x1-r.p[0].x0<seen.w*.35
  while(k<rows.length&&(rows[k].p.length>1||many&&k-end<2&&short(rows[k]))){if(rows[k++].p.length>1){many++;end=k}}
  if(many>=3){
   const t=tableIn(rows.slice(i,end),rows.photo)
   if(t.cells[0].length>1){for(const r of rows.slice(i,i+t.a))out.push(line(r));out.push(...t.cells.map(c=>c.join(' | ')));if(t.cells[0].length>2)tables.push(t.cells);i+=t.b;continue}
  }
  for(k=Math.max(end,i+1);i<k;i++)out.push(line(rows[i]))
 }
 return {text:out.join('\n'),tables,unsure,rows}
}
// ---------- what sort of picture ----------
const SORTS=[[/发票/,/税额|税号|价税合计|纳税人/,'发票'],[/支付成功|付款成功|转账成功|交易成功|交易单号|转账凭证|电子回单|收款方|当前状态/,/[¥￥\d]/,'付款或转账的凭证'],[/送货单|出库单|发货单|提货单|销货清单/,/./,'送货单'],[/平面(?:布置)?图|立面图|剖面图|节点图|大样图|天花图|铺装图|1\s*[:：]\s*\d{2,3}(?!\d)/,/./,'图纸'],[/报价|价目|单价|价格表/,/\d/,'报价单或价目表'],[/合同|协议书/,/甲方|乙方|签订|双方/,'合同或协议'],[/收据|收款收据/,/\d/,'收据'],[/身份证|营业执照|统一社会信用代码/,/./,'证照']]
export function sortOf({w=0,h=0},{text,rows}){
 const n=text.replace(/\s/g,'').length,bits=rows.flatMap(r=>r.p),nums=bits.filter(p=>/^\d{3,5}$/.test(p.t)).length,tall=h/w>1.7&&h/w<2.5
 if(!n)return '现场照片或效果图'
 // First of all: people talk about prices, contracts and receipts in a chat.
 if(isChat(rows,w,h))return '聊天截图'
 for(const [a,b,name] of SORTS)if(a.test(text)&&b.test(text))return name
 if(nums>=4&&nums>bits.length*.3)return '图纸'
 if(tall&&n>20)return '手机截图'
 if(rows.filter(r=>r.p.length>2).length>3)return '表格或单据'
 return n>120?'文件或资料的照片':n<30?'照片或效果图，上面带几个字':'带文字的图片'
}
// ---------- chats ----------
const STAMP=/^(?:(?:\d{4}[年\/.-])?\d{1,2}[月\/.-]\d{1,2}日?|昨天|今天|前天|(?:星期|周)[一二三四五六日天])?\s*(?:凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*\d{1,2}[:：]\d{2}$/
// The other side's words all begin at one edge; a line right below another one with the same beginning belongs to its bubble.
// The top of the screen (clock, battery, name) says nothing about the sides.
function sided(rows,w){
 const l=rows.map(r=>({x0:r.p[0].x0,x1:r.p.at(-1).x1,y:r.y,h:r.h,t:r.p.map(p=>p.t).join('  ')})),mid=x=>Math.abs(x.x0-(w-x.x1))<w*.03&&x.x1-x.x0<w*.4
 let top=0;if(l[0]&&/^\S{0,2}\s*\d{1,2}[:：]\d{2}/.test(l[0].t)&&!mid(l[0]))top=1
 if(rows[top]?.p.some(p=>Math.abs(p.x-w/2)<w*.05&&p.x1-p.x0<w*.4)&&rows[top].p.length>1)top++
 const own=l.slice(top).filter(x=>!mid(x)).map(x=>x.x0).sort((a,b)=>a-b),edge=own.find((x,_,all)=>all.filter(y=>Math.abs(y-x)<w*.012).length>Math.max(1,all.length*.12))??own[0];let last=null
 return l.map((x,i)=>{const side=i<top||mid(x)?'':last?.side&&Math.abs(last.x0-x.x0)<w*(x.y-last.y<Math.min(x.h,last.h)*2?.03:.004)?last.side:Math.abs(x.x0-edge)<w*.012?'左':w-x.x1<w*.4?'右':'';return last={...x,side}})
}
function isChat(rows,w,h){
 const l=sided(rows,w),n=s=>l.filter(x=>x.side===s).length,few=rows.filter(r=>r.p.length>2).length<=Math.max(1,rows.length*.1)
 return few&&n('左')>0&&n('右')>0&&(l.some(x=>!x.side&&STAMP.test(x.t.trim()))||h/w>1.7&&/\d{1,2}[:：]\d{2}/.test(l[0].t)&&n('左')+n('右')>l.length*.6)
}
// ---------- the reader ----------
const READ='字是在这台电脑上认出来的，可能有错；画面本身（房间、款式、颜色）不在里面，能直接看到原图时以原图为准'
// 1、2、3、7 → 1-3、7
const spans=l=>l.reduce((a,n)=>{const p=a.at(-1);p&&n===p[1]+1?p[1]=n:a.push([n,n]);return a},[]).map(([a,b])=>a===b?a:b===a+1?a+'、'+b:a+'-'+b).join('、')
const kept=(m,k,v)=>{m.delete(k);m.set(k,v);if(m.size>80)m.delete(m.keys().next().value)}
export function createEyes({platform=process.platform,log=null,reader=runner(platform),browser=findBrowser}={}){
 const done=new Map(),busy=new Map(),half=new Map(),off=new AbortController(),can=what=>reader.can.includes(what);let line=Promise.resolve()
 void clearOld().catch(()=>{})
 // One at a time: the recogniser uses the whole machine anyway, and ten photos sent together must not start ten of them.
 const queue=f=>{const p=line.then(f);line=p.catch(()=>{});return p}
 // The bytes lie in a private folder for as long as the reader needs them.
 async function withFile(bytes,ext,f){const dir=await privateFolder('eyes');try{const path=join(dir,'in.'+ext);await writeFile(path,bytes,{mode:0o600});return await f(path,dir)}finally{await rm(dir,{recursive:true,force:true}).catch(()=>{})}}
 async function ask(args,ms){
  const raw=(await reader.run(args,{timeout:ms,signal:off.signal})).trim()
  if(raw==='LANGUAGE')throw Object.assign(Error('这台电脑的 Windows 还没有装中文识字。到「设置 → 时间和语言 → 语言」里给中文加上「光学字符识别」，再发一次就能读'),{plain:true})
  return JSON.parse(raw||'[]')
 }
 // The same bytes are read once, however many ask for them at the same time. What is not whole yet is asked for again.
 function once(kind,bytes,f,whole=()=>true){
  const key=kind+createHash('sha256').update(bytes).digest('hex');if(done.has(key))return Promise.resolve(done.get(key));if(busy.has(key))return busy.get(key)
  const p=f(key).then(v=>{if(whole(v))kept(done,key,v);return v}).finally(()=>busy.delete(key));busy.set(key,p);return p
 }
 const failed=(e,what)=>{log?.warn?.('brain-eyes',{what,msg:String(e?.message||'').slice(0,120)});return e.plain?e.message:'这次没有读出图上的字，再试一次，或者把要用的内容说一下'}
 const doubt=l=>(u=>u.length?'。看得不清楚的有：'+u.slice(0,12).join('、')+'，涉及钱和数量先跟老板核对':'')([...new Set(l)])
 const image=bytes=>once('i',bytes,()=>queue(()=>withFile(bytes,'img',async path=>{
  const [seen]=await ask(['image',path],150000),got=layout(seen),sort=sortOf(seen,got),size=seen.w+'×'+seen.h
  if(!got.text)return {kind:'image',text:'',note:'这张图（'+size+'）上没有读到字，像是'+sort+'。画面里是什么，这里看不出来，要用到就问老板一句'}
  return {kind:'image',text:sort==='聊天截图'?sides(got.rows,seen.w):got.text,...(got.tables.length?{sheets:got.tables.map((rows,i)=>({name:'图里的表'+(i?' '+(i+1):''),rows}))}:{}),note:'图片（'+size+'），像是'+sort+'。'+READ+doubt(got.unsure)}
 })))
 // Pages go through in small groups, so that a long scan does not depend on one long run. A group that fails goes through
 // page by page: one bad page must not cost the others. What was read stays, and the next try goes on from there.
 async function scans(bytes,pages){
  return once('p'+pages.join(),bytes,key=>withFile(bytes,'pdf',async path=>{
   const out=half.get(key)||new Map(),left=pages.filter(n=>!out.has(n)),read=async(part,ms)=>{const seen=await queue(()=>ask(['pages',path,part.join()],ms));part.forEach((n,k)=>seen[k]&&out.set(n,layout(seen[k])))};let last=null;kept(half,key,out)
   for(let i=0;i<left.length&&!off.signal.aborted;i+=6){
    const part=left.slice(i,i+6)
    try{await read(part,180000)}catch(e){if(e.plain)throw e;last=e;if(part.length>1)for(const n of part)if(!off.signal.aborted)await read([n],90000).catch(e=>{last=e})}
    if(!out.size)break
   }
   if(!out.size)throw last||Error('pages');if(last)failed(last,'pages');if(pages.every(n=>out.has(n)))half.delete(key);return out
  }),out=>pages.every(n=>out.has(n)))
 }
 const wants=d=>d?.kind==='image'?can('image')&&!d.text:!!d?.scans?.length&&can('pages')
 // d as office.mjs read it → the same with the words from the pictures put in.
 async function fill(d,bytes){
  if(d?.kind==='image'&&!can('image'))return {...d,note:'这台电脑上没有现成的识字功能，图片上的字读不了。把要用的内容说一下就行'}
  if(!wants(d))return d
  try{
   if(d.kind==='image')return {...d,...await image(bytes)}
   // Many protected papers may be looked at, only not copied from. One that asks for a password stays closed.
   if(d.scans[0]===0){const n=can('count')?Number(await queue(()=>withFile(bytes,'pdf',path=>ask(['count',path],30000)))):0;if(!n)return d;d={...d,locked:true,scans:Array.from({length:n},(_,i)=>i+1),texts:Array(n).fill('')}}
   const found=await scans(bytes,d.scans),texts=d.texts||[],unsure=[...found.values()].flatMap(v=>v.unsure),tables=[...found].flatMap(([n,v])=>v.tables.map((rows,i)=>({name:'第'+n+'页'+(i?'-'+(i+1):''),rows})))
   // Scanning apps print a line of their own on every page: words that were there already stay above what was read.
   for(const [n,v] of found)texts[n-1]=[/[^\s\ufffd]/.test(texts[n-1]||'')&&!v.text.includes(texts[n-1])?texts[n-1]:'',v.text].filter(Boolean).join('\n')
   const missed=d.scans.filter(n=>!found.has(n)),empty=d.scans.filter(n=>found.get(n)?.text===''),text=texts.length>1?texts.map((t,i)=>'【第 '+(i+1)+' 页】\n'+(t||(missed.includes(i+1)?'（这一页这次没有读出来）':'（这一页没有读到字）'))).join('\n\n'):texts[0]||''
   const {scans:_,texts:__,locked,...rest}=d
   if(!texts.some(Boolean)&&missed.length)throw Error('pages')
   if(!texts.some(Boolean))return {...rest,text:'',note:'这份 PDF 是图片，上面没有读到字，像是照片或效果图'}
   return {...rest,text,...(tables.length?{sheets:tables}:{}),note:(locked?'这份 PDF 加了保护，是照着画面读的':d.scans.length===texts.length?'这份 PDF 是扫描件':'第 '+spans(d.scans)+' 页是扫描的')+'，'+READ+(empty.length?'。第 '+spans(empty)+' 页没有读到字':'')+(missed.length?'。第 '+spans(missed)+' 页这次没有读出来，再试一次就从这几页接着读':'')+(d.note?.match(/(?:页数太多|内容太长)[^。；]*/g)||[]).map(x=>'。'+x).join('')+doubt(unsure)}
  }catch(e){return {...d,note:failed(e,d.kind)}}
 }
 // A picture that Word, PowerPoint and a browser all show the same: upright, not larger than needed, jpg, png or gif.
 async function fit(bytes,{max=2400}={}){
  const p=pictureInfo(bytes);if(p&&p.turn===1&&['jpg','png','gif'].includes(p.ext)&&bytes.length<2.5e6&&Math.max(p.w,p.h)<=4000)return {...p,bytes}
  return once('f'+max,bytes,async()=>{
   let out=null
   if(can('jpeg'))out=await queue(()=>withFile(bytes,p?.ext||'img',async(path,dir)=>{await reader.run(['jpeg',path,max,join(dir,'out.jpg')],{timeout:60000});return readFile(join(dir,'out.jpg'))})).catch(e=>(failed(e,'jpeg'),null))
   if(!out&&p&&browser())out=await redraw(bytes,p.mime,{max,browser:browser()}).catch(e=>(failed(e,'redraw'),null))
   const v=out&&pictureInfo(out);if(v?.w)return {...v,bytes:out}
   return p&&['jpg','png','gif'].includes(p.ext)?{...p,bytes}:null
  })
 }
 const toJPEG=async bytes=>can('jpeg')?queue(()=>withFile(bytes,'img',async(path,dir)=>{await reader.run(['jpeg',path,6000,join(dir,'out.jpg')],{timeout:60000});return readFile(join(dir,'out.jpg'))})):null
 // PDF pages as pictures, for looking at one's own work.
 const pictures=(pdf,pages)=>can('png')?queue(()=>withFile(pdf,'pdf',async(path,dir)=>{await reader.run(['png',path,pages.join(),dir],{timeout:120000});const out=[];for(const f of (await readdir(dir)).filter(f=>/^\d+\.png$/.test(f)).sort((a,b)=>parseInt(a)-parseInt(b)))out.push({page:parseInt(f),bytes:await readFile(join(dir,f))});return out})):Promise.resolve([])
 return {can,wants,fill,fit,toJPEG,pictures,idle:()=>line,close:()=>off.abort()}
}
// How the tools read a file. With a name and its bytes alone this is the plain reader; with {file|blob|doc} the words on
// pictures and scans come along, the bytes are fetched when they were not given, and what was found is kept with the file.
export const withEyes=({eyes,read,load,keep})=>async(name,bytes,o)=>{
 if(!o)return read(name,bytes)
 const b=bytes||await load(o);if(!b)throw Error('「'+String(name).slice(0,60)+'」的原件找不到了，可能已经删掉或者改过，请重新发一次')
 const plain=await read(name,b),d=await eyes.fill(plain,b);if(o.file&&d!==plain)keep?.(o,d);return d
}
const sides=(rows,w)=>sided(rows,w).map(x=>(x.side?'（'+x.side+'）':'')+x.t).join('\n')
// ---------- type, size and which way up, from the first bytes ----------
export function pictureInfo(b){
 const mime=b?.length>24?sniffImage(b):'',u=(o,n,le)=>b['readUInt'+n*8+(le?'LE':'BE')](o)
 try{
  if(mime==='image/png')return {mime,ext:'png',w:u(16,4),h:u(20,4),turn:1}
  if(mime==='image/gif')return {mime,ext:'gif',w:b.readUInt16LE(6),h:b.readUInt16LE(8),turn:1}
  if(mime==='image/webp'){
   const k=b.toString('latin1',12,16),s=k==='VP8X'?[1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)]:k==='VP8L'?(v=>[1+(v&0x3fff),1+(v>>>14&0x3fff)])(b.readUInt32LE(21)):[b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff]
   return {mime,ext:'webp',w:s[0],h:s[1],turn:1}
  }
  if(mime==='image/jpeg'){
   let turn=1
   for(let i=2;i+9<b.length;){
    if(b[i]!==0xff){i++;continue}
    const m=b[i+1];if(m===0xff){i++;continue}if(m===1||m>=0xd0&&m<=0xd8){i+=2;continue}
    const n=b.readUInt16BE(i+2)
    if(m>=0xc0&&m<=0xcf&&![0xc4,0xc8,0xcc].includes(m)){const h=b.readUInt16BE(i+5),w=b.readUInt16BE(i+7);return {mime,ext:'jpg',w:turn>4?h:w,h:turn>4?w:h,turn}}
    if(m===0xe1&&b.toString('latin1',i+4,i+8)==='Exif'){const t=i+10,le=b[t]===0x49,d=t+b['readUInt32'+(le?'LE':'BE')](t+4),r=o=>b['readUInt16'+(le?'LE':'BE')](o);for(let k=0,c=r(d);k<c;k++)if(r(d+2+k*12)===0x0112)turn=r(d+2+k*12+8)||1}
    i+=2+n
   }
  }
 }catch{}
 return null
}
// ---------- which picture is meant ----------
const list=v=>Array.isArray(v)?v:[]
const key=t=>String(t??'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu,'')
export const PICTURE=/\.(?:png|jpe?g|webp|gif|heic|heif)$/i
const isBlob=v=>/^blob_[A-Za-z0-9_-]+$/.test(String(v||''))
// Every picture the workbench keeps: project covers, the library, and what came back with a job.
export function picturesOf(s){
 const project=id=>list(s?.projects).find(p=>p.id===id)?.name||'',out=[]
 for(const p of list(s?.projects))if(isBlob(p.cover))out.push({ref:'project:'+p.id,name:p.name+' 封面',project:p.name,blob:p.cover})
 for(const a of list(s?.assets)){const blob=PICTURE.test(a.filename||'')&&isBlob(a.file)?a.file:isBlob(a.preview)?a.preview:'';if(blob)out.push({ref:'asset:'+a.id,name:a.title||a.filename,file:a.filename||'',project:project(a.project),blob,...(a.rights==='禁止复用'?{closed:true}:{})})}
 for(const w of list(s?.dispatch?.work))for(const [i,f] of [w.submission,...list(w.history).map(h=>h?.submission)].flatMap(x=>Dispatch.files(x)).filter(f=>isBlob(f.id)&&PICTURE.test(f.name||'')).entries())out.push({ref:'work:'+w.id+'/'+(i+1),name:f.name,project:project(w.project)||w.title||'',blob:f.id})
 return out
}
// raw: a number, a file name or a title, as the model wrote it. → {ref, name} with a ref that can be looked up later
// without guessing, or {why} in words that help to write the right one.
export function findPicture(raw,{files=[],state}={}){
 const t=String(raw??'').trim().replace(/^<|>$/g,''),bare=t.replace(/^file:/,''),k=key(bare);if(!t)return {why:'没有写是哪张图片'}
 const sent=files.filter(f=>f.kind==='image'),mine=picturesOf(state)
 let f=sent.find(f=>f.id===bare)||sent.findLast(f=>f.name===bare)||(l=>l.length===1?l[0]:null)(sent.filter(f=>k.length>1&&key(f.name).includes(k)))
 if(f)return {ref:'file:'+f.id,name:f.name}
 // 「现场照片.zip/客厅.jpg」
 for(let i=bare.indexOf('/');i>0;i=bare.indexOf('/',i+1)){const z=files.find(f=>f.kind==='archive'&&(f.id===bare.slice(0,i)||key(f.name)===key(bare.slice(0,i))));if(z&&PICTURE.test(bare))return {ref:'file:'+z.id+'/'+bare.slice(i+1),name:bare.slice(i+1).split('/').at(-1)}}
 const hit=mine.find(p=>p.ref===t||p.ref===t+'/1')||(l=>l.length===1||new Set(l.map(p=>p.blob)).size===1?l[0]:null)(mine.filter(p=>k.length>1&&(key(p.name)===k||key(p.file)===k)))||(l=>l.length===1?l[0]:null)(mine.filter(p=>k.length>1&&key(p.project+p.name).includes(k)))
 if(hit?.closed)return {why:'「'+hit.name+'」标了禁止复用，不能放进文件里'}
 if(hit)return {ref:'blob:'+hit.blob,name:hit.name}
 const near=[...sent.slice(-10).map(f=>f.name+'（'+f.id+'）'),...mine.filter(p=>!p.closed).slice(0,14).map(p=>p.name+'（'+p.ref+'）')]
 return {why:'没有找到图片「'+t.slice(0,60)+'」'+(near.length?'，能用的有：'+near.join('、'):'，这个对话里还没有发过图片，资料里也没有。请老板把图片发过来，或者先不放图')}
}
