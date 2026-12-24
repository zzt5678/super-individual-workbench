// 长期记忆 (state.memory): the boss's standing rules and preferences that every AI is given as background.
// Listed, added, edited, weighted and removed here; the entrance sits on the 技能库 page (MemoryUI.entry()).
// Writes go through the normal memory-* commands, so they can be undone like any other step.
const MemoryUI=(()=>{
 const sourceNames={boss:'你自己记的',chat:'聊天记录',doc:'往年资料',ai:'内置 AI',agent:'外部助手',rule:'规则提醒',inbox:'待确认'}
 const weights=[[1,'参考'],[2,'重要'],[3,'必须遵守']]
 let query=''
 const all=()=>(typeof s!=='undefined'&&s?.memory)||[]
 const find=id=>all().find(m=>m.id===id)
 const sourceLabel=m=>{const k=m?.source?.kind||'boss',n=m?.source?.name||'';return (sourceNames[k]||'其他')+(n&&n!==sourceNames[k]?' · '+n:'')}
 const pendingCount=()=>((typeof s!=='undefined'&&s?.inbox)||[]).filter(x=>x.status==='open'&&x.kind==='memory').length
 function visible(){
  const q=query.trim()
  const list=all().slice().sort((a,b)=>(b.weight||1)-(a.weight||1)||String(b.at||'').localeCompare(String(a.at||'')))
  return q?list.filter(m=>(m.text+' '+(m.tags||[]).join(' ')).includes(q)):list
 }
 function row(m){
  const w=m.weight||1
  return '<article class="memItem" data-key="mem'+h(m.id)+'"><p>'+h(m.text)+'</p>'+
  '<div class="memMeta">'+(m.tags?.length?m.tags.map(t=>'<span class="tag outline">'+h(t)+'</span>').join(''):'')+'<small>'+h(sourceLabel(m)+(m.at?' · '+String(m.at).slice(0,10):'')+(m.edited?' · 改过':''))+'</small></div>'+
  '<div class="memActions"><div class="scopePick" role="group" aria-label="重要程度">'+weights.map(([v,l])=>'<button type="button" data-act="'+h('oMemW:'+m.id+':'+v)+'" aria-pressed="'+(w===v)+'">'+h(l)+'</button>').join('')+'</div>'+
  b('改一下','oMemEdit:'+m.id,'link','pencil')+b('删除','oMemDel:'+m.id,'link','trash-2')+'</div></article>'
 }
 function rows(){
  const list=visible()
  if(!all().length)return '<div class="empty">'+ic('notebook-pen')+'<b>还没有长期记忆</b><p>比如「报价单一律发 PDF」「周五下午不约现场」。记下后，内置 AI 起草和你自己的 AI 都会参考。</p></div>'
  return list.length?list.map(row).join(''):hint('没有找到含「'+query.trim()+'」的记忆。')
 }
 function render(){
  const n=pendingCount()
  return '<div class="memPage">'+hint('AI 每次会挑出和这件事相关的几条带上；「重要」和「必须遵守」的在字数放得下时总会带上。内置 AI 和经「连接我的 AI」接入的你自己的 AI 都能读到，复制给 AI 的内容里也会带上。')+
  '<div class="memTop">'+(all().length>5?'<div class="crewSearch">'+ic('search')+'<input id="memFind" type="search" aria-label="找记忆" placeholder="找一条记忆" value="'+h(query)+'"></div>':'<span></span>')+b('记住一件事','oMemAdd','mainBtn','plus')+'</div>'+
  (n?'<div class="entryRoute">'+ic('bell')+'<span>待确认里还有 '+n+' 条记忆候选，你点头后才会记下。</span>'+b('去看看','oInbox','link','arrow-right')+'</div>':'')+
  '<div id="memRows">'+rows()+'</div></div>'
 }
 function open(){openBox('长期记忆 · '+all().length+' 条',render(),'','',true)}
 function form(id='',text=''){
  const m=id?find(id):null
  if(id)ensure(m,'这条记忆已经不在了')
  openBox(m?'改一下这条记忆':'记住一件事',area('要记住的事','text',m?m.text:String(text||'').slice(0,500),500)+
   field('标签（选填，逗号隔开）','tags',(m?.tags||[]).join('，'),'text',120,false)+
   select('重要程度','weight',weights.map(([v,l])=>[String(v),l]),String(m?.weight||1))+
   hint('写成一句能照着做的话，比如「给客户的报价单一律发 PDF，增项单独列」。'),'oMemSave:'+(id||''),'保存')
  $('form').elements.text.focus({preventScroll:true})
 }
 const tagsOf=v=>[...new Set(String(v||'').split(/[,，、\s]+/).map(t=>t.trim()).filter(Boolean))].slice(0,8)
 async function act(kind,a,z){
  switch(kind){
   case 'oMem':query='';return open()
   case 'oMemAdd':return form()
   case 'oMemEdit':return form(a)
   case 'oMemW':{const m=find(a);ensure(m,'这条记忆已经不在了');const w=Number(z);if((m.weight||1)===w)return open();await save({type:'memory-edit',id:a,weight:w});return open()}
   case 'oMemDel':{
    ensure(find(a),'这条记忆已经不在了')
    await save({type:'memory-remove',id:a})
    const key=s.changes[0].id
    open()
    if(typeof noticeAction==='function')noticeAction('已删除这条记忆','撤回',async()=>{await save({type:'undo',key});open()})
    return
   }
  }
  throw Error('请刷新后再试')
 }
 async function submit(id,v){
  const text=String(v.text||'').trim();ensure(text,'写下要记住的事')
  const payload={text,tags:tagsOf(v.tags),weight:[1,2,3].includes(Number(v.weight))?Number(v.weight):1}
  await save(id?{type:'memory-edit',id,...payload}:{type:'memory-add',...payload})
  // Opened from 记住这一点: saving closes the layers; stay where the boss was instead of landing in the memory list.
  const back=!id&&cameFrom
  cameFrom=false
  if(back){if(typeof noticeAction==='function')noticeAction('已记住这一条','看长期记忆',()=>open());return}
  open()
 }
 // 记住这一点 next to any AI result: opens the add form with the text filled in, pushed on top of the answer (sheet stack),
 // so the back arrow returns to the answer without saving.
 let cameFrom=false
 function remember(text){
  cameFrom=typeof sheetShown==='function'&&sheetShown()&&typeof sheet!=='undefined'&&!!sheet.cur
  if(cameFrom)sheet.pushNext=true
  form('',text)
 }
 const entry=()=>b('长期记忆'+(all().length?' · '+all().length:''),'oMem','subAction','notebook-pen')
 if(typeof document!=='undefined')document.addEventListener('input',e=>{
  if(e.target?.id!=='memFind'||!$('memRows'))return
  query=e.target.value;$('memRows').innerHTML=rows();if(typeof hydrate==='function')hydrate($('memRows'))
 })
 return {open,form,act,submit,remember,entry,sourceLabel,render}
})()
