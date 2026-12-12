# RankingWiki V2 — 데이터 구조 및 서비스 계약
상태: 구현 기준 설계, 실제 DDL 미적용. 제품 기준: PRODUCT_SPEC.md.
기준 DB: PostgreSQL 17 / Supabase, 기존 프로젝트를 랭킹위키 전용으로 가정. 기존 profiles.id, items.id, rankings.id는 UUID이며 기존 로그인과 항목 ID 보존. 확인된 운영 상태: rankings 18, items 61, entries 82, projections 13, categories 7, subcategories 9, recommendation shadow runs 12. pg_trgm 1.6, pg_cron 1.6.4 활성, vector 미설치. 실제 운영의 다른 접두어 테이블은 이 작업의 변경 범위 아님.
기존 rankings.category_id NOT NULL 및 카테고리 FK, saveRankingE2E 관리자 요구, 기존 RF1 categoryId 필수. 기존 레코드에 가짜 카테고리를 넣거나 NOT NULL을 풀어 모든 공개 코드가 깨지게 하지 않는다. 신규 글과 스레드에 카테고리 필드 자체를 두지 않고 기존 읽기/권한과 분리한다. 아래는 설계상 명칭이며 migration 생성 및 호환성 검증 이후 확정.

## 1. 데이터 모델
공개 식별자는 UUID + 안정적 slug, UTC 시각. 기존 객체 재사용 및 additive 변경을 기본으로 한다. 신규 테이블 이름 v2_* 사용을 제안; 앱 경로에서는 접두어 숨김. PK/FK는 명시적, 소유권과 제재는 서버에서 재검증. 원본과 파생물 별도.
| 테이블 | 주요 필드 및 불변식 |
|---|---|
| profiles (기존) | id→auth.users; 기존 display_name/avatar_url 보존. 신규 공개 handle(lowercase, unique), bio, 상태는 아래 확장 테이블에서 제공 |
| v2_author_profiles | user_id PK→profiles.id, handle unique(normalized), display preferences, bio, featured_post_id nullable, created_at, updated_at. public profile DTO에 auth 정보 없음. handle 변경시 redirect 기록 |
| items (기존) | id PK, title/slug/item_type/status/moderation 상태 유지. 표준 엔티티로 재사용, 전용 별칭/외부 ID는 추가 |
| v2_item_aliases / v2_item_external_ids | alias id, item_id, locale, normalized_label, discriminator; 외부 namespace+external_id unique. 별칭 자체 전역 유일 금지 |
| v2_item_proposals | id, proposer_id, label, type, discriminator, optional evidence, state, resolved_item_id, reviewed_by/at. 미확정 항목은 개인 글에 표시 가능하나 집계 제외 |
| v2_item_resolution_events | source_id, destination_id, merge/split/revert, reason, policy_version, actor_id, at; 원래 게시글의 항목 참조/명칭 보존. resolver version 증가 |
| v2_posts | id PK, author_id FK, slug, visibility(public/unlisted/private), moderation_state, published_version_id nullable, draft_revision, forked_from_version_id nullable, lifecycle(active/hidden/deleted), published_at, updated_at. unique(author_id,slug). author immutable |
| v2_post_drafts | post_id PK, revision, title, criteria_text, body, locale, optional structured constraints, ordered entries as validated JSON, updated_at. owner-only. 초안의 ID는 공개글에 노출하지 않음 |
| v2_post_versions | id, post_id, version_no, title, body, criteria_text, locale, market/time scope, question_contract_json, method, candidate_mode, content_hash, published_at. unique(post_id,version_no); immutable. composite FK ensures published version belongs to post |
| v2_post_entries | version_id, position, canonical_item_id nullable, proposal_id nullable, authored_label, note; unique(version_id,position), XOR canonical/proposal, canonical duplicate 금지. 트랜잭션에서 1..N 연속, N≥2 검사. 초깃값 최대 30개는 실험용이며 후속 긴 글 검증으로 조정 |
| v2_topics | id, slug unique, contract_hash, normalized contract, locale/market, status(provisional/live/merged/split/archived), content_seq, visibility_generation, current_snapshot_id nullable. contract version+hash 유일성 검증; 변경이 본질적이면 새 주제 |
| v2_topic_memberships | id, topic_id, post_id, version_id, decision(candidate/accepted/related/rejected/revoked), reasons, rule/model version, valid_from/to, actor. 한 글의 현재 버전만 활성 집계 후보, 같은 버전의 accepted topic 최대 하나. FK가 version-post 일치 강제 |
| v2_topic_links | from_topic_id,to_topic_id, relation, score, rule_version; unique pair/type, no self. related linkage에는 집계 권한 없음 |
| v2_topic_actions / v2_redirects | action, before/after IDs, reasons, actor, policy_version, at; stable slug aliases and destination, split은 선택 안내 허브. cycle 방지 |
| v2_contributions | topic_id, author_id PK 조합, post_id, version_id, state, selected_at, sequence. 현재 선택된 public accepted version 하나; post.author=author 교차 검증. 최신 호환 공개판은 이전 선택을 교체, 다른 독립 글은 명시 선택으로 변경 가능; 기준 변경/철회는 기존 기여 비활성 |
| v2_item_ballots | topic_id,item_id,actor_id unique, value ±1, state, sequence. 로그인·제재·멱등. 글 추천과 별도. 초기 집계 score에는 미반영 |
| v2_topic_snapshots | id, topic_id, input_seq, entity_resolution_version, algorithm_version, input_hash, eligible_author_count, eligible_item_count, published_at, state, stats. unique(topic_id,input_seq,entity_resolution_version,algorithm_version). 입력 version 목록은 비공개 |
| v2_snapshot_items | snapshot_id,item_id PK, display_position, tied_rank, score_exact, support, comparisons, prior_position, status(core/insufficient/disconnected). 정확한 tie, stable UUID 표시순. 공개 snapshot에서 개별 비공개 근거 노출 금지 |
| v2_discovery_features | version_id PK, contract/subject/intent keys, lexical text, model_version, input_hash, classification_state, confidence, reasons. 사용자 입력 원문과 AI 추론 구별 |
| v2_version_embeddings | version_id+model_version unique, input_hash, vector, dimensions, indexed_at. 공개 적격 version만 검색; 모델별 차원 일치, 재색인 분리 |
| v2_post_reactions / v2_topic_bookmarks / v2_post_bookmarks | actor+target unique, timestamps; 기존 제재/권한 계약을 확장. 글 반응·주제 저장·항목 선호 분리 |
| v2_post_comments | id, post_id, author_id, parent_id nullable, sanitized content, visibility/moderation state, timestamps. parent 동일 post 제약, 신고 및 수정 이력 |
| v2_follows | follower_id, followed_id PK 조합, no self; 차단과 숨김의 동작 계약 검증 |
| v2_user_notifications | recipient, event_type, typed target, source_event_id, read_at, created_at; unique recipient+event, 비공개·삭제된 target 링크 제한. 기존 notification UI와 합쳐 읽기 가능 |
| v2_outbox | event_id PK, dedupe_key unique, aggregate_id, source_seq, kind, minimal payload, state, attempts, available_at, lease_token, lease_until, last_error_code. 실패 격리, 재처리 가능 |
| v2_moderation_actions / v2_reports | typed target FK, actor, rule/reason, action, prior/new state, evidence pointer, timestamp. 공개 사유와 비공개 메모 분리 |
| v2_usage_events | 최소 집계형 이벤트, 목적 제한 및 보존기간 정책. 기존 익명·QA 구분과 개인정보 최소화 계약 재사용 |

