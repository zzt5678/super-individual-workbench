// An offline reply form containing only opaque task IDs. No links, accounts, or project data.
function responseSheet(jobId,runId){
 const name=designs()?'设计复盘回条':'复盘回条'
 if(![jobId,runId].every(k=>/^[a-zA-Z0-9_-]{1,120}$/.test(k)))throw Error('记录编号无效')
 const start='<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'"><title>'+name+'</title><style>'+studioFieldCSS+replyPageCSS+'</style></head><body><main class="ticketRoot">'
 const fields=[['problem','问题或目标（选填）','当时要解决什么问题？',800],['fix','你保留、修改或删除了什么，为什么？','写下这次最有价值的一处调整。',900],['result','最终结果（选填）','没验证的地方可以先留空。',1200],['edge','哪些情况不应套用（选填）','填写限制条件或反例。',350],['locator','依据位置或交付件编号（选填）','例如，验收单编号或文件名',300]]
 const area=([k,label,placeholder,max])=>'<label>'+label+'<textarea placeholder="'+placeholder+'" '+(k==='fix'?'required ':'')+'name="'+k+'" maxlength="'+max+'"></textarea></label>'
 const body='<div class="ticketBrand"><b>'+ticketMark+name+'</b><span>任务 '+runId.slice(-7)+'</span></div><section class="ticketCard"><h1>这次，哪些地方值得保留？</h1><p id="brief">先写下改动和原因。有实际结果时，再补充依据。请勿填写客户姓名、地址或底价。</p></section><form class="ticketContent" id="replyForm">'+
 '<label>这次帮助多大<select name="rating"><option>有效</option><option selected>要修改</option><option>无增益</option><option>有害</option><option>未采用</option></select></label>'+
 '<label>方法采用程度<select name="adherence"><option>未核对</option><option>按方法执行</option><option>部分采用</option><option>未采用</option></select></label>'+
 area(fields[1])+'<details><summary>补充问题、结果和依据（选填）</summary>'+area(fields[0])+
 '<label>实际结果依据<select name="outcome"><option>待验证</option>'+proofs().map(([v,t])=>'<option value="'+v+'">'+t+'</option>').join('')+'</select></label>'+
 fields.slice(2).map(area).join('')+'</details><button class="replySubmit" type="submit">下载反馈文件</button><p class="ticketNote" id="fileStatus" role="status">此页离线使用，下载后将回条发给负责人核实。</p></form></main>'
 const code='const setupFields='+setupFields.toString()+';const target=document.querySelector("form");setupFields(target);target.onsubmit=(e)=>{e.preventDefault();const data={format:"studio.reply/1",job:"'+jobId+'",run:"'+runId+'",...Object.fromEntries(new FormData(e.target))};const a=document.createElement("a");a.download="反馈-'+runId.slice(-7)+'.json";a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));a.click();document.getElementById("fileStatus").textContent="回条已准备好，请将下载的文件发给负责人。";setTimeout(()=>URL.revokeObjectURL(a.href),4000)}'
 return start+body+'<scr'+'ipt>'+code+'</scr'+'ipt></body></html>'
}
async function readReply(file,j,r){
 ensure(file?.size>0&&file.size<32000,'请选用本次回条导出的文件')
 let reply;try{reply=JSON.parse(await file.text())}catch{throw Error('无法识别回条文件')}
 ensure(reply&&reply.format==='studio.reply/1'&&reply.job===j.id&&reply.run===r.id,'回条不属于这次运行，请核对编号')
 const allowed={rating:['有效','要修改','无增益','有害','未采用'],adherence:['未核对','按方法执行','部分采用','未采用'],outcome:['待验证','主案复核','客户确认','现场核验','返工记录']}
 for(const [k,options]of Object.entries(allowed))ensure(options.includes(reply[k]),'请核对回条选项')
 for(const [k,n]of Object.entries({problem:800,fix:900,result:1200,edge:350,locator:300}))ensure(typeof reply[k]==='string'&&reply[k].length<=n,'回条缺失字段或过长')
 ensure(reply.fix.trim(),'反馈缺少实际调整')
 const quick=!reply.result&&!reply.edge&&!reply.locator&&!reply.problem&&reply.outcome==='待验证'
 if(quick)quickCase(j.id,r.id)
 else caseForm(j.project,null,j,r)
 const form=$('form')
 for(const key of ['rating','adherence','outcome','problem','fix','result','edge','locator']){
  const input=form.elements[key]
  if(input&&reply[key])input.value=reply[key]
 }
 notice('已预填回条，请选择实际反馈人，核对后再保存。')
}
