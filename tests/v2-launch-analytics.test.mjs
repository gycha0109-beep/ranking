import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { acquisitionChannel, parseAnalyticsEvent, publicArticleId } from '../src/lib/v2/launch-analytics-contract.ts'
import { analyticsSameOrigin, analyticsToken, analyticsVisitorHash, matchesSignupProof, signupProof, v2AnalyticsConfig } from '../src/lib/v2/launch-analytics-server.ts'

const base='https://ranking.example'
const page=base+'/v2/starter/rw001'
const secret='a1'.repeat(32)
const env={RANKINGWIKI_V2_ENABLED:'1',RW_V2_ANALYTICS_ENABLED:'1',VERCEL_ENV:'production',RW_V2_ANALYTICS_SECRET:secret,RW_V2_ANALYTICS_ORIGIN:base}
const t=Date.UTC(2026,11,20,0,0,0)
const id='77841903-7c22-415a-bae4-8dec9f2dff43'

test('default, preview, invalid origins, and missing secrets all fail closed',()=>{
  assert.deepEqual(v2AnalyticsConfig(env),{origin:base,secret})
  assert.deepEqual(v2AnalyticsConfig({...env,VERCEL_ENV:undefined,RW_DEPLOYMENT_ENV:'production'}),{origin:base,secret})
  assert.equal(v2AnalyticsConfig({...env,RW_DEPLOYMENT_ENV:'preview'}),null)
  for(const changed of [{RANKINGWIKI_V2_ENABLED:'0'},{RW_V2_ANALYTICS_ENABLED:'0'},{VERCEL_ENV:'preview'},{RW_V2_VISUAL_PREVIEW:'1'},{RW_V2_ANALYTICS_SECRET:''},{RW_V2_ANALYTICS_ORIGIN:base+'/'},{RW_V2_ANALYTICS_ORIGIN:'http://ranking.example'}]) assert.equal(v2AnalyticsConfig({...env,...changed}),null)
})
test('an origin header cannot paper over a preview or third-party fetch',()=>{
  assert.equal(analyticsSameOrigin(base,base,base,'same-origin'),true)
  assert.equal(analyticsSameOrigin(base,base,base,'cross-site'),false)
  assert.equal(analyticsSameOrigin('https://preview.example',base,base,'same-origin'),false)
  assert.equal(analyticsSameOrigin(base,'https://preview.example',base,'same-origin'),false)
})
test('only approved event-shaped fields are emitted',()=>{
  assert.deepEqual(parseAnalyticsEvent({event:'article_view',articleId:'rw600'}),{event:'article_view',articleId:'RW600'})
  assert.deepEqual(parseAnalyticsEvent({event:'ranking_created'}),{event:'ranking_created'})
  assert.deepEqual(parseAnalyticsEvent({event:'link_copied'}),{event:'link_copied'})
  assert.deepEqual(parseAnalyticsEvent({event:'civic_participation'}),{event:'civic_participation'})
  for(const value of [
    null,[],{event:'signup_requested'},{event:'signup_confirmed'},
    {event:'article_view',articleId:'RW601'},{event:'article_view'},
    {event:'link_copied',articleId:'RW042?x=test@example.org'},
    {event:'ranking_created',body:'not stored'}, {event:'civic_participation',topicId:id},
    {event:'visit',channel:'bad@example.org'}, {event:'visit',channel:'google',referrer:'https://google.com/secret'},
  ]) assert.equal(parseAnalyticsEvent(value),null)
  assert.equal(publicArticleId('RW000'),null)
  assert.equal(publicArticleId('/v2/starter/rw001'),null)
})
test('the referrer and query are reduced to a non-identifying channel; spoofed names do not match',()=>{
  assert.equal(acquisitionChannel(page+'?utm_source=threads&q=test@example.org','https://google.com/search?secret=foo'),'threads')
  assert.equal(acquisitionChannel(page+'?utm_source=test@example.org','https://search.naver.com/search.naver?q=test@example.org'),'naver')
  assert.equal(acquisitionChannel(page,'https://www.google.co.kr/search?q=test%40example.org'),'google')
  assert.equal(acquisitionChannel(page,'https://www.google.co.kr.attacker.example/search'),'other_referral')
  assert.equal(acquisitionChannel(page,'https://www.reddit.com/r/foo/comments/xyz'),'community')
  assert.equal(acquisitionChannel(page,base+'/v2'),null)
  assert.equal(acquisitionChannel(page,''),'direct')
})
test('opt-in token tampering, expired identifiers, replay across keys, and raw UUIDs are rejected',()=>{
  const token=analyticsToken(secret,t,id), current=analyticsVisitorHash(token,secret,t)
  assert.match(current,/^[a-f0-9]{64}$/)
  assert.notEqual(current,id)
  assert.equal(current,analyticsVisitorHash(token,secret,t+60000))
  assert.equal(analyticsVisitorHash(token+'a',secret,t),null)
  assert.equal(analyticsVisitorHash(token,secret,t+30*24*60*60*1000),null)
  assert.equal(analyticsVisitorHash(token,secret,t-1),null)
  assert.equal(analyticsVisitorHash(token,'a2'.repeat(32),t),null)
  assert.equal(analyticsVisitorHash(id,secret,t),null)
  assert.equal(analyticsVisitorHash(token+'.untrusted',secret,t),null)
})
test('delayed signup proof is browser-bound and auth-user-bound',()=>{
  const visitor=analyticsVisitorHash(analyticsToken(secret,t,id),secret,t)
  const proof=signupProof(secret,visitor,id)
  assert.notEqual(proof,id)
  assert.equal(matchesSignupProof(proof,secret,visitor,id),true)
  assert.equal(matchesSignupProof(proof,secret,'a'.repeat(64),id),false)
  assert.equal(matchesSignupProof(proof,secret,visitor,'a-different-user'),false)
})
test('the handler checks consent before database record and does not contain a Google or ads beacon',()=>{
  const route=readFileSync('src/app/api/v2/analytics/route.ts','utf8')
  const ui=readFileSync('src/components/telemetry/V2LaunchAnalytics.tsx','utf8')
  assert.ok(route.indexOf("request.cookies.get(V2_CHOICE_COOKIE)?.value!=='granted'") < route.indexOf(".rpc('v2_launch_analytics_record_v1'"))
  assert.ok(route.indexOf("x-rankingwiki-production-e2e") < route.indexOf('readSmallJson(request)'))
  assert.match(route,/reader\.cancel\(\)/)
  assert.match(route,/v2_launch_analytics_forget_v1/)
  assert.doesNotMatch(ui,/https?:\/\/|gtag|googletagmanager|dataLayer/)
  assert.match(ui,/허용하지 않음/)
  assert.match(ui,/동의 철회/)
})