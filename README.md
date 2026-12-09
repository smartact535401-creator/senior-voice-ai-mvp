# 말벗 배움터 🎙️

**말로 배우는 시니어 AI·디지털 교실** — 노인·시니어의 AI 디지털 리터러시 교육을 위한 말하기 중심 웹앱(MVP)입니다.

- 말로 물어보면 **3~4단계로 아주 쉽게** 알려 줍니다.
- 답변을 **소리로 다시 읽어 드립니다**(한국어 TTS, 또박또박한 속도).
- 스마트폰·카카오톡·기차표·병원·보이스피싱 예방까지 **6대 실습 코스**를 단추 한 번으로 시작합니다.
- "오늘 날씨 알려줘"라고 물으면 **실시간 오늘 날씨**(기온·최저/최고·강수확률·하늘 상태)를 바로 읽어 드립니다 (Open-Meteo, API 키 불필요).
- 답변 아래에 **선명한 파란색 바로가기 버튼**(날씨·레츠코레일·네이버 지도·카카오톡 도움말·경찰청 사이버수사국·정부24)이 함께 나옵니다.
- AI 열쇠(API 키)가 없어도 **내장 데모 답변 20여 개**로 시연이 끊기지 않습니다.

> 광명디지털 평생교육원(가칭) 창업수업 시연용 MVP · 2026-12-09 · v1.1.0 (실시간 날씨·파란 바로가기 버튼 추가)

## 미리보기

| 데스크톱 | 모바일 |
| --- | --- |
| ![데스크톱 화면](docs/preview-desktop.jpg) | ![모바일 화면](docs/preview-mobile.jpg) |

---

## 1. 화면 구성

| 영역 | 내용 |
| --- | --- |
| 상단 헤더 | 로고(광명디지털 평생교육원), 서비스명, 연결 상태 배지(`AI 실시간 연결` / `시연 모드`) |
| 접근성 바 | 글자 크기 3단계(`보통`·`크게`·`아주 크게`), 자동 읽어주기 켜기/끄기 |
| 말로 물어보기 | 큼직한 마이크 단추(누르면 파동 애니메이션 + 실시간 인식 문장 표시) |
| 오늘 배울 것 | 6대 실습 코스 원클릭 시연 단추 |
| 선생님과의 대화 | 답변 카드(번호 목록 + 💡 팁), 답변마다 `🔊 다시 듣기`, 상황에 맞는 **파란색 바로가기 버튼** |
| 하단 입력창 | 마이크를 쓸 수 없는 환경(발표장 노트북 등)을 위한 글자 입력 |

## 2. 6대 실습 코스

1. 📱 **스마트폰 기초** — "글자 크기 크게 바꾸는 법 알려줘"
2. 💬 **카카오톡** — "가족에게 사진 보내는 법 알려줘"
3. 🚆 **기차표·길찾기** — "KTX 기차표 예매 순서 쉽게 말해줘"
4. 🏥 **병원·복지** — "동네 병원 예약이나 복지관 신청 어떻게 해?"
5. 🚨 **보이스피싱 예방** — "모르는 번호로 링크 문자가 오면 어떻게 해?"
6. 🤖 **AI 말벗 연습** — "오늘 저녁 간단한 반찬 추천해 줘"

각 단추를 누르면 사용자가 직접 말한 것처럼 대화창에 들어가고, 선생님이 3~4단계 설명으로 답하며 소리로 읽어 줍니다.

## 3. 폴더 구조

```
senior-voice-ai-mvp/
├── index.html          # 화면 (순수 HTML)
├── styles.css          # 시니어 친화 스타일 (18px 기본, 고대비, 48px+ 터치 영역)
├── app.js              # 음성 인식·음성 출력·데모 엔진·API 호출
├── api/
│   └── chat.js         # Vercel Serverless Function (Gemini 호출 + 실시간 날씨 + 바로가기 버튼, 키 없으면 시연 모드)
├── assets/
│   └── logo.png        # 광명디지털 평생교육원 로고
├── docs/               # 미리보기 화면 이미지
├── test/
│   └── chat.test.mjs   # API 핸들러 테스트 (Node.js만으로 실행)
├── vercel.json         # 함수 시간 제한·보안 헤더
├── package.json
├── .env.example        # GEMINI_API_KEY 예시
├── .gitignore
└── README.md
```

빌드 도구가 없습니다. **정적 파일 3개 + 서버리스 함수 1개**뿐이라 Vercel에 그대로 올리면 됩니다.

