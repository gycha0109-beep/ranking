import assert from 'node:assert/strict'
import { createHmac, randomUUID, createHash } from 'node:crypto'
import { createServer, request } from 'node:http'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn,execFileSync } from 'node:child_process'
import { setTimeout } from 'node:timers/promises'
import { createClient } from '@supabase/supabase-js'


const base='http://127.0.0.1:57442', gateway='http://127.0.0.1:57441', mail='http://127.0.0.1:57424'
const id='rankingwiki-launch-auth-20261220'
for(const [name,hostPort] of [['mail','57424'],['gotrue','57426'],['rest','57428']]){
  const spec=JSON.parse(execFileSync('docker',['inspect',id+'-'+name],{encoding:'utf8'}))[0]
  assert.equal(spec.Name,'/'+id+'-'+name)
  assert.equal(spec.State.Running,true)
  assert.deepEqual(Object.values(spec.HostConfig.PortBindings).flat().map(x=>[x.HostIp,x.HostPort]),[['127.0.0.1',hostPort]])
}
const db=JSON.parse(execFileSync('docker',['inspect',id+'-db'],{encoding:'utf8'}))[0]
assert.equal(db.Name,'/'+id+'-db')
assert.equal(db.State.Running,true)
assert.equal(Object.values(db.HostConfig.PortBindings??{}).flat().length,0)
assert.equal(db.Mounts.find(x=>x.Destination==='/var/lib/postgresql/data').Name,'supabase_db_'+id)
const secret=readFileSync(join(process.env.TEMP,id,'local-fixture-secret.txt'),'utf8')
assert.match(secret,/^[a-z0-9]{64}$/i)
const base64=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const fixtureToken=role=>{
  const payload=base64({alg:'HS256',typ:'JWT'})+'.'+base64({role,iss:'supabase',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600})
  return payload+'.'+createHmac('sha256',secret).update(payload).digest('base64url')
}
const anon=fixtureToken('anon')
const service=fixtureToken('service_role')
const proxy=createServer((req,res)=>{
  const path=req.url??''
  const auth=path.startsWith('/auth/v1/')?57426:null, pg=path.startsWith('/rest/v1/')?57428:null
  const port=auth??pg
  if(!port){res.writeHead(404).end();return}
  const routed=auth?path.slice('/auth/v1'.length):path.slice('/rest/v1'.length)
  const headers={...req.headers}
  if(headers.authorization===undefined&&pg)headers.authorization='Bearer '+anon
  const upstream=request({hostname:'127.0.0.1',port,path:routed,method:req.method,headers},out=>{
    res.writeHead(out.statusCode??500,out.headers);out.pipe(res)
  })
  upstream.on('error',()=>res.writeHead(502).end());req.pipe(upstream)
})
await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(57441,'127.0.0.1',resolve)})
const appEnv={...process.env,NEXT_PUBLIC_SUPABASE_URL:gateway,NEXT_PUBLIC_SUPABASE_ANON_KEY:anon,NEXT_PUBLIC_SITE_URL:base,
  VERCEL_ENV:'preview',RW_DEPLOYMENT_ENV:'preview',RW_CF_READ_ONLY_PREVIEW:'0',RW_CF_FAST_AUTH:'1',RW_V2_ONLY:'1',NEXT_TELEMETRY_DISABLED:'1',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:service,
  ADMIN_BOOTSTRAP_EMAIL:'',RANKINGWIKI_V2_ENABLED:'1',RW_V2_SEARCH_INDEX_ENABLED:'0',RW_V2_STARTER_PREVIEW:'1',
  RW_V2_STARTER_DB_READS:'1',RW_V2_VISUAL_PREVIEW:'0',RW_CF_ARTICLE_SNAPSHOTS:'1',RW_CF_SHELL_SNAPSHOTS:'1',RW_CF_MEMBER_SHELL_SNAPSHOTS:'1',RW_V2_ANALYTICS_ENABLED:'0'}
