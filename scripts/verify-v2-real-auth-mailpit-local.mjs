import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { createServer, request } from 'node:http'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn,execFileSync } from 'node:child_process'
import { setTimeout } from 'node:timers/promises'

const base='http://127.0.0.1:57440', gateway='http://127.0.0.1:57421', mail='http://127.0.0.1:57424'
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
const gate=execFileSync('docker',['exec',id+'-db','psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-At','-c',
  "update private.v2_feature_gate set enabled=true where singleton returning enabled;"],{encoding:'utf8'})
assert.match(gate,/^t/m)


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
await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(57421,'127.0.0.1',resolve)})
const appEnv={...process.env,NEXT_PUBLIC_SUPABASE_URL:gateway,NEXT_PUBLIC_SUPABASE_ANON_KEY:anon,NEXT_PUBLIC_SITE_URL:base,
  VERCEL_ENV:'preview',NEXT_TELEMETRY_DISABLED:'1',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:service,
  ADMIN_BOOTSTRAP_EMAIL:'',RANKINGWIKI_V2_ENABLED:'1',RW_V2_SEARCH_INDEX_ENABLED:'0',RW_V2_STARTER_PREVIEW:'0',
  RW_V2_STARTER_DB_READS:'0',RW_V2_VISUAL_PREVIEW:'0'}
const appBin=fileURLToPath(new URL('../node_modules/next/dist/bin/next',import.meta.url))
const run=(args)=>spawn(process.execPath,[appBin,...args],{env:appEnv,stdio:'inherit'})
const finished=c=>new Promise((resolve,reject)=>{c.once('error',reject);c.once('exit',(code)=>code===0?resolve():reject(new Error('Next exited '+code)))})
const require=createRequire(import.meta.url)
const {chromium}=require(join(process.env.TEMP,'rankingwiki-v2-browser-tools','node_modules','playwright'))
const chrome=join(process.env.LOCALAPPDATA,'ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const email='rw-auth-'+randomUUID().slice(0,12)+'@example.test'
const pw='Ranking-FX-'+randomUUID()+'!'
const display='격리 가입 검증 '+randomUUID().slice(0,8)
let app,browser
try {
  for(let i=0;i<48;i++){
    try { if((await fetch(gateway+'/auth/v1/health')).ok && (await fetch(mail+'/api/v1/messages')).ok)break } catch {}
    if(i===47)throw Error('Isolated Auth or local mail sink not ready')
    await setTimeout(250)
  }
  if(!process.argv.includes('--reuse-build')) await finished(run(['build']))
  app=run(['start','-H','127.0.0.1','-p','57440'])
  for(let i=0;i<100;i++){
    try { if((await fetch(base+'/login')).ok) break } catch {}
    if(i===99)throw Error('App readiness failed')
    await setTimeout(250)
  }
  browser=await chromium.launch({executablePath:chrome,headless:true})
  const context=await browser.newContext()
  await context.route('**/*',route=>{
    const u=new URL(route.request().url())
    return [base,gateway,mail].includes(u.origin)?route.continue():route.abort()
  })
  const page=await context.newPage()
  const path='/v2/mine', entry=base+'/login?next='+encodeURIComponent(path)
  const protectedPath=base+'/api/v2/posts'
  const status=async()=> (await page.request.get(protectedPath)).status()
  await page.goto(entry)
  assert.equal(await status(),401)
  await page.getByRole('button',{name:'회원가입',exact:true}).click()
  await page.locator('#display-name').fill(display)
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(pw)
  await page.locator('form:has(#email) button[type="submit"]').click()
  await page.getByRole('status').getByText(/회원가입/).waitFor({timeout:15000})
  const duplicatePage=await context.newPage()
  await duplicatePage.goto(entry)
  await duplicatePage.getByRole('button',{name:'회원가입',exact:true}).click()
  await duplicatePage.locator('#display-name').fill(' '+display.toUpperCase()+' ')
  await duplicatePage.locator('#email').fill('duplicate-'+email)
  await duplicatePage.locator('#password').fill(pw)
  await duplicatePage.locator('form:has(#email) button[type="submit"]').click()
  await duplicatePage.getByRole('alert').getByText(/이미 사용 중인 닉네임/).waitFor({timeout:15000})
  await duplicatePage.close()
  const login=async()=>{
    await page.locator('#email').fill(email)
    await page.locator('#password').fill(pw)
    await page.locator('form:has(#email) button[type="submit"]').click()
  }
  await login()
  await page.getByRole('alert').getByText(/이메일 인증/).waitFor({timeout:15000})
  assert.equal(await status(),401,'unconfirmed users cannot access protected V2')
  let message=null
  for(let i=0;i<45;i++){
    const data=await (await fetch(mail+'/api/v1/messages')).json()
    const result=(data.messages??[]).find(x=>x.To?.some(t=>t.Address===email))
    if(result){message=await (await fetch(mail+'/api/v1/message/'+encodeURIComponent(result.ID))).json();break}
    await setTimeout(300)
  }
  assert.ok(message,'signup delivered a message to the local sink')
  const anchor=(message.HTML??'').match(/href="([^"]*\/auth\/v1\/verify[^"]+)"/)?.[1]
  assert.ok(anchor,'local confirmation link missing')
  const confirmation=new URL(anchor.replaceAll('&amp;','&'))
  assert.equal(confirmation.origin,gateway)
  assert.equal(confirmation.pathname,'/auth/v1/verify')
  assert.equal(confirmation.searchParams.get('type'),'signup')
  assert.equal(new URL(confirmation.searchParams.get('redirect_to')).origin,base)
  await page.goto(confirmation.href)
  assert.equal(new URL(page.url()).origin,base)
  await page.goto(entry)
  await login()
  await page.waitForURL(base+path,{timeout:18000})
  assert.equal(await status(),200)
  await page.getByRole('button',{name:'로그아웃',exact:true}).click()
  await page.waitForURL(base+'/v2',{timeout:18000})
  assert.equal(await status(),401)
  await page.goto(entry)
  await login()
  await page.waitForURL(base+path,{timeout:18000})
  assert.equal(await status(),200)
  console.log('PASS: real browser signup → blocked before confirmation → local SMTP confirmation link → password login → protected API 200 → logout APIs 401 → second login 200')
} finally {
  if(browser)await browser.close()
  if(app&&app.exitCode===null){const done=new Promise(resolve=>app.once('exit',resolve));app.kill();await done}
  await new Promise(resolve=>proxy.close(resolve))
}
