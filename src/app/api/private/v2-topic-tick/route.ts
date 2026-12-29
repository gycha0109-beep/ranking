import { createAdminClient } from '@/lib/supabase/admin'
import { aggregate } from '@/lib/v2/aggregate-core'
import { RPC_KINDS, topicTickConfig, verifyTopicTick } from '@/lib/v2/topic-tick-contract'
import { runTopicBatch } from '@/lib/v2/topic-worker-core'

export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=30

const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}
export async function POST(req:Request){
  const cfg=topicTickConfig(process.env)
  if(!cfg)return new Response(null,{status:404,headers})
  const stamped=verifyTopicTick(cfg,req.headers)
  if(stamped===null)return new Response(null,{status:404,headers})
  try {
    const admin=createAdminClient()
    const {data:claimed,error}=await admin.rpc('v2_claim_topic_tick_v1',{p_at:stamped}).abortSignal(AbortSignal.timeout(2500))
    if(error||typeof claimed!=='boolean')throw Error('job not ready')
    if(claimed===false)return new Response(null,{status:204,headers})
    const deadline=Date.now()+21500
    const done=await runTopicBatch(async(name,args)=>{
      if(!RPC_KINDS.has(name)||Date.now()>=deadline)throw Error('job limit')
      const {data,error}=await admin.rpc(name,args).abortSignal(AbortSignal.timeout(Math.min(3500,Math.max(1,deadline-Date.now()))))
      if(error)throw Error('job database')
      return data
    },aggregate,4)
    const mediaCleanup=process.env.RW_V2_MEMBER_MEDIA==='1'?await (await import('@/lib/v2/member-media-cleanup')).maybeRunScheduledMediaCleanup(process.env,async(name,args,timeout)=>{
      const {data,error}=await admin.rpc(name,args).abortSignal(AbortSignal.timeout(timeout))
      if(error)throw Error('cleanup unavailable')
      return data
    },stamped,deadline):undefined
    const media=mediaCleanup?{media_cleanup:mediaCleanup}:{}
    if(done.failed)return Response.json({status:'partial',...done,...media},{status:503,headers})
    return Response.json({status:'ok',...done,...media},{headers})
  } catch {return Response.json({status:'unavailable'},{status:503,headers})}
}