## 4. 동작 방식

```
[브라우저]
  마이크(SpeechRecognition, ko-KR) 또는 글자 입력
        ↓ POST /api/chat { message, history }
[Vercel Serverless: api/chat.js]
  날씨를 묻는 말이면 → Open-Meteo 에서 오늘 실제 날씨 조회(실패 시 null)
  GEMINI_API_KEY 있음 → Gemini 3.5 Flash-Lite 호출(실시간 날씨를 참고 자료로 함께 전달)
                     → { mode:"live", reply, actions:[{label,url}] }
  키 없음 / 호출 실패 → { mode:"demo", reason, actions }  (200으로 우아하게 응답)
        ↓
[브라우저]
  live  → 답변 카드 렌더링 + 파란색 바로가기 버튼 + 자동 읽어주기
  demo  → app.js 내장 데모 엔진(키워드 매칭 20여 주제)으로 즉시 답변
```

### 실시간 날씨 (`api/chat.js`)

- 질문에 날씨 관련 말(날씨, 기온, 비, 눈, 춥다, 덥다, 미세먼지, 우산 등)이 있으면 **Open-Meteo**(`https://api.open-meteo.com/v1/forecast`, API 키 불필요)를 호출합니다.
- 도시 이름이 있으면 그 도시 좌표로(서울·광명·춘천·부산·인천·대구·대전·광주 등 40여 곳, 하안동·소하동·철산동→광명, 남춘천·퇴계동→춘천), 없으면 **광명 기준**으로 조회하고 어느 지역 기준인지 답변 첫 줄에 밝힙니다.
- 받아 온 현재 기온·체감·오늘 최저/최고·강수확률·하늘 상태·습도를 Gemini 참고 자료로 넘겨, 어르신 눈높이(제목 + 1~3단계 + 💡팁)로 바로 읽어 줍니다. 10분 캐시를 둬서 같은 동네를 여러 번 물어도 부담이 없습니다.
- 날씨 API 가 실패하면 날씨 자료 없이 원래 안내(네이버 날씨에서 확인하는 방법)로 안전하게 넘어갑니다.

### 파란색 바로가기 버튼

| 질문 주제 | 버튼 |
| --- | --- |
| 날씨 | 🌤️ 네이버 날씨 바로 보기 (`https://weather.naver.com/`) |
| 기차·ITX·코레일 | 🚆 레츠코레일 바로가기 (`https://www.letskorail.com/`) |
| 병원·약국·지도·길찾기 | 🗺️ 네이버 지도 열기 (`https://map.naver.com/`) |
| 카카오톡·사진 보내기 | 💬 카카오톡 도움말 (`https://cs.kakao.com/helps?service=8`) |
| 보이스피싱·스미싱·사기 | 🛡️ 경찰청 사이버수사국 안내 (`https://ecrm.police.go.kr/`) |
| 정부·민원·복지 | 🏛️ 정부24 바로가기 (`https://www.gov.kr/`) |

- 응답 JSON 의 `actions: [{ label, url }]` 로 내려가고, 화면은 말풍선 안에 `.action-link-btn`(배경 `#1D4ED8`, 흰 글자, 최소 높이 48px, 새 창 `rel="noopener noreferrer"`)으로 그립니다. 질문당 최대 3개, 보이스피싱이 걸리면 신고 안내가 맨 앞입니다.
- `bubbleText()` 가 이 버튼 글자를 빼고 읽으므로 TTS 낭독에 섞이지 않습니다.

- `GET /api/chat` 은 `{ ok, mode, model, version, features }` 만 돌려줍니다(키 노출 없음). 화면의 상태 배지가 이 값을 씁니다.
- API 키는 **서버 환경변수에만** 있고 브라우저로 내려가지 않습니다.

## 5. 로컬에서 보기

### (1) 화면만 볼 때 — 서버 없이

`index.html` 을 브라우저로 열면 됩니다. 이때는 `/api/chat` 이 없으므로 **자동으로 시연 모드**로 동작합니다(데모 답변 20여 개).

### (2) API까지 함께 볼 때

```bash
npm i -g vercel      # 최초 1회
cp .env.example .env.local
# .env.local 에 GEMINI_API_KEY=... 입력 (없으면 시연 모드로 동작)
vercel dev           # http://localhost:3000
```

### (3) 테스트

```bash
npm test
# 또는
node test/chat.test.mjs
```

