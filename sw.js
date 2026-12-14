/* ============================================================
   말벗 배움터 — 서비스 워커 (v1.4.0)
   원칙
   1) 화면 뼈대(HTML·CSS·JS·아이콘)만 가볍게 캐시해, 전파가 약해도 화면이 열린다.
   2) /api/ 요청은 절대 캐시하지 않는다. AI 답변·날씨는 언제나 네트워크 직통.
   3) 화면·스크립트·스타일 모두 network-first — 새로 배포하면 구버전 화면이 남지 않는다.
      (인터넷이 끊기면 캐시에 담아 둔 화면 뼈대로 연다)
   ============================================================ */

const CACHE_VERSION = "malbeot-v1.4.0";
const SHELL_URLS = [
  "/",
  "/styles.css",
  "/app.js",
  "/practice.js",
  "/manifest.json",
  "/assets/logo.png",
  "/assets/icon-192.png",
  "/assets/icon-512.png",
  "/assets/icon-512-maskable.png"
];

/* ---------- 설치: 화면 뼈대 미리 담기 ---------- */
self.addEventListener("install", function (event) {
  event.waitUntil(
    (async function () {
      const cache = await caches.open(CACHE_VERSION);
      // 한 파일이 없어도 설치는 끝까지 간다 (addAll 은 하나만 실패해도 전부 취소됨)
      await Promise.all(
        SHELL_URLS.map(function (url) {
          return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
        })
      );
      await self.skipWaiting();
    })()
  );
});

/* ---------- 활성화: 예전 캐시 정리 ---------- */
self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      const names = await caches.keys();
      await Promise.all(
        names.map(function (name) {
          if (name !== CACHE_VERSION) return caches.delete(name);
          return undefined;
        })
      );
      await self.clients.claim();
    })()
  );
});

/* ---------- 요청 가로채기 ---------- */
self.addEventListener("fetch", function (event) {
  const request = event.request;

  // GET 만 다룬다
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }

  // 다른 사이트(외부 API 등)는 브라우저에 그대로 맡긴다
  if (url.origin !== self.location.origin) return;

  // [중요] /api/ 는 캐시 금지 — 네트워크 직통
  if (url.pathname.indexOf("/api/") === 0) return;

  const accept = request.headers.get("accept") || "";
  const wantsHTML =
    request.mode === "navigate" ||
    request.destination === "document" ||
    accept.indexOf("text/html") !== -1;

  if (wantsHTML) {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(networkFirstStatic(request));
});

/* ---------- HTML: 네트워크 먼저, 실패하면 캐시 ---------- */
async function networkFirst(request) {
  const cache = await caches.open(CACHE_VERSION);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch (e) {
    const cached = (await cache.match(request)) || (await cache.match("/")) || (await cache.match("/index.html"));
    if (cached) return cached;
    return new Response(
      "<!DOCTYPE html><html lang=\"ko\"><meta charset=\"utf-8\"><title>말벗 배움터</title>" +
        "<body style=\"font-family:sans-serif;padding:2rem;line-height:1.7;font-size:20px\">" +
        "<h1>말벗 배움터</h1><p>인터넷 연결이 잠시 끊겼습니다. 연결을 확인한 뒤 다시 열어 주세요.</p></body></html>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

/* ---------- 그림·스타일·스크립트: 네트워크 먼저, 실패하면 캐시 ---------- */
/* (캐시를 먼저 주면 새로 배포해도 예전 app.js·styles.css 가 한 번은 보이므로 네트워크를 먼저 본다) */
async function networkFirstStatic(request) {
  const cache = await caches.open(CACHE_VERSION);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch (e) {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response("", { status: 504, statusText: "offline" });
  }
}

/* ---------- 페이지에서 새로 고침을 요청할 때 ---------- */
self.addEventListener("message", function (event) {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});
