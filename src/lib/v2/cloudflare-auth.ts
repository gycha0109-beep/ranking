import type {User} from '@supabase/supabase-js'
import {createCloudflareSession} from '../supabase/cloudflare-session'
import {authErrorMessage} from './auth-messages'
import {V2_CHOICE_COOKIE,V2_PENDING_SIGNUP_COOKIE,V2_VISITOR_COOKIE} from './launch-analytics-contract'
import {analyticsVisitorHash,matchesSignupProof,signupProof,v2AnalyticsConfig} from './launch-analytics-server'

type AuthEnv=NodeJS.ProcessEnv & {RW_CF_FAST_AUTH?:string;NEXT_PUBLIC_SUPABASE_URL?:string;NEXT_PUBLIC_SUPABASE_ANON_KEY?:string}
type Context={waitUntil(promise:Promise<unknown>):void}
type Stage='requested'|'immediate'|'login'
const RESPONSE_HEADERS={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}
const json=(body:object,status=200)=>Response.json(body,{status,headers:RESPONSE_HEADERS})
const failed=(error:string)=>json({ok:false,error})
const duplicate='이미 사용 중인 닉네임입니다. 다른 닉네임을 입력해 주세요.'
const temporaryError='요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'

// Auth never trusts browser-supplied tokens or user identifiers. Only the
// request-scoped SSR client may create, refresh, or revoke a browser session.
async function adminRpc(env:AuthEnv,name:'v2_signup_nickname_taken'|'v2_launch_analytics_record_v1',body:object){
  const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
  if(!key||!env.NEXT_PUBLIC_SUPABASE_URL)throw Error('Missing server configuration')
  const headers:Record<string,string>={apikey:key,'Content-Type':'application/json'}
  // New secret keys are not JWTs. The Supabase gateway authenticates via apikey.
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
  const response=await fetch(env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store'})
  if(!response.ok)throw Error('RPC unavailable')
  return response.json() as Promise<unknown>
}

// Same authoritative consent, proof, and synthetic-user exclusions as the
// Vercel server action. Telemetry is non-blocking and never changes auth results.
async function signupTelemetry(env:AuthEnv,request:Request,ctx:Context,stage:Stage,user:User,context:unknown,response:Response){
  try{
    const config=v2AnalyticsConfig(env)
    if((stage!=='login'&&context!=='v2')||!config||user.email?.toLowerCase().endsWith('@example.com')||user.app_metadata?.telemetry_class==='qa_internal')return
    if(request.headers.get('origin')!==config.origin||request.headers.get('x-rankingwiki-production-e2e')==='readonly-v1')return
    const {parseCookieHeader,serializeCookieHeader}=await import('@supabase/ssr')
    const jar=new Map(parseCookieHeader(request.headers.get('cookie')??'').map(({name,value})=>[name,value]))
    if(jar.get(V2_CHOICE_COOKIE)!=='granted')return
    const visitor=analyticsVisitorHash(jar.get(V2_VISITOR_COOKIE),config.secret)
    if(!visitor)return
    const cookie={httpOnly:true,secure:true,sameSite:'lax' as const,path:'/',maxAge:7*24*60*60}
    if(stage==='login'){
      if(!user.email_confirmed_at||!matchesSignupProof(jar.get(V2_PENDING_SIGNUP_COOKIE),config.secret,visitor,user.id))return
      response.headers.append('Set-Cookie',serializeCookieHeader(V2_PENDING_SIGNUP_COOKIE,'',{...cookie,maxAge:0}))
    }
    if(stage==='requested')response.headers.append('Set-Cookie',serializeCookieHeader(V2_PENDING_SIGNUP_COOKIE,signupProof(config.secret,visitor,user.id),cookie))
    const events=stage==='immediate'?['signup_requested','signup_confirmed']:stage==='login'?['signup_confirmed']:['signup_requested']
    ctx.waitUntil(Promise.all(events.map(p_event=>adminRpc(env,'v2_launch_analytics_record_v1',{p_visitor:visitor,p_event,p_article:null,p_channel:null}))).catch(()=>{}))
  }catch{/* no effect on registration or login */}
}

export async function serveCloudflareAuth(request:Request,env:AuthEnv,ctx:Context):Promise<Response|null>{
  if(env.RW_CF_FAST_AUTH!=='1')return null
  const url=new URL(request.url),match=/^\/api\/v2\/auth\/(signin|signup|signout)$/.exec(url.pathname)
  if(!match)return null
  if(env.RW_CF_READ_ONLY_PREVIEW==='1'||env.RANKINGWIKI_V2_ENABLED!=='1')return json({ok:false},404)
  if(request.method!=='POST')return json({ok:false},405)
  if(request.headers.get('origin')!==url.origin||![null,'same-origin'].includes(request.headers.get('sec-fetch-site')))return json({ok:false},403)
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return json({ok:false},415)
  if(Number(request.headers.get('content-length')??0)>16384)return json({ok:false},413)
  const action=match[1]
  let input:Record<string,unknown>
  try{
    const reader=request.body?.getReader();if(!reader)return json({ok:false},400)
    const decoder=new TextDecoder();let size=0,body=''
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return json({ok:false},413)}body+=decoder.decode(value,{stream:true})}
    const parsed=JSON.parse(body+decoder.decode());if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return json({ok:false},400);input=parsed
  }catch{return json({ok:false},400)}
  try{
    const {client:supabase,applyCookies}=await createCloudflareSession(request,env)
    if(action==='signout'){
      const {error}=await supabase.auth.signOut({scope:'local'})
      return applyCookies(json({ok:!error}))
    }
    const email=typeof input.email==='string'?input.email:'',password=typeof input.password==='string'?input.password:''
    if(action==='signin'){
      if(!email||!password)return failed('이메일과 비밀번호를 입력해 주세요.')
      const {data,error}=await supabase.auth.signInWithPassword({email,password})
      if(error)return applyCookies(failed(authErrorMessage(error,'로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.')))
      const response=json({ok:true})
      if(data.user)await signupTelemetry(env,request,ctx,'login',data.user,input.analyticsContext,response)
      return applyCookies(response)
    }
    const displayName=typeof input.displayName==='string'?input.displayName.trim():''
    const nameKey=displayName.normalize('NFKC').replace(/[\s\u200B-\u200D\uFEFF]/gu,'')
    if(!email||!password||!displayName)return failed('모든 필수 항목을 입력해 주세요.')
    if(!nameKey||Array.from(displayName).length>40||/[<>@\p{Cc}]/u.test(displayName+nameKey))return failed('공개 이름은 이메일 주소나 제어 문자를 제외한 40자 이내로 입력해 주세요.')
    const nicknameTaken=async()=>{const taken=await adminRpc(env,'v2_signup_nickname_taken',{p_name:displayName});if(typeof taken!=='boolean')throw Error('Invalid nickname check');return taken}
    try{if(await nicknameTaken()===true)return failed(duplicate)}catch{return failed('닉네임을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.')}
    const {data,error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:url.origin,data:{display_name:displayName,rankingwiki_signup:'v2'}}})
    if(error){
      if(error.status===500||error.code==='unexpected_failure')try{if(await nicknameTaken()===true)return applyCookies(failed(duplicate))}catch{/* original Auth error below */}
      return applyCookies(failed(authErrorMessage(error,'회원가입에 실패했습니다. 입력 정보를 확인한 후 다시 시도해 주세요.')))
    }
    const response=json({ok:true,message:'회원가입이 완료되었습니다. 이메일 인증이 필요한 경우 이메일을 확인해 주세요.'})
    if(data.user?.identities?.length)await signupTelemetry(env,request,ctx,data.session?'immediate':'requested',data.user,input.analyticsContext,response)
    return applyCookies(response)
  }catch{return failed(temporaryError)}
}
