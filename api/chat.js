/**
 * /api/chat — Vercel Serverless Function (Node.js 런타임, ESM)
 *
 * POST { message: string, history?: [{role:'user'|'model', content:string}] }
 *  → GEMINI_API_KEY 가 있으면 Google Gemini(gemini-3.5-flash-lite)에게 물어보고
 *    { mode: "live", reply: "...", model, actions: [{label, url}] } 을 돌려준다.
 *  → 날씨를 묻는 말이면 Open-Meteo(무료, API 키 불필요)에서 오늘 실제 날씨와
 *    초미세먼지(PM2.5, 대기질 API)를 나란히 받아 Gemini 의 참고 자료로 함께 넘긴다.
 *    (일반 미세먼지 PM10 은 쓰지 않는다. 대기질 조회가 실패해도 날씨는 그대로 답한다.)
 *  → 키가 없거나 호출이 실패하면 { mode: "demo", reply: "...", reason, actions } 을 돌려주고,
 *    화면(app.js)은 내장된 시니어 맞춤 데모 답변으로 자동 전환한다.
 *
 * GET  → { ok: true, mode: "live" | "demo", model, features }  (화면의 연결 상태 배지용)
 */

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export const APP_VERSION = "1.4.0";

export const SYSTEM_PROMPT = [
  "당신은 '말벗 배움터'의 시니어 디지털 선생님입니다.",
  "60~80대 어르신께 스마트폰과 디지털 생활을 아주 쉽게 가르칩니다.",
  "",
  "반드시 지킬 규칙:",
  "1. 답변은 첫 줄에 짧은 제목, 그다음 3~4단계 번호 목록(1. 2. 3.)으로 씁니다. 각 단계는 한두 문장입니다.",
  "2. 쉬운 우리말만 씁니다. 영어와 전문용어는 쓰지 않으며, 꼭 필요하면 괄호로 풀어 설명합니다.",
  "3. 따뜻하고 차분한 존댓말('~하세요', '~해 보세요')을 쓰고, 재촉하지 않습니다.",
  "4. 마지막에 '💡'로 시작하는 한 줄 팁을 붙입니다.",
  "5. 전체 답변은 400자 안팎으로 짧게 유지합니다. 길게 설명하지 않습니다.",
  "6. 보이스피싱, 사기, 수상한 링크·전화가 나오면 반드시 이렇게 안내합니다: 링크를 누르지 않기, 돈을 보내지 않기, 전화를 끊고 112(경찰) 또는 118(사이버 상담)에 신고하기.",
  "7. 병원 진단, 법률 판단, 투자·금융 결정은 단정하지 않고 전문가나 기관 상담을 권합니다. 응급 상황은 119를 안내합니다.",
  "8. 실제로 확인할 수 없는 정보(오늘의 날씨, 실시간 요금, 예약 가능 여부 등)는 안다고 말하지 않고, 확인하는 방법을 알려 줍니다.",
  "9. 모르는 것은 모른다고 말하고, 어디에 물어보면 되는지 알려 줍니다.",
  "10. 어르신을 '어르신' 또는 '고객님'으로 부르고, 아이처럼 대하지 않습니다.",
  "11. 날씨 참고 자료에 초미세먼지(PM2.5)가 있으면 그 수치(㎍/㎥)와 등급(좋음·보통·나쁨·매우 나쁨)을 한 줄로 꼭 함께 알려 줍니다. 이때는 '초미세먼지'라는 쉬운 말로 쓰고 'PM2.5' 같은 영어 표기는 쓰지 않습니다. 미세먼지(PM10)는 자료에 없으니 따로 덧붙이지 않습니다."
].join("\n");

const DEMO_NOTICE =
  "지금은 시연 모드입니다. AI 열쇠(API 키)를 넣으면 실제 AI 선생님이 답합니다. " +
  "아래 준비된 답변으로 안내해 드릴게요.";

/* ============================================================
   0) 종이 안내문 '쉬운 말 통역기' (task: "notice")
   - 안내문을 '언제까지 · 어디로 · 준비물' 세 줄로만 정리한다.
   - 화면(practice.js)이 이 세 줄을 그대로 읽어 큰 글씨 카드로 보여 준다.
   ============================================================ */