간소화: 실제 첫 migration에는 프로필/글/버전/항목/항목 제안/초안과 필요한 권한 및 outbox만 만든다. 주제·집계·소셜·벡터는 각 기능과 함께 도입. 복수 target을 일반 polymorphic id 하나로 만들어 FK를 포기하지 않는다. 중복 테이블은 기능별 기존 RPC와 데이터 계약 비교 후 안전한 확장으로 대체 가능. 기존 운영 데이터와 FK를 보존한다.

## 2. 작성 및 상태 전이
- create draft: owner verified session, sanction 검사, idempotency key 및 요청 해시. 동일 key 다른 payload는 409. 저장은 optimistic revision, stale 409. 초안은 RLS owner only.
- publish: 초안 revision, 항목/텍스트/공개범위 검증, 작성자·권한·제재 재검사, version+entries+published pointer+outbox 원자 처리. 원본 published version 불변. 새 공개판이 검수 대기라면 기존 공개판을 유지하거나 사용자 숨김을 즉시 반영; UI 명시. publish retry는 동일 version 반환. 공개 여부와 집계 승인 분리.
- resolve item: exact external identifier → 정확한 label+discriminator → fuzzy/AI는 후보. 합치기/나누기는 감사 기록 및 영향 주제 재계산. 동일 버전에서 canonical collapse가 생기면 상위 한 번만 사용, 원본 명칭은 보존.
- classify: public eligible version에서 평가 질문, 조건, 후보 범위를 추출; 미확인 조건은 UNKNOWN. 구조화 필드와 사람의 본문을 분리; AI 결과는 schema validation. 사용자 작성 텍스트를 명령으로 실행하지 않는다.
- link: related와 aggregate membership 별도 결정, 승인 후 contribution 갱신/철회. 새 글 하나라도 잠정 주제 후보가 될 수 있고 유효 기여 작성자·비교 자료가 충분해지면 공개 집계.
- update/delete/hide/ban: visibility generation과 content_seq를 증가시키고 기여/공개 캐시/검색 대상에서 즉시 제외, snapshot 갱신 요청. 삭제 전 snapshot을 그대로 제공하지 말고 dirty 상태는 집계 갱신 안내 또는 안전한 재산출 결과만. 개인정보 제거·보존 정책에 따라 원문/포크 attribution 최소화. 과거 aggregate 공개도 위험 검증 후.

