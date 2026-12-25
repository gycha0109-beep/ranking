import { createHmac, timingSafeEqual } from 'node:crypto'

const tick = /^[1-9][0-9]{9}$/
const signature = /^[a-f0-9]{64}$/
export const WINDOW_SECONDS=300
export const RPC_KINDS=new Set(['v2_pending_topics','v2_get_topic_work','v2_commit_topic_snapshot'])
export type TopicTickConfig={host:string; origin:string; secret:string}
export function topicTickConfig(e:Record<string,string|undefined>):TopicTickConfig|null {
  if((e.RW_DEPLOYMENT_ENV??e.VERCEL_ENV)!=='production'||e.RANKINGWIKI_V2_ENABLED!=='1'||e.RW_V2_TOPIC_SCHEDULE_ENABLED!=='1'||e.RW_V2_VISUAL_PREVIEW==='1')return null
  const raw=e.RW_V2_TOPIC_SCHEDULE_ORIGIN??''
  const key=e.RW_V2_TOPIC_SCHEDULE_SECRET??''
  try {
    const u=new URL(raw)
    if(u.origin!==raw||u.protocol!=='https:'||u.port||!signature.test(key))return null
    const isVercel=u.hostname.endsWith('.vercel.app')&&u.hostname.split('.').length===3
    const isCloudflare=e.RW_DEPLOYMENT_ENV==='production'&&['rankingwiki.gycha0109.workers.dev','rankingwiki.pages.dev'].includes(u.hostname)&&e.NEXT_PUBLIC_SITE_URL===raw
    if(!isVercel&&!isCloudflare)return null
    return {host:u.host,origin:u.origin,secret:key}
  } catch {return null}
}
export function topicTickSignature(cfg:TopicTickConfig, seconds:string) {
  return createHmac('sha256',Buffer.from(cfg.secret,'hex'))
    .update(['rankingwiki:v2:topic-tick:v1',cfg.origin,seconds].join('\n'))
    .digest('hex')
}
export function verifyTopicTick(cfg:TopicTickConfig,headers:Headers,nowSeconds=Math.floor(Date.now()/1000)){
  if(headers.get('host')!==cfg.host) return null
  const seconds=headers.get('x-rankingwiki-tick-at')??''
  const supplied=headers.get('x-rankingwiki-tick-signature')??''
  const t=Number(seconds)
  if(!tick.test(seconds)||!signature.test(supplied)||t>nowSeconds+15||t<nowSeconds-90)return null
  return timingSafeEqual(Buffer.from(supplied,'hex'),Buffer.from(topicTickSignature(cfg,seconds),'hex'))?t:null
}
