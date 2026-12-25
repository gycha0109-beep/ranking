export function isStaticDocumentHref(href) {
  if(typeof href!=='string'||!href.startsWith('/')||href.startsWith('//'))return false
  return ['/', '/login', '/v2', '/v2/starter', '/advertising-privacy'].includes(href)||
    /^\/v2\/starter\/rw[0-9]{3}$/.test(href)
}