## 3. 자동 연결과 통합
관련 후보: exact structured key, 한국어 trigram/FTS, 공통 canonical item, embedding을 각각 검색 → rank fusion → 후보 최대 100(초기 측정값). 관련 검색은 넓게, 통합은 엄격하게. 예산/통화, 시장, 기간, 플랫폼, 버전, 대상 범위, 평가 목적/방법, 순위 방향, open vs closed candidate set 및 제한 조건 검사. 자유 텍스트가 모호하면 집계 보류, 관련 노출 가능.
자동 기여: 정확한 구조화 계약 일치+적격 버전, 명시적 사용자 참여 또는 새 글의 확인된 기본 참여 설정. 유사 표현은 모델이 후보 생성, hard veto 및 승인 테스트. 처음 shadow 검수, holdout 합격 뒤 고신뢰 자동 연결로 발전. 고정 카테고리·수동 개설 강제 금지. 하나의 후보가 다른 후보와 각각 비슷하다는 이유로 전체 transitive merge 하지 않음.
사용자 선택과 membership 결정 분리. 동일 평가 질문의 독립 목록이며 후보가 open이면 새로운 적격 항목을 허용한다. closed scope는 후보군 contract를 고정. 새 후보 자체를 집계 승인 사유로 쓰지 않는다. 관련/집계 사유 공개. topic split/merge preview: 영향 버전·기여 충돌·URL·새 snapshot·되돌리기 계획. 운영자 권한과 감사 필요.
RAG/LLM은 분류·관련 글 탐색·출처가 달린 설명을 지원. 통합 순위는 정량 엔진의 산출물이며 생성 모델이 순위를 창작하지 않는다. embedding 모델/공급자 선택은 한국어 품질·비용 벤치마크 뒤. 외부 서비스로 민감한 초안/사용자 식별자 전송 금지.

## 4. 집계 및 피드
Dot의 pairwise reference를 초기 후보로 채택, 데모 임시식과 다름. i,j가 같은 적격 글에 존재할 때만 W(i,j) 증가. N=W(i,j)+W(j,i). N≥2이면 M=(W(i,j)-W(j,i))/(N+4), 그 외 0. 비교 가능한 core 안에서 P(i)=Σ M/(|core|-1). 최소 3 작성자, 항목 2 작성자, 연결 쌍 2 작성자는 초기 검증 가설. 동수 분리 그룹/미연결/작은 표본은 비교자료 부족으로 표시. 미기재는 패배 아님. score exact tie는 공동순위, UUID는 표시 안정성만. 글 길이와 인기 편향/불완전 후보에 대한 대안(Borda, pairwise variant 등) 비교 후 승인. 처음에는 전체 재계산, 증분 계산은 결과 동일성 입증 후.
항목별 ±1은 화면에서 반영하되 P와 분리. 후속 0.85 P+0.15 V(V=(up-down)/(up+down+20)) 등은 실험 후보일 뿐 확정하지 않는다. 비회원 읽기 허용, 비회원 투표는 어뷰징 검증 전 집계 금지.
RF1의 행동 프로필/신선도/인기 보정/다양성/노출 증거는 재사용 후보. 현행 categoryId required 및 category/subcategory diversity를 topic/subject/author/format feature로 변경한 adapter 또는 신규 버전으로 분리, 레거시 함수를 고치기 전에 계약 테스트. 개인화 없는 related fallback, 최신순은 정확한 발행 시각, 추천순은 helpfulness와 relevance, 신선도, 작성자 다양성. 직접 좋아요 점수와 통합 점수 별도. 신규 글 일부 노출. 스레드 내 집계 참여 글과 관련 글 각각 독립 cursor.

