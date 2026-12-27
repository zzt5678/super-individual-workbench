// What goes into a customer's package. The list client.sha256 is frozen by the maintainer (operator/freeze.mjs), so these
// tests pack from the real list and fail while the sources are newer than it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {bundle,brainFrom} from '../manage.mjs'
import {encodeActivation} from '../../studio/程序/src/brain/model.mjs'
const temp=t=>{const dir=mkdtempSync(join(tmpdir(),'studio-pack-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
test('客户包不携带运营程序、凭据、数据库或聊天记录，已有的文件夹不覆盖',t=>{
 const dest=join(temp(t),'package'),files=bundle(dest)
 assert(files.includes('程序/src/brain/api.mjs'))
 assert(!files.some(f=>/operator|\.key|\.pem|ai-config|\.sqlite|\.local\.json|\.log$|\.git\/|tests/.test(f)))
 assert.throws(()=>bundle(dest),/不存在的新目录/)
})
test('打包时可以放入这位客户的激活信息：权限收紧，不进清单；激活码不完整就不出包',async t=>{
 const dir=temp(t),code=join(dir,'code.txt')
 writeFileSync(code,encodeActivation({endpoint:'https://ai.example.invalid/v1/chat/completions',model:'m1',key:'customer-token'})+'\n')
 const dest=join(dir,'package'),files=bundle(dest,{brain:await brainFrom(code)}),file=join(dest,'程序/brain-model.local.json')
 assert.equal(files.some(f=>f.includes('brain-model')),false)
 assert.equal(JSON.parse(readFileSync(file,'utf8')).key,'customer-token');assert.equal(statSync(file).mode&0o777,0o600)
 writeFileSync(code,'WBAI1.abc');await assert.rejects(brainFrom(code),/激活码不完整/)
})
