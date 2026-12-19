import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer, request } from 'node:http'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const appPort=4249, dataPort=4250
const origin='https://ranking-rho-three.vercel.app'
const host=new URL(origin).host
const key='ac'.repeat(32)
const id=(n)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const topic=id(1), inputHash='a'.repeat(64)
const operations=[]
let claimed=false
const db=createServer(async (req,res)=>{
  const rpc=(req.url??'').split('/').at(-1)
  const pages={
    v2_claim_topic_tick_v1:()=>{const first=!claimed;claimed=true;return first},
    v2_pending_topics:()=>[topic],
    v2_get_topic_work:()=>({topicId:topic,inputHash,members:[2,3,4].map(n=>({postId:id(n+10),authorId:id(n),versionId:id(n+20),itemIds:[id(50),id(51)],selected:true}))}),
    v2_commit_topic_snapshot:(p)=>{
      assert.equal(p.p_topic,topic);assert.equal(p.p_input_hash,inputHash);assert.equal(p.p_result.eligibleAuthorCount,3);return true
    },
  }
  try{
    assert.equal(req.method,'POST');assert.ok(pages[rpc])
    let text='';for await(const chunk of req)text+=chunk
    operations.push(rpc)
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(pages[rpc](JSON.parse(text))))
  }catch{res.writeHead(500,{'Content-Type':'application/json'});res.end('null')}
})
function post(extra={}){
  return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:appPort,path:'/api/private/v2-topic-tick',method:'POST',headers:{Host:host,...extra}},res=>{
     let b='';res.on('data',c=>b+=c);res.on('end',()=>resolve({status:res.statusCode,body:b,headers:res.headers}))
    });req.on('error',reject);req.end()
  })
}
function sign(seconds){
  return {'X-RankingWiki-Tick-At':String(seconds),'X-RankingWiki-Tick-Signature':createHmac('sha256',Buffer.from(key,'hex')).update(['rankingwiki:v2:topic-tick:v1',origin,seconds].join('\n')).digest('hex')}
}
await new Promise((resolve,reject)=>{db.once('error',reject);db.listen(dataPort,'127.0.0.1',resolve)})
let app
try{
 const next=fileURLToPath(new URL('../node_modules/next/dist/bin/next',import.meta.url))
 app=spawn(process.execPath,[next,'start','-H','127.0.0.1','-p',String(appPort)],{stdio:'inherit',env:{
   ...process.env,NEXT_TELEMETRY_DISABLED:'1',VERCEL_ENV:'production',RANKINGWIKI_V2_ENABLED:'1',RW_V2_VISUAL_PREVIEW:'0',
   RW_V2_TOPIC_SCHEDULE_ENABLED:'1',RW_V2_TOPIC_SCHEDULE_ORIGIN:origin,RW_V2_TOPIC_SCHEDULE_SECRET:key,
   NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+dataPort,NEXT_PUBLIC_SUPABASE_ANON_KEY:'fixture-public-key',SUPABASE_SECRET_KEY:'fixture-unused-key',
 }})
 let ready=false
 for(let i=0;i<60;i++){try{await post();ready=true;break}catch{await sleep(250)}}
 assert.ok(ready,'Next production build must be running locally')
 const now=Math.floor(Date.now()/1000)
 assert.equal((await post()).status,404)
 assert.equal((await post(sign(now-100))).status,404)
 assert.equal((await post({...sign(now),Host:'ranking-preview.vercel.app'})).status,404)
 assert.deepEqual(operations,[])
 const good=await post(sign(now))
 assert.equal(good.status,200)
 assert.deepEqual(JSON.parse(good.body),{status:'ok',pending:1,completed:1,stale:0,failed:0})
 assert.match(good.headers['x-robots-tag'],/noindex/)
 assert.equal((await post(sign(now))).status,204)
 assert.deepEqual(operations,['v2_claim_topic_tick_v1','v2_pending_topics','v2_get_topic_work','v2_commit_topic_snapshot','v2_claim_topic_tick_v1'])
 console.log('PASS production-rendered local POST: unsigned/expired/wrong-host deny, one authorized rebuild, duplicate 204')
}finally{
 if(app){app.kill();await Promise.race([new Promise(r=>app.once('exit',r)),sleep(1500)])}
 await new Promise(r=>db.close(r))
}
