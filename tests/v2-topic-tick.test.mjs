import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { transpileModule, ScriptTarget, ModuleKind } from 'typescript'
import { runTopicWorker } from '../scripts/v2-topic-worker.mjs'

const src=readFileSync(new URL('../src/lib/v2/topic-tick-contract.ts',import.meta.url),'utf8')
const { topicTickConfig, topicTickSignature, verifyTopicTick }=await import('data:text/javascript;base64,'+Buffer.from(transpileModule(src,{compilerOptions:{target:ScriptTarget.ES2022,module:ModuleKind.ESNext}}).outputText).toString('base64'))
const origin='https://ranking-rho-three.vercel.app'
const env={VERCEL_ENV:'production',RANKINGWIKI_V2_ENABLED:'1',RW_V2_TOPIC_SCHEDULE_ENABLED:'1',RW_V2_TOPIC_SCHEDULE_ORIGIN:origin,RW_V2_TOPIC_SCHEDULE_SECRET:'ac'.repeat(32)}
const cfg=topicTickConfig(env)
test('off, previews and malformed origins never authenticate',()=>{
  assert.ok(cfg)
  for(const o of [{RW_V2_TOPIC_SCHEDULE_ENABLED:'0'},{VERCEL_ENV:'preview'},{RW_V2_VISUAL_PREVIEW:'1'},{RW_V2_TOPIC_SCHEDULE_ORIGIN:origin+'/path'},{RW_V2_TOPIC_SCHEDULE_SECRET:'test'}])assert.equal(topicTickConfig({...env,...o}),null)
})
test('HMAC is bound to canonical host, timestamp, and signing key',()=>{
  const current=1800000000, stamp=String(current)
  const heads=new Headers({'host':cfg.host,'x-rankingwiki-tick-at':stamp,'x-rankingwiki-tick-signature':topicTickSignature(cfg,stamp)})
  assert.equal(verifyTopicTick(cfg,heads,current),current)
  assert.equal(verifyTopicTick(cfg,heads,current+91),null)
  assert.equal(verifyTopicTick(cfg,heads,current-16),null)
  heads.set('host','preview-ranking.vercel.app')
  assert.equal(verifyTopicTick(cfg,heads,current),null)
  heads.set('host',cfg.host)
  heads.set('x-rankingwiki-tick-at',String(current-1))
  assert.equal(verifyTopicTick(cfg,heads,current),null)
})
const id = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0')
test('shared worker preserves CAS, stale and failure behavior and passes aggregate result',async()=>{
  const topic=id(1),inputHash='1'.repeat(64),commits=[]
  const selected=[2,3,4].map(n=>({authorId:id(n),postId:id(n+10),versionId:id(n+20),itemIds:[id(50),id(51)],selected:true}))
  const stats=await runTopicWorker(async(name,args)=>{
    if(name==='v2_pending_topics')return [topic,id(8),id(9)]
    if(name==='v2_get_topic_work'){
      if(args.p_topic===id(8))return null
      if(args.p_topic===id(9))return {topicId:id(9),inputHash:'invalid'}
      return {topicId:topic,inputHash,members:selected}
    }
    assert.equal(name,'v2_commit_topic_snapshot')
    commits.push(args)
    return true
  },4)
  assert.deepEqual(stats,{pending:3,completed:1,stale:1,failed:1})
  assert.equal(commits.length,1)
  assert.equal(commits[0].p_input_hash,inputHash)
  assert.equal(commits[0].p_result.eligibleAuthorCount,3)
})

test('Cloudflare production scheduler is bound to the exact canonical Worker origin',()=>{
 const origin='https://rankingwiki.gycha0109.workers.dev';
 const cf={...env,VERCEL_ENV:'preview',RW_DEPLOYMENT_ENV:'production',NEXT_PUBLIC_SITE_URL:origin,RW_V2_TOPIC_SCHEDULE_ORIGIN:origin};
 const configured=topicTickConfig(cf);assert.ok(configured);
 assert.equal(topicTickConfig({...cf,RW_DEPLOYMENT_ENV:'preview'}),null);
 assert.equal(topicTickConfig({...cf,NEXT_PUBLIC_SITE_URL:'https://wrong.example'}),null);
 assert.equal(topicTickConfig({...cf,RW_V2_TOPIC_SCHEDULE_ORIGIN:'https://myeongha.gycha0109.workers.dev'}),null);
});
