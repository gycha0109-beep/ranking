import assert from 'node:assert/strict'
import {createHmac,randomUUID} from 'node:crypto'
import {createServer,request} from 'node:http'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {setTimeout} from 'node:timers/promises'
import {rolldown} from 'rolldown'
const id='rankingwiki-launch-auth-20261220',base='http://127.0.0.1:57440',gateway='http://127.0.0.1:57443',mail='http://127.0.0.1:57424'
for(const [name,port] of [['mail','57424'],['gotrue','57426'],['rest','57428']]){
 const inspect=JSON.parse(execFileSync('docker',['inspect',id+'-'+name],{encoding:'utf8'}))[0]
 assert.equal(inspect.Name,'/'+id+'-'+name);assert.equal(inspect.State.Running,true);assert.deepEqual(Object.values(inspect.HostConfig.PortBindings).flat().map(x=>[x.HostIp,x.HostPort]),[['127.0.0.1',port]])
}
const db=JSON.parse(execFileSync('docker',['inspect',id+'-db'],{encoding:'utf8'}))[0]
assert.equal(db.Name,'/'+id+'-db');assert.equal(db.State.Running,true);assert.equal(Object.values(db.HostConfig.PortBindings??{}).flat().length,0);assert.equal(db.Mounts.find(x=>x.Destination==='/var/lib/postgresql/data').Name,'supabase_db_'+id)
const root=fileURLToPath(new URL('../',import.meta.url)),dir=mkdtempSync(join(root,'.auth-local-verify-'))
const fixtureSecret=readFileSync(join(process.env.TEMP,id,'local-fixture-secret.txt'),'utf8');assert.match(fixtureSecret,/^[a-z0-9]{64}$/i)
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),token=role=>{const p=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role,iss:'supabase',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600});return p+'.'+createHmac('sha256',fixtureSecret).update(p).digest('base64url')}
const anon=token('anon'),service=token('service_role');const env={RW_CF_FAST_AUTH:'1',RANKINGWIKI_V2_ENABLED:'1',RW_CF_READ_ONLY_PREVIEW:'0',NEXT_PUBLIC_SUPABASE_URL:gateway,NEXT_PUBLIC_SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service,RW_DEPLOYMENT_ENV:'preview'}
const proxy=createServer((req,res)=>{const p=req.url??'',auth=p.startsWith('/auth/v1/')?57426:null,pg=p.startsWith('/rest/v1/')?57428:null,port=auth??pg;if(!port)return res.writeHead(404).end();const headers={...req.headers};if(pg&&headers.authorization===undefined)headers.authorization='Bearer '+anon;const upstream=request({hostname:'127.0.0.1',port,path:p.slice((auth?'/auth/v1':'/rest/v1').length),method:req.method,headers},out=>{res.writeHead(out.statusCode??500,out.headers);out.pipe(res)});upstream.on('error',()=>res.writeHead(502).end());req.pipe(upstream)})
await new Promise((r,j)=>{proxy.once('error',j);proxy.listen(57443,'127.0.0.1',r)})
try{
 const b=await rolldown({input:{auth:join(root,'src/lib/v2/cloudflare-auth.ts'),session:join(root,'src/lib/supabase/cloudflare-session.ts')},platform:'node',external:['@supabase/ssr','@supabase/supabase-js','node:crypto']});await b.write({dir,format:'esm'});await b.close()
 const {serveCloudflareAuth}=await import(pathToFileURL(join(dir,'auth.js')).href),{createCloudflareSession}=await import(pathToFileURL(join(dir,'session.js')).href)
 for(let i=0;i<60;i++){if((await fetch(gateway+'/auth/v1/health').catch(()=>null))?.ok)break;if(i===59)throw Error('local auth unavailable');await setTimeout(250)}
 const ctx={waitUntil(){throw Error('analytics disabled in fixture')}}
 const jar=new Map(),other=new Map();const cookieHeader=j=>[...j].map(([k,v])=>k+'='+v).join('; ')
 const apply=(r,j)=>{for(const value of r.headers.getSetCookie()){const [pair]=value.split(';'),n=pair.indexOf('='),key=pair.slice(0,n),v=pair.slice(n+1);if(!v||/Max-Age=0/i.test(value))j.delete(key);else j.set(key,v)}return r}
 const req=(action,body,j=jar,origin=base,site='same-origin')=>new Request(base+'/api/v2/auth/'+action,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,'Sec-Fetch-Site':site,Cookie:cookieHeader(j)},body:JSON.stringify(body)})
 const call=async(action,body,j=jar)=>{const r=await serveCloudflareAuth(req(action,body,j),env,ctx);assert.ok(r);assert.match(r.headers.get('cache-control'),/no-store/);apply(r,j);return r.json()}
 const email='fastauth-'+randomUUID().slice(0,12)+'@example.test',pw='Fast-auth-'+randomUUID()+'!',display='Fast local '+randomUUID().slice(0,8)
 assert.equal((await serveCloudflareAuth(req('signup',{email,pw},jar,'https://example.invalid','cross-site'),env,ctx)).status,403)
 assert.equal((await serveCloudflareAuth(req('signup',{email,pw}),{...env,RW_CF_READ_ONLY_PREVIEW:'1'},ctx)).status,404)
 assert.equal((await call('signup',{email,password:pw,displayName:display,analyticsContext:'v2'})).ok,true)
 const duplicate=await call('signup',{email:'duplicate-'+email,password:pw,displayName:' '+display.toUpperCase()+' '});assert.equal(duplicate.ok,false);assert.match(duplicate.error,/닉네임/)
 const unconfirmed=await call('signin',{email,password:pw});assert.equal(unconfirmed.ok,false);assert.match(unconfirmed.error,/이메일 인증/)
 let message;for(let i=0;i<45;i++){const found=(await (await fetch(mail+'/api/v1/messages')).json()).messages?.find(m=>m.To?.some(t=>t.Address===email));if(found){message=await (await fetch(mail+'/api/v1/message/'+encodeURIComponent(found.ID))).json();break}await setTimeout(300)}
 assert.ok(message);const link=new URL(message.HTML.match(/href="([^"]*\/auth\/v1\/verify[^"]+)"/)[1].replaceAll('&amp;','&'));assert.equal(link.origin,'http://127.0.0.1:57421');assert.equal(link.pathname,'/auth/v1/verify');assert.equal(link.searchParams.get('type'),'signup');assert.equal(new URL(link.searchParams.get('redirect_to')).origin,base)
 const verify=await fetch(gateway+link.pathname+link.search,{redirect:'manual'});assert.ok([302,303].includes(verify.status))
 const wrong=await call('signin',{email,password:'Not-the-password!'});assert.equal(wrong.ok,false)
 for(const j of [jar,other]){assert.equal((await call('signin',{email,password:pw},j)).ok,true);assert.ok([...j.keys()].some(k=>k.startsWith('sb-')&&k.includes('auth-token')))}
 const getSession=j=>createCloudflareSession(new Request(base+'/api/v2/me/identity',{headers:{Cookie:cookieHeader(j)}}),env)
 const getUser=async j=>(await (await getSession(j)).client.auth.getUser()).data.user
 assert.equal((await getUser(jar))?.email,email);assert.equal((await getUser(other))?.email,email)
 const session=await getSession(jar);assert.equal((await session.client.auth.refreshSession()).error,null);const refreshed=session.applyCookies(new Response(null));assert.ok(refreshed.headers.getSetCookie().length);apply(refreshed,jar);assert.equal((await getUser(jar))?.email,email)
 assert.equal((await call('signout',{},jar)).ok,true);assert.equal(await getUser(jar),null);assert.equal((await getUser(other))?.email,email);assert.equal((await call('signout',{},other)).ok,true)
 console.log('PASS real local Auth/Mailpit: CSRF and preview denial, signup, normalized nickname conflict, email gate, confirmation, wrong password, login/cookies, refresh, local-only logout with second device preserved')
}finally{await new Promise(r=>proxy.close(r));if(resolve(dir).startsWith(resolve(root,'.auth-local-verify-')))rmSync(dir,{recursive:true,force:true})}
