// Used only inside the already HMAC-verified, claimed topic-maintenance tick.
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
type CleanupRpc=(name:string,args:Record<string,unknown>,timeout:number)=>Promise<unknown>
type CleanupStats={claimed:number;removed:number;failed:number}
export async function runMediaCleanupBatch(rpc:CleanupRpc,remove:(id:string,timeout:number)=>Promise<boolean>,deadline:number):Promise<CleanupStats>{
 const stats={claimed:0,removed:0,failed:0}
 const timeout=()=>Math.min(1500,Math.max(1,deadline-Date.now()))
 try{
  if(deadline-Date.now()<4000)return stats
  const claimed=await rpc('v2_media_cleanup_claim',{p_limit:1},timeout())
  if(!claimed||typeof claimed!=='object')throw Error('invalid cleanup claim')
  const c=claimed as {media?:unknown;gc?:unknown}
  if(!Array.isArray(c.media)||!Array.isArray(c.gc)||c.media.length>1||c.gc.length>1||![...c.media,...c.gc].every(id=>typeof id==='string'&&idPattern.test(id)))throw Error('invalid cleanup IDs')
  const entries=[...c.media.map(id=>({id,gc:false})),...c.gc.map(id=>({id,gc:true}))]
  stats.claimed=entries.length
  for(const {id,gc} of entries){
   try{
    if(deadline-Date.now()<2200||!await remove(id,timeout()))throw Error('cleanup storage unavailable')
    if(deadline-Date.now()<500||await rpc('v2_media_cleanup_finish',{p_id:id,p_account_gc:gc},timeout())!==true)throw Error('cleanup confirmation unavailable')
    stats.removed++
   }catch{stats.failed++}
  }
 }catch{stats.failed++}
 return stats
}
export async function maybeRunScheduledMediaCleanup(env:Record<string,string|undefined>,rpc:CleanupRpc,stamped:number,deadline:number,read:typeof fetch=fetch):Promise<CleanupStats|undefined>{
 // A narrow hourly window, no extra schedule, and spare time only. Never change topic result/status.
 if(env.RW_V2_MEMBER_MEDIA!=='1'||env.RW_CF_READ_ONLY_PREVIEW==='1'||stamped%3600>=600||deadline-Date.now()<4000)return undefined
 const url=env.NEXT_PUBLIC_SUPABASE_URL,key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 if(!url||!url.startsWith('https://')||!key)return {claimed:0,removed:0,failed:1}
 try{
  const {createClient}=await import('@supabase/supabase-js')
  let budget=1500
  const timed:typeof fetch=(input,init)=>{const prior=init?.signal??(input instanceof Request?input.signal:undefined);const signal=AbortSignal.timeout(Math.min(budget,Math.max(1,deadline-Date.now())));return read(input,{...init,signal:prior?AbortSignal.any([prior,signal]):signal})}
  const storage=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:timed}}).storage.from('rankingwiki-member-media')
  return await runMediaCleanupBatch(rpc,async(id,timeout)=>{budget=timeout;const {error}=await storage.remove([id+'.webp']);return !error},deadline)
 }catch{return {claimed:0,removed:0,failed:1}}
}
