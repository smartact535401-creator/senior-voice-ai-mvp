/* ============================================================
   말벗 배움터 — 연습 화면 (v1.4.0)
   1) 보이스피싱·스미싱 모의 훈련 5종 (실전 백신)
   2) 디지털 외래어 '쉬운 말 스위치'
   3) 오늘의 성공 인증 카드 + 1문항 자신감 측정
   4) 종이 안내문 '쉬운 말 통역기' (/api/chat task:"notice")
   5) 내 단골 연습 3종 고정 + 생활 도움 바로가기
   6) 모의 키오스크 주문 체험 (10초 깜빡임 힌트)

   app.js 가 만든 목소리·대화를 그대로 쓴다: window.__malbut.speak / ask / announce
   순수 데이터·계산 함수는 아래에서 export 해 두어 npm test 로 검증한다.
   ============================================================ */

export const PRACTICE_VERSION = "1.4.0";

/* ---------- 버전이 화면과 같은지 (테스트용) ---------- */
export const FAVORITES_KEY = "malbut.favs";
export const NICKNAME_KEY = "malbut.nick";
export const EASY_KEY = "malbut.easy";
export const CARD_KEY = "malbut.lastCard";
export const FAVORITES_MAX = 3;
export const HINT_DELAY_MS = 10000; // 10초 머뭇거리면 다음 단추가 깜빡인다

/* ============================================================
   0) 쉬운 말 사전 — 어려운 말 옆에 쉬운 말을 붙인다
   ============================================================ */

export const EASY_WORDS = {
  "옵션": "추가 고르기",
  "장바구니": "담아둔 것",
  "결제하기": "돈 내기",
  "결제": "돈 내기",
  "인증": "본인 확인",
  "승인": "허락",
  "반송": "되돌려 보냄",
  "예매": "미리 사 두기",
  "스미싱": "가짜 문자 링크",
  "업데이트": "새 판으로 바꾸기",
  "쿠폰": "깎아 주는 표",
  "어플": "휴대폰 앱"
};

/** 어려운 말 하나를 '쉬운 말'로 바꾼다. 사전에 없으면 그대로. */
export function easyWord(word) {
  return EASY_WORDS[word] || word;
}

/* ============================================================
   1) 보이스피싱·스미싱 모의 훈련 — 가상 시나리오 5종
   ============================================================ */

export const PHISHING_SCENARIOS = [
  {
    id: "family",
    kind: "문자",
    from: "010-****-7788 (모르는 번호)",
    title: "가족을 사칭하는 문자",
    text: "엄마 나야~ 폰 액정이 깨져서 수리 맡겼어. 이 번호로 30만원만 보내줄 수 있어? 급해 ㅠㅠ",
    choices: [
      { label: "말한 대로 돈을 보낸다", safe: false, why: "가족 이름만 믿고 돈을 보내면 그대로 사기입니다. 요즘은 목소리까지 흉내 냅니다." },
      { label: "원래 쓰던 번호로 전화해 확인한다", safe: true, why: "평소 아는 번호로 직접 걸어 목소리를 확인하는 것이 가장 확실합니다." },
      { label: "답장하지 않고 지운 뒤 신고한다", safe: true, why: "답장하면 '살아 있는 번호'로 팔려 갑니다. 지우고 118에 알리면 됩니다." }
    ],
    lesson: [
      "돈을 보내 달라는 문자는 가족 이름이 있어도 먼저 전화로 확인하세요.",
      "새 번호·모르는 번호로 오는 가족 사칭이 가장 많습니다.",
      "돈을 보낸 뒤에는 112(경찰)와 은행에 바로 알리면 지급정지를 신청할 수 있습니다."
    ]
  },
  {
    id: "refund",
    kind: "문자",
    from: "정부24",
    title: "정부지원금 가짜 링크",
    text: "[정부24] 고객님께 미수령 환급금 37만원이 있습니다. 아래 주소에서 본인 인증 후 받으세요 → http://gov24-refund.click",
    choices: [
      { label: "문자에 있는 링크를 누른다", safe: false, why: "주소 끝이 gov24-refund.click 입니다. 정부 주소(gov.kr)가 아닙니다. 누르는 순간 가짜 앱이 깔릴 수 있습니다." },
      { label: "링크는 누르지 않고 정부24 앱에서 직접 확인한다", safe: true, why: "환급금은 정부24 앱이나 주민센터에서 직접 확인하는 것이 안전합니다." },
      { label: "가족에게 보여 주고 함께 확인한다", safe: true, why: "혼자 판단하기 어려우면 가족과 함께 정부24에서 확인하세요." }
    ],
    lesson: [
      "정부·은행은 문자로 링크를 보내 돈을 받으라고 하지 않습니다.",
      "주소가 gov.kr 로 끝나는지 꼭 확인하세요. 뒤에 다른 글자가 붙으면 가짜입니다.",
      "환급금은 정부24 앱 → '보조금24'에서 직접 조회하세요."
    ]
  },
  {
    id: "prosecutor",
    kind: "전화",
    from: "02-***-**** (서울중앙지검 이라고 함)",
    title: "검찰·기관 사칭 전화",
    text: "서울중앙지검 수사관입니다. 고객님 계좌가 대포통장 범죄에 연루됐습니다. 지금 바로 안전계좌로 돈을 옮기셔야 합니다. 가족에게는 말하지 마세요.",
    choices: [
      { label: "안전계좌로 돈을 옮긴다", safe: false, why: "'안전계좌'라는 말이 나오면 100% 사기입니다. 검찰은 돈을 옮기라고 하지 않습니다." },
      { label: "전화를 끊는다", safe: true, why: "끊는 것이 가장 안전합니다. 다시 걸려 오면 받지 않아도 됩니다." },
      { label: "끊고 112에 확인한다", safe: true, why: "112에 전화해 '이런 전화가 왔다'고 확인하면 진짜 여부를 알 수 있습니다." }
    ],
    lesson: [
      "검찰·경찰·금융감독원은 전화로 돈을 보내라고 하지 않습니다.",
      "'안전계좌', '비밀 유지', '가족에게 알리지 마라'는 모두 사기 신호입니다.",
      "끊고 112 또는 118(사이버 상담)에 바로 확인하세요."
    ]
  },
  {
    id: "parcel",
    kind: "문자",
    from: "CJ대한통운 (이라고 함)",
    title: "택배를 사칭하는 문자",
    text: "[CJ대한통운] 주소 불일치로 택배가 반송 예정입니다. 배송지 확인 → http://cj-delivery-info.xyz/check",
    choices: [
      { label: "배송지 확인 링크를 누른다", safe: false, why: "택배사 공식 주소가 아닙니다. 링크를 누르면 개인정보를 빼 가거나 결제를 유도합니다." },
      { label: "택배사 공식 앱이나 대표번호로 직접 확인한다", safe: true, why: "받지 않은 택배라면 그냥 두어도 됩니다. 궁금하면 공식 앱에서 운송장 번호로 확인하세요." },
      { label: "지우고 118에 신고한다", safe: true, why: "같은 문자가 다른 어르신에게도 갑니다. 신고하면 차단에 도움이 됩니다." }
    ],
    lesson: [
      "택배 문자는 '운송장 번호'가 있는지 먼저 보세요. 없으면 가짜입니다.",
      "링크 대신 택배사 공식 앱에서 직접 조회하세요.",
      "받지 않은 택배는 확인하지 않아도 문제가 없습니다."
    ]
  },
  {
    id: "card",
    kind: "문자",
    from: "1588-**** (카드사 라고 함)",
    title: "카드 결제를 사칭하는 문자",
    text: "[신한카드] 해외결제 승인 498,000원. 본인 결제가 아니라면 아래 취소 링크를 눌러 주세요 → http://shcard-cancel.net",
    choices: [
      { label: "취소 링크를 누른다", safe: false, why: "취소 링크를 누르면 카드 정보를 입력하게 만듭니다. 그대로 결제가 늘어날 수 있습니다." },
      { label: "카드 뒷면의 대표번호로 직접 전화한다", safe: true, why: "카드 뒷면에 적힌 번호로 걸어 '이 결제가 맞는지' 물으면 가장 정확합니다." },
      { label: "카드사 앱에서 결제 내역을 직접 확인한다", safe: true, why: "앱의 '승인 내역'에서 직접 확인하고, 모르는 결제는 앱에서 카드 정지도 할 수 있습니다." }
    ],
    lesson: [
      "결제 문자에 있는 링크보다 카드사 앱·대표번호가 안전합니다.",
      "카드 뒷면 번호를 휴대폰에 저장해 두면 바로 확인할 수 있습니다.",
      "'승인'은 '허락'이라는 뜻입니다. 본인이 허락하지 않은 결제는 바로 알리세요."
    ]
  }
];

