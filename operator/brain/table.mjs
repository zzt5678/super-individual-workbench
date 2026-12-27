// Text tables that line up in a terminal: a Chinese character is two columns wide.
export const width=s=>{let n=0;for(const c of String(s))n+=/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(c)?2:1;return n}
const pad=(s,n,right)=>{const gap=' '.repeat(Math.max(0,n-width(s)));return right?gap+s:s+gap}
// columns: [[title, row => value, alignRight?]]
export function table(rows,columns){
 const cells=[columns.map(c=>c[0]),...rows.map(r=>columns.map(c=>String(c[1](r)??'')))]
 const wide=columns.map((_,i)=>Math.max(...cells.map(r=>width(r[i]))))
 return cells.map(r=>r.map((v,i)=>pad(v,wide[i],columns[i][2])).join('  ').trimEnd()).join('\n')
}
export const thousands=n=>Number(n||0).toLocaleString('en-US')