export const NOTICE_SYSTEM_PROMPT = [
  "당신은 '말벗 배움터'의 시니어 안내문 도우미입니다.",
  "복지관·주민센터·병원·관공서의 안내문을 60~80대 어르신이 바로 알아들을 수 있게 정리합니다.",
  "",
  "반드시 지킬 규칙:",
  "1. 답변은 정확히 세 줄만 씁니다. 다른 말은 앞뒤에 붙이지 않습니다.",
  "2. 첫째 줄은 '언제까지: ...', 둘째 줄은 '어디로: ...', 셋째 줄은 '준비물: ...' 형식으로 씁니다.",
  "3. 안내문에 없는 내용은 지어내지 말고 '안내문에 없음 — 전화로 확인'이라고 씁니다.",
  "4. 날짜는 '12월 22일 화요일까지'처럼 요일을 붙여 읽기 쉽게 씁니다.",
  "5. 어려운 말은 쉬운 말로 바꿉니다. 예: 접수→신청, 지참→가져오기, 반송→되돌려 보냄, 수강료→배우는 값.",
  "6. 각 줄은 40자 안쪽으로 짧게 씁니다.",
  "7. 돈을 보내라거나 링크를 누르라는 안내문이면, 세 줄 뒤에 '⚠️ 사기일 수 있습니다. 링크를 누르지 말고 112 또는 118에 확인하세요.'를 덧붙입니다.",
  "8. 안내문에 적힌 숫자와 단위(1부, 5천원, 2층, 12월 22일 등)는 바꾸지 말고 그대로 옮깁니다."
].join("\n");

export const NOTICE_TASK = "notice";

/** task 값이 'notice'(안내문 통역)인지 */
export function isNoticeTask(task) {
  return String(task || "").trim().toLowerCase() === NOTICE_TASK;
}

/** 안내문 요청에 함께 보내는 한 줄 지시 (사용자가 붙여넣은 본문은 그대로 뒤에 붙는다) */
export const NOTICE_INSTRUCTION =
  "아래 안내문을 어르신께 읽어 드릴 세 줄(언제까지 / 어디로 / 준비물)로만 정리해 주세요.";

/* ============================================================
   1) 실시간 날씨 — Open-Meteo (무료, API 키 불필요)
   ============================================================ */

export const WEATHER_ENDPOINT = "https://api.open-meteo.com/v1/forecast";

/** 주요 도시 좌표 (위도·경도). 이름이 답변에 그대로 쓰인다. */
export const CITY_COORDS = {
  서울: { label: "서울", lat: 37.5665, lon: 126.978 },
  광명: { label: "광명", lat: 37.477, lon: 126.866 },
  춘천: { label: "춘천", lat: 37.8813, lon: 127.73 },
  부산: { label: "부산", lat: 35.1796, lon: 129.0756 },
  인천: { label: "인천", lat: 37.4563, lon: 126.7052 },
  대구: { label: "대구", lat: 35.8714, lon: 128.6014 },
  대전: { label: "대전", lat: 36.3504, lon: 127.3845 },
  광주: { label: "광주", lat: 35.1595, lon: 126.8526 },
  울산: { label: "울산", lat: 35.5384, lon: 129.3114 },
  세종: { label: "세종", lat: 36.48, lon: 127.289 },
  수원: { label: "수원", lat: 37.2636, lon: 127.0286 },
  성남: { label: "성남", lat: 37.42, lon: 127.1265 },
  고양: { label: "고양", lat: 37.6584, lon: 126.832 },
  용인: { label: "용인", lat: 37.2411, lon: 127.1776 },
  부천: { label: "부천", lat: 37.5034, lon: 126.766 },
  안양: { label: "안양", lat: 37.3943, lon: 126.9568 },
  안산: { label: "안산", lat: 37.3219, lon: 126.8309 },
  시흥: { label: "시흥", lat: 37.38, lon: 126.803 },
  김포: { label: "김포", lat: 37.6153, lon: 126.7156 },
  파주: { label: "파주", lat: 37.7599, lon: 126.78 },
  의정부: { label: "의정부", lat: 37.7381, lon: 127.0337 },
  남양주: { label: "남양주", lat: 37.636, lon: 127.2165 },
  평택: { label: "평택", lat: 36.9921, lon: 127.1129 },
  화성: { label: "화성", lat: 37.1995, lon: 126.8312 },
  청주: { label: "청주", lat: 36.6424, lon: 127.489 },
  천안: { label: "천안", lat: 36.8151, lon: 127.1139 },
  전주: { label: "전주", lat: 35.8242, lon: 127.148 },
  포항: { label: "포항", lat: 36.019, lon: 129.3435 },
  창원: { label: "창원", lat: 35.228, lon: 128.6811 },
  강릉: { label: "강릉", lat: 37.7519, lon: 128.8761 },
  속초: { label: "속초", lat: 38.207, lon: 128.5918 },
  원주: { label: "원주", lat: 37.3422, lon: 127.9202 },
  제주: { label: "제주", lat: 33.4996, lon: 126.5312 },
  서귀포: { label: "서귀포", lat: 33.2541, lon: 126.56 },
  목포: { label: "목포", lat: 34.8118, lon: 126.3922 },
  여수: { label: "여수", lat: 34.7604, lon: 127.6622 },
  순천: { label: "순천", lat: 34.9506, lon: 127.4872 },
  김해: { label: "김해", lat: 35.2285, lon: 128.8894 },
  구미: { label: "구미", lat: 36.1195, lon: 128.3446 },
  충주: { label: "충주", lat: 36.991, lon: 127.9259 },
  익산: { label: "익산", lat: 35.9483, lon: 126.9576 },
  군산: { label: "군산", lat: 35.9676, lon: 126.7369 }
};

