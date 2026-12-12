// Characterization only. No real user outcomes, no relevance labels from algorithm scores.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import ts from 'typescript'
import assert from 'node:assert/strict'
const corpus=new URL('../tests/v2/equivalence-challenge-v1.json',import.meta.url)
const bytes=readFileSync(corpus)
const hash=createHash('sha256').update(bytes).digest('hex')
assert.equal(hash,readFileSync(new URL('../tests/v2/equivalence-challenge-v1.sha256',import.meta.url),'utf8').trim())
const groups=JSON.parse(bytes).groups
const dir=mkdtempSync(join(tmpdir(),'rw-rf1-eval-'))
let rankV2Feed
try{
 for(const [name,source] of [['rf1-core','recommendation/rf1-core'],['rf1-initial-policy-calibration','recommendation/rf1-initial-policy-calibration'],['rf1-feed','v2/rf1-feed']]){
  const code=ts.transpileModule(readFileSync(new URL('../src/lib/'+source+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/from '(?:\.\.\/recommendation\/|\.\/)(rf1-core|rf1-initial-policy-calibration)'/g,"from './$1.mjs'")
  writeFileSync(join(dir,name+'.mjs'),code)
 }
 ;({rankV2Feed}=await import(pathToFileURL(join(dir,'rf1-feed.mjs')).href))
}finally{rmSync(dir,{recursive:true,force:true})}
const now='2026-12-12T12:00:00.000Z'
const date=days=>new Date(Date.parse(now)-days*86400000).toISOString()
const digest=s=>createHash('sha256').update(s).digest().readUInt32BE(0)
const sortKey=(a,b)=>b.published_at.localeCompare(a.published_at)||a.id.localeCompare(b.id)
const corpusRows=groups.flatMap(g=>[...g.positive,...g.negative.map(n=>n.text)].map((title,i)=>{
 const id=g.id+'-'+i
 const items=[...g.items].sort((a,b)=>digest(id+a)-digest(id+b)).slice(0,3+digest(id+'size')%4)
 return {id,version_id:id+'-v',handle:'fixture-author-'+(digest(id+'author')%35),slug:id,title,criteria_text:'Synthetic evaluation list',published_at:date(digest(id+'age')%90),preview:items,topic_id:null,items,followed:false,overlap:0,likes:digest(id+'likes')%70,saves:digest(id+'saves')%25,family:g.id}
}))
const cap=rows=>{const out=[],counts=new Map();for(const p of rows){if((counts.get(p.handle)??0)>=2)continue;counts.set(p.handle,(counts.get(p.handle)??0)+1);out.push(p);if(out.length===24)break}return out}
const runs=[]
function scenario(g,mode){
 const saved=mode==='cold'?[]:corpusRows.filter(p=>p.family===g.id).slice(0,2)
 const savedIds=new Set(saved.map(p=>p.id))
 const union=new Set(saved.flatMap(p=>p.items))
 const following=mode==='cold'?null:saved[0].handle
 const pool=corpusRows.filter(p=>!savedIds.has(p.id)).map(p=>({...p,followed:p.handle===following,overlap:p.items.filter(i=>union.has(i)).length}))
 const candidates=pool.sort((a,b)=>Number(b.followed)-Number(a.followed)||b.overlap-a.overlap||sortKey(a,b)).slice(0,100)
 const signals=saved.map(p=>({id:p.id,created_at:date(1),items:p.items}))
 const input={referenceTime:now,signals,candidates}
 const result=rankV2Feed(input)
 const byId=new Map(candidates.map(p=>[p.id,p]))
 const actual=result.posts.map(p=>byId.get(p.id))
 const baseline=cap([...candidates].sort(sortKey))
 const simple=cap([...candidates].sort((a,b)=>Number(b.followed)-Number(a.followed)||b.overlap-a.overlap||sortKey(a,b)))
 const metric=rows=>({familyInTop10:rows.slice(0,10).filter(p=>p.family===g.id).length,sharedItemsInTop10:rows.slice(0,10).filter(p=>p.overlap>0).length,authorsTop10:new Set(rows.slice(0,10).map(p=>p.handle)).size,oldestDaysTop10:Math.max(...rows.slice(0,10).map(p=>(Date.parse(now)-Date.parse(p.published_at))/86400000))})
 assert.deepEqual(result.posts,rankV2Feed({...input,candidates:[...candidates].reverse()}).posts)
 assert.ok(actual.every(p=>!savedIds.has(p.id)))
 assert.ok([...new Set(actual.map(p=>p.handle))].every(a=>actual.filter(p=>p.handle===a).length<=2))
 assert.ok(result.ranking.candidates.every(x=>!x.explored&&x.breakdown.lowExposureBoost===0))
 return {group:g.id,mode,maturity:result.profile.maturity,rf1:metric(actual),recency:metric(baseline),followOverlap:metric(simple)}
}
for(const g of groups){runs.push(scenario(g,'cold'),scenario(g,'saved'))}
const means={}
for(const mode of ['cold','saved']){
 const r=runs.filter(x=>x.mode===mode)
 means[mode]=Object.fromEntries(['rf1','recency','followOverlap'].map(method=>[method,Object.fromEntries(Object.keys(r[0][method]).map(k=>[k,r.reduce((n,x)=>n+x[method][k],0)/r.length]))]))
}
const result={corpusHash:hash,posts:corpusRows.length,scenarios:runs.length,provenance:'Synthetic derived item pools, deterministic mock authors/dates/counts, no independent naturalistic user judgments. Family overlap is a descriptive proxy, not relevance truth.',invariants:{determinism:true,savedExclusion:true,authorCap:true,explorationOff:true},means,runs}
writeFileSync(new URL('../tests/v2/rf1-characterization-result.json',import.meta.url),JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify({posts:result.posts,scenarios:result.scenarios,means,invariants:result.invariants},null,2))
