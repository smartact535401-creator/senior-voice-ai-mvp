/**
 * /api/chat — Vercel Serverless Function (Node.js 런타임, ESM)
 *
 * POST { message: string, history?: [{role:'user'|'model', content:string}] }
 *  → GEMINI_API_KEY 가 있으면 Google Gemini(gemini-3.5-flash-lite)에게 물어보고
 *    { mode: "live", reply: "...", model } 을 돌려준다.
 *  → 키가 없거나 호출이 실패하면 { mode: "demo", reply: "...", reason } 을 돌려주고,
 *    화면(app.js)은 내장된 시니어 맞춤 데모 답변으로 자동 전환한다.
 *
 * GET  → { ok: true, mode: "live" | "demo", model }  (화면의 연결 상태 배지용)
 */

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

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
  "10. 어르신을 '어르신' 또는 '고객님'으로 부르고, 아이처럼 대하지 않습니다."
].join("\n");

const DEMO_NOTICE =
  "지금은 시연 모드입니다. AI 열쇠(API 키)를 넣으면 실제 AI 선생님이 답합니다. " +
  "아래 준비된 답변으로 안내해 드릴게요.";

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
async function askGemini(message, history, apiKey) {
  const url = GEMINI_ENDPOINT + "/" + encodeURIComponent(DEFAULT_MODEL) + ":generateContent";
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: sanitizeHistory(history).concat([
      { role: "user", parts: [{ text: message }] }
    ]),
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
      service: "말벗 배움터"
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

  if (!message) {
    sendJson(res, 400, {
      ok: false,
      error: "empty_message",
      message: "말씀이 비어 있습니다. 하고 싶은 말을 적어 주세요."
    });
    return;
  }
  if (message.length > 1000) {
    sendJson(res, 413, {
      ok: false,
      error: "message_too_long",
      message: "말씀이 너무 깁니다. 짧게 나누어 물어봐 주세요."
    });
    return;
  }

  // 키가 없으면 시연 모드로 우아하게 안내 (화면은 내장 데모 답변 사용)
  if (!apiKey) {
    sendJson(res, 200, {
      mode: "demo",
      reply: DEMO_NOTICE,
      reason: "missing_api_key",
      model: null
    });
    return;
  }

  try {
    const reply = await askGemini(message, body && body.history, apiKey);
    sendJson(res, 200, { mode: "live", reply: reply, model: DEFAULT_MODEL });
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
      model: null
    });
  }
}
