import assert from 'node:assert/strict'
import { adsensePublisher, adsenseArticleConfig, adsenseSellerLine } from '../src/lib/v2/adsense-config.ts'

const ready={VERCEL_ENV:'production',RW_ADSENSE_PUBLISHER_ID:'ca-pub-1234567890123456',RW_ADSENSE_ARTICLE_SLOT:'1234567890',RW_ADSENSE_REVIEWED_ARTICLE_IDS:'RW001,rw002',RW_ADSENSE_CONSENT_READY:'1',RW_ADSENSE_SERVING_ENABLED:'1'}
assert.equal(adsensePublisher({}),null)
assert.equal(adsensePublisher({...ready,VERCEL_ENV:undefined,RW_DEPLOYMENT_ENV:'production'}),ready.RW_ADSENSE_PUBLISHER_ID)
assert.equal(adsensePublisher({...ready,RW_DEPLOYMENT_ENV:'preview'}),null)
assert.equal(adsenseArticleConfig({...ready,RW_DEPLOYMENT_ENV:'preview'},'rw001',true),null)
assert.equal(adsensePublisher({...ready,VERCEL_ENV:'preview'}),null)
assert.equal(adsensePublisher({...ready,RW_ADSENSE_PUBLISHER_ID:'bad'}),null)
assert.equal(adsenseArticleConfig(ready,'rw001',true)?.slot,'1234567890')
assert.equal(adsenseArticleConfig(ready,'rw002',true)?.publisher,'ca-pub-1234567890123456')
assert.equal(adsenseArticleConfig(ready,'rw003',true),null)
assert.equal(adsenseArticleConfig(ready,'rw001',false),null)
for(const overrides of [{RW_ADSENSE_SERVING_ENABLED:'0'},{RW_ADSENSE_CONSENT_READY:'0'},{VERCEL_ENV:'preview'},{RW_V2_VISUAL_PREVIEW:'1'},{RW_FIXTURE_KONG:'fixture'},{RW_ADSENSE_ARTICLE_SLOT:'bad'}]){
  assert.equal(adsenseArticleConfig({...ready,...overrides},'rw001',true),null)
}
assert.equal(adsenseSellerLine('ca-pub-1234567890123456'),'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n')
assert.equal(adsenseSellerLine('invalid'),'')
console.log('AdSense dormant, preview and approval boundaries verified.')
