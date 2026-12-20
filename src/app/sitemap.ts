import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { isCanonicalSearchHost, isV2StarterIndexingEnabled } from '@/lib/search-index-policy'
import { hasCompletePublishedStarterCatalog, starterArticlePaths } from '@/lib/v2/starter-article-seo'
import { absoluteUrl, getPublicSitemapRows } from '@/lib/seo'

export const dynamic = 'force-dynamic'

function lastModified(row: any) {
  const value = row.updated_at || row.published_at || row.created_at
  return value ? new Date(value) : undefined
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const requestHost = (await headers()).get('host')
  if (!isCanonicalSearchHost(requestHost)) return []
  const [rows, includeStarter] = await Promise.all([
    getPublicSitemapRows(),
    isV2StarterIndexingEnabled(requestHost) ? hasCompletePublishedStarterCatalog() : false,
  ])
  const entries: MetadataRoute.Sitemap = [
    { url: absoluteUrl('/'), changeFrequency: 'daily', priority: 1 },
    { url: absoluteUrl('/categories'), changeFrequency: 'weekly', priority: 0.8 },
  ]

  for (const category of rows.categories) {
    entries.push({
      url: absoluteUrl(`/categories/${category.slug}`),
      lastModified: lastModified(category),
      changeFrequency: 'weekly',
      priority: 0.8,
    })
  }

  for (const subcategory of rows.subcategories) {
    entries.push({
      url: absoluteUrl(`/categories/${subcategory.category.slug}/${subcategory.slug}`),
      lastModified: lastModified(subcategory),
      changeFrequency: 'weekly',
      priority: 0.7,
    })
  }

  for (const ranking of rows.rankings) {
    entries.push({
      url: absoluteUrl(`/rankings/${ranking.slug}`),
      lastModified: lastModified(ranking),
      changeFrequency: 'weekly',
      priority: 0.9,
    })
  }

  for (const item of rows.items) {
    entries.push({
      url: absoluteUrl(`/items/${item.slug}`),
      lastModified: lastModified(item),
      changeFrequency: 'monthly',
      priority: 0.6,
    })
  }

  if (includeStarter) for (const path of starterArticlePaths) entries.push({url:absoluteUrl(path)})
  return entries
}
