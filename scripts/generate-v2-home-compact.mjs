import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { combineStarterMedia, resolveStarterAsset } from '../src/lib/v2/starter-media.mjs'
const dir=new URL('../src/app/v2/[[...screen]]/',import.meta.url)
const read=name=>JSON.parse(readFileSync(new URL(name,dir),'utf8'))
const catalog=read('starter-content.json'), media=combineStarterMedia(read('starter-media.json'),read('starter-illustrations.json'))
const ids=['RW001','RW493','RW198','RW103','RW553','RW588']
const cards=ids.map(id=>{
 const entry=catalog.find(x=>x.id===id)
 assert.ok(entry)
 const label=entry.items.find(i=>resolveStarterAsset(media,entry.category,i.label,entry.id))?.label ??
   (entry.category==='영화'?entry.items.find(i=>['기생충','극한직업','괴물','암살','택시운전사','명량'].includes(i.label))?.label:undefined)
 const asset=label?resolveStarterAsset(media,entry.category,label,entry.id)?.asset:media.categories[entry.category]
 return {entry,label:label??null,asset:asset??null,context:!!media.context[label??'']}
})
const target=new URL('starter-home-compact.json',dir)
const serialized=JSON.stringify({total:catalog.length,cards},null,2)+'\n'
if(process.argv.includes('--check')) assert.equal(readFileSync(target,'utf8').replaceAll('\r\n','\n'),serialized,'Homepage snapshot must be regenerated after catalog/media updates')
else writeFileSync(target,serialized)
console.log('Homepage compact snapshot matches six existing cards, order and media')
