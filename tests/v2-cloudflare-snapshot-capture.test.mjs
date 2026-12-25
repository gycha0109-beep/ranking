import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { copyFile,mkdir,mkdtemp,readFile,readdir,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
const base=await mkdtemp(join(tmpdir(),'rw-snapshot-capture-test-'))
const project=resolve(base)
const script=join(project,'scripts','capture-cloudflare-article-snapshots.mjs')
const catalogPath=join(project,'src','app','v2','[[...screen]]','starter-content.json')
const assets=join(project,'.cloudflare','output','v1','workers','default','assets')
await mkdir(join(project,'scripts'),{recursive:true})
await mkdir(join(project,'src','app','v2','[[...screen]]'),{recursive:true})
await mkdir(assets,{recursive:true})
await copyFile(new URL('../scripts/capture-cloudflare-article-snapshots.mjs',import.meta.url),script)
await mkdir(join(project,'src','lib','v2'),{recursive:true})
await copyFile(new URL('../src/lib/v2/cloudflare-shell-snapshot.mjs',import.meta.url),join(project,'src','lib','v2','cloudflare-shell-snapshot.mjs'))
await copyFile(new URL('../src/lib/v2/static-document-navigation.mjs',import.meta.url),join(project,'src','lib','v2','static-document-navigation.mjs'))
await writeFile(catalogPath,JSON.stringify(Array.from({length:600},(_,i)=>({id:'RW'+String(i+1).padStart(3,'0')}))))
const attempts=new Map()
let mode='success',active=0,peak=0
const png=Buffer.alloc(24);png.writeUInt32BE(1200,16);png.writeUInt32BE(630,20)
const server=createServer(async(req,res)=>{
  active++;peak=Math.max(peak,active)
  const finish=(status,headers,body)=>{res.writeHead(status,headers);res.end(body);active--}
  await sleep(20)
  const path=new URL(req.url,'http://127.0.0.1').pathname
  let id,kind
  if(path==='/rest/v1/rpc/v2_starter_get'){
    let body='';for await(const c of req)body+=c
    id=JSON.parse(body).p_id.toLowerCase();kind='db'
    assert.equal(req.headers.apikey,'fixture-anon')
  }else{
    const match=/^\/v2\/(starter|starter-share)\/(rw\d{3})$/.exec(path)
    if(!match)return finish(404,{},'not found')
    kind=match[1];id=match[2]
  }
  const key=kind+id;attempts.set(key,(attempts.get(key)??0)+1)
  if(mode==='success'&&key==='dbrw001'&&attempts.get(key)===1)return finish(429,{'retry-after':'0'},'retry')
  if(mode==='success'&&key==='starter-sharerw002'&&attempts.get(key)===1)return finish(503,{},'retry')
  if(mode==='failure'&&id==='rw002'&&kind==='starter')return finish(403,{},'permanent')
  if(kind==='db'){
    const entry={id:id.toUpperCase(),title:'Fixture '+id}
    if(mode==='change'&&id==='rw001'&&attempts.get(key)>1)entry.title+=' changed'
    return finish(200,{'content-type':'application/json'},JSON.stringify(id==='rw006'?null:entry))
  }
  if(kind==='starter-share')return finish(200,{'content-type':'image/png'},png)
  return finish(200,{'content-type':'text/html','x-robots-tag':'noindex'},'<html>Fixture '+id+' <link rel="canonical" href="https://ranking.example.test/v2/starter/'+id+'"/></html>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const env={...process.env,RW_SNAPSHOT_RENDER_ORIGIN:origin,NEXT_PUBLIC_SUPABASE_URL:origin,NEXT_PUBLIC_SUPABASE_ANON_KEY:'fixture-anon',NEXT_PUBLIC_SITE_URL:'https://ranking.example.test',RW_DEPLOYMENT_ENV:'preview',RW_V2_SEARCH_INDEX_ENABLED:'0',RW_SNAPSHOT_CONCURRENCY:'3'}
const ids=['rw001','rw002','rw003','rw004','rw005','rw006']
const run=(extraEnv={})=>new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,[script,...ids],{env:{...env,...extraEnv},stdio:['ignore','pipe','pipe']})
 let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c)
 child.on('error',reject);child.on('exit',code=>resolve({code,out,err}))
})
try{
  const output=join(assets,'__rw_snapshots')
  let result=await run()
  assert.equal(result.code,0,result.err);assert.equal(JSON.parse(result.out.trim().split('\n').at(-1)).written,5)
  assert.equal(attempts.get('dbrw001'),3);assert.equal(attempts.get('starter-sharerw002'),2)
  assert.ok(peak>=2&&peak<=3,'bounded default concurrency: '+peak)
  const list=await readdir(output);assert.equal(list.length,15);assert.ok(!list.includes('rw006.json'))
  const original=await readFile(join(output,'rw001.json'),'utf8')
  mode='failure';attempts.clear();result=await run();assert.notEqual(result.code,0);assert.equal(attempts.get('starterrw002'),1)
  assert.equal(await readFile(join(output,'rw001.json'),'utf8'),original);assert.deepEqual(await readdir(output),list)
  mode='change';attempts.clear();result=await run();assert.notEqual(result.code,0);assert.match(result.err,/publication changed/);assert.equal(await readFile(join(output,'rw001.json'),'utf8'),original)
  result=await run({RW_SNAPSHOT_CONCURRENCY:'5'});assert.notEqual(result.code,0);assert.match(result.err,/must be 1/)
  mode='success';attempts.clear();peak=0;result=await run({RW_SNAPSHOT_CONCURRENCY:'4'});assert.equal(result.code,0,result.err);assert.ok(peak>=3&&peak<=4)
  console.log('PASS bounded capture workers, 429/503 retry, 403 no retry, publication digest rejection, unavailable exclusion, atomic previous-batch retention and max4 validation')
}finally{
  await new Promise(resolve=>server.close(resolve))
  assert.ok(project.startsWith(resolve(tmpdir())+String.raw`\rw-snapshot-capture-test-`)||project.startsWith(resolve(tmpdir())+'/rw-snapshot-capture-test-'))
  await rm(project,{recursive:true,force:true})
}
