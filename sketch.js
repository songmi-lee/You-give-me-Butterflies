// You give me Butterflies — v4 (시뮬레이터 v2 구조)
// 흐름: 나비 만들기(처음 한 번) → 내 꽃밭 → 편지 → 친구 고르기(+한마디) → 손으로 나비 만들어 보내기
//       꽃밭에 날아온 나비를 누르면 → 손바닥을 펴서 그 사람의 나비를 전부 받기 → 양쪽 꽃밭에 꽃
//
// 키보드 (테스트용)
//   H : 디버그 표시     N : 이 기기만 하루 뒤로 (주소 뒤 ?day=1 도 같음)     U : 손 올리기 대신 (날려 보내기)
// 주소 뒤 ?reset : 이 기기의 사용자 정보를 지우고 처음부터

const VERSION = "v34"; // 고칠 때마다 숫자를 올리고, index.html의 ?v= 숫자도 같이 올리기
// 브라우저에 기억하는 "나"와 반 질문 통과 기록. 프로토타입은 이름을 바꿔 따로 씀 (같은 주소의 웹앱 계정과 섞이지 않게)
const KEY_ME = (window.STORE_PREFIX || "ygmb_") + "me", KEY_PASS = (window.STORE_PREFIX || "ygmb_") + "pass";

function IS_MOBILE() { return /Android|iPhone|iPad/i.test(navigator.userAgent); }

// ───────── 설정값 ─────────
const CFG = {
  EXTENDED: 1.55,       // 손가락 끝~손목 거리 / 손 크기 가 이 값보다 크면 "펴짐"
  CURLED: 1.25,         // 이 값보다 작으면 "접힘"
  STABLE_FRAMES: IS_MOBILE() ? 3 : 5,
  SMOOTH: 0.45,         // 손 관절 떨림 줄이기 (0~1, 작을수록 부드럽지만 느리게 따라옴)
  LOST_GRACE: 500,      // 손을 잠깐 놓쳐도 이 시간(ms)은 기다림
  CRAWL_TIME: 4200,     // 애벌레가 손가락을 타고 꾸물꾸물 내려오는 시간
  CATER_SIDE: 0.3,      // 애벌레가 검지의 어느 쪽을 탈지 (0 = 손가락 한가운데, 1 = 엄지 쪽 가장자리)
  COCOON_MIN: 3000,     // 이보다 짧게 쥐면 애벌레로 돌아감
  COCOON_FULL: 8000,    // 고치 다 자라는 시간 (채도 최대)
  LIFT_DIST: 0.12,      // 손바닥이 화면 높이의 이 비율만큼
  LIFT_TIME: 450,       //   이 시간(ms) 안에 위로 올라가면 날려 보내기
  RECEIVE_HOLD: 1200,   // 받을 때 손바닥을 펴고 있어야 하는 시간
  HAND_CONF: 0.85,      // 손 인식 신뢰도가 이보다 낮으면 손이 없는 걸로 (얼굴 등을 손으로 착각하는 것 막기)
  ALL_RECEIVE_PEOPLE: 10, // 보낸 사람이 이보다 많으면 "나비 전체 받기"
  DAY_START_HOUR: 4     // 새벽 4시에 날짜가 바뀜
};

const SHAPES = ["둥근", "뾰족", "하트", "제비꼬리", "잎사귀", "물결", "긴꼬리"];
const COLORS = [330, 352, 16, 42, 186, 205, 232, 272]; // 초록 계열은 꽃(줄기·잎)과 헷갈려서 뺌
const ANTS = ["동글", "돌돌", "짧은"];
const PATS = ["없음", "끝색", "테두리", "안쪽색"]; // 끝색 = 날개(꽃잎) 끝만 물듦, 안쪽색 = 몸(꽃 가운데) 쪽만 물듦
const PCOLS = ["흰색", "회색", "금색", "보색"];
const KEYS = ["shape", "color", "ant", "pat", "pc"];
const SIZES = { shape: SHAPES.length, color: COLORS.length, ant: ANTS.length, pat: PATS.length, pc: PCOLS.length };
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

// ───────── 전역 ─────────
let video = null, handPose = null, ctx;
let hands = [], smoothKP = null, rawKP = null, lastSeen = 0;
let debug = false;
let dayOffset = Number(new URLSearchParams(location.search).get("day") || 0);

let db = null, users = {}, bflies = {}, flowersDB = {};
let me = null; // { id, name, d:{shape,color,ant} }
let loaded = { users: false, b: false, f: false };

let mode = "make"; // make, garden, send, recv
let send = null, recv = null;
let gesture = "none", rawGesture = "none", gestureCount = 0;
let palmHist = [];

let scrollX = 0, stickRight = true;
let drag = null;
let bornAt = {}, gardenReady = false;
let tip = null, hitFlowers = [], hitButterflies = [];
let flyState = {}, pairT = {}, lastFlyT = 0, seenB = null; // seenB: 꽃밭을 처음 열 때 이미 있던 나비 (새로 온 나비만 날아 들어오게) // 꽃밭 나비들의 상태 (겹침 시간, 속도·방향·깊이)

// ───────── 시작 ─────────
async function setup() {
  createCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  // 나비 미리보기 캔버스 (p5 캔버스가 만들어진 뒤에 따로 붙임)
  const pv = document.createElement("canvas"); pv.id = "pv"; document.getElementById("pvBox").appendChild(pv);
  bindUI(); bindQuiz(); initMusic();
  initFirebase();
  if (new URLSearchParams(location.search).has("reset")) { try { localStorage.removeItem(KEY_ME); localStorage.removeItem(KEY_PASS); } catch (e) {} }
  me = loadMe();
  startGate(); // 오프닝(울타리) 화면 → 누르면 열리고 꽃밭(처음이면 나비 만들기)으로
  handPose = await ml5.handPose({ flipped: true, maxHands: 1 });
  if (video) handPose.detectStart(video, gotHands);
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
function gotHands(r) { hands = r; }

// ───────── 카메라: 보내기/받기 화면에서만 ─────────
function startCamera() {
  if (video) return;
  video = createCapture({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }, { flipped: true });
  video.hide();
  if (handPose) handPose.detectStart(video, gotHands);
}
function stopCamera() {
  if (!video) return;
  try { if (handPose) handPose.detectStop(); } catch (e) {}
  try { const st = video.elt && video.elt.srcObject; if (st) st.getTracks().forEach((t) => t.stop()); video.remove(); } catch (e) {}
  video = null; hands = []; smoothKP = null; gesture = rawGesture = "none"; palmHist = [];
}

// ───────── Firebase ─────────
function initFirebase() {
  try {
    firebase.initializeApp(FIREBASE_CONFIG);
    db = firebase.database();
    db.ref("users").on("value", (s) => { users = s.val() || {}; loaded.users = true; if (isShown("picker")) renderPicker(); });
    db.ref("butterflies").on("value", (s) => { bflies = s.val() || {}; loaded.b = true; if (isShown("picker")) renderPicker(); });
    db.ref("flowers").on("value", (s) => { flowersDB = s.val() || {}; loaded.f = true; });
  } catch (e) { console.error(e); toast("Firebase 설정을 확인해주세요 (firebase-config.js)"); }
}
const nameOf = (id) => (users[id] ? users[id].name : "누군가");
const designOf = (id) => ({ shape: 0, color: 0, ant: 0, pat: 0, pc: 0, ...((users[id] && users[id].d) || {}) });

function sentToday(from, to) { return Object.values(bflies).some((b) => b.from === from && b.to === to && b.date === dayKey()); }
function pendingGroups() {
  const g = {};
  for (const k in bflies) { const b = bflies[k]; if (b.to === me.id && !b.received) (g[b.from] = g[b.from] || []).push({ ...b, key: k }); }
  return Object.entries(g).map(([from, list]) => ({ from, list: list.sort((a, b) => (a.t || 0) - (b.t || 0)) }));
}
function myFlowers() {
  const out = [];
  for (const k in flowersDB) { const f = flowersDB[k]; if (f.from === me.id || f.to === me.id) out.push({ ...f, key: k, bs: Object.values(f.bs || {}) }); }
  return out.sort((a, b) => (a.t || 0) - (b.t || 0));
}
function writeSend() {
  return db.ref("butterflies").push({ from: me.id, to: send.to, date: dayKey(), sat: send.sat, msg: send.msg || "", received: false, t: Date.now() });
}
function writeReceive(groups) {
  const up = {};
  groups.forEach((g) => {
    g.list.forEach((b) => (up[`butterflies/${b.key}/received`] = true));
    const fk = db.ref("flowers").push().key;
    up[`flowers/${fk}`] = { from: g.from, to: me.id, bs: g.list.map((b) => ({ date: b.date, sat: b.sat, msg: b.msg || "" })), recvDate: dayKey(), t: Date.now(), glow: true };
  });
  return db.ref().update(up);
}

// ───────── 나 ─────────
function loadMe() { try { return JSON.parse(localStorage.getItem(KEY_ME) || "null"); } catch (e) { return null; } }
function saveMe() { try { localStorage.setItem(KEY_ME, JSON.stringify(me)); } catch (e) {} }

// ───────── 화면 ─────────
function show(id, on) { document.getElementById(id).classList.toggle("show", on); }
function isShown(id) { return document.getElementById(id).classList.contains("show"); }
function setButtons() {
  const g = mode === "garden";
  document.getElementById("mail").style.display = g ? "flex" : "none";
  document.getElementById("back").style.display = mode === "send" || mode === "recv" ? "block" : "none";
  if (!g) document.getElementById("allb").style.display = "none";
}

// ───────── 배경음악 ─────────
// 브라우저는 사용자가 한 번 누르기 전엔 소리를 막으므로, 울타리 문을 누르는 순간 시작
// 끝나면 1.5초 쉬었다가 처음부터 다시. 소리 크기는 왼쪽 아래 막대로, 그 기기에 기억됨
// 아이폰·아이패드는 audio.volume을 바꿀 수 없어서 Web Audio의 gain으로 조절
const bgm = { el: null, sfx: null, gain: null, vol: 0.5, started: false, fade: 1 };
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function initMusic() {
  bgm.el = document.getElementById("bgm"); bgm.sfx = document.getElementById("sfxOpen"); const sl = document.getElementById("vol");
  if (!bgm.el || !sl) return;
  try { const v = parseFloat(localStorage.getItem("ygmb_vol")); if (!isNaN(v)) bgm.vol = Math.min(1, Math.max(0, v)); } catch (e) {}
  sl.value = Math.round(bgm.vol * 100); paintVol();
  sl.addEventListener("input", () => {
    bgm.vol = sl.value / 100; applyVol(); paintVol();
    try { localStorage.setItem("ygmb_vol", String(bgm.vol)); } catch (e) {}
    if (!bgm.started) startMusic(); // 소리 막대를 먼저 만져도 시작
  });
  bgm.el.addEventListener("ended", () => setTimeout(() => { bgm.el.currentTime = 0; bgm.el.play().catch(() => {}); }, 1500));
}
// 울타리 문을 누르면: 문 열리는 효과음이 먼저, 1.6초 뒤 배경음악이 2초에 걸쳐 서서히 커짐
function startMusic(withSfx = false) {
  if (bgm.started || !bgm.el) return;
  bgm.started = true;
  if (IOS && !bgm.gain) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
      bgm.gain = ac.createGain(); bgm.gain.connect(ac.destination);
      bgm.sgain = ac.createGain(); bgm.sgain.connect(ac.destination);
      ac.createMediaElementSource(bgm.el).connect(bgm.gain);
      if (bgm.sfx) ac.createMediaElementSource(bgm.sfx).connect(bgm.sgain);
      ac.resume();
    } catch (e) { bgm.gain = bgm.sgain = null; }
  }
  const sfx = withSfx && bgm.sfx;
  if (sfx) { bgm.sfx.currentTime = 0; bgm.sfx.play().catch(() => {}); }
  bgm.fade = 0; applyVol();
  setTimeout(() => {
    bgm.el.play().then(() => {
      const t0 = performance.now();
      const iv = setInterval(() => { bgm.fade = Math.min(1, (performance.now() - t0) / 2000); applyVol(); if (bgm.fade >= 1) clearInterval(iv); }, 50);
    }).catch(() => { bgm.started = false; bgm.fade = 1; }); // 막히면 다음 누름 때 다시 시도
  }, sfx ? 1600 : 0);
}
function applyVol() {
  const v = bgm.vol * bgm.fade;
  if (bgm.gain) bgm.gain.gain.value = v; else if (bgm.el) bgm.el.volume = v;
  if (bgm.sgain) bgm.sgain.gain.value = bgm.vol; else if (bgm.sfx) bgm.sfx.volume = bgm.vol; // 효과음도 같은 소리 막대를 따름
}
function paintVol() {
  const sl = document.getElementById("vol"), wave = document.getElementById("volWave");
  if (sl) sl.style.setProperty("--p", sl.value + "%");
  if (wave) wave.style.opacity = bgm.vol > 0 ? 1 : 0.25;
}

