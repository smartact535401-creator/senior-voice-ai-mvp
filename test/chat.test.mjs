/**
 * api/chat.js 동작 테스트 — 외부 라이브러리 없이 Node.js만으로 실행
 *   npm test   (또는 node test/chat.test.mjs)
 *
 * 확인 항목
 *  1) GET  → 200, mode "demo" (API 키 미설정), 기능 목록(version/features)
 *  2) POST 정상 질문 → 200, mode "demo", reason "missing_api_key", actions 배열
 *  3) POST 빈 문장 → 400
 *  4) POST 너무 긴 문장 → 413
 *  5) PUT  → 405
 *  6) 시스템 프롬프트에 보이스피싱 안전 수칙이 들어 있는지
 *  7) 날씨 질문 판별·도시 찾기·날씨 코드 우리말 변환
 *  8) 바로가기 버튼 고르기 (날씨·기차·지도·카톡·정부24·보이스피싱)
 *  9) Open-Meteo 응답 → 기온·최저/최고·강수확률·하늘 상태 정리, Gemini 참고 자료 문장
 * 10) (가짜 키·가짜 네트워크) 날씨 질문 → Open-Meteo 호출 + Gemini 에 실시간 날씨 자료 전달
 * 11) (가짜 키·가짜 네트워크) 날씨 API 실패 → 실시간 답변은 그대로, 버튼은 유지
 * 12) 초미세먼지(PM2.5) 등급 판정·응답 정리·참고 자료/지시문 전달
 * 13) (가짜 네트워크) 날씨 질문 → 대기질 API 도 나란히 호출, Gemini 에 PM2.5 수치·등급 전달
 * 14) 대기질 API 가 실패해도 날씨·답변은 그대로 (안전 폴백)
 * 15) 10분 캐시에 pm2_5 값도 함께 캐싱 (두 번째 질문은 다시 부르지 않는다)
 * 16) 설치형 앱(PWA) 구성 — manifest.json 유효성·필수 항목, 아이콘 192/512/마스커블 실제 크기·불투명, index.html 의 manifest·apple-touch-icon·설치 단추, sw.js 의 /api/ 캐시 금지·HTML network-first, app.js 의 서비스 워커 등록, 버전 표기 일치
 * 17) (v1.4.0) 종이 안내문 통역 — task:"notice" 지시문·2000자 허용·키 없을 때 시연 모드
 * 18) (v1.4.0) 화면 구성 — 쉬운 말 스위치·내 단골 연습·연습 카드 4종·생활 도움 4종·버전 v1.4.0
 * 19) (v1.4.0) 연습 데이터 — 보이스피싱 5종(안전/위험 선택지)·키오스크 메뉴·옵션·합계
 * 20) (v1.4.0) 쉬운 말 사전·10초 힌트·단골 3개 제한
 * 21) (v1.4.0) 안내문 3줄 파싱(AI 답변/데모 직접 추출)·성공 인증 카드 문구·그림
 * 22) (v1.4.0) practice.js 가 서비스 워커 셸에 들어 있고 화면이 모듈로 불러온다
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import handler, {
  SYSTEM_PROMPT,
  APP_VERSION,
  isWeatherQuestion,
  detectCity,
  weatherCodeToKorean,
  normalizeWeather,
  weatherBrief,
  weatherInstruction,
  buildActions,
  clearWeatherCache,
  normalizeAirQuality,
  pm25Grade,
  pm25Advice,
  pm25Text,
  fetchWeather,
  fetchAirQuality,
  fetchWeatherWithAir,
  CITY_COORDS,
  DEFAULT_CITY,
  ACTION_LINKS,
  AIR_QUALITY_ENDPOINT,
  PM25_THRESHOLDS,
  NOTICE_SYSTEM_PROMPT,
  NOTICE_INSTRUCTION,
  NOTICE_TASK,
  isNoticeTask
} from "../api/chat.js";
import {
  PRACTICE_VERSION,
  PHISHING_SCENARIOS,
  KIOSK_MENU,
  KIOSK_OPTIONS,
  kioskTotal,
  HELP_CARDS,
  EASY_WORDS,
  easyWord,
  NOTICE_SAMPLE,
  parseNoticeSummary,
  demoNoticeSummary,
  formatKoreanDate,
  cardMessage,
  drawSuccessCard,
  FAVORITES_MAX,
  FAVORITES_KEY,
  HINT_DELAY_MS
} from "../practice.js";

const realFetch = globalThis.fetch;
const realKey = process.env.GEMINI_API_KEY;
delete process.env.GEMINI_API_KEY;

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end(payload) { this.body = payload; }
  };
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload)
  };
}

const SAMPLE_WEATHER = {
  latitude: 37.5,
  longitude: 126.875,
  timezone: "Asia/Seoul",
  current: {
    time: "2026-12-09T09:30",
    interval: 900,
    temperature_2m: 4.6,
    relative_humidity_2m: 83,
    apparent_temperature: 1.4,
    precipitation: 0.08,
    weather_code: 51,
    wind_speed_10m: 10.0
  },
  daily: {
    time: ["2026-12-09"],
    weather_code: [51],
    temperature_2m_max: [6.9],
    temperature_2m_min: [4.4],
    precipitation_probability_max: [100]
  }
};

const SAMPLE_AIR = {
  latitude: 37.5,
  longitude: 126.9,
  timezone: "Asia/Seoul",
  current_units: { time: "iso8601", interval: "seconds", pm2_5: "μg/m³" },
  current: { time: "2026-12-09T10:00", interval: 3600, pm2_5: 8.0 }
};

let passed = 0;
let failed = 0;
function ok(name) {
  passed += 1;
  console.log("  ✓ " + name);
}
function fail(name, err) {
  failed += 1;
  console.log("  ✗ " + name + " — " + (err && err.message ? err.message : err));
}

async function check(name, fn) {
  try { await fn(); ok(name); } catch (err) { fail(name, err); }
}

async function run() {
  console.log("말벗 배움터 — api/chat.js 테스트\n");

  /* ---------- 기본 동작 ---------- */
  await check("GET /api/chat → 200, mode=demo (키 없음), features 포함", async () => {
    const res = mockRes();
    await handler({ method: "GET" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.mode, "demo");
    assert.equal(res.body.version, APP_VERSION);
    assert.deepEqual(res.body.features, [
      "live-weather",
      "live-pm25",
      "action-links",
      "easy-notice",
      "kiosk-order",
      "phishing-training",
      "success-card",
      "favorite-drills"
    ]);
  });

  await check("POST 정상 질문 → 200, mode=demo, reason=missing_api_key, actions 배열", async () => {
    const res = mockRes();
    await handler({ method: "POST", body: { message: "글자 크게 하는 법 알려줘" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "demo");
    assert.equal(res.body.reason, "missing_api_key");
    assert.ok(typeof res.body.reply === "string" && res.body.reply.length > 0);
    assert.ok(Array.isArray(res.body.actions));
  });

  await check("POST 빈 문장 → 400 empty_message", async () => {
    const res = mockRes();
    await handler({ method: "POST", body: { message: "   " } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "empty_message");
  });

  await check("POST 1,200자 → 413 message_too_long", async () => {
    const res = mockRes();
    await handler({ method: "POST", body: { message: "가".repeat(1200) } }, res);
    assert.equal(res.statusCode, 413);
    assert.equal(res.body.error, "message_too_long");
  });

  await check("PUT → 405 method_not_allowed", async () => {
    const res = mockRes();
    await handler({ method: "PUT" }, res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.body.error, "method_not_allowed");
  });

  await check("시스템 프롬프트에 보이스피싱·112·3~4단계 규칙 포함", async () => {
    assert.match(SYSTEM_PROMPT, /보이스피싱/);
    assert.match(SYSTEM_PROMPT, /112/);
    assert.match(SYSTEM_PROMPT, /3~4단계/);
  });

  /* ---------- 날씨 질문 판별 ---------- */
  await check("날씨를 묻는 말을 알아듣는다 (오늘 날씨/비 와?/춥나?)", async () => {
    assert.equal(isWeatherQuestion("오늘 날씨 알려줘"), true);
    assert.equal(isWeatherQuestion("광명 오늘 날씨 어때"), true);
    assert.equal(isWeatherQuestion("내일 비 와?"), true);
    assert.equal(isWeatherQuestion("밖에 추워?"), true);
    assert.equal(isWeatherQuestion("미세먼지 어때"), true);
    assert.equal(isWeatherQuestion("우산 챙겨야 할까?"), true);
  });

  await check("날씨와 상관없는 말에는 걸리지 않는다 (비밀번호/비용)", async () => {
    assert.equal(isWeatherQuestion("비밀번호 바꾸는 법"), false);
    assert.equal(isWeatherQuestion("기차표 비용 얼마야"), false);
    assert.equal(isWeatherQuestion("글자 크게 하는 법 알려줘"), false);
  });

  await check("질문에서 도시를 찾는다 (춘천/부산/하안동→광명)", async () => {
    assert.equal(detectCity("춘천 날씨 알려줘"), "춘천");
    assert.equal(detectCity("부산 오늘 비 와?"), "부산");
    assert.equal(detectCity("하안동 날씨"), "광명");
    assert.equal(detectCity("남춘천역 근처 날씨"), "춘천");
    assert.equal(detectCity("오늘 날씨 어때"), null);
    assert.ok(CITY_COORDS[DEFAULT_CITY], "기본 지역 좌표가 있어야 합니다");
  });

  await check("날씨 코드를 쉬운 우리말로 바꾼다", async () => {
    assert.equal(weatherCodeToKorean(0), "맑음");
    assert.equal(weatherCodeToKorean(3), "흐림");
    assert.equal(weatherCodeToKorean(51), "이슬비");
    assert.equal(weatherCodeToKorean(65), "강한 비");
    assert.equal(weatherCodeToKorean(73), "눈");
    assert.equal(weatherCodeToKorean(95), "천둥번개");
  });

  /* ---------- 바로가기 버튼 ---------- */
  await check("질문에 맞는 파란색 바로가기 버튼을 고른다", async () => {
    const weather = buildActions("오늘 날씨 알려줘");
    assert.equal(weather[0].url, ACTION_LINKS.weather.url);
    assert.equal(weather[0].label, "🌤️ 네이버 날씨 바로 보기");

    const train = buildActions("KTX 기차표 예매 순서 알려줘");
    assert.ok(train.some((a) => a.url === "https://www.letskorail.com/"));
    assert.equal(train[0].label, "🚆 레츠코레일 바로가기");

    const map = buildActions("동네 병원 예약하는 법");
    assert.ok(map.some((a) => a.url === "https://map.naver.com/"));

    const kakao = buildActions("카카오톡으로 사진 보내는 법");
    assert.ok(kakao.some((a) => a.url === "https://cs.kakao.com/helps?service=8"));

    const gov = buildActions("기초연금 신청하고 싶어요");
    assert.ok(gov.some((a) => a.url === "https://www.gov.kr/"));
  });

  await check("보이스피싱 질문은 신고 안내 버튼이 맨 앞에 온다", async () => {
    const actions = buildActions("모르는 번호로 링크 문자가 왔어요");
    assert.equal(actions[0].url, "https://ecrm.police.go.kr/");
    assert.equal(actions[0].label, "🛡️ 경찰청 사이버수사국 안내");
    assert.ok(actions.length <= 3);
  });

  await check("상관없는 질문에는 버튼을 붙이지 않는다", async () => {
    assert.deepEqual(buildActions("글자 크게 하는 법 알려줘"), []);
  });

  await check("모든 버튼 주소는 https 이다", async () => {
    Object.values(ACTION_LINKS).forEach((a) => assert.match(a.url, /^https:\/\//));
  });

  /* ---------- 날씨 자료 정리 ---------- */
  const sample = normalizeWeather(SAMPLE_WEATHER, "광명");
  await check("Open-Meteo 응답을 기온·최저/최고·강수확률·하늘 상태로 정리한다", async () => {
    assert.ok(sample, "정리된 날씨가 있어야 합니다");
    assert.equal(sample.city, "광명");
    assert.equal(sample.temperature, 4.6);
    assert.equal(sample.min, 4.4);
    assert.equal(sample.max, 6.9);
    assert.equal(sample.rainChance, 100);
    assert.equal(sample.sky, "이슬비");
    assert.equal(sample.wet, true);
    assert.equal(sample.humidity, 83);
  });

  await check("Gemini 참고 자료 문장에 실제 숫자와 지역이 들어간다", async () => {
    const brief = weatherBrief(Object.assign({}, sample, { explicit: false }));
    assert.match(brief, /지역: 광명/);
    assert.match(brief, /지금 기온: 4\.6도/);
    assert.match(brief, /최저 4\.4도 \/ 최고 6\.9도/);
    assert.match(brief, /강수확률: 100%/);
    assert.match(brief, /하늘 상태: 이슬비/);
    assert.match(brief, /2026-12-09 09:30/);
    assert.equal(weatherBrief(null), "");
  });

  await check("날씨 지시문은 지역명과 기온을 넣고, 자료 없으면 비어 있다", async () => {
    const instruction = weatherInstruction(Object.assign({}, sample, { explicit: true }));
    assert.match(instruction, /광명 오늘 날씨/);
    assert.match(instruction, /규칙 8/);
    assert.equal(weatherInstruction(null), "");
  });

  await check("기온 정보가 없는 응답은 null 로 버린다 (안전 폴백)", async () => {
    assert.equal(normalizeWeather({}, "광명"), null);
    assert.equal(normalizeWeather(null, "광명"), null);
    assert.equal(normalizeWeather({ current: { weather_code: 0 } }, "광명"), null);
  });

  /* ---------- 실시간 연결 (가짜 네트워크) ---------- */
  await check("날씨 질문 → Open-Meteo 호출 + Gemini 에 실시간 날씨 자료 전달, 버튼 포함", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init: init || {} });
      if (String(url).indexOf("api.open-meteo.com") !== -1) return jsonResponse(SAMPLE_WEATHER);
      if (String(url).indexOf("generativelanguage.googleapis.com") !== -1) {
        return jsonResponse({
          candidates: [{ content: { parts: [{ text: "광명 오늘 날씨, 지금 4도\n\n1. 지금 4도입니다.\n2. 최고 6도까지 오릅니다.\n3. 이슬비가 내립니다.\n\n💡 우산을 챙기세요." }] } }]
        });
      }
      throw new Error("예상하지 못한 호출: " + url);
    };

    const res = mockRes();
    await handler({ method: "POST", body: { message: "오늘 날씨 알려줘" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "live");
    assert.match(res.body.reply, /4도/);
    assert.equal(res.body.actions[0].url, "https://weather.naver.com/");
    assert.ok(res.body.weather, "응답에 날씨 요약이 있어야 합니다");
    assert.equal(res.body.weather.city, "광명");
    assert.equal(res.body.weather.temperature, 4.6);

    const meteo = calls.find((c) => c.url.indexOf("api.open-meteo.com") !== -1);
    assert.ok(meteo, "Open-Meteo 를 호출해야 합니다");
    assert.match(meteo.url, /latitude=37\.477/);
    assert.match(meteo.url, /longitude=126\.866/);
    assert.match(meteo.url, /timezone=Asia%2FSeoul/);
    assert.match(meteo.url, /daily=.*temperature_2m_max/);

    const gemini = calls.find((c) => c.url.indexOf("generativelanguage.googleapis.com") !== -1);
    assert.ok(gemini, "Gemini 를 호출해야 합니다");
    const payload = JSON.parse(gemini.init.body);
    const text = JSON.stringify(payload.contents);
    assert.match(text, /실시간 날씨 자료/);
    assert.match(text, /지금 기온: 4\.6도/);
    assert.match(text, /이슬비/);
    assert.match(text, /오늘 날씨 알려줘/);
    assert.match(payload.systemInstruction.parts[0].text, /지역 기준/);
  });

  await check("도시를 말하면 그 도시 좌표로 조회한다 (춘천)", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init: init || {} });
      if (String(url).indexOf("api.open-meteo.com") !== -1) return jsonResponse(SAMPLE_WEATHER);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: "춘천 날씨입니다.\n1. 하나\n2. 둘\n3. 셋\n\n💡 팁" }] } }] });
    };
    const res = mockRes();
    await handler({ method: "POST", body: { message: "춘천 날씨 알려줘" } }, res);
    assert.equal(res.body.mode, "live");
    const meteo = calls.find((c) => c.url.indexOf("api.open-meteo.com") !== -1);
    assert.match(meteo.url, /latitude=37\.8813/);
    const gemini = calls.find((c) => c.url.indexOf("generativelanguage") !== -1);
    assert.match(JSON.stringify(JSON.parse(gemini.init.body).contents), /지역: 춘천/);
  });

  await check("날씨 API 가 실패해도 답변은 계속된다 (안전 폴백)", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init: init || {} });
      if (String(url).indexOf("api.open-meteo.com") !== -1) return jsonResponse({ error: true }, 500);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: "날씨는 네이버 날씨에서 확인하세요.\n1. 하나\n2. 둘\n3. 셋\n\n💡 팁" }] } }] });
    };
    const res = mockRes();
    await handler({ method: "POST", body: { message: "오늘 날씨 알려줘" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "live");
    assert.ok(res.body.actions.some((a) => a.url === "https://weather.naver.com/"));
    assert.equal(res.body.weather, null);
    const gemini = calls.find((c) => c.url.indexOf("generativelanguage") !== -1);
    const payload = JSON.parse(gemini.init.body);
    assert.doesNotMatch(JSON.stringify(payload.contents), /실시간 날씨 자료/);
    assert.doesNotMatch(payload.systemInstruction.parts[0].text, /실제로 조회한 자료/);
  });

  await check("날씨와 상관없는 질문에는 Open-Meteo 를 부르지 않는다", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return jsonResponse({ candidates: [{ content: { parts: [{ text: "답변\n1. 하나\n2. 둘\n3. 셋\n\n💡 팁" }] } }] });
    };
    const res = mockRes();
    await handler({ method: "POST", body: { message: "글자 크게 하는 법" } }, res);
    assert.equal(res.body.mode, "live");
    assert.equal(calls.filter((c) => c.indexOf("api.open-meteo.com") !== -1).length, 0);
    assert.deepEqual(res.body.actions, []);
  });

  await check("Gemini 가 실패하면 시연 모드로 내려가고 버튼은 남는다", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    globalThis.fetch = async (url) => {
      if (String(url).indexOf("api.open-meteo.com") !== -1) return jsonResponse(SAMPLE_WEATHER);
      return jsonResponse({ error: { message: "boom" } }, 500);
    };
    const res = mockRes();
    await handler({ method: "POST", body: { message: "오늘 날씨 알려줘" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "demo");
    assert.equal(res.body.reason, "upstream_error");
    assert.ok(res.body.actions.some((a) => a.url === "https://weather.naver.com/"));
  });

  /* ---------- 초미세먼지(PM2.5) ---------- */
  await check("PM2.5 수치를 환경부 기준 등급으로 나눈다 (좋음/보통/나쁨/매우 나쁨)", async () => {
    assert.equal(pm25Grade(0), "좋음");
    assert.equal(pm25Grade(15), "좋음");
    assert.equal(pm25Grade(16), "보통");
    assert.equal(pm25Grade(35), "보통");
    assert.equal(pm25Grade(36), "나쁨");
    assert.equal(pm25Grade(75), "나쁨");
    assert.equal(pm25Grade(76), "매우 나쁨");
    assert.equal(pm25Grade(150), "매우 나쁨");
    assert.equal(pm25Grade(null), null);
    assert.equal(pm25Grade(undefined), null);
    assert.equal(pm25Grade("8"), null);
    assert.deepEqual(PM25_THRESHOLDS, { good: 15, moderate: 35, bad: 75 });
    assert.match(pm25Advice("나쁨"), /마스크/);
    assert.match(pm25Advice("매우 나쁨"), /외출을 줄이고/);
    assert.match(pm25Advice("매우 나쁨"), /마스크/);
    assert.equal(pm25Text(8), "8");
    assert.equal(pm25Text(0.4), "0.4");
    assert.equal(pm25Text(12.34), "12.3");
    assert.equal(pm25Text(null), "");
  });

  await check("대기질 응답에서 pm2_5 만 뽑아 등급까지 정리한다", async () => {
    const air = normalizeAirQuality(SAMPLE_AIR, "광명");
    assert.ok(air, "정리된 대기질이 있어야 합니다");
    assert.equal(air.city, "광명");
    assert.equal(air.pm25, 8);
    assert.equal(air.unit, "㎍/㎥");
    assert.equal(air.grade, "좋음");
    assert.match(air.advice, /환기/);
    assert.equal(air.time, "2026-12-09T10:00");
    // pm2_5 가 없거나 숫자가 아니면 null (PM10 만으로는 쓰지 않는다)
    assert.equal(normalizeAirQuality({}, "광명"), null);
    assert.equal(normalizeAirQuality(null, "광명"), null);
    assert.equal(normalizeAirQuality({ current: { pm10: 45 } }, "광명"), null);
    assert.equal(normalizeAirQuality({ current: { pm2_5: null } }, "광명"), null);
  });

  await check("참고 자료·지시문에 초미세먼지 수치와 등급이 들어가고 PM10 은 언급하지 않는다", async () => {
    const withAir = Object.assign({}, sample, { pm25: 8, pm25Grade: "좋음", pm25Advice: pm25Advice("좋음"), airTime: "2026-12-09T10:00" });
    const brief = weatherBrief(withAir);
    assert.match(brief, /초미세먼지\(PM2\.5\): 8 ㎍\/㎥ — 좋음/);
    assert.doesNotMatch(brief, /PM10/);

    const bad = Object.assign({}, sample, { pm25: 48, pm25Grade: "나쁨", pm25Advice: pm25Advice("나쁨") });
    assert.match(weatherBrief(bad), /48 ㎍\/㎥ — 나쁨/);

    const instruction = weatherInstruction(withAir);
    assert.match(instruction, /초미세먼지\(PM2\.5\)/);
    assert.match(instruction, /한 줄로 꼭 함께/);
    assert.match(instruction, /PM10/);
    assert.match(instruction, /따로 덧붙이지/);

    // 초미세먼지 자료가 없으면 숫자를 지어내지 말라는 안내로 바뀐다
    const withoutAir = weatherInstruction(Object.assign({}, sample, { explicit: true }));
    assert.match(withoutAir, /초미세먼지 수치가 없습니다/);
    assert.doesNotMatch(weatherBrief(sample), /초미세먼지/);
  });

  await check("날씨 질문 → 대기질 API 도 나란히 호출, Gemini 에 PM2.5 수치·등급 전달", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      calls.push({ url: u, init: init || {} });
      if (u.indexOf("air-quality-api") !== -1) return jsonResponse(SAMPLE_AIR);
      if (u.indexOf("api.open-meteo.com") !== -1) return jsonResponse(SAMPLE_WEATHER);
      if (u.indexOf("generativelanguage.googleapis.com") !== -1) {
        return jsonResponse({
          candidates: [{ content: { parts: [{ text: "광명 오늘 날씨, 지금 4도\n\n1. 지금 4도입니다.\n2. 초미세먼지 8 마이크로그램, 좋음입니다.\n3. 이슬비가 내립니다.\n\n💡 우산을 챙기세요." }] } }]
        });
      }
      throw new Error("예상하지 못한 호출: " + u);
    };

    const res = mockRes();
    await handler({ method: "POST", body: { message: "오늘 날씨 알려줘" } }, res);
    assert.equal(res.body.mode, "live");

    const air = calls.find((c) => c.url.indexOf("air-quality-api") !== -1);
    assert.ok(air, "대기질 API 를 호출해야 합니다");
    assert.match(air.url, /^https:\/\/air-quality-api\.open-meteo\.com\/v1\/air-quality/);
    assert.equal(air.url, AIR_QUALITY_ENDPOINT + "?latitude=37.477&longitude=126.866&current=pm2_5&timezone=Asia%2FSeoul");
    assert.doesNotMatch(air.url, /pm10/);

    assert.ok(res.body.weather, "응답에 날씨 요약이 있어야 합니다");
    assert.equal(res.body.weather.pm25, 8);
    assert.equal(res.body.weather.pm25Grade, "좋음");
    assert.equal(res.body.weather.pm25Unit, "㎍/㎥");

    const gemini = calls.find((c) => c.url.indexOf("generativelanguage") !== -1);
    const payload = JSON.parse(gemini.init.body);
    const contents = JSON.stringify(payload.contents);
    assert.match(contents, /초미세먼지\(PM2\.5\): 8 ㎍\/㎥ — 좋음/);
    assert.match(contents, /지금 기온: 4\.6도/);
    const sys = payload.systemInstruction.parts[0].text;
    assert.match(sys, /초미세먼지\(PM2\.5\)/);
    assert.match(sys, /미세먼지\(PM10\)는 자료에 없고/);
  });

  await check("대기질 API 가 실패해도 날씨와 답변은 그대로 (안전 폴백)", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      calls.push({ url: u, init: init || {} });
      if (u.indexOf("air-quality-api") !== -1) return jsonResponse({ error: true, reason: "bad" }, 500);
      if (u.indexOf("api.open-meteo.com") !== -1) return jsonResponse(SAMPLE_WEATHER);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: "날씨입니다\n1. 하나\n2. 둘\n3. 셋\n\n💡 팁" }] } }] });
    };
    const res = mockRes();
    await handler({ method: "POST", body: { message: "오늘 날씨 알려줘" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "live");
    assert.ok(res.body.weather, "대기질이 실패해도 날씨는 살아 있어야 합니다");
    assert.equal(res.body.weather.temperature, 4.6);
    assert.equal(res.body.weather.pm25, null);
    assert.equal(res.body.weather.pm25Grade, null);

    const gemini = calls.find((c) => c.url.indexOf("generativelanguage") !== -1);
    const payload = JSON.parse(gemini.init.body);
    assert.match(JSON.stringify(payload.contents), /지금 기온: 4\.6도/);
    assert.doesNotMatch(JSON.stringify(payload.contents), /초미세먼지\(PM2\.5\): \d/);
    assert.match(payload.systemInstruction.parts[0].text, /초미세먼지 수치가 없습니다/);
  });

  await check("대기질도 10분 캐시에 함께 저장된다 (두 번째 질문은 다시 부르지 않는다)", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      calls.push(u);
      if (u.indexOf("air-quality-api") !== -1) return jsonResponse(SAMPLE_AIR);
      if (u.indexOf("api.open-meteo.com") !== -1) return jsonResponse(SAMPLE_WEATHER);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: "답변\n1. 하나\n2. 둘\n3. 셋\n\n💡 팁" }] } }] });
    };
    const first = mockRes();
    await handler({ method: "POST", body: { message: "오늘 날씨 알려줘" } }, first);
    assert.equal(first.body.weather.pm25, 8);
    const airCallsAfterFirst = calls.filter((c) => c.indexOf("air-quality-api") !== -1).length;
    assert.equal(airCallsAfterFirst, 1);

    const second = mockRes();
    await handler({ method: "POST", body: { message: "지금 날씨 어때" } }, second);
    assert.equal(second.body.weather.pm25, 8);
    assert.equal(calls.filter((c) => c.indexOf("air-quality-api") !== -1).length, 1, "10분 안에는 다시 부르지 않아야 합니다");

    // 직접 호출도 캐시에서 바로 나온다
    const air = await fetchAirQuality("광명");
    assert.equal(air.pm25, 8);
    assert.equal(calls.filter((c) => c.indexOf("air-quality-api") !== -1).length, 1);

    // 캐시를 비우면 다시 부른다
    clearWeatherCache();
    const refreshed = await fetchAirQuality("광명");
    assert.equal(refreshed.pm25, 8);
    assert.equal(calls.filter((c) => c.indexOf("air-quality-api") !== -1).length, 2);
  });

  await check("초미세먼지 질문도 날씨·대기질을 함께 조회한다 (춘천)", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      calls.push(u);
      if (u.indexOf("air-quality-api") !== -1) return jsonResponse({ current: { time: "2026-12-09T10:00", pm2_5: 42.4 } });
      if (u.indexOf("api.open-meteo.com") !== -1) return jsonResponse(SAMPLE_WEATHER);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: "춘천 초미세먼지\n1. 하나\n2. 둘\n3. 셋\n\n💡 팁" }] } }] });
    };
    const res = mockRes();
    await handler({ method: "POST", body: { message: "춘천 초미세먼지 어때" } }, res);
    assert.equal(res.body.mode, "live");
    assert.equal(res.body.weather.city, "춘천");
    assert.equal(res.body.weather.pm25, 42.4);
    assert.equal(res.body.weather.pm25Grade, "나쁨");
    const air = calls.find((c) => c.indexOf("air-quality-api") !== -1);
    assert.match(air, /latitude=37\.8813/);
    const gemini = calls.find((c) => c.indexOf("generativelanguage") !== -1);
    assert.ok(gemini);
  });

  /* ---------- PWA(설치형 앱) ---------- */
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, "..");
  const readBytes = (rel) => fs.readFileSync(path.join(root, rel));
  const readText = (rel) => readBytes(rel).toString("utf8");

  function pngInfo(buf) {
    assert.ok(buf.length > 33, "PNG 파일이 너무 짧습니다");
    assert.equal(buf.slice(12, 16).toString("ascii"), "IHDR", "PNG 헤더가 아닙니다");
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
  }

  await check("manifest.json 이 유효한 JSON 이고 필수 항목을 모두 갖췄다", async () => {
    const manifest = JSON.parse(readText("manifest.json"));
    assert.equal(manifest.name, "말벗 배움터 — 시니어 AI·디지털 교실");
    assert.equal(manifest.short_name, "말벗 배움터");
    assert.equal(manifest.start_url, "/");
    assert.equal(manifest.scope, "/");
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.theme_color, "#16305a");
    assert.equal(manifest.background_color, "#f7f9fc");
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  });

  await check("앱 아이콘 192·512·마스커블이 실제로 있고 크기가 manifest 와 같다", async () => {
    const manifest = JSON.parse(readText("manifest.json"));
    const declared = manifest.icons.map((i) => i.sizes);
    assert.ok(declared.includes("192x192"));
    assert.ok(declared.includes("512x512"));
    let maskable = 0;
    manifest.icons.forEach((icon) => {
      const info = pngInfo(readBytes(icon.src));
      assert.equal(info.width + "x" + info.height, icon.sizes, icon.src + " 크기가 manifest 와 다릅니다");
      assert.equal(info.colorType, 2, icon.src + " 는 투명도 없는 RGB 여야 합니다");
      if (String(icon.purpose || "").split(/\s+/).includes("maskable")) maskable += 1;
    });
    assert.ok(maskable >= 1, "maskable 아이콘이 하나는 있어야 합니다");
  });

  await check("index.html 이 manifest·apple-touch-icon·설치 단추·버전 번호를 담고 있다", async () => {
    const htmlText = readText("index.html");
    assert.match(htmlText, /<link rel="manifest" href="manifest\.json">/);
    assert.match(htmlText, /<link rel="apple-touch-icon" href="assets\/icon-192\.png"[^>]*>/);
    assert.match(htmlText, /id="installBtn"[^>]*hidden/);
    assert.match(htmlText, /v1\.4\.0/);
  });

  await check("sw.js 가 /api/ 는 캐시하지 않고 HTML 은 network-first 로 다룬다", async () => {
    const sw = readText("sw.js");
    assert.match(sw, /const CACHE_VERSION = "malbeot-v1\.4\.0";/);
    assert.match(sw, /url\.pathname\.indexOf\("\/api\/"\) === 0\) return/);
    assert.match(sw, /request\.mode === "navigate"/);
    assert.match(sw, /async function networkFirst/);
    assert.match(sw, /async function networkFirstStatic/);
    assert.match(sw, /event\.respondWith\(networkFirstStatic\(request\)\)/);
    assert.match(sw, /self\.addEventListener\("install"/);
    assert.match(sw, /self\.addEventListener\("activate"/);
    assert.match(sw, /self\.addEventListener\("fetch"/);
  });

  await check("app.js 가 서비스 워커를 등록하고 설치 안내 이벤트를 처리한다", async () => {
    const app = readText("app.js");
    assert.match(app, /navigator\.serviceWorker\.register\("\/sw\.js"\)/);
    assert.match(app, /addEventListener\("beforeinstallprompt"/);
    assert.match(app, /addEventListener\("appinstalled"/);
    assert.match(app, /const APP_VERSION = "1\.4\.0";/);
  });

  await check("버전 표기가 package.json·api·화면·서비스 워커에서 모두 1.4.0 으로 같다", async () => {
    const pkg = JSON.parse(readText("package.json"));
    assert.equal(pkg.version, APP_VERSION);
    assert.ok(readText("app.js").includes('const APP_VERSION = "' + APP_VERSION + '";'));
    assert.ok(readText("sw.js").includes("malbeot-v" + APP_VERSION));
    assert.ok(readText("index.html").includes("v" + APP_VERSION));
  });

  /* ============================================================
     v1.4.0 — 종이 안내문 통역 / 연습 화면 / 쉬운 말 / 성공 인증 카드
     ============================================================ */

  await check("안내문 통역 지시문이 '언제까지·어디로·준비물' 세 줄과 쉬운 말 규칙을 담고 있다", async () => {
    assert.match(NOTICE_SYSTEM_PROMPT, /언제까지/);
    assert.match(NOTICE_SYSTEM_PROMPT, /어디로/);
    assert.match(NOTICE_SYSTEM_PROMPT, /준비물/);
    assert.match(NOTICE_SYSTEM_PROMPT, /세 줄/);
    assert.match(NOTICE_SYSTEM_PROMPT, /지어내지/);
    assert.match(NOTICE_SYSTEM_PROMPT, /숫자와 단위/);
    assert.match(NOTICE_INSTRUCTION, /세 줄/);
    assert.equal(NOTICE_TASK, "notice");
    assert.equal(isNoticeTask("notice"), true);
    assert.equal(isNoticeTask(" NOTICE "), true);
    assert.equal(isNoticeTask(""), false);
    assert.equal(isNoticeTask("chat"), false);
  });

  await check("안내문(task:notice) 요청 → 길이 1,200자까지 받고 안내문 프롬프트로 Gemini 호출", async () => {
    clearWeatherCache();
    process.env.GEMINI_API_KEY = "test-key";
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init: init || {} });
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: "언제까지: 12월 22일 화요일까지\n어디로: 하안동 행정복지센터 2층\n준비물: 신분증, 주민등록등본" }] } }]
      });
    };
    const notice = "신청 기간: 2026년 12월 22일(화)까지\n신청 장소: 하안동 행정복지센터 2층 복지상담실\n준비물: 신분증, 주민등록등본 1부\n" + "안내 ".repeat(400);
    assert.ok(notice.length > 1000, "1,000자를 넘는 안내문이어야 합니다");
    const res = mockRes();
    await handler({ method: "POST", body: { message: notice, task: "notice" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "live");
    assert.equal(res.body.task, "notice");
    assert.deepEqual(res.body.actions, []);
    assert.match(res.body.reply, /언제까지/);

    const gemini = calls.find((c) => c.url.indexOf("generativelanguage.googleapis.com") !== -1);
    assert.ok(gemini, "Gemini 를 호출해야 합니다");
    const payload = JSON.parse(gemini.init.body);
    assert.match(payload.systemInstruction.parts[0].text, /시니어 안내문 도우미/);
    assert.match(payload.systemInstruction.parts[0].text, /언제까지/);
    const contents = JSON.stringify(payload.contents);
    assert.match(contents, /하안동 행정복지센터/);
    assert.match(contents, /세 줄/);
    assert.equal(calls.filter((c) => c.url.indexOf("api.open-meteo.com") !== -1).length, 0, "안내문에는 날씨를 부르지 않습니다");
  });

  await check("안내문 요청에 키가 없으면 200 + mode=demo + task=notice", async () => {
    delete process.env.GEMINI_API_KEY;
    const res = mockRes();
    await handler({ method: "POST", body: { message: "12월 22일까지 신청", task: "notice" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "demo");
    assert.equal(res.body.reason, "missing_api_key");
    assert.equal(res.body.task, "notice");
    assert.deepEqual(res.body.actions, []);
  });

  await check("안내문이 비었거나 2,000자를 넘으면 400/413", async () => {
    delete process.env.GEMINI_API_KEY;
    const empty = mockRes();
    await handler({ method: "POST", body: { message: "  ", task: "notice" } }, empty);
    assert.equal(empty.statusCode, 400);
    assert.equal(empty.body.error, "empty_message");

    const long = mockRes();
    await handler({ method: "POST", body: { message: "가".repeat(2001), task: "notice" } }, long);
    assert.equal(long.statusCode, 413);
    assert.equal(long.body.error, "message_too_long");
  });

  await check("화면에 쉬운 말 스위치·내 단골 연습·연습 카드 4종·생활 도움 4종이 있다", async () => {
    const htmlText = readText("index.html");
    assert.match(htmlText, /id="easyToggle"[^>]*role="switch"/);
    assert.match(htmlText, /쉬운 말 보기/);
    assert.match(htmlText, /id="favoritesBar"/);
    assert.match(htmlText, /id="favList"/);
    assert.match(htmlText, /내 단골 연습/);
    ["phishing", "kiosk", "notice", "card"].forEach((id) => {
      assert.match(htmlText, new RegExp('data-act="' + id + '"'), "연습 카드 " + id + " 가 있어야 합니다");
    });
    ["119", "edu", "job", "voucher"].forEach((id) => {
      assert.match(htmlText, new RegExp('data-help="' + id + '"'), "생활 도움 " + id + " 가 있어야 합니다");
    });
    assert.match(htmlText, /<script type="module" src="practice\.js\?v=1\.4\.0"><\/script>/);
    // 코스 6개 + 연습 2개 = 별표 8개 (3개까지 담기)
    assert.equal((htmlText.match(/data-star="/g) || []).length, 8);
    assert.match(htmlText, /<span class="term" data-easy="추가 고르기">옵션<\/span>/);
    assert.match(htmlText, /v1\.4\.0/);
  });

  await check("보이스피싱 시나리오 5종 — 가족·정부지원금·검찰·택배·카드, 모두 안전/위험 선택지가 있다", async () => {
    assert.equal(PHISHING_SCENARIOS.length, 5);
    const ids = PHISHING_SCENARIOS.map((s) => s.id);
    ["family", "refund", "prosecutor", "parcel", "card"].forEach((id) => assert.ok(ids.includes(id), id));
    assert.ok(PHISHING_SCENARIOS.some((s) => s.kind === "문자"));
    assert.ok(PHISHING_SCENARIOS.some((s) => s.kind === "전화"));
    PHISHING_SCENARIOS.forEach((s) => {
      assert.ok(s.title && s.text && s.from);
      assert.ok(s.choices.length >= 2, s.id + " 선택지");
      assert.ok(s.choices.some((c) => c.safe === true), s.id + " 안전 선택지");
      assert.ok(s.choices.some((c) => c.safe === false), s.id + " 위험 선택지");
      s.choices.forEach((c) => assert.ok(c.label && c.why, s.id + " 선택지 설명"));
      assert.ok(Array.isArray(s.lesson) && s.lesson.length >= 2, s.id + " 대처법");
    });
    const joined = JSON.stringify(PHISHING_SCENARIOS);
    assert.match(joined, /112|118/, "신고 번호 안내가 있어야 합니다");
    assert.doesNotMatch(joined, /안전계좌로 돈을 보내세요/);
  });

  await check("모의 키오스크 — 메뉴 3종·옵션 4종·합계 계산", async () => {
    assert.equal(KIOSK_MENU.length, 3);
    assert.ok(KIOSK_MENU.every((m) => typeof m.price === "number" && m.price > 0));
    assert.ok(KIOSK_OPTIONS.some((o) => o.label === "포장"));
    assert.ok(KIOSK_OPTIONS.some((o) => o.label === "그냥 이대로"));
    assert.equal(kioskTotal(KIOSK_MENU[0], KIOSK_OPTIONS[0]), 3000);
    assert.equal(kioskTotal(KIOSK_MENU[1], KIOSK_OPTIONS[2]), 3000);
    assert.equal(kioskTotal(null, null), 0);
  });

  await check("쉬운 말 사전 — 옵션/장바구니/결제하기/인증을 쉬운 말로 바꾼다", async () => {
    assert.equal(EASY_WORDS["옵션"], "추가 고르기");
    assert.equal(EASY_WORDS["장바구니"], "담아둔 것");
    assert.equal(EASY_WORDS["결제하기"], "돈 내기");
    assert.equal(EASY_WORDS["인증"], "본인 확인");
    assert.equal(easyWord("옵션"), "추가 고르기");
    assert.equal(easyWord("사과"), "사과");
  });

  await check("10초 힌트·단골 3개 제한·저장 열쇠가 정해져 있다", async () => {
    assert.equal(HINT_DELAY_MS, 10000);
    assert.equal(FAVORITES_MAX, 3);
    assert.equal(FAVORITES_KEY, "malbut.favs");
    const practice = readText("practice.js");
    assert.match(practice, /HINT_DELAY_MS = 10000/);
    assert.match(practice, /hint-blink/);
    assert.match(practice, /saveJson\(FAVORITES_KEY/);
    assert.match(practice, /tel:119/);
    assert.match(practice, /119에 전화할까요/);
    assert.match(practice, /toBlob/);
    assert.match(practice, /task: "notice"/);
    assert.match(practice, /data-modal-close/);
    assert.equal(PRACTICE_VERSION, APP_VERSION);
  });

  await check("생활 도움 카드 — 119 확인창 + 배움터·일자리·바우처 3줄 안내와 https 주소", async () => {
    ["edu", "job", "voucher"].forEach((key) => {
      const card = HELP_CARDS[key];
      assert.ok(card, key);
      assert.equal(card.lines.length, 3, key + " 세 줄");
      assert.match(card.link.url, /^https:\/\//);
    });
    assert.match(HELP_CARDS.job.link.url, /seniorro\.or\.kr/);
    assert.match(HELP_CARDS.voucher.link.url, /lllcard\.kr/);
    const practice = readText("practice.js");
    assert.match(practice, /href = "tel:119"/);
    assert.match(practice, /네, 119에 전화해요/);
    assert.match(practice, /컴퓨터\(PC\)에서는 전화가 걸리지 않습니다/);
  });

  await check("AI 답변에서 '언제까지·어디로·준비물' 세 줄을 뽑아낸다", async () => {
    const reply = "**언제까지**: 12월 22일 화요일까지\n- 어디로 : 하안동 행정복지센터 2층\n3. 준비물: 신분증, 주민등록등본";
    const parsed = parseNoticeSummary(reply);
    assert.equal(parsed.when, "12월 22일 화요일까지");
    assert.equal(parsed.where, "하안동 행정복지센터 2층");
    assert.equal(parsed.bring, "신분증, 주민등록등본");

    const empty = parseNoticeSummary("그냥 설명하는 글입니다.");
    assert.deepEqual(empty, { when: "", where: "", bring: "" });
    assert.deepEqual(parseNoticeSummary(null), { when: "", where: "", bring: "" });
  });

  await check("시연 모드에서도 안내문에서 날짜·장소·준비물을 직접 찾는다", async () => {
    const summary = demoNoticeSummary(NOTICE_SAMPLE);
    assert.match(summary.when, /12월 22일/);
    assert.match(summary.where, /행정복지센터/);
    assert.match(summary.bring, /신분증/);

    const nothing = demoNoticeSummary("안녕하세요");
    assert.match(nothing.when, /안내문에 없습니다/);
    assert.match(nothing.where, /안내문에 없습니다/);
    assert.match(nothing.bring, /안내문에 없습니다/);
    assert.match(NOTICE_SAMPLE, /준비물/);
  });

  await check("성공 인증 카드 — 날짜·자랑 문구·그림 그리기가 동작한다", async () => {
    const date = formatKoreanDate(new Date(2026, 11, 14));
    assert.equal(date, "2026년 12월 14일 월요일");
    const msg = cardMessage({ nickname: "고효종", task: "모의 키오스크 주문", date: date });
    assert.match(msg, /고효종/);
    assert.match(msg, /모의 키오스크 주문/);
    assert.match(msg, /2026년 12월 14일 월요일/);
    assert.match(msg, /말벗 배움터/);

    // Node 에는 canvas 가 없으므로 가짜 canvas 로 안전하게 빠져나오는지 본다
    const fake = { width: 0, height: 0, getContext: () => null };
    const drawn = drawSuccessCard(fake, { nickname: "어르신", task: "보이스피싱 모의 훈련", date: date });
    assert.equal(drawn, fake);
    assert.equal(fake.width, 1080);
    assert.equal(fake.height, 1350);
  });

  await check("practice.js 가 서비스 워커 셸 목록에 들어 있고 화면이 모듈로 불러온다", async () => {
    const sw = readText("sw.js");
    assert.match(sw, /"\/practice\.js"/);
    assert.match(sw, /const CACHE_VERSION = "malbeot-v1\.4\.0";/);
    const htmlText = readText("index.html");
    assert.match(htmlText, /<script src="app\.js\?v=1\.4\.0"><\/script>\s*<script type="module" src="practice\.js\?v=1\.4\.0"><\/script>/);
    assert.match(htmlText, /<link rel="stylesheet" href="styles\.css\?v=1\.4\.0">/);
    const app = readText("app.js");
    assert.match(app, /speak: speak/);
    assert.match(app, /ask: ask/);
  });

  /* ---------- 마무리 ---------- */
  globalThis.fetch = realFetch;
  clearWeatherCache();
  if (realKey === undefined || realKey === "") delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = realKey;

  const total = passed + failed;
  console.log("\n결과: " + passed + "/" + total + " 통과");
  if (failed > 0) process.exitCode = 1;
}

run().catch(function (err) {
  globalThis.fetch = realFetch;
  console.error("\n✗ 테스트 실패:", err && err.message);
  process.exitCode = 1;
});
