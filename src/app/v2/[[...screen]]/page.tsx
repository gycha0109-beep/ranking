import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Workspace from './Workspace'
import { v2AnalyticsConfig } from '@/lib/v2/launch-analytics-server'
import { createPublicClient } from '@/lib/supabase/public'
import type {StarterEntry} from './StarterContent'
import starterCatalog from './starter-content.json'
import './workspace.css'
import './starter-editorial.css'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '랭킹위키 · 취향이 모이는 곳', robots: { index: false, follow: false } }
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
  let editorEntry:StarterEntry|undefined
  if(view==='create-starter'&&starterDbEnabled){
    const {data,error}=await createPublicClient().rpc('v2_starter_get',{p_id:a})
    if(error)throw new Error('starter catalog read failed')
    if(!data||data.type==='객관')notFound()
    const {id,type,category,title,criteria,scope,body,sources,ai_assisted,items}=data as StarterEntry
    editorEntry={id,type,category,title,criteria,scope,body,sources,ai_assisted,items:items.map(({label,note})=>({label,note}))}
  }
  const query=(await searchParams).q
  const initialQuery=typeof query==="string"?query.slice(0,200):""
  return <Workspace analyticsEnabled={!!v2AnalyticsConfig()} key={screen.join('/')+"?"+initialQuery} view={view} a={a} b={b} initialQuery={initialQuery} starterEnabled={starterEnabled} starterDbEnabled={starterDbEnabled} starterEditorEntry={editorEntry} preview={process.env.RW_V2_VISUAL_PREVIEW==="1"}/>
}