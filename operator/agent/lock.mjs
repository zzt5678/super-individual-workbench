// Maintainer operation. Inspect upstream licenses and package integrity before regenerating.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
const base=new URL('../../studio/程序/src/agent/',import.meta.url)
const definitions={
 drawings:{version:'1.0.0',upstream:'https://github.com/lucaong/minisearch',dependency:'minisearch@7.2.0',integrity:'sha512-dqT2XBYUOZOiC5t2HRnwADjhNS2cecp9u+TJRiJ1Qp/f5qjkeT5APcGPjHw+bz89Ms8Jp+cG4AlE+QZ/QnDglg==',
  files:['services/drawings.cjs','vendor/minisearch.cjs','vendor/minisearch-license.txt','vendor/pdf-reader','samples/sample-a.pdf','samples/sample-b.pdf']},
 tasks:{version:'1.0.0',upstream:'https://github.com/mholt/PapaParse',dependency:'papaparse@5.5.3',integrity:'sha512-5QvjGxYVjxO59MGU2lHVYpRWBBtKHnlIAcSe1uNFCkkptUh63NFRj0FJQm7nR67puEruUci/ZkjmEFrjCAyP4A==',
  files:['services/tasks.cjs','vendor/papaparse.cjs','vendor/papaparse-license.txt','samples/tasks.csv']}
}
for(const d of Object.values(definitions)){
 d.files=Object.fromEntries(d.files.map(f=>[f,createHash('sha256').update(readFileSync(new URL(f,base))).digest('hex')]))
}
writeFileSync(new URL('lock.json',base),JSON.stringify(definitions,null,2)+'\n')
