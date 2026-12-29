import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const hooks=registerHooks({resolve(s,c,next){
 if(s.startsWith('.')&&!/\.[cm]?[jt]sx?$/.test(s)&&c.parentURL?.includes('/src/lib/'))return next(s+'.ts',c)
 return next(s,c)
}})
const {serveCloudflareMemberApi}=await import('../src/lib/v2/cloudflare-member-api.ts')
const env={RW_V2_ONLY:'1',RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',
 NEXT_PUBLIC_SITE_URL:'https://ranking.example',NEXT_PUBLIC_SUPABASE_URL:'https://database.example',
 NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon-fixture',SUPABASE_SERVICE_ROLE_KEY:'secret-fixture'}
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt=(expires,subject)=>b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:subject,role:'authenticated',exp:expires,session_id:'fixture'})+'.fixture-signature'
const now=Math.floor(Date.now()/1000)
const id='12345678-1234-1234-1234-123456789abc'
const user={id,aud:'authenticated',role:'authenticated',email:'fixture@example.invalid',created_at:'2026-12-24T00:00:00Z',app_metadata:{provider:'email'},user_metadata:{},is_anonymous:false}
const token=jwt(now+3600,id), expired=jwt(now-3600,id), refreshed=jwt(now+7200,id)
const cookie=(access,exp=now+3600)=>'sb-database-auth-token=base64-'+b64({access_token:access,refresh_token:'refresh-fixture',expires_in:3600,expires_at:exp,token_type:'bearer',user})
const requests=[]
let deny=false,anonymous=false,publicHandle=null
async function read(input,init){
 const r=new Request(input,init)
 const url=new URL(r.url), auth=r.headers.get('authorization')
 const body=r.method==='POST'&&r.headers.get('content-type')?.includes('json')?await r.json():null
 requests.push({path:url.pathname,auth,body,apikey:r.headers.get('apikey')})
 assert.equal(url.host,'database.example')
 assert.notEqual(auth,'Bearer secret-fixture','never use admin key for user data')
 if(url.pathname==='/auth/v1/user'){
   if(deny||(![token,refreshed].includes(auth?.replace('Bearer ',''))))return Response.json({code:'bad_jwt',message:'Invalid session'},{status:401})
   return Response.json({...user,is_anonymous:anonymous})
 }
 if(url.pathname==='/auth/v1/token'){
   assert.equal(url.searchParams.get('grant_type'),'refresh_token')
   assert.equal(body.refresh_token,'refresh-fixture')
   return Response.json({access_token:refreshed,refresh_token:'refresh-fixture-2',expires_in:7200,expires_at:now+7200,token_type:'bearer',user})
 }
 if(url.pathname.startsWith('/rest/v1/rpc/')){
   if(url.pathname.endsWith('v2_member_public_covers')){assert.equal(auth,'Bearer anon-fixture');assert.equal(r.headers.get('apikey'),'anon-fixture');assert.deepEqual(body,{p_versions:[id]});return Response.json({[id]:'12345678-1234-1234-1234-123456789abd'})}
   assert.ok(auth==='Bearer '+token||auth==='Bearer '+refreshed)
   assert.equal(r.headers.get('apikey'),'anon-fixture')
   if(url.pathname.endsWith('v2_my_author_identity'))return Response.json({handle:publicHandle,display_name:'Fixture author'})
   if(url.pathname.endsWith('v2_get_my_draft'))return Response.json({id,body:'owner fixture'})
   if(url.pathname.endsWith('v2_create_post'))return Response.json(id)
   if(url.pathname.endsWith('v2_ensure_author_identity'))return Response.json({handle:'fixture'})
   if(url.pathname.endsWith('v2_review_publication'))return Response.json({code:'42501',message:'not moderator'},{status:400})
   return Response.json([])
 }
 throw Error('unexpected path '+url.pathname)
}
const app=(path,init={},override={})=>serveCloudflareMemberApi(new Request(env.NEXT_PUBLIC_SITE_URL+path,init),{...env,...override},read)
const headers={cookie:cookie(token)}
let r=await app('/api/v2/media-covers?versions='+id,{headers},{RW_V2_MEMBER_MEDIA:'1'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{data:{[id]:'12345678-1234-1234-1234-123456789abd'}});assert.equal(requests.at(-1).auth,'Bearer anon-fixture')
r=await app('/api/v2/posts',{headers})
assert.equal(r.status,200);assert.deepEqual(await r.json(),{data:[]})
assert.ok(requests.some(r=>r.path==='/auth/v1/user'&&r.auth==='Bearer '+token))
assert.ok(requests.some(r=>r.path.endsWith('v2_list_my_posts')&&r.auth==='Bearer '+token))
r=await app('/api/v2/me/identity',{headers});assert.equal(r.status,200)
const beforeAuthor=await r.json();assert.equal(beforeAuthor.data.handle,null);assert.match(beforeAuthor.data.recovery_key,/^[a-f0-9]{64}$/)
assert.ok(!JSON.stringify(beforeAuthor).includes(id),'no raw user UUID in recovery response')
assert.match(r.headers.get('cache-control'),/private.*no-store/)
publicHandle='fixture'
r=await app('/api/v2/me/identity',{headers});assert.equal(r.status,200);assert.equal((await r.json()).data.recovery_key,beforeAuthor.data.recovery_key)
r=await app('/api/v2/me/identity');assert.equal(r.status,401);assert.equal((await r.json()).data,undefined)
r=await app('/api/v2/posts/'+id+'/draft',{headers});assert.equal(r.status,200);assert.equal((await r.json()).data.body,'owner fixture')
r=await app('/api/v2/posts',{headers:{cookie:cookie(expired,now-3600)}})
assert.equal(r.status,200)
assert.match(r.headers.get('cache-control'),/private.*no-store/)
assert.ok(r.headers.getSetCookie().some(c=>c.startsWith('sb-database-auth-token=')))
assert.ok(requests.some(r=>r.path==='/auth/v1/token'))
assert.ok(requests.some(r=>r.path.endsWith('v2_list_my_posts')&&r.auth==='Bearer '+refreshed))
for(const input of [{},{headers:{authorization:'Bearer '+token}},{headers:{cookie:'sb-database-auth-token=invalid'}}]){
 const n=requests.length;r=await app('/api/v2/posts',input);assert.equal(r.status,401)
 assert.ok(requests.slice(n).every(x=>!x.path.startsWith('/rest/v1/rpc/')))
}
for(const state of ['deny','anonymous']){
 deny=state==='deny';anonymous=state==='anonymous'
 const n=requests.length;r=await app('/api/v2/posts',{headers});assert.equal(r.status,401)
 assert.ok(requests.slice(n).every(x=>!x.path.startsWith('/rest/v1/rpc/')))
}
deny=false;anonymous=false
const mutation={method:'POST',headers:{...headers,origin:env.NEXT_PUBLIC_SITE_URL,'content-type':'application/json','idempotency-key':'fixture-idempotency'},body:JSON.stringify({slug:'fixture'})}
r=await app('/api/v2/posts',mutation);assert.equal(r.status,201)
assert.deepEqual(requests.slice(-3).map(x=>x.path),['/auth/v1/user','/rest/v1/rpc/v2_ensure_author_identity','/rest/v1/rpc/v2_create_post'])
assert.deepEqual(requests.at(-1).body,{p_slug:'fixture',p_request_key:'fixture-idempotency',p_fork_version:null})
for(const override of [
 {headers:{...mutation.headers,origin:'https://evil.example'}},
 {headers:{...mutation.headers,'sec-fetch-site':'cross-site'}},
 {headers:{...mutation.headers,'content-type':'text/plain'}},
 {headers:{...mutation.headers,'idempotency-key':''+('x'.repeat(129))}},
 {body:'not json'},
 {body:'x'.repeat(128*1024+1)}
]){
 const n=requests.length;r=await app('/api/v2/posts',{...mutation,...override})
 assert.ok([403,415,422,413].includes(r.status),String(r.status));assert.equal(requests.length,n)
}
const duplicateDraft={title:'Fixture',criteria_text:'Fixture comparison',body:'',locale:'ko-KR',visibility:'private',entries:[{item_id:id,label:'일본 음식'},{proposal_id:'12345678-1234-1234-1234-123456789abd',label:'  일본   음식 '}]}
const n=requests.length
r=await app('/api/v2/posts/'+id+'/draft',{method:'PUT',headers:{...mutation.headers,'if-match':'0'},body:JSON.stringify(duplicateDraft)})
assert.equal(r.status,422);assert.equal(requests.length,n,'reject duplicates before RPC')
r=await app('/api/v2/moderation/publications/'+id,{method:'PUT',headers:{...mutation.headers},body:JSON.stringify({approve:true})})
assert.equal(r.status,403);assert.equal((await r.json()).error,'FORBIDDEN')
assert.equal(await app('/api/v2/posts',{}, {RW_CF_READ_ONLY_PREVIEW:'1'}),null)
assert.equal(await app('/api/v2/analytics',{method:'POST'}),null)
assert.equal(await app('/api/v2/browse',{}, {RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED:'1'}),null)
assert.equal(await app('/api/v2/posts/',{}),null)
hooks.deregister()
console.log('Native member dispatcher passed: real SSR SDK cookie session/refresh against isolated mock, identity verification, unauthorized denial, idempotency, origin/size/JSON bounds, moderator RLS error mapping and special-route fallback')
