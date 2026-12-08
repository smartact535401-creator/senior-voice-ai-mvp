/**
 * api/chat.js 동작 테스트 — 외부 라이브러리 없이 Node.js만으로 실행
 *   npm test   (또는 node test/chat.test.mjs)
 *
 * 확인 항목
 *  1) GET  → 200, mode "demo" (API 키 미설정)
 *  2) POST 정상 질문 → 200, mode "demo", reason "missing_api_key"
 *  3) POST 빈 문장 → 400
 *  4) POST 너무 긴 문장 → 413
 *  5) PUT  → 405
 *  6) 시스템 프롬프트에 보이스피싱 안전 수칙이 들어 있는지
 */
import assert from "node:assert/strict";
import handler, { SYSTEM_PROMPT } from "../api/chat.js";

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

let passed = 0;
function ok(name) {
  passed += 1;
  console.log("  ✓ " + name);
}

async function run() {
  console.log("말벗 배움터 — api/chat.js 테스트\n");

  // 1) GET 상태 확인
  {
    const res = mockRes();
    await handler({ method: "GET" }, res);
    assert.equal(res.statusCode, 200, "GET은 200이어야 합니다");
    assert.equal(res.body.ok, true);
    assert.equal(res.body.mode, "demo");
    ok("GET /api/chat → 200, mode=demo (키 없음)");
  }

  // 2) POST 정상 질문
  {
    const res = mockRes();
    await handler({ method: "POST", body: { message: "글자 크게 하는 법 알려줘" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, "demo");
    assert.equal(res.body.reason, "missing_api_key");
    assert.ok(typeof res.body.reply === "string" && res.body.reply.length > 0);
    ok("POST 정상 질문 → 200, mode=demo, reason=missing_api_key");
  }

  // 3) 빈 문장
  {
    const res = mockRes();
    await handler({ method: "POST", body: { message: "   " } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "empty_message");
    ok("POST 빈 문장 → 400 empty_message");
  }

  // 4) 너무 긴 문장
  {
    const res = mockRes();
    await handler({ method: "POST", body: { message: "가".repeat(1200) } }, res);
    assert.equal(res.statusCode, 413);
    assert.equal(res.body.error, "message_too_long");
    ok("POST 1,200자 → 413 message_too_long");
  }

  // 5) 허용하지 않는 메서드
  {
    const res = mockRes();
    await handler({ method: "PUT" }, res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.body.error, "method_not_allowed");
    ok("PUT → 405 method_not_allowed");
  }

  // 6) 시스템 프롬프트 안전 수칙
  {
    assert.match(SYSTEM_PROMPT, /보이스피싱/);
    assert.match(SYSTEM_PROMPT, /112/);
    assert.match(SYSTEM_PROMPT, /3~4단계/);
    ok("시스템 프롬프트에 보이스피싱·112·3~4단계 규칙 포함");
  }

  console.log("\n결과: " + passed + "/6 통과");
}

run().catch(function (err) {
  console.error("\n✗ 테스트 실패:", err.message);
  process.exitCode = 1;
});