/** 동네 이름 → 시 단위 (사용자가 사는 곳 중심으로 생활권을 넓게 잡는다) */
const CITY_ALIASES = {
  하안동: "광명",
  소하동: "광명",
  소하2동: "광명",
  철산동: "광명",
  일직동: "광명",
  광명시: "광명",
  남춘천: "춘천",
  퇴계동: "춘천",
  춘천시: "춘천",
  송파: "서울",
  강남: "서울",
  종로: "서울",
  영등포: "서울",
  여의도: "서울"
};

/** 도시명이 없을 때 기본 지역 — 광명(서울 남서쪽 인근) 기준 */
export const DEFAULT_CITY = "광명";

/** 날씨를 묻는 말인지 판별 (한 글자 '비'가 '비밀번호'에 걸리지 않도록 조심한다) */
const WEATHER_PATTERN =
  /날씨|기온|기상|최저\s*기온|최고\s*기온|우산|비가|비는|비를|비도|비\s*소식|비\s*오|비\s*와|비\s*올|비\s*왔|눈이|눈은|눈\s*소식|눈\s*오|눈\s*와|눈\s*올|추워|추운|추울|춥|더워|더운|더울|덥|한파|폭염|무더위|습도|미세먼지|초미세먼지|맑음|흐림|강수|체감\s*온도|바람\s*불|일기예보|예보/;

export function isWeatherQuestion(message) {
  return WEATHER_PATTERN.test(String(message || ""));
}

/** 질문에서 도시를 찾는다. 없으면 null. */
export function detectCity(message) {
  const q = String(message || "");
  const names = Object.keys(CITY_COORDS).sort(function (a, b) { return b.length - a.length; });
  for (let i = 0; i < names.length; i++) {
    if (q.indexOf(names[i]) !== -1) return names[i];
  }
  const aliases = Object.keys(CITY_ALIASES).sort(function (a, b) { return b.length - a.length; });
  for (let i = 0; i < aliases.length; i++) {
    if (q.indexOf(aliases[i]) !== -1) return CITY_ALIASES[aliases[i]];
  }
  return null;
}

/** WMO 날씨 코드 → 쉬운 우리말 */
export function weatherCodeToKorean(code) {
  const c = Number(code);
  if (c === 0) return "맑음";
  if (c === 1) return "대체로 맑음";
  if (c === 2) return "구름 조금";
  if (c === 3) return "흐림";
  if (c === 45 || c === 48) return "안개";
  if (c === 51 || c === 53 || c === 55) return "이슬비";
  if (c === 56 || c === 57) return "어는 이슬비";
  if (c === 61) return "약한 비";
  if (c === 63) return "비";
  if (c === 65) return "강한 비";
  if (c === 66 || c === 67) return "어는 비";
  if (c === 71) return "약한 눈";
  if (c === 73) return "눈";
  if (c === 75) return "강한 눈";
  if (c === 77) return "눈알갱이";
  if (c === 80) return "약한 소나기";
  if (c === 81) return "소나기";
  if (c === 82) return "강한 소나기";
  if (c === 85 || c === 86) return "눈 소나기";
  if (c === 95) return "천둥번개";
  if (c === 96 || c === 99) return "천둥번개와 우박";
  return "알 수 없음";
}

/** 비나 눈이 오는 하늘 상태인지 */
function isWetSky(code) {
  const c = Number(code);
  return (c >= 51 && c <= 67) || (c >= 71 && c <= 77) || (c >= 80 && c <= 86) || (c >= 95 && c <= 99);
}

