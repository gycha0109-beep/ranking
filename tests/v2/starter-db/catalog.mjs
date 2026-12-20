import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {readStarterSeed,seedStarterTransaction,starterFixtureBatch} from '../../../scripts/v2-starter-catalog-seed.mjs'

const schema=new URL('../../../supabase/migrations/20261215081343_v2_starter_catalog.sql',import.meta.url)
const relationSchema=new URL('../../../supabase/migrations/20261216093000_v2_starter_reference_related.sql',import.meta.url)
const catalog=readStarterSeed()
const db=new PGlite() // no host, filesystem database, production connection, or auth accounts
const scalar=async(executor,query,args=[]) => (await executor.query(query,args)).rows[0]?.value
const role=async(name,fn)=>db.transaction(async transaction=>{
  assert(['anon','authenticated'].includes(name))
  await transaction.exec('SET LOCAL ROLE '+name)
  return fn(transaction)
})
const detail=(executor,id)=>scalar(executor,'SELECT public.v2_starter_get($1) AS value',[id])
const related=(executor,id)=>scalar(executor,'SELECT public.v2_starter_reference_related($1) AS value',[id])
const search=(executor,...args)=>scalar(executor,'SELECT public.v2_starter_search($1,$2,$3,$4,$5) AS value',args)
const apiItem=({label,note,meta,description,reference,visual})=>({
  label,note,meta,description,reference,
  media:visual?{
    src:visual.path,source:visual.source??'',artist:visual.artist,caption:visual.caption,
    license:visual.license??'',licenseUrl:visual.license_url??'',
    illustration:visual.kind==='illustration',presentation:visual.presentation,
  }:null,
})
const publicDocument=({items,...entry})=>({...entry,items:items.map(apiItem)})

try{
  await db.exec('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;')
  await db.exec(readFileSync(schema,'utf8'))
  await db.exec(readFileSync(relationSchema,'utf8'))
  await db.transaction(seedStarterTransaction)
  assert.equal(await role('anon',tx=>related(tx,'RW001')),null)
  assert.equal(await role('anon',tx=>detail(tx,'RW001')),null)
  assert.equal(await role('authenticated',tx=>scalar(tx,'SELECT count(*)::int AS value FROM v2_starter.documents')),0)
  assert.deepEqual(await role('anon',tx=>search(tx,'','','',0,24)),{items:[],total:0})
  await assert.rejects(role('anon',tx=>tx.exec('UPDATE v2_starter.read_gate SET enabled=true')),e=>e.code==='42501')
  await assert.rejects(role('authenticated',tx=>tx.exec('DELETE FROM v2_starter.documents')),e=>e.code==='42501')
  // This exists only in the disposable process. Catalog entries never create citizen posts.
  await db.exec('UPDATE v2_starter.read_gate SET enabled=true WHERE singleton')
  assert.deepEqual(await role('anon',tx=>detail(tx,'rw001')),publicDocument(catalog.find(x=>x.id==='RW001')))
  assert.equal(await role('anon',tx=>detail(tx,'XX001')),null)
  assert.equal(await role('anon',tx=>detail(tx,'rw999')),null)
  const rows=await role('anon',tx=>tx.query('SELECT id,public.v2_starter_get(id) AS value FROM v2_starter.documents ORDER BY id'))
  assert.deepEqual(rows.rows.map(x=>x.value),[...catalog].sort((a,b)=>a.id.localeCompare(b.id)).map(publicDocument))
  const searchResults=await role('authenticated',tx=>search(tx,'에도라스','영화','참여',0,24))
  assert(searchResults.items.some(x=>x.id==='RW009'))
  assert.deepEqual(await role('anon',tx=>search(tx,'%; SELECT 1','','',0,24)),{items:[],total:0})
  const expectations=catalog.filter(x=>x.category==='영화'&&x.type==='참여')
  const filmSearch=await role('anon',tx=>search(tx,'','영화','참여',0,9999))
  assert.equal(filmSearch.total,expectations.length)
  assert.deepEqual(filmSearch.items.map(x=>x.id),expectations.slice(0,30).map(x=>x.id))
  const next=await role('anon',tx=>search(tx,'','','',24,24))
  assert.equal(next.total,600)
  assert.equal(next.items[0].id,'RW025')
  assert.equal(next.items.length,24)
  const subjectIds=await db.query('SELECT id,category,label FROM v2_starter.subjects ORDER BY id')
  await db.exec('BEGIN;\n'+starterFixtureBatch(catalog)+'\nCOMMIT;')
  assert.deepEqual((await db.query('SELECT id,category,label FROM v2_starter.subjects ORDER BY id')).rows,subjectIds.rows)
  assert.deepEqual((await role('anon',tx=>tx.query('SELECT id,public.v2_starter_get(id) AS value FROM v2_starter.documents ORDER BY id'))).rows,rows.rows)
  const filmRelated=await role('anon',tx=>related(tx,'rw001'))
  assert.deepEqual(filmRelated.items.slice(0,2),[{id:'RW004',matching_references:6},{id:'RW007',matching_references:1}])
  assert(!filmRelated.items.some(i=>i.id==='RW001'))
  assert.equal(await role('authenticated',tx=>related(tx,'RW999')),null)
  assert.deepEqual(await role('anon',tx=>related(tx,'RW600')),{items:[]})
  // Transaction rolls back after testing ambiguity and does not affect the bundled catalog.
  const rollback=new Error('isolated ambiguity case succeeded')
  await assert.rejects(db.transaction(async tx=>{
    await tx.exec(`UPDATE v2_starter.options SET work_reference=jsonb_set(work_reference,'{url}','"https://example.com/different-work"')
      WHERE document_id='RW007' AND subject_id IN (SELECT id FROM v2_starter.subjects WHERE label='기생충')`)
    await tx.exec('SET LOCAL ROLE anon')
    assert(!(await related(tx,'RW001')).items.some(i=>i.id==='RW007'))
    throw rollback
  }),e=>e===rollback)
  assert.deepEqual(await role('authenticated',tx=>related(tx,'RW001')),filmRelated)
  const citizen=await scalar(db,`SELECT count(*)::int AS value FROM information_schema.tables
    WHERE table_schema='v2_starter' AND table_name ~ '(account|vote|comment|post|profile)'`)
  assert.equal(citizen,0)
  console.log('Starter catalog migration, read gate, idempotent import, detail, filtered search and literal/forbidden operations passed.')
  console.log(JSON.stringify({documents:catalog.length,slots:catalog.reduce((n,e)=>n+e.items.length,0),subjects:subjectIds.rows.length,testEngine:'isolated PostgreSQL (PGlite)'},null,2))
}finally{await db.close()}
