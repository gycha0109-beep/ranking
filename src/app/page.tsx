import { v2Only } from '@/lib/v2/single-site'

export const revalidate = 0

export default async function HomePage({searchParams}: {
  searchParams: Promise<{q?: string | string[]}>
}) {
  if (v2Only()) {
    const {default: V2Page} = await import('./v2/[[...screen]]/page')
    return V2Page({params: Promise.resolve({}), searchParams})
  }
  const {default: LegacyHome} = await import('./LegacyHome')
  return LegacyHome({searchParams})
}
