import { writeFile } from 'node:fs/promises'
import { openStudy } from '../../lib/study.mjs'
const s=openStudy(new URL('../../data/bank.db',import.meta.url).pathname,':memory:')
async function fixture(name,data){await writeFile('/private/tmp/shangan-native/fixtures/'+name+'.json',JSON.stringify(data),{mode:0o600})}
await fixture('home',s.home());await fixture('papers',s.papers)
const test=s.start({mode:'paper',paper:'7525984',minutes:120})
await fixture('exam',test)
await fixture('done',s.finish(test.id))
const essay=s.papers.find(p=>p.region==='重庆'&&p.year===2026&&p.subject==='申论')
await fixture('essay',s.start({mode:'paper',paper:essay.id}))
s.close()
