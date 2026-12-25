import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { headers } from 'next/headers'
import { adsenseArticleConfig } from '@/lib/v2/adsense-config'
import { approvedPurchaseLinks } from '@/lib/v2/purchase-affiliate'
import purchaseOffers from '@/lib/v2/purchase-affiliate-approved.json'
import { isV2StarterIndexingEnabled, v2StarterPath } from '@/lib/search-index-policy'
import { serializeJsonLd } from '@/lib/seo'
import { getPublishedStarterArticle, starterArticleJsonLd, starterArticleMetadata } from '@/lib/v2/starter-article-seo'
import { v2Only } from '@/lib/v2/single-site'
import Workspace from './Workspace'
import { v2AnalyticsConfig } from '@/lib/v2/launch-analytics-server'
import { createPublicClient } from '@/lib/supabase/public'
import type {StarterEntry} from './StarterContent'
import starterCatalog from './starter-content.json'
import './workspace.css'
import './starter-editorial.css'

export const dynamic = 'force-dynamic'
const noIndex: Metadata = { title: '랭킹위키 · 취향이 모이는 순위', robots: { index: false, follow: false }, alternates: null }
export async function generateMetadata({params}: {params:Promise<{screen?:string[]}>}): Promise<Metadata> {
  const {screen=[]}=await params
  if(screen.length!==2||screen[0]!=='starter'||process.env.RANKINGWIKI_V2_ENABLED!=='1'||
     process.env.RW_V2_STARTER_PREVIEW!=='1'||process.env.RW_V2_STARTER_DB_READS!=='1') return noIndex
  const article=await getPublishedStarterArticle(screen[1])
  return article ? starterArticleMetadata(article,isV2StarterIndexingEnabled((await headers()).get('host'))) : noIndex
}
export default async function Page({params,searchParams}: {params:Promise<{screen?:string[]}>;searchParams:Promise<{q?:string|string[]}>}) {
  if(process.env.RANKINGWIKI_V2_ENABLED !== '1') notFound()
  const {screen=[]}=await params
  const [view='home', a, b]=screen
  const starterEnabled=process.env.RW_V2_STARTER_PREVIEW==='1'
  const starterDbEnabled=starterEnabled&&process.env.RW_V2_STARTER_DB_READS==='1'
  const starterEntry=starterCatalog.find(x=>x.id.toLowerCase()===a?.toLowerCase())
  const starterRoute=(view==='starter'&&screen.length<=2&&(!a||!!starterEntry||(starterDbEnabled&&/^rw[0-9]{3}$/i.test(a))))||(view==='create-starter'&&screen.length===2&&(starterDbEnabled?/^rw[0-9]{3}$/i.test(a):!!starterEntry&&starterEntry.type!=='객관'))
  if((view==='starter'||view==='create-starter')&&(!starterEnabled||!starterRoute))notFound()
  if (!(starterRoute||(['home','discover','mine','create','review','following','saved','recommended','notifications','taste'].includes(view)&&screen.length<=1) ||
    (['topic','profile','edit','item','create-topic'].includes(view)&&screen.length===2) || (view==='post'&&screen.length===3))) notFound()
  const article=view==='starter'&&a&&starterDbEnabled ? await getPublishedStarterArticle(a) : null
  if(view==='starter'&&a&&starterDbEnabled&&!article)notFound()
  if(article&&a!==article.id.toLowerCase())permanentRedirect(v2StarterPath(article.id))
  let editorEntry:StarterEntry|undefined
  if(view==='create-starter'&&starterDbEnabled){
    const {data,error}=await createPublicClient().rpc('v2_starter_get',{p_id:a})
    if(error)throw new Error('starter catalog read failed')
    if(!data||data.type==='객관')notFound()
    const {id,type,category,title,criteria,scope,body,sources,ai_assisted,items}=data as StarterEntry
    editorEntry={id,type,category,title,criteria,scope,body,sources,ai_assisted,items:items.map(({label,note})=>({label,note}))}
  }
  const canonical=article ? isV2StarterIndexingEnabled((await headers()).get('host')) : false
  const adsenseConfig=article ? adsenseArticleConfig(process.env,article.id,canonical) : null
  const purchaseLinks=article&&starterEntry ? approvedPurchaseLinks(process.env,canonical,article,starterEntry,purchaseOffers) : []
  const query=(await searchParams).q
  const initialQuery=typeof query==="string"?query.slice(0,200):""
  return <>{article&&<script type="application/ld+json" dangerouslySetInnerHTML={{__html:serializeJsonLd(starterArticleJsonLd(article))}}/>}<Workspace purchaseLinks={purchaseLinks} adsenseConfig={adsenseConfig??undefined} analyticsEnabled={!!v2AnalyticsConfig()} starterArticle={article??undefined} key={screen.join('/')+"?"+initialQuery} view={view} a={a} b={b} initialQuery={initialQuery} starterEnabled={starterEnabled} starterDbEnabled={starterDbEnabled} homePath={v2Only()?'/':'/v2'} starterEditorEntry={editorEntry} preview={process.env.RW_V2_VISUAL_PREVIEW==="1"}/></>
}