import { NextResponse } from 'next/server'
import { createPublicRpcClient } from '@/lib/supabase/public-rpc'
import { decorateAuthorLabels } from '@/lib/v2/author-labels'
import { dispatchV2 } from '@/lib/v2/api-dispatch'
import type { PublicApiEnv } from '@/lib/v2/public-api-contract'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{path:string[]}> }
const headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}
async function handle(request:Request,context:Context){
 try{
   const {path}=await context.params
   if(path[0]==='media')return (await import('@/lib/v2/member-media')).serveMemberMedia(request,process.env as PublicApiEnv)
   const result=await dispatchV2(request,path,process.env as PublicApiEnv,{
     createPrivateClient:async()=>(await import('@/lib/supabase/server')).createClient(),
     createPublicClient:createPublicRpcClient,
     decorate:decorateAuthorLabels,
     rankFeed:async data=>(await import('@/lib/v2/rf1-feed')).rankV2Feed(data).posts,
     semantic:async(query,data)=>(await import('@/lib/v2/semantic-search')).semanticSupplement(query,data),
   })
   return NextResponse.json(result.body,{status:result.status,headers})
 }catch{return NextResponse.json({error:'INTERNAL_ERROR'},{status:500,headers})}
}
export const GET=handle
export const POST=handle
export const PUT=handle

export const DELETE=handle
