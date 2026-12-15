import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveStarterAsset} from '../../src/lib/v2/starter-media.mjs'

const example = Object.freeze({source:'https://example.test/source',artist:'credited photographer',license:'CC BY 4.0'})
const shared = Object.freeze({source:'https://example.test/science',artist:'credited researcher',license:'CC BY-SA 4.0'})
const registry={items:{'과학:지구':example, 지구:shared, 화성:shared}, context:{화성:example}}
test('starter media keeps exact identity and attribution, and shares only the intended fallback scope',()=>{
  assert.deepEqual(resolveStarterAsset(registry,'과학','지구'),{bucket:'items',key:'과학:지구',asset:example})
  assert.deepEqual(resolveStarterAsset(registry,'과학','화성'),{bucket:'items',key:'화성',asset:shared})
  assert.deepEqual(resolveStarterAsset(registry,'영화','화성'),{bucket:'context',key:'화성',asset:example})
  assert.equal(resolveStarterAsset(registry,'게임','화성'),undefined)
  assert.equal(resolveStarterAsset(registry,'과학','__proto__'),undefined)
})
test('objective planet pages share credited canonical media keys',()=>{
  const folder='../../src/app/v2/[[...screen]]/';
  const load=name=>JSON.parse(readFileSync(new URL(folder+name+'.json',import.meta.url),'utf8'));
  const media=load('starter-media'), entries=load('starter-content');
  const ids=['RW493','RW494','RW496','RW497','RW502','RW503','RW504','RW508'];
  const keys=new Map()
  for(const id of ids){
    const entry=entries.find(x=>x.id===id)
    assert.equal(entry.type,'객관')
    for(const item of entry.items){
      const r=resolveStarterAsset(media,entry.category,item.label);
      assert.ok(r?.asset?.source&&r.asset.artist&&r.asset.license&&!r.asset.previewOnly)
      const id=r.bucket+':'+r.key;
      if(keys.has(item.label))assert.equal(keys.get(item.label),id)
      keys.set(item.label,id)
    }
  }
  assert.equal(keys.size,8);
})
