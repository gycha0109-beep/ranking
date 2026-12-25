import type { PurchaseLink } from '@/lib/v2/purchase-affiliate'
import { AFFILIATE_DISCLOSURE } from '@/lib/v2/purchase-affiliate'

export default function PurchaseAffiliate({links}: {links: PurchaseLink[]}) {
  if (!links.length) return null
  return <aside className="panel" aria-label="구매 제휴 안내" style={{margin:'24px 0'}}>
    <h3>구매 참고 링크</h3>
    <p style={{fontSize:13,fontWeight:600,margin:'8px 0'}}>{AFFILIATE_DISCLOSURE}</p>
    <p style={{fontSize:13,margin:'8px 0'}}>제휴 여부는 랭킹 순위와 평가에 영향을 주지 않습니다.</p>
    <ul style={{display:'grid',gap:8,margin:'12px 0'}}>
      {links.map(({label,url})=><li key={label}><a href={url} target="_blank" rel="sponsored noopener noreferrer" style={{textDecoration:'underline'}}>{label} · 쿠팡에서 확인</a></li>)}
    </ul>
    <a href="/advertising-privacy" style={{fontSize:13}}>광고 및 개인정보 안내</a>
  </aside>
}
