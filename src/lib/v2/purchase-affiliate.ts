type Env = Record<string, string | undefined>
type Article = { id: string; category: string; items: readonly { label: string }[] }
type ApprovedOffer = { articleId: string; candidateLabel: string; url: string; verifiedAt: string }
export type PurchaseLink = { label: string; url: string }

const PRODUCT_CATEGORIES = new Set(['식품·간식', '전자기기', '생활용품', '패션', '뷰티', '건강·운동', '도서·문학'])
export const AFFILIATE_DISCLOSURE = '쿠팡 파트너스 활동의 일환으로, 구매 시 일정액의 수수료를 제공받습니다.'

export function isOfficialPartnerLink(url: unknown): url is string {
  // Only canonical short links actually issued by the official partner
  // dashboard are accepted. A syntactic check cannot prove ownership.
  if (typeof url !== 'string' || !/^https:\/\/link\.coupang\.com\/a\/[A-Za-z0-9]+$/.test(url)) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && parsed.hostname === 'link.coupang.com' && !parsed.port &&
      !parsed.username && !parsed.password && !parsed.search && !parsed.hash
  } catch { return false }
}

function isApprovedOffer(value: unknown): value is ApprovedOffer {
  if (!value || typeof value !== 'object') return false
  const v = value as Partial<ApprovedOffer>
  return typeof v.articleId === 'string' && /^RW[0-9]{3}$/.test(v.articleId) &&
    typeof v.candidateLabel === 'string' && !!v.candidateLabel.trim() &&
    isOfficialPartnerLink(v.url) && typeof v.verifiedAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(v.verifiedAt) && Number.isFinite(Date.parse(v.verifiedAt))
}

// Never ranks, filters, or changes the article itself. Project a separate list
// in published candidate order, matching unique exact labels in both catalogs.
export function approvedPurchaseLinks(env: Env, canonical: boolean, article: Article, publishedCatalogArticle: Article, offers: unknown): PurchaseLink[] {
  if ((env.RW_DEPLOYMENT_ENV ?? env.VERCEL_ENV) !== 'production' || env.RW_V2_VISUAL_PREVIEW === '1' ||
      env.RW_FIXTURE_KONG || !canonical || env.RW_COUPANG_AFFILIATE_ENABLED !== '1' ||
      article.id !== publishedCatalogArticle.id || article.category !== publishedCatalogArticle.category ||
      !PRODUCT_CATEGORIES.has(article.category) || !Array.isArray(offers)) return []
  const candidates = offers.filter(isApprovedOffer).filter(offer => offer.articleId === article.id)
  const output: PurchaseLink[] = []
  for (const candidate of article.items) {
    if (article.items.filter(item => item.label === candidate.label).length !== 1 ||
        publishedCatalogArticle.items.filter(item => item.label === candidate.label).length !== 1) continue
    const matching = candidates.filter(offer => offer.candidateLabel === candidate.label)
    if (matching.length === 1) output.push({ label: candidate.label, url: matching[0].url })
  }
  return output
}
