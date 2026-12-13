import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Workspace from './Workspace'
import './workspace.css'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '랭킹위키 · 취향이 모이는 곳', robots: { index: false, follow: false } }
export default async function Page({params,searchParams}: {params:Promise<{screen?:string[]}>;searchParams:Promise<{q?:string|string[]}>}) {
  if(process.env.RANKINGWIKI_V2_ENABLED !== '1') notFound()
  const {screen=[]}=await params
  const [view='home', a, b]=screen
  if (!((['home','discover','mine','create','review','following','saved','recommended','notifications','taste'].includes(view)&&screen.length<=1) ||
    (['topic','profile','edit','item','create-topic'].includes(view)&&screen.length===2) || (view==='post'&&screen.length===3))) notFound()
  const query=(await searchParams).q
  const initialQuery=typeof query==="string"?query.slice(0,200):""
  return <Workspace key={screen.join('/')+"?"+initialQuery} view={view} a={a} b={b} initialQuery={initialQuery} preview={process.env.RW_V2_VISUAL_PREVIEW==="1"}/>
}