/* ============================================================
   2) 모의 키오스크 — 메뉴·옵션·가상 결제
   ============================================================ */

export const KIOSK_MENU = [
  { id: "coffee", emoji: "☕", name: "커피", detail: "아메리카노", price: 2500 },
  { id: "bread", emoji: "🥐", name: "빵", detail: "크루아상", price: 3000 },
  { id: "burger", emoji: "🍔", name: "햄버거", detail: "불고기버거", price: 5500 }
];

export const KIOSK_OPTIONS = [
  { id: "shot", emoji: "☕", label: "샷 추가", easy: "진하게 한 번 더", price: 500 },
  { id: "ice", emoji: "🧊", label: "얼음 많이", easy: "차갑게", price: 0 },
  { id: "takeout", emoji: "🥡", label: "포장", easy: "들고 가기", price: 0 },
  { id: "none", emoji: "✅", label: "그냥 이대로", easy: "더 고르지 않기", price: 0 }
];

export function kioskTotal(menu, option) {
  const base = menu ? menu.price : 0;
  const extra = option ? option.price : 0;
  return base + extra;
}

/* ============================================================
   3) 생활 도움 바로가기 — 3줄 쉬운 말
   ============================================================ */

export const HELP_CARDS = {
  edu: {
    emoji: "🏫",
    name: "광명시 AI 배움터",
    lines: [
      "무엇: 광명시에서 어르신 컴퓨터·스마트폰·AI 수업을 하는 곳입니다.",
      "어떻게: 광명시청 누리집(gm.go.kr) → '교육' 또는 '평생학습' 메뉴를 봅니다.",
      "물어보기: 가까운 주민센터나 평생학습관에 전화해 '어르신 수업 있나요'라고 물으면 됩니다."
    ],
    link: { label: "🏫 광명시청 누리집 열기", url: "https://www.gm.go.kr/" }
  },
  job: {
    emoji: "💼",
    name: "노인 일자리",
    lines: [
      "무엇: 60세 이상 어르신이 하실 수 있는 일자리를 찾아 주는 곳입니다.",
      "어떻게: '노인일자리여기' 누리집에서 사는 지역을 골라 일자리를 봅니다.",
      "함께 보기: 광명시니어클럽·노인종합복지관에 전화하면 신청 시기와 서류를 알려 줍니다."
    ],
    link: { label: "💼 노인일자리여기 열기", url: "https://www.seniorro.or.kr/" }
  },
  voucher: {
    emoji: "🎫",
    name: "평생교육 바우처",
    lines: [
      "무엇: 배우는 값(수강료)을 나라에서 지원해 주는 제도입니다.",
      "어떻게: '평생교육바우처' 누리집에서 신청 기간을 확인하고 신청합니다.",
      "확인: 소득·나이 조건이 있습니다. 주민센터에 '평생교육 바우처 대상인가요'라고 물어보세요."
    ],
    link: { label: "🎫 평생교육바우처 누리집 열기", url: "https://www.lllcard.kr/" }
  }
};

/* ============================================================
   4) 종이 안내문 쉬운 말 통역기
   ============================================================ */

export const NOTICE_SAMPLE = [
  "[광명시 늘봄종합사회복지관] 2027년 1월 어르신 프로그램 수강생 모집 안내",
  "",
  "우리 복지관에서는 어르신을 위한 스마트폰 교실, 건강체조, 노래교실을 엽니다.",
  "관심 있는 어르신은 아래 기간 안에 신청해 주세요.",
  "",
  "- 신청 기간: 2026년 12월 22일(화)까지 (평일 오전 9시 ~ 오후 5시)",
  "- 신청 장소: 하안동 행정복지센터 2층 복지상담실",
  "- 준비물: 신분증, 주민등록등본 1부",
  "- 수강료: 무료 (교재비 5천원 별도)",
  "- 문의: 복지관 사무실로 전화"
].join("\n");

export const NOTICE_KEYS = { when: "언제까지", where: "어디로", bring: "준비물" };

/** AI 답변에서 '언제까지 / 어디로 / 준비물' 세 줄을 뽑아낸다. */
export function parseNoticeSummary(reply) {
  const out = { when: "", where: "", bring: "" };
  const lines = String(reply || "").replace(/\r/g, "").split("\n");
  lines.forEach(function (raw) {
    const line = raw
      .replace(/\*\*/g, "")
      .replace(/^(?:[\s\-•·*>]+|\d{1,2}[.)]\s*)+/, "")
      .trim();
    if (!line) return;
    const m = line.match(/^(언제까지|언제|어디로|어디|준비물|준비|가져오실 것)\s*[:：]?\s*(.+)$/);
    if (!m) return;
    const key = m[1];
    const value = m[2].trim();
    if (!value) return;
    if ((key === "언제까지" || key === "언제") && !out.when) out.when = value;
    else if ((key === "어디로" || key === "어디") && !out.where) out.where = value;
    else if ((key === "준비물" || key === "준비" || key === "가져오실 것") && !out.bring) out.bring = value;
  });
  return out;
}

const BRING_WORDS = ["신분증", "주민등록등본", "주민등록증", "통장 사본", "도장", "수강료", "교재비", "필기도구", "노트", "휴대폰", "사진", "복지카드"];

/** AI 없이도 시연이 끊기지 않도록 안내문에서 세 줄을 직접 뽑아 본다 (시연 모드). */
export function demoNoticeSummary(text) {
  const src = String(text || "").replace(/\r/g, "");
  let when = "";
  let where = "";
  let bring = "";

  const whenMatch = src.match(/(\d{4}년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일[^\n]{0,20}/);
  const whenMatch2 = src.match(/\d{1,2}\s*[.\/]\s*\d{1,2}\s*[^\n]{0,12}(까지|마감)/);
  if (whenMatch) when = whenMatch[0].trim();
  else if (whenMatch2) when = whenMatch2[0].trim();

  const whereLine = src.match(/(?:장소|곳|접수처)\s*[:：]\s*([^\n]{2,40})/);
  if (whereLine) where = whereLine[1].trim();
  if (!where) {
    const placeWord = src.match(/([가-힣]{2,14}(?:행정복지센터|주민센터|복지관|평생학습관|평생교육원|문화센터|도서관|보건소|시청|구청|동사무소))[^\n]{0,20}/);
    if (placeWord) where = placeWord[0].trim();
  }

  const bringLine = src.match(/(?:준비물|가져오실 것|지참)\s*[:：]\s*([^\n]{2,60})/);
  if (bringLine) bring = bringLine[1].trim();
  if (!bring) {
    const found = BRING_WORDS.filter(function (w) { return src.indexOf(w) !== -1; });
    if (found.length) bring = found.slice(0, 3).join(", ");
  }

  return {
    when: when || "안내문에 없습니다 — 전화로 물어보세요",
    where: where || "안내문에 없습니다 — 전화로 물어보세요",
    bring: bring || "안내문에 없습니다 — 전화로 물어보세요"
  };
}

/* ============================================================
   5) 성공 인증 카드 — 날짜·문구 만들기와 그림 그리기
   ============================================================ */

const WEEKDAYS = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];