function numOrNull(v) {
  return typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

/** Open-Meteo 응답 → 화면·프롬프트에 쓰기 좋은 모양 */
export function normalizeWeather(raw, cityKey) {
  const cur = raw && raw.current;
  if (!cur || typeof cur.temperature_2m !== "number") return null;
  const daily = raw && raw.daily;
  const code =
    typeof cur.weather_code === "number"
      ? cur.weather_code
      : daily && Array.isArray(daily.weather_code)
        ? daily.weather_code[0]
        : 0;
  const key = CITY_COORDS[cityKey] ? cityKey : DEFAULT_CITY;
  return {
    cityKey: key,
    city: CITY_COORDS[key].label,
    time: typeof cur.time === "string" ? cur.time : "",
    temperature: numOrNull(cur.temperature_2m),
    feelsLike: numOrNull(cur.apparent_temperature),
    humidity: typeof cur.relative_humidity_2m === "number" ? Math.round(cur.relative_humidity_2m) : null,
    precipitation: numOrNull(cur.precipitation),
    code: Number(code),
    sky: weatherCodeToKorean(code),
    wet: isWetSky(code),
    min: numOrNull(daily && daily.temperature_2m_min && daily.temperature_2m_min[0]),
    max: numOrNull(daily && daily.temperature_2m_max && daily.temperature_2m_max[0]),
    rainChance:
      daily && daily.precipitation_probability_max && typeof daily.precipitation_probability_max[0] === "number"
        ? Math.round(daily.precipitation_probability_max[0])
        : null,
    fetchedAt: new Date().toISOString()
  };
}

const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000; // 10분 캐시 (같은 동네를 여러 번 물어도 부담 없이)
const weatherCache = new Map();

/* ---------- 초미세먼지(PM2.5) — Open-Meteo Air Quality (무료, API 키 불필요) ---------- */

export const AIR_QUALITY_ENDPOINT = "https://air-quality-api.open-meteo.com/v1/air-quality";

/** 환경부 초미세먼지(PM2.5) 등급 기준 (㎍/㎥) */
export const PM25_THRESHOLDS = { good: 15, moderate: 35, bad: 75 };

/** PM2.5 수치 → 등급 (좋음·보통·나쁨·매우 나쁨). 수치가 없으면 null. */
export function pm25Grade(value) {
  const v = typeof value === "number" && Number.isFinite(value) ? value : null;
  if (v === null) return null;
  if (v <= PM25_THRESHOLDS.good) return "좋음";
  if (v <= PM25_THRESHOLDS.moderate) return "보통";
  if (v <= PM25_THRESHOLDS.bad) return "나쁨";
  return "매우 나쁨";
}

/** 등급별 한마디 (시니어께 그대로 읽어 드릴 말) */
export function pm25Advice(grade) {
  if (grade === "좋음") return "공기 깨끗하니 환기와 산책에 좋아요";
  if (grade === "보통") return "야외 활동에 무난해요";
  if (grade === "나쁨") return "외출할 때 KF80 이상 마스크를 쓰세요";
  if (grade === "매우 나쁨") return "외출을 줄이고 KF94 마스크를 꼭 쓰세요";
  return "";
}

/** Open-Meteo 대기질 응답 → { pm25, grade, advice, time } (수치 없으면 null) */
export function normalizeAirQuality(raw, cityKey) {
  const cur = raw && raw.current;
  if (!cur || typeof cur.pm2_5 !== "number" || !Number.isFinite(cur.pm2_5)) return null;
  const key = CITY_COORDS[cityKey] ? cityKey : DEFAULT_CITY;
  const pm25 = Math.round(cur.pm2_5 * 10) / 10;
  const grade = pm25Grade(pm25);
  return {
    cityKey: key,
    city: CITY_COORDS[key].label,
    pm25: pm25,
    unit: "㎍/㎥",
    grade: grade,
    advice: pm25Advice(grade),
    time: typeof cur.time === "string" ? cur.time : "",
    fetchedAt: new Date().toISOString()
  };
}

const AIR_CACHE_TTL_MS = 10 * 60 * 1000; // 날씨와 같은 10분 캐시 (pm2_5 값도 함께 캐싱)
const airCache = new Map();

export function clearWeatherCache() {
  weatherCache.clear();
  airCache.clear();
}

/** Open-Meteo 대기질 호출. 실패하면 null (날씨는 그대로 동작하는 안전 폴백). */
export async function fetchAirQuality(cityKey) {
  const key = CITY_COORDS[cityKey] ? cityKey : DEFAULT_CITY;
  const coord = CITY_COORDS[key];

  const cached = airCache.get(key);
  if (cached && Date.now() - cached.at < AIR_CACHE_TTL_MS) return cached.data;

  const url =
    AIR_QUALITY_ENDPOINT +
    "?latitude=" + coord.lat +
    "&longitude=" + coord.lon +
    "&current=pm2_5" +
    "&timezone=Asia%2FSeoul";

  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 5000);
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    if (!res || !res.ok) throw new Error("Open-Meteo Air Quality HTTP " + (res ? res.status : "no response"));
    const raw = await res.json();
    const data = normalizeAirQuality(raw, key);
    if (!data) throw new Error("대기질 응답에 pm2_5 값이 없습니다");
    airCache.set(key, { at: Date.now(), data: data });
    return data;
  } catch (err) {
    console.warn("[말벗 배움터] 초미세먼지 조회 실패:", err && err.message ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Open-Meteo 호출. 실패하면 null (안전 폴백). */
export async function fetchWeather(cityKey) {
  const key = CITY_COORDS[cityKey] ? cityKey : DEFAULT_CITY;
  const coord = CITY_COORDS[key];

  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.at < WEATHER_CACHE_TTL_MS) return cached.data;

  const url =
    WEATHER_ENDPOINT +
    "?latitude=" + coord.lat +
    "&longitude=" + coord.lon +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
    "&timezone=Asia%2FSeoul&forecast_days=1";

  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 6000);
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    if (!res || !res.ok) throw new Error("Open-Meteo HTTP " + (res ? res.status : "no response"));
    const raw = await res.json();
    const data = normalizeWeather(raw, key);
    if (!data) throw new Error("Open-Meteo 응답에 기온 정보가 없습니다");
    weatherCache.set(key, { at: Date.now(), data: data });
    return data;
  } catch (err) {
    console.warn("[말벗 배움터] 오늘 날씨 조회 실패:", err && err.message ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 초미세먼지 수치 표기 (8 / 0.4 처럼 군더더기 없이) */
export function pm25Text(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}

/** 날씨와 초미세먼지를 함께 받아 온다 (두 조회를 나란히, 서로 기다리지 않는다) */
export async function fetchWeatherWithAir(cityKey) {
  const key = CITY_COORDS[cityKey] ? cityKey : DEFAULT_CITY;
  const both = await Promise.all([fetchWeather(key), fetchAirQuality(key)]);
  const weather = both[0];
  const air = both[1];
  if (!weather) return null;
  return Object.assign({}, weather, {
    pm25: air ? air.pm25 : null,
    pm25Grade: air ? air.grade : null,
    pm25Advice: air ? air.advice : "",
    pm25Unit: air ? air.unit : "",
    airTime: air ? air.time : ""
  });
}

/** Gemini 에 넘길 참고 자료 문장 */
export function weatherBrief(w) {
  if (!w) return "";
  const t = w.time ? w.time.replace("T", " ") : "";
  const lines = [
    "[실시간 날씨 자료 — 기상·대기질 서비스(Open-Meteo)에서 방금 조회한 실제 값]",
    "- 지역: " + w.city + (w.cityKey === DEFAULT_CITY && !w.explicit ? " (경기도 광명시, 서울 남서쪽 인근)" : ""),
    "- 조회 시각: " + (t ? t + " (한국 시간)" : "방금"),
    "- 지금 기온: " + w.temperature + "도" + (w.feelsLike !== null ? " (체감 " + w.feelsLike + "도)" : ""),
    "- 오늘 최저 " + (w.min !== null ? w.min : "?") + "도 / 최고 " + (w.max !== null ? w.max : "?") + "도",
    "- 강수확률: " + (w.rainChance !== null ? w.rainChance + "%" : "자료 없음"),
    "- 하늘 상태: " + w.sky,
    "- 습도: " + (w.humidity !== null ? w.humidity + "%" : "자료 없음")
  ];
  if (typeof w.pm25 === "number" && Number.isFinite(w.pm25)) {
    lines.push(
      "- 초미세먼지(PM2.5): " + pm25Text(w.pm25) + " ㎍/㎥ — " + (w.pm25Grade || pm25Grade(w.pm25)) +
      (w.pm25Advice ? " (" + w.pm25Advice + ")" : "") +
      (w.airTime ? " / 대기질 조회 시각 " + String(w.airTime).replace("T", " ") : "")
    );
  }
  return lines.join("\n");
}

/** 날씨 자료가 있을 때만 시스템 프롬프트에 덧붙이는 지시 */
export function weatherInstruction(w) {
  if (!w) return "";
  return [
    "",
    "[오늘 날씨는 실제로 조회한 자료가 함께 있습니다]",
    "- 위 [실시간 날씨 자료]는 방금 기상 서비스에서 받은 실제 값입니다. 규칙 8과 달리, 이 숫자를 그대로 사용해 오늘 날씨를 바로 읽어 주세요.",
    "- 답변 첫 줄 제목에 어느 지역 기준인지 꼭 밝히세요. 예: '" + w.city + " 오늘 날씨, 지금 " + Math.round(w.temperature) + "도'",
    "- 기온은 소수점을 빼고 '5도'처럼 읽습니다(4.6도는 5도). 최저·최고 기온과 강수확률도 함께 알려 주세요.",
    "- 비나 눈이 올 것 같으면 우산이나 미끄러운 길을 조심하라고 따뜻하게 당부하세요. 맑으면 외출하기 좋다고 알려 주세요.",
    "- 자료에 없는 시간대별 예보나 내일 날씨는 지어내지 말고, 아래 버튼이나 네이버 날씨에서 확인하도록 안내하세요."
  ]
    .concat(
      typeof w.pm25 === "number" && Number.isFinite(w.pm25)
        ? [
            "- [실시간 날씨 자료]에 초미세먼지(PM2.5)가 있으면 수치(" + pm25Text(w.pm25) + " ㎍/㎥)와 등급(" + (w.pm25Grade || pm25Grade(w.pm25)) + ")을 한 줄로 꼭 함께 알려 주세요. 빠뜨리지 마세요.",
            "- 초미세먼지는 '초미세먼지 ' + 숫자 + ' 마이크로그램, ' + 등급 처럼 쉽게 읽어 주세요. 등급은 좋음·보통·나쁨·매우 나쁨 중 하나입니다.",
            "- '나쁨'이면 KF80 이상 마스크를 권하고, '매우 나쁨'이면 외출을 줄이고 마스크를 꼭 쓰라고 따뜻하게 당부하세요.",
            "- 미세먼지(PM10)는 자료에 없고 알려 줄 필요도 없습니다. PM10 수치를 지어내거나 따로 덧붙이지 마세요."
          ]
        : ["- 이번 자료에는 초미세먼지 수치가 없습니다. 초미세먼지 숫자를 지어내지 말고, 궁금하면 네이버 날씨에서 확인하도록 안내하세요."]
    )
    .join("\n");
}

/* ============================================================
   2) 대답에 따라 누를 수 있는 파란색 바로가기 버튼
   ============================================================ */

export const ACTION_LINKS = {
  weather: { label: "🌤️ 네이버 날씨 바로 보기", url: "https://weather.naver.com/" },
  train: { label: "🚆 레츠코레일 바로가기", url: "https://www.letskorail.com/" },
  map: { label: "🗺️ 네이버 지도 열기", url: "https://map.naver.com/" },
  kakao: { label: "💬 카카오톡 도움말", url: "https://cs.kakao.com/helps?service=8" },
  phishing: { label: "🛡️ 경찰청 사이버수사국 안내", url: "https://ecrm.police.go.kr/" },
  gov: { label: "🏛️ 정부24 바로가기", url: "https://www.gov.kr/" }
};

const ACTION_RULES = [
  { key: "weather", test: WEATHER_PATTERN },
  { key: "train", test: /기차|ktx|itx|코레일|열차|승차권|예매|무궁화|새마을|전철|역에서|용산역|서울역/i },
  { key: "map", test: /병원|약국|의원|보건소|지도|길\s*찾|길찾기|버스|지하철|정류장|주소|위치|찾아가|가는\s*길|택시/i },
  { key: "kakao", test: /카카오톡|카톡|사진|보내기|전송|단톡|이모티콘|영상통화|답장/i },
  { key: "gov", test: /정부|민원|복지|수당|기초연금|주민센터|신청|서류|정부24|보조금|지원금|연금/i },
  { key: "phishing", test: /보이스피싱|스미싱|피싱|사기|수상한|모르는\s*번호|출처\s*모를|링크/ }
];

/**
 * 질문에 맞는 바로가기 버튼을 고른다. (최대 3개)
 * 보이스피싱이 걸리면 신고 안내를 맨 앞에 둔다.
 */
export function buildActions(message) {
  const q = String(message || "");
  const picked = [];
  ACTION_RULES.forEach(function (rule) {
    if (rule.test.test(q) && picked.indexOf(rule.key) === -1) picked.push(rule.key);
  });
  const phishingAt = picked.indexOf("phishing");
  if (phishingAt > 0) {
    picked.splice(phishingAt, 1);
    picked.unshift("phishing");
  }
  return picked.slice(0, 3).map(function (key) {
    return { label: ACTION_LINKS[key].label, url: ACTION_LINKS[key].url };
  });
}

/* ---------- 도우미 ---------- */
function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  if (typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
  }
  if (typeof res.status === "function" && typeof res.json === "function") {
    res.status(statusCode).json(payload);
    return;
  }
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  // Vercel은 JSON 본문을 미리 파싱해 req.body 에 넣어 준다.
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  if (typeof req.body === "string") {
    try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve({}); }
  }
  return new Promise(function (resolve) {
    let raw = "";
    req.on("data", function (chunk) {
      raw += chunk;
      if (raw.length > 100000) raw = raw.slice(0, 100000); // 폭주 방지
    });
    req.on("end", function () {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); }
    });
    req.on("error", function () { resolve({}); });
  });
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter(function (h) { return h && (h.role === "user" || h.role === "model"); })
    .map(function (h) {
      return {
        role: h.role === "model" ? "model" : "user",
        parts: [{ text: String(h.content || "").slice(0, 800) }]
      };
    })
    .filter(function (h) { return h.parts[0].text.trim().length > 0; })
    .slice(-8);
}

