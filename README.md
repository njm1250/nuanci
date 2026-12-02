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

## 개요

- 2026.10.23 공개, 1인 개발·운영 (기획, 서버, 웹, 콘텐츠 제작)
- 사용자가 고른 말과 머문 시간을 이벤트로 남기고, 그 데이터로 이탈 구간을 찾아 화면과 흐름을 고칩니다.
- 이 저장소에는 서비스 코드와 검사·배포 설정을 공개합니다. 장면 대사, 캐릭터 목소리 설정, 프롬프트, 평가 데이터는 콘텐츠 자산이므로 비공개 저장소에 두고, 에이전트 작업 지침과 결정 기록은 로컬에서 관리합니다.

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

## 판단과 코드 위치

운영 데이터에서 찾은 문제와 이에 대한 판단, 그리고 이를 반영한 코드입니다.

| 문제 | 판단 | 코드 |
|---|---|---|
| 첫 방문자 대부분이 질문 화면에 들어오기 전 소개 페이지에서 이탈함 | 홈 주소로 온 첫 방문자에게는 서버에서 첫 질문 화면으로 응답하고, 재방문자와 검색 엔진 봇 요청에는 기존 화면을 유지함. 빌드 단계에서 첫 화면 HTML에 질문이 서버 렌더링되었는지 검사해 SSR이 누락된 채 다시 배포되는 일을 막음 | [`proxy.ts`](frontend/src/proxy.ts), [`check-first-html.mjs`](frontend/scripts/check-first-html.mjs) |
| Next.js 서버 캐시를 전체 단위로만 무효화할 수 있어 장면 하나를 고쳐도 백엔드에 155회 재요청하고, 백엔드 장애 시 장면 조회까지 중단됨 | 공개 장면을 정적 JSON으로 만들어 해시 기반 불변 URL로 S3·CloudFront에 발행해, 수정 1건당 재요청을 3회로 줄이고 백엔드가 멈춰도 조회를 유지함. 발행 작업은 장면 저장과 같은 트랜잭션에 기록하고(Outbox), 최신 버전 포인터는 S3 조건부 쓰기로 갱신해 늦게 끝난 발행 작업이 새 버전을 덮어쓰는 일을 막음 | [`ContentPublisher.kt`](backend/src/main/kotlin/com/nuanci/scene/ContentPublisher.kt), [`ContentStore.kt`](backend/src/main/kotlin/com/nuanci/scene/ContentStore.kt) |
| 직접 입력한 영어에 상대가 반응하기까지 중앙값 5.4초가 걸림 | 기존 보기와 같은 표현인지 분류하는 호출과 반응 생성 호출을 병렬로 시작해 응답 시간을 중앙값 4.1초로 줄임(운영, 같은 입력 121건). 전체 대기 시간이 15초를 넘으면 대기를 중단하고 다시 말해 보도록 안내함 | [`FreeLineFlow.kt`](backend/src/main/kotlin/com/nuanci/ai/freeline/FreeLineFlow.kt), [`eval-free-line.py`](scripts/eval-free-line.py) |
| 봇 방문이 첫 방문 이탈에 섞여 지표가 부풀려짐 | 상호작용 없는 방문을 일괄 제외하면 실제 사용자의 이탈까지 집계에서 빠지므로, 실제 브라우저가 보낼 수 없는 요청 헤더 조합만 봇으로 판정함 | [`ClientKind.kt`](backend/src/main/kotlin/com/nuanci/event/ClientKind.kt) |
| AI로 지표 SQL을 작성할 때마다 봇 제외 여부와 집계 단위가 달라짐 | 집계 기준을 DB 뷰 한곳에 정의하고, 조회 전용 역할에는 뷰 읽기 권한만 부여함 | [`R__metrics_views.sql`](backend/src/main/resources/db/migration/R__metrics_views.sql) |

## AI 코딩 에이전트와 일하는 방식

코드는 주로 Claude Code가 작성하지만, 무엇을 만들지 정하고 결과가 맞는지는 직접 판단합니다. 자연어 규칙은 컨텍스트가 길어지면 누락되지만 검사는 매번 강제되므로, 같은 교정이 반복되면 문서를 늘리지 않고 해당 규칙을 검사로 옮깁니다.

- **반복된 지적을 린트 규칙으로:** 커스텀 ESLint 규칙으로 다섯 가지를 막습니다. 지연 시간 0의 `setTimeout`으로 순서 문제를 덮는 임시방편, 훅 의존성 검사를 끄는 주석, 반투명 구분선, 주 버튼 색 남용, CSS 그리드 넘침입니다. 관리자 코드가 사용자 번들에 섞이지 않도록 import도 제한합니다. 오류 메시지에 대체 방법을 적어 에이전트가 검사를 끄지 않고 원인을 고치도록 유도합니다. → [`eslint.config.mjs`](frontend/eslint.config.mjs)
- **통합 테스트:** API는 Testcontainers로 띄운 PostgreSQL에서 테스트합니다. → [`backend/src/test`](backend/src/test)
- **배포 관문:** 백엔드 테스트, 타입 검사, 린트를 통과해야 운영에 배포하고, 배포 뒤 헬스 체크로 기동을 확인합니다. AWS 권한은 장기 키 대신 OIDC 역할로 받습니다. → [`ci-cd.yml`](.github/workflows/ci-cd.yml)
- **작업 단위:** 작업 하나를 워크트리 하나, PR 하나, 스쿼시 커밋 하나로 묶어 커밋 기록만으로 무엇을 왜 바꿨는지 파악할 수 있도록 합니다. → [`flow.sh`](scripts/flow.sh)
- **생성과 검수 분리:** 모델은 자기 결과에 편향되거나 다른 모델의 의견에 쉽게 동조하므로, 여러 회사의 모델에서 독립적으로 받은 답을 익명으로 교차 검토합니다. 최종 결정은 다수결이 아니라 근거와 사용자 데이터로 내립니다.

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
