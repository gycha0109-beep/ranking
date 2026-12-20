import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { isCanonicalSearchHost } from '@/lib/search-index-policy'
import { absoluteUrl, getSiteOrigin } from '@/lib/seo'

export const dynamic = 'force-dynamic'

export default async function robots(): Promise<MetadataRoute.Robots> {
  if (!isCanonicalSearchHost((await headers()).get('host'))) {
    return { rules: { userAgent: '*', disallow: '/' } }
  }
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/me', '/login'],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
    host: getSiteOrigin(),
  }
}
