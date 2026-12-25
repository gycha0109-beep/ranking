import { NextRequest, NextResponse } from 'next/server'
import { dispatchAnalytics,type AnalyticsEnv } from '@/lib/v2/launch-analytics-dispatch'

export const runtime='nodejs'

export async function POST(request:NextRequest){
 const result=await dispatchAnalytics(request,process.env as AnalyticsEnv,{
   cookie:name=>request.cookies.get(name)?.value,
   cookieNames:()=>request.cookies.getAll().map(c=>c.name),
   getUser:async()=>(await (await import('@/lib/supabase/server')).createClient()).auth.getUser(),
   rpc:async(name,args)=>(await import('@/lib/supabase/admin')).createAdminClient().rpc(name,args),
 })
 const response=new NextResponse(null,{status:result.status,headers:{'Cache-Control':'private, no-store'}})
 for(const {name,value,options} of result.cookies)response.cookies.set(name,value,options)
 return response
}
