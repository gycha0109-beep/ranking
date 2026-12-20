import { cookies, headers } from 'next/headers'
import { after } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { V2_CHOICE_COOKIE, V2_PENDING_SIGNUP_COOKIE, V2_VISITOR_COOKIE } from './launch-analytics-contract'
import { analyticsVisitorHash, matchesSignupProof, signupProof, v2AnalyticsConfig } from './launch-analytics-server'

type Action='immediate'|'requested'|'login'
const cookie={httpOnly:true,secure:true,sameSite:'lax' as const,path:'/',maxAge:7*24*60*60}

/** Authoritative signup events; an analytics failure must never change auth results. */
export async function recordV2Signup(action:Action,user:User,context:FormDataEntryValue|null) {
  try{
    const config=v2AnalyticsConfig()
    if((action!=='login'&&context!=='v2')||!config||user.email?.toLowerCase().endsWith('@example.com')||user.app_metadata?.telemetry_class==='qa_internal') return
    const req=await headers()
    if(req.get('origin')!==config.origin||req.get('x-rankingwiki-production-e2e')==='readonly-v1') return
    const jar=await cookies()
    if(jar.get(V2_CHOICE_COOKIE)?.value!=='granted') return
    const visitor=analyticsVisitorHash(jar.get(V2_VISITOR_COOKIE)?.value,config.secret)
    if(!visitor) return
    if(action==='login'){
      if(!user.email_confirmed_at||!matchesSignupProof(jar.get(V2_PENDING_SIGNUP_COOKIE)?.value,config.secret,visitor,user.id)) return
      jar.set(V2_PENDING_SIGNUP_COOKIE,'',{...cookie,maxAge:0})
    }
    if(action==='requested') jar.set(V2_PENDING_SIGNUP_COOKIE,signupProof(config.secret,visitor,user.id),cookie)
    const events=action==='immediate'?['signup_requested','signup_confirmed']:action==='login'?['signup_confirmed']:['signup_requested']
    after(async()=>{
      try{
        await Promise.all(events.map(p_event=>createAdminClient().rpc('v2_launch_analytics_record_v1',{
          p_visitor:visitor,p_event,p_article:null,p_channel:null,
        })))
      }catch{/* no effect on registration or login */}
    })
  }catch{/* no effect on registration or login */}
}