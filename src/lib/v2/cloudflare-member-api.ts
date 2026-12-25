import { dispatchV2 } from './api-dispatch'
import type { PublicApiEnv } from './public-api-contract'
import { decorateAuthorLabelsWith } from './author-labels-shared'
import { createCloudflareSession } from '../supabase/cloudflare-session'

const headers={
 'Content-Type':'application/json; charset=utf-8',
 'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',
 'X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()',
}

export async function serveCloudflareMemberApi(request:Request,env:PublicApiEnv,read:typeof fetch=fetch):Promise<Response|null>{
 const url=new URL(request.url)
 // Explicit allowlist of ordinary catch-all path characters. All encoded,
 // trailing-slash, special Next routes and unsupported methods stay on framework.
 if(env.RW_CF_READ_ONLY_PREVIEW==='1'||!['GET','HEAD','POST','PUT'].includes(request.method)||
    !/^\/api\/v2\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(url.pathname)||
    url.pathname==='/api/v2/analytics'||request.headers.has('rsc')||request.headers.has('next-router-state-tree')||
    request.headers.has('next-router-prefetch'))return null
 if(url.pathname==='/api/v2/browse'&&env.RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED==='1')return null
 const path=url.pathname.slice('/api/v2/'.length).split('/')
 // The framework performs GET for HEAD; preserve its headers/status, omit body.
 const operationRequest=request.method==='HEAD'?new Request(request,{method:'GET'}):request
 let session:Awaited<ReturnType<typeof createCloudflareSession>>|undefined
 async function rpcClient(key?:string){
   if(!key||!env.NEXT_PUBLIC_SUPABASE_URL)throw new Error('Supabase RPC configuration missing')
   const {PostgrestClient}=await import('@supabase/postgrest-js')
   const base=new URL('rest/v1',new URL(env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/?$/,'/')))
   return new PostgrestClient(base.href,{schema:'public',headers:{apikey:key,Authorization:'Bearer '+key},fetch:read})
 }
 const result=await dispatchV2(operationRequest,path,env,{
   createPrivateClient:async()=>{
     session=await createCloudflareSession(operationRequest,env,read)
     return session.client
   },
   createPublicClient:()=>rpcClient(env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
   decorate:data=>decorateAuthorLabelsWith(data,async handles=>{
     const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
     if(!key)return null
     const admin=await rpcClient(key)
     const {data:labels,error}=await admin.rpc('v2_author_labels',{p_handles:handles}).abortSignal(AbortSignal.timeout(1800))
     return error?null:labels
   }),
   rankFeed:async data=>(await import('./rf1-feed')).rankV2Feed(data).posts,
   semantic:async(_query,data)=>data, // experimental semantic path is always dispatched to framework, above
 })
 const response=new Response(request.method==='HEAD'?null:JSON.stringify(result.body),{status:result.status,headers})
 return session?session.applyCookies(response):response
}
