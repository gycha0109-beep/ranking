import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {approvedPurchaseLinks,isOfficialPartnerLink,AFFILIATE_DISCLOSURE} from '../src/lib/v2/purchase-affiliate.ts'

const registry=JSON.parse(readFileSync(new URL('../src/lib/v2/purchase-affiliate-approved.json',import.meta.url),'utf8'))
assert.deepEqual(registry,[])
const catalog=JSON.parse(readFileSync(new URL('../src/app/v2/[[...screen]]/starter-content.json',import.meta.url),'utf8'))
const article=catalog.find(a=>a.category==='전자기기'&&a.items.length>=2)
assert.ok(article)
const before=JSON.stringify(article)
const env={RW_DEPLOYMENT_ENV:'production',RW_COUPANG_AFFILIATE_ENABLED:'1'}
// Syntax-only non-network test fixtures: never included in application registry.
const url='https://link.coupang.com/a/UnitFixtureOnly'
const offer=(label,link=url)=>({articleId:article.id,candidateLabel:label,url:link,verifiedAt:'2026-12-24'})
const first=offer(article.items[0].label), second=offer(article.items[1].label)
const approved=[second,first]
assert.equal(isOfficialPartnerLink(url),true)
for(const other of ['http://link.coupang.com/a/x','https://link.coupang.com.attacker.example/a/x','https://link.coupang.com@attacker.example/a/x','https://link.coupang.com:8443/a/x','https://link.coupang.com/a/x?redirect=example','https://link.coupang.com/a/x#y','https://www.coupang.com/vp/products/1','https://link.coupang.com/a/../x'])assert.equal(isOfficialPartnerLink(other),false,other)
assert.deepEqual(approvedPurchaseLinks(env,true,article,article,registry),[])
assert.deepEqual(approvedPurchaseLinks(env,true,article,article,approved).map(x=>x.label),article.items.slice(0,2).map(x=>x.label))
assert.equal(JSON.stringify(article),before)
for(const overrides of [{RW_DEPLOYMENT_ENV:'preview',VERCEL_ENV:'production'},{RW_V2_VISUAL_PREVIEW:'1'},{RW_FIXTURE_KONG:'fixture'},{RW_COUPANG_AFFILIATE_ENABLED:'0'}])assert.deepEqual(approvedPurchaseLinks({...env,...overrides},true,article,article,approved),[])
assert.deepEqual(approvedPurchaseLinks(env,false,article,article,approved),[])
assert.deepEqual(approvedPurchaseLinks(env,true,article,article,[{...first,verifiedAt:undefined}]),[])
assert.deepEqual(approvedPurchaseLinks(env,true,article,article,[{...first,articleId:'RW999'}]),[])
assert.deepEqual(approvedPurchaseLinks(env,true,article,article,[{...first,candidateLabel:'unknown'}]),[])
assert.deepEqual(approvedPurchaseLinks(env,true,article,article,[first,first]),[])
assert.deepEqual(approvedPurchaseLinks(env,true,{...article,category:'영화'},article,[first]),[])
assert.match(AFFILIATE_DISCLOSURE,/수수료/)
const component=readFileSync(new URL('../src/components/ads/PurchaseAffiliate.tsx',import.meta.url),'utf8')
assert.match(component,/rel="sponsored noopener noreferrer"/)
assert.doesNotMatch(component,/<iframe|<script|fetch\(/)
console.log('Affiliate approval, URL validation, preview suppression, rank neutrality and disclosure passed')
