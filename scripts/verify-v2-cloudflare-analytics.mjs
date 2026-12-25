import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const hooks=registerHooks({resolve(s,c,next){if(s.startsWith('.')&&!/\.[cm]?[jt]sx?$/.test(s)&&c.parentURL?.includes('/src/lib/'))return next(s+'.ts',c);return next(s,c)}})
const {serveCloudflareAnalytics}=await import('../src/lib/v2/cloudflare-analytics.ts')
const {V2_CHOICE_COOKIE,V2_VISITOR_COOKIE,V2_PENDING_SIGNUP_COOKIE}=await import('../src/lib/v2/launch-analytics-contract.ts')
const {analyticsVisitorHash,analyticsToken}=await import('../src/lib/v2/launch-analytics-server.ts')
const env={RW_DEPLOYMENT_ENV:'production',RANKINGWIKI_V2_ENABLED:'1',RW_V2_ANALYTICS_ENABLED:'1',
 RW_V2_ANALYTICS_SECRET:'ab'.repeat(32),RW_V2_ANALYTICS_ORIGIN:'https://ranking.example',NEXT_PUBLIC_SUPABASE_URL:'https://database.example',
 NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon-fixture',SUPABASE_SERVICE_ROLE_KEY:'secret-fixture'}
const calls=[]
let fail=false
async function read(input,init){
 const req=new Request(input,init),url=new URL(req.url)
 const body=req.method==='POST'?await req.json():null
 calls.push({path:url.pathname,auth:req.headers.get('authorization'),body,apikey:req.headers.get('apikey')})
 if(url.pathname==='/auth/v1/user')return Response.json({id:'12345678-1234-1234-1234-123456789abc',email:'qa@example.com',app_metadata:{telemetry_class:'qa_internal'},aud:'authenticated',role:'authenticated',created_at:'2026-12-24T00:00:00Z',user_metadata:{}})
 assert.ok(url.pathname.startsWith('/rest/v1/rpc/v2_launch_analytics_'))
 assert.equal(req.headers.get('authorization'),'Bearer secret-fixture')
 assert.equal(req.headers.get('apikey'),'secret-fixture')
 return new Response(null,{status:fail?500:204})
}
const app=(body,headers={},overrides={})=>serveCloudflareAnalytics(new Request(env.RW_V2_ANALYTICS_ORIGIN+'/api/v2/analytics',{
 method:'POST',headers:{origin:env.RW_V2_ANALYTICS_ORIGIN,'content-type':'application/json','sec-fetch-site':'same-origin',...headers},body:typeof body==='string'?body:JSON.stringify(body)
}),{...env,...overrides},read)
let r=await app({event:'visit',channel:'direct'});assert.equal(r.status,204);assert.equal(calls.length,0)
r=await app({consent:'granted'});assert.equal(r.status,204);assert.equal(calls.length,0)
const c=r.headers.getSetCookie()
assert.ok(c.some(x=>x.startsWith(V2_CHOICE_COOKIE+'=granted;')&&x.includes('Secure')&&x.includes('SameSite=Lax')))
const visitor=c.find(x=>x.startsWith(V2_VISITOR_COOKIE+'='))
assert.ok(visitor.includes('HttpOnly')&&visitor.includes('Secure')&&visitor.includes('Path=/'))
const token=visitor.split(';')[0].split('=')[1], visitorHash=analyticsVisitorHash(token,env.RW_V2_ANALYTICS_SECRET)
assert.ok(visitorHash)
const cookie=V2_CHOICE_COOKIE+'=granted; '+V2_VISITOR_COOKIE+'='+token
r=await app({event:'visit',channel:'google'},{cookie});assert.equal(r.status,204)
assert.deepEqual(calls.at(-1).body,{p_visitor:visitorHash,p_event:'visit',p_article:null,p_channel:'google'})
r=await app({event:'article_view',articleId:'rw001'},{cookie});assert.deepEqual(calls.at(-1).body,{p_visitor:visitorHash,p_event:'article_view',p_article:'RW001',p_channel:null})
for(const body of [{event:'visit',channel:'google',url:'private'},{event:'article_view',articleId:'RW999'},{event:'signup_confirmed'},'x'.repeat(513)]){
 const n=calls.length;r=await app(body,{cookie});assert.equal(r.status,422);assert.equal(calls.length,n)
}
for(const headers of [{cookie,origin:'https://foreign.example'},{cookie,'sec-fetch-site':'cross-site'},{cookie,'x-rankingwiki-production-e2e':'readonly-v1'},{cookie:V2_CHOICE_COOKIE+'=granted; '+V2_VISITOR_COOKIE+'=bad'}]){
 const n=calls.length;r=await app({event:'visit',channel:'google'},headers);assert.ok([204,404].includes(r.status));assert.equal(calls.length,n)
}
r=await app({consent:'granted'},{cookie});assert.ok(r.headers.getSetCookie().every(x=>!x.startsWith(V2_VISITOR_COOKIE+'=')))
// Known QA member is excluded through authoritative getUser, not client claims.
const now=Math.floor(Date.now()/1000), b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:'12345678-1234-1234-1234-123456789abc',role:'authenticated',exp:now+3600})+'.fixture'
const authCookie='sb-database-auth-token=base64-'+b64({access_token:jwt,refresh_token:'refresh-fixture',expires_in:3600,expires_at:now+3600,token_type:'bearer',user:{id:'fixture'}})
let n=calls.length;r=await app({event:'visit',channel:'google'},{cookie:cookie+'; '+authCookie});assert.equal(r.status,204)
assert.ok(calls.slice(n).every(x=>!x.path.includes('/rpc/')))
r=await app({consent:'denied'},{cookie});assert.equal(r.status,204);assert.equal(calls.at(-1).path,'/rest/v1/rpc/v2_launch_analytics_forget_v1')
assert.deepEqual(calls.at(-1).body,{p_visitor:visitorHash})
for(const name of [V2_VISITOR_COOKIE,V2_PENDING_SIGNUP_COOKIE])assert.ok(r.headers.getSetCookie().some(x=>x.startsWith(name+'=;')&&x.includes('Max-Age=0')))
fail=true;r=await app({consent:'denied'},{cookie});assert.equal(r.status,202)
r=await app({event:'visit',channel:'google'},{cookie});assert.equal(r.status,503)
n=calls.length;r=await app({event:'visit',channel:'google'},{cookie},{RW_V2_ANALYTICS_ENABLED:'0'});assert.equal(r.status,404);assert.equal(calls.length,n)
assert.equal(await app({event:'visit',channel:'google'},{cookie},{RW_CF_READ_ONLY_PREVIEW:'1'}),null)
hooks.deregister()
console.log('Native analytics parity passed: consent/token gates, exact closed event projection, QA exclusion, revocation/deletion, expiry, origin checks and no-store cookies')