/** 2026년 12월 14일 월요일 */
export function formatKoreanDate(date) {
  const d = date instanceof Date ? date : new Date();
  return d.getFullYear() + "년 " + (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + WEEKDAYS[d.getDay()];
}

/** 가족에게 보낼 짧은 문구 (공유·복사용) */
export function cardMessage(opts) {
  const o = opts || {};
  const nick = String(o.nickname || "어르신").trim() || "어르신";
  const task = String(o.task || "오늘의 연습").trim();
  const date = o.date || formatKoreanDate(new Date());
  return "[말벗 배움터 성공 인증]\n" +
    nick + " 님이 오늘 '" + task + "'을(룰) 끝까지 해냈습니다!\n" +
    "날짜: " + date + "\n" +
    "스스로 해낼 수 있어요 · 말벗 배움터(말로 배우는 시니어 AI·디지털 교실)";
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let line = "";
  words.forEach(function (w) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  });
  if (line) lines.push(line);
  return lines;
}

/** 1080×1350 성공 인증 카드를 canvas 에 그린다. */
export function drawSuccessCard(canvas, opts) {
  const o = opts || {};
  const nick = (String(o.nickname || "").trim() || "어르신") + " 님";
  const task = String(o.task || "오늘의 연습").trim();
  const date = o.date || formatKoreanDate(new Date());
  const confidence = o.confidence === "more" ? "한 번 더 연습해 볼래요" : "스스로 할 수 있어요!";
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0e2140");
  bg.addColorStop(0.55, "#16305a");
  bg.addColorStop(1, "#1c4a6f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "#e8a13a";
  ctx.lineWidth = 12;
  roundRect(ctx, 30, 30, W - 60, H - 60, 46);
  ctx.stroke();

  ctx.fillStyle = "#fbf6ec";
  roundRect(ctx, 70, 110, W - 140, H - 220, 40);
  ctx.fill();

  // 상단 제목
  ctx.textAlign = "center";
  ctx.fillStyle = "#0e7a5f";
  ctx.font = "800 46px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText("🏆 오늘의 성공 인증", W / 2, 220);

  ctx.fillStyle = "#4f5b6d";
  ctx.font = "600 34px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText("말벗 배움터 · 창업수업 시연용", W / 2, 272);

  // 이름
  ctx.fillStyle = "#0e2140";
  ctx.font = "800 86px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText(nick, W / 2, 430);

  ctx.fillStyle = "#e8a13a";
  roundRect(ctx, W / 2 - 90, 470, 180, 12, 6);
  ctx.fill();

  // 해낸 일
  ctx.fillStyle = "#0e7a5f";
  ctx.font = "800 40px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText("오늘 이걸 해냈어요", W / 2, 570);

  ctx.fillStyle = "#ffffff";
  roundRect(ctx, 130, 610, W - 260, 300, 32);
  ctx.fill();
  ctx.strokeStyle = "#cfe7dd";
  ctx.lineWidth = 4;
  roundRect(ctx, 130, 610, W - 260, 300, 32);
  ctx.stroke();

  ctx.fillStyle = "#123a30";
  ctx.font = "800 62px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  const lines = wrapText(ctx, task, W - 340).slice(0, 3);
  const startY = 610 + 150 - (lines.length - 1) * 40;
  lines.forEach(function (line, i) {
    ctx.fillText(line, W / 2, startY + i * 80);
  });

  // 자신감 한 줄
  ctx.fillStyle = "#0e2140";
  ctx.font = "700 42px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText(confidence, W / 2, 985);

  // 날짜
  ctx.fillStyle = "#4f5b6d";
  ctx.font = "600 36px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText(date, W / 2, 1055);

  // 아래 인사
  ctx.fillStyle = "#0e7a5f";
  ctx.font = "800 40px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText("어르신, 오늘도 참 잘하셨어요!", W / 2, 1145);

  ctx.fillStyle = "#8a94a4";
  ctx.font = "600 28px 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  ctx.fillText("말벗 배움터 — 말로 배우는 시니어 AI·디지털 교실", W / 2, 1205);
  return canvas;
}

/* ============================================================
   여기서부터 화면(DOM) — 브라우저에서만 동작
   ============================================================ */

function init() {
  const mb = () => window.__malbut || {};
  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function speak(text) {
    const api = mb();
    if (api.speak) api.speak(String(text || ""), null);
  }
  function speakIfAuto(text) {
    const api = mb();
    if (api.state && api.state.autoRead === false) return;
    speak(text);
  }
  function announce(text) {
    const api = mb();
    if (api.announce) api.announce(text);
    const live = document.getElementById("modalLive");
    if (live) live.textContent = String(text || "");
  }

  const modal = document.getElementById("modal");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalFooter = document.getElementById("modalFooter");
  const modalClose = document.getElementById("modalClose");
  const favList = document.getElementById("favList");
  const favEmpty = document.getElementById("favEmpty");
  const easyToggle = document.getElementById("easyToggle");
  const easyState = document.getElementById("easyState");

  /* ---------- 저장소 ---------- */
  function loadList(key) {
    try {
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(function (v) { return typeof v === "string"; }) : [];
    } catch (e) { return []; }
  }
  function saveJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장이 안 되어도 동작 */ }
  }

  const S = {
    favs: loadList(FAVORITES_KEY).slice(0, FAVORITES_MAX),
    nick: (function () { try { return localStorage.getItem(NICKNAME_KEY) || ""; } catch (e) { return ""; } })(),
    easy: (function () { try { return localStorage.getItem(EASY_KEY) === "on"; } catch (e) { return false; } })(),
    phishIndex: 0,
    kiosk: { step: 1, menu: null, option: null, paid: false },
    card: null,
    recognition: null,
    hint: null
  };

  /* ============================================================
     쉬운 말 스위치
     ============================================================ */
  function applyEasy(on, quiet) {
    S.easy = !!on;
    document.documentElement.setAttribute("data-easy", S.easy ? "on" : "off");
    if (easyToggle) easyToggle.setAttribute("aria-checked", S.easy ? "true" : "false");
    if (easyState) easyState.textContent = S.easy ? "켜짐" : "꺼짐";
    try { localStorage.setItem(EASY_KEY, S.easy ? "on" : "off"); } catch (e) {}
    if (!quiet) {
      announce(S.easy ? "쉬운 말 보기를 켰습니다. 어려운 말 옆에 쉬운 말이 함께 나옵니다." : "쉬운 말 보기를 껐습니다.");
    }
  }

  /** 어려운 말(.term) 옆에 쉬운 말 풀이를 붙인다 */
  function buildEasyGlosses() {
    $$(".term[data-easy]").forEach(function (term) {
      if (term.querySelector(".easy-gloss")) return;
      const em = document.createElement("em");
      em.className = "easy-gloss";
      em.textContent = "(" + term.getAttribute("data-easy") + ")";
      term.appendChild(em);
    });
  }

  if (easyToggle) {
    easyToggle.addEventListener("click", function () {
      applyEasy(!S.easy);
      if (S.easy) speakIfAuto("쉬운 말로 바꿔 드렸습니다. 어려운 말 옆에 쉬운 말이 함께 보입니다.");
    });
  }

  /* ============================================================
     활동 목록 · 내 단골 연습
     ============================================================ */
  function activityMap() {
    const map = {};
    $$(".course-btn[data-act]").forEach(function (btn) {
      const nameEl = btn.querySelector(".course-name");
      const emojiEl = btn.querySelector(".course-emoji");
      map[btn.dataset.act] = {
        id: btn.dataset.act,
        label: nameEl ? nameEl.textContent.trim() : "연습",
        emoji: emojiEl ? emojiEl.textContent.trim() : "📘",
        run: function () {
          const api = mb();
          if (api.ask) api.ask(btn.dataset.question);
          const chatTitle = document.getElementById("chatTitle");
          if (chatTitle && chatTitle.scrollIntoView) chatTitle.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      };
    });
    $$(".practice-btn[data-act]").forEach(function (btn) {
      const nameEl = btn.querySelector(".practice-name");
      map[btn.dataset.act] = {
        id: btn.dataset.act,
        label: btn.dataset.label || (nameEl ? nameEl.textContent.trim() : "연습"),
        emoji: btn.dataset.emoji || "⭐",
        run: function () { openPractice(btn.dataset.act); }
      };
    });
    return map;
  }

  function renderFavorites() {
    if (!favList) return;
    const map = activityMap();
    favList.innerHTML = "";
    const alive = S.favs.filter(function (id) { return map[id]; });
    if (alive.length !== S.favs.length) {
      S.favs = alive;
      saveJson(FAVORITES_KEY, S.favs);
    }
    if (favEmpty) favEmpty.hidden = S.favs.length > 0;

    S.favs.forEach(function (id) {
      const act = map[id];
      const chip = document.createElement("span");
      chip.className = "fav-chip";
      chip.setAttribute("role", "listitem");

      const runBtn = document.createElement("button");
      runBtn.type = "button";
      runBtn.className = "fav-run";
      runBtn.innerHTML = '<span aria-hidden="true">' + act.emoji + "</span> " + act.label;
      runBtn.addEventListener("click", function () { act.run(); });
      chip.appendChild(runBtn);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "fav-remove";
      removeBtn.innerHTML = '✕<span class="sr-only"> ' + act.label + " 빼기</span>";
      removeBtn.setAttribute("aria-label", act.label + " 단골 연습에서 빼기");
      removeBtn.addEventListener("click", function () { toggleFavorite(id); });
      chip.appendChild(removeBtn);

      favList.appendChild(chip);
    });
    syncStars();
  }

  function syncStars() {
    $$("[data-star]").forEach(function (btn) {
      const on = S.favs.indexOf(btn.dataset.star) !== -1;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.textContent = on ? "★" : "☆";
      const act = activityMap()[btn.dataset.star];
      const name = act ? act.label : "연습";
      btn.setAttribute("aria-label", on ? name + " — 단골 연습에서 빼기" : name + " — 단골 연습에 담기");
      btn.title = on ? "단골 연습에서 빼기" : "단골 연습에 담기";
    });
  }

  function toggleFavorite(id) {
    const at = S.favs.indexOf(id);
    const map = activityMap();
    const name = map[id] ? map[id].label : "연습";
    if (at !== -1) {
      S.favs.splice(at, 1);
      announce(name + " — 단골 연습에서 뺐습니다.");
    } else {
      if (S.favs.length >= FAVORITES_MAX) {
        announce("단골 연습은 3개까지 담을 수 있습니다. 하나를 빼고 다시 담아 주세요.");
        speakIfAuto("단골 연습은 세 개까지 담을 수 있어요. 하나를 빼고 다시 담아 주세요.");
        return;
      }
      S.favs.push(id);
      announce(name + " — 단골 연습에 담았습니다. 위쪽에서 바로 누를 수 있습니다.");
      speakIfAuto(name + ", 단골 연습에 담았습니다.");
    }
    saveJson(FAVORITES_KEY, S.favs);
    renderFavorites();
  }

  $$("[data-star]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      toggleFavorite(btn.dataset.star);
    });
  });

  /* ============================================================
     창(모달) 열고 닫기 + 10초 힌트
     ============================================================ */
  let lastFocus = null;

  function openModal(title) {
    if (!modal) return;
    lastFocus = document.activeElement;
    modalTitle.textContent = title;
    modalBody.innerHTML = "";
    modalFooter.innerHTML = "";
    modalFooter.hidden = true;
    modal.hidden = false;
    document.body.classList.add("modal-open");
    if (modalClose && modalClose.focus) modalClose.focus();
  }

  function closeModal() {
    if (!modal) return;
    clearHint();
    stopPanelSpeech();
    stopNoticeMic();
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    modalBody.innerHTML = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function stopPanelSpeech() {
    const api = mb();
    if (api.stopSpeaking) api.stopSpeaking();
  }

  if (modalClose) modalClose.addEventListener("click", closeModal);
  if (modal) {
    modal.addEventListener("click", function (e) {
      const t = e.target;
      if (t && t.getAttribute && t.getAttribute("data-modal-close") === "1") closeModal();
    });
    // 창 안을 누를 때마다 '10초 힌트' 시계를 다시 시작한다
    modal.addEventListener("pointerdown", function () { armHint(); }, true);
    modal.addEventListener("keydown", function () { armHint(); }, true);
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modal && !modal.hidden) closeModal();
  });

  function clearHint() {
    if (S.hint && S.hint.timer) clearTimeout(S.hint.timer);
    $$(".hint-blink").forEach(function (el) { el.classList.remove("hint-blink"); });
    $$(".panel-hint").forEach(function (el) { el.hidden = true; el.textContent = ""; });
    S.hint = null;
  }

  function armHint() {
    if (!S.hint || !S.hint.plan) return;
    if (S.hint.timer) clearTimeout(S.hint.timer);
    $$(".hint-blink").forEach(function (el) { el.classList.remove("hint-blink"); });
    $$(".panel-hint").forEach(function (el) { el.hidden = true; });
    const plan = S.hint.plan;
    S.hint.timer = setTimeout(function () {
      const target = plan.target();
      if (!target || !document.body.contains(target)) return;
      target.classList.add("hint-blink");
      const hintEl = plan.hintEl ? plan.hintEl() : null;
      if (hintEl) {
        hintEl.textContent = "👉 " + plan.text;
        hintEl.hidden = false;
      }
      speakIfAuto(plan.text);
    }, HINT_DELAY_MS);
  }

  function setHint(plan) {
    clearHint();
    S.hint = { plan: plan, timer: null };
    armHint();
  }

  /* ---------- 공용 조각 ---------- */
  function progressBar(now, total, label) {
    const wrap = document.createElement("div");
    wrap.className = "progress";
    const dots = [];
    for (let i = 1; i <= total; i++) {
      dots.push('<i class="' + (i <= now ? "on" : "") + '"></i>');
    }
    wrap.innerHTML = '<div class="progress-label">' + label + " — " + now + " / " + total + '</div><div class="progress-dots">' + dots.join("") + "</div>";
    return wrap;
  }

  function bigButton(label, opts) {
    const o = opts || {};
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "big-btn" + (o.kind ? " big-btn-" + o.kind : "");
    btn.innerHTML = label;
    if (o.id) btn.id = o.id;
    if (o.disabled) btn.disabled = true;
    if (o.onClick) btn.addEventListener("click", o.onClick);
    return btn;
  }

  function panelHintEl() {
    const p = document.createElement("p");
    p.className = "panel-hint";
    p.hidden = true;
    return p;
  }

  /* ============================================================
     1) 보이스피싱 모의 훈련
     ============================================================ */
  function openPhishing(index) {
    S.phishIndex = typeof index === "number" ? index : 0;
    drawPhishing();
  }

  function drawPhishing() {
    const total = PHISHING_SCENARIOS.length;
    const sc = PHISHING_SCENARIOS[S.phishIndex];
    openModal("🛡️ 보이스피싱 모의 훈련");
    const hintEl = panelHintEl();

    modalBody.appendChild(progressBar(S.phishIndex + 1, total, "문제"));

    const card = document.createElement("div");
    card.className = "phone-card";
    card.innerHTML =
      '<div class="phone-head"><span class="phone-kind">' + sc.kind + '</span><span class="phone-from">' + sc.from + "</span></div>" +
      '<p class="phone-text">' + sc.text + "</p>";
    modalBody.appendChild(card);

    const q = document.createElement("p");
    q.className = "question";
    q.textContent = "어떻게 하시겠어요? 맞는 것을 눌러 보세요.";
    modalBody.appendChild(q);

    const box = document.createElement("div");
    box.className = "choice-box";
    sc.choices.forEach(function (choice, i) {
      const btn = bigButton(choice.label, { kind: "choice" });
      btn.dataset.choice = String(i);
      btn.addEventListener("click", function () { answerPhishing(choice, i); });
      box.appendChild(btn);
    });
    modalBody.appendChild(box);
    modalBody.appendChild(hintEl);

    // 10초 동안 아무것도 누르지 않으면 첫 번째 단추가 깜빡인다
    setHint({
      target: function () { return box.children[0]; },
      hintEl: function () { return hintEl; },
      text: "먼저 ‘" + sc.choices[0].label + "’ 단추를 눌러 보세요. 하나를 고르면 결과를 알려 드려요."
    });
  }

  function answerPhishing(choice, index) {
    const sc = PHISHING_SCENARIOS[S.phishIndex];
    clearHint();
    const box = $(".choice-box", modalBody);
    if (box) $$("button", box).forEach(function (b) { b.disabled = true; });

    const result = document.createElement("div");
    result.className = "result " + (choice.safe ? "result-ok" : "result-bad");
    const lines = choice.safe
      ? ["잘하셨어요! 맞게 하셨습니다.", choice.why].concat(sc.lesson.slice(0, 2))
      : ["잠깐! 이건 사기입니다.", choice.why].concat(sc.lesson);
    result.innerHTML =
      '<p class="result-title">' + (choice.safe ? "✅ " : "🚨 ") + lines[0] + "</p>" +
      "<ul>" + lines.slice(1).map(function (l) { return "<li>" + l + "</li>"; }).join("") + "</ul>";
    modalBody.appendChild(result);
    speakIfAuto(lines.join(". "));
    announce(lines.slice(0, 2).join(" "));

    const footer = document.createElement("div");
    footer.className = "row-buttons";
    if (!choice.safe) {
      footer.appendChild(bigButton("🔁 다시 해 보기", { kind: "ghost", onClick: function () { drawPhishing(); } }));
    }
    const isLast = S.phishIndex >= PHISHING_SCENARIOS.length - 1;
    footer.appendChild(
      bigButton(isLast ? "🏁 훈련 마치기" : "다음 문제 →", {
        onClick: function () {
          if (isLast) {
            openConfidence("보이스피싱 모의 훈련 5문제", "phishing");
          } else {
            S.phishIndex += 1;
            drawPhishing();
          }
        }
      })
    );
    modalBody.appendChild(footer);
    if (result.scrollIntoView) result.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ============================================================
     2) 모의 키오스크 주문
     ============================================================ */
  function openKiosk() {
    S.kiosk = { step: 1, menu: null, option: null, paid: false };
    drawKiosk();
  }

  function drawKiosk() {
    const k = S.kiosk;
    openModal("🍔 모의 키오스크 주문");
    modalBody.appendChild(progressBar(Math.min(k.step, 3), 3, "단계"));

    const hintEl = panelHintEl();
    const screen = document.createElement("div");
    screen.className = "kiosk-screen";
    modalBody.appendChild(screen);
    modalBody.appendChild(hintEl);

    if (k.step === 1) {
      screen.innerHTML =
        '<p class="kiosk-title">1단계 — 무엇을 드릴까요?</p>' +
        '<p class="kiosk-sub">먹고 싶은 것을 한 번 누르세요.</p>';
      const grid = document.createElement("div");
      grid.className = "kiosk-grid";
      KIOSK_MENU.forEach(function (item) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kiosk-item";
        btn.setAttribute("aria-pressed", "false");
        btn.innerHTML = '<span class="kiosk-emoji" aria-hidden="true">' + item.emoji + "</span>" +
          '<span class="kiosk-name">' + item.name + "</span>" +
          '<span class="kiosk-detail">' + item.detail + "</span>" +
          '<span class="kiosk-price">' + item.price.toLocaleString("ko-KR") + "원</span>";
        btn.addEventListener("click", function () {
          k.menu = item;
          $$(".kiosk-item", grid).forEach(function (b) { b.classList.remove("selected"); b.setAttribute("aria-pressed", "false"); });
          btn.classList.add("selected");
          btn.setAttribute("aria-pressed", "true");
          nextBtn.disabled = false;
          speakIfAuto(item.name + "을 고르셨습니다. 아래 노란 단추를 누르면 다음으로 갑니다.");
          armHint();
        });
        grid.appendChild(btn);
      });
      screen.appendChild(grid);

      const nextBtn = bigButton("다음 →", { kind: "next", disabled: true, onClick: function () { k.step = 2; drawKiosk(); } });
      screen.appendChild(nextBtn);

      setHint({
        target: function () { return k.menu ? nextBtn : grid.children[0]; },
        hintEl: function () { return hintEl; },
        text: k.menu ? "고르셨으면 노란 ‘다음’ 단추를 눌러 보세요." : "먼저 먹고 싶은 것을 눌러 보세요. 커피·빵·햄버거 중에 하나요."
      });
      return;
    }

    if (k.step === 2) {
      screen.innerHTML =
        '<p class="kiosk-title">2단계 — <span class="term" data-easy="추가 고르기">옵션</span>을 고르세요</p>' +
        '<p class="kiosk-sub">더 고르고 싶은 것이 없으면 ‘그냥 이대로’를 누르세요.</p>';
      buildEasyGlosses();
      const grid = document.createElement("div");
      grid.className = "kiosk-grid kiosk-grid-4";
      KIOSK_OPTIONS.forEach(function (opt) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kiosk-item";
        btn.setAttribute("aria-pressed", "false");
        const priceText = opt.price ? "+" + opt.price.toLocaleString("ko-KR") + "원" : "0원";
        btn.innerHTML = '<span class="kiosk-emoji" aria-hidden="true">' + opt.emoji + "</span>" +
          '<span class="kiosk-name">' + opt.label + "</span>" +
          '<span class="kiosk-easy">' + opt.easy + "</span>" +
          '<span class="kiosk-price">' + priceText + "</span>";
        btn.addEventListener("click", function () {
          k.option = opt;
          $$(".kiosk-item", grid).forEach(function (b) { b.classList.remove("selected"); b.setAttribute("aria-pressed", "false"); });
          btn.classList.add("selected");
          btn.setAttribute("aria-pressed", "true");
          nextBtn.disabled = false;
          speakIfAuto(opt.label + "을 고르셨습니다. 아래 노란 단추를 누르세요.");
          armHint();
        });
        grid.appendChild(btn);
      });
      screen.appendChild(grid);

      const nextBtn = bigButton("다음 →", { kind: "next", disabled: true, onClick: function () { k.step = 3; drawKiosk(); } });
      screen.appendChild(nextBtn);

      setHint({
        target: function () { return k.option ? nextBtn : grid.children[0]; },
        hintEl: function () { return hintEl; },
        text: k.option ? "고르셨으면 노란 ‘다음’ 단추를 눌러 보세요." : "먼저 하나를 눌러 보세요. ‘그냥 이대로’를 눌러도 됩니다."
      });
      return;
    }

    if (k.step === 3) {
      const total = kioskTotal(k.menu, k.option);
      screen.innerHTML =
        '<p class="kiosk-title">3단계 — <span class="term" data-easy="돈 내기">결제</span>하기</p>' +
        '<div class="receipt">' +
        "<p><strong>" + (k.menu ? k.menu.name + " (" + k.menu.detail + ")" : "메뉴") + "</strong> — " + (k.menu ? k.menu.price.toLocaleString("ko-KR") : 0) + "원</p>" +
        "<p>추가 고르기: " + (k.option ? k.option.label : "없음") + " — " + (k.option ? k.option.price.toLocaleString("ko-KR") : 0) + "원</p>" +
        '<p class="receipt-total">합계 <strong>' + total.toLocaleString("ko-KR") + "원</strong></p>" +
        "</div>" +
        '<p class="kiosk-fake">이건 연습입니다. <strong>가짜 카드</strong>라서 실제 돈은 한 푼도 나가지 않습니다.</p>';
      buildEasyGlosses();
      const payBtn = bigButton("💳 카드 대기 (돈 내기)", { kind: "pay", onClick: pay });
      screen.appendChild(payBtn);

      function pay() {
        clearHint();
        payBtn.disabled = true;
        payBtn.textContent = "카드를 읽는 중…";
        speakIfAuto("카드를 읽는 중입니다. 잠시만 기다려 주세요.");
        setTimeout(function () {
          k.paid = true;
          k.step = 4;
          drawKiosk();
        }, 1200);
      }

      setHint({
        target: function () { return payBtn; },
        hintEl: function () { return hintEl; },
        text: "이제 카드 대는 단추를 눌러 보세요. 실제 돈은 나가지 않아요."
      });
      return;
    }

    // 4단계 — 끝
    const orderNo = 12;
    screen.innerHTML =
      '<div class="kiosk-done">' +
      '<p class="done-emoji" aria-hidden="true">🎉</p>' +
      '<p class="done-title">주문이 끝났어요!</p>' +
      '<p class="done-order">주문번호 <strong>' + orderNo + "번</strong></p>" +
      '<p class="done-sub">' + (k.menu ? k.menu.name : "메뉴") + (k.option && k.option.id !== "none" ? " · " + k.option.label : "") + " 주문이 끝났습니다.</p>" +
      "</div>";
      speakIfAuto("주문이 끝났습니다. 주문번호 " + orderNo + "번입니다. 처음 해 보셨는데 아주 잘하셨어요.");

    const row = document.createElement("div");
    row.className = "row-buttons";
    row.appendChild(bigButton("🏆 성공 인증 카드 만들기", { onClick: function () { openConfidence("모의 키오스크 주문", "kiosk"); } }));
    row.appendChild(bigButton("🔁 처음부터 다시", { kind: "ghost", onClick: openKiosk }));
    screen.appendChild(row);
    setHint({
      target: function () { return row.children[0]; },
      hintEl: function () { return hintEl; },
      text: "성공 인증 카드 단추를 눌러 오늘 해낸 것을 자랑해 보세요."
    });
  }

  /* ============================================================
     3) 자신감 한 문항 + 오늘의 성공 인증 카드
     ============================================================ */
  function openConfidence(taskLabel, activityId) {
    openModal("🏆 오늘 해냈어요");
    const box = document.createElement("div");
    box.className = "confidence";
    box.innerHTML =
      '<p class="done-emoji" aria-hidden="true">🎉</p>' +
      '<p class="done-title">' + taskLabel + " · 끝까지 해냈어요!</p>" +
      '<p class="question">혼자서도 스스로 할 수 있겠어요?</p>';
    modalBody.appendChild(box);

    const row = document.createElement("div");
    row.className = "row-buttons row-buttons-2";
    row.appendChild(bigButton("👍 할 수 있어요!", {
      onClick: function () { finishConfidence(taskLabel, activityId, "can"); }
    }));
    row.appendChild(bigButton("🔁 더 연습할래요", {
      kind: "ghost",
      onClick: function () { finishConfidence(taskLabel, activityId, "more"); }
    }));
    modalBody.appendChild(row);

    const note = document.createElement("p");
    note.className = "small-note";
    note.textContent = "정답은 없습니다. 솔직하게 고르시면 됩니다.";
    modalBody.appendChild(note);
    speakIfAuto(taskLabel + ", 끝까지 해냈어요. 혼자서도 스스로 할 수 있겠어요?");
  }

  function finishConfidence(taskLabel, activityId, confidence) {
    const record = {
      task: taskLabel,
      activity: activityId || "",
      confidence: confidence,
      date: formatKoreanDate(new Date()),
      at: new Date().toISOString()
    };
    saveJson(CARD_KEY, record);
    S.card = record;
    if (confidence === "can") {
      openSuccessCard(record);
      return;
    }
    openModal("한 번 더 연습");
    const box = document.createElement("div");
    box.className = "confidence";
    box.innerHTML =
      '<p class="done-emoji" aria-hidden="true">🌱</p>' +
      '<p class="done-title">더 연습하고 싶으시군요. 좋습니다.</p>' +
      '<p class="question">그래도 오늘 해낸 것은 자랑할 만합니다.<br>한 번 더 해 보시겠어요?</p>';
    modalBody.appendChild(box);
    const row = document.createElement("div");
    row.className = "row-buttons";
    row.appendChild(bigButton("🔁 한 번 더 연습하기", {
      onClick: function () { if (activityId === "phishing") openPhishing(0); else openKiosk(); }
    }));
    row.appendChild(bigButton("🏆 성공 인증 카드 만들기", { kind: "ghost", onClick: function () { openSuccessCard(record); } }));
    modalBody.appendChild(row);
    speakIfAuto("더 연습하고 싶으시군요. 그래도 오늘 해낸 것은 자랑할 만합니다.");
  }

  function openSuccessCard(record) {
    const data = record || (function () {
      try {
        const raw = localStorage.getItem(CARD_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    })();

    openModal("🏆 오늘의 성공 인증 카드");

    if (!data) {
      const empty = document.createElement("div");
      empty.className = "empty-box";
      empty.innerHTML =
        "<p>아직 만든 카드가 없어요.</p>" +
        "<p>‘모의 키오스크 주문’이나 ‘보이스피싱 모의 훈련’을 끝까지 해 보시면<br>오늘의 성공 인증 카드를 만들어 드립니다.</p>";
      modalBody.appendChild(empty);
      const row = document.createElement("div");
      row.className = "row-buttons";
      row.appendChild(bigButton("🍔 모의 키오스크 해 보기", { onClick: openKiosk }));
      row.appendChild(bigButton("🛡️ 보이스피싱 훈련 해 보기", { kind: "ghost", onClick: function () { openPhishing(0); } }));
      modalBody.appendChild(row);
      return;
    }

    const form = document.createElement("div");
    form.className = "nick-row";
    form.innerHTML =
      '<label for="nickInput">카드에 쓸 이름(별칭)</label>' +
      '<div class="nick-input-wrap">' +
      '<input id="nickInput" type="text" maxlength="12" placeholder="예: 고효종, 우리 할머니" value="' +
      String(data.nickname || S.nick || "").replace(/"/g, "&quot;").replace(/</g, "&lt;") + '">' +
      '<button type="button" id="nickApply" class="mini-btn">이름 넣기</button>' +
      "</div>";
    modalBody.appendChild(form);

    const canvas = document.createElement("canvas");
    canvas.className = "card-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "성공 인증 카드 미리보기");
    modalBody.appendChild(canvas);

    const note = document.createElement("p");
    note.className = "small-note";
    note.textContent = "‘사진으로 저장’을 누르면 이 카드가 그림 파일로 내려받아집니다. 카카오톡으로 가족에게 보내 보세요.";
    modalBody.appendChild(note);

    const row = document.createElement("div");
    row.className = "row-buttons row-buttons-2";
    const saveBtn = bigButton("🖼️ 사진으로 저장", {
      onClick: function () { saveCard(canvas, data); }
    });
    const shareBtn = bigButton("📤 가족에게 공유·복사", { kind: "ghost", onClick: function () { shareCard(canvas, data); } });
    row.appendChild(saveBtn);
    row.appendChild(shareBtn);
    modalBody.appendChild(row);

    function renderCard() {
      drawSuccessCard(canvas, {
        nickname: data.nickname || S.nick || "어르신",
        task: data.task,
        date: data.date,
        confidence: data.confidence
      });
    }
    renderCard();

    const nickInput = document.getElementById("nickInput");
    const nickApply = document.getElementById("nickApply");
    function applyNick() {
      const value = (nickInput.value || "").trim().slice(0, 12);
      data.nickname = value || "어르신";
      S.nick = data.nickname;
      try { localStorage.setItem(NICKNAME_KEY, data.nickname); } catch (e) {}
      saveJson(CARD_KEY, data);
      renderCard();
      announce("카드 이름을 '" + data.nickname + "'(으)로 바꿨습니다.");
    }
    if (nickApply) nickApply.addEventListener("click", applyNick);
    if (nickInput) nickInput.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); applyNick(); } });

    speakIfAuto((data.nickname || "어르신") + " 님, 오늘 " + data.task + ", 해냈습니다. 정말 잘하셨어요.");
  }

  function saveCard(canvas, data) {
    function fallback() {
      try {
        const url = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = url;
        a.download = "말벗-성공인증-" + new Date().toISOString().slice(0, 10) + ".png";
        document.body.appendChild(a);
        a.click();
        a.remove();
        announce("카드를 그림 파일로 저장했습니다. 사진첩이나 다운로드 폴더를 보세요.");
      } catch (e) {
        announce("이 브라우저에서는 저장이 잘 안 됩니다. 화면을 길게 눌러 사진으로 저장해 보세요.");
      }
    }
    if (!canvas.toBlob) { fallback(); return; }
    canvas.toBlob(function (blob) {
      if (!blob) { fallback(); return; }
      try {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "말벗-성공인증-" + new Date().toISOString().slice(0, 10) + ".png";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        announce("카드를 그림 파일로 저장했습니다. 다운로드 폴더의 '말벗-성공인증' 파일을 보세요.");
        speakIfAuto("카드를 사진 파일로 저장했습니다.");
      } catch (e) {
        fallback();
      }
    }, "image/png");
  }

  function shareCard(canvas, data) {
    const text = cardMessage({ nickname: data.nickname || S.nick, task: data.task, date: data.date });
    function copyText() {
      function done() {
        announce("자랑 문구를 복사했습니다. 카카오톡 대화창에 붙여넣기 하세요.");
        speakIfAuto("자랑 문구를 복사했습니다. 카카오톡에 붙여넣기 해 보세요.");
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
      function fallbackCopy() {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "readonly");
        ta.className = "copy-area";
        modalBody.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); done(); }
        catch (e) { announce("복사가 안 되면 아래 문구를 손으로 옮겨 적어 주세요."); textPreview(text); }
        ta.remove();
      }
    }
    function textPreview(t) {
      const box = document.createElement("pre");
      box.className = "copy-preview";
      box.textContent = t;
      modalBody.appendChild(box);
    }

    if (navigator.share && canvas.toBlob) {
      canvas.toBlob(function (blob) {
        const file = blob ? new File([blob], "말벗-성공인증.png", { type: "image/png" }) : null;
        const shareData = file && navigator.canShare && navigator.canShare({ files: [file] })
          ? { files: [file], text: text, title: "말벗 배움터 성공 인증" }
          : { text: text, title: "말벗 배움터 성공 인증" };
        navigator.share(shareData).catch(function () { copyText(); });
        announce("공유 창을 열었습니다. 카카오톡을 고르시면 됩니다.");
      }, "image/png");
      return;
    }
    copyText();
  }

  /* ============================================================
     4) 종이 안내문 쉬운 말 통역기
     ============================================================ */
  function stopNoticeMic() {
    if (S.recognition) {
      try { S.recognition.abort(); } catch (e) {}
      S.recognition = null;
    }
    const micToggle = document.getElementById("noticeMic");
    if (micToggle) {
      micToggle.setAttribute("aria-pressed", "false");
      micToggle.textContent = "🎤 말로 적기";
    }
  }

  function openNotice() {
    openModal("📄 종이 안내문 통역기");

    const intro = document.createElement("p");
    intro.className = "panel-lead";
    intro.textContent = "복지관·주민센터 안내문을 그대로 붙여넣거나, 말로 읽어 주세요. ‘언제까지 · 어디로 · 준비물’ 세 줄로 바꿔 드립니다.";
    modalBody.appendChild(intro);

    const wrap = document.createElement("div");
    wrap.className = "notice-wrap";
    wrap.innerHTML =
      '<label class="sr-only" for="noticeText">안내문 내용</label>' +
      '<textarea id="noticeText" maxlength="1500" rows="6" placeholder="예) 신청 기간: 12월 22일까지 / 장소: 하안동 행정복지센터 2층 / 준비물: 신분증"></textarea>';
    modalBody.appendChild(wrap);

    const tools = document.createElement("div");
    tools.className = "row-buttons row-buttons-3";
    const sampleBtn = bigButton("📋 예시 안내문 넣기", { kind: "ghost", onClick: function () { textarea.value = NOTICE_SAMPLE; announce("예시 안내문을 넣었습니다. ‘쉽게 풀어 주세요’를 누르면 세 줄로 바꿔 드립니다."); textarea.focus(); } });
    const micBtn = bigButton("🎤 말로 적기", { kind: "ghost", id: "noticeMic", onClick: startNoticeMic });
    const goBtn = bigButton("✨ 쉽게 풀어 주세요", { onClick: runNotice });
    tools.appendChild(sampleBtn);
    tools.appendChild(micBtn);
    tools.appendChild(goBtn);
    modalBody.appendChild(tools);

    const status = document.createElement("p");
    status.className = "panel-status";
    status.hidden = true;
    status.setAttribute("role", "status");
    modalBody.appendChild(status);

    const result = document.createElement("div");
    result.id = "noticeResult";
    result.className = "notice-result";
    modalBody.appendChild(result);

    const textarea = document.getElementById("noticeText");

    function startNoticeMic() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        announce("이 브라우저는 말로 적기를 지원하지 않습니다. 아래에 글자로 붙여넣어 주세요.");
        textarea.focus();
        return;
      }
      if (S.recognition) { stopNoticeMic(); return; }
      const rec = new SR();
      S.recognition = rec;
      rec.lang = "ko-KR";
      rec.continuous = false;
      rec.interimResults = true;
      let finalText = "";
      rec.onstart = function () {
        micBtn.setAttribute("aria-pressed", "true");
        micBtn.textContent = "⏹ 그만 듣기";
        status.hidden = false;
        status.textContent = "듣고 있어요… 안내문을 또박또박 읽어 주세요.";
      };
      rec.onresult = function (event) {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        status.textContent = (finalText + " " + interim).trim() || "듣고 있어요…";
      };
      rec.onerror = function () {
        status.textContent = "잘 듣지 못했어요. 글자로 붙여넣어 주세요.";
      };
      rec.onend = function () {
        const said = finalText.trim();
        S.recognition = null;
        micBtn.setAttribute("aria-pressed", "false");
        micBtn.textContent = "🎤 말로 적기";
        if (said) {
          textarea.value = (textarea.value ? textarea.value + "\n" : "") + said;
          status.textContent = "말로 적었습니다. ‘쉽게 풀어 주세요’를 눌러 주세요.";
        } else {
          status.hidden = true;
        }
      };
      try { rec.start(); }
      catch (e) {
        S.recognition = null;
        status.textContent = "말로 적기를 시작하지 못했습니다. 글자로 붙여넣어 주세요.";
      }
    }

    function runNotice() {
      const text = (textarea.value || "").trim();
      if (!text) {
        announce("안내문을 먼저 넣어 주세요. ‘예시 안내문 넣기’를 눌러도 됩니다.");
        textarea.focus();
        return;
      }
      stopPanelSpeech();
      goBtn.disabled = true;
      status.hidden = false;
      status.textContent = "선생님이 안내문을 읽고 있어요… 잠깐만 기다려 주세요.";
      result.innerHTML = "";

      fetch("api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, task: "notice" })
      })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (data) {
          let summary;
          let source;
          if (data && data.mode === "live" && typeof data.reply === "string") {
            summary = parseNoticeSummary(data.reply);
            source = "ai";
            if (!summary.when && !summary.where && !summary.bring) {
              summary = demoNoticeSummary(text);
              source = "demo";
            }
          } else {
            summary = demoNoticeSummary(text);
            source = "demo";
          }
          renderNotice(Object.assign({}, summary, { source: source }));
        })
        .catch(function () {
          const summary = demoNoticeSummary(text);
          summary.source = "demo";
          renderNotice(summary);
        })
        .finally(function () {
          goBtn.disabled = false;
          status.hidden = true;
        });

      function renderNotice(summary) {
        const rows = [
          { key: "when", icon: "📅", label: NOTICE_KEYS.when, value: summary.when },
          { key: "where", icon: "📍", label: NOTICE_KEYS.where, value: summary.where },
          { key: "bring", icon: "🎒", label: NOTICE_KEYS.bring, value: summary.bring }
        ];
        result.innerHTML =
          '<div class="notice-cards">' +
          rows.map(function (r) {
            return '<div class="notice-card">' +
              '<span class="notice-icon" aria-hidden="true">' + r.icon + "</span>" +
              '<span class="notice-label">' + r.label + "</span>" +
              '<span class="notice-value">' + escapeHtml(r.value) + "</span>" +
              "</div>";
          }).join("") +
          "</div>" +
          '<p class="small-note">' + (summary.source === "ai"
            ? "AI 선생님이 안내문을 읽고 세 줄로 정리했습니다. 중요한 일은 한 번 더 확인하세요."
            : "지금은 시연 모드라 안내문에서 세 줄을 직접 찾아 정리했습니다. AI 열쇠(API 키)가 있으면 더 자연스럽게 정리합니다.") +
          "</p>";

        const row = document.createElement("div");
        row.className = "row-buttons";
        const speakBtn = bigButton("🔊 소리로 듣기", {
          kind: "ghost",
          onClick: function () {
            speak("언제까지. " + summary.when + ". 어디로. " + summary.where + ". 준비물. " + summary.bring);
          }
        });
        const againBtn = bigButton("📄 다른 안내문 넣기", {
          kind: "ghost",
          onClick: function () { textarea.value = ""; result.innerHTML = ""; textarea.focus(); }
        });
        row.appendChild(speakBtn);
        row.appendChild(againBtn);
        result.appendChild(row);

        announce("세 줄로 정리했습니다. 언제까지 " + summary.when);
        speakIfAuto("안내문을 세 줄로 정리했습니다. 언제까지 " + summary.when + ". 어디로 " + summary.where + ". 준비물 " + summary.bring);
      }
    }
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ============================================================
     5) 생활 도움 바로가기
     ============================================================ */
  function openHelp(id) {
    if (id === "119") { open119(); return; }
    const card = HELP_CARDS[id];
    if (!card) return;
    openModal(card.emoji + " " + card.name);
    const box = document.createElement("div");
    box.className = "help-panel";
    box.innerHTML = card.lines.map(function (line, i) {
      return '<p class="help-line"><span class="help-num" aria-hidden="true">' + (i + 1) + "</span>" + escapeHtml(line) + "</p>";
    }).join("");
    modalBody.appendChild(box);

    const row = document.createElement("div");
    row.className = "row-buttons";
    const link = document.createElement("a");
    link.className = "big-btn big-btn-link";
    link.href = card.link.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = card.link.label;
    link.setAttribute("aria-label", card.link.label + " (새 창에서 열립니다)");
    row.appendChild(link);
    row.appendChild(bigButton("🔊 소리로 듣기", { kind: "ghost", onClick: function () { speak(card.name + ". " + card.lines.join(" ")); } }));
    modalBody.appendChild(row);

    speakIfAuto(card.name + ". " + card.lines.join(" "));
  }

  function open119() {
    openModal("🚨 119 부르기");
    const box = document.createElement("div");
    box.className = "confirm-box";
    box.innerHTML =
      '<p class="confirm-emoji" aria-hidden="true">🚨</p>' +
      '<p class="confirm-title">119에 전화할까요?</p>' +
      '<p class="confirm-sub">불이 났거나, 숨이 차고 가슴이 아픈 등<br><strong>정말 급한 일</strong>일 때만 눌러 주세요.</p>';
    modalBody.appendChild(box);

    const row = document.createElement("div");
    row.className = "row-buttons row-buttons-2";
    const yes = document.createElement("a");
    yes.className = "big-btn big-btn-danger";
    yes.href = "tel:119";
    yes.textContent = "네, 119에 전화해요";
    yes.setAttribute("aria-label", "119에 전화하기");
    yes.addEventListener("click", function () {
      announce("119로 전화를 겁니다. 휴대폰에서만 걸립니다.");
    });
    const no = bigButton("아니요, 그냥 닫기", { kind: "ghost", onClick: closeModal });
    row.appendChild(yes);
    row.appendChild(no);
    modalBody.appendChild(row);

    const pc = document.createElement("p");
    pc.className = "small-note";
    pc.textContent = "컴퓨터(PC)에서는 전화가 걸리지 않습니다. 휴대폰에서 눌러 주세요. 잘못 눌렀다면 ‘아니요’를 누르면 아무 일도 일어나지 않습니다.";
    modalBody.appendChild(pc);

    speakIfAuto("119에 전화할까요? 정말 급한 일일 때만 눌러 주세요.");
  }

  /* ============================================================
     연습 카드 열기
     ============================================================ */
  function openPractice(id) {
    if (id === "phishing") openPhishing(0);
    else if (id === "kiosk") openKiosk();
    else if (id === "notice") openNotice();
    else if (id === "card") openSuccessCard(null);
  }

  $$(".practice-btn[data-act]").forEach(function (btn) {
    btn.addEventListener("click", function () { openPractice(btn.dataset.act); });
  });
  $$(".help-btn[data-help]").forEach(function (btn) {
    btn.addEventListener("click", function () { openHelp(btn.dataset.help); });
  });

  /* ---------- 시작 ---------- */
  buildEasyGlosses();
  applyEasy(S.easy, true);
  renderFavorites();

  // 테스트·디버그용
  window.__malbutPractice = {
    version: PRACTICE_VERSION,
    state: S,
    openPractice: openPractice,
    openPhishing: openPhishing,
    openKiosk: openKiosk,
    openNotice: openNotice,
    openHelp: openHelp,
    openSuccessCard: openSuccessCard,
    openConfidence: openConfidence,
    closeModal: closeModal,
    toggleFavorite: toggleFavorite,
    applyEasy: applyEasy,
    parseNoticeSummary: parseNoticeSummary,
    demoNoticeSummary: demoNoticeSummary,
    drawSuccessCard: drawSuccessCard,
    hintDelay: HINT_DELAY_MS
  };
}

if (typeof document !== "undefined" && document.getElementById("modal") && document.getElementById("favList")) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}
