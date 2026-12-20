import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isCurrentAsset,isCurrentSitePath} from '../src/lib/v2/single-site.ts'
test('retains current home, identity, public articles, and signed scheduler routing',()=>{
  for(const p of ['/','/login','/v2','/v2/starter/rw001','/v2/review','/api/v2/me/identity','/api/private/v2-topic-tick','/rankingwiki-v2-mark.svg','/v2-content/rw001.webp','/sitemap.xml'])assert.equal(isCurrentSitePath(p),true,p)
})
test('does not serve old site URLs, fixture assets, or unrecognized paths',()=>{
  for(const p of ['/search','/categories','/rankings/old-slug','/items/foo','/me/bookmarks','/admin','/api/measure-1','/api/v2-poster-preview/RW001','/v2-demo/test.webp','/v2-experiment','/some.webp'])assert.equal(isCurrentSitePath(p),false,p)
  assert.equal(isCurrentAsset('/v2-demo/test.webp'),false)
  assert.equal(isCurrentAsset('https://example.com/v2-content/picture.webp'),false)
})