// ───────── 오프닝: 꽃밭 울타리 ─────────
// 매번 앱을 열 때 보임. 누르면 가운데 문이 1초 안에 열리면서 뒤에 있던 꽃밭이 드러남 (열리는 중에 또 누르면 바로 넘어감)
// 받을 나비가 있으면 그 사람들의 나비가 울타리 위에 앉아 있음
let gate = null, gateFont = 0; // gateFont: 제목 글꼴을 다 받은 시각 (받기 전엔 제목을 그리지 않음 → 다른 글꼴이 잠깐 보이지 않게)
const GATE_OPEN = 1000;
function startGate() {
  mode = "gate"; gate = { t0: 0 }; setButtons();
  const ready = () => { if (!gateFont) gateFont = millis() || 1; };
  if (document.fonts) Promise.all([document.fonts.load("500 60px 'Cormorant Garamond'", "You give me"), document.fonts.load("italic 500 60px 'Cormorant Garamond'", "Butterflies")]).then(ready, ready);
  else ready();
  setTimeout(ready, 2500); // 글꼴이 너무 늦으면 그냥 그림
}
function openGate() { startMusic(true); if (!gate) return; if (!gate.t0) gate.t0 = millis(); else gate.t0 = millis() - GATE_OPEN; }
// 처음 온 사람의 배경: 하늘과 땅만
function drawEmptySky(W, H) {
  const sky = skyNow(), gy = H * 0.67, sg = ctx.createLinearGradient(0, 0, 0, gy + 20);
  sg.addColorStop(0, sky.top); sg.addColorStop(1, sky.bottom); ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
  drawStars(sky, W, gy, 0);
  sky.ground.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, gy + H * 0.08 * i, W, H); });
}
// 밤하늘 별 (꽃밭과 오프닝이 같이 씀)
function drawStars(sky, W, gy, sx) {
  if (sky.night <= 0.02) return;
  const base = ctx.globalAlpha;
  ctx.fillStyle = `rgba(255,255,255,${0.5 * sky.night})`;
  for (let i = 0; i < 90; i++) { const tw = 0.6 + 0.4 * Math.sin(millis() * 0.0008 + i); ctx.globalAlpha = base * tw; ctx.fillRect(((i * 97 - sx * 0.3) % W + W) % W, (i * 53) % Math.max(gy - 40, 1), 1.6, 1.6); }
  ctx.globalAlpha = base;
}
function finishGate() { gate = null; if (me && me.d) enterGarden(); else if (passedQuiz()) showMake(); else showQuiz(); }
// ───────── 처음 가입할 때: "우리 몇 반이었지?" (그 반 사람만 아는 질문) ─────────
// 정답은 코드에 그대로 쓰지 않고 해시값으로만 비교
const QUIZ_HASH = 3666881943;
function quizHash(s) { let x = 5381; for (const c of "ygmb-class:" + s) x = ((x * 33) ^ c.charCodeAt(0)) >>> 0; return x; }
function passedQuiz() { try { return localStorage.getItem(KEY_PASS) === "1"; } catch (e) { return false; } }
function showQuiz() {
  mode = "quiz"; setButtons();
  const boxes = [...document.querySelectorAll("#quiz .digit")], msg = document.getElementById("quizMsg");
  boxes.forEach((b) => (b.value = "")); msg.textContent = "";
  show("quiz", true); setTimeout(() => boxes[0].focus(), 50);
}
function bindQuiz() {
  const boxes = [...document.querySelectorAll("#quiz .digit")], msg = document.getElementById("quizMsg"), card = document.querySelector("#quiz .card");
  const check = () => {
    const v = boxes.map((b) => b.value).join("");
    if (v.length < 3) { msg.textContent = "세 칸을 모두 채워주세요"; return; }
    if (quizHash(v) === QUIZ_HASH) {
      try { localStorage.setItem(KEY_PASS, "1"); } catch (e) {}
      show("quiz", false); showMake();
    } else {
      msg.textContent = "음… 다시 생각해볼까요?";
      card.classList.remove("shake"); void card.offsetWidth; card.classList.add("shake");
      boxes.forEach((b) => (b.value = "")); boxes[0].focus();
    }
  };
  boxes.forEach((b, i) => {
    b.addEventListener("input", () => { b.value = b.value.replace(/[^0-9]/g, "").slice(-1); if (b.value && i < 2) boxes[i + 1].focus(); if (b.value && i === 2) check(); });
    b.addEventListener("keydown", (e) => { if (e.key === "Backspace" && !b.value && i > 0) { boxes[i - 1].focus(); boxes[i - 1].value = ""; e.preventDefault(); } if (e.key === "Enter") check(); });
  });
  const go = document.getElementById("quizGo");
  if (window.SKIP_QUIZ) { // 테스트용: 질문은 그대로 보이고, 확인 대신 건너뛰기 (숫자를 맞게 넣어도 통과)
    go.textContent = "건너뛰기(테스트버전)";
    go.onclick = () => { try { localStorage.setItem(KEY_PASS, "1"); } catch (e) {} show("quiz", false); showMake(); };
  } else go.onclick = check;
}
function drawGate(W, H) {
  // 뒤: 내 꽃밭 (처음 온 사람은 하늘과 땅만)
  if (me && me.d) drawGarden(W, H);
  else drawEmptySky(W, H);
  document.getElementById("allb").style.display = "none";
  const t = gate.t0 ? cl((millis() - gate.t0) / GATE_OPEN, 0, 1) : 0;
  if (t >= 1) { finishGate(); return; }
  const door = ease(cl(t / 0.7, 0, 1)), fade = 1 - cl((t - 0.35) / 0.65, 0, 1);
  const sky = skyNow(), k = Math.min(W, H) / 420, T = millis() * 0.001;
  ctx.save(); ctx.globalAlpha = fade;
  // 하늘 막 (뒤 꽃밭이 비치지 않게)
  const vg = ctx.createLinearGradient(0, 0, 0, H);
  vg.addColorStop(0, sky.top); vg.addColorStop(0.7, sky.bottom); vg.addColorStop(1, sky.ground[0]);
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  { const a = ctx.globalAlpha; drawStars(sky, W, H * 0.67, 0); ctx.globalAlpha = a; } // 꽃밭 하늘과 똑같은 별
  // 울타리 위치
  const fy = H * 0.63, fb = H * 0.86, ph = fb - fy;
  const pw = cl(W / 30, 12, 26), step = pw * 1.55, gw = Math.min(W * 0.34, 240 * k + 40), gx0 = W / 2 - gw / 2, gx1 = W / 2 + gw / 2;
  const wood = "#f1e6d0", woodS = "#c7b28c";
  // 땅
  ctx.fillStyle = sky.ground[1]; ctx.beginPath(); ctx.moveTo(0, fb - 6); for (let x = 0; x <= W + 20; x += 20) ctx.lineTo(x, fb - 6 + Math.sin(x * 0.02) * 4); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  const picket = (x, top, w) => { // 끝이 둥근 울타리 판자
    ctx.beginPath(); ctx.moveTo(x, fb); ctx.lineTo(x, top + w * 0.5); ctx.arc(x + w / 2, top + w * 0.5, w / 2, Math.PI, 0); ctx.lineTo(x + w, fb); ctx.closePath();
    ctx.fillStyle = wood; ctx.fill(); ctx.strokeStyle = woodS; ctx.lineWidth = 1.5; ctx.stroke();
  };
  const rail = (x0, x1, y) => { ctx.fillStyle = wood; ctx.strokeStyle = woodS; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.rect(x0, y, x1 - x0, pw * 0.55); ctx.fill(); ctx.stroke(); };
  // 양옆 울타리
  for (const [a, b] of [[-pw, gx0 - pw * 0.8], [gx1 + pw * 0.8, W + pw]]) {
    rail(a, b, fy + ph * 0.28); rail(a, b, fy + ph * 0.7);
    for (let x = a; x < b - pw * 0.2; x += step) picket(x, fy + Math.sin(x * 0.05) * 2, pw);
  }
  // 문 기둥
  for (const x of [gx0 - pw * 1.1, gx1 + pw * 0.1]) {
    ctx.fillStyle = wood; ctx.strokeStyle = woodS; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.rect(x, fy - pw * 0.6, pw, fb - fy + pw * 0.6); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + pw / 2, fy - pw * 0.95, pw * 0.42, 0, 7); ctx.fill(); ctx.stroke();
  }
  // 문 두 짝: 바깥쪽 경첩을 축으로 안쪽(사용자 쪽)으로 열림 → 가로로 좁아짐
  const dw = gw / 2;
  for (const side of [-1, 1]) {
    ctx.save();
    const hx = side < 0 ? gx0 : gx1; ctx.translate(hx, 0); ctx.scale(-side * (1 - door * 0.9), 1);
    const n = Math.max(3, Math.round(dw / step));
    const top = (u) => fy - ph * 0.12 * Math.sin((u * 0.5 + 0.5) * Math.PI) ; // 가운데로 갈수록 살짝 높아지는 아치
    for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; picket(dw * u - pw / 2, top(u) - ph * 0.04, pw); }
    rail(0, dw, fy + ph * 0.28); rail(0, dw, fy + ph * 0.7);
    ctx.restore();
  }
  // 받을 나비가 있으면 울타리 위에 앉아 있음 (최대 5명)
  if (me && me.d && loaded.b) {
    const groups = pendingGroups().slice(0, 5), sz = 26 * k + 6;
    const spots = [gx0 - pw * 0.6, gx1 + pw * 0.6, gx0 - step * 4, gx1 + step * 4.5, gx0 - step * 8];
    groups.forEach((g, i) => {
      const x = spots[i], sat = Math.max(...g.list.map((b) => b.sat || 85)), lift = door * sz * 2.5;
      drawSide(x, fy - pw * (i < 2 ? 1.4 : 0.2) - sz * 0.25 - lift, sz, designOf(g.from), sat, 0, i % 2 ? 1 : -1, 1, -0.28, ctx, restV(i * 1.7, T));
    });
  }
  // 제목
  const big = Math.min(W * 0.12, 84 * Math.max(1, k * 0.8)), ty = H * 0.23;
  const titleA = gateFont ? cl((millis() - gateFont) / 400, 0, 1) : 0; // 글꼴이 준비되면 살짝 나타남
  ctx.globalAlpha = fade * titleA;
  ctx.textAlign = "center"; ctx.fillStyle = "#fffaf2"; ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 12;
  ctx.font = `500 ${Math.round(big * 0.55)}px 'Cormorant Garamond', Georgia, serif`; ctx.fillText("You give me", W / 2, ty);
  ctx.font = `italic 500 ${Math.round(big)}px 'Cormorant Garamond', Georgia, serif`; ctx.fillText("Butterflies", W / 2, ty + big * 0.95);
  ctx.shadowBlur = 0;
  const waiting = me && me.d && loaded.b ? pendingGroups().reduce((a, g) => a + g.list.length, 0) : 0;
  const sub = waiting ? `나비 ${waiting}마리가 기다리고 있어요 · 눌러서 들어가기` : "눌러서 들어가기";
  needFont(sub);
  ctx.globalAlpha = fade * (0.55 + 0.35 * Math.sin(T * 2));
  ctx.font = "15px 'Gowun Dodum','Noto Sans KR',sans-serif"; ctx.fillText(sub, W / 2, ty + big * 1.5);
  ctx.restore();
}

// ───────── 나비 만들기: 후보 4마리 중 고르기 + "조금 고치기" + 반 친구와 겹치지 않게 ─────────
const draft = { shape: 0, color: 0, ant: 0, pat: 0, pc: 0 };
let cands = [], tweakOpen = false;
const sameD = (a, b) => KEYS.every((k) => (a[k] || 0) === (b[k] || 0));
function takenBy(d) { // 같은 나비를 이미 쓰는 반 친구
  for (const id in users) if ((!me || id !== me.id) && users[id] && users[id].d && sameD({ pat: 0, pc: 0, ...users[id].d }, d)) return users[id].name;
  return null;
}
function randomDesign() {
  for (let tries = 0; tries < 200; tries++) {
    const d = {}; KEYS.forEach((k) => (d[k] = rnd(SIZES[k])));
    if (!takenBy(d) && !cands.some((c) => sameD(c, d))) return d;
  }
  const d = {}; KEYS.forEach((k) => (d[k] = rnd(SIZES[k]))); return d;
}
function rollCands() { cands = []; for (let i = 0; i < 4; i++) cands.push(randomDesign()); Object.assign(draft, cands[0]); }
function showMake() {
  mode = "make";
  document.getElementById("nameInput").value = (me && me.name) || ""; // 예전 이름이 있으면 채워두고, 고칠 수 있게
  tweakOpen = false; rollCands();
  renderMake(); show("make", true); setButtons();
}
function renderMake() {
  const chip = (k, labels) => labels.map((n, i) => `<button data-k="${k}" data-v="${i}" aria-pressed="${draft[k] === i}">${n}</button>`).join("");
  document.getElementById("cands").innerHTML = cands.map((c, i) => `<button class="cand" data-c="${i}" aria-pressed="${sameD(c, draft)}" aria-label="후보 ${i + 1}"><canvas></canvas></button>`).join("");
  document.getElementById("cShape").innerHTML = chip("shape", SHAPES);
  document.getElementById("cColor").innerHTML = COLORS.map((h, i) => `<button class="sw" data-k="color" data-v="${i}" aria-pressed="${draft.color === i}" aria-label="색 ${i + 1}" style="background:hsl(${h},85%,64%)"></button>`).join("");
  document.getElementById("cAnt").innerHTML = chip("ant", ANTS);
  document.getElementById("cPat").innerHTML = chip("pat", PATS);
  document.getElementById("cPc").innerHTML = chip("pc", PCOLS);
  document.getElementById("tweak").style.display = tweakOpen ? "block" : "none";
  document.getElementById("tweakBtn").textContent = tweakOpen ? "고치기 닫기" : "조금 고치기";
  const who = takenBy(draft);
  document.getElementById("taken").textContent = who ? `이미 ${who}${josaI(who)} 쓰는 나비예요. 하나만 바꿔 주세요.` : "";
  document.getElementById("makeOk").disabled = !!who;
}
function finishMake() {
  const name = document.getElementById("nameInput").value.trim();
  if (!name) { toast("이름을 써주세요"); return; }
  if (takenBy(draft)) { toast("이미 다른 친구가 쓰는 나비예요"); return; }
  me = { id: (me && me.id) || "u" + Date.now().toString(36) + rnd(1e4), name, d: { ...draft }, joined: (me && me.joined) || Date.now() };
  saveMe();
  show("make", false);
  enterGarden();
}

function enterGarden() {
  mode = "garden";
  stopCamera();
  show("picker", false);
  if (db && me) db.ref("users/" + me.id).set({ name: me.name, d: me.d, joined: me.joined || Date.now() });
  setButtons();
}

