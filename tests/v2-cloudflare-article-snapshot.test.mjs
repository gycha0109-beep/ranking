import assert from 'node:assert/strict'
import {serveArticleSnapshot,sha256Hex,snapshotTarget} from '../src/lib/v2/cloudflare-article-snapshot.ts'
const site='https://rankingwiki.example.test',db='https://db.example.test'
const raw=JSON.stringify({id:'RW001',title:'Public Article'})
const manifest={schema:1,id:'rw001',siteOrigin:site,databaseOrigin:db,indexable:false,deployment:'preview',digest:await sha256Hex(raw)}
const assets=new Map([
  ['/__rw_snapshots/rw001.json',JSON.stringify(manifest)],
  ['/__rw_snapshots/rw001.snapshot','<html>Public Article</html>'],
  ['/__rw_snapshots/rw001.png','image bytes']
])
const env={NEXT_PUBLIC_SITE_URL:site,NEXT_PUBLIC_SUPABASE_URL:db,NEXT_PUBLIC_SUPABASE_ANON_KEY:'fixture-anon',RW_CF_ARTICLE_SNAPSHOTS:'1',RW_DEPLOYMENT_ENV:'preview',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',RANKINGWIKI_V2_ENABLED:'1',ASSETS:{fetch:async r=>{const data=assets.get(new URL(r.url).pathname);return new Response(data,{status:data===undefined?404:200})}}}
const make=(path,options={})=>new Request(site+path,options)
let reads=0
const approve=async(url,init)=>{reads++;assert.equal(String(url),db+'/rest/v1/rpc/v2_starter_get');assert.equal(init.headers.apikey,'fixture-anon'); assert.equal(JSON.parse(init.body).p_id,'RW001');return new Response(raw)}
let got=await serveArticleSnapshot(make('/v2/starter/rw001'),env,approve)
assert.equal(await got.text(),'<html>Public Article</html>');assert.equal(got.headers.get('x-rw-snapshot'),'hit');assert.match(got.headers.get('cache-control'),/no-store/);assert.match(got.headers.get('x-robots-tag'),/noindex/)
got=await serveArticleSnapshot(make('/v2/starter-share/rw001'),env,approve)
assert.equal(got.headers.get('content-type'),'image/png')
got=await serveArticleSnapshot(make('/v2/starter/rw001',{method:'HEAD'}),env,approve);assert.equal(await got.text(),'')
assert.equal(reads,3)
for(const req of [
 make('/v2/starter/rw001',{headers:{Cookie:'sb-session=anything'}}),
 make('/v2/starter/rw001',{headers:{Authorization:'Bearer token'}}),
 make('/v2/starter/rw001',{headers:{RSC:'1'}}),
 make('/v2/starter/rw001',{headers:{'next-router-prefetch':'1'}}),
 make('/v2/starter/rw001',{headers:{Accept:'text/x-component'}}),
 make('/v2/starter/rw001?_rsc=x'),
 make('/v2/starter/RW001'),
 make('/v2/starter/rw001',{method:'POST'}),
 make('/api/v2/posts'),make('/v2/mine'),new Request('https://other.example.test/v2/starter/rw001')
]){assert.equal(snapshotTarget(req,env),null);assert.equal(await serveArticleSnapshot(req,env,approve),null)}
assert.equal(reads,3)
for(const path of ['/__rw_snapshots/rw001.snapshot','/__rw_snapshots/rw001.json','/%5f%5frw_snapshots/rw001.png'])assert.equal((await serveArticleSnapshot(make(path),env,approve)).status,404)
assert.equal((await serveArticleSnapshot(make('/v2/starter/rw001'),env,async()=>new Response('null'))).status,404)
assert.equal((await serveArticleSnapshot(make('/v2/starter/rw001'),env,async()=>new Response('offline',{status:503}))).status,503)
assert.equal(await serveArticleSnapshot(make('/v2/starter/rw001'),env,async()=>new Response(JSON.stringify({...JSON.parse(raw),title:'Revised'}))),null)
assert.equal(await serveArticleSnapshot(make('/v2/starter/rw001'),{...env,RW_V2_STARTER_DB_READS:'0'},approve),null)
assert.equal(await serveArticleSnapshot(make('/v2/starter/rw001'),{...env,RW_DEPLOYMENT_ENV:'production'},approve),null)
assert.equal(await serveArticleSnapshot(make('/v2/starter/rw001'),{...env,NEXT_PUBLIC_SUPABASE_URL:'https://other-db.example.test'},approve),null)
console.log('PASS snapshot hit, PNG, HEAD, member and RSC bypass, direct asset denial, live withdrawal, change and upstream failure handling, deployment isolation')
