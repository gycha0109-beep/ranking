# V2 600개 초기 콘텐츠 DB 왕복 검증 (격리)

`npm ci --prefix tests/v2/starter-db --ignore-scripts` 후 `npm test --prefix tests/v2/starter-db`.
인메모리 PostgreSQL(PGlite)에서 현재 V2 초기 콘텐츠, 항목 설명, 확인된 미디어 출처를 정규화된 테이블에 가져와 원문과 다시 비교한다. 같은 분류 내 완전히 같은 이름만 재사용하며, 표기 변형이나 작품/각색의 동일성은 추정하지 않는다. 로컬 전용 미리보기와 개발 계정·댓글·투표는 입력하지 않는다. 두 번의 반영 결과가 같고 비인가 역할이 쓰거나 읽을 수 없음을 확인한다.

이 시험의 스키마는 재현용이며 서비스 배포나 실제 DB 변경을 하지 않는다. 운영 Supabase, 실제 인증 세션 및 배포 검증을 대신하지 않는다.

## 실제 스키마와 앱의 읽기 흐름

- `npm test --prefix tests/v2/starter-db`: 개발용 카탈로그 스키마와 앱이 호출하는 검색·상세 SQL을 메모리 PostgreSQL에서 실행한다. 기본 읽기 차단, 권한 없는 변경 거절, 같은 데이터 두 번 가져오기, 시각 자료와 출처의 왕복을 확인한다.
- `RW_STARTER_CHROMIUM=/path/to/chromium npm run test:browser --prefix tests/v2/starter-db`: 메모리 DB를 루프백 HTTP로만 연결해 Chrome에서 검색 → 상세 → 사진 출처 표시와 공개 승인된 독자 랭킹 표시를 확인한다. 이 전송 어댑터는 실제 PostgREST 검증을 대신하지 않는다.
- `node tests/v2/starter-db/native-fixture.mjs`: 외부 네트워크가 없는 로컬 Docker PostgreSQL 17.11에 같은 스키마를 적용하고 600개를 가져온다. CI에서도 실행하며 컴퓨터의 다른 DB는 사용하지 않는다.

앱의 읽기 경로는 `RANKINGWIKI_V2_ENABLED=1`, `RW_V2_STARTER_PREVIEW=1`, `RW_V2_STARTER_DB_READS=1`을 모두 요구하고, DB 읽기 스위치는 기본이 꺼져 있다. 편집·참여 콘텐츠에서 시작한 개인 랭킹에만 원본 링크를 붙인다. 실제 게시 권한과 공개 검수는 기존 개인 랭킹과 같다. 공개 승인 전에는 원본 글과 개인 랭킹 어디에도 공개 링크가 생기지 않고, 비공개·미등록 링크는 목록이나 역링크에 나타나지 않는다. 원본 링크를 저장해도 통합 순위에 자동 참여하지 않는다. 댓글·좋아요·저장 및 운영 반영은 별도다.

- `node tests/v2/starter-db/post-sources.mjs`: 실제 개인 랭킹 및 카탈로그 SQL을 함께 불러와 원본 보존, 재시도, 공개 검수 전후, 제한 공개, 스위치 차단, 반환 필드를 합성 계정으로 확인한다. 실제 사용자 계정을 쓰지 않는다.

## 동일 출처를 가진 후보로 관련 글 확인

`GET /api/v2/starter/RW001/reference-related`는 기존 카탈로그의 같은 분류·같은 후보와 같은 공식 URL·발행자가 모두 일치하는 경우에만 관련성을 반환한다. 제목이나 사진 재사용만으로 항목 또는 시민 추천을 병합하지 않는다. 저장된 문서 상세 하단은 이 결과를 먼저 표시하고, 자료가 없거나 읽지 못하면 원래 관련 글을 보여 준다. 기존 읽기 스위치와 권한을 사용하며 스키마 기본값은 꺼져 있다.

`RW_STARTER_CATALOG_ONLY=1 RW_STARTER_CHROMIUM=/path/to/chromium npm run test:browser --prefix tests/v2/starter-db`는 가상 계정과 게시글을 생성하지 않고, 격리된 600개 원본의 검색·상세·출처·관련 글 순서를 두 화면 폭에서 확인한다. 연관성은 DB의 공식 URL 한 곳을 격리 시험에서 제거해 대조한다.

## 시민 참여 → 대표 순위 → 공개 집계 검증

`RW_STARTER_CITIZEN_E2E=1 RW_STARTER_CHROMIUM=/path/to/chromium npm run test:browser --prefix tests/v2/starter-db`는 루프백 브라우저와 격리 PGlite만 사용한다. 합성 작성자 세 명은 테스트 DB에서만 생성되며 카탈로그 등록 데이터에는 포함되지 않는다. 실제 SQL 권한으로 원본에서 글 작성·공개 심사, 질문 확인, 작성자 대표 선택, 제3자 원본 연결을 수행하고 실제 집계 워커의 같은 함수로 결과를 생성한다. 작성자 둘은 순위 없음, 세 명의 비교 후 공개 순위·원본 간 역링크, 대표 철회 후 기존 3인 결과 비노출을 확인한다. 확인된 원본 이외의 후보를 자동 추정하거나 운영 DB에 반영하지 않는다.