let pickTo = null;
function openPicker() {
  pickTo = null;
  document.getElementById("msgOn").checked = false;
  document.getElementById("msgInput").style.display = "none";
  document.getElementById("msgInput").value = "";
  renderPicker(); show("picker", true);
}
function renderPicker() {
  const others = Object.entries(users).filter(([id, u]) => id !== me.id && u && u.name).sort((a, b) => a[1].name.localeCompare(b[1].name, "ko"));
  const list = document.getElementById("pickList");
  if (!others.length) { list.innerHTML = `<p style="margin:0">아직 다른 사람이 없어요.<br>다른 기기에서 들어와 주세요.</p>`; }
  else list.innerHTML = others.map(([id, u]) => {
    const done = sentToday(me.id, id), h = COLORS[(u.d || {}).color || 0];
    return `<button data-id="${id}" ${done ? "disabled" : ""} aria-pressed="${pickTo === id}">
      <span><span style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px;background:hsl(${h},80%,62%)"></span>${escapeHTML(u.name)}</span><small>${done ? "오늘 보냈어요" : ""}</small></button>`;
  }).join("");
  document.getElementById("pickGo").disabled = !pickTo;
}
function startSend() {
  const msg = document.getElementById("msgOn").checked ? document.getElementById("msgInput").value.trim().slice(0, 8) : "";
  show("picker", false);
  send = { to: pickTo, msg, phase: "WAIT", t0: millis(), sat: 0, held: 0, flyFrom: null };
  mode = "send"; startCamera(); setButtons();
}
function startRecv(from) {
  const groups = from === "*" ? pendingGroups() : pendingGroups().filter((g) => g.from === from);
  if (!groups.length) return;
  recv = { groups, all: from === "*", list: groups.flatMap((g, gi) => g.list.map((b) => ({ b, from: g.from, gi }))), phase: "wait", t0: millis(), openSince: 0, done: false };
  tip = null; mode = "recv"; startCamera(); setButtons();
}

function bindUI() {
  const $ = (id) => document.getElementById(id);
  $("make").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-k]"); if (b) { draft[b.dataset.k] = +b.dataset.v; renderMake(); return; }
    const c = e.target.closest("button[data-c]"); if (c) { Object.assign(draft, cands[+c.dataset.c]); renderMake(); }
  });
  $("rand").onclick = () => { rollCands(); renderMake(); };
  $("tweakBtn").onclick = () => { tweakOpen = !tweakOpen; renderMake(); };
  $("makeOk").onclick = finishMake;
  $("mail").onclick = openPicker;
  $("pickCancel").onclick = () => show("picker", false);
  $("pickList").addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b && !b.disabled) { pickTo = b.dataset.id; renderPicker(); } });
  $("msgOn").onchange = (e) => { $("msgInput").style.display = e.target.checked ? "block" : "none"; if (e.target.checked) $("msgInput").focus(); };
  $("pickGo").onclick = startSend;
  $("back").onclick = enterGarden;
  $("allb").onclick = () => startRecv("*");

  const onUI = (e) => e.target.closest && e.target.closest("button, input, .overlay");
  document.addEventListener("pointerdown", (e) => { if (mode === "gate") { if (!onUI(e)) openGate(); return; } if (onUI(e) || mode !== "garden") return; drag = { x0: e.clientX, s0: scrollX, moved: false }; });
  document.addEventListener("pointermove", (e) => {
    if (mode !== "garden") return;
    if (drag) {
      const dx = e.clientX - drag.x0;
      if (Math.abs(dx) > 8) drag.moved = true;
      if (drag.moved) { scrollX = drag.s0 - dx; tip = null; }
    } else if (e.pointerType === "mouse" && !onUI(e)) hover(e.clientX, e.clientY);
  });
  document.addEventListener("pointerup", (e) => { if (drag && !drag.moved && !onUI(e)) tap(e.clientX, e.clientY); drag = null; });
  window.addEventListener("wheel", (e) => { if (mode === "garden") { scrollX += e.deltaX || e.deltaY; tip = null; } }, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (document.activeElement && document.activeElement.tagName === "INPUT") return;
    if (mode === "gate" && (e.key === "Enter" || e.key === " ")) { openGate(); return; }
    if (e.key === "h" || e.key === "H") debug = !debug;
    if (e.key === "n" || e.key === "N") { dayOffset++; toast("이 기기 날짜: " + dayLabel()); }
    if ((e.key === "u" || e.key === "U") && send && send.phase === "BUTTERFLY") flyAway();
  });
}

function tap(x, y) {
  const near = hitButterflies.filter((o) => Math.hypot(o.x - x, o.y - y) < o.r).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  if (near.length) { startRecv(near[0].from); return; }
  const f = hitFlowers.slice().reverse().find((o) => Math.hypot(o.x - x, o.y - y) < o.r);
  tip = f || null;
  if (f && f.f.glow && f.f.from === me.id && db) db.ref(`flowers/${f.f.key}/glow`).set(false); // 보낸 사람이 누르면 반짝임 멈춤
}
function hover(x, y) { const f = hitFlowers.slice().reverse().find((o) => Math.hypot(o.x - x, o.y - y) < o.r); tip = f || null; }

// ───────── 메인 루프 ─────────
function draw() {
  const W = width, H = height;
  ctx.fillStyle = "#0f1c18"; ctx.fillRect(0, 0, W, H);
  if (mode === "gate") { drawGate(W, H); ctx.fillStyle = "rgba(255,255,255,.3)"; ctx.font = "11px monospace"; ctx.textAlign = "left"; ctx.fillText(VERSION, 8, H - 8); return; }
  if (mode === "quiz") { drawEmptySky(W, H); return; }
  if (mode === "make") { drawMakePreview(); return; }
  if (!me) return;

  const hand = updateHand(W, H);
  if (mode === "garden") drawGarden(W, H);
  else if (mode === "send") { drawVideo(); updateSend(hand, W, H); }
  else if (mode === "recv") { drawVideo(); updateRecv(hand, W, H); }
  ctx.fillStyle = "rgba(255,255,255,.3)"; ctx.font = "11px monospace"; ctx.textAlign = "left"; ctx.fillText(VERSION, 8, H - 8);
  if (debug) drawDebug(hand);
}

// ───────── 손 (떨림 줄이기 + 잠깐 놓쳐도 유지) ─────────
function updateHand(W, H) {
  if (!video) return null;
  const good = hands.filter((h) => (h.confidence == null || h.confidence >= CFG.HAND_CONF));
  let raw = good.length ? toScreen(good[0]).keypoints : null;
  if (raw && Math.hypot(raw[9].x - raw[0].x, raw[9].y - raw[0].y) < Math.min(W, H) * 0.06) raw = null; // 너무 작은 손(잘못 인식)은 무시
  if (raw) {
    rawKP = raw;
    if (!smoothKP) smoothKP = raw.map((p) => ({ ...p }));
    else smoothKP.forEach((p, i) => { p.x += (raw[i].x - p.x) * CFG.SMOOTH; p.y += (raw[i].y - p.y) * CFG.SMOOTH; });
    lastSeen = millis();
  }
  const visible = smoothKP && millis() - lastSeen < CFG.LOST_GRACE;
  const hand = visible ? { keypoints: smoothKP } : null;
  const g = hand ? classify(hand) : "none";
  if (g === rawGesture) gestureCount++; else { rawGesture = g; gestureCount = 1; }
  if (gestureCount >= CFG.STABLE_FRAMES) gesture = rawGesture;
  if (hand) { const pc = palmCenter(hand); palmHist.push({ t: millis(), y: pc.y, x: pc.x }); }
  palmHist = palmHist.filter((p) => millis() - p.t < 800);
  return hand;
}

// ───────── 꽃밭 ─────────
const COLW = 44, ROWS = 3, ROW_ORDER = [1, 2, 0], PER_SCREEN = 10;
function drawGarden(W, H) {
  const k = Math.min(W, H) / 420, gy = H * 0.67; // 화면 아래 1/3만 꽃밭, 위 2/3는 하늘과 나비
  const list = myFlowers();
  if (loaded.f && !gardenReady) { list.forEach((f) => (bornAt[f.key] = -1e9)); gardenReady = true; }
  const cols = Math.ceil(list.length / ROWS);
  // 받지 않은 나비: 오래된 것부터 왼쪽으로. 한 화면에 10마리 정도
  const groups = pendingGroups();
  const all = groups.flatMap((g) => g.list.map((b) => ({ b, from: g.from }))).sort((a, b) => (a.b.t || 0) - (b.b.t || 0));
  const bScreens = Math.max(1, Math.ceil(all.length / PER_SCREEN));
  const worldW = Math.max(W * bScreens, 60 * k + cols * COLW * k + 90);
  const maxS = Math.max(0, worldW - W);
  if (stickRight && !drag) scrollX = maxS;
  scrollX = Math.max(0, Math.min(maxS, scrollX)); if (drag) stickRight = scrollX >= maxS - 2;

  // 하늘: 이 기기의 지금 시각에 맞춘 색 + 땅 3겹 (가로 스크롤에 맞춰 천천히 움직임)
  const sky = skyNow();
  const sg = ctx.createLinearGradient(0, 0, 0, gy + 20);
  sg.addColorStop(0, sky.top); sg.addColorStop(1, sky.bottom);
  ctx.fillStyle = sg; ctx.fillRect(0, 0, W, gy + 30);
  drawStars(sky, W, gy, scrollX);
  sky.ground.map((c, i) => [c, gy + H * 0.08 * i, [0.6, 0.8, 1][i]]).forEach(([c, y0, par], bi) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, y0);
    for (let x = 0; x <= W + 20; x += 20) { const wx = x + scrollX * par; ctx.lineTo(x, y0 + Math.sin(wx * 0.018 + bi * 2) * 5); }
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  });

  // 꽃
  hitFlowers = [];
  const items = list.map((f, i) => {
    let x, y, sc, row;
    const col = Math.floor(i / ROWS); row = ROW_ORDER[i % ROWS];
    // 새 꽃이 늘 오른쪽 끝에 오도록 오른쪽부터 채움 (나비가 많아 꽃밭이 넓어져도 최근 꽃은 첫 화면에)
    x = worldW - 50 * k - (cols - 1 - col) * COLW * k - (row === 1 ? COLW * k * 0.5 : row === 0 ? COLW * k * 0.25 : 0) - scrollX;
    y = H * (0.735 + row * 0.08) + ((i * 37) % 3 - 1) * 3; sc = k * [0.85, 0.95, 1.05][row];
    return { f, x, y, sc, row };
  });
  items.sort((a, b) => a.row - b.row).forEach(({ f, x, y, sc, row }) => {
    if (x < -80 || x > W + 80) return;
    if (!(f.key in bornAt)) bornAt[f.key] = millis();
    const g = ease(cl((millis() - bornAt[f.key]) / 900, 0, 1));
    ctx.save(); if (row === 0) ctx.globalAlpha = 0.85;
    const head = drawFlower(x, y, f, sc * g, f.glow && f.from === me.id);
    ctx.restore();
    hitFlowers.push({ x: head.x, y: head.y, r: 16 * sc + 10, f });
  });

  // 제목 (밝은 낮 하늘에서도 읽히게 그림자)
  ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 6;
  ctx.fillStyle = "#ffffff"; ctx.textAlign = "left"; ctx.font = "26px 'Gowun Dodum','Noto Sans KR',sans-serif";
  needFont(me.name + "의 꽃밭"); ctx.fillText(me.name + "의 꽃밭", 22, 46);
  ctx.font = "13px 'Noto Sans KR',sans-serif"; ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillText(dayLabel(), 22, 68);
  if (scrollX > 4) { ctx.fillStyle = "rgba(255,255,255,.7)"; ctx.font = "12px 'Noto Sans KR'"; ctx.fillText("‹ 지난 나비와 꽃", 14, gy - 8); }
  ctx.shadowBlur = 0; ctx.shadowColor = "transparent";

  // 날아온 나비 (받지 않은 나비 전부) — 하늘(위 2/3)에서만, 꽃밭과 같이 가로 스크롤
  hitButterflies = [];
  const T = millis() * 0.001;
  const size = 30 * k + 4;
  const slow = 1 / (1 + Math.max(0, all.length - 5) / 12); // 많을수록 다 같이 천천히
  const skyTop = 110, skyBot = gy - size * 0.6;
  const cy = (skyTop + skyBot) / 2, ry = Math.max(20, (skyBot - skyTop) / 2 - size * 0.5);
  // 서로 밀어내지 않고 그냥 스쳐 지나감: 나비마다 높이 대역과 앞뒤 깊이(크기)만 조금씩 다르게
  // 다만 두 나비가 너무 오래(1.2초 넘게) 겹쳐 있으면, 한 마리만 자연스럽게
  //   (1) 빨라지거나 느려지거나  (2) 방향을 돌림  (앞뒤 크기는 바꾸지 않음: 다시 커지면서 다른 나비를 뚫고 나오는 것처럼 보여서)
  //   — 전부 몇 초에 걸쳐 서서히 바뀜. 갑자기 튕기지 않음
  const now = millis() * 0.001, dt = Math.min(0.1, Math.max(0, now - (lastFlyT || now))); lastFlyT = now;
  // 꽃밭을 열었을 때 이미 와 있던 나비는 그대로 날고, 그 뒤에 새로 온 나비만 화면 가장자리에서 날아 들어옴
  if (!seenB && loaded.b) { seenB = new Set(all.map((e) => e.b.key)); }
  const fl = [];
  all.forEach((e, i) => {
    const seed = i * 2.39 + hashSeed(e.b.key);
    const j = all.length - 1 - i;
    const lane = ((j % 3) - 1) * ry * 0.35, depth = 0.82 + 0.3 * (((seed * 7.31) % 1 + 1) % 1);
    // 화면 단위로 끊지 않고, 나비 구역(한 화면에 10마리 내외가 되는 너비) 전체에 오래된 순서로 왼쪽부터 고르게 퍼뜨림
    // 나비마다 날아다니는 범위가 이웃 나비와 넉넉히 겹쳐서, 어디서 끊기거나 비어 보이지 않음
    const zoneW = W * bScreens, zoneL = worldW - zoneW, gap = zoneW / all.length;
    const rx = cl(gap * 2.2, W * 0.2, W * 0.42);
    const cx = zoneL + rx * 0.6 + (zoneW - rx * 1.2) * (all.length === 1 ? 0.5 : i / (all.length - 1));
    const box = { cx: cx - scrollX, cy: cy + lane, rx, ry: ry * 0.7 };
    if (box.cx + rx + size < 0 || box.cx - rx - size > W) return; // 화면 밖
    const k = e.b.key || "s" + seed;
    const st = flyState[k] || (flyState[k] = { tau: T * speedOf(seed) * slow, sp: 1, spT: 1, dir: 1, dirT: 1, spUntil: 0, cool: 0 });
    // 목표값을 향해 천천히 따라감
    st.sp += (st.spT - st.sp) * (1 - Math.exp(-dt * 1.4));
    st.dir += (st.dirT - st.dir) * (1 - Math.exp(-dt * 1.3)); // 방향 전환: 점점 느려졌다가 멈칫, 반대로
    if (now > st.spUntil) st.spT = 1;
    // 경로상 느린 구간이나 나비가 많아 다 같이 느려질 때도 너무 오래 멈춰 보이지 않게 최소 속도를 보장
    //   (방향을 돌리는 순간의 짧은 멈칫은 그대로 둠)
    const rate = speedOf(seed) * slow * st.sp * st.dir;
    const w0 = wander(seed, st.tau, 0, 0, rx, ry * 0.7), w1 = wander(seed, st.tau + 0.02, 0, 0, rx, ry * 0.7);
    const v = Math.hypot(w1.x - w0.x, w1.y - w0.y) / 0.02 * Math.abs(rate), vmin = size * 0.5;
    const need = Math.abs(st.dir) > 0.6 && v < vmin ? Math.min(6, vmin / Math.max(v, 1e-3)) : 1;
    st.kick = (st.kick || 1) + (need - (st.kick || 1)) * (1 - Math.exp(-dt * 3));
    st.tau += dt * rate * st.kick;
    if (seenB && !seenB.has(e.b.key)) { seenB.add(e.b.key); st.arrive = { t0: now, side: null, y: 0.15 + 0.5 * Math.random() }; }
    fl.push({ e, seed, box, k, st, depth });
  });
  // 위치만 먼저 계산 → 오래 겹친 짝 찾기
  const ARRIVE = 3.5; // 날아 들어오는 데 걸리는 시간(초)
  fl.forEach((q) => {
    const p = drawFlyer(q.seed, T, q.box, size * q.depth, designOf(q.e.from), q.e.b.sat, ctx, 0, slow, null, q.st);
    q.off = null;
    const ar = q.st.arrive;
    if (ar) {
      // 자기 자리에서 가까운 쪽 화면 가장자리 바깥에서 출발해, 자리까지 부드럽게 날아옴
      if (ar.side == null) ar.side = p.x > W / 2 ? 1 : -1;
      const sx = ar.side > 0 ? W + size * 1.5 : -size * 1.5, sy = skyTop + (skyBot - skyTop) * ar.y;
      const offAt = (t) => { const f = cl((t - ar.t0) / ARRIVE, 0, 1), e = f * f * (3 - 2 * f); return { x: (sx - p.x) * (1 - e), y: (sy - p.y) * (1 - e) + Math.sin(f * Math.PI) * -size * 0.8 }; };
      const o = offAt(now), o2 = offAt(now + 0.3);
      if (now - ar.t0 >= ARRIVE) q.st.arrive = null;
      else q.off = { x: o.x, y: o.y, bx: o2.x, by: o2.y };
    }
    q.x = p.x + (q.off ? q.off.x : 0); q.y = p.y + (q.off ? q.off.y : 0);
  });
  for (let a = 0; a < fl.length; a++) for (let b = a + 1; b < fl.length; b++) {
    const A = fl[a], B = fl[b], pk = A.k < B.k ? A.k + "|" + B.k : B.k + "|" + A.k;
    const near = Math.hypot(A.x - B.x, A.y - B.y) < size * 0.8 * (A.depth + B.depth) / 2;
    pairT[pk] = near ? (pairT[pk] || 0) + dt : Math.max(0, (pairT[pk] || 0) - dt * 2);
    if (pairT[pk] < 1.2) continue;
    const who = [A, B].filter((q) => now > q.st.cool);
    if (!who.length) continue;
    const q = who.length === 2 ? (A.depth < B.depth ? A : B) : who[0]; // 둘 다 가능하면 뒤에 있는(작은) 나비가 반응
    if (Math.random() < 0.6) { q.st.spT = Math.random() < 0.5 ? 0.5 : 1.6; q.st.spUntil = now + 4 + Math.random() * 3; } // 속도 바꾸기
    else q.st.dirT = -q.st.dirT; // 방향 돌리기
    q.st.cool = now + 5; pairT[pk] = -1.5; // 반응한 뒤엔 잠깐 여유
  }
  fl.sort((a, b) => a.depth - b.depth).forEach((q) => { // 작은(먼) 나비부터 그려서 큰(가까운) 나비가 앞에
    const p = drawFlyer(q.seed, T, q.box, size * q.depth, designOf(q.e.from), q.e.b.sat, ctx, 1, slow, q.off, q.st);
    hitButterflies.push({ x: p.x, y: p.y, r: Math.max(size * q.depth * 1.3, 34), from: q.e.from });
  });
  document.getElementById("allb").style.display = groups.length > CFG.ALL_RECEIVE_PEOPLE ? "block" : "none";

  ctx.textAlign = "center"; ctx.font = "14px 'Noto Sans KR',sans-serif"; ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 6;
  if (all.length) ctx.fillText("나비를 누르면 그 사람이 보낸 나비를 받아요", W / 2, 100);
  else if (!list.length) ctx.fillText("아직 핀 꽃이 없어요. 편지 아이콘을 눌러 나비를 보내보세요", W / 2, gy + H * 0.15);

  ctx.shadowBlur = 0; ctx.shadowColor = "transparent";
  if (tip) drawTip(tip, W);
}

