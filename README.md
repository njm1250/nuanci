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

## 기술 스택

- **Next.js · React** (Vercel): 화면. 첫 화면은 서버에서 렌더링하고, 처음 온 사람은 홈 주소에서 첫 장면을 바로 받습니다.
- **three.js · React Three Fiber**: 도트 캐릭터와 세트를 그리는 무대.
- **Kotlin · Spring Boot** (AWS Lightsail, Docker Compose, Caddy): API, 장면 버전 관리와 발행, 이용 지표 집계.
- **PostgreSQL**: 장면, 이용 이벤트, 지표 기준을 담은 뷰.
- **S3 · CloudFront**: 공개한 장면과 캐릭터 음성. 장면은 정적 JSON으로 발행해 백엔드가 멈춰도 읽을 수 있습니다.
- **Gemini API**: 직접 입력한 영어가 어떻게 들리는지 판정하고 상대의 반응을 만듭니다.
- **ElevenLabs**: 캐릭터 목소리.
- **GitHub Actions**: 테스트, 타입 검사, 린트를 통과하면 배포합니다.

```mermaid
flowchart LR
  user["브라우저"] --> web["Next.js<br>Vercel"]
  user -->|"장면 · 음성"| cdn["CloudFront<br>S3"]
  web -->|"/api"| caddy["Caddy<br>Lightsail"]
  caddy --> api["Spring Boot"]
  api --> db[("PostgreSQL")]
  api -->|"장면 발행"| cdn
  api <-->|"직접 입력 판정 · 반응"| gemini["Gemini API"]
```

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
