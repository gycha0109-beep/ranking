import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { v2AnalyticsConfig } from '@/lib/v2/launch-analytics-server'

export const dynamic='force-dynamic'
type Props={ searchParams:Promise<{days?:string|string[]}> }
type Report={
  visitors:number; returning:number; channels:Record<string,number>; conversions:Record<string,number>;
  popular:{article:string;browsers:number;daily_reads:number}[];
}
const conversionLabels={
  signup_requested:'회원가입 요청 수락',
  signup_confirmed:'가입 후 인증·로그인 완료',
  ranking_created:'개인 랭킹 작성',
  ranking_publish_requested:'공개 발행 신청',
  link_copied:'공유 링크 복사',
  civic_participation:'시민 통합 순위 대표 참여',
}
const sourceLabels:Record<string,string>={
  direct:'직접·이전 주소 없음',google:'Google',naver:'네이버',bing:'Bing',threads:'Threads',
  instagram:'Instagram',youtube:'YouTube',tiktok:'TikTok',community:'커뮤니티',other_referral:'기타 추천 유입',
}
const fmt=(n:number)=>n.toLocaleString('ko-KR')
const rate=(n:number,d:number)=>d ? (100*n/d).toFixed(1)+'%' : '—'

export default async function V2AnalyticsPage({searchParams}:Props){
  const auth=await createClient()
  const {data:{user}}=await auth.auth.getUser()
  if(!user) notFound()
  const capability=await auth.rpc('has_admin_capability',{p_capability:'audit_view'})
  if(capability.error||capability.data!==true) notFound()
  const raw=(await searchParams).days
  const days=raw==='7' ? 7 : 30
  let report:Report|null=null, failed=false
  try{
    const {data,error}=await createAdminClient().rpc('v2_launch_analytics_report_v1',{p_days:days})
    if(error) failed=true
    else report=data as Report|null
  }catch{failed=true}

  return <div className="rw-page mx-auto w-full max-w-5xl px-4 py-8">
    <Link href="/admin/measure" className="text-sm underline">← 기존 운영 지표</Link>
    <h1 className="mt-4 text-3xl font-bold">랭킹위키 V2 이용 분석</h1>
    <p className="mt-2">UTC 기준, 분석에 동의한 브라우저만 집계합니다. 전체 방문자 수나 계정 수가 아닙니다. 현재 수집: {v2AnalyticsConfig()?'켜짐':'꺼짐'}.</p>
    <div className="my-4 flex gap-4"><Link href="?days=7" aria-current={days===7?'page':undefined}>최근 7일</Link><Link href="?days=30" aria-current={days===30?'page':undefined}>최근 30일</Link></div>
    {failed?<p role="status">분석 데이터에 연결하지 못했습니다. 마이그레이션 적용 여부를 확인해 주세요.</p>:!report||!report.visitors?<p role="status">선택한 기간에 집계 가능한 방문 표본이 없습니다.</p>:<>
      <section className="rw-surface rw-card my-4 p-4" aria-labelledby="rw-v2-conversions">
        <h2 id="rw-v2-conversions" className="text-xl font-bold">방문과 전환</h2>
        <p className="my-1">전체 {fmt(report.visitors)}개 브라우저 · 재방문 {fmt(report.returning)}개 ({rate(report.returning,report.visitors)})</p>
        <p className="mb-2 text-sm">재방문은 기간 내 서로 다른 날짜에 방문한 브라우저입니다.</p>
        <ul>{Object.entries(conversionLabels).map(([key,label])=><li key={key}><b>{label}</b>: {fmt(report.conversions[key]??0)}개 ({rate(report.conversions[key]??0,report.visitors)})</li>)}</ul>
        <p className="mt-2 text-sm">가입 완료는 가입 즉시 시작된 세션 또는 같은 브라우저에서 7일 이내 인증 후 로그인입니다. 링크 복사는 실제 게시를 의미하지 않습니다. 공개 신청은 검수 통과와 다릅니다.</p>
      </section>
      <section className="rw-surface rw-card my-4 p-4" aria-labelledby="rw-v2-acquisition">
        <h2 id="rw-v2-acquisition" className="text-xl font-bold">유입 경로</h2>
        <p>한 브라우저가 여러 경로로 들어오면 각 경로에 한 번씩 포함될 수 있습니다.</p>
        <ul>{Object.entries(report.channels).sort((a,b)=>b[1]-a[1]).map(([source,n])=><li key={source}>{sourceLabels[source]??source}: {fmt(n)}개</li>)}</ul>
      </section>
      <section className="rw-surface rw-card my-4 p-4" aria-labelledby="rw-v2-popular">
        <h2 id="rw-v2-popular" className="text-xl font-bold">자주 읽은 편집 콘텐츠</h2>
        {report.popular.length?<ol className="list-decimal pl-5">{report.popular.map(r=><li key={r.article}><Link href={'/v2/starter/'+r.article.toLowerCase()}>{r.article}</Link> · {fmt(r.browsers)}개 브라우저 · 날짜별 중복 제외 {fmt(r.daily_reads)}회</li>)}</ol>:<p>집계된 조회가 없습니다.</p>}
      </section>
    </>}
  </div>
}