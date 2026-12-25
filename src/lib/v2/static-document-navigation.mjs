export function isCommonLoginNext(url){
  if(url.pathname!=='/login')return false
  const entries=[...url.searchParams.entries()]
  if(entries.length!==1||entries[0][0]!=='next')return false
  const next=entries[0][1]
  return next.length<=250&&/^\/(?:v2(?:\/[A-Za-z0-9_-]+)*)?$/.test(next)
}
export function isStaticDocumentHref(href) {
  if(typeof href!=='string'||!href.startsWith('/')||href.startsWith('//'))return false
  if(href.startsWith('/login?'))return isCommonLoginNext(new URL(href,'https://rankingwiki.invalid'))
  return ['/', '/login', '/v2', '/v2/starter', '/advertising-privacy'].includes(href)||
    /^\/v2\/starter\/rw[0-9]{3}$/.test(href)
}