// 하늘 색: 이 기기의 시계 기준 (시각 사이는 부드럽게 섞음)
const SKY = [ // [시각, 위, 아래, 밤 정도, 땅 3겹]
  [0, "#0b1430", "#1b2a4a", 1, ["#102420", "#132a24", "#17302a"]],
  [5, "#24305e", "#c99a9a", 0.6, ["#1b3329", "#20392e", "#264034"]],
  [7, "#79a9d8", "#f2d6ae", 0, ["#36603f", "#3f6c47", "#4a7a50"]],
  [12, "#5ea7e6", "#cfe8f6", 0, ["#3e6e46", "#47794e", "#528756"]],
  [17, "#5f99cf", "#efd09e", 0, ["#3a6443", "#43704a", "#4e7d52"]],
  [19, "#38468a", "#ef8d6c", 0.2, ["#24402f", "#2a4834", "#31503a"]],
  [21, "#121a3a", "#363260", 0.85, ["#14291f", "#183025", "#1d362b"]],
  [24, "#0b1430", "#1b2a4a", 1, ["#102420", "#132a24", "#17302a"]]
];
function skyNow() {
  const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
  let i = 0; while (i < SKY.length - 2 && h >= SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], t = (h - a[0]) / (b[0] - a[0]);
  return { top: mixHex(a[1], b[1], t), bottom: mixHex(a[2], b[2], t), night: lp(a[3], b[3], t), ground: a[4].map((c, j) => mixHex(c, b[4][j], t)) };
}
function mixHex(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return "rgb(" + A.map((v, i) => Math.round(lp(v, B[i], t))).join(",") + ")";
}

function drawTip(h, W) {
  const f = h.f;
  // 짧게: 누가 누구에게, 몇 마리, 처음 보낸 날, 받은 날 (마우스 호버 / 폰·태블릿은 탭)
  const first = f.bs.map((b) => b.date).sort()[0];
  const lines = [`${nameOf(f.from)} → ${nameOf(f.to)} · 나비 ${f.bs.length}마리`, "처음 보낸 날: " + String(first).split("-").join("."), "받은 날: " + String(f.recvDate).split("-").join(".")];
  ctx.font = "13px 'Noto Sans KR',sans-serif";
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 24, hh = lines.length * 20 + 14;
  const x = cl(h.x - w / 2, 8, W - w - 8), y = Math.max(8, h.y - h.r - hh - 6);
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.roundRect(x, y, w, hh, 10); ctx.fill();
  ctx.fillStyle = "#14231e"; ctx.textAlign = "left";
  lines.forEach((l, i) => ctx.fillText(l, x + 12, y + 24 + i * 20));
}

// ───────── 보내기 ─────────
function setSend(ph) { send.phase = ph; send.t0 = millis(); }
function flyAway() { send.flyFrom = send.rawPalm || send.palm || { x: width / 2, y: height / 2 }; setSend("FLYING"); }

function updateSend(hand, W, H) {
  const s = send, t = millis() - s.t0, k = Math.min(W, H) / 380, d = me.d;
  // 나비는 떨림 줄이기를 거치지 않은 실제 손바닥 위치에 붙임 (손을 빨리 움직여도 손바닥에 붙어 있게)
  if (hand) { s.palm = palmCenter(hand); s.rawPalm = rawKP ? palmCenter({ keypoints: rawKP }) : s.palm; }
  pill(`${nameOf(s.to)}에게${s.msg ? " · “" + s.msg + "”" : ""}`, W);

  switch (s.phase) {
    case "WAIT":
      if (hand && gesture === "point") setSend("CATER");
      guide("검지 하나를 내밀어 애벌레를 데려오세요");
      break;
    case "CATER":
      if (!hand) { setSend("WAIT"); break; }
      drawCaterpillar(rawKP && hands.length ? { keypoints: rawKP } : hand, cl(t / CFG.CRAWL_TIME, 0, 1), k, t);
      if (t > CFG.CRAWL_TIME && gesture === "fist") setSend("COCOON");
      guide(t > CFG.CRAWL_TIME ? "손을 감싸 쥐어 애벌레를 품어주세요" : "애벌레가 손가락을 타고 내려오고 있어요");
      break;
    case "COCOON": {
      s.held = t;
      if (s.palm) drawGlow(s.palm, cl(t / CFG.COCOON_FULL, 0, 1), COLORS[d.color], k, t - CFG.COCOON_FULL);
      if (hand && gesture === "open") {
        if (t < CFG.COCOON_MIN) { setSend("CATER"); s.t0 = millis() - CFG.CRAWL_TIME; toast("너무 일찍 폈어요. 애벌레로 돌아갔어요"); }
        else { s.sat = Math.round(60 + 40 * cl((Math.min(t, CFG.COCOON_FULL) - CFG.COCOON_MIN) / (CFG.COCOON_FULL - CFG.COCOON_MIN), 0, 1)); palmHist = []; setSend("BUTTERFLY"); }
      }
      guide(t >= CFG.COCOON_FULL ? "이제 손을 펴도 돼요" : t >= CFG.COCOON_MIN ? "조금 더 품으면 더 진해져요. 펴도 괜찮아요" : `${nameOf(s.to)}${eulReul(nameOf(s.to))} 떠올리며 품어주세요`);
      break;
    }
    case "BUTTERFLY": {
      const g = ease(cl(t / 700, 0, 1)), p = s.rawPalm || s.palm || { x: W / 2, y: H / 2 };
      // 손바닥 위에 날개를 접고 앉아 있음 (옆모습, 몸은 비스듬한 수평)
      drawSide(p.x, p.y - 14 * k, 50 * k * (0.6 + 0.4 * g), d, s.sat, 0, 1, g, -0.32, ctx, restV(0, millis() * 0.001));
      // 손을 위로 빠르게 올리면 날려 보내기
      if (t > 600 && hand && gesture === "open" && palmHist.length > 2) {
        const old = palmHist.find((q) => millis() - q.t <= CFG.LIFT_TIME) || palmHist[0];
        if (old.y - p.y > H * CFG.LIFT_DIST) flyAway();
      }
      guide("손을 위로 올려 날려 보내세요");
      break;
    }
    case "FLYING": {
      const f = cl(t / 2600, 0, 1);
      const open = cl(f / 0.25, 0, 1);
      // 날개를 펴는 동안은 손바닥에 붙어서 같이 움직이고, 다 편 순간의 손바닥에서 떠오름
      if (open < 1 && hand && s.rawPalm) s.flyFrom = s.rawPalm;
      const p = s.flyFrom;
      const up = Math.max(0, (f - 0.25) / 0.75), ph = t * 0.009; // 날개를 펄럭이기 시작해서 비스듬히 날아오름
      const bx = p.x + up * W * 0.25 + Math.sin(f * 7) * 14 * up, by = lp(p.y - 14 * k, -90, 1 - (1 - up) ** 2) + Math.cos(ph) * 4 * k;
      drawSide(bx, by, 50 * k, d, s.sat, ph, 1, 1, lp(-0.32, -0.15, up), ctx, open < 1 ? lp(1, sideV(ph), ease(open)) : null);
      if (f >= 1) {
        setSend("SENDING");
        writeSend().then(() => { toast(`나비가 ${nameOf(s.to)}에게 날아갔어요`); enterGarden(); })
          .catch((e) => { console.error(e); toast("보내지 못했어요. 인터넷을 확인해주세요"); enterGarden(); });
      }
      break;
    }
  }
}

