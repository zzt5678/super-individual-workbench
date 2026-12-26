import test from 'node:test'
import assert from 'node:assert/strict'
import {createReader} from '../src/deploy-reader.mjs'
const day='2024-09-19'
const name='示例设计群'
export function fakeReader(){
 const calls=[]
 let date='2024-09-19T01:02:03Z',swapped=false
 const source={async query(args){
  calls.push(args)
  if(args[0]==='status')return {status:'VERIFIED_SNAPSHOT_AVAILABLE',snapshot_captured_at:date,private_detail:'never shown'}
  if(args[0]==='contacts')return {contacts:[{username:'fake-one',display_name:name,is_group:true},{username:'fake-two',display_name:name,is_group:false}]}
  if(args[0]==='history'){
   const off=Number(args[args.indexOf('--offset')+1])
   const messages=Array.from({length:off===0?201:1},(_,i)=>({local_type:1,sender:'虚构客户',time:day+' 09:01:03',content:'示例文字 '+i,sender_username:'not-public'}))
   return {username:swapped?'other':args[1],count:messages.length,messages}
  }
  throw Error('unexpected operation')
 }}
 return {source,calls,advance(){date='2024-09-20T01:01:01Z'},swap(){swapped=true}}
}
test('本机个人查询只使用明示的会话和时间窗口，排除后台刷新、媒体、原始标识和转发',async t=>{
 const f=fakeReader(),saves=[]
 const reader=createReader({reader:f.source,chat:{importText:async(...args)=>{saves.push(args);return {fresh:200,duplicates:0,added:2}}}})
 t.after(()=>reader.close())
 const search=await reader.run('search',{name})
 assert.equal(search.results.length,2)
 assert(!JSON.stringify(search).includes('fake-one'))
 const selection={contact:search.results[1].id,from:day,to:day}
 await assert.rejects(reader.run('read',{...selection,from:'2024-02-31'}),/日期/)
 await assert.rejects(reader.run('read',{...selection,contact:'fake-two'}),/过期/)
 const {page}=await reader.run('read',selection)
 const args=f.calls.find(a=>a[0]==='history')
 assert.deepEqual(args,['history','fake-two','--start-time',day,'--end-time',day,'--type','text','--format','json','--limit','201','--offset','0'])
 assert(!JSON.stringify(page).includes('not-public'))
 assert.equal(page.messages.length,200);assert.equal(page.messages[0].content,'示例文字 1');assert(page.more)
 assert.equal(saves.length,0)
 await reader.run('save',{id:page.id})
 assert.equal(saves[0][0],'private');assert.equal(saves[0][3].route,'')
 await assert.rejects(reader.run('save',{id:page.id}),/过期/)
 const next=(await reader.run('read',{next:page.id})).page
 assert.equal(next.messages.length,1);assert.equal(next.messages[0].content,'示例文字 0');assert(!next.more)
 await reader.run('forget',{})
 await assert.rejects(reader.run('save',{id:next.id}),/过期/)
 assert(f.calls.every(a=>['history','contacts','status'].includes(a[0])))
})
test('快照更换、会话不符、传入自选命令或未绑定时拒绝读取',async t=>{
 const f=fakeReader()
 const r=createReader({reader:f.source})
 t.after(()=>r.close())
 const id=async()=>({contact:(await r.run('search',{name})).results[0].id,from:day,to:day})
 const v=await id();f.advance()
 await assert.rejects(r.run('read',v),/快照已更新/)
 assert(!f.calls.some(x=>x[0]==='history'))
 f.swap()
 await assert.rejects(r.run('read',await id()),/查询工具/)
 await assert.rejects(r.run('read',{...v,command:'any'}),/本机查询页面/)
 await assert.rejects(r.run('refresh',{}))
 await assert.rejects(createReader({reader:null}).run('search',{name}),/未绑定/)
})
