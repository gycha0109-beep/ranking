// A deliberately narrow, versioned public boundary. Do not add arbitrary labels.
export const V2_ANALYTICS_ENDPOINT = '/api/v2/analytics'
export const V2_CHOICE_COOKIE = 'rw_v2_analytics_choice_v1'
export const V2_VISITOR_COOKIE = '__Host-rw_v2_analytics_visitor_v1'
export const V2_PENDING_SIGNUP_COOKIE = '__Host-rw_v2_analytics_signup_v1'
export const V2_CHOICE_EVENT = 'rw-v2-analytics-choice'
export const V2_ANALYTICS_LIFETIME = 30 * 24 * 60 * 60

export const channels = ['direct','google','naver','bing','threads','instagram','youtube','tiktok','community','other_referral'] as const
export type Channel = (typeof channels)[number]
export type AnalyticsEvent =
  | {event:'visit'; channel:Channel}
  | {event:'article_view'; articleId:string}
  | {event:'link_copied'; articleId?:string}
  | {event:'ranking_created'|'ranking_publish_requested'|'civic_participation'}

const actions = ['ranking_created','ranking_publish_requested','civic_participation']
export function publicArticleId(value:unknown) {
  return typeof value==='string' && /^RW(?:00[1-9]|0[1-9][0-9]|[1-5][0-9]{2}|600)$/i.test(value) ? value.toUpperCase() : null
}
export function parseAnalyticsEvent(value:unknown):AnalyticsEvent|null {
  if(!value || typeof value!=='object' || Array.isArray(value)) return null
  const p = value as Record<string,unknown>, keys=Object.keys(p)
  if(p.event==='visit' && keys.length===2 && typeof p.channel==='string' && (channels as readonly string[]).includes(p.channel)) return {event:p.event,channel:p.channel as Channel}
  if((p.event==='article_view'||p.event==='link_copied') && keys.length===2) {
    const articleId=publicArticleId(p.articleId)
    return articleId ? {event:p.event,articleId} : null
  }
  if(p.event==='link_copied' && keys.length===1) return {event:p.event}
  if(keys.length===1 && typeof p.event==='string' && actions.includes(p.event)) return {event:p.event} as AnalyticsEvent
  return null
}

// Use a closed set. A raw URL, host name, campaign label or query never crosses the wire.
export function acquisitionChannel(page:string, referrer:string):Channel|null {
  try {
    const url=new URL(page)
    const tagged=(url.searchParams.get('utm_source')??'').trim().toLowerCase()
    if(tagged && tagged!=='direct' && tagged!=='other_referral' && (channels as readonly string[]).includes(tagged)) return tagged as Channel
    if(!referrer) return 'direct'
    const ref=new URL(referrer)
    if(ref.origin===url.origin) return null
    const host=ref.hostname
    const matches=(...domains:string[])=>domains.some(d=>host===d||host.endsWith('.'+d))
    if(matches('google.com','google.co.kr','google.co.uk')) return 'google'
    if(matches('naver.com','naver.me')) return 'naver'
    if(matches('bing.com')) return 'bing'
    if(matches('threads.com','threads.net')) return 'threads'
    if(matches('instagram.com')) return 'instagram'
    if(matches('youtube.com','youtu.be')) return 'youtube'
    if(matches('tiktok.com')) return 'tiktok'
    if(matches('reddit.com','dcinside.com','fmkorea.com','theqoo.net','ruliweb.com','clien.net','ppomppu.co.kr')) return 'community'
    return 'other_referral'
  } catch {return 'direct'}
}