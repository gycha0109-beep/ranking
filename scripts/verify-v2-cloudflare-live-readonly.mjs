import assert from 'node:assert/strict'
const origin='https://rankingwiki.gycha0109.workers.dev'
const sitemap=await fetch(origin+'/sitemap.xml',{signal:AbortSignal.timeout(20000)})
assert.equal(sitemap.status,200)
const xml=await sitemap.text()
const locations=[...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>x[1])
const ids=Array.from({length:600},(_,i)=>'rw'+String(i+1).padStart(3,'0'))
const expected=ids.map(id=>origin+'/v2/starter/'+id)
assert.equal(new Set(locations).size,locations.length)
assert.equal(locations.filter(x=>expected.includes(x)).length,600)
assert.ok(locations.every(x=>x.startsWith(origin)))
let next=0; const errors=[];let count=0
async function worker(){while(next<ids.length){const id=ids[next++];try{
 const res=await fetch(origin+'/v2/starter/'+id,{method:'HEAD',signal:AbortSignal.timeout(20000)})
 if(res.status!==200||res.headers.get('x-rw-snapshot')!=='hit'||/noindex/i.test(res.headers.get('x-robots-tag')??''))throw Error('status/snapshot/indexability '+res.status)
 count++;if(count%100===0)console.log('Verified live articles',count)
}catch(e){errors.push([id,e.message])}}}
await Promise.all(Array.from({length:4},worker))
assert.deepEqual(errors,[]);assert.equal(count,600)
for(const id of ['rw001','rw249','rw600']){
 const res=await fetch(origin+'/v2/starter-share/'+id,{method:'HEAD',signal:AbortSignal.timeout(20000)});assert.equal(res.status,200);assert.equal(res.headers.get('x-rw-snapshot'),'hit');assert.match(res.headers.get('content-type')??'',/image\/png/)
}
const home=await fetch(origin+'/');assert.equal(home.status,200);assert.equal(home.headers.get('x-rw-shell'),'hit')
const robots=await (await fetch(origin+'/robots.txt')).text();assert.ok(robots.includes(origin+'/sitemap.xml'));assert.ok(!robots.includes('Disallow: /\n'))
const anon=await fetch(origin+'/api/v2/posts');assert.equal(anon.status,401)
console.log(JSON.stringify({verifiedArticles:count,sitemapUrls:locations.length,shareImages:3,anonymousPrivateDenied:true,homeSnapshot:true}))
