import { adsensePublisher, adsenseSellerLine } from '@/lib/v2/adsense-config'
import { isCanonicalSearchHost } from '@/lib/search-index-policy'

export const dynamic = 'force-dynamic'
export function GET(request: Request) {
  const publisher = adsensePublisher()
  const canonical = isCanonicalSearchHost(request.headers.get('host'))
  return new Response(canonical && publisher ? adsenseSellerLine(publisher) : null, {
    status: canonical && publisher ? 200 : 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
