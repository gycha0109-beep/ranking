import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const fixturePort=Number(process.env.RW_TEST_FIXTURE_PORT??56433), appPort=Number(process.env.RW_TEST_APP_PORT??3197)
const origin='http://127.0.0.1:'+appPort
const catalogDir=new URL('../src/app/v2/[[...screen]]/',import.meta.url)
const load=n=>JSON.parse(readFileSync(new URL(n,catalogDir),'utf8'))
const catalog=load('starter-content.json'), details=load('starter-article-details.json'), shared=load('starter-details.json')
const rows=new Map(catalog.map(row=>[row.id,row]))
const fixture=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname
  const reply=(v,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(v))}
  if(path==='/rest/v1/rpc/v2_starter_get'){
    let body='';for await(const chunk of req)body+=chunk
    const row=rows.get(JSON.parse(body).p_id)
    return reply(row?{...row,items:row.items.map(item=>({...item,...(details[row.id]?.[item.label]??shared[row.category]?.[item.label]??{description:item.note,meta:[]}),reference:null,media:null}))}:null)
  }
  if(path==='/rest/v1/rpc/v2_starter_search')return reply({total:catalog.length,items:[rows.get('RW001')].filter(Boolean)})
  if(path==='/rest/v1/rpc/v2_browse')return reply({posts:[],topics:[]})
  if(path.startsWith('/rest/v1/'))return reply([])
  return reply({error:'local fixture only'},404)
})
const canonical='https://rankingwiki.example.test'
const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+fixturePort,NEXT_PUBLIC_SUPABASE_ANON_KEY:'local-fixture-anon-not-a-live-key',SUPABASE_SERVICE_ROLE_KEY:'local-fixture-admin-not-a-live-key',NEXT_PUBLIC_SITE_URL:canonical,
 RW_DEPLOYMENT_ENV:'production',RW_CF_READ_ONLY_PREVIEW:'0',RW_V2_ONLY:'1',RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',RW_V2_VISUAL_PREVIEW:'0',RW_V2_SEARCH_INDEX_ENABLED:'1',RW_V2_ANALYTICS_ENABLED:'0',RW_V2_TOPIC_SCHEDULE_ENABLED:'0',RW_CF_KV_CACHE_ID:'',RW_CF_ARTICLE_SNAPSHOTS:'1',RW_CF_SHELL_SNAPSHOTS:'1',RW_CF_MEMBER_SHELL_SNAPSHOTS:'0',RW_CF_FAST_AUTH:'0'}
const vite=fileURLToPath(new URL('../node_modules/vite/bin/vite.js',import.meta.url))
const run=args=>spawn(process.execPath,[vite,...args],{env,stdio:'inherit'})
const finished=child=>new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Process exit '+code)))})
let preview
const get=(path,host)=>new Promise((resolve,reject)=>{
 const req=httpRequest(origin+path,{headers:{Host:host}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}))});req.on('error',reject);req.end()
})
try{
 await new Promise((resolve,reject)=>{fixture.once('error',reject);fixture.listen(fixturePort,'127.0.0.1',resolve)})
 if(!process.argv.includes('--reuse-build'))await finished(run(['build']))
 preview=run(['preview','--host','127.0.0.1','--port',String(appPort),'--strictPort'])
 for(let i=0;i<100;i++){try{if((await get('/robots.txt','127.0.0.1:'+appPort)).status===200)break}catch{};if(i===99)throw Error('Renderer not ready');await sleep(250)}
 const loopback=await get('/v2/starter/rw001','127.0.0.1:'+appPort)
 assert.equal(loopback.status,200);assert.match(loopback.headers['x-robots-tag']??'',/noindex/)
 const correct=await get('/v2/starter/rw001',new URL(canonical).host)
 assert.equal(correct.status,200,correct.body.slice(0,200));assert.doesNotMatch(correct.headers['x-robots-tag']??'',/noindex/)
 assert.match(correct.body,/https:\/\/rankingwiki\.example\.test\/v2\/starter\/rw001/)
 assert.equal((await get('/v2/starter/rw001','evil.example.test')).status,403)
 const capture=fileURLToPath(new URL('./capture-cloudflare-article-snapshots.mjs',import.meta.url))
 await finished(spawn(process.execPath,[capture,'rw001','rw249'],{env:{...env,RW_SNAPSHOT_RENDER_ORIGIN:origin},stdio:'inherit'}))
 const assetDir=new URL('../.cloudflare/output/v1/workers/default/assets/__rw_snapshots/',import.meta.url)
 for(const id of ['rw001','rw249']){
   const meta=JSON.parse(readFileSync(new URL(id+'.json',assetDir),'utf8'))
   assert.equal(meta.indexable,true);assert.equal(meta.siteOrigin,canonical)
   const html=readFileSync(new URL(id+'.snapshot',assetDir),'utf8')
   assert.ok(html.includes(canonical+'/v2/starter/'+id))
   assert.doesNotMatch(html,/<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i)
 }
 const home=JSON.parse(readFileSync(new URL('shell-home.json',assetDir),'utf8'))
 const login=JSON.parse(readFileSync(new URL('shell-login.json',assetDir),'utf8'))
 assert.equal(home.noindex,false);assert.equal(login.noindex,true)
 console.log('PASS actual production-indexable canonical host render, loopback stays noindex, unrelated host denied, 2 published fixture article captures plus 5 shells with expected robots')
}finally{
 if(preview?.exitCode===null){const ended=new Promise(resolve=>preview.once('exit',resolve));preview.kill();await ended}
 await new Promise(resolve=>fixture.close(resolve))
}