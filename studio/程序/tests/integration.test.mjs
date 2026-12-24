// Cross-package seams found at integration: SkillHints.match for the platform AI, lessons through the gateway.
import test from 'node:test'
import assert from 'node:assert/strict'
import {SkillHints} from '../src/skill-hints.mjs'
import {runTool,listResources,readResource} from '../src/gateway.mjs'
import {AIPrompt} from '../src/ai-prompt.mjs'
import {demoData,change} from '../src/domain.mjs'
const d='2026-12-20'
const withLesson=()=>change(demoData(d),{type:'sk-note',text:'报价单一律发 PDF，增项单独列，写明有效期 15 天',tags:['报价单','增项']},d,'lessonA')
const ctx=s=>({state:s,day:d,scopes:['read'],token:{id:'tok_t',name:'测试助手',projects:[]},propose:()=>({})})

test('SkillHints.match：表驱动，返回 id/标题/正文，闲事不配',()=>{
 const s=withLesson()
 const table=[['给客户发报价单要注意什么','lessonA',true],['订一间会议室','',false],['','',false]]
 for(const [text,id,hit] of table){
  const r=SkillHints.match(s,text,{limit:3,day:d})
  assert(Array.isArray(r))
  assert.equal(r.some(x=>x.id===id),hit,text)
  for(const x of r){assert(x.title&&typeof x.body==='string'&&x.body.length<=300);assert(x.ref)}
 }
})
test('平台 AI 的提示词会带上命中的经验（经 SkillHints.match）',()=>{
 const s=withLesson()
 const got=AIPrompt.hints(s,'给客户发报价单要注意什么',{SkillHints,limit:3})
 assert(got.some(x=>x.id==='lessonA'&&/PDF/.test(x.body)))
})
test('网关：经验库里的经验能列出、能按问题找到、能读正文，也是一个资源',()=>{
 const s=withLesson()
 const list=runTool('list_skills',{},ctx(s))
 assert(list.ok&&list.data.lessons.some(x=>x.id==='lessonA'))
 const m=runTool('match_skills',{question:'给客户发报价单要注意什么'},ctx(s))
 assert(m.ok&&m.data.items.some(x=>x.kind==='lesson'&&x.id==='lessonA'))
 const g=runTool('get_skill',{id:'lessonA'},ctx(s))
 assert(g.ok&&/PDF/.test(g.text))
 assert(listResources(s,ctx(s)).some(r=>r.uri==='studio://lesson/lessonA'))
 assert.match(readResource(s,'studio://lesson/lessonA',ctx(s)),/有效期 15 天/)
})
