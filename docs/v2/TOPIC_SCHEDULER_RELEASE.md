# 랭킹위키 V2 시민 통합 집계 배치

## Cloudflare 운영 전환 후 유지 정책

- 운영 자동 배포의 정본은 scripts/build-cloudflare-main.mjs이며, 시민 통합 순위 집계는 Cloudflare 운영 주소에서 항상 활성화한다. 기존 Vercel 관련 절차는 이전 작업 기록이다.
- Supabase Cron의 기존 단일 작업 rankingwiki-v2-citizen-rebuild-v1을 ops/v2/switch-topic-tick-cloudflare.sql로 원자적으로 전환한다. Cloudflare Worker에 별도 Cron을 생성하지 않는다.
- 기존 Vault 키 rankingwiki_v2_topic_tick_hmac_v1을 그대로 사용하며 동일 값을 Cloudflare Worker Secret RW_V2_TOPIC_SCHEDULE_SECRET에 보관한다. 별도 Vault 키를 생성하지 않는다. 시간 기반 HMAC 서명은 Cloudflare 운영 주소에 귀속하고, 재실행 방지·처리 한도·DB 권한을 유지한다. 실제 키는 빌드·저장소·로그에 입력하지 않는다.
- 운영에서 서명된 정상 요청과 서명 없는 요청 차단, 기존 단일 스케줄의 Cloudflare 호출 성공을 확인한 후 Vercel 관련 작업을 정리한다. 기존 랭킹 DB나 자료는 삭제하지 않는다.
- Vercel 삭제 이후 복구는 동일 Cloudflare 주소의 정상 버전을 재배포하는 방식으로 진행한다. 필요 시 이 단일 작업만 일시 중단하고 복구 후 재개하며, 삭제한 Vercel 주소로 되돌리지 않는다.
- Cloudflare 일반 배포 시 점검: node --test tests/v2-topic-tick.test.mjs 및 node scripts/verify-v2-cloudflare-topic-tick.mjs.

현재 운영 Supabase에는 기존 예약 작업이 있지만 V2 시민 집계 작업은 등록되지 않았다. Vercel에서는 기존 집계 제품을 대신할 설정이 없고, 고정 30초 실행 방식에는 상시 프로세스가 필요하다. 이 준비안은 새 상시 서버나 요금제 변경 없이 기존 Supabase Cron → 기존 Vercel 사이트의 제한된 POST → 기존 V2 집계 엔진을 연결한다. 승인 전에는 운영 작업을 만들거나 스위치를 켜지 않는다.

- 기존 CLI와 호스팅 루틴은 동일한 집계 코어와 동일한 입력 해시/스냅샷 검사를 사용한다. 순위 계산, 참여 기준, 대표 3명 미만 숨김 규칙은 변경하지 않는다.
- 5분마다 한 번, 최대 4개 주제. 주제가 몰리면 다음 주기로 넘어간다. 프로덕션 전용 스위치+정본 호스트+짧게 유효한 서명이 맞는 호출만 받는다. 같은 주기의 요청은 DB에서 한 번만 처리한다.
- Supabase Vault의 키 자체는 전송하지 않는다. 보내는 것은 요청 시각과 해당 호스트에만 쓸 수 있는 짧은 서명이다. 입력은 고정하고 임의 ID, 회원 정보, 집계 결과 원문을 요청·응답·로그에 넣지 않는다.
- 현재 운영에는 pg_cron·Vault·pgcrypto가 있으나 pg_net은 설치되지 않았다. 기존 8개 예약 작업의 일정·실행 겹침을 확인한 뒤 승인된 출시 범위에서만 pg_net 추가 여부를 결정한다. DB 예약 작업 없이 Vercel 엔드포인트만 활성화하지 않는다.

## 과거 Vercel 승인 이후 순서 (이전 작업 기록, 재실행 금지)

1. 보호된 격리 환경에서 마지막 출시 후보와 동일한 Supabase 스키마, 로컬 테스트 키로 검증. PostgreSQL 복구 때 기존 예약 작업을 실행하지 않는다.
2. 현재 백업이 복구 가능한 상태인지 확인. 원본 V2 마이그레이션 목록·선택 분석·이 스케줄러는 각각 분리한다. `ops/v2/install-topic-tick-disabled.sql`은 기본 비활성 테이블과 서버 전용 RPC만 준비하며 사용 데이터는 읽거나 바꾸지 않는다.
3. 승인된 운영 프로젝트에 pg_net이 없는 경우 이 확장만 승인 범위에서 설치. 기존 예약을 바꾸지 않는다. 고유 무작위 32바이트 키를 Vercel Production과 Supabase Vault에 각각 저장하되 로그·채팅·스케줄 SQL에는 넣지 않는다. 정본은 `https://ranking-rho-three.vercel.app`에 고정. 운영 주소를 바꾸면 SQL과 서버 정책을 같이 검토한다.
4. 운영 URL 배포가 검증된 뒤 `RW_V2_TOPIC_SCHEDULE_ENABLED=1`과 정본/키 설정을 활성화. `ops/v2/enable-topic-tick-after-approval.sql`로 명명된 V2 작업 한 개만 등록한다. 인증 실패 404, 정상 집계 200/중복 204를 확인하고, 두 주기에 걸쳐 최근 처리 시각·실패 건수·처리 대기 건수와 주제 화면을 확인한다. HTTP 503이 반복되면 꺼서 원인을 먼저 확인한다.
5. 롤백: 신규 작업 `rankingwiki-v2-citizen-rebuild-v1`만 해제하고 Vercel 해당 스위치를 끈다. 기존 순위 스냅샷과 다른 cron 작업 및 DB를 통째로 삭제하지 않는다.

참고: [Supabase Cron](https://supabase.com/docs/guides/cron), [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net), [Supabase Vault 기반 예약 호출과 큐 접근 주의](https://supabase.com/docs/guides/functions/schedule-functions), [Vercel 스케줄 한도](https://vercel.com/changelog/vercel-cron-jobs-will-migrate-to-schedules).
