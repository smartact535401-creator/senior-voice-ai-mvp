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
 */
import assert from "node:assert/strict";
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
  CITY_COORDS,
  DEFAULT_CITY,
  ACTION_LINKS
} from "../api/chat.js";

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
    assert.deepEqual(res.body.features, ["live-weather", "action-links"]);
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
