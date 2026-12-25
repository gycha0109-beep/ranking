'use client'

import { useEffect, useRef } from 'react'
import type { AdSensePlacementConfig } from '@/lib/v2/adsense-config'

type Queue = Array<Record<string, never>>
type AdWindow = Window & { adsbygoogle?: Queue }
const SCRIPT_ID = 'rw-adsense-script'

// Standard manual display unit. Google's certified consent configuration
// must be published before the server supplies these props. No auto ads.
export default function AdSensePlacement({ config }: { config: AdSensePlacementConfig }) {
  const element = useRef<HTMLModElement>(null)
  useEffect(() => {
    const unit = element.current
    if (!unit || unit.dataset.rwRequested === '1') return
    unit.dataset.rwRequested = '1'
    const adWindow = window as AdWindow
    if (!document.getElementById(SCRIPT_ID)) {
      const script = document.createElement('script')
      script.id = SCRIPT_ID
      script.async = true
      script.crossOrigin = 'anonymous'
      script.setAttribute('data-privacy-treatments', 'disablePersonalization')
      script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + config.publisher
      document.head.appendChild(script)
    }
    try { (adWindow.adsbygoogle = adWindow.adsbygoogle || []).push({}) }
    catch { /* Ad blockers or unavailable inventory must not break reading. */ }
  }, [config.publisher, config.slot])
  return <aside aria-label="광고" style={{margin:'32px 0', padding:'12px 0', borderTop:'1px solid #e4ddd5', borderBottom:'1px solid #e4ddd5'}}>
    <div style={{fontSize:11, color:'#6b6460', textAlign:'center', marginBottom:8}}>광고</div>
    <ins ref={element} className="adsbygoogle" style={{display:'block',minHeight:120}}
      data-ad-client={config.publisher} data-ad-slot={config.slot}
      data-ad-format="auto" data-full-width-responsive="true" />
    <a href="/advertising-privacy" style={{display:'block', textAlign:'right', fontSize:11, marginTop:6, color:'#6b6460'}}>광고 및 개인정보 안내</a>
  </aside>
}
