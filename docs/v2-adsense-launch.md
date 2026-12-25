# 랭킹위키 웹 광고 수익화
- 현 운영 Vercel 팀의 요금제: Hobby (2026-12-24 확인). [Vercel 정책](https://vercel.com/docs/plans/hobby)은 비상업 용도만 허용한다. 광고 수익화를 활성화하지 않는다. 유료 전환 또는 상업 이용이 가능한 호스팅 이전은 별도 승인 후.
- Google AdSense 가입/기존 계정 확인, 현재 공개 정본 URL 사이트 등록. 발급받은 publisher ID만 설정.
- 검증용 메타 및 /ads.txt는 유효 publisher ID가 설정된 운영 정본에서 제공. 광고 슬롯은 별도 설정이 없으면 렌더하지 않음.
- AdSense 심사 통과, 광고 네트워크 환경 확인, Google Privacy & messaging의 인증 CMP 게시와 적절한 지역 동의 설정, 개인정보처리방침 전체 검토, 검수된 공개 글 목록 확정 후만 활성화. 전역 자동 광고는 끄고 디스플레이 광고 단위 하나만 만든다.
- 정책 위반·제한 가능 콘텐츠나 미검수 UGC, 로그인·작성·관리 페이지에는 광고 없음. 광고 클릭을 유도하지 않으며 랭킹 계산과 상업 관계는 분리한다.
- 환경 변수: RW_ADSENSE_PUBLISHER_ID (ca-pub-...), RW_ADSENSE_ARTICLE_SLOT (10자리), RW_ADSENSE_REVIEWED_ARTICLE_IDS (쉼표 구분 검수된 RW ID), RW_ADSENSE_CONSENT_READY=1, RW_ADSENSE_SERVING_ENABLED=1. 마지막 두 값은 준비 후에만 설정.
- [사이트 등록](https://support.google.com/adsense/answer/12169212?hl=ko), [Google Publisher Policies](https://support.google.com/adsense/answer/10502938), [동의 요건](https://support.google.com/adsense/answer/13554116), [광고 개인화 설정](https://support.google.com/adsense/answer/7670312).
- 반드시 Chrome Network에서 광고 요청·광고 없는 상태·모바일 레이아웃·심사 소유권 태그·ads.txt 확인. 실제 광고 클릭 및 유료 테스트 금지. 승인 전 광고 수익은 발생하지 않는다.

## Cloudflare & purchase affiliates

Ads are disabled by default; only canonical indexed production articles get a manual unit. RW_DEPLOYMENT_ENV takes precedence over VERCEL_ENV. All public IDs and activation flags are explicit Worker bindings. Keep serving off until AdSense shows Ready and CMP publication is verified. The ownership tag and canonical /ads.txt work without enabling ads. Google may require an eligible registrable domain; check actual site-add acceptance before relying on a workers.dev address. Never click test ads.

The purchase affiliate registry is intentionally empty. After registering the actual site in Coupang Partners, create the URL via the official dashboard, manually confirm the exact destination product and candidate, and record the approved URL, articleId, candidateLabel, and verifiedAt in src/lib/v2/purchase-affiliate-approved.json. No sample or synthesized links. The server allows only exact HTTPS link.coupang.com/a/ links and matching unique candidates from the published article and committed catalog in allowed product categories. Syntactic validation does not prove ownership or destination; reviewer confirmation is mandatory. Then activate RW_COUPANG_AFFILIATE_ENABLED=1 only on approved production and validate disclosure and sponsored links. The separate purchase reference panel never changes ranking data, content, order, or vote weights. No user-level tracking or outbound API requests are added.

Official Coupang guide: https://partners.coupangcdn.com/partners-guide/partners-guide-20250714121952.pdf (manual link creation, activity site registration, review and final approval/API access). Link-based preparation does not require API credentials or paid services. Actual account and review status must be confirmed separately.
