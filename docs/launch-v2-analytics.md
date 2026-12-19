# RankingWiki V2 launch analytics — optional, default off

## Decision and scope

Use the existing first-party Supabase backend rather than adding an external script, tracker, paid service or cookie vendor. MEASURE-1 and the legacy counters remain untouched; their routes and organic/QA history are not copied into the V2 launch cohort. That baseline sees legacy ranking/item paths and search, not the V2 funnel. No search query text is collected by this V2 layer.

The runtime is off unless V2 is enabled, the Vercel environment is Production, the dedicated switch and private signing key are configured, and the request is made from the exact canonical HTTPS origin. Visual previews always stay off. The database migration is additive and the switch does not enable itself. Do not modify production, install migrations, or enable collection without the release approval.

## What gets measured

| Metric | Event / formula |
| --- | --- |
| Visitors & channels | Unique consented browsers with a visit in the selected UTC window. Source is a bounded channel: direct, Google, Naver, Bing, Threads, Instagram, YouTube, TikTok, community or other referral. Recognized launch UTM source overrides the referrer's channel. Multi-touch channel counts need not sum to visitors. |
| Popular editorial content | Count of browsers and date-deduplicated reads after successful DB-backed editorial detail render, by published RW001–RW600 ID. Same browser, article and UTC day count once. |
| Member signup conversion | Unique browsers with a successful signup request / visitors; confirmed rates separately show an immediate signup session or same-consented-browser login after email confirmation within seven days. Existing-user obfuscated registration responses with no identities are excluded. A cross-browser or later confirmation is intentionally unlinked. |
| Ranking creation rate | Unique browsers with the first saved personal ranking draft (including a successful fork) / visitors. |
| Publish-intent rate | Unique browsers with an accepted non-private submission / visitors. Not the number approved by a moderator. |
| Share rate | Unique browsers with successful link copy / visitors. No claim about posts to third-party platforms. |
| Return rate | Browsers visiting on two or more different UTC dates / browsers seen in the selected period. Cookie rotation, blocked cookies, withdrawal, or another device prevent recognition. |
| Civic participation rate | Unique browsers with successful creation of the representative contribution / visitors. Not a vote, algorithm outcome, or count of accepted participants. |

Signup events come from successful Supabase auth operations, not a form click. Front-end action events occur only after the original action succeeds; telemetry failures do not undo product operations. The report is observational and not suitable for payment, moderation, or fraud decisions. Known QA users & the established read-only Playwright marker are excluded; anonymous browser automation without that marker cannot be distinguished reliably. Don't use preview/internal accounts for launch measurement.

Report: existing admin login plus audit capability, at `/admin/measure/v2`. Default 30 days, optional 7 days. The report exposes aggregates, not browser tokens or account IDs. Early small samples should not drive conclusions.

## Privacy text to cover before enabling (Korean review draft)

- 목적: 랭킹위키 V2의 유입·콘텐츠 이용·회원가입 및 랭킹 참여 기능을 개선하기 위한 선택적 이용 분석입니다.
- 수집: 동의 여부, 브라우저별 무작위 식별값(서버에는 별도의 일방향 검증값), 기록일, 유입 채널 분류, 조회한 공개 콘텐츠의 RW 번호, 가입 요청·확인·랭킹 작성·발행 요청·링크 복사·대표 랭킹 참여 여부입니다. 전체 주소, 검색어, 이메일, 회원 이름, 글·댓글 본문, IP 주소, 기기 지문은 **이 분석 기능에서** 저장하지 않습니다. 호스팅 보안/접속 로그와 기존 MEASURE-1은 별도 항목입니다.
- 자동 수집 장치: 거부 여부를 기억하는 비식별 설정 쿠키와, 동의 후에만 발급하는 30일짜리 분석 식별 쿠키입니다. 같은 브라우저에서 인증된 가입을 연결하기 위한 일회성 검증 쿠키는 최장 7일입니다. 광고·외부 분석 태그나 기기 간 식별은 사용하지 않습니다.
- 거부 및 철회: **허용하지 않음** 또는 **이용 분석 설정 → 동의 철회**를 누르면 분석 없이 서비스를 계속 이용할 수 있습니다. 철회 시 새 수집을 중단하고 현재 식별값의 이용 기록을 삭제 요청합니다. 철회와 동시에 들어온 요청을 막기 위한 최소 검증값은 측정에 사용하지 않습니다. 동의를 다시 하면 새로 식별값을 발급합니다. 브라우저에서 쿠키 삭제·차단도 가능합니다.
- 기간: 이용 분석 기록은 최대 30일이며 매시간 정리합니다. 운영 백업의 파기 일정과 복구 때 철회 기록 재적용 절차는 실제 Supabase 운영 설정에 맞춰 별도 고지 및 확인합니다.
- 처리방침에는 실제 운영자의 처리자 정보, 연락처, 호스팅/위탁/국외처리 여부와 보유기간, 문의·철회 방법을 확정하여 반영하세요. 이 초안은 법률 판단이 아닙니다.

참고: [개인정보보호위원회 2026 개인정보 처리방침 작성지침](https://www.privacy.go.kr/front/bbs/bbsView.do?bbsNo=BBSMSTR_000000000049&bbscttNo=20885), [개인정보 보호법 제30조](https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1006185717).

## After explicit release approval only

1. Apply the additive migration in isolation first; confirm existing `pg_cron`, data grants and `ranking-v2-launch-analytics-purge` runs; take a recoverable DB snapshot following the release runbook. The schema is name-separated; no changes to existing MEASURE-1. Verify the production maintenance execution actor can run the private cron function after approved migration.
2. Set **Production only**: `RW_V2_ANALYTICS_ENABLED=1`, `RW_V2_ANALYTICS_ORIGIN=<canonical https://origin without slash>` and `RW_V2_ANALYTICS_SECRET=<32 random bytes as 64 lowercase hex, server-only>`. Do not reuse Supabase/V1 keys. Preserve existing Supabase server/RPC access. Leave the switch off until the actual privacy notice and retention are confirmed.
3. Before collection is enabled verify a local synthetic consent/no-consent smoke; after production approval use disposable QA accounts and the existing `x-rankingwiki-production-e2e: readonly-v1` marker for acceptance checks. For a launch data sample, use the authorized measurement cohort. Verify no POST or identifier before consent, refusal is remembered, consented article/action rows are counted only once per relevant day, disabling the feature prevents all new writes, and withdrawal stops new writes as well as clearing its cookie. Test a second day with an isolated fixture, not fake traffic.
4. In a production read-only check, an owner/admin is the only authorized report reader. Investigate sustained 503 responses or cron failures; do not infer zero users from a broken or disabled data source.
5. Roll back collection by unsetting `RW_V2_ANALYTICS_ENABLED`. Keep the independent schema and the retention job active to age out existing data. Do not drop event history or restore customer records automatically.

Tests: `node --test tests/v2-launch-analytics.test.mjs`; isolated SQL fixture `tests/v2-launch-analytics-isolated.sql` (after the new migration on a disposable database).