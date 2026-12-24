import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

const LIFE_MS=30*24*60*60*1000
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const HEX=/^[a-f0-9]{64}$/
const digest=(key:string,value:string)=>createHmac('sha256',key).update(value).digest('hex')

export function v2AnalyticsConfig(env:NodeJS.ProcessEnv=process.env) {
  if(env.RANKINGWIKI_V2_ENABLED!=='1'||env.RW_V2_ANALYTICS_ENABLED!=='1'||(env.RW_DEPLOYMENT_ENV??env.VERCEL_ENV)!=='production'||env.RW_V2_VISUAL_PREVIEW==='1') return null
  const secret=env.RW_V2_ANALYTICS_SECRET
  if(!secret || !HEX.test(secret) || !env.RW_V2_ANALYTICS_ORIGIN) return null
  try {
    const url=new URL(env.RW_V2_ANALYTICS_ORIGIN)
    if(url.protocol!=='https:'||url.origin!==env.RW_V2_ANALYTICS_ORIGIN) return null
    return {origin:url.origin,secret}
  } catch {return null}
}

export function analyticsToken(secret:string, now=Date.now(), id=randomUUID()) {
  const payload=id+'.'+now
  return payload+'.'+digest(secret,'rankingwiki-v2/consent/v1/'+payload)
}
export function analyticsVisitorHash(token:string|undefined, secret:string, now=Date.now()) {
  if(!token || token.length>125) return null
  const [id, timestamp, signature, extra]=token.split('.')
  if(extra!==undefined || !UUID.test(id) || !/^\d{13}$/.test(timestamp??'') || !HEX.test(signature??'')) return null
  const time=Number(timestamp)
  if(time>now || time<=now-LIFE_MS) return null
  const expected=digest(secret,'rankingwiki-v2/consent/v1/'+id+'.'+timestamp)
  if(!timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(expected,'hex'))) return null
  return digest(secret,'rankingwiki-v2/visitor/v1/'+id)
}

export function analyticsSameOrigin(origin:string|null, requestOrigin:string, expected:string, site:string|null) {
  return origin===expected && requestOrigin===expected && (site===null||site==='same-origin')
}
// Delayed email verification can be attributed only in this same browser.
// Never store or send the Supabase UUID as an analytics identifier.
export function signupProof(secret:string, visitorHash:string, authUserId:string) {
  return digest(secret,'rankingwiki-v2/signup/v1/'+visitorHash+'/'+authUserId)
}
export function matchesSignupProof(value:string|undefined,secret:string, visitorHash:string,authUserId:string) {
  return !!value && HEX.test(value) && timingSafeEqual(
    Buffer.from(value,'hex'),Buffer.from(signupProof(secret,visitorHash,authUserId),'hex'))
}
