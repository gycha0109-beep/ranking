import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
const hooks=registerHooks({resolve(specifier,ctx,next){if(specifier.startsWith('.')&&!/\.[cm]?[jt]sx?$/.test(specifier))return next(specifier+'.ts',ctx);return next(specifier,ctx)}})
const {serveCloudflareTopicTick}=await import('../src/lib/v2/cloudflare-topic-tick.ts')
const {topicTickConfig,topicTickSignature}=await import('../src/lib/v2/topic-tick-contract.ts')
const origin='https://rankingwiki.gycha0109.workers.dev',env={RW_DEPLOYMENT_ENV:'production',RANKINGWIKI_V2_ENABLED:'1',RW_CF_READ_ONLY_PREVIEW:'0',RW_V2_TOPIC_SCHEDULE_ENABLED:'1',RW_V2_TOPIC_SCHEDULE_ORIGIN:origin,NEXT_PUBLIC_SITE_URL:origin,RW_V2_TOPIC_SCHEDULE_SECRET:'ac'.repeat(32),NEXT_PUBLIC_SUPABASE_URL:'https://database.example',SUPABASE_SERVICE_ROLE_KEY:'local-test-only'}
const cfg=topicTickConfig(env), stamp=String(Math.floor(Date.now()/1000))
const req=()=>new Request(origin+'/api/private/v2-topic-tick',{method:'POST',headers:{host:new URL(origin).host,'x-rankingwiki-tick-at':stamp,'x-rankingwiki-tick-signature':topicTickSignature(cfg,stamp)}})
const calls=[]
const read=async(url,init)=>{const name=new URL(url).pathname.split('/').at(-1);calls.push({name,body:JSON.parse(init.body)});assert.equal(new Headers(init.headers).get('apikey'),'local-test-only');return Response.json(name==='v2_claim_topic_tick_v1'?true:[])}
assert.equal((await serveCloudflareTopicTick(req(),{...env,RW_CF_READ_ONLY_PREVIEW:'1'},read)).status,404)
assert.equal((await serveCloudflareTopicTick(new Request(origin+'/api/private/v2-topic-tick',{method:'POST'}),env,read)).status,404)
assert.equal(calls.length,0)
let result=await serveCloudflareTopicTick(req(),env,read);assert.equal(result.status,200);assert.deepEqual(await result.json(),{status:'ok',pending:0,completed:0,stale:0,failed:0});assert.deepEqual(calls.map(x=>x.name),['v2_claim_topic_tick_v1','v2_pending_topics']);assert.deepEqual(calls[0].body,{p_at:Number(stamp)})
result=await serveCloudflareTopicTick(req(),env,async()=>Response.json(false));assert.equal(result.status,204)
assert.equal((await serveCloudflareTopicTick(req(),env,async()=>new Response(null,{status:503}))).status,503)
console.log('Cloudflare tick: signed canonical request, preview denial, replay, bounded RPC and database outage pass.')