// ───────── 받기 ─────────
function updateRecv(hand, W, H) {
  const r = recv, n = r.list.length, T = millis() * 0.001, k = Math.min(W, H) / 380;
  const one = r.groups.length === 1;
  pill(one ? `${nameOf(r.groups[0].from)}의 나비` : `나비 ${n}마리 · ${r.groups.length}명`, W);
  const sz = (n > 12 ? 20 : n > 4 ? 26 : 34) * k;

  r.pos = r.pos || [];
  if (r.phase === "wait") {
    const box = { cx: W / 2, cy: H * 0.26, rx: W * 0.32, ry: 40 };
    r.list.forEach((e, i) => { const q = drawFlyer(i * 1.7, T, box, sz, designOf(e.from), e.b.sat, ctx, i < 14 ? 1 : 0); r.pos[i] = q; });
    const ok = hands.length > 0 && isPresentedPalm(hand, W, H) && handStill(hand);
    if (ok) {
      if (!r.openSince) r.openSince = millis();
      if (millis() - r.openSince >= CFG.RECEIVE_HOLD) { r.phase = "land"; r.t0 = millis(); r.start = r.pos.map((q) => ({ ...q })); }
    } else r.openSince = 0;
    guide(r.openSince ? "그대로 잠깐만 있어 주세요" : "손을 펴서 내밀어 주세요 🫴");
    return;
  }

  // 펼친 손바닥이 안 보이면 내려앉지 않고 다시 기다림 (0.3초까지는 봐줌)
  const presented = hands.length > 0 && isPresentedPalm(hand, W, H);
  if (!presented) {
    if (!r.lostAt) r.lostAt = millis();
    if (millis() - r.lostAt > 300) { r.phase = "wait"; r.openSince = 0; r.lostAt = 0; return; }
  } else r.lostAt = 0;
  const t = millis() - r.t0, palm = (hand && palmCenter(hand)) || r.lastPalm || { x: W / 2, y: H * 0.6 };
  r.lastPalm = palm;
  let doneAt;
  if (r.groups.length > 1) {
    // 여러 사람을 한 번에 받을 때: 같은 사람의 나비끼리 먼저 모여 하나로 합쳐지며 반짝, 그 한 마리씩 손바닥에 내려앉음
    const G = r.groups.length, MERGE = 1400, STEP = 140;
    const mp = (gi) => ({ x: W * (0.12 + 0.76 * (G === 1 ? 0.5 : gi / (G - 1))), y: H * 0.2 + (gi % 2) * 34 * k });
    const mergeF = cl(t / MERGE, 0, 1);
    if (mergeF < 1) r.list.forEach((e, i) => {
      const st = r.start[i] || { x: W / 2, y: H * 0.26 }, to = mp(e.gi), ee = ease(mergeF);
      drawSide(lp(st.x, to.x, ee), lp(st.y, to.y, ee), sz * lp(1, 0.8, ee), designOf(e.from), e.b.sat, T * 7 + i, to.x >= st.x ? 1 : -1, 1, 0);
    });
    r.groups.forEach((g, gi) => {
      const d = designOf(g.from), h = COLORS[d.color], m = mp(gi), cnt = g.list.length;
      const fl = (t - MERGE * 0.85) / 700; // 합쳐지는 순간 반짝
      if (fl > 0 && fl < 1) {
        const R = (40 + 60 * fl) * k, gr = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, R);
        gr.addColorStop(0, hsl(h, 90, 88, 0.7 * (1 - fl))); gr.addColorStop(1, hsl(h, 90, 70, 0));
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, 7); ctx.fill(); ctx.restore();
      }
      if (t < MERGE) return;
      const f = cl((t - MERGE - gi * STEP) / 1100, 0, 1), ee = ease(f);
      const spot = landSpot(gi, G, hand, palm, k);
      const big = Math.min(sz * (1.1 + Math.min(cnt, 6) * 0.06), spot.hs * (G > 8 ? 0.42 : 0.55)), sat = Math.max(...g.list.map((b) => b.sat));
      const to = { x: spot.x, y: spot.y - big * 0.28 };
      const v = f < 1 ? lp(sideV(T * 7 + gi), 1, ee * ee) : restV(gi, T);
      drawSide(lp(m.x, to.x, ee), lp(m.y, to.y, ee), big, d, sat, 0, f < 1 ? (to.x >= m.x ? 1 : -1) : (gi % 2 ? -1 : 1), 1, -0.3, ctx, v);
      if (f >= 1 && cnt > 1) { ctx.font = "11px 'Noto Sans KR'"; ctx.textAlign = "center"; ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.beginPath(); ctx.roundRect(to.x - 13, to.y + big * 0.3, 26, 16, 8); ctx.fill(); ctx.fillStyle = "#fff"; ctx.fillText("×" + cnt, to.x, to.y + big * 0.3 + 12); }
    });
    doneAt = MERGE + (G - 1) * STEP + 1100;
  } else {
    const gap = n > 8 ? 160 : 420;
    r.list.forEach((e, i) => {
      const f = cl((t - i * gap) / 1200, 0, 1);
      const st = r.start[i] || { x: W / 2, y: H * 0.26 };
      if (f <= 0) { drawFlyer(i * 1.7, T, { cx: W / 2, cy: H * 0.26, rx: W * 0.32, ry: 40 }, sz, designOf(e.from), e.b.sat); return; }
      const spot = landSpot(i, n, hand, palm, k), lsz = Math.min(sz * 1.15, spot.hs * (n > 8 ? 0.42 : 0.55));
      const to = { x: spot.x, y: spot.y - lsz * 0.28 };
      const ee = ease(f), dir = to.x >= st.x ? 1 : -1;
      const v = f < 1 ? lp(sideV(T * 7 + i), 1, ee * ee) : restV(i, T);
      drawSide(lp(st.x, to.x, ee), lp(st.y, to.y, ee), lsz, designOf(e.from), e.b.sat, 0, f < 1 ? dir : (i % 2 ? -1 : 1), 1, -0.3, ctx, v);
    });
    doneAt = (n - 1) * gap + 1000;
  }
  const msgs = r.list.filter((e) => e.b.msg).map((e) => (one ? "" : nameOf(e.from) + " ") + `“${e.b.msg}”`);
  msgs.forEach(needFont); // 받는 사람 화면의 한마디도 꽃밭 제목과 같은 글꼴(Gowun Dodum)로
  if (t > doneAt) {
    guide(one ? `${nameOf(r.groups[0].from)}의 나비 ${n}마리가 내려앉았어요` : `${r.groups.length}명의 나비 ${n}마리가 내려앉았어요`);
    if (msgs.length) { ctx.font = "19px 'Gowun Dodum','Noto Sans KR'"; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; msgs.slice(0, 4).forEach((m, i) => ctx.fillText(m, W / 2, 96 + i * 26)); }
  } else guide("나비가 내려앉고 있어요");
  if (t > doneAt + 1800 + Math.min(msgs.length, 4) * 300 && presented && !r.done) {
    r.done = true;
    writeReceive(r.groups).then(() => { toast(r.all ? `꽃 ${r.groups.length}송이가 피었어요` : `${nameOf(r.groups[0].from)}의 꽃이 피었어요`); setTimeout(enterGarden, 300); })
      .catch((e) => { console.error(e); toast("받지 못했어요. 인터넷을 확인해주세요"); enterGarden(); });
  }
}

// 받기용: 손을 펴서 내밀었는지 확인 — 세운 손바닥(✋)도, 위로 내민 손(🫴)도 OK
//   네 손가락 중 3개 이상 펴짐 + 손이 충분히 큼 (+ 받기 시작 전엔 잠깐 가만히 있어야 함)
//   🫴처럼 손가락이 카메라 쪽을 향하면 화면에서 손가락이 짧아 보이므로, ml5가 주는 3D 좌표(실제 길이)로 손가락이 펴졌는지 봄
function isPresentedPalm(hand, W, H) {
  if (!hand) return false;
  const kp = hand.keypoints;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of kp) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  if (Math.hypot(x1 - x0, y1 - y0) < Math.min(W, H) * 0.16) return false; // 너무 작은 손(잘못 인식)은 무시
  const k3 = hands[0] && hands[0].keypoints3D;
  const P = k3 && k3.length === 21 ? k3 : kp, z = (p) => p.z || 0;
  const d = (a, b) => Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y, z(P[a]) - z(P[b]));
  const palm = d(9, 0) || 1, need = P === k3 ? 1.5 : CFG.EXTENDED;
  return [8, 12, 16, 20].filter((i) => d(i, 0) / palm > need).length >= 3;
}
// 손이 거의 움직이지 않는지 (손을 휘두르다 우연히 받아지지 않게)
function handStill(hand) {
  const kp = hand.keypoints, palmLen = Math.hypot(kp[9].x - kp[0].x, kp[9].y - kp[0].y) || 1;
  const recent = palmHist.filter((p) => millis() - p.t < 400);
  if (recent.length < 2) return true;
  const a = recent[0], b = recent[recent.length - 1];
  return Math.hypot(b.x - a.x, b.y - a.y) < Math.max(palmLen * 0.6, 25);
}

// 손 위에 나비가 앉을 자리: 손바닥 가운데와 손가락 끝·마디에 골고루 (서로 멀리 떨어진 순서)
function handSpots(kp) {
  const pc = palmCenter({ keypoints: kp });
  const order = [8, 20, 12, 4, 16, 6, 18, 10, 14, 5, 17, 9, 13, 3, 7, 19, 11, 15, 2];
  return [pc].concat(order.map((i) => kp[i]));
}
function landSpot(i, total, hand, palm, k) {
  const kp = rawKP && hands.length ? rawKP : hand ? hand.keypoints : null;
  if (kp) {
    const sp = handSpots(kp);
    if (i < sp.length) return { x: sp[i].x, y: sp[i].y, hs: Math.hypot(kp[9].x - kp[0].x, kp[9].y - kp[0].y) };
  }
  const a = (i * 2.4) % (Math.PI * 2), r = (60 + (i % 3) * 30) * k; // 자리가 모자라면 손 주변에
  return { x: palm.x + Math.cos(a) * r, y: palm.y + Math.sin(a) * r * 0.6, hs: 100 * k };
}

// ───────── 나비, 꽃, 애벌레, 빛 ─────────
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
function upperPath(shape) {
  const p = new Path2D();
  switch (shape) {
    case 0: p.ellipse(0.5, -0.3, 0.5, 0.36, -0.5, 0, Math.PI * 2); break;
    case 1: p.moveTo(0, -0.05); p.quadraticCurveTo(0.3, -0.8, 1.02, -0.72); p.quadraticCurveTo(0.78, -0.18, 0.04, 0.06); p.closePath(); break;
    case 2: p.moveTo(0, 0); p.bezierCurveTo(0.05, -0.95, 0.95, -0.95, 0.82, -0.32); p.bezierCurveTo(0.75, -0.06, 0.3, 0.02, 0, 0); p.closePath(); break;
    case 3: p.moveTo(0, -0.05); p.bezierCurveTo(0.2, -0.82, 0.98, -0.78, 0.92, -0.34); p.bezierCurveTo(0.86, -0.1, 0.3, 0.02, 0, 0.05); p.closePath(); break;
    case 4: p.ellipse(0.56, -0.26, 0.6, 0.21, -0.45, 0, Math.PI * 2); break;
    case 5: p.moveTo(0, -0.04); p.quadraticCurveTo(0.22, -0.86, 0.9, -0.8); scallops(p, 0.9, -0.8, [[0.95, -0.58], [0.9, -0.38], [0.78, -0.19], [0.6, -0.04]], 0.32); p.quadraticCurveTo(0.3, 0.02, 0, 0.04); p.closePath(); break; // 물결: 바깥 가장자리가 구불구불
    default: p.moveTo(0, -0.04); p.bezierCurveTo(0.2, -0.8, 0.85, -0.88, 0.98, -0.68); p.bezierCurveTo(0.9, -0.3, 0.55, -0.05, 0, 0.04); p.closePath(); // 긴꼬리
  }
  return p;
}
// 가장자리를 물결(작은 반원 여러 개)로: 점과 점 사이를 바깥으로 볼록하게
function scallops(p, x0, y0, pts, b) {
  let px = x0, py = y0;
  for (const [x, y] of pts) { const dx = x - px, dy = y - py; p.quadraticCurveTo((px + x) / 2 + dy * b, (py + y) / 2 - dx * b, x, y); px = x; py = y; }
}
function lowerPath(shape) {
  const p = new Path2D();
  switch (shape) {
    case 0: p.ellipse(0.38, 0.35, 0.34, 0.27, 0.4, 0, Math.PI * 2); break;
    case 1: p.moveTo(0, 0.05); p.quadraticCurveTo(0.62, 0.12, 0.7, 0.62); p.quadraticCurveTo(0.3, 0.52, 0, 0.14); p.closePath(); break;
    case 2: p.ellipse(0.27, 0.2, 0.28, 0.24, 0.5, 0, Math.PI * 2); break; // 하트: 윗날개에 붙게
    case 3: p.moveTo(0, 0.05); p.bezierCurveTo(0.5, 0.08, 0.62, 0.42, 0.46, 0.5); p.lineTo(0.58, 0.98); p.lineTo(0.37, 0.56); p.bezierCurveTo(0.2, 0.52, 0.05, 0.3, 0, 0.13); p.closePath(); break;
    case 4: p.ellipse(0.4, 0.3, 0.42, 0.16, 0.7, 0, Math.PI * 2); break;
    case 5: p.moveTo(0, 0.05); p.quadraticCurveTo(0.45, 0.0, 0.62, 0.2); scallops(p, 0.62, 0.2, [[0.66, 0.4], [0.56, 0.56], [0.38, 0.64], [0.18, 0.56]], 0.32); p.quadraticCurveTo(0.02, 0.42, 0, 0.14); p.closePath(); break;
    default: // 긴꼬리: 뒷날개 끝에 아주 긴 꼬리 (끝이 살짝 넓적)
      p.moveTo(0, 0.04); p.bezierCurveTo(0.42, 0.02, 0.58, 0.3, 0.44, 0.48); p.quadraticCurveTo(0.44, 0.9, 0.62, 1.3); p.quadraticCurveTo(0.64, 1.46, 0.5, 1.42);
      p.quadraticCurveTo(0.3, 0.92, 0.27, 0.54); p.bezierCurveTo(0.12, 0.48, 0.02, 0.3, 0, 0.12); p.closePath();
  }
  return p;
}
let UP = null, LOW = null;
function paths() { if (!UP) { UP = SHAPES.map((_, i) => upperPath(i)); LOW = SHAPES.map((_, i) => lowerPath(i)); } }

