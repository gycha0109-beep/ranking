import assert from 'node:assert/strict'
import { createHash,randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { mkdir, readFile, rename, writeFile, stat } from 'node:fs/promises'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import {captureShellRoutes,shellConfig,shellNoindex} from '../src/lib/v2/cloudflare-shell-snapshot.mjs'

const localOrigin=new URL(process.env.RW_SNAPSHOT_RENDER_ORIGIN??'')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(localOrigin.hostname)&&['http:','https:'].includes(localOrigin.protocol)&&!localOrigin.username&&!localOrigin.password,'renderer must be local HTTP(S)')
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
const concurrency=Number(process.env.RW_SNAPSHOT_CONCURRENCY??'3')
assert.ok(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=4,'RW_SNAPSHOT_CONCURRENCY must be 1–4')
const stage=join(dirname(resolve(root)),'.snapshot-stage-'+randomUUID())
await mkdir(stage)
async function fetchTransient(url,init,timeout,send=fetch){
  for(let attempt=0;attempt<3;attempt++){
    const response=await send(url,{...init,signal:AbortSignal.timeout(timeout)})
    if(attempt===2 || (response.status!==429 && !(response.status>=500&&response.status<=599)))return response
    const hint=response.headers.get('retry-after')
    const seconds=hint===null?NaN:Number(hint)
    const hintedDelay=Number.isFinite(seconds)?seconds*1000:hint?Date.parse(hint)-Date.now():NaN
    const delay=Math.min(5000,Math.max(250,Number.isFinite(hintedDelay)?hintedDelay:250*2**attempt))
    if(response.body)await response.body.cancel()
    await sleep(delay)
  }
}
const digest=raw=>createHash('sha256').update(raw).digest('hex')
const approved=async id=>{
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const r=await fetchTransient(new URL('/rest/v1/rpc/v2_starter_get',db),{
    method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_id:id.toUpperCase()})
  },15000)
  assert.equal(r.status,200,'public approval read '+id)
  const raw=await r.text(), data=JSON.parse(raw)
  return data===null?null:{raw,data}
}
// Undici fetch may normalize Host to the loopback endpoint. Use the explicit
// HTTP header for the local renderer while keeping the TCP connection local.
// Vite preview allows only the configured canonical hostname (plus loopback).
function requestRenderer(url,init){
  assert.equal(url.origin,localOrigin.origin,'renderer cannot leave loopback')
  return new Promise((resolve,reject)=>{
    const send=url.protocol==='https:'?httpsRequest:httpRequest
    const req=send(url,{method:'GET',headers:init.headers,signal:init.signal},res=>{
      const chunks=[]
      res.on('data',chunk=>chunks.push(chunk))
      res.once('error',reject)
      res.once('end',()=>{
        const headers=new Headers()
        for(let i=0;i<res.rawHeaders.length;i+=2)headers.append(res.rawHeaders[i],res.rawHeaders[i+1])
        const status=res.statusCode
        const body=[204,205,304].includes(status)?null:Buffer.concat(chunks)
        resolve(new Response(body,{status,headers}))
      })
    })
    req.once('error',reject)
    req.end()
  })
}
const render=async(path,type)=>{
  const response=await fetchTransient(new URL(path,localOrigin),{headers:{Host:site.host,Accept:type},redirect:'manual'},30000,requestRenderer)
  assert.equal(response.status,200,path)
  assert.ok(!response.headers.has('set-cookie'),'anonymous renderer unexpectedly set a cookie')
  return response
}
const store=async(name,data)=>{
  const target=resolve(stage,name)
  const temporary=target+'.tmp'
  await writeFile(temporary,data)
  await rename(temporary,target)
}
let written=0, unavailable=0
// Write metadata last: no partial image/HTML pair can become active.
async function capture(id){
  const before=await approved(id)
  if(!before){unavailable++;return}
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
  await store(id+'.snapshot',html)
  await store(id+'.png',png)
  await store(id+'.json',JSON.stringify({schema:1,id,databaseOrigin:db.origin,siteOrigin:site.origin,digest:digest(before.raw),indexable,deployment:process.env.RW_DEPLOYMENT_ENV}))
  written++
  if(written%25===0)console.log('Snapshots',written)
}
let cursor=0, failure=null
async function run(){
  while(!failure&&cursor<ids.length){
    const id=ids[cursor++]
    try{await capture(id)}catch(error){failure??=error}
  }
}
await Promise.all(Array.from({length:concurrency},run))
if(failure)throw failure
assert.equal(written+unavailable,ids.length)
let shells=0
if(process.env.RW_CF_SHELL_SNAPSHOTS==='1'){
  const config=shellConfig(process.env)
  assert.ok(config.v2Only&&config.v2&&!config.visualPreview,'shells require actual V2 configuration')
  const buildId=(await readFile(new URL('../dist/server/BUILD_ID',import.meta.url),'utf8')).trim()
  assert.ok(buildId,'missing exact build ID')
  for(const [path,id] of Object.entries(captureShellRoutes(config))){
    if(path==='/v2/starter'&&(!config.starter||!config.dbReads))continue
    const page=await render(path,'text/html')
    assert.match(page.headers.get('content-type')??'',/text\/html/)
    const html=await page.text()
    assert.match(html,/<html[\s>]/i)
    assert.match(html,/<script[^>]*\bsrc=/i,'missing client hydration '+path)
    const noindex=shellNoindex(path,config)
    assert.equal(/noindex/i.test(page.headers.get('x-robots-tag')??''),noindex,'shell robots mismatch '+path)
    await store('shell-'+id+'.snapshot',html)
    await store('shell-'+id+'.json',JSON.stringify({schema:1,kind:'shell',path,buildId,config,noindex}))
    shells++
  }
}
// Publish a complete batch atomically. A failed capture leaves the prior batch intact.
const backup=join(dirname(resolve(root)),'.snapshot-backup-'+randomUUID())
let hadPrevious=false
try{await rename(output,backup);hadPrevious=true}catch(error){if(error.code!=='ENOENT')throw error}
try{await rename(stage,output)}catch(error){if(hadPrevious)await rename(backup,output);throw error}
console.log(JSON.stringify({written,unavailable,total:ids.length,concurrency,shells,output}))
