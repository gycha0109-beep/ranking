import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
const dir=mkdtempSync(join(tmpdir(),'rw-rf1-v2-'))
let rankV2Feed
try {
 for(const [name,source] of [['rf1-core','recommendation/rf1-core'],['rf1-initial-policy-calibration','recommendation/rf1-initial-policy-calibration'],['rf1-feed','v2/rf1-feed']]){
  const js=ts.transpileModule(readFileSync(new URL('../../src/lib/'+source+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/from '(?:\.\.\/recommendation\/|\.\/)(rf1-core|rf1-initial-policy-calibration)'/g,"from './$1.mjs'")
  writeFileSync(join(dir,name+'.mjs'),js)
 }
 ;({rankV2Feed}=await import(pathToFileURL(join(dir,'rf1-feed.mjs')).href))
} finally{rmSync(dir,{recursive:true,force:true})}
const now='2026-12-12T12:00:00Z'
const p=(id,handle,items=[],opts={})=>({id,handle,slug:id,version_id:id+'-v',title:id,criteria_text:'test',published_at:now,preview:[],topic_id:null,items,followed:false,overlap:0,likes:0,saves:0,...opts})
const s=(id,items)=>({id,items,created_at:now})
test('RF1 actual core changes order using explicit current saved items and follow evidence',()=>{
 const candidates=[p('a','a',['unrelated'],{likes:100000}),p('b','b',['x']),p('c','c',['z'],{followed:true})]
 const r=rankV2Feed({referenceTime:now,signals:[s('s1',['x']),s('s2',['x'])],candidates})
 assert.equal(r.profile.maturity,'EMERGING')
 assert.equal(r.posts.at(-1).id,'a'); assert.deepEqual(new Set(r.posts.slice(0,2).map(x=>x.id)),new Set(['b','c']))
 assert.equal(r.posts.find(x=>x.id==='b').reason,'shared_items')
 assert.ok(r.posts.every(x=>!('items' in x)&&!('likes' in x)&&!('followed' in x)))
})
test('deterministic, cap two per author and no exploration without evidence',()=>{
 const candidates=[p('a','same'),p('b','same'),p('c','same'),p('d','other')]
 const i={referenceTime:now,signals:[],candidates}
 const a=rankV2Feed(i),b=rankV2Feed({...i,candidates:[...candidates].reverse()})
 assert.deepEqual(a.posts,b.posts)
 assert.equal(a.posts.filter(x=>x.handle==='same').length,2)
 assert.ok(a.ranking.candidates.every(x=>!x.explored&&x.breakdown.lowExposureBoost===0))
})
test('no remaining bookmark means no profile signal',()=>{
 const candidates=[p('a','a',['x']),p('b','b',['y'])]
 assert.equal(rankV2Feed({referenceTime:now,signals:[s('s',['x'])],candidates}).profile.acceptedEventCount,1)
 const r=rankV2Feed({referenceTime:now,signals:[],candidates})
 assert.equal(r.profile.acceptedEventCount,0)
 assert.equal(r.profile.signals.length,0)
 assert.throws(()=>rankV2Feed({referenceTime:now,signals:[],candidates:[candidates[0],candidates[0]]}))
})
