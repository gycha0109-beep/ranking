import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {createServer as http} from 'node:http'
import {createServer as tcp} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {PGlite} from '@electric-sql/pglite'
import {readStarterSeed,seedStarterTransaction} from '../../../scripts/v2-starter-catalog-seed.mjs'

const engagementMode=process.env.RW_STARTER_AUTH_E2E==='1'
const authFixture=engagementMode?await import('./auth-browser-fixture.mjs'):null
const citizenMode=process.env.RW_STARTER_CITIZEN_E2E==='1'&&!engagementMode
const catalogOnly=process.env.RW_STARTER_CATALOG_ONLY==='1'&&!citizenMode&&!engagementMode
const browser=process.env.RW_STARTER_CHROMIUM
assert(browser&&existsSync(browser),'Set RW_STARTER_CHROMIUM to the path of a local Chromium executable')
const root=fileURLToPath(new URL('../../../',import.meta.url))
if(citizenMode&&catalogOnly)throw Error('fixture modes must be independent')
let citizen,authChoices,browseFailure=false
const migrations=['20261212143538_v2_personal_ranking_storage','20261215081343_v2_starter_catalog','20261215082136_v2_starter_post_sources','20261216093000_v2_starter_reference_related']
const sourceArticle=readStarterSeed().find(row=>row.type==='참여')
const sourcePath=sourceArticle.id.toLowerCase()
const testAuthor='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const testModerator='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
let publicPost,pendingPost
const fixtureActor=(actor,fn)=>db.transaction(async tx=>{
 await tx.exec('SET LOCAL ROLE authenticated')
 await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[actor])
 return fn(tx)
})
const db=new PGlite()
const wait=(ms)=>new Promise(resolve=>setTimeout(resolve,ms))
const timeout=(promise,ms)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('timed out')),ms).unref())])
const listen=server=>new Promise((resolve,reject)=>{
 server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port))
})
const close=server=>new Promise(resolve=>server.close(resolve))
const profile=mkdtempSync(join(tmpdir(),'rw-starter-db-chrome-'))
let app,chrome,ws,server
let appLog=''
const query=async(endpoint,args)=>db.transaction(async tx=>{
 await tx.exec('SET LOCAL ROLE anon')
 const result=endpoint==='v2_starter_get'
  ?await tx.query('SELECT public.v2_starter_get($1) AS value',[args.p_id])
  :endpoint==='v2_starter_reference_related'
  ?await tx.query('SELECT public.v2_starter_reference_related($1) AS value',[args.p_id])
  :endpoint==='v2_get_topic'
  ?await tx.query('SELECT public.v2_get_topic($1) AS value',[args.p_topic])
  :endpoint==='v2_topic_item_labels'
  ?await tx.query('SELECT public.v2_topic_item_labels($1) AS value',[args.p_topic])
  :endpoint==='v2_starter_topic_sources'
  ?await tx.query('SELECT public.v2_starter_topic_sources($1) AS value',[args.p_topic])
  :endpoint==='v2_starter_citizen_topic'
  ?await tx.query('SELECT public.v2_starter_citizen_topic($1) AS value',[args.p_id])
  :endpoint==='v2_browse'
  ?await tx.query('SELECT public.v2_browse($1,$2) AS value',[args.p_query,args.p_limit])
  :endpoint==='v2_starter_reader_posts'
  ?await tx.query('SELECT public.v2_starter_reader_posts($1) AS value',[args.p_id])
  :endpoint==='v2_starter_post_origin'
  ?await tx.query('SELECT public.v2_starter_post_origin($1) AS value',[args.p_post])
  :await tx.query('SELECT public.v2_starter_search($1,$2,$3,$4,$5) AS value',
   [args.p_query,args.p_category,args.p_kind,args.p_offset,args.p_limit])
 return result.rows[0]?.value??null
})
const rpcNames=new Set(['v2_starter_search','v2_starter_get','v2_starter_reader_posts','v2_starter_post_origin','v2_starter_reference_related'])
if(citizenMode)for(const name of ['v2_get_topic','v2_topic_item_labels','v2_starter_topic_sources','v2_starter_citizen_topic','v2_browse'])rpcNames.add(name)
const hits=[]
try{
 await db.exec(readFileSync(new URL('../storage_fixture.sql',import.meta.url),'utf8'))
 for(const migration of migrations) await db.exec(readFileSync(new URL('../../../supabase/migrations/'+migration+'.sql',import.meta.url),'utf8'))
 await db.transaction(seedStarterTransaction)
 await db.exec("UPDATE v2_starter.read_gate SET enabled=true; UPDATE v2_starter.documents SET title='격리시험 전용 표식' WHERE id='RW001'")
 await db.exec('UPDATE private.v2_feature_gate SET enabled=true')
 if(catalogOnly) await db.exec("UPDATE v2_starter.options SET work_reference=null WHERE document_id='RW004'")
 if(citizenMode){
  await db.exec("CREATE ROLE service_role NOLOGIN; ALTER TABLE public.items ADD COLUMN item_type text DEFAULT 'work',ADD COLUMN slug text")
  for(const m of ['20261212161310_v2_topic_persistence','20261212163100_v2_browse_ui','20261215092941_v2_starter_citizen_topics','20261215094256_v2_starter_citizen_reverse_links']) await db.exec(readFileSync(new URL('../../../supabase/migrations/'+m+'.sql',import.meta.url),'utf8'))
  const {citizenWindow}=await import('./citizen-e2e.mjs')
  citizen=await citizenWindow(db,sourceArticle)
 }
 if(engagementMode)authChoices=await authFixture.installAuthFixture(db,sourceArticle,m=>db.exec(readFileSync(new URL('../../../supabase/migrations/'+m+'.sql',import.meta.url),'utf8')))
 if(!catalogOnly&&!citizenMode&&!engagementMode){
 const versions=await fixtureActor(testAuthor,async tx=>{
  await tx.query("SELECT public.v2_set_author_handle('author-a')")
  const result=[]
  for(const slug of ['published-demo','pending-demo']){
   const post=(await tx.query('SELECT public.v2_starter_create_post($1,$2,$2) AS value',[sourceArticle.id,slug])).rows[0].value
   const rev=(await tx.query("SELECT public.v2_save_draft($1,0,$2,'Fixture criteria','','ko-KR','public',$3) AS value",[post,slug,JSON.stringify([
    {item_id:'11111111-1111-4111-8111-111111111111',label:'Game A'},
    {item_id:'22222222-2222-4222-8222-222222222222',label:'Game B'},
   ])])).rows[0].value
   const published=(await tx.query('SELECT public.v2_publish_post($1,$2) AS value',[post,rev])).rows[0].value
   result.push({post,version:published.version_id})
  }
  return result
 })
 ;[publicPost,pendingPost]=versions.map(x=>x.post)
 await fixtureActor(testModerator,tx=>tx.query('SELECT public.v2_review_publication($1,true)',[versions[0].version]))
 }
 // Loopback adapter emulates only the starter read RPC transports. They invoke the
 // actual migration and RLS in PostgreSQL; there is no remote Supabase connection.
 server=http(async(req,res)=>{
  res.setHeader('content-type','application/json')
  const endpoint=req.url?.split('?')[0]?.split('/').at(-1)
  const actor=authFixture?.fixtureAuth(req.headers.authorization)
  if(engagementMode&&req.method==='GET'&&req.url?.split('?')[0]==='/auth/v1/user'){
   if(!actor){res.statusCode=401;res.end(JSON.stringify({code:'invalid_token',message:'fixture credentials required'}));return}
   res.end(JSON.stringify(actor));return
  }
  const authRpc=authFixture?.handlesFixtureRpc(endpoint)
  if(req.method!=='POST'||!req.url?.startsWith('/rest/v1/rpc/')||(!rpcNames.has(endpoint)&&!authRpc)){
   res.statusCode=404;res.end('{"code":"P0002","message":"not wired in this fixture"}');return
  }
  try{
   let body=''
   for await(const chunk of req){body+=chunk;if(body.length>8192)throw Error('oversize body')}
   hits.push(endpoint)
   const args=JSON.parse(body)
   if(browseFailure&&endpoint==='v2_browse'){res.statusCode=500;res.end('{"code":"XX000","message":"deliberate fixture browse failure"}');return}
   res.end(JSON.stringify(authRpc?await authFixture.runFixtureRpc(db,endpoint,args,actor):await query(endpoint,args)))
  }catch(e){res.statusCode=500;res.end(JSON.stringify({code:e.code??'XX000',message:'fixture RPC failed'}))}
 })
 const port=await listen(server)
 const holder=tcp();const appPort=await listen(holder);await close(holder)
 const base='http://127.0.0.1:'+appPort
 const fixtureEnv=Object.fromEntries(Object.entries(process.env).filter(([name])=>
  !/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|RW_V2_SUPABASE_|DATABASE_URL$|POSTGRES|PGHOST$|PGPORT$|PGDATABASE$|PGUSER$|PGPASSWORD$)/i.test(name)))

 app=spawn(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'dev','--webpack','--hostname','127.0.0.1','--port',String(appPort)],{
  cwd:root,stdio:['ignore','pipe','pipe'],
  env:{...fixtureEnv,SUPABASE_SERVICE_ROLE_KEY:'',NEXT_TELEMETRY_DISABLED:'1',RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',
   NEXT_PUBLIC_SITE_URL:base,NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+port,NEXT_PUBLIC_SUPABASE_ANON_KEY:'isolated-fixture-no-token'},
 })
 for(const output of [app.stdout,app.stderr])output.on('data',chunk=>{appLog=(appLog+String(chunk)).slice(-8000)})
 for(let i=0;i<100;i++){
  try{const response=await fetch(base+'/api/v2/starter?limit=1');assert.equal(response.status,200);break}catch{}
  if(app.exitCode!==null||i===99)throw Error('Web server unavailable: '+appLog)
  await wait(300)
 }
 chrome=spawn(browser,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking',
  '--no-first-run','--user-data-dir='+profile,'--remote-debugging-port=0','about:blank'],{stdio:['ignore','ignore','pipe']})
 const devtools=await timeout(new Promise((resolve,reject)=>{
  let stderr=''
  chrome.stderr.on('data',chunk=>{
   stderr+=String(chunk);const match=stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+)/)
   if(match)resolve(match[1].replace(/^ws:/,'http:'))
  })
  chrome.once('exit',code=>reject(Error('Chromium exited: '+code)))
 }),20000)
 const [tab]=await(await fetch(devtools+'/json/list')).json()
 ws=new WebSocket(tab.webSocketDebuggerUrl)
 await timeout(new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})}),5000)
 let id=0;const pending=new Map()
 ws.onmessage=msg=>{const data=JSON.parse(msg.data);const cb=pending.get(data.id);if(cb){pending.delete(data.id);cb(data)}}
 const cdp=(method,params={})=>timeout(new Promise((resolve,reject)=>{
  const i=++id;pending.set(i,result=>result.error?reject(Error(result.error.message)):resolve(result.result));ws.send(JSON.stringify({id:i,method,params}))
 }),15000)
 const js=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result?.value
 const until=async(expression)=>{
  for(let i=0;i<80;i++){
   const result=await js(expression);if(result)return result
   await wait(220)
  }
  throw Error('Page condition not met: '+expression+'\n'+await js('location.href+" "+document.body.innerText.slice(0,1100)'))
 }
 if(citizenMode){
  const widths=[1440,390]
  const screen=width=>cdp('Emulation.setDeviceMetricsOverride',{width,height:900,mobile:false,deviceScaleFactor:1})
  const topicPath='/v2/topic/'+citizen.topicId
  const tlink='[aria-label="시민 통합 순위"] a[href="'+topicPath+'"]'
  const sourceLink='[aria-label="이 주제로 이끈 참여 글"] a[href="/v2/starter/'+sourcePath+'"]'
  for(const width of widths){
    await screen(width)
    await cdp('Page.navigate',{url:base+topicPath})
    await until("document.body.innerText.includes('아직 통합 순위가 없습니다')")
    assert.equal(await js("document.querySelectorAll('.rankrow .rankname').length"),0)
  }
  await citizen.selectThird()
  await citizen.rank()
  for(const width of widths){
    await screen(width)
    await cdp('Page.navigate',{url:base+'/v2/starter/'+sourcePath})
    await until('document.querySelector('+JSON.stringify(tlink)+')?.textContent.includes("시민 통합 주제 보기")')
    await until('document.querySelector('+JSON.stringify(tlink)+')?.closest("section").innerText.includes("3명 기준")')
    assert(await js("document.querySelector('.rw-rank-heading h2')?.textContent.includes('무순위')"))
    await js('document.querySelector('+JSON.stringify(tlink)+').click(); true')
    await until('location.pathname==='+JSON.stringify(topicPath)+'&&document.querySelector(".rankname")?.textContent==='+JSON.stringify(citizen.a))
    assert.deepEqual(await js("[...document.querySelectorAll('.rankrow .rankname')].map(x=>x.textContent)"),[citizen.a,citizen.b])
    assert(await js('Boolean(document.querySelector('+JSON.stringify(sourceLink)+'))'))
    assert(await js('document.documentElement.scrollWidth<=innerWidth'),width+'px horizontal overflow')
    await js('document.querySelector('+JSON.stringify(sourceLink)+').click(); true')
    await until('location.pathname.endsWith('+JSON.stringify('/'+sourcePath)+')&&document.querySelector(".rw-rank-heading h2")?.textContent.includes("무순위")')
    console.log(width+'px: unpublished hidden → two authors unrated → three ranked → return to unranked source')
  }
  await citizen.withdraw()
  await cdp('Page.navigate',{url:base+topicPath})
  await until("document.body.innerText.includes('아직 통합 순위가 없습니다')")
  assert.equal(await js("document.querySelectorAll('.rankrow .rankname').length"),0)
  assert(hits.includes('v2_get_topic')&&hits.includes('v2_starter_citizen_topic')&&hits.includes('v2_starter_topic_sources'))
 }
 if(engagementMode){
  const queryText=encodeURIComponent('격리시험 전용 표식')
  let res=await fetch(base+'/api/v2/browse?q='+queryText)
  assert.equal(res.status,200)
  assert.deepEqual((await res.json()).data,{posts:[],topics:[]})
  browseFailure=true
  res=await fetch(base+'/api/v2/browse?q='+queryText)
  assert.equal(res.status,500)
  for(const width of [1440,390]){
   await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,mobile:false,deviceScaleFactor:1})
   await cdp('Page.navigate',{url:base+'/v2/discover?q='+queryText})
   await until("document.querySelector('.rw-discovery-card h3')?.textContent==='격리시험 전용 표식'&&document.body.innerText.includes('시민 랭킹을 불러오지 못했습니다.')")
   console.log(width+'px: browse failed but exact starter search stayed available')
  }
  browseFailure=false
  await authFixture.checkAuthBrowser({base,sourcePath,cdp,js,until,choices:authChoices})
  res=await fetch(base+'/api/v2/browse?q='+encodeURIComponent('격리 시민 UI 발행'))
  assert.equal(res.status,200)
  assert.equal((await res.json()).data.posts[0].title,'격리 시민 UI 발행')
 }
 for(const width of (citizenMode||engagementMode?[]:[1440,390])){
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,mobile:false,deviceScaleFactor:1})
  await cdp('Page.navigate',{url:base+'/v2/starter?q='+encodeURIComponent('격리시험 전용 표식')})
  await until("document.querySelector('.rw-result-count')?.textContent.includes('총 1개')&&document.querySelector('.rw-discovery-card h3')?.textContent==='격리시험 전용 표식'")
  await js("document.querySelector('.rw-discovery-card').click(); true")
  await until("location.pathname.endsWith('/rw001')&&document.querySelector('.rw-content-detail h1')?.textContent==='격리시험 전용 표식'&&document.querySelectorAll('.rw-rank-card').length===6")
  await until("document.querySelectorAll('.rw-rank-card .rw-media-credit a').length>=6")
  assert(await js('document.documentElement.scrollWidth<=innerWidth'),width+'px horizontal overflow')
  await until(`document.querySelector('.rw-related-bottom .rw-discovery-card')?.getAttribute('href')==='${catalogOnly?'/v2/starter/rw007':'/v2/starter/rw004'}'`)
  assert.deepEqual(await js("[...document.querySelectorAll('.rw-related-panel .rw-related-link')].slice(0,3).map(a=>a.getAttribute('href'))"),await js("[...document.querySelectorAll('.rw-related-bottom .rw-discovery-card')].map(a=>a.getAttribute('href'))"))

  console.log(width+'px: search → detail → image credits → source-linked related cards')
  if(catalogOnly) continue
  await cdp('Page.navigate',{url:base+'/v2/starter/'+sourcePath})
  const list='[aria-label="이 글에서 출발한 개인 랭킹"]'
  const section='document.querySelector('+JSON.stringify(list)+')'
  await until(section+'?.querySelector(\'a[href="/v2/post/author-a/published-demo"]\')?.textContent==="published-demo"')
  assert(!(await js(section+'?.textContent.includes("pending-demo")')),width+'px pending post leaked')
  assert(await js('document.documentElement.scrollWidth<=innerWidth'),width+'px article horizontal overflow')
  console.log(width+'px: search → detail → database image credits and reviewed reader list')
 }
 if(!catalogOnly&&!citizenMode&&!engagementMode){
 const origin=await (await fetch(base+'/api/v2/starter/origin/'+publicPost)).json()
 assert.equal(origin.data.id,sourceArticle.id)
 assert.equal((await (await fetch(base+'/api/v2/starter/origin/'+pendingPost)).json()).data,null)
 }
 let denied=await fetch(base+'/api/v2/starter/bad')
 assert.equal(denied.status,422)
 denied=await fetch(base+'/api/v2/starter?limit=31')
 assert.equal(denied.status,422)
 await db.exec('UPDATE v2_starter.read_gate SET enabled=false')
 denied=await fetch(base+'/api/v2/starter/rw001')
 assert.equal(denied.status,404)
 assert.deepEqual((await (await fetch(base+'/api/v2/starter')).json()).data,{items:[],total:0})
 assert.equal((await fetch(base+'/api/v2/starter/rw001/reference-related')).status,404)
 if(!citizenMode&&!engagementMode) assert(hits.includes('v2_starter_get')&&hits.includes('v2_starter_search')&&hits.includes('v2_starter_reference_related'))
 console.log('Application requests reached the actual isolated catalog SQL. Production and hosted Supabase were not contacted.')
}finally{
 ws?.close()
 chrome?.kill()
 app?.kill()
 if(server)await close(server)
 await db.close()
 rmSync(profile,{recursive:true,force:true,maxRetries:2})
}
