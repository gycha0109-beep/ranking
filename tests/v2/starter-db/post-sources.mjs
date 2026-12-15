import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {readStarterSeed,seedStarterTransaction} from '../../../scripts/v2-starter-catalog-seed.mjs'

const db=new PGlite()
const [article,second]=readStarterSeed().filter(row=>row.type==='참여')
const objective=readStarterSeed().find(row=>row.type==='객관')
const author='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const reviewer='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const migrations=['20261212143538_v2_personal_ranking_storage','20261215081343_v2_starter_catalog','20261215082136_v2_starter_post_sources']
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')
const scalar=async(tx,sql,args=[]) => (await tx.query(sql,args)).rows[0]?.value
const call=(tx,f,args)=>scalar(tx,'SELECT public.'+f+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') AS value',args)
const within=(actor,fn,anonymous=false)=>db.transaction(async tx=>{
  await tx.exec(actor ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon')
  if(actor) await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[actor,JSON.stringify({is_anonymous:anonymous})])
  return fn(tx)
})
const create=(id=article.id,slug='from-article',key='starter-create',who=author,anon=false)=>within(who,tx=>call(tx,'v2_starter_create_post',[id,slug,key]),anon)
const readers=(id=article.id)=>within(null,tx=>call(tx,'v2_starter_reader_posts',[id]))
const origin=post=>within(null,tx=>call(tx,'v2_starter_post_origin',[post]))
const reject=(promise,code)=>assert.rejects(promise,error=>error.code===code)
const options=JSON.stringify([
  {item_id:'11111111-1111-4111-8111-111111111111',label:'Game A'},
  {item_id:'22222222-2222-4222-8222-222222222222',label:'Game B'},
])
const publish=(post,visibility,title)=>within(author,async tx=>{
  const rev=await call(tx,'v2_save_draft',[post,0,title,'My criteria','','ko-KR',visibility,options])
  return call(tx,'v2_publish_post',[post,rev])
})
const approve=version=>within(reviewer,tx=>call(tx,'v2_review_publication',[version,true]))

try{
  await db.exec(read('../storage_fixture.sql'))
  for(const migration of migrations) await db.exec(read('../../../supabase/migrations/'+migration+'.sql'))
  await db.transaction(seedStarterTransaction)
  await db.exec('UPDATE private.v2_feature_gate SET enabled=true')
  await within(author,tx=>call(tx,'v2_set_author_handle',['author-a']))
  await reject(create(),'P0002')
  await db.exec('UPDATE v2_starter.read_gate SET enabled=true')
  await reject(create(article.id,'from-article','starter-create',null),'42501')
  await reject(create(article.id,'from-article','starter-create',author,true),'42501')
  await reject(create(objective.id),'P0002')
  await reject(create('RW999'),'P0002')
  await within(author,tx=>call(tx,'v2_create_post',['ordinary','ordinary-key',null]))
  await reject(create(article.id,'ordinary','ordinary-key'),'23505')
  const post=await create()
  assert.equal(await create(article.id.toLowerCase()),post)
  await reject(create(second.id),'23505')
  await reject(within(other,tx=>call(tx,'v2_get_my_draft',[post])),'P0002')
  await reject(within(author,tx=>tx.exec('UPDATE private.v2_starter_post_sources SET starter_id=starter_id')),'42501')
  assert.deepEqual(await readers(),[])
  assert.equal(await origin(post),null)
  const result=await publish(post,'public','Reader Ranking')
  assert.equal(result.decision,'pending')
  assert.deepEqual(await readers(),[])
  assert.equal(await origin(post),null)
  assert.equal(await approve(result.version_id),'approved')
  const [visible]=await readers()
  assert.equal(visible.id,post)
  assert.equal(visible.title,'Reader Ranking')
  assert.equal(visible.handle,'author-a')
  assert.deepEqual(Object.keys(visible).sort(),['created_at','handle','id','slug','title'])
  assert.deepEqual(await origin(post),{id:article.id,title:article.title})
  assert.deepEqual(await readers(second.id),[])
  assert.deepEqual(await readers(objective.id),[])
  const unlisted=await create(article.id,'unlisted-origin','unlisted-key')
  const unlistedResult=await publish(unlisted,'unlisted','Unlisted Ranking')
  if(unlistedResult.decision==='pending') await approve(unlistedResult.version_id)
  assert.equal((await readers()).length,1)
  assert.equal(await origin(unlisted),null)
  await db.exec('UPDATE v2_starter.read_gate SET enabled=false')
  assert.deepEqual(await readers(),[])
  assert.equal(await origin(post),null)
  await db.exec('UPDATE v2_starter.read_gate SET enabled=true; UPDATE private.v2_feature_gate SET enabled=false')
  assert.deepEqual(await readers(),[])
  assert.equal(await origin(post),null)
  console.log('Starter origins: gated authoring, idempotent linkage, public review, private/unlisted isolation and scoped return fields passed.')
} finally { await db.close() }
