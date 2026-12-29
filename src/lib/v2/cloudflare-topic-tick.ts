import { aggregate } from './aggregate-core'
import { RPC_KINDS, topicTickConfig, verifyTopicTick } from './topic-tick-contract'
import { runTopicBatch } from './topic-worker-core'

const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}
export async function serveCloudflareTopicTick(req: Request, env: Record<string,string|undefined>, read: typeof fetch=fetch) {
  const cfg=topicTickConfig(env)
  if(!cfg||env.RW_CF_READ_ONLY_PREVIEW==='1'||new URL(req.url).origin!==cfg.origin)return new Response(null,{status:404,headers})
  const stamped=verifyTopicTick(cfg,req.headers)
  if(stamped===null)return new Response(null,{status:404,headers})
  const key=env.SUPABASE_SERVICE_ROLE_KEY
  const origin=env.NEXT_PUBLIC_SUPABASE_URL
  if(!key||!origin||!origin.startsWith('https://'))return Response.json({status:'unavailable'},{status:503,headers})
  const rpc=async(name:string,args:Record<string,unknown>,timeout:number)=>{
    const r=await read(new URL('/rest/v1/rpc/'+name,origin),{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(timeout),redirect:'error'})
    if(!r.ok)throw Error('job database')
    return r.json()
  }
  try{
    const claimed=await rpc('v2_claim_topic_tick_v1',{p_at:stamped},2500)
    if(typeof claimed!=='boolean')throw Error('job not ready')
    if(!claimed)return new Response(null,{status:204,headers})
    const deadline=Date.now()+21500
    const done=await runTopicBatch(async(name,args)=>{
      if(!RPC_KINDS.has(name)||Date.now()>=deadline)throw Error('job limit')
      return rpc(name,args,Math.min(3500,Math.max(1,deadline-Date.now())))
    },aggregate,4)
    const mediaCleanup=env.RW_V2_MEMBER_MEDIA==='1'?await (await import('./member-media-cleanup')).maybeRunScheduledMediaCleanup(env,rpc,stamped,deadline,read):undefined
    return Response.json({status:done.failed?'partial':'ok',...done,...(mediaCleanup?{media_cleanup:mediaCleanup}:{})},{status:done.failed?503:200,headers})
  }catch{return Response.json({status:'unavailable'},{status:503,headers})}
}
