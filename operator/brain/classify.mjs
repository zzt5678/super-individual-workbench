// What a model vendor said when it refused or failed → one of our own codes. Used by both services that stand in front of
// a vendor (relay.mjs here and operator/chat/service.mjs). `why` is for the operator's log and holds no vendor text.
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
export function classify(status,body){
 const e=plain(body)?body.error??body:{},msg=typeof e==='string'?e:String(e?.message||body?.msg||''),kind=[e?.code,e?.type].filter(x=>typeof x==='string').join(' ')
 const t=(kind+' '+msg).toLowerCase(),tag=/^[\w.-]{1,60}$/.test(kind.split(' ')[0])?':'+kind.split(' ')[0]:''
 const is=(code,why)=>({code,why:why+tag})
 // Every vendor has its own words for it. The workbench makes room by itself when it hears 'context', and stops when not.
 if(/context.{0,20}(length|window)|maximum context|too many tokens|prompt is too long|input.{0,20}too long|上下文.{0,8}(超|长)/.test(t)||status===413||status!==429&&/range of input length|max message tokens|exceed.{0,20}token limit|input (tokens?|length).{0,30}exceed|prompt.{0,10}exceed|prompt.{0,4}超长/.test(t))return is('context','upstream_context')
 // An earlier answer came back without its thinking. The workbench can mend that by itself, so it has to hear of it.
 if((status===400||!status)&&/reasoning_content/.test(t))return is('reasoning','upstream_reasoning')
 // Our account with the provider is empty or our key is wrong: the customer can do nothing about either.
 if(status===402||/insufficient.{0,10}(balance|quota)|余额不足|欠费|arrear|exceeded your current quota/.test(t))return is('server','upstream_balance')
 if(status===401||status===403)return is('server','upstream_key')
 if(status===404||/model.{0,30}(not.?(exist|found)|does not exist)|模型不存在/.test(t))return is('model','upstream_model')
 if(status===408||status===504)return is('timeout','upstream_timeout')
 if(status===429||status===503||status===529||/overload|rate.?limit|too many requests|insufficient_system_resource/.test(t))return is('busy','upstream_busy')
 if(status>=400&&status<500)return is('request','upstream_refused')
 return is('server','upstream_error')
}
