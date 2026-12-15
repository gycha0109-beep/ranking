# V2 600개 초기 콘텐츠 DB 왕복 검증 (격리)

`npm ci --prefix tests/v2/starter-db --ignore-scripts` 후 `npm test --prefix tests/v2/starter-db`.
인메모리 PostgreSQL(PGlite)에서 현재 V2 초기 콘텐츠, 항목 설명, 확인된 미디어 출처를 정규화된 테이블에 가져와 원문과 다시 비교한다. 같은 분류 내 완전히 같은 이름만 재사용하며, 표기 변형이나 작품/각색의 동일성은 추정하지 않는다. 로컬 전용 미리보기와 개발 계정·댓글·투표는 입력하지 않는다. 두 번의 반영 결과가 같고 비인가 역할이 쓰거나 읽을 수 없음을 확인한다.

이 시험의 스키마는 재현용이며 서비스 배포나 실제 DB 변경을 하지 않는다. 실제 Supabase 스키마, 검색 API, 개인 랭킹·댓글 연결 및 배포 검증을 대신하지 않는다.

## 실제 스키마와 앱의 읽기 흐름

- `npm test --prefix tests/v2/starter-db`: 개발용 카탈로그 스키마와 앱이 호출하는 검색·상세 SQL을 메모리 PostgreSQL에서 실행한다. 기본 읽기 차단, 권한 없는 변경 거절, 같은 데이터 두 번 가져오기, 시각 자료와 출처의 왕복을 확인한다.
- `RW_STARTER_CHROMIUM=/path/to/chromium npm run test:browser --prefix tests/v2/starter-db`: 메모리 DB를 루프백 HTTP로만 연결해 Chrome에서 검색 → 상세 → 사진 출처 표시를 확인한다. 이 전송 어댑터는 실제 PostgREST 검증을 대신하지 않는다.
- `node tests/v2/starter-db/native-fixture.mjs`: 외부 네트워크가 없는 로컬 Docker PostgreSQL 17.11에 같은 스키마를 적용하고 600개를 가져온다. CI에서도 실행하며 컴퓨터의 다른 DB는 사용하지 않는다.

앱의 읽기 경로는 `RANKINGWIKI_V2_ENABLED=1`, `RW_V2_STARTER_PREVIEW=1`, `RW_V2_STARTER_DB_READS=1`을 모두 요구하고, DB 읽기 스위치는 기본이 꺼져 있다. 읽기만 연결한다. 댓글, 좋아요, 저장, 시민 개인 랭킹의 원본 연결 및 운영 반영은 별도다.
