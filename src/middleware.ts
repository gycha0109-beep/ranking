import { NextResponse, type NextRequest } from 'next/server'
import { isCanonicalSearchHost, isV2StarterIndexingEnabled } from '@/lib/search-index-policy'

import { isCurrentAsset, isCurrentSitePath, v2Only } from '@/lib/v2/single-site'

const PRODUCTION_E2E_HEADER = 'x-rankingwiki-production-e2e'
const PRODUCTION_E2E_MARKER = 'readonly-v1'

function requiredCapability(pathname: string) {
  if (pathname === '/admin' || pathname === '/admin/') return 'admin_console_access'
  if (pathname.startsWith('/admin/comments')) return 'moderation_review'
  if (pathname.startsWith('/admin/comment-reports')) return 'report_review'
  if (pathname.startsWith('/admin/user-sanctions')) return 'sanction_view'
  if (pathname.startsWith('/admin/access-control')) return 'role_manage'
  if (pathname.startsWith('/admin/audit')) return 'audit_view'
  if (pathname.startsWith('/admin/maintenance')) return 'audit_view'
  return 'content_manage'
}

function applyRobotsHeader(response: NextResponse, request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const privateSurface = pathname.startsWith('/admin') || pathname.startsWith('/me') || pathname === '/login'
  const searchSurface = pathname === '/search'
  const categoryVariant = pathname.startsWith('/categories/') && ['sort', 'cursor', 'facet'].some((key) => request.nextUrl.searchParams.has(key))

  const host = request.headers.get('host')
  const v2 = pathname === '/v2' || pathname.startsWith('/v2/')
  const v2Article = /^\/v2\/starter\/rw[0-9]{3}$/i.test(pathname)
  if (!isCanonicalSearchHost(host) || privateSurface || (v2 && (!v2Article || !isV2StarterIndexingEnabled(host))))
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  else if (searchSurface || categoryVariant) response.headers.set('X-Robots-Tag', 'noindex, follow')
  return response
}

function suppressReadOnlyProductionE2ETelemetry(request: NextRequest) {
  if (request.method !== 'POST' || request.nextUrl.pathname !== '/api/measure-1') return null
  if (request.headers.get(PRODUCTION_E2E_HEADER) !== PRODUCTION_E2E_MARKER) return null

  const response = NextResponse.json({ inserted: false, suppressed: true }, { status: 200 })
  response.headers.set('X-RankingWiki-Telemetry', 'suppressed-production-e2e')
  return response
}

export async function middleware(request: NextRequest) {
  if (v2Only()) {
    const path = request.nextUrl.pathname
    if (!isCurrentSitePath(path) ||
        (path === '/_next/image' && !isCurrentAsset(request.nextUrl.searchParams.get('url') ?? ''))) {
      return new NextResponse(null, {
        status: 404,
        headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store'},
      })
    }
    if (path === '/ads.txt' || path === '/advertising-privacy') return applyRobotsHeader(NextResponse.next(), request)
    if (isCurrentAsset(path) || path === '/_next/image' || path === '/api/private/v2-topic-tick') return NextResponse.next()
  }
  const suppressedTelemetry = suppressReadOnlyProductionE2ETelemetry(request)
  if (suppressedTelemetry) return suppressedTelemetry

  // V2 route handlers own authentication, cookie refresh, origin checks and
  // RPC authorization. Do not call Auth twice for the same API request.
  if (request.nextUrl.pathname.startsWith('/api/v2/')) {
    const response = NextResponse.next({ request })
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return response
  }

  // Public anonymous navigations have no session to refresh. Never skip verification for admin or a request carrying a session.
  if (request.method === 'GET' && !request.nextUrl.pathname.startsWith('/admin') &&
      !request.headers.get('authorization') && !request.cookies.getAll().some(c => c.name.startsWith('sb-'))) {
    return applyRobotsHeader(NextResponse.next({ request }), request)
  }

  let supabaseResponse = NextResponse.next({ request })

  const {createServerClient} = await import('@supabase/ssr')
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options))
        },
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()
  const pathname = request.nextUrl.pathname

  if (pathname.startsWith('/admin')) {
    if (!user) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.searchParams.set('next', pathname)
      const response = NextResponse.redirect(url)
      response.headers.set('X-Robots-Tag', 'noindex, nofollow')
      return response
    }

    const { data: allowed, error } = await supabase.rpc('has_admin_capability', {
      p_capability: requiredCapability(pathname),
    })

    if (error || allowed !== true) {
      const url = request.nextUrl.clone()
      url.pathname = '/'
      url.searchParams.set('error', 'not_authorized')
      const response = NextResponse.redirect(url)
      response.headers.set('X-Robots-Tag', 'noindex, nofollow')
      return response
    }
  }

  return applyRobotsHeader(supabaseResponse, request)
}

export const config = {
  matcher: ['/((?!_next/static|favicon.ico|robots.txt|sitemap.xml).*)'],
}
