// Personal install only. This binding is intentionally outside client.sha256.
import {writeFileSync,lstatSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {bindReader} from '../studio/程序/src/deploy-reader.mjs'
const [app,source,...other]=process.argv.slice(2)
if(!app||!source||other.length)throw Error('node operator/bind-reader.mjs <个人版安装目录> <已独立安装并信任的本机只读工具目录>')
const base=join(resolve(app),'程序')
if(!lstatSync(base).isDirectory()||!lstatSync(join(base,'src','deploy-reader.mjs')).isFile())throw Error('请核对安装目录')
const receipt=bindReader(resolve(source))
writeFileSync(join(base,'reader-binding.local.json'),JSON.stringify(receipt)+'\n',{mode:0o600,flag:'wx'})
console.log('已绑定本机只读查询工具。没有复制工具、账号、密钥或消息。此副本供本机个人使用，不要分发。')
