import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { analyticsSameOrigin, analyticsToken, analyticsVisitorHash, v2AnalyticsConfig } from '@/lib/v2/launch-analytics-server'
import { parseAnalyticsEvent, V2_ANALYTICS_LIFETIME, V2_CHOICE_COOKIE, V2_PENDING_SIGNUP_COOKIE, V2_VISITOR_COOKIE } from '@/lib/v2/launch-analytics-contract'

export const runtime='nodejs'
const cookie={secure:true,sameSite:'lax' as const,path:'/',maxAge:V2_ANALYTICS_LIFETIME}
function done(status=204) {return new NextResponse(null,{status,headers:{'Cache-Control':'private, no-store'}})}

async function readSmallJson(request:NextRequest):Promise<unknown> {
  if(!request.headers.get('content-type')?.split(';')[0].match(/^application\/json$/i)) return null
  const reader=request.body?.getReader()
  if(!reader) return null
  const decoder=new TextDecoder()
  let output='',size=0
  try {
    for(;;){
      const part=await reader.read()
      if(part.done) break
      size+=part.value.byteLength
      if(size>512){ await reader.cancel(); return null }
      output+=decoder.decode(part.value,{stream:true})
    }
    return JSON.parse(output+decoder.decode())
  } catch{return null}
  finally{reader.releaseLock()}
}

export async function POST(request:NextRequest){
  // An E2E suppression request never reads cookies or contacts the database.
  if(request.headers.get('x-rankingwiki-production-e2e')==='readonly-v1') return done()
  const config=v2AnalyticsConfig()
  if(!config || !analyticsSameOrigin(request.headers.get('origin'),request.nextUrl.origin,config.origin,request.headers.get('sec-fetch-site'))) return done(404)
  const body=await readSmallJson(request)
  if(body && typeof body==='object' && Object.keys(body).length===1 && 'consent' in body &&
     (body.consent==='granted'||body.consent==='denied')){
    const previousToken=request.cookies.get(V2_VISITOR_COOKIE)?.value
    const active=analyticsVisitorHash(previousToken,config.secret)
    let cleanupDeferred=false
    if(body.consent==='denied'&&active) {
      try {
        const {error}=await createAdminClient().rpc('v2_launch_analytics_forget_v1',{p_visitor:active})
        cleanupDeferred=!!error
      }catch{cleanupDeferred=true}
    }
    const response=done(cleanupDeferred?202:204)
    response.cookies.set(V2_CHOICE_COOKIE,body.consent,cookie)
    if(body.consent==='denied') {
      response.cookies.set(V2_VISITOR_COOKIE,'',{...cookie,httpOnly:true,maxAge:0})
      response.cookies.set(V2_PENDING_SIGNUP_COOKIE,'',{...cookie,httpOnly:true,maxAge:0})
    }
    else if(!active) response.cookies.set(V2_VISITOR_COOKIE,analyticsToken(config.secret),{...cookie,httpOnly:true})
    // If the visitor still has a valid token, keep its original expiry. This
    // cookie refresh is UX only and does not extend an identifier's lifetime.
    else response.cookies.set(V2_CHOICE_COOKIE,'granted',{...cookie,maxAge:Math.max(0,Math.floor((Number(previousToken?.split('.')[1])+V2_ANALYTICS_LIFETIME*1000-Date.now())/1000))})
    return response
  }
  const event=parseAnalyticsEvent(body)
  if(!event) return done(422)
  if(request.cookies.get(V2_CHOICE_COOKIE)?.value!=='granted') return done()
  const hash=analyticsVisitorHash(request.cookies.get(V2_VISITOR_COOKIE)?.value,config.secret)
  if(!hash) return done()
  try {
    // Tags and email suffix are read only for known QA exclusion, not copied.
    if(request.cookies.getAll().some(c=>/^sb-.+-auth-token(?:\.\d+)?$/.test(c.name))){
      const auth=await createClient()
      const {data,error}=await auth.auth.getUser()
      if(error || data.user?.app_metadata?.telemetry_class==='qa_internal' || data.user?.email?.toLowerCase().endsWith('@example.com')) return done()
    }
    const {error}=await createAdminClient().rpc('v2_launch_analytics_record_v1',{
      p_visitor:hash,
      p_event:event.event,
      p_article:'articleId' in event ? event.articleId : null,
      p_channel:'channel' in event ? event.channel : null,
    })
    return done(error ? 503 : 204)
  } catch {return done(503)}
}