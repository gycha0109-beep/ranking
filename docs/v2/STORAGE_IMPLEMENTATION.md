# V2 개인 랭킹 저장 시스템 — 구현 및 검증 기록

기준: develop/v2, 설계 정본 PRODUCT_SPEC.md / DATA_ARCHITECTURE.md.
이 단계는 저장소 및 HTTP 연결 계약 구현이며, 사용자 화면·의미 검색·통합 집계 또는 운영 배포 완료를 의미하지 않는다.

## 구현 범위
- 기존 profiles/items/제재/관리자 권한 연결. 신규 글에는 category_id 또는 subcategory_id가 없다.
- 작성자 handle, 개인 글, 수정 가능한 초안, 변경 불가능한 발행 버전과 순위 항목, 신규 항목 제안, 공개 검수, 작성 요청 멱등 키, 후속 처리 outbox.
- 같은 작성 요청 재실행 시 동일 ID, 수정 충돌 방지, 발행 재시도 시 동일 버전. 새 버전 검수 중 기존 공개본 유지. 비공개 전환·숨김·활성 계정 정지 또는 기존 항목 비공개 시 공개 읽기 차단.
- 다른 사용자의 공개된 버전을 기반으로 재작성 가능. 미확정 항목은 복제 작성자별 제안으로 복사. 타인의 초안/미승인 원본 접근 금지. 공개 원본 링크가 더 이상 공개되지 않을 때 공개 응답에서 제거.
- 신규 표는 private 스키마에 저장하고 RLS를 활성화한다. 일반 역할의 직접 테이블 접근은 부여하지 않는다. 공개 읽기와 인증 사용자 작업은 제한된 RPC로 제공하며 기존 제재·검수 권한을 호출한다. 검수 후보/목록은 권한 있는 운영자만 조회 가능, 작성자의 자기 검수 금지.
- 현재는 공개/링크 공개 발행 요청을 검수 대기로 저장한다. 자동 검수 및 일반 작성자의 즉시 공개 범위는 실제 UGC 검증 후 결정. 비공개 발행은 별도. 승인된 공개본만 익명 읽기 및 공개 목록에 노출하고 링크 공개는 목록에서 제외한다.
- HTTP: /api/v2/posts, /api/v2/posts/:id/draft, /publish, /fork, /hide, /api/v2/me/handle, /api/v2/items/proposals, /api/v2/users/:handle/posts[/slug], /api/v2/moderation/publications[/version]. 작성에는 Idempotency-Key, 수정/발행에는 If-Match; JSON 크기·형식, 세션 및 origin 검증, 일반화된 오류 응답, no-store/noindex 적용.
- 두 개의 기본 OFF 차단: 서버 RANKINGWIKI_V2_ENABLED=1 및 DB private.v2_feature_gate.enabled=true가 모두 필요하다. 이 작업에서 운영 설정은 변경하지 않는다. DB gate는 직접 RPC 우회도 막는다. 자신의 글 숨기기는 개인정보 보호를 위해 DB gate/제재와 별도로 허용한다.

## 검증 환경과 결과
- 별도 Windows 작업 복제본, Node 24.14.0, npm 11.9.0, Next 16.3.1, Supabase CLI 2.82.0. lockfile 설치 성공. CLI 최신 버전 3.6.0 안내가 있었으나 기존 도구로 실행 가능하여 업그레이드하지 않았다.
- 기존 88개 CI 검증 스크립트 88/88 통과. 최초 Windows CRLF 체크아웃에서 일부 기존 해시/문자열 검증이 실패했으며, 격리 복제본의 LF를 복원한 뒤 전부 재실행하여 통과했다. 기존 파일 내용/정본은 변경하지 않았다.
- TypeScript 검사 통과, ESLint 0 errors/4 기존 경고, Next.js production build 통과(실운영 URL/키 대신 CI용 placeholder 및 V2 OFF 사용). 실제 배포 및 실제 인증 HTTP 호출 검증은 하지 않았다.
- scripts/verify-v2-storage-fixture.mjs: 네트워크와 호스트 포트가 없는 일회용 PostgreSQL 17.11 컨테이너에 최소 기존 인터페이스 fixture 및 신규 migration 적용. SQL 계약 테스트 PASS. 로그인/비회원 역할, DB gate OFF, 작성 요청 중복/충돌, 수정 충돌, 중복·숨김 항목 거부, 발행 반복, 비공개 초안, 미승인 글/재작성 차단, 권한 없는 검수 거부, 검수 후보와 목록, 공개 조회 및 공개 목록, 재작성·별도 제안, 이전 공개본 보존, 새 버전 승인, 기존 항목 숨김, 계정 정지/본인 숨김, outbox 중복 방지 검증. 모든 시험 데이터는 롤백하고 컨테이너를 제거한다.
- fixture는 실제 PostgreSQL 엔진을 사용하되 기존 auth.uid()/jwt(), 관리자 및 제재 함수 인터페이스를 재현한 합성 환경이다. 실제 V1 전체 schema, Supabase Auth/PostgREST/RLS 통합 및 앱 브라우저 E2E를 대신하지 않는다.

## 발견한 기존 개발 환경 문제
격리 Supabase CLI에서 기존 84개 migration을 빈 DB에 순차 적용했으나 과거 댓글 신고 검수 함수의 OUT 반환형 변경(CREATE OR REPLACE, SQLSTATE 42P13)에서 중단됐다. 로컬 임시 검증용으로 해당 함수를 DROP한 후 재생성하도록 수정해 재시도하니 이후 협찬 이관의 운영 데이터 선행조건(특정 legacy sponsor_flag 1건)이 빈 DB에 존재하지 않아 중단됐다. 임시 수정은 원복했고 과거 migration은 커밋하지 않는다. 따라서 V1 전체 초기화/업그레이드 경로 및 실제 운영 DB 백업 복원 검증은 미완료이며 운영 DB는 변경하지 않았다.

## 다음 단계 / 남은 사항
1. 기존 migration 재현성 복구: 기존 운영 이력과 현재 schema의 차이를 파악하고, 안전한 별도 개발 baseline/seed 또는 검증된 schema dump 복원 경로를 구축한다. 운영 데이터 백업 및 격리 복원 검증.
2. 실제 Supabase Auth/PostgREST에서 일반 계정·운영자·정지 계정·비회원 E2E, 직접 RPC 권한·기존 서비스 회귀 및 삭제/동시성 테스트 확대. 계정 삭제/legacy FK 영향, item proposal 정규화·승인, 실제 관리자 검수 이유/감사 및 제한, 요청 남용 방지 확인.
3. 작성 화면/개인 블로그/항목 검색을 승인 데모에 맞춰 연결. 자동 주제 형성 및 통합 순위 엔진은 별도 검증 작업.
4. 공개/자동검수, 실제 운영 활성화, 새 DB 반영은 검증 이후에만 결정. 개인 랭킹 저장 단계에서 검수 우선, handle 변경 제한, 최대 30개 항목 및 숨김 후 복구 미지원은 임시 구현 정책이며 제품 최종 정책은 아니다.
