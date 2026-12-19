import { cache } from 'react'
import type { Metadata } from 'next'
import { absoluteUrl, SITE_NAME } from '@/lib/seo'
import { createPublicClient } from '@/lib/supabase/public'
import { v2StarterPath } from '@/lib/search-index-policy'
import catalog from '@/app/v2/[[...screen]]/starter-content.json'
import type { StarterArticle } from '@/app/v2/[[...screen]]/StarterContent'

const officialArticles = new Map(catalog.map(article => [article.id.toLowerCase(), article]))
export const starterArticleIds = [...officialArticles.keys()]
export const starterArticlePaths = starterArticleIds.map(v2StarterPath)

// Sharing, metadata and HTML all read the same approved record once. Never use
// the preview catalog to serve a publicly indexed article or to mask DB errors.
export const getPublishedStarterArticle = cache(async (id: string) => {
  const expected = officialArticles.get(id.toLowerCase())
  if (!expected) return null
  const { data, error } = await createPublicClient().rpc('v2_starter_get', { p_id: expected.id })
  if (error) throw new Error('Published ranking article read failed')
  if (!data) return null
  if (data.id !== expected.id || typeof data.title !== 'string' || !data.title.trim() ||
      typeof data.body !== 'string' || !data.body.trim() || !Array.isArray(data.items) ||
      data.items.length === 0 || !data.items.every((item: unknown) =>
        !!item && typeof item === 'object' && 'label' in item && typeof item.label === 'string'))
    throw new Error('Published ranking article response mismatch')
  return data as StarterArticle
})

export async function hasCompletePublishedStarterCatalog() {
  const { data, error } = await createPublicClient().rpc('v2_starter_search', { p_limit: 1 })
  return !error && data?.total === officialArticles.size
}

function description(article: StarterArticle) {
  const summary = article.body.trim().replace(/\s+/g, ' ')
  const label = article.type === '참여' ? '순서 없는 후보' : '순위 항목'
  const body = summary.length < 65 ? summary + ` ${article.category} ${label} ${article.items.length}개와 선정 기준을 확인하세요.` : summary
  return [...body].length > 150 ? [...body].slice(0,149).join('').trimEnd() + '…' : body
}

export function starterArticleMetadata(article: StarterArticle, indexable: boolean): Metadata {
  const path = v2StarterPath(article.id)
  const title = article.title.trim()
  const summary = description(article)
  const images = [{ url: absoluteUrl('/v2/starter-share/' + article.id.toLowerCase()), width: 1200, height: 630, alt: title + ' | ' + SITE_NAME }]
  return {
    title,
    description: summary,
    alternates: { canonical: absoluteUrl(path) },
    robots: { index: indexable, follow: indexable },
    openGraph: { type: 'article', locale: 'ko_KR', siteName: SITE_NAME, title, description: summary, url: absoluteUrl(path), images },
    twitter: { card: 'summary_large_image', title, description: summary, images },
  }
}

export function starterArticleJsonLd(article: StarterArticle) {
  const canonical = absoluteUrl(v2StarterPath(article.id))
  const isUnordered = article.type === '참여'
  let position = 0
  let previousValue: string | undefined
  return [
    {
      '@context': 'https://schema.org', '@type': 'WebPage', '@id': canonical + '#page',
      name: article.title, url: canonical, description: description(article), inLanguage: 'ko',
      mainEntity: { '@id': canonical + '#items' },
    },
    {
      '@context': 'https://schema.org', '@type': 'ItemList', '@id': canonical + '#items', name: article.title,
      url: canonical, numberOfItems: article.items.length,
      itemListOrder: 'https://schema.org/ItemListOrder' + (isUnordered ? 'Unordered' : 'Ascending'),
      itemListElement: article.items.map((item, i) => {
        if (!(article.type === '객관' && i > 0 && item.note === previousValue)) position = i + 1
        previousValue = item.note
        return { '@type': 'ListItem', name: item.label, ...(isUnordered ? {} : { position }) }
      }),
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: SITE_NAME, item: absoluteUrl('/v2') },
        { '@type': 'ListItem', position: 2, name: '랭킹 탐색', item: absoluteUrl('/v2/starter') },
        { '@type': 'ListItem', position: 3, name: article.title, item: canonical },
      ],
    },
  ]
}
