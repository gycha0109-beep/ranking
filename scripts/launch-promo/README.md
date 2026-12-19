# 랭킹위키 V2: 출시 후 30일 홍보팩

**이 폴더는 게시물이 아닌 게시 대기 원고입니다.** 운영 승인 후 실제 원문 주소가 열리는지 확인하고 D+0 기준 날짜를 넣으세요. 첫 게시 전에 CTA, 프로필 링크, 채널 권한, 해당 게시판 규칙을 점검합니다. 현 카탈로그의 600편·3,704항목을 원본으로 사용하며, 미리 선정한 50편은 월간 검색량을 확보하지 못해 일상성·검색 의도·의견이 갈리는 기준·공유 용이성으로 편집 선별했습니다. 조회수·참여 수·상품 가격·우열을 지어내지 않았습니다.

## 실제 바로 쓸 파일

- `index.html`에서 30일 일정과 각 원고를 열 수 있습니다. `schedule.csv`는 엑셀용, `selected-topics.csv`는 50편의 선정 근거입니다.
- 각 주제는 6개 채널용 원고, 인스타그램 3장(1080×1350), 쇼츠·틱톡 공용 무음 영상(9:16, 12초), 선택 녹음용 원고를 포함합니다. 영상과 카드뉴스는 새로 만든 글자·도형만 사용합니다. 영상은 파일 그대로 올릴 수 있고, 음악이 필요하면 해당 플랫폼 안에서 권리가 허용된 음원을 별도로 선택하세요.
- 추적 태그는 채널·주제만 기록합니다. 새 도메인을 쓰면 아래 명령으로 URL·카드·영상의 캡션을 모두 다시 생성하세요. 재게시할 경우 프로필에는 실제 열린 주제/홈 링크를 쓰고 쇼츠·틱톡 본문 URL을 클릭 가능하다고 소개하지 마세요.

## 게시 방법

| 채널 | 배정 | 방법 |
| --- | ---: | --- |
| Threads | 16 | [공식 Threads API](https://www.postman.com/meta/threads/documentation/dht3nzz/threads-api) 연결·게시 권한을 확인하거나 [플랫폼 내 예약](https://about.fb.com/news/2024/08/new-threads-features-for-creators-and-businesses/) 사용 |
| Instagram | 8 | 크리에이터/비즈니스 계정의 [공식 캐러셀 게시 API](https://developers.facebook.com/documentation/instagram-platform/content-publishing) 또는 직접 업로드. API 사용 시 플랫폼이 읽을 수 있는 공개 미디어 주소가 필요하므로 파일을 무단 공개하지 않습니다. |
| YouTube Shorts | 8 | [공식 업로드 API](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) 또는 [YouTube Studio 예약](https://support.google.com/youtube/answer/1270709). 예약은 비공개+미래 시각, 공개 전 검토. [쇼츠 링크 정책](https://support.google.com/youtube/answer/13748639)에 맞춰 채널 프로필 링크를 안내. |
| TikTok | 8 | 미심사 Direct Post는 비공개만 지원하고 자사 계정 전용 도구는 [공식 가이드](https://developers.tiktok.com/docs/en/content-sharing-guidelines)에 맞지 않아 직접 업로드를 기본으로 사용. 프로필 웹 링크는 계정 조건을 확인. |
| 네이버 블로그 | 6 | [글쓰기 API 종료](https://developers.naver.com/notice/article/7527). 스마트에디터에 초안 붙여넣고 [예약 발행](https://help.naver.com/service/5593/contents/15428?lang=ko&osType=PC). 검색 의도 메모는 게시 전에 지우기. |
| 커뮤니티 | 4 | 실제 주제 게시판의 규정 확인, 제작자임을 밝히고 수동 작성. 광고·외부 링크가 금지면 게시하지 않음. |

어떤 계정도 연결하지 않았고 외부 게시·공개 예약·비용 결제를 실행하지 않았습니다. 포스트를 발행할 계정과 최종 일정은 별도로 승인받습니다.

## 재생성

Python 3 + Pillow, FFmpeg(libx264), 사용권이 있는 한국어 글꼴이 필요합니다. Windows 기본 예시:

```powershell
python -m pip install -r scripts/launch-promo/requirements.txt
python scripts/launch-promo/generate.py --origin https://ranking-rho-three.vercel.app --out "$HOME/Documents/RankingWiki-Promo-Output"
```

`--text-only`로 링크·원고만 만들 수 있습니다. 다른 글을 고르면 `--selection` 파일에 카탈로그 ID와 오프닝 질문을 파이프 문자로 구분해 한 줄씩 추가하세요. 50편 묶음의 채널 배분은 기본 출시 선별용이며, 별도 선별은 지정된 검색·커뮤니티 슬롯을 포함하는 경우에만 일정이 생성됩니다.
\
Check final pack: python scripts/launch-promo/verify.py <output-folder> [new-zip-path].