/* ---------- Gemini 호출 ---------- */
async function askGemini(message, history, apiKey, extraInstruction, weatherBlock, systemPrompt) {
  const url = GEMINI_ENDPOINT + "/" + encodeURIComponent(DEFAULT_MODEL) + ":generateContent";
  const userParts = [];
  if (weatherBlock) userParts.push({ text: weatherBlock });
  userParts.push({ text: message });

  const body = {
    systemInstruction: { parts: [{ text: (systemPrompt || SYSTEM_PROMPT) + (extraInstruction || "") }] },
    contents: sanitizeHistory(history).concat([{ role: "user", parts: userParts }]),
    generationConfig: {
      temperature: 0.65,
      topP: 0.95,
      maxOutputTokens: 1024
    },
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_ONLY_HIGH" },
      { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_ONLY_HIGH" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_ONLY_HIGH" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_ONLY_HIGH" }
    ]
  };

  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 25000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!res.ok) {
      const detail = await res.text().catch(function () { return ""; });
      const err = new Error("Gemini HTTP " + res.status);
      err.status = res.status;
      err.detail = detail.slice(0, 500);
      throw err;
    }

    const data = await res.json();
    const candidate = data && data.candidates && data.candidates[0];
    const parts = candidate && candidate.content && candidate.content.parts;
    const text = Array.isArray(parts)
      ? parts.map(function (p) { return p.text || ""; }).join("").trim()
      : "";
    if (!text) {
      const err = new Error("Gemini returned no text");
      err.status = 502;
      throw err;
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- 핸들러 ---------- */
export default async function handler(req, res) {
  const method = (req.method || "GET").toUpperCase();
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();

  if (method === "OPTIONS") {
    if (typeof res.setHeader === "function") {
      res.setHeader("Allow", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }
    res.statusCode = 204;
    res.end("");
    return;
  }

  if (method === "GET") {
    sendJson(res, 200, {
      ok: true,
      mode: apiKey ? "live" : "demo",
      model: apiKey ? DEFAULT_MODEL : null,
      service: "말벗 배움터",
      version: APP_VERSION,
      features: ["live-weather", "live-pm25", "action-links", "easy-notice", "kiosk-order", "phishing-training", "success-card", "favorite-drills"]
    });
    return;
  }

  if (method !== "POST") {
    if (typeof res.setHeader === "function") res.setHeader("Allow", "GET, POST, OPTIONS");
    sendJson(res, 405, { ok: false, error: "method_not_allowed", message: "GET 또는 POST만 사용할 수 있습니다." });
    return;
  }

  const body = await readBody(req);
  const message = String((body && body.message) || "").trim();
  const noticeTask = isNoticeTask(body && body.task);
  const maxLength = noticeTask ? 2000 : 1000; // 안내문은 길어서 조금 더 받는다

  if (!message) {
    sendJson(res, 400, {
      ok: false,
      error: "empty_message",
      message: noticeTask
        ? "안내문이 비어 있습니다. 붙여넣거나 말로 적어 주세요."
        : "말씀이 비어 있습니다. 하고 싶은 말을 적어 주세요.",
      actions: []
    });
    return;
  }
  if (message.length > maxLength) {
    sendJson(res, 413, {
      ok: false,
      error: "message_too_long",
      message: noticeTask
        ? "안내문이 너무 깁니다. 필요한 부분만 나누어 넣어 주세요."
        : "말씀이 너무 깁니다. 짧게 나누어 물어봐 주세요.",
      actions: []
    });
    return;
  }

  // 질문에 맞는 파란색 바로가기 버튼 (실시간 답변·시연 모드 모두 함께 보낸다)
  const actions = noticeTask ? [] : buildActions(message);

  // 키가 없으면 시연 모드로 우아하게 안내 (화면은 내장 데모 답변 사용)
  if (!apiKey) {
    sendJson(res, 200, {
      mode: "demo",
      reply: DEMO_NOTICE,
      reason: "missing_api_key",
      task: noticeTask ? NOTICE_TASK : "chat",
      model: null,
      actions: actions
    });
    return;
  }

  /* ---------- 종이 안내문 쉬운 말 통역 (task: "notice") ---------- */
  if (noticeTask) {
    try {
      const reply = await askGemini(
        NOTICE_INSTRUCTION + "\n\n[안내문]\n" + message,
        [],
        apiKey,
        "",
        "",
        NOTICE_SYSTEM_PROMPT
      );
      sendJson(res, 200, {
        mode: "live",
        reply: reply,
        task: NOTICE_TASK,
        model: DEFAULT_MODEL,
        actions: []
      });
    } catch (err) {
      console.error("[말벗 배움터] 안내문 정리 실패:", err && err.message, err && err.detail ? err.detail : "");
      const status = err && err.status ? err.status : 500;
      sendJson(res, 200, {
        mode: "demo",
        reply: DEMO_NOTICE,
        reason:
          status === 429 ? "rate_limited" :
          status === 400 || status === 403 ? "invalid_api_key_or_request" :
          err && err.name === "AbortError" ? "timeout" : "upstream_error",
        task: NOTICE_TASK,
        model: null,
        actions: []
      });
    }
    return;
  }

  // 날씨를 묻는 말이면 오늘 실제 날씨를 먼저 받아 둔다 (실패하면 null → 기존 안내로 폴백)
  let weather = null;
  if (isWeatherQuestion(message)) {
    const detected = detectCity(message);
    const cityKey = detected || DEFAULT_CITY;
    const fetched = await fetchWeatherWithAir(cityKey);
    // 캐시된 자료를 건드리지 않도록 복사본에 '질문에 지역이 있었는지'를 붙인다.
    if (fetched) weather = Object.assign({}, fetched, { explicit: detected !== null });
  }

  try {
    const reply = await askGemini(
      message,
      body && body.history,
      apiKey,
      weatherInstruction(weather),
      weather ? weatherBrief(weather) : ""
    );
    sendJson(res, 200, {
      mode: "live",
      reply: reply,
      model: DEFAULT_MODEL,
      actions: actions,
      weather: weather
        ? {
            city: weather.city,
            temperature: weather.temperature,
            min: weather.min,
            max: weather.max,
            rainChance: weather.rainChance,
            sky: weather.sky,
            time: weather.time,
            pm25: weather.pm25,
            pm25Grade: weather.pm25Grade,
            pm25Unit: weather.pm25Unit,
            airTime: weather.airTime
          }
        : null
    });
  } catch (err) {
    console.error("[말벗 배움터] Gemini 호출 실패:", err && err.message, err && err.detail ? err.detail : "");
    const status = err && err.status ? err.status : 500;
    const reason =
      status === 429 ? "rate_limited" :
      status === 400 || status === 403 ? "invalid_api_key_or_request" :
      status === 404 ? "model_not_found" :
      err && err.name === "AbortError" ? "timeout" : "upstream_error";
    // 화면이 데모 답변으로 넘어갈 수 있도록 200 + mode:"demo" 로 응답한다.
    sendJson(res, 200, {
      mode: "demo",
      reply: DEMO_NOTICE,
      reason: reason,
      model: null,
      actions: actions
    });
  }
}
