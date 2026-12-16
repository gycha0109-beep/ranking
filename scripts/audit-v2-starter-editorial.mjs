import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {combineStarterMedia,resolveStarterAsset} from '../src/lib/v2/starter-media.mjs'

const root=new URL('../src/app/v2/[[...screen]]/',import.meta.url)
const read=url=>JSON.parse(readFileSync(url,'utf8'))
const load=k=>read(new URL('starter-'+k+'.json',root))
const entries=load('content')
const detail=load('article-details')
const common=load('details')
const media=combineStarterMedia(load('media'),load('illustrations'))
const valid=t=>typeof t==='string'&&t.trim()
const normalize=t=>t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
assert.equal(entries.length,600)
for(const [i,x] of entries.entries()){
 assert.equal(x.id,'RW'+String(i+1).padStart(3,'0'))
 assert(['객관','참여','편집'].includes(x.type),x.id)
 for(const k of ['title','body','criteria','scope'])assert(valid(x[k]),x.id+' '+k)
 assert(x.items.every(v=>valid(detail[x.id]?.[v.label]?.description??common[x.category]?.[v.label]?.description)),x.id)
 assert(x.items.every(v=>!!resolveStarterAsset(media,x.category,v.label,x.id)?.asset?.src),x.id)
}
const unique=k=>new Set(entries.map(e=>normalize(e[k]))).size
assert.equal(unique('title'),600)
assert.equal(unique('body'),600)
const placeholders=entries.filter(e=>/lorem ipsum|여기에 (제목|설명|본문) (입력|작성)|\bTODO\b|\bTBD\b/i.test(e.title+' '+e.body))
assert.deepEqual(placeholders,[])
const short=entries.filter(e=>e.body.length<35)
const counts=Object.fromEntries([...new Set(entries.map(x=>x.category))].map(c=>[c,{total:entries.filter(x=>x.category===c).length,shortBody:short.filter(x=>x.category===c).length}]))
const diagramOnly=entries.filter(e=>e.items.every(i=>resolveStarterAsset(media,e.category,i.label,e.id)?.asset?.illustration)).map(x=>x.id)
let preserved
if(process.argv[2]){
 const baseline=read(process.argv[2])
 assert.equal(baseline.length,600)
 const immutable=({body,...entry})=>entry
 for(const [i,prior] of baseline.entries())assert.deepEqual(immutable(prior),immutable(entries[i]),prior.id)
 assert.deepEqual(entries[0],baseline[0])
 preserved={changedBody:baseline.filter((b,i)=>b.body!==entries[i].body).map(x=>x.id),
  stable:['id','type','order','title','criteria','scope','candidate fields and links','source URLs','RW001']}
}
console.log(JSON.stringify({articles:entries.length,titleUnique:unique('title'),bodyUnique:unique('body'),explicitPlaceholderCount:placeholders.length,shortBodyCount:short.length,counts,diagramOnly,baselineComparison:preserved},null,2))
