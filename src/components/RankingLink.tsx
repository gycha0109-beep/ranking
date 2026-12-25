'use client'
import Link from 'next/link'
import type {ComponentProps} from 'react'
import {isStaticDocumentHref} from '@/lib/v2/static-document-navigation.mjs'

type Props = ComponentProps<typeof Link>

// On Cloudflare Free, navigating an already generated public document does not
// need an expensive server-component flight. Dynamic/private links retain Next
// navigation but do not make speculative requests before the user clicks.
export default function RankingLink(props:Props){
  if(process.env.NEXT_PUBLIC_RW_CF_STATIC_NAV!=='1')return <Link {...props}/>
  const {href,as,replace,scroll,shallow,passHref,locale,legacyBehavior,prefetch,onNavigate,...anchor}=props
  if(typeof href==='string'&&isStaticDocumentHref(href,process.env.NEXT_PUBLIC_RW_CF_MEMBER_SHELL_NAV==="1")&&!as&&!replace&&scroll!==false&&!shallow&&!legacyBehavior&&!onNavigate)
    return <a {...anchor} href={href}/>
  return <Link {...props} prefetch={false}/>
}