function drawButterfly(x, y, size, d, sat, flapAmt, alpha = 1, rot = 0, c = ctx) {
  paths();
  const h = COLORS[d.color];
  c.save(); c.globalAlpha = alpha; c.translate(x, y); c.rotate(rot);
  for (const side of [-1, 1]) {
    c.save(); c.scale(side * flapAmt * size, size);
    c.lineWidth = 2 / size; c.strokeStyle = hsl(h, sat, 30);
    c.fillStyle = hsl(h, sat, 64); c.fill(UP[d.shape]); drawPattern(c, UP[d.shape], d, sat, true, size); c.stroke(UP[d.shape]);
    c.fillStyle = hsl(h, sat * 0.9, 55); c.fill(LOW[d.shape]); drawPattern(c, LOW[d.shape], d, sat, false, size); c.stroke(LOW[d.shape]);
    c.restore();
  }
  c.fillStyle = "#1d2a26"; c.beginPath(); c.ellipse(0, 0, size * 0.07, size * 0.4, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = hsl(h, sat, 30); c.fillStyle = hsl(h, sat, 30); c.lineWidth = Math.max(1.5, size * 0.035);
  for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(0, -size * 0.36);
    if (d.ant === 0) { c.quadraticCurveTo(s * size * 0.02, -size * 0.74, s * size * 0.28, -size * 0.9); c.stroke(); c.beginPath(); c.arc(s * size * 0.28, -size * 0.9, size * 0.05, 0, 7); c.fill(); }
    else if (d.ant === 1) { c.quadraticCurveTo(s * size * 0.03, -size * 0.66, s * size * 0.17, -size * 0.7); c.stroke(); pigTail(c, s * size * 0.17, -size * 0.7, size * 0.05, s, s > 0 ? -0.5 : -Math.PI + 0.5); }
    else { c.quadraticCurveTo(s * size * 0.02, -size * 0.5, s * size * 0.14, -size * 0.55); c.stroke(); c.beginPath(); c.ellipse(s * size * 0.15, -size * 0.58, size * 0.035, size * 0.07, s * 0.4, 0, 7); c.fill(); }
  }
  c.restore();
}
// 돌돌 더듬이: 돼지꼬리처럼 스프링 모양으로 두 바퀴 돌돌 (ang = 꼬리가 뻗는 방향, dir = 감기는 쪽)
function pigTail(c, x, y, r, dir, ang = -Math.PI / 2) {
  const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy * dir, ny = ux * dir, L = r * 2.6;
  c.beginPath(); c.moveTo(x, y);
  for (let i = 1; i <= 40; i++) {
    const t = i / 40, th = t * Math.PI * 4, along = t * L - r * Math.sin(th) * 0.9, out = r * (1 - Math.cos(th)) * 0.9;
    c.lineTo(x + ux * along + nx * out, y + uy * along + ny * out);
  }
  c.stroke();
}
// 날갯짓: 날개가 위로 모이면 몸이 내려가고, 날개가 아래로 내려치면 몸이 올라감 (참고 그림 1→3→5)
// 위에서 본 날개 폭 = |sin φ|, 몸 위아래 = cos φ (φ = 날갯짓 위상)
// 무늬: 날개(또는 꽃잎) 안쪽에만 그림. 좌표는 날개 크기 1 기준
function patColor(d, sat, a = 1) {
  const h = COLORS[d.color];
  return [hsl(0, 0, 97, a), hsl(220, 10, 84, a), hsl(45, 90, 60, a), hsl((h + 180) % 360, 45, 80, a)][d.pc || 0];
}
// 1 끝색: 날개(꽃잎) 끝부분만 살살 물듦 — 경계 없이 그라데이션
// 2 테두리: 가장자리를 얇게
// 3 안쪽색: 몸(꽃 가운데) 가까운 쪽만 살살 물듦
// cut = { mode: "r"(원점에서 거리) | "x"(꽃잎 길이 방향), tip: [물들기 시작, 다 물듦], base: [다 물든 곳까지, 사라짐] } (날개·꽃잎 길이 1 기준)
const WING_CUT = { up: { mode: "r", tip: [0.74, 0.95], base: [0.16, 0.42] }, low: { mode: "r", tip: [0.54, 0.7], base: [0.1, 0.32] } };
function drawPattern(c, path, d, sat, upper, size, petal = false, cut = null) {
  const pat = d.pat || 0; if (!pat || pat > 3) return;
  const k = cut || (upper ? WING_CUT.up : WING_CUT.low);
  c.save(); c.clip(path);
  const lw = c.lineWidth;
  if (pat === 2) { c.strokeStyle = patColor(d, sat); c.lineWidth = petal ? 0.09 : 0.1; c.stroke(path); }
  else {
    const [r0, r1] = pat === 1 ? k.tip : k.base, A = 0.9;
    const g = k.mode === "x" ? c.createLinearGradient(r0, 0, r1, 0) : c.createRadialGradient(0, 0, r0, 0, 0, r1);
    if (pat === 1) { g.addColorStop(0, patColor(d, sat, 0)); g.addColorStop(1, patColor(d, sat, A)); }
    else { g.addColorStop(0, patColor(d, sat, A)); g.addColorStop(1, patColor(d, sat, 0)); }
    c.fillStyle = g; c.fillRect(-4, -4, 8, 8);
  }
  c.lineWidth = lw;
  c.restore();
}

function flutter(seed, T) { const g = Math.sin(T * 0.45 + seed * 1.7); return g > 0.72 ? 0.82 + 0.06 * Math.sin(T * 3 + seed) : 0.28 + 0.72 * Math.abs(Math.sin(T * 2.6 + seed)); }
function bob(seed, T, size) { const g = Math.sin(T * 0.45 + seed * 1.7); return g > 0.72 ? 0 : Math.cos(T * 2.6 + seed) * size * 0.12; }
// ───── 옆모습 나비 (평소 날 때, 앉아 있을 때) ─────
// v = 날개 각도: 1 = 날개를 위로 모아 접음, 0 = 수평으로 폄(옆에서 보면 얇은 선), -1 = 아래로 내려침
// 옆모습 날갯짓: 날개를 아래로 내려치는 자세는 쓰지 않고, "활공 자세(0.35)" ↔ "날개를 위로 모은 자세(1)" 사이만 오감
const GLIDE_V = 0.35;
function sideV(ph) { return GLIDE_V + (1 - GLIDE_V) * (0.5 + 0.5 * Math.cos(ph)); }
function restV(seed, T) { return 1 - 0.22 * Math.max(0, Math.sin(T * 0.8 + seed)) ** 8; } // 앉아서 가끔 날개를 살짝 폈다 접음
function drawSide(x, y, size, d, sat, ph, dir = 1, alpha = 1, tilt = 0, c = ctx, vFix = null) {
  if (alpha <= 0.01 || size < 1) return;
  paths();
  const h = COLORS[d.color];
  const v = vFix != null ? vFix : sideV(ph), vf = vFix != null ? vFix * 0.97 : sideV(ph - 0.35);
  c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.scale(dir, 1); c.rotate(tilt);
  // 한쪽 날개 세트(앞날개 + 뒷날개)를 한 덩어리로: 같은 기준점, 같은 각도로 함께 접혔다 펴짐
  const wingSet = (vv, rw, ox, oy, far) => {
    c.save(); c.translate(ox * size, oy * size); c.rotate(rw);
    const sy = Math.sign(vv || 1) * Math.max(Math.abs(vv), 0.05);
    c.scale(size, size * sy); c.rotate(-Math.PI / 2); // 여기부터 x = 날개 길이 방향(위), y = 앞뒤
    c.lineWidth = 1.3 / size;
    const sat2 = sat * (far ? 0.8 : 1), dl = far ? -14 : 0;
    // 뒷날개: 앞날개 뒤쪽 아래에 겹쳐서 붙어 있음
    c.save(); c.rotate(-0.55); c.scale(0.82, -0.9);
    c.fillStyle = hsl(h, sat2, 56 + dl); c.fill(LOW[d.shape]);
    drawPattern(c, LOW[d.shape], d, sat, false, size, false);
    c.strokeStyle = hsl(h, sat, 26); c.stroke(LOW[d.shape]);
    c.restore();
    // 앞날개
    c.fillStyle = hsl(h, sat2, 66 + dl); c.fill(UP[d.shape]);
    drawPattern(c, UP[d.shape], d, sat, true, size, false);
    c.strokeStyle = hsl(h, sat, 26); c.stroke(UP[d.shape]);
    c.restore();
  };
  // 먼 쪽 날개 세트(조금 앞으로, 어둡게) → 몸통 → 가까운 쪽 날개 세트
  wingSet(vf, 0.5, 0.04, -0.03, true);
  // 날개가 위에 있을 땐 몸통을 날개 위에, 날개가 아래로 내려가면 날개가 몸통을 덮게 (몸통이 날개 밖으로 튀어나오지 않게)
  const wingsDown = v < 0.3;
  if (!wingsDown) wingSet(v, 0.25, 0, -0.03, false);
  // 몸통: 머리·가슴·배를 눈사람처럼 세 덩어리가 이어진 하나로 (가까운 날개 위에 그려서 잘 보이게)
  c.fillStyle = hsl(h, 30, 24); c.strokeStyle = hsl(h, 30, 42); c.lineWidth = Math.max(1, size * 0.012);
  c.beginPath();
  c.ellipse(-size * 0.16, size * 0.035, size * 0.17, size * 0.08, 0.12, 0, Math.PI * 2);   // 배
  c.moveTo(size * 0.105, 0); c.arc(size * 0.02, 0, size * 0.085, 0, Math.PI * 2);          // 가슴
  c.moveTo(size * 0.19, -size * 0.04); c.arc(size * 0.13, -size * 0.04, size * 0.06, 0, Math.PI * 2); // 머리
  c.stroke(); c.fill();
  c.strokeStyle = hsl(h, sat, 26); c.fillStyle = hsl(h, sat, 26); c.lineWidth = Math.max(1.2, size * 0.025);
  const tips = d.ant === 0 ? [[0.54, -0.46], [0.46, -0.56]] : d.ant === 2 ? [[0.31, -0.19], [0.27, -0.25]] : [[0.4, -0.3], [0.34, -0.38]]; // 동글 = 길게, 짧은 = 짧게
  for (const [ex, ey] of tips) {
    c.beginPath(); c.moveTo(size * 0.15, -size * 0.08); c.quadraticCurveTo(size * (ex - 0.02), size * (ey + 0.18), size * ex, size * ey); c.stroke(); // 부드럽게 휜 더듬이
    if (d.ant === 0) { c.beginPath(); c.arc(size * ex, size * ey, size * 0.035, 0, 7); c.fill(); }
    else if (d.ant === 1) pigTail(c, size * ex, size * ey, size * 0.04, 1, -0.9);
    else { c.beginPath(); c.ellipse(size * ex, size * ey, size * 0.025, size * 0.05, -0.6, 0, 7); c.fill(); }
  }
  if (wingsDown) wingSet(v, 0.25, 0, -0.03, false);
  c.restore();
}

// 나비마다 다른 속도 (0.7 ~ 1.3배)
function speedOf(seed) { const x = Math.sin(seed * 12.9898) * 43758.5453; return 0.7 + (x - Math.floor(x)) * 0.6; }
// 날아다니는 나비: 평소엔 옆모습으로 날다가, 방향을 틀 때(좌우로 거의 안 움직일 때)만 정면이 보임
// st(꽃밭의 나비 상태)가 있으면: 나비마다 자기 시간(tau)을 따로 흘려서, 속도·방향을 부드럽게 바꿀 수 있음
function drawFlyer(seed, T, box, size, d, sat, c = ctx, alpha = 1, slow = 1, off = null, st = null) {
  const sp = speedOf(seed), Ts = st ? st.tau : T * sp * slow; // slow: 나비가 많을수록 다 같이 느려짐
  const ahead = st && st.sp * st.dir < 0 ? -0.5 : 0.5; // 거꾸로 날 땐 진행 방향도 거꾸로
  const a = wander(seed, Ts, box.cx, box.cy, box.rx, box.ry), b = wander(seed, Ts + ahead, box.cx, box.cy, box.rx, box.ry);
  if (off) { a.x += off.x; a.y += off.y; b.x += off.bx != null ? off.bx : off.x; b.y += off.by != null ? off.by : off.y; }
  const dx = b.x - a.x, dy = b.y - a.y;
  // 정면은 거의 멈춰서 방향을 틀 때만. 위아래로 날 때도 옆모습으로, 머리를 가는 쪽으로 향하게 기울임
  const side = cl((Math.hypot(dx, dy) - size * 0.08) / (size * 0.22), 0, 1);
  let dir = dx >= 0 ? 1 : -1;
  if (st) { if (!st.face || Math.abs(dx) > size * 0.06) st.face = dir; dir = st.face; } // 위아래로 날 때 좌우가 깜빡이지 않게
  // 몸 기울기: 위로 갈 땐 머리를 많이 들고(최대 약 70°), 내려갈 땐 살짝만 숙임(최대 약 30°)
  let ang = cl(Math.atan2(dy, dx * dir), -1.2, 0.5);
  if (st && alpha > 0) { st.ang = st.ang == null ? ang : st.ang + (ang - st.ang) * 0.12; ang = st.ang; } else if (st && st.ang != null) ang = st.ang;
  const glide = Math.sin(Ts * 0.45 + seed * 1.7) > 0.75;
  let ph = T * (5 + 3 * sp) * (0.65 + 0.35 * slow) + seed;
  if (st) { // 꽃밭: 날갯짓 빠르기 = 실제로 움직이는 빠르기에 비례 (천천히 날면 천천히 파닥, 빨리 날면 빨리)
    if (alpha > 0) {
      const ft = Math.min(0.1, Math.max(0, T - (st.lt == null ? T : st.lt)));
      const rx = a.x - box.cx, ry = a.y - box.cy; // 화면 스크롤과 상관없이 나비 자체의 움직임만
      const pv = st.px == null || ft === 0 ? 0 : Math.hypot(rx - st.px, ry - st.py) / ft / size; // 초당 몸길이
      st.v = st.v == null ? pv : st.v + (pv - st.v) * 0.1;
      st.ph = (st.ph || seed) + ft * (2.5 + 6 * Math.min(st.v, 2.5));
      st.lt = T; st.px = rx; st.py = ry;
    }
    ph = st.ph || seed;
  }
  const v = glide ? GLIDE_V : sideV(ph);
  const bobY = glide ? 0 : (v - 0.67) * size * 0.12; // 날개가 위로 가면 몸이 내려가고, 활공 자세로 펴면 올라감
  if (alpha > 0) {
    // 반투명하게 겹치지 않도록 옆모습/정면 중 하나만 그림
    // 정면(좌우 대칭)은 방향을 틀 때 잠깐만, 퍼덕임도 작게
    if (side < 0.3) drawButterfly(a.x, a.y + bob(seed, Ts, size) * 0.5, size * 0.9, d, sat, 0.72 + 0.28 * Math.abs(Math.sin(Ts * 2.2 + seed)), alpha, 0, c);
    else drawSide(a.x, a.y + bobY, size * 1.1, d, sat, ph, dir, alpha, ang, c, glide ? GLIDE_V : null);
  }
  return { x: a.x, y: a.y };
}

