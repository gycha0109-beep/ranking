import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { headers } from 'next/headers'
import { adsenseArticleConfig } from '@/lib/v2/adsense-config'
import { approvedPurchaseLinks } from '@/lib/v2/purchase-affiliate'
import purchaseOffers from '@/lib/v2/purchase-affiliate-approved.json'
import { isV2StarterIndexingEnabled, v2StarterPath } from '@/lib/search-index-policy'
import { serializeJsonLd } from '@/lib/seo'
import { v2Only } from '@/lib/v2/single-site'
import Workspace from './Workspace'
import { v2AnalyticsConfig } from '@/lib/v2/launch-analytics-server'
import type {StarterEntry} from './StarterContent'
import './workspace.css'
import './starter-editorial.css'
import './ranking-editor.css'

export const dynamic = 'force-dynamic'
const noIndex: Metadata = { title: '랭킹위키 · 취향이 모이는 순위', robots: { index: false, follow: false }, alternates: null }
export async function generateMetadata({params}: {params:Promise<{screen?:string[]}>}): Promise<Metadata> {
  const {screen=[]}=await params
  if(screen.length!==2||screen[0]!=='starter'||process.env.RANKINGWIKI_V2_ENABLED!=='1'||
     process.env.RW_V2_STARTER_PREVIEW!=='1'||process.env.RW_V2_STARTER_DB_READS!=='1') return noIndex
  const {getPublishedStarterArticle,starterArticleMetadata}=await import('@/lib/v2/starter-article-seo')
  const article=await getPublishedStarterArticle(screen[1])
  return article ? starterArticleMetadata(article,isV2StarterIndexingEnabled((await headers()).get('host'))) : noIndex
}
export default async function Page({params,searchParams}: {params:Promise<{screen?:string[]}>;searchParams:Promise<{q?:string|string[]}>}) {
  if(process.env.RANKINGWIKI_V2_ENABLED !== '1') notFound()
  const {screen=[]}=await params
  const [view='home', a, b]=screen
  const starterEnabled=process.env.RW_V2_STARTER_PREVIEW==='1'
  const starterDbEnabled=starterEnabled&&process.env.RW_V2_STARTER_DB_READS==='1'
  const starterEntry=(view==='starter'||view==='create-starter')&&a
    ? (await import('./starter-content.json')).default.find(x=>x.id.toLowerCase()===a.toLowerCase()) : undefined
  const starterRoute=(view==='starter'&&screen.length<=2&&(!a||!!starterEntry||(starterDbEnabled&&/^rw[0-9]{3}$/i.test(a))))||(view==='create-starter'&&screen.length===2&&(starterDbEnabled?/^rw[0-9]{3}$/i.test(a):!!starterEntry&&starterEntry.type!=='객관'))
  if((view==='starter'||view==='create-starter')&&(!starterEnabled||!starterRoute))notFound()
  if (!(starterRoute||(['home','discover','mine','create','review','following','saved','recommended','notifications','taste'].includes(view)&&screen.length<=1) ||
    (['topic','profile','edit','item','create-topic'].includes(view)&&screen.length===2) || (view==='post'&&screen.length===3))) notFound()
  const seo=view==='starter'&&a&&starterDbEnabled ? await import('@/lib/v2/starter-article-seo') : null
  const article=seo&&a ? await seo.getPublishedStarterArticle(a) : null
  if(view==='starter'&&a&&starterDbEnabled&&!article)notFound()
  if(article&&a!==article.id.toLowerCase())permanentRedirect(v2StarterPath(article.id))
  let editorEntry:StarterEntry|undefined
  if(view==='create-starter'&&starterDbEnabled){
    const {createPublicRpcClient}=await import('@/lib/supabase/public-rpc')
    const {data,error}=await createPublicRpcClient().rpc('v2_starter_get',{p_id:a})
    if(error)throw new Error('starter catalog read failed')
    if(!data||data.type==='객관')notFound()
    const {id,type,category,title,criteria,scope,body,sources,ai_assisted,items}=data as StarterEntry
    editorEntry={id,type,category,title,criteria,scope,body,sources,ai_assisted,items:items.map(({label,note})=>({label,note}))}
  }
  const canonical=article ? isV2StarterIndexingEnabled((await headers()).get('host')) : false
  const adsenseConfig=article ? adsenseArticleConfig(process.env,article.id,canonical) : null
  const purchaseLinks=article&&starterEntry ? approvedPurchaseLinks(process.env,canonical,article,starterEntry,purchaseOffers) : []
  const previewDetail=starterEnabled && !starterDbEnabled && view==='starter' && starterEntry
    ? (await import('./starter-preview-detail')).previewDetailFor(starterEntry) : undefined
  if(starterEnabled&&!starterDbEnabled&&view==='create-starter') editorEntry=starterEntry
  const query=(await searchParams).q
  const initialQuery=typeof query==="string"?query.slice(0,200):""
  return <>{article&&seo&&<script type="application/ld+json" dangerouslySetInnerHTML={{__html:serializeJsonLd(seo.starterArticleJsonLd(article))}}/>}<Workspace mediaEnabled={process.env.RW_V2_MEMBER_MEDIA==='1'} cloudflareAuth={process.env.RW_CF_FAST_AUTH==='1'} previewDetail={previewDetail} purchaseLinks={purchaseLinks} adsenseConfig={adsenseConfig??undefined} analyticsEnabled={!!v2AnalyticsConfig()} starterArticle={article??undefined} key={screen.join('/')+"?"+initialQuery} view={view} a={a} b={b} initialQuery={initialQuery} starterEnabled={starterEnabled} starterDbEnabled={starterDbEnabled} homePath={v2Only()?'/':'/v2'} starterEditorEntry={editorEntry} preview={process.env.RW_V2_VISUAL_PREVIEW==="1"}/></>
}