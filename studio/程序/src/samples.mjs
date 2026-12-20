// Original simple study geometry. Meters, Z up. R12 DXF drawing uses millimeters.
function table(){
 let result=['# Table study / 2.0 x 0.9 x 0.75 m / Z up / illustrative only'],n=0
 function prism(name,cx,sx,sy,z0,z1,b){
  const x=sx/2,y=sy/2
  const pts=[[-x+b,-y],[x-b,-y],[x,-y+b],[x,y-b],[x-b,y],[-x+b,y],[-x,y-b],[-x,-y+b]]
  result.push('o '+name)
  for(const z of [z0,z1])for(const [i,j] of pts)result.push('v '+(i+cx).toFixed(4)+' '+j.toFixed(4)+' '+z)
  const base=pts.map((_,i)=>n+i+1)
  result.push('f '+[...base].reverse().join(' '),'f '+base.map(i=>i+8).join(' '))
  for(let i=0;i<8;i++){let a=base[i],b=base[(i+1)%8];result.push('f '+[a,b,b+8,a+8].join(' '))}
  n+=16
 }
 prism('Top',0,2,.9,.692,.75,.035)
 for(let i of [-1,1])prism(i<0?'LegA':'LegB',i*.63,.12,.62,0,.692,.018)
 return result.join('\n')+'\n'
}
function dxf(){
 const out=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1009',0,'ENDSEC',0,'SECTION',2,'ENTITIES']
 const rect=(layer,x,y,w,h)=>{const pts=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];pts.forEach(([x,y],i)=>out.push(0,'LINE',8,layer,10,x,20,y,30,0,11,pts[(i+1)%4][0],21,pts[(i+1)%4][1],31,0))}
 rect('TABLE',-1000,-450,2000,900)
 for(const x of [-660,0,660])for(const y of [-990,500])rect('CHAIRS',x-245,y,490,490)
 out.push(0,'ENDSEC',0,'EOF')
 return out.join('\r\n')+'\r\n'
}
export const samples={'table.obj':table(),'dining.dxf':dxf()}
