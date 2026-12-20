# 랭킹위키 V2 검색 공개 준비

이번 변경은 기존 V2 콘텐츠·화면을 다시 만들지 않는다. 제품 URL은 원래의 `/v2/starter/rw001`–`rw600`이다. 검색 엔진 등록, 운영 설정 변경, 배포는 출시 승인 이후에만 한다.

## 기술 계약

- 공개 DB에서 읽은 같은 글을 제목·설명·소셜 태그·본문에 사용한다. HTML 첫 응답에 이미 제목, 설명, 항목이 있어 공개 본문을 읽기 위해 JavaScript를 실행할 필요가 없다. 승인된 ID가 없거나 공개 읽기가 꺼져 있으면 404를 반환하며 개발 JSON으로 대체하지 않는다. DB 장애도 개발 글로 대체하지 않는다.
- 각 글은 쿼리 문자열 없는 소문자 주소를 canonical로 가진다. 대문자 주소는 원본으로 영구 이동한다. 참여형 후보는 구조화 데이터에 우열로 표기하지 않는다. `WebPage`, `ItemList`, `BreadcrumbList`만 사용하며 리치 결과 노출을 보장하지 않는다.
- V2 600편은 실제 운영 호스트에서만, 기존 V1 사이트맵을 유지한 채 추가된다. DB 공개 읽기가 확인되지 않거나 카탈로그 총량이 검증판과 다르면 V2 URL은 사이트맵에 넣지 않는다. 갱신시각 근거가 없는 V2 글에는 가짜 `lastmod`를 넣지 않는다.
- 테스트·별칭·가상 데이터는 공개 대상이 아니다. Vercel Preview 배포에는 Deployment Protection을 유지한다. 공개되지 않은 URL은 `X-Robots-Tag` 및 V2 페이지 `noindex`, 별칭용 빈 sitemap, 크롤 차단 robots를 사용한다. robots.txt 단독은 이미 수집된 URL을 검색에서 없애지 못한다.
- 1200×630 PNG는 공개 DB의 실제 제목과 분류로 생성한다. 제3자 사진·순위 수치·가짜 참여 수치는 사용하지 않는다. 글의 제목·설명·원본 링크와 큰 이미지 카드를 Open Graph 및 Twitter 메타데이터로 제공한다.

## 출시 당일 순서

1. 기존 운영 주소 `https://ranking-rho-three.vercel.app`를 기준으로 한다. 승인된 사용자 지정 주소가 있으면 Provider 연결 및 리디렉션을 검증한 뒤 `NEXT_PUBLIC_SITE_URL`을 실제 주소로 결정한다. 미리보기 URL/임시 Vercel 배포 URL은 설정하거나 홍보물에 넣지 않는다.
2. 운영 DB의 600편 읽기와 실제 브라우저 로그인·검색·랭킹 사용 흐름을 먼저 확인한다. Vercel **Production**에만 `RANKINGWIKI_V2_ENABLED=1`, `RW_V2_STARTER_PREVIEW=1`(기존 V2 글 라우트 게이트), `RW_V2_STARTER_DB_READS=1`을 둔다. 운영 Supabase 연결은 기존 RanKing&Radar 프로젝트(비밀값은 별도 관리)와 대조한다. 가상 데이터를 넣는 `RW_V2_VISUAL_PREVIEW`와 격리 검증의 `RW_FIXTURE_KONG`은 운영에 설정하지 않는다. 마지막 확인 후 운영 환경의 `RW_V2_SEARCH_INDEX_ENABLED=1`을 적용한다. 운영 DB 검증 중에는 `0` 또는 미설정을 유지한다.
3. 운영 대표 글 여러 개에서 200 응답, canonical, 초기 HTML의 실제 항목, robots 허용, 오픈그래프 이미지 200을 확인한다. 운영 사이트맵에서 600개 V2 URL, 공개 레거시 URL, 중복·스테이징 URL 없음이 모두 확인되어야 제출한다. 잘못된 발행을 발견하면 먼저 V2 인덱싱 스위치를 끄고, 엔진 도구로 이미 수집된 주소를 별도 확인한다.
4. [Google Search Console 공식 사이트맵 안내](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)대로 소유권을 확인 후 `/sitemap.xml` 제출. URL 접두어 속성은 기존 Vercel 주소에 적용할 수 있고, 소유한 맞춤 도메인은 TXT 검증을 사용할 수 있다. 대표 글은 URL 검사에서 실제 HTML 요청 결과를 확인한다.
5. [네이버 사이트 등록 및 소유 확인](https://searchadvisor.naver.com/guide/faq-start-register) 후 [사이트맵 제출](https://searchadvisor.naver.com/guide/request-feed). 엔진이 발급한 `NAVER_SITE_VERIFICATION`을 Production에만 저장하는 방법을 지원한다. 검색 반영 결과는 웹마스터 도구에서 확인한다.
6. [Bing 소유 확인](https://www2.bing.com/webmasters/help/add-and-verify-site-12184f8b) 후 [사이트맵 제출](https://www2.bing.com/webmasters/help/sitemaps-3b5cf6ed). Google에서 이미 검증했다면 Bing 공식 가져오기를 선택할 수 있다. `GOOGLE_SITE_VERIFICATION`·`BING_SITE_VERIFICATION` 역시 엔진 발급값만 사용한다. 등록, 소유 확인, 수집, 색인은 각각 다른 상태로 기록한다.

인증이 있는 Search Console 등의 계정에서 등록·제출은 하지 않았다. 기존 운영 사이트에는 현재 V2 글 주소가 없고, 운영 사이트맵에는 V2 주소가 0개다. 이는 운영 변경을 승인하지 않은 상태에서 확인한 기준 상태다.

## 재현

`node scripts/verify-v2-launch-seo.mjs`는 외부 계정 없이 루프백 HTTP fixture에서 승인된 카탈로그를 읽으며 Next 운영 빌드를 실행한다. 운영 DB를 읽거나 쓰는 검증이 아니다. 운영상 실제 Supabase 공개 게이트와 정확한 배포 설정은 별도로 확인한다.

공유용 서체: [Google Fonts Noto Sans KR 원본](https://github.com/google/fonts/tree/main/ofl/notosanskr), [SIL OFL 원문](../../public/v2-search/NotoSansKR-OFL.txt). 정적 볼드(700)를 현재 600편 제목·카테고리와 브랜드 카피의 문자 집합으로 줄이고 `RankingWiki Hangul`로 이름을 바꿨다. 향후 새로운 글의 제목 문자 집합이 크게 달라지면 이 서브셋을 재생성한다.
