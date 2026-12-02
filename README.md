<div align="center">

<img src=".github/readme/banner-2026-12.webp" alt="nuanci 로고와 '내 영어, 어떻게 들릴까?' 문구, 첫 질문·상대 반응·표현 모음 화면" width="100%">

외국어를 배운다는 건, 다른 방식으로 생각해 보는 일이에요.<br>
친구, 동료, 카페 직원과 나누는 짧은 대화 장면에서 영어 한마디를 고르면,<br>그 말이 상대에게 어떻게 들렸는지 바로 보여요.

<br>

**[바로 해 보기](https://nuanci.app)**

<sub>가입 없이 바로 · 한 장면에 1분</sub>

</div>

<br>

<div align="center">
  <h3>맞게 말했는데, 왜 다르게 들릴까?</h3>
  <p>첫 영상을 올리는 친구에게 힘내라고 했을 뿐인데, 친구는 "나 우울해 보여?"라고 되물어요.<br>단어도 문법도 틀리지 않았어요. 말에는 그 문화의 생각 습관이 담겨 있어서,<br>같은 마음도 영어에서는 다른 말로 건네야 할 때가 있어요.</p>
  <img src=".github/readme/stage-demo.gif" alt="도트 무대: 'Fighting!'에 친구가 싸우자는 말로 알아듣고, 'Cheer up!'에 우울해 보이냐고 되묻고, 'You got this!'에 신나서 업로드하는 장면" width="72%">
</div>

<br>

<div align="center">
  <h3>골라 보면 알아요</h3>
  <p>고른 말에 따라 상대의 반응이 달라지고, 왜 그렇게 들렸는지는 물론 다른 말을 했을 때의 반응도 볼 수 있어요.<br>세 장면을 끝내면 내 영어가 어떻게 들리는 편인지 나오고, 만난 표현은 상황별로 모여요.</p>
  <img src=".github/readme/play.gif" alt="장면 플레이: 'Fighting!'을 고른 뒤 'Cheer up!', 'You got this!'를 차례로 눌러 반응과 해설을 비교하는 화면" width="27%">
  <img src=".github/readme/run-result.webp" alt="영어 말투 보고서: '콩글리시가 섞여 엉뚱하게 들리는 편이에요', 6번 중 3번 의도대로 들림" width="27%">
  <img src=".github/readme/expressions.webp" alt="표현 모음: 모은 표현 비율, 상황별 탭, 처음 고른 말과 자연스러운 표현을 나란히 둔 카드" width="27%">
</div>

<details>
<summary><b>화면 더 보기</b> (홈, 전체 장면, 아지트)</summary>
<br>
<div align="center">
  <img src=".github/readme/home.webp" alt="홈: 이어서 할 장면 하나와 크리스마스 특집" width="27%">
  <img src=".github/readme/scenes.webp" alt="전체 장면: 다음 장면 카드, 상황별 탭, 특집 모음" width="27%">
  <img src=".github/readme/room.webp" alt="아지트: 장면을 하며 얻은 물건으로 꾸미는 픽셀 방" width="27%">
</div>
</details>

<br>

<p align="center"><sub>2026.10.23 공개 · 1인 개발·운영 (기획, 서버, 웹, 콘텐츠 제작)</sub></p>

<br>

## 아키텍처

```mermaid
flowchart LR
  user["브라우저"] -->|"첫 화면 · API"| web["Next.js<br>Vercel"]
  user -->|"장면 JSON · 음성<br>(읽기 경로)"| cdn["CloudFront<br>S3"]
  web -->|"/api 프록시"| caddy["Caddy<br>Lightsail"]
  caddy --> api["Spring Boot"]
  api --> db[("PostgreSQL")]
  api -->|"발행 작업(Outbox)<br>→ 조건부 쓰기"| cdn
  api <-->|"자유 입력:<br>분류 ∥ 반응 생성"| gemini["Gemini API"]
  gha["GitHub Actions"] -.->|"테스트·타입·린트 통과 후 배포"| web
  gha -.-> api
```

| | |
|---|---|
| **Backend** | Kotlin, Spring Boot 4, Spring Data JPA, Flyway, Testcontainers |
| **Database** | PostgreSQL 17 |
| **Frontend** | Next.js 16, React 19, TypeScript, Tailwind CSS v4, three.js(React Three Fiber, 도트 무대 렌더링) |
| **AI · 음성** | Gemini API(자유 입력 판정과 반응), ElevenLabs(캐릭터 목소리) |
| **Infra** | Vercel, AWS Lightsail, S3 · CloudFront, Docker Compose, Caddy, GitHub Actions |

## 주요 설계

- **첫 화면:** 처음 온 사람은 홈 주소에서 소개 페이지 대신 첫 장면을 바로 받습니다. 재방문자와 검색 엔진 봇에는 원래 홈을 보여 줍니다. 첫 화면은 서버에서 렌더링하고, 빌드할 때 첫 화면 HTML에 질문이 들어 있는지 검사합니다. → [`proxy.ts`](frontend/src/proxy.ts), [`check-first-html.mjs`](frontend/scripts/check-first-html.mjs)
- **장면 읽기 경로:** 공개한 장면은 해시 기반 불변 URL의 정적 JSON으로 S3·CloudFront에 발행해, 백엔드가 멈춰도 장면을 읽을 수 있습니다. 발행 작업은 장면 저장과 같은 트랜잭션에 기록하고(Outbox), 최신 버전 포인터는 S3 조건부 쓰기로 갱신해 늦게 끝난 발행이 새 버전을 덮어쓰지 않게 합니다. → [`ContentPublisher.kt`](backend/src/main/kotlin/com/nuanci/scene/ContentPublisher.kt), [`ContentStore.kt`](backend/src/main/kotlin/com/nuanci/scene/ContentStore.kt)
- **직접 입력한 영어:** 기존 보기와 같은 표현인지 분류하는 호출과 상대의 반응을 생성하는 호출을 병렬로 실행하고, 전체 대기가 15초를 넘으면 다시 말해 보도록 안내합니다. → [`FreeLineFlow.kt`](backend/src/main/kotlin/com/nuanci/ai/freeline/FreeLineFlow.kt)
- **지표:** 실제 브라우저가 보낼 수 없는 요청 헤더 조합을 봇으로 판정해 이용 지표에서 뺍니다. 집계 기준(봇·내부 방문 제외, 사람 수와 횟수)은 `metrics` 스키마의 DB 뷰 한곳에 두고, 조회 전용 역할에는 뷰 읽기 권한만 부여합니다. → [`ClientKind.kt`](backend/src/main/kotlin/com/nuanci/event/ClientKind.kt), [`R__metrics_views.sql`](backend/src/main/resources/db/migration/R__metrics_views.sql)

## 로컬에서 실행

Docker, JDK 21, Node 22가 필요합니다.

```bash
cp frontend/.env.example frontend/.env.local
(cd frontend && npm ci)
scripts/dev.sh up      # PostgreSQL(compose.yaml), Spring Boot :8080, Next.js :3000
scripts/dev.sh seed    # 예시 장면 8개를 초안으로 올림. /admin(기본 admin / admin)에서 공개
```

## 개발 규칙

- **작업 흐름:** 작업 하나를 워크트리 하나, PR 하나, 스쿼시 커밋 하나로 묶습니다. → [`flow.sh`](scripts/flow.sh)
- **검사:** 코딩 에이전트와 함께 작업하므로, 리뷰에서 같은 지적이 반복되면 문서에 적는 대신 린트 규칙으로 옮기고 오류 메시지에 대신 쓸 방법을 적습니다. 디자인 토큰 밖의 색과 글자 크기, 관리자 코드의 사용자 번들 유입도 린트에서 막습니다. → [`eslint.config.mjs`](frontend/eslint.config.mjs)
- **테스트:** API는 Testcontainers로 띄운 PostgreSQL에서 통합 테스트합니다. → [`backend/src/test`](backend/src/test)
- **배포:** 백엔드 테스트, 타입 검사, 린트를 통과하면 main에서 운영으로 배포하고, 헬스 체크로 기동을 확인합니다. AWS 권한은 OIDC 역할로 받습니다. → [`ci-cd.yml`](.github/workflows/ci-cd.yml)

<details>
<summary><b>프로젝트 구조</b></summary>

<br>

```text
.
├── frontend/
│   ├── src/app/                 # Next.js 라우트
│   ├── src/features/            # 기능별 코드 (scene, stage, landing, collection, learn, account, admin ...)
│   ├── src/proxy.ts             # 첫 방문자 라우팅, 관리자 화면 보호
│   ├── scripts/check-first-html.mjs   # 첫 화면 SSR 검사
│   └── eslint.config.mjs        # 커스텀 린트 규칙
├── backend/src/
│   ├── main/kotlin/com/nuanci/  # scene, ai, event, metrics, account, reward, review, admin ...
│   ├── main/resources/db/migration/   # Flyway 마이그레이션, 지표 뷰
│   └── test/                    # Testcontainers 통합 테스트
├── scripts/                     # 작업 흐름, 배포, 장면 업로드, 음성 생성, 응답 시간 측정
├── .github/workflows/           # CI/CD
├── compose.yaml                 # 로컬 PostgreSQL
└── compose.prod.yaml            # 운영 서버 구성 (PostgreSQL, Spring Boot, Caddy)
```

</details>
