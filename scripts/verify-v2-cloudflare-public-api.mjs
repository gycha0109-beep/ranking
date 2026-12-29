import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
const hooks=registerHooks({resolve(specifier,ctx,next){
  if(specifier.startsWith('.')&&!/\.[cm]?[jt]sx?$/.test(specifier))return next(specifier+'.ts',ctx)
  return next(specifier,ctx)
}})
const {serveCloudflarePublicApi,serveCloudflareSitemap}=await import('../src/lib/v2/cloudflare-public-api.ts')
const {starterArticleIdManifest}=await import('../src/lib/v2/starter-article-id-manifest.ts')
const catalog=JSON.parse(readFileSync(new URL('../src/app/v2/[[...screen]]/starter-content.json',import.meta.url),'utf8'))
assert.deepEqual(starterArticleIdManifest,catalog.map(x=>x.id.toLowerCase()))
assert.equal(starterArticleIdManifest.length,600)
const env={RW_V2_ONLY:'1',RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',
 RW_DEPLOYMENT_ENV:'production',RW_V2_SEARCH_INDEX_ENABLED:'1',NEXT_PUBLIC_SITE_URL:'https://ranking.example',
 NEXT_PUBLIC_SUPABASE_URL:'https://database.example',NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon-test',SUPABASE_SERVICE_ROLE_KEY:'secret-test'}
const calls=[]
let nextResult
async function read(url,init){
 const name=new URL(url).pathname.split('/').at(-1)
 calls.push({name,body:JSON.parse(init.body),headers:new Headers(init.headers)})
 assert.equal(init.method,'POST')
 assert.equal(init.redirect,'error')
 assert.equal(new URL(url).host,'database.example')
 if(nextResult!==undefined){const r=nextResult;nextResult=undefined;return r}
 if(name==='v2_author_labels')return Response.json({author123:'공개 닉네임','rw-0123456789abcdef01234567890':'<bad>'})
 if(name==='v2_browse')return Response.json({posts:[{handle:'author123'},{handle:'rw-0123456789abcdef01234567890'}],topics:[]})
 if(name==='v2_starter_search')return Response.json({items:[],total:600})
 if(name==='v2_home_visuals')return Response.json({items:[]})
 if(name==='v2_starter_recommendation_count')return Response.json(0)
 return Response.json({id:'RW001'})
}
const req=(path,init)=>new Request(env.NEXT_PUBLIC_SITE_URL+path,init)
const api=(path,overrides={},init)=>serveCloudflarePublicApi(req(path,init),{...env,...overrides},read)
let r=await api('/api/v2/starter?q=abc&category=film&kind='+encodeURIComponent('편집')+'&offset=3&limit=5')
assert.equal(r.status,200)
assert.equal(r.headers.get('cache-control'),'no-store')
assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow')
assert.equal(r.headers.get('x-frame-options'),'DENY')
assert.deepEqual(await r.json(),{data:{items:[],total:600}})
assert.deepEqual(calls.at(-1).body,{p_query:'abc',p_category:'film',p_kind:'편집',p_offset:3,p_limit:5})
assert.equal(calls.at(-1).headers.get('authorization'),'Bearer anon-test')
assert.equal(calls.at(-1).headers.get('content-profile'),'public')
for(const query of ['?limit=31','?limit=0','?offset=-1','?offset=10001','?limit=1.5','?kind=other','?q='+('x'.repeat(201)),'?category='+('x'.repeat(81))]){
 const n=calls.length; r=await api('/api/v2/starter'+query)
 assert.equal(r.status,422);assert.deepEqual(await r.json(),{error:'INVALID_INPUT'});assert.equal(calls.length,n)
}
r=await api('/api/v2/starter', {RW_V2_STARTER_DB_READS:'0'});assert.equal(r.status,404)
r=await api('/api/v2/browse', {RANKINGWIKI_V2_ENABLED:'0'});assert.equal(r.status,404)
r=await api('/api/v2/browse?q=example');assert.equal(r.status,200)
const browse=await r.json()
assert.equal(browse.data.posts[0].display_name,'공개 닉네임')
assert.equal(browse.data.posts[1].display_name,'랭킹위키 회원')
assert.deepEqual(calls.at(-2).body,{p_query:'example',p_limit:24})
assert.equal(calls.at(-2).headers.get('authorization'),'Bearer anon-test')
assert.equal(calls.at(-1).name,'v2_author_labels');assert.equal(calls.at(-1).headers.get('authorization'),'Bearer secret-test')
assert.doesNotMatch(JSON.stringify(browse),/secret-test|anon-test/)
r=await api('/api/v2/starter/RW001');assert.equal(r.status,200);assert.deepEqual(calls.at(-1).body,{p_id:'RW001'})
for(const [path,name] of [['reference-related','v2_starter_reference_related'],['recommendation','v2_starter_recommendation_count'],['comments','v2_starter_list_comments'],['citizen-topic','v2_starter_citizen_topic'],['posts','v2_starter_reader_posts']]){
 r=await api('/api/v2/starter/rw001/'+path);assert.equal(r.status,200);assert.equal(calls.at(-1).name,name)
}
for(const suffix of ['recommendation-state','bookmark','my-comments']){
 const count=calls.length;r=await api('/api/v2/starter/rw001/'+suffix);assert.equal(r.status,401);assert.deepEqual(await r.json(),{error:'AUTH_REQUIRED'});assert.equal(calls.length,count)
}
const id='12345678-1234-1234-1234-123456789abc'
r=await api('/api/v2/home-visuals?versions='+id+','+id+'&topics='+id);assert.deepEqual(calls.at(-1).body,{p_versions:[id],p_topics:[id]})
r=await api('/api/v2/home-visuals?versions=invalid');assert.equal(r.status,422)
const cover='12345678-1234-1234-1234-123456789abd',enabled={RW_V2_MEMBER_MEDIA:'1'}
let before=calls.length;r=await api('/api/v2/media-covers?versions='+id);assert.equal(r.status,404);assert.equal(calls.length,before)
nextResult=Response.json({[id]:cover})
r=await api('/api/v2/media-covers?versions='+id+','+id.toUpperCase(),enabled)
assert.equal(r.status,200);assert.deepEqual(await r.json(),{data:{[id]:cover}})
assert.equal(calls.at(-1).name,'v2_member_public_covers');assert.deepEqual(calls.at(-1).body,{p_versions:[id]});assert.equal(calls.at(-1).headers.get('authorization'),'Bearer anon-test');assert.equal(r.headers.get('cache-control'),'no-store')
for(const query of ['?versions=bad','?versions='+id+'&versions='+id,'?versions='+Array(25).fill(id).join(',')]){
 before=calls.length;r=await api('/api/v2/media-covers'+query,enabled);assert.equal(r.status,422);assert.equal(calls.length,before)
}
before=calls.length;r=await api('/api/v2/media-covers?versions='+id,{...enabled,RW_CF_READ_ONLY_PREVIEW:'1'});assert.equal(r.status,404);assert.equal(calls.length,before)

r=await api('/api/v2/starter/rw001',{}, {method:'HEAD'});assert.equal(r.status,200);assert.equal(await r.text(),'')
nextResult=Response.json(null);r=await api('/api/v2/starter/rw999');assert.equal(r.status,404)
for(const [code,status] of [['42501',403],['P0002',404],['23505',409],['22P02',422],['unknown',500]]){
 nextResult=Response.json({code},{status:400});r=await api('/api/v2/starter/rw001');assert.equal(r.status,status)
}
for(const [path,overrides,init] of [
 ['/api/v2/browse',{},{headers:{cookie:'sb-test=x'}}],['/api/v2/browse',{},{headers:{authorization:'Bearer x'}}],
 ['/api/v2/browse',{},{method:'POST'}],['/api/v2/browse',{RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED:'1'}],
 ['/api/v2/starter/rw001/recommendation',{},{method:'PUT'}],['/api/v2/starter/rw001/bookmark',{},{headers:{cookie:'sb-test=x'}}],
 ['/api/v2/starter/bookmarks',{}],['/api/v2/posts',{}],['/api/v2/starter/%72w001',{}],
 ['/api/v2/starter/RW001',{},{headers:{rsc:'1'}}]
]){
 const count=calls.length; assert.equal(await api(path,overrides,init),null);assert.equal(calls.length,count)
}
r=await serveCloudflareSitemap(req('/sitemap.xml'),env,read)
assert.equal(r.status,200);assert.equal((await r.text()).match(/<loc>/g).length,601)
assert.deepEqual(calls.at(-1).body,{p_limit:1})
nextResult=Response.json({total:599});r=await serveCloudflareSitemap(req('/sitemap.xml'),env,read)
assert.equal((await r.text()).match(/<loc>/g).length,1)
nextResult=Response.json({code:'failed'},{status:500});r=await serveCloudflareSitemap(req('/sitemap.xml'),env,read)
assert.equal((await r.text()).match(/<loc>/g).length,1)
for(const overrides of [{RW_DEPLOYMENT_ENV:'preview'},{RW_CF_READ_ONLY_PREVIEW:'1'},{NEXT_PUBLIC_SITE_URL:'https://different.example'}]){
 const count=calls.length;r=await serveCloudflareSitemap(req('/sitemap.xml'),{...env,...overrides},read)
 assert.doesNotMatch(await r.text(),/<loc>/);assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');assert.equal(calls.length,count)
}
r=await serveCloudflareSitemap(req('/sitemap.xml'),{...env,RW_V2_SEARCH_INDEX_ENABLED:'0'},read)
assert.equal((await r.text()).match(/<loc>/g).length,1)
assert.equal(await serveCloudflareSitemap(req('/sitemap.xml'),{...env,RW_V2_ONLY:'0'},read),null)
hooks.deregister()
console.log('Cloudflare public API and sitemap contracts pass: exact routes, bounds, status, credential isolation, public label formatting, fail-closed sitemap and private-state denial.')
