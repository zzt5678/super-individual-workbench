// Assistant access tokens: validation, hashing, disable/remove, limiter and audit summaries.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {tokenInput,argSummary,limiter,createTokens,TOKEN_SCOPES} from '../src/tokens.mjs'
import {openStore} from '../src/store.mjs'
test('新建连接的输入校验',()=>{
 const ok=[
  [{name:'我的 Claude',space:'private'},{name:'我的 Claude',scope:'read',projects:[],space:'private',vision:false,files:false}],
  [{name:' Codex ',scope:'propose',projects:['p0','p0'],space:'demo'},{name:'Codex',scope:'propose',projects:['p0'],space:'demo',vision:false,files:false}],
  [{name:'看图',space:'demo',vision:true},{name:'看图',scope:'read',projects:[],space:'demo',vision:true,files:false}],
  [{name:'整理',scope:'process',space:'private',files:true},{name:'整理',scope:'process',projects:[],space:'private',vision:false,files:true}],
  [{name:'a<b>',space:'demo'},{name:'ab',scope:'read',projects:[],space:'demo',vision:false,files:false}]
 ]
 for(const [input,want] of ok)assert.deepEqual(tokenInput(input,{projects:['p0','p1']}),want)
 const bad=[
  [{name:'',space:'demo'},/起个名字/],
  [{name:'x'.repeat(31),space:'demo'},/30 个字/],
  [{name:'x',scope:'admin',space:'demo'},/权限只能是/],
  [{name:'x',scope:'business',space:'demo'},/权限只能是/],
  [{name:'x',projects:'p0',space:'demo'},/限定的项目不对/],
  [{name:'x',projects:['../a'],space:'demo'},/限定的项目不对/],
  [{name:'x',projects:['p9'],space:'demo'},/限定的项目不存在/],
  [{name:'x',space:'other'},/空间无效/],
  [{name:'x',space:'demo',vision:'yes'},/可看图/],
  [{name:'x',space:'demo',files:1},/可取文件/],
  [null,/格式不对/]
 ]
 for(const [input,re] of bad)assert.throws(()=>tokenInput(input,{projects:['p0','p1']}),re,JSON.stringify(input))
 assert.deepEqual(TOKEN_SCOPES.read,['read']);assert(!TOKEN_SCOPES.propose.includes('business')&&!TOKEN_SCOPES.propose.includes('admin'))
 assert.deepEqual(TOKEN_SCOPES.process,['read','propose','process'])
 for(const sc of Object.values(TOKEN_SCOPES))assert(!sc.includes('business')&&!sc.includes('admin'))
})
test('审计里的参数摘要只留短摘要',()=>{
 const cases=[
  [{},''],
  [null,''],
  [{id:'p0'},'id=p0'],
  [{q:'很长'.repeat(50)},'q='+'很长'.repeat(20)],
  [{items:[{kind:'task',payload:{body:'秘密内容'}},{kind:'memory'}]},'items×2(task,memory)'],
  [{inputs:{gap:1}},'inputs={"gap":1}']
 ]
 for(const [args,want] of cases)assert.equal(argSummary(args),want)
 assert(!argSummary({items:[{kind:'task',payload:{body:'秘密内容'}}]}).includes('秘密'))
})
test('限流：每分钟和每天两档，超出给出等待秒数',()=>{
 const allow=limiter({perMinute:3,perDay:5})
 const t0=1e12
 const seq=[[t0,0],[t0+1,0],[t0+2,0],[t0+3,60],[t0+61000,0],[t0+62000,0],[t0+63000,86337]]
 for(const [at,want] of seq){const w=allow('k',at);if(want===0)assert.equal(w,0,String(at-t0));else assert(w>0&&Math.abs(w-want)<=1,String(at-t0)+' '+w)}
 assert.equal(allow('other',t0+3),0)
})
test('令牌只显示一次、库里只存哈希，停用即失效，删除后不能再用',t=>{
 const folder=mkdtempSync(join(tmpdir(),'gw-tokens-'));t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const store=openStore(folder);t.after(()=>store.close())
 const tokens=createTokens({store,limits:{perMinute:60,perDay:5000,tokens:2,auditDays:90,auditRows:20000}})
 const {token,item}=tokens.create({name:'Codex',scope:'propose',projects:[],space:'demo'})
 assert.match(token,/^swt_[A-Za-z0-9_-]{40,}$/)
 const dump=JSON.stringify(store.db.prepare('SELECT * FROM gateway_tokens').all())
 assert(!dump.includes(token)&&!dump.includes(token.slice(4)),'原文不进数据库')
 assert(!JSON.stringify(tokens.list()).includes(token))
 const req=(v,auth='Bearer '+v)=>({headers:{authorization:auth}})
 const who=tokens.resolve(req(token),{via:'loop'})
 assert.deepEqual([who.kind,who.label,who.scopes],['token','助手:Codex',['read','propose']])
 assert.equal(tokens.resolve(req(token),{via:'lan'}),null,'同一网络监听不认令牌')
 assert.equal(tokens.resolve(req(token.slice(0,-1)+(token.endsWith('A')?'B':'A')),{via:'loop'}),null)
 assert.equal(tokens.resolve({headers:{authorization:'Basic '+token}},{via:'loop'}),null)
 tokens.setDisabled(item.id,true)
 assert.equal(tokens.resolve(req(token),{via:'loop'}),null)
 tokens.setDisabled(item.id,false)
 assert(tokens.resolve(req(token),{via:'loop'}))
 assert.throws(()=>tokens.create({name:'Codex',scope:'read',projects:[],space:'demo'}),/已经有一个叫/)
 tokens.create({name:'Claude',scope:'read',projects:['p0'],space:'demo'})
 assert.throws(()=>tokens.create({name:'第三个',scope:'read',projects:[],space:'demo'}),/最多连接 2 个/)
 tokens.audit({token:item.id,name:'Codex',tool:'get_today',args:{},size:120,ok:true,ms:3})
 tokens.audit({token:item.id,name:'Codex',tool:'propose',args:{items:[{kind:'memory',payload:{text:'内部'}}]},size:40,ok:false,ms:2})
 const recent=tokens.recent({token:item.id})
 assert.deepEqual(recent.map(r=>[r.tool,r.ok,r.size]),[['propose',false,40],['get_today',true,120]])
 assert.equal(tokens.get(item.id).calls,2)
 tokens.remove(item.id)
 assert.equal(tokens.resolve(req(token),{via:'loop'}),null)
 assert.throws(()=>tokens.remove(item.id),/找不到这个连接/)
 assert.throws(()=>tokens.setDisabled('tok_none',true),/找不到这个连接/)
})
