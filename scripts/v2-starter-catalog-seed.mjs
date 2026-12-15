import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {combineStarterMedia,resolveStarterAsset} from '../src/lib/v2/starter-media.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=name=>JSON.parse(readFileSync(join(root,'src/app/v2/[[...screen]]','starter-'+name+'.json'),'utf8'))
const publicAsset=/^\/v2-content\/[A-Za-z0-9._-]+$/
const secureSource=value=>{
  if(typeof value!=='string')return false
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password}
  catch{return false}
}

/** Only the vetted public registry is imported. Development poster files are never read. */
export function readStarterSeed(){
  const catalog=read('content'), details=read('details'), overrides=read('article-details')
  const illustrations=read('illustrations'), media=combineStarterMedia(read('media'),illustrations), references=read('work-references')
  assert.equal(catalog.length,600)
  const ids=new Set()
  return catalog.map(entry=>{
    assert(/^RW[0-9]{3}$/.test(entry.id)&&!ids.has(entry.id),entry.id)
    ids.add(entry.id)
    assert(['편집','객관','참여'].includes(entry.type),entry.id)
    assert(Array.isArray(entry.sources)&&entry.sources.every(secureSource),entry.id)
    assert(entry.type!=='객관'||entry.sources.length>0,entry.id)
    const labels=new Set()
    const items=entry.items.map(({label,note},ix)=>{
      const key=entry.id+':'+label
      assert(!labels.has(label),key)
      labels.add(label)
      const {meta,description}=overrides[entry.id]?.[label]??details[entry.category]?.[label]??{}
      assert(Array.isArray(meta)&&meta.every(x=>typeof x==='string')&&description?.trim(),key)
      const reference=references[entry.category+':'+label]??null
      if(reference)assert(secureSource(reference.url)&&typeof reference.publisher==='string',key)
      const asset=resolveStarterAsset(media,entry.category,label,entry.id)?.asset
      let visual=null
      if(asset){
        assert(!asset.previewOnly&&publicAsset.test(asset.src)&&existsSync(join(root,'public',asset.src))
               &&asset.artist?.trim()&&asset.caption?.trim(),key)
        if(asset.illustration)assert(!asset.source&&!asset.license&&!asset.licenseUrl,key)
        else assert(secureSource(asset.source)&&asset.license?.trim()&&!/-NC|-ND/i.test(asset.license)
          &&(secureSource(asset.licenseUrl)||(!asset.licenseUrl&&/^public domain$/i.test(asset.license))),key)
        visual={
          kind:asset.illustration?'illustration':'photo',
          path:asset.src,artist:asset.artist,caption:asset.caption,
          source:asset.source||null,license:asset.license||null,
          license_url:asset.licenseUrl||(!asset.illustration?'https://creativecommons.org/publicdomain/mark/1.0/':null),
          presentation:asset.presentation??null,
        }
      }
      return {label,note,position:ix+1,meta,description,reference,visual}
    })
    assert(items.length>0&&items.length<=30,entry.id)
    return {...entry,items}
  })
}

// Parameterized operations for a single owner-only transaction. Calling code must
// supply the explicit test database session; no network client is constructed here.
const statements=[
 `INSERT INTO v2_starter.documents(id,kind,category,title,criteria,scope,body,sources,ai_assisted)
 SELECT e->>'id',e->>'type',e->>'category',e->>'title',e->>'criteria',e->>'scope',e->>'body',e->'sources',(e->>'ai_assisted')::boolean
 FROM jsonb_array_elements($1::jsonb)e
 ON CONFLICT(id) DO UPDATE SET kind=EXCLUDED.kind,category=EXCLUDED.category,title=EXCLUDED.title,criteria=EXCLUDED.criteria,
 scope=EXCLUDED.scope,body=EXCLUDED.body,sources=EXCLUDED.sources,ai_assisted=EXCLUDED.ai_assisted`,
 `INSERT INTO v2_starter.subjects(category,label)
 SELECT DISTINCT e->>'category',i->>'label' FROM jsonb_array_elements($1::jsonb)e
 CROSS JOIN LATERAL jsonb_array_elements(e->'items')i ON CONFLICT(category,label) DO NOTHING`,
 `INSERT INTO v2_starter.options(document_id,category,position,subject_id,note,description,meta,work_reference)
 SELECT e->>'id',e->>'category',(i->>'position')::smallint,s.id,i->>'note',i->>'description',i->'meta',nullif(i->'reference','null'::jsonb)
 FROM jsonb_array_elements($1::jsonb)e CROSS JOIN LATERAL jsonb_array_elements(e->'items')i
 JOIN v2_starter.subjects s ON s.category=e->>'category' AND s.label=i->>'label'`,
 `INSERT INTO v2_starter.option_media(document_id,position,kind,path,artist,caption,source,license,license_url,presentation)
 SELECT e->>'id',(i->>'position')::smallint,v->>'kind',v->>'path',v->>'artist',v->>'caption',
 v->>'source',v->>'license',v->>'license_url',v->>'presentation'
 FROM jsonb_array_elements($1::jsonb)e CROSS JOIN LATERAL jsonb_array_elements(e->'items')i
 CROSS JOIN LATERAL (SELECT i->'visual' v) visual WHERE v<>'null'::jsonb`,
]
const deleteSlots=`DELETE FROM v2_starter.options WHERE document_id IN (SELECT e->>'id' FROM jsonb_array_elements($1::jsonb)e)`

export async function seedStarterTransaction(transaction,catalog=readStarterSeed()){
  const values=[JSON.stringify(catalog)]
  // Old slots must go before a curated document changes category (composite FK).
  await transaction.query(deleteSlots,values)
  for(const sql of statements)await transaction.query(sql,values)
}

// Native test harness only. The same parameterized seed is rendered with an
// ASCII base64 literal and confined to the transaction in the disposable DB.
export function starterFixtureBatch(catalog=readStarterSeed()){
  const payload=Buffer.from(JSON.stringify(catalog),'utf8').toString('base64')
  const expression="current_setting('rw.starter.fixture_payload')::jsonb"
  return [
    "DO $starter$ BEGIN PERFORM pg_catalog.set_config('rw.starter.fixture_payload',convert_from(decode('"+payload+"','base64'),'UTF8'),true); END $starter$;",
    ...[deleteSlots,...statements].map(sql=>sql.replaceAll('$1::jsonb',expression)+';'),
  ].join('\n')
}
