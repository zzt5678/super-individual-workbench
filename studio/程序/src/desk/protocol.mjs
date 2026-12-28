// What travels between a workbench and the operator's relay: a signed envelope around one request. A request is the
// assistant's own conversation, as the model vendor's chat interface defines it (messages with roles, function tools,
// earlier reasoning exactly as it came), or `facts`, which asks what the model behind the relay can do and costs nothing.
// Everything about the work itself is put together here on the boss's computer; the relay checks who asks and passes on
// (operator/chat/service.mjs). The shape of 1.8 is in agent-wire.mjs.
export const MODEL='studio-chat'
export const ID=/^[a-f0-9]{32}$/
export const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
export const packet=({key,nonce,ts,input})=>Buffer.from(JSON.stringify(['studio-chat/v1',key,ts,nonce,input]))
// Both ends: how many requests of one computer run side by side, and how many bytes one request may have.
export const AT_ONCE=8,ASKED=32*1024*1024
export const isNative=x=>x?.mode==='native'||x?.mode==='facts'
// What this workbench sends, checked before it is signed. The relay looks at far less, so that a newer workbench can send
// more without a new relay.
const EFFORTS=['low','medium','high','max']
const some=(o,must,may=[])=>!!o&&typeof o==='object'&&!Array.isArray(o)&&must.every(k=>Object.hasOwn(o,k))&&Object.keys(o).every(k=>must.includes(k)||may.includes(k))
const word=s=>typeof s==='string'
const part=p=>some(p,['type','text'])&&p.type==='text'&&word(p.text)||
 some(p,['type','image_url'])&&p.type==='image_url'&&some(p.image_url,['url'],['detail'])&&/^data:image\/[a-z0-9.+-]{1,20};base64,[A-Za-z0-9+/=]+$/.test(p.image_url.url)&&(p.image_url.detail===undefined||word(p.image_url.detail))
const callOk=c=>some(c,['id','type','function'])&&word(c.id)&&!!c.id&&c.type==='function'&&some(c.function,['name','arguments'])&&word(c.function.name)&&!!c.function.name&&word(c.function.arguments)
function messageOk(m){
 const text=c=>word(c)||Array.isArray(c)&&c.length>0&&c.every(part)
 if(m?.role==='system')return some(m,['role','content'])&&word(m.content)
 if(m?.role==='user')return some(m,['role','content'])&&text(m.content)
 if(m?.role==='tool')return some(m,['role','tool_call_id','content'])&&word(m.tool_call_id)&&text(m.content)
 return some(m,['role','content'],['tool_calls','reasoning_content','reasoning'])&&m.role==='assistant'&&(m.content===null||word(m.content))&&
  [m.reasoning_content,m.reasoning].every(v=>v===undefined||v===null||word(v))&&(m.tool_calls===undefined||Array.isArray(m.tool_calls)&&m.tool_calls.length>0&&m.tool_calls.every(callOk))
}
// Function tools only: vendors also offer hosted ones that are billed per use.
const toolOk=t=>some(t,['type','function'])&&t.type==='function'&&some(t.function,['name'],['description','parameters','strict'])&&/^[\w-]{1,64}$/.test(t.function.name)&&
 (t.function.description===undefined||word(t.function.description))&&(t.function.parameters===undefined||some(t.function.parameters,[],Object.keys(t.function.parameters||{})))
export function validNative(x){
 if(!word(x.id)||!ID.test(x.id))return false
 if(x.mode==='facts')return exact(x,['id','mode'])
 return some(x,['id','mode','messages','tools','tool_choice'],['effort'])&&Array.isArray(x.messages)&&x.messages.length>0&&x.messages.every(messageOk)&&
  Array.isArray(x.tools)&&x.tools.every(toolOk)&&['auto','none'].includes(x.tool_choice)&&(x.effort===undefined||EFFORTS.includes(x.effort))
}
