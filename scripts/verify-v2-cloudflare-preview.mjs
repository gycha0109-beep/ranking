import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const fixturePort=Number(process.env.RW_TEST_FIXTURE_PORT??56421), appPort=Number(process.env.RW_TEST_APP_PORT??3187)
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
const env={...process.env,
  NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+fixturePort,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'local-fixture-anon-not-a-live-key',
  SUPABASE_SERVICE_ROLE_KEY:'local-fixture-admin-not-a-live-key',
  NEXT_PUBLIC_SITE_URL:origin,
  RW_DEPLOYMENT_ENV:'preview',VERCEL_ENV:'preview',RW_V2_ONLY:'1',
  RANKINGWIKI_V2_ENABLED:'1',RW_V2_STARTER_PREVIEW:'1',RW_V2_STARTER_DB_READS:'1',
  RW_V2_VISUAL_PREVIEW:'0',RW_V2_SEARCH_INDEX_ENABLED:'0',
  RW_V2_ANALYTICS_ENABLED:'0',RW_V2_TOPIC_SCHEDULE_ENABLED:'0',
  RW_CF_KV_CACHE_ID:'',RW_CF_ARTICLE_SNAPSHOTS:'1',RW_CF_SHELL_SNAPSHOTS:'1',RW_CF_FAST_AUTH:'1',
  RW_ADSENSE_PUBLISHER_ID:'ca-pub-1234567890123456',RW_ADSENSE_ARTICLE_SLOT:'1234567890',
  RW_ADSENSE_REVIEWED_ARTICLE_IDS:'RW001,RW249,RW600',
  RW_ADSENSE_CONSENT_READY:'1',RW_ADSENSE_SERVING_ENABLED:'1',RW_COUPANG_AFFILIATE_ENABLED:'1',
}
const vite=fileURLToPath(new URL('../node_modules/vite/bin/vite.js',import.meta.url))
const run=args=>spawn(process.execPath,[vite,...args],{env,stdio:'inherit'})
const finished=child=>new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Vite exit '+code)))})
const request=path=>fetch(origin+path,{redirect:'manual',signal:AbortSignal.timeout(15000)})
const ok=async path=>{const r=await request(path);assert.equal(r.status,200,path);console.log('PASS',path);return r}
let preview
try{
  await new Promise((resolve,reject)=>{fixture.once('error',reject);fixture.listen(fixturePort,'127.0.0.1',resolve)})
  assert.equal(catalog.length,600);assert.equal(catalog.reduce((sum,row)=>sum+row.items.length,0),3704)
  if(!process.argv.includes('--reuse-build'))await finished(run(['build']))
  preview=run(['preview','--host','127.0.0.1','--port',String(appPort),'--strictPort'])
  for(let i=0;i<80;i++){
    try{if((await request('/robots.txt')).status===200)break}catch{}
    if(preview.exitCode!==null)throw Error('Preview exited')
    if(i===79)throw Error('Preview did not bind')
    await sleep(250)
  }
  for(const p of ['/','/v2','/v2/starter','/login','/rankingwiki-v2-mark.svg'])await ok(p)
  const homeHtml=await (await ok('/')).text()
  assert.equal((homeHtml.match(/class="rw-discovery-card"/g)??[]).length,6,'all six home cards rendered')
  assert.ok(homeHtml.includes(rows.get('RW001').title))
  await ok('/v2/mine')
  const unauthorized=await request('/api/v2/posts')
  assert.equal(unauthorized.status,401)
  assert.equal((await unauthorized.json()).error,'AUTH_REQUIRED')
  const robots=await ok('/robots.txt');assert.match(await robots.text(),/Disallow: \//)
  const sitemap=await ok('/sitemap.xml');assert.doesNotMatch(await sitemap.text(),/<loc>/)
  for(const id of ['rw001','rw249','rw600']){
    const r=await ok('/v2/starter/'+id)
    assert.match(r.headers.get('x-robots-tag')??'',/noindex/i)
    const html=await r.text()
    assert.doesNotMatch(html, /<iframe[^>]+(?:googlesyndication|doubleclick)|<script[^>]+(?:adsbygoogle|googlesyndication)|<ins[^>]+adsbygoogle/i)
    assert.doesNotMatch(html, /<a[^>]+href="https:\/\/link\.coupang\.com\//i)
    assert.ok(html.includes(rows.get(id.toUpperCase()).title.replaceAll('&','&amp;'))||html.includes(rows.get(id.toUpperCase()).title),id+' title')
  }
  assert.equal((await request('/ads.txt')).status,404)
  const privacy=await ok('/advertising-privacy')
  assert.match(privacy.headers.get('x-robots-tag')??'',/noindex/i)
  assert.doesNotMatch(await privacy.text(),/<meta[^>]+google-adsense-account/i)
  assert.equal((await request('/v2/starter/rw999')).status,404)
  assert.equal((await request('/rankings/old-test')).status,404)
  await ok('/api/v2/browse')
  const share=await request('/v2/starter-share/rw001')
  assert.equal(share.status,200,'share image')
  assert.match(share.headers.get('content-type')??'',/image\/png/)
  const png=Buffer.from(await share.arrayBuffer());assert.equal(png.readUInt32BE(16),1200);assert.equal(png.readUInt32BE(20),630)
  const capture=fileURLToPath(new URL('./capture-cloudflare-article-snapshots.mjs',import.meta.url))
  await finished(spawn(process.execPath,[capture,'rw001','rw249','rw600'],{env:{...env,RW_SNAPSHOT_RENDER_ORIGIN:origin},stdio:'inherit'}))
  const ended=new Promise(resolve=>preview.once('exit',resolve));preview.kill();await ended;
  preview=run(['preview','--host','127.0.0.1','--port',String(appPort),'--strictPort']);
  for(let i=0;i<80;i++){try{if((await request('/robots.txt')).status===200)break}catch{};if(i===79)throw Error('Snapshot preview not ready');await sleep(250)}
  for(const id of ['rw001','rw249','rw600']){
    const cached=await ok('/v2/starter/'+id);assert.equal(cached.headers.get('x-rw-snapshot'),'hit');
    assert.ok((await cached.text()).includes(rows.get(id.toUpperCase()).title));
    const card=await ok('/v2/starter-share/'+id);assert.equal(card.headers.get('x-rw-snapshot'),'hit');
    const bytes=Buffer.from(await card.arrayBuffer());assert.equal(bytes.readUInt32BE(16),1200);assert.equal(bytes.readUInt32BE(20),630);
  }
  for(const path of ['/','/login','/v2','/v2/starter','/advertising-privacy']){
    const shell=await ok(path);assert.equal(shell.headers.get('x-rw-shell'),'hit',path);
    assert.match(await shell.text(),/<html[\s>]/i)
  }
  for(const path of ['/?q=fixture','/login?error=not_authorized','/v2/starter?q=fixture']){
    const live=await ok(path);assert.equal(live.headers.has('x-rw-shell'),false,path)
  }
  const commonNext=await ok('/login?next=%2Fv2%2Fmine');assert.equal(commonNext.headers.get('x-rw-shell'),'hit');
  const invalidNext=await request('/login?next=https%3A%2F%2Fevil.example');assert.ok([307,308].includes(invalidNext.status));assert.equal(invalidNext.headers.has('x-rw-shell'),false)
  assert.equal((await request('/__rw_snapshots/shell-login.html')).status,404)
  const cookieShell=await fetch(origin+'/login',{headers:{Cookie:'fixture=1'}});assert.equal(cookieShell.status,200);assert.equal(cookieShell.headers.has('x-rw-shell'),false)
  const rscShell=await fetch(origin+'/login',{headers:{RSC:'1',Accept:'text/x-component'}});assert.equal(rscShell.headers.has('x-rw-shell'),false)
  if(process.env.RW_TEST_PLAYWRIGHT_MODULE){
    const require=createRequire(import.meta.url)
    const {chromium}=require(process.env.RW_TEST_PLAYWRIGHT_MODULE)
    const browser=await chromium.launch({headless:true,...(process.env.RW_TEST_CHROME_EXECUTABLE?{executablePath:process.env.RW_TEST_CHROME_EXECUTABLE}:{})})
    try {
      const context=await browser.newContext()
      await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
      const page=await context.newPage()
      const browse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v2/browse'&&r.status()===200)
      const home=await page.goto(origin+'/')
      assert.equal(home.headers()['x-rw-shell'],'hit')
      await browse
      await page.waitForFunction(()=>!!document.querySelector('form.search input')&&Object.keys(document.querySelector('form.search input')).some(k=>k.startsWith('__reactFiber')))
      const catalogLink=page.locator('a[href="/v2/starter"]').first()
      await catalogLink.waitFor({state:'visible'})
      let rscRequests=0
      page.on('request',r=>{if(r.headers()['rsc']==='1'||new URL(r.url()).searchParams.has('_rsc'))rscRequests++})
      await catalogLink.hover();await sleep(500)
      const before=rscRequests
      const catalogDoc=page.waitForResponse(r=>new URL(r.url()).pathname==='/v2/starter'&&r.request().resourceType()==='document')
      await catalogLink.click()
      const list=await catalogDoc;assert.equal(list.headers()['x-rw-shell'],'hit')
      const articleLink=page.locator('a[href="/v2/starter/rw001"]').first()
      await articleLink.waitFor({state:'visible',timeout:15000})
      await articleLink.hover();await sleep(500)
      const articleDoc=page.waitForResponse(r=>new URL(r.url()).pathname==='/v2/starter/rw001'&&r.request().resourceType()==='document')
      await articleLink.click()
      const article=await articleDoc;assert.equal(article.headers()['x-rw-snapshot'],'hit')
      assert.equal(rscRequests,before,'public document navigation must not invoke a Flight request')
      console.log('PASS actual public catalog/article document navigation and no RSC prefetch')
      const login=await page.goto(origin+'/login')
      assert.equal(login.headers()['x-rw-shell'],'hit')
      await page.waitForFunction(()=>!!document.querySelector('#email')&&Object.keys(document.querySelector('#email')).some(k=>k.startsWith('__reactFiber')))
      await page.getByRole('button',{name:'회원가입',exact:true}).click()
      await page.locator('#display-name').waitFor({state:'visible',timeout:15000})
      const next=await page.goto(origin+'/login?next=%2Fv2%2Fmine')
      assert.equal(next.headers()['x-rw-shell'],'hit')
      await page.locator('#email').waitFor({state:'visible'})
      assert.equal(new URL(page.url()).searchParams.get('next'),'/v2/mine')
      await page.waitForFunction(()=>!!document.querySelector('#email')&&Object.keys(document.querySelector('#email')).some(k=>k.startsWith('__reactFiber')))
      await sleep(300)
      let submitted=null
      await page.route('**/api/v2/auth/signin',route=>{submitted=route.request().postDataJSON();return route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'})})
      await page.locator('#email').fill('local-ui-fixture@example.test')
      await page.locator('#password').fill('local-fixture-password')
      await page.locator('form:has(#email) button[type="submit"]').click()
      await page.waitForURL(origin+'/v2/mine',{timeout:15000})
      assert.equal(submitted.analyticsContext,'v2')
      console.log('PASS shell browser hydration, live homepage API, signup form interaction and next-only login shell redirects after local simulated auth response')
    }finally{await browser.close()}
  }
  assert.equal((await request('/__rw_snapshots/rw001.html')).status,404);
  const cookie=await fetch(origin+'/v2/starter/rw001',{headers:{Cookie:'fixture=1'}});assert.equal(cookie.status,200);assert.equal(cookie.headers.has('x-rw-snapshot'),false);
  const edited=rows.get('RW001');rows.set('RW001',{...edited,title:edited.title+' revised fixture'});const fresh=await ok('/v2/starter/rw001');assert.equal(fresh.headers.has('x-rw-snapshot'),false);assert.ok((await fresh.text()).includes('revised fixture'));rows.set('RW001',edited);
  const withdrawn=rows.get('RW001');rows.delete('RW001');assert.equal((await request('/v2/starter/rw001')).status,404);assert.equal((await request('/v2/starter-share/rw001')).status,404);rows.set('RW001',withdrawn);
  if(process.env.RW_TEST_BENCHMARK==='1'){
    for(const path of ['/','/login','/v2/mine','/api/v2/browse?q=fixture']){
      const times=[]
      for(let i=0;i<12;i++){
        const start=performance.now(),response=await request(path)
        assert.equal(response.status,200)
        await response.arrayBuffer(); times.push(performance.now()-start)
      }
      times.sort((a,b)=>a-b)
      console.log('LOCAL WALL TIME',path,'median',times[6].toFixed(2),'ms (not billable CPU)')
    }
  }
  console.log('CLOUDFLARE PREVIEW PASS: public routes, 3 DB-shaped article records, search API, preview non-indexing, legacy exclusion, 1200x630 share image.')
}finally{
  if(preview?.exitCode===null){const ended=new Promise(resolve=>preview.once('exit',resolve));preview.kill();await ended}
  await new Promise(resolve=>fixture.close(resolve))
}
