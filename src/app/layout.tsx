import type { Metadata } from 'next'
import './globals.css'
import { getSiteOrigin, SITE_DESCRIPTION, SITE_NAME } from '@/lib/seo'

import { adsensePublisher } from '@/lib/v2/adsense-config'
import { v2Only } from '@/lib/v2/single-site'

const googleSiteVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim()
const bingSiteVerification = process.env.BING_SITE_VERIFICATION?.trim()
const naverSiteVerification = process.env.NAVER_SITE_VERIFICATION?.trim()

const searchEngineVerification: Metadata['verification'] =
  googleSiteVerification || bingSiteVerification || naverSiteVerification
    ? {
        ...(googleSiteVerification ? { google: googleSiteVerification } : {}),
        other: {
          ...(bingSiteVerification ? { 'msvalidate.01': bingSiteVerification } : {}),
          ...(naverSiteVerification ? { 'naver-site-verification': naverSiteVerification } : {}),
        },
      }
    : undefined

const publisher = adsensePublisher()

export const metadata: Metadata = {
  ...(publisher ? { other: { 'google-adsense-account': publisher } } : {}),
  metadataBase: new URL(getSiteOrigin()),
  title: {
    default: `${SITE_NAME} - 신뢰받는 랭킹 아카이브`,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    siteName: SITE_NAME,
    title: `${SITE_NAME} - 신뢰받는 랭킹 아카이브`,
    description: SITE_DESCRIPTION,
    url: '/',
    images: [{ url: '/rankingwiki-og.jpg', width: 1200, height: 630, alt: '랭킹위키 - 당신의 1위는 무엇인가요?' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE_NAME} - 신뢰받는 랭킹 아카이브`,
    description: SITE_DESCRIPTION,
    images: ['/rankingwiki-og.jpg'],
  },
  robots: { index: true, follow: true },
  verification: searchEngineVerification,
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  if (v2Only()) return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  )
  const {default: LegacyLayout} = await import('./LegacyLayout')
  return <LegacyLayout>{children}</LegacyLayout>
}
