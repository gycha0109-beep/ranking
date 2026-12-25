// Public publisher IDs are configuration, never secrets. Ads stay dormant
// until hosting, AdSense, disclosure and consent setup have been verified.
export type AdSensePlacementConfig = { publisher: string; slot: string }

type Env = Record<string, string | undefined>
export function adsensePublisher(env: Env = process.env) {
  const publisher = env.RW_ADSENSE_PUBLISHER_ID?.trim()
  if ((env.RW_DEPLOYMENT_ENV ?? env.VERCEL_ENV) !== 'production' || env.RW_V2_VISUAL_PREVIEW === '1' || env.RW_FIXTURE_KONG) return null
  return publisher && /^ca-pub-[0-9]{16}$/.test(publisher) ? publisher : null
}

export function adsenseArticleConfig(env: Env, articleId: string, canonical: boolean): AdSensePlacementConfig | null {
  const publisher = adsensePublisher(env)
  const slot = env.RW_ADSENSE_ARTICLE_SLOT?.trim()
  const eligible = new Set((env.RW_ADSENSE_REVIEWED_ARTICLE_IDS || '').split(',').map(id => id.trim().toLowerCase()).filter(id => /^rw[0-9]{3}$/.test(id)))
  if (!canonical || !publisher || !slot || !/^[0-9]{10}$/.test(slot) ||
      env.RW_ADSENSE_SERVING_ENABLED !== '1' || env.RW_ADSENSE_CONSENT_READY !== '1' ||
      !eligible.has(articleId.toLowerCase())) return null
  return { publisher, slot }
}

export function adsenseSellerLine(publisher: string) {
  return /^ca-pub-[0-9]{16}$/.test(publisher)
    ? 'google.com, ' + publisher.replace(/^ca-/, '') + ', DIRECT, f08c47fec0942fa0\n'
    : ''
}