`test/chat.test.mjs` 는 외부 라이브러리 없이 Node.js만으로 23개 항목을 확인합니다. 상태 확인, 입력 검증, 날씨 질문 판별·도시 찾기·날씨 코드 변환, 바로가기 버튼 선택, Open-Meteo 응답 정리, 그리고 가짜 네트워크로 "날씨 질문 → Open-Meteo 호출 → Gemini 에 실시간 날씨 자료 전달"과 "날씨 API 실패 시 안전 폴백"까지 검사합니다.

## 6. Vercel 배포 (이미 배포됨 — `https://senior-voice-ai-mvp.vercel.app`)

### 1단계 — GitHub에 올리기

```bash
git init
git add .
git commit -m "말벗 배움터 MVP: 시니어 말하기 AI 리터러시 웹앱"
gh repo create senior-voice-ai-mvp --public --source=. --remote=origin --push
```

또는 GitHub 웹에서 새 저장소를 만들고:

```bash
git remote add origin https://github.com/<계정>/senior-voice-ai-mvp.git
git branch -M main
git push -u origin main
```

### 2단계 — Vercel에서 가져오기 + `GEMINI_API_KEY` 등록

1. <https://vercel.com/new> → **Import Git Repository** → 위 저장소 선택
2. Framework Preset: **Other** (빌드 명령 없음, Output 없음) 그대로 두기
3. **Environment Variables** 에 추가
   - Name: `GEMINI_API_KEY`
   - Value: <https://aistudio.google.com/apikey> 에서 발급한 키
   - Environments: Production, Preview, Development 모두 체크
4. **Deploy** → 30초 안에 `https://<프로젝트>.vercel.app` 주소가 나옵니다.

> 키를 넣지 않고 배포해도 됩니다. 그때는 배지가 `시연 모드`로 뜨고 내장 데모 답변으로 시연됩니다. 키를 나중에 넣으면 **Deployments → Redeploy** 한 번으로 `AI 실시간 연결`로 바뀝니다.

### 배포 후 확인

- 화면 오른쪽 위 배지가 `AI 실시간 연결` 인지
- 마이크 단추 → "글자 크게 하는 법 알려줘" → 3~4단계 답변 + 자동 읽어주기
- `https://<주소>/api/chat` 을 브라우저로 열어 `{"ok":true,"mode":"live",...}` 확인

## 7. 시니어 배려 설계

- **글자**: 기본 18px, `크게` 21px, `아주 크게` 24px (설정은 브라우저에 저장)
- **색**: 아이보리 배경 + 진한 네이비/에메랄드, 본문 대비 7:1 이상
- **터치**: 모든 단추 최소 48px, 주요 단추 60~96px
- **소리**: 답변 자동 읽어주기(끄기 가능), 속도 0.92배, `🔊 다시 듣기`로 반복
- **말이 어려울 때**: 준비된 코스 단추 + 글자 입력창을 항상 함께 제공
- **키보드/낭독기**: 건너뛰기 링크, `aria-live` 대화 로그, `role="switch"`, 포커스 표시(4px)
- **모션 최소화**: `prefers-reduced-motion` 에서 애니메이션 정지

## 8. 안전·한계

- 보이스피싱이 의심되면 **링크를 누르지 않기 / 돈 보내지 않기 / 112·118 신고**를 프롬프트와 데모 답변 모두에 넣었습니다.
- 병원 진단, 법률·금융 판단은 단정하지 않고 전문가 상담을 권합니다.
- 실시간 날씨는 Open-Meteo 자료(기온·최저/최고·강수확률·하늘 상태)만 읽어 주며, 시간대별·내일 예보는 지어내지 않고 네이버 날씨로 안내합니다.
- 예약 가능 여부, 실시간 요금처럼 확인할 수 없는 정보는 안다고 말하지 않습니다.
- 음성 인식은 Chrome·Edge·Safari(iOS 14.5+)에서 동작하며, Firefox는 글자 입력을 사용합니다.

## 9. 참고

- 모델: `gemini-3.5-flash-lite` (`GEMINI_MODEL` 환경변수로 변경 가능 — 예: `gemini-3.5-flash`)
  - 2026-12-09 확인: `gemini-2.5-flash` 는 신규 사용자에게 더 이상 제공되지 않아(`404 model_not_found`) 기본 모델을 `gemini-3.5-flash-lite` 로 바꿨습니다.
- 로고: `광명디지털 평생교육원` 로고(사용자 제작본)를 320px로 최적화해 사용
- 라이선스: 비공개(창업수업 시연용) — `UNLICENSED`
