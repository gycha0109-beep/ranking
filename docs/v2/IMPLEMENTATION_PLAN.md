# RankingWiki V2 — 구현 및 검증 순서
상태: 제품/논리 데이터 설계 기록 완료. 코드·운영 DB 변경 전. PRODUCT_SPEC.md 및 DATA_ARCHITECTURE.md가 기준.
각 작업은 develop/v2에서 진행하고 리뷰 가능한 커밋으로 분리. main 및 운영 사이트를 자동 배포하지 않는다. 모든 합성 데이터는 격리 환경에만 사용. V1 백업 브랜치는 코드의 복구 지점이지 DB 백업이 아님.

## 1. 기반 확립
- main 기준 SHA와 운영 DB schema/migration history를 대조, 현재 84 migration 파일과 hosted version 차이 확인. 개발용 PostgreSQL/Supabase에 기존 schema와 개인정보 제거된 fixture 복제. 운영 DB 백업 및 복원 테스트. 테스트 환경인지 검증하는 가드; 운영 URL/secret 금지.
- npm lockfile 기준 기존 Next.js 16.3.1/React 19.2.4/Supabase client 유지. AGENTS.md의 설치된 Next.js 문서 준수. 최신 보안 변경/공식 가이드 확인 후 필요할 때만 버전 변경. 새 기능 플래그 OFF, main-only Vercel 정책 유지.
- 기존 CI, lint, build 및 대표 E2E 기준선 실행. 실패 원인 기록 후 신규 개발 실패와 구분. 기존 공개 URL, 사용자 투표, 편집/지표/협찬/RLS/SEO 회귀 보존.
- 열린 기존 콘텐츠 PR #151은 자동 병합/폐기 금지. V2 작업과 분리.

## 2. 개인 랭킹의 최소 완결 루프
- author profile, draft/post/version/entries, item aliases/proposals, outbox의 additive migration. DB 제약/권한 테스트부터. 각 migration local fresh + V1 upgrade 모두 통과.
- 기존 계정으로 카테고리 없는 개인 초안 생성, 후보 검색/추가/순서 변경, 복구, 발행. 원본 버전 포크 및 작성자 본인의 공개글/초안 구분. 공개글 읽기와 목록 API. 입력 제한, 트랜잭션, 멱등, stale revision.
- 통과: 사용자 A 작성→B는 공개 읽기만→B 포크→각자 수정→원본 불변; 개인/비공개/정지/삭제/타인 draft 접근 차단; 같은 요청 반복해도 중복 없음. 카테고리 없이 처음 보는 분야 글 작성 가능. 앱·DB 실제 통합 검증.

## 3. 의미 연결과 자동 주제 엔진 (핵심 기술 검증)
- 개인 글 입력 구조를 평가 질문/대상/제약/방법/시점으로 분해하고, AI 모델 없이 exact/lexical/canonical 후보 baseline을 구성. 기존 identity relation은 참고하며 RF1 및 category-dependent neighborhood를 신규 집계 승인 로직으로 사용하지 않음.
- 한국어 의미 검색 모델 후보를 비교하여 임베딩 기반 후보 탐색을 실험. 현재 운영 pgvector 미설치이므로 격리 환경에서 확장 검증. 한국어 검색 Recall@20 및 실제 비용/latency 측정. 고정된 provider 계약과 schema 검증, 실패 시 lexical fallback.
- 독립 gold pair corpus 최소 200쌍(초기 가설), 의도적 hard negatives 최소 40%, 자연 생성/실제 유사 글 별도, 독립 holdout 유지. 생성자는 점수/정답을 모르도록 분리. 예산/시점/범위/방법/플랫폼 혼동·동일 항목 다른 평가·모호한 조건·A-B-C chain. 모델 변경 전 corpus hash freeze.
- 관련글 retrieval, 집계 적격 판단, 새 주제/기존 주제 연결 및 병합/분리의 결과를 따로 평가. precision≥98%는 초기 자동화 목표이지 충분한 표본을 대신하지 않음. confidence interval과 false merge 수, recall 및 보류율 보고. 치명적 scope 충돌은 0건 목표. shadow에서 먼저 시험, 이후 적격 자동 연결. 새 글이 관리자 수동 주제 개설 없이는 등록되지 않는 구조 금지.