## 5. 비동기·동시성
outbox lease는 SKIP LOCKED에 준하는 배타 획득, 만료/재시도/backoff, 중복 key. topic dirty queue는 짧게 coalesce. worker는 읽은 input_seq 및 resolver/model/algorithm version을 스냅샷에 저장, publish pointer CAS가 최신 generation 일치 시에만 성공. 실패/순서 역전은 이전 스냅샷 덮어쓰기 금지. 재현 가능한 정렬·입력 해시와 감사. outbox state와 snapshot publish 원자화 또는 재처리 가능한 경계. 실서비스 사용자 개인 데이터가 테스트 fixture에 들어가지 않도록 한다.

## 6. API 및 접근 통제
| 계약 | 의미 |
|---|---|
| GET /api/v2/items/suggest?q= | 적격 canonical 후보 및 구별 정보 |
| POST /api/v2/posts | 초안 생성, 멱등 |
| PUT /api/v2/posts/:id/draft | If-Match revision, 수정 및 복구 |
| POST /api/v2/posts/:id/publish | version, URL, visibility, classification state |
| POST /api/v2/posts/:id/fork | 접근 가능한 version 참조 및 초안 |
| GET /api/v2/discover?q=&cursor= | 공개 post/topic/item/legacy, 관련 사유 |
| GET /api/v2/topics/:id | contract, snapshot, 참여 수, 순위, 비교 부족 표시 |
| GET /api/v2/topics/:id/posts?kind=&sort=&cursor= | 참여/관련, 추천/최신 keyset |
| PUT /api/v2/topics/:id/contribution | 대표글 선택 또는 철회 |
| PUT /api/v2/topics/:id/items/:itemId/vote | ±1/null, actor one state |
| PUT /api/v2/posts/:id/reaction / bookmark | 사용자 자신의 상태 변경 |
| POST /api/v2/posts/:id/comments | 제재/권한/검수 |
| GET /api/v2/users/:handle/posts | 공개 글만, 관리 화면 분리 |
| PUT /api/v2/users/:handle/follow | 팔로우/취소 |
| POST /api/v2/reports | 신고/항목 오류/잘못된 연결 |
모든 변경 endpoint는 인증·권한·제재·소유 검증, 서버 입력 검증, 401/403/404/409/422 구분. 익명·로그인·타인·운영자·정지·삭제 상태 권한 매트릭스. public RLS 전부 활성, 원시 기여/비공개 메모/worker row 접근 제한, service role 서버 전용, 공개 DTO allowlist. RLS에 의존해도 server actions는 독립 인증/인가, SECURITY DEFINER 필요시 search_path 고정 및 권한 최소화. 기존 관리자 정책을 일반 UGC 작성자에게 확대 부여 금지.
인덱스: unique handle/slug, posts(author,published_at,id), entries(item,version), memberships(topic,decision,valid_to), contribution(topic,author), outbox(state,available_at), GIN FTS/trigram. vector 확장 설치는 테스트 DB부터; exact search baseline, HNSW는 규모/recall 검증 이후. 현재 pgvector 미설치. 서버 비밀 없는 클라이언트. 한국어 토크나이저 및 embedding 평가 필요.
SEO: 기존 /rankings와 /categories 링크 유지, 새 /topics와 /u 안정 URL, privacy/검수/검색 품질 인덱스 분리, canonical·sitemap·OG, 잠정 빈 주제 noindex. 댓글/본문 sanitize, 외부 이미지 검증. 삭제/숨김 시 검색·캐시·공유 메타 무효화.

## 7. 유지 및 이관
기존 회원·아이템·보안·공식 글 및 이력·협찬 관리 유지. 레거시 목록/페이지는 V2 데이터와 별도 authority. 단계별 읽기 어댑터로 같은 검색 화면에 보여준다. 기존 RLS·FK·RPC·스폰서 정책의 회귀 검증이 첫 관문. V1 DB/파일 백업 및 복원 검증, 운영 환경과 격리된 DB에서 migration 적용, production feature OFF 기본. 구 카테고리 제거는 UI 전환 이후 모든 FK/검색/이력/URL을 검사하고 별도 작업; 현재 삭제 없음.
근거: 기존 저장소 core schema, ranking-identity.ts, ranking-neighborhood.ts, rf1-core.ts, save-ranking.ts 및 public.ts; Dot 설계 문서와 알고리즘 분석. 공식 기술 참고: https://supabase.com/docs/guides/ai/hybrid-search , https://supabase.com/docs/guides/database/extensions/pgvector , https://nextjs.org/docs/app/guides/data-security . 실제 SDK 및 CLI 버전/확장 지원 확인은 구현 시 재실행한다.
