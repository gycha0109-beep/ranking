import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

const fixturePort = Number(process.env.RW_SEO_FIXTURE_PORT || 4218)
const appPort = Number(process.env.RW_SEO_APP_PORT || 4219)
assert(fixturePort > 1024 && appPort > 1024 && fixturePort !== appPort)
const canonical = 'rankingwiki.example'
const contentDir = new URL('../src/app/v2/[[...screen]]/', import.meta.url)
const read = name => JSON.parse(readFileSync(new URL(name, contentDir), 'utf8'))
const catalog = read('starter-content.json')
const details = read('starter-article-details.json')
const shared = read('starter-details.json')
const entries = new Map(catalog.map(row => [row.id, row]))
let catalogReady = true
let unavailableId = ''
let calls = 0
const fixture = createServer(async (req,res)=>{
  const url = new URL(req.url,'http://127.0.0.1')
  const reply=(value,status=200)=>{
    res.writeHead(status,{'Content-Type':'application/json'})
    res.end(JSON.stringify(value))
  }
  if (url.pathname === '/rest/v1/rpc/v2_starter_get') {
    calls++
    let body=''
    for await (const chunk of req) body+=chunk
    const {p_id:id}=JSON.parse(body)
    const row=entries.get(id)
    if(id===unavailableId || !row || !catalogReady)return reply(null)
    return reply({...row,items:row.items.map(item=>({...item,...(details[id]?.[item.label]??shared[row.category]?.[item.label]??{description:item.note,meta:[]}),reference:null,media:null}))})
  }
  if (url.pathname === '/rest/v1/rpc/v2_starter_search') return reply({ total:catalogReady ? catalog.length : 0, items:[] })
  if (url.pathname.startsWith('/rest/v1/')) return reply([])
  return reply({ error:'fixture route not implemented' }, 404)
})
await new Promise((resolve,reject)=>{ fixture.once('error',reject); fixture.listen(fixturePort,'127.0.0.1',resolve) })
const nextBin=new URL('../node_modules/next/dist/bin/next',import.meta.url)
const env={
  ...process.env,
  VERCEL_ENV:'production',
  NEXT_TELEMETRY_DISABLED:'1',
  NEXT_PUBLIC_SITE_URL:'https://'+canonical,
  NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+fixturePort,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'local-ranking-seo-fixture-anon-key',
  RANKINGWIKI_V2_ENABLED:'1',
  RW_V2_STARTER_PREVIEW:'1',
  RW_V2_STARTER_DB_READS:'1',
  RW_V2_VISUAL_PREVIEW:'0',
  RW_FIXTURE_KONG:'',
  RW_V2_SEARCH_INDEX_ENABLED:'1',
  NAVER_SITE_VERIFICATION:'seo-fixture-not-for-verification',
}
const run=(args,overrides={})=>spawn(process.execPath,[fileURLToPath(nextBin),...args],{env:{...env,...overrides},stdio:'inherit'})
const finished=(child)=>new Promise((resolve,reject)=>{child.once('error',reject); child.once('exit',(code)=>code===0?resolve():reject(new Error('Next exited '+code)))})
const userAgent='Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)'
const request=(path,host=canonical,headers={})=>{
  // Explicit Host is needed to reproducibly exercise routing in an isolated process.
  return new Promise((resolve,reject)=>{
    import('node:http').then(({request:req})=>{
      const r=req({hostname:'127.0.0.1',port:appPort,path,headers:{host,'user-agent':userAgent,...headers}},res=>{
        const chunks=[]
        res.on('data',c=>chunks.push(c))
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}))
      })
      r.on('error',reject);r.end()
    },reject)
  })
}
const start=async (settings={})=>{
  const child=run(['start','-H','127.0.0.1','-p',String(appPort)],settings)
  for(let i=0;i<80;i++){
    try{ if((await request('/robots.txt')).status===200)return child }catch{}
    if(child.exitCode!==null)throw new Error('Next exited before binding')
    await setTimeout(250)
  }
  child.kill(); throw new Error('Next did not bind')
}
const stop=async(child)=>{
  if(!child||child.exitCode!==null)return
  const ended=new Promise(resolve=>child.once('exit',resolve))
  child.kill();await ended
}
const escapeHtml=str=>str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#x27;')
let child
try{
  if(!process.argv.includes('--reuse-build'))await finished(run(['build']))
  child=await start()
  assert.equal(catalog.length,600)
  assert.equal(catalog.reduce((a,x)=>a+x.items.length,0),3704)
  const sitemap=(await request('/sitemap.xml')).body.toString()
  assert.equal(new Set([...sitemap.matchAll(/\/v2\/starter\/(rw\d{3})<\/loc>/g)].map(x=>x[1])).size,600)
  assert.match(sitemap,/https:\/\/rankingwiki\.example/)
  assert.match((await request('/robots.txt')).body.toString(),/Sitemap: https:\/\/rankingwiki\.example\/sitemap\.xml/)
  const seenDescriptions=new Set(),seenTitles=new Set()
  calls=0
  let cursor=0
  await Promise.all(Array.from({length:8},async()=>{
    while(cursor<catalog.length){
      const row=catalog[cursor++]
      const id=row.id.toLowerCase()
      const res=await request('/v2/starter/'+id+'?utm_source=seo-test')
      assert.equal(res.status,200,id)
      assert.doesNotMatch(res.headers['x-robots-tag']||'',/noindex/i,id)
      const raw=res.body.toString()
      const head=raw.split('</head>')[0]
      assert.ok(head.includes(escapeHtml(row.title)),id+' SEO title')
      assert.ok(head.includes('href="https://'+canonical+'/v2/starter/'+id+'"'),id+' canonical')
      const desc=head.match(/<meta name="description" content="([^"]+)"/)?.[1]
      assert.ok(desc,id+' description')
      assert.match(head,/<meta name="robots" content="index, follow"/,id)
      assert.ok(head.includes('https://'+canonical+'/v2/starter-share/'+id),id+' social image')
      assert.ok(raw.includes('<h1>'+escapeHtml(row.title)+'</h1>'),id+' SSR heading')
      const realBody=raw.split('<script')[0]+[...raw.matchAll(/<h3>(.*?)<\/h3>/g)].map(x=>x[0]).join('')
      for(const {label} of row.items)assert.ok(realBody.includes(escapeHtml(label)),id+' SSR item '+label)
      const schema=[...raw.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)].flatMap(x=>JSON.parse(x[1]))
      const list=schema.find(x=>x['@type']==='ItemList')
      assert.equal(list.numberOfItems,row.items.length,id)
      if(row.type==='참여')assert.ok(list.itemListElement.every(x=>!('position' in x)),id)
      seenDescriptions.add(desc);seenTitles.add(row.title)
    }
  }))
  assert.equal(seenDescriptions.size,600)
  assert.equal(seenTitles.size,600)
  assert.equal(calls,600,'SSR and metadata share one public DB read per article')
  for(const id of ['rw001','rw249','rw600']){
    const res=await request('/v2/starter-share/'+id)
    assert.equal(res.status,200,id)
    assert.match(res.headers['content-type'],/image\/png/)
    assert.equal(res.body.readUInt32BE(16),1200)
    assert.equal(res.body.readUInt32BE(20),630)
    if(process.env.RW_SEO_SAMPLE_DIR){
      mkdirSync(process.env.RW_SEO_SAMPLE_DIR,{recursive:true})
      writeFileSync(join(process.env.RW_SEO_SAMPLE_DIR,id+'.png'),res.body)
    }
  }
  assert.equal((await request('/v2/starter/RW001')).status,308)
  assert.equal((await request('/v2/starter/rw999')).status,404)
  unavailableId='RW001'
  assert.equal((await request('/v2/starter/rw001')).status,404)
  unavailableId=''
  catalogReady=false
  assert.doesNotMatch((await request('/sitemap.xml')).body.toString(),/<loc>[^<]*\/v2\/starter\//)
  catalogReady=true
  const alias=await request('/v2/starter/rw001','preview.vercel.app')
  assert.match(alias.headers['x-robots-tag']||'',/noindex/i)
  assert.match(alias.body.toString(),/<meta name="robots" content="noindex, nofollow"/)
  assert.doesNotMatch((await request('/sitemap.xml','preview.vercel.app')).body.toString(),/<loc>/)
  assert.match((await request('/robots.txt','preview.vercel.app')).body.toString(),/Disallow: \//)
  assert.match((await request('/v2/create')).headers['x-robots-tag']||'',/noindex/i)
  assert.match((await request('/api/v2/starter/rw001')).headers['x-robots-tag']||'',/noindex/i)
  await stop(child);child=await start({VERCEL_ENV:'preview'})
  assert.match((await request('/v2/starter/rw001')).headers['x-robots-tag']||'',/noindex/i)
  assert.doesNotMatch((await request('/sitemap.xml')).body.toString(),/<loc>/)
  await stop(child);child=await start({RW_V2_SEARCH_INDEX_ENABLED:'0'})
  assert.match((await request('/v2/starter/rw001')).headers['x-robots-tag']||'',/noindex/i)
  assert.doesNotMatch((await request('/sitemap.xml')).body.toString(),/\/v2\/starter\//)
  console.log('600/600 canonical article pages with unique title & description; 3704/3704 initial SSR item labels; 600/600 sitemap entries; 3/3 PNG shares and preview/404 de-index gates passed.')
} finally {
  await stop(child)
  await new Promise(resolve=>fixture.close(resolve))
}
