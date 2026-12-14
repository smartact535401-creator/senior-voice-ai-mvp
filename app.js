/* ============================================================
   말벗 배움터 — 프론트엔드 앱
   - 음성 인식(Web Speech API, ko-KR) + 음성 출력(TTS, rate 0.92)
   - /api/chat 호출, 키가 없거나 실패하면 내장 데모 엔진으로 자동 전환
   ============================================================ */

(function () {
  "use strict";

  /* ---------- 버전 ---------- */
  const APP_VERSION = "1.4.0"; // 화면 표시·서비스 워커 캐시 이름과 함께 올린다

  /* ---------- 요소 ---------- */
  const html = document.documentElement;
  const micBtn = document.getElementById("micBtn");
  const micLabel = document.getElementById("micLabel");
  const listenPanel = document.getElementById("listenPanel");
  const listenText = document.getElementById("listenText");
  const voiceNotice = document.getElementById("voiceNotice");
  const autoReadToggle = document.getElementById("autoReadToggle");
  const autoReadState = document.getElementById("autoReadState");
  const modeBadge = document.getElementById("modeBadge");
  const chatLog = document.getElementById("chatLog");
  const askForm = document.getElementById("askForm");
  const askInput = document.getElementById("askInput");
  const clearBtn = document.getElementById("clearBtn");
  const fontButtons = Array.from(document.querySelectorAll(".chip[data-font]"));
  const installBtn = document.getElementById("installBtn");
  const versionChip = document.getElementById("versionChip");
  const footerVersion = document.getElementById("footerVersion");

  /* ---------- 상태 ---------- */
  const state = {
    font: "normal",
    autoRead: true,
    listening: false,
    busy: false,
    mode: "demo", // demo | live
    history: [], // {role:'user'|'model', content}
    recognition: null,
    speakingBtn: null,
  };

  /* ---------- 저장된 설정 복원 ---------- */
  try {
    const savedFont = localStorage.getItem("malbut.font");
    if (savedFont && ["normal", "large", "xlarge"].includes(savedFont)) state.font = savedFont;
    const savedRead = localStorage.getItem("malbut.autoRead");
    if (savedRead === "off") state.autoRead = false;
  } catch (e) { /* 저장소를 쓸 수 없어도 동작에는 문제 없음 */ }
  applyFont(state.font);
  applyAutoRead();

  /* ---------- 글자 크기 ---------- */
  function applyFont(size) {
    state.font = size;
    html.setAttribute("data-font", size);
    fontButtons.forEach(function (btn) {
      btn.setAttribute("aria-pressed", btn.dataset.font === size ? "true" : "false");
    });
    try { localStorage.setItem("malbut.font", size); } catch (e) {}
  }
  fontButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      applyFont(btn.dataset.font);
      announce("글자 크기를 " + btn.textContent.trim() + "(으)로 바꿨습니다.");
    });
  });

  /* ---------- 자동 읽어주기 ---------- */
  function applyAutoRead() {
    autoReadToggle.setAttribute("aria-checked", state.autoRead ? "true" : "false");
    autoReadState.textContent = state.autoRead ? "켜짐" : "꺼짐";
    try { localStorage.setItem("malbut.autoRead", state.autoRead ? "on" : "off"); } catch (e) {}
  }
  autoReadToggle.addEventListener("click", function () {
    state.autoRead = !state.autoRead;
    applyAutoRead();
    if (!state.autoRead) stopSpeaking();
    announce(state.autoRead ? "자동 읽어주기를 켰습니다." : "자동 읽어주기를 껐습니다.");
  });

  /* ---------- 버전 표시 ---------- */
  function applyVersion(serverVersion) {
    const shown = "v" + APP_VERSION;
    if (versionChip) {
      versionChip.textContent = shown;
      versionChip.title = serverVersion && serverVersion !== APP_VERSION
        ? "화면은 v" + APP_VERSION + " · 서버는 v" + serverVersion + " (새로 고치면 최신으로 바뀝니다)"
        : "앱 버전 " + shown;
    }
    if (footerVersion) footerVersion.textContent = "말벗 배움터 " + shown;
  }
  applyVersion(null);

  /* ---------- 연결 상태 배지 ---------- */
  function setBadge(mode) {
    state.mode = mode;
    modeBadge.classList.remove("badge-demo", "badge-live", "badge-off");
    if (mode === "live") {
      modeBadge.classList.add("badge-live");
      modeBadge.textContent = "AI 실시간 연결";
      modeBadge.title = "Gemini AI가 실시간으로 답하고 있습니다.";
    } else {
      modeBadge.classList.add("badge-demo");
      modeBadge.textContent = "시연 모드";
      modeBadge.title = "AI 열쇠(API 키)가 없어 내장된 시연 답변으로 안내합니다.";
    }
  }

  function announce(text) {
    // 화면 낭독기용 짧은 안내 (오류 안내 문단 재사용)
    voiceNotice.hidden = false;
    voiceNotice.textContent = text;
    clearTimeout(announce._t);
    announce._t = setTimeout(function () { voiceNotice.hidden = true; }, 4000);
  }

  /* ---------- 대화 렌더링 ---------- */
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /** 답변 텍스트에서 마크다운 장식(** , ##, - 등)을 걷어냄 */
  function cleanText(text) {
    return String(text || "")
      .replace(/\r/g, "")
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/^#{1,4}\s*/gm, "")
      .replace(/^\s*[-*•]\s+/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  /** 번호 목록·문단·팁으로 나누어 HTML 생성 */
  function formatAnswer(text) {
    const lines = cleanText(text).split("\n");
    let html = "";
    let listOpen = false;
    let tipBuffer = [];

    function flushList() {
      if (listOpen) { html += "</ol>"; listOpen = false; }
    }
    function flushTip() {
      if (tipBuffer.length) {
        html += '<div class="tip">' + tipBuffer.map(escapeHtml).join("<br>") + "</div>";
        tipBuffer = [];
      }
    }

    lines.forEach(function (raw) {
      const line = raw.trim();
      if (!line) { flushList(); flushTip(); return; }
      const numbered = line.match(/^(\d{1,2})[.)]\s+(.*)$/);
      const isTip = /^(💡|✔|※|참고|도움말)/.test(line);

      if (isTip) {
        flushList();
        tipBuffer.push(line);
        return;
      }
      flushTip();
      if (numbered) {
        if (!listOpen) { html += "<ol>"; listOpen = true; }
        html += "<li>" + escapeHtml(numbered[2]) + "</li>";
      } else {
        flushList();
        html += "<p>" + escapeHtml(line) + "</p>";
      }
    });
    flushList();
    flushTip();
    return html || "<p>" + escapeHtml(text) + "</p>";
  }

  function addUserMessage(text) {
    const wrap = document.createElement("div");
    wrap.className = "msg msg-user";
    wrap.innerHTML =
      '<div class="bubble"><p><strong>나:</strong> ' + escapeHtml(text) + "</p></div>" +
      '<span class="msg-avatar" aria-hidden="true">🙋</span>';
    chatLog.appendChild(wrap);
    scrollChat();
  }

  function addAIMessage(text, opts) {
    opts = opts || {};
    const wrap = document.createElement("div");
    wrap.className = "msg msg-ai";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.innerHTML = formatAnswer(text);

    // 대답에 따라 누를 수 있는 파란색 바로가기 버튼
    renderActions(bubble, opts.actions);

    const speakBtn = document.createElement("button");
    speakBtn.type = "button";
    speakBtn.className = "speak-btn";
    speakBtn.innerHTML = '<span aria-hidden="true">🔊</span> 다시 듣기';
    speakBtn.addEventListener("click", function () {
      if (state.speakingBtn === speakBtn) { stopSpeaking(); return; }
      speak(bubbleText(bubble), speakBtn);
    });

    bubble.appendChild(speakBtn);
    wrap.innerHTML = '<span class="msg-avatar" aria-hidden="true">👩‍🏫</span>';
    wrap.appendChild(bubble);
    chatLog.appendChild(wrap);
    scrollChat();

    if (state.autoRead && opts.autoRead !== false) speak(bubbleText(bubble), speakBtn);
  }

  /** 주소는 https·http만 허용 (이상한 주소는 버튼을 만들지 않음) */
  function safeUrl(url) {
    try {
      const parsed = new URL(String(url || ""));
      if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
    } catch (e) { /* 잘못된 주소 */ }
    return null;
  }

  /** AI 말풍선 안에 파란색 바로가기 버튼을 붙인다 */
  function renderActions(bubble, actions) {
    if (!Array.isArray(actions) || !actions.length) return;
    const usable = actions
      .filter(function (a) { return a && a.label && safeUrl(a.url); })
      .slice(0, 3);
    if (!usable.length) return;

    const box = document.createElement("div");
    box.className = "action-links";
    usable.forEach(function (a) {
      const link = document.createElement("a");
      link.className = "action-link-btn";
      link.href = safeUrl(a.url);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = a.label;
      link.setAttribute("aria-label", a.label + " (새 창에서 열립니다)");
      box.appendChild(link);
    });
    bubble.appendChild(box);
  }

  /** 서버가 버튼을 주지 않았을 때(시연 모드 등) 화면에서 직접 고르는 바로가기 */
  const LOCAL_ACTION_RULES = [
    { test: /날씨|기온|우산|비가|비는|비를|비\s*소식|비\s*오|비\s*와|눈이|눈\s*오|눈\s*와|추워|추운|춥|더워|더운|덥|한파|폭염|미세먼지|강수|예보/, label: "🌤️ 네이버 날씨 바로 보기", url: "https://weather.naver.com/" },
    { test: /기차|ktx|itx|코레일|열차|승차권|예매/i, label: "🚆 레츠코레일 바로가기", url: "https://www.letskorail.com/" },
    { test: /병원|약국|의원|보건소|지도|길\s*찾|길찾기|버스|지하철|정류장|주소|위치|찾아가|가는\s*길|택시/, label: "🗺️ 네이버 지도 열기", url: "https://map.naver.com/" },
    { test: /카카오톡|카톡|사진|보내기|전송|단톡|이모티콘|영상통화|답장/, label: "💬 카카오톡 도움말", url: "https://cs.kakao.com/helps?service=8" },
    { test: /정부|민원|복지|수당|기초연금|주민센터|신청|서류|보조금|지원금|연금/, label: "🏛️ 정부24 바로가기", url: "https://www.gov.kr/" },
    { test: /보이스피싱|스미싱|피싱|사기|수상한|모르는\s*번호|출처\s*모를|링크/, label: "🛡️ 경찰청 사이버수사국 안내", url: "https://ecrm.police.go.kr/" }
  ];

  function localActions(message) {
    const q = String(message || "");
    const picked = LOCAL_ACTION_RULES.filter(function (r) { return r.test.test(q); });
    if (!picked.length) return [];
    const phishing = picked.filter(function (r) { return r.label.indexOf("경찰청") !== -1; });
    const rest = picked.filter(function (r) { return r.label.indexOf("경찰청") === -1; });
    return phishing.concat(rest).slice(0, 3).map(function (r) {
      return { label: r.label, url: r.url };
    });
  }

  function bubbleText(bubble) {
    // 화면에 보이는 문장을 읽기 좋게 이어 붙임 (바로가기 버튼·다시 듣기 단추는 빼고 읽는다)
    return Array.from(bubble.children)
      .filter(function (el) {
        return !el.classList.contains("speak-btn") &&
          !el.classList.contains("action-links") &&
          !el.classList.contains("action-link-btn");
      })
      .map(function (el) {
        if (el.tagName === "OL") {
          return Array.from(el.children)
            .map(function (li, i) { return (i + 1) + "번. " + li.textContent.trim(); })
            .join(" ");
        }
        return el.textContent.trim();
      })
      .join(" ");
  }

  function addTyping() {
    const wrap = document.createElement("div");
    wrap.className = "msg msg-ai";
    wrap.id = "typingMsg";
    wrap.innerHTML =
      '<span class="msg-avatar" aria-hidden="true">👩‍🏫</span>' +
      '<div class="bubble"><span class="typing">선생님이 답을 준비하고 있어요 <i></i><i></i><i></i></span></div>';
    chatLog.appendChild(wrap);
    scrollChat();
  }
  function removeTyping() {
    const el = document.getElementById("typingMsg");
    if (el) el.remove();
  }

  function scrollChat() {
    requestAnimationFrame(function () { chatLog.scrollTop = chatLog.scrollHeight; });
  }

  /* ---------- 음성 출력 (TTS) ---------- */
  const ttsSupported = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  let koreanVoice = null;

  function pickKoreanVoice() {
    if (!ttsSupported) return;
    const voices = window.speechSynthesis.getVoices() || [];
    const korean = voices.filter(function (v) { return /^ko(-|_)?/i.test(v.lang) || /한국|Korean/i.test(v.name); });
    if (!korean.length) return;
    koreanVoice =
      korean.find(function (v) { return /Google/i.test(v.name); }) ||
      korean.find(function (v) { return /Heami|Microsoft/i.test(v.name); }) ||
      korean.find(function (v) { return v.default; }) ||
      korean[0];
  }
  if (ttsSupported) {
    pickKoreanVoice();
    window.speechSynthesis.addEventListener("voiceschanged", pickKoreanVoice);
  }

  function speak(text, btn) {
    if (!ttsSupported) { announce("이 브라우저에서는 소리 읽기를 쓸 수 없습니다."); return; }
    if (!text) return;
    stopSpeaking();
    const utter = new SpeechSynthesisUtterance(String(text).slice(0, 1200));
    utter.lang = "ko-KR";
    if (koreanVoice) utter.voice = koreanVoice;
    utter.rate = 0.92;   // 어르신이 듣기 좋은 또박또박한 속도
    utter.pitch = 1.0;
    utter.volume = 1.0;

    const finish = function () {
      if (btn) { btn.innerHTML = '<span aria-hidden="true">🔊</span> 다시 듣기'; }
      state.speakingBtn = null;
    };
    utter.onend = finish;
    utter.onerror = finish;

    if (btn) {
      btn.innerHTML = '<span aria-hidden="true">⏹</span> 읽는 중… (멈추기)';
      state.speakingBtn = btn;
    }
    window.speechSynthesis.speak(utter);
    // 일부 브라우저에서 첫 발화가 무시되는 경우를 막는 짧은 재시도
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
  }

  function stopSpeaking() {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    if (state.speakingBtn) {
      state.speakingBtn.innerHTML = '<span aria-hidden="true">🔊</span> 다시 듣기';
      state.speakingBtn = null;
    }
  }

  /* ---------- 음성 입력 (STT) ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let finalTranscript = "";

  function setListening(on) {
    state.listening = on;
    micBtn.classList.toggle("listening", on);
    micBtn.setAttribute("aria-pressed", on ? "true" : "false");
    micLabel.textContent = on ? "듣고 있어요 — 다시 누르면 멈춤" : "눌러서 말씀하세요";
    listenPanel.hidden = !on;
    if (on) listenText.textContent = "듣고 있어요… 또박또박 말씀하세요";
  }

  function startListening() {
    if (!SR) {
      announce("이 브라우저는 음성 인식을 지원하지 않습니다. 아래에 글자로 적어 주세요.");
      askInput.focus();
      return;
    }
    stopSpeaking();
    if (state.recognition) { try { state.recognition.abort(); } catch (e) {} }

    const rec = new SR();
    state.recognition = rec;
    rec.lang = "ko-KR";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    finalTranscript = "";

    rec.onstart = function () { setListening(true); };

    rec.onresult = function (event) {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalTranscript += res[0].transcript;
        else interim += res[0].transcript;
      }
      listenText.textContent = (finalTranscript || interim || "듣고 있어요…").trim();
    };

    rec.onerror = function (event) {
      const map = {
        "not-allowed": "마이크 사용을 허락해 주셔야 말로 물어볼 수 있습니다. 브라우저 주소창 옆 자물쇠에서 마이크를 허용해 주세요.",
        "service-not-allowed": "마이크 사용이 막혀 있습니다. 아래에 글자로 적어 주세요.",
        "no-speech": "잘 듣지 못했어요. 단추를 다시 누르고 조금 크게 말씀해 주세요.",
        "audio-capture": "마이크를 찾지 못했습니다. 마이크가 꽂혀 있는지 확인해 주세요.",
        "network": "인터넷 연결이 약해 음성 인식이 안 됩니다. 글로 적어 주세요.",
        "aborted": ""
      };
      if (map[event.error] !== "") announce(map[event.error] || "음성 인식에 문제가 있었습니다. 글로 적어 주세요.");
      setListening(false);
    };

    rec.onend = function () {
      setListening(false);
      const said = finalTranscript.trim();
      finalTranscript = "";
      if (said) ask(said, { via: "voice" });
    };

    try {
      rec.start();
      // 3초 안에 시작하지 않으면 안내 (일부 브라우저에서 권한창이 뜬 채 멈춤)
      setTimeout(function () {
        if (state.listening === false && !finalTranscript) { /* onstart에서 이미 처리 */ }
      }, 3000);
    } catch (e) {
      setListening(false);
      announce("음성 인식을 시작하지 못했습니다. 아래에 글자로 적어 주세요.");
    }
  }

  micBtn.addEventListener("click", function () {
    if (state.listening) {
      if (state.recognition) { try { state.recognition.stop(); } catch (e) {} }
      setListening(false);
      return;
    }
    startListening();
  });

  /* ---------- 내장 데모 엔진 ---------- */
  /* GEMINI_API_KEY가 없거나 API가 실패해도 시연이 끊기지 않도록
     시니어 맞춤 답변 20여 개를 키워드로 골라 즉시 돌려준다. */
  const DEMO = [
    {
      keys: ["글자", "글씨", "글꼴", "크게", "스마트폰", "휴대폰", "핸드폰", "폰", "설정"],
      title: "휴대폰 글자를 크게 바꾸는 방법",
      intro: "휴대폰마다 조금씩 다르지만, 대부분 비슷한 순서로 바꿀 수 있어요. 천천히 따라 해 보세요.",
      steps: [
        "홈 화면에서 톱니바퀴 모양의 '설정'을 눌러 주세요. 화면 위에서 아래로 쓸어내리면 나오기도 합니다.",
        "설정 목록에서 '디스플레이' 또는 '화면'을 찾아 눌러 주세요.",
        "'글자 크기'를 누르면 막대가 나옵니다. 동그라미를 오른쪽으로 밀면 글자가 커집니다.",
        "위쪽 '미리 보기'에서 확인하고, 뒤로 가기를 눌러 나오면 끝입니다."
      ],
      tip: "이 화면에서는 위쪽 '글자 크기 → 아주 크게'를 누르면 바로 커져요."
    },
    {
      keys: ["카카오톡", "카톡", "사진", "보내", "전송", "단톡"],
      title: "카카오톡으로 가족에게 사진 보내기",
      intro: "사진은 한 장만 보내도 마음이 전해집니다. 네 단계면 됩니다.",
      steps: [
        "카카오톡을 열고, 사진을 보낼 가족 이름이나 가족방을 눌러 대화방에 들어갑니다.",
        "아래쪽 입력창 왼쪽의 '+' 모양 단추를 눌러 주세요.",
        "'사진'을 누르면 휴대폰에 있는 사진들이 나옵니다. 보낼 사진을 한 번 눌러 주세요.",
        "오른쪽 위 '보내기' 또는 종이비행기 모양을 누르면 사진이 전송됩니다."
      ],
      tip: "사진을 잘못 보냈을 때는 보낸 사진을 길게 누르고 '삭제'를 고르면 됩니다."
    },
    {
      keys: ["답장", "이모티콘", "카톡 통화", "영상통화", "영상", "통화"],
      title: "카카오톡으로 답장하고 영상통화하기",
      intro: "받은 메시지에 답하는 방법과 얼굴 보며 통화하는 방법입니다.",
      steps: [
        "대화방에서 답하고 싶은 말풍선을 길게 누르면 '답장'이 나옵니다. 눌러 주세요.",
        "입력창에 '네, 잘 지내요'처럼 짧게 적고 오른쪽 '보내기'를 누릅니다.",
        "얼굴을 보며 이야기하려면 대화방 오른쪽 위의 전화기 모양을 누르고 '영상통화'를 고르세요.",
        "상대가 받으면 화면에 얼굴이 나옵니다. 끊을 때는 빨간 단추를 누릅니다."
      ],
      tip: "글씨 쓰기가 어려우면 입력창 옆 마이크 모양을 눌러 말로 보내셔도 됩니다."
    },
    {
      keys: ["ktx", "기차", "예매", "코레일", "승차권", "열차", "표"],
      title: "KTX 기차표 예매 순서",
      intro: "앱으로 하면 줄을 서지 않아도 됩니다. 다만 결제 전에 금액을 꼭 확인하세요.",
      steps: [
        "'코레일톡' 앱을 열고 아래쪽 '승차권 예매'를 눌러 주세요. 앱이 없으면 먼저 설치합니다.",
        "출발역과 도착역을 고릅니다. 예를 들어 출발 '광명', 도착 '남춘천'처럼 입력합니다.",
        "달력에서 가시는 날짜를 누르고, 시간표에서 원하는 기차를 고릅니다.",
        "좌석을 고른 뒤 '결제하기'를 누르면 예매가 끝납니다. 결제 화면에서 금액과 날짜를 꼭 확인하세요."
      ],
      tip: "어려우시면 역 창구에서 똑같이 예매하실 수 있습니다. '경로 할인'을 고르면 값이 내려가요."
    },
    {
      keys: ["버스", "지하철", "길찾기", "지도", "교통", "환승"],
      title: "버스·지하철 길 찾는 방법",
      intro: "지도 앱에 가고 싶은 곳만 적으면 알아서 길을 알려 줍니다.",
      steps: [
        "'네이버 지도'나 '카카오맵' 앱을 엽니다.",
        "위쪽 검색창에 가실 곳을 적고, 목록에서 맞는 곳을 누릅니다.",
        "아래쪽 '길찾기'를 누르고 버스 모양이나 지하철 모양을 고르세요.",
        "몇 번 버스를 타고 어디서 내리는지, 몇 정거장인지 순서대로 나옵니다."
      ],
      tip: "버스가 몇 분 뒤에 오는지는 정류장 이름을 검색하면 바로 나옵니다."
    },
    {
      keys: ["병원", "예약", "진료", "의원", "보건소"],
      title: "동네 병원 예약하는 방법",
      intro: "전화가 가장 쉽고 확실합니다. 급하지 않으면 전화로 하루 전에 예약해 두세요.",
      steps: [
        "병원 이름을 '네이버'에 검색하고 초록색 '전화' 단추를 누릅니다.",
        "'예약하려고 전화드렸습니다. 내일 오전에 볼 수 있을까요?'라고 말씀하세요.",
        "이름과 생년월일, 어디가 불편한지 짧게 말하면 됩니다.",
        "예약 시간과 병원 위치를 메모해 두고, 신분증과 복용 중인 약을 챙겨 가세요."
      ],
      tip: "앱 예약이 어려우면 병원에 '아들이 대신 예약해도 되나요'라고 물어보시면 됩니다."
    },
    {
      keys: ["복지", "복지관", "신청", "프로그램", "노인", "지원", "수당"],
      title: "복지관 프로그램과 복지 서비스 신청",
      intro: "가까운 복지관에 전화 한 번이면 어떤 도움을 받을 수 있는지 알 수 있어요.",
      steps: [
        "가까운 노인복지관이나 주민센터에 전화해 '어르신 프로그램이 있는지, 어떻게 신청하는지' 물어보세요.",
        "신청할 때는 신분증과 주민등록등본 정도만 있으면 됩니다. 없으면 직원이 알려 줍니다.",
        "신청서 글씨가 작으면 '대신 써 주세요'라고 부탁하셔도 괜찮습니다.",
        "기초연금·돌봄서비스처럼 어려운 일은 129(보건복지상담센터)에 전화하면 친절히 안내해 줍니다."
      ],
      tip: "광명시에는 시니어클럽과 노인종합복지관에서 일자리·여가 프로그램을 운영합니다. 한 곳에 전화해 물어보면 연결해 줍니다."
    },
    {
      keys: ["보이스피싱", "스미싱", "링크", "사기", "모르는 번호", "문자", "출처"],
      title: "모르는 번호로 링크 문자가 왔을 때",
      intro: "이럴 때는 누르지 않는 것이 가장 안전합니다. 순서대로 하세요.",
      steps: [
        "먼저 마음을 가라앉히세요. 문자에 있는 링크는 절대 누르지 않습니다.",
        "문자를 지우지 말고 그대로 두세요. 신고할 때 증거가 됩니다.",
        "가족에게 전화해 '이런 문자가 왔는데 혹시 보낸 거야?'라고 확인하세요.",
        "돈을 보내라거나 앱을 설치하라고 하면 사기입니다. 전화를 끊고 112(경찰) 또는 118(사이버 상담)에 알리세요."
      ],
      tip: "은행·검찰·경찰은 전화로 돈을 보내라고 하지 않습니다. '안전 계좌'라는 말이 나오면 100% 사기입니다."
    },
    {
      keys: ["반찬", "저녁", "요리", "식사", "메뉴", "끼니", "점심", "밥"],
      title: "오늘 저녁 간단한 반찬 세 가지",
      intro: "불을 오래 쓰지 않아도 되는 반찬으로 골랐습니다.",
      steps: [
        "두부 부침 — 두부를 도톰하게 썰어 기름 두른 팬에 앞뒤로 노릇하게 익히고 간장 양념을 끼얹으세요. 10분이면 됩니다.",
        "계란찜 — 계란 3개에 물 반 컵과 소금 한 꼬집을 넣고 섞어, 약한 불에서 뚜껑 덮고 10분 익히세요.",
        "시금치 무침 — 시금치를 끓는 물에 30초 데쳐 찬물에 헹구고 간장·참기름·깨로 무치면 됩니다.",
        "밥은 물을 조금 뿌려 전자레인지에 1분 30초 돌리면 갓 지은 밥처럼 됩니다."
      ],
      tip: "혈압이 높으시면 간장은 평소의 절반만, 국물은 적게 드시는 것이 좋습니다."
    },
    {
      keys: ["날씨", "비", "눈", "추워", "더워", "미세먼지", "기온"],
      title: "오늘 날씨 확인하는 방법",
      intro: "제가 지금 실제 날씨를 직접 확인하지는 못합니다. 대신 가장 정확하게 보는 방법을 알려 드릴게요.",
      steps: [
        "휴대폰에 기본으로 있는 '날씨' 앱을 눌러 주세요. 없으면 '네이버'에 '날씨'를 검색합니다.",
        "지역을 '광명'으로 고르면 오늘 기온과 비 소식이 나옵니다.",
        "아래로 내리면 시간대별 날씨와 미세먼지가 나옵니다.",
        "외출 전에 한 번만 보면 우산이나 마스크를 챙길지 알 수 있어요."
      ],
      tip: "미세먼지가 '나쁨'이면 KF80 이상 마스크를 쓰시고, 가슴이 답답하시면 실내에 계세요."
    },
    {
      keys: ["건강", "혈압", "약", "잠", "수면", "무릎", "어지", "통증", "면역"],
      title: "건강 관리, 이렇게 챙기세요",
      intro: "제가 진단을 할 수는 없지만, 생활에서 챙기면 좋은 기본을 알려 드립니다.",
      steps: [
        "약은 정해진 시간에 드시고, 약 이름과 드시는 시간을 종이에 적어 냉장고에 붙여 두세요.",
        "혈압약은 임의로 끊지 마시고, 잊지 않도록 휴대폰 알람을 켜 두세요.",
        "하루 20~30분 걷기와 물 한두 잔은 어디서나 하기 좋습니다.",
        "어지럽거나 가슴이 답답한 증상이 반복되면 참지 마시고 병원에 가세요."
      ],
      tip: "같은 증상이 3일 넘게 계속되면 진료를 받으시고, 응급이면 119에 전화하세요."
    },
    {
      keys: ["유튜브", "동영상", "영상 보", "노래", "트로트"],
      title: "유튜브로 노래와 영상 보기",
      intro: "검색만 하면 보고 싶은 것을 찾아 볼 수 있습니다.",
      steps: [
        "'유튜브' 앱을 열고 위쪽 돋보기 모양을 누릅니다.",
        "찾고 싶은 노래 제목이나 가수 이름을 적거나, 마이크 모양을 눌러 말합니다.",
        "나오는 영상 중 하나를 누르면 바로 재생됩니다.",
        "글씨가 작으면 영상을 두 번 눌러 크게 볼 수 있고, 아래 ⓘ를 누르면 자막도 켤 수 있습니다."
      ],
      tip: "다음에 또 보고 싶으면 영상 아래 '저장'을 눌러 두세요. 나중에 '보관함'에서 찾으실 수 있습니다."
    },
    {
      keys: ["와이파이", "데이터", "인터넷", "요금", "연결"],
      title: "와이파이 켜고 인터넷 쓰는 방법",
      intro: "집에서는 와이파이를 쓰면 데이터 요금이 들지 않습니다.",
      steps: [
        "화면 위에서 아래로 쓸어내리면 단추들이 나옵니다.",
        "부채꼴 모양의 '와이파이' 단추를 눌러 켭니다.",
        "집 와이파이 이름을 누르고 비밀번호를 넣습니다. 비밀번호는 공유기 뒤쪽 스티커에 적혀 있습니다.",
        "부채꼴이 파랗게 되면 연결된 것입니다."
      ],
      tip: "인터넷이 갑자기 안 되면 와이파이를 껐다가 30초 뒤 다시 켜 보세요. 그래도 안 되면 공유기 전원을 뽑았다 꽂아 보세요."
    },
    {
      keys: ["은행", "atm", "송금", "입금", "잔액", "현금"],
      title: "은행 앱과 현금자동기기(ATM) 이용",
      intro: "돈과 관련된 일은 급할수록 천천히 확인하는 것이 좋습니다.",
      steps: [
        "은행 앱은 처음 켤 때 공인인증서나 비밀번호가 필요합니다. 은행 창구에서 '앱 쓰는 법'을 물어보시면 가르쳐 줍니다.",
        "ATM에서 돈을 찾을 때는 카드를 넣고 비밀번호를 누른 뒤 '출금'을 고르세요.",
        "금액은 화면에 나오는 금액 단추를 누르거나 '기타금액'을 이용합니다.",
        "용건이 끝나면 반드시 카드를 찾고, 영수증을 챙기세요."
      ],
      tip: "모르는 사람이 '대신 해 주겠다'며 다가오면 거절하세요. ATM 조작은 직원에게 부탁하셔도 됩니다."
    },
    {
      keys: ["택시", "카카오T", "부르", "이동"],
      title: "택시 부르는 방법",
      intro: "길에서 손을 드는 방법도 있고, 앱으로 부르는 방법도 있습니다.",
      steps: [
        "길에서 부를 때는 차도 쪽을 보고 손을 들어 택시를 세웁니다.",
        "앱으로 부르려면 '카카오 T'를 열고 '택시'를 누릅니다.",
        "가실 곳을 '어디로 갈까요?'에 적고 '호출'을 누릅니다.",
        "차 번호와 도착 시간이 화면에 나옵니다. 타고 내릴 때 목적지를 한 번 더 말씀하세요."
      ],
      tip: "앱이 어려우면 가까운 택시 정류장을 이용하세요. 지도 앱에서 '택시 정류장'을 검색하면 나옵니다."
    },
    {
      keys: ["키오스크", "무인", "주문", "패스트푸드", "카페", "결제"],
      title: "무인 주문 기계(키오스크) 사용하기",
      intro: "화면에 손가락으로 누르면 됩니다. 틀려도 처음부터 다시 하면 되니 걱정 마세요.",
      steps: [
        "화면에 '주문하기'가 보이면 누릅니다. 화면을 세게 누르지 않아도 됩니다.",
        "먹고 싶은 메뉴 사진을 누르고, '장바구니'나 '담기'를 누릅니다.",
        "오른쪽 아래 '결제하기'를 누르고 카드를 꽂거나 대면 됩니다.",
        "영수증과 주문 번호를 받아 자리에 앉아 기다리세요. 화면에 번호가 나오면 가지러 가면 됩니다."
      ],
      tip: "기계가 어려우면 카운터에 '말로 주문하고 싶다'고 하시면 직원이 도와줍니다."
    },
    {
      keys: ["사진첩", "사진 찾", "갤러리", "앨범", "사진 정리"],
      title: "휴대폰에서 사진 찾기",
      intro: "찍은 사진은 '갤러리'나 '사진' 앱에 모두 모여 있습니다.",
      steps: [
        "홈 화면에서 '갤러리' 또는 '사진' 앱을 엽니다.",
        "아래쪽 '앨범'을 누르면 날짜별, 폴더별로 사진이 나옵니다.",
        "보고 싶은 사진을 한 번 누르면 크게 보입니다. 손가락 두 개로 벌리면 더 크게 볼 수 있습니다.",
        "지우고 싶은 사진은 길게 눌러 '삭제'를 고릅니다."
      ],
      tip: "사진이 많아지면 '즐겨찾기(하트)'를 눌러 두세요. 중요한 사진을 빨리 찾을 수 있습니다."
    },
    {
      keys: ["ai", "인공지능", "챗gpt", "챗지피티", "말벗", "이 앱", "서비스"],
      title: "AI(인공지능)란 무엇인가요?",
      intro: "AI는 '많은 글을 읽고 배워서, 사람이 물어보면 대답해 주는 컴퓨터 도우미'입니다.",
      steps: [
        "AI는 검색과 달리 '물어보면 설명해 주는' 방식입니다. 예: '김치찌개 끓이는 법 알려 줘'.",
        "이 화면에서는 마이크에 대고 말하면 AI 선생님이 답을 해 줍니다.",
        "답을 소리로 듣고 싶으면 '다시 듣기'를 누르세요.",
        "AI도 틀릴 수 있습니다. 병원·돈·법 문제는 꼭 사람 전문가에게 확인하세요."
      ],
      tip: "어렵게 생각하지 마세요. '오늘 뭐 먹지?'처럼 편하게 말을 거는 것부터 시작하시면 됩니다."
    },
    {
      keys: ["안녕", "반가", "고마", "감사", "수고"],
      title: "반갑습니다, 어르신",
      intro: "오늘도 이렇게 찾아 주셔서 고맙습니다. 무엇이든 천천히 물어보세요.",
      steps: [
        "궁금한 것이 있으면 마이크 단추를 누르고 편하게 말씀하세요.",
        "아래 '오늘 배울 것' 단추를 누르면 준비된 수업도 바로 해 볼 수 있습니다.",
        "답이 빠르면 '다시 듣기'를 눌러 천천히 다시 들으세요.",
        "글자가 작으면 위쪽에서 '아주 크게'를 눌러 주세요."
      ],
      tip: "오늘 하루도 건강하게 보내세요. 궁금한 건 언제든 물어보셔도 됩니다."
    }
  ];

  const FALLBACK = {
    title: "제가 잘 알아듣지 못했어요",
    intro: "괜찮습니다. 조금만 다르게 말씀해 주시면 도와드릴 수 있어요.",
    steps: [
      "하고 싶은 일을 짧게 말씀해 보세요. 예: '카카오톡 사진', '기차표 예매', '글자 크게'.",
      "아래 '오늘 배울 것'에서 비슷한 단추를 눌러 보셔도 됩니다.",
      "급한 일이면 가족이나 가까운 분께 전화해 확인하시는 것이 가장 빠릅니다.",
      "보이스피싱이 의심되면 링크를 누르지 마시고 112 또는 118에 알리세요."
    ],
    tip: "이 서비스는 '시연 모드'로 준비된 답변을 보여 드리고 있습니다."
  };

  function normalize(text) {
    return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function pickDemoAnswer(question) {
    const q = normalize(question);
    let best = null;
    let bestScore = 0;
    DEMO.forEach(function (item) {
      let score = 0;
      item.keys.forEach(function (k) {
        const key = normalize(k);
        if (key && q.indexOf(key) !== -1) score += key.length >= 2 ? key.length : 1;
      });
      if (score > bestScore) { bestScore = score; best = item; }
    });
    return bestScore > 0 ? best : FALLBACK;
  }

  function demoText(question) {
    const item = pickDemoAnswer(question);
    const lines = [item.title, "", item.intro, ""];
    item.steps.forEach(function (s, i) { lines.push((i + 1) + ". " + s); });
    if (item.tip) { lines.push("", "💡 " + item.tip); }
    return lines.join("\n");
  }

  /* ---------- 서버 호출 ---------- */
  async function callAI(message) {
    const history = state.history.slice(-8);
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 20000);
    try {
      const res = await fetch("api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: message, history: history }),
        signal: controller.signal
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const actions = Array.isArray(data && data.actions) && data.actions.length
        ? data.actions
        : localActions(message);
      if (data && data.mode === "live" && typeof data.reply === "string" && data.reply.trim()) {
        setBadge("live");
        return { text: data.reply.trim(), source: "live", actions: actions };
      }
      setBadge("demo");
      return { text: demoText(message), source: "demo", actions: actions };
    } catch (err) {
      setBadge("demo");
      return { text: demoText(message), source: "demo", actions: localActions(message) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function checkStatus() {
    try {
      const res = await fetch("api/chat", { method: "GET", headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      setBadge(data && data.mode === "live" ? "live" : "demo");
      applyVersion(data && data.version ? String(data.version) : null);
      if (data && data.version && data.version !== APP_VERSION) {
        console.info("[말벗 배움터] 서버 버전 v" + data.version + " · 화면 버전 v" + APP_VERSION);
      }
    } catch (e) {
      setBadge("demo");
    }
  }

  /* ---------- 질문 흐름 ---------- */
  async function ask(text, opts) {
    const message = String(text || "").trim();
    if (!message || state.busy) return;
    state.busy = true;
    stopSpeaking();
    addUserMessage(message);
    state.history.push({ role: "user", content: message });
    addTyping();

    const answer = await callAI(message);

    removeTyping();
    addAIMessage(answer.text, { autoRead: state.autoRead, actions: answer.actions });

    if (answer.source === "live") {
      state.history.push({ role: "model", content: answer.text });
    }
    if (state.history.length > 12) state.history = state.history.slice(-12);
    state.busy = false;
  }

  /* ---------- 이벤트 연결 ---------- */
  askForm.addEventListener("submit", function (e) {
    e.preventDefault();
    const value = askInput.value;
    askInput.value = "";
    ask(value);
  });

  document.querySelectorAll(".course-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ask(btn.dataset.question, { via: "course" });
      document.getElementById("chatTitle").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  clearBtn.addEventListener("click", function () {
    stopSpeaking();
    chatLog.innerHTML = "";
    state.history = [];
    renderWelcome();
    announce("대화를 지웠습니다. 처음부터 다시 시작합니다.");
  });

  /* ---------- 첫 화면 ---------- */
  function renderWelcome() {
    const welcome =
      "안녕하세요, 어르신. 저는 말로 가르쳐 드리는 선생님입니다.\n\n" +
      "1. 마이크 단추를 누르고 궁금한 것을 말씀하세요.\n" +
      "2. '오늘 배울 것' 단추를 누르면 준비된 수업을 바로 해 볼 수 있습니다.\n" +
      "3. '직접 해 보는 연습'에서 키오스크 주문과 보이스피싱 훈련을 해 볼 수 있습니다.\n" +
      "4. 답은 '다시 듣기'로 소리로 들으실 수 있습니다.\n\n" +
      "💡 글씨가 작으면 위쪽에서 '아주 크게'를 눌러 주세요.";
    addAIMessage(welcome, { autoRead: false });
  }

  /* ---------- 설치형 앱(PWA) ---------- */
  let deferredInstallPrompt = null;

  function isStandalone() {
    try {
      return (
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true
      );
    } catch (e) {
      return false;
    }
  }

  function showInstallButton(show) {
    if (!installBtn) return;
    installBtn.hidden = !show || isStandalone();
  }

  // 브라우저가 "설치할 수 있다"고 알려 올 때만 단추를 보여 준다
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredInstallPrompt = event;
    showInstallButton(true);
  });

  if (installBtn) {
    installBtn.addEventListener("click", async function () {
      if (!deferredInstallPrompt) return;
      installBtn.disabled = true;
      try {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
      } catch (e) {
        /* 사용자가 창을 닫아도 화면 동작에는 지장 없음 */
      }
      deferredInstallPrompt = null;
      installBtn.disabled = false;
      showInstallButton(false);
      announce("설치 창을 열었습니다. 안내에 따라 홈 화면에 추가해 주세요.");
    });
  }

  window.addEventListener("appinstalled", function () {
    deferredInstallPrompt = null;
    showInstallButton(false);
    announce("홈 화면에 앱으로 추가했습니다. 이제 아이콘을 눌러 바로 여실 수 있습니다.");
  });

  // 서비스 워커: 오프라인일 때 화면 뼈대만 담당하고, /api/ 요청은 그대로 통과시킨다
  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function (err) {
        console.info("[말벗 배움터] 서비스 워커를 등록하지 못했습니다:", err && err.message);
      });
    });
  }

  renderWelcome();
  checkStatus();

  // 다른 탭으로 갔다 오면 읽던 소리를 멈춤
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stopSpeaking();
  });

  // 디버그용(개발자 도구에서 확인)
  window.__malbut = {
    state: state,
    demo: DEMO,
    demoText: demoText,
    localActions: localActions,
    version: APP_VERSION,
    isStandalone: isStandalone,
    // 연습 화면(practice.js)이 같은 목소리·같은 대화를 쓰도록 넘겨준다
    speak: speak,
    stopSpeaking: stopSpeaking,
    announce: announce,
    ask: ask,
    setBadge: setBadge
  };
})();
