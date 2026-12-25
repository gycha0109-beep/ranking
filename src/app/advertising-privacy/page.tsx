import type { Metadata } from 'next'
import Link from '@/components/RankingLink'
export const metadata: Metadata = { title: '광고 및 개인정보 안내', robots: { index: true, follow: true } }
export default function AdvertisingPrivacy() {
  return <main lang="ko" style={{maxWidth:760, margin:'auto', padding:'32px 20px', lineHeight:1.8}}>
    <Link href="/">← 랭킹위키 홈</Link>
    <h1 style={{fontSize:28,fontWeight:800,margin:'16px 0'}}>광고 및 개인정보 안내</h1>
    <p>랭킹위키는 Google AdSense 광고 도입을 준비하고 있습니다. 광고가 활성화되는 경우 공개 콘텐츠에서만 광고를 표시하며, 광고는 순위와 시민 참여 결과에 영향을 주지 않습니다.</p>
    <h2 style={{fontWeight:700,marginTop:20}}>광고 기술 및 정보 처리</h2>
    <p>광고 제공과 성과 측정, 부정 이용 방지를 위해 Google 및 광고 기술 제공업체는 IP 주소, 기기 및 브라우저 정보, 쿠키, 웹 비콘 등 식별 기술을 사용할 수 있습니다. 랭킹위키는 광고에 이메일, 닉네임, 랭킹 작성 내용 등 계정 정보를 직접 전달하지 않습니다. 방문자의 광고 선택은 Google의 개인정보 보호 메시지에서 관리할 수 있습니다.</p>
    <p><a href="https://policies.google.com/technologies/partner-sites?hl=ko" rel="noreferrer" target="_blank" style={{textDecoration:'underline'}}>Google이 파트너 사이트의 정보를 사용하는 방법</a> · <a href="https://myadcenter.google.com/" rel="noreferrer" target="_blank" style={{textDecoration:'underline'}}>Google 광고 설정</a></p>
    <h2 style={{fontWeight:700,marginTop:20}}>선택 및 문의</h2>
    <p>광고 개인화는 초기 운영에서 사용하지 않을 예정입니다. 광고 관련 설정과 문의는 광고 제공 시 안내되는 설정 또는 운영자 이메일(gycha0109@gmail.com)을 이용해 주세요.</p>
    <h2 style={{fontWeight:700,marginTop:20}}>구매 제휴</h2>
    <p>일부 공개 랭킹에 제휴 링크가 표시될 수 있습니다. 해당 링크에서 구매하면 랭킹위키가 일정액의 수수료를 받을 수 있습니다. 광고 및 구매 제휴는 랭킹 평가나 순위에 영향을 주지 않습니다. 제휴 링크를 선택하면 외부 서비스로 이동하며 해당 서비스의 개인정보처리방침이 적용됩니다.</p>
  </main>
}
