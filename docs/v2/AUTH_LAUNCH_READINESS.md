# RankingWiki V2 인증 출시 검증

## 확인한 동작

출시 준비 커밋 `0559425a158c9ecc56596249d9f11390c6a82fc9`의 프로덕션 빌드를 Chrome에서 실행했다. 실 PostgreSQL(격리 마이그레이션), PostgREST, Supabase GoTrue, Mailpit SMTP를 연결했고 모든 외부 노출 포트는 127.0.0.1로 제한했다. 운영 프로젝트에 계정·데이터·설정을 만들거나 바꾸지 않았다.

- 실제 가입 폼 → 인증 전 비밀번호 로그인 차단 및 V2 회원 API 401.
- 로컬 SMTP에서 가입 확인메일을 받고 해당 메일의 유효한 링크를 브라우저로 열어 확인.
- 이메일 확인 후 비밀번호 로그인 → 회원 페이지 진입 및 V2 회원 API 200.
- 웹 로그아웃 → 회원 API 401 → 동일한 로그인으로 다시 200.

하네스: `node scripts/verify-v2-real-auth-mailpit-local.mjs`. 지정된 Docker fixture 컨테이너/볼륨의 이름과 로컬 바인딩을 검증한 다음에만 실행한다. 검증용 SMTP·DB와 현재 작업 PC의 테스트 도구가 전제이며 원격 호스팅 검증은 아니다. 원격 프로젝트 또는 운영 SMTP에 이 스크립트를 연결하지 않는다.

## 운영에서 아직 확인할 것

- 운영 Supabase 공개 Auth 설정은 이메일 및 가입 허용, 이메일 확인 필요(자동 확인 꺼짐), Google·Kakao OAuth 꺼짐이었다. 이 공개 응답에는 커스텀 SMTP, Send Email 훅, Site URL, 리디렉션 허용 목록이 나오지 않는다. 해당 네 가지의 구성은 미확인 상태다.
- [Supabase 공식 Auth SMTP 안내](https://supabase.com/docs/guides/auth/auth-smtp): 기본 발송 서비스는 프로젝트 팀 외부 이메일 발송을 허용하지 않는다. 출시 전 커스텀 SMTP 또는 실제 메일을 보내는 Send Email 훅, 발신 도메인, 사용자 확인 링크의 운영 주소를 확인한다. 인증 메일에 실제 외부 일반 주소 한 건으로 전송·수신·링크 사용을 확인하기 전에는 일반 회원 인증을 사용 가능하다고 보고하지 않는다.
- 현재 Vercel Ranking 프로젝트는 V2 Preview 배포/커스텀 환경이 없고, 운영 Supabase의 DB 브랜치도 없다. 연결 조직의 [Supabase Free](https://supabase.com/docs/guides/platform/billing-on-supabase) 2개 슬롯이 모두 활성 프로젝트로 차 있고, 다른 프로젝트에는 Ranking V1/V2 스키마가 없다. 이미 쓰는 프로젝트를 임의로 중지하거나 재사용하지 않는다.
- 비용 없는 보호된 원격 검증이 필요하면 소유자가 사용 가능하다고 확인한 별도 Supabase 프로젝트가 먼저 필요하다. [Vercel Preview](https://vercel.com/docs/deployments/environments)의 테스트 전용 브랜치에만 해당 URL/공개 키·격리 플래그를 적용하고, Vercel Authentication/비색인을 유지한다. 운영 URL/키·인증 DB를 연결하지 않는다.
- 분리된 호스트를 마련하지 않는 경우 이 로컬 검증을 유지하고, 운영 배포 승인 및 별도 외부 메일 검증 승인을 받은 후 통제된 첫 가입 확인을 실행한다.

## 추가 읽기 전용 운영 확인 (2026-12-20 KST)

- Supabase CLI의 공식 config diff를 별도 로컬 비교 설정으로 실행했다. 운영 Site URL은 기존 랭킹위키의 확정 HTTPS 주소와 일치한다. 커스텀 SMTP는 비활성 상태이고 서버 호스트가 비어 있으며, Send Email hook도 비활성이다. 원격 값을 내려받거나 Auth 설정을 바꾸지 않았다. 메일 비밀번호나 다른 인증 공급자의 키는 조회 결과에 출력하지 않았다.
- 운영 이메일 인증은 필수다. [Supabase 기본 메일 정책](https://supabase.com/docs/guides/auth/auth-smtp)에 따르면 일반 외부 주소에는 기본 SMTP로 인증 메일을 보낼 수 없다. 운영용 발신 경로를 연결하고 실제 외부 주소에서 가입·수신·링크·로그인·로그아웃을 확인하기 전에는 일반 회원 가입을 공개하지 않는다. 이메일 확인을 끄거나 임의로 가입자를 확인 처리하는 것으로 대신하지 않는다.
- 운영 Auth가 기존 서비스와 공유되는 점을 고려해, 이미 있는 발신 서비스 및 주소를 우선 사용한다. 인증메일 발신자 변경의 공유 범위와 기존 리디렉션을 확인한 후에만 별도 승인으로 적용한다. 공개 V2 배포 승인은 그 다음이다.
