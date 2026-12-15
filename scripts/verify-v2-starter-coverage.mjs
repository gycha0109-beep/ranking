import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {combineStarterMedia,resolveStarterAsset} from '../src/lib/v2/starter-media.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=name=>JSON.parse(readFileSync(join(root,'src/app/v2/[[...screen]]','starter-'+name+'.json'),'utf8'))
const entries=read('content'), details=read('details'), articleDetails=read('article-details'), media=combineStarterMedia(read('media'),read('illustrations')), previews=read('poster-preview')

// Counts files and credits, not whether an unseen photo has the right subject or commercial permission.
assert.equal(entries.length,600)
assert.equal(new Set(entries.map(row=>row.id)).size,entries.length)
const totals=()=>({topics:0,describedTopics:0,objectiveTopics:0,topicsWithSomeVisual:0,creditedTopics:0,illustratedTopics:0,mixedTopics:0,slots:0,creditedSlots:0,illustratedSlots:0,previewOnlySlots:0,missingSlots:0})
const topics=[],categories={}
const articleKeys=new Set(entries.flatMap(e=>e.items.map(i=>e.id+':'+i.label)))
for(const [id, group] of Object.entries(articleDetails)){
 const article=entries.find(e=>e.id===id)
 assert.ok(article,'unknown article detail override: '+id)
 for(const [label, detail] of Object.entries(group)){
  assert.ok(article.items.some(x=>x.label===label),'unknown article detail option: '+id+':'+label)
  assert.ok(detail.description?.trim()&&Array.isArray(detail.meta),'empty article detail override: '+id+':'+label)
 }
}
const assetFile=asset=>/^\/v2-content\/[A-Za-z0-9._-]+$/.test(asset.src)&&existsSync(join(root,'public',asset.src))
for(const [scope, group] of Object.entries(media)){
 for(const [key,asset] of Object.entries(group)){
  if(scope==='items'&&/^RW\d{3}:/.test(key)) assert.ok(articleKeys.has(key),'orphan article asset: '+key)
  assert.ok(assetFile(asset),scope+': '+key+' does not resolve to a local public asset')
  assert.ok(asset.artist&&asset.caption&&!asset.previewOnly,scope+': '+key+' has missing caption/credit or is only for preview')
  if(asset.illustration){
   assert.ok(!asset.source&&!asset.license&&!asset.licenseUrl,scope+': '+key+' mislabels the original illustration')
   continue
  }
  assert.ok(/^https:\/\//.test(asset.source)&&asset.license,scope+': '+key+' has missing source/rights')
  assert.ok(/^https:\/\//.test(asset.licenseUrl)||/^public domain$/i.test(asset.license),scope+': '+key+' has missing rights URL')
 }
}
for(const entry of entries){
 const s=categories[entry.category]??=totals()
 const out={id:entry.id,title:entry.title,category:entry.category,slots:[]}
 assert.ok(entry.title?.trim()&&entry.body?.trim()&&entry.items.length>0,entry.id)
 if(entry.type==='객관'){
  assert.ok(entry.sources.some(value=>value.startsWith('https://')),entry.id+' has no data source')
  s.objectiveTopics++
 }
 for(const item of entry.items){
  const {category}=entry, label=item.label, key=category+':'+label
  const itemDetail=articleDetails[entry.id]?.[label]??details[category]?.[label]
  assert.ok(itemDetail?.description?.trim(),entry.id+': '+label+' lacks a description')
  const resolved=resolveStarterAsset(media,category,label,entry.id)
  const visual=resolved?.asset
  const status=visual?.illustration?'illustrated':visual?'credited':previews[key]||(category==='영화'&&previews[label])?'previewOnly':'missing'
  s[status+'Slots']++
  out.slots.push({label,status,...(resolved?{mediaKey:resolved.bucket+':'+resolved.key}:{})})
 }
 const count=type=>out.slots.filter(i=>i.status===type).length
 const credited=count('credited'),illustrated=count('illustrated')
 s.topics++
 s.describedTopics++
 s.slots+=entry.items.length
 s.topicsWithSomeVisual+=Number(credited+illustrated>0)
 s.creditedTopics+=Number(credited===entry.items.length)
 s.illustratedTopics+=Number(illustrated===entry.items.length)
 s.mixedTopics+=Number(credited+illustrated===entry.items.length&&credited>0&&illustrated>0)
 topics.push(out)
}
const total=totals()
for(const c of Object.values(categories)) for(const k of Object.keys(total)) total[k]+=c[k]
assert.equal(total.slots,total.creditedSlots+total.illustratedSlots+total.previewOnlySlots+total.missingSlots)
console.log(JSON.stringify(process.argv.includes('--topics')?{total,categories,topics}:{total,categories},null,2))
