import assert from 'node:assert/strict'
import {runTopicWorker} from '../../../scripts/v2-topic-worker.mjs'

const authorA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const authorB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const authorC='dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const reviewer='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const idA='11111111-1111-4111-8111-111111111111'
const idB='22222222-2222-4222-8222-222222222222'
const rpc=async(tx,name,...parameters)=>(await tx.query('SELECT public.'+name+'('+parameters.map((_,i)=>'$'+(i+1)).join(',')+') AS data',parameters)).rows[0]?.data
export async function citizenWindow(db,article){
 // Fixture IDs/participants exist only in this in-process test database. The
 // catalog seed itself and deployed RPCs gain no fabricated accounts or content.
 assert.equal(article.type,'참여')
 const [a,b]=article.items.map(i=>i.label)
 await db.query('UPDATE public.items SET title=CASE WHEN id=$1 THEN $2 ELSE $3 END WHERE id IN ($1,$4)',[idA,a,b,idB])
 await db.query("INSERT INTO public.profiles(id,display_name) VALUES($1,'Citizen browser author C')",[authorC])
 const as=async(who,fn)=>db.transaction(async tx=>{
  await tx.exec(who?'SET LOCAL ROLE authenticated':'SET LOCAL ROLE anon')
  if(who)await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[who])
  return fn(tx)
 })
 const question={subject:article.title,intent:article.criteria,method:'subjective',direction:'higher',candidates:'open',
  limits:Object.fromEntries(['scope','platform','market','budget','period','edition'].map(k=>[k,{kind:'any'}]))}
 const choices=[{item_id:idA,label:a},{item_id:idB,label:b}]
 const readers=()=>as(null,tx=>rpc(tx,'v2_starter_reader_posts',article.id))
 const origin=post=>as(null,tx=>rpc(tx,'v2_starter_post_origin',post))
 const topic=()=>as(null,tx=>rpc(tx,'v2_get_topic',topicId))
 const articleTopic=()=>as(null,tx=>rpc(tx,'v2_starter_citizen_topic',article.id))
 const back=()=>as(null,tx=>rpc(tx,'v2_starter_topic_sources',topicId))
 let topicId
 const contributors=[]
 async function submit(author,slug,order,visibility='public'){
  const p=await as(author,async tx=>{
   const post=await rpc(tx,'v2_starter_create_post',article.id,slug,slug)
   const rev=await rpc(tx,'v2_save_draft',post,0,slug,article.criteria,'','ko-KR',visibility,JSON.stringify(order))
   return {post,...await rpc(tx,'v2_publish_post',post,rev)}
  })
  return p
 }
 for(const [i,who] of [authorA,authorB,authorC].entries()){
  const handle=['citizen-a','citizen-b','citizen-c'][i]
  await as(who,tx=>rpc(tx,'v2_set_author_handle',handle))
  const p=await submit(who,handle+'-ranking',i===2?[...choices].reverse():choices)
  assert.equal(await origin(p.post),null)
  assert(!(await readers()).some(x=>x.id===p.post))
  await assert.rejects(as(who,tx=>rpc(tx,'v2_confirm_question',p.version_id,JSON.stringify(question))),e=>e.code==='42501')
  assert.equal(await as(reviewer,tx=>rpc(tx,'v2_review_publication',p.version_id,true)),'approved')
  assert.deepEqual(await origin(p.post),{id:article.id,title:article.title})
  const tid=await as(reviewer,tx=>rpc(tx,'v2_confirm_question',p.version_id,JSON.stringify(question)))
  if(topicId)assert.equal(tid,topicId)
  topicId=tid
  contributors.push({who,post:p.post})
 }
 const draft=await submit(authorA,'citizen-unapproved',choices)
 assert.equal(await origin(draft.post),null)
 await assert.rejects(as(authorA,tx=>rpc(tx,'v2_select_topic_post',topicId,draft.post)),e=>['P0002','42501','22023'].includes(e.code))
 const select=({who,post})=>as(who,tx=>rpc(tx,'v2_select_topic_post',topicId,post))
 const link=(id=article.id)=>as(reviewer,tx=>rpc(tx,'v2_starter_review_citizen_topic','link',id,topicId,'Fixture exact published question and source'))
 assert.deepEqual(await articleTopic(),{topic:null})
 await assert.rejects(link(),e=>e.code==='P0002')
 await assert.rejects(as(authorA,tx=>rpc(tx,'v2_get_topic_work',topicId)),e=>e.code==='42501')
 await select(contributors[0]);await select(contributors[1])
 assert.deepEqual(await link(),{linked:topicId})
 assert.deepEqual(await back(),[{id:article.id,title:article.title}])
 const worker=async()=>{
  const stats=await runTopicWorker((name,p)=>db.transaction(async tx=>{
   await tx.exec('SET LOCAL ROLE service_role')
   switch(name){
    case 'v2_pending_topics':return (await tx.query('SELECT public.v2_pending_topics($1) AS id',[p.p_limit])).rows.map(r=>r.id)
    case 'v2_get_topic_work':return rpc(tx,name,p.p_topic)
    case 'v2_commit_topic_snapshot':return rpc(tx,name,p.p_topic,p.p_input_hash,JSON.stringify(p.p_result))
    default:throw Error('unknown fixture RPC')
   }
  }),20)
  assert.equal(stats.completed,1);assert.equal(stats.failed,0)
 }
 await worker()
 const lower=await topic()
 assert.equal(lower.state,'provisional');assert.equal(lower.ranking.eligibleAuthorCount,2);assert.equal(lower.ranking.rankedAuthorCount,0)
 assert.deepEqual((await articleTopic()).topic.rankedAuthors,null)
 async function selectThird(){
  await select(contributors[2]);assert.equal((await topic()).state,'updating');assert.equal((await topic()).ranking,null)
 }
 async function rank(){
  await worker()
  const live=await topic();assert.equal(live.state,'live')
  assert.equal(live.ranking.rankedAuthorCount,3)
  assert.deepEqual(live.ranking.items.map(r=>[r.id,r.rank,r.support]),[[idA,1,3],[idB,2,3]])
  assert.equal((await articleTopic()).topic.rankedAuthors,3)
  assert.equal((await readers()).length,3)
  assert.deepEqual(await back(),[{id:article.id,title:article.title}])
 }
 async function withdraw(){
  await select({...contributors[2],post:null})
  assert.notEqual((await topic()).state,'live')
  assert.equal((await articleTopic()).topic.rankedAuthors,null)
  // The earlier exact two-author snapshot may safely be reused; no stale 3-author result.
  assert.equal((await topic()).ranking?.rankedAuthorCount??0,0)
 }
 return {topicId,a,b,selectThird,rank,withdraw}
}
