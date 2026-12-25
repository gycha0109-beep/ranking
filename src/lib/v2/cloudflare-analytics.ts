import {parseCookie,serialize} from 'cookie'
import {dispatchAnalytics,type AnalyticsEnv} from './launch-analytics-dispatch'
import {createCloudflareSession} from '../supabase/cloudflare-session'

export async function serveCloudflareAnalytics(request:Request,env:AnalyticsEnv,read:typeof fetch=fetch):Promise<Response|null>{
 if(new URL(request.url).pathname!=='/api/v2/analytics'||request.method!=='POST'||env.RW_CF_READ_ONLY_PREVIEW==='1')return null
 // Parse lazily: suppressed/disabled/cross-origin requests never read cookies.
 let jar:ReturnType<typeof parseCookie>|undefined
 function cookies(){return jar??=parseCookie(request.headers.get('cookie')??'')}
 let session:Awaited<ReturnType<typeof createCloudflareSession>>|undefined
 const result=await dispatchAnalytics(request,env,{
   cookie:name=>cookies()[name],
   cookieNames:()=>Object.keys(cookies()),
   getUser:async()=>{
     session=await createCloudflareSession(request,env,read)
     return session.client.auth.getUser()
   },
   rpc:async(name,args)=>{
     const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
     if(!key||!env.NEXT_PUBLIC_SUPABASE_URL)return{error:'configuration missing'}
     try{
       const r=await read(new URL('/rest/v1/rpc/'+name,env.NEXT_PUBLIC_SUPABASE_URL),{
         method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json','Content-Profile':'public'},
         body:JSON.stringify(args),redirect:'error',
       })
       await r.arrayBuffer()
       return {error:r.ok?null:'storage error'}
     }catch{return{error:'storage error'}}
   },
 })
 const headers=new Headers({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()'})
 for(const {name,value,options} of result.cookies)headers.append('Set-Cookie',serialize(name,value,options))
 const response=new Response(null,{status:result.status,headers})
 return session?session.applyCookies(response):response
}
