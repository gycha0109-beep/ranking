import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile, stat } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const localOrigin=new URL(process.env.RW_SNAPSHOT_RENDER_ORIGIN??'')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(localOrigin.hostname),'renderer must be local')
const db=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??'')
assert.ok(db.protocol==='https:' || ['127.0.0.1','localhost','[::1]'].includes(db.hostname),'database must use HTTPS or be local')
assert.ok(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,'public anon key required')
assert.ok(process.env.RW_DEPLOYMENT_ENV==='preview'||process.env.RW_DEPLOYMENT_ENV==='production','explicit deployment environment required')
const site=new URL(process.env.NEXT_PUBLIC_SITE_URL??'')
const indexable=process.env.RW_DEPLOYMENT_ENV==='production'&&process.env.RW_V2_SEARCH_INDEX_ENABLED==='1'&&process.env.RW_CF_READ_ONLY_PREVIEW!=='1'
if(indexable) assert.equal(site.protocol,'https:','canonical indexed origin must be HTTPS')
const root=fileURLToPath(new URL('../.cloudflare/output/v1/workers/default/assets/',import.meta.url))
assert.ok((await stat(root)).isDirectory(),'build Worker before capturing snapshots')
const catalog=JSON.parse(await readFile(new URL('../src/app/v2/[[...screen]]/starter-content.json',import.meta.url),'utf8'))
assert.equal(catalog.length,600)
const requested=process.argv.slice(2)
const ids=requested.length?requested:catalog.map(x=>x.id.toLowerCase())
assert.equal(new Set(ids).size,ids.length)
assert.ok(ids.every(id=>catalog.some(x=>x.id.toLowerCase()===id)),'unknown article')
const output=join(root,'__rw_snapshots')
await mkdir(output,{recursive:true})
const digest=raw=>createHash('sha256').update(raw).digest('hex')
const approved=async id=>{
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const r=await fetch(new URL('/rest/v1/rpc/v2_starter_get',db),{
    method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_id:id.toUpperCase()}),signal:AbortSignal.timeout(15000)
  })
  assert.equal(r.status,200,'public approval read '+id)
  const raw=await r.text(), data=JSON.parse(raw)
  return data===null?null:{raw,data}
}
const render=async(path,type)=>{
  const response=await fetch(new URL(path,localOrigin),{headers:{Host:site.host,Accept:type},redirect:'manual',signal:AbortSignal.timeout(30000)})
  assert.equal(response.status,200,path)
  assert.ok(!response.headers.has('set-cookie'),'anonymous renderer unexpectedly set a cookie')
  return response
}
const store=async(name,data)=>{
  const target=resolve(output,name)
  const temporary=target+'.tmp'
  await writeFile(temporary,data)
  await rename(temporary,target)
}
let written=0, unavailable=0
// Write metadata last: no partial image/HTML pair can become active.
for(const id of ids){
  const before=await approved(id)
  if(!before){unavailable++;continue}
  assert.equal(before.data.id,id.toUpperCase())
  const page=await render('/v2/starter/'+id,'text/html')
  assert.match(page.headers.get('content-type')??'',/text\/html/)
  const html=await page.text()
  assert.ok(html.includes(before.data.title)||html.includes(before.data.title.replaceAll('&','&amp;')),'article not present in SSR '+id)
  assert.ok(html.includes(site.origin+'/v2/starter/'+id),'canonical URL mismatch '+id)
  assert.equal(/noindex/i.test(page.headers.get('x-robots-tag')??''),!indexable,'robots mismatch '+id)
  const image=await render('/v2/starter-share/'+id,'image/png')
  assert.match(image.headers.get('content-type')??'',/image\/png/)
  const png=Buffer.from(await image.arrayBuffer())
  assert.equal(png.readUInt32BE(16),1200);assert.equal(png.readUInt32BE(20),630)
  const after=await approved(id)
  assert.ok(after&&digest(after.raw)===digest(before.raw),'publication changed during snapshot '+id)
  await store(id+'.html',html)
  await store(id+'.png',png)
  await store(id+'.json',JSON.stringify({schema:1,id,databaseOrigin:db.origin,siteOrigin:site.origin,digest:digest(before.raw),indexable,deployment:process.env.RW_DEPLOYMENT_ENV}))
  written++
  if(written%25===0)console.log('Snapshots',written)
}
console.log(JSON.stringify({written,unavailable,total:ids.length,output}))
