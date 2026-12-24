/** Switch public routing without changing any stored data or account settings. */
export function v2Only() {
  return process.env.RW_V2_ONLY === '1'
}

export function isCurrentAsset(path: string) {
  return path === '/rankingwiki-v2-mark.svg' ||
    /^\/v2-(?:content|search)\/[A-Za-z0-9._-]+$/.test(path)
}

export function isCurrentSitePath(path: string) {
  if (isCurrentAsset(path)) return true
  if (['/', '/login', '/v2', '/robots.txt', '/sitemap.xml', '/ads.txt', '/advertising-privacy', '/favicon.ico',
       '/_next/image', '/api/private/v2-topic-tick'].includes(path)) return true
  return path.startsWith('/v2/') || path.startsWith('/api/v2/')
}