const appBin=fileURLToPath(new URL('../node_modules/vite/bin/vite.js',import.meta.url))
const run=args=>spawn(process.execPath,[appBin,...args],{env:appEnv,stdio:'inherit'})
const finished=c=>new Promise((resolve,reject)=>{c.once('error',reject);c.once('exit',(code)=>code===0?resolve():reject(new Error('Process exited '+code)))})
const require=createRequire(import.meta.url)
const {chromium}=require(join(process.env.TEMP,'rankingwiki-v2-browser-tools','node_modules','playwright'))
const chrome=join(process.env.LOCALAPPDATA,'ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const admin=createClient(gateway,service,{auth:{persistSession:false,autoRefreshToken:false}})
const ids=['A','B'].map(label=>{const token=randomUUID().slice(0,8);return {label,email:'rw-shell-'+label.toLowerCase()+'-'+token+'@example.test',password:'Ranking-'+randomUUID()+'!',display:'Shell Fixture '+label+' '+token,title:'Private fixture '+label+' '+token,slug:'rw-shell-'+label.toLowerCase()+'-'+token}})
let app,browser
const stop=async()=>{if(app?.exitCode===null){const done=new Promise(resolve=>app.once('exit',resolve));app.kill();await done}}
const launch=async()=>{app=run(['preview','--host','127.0.0.1','--port','57442','--strictPort']);for(let i=0;i<100;i++){try{if((await fetch(base+'/login')).ok)return}catch{};if(i===99)throw Error('App readiness failed');await setTimeout(250)}}
try {
  assert.equal((await fetch(gateway+'/auth/v1/health')).status,200)
  for(const user of ids){const result=await admin.auth.admin.createUser({email:user.email,password:user.password,email_confirm:true,user_metadata:{display_name:user.display,rankingwiki_signup:'v2'}});assert.ok(result.data.user?.id,result.error?.message);user.id=result.data.user.id}
  if(!process.argv.includes('--reuse-build'))await finished(run(['build']))
  await launch()
  const capture=fileURLToPath(new URL('./capture-cloudflare-article-snapshots.mjs',import.meta.url))
  await finished(spawn(process.execPath,[capture,'rw001'],{env:{...appEnv,RW_SNAPSHOT_RENDER_ORIGIN:base},stdio:'inherit'}))
  await stop();await launch()
  browser=await chromium.launch({executablePath:chrome,headless:true})
  const contexts=[]
  for(const user of ids){
    const context=await browser.newContext();contexts.push(context)
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
    const page=await context.newPage();user.page=page
    const login=await page.goto(base+'/login?next=%2Fv2%2Fmine');assert.equal(login.headers()['x-rw-shell'],'hit')
    await page.waitForFunction(()=>!!document.querySelector('#email')&&Object.keys(document.querySelector('#email')).some(k=>k.startsWith('__reactFiber')))
    await setTimeout(350)
    await page.locator('#email').fill(user.email);await page.locator('#password').fill(user.password)
    const native=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v2/auth/signin'&&r.request().method()==='POST')
    await page.locator('form:has(#email) button[type="submit"]').click()
    assert.equal((await native).status(),200)
    await page.waitForURL(base+'/v2/mine',{timeout:18000})
    const create=await page.request.post(base+'/api/v2/posts',{data:{slug:user.slug,starter_id:'RW001'},headers:{Origin:base,'Idempotency-Key':user.slug}});assert.equal(create.status(),201,await create.text())
    user.post=(await create.json()).data
    const draft=await page.request.get(base+'/api/v2/posts/'+user.post+'/draft');assert.equal(draft.status(),200)
    const rev=(await draft.json()).data.revision
    const saved=await page.request.put(base+'/api/v2/posts/'+user.post+'/draft',{data:{title:user.title,criteria_text:'Private test order',body:'Fixture only',visibility:'private',entries:[],locale:'ko-KR'},headers:{Origin:base,'If-Match':String(rev)}});assert.equal(saved.status(),200,await saved.text())
    assert.ok((await context.cookies()).some(c=>/^sb-127-auth-token(?:\.\d+)?$/.test(c.name)))
  }
  const anonContext=await browser.newContext(), anonPage=await anonContext.newPage()
  const routes=['/','/v2','/v2/starter','/advertising-privacy','/v2/mine','/v2/create','/v2/discover','/v2/saved','/v2/recommended','/v2/following','/v2/taste','/v2/notifications']
  for(const path of routes){
    const responses=await Promise.all([anonPage.request.get(base+path),...ids.map(u=>u.page.request.get(base+path))])
    const bodies=await Promise.all(responses.map(r=>r.text()))
    for(const response of responses){assert.equal(response.status(),200,path);assert.equal(response.headers()['x-rw-shell'],'hit',path);assert.match(response.headers()['cache-control'],/private, no-store/);assert.ok(!response.headers()['set-cookie'])}
    assert.equal(new Set(bodies.map(body=>createHash('sha256').update(body).digest('hex'))).size,1,path+' anonymous + member A + member B exact bytes')
    for(const user of ids)for(const value of [user.id,user.email,user.display,user.title,user.post])assert.ok(!bodies[0].includes(value),path+' leaked fixture data')
  }
  for(const [user,other] of [[ids[0],ids[1]],[ids[1],ids[0]]]){
    const page=user.page
    const mine=await page.goto(base+'/v2/mine');assert.equal(mine.headers()['x-rw-shell'],'hit')
    await page.getByText(user.title,{exact:true}).waitFor({state:'visible',timeout:18000})
    await page.getByText(user.display,{exact:true}).waitFor({state:'visible',timeout:18000})
    assert.equal(await page.getByText(other.title,{exact:true}).count(),0)
    assert.equal(await page.getByText(other.display,{exact:true}).count(),0)
    const own=await page.request.get(base+'/api/v2/posts');assert.equal(own.status(),200);const data=(await own.json()).data;assert.ok(data.some(p=>p.title===user.title));assert.ok(data.every(p=>p.title!==other.title))
    const alien=await page.request.get(base+'/api/v2/posts/'+other.post+'/draft');assert.ok([403,404].includes(alien.status()))
    const review=await page.request.get(base+'/api/v2/moderation/publications');assert.equal(review.status(),403)
    const dynamic=await page.request.get(base+'/v2/edit/'+user.post);assert.ok(!dynamic.headers()['x-rw-shell'])
    const reviewer=await page.request.get(base+'/v2/review');assert.ok(!reviewer.headers()['x-rw-shell'])
  }
  const anonymous=await anonPage.request.get(base+'/api/v2/posts');assert.equal(anonymous.status(),401)
  const unknown=await fetch(base+'/v2/mine',{headers:{Cookie:'__prerender_bypass=unknown'}});assert.equal(unknown.status,200);assert.equal(unknown.headers.has('x-rw-shell'),false)
  console.log('PASS two distinct actual GoTrue sessions, 12 exact generic documents, rendered own identity and draft, no other-account data, protected APIs and private/admin-like route exclusions')
}finally{
  if(browser)await browser.close()
  await stop()
  await new Promise(resolve=>proxy.close(resolve))
}