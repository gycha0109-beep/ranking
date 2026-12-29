// Service-role maintenance only. Default is read-only preview; never auto-scheduled.
import {createClient} from '@supabase/supabase-js'
import assert from 'node:assert/strict'
const args=process.argv.slice(2)
const projectArg=args.find(x=>x.startsWith('--project-ref='))?.slice('--project-ref='.length)
const url=process.env.NEXT_PUBLIC_SUPABASE_URL
const secret=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY
const apply=args.includes('--apply')
assert.ok(url&&secret,'Existing project server environment required')
const parsed=new URL(url)
assert.ok(/^[a-z0-9]{20}$/.test(projectArg??'')&&parsed.origin==='https://'+projectArg+'.supabase.co'&&parsed.pathname==='/'&&!parsed.search&&!parsed.hash&&!parsed.username&&!parsed.password,'Explicit exact project ref required')
if(apply)assert.equal(process.env.RW_V2_MEDIA_CLEANUP_CONFIRMED,'1','Separate cleanup approval required')
const read=(input,init)=>{const prior=init?.signal??(input instanceof Request?input.signal:undefined);const timeout=AbortSignal.timeout(30000);return fetch(input,{...init,signal:prior?AbortSignal.any([prior,timeout]):timeout})}
const db=createClient(parsed.origin,secret,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:read}})
const bucket=db.storage.from('rankingwiki-member-media')
async function rpc(name,args={}){const {data,error}=await db.rpc(name,args);if(error)throw Error(name+' failed: '+(error.code||'unknown'));return data}
const preview=await rpc('v2_media_cleanup_preview')
console.log(JSON.stringify({mode:apply?'apply':'preview',preview}))
if(apply){
 const batches=Number(args.find(x=>x.startsWith('--batches='))?.slice('--batches='.length)??1)
 assert.ok(Number.isInteger(batches)&&batches>=1&&batches<=5,'1-5 cleanup batches only')
 let removed=0,failed=0
 for(let batch=0;batch<batches;batch++){
  const c=await rpc('v2_media_cleanup_claim',{p_limit:10})
  const entries=[...(c.media||[]).map(id=>({id,gc:false})),...(c.gc||[]).map(id=>({id,gc:true}))]
  if(!entries.length)break
  for(const {id,gc} of entries){
   if(!/^[a-f0-9-]{36}$/.test(id)){failed++;continue}
   try{
    const {error}=await bucket.remove([id+'.webp'])
    if(error)throw Error('storage API remove failed')
    if(await rpc('v2_media_cleanup_finish',{p_id:id,p_account_gc:gc})!==true)throw Error('cleanup commit failed')
    removed++
   }catch{failed++} // Lease expires safely; no metadata deletion before object deletion.
  }
 }
 console.log(JSON.stringify({removed,failed}))
 if(failed)process.exitCode=1
}
