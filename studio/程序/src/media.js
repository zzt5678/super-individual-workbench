const imageType=name=>({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'})[(name||'').split('.').pop().toLowerCase()]||''
// One object URL per file, fetched once and only when the picture scrolls into view.
const imageURLs=new Map(),imageLoads=new Map()
function clearURLs(){for(const url of imageURLs.values())URL.revokeObjectURL(url);imageURLs.clear();imageLoads.clear()}
const actualPhoto=(f,mime,alt)=>'<span class="photo"><img class="actual" decoding="async" data-file="'+h(f)+'" data-type="'+h(mime)+'" alt="'+h(alt)+'"></span>'
const tileIcons={pdf:'file-text',doc:'file-text',txt:'file-text',dwg:'scan-line',dxf:'scan-line',xls:'layout-grid',ppt:'panels-top-left',img:'file-image',model:'box',zip:'archive',other:'file-box'}
// Real records without a picture show what the file is, never a stand-in photograph.
function fileTile(r,cls=''){
 const kind=r.file||r.filename||r.path?fileKind(r.filename||r.file||r.path):/笔记|做法|经验/.test(r.kind||'')?'txt':'other'
 return '<div class="fileTile '+cls+'" data-type="'+kind+'" data-label="'+h(fileKindLabels[kind])+'">'+ic(tileIcons[kind])+'</div>'
}
function projectPhoto(a){return a.cover?actualPhoto(a.cover,a.coverType,a.name):photo(a.art)}
function swatches(r){
 return '<span class="swatches">'+r.colors.map(c=>'<span style="background:'+h(c)+'" title="'+h(c)+'"></span>').join('')+'</span>'
}
function thumb(r){
 if(r.file==='table.obj'||r.file==='dining.dxf')return '<span class="photo"><canvas width="720" height="440" role="img" aria-label="'+h(r.title)+' · 文件预览" data-geometry="'+r.file+'"></canvas></span>'
 if(r.preview)return actualPhoto(r.preview,r.previewType,'配套预览图')
 if(r.file&&imageType(r.filename))return actualPhoto(r.file,imageType(r.filename),'原图')
 if(space!=='demo')return r.colors?.length?'<span class="styleThumb">'+fileTile(r)+swatches(r)+'</span>':fileTile(r)
 if(r.colors?.length)return '<span class="styleThumb">'+photo(r.art)+swatches(r)+'</span>'
 return photo(r.art)
}
function caption(r){
 if(sampleFiles[r.file])return '按样例文件几何绘制 · '+r.file
 if(r.preview)return '人工附加预览图 · 请核对与原件的版本'
 if(r.file&&imageType(r.filename))return '原图预览'
 if(space!=='demo')return r.file||r.path?'没有预览图 · 打开原件查看':'文字资料 · 没有附件'
 return r.colors?.length?'风格示意 · 手工记录配色，色样以实物为准':'场景示意 · 非文件缩略图'
}
function paint(canvas,angle=.62){
 const ctx=canvas.getContext('2d'),text=sampleFiles[canvas.dataset.geometry]
 ctx.fillStyle='#efebe2';ctx.fillRect(0,0,720,440)
 if(canvas.dataset.geometry==='dining.dxf'){
  const a=text.split('\r\n')
  ctx.save();ctx.fillStyle='#faf8f3';ctx.fillRect(0,0,720,440)
  const mark=(x1,y1,x2,y2,weight=1,ink='#b6ad9e')=>{ctx.lineWidth=weight;ctx.strokeStyle=ink;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()}
  for(let x=0;x<720;x+=18.4)mark(x,0,x,440,.6,'#eae4d9')
  for(let y=0;y<440;y+=18.4)mark(0,y,720,y,.6,'#eae4d9')
  ctx.fillStyle='#e9d9c4';ctx.fillRect(176,137.2,368,165.6)
  ctx.fillStyle='#ece8de'
  for(const x of [-660,0,660])for(const y of [-990,500]){
   const X=360+.184*(x-245),Y=220-.184*(y+490)
   ctx.fillRect(X,Y,90.16,90.16)
   mark(X+6,y>0?Y+8:Y+82,X+84,y>0?Y+8:Y+82,3,'#a9a392')
  }
  ctx.fillStyle='#6c533d';ctx.textAlign='center';ctx.font='500 20px system-ui';ctx.fillText('六人餐桌',360,216)
  ctx.font='16px system-ui';ctx.fillText('2 000 × 900 mm',360,243)
  for(const x of [176,544]){mark(x,130,x,18);mark(x-5,29,x+5,19,2,'#8d826e')}
  mark(170,24,320,24);mark(400,24,550,24)
  ctx.font='18px system-ui';ctx.fillText('2 000',360,29)
  for(const y of [137.2,302.8]){mark(550,y,620,y);mark(606,y+5,616,y-5,2,'#8d826e')}
  mark(611,130,611,198);mark(611,242,611,310);ctx.fillText('900',611,226)
  ctx.restore()
  for(let i=0;i<a.length-13;i++)if(a[i]==='LINE'){
   ctx.strokeStyle=a[i+2]==='TABLE'?'#80472d':'#4d4b41';ctx.lineWidth=a[i+2]==='TABLE'?4:2
   ctx.beginPath();ctx.moveTo(360+Number(a[i+4])*.184,220-Number(a[i+6])*.184)
   ctx.lineTo(360+Number(a[i+10])*.184,220-Number(a[i+12])*.184);ctx.stroke()
  }
  return
 }
 const verts=[],faces=[];let group=''
 for(const line of text.split('\n')){
  const [kind,...numbers]=line.split(' '),ns=numbers.map(Number)
  if(kind==='o')group=numbers[0]
  if(kind==='v'){
   const [x,y,z]=ns,U=x*Math.cos(angle)-y*Math.sin(angle),V=x*Math.sin(angle)+y*Math.cos(angle),Z=z-.375
   verts.push([360+U*235,220-(V*.52+Z*.854)*235,V*.854-Z*.52])
  }
  if(kind==='f'){const f=ns.map(k=>verts[k-1]);f.top=group==='Top';faces.push(f)}
 }
 const dep=f=>f.reduce((t,v)=>t+v[2],0)/f.length
 for(const f of faces.sort((a,b)=>Number(a.top)-Number(b.top)||dep(b)-dep(a))){
  const [a,b,c]=f,normal=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])
  if(normal>=0)continue
  ctx.beginPath();for(const [x,y] of f)ctx.lineTo(x,y);ctx.closePath()
  ctx.fillStyle=f.length>4?'#b58459':Math.abs(b[0]-a[0])>Math.abs(b[1]-a[1])*2?'#875d41':'#67462f'
  ctx.fill();ctx.strokeStyle='#513c2b';ctx.lineWidth=1;ctx.stroke()
 }
}
function showImage(el,url){
 if(el.getAttribute('src')===url){if(el.complete)el.classList.add('loaded');return}
 el.onload=()=>el.classList.add('loaded')
 el.onerror=()=>{el.alt='预览不可用，请检查原件';el.classList.add('loaded')}
 el.src=url
 if(el.complete&&el.naturalWidth)el.classList.add('loaded')
}
function loadImage(el){
 const key=el.dataset.file,snapshot=space
 if(imageURLs.has(key))return showImage(el,imageURLs.get(key))
 let job=imageLoads.get(key)
 if(!job){
  job=fileRead(key).then(blob=>{
   if(!blob)throw Error('missing')
   if(space!==snapshot)throw Error('space')
   if(!imageURLs.has(key))imageURLs.set(key,URL.createObjectURL(new Blob([blob],{type:el.dataset.type})))
   return imageURLs.get(key)
  })
  imageLoads.set(key,job)
  job.catch(()=>imageLoads.delete(key))
 }
 job.then(url=>{if(el.isConnected&&el.dataset.file===key)showImage(el,url)}).catch(()=>{if(el.isConnected){el.alt='预览读取失败';el.classList.add('loaded')}})
}
const imageWatch=typeof IntersectionObserver==='function'?new IntersectionObserver(rows=>{for(const r of rows)if(r.isIntersecting){imageWatch.unobserve(r.target);loadImage(r.target)}},{rootMargin:'240px'}):null
function hydrate(scope){
 scope.querySelectorAll('canvas[data-geometry]').forEach(el=>paint(el))
 for(const el of scope.querySelectorAll('img[data-file]')){
  const key=el.dataset.file,url=imageURLs.get(key)
  if(url){showImage(el,url);continue}
  if(imageWatch&&!el.closest('dialog'))imageWatch.observe(el);else loadImage(el)
 }
}
function recommendations(id){
 const picks=suggestions(s,id)
 if(!picks.length)return ''
 return bar(designs()?'可借鉴的旧案':'以前的资料，可以参考',b('打开'+deskTerms().library,'pick:'+id,'link','arrow-right'))+hint(designs()?ended('按风格、空间与设计说明匹配。只列已交付案例中允许内部复用的最新版本。'):'按说明里的字匹配。只列'+deskSay(ended('已交付的项目'))+'里允许公司内部复用的最新版本。')+
 picks.map(({asset:r,why})=>'<button class="rec" data-act="asset:'+r.id+'">'+thumb(r)+'<span><b>'+h(r.title)+'</b><small>'+h(p(r.project).name)+' · '+h(why)+'</small></span>'+ic('chevron-right')+'</button>').join('')
}
async function attachPicture(file){
 const mime=imageType(file.name)
 ensure(mime&&file.size<=8*1024*1024,'预览图只支持 8 MB 以内的 JPG、PNG、WebP')
 const img=new Image(),url=URL.createObjectURL(file)
 try{img.src=url;await img.decode();ensure(img.naturalWidth*img.naturalHeight<=30000000,'预览图像素过高，请缩小后再附图')}finally{URL.revokeObjectURL(url)}
 return [await storeFile(file),mime]
}
const pictureField=text=>'<label>'+text+'（选填，8 MB 以内）<input type="file" name="picture" accept=".png,.jpg,.jpeg,.webp"></label>'
async function exportPackage(id){
 const job=byId(s.jobs,id),files=[],list=[],current=space
 Practice.canRun(s,job.packet,job.packet.skill?.model||'',d)
 let size=0
 for(const r of job.packet.sources){
  ensure(current===space,'空间已切换')
  const a=byId(s.assets,r.id)
  ensure(a.rights==='内部复用'&&a.ver===r.version,'引用版本或授权有变化，请重新核实')
  const label=a.filename||a.file||'',suffix=label.includes('.')?label.split('.').at(-1).toLowerCase():''
  let name='',reason=''
  if(a.file&&/^(obj|dxf|blend|glb|dwg|pdf|jpg|jpeg|png|webp|fbx|skp|3dm|txt|tif|zip)$/.test(suffix)){
   const blob=sampleFiles[a.file]?new Blob([sampleFiles[a.file]]):await fileRead(a.file)
   if(blob){
    size+=blob.size;ensure(size<=200*1024*1024,'总附件超过 200 MB，请从资料页分件下载')
    name='resource-'+(list.length+1)+'.'+suffix
    files.push([name,new Uint8Array(await blob.arrayBuffer())])
   }else reason='未找到原件'
  }else reason=a.path?'仅登记路径，需自行核对原件':'只有文字说明，或格式不支持'
  list.push({id:r.id,title:r.title,version:r.version,filename:name,missing:reason})
 }
 ensure(current===space,'空间已切换')
 const manifest={...job.packet,files:list}
 files.push(['brief.json',JSON.stringify(manifest,null,2)],['brief.txt',instructions(job.packet)+'\n\n附件清单\n'+list.map(r=>r.title+'　'+(r.filename||r.missing)).join('\n')])
 download((designs()?'内部设计任务-':'内部任务-')+id+'.zip',archive(files))
 closeDialog();notice('已准备本地任务包，含 '+(files.length-2)+' 份原件')
}
