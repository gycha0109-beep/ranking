import assert from 'node:assert/strict'
import {ensureHomepageShareMetadata} from '../src/lib/v2/cloudflare-home-share.mjs'
import {shellConfig,shellNoindex,shellTarget,serveShellSnapshot} from '../src/lib/v2/cloudflare-shell-snapshot.mjs'
const site='https://rankingwiki.example.test',db='https://db.example.test',buildId='fixture-build-id'
const env={RW_CF_SHELL_SNAPSHOTS:'1',RW_V2_ONLY:'1',RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',RW_DEPLOYMENT_ENV:'preview',NEXT_PUBLIC_SITE_URL:site,NEXT_PUBLIC_SUPABASE_URL:db}
const config=shellConfig(env)
const entries=new Map([['/__rw_snapshots/shell-home.json',JSON.stringify({schema:1,kind:'shell',path:'/',buildId,config,noindex:true})],['/__rw_snapshots/shell-home.snapshot','<html>fixture</html>']])
env.ASSETS={fetch:async req=>{const data=entries.get(new URL(req.url).pathname);return new Response(data,{status:data===undefined?404:200})}}
const req=(path,init={})=>new Request(site+path,init)
assert.equal(shellTarget(req('/?utm_source=threads&fbclid=test'),env)?.id,'home')
assert.equal(shellTarget(req('/v2?utm_medium=social&v=20261226'),env)?.id,'v2-home')
assert.equal(shellTarget(req('/?utm_source=threads&q=foo'),env),null)
assert.equal(shellTarget(req('/login?utm_source=threads'),env),null)
const got=await serveShellSnapshot(req('/'),env,buildId)
assert.equal(got.headers.get('x-rw-shell'),'hit')
assert.equal(got.headers.get('x-robots-tag'),'noindex, nofollow')
assert.match(got.headers.get('cache-control'),/no-store/)
assert.equal(await got.text(),'<html>fixture</html>')
assert.equal(await (await serveShellSnapshot(req('/',{method:'HEAD'}),env,buildId)).text(),'')
for(const path of ['/?q=foo','/login?next=/v2/mine','/login?error=not_authorized','/v2/mine','/v2/starter/rw001','/api/v2/posts','/__rw_snapshots/shell-home.snapshot'])assert.equal(shellTarget(req(path),env),null,path)
for(const header of ['cookie','authorization','rsc','next-router-state-tree','next-router-prefetch','next-url'])assert.equal(shellTarget(req('/',{headers:{[header]:'fixture'}}),env),null,header)
assert.equal(shellTarget(req('/',{headers:{Accept:'text/x-component'}}),env),null)
assert.equal(shellTarget(req('/',{method:'POST'}),env),null)
assert.equal(shellTarget(new Request('https://wrong.example.test/'),env),null)
assert.equal(await serveShellSnapshot(req('/'),env,'different-build'),null)
assert.equal(await serveShellSnapshot(req('/'),{...env,RW_CF_READ_ONLY_PREVIEW:'1'},buildId),null)
assert.equal(await serveShellSnapshot(req('/'),{...env,RW_V2_ONLY:'0'},buildId),null)
assert.equal(await serveShellSnapshot(req('/'),{...env,RW_DEPLOYMENT_ENV:'production'},buildId),null)
assert.equal(await serveShellSnapshot(req('/'),{...env,GOOGLE_SITE_VERIFICATION:'new'},buildId),null)
const native={...env,RW_CF_FAST_AUTH:'1'}
const nativeConfig=shellConfig(native)
entries.set('/__rw_snapshots/shell-login.json',JSON.stringify({schema:1,kind:'shell',path:'/login',buildId,config:nativeConfig,noindex:true}))
entries.set('/__rw_snapshots/shell-login.snapshot','<html>Login fixture</html>')
assert.equal((await serveShellSnapshot(req('/login?next=%2Fv2%2Fmine'),native,buildId)).headers.get('x-rw-shell'),'hit')
assert.equal(shellTarget(req('/login?next=%2Fv2%2Fmine'),env),null)
for(const path of ['/login?next=//evil.example','/login?next=https://evil.example','/login?next=%2F%5Cevil.example','/login?next=%2Fv2%2Fmine&next=%2F','/login?next=%2Fv2%2Fmine&error=not_authorized','/login?next=%2Fadmin','/login?next=%2Fv2%2F..%2Fadmin','/login?next=%2Fv2%2Fmine%3Fq%3Dx'])assert.equal(shellTarget(req(path),native),null,path)
const member={...native,RW_CF_MEMBER_SHELL_SNAPSHOTS:'1'}
const memberConfig=shellConfig(member)
entries.set('/__rw_snapshots/shell-mine.json',JSON.stringify({schema:1,kind:'shell',path:'/v2/mine',buildId,config:memberConfig,noindex:true}))
entries.set('/__rw_snapshots/shell-mine.snapshot','<html>Generic Mine</html>')
const authCookie='sb-db-auth-token.0=fixture; sb-db-auth-token.1=fixture; rw_v2_analytics_choice_v1=granted'
assert.equal((await serveShellSnapshot(req('/v2/mine',{headers:{Cookie:authCookie}}),member,buildId)).headers.get('x-rw-shell'),'hit')
assert.equal((await serveShellSnapshot(req('/v2/mine'),member,buildId)).headers.get('x-rw-shell'),'hit')
assert.equal(shellTarget(req('/v2/mine',{headers:{Cookie:'sb-other-auth-token=foo'}}),member),null)
assert.equal(shellTarget(req('/v2/mine',{headers:{Cookie:authCookie+'; __prerender_bypass=foo'}}),member),null)
assert.equal(shellTarget(req('/v2/mine',{headers:{Cookie:authCookie}}),native),null)
assert.equal(shellTarget(req('/v2/mine',{headers:{Cookie:authCookie}}),{...member,RW_CF_READ_ONLY_PREVIEW:'1'}),null)
for(const path of ['/admin','/me','/v2/review','/v2/edit/a','/v2/profile/a','/v2/post/a/b','/v2/create-starter/rw001','/v2/mine?q=anything'])assert.equal(shellTarget(req(path,{headers:{Cookie:authCookie}}),member),null,path)
const prod={...config,deployment:'production'}
assert.equal(shellNoindex('/',prod),false);assert.equal(shellNoindex('/login',prod),true)
assert.equal(shellNoindex('/v2',prod),true);assert.equal(shellNoindex('/',{...prod,readOnlyPreview:true}),true)
console.log('PASS exact-build, environment, anonymous shell hit, noindex, HEAD, query/next, RSC, cookie, private and wrong origin guards')

let inserted='',selectors=[]
const original=globalThis.HTMLRewriter
try {
  globalThis.HTMLRewriter=class {on(selector,handler){selectors.push(selector);if(selector==='head')handler.element({prepend(markup){inserted=markup}});return this}transform(response){return response}}
  const response=new Response('<html><head></head><body>fixture</body></html>',{headers:{'Content-Type':'text/html'}}),shareEnv={RW_DEPLOYMENT_ENV:'production',NEXT_PUBLIC_SITE_URL:site}
  ensureHomepageShareMetadata(req('/?utm_source=threads'),shareEnv,response)
  assert.match(inserted,/property="og:image" content="https:\/\/rankingwiki\.example\.test\/rankingwiki-og\.jpg"/)
  assert.match(inserted,/property="og:image:width" content="1200"/)
  assert.match(inserted,/property="og:image:height" content="630"/)
  assert.equal(selectors.length,3)
  selectors=[]
  ensureHomepageShareMetadata(req('/v2/starter/rw001'),shareEnv,response)
  ensureHomepageShareMetadata(req('/',{headers:{rsc:'1'}}),shareEnv,response)
  assert.deepEqual(selectors,[])
} finally {if(original)globalThis.HTMLRewriter=original;else delete globalThis.HTMLRewriter}