function rest(seed, T) { return 0.26 + 0.16 * Math.max(0, Math.sin(T * 0.9 + seed)) ** 6; }
function wander(seed, T, cx, cy, rx, ry) {
  return { x: cx + rx * (0.62 * Math.sin(T * 0.11 + seed) + 0.38 * Math.sin(T * 0.23 + seed * 2.3)),
           y: cy + ry * (0.6 * Math.sin(T * 0.15 + seed * 1.3) + 0.4 * Math.sin(T * 0.31 + seed * 0.7)) + 4 * Math.sin(T * 2.6 + seed) };
}
function flyAt(seed, T, cx, cy, rx, ry) {
  const a = wander(seed, T, cx, cy, rx, ry), b = wander(seed, T + 0.25, cx, cy, rx, ry);
  const head = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
  return { x: a.x, y: a.y, rot: Math.atan2(Math.sin(head), Math.cos(head)) * 0.55 };
}

// 꽃: 받은 나비 수에 따라 꽃잎 수 — 안쪽에 작은 꽃잎을 한 겹 더 넣어 풍성하게
//   1마리: 4장(키 작고 잎도 작은 꽃), 2~4마리: 5장, 5마리 이상: 6장
// 색은 보낸 사람 나비 색의 파스텔톤, 줄기·잎은 규칙 없이 꽃마다 랜덤(색, 길이, 잎 개수)
function petalsFor(n) { return n <= 1 ? 4 : n <= 4 ? 5 : 6; }
function rand01(key, salt) { const x = Math.sin((hashSeed(String(key)) * 97 + salt * 13.7) * 12.9898) * 43758.5453; return x - Math.floor(x); }
function stemFor(n, key) { return (n <= 1 ? 22 : 32) * (0.8 + 0.45 * rand01(key, 1)); }
// 은방울은 종이 매달릴 자리가 필요해서 줄기가 더 김
function bellStem(n, key) { return [26, 36, 44][n <= 1 ? 0 : n <= 4 ? 1 : 2] * (0.92 + 0.16 * rand01(key, 1)); }
// 꽃을 그리고, 꽃 머리(누르는 곳)의 위치를 돌려줌
function drawFlower(x, gy, f, s, glow, c = ctx) {
  paths();
  const d = designOf(f.from), h = COLORS[d.color], n = f.bs.length, key = f.key || "preview", kind = FLOWER_OF[d.shape];
  const bell = kind === "bell";
  const stem = bell ? bellStem(n, key) : stemFor(n, key);
  const top = bell ? { x, y: gy - stem * s * 0.85 } : { x: x + (rand01(key, 2) - 0.5) * 8 * s, y: gy - stem * s };
  c.save();
  if (glow) {
    const p = 0.5 + 0.5 * Math.sin(millis() * 0.0012), R = (32 + p * 5) * s; // 무드등처럼 천천히
    const g = c.createRadialGradient(top.x, top.y, 0, top.x, top.y, Math.max(R, 1));
    g.addColorStop(0, hsl(h, 90, 85, 0.55 + p * 0.15)); g.addColorStop(0.4, hsl(h, 85, 75, 0.22 + p * 0.08)); g.addColorStop(1, hsl(h, 80, 65, 0));
    c.save(); c.globalCompositeOperation = "lighter"; c.fillStyle = g; c.beginPath(); c.arc(top.x, top.y, R, 0, 7); c.fill(); c.restore();
  }
  // 줄기 + 잎 (색·휨·잎 개수는 꽃마다 랜덤)
  const sh = 95 + rand01(key, 3) * 55, ss = 25 + rand01(key, 4) * 20, sl = 36 + rand01(key, 5) * 14;
  const stemCol = hsl(sh, ss, sl), leafCol = hsl(sh, ss + 5, sl + 6);
  c.strokeStyle = stemCol; c.lineWidth = 2 * s; c.lineCap = "round"; c.lineJoin = "round";
  if (bell) { // 은방울은 줄기·꽃대·잎을 한 번에 그림
    c.translate(x, gy);
    drawBloom(c, "bell", f, d, h, n, s, { stem, leafCol });
    c.restore();
    return top;
  }
  const bend = (rand01(key, 6) - 0.5) * 14 * s, cx = x + bend, cy = gy - stem * 0.5 * s;
  c.beginPath(); c.moveTo(x, gy); c.quadraticCurveTo(cx, cy, top.x, top.y); c.stroke();
  const stemPt = (t) => ({ x: (1 - t) * (1 - t) * x + 2 * (1 - t) * t * cx + t * t * top.x, y: (1 - t) * (1 - t) * gy + 2 * (1 - t) * t * cy + t * t * top.y });
  const leaves = Math.floor(rand01(key, 7) * 4); // 0~3장
  c.fillStyle = leafCol;
  for (let i = 0; i < leaves; i++) {
    const t = 0.25 + 0.5 * (i + 0.5) / Math.max(1, leaves), side = (i + (rand01(key, 8) > 0.5 ? 1 : 0)) % 2 ? 1 : -1;
    const lsz = (5 + rand01(key, 9 + i) * 4) * s * (n <= 1 ? 0.6 : 1); // 1마리 꽃은 잎도 작게
    const p = stemPt(t);
    c.save(); c.translate(p.x, p.y); c.rotate(side > 0 ? -0.6 : Math.PI + 0.6); c.beginPath(); // 잎 밑동이 줄기에 딱 붙게
    if (kind === "star") { const L = lsz * 2.1; c.moveTo(0, 0); c.quadraticCurveTo(L * 0.5, -L * 0.2, L, 0); c.quadraticCurveTo(L * 0.5, L * 0.2, 0, 0); } // 별꽃: 가늘고 끝이 뾰족
    else if (kind === "cosmos") c.ellipse(lsz * 1.05, 0, lsz * 1.05, lsz * 0.17, 0, 0, 7); // 코스모스: 꽃잎처럼 가늘게
    else c.ellipse(lsz, 0, lsz, lsz * 0.42, 0, 0, 7);
    c.fill(); c.restore();
  }
  // 꽃잎 (파스텔) — 날개 모양마다 꽃의 종류가 다름
  c.translate(top.x, top.y);
  drawBloom(c, kind, f, d, h, n, s);
  c.restore();
  return top;
}

// ───── 날개 모양 → 꽃 종류 ─────
// 둥근 = 동글꽃, 뾰족 = 코스모스, 하트 = 벚꽃, 제비꼬리 = 은방울(종 모양), 잎사귀 = 별꽃, 물결 = 부채꽃, 긴꼬리 = 방울꽃
// 모든 꽃이 같은 규칙: 1마리 = 작고 단순 / 2~4마리 = 보통 / 5마리 이상 = 한 겹 더 풍성
// 꽃 가운데 색은 모두 "보낸 사람 나비 색의 채도를 낮춘 색"
const FLOWER_OF = ["round", "cosmos", "cherry", "bell", "star", "fan", "ball"];
const PETALS = {};
function petalPath(kind) {
  if (PETALS[kind]) return PETALS[kind];
  const p = new Path2D(); // 꽃잎은 원점에서 +x 방향으로 길이 1
  if (kind === "round") p.ellipse(0.5, 0, 0.5, 0.34, 0, 0, Math.PI * 2);
  else if (kind === "cosmos") { p.moveTo(0, 0); p.quadraticCurveTo(0.35, -0.34, 0.9, -0.2); p.lineTo(1, -0.1); p.lineTo(0.92, 0); p.lineTo(1, 0.1); p.lineTo(0.9, 0.2); p.quadraticCurveTo(0.35, 0.34, 0, 0); p.closePath(); }
  else if (kind === "cherry") { p.moveTo(0, 0); p.bezierCurveTo(0.2, -0.45, 0.95, -0.52, 1, -0.14); p.lineTo(0.84, 0); p.lineTo(1, 0.14); p.bezierCurveTo(0.95, 0.52, 0.2, 0.45, 0, 0); p.closePath(); }
  else if (kind === "star") { p.moveTo(0, 0); p.quadraticCurveTo(0.4, -0.42, 1, 0); p.quadraticCurveTo(0.4, 0.42, 0, 0); p.closePath(); }
  else if (kind === "fan") { p.moveTo(0, 0); p.lineTo(0.78, -0.36); p.quadraticCurveTo(1.12, 0, 0.78, 0.36); p.closePath(); }
  else if (kind === "ball") p.arc(0.74, 0, 0.26, 0, Math.PI * 2);
  else if (kind === "bell") { // 종: x=0이 꼭지, x=1이 아래로 열린 입구(뾰족뾰족)
    p.moveTo(0.14, -0.3); p.bezierCurveTo(-0.08, -0.26, -0.08, 0.26, 0.14, 0.3); p.quadraticCurveTo(0.55, 0.36, 0.86, 0.52);
    p.lineTo(1.02, 0.42); p.lineTo(0.9, 0.24); p.lineTo(1.05, 0); p.lineTo(0.9, -0.24); p.lineTo(1.02, -0.42); p.lineTo(0.86, -0.52);
    p.quadraticCurveTo(0.55, -0.36, 0.14, -0.3); p.closePath();
  }
  return (PETALS[kind] = p);
}
// 꽃잎 무늬 범위: 톱니·갈라진 꽃잎은 톱니 안쪽부터 끝까지만
const PETAL_CUT = {
  round: { mode: "x", tip: [0.72, 0.92], base: [0.1, 0.4] },
  cosmos: { mode: "x", tip: [0.84, 0.93], base: [0.1, 0.4] },
  cherry: { mode: "x", tip: [0.76, 0.86], base: [0.1, 0.4] },
  star: { mode: "x", tip: [0.68, 0.88], base: [0.1, 0.4] },
  bell: { mode: "x", tip: [0.8, 0.92], base: [0.1, 0.4] },
  fan: { mode: "r", tip: [0.76, 0.92], base: [0.1, 0.42] },
  ball: { mode: "x", tip: [0.82, 0.96], base: [0.58, 0.76] }
};
function drawBloom(c, kind, f, d, h, n, s, plant = null) {
  const stemCol = c.strokeStyle, stemW = c.lineWidth;
  const petalFill = (b, light) => hsl(h, 32 + b.sat * 0.3, light);
  const edge = hsl(h, 30, 62), center = hsl(h, 35, 60);
  const petal = (path, a, len, wid, b, light) => {
    c.save(); c.rotate(a); c.scale(len, wid);
    c.fillStyle = petalFill(b, light); c.strokeStyle = edge; c.lineWidth = 1.1 / Math.min(len, wid);
    c.fill(path); drawPattern(c, path, d, b.sat, true, len, true, PETAL_CUT[kind]); c.stroke(path); c.restore();
  };
  const dot = (r) => { c.fillStyle = center; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); };
  const bAt = (i, k) => f.bs[Math.floor(i * n / k)] || f.bs[0];
  const tier = n <= 1 ? 0 : n <= 4 ? 1 : 2;
  const key = f.key || "preview";

  if (kind === "bell") {
    // 은방울 (원점 = 땅): 줄기가 꽃 반대쪽으로 살짝 기울었다가 위에서 둥글게 휘어 내려옴.
    // 종은 휜 끝과, 줄기 중간에서 갈라진 꽃대에 높이를 달리해 하나씩 매달림 (1 / 2 / 3송이)
    // 잎은 꽃이 없는 쪽에만
    const dir = rand01(key, 11) > 0.5 ? 1 : -1, Hs = plant.stem * s;
    const len = [9.5, 9.5, 9.5][tier] * s, reach = [8, 9.5, 11][tier] * s;
    c.translate(-dir * [0, 2, 3][tier] * s, 0); // 꽃 쪽으로 쏠려 보이지 않게 전체를 반대쪽으로 살짝
    const C0 = { x: -dir * 3.5 * s, y: -Hs * 0.5 }, top = { x: -dir * 2.5 * s, y: -Hs }, E = { x: dir * reach, y: -Hs + 4 * s };
    const on = (t) => ({ x: 2 * (1 - t) * t * C0.x + t * t * top.x, y: 2 * (1 - t) * t * C0.y + t * t * top.y });
    // 잎: 꽃 반대쪽으로 길쭉하게 1~2장 (밑동에서)
    const nl = rand01(key, 12) > 0.4 ? 2 : 1;
    for (let i = 0; i < nl; i++) {
      const L = Hs * (i ? 0.44 : 0.62), a = -Math.PI / 2 - dir * (i ? 0.78 : 0.36);
      c.save(); c.rotate(a); c.fillStyle = plant.leafCol;
      c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(L * 0.45, -L * 0.24, L, 0); c.quadraticCurveTo(L * 0.45, L * 0.24, 0, 0); c.fill();
      c.strokeStyle = stemCol; c.lineWidth = stemW * 0.45; c.beginPath(); c.moveTo(L * 0.12, 0); c.lineTo(L * 0.72, 0); c.stroke(); // 잎맥
      c.restore();
    }
    // 줄기 + 맨 위 꽃대: 끊기지 않게 한 선으로
    c.strokeStyle = stemCol; c.lineWidth = stemW; c.lineCap = "round"; c.lineJoin = "round";
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(C0.x, C0.y, top.x, top.y);
    c.bezierCurveTo(top.x, top.y - 7 * s, E.x, top.y - 9 * s, E.x, E.y); c.stroke();
    const hangs = [E];
    // 아래쪽 꽃대: 줄기에서 바로 갈라져 나와 둥글게 휘어 내려옴
    // 아래로 갈수록 줄기 쪽으로 붙어서, 종들이 겹치지 않고 비스듬히 줄 섬
    (tier === 1 ? [[0.62, 5]] : [[0.68, 7], [0.4, 4]]).slice(0, tier).forEach(([t, X]) => {
      const P = on(t), end = { x: dir * X * s, y: P.y + 3 * s };
      c.lineWidth = stemW * 0.75; c.beginPath(); c.moveTo(P.x, P.y);
      c.bezierCurveTo(P.x + dir * 1 * s, P.y - 6 * s, end.x, P.y - 6 * s, end.x, end.y); c.stroke();
      hangs.push(end);
    });
    hangs.forEach((q, i) => { c.save(); c.translate(q.x, q.y - 0.5 * s); petal(petalPath("bell"), Math.PI / 2 + dir * 0.06, len, len * 0.86, bAt(i, hangs.length), 84); c.restore(); });
    return;
  }
  if (kind === "fan") {
    // 부채꽃: 반원으로 펼친 꽃잎 3 / 5 / 7장, 5마리 이상이면 안쪽에 한 겹 더
    const k = [3, 5, 7][tier], span = [1.9, 2.9, 3.5][tier], len = [10, 12, 12.5][tier] * s;
    for (let i = 0; i < k; i++) petal(petalPath("fan"), -Math.PI / 2 - span / 2 + span * (i + 0.5) / k, len, len, bAt(i, k), 83);
    if (tier === 2) for (let i = 0; i < 5; i++) petal(petalPath("fan"), -Math.PI / 2 - 1.2 + 2.4 * (i + 0.5) / 5, len * 0.58, len * 0.58, bAt(i, 5), 90);
    dot([2.4, 3, 3.2][tier] * s);
    return;
  }
  if (kind === "ball") {
    // 방울꽃: 가는 꽃대 끝에 동그란 방울 3 / 5 / 7개
    const k = [3, 5, 7][tier], span = [1.5, 2.3, 2.9][tier], len = [9.5, 11.5, 12.5][tier] * s;
    for (let i = 0; i < k; i++) {
      const a = -Math.PI / 2 - span / 2 + span * (i + 0.5) / k, l = len * (tier === 2 && i % 2 ? 0.8 : 1);
      c.strokeStyle = stemCol; c.lineWidth = stemW * 0.55; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * l * 0.5, Math.sin(a) * l * 0.5); c.stroke();
      petal(petalPath("ball"), a, l, l, bAt(i, k), 82);
    }
    dot(1.8 * s);
    return;
  }
  // 동글꽃·코스모스·벚꽃·별꽃: 1마리 4장, 2~4마리 5장, 5마리 이상 6장 + 안쪽 꽃잎 한 겹
  const k = [4, 5, 6][tier], len = (n <= 1 ? 9 : 11.5) * s, path = petalPath(kind);
  const wid = kind === "cosmos" ? len * 0.95 : len;
  const turn = tier === 0 ? Math.PI / 4 : 0; // 1마리 꽃(4장)은 +자가 아니라 x자로
  for (let i = 0; i < k; i++) petal(path, -Math.PI / 2 + turn + i * Math.PI * 2 / k, len, wid, bAt(i, k), 83);
  if (tier === 2) for (let i = 0; i < k; i++) petal(path, -Math.PI / 2 + (i + 0.5) * Math.PI * 2 / k, len * 0.58, wid * 0.58, bAt(i, k), 90);
  dot((n <= 1 ? 2.2 : 3) * s);
}