## 4. 통합 순위 엔진
- contribution 한 작성자/한 주제/대표 버전, 원본 및 제재 상태 재검증. Dot의 pairwise reference 후보를 독립 구현하여 테스트, 데모의 임시 score는 정본으로 채택하지 않음.
- 고정 corpus에서 pairwise reference/Borda 계열 등 비교. 누락·부분 순위·긴 리스트·희귀 후보·동점·분리 그래프·표본 증가·공격적 반복 발행·동일 복제·한 작성자 제거 민감도 평가.
- 공개 표본 3명 등 가설 검증. 표본 부족/비교 자료 부족의 UI. stale worker CAS, outbox dedupe, retry, entity merge/split, 숨김/탈퇴/제재와 snapshot race 테스트. 동일 입력+정책이면 동일 snapshot hash. 글 추천/광고/항목 찬반이 승인되지 않은 가중치로 산식에 유입되면 실패.
- 10k 공개글, 100k+ 항목 관계, 20 RPS 기준 초기 부하 측정 목표: read p95≤400ms, publish ack p95≤750ms(비동기 모델 제외), event→snapshot p95≤5분. 달성 결과가 아니며 실제 환경에서 조정.

## 5. UI 및 커뮤니티 완성
- 승인 데모의 홈, 탐색, 개인 블로그, 글 상세, 작성, 항목, 주제 상세와 참여/관련/집계 정보 탭 구현. 모바일/키보드/스크린리더 지원. 목록/검색/빈 상태/오류/비공개/잠정 주제 확인.
- 기존 좋아요·댓글·북마크·알림·제재를 확장, 항목 찬반/팔로우. 추천순·최신순·팔로잉의 실제 조회와 pagination. RF1은 topic/subject/author 기반으로 별도 adapter 검증, 개인화 없이도 사용 가능.
- 이미지 공유 카드/OG 및 링크, 재작성 진입점, 내 글의 기여 상태 및 순위 이력. 실제 숫자와 가상 데이터 분리. 직접 투표의 집계 반영은 별도 검증 후에만. 취향 비교/관련 항목 데이터가 부족하면 숨김.
- E2E: 비회원 공개 방문 → 글 읽기 → 로그인 → 재작성 → 발행 → 적격 주제 연결 → 통합 순위 및 참여글 변화 → 프로필/공유/팔로우/알림. 서로 다른 3개 계정 및 모호한 글로 반복, 브라우저 재시작 후 서버 상태 일치.

## 6. 제한 베타 및 출시
- shadow 및 실제 별도 테스트 환경에서 신규 기능 OFF→내부→제한 공개. 운영 백업/복원 검증, 신규 RLS 및 기존 권한 회귀, migration 영향 분석, 공개 SEO 경계, 모니터링 및 비용 상한. 본 배포는 별도 승인. 로컬/개발 브랜치 변경을 운영 DB에 연결하지 않음.
- 기존 18개 랭킹 등 보존. legacy URL/검색 유지, 신규 홈을 전환할 때 단계적 연결. 카테고리 강제 제거 후 기존 FK·URL 안전성 별도 검토. 다른 접두어 테이블 변경 범위 아님.
- 초기 집중 유입: 게임/엔터테인먼트 실제 작성자 10~20명 목표 가설, 핵심 주제 10개 가설. 실제 작성자 확보와 공유·재작성 실험. 가짜 투표 금지. 운영 글은 운영자 표시.
- KPI: 시작→발행, 유효 연결, 추가 작성/30일, 공유, 주제별 실제 작성자 수, false merge 신고, 노출 품질, 비용. 트래픽/유료수요 검증 후 광고·제휴·기업 캠페인·PRO·Insights. 기능 출시와 수익 모델 활성화 분리.

## 7. 현재 다음 작업
기반 확립과 개인 랭킹 저장 모델 구현 준비. 먼저 격리된 실행/DB 환경과 V1 회귀 baseline을 확보한 뒤 개인 글의 최소 완결 기능을 구현. 의미 연결 및 집계 엔진은 독립 검증을 병행할 수 있으나 실 데이터 변경 전 권한·백업·검증을 통과해야 한다. 구체적 임베딩 공급자, 가중치, 표본 한계, 성능 수치 등은 제품 방향과 달리 아직 검증 대상이다.
