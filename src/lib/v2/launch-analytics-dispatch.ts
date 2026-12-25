import { analyticsSameOrigin, analyticsToken, analyticsVisitorHash, v2AnalyticsConfig } from './launch-analytics-server'
import { parseAnalyticsEvent, V2_ANALYTICS_LIFETIME, V2_CHOICE_COOKIE, V2_PENDING_SIGNUP_COOKIE, V2_VISITOR_COOKIE } from './launch-analytics-contract'
import type {PublicApiEnv} from './public-api-contract'

export type AnalyticsEnv=PublicApiEnv & { RW_V2_ANALYTICS_ENABLED?:string; RW_V2_ANALYTICS_ORIGIN?:string; RW_V2_ANALYTICS_SECRET?:string }
type AnalyticsDependencies={
 cookie(name:string):string|undefined
 cookieNames():string[]
 getUser():PromiseLike<{data:{user:{app_metadata?:Record<string,unknown>;email?:string}|null};error:unknown}>
 rpc(name:'v2_launch_analytics_forget_v1'|'v2_launch_analytics_record_v1',args:Record<string,unknown>):PromiseLike<{error:unknown}>
}
type AnalyticsCookie={name:string;value:string;options:{secure:true;sameSite:'lax';path:string;maxAge:number;httpOnly?:boolean}}
const cookie={secure:true as const,sameSite:'lax' as const,path:'/',maxAge:V2_ANALYTICS_LIFETIME}
function done(status=204):{status:number;cookies:AnalyticsCookie[]}{return {status,cookies:[]}}

async function readSmallJson(request:Request):Promise<unknown> {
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

export async function dispatchAnalytics(request:Request,env:AnalyticsEnv,deps:AnalyticsDependencies){
  // An E2E suppression request never reads cookies or contacts the database.
  if(request.headers.get('x-rankingwiki-production-e2e')==='readonly-v1') return done()
  const config=v2AnalyticsConfig(env as NodeJS.ProcessEnv)
  if(!config || !analyticsSameOrigin(request.headers.get('origin'),new URL(request.url).origin,config.origin,request.headers.get('sec-fetch-site'))) return done(404)
  const body=await readSmallJson(request)
  if(body && typeof body==='object' && Object.keys(body).length===1 && 'consent' in body &&
     (body.consent==='granted'||body.consent==='denied')){
    const previousToken=deps.cookie(V2_VISITOR_COOKIE)
    const active=analyticsVisitorHash(previousToken,config.secret)
    let cleanupDeferred=false
    if(body.consent==='denied'&&active) {
      try {
        const {error}=await deps.rpc('v2_launch_analytics_forget_v1',{p_visitor:active})
        cleanupDeferred=!!error
      }catch{cleanupDeferred=true}
    }
    const response=done(cleanupDeferred?202:204)
    response.cookies.push({name:V2_CHOICE_COOKIE,value:body.consent,options:cookie})
    if(body.consent==='denied') {
      response.cookies.push({name:V2_VISITOR_COOKIE,value:'',options:{...cookie,httpOnly:true,maxAge:0}})
      response.cookies.push({name:V2_PENDING_SIGNUP_COOKIE,value:'',options:{...cookie,httpOnly:true,maxAge:0}})
    }
    else if(!active) response.cookies.push({name:V2_VISITOR_COOKIE,value:analyticsToken(config.secret),options:{...cookie,httpOnly:true}})
    // If the visitor still has a valid token, keep its original expiry. This
    // cookie refresh is UX only and does not extend an identifier's lifetime.
    else response.cookies.splice(0,1,{name:V2_CHOICE_COOKIE,value:'granted',options:{...cookie,maxAge:Math.max(0,Math.floor((Number(previousToken?.split('.')[1])+V2_ANALYTICS_LIFETIME*1000-Date.now())/1000))}})
    return response
  }
  const event=parseAnalyticsEvent(body)
  if(!event) return done(422)
  if(deps.cookie(V2_CHOICE_COOKIE)!=='granted') return done()
  const hash=analyticsVisitorHash(deps.cookie(V2_VISITOR_COOKIE),config.secret)
  if(!hash) return done()
  try {
    // Tags and email suffix are read only for known QA exclusion, not copied.
    if(deps.cookieNames().some(name=>/^sb-.+-auth-token(?:\.\d+)?$/.test(name))){
      const {data,error}=await deps.getUser()
      if(error || data.user?.app_metadata?.telemetry_class==='qa_internal' || data.user?.email?.toLowerCase().endsWith('@example.com')) return done()
    }
    const {error}=await deps.rpc('v2_launch_analytics_record_v1',{
      p_visitor:hash,
      p_event:event.event,
      p_article:'articleId' in event ? event.articleId : null,
      p_channel:'channel' in event ? event.channel : null,
    })
    return done(error ? 503 : 204)
  } catch {return done(503)}
}