// 애벌레: 검지 끝(8) → 마디(7) → 마디(6) → 뿌리(5), 관절을 따라 손가락에 붙어서 꾸물꾸물
// (자벌레처럼: 머리가 나가면 꼬리가 따라오면서 몸 가운데가 볼록 솟음)
function caterPath(hand) {
  const kp = hand.keypoints;
  const pts = [kp[8], kp[7], kp[6], kp[5]]; // 손가락 뿌리까지만
  // 엄지 쪽으로 살짝 붙이기
  const fw = Math.hypot(kp[6].x - kp[5].x, kp[6].y - kp[5].y) * 0.5 * CFG.CATER_SIDE;
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let nx = -(b.y - a.y), ny = b.x - a.x; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    if ((kp[4].x - p.x) * nx + (kp[4].y - p.y) * ny < 0) { nx = -nx; ny = -ny; } // 엄지가 있는 쪽
    return { x: p.x + nx * fw, y: p.y + ny * fw };
  });
}
function pointAt(pts, d) { // 경로 위에서 거리 d만큼 간 지점과 그 방향
  d = Math.max(0, d);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= L || i === pts.length - 2) { const q = L ? Math.min(1, d / L) : 0; return { x: lp(a.x, b.x, q), y: lp(a.y, b.y, q), ang: Math.atan2(b.y - a.y, b.x - a.x) }; }
    d -= L;
  }
}
function drawCaterpillar(hand, p, k, tms) {
  const pts = caterPath(hand);
  let total = 0; for (let i = 0; i < pts.length - 1; i++) total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  const segLen = 10 * k, N = 6, body = segLen * (N - 1);
  const travel = Math.max(0, total - body * 0.6); // 머리가 손가락 뿌리에 닿으면 멈춤
  const STEPS = 6, u = p * STEPS, step = Math.min(Math.floor(u), STEPS - 1), fr = p >= 1 ? 1 : u - step;
  const sm = (x) => x * x * (3 - 2 * x);
  const headMove = cl(fr / 0.55, 0, 1), tailMove = cl((fr - 0.45) / 0.55, 0, 1);
  const headD = body * 0.3 + travel * (step + sm(headMove)) / STEPS;
  const tailD = body * 0.3 + travel * (step + sm(tailMove)) / STEPS;
  const extra = headD - tailD; // 머리가 나간 만큼 몸이 늘어남
  const hump = (fr > 0.45 ? Math.sin(Math.PI * tailMove) : 0) * 7 * k;
  const appear = cl(tms / 400, 0, 1); // 손끝에서 스르륵 나타남
  ctx.save(); ctx.globalAlpha = appear;
  for (let i = N - 1; i >= 0; i--) {
    const q = pointAt(pts, headD - i * (segLen + extra / (N - 1) * 0.5));
    const mid = Math.sin((i / (N - 1)) * Math.PI) * hump;
    ctx.fillStyle = hsl(95, 48, i === 0 ? 63 : 55 - (i % 2) * 4);
    ctx.beginPath(); ctx.arc(q.x + Math.sin(q.ang) * mid, q.y - Math.cos(q.ang) * mid, (i === 0 ? 8.5 : 7.4) * k, 0, 7); ctx.fill();
  }
  const h = pointAt(pts, headD);
  ctx.fillStyle = "#14231e";
  const ex = Math.cos(h.ang + Math.PI / 2) * 3 * k, ey = Math.sin(h.ang + Math.PI / 2) * 3 * k;
  ctx.beginPath(); ctx.arc(h.x + ex + Math.cos(h.ang) * 2 * k, h.y + ey + Math.sin(h.ang) * 2 * k, 1.8 * k, 0, 7);
  ctx.arc(h.x - ex + Math.cos(h.ang) * 2 * k, h.y - ey + Math.sin(h.ang) * 2 * k, 1.8 * k, 0, 7); ctx.fill();
  ctx.restore();
}

// 고치 빛 (radial gradient)
function drawGlow(c0, t, hue, k, sinceFull) {
  const pulse = 1 + Math.sin(millis() * (0.0007 + t * 0.0002)) * 0.07 * (0.4 + t); // 무드등처럼 아주 천천히 (약 7~9초 주기)
  const R = lp(50, 170, t) * pulse * k, sat = lp(0, 80, t);
  const g = ctx.createRadialGradient(c0.x, c0.y, 0, c0.x, c0.y, R);
  g.addColorStop(0, hsl(hue, sat, 92, 0.35 + t * 0.45)); g.addColorStop(0.3, hsl(hue, sat, 75, 0.16 + t * 0.22)); g.addColorStop(1, hsl(hue, sat, 60, 0));
  ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c0.x, c0.y, R, 0, 7); ctx.fill();
  if (sinceFull > 0 && sinceFull < 700) {
    const f = sinceFull / 700, R2 = R * (1 + f * 1.6);
    const g2 = ctx.createRadialGradient(c0.x, c0.y, R * 0.6, c0.x, c0.y, R2);
    g2.addColorStop(0, hsl(hue, 40, 95, 0)); g2.addColorStop(0.8, hsl(hue, 40, 95, 0.35 * (1 - f))); g2.addColorStop(1, hsl(hue, 40, 95, 0));
    ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(c0.x, c0.y, R2, 0, 7); ctx.fill();
  }
  ctx.restore();
}

// 나비 만들기 미리보기
function drawCandidates() {
  document.querySelectorAll("#cands .cand canvas").forEach((cv, i) => {
    const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (!r.width) return;
    if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, r.width, r.height);
    const T = millis() * 0.001;
    const ph = T * 5 + i * 1.3;
    drawSide(r.width / 2 + 4, r.height / 2 + 6 + Math.cos(ph) * 2, Math.min(r.width, r.height) * 0.42, cands[i], 90, ph, 1, 1, -0.1, c);
  });
}
function drawMakePreview() {
  drawCandidates();
  const cv = document.getElementById("pv"); if (!cv) return;
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = r.width, H = r.height, s = Math.min(W, H);
  c.fillStyle = "#0f1c18"; c.fillRect(0, 0, W, H);
  const saved = users.__draft; users.__draft = { d: { ...draft } };
  const T = millis() * 0.001, ph = T * 5.5;
  drawSide(W * 0.52, H * 0.3 + Math.cos(ph) * s * 0.02, s * 0.24, draft, 90, ph, 1, 1, -0.12, c);
  c.fillStyle = "rgba(255,255,255,.45)"; c.font = "12px 'Noto Sans KR'"; c.textAlign = "center";
  c.fillText("이 나비 4마리를 받으면 피는 꽃", W / 2, H * 0.56);
  drawFlower(W / 2, H * 0.95, { from: "__draft", key: "preview", bs: [{ sat: 95 }, { sat: 70 }, { sat: 85 }, { sat: 80 }] }, s / 130, false, c);
  if (saved) users.__draft = saved; else delete users.__draft;
}

// ───────── 화면 도구 ─────────
function drawVideo() {
  if (!video) return;
  const v = videoRect();
  ctx.save(); ctx.globalAlpha = 0.55; image(video, v.x, v.y, v.w, v.h); ctx.restore();
}
// 한글 웹폰트(Gowun Dodum)는 글자 묶음별로 나눠 받아짐. 화면(HTML)에 없던 글자를 캔버스에 쓰면 그 글자만 다른 글꼴로 나올 수 있어서,
// 캔버스에 쓸 글자를 미리 받아둠
const fontAsked = new Set();
function needFont(txt) { if (!txt || fontAsked.has(txt) || !document.fonts) return; fontAsked.add(txt); document.fonts.load("19px 'Gowun Dodum'", txt).catch(() => {}); }
function pill(t, W) {
  ctx.font = "15px 'Noto Sans KR',sans-serif"; const w = ctx.measureText(t).width + 32;
  ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, 14, w, 36, 18); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.fillText(t, W / 2, 38);
}
function guide(msg) {
  ctx.font = "17px 'Noto Sans KR',sans-serif";
  const w = ctx.measureText(msg).width + 44;
  ctx.fillStyle = "rgba(0,0,0,.5)"; ctx.beginPath(); ctx.roundRect(width / 2 - w / 2, height - 84, w, 44, 22); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(msg, width / 2, height - 62); ctx.textBaseline = "alphabetic";
}
function drawDebug(hand) {
  ctx.fillStyle = "#fff"; ctx.font = "12px monospace"; ctx.textAlign = "left";
  const lines = ["mode " + mode + (send ? " / " + send.phase : "") + " / gesture " + gesture + " (raw " + rawGesture + ")",
    "day " + dayKey() + " / offset " + dayOffset + " / scroll " + Math.round(scrollX)];
  if (hand) {
    lines.push("ratio 검지 " + fingerRatio(hand, 8).toFixed(2) + " 중지 " + fingerRatio(hand, 12).toFixed(2) + " 약지 " + fingerRatio(hand, 16).toFixed(2) + " 소지 " + fingerRatio(hand, 20).toFixed(2));
    ctx.fillStyle = "rgba(255,255,255,.7)"; for (const p of hand.keypoints) { ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 7); ctx.fill(); } ctx.fillStyle = "#fff";
  }
  lines.forEach((l, i) => ctx.fillText(l, 12, height - 150 - (lines.length - i) * 16));
}
let toastTimer = null;
function toast(msg) { const t = document.getElementById("toast"); if (!t) return; t.textContent = msg; t.style.display = "block"; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.style.display = "none"), 2600); }

// ───────── 제스처 ─────────
function fingerRatio(hand, i) {
  const w = hand.keypoints[0], m = hand.keypoints[9], t = hand.keypoints[i];
  return Math.hypot(t.x - w.x, t.y - w.y) / (Math.hypot(m.x - w.x, m.y - w.y) || 1);
}
function classify(hand) {
  const idx = fingerRatio(hand, 8), others = [12, 16, 20].map((i) => fingerRatio(hand, i));
  const ext = others.filter((r) => r > CFG.EXTENDED).length, curl = others.filter((r) => r < CFG.CURLED).length;
  if (idx > CFG.EXTENDED && ext === 0 && curl >= 2) return "point";
  if (idx < CFG.CURLED && curl === 3) return "fist";
  if (idx > CFG.EXTENDED && ext >= 3) return "open";
  return "none";
}
function palmCenter(hand) { let x = 0, y = 0; for (const i of [0, 5, 9, 13, 17]) { x += hand.keypoints[i].x; y += hand.keypoints[i].y; } return { x: x / 5, y: y / 5 }; }
function videoRect() { const vw = video.width || 640, vh = video.height || 480, s = Math.max(width / vw, height / vh); return { x: (width - vw * s) / 2, y: (height - vh * s) / 2, w: vw * s, h: vh * s, s }; }
function toScreen(hand) { const v = videoRect(); return { keypoints: hand.keypoints.map((p) => ({ x: v.x + p.x * v.s, y: v.y + p.y * v.s })) }; }

// ───────── 시간 ─────────
function nowDate() { return new Date(Date.now() + dayOffset * 86400000); }
function shifted() { return new Date(nowDate().getTime() - CFG.DAY_START_HOUR * 3600000); }
function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function dayKey() { return ymd(shifted()); }
function dayLabel() { return dayKey().split("-").join(".") + " (" + DOW[shifted().getDay()] + ")"; }
function fmtList(list) {
  let out = [], ly = null, lm = null;
  for (const k of list.slice().sort()) { const [y, m, d] = String(k).split("-"); out.push(y !== ly ? `${y}.${m}.${d}` : m !== lm ? `${m}.${d}` : d); ly = y; lm = m; }
  return out.join(", ");
}

// ───────── 기타 ─────────
function lp(a, b, t) { return a + (b - a) * t; }
function cl(v, a, b) { return Math.max(a, Math.min(b, v)); }
function ease(t) { return 1 - Math.pow(1 - t, 3); }
function rnd(n) { return Math.floor(Math.random() * n); }
function hashSeed(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 1000; return h * 0.01; }
function josaI(w) { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "이" : "가"; }
function eulReul(w) { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "을" : "를"; }
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
