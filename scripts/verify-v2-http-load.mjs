// Fixed local-only HTTP read + concurrent publish workload.
import {createRequire} from 'node:module'
import {createClient} from '@supabase/supabase-js'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const base='http://127.0.0.1:3047'
const url=process.env.NEXT_PUBLIC_SUPABASE_URL
const container=process.env.RW_UI_FIXTURE_CONTAINER
assert.equal(url,'http://127.0.0.1:55421')
assert.match(container??'',/^supabase_db_rankingwiki-v2-replay-[a-f0-9]{10}$/)
assert.equal(execFileSync('docker',['inspect','--format','{{.Name}}',container],{encoding:'utf8'}).trim(),'/'+container)
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.RW_PLAYWRIGHT_MODULE)
const admin=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
const browser=await chromium.launch({headless:true,...(process.env.RW_CHROME_PATH?{executablePath:process.env.RW_CHROME_PATH}:{})})
const drafts=[]
const readers=[],writers=[],failures=[]
const stats=a=>{const s=[...a].sort((x,y)=>x-y);return {count:s.length,mean_ms:Math.round(s.reduce((x,y)=>x+y,0)/s.length),p95_ms:Math.round(s[Math.ceil(s.length*.95)-1]),max_ms:Math.round(s.at(-1))}}
const entries=[{item_id:'11111111-1111-4111-8111-111111111111',label:'Game A'},{item_id:'22222222-2222-4222-8222-222222222222',label:'Game B'}]
async function request(ctx,endpoint,method,body,headers={}){
 const r=await ctx.request.fetch(base+'/api/v2/'+endpoint,{method,headers:{Origin:base,...headers},...(body===undefined?{}:{data:body}),timeout:15000})
 if(!r.ok())throw Error(endpoint+' HTTP '+r.status())
 return (await r.json()).data
}
async function prepare(i){
 const email='load-ui-'+i+'-'+randomUUID().slice(0,8)+'@fixture.invalid',password='Fixture-'+randomUUID()+'!'
 const displayName='Load test '+i
 const u=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:displayName,rankingwiki_signup:'v2'}})
 assert.ifError(u.error)
 const ctx=await browser.newContext(),p=await ctx.newPage()
 await p.goto(base+'/login?next=%2Fv2%2Fmine')
 await p.locator('#email').fill(email);await p.locator('#password').fill(password)
 await p.locator('#password').press('Enter');await p.waitForURL('**/v2/mine',{timeout:45000})
 const newIdentity=await request(ctx,'me/identity','GET');assert.equal(newIdentity.handle,null);assert.equal(newIdentity.display_name,displayName);assert.match(newIdentity.recovery_key,/^[a-f0-9]{64}$/)
 let handle
 for(let j=0;j<4;j++){
  const slug='load-publish-'+randomUUID()
  const id=await request(ctx,'posts','POST',{slug},{'Idempotency-Key':slug})
  const rev=await request(ctx,'posts/'+id+'/draft','PUT',{title:'Load publication '+slug,criteria_text:'Overall preference',body:'',locale:'ko-KR',visibility:'public',entries},{'If-Match':'0'})
  assert.equal(rev,1)
  if(j===0){
   const author=await request(ctx,'me/identity','GET')
   assert.equal(author.display_name,displayName)
   assert.match(author.handle,/^rw-[a-f0-9]{27}$/)
   handle=author.handle
  }
  drafts.push({ctx,id,rev,slug,handle})
 }
 await p.close()
}
try{
 for(let i=0;i<8;i++)await prepare(i)
 assert.equal(drafts.length,32)
 assert.equal(new Set(drafts.map(d=>d.handle)).size,8)
 // Route handlers, rather than the middleware, must enforce these boundaries.
 const protectedPath=base+'/api/v2/posts/'+drafts[0].id+'/publish'
 const unauth=await fetch(protectedPath,{method:'POST',headers:{Origin:base,'If-Match':'1'}})
 assert.equal(unauth.status,401)
 const cross=await drafts[0].ctx.request.post(protectedPath,{headers:{Origin:'https://untrusted.invalid','If-Match':'1'}})
 assert.equal(cross.status(),403)
 const warm=await fetch(base+'/api/v2/browse',{signal:AbortSignal.timeout(15000)})
 assert.equal(warm.status,200);assert.equal((await warm.json()).data.posts.length,24)
 const start=performance.now(),tasks=new Set()
 let peak=0,dropped=0
 function launch(fn){const task=fn().catch(e=>failures.push(String(e))).finally(()=>tasks.delete(task));tasks.add(task);peak=Math.max(peak,tasks.size)}
 for(let i=0;i<600;i++){
  const due=start+i*50;await delay(Math.max(0,due-performance.now()))
  if(tasks.size>=48){dropped++;continue}
  launch(async()=>{const r=await fetch(base+'/api/v2/browse',{signal:AbortSignal.timeout(15000)});assert.equal(r.status,200);const j=await r.json();assert.equal(j.data.posts.length,24);readers.push(performance.now()-due)})
  if([100,200,300,400].includes(i)){
   const offset=(i/100-1)*8
   for(let j=0;j<8;j++){
    // One simultaneous write per distinct author.
    const d=drafts[j*4+offset/8];launch(async()=>{const t=performance.now();const r=await request(d.ctx,'posts/'+d.id+'/publish','POST',undefined,{'If-Match':String(d.rev)});assert.equal(r.decision,'pending');d.version=r.version_id;writers.push(performance.now()-t)})
   }
  }
 }
 await Promise.allSettled([...tasks])
 const elapsed=performance.now()-start
 const summary={reads:stats(readers),publishes:stats(writers),elapsed_ms:Math.round(elapsed),peak_inflight:peak,dropped,errors:failures.length,actual_reads_per_second:Math.round(readers.length/elapsed*10000)/10}
 console.log('V2_HTTP_LOAD_RESULT='+JSON.stringify(summary))
 if(failures.length)console.error(failures.slice(0,5).join('\n'))
 assert.equal(readers.length,600);assert.equal(writers.length,32);assert.equal(failures.length+dropped,0)
 // Same revision retry must return the same immutable version and remain non-public.
 for(const d of drafts){
  const r=await request(d.ctx,'posts/'+d.id+'/publish','POST',undefined,{'If-Match':String(d.rev)})
  assert.equal(r.version_id,d.version);assert.equal(r.decision,'pending')
  const read=await fetch(base+'/api/v2/users/'+d.handle+'/posts/'+d.slug)
  assert.equal(read.status,404)
 }
 console.log('PASS: all 32 publish retries identical; pending posts remain private.')
 assert.ok(summary.reads.p95_ms<=400,'HTTP read target exceeded')
 assert.ok(summary.publishes.p95_ms<=750,'Publish target exceeded')
 console.log('V2_HTTP_LOAD_PASS')
}finally{await browser.close()